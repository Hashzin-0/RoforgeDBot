import { Client, Partials, GatewayIntentBits, ChannelType, PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { readConfig } from './config.js';
import { voiceNotice } from './commands.js';
import { VoiceSession, VoiceJoinError } from './session.js';
import { getVoiceConnection } from '@discordjs/voice';
import { once } from 'node:events';
import { availableBot, sessionKey } from './pool.js';
import { createHealthServer, listenHealth, readPort } from './health.js';
import { registerGuildCommands } from './registration.js';
import { guiPanel, installationUrl, PendingCalls } from './panels.js';
import { createBridge } from './bridge.js';
import { parseArguments, resultPayload, prepareTool, findTools, sendConfirmation, readArgumentsAttachment } from './roforge.js';
import { PlanningController, summarizePlan } from './planning.js';
import { collaborate, handleCollabButton } from './collaboration.js';
import { answerMention } from './text-agent.js';
import { createPrivacy, parseConsentId, consentRow, consentText, noticeText } from './privacy.js';

const config = readConfig();
const tokens = [config.token, config.token2].filter(Boolean);
const bots = tokens.map((_, index) => new Client({
  partials:[Partials.Channel],
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates,
    ...(index === 0 ? [GatewayIntentBits.GuildMessages,GatewayIntentBits.DirectMessages] : []),
  ],
}));
const primary = bots[0];
const sessions = new Map();
const bridge = createBridge(config);
const sendPrivate=async(id,payload)=>(await primary.users.fetch(id)).send(payload);
const planning=new PlanningController(bridge,config.openRouterKey,sendPrivate);
const privacy = createPrivacy(bridge, primary, sessions);
const reconcileSafely = async (guild, userId) => {
  try { await privacy.reconcile(guild, userId); }
  catch {
    console.error('Falha ao aplicar privacidade de voz; encerrando chamadas afetadas.');
    for (const session of [...sessions.values()]) if (session.channel.guild.id === guild.id) session.close();
  }
};
const reconcileChannelSafely = async (guild, channelId) => {
  try { await privacy.reconcileChannel(guild, channelId); }
  catch {
    console.error('Falha ao aplicar privacidade do canal.');
    for (const session of [...sessions.values()]) if (session.channel.guild.id === guild.id && session.channel.id === channelId) session.close();
  }
};
const health = createHealthServer(() => bots.every((bot) => bot.isReady()));
await listenHealth(health, readPort());
console.log('Servidor HTTP de saúde iniciado.');

for (const bot of bots) {
  bot.once('clientReady', () => console.log('Gui conectado como ' + bot.user.tag + ' | application ID: ' + bot.application.id));
  bot.on('error', () => console.error('Erro no cliente Discord.'));
  bot.on('voiceStateUpdate', (before, after) => {
    const primaryGuild = primary.guilds.cache.get(after.guild.id);
    if (bot === primary && primaryGuild && before.channelId !== after.channelId) {
      void reconcileSafely(primaryGuild, after.id);
      if (after.channelId && bots.some(b => b.user?.id === after.id)) void reconcileChannelSafely(primaryGuild, after.channelId);
    }
    for (const session of [...sessions.values()]) {
      if (session.channel.guild.id !== after.guild.id) continue;
      if (before.channelId !== session.channel.id || after.channelId === session.channel.id) continue;
      if (after.id === session.group) session.close();
      else {
        if (session.participants.has(after.id)) session.removeParticipant(after.id);
        session.optedOut.delete(after.id);
      }
    }
  });
}

// Panels and pending requests are scoped to this process.
const pending = new PendingCalls();
const panels = new Map();
const guildSessions = (guildId) => [...sessions.values()].filter((session) => session.channel.guild.id === guildId);
const panelData = (guildId) => guiPanel({
  guildId, secondaryId: bots[1]?.application?.id,
  installed: Boolean(bots[1]?.guilds.cache.has(guildId)),
  occupied: guildSessions(guildId).length, total: bots.length,
});
async function refreshPanels(guildId) {
  for (const [id, message] of panels) {
    if (message.guildId !== guildId) continue;
    try {
      const { components } = panelData(guildId);
      await message.edit({ components });
    } catch { panels.delete(id); }
  }
}

