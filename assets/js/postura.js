// Vandinho ao vivo: correção da execução pela câmera do celular.
// O aluno escolhe um exercício do catálogo ou digita qualquer outro, aponta a câmera e recebe correções NA HORA
// (na tela e por voz): o MediaPipe Pose roda no próprio aparelho e acha 33 pontos do corpo; postura-regras.js
// mede os ângulos, conta as repetições e aponta os erros. Exercício digitado sem regra própria: o Vandinho monta
// a regra com a IA (/api/vandinho, acao "regra"); se não conseguir, modo livre. O vídeo NÃO sai do celular.
// Ao terminar a série, o resumo (só números e textos) vai para o Vandinho comentar.
import { criarSessao, EXERCICIOS, LIGACOES, P, regraDoExercicio, exercicioDaRegra } from "./postura-regras.js?v=1";
import { definirContexto, perguntarVandinho, abrirVandinho, mostrarBotao, falarTexto, buscarRegra } from "./vandinho.js?v=2";

// Versão fixa do MediaPipe (atualize aqui e teste antes)
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODELO = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const CONTAGEM = 5;            // segundos para o aluno se posicionar
// O detector roda no processador do celular e "segura" a tela enquanto trabalha. Para a câmera não travar,
// ele roda no máximo ~24 vezes por segundo e nunca ocupa mais que metade do tempo: se cada detecção leva
// 60 ms, a próxima só começa 120 ms depois (o vídeo continua fluido entre uma e outra).
const INTERVALO_MIN = 1000 / 30;
const FOLGA = 1.4;             // intervalo = tempo típico da detecção × FOLGA
const AQUECIMENTO = 3;         // as primeiras detecções são lentas (o celular prepara a GPU): não entram na conta

const $ = (id) => document.getElementById(id);

let ctx = null;          // { aviso }
let exId = "agachamento";
let sessao = null;
let stream = null;
let landmarker = null;
let carregando = null;   // Promise do MediaPipe
let rodando = false;
let raf = 0;
let tempoVideo = -1;
let proxima = 0;         // quando pode rodar a próxima detecção (performance.now)
let mediaMs = 0;         // tempo típico de cada detecção (mediana das últimas)
let tempos = [];         // últimas durações (ms)
let detecoes = 0;
let avisouLento = false;
let camera = "user";     // "user" (frontal) | "environment" (traseira)
let voz = true;
let wakeLock = null;
let contagemTimer = 0;
let fala = { texto: "", quando: 0 };
let resumo = null;       // resumo da última série
let exOutro = null;      // exercício digitado pelo aluno: { nome }
let exRegra = null;      // exercício montado com a regra que o Vandinho gerou (exId = "outro")
let preparando = false;  // buscando a regra do exercício no servidor

// Exercício em uso: um do catálogo ou o montado para o exercício digitado
const exAtual = () => (exId === "outro" ? exRegra : EXERCICIOS[exId]);

const lerLocal = (k, p = null) => { try { return localStorage.getItem(k) ?? p; } catch { return p; } };
const gravarLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

/* =================== Montagem =================== */

export function configurarPostura(c) {
    ctx = c;
    voz = lerLocal("vd-voz", "1") === "1";
    exId = EXERCICIOS[lerLocal("vd-exercicio")] ? lerLocal("vd-exercicio") : "agachamento";
    $("po-iniciar").addEventListener("click", () => (rodando || contagemTimer ? parar(true) : iniciar()));
    $("po-camera").addEventListener("click", trocarCamera);
    $("po-voz").addEventListener("click", () => { voz = !voz; gravarLocal("vd-voz", voz ? "1" : "0"); if (!voz) speechSynthesis?.cancel(); desenharVoz(); });
    $("po-conversar").addEventListener("click", () => abrirVandinho());
    $("po-outro").addEventListener("submit", (e) => {
        e.preventDefault();
        const nome = $("po-outro-nome").value.trim();
        if (nome.length < 3) return ctx.aviso("Digite o nome do exercício.");
        escolherOutro(nome);
    });
    $("po-escolhido-sair").addEventListener("click", () => escolher(EXERCICIOS[lerLocal("vd-exercicio")] ? lerLocal("vd-exercicio") : "agachamento"));
    document.addEventListener("visibilitychange", () => { if (document.hidden && (rodando || contagemTimer)) parar(false); });
    desenharVoz();
    desenharExercicios();
    desenharEscolhido();
    definirContexto({ exercicio: { nome: EXERCICIOS[exId].nome } });
    if (!navigator.mediaDevices?.getUserMedia) {
        estado("Este navegador não libera a câmera. Abra pelo Chrome (Android) ou Safari (iPhone).", "alerta");
        $("po-iniciar").disabled = true;
    }
    // Começa a baixar o MediaPipe já ao abrir a tela (fica pronto mais rápido)
    carregarMediaPipe().catch(() => { /* mostra o erro ao iniciar */ });
}

