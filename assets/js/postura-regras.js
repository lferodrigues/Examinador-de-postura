// Examinador de postura: ângulos, contagem de repetições e correções de cada exercício.
// Este módulo NÃO usa câmera nem tela: recebe os 33 pontos do corpo do MediaPipe Pose (x, y de 0 a 1
// e "visibility") e devolve o que mostrar e falar. Assim dá para testar no Node (node --test).
//
//   const s = criarSessao("agachamento");
//   const r = s.processar(pontos, larguraDoVideo, alturaDoVideo, Date.now());
//   r -> { status, mensagem, erros, reps, fase, valor, tempo, analise, repFeita }
//   s.resumo() -> dados da série (só números e textos) para o chat com a IA
//
// "Esquerdo" e "direito" são os lados do próprio aluno (o MediaPipe já entrega assim).

export const P = {
    nariz: 0, orelhaE: 7, orelhaD: 8, ombroE: 11, ombroD: 12, cotoveloE: 13, cotoveloD: 14, punhoE: 15, punhoD: 16,
    quadrilE: 23, quadrilD: 24, joelhoE: 25, joelhoD: 26, tornozeloE: 27, tornozeloD: 28, calcanharE: 29, calcanharD: 30, peE: 31, peD: 32
};

// Ligações do esqueleto desenhado na tela
export const LIGACOES = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
    [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32], [7, 11], [8, 12]
];

/* =================== Geometria =================== */

const GRAUS = 180 / Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Ângulo no ponto b (entre b→a e b→c), em graus: 180 = reto, 90 = dobrado em L
export function angulo(a, b, c) {
    const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
    const n = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
    if (!n) return 180;
    return Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / n))) * GRAUS;
}

// Inclinação do segmento a→b em relação à vertical: 0 = em pé, 90 = deitado
export function inclinacaoVertical(a, b) {
    return Math.atan2(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * GRAUS;
}

// Inclinação em relação à horizontal (para ombros e quadril nivelados), com sinal
export function inclinacaoHorizontal(a, b) {
    let g = Math.atan2(b.y - a.y, b.x - a.x) * GRAUS;
    if (g > 90) g -= 180;
    if (g < -90) g += 180;
    return g;
}

// Distância (com sinal) do ponto p até a reta a–b; positivo = abaixo da reta na imagem (y cresce para baixo)
export function desvioDaReta(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const n = Math.hypot(dx, dy);
    if (!n) return 0;
    const lado = ((p.x - a.x) * dy - (p.y - a.y) * dx) / n;
    return dx >= 0 ? -lado : lado;
}

// Converte os pontos normalizados (0 a 1) em pixels: sem isso os ângulos saem tortos em vídeo retangular
export function emPixels(pontos, largura, altura) {
    return pontos.map((p) => ({ x: p.x * largura, y: p.y * altura, v: p.visibility ?? p.v ?? 1 }));
}

const media = (l) => (l.length ? l.reduce((s, n) => s + n, 0) / l.length : 0);
const meio = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });

// Lado do corpo mais visível para a câmera (vista de lado)
export function ladoVisivel(px) {
    const soma = (ids) => ids.reduce((s, i) => s + (px[i]?.v || 0), 0);
    return soma([11, 13, 15, 23, 25, 27]) >= soma([12, 14, 16, 24, 26, 28]) ? "E" : "D";
}

// De frente (ombros bem separados na imagem) ou de lado
export function vistaDoCorpo(px) {
    const ombros = Math.abs(px[P.ombroE].x - px[P.ombroD].x);
    const tronco = dist(meio(px[P.ombroE], px[P.ombroD]), meio(px[P.quadrilE], px[P.quadrilD]));
    if (!tronco) return "lateral";
    return ombros > tronco * 0.42 ? "frontal" : "lateral";
}

// Pontos de um lado: { ombro, cotovelo, punho, quadril, joelho, tornozelo, calcanhar, pe, orelha }
function cadeia(px, lado) {
    const k = (nome) => px[P[nome + lado]];
    return {
        ombro: k("ombro"), cotovelo: k("cotovelo"), punho: k("punho"), quadril: k("quadril"), joelho: k("joelho"),
        tornozelo: k("tornozelo"), calcanhar: k("calcanhar"), pe: k("pe"), orelha: k("orelha")
    };
}

// Suavização (média móvel exponencial): tira a tremedeira dos pontos
class Suave {
    constructor(alfa = 0.6) { this.alfa = alfa; this.v = null; }
    add(n) { this.v = this.v == null ? n : this.v + this.alfa * (n - this.v); return this.v; }
    limpar() { this.v = null; }
}

/* =================== Exercícios =================== */
// tipo "reps": conta repetições pelo "valor" (um ângulo que diminui na descida e volta no fim).
//   topo  -> acima disso está na posição inicial
//   inicio -> abaixo disso a repetição começou
//   alvo  -> o valor deveria chegar abaixo disso (amplitude completa)
// tipo "tempo": cronômetro (prancha). tipo "analise": foto parada de 3 s (postura em pé).

const VIS = 0.5;

