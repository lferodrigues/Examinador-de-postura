// PWA: registra o service worker, mostra "Instalar o app" (Android/desktop: botão do
// navegador; iPhone: como adicionar à Tela de Início) e avisa quando há versão nova.

const $ = (id) => document.getElementById(id);
const CHAVE_DISPENSA = "vd-pwa-dispensado";
const DIAS_DISPENSA = 14;

let pedidoInstalacao = null;

export function estaInstalado() {
    return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function ehIphone() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function dispensado() {
    try { return Date.now() - Number(localStorage.getItem(CHAVE_DISPENSA) || 0) < DIAS_DISPENSA * 864e5; } catch { return false; }
}

function atualizarCartoes() {
    const modo = estaInstalado() ? "" : pedidoInstalacao ? "botao" : ehIphone() ? "iphone" : "";
    document.body.dataset.pwa = modo;
    const mostrar = !!modo && !dispensado();
    document.querySelectorAll(".pwa-cartao").forEach((c) => { c.hidden = !mostrar; });
    const menu = $("menu-instalar");
    if (menu) menu.hidden = !modo;
}

async function instalar() {
    if (pedidoInstalacao) {
        const p = pedidoInstalacao;
        pedidoInstalacao = null;
        p.prompt();
        await p.userChoice.catch(() => {});
        atualizarCartoes();
        return;
    }
    if (ehIphone()) {
        document.querySelectorAll(".pwa-cartao").forEach((c) => { c.hidden = false; });
        document.querySelector(".pwa-cartao:not([hidden])")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}

function mostrarAtualizacao(reg) {
    const barra = $("pwa-atualizar");
    if (!barra || !reg.waiting) return;
    barra.hidden = false;
    $("pwa-atualizar-btn").onclick = () => {
        barra.hidden = true;
        reg.waiting?.postMessage("atualizar");
    };
}

async function registrar() {
    if (!("serviceWorker" in navigator) || !isSecureContext) return;
    const tinhaControle = !!navigator.serviceWorker.controller;
    let recarregando = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        // Só recarrega quando a pessoa pediu (botão Atualizar), nunca no primeiro acesso
        if (!tinhaControle || recarregando) return;
        recarregando = true;
        location.reload();
    });
    try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        if (reg.waiting && navigator.serviceWorker.controller) mostrarAtualizacao(reg);
        reg.addEventListener("updatefound", () => {
            const novo = reg.installing;
            novo?.addEventListener("statechange", () => {
                if (novo.state === "installed" && navigator.serviceWorker.controller) mostrarAtualizacao(reg);
            });
        });
        // Procura versão nova ao voltar para o app
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") reg.update().catch(() => {});
        });
    } catch (e) {
        console.warn("service worker:", e);
    }
}

export function iniciarPwa() {
    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        pedidoInstalacao = e;
        atualizarCartoes();
    });
    window.addEventListener("appinstalled", () => {
        pedidoInstalacao = null;
        atualizarCartoes();
    });
    document.querySelectorAll("[data-pwa-instalar]").forEach((b) => b.addEventListener("click", instalar));
    document.querySelectorAll("[data-pwa-fechar]").forEach((b) => b.addEventListener("click", () => {
        try { localStorage.setItem(CHAVE_DISPENSA, String(Date.now())); } catch { /* sem armazenamento */ }
        atualizarCartoes();
    }));
    atualizarCartoes();
    if (document.readyState === "complete") registrar();
    else window.addEventListener("load", registrar, { once: true });
}
