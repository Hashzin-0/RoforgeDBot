# RoforgeDBot

Piloto de voz do Gui no Discord com **Gemini 4 Live** (`gemini-4-live`). O serviço pode operar uma ou duas identidades oficiais de bot. Cada identidade atende um canal de voz por servidor, com as mesmas ferramentas locais durante a chamada.

## Comandos

- `/gui entrar` seleciona um bot disponível para o canal do solicitante.
- `/gui status` mostra quantos Guis estão ocupados no servidor.
- `/gui sair` encerra a chamada iniciada pelo próprio usuário.

Somente a voz do solicitante é enviada ao Gemini. A resposta é audível no canal. As ferramentas de demonstração consultam a chamada e criam rascunhos temporários de painéis. Elas ainda não modificam projetos reais do Roforge.

## Configuração

Requisitos Node.js 24.17 ou superior, npm, conexão persistente e acesso de saída UDP para voz.

1. Crie duas aplicações de bot no [Discord Developer Portal](https://discord.com/developers/applications). Convide ambas ao mesmo servidor com permissões View Channel, Connect e Speak. Registre os comandos apenas na aplicação principal, usando `applications.commands` e `bot`.
2. Copie `.env.example` para `.env`. Preencha o token principal, o segundo token, o Application ID principal, o ID do servidor de teste e a chave Gemini. Mantenha os tokens privados.
3. Execute no diretório do projeto.

```bash
npm ci
npm test
npm run register
npm start
```

O bot principal recebe comandos e menções e pode responder no chat. O segundo bot atua exclusivamente em voz. Ele não recebe eventos de mensagens, não registra comandos e não envia mensagens de texto. O principal só o seleciona quando não está disponível para a chamada e o segundo possui permissão no canal. Convide o segundo apenas com o escopo `bot`, com View Channel, Connect e Speak, sem Send Messages. O principal precisa de Send Messages para responder a menções.

O segundo token é opcional para testar um único bot. Com ambos conectados, duas pessoas em canais diferentes podem executar `/gui entrar`. A distribuição usa identidades Discord distintas e uma sessão Gemini por chamada. O bot encerra quando o solicitante sai do canal ou ao atingir `SESSION_SECONDS`.

## Teste de cota Gemini

```bash
npm run probe:two
```

Abre duas conexões Live simultaneamente com a mesma chave, mantém ambas por três segundos e encerra as sessões. O teste pode consumir cota e gerar uso faturável conforme o plano. Execute sem outras sessões ativas para medir a capacidade disponível. O resultado confirma apenas a aceitação naquele momento, sem garantir capacidade futura.

## Integração

O SDK oficial `@google/genai` conecta ao Gemini 4 Live por `BidiGenerateContent` em `v1beta`, com function calling. O áudio Opus do Discord é convertido para PCM de 16 kHz; a resposta PCM é convertida para reprodução no canal.

O processo exige hospedagem persistente. O recebimento de áudio depende de `@discordjs/voice`, cuja documentação alerta que o Discord não documenta esse recurso. Informe os participantes sobre o processamento de voz. O piloto não grava áudio em disco nem armazena transcrições.

## Referências

- [Gemini 4 Live](https://aistudio.google.com/docs/models/gemini-4-live)
- [Gemini Live API](https://aistudio.google.com/docs/live-api)
- [Function calling no Live](https://aistudio.google.com/docs/live-api/tools)
- [Cotas Gemini](https://aistudio.google.com/docs/rate-limits#gemini-4-live)
- [Discord Voice](https://docs.discord.com/developers/topics/voice-connections)
