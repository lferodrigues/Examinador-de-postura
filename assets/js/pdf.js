// Gerador de PDF mínimo (sem biblioteca): páginas A4, texto em Helvetica (com acentos do português),
// retângulos, linhas e imagens JPEG. Suficiente para o relatório do Vandinho e testável no Node.
//
//   const pdf = new PDF();
//   pdf.texto("Olá", 40, 60, { tamanho: 18, negrito: true, cor: [209, 26, 42] });
//   const y = pdf.paragrafo("texto longo...", 40, 90, 515, { tamanho: 11 });   // quebra linhas; devolve o y final
//   pdf.imagem(bytesJpeg, largura, altura, x, y, w, h);
//   pdf.novaPagina();
//   const bytes = pdf.gerar();   // Uint8Array
//
// Coordenadas em pontos (1/72"), com y medido de CIMA para baixo (o PDF mede de baixo; a conversão é interna).

export const A4 = { largura: 595.28, altura: 841.89 };

// Larguras da Helvetica (AFM padrão), em milésimos do tamanho da fonte, para os caracteres 32 a 126
const L_NORMAL = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const L_NEGRITO = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Caracteres fora do ASCII que existem na codificação WinAnsi (cp1252)
const WIN = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "•": 0x95, "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "™": 0x99 };

function codigo(ch) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c <= 126) return c;
    if (c >= 0xa0 && c <= 0xff) return c; // Latin-1 = WinAnsi nesse trecho (á, ç, ã, é, º...)
    if (WIN[ch]) return WIN[ch];
    return null;
}

// Tira o que a fonte não tem (emojis, etc.); troca aspas e travessões "exóticos" por equivalentes
export function limparTexto(t) {
    return String(t ?? "").replace(/\r/g, "").split("").map((ch) => (ch === "\n" ? ch : codigo(ch) != null ? ch : ch.normalize("NFD")[0] && codigo(ch.normalize("NFD")[0]) != null ? ch.normalize("NFD")[0] : "")).join("");
}

function larguraChar(ch, negrito) {
    const c = codigo(ch);
    const tabela = negrito ? L_NEGRITO : L_NORMAL;
    if (c == null) return 0;
    if (c >= 32 && c <= 126) return tabela[c - 32];
    // Letras acentuadas: mesma largura da letra base
    const base = ch.normalize("NFD")[0];
    const b = base.codePointAt(0);
    if (b >= 32 && b <= 126) return tabela[b - 32];
    return 556;
}

export function larguraTexto(t, tamanho, negrito = false) {
    let s = 0;
    for (const ch of limparTexto(t)) s += larguraChar(ch, negrito);
    return (s * tamanho) / 1000;
}

const esc = (t) => {
    let out = "";
    for (const ch of limparTexto(t)) {
        const c = codigo(ch);
        if (c == null) continue;
        if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
        else if (c < 128) out += ch;
        else out += "\\" + c.toString(8).padStart(3, "0");
    }
    return out;
};
const n = (v) => (Math.round(v * 100) / 100).toString();
const cor = (c, op) => (c ? c.map((x) => n(x / 255)).join(" ") + " " + op : "");

// Tamanho de um JPEG (lê o cabeçalho SOF)
export function tamanhoJpeg(b) {
    let i = 2;
    while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        const len = (b[i + 2] << 8) | b[i + 3];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
            return { altura: (b[i + 5] << 8) | b[i + 6], largura: (b[i + 7] << 8) | b[i + 8] };
        }
        i += 2 + len;
    }
    throw new Error("JPEG inválido");
}

export class PDF {
    constructor() {
        this.paginas = [];
        this.imagens = [];
        this.novaPagina();
    }
    novaPagina() { this.atual = []; this.paginas.push(this.atual); return this; }
    _y(y) { return A4.altura - y; }

    texto(t, x, y, { tamanho = 11, negrito = false, cor: c = [17, 24, 39] } = {}) {
        this.atual.push(`BT /${negrito ? "F2" : "F1"} ${n(tamanho)} Tf ${cor(c, "rg")} ${n(x)} ${n(this._y(y))} Td (${esc(t)}) Tj ET`);
        return this;
    }

