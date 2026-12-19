import { PassThrough } from 'node:stream';
import OpusScript from 'opusscript';
import {
  joinVoiceChannel, entersState, VoiceConnectionStatus, createAudioPlayer,
  createAudioResource, StreamType, EndBehaviorType,
} from '@discordjs/voice';
import { monoToDiscord } from './audio.js';
import { DuplexBridge, PcmQueue, OUTPUT_FRAME_BYTES } from './duplex.js';

// One session per guild. Only the requesting user's voice is sent to Gemini.
export class VoiceSession {
  constructor(config, channel, ownerId, onClose) {
    this.config = config;
    this.channel = channel;
    this.ownerId = ownerId;
    this.onClose = onClose;
    this.context = { channelName: channel.name };
    this.closed = false;
    this.outputQueue = new PcmQueue(24000 * 2 * 8);
    this.player = createAudioPlayer();
    this.player.on('error', () => { console.error('Falha na reprodução de voz.'); this.close(); });
  }

  async start() {
    this.connection = joinVoiceChannel({
      channelId: this.channel.id,
      guildId: this.channel.guild.id,
      adapterCreator: this.channel.guild.voiceAdapterCreator,
      selfDeaf: false, selfMute: false,
    });
    this.connection.on('error', () => this.close());
    await entersState(this.connection, VoiceConnectionStatus.Ready, 20000);
    if (this.closed) throw new Error('Sessão encerrada.');
    this.connection.subscribe(this.player);
    this.bridge = new DuplexBridge({
      config: this.config, context: this.context,
      onAudio: (pcm) => this.queueOutput(pcm),
      onFailure: () => { console.error('Conexão Gemini Duplex encerrada.'); this.close(); },
    });
    await this.bridge.start();
    if (this.closed) throw new Error('Sessão encerrada.');
    this.connection.receiver.speaking.on('start', (userId) => {
      if (userId === this.ownerId) this.receiveOwner();
    });
    this.timer = setTimeout(() => this.close(), this.config.sessionSeconds * 1000);
    this.timer.unref();
    this.connection.on(VoiceConnectionStatus.Disconnected, () => {
      if (this.closed) return;
      entersState(this.connection, VoiceConnectionStatus.Ready, 5000).catch(() => this.close());
    });
    if (this.connection.receiver.speaking.users.has(this.ownerId)) this.receiveOwner();
  }

  receiveOwner() {
    if (this.closed || this.input) return;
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
    };
    stream.on('data', (packet) => {
      if (this.closed) return;
      try { this.bridge.pushAudio(decoder.decode(packet)); }
      catch { console.error('Falha ao processar pacote de voz.'); }
    });
    stream.once('end', finish);
    stream.once('close', finish);
    stream.once('error', finish);
  }

  queueOutput(pcm) {
    if (this.closed || !pcm.length) return;
    this.outputQueue.push(pcm);
    if (this.output) return;
    // Pace playback at 20 ms. Duplex may generate ahead of real time and does
    // not send output.interrupted; do not cut speech on local voice activity.
    this.output = new PassThrough({ highWaterMark: 19200 });
    const resource = createAudioResource(this.output, { inputType: StreamType.Raw });
    this.player.play(resource);
    this.playout = setInterval(() => {
      if (this.closed || this.output.writableNeedDrain) return;
      this.output.write(monoToDiscord(this.outputQueue.take(OUTPUT_FRAME_BYTES), 24000));
    }, 20);
    this.playout.unref();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.playout);
    this.input?.destroy();
    this.bridge?.close();
    this.player.stop(true);
    this.output?.destroy();
    this.outputQueue.clear();
    try { this.connection?.destroy(); } catch { /* already destroyed */ }
    this.onClose(this);
  }
}