export const EXERCICIOS = {
    agachamento: {
        nome: "Agachamento (de lado)", icone: "fa-person-arrow-down-to-line", tipo: "reps", vista: "lateral",
        dica: "Celular de lado para você, a uns 2 a 3 metros, na altura do quadril. O corpo inteiro precisa aparecer.",
        valorNome: "ângulo do joelho no fundo", referencia: "abaixo de 100° = boa profundidade (coxa perto da linha do joelho)",
        topo: 160, inicio: 140, alvo: 100,
        pontos: (l) => ["ombro", "quadril", "joelho", "tornozelo"].map((n) => P[n + l]),
        medir(c) {
            return {
                valor: angulo(c.quadril, c.joelho, c.tornozelo),
                tronco: inclinacaoVertical(c.quadril, c.ombro),
                // Pés costumam sair borrados/escondidos: só confere com eles bem visíveis
                calcanhar: c.calcanhar.v > 0.75 && c.pe.v > 0.75 ? (c.pe.y - c.calcanhar.y) / (dist(c.calcanhar, c.pe) || 1) : 0
            };
        },
        checar(m, fase) {
            const e = [];
            if (fase === "movimento" && m.tronco > 50) e.push({ id: "tronco", texto: "Peito para cima: o tronco está inclinando demais", pontos: ["ombro", "quadril"] });
            if (fase === "movimento" && m.calcanhar > 0.5) e.push({ id: "calcanhar", texto: "Calcanhares no chão", pontos: ["calcanhar", "pe"] });
            return e;
        },
        curta: "Desça mais: a coxa não chegou perto da linha do joelho"
    },
    agachamentoFrente: {
        nome: "Agachamento (de frente)", icone: "fa-person", tipo: "reps", vista: "frontal",
        dica: "Celular de frente para você, a uns 2 a 3 metros, na altura do quadril. Serve para ver se os joelhos vão para dentro.",
        valorNome: "altura do quadril (180 = em pé, 0 = quadril na linha do joelho)", referencia: "abaixo de 60 = boa profundidade",
        topo: 160, inicio: 140, alvo: 60,
        pontos: () => [P.ombroE, P.ombroD, P.quadrilE, P.quadrilD, P.joelhoE, P.joelhoD, P.tornozeloE, P.tornozeloD],
        medir(_c, px, est) {
            const coxa = media([px[P.joelhoE].y - px[P.quadrilE].y, px[P.joelhoD].y - px[P.quadrilD].y]);
            // Comprimento da coxa em pé (o maior visto), para comparar a descida
            est.coxa = Math.max(est.coxa ? est.coxa * 0.999 : 0, coxa);
            const joelhos = Math.abs(px[P.joelhoE].x - px[P.joelhoD].x);
            const tornozelos = Math.abs(px[P.tornozeloE].x - px[P.tornozeloD].x) || 1;
            return {
                valor: Math.max(0, Math.min(180, (coxa / (est.coxa || 1)) * 180)),
                valgo: joelhos / tornozelos,
                nivel: inclinacaoHorizontal(px[P.ombroE], px[P.ombroD])
            };
        },
        checar(m, fase) {
            const e = [];
            if (fase === "movimento" && m.valor < 120 && m.valgo < 0.8) e.push({ id: "valgo", texto: "Joelhos para fora: eles estão indo para dentro", pontos: ["joelhoE", "joelhoD"] });
            if (fase === "movimento" && Math.abs(m.nivel) > 8) e.push({ id: "torto", texto: "Desça reto: o corpo está pendendo para um lado", pontos: ["ombroE", "ombroD"] });
            return e;
        },
        curta: "Desça mais: o quadril não chegou perto da linha do joelho"
    },
    flexao: {
        nome: "Flexão de braço", icone: "fa-arrows-up-down", tipo: "reps", vista: "lateral",
        dica: "Celular no chão, de lado para você, a uns 2 metros. Cabeça, quadril e pés precisam aparecer.",
        valorNome: "ângulo do cotovelo embaixo", referencia: "abaixo de 100° = boa amplitude (peito perto do chão)",
        topo: 150, inicio: 130, alvo: 100,
        pontos: (l) => ["ombro", "cotovelo", "punho", "quadril", "tornozelo"].map((n) => P[n + l]),
        medir(c) {
            const corpo = dist(c.ombro, c.tornozelo) || 1;
            return {
                valor: angulo(c.ombro, c.cotovelo, c.punho),
                linha: angulo(c.ombro, c.quadril, c.tornozelo),
                quadril: desvioDaReta(c.quadril, c.ombro, c.tornozelo) / corpo
            };
        },
        checar(m) {
            const e = [];
            if (m.linha < 158 && m.quadril > 0.04) e.push({ id: "quadrilCaindo", texto: "Contraia o abdômen: o quadril está caindo", pontos: ["quadril"] });
            if (m.linha < 158 && m.quadril < -0.04) e.push({ id: "quadrilAlto", texto: "Abaixe o quadril: deixe o corpo reto", pontos: ["quadril"] });
            return e;
        },
        curta: "Desça mais: o peito não chegou perto do chão"
    },
    rosca: {
        nome: "Rosca direta", icone: "fa-dumbbell", tipo: "reps", vista: "lateral",
        dica: "Celular de lado para você, a uns 2 metros, na altura do peito. Do quadril para cima precisa aparecer.",
        valorNome: "ângulo do cotovelo em cima", referencia: "abaixo de 65° = subida completa",
        topo: 145, inicio: 125, alvo: 65,
        pontos: (l) => ["ombro", "cotovelo", "punho", "quadril"].map((n) => P[n + l]),
        medir(c, _px, est, fase) {
            const tronco = inclinacaoVertical(c.quadril, c.ombro);
            if (fase === "topo") est.troncoBase = est.troncoBase == null ? tronco : est.troncoBase + 0.1 * (tronco - est.troncoBase);
            return {
                valor: angulo(c.ombro, c.cotovelo, c.punho),
                braco: inclinacaoVertical(c.ombro, c.cotovelo),
                balanco: Math.abs(tronco - (est.troncoBase ?? tronco))
            };
        },
        checar(m, fase) {
            const e = [];
            if (fase === "movimento" && m.braco > 30) e.push({ id: "cotovelo", texto: "Cotovelo colado ao corpo: ele está indo para a frente", pontos: ["ombro", "cotovelo"] });
            if (fase === "movimento" && m.balanco > 12) e.push({ id: "balanco", texto: "Sem balançar o tronco: use só o braço", pontos: ["ombro", "quadril"] });
            return e;
        },
        curta: "Suba mais: a contração não foi completa"
    },
    prancha: {
        nome: "Prancha", icone: "fa-grip-lines", tipo: "tempo", vista: "lateral",
        dica: "Celular no chão, de lado para você, a uns 2 metros. Ombros, quadril e pés precisam aparecer.",
        pontos: (l) => ["ombro", "cotovelo", "quadril", "tornozelo"].map((n) => P[n + l]),
        medir(c) {
            const corpo = dist(c.ombro, c.tornozelo) || 1;
            return {
                linha: angulo(c.ombro, c.quadril, c.tornozelo),
                quadril: desvioDaReta(c.quadril, c.ombro, c.tornozelo) / corpo,
                deitado: inclinacaoVertical(c.tornozelo, c.ombro),
                apoio: inclinacaoVertical(c.ombro, c.cotovelo)
            };
        },
        checar(m) {
            const e = [];
            if (m.deitado < 50) return [{ id: "posicao", texto: "Fique na posição de prancha para começar", pontos: [] }];
            if (m.linha < 160 && m.quadril > 0.035) e.push({ id: "quadrilCaindo", texto: "Contraia o abdômen e o glúteo: o quadril está caindo", pontos: ["quadril"] });
            if (m.linha < 160 && m.quadril < -0.035) e.push({ id: "quadrilAlto", texto: "Abaixe o quadril: corpo em linha reta", pontos: ["quadril"] });
            if (m.apoio > 25) e.push({ id: "apoio", texto: "Cotovelos embaixo dos ombros", pontos: ["ombro", "cotovelo"] });
            return e;
        }
    },
    livre: {
        nome: "Qualquer exercício (modo livre)", icone: "fa-wand-magic-sparkles", tipo: "livre", vista: "qualquer",
        dica: "Posicione o celular para mostrar o corpo inteiro (de lado costuma ser melhor). O Vandinho descobre a articulação que mais se move, conta as repetições e confere amplitude e ritmo.",
        valorNome: "amplitude da articulação principal (graus)", referencia: "repetições com amplitude parecida = execução constante",
        pontos: (l) => [P["ombro" + l], P["quadril" + l]]
    },
    postura: {
        nome: "Postura em pé", icone: "fa-person-rays", tipo: "analise", vista: "qualquer",
        dica: "Fique parado, relaxado, de frente (ombros e quadril) ou de lado (cabeça para a frente). O corpo inteiro precisa aparecer.",
        pontos: () => [P.orelhaE, P.orelhaD, P.ombroE, P.ombroD, P.quadrilE, P.quadrilD, P.tornozeloE, P.tornozeloD]
    }
};

