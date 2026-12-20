# RoforgeDBot

Piloto de voz do Gui no Discord com **Gemini 4 Live** (`gemini-4-live`). O serviço pode operar uma ou duas identidades oficiais de bot. Cada identidade atende um canal de voz por servidor, com as mesmas ferramentas locais durante a chamada.

## Comandos

- `/gui entrar` seleciona um bot disponível para o canal do solicitante.
- `/gui status` mostra quantos Guis estão ocupados no servidor.
- `/gui participar` autoriza o envio da sua voz ao Gui já presente no canal.
- `/gui sair` encerra sua participação e cancela sua solicitação pendente.
- `/gui painel` publica um painel Components V2 com botões de chamada, saída e atualização. Exige Gerenciar Servidor.

Se o principal estiver ocupado e o segundo bot ainda não estiver instalado, a solicitação oferece um link oficial do Discord com o servidor e as permissões de voz preenchidos. Um administrador autoriza a instalação. O evento de entrada do segundo bot retoma a solicitação se o usuário continuar no canal, houver permissões e ela tiver menos de 10 minutos. As solicitações pendentes ficam em memória e são perdidas ao reiniciar o serviço. Se o painel não tiver sido atualizado após reinício, use Atualizar.

O Discord exige autorização humana para instalar o bot no servidor. Os botões não concedem permissões por conta própria. O link abre diretamente o fluxo do Discord, sem exigir uma página intermediária no Roforge. Para instalação por administradores de outros servidores, habilite a instalação por terceiros do segundo aplicativo no Developer Portal, quando aplicável.

O consentimento é confirmado por usuário e servidor. Só o áudio de participantes autorizados é processado. O Google transcreve a fala e o OpenRouter classifica o texto. Conversas de terceiros são ignoradas e falas ambíguas geram a pergunta “Foi comigo?”. Só falas dirigidas ao Gui seguem ao Live. Uma despedida dirigida ao Gui encerra a participação após a resposta. Quando ninguém permanece, a sessão fecha. As respostas são audíveis no canal.

A transcrição usa `GEMINI_TRANSCRIPTION_MODEL` (padrão `gemini-2.5-flash`) e a classificação usa `openrouter/free`. Cada trecho consome cota das APIs e pode gerar custo adicional. O contexto recente fica apenas em memória durante a sessão. O reconhecimento pode errar e a classificação falha em silêncio quando a API está indisponível. As ferramentas atuais consultam a chamada e criam rascunhos temporários de painéis. Elas ainda não modificam projetos reais do Roforge.

## Configuração

Requisitos Node.js 24.17 ou superior, npm, conexão persistente e acesso de saída UDP para voz.

