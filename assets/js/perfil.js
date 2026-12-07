// Dados do usuário no Realtime Database (regras em database.rules.json):
//   usuarios/{uid}/perfil   { nome, email, whatsapp: "+55DDNNNNNNNNN", nascimento: "AAAA-MM-DD",
//                             foto: "data:image/webp;base64,..." (opcional), provedor, criadoEm, atualizadoEm }
//   usuarios/{uid}/esporte  último esporte escolhido
//   usuarios/{uid}/videos/{id}  { url, pdf, esporte, movimento, modo, duracaoSeg, repeticoes, analise, criadoEm, expiraEm }
// A foto é guardada no próprio perfil, já em WebP 256 × 256 (sem Storage, que exige plano pago).
import { appFirebase, usuarioAtual } from "./firebase.js?v=3";
import { FOTO_PREFIXO, FOTO_MAX } from "./perfil-util.js?v=1";

const SDK = "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
let rtdb = null;   // módulo do Realtime Database (carregado só depois do login, para não atrasar a tela de entrada)
let db = null;

async function banco() {
    if (!rtdb) {
        rtdb = await import(SDK);
        db = rtdb.getDatabase(appFirebase());
    }
    return { r: rtdb, db };
}

export async function carregarPerfil(uid) {
    const { r, db } = await banco();
    const s = await r.get(r.ref(db, `usuarios/${uid}/perfil`));
    return s.exists() ? s.val() : null;
}

// Grava o perfil inteiro (o banco confere cada campo)
export async function salvarPerfil(user, dados, anterior = null) {
    const { r, db } = await banco();
    const provedor = user.providerData.find((p) => p.providerId !== "password")?.providerId || "password";
    const perfil = {
        nome: dados.nome,
        whatsapp: dados.whatsapp,
        nascimento: dados.nascimento,
        provedor,
        criadoEm: anterior?.criadoEm || r.serverTimestamp(),
        atualizadoEm: r.serverTimestamp()
    };
    if (user.email) perfil.email = user.email;
    if (dados.foto) perfil.foto = dados.foto;
    await r.set(r.ref(db, `usuarios/${user.uid}/perfil`), perfil);
    return { ...perfil, criadoEm: anterior?.criadoEm || Date.now(), atualizadoEm: Date.now() };
}

export async function lerEsporte(uid) {
    const { r, db } = await banco();
    const s = await r.get(r.ref(db, `usuarios/${uid}/esporte`)).catch(() => null);
    return s?.exists() ? s.val() : null;
}

export async function salvarEsporte(uid, esporte) {
    const { r, db } = await banco();
    await r.set(r.ref(db, `usuarios/${uid}/esporte`), esporte).catch(() => {});
}

/* =================== Vídeos (30 dias) =================== */

export async function salvarVideo(uid, dados) {
    const { r, db } = await banco();
    const novo = r.push(r.ref(db, `usuarios/${uid}/videos`));
    const registro = { ...dados, criadoEm: r.serverTimestamp() };
    Object.keys(registro).forEach((k) => registro[k] == null && delete registro[k]);
    await r.set(novo, registro);
    return novo.key;
}

// Lista os vídeos ainda válidos (mais novos primeiro) e apaga do banco os vencidos
export async function listarVideos(uid) {
    const { r, db } = await banco();
    const s = await r.get(r.ref(db, `usuarios/${uid}/videos`));
    const agora = Date.now();
    const lista = [];
    s.forEach((filho) => {
        const v = { id: filho.key, ...filho.val() };
        if (v.expiraEm && v.expiraEm < agora) r.remove(filho.ref).catch(() => {});
        else lista.push(v);
    });
    return lista.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
}

export async function apagarVideoDoBanco(uid, id) {
    const { r, db } = await banco();
    await r.remove(r.ref(db, `usuarios/${uid}/videos/${id}`));
}

/* =================== Histórico das análises (fica guardado) =================== */

// Grava o resumo de uma análise (registro de historico.js) em usuarios/{uid}/historico
export async function salvarHistorico(uid, registro) {
    const { r, db } = await banco();
    const novo = r.push(r.ref(db, `usuarios/${uid}/historico`));
    const dados = { ...registro, criadoEm: r.serverTimestamp() };
    if (Array.isArray(dados.erros)) dados.erros = Object.fromEntries(dados.erros.map((e, i) => ["e" + i, e]));
    await r.set(novo, dados);
    return novo.key;
}

// Últimos testes de um movimento (mais antigo primeiro)
export async function carregarHistorico(uid, chave, limite = 10) {
    const { r, db } = await banco();
    const q = r.query(r.ref(db, `usuarios/${uid}/historico`), r.orderByChild("chave"), r.equalTo(chave), r.limitToLast(limite));
    const s = await r.get(q);
    const lista = [];
    s.forEach((filho) => { lista.push({ id: filho.key, ...filho.val() }); });
    return lista.sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0));
}

/* =================== Foto em WebP =================== */

const LADO = 256;

function carregarImagem(src, cors = false) {
    return new Promise((ok, falha) => {
        const img = new Image();
        if (cors) img.crossOrigin = "anonymous";
        img.onload = () => ok(img);
        img.onerror = () => falha(new Error("Não consegui abrir essa imagem."));
        img.src = src;
    });
}

// Recorta o centro em quadrado e reduz para 256 × 256
function recortar(img, lado = LADO) {
    const c = document.createElement("canvas");
    c.width = c.height = lado;
    const g = c.getContext("2d");
    const m = Math.min(img.naturalWidth, img.naturalHeight);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, 0, 0, lado, lado);
    return c;
}

// O iPhone (Safari) não sabe gerar WebP: aí o servidor converte (api/foto.js)
async function webpPeloServidor(canvas) {
    const user = usuarioAtual();
    const r = await fetch("/api/foto", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(user ? { Authorization: "Bearer " + (await user.getIdToken()) } : {}) },
        body: JSON.stringify({ imagem: canvas.toDataURL("image/jpeg", 0.9) })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.foto) throw new Error(d.erro || "Não consegui converter a foto. Tente outra imagem.");
    return d.foto;
}

async function canvasParaWebp(canvas) {
    let url = canvas.toDataURL("image/webp", 0.82);
    if (!url.startsWith(FOTO_PREFIXO)) url = await webpPeloServidor(canvas);
    if (url.length > FOTO_MAX) url = canvas.toDataURL("image/webp", 0.6);
    if (!url.startsWith(FOTO_PREFIXO) || url.length > FOTO_MAX) throw new Error("A foto ficou grande demais. Tente outra imagem.");
    return url;
}

// Arquivo escolhido (galeria ou câmera) -> "data:image/webp;base64,..."
export async function fotoDoArquivo(arquivo) {
    if (!arquivo || !/^image\//.test(arquivo.type || "image/")) throw new Error("Escolha um arquivo de imagem.");
    if (arquivo.size > 20 * 1024 * 1024) throw new Error("Imagem grande demais (máximo 20 MB).");
    const url = URL.createObjectURL(arquivo);
    try { return await canvasParaWebp(recortar(await carregarImagem(url))); }
    finally { URL.revokeObjectURL(url); }
}

// Foto do Google/Apple (quando o provedor libera a imagem para o site); se não der, volta null
export async function fotoDaUrl(url) {
    if (!url) return null;
    try {
        const grande = url.replace(/=s\d+-c$/, "=s512-c"); // Google: pede a versão maior
        return await canvasParaWebp(recortar(await carregarImagem(grande, true)));
    } catch { return null; }
}
