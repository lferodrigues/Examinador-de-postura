// Firebase: Authentication (e-mail e senha, Google, Apple) e Analytics.
// A configuração abaixo é PÚBLICA (o Firebase foi feito para ela ficar no navegador); a proteção vem dos
// "Domínios autorizados" do Authentication e, para a IA, da conferência do login em api/vandinho.js.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
    getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile,
    sendEmailVerification, sendPasswordResetEmail, signInWithPopup, signInWithRedirect, getRedirectResult,
    GoogleAuthProvider, OAuthProvider, signOut, browserLocalPersistence, setPersistence
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// Projeto Firebase: vandinho-personal-trainner-ia
// databaseURL: endereço do Realtime Database (aparece no topo da página do banco no console).
// Se o seu banco foi criado em outra região, o endereço termina em ".firebasedatabase.app": troque aqui.
export const FIREBASE_CONFIG = {
    databaseURL: "https://vandinho-personal-trainner-ia-default-rtdb.firebaseio.com",
    apiKey: "AIzaSyBNke_PEIspAvpJWAfG75PQbe1ROY3iLiI",
    authDomain: "vandinho-personal-trainner-ia.firebaseapp.com",
    projectId: "vandinho-personal-trainner-ia",
    storageBucket: "vandinho-personal-trainner-ia.firebasestorage.app",
    messagingSenderId: "289866903816",
    appId: "1:289866903816:web:535eca9d2b1551f9ebfcbd",
    measurementId: "G-CYBKKGLWCX"
};

let auth = null;
let app = null;
export const appFirebase = () => app;

export async function iniciarFirebase() {
    app = initializeApp(FIREBASE_CONFIG);
    auth = getAuth(app);
    auth.languageCode = "pt-BR"; // e-mails de confirmação e de nova senha em português
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    // Analytics carrega depois, sem atrasar a tela de login (e só onde o navegador permite)
    setTimeout(async () => {
        try {
            const { getAnalytics, isSupported } = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js");
            if (await isSupported()) getAnalytics(app);
        } catch { /* sem Analytics: o app funciona igual */ }
    }, 2000);
    return auth;
}

export const usuarioAtual = () => auth?.currentUser || null;
export const aoMudarUsuario = (cb) => onAuthStateChanged(auth, cb);
export const entrarComEmail = (email, senha) => signInWithEmailAndPassword(auth, email, senha);
export const sair = () => signOut(auth);
export const enviarNovaSenha = (email) => sendPasswordResetEmail(auth, email);
export const reenviarConfirmacao = () => sendEmailVerification(auth.currentUser);
export const resultadoDoRedirecionamento = () => getRedirectResult(auth);

export async function cadastrar(nome, email, senha) {
    const { user } = await createUserWithEmailAndPassword(auth, email, senha);
    await updateProfile(user, { displayName: nome });
    await sendEmailVerification(user);
    return user;
}

// Recarrega o usuário (ex.: depois de clicar no link de confirmação do e-mail)
export async function recarregarUsuario() {
    await auth.currentUser?.reload();
    await auth.currentUser?.getIdToken(true);
    return auth.currentUser;
}

// Google ou Apple: janela (popup); se o navegador bloquear, vai pela página do provedor (redirect)
export async function entrarComProvedor(nome) {
    let provedor;
    if (nome === "apple") {
        provedor = new OAuthProvider("apple.com");
        provedor.addScope("email");
        provedor.addScope("name");
        provedor.setCustomParameters({ locale: "pt_BR" });
    } else {
        provedor = new GoogleAuthProvider();
        provedor.setCustomParameters({ prompt: "select_account" });
    }
    try {
        return await signInWithPopup(auth, provedor);
    } catch (e) {
        if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
            return signInWithRedirect(auth, provedor);
        }
        throw e;
    }
}

// Quem entrou com e-mail e senha precisa confirmar o e-mail; Google e Apple já vêm confirmados
export function precisaConfirmarEmail(user) {
    if (!user || user.emailVerified) return false;
    return user.providerData.every((p) => p.providerId === "password");
}

// Mensagens do Firebase em português
export function mensagemDeErro(e) {
    const c = e?.code || "";
    const m = {
        "auth/invalid-email": "E-mail inválido.",
        "auth/missing-email": "Digite o seu e-mail.",
        "auth/missing-password": "Digite a sua senha.",
        "auth/invalid-credential": "E-mail ou senha incorretos.",
        "auth/wrong-password": "E-mail ou senha incorretos.",
        "auth/user-not-found": "E-mail ou senha incorretos.",
        "auth/user-disabled": "Esta conta foi desativada.",
        "auth/email-already-in-use": "Já existe uma conta com este e-mail. Entre ou recupere a senha.",
        "auth/weak-password": "Senha fraca: use pelo menos 8 caracteres, com letras e números.",
        "auth/password-does-not-meet-requirements": "A senha não atende às regras de segurança: use letras maiúsculas, minúsculas e números.",
        "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos e tente de novo.",
        "auth/network-request-failed": "Sem conexão. Confira a internet e tente de novo.",
        "auth/popup-closed-by-user": "A janela de login foi fechada antes de terminar.",
        "auth/cancelled-popup-request": "",
        "auth/account-exists-with-different-credential": "Este e-mail já está cadastrado com outro jeito de entrar (Google, Apple ou senha). Entre pelo jeito que você usou antes.",
        "auth/operation-not-allowed": "Este jeito de entrar ainda não foi ativado no Firebase.",
        "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase (Authentication > Configurações > Domínios autorizados).",
        "auth/invalid-action-code": "O link expirou ou já foi usado. Peça outro."
    };
    return c in m ? m[c] : "Não deu certo: " + (e?.message || "erro desconhecido").replace(/^Firebase: /, "");
}