1. Crie duas aplicações de bot no [Discord Developer Portal](https://discord.com/developers/applications). Convide o principal ao servidor com permissões View Channel, Connect e Speak. O segundo pode ser instalado pelo painel quando necessário. Registre os comandos apenas na aplicação principal, usando `applications.commands` e `bot`.
2. Copie `.env.example` para `.env`. Preencha o token principal, o segundo token, o ID do servidor de teste e a chave Gemini. Mantenha os tokens privados.
3. Execute no diretório do projeto.

```bash
npm ci
npm test
npm run register
npm start
```

O bot principal recebe comandos e menções e pode responder no chat. O segundo bot atua exclusivamente em voz. Ele não recebe eventos de mensagens, não registra comandos e não envia mensagens de texto. O principal só o seleciona quando não está disponível para a chamada e o segundo possui permissão no canal. Convide o segundo apenas com o escopo `bot`, com View Channel, Connect e Speak, sem Send Messages. O principal precisa de Send Messages para responder a menções.

A voz padrão é Charon. Para alterar, defina `GEMINI_VOICE` com uma voz predefinida compatível com o Gemini Live.

O segundo token é opcional para testar um único bot. Com ambos conectados, duas pessoas em canais diferentes podem executar `/gui entrar`. A distribuição usa identidades Discord distintas e uma sessão Gemini por chamada. O bot encerra quando o solicitante sai do canal ou ao atingir `SESSION_SECONDS`.

## Render Web Service

Crie um **Web Service** Node no Render apontando para a branch desejada. Configure o build como `npm ci`, o start como `npm start` e o Health Check Path como `/health`. Use Node.js 24.17 ou superior. O Render define `PORT` e termina TLS na borda, oferecendo HTTPS no endereço `onrender.com`. O processo escuta HTTP em `0.0.0.0:$PORT`.

- `GET /ping` e `GET /` retornam `200 ok` enquanto o processo responde.
- `GET /health` retorna `200 ok` quando os bots configurados estão conectados ao Discord e `503` enquanto não estão.
- Um monitor externo pode consultar `https://SEU-SERVICO.onrender.com/ping` a cada 5–10 minutos. O bot não agenda pings a si mesmo.

O plano Free pode suspender serviços após 15 minutos sem tráfego recebido. Pings externos podem reduzir a ociosidade, mas a disponibilidade contínua depende dos limites e da operação do Render. As 750 horas gratuitas mensais são compartilhadas pelo workspace. Ao esgotá-las, os serviços Free são suspensos até o mês seguinte. Um ping não garante que a conexão de voz esteja funcional. Verifique UDP e a chamada real no ambiente hospedado.

### Variáveis no painel do Render

| Variável | Valor |
| --- | --- |
| `DISCORD_TOKEN` | Token do bot principal |
| `DISCORD_TOKEN_2` | Token do segundo bot, opcional |
| `DISCORD_GUILD_ID` | ID do servidor de teste |
| `GEMINI_API_KEY` | Chave do projeto Google AI Studio |
| `GEMINI_MODEL` | `gemini-4-live` |
| `GEMINI_VOICE` | Voz predefinida, padrão `Charon` |
| `GEMINI_INTENT_MODEL` | Modelo de classificação, padrão `gemini-2.5-flash` |
| `REGISTER_COMMANDS` | `true` para registrar `/gui` ao iniciar; depois pode voltar a `false` |
| `SESSION_SECONDS` | Duração máxima de cada sessão, padrão 600 |

Os Application IDs dos dois bots são obtidos automaticamente do Discord após login com os respectivos tokens. Remova `DISCORD_CLIENT_ID` e `DISCORD_CLIENT_ID_2` do Render se estiverem configurados. Valores antigos dessas variáveis são ignorados. O segundo bot precisa estar instalado no servidor com permissão de voz para receber uma chamada. Use `/gui status` para verificar o estado de cada bot. Os logs mostram por que um bot não está elegível para o canal, sem expor tokens. Guarde tokens e chave nas variáveis secretas do Render. Não publique `.env`. O Client Secret do Discord não é necessário para este piloto.

## Teste de cota Gemini

```bash
npm run probe:two
```

Abre duas conexões Live simultaneamente com a mesma chave, mantém ambas por três segundos e encerra as sessões. O teste pode consumir cota e gerar uso faturável conforme o plano. Execute sem outras sessões ativas para medir a capacidade disponível. O resultado confirma apenas a aceitação naquele momento, sem garantir capacidade futura.

## Integração

O SDK oficial `@google/genai` conecta ao Gemini 4 Live por `BidiGenerateContent` em `v1beta`, com function calling. O áudio Opus do Discord é convertido para PCM de 16 kHz; a resposta PCM é convertida para reprodução no canal.

O processo exige hospedagem persistente. O recebimento de áudio depende de `@discordjs/voice`, cuja documentação alerta que o Discord não documenta esse recurso. Informe os participantes sobre o processamento de voz. O bot não grava áudio em disco. Transcrições recentes de pedidos são mantidas em memória para interpretar continuações e descartadas ao sair da sessão.

## Referências

- [Gemini 4 Live](https://aistudio.google.com/docs/models/gemini-4-live)
- [Gemini Live API](https://aistudio.google.com/docs/live-api)
- [Function calling no Live](https://aistudio.google.com/docs/live-api/tools)
- [Cotas Gemini](https://aistudio.google.com/docs/rate-limits#gemini-4-live)
- [Discord Voice](https://docs.discord.com/developers/topics/voice-connections)

## Conexão com o Roforge e privacidade

Configure primeiro o backend Roforge e aplique a migração
`20261219210000_discord_voice_bridge.sql` no Supabase. No Roforge, configure
`OPENROUTER_API_KEY`, `GEMINI_API_KEY`, a chave administrativa Supabase e
`ROFORGE_BOT_SHARED_SECRET` com um segredo aleatório de pelo menos 32 caracteres.
No Render do bot, configure `OPENROUTER_API_KEY`, `ROFORGE_BOT_API_URL` com a origem
HTTPS do Roforge e o mesmo `ROFORGE_BOT_SHARED_SECRET`. Preserve os tokens Discord
e a chave Gemini. As chaves nunca devem ir para o navegador.

1. Registre os comandos com `REGISTER_COMMANDS=true` e reinicie.
2. O administrador usa `/gui privacidade` e escolhe **Ativar no servidor**.
   O bot principal precisa de **Mute Members** e **Deafen Members** no canal,
   além das permissões normais de voz. A hierarquia do Discord também se aplica.
3. Publique o aviso retornado no quadro de avisos. Usuários sem consentimento
   recebem uma DM com opções. Se a DM estiver bloqueada, `/gui participar` ou
   `/gui entrar` oferece confirmação privada no servidor.
4. O consentimento é salvo por usuário e servidor. A opção de revogação fica em
   `/gui privacidade`. Restrições anteriores são preservadas. Se o bot não puder
   aplicar a política, a chamada é encerrada. O bot restaura apenas os bloqueios
   que registrou, inclusive ao voltar à voz após reinício.
5. Use `/gui conectar` e abra o botão privado para vincular sua conta. Se já
   estiver autenticado no Roforge, o fluxo reutiliza a sessão e retorna ao
   Discord após a autorização. Também é possível conectar diretamente em
   **Perfil → Discord · Gui**. O código manual continua opcional.

O Google transcreve a fala autorizada. O SDK OpenRouter envia o texto ao roteador
`openrouter/free` para classificar contexto. O modelo gratuito pode variar e
ter limites. A fala ambiente de pessoas autorizadas também é transcrita. Em
dúvida, o Gui pergunta “Foi comigo?” e aguarda confirmação. A confirmação não
executa ferramentas antes de esclarecer a intenção.

## Ferramentas do Roforge no Discord

Use `/gui conectar` sem código ou conecte em **Perfil → Discord · Gui**.
Configure o OAuth da aplicação principal no Vercel conforme
`docs/discord-account-linking.md` no repositório Roforge. Registre os comandos
novamente com `REGISTER_COMMANDS=true` após atualizar o bot.
No comando `/roforge ferramentas`, consulte nomes e contratos. Em
`/roforge executar`, informe a ferramenta e os argumentos JSON, diretamente
ou em um arquivo de até 100 KB. A conclusão é privada. O autocomplete sugere nomes.

O Gui principal também responde a menções por mensagem privada. Na chamada,
peça ao Gui para consultar projetos, inspecionar elementos, criar ou editar
interfaces, testar ou exportar. Alterações exigem um botão de confirmação
com os argumentos anexados. Se DMs estiverem bloqueadas, use o comando
`/roforge` para confirmar pelo próprio servidor.

Ferramentas disponíveis incluem motores 2D/3D, catálogo, assets, wishlist,
comunidade, tarefas, Vault e integração Studio, conforme as permissões e
serviços ativos no Roforge. O EditorJogo e a Geração3D ainda dependem dos
motores correspondentes. O Studio ao vivo exige uma sessão conectada.
Resultados de projetos e seus nomes podem ser enviados aos modelos para
planejar pedidos. O perfil Roforge explica a delegação e permite revogá-la.

A sessão delegada expira com o access token Supabase. Use **Renovar acesso do
Gui** no perfil para continuar. Configure `ROFORGE_DISCORD_TOKEN_KEY` somente
no backend Roforge e aplique também a migração
`20261219220000_discord_tool_delegation.sql`. O bot não recebe tokens Supabase.

## Planejamento, memória e colaboração
- Diga “Gui, planeje”. O dono escolhe os participantes presentes naquele momento.
  Novas entradas no canal não alteram o grupo. Só o dono inclui ou remove pessoas.
- Quando houver planos concorrentes, o Gui pergunta qual usar. Use
  `/plano listar`, `ver`, `retomar`, `ideia`, `membros`, `sair` e `fechar`
  como alternativa à voz. Um plano privado continua na DM do Gui.
- `/gui memoria` controla a memória pessoal. O perfil Roforge também permite
  desativá-la e apagá-la, controlar a aprovação de colaboradores e desligar
  a memória compartilhada de cada projeto.
- `/roforge colaborar` e a ferramenta de voz permitem compartilhar uma cópia
  para consulta, convidar, inspecionar, editar e revogar acesso. Convites exigem
  aceite do destinatário. Edições exigem confirmação do autor; a aprovação
  automática pelo dono vem ativada por padrão. Quando desativada, o dono recebe a solicitação.
- `/roforge acompanhar` envia uma DM quando uma tarefa acompanhada termina.
  A consulta exige uma sessão Roforge válida; renove o acesso e reassine o
  acompanhamento se ela expirar.

Aplique `20261220010000_discord_planning_collaboration.sql` no Supabase antes
de ativar esta versão. Registre novamente os comandos. O aviso de voz foi
atualizado e exige novo consentimento para a memória pessoal.
