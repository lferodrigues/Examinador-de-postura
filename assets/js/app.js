// Entrada do app: login (e-mail e senha, Google, Apple), cadastro, recuperação de senha,
// confirmação de e-mail, perfil (foto em WebP, WhatsApp, nascimento; Firestore usuarios/{uid})
// e, depois do login, a escolha do esporte e o Vandinho (câmera ao vivo ou vídeo gravado) com o chat.
import {
    iniciarFirebase, aoMudarUsuario, entrarComEmail, cadastrar, enviarNovaSenha, entrarComProvedor, reenviarConfirmacao,
    recarregarUsuario, precisaConfirmarEmail, mensagemDeErro, sair, resultadoDoRedirecionamento
} from "./firebase.js?v=3";
import { iniciarVandinho, limparVandinho, definirContexto } from "./vandinho.js?v=3";
import { configurarPostura, pararPostura, abrirEsporte, desenharMeusVideos } from "./postura.js?v=4";
import { carregarPerfil, salvarPerfil, fotoDoArquivo, fotoDaUrl, lerEsporte, salvarEsporte } from "./perfil.js?v=3";
import { ESPORTES } from "./esportes.js?v=1";
import { iniciarPwa } from "./pwa.js?v=1";
import { normalizarWhatsapp, formatarWhatsapp, mascararWhatsapp, validarNascimento, perfilCompleto } from "./perfil-util.js?v=1";

const $ = (id) => document.getElementById(id);
const TELAS = ["carregando", "login", "cadastro", "recuperar", "verificar", "perfil", "app"];
const ROTAS_SEM_LOGIN = { "#/cadastro": "cadastro", "#/recuperar": "recuperar" };

let usuario = null;
let appMontado = false;
let perfil = null;          // documento usuarios/{uid}
let fotoCadastro = null;    // arquivo escolhido no cadastro (convertido depois que a conta existe)
let fotoPerfil;             // tela de perfil: undefined = sem mudança, null = remover, string = nova foto WebP
let cadastroPendente = null; // dados do cadastro esperando a conta ser criada
// Atalho do app instalado (ex.: /?esporte=corrida): abre o esporte direto depois do login
let esporteDoAtalho = new URLSearchParams(location.search).get("esporte");

/* =================== Telas =================== */

function mostrar(nome) {
    TELAS.forEach((t) => { $("tela-" + t).hidden = t !== nome; });
    document.body.dataset.tela = nome;
    const tela = $("tela-" + nome);
    tela.querySelectorAll(".msg").forEach((m) => { m.hidden = true; });
    const campo = tela.querySelector("input:not([type=checkbox])");
    if (campo && matchMedia("(min-width: 700px)").matches) campo.focus();
}

// Telas antes do login seguem o endereço (#/cadastro, #/recuperar), para o botão voltar funcionar
function rotear() {
    if (usuario) return;
    mostrar(ROTAS_SEM_LOGIN[location.hash] || "login");
}

function ir(nome) {
    const hash = nome === "login" ? "#/" : "#/" + nome;
    if (location.hash !== hash) location.hash = hash;
    else rotear();
}

