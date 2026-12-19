# RoforgeDBot

Piloto do Gui para uma chamada de voz no Discord, usando Gemini Live API e o modelo padrão `gemini-live-duplex-1`. O serviço usa um único bot oficial e atende um canal por servidor de cada vez.

## O que testar

- `/gui entrar` conecta ao canal de voz de quem executou o comando e informa publicamente como o áudio será processado.
- `/gui status` mostra a disponibilidade no servidor.
- `/gui sair` encerra a sessão iniciada pelo próprio usuário.
- Gui conversa em português brasileiro e pode consultar o contexto da chamada ou criar um rascunho temporário de painel por function calling.

Neste piloto, somente o áudio de quem iniciou a sessão é enviado ao Gemini. A resposta do bot é audível para todos no canal. Os rascunhos ficam apenas na memória da sessão e não alteram projetos reais do Roforge. Nenhum áudio é gravado em disco pelo bot.

## Configuração

Requisitos: Node.js 24.17 ou superior, npm e acesso de saída ao Discord e ao Google. O processo precisa de conexão persistente e UDP para voz.

1. Crie uma aplicação no [Discord Developer Portal](https://discord.com/developers/applications). Copie o token do bot e o Application ID. Convide o bot ao servidor de teste com os escopos `bot` e `applications.commands`. Conceda View Channel, Connect e Speak nos canais usados.
2. Copie `.env.example` para `.env`. Preencha `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` e `GEMINI_API_KEY`. Obtenha a chave no [Google AI Studio](https://aistudio.google.com/). Mantenha esses valores privados.
3. Execute os comandos abaixo no diretório do projeto.

```bash
npm ci
npm test
npm run register
npm start
```

Entre em um canal de voz e execute `/gui entrar`. O comando registra-se apenas no servidor configurado, para facilitar o teste. Use `/gui sair` para desconectar. A sessão também termina quando o solicitante sai do canal ou ao atingir `SESSION_SECONDS` (padrão 600).

## Modelo e ferramentas

O padrão é `GEMINI_MODEL=gemini-live-duplex-1`. A conexão usa o SDK oficial `@google/genai` via Live Interactions API `v1beta` sobre WebSocket. O Duplex exige esse protocolo e áudio PCM contínuo, inclusive silêncio. A reprodução é cadenciada em frames de 20 ms. Este adaptador aceita apenas o Duplex 1. Se já tiver um `.env` antigo, atualize `GEMINI_MODEL`. A disponibilidade e os custos dependem da conta e das cotas do Google.

As ferramentas `get_call_context` e `draft_panel` são locais. A integração autenticada com a API/MCP do Roforge fica para a próxima etapa. O bot não possui acesso a contas ou projetos reais neste piloto.

## Operação e privacidade

- Hospede como processo persistente. Funções HTTP de curta duração não mantêm a chamada de voz.
- O áudio do solicitante é enviado ao Google durante a sessão. Informe os participantes e verifique os termos de tratamento de dados antes de uso público.
- O recebimento de áudio depende de `@discordjs/voice`; a própria biblioteca informa que o Discord não documenta o recebimento e sua estabilidade não é garantida.
- O Duplex não é indicado para escuta permanente. O envio contínuo de silêncio também conta como uso ativo. O Google informa que o modelo é otimizado para inglês e a qualidade em português pode variar.
- O Discord e o Gemini exigem credenciais válidas. Nunca publique o arquivo `.env`.
- Para diagnosticar falhas, confira permissões do canal, conectividade UDP, suporte ao modelo e cotas do Gemini. O piloto não armazena transcrições.

## Referências

- [Gemini Live API](https://aistudio.google.com/docs/live-api)
- [Gemini Live Duplex 1](https://aistudio.google.com/docs/models/gemini-live-duplex-1)
- [Function calling no Live](https://aistudio.google.com/docs/live-api/tools)
- [Protocolo Duplex](https://aistudio.google.com/docs/live-api/duplex)
- [Discord Voice](https://docs.discord.com/developers/topics/voice-connections)
- [discord.js voice](https://discord.js.org/docs/packages/voice/main)
