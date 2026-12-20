// The secret stays on the bot and Roforge servers.
export function createBridge(config, fetchImpl = fetch) {
  const url = new URL('/api/v1/discord/bridge', config.bridgeUrl);
  if (url.protocol !== 'https:') throw new Error('A conexão com Roforge exige HTTPS.');
  return async (action, data = {}) => {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + config.bridgeSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Roforge indisponível ou operação não autorizada: ' + response.status);
    return response.json();
  };
}
