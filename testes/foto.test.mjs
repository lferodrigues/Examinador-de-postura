// api/foto.js com o Firebase e o sharp simulados (o sharp de verdade é instalado pela Vercel).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";

const pasta = new URL("../node_modules/sharp/", import.meta.url);
const criado = !existsSync(pasta);
if (criado) {
    mkdirSync(pasta, { recursive: true });
    writeFileSync(new URL("package.json", pasta), '{"name":"sharp","type":"module","main":"index.js"}');
    writeFileSync(new URL("index.js", pasta), `export default function sharp(buf) {
        const cadeia = { passos: [], rotate() { this.passos.push("rotate"); return this; }, resize(w, h, o) { this.passos.push("resize " + w + "x" + h + " " + o.fit); return this; },
            webp(o) { this.passos.push("webp " + o.quality); return this; }, async toBuffer() { globalThis.__passos = this.passos; return Buffer.from("RIFFxxxxWEBP"); } };
        if (buf.toString() === "ruim") throw new Error("formato");
        return cadeia;
    }`);
}
after(() => { if (criado) rmSync(new URL("../node_modules/", import.meta.url), { recursive: true, force: true }); });

globalThis.fetch = async (url, op) => ({ ok: JSON.parse(op.body).idToken === "ok", json: async () => ({ users: [{ localId: "u1" }] }) });
const { default: handler } = await import("../api/foto.js");
const chamar = (body, token = "ok") => new Promise((ok) => {
    const res = { setHeader() {}, status(c) { this.c = c; return this; }, json(d) { ok({ c: this.c, d }); } };
    handler({ method: "POST", headers: { authorization: "Bearer " + token }, body }, res);
});
const jpeg = "data:image/jpeg;base64," + Buffer.from("imagem").toString("base64");

test("converte para WebP 256 × 256 respeitando a orientação", async () => {
    const r = await chamar({ imagem: jpeg });
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.equal(r.d.foto, "data:image/webp;base64," + Buffer.from("RIFFxxxxWEBP").toString("base64"));
    assert.deepEqual(globalThis.__passos, ["rotate", "resize 256x256 cover", "webp 80"]);
});
test("recusa sem login, sem imagem e imagem que não abre", async () => {
    assert.equal((await chamar({ imagem: jpeg }, "x")).c, 401);
    assert.equal((await chamar({ imagem: "data:text/plain;base64,AAAA" })).c, 400);
    assert.equal((await chamar({ imagem: "data:image/png;base64," + Buffer.from("ruim").toString("base64") })).c, 422);
});
