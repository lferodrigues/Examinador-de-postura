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

// d: { nome, esporte, movimento, modo, quando, resumo, analise, prints: [{ img, legenda, largura, altura }], expiraEm }
export function gerarRelatorio(d) {
    const pdf = new PDF();
    const aviso = "Relatório gerado por inteligência artificial a partir dos ângulos medidos pela câmera. Ele não substitui a avaliação de um profissional de educação física ou de saúde. Sentiu dor, pare o exercício."
        + (d.expiraEm ? ` O vídeo fica disponível na plataforma até ${data(d.expiraEm)}.` : "");
    cabecalho(pdf, "Relatório de execução");
    let y = 92;
    y = pdf.paragrafo(`${d.esporte}: ${d.movimento}`, M, y, LARG, { tamanho: 20, negrito: true, cor: TEXTO, entrelinha: 1.2 });
    pdf.texto([d.nome, d.modo === "gravado" ? "Vídeo gravado" : "Ao vivo", `${data(d.quando)} às ${hora(d.quando)}`].filter(Boolean).join("  ·  "), M, y + 8, { tamanho: 10, cor: CINZA });
    y += 28;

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

    // Pontos de atenção
    const itens = Array.isArray(r.analise) ? r.analise
        : (r.erros || []).map((e) => e.texto + (e.emQuantasRepeticoes ? ` (em ${e.emQuantasRepeticoes} de ${r.repeticoes})` : e.segundos ? ` (${e.segundos} s)` : ""));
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
    rodape(pdf, aviso);
    return new Blob([pdf.gerar()], { type: "application/pdf" });
}
