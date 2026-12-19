import { Client, GatewayIntentBits, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { readConfig } from './config.js';
import { voiceNotice } from './commands.js';
import { VoiceSession } from './session.js';
import { availableBot, sessionKey } from './pool.js';
import { createHealthServer, listenHealth, readPort } from './health.js';
import { registerGuildCommands } from './registration.js';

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

// Only the primary receives message events. The voice worker has no
// message/interaction handlers and never sends text messages.
primary.on('messageCreate', async (message) => {
  if (!message.inGuild() || message.author.bot || !message.mentions.users.has(primary.user.id)) return;
  try {
    await message.reply({
      content: 'Gui disponível. Use /gui entrar, /gui sair ou /gui status para controlar a chamada.',
      allowedMentions: { repliedUser: false, parse: [] },
    });
  } catch { console.error('Falha ao responder menção do Gui principal.'); }
});

primary.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'gui' || !interaction.inGuild()) return;
  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();
  const inGuild = () => [...sessions.values()].filter((session) => session.channel.guild.id === guildId);
  const reply = (content) => interaction.deferred
    ? interaction.editReply({ content })
    : interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    if (sub === 'status') {
      return await reply(inGuild().length + '/' + bots.length + ' Guis ocupados neste servidor.');
    }
    if (sub === 'sair') {
      const owned = inGuild().find((session) => session.ownerId === interaction.user.id);
      if (!owned) return await reply('Você não iniciou uma chamada ativa.');
      owned.close();
      return await reply('Chamada encerrada.');
    }
    if (sub !== 'entrar') return;
    await interaction.deferReply();
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const channel = member.voice.channel;
    if (!channel || channel.type !== ChannelType.GuildVoice) return await reply('Entre em um canal de voz primeiro.');
    if (inGuild().some((session) => session.channel.id === channel.id)) return await reply('Já existe um Gui neste canal.');
    const candidates = new Map();
    for (const bot of bots) {
      if (!bot.isReady()) continue;
      const guild = bot.guilds.cache.get(guildId);
      const botChannel = guild?.channels.cache.get(channel.id);
      const permissions = botChannel?.permissionsFor(guild.members.me);
      if (permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
        candidates.set(bot, botChannel);
      }
    }
    const selected = availableBot(bots, sessions, guildId, (bot) => candidates.has(bot));
    if (!selected) return await reply('Nenhum Gui disponível com permissão neste canal.');
    const key = sessionKey(guildId, selected.user.id);
    const session = new VoiceSession(config, candidates.get(selected), interaction.user.id, (closed) => {
      if (sessions.get(key) === closed) sessions.delete(key);
    }, selected.user.id);
    sessions.set(key, session);
    try {
      await interaction.editReply(voiceNotice);
      await session.start();
      await interaction.followUp({ content: 'Gui conectado. Fale comigo no canal.', flags: MessageFlags.Ephemeral });
    } catch {
      session.close();
      console.error('Não foi possível iniciar a chamada. Confira credenciais, modelo e permissões.');
      await interaction.followUp({ content: 'Não foi possível iniciar a chamada. Consulte os logs do serviço.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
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