// Exercício digitado: usa a regra própria (agachamento, flexão, rosca, prancha) ou pede ao Vandinho a regra
// de correção daquele exercício (a IA monta uma vez; fica guardada no aparelho). Sem regra: modo livre.
async function escolherOutro(nome) {
    if (rodando || contagemTimer) return ctx.aviso("Termine a série antes de trocar de exercício.");
    const ex = { nome };
    exOutro = ex;
    exRegra = null;
    $("po-outro-nome").value = "";
    $("po-outro-nome").blur();
    definirContexto({ exercicio: ex, resumo: null });
    const id = regraDoExercicio(nome);
    if (id !== "livre") { exId = id; desenharExercicios(); desenharEscolhido(); return; }
    exId = "outro";
    preparando = true;
    $("po-iniciar").disabled = true;
    desenharExercicios();
    desenharEscolhido();
    estado("O Vandinho está preparando a correção de " + nome + "...", "info");
    try {
        const regra = await buscarRegra(ex);
        if (exOutro !== ex) return; // trocou de exercício enquanto esperava
        exRegra = exercicioDaRegra(nome, regra);
        estado("", "");
    } catch (e) {
        if (exOutro !== ex) return;
        exId = "livre";
        estado((e.message || "Não consegui preparar a correção deste exercício.") + " Vou acompanhar no modo livre (repetições, amplitude e ritmo).", "alerta");
    } finally {
        if (exOutro === ex) { preparando = false; $("po-iniciar").disabled = false; desenharExercicios(); desenharEscolhido(); }
    }
}

// Saiu da tela: desliga a câmera sem mandar nada
export function pararPostura() {
    if (rodando || contagemTimer || stream) parar(false);
}

function desenharExercicios() {
    const lista = $("po-exercicios");
    lista.replaceChildren(...Object.entries(EXERCICIOS).map(([id, ex]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "po-ex";
        b.dataset.ex = id;
        b.setAttribute("aria-pressed", String(!exOutro && id === exId));
        const i = document.createElement("i");
        i.className = "fa-solid " + ex.icone;
        b.append(i, " " + ex.nome);
        b.addEventListener("click", () => escolher(id));
        return b;
    }));
    $("po-dica").textContent = exAtual()?.dica || "";
}

// Exercício digitado: mostra qual é e como o Vandinho vai acompanhar
function desenharEscolhido() {
    $("po-escolhido").hidden = !exOutro;
    if (!exOutro) return;
    $("po-escolhido-nome").textContent = exOutro.nome;
    $("po-escolhido-modo").textContent = preparando ? "Preparando a correção deste exercício..."
        : exId === "livre" ? "Modo livre: o Vandinho acha a articulação que mais se move, conta as repetições e confere amplitude e ritmo."
        : "Correção específica deste exercício: o Vandinho confere a amplitude e a técnica a cada repetição.";
}

function escolher(id) {
    if (rodando || contagemTimer) return ctx.aviso("Termine a série antes de trocar de exercício.");
    exId = id;
    exOutro = null;
    exRegra = null;
    preparando = false;
    $("po-iniciar").disabled = false;
    estado("", "");
    definirContexto({ exercicio: { nome: EXERCICIOS[id].nome }, resumo: null });
    desenharEscolhido();
    gravarLocal("vd-exercicio", id);
    document.querySelectorAll("#po-exercicios .po-ex").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ex === id)));
    $("po-dica").textContent = EXERCICIOS[id].dica;
}

function desenharVoz() {
    $("po-voz").innerHTML = voz ? '<i class="fa-solid fa-volume-high"></i> Voz ligada' : '<i class="fa-solid fa-volume-xmark"></i> Voz desligada';
    $("po-voz").setAttribute("aria-pressed", String(voz));
}

/* =================== Câmera e MediaPipe =================== */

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

// Roda o detector uma vez numa imagem vazia logo ao carregar: o preparo lento (montar a GPU) acontece
// antes da série, e o reconhecimento já começa rápido
function aquecer(lm) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    c.getContext("2d").fillRect(0, 0, 256, 256);
    lm.detectForVideo(c, performance.now());
}

async function ligarCamera() {
    desligarCamera();
    stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 480 × 360 basta (o detector reduz a imagem para 256 px): menos trabalho para o celular
        video: { facingMode: camera, width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 30, max: 30 } }
    });
    const v = $("po-video");
    v.srcObject = stream;
    await v.play();
    $("po-palco").classList.toggle("espelho", camera === "user");
    $("po-palco").hidden = false;
}

function desligarCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const v = $("po-video");
    if (v) v.srcObject = null;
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

/* =================== Série =================== */

