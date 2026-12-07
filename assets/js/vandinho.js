// Vandinho - o seu personal (chat de IA). Botão flutuante com o avatar; abre a conversa por cima da tela.
// As respostas vêm de /api/vandinho (IA da GroqCloud). A conversa fica só nesta aba (sessionStorage).
//
//   iniciarVandinho({ nome })                     monta o botão e o chat (uma vez)
//   definirContexto({ esporte, exercicio, resumo }) esporte e movimento escolhidos / última análise da câmera
//   abrirVandinho(pergunta?)  fecharVandinho()  mostrarBotao(true|false)  limparVandinho()
//   perguntarVandinho(texto, { analisarSerie })   manda a pergunta e devolve a resposta (texto)
//   buscarRegra({ nome }, esporte)                regra de correção pela câmera de qualquer movimento
import { usuarioAtual } from "./firebase.js?v=4";
import { ESPORTES } from "./esportes.js?v=1";

const API = "/api/vandinho";
export const FOTO = "./assets/img/vandinho.svg";
const MAX_HISTORICO = 10;

let iniciado = false;
let nomeUsuario = "";
let historico = [];       // [{ role: "user" | "assistant", content }]
let contexto = { exercicio: null, resumo: null, esporte: null, aluno: "", limitacoes: "", aprendizado: "" };
let enviando = false;
let el = {};

const $ = (id) => document.getElementById(id);
const primeiro = (n) => String(n || "").trim().split(/\s+/)[0] || "";
const hashCurto = (t) => { let h = 0x811c9dc5; for (const c of String(t)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const chaveHistorico = () => "vd-conversa-" + (usuarioAtual()?.uid || "anon");
function carregarHistorico() {
    try { historico = JSON.parse(sessionStorage.getItem(chaveHistorico()) || "[]").slice(-30); } catch { historico = []; }
}
function salvarHistorico() {
    try { sessionStorage.setItem(chaveHistorico(), JSON.stringify(historico.slice(-30))); } catch { /* sem armazenamento */ }
}

async function chamarApi(corpo, signal) {
    const user = usuarioAtual();
    if (!user) throw new Error("Faça o login de novo.");
    const r = await fetch(API, {
        method: "POST",
        headers: { Authorization: "Bearer " + (await user.getIdToken()), "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
        signal
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || "O Vandinho não respondeu agora. Tente de novo.");
    return d;
}

// Movimento livre: a IA pesquisa o movimento na internet. -> { resumo, fontes: [{ titulo, url, site }], internet }
export async function pesquisarMovimento(nome, esporte, signal) {
    return chamarApi({ acao: "pesquisar", esporte, exercicio: { nome } }, signal);
}

/* =================== Montagem =================== */

export function iniciarVandinho({ nome }) {
    nomeUsuario = nome || "";
    if (iniciado) { carregarHistorico(); desenharLista(); return; }
    iniciado = true;
    const caixa = document.createElement("div");
    caixa.innerHTML = `
        <button type="button" class="vd-fab" id="vd-fab" aria-label="Falar com o Vandinho" aria-expanded="false">
            <img src="${FOTO}" alt="" width="44" height="44"><span class="vd-fab-txt">Vandinho</span>
        </button>
        <div class="vd-fundo" id="vd-fundo" hidden></div>
        <section class="vd-painel" id="vd-painel" role="dialog" aria-modal="true" aria-labelledby="vd-titulo" hidden>
            <header class="vd-topo">
                <img src="${FOTO}" alt="" width="46" height="46">
                <div><strong id="vd-titulo">Vandinho</strong><small><span class="vd-online"></span> o seu personal · online</small></div>
                <button type="button" class="vd-fechar" id="vd-fechar" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
            </header>
            <div class="vd-contexto" id="vd-contexto" hidden>
                <i class="fa-solid fa-dumbbell"></i><span id="vd-contexto-txt"></span>
                <button type="button" id="vd-contexto-limpar" aria-label="Tirar o exercício da conversa"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <ul class="vd-lista" id="vd-lista" aria-live="polite"></ul>
            <div class="vd-sugestoes" id="vd-sugestoes"></div>
            <form class="vd-form" id="vd-form">
                <input type="text" id="vd-texto" maxlength="500" autocomplete="off" placeholder="Pergunte para o Vandinho..." aria-label="Sua pergunta">
                <button type="submit" id="vd-enviar" aria-label="Enviar"><i class="fa-solid fa-paper-plane"></i></button>
            </form>
            <p class="vd-aviso"><i class="fa-solid fa-shield-halved"></i> O Vandinho é uma IA e pode errar. Ele não substitui um profissional de educação física ou de saúde. Sentiu dor? Pare o exercício.</p>
        </section>`;
    document.body.append(...caixa.children);
    el = { fab: $("vd-fab"), fundo: $("vd-fundo"), painel: $("vd-painel"), lista: $("vd-lista"), texto: $("vd-texto"), enviar: $("vd-enviar") };
    el.fab.addEventListener("click", () => abrirVandinho());
    el.fundo.addEventListener("click", fecharVandinho);
    $("vd-fechar").addEventListener("click", fecharVandinho);
    $("vd-form").addEventListener("submit", (e) => { e.preventDefault(); perguntarVandinho(el.texto.value).catch(() => {}); });
    $("vd-sugestoes").addEventListener("click", (e) => { const b = e.target.closest("button[data-p]"); if (b) perguntarVandinho(b.dataset.p).catch(() => {}); });
    $("vd-contexto-limpar").addEventListener("click", () => definirContexto({ exercicio: null, resumo: null }));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.painel.hidden) fecharVandinho(); });
    carregarHistorico();
    desenharLista();
    desenharSugestoes();
}

function desenharLista() {
    el.lista.replaceChildren();
    const nome = primeiro(nomeUsuario);
    balao("assistant", `Fala${nome ? ", " + nome : ""}! Eu sou o Vandinho, o seu personal. Escolha o esporte e o movimento, e eu corrijo a sua técnica pela câmera, ao vivo ou num vídeo de até 30 segundos. Também pode me perguntar qualquer coisa sobre o seu esporte aqui.`, { semAudio: true });
    historico.filter((m) => !(m.role === "user" && m.content.startsWith("["))).forEach((m) => balao(m.role, m.content));
}

function desenharSugestoes() {
    const ex = contexto.exercicio?.nome;
    const esp = ESPORTES[contexto.esporte]?.nome;
    const lista = ex
        ? ["Como faço " + ex + " certo?", "Quais os erros mais comuns neste movimento?", "Onde ponho o celular para filmar?"]
        : esp ? ["Como aquecer para " + esp.toLowerCase() + "?", "Quais as regras atuais do " + esp.toLowerCase() + "?", "Um educativo para melhorar a técnica"]
        : ["Como aquecer antes do treino?", "Como respirar durante a série?", "Qual esporte combina comigo?"];
    $("vd-sugestoes").replaceChildren(...lista.map((t) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.p = t;
        b.textContent = t;
        return b;
    }));
}

