import { SlashCommandBuilder, InteractionContextType } from 'discord.js';

export const command = new SlashCommandBuilder()
  .setName('gui')
  .setDescription('Controle a chamada de teste do Gui')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) => sub.setName('entrar').setDescription('Inicia uma chamada e autoriza o envio da sua voz ao Gemini'))
  .addSubcommand((sub) => sub.setName('participar').setDescription('Autoriza o envio da sua voz ao Gemini na chamada atual'))
  .addSubcommand((sub) => sub.setName('sair').setDescription('Encerra sua participação na chamada'))
  .addSubcommand((sub) => sub.setName('status').setDescription('Consulta o estado da chamada'))
  .addSubcommand((sub) => sub.setName('painel').setDescription('Publica o painel de chamadas do Gui'));

export const voiceNotice = 'Gui por voz: ao iniciar ou usar /gui participar, sua fala é enviada ao Google Gemini para identificar o destinatário e responder. Conversas ambientes dos participantes autorizados também passam pela classificação. O áudio não é gravado pelo bot. Use /gui sair para interromper sua participação.';
