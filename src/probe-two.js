import { GoogleGenAI, Modality } from '@google/genai';
import { readConfig } from './config.js';

const config = readConfig(process.env, 'probe');
const ai = new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { apiVersion: 'v1beta' } });
const live = [];
const closed = [false, false];
let finished = false;
const timer = setTimeout(() => {
  finished = true;
  for (const session of live) { try { session.close(); } catch {} }
  console.error('Tempo limite no teste de duas sessões.');
  process.exitCode = 1;
}, 30000);

try {
  const results = await Promise.allSettled([0, 1].map(async (index) => {
    const session = await ai.live.connect({
      model: config.model,
      config: { responseModalities: [Modality.AUDIO] },
      callbacks: {
        onopen() {},
        onmessage() {},
        onerror() { closed[index] = true; },
        onclose() { closed[index] = true; },
      },
    });
    if (finished) { session.close(); throw new Error('timeout'); }
    live.push(session);
  }));
  await new Promise((resolve) => setTimeout(resolve, 3000));
  finished = true;
  const accepted = results.filter((result) => result.status === 'fulfilled').length;
  console.log('Sessões aceitas: ' + accepted + '/2. Encerradas durante o teste: ' + closed.filter(Boolean).length + '.');
  if (accepted !== 2 || closed.some(Boolean)) {
    console.error('O teste não confirmou duas sessões simultâneas. Confira cotas e acesso ao modelo.');
    process.exitCode = 1;
  }
} finally {
  finished = true;
  clearTimeout(timer);
  for (const session of live) { try { session.close(); } catch {} }
}
