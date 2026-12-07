// Função da Vercel: converte a foto de perfil para WebP 256 × 256.
// Só é usada quando o navegador não sabe gerar WebP sozinho (Safari no iPhone e no Mac).
//
//   POST /api/foto   Authorization: Bearer <token de login do Firebase>   { "imagem": "data:image/jpeg;base64,..." }
//   200 -> { "foto": "data:image/webp;base64,..." }
//
// A foto NÃO é guardada aqui: volta para o navegador, que grava no Firestore (usuarios/{uid}).
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBNke_PEIspAvpJWAfG75PQbe1ROY3iLiI";
const MAX_BYTES = 3 * 1024 * 1024;

async function logado(token) {
    if (!token) return false;
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token })
    });
    return r.ok && !!(await r.json()).users?.[0]?.localId;
}

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
    let corpo;
    try { corpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; }
    catch { return res.status(400).json({ erro: "Pedido inválido." }); }
    const m = /^data:image\/(jpeg|png|webp|heic|heif);base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.imagem || ""));
    if (!m) return res.status(400).json({ erro: "Envie uma imagem JPEG ou PNG." });
    const entrada = Buffer.from(m[2], "base64");
    if (!entrada.length || entrada.length > MAX_BYTES) return res.status(413).json({ erro: "Imagem grande demais." });
    try {
        if (!(await logado(String(req.headers.authorization || "").replace(/^Bearer\s+/i, "")))) {
            return res.status(401).json({ erro: "Faça o login de novo." });
        }
        const sharp = (await import("sharp")).default;
        const saida = await sharp(entrada, { limitInputPixels: 40e6 })
            .rotate()                                            // respeita a orientação da foto do celular
            .resize(256, 256, { fit: "cover", position: "attention" })
            .webp({ quality: 80 })
            .toBuffer();
        return res.status(200).json({ foto: "data:image/webp;base64," + saida.toString("base64") });
    } catch (e) {
        console.error("foto:", e);
        return res.status(422).json({ erro: "Não consegui converter a foto. Tente outra imagem." });
    }
}
