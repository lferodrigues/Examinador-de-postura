// Vandinho: correção da técnica pela câmera, em cada esporte.
// - Ao vivo: câmera do celular; correções na hora (tela e voz); grava até 30 s do treino.
// - Vídeo gravado: até 30 s (gravar agora ou escolher da galeria); o app analisa o vídeo.
// Nos dois modos: o vídeo é regravado em 480p COM as correções desenhadas (esqueleto + mensagens), o Vandinho
// comenta por texto e voz, sai um PDF com prints dos momentos importantes, e vídeo + PDF ficam salvos por 30 dias.
// Cada análise fica no histórico (usuarios/{uid}/historico): no teste seguinte do mesmo movimento, o app mostra a
// evolução na tela, o Vandinho comenta e o PDF traz a comparação com o teste anterior e o gráfico dos últimos testes.
// O MediaPipe Pose roda no próprio aparelho; para a IA vão só os números do movimento.
import { criarSessao, EXERCICIOS, LIGACOES, P, regraDoExercicio, exercicioDaRegra } from "./postura-regras.js?v=2";
import { ESPORTES } from "./esportes.js?v=1";
import { definirContexto, perguntarVandinho, abrirVandinho, mostrarBotao, falarTexto, buscarRegra } from "./vandinho.js?v=6";
import { abrirMovimentoLivre, configurarMovimentoLivre } from "./aprender.js?v=1";
import { gerarRelatorio } from "./relatorio.js?v=4";
import { usuarioAtual } from "./firebase.js?v=4";
import { salvarVideo, listarVideos, apagarVideoDoBanco, salvarHistorico, carregarHistorico, anexarPdfAoHistorico } from "./perfil.js?v=5";
import { chaveDoMovimento, registroDoResumo, compararComAnterior, comparacaoParaIA, textoUltimoTeste } from "./historico.js?v=1";

// Versão fixa do MediaPipe (atualize aqui e teste antes)
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODELO = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const CONTAGEM = 5;            // segundos para se posicionar (ao vivo)
const MAX_SEG = 30;            // vídeo gravado: no máximo 30 s; ao vivo: grava os primeiros 30 s
const ALTURA_VIDEO = 480;      // vídeo salvo em 480p
const BITRATE = 900_000;       // ~3,4 MB em 30 s (cabe no limite de envio de 4,4 MB)
const MAX_PRINTS = 6;
const DIAS = 30;
// O detector "segura" a tela enquanto trabalha: roda no máximo ~30 vezes por segundo e nunca ocupa mais que
// ~70% do tempo (intervalo = tempo típico × FOLGA). As 3 primeiras detecções (preparo da GPU) não entram na conta.
const INTERVALO_MIN = 1000 / 30;
const FOLGA = 1.4;
const AQUECIMENTO = 3;

const $ = (id) => document.getElementById(id);

let ctx = null;          // { aviso, nome(), aluno() -> { cpf, nome, limitacoes, resumo, lesao }, professor() }
let esporte = "musculacao";
let modo = "aovivo";     // "aovivo" | "gravado"
let movimento = null;    // { nome, regra?, regraFixa? } do esporte, ou { nome, digitado, aprendido: { resumo, fontes } } (movimento livre)
let exDef = null;        // exercício em uso (objeto de postura-regras), pronto para criarSessao
let preparando = false;
let historicoMov = null;  // { cpf, chave, lista } últimos testes do movimento escolhido (mais antigo primeiro)
let sessao = null;
let stream = null;
let landmarker = null;
let carregando = null;
let rodando = false;
let raf = 0;
let tempoVideo = -1;
let proxima = 0, mediaMs = 0, tempos = [], detecoes = 0, avisouLento = false;
let camera = "user";
let voz = true;
let wakeLock = null;
let contagemTimer = 0;
let fala = { texto: "", quando: 0 };
let ultimo = { pontos: null, r: null };   // última detecção (para desenhar em todos os quadros)
let inicioMs = 0;                          // início da análise (para o tempo dos prints)
let resultado = null;                      // { resumo, prints, videoBlob, pdfBlob, analise, ... } da última análise

const lerLocal = (k, p = null) => { try { return localStorage.getItem(k) ?? p; } catch { return p; } };
const gravarLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

/* =================== Montagem =================== */

export function configurarPostura(c) {
    ctx = c;
    voz = lerLocal("vd-voz", "1") === "1";
    modo = lerLocal("vd-modo") === "gravado" ? "gravado" : "aovivo";
    $("po-iniciar").addEventListener("click", () => (rodando || contagemTimer ? parar(true) : iniciarAoVivo()));
    $("po-camera").addEventListener("click", trocarCamera);
    $("po-voz").addEventListener("click", () => { voz = !voz; gravarLocal("vd-voz", voz ? "1" : "0"); if (!voz) speechSynthesis?.cancel(); desenharVoz(); });
    $("po-conversar").addEventListener("click", () => abrirVandinho());
    $("po-voltar").addEventListener("click", () => ctx.voltar());
    configurarMovimentoLivre();
    $("po-escolhido-sair").addEventListener("click", () => escolherMovimento(ESPORTES[esporte].movimentos[0]));
    document.querySelectorAll(".po-modo").forEach((b) => b.addEventListener("click", () => trocarModo(b.dataset.modo)));
    ["po-arquivo-camera", "po-arquivo-galeria"].forEach((id) => $(id).addEventListener("change", (e) => {
        const arq = e.target.files[0];
        e.target.value = "";
        if (arq) analisarArquivo(arq);
    }));
    $("po-ver-video").addEventListener("click", () => resultado?.videoUrl && abrirPlayer(resultado.videoUrl, resultado.titulo));
    $("po-ouvir").addEventListener("click", () => resultado?.analise && falarTexto(resultado.analise));
    $("player-fechar").addEventListener("click", fecharPlayer);
    $("player").addEventListener("click", (e) => { if (e.target.id === "player") fecharPlayer(); });
    $("meus-videos").addEventListener("click", cliqueMeusVideos);
    document.addEventListener("visibilitychange", () => { if (document.hidden && (rodando || contagemTimer)) parar(false); });
    desenharVoz();
    desenharModo();
    if (!navigator.mediaDevices?.getUserMedia) $("po-iniciar").disabled = true;
}

