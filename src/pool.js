export function sessionKey(guildId, botId) { return guildId + ':' + botId; }

export function availableBot(bots, sessions, guildId, eligible) {
  return bots.find((bot) => bot.isReady() &&
    !sessions.has(sessionKey(guildId, bot.user.id)) && eligible(bot));
}
