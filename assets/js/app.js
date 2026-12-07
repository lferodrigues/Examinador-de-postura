// Entrada do app: login (e-mail e senha, Google, Apple), cadastro, recuperação de senha,
// confirmação de e-mail e, depois do login, o Vandinho ao vivo (câmera) com o chat.
import {
    iniciarFirebase, aoMudarUsuario, entrarComEmail, cadastrar, enviarNovaSenha, entrarComProvedor, reenviarConfirmacao,
    recarregarUsuario, precisaConfirmarEmail, mensagemDeErro, sair, resultadoDoRedirecionamento
} from "./firebase.js?v=1";
import { iniciarVandinho, limparVandinho } from "./vandinho.js?v=1";
import { configurarPostura, pararPostura } from "./postura.js?v=1";

const $ = (id) => document.getElementById(id);
const TELAS = ["carregando", "login", "cadastro", "recuperar", "verificar", "app"];
const ROTAS_SEM_LOGIN = { "#/cadastro": "cadastro", "#/recuperar": "recuperar" };

let usuario = null;
let appMontado = false;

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
        if (nome.length < 2) return mensagem(f, "Digite o seu nome.");
        if (!emailValido(email)) return mensagem(f, "Digite um e-mail válido.");
        if (senha.length < 8 || !/[a-zA-Z]/.test(senha) || !/\d/.test(senha)) return mensagem(f, "A senha precisa ter pelo menos 8 caracteres, com letras e números.");
        if (senha !== senha2) return mensagem(f, "As senhas não são iguais.");
        if (!$("cad-aceite").checked) return mensagem(f, "Marque que você entendeu o aviso para continuar.");
        try { await ocupado(f.querySelector("[type=submit]"), () => cadastrar(nome, email, senha)); }
        catch (err) { mensagem(f, mensagemDeErro(err)); }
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
            else entrarNoApp(u);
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

/* =================== Depois do login =================== */

function entrarNoApp(u) {
    const nome = u.displayName || u.email?.split("@")[0] || "";
    $("usuario-inicial").textContent = (nome[0] || "?").toUpperCase();
    $("usuario-nome").textContent = nome;
    $("usuario-email").textContent = u.email || "";
    if (location.hash) history.replaceState(null, "", location.pathname);
    mostrar("app");
    iniciarVandinho({ nome });
    if (!appMontado) { appMontado = true; configurarPostura({ aviso }); }
}

/* =================== Início =================== */

async function iniciar() {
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
    aoMudarUsuario((u) => {
        usuario = u;
        if (!u) { pararPostura(); rotear(); return; }
        if (precisaConfirmarEmail(u)) {
            $("verificar-email").textContent = u.email;
            mostrar("verificar");
            return;
        }
        entrarNoApp(u);
    });
}

iniciar();