async function reserveSession(guildId, channel, userId, excluded = new Set()) {
  const candidates = new Map();
  const reasons = [];
  for (const bot of bots) {
    if (excluded.has(bot.user?.id)) { reasons.push('tentativa anterior falhou'); continue; }
    if (!bot.isReady()) { reasons.push('offline'); continue; }
    const guild = bot.guilds.cache.get(guildId);
    if (!guild?.available) { reasons.push('fora do servidor ou indisponível'); continue; }
    const key = sessionKey(guildId, bot.user.id);
    if (sessions.has(key) || getVoiceConnection(guildId, bot.user.id) || guild.members.me?.voice.channelId) {
      reasons.push('ocupado'); continue;
    }
    try {
      const [botChannel, me] = await Promise.all([
        guild.channels.cache.get(channel.id) ?? guild.channels.fetch(channel.id),
        guild.members.me ?? guild.members.fetchMe(),
      ]);
      const permissions = botChannel?.permissionsFor(me);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
        reasons.push('sem permissão de voz'); continue;
      }
      candidates.set(bot, botChannel);
      reasons.push('disponível');
    } catch { reasons.push('falha ao consultar canal ou membro'); }
  }
  // Recheck after asynchronous lookups so simultaneous requests cannot reserve the same slot.
  if (guildSessions(guildId).some((session) => session.channel.id === channel.id)) return null;
  const currentChannel = primary.guilds.cache.get(guildId)?.voiceStates.cache.get(userId)?.channelId;
  if (currentChannel !== channel.id) return null;
  const selected = availableBot(bots, sessions, guildId, (bot) =>
    candidates.has(bot) && !getVoiceConnection(guildId, bot.user.id) &&
    !bot.guilds.cache.get(guildId)?.members.me?.voice.channelId);
  if (!selected) {
    console.warn('Nenhum Gui elegível no servidor ' + guildId + ': ' + reasons.join(' | '));
    return null;
  }
  const key = sessionKey(guildId, selected.user.id);
  const session = new VoiceSession(config, candidates.get(selected), userId, (closed) => {
    if (sessions.get(key) === closed) sessions.delete(key);
    const guild = primary.guilds.cache.get(guildId);
    if (guild) void reconcileChannelSafely(guild, channel.id);
    void refreshPanels(guildId);
  }, selected.user.id, bridge);
  session.planning=planning;
  session.context.getMembers=()=>[...channel.members.values()].filter(m=>!m.user.bot).map(m=>({id:m.id,name:m.displayName}));
  session.context.collaborate=(user,op,args)=>collaborate(bridge,user,op,args,sendPrivate);
  session.context.notifyResult = async (result) => {
    const user = await primary.users.fetch(session.activeTurn.userId);
    await user.send(resultPayload(result));
  };
  session.context.notifyConfirmation = async (pending, args) => {
    const user = await primary.users.fetch(session.activeTurn.userId);
    await sendConfirmation(user, pending, args);
  };
  session.context.getGuiStatus = () => bots.map((bot, i) => ({
    gui: i + 1, online: bot.isReady(), installed: bot.guilds.cache.has(guildId),
    busy: Boolean(bot.user && sessions.has(sessionKey(guildId, bot.user.id))),
  }));
  sessions.set(key, session);
  console.log('Gui ' + selected.application.id + ' selecionado para o canal ' + channel.id);
  return session;
}

async function startReserved(session, announce) {
  try {
    await announce();
    await session.start();
    const guild = primary.guilds.cache.get(session.channel.guild.id);
    if (guild) await reconcileChannelSafely(guild, session.channel.id);
    if (session.closed) return 'failed';
    void refreshPanels(session.channel.guild.id);
    return 'ok';
  } catch (error) {
    session.close();
    const voiceFailure = error instanceof VoiceJoinError;
    console.error(voiceFailure ? 'Falha na conexão de voz Discord.' : 'Falha ao iniciar a sessão Gemini ou anunciar a chamada.');
    return voiceFailure ? 'voice' : 'failed';
  }
}

