# Examinador de postura · Vandinho, o seu personal

App web que usa a **câmera do celular** para corrigir a execução dos movimentos, com o **Vandinho**, um personal virtual com inteligência artificial.

- Ao entrar, a pessoa escolhe o **esporte**: Musculação, Funcional, Corrida, Beach tennis, Muay thai, Jiu-jitsu, Capoeira ou Natação. Depois escolhe um movimento da lista **ou digita outro** daquele esporte.
- Dois modos:
  - **Ao vivo:** apoia o celular e faz a série. O app desenha o esqueleto (verde = certo, vermelho = erro), conta as repetições e corrige **na hora**, na tela e **por voz**. A série é gravada (até 30 s).
  - **Vídeo gravado:** grava pela câmera do celular ou escolhe da galeria um vídeo de **até 30 segundos**. O app analisa o vídeo do mesmo jeito.
- No fim, nos dois modos, o Vandinho explica **como corrigir, em texto e por voz**, e o app gera:
  - o **vídeo com as correções desenhadas**, em **480p**, que fica salvo na plataforma por **30 dias**;
  - um **PDF explicativo** com os números, os pontos de atenção, o comentário do Vandinho e **prints do vídeo** nos momentos dos erros.
- **Histórico e evolução:** cada análise fica guardada no sistema. Na próxima vez que a pessoa fizer o mesmo movimento, o app compara com o teste anterior e mostra a evolução na tela, o Vandinho comenta o que melhorou e o que piorou, e o PDF traz a tabela **antes × agora** e o gráfico dos últimos testes.
- O Vandinho tem uma **base de conhecimento de cada esporte** (técnica, erros comuns e regras atuais de competição) e responde dúvidas no chat.
- **App instalável (PWA):** dá para instalar na tela inicial do celular (Android e iPhone) e do computador. Abre em tela cheia, com ícone próprio e atalhos para os esportes.
- Login com **e-mail e senha**, **Google** e **Apple** (Firebase Authentication). Perfil no **Realtime Database**: nome, e-mail, WhatsApp, data de nascimento e **foto em WebP**.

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
| Perfil, último esporte e lista de vídeos | Navegador → Realtime Database (`usuarios/{uid}`) | `assets/js/perfil.js`, `database.rules.json` |
| Foto em WebP | No navegador; no Safari, que não gera WebP, a função converte | `assets/js/perfil.js` → `api/foto.js` |

### Esportes e movimentos

| Esporte | Movimentos prontos (dá para digitar outros) |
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
- **Os outros e qualquer movimento digitado:** a IA monta a **correção específica** daquele movimento, dentro do esporte (qual articulação se move, de quanto a quanto, e até 4 erros para vigiar). Golpes, chutes e braçadas contam como repetições. O servidor confere a resposta da IA, e a regra fica guardada no aparelho, então cada movimento só gasta IA na primeira vez.
- **Se a IA não conseguir:** modo livre (acha a articulação que mais se move, conta as repetições e confere amplitude e ritmo).
- **Natação:** a câmera não enxerga bem o corpo dentro d'água. O app avisa e sugere filmar de fora da piscina ou treinar o gesto fora da água.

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

### Histórico e evolução

- Ao fim de cada análise, o app grava um resumo em `usuarios/{uid}/historico`: esporte, movimento, modo, repetições, % sem erro (ou % do tempo em boa posição), amplitude média, passos por minuto e os erros com a frequência. **Não tem vídeo nem imagem**, e o resumo **não apaga depois de 30 dias** (os vídeos apagam).
- Ao escolher um movimento já testado, aparece **"Último teste (dd/mm): ..."**.
- No teste seguinte do mesmo movimento, o resultado mostra **Evolução desde o último teste**:
  - cada medida antes e agora, marcada como melhorou, piorou ou igual (amplitude: depende do movimento; por exemplo, no agachamento descer mais é melhor);
  - os erros **corrigidos**, os que **apareceram** e os que continuam, com a frequência antes e agora.
- O **Vandinho** recebe essa comparação e começa a resposta pela evolução.
- O **PDF** ganha a seção "Evolução desde o último teste", com a tabela e o gráfico de barras dos últimos 8 testes daquele movimento. No primeiro teste, o PDF avisa que o próximo vai mostrar a evolução.
- A lógica fica em `assets/js/historico.js`, que não depende do Firebase e tem testes no Node.

### Desempenho

O detector roda no processador do celular. Para a câmera não travar, ele roda no máximo ~30 vezes por segundo e nunca ocupa mais que ~70% do tempo, e é "aquecido" ao abrir a página. A câmera é pedida em 640 × 480.

## Estrutura

```
manifest.webmanifest        nome, ícones, cores e atalhos do app instalado (PWA)
assets/img/icones/          ícones do app (192, 512, maskable e Apple)
index.html                  telas: login, cadastro, recuperar senha, confirmar e-mail, esportes, análise e player
assets/css/app.css          estilos
assets/img/vandinho.svg     avatar do Vandinho (também é o ícone da aba)
assets/js/app.js            entrada: login, perfil e tela dos esportes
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
assets/js/vandinho.js       chat (botão flutuante) e busca da regra de um movimento
api/_auth.js                confere o login do Firebase (usado pelas funções)
api/vandinho.js             POST /api/vandinho  chat e regra de movimento
api/video.js                POST/DELETE /api/video  guarda e apaga vídeo e PDF no Vercel Blob (30 dias)
api/limpeza.js              GET /api/limpeza  rotina diária que apaga o que passou de 30 dias
api/sw.js                   GET /sw.js  service worker do PWA, com versão e lista de arquivos automáticas
api/_sw-base.js             modelo do service worker: cache do app e das bibliotecas, funcionamento sem internet
api/foto.js                 POST /api/foto  converte a foto para WebP (só para o Safari)
database.rules.json         regras do Realtime Database
testes/                     testes automáticos (node --test)
```

