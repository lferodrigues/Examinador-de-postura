// api/video.js e api/limpeza.js com o login e o Vercel Blob simulados.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";

const pasta = new URL("../node_modules/@vercel/blob/", import.meta.url);
const criado = !existsSync(pasta);
if (criado) {
    mkdirSync(pasta, { recursive: true });
    writeFileSync(new URL("package.json", pasta), '{"name":"@vercel/blob","type":"module","main":"index.js"}');
    writeFileSync(new URL("index.js", pasta), `
        export const chamadas = (globalThis.__blob = { put: [], del: [] });
        export async function put(caminho, corpo, op) { chamadas.put.push({ caminho, tamanho: corpo.length, op }); return { url: "https://abc.public.blob.vercel-storage.com/" + caminho.replace(/(\\.\\w+)$/, "-XyZ$1") }; }
        export async function del(url) { chamadas.del.push(url); }
        export async function list({ cursor }) {
            const velho = new Date(Date.now() - 31 * 86400000), novo = new Date();
            if (!cursor) return { blobs: [{ url: "u1", uploadedAt: velho }, { url: "u2", uploadedAt: novo }], hasMore: true, cursor: "c2" };
            return { blobs: [{ url: "u3", uploadedAt: velho }], hasMore: false };
        }`);
}
after(() => { if (criado) rmSync(new URL("../node_modules/@vercel/", import.meta.url), { recursive: true, force: true }); });

globalThis.fetch = async (url, op) => {
    const t = JSON.parse(op.body).idToken;
    const u = { ok: { localId: "u1", email: "a@x.com", emailVerified: true }, nv: { localId: "u2", emailVerified: false, providerUserInfo: [{ providerId: "password" }] } }[t];
    return { ok: !!u, json: async () => ({ users: u ? [u] : [] }) };
};
const { default: video } = await import("../api/video.js");
const { default: limpeza } = await import("../api/limpeza.js");
const chamar = (fn, req) => new Promise((ok) => {
    const res = { setHeader() {}, status(c) { this.c = c; return this; }, json(d) { ok({ c: this.c, d }); } };
    fn({ query: {}, ...req, headers: { authorization: "Bearer ok", ...(req.headers || {}) } }, res);
});
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(100)]);
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100)]);
const pdf = Buffer.from("%PDF-1.4\n...");

test("guarda vídeo e PDF por 30 dias na pasta da pessoa", async () => {
    let r = await chamar(video, { method: "POST", headers: { "x-formato": "video/mp4" }, body: mp4 });
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.match(r.d.url, /^https:\/\/abc\.public\.blob\.vercel-storage\.com\/videos\/u1\/\d+-XyZ\.mp4$/);
    const p = globalThis.__blob.put.at(-1);
    assert.equal(p.op.ttlDays, 30);
    assert.equal(p.op.access, "public");
    assert.equal(p.op.addRandomSuffix, true);
    assert.ok(r.d.expiraEm > Date.now() + 29 * 86400000);
    assert.equal((await chamar(video, { method: "POST", headers: { "x-formato": "video/webm" }, body: webm })).c, 200);
    assert.equal((await chamar(video, { method: "POST", headers: { "x-formato": "application/pdf" }, body: pdf })).c, 200);
});
test("recusa formato errado, arquivo falso, grande demais, sem login e e-mail não confirmado", async () => {
    assert.equal((await chamar(video, { method: "POST", headers: { "x-formato": "image/png" }, body: mp4 })).c, 415);
    assert.equal((await chamar(video, { method: "POST", headers: { "x-formato": "video/mp4" }, body: pdf })).c, 415);
    assert.equal((await chamar(video, { method: "POST", headers: { "x-formato": "video/mp4" }, body: Buffer.alloc(5 * 1024 * 1024) })).c, 413);
    assert.equal((await chamar(video, { method: "POST", headers: { authorization: "Bearer x", "x-formato": "video/mp4" }, body: mp4 })).c, 401);
    assert.equal((await chamar(video, { method: "POST", headers: { authorization: "Bearer nv", "x-formato": "video/mp4" }, body: mp4 })).c, 403);
});
test("apaga só arquivos da própria pessoa", async () => {
    const meu = "https://abc.public.blob.vercel-storage.com/videos/u1/1-XyZ.mp4";
    assert.equal((await chamar(video, { method: "DELETE", query: { url: meu } })).c, 200);
    assert.equal(globalThis.__blob.del.at(-1), meu);
    assert.equal((await chamar(video, { method: "DELETE", query: { url: "https://abc.public.blob.vercel-storage.com/videos/u9/1.mp4" } })).c, 403);
    assert.equal((await chamar(video, { method: "DELETE", query: { url: "https://evil.com/videos/u1/1.mp4" } })).c, 403);
});
test("limpeza diária apaga o que passou de 30 dias e exige o CRON_SECRET", async () => {
    process.env.CRON_SECRET = "s3";
    assert.equal((await chamar(limpeza, { headers: { authorization: "Bearer errado" } })).c, 401);
    globalThis.__blob.del.length = 0;
    const r = await chamar(limpeza, { headers: { authorization: "Bearer s3" } });
    assert.equal(r.c, 200);
    assert.deepEqual(r.d, { vistos: 3, apagados: 2 });
    assert.deepEqual(globalThis.__blob.del.flat(), ["u1", "u3"]);
});
