# Examinador de postura · Vandinho, o seu personal

App web que usa a **câmera do celular** para corrigir a execução dos movimentos, com o **Vandinho**, um personal virtual com inteligência artificial.

- **Página inicial (landing):** quem abre o site vê a apresentação do projeto (como funciona, esportes, recursos, professores e quem projetou, com link para [feliperodrigues.net](https://feliperodrigues.net)). O botão **Entrar**, no topo, leva para o login. Pelo app instalado, abre direto no login.
- **Aluno ou professor:** no cadastro, a pessoa diz o que é e informa o **CPF**.
  - **Professor:** botão **Alunos** no topo, cadastra quantos alunos quiser, abre a ficha de cada um e treina com ele.
  - **Aluno:** vê só a própria ficha.
  - A ficha do aluno é ligada ao **CPF**: se o aluno tem login e também passa por consultoria com um professor, os dois veem a mesma anamnese e o mesmo histórico (com a autorização do aluno).
- **Anamnese antes de treinar:** lesões (onde, lado, atual ou antiga, dor), cirurgias, condições de saúde, remédios e **PAR-Q**. A IA **adapta a correção** às lesões (amplitude menor, checagens que protegem a região) e leva as limitações em conta no chat e na análise.
- Ao entrar, a pessoa escolhe o **esporte**: Musculação, Funcional, Corrida, Beach tennis, Muay thai, Jiu-jitsu, Capoeira ou Natação. Depois escolhe um movimento da lista ou toca em **Movimento livre** para qualquer outro exercício: o Vandinho **pesquisa na internet e aprende o movimento em até 40 segundos**, mostrando a porcentagem de aprendizado e as referências que encontrou.
- Dois modos:
  - **Ao vivo:** apoia o celular e faz a série. O app desenha o esqueleto (verde = certo, vermelho = erro), conta as repetições e corrige **na hora**, na tela e **por voz**. A série é gravada (até 30 s).
  - **Vídeo gravado:** grava pela câmera do celular ou escolhe da galeria um vídeo de **até 30 segundos**. O app analisa o vídeo do mesmo jeito.
- No fim, nos dois modos, o Vandinho explica **como corrigir, em texto e por voz**, e o app gera:
  - o **vídeo com as correções desenhadas**, em **480p**, que fica salvo na plataforma por **30 dias**;
  - um **PDF explicativo** com os números, os pontos de atenção, o comentário do Vandinho e **prints do vídeo** nos momentos dos erros.
- **Histórico e evolução:** cada análise fica guardada no sistema. Na próxima vez que a pessoa fizer o mesmo movimento, o app compara com o teste anterior e mostra a evolução na tela, o Vandinho comenta o que melhorou e o que piorou, e o PDF traz a tabela **antes × agora** e o gráfico dos últimos testes.
- O Vandinho tem uma **base de conhecimento de cada esporte** (técnica, erros comuns e regras atuais de competição) e responde dúvidas no chat.
- **App instalável (PWA):** dá para instalar na tela inicial do celular (Android e iPhone) e do computador. Abre em tela cheia, com ícone próprio e atalhos para os esportes.
- Login com **e-mail e senha** e **Google** (Firebase Authentication). Perfil no **Realtime Database**: nome, e-mail, WhatsApp, data de nascimento, **foto em WebP**, tipo de conta e CPF.

## Como funciona

| Parte | Onde roda | Arquivo |
|---|---|---|
| Login, cadastro, recuperação de senha e confirmação de e-mail | Navegador + Firebase Authentication | `assets/js/app.js`, `assets/js/firebase.js` |
| Escolha do esporte e base de conhecimento | Navegador e função da IA | `assets/js/esportes.js` |
| Detecção do corpo (33 pontos, ~30 vezes por segundo) | No celular, com **MediaPipe Pose** | `assets/js/postura.js` |
| Ângulos, repetições, amplitude, passos por minuto e erros | No celular | `assets/js/postura-regras.js` |
| Vídeo 480p com as correções desenhadas | No celular (canvas + MediaRecorder) | `assets/js/postura.js` |
| PDF com prints | No celular, sem biblioteca externa | `assets/js/relatorio.js`, `assets/js/pdf.js` |
| Guardar vídeo e PDF por 30 dias | Função da Vercel → **Vercel Blob** | `api/video.js`, `api/limpeza.js` |
| Chat do Vandinho e regra de um movimento novo | Navegador → função da Vercel → IA | `assets/js/vandinho.js` → `api/vandinho.js` |
| Página inicial (landing) e telas de login | Navegador | `index.html`, `assets/js/app.js` |
| Professor e alunos, ficha pelo CPF, anamnese | Navegador → Realtime Database (`alunos/{cpf}`, `professores/{uid}`) | `assets/js/alunos.js`, `assets/js/ficha.js`, `assets/js/anamnese.js` |
| Perfil, último esporte e lista de vídeos | Navegador → Realtime Database (`usuarios/{uid}`) | `assets/js/perfil.js`, `database.rules.json` |
| Foto em WebP | No navegador; no Safari, que não gera WebP, a função converte | `assets/js/perfil.js` → `api/foto.js` |

### Esportes e movimentos

| Esporte | Movimentos prontos (e o Movimento livre para qualquer outro) |
|---|---|
| Musculação | agachamento livre e de frente, supino reto, levantamento terra, remada curvada, desenvolvimento, elevação lateral, afundo, stiff, rosca direta, flexão, prancha, postura em pé |
| Funcional | burpee, agachamento com salto, afundo alternado, kettlebell swing, mountain climber, polichinelo, thruster, wall ball, flexão, prancha |
| Corrida | passada e cadência (conta **passos por minuto**), skipping alto, anfersen, dribling, postura de corrida |
| Beach tennis | forehand, backhand, saque, smash, voleio, bandeja, base e split step |
| Muay thai | guarda e base, jab, direto, gancho, upper, chute circular, teep, joelhada, cotovelada |
| Jiu-jitsu | fuga de quadril, ponte (upa), levantada técnica, sprawl, rolamento para trás, entrada de baiana, postura na guarda |
| Capoeira | ginga, meia-lua de frente, armada, queixada, martelo, au, negativa, esquiva, cocorinha |
| Natação | braçada do crawl e de costas (fora da água), streamline, pernada, rotação e respiração, saída |

- **Movimentos com regra pronta** (agachamento, flexão, rosca, prancha, postura e a passada da corrida): a correção começa na hora.
- **Os outros movimentos da lista:** a IA monta a **correção específica** daquele movimento, dentro do esporte (qual articulação se move, de quanto a quanto, e até 4 erros para vigiar). Golpes, chutes e braçadas contam como repetições. O servidor confere a resposta da IA, e a regra fica guardada no aparelho, então cada movimento só gasta IA na primeira vez.
- **Se a IA não conseguir:** modo livre (acha a articulação que mais se move, conta as repetições e confere amplitude e ritmo).
- **Natação:** a câmera não enxerga bem o corpo dentro d'água. O app avisa e sugere filmar de fora da piscina ou treinar o gesto fora da água.

### Movimento livre: a IA pesquisa e aprende (até 40 s)

Em todo esporte, o último botão da lista é **Movimento livre**. Ele abre um pop-up que pergunta **qual é o exercício**, e então:

1. **Pesquisa (até ~26 s):** a função `api/vandinho.js` (ação `pesquisar`) pede à IA que pesquise o movimento na internet. Ela usa a ferramenta `browser_search` da GroqCloud, que existe nos modelos `openai/gpt-oss-20b` e `openai/gpt-oss-120b` e roda nos servidores da Groq, sem outra chave. A resposta traz um resumo da técnica (articulações, amplitude, de que lado filmar, erros comuns) e as **fontes** (título e endereço).
2. **Correção (o tempo que sobrar):** com o resumo, a IA monta a regra de correção pela câmera (ação `regra` com `aprendizado`). O servidor confere a regra.
3. **Na tela:**
   - um anel e uma barra com a **porcentagem de aprendizado**;
   - o tempo que falta;
   - as **referências pesquisadas** (links), aparecendo uma a uma;
   - o resumo do que foi aprendido.
   - A porcentagem é uma estimativa pelo tempo de cada etapa, porque a IA não informa o progresso: sobe até 60% na pesquisa, até 95% na correção e chega a 100% quando termina.
4. **Limite de 40 segundos:** se a pesquisa ou a correção passar do tempo, o pop-up termina antes dos 40 s. O anel fica amarelo e o Vandinho segue no **modo livre**, contando repetições e conferindo amplitude e ritmo.
5. **O que ele aprendeu continua valendo:**
   - fica guardado no aparelho: na próxima vez, o mesmo exercício abre na hora, sem nova pesquisa;
   - vai para o chat e para a análise da série;
   - as referências aparecem no PDF ("Referências que o Vandinho pesquisou").
   - Com lesão na anamnese, a correção também é adaptada.

Sem a ferramenta de busca (outro modelo ou provedor), o Vandinho aprende com o que o modelo já sabe e avisa que não pesquisou na internet. A função `api/vandinho.js` pode rodar até 60 s na Vercel (`maxDuration` em `vercel.json`).

### Base de conhecimento

Fica em `assets/js/esportes.js` (`conhecimento` de cada esporte e a data `ATUALIZADO_EM`). Ela vai junto no pedido à IA, e o Vandinho cita a data quando fala de regra de competição. Inclui, por exemplo:

- **Corrida:** cadência por intensidade (não existe um número único, como os 180 passos/min).
- **Beach tennis (ITF):** sem vantagem, sem segundo saque, match tie-break de 10 pontos.
- **Jiu-jitsu (IBJJF):** as mudanças que valem a partir de 1º/1/2027 (guarda fechada pulando, chave de pé reta por faixa e idade, puxada dupla de guarda).
- **Muay thai (IFMA):** como os golpes pontuam.

Para atualizar, edite o texto e a data em `assets/js/esportes.js`.

### Vídeos e relatórios

- O vídeo salvo é o **vídeo já com o esqueleto e as correções desenhados**, em 480p (~900 kbps, 30 s dão ~3,5 MB). Fica no **Vercel Blob** com prazo de **30 dias**; depois disso, uma rotina diária (`/api/limpeza`) apaga o que passou do prazo.
- O PDF fica salvo junto e também pode ser baixado na hora.
- Em **Meus vídeos** (tela dos esportes), a pessoa assiste, baixa o PDF ou apaga antes do prazo.
- O link de cada arquivo é longo e aleatório: só quem tem o link abre.

### App instalável (PWA)

- **Android e computador (Chrome, Edge):** aparece o cartão **Instalar o Vandinho** na tela de login e na tela dos esportes, e o item **Instalar o app** no menu da conta.
- **iPhone (Safari):** o cartão explica o caminho: **Compartilhar → Adicionar à Tela de Início**.
- **Atalhos:** segurando o ícone do app (Android), dá para abrir direto Musculação, Corrida, Beach tennis ou Muay thai.
- **Mais rápido:** os arquivos do app, o Firebase, o MediaPipe e o modelo do corpo ficam guardados no aparelho depois do primeiro uso.
- **Sem internet:** o app abre a última versão guardada. O login, a IA e o salvamento dos vídeos precisam de internet.
- **Versão nova, sem fazer nada:** quem entrega o `/sw.js` é a função `api/sw.js`. A versão é uma impressão digital (SHA-256) de todos os arquivos do app (`index.html`, `manifest.webmanifest` e a pasta `assets`), e a lista de arquivos guardados é montada lendo o `index.html` e os `import` dos módulos. Então **toda publicação que muda o app vira uma versão nova sozinha**: quem tem o app instalado vê **Nova versão do Vandinho → Atualizar**. O app nunca recarrega sozinho (para não cortar uma gravação).

Ao mudar um módulo, continue aumentando o `?v=` dele (em `index.html` ou nos `import`): isso vale para quem abre pelo navegador sem o app instalado.

### Professores, alunos e CPF

| Situação | O que acontece |
|---|---|
| Professor cadastra um aluno com CPF novo | A ficha nasce ligada ao professor. Depois vem a anamnese. |
| Esse aluno cria login depois, com o mesmo CPF | A conta dele assume a ficha **se o e-mail confirmado for o mesmo** que o professor colocou no cadastro. Os dois passam a ver a mesma anamnese e o mesmo histórico. Com e-mail diferente, o app avisa o aluno para pedir ao professor que corrija o e-mail. |
| Aluno com login cria a própria ficha | Na primeira entrada, a ficha é criada e a anamnese é obrigatória antes do primeiro treino. |
| Professor cadastra um CPF que já tem ficha | O professor não vê nada: o app envia um **pedido**. O aluno vê "Fulano quer acompanhar os seus treinos" e escolhe **Aceitar** ou **Recusar**. |
| O aluno quer tirar um professor | Na ficha, **Remover**: o professor perde o acesso. O professor também pode tirar o aluno da lista. |

- O tipo de conta (aluno ou professor) e o CPF são escolhidos uma vez e não mudam depois. Cada CPF só pode estar em uma conta.
- O CPF é conferido pelos dígitos verificadores, mas não é consultado na Receita.
- Na lista do professor, o CPF aparece mascarado (`529.***.***-25`).
- **Adaptação às lesões:**
  - Com lesão na anamnese, cada movimento usa uma regra montada pela IA para aquele aluno, guardada à parte para cada conjunto de limitações. Se a IA falhar, vale a regra padrão, com aviso.
  - O chat e a análise recebem o texto das limitações; o PDF mostra "Correção adaptada para: ...".
- PAR-Q com algum "sim": a ficha avisa que é recomendado ter **liberação médica**.
- A lógica fica em `assets/js/alunos.js` (telas), `assets/js/ficha.js` (escritas no banco, pelo CPF) e `assets/js/anamnese.js` (anamnese e texto das limitações).

### Histórico e evolução

- Ao fim de cada análise, o app grava um resumo na ficha do aluno, em `alunos/{cpf}/historico` (com quem fez a análise e o link do PDF): esporte, movimento, modo, repetições, % sem erro (ou % do tempo em boa posição), amplitude média, passos por minuto e os erros com a frequência. **Não tem vídeo nem imagem**, e o resumo **não apaga depois de 30 dias** (os vídeos apagam).
- Ao escolher um movimento já testado, aparece **"Último teste (dd/mm): ..."**.
- No teste seguinte do mesmo movimento, o resultado mostra **Evolução desde o último teste**:
  - cada medida antes e agora, marcada como melhorou, piorou ou igual (amplitude: depende do movimento; por exemplo, no agachamento descer mais é melhor);
  - os erros **corrigidos**, os que **apareceram** e os que continuam, com a frequência antes e agora.
- O **Vandinho** recebe essa comparação e começa a resposta pela evolução.
- Na ficha, o botão **Histórico** lista as últimas análises (de quem treinou e do professor), com o PDF enquanto ele estiver salvo.
- O **PDF** ganha a seção "Evolução desde o último teste", com a tabela e o gráfico de barras dos últimos 8 testes daquele movimento. No primeiro teste, o PDF avisa que o próximo vai mostrar a evolução.
- A lógica fica em `assets/js/historico.js`, que não depende do Firebase e tem testes no Node.

### Desempenho

O detector roda no processador do celular. Para a câmera não travar, ele roda no máximo ~30 vezes por segundo e nunca ocupa mais que ~70% do tempo, e é "aquecido" ao abrir a página. A câmera é pedida em 640 × 480.

## Estrutura

```
manifest.webmanifest        nome, ícones, cores e atalhos do app instalado (PWA)
assets/img/icones/          ícones do app (192, 512, maskable e Apple)
index.html                  página inicial e telas: login, cadastro, recuperar senha, confirmar e-mail, alunos, anamnese, esportes, análise e player
assets/css/app.css          estilos
assets/img/vandinho.svg     avatar do Vandinho (também é o ícone da aba)
assets/js/app.js            entrada: página inicial, login, perfil (aluno ou professor, CPF) e tela dos esportes
assets/js/alunos.js         professor (botão Alunos, lista, cadastro, pedidos), ficha do aluno e anamnese
assets/js/ficha.js          CPF (validação e máscaras) e as escritas no banco que ligam aluno, professor e ficha
assets/js/anamnese.js       perguntas da anamnese (lesões, condições, PAR-Q) e o texto das limitações para a IA
assets/js/esportes.js       os 8 esportes: movimentos, dicas de câmera e base de conhecimento
assets/js/pwa.js            registra o service worker, botão de instalar e aviso de versão nova
assets/js/firebase.js       configuração do Firebase, Authentication, Analytics e mensagens de erro
assets/js/perfil.js         perfil, esporte e lista de vídeos no Realtime Database; foto em WebP
assets/js/perfil-util.js    validação do WhatsApp e da data de nascimento
assets/js/postura.js        câmera, vídeo gravado, MediaPipe, gravação 480p, voz, resultado e "Meus vídeos"
assets/js/postura-regras.js regras dos movimentos (sem câmera: dá para testar no Node)
assets/js/historico.js      resumo de cada análise para o histórico e comparação com o teste anterior
assets/js/pdf.js            gerador de PDF mínimo (texto e imagens JPEG)
assets/js/relatorio.js      monta o relatório da análise em PDF
assets/js/aprender.js       Movimento livre: pop-up, pesquisa na internet, porcentagem de aprendizado e referências (até 40 s)
assets/js/vandinho.js       chat (botão flutuante) e busca da regra de um movimento
api/_auth.js                confere o login do Firebase (usado pelas funções)
api/vandinho.js             POST /api/vandinho  chat e regra de movimento
api/video.js                POST/DELETE /api/video  guarda e apaga vídeo e PDF no Vercel Blob (30 dias)
api/limpeza.js              GET /api/limpeza  rotina diária que apaga o que passou de 30 dias
api/sw.js                   GET /sw.js  service worker do PWA, com versão e lista de arquivos automáticas
api/_sw-base.js             modelo do service worker: cache do app e das bibliotecas, funcionamento sem internet
api/foto.js                 POST /api/foto  converte a foto para WebP (só para o Safari)
database.rules.json         regras do Realtime Database
testes/                     testes automáticos (node --test); _regras.mjs avalia as regras do banco sem emulador
```

Sem etapa de build: HTML, CSS e JavaScript puro. A Vercel só instala `@vercel/blob` e `sharp` para as funções. As bibliotecas do navegador vêm de CDN (Firebase 13.4.0, MediaPipe tasks-vision 0.10.14, Font Awesome).

## Configuração

### 1. Firebase (login)

O app usa o projeto **vandinho-personal-trainner-ia**. A configuração já está em `assets/js/firebase.js` (ela é pública: a proteção vem dos domínios autorizados e das regras do banco). No [console do Firebase](https://console.firebase.google.com/project/vandinho-personal-trainner-ia):

1. **Authentication → Sign-in method**, ative:
   - **E-mail/senha**.
   - **Google**: só ativar e escolher o e-mail de suporte.
2. **Authentication → Configurações → Domínios autorizados**: adicione o domínio da Vercel e o seu domínio próprio, se tiver.
3. Opcional: em **Authentication → Modelos**, mude o idioma dos e-mails para português.

### 2. Banco de dados (Realtime Database)

1. No console, **Realtime Database → Criar banco de dados** (modo bloqueado).
2. Copie a URL que aparece no topo da aba **Dados** e confira com `databaseURL` em `assets/js/firebase.js`. O padrão é `https://vandinho-personal-trainner-ia-default-rtdb.firebaseio.com`; se o banco foi criado fora dos EUA, a URL termina em `.firebasedatabase.app` e precisa ser trocada.
3. Em **Regras**, apague o que estiver lá, cole o conteúdo de [`database.rules.json`](database.rules.json) e clique em **Publicar**.

Estrutura:

```
usuarios/{uid}/
  perfil/   nome, email, whatsapp (+55…), nascimento (AAAA-MM-DD), foto (WebP em base64), provedor,
            tipo ("aluno" ou "professor"), cpf (11 dígitos), cref (professor, opcional), criadoEm, atualizadoEm
  esporte   último esporte escolhido (ex.: "muay-thai")
  videos/{id}/  url, pdf, esporte, movimento, modo, duracaoSeg, repeticoes, analise, aluno (CPF) e alunoNome se foi o professor, criadoEm, expiraEm
cpfs/{cpf}  uid da conta dona do CPF (um CPF por conta)
alunos/{cpf}/                         a ficha do aluno
  dados/       nome, email, whatsapp, nascimento, criadoPor, criadoEm
  conta        uid do próprio aluno, quando ele tem login
  professores/{uid}  nome, desde      quem acompanha o aluno
  pedidos/{uid}      nome, email, criadoEm   professor pedindo para acompanhar
  anamnese/    objetivo, nivel, lesao, lesoes/{l0..}: { regiao, lado, quando, dor, descricao }, cirurgia, condicoes/{...},
               outrasCondicoes, medicamentos, parq/{p1..p7}, observacoes, consentimento, atualizadoEm, atualizadoPor, atualizadoPorNome
  historico/{id}/  esporte, chave ("esporte:movimento"), movimento, modo, tipo, repeticoes, semErro, aproveitamento (%),
                   amplitude, passosPorMinuto, tempoBomSeg, erros/{e0..e5}: { texto, n }, por, porNome, pdf, expiraEm, adaptado, criadoEm
professores/{uid}/
  alunos/{cpf}     nome, desde        a lista do botão Alunos
  pendentes/{cpf}  nome, criadoEm     pedidos enviados
```

- **Quem vê a ficha de um aluno:** o próprio aluno (`conta`) e os professores em `professores/`. Ninguém mais. Um professor só entra na ficha criando um CPF novo ou com o aceite do aluno.
- O histórico tem um índice por `chave` (`.indexOn` nas regras), para o app achar rápido os testes de um movimento. O histórico não pode ser apagado pelo app.
- **Perfil e vídeos:** só o dono lê e grava. O banco recusa campos fora da lista, WhatsApp e data em formato errado, foto que não seja WebP, e-mail diferente do da conta e link de vídeo que não seja da pasta da própria pessoa no Vercel Blob.
- A foto (256 × 256, de 15 a 40 KB) fica dentro do perfil, então não precisa do Firebase Storage.

### 3. IA (GroqCloud)

Crie uma chave em [console.groq.com](https://console.groq.com) → API Keys. Qualquer API de chat **compatível com a da OpenAI** funciona; basta trocar `IA_URL` e `IA_MODELO`.

> Na GroqCloud, os modelos Llama hoje são só para clientes Enterprise. Com uma chave comum, use `openai/gpt-oss-20b` (mais rápido) ou `openai/gpt-oss-120b`.

### 4. Vercel

1. Importe este repositório em [vercel.com/new](https://vercel.com/new) (Framework: **Other**, sem build).
2. **Storage → Create → Blob**, acesso **Public**, e conecte ao projeto. Isso cria a variável `BLOB_READ_WRITE_TOKEN` sozinho.
3. Em **Settings → Environment Variables**:

| Variável | Valor | Obrigatória |
|---|---|---|
| `IA_URL` | `https://api.groq.com/openai/v1` | sim |
| `IA_CHAVE` | sua chave da Groq (`gsk_…`) | sim |
| `IA_MODELO` | `openai/gpt-oss-20b` | sim |
| `BLOB_READ_WRITE_TOKEN` | criada ao conectar o Blob (passo 2) | sim, para salvar vídeos |
| `CRON_SECRET` | uma senha longa qualquer: protege a rotina `/api/limpeza` | recomendada |
| `IA_RACIOCINIO` | `low` (padrão), `medium` ou `high` (só nos gpt-oss) | não |
| `IA_LIMITE_DIA` | perguntas por pessoa por dia (padrão 60) | não |
| `VIDEOS_LIMITE_DIA` | envios de vídeo/PDF por pessoa por dia (padrão 40) | não |
| `EMAILS_PERMITIDOS` | limita quem usa a IA e salva vídeos. Ex.: `ana@gmail.com, @minhaacademia.com.br` | não |
| `FIREBASE_API_KEY` | só se mudar de projeto Firebase | não |

4. Faça um **Redeploy**.

A rotina de limpeza roda todo dia às 6h17 (UTC), configurada em `vercel.json`. A `IA_CHAVE` e o `BLOB_READ_WRITE_TOKEN` são secretos: ficam só na Vercel, nunca no código.

## Testar

```bash
npm test                 # regras do banco (cenários de professor e aluno), regras dos movimentos, esportes, histórico, PDF, perfil, service worker e as funções (Firebase, IA e Blob simulados, sem internet)
npx vercel dev           # roda o site e as funções em http://localhost:3000 (com as variáveis da Vercel)
```

As regras do banco são testadas por um avaliador local (`testes/_regras.mjs`), que roda as regras de `database.rules.json` nos cenários de professor e aluno, sem emulador. Ele cobre o que o arquivo usa, mas não é o Firebase: depois de publicar as regras, faça um teste rápido no app.

Para testar no celular, use o endereço da Vercel (a câmera só funciona em **HTTPS**).

## Segurança e privacidade

- **Análise:** a detecção do corpo acontece no aparelho. Para a IA vão só o esporte, o nome do movimento, os números da série e as mensagens do chat.
- **Vídeo salvo:** o vídeo com as correções e o PDF ficam no Vercel Blob por 30 dias, com link aleatório (quem tem o link consegue abrir). A pessoa pode apagar antes em **Meus vídeos**. Pela LGPD, a política de privacidade deve dizer isso: o que é guardado, por quanto tempo e como apagar.
- **Histórico:** os resumos das análises (só números e nomes dos erros) ficam guardados sem prazo, para mostrar a evolução. Pela LGPD, a política de privacidade deve dizer isso e como pedir para apagar (no console do Firebase, apague `alunos/{cpf}/historico`).
- **CPF e anamnese:** o CPF é dado pessoal e a anamnese é **dado de saúde (dado sensível na LGPD)**. A anamnese só é salva com a autorização marcada (consentimento), e só o aluno e os professores ligados a ele leem. A política de privacidade deve explicar o uso, o compartilhamento com o professor e como pedir para apagar (no console: `alunos/{cpf}` e `cpfs/{cpf}`).
- **Dados pessoais** (WhatsApp, data de nascimento, foto): ficam no Realtime Database e só o dono acessa pelo app. Para menores de 18 anos, a lei pede o consentimento de um responsável.
- **Firebase Analytics:** está ligado e conta visitas e uso; mencione na política de privacidade.
- **Funções:** conferem o token de login no Firebase em toda chamada, recusam e-mail não confirmado e aplicam limites diários. Esses limites ficam na memória da função: são um freio contra abuso, não uma conta exata.
- **Aviso:** o Vandinho é uma IA e **não substitui** um profissional de educação física, um professor do esporte ou um profissional de saúde. O app orienta parar em caso de dor.
