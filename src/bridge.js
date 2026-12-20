// The secret stays on the bot and Roforge servers.
export function createBridge(config, fetchImpl = fetch) {
  const url = new URL('/api/v1/discord/bridge', config.bridgeUrl);
  if (url.protocol !== 'https:') throw new Error('A conexão com Roforge exige HTTPS.');
  return async (action, data = {}) => {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + config.bridgeSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(action.startsWith('tool') || action==='collaboration' || action==='watch' ? 45000 : 10000), redirect: 'error',
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error('Roforge: ' + (detail.error ?? response.status));
    }
    return response.json();
  };
}
