# Examinador de postura · Vandinho, o seu personal

App web que usa a **câmera do celular** para corrigir a execução dos exercícios **em tempo real**, com o **Vandinho**, um personal virtual com inteligência artificial.

- O aluno escolhe um exercício da lista **ou digita qualquer outro** (supino, leg press, remada…), apoia o celular e faz a série.
- O app desenha o esqueleto sobre o vídeo (verde = certo, vermelho = onde está o erro), **conta as repetições** e **corrige na hora**, na tela e **por voz**.
- No fim da série, o Vandinho comenta o resultado e responde às dúvidas no chat.
- **O vídeo nunca sai do celular.** Para a IA vão só os números da série (ângulos, repetições e erros).
- Login com **e-mail e senha**, **Google** e **Apple**, com cadastro, confirmação de e-mail e recuperação de senha (Firebase Authentication).
- **Perfil no banco** (Firestore): nome, e-mail, WhatsApp, data de nascimento e **foto de perfil em WebP**. Quem entra pelo Google ou pela Apple completa o perfil no primeiro acesso (a foto da conta já vem preenchida, quando o provedor libera). Dá para editar em **Meu perfil**.

## Como funciona

| Parte | Onde roda | Arquivo |
|---|---|---|
| Login, cadastro, recuperação de senha e confirmação de e-mail | Navegador + Firebase Authentication | `assets/js/app.js`, `assets/js/firebase.js` |
| Detecção do corpo (33 pontos, ~30 vezes por segundo) | No celular, com **MediaPipe Pose** | `assets/js/postura.js` |
| Ângulos, contagem de repetições, amplitude e erros | No celular | `assets/js/postura-regras.js` |
| Chat do Vandinho | Navegador → função da Vercel → IA | `assets/js/vandinho.js` → `api/vandinho.js` |
| Perfil do usuário | Navegador → Firestore (`usuarios/{uid}`) | `assets/js/perfil.js`, `assets/js/perfil-util.js`, `firestore.rules` |
| Foto em WebP | No navegador; no Safari (iPhone/Mac), que não gera WebP, a função converte | `assets/js/perfil.js` → `api/foto.js` |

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
assets/js/firebase.js      configuração do Firebase, Authentication (e-mail, Google, Apple), Analytics e mensagens de erro em português
assets/js/perfil.js        perfil no Firestore e foto de perfil em WebP 256 × 256
assets/js/perfil-util.js   validação do WhatsApp e da data de nascimento (sem Firebase: dá para testar no Node)
assets/js/postura.js       câmera, MediaPipe, contagem regressiva, voz e resultado da série
assets/js/postura-regras.js regras dos exercícios (sem câmera: dá para testar no Node)
assets/js/vandinho.js      chat (botão flutuante) e busca da regra de um exercício
api/vandinho.js            POST /api/vandinho  chat e regra de exercício (confere o login)
api/foto.js                POST /api/foto      converte a foto para WebP (usa o pacote sharp; só para o Safari)
firestore.rules            regras do banco: cada pessoa só lê e grava o próprio perfil
testes/                    testes automáticos (node --test)
```

Sem etapa de build: é HTML, CSS e JavaScript puro (a Vercel só instala o `sharp` para `api/foto.js`). As bibliotecas vêm de CDN (Firebase 13.4.0, MediaPipe tasks-vision 0.10.14, Font Awesome).

## Configuração

### 1. Firebase (login)

O app usa o projeto **vandinho-personal-trainner-ia**. A configuração dele já está em `assets/js/firebase.js`. Ela é pública: o Firebase foi feito para ela ficar no navegador, e a proteção vem dos domínios autorizados. No [console do Firebase](https://console.firebase.google.com/project/vandinho-personal-trainner-ia):

1. **Authentication → Sign-in method**, ative:
   - **E-mail/senha**.
   - **Google**: só ativar e escolher o e-mail de suporte.
   - **Apple**: exige conta paga no [Apple Developer](https://developer.apple.com). Lá, crie um **Services ID** com "Sign in with Apple", cadastre o domínio `vandinho-personal-trainner-ia.firebaseapp.com` e a URL de retorno `https://vandinho-personal-trainner-ia.firebaseapp.com/__/auth/handler`, e crie uma **chave** para Sign in with Apple. Depois cole no Firebase o Services ID, o Team ID, o Key ID e a chave privada.
2. **Authentication → Configurações → Domínios autorizados**: adicione o domínio da Vercel (ex.: `examinador-de-postura.vercel.app`) e o seu domínio próprio, se tiver.
3. Opcional: em **Authentication → Modelos**, mude o idioma dos e-mails (confirmação e nova senha) para português e personalize o remetente.

Quem se cadastra com e-mail e senha precisa **confirmar o e-mail** pelo link antes de usar o app. Quem entra com Google ou Apple já entra direto.

