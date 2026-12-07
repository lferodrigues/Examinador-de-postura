// Movimento livre: pop-up que pergunta o exercício, a IA pesquisa na internet, aprende e monta a correção.
// Tudo em no máximo 40 segundos, com a porcentagem de aprendizado e as referências pesquisadas na tela.
//   1. Pesquisa (até ~26 s): a IA busca o movimento na internet e devolve um resumo da técnica + as fontes.
//   2. Correção (o que sobrar dos 40 s): a IA monta a regra de correção pela câmera a partir do resumo.
// A porcentagem é uma estimativa pelo tempo de cada etapa (a IA não informa o progresso): sobe até 60%
// na pesquisa, até 95% na correção e chega a 100% quando termina. O que foi aprendido fica guardado no aparelho.
import { pesquisarMovimento, buscarRegra } from "./vandinho.js?v=6";

export const LIMITE_MS = 40000;
const PESQUISA_MS = 26000;
const MIN_REGRA_MS = 5000;
const GUARDADO = "vd-aprendido-v1-";

const $ = (id) => document.getElementById(id);
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const chaveGuardada = (esporte, nome) => GUARDADO + esporte + "-" + semAcento(nome).replace(/[^a-z0-9]+/g, "-");

// Porcentagem estimada: fase "pesquisa" vai de 0 a 60, fase "regra" de 62 a 95
export function progressoEstimado(fase, ms) {
    if (fase === "pronto") return 100;
    if (fase === "pesquisa") return Math.min(58, Math.round(60 * (1 - Math.exp(-ms / 9000))));
    return Math.min(95, Math.round(62 + 33 * (1 - Math.exp(-ms / 5000))));
}

function lerGuardado(esporte, nome) {
    try { return JSON.parse(localStorage.getItem(chaveGuardada(esporte, nome)) || "null"); } catch { return null; }
}

function guardar(esporte, nome, dados) {
    try { localStorage.setItem(chaveGuardada(esporte, nome), JSON.stringify({ ...dados, quando: Date.now() })); } catch { /* sem armazenamento */ }
}

let estado = null; // { resolver, controle, timer, fase, inicioFase, inicio, resultado }

// Abre o pop-up. -> Promise<null (cancelou) | { nome, regra|null, resumo, fontes, internet, guardado }>
export function abrirMovimentoLivre({ esporte, nomeEsporte, limitacoes = "" }) {
    fechar(null);
    return new Promise((resolver) => {
        estado = { resolver, esporte, limitacoes };
        $("aprender-esporte").textContent = nomeEsporte;
        $("aprender-nome").value = "";
        mensagem("");
        mostrarPasso("pergunta");
        $("aprender").hidden = false;
        document.body.classList.add("com-popup");
        setTimeout(() => $("aprender-nome").focus(), 50);
    });
}

function mostrarPasso(passo) {
    $("aprender-pergunta").hidden = passo !== "pergunta";
    $("aprender-progresso").hidden = passo !== "progresso";
}

function mensagem(t) {
    const m = $("aprender").querySelector(".msg");
    m.textContent = t;
    m.className = "msg erro";
    m.hidden = !t;
}

function fechar(resultado) {
    if (!estado) return;
    clearInterval(estado.timer);
    estado.controle?.abort();
    $("aprender").hidden = true;
    document.body.classList.remove("com-popup");
    const r = estado.resolver;
    estado = null;
    r(resultado);
}

function porcentagem(p) {
    $("aprender-pct").textContent = p + "%";
    $("aprender-barra").style.width = p + "%";
    $("aprender-anel").style.setProperty("--p", p);
    $("aprender-progresso").setAttribute("aria-valuenow", String(p));
}

function fase(nome, texto) {
    estado.fase = nome;
    estado.inicioFase = performance.now();
    $("aprender-fase").textContent = texto;
}