async function connectReserved(session, announce, userId) {
  const guildId = session.channel.guild.id;
  const channel = session.channel;
  const excluded = new Set();
  let announced = false;
  while (session) {
    excluded.add(session.group);
    const result = await startReserved(session, async () => {
      if (!announced) { await announce(); announced = true; }
    });
    if (result === 'ok') return true;
    if (result !== 'voice') return false;
    session = await reserveSession(guildId, channel, userId, excluded);
  }
  return false;
}

async function resumePending(guildId) {
  const guild = primary.guilds.cache.get(guildId);
  if (!guild) return;
  for (const request of pending.forGuild(guildId)) {
    pending.remove(guildId, request.userId);
    // Require the original requester to remain in the requested channel.
    const channel = guild.voiceStates.cache.get(request.userId)?.channel;
    if (!channel || channel.id !== request.channelId) continue;
    const session = await reserveSession(guildId, channel, request.userId);
    if (!session) continue;
    const textChannel = await primary.channels.fetch(request.textChannelId).catch(() => null);
    if (!textChannel?.isTextBased() || textChannel.guildId !== guildId) {
      session.close();
      continue;
    }
    await connectReserved(session, () => textChannel.send(voiceNotice), request.userId);
  }
}

if (bots[1]) {
  bots[1].on('guildCreate', (guild) => {
    void refreshPanels(guild.id);
    void resumePending(guild.id).catch(() => console.error('Falha ao retomar chamadas pendentes.'));
  });
  bots[1].on('guildDelete', (guild) => { void refreshPanels(guild.id); });
}
primary.on('voiceStateUpdate', (before, after) => {
  if (before.channelId !== after.channelId) pending.remove(after.guild.id, after.id);
});

// Only the primary receives message events. The voice worker has no
// message/interaction handlers and never sends text messages.
primary.on('messageCreate', async (message) => {
  if(!message.inGuild()&&!message.author.bot){
    const current=planning.dmPlans.get(message.author.id);
    if(current){
      try{
        if(message.content.trim().toLowerCase()==='sair'){planning.dmPlans.delete(message.author.id);return;}
        if(message.content.trim().toLowerCase()==='resumir'){
          const {plan}=await planning.call({op:'get',user:message.author.id,guild:current.guildId,id:current.planId});
          const summary=await summarizePlan(plan,config.openRouterKey);
          await planning.call({op:'summary',user:message.author.id,guild:current.guildId,id:current.planId,revision:plan.revision,summary});
          await message.reply(summary.slice(0,1900));return;
        }
        const {plan}=await planning.call({op:'contribute',user:message.author.id,guild:current.guildId,id:current.planId,text:message.content.slice(0,2000)});
        if(plan.entries.length%3===0)void planning.refreshSummary(message.author.id,current.guildId,plan).catch(()=>{});
        await message.reply('Ideia adicionada ao seu planejamento privado.');
      }catch{await message.reply('Não foi possível adicionar a ideia.').catch(()=>{});}
    }
    return;
  }
  if (!message.inGuild() || message.author.bot || !message.mentions.users.has(primary.user.id)) return;
  try {
    const channel=message.member?.voice?.channel;
    const members=channel?[...channel.members.values()]:[message.member,...message.mentions.members?.values()??[]].filter(Boolean);
    const planned=await planning.handle({userId:message.author.id,guildId:message.guildId,text:message.content,
      addressed:true,candidates:members.filter(m=>!m.user.bot).map(m=>({id:m.id,name:m.displayName,username:m.user.username}))});
    if(planned?.handled){
      if(planned.say)await message.author.send(planned.say);
      await message.reply({content:'Planejamento atualizado em mensagem privada.',allowedMentions:{repliedUser:false,parse:[]}});
      return;
    }
    await answerMention(message, bridge, config.openRouterKey);
    await message.reply({ content: 'Resposta enviada por mensagem privada.', allowedMentions: { repliedUser: false, parse: [] } });
  } catch {
    await message.reply({ content: 'Não consegui concluir. Conecte sua conta em /perfil e permita mensagens privadas, ou use /roforge.',
      allowedMentions: { repliedUser: false, parse: [] } }).catch(() => {});
  }
});

