import { Type } from '@google/genai';

export const declarations = [
  {
    name: 'get_call_context',
    description: 'Consulta informações da chamada e disponibilidade dos Guis no servidor.',
  },
  {
    name: 'draft_panel',
    description: 'Cria um rascunho textual temporário de um painel para demonstração. Não modifica projetos no Roforge.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        elements: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'elements'],
    },
  },
];

export function runTool(name, args, context) {
  if (name === 'get_call_context') return { status: 'ok', channel: context.channelName, guis: context.getGuiStatus?.() ?? [] };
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

