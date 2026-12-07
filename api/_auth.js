// Conferência do login (token do Firebase) usada pelas funções da Vercel. Arquivos que começam com "_"
// não viram endereço na Vercel.
// Chave PÚBLICA do Firebase (a mesma do navegador): serve só para conferir o token de quem chama.
export const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBNke_PEIspAvpJWAfG75PQbe1ROY3iLiI";

// { uid, email, nome, verificado } ou null
export async function quemEsta(token) {
    if (!token) return null;
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token })
    });
    if (!r.ok) return null;
    const u = (await r.json()).users?.[0];
    if (!u?.localId) return null;
    const provedores = (u.providerUserInfo || []).map((p) => p.providerId);
    // Google e Apple já confirmam o e-mail; quem cadastrou com e-mail e senha precisa confirmar pelo link
    const verificado = u.emailVerified === true || provedores.some((p) => p === "google.com" || p === "apple.com");
    return { uid: u.localId, email: String(u.email || "").toLowerCase(), nome: u.displayName || "", verificado };
}

export const tokenDo = (req) => String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");

export function permitido(email) {
    const lista = String(process.env.EMAILS_PERMITIDOS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!lista.length) return true;
    return lista.some((item) => (item.startsWith("@") ? email.endsWith(item) : email === item));
}
