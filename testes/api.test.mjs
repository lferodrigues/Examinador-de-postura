// Testes da função api/vandinho.js com o Firebase e a IA simulados (sem internet).
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FIREBASE_API_KEY = "chave-firebase";
process.env.IA_URL = "https://ia.exemplo/v1";
process.env.IA_CHAVE = "k";
process.env.IA_MODELO = "openai/gpt-oss-20b";
process.env.IA_LIMITE_DIA = "5";

const usuarios = {
    "tok-ana": { localId: "u1", email: "ana@x.com", displayName: "Ana Souza", emailVerified: true, providerUserInfo: [{ providerId: "password" }] },
    "tok-bob": { localId: "u2", email: "bob@x.com", displayName: "Bob", emailVerified: false, providerUserInfo: [{ providerId: "password" }] },
    "tok-apple": { localId: "u3", email: "x@privaterelay.appleid.com", emailVerified: false, providerUserInfo: [{ providerId: "apple.com" }] }
};
let enviadoIA = null, chamadasRegra = 0, respostaRegra = [];
globalThis.fetch = async (url, op = {}) => {
    url = String(url);
    const json = (d, status = 200) => ({ ok: status < 300, status, json: async () => d });
    if (url.includes("accounts:lookup?key=chave-firebase")) {
        const u = usuarios[JSON.parse(op.body).idToken];
        return u ? json({ users: [u] }) : json({ error: {} }, 400);
    }
    if (url === "https://ia.exemplo/v1/chat/completions") {
        enviadoIA = JSON.parse(op.body);
        if (/biomecânica/.test(enviadoIA.messages[0].content)) { chamadasRegra++; return json({ choices: [{ message: { content: respostaRegra.shift() } }] }); }
        return json({ choices: [{ message: { content: "<think>x</think>**Boa, Ana!** Desça mais." } }] });
    }
    throw new Error("fetch inesperado " + url);
};
const { default: handler } = await import("../api/vandinho.js");

function chamar(body, token = "tok-ana") {
    return new Promise((ok) => {
        const res = { setHeader() {}, status(c) { this.c = c; return this; }, json(d) { ok({ c: this.c, d }); } };
        handler({ method: "POST", headers: { authorization: "Bearer " + token }, body }, res);
    });
}

test("responde com o Vandinho, limpa o texto e manda o resumo e o exercício", async () => {
    const r = await chamar({ resumo: { exercicio: "Agachamento", repeticoes: 5 }, analisarSerie: true, exercicio: { nome: "Agachamento" } });
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.equal(r.d.resposta, "Boa, Ana! Desça mais.");
    const sistema = enviadoIA.messages[0].content;
    assert.match(sistema, /Vandinho/);
    assert.match(sistema, /Ana\./);
    assert.match(sistema, /"repeticoes":5/);
    assert.match(sistema, /Exercício em foco: Agachamento/);
    assert.equal(enviadoIA.reasoning_effort, "low");
    assert.equal(enviadoIA.include_reasoning, false);
});

test("e-mail não confirmado é recusado; Apple entra sem confirmação", async () => {
    assert.equal((await chamar({ pergunta: "oi" }, "tok-bob")).c, 403);
    assert.equal((await chamar({ pergunta: "oi" }, "tok-apple")).c, 200);
    assert.equal((await chamar({ pergunta: "oi" }, "tok-invalido")).c, 401);
});

test("EMAILS_PERMITIDOS restringe quem usa", async () => {
    process.env.EMAILS_PERMITIDOS = "@empresa.com, ana@x.com";
    assert.equal((await chamar({ pergunta: "oi" })).c, 200);
    assert.equal((await chamar({ pergunta: "oi" }, "tok-apple")).c, 403);
    delete process.env.EMAILS_PERMITIDOS;
});

test("regra do exercício: valida, tenta de novo e reaproveita", async () => {
    respostaRegra = [
        "não sei",
        '{"tipo":"reps","vista":"lateral","dica":"Celular de lado","movimento":{"medida":"angulo_cotovelo","inicio":165,"fim":80},' +
        '"checagens":[{"medida":"corpo_reto","min":160,"fase":"sempre","texto":"Corpo reto"},{"medida":"joelhos_para_dentro","min":0.8,"texto":"so de frente"},{"medida":"inventada","max":3,"texto":"x"}]}'
    ];
    let r = await chamar({ acao: "regra", exercicio: { nome: "Supino Reto" } }, "tok-apple");
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.equal(chamadasRegra, 2);
    assert.deepEqual(r.d.regra.movimento, { medida: "angulo_cotovelo", inicio: 165, fim: 80 });
    assert.equal(r.d.regra.checagens.length, 1);
    r = await chamar({ acao: "regra", exercicio: { nome: "supino reto" } }, "tok-apple");
    assert.equal(r.c, 200);
    assert.equal(chamadasRegra, 2, "da 2ª vez vem guardada");
    respostaRegra = ['{"erro":"nao_e_exercicio"}'];
    r = await chamar({ acao: "regra", exercicio: { nome: "bolo de cenoura" } }, "tok-apple");
    assert.equal(r.c, 422);
});

test("limite por dia", async () => {
    let ultimo;
    for (let i = 0; i < 6; i++) ultimo = await chamar({ pergunta: "oi " + i });
    assert.equal(ultimo.c, 429);
});
