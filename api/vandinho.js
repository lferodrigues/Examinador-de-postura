// Função da Vercel: Vandinho - o seu personal (IA).
//
//   POST /api/vandinho   Authorization: Bearer <token de login do Firebase>
//
//   Chat:   { "esporte": "muay-thai", "pergunta": "texto", "historico": [{ role, content }], "exercicio": { "nome": "Supino reto" },
//             "resumo": {...série medida pela câmera...}, "analisarSerie": true|false }
//           200 -> { "resposta": "texto", "restantes": 57 }
//
//           Opcionais: "aluno": "nome" (professor acompanhando), "limitacoes": "texto da anamnese" (lesões etc.)
//   Pesquisa (movimento livre): { "acao": "pesquisar", "esporte": "...", "exercicio": { "nome": "Hip thrust" } }
//           200 -> { "resumo": "...", "fontes": [{ "titulo", "url", "site" }], "internet": true }
//           A IA pesquisa na internet (ferramenta browser_search da GroqCloud, nos modelos gpt-oss) e resume a técnica.
//   Regra:  { "acao": "regra", "esporte": "musculacao", "exercicio": { "nome": "Supino reto" }, "limitacoes"?: "..." }
//           200 -> { "regra": {...} }   regra de correção pela câmera de qualquer exercício
//           (assets/js/postura-regras.js -> exercicioDaRegra). A IA monta uma vez por exercício; fica guardada
//           na memória da função e no aparelho do aluno.
//
// A câmera e a detecção do corpo rodam no celular (assets/js/postura.js). Aqui chegam SÓ os números e
// textos da série (ângulos, repetições, erros), nunca a imagem.
//
// Variáveis na Vercel (Settings > Environment Variables):
//   FIREBASE_API_KEY        opcional; padrão: a chave pública do projeto (assets/js/firebase.js)
//   IA_URL                  https://api.groq.com/openai/v1  (qualquer API de chat compatível com a OpenAI)
//   IA_CHAVE                chave da API (gsk_... na GroqCloud; nunca no código)
//   IA_MODELO               openai/gpt-oss-20b  (ou openai/gpt-oss-120b)
//   IA_RACIOCINIO           opcional, só nos gpt-oss: low (padrão), medium ou high
//   IA_LIMITE_DIA           opcional; perguntas por pessoa por dia (padrão 60)
//   EMAILS_PERMITIDOS       opcional; só estes podem usar a IA. Ex.: "ana@gmail.com, @minhaacademia.com.br"
import { MEDIDAS, MEDIDAS_DE_MOVIMENTO } from "../assets/js/postura-regras.js";
import { ESPORTES, ATUALIZADO_EM } from "../assets/js/esportes.js";
import { quemEsta, permitido } from "./_auth.js";
const MAX_HISTORICO = 10;
const MAX_TEXTO = 1000;
const TEMPO_IA = 25000;
const TEMPO_PESQUISA = 24000;  // a pesquisa na internet tem que caber nos 40 s de "aprendizado" da tela
const MAX_FONTES = 6;

const primeiro = (nome) => String(nome || "").trim().split(/\s+/)[0] || "";
const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const txt = (v, max) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/* =================== Quem está chamando =================== */

const esporteDe = (id) => (ESPORTES[id] ? id : "");

// Limite por dia (na memória da função: é um freio contra abuso, não uma conta exata)
const uso = new Map();
function contarUso(uid) {
    const limite = Math.max(1, Number(process.env.IA_LIMITE_DIA) || 60);
    const chave = uid + ":" + hoje();
    const n = uso.get(chave) || 0;
    if (n >= limite) return -1;
    if (uso.size > 5000) uso.clear();
    uso.set(chave, n + 1);
    return limite - n - 1;
}

/* =================== IA =================== */

const urlDoChat = (u) => (/\/chat\/completions\/?$/.test(u) ? u : u.replace(/\/+$/, "") + "/chat/completions");

// Modelos de raciocínio (gpt-oss, na GroqCloud) pensam antes de responder: pouco raciocínio (mais rápido),
// sem devolver o raciocínio e com espaço de resposta, para o pensamento não cortar o texto.
function corpoDoPedido(mensagens, { regra = false } = {}) {
    const modelo = process.env.IA_MODELO;
    const corpo = { model: modelo, messages: mensagens, temperature: regra ? 0.2 : 0.5, max_tokens: regra ? 900 : 600 };
    if (/gpt-oss/i.test(modelo)) {
        corpo.reasoning_effort = regra ? "medium" : process.env.IA_RACIOCINIO || "low";
        corpo.include_reasoning = false;
        corpo.max_tokens = regra ? 3000 : 1500;
    }
    return corpo;
}

