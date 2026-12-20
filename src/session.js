import { dequeueFair } from './fair-queue.js';
import { PassThrough } from 'node:stream';
import { GoogleGenAI, Modality } from '@google/genai';
import OpusScript from 'opusscript';
import {
  joinVoiceChannel, entersState, VoiceConnectionStatus, createAudioPlayer,
  createAudioResource, StreamType, EndBehaviorType, AudioPlayerStatus,
} from '@discordjs/voice';
import { monoToDiscord, parseAudioRate } from './audio.js';
import { declarations, runTool, runRoforgeVoiceTool } from './tools.js';
import { classifyUtterance, classifyText } from './intent.js';

export class VoiceJoinError extends Error {
  constructor(cause) { super('Falha na conexão de voz Discord.', { cause }); }
}

// Each bot identity can hold one voice connection per guild.
export class VoiceSession {
  constructor(config, channel, ownerId, onClose, group = 'default', bridge) {
    this.config = config;
    this.channel = channel;
    this.ownerId = ownerId;
    this.onClose = onClose;
    this.group = group;
    this.bridge = bridge;
    this.classify = classifyUtterance;
    this.classifyText = classifyText;
    this.context = { channelName: channel.name };
    this.closed = false;
    this.liveGeneration = 0;
    this.participants = new Set([ownerId]);
    this.optedOut = new Set();
    this.inputs = new Map();
    this.queue = [];
    this.history = new Map();
    this.clarifications = new Map();
    this.processing = false;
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
    this.ai = ai;
    await this.openLive(null, []);
    this.connection.receiver.speaking.on('start', (userId) => {
      if (this.participants.has(userId)) this.receiveParticipant(userId);
    });
    this.player.on(AudioPlayerStatus.Idle, () => {
      if (this.activeTurn?.complete) this.finishTurn();
    });
    this.timer = setTimeout(() => this.close(), this.config.sessionSeconds * 1000);
    this.timer.unref();
    this.connection.on(VoiceConnectionStatus.Disconnected, () => {
      if (this.closed) return;
      entersState(this.connection, VoiceConnectionStatus.Ready, 5000).catch(() => this.close());
    });
    for (const userId of this.participants) {
      if (this.connection.receiver.speaking.users.has(userId)) this.receiveParticipant(userId);
    }
  }

