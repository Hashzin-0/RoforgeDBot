import { SlashCommandBuilder, InteractionContextType } from 'discord.js';

export const command = new SlashCommandBuilder()
  .setName('gui')
  .setDescription('Controle a chamada de teste do Gui')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) => sub.setName('entrar').setDescription('Inicia uma chamada e autoriza o envio da sua voz ao Gemini'))
  .addSubcommand((sub) => sub.setName('conectar').setDescription('Vincula sua conta Roforge')
    .addStringOption(o=>o.setName('codigo').setDescription('Código opcional gerado no perfil Roforge').setRequired(false).setMinLength(32).setMaxLength(32)))
  .addSubcommand((sub) => sub.setName('privacidade').setDescription('Configura ou revoga consentimento de voz')
    .addStringOption(o=>o.setName('acao').setDescription('Ação').setRequired(true).addChoices(
      {name:'Ativar no servidor',value:'ativar'},{name:'Desativar no servidor',value:'desativar'},
      {name:'Revogar meu consentimento',value:'revogar'})))
  .addSubcommand((sub) => sub.setName('participar').setDescription('Autoriza o envio da sua voz ao Gemini na chamada atual'))
  .addSubcommand((sub) => sub.setName('sair').setDescription('Encerra sua participação na chamada'))
  .addSubcommand(sub=>sub.setName('memoria').setDescription('Controla sua memória pessoal')
    .addStringOption(o=>o.setName('acao').setDescription('Ação').setRequired(true).addChoices(
      {name:'Ativar',value:'on'},{name:'Desativar e apagar',value:'off'},{name:'Apagar',value:'clear'})))
  .addSubcommand((sub) => sub.setName('status').setDescription('Consulta o estado da chamada'))
  .addSubcommand((sub) => sub.setName('painel').setDescription('Publica o painel de chamadas do Gui'));

export const voiceNotice = 'Gui por voz: ao iniciar ou usar /gui participar, sua fala é enviada ao Google Gemini para identificar o destinatário e responder. Conversas ambientes dos participantes autorizados também passam pela classificação. A memória pessoal guarda até 24 interações e pode ser desativada com /gui memoria. O áudio não é gravado pelo bot. Use /gui sair para interromper sua participação.';

export const roforgeCommand = new SlashCommandBuilder()
  .setName('roforge').setDescription('Acesse as ferramentas do Roforge')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub => sub.setName('ferramentas').setDescription('Lista ferramentas e seus contratos')
    .addStringOption(o => o.setName('busca').setDescription('Nome ou descrição').setMaxLength(100)))
  .addSubcommand(sub => sub.setName('executar').setDescription('Executa uma ferramenta com argumentos JSON')
    .addStringOption(o => o.setName('ferramenta').setDescription('Nome da ferramenta').setRequired(true).setMaxLength(64).setAutocomplete(true))
    .addStringOption(o => o.setName('argumentos').setDescription('Objeto JSON').setMaxLength(6000))
    .addAttachmentOption(o => o.setName('arquivo').setDescription('Arquivo JSON de argumentos, até 100 KB')))
  .addSubcommand(s=>s.setName('colaborar').setDescription('Gerencia projetos compartilhados')
    .addStringOption(o=>o.setName('acao').setDescription('Operação').setRequired(true).addChoices(
      ...['list','invite','share','inspect','edit','revoke','memory'].map(x=>({name:x,value:x}))))
    .addStringOption(o=>o.setName('argumentos').setDescription('JSON com project, target, dimension, operations, invite ou enabled').setMaxLength(6000)))
  .addSubcommand(s=>s.setName('acompanhar').setDescription('Recebe DM ao concluir uma tarefa')
    .addStringOption(o=>o.setName('acao').setDescription('Ação').setRequired(true).addChoices(
      {name:'Adicionar',value:'add'},{name:'Remover',value:'remove'},{name:'Listar',value:'list'}))
    .addStringOption(o=>o.setName('tarefa').setDescription('ID da tarefa')));

export const planCommand = new SlashCommandBuilder()
 .setName('plano').setDescription('Planejamentos do Gui').setContexts(InteractionContextType.Guild)
 .addSubcommand(s=>s.setName('listar').setDescription('Lista seus planos ativos'))
 .addSubcommand(s=>s.setName('resumir').setDescription('Gera o resumo atualizado').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)))
 .addSubcommand(s=>s.setName('ver').setDescription('Consulta um plano').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)))
 .addSubcommand(s=>s.setName('retomar').setDescription('Seleciona um plano para esta chamada').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)))
 .addSubcommand(s=>s.setName('sair').setDescription('Deixa um plano compartilhado').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)))
 .addSubcommand(s=>s.setName('fechar').setDescription('Encerra seu plano').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)))
 .addSubcommand(s=>s.setName('ideia').setDescription('Adiciona uma ideia ao plano').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true)).addStringOption(o=>o.setName('texto').setDescription('Sua ideia').setRequired(true).setMaxLength(2000)))
 .addSubcommand(s=>s.setName('membros').setDescription('Dono altera participantes').addStringOption(o=>o.setName('id').setDescription('ID do plano').setRequired(true))
 .addStringOption(o=>o.setName('acao').setDescription('Ação').setRequired(true).addChoices({name:'Adicionar',value:'add'},{name:'Remover',value:'remove'}))
 .addUserOption(o=>o.setName('usuario').setDescription('Participante').setRequired(true)));
