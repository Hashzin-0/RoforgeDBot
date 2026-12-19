import { GoogleGenAI } from '@google/genai';
import { declarations, runTool } from './tools.js';

export const DUPLEX_MODEL = 'gemini-live-duplex-1';
export const INPUT_FRAME_BYTES = 3200; // 100 ms, 16 kHz mono s16le
export const OUTPUT_FRAME_BYTES = 960; // 20 ms, 24 kHz mono s16le

// Bounded PCM queue. Reading pads silence to keep the Duplex timeline moving.
export class PcmQueue {
  constructor(maxBytes) { this.maxBytes = maxBytes; this.data = Buffer.alloc(0); }
  get length() { return this.data.length; }
  push(chunk) {
    if (!Buffer.isBuffer(chunk) || chunk.length % 2) throw new Error('PCM inválido.');
    this.data = Buffer.concat([this.data, chunk]);
    if (this.data.length > this.maxBytes) this.data = this.data.subarray(this.data.length - this.maxBytes);
  }
  take(size) {
    const frame = Buffer.alloc(size);
    const count = Math.min(size, this.data.length);
    this.data.copy(frame, 0, 0, count);
    this.data = this.data.subarray(count);
    return frame;
  }
  clear() { this.data = Buffer.alloc(0); }
}

export function duplexCreateParams(model = DUPLEX_MODEL) {
  return {
    model,
    store: false,
    api_version: 'v1beta',
    system_instruction: 'Você é Gui, assistente do Roforge. Fale em português brasileiro, de forma breve e natural. Use get_call_context para consultar a chamada e draft_panel para criar rascunhos de demonstração quando solicitado. Rascunhos são temporários e não alteram projetos reais.',
    generation_config: {
      thinking_level: 'medium',
      audio_config: { input_stream: 'audio/pcm;rate=16000' },
    },
    tools: declarations.map((tool) => ({ type: 'function', ...tool })),
  };
}

export class DuplexBridge {
  constructor({ config, context, onAudio, onFailure, makeClient }) {
    this.config = config;
    this.context = context;
    this.onAudio = onAudio;
    this.onFailure = onFailure;
    this.makeClient = makeClient ?? (() => new GoogleGenAI({ apiKey: config.apiKey, apiVersion: 'v1beta' }));
    this.input = new PcmQueue(INPUT_FRAME_BYTES * 5);
    this.closed = false;
  }

  async start() {
    this.ai = this.makeClient();
    const interaction = await this.ai.interactions.create(duplexCreateParams(this.config.model));
    this.id = interaction.id;
    if (this.closed) { await this.cancelRemote(); return; }
    const session = await this.ai.interactions.connect(this.id, { transport: 'websocket', api_version: 'v1beta' });
    if (this.closed) { await session.cancel().catch(() => {}); return; }
    this.session = session;
    this.timer = setInterval(() => { void this.sendFrame(); }, 100);
    this.timer.unref();
    void this.receiveLoop();
  }

  pushAudio(pcm) { if (!this.closed) this.input.push(pcm); }

  async sendFrame() {
    if (this.closed || !this.session || this.sending) return;
    this.sending = true;
    try {
      const data = this.input.take(INPUT_FRAME_BYTES).toString('base64');
      await this.session.send({ event_type: 'input.audio.append', data });
    } catch { if (!this.closed && this.session) this.fail(); }
    finally { this.sending = false; }
  }

  async receiveLoop() {
    let reconnects = 0;
    try {
      while (!this.closed && this.session) {
        const current = this.session;
        let reconnect = false;
        for await (const event of current.receive()) {
          if (this.closed) return;
          if (event.event_type === 'output.audio.append' && event.data) {
            this.onAudio(Buffer.from(event.data, 'base64'));
          } else if (event.event_type === 'function_call') {
            const result = runTool(event.name, event.arguments ?? {}, this.context);
            await current.send({
              event_type: 'function_result', call_id: event.call_id, name: event.name,
              is_error: Boolean(result.error), result,
            });
          } else if (event.event_type === 'interaction.requires_reconnection') {
            reconnect = true;
            break;
          } else if (['error', 'interaction.completed', 'interaction.canceled', 'interaction.cancelled'].includes(event.event_type)) {
            this.fail();
            return;
          }
        }
        if (this.closed) return;
        if (!reconnect || ++reconnects > 3) { this.fail(); return; }
        this.session = undefined;
        current.detach();
        const next = await this.ai.interactions.connect(this.id, { transport: 'websocket', api_version: 'v1beta' });
        if (this.closed) { await next.cancel().catch(() => {}); return; }
        this.session = next;
      }
    } catch { if (!this.closed) this.fail(); }
  }

  fail() {
    if (this.closed) return;
    this.close();
    this.onFailure();
  }

  async cancelRemote() {
    try {
      if (this.session) await this.session.cancel();
      else if (this.id) await this.ai.interactions.cancel(this.id, { api_version: 'v1beta' });
    } catch { /* connection may already have ended */ }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.input.clear();
    void this.cancelRemote();
  }
}