/* =================== Abrir e fechar =================== */

export function abrirVandinho(pergunta) {
    if (!iniciado) return;
    el.painel.hidden = false;
    el.fundo.hidden = false;
    el.fab.setAttribute("aria-expanded", "true");
    document.body.classList.add("vd-aberto");
    el.lista.scrollTop = el.lista.scrollHeight;
    if (pergunta) perguntarVandinho(pergunta).catch(() => {});
    else if (matchMedia("(min-width: 700px)").matches) el.texto.focus();
}

export function fecharVandinho() {
    if (!iniciado) return;
    el.painel.hidden = true;
    el.fundo.hidden = true;
    el.fab.setAttribute("aria-expanded", "false");
    document.body.classList.remove("vd-aberto");
}

export function mostrarBotao(ver) {
    if (iniciado) el.fab.hidden = !ver;
}

// Saiu da conta: apaga a conversa
export function limparVandinho() {
    try { sessionStorage.removeItem(chaveHistorico()); } catch { /* sem armazenamento */ }
    historico = [];
    contexto = { exercicio: null, resumo: null, esporte: null, aluno: "", limitacoes: "", aprendizado: "" };
    if (iniciado) { fecharVandinho(); desenharLista(); definirContexto({}); }
}

export function definirContexto(c) {
    if ("esporte" in c) contexto.esporte = ESPORTES[c.esporte] ? c.esporte : null;
    if ("exercicio" in c) contexto.exercicio = c.exercicio?.nome ? { nome: String(c.exercicio.nome).slice(0, 120) } : null;
    if ("resumo" in c) contexto.resumo = c.resumo || null;
    // Aluno em foco (professor acompanhando) e limitações da anamnese: a IA adapta as respostas
    if ("aluno" in c) contexto.aluno = String(c.aluno || "").slice(0, 60);
    if ("limitacoes" in c) contexto.limitacoes = String(c.limitacoes || "").slice(0, 1200);
    // Movimento livre: o que o Vandinho aprendeu na internet sobre ele
    if ("aprendizado" in c) contexto.aprendizado = String(c.aprendizado || "").slice(0, 1500);
    if (!iniciado) return;
    const ex = contexto.exercicio;
    $("vd-contexto").hidden = !ex;
    $("vd-contexto-txt").textContent = ex ? "Falando sobre: " + [ESPORTES[contexto.esporte]?.nome, ex.nome].filter(Boolean).join(" · ") : "";
    desenharSugestoes();
}