primary.on('guildCreate', async (guild) => {
  try {
    const owner = await guild.fetchOwner();
    await owner.send('O Gui do Roforge foi instalado. Configure /gui privacidade ativar e publique este aviso no quadro de avisos do servidor: ' + noticeText);
  } catch { console.warn('Não foi possível avisar o dono do servidor ' + guild.id + '.'); }
});

primary.on('interactionCreate', async (interaction) => {
  if(interaction.isButton()&&await handleCollabButton(interaction,bridge))return;
  if(interaction.isChatInputCommand()&&interaction.commandName==='plano'){
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    try{
      const user=interaction.user.id,guild=interaction.guildId,sub=interaction.options.getSubcommand();
      const id=interaction.options.getString('id');
      if(sub==='listar'){const r=await planning.call({op:'list',user,guild});return await interaction.editReply(resultPayload(r));}
      if(!/^[0-9a-f-]{36}$/i.test(id??''))throw new Error();
      let r;
      if(sub==='ver')r=await planning.call({op:'get',user,guild,id});
      if(sub==='resumir'){
        const {plan}=await planning.call({op:'get',user,guild,id});
        const summary=await summarizePlan(plan,config.openRouterKey);
        await planning.call({op:'summary',user,guild,id,revision:plan.revision,summary});
        r={summary};
      }
      if(sub==='sair')r=await planning.call({op:'leave',user,guild,id});
      if(sub==='fechar')r=await planning.call({op:'close',user,guild,id});
      if(sub==='ideia')r=await planning.call({op:'contribute',user,guild,id,text:interaction.options.getString('texto',true)});
      if(sub==='membros'){
        const target=interaction.options.getUser('usuario',true).id,action=interaction.options.getString('acao',true);
        if(action==='add'){const member=await interaction.guild.members.fetch(target);if(member.user.bot)throw new Error();}
        r=await planning.call({op:'members',user,guild,id,add:action==='add'?[target]:[],remove:action==='remove'?[target]:[]});
      }
      if(sub==='retomar'){
        r=await planning.call({op:'get',user,guild,id});
        const key=guild+':'+user;
        planning.selected.set(key,id);planning.active.add(id);
        if(r.plan.private_chat){planning.dmPlans.set(user,{guildId:guild,planId:id});await sendPrivate(user,'Plano privado retomado. Envie suas ideias nesta DM.');}
      }
      return await interaction.editReply(resultPayload(r??{ok:true}));
    }catch{await interaction.editReply('Plano indisponível ou operação sem permissão.');}
    return;
  }
  if (interaction.isButton() && /^rf:confirm:[A-Za-z0-9_-]{32}$/.test(interaction.customId)) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const result = await bridge('tool_confirm', { discordId: interaction.user.id, code: interaction.customId.slice(11) });
      await interaction.editReply(resultPayload(result.result));
    } catch { await interaction.editReply('Confirmação inválida ou expirada.'); }
    return;
  }
  if (interaction.isAutocomplete() && interaction.commandName === 'roforge') {
    try {
      const { tools } = await bridge('tools', { discordId: interaction.user.id });
      const matches = findTools(tools, interaction.options.getFocused()).slice(0, 25);
      await interaction.respond(matches.map(t => ({ name: t.name.slice(0, 100), value: t.name })));
    } catch { await interaction.respond([]).catch(() => {}); }
    return;
  }
  if (interaction.isChatInputCommand() && interaction.commandName === 'roforge') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if(interaction.options.getSubcommand()==='acompanhar'){
        const op=interaction.options.getString('acao',true),task=interaction.options.getString('tarefa');
        const result=await bridge('watch',{data:{op,user:interaction.user.id,...(task?{task}:{})}});
        return await interaction.editReply(resultPayload(result));
      }
      if(interaction.options.getSubcommand()==='colaborar'){
        const action=interaction.options.getString('acao',true),args=parseArguments(interaction.options.getString('argumentos'));
        if(args.target)await interaction.guild.members.fetch(args.target);
        const result=await collaborate(bridge,interaction.user.id,action,args,sendPrivate);
        return await interaction.editReply(resultPayload(result));
      }
      if (interaction.options.getSubcommand() === 'ferramentas') {
        const { tools } = await bridge('tools', { discordId: interaction.user.id });
        const matches = findTools(tools, interaction.options.getString('busca') ?? '');
        await interaction.editReply(resultPayload(matches));
      } else {
        const attachment = interaction.options.getAttachment('arquivo');
        const inline = interaction.options.getString('argumentos');
        if (attachment && inline) throw new Error('Use apenas uma fonte de argumentos.');
        const args = attachment ? await readArgumentsAttachment(attachment) : parseArguments(inline);
        const result = await prepareTool(bridge, interaction.user.id, interaction.options.getString('ferramenta', true), args);
        if (result.confirmationRequired) {
          const { confirmationRow } = await import('./roforge.js');
          await interaction.editReply({ content: 'Confirme a operação ' + result.name + ' em até 2 minutos. Confira os argumentos no anexo.', 
            files: [{ attachment: Buffer.from(JSON.stringify(args, null, 2)), name: 'argumentos.json' }],
            components: [confirmationRow(result.code)] });
        } else await interaction.editReply(resultPayload(result.result));
      }
    } catch { await interaction.editReply('Operação indisponível. Verifique o JSON e renove o acesso em /perfil no Roforge.'); }
    return;
  }
  if (interaction.isButton()) {
    const consent = parseConsentId(interaction.customId);
    if (consent) {
      if (interaction.user.id !== consent.userId) return;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await bridge('consent', { guildId: consent.guildId, discordId: interaction.user.id, accepted: consent.accepted });
        const guild = primary.guilds.cache.get(consent.guildId);
        if (guild) await reconcileSafely(guild, interaction.user.id);
        await interaction.editReply(consent.accepted ? 'Consentimento registrado neste servidor.' : 'Você recusou o processamento. Saia do canal do Gui para recuperar o áudio.');
      } catch { await interaction.editReply('Não foi possível registrar sua escolha. Tente novamente.'); }
      return;
    }
  }
  if (!interaction.inGuild()) return;
  const isCommand = interaction.isChatInputCommand() && interaction.commandName === 'gui';
  const isPanel = interaction.isButton() && ['gui:join', 'gui:participate', 'gui:leave', 'gui:refresh'].includes(interaction.customId);
  if (!isCommand && !isPanel) return;
  const guildId = interaction.guildId;
  const sub = isCommand ? interaction.options.getSubcommand() :
    ({ 'gui:join': 'entrar', 'gui:participate': 'participar', 'gui:leave': 'sair', 'gui:refresh': 'refresh' })[interaction.customId];
  const reply = (content) => interaction.deferred
    ? interaction.editReply({ content })
    : interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    if (sub === 'conectar') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const code = interaction.options.getString('codigo');
      if (code) {
        await bridge('claim', { discordId: interaction.user.id, code });
        return await interaction.editReply('Conta Discord vinculada ao Roforge.');
      }
      const { ticket } = await bridge('connect_start', {
        discordId: interaction.user.id, guildId, channelId: interaction.channelId
      });
      if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new Error('Ticket inválido.');
      const url = new URL('/discord/conectar', config.bridgeUrl);
      url.searchParams.set('ticket', ticket);
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setStyle(ButtonStyle.Link).setLabel('Conectar ao Roforge').setURL(url.toString()));
      return await interaction.editReply({
        content: 'Abra o Roforge para vincular sua conta. Depois da autorização, você volta ao Discord automaticamente. O link expira em 10 minutos.',
        components: [row]
      });
    }
    if(sub==='memoria'){
      const action=interaction.options.getString('acao',true);
      await bridge('planning',{data:{op:'memory_set',user:interaction.user.id,...(action==='clear'?{clear:true}:{enabled:action==='on'})}});
      return await reply(action==='on'?'Memória pessoal ativada.':'Memória pessoal apagada.');
    }
    if (sub === 'privacidade') {
      const action = interaction.options.getString('acao', true);
      if (action === 'revogar') {
        await bridge('consent', { guildId, discordId: interaction.user.id, accepted: false });
        await reconcileSafely(interaction.guild, interaction.user.id);
        return await reply('Consentimento revogado neste servidor.');
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return await reply('Você precisa de Gerenciar Servidor.');
      await bridge('policy', { guildId, enabled: action === 'ativar' });
      if (action === 'desativar') {
        for (const session of guildSessions(guildId)) session.close();
        return await reply('Gui desativado neste servidor.');
      }
      await interaction.reply({ content: noticeText + ' Publique e fixe este aviso no quadro de avisos.', allowedMentions: { parse: [] } });
      return;
    }
    if (sub === 'painel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return await reply('Você precisa de Gerenciar Servidor para publicar o painel.');
      await interaction.reply(panelData(guildId));
      const message = await interaction.fetchReply();
      if (panels.size >= 100) panels.delete(panels.keys().next().value);
      panels.set(message.id, message);
      return;
    }
    if (sub === 'refresh') {
      const { components } = panelData(guildId);
      return await interaction.update({ components });
    }
    if (sub === 'status') {
      const states = bots.map((bot, i) => {
        const installed = bot.guilds.cache.has(guildId);
        const busy = bot.user && sessions.has(sessionKey(guildId, bot.user.id));
        return 'Gui ' + (i + 1) + ': ' + (!bot.isReady() ? 'offline' : !installed ? 'não instalado' : busy ? 'ocupado' : 'disponível');
      });
      return await reply(states.join('\n') + (bots.length < 2 ? '\nGui 2: configure DISCORD_TOKEN_2.' : ''));
    }
    if (sub === 'sair') {
      pending.remove(guildId, interaction.user.id);
      const owned = guildSessions(guildId).find((session) => session.participants.has(interaction.user.id));
      if (!owned) return await reply('Você não está participando de uma chamada do Gui. Solicitações pendentes foram canceladas.');
      owned.removeParticipant(interaction.user.id);
      return await reply('Sua participação foi encerrada.');
    }
    if (!['entrar', 'participar'].includes(sub)) return;
    await interaction.deferReply();
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const channel = member.voice.channel;
    if (!channel || channel.type !== ChannelType.GuildVoice) return await reply('Entre em um canal de voz primeiro.');
    const privacyState = await bridge('status', { guildId, discordId: interaction.user.id });
    if (!privacyState.enabled) return await reply('Um administrador precisa ativar /gui privacidade ativar neste servidor.');
    const primaryChannel = interaction.guild.channels.cache.get(channel.id);
    const permissions = primaryChannel?.permissionsFor(interaction.guild.members.me);
    if (!permissions?.has([PermissionFlagsBits.MuteMembers, PermissionFlagsBits.DeafenMembers])) {
      return await reply('O Gui principal precisa de Mute Members e Deafen Members neste canal para aplicar a política de consentimento.');
    }
    if (!privacyState.consented) {
      await privacy.notify(interaction.user, guildId);
      await reply('Sua confirmação é necessária antes de entrar.');
      return await interaction.followUp({content:consentText,components:[consentRow(guildId,interaction.user.id)],flags:MessageFlags.Ephemeral});
    }
    const existing = guildSessions(guildId).find((session) => session.channel.id === channel.id);
    if (existing) {
      if (existing.participants.has(interaction.user.id)) return await reply('Você já participa desta chamada.');
      await interaction.editReply(voiceNotice);
      if (existing.closed || interaction.guild.voiceStates.cache.get(interaction.user.id)?.channelId !== channel.id) {
        return await interaction.followUp({ content: 'A chamada mudou. Tente novamente.', flags: MessageFlags.Ephemeral });
      }
      existing.addParticipant(interaction.user.id, true);
      return await interaction.followUp({ content: 'Participação ativada. Chame o Gui quando quiser falar com ele.', flags: MessageFlags.Ephemeral });
    }
    if (sub === 'participar') return await reply('Não há Gui neste canal. Use /gui entrar para iniciar.');
    const session = await reserveSession(guildId, channel, interaction.user.id);
    if (!session) {
      const secondary = bots[1];
      const url = secondary?.isReady() && !secondary.guilds.cache.has(guildId)
        ? installationUrl(secondary.application?.id, guildId) : undefined;
      if (!url) return await reply('Nenhum Gui disponível com permissão neste canal.');
      pending.add({ guildId, userId: interaction.user.id, channelId: channel.id, textChannelId: interaction.channelId });
      return await interaction.editReply({
        content: 'O Gui de voz precisa ser instalado. Um administrador pode autorizar pelo link. Retomaremos se você continuar no canal em até 10 minutos.',
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Instalar Gui de voz').setURL(url))],
      });
    }
    pending.remove(guildId, interaction.user.id);
    const success = await connectReserved(session, () => interaction.editReply(voiceNotice), interaction.user.id);
    await interaction.followUp({ content: success ? 'Gui conectado. Fale comigo no canal.' : 'Não foi possível iniciar a chamada. Consulte os logs.', flags: MessageFlags.Ephemeral });
  } catch {
    console.error('Falha ao processar comando.');
    if (!interaction.replied || interaction.deferred) await reply('Não foi possível processar o comando. Confira a conexão com Roforge.').catch(() => {});
  }
});