Para usar outro projeto Firebase, troque `FIREBASE_CONFIG` em `assets/js/firebase.js` e a variável `FIREBASE_API_KEY` na Vercel.

### 2. Banco de dados (Firestore)

1. No console, **Firestore Database → Criar banco de dados**, no modo **produção**, local **southamerica-east1 (São Paulo)**.
2. Em **Regras**, apague o que estiver lá, cole o conteúdo de [`firestore.rules`](firestore.rules) e clique em **Publicar**.

Cada pessoa vira um documento `usuarios/{uid}`:

| Campo | Exemplo | Regra no banco |
|---|---|---|
| `nome` | `"Ana Souza"` | 2 a 60 caracteres |
| `email` | `"ana@gmail.com"` | tem que ser o e-mail da própria conta |
| `whatsapp` | `"+5532999998888"` | +55, DDD e 8 ou 9 dígitos |
| `nascimento` | `"1998-05-20"` | AAAA-MM-DD, de 1900 em diante |
| `foto` | `"data:image/webp;base64,UklGR..."` ou `null` | só WebP, até ~150 KB |
| `provedor` | `"password"`, `"google.com"` ou `"apple.com"` | |
| `criadoEm`, `atualizadoEm` | data e hora do servidor | `criadoEm` não muda depois |

- **A foto fica dentro do próprio documento**, já reduzida para 256 × 256 em WebP (de 15 a 40 KB). Assim não precisa do Firebase Storage, que hoje exige o plano pago.
- **Só o dono lê e grava o próprio perfil.** Para ver todos os cadastros, use o console do Firebase (Firestore Database → `usuarios`).

### 3. IA (GroqCloud)

Crie uma chave em [console.groq.com](https://console.groq.com) → API Keys. Qualquer API de chat **compatível com a da OpenAI** funciona; basta trocar `IA_URL` e `IA_MODELO`.

> Na GroqCloud, os modelos Llama hoje são só para clientes Enterprise. Com uma chave comum, use `openai/gpt-oss-20b` (mais rápido) ou `openai/gpt-oss-120b`.

### 4. Vercel

Importe este repositório em [vercel.com/new](https://vercel.com/new) (Framework: **Other**, sem build) e cadastre em **Settings → Environment Variables**:

| Variável | Valor | Obrigatória |
|---|---|---|
| `IA_URL` | `https://api.groq.com/openai/v1` | sim |
| `IA_CHAVE` | sua chave da Groq (`gsk_…`) | sim |
| `IA_MODELO` | `openai/gpt-oss-20b` | sim |
| `IA_RACIOCINIO` | `low` (padrão), `medium` ou `high` (só nos gpt-oss) | não |
| `IA_LIMITE_DIA` | perguntas por pessoa por dia (padrão 60) | não |
| `EMAILS_PERMITIDOS` | limita quem usa a IA. Ex.: `ana@gmail.com, @minhaacademia.com.br` | não |
| `FIREBASE_API_KEY` | só se mudar de projeto Firebase (padrão: a chave do projeto do Vandinho) | não |

Depois de salvar as variáveis, faça um **Redeploy**.

A `IA_CHAVE` é secreta: fica só na Vercel, nunca no código.

## Testar

```bash
npm test                 # regras dos exercícios, perfil e as funções (Firebase, IA e sharp simulados, sem internet)
npx vercel dev           # roda o site e as funções em http://localhost:3000 (com as variáveis da Vercel)
```

Para testar no celular, use o endereço da Vercel (a câmera só funciona em **HTTPS**).

## Segurança e privacidade

- **Vídeo:** a imagem da câmera é processada só no aparelho.
- **Firebase Analytics:** está ligado e conta visitas e uso. Pela LGPD, mencione isso na política de privacidade do app.
- **Dados pessoais** (WhatsApp, data de nascimento, foto): ficam no Firestore e só o dono acessa pelo app. Pela LGPD, a política de privacidade deve dizer para que servem, por quanto tempo ficam guardados e como a pessoa pede para apagar. Para menores de 18 anos, a lei pede o consentimento de um responsável.
- **Para a IA vai:** o nome do exercício, os números da série e as mensagens do chat.
- **Conversa:** fica só na aba aberta (`sessionStorage`) e é apagada ao sair da conta.
- **Chamadas à IA:** a função confere o token de login no Firebase em toda chamada, recusa e-mail não confirmado e aplica o limite diário. Esse limite fica na memória da função, então é um freio contra abuso, não uma conta exata. Para controle rígido, use `EMAILS_PERMITIDOS` ou os limites do painel da Groq.
- **Aviso no cadastro:** o Vandinho é uma IA e **não substitui** um profissional de educação física ou de saúde. O app orienta parar o exercício em caso de dor.
