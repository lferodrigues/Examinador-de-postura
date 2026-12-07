// Dados do usuário no Realtime Database (regras em database.rules.json):
//   usuarios/{uid}/perfil   { nome, email, whatsapp: "+55DDNNNNNNNNN", nascimento: "AAAA-MM-DD",
//                             foto: "data:image/webp;base64,..." (opcional), provedor, criadoEm, atualizadoEm }
//   usuarios/{uid}/esporte  último esporte escolhido
//   usuarios/{uid}/videos/{id}  { url, pdf, esporte, movimento, modo, duracaoSeg, repeticoes, analise, criadoEm, expiraEm }
// A foto é guardada no próprio perfil, já em WebP 256 × 256 (sem Storage, que exige plano pago).
import { appFirebase, usuarioAtual } from "./firebase.js?v=3";
import { FOTO_PREFIXO, FOTO_MAX } from "./perfil-util.js?v=2";
import {
    escritasPerfil, escritasNovoAlunoDoProfessor, escritasNovaFichaDoAluno, escritasAssumirFicha, escritasPedido,
    escritasAceitar, escritasRecusar, escritasDesligar
} from "./ficha.js?v=1";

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

// Reserva o CPF para esta conta (cpfs/{cpf} = uid). Se já é desta conta, segue; se é de outra, avisa.
async function reservarCpf(r, db, uid, cpf) {
    const meu = await r.get(r.ref(db, `cpfs/${cpf}`)).then((s) => s.val() === uid).catch(() => false);
    if (meu) return;
    try { await r.set(r.ref(db, `cpfs/${cpf}`), uid); }
    catch (e) {
        if (/permission/i.test(e?.code || "") || /permission/i.test(e?.message || "")) {
            throw Object.assign(new Error("Este CPF já está cadastrado em outra conta. Entre com essa conta ou fale com o suporte."), { code: "cpf-em-uso" });
        }
        throw e;
    }
}