/* =================== Nome do exercício -> regra =================== */

const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Qual regra usar para um exercício (pelo nome). Sem regra própria: "livre" (aí o Vandinho monta a regra com a IA).
export function regraDoExercicio(nome) {
    const n = semAcento(nome);
    if (/prancha|plank/.test(n)) return "prancha";
    if (/flexora|punho|extensora/.test(n)) return "livre";
    if (/\bflexao\b|flexoes|push.?up/.test(n)) return "flexao";
    if (/rosca/.test(n) && !/francesa|testa|triceps|inversa|punho/.test(n)) return "rosca";
    if (/agachamento|squat|goblet/.test(n) && !/bulgaro|afundo|pistol|unilateral|sissy/.test(n)) return "agachamento";
    return "livre";
}

/* =================== Regras geradas pela IA (qualquer outro exercício) =================== */
// Para exercícios sem regra própria, o Vandinho (api/vandinho.js, acao "regra") descreve o exercício em JSON:
//   { tipo: "reps" | "tempo", vista: "lateral" | "frontal", dica, curta,
//     movimento: { medida, inicio, fim },                 (graus na posição inicial e no fim do movimento)
//     checagens: [{ medida, min?, max?, fase: "movimento" | "sempre", texto }] }
// exercicioDaRegra() transforma isso num exercício igual aos de cima (mesma contagem e correções).

const PONTOS_DA_MEDIDA = {
    angulo_cotovelo: ["ombro", "cotovelo", "punho"], angulo_ombro: ["quadril", "ombro", "cotovelo"],
    angulo_quadril: ["ombro", "quadril", "joelho"], angulo_joelho: ["quadril", "joelho", "tornozelo"],
    corpo_reto: ["ombro", "quadril", "tornozelo"], tronco_vertical: ["quadril", "ombro"],
    braco_vertical: ["ombro", "cotovelo"], antebraco_vertical: ["cotovelo", "punho"], canela_vertical: ["joelho", "tornozelo"],
    joelhos_para_dentro: ["joelho", "tornozelo"], desnivel_ombros: ["ombro"], diferenca_lados: []
};
export const MEDIDAS = Object.keys(PONTOS_DA_MEDIDA);
export const MEDIDAS_DE_MOVIMENTO = MEDIDAS.filter((m) => !["joelhos_para_dentro", "desnivel_ombros", "diferenca_lados"].includes(m));

