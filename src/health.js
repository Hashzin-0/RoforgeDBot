import { createServer } from 'node:http';

export function readPort(value = process.env.PORT ?? '10000') {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválida.');
  return port;
}

export function createHealthServer(isReady) {
  return createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end('method not allowed');
      return;
    }
    if (path === '/' || path === '/ping') {
      response.writeHead(200).end('ok');
    } else if (path === '/health') {
      const ready = isReady();
      response.writeHead(ready ? 200 : 503).end(ready ? 'ok' : 'not ready');
    } else {
      response.writeHead(404).end('not found');
    }
  });
}

export function listenHealth(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  });
}
