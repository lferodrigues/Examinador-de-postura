// Validação e formatação dos dados do perfil (sem Firebase nem tela: dá para testar no Node).
// As mesmas regras estão em database.rules.json (o banco recusa o que fugir delas).

const so = (t) => String(t || "").replace(/\D/g, "");

// WhatsApp do Brasil -> "+55DDNNNNNNNNN" (ou null se inválido). Aceita com ou sem 55, com ou sem máscara.
export function normalizarWhatsapp(texto) {
    let d = so(texto);
    if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
    if (d.length !== 10 && d.length !== 11) return null;
    if (!/^[1-9][0-9]/.test(d) || d[0] === "0") return null;
    if (d.length === 11 && d[2] !== "9") return null; // celular com 9 dígitos começa com 9
    return "+55" + d;
}

// "+5532999998888" -> "(32) 99999-8888"
export function formatarWhatsapp(e164) {
    const d = so(e164).replace(/^55/, "");
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return e164 || "";
}

// Máscara enquanto digita
export function mascararWhatsapp(texto) {
    const d = so(texto).slice(0, 11);
    if (d.length <= 2) return d ? "(" + d : "";
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// Data de nascimento "AAAA-MM-DD": precisa existir, não ser no futuro e ser de 1900 em diante
export function validarNascimento(iso, hoje = new Date()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "Informe a data de nascimento.";
    const [a, m, d] = iso.split("-").map(Number);
    const data = new Date(Date.UTC(a, m - 1, d));
    if (data.getUTCFullYear() !== a || data.getUTCMonth() !== m - 1 || data.getUTCDate() !== d) return "Data de nascimento inválida.";
    if (a < 1900) return "Data de nascimento inválida.";
    if (data > hoje) return "A data de nascimento não pode ser no futuro.";
    return "";
}

export const idade = (iso, hoje = new Date()) => {
    const [a, m, d] = iso.split("-").map(Number);
    let i = hoje.getFullYear() - a;
    if (hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d)) i--;
    return i;
};

// Completo = tem os dados básicos, o tipo de conta (aluno ou professor) e o CPF
export const perfilCompleto = (p) => !!(p && p.nome && p.whatsapp && p.nascimento && (p.tipo === "aluno" || p.tipo === "professor") && /^\d{11}$/.test(p.cpf || ""));

export const FOTO_PREFIXO = "data:image/webp;base64,";
export const FOTO_MAX = 200000; // caracteres (~150 KB); uma foto 256 × 256 em WebP fica em ~15 a 40 KB
