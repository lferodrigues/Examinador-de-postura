// Perfil do usuário no Firestore: usuarios/{uid}
//   { nome, email, whatsapp: "+55DDNNNNNNNNN", nascimento: "AAAA-MM-DD", foto: "data:image/webp;base64,..." | null,
//     provedor: "password" | "google.com" | "apple.com", criadoEm, atualizadoEm }
// A foto é guardada no próprio documento, já em WebP 256 × 256 (sem Firebase Storage, que exige plano pago).
// Quem pode ler e gravar: só o próprio usuário (firestore.rules).
import { appFirebase, usuarioAtual } from "./firebase.js?v=2";
import { FOTO_PREFIXO, FOTO_MAX } from "./perfil-util.js?v=1";

const SDK = "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
let fs = null;   // módulo do Firestore (carregado só depois do login, para não atrasar a tela de entrada)
let db = null;

async function banco() {
    if (!fs) {
        fs = await import(SDK);
        db = fs.getFirestore(appFirebase());
    }
    return { fs, db };
}

export async function carregarPerfil(uid) {
    const { fs, db } = await banco();
    const s = await fs.getDoc(fs.doc(db, "usuarios", uid));
    return s.exists() ? s.data() : null;
}

// Grava o perfil inteiro (o banco confere cada campo)
export async function salvarPerfil(user, dados, anterior = null) {
    const { fs, db } = await banco();
    const provedor = user.providerData.find((p) => p.providerId !== "password")?.providerId || "password";
    const doc = {
        nome: dados.nome,
        email: user.email || null,
        whatsapp: dados.whatsapp,
        nascimento: dados.nascimento,
        foto: dados.foto || null,
        provedor,
        criadoEm: anterior?.criadoEm || fs.serverTimestamp(),
        atualizadoEm: fs.serverTimestamp()
    };
    await fs.setDoc(fs.doc(db, "usuarios", user.uid), doc);
    return { ...doc, criadoEm: anterior?.criadoEm || null };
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
