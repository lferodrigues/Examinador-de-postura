// Função da Vercel: guarda o vídeo (480p, com as correções desenhadas) e o relatório em PDF no Vercel Blob,
// por 30 dias. Depois disso o Blob apaga sozinho (ttlDays) e api/limpeza.js confere uma vez por dia.
//
//   POST   /api/video?tipo=video|pdf   Authorization: Bearer <token>   Content-Type: application/octet-stream
//          X-Formato: video/mp4 | video/webm | application/pdf      corpo: o arquivo (até 4,4 MB)
//          200 -> { url, expiraEm }
//   DELETE /api/video?url=<url do arquivo>    apaga um arquivo da própria pessoa
//
// Variável: BLOB_READ_WRITE_TOKEN (a Vercel cria ao conectar um Blob store PÚBLICO ao projeto).
// O endereço de cada arquivo tem um sufixo aleatório: só quem tem o link consegue abrir.
import { put, del } from "@vercel/blob";
import { quemEsta, tokenDo, permitido } from "./_auth.js";

export const DIAS = 30;
const MAX_BYTES = 4.4 * 1024 * 1024;           // limite de corpo das funções da Vercel é 4,5 MB
const FORMATOS = { "video/mp4": "mp4", "video/webm": "webm", "application/pdf": "pdf" };
const LIMITE_DIA = Number(process.env.VIDEOS_LIMITE_DIA) || 40; // envios por pessoa por dia (freio contra abuso)
const usos = new Map();

async function lerCorpo(req) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === "string") return Buffer.from(req.body, "binary");
    const partes = [];
    let total = 0;
    for await (const p of req) {
        total += p.length;
        if (total > MAX_BYTES) throw Object.assign(new Error("grande"), { status: 413 });
        partes.push(p);
    }
    return Buffer.concat(partes);
}

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    try {
        const quem = await quemEsta(tokenDo(req));
        if (!quem) return res.status(401).json({ erro: "Faça o login de novo." });
        if (!quem.verificado) return res.status(403).json({ erro: "Confirme o seu e-mail para salvar vídeos." });
        if (!permitido(quem.email)) return res.status(403).json({ erro: "Este e-mail não tem acesso." });
        const pasta = `videos/${quem.uid}/`;

        if (req.method === "DELETE") {
            const url = String(req.query?.url || new URL(req.url, "http://x").searchParams.get("url") || "");
            let caminho = "";
            try { caminho = decodeURIComponent(new URL(url).pathname.slice(1)); } catch { /* inválido */ }
            if (!/\.blob\.vercel-storage\.com$/.test(new URL(url, "http://x").hostname) || !caminho.startsWith(pasta)) {
                return res.status(403).json({ erro: "Esse arquivo não é seu." });
            }
            await del(url);
            return res.status(200).json({ ok: true });
        }
        if (req.method !== "POST") return res.status(405).json({ erro: "Use POST ou DELETE." });

        const formato = String(req.headers["x-formato"] || "").split(";")[0].trim().toLowerCase();
        const ext = FORMATOS[formato];
        if (!ext) return res.status(415).json({ erro: "Formato não aceito (use MP4, WebM ou PDF)." });
        const chave = quem.uid + ":" + new Date().toISOString().slice(0, 10);
        if ((usos.get(chave) || 0) >= LIMITE_DIA) return res.status(429).json({ erro: "Limite de envios de hoje atingido." });
        const corpo = await lerCorpo(req);
        if (!corpo.length) return res.status(400).json({ erro: "Arquivo vazio." });
        if (corpo.length > MAX_BYTES) return res.status(413).json({ erro: "Arquivo grande demais (máximo 4,4 MB)." });
        // Confere a "assinatura" do arquivo, para não aceitar qualquer coisa com o nome trocado
        const assinatura = corpo.subarray(0, 12);
        const ok = ext === "pdf" ? assinatura.toString("latin1").startsWith("%PDF")
            : ext === "webm" ? assinatura.readUInt32BE(0) === 0x1a45dfa3
            : assinatura.toString("latin1", 4, 8) === "ftyp";
        if (!ok) return res.status(415).json({ erro: "O arquivo não parece ser " + ext.toUpperCase() + "." });

        const blob = await put(`${pasta}${Date.now()}.${ext}`, corpo, {
            access: "public", addRandomSuffix: true, contentType: formato, ttlDays: DIAS, cacheControlMaxAge: 86400
        });
        usos.set(chave, (usos.get(chave) || 0) + 1);
        if (usos.size > 5000) usos.clear();
        return res.status(200).json({ url: blob.url, expiraEm: Date.now() + DIAS * 86400000 });
    } catch (e) {
        if (e.status === 413) return res.status(413).json({ erro: "Arquivo grande demais (máximo 4,4 MB)." });
        console.error("video:", e);
        return res.status(500).json({ erro: "Não consegui salvar o arquivo agora." });
    }
}
