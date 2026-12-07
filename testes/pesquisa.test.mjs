// Movimento livre: pesquisa na internet (browser_search da GroqCloud) e regra a partir do que foi aprendido.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.IA_URL = "https://ia.exemplo/v1";
process.env.IA_CHAVE = "k";
process.env.IA_MODELO = "openai/gpt-oss-20b";
process.env.IA_LIMITE_DIA = "50";

const RESPOSTA = `RESUMO: Deitado com as costas no banco, pés no chão. O quadril sobe de cerca de 90° até a extensão completa (180°), de lado para a câmera. Erros: hiperextensão lombar【1†L3-L5】, joelhos para dentro, empurrar com a ponta do pé.
FONTES:
- Hip thrust: técnica | https://www.exemplo-edfisica.org/hip-thrust
- Estudo sobre glúteo | https://pubmed.ncbi.nlm.nih.gov/123456/.`;
let pedidos = [], modo = "ok";
globalThis.fetch = async (url, op = {}) => {
    url = String(url);
    const json = (d, status = 200) => ({ ok: status < 300, status, json: async () => d });
    if (url.includes("accounts:lookup")) return json({ users: [{ localId: "u1", email: "ana@x.com", displayName: "Ana", emailVerified: true, providerUserInfo: [{ providerId: "password" }] }] });
    const corpo = JSON.parse(op.body);
    pedidos.push(corpo);
    if (corpo.tools) {
        // Simula o AbortSignal.timeout da função estourando (o erro que o fetch lança)
        if (modo === "lento") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
        if (modo === "erro") return json({ error: { message: "tool not supported" } }, 400);
        return json({ choices: [{ message: {
            content: RESPOSTA,
            executed_tools: [{ type: "browser_search", search_results: { results: [{ title: "Hip Thrust Guide", url: "https://site-a.com/guia" }, { title: "Repetida", url: "https://www.exemplo-edfisica.org/hip-thrust" }] } }]
        } }] });
    }
    if (/biomecânica/.test(corpo.messages[0].content)) {
        return json({ choices: [{ message: { content: '{"tipo":"reps","vista":"lateral","dica":"De lado","movimento":{"medida":"angulo_quadril","inicio":95,"fim":175},"checagens":[{"medida":"canela_vertical","max":20,"texto":"Canela na vertical"}]}' } }] });
    }
    return json({ choices: [{ message: { content: "RESUMO: Sem internet, eu sei que o hip thrust estende o quadril." } }] });
};
const { default: handler, fontesDa, resumoDa } = await import("../api/vandinho.js");
const chamar = (body) => new Promise((ok) => {
    const res = { setHeader() {}, status(c) { this.c = c; return this; }, json(d) { ok({ c: this.c, d }); } };
    handler({ method: "POST", headers: { authorization: "Bearer tok" }, body }, res);
});

test("pesquisa: usa a busca na internet e devolve o resumo e as fontes sem repetir", async () => {
    pedidos = []; modo = "ok";
    const r = await chamar({ acao: "pesquisar", esporte: "musculacao", exercicio: { nome: "Hip thrust" } });
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.deepEqual(pedidos[0].tools, [{ type: "browser_search" }]);
    assert.equal(pedidos[0].tool_choice, "required");
    assert.equal(pedidos[0].reasoning_effort, "low");
    assert.match(pedidos[0].messages[1].content, /Esporte: Musculação\. Movimento: Hip thrust/);
    assert.equal(r.d.internet, true);
    assert.ok(r.d.resumo.startsWith("Deitado com as costas no banco"));
    assert.doesNotMatch(r.d.resumo, /【|FONTES/);
    assert.deepEqual(r.d.fontes.map((f) => f.url), ["https://site-a.com/guia", "https://www.exemplo-edfisica.org/hip-thrust", "https://pubmed.ncbi.nlm.nih.gov/123456/"]);
    assert.deepEqual(r.d.fontes.map((f) => f.site), ["site-a.com", "exemplo-edfisica.org", "pubmed.ncbi.nlm.nih.gov"]);
    assert.equal(r.d.fontes[2].titulo, "Estudo sobre glúteo");
});

test("pesquisa: sem a ferramenta de busca, aprende com o que o modelo já sabe", async () => {
    pedidos = []; modo = "erro";
    const r = await chamar({ acao: "pesquisar", exercicio: { nome: "Hip thrust" } });
    assert.equal(r.c, 200);
    assert.equal(r.d.internet, false);
    assert.deepEqual(r.d.fontes, []);
    assert.match(r.d.resumo, /Sem internet/);
    assert.equal(pedidos.length, 2);
    assert.ok(!pedidos[1].tools);
});

test("pesquisa: passou do tempo -> 504 (a tela segue sem a pesquisa)", async () => {
    modo = "lento";
    const r = await chamar({ acao: "pesquisar", exercicio: { nome: "Kip de barra" } });
    assert.equal(r.c, 504);
});

test("regra a partir do que foi aprendido: o resumo vai para a IA e a regra é validada", async () => {
    pedidos = []; modo = "ok";
    const r = await chamar({ acao: "regra", esporte: "musculacao", exercicio: { nome: "Hip thrust" }, aprendizado: "Quadril de 90° a 180°, de lado." });
    assert.equal(r.c, 200, JSON.stringify(r.d));
    assert.match(pedidos[0].messages[1].content, /pesquisado na internet sobre este movimento.*Quadril de 90° a 180°/);
    assert.deepEqual(r.d.regra.movimento, { medida: "angulo_quadril", inicio: 95, fim: 175 });
});

test("chat leva o que foi aprendido", async () => {
    pedidos = [];
    await chamar({ pergunta: "como melhorar?", exercicio: { nome: "Hip thrust" }, aprendizado: "Quadril até 180°." });
    assert.match(pedidos[0].messages[0].content, /O que você pesquisou na internet sobre este movimento.*Quadril até 180°/);
});

test("fontes e resumo: formatos variados", () => {
    assert.deepEqual(fontesDa({}, "FONTES:\n1. Guia oficial: https://federacao.org.br/guia)\n- sem link"), [{ titulo: "Guia oficial", url: "https://federacao.org.br/guia", site: "federacao.org.br" }]);
    assert.equal(fontesDa({ choices: [{ message: { executed_tools: [{ search_results: { results: Array.from({ length: 9 }, (_, i) => ({ url: `https://s${i}.com/x` })) } }] } }] }).length, 6);
    assert.equal(resumoDa("**RESUMO:** texto [1] curto"), "texto curto");
});
