// Função da Vercel (agendada, 1 vez por dia; vercel.json -> crons): apaga do Blob os vídeos e PDFs com
// mais de 30 dias. É uma segunda garantia: os arquivos já são enviados com ttlDays: 30.
// Protegida por CRON_SECRET (a Vercel manda "Authorization: Bearer <CRON_SECRET>" nas chamadas agendadas).
import { list, del } from "@vercel/blob";

const DIAS = 30;

export default async function handler(req, res) {
    const segredo = process.env.CRON_SECRET;
    if (segredo && req.headers.authorization !== "Bearer " + segredo) return res.status(401).json({ erro: "Não autorizado." });
    const limite = Date.now() - DIAS * 86400000;
    let cursor, apagados = 0, vistos = 0;
    try {
        do {
            const r = await list({ prefix: "videos/", cursor, limit: 1000 });
            vistos += r.blobs.length;
            const velhos = r.blobs.filter((b) => new Date(b.uploadedAt).getTime() < limite).map((b) => b.url);
            if (velhos.length) { await del(velhos); apagados += velhos.length; }
            cursor = r.hasMore ? r.cursor : undefined;
        } while (cursor);
        return res.status(200).json({ vistos, apagados });
    } catch (e) {
        console.error("limpeza:", e);
        return res.status(500).json({ erro: "Falhou", vistos, apagados });
    }
}