async function iniciar() {
    if (preparando || !exAtual()) return estado("Espere o Vandinho terminar de preparar a correção.", "alerta");
    $("po-iniciar").disabled = true;
    estado("Abrindo a câmera...", "info");
    try {
        await ligarCamera();
    } catch (e) {
        $("po-iniciar").disabled = false;
        return erroCamera(e);
    }
    try {
        estado("Carregando o detector de postura (só na primeira vez demora um pouco)...", "info");
        await carregarMediaPipe();
    } catch (e) {
        console.warn("MediaPipe:", e);
        desligarCamera();
        $("po-iniciar").disabled = false;
        return estado("Não consegui carregar o detector de postura. Confira a internet e tente de novo.", "alerta");
    }
    manterTelaAcesa(true);
    estado("", "");
    $("view-postura").classList.add("po-rodando");
    mostrarBotao(false);
    $("po-palco").scrollIntoView({ behavior: "smooth", block: "start" });
    $("po-iniciar").disabled = false;
    $("po-iniciar").innerHTML = '<i class="fa-solid fa-stop"></i> Terminar série';
    $("po-resultado").hidden = true;
    sessao = criarSessao(exAtual());
    rodando = true;
    tempoVideo = -1;
    proxima = 0;
    detecoes = 0;
    tempos = [];
    mediaMs = 0;
    quadro();
    // Contagem para o aluno se posicionar (a câmera já mostra o esqueleto)
    let falta = CONTAGEM;
    falar("Posicione-se. Começando em " + CONTAGEM + " segundos.", true);
    contador(falta);
    contagemTimer = setInterval(() => {
        falta--;
        if (falta > 0) return contador(falta);
        clearInterval(contagemTimer);
        contagemTimer = 0;
        contador(0);
        sessao = criarSessao(exAtual()); // zera o que foi medido enquanto o aluno se ajeitava
        falar(exAtual().tipo === "analise" ? "Fique parado." : "Pode começar!", true);
    }, 1000);
}

function contador(n) {
    const el = $("po-contagem");
    el.hidden = !n;
    el.textContent = n || "";
}

function parar(analisar) {
    rodando = false;
    cancelAnimationFrame(raf);
    clearInterval(contagemTimer);
    contagemTimer = 0;
    contador(0);
    desligarCamera();
    manterTelaAcesa(false);
    $("po-palco").hidden = true;
    $("view-postura").classList.remove("po-rodando");
    mostrarBotao(true);
    $("po-iniciar").disabled = false;
    $("po-iniciar").innerHTML = '<i class="fa-solid fa-play"></i> Começar';
    if (!analisar || !sessao) { estado("", ""); return; }
    resumo = sessao.resumo();
    sessao = null;
    mostrarResultado(resumo);
    const vazio = resumo.repeticoes === 0 || resumo.tempoTotalSeg === 0 || resumo.analise === "não concluída";
    if (vazio) return estado("Não deu para medir nada nesta série. Confira a dica de posição da câmera e tente de novo.", "alerta");
    estado("", "");
    falar(textoFinal(resumo), true);
    analisarComVandinho();
}

// O Vandinho comenta a série (a resposta aparece no resultado e fica na conversa)
async function analisarComVandinho() {
    const caixa = $("po-ia-txt");
    $("po-ia").hidden = false;
    caixa.textContent = "Analisando a sua série...";
    caixa.classList.add("pensando");
    definirContexto({ resumo, exercicio: { nome: resumo.exercicio } });
    try {
        const r = await perguntarVandinho("", { analisarSerie: true });
        caixa.textContent = r || "Não consegui analisar agora.";
        if (r && voz) falarTexto(r);
    } catch (e) {
        caixa.textContent = e.message || "Não consegui analisar agora.";
    } finally {
        caixa.classList.remove("pensando");
    }
}

function textoFinal(r) {
    if (r.repeticoes != null && r.articulacaoPrincipal) return r.repeticoes + (r.repeticoes === 1 ? " repetição" : " repetições") + ".";
    if (r.repeticoes != null) return r.repeticoes + (r.repeticoes === 1 ? " repetição" : " repetições") + ", " + r.repeticoesSemErro + " sem erro.";
    if (r.tempoTotalSeg != null) return r.tempoTotalSeg + " segundos de prancha, " + r.tempoEmBoaPosicaoSeg + " em boa posição.";
    return "Análise pronta.";
}

/* =================== Quadro a quadro =================== */

