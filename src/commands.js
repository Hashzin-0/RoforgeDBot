import { SlashCommandBuilder, InteractionContextType } from 'discord.js';

export const command = new SlashCommandBuilder()
  .setName('gui')
  .setDescription('Controle a chamada de teste do Gui')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) => sub.setName('entrar').setDescription('Inicia uma chamada e autoriza o envio da sua voz ao Gemini'))
  .addSubcommand((sub) => sub.setName('sair').setDescription('Encerra a chamada que você iniciou'))
  .addSubcommand((sub) => sub.setName('status').setDescription('Consulta o estado da chamada'))
  .addSubcommand((sub) => sub.setName('painel').setDescription('Publica o painel de chamadas do Gui'));

export const voiceNotice = 'Piloto de voz: apenas o áudio de quem solicitou a chamada será enviado ao Google Gemini. A resposta será ouvida no canal. Não gravamos áudio neste bot.';