function desenharFontes(fontes, internet) {
    const lista = $("aprender-fontes");
    $("aprender-fontes-vazio").hidden = fontes.length > 0;
    $("aprender-fontes-vazio").textContent = internet === "erro"
        ? "A pesquisa na internet não respondeu a tempo."
        : internet === false
        ? "Não consegui pesquisar na internet agora: aprendi com o que eu já sei sobre o movimento."
        : internet === true ? "A pesquisa não trouxe a lista de fontes desta vez." : "Procurando fontes confiáveis...";
    lista.replaceChildren();
    fontes.forEach((f, i) => setTimeout(() => {
        if (!estado) return;
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = f.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.textContent = f.titulo || f.site;
        const s = document.createElement("small");
        s.textContent = f.site;
        li.append(a, s);
        lista.append(li);
    }, i * 220));
}

async function aprender(nome) {
    const e = estado;
    e.nome = nome;
    e.inicio = performance.now();
    e.controle = new AbortController();
    $("aprender-mov").textContent = nome;
    $("aprender-verbo").textContent = "Aprendendo";
    $("aprender-resumo").hidden = true;
    $("aprender-pronto").hidden = true;
    $("aprender-cancelar").hidden = false;
    $("aprender-progresso").classList.remove("concluido", "incompleto");
    desenharFontes([], null);
    mostrarPasso("progresso");
    porcentagem(0);
    fase("pesquisa", "Pesquisando " + nome + " na internet...");
    e.timer = setInterval(() => {
        if (estado !== e) return;
        const agora = performance.now();
        const resta = Math.max(0, Math.ceil((LIMITE_MS - (agora - e.inicio)) / 1000));
        $("aprender-tempo").textContent = e.fase === "pronto" ? "" : `Tempo máximo: ${resta} s`;
        if (e.fase !== "pronto") porcentagem(progressoEstimado(e.fase, agora - e.inicioFase));
    }, 200);
    const resta = () => LIMITE_MS - (performance.now() - e.inicio);
    const comLimite = (ms) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); e.controle.signal.addEventListener("abort", () => c.abort()); return { signal: c.signal, limpar: () => clearTimeout(t) }; };

    // 1. Pesquisa na internet
    let pesquisa = { resumo: "", fontes: [], internet: false };
    const p = comLimite(PESQUISA_MS);
    try {
        pesquisa = await pesquisarMovimento(nome, e.esporte, p.signal);
    } catch (err) {
        if (estado !== e) return;
        pesquisa = { resumo: "", fontes: [], internet: false, erro: err.name === "AbortError" ? "A pesquisa passou do tempo." : err.message };
    } finally { p.limpar(); }
    if (estado !== e) return;
    desenharFontes(pesquisa.fontes || [], pesquisa.erro ? "erro" : pesquisa.internet === true);
    if (pesquisa.resumo) {
        $("aprender-resumo").textContent = pesquisa.resumo;
        $("aprender-resumo").hidden = false;
    }

    // 2. Correção pela câmera, a partir do que aprendeu (no tempo que sobrou)
    fase("regra", (pesquisa.fontes?.length ? `Li ${pesquisa.fontes.length} referência${pesquisa.fontes.length > 1 ? "s" : ""}. ` : "") + "Montando a correção do movimento...");
    let regra = null, aviso = "";
    if (resta() >= MIN_REGRA_MS) {
        const r = comLimite(resta() - 1500); // folga para terminar antes dos 40 s
        try {
            regra = await buscarRegra({ nome }, e.esporte, e.limitacoes, { aprendizado: pesquisa.resumo, signal: r.signal });
        } catch (err) {
            if (estado !== e) return;
            aviso = err.name === "AbortError" ? "O tempo de 40 s acabou antes de eu montar a correção." : err.message || "Não consegui montar a correção.";
        } finally { r.limpar(); }
    } else aviso = "O tempo de 40 s acabou antes de eu montar a correção.";
    if (estado !== e) return;

    // Pronto (sem a correção, a porcentagem fica onde parou e o anel fica amarelo)
    clearInterval(e.timer);
    const parou = progressoEstimado(e.fase, performance.now() - e.inicioFase);
    e.fase = "pronto";
    porcentagem(regra ? 100 : parou);
    $("aprender-verbo").textContent = regra ? "Aprendi:" : "Não deu tempo de aprender:";
    $("aprender-progresso").classList.add(regra ? "concluido" : "incompleto");
    const seg = Math.round((performance.now() - e.inicio) / 1000);
    $("aprender-tempo").textContent = regra ? `Aprendido em ${seg} s` : `Tempo usado: ${seg} s`;
    $("aprender-fase").textContent = regra
        ? "Aprendi! Agora é só fazer o movimento que eu corrijo."
        : aviso + " Vou acompanhar no modo livre: conto as repetições e confiro amplitude e ritmo.";
    e.resultado = { nome, regra, resumo: pesquisa.resumo || "", fontes: pesquisa.fontes || [], internet: pesquisa.internet === true };
    if (regra) guardar(e.esporte, nome, { resumo: e.resultado.resumo, fontes: e.resultado.fontes, internet: e.resultado.internet });
    $("aprender-cancelar").hidden = true;
    $("aprender-pronto").hidden = false;
    $("aprender-pronto").innerHTML = regra ? '<i class="fa-solid fa-play"></i> Analisar o movimento' : '<i class="fa-solid fa-play"></i> Seguir no modo livre';
    $("aprender-pronto").focus();
}

