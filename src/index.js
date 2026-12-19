import { Client, GatewayIntentBits, ChannelType, PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { readConfig } from './config.js';
import { voiceNotice } from './commands.js';
import { VoiceSession } from './session.js';
import { availableBot, sessionKey } from './pool.js';
import { createHealthServer, listenHealth, readPort } from './health.js';
import { registerGuildCommands } from './registration.js';
import { guiPanel, installationUrl, PendingCalls } from './panels.js';

const config = readConfig();
const tokens = [config.token, config.token2].filter(Boolean);
const bots = tokens.map((_, index) => new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates,
    ...(index === 0 ? [GatewayIntentBits.GuildMessages] : []),
  ],
}));
const primary = bots[0];
const sessions = new Map();
const health = createHealthServer(() => bots.every((bot) => bot.isReady()));
await listenHealth(health, readPort());
console.log('Servidor HTTP de saúde iniciado.');

for (const bot of bots) {
  bot.once('ready', () => console.log('Gui conectado como ' + bot.user.tag));
  bot.on('error', () => console.error('Erro no cliente Discord.'));
  bot.on('voiceStateUpdate', (before, after) => {
    for (const session of [...sessions.values()]) {
      if (session.channel.guild.id !== after.guild.id) continue;
      if ((after.id === session.ownerId || after.id === session.group) &&
          before.channelId === session.channel.id && after.channelId !== session.channel.id) session.close();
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

function reserveSession(guildId, channel, userId) {
  if (guildSessions(guildId).some((session) => session.channel.id === channel.id)) return null;
  const candidates = new Map();
  for (const bot of bots) {
    if (!bot.isReady()) continue;
    const guild = bot.guilds.cache.get(guildId);
    const botChannel = guild?.channels.cache.get(channel.id);
    const permissions = guild?.members.me && botChannel?.permissionsFor(guild.members.me);
    if (permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) candidates.set(bot, botChannel);
  }
  const selected = availableBot(bots, sessions, guildId, (bot) => candidates.has(bot));
  if (!selected) return null;
  const key = sessionKey(guildId, selected.user.id);
  const session = new VoiceSession(config, candidates.get(selected), userId, (closed) => {
    if (sessions.get(key) === closed) sessions.delete(key);
    void refreshPanels(guildId);
  }, selected.user.id);
  sessions.set(key, session);
  return session;
}

async function startReserved(session, announce) {
  try {
    // The notice must be visible before any voice is received.
    await announce();
    await session.start();
    void refreshPanels(session.channel.guild.id);
    return true;
  } catch {
    session.close();
    console.error('Não foi possível iniciar a chamada. Confira credenciais, modelo e permissões.');
    return false;
  }
}

async function resumePending(guildId) {
  const guild = primary.guilds.cache.get(guildId);
  if (!guild) return;
  for (const request of pending.forGuild(guildId)) {
    pending.remove(guildId, request.userId);
    // Require the original requester to remain in the requested channel.
    const channel = guild.voiceStates.cache.get(request.userId)?.channel;
    if (!channel || channel.id !== request.channelId) continue;
    const session = reserveSession(guildId, channel, request.userId);
    if (!session) continue;
    const textChannel = await primary.channels.fetch(request.textChannelId).catch(() => null);
    if (!textChannel?.isTextBased() || textChannel.guildId !== guildId) {
      session.close();
      continue;
    }
    await startReserved(session, () => textChannel.send(voiceNotice));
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
  if (!message.inGuild() || message.author.bot || !message.mentions.users.has(primary.user.id)) return;
  try {
    await message.reply({
      content: 'Gui disponível. Use /gui painel para publicar o painel ou /gui entrar para chamar.',
      allowedMentions: { repliedUser: false, parse: [] },
    });
  } catch { console.error('Falha ao responder menção do Gui principal.'); }
});

primary.on('interactionCreate', async (interaction) => {
  if (!interaction.inGuild()) return;
  const isCommand = interaction.isChatInputCommand() && interaction.commandName === 'gui';
  const isPanel = interaction.isButton() && ['gui:join', 'gui:leave', 'gui:refresh'].includes(interaction.customId);
  if (!isCommand && !isPanel) return;
  const guildId = interaction.guildId;
  const sub = isCommand ? interaction.options.getSubcommand() :
    ({ 'gui:join': 'entrar', 'gui:leave': 'sair', 'gui:refresh': 'refresh' })[interaction.customId];
  const reply = (content) => interaction.deferred
    ? interaction.editReply({ content })
    : interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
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
    if (sub === 'status') return await reply(guildSessions(guildId).length + '/' + bots.length + ' Guis ocupados neste servidor.');
    if (sub === 'sair') {
      pending.remove(guildId, interaction.user.id);
      const owned = guildSessions(guildId).find((session) => session.ownerId === interaction.user.id);
      if (!owned) return await reply('Nenhuma chamada ativa sua. Solicitações pendentes foram canceladas.');
      owned.close();
      return await reply('Chamada encerrada.');
    }
    if (sub !== 'entrar') return;
    await interaction.deferReply();
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const channel = member.voice.channel;
    if (!channel || channel.type !== ChannelType.GuildVoice) return await reply('Entre em um canal de voz primeiro.');
    if (guildSessions(guildId).some((session) => session.channel.id === channel.id)) return await reply('Já existe um Gui neste canal.');
    const session = reserveSession(guildId, channel, interaction.user.id);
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
    const success = await startReserved(session, () => interaction.editReply(voiceNotice));
    await interaction.followUp({ content: success ? 'Gui conectado. Fale comigo no canal.' : 'Não foi possível iniciar a chamada. Consulte os logs.', flags: MessageFlags.Ephemeral });
  } catch {
    console.error('Falha ao processar comando.');
    if (!interaction.replied || interaction.deferred) await reply('Não foi possível processar o comando.').catch(() => {});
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
  await Promise.all(bots.map((bot, i) => bot.login(tokens[i])));
  if (bots.length === 2 && bots[0].user.id === bots[1].user.id) {
    throw new Error('As duas identidades Discord devem ser diferentes.');
  }
  if (process.env.REGISTER_COMMANDS === 'true') {
    await registerGuildCommands(readConfig(process.env, 'register'));
    console.log('Comando /gui registrado no servidor de teste.');
  }
} catch {
  console.error('Falha ao iniciar o Discord ou registrar comandos. Confira as credenciais e IDs.');
  shutdown();
  process.exitCode = 1;
}