// Abre a tela de um esporte
export function abrirEsporte(id) {
    if (!ESPORTES[id]) return;
    if (rodando || contagemTimer) parar(false);
    esporte = id;
    const e = ESPORTES[id];
    $("po-esporte-nome").textContent = e.nome;
    $("po-esporte-ico").className = "fa-solid " + e.icone;
    $("po-aviso-esporte").hidden = !e.aviso;
    $("po-aviso-esporte").textContent = e.aviso || "";
    $("po-resultado").hidden = true;
    $("po-evolucao").hidden = true;
    estado("", "");
    definirContexto({ esporte: id });
    historicoMov = null;
    const a = ctx.aluno?.();
    $("po-adaptado").textContent = a?.resumo ? (ctx.professor?.() ? a.nome + ": " : "") + "correção adaptada para " + a.resumo + "." : "";
    $("po-adaptado").hidden = !a?.resumo;
    const ultimoMov = lerLocal("vd-mov-" + id);
    escolherMovimento(e.movimentos.find((m) => m.nome === ultimoMov) || e.movimentos[0]);
    // Começa a baixar o MediaPipe já ao abrir a tela (fica pronto mais rápido)
    carregarMediaPipe().catch(() => { /* mostra o erro ao iniciar */ });
}

// Saiu da tela: desliga a câmera sem analisar
export function pararPostura() {
    if (rodando || contagemTimer || stream) parar(false);
}

function desenharMovimentos() {
    const lista = $("po-exercicios");
    const livre = document.createElement("button");
    livre.type = "button";
    livre.className = "po-ex po-ex-livre";
    livre.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Movimento livre';
    livre.setAttribute("aria-pressed", String(!!movimento?.digitado));
    livre.addEventListener("click", escolherMovimentoLivre);
    lista.replaceChildren(...ESPORTES[esporte].movimentos.map((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "po-ex";
        b.textContent = m.nome;
        b.setAttribute("aria-pressed", String(movimento?.nome === m.nome && !movimento?.digitado));
        b.addEventListener("click", () => escolherMovimento(m));
        return b;
    }), livre);
}

// Movimento livre: pop-up pergunta o exercício, a IA pesquisa na internet e aprende (até 40 s)
async function escolherMovimentoLivre() {
    if (rodando || contagemTimer) return ctx.aviso("Termine antes de trocar de movimento.");
    const a = ctx.aluno?.();
    const limitacoes = a?.lesao ? a.limitacoes : "";
    const r = await abrirMovimentoLivre({ esporte, nomeEsporte: ESPORTES[esporte].nome, limitacoes });
    if (!r) return;
    movimento = { nome: r.nome, digitado: true, aprendido: { resumo: r.resumo, fontes: r.fontes, internet: r.internet } };
    preparando = false;
    exDef = r.regra ? exercicioDaRegra(r.nome, r.regra) : { ...EXERCICIOS.livre, nome: r.nome, chave: "livre" };
    exDef.adaptado = !!limitacoes && !!r.regra;
    definirContexto({ exercicio: { nome: r.nome }, resumo: null, aprendizado: r.resumo });
    desenharMovimentos();
    desenharEscolhido();
    mostrarUltimoTeste();
    estado("", "");
    pronto();
}

// Escolhe o movimento e prepara a regra: própria, fixa do esporte, montada pela IA ou modo livre
async function escolherMovimento(m, digitado = false) {
    if (rodando || contagemTimer) return ctx.aviso("Termine antes de trocar de movimento.");
    movimento = { ...m, digitado };
    exDef = null;
    preparando = false;
    if (!digitado) gravarLocal("vd-mov-" + esporte, m.nome);
    definirContexto({ exercicio: { nome: m.nome }, resumo: null, aprendizado: "" });
    const id = m.regra || (m.regraFixa ? null : esporte === "musculacao" || esporte === "funcional" ? regraDoExercicio(m.nome) : "livre");
    // Aluno com lesão: a IA monta a correção adaptada à anamnese (se falhar, usa a regra padrão)
    const limitacoes = ctx.aluno?.()?.lesao ? ctx.aluno().limitacoes : "";
    const padrao = m.regraFixa ? exercicioDaRegra(m.nome, m.regraFixa) : id && id !== "livre" ? { ...EXERCICIOS[id], nome: m.nome, chave: id } : null;
    if (!limitacoes) exDef = padrao;
    desenharMovimentos();
    desenharEscolhido();
    mostrarUltimoTeste();
    if (exDef) return pronto();
    // Sem regra própria: o Vandinho monta a correção deste movimento (uma vez; fica guardada)
    const atual = movimento;
    preparando = true;
    travarBotoes(true);
    desenharEscolhido();
    estado("O Vandinho está preparando a correção de " + m.nome + "...", "info");
    if (limitacoes) estado("O Vandinho está adaptando a correção de " + m.nome + " à anamnese...", "info");
    try {
        const regra = await buscarRegra({ nome: m.nome }, esporte, limitacoes);
        if (movimento !== atual) return;
        exDef = exercicioDaRegra(m.nome, regra);
        exDef.adaptado = !!limitacoes;
        estado("", "");
    } catch (e) {
        if (movimento !== atual) return;
        exDef = padrao || { ...EXERCICIOS.livre, nome: m.nome, chave: "livre" };
        estado((e.message || "Não consegui preparar a correção deste movimento.") + (padrao ? " Vou usar a correção padrão: respeite os limites da lesão." : " Vou acompanhar no modo livre (repetições, amplitude e ritmo)."), "alerta");
    } finally {
        if (movimento === atual) { preparando = false; travarBotoes(false); desenharEscolhido(); pronto(); }
    }
}

function pronto() {
    $("po-dica").textContent = exDef?.dica || ESPORTES[esporte].camera;
}

function travarBotoes(sim) {
    $("po-iniciar").disabled = sim || !navigator.mediaDevices?.getUserMedia;
    document.querySelectorAll("#po-botoes-gravado label").forEach((l) => l.classList.toggle("desativado", sim));
}

function desenharEscolhido() {
    const digitado = !!movimento?.digitado;
    $("po-escolhido").hidden = !digitado;
    if (!digitado) return;
    $("po-escolhido-nome").textContent = movimento.nome;
    const ap = movimento.aprendido;
    const n = ap?.fontes?.length || 0;
    $("po-escolhido-modo").textContent = preparando ? "Preparando a correção deste movimento..."
        : exDef?.tipo === "livre" ? "Modo livre: o Vandinho acha a articulação que mais se move, conta as repetições e confere amplitude e ritmo."
        : ap ? (ap.internet ? `Aprendido na internet${n ? ` (${n} referência${n > 1 ? "s" : ""})` : ""}: correção específica deste movimento.` : "Correção específica deste movimento, com o que o Vandinho já sabia.")
        : "Correção específica deste movimento.";
    $("po-escolhido-fontes").replaceChildren(...(ap?.fontes || []).map((f) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = f.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.textContent = f.titulo || f.site;
        li.append(a);
        return li;
    }));
    $("po-escolhido-fontes").hidden = !n;
}

