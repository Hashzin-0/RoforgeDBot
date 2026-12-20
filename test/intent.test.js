import test from 'node:test';
import assert from 'node:assert/strict';
import { pcmToWav, parseLabel } from '../src/intent.js';
import { VoiceSession } from '../src/session.js';
import { createBridge } from '../src/bridge.js';
import { parseConsentId, consentId } from '../src/privacy.js';

test('WAV e rótulos fechados', () => {
  const pcm=Buffer.from([1,2,3,4]), wav=pcmToWav(pcm);
  assert.equal(wav.readUInt32LE(24),16000);
  assert.deepEqual(wav.subarray(44),pcm);
  assert.equal(parseLabel(' AMBIGUOUS '),'ambiguous');
  assert.equal(parseLabel('execute'),null);
});
test('fala ambiente é ignorada e ambiguidade pede confirmação',async()=>{
  const session=new VoiceSession({},{name:'Sala'},'a',()=>{});
  const labels=['ambient','ambiguous'];
  session.classify=async()=>({intent:labels.shift(),transcript:'Gui, tchau'});
  let asked=0, tools=0;
  session.openLive=async()=>{};
  session.live={sendClientContent:()=>asked++,sendRealtimeInput:()=>tools++,close:()=>{}};
  session.queue=[{userId:'a',pcm:Buffer.alloc(640)},{userId:'a',pcm:Buffer.alloc(640)}];
  await session.processQueue();
  assert.equal(asked,1);assert.equal(tools,0);
  session.classify=async()=>({intent:'confirm',transcript:'sim'});
  session.classifyText=async()=> 'farewell';
  session.queue.push({userId:'a',pcm:Buffer.alloc(640)});
  session.finishTurn();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(session.activeTurn.farewell,true);
  assert.equal(tools,2);
  session.finishTurn();
  assert.equal(session.closed,true);
});
test('participantes saem sem encerrar os demais',()=>{
  const session=new VoiceSession({},{name:'Sala'},'a',()=>{});
  session.addParticipant('b');session.removeParticipant('a');
  assert.equal(session.ownerId,'b');assert.equal(session.closed,false);
  session.removeParticipant('b');assert.equal(session.closed,true);
});
test('botões de consentimento vinculam o usuário e o servidor',()=>{
  const guild='123456789012345678', user='223456789012345678';
  assert.deepEqual(parseConsentId(consentId(true,guild,user)),{accepted:true,guildId:guild,userId:user});
  assert.equal(parseConsentId('gui:consent:yes:bad:bad'),null);
});
test('ponte usa HTTPS e não segue redirecionamentos',async()=>{
  assert.throws(()=>createBridge({bridgeUrl:'http://example.com'}));
  let options;
  const bridge=createBridge({bridgeUrl:'https://example.com',bridgeSecret:'secret'},async(url,opts)=>{
    options=opts;return {ok:true,json:async()=>({ok:true})};
  });
  assert.equal((await bridge('ping')).ok,true);
  assert.equal(options.redirect,'error');
});

test('bloqueia sem consentimento e restaura somente os estados registrados',async()=>{
  const {createPrivacy}=await import('../src/privacy.js');
  const voice={channelId:'c',serverMute:false,serverDeaf:true};
  const member={user:{id:'u',bot:false,send:async()=>{}},voice};
  let state={enabled:true,consented:false,hold:null}, patches=[];
  const bridge=async(action,data)=>{
    if(action==='status')return structuredClone(state);
    if(action==='hold')state.hold={channel_id:data.channelId,muted:data.muted,deafened:data.deafened};
    if(action==='release')state.hold=null;
    return {ok:true};
  };
  const guild={id:'g',members:{fetch:async()=>member,edit:async(id,patch)=>{patches.push(patch);}},
    voiceStates:{cache:new Map([['u',voice]])}};
  const session={channel:{id:'c',guild},closed:false,participants:new Set(),addParticipant(id){this.participants.add(id);},removeParticipant(id){this.participants.delete(id);}};
  const privacy=createPrivacy(bridge,{},new Map([['s',session]]));
  await privacy.reconcile(guild,'u');
  assert.deepEqual(patches,[{mute:true}]);
  assert.equal(session.participants.size,0);
  state.consented=true;
  await privacy.reconcile(guild,'u');
  assert.deepEqual(patches[1],{mute:false});
  assert.ok(session.participants.has('u'));
  assert.equal(state.hold,null);
});