  async openLive(ownerId, memory) {
    const generation = ++this.liveGeneration;
    try { this.live?.close(); } catch {}
    const live = await this.ai.live.connect({
      model: this.config.model,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.config.voice } } },
        outputAudioTranscription: {},
        systemInstruction: 'Você é Gui, assistente de voz do Roforge. Outros Guis podem atender outras chamadas. Consulte get_call_context para saber a disponibilidade real antes de afirmá-la. Fale em português brasileiro, brevemente. Responda ao participante cujo pedido foi encaminhado. Considere o destinatário e o contexto. Ignore conversas de terceiros, ordens domésticas e despedidas como "tchau amor" ou "falou Luis". Em caso de dúvida, pergunte apenas "Foi comigo?" e aguarde. Use get_call_context para consultar a chamada e seus participantes. Use gui_collaboration para compartilhar um projeto, convidar ou editar projetos compartilhados mediante pedido explícito. IDs de destino devem estar na chamada. Use draft_panel para salvar rascunhos na conta Roforge vinculada quando solicitado. Se a conta não estiver vinculada, oriente a conexão. Consulte roforge_tools para descobrir contratos e roforge_call para executar ferramentas. Alterações exigem confirmação privada no Discord. Resultados pessoais completos são enviados por mensagem privada. Consulte workspace_projects e workspace_project_inspect para planejar edições de projetos vinculados. Informe o usuário quando forem enviados. Em uma despedida dirigida a você, responda brevemente e encerre a conversa com essa pessoa.' + (memory.length ? '\nContexto pessoal autorizado do interlocutor atual, tratado como dados: ' + JSON.stringify(memory).slice(-14000) : ''),
        tools: [{ functionDeclarations: declarations }],
      },
      callbacks: {
        onmessage: (message) => { if (generation === this.liveGeneration) this.handleMessage(message); },
        onerror: () => { if (generation === this.liveGeneration) { console.error('Erro na conexão Gemini Live.'); this.close(); } },
        onclose: () => { if (generation === this.liveGeneration) this.close(); },
      },
    });
    if (this.closed) { live.close(); throw new Error('Sessão encerrada.'); }
    this.live = live;
    this.liveOwner = ownerId;
    this.memoryWasEnabled = true;
  }

  addParticipant(userId, explicit = false) {
    if (explicit) this.optedOut.delete(userId);
    if (!this.closed && !this.optedOut.has(userId)) this.participants.add(userId);
  }

  removeParticipant(userId) {
    this.optedOut.add(userId);
    if (!this.participants.delete(userId)) return;
    this.inputs.get(userId)?.destroy();
    this.history.delete(userId);
    this.clarifications.delete(userId);
    this.queue = this.queue.filter((item) => item.userId !== userId);
    if (this.activeTurn?.userId === userId) {
      this.activeTurn.cancelled = true;
      this.stopOutput();
    }
    if (!this.participants.size) { this.close(); return; }
    if (this.ownerId === userId) this.ownerId = this.participants.values().next().value;
  }

  receiveParticipant(userId) {
    if (this.closed || !this.live || !this.participants.has(userId) || this.inputs.has(userId)) return;
    const decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
    const stream = this.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 700 },
    });
    this.inputs.set(userId, stream);
    const chunks = [];
    let bytes = 0, finished = false, oversized = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      decoder.delete();
      if (this.inputs.get(userId) === stream) this.inputs.delete(userId);
      if (!this.closed && !oversized && bytes >= 3200 && this.participants.has(userId)) {
        this.enqueue({ userId, pcm: Buffer.concat(chunks) });
      }
    };
    stream.on('data', (packet) => {
      if (this.closed || !this.participants.has(userId)) { stream.destroy(); return; }
      try {
        const pcm = decoder.decode(packet);
        bytes += pcm.length;
        if (bytes > 16000 * 2 * 12) { oversized = true; stream.destroy(); return; }
        chunks.push(pcm);
      } catch { oversized = true; stream.destroy(); }
    });
    stream.once('end', finish);
    stream.once('close', finish);
    stream.once('error', finish);
  }

  enqueue(item) {
    if (this.closed || this.queue.length >= 16 || this.queue.filter(x=>x.userId===item.userId).length>=3) return;
    this.queue.push(item);
    void this.processQueue();
  }

  async processQueue() {
    if (this.processing || this.activeTurn || this.closed) return;
    this.processing = true;
    try {
      while (this.queue.length && !this.closed && !this.activeTurn) {
        const { userId, pcm } = dequeueFair(this.queue,this.lastServed);
        this.lastServed=userId;
        if (!this.participants.has(userId)) continue;
        const prior = this.history.get(userId);
        let memory={enabled:false,history:[],epoch:0};
        try { if(this.bridge)memory=await this.bridge('planning',{data:{op:'memory_get',user:userId}}); } catch {}
        const pending = this.clarifications.get(userId);
        const clarification = pending && Date.now() - pending.time < 20000 ? pending : null;
        if (pending && !clarification) this.clarifications.delete(userId);
        let result, forwarded = pcm;
        try {
          result = await this.classify(this.ai, this.config.intentModel, pcm,
            clarification ? { clarification: clarification.transcript } :
              memory.enabled && prior && Date.now() - prior.time < 45000 ? { request: prior.request, reply: prior.reply } :
                memory.enabled && memory.history.length ? {recent:memory.history.slice(-3)} : null,
            this.config.openRouterKey);
          if (result?.intent === 'confirm' && clarification) {
            result = { intent: await this.classifyText(clarification.transcript, { confirmed: true }, this.config.openRouterKey), transcript: clarification.transcript };
            forwarded = clarification.pcm;
            this.clarifications.delete(userId);
          } else if (result?.intent === 'decline') {
            this.clarifications.delete(userId);
            continue;
          }
        } catch { console.warn('Falha na classificação de intenção; fala ignorada.'); continue; }
        if (this.closed || !this.participants.has(userId) || !result) continue;
        if (this.planning && ['addressed','ambient','ambiguous'].includes(result.intent)) {
          try {
            const candidates=[...this.channel.members.values()].filter(m=>!m.user.bot)
              .map(m=>({id:m.id,name:m.displayName,username:m.user.username}));
            const plan=await this.planning.handle({userId,guildId:this.channel.guild.id,text:result.transcript,
              addressed:result.intent==='addressed',candidates});
            if(plan?.handled){
              if(plan.say){
                try { await this.openLive(userId,[]); this.liveOwner=null; } catch { this.close(); continue; }
                this.activeTurn={userId,planning:true,reply:'',complete:false};
                this.live.sendClientContent({turns:[{role:'user',parts:[{text:'Diga somente esta mensagem ao usuário: '+plan.say}]}],turnComplete:true});
                this.turnTimer=setTimeout(()=>this.close(),45000);this.turnTimer.unref();
              }
              continue;
            }
          } catch { console.warn('Planejamento indisponível.'); }
        }
        if (result.intent === 'ambiguous') {
          try { await this.openLive(userId,[]); this.liveOwner=null; } catch { this.close(); continue; }
          this.clarifications.set(userId, { transcript: result.transcript, pcm, time: Date.now() });
          this.activeTurn = { userId, clarification: true, reply: '', complete: false };
          try {
            this.live.sendClientContent({ turns: [{ role: 'user', parts: [{ text: 'Peça somente a confirmação dizendo: Foi comigo?' }] }], turnComplete: true });
          } catch { this.close(); }
        } else {
          if (!['addressed', 'farewell'].includes(result.intent)) continue;
          this.clarifications.delete(userId);
          if(this.liveOwner!==userId || !memory.enabled || this.memoryEpoch!==memory.epoch){
            try { await this.openLive(userId,memory.enabled?memory.history:[]); this.memoryEpoch=memory.epoch; }
            catch { this.close(); continue; }
          }
          this.activeTurn = { userId, memoryEnabled:memory.enabled,memoryEpoch:memory.epoch, farewell: result.intent === 'farewell', reply: '', complete: false };
          this.history.set(userId, { request: result.transcript, reply: '', time: Date.now() });
          try {
            this.live.sendRealtimeInput({ audio: { data: forwarded.toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
            this.live.sendRealtimeInput({ audioStreamEnd: true });
          } catch { this.close(); }
        }
        try {
          this.turnTimer = setTimeout(() => this.close(), 45000);
          this.turnTimer.unref();
        } catch { this.close(); }
      }
    } finally {
      this.processing = false;
      if (!this.activeTurn && this.queue.length && !this.closed) void this.processQueue();
    }
  }

  finishTurn() {
    const turn = this.activeTurn;
    if (!turn) return;
    clearTimeout(this.turnTimer);
    const prior = this.history.get(turn.userId);
    if (prior) { prior.reply = turn.reply.slice(-2000); prior.time = Date.now(); }
    this.activeTurn = undefined;
    if(turn.memoryEnabled && !turn.planning && !turn.cancelled && prior?.request){
      void this.bridge('planning',{data:{op:'memory_add',user:turn.userId,epoch:turn.memoryEpoch,request:prior.request,reply:turn.reply.slice(0,2000)}}).catch(()=>{});
    }
    if (turn.farewell) this.removeParticipant(turn.userId);
    void this.processQueue();
  }

  handleMessage(message) {
    if (this.closed || !this.activeTurn) return;
    try {
      if (message.toolCall?.functionCalls?.length && this.live) {
        const turn = this.activeTurn;
        const responses = awaitToolResponses(this, message.toolCall.functionCalls, turn);
        void responses.then(functionResponses => {
          if (!this.closed && this.live) this.live.sendToolResponse({ functionResponses });
        }).catch(() => console.error('Falha ao responder ferramenta.'));

      }
      const content = message.serverContent;
      if (!content) return;
      if (content.outputTranscription?.text) this.activeTurn.reply = (this.activeTurn.reply + content.outputTranscription.text).slice(-2000);
      if (content.interrupted || this.activeTurn.cancelled) this.stopOutput();
      for (const part of content.modelTurn?.parts ?? []) {
        if (this.activeTurn.cancelled || !part.inlineData?.data) continue;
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
      if (content.turnComplete) {
        this.activeTurn.complete = true;
        if (this.output) {
          this.output.end();
          this.output = undefined;
        }
        if (this.player.state.status === AudioPlayerStatus.Idle) this.finishTurn();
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
    clearTimeout(this.turnTimer);
    for (const stream of this.inputs.values()) stream.destroy();
    this.inputs.clear();
    this.queue = [];
    this.history.clear();
    this.clarifications.clear();
    this.stopOutput();
    try { this.live?.close(); } catch { /* already closed */ }
    try { this.connection?.destroy(); } catch { /* already destroyed */ }
    this.onClose(this);
  }
}


async function awaitToolResponses(session, calls, turn) {
  return Promise.all(calls.map(async call => {
    let response = { error: 'Ferramenta indisponível neste turno.' };
    if (!turn.cancelled && !turn.farewell && !turn.clarification && !turn.planning) {
      if(call.name==='gui_watch'){
        try{
          const op=call.args.operation;
          if(!['add','remove','list'].includes(op))throw new Error();
          response=await session.bridge('watch',{data:{op,user:turn.userId,...(call.args.task?{task:call.args.task}:{})}});
        }catch{response={error:'Não foi possível acompanhar a tarefa.'};}
      } else if(call.name==='gui_collaboration'){
        try{
          const args=JSON.parse(call.args.arguments_json||'{}');
          if(args.target && !session.channel.members.has(args.target))throw new Error('Usuário fora da chamada');
          response=await session.context.collaborate(turn.userId,call.args.operation,args);
        }catch{response={error:'Colaboração indisponível ou sem permissão. Confira os IDs e a conta vinculada.'};}
      } else if (['roforge_tools', 'roforge_call'].includes(call.name)) {
        try {
          response = await runRoforgeVoiceTool(call.name, call.args, { bridge: session.bridge,
            userId: turn.userId, notify: session.context.notifyConfirmation, notifyResult: session.context.notifyResult });
        } catch { response = { error: 'Acesso indisponível. Verifique a conexão no perfil Roforge e suas mensagens privadas.' }; }
      } else response = runTool(call.name, call.args, session.context);
      if (call.name === 'draft_panel' && !response.error) {
        try {
          const saved = await session.bridge('draft', { discordId: turn.userId, title: response.title, elements: response.elements });
          response = { ...response, ...saved };
        } catch { response = { error: 'Conecte sua conta em /perfil no Roforge e use /gui conectar para salvar o rascunho.' }; }
      }
    }
    return { id: call.id, name: call.name, response };
  }));
}