let avisoTimer = 0;
export function aviso(texto) {
    const el = $("aviso");
    el.textContent = texto;
    el.hidden = false;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function mensagem(form, texto, tipo = "erro") {
    const m = form.closest(".auth-caixa").querySelector(".msg");
    m.textContent = texto;
    m.className = "msg " + tipo;
    m.hidden = !texto;
}

// Botão "carregando" enquanto o Firebase responde
async function ocupado(botao, tarefa) {
    const antes = botao.innerHTML;
    botao.disabled = true;
    botao.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Aguarde...';
    try { return await tarefa(); }
    finally { botao.disabled = false; botao.innerHTML = antes; }
}

const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/* =================== Formulários =================== */

function ligarFormularios() {
    document.querySelectorAll("[data-ir]").forEach((b) => b.addEventListener("click", () => ir(b.dataset.ir)));
    document.querySelectorAll("[data-sair]").forEach((b) => b.addEventListener("click", sairDaConta));
    document.querySelectorAll(".ver-senha").forEach((b) => b.addEventListener("click", () => {
        const input = b.parentElement.querySelector("input");
        const ver = input.type === "password";
        input.type = ver ? "text" : "password";
        b.innerHTML = ver ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
        b.setAttribute("aria-label", ver ? "Esconder senha" : "Mostrar senha");
    }));

    $("form-login").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const email = $("login-email").value.trim(), senha = $("login-senha").value;
        if (!emailValido(email)) return mensagem(f, "Digite um e-mail válido.");
        if (!senha) return mensagem(f, "Digite a sua senha.");
        try { await ocupado(f.querySelector("[type=submit]"), () => entrarComEmail(email, senha)); }
        catch (err) { mensagem(f, mensagemDeErro(err)); }
    });

    $("form-cadastro").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const nome = $("cad-nome").value.trim().replace(/\s+/g, " ");
        const email = $("cad-email").value.trim();
        const senha = $("cad-senha").value, senha2 = $("cad-senha2").value;
        const whatsapp = normalizarWhatsapp($("cad-whatsapp").value);
        const nascimento = $("cad-nascimento").value;
        if (nome.length < 2) return mensagem(f, "Digite o seu nome.");
        if (!emailValido(email)) return mensagem(f, "Digite um e-mail válido.");
        if (!whatsapp) return mensagem(f, "Digite um WhatsApp válido, com DDD. Ex.: (32) 99999-9999.");
        const errNasc = validarNascimento(nascimento);
        if (errNasc) return mensagem(f, errNasc);
        if (senha.length < 8 || !/[a-zA-Z]/.test(senha) || !/\d/.test(senha)) return mensagem(f, "A senha precisa ter pelo menos 8 caracteres, com letras e números.");
        if (senha !== senha2) return mensagem(f, "As senhas não são iguais.");
        if (!$("cad-aceite").checked) return mensagem(f, "Marque que você entendeu o aviso para continuar.");
        cadastroPendente = { nome, whatsapp, nascimento, arquivo: fotoCadastro };
        try {
            const user = await ocupado(f.querySelector("[type=submit]"), () => cadastrar(nome, email, senha));
            await gravarCadastro(user);
        } catch (err) { cadastroPendente = null; mensagem(f, mensagemDeErro(err)); }
    });

    $("form-recuperar").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const email = $("rec-email").value.trim();
        if (!emailValido(email)) return mensagem(f, "Digite um e-mail válido.");
        try {
            await ocupado(f.querySelector("[type=submit]"), () => enviarNovaSenha(email));
            // Mesma resposta exista ou não a conta (não revela quem tem cadastro)
            mensagem(f, "Pronto! Se existir uma conta com " + email + ", você vai receber um link para criar uma senha nova. Veja também o spam.", "ok");
        } catch (err) {
            if (err.code === "auth/user-not-found") mensagem(f, "Pronto! Se existir uma conta com " + email + ", você vai receber um link para criar uma senha nova. Veja também o spam.", "ok");
            else mensagem(f, mensagemDeErro(err));
        }
    });

    document.querySelectorAll("[data-provedor]").forEach((b) => b.addEventListener("click", async () => {
        const f = b.closest(".auth-caixa").querySelector("form");
        if (b.closest("#tela-cadastro") && !$("cad-aceite").checked) return mensagem(f, "Marque que você entendeu o aviso para continuar.");
        try { await ocupado(b, () => entrarComProvedor(b.dataset.provedor)); }
        catch (err) { const t = mensagemDeErro(err); if (t) mensagem(f, t); }
    }));

    $("verificar-pronto").addEventListener("click", async (e) => {
        const caixa = $("tela-verificar").querySelector(".msg");
        try {
            const u = await ocupado(e.currentTarget, recarregarUsuario);
            if (precisaConfirmarEmail(u)) { caixa.className = "msg erro"; caixa.textContent = "Ainda não aparece como confirmado. Toque no link do e-mail e tente de novo."; caixa.hidden = false; }
            else await abrirConta(u);
        } catch (err) { caixa.className = "msg erro"; caixa.textContent = mensagemDeErro(err); caixa.hidden = false; }
    });

    let esperaReenvio = 0;
    $("verificar-reenviar").addEventListener("click", async (e) => {
        const caixa = $("tela-verificar").querySelector(".msg");
        if (Date.now() < esperaReenvio) { caixa.className = "msg erro"; caixa.textContent = "Espere um minuto antes de pedir outro e-mail."; caixa.hidden = false; return; }
        try {
            await ocupado(e.currentTarget, reenviarConfirmacao);
            esperaReenvio = Date.now() + 60000;
            caixa.className = "msg ok"; caixa.textContent = "E-mail enviado de novo."; caixa.hidden = false;
        } catch (err) { caixa.className = "msg erro"; caixa.textContent = mensagemDeErro(err); caixa.hidden = false; }
    });

    // Foto no cadastro: só mostra a prévia (converte para WebP depois que a conta existe)
    $("cad-foto").addEventListener("change", () => {
        const arq = $("cad-foto").files[0];
        if (!arq) return;
        if (!/^image\//.test(arq.type)) return mensagem($("form-cadastro"), "Escolha um arquivo de imagem.");
        fotoCadastro = arq;
        $("cad-foto-previa").src = URL.createObjectURL(arq);
        $("cad-foto-previa").hidden = false;
        $("cad-foto-vazia").hidden = true;
    });
    ["cad-whatsapp", "perfil-whatsapp"].forEach((id) => $(id).addEventListener("input", (e) => { e.target.value = mascararWhatsapp(e.target.value); }));
    const hoje = new Date().toISOString().slice(0, 10);
    $("cad-nascimento").max = hoje;
    $("perfil-nascimento").max = hoje;

    // Tela de perfil
    $("perfil-foto").addEventListener("change", async () => {
        const arq = $("perfil-foto").files[0];
        $("perfil-foto").value = "";
        if (!arq) return;
        const rotulo = $("perfil-foto").previousElementSibling;
        rotulo.classList.add("carregando");
        try { fotoPerfil = await fotoDoArquivo(arq); mostrarFotoPerfil(fotoPerfil); }
        catch (err) { mensagem($("form-perfil"), err.message); }
        finally { rotulo.classList.remove("carregando"); }
    });
    $("perfil-foto-remover").addEventListener("click", () => { fotoPerfil = null; mostrarFotoPerfil(null); });
    $("perfil-voltar").addEventListener("click", () => mostrar("app"));
    $("menu-perfil").addEventListener("click", () => { $("menu").hidden = true; abrirPerfil(false); });
    $("form-perfil").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const nome = $("perfil-nome").value.trim().replace(/\s+/g, " ");
        const whatsapp = normalizarWhatsapp($("perfil-whatsapp").value);
        const nascimento = $("perfil-nascimento").value;
        if (nome.length < 2) return mensagem(f, "Digite o seu nome.");
        if (!whatsapp) return mensagem(f, "Digite um WhatsApp válido, com DDD. Ex.: (32) 99999-9999.");
        const errNasc = validarNascimento(nascimento);
        if (errNasc) return mensagem(f, errNasc);
        const foto = fotoPerfil === undefined ? perfil?.foto || null : fotoPerfil;
        try {
            perfil = await ocupado(f.querySelector("[type=submit]"), () => salvarPerfil(usuario, { nome, whatsapp, nascimento, foto }, perfil));
            entrarNoApp(usuario);
            aviso("Perfil salvo.");
        } catch (err) { mensagem(f, erroDoBanco(err)); }
    });

    // Menu do usuário (sair)
    $("menu-usuario").addEventListener("click", (e) => {
        e.stopPropagation();
        const aberto = $("menu").hidden;
        $("menu").hidden = !aberto;
        $("menu-usuario").setAttribute("aria-expanded", String(aberto));
    });
    document.addEventListener("click", (e) => { if (!e.target.closest("#menu")) { $("menu").hidden = true; $("menu-usuario").setAttribute("aria-expanded", "false"); } });
}

