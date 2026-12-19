// Gemini returns mono PCM. Discord's raw audio resource expects 48 kHz stereo.
export function monoToDiscord(pcm, rate = 24000) {
  if (!Buffer.isBuffer(pcm) || pcm.length % 2 || !Number.isInteger(rate) || rate < 8000 || rate > 48000) {
    throw new Error('PCM ou taxa inválidos.');
  }
  const samples = pcm.length / 2;
  const count = Math.floor(samples * 48000 / rate);
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const pos = i * rate / 48000;
    const a = Math.floor(pos);
    const b = Math.min(a + 1, samples - 1);
    const value = Math.round(pcm.readInt16LE(a * 2) * (1 - (pos - a)) + pcm.readInt16LE(b * 2) * (pos - a));
    out.writeInt16LE(value, i * 4);
    out.writeInt16LE(value, i * 4 + 2);
  }
  return out;
}

export function parseAudioRate(mimeType = '') {
  if (!/^audio\/pcm(?:;|$)/i.test(mimeType)) throw new Error('Formato de áudio inesperado.');
  const match = /(?:^|;)\s*rate=(\d+)/i.exec(mimeType);
  const rate = match ? Number(match[1]) : 24000;
  if (rate < 8000 || rate > 48000) throw new Error('Taxa de áudio inesperada.');
  return rate;
}