function quadro() {
    if (!rodando) return;
    raf = requestAnimationFrame(quadro);
    const v = $("po-video");
    if (v.readyState < 2 || v.currentTime === tempoVideo || !landmarker) return;
    const agora = performance.now();
    if (agora < proxima) return; // dá tempo para a tela e o vídeo respirarem
    tempoVideo = v.currentTime;
    let pontos = null;
    try { pontos = landmarker.detectForVideo(v, agora).landmarks?.[0] || null; }
    catch (e) { console.warn("pose:", e); return; }
    const gasto = performance.now() - agora;
    // Mediana das últimas 9 (uma detecção lenta de vez em quando não derruba o ritmo).
    // Antes era uma média que "lembrava" da 1ª detecção (lenta, de preparo) por muito tempo e deixava
    // o reconhecimento em ~1 vez por segundo.
    if (detecoes >= AQUECIMENTO) {
        tempos.push(gasto);
        if (tempos.length > 9) tempos.shift();
        mediaMs = [...tempos].sort((a, b) => a - b)[Math.floor(tempos.length / 2)];
    }
    proxima = agora + Math.max(INTERVALO_MIN, mediaMs * FOLGA);
    if (++detecoes === 60) {
        console.info("Postura: detecção em ~" + Math.round(mediaMs) + " ms (" + Math.round(1000 / Math.max(INTERVALO_MIN, mediaMs * FOLGA)) + " por segundo)");
        if (mediaMs > 120 && !avisouLento) { avisouLento = true; ctx.aviso("Seu celular está processando devagar. Feche outros apps para a correção ficar mais rápida."); }
    }
    const r = sessao.processar(pontos, v.videoWidth, v.videoHeight, agora);
    desenhar(pontos, r, v.videoWidth, v.videoHeight);
    if (contagemTimer) return; // ainda se posicionando: só mostra o esqueleto
    painel(r);
    if (r.status === "pronto") {
        rodando = false;
        setTimeout(() => parar(true), 300);
    }
}

function desenhar(pontos, r, w, h) {
    const c = $("po-canvas");
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, w, h);
    if (!pontos) return;
    const lado = sessao.lado;
    const comErro = new Set((r.erros || []).flatMap((e) => e.pontos.map((n) => (n in P ? P[n] : P[n + lado]))));
    const cor = r.status !== "ok" && r.status !== "pronto" ? "rgba(250, 204, 21, .9)" : r.erros?.length ? "rgba(239, 68, 68, .95)" : "rgba(34, 197, 94, .95)";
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
        if (i < 11 && i !== 0) return; // rosto: só o nariz
        if ((p.visibility ?? 1) < 0.4) return;
        const erro = comErro.has(i);
        g.fillStyle = erro ? "#ef4444" : "#fff";
        g.beginPath(); g.arc(...xy(p), erro ? w / 55 : w / 110, 0, Math.PI * 2); g.fill();
    });
}

let ultimaMsg = "";
function painel(r) {
    const ex = exAtual();
    const contaReps = ex.tipo === "reps" || ex.tipo === "livre";
    $("po-reps").textContent = contaReps ? r.reps ?? 0 : ex.tipo === "tempo" ? Math.floor(r.tempo?.total || 0) + " s" : "—";
    $("po-reps-rotulo").textContent = contaReps ? "repetições" : ex.tipo === "tempo" ? "na prancha" : "postura";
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
    const v = speechSynthesis.getVoices().find((x) => /^pt(-|_)BR/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
    fala = { texto, quando: agora };
}

/* =================== Resultado da série =================== */

function mostrarResultado(r) {
    const caixa = $("po-resultado");
    const linhas = [];
    const item = (rotulo, valor) => linhas.push([rotulo, valor]);
    if (r.repeticoes != null) {
        item("Repetições", r.repeticoes);
        item("Sem erro", r.repeticoesSemErro);
        if (r.amplitude) item(r.articulacaoPrincipal ? "Amplitude média" : "Amplitude (média)", r.amplitude.media + "°");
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
    const lista = $("po-res-lista");
    const itens = Array.isArray(r.analise) ? r.analise.map((t) => ({ ok: t.startsWith("OK"), texto: t.replace(/^(OK|Atenção): /, "") }))
        : (r.erros || []).map((e) => ({ ok: false, texto: e.texto + (e.emQuantasRepeticoes ? " — em " + e.emQuantasRepeticoes + " de " + r.repeticoes : e.segundos ? " — " + e.segundos + " s" : "") }));
    if (!itens.length && (r.repeticoes || r.tempoTotalSeg)) itens.push({ ok: true, texto: "Nenhum erro detectado. Execução limpa!" });
    lista.replaceChildren(...itens.map((i) => {
        const li = document.createElement("li");
        li.className = i.ok ? "ok" : "erro";
        const ic = document.createElement("i");
        ic.className = "fa-solid " + (i.ok ? "fa-circle-check" : "fa-triangle-exclamation");
        li.append(ic, " " + i.texto);
        return li;
    }));
    $("po-res-titulo").textContent = r.exercicio;
    caixa.hidden = false;
}
