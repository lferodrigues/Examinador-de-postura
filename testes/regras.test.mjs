// Testes das regras da Postura ao vivo com corpos sintéticos (sem câmera).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSessao, angulo, P, desvioDaReta } from "../assets/js/postura-regras.js";

const W = 640, H = 480;
const rad = (g) => (g * Math.PI) / 180;

// Monta os 33 pontos a partir de { nome: [x, y, visibilidade?] } em pixels
function corpo(pts) {
    const l = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    for (const [nome, [x, y, v = 0.99]] of Object.entries(pts)) l[P[nome]] = { x: x / W, y: y / H, visibility: v };
    return l;
}

// De lado (lado esquerdo para a câmera); o lado direito fica atrás, quase no mesmo x e pouco visível
function deLado(pts) {
    const out = {};
    for (const [k, v] of Object.entries(pts)) {
        out[k + "E"] = v;
        out[k + "D"] = [v[0] + 4, v[1] + 2, 0.3];
    }
    out.nariz = [pts.orelha[0] + 15, pts.orelha[1] + 5];
    return corpo(out);
}

// Agachamento de lado: profundidade t de 0 (em pé) a 1; joelho = 175 - 95t
function agachamento(t, { lean = 10 + 20 * t, calcanharSobe = 0 } = {}) {
    const joelhoAng = 175 - 95 * t;
    const s = rad((180 - joelhoAng) / 2);
    const tornozelo = [300, 400];
    const joelho = [tornozelo[0] + 110 * Math.sin(s), tornozelo[1] - 110 * Math.cos(s)];
    const quadril = [joelho[0] - 120 * Math.sin(s), joelho[1] - 120 * Math.cos(s)];
    const ombro = [quadril[0] + 130 * Math.sin(rad(lean)), quadril[1] - 130 * Math.cos(rad(lean))];
    return deLado({
        ombro, quadril, joelho, tornozelo, orelha: [ombro[0] + 5, ombro[1] - 35],
        cotovelo: [ombro[0] + 30, ombro[1] + 40], punho: [ombro[0] + 70, ombro[1] + 40],
        calcanhar: [tornozelo[0] - 10, 415 - calcanharSobe], pe: [tornozelo[0] + 40, 415]
    });
}

function rodar(sessao, quadros) {
    let t = 0, ultimo;
    for (const q of quadros) { ultimo = sessao.processar(q, W, H, (t += 33)); }
    return ultimo;
}
const ciclo = (gerar, reps, passos = 20) => {
    const l = [];
    for (let i = 0; i < 10; i++) l.push(gerar(0));
    for (let r = 0; r < reps; r++) {
        for (let i = 0; i <= passos; i++) l.push(gerar(i / passos));
        for (let i = passos; i >= 0; i--) l.push(gerar(i / passos));
        for (let i = 0; i < 8; i++) l.push(gerar(0));
    }
    return l;
};

test("ângulo básico", () => {
    assert.equal(Math.round(angulo({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })), 90);
    assert.equal(Math.round(angulo({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })), 180);
});

test("agachamento: conta 3 repetições profundas sem erro", () => {
    const s = criarSessao("agachamento");
    const r = rodar(s, ciclo((t) => agachamento(t), 3));
    assert.equal(r.status, "ok");
    assert.equal(s.reps, 3);
    const res = s.resumo();
    assert.equal(res.repeticoesSemErro, 3);
    assert.ok(res.amplitude.melhor < 90, "fundo " + res.amplitude.melhor);
});

test("agachamento raso: marca amplitude curta", () => {
    const s = criarSessao("agachamento");
    rodar(s, ciclo((t) => agachamento(t * 0.5), 2)); // joelho só até ~127°
    const res = s.resumo();
    assert.equal(res.repeticoes, 2);
    assert.equal(res.repeticoesSemErro, 0);
    assert.match(res.erros[0].texto, /Desça mais/);
});

test("agachamento: tronco muito inclinado e calcanhar subindo", () => {
    const s = criarSessao("agachamento");
    rodar(s, ciclo((t) => agachamento(t, { lean: 10 + 55 * t, calcanharSobe: 40 * t }), 1));
    const textos = s.resumo().erros.map((e) => e.texto).join(" | ");
    assert.match(textos, /Tronco/);
    assert.match(textos, /Calcanhar/);
});

