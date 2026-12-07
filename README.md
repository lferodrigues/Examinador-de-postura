# Examinador de postura · Vandinho, o seu personal

App web que usa a **câmera do celular** para corrigir a execução dos exercícios **em tempo real**, com o **Vandinho**, um personal virtual com inteligência artificial.

- O aluno escolhe um exercício da lista **ou digita qualquer outro** (supino, leg press, remada…), apoia o celular e faz a série.
- O app desenha o esqueleto sobre o vídeo (verde = certo, vermelho = onde está o erro), **conta as repetições** e **corrige na hora**, na tela e **por voz**.
- No fim da série, o Vandinho comenta o resultado e responde às dúvidas no chat.
- **O vídeo nunca sai do celular.** Para a IA vão só os números da série (ângulos, repetições e erros).
- Login com **e-mail e senha**, **Google** e **Apple**, com cadastro, confirmação de e-mail e recuperação de senha (Firebase Authentication).

## Como funciona

| Parte | Onde roda | Arquivo |
|---|---|---|
| Login, cadastro, recuperação de senha e confirmação de e-mail | Navegador + Firebase Authentication | `assets/js/app.js`, `assets/js/firebase.js` |
| Detecção do corpo (33 pontos, ~30 vezes por segundo) | No celular, com **MediaPipe Pose** | `assets/js/postura.js` |
| Ângulos, contagem de repetições, amplitude e erros | No celular | `assets/js/postura-regras.js` |
| Chat do Vandinho | Navegador → função da Vercel → IA | `assets/js/vandinho.js` → `api/vandinho.js` |
| Configuração pública do Firebase | Função da Vercel (lê as variáveis) | `api/config.js` |

### Exercícios

- **Com regras próprias:** agachamento (de lado e de frente), flexão de braço, rosca direta, prancha e postura em pé.
- **Qualquer outro exercício digitado:** o Vandinho monta com a IA a **correção específica** daquele exercício: qual ângulo se move, de quanto a quanto, e até 4 erros para vigiar, com as frases de correção. O servidor confere a resposta da IA (só aceita medidas que o app sabe medir). A regra fica guardada no aparelho, então cada exercício só gasta IA na primeira vez.
- **Se a IA não conseguir:** modo livre. O app acha a articulação que mais se move, conta as repetições e confere amplitude e ritmo.

### Desempenho

O detector roda no processador do celular. Para a câmera não travar, ele roda no máximo ~30 vezes por segundo e nunca ocupa mais que ~70% do tempo. É "aquecido" ao abrir a página, para a primeira série já começar rápida. A câmera é pedida em 480 × 360 (o detector reduz para 256 px de qualquer forma).

## Estrutura

```
index.html                 telas: login, cadastro, recuperar senha, confirmar e-mail e o app
assets/css/app.css         estilos
assets/img/vandinho.svg    avatar do Vandinho (também é o ícone da aba)
assets/js/app.js           entrada: telas de login e início do app
assets/js/firebase.js      Firebase Authentication (e-mail, Google, Apple) e mensagens de erro em português
assets/js/postura.js       câmera, MediaPipe, contagem regressiva, voz e resultado da série
assets/js/postura-regras.js regras dos exercícios (sem câmera: dá para testar no Node)
assets/js/vandinho.js      chat (botão flutuante) e busca da regra de um exercício
api/config.js              GET  /api/config    configuração pública do Firebase
api/vandinho.js            POST /api/vandinho  chat e regra de exercício (confere o login)
testes/                    testes automáticos (node --test)
```

Sem etapa de build: é HTML, CSS e JavaScript puro. As bibliotecas vêm de CDN (Firebase 11.1.0, MediaPipe tasks-vision 0.10.14, Font Awesome).

## Configuração

### 1. Firebase (login)

