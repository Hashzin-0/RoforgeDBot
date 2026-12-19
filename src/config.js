export function readConfig(env = process.env, mode = 'bot') {
  const required = mode === 'register'
    ? ['DISCORD_TOKEN', 'DISCORD_GUILD_ID']
    : mode === 'probe' ? ['GEMINI_API_KEY'] : ['DISCORD_TOKEN', 'GEMINI_API_KEY'];
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error('Variáveis ausentes: ' + missing.join(', '));
  const seconds = Number(env.SESSION_SECONDS ?? 600);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) {
    throw new Error('SESSION_SECONDS deve ser um inteiro entre 60 e 3600.');
  }
  const guildId = env.DISCORD_GUILD_ID?.trim();
  if (mode === 'register' && !/^\d{17,20}$/.test(guildId ?? '')) {
    throw new Error('DISCORD_GUILD_ID inválido.');
  }
  const model = env.GEMINI_MODEL?.trim() || 'gemini-4-live';
  if (mode !== 'register' && model !== 'gemini-4-live') {
    throw new Error('Este piloto exige GEMINI_MODEL=gemini-4-live.');
  }
  const token = env.DISCORD_TOKEN?.trim();
  const token2 = env.DISCORD_TOKEN_2?.trim() || undefined;
  if (token2 && token2 === token) {
    throw new Error('DISCORD_TOKEN_2 deve pertencer a outra aplicação de bot.');
  }
  return {
    token, token2, guildId,
    apiKey: env.GEMINI_API_KEY?.trim(), model, sessionSeconds: seconds,
    voice: env.GEMINI_VOICE?.trim() || 'Charon',
    intentModel: env.GEMINI_INTENT_MODEL?.trim() || 'gemini-2.5-flash',
  };
}