test("agachamento: de frente pede para virar de lado", () => {
    const s = criarSessao("agachamento");
    const q = corpo({
        ombroE: [380, 100], ombroD: [260, 100], quadrilE: [360, 250], quadrilD: [280, 250], joelhoE: [360, 330], joelhoD: [280, 330],
        tornozeloE: [360, 420], tornozeloD: [280, 420], cotoveloE: [400, 170], cotoveloD: [240, 170], punhoE: [400, 230], punhoD: [240, 230]
    });
    assert.equal(s.processar(q, W, H, 1).status, "vista");
});

test("corpo fora do quadro: pede para afastar", () => {
    const s = criarSessao("agachamento");
    const q = agachamento(0);
    q[P.tornozeloE].visibility = 0.1;
    const r = s.processar(q, W, H, 1);
    assert.equal(r.status, "posicione");
    assert.match(r.mensagem, /pés/);
});

// Flexão de lado: cotovelo de 170 a 80; quadril cai "queda" px abaixo da linha
function flexao(t, queda = 0) {
    const cot = 170 - 90 * t;
    const punho = [200, 400];
    const braco = rad((180 - cot) / 2);
    const cotovelo = [punho[0] - 70 * Math.sin(braco), punho[1] - 70 * Math.cos(braco)];
    const ombro = [cotovelo[0] + 70 * Math.sin(braco), cotovelo[1] - 70 * Math.cos(braco)];
    const tornozelo = [ombro[0] + 300, 395];
    const quadril = [(ombro[0] + tornozelo[0]) / 2, (ombro[1] + tornozelo[1]) / 2 + queda];
    return deLado({
        ombro, cotovelo, punho, quadril, tornozelo, orelha: [ombro[0] - 35, ombro[1] - 5],
        joelho: [(quadril[0] + tornozelo[0]) / 2, (quadril[1] + tornozelo[1]) / 2], calcanhar: [tornozelo[0] + 5, tornozelo[1] - 10], pe: [tornozelo[0] + 10, 405]
    });
}

test("flexão: conta e detecta quadril caindo", () => {
    const ok = criarSessao("flexao");
    rodar(ok, ciclo((t) => flexao(t), 2));
    assert.equal(ok.reps, 2);
    assert.equal(ok.resumo().repeticoesSemErro, 2);
    const ruim = criarSessao("flexao");
    rodar(ruim, ciclo((t) => flexao(t, 35), 2));
    assert.equal(ruim.reps, 2);
    assert.match(ruim.resumo().erros.map((e) => e.texto).join(), /Quadril caindo/);
});

test("desvio da reta: abaixo = positivo", () => {
    assert.ok(desvioDaReta({ x: 5, y: 10 }, { x: 0, y: 0 }, { x: 10, y: 0 }) > 0);
    assert.ok(desvioDaReta({ x: 5, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 0 }) > 0);
});

test("prancha: soma o tempo em boa posição", () => {
    const s = criarSessao("prancha");
    const q = flexao(0);
    // cotovelo embaixo do ombro (antebraço no chão)
    const quadros = Array.from({ length: 90 }, () => q);
    const r = rodar(s, quadros);
    assert.equal(r.fase, "segurando");
    assert.ok(r.tempo.bom > 2.5, "tempo bom " + r.tempo.bom);
});

test("rosca: conta e avisa cotovelo para a frente", () => {
    const rosca = (t, frente = 0) => {
        const ombro = [300, 150], quadril = [300, 300];
        const cotovelo = [300 + frente * t, 230];
        const ang = rad(170 - 125 * t); // ângulo do cotovelo de 170 a 45
        const braco = Math.atan2(cotovelo[1] - ombro[1], cotovelo[0] - ombro[0]);
        const dir = braco + Math.PI - ang; // antebraço
        const punho = [cotovelo[0] + 70 * Math.cos(dir), cotovelo[1] + 70 * Math.sin(dir)];
        return deLado({ ombro, quadril, cotovelo, punho, orelha: [305, 115], joelho: [300, 380], tornozelo: [300, 460], calcanhar: [290, 470], pe: [340, 470] });
    };
    const s = criarSessao("rosca");
    rodar(s, ciclo((t) => rosca(t), 2));
    assert.equal(s.reps, 2);
    assert.equal(s.resumo().repeticoesSemErro, 2, JSON.stringify(s.resumo()));
    const r = criarSessao("rosca");
    rodar(r, ciclo((t) => rosca(t, 70), 1));
    assert.match(r.resumo().erros.map((e) => e.texto).join(), /Cotovelo/);
});