function shutdown() {
  health.close();
  for (const session of [...sessions.values()]) session.close();
  for (const bot of bots) bot.destroy();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
try {
  await Promise.all(bots.map(async (bot, i) => {
    await Promise.all([
      once(bot, 'clientReady', { signal: AbortSignal.timeout(45000) }),
      bot.login(tokens[i]),
    ]);
  }));
  if (bots.length === 2 && bots[0].application.id === bots[1].application.id) {
    throw new Error('As duas identidades Discord devem ser diferentes.');
  }
  await bridge('ping');
  for (const guild of primary.guilds.cache.values()) {
    try {
      const { discordIds } = await bridge('holds', { guildId: guild.id });
      for (const userId of discordIds) await reconcileSafely(guild, userId);
    } catch { console.warn('Não foi possível restaurar restrições do servidor ' + guild.id); }
  }
  if (process.env.REGISTER_COMMANDS === 'true') {
    await registerGuildCommands(readConfig(process.env, 'register'), primary.application.id);
    console.log('Comando /gui registrado no servidor de teste.');
  }
} catch {
  console.error('Falha ao iniciar o Discord ou registrar comandos. Confira as credenciais e IDs.');
  shutdown();
  process.exitCode = 1;
}

// Poll only explicitly subscribed tasks. Leases are recorded in the backend.
let watching=false;
async function pollWatches(){
 if(watching||!primary.isReady())return;
 watching=true;
 try{
  const {watches}=await bridge('watch',{data:{op:'due'}});
  await Promise.all(watches.map(async({discord_id:user,task_id:task})=>{
   try{
    const r=await bridge('tool_prepare',{discordId:user,name:'get_task_status',args:{task_ids:[task]}});
    const data=JSON.parse(r.result.content[0].text),status=data.tasks?.[0]?.status;
    if(!['completed','failed','cancelled'].includes(status))return;
    await sendPrivate(user,'A tarefa '+task+' terminou com status '+status+'.');
    await bridge('watch',{data:{op:'finish',user,task}});
   }catch(error){
    if(String(error.message).includes('RENEW_ACCESS_IN_ROFORGE_PROFILE')){
     try{await sendPrivate(user,'Acompanhamento interrompido. Renove o acesso no perfil Roforge e use /roforge acompanhar novamente.');
      await bridge('watch',{data:{op:'finish',user,task}});}catch{}
    }
   }
  }));
 }catch{console.warn('Não foi possível consultar acompanhamentos.');}
 finally{watching=false;}
}
const watchTimer=setInterval(()=>void pollWatches(),60000);
watchTimer.unref();
