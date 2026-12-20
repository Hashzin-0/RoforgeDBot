import { SlashCommandBuilder, InteractionContextType } from 'discord.js';

export const command = new SlashCommandBuilder()
  .setName('gui')
  .setDescription('Controle a chamada de teste do Gui')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) => sub.setName('entrar').setDescription('Inicia uma chamada e autoriza o envio da sua voz ao Gemini'))
  .addSubcommand((sub) => sub.setName('conectar').setDescription('Vincula sua conta Roforge')
    .addStringOption(o=>o.setName('codigo').setDescription('Código gerado no perfil Roforge').setRequired(true).setMinLength(32).setMaxLength(32)))
  .addSubcommand((sub) => sub.setName('privacidade').setDescription('Configura ou revoga consentimento de voz')
    .addStringOption(o=>o.setName('acao').setDescription('Ação').setRequired(true).addChoices(
      {name:'Ativar no servidor',value:'ativar'},{name:'Desativar no servidor',value:'desativar'},
      {name:'Revogar meu consentimento',value:'revogar'})))
  .addSubcommand((sub) => sub.setName('participar').setDescription('Autoriza o envio da sua voz ao Gemini na chamada atual'))
  .addSubcommand((sub) => sub.setName('sair').setDescription('Encerra sua participação na chamada'))
  .addSubcommand((sub) => sub.setName('status').setDescription('Consulta o estado da chamada'))
  .addSubcommand((sub) => sub.setName('painel').setDescription('Publica o painel de chamadas do Gui'));

export const voiceNotice = 'Gui por voz: ao iniciar ou usar /gui participar, sua fala é enviada ao Google Gemini para identificar o destinatário e responder. Conversas ambientes dos participantes autorizados também passam pela classificação. O áudio não é gravado pelo bot. Use /gui sair para interromper sua participação.';

export const roforgeCommand = new SlashCommandBuilder()
  .setName('roforge').setDescription('Acesse as ferramentas do Roforge')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub => sub.setName('ferramentas').setDescription('Lista ferramentas e seus contratos')
    .addStringOption(o => o.setName('busca').setDescription('Nome ou descrição').setMaxLength(100)))
  .addSubcommand(sub => sub.setName('executar').setDescription('Executa uma ferramenta com argumentos JSON')
    .addStringOption(o => o.setName('ferramenta').setDescription('Nome da ferramenta').setRequired(true).setMaxLength(64).setAutocomplete(true))
    .addStringOption(o => o.setName('argumentos').setDescription('Objeto JSON').setMaxLength(6000))
    .addAttachmentOption(o => o.setName('arquivo').setDescription('Arquivo JSON de argumentos, até 100 KB')));
