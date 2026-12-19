export function readConfig(env = process.env, mode = 'bot') {
  const required = mode === 'register'
    ? ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']
    : mode === 'probe' ? ['GEMINI_API_KEY'] : ['DISCORD_TOKEN', 'GEMINI_API_KEY'];
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error('Variáveis ausentes: ' + missing.join(', '));
  const seconds = Number(env.SESSION_SECONDS ?? 600);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) {
    throw new Error('SESSION_SECONDS deve ser um inteiro entre 60 e 3600.');
  }
  for (const key of ['DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']) {
    if (env[key] && !/^\d{17,20}$/.test(env[key])) throw new Error(key + ' inválido.');
  }
  const model = env.GEMINI_MODEL?.trim() || 'gemini-4-live';
  if (mode !== 'register' && model !== 'gemini-4-live') {
    throw new Error('Este piloto exige GEMINI_MODEL=gemini-4-live.');
  }
  if (env.DISCORD_TOKEN_2 && env.DISCORD_TOKEN_2 === env.DISCORD_TOKEN) {
    throw new Error('DISCORD_TOKEN_2 deve pertencer a outra aplicação de bot.');
  }
  return {
    token: env.DISCORD_TOKEN, token2: env.DISCORD_TOKEN_2?.trim(),
    clientId: env.DISCORD_CLIENT_ID, guildId: env.DISCORD_GUILD_ID,
    apiKey: env.GEMINI_API_KEY, model, sessionSeconds: seconds,
  };
}
