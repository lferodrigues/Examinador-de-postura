// Histórico das análises e comparação com o teste anterior.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chaveDoMovimento, registroDoResumo, compararComAnterior, comparacaoParaIA, textoUltimoTeste } from "../assets/js/historico.js";
import { gerarRelatorio } from "../assets/js/relatorio.js";

const resumo = (reps, semErro, media, erros) => ({
    exercicio: "Agachamento livre", vista: "de lado", duracaoSeg: 25, qualidadeMedicao: "92% dos quadros com o corpo bem visível",
    repeticoes: reps, repeticoesSemErro: semErro,
    amplitude: { medida: "ângulo do joelho", media, melhor: media - 5, pior: media + 5 },
    erros: erros.map(([texto, n]) => ({ texto, emQuantasRepeticoes: n }))
});

test("chave do movimento ignora acentos e símbolos", () => {
    assert.equal(chaveDoMovimento("musculacao", "Agachamento (de frente: joelhos)"), "musculacao:agachamento-de-frente-joelhos");
    assert.equal(chaveDoMovimento("capoeira", "Meia-lua de frente"), chaveDoMovimento("capoeira", "meia lua de frente"));
});

test("registro guarda só o essencial da série", () => {
    const r = registroDoResumo(resumo(10, 6, 92, [["Tronco inclinando demais", 3], ["Calcanhar saindo do chão", 1]]), { esporte: "musculacao", movimento: "Agachamento livre", modo: "aovivo", maiorMelhor: false });
    assert.deepEqual(r, {
        esporte: "musculacao", chave: "musculacao:agachamento-livre", movimento: "Agachamento livre", modo: "aovivo", tipo: "reps",
        duracaoSeg: 25, qualidade: 92, repeticoes: 10, semErro: 6, aproveitamento: 60, amplitude: 92, amplitudeMedida: "ângulo do joelho",
        amplitudeMaiorMelhor: false, erros: [{ texto: "Tronco inclinando demais", n: 3 }, { texto: "Calcanhar saindo do chão", n: 1 }]
    });
    const prancha = registroDoResumo({ duracaoSeg: 30, tempoTotalSeg: 30, tempoEmBoaPosicaoSeg: 24, erros: [{ texto: "Quadril caindo", segundos: 6 }] }, { esporte: "funcional", movimento: "Prancha", modo: "gravado" });
    assert.equal(prancha.tipo, "tempo");
    assert.equal(prancha.aproveitamento, 80);
});

test("compara com o teste anterior: melhorou, corrigiu e apareceu", () => {
    const op = { esporte: "musculacao", movimento: "Agachamento livre", modo: "aovivo", maiorMelhor: false };
    const antes = { ...registroDoResumo(resumo(8, 4, 100, [["Tronco inclinando demais", 4], ["Calcanhar saindo do chão", 2]]), op), criadoEm: Date.UTC(2026, 11, 1, 15) };
    // O banco devolve a lista de erros como objeto { e0: ..., e1: ... }
    antes.erros = Object.fromEntries(antes.erros.map((e, i) => ["e" + i, e]));
    const agora = registroDoResumo(resumo(10, 8, 90, [["Tronco inclinando demais", 1], ["Joelho passando da ponta do pé", 1]]), op);
    const c = compararComAnterior(agora, antes);
    const item = (r) => c.itens.find((i) => i.rotulo === r);
    assert.deepEqual(item("Repetições sem erro"), { rotulo: "Repetições sem erro", antes: 50, agora: 80, unidade: "%", tendencia: "melhorou" });
    assert.equal(item("Amplitude média").tendencia, "melhorou"); // 100° -> 90°: desceu mais
    assert.equal(item("Repetições").tendencia, "subiu");
    assert.deepEqual(c.corrigidos, ["Calcanhar saindo do chão"]);
    assert.deepEqual(c.novos, ["Joelho passando da ponta do pé"]);
    assert.deepEqual(c.persistentes, [{ texto: "Tronco inclinando demais", antes: 50, agora: 10, tendencia: "melhorou" }]);
    assert.equal(c.veredito, "Você evoluiu desde o último teste!");
    assert.match(c.frase, /de 50% para 80% \(\+30 pontos\)/);
    const ia = comparacaoParaIA(c, 3);
    assert.equal(ia.dataDoUltimoTeste, "2026-12-01");
    assert.equal(ia.testesAnterioresDesteMovimento, 3);
    assert.ok(ia.medidas[0].includes("50% -> 80% (melhorou)"));
    assert.match(textoUltimoTeste(antes), /^Último teste \(\d\d\/\d\d\): 8 rep\. · 50% sem erro\./);
    assert.equal(compararComAnterior(agora, undefined), null);
});

test("PDF traz a evolução, a tabela e o gráfico dos últimos testes", () => {
    const op = { esporte: "muay-thai", movimento: "Chute circular (te tat)", modo: "gravado", maiorMelhor: true };
    const antes = { ...registroDoResumo(resumo(6, 2, 70, [["Guarda baixa", 4]]), op), criadoEm: Date.UTC(2026, 10, 20, 15) };
    const agora = registroDoResumo(resumo(7, 5, 80, [["Guarda baixa", 2]]), op);
    const ev = compararComAnterior(agora, antes);
    const blob = gerarRelatorio({
        nome: "Ana", esporte: "Muay thai", movimento: "Chute circular (te tat)", modo: "gravado", quando: Date.now(),
        resumo: resumo(7, 5, 80, [["Guarda baixa", 2]]), analise: "Boa evolução!", prints: [],
        evolucao: ev, serie: [{ quando: Date.UTC(2026, 10, 10), valor: 20 }, { quando: antes.criadoEm, valor: 33 }, { quando: Date.now(), valor: 71 }]
    });
    const dir = mkdtempSync(join(tmpdir(), "vd-pdf-"));
    try {
        const arq = join(dir, "r.pdf");
        return blob.arrayBuffer().then((b) => {
            writeFileSync(arq, Buffer.from(b));
            let texto = "";
            try { texto = execFileSync("pdftotext", ["-layout", arq, "-"], { encoding: "utf8" }); } catch { return; } // sem pdftotext: só gera
            assert.match(texto, /Evolução desde o último teste \(20\/11\/2026\)/);
            assert.match(texto, /Você evoluiu desde o último teste!/);
            assert.match(texto, /Repetições sem erro\s+33%\s+71%\s+Melhorou/);
            assert.match(texto, /Guarda baixa.*67%\s+29%\s+Melhorou/);
            assert.match(texto, /Seus últimos testes deste movimento/);
            assert.match(texto, /hoje/);
        });
    } finally {
        setTimeout(() => rmSync(dir, { recursive: true, force: true }), 2000);
    }
});
