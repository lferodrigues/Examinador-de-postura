// Relatório em PDF da análise (vídeo gravado ou ao vivo): números, erros, o que o Vandinho disse e os prints do vídeo.
import { PDF, A4 } from "./pdf.js?v=1";

const VERMELHO = [209, 26, 42], ESCURO = [11, 13, 18], CINZA = [107, 114, 128], TEXTO = [17, 24, 39], CLARO = [243, 244, 246];
const M = 40; // margem
const LARG = A4.largura - 2 * M;

// "data:image/jpeg;base64,..." -> Uint8Array
export function bytesDoDataUrl(url) {
    const b64 = String(url).split(",")[1] || "";
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

const data = (ms) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function cabecalho(pdf, titulo) {
    pdf.retangulo(0, 0, A4.largura, 64, { preenchimento: ESCURO });
    pdf.texto("V", M, 42, { tamanho: 28, negrito: true, cor: VERMELHO });
    pdf.texto("Vandinho", M + 26, 34, { tamanho: 15, negrito: true, cor: [255, 255, 255] });
    pdf.texto("o seu personal", M + 26, 49, { tamanho: 9, cor: [156, 163, 175] });
    pdf.texto(titulo, A4.largura - M - 200, 40, { tamanho: 10, cor: [209, 213, 219] });
}

function rodape(pdf, texto) {
    pdf.linha(M, A4.altura - 44, A4.largura - M, A4.altura - 44);
    pdf.paragrafo(texto, M, A4.altura - 38, LARG, { tamanho: 7.5, cor: CINZA, entrelinha: 1.3 });
}

const VERDE = [22, 163, 74];
const COR_TENDENCIA = { melhorou: VERDE, piorou: VERMELHO };
const NOME_TENDENCIA = { melhorou: "Melhorou", piorou: "Piorou", igual: "Igual", subiu: "Subiu", desceu: "Desceu" };
const valor = (v, u) => (v == null ? "-" : `${v}${u === "%" || u === "°" ? u : u ? " " + u : ""}`);

// Evolução desde o último teste: tabela antes x agora, erros corrigidos/novos e gráfico dos últimos testes
function evolucao(pdf, y, ev, serie, novaPaginaSe) {
    const linhas = ev.itens.length + 2;
    y = novaPaginaSe(y, 60 + linhas * 20);
    pdf.texto("Evolução desde o último teste" + (ev.quando ? ` (${data(ev.quando)})` : ""), M, y + 12, { tamanho: 12, negrito: true, cor: TEXTO });
    y += 20;
    pdf.texto(ev.veredito, M, y + 10, { tamanho: 10.5, negrito: true, cor: ev.melhorou > ev.piorou ? VERDE : ev.piorou > ev.melhorou ? VERMELHO : CINZA });
    y += 20;
    // Tabela
    const cols = [M + 8, M + 230, M + 330, M + 430];
    pdf.retangulo(M, y, LARG, 20, { preenchimento: ESCURO });
    ["Medida", "Teste anterior", "Agora", "Resultado"].forEach((t, i) => pdf.texto(t, cols[i], y + 13.5, { tamanho: 9, negrito: true, cor: [255, 255, 255] }));
    y += 20;
    const linhasTabela = [
        ...ev.itens.map((i) => [i.rotulo, valor(i.antes, i.unidade), valor(i.agora, i.unidade), i.tendencia]),
        ...ev.persistentes.map((p) => [p.texto + " (% das rep.)", p.antes + "%", p.agora + "%", p.tendencia])
    ];
    linhasTabela.forEach(([rot, antes, agora, t], n) => {
        const rotLinhas = pdf.quebrar(rot, cols[1] - cols[0] - 10, 9.5);
        const h = Math.max(20, rotLinhas.length * 12 + 8);
        y = novaPaginaSe(y, h);
        if (n % 2 === 0) pdf.retangulo(M, y, LARG, h, { preenchimento: CLARO });
        pdf.paragrafo(rot, cols[0], y + 5, cols[1] - cols[0] - 10, { tamanho: 9.5, cor: TEXTO, entrelinha: 1.25 });
        pdf.texto(antes, cols[1], y + 13.5, { tamanho: 9.5, cor: CINZA });
        pdf.texto(agora, cols[2], y + 13.5, { tamanho: 9.5, negrito: true, cor: TEXTO });
        pdf.texto(NOME_TENDENCIA[t] || "-", cols[3], y + 13.5, { tamanho: 9.5, negrito: !!COR_TENDENCIA[t], cor: COR_TENDENCIA[t] || CINZA });
        y += h;
    });
    y += 8;
    for (const [rot, lista, cor] of [["Corrigiu", ev.corrigidos, VERDE], ["Apareceu agora", ev.novos, VERMELHO]]) {
        if (!lista.length) continue;
        y = novaPaginaSe(y, 16 * lista.length + 4);
        for (const t of lista) {
            pdf.texto(rot + ":", M + 4, y + 10, { tamanho: 10, negrito: true, cor });
            y = pdf.paragrafo(t, M + 96, y, LARG - 100, { tamanho: 10, cor: TEXTO });
        }
    }
    // Gráfico: % sem erro nos últimos testes
    const pontos = (serie || []).filter((p) => p.valor != null);
    if (pontos.length >= 2) {
        const altura = 90;
        y = novaPaginaSe(y + 6, altura + 50);
        pdf.texto("Seus últimos testes deste movimento (" + (ev.itens[0]?.rotulo || "aproveitamento").toLowerCase() + ")", M, y + 12, { tamanho: 10, negrito: true, cor: TEXTO });
        y += 22;
        const base = y + altura;
        pdf.linha(M, base, M + LARG, base, { cor: [209, 213, 219] });
        const passo = Math.min(70, (LARG - 10) / pontos.length);
        const larguraBarra = passo - 18;
        pontos.forEach((p, i) => {
            const x = M + 10 + i * passo;
            const h = Math.max(2, (p.valor / 100) * altura);
            const ultimo = i === pontos.length - 1;
            pdf.retangulo(x, base - h, larguraBarra, h, { preenchimento: ultimo ? VERMELHO : [209, 213, 219] });
            pdf.texto(p.valor + "%", x + 2, base - h - 4, { tamanho: 8.5, negrito: ultimo, cor: ultimo ? VERMELHO : CINZA });
            pdf.texto(ultimo ? "hoje" : new Date(p.quando).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), x + 2, base + 11, { tamanho: 8, cor: CINZA });
        });
        y = base + 22;
    }
    return y + 6;
}

