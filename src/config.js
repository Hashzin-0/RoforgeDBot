export function readConfig(env = process.env, mode = 'bot') {
  const required = mode === 'register'
    ? ['DISCORD_TOKEN', 'DISCORD_GUILD_ID']
    : mode === 'probe' ? ['GEMINI_API_KEY'] : ['DISCORD_TOKEN', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'ROFORGE_BOT_API_URL', 'ROFORGE_BOT_SHARED_SECRET'];
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error('Variáveis ausentes: ' + missing.join(', '));
  if (mode === 'bot') {
    let url;
    try { url = new URL(env.ROFORGE_BOT_API_URL); } catch { throw new Error('ROFORGE_BOT_API_URL inválida.'); }
    if (url.protocol !== 'https:' || env.ROFORGE_BOT_SHARED_SECRET.trim().length < 32) {
      throw new Error('Configure HTTPS e um segredo de integração com pelo menos 32 caracteres.');
    }
  }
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
    intentModel: env.GEMINI_TRANSCRIPTION_MODEL?.trim() || 'gemini-2.5-flash',
    openRouterKey: env.OPENROUTER_API_KEY?.trim(),
    bridgeUrl: env.ROFORGE_BOT_API_URL?.trim(),
    bridgeSecret: env.ROFORGE_BOT_SHARED_SECRET?.trim(),
  };
}