test("postura em pé de frente: ombro direito mais baixo", () => {
    const s = criarSessao("postura");
    const q = corpo({
        nariz: [320, 60], orelhaE: [340, 55], orelhaD: [300, 55],
        ombroE: [380, 100], ombroD: [260, 115], quadrilE: [360, 250], quadrilD: [280, 250],
        joelhoE: [360, 340], joelhoD: [280, 340], tornozeloE: [360, 430], tornozeloD: [280, 430]
    });
    const r = rodar(s, Array.from({ length: 120 }, () => q));
    assert.equal(r.status, "pronto");
    const textos = r.analise.itens.map((i) => (i.ok ? "ok " : "x ") + i.texto).join(" | ");
    assert.match(textos, /x Ombro direito mais baixo/);
    assert.match(textos, /ok Quadril nivelado/);
});

test("agachamento de frente: joelhos para dentro", () => {
    const frente = (t, valgo) => {
        const quadrilY = 250 + 90 * t;
        const jx = 40 - valgo * t; // meia distância dos joelhos
        return corpo({
            nariz: [320, 50], orelhaE: [340, 45], orelhaD: [300, 45],
            ombroE: [380, 100 + 90 * t], ombroD: [260, 100 + 90 * t], quadrilE: [360, quadrilY], quadrilD: [280, quadrilY],
            joelhoE: [320 + jx, 340], joelhoD: [320 - jx, 340], tornozeloE: [360, 430], tornozeloD: [280, 430]
        });
    };
    const ok = criarSessao("agachamentoFrente");
    rodar(ok, ciclo((t) => frente(t, 0), 2));
    assert.equal(ok.reps, 2);
    assert.equal(ok.resumo().repeticoesSemErro, 2, JSON.stringify(ok.resumo()));
    const ruim = criarSessao("agachamentoFrente");
    rodar(ruim, ciclo((t) => frente(t, 25), 2));
    assert.match(ruim.resumo().erros.map((e) => e.texto).join(), /Joelhos indo para dentro/);
});

import { regraDoExercicio } from "../assets/js/postura-regras.js";
test("exercício da ficha -> regra", () => {
    const casos = { "Agachamento livre": "agachamento", "Agachamento búlgaro": "livre", "Rosca direta barra W": "rosca", "Rosca francesa": "livre",
        "Flexão de braço": "flexao", "Mesa flexora": "livre", "Prancha abdominal": "prancha", "Supino reto": "livre", "Goblet squat": "agachamento", "Rosca martelo": "rosca" };
    for (const [n, r] of Object.entries(casos)) assert.equal(regraDoExercicio(n), r, n);
});
test("modo livre: conta agachamentos e acha o joelho/quadril", () => {
    const s = criarSessao("livre");
    rodar(s, ciclo((t) => agachamento(t), 4, 30));
    const r = s.resumo();
    assert.ok(r.repeticoes >= 3 && r.repeticoes <= 4, "reps " + r.repeticoes);
    assert.match(r.articulacaoPrincipal, /joelho|quadril/);
    assert.equal(r.repeticoesSemErro, r.repeticoes, JSON.stringify(r));
});
test("modo livre: amplitude caindo no fim da série", () => {
    const s = criarSessao("livre");
    const quadros = [];
    for (let i = 0; i < 10; i++) quadros.push(agachamento(0));
    [1, 1, 1, 1, 0.45, 0.45].forEach((prof) => {
        for (let i = 0; i <= 30; i++) quadros.push(agachamento((i / 30) * prof));
        for (let i = 30; i >= 0; i--) quadros.push(agachamento((i / 30) * prof));
        for (let i = 0; i < 8; i++) quadros.push(agachamento(0));
    });
    rodar(s, quadros);
    const r = s.resumo();
    assert.ok(r.repeticoes >= 5, JSON.stringify(r));
    assert.ok(r.amplitude.fimDaSerie < r.amplitude.inicioDaSerie, JSON.stringify(r.amplitude));
    assert.match(r.erros.map((e) => e.texto).join(), /Amplitude menor/);
});
test("modo livre: flexão também conta", () => {
    const s = criarSessao("livre");
    rodar(s, ciclo((t) => flexao(t), 3, 30));
    const r = s.resumo();
    assert.ok(r.repeticoes >= 2, JSON.stringify(r));
    assert.match(r.articulacaoPrincipal, /cotovelo|ombro/);
});