function medidaDaCadeia(nome, c) {
    switch (nome) {
        case "angulo_cotovelo": return angulo(c.ombro, c.cotovelo, c.punho);
        case "angulo_ombro": return angulo(c.quadril, c.ombro, c.cotovelo);
        case "angulo_quadril": return angulo(c.ombro, c.quadril, c.joelho);
        case "angulo_joelho": return angulo(c.quadril, c.joelho, c.tornozelo);
        case "corpo_reto": return angulo(c.ombro, c.quadril, c.tornozelo);
        case "tronco_vertical": return inclinacaoVertical(c.quadril, c.ombro);
        case "braco_vertical": return inclinacaoVertical(c.ombro, c.cotovelo);
        case "antebraco_vertical": return inclinacaoVertical(c.cotovelo, c.punho);
        case "canela_vertical": return inclinacaoVertical(c.tornozelo, c.joelho);
        default: return null;
    }
}

// Valor de uma medida: de lado, o lado que a câmera vê; de frente, a média dos dois lados
function medir(nome, px, lado, vista, mov) {
    if (nome === "joelhos_para_dentro") {
        return Math.abs(px[P.joelhoE].x - px[P.joelhoD].x) / (Math.abs(px[P.tornozeloE].x - px[P.tornozeloD].x) || 1);
    }
    if (nome === "desnivel_ombros") return Math.abs(inclinacaoHorizontal(px[P.ombroE], px[P.ombroD]));
    if (nome === "diferenca_lados") return Math.abs(medidaDaCadeia(mov, cadeia(px, "E")) - medidaDaCadeia(mov, cadeia(px, "D")));
    if (vista === "frontal") return media([medidaDaCadeia(nome, cadeia(px, "E")), medidaDaCadeia(nome, cadeia(px, "D"))]);
    return medidaDaCadeia(nome, cadeia(px, lado));
}

const idsDosPontos = (nomes, lado, vista) => nomes.flatMap((n) => (vista === "frontal" ? [P[n + "E"], P[n + "D"]] : [P[n + lado]]));

export function exercicioDaRegra(nome, r) {
    const mov = r.movimento || null;
    const sobe = !!mov && mov.fim > mov.inicio;
    const usadas = [...new Set([mov?.medida, ...(r.checagens || []).map((c) => c.medida)].filter(Boolean))];
    const pontosNomes = [...new Set(usadas.flatMap((m) => PONTOS_DA_MEDIDA[m] || []).concat(["ombro", "quadril"]))];
    const errosTexto = {};
    (r.checagens || []).forEach((c, i) => { errosTexto["c" + i] = c.texto; });
    // Progresso do movimento (0 = posição inicial, 1 = fim) vira um "valor" que cai de 180 a 0,
    // para usar a mesma contagem dos outros exercícios
    const valorDe = (bruto) => {
        const p = (bruto - mov.inicio) / ((mov.fim - mov.inicio) || 1);
        return 180 * (1 - Math.max(-0.3, Math.min(1.3, p)));
    };
    return {
        nome, icone: "fa-wand-magic-sparkles", tipo: r.tipo === "tempo" ? "tempo" : "reps", vista: r.vista === "frontal" ? "frontal" : "lateral",
        gerado: true, sobe, errosTexto, passadas: !!r.passadas,
        dica: r.dica || "Posicione o celular para mostrar o corpo inteiro.",
        valorNome: mov ? "ângulo (" + mov.medida.replace(/_/g, " ") + ") no fim do movimento" : "",
        referencia: mov ? "posição inicial ~" + Math.round(mov.inicio) + "°, fim do movimento ~" + Math.round(mov.fim) + "°" : "",
        // progresso: volta a menos de 19% = posição inicial; passou de 36% = começou; chegou a 78% = amplitude completa
        topo: 145, inicio: 115, alvo: 40,
        curta: r.curta || "Faça o movimento completo",
        pontos(l) { return idsDosPontos(pontosNomes, l, this.vista); },
        medir(_c, px, est) {
            const lado = ladoVisivel(px);
            const m = {};
            for (const nomeM of usadas) m[nomeM] = medir(nomeM, px, lado, this.vista, mov?.medida);
            if (mov) { m.bruto = m[mov.medida]; m.valor = valorDe(m.bruto); }
            return m;
        },
        checar(m, fase) {
            const e = [];
            (r.checagens || []).forEach((c, i) => {
                if (c.fase === "movimento" && fase !== "movimento" && this.tipo === "reps") return;
                const v = m[c.medida];
                if (v == null || Number.isNaN(v)) return;
                if ((c.min != null && v < c.min) || (c.max != null && v > c.max)) {
                    e.push({ id: "c" + i, texto: c.texto, pontos: (PONTOS_DA_MEDIDA[c.medida] || []).map((n) => (this.vista === "frontal" ? n + "E" : n)) });
                }
            });
            return e;
        }
    };
}

/* =================== Análise da postura em pé =================== */

