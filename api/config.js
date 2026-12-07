// Função da Vercel: configuração PÚBLICA do Firebase para o navegador.
//   GET /api/config -> { apiKey, authDomain, projectId, appId, ... }
// Esses valores não são senhas (o Firebase foi feito para eles ficarem no navegador); a proteção
// vem dos "Domínios autorizados" do Firebase Authentication. Ficam nas variáveis da Vercel para
// você não precisar mexer no código.
export default function handler(req, res) {
    const e = process.env;
    const cfg = {
        apiKey: e.FIREBASE_API_KEY,
        authDomain: e.FIREBASE_AUTH_DOMAIN,
        projectId: e.FIREBASE_PROJECT_ID,
        appId: e.FIREBASE_APP_ID,
        messagingSenderId: e.FIREBASE_MESSAGING_SENDER_ID,
        storageBucket: e.FIREBASE_STORAGE_BUCKET
    };
    if (!cfg.apiKey || !cfg.authDomain || !cfg.projectId || !cfg.appId) {
        return res.status(503).json({ erro: "Faltam as variáveis do Firebase na Vercel (FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID e FIREBASE_APP_ID)." });
    }
    Object.keys(cfg).forEach((k) => cfg[k] === undefined && delete cfg[k]);
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(200).json(cfg);
}
