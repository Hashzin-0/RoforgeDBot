import { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } from 'discord.js';
import { parseArguments, resultPayload } from './roforge.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const snow=/^\d{17,20}$/;
export function collaborationButtons(kind,id){
 if(!uuid.test(id))throw new Error('ID inválido.');
 const row=new ActionRowBuilder();
 if(kind==='submit')return row.addComponents(new ButtonBuilder().setCustomId('rf:submit:'+id).setLabel('Confirmar minha edição').setStyle(ButtonStyle.Primary));
 if(kind==='invite')return row.addComponents(new ButtonBuilder().setCustomId('rf:invite:'+id).setLabel('Aceitar colaboração').setStyle(ButtonStyle.Success));
 return row.addComponents(new ButtonBuilder().setCustomId('rf:approve:'+id).setLabel('Aprovar').setStyle(ButtonStyle.Success),
   new ButtonBuilder().setCustomId('rf:reject:'+id).setLabel('Recusar').setStyle(ButtonStyle.Danger));
}
export async function collaborate(bridge,user,action,args,send){
 if(!['list','invite','share','inspect','edit','revoke','memory'].includes(action))throw new Error('Operação inválida.');
 const project=args.project,target=args.target;
 if(project&&!uuid.test(project))throw new Error('Projeto inválido.');
 if(target&&!snow.test(target))throw new Error('Usuário inválido.');
 const result=await bridge('collaboration',{data:{...args,op:action,user}});
 if(action==='invite'){
  await send(target,{content:'Você foi convidado para colaborar em '+result.project+'.',components:[collaborationButtons('invite',result.invite)]});
  return {status:'convite_enviado'};
 }
 if(action==='share'){
  await send(target,{content:'Projeto compartilhado para consulta nesta conversa. Este envio não concede edição.',
   files:[new AttachmentBuilder(Buffer.from(JSON.stringify(result.project,null,2)),{name:'projeto.json'})]});
  return {status:'compartilhado'};
 }
 if(result.confirmation){
  await send(user,{content:'Confirme sua edição para o projeto '+project+'.',
   files:[new AttachmentBuilder(Buffer.from(JSON.stringify(args,null,2)),{name:'edicao.json'})],
   components:[collaborationButtons('submit',result.confirmation)]});
  return {status:'aguardando_sua_confirmacao'};
 }
 if(result.pending){
  await send(result.owner,{content:'Uma edição de colaborador aguarda sua aprovação.',
   files:[new AttachmentBuilder(Buffer.from(JSON.stringify(args,null,2)),{name:'edicao.json'})],
   components:[collaborationButtons('decision',result.pending)]});
  return {status:'aguardando_aprovacao_do_dono'};
 }
 if(action==='inspect'){
  const doc=result.project?.document;
  let count=0;
  const walk=n=>!n||count++>=150?null:{id:n.id,name:n.name,className:n.className,children:(n.children??[]).map(walk).filter(Boolean)};
  return {project:{id:result.project?.id,name:result.project?.name,root:walk(doc?.root)},
   sharedMemory:result.sharedMemory??[]};
 }
 return result;
}
export async function handleCollabButton(interaction,bridge){
 const match=/^rf:(invite|submit|approve|reject):([0-9a-f-]{36})$/i.exec(interaction.customId);
 if(!match||!uuid.test(match[2]))return false;
 await interaction.deferReply();
 try{
  if(match[1]==='submit'){
   const r=await bridge('collaboration',{data:{op:'submit',user:interaction.user.id,proposal:match[2]}});
   if(r.pending){
    const owner=await interaction.client.users.fetch(r.owner);
    await owner.send({content:'Uma edição de colaborador aguarda sua aprovação.',
     files:[new AttachmentBuilder(Buffer.from(JSON.stringify(r.details,null,2)),{name:'edicao.json'})],
     components:[collaborationButtons('decision',r.pending)]});
   }
  } else if(match[1]==='invite')await bridge('collaboration',{data:{op:'accept',user:interaction.user.id,invite:match[2]}});
  else await bridge('collaboration',{data:{op:'decide',user:interaction.user.id,proposal:match[2],approve:match[1]==='approve'}});
  await interaction.editReply('Escolha registrada.');
 }catch{await interaction.editReply('Convite ou aprovação inválido, expirado ou destinado a outro usuário.');}
 return true;
}
