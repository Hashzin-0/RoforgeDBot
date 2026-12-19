import test from 'node:test';
import assert from 'node:assert/strict';
import { DuplexBridge, PcmQueue, duplexCreateParams, INPUT_FRAME_BYTES } from '../src/duplex.js';

test('Duplex usa Live Interactions v1beta, sem armazenamento', () => {
  const params = duplexCreateParams();
  assert.equal(params.model, 'gemini-live-duplex-1');
  assert.equal(params.store, false);
  assert.equal(params.api_version, 'v1beta');
  assert.equal(params.generation_config.audio_config.input_stream, 'audio/pcm;rate=16000');
  assert.equal(params.tools[0].type, 'function');
});

test('fila preserva PCM e preenche silêncio', () => {
  const queue = new PcmQueue(8);
  queue.push(Buffer.from([1, 2, 3, 4]));
  assert.deepEqual([...queue.take(6)], [1, 2, 3, 4, 0, 0]);
  queue.push(Buffer.alloc(12, 7));
  assert.equal(queue.length, 8);
  assert.throws(() => queue.push(Buffer.alloc(1)));
});

test('envia silêncio contínuo, recebe áudio e responde chamadas de ferramenta', async () => {
  const sent = [];
  const audio = [];
  let release;
  const stopped = new Promise((resolve) => { release = resolve; });
  const session = {
    async send(event) { sent.push(event); },
    async *receive() {
      yield { event_type: 'output.audio.append', data: Buffer.from([1, 2]).toString('base64') };
      yield { event_type: 'function_call', call_id: 'c1', name: 'get_call_context', arguments: {} };
      await stopped;
    },
    async cancel() { release(); },
  };
  const client = { interactions: {
    async create(params) { assert.equal(params.store, false); return { id: 'test-id' }; },
    async connect(id, options) { assert.equal(id, 'test-id'); assert.equal(options.transport, 'websocket'); return session; },
  } };
  const bridge = new DuplexBridge({
    config: { model: 'gemini-live-duplex-1' }, context: { channelName: 'Sala' },
    makeClient: () => client, onAudio: (pcm) => audio.push(pcm), onFailure: () => assert.fail('falha inesperada'),
  });
  await bridge.start();
  await bridge.sendFrame();
  assert.equal(Buffer.from(sent.find((event) => event.event_type === 'input.audio.append').data, 'base64').length, INPUT_FRAME_BYTES);
  bridge.pushAudio(Buffer.from([8, 9]));
  await bridge.sendFrame();
  const frames = sent.filter((event) => event.event_type === 'input.audio.append');
  assert.deepEqual([...Buffer.from(frames.at(-1).data, 'base64').subarray(0, 2)], [8, 9]);
  assert.deepEqual([...audio[0]], [1, 2]);
  assert.equal(sent.find((event) => event.event_type === 'function_result').result.channel, 'Sala');
  bridge.close();
  await stopped;
});