function medirPostura(px, vista, lado) {
    if (vista === "frontal") {
        const ombros = dist(px[P.ombroE], px[P.ombroD]) || 1;
        const centro = meio(px[P.ombroE], px[P.ombroD]);
        return {
            vista,
            // Graus de desnível; positivo = lado direito do aluno mais baixo (y maior na imagem)
            ombros: Math.abs(inclinacaoHorizontal(px[P.ombroE], px[P.ombroD])) * Math.sign(px[P.ombroD].y - px[P.ombroE].y),
            quadril: Math.abs(inclinacaoHorizontal(px[P.quadrilE], px[P.quadrilD])) * Math.sign(px[P.quadrilD].y - px[P.quadrilE].y),
            cabeca: (px[P.nariz].x - centro.x) / ombros
        };
    }
    const c = cadeia(px, lado);
    const tronco = dist(c.ombro, c.quadril) || 1;
    return {
        vista,
        cabecaFrente: Math.abs(c.orelha.x - c.ombro.x) / tronco,
        tronco: inclinacaoVertical(c.quadril, c.ombro),
        joelho: angulo(c.quadril, c.joelho, c.tornozelo)
    };
}

// Lista do resultado: { ok, texto, valor }
export function laudoPostura(m) {
    const r = [];
    const g = (n) => Math.round(Math.abs(n) * 10) / 10 + "°";
    if (m.vista === "frontal") {
        const lado = (n) => (n > 0 ? "direito" : "esquerdo");
        r.push(Math.abs(m.ombros) <= 3
            ? { ok: true, texto: "Ombros nivelados", valor: g(m.ombros) }
            : { ok: false, texto: "Ombro " + lado(m.ombros) + " mais baixo", valor: g(m.ombros) });
        r.push(Math.abs(m.quadril) <= 3
            ? { ok: true, texto: "Quadril nivelado", valor: g(m.quadril) }
            : { ok: false, texto: "Quadril mais baixo do lado " + lado(m.quadril), valor: g(m.quadril) });
        r.push(Math.abs(m.cabeca) <= 0.12
            ? { ok: true, texto: "Cabeça centralizada", valor: Math.round(m.cabeca * 100) + "%" }
            : { ok: false, texto: "Cabeça deslocada para um lado", valor: Math.round(Math.abs(m.cabeca) * 100) + "% da largura dos ombros" });
    } else {
        r.push(m.cabecaFrente <= 0.18
            ? { ok: true, texto: "Cabeça alinhada com os ombros", valor: Math.round(m.cabecaFrente * 100) + "%" }
            : { ok: false, texto: "Cabeça projetada para a frente", valor: Math.round(m.cabecaFrente * 100) + "% do tamanho do tronco" });
        r.push(m.tronco <= 8
            ? { ok: true, texto: "Tronco reto", valor: g(m.tronco) }
            : { ok: false, texto: "Tronco inclinado", valor: g(m.tronco) });
        r.push(m.joelho >= 170
            ? { ok: true, texto: "Joelhos estendidos sem travar", valor: Math.round(m.joelho) + "°" }
            : { ok: false, texto: "Joelhos dobrados em pé", valor: Math.round(m.joelho) + "°" });
    }
    return r;
}

/* =================== Modo livre =================== */
// Acompanha 8 articulações, escolhe a que mais se move e conta as idas e voltas dela.

const ARTICULACOES = {
    "cotovelo esquerdo": [11, 13, 15], "cotovelo direito": [12, 14, 16],
    "ombro esquerdo": [23, 11, 13], "ombro direito": [24, 12, 14],
    "quadril esquerdo": [11, 23, 25], "quadril direito": [12, 24, 26],
    "joelho esquerdo": [23, 25, 27], "joelho direito": [24, 26, 28]
};
const JANELA_MS = 4000;      // olha os últimos 4 s para saber quanto cada articulação se move
const MOVIMENTO_MIN = 35;    // graus: abaixo disso não é repetição

/* =================== Sessão (uma série) =================== */

// Erro só aparece depois de visto por um tempo (tira falso alarme). Conta em quadros E em tempo,
// porque em celular mais fraco o detector roda menos vezes por segundo.
const QUADROS_PARA_MOSTRAR = 2, MS_PARA_MOSTRAR = 120;
const QUADROS_PARA_SUMIR = 3, MS_PARA_SUMIR = 250;
const MAX_REPS_NO_RESUMO = 20;

