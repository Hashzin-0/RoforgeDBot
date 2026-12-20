import test from 'node:test';
import assert from 'node:assert/strict';
import { PlanningController, validateDecision } from '../src/planning.js';
import { collaborate, collaborationButtons } from '../src/collaboration.js';
const a='111111111111111111',b='222222222222222222',c='333333333333333333',g='444444444444444444';
const plan='11111111-1111-4111-8111-111111111111';
test('decisões aceitam somente candidatos e planos autorizados',()=>{
 const d=validateDecision({action:'add',targets:[a,c,a],planId:plan,all:false},[{id:a}],[]);
 assert.deepEqual(d.targets,[a]);assert.equal(d.planId,undefined);
});
test('todos usa o retrato inicial e somente o dono altera membros',async()=>{
 const calls=[],plans=[];
 const bridge=async(_, {data})=>{
  calls.push(data);
  if(data.op==='list')return {plans:plans.filter(p=>p.owner_id===data.user||p.member_ids.includes(data.user))};
  if(data.op==='create'){const p={id:plan,owner_id:data.user,member_ids:[],private_chat:false};plans.push(p);return {plan:p};}
  if(data.op==='members'){plans[0].member_ids=data.add.filter(x=>x!==a);return {plan:plans[0]};}
  return {plan:plans[0]};
 };
 const ctl=new PlanningController(bridge,'test',async()=>{});
 const decisions=[{action:'start'},{action:'select',all:true},{action:'add',targets:[c]}];
 ctl.classify=async()=>decisions.shift();
 await ctl.handle({userId:a,guildId:g,text:'Gui planeje',addressed:true,candidates:[{id:a},{id:b}]});
 await ctl.handle({userId:a,guildId:g,text:'todos',addressed:false,candidates:[{id:a},{id:b},{id:c}]});
 assert.deepEqual(calls.find(x=>x.op==='members').add,[a,b]);
 const denied=await ctl.handle({userId:b,guildId:g,text:'inclua c',addressed:true,candidates:[{id:a},{id:b},{id:c}]});
 assert.match(denied.say,/Somente o dono/);
 assert.equal(calls.filter(x=>x.op==='members').length,1);
});
test('modelo não pode aceitar convite ou aprovar edição',async()=>{
 await assert.rejects(collaborate(()=>{},a,'submit',{},()=>{}));
 await assert.rejects(collaborate(()=>{},a,'decide',{},()=>{}));
 assert.throws(()=>collaborationButtons('invite','invalid'));
});
