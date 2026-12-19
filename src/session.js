import { PassThrough } from 'node:stream';
import { GoogleGenAI, Modality } from '@google/genai';
import OpusScript from 'opusscript';
import {
  joinVoiceChannel, entersState, VoiceConnectionStatus, createAudioPlayer,
  createAudioResource, StreamType, EndBehaviorType,
} from '@discordjs/voice';
import { monoToDiscord, parseAudioRate } from './audio.js';
import { declarations, runTool } from './tools.js';

export class VoiceJoinError extends Error {
  constructor(cause) { super('Falha na conexão de voz Discord.', { cause }); }
}

// Each bot identity can hold one voice connection per guild.
export class VoiceSession {
  constructor(config, channel, ownerId, onClose, group = 'default') {
    this.config = config;
    this.channel = channel;
    this.ownerId = ownerId;
    this.onClose = onClose;
    this.group = group;
    this.context = { channelName: channel.name };
    this.closed = false;
    this.player = createAudioPlayer();
    this.player.on('error', () => console.error('Falha na reprodução de voz.'));
  }

  async start() {
    if (this.closed) throw new Error('Sessão encerrada.');
    try {
      this.connection = joinVoiceChannel({
        group: this.group,
        channelId: this.channel.id,
        guildId: this.channel.guild.id,
        adapterCreator: this.channel.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
      });
      this.connection.on('error', () => this.close());
      await entersState(this.connection, VoiceConnectionStatus.Ready, 20000);
    } catch (error) {
      throw new VoiceJoinError(error);
    }
    if (this.closed) throw new Error('Sessão encerrada.');
    this.connection.subscribe(this.player);
    const ai = new GoogleGenAI({ apiKey: this.config.apiKey, httpOptions: { apiVersion: 'v1beta' } });
    const live = await ai.live.connect({
      model: this.config.model,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.config.voice } } },
        systemInstruction: 'Você é Gui, assistente de voz do Roforge. Fale em português brasileiro, de forma breve. Use get_call_context quando perguntarem sobre a chamada. Use draft_panel para demonstrar rascunhos quando solicitado. Explique que rascunhos são temporários e que nenhum projeto real é alterado neste piloto.',
        tools: [{ functionDeclarations: declarations }],
      },
      callbacks: {
        onmessage: (message) => this.handleMessage(message),
        onerror: () => { console.error('Erro na conexão Gemini Live.'); this.close(); },
        onclose: () => this.close(),
      },
    });
    if (this.closed) { live.close(); throw new Error('Sessão encerrada.'); }
    this.live = live;
    this.connection.receiver.speaking.on('start', (userId) => {
      if (userId === this.ownerId) this.receiveOwner();
    });
    this.timer = setTimeout(() => this.close(), this.config.sessionSeconds * 1000);
    this.timer.unref();
    this.connection.on(VoiceConnectionStatus.Disconnected, () => {
      if (this.closed) return;
      entersState(this.connection, VoiceConnectionStatus.Ready, 5000).catch(() => this.close());
    });
    // Handle an owner who is already speaking when the connection becomes ready.
    if (this.connection.receiver.speaking.users.has(this.ownerId)) this.receiveOwner();
  }

  receiveOwner() {
    if (this.closed || !this.live || this.input) return;
    const decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
    const stream = this.connection.receiver.subscribe(this.ownerId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 700 },
    });
    this.input = stream;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      decoder.delete();
      if (this.input === stream) this.input = undefined;
      if (!this.closed && this.live) {
        try { this.live.sendRealtimeInput({ audioStreamEnd: true }); } catch { this.close(); }
      }
    };
    stream.on('data', (packet) => {
      if (this.closed || !this.live) return;
      try {
        const pcm = decoder.decode(packet);
        if (pcm.length) this.live.sendRealtimeInput({
          audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' },
        });
      } catch { console.error('Falha ao processar pacote de voz.'); }
    });
    stream.once('end', finish);
    stream.once('close', finish);
    stream.once('error', finish);
  }

  handleMessage(message) {
    if (this.closed) return;
    try {
      if (message.toolCall?.functionCalls?.length && this.live) {
        const responses = message.toolCall.functionCalls.map((call) => ({
          id: call.id, name: call.name,
          response: runTool(call.name, call.args, this.context),
        }));
        this.live.sendToolResponse({ functionResponses: responses });
      }
      const content = message.serverContent;
      if (!content) return;
      if (content.interrupted) this.stopOutput();
      for (const part of content.modelTurn?.parts ?? []) {
        if (!part.inlineData?.data) continue;
        const rate = parseAudioRate(part.inlineData.mimeType || 'audio/pcm;rate=24000');
        const pcm = monoToDiscord(Buffer.from(part.inlineData.data, 'base64'), rate);
        if (!this.output) {
          this.output = new PassThrough({ highWaterMark: 192000 });
          const resource = createAudioResource(this.output, { inputType: StreamType.Raw });
          this.player.play(resource);
        }
        // Bound queued audio if playback is stalled.
        if (this.output.writableLength > 192000 * 15) {
          this.stopOutput();
          console.error('Fila de áudio excedida.');
          break;
        }
        this.output.write(pcm);
      }
      if (content.turnComplete && this.output) {
        this.output.end();
        this.output = undefined;
      }
    } catch { console.error('Falha ao processar resposta do Gemini.'); this.stopOutput(); }
  }

  stopOutput() {
    this.player.stop(true);
    this.output?.destroy();
    this.output = undefined;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.input?.destroy();
    this.stopOutput();
    try { this.live?.close(); } catch { /* already closed */ }
    try { this.connection?.destroy(); } catch { /* already destroyed */ }
    this.onClose(this);
  }
}

