import { Type } from '@google/genai';

export const declarations = [
  {name:'gui_watch',description:'Acompanhe uma tarefa Roforge por DM. Ações add, remove, list. Use o ID da tarefa do próprio usuário.',
    parameters:{type:Type.OBJECT,properties:{operation:{type:Type.STRING},task:{type:Type.STRING}},required:['operation']}},
  { name:'gui_collaboration', description:'Projetos compartilhados. Operações list, invite, share, inspect, edit, revoke, memory. Use IDs de usuários do contexto da chamada. Convites são aceitos em DM.',
    parameters:{type:Type.OBJECT,properties:{operation:{type:Type.STRING},arguments_json:{type:Type.STRING}},required:['operation','arguments_json']} },
  { name: 'roforge_tools', description: 'Busca ferramentas e contratos do Roforge. Consulte antes de executar.',
    parameters: { type: Type.OBJECT, properties: { query: { type: Type.STRING } } } },
  { name: 'roforge_call', description: 'Solicita ferramenta Roforge com argumentos em JSON. Alterações exigem confirmação privada no Discord.',
    parameters: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, arguments_json: { type: Type.STRING } },
      required: ['name', 'arguments_json'] } },
  {
    name: 'get_call_context',
    description: 'Consulta informações da chamada e disponibilidade dos Guis no servidor.',
  },

];

export function runTool(name, args, context) {
  if (name === 'get_call_context') return { status: 'ok', channel: context.channelName, guis: context.getGuiStatus?.() ?? [], members:context.getMembers?.()??[] };
  if (name === 'draft_panel') {
    if (typeof args?.title !== 'string' || !args.title.trim() || args.title.length > 120 ||
        !Array.isArray(args.elements) || args.elements.length > 30 ||
        args.elements.some((item) => typeof item !== 'string' || item.length > 120)) {
      return { error: 'Rascunho inválido.' };
    }
    const draft = { title: args.title, elements: [...args.elements] };
    context.draft = draft;
    return { status: 'rascunho_temporario', ...draft, savedToRoforge: false };
  }
  return { error: 'Ferramenta desconhecida.' };
}


export async function runRoforgeVoiceTool(name, args, { bridge, userId, notify, notifyResult }) {
  const { findTools, parseArguments, prepareTool, modelMayReadTool } = await import('./roforge.js');
  if (name === 'roforge_tools') {
    const { tools } = await bridge('tools', { discordId: userId });
    return { tools: findTools(tools, args?.query ?? '').slice(0, 12) };
  }
  if (name === 'roforge_call') {
    const input = parseArguments(args?.arguments_json);
    const result = await prepareTool(bridge, userId, args?.name, input);
    if (result.confirmationRequired) {
      await notify(result, input);
      return { status: 'aguardando_confirmacao_privada' };
    }
    if (!modelMayReadTool(args?.name, input)) {
      await notifyResult(result.result);
      return { status: 'resultado_enviado_em_mensagem_privada' };
    }
    const serialized = JSON.stringify(result);
    return serialized.length > 12000 ? { error: 'Resultado grande. Use /roforge executar para recebê-lo em arquivo.' } : result;
  }
  return { error: 'Ferramenta desconhecida.' };
}