import { exercicioDaRegra } from "../assets/js/postura-regras.js";
test("regra gerada (supino/flexão): conta, amplitude real e checagem do corpo", () => {
    const regra = { tipo: "reps", vista: "lateral", curta: "Desça a barra até o peito",
        movimento: { medida: "angulo_cotovelo", inicio: 165, fim: 85 },
        checagens: [{ medida: "corpo_reto", min: 160, fase: "sempre", texto: "Corpo reto, abdômen firme" }] };
    const ok = criarSessao(exercicioDaRegra("Supino reto", regra));
    rodar(ok, ciclo((t) => flexao(t), 3));
    const r = ok.resumo();
    assert.equal(r.repeticoes, 3);
    assert.equal(r.repeticoesSemErro, 3, JSON.stringify(r));
    assert.ok(r.amplitude.melhor < 90 && r.amplitude.melhor > 70, "fundo real " + r.amplitude.melhor);
    const ruim = criarSessao(exercicioDaRegra("Supino reto", regra));
    rodar(ruim, ciclo((t) => flexao(t * 0.5, 35), 2));
    const textos = ruim.resumo().erros.map((e) => e.texto).join(" | ");
    assert.match(textos, /Corpo reto/);
    assert.match(textos, /Desça a barra/);
});
test("regra gerada com ângulo que sobe (elevação lateral de frente)", () => {
    const elev = (t, desnivel = 0) => {
        const ang = rad(15 + 75 * t); // ângulo do braço com o tronco
        const ombroE = [380, 150], ombroD = [260, 150 + desnivel];
        const bE = [ombroE[0] + 120 * Math.sin(ang), ombroE[1] + 120 * Math.cos(ang)];
        const bD = [ombroD[0] - 120 * Math.sin(ang), ombroD[1] + 120 * Math.cos(ang)];
        return corpo({ nariz: [320, 90], orelhaE: [340, 85], orelhaD: [300, 85], ombroE, ombroD,
            cotoveloE: [(ombroE[0] + bE[0]) / 2, (ombroE[1] + bE[1]) / 2], cotoveloD: [(ombroD[0] + bD[0]) / 2, (ombroD[1] + bD[1]) / 2],
            punhoE: bE, punhoD: bD, quadrilE: [360, 300], quadrilD: [280, 300], joelhoE: [360, 380], joelhoD: [280, 380], tornozeloE: [360, 460], tornozeloD: [280, 460] });
    };
    const regra = { tipo: "reps", vista: "frontal", movimento: { medida: "angulo_ombro", inicio: 15, fim: 90 },
        checagens: [{ medida: "desnivel_ombros", max: 6, fase: "sempre", texto: "Ombros nivelados" }] };
    const s = criarSessao(exercicioDaRegra("Elevação lateral", regra));
    rodar(s, ciclo((t) => elev(t), 3));
    const r = s.resumo();
    assert.equal(r.repeticoes, 3, JSON.stringify(r));
    assert.equal(r.repeticoesSemErro, 3, JSON.stringify(r));
    assert.ok(r.amplitude.melhor > 80, "topo " + r.amplitude.melhor);
    const t = criarSessao(exercicioDaRegra("Elevação lateral", regra));
    rodar(t, ciclo((x) => elev(x, 25), 1));
    assert.match(t.resumo().erros.map((e) => e.texto).join(), /Ombros nivelados/);
});