// Grava o perfil inteiro (o banco confere cada campo). Na primeira vez, reserva o CPF para esta conta.
export async function salvarPerfil(user, dados, anterior = null) {
    const { r, db } = await banco();
    const provedor = user.providerData.find((p) => p.providerId !== "password")?.providerId || "password";
    const perfil = {
        nome: dados.nome,
        whatsapp: dados.whatsapp,
        nascimento: dados.nascimento,
        tipo: anterior?.tipo || dados.tipo,
        cpf: anterior?.cpf || dados.cpf,
        provedor,
        criadoEm: anterior?.criadoEm || r.serverTimestamp(),
        atualizadoEm: r.serverTimestamp()
    };
    if (user.email) perfil.email = user.email;
    if (dados.foto) perfil.foto = dados.foto;
    if (perfil.tipo === "professor" && dados.cref) perfil.cref = dados.cref;
    if (!anterior?.cpf) await reservarCpf(r, db, user.uid, perfil.cpf);
    await r.update(r.ref(db), escritasPerfil(user.uid, perfil, false));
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

/* =================== Ficha do aluno (pelo CPF) =================== */

const negado = (e) => /permission/i.test(e?.code || "") || /permission/i.test(e?.message || "");

// Aluno com login: liga a conta à ficha do CPF (cria a ficha ou assume a que o professor criou).
// -> { ok: true } | { ok: false, motivo: "email" }
export async function garantirFichaDoAluno(user, perfil) {
    const { r, db } = await banco();
    const cpf = perfil.cpf;
    try { await r.get(r.ref(db, `alunos/${cpf}/dados`)); return { ok: true }; } catch (e) { if (!negado(e)) throw e; }
    try {
        await r.update(r.ref(db), escritasNovaFichaDoAluno(user.uid, cpf, { nome: perfil.nome, email: user.email, whatsapp: perfil.whatsapp, nascimento: perfil.nascimento }));
        return { ok: true };
    } catch (e) { if (!negado(e)) throw e; }
    try { await r.update(r.ref(db), escritasAssumirFicha(user.uid, cpf)); return { ok: true }; }
    catch (e) { if (!negado(e)) throw e; }
    return { ok: false, motivo: "email" };
}

// Ficha (sem o histórico): dados, anamnese, professores, pedidos e conta
export async function carregarFicha(cpf) {
    const { r, db } = await banco();
    const ler = (p) => r.get(r.ref(db, `alunos/${cpf}/${p}`)).then((s) => (s.exists() ? s.val() : null));
    const [dados, anamnese, professores, pedidos, conta] = await Promise.all(["dados", "anamnese", "professores", "pedidos", "conta"].map(ler));
    return { cpf, dados, anamnese, professores: professores || {}, pedidos: pedidos || {}, conta };
}

export async function salvarAnamnese(cpf, anamnese, user, nome) {
    const { r, db } = await banco();
    const a = { ...anamnese, atualizadoEm: r.serverTimestamp(), atualizadoPor: user.uid, atualizadoPorNome: String(nome || "").slice(0, 60) };
    await r.set(r.ref(db, `alunos/${cpf}/anamnese`), a);
    return { ...a, atualizadoEm: Date.now() };
}

export async function salvarDadosDoAluno(cpf, dados, anteriores) {
    const { r, db } = await banco();
    const novo = { ...anteriores, nome: dados.nome };
    for (const k of ["email", "whatsapp", "nascimento"]) {
        if (dados[k]) novo[k] = k === "email" ? String(dados[k]).trim().toLowerCase() : dados[k];
        else delete novo[k];
    }
    await r.set(r.ref(db, `alunos/${cpf}/dados`), novo);
    return novo;
}

// Professor: lista de alunos e pedidos enviados
export async function listarAlunos(uid) {
    const { r, db } = await banco();
    const s = await r.get(r.ref(db, `professores/${uid}`));
    const v = s.exists() ? s.val() : {};
    const alunos = Object.entries(v.alunos || {}).map(([cpf, a]) => ({ cpf, ...a })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const pendentes = Object.entries(v.pendentes || {}).filter(([cpf]) => !v.alunos?.[cpf]).map(([cpf, a]) => ({ cpf, ...a }));
    return { alunos, pendentes };
}

// Professor cadastra um aluno. -> "criado" (ficha nova) | "pedido" (CPF já tinha ficha: aguarda o aluno aceitar)
export async function cadastrarAluno(prof, cpf, dados) {
    const { r, db } = await banco();
    try {
        await r.update(r.ref(db), escritasNovoAlunoDoProfessor(prof, cpf, dados));
        return "criado";
    } catch (e) { if (!negado(e)) throw e; }
    await r.update(r.ref(db), escritasPedido(prof, cpf, dados.nome));
    return "pedido";
}

export async function cancelarPedido(profUid, cpf) {
    const { r, db } = await banco();
    await r.update(r.ref(db), escritasRecusar(cpf, profUid));
}

export async function aceitarPedido(cpf, nomeAluno, profUid, nomeProf) {
    const { r, db } = await banco();
    await r.update(r.ref(db), escritasAceitar(cpf, nomeAluno, profUid, nomeProf));
}

export async function recusarPedido(cpf, profUid) {
    const { r, db } = await banco();
    await r.update(r.ref(db), escritasRecusar(cpf, profUid));
}

export async function desligar(cpf, profUid) {
    const { r, db } = await banco();
    await r.update(r.ref(db), escritasDesligar(cpf, profUid));
}

/* =================== Histórico das análises (fica guardado, na ficha do aluno) =================== */

// Grava o resumo de uma análise (registro de historico.js) em alunos/{cpf}/historico
export async function salvarHistorico(cpf, registro, user, nome) {
    const { r, db } = await banco();
    const novo = r.push(r.ref(db, `alunos/${cpf}/historico`));
    const dados = { ...registro, por: user.uid, porNome: String(nome || "").slice(0, 60), criadoEm: r.serverTimestamp() };
    if (Array.isArray(dados.erros)) dados.erros = Object.fromEntries(dados.erros.map((e, i) => ["e" + i, e]));
    await r.set(novo, dados);
    return novo.key;
}

// Depois do envio: liga o PDF salvo (30 dias) ao registro do histórico
export async function anexarPdfAoHistorico(cpf, id, pdf, expiraEm) {
    const { r, db } = await banco();
    await r.update(r.ref(db, `alunos/${cpf}/historico/${id}`), { pdf, expiraEm });
}

// Últimos testes de um movimento (mais antigo primeiro)
export async function carregarHistorico(cpf, chave, limite = 10) {
    const { r, db } = await banco();
    const q = r.query(r.ref(db, `alunos/${cpf}/historico`), r.orderByChild("chave"), r.equalTo(chave), r.limitToLast(limite));
    const s = await r.get(q);
    const lista = [];
    s.forEach((filho) => { lista.push({ id: filho.key, ...filho.val() }); });
    return lista.sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0));
}

// Últimas análises de todos os movimentos (mais novas primeiro)
export async function historicoRecente(cpf, limite = 15) {
    const { r, db } = await banco();
    const s = await r.get(r.query(r.ref(db, `alunos/${cpf}/historico`), r.orderByKey(), r.limitToLast(limite)));
    const lista = [];
    s.forEach((filho) => { lista.push({ id: filho.key, ...filho.val() }); });
    return lista.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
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
