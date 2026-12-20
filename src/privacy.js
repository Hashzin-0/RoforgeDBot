import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
// Holds are recorded by Roforge before Discord server mute/deafen is applied.
export const consentText = 'O Gui do Roforge pode enviar sua fala ao Google para transcrição e o texto ao OpenRouter para identificar o destinatário e responder. Conversas ambientes podem ser processadas. Respostas faladas podem ser ouvidas por todos no canal. Até 24 pares de pedidos e respostas podem ser salvos na memória pessoal, ativada por padrão. Use /gui memoria para desativar e apagar. Planos compartilhados registram ideias dos participantes escolhidos. O bot não grava áudio em disco. Você pode revogar com /gui privacidade revogar. Enquanto não confirmar, o servidor poderá silenciar e ensurdecer sua conta neste canal. Você autoriza esse uso neste servidor?';
export const noticeText = 'Aviso de voz do Roforge: canais com o Gui processam fala dos participantes autorizados pelo Google e texto pelo OpenRouter para identificar pedidos. A memória pessoal é ativada por padrão e pode ser desativada com /gui memoria. Quem ainda não consentiu recebe uma DM e fica com microfone e áudio bloqueados pelo servidor enquanto estiver no canal. A participação é opcional. Use /gui privacidade revogar para retirar o consentimento.';
export const consentId = (yes, guildId, userId) => 'gui:consent:' + (yes ? 'yes' : 'no') + ':' + guildId + ':' + userId;
export function consentRow(guildId, userId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(consentId(true,guildId,userId)).setLabel('Autorizo').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(consentId(false,guildId,userId)).setLabel('Recusar').setStyle(ButtonStyle.Secondary),
  );
}
export function parseConsentId(id) {
  const match = /^gui:consent:(yes|no):(\d{17,20}):(\d{17,20})$/.exec(id);
  return match ? { accepted: match[1] === 'yes', guildId: match[2], userId: match[3] } : null;
}

export function createPrivacy(bridge, primary, sessions) {
  const locks = new Map(), notified = new Map();
  const sessionAt = (guildId, channelId) => [...sessions.values()].find(s =>
    s.channel.guild.id === guildId && s.channel.id === channelId && !s.closed);
  async function notify(user, guildId) {
    const key = guildId + ':' + user.id;
    if (Date.now() - (notified.get(key) ?? 0) < 600000) return;
    notified.set(key, Date.now());
    const buttons = consentRow(guildId,user.id);
    await user.send({ content: consentText + ' Servidor: ' + guildId, components: [buttons] }).catch(() => {
      notified.delete(key);
    });
  }
  async function reconcile(guild, userId) {
    const key = guild.id + ':' + userId;
    const prior = locks.get(key) ?? Promise.resolve();
    const task = prior.catch(() => {}).then(async () => {
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member || member.user.bot) return;
      const state = await bridge('status', { guildId: guild.id, discordId: userId });
      const channelId = member.voice.channelId;
      const session = sessionAt(guild.id, channelId);
      // Stop forwarding immediately on revocation or a channel change.
      for (const s of sessions.values()) {
        if (s.channel.guild.id === guild.id && s.participants.has(userId) &&
            (s.channel.id !== channelId || !state.enabled || !state.consented)) s.removeParticipant(userId);
      }
      if (state.hold && (!session || !state.enabled || state.consented || state.hold.channel_id !== channelId)) {
        if (!channelId) return; // Restore on the next voice connection.
        const patch = {};
        if (state.hold.muted) patch.mute = false;
        if (state.hold.deafened) patch.deaf = false;
        if (Object.keys(patch).length) await guild.members.edit(userId, patch, 'Restaurar estado anterior ao Gui');
        await bridge('release', { guildId: guild.id, discordId: userId });
      }
      if (!session || !state.enabled || !channelId) return;
      if (state.consented) { session.addParticipant(userId); return; }
      await notify(member.user, guild.id);
      if (state.hold?.channel_id === channelId) return;
      // Recheck after the DM/API calls so a moved user is never muted elsewhere.
      if (guild.voiceStates.cache.get(userId)?.channelId !== channelId) return;
      const muted = !member.voice.serverMute, deafened = !member.voice.serverDeaf;
      if (!muted && !deafened) return;
      await bridge('hold', { guildId: guild.id, discordId: userId, channelId, muted, deafened });
      try {
        if (guild.voiceStates.cache.get(userId)?.channelId !== channelId) {
          await bridge('release', { guildId: guild.id, discordId: userId }); return;
        }
        await guild.members.edit(userId, { ...(muted ? { mute: true } : {}), ...(deafened ? { deaf: true } : {}) }, 'Consentimento de voz do Roforge pendente');
      } catch (error) {
        await bridge('release', { guildId: guild.id, discordId: userId }).catch(() => {});
        throw error;
      }
    });
    locks.set(key, task);
    try { await task; } finally { if (locks.get(key) === task) locks.delete(key); }
  }
  async function reconcileChannel(guild, channelId) {
    const ids = [...guild.voiceStates.cache.values()].filter(s => s.channelId === channelId).map(s => s.id);
    const results = await Promise.allSettled(ids.map(id => reconcile(guild, id)));
    if (results.some(result => result.status === 'rejected')) throw new Error('Falha na política de voz.');
  }
  return { reconcile, reconcileChannel, notify };
}