// id do catálogo (EXERCICIOS) ou um exercício pronto (exercicioDaRegra, para qualquer outro exercício)
export function criarSessao(id) {
    const ex = typeof id === "object" && id ? id : EXERCICIOS[id];
    if (!ex) throw new Error("Exercício desconhecido: " + id);
    if (typeof id === "object") id = id.chave || ""; // textos dos erros das regras próprias
    const est = {};                    // memória do exercício (coxa em pé, tronco de referência...)
    const suave = new Suave();
    const contagem = {};               // id do erro -> quadros seguidos
    const ausencia = {};
    const ativos = new Map();          // erros na tela agora
    let fase = "topo";
    let repAtual = null;               // { min, erros: Set, inicio }
    const reps = [];
    let quadros = 0, quadrosBons = 0;
    let inicio = null, ultimo = null;
    let lado = null, vista = null;
    // Prancha
    let tempoTotal = 0, tempoBom = 0;
    const errosTempo = {};
    // Modo livre
    const livre = { suaves: {}, hist: {}, ativa: null, R: null, estado: "repouso", dev: 0, ampRef: MOVIMENTO_MIN, repInicio: 0 };
    // Postura em pé
    const amostras = [];
    let analise = null;
    let parado = null;

    // contagem/ausencia: id do erro -> { n: quadros seguidos, desde: ms }
    function errosConfirmados(lista, agora) {
        const vistos = new Set(lista.map((e) => e.id));
        for (const e of lista) {
            const c = contagem[e.id]?.n ? contagem[e.id] : (contagem[e.id] = { n: 0, desde: agora });
            c.n++;
            ausencia[e.id] = { n: 0, desde: agora };
            if (c.n >= QUADROS_PARA_MOSTRAR && agora - c.desde >= MS_PARA_MOSTRAR) ativos.set(e.id, e);
        }
        for (const idErro of [...Object.keys(contagem)]) {
            if (vistos.has(idErro)) continue;
            contagem[idErro] = { n: 0, desde: agora };
            const a = ausencia[idErro]?.n ? ausencia[idErro] : (ausencia[idErro] = { n: 0, desde: agora });
            a.n++;
            if (a.n >= QUADROS_PARA_SUMIR && agora - a.desde >= MS_PARA_SUMIR) ativos.delete(idErro);
        }
        return [...ativos.values()];
    }

    function processar(pontos, largura, altura, agora = Date.now()) {
        quadros++;
        if (!pontos || pontos.length < 33) return { status: "posicione", mensagem: "Não estou vendo você. Entre no quadro, com o corpo inteiro aparecendo.", erros: [], reps: reps.length, fase };
        const px = emPixels(pontos, largura, altura);
        vista = vistaDoCorpo(px);
        lado = ladoVisivel(px);
        const ids = ex.pontos(lado);
        const faltando = ids.filter((i) => (px[i]?.v ?? 0) < VIS);
        if (faltando.length) {
            return { status: "posicione", mensagem: "Afaste o celular ou ajuste a câmera: preciso ver " + nomesDosPontos(faltando) + ".", erros: [], reps: reps.length, fase };
        }
        if (ex.vista !== "qualquer" && vista !== ex.vista) {
            return { status: "vista", mensagem: ex.vista === "lateral" ? "Fique de lado para a câmera." : "Fique de frente para a câmera.", erros: [], reps: reps.length, fase };
        }
        quadrosBons++;
        const dt = ultimo == null ? 0 : Math.min(agora - ultimo, 500);
        ultimo = agora;
        if (inicio == null) inicio = agora;

        if (ex.tipo === "analise") return processarPostura(px, agora);
        if (ex.tipo === "livre") return processarLivre(px, agora);

        const c = cadeia(px, lado);
        const m = ex.medir(c, px, est, fase);

        if (ex.tipo === "tempo") {
            const brutos = ex.checar(m);
            const erros = errosConfirmados(brutos, agora);
            const naPosicao = !brutos.some((e) => e.id === "posicao");
            if (naPosicao) {
                tempoTotal += dt;
                if (!erros.length) tempoBom += dt;
                for (const e of erros) errosTempo[e.id] = { texto: e.texto, ms: (errosTempo[e.id]?.ms || 0) + dt };
            }
            return {
                status: "ok", erros, fase: naPosicao ? "segurando" : "topo",
                mensagem: erros[0]?.texto || (naPosicao ? "Isso! Corpo em linha reta, continue respirando" : "Fique na posição de prancha para começar"),
                tempo: { total: tempoTotal / 1000, bom: tempoBom / 1000 }, reps: 0
            };
        }

        // Repetições
        const valor = suave.add(m.valor);
        let repFeita = null;
        if (fase === "topo" && valor < ex.inicio) {
            fase = "movimento";
            repAtual = { min: valor, bruto: m.bruto ?? valor, erros: new Set(), inicio: agora };
        } else if (fase === "movimento") {
            if (valor < repAtual.min) { repAtual.min = valor; repAtual.bruto = m.bruto ?? valor; }
            if (valor > ex.topo) {
                fase = "topo";
                if (repAtual.min > ex.alvo) repAtual.erros.add("curta");
                // fundo = o ângulo real no ponto mais distante da posição inicial
                repFeita = { n: reps.length + 1, fundo: Math.round(repAtual.bruto), erros: [...repAtual.erros], seg: Math.round((agora - repAtual.inicio) / 100) / 10 };
                reps.push(repFeita);
                repAtual = null;
            }
        }
        const erros = errosConfirmados(ex.checar(m, fase), agora);
        if (repAtual) erros.forEach((e) => repAtual.erros.add(e.id));
        let mensagem = erros[0]?.texto || "";
        if (!mensagem && repFeita) mensagem = repFeita.erros.includes("curta") ? ex.curta : "Boa! Repetição " + repFeita.n + " completa";
        if (!mensagem) mensagem = reps.length ? "Continue" : "Pode começar";
        return { status: "ok", erros, fase, valor: Math.round(m.bruto ?? valor), reps: reps.length, mensagem, repFeita };
    }

    function processarLivre(px, agora) {
        // Ângulo de cada articulação visível, suavizado, com o histórico dos últimos segundos
        for (const [nome, [a, b, c]] of Object.entries(ARTICULACOES)) {
            if (Math.min(px[a].v, px[b].v, px[c].v) < VIS) continue;
            const v = (livre.suaves[nome] ||= new Suave()).add(angulo(px[a], px[b], px[c]));
            const h = (livre.hist[nome] ||= []);
            h.push({ t: agora, v });
            while (h.length && agora - h[0].t > JANELA_MS) h.shift();
        }
        const faixa = (nome) => {
            const h = livre.hist[nome] || [];
            if (!h.length || agora - h[h.length - 1].t > 500) return { a: 0 };
            let lo = Infinity, hi = -Infinity;
            for (const x of h) { lo = Math.min(lo, x.v); hi = Math.max(hi, x.v); }
            return { a: hi - lo, lo, hi, v: h[h.length - 1].v };
        };
        // Escolhe a articulação que mais se move (só troca se outra se mover bem mais)
        let melhor = null, mf = { a: 0 };
        for (const nome of Object.keys(livre.hist)) { const f = faixa(nome); if (f.a > mf.a) { melhor = nome; mf = f; } }
        const atual = livre.ativa ? faixa(livre.ativa) : { a: 0 };
        if (mf.a >= MOVIMENTO_MIN && (!livre.ativa || mf.a > atual.a * 1.5 + 10)) {
            if (livre.ativa !== melhor) { livre.ativa = melhor; livre.R = null; }
        }
        if (!livre.ativa) return { status: "ok", erros: [], fase: "procurando", reps: reps.length, mensagem: "Pode começar: estou procurando a articulação que mais se move" };
        const f = faixa(livre.ativa);
        const v = f.v;
        if (v == null) return { status: "ok", erros: [], fase: "parado", reps: reps.length, mensagem: "Continue" };
        // Posição inicial (repouso) = o extremo onde a articulação passa mais tempo
        if (livre.R == null) {
            const h = livre.hist[livre.ativa];
            const perto = (alvo) => h.filter((x) => Math.abs(x.v - alvo) < f.a * 0.25).length;
            livre.R = perto(f.lo) >= perto(f.hi) ? f.lo : f.hi;
            livre.estado = Math.abs(v - livre.R) > f.a * 0.5 ? "fora" : "repouso";
            livre.dev = Math.abs(v - livre.R);
            livre.repInicio = agora;
        }
        const d = Math.abs(v - livre.R);
        let repFeita = null;
        const erros = [];
        if (livre.estado === "repouso") {
            if (d > Math.max(20, 0.4 * livre.ampRef)) { livre.estado = "fora"; livre.dev = d; }
            else { if (d < 8) livre.R += 0.05 * (v - livre.R); livre.repInicio = agora; }
        } else {
            livre.dev = Math.max(livre.dev, d);
            if (d < Math.max(10, 0.3 * livre.dev)) {
                // Voltou para a posição inicial: 1 repetição
                const amp = Math.round(livre.dev);
                const seg = Math.round((agora - livre.repInicio) / 100) / 10;
                const melhorAmp = Math.max(amp, ...reps.map((r) => r.fundo));
                const errosRep = [];
                if (reps.length >= 1 && amp < melhorAmp * 0.75) errosRep.push("amplitude");
                if (seg < 1) errosRep.push("rapido");
                repFeita = { n: reps.length + 1, fundo: amp, erros: errosRep, seg };
                reps.push(repFeita);
                livre.ampRef = Math.max(livre.ampRef, amp);
                livre.estado = "repouso";
                livre.repInicio = agora;
            }
        }
        const textos = { amplitude: "Amplitude menor que a das outras: faça o movimento completo", rapido: "Mais devagar: controle o movimento" };
        let mensagem = reps.length ? "Continue" : "Pode começar";
        if (repFeita) mensagem = repFeita.erros.length ? textos[repFeita.erros[0]] : "Boa! Repetição " + repFeita.n;
        if (repFeita?.erros.length) erros.push({ id: repFeita.erros[0], texto: textos[repFeita.erros[0]], pontos: [] });
        return { status: "ok", erros, fase: "movimento", valor: Math.round(f.v), reps: reps.length, articulacao: livre.ativa, mensagem, repFeita };
    }

    // Postura em pé: espera 3 segundos parado e faz a média
    function processarPostura(px, agora) {
        if (analise) return { status: "pronto", analise, mensagem: "Análise pronta", erros: [], fase: "pronto" };
        const centro = meio(px[P.ombroE], px[P.ombroD]);
        const escala = dist(meio(px[P.ombroE], px[P.ombroD]), meio(px[P.quadrilE], px[P.quadrilD])) || 1;
        if (!parado || dist(centro, parado.centro) / escala > 0.06) {
            parado = { centro, desde: agora };
            amostras.length = 0;
        }
        amostras.push(medirPostura(px, vista, lado));
        const falta = 3000 - (agora - parado.desde);
        if (falta > 0) return { status: "ok", mensagem: "Fique parado... " + Math.ceil(falta / 1000), erros: [], fase: "medindo" };
        const mesmas = amostras.filter((a) => a.vista === vista);
        const m = { vista };
        for (const k of Object.keys(mesmas[0])) if (k !== "vista") m[k] = media(mesmas.map((a) => a[k]));
        analise = { vista, medidas: m, itens: laudoPostura(m) };
        return { status: "pronto", analise, mensagem: "Análise pronta", erros: [], fase: "pronto" };
    }

    function resumo() {
        const textoErro = (idErro) => (idErro === "curta" ? ex.curta : ex.errosTexto?.[idErro] || ERROS_TEXTO[id]?.[idErro] || idErro);
        const base = {
            exercicio: ex.nome,
            vista: vista === "frontal" ? "de frente" : "de lado",
            duracaoSeg: inicio == null ? 0 : Math.round((ultimo - inicio) / 1000),
            qualidadeMedicao: quadros ? Math.round((quadrosBons / quadros) * 100) + "% dos quadros com o corpo bem visível" : "sem dados"
        };
        if (ex.tipo === "analise") return { ...base, analise: analise ? analise.itens.map((i) => (i.ok ? "OK: " : "Atenção: ") + i.texto + " (" + i.valor + ")") : "não concluída" };
        if (ex.tipo === "livre") {
            const amps = reps.map((r) => r.fundo);
            const terco = Math.max(1, Math.floor(amps.length / 3));
            const contagemLivre = {};
            reps.forEach((r) => r.erros.forEach((e) => { contagemLivre[e] = (contagemLivre[e] || 0) + 1; }));
            const textosLivre = { amplitude: "Amplitude menor que a das melhores repetições", rapido: "Repetição rápida demais (menos de 1 s)" };
            return {
                ...base,
                modo: "livre (o app não conhece as regras deste exercício: mede só a articulação que mais se moveu)",
                articulacaoPrincipal: livre.ativa || "nenhuma",
                repeticoes: reps.length,
                repeticoesSemErro: reps.filter((r) => !r.erros.length).length,
                amplitude: reps.length ? { medida: ex.valorNome, media: Math.round(media(amps)), maior: Math.max(...amps), menor: Math.min(...amps),
                    inicioDaSerie: Math.round(media(amps.slice(0, terco))), fimDaSerie: Math.round(media(amps.slice(-terco))) } : null,
                segundosPorRepeticao: reps.length ? Math.round(media(reps.map((r) => r.seg)) * 10) / 10 : null,
                erros: Object.entries(contagemLivre).map(([e, n]) => ({ texto: textosLivre[e], emQuantasRepeticoes: n })),
                porRepeticao: reps.slice(0, MAX_REPS_NO_RESUMO).map((r) => ({ n: r.n, amplitude: r.fundo, segundos: r.seg }))
            };
        }
        if (ex.tipo === "tempo") {
            return {
                ...base,
                tempoTotalSeg: Math.round(tempoTotal / 1000),
                tempoEmBoaPosicaoSeg: Math.round(tempoBom / 1000),
                erros: Object.values(errosTempo).map((e) => ({ texto: e.texto, segundos: Math.round(e.ms / 1000) }))
            };
        }
        const contagemErros = {};
        reps.forEach((r) => r.erros.forEach((e) => { contagemErros[e] = (contagemErros[e] || 0) + 1; }));
        const fundos = reps.map((r) => r.fundo);
        // Corrida: cada repetição = uma passada da perna que a câmera vê (2 passos)
        if (ex.passadas && reps.length >= 2) {
            const seg = (reps.reduce((s, r) => s + r.seg, 0)) || base.duracaoSeg;
            if (seg > 0) base.passosPorMinuto = Math.round((reps.length * 2 * 60) / seg);
        }
        return {
            ...base,
            repeticoes: reps.length,
            repeticoesSemErro: reps.filter((r) => !r.erros.length).length,
            amplitude: reps.length ? {
                medida: ex.valorNome, referencia: ex.referencia,
                media: Math.round(media(fundos)),
                melhor: ex.sobe ? Math.max(...fundos) : Math.min(...fundos), pior: ex.sobe ? Math.min(...fundos) : Math.max(...fundos)
            } : null,
            erros: Object.entries(contagemErros).map(([e, n]) => ({ texto: textoErro(e), emQuantasRepeticoes: n })),
            porRepeticao: reps.slice(0, MAX_REPS_NO_RESUMO).map((r) => ({ n: r.n, fundo: r.fundo, segundos: r.seg, erros: r.erros.map(textoErro) }))
        };
    }

    return { exercicio: ex, processar, resumo, get reps() { return reps.length; }, get lado() { return lado; } };
}

