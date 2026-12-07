// Service worker do Vandinho (PWA).
// - Telas do app: rede primeiro; sem internet, abre a última versão guardada.
// - Arquivos do app (/assets): responde do cache e atualiza em segundo plano.
// - Bibliotecas com versão fixa (Firebase 13.4.0, MediaPipe 0.10.14 e o modelo, Font Awesome):
//   ficam no cache depois do primeiro uso, então a câmera abre mais rápido.
// - Nunca mexe em /api, login, banco de dados nem nos vídeos salvos.
//
// Este arquivo é o modelo: quem entrega /sw.js é a função api/sw.js, que troca VERSAO
// por uma impressão digital dos arquivos do app e ESSENCIAIS pela lista atual de
// arquivos. Assim, toda publicação que muda o app vira uma versão nova sozinha.

const VERSAO = "dev";
const CACHE_APP = "vandinho-app-" + VERSAO;
const CACHE_LIBS = "vandinho-libs-v1";

const ESSENCIAIS = [
    "/",
    "/manifest.webmanifest",
    "/assets/css/app.css?v=4",
    "/assets/js/app.js?v=4",
    "/assets/js/pwa.js?v=1",
    "/assets/js/firebase.js?v=3",
    "/assets/js/vandinho.js?v=3",
    "/assets/js/postura.js?v=3",
    "/assets/js/postura-regras.js?v=2",
    "/assets/js/perfil.js?v=2",
    "/assets/js/perfil-util.js?v=1",
    "/assets/js/esportes.js?v=1",
    "/assets/js/relatorio.js?v=1",
    "/assets/js/pdf.js?v=1",
    "/assets/img/vandinho.svg",
    "/assets/img/favicon.svg",
    "/assets/img/icones/icone-192.png",
    "/assets/img/icones/apple-touch-icon.png"
];

// Bibliotecas externas com versão no endereço (não mudam)
const LIBS = [
    /^https:\/\/www\.gstatic\.com\/firebasejs\/13\.4\.0\//,
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision@0\.10\.14\//,
    /^https:\/\/storage\.googleapis\.com\/mediapipe-models\//,
    /^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/6\.5\.2\//
];

self.addEventListener("install", (e) => {
    e.waitUntil((async () => {
        const cache = await caches.open(CACHE_APP);
        // Um por um: se algum falhar, os outros ficam guardados mesmo assim
        await Promise.all(ESSENCIAIS.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => {})));
    })());
});

self.addEventListener("activate", (e) => {
    e.waitUntil((async () => {
        const nomes = await caches.keys();
        await Promise.all(nomes.filter((n) => n.startsWith("vandinho-app-") && n !== CACHE_APP).map((n) => caches.delete(n)));
        if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
        await self.clients.claim();
    })());
});

// O app pede para a versão nova assumir (botão "Atualizar")
self.addEventListener("message", (e) => {
    if (e.data === "atualizar") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET" || req.headers.has("range")) return;
    const url = new URL(req.url);

    if (url.origin === self.location.origin) {
        if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;
        if (req.mode === "navigate") return e.respondWith(tela(e));
        if (url.pathname.startsWith("/assets/") || url.pathname === "/manifest.webmanifest") return e.respondWith(doCacheEAtualiza(e, req));
        return;
    }
    if (LIBS.some((r) => r.test(req.url))) e.respondWith(biblioteca(req));
});

async function tela(e) {
    try {
        const pre = await e.preloadResponse;
        const resp = pre || await fetch(e.request);
        if (resp.ok) {
            const copia = resp.clone();
            caches.open(CACHE_APP).then((c) => c.put("/", copia)).catch(() => {});
        }
        return resp;
    } catch {
        const guardada = await caches.match("/", { cacheName: CACHE_APP }) || await caches.match("/");
        return guardada || new Response(
            "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Vandinho</title>" +
            "<body style='font-family:system-ui;background:#0b0d12;color:#f3f4f6;display:grid;place-items:center;min-height:100vh;text-align:center'>" +
            "<div><h1>Sem internet</h1><p>Conecte-se e abra o Vandinho de novo.</p></div>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
    }
}

async function doCacheEAtualiza(e, req) {
    const cache = await caches.open(CACHE_APP);
    const guardada = await cache.match(req);
    const daRede = fetch(req).then((resp) => {
        if (resp.ok) cache.put(req, resp.clone()).catch(() => {});
        return resp;
    });
    if (guardada) {
        e.waitUntil(daRede.catch(() => {}));
        return guardada;
    }
    return daRede;
}

async function biblioteca(req) {
    const cache = await caches.open(CACHE_LIBS);
    const guardada = await cache.match(req);
    if (guardada) return guardada;
    const resp = await fetch(req);
    // Só guarda respostas completas e legíveis (CORS); as opacas passam direto
    if (resp.ok && resp.type !== "opaque") cache.put(req, resp.clone()).catch(() => {});
    return resp;
}