Sem etapa de build: HTML, CSS e JavaScript puro. A Vercel só instala `@vercel/blob` e `sharp` para as funções. As bibliotecas do navegador vêm de CDN (Firebase 13.4.0, MediaPipe tasks-vision 0.10.14, Font Awesome).

## Configuração

### 1. Firebase (login)

O app usa o projeto **vandinho-personal-trainner-ia**. A configuração já está em `assets/js/firebase.js` (ela é pública: a proteção vem dos domínios autorizados e das regras do banco). No [console do Firebase](https://console.firebase.google.com/project/vandinho-personal-trainner-ia):

1. **Authentication → Sign-in method**, ative:
   - **E-mail/senha**.
   - **Google**: só ativar e escolher o e-mail de suporte.
   - **Apple**: exige conta paga no [Apple Developer](https://developer.apple.com). Lá, crie um **Services ID** com "Sign in with Apple", cadastre o domínio `vandinho-personal-trainner-ia.firebaseapp.com` e a URL de retorno `https://vandinho-personal-trainner-ia.firebaseapp.com/__/auth/handler`, e crie uma **chave** para Sign in with Apple. Depois cole no Firebase o Services ID, o Team ID, o Key ID e a chave privada.
2. **Authentication → Configurações → Domínios autorizados**: adicione o domínio da Vercel e o seu domínio próprio, se tiver.
3. Opcional: em **Authentication → Modelos**, mude o idioma dos e-mails para português.

### 2. Banco de dados (Realtime Database)

1. No console, **Realtime Database → Criar banco de dados** (modo bloqueado).
2. Copie a URL que aparece no topo da aba **Dados** e confira com `databaseURL` em `assets/js/firebase.js`. O padrão é `https://vandinho-personal-trainner-ia-default-rtdb.firebaseio.com`; se o banco foi criado fora dos EUA, a URL termina em `.firebasedatabase.app` e precisa ser trocada.
3. Em **Regras**, apague o que estiver lá, cole o conteúdo de [`database.rules.json`](database.rules.json) e clique em **Publicar**.

Estrutura:

```
usuarios/{uid}/
  perfil/   nome, email, whatsapp (+55…), nascimento (AAAA-MM-DD), foto (WebP em base64), provedor, criadoEm, atualizadoEm
  esporte   último esporte escolhido (ex.: "muay-thai")
  videos/{id}/  url, pdf, esporte, movimento, modo ("gravado" ou "aovivo"), duracaoSeg, repeticoes, analise, criadoEm, expiraEm
  historico/{id}/  esporte, chave ("esporte:movimento"), movimento, modo, tipo, repeticoes, semErro, aproveitamento (%),
                   amplitude, passosPorMinuto, tempoBomSeg, erros/{e0..e5}: { texto, n }, criadoEm   (fica guardado)
```

- O histórico tem um índice por `chave` (`.indexOn` nas regras), para o app achar rápido os testes de um movimento.
- **Só o dono lê e grava os próprios dados.** O banco recusa campos fora da lista, WhatsApp e data em formato errado, foto que não seja WebP, e-mail diferente do da conta e link de vídeo que não seja da pasta da própria pessoa no Vercel Blob.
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
npm test                 # regras, esportes, histórico e evolução, PDF, perfil, service worker e as funções (Firebase, IA e Blob simulados, sem internet)
npx vercel dev           # roda o site e as funções em http://localhost:3000 (com as variáveis da Vercel)
```

Para testar no celular, use o endereço da Vercel (a câmera só funciona em **HTTPS**).

## Segurança e privacidade

- **Análise:** a detecção do corpo acontece no aparelho. Para a IA vão só o esporte, o nome do movimento, os números da série e as mensagens do chat.
- **Vídeo salvo:** o vídeo com as correções e o PDF ficam no Vercel Blob por 30 dias, com link aleatório (quem tem o link consegue abrir). A pessoa pode apagar antes em **Meus vídeos**. Pela LGPD, a política de privacidade deve dizer isso: o que é guardado, por quanto tempo e como apagar.
- **Histórico:** os resumos das análises (só números e nomes dos erros) ficam guardados sem prazo, para mostrar a evolução. Pela LGPD, a política de privacidade deve dizer isso e como pedir para apagar (no console do Firebase, apague `usuarios/{uid}/historico`).
- **Dados pessoais** (WhatsApp, data de nascimento, foto): ficam no Realtime Database e só o dono acessa pelo app. Para menores de 18 anos, a lei pede o consentimento de um responsável.
- **Firebase Analytics:** está ligado e conta visitas e uso; mencione na política de privacidade.
- **Funções:** conferem o token de login no Firebase em toda chamada, recusam e-mail não confirmado e aplicam limites diários. Esses limites ficam na memória da função: são um freio contra abuso, não uma conta exata.
- **Aviso:** o Vandinho é uma IA e **não substitui** um profissional de educação física, um professor do esporte ou um profissional de saúde. O app orienta parar em caso de dor.
