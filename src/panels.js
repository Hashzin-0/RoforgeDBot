import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, TextDisplayBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';

export function installationUrl(applicationId, guildId) {
  if (!/^\d{17,20}$/.test(applicationId ?? '') || !/^\d{17,20}$/.test(guildId ?? '')) return undefined;
  const permissions = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.Connect | PermissionFlagsBits.Speak;
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: applicationId, scope: 'bot', permissions: permissions.toString(),
    guild_id: guildId, disable_guild_select: 'true',
  }).toString();
  return url.toString();
}

export function guiPanel({ guildId, secondaryId, installed, occupied, total }) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('## Gui · Chamadas do Roforge'))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `Guis ocupados neste servidor: **${occupied}/${total}**. Entre em um canal de voz e solicite o Gui. Ao entrar ou participar, sua fala será enviada ao Gemini para identificar o destinatário e responder. As respostas serão ouvidas no canal.`
    ));
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('gui:join').setLabel('Entrar na chamada').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('gui:participate').setLabel('Participar').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('gui:leave').setLabel('Sair').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('gui:refresh').setLabel('Atualizar').setStyle(ButtonStyle.Secondary),
  );
  container.addActionRowComponents(row);
  const url = installationUrl(secondaryId, guildId);
  if (!installed && url) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent('O Gui de voz ainda não está neste servidor. Um administrador com permissão de gerenciar servidor pode instalá-lo.'));
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Instalar Gui de voz').setStyle(ButtonStyle.Link).setURL(url)
    ));
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

// Requests live only while this process is running.
export class PendingCalls {
  constructor(ttl = 600000, now = Date.now) { this.ttl = ttl; this.now = now; this.items = new Map(); }
  key(guildId, userId) { return guildId + ':' + userId; }
  add(request) {
    this.items.set(this.key(request.guildId, request.userId), { ...request, expiresAt: this.now() + this.ttl });
  }
  remove(guildId, userId) { this.items.delete(this.key(guildId, userId)); }
  forGuild(guildId) {
    const result = [];
    for (const [key, request] of this.items) {
      if (request.expiresAt <= this.now()) this.items.delete(key);
      else if (request.guildId === guildId) result.push(request);
    }
    return result;
  }
}