    // Quebra o texto na largura dada; devolve o y depois da última linha
    paragrafo(t, x, y, largura, { tamanho = 11, negrito = false, cor: c, entrelinha = 1.4 } = {}) {
        const linhas = this.quebrar(t, largura, tamanho, negrito);
        for (const l of linhas) {
            if (y + tamanho > A4.altura - 40) { this.novaPagina(); y = 50; }
            this.texto(l, x, y + tamanho, { tamanho, negrito, cor: c });
            y += tamanho * entrelinha;
        }
        return y;
    }

    quebrar(t, largura, tamanho, negrito = false) {
        const linhas = [];
        for (const par of limparTexto(t).split("\n")) {
            let linha = "";
            for (const palavra of par.split(/\s+/).filter(Boolean)) {
                const tentativa = linha ? linha + " " + palavra : palavra;
                if (larguraTexto(tentativa, tamanho, negrito) <= largura || !linha) linha = tentativa;
                else { linhas.push(linha); linha = palavra; }
            }
            linhas.push(linha);
        }
        return linhas;
    }

    retangulo(x, y, w, h, { preenchimento, borda, espessura = 1 } = {}) {
        const op = preenchimento && borda ? "B" : preenchimento ? "f" : "S";
        this.atual.push(`q ${cor(preenchimento, "rg")} ${cor(borda, "RG")} ${n(espessura)} w ${n(x)} ${n(this._y(y + h))} ${n(w)} ${n(h)} re ${op} Q`);
        return this;
    }

    linha(x1, y1, x2, y2, { cor: c = [229, 231, 235], espessura = 1 } = {}) {
        this.atual.push(`q ${cor(c, "RG")} ${n(espessura)} w ${n(x1)} ${n(this._y(y1))} m ${n(x2)} ${n(this._y(y2))} l S Q`);
        return this;
    }

    // bytes: Uint8Array de um JPEG
    imagem(bytes, x, y, w, h) {
        const { largura, altura } = tamanhoJpeg(bytes);
        const nome = "Im" + (this.imagens.length + 1);
        this.imagens.push({ nome, bytes, largura, altura });
        this.atual.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this._y(y + h))} cm /${nome} Do Q`);
        return this;
    }

    gerar() {
        const partes = [];
        const offsets = [];
        let tamanho = 0;
        const add = (s) => { const b = typeof s === "string" ? latin1(s) : s; partes.push(b); tamanho += b.length; };
        const objetos = []; // [conteúdo string | {dict, stream}]
        const novo = (o) => { objetos.push(o); return objetos.length; };

        const catalogo = novo(null);
        const paginasId = novo(null);
        const f1 = novo("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
        const f2 = novo("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
        const imgIds = this.imagens.map((im) => novo({
            dict: `<< /Type /XObject /Subtype /Image /Width ${im.largura} /Height ${im.altura} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>`,
            stream: im.bytes
        }));
        const xobjs = this.imagens.map((im, i) => `/${im.nome} ${imgIds[i]} 0 R`).join(" ");
        const paginaIds = this.paginas.map((ops) => {
            const conteudo = latin1(ops.join("\n"));
            const c = novo({ dict: `<< /Length ${conteudo.length} >>`, stream: conteudo });
            return novo(`<< /Type /Page /Parent ${paginasId} 0 R /MediaBox [0 0 ${A4.largura} ${A4.altura}] /Contents ${c} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /XObject << ${xobjs} >> >> >>`);
        });
        objetos[catalogo - 1] = `<< /Type /Catalog /Pages ${paginasId} 0 R >>`;
        objetos[paginasId - 1] = `<< /Type /Pages /Kids [${paginaIds.map((p) => p + " 0 R").join(" ")}] /Count ${paginaIds.length} >>`;

        add("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
        objetos.forEach((o, i) => {
            offsets[i] = tamanho;
            if (typeof o === "string") add(`${i + 1} 0 obj\n${o}\nendobj\n`);
            else { add(`${i + 1} 0 obj\n${o.dict}\nstream\n`); add(o.stream); add("\nendstream\nendobj\n"); }
        });
        const xref = tamanho;
        add(`xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`);
        offsets.forEach((off) => add(String(off).padStart(10, "0") + " 00000 n \n"));
        add(`trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

        const out = new Uint8Array(tamanho);
        let p = 0;
        for (const b of partes) { out.set(b, p); p += b.length; }
        return out;
    }
}

function latin1(s) {
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
    return b;
}
