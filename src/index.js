import { Client, GatewayIntentBits, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { readConfig } from './config.js';
import { voiceNotice } from './commands.js';
import { VoiceSession } from './session.js';

const config = readConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const sessions = new Map();

client.once('ready', () => console.log('Gui conectado como ' + client.user.tag));
client.on('error', () => console.error('Erro no cliente Discord.'));

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'gui' || !interaction.inGuild()) return;
  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();
  const current = sessions.get(guildId);
  const reply = (content) => interaction.deferred
    ? interaction.editReply({ content })
    : interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    if (sub === 'status') {
      return await reply(current ? 'Gui ocupado em ' + current.channel.name + '.' : 'Gui disponível.');
    }
    if (sub === 'sair') {
      if (!current) return await reply('Nenhuma chamada ativa.');
      if (current.ownerId !== interaction.user.id) return await reply('Só quem iniciou pode encerrar.');
      current.close();
      return await reply('Chamada encerrada.');
    }
    if (sub !== 'entrar') return;
    if (current) return await reply('Gui já está ocupado em ' + current.channel.name + '.');
    await interaction.deferReply();
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const channel = member.voice.channel;
    if (!channel || channel.type !== ChannelType.GuildVoice) return await reply('Entre em um canal de voz primeiro.');
    const permissions = channel.permissionsFor(interaction.guild.members.me);
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
      return await reply('Gui precisa de permissão para ver, conectar e falar nesse canal.');
    }
    // Reserve before awaiting network operations to prevent two simultaneous joins.
    const session = new VoiceSession(config, channel, interaction.user.id, (closed) => {
      if (sessions.get(guildId) === closed) sessions.delete(guildId);
    });
    if (sessions.has(guildId)) return await reply('Gui já está ocupado.');
    sessions.set(guildId, session);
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

client.on('voiceStateUpdate', (before, after) => {
  const session = sessions.get(after.guild.id);
  if (!session) return;
  if (after.id === session.ownerId && before.channelId === session.channel.id && after.channelId !== session.channel.id) session.close();
  if (after.id === client.user?.id && before.channelId === session.channel.id && after.channelId !== session.channel.id) session.close();
});

function shutdown() {
  for (const session of [...sessions.values()]) session.close();
  client.destroy();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
await client.login(config.token).catch(() => {
  console.error('Falha no login do Discord. Confira DISCORD_TOKEN.');
  process.exitCode = 1;
});
