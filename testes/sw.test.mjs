// Service worker do PWA: versão automática e lista de arquivos guardados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, appendFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import handler, { montarServiceWorker } from "../api/sw.js";

const RAIZ = process.cwd();

test("lista os arquivos do app com o ?v= de cada módulo", () => {
    const { essenciais, codigo, versao } = montarServiceWorker(RAIZ);
    assert.match(versao, /^[0-9a-f]{16}$/);
    for (const u of ["/", "/manifest.webmanifest", "/assets/js/pwa.js?v=1", "/assets/js/pdf.js?v=1", "/assets/img/vandinho.svg"]) {
        assert.ok(essenciais.includes(u), "faltou " + u);
    }
    const modulos = readdirSync(join(RAIZ, "assets/js")).filter((f) => f.endsWith(".js"));
    for (const m of modulos) assert.ok(essenciais.some((u) => u.startsWith("/assets/js/" + m + "?")), "módulo fora da lista: " + m);
    assert.ok(codigo.includes(`const VERSAO = "${versao}";`));
    assert.ok(!codigo.includes('const VERSAO = "dev"'));
    new Function(codigo.replace(/self\./g, "globalThis.")); // continua sendo JavaScript válido
});

test("a versão muda quando qualquer arquivo do app muda", () => {
    const copia = mkdtempSync(join(tmpdir(), "vd-sw-"));
    try {
        for (const a of ["index.html", "manifest.webmanifest", "assets", "api"]) cpSync(join(RAIZ, a), join(copia, a), { recursive: true });
        const antes = montarServiceWorker(copia).versao;
        assert.equal(montarServiceWorker(copia).versao, antes);
        appendFileSync(join(copia, "assets/css/app.css"), "\n/* mudança */\n");
        assert.notEqual(montarServiceWorker(copia).versao, antes);
    } finally {
        rmSync(copia, { recursive: true, force: true });
    }
});

test("GET /sw.js responde JavaScript sem cache e 304 quando não mudou", () => {
    const resposta = () => {
        const r = { status: 0, cabecalhos: {}, corpo: "" };
        r.setHeader = (k, v) => { r.cabecalhos[k.toLowerCase()] = v; return r; };
        r.status = (s) => { r.codigo = s; return r; };
        r.send = (c) => { r.corpo = c; return r; };
        r.end = (c = "") => { r.corpo = c; return r; };
        return r;
    };
    const r1 = resposta();
    handler({ headers: {} }, r1);
    assert.equal(r1.codigo, 200);
    assert.match(r1.cabecalhos["content-type"], /javascript/);
    assert.match(r1.cabecalhos["cache-control"], /no-cache/);
    assert.equal(r1.cabecalhos["service-worker-allowed"], "/");
    assert.ok(r1.corpo.includes("addEventListener(\"fetch\""));
    const r2 = resposta();
    handler({ headers: { "if-none-match": r1.cabecalhos.etag } }, r2);
    assert.equal(r2.codigo, 304);
});
