import test from 'node:test';
import assert from 'node:assert/strict';
import { pcmToWav, parseIntent, classifyUtterance } from '../src/intent.js';
import { VoiceSession } from '../src/session.js';

test('empacota PCM mono em WAV de 16 kHz', () => {
  const pcm = Buffer.from([1, 2, 3, 4]);
  const wav = pcmToWav(pcm);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), pcm.length);
  assert.deepEqual(wav.subarray(44), pcm);
});

test('rejeita classificação inválida e limita o texto', () => {
  assert.equal(parseIntent('null'), null);
  assert.equal(parseIntent('{"intent":"unknown","transcript":""}'), null);
  assert.equal(parseIntent(JSON.stringify({ intent: 'addressed', transcript: 'x'.repeat(2001) })), null);
  assert.deepEqual(parseIntent('{"intent":"farewell","transcript":"Gui, tchau"}'),
    { intent: 'farewell', transcript: 'Gui, tchau' });
});

test('envia áudio e contexto da mesma pessoa ao classificador', async () => {
  let request;
  const ai = { models: { generateContent: async (input) => {
    request = input;
    return { text: '{"intent":"ambient","transcript":"tchau amor"}' };
  } } };
  const result = await classifyUtterance(ai, 'test', Buffer.alloc(640), { request: 'Gui, olá' });
  assert.equal(result.intent, 'ambient');
  assert.equal(request.contents[0].parts[1].inlineData.mimeType, 'audio/wav');
  assert.equal(request.config.responseMimeType, 'application/json');
});

test('fala ambiente ou ambígua não chega ao Live; despedida encerra participação', async () => {
  let sent = 0, closed = 0;
  const session = new VoiceSession({}, { name: 'Sala' }, 'a', () => closed++);
  session.config.intentModel = 'test';
  const intents = ['ambient', 'unclear', 'farewell'];
  session.ai = { models: { generateContent: async () => ({
    text: JSON.stringify({ intent: intents.shift(), transcript: 'fala' }),
  }) } };
  session.live = { sendRealtimeInput: () => sent++, close: () => {} };
  session.queue = Array.from({ length: 3 }, () => ({ userId: 'a', pcm: Buffer.alloc(640) }));
  await session.processQueue();
  assert.equal(sent, 2);
  assert.equal(session.activeTurn.farewell, true);
  session.finishTurn();
  assert.equal(session.closed, true);
  assert.equal(closed, 1);
});

test('participantes saem sem encerrar a conversa dos demais', () => {
  let closed = 0;
  const session = new VoiceSession({}, { name: 'Sala' }, 'a', () => closed++);
  session.addParticipant('b');
  session.removeParticipant('a');
  assert.equal(session.ownerId, 'b');
  assert.equal(closed, 0);
  session.removeParticipant('b');
  assert.equal(closed, 1);
});