function trocarModo(m) {
    if (rodando || contagemTimer) return ctx.aviso("Termine antes de trocar.");
    modo = m === "gravado" ? "gravado" : "aovivo";
    gravarLocal("vd-modo", modo);
    desenharModo();
}

function desenharModo() {
    document.querySelectorAll(".po-modo").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.modo === modo)));
    $("po-botoes-aovivo").hidden = modo !== "aovivo";
    $("po-botoes-gravado").hidden = modo !== "gravado";
}

function desenharVoz() {
    $("po-voz").innerHTML = voz ? '<i class="fa-solid fa-volume-high"></i> Voz ligada' : '<i class="fa-solid fa-volume-xmark"></i> Voz desligada';
    $("po-voz").setAttribute("aria-pressed", String(voz));
}

/* =================== MediaPipe =================== */

function carregarMediaPipe() {
    if (landmarker) return Promise.resolve(landmarker);
    if (carregando) return carregando;
    carregando = (async () => {
        const { FilesetResolver, PoseLandmarker } = await import(MP + "/vision_bundle.mjs");
        const arquivos = await FilesetResolver.forVisionTasks(MP + "/wasm");
        const opcoes = (delegate) => ({
            baseOptions: { modelAssetPath: MODELO, delegate },
            runningMode: "VIDEO", numPoses: 1,
            minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
        });
        try { landmarker = await PoseLandmarker.createFromOptions(arquivos, opcoes("GPU")); aquecer(landmarker); }
        catch {
            landmarker = await PoseLandmarker.createFromOptions(arquivos, opcoes("CPU")); // aparelho sem GPU liberada
            aquecer(landmarker);
        }
        return landmarker;
    })();
    carregando.catch(() => { carregando = null; });
    return carregando;
}

// Roda o detector uma vez numa imagem vazia: o preparo lento acontece antes da série
function aquecer(lm) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    c.getContext("2d").fillRect(0, 0, 256, 256);
    lm.detectForVideo(c, performance.now());
}

/* =================== Câmera =================== */

async function ligarCamera() {
    desligarCamera();
    stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: camera, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } }
    });
    const v = $("po-video");
    v.removeAttribute("src");
    v.srcObject = stream;
    v.loop = false;
    await v.play();
    $("po-palco").classList.toggle("espelho", camera === "user");
    $("po-palco").hidden = false;
}

function desligarCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const v = $("po-video");
    if (v) { v.pause(); v.srcObject = null; }
}

async function trocarCamera() {
    camera = camera === "user" ? "environment" : "user";
    if (!stream) return ctx.aviso(camera === "user" ? "Vai usar a câmera da frente." : "Vai usar a câmera de trás.");
    try { await ligarCamera(); } catch (e) { erroCamera(e); }
}

function erroCamera(e) {
    const nome = e?.name || "";
    const texto = nome === "NotAllowedError" ? "A câmera foi bloqueada. Libere a câmera para este site nas configurações do navegador e tente de novo."
        : nome === "NotFoundError" ? "Não achei nenhuma câmera neste aparelho."
        : nome === "NotReadableError" ? "A câmera está sendo usada por outro app. Feche o outro app e tente de novo."
        : "Não consegui abrir a câmera: " + (e?.message || nome || "erro desconhecido");
    estado(texto, "alerta");
}