/* =================== Conversa =================== */

function balao(papel, texto, { semAudio = false } = {}) {
    const li = document.createElement("li");
    li.className = "vd-balao " + (papel === "user" ? "eu" : "ia");
    const p = document.createElement("p");
    p.textContent = texto;
    li.append(p);
    if (papel === "assistant" && !semAudio && "speechSynthesis" in window) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "vd-ouvir";
        b.setAttribute("aria-label", "Ouvir a resposta");
        b.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
        b.addEventListener("click", () => falarTexto(texto));
        li.append(b);
    }
    el.lista.append(li);
    el.lista.scrollTop = el.lista.scrollHeight;
    return li;
}

export function falarTexto(texto) {
    if (!("speechSynthesis" in window) || !texto) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto.replace(/•/g, ""));
    u.lang = "pt-BR";
    u.rate = 1.05;
    const v = speechSynthesis.getVoices().find((x) => /^pt(-|_)BR/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
}

// Manda a pergunta (ou "analise a série", sem texto) e devolve a resposta. Lança erro com a mensagem para o usuário.
export async function perguntarVandinho(texto, { analisarSerie = false } = {}) {
    texto = String(texto || "").trim().slice(0, 500);
    if (!iniciado || enviando || (!texto && !(analisarSerie && contexto.resumo))) return null;
    enviando = true;
    el.enviar.disabled = true;
    el.texto.value = "";
    if (texto) balao("user", texto);
    const pensando = balao("assistant", analisarSerie ? "Analisando a sua série..." : "Digitando...", { semAudio: true });
    pensando.classList.add("pensando");
    try {
        const d = await chamarApi({
            pergunta: texto, analisarSerie, esporte: contexto.esporte, exercicio: contexto.exercicio, resumo: contexto.resumo,
            aluno: contexto.aluno || undefined, limitacoes: contexto.limitacoes || undefined, aprendizado: contexto.aprendizado || undefined,
            historico: historico.slice(-MAX_HISTORICO)
        });
        pensando.remove();
        historico.push({ role: "user", content: texto || "[Terminei uma série de " + (contexto.resumo?.exercicio || "exercício") + " com a câmera. Analise.]" });
        historico.push({ role: "assistant", content: d.resposta });
        salvarHistorico();
        balao("assistant", d.resposta);
        return d.resposta;
    } catch (e) {
        pensando.remove();
        balao("assistant", e.message || "Não consegui falar com o Vandinho.", { semAudio: true }).classList.add("falha");
        throw e;
    } finally {
        enviando = false;
        el.enviar.disabled = false;
    }
}

// Regra de correção pela câmera de qualquer exercício (montada pela IA no servidor; guardada no aparelho)
// limitacoes: texto da anamnese; com lesão, a IA monta uma regra adaptada (guardada à parte)
// aprendizado: resumo do que foi pesquisado na internet (movimento livre). signal: para cortar no tempo limite.
export async function buscarRegra(exercicio, esporte = contexto.esporte, limitacoes = "", { aprendizado = "", signal } = {}) {
    const chave = "vd-regra-v2-" + (esporte || "") + "-" + semAcento(exercicio.nome).replace(/[^a-z0-9]+/g, "-") + (limitacoes ? "-" + hashCurto(limitacoes) : "") + (aprendizado ? "-web" + hashCurto(aprendizado) : "");
    try { const g = JSON.parse(localStorage.getItem(chave) || "null"); if (g?.movimento || g?.checagens) return g; } catch { /* sem armazenamento */ }
    const d = await chamarApi({ acao: "regra", esporte, exercicio: { nome: exercicio.nome }, limitacoes: limitacoes || undefined, aprendizado: aprendizado || undefined }, signal);
    if (!d.regra) throw new Error("Não consegui preparar a correção deste exercício.");
    try { localStorage.setItem(chave, JSON.stringify(d.regra)); } catch { /* sem armazenamento */ }
    return d.regra;
}