// d: { nome, professor?, adaptadoPara?, fontes? [{ titulo, url, site }], esporte, movimento, modo, quando, resumo, analise, prints: [{ img, legenda, largura, altura }], expiraEm,
//      evolucao (compararComAnterior), serie: [{ quando, valor }] últimos testes }
export function gerarRelatorio(d) {
    const pdf = new PDF();
    const aviso = "Relatório gerado por inteligência artificial a partir dos ângulos medidos pela câmera. Ele não substitui a avaliação de um profissional de educação física ou de saúde. Sentiu dor, pare o exercício."
        + (d.expiraEm ? ` O vídeo fica disponível na plataforma até ${data(d.expiraEm)}.` : "");
    cabecalho(pdf, "Relatório de execução");
    const novaPaginaSe = (yAtual, h) => {
        if (yAtual + h <= A4.altura - 60) return yAtual;
        rodape(pdf, aviso); pdf.novaPagina(); cabecalho(pdf, "Relatório de execução");
        return 90;
    };
    let y = 92;
    y = pdf.paragrafo(`${d.esporte}: ${d.movimento}`, M, y, LARG, { tamanho: 20, negrito: true, cor: TEXTO, entrelinha: 1.2 });
    pdf.texto([d.nome, d.professor ? "Professor: " + d.professor : "", d.modo === "gravado" ? "Vídeo gravado" : "Ao vivo", `${data(d.quando)} às ${hora(d.quando)}`].filter(Boolean).join("  ·  "), M, y + 8, { tamanho: 10, cor: CINZA });
    y += 28;
    if (d.adaptadoPara) {
        const t = "Correção adaptada pela anamnese para: " + d.adaptadoPara + ".";
        const h = pdf.quebrar(t, LARG - 20, 9.5).length * 9.5 * 1.35 + 12;
        pdf.retangulo(M, y - 6, LARG, h, { preenchimento: [220, 252, 231] });
        y = pdf.paragrafo(t, M + 10, y, LARG - 20, { tamanho: 9.5, cor: [21, 128, 61], entrelinha: 1.35 }) + 12;
    }

    // Números
    const r = d.resumo || {};
    const numeros = [];
    if (r.repeticoes != null) {
        numeros.push(["Repetições", String(r.repeticoes)], ["Sem erro", String(r.repeticoesSemErro ?? "—")]);
        if (r.amplitude) numeros.push(["Amplitude média", r.amplitude.media + "°"]);
        if (r.passosPorMinuto) numeros.push(["Passos por minuto", String(r.passosPorMinuto)]);
    } else if (r.tempoTotalSeg != null) {
        numeros.push(["Tempo total", r.tempoTotalSeg + " s"], ["Em boa posição", r.tempoEmBoaPosicaoSeg + " s"]);
    }
    if (r.duracaoSeg != null) numeros.push(["Duração", r.duracaoSeg + " s"]);
    if (numeros.length) {
        const w = (LARG - (numeros.length - 1) * 8) / numeros.length;
        numeros.forEach(([rot, val], i) => {
            const x = M + i * (w + 8);
            pdf.retangulo(x, y, w, 52, { preenchimento: CLARO });
            pdf.texto(val, x + 10, y + 28, { tamanho: 18, negrito: true, cor: VERMELHO });
            pdf.texto(rot, x + 10, y + 43, { tamanho: 8.5, cor: CINZA });
        });
        y += 68;
    }

    if (d.evolucao) y = evolucao(pdf, y, d.evolucao, d.serie, novaPaginaSe);
    else if (d.primeiroTeste) {
        y = pdf.paragrafo("Este é o seu primeiro teste deste movimento. Faça de novo nos próximos treinos: o próximo relatório mostra a sua evolução.", M, y, LARG, { tamanho: 9.5, cor: CINZA }) + 8;
    }

    // Pontos de atenção
    const itens = Array.isArray(r.analise) ? r.analise
        : (r.erros || []).map((e) => e.texto + (e.emQuantasRepeticoes ? ` (em ${e.emQuantasRepeticoes} de ${r.repeticoes})` : e.segundos ? ` (${e.segundos} s)` : ""));
    y = novaPaginaSe(y, 60);
    pdf.texto("Pontos de atenção", M, y + 12, { tamanho: 12, negrito: true, cor: TEXTO });
    y += 22;
    if (!itens.length) itens.push("Nenhum erro detectado pela câmera. Execução limpa!");
    for (const t of itens) y = pdf.paragrafo("•  " + t, M + 4, y, LARG - 8, { tamanho: 10.5, cor: TEXTO });
    if (r.qualidadeMedicao) y = pdf.paragrafo("Qualidade da medição: " + r.qualidadeMedicao, M + 4, y + 2, LARG - 8, { tamanho: 8.5, cor: CINZA });
    y += 10;

    // O que o Vandinho diz
    if (d.analise) {
        pdf.texto("O que o Vandinho diz", M, y + 12, { tamanho: 12, negrito: true, cor: TEXTO });
        y += 22;
        const linhas = pdf.quebrar(d.analise, LARG - 24, 10.5);
        const h = linhas.length * 10.5 * 1.45 + 16;
        if (y + h > A4.altura - 60) { rodape(pdf, aviso); pdf.novaPagina(); cabecalho(pdf, "Relatório de execução"); y = 90; }
        pdf.retangulo(M, y, LARG, h, { preenchimento: [254, 242, 242] });
        pdf.retangulo(M, y, 3, h, { preenchimento: VERMELHO });
        y = pdf.paragrafo(d.analise, M + 14, y + 8, LARG - 24, { tamanho: 10.5, cor: TEXTO, entrelinha: 1.45 }) + 18;
    }

    // Prints do vídeo, em 2 colunas
    if (d.prints?.length) {
        const colW = (LARG - 14) / 2;
        let col = 0, linhaH = 0;
        const titulo = () => { pdf.texto("Momentos do vídeo", M, y + 12, { tamanho: 12, negrito: true, cor: TEXTO }); y += 22; };
        if (y > A4.altura - 260) { rodape(pdf, aviso); pdf.novaPagina(); cabecalho(pdf, "Relatório de execução"); y = 90; }
        titulo();
        for (const p of d.prints) {
            const h = colW * (p.altura / p.largura);
            const blocoH = h + 30;
            if (col === 0 && y + blocoH > A4.altura - 60) { rodape(pdf, aviso); pdf.novaPagina(); cabecalho(pdf, "Relatório de execução"); y = 90; }
            const x = M + col * (colW + 14);
            pdf.imagem(bytesDoDataUrl(p.img), x, y, colW, h);
            pdf.paragrafo(p.legenda, x, y + h + 4, colW, { tamanho: 8.5, cor: TEXTO, entrelinha: 1.25 });
            linhaH = Math.max(linhaH, blocoH);
            col++;
            if (col === 2) { col = 0; y += linhaH + 8; linhaH = 0; }
        }
        if (col) y += linhaH + 8;
    }
    // Movimento livre: referências que o Vandinho pesquisou na internet
    if (d.fontes?.length) {
        y = novaPaginaSe(y + 4, 40 + d.fontes.length * 26);
        pdf.texto("Referências que o Vandinho pesquisou", M, y + 12, { tamanho: 12, negrito: true, cor: TEXTO });
        y += 22;
        d.fontes.forEach((f, i) => {
            y = pdf.paragrafo(`${i + 1}. ${f.titulo || f.site}`, M + 4, y, LARG - 8, { tamanho: 9.5, cor: TEXTO, entrelinha: 1.3 });
            y = pdf.paragrafo(f.url, M + 16, y, LARG - 20, { tamanho: 8, cor: CINZA, entrelinha: 1.3 }) + 4;
        });
    }
    rodape(pdf, aviso);
    return new Blob([pdf.gerar()], { type: "application/pdf" });
}