async function manterTelaAcesa(ligar) {
    try {
        if (ligar && "wakeLock" in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request("screen");
        if (!ligar && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch { wakeLock = null; }
}

/* =================== Vídeo com as correções (480p) =================== */
// Compõe cada quadro (vídeo + esqueleto + mensagem) num canvas 480p e grava com o MediaRecorder.

const comp = { canvas: null, g: null, rec: null, partes: [], tipo: "", inicio: 0, espelho: false, timer: 0 };

function formatoGravacao() {
    const op = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    return op.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
}

function prepararCompositor(vw, vh, espelho) {
    const h = ALTURA_VIDEO;
    let w = Math.round((h * vw) / vh / 2) * 2;
    if (w > 854) w = 854;
    if (!comp.canvas) comp.canvas = document.createElement("canvas");
    comp.canvas.width = w;
    comp.canvas.height = h;
    comp.g = comp.canvas.getContext("2d");
    comp.espelho = espelho;
}

function iniciarGravacao() {
    comp.partes = [];
    comp.tipo = formatoGravacao();
    if (!comp.tipo || !comp.canvas.captureStream) return false;
    try {
        comp.rec = new MediaRecorder(comp.canvas.captureStream(30), { mimeType: comp.tipo, videoBitsPerSecond: BITRATE });
    } catch { comp.rec = null; return false; }
    comp.rec.ondataavailable = (e) => { if (e.data?.size) comp.partes.push(e.data); };
    comp.rec.start(1000);
    comp.inicio = performance.now();
    $("po-gravando").hidden = false;
    clearInterval(comp.timer);
    comp.timer = setInterval(() => {
        const s = Math.floor((performance.now() - comp.inicio) / 1000);
        $("po-gravando-seg").textContent = Math.min(s, MAX_SEG);
        if (s >= MAX_SEG && modo === "aovivo") pararGravacao(); // ao vivo: guarda só os primeiros 30 s
    }, 250);
    return true;
}

function pararGravacao() {
    clearInterval(comp.timer);
    $("po-gravando").hidden = true;
    const rec = comp.rec;
    comp.rec = null;
    if (!rec || rec.state === "inactive") return Promise.resolve(comp.partes.length ? new Blob(comp.partes, { type: comp.tipo.split(";")[0] }) : null);
    return new Promise((ok) => {
        rec.onstop = () => ok(comp.partes.length ? new Blob(comp.partes, { type: comp.tipo.split(";")[0] }) : null);
        rec.stop();
    });
}

// Desenha o quadro atual no compositor
function compor(v) {
    const { canvas, g } = comp;
    if (!g) return;
    const w = canvas.width, h = canvas.height;
    g.save();
    if (comp.espelho) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0, w, h);
    if (ultimo.pontos) esqueleto(g, ultimo.pontos, ultimo.r || {}, w, h);
    g.restore();
    // Textos (sem espelhar)
    const r = ultimo.r || {};
    const ex = exDef;
    g.font = "bold 18px system-ui, sans-serif";
    g.fillStyle = "rgba(0,0,0,.6)";
    g.fillRect(10, 10, 150, 54);
    g.fillStyle = "#fff";
    g.font = "bold 30px system-ui, sans-serif";
    g.fillText(ex?.tipo === "tempo" ? Math.floor(r.tempo?.total || 0) + " s" : String(r.reps ?? 0), 20, 46);
    g.font = "13px system-ui, sans-serif";
    g.fillText(ex?.tipo === "tempo" ? "no tempo" : "repetições", 80, 44);
    if (r.mensagem) {
        g.font = "bold 18px system-ui, sans-serif";
        const linhas = quebrarCanvas(g, r.mensagem, w - 60).slice(0, 2);
        const bh = 18 + linhas.length * 24;
        g.fillStyle = r.status !== "ok" && r.status !== "pronto" ? "rgba(120, 90, 0, .85)" : r.erros?.length ? "rgba(127, 29, 29, .88)" : "rgba(0, 0, 0, .7)";
        g.fillRect(16, h - bh - 16, w - 32, bh);
        g.fillStyle = r.erros?.length ? "#ef4444" : r.status === "ok" ? "#22c55e" : "#facc15";
        g.fillRect(16, h - bh - 16, 6, bh);
        g.fillStyle = "#fff";
        linhas.forEach((l, i) => g.fillText(l, 32, h - bh - 16 + 30 + i * 24));
    }
    g.font = "bold 12px system-ui, sans-serif";
    g.fillStyle = "rgba(255,255,255,.75)";
    g.fillText("Vandinho · o seu personal", w - 176, 26);
}

function quebrarCanvas(g, texto, largura) {
    const linhas = [];
    let linha = "";
    for (const p of String(texto).split(/\s+/)) {
        const t = linha ? linha + " " + p : p;
        if (g.measureText(t).width > largura && linha) { linhas.push(linha); linha = p; } else linha = t;
    }
    if (linha) linhas.push(linha);
    return linhas;
}

// Print (para o PDF): o quadro do compositor reduzido a 480 de largura, em JPEG
function capturarPrint(legenda) {
    if (!comp.canvas || !resultado || resultado.prints.length >= MAX_PRINTS) return;
    const seg = Math.max(0, (performance.now() - inicioMs) / 1000);
    const w = 480, h = Math.round((480 * comp.canvas.height) / comp.canvas.width);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").drawImage(comp.canvas, 0, 0, w, h);
    resultado.prints.push({ img: c.toDataURL("image/jpeg", 0.78), legenda: `${seg.toFixed(1).replace(".", ",")} s — ${legenda}`, largura: w, altura: h });
}

/* =================== Ao vivo =================== */

async function iniciarAoVivo() {
    if (preparando || !exDef) return estado("Espere o Vandinho terminar de preparar a correção.", "alerta");
    $("po-iniciar").disabled = true;
    estado("Abrindo a câmera...", "info");
    try { await ligarCamera(); }
    catch (e) { $("po-iniciar").disabled = false; return erroCamera(e); }
    try {
        estado("Carregando o detector de movimento (só na primeira vez demora um pouco)...", "info");
        await carregarMediaPipe();
    } catch (e) {
        console.warn("MediaPipe:", e);
        desligarCamera();
        $("po-iniciar").disabled = false;
        return estado("Não consegui carregar o detector. Confira a internet e tente de novo.", "alerta");
    }
    const v = $("po-video");
    prepararCompositor(v.videoWidth || 640, v.videoHeight || 480, camera === "user");
    comecarAnalise();
    $("po-iniciar").disabled = false;
    $("po-iniciar").innerHTML = '<i class="fa-solid fa-stop"></i> Terminar';
    // Contagem para se posicionar (a câmera já mostra o esqueleto); a gravação começa junto com a análise
    let falta = CONTAGEM;
    falar("Posicione-se. Começando em " + CONTAGEM + " segundos.", true);
    contador(falta);
    contagemTimer = setInterval(() => {
        falta--;
        if (falta > 0) return contador(falta);
        clearInterval(contagemTimer);
        contagemTimer = 0;
        contador(0);
        sessao = criarSessao(exDef); // zera o que foi medido enquanto se ajeitava
        novoResultado();
        iniciarGravacao();
        falar(exDef.tipo === "analise" ? "Fique parado." : "Pode começar!", true);
    }, 1000);
}

function comecarAnalise() {
    manterTelaAcesa(true);
    estado("", "");
    $("view-postura").classList.add("po-rodando");
    mostrarBotao(false);
    $("po-palco").hidden = false;
    $("po-palco").scrollIntoView({ behavior: "smooth", block: "start" });
    $("po-resultado").hidden = true;
    $("po-evolucao").hidden = true;
    sessao = criarSessao(exDef);
    novoResultado();
    ultimo = { pontos: null, r: null };
    rodando = true;
    tempoVideo = -1;
    proxima = 0; detecoes = 0; tempos = []; mediaMs = 0;
    quadro();
}

function novoResultado() {
    resultado = { prints: [], errosVistos: new Set(), limpoVisto: false, modo, esporte, movimento: movimento.nome, quando: Date.now() };
    inicioMs = performance.now();
}

function contador(n) {
    const el = $("po-contagem");
    el.hidden = !n;
    el.textContent = n || "";
}

/* =================== Vídeo gravado =================== */

function duracaoDoArquivo(url) {
    return new Promise((ok, falha) => {
        const v = document.createElement("video");
        v.preload = "metadata";
        v.muted = true;
        v.onloadedmetadata = () => ok(v.duration);
        v.onerror = () => falha(new Error("Não consegui abrir esse vídeo. Tente gravar de novo ou outro arquivo (MP4)."));
        v.src = url;
    });
}

async function analisarArquivo(arquivo) {
    if (rodando || contagemTimer) return;
    if (preparando || !exDef) return estado("Espere o Vandinho terminar de preparar a correção.", "alerta");
    if (!/^video\//.test(arquivo.type || "video/")) return estado("Escolha um arquivo de vídeo.", "alerta");
    const url = URL.createObjectURL(arquivo);
    try {
        const dur = await duracaoDoArquivo(url);
        if (!isFinite(dur) || dur > MAX_SEG + 0.5) {
            URL.revokeObjectURL(url);
            return estado(`O vídeo tem ${isFinite(dur) ? Math.round(dur) + " segundos" : "duração desconhecida"}. O limite é ${MAX_SEG} segundos: corte o vídeo ou grave de novo.`, "alerta");
        }
        estado("Carregando o detector de movimento...", "info");
        await carregarMediaPipe();
    } catch (e) {
        URL.revokeObjectURL(url);
        return estado(e.message || "Não consegui carregar o detector. Confira a internet e tente de novo.", "alerta");
    }
    desligarCamera();
    const v = $("po-video");
    v.srcObject = null;
    v.src = url;
    v.loop = false;
    v.muted = true;
    $("po-palco").classList.remove("espelho");
    await new Promise((ok) => { if (v.readyState >= 1) ok(); else v.onloadedmetadata = () => ok(); });
    prepararCompositor(v.videoWidth || 640, v.videoHeight || 480, false);
    comecarAnalise();
    $("po-progresso").hidden = false;
    estado("Analisando o vídeo...", "info");
    iniciarGravacao();
    v.onended = () => { if (rodando) parar(true); };
    try { await v.play(); }
    catch { parar(false); estado("Não consegui reproduzir esse vídeo neste navegador. Tente gravar de novo.", "alerta"); }
}

/* =================== Fim da análise =================== */

async function parar(analisar) {
    const estavaGravando = !!comp.rec;
    rodando = false;
    cancelAnimationFrame(raf);
    clearInterval(contagemTimer);
    contagemTimer = 0;
    contador(0);
    const videoBlob = estavaGravando ? await pararGravacao() : comp.partes.length ? new Blob(comp.partes, { type: comp.tipo.split(";")[0] }) : null;
    comp.partes = [];
    desligarCamera();
    const v = $("po-video");
    if (v.src) { URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.load(); }
    manterTelaAcesa(false);
    $("po-palco").hidden = true;
    $("po-progresso").hidden = true;
    $("view-postura").classList.remove("po-rodando");
    mostrarBotao(true);
    $("po-iniciar").disabled = false;
    $("po-iniciar").innerHTML = '<i class="fa-solid fa-play"></i> Começar';
    if (!analisar || !sessao) { estado("", ""); return; }
    const resumo = sessao.resumo();
    sessao = null;
    if (!resultado.prints.length && comp.canvas) capturarPrint("Final do vídeo");
    Object.assign(resultado, { resumo, videoBlob, titulo: `${ESPORTES[esporte].nome}: ${movimento.nome}` });
    mostrarResultado(resumo);
    const vazio = resumo.repeticoes === 0 || resumo.tempoTotalSeg === 0 || resumo.analise === "não concluída";
    if (vazio) estado("Não deu para medir o movimento. Confira a dica de posição da câmera e tente de novo.", "alerta");
    else { estado("", ""); falar(textoFinal(resumo), true); }
    finalizar(resultado, vazio);
}

// Depois da análise: Vandinho comenta, gera o PDF e salva vídeo + PDF por 30 dias
async function finalizar(res, vazio) {
    if (res.videoBlob) {
        res.videoUrl = URL.createObjectURL(res.videoBlob);
        $("po-arquivos").hidden = false;
        $("po-ver-video").hidden = false;
    } else $("po-ver-video").hidden = true;
    $("po-arquivos").hidden = false;
    $("po-baixar-pdf").hidden = true;
    $("po-ouvir").hidden = true;
    $("po-salvo").textContent = "Preparando o relatório...";
    const envioVideo = res.videoBlob ? enviarArquivo(res.videoBlob, res.videoBlob.type).catch((e) => ({ erro: e.message })) : Promise.resolve(null);

    // Histórico: compara com o teste anterior deste movimento e guarda o teste de agora
    let evolucao = null, serie = [], primeiroTeste = false;
    if (!vazio) {
        const reg = registroDoResumo(res.resumo, {
            esporte, movimento: res.movimento, modo: res.modo, maiorMelhor: exDef && exDef.tipo === "reps" ? !!exDef.sobe : null
        });
        const lista = await historicoDoMovimento(reg.chave);
        const anterior = lista.at(-1);
        evolucao = compararComAnterior({ ...reg, criadoEm: res.quando }, anterior);
        primeiroTeste = !anterior && !!ctx.aluno?.()?.cpf;
        serie = [...lista, { ...reg, criadoEm: res.quando }].slice(-8).map((t) => ({ quando: t.criadoEm, valor: t.aproveitamento ?? null }));
        mostrarEvolucao(evolucao);
        if (evolucao) res.resumo = { ...res.resumo, evolucao: comparacaoParaIA(evolucao, lista.length) };
        if (exDef?.adaptado) reg.adaptado = true;
        res.historico = guardarNoHistorico(reg, res.quando);
    }

    if (!vazio) res.analise = await analisarComVandinho(res.resumo);
    res.expiraEm = Date.now() + DIAS * 86400000;
    const aluno = ctx.aluno?.();
    const prof = ctx.professor?.();
    res.pdfBlob = gerarRelatorio({
        nome: prof && aluno ? aluno.nome : ctx.nome(), professor: prof ? ctx.nome() : "",
        esporte: ESPORTES[esporte].nome, movimento: res.movimento, modo: res.modo, quando: res.quando,
        resumo: res.resumo, analise: res.analise, prints: res.prints, expiraEm: res.videoBlob ? res.expiraEm : null,
        evolucao, serie, primeiroTeste, adaptadoPara: exDef?.adaptado ? aluno?.resumo : "",
        fontes: movimento?.aprendido?.fontes || []
    });
    const nomePdf = `vandinho-${esporte}-${new Date(res.quando).toISOString().slice(0, 10)}.pdf`;
    $("po-baixar-pdf").href = URL.createObjectURL(res.pdfBlob);
    $("po-baixar-pdf").download = nomePdf;
    $("po-baixar-pdf").hidden = false;
    $("po-ouvir").hidden = !res.analise;
    if (vazio) { $("po-salvo").textContent = ""; return; }

    // Salva na plataforma (30 dias)
    $("po-salvo").textContent = "Salvando o vídeo e o relatório na plataforma...";
    try {
        const [video, pdf] = await Promise.all([envioVideo, enviarArquivo(res.pdfBlob, "application/pdf")]);
        if (video?.erro) throw new Error(video.erro);
        const uid = usuarioAtual()?.uid;
        if (!uid) throw new Error("Faça o login de novo.");
        const expira = Math.min(video?.expiraEm || pdf.expiraEm, Date.now() + DIAS * 86400000);
        // O PDF também fica ligado à análise no histórico do aluno (o aluno e os professores veem)
        res.historico?.then((id) => id && anexarPdfAoHistorico(aluno.cpf, id, pdf.url, expira)).catch(() => {});
        await salvarVideo(uid, {
            ...(prof && aluno ? { aluno: aluno.cpf, alunoNome: aluno.nome } : {}),
            url: video?.url || pdf.url, pdf: pdf.url, esporte, movimento: res.movimento, modo: res.modo,
            duracaoSeg: res.resumo.duracaoSeg ?? null, repeticoes: res.resumo.repeticoes ?? null,
            analise: res.analise ? res.analise.slice(0, 4000) : null, expiraEm: Math.min(video?.expiraEm || pdf.expiraEm, Date.now() + DIAS * 86400000)
        });
        const ate = new Date(res.expiraEm).toLocaleDateString("pt-BR");
        $("po-salvo").textContent = (video ? "Vídeo e relatório salvos" : "Relatório salvo (o vídeo não pôde ser gravado neste navegador)") + ` até ${ate}. Veja em "Meus vídeos".`;
        ctx.atualizarVideos?.();
    } catch (e) {
        $("po-salvo").textContent = "Não consegui salvar na plataforma: " + (e.message || "erro") + " O PDF continua disponível para baixar.";
    }
}

/* =================== Histórico e evolução =================== */

async function historicoDoMovimento(chave) {
    const cpf = ctx.aluno?.()?.cpf;
    if (!cpf) return [];
    if (historicoMov?.chave === chave && historicoMov.cpf === cpf) return historicoMov.lista;
    try {
        const lista = await carregarHistorico(cpf, chave);
        historicoMov = { cpf, chave, lista };
        return lista;
    } catch (e) {
        console.warn("histórico:", e);
        return [];
    }
}

async function mostrarUltimoTeste() {
    const el = $("po-ultimo");
    el.hidden = true;
    if (!movimento) return;
    const chave = chaveDoMovimento(esporte, movimento.nome);
    const lista = await historicoDoMovimento(chave);
    if (chaveDoMovimento(esporte, movimento?.nome) !== chave) return; // trocou de movimento enquanto carregava
    const texto = textoUltimoTeste(lista.at(-1));
    el.textContent = texto;
    el.hidden = !texto;
}

// Grava na ficha do aluno (alunos/{cpf}/historico). -> id do registro (ou null)
async function guardarNoHistorico(reg, quando) {
    const cpf = ctx.aluno?.()?.cpf;
    const user = usuarioAtual();
    if (!cpf || !user) return null;
    try {
        const id = await salvarHistorico(cpf, reg, user, ctx.nome());
        if (historicoMov?.chave === reg.chave && historicoMov.cpf === cpf) historicoMov.lista.push({ ...reg, criadoEm: quando });
        else historicoMov = { cpf, chave: reg.chave, lista: [{ ...reg, criadoEm: quando }] };
        if (movimento && chaveDoMovimento(esporte, movimento.nome) === reg.chave) mostrarUltimoTeste();
        return id;
    } catch (e) {
        console.warn("histórico:", e);
        return null;
    }
}

const NOME_TENDENCIA = { melhorou: "melhorou", piorou: "piorou", igual: "igual", subiu: "subiu", desceu: "desceu" };

function mostrarEvolucao(ev) {
    const caixa = $("po-evolucao");
    caixa.hidden = !ev;
    if (!ev) return;
    const quando = ev.quando ? new Date(ev.quando).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
    $("po-evolucao-titulo").textContent = "Evolução desde o último teste" + (quando ? ` (${quando})` : "");
    const veredito = $("po-evolucao-veredito");
    veredito.textContent = ev.veredito;
    veredito.className = ev.melhorou > ev.piorou ? "bom" : ev.piorou > ev.melhorou ? "ruim" : "";
    const fmt = (v, u) => (v == null ? "—" : v + (u === "%" || u === "°" ? u : ""));
    const linhas = [
        ...ev.itens.map((i) => ({ texto: i.rotulo, antes: fmt(i.antes, i.unidade), agora: fmt(i.agora, i.unidade), t: i.tendencia })),
        ...ev.persistentes.map((p) => ({ texto: p.texto, antes: p.antes + "%", agora: p.agora + "%", t: p.tendencia })),
        ...ev.corrigidos.map((t) => ({ texto: t, antes: "", agora: "corrigido", t: "melhorou" })),
        ...ev.novos.map((t) => ({ texto: t, antes: "", agora: "novo", t: "piorou" }))
    ];
    $("po-evolucao-lista").replaceChildren(...linhas.map((l) => {
        const li = document.createElement("li");
        li.className = l.t || "";
        const nome = document.createElement("span"); nome.textContent = l.texto;
        const val = document.createElement("strong"); val.textContent = l.antes ? `${l.antes} → ${l.agora}` : l.agora;
        const t = document.createElement("small"); t.textContent = l.antes ? NOME_TENDENCIA[l.t] || "" : "";
        li.append(nome, val, t);
        return li;
    }));
}

async function enviarArquivo(blob, tipo) {
    const user = usuarioAtual();
    if (!user) throw new Error("Faça o login de novo.");
    if (blob.size > 4.4 * 1024 * 1024) throw new Error("O arquivo ficou grande demais para salvar (máximo 4,4 MB).");
    const r = await fetch("/api/video", {
        method: "POST",
        headers: { Authorization: "Bearer " + (await user.getIdToken()), "Content-Type": "application/octet-stream", "X-Formato": tipo },
        body: blob
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.url) throw new Error(d.erro || "Falha ao enviar o arquivo.");
    return d;
}

// O Vandinho comenta (a resposta aparece no resultado, é falada e fica na conversa)
async function analisarComVandinho(resumo) {
    const caixa = $("po-ia-txt");
    $("po-ia").hidden = false;
    caixa.textContent = "Analisando...";
    caixa.classList.add("pensando");
    definirContexto({ resumo, exercicio: { nome: movimento.nome }, esporte });
    try {
        const r = await perguntarVandinho("", { analisarSerie: true });
        caixa.textContent = r || "Não consegui analisar agora.";
        if (r && voz) falarTexto(r);
        return r || "";
    } catch (e) {
        caixa.textContent = e.message || "Não consegui analisar agora.";
        return "";
    } finally {
        caixa.classList.remove("pensando");
    }
}

function textoFinal(r) {
    if (r.passosPorMinuto) return `${r.passosPorMinuto} passos por minuto.`;
    if (r.repeticoes != null && r.articulacaoPrincipal) return r.repeticoes + (r.repeticoes === 1 ? " repetição" : " repetições") + ".";
    if (r.repeticoes != null) return r.repeticoes + (r.repeticoes === 1 ? " repetição" : " repetições") + ", " + r.repeticoesSemErro + " sem erro.";
    if (r.tempoTotalSeg != null) return r.tempoTotalSeg + " segundos, " + r.tempoEmBoaPosicaoSeg + " em boa posição.";
    return "Análise pronta.";
}

/* =================== Quadro a quadro =================== */

function quadro() {
    if (!rodando) return;
    raf = requestAnimationFrame(quadro);
    const v = $("po-video");
    if (v.readyState < 2 || !landmarker) return;
    if (v.duration && isFinite(v.duration) && modo === "gravado") $("po-progresso-barra").style.width = Math.min(100, (v.currentTime / v.duration) * 100) + "%";
    const agora = performance.now();
    const novoQuadro = v.currentTime !== tempoVideo;
    if (novoQuadro && agora >= proxima) {
        tempoVideo = v.currentTime;
        let pontos = null;
        try { pontos = landmarker.detectForVideo(v, agora).landmarks?.[0] || null; }
        catch (e) { console.warn("pose:", e); return; }
        const gasto = performance.now() - agora;
        if (detecoes >= AQUECIMENTO) {
            tempos.push(gasto);
            if (tempos.length > 9) tempos.shift();
            mediaMs = [...tempos].sort((a, b) => a - b)[Math.floor(tempos.length / 2)];
        }
        proxima = agora + Math.max(INTERVALO_MIN, mediaMs * FOLGA);
        if (++detecoes === 60) {
            console.info("Detecção em ~" + Math.round(mediaMs) + " ms");
            if (mediaMs > 120 && !avisouLento) { avisouLento = true; ctx.aviso("Seu celular está processando devagar. Feche outros apps para a correção ficar mais rápida."); }
        }
        const r = sessao.processar(pontos, v.videoWidth, v.videoHeight, agora);
        ultimo = { pontos, r };
        desenhar(pontos, r, v.videoWidth, v.videoHeight);
        compor(v); // antes dos prints, para o print já mostrar o erro deste quadro
        if (!contagemTimer) {
            painel(r);
            momentos(r);
            if (r.status === "pronto") { rodando = false; setTimeout(() => parar(true), 300); }
        }
        return;
    }
    if (novoQuadro) compor(v);
}

// Prints automáticos: cada erro novo, a primeira repetição limpa e marcos do tempo
function momentos(r) {
    if (!resultado || r.status !== "ok" && r.status !== "pronto") return;
    for (const e of r.erros || []) {
        if (!resultado.errosVistos.has(e.id)) { resultado.errosVistos.add(e.id); capturarPrint("Atenção: " + e.texto); }
    }
    if (r.repFeita && !r.repFeita.erros.length && !resultado.limpoVisto) { resultado.limpoVisto = true; capturarPrint(`Repetição ${r.repFeita.n}: execução correta`); }
    if (r.repFeita?.erros.includes("curta") && !resultado.errosVistos.has("curta")) { resultado.errosVistos.add("curta"); capturarPrint(exDef.curta || "Amplitude curta"); }
    if (r.tempo && r.tempo.bom >= 3 && !resultado.limpoVisto) { resultado.limpoVisto = true; capturarPrint("Boa posição mantida"); }
    if (r.status === "pronto" && r.analise) capturarPrint("Análise da postura");
}

function esqueleto(g, pontos, r, w, h) {
    const lado = sessao?.lado || "E";
    const comErro = new Set((r.erros || []).flatMap((e) => (e.pontos || []).map((n) => (n in P ? P[n] : P[n + lado]))));
    const cor = r.status && r.status !== "ok" && r.status !== "pronto" ? "rgba(250, 204, 21, .9)" : r.erros?.length ? "rgba(239, 68, 68, .95)" : "rgba(34, 197, 94, .95)";
    const xy = (p) => [p.x * w, p.y * h];
    g.lineWidth = Math.max(3, w / 160);
    g.lineCap = "round";
    for (const [a, b] of LIGACOES) {
        const pa = pontos[a], pb = pontos[b];
        if ((pa.visibility ?? 1) < 0.4 || (pb.visibility ?? 1) < 0.4) continue;
        g.strokeStyle = comErro.has(a) && comErro.has(b) ? "rgba(239, 68, 68, .95)" : cor;
        g.beginPath(); g.moveTo(...xy(pa)); g.lineTo(...xy(pb)); g.stroke();
    }
    pontos.forEach((p, i) => {
        if (i < 11 && i !== 0) return;
        if ((p.visibility ?? 1) < 0.4) return;
        const erro = comErro.has(i);
        g.fillStyle = erro ? "#ef4444" : "#fff";
        g.beginPath(); g.arc(...xy(p), erro ? w / 55 : w / 110, 0, Math.PI * 2); g.fill();
    });
}

function desenhar(pontos, r, w, h) {
    const c = $("po-canvas");
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, w, h);
    if (pontos) esqueleto(g, pontos, r, w, h);
}

let ultimaMsg = "";
function painel(r) {
    const ex = exDef;
    const contaReps = ex.tipo === "reps" || ex.tipo === "livre";
    $("po-reps").textContent = contaReps ? r.reps ?? 0 : ex.tipo === "tempo" ? Math.floor(r.tempo?.total || 0) + " s" : "—";
    $("po-reps-rotulo").textContent = contaReps ? "repetições" : ex.tipo === "tempo" ? "no tempo" : "postura";
    $("po-extra").textContent = ex.tipo === "livre" ? (r.articulacao || "")
        : ex.tipo === "reps" && r.valor != null ? "ângulo " + r.valor + "°"
        : ex.tipo === "tempo" && r.tempo ? Math.floor(r.tempo.bom) + " s em boa posição" : "";
    const tipo = r.status !== "ok" ? "alerta" : r.erros?.length ? "erro" : "ok";
    estado(r.mensagem, tipo, true);
    // Voz: número da repetição, erros novos e avisos de posição (sem falar demais)
    if (r.repFeita) {
        falar(r.repFeita.erros.includes("curta") ? ex.curta : r.repFeita.erros.length && r.erros?.[0] ? r.erros[0].texto : String(r.repFeita.n), true);
    } else if (r.erros?.length && r.erros[0].texto !== ultimaMsg) {
        falar(r.erros[0].texto);
    } else if (r.status === "posicione" || r.status === "vista") {
        falar(r.mensagem, false, 7000);
    }
    ultimaMsg = r.erros?.[0]?.texto || "";
}

function estado(texto, tipo, aoVivo = false) {
    const el = aoVivo ? $("po-msg") : $("po-status");
    el.textContent = texto;
    el.className = (aoVivo ? "po-msg " : "po-status ") + (tipo || "");
    el.hidden = !texto;
}

/* =================== Voz =================== */

function falar(texto, prioridade = false, intervalo = 4000) {
    if (!voz || !texto || !("speechSynthesis" in window)) return;
    const agora = Date.now();
    if (texto === fala.texto && agora - fala.quando < intervalo) return;
    if (!prioridade && speechSynthesis.speaking && agora - fala.quando < 2500) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = "pt-BR";
    u.rate = 1.08;
    const vz = speechSynthesis.getVoices().find((x) => /^pt(-|_)BR/i.test(x.lang));
    if (vz) u.voice = vz;
    speechSynthesis.speak(u);
    fala = { texto, quando: agora };
}

/* =================== Resultado =================== */

function mostrarResultado(r) {
    const linhas = [];
    const item = (rotulo, valor) => linhas.push([rotulo, valor]);
    if (r.repeticoes != null) {
        item("Repetições", r.repeticoes);
        item("Sem erro", r.repeticoesSemErro);
        if (r.passosPorMinuto) item("Passos/min", r.passosPorMinuto);
        else if (r.amplitude) item("Amplitude média", r.amplitude.media + "°");
    } else if (r.tempoTotalSeg != null) {
        item("Tempo total", r.tempoTotalSeg + " s");
        item("Em boa posição", r.tempoEmBoaPosicaoSeg + " s");
    }
    const grade = $("po-res-numeros");
    grade.replaceChildren(...linhas.map(([rot, val]) => {
        const d = document.createElement("div");
        d.className = "numero";
        const s = document.createElement("strong"); s.textContent = val;
        const m = document.createElement("small"); m.textContent = rot;
        d.append(s, m);
        return d;
    }));
    grade.hidden = !linhas.length;
    const itens = Array.isArray(r.analise) ? r.analise.map((t) => ({ ok: t.startsWith("OK"), texto: t.replace(/^(OK|Atenção): /, "") }))
        : (r.erros || []).map((e) => ({ ok: false, texto: e.texto + (e.emQuantasRepeticoes ? " — em " + e.emQuantasRepeticoes + " de " + r.repeticoes : e.segundos ? " — " + e.segundos + " s" : "") }));
    if (!itens.length && (r.repeticoes || r.tempoTotalSeg)) itens.push({ ok: true, texto: "Nenhum erro detectado. Execução limpa!" });
    $("po-res-lista").replaceChildren(...itens.map((i) => {
        const li = document.createElement("li");
        li.className = i.ok ? "ok" : "erro";
        const ic = document.createElement("i");
        ic.className = "fa-solid " + (i.ok ? "fa-circle-check" : "fa-triangle-exclamation");
        li.append(ic, " " + i.texto);
        return li;
    }));
    $("po-res-titulo").textContent = `${ESPORTES[esporte].nome}: ${movimento.nome}`;
    $("po-ia").hidden = true;
    $("po-arquivos").hidden = true;
    $("po-resultado").hidden = false;
}

/* =================== Player e Meus vídeos =================== */

function abrirPlayer(url, legenda) {
    $("player-video").src = url;
    $("player-legenda").textContent = legenda || "";
    $("player").hidden = false;
    $("player-video").play().catch(() => {});
}

function fecharPlayer() {
    $("player-video").pause();
    $("player-video").removeAttribute("src");
    $("player-video").load();
    $("player").hidden = true;
}

let videos = [];
export async function desenharMeusVideos() {
    const uid = usuarioAtual()?.uid;
    const lista = $("meus-videos");
    if (!uid) return;
    try { videos = await listarVideos(uid); }
    catch (e) { lista.innerHTML = '<li class="muted">Não consegui carregar os vídeos agora.</li>'; return; }
    $("meus-videos-bloco").hidden = !videos.length;
    lista.replaceChildren(...videos.map((v) => {
        const li = document.createElement("li");
        const dias = Math.max(0, Math.ceil((v.expiraEm - Date.now()) / 86400000));
        const quando = v.criadoEm ? new Date(v.criadoEm).toLocaleDateString("pt-BR") : "";
        const info = document.createElement("div");
        const t = document.createElement("strong");
        t.textContent = `${ESPORTES[v.esporte]?.nome || ""}: ${v.movimento}`;
        const s = document.createElement("small");
        s.textContent = `${v.modo === "gravado" ? "Vídeo gravado" : "Ao vivo"} · ${quando}${v.repeticoes != null ? " · " + v.repeticoes + " rep." : ""} · apaga em ${dias} dia${dias === 1 ? "" : "s"}`;
        info.append(t, s);
        const acoes = document.createElement("div");
        acoes.className = "mv-acoes";
        const ehVideo = v.url && v.url !== v.pdf;
        acoes.innerHTML = (ehVideo ? `<button type="button" data-acao="ver" data-id="${v.id}" aria-label="Assistir"><i class="fa-solid fa-circle-play"></i></button>` : "")
            + (v.pdf ? `<a href="${encodeURI(v.pdf)}" target="_blank" rel="noopener" aria-label="Abrir o PDF"><i class="fa-solid fa-file-pdf"></i></a>` : "")
            + `<button type="button" data-acao="apagar" data-id="${v.id}" aria-label="Apagar"><i class="fa-solid fa-trash"></i></button>`;
        li.append(info, acoes);
        return li;
    }));
}

async function cliqueMeusVideos(e) {
    const b = e.target.closest("button[data-acao]");
    if (!b) return;
    const v = videos.find((x) => x.id === b.dataset.id);
    if (!v) return;
    if (b.dataset.acao === "ver") return abrirPlayer(v.url, `${ESPORTES[v.esporte]?.nome}: ${v.movimento}`);
    if (!confirm("Apagar este vídeo e o relatório? Não dá para desfazer.")) return;
    b.disabled = true;
    try {
        const user = usuarioAtual();
        const token = await user.getIdToken();
        for (const url of new Set([v.url, v.pdf].filter(Boolean))) {
            await fetch("/api/video?url=" + encodeURIComponent(url), { method: "DELETE", headers: { Authorization: "Bearer " + token } });
        }
        await apagarVideoDoBanco(user.uid, v.id);
        desenharMeusVideos();
    } catch { b.disabled = false; ctx.aviso("Não consegui apagar agora."); }
}