1. Em [console.firebase.google.com](https://console.firebase.google.com), crie um projeto e adicione um **app da Web** (ícone `</>`). Copie os valores do `firebaseConfig`.
2. **Authentication → Sign-in method**, ative:
   - **E-mail/senha**.
   - **Google**: só ativar e escolher o e-mail de suporte.
   - **Apple**: exige conta paga no [Apple Developer](https://developer.apple.com). Lá, crie um **Services ID** com "Sign in with Apple", cadastre o domínio e a URL de retorno que o Firebase mostra (`https://SEU-PROJETO.firebaseapp.com/__/auth/handler`) e crie uma **chave** para Sign in with Apple. Depois cole no Firebase o Services ID, o Team ID, o Key ID e a chave privada.
3. **Authentication → Configurações → Domínios autorizados**: adicione o domínio da Vercel (ex.: `examinador-de-postura.vercel.app`) e o seu domínio próprio, se tiver.
4. Opcional: em **Authentication → Modelos**, mude o idioma dos e-mails (confirmação e nova senha) para português e personalize o remetente.

Quem se cadastra com e-mail e senha precisa **confirmar o e-mail** pelo link antes de usar o app. Quem entra com Google ou Apple já entra direto.

### 2. IA (GroqCloud)

Crie uma chave em [console.groq.com](https://console.groq.com) → API Keys. Qualquer API de chat **compatível com a da OpenAI** funciona; basta trocar `IA_URL` e `IA_MODELO`.

> Na GroqCloud, os modelos Llama hoje são só para clientes Enterprise. Com uma chave comum, use `openai/gpt-oss-20b` (mais rápido) ou `openai/gpt-oss-120b`.

### 3. Vercel

Importe este repositório em [vercel.com/new](https://vercel.com/new) (Framework: **Other**, sem build) e cadastre em **Settings → Environment Variables**:

| Variável | Valor | Obrigatória |
|---|---|---|
| `FIREBASE_API_KEY` | `apiKey` do firebaseConfig | sim |
| `FIREBASE_AUTH_DOMAIN` | `authDomain` (ex.: `seu-projeto.firebaseapp.com`) | sim |
| `FIREBASE_PROJECT_ID` | `projectId` | sim |
| `FIREBASE_APP_ID` | `appId` | sim |
| `FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` | não |
| `FIREBASE_STORAGE_BUCKET` | `storageBucket` | não |
| `IA_URL` | `https://api.groq.com/openai/v1` | sim |
| `IA_CHAVE` | sua chave da Groq (`gsk_…`) | sim |
| `IA_MODELO` | `openai/gpt-oss-20b` | sim |
| `IA_RACIOCINIO` | `low` (padrão), `medium` ou `high` (só nos gpt-oss) | não |
| `IA_LIMITE_DIA` | perguntas por pessoa por dia (padrão 60) | não |
| `EMAILS_PERMITIDOS` | limita quem usa a IA. Ex.: `ana@gmail.com, @minhaacademia.com.br` | não |

Depois de salvar as variáveis, faça um **Redeploy**.

Os valores do Firebase não são senhas: eles foram feitos para ficar no navegador, e a proteção vem dos **domínios autorizados**. Já a `IA_CHAVE` é secreta e só existe no servidor.

## Testar

```bash
npm test                 # regras dos exercícios e a função da IA (Firebase e IA simulados, sem internet)
npx vercel dev           # roda o site e as funções em http://localhost:3000 (com as variáveis da Vercel)
```

Para testar no celular, use o endereço da Vercel (a câmera só funciona em **HTTPS**).

## Segurança e privacidade

- **Vídeo:** a imagem da câmera é processada só no aparelho.
- **Para a IA vai:** o nome do exercício, os números da série e as mensagens do chat.
- **Conversa:** fica só na aba aberta (`sessionStorage`) e é apagada ao sair da conta.
- **Chamadas à IA:** a função confere o token de login no Firebase em toda chamada, recusa e-mail não confirmado e aplica o limite diário. Esse limite fica na memória da função, então é um freio contra abuso, não uma conta exata. Para controle rígido, use `EMAILS_PERMITIDOS` ou os limites do painel da Groq.
- **Aviso no cadastro:** o Vandinho é uma IA e **não substitui** um profissional de educação física ou de saúde. O app orienta parar o exercício em caso de dor.
