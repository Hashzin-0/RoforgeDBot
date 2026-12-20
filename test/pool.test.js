import { testEnv } from './test-env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { availableBot, sessionKey } from '../src/pool.js';
import { readConfig } from '../src/config.js';

const bot = (id, ready = true) => ({ user: { id }, isReady: () => ready });

test('prioriza o principal e delega somente quando ocupado no servidor', () => {
  const bots = [bot('principal'), bot('voz')];
  const sessions = new Map();
  assert.equal(availableBot(bots, sessions, 'a', () => true), bots[0]);
  sessions.set(sessionKey('a', 'principal'), {});
  assert.equal(availableBot(bots, sessions, 'a', () => true), bots[1]);
  assert.equal(availableBot(bots, sessions, 'b', () => true), bots[0]);
  sessions.set(sessionKey('a', 'voz'), {});
  assert.equal(availableBot(bots, sessions, 'a', () => true), undefined);
});

test('ignora bots indisponíveis ou sem permissão', () => {
  const bots = [bot('a', false), bot('b')];
  assert.equal(availableBot(bots, new Map(), 'g', () => false), undefined);
});

test('rejeita tokens iguais e modelos diferentes', () => {
  assert.throws(() => readConfig({ ...testEnv, DISCORD_TOKEN: 'a', DISCORD_TOKEN_2: 'a', GEMINI_API_KEY: 'k' }), /outra aplicação/);
  assert.throws(() => readConfig({ ...testEnv, DISCORD_TOKEN: 'a', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-live-1' }), /gemini-4-live/);
});

test('ignora IDs manuais antigos e usa Charon por padrão', () => {
  const config = readConfig({ ...testEnv,
    DISCORD_TOKEN: 'principal', DISCORD_TOKEN_2: ' secundario ',
    DISCORD_CLIENT_ID: 'ID_DO_BOT', DISCORD_CLIENT_ID_2: 'ID_DO_BOT_2',
    GEMINI_API_KEY: 'chave',
  });
  assert.equal(config.token2, 'secundario');
  assert.equal(config.voice, 'Charon');
  assert.equal(config.clientId, undefined);
  assert.equal(readConfig({ ...testEnv, DISCORD_TOKEN: 'a', GEMINI_API_KEY: 'k', GEMINI_VOICE: 'Orus' }).voice, 'Orus');
});

test('registro exige servidor e token, sem Application ID manual', () => {
  const config = readConfig({ ...testEnv, DISCORD_TOKEN: 'a', DISCORD_GUILD_ID: '123456789012345678', DISCORD_CLIENT_ID: 'antigo' }, 'register');
  assert.equal(config.guildId, '123456789012345678');
  assert.throws(() => readConfig({ ...testEnv, DISCORD_TOKEN: 'a', DISCORD_GUILD_ID: 'invalido' }, 'register'), /DISCORD_GUILD_ID/);
});
