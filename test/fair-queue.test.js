import test from 'node:test';
import assert from 'node:assert/strict';
import { dequeueFair } from '../src/fair-queue.js';
test('alterna interlocutores preservando a ordem de cada um',()=>{
 const q=['a','a','b','a','b'].map((userId,i)=>({userId,i}));
 assert.equal(dequeueFair(q,'a').i,2);
 assert.equal(dequeueFair(q,'b').i,0);
 assert.equal(dequeueFair(q,'a').i,4);
 assert.equal(dequeueFair(q,'b').i,1);
 assert.equal(dequeueFair(q,'a').i,3);
});
