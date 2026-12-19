export function readConfig(env = process.env, mode = 'bot') {
  const required = mode === 'register'
    ? ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']
    : ['DISCORD_TOKEN', 'GEMINI_API_KEY'];
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error('Variáveis ausentes: ' + missing.join(', '));
  const seconds = Number(env.SESSION_SECONDS ?? 600);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) {
    throw new Error('SESSION_SECONDS deve ser um inteiro entre 60 e 3600.');
  }
  for (const key of ['DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']) {
    if (env[key] && !/^\d{17,20}$/.test(env[key])) throw new Error(key + ' inválido.');
  }
  return {
    token: env.DISCORD_TOKEN,
    clientId: env.DISCORD_CLIENT_ID,
    guildId: env.DISCORD_GUILD_ID,
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL?.trim() || 'gemini-live-1',
    sessionSeconds: seconds,
  };
}