async function sairDaConta() {
    pararPostura();
    limparVandinho();
    await sair().catch(() => {});
    history.replaceState(null, "", location.pathname);
}

/* =================== Perfil =================== */

const erroDoBanco = (e) => (e?.code === "permission-denied"
    ? "O banco recusou os dados. Confira os campos (e se as regras do Firestore foram publicadas)."
    : e?.code === "unavailable" ? "Sem conexão com o banco. Confira a internet e tente de novo."
    : e?.message || "Não consegui salvar o perfil.");

// Logo depois de criar a conta com e-mail: converte a foto e grava o perfil
async function gravarCadastro(user) {
    const dados = cadastroPendente;
    cadastroPendente = null;
    if (!dados) return;
    let foto = null;
    if (dados.arquivo) foto = await fotoDoArquivo(dados.arquivo).catch(() => null);
    try { perfil = await salvarPerfil(user, { nome: dados.nome, whatsapp: dados.whatsapp, nascimento: dados.nascimento, foto }); }
    catch (e) { console.warn("perfil:", e); } // se falhar, a tela "Complete o seu perfil" pede de novo depois
}

function mostrarFotoPerfil(foto) {
    $("perfil-foto-previa").hidden = !foto;
    if (foto) $("perfil-foto-previa").src = foto;
    $("perfil-foto-vazia").hidden = !!foto;
    $("perfil-foto-remover").hidden = !foto;
    $("perfil-foto-txt").textContent = foto ? "Trocar foto" : "Escolher foto";
}