// Texto da resposta (alguns provedores mandam em partes, e modelos de raciocínio mandam <think>)
function textoDa(d) {
    let c = d?.choices?.[0]?.message?.content;
    if (Array.isArray(c)) c = c.map((p) => p?.text || "").join("");
    return String(c || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

async function perguntarIA(mensagens, opcoes = {}) {
    const r = await fetch(urlDoChat(process.env.IA_URL), {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.IA_CHAVE, "Content-Type": "application/json" },
        body: JSON.stringify(corpoDoPedido(mensagens, opcoes)),
        signal: AbortSignal.timeout(opcoes.tempo || TEMPO_IA)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
        console.error("vandinho IA:", r.status, String(d?.error?.message || d?.message || "").slice(0, 200));
        const e = new Error(r.status === 401 || r.status === 403 ? "A chave da IA foi recusada (confira IA_CHAVE na Vercel)."
            : r.status === 404 ? "Modelo ou endereço da IA não encontrado (confira IA_URL e IA_MODELO na Vercel)."
            : r.status === 429 ? "O Vandinho está ocupado. Tente de novo em alguns segundos."
            : "O Vandinho não respondeu agora (" + r.status + ").");
        e.status = r.status === 429 ? 429 : 502;
        throw e;
    }
    const texto = textoDa(d);
    if (!texto) throw Object.assign(new Error("O Vandinho respondeu vazio. Tente de novo."), { status: 502 });
    return texto;
}

/* =================== Pesquisa na internet (movimento livre) =================== */

const PROMPT_PESQUISA = `Pesquise na internet como executar corretamente o movimento pedido e quais são os erros mais comuns. Prefira fontes confiáveis: federações, universidades, artigos científicos, conselhos de educação física e sites especializados no esporte.
Depois responda em português do Brasil, sem markdown, exatamente neste formato:
RESUMO: até 120 palavras com: posição inicial; articulações que mais se movem e a amplitude típica em graus; se a câmera vê melhor de lado ou de frente; os 3 erros mais comuns e como corrigir.
FONTES:
- título da página | endereço completo (https://...)
Liste de 3 a 6 fontes que você realmente consultou.`;

// Fontes: dos resultados da ferramenta (executed_tools) e da lista "FONTES:" do texto
export function fontesDa(d, texto = "") {
    const vistas = new Map();
    const add = (url, titulo) => {
        url = String(url || "").trim().replace(/[)\].,;]+$/, "");
        if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url) || vistas.has(url) || vistas.size >= MAX_FONTES) return;
        let site = "";
        try { site = new URL(url).hostname.replace(/^www\./, ""); } catch { return; }
        vistas.set(url, { titulo: txt(String(titulo || ""), 140) || site, url, site });
    };
    const msg = d?.choices?.[0]?.message || {};
    for (const t of Array.isArray(msg.executed_tools) ? msg.executed_tools : []) {
        const res = t?.search_results?.results || t?.search_results || t?.results || [];
        if (Array.isArray(res)) for (const r of res) add(r?.url || r?.link, r?.title);
    }
    const bloco = String(texto).split(/FONTES:/i)[1] || "";
    for (const linha of bloco.split("\n")) {
        const m = linha.match(/(https?:\/\/[^\s|<>"]+)/);
        if (m) add(m[1], linha.replace(m[1], "").replace(/^[\s\-•*\d.]+/, "").replace(/[|:\s]+$/, "").trim());
    }
    for (const m of String(texto).matchAll(/https?:\/\/[^\s|<>"]+/g)) add(m[0], "");
    return [...vistas.values()];
}

export function resumoDa(texto) {
    let t = String(texto || "").split(/FONTES:/i)[0].replace(/^[\s\S]*?RESUMO:\s*/i, "");
    t = t.replace(/【[^】]*】/g, "").replace(/\[\d+\]/g, "").replace(/\*\*|__|^#+\s*/gm, "").replace(/\s+/g, " ").trim();
    return t.slice(0, 1200);
}

async function pesquisarMovimento(exercicio, esporte, uid, res) {
    const nome = txt(exercicio?.nome, 120);
    if (nome.length < 2) return res.status(400).json({ erro: "Digite o nome do exercício." });
    if (contarUso(uid) < 0) return res.status(429).json({ erro: "Você usou todas as perguntas de hoje. Amanhã tem mais!" });
    const e = ESPORTES[esporte];
    const mensagens = [
        { role: "system", content: PROMPT_PESQUISA },
        { role: "user", content: (e ? "Esporte: " + e.nome + ". " : "") + "Movimento: " + nome }
    ];
    // Com internet: ferramenta browser_search (GroqCloud, modelos gpt-oss). Sem ela: o conhecimento do próprio modelo.
    if (/gpt-oss/i.test(process.env.IA_MODELO || "")) {
        try {
            const corpo = { ...corpoDoPedido(mensagens), tools: [{ type: "browser_search" }], tool_choice: "required", reasoning_effort: "low", max_tokens: 2500 };
            const r = await fetch(urlDoChat(process.env.IA_URL), {
                method: "POST",
                headers: { Authorization: "Bearer " + process.env.IA_CHAVE, "Content-Type": "application/json" },
                body: JSON.stringify(corpo),
                signal: AbortSignal.timeout(TEMPO_PESQUISA)
            });
            const d = await r.json().catch(() => ({}));
            if (r.ok) {
                const texto = textoDa(d);
                const resumo = resumoDa(texto);
                if (resumo) return res.status(200).json({ resumo, fontes: fontesDa(d, texto), internet: true });
            } else {
                console.error("vandinho pesquisa:", r.status, String(d?.error?.message || "").slice(0, 200));
            }
        } catch (err) {
            if (err.name !== "TimeoutError") console.error("vandinho pesquisa:", err);
            else return res.status(504).json({ erro: "A pesquisa na internet passou do tempo." });
        }
    }
    const texto = await perguntarIA([
        { role: "system", content: PROMPT_PESQUISA.replace("Pesquise na internet", "Sem acesso à internet agora, use o que você sabe sobre").replace(/\nFONTES:[\s\S]*$/, "") },
        mensagens[1]
    ], { tempo: 10000 });
    return res.status(200).json({ resumo: resumoDa(texto), fontes: [], internet: false });
}

/* =================== Chat =================== */

function instrucoes(nome, esporte, exercicio, resumo, aluno = "", limitacoes = "", aprendizado = "") {
    const e = ESPORTES[esporte];
    return [
        "Seu nome é Vandinho, \"o seu personal\": um treinador virtual, próximo, animado e direto, sem exagerar nas gírias. Você conhece musculação, treino funcional, corrida, beach tennis, muay thai, jiu-jitsu, capoeira e natação." +
            (aluno ? ` Você está conversando com o professor ${nome || ""}, que acompanha o aluno ${aluno}; a análise é do aluno.` : nome ? ` Você está conversando com ${nome}.` : ""),
        "Você tira dúvidas sobre técnica, execução, respiração, aquecimento, postura e regras do esporte, e comenta os movimentos que o app mede pela câmera do celular (ao vivo ou em um vídeo gravado de até 30 s): ângulos das articulações, repetições, erros detectados. Você recebe só números e textos, nunca a imagem.",
        e ? `Esporte escolhido: ${e.nome}. Base de conhecimento (revisada em ${ATUALIZADO_EM}; use-a como referência principal e não invente regras ou números fora dela):\n${e.conhecimento}` : "",
        "Regras:",
        "- Responda em português do Brasil, no máximo 120 palavras. Sem markdown (nada de **, # ou tabelas): texto corrido ou itens curtos começando com •.",
        "- Use só os dados recebidos; não invente medidas nem repetições. Se a qualidade da medição estiver abaixo de 70% ou houver menos de 3 repetições, avise que a leitura pode estar imprecisa e diga como posicionar a câmera.",
        "- Ao comentar uma série: comece pelo que foi bem, depois foque no erro mais frequente (o que é, por que importa e 1 ou 2 dicas práticas).",
        "- Se os dados tiverem \"evolucao\" (comparação com o teste anterior do mesmo movimento), comece pela evolução: diga com os números o que melhorou e o que piorou desde a data do último teste e elogie o erro corrigido; depois siga com a dica principal. Não invente testes que não estão nos dados.",
        "- No modo livre, o app não conhece as regras do exercício: comente constância da amplitude, ritmo e cansaço no fim da série, e dê as dicas de técnica mais importantes daquele exercício pelo nome.",
        "- Você é uma IA: não monte nem mude programas de treino com cargas e volumes como se fosse o profissional responsável; para isso, recomende um profissional de educação física.",
        "- Não faça diagnóstico nem prescrição médica ou de suplementos/remédios. Dor, tontura, falta de ar ou lesão: oriente parar o exercício e procurar um profissional de saúde.",
        "- Se perguntarem sobre regras de competição, responda com o que está na base e diga a data da revisão; se não estiver na base, diga que é melhor conferir no site da federação.",
        "- Assuntos fora de esporte, exercício e hábitos saudáveis: diga em uma frase que você só ajuda com o treino.",
        limitacoes ? "Anamnese do aluno (limitações; leve em conta em TODA resposta): " + limitacoes : "",
        limitacoes ? "- Com lesão ou limitação: adapte a orientação ao caso (amplitude menor, sem carga ou impacto na região, variação mais segura, ritmo controlado) e diga em uma frase o que foi adaptado. Se o movimento for arriscado para essa lesão, diga isso e sugira uma alternativa. Se o PAR-Q tiver resposta sim, lembre da liberação médica. Dor durante o movimento: parar. Não faça diagnóstico." : "",
        exercicio ? "Movimento em foco: " + exercicio : "",
        aprendizado ? "O que você pesquisou na internet sobre este movimento (use como referência da técnica): " + aprendizado : "",
        resumo ? "Dados da última série medida pelo app (JSON):\n" + resumo : ""
    ].filter(Boolean).join("\n");
}

function limparResumo(r) {
    if (!r || typeof r !== "object" || Array.isArray(r)) return "";
    let t = JSON.stringify(r);
    if (t.length > 3500) t = JSON.stringify({ ...r, porRepeticao: undefined });
    return t.slice(0, 3500);
}

function limparHistorico(h) {
    if (!Array.isArray(h)) return [];
    return h.slice(-MAX_HISTORICO)
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_TEXTO) }));
}

/* =================== Regra de correção de um exercício =================== */

const SO_FRENTE = ["joelhos_para_dentro", "desnivel_ombros", "diferenca_lados"];
export const chaveExercicio = (nome) => String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

const PROMPT_REGRA = `Você é especialista em biomecânica e em visão computacional. Um app vê o aluno pela câmera do celular (MediaPipe Pose: ombro, cotovelo, punho, quadril, joelho, tornozelo e pé de cada lado), mede ângulos, conta as repetições e corrige a execução. Gere a regra de correção do exercício pedido.
Responda SÓ com um JSON (nada antes ou depois), neste formato:
{"tipo":"reps","vista":"lateral","dica":"...","curta":"...","movimento":{"medida":"...","inicio":0,"fim":0},"checagens":[{"medida":"...","min":0,"max":0,"fase":"movimento","texto":"..."}]}
Medidas, em graus:
- angulo_cotovelo: ombro-cotovelo-punho (180 = braço esticado, 90 = dobrado em L)
- angulo_ombro: quadril-ombro-cotovelo (0 = braço junto ao corpo, 90 = braço na horizontal, 180 = acima da cabeça)
- angulo_quadril: ombro-quadril-joelho (180 = corpo reto, 90 = sentado)
- angulo_joelho: quadril-joelho-tornozelo (180 = perna esticada)
- corpo_reto: ombro-quadril-tornozelo (180 = corpo em linha reta)
- tronco_vertical: inclinação do tronco (0 = em pé, 90 = deitado)
- braco_vertical, antebraco_vertical, canela_vertical: inclinação do segmento em relação à vertical (0 = vertical)
Só na vista "frontal": joelhos_para_dentro (distância entre joelhos ÷ distância entre tornozelos; abaixo de 0.8 = joelhos para dentro), desnivel_ombros (graus), diferenca_lados (graus de diferença entre os lados esquerdo e direito na medida do movimento).
Regras:
- "vista": a posição da câmera em que o movimento principal aparece melhor ("lateral" para quase todos; "frontal" para movimentos para os lados, como elevação lateral e abdução).
- "tipo": "reps" para exercícios com repetições; "tempo" só para isométricos (prancha, isometria, cadeirinha), e aí sem "movimento".
- "movimento.medida": o ângulo que mais muda no exercício. "inicio" = valor na posição inicial; "fim" = valor no ponto de maior amplitude de uma execução correta. A diferença precisa ser de pelo menos 30°.
- "checagens": de 1 a 4, os erros mais importantes para a técnica e a segurança, usando só medidas que a câmera vê nessa vista. Use "min" e/ou "max" com folga de uns 10° (a medição tem erro). "fase": "movimento" (só durante a repetição) ou "sempre".
- Textos em português do Brasil, curtos (até 60 caracteres), no imperativo, como um personal falaria ao vivo. "curta" = o que falar quando o aluno não completa a amplitude. "dica" = onde e como apoiar o celular (até 150 caracteres).
- Em máquinas e polias, pense no movimento das articulações do aluno.
- Golpes, chutes e movimentos de esporte (socos, chutes, raquetadas, braçadas, passadas) também são "reps": cada golpe é uma repetição; use a articulação que mais se move no golpe (ex.: angulo_cotovelo no soco, angulo_joelho ou angulo_quadril no chute, angulo_ombro na raquetada) e checagens de postura/guarda/base que a câmera consegue medir.
- Se o texto pedido não for um exercício nem um movimento esportivo, responda {"erro":"nao_e_exercicio"}.`;

// Confere tudo o que a IA mandou; devolve só o que o app sabe usar (ou null)
export function validarRegra(j) {
    if (!j || typeof j !== "object" || j.erro) return null;
    const tipo = j.tipo === "tempo" ? "tempo" : "reps";
    const vista = j.vista === "frontal" ? "frontal" : "lateral";
    let movimento = null;
    if (tipo === "reps") {
        const m = j.movimento || {};
        const inicio = num(m.inicio, 0, 180), fim = num(m.fim, 0, 180);
        if (!MEDIDAS_DE_MOVIMENTO.includes(m.medida) || inicio == null || fim == null || Math.abs(fim - inicio) < 25) return null;
        movimento = { medida: m.medida, inicio, fim };
    }
    const checagens = (Array.isArray(j.checagens) ? j.checagens : []).map((c) => {
        if (!c || !MEDIDAS.includes(c.medida) || (SO_FRENTE.includes(c.medida) && vista !== "frontal")) return null;
        if (c.medida === "diferenca_lados" && !movimento) return null;
        const hi = c.medida === "joelhos_para_dentro" ? 3 : 180;
        const min = num(c.min, 0, hi), max = num(c.max, 0, hi);
        const texto = txt(c.texto, 80);
        if ((min == null && max == null) || !texto) return null;
        const out = { medida: c.medida, fase: c.fase === "movimento" ? "movimento" : "sempre", texto };
        if (min != null) out.min = min;
        if (max != null) out.max = max;
        return out;
    }).filter(Boolean).slice(0, 4);
    if (tipo === "tempo" && !checagens.length) return null;
    return {
        tipo, vista, movimento, checagens,
        dica: txt(j.dica, 200) || (vista === "frontal" ? "Celular de frente para você, a uns 2 a 3 metros, com o corpo inteiro aparecendo." : "Celular de lado para você, a uns 2 a 3 metros, com o corpo inteiro aparecendo."),
        curta: txt(j.curta, 80) || "Faça o movimento completo"
    };
}

function jsonDoTexto(t) {
    const i = t.indexOf("{"), f = t.lastIndexOf("}");
    if (i < 0 || f <= i) return null;
    try { return JSON.parse(t.slice(i, f + 1)); } catch { return null; }
}

const regras = new Map(); // exercício -> regra (memória da função)

async function regraDoExercicio(exercicio, esporte, uid, res, limitacoes = "", aprendizado = "") {
    const inicio = Date.now();
    const nome = txt(exercicio?.nome, 120);
    const chave = (esporte ? esporte + ":" : "") + chaveExercicio(nome) + (limitacoes ? ":" + resumoHash(limitacoes) : "") + (aprendizado ? ":web" + resumoHash(aprendizado) : "");
    if (!chave) return res.status(400).json({ erro: "Digite o nome do exercício." });
    if (regras.has(chave)) return res.status(200).json({ regra: regras.get(chave), nome });
    if (contarUso(uid) < 0) return res.status(429).json({ erro: "Você usou todas as perguntas de hoje. Amanhã tem mais!" });
    const e = ESPORTES[esporte];
    const pedido = [
        { role: "system", content: PROMPT_REGRA + (e ? "\n\nContexto do esporte (" + e.nome + "):\n" + e.conhecimento : "") },
        { role: "user", content: (e ? "Esporte: " + e.nome + ". " : "") + "Movimento: " + nome +
            (aprendizado ? "\nO que foi pesquisado na internet sobre este movimento (use para escolher a medida principal, a amplitude e os erros): " + aprendizado : "") +
            (limitacoes ? "\nLimitações do aluno (anamnese): " + limitacoes + "\nAdapte a regra a essas limitações: se a lesão envolve a articulação do movimento, use um \"fim\" com amplitude menor (mais confortável e seguro) e acrescente checagens que protejam a região (ex.: joelho não passar da linha, tronco mais estável, braço sem passar da horizontal). Escreva na \"dica\" o que foi adaptado." : "") }
    ];
    // Até 2 tentativas: se a 1ª resposta não for um JSON válido, pede de novo
    // Movimento aprendido na internet: tudo tem que caber no tempo da tela (sem 2ª tentativa se não der)
    const limite = aprendizado ? 15000 : 2 * TEMPO_IA;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
        const resta = limite - (Date.now() - inicio);
        if (tentativa > 0 && resta < 6000) break;
        const j = jsonDoTexto(await perguntarIA(pedido, { regra: true, tempo: Math.min(TEMPO_IA, resta) }));
        if (j?.erro === "nao_e_exercicio") return res.status(422).json({ erro: "Isso não parece um exercício. Confira o nome e tente de novo." });
        const regra = validarRegra(j);
        if (regra) {
            if (regras.size > 500) regras.clear();
            regras.set(chave, regra);
            return res.status(200).json({ regra, nome });
        }
    }
    return res.status(422).json({ erro: "Não consegui montar a correção deste exercício agora." });
}

// Hash curto (FNV-1a) para separar no cache as regras adaptadas a limitações diferentes
function resumoHash(t) {
    let h = 0x811c9dc5;
    for (const c of String(t)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
}

/* =================== Entrada =================== */

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
    if (!process.env.IA_URL || !process.env.IA_CHAVE || !process.env.IA_MODELO) {
        return res.status(503).json({ erro: "O Vandinho ainda não foi configurado (faltam IA_URL, IA_CHAVE e IA_MODELO na Vercel)." });
    }
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ erro: "Faça o login de novo." });
    let corpo;
    try { corpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; }
    catch { return res.status(400).json({ erro: "Pedido inválido." }); }

    const querRegra = corpo.acao === "regra";
    const pergunta = String(corpo.pergunta || "").trim().slice(0, 500);
    const analisar = corpo.analisarSerie === true;
    const resumo = limparResumo(corpo.resumo);
    if (!querRegra && corpo.acao !== "pesquisar" && !pergunta && !(analisar && resumo)) return res.status(400).json({ erro: "Escreva a sua pergunta." });

    try {
        const quem = await quemEsta(token);
        if (!quem) return res.status(401).json({ erro: "Sua sessão expirou. Faça o login de novo." });
        if (!quem.verificado) return res.status(403).json({ erro: "Confirme o seu e-mail pelo link que enviamos para usar o Vandinho." });
        if (!permitido(quem.email)) return res.status(403).json({ erro: "Este e-mail não tem acesso ao Vandinho." });
        const esporte = esporteDe(corpo.esporte);
        const limitacoes = txt(corpo.limitacoes, 1200);
        const aluno = txt(corpo.aluno, 60);
        const aprendizado = txt(corpo.aprendizado, 1500);
        if (corpo.acao === "pesquisar") return await pesquisarMovimento(corpo.exercicio, esporte, quem.uid, res);
        if (querRegra) return await regraDoExercicio(corpo.exercicio, esporte, quem.uid, res, limitacoes, aprendizado);

        const restantes = contarUso(quem.uid);
        if (restantes < 0) return res.status(429).json({ erro: "Você usou todas as perguntas de hoje. Amanhã tem mais!" });
        const exercicio = txt(corpo.exercicio?.nome, 120);
        const mensagens = [
            { role: "system", content: instrucoes(primeiro(quem.nome), esporte, exercicio, resumo, aluno, limitacoes, aprendizado) },
            ...limparHistorico(corpo.historico),
            { role: "user", content: pergunta || "Terminei esta série. Como eu fui e o que devo corrigir na próxima?" }
        ];
        const resposta = (await perguntarIA(mensagens)).replace(/\*\*|__|^#+\s*/gm, "");
        return res.status(200).json({ resposta, restantes });
    } catch (e) {
        if (e.status) return res.status(e.status).json({ erro: e.message });
        if (e.name === "TimeoutError") return res.status(504).json({ erro: "O Vandinho demorou demais. Tente de novo." });
        console.error("vandinho:", e);
        return res.status(500).json({ erro: "Não foi possível falar com o Vandinho agora." });
    }
}
