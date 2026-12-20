import { testEnv } from './test-env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import OpusScript from 'opusscript';
import { createAudioResource, StreamType } from '@discordjs/voice';
import { monoToDiscord, parseAudioRate } from '../src/audio.js';
import { readConfig } from '../src/config.js';
import { runTool } from '../src/tools.js';
import { command } from '../src/commands.js';

test('modelo atual e configuração validada', () => {
  assert.equal(readConfig({ ...testEnv, DISCORD_TOKEN: 'test', GEMINI_API_KEY: 'test' }).model, 'gemini-4-live');
  assert.throws(() => readConfig({ ...testEnv,}), /Variáveis ausentes/);
  assert.throws(() => readConfig({ ...testEnv, DISCORD_TOKEN: 't', GEMINI_API_KEY: 'k', SESSION_SECONDS: '0' }), /SESSION_SECONDS/);
});

test('converte mono 24 kHz em estéreo 48 kHz', () => {
  const pcm = Buffer.alloc(4);
  pcm.writeInt16LE(1000, 0);
  pcm.writeInt16LE(-1000, 2);
  const stereo = monoToDiscord(pcm);
  assert.equal(stereo.length, 16);
  assert.equal(stereo.readInt16LE(0), 1000);
  assert.equal(stereo.readInt16LE(2), 1000);
  assert.equal(stereo.readInt16LE(4), 0);
  assert.equal(stereo.readInt16LE(8), -1000);
  assert.throws(() => monoToDiscord(Buffer.alloc(1)));
  assert.equal(parseAudioRate('audio/pcm;rate=24000'), 24000);
  assert.throws(() => parseAudioRate('audio/mpeg'));
});

test('decodifica Opus recebido do Discord diretamente em mono 16 kHz', () => {
  const encoder = new OpusScript(48000, 2, OpusScript.Application.VOIP);
  const decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
  try {
    const packet = encoder.encode(Buffer.alloc(3840), 960);
    const pcm = decoder.decode(packet);
    assert.equal(pcm.length, 640);
  } finally {
    encoder.delete();
    decoder.delete();
  }
});

test('reprodução raw gera pacotes Opus', async () => {
  const resource = createAudioResource(Readable.from([monoToDiscord(Buffer.alloc(960))]), { inputType: StreamType.Raw });
  const chunks = [];
  resource.playStream.on('data', (chunk) => chunks.push(chunk));
  await once(resource.playStream, 'end');
  assert.ok(chunks.length > 0);
});

test('ferramentas de demonstração isoladas por sessão', () => {
  const context = { channelName: 'Sala' };
  assert.equal(runTool('get_call_context', {}, context).channel, 'Sala');
  assert.equal(runTool('draft_panel', { title: 'HUD', elements: ['Vida'] }, context).savedToRoforge, false);
  assert.deepEqual(context.draft, { title: 'HUD', elements: ['Vida'] });
  assert.ok(runTool('draft_panel', { title: '', elements: [] }, context).error);
  assert.ok(runTool('unknown', {}, context).error);
});

test('comandos de teste são válidos', () => {
  assert.deepEqual(command.toJSON().options.map((option) => option.name), ['entrar', 'conectar', 'privacidade', 'participar', 'sair', 'memoria', 'status', 'painel']);
});