// Já aprendido antes (neste aparelho): mostra na hora e só monta a correção (fica em cache)
async function usarGuardado(nome, g) {
    const e = estado;
    e.inicio = performance.now();
    e.controle = new AbortController();
    $("aprender-mov").textContent = nome;
    $("aprender-verbo").textContent = "Aprendendo";
    mostrarPasso("progresso");
    desenharFontes(g.fontes || [], g.internet);
    $("aprender-resumo").textContent = g.resumo || "";
    $("aprender-resumo").hidden = !g.resumo;
    $("aprender-pronto").hidden = true;
    $("aprender-cancelar").hidden = false;
    $("aprender-progresso").classList.remove("concluido", "incompleto");
    fase("regra", "Já aprendi este movimento antes. Preparando a correção...");
    porcentagem(90);
    let regra = null;
    try { regra = await buscarRegra({ nome }, e.esporte, e.limitacoes, { aprendizado: g.resumo, signal: e.controle.signal }); }
    catch { if (estado !== e) return; }
    if (estado !== e) return;
    if (!regra) return aprender(nome); // não deu: aprende de novo
    e.fase = "pronto";
    porcentagem(100);
    $("aprender-verbo").textContent = "Aprendi:";
    $("aprender-progresso").classList.add("concluido");
    $("aprender-tempo").textContent = "Aprendido em " + new Date(g.quando).toLocaleDateString("pt-BR");
    $("aprender-fase").textContent = "Aprendi! Agora é só fazer o movimento que eu corrijo.";
    e.resultado = { nome, regra, resumo: g.resumo || "", fontes: g.fontes || [], internet: !!g.internet, guardado: true };
    $("aprender-cancelar").hidden = true;
    $("aprender-pronto").hidden = false;
}

export function configurarMovimentoLivre() {
    $("form-aprender").addEventListener("submit", (ev) => {
        ev.preventDefault();
        if (!estado) return;
        const nome = $("aprender-nome").value.trim().replace(/\s+/g, " ");
        if (nome.length < 3) return mensagem("Digite o nome do exercício (ex.: hip thrust).");
        const g = lerGuardado(estado.esporte, nome);
        if (g?.resumo) usarGuardado(nome, g);
        else aprender(nome);
    });
    document.querySelectorAll("[data-aprender-fechar]").forEach((b) => b.addEventListener("click", () => fechar(null)));
    $("aprender-cancelar").addEventListener("click", () => fechar(null));
    $("aprender-pronto").addEventListener("click", () => fechar(estado?.resultado || null));
    $("aprender").addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !$("aprender-pergunta").hidden) fechar(null); });
}