// Textos dos erros (para o resumo), lidos das próprias regras
const ERROS_TEXTO = {
    agachamento: { tronco: "Tronco inclinando demais", calcanhar: "Calcanhar saindo do chão" },
    agachamentoFrente: { valgo: "Joelhos indo para dentro", torto: "Corpo pendendo para um lado" },
    flexao: { quadrilCaindo: "Quadril caindo", quadrilAlto: "Quadril alto demais" },
    rosca: { cotovelo: "Cotovelo indo para a frente", balanco: "Balanço do tronco" },
    prancha: { quadrilCaindo: "Quadril caindo", quadrilAlto: "Quadril alto demais", apoio: "Cotovelos fora da linha dos ombros" }
};

const NOMES = {
    0: "a cabeça", 7: "a cabeça", 8: "a cabeça", 11: "os ombros", 12: "os ombros", 13: "os cotovelos", 14: "os cotovelos",
    15: "as mãos", 16: "as mãos", 23: "o quadril", 24: "o quadril", 25: "os joelhos", 26: "os joelhos",
    27: "os pés", 28: "os pés", 29: "os pés", 30: "os pés", 31: "os pés", 32: "os pés"
};
function nomesDosPontos(ids) {
    const l = [...new Set(ids.map((i) => NOMES[i]).filter(Boolean))];
    return l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l[l.length - 1] : l[0] || "o corpo inteiro";
}
