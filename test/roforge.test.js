import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArguments, findTools, confirmationRow, prepareTool, readArgumentsAttachment } from '../src/roforge.js';
import { runRoforgeVoiceTool } from '../src/tools.js';
import { roforgeCommand } from '../src/commands.js';

test('argumentos exigem objeto e ferramentas válidas', async () => {
  assert.deepEqual(parseArguments('{"a":1}'), { a: 1 });
  for (const value of ['null', '[]', '1', '{']) assert.throws(() => parseArguments(value));
  await assert.rejects(prepareTool(() => {}, '123', '../x', {}));
});
test('descoberta e confirmação', () => {
  assert.equal(findTools([{name:'ui_edit',description:'Editar painel'}], 'painel').length, 1);
  assert.throws(() => confirmationRow('bad'));
  assert.equal(roforgeCommand.toJSON().name, 'roforge');
});
test('voz solicita confirmação sem entregar o código ao modelo', async () => {
  let notified;
  const bridge = async () => ({ confirmationRequired:true, code:'secret', name:'save_project' });
  const result = await runRoforgeVoiceTool('roforge_call', {name:'save_project',arguments_json:'{}'},
    { bridge, userId:'123', notify: async (pending,args) => { notified={pending,args}; } });
  assert.deepEqual(result, {status:'aguardando_confirmacao_privada'});
  assert.equal(notified.pending.code, 'secret');
});
test('anexos aceitam somente CDN Discord HTTPS', async () => {
  await assert.rejects(readArgumentsAttachment({url:'https://example.com/x',size:1}));
  await assert.rejects(readArgumentsAttachment({url:'http://cdn.discordapp.com/x',size:1}));
  const data = await readArgumentsAttachment({url:'https://cdn.discordapp.com/x',size:2}, async () => new Response('{}'));
  assert.deepEqual(data, {});
});

test('somente contratos públicos e estrutura autorizada retornam ao modelo', async () => {
  const { modelMayReadTool } = await import('../src/roforge.js');
  assert.equal(modelMayReadTool('execute', {capability:'ui.schema.2d'}), true);
  assert.equal(modelMayReadTool('execute', {capability:'asset.fetch'}), false);
  assert.equal(modelMayReadTool('community_privacy_export'), false);
});
