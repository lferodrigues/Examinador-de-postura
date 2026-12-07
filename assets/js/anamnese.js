// Anamnese do aluno (sem Firebase nem tela: dá para testar no Node).
// O texto das limitações vai para a IA, que adapta a correção dos movimentos.

export const REGIOES = {
    joelho: "Joelho", ombro: "Ombro", lombar: "Coluna lombar", cervical: "Coluna cervical (pescoço)",
    quadril: "Quadril", tornozelo: "Tornozelo", punho: "Punho/mão", cotovelo: "Cotovelo", outra: "Outra"
};
export const LADOS = { direito: "direito", esquerdo: "esquerdo", ambos: "dos dois lados", "nao-se-aplica": "" };
export const CONDICOES = {
    hipertensao: "Pressão alta", diabetes: "Diabetes", cardiaca: "Problema no coração",
    respiratoria: "Asma ou problema respiratório", gestante: "Gestante"
};
export const NIVEIS = { iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado" };

// PAR-Q: questionário de prontidão para atividade física
export const PARQ = {
    p1: "Algum médico já disse que você tem um problema de coração e que só deve fazer atividade física com supervisão de profissionais de saúde?",
    p2: "Você sente dor no peito quando faz atividade física?",
    p3: "No último mês, você sentiu dor no peito quando fez atividade física?",
    p4: "Você perde o equilíbrio por causa de tontura ou já perdeu a consciência?",
    p5: "Você tem algum problema nos ossos ou nas articulações que pode piorar com a atividade física?",
    p6: "Você toma algum remédio para pressão ou para o coração?",
    p7: "Existe alguma outra razão para você não fazer atividade física?"
};

const MAX_LESOES = 8;
const corta = (t, n) => String(t || "").trim().replace(/\s+/g, " ").slice(0, n);

// Dados do formulário -> objeto para o banco (sem atualizadoEm/Por, que o perfil.js põe). Lança erro com a mensagem.
export function montarAnamnese(f) {
    const lesoes = (f.lesoes || []).filter((l) => l && REGIOES[l.regiao]).slice(0, MAX_LESOES).map((l) => {
        const o = { regiao: l.regiao, quando: l.quando === "antiga" ? "antiga" : "atual" };
        if (LADOS[l.lado] !== undefined) o.lado = l.lado;
        const dor = Number(l.dor);
        if (l.dor !== "" && l.dor != null && Number.isFinite(dor)) o.dor = Math.max(0, Math.min(10, Math.round(dor)));
        if (corta(l.descricao, 200)) o.descricao = corta(l.descricao, 200);
        return o;
    });
    if (f.lesao && !lesoes.length) throw new Error("Marque onde é a lesão (ou responda que não tem lesão).");
    if (!f.consentimento) throw new Error("Para salvar, é preciso autorizar o uso destas informações de saúde.");
    const a = { lesao: !!f.lesao && lesoes.length > 0, consentimento: true };
    if (a.lesao) a.lesoes = Object.fromEntries(lesoes.map((l, i) => ["l" + i, l]));
    if (NIVEIS[f.nivel]) a.nivel = f.nivel;
    for (const [k, n] of [["objetivo", 200], ["cirurgia", 300], ["outrasCondicoes", 200], ["medicamentos", 300], ["observacoes", 500]]) {
        if (corta(f[k], n)) a[k] = corta(f[k], n);
    }
    const condicoes = Object.fromEntries(Object.keys(CONDICOES).filter((c) => f.condicoes?.[c]).map((c) => [c, true]));
    if (Object.keys(condicoes).length) a.condicoes = condicoes;
    const parq = Object.fromEntries(Object.keys(PARQ).map((q) => [q, !!f.parq?.[q]]));
    a.parq = parq;
    return a;
}

const lista = (o) => (Array.isArray(o) ? o : Object.values(o || {}));

export function lesoesDe(a) {
    return a?.lesao ? lista(a.lesoes).filter((l) => l && REGIOES[l.regiao]) : [];
}

export function respostasSimParq(a) {
    return Object.keys(PARQ).filter((q) => a?.parq?.[q]);
}

// Precisa de liberação médica antes de treinar? (PAR-Q com algum "sim")
export const pedeLiberacaoMedica = (a) => respostasSimParq(a).length > 0;

export function descreverLesao(l) {
    const lado = LADOS[l.lado] ? " " + LADOS[l.lado] : "";
    const partes = [REGIOES[l.regiao].toLowerCase() + lado, l.quando === "antiga" ? "lesão antiga" : "lesão atual"];
    if (l.dor != null) partes.push(`dor ${l.dor}/10`);
    if (l.descricao) partes.push(l.descricao);
    return partes.join(", ");
}

// Resumo curto para a tela ("Adaptado para: joelho direito (lesão atual)")
export function resumoLimitacoes(a) {
    return lesoesDe(a).map((l) => REGIOES[l.regiao].toLowerCase() + (LADOS[l.lado] ? " " + LADOS[l.lado] : "") + (l.quando === "antiga" ? " (antiga)" : " (atual)")).join("; ");
}

// Texto para a IA (vazio se não há nada que mude a correção)
export function textoLimitacoes(a) {
    if (!a) return "";
    const t = [];
    const lesoes = lesoesDe(a);
    if (lesoes.length) t.push("Lesões: " + lesoes.map(descreverLesao).join("; ") + ".");
    if (a.cirurgia) t.push("Cirurgias: " + a.cirurgia + ".");
    const cond = Object.keys(CONDICOES).filter((c) => a.condicoes?.[c]).map((c) => CONDICOES[c].toLowerCase());
    if (a.outrasCondicoes) cond.push(a.outrasCondicoes);
    if (cond.length) t.push("Condições de saúde: " + cond.join(", ") + ".");
    if (a.medicamentos) t.push("Medicamentos: " + a.medicamentos + ".");
    const parq = respostasSimParq(a);
    if (parq.length) t.push("PAR-Q com resposta sim: " + parq.map((q) => PARQ[q]).join(" ") + " (precisa de liberação médica).");
    if (a.nivel) t.push("Nível: " + NIVEIS[a.nivel].toLowerCase() + ".");
    if (a.observacoes) t.push("Observações: " + a.observacoes + ".");
    return t.join(" ").slice(0, 1200);
}

// Formulário a partir do que está no banco (para editar)
export function formularioDe(a) {
    return {
        lesao: !!a?.lesao, lesoes: lesoesDe(a), nivel: a?.nivel || "", objetivo: a?.objetivo || "",
        cirurgia: a?.cirurgia || "", condicoes: { ...(a?.condicoes || {}) }, outrasCondicoes: a?.outrasCondicoes || "",
        medicamentos: a?.medicamentos || "", parq: { ...(a?.parq || {}) }, observacoes: a?.observacoes || "",
        consentimento: !!a?.consentimento
    };
}