// completar = true: primeiro acesso (Google/Apple ou perfil incompleto). false: "Meu perfil"
async function abrirPerfil(completar) {
    const u = usuario;
    fotoPerfil = undefined;
    $("perfil-titulo").textContent = completar ? "Complete o seu perfil" : "Meu perfil";
    $("perfil-sub").textContent = completar ? "Só falta isso para começar a treinar com o Vandinho." : "Seus dados ficam guardados com segurança: só você vê.";
    $("perfil-voltar").hidden = completar;
    $("perfil-nome").value = perfil?.nome || u.displayName || "";
    $("perfil-email").value = u.email || "";
    $("perfil-whatsapp").value = perfil?.whatsapp ? formatarWhatsapp(perfil.whatsapp) : "";
    $("perfil-nascimento").value = perfil?.nascimento || "";
    mostrarFotoPerfil(perfil?.foto || null);
    mostrar("perfil");
    // Primeiro acesso pelo Google/Apple: já traz a foto da conta, se o provedor liberar
    if (completar && !perfil?.foto && u.photoURL) {
        const foto = await fotoDaUrl(u.photoURL);
        if (foto && fotoPerfil === undefined && document.body.dataset.tela === "perfil") { fotoPerfil = foto; mostrarFotoPerfil(foto); }
    }
}

/* =================== Depois do login =================== */

/* =================== Esportes =================== */

let esporteAtual = null;

function desenharEsportes() {
    $("esportes-grade").replaceChildren(...Object.entries(ESPORTES).map(([id, e]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "esporte" + (id === esporteAtual ? " ultimo" : "");
        b.dataset.esporte = id;
        b.innerHTML = `<span class="esporte-ico"><i class="fa-solid ${e.icone}"></i></span><strong></strong><small></small>`;
        b.querySelector("strong").textContent = e.nome;
        b.querySelector("small").textContent = e.resumo;
        b.addEventListener("click", () => irParaEsporte(id));
        return b;
    }));
}

function mostrarEsportes() {
    pararPostura();
    $("view-postura").hidden = true;
    $("view-esportes").hidden = false;
    definirContexto({ esporte: null, exercicio: null, resumo: null });
    desenharEsportes();
    desenharMeusVideos();
    window.scrollTo(0, 0);
}

function irParaEsporte(id) {
    esporteAtual = id;
    if (usuario) salvarEsporte(usuario.uid, id);
    $("view-esportes").hidden = true;
    $("view-postura").hidden = false;
    abrirEsporte(id);
    window.scrollTo(0, 0);
}

function entrarNoApp(u) {
    const nome = perfil?.nome || u.displayName || u.email?.split("@")[0] || "";
    $("usuario-foto").hidden = !perfil?.foto;
    if (perfil?.foto) $("usuario-foto").src = perfil.foto;
    $("usuario-inicial").hidden = !!perfil?.foto;
    $("usuario-inicial").textContent = (nome[0] || "?").toUpperCase();
    $("usuario-nome").textContent = nome;
    $("usuario-email").textContent = u.email || "";
    if (location.hash || location.search) history.replaceState(null, "", location.pathname);
    mostrar("app");
    iniciarVandinho({ nome });
    if (!appMontado) {
        appMontado = true;
        configurarPostura({ aviso, voltar: mostrarEsportes, nome: () => perfil?.nome || usuario?.displayName || "", atualizarVideos: desenharMeusVideos });
    }
    // Tela principal: escolha do esporte (o último usado fica marcado)
    lerEsporte(u.uid).then((e) => { if (!$("view-esportes").hidden) { esporteAtual = e; desenharEsportes(); } }).catch(() => {});
    mostrarEsportes();
    if (esporteDoAtalho && ESPORTES[esporteDoAtalho]) irParaEsporte(esporteDoAtalho);
    esporteDoAtalho = null;
}

// Depois do login (e do e-mail confirmado): carrega o perfil; se faltar algo, pede antes de entrar
async function abrirConta(u) {
    if (perfil && usuario?.uid === u.uid && perfilCompleto(perfil)) return entrarNoApp(u);
    mostrar("carregando");
    $("carregando-txt").textContent = "Carregando o seu perfil...";
    try { perfil = await carregarPerfil(u.uid); }
    catch (e) {
        console.warn("perfil:", e);
        perfil = null;
        aviso(erroDoBanco(e));
    }
    if (usuario?.uid !== u.uid) return; // saiu enquanto carregava
    if (perfilCompleto(perfil)) entrarNoApp(u);
    else abrirPerfil(true);
}

/* =================== Início =================== */

async function iniciar() {
    iniciarPwa();
    ligarFormularios();
    try {
        await iniciarFirebase();
    } catch (e) {
        console.error("Firebase:", e);
        $("carregando-txt").textContent = "Não consegui carregar o login. Confira a internet e recarregue a página.";
        return;
    }
    resultadoDoRedirecionamento().catch((e) => { const t = mensagemDeErro(e); if (t) aviso(t); });
    window.addEventListener("hashchange", rotear);
    aoMudarUsuario(async (u) => {
        usuario = u;
        if (!u) { perfil = null; pararPostura(); rotear(); return; }
        if (precisaConfirmarEmail(u)) {
            $("verificar-email").textContent = u.email;
            mostrar("verificar");
            return;
        }
        await abrirConta(u);
    });
}

iniciar();
