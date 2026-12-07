// GET /sw.js (via rewrite em vercel.json) — entrega o service worker do PWA.
// A versão é uma impressão digital (SHA-256) de todos os arquivos do app: se qualquer
// arquivo mudar numa publicação, o sw.js muda, o navegador instala a versão nova e o
// app mostra "Nova versão do Vandinho → Atualizar". A lista de arquivos guardados
// (ESSENCIAIS) também é montada sozinha, lendo o index.html e os import dos módulos.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));

function raizDoProjeto() {
    for (const r of [process.cwd(), join(AQUI, "..")]) if (existsSync(join(r, "index.html"))) return r;
    return process.cwd();
}

function arquivosDe(pasta, raiz) {
    const lista = [];
    for (const nome of readdirSync(pasta).sort()) {
        const caminho = join(pasta, nome);
        if (statSync(caminho).isDirectory()) lista.push(...arquivosDe(caminho, raiz));
        else lista.push(caminho.slice(raiz.length).split("\\").join("/"));
    }
    return lista;
}

// "./assets/js/app.js?v=4" a partir de "/" → "/assets/js/app.js?v=4"
function resolver(base, rel) {
    const [caminho, busca] = rel.split("?");
    const absoluto = posix.normalize(posix.join(posix.dirname(base), caminho));
    return absoluto + (busca ? "?" + busca : "");
}

export function listaEssenciais(raiz) {
    const html = readFileSync(join(raiz, "index.html"), "utf8");
    const lista = new Set(["/", "/manifest.webmanifest"]);
    const fila = [];
    for (const m of html.matchAll(/(?:href|src)="(\.?\/assets\/[^"]+)"/g)) {
        const url = resolver("/index.html", m[1]);
        lista.add(url);
        if (/\.js(\?|$)/.test(url)) fila.push(url);
    }
    // Segue os import dos módulos (com o ?v= de cada um, como o navegador pede)
    const vistos = new Set();
    while (fila.length) {
        const url = fila.shift();
        const arquivo = url.split("?")[0];
        if (vistos.has(url) || !existsSync(join(raiz, arquivo))) continue;
        vistos.add(url);
        const codigo = readFileSync(join(raiz, arquivo), "utf8");
        for (const m of codigo.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
            const dep = resolver(arquivo, m[1]);
            if (!lista.has(dep)) { lista.add(dep); fila.push(dep); }
        }
    }
    return [...lista];
}

export function versaoDoApp(raiz) {
    const h = createHash("sha256");
    const arquivos = ["/index.html", "/manifest.webmanifest", "/api/_sw-base.js", ...arquivosDe(join(raiz, "assets"), raiz)];
    for (const a of arquivos) {
        h.update(a + "\0");
        h.update(readFileSync(join(raiz, a)));
    }
    return h.digest("hex").slice(0, 16);
}

export function montarServiceWorker(raiz = raizDoProjeto()) {
    const base = readFileSync(join(raiz, "api", "_sw-base.js"), "utf8");
    const versao = versaoDoApp(raiz);
    const essenciais = listaEssenciais(raiz);
    const codigo = base
        .replace(/const VERSAO = "[^"]*";/, `const VERSAO = ${JSON.stringify(versao)};`)
        .replace(/const ESSENCIAIS = \[[\s\S]*?\n\];/, `const ESSENCIAIS = ${JSON.stringify(essenciais, null, 4)};`);
    return { codigo, versao, essenciais };
}

let pronto = null; // os arquivos não mudam enquanto a função está no ar

export default function handler(req, res) {
    try {
        pronto ||= montarServiceWorker();
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, max-age=0, must-revalidate");
        res.setHeader("Service-Worker-Allowed", "/");
        res.setHeader("ETag", `"${pronto.versao}"`);
        if (req.headers["if-none-match"] === `"${pronto.versao}"`) return res.status(304).end();
        res.status(200).send(pronto.codigo);
    } catch (e) {
        console.error("sw:", e);
        res.status(500).setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("// erro ao montar o service worker");
    }
}
