import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { guiPanel, installationUrl, PendingCalls } from '../src/panels.js';

const app = '123456789012345678';
const guild = '223456789012345678';

test('instalação usa OAuth oficial e permissões mínimas de voz', () => {
  const url = new URL(installationUrl(app, guild));
  assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize');
  assert.equal(url.searchParams.get('client_id'), app);
  assert.equal(url.searchParams.get('guild_id'), guild);
  assert.equal(url.searchParams.get('scope'), 'bot');
  assert.equal(BigInt(url.searchParams.get('permissions')), PermissionFlagsBits.ViewChannel | PermissionFlagsBits.Connect | PermissionFlagsBits.Speak);
  assert.equal(installationUrl('invalido', guild), undefined);
});

test('painel V2 oferece instalação somente quando necessário', () => {
  const data = { guildId: guild, secondaryId: app, occupied: 1, total: 2 };
  const missing = guiPanel({ ...data, installed: false });
  assert.equal(missing.flags, MessageFlags.IsComponentsV2);
  const json = missing.components[0].toJSON();
  assert.ok(JSON.stringify(json).includes('https://discord.com/oauth2/authorize'));
  assert.ok(!JSON.stringify(guiPanel({ ...data, installed: true }).components[0].toJSON()).includes('oauth2'));
});

test('solicitações isoladas expiram e podem ser canceladas', () => {
  let now = 0;
  const pending = new PendingCalls(100, () => now);
  pending.add({ guildId: 'a', userId: '1', channelId: 'x' });
  pending.add({ guildId: 'b', userId: '1', channelId: 'y' });
  assert.equal(pending.forGuild('a')[0].channelId, 'x');
  pending.remove('a', '1');
  assert.equal(pending.forGuild('a').length, 0);
  now = 100;
  assert.equal(pending.forGuild('b').length, 0);
});
