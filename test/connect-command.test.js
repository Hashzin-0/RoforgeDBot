import test from 'node:test';
import assert from 'node:assert/strict';
import { command } from '../src/commands.js';

test('vinculação Discord aceita conexão sem código e mantém código opcional', () => {
  const connect = command.toJSON().options.find(option => option.name === 'conectar');
  const code = connect.options.find(option => option.name === 'codigo');
  assert.ok(!code.required);
  assert.equal(code.min_length, 32);
  assert.equal(code.max_length, 32);
});
