// Esportes: catálogo completo, regras fixas válidas e o relatório em PDF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESPORTES } from "../assets/js/esportes.js";
import { EXERCICIOS, exercicioDaRegra, criarSessao } from "../assets/js/postura-regras.js";
import { validarRegra } from "../api/vandinho.js";
import { gerarRelatorio } from "../assets/js/relatorio.js";

test("os 8 esportes pedidos, cada um com movimentos e conhecimento", () => {
    assert.deepEqual(Object.values(ESPORTES).map((e) => e.nome).sort(),
        ["Beach tennis", "Capoeira", "Corrida", "Funcional", "Jiu-jitsu", "Muay thai", "Musculação", "Natação"].sort());
    for (const [id, e] of Object.entries(ESPORTES)) {
        assert.ok(e.movimentos.length >= 4, id);
        assert.ok(e.conhecimento.length > 400, id);
        for (const m of e.movimentos) {
            if (m.regra) assert.ok(EXERCICIOS[m.regra], id + ": " + m.nome);
            if (m.regraFixa) assert.ok(validarRegra(m.regraFixa), id + ": regra fixa válida");
        }
    }
});

test("corrida: calcula passos por minuto", () => {
    const ex = exercicioDaRegra("Passada", ESPORTES.corrida.movimentos[0].regraFixa);
    const s = criarSessao(ex);
    // 2 Hz por perna (= 4 passos/s = 240 passos/min seria rápido demais); aqui 1,4 passada/s -> ~168 passos/min
    const W = 640, H = 480, rad = (g) => (g * Math.PI) / 180;
    const pose = (ang, tronco = 8) => {
        const l = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
        const set = (i, x, y, v = 0.99) => { l[i] = { x: x / W, y: y / H, visibility: v }; };
        const q = [320, 230], o = [q[0] + 140 * Math.sin(rad(tronco)), q[1] - 140 * Math.cos(rad(tronco))];
        const s1 = rad((180 - ang) / 2), j = [q[0] + 110 * Math.sin(s1), q[1] + 110 * Math.cos(s1)], t = [j[0] - 100 * Math.sin(s1), j[1] + 100 * Math.cos(s1)];
        set(11, ...o); set(12, o[0] + 4, o[1], 0.3); set(23, ...q); set(24, q[0] + 4, q[1], 0.3); set(25, ...j); set(26, j[0] + 4, j[1], 0.3);
        set(27, ...t); set(28, t[0] + 4, t[1], 0.3); set(13, o[0] + 20, o[1] + 60); set(15, o[0] + 50, o[1] + 60);
        return l;
    };
    let ms = 0;
    for (let k = 0; k < 6; k++) for (let i = 0; i < 21; i++) { const f = Math.sin((i / 20) * Math.PI); s.processar(pose(168 - 78 * f), W, H, (ms += 1000 / 30)); }
    const r = s.resumo();
    assert.ok(r.repeticoes >= 5, JSON.stringify(r));
    assert.ok(r.passosPorMinuto > 120 && r.passosPorMinuto < 260, "ppm " + r.passosPorMinuto);
});

test("relatório em PDF com números, análise e prints", async () => {
    const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";
    const blob = gerarRelatorio({
        nome: "Ana", esporte: "Muay thai", movimento: "Chute circular", modo: "gravado", quando: Date.UTC(2026, 11, 7, 15),
        resumo: { repeticoes: 6, repeticoesSemErro: 4, amplitude: { media: 120 }, duracaoSeg: 22, erros: [{ texto: "Gire o pé de apoio", emQuantasRepeticoes: 2 }] },
        analise: "Boa! Gire mais o pé de apoio e mantenha a guarda alta.", prints: [{ img: jpeg, legenda: "3,2 s — Atenção: gire o pé", largura: 1, altura: 1 }],
        expiraEm: Date.UTC(2027, 0, 6)
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const txt = new TextDecoder("latin1").decode(bytes);
    assert.ok(txt.startsWith("%PDF-1.4"));
    assert.match(txt, /Muay thai: Chute circular/);
    assert.match(txt, /\/DCTDecode/);
    assert.match(txt, /%%EOF\n$/);
});
