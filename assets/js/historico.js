// Histórico de análises: transforma o resumo de uma série num registro pequeno (para o
// banco) e compara com o teste anterior do mesmo movimento (evolução na tela, na fala
// do Vandinho e no PDF). Sem Firebase nem câmera: dá para testar no Node.

const MAX_ERROS = 6;
const LIMIAR = { aproveitamento: 5, amplitude: 3, erro: 10 }; // diferença mínima para dizer que mudou

// "Agachamento (de frente: joelhos)" -> "agachamento-de-frente-joelhos"
export function chaveDoMovimento(esporte, nome) {
    const n = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    return `${esporte}:${n || "movimento"}`;
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);

// resumo (de criarSessao().resumo) -> registro para usuarios/{uid}/historico/{id}
// opcoes: { esporte, movimento, modo, maiorMelhor } (maiorMelhor: amplitude maior é melhor?)
export function registroDoResumo(resumo, { esporte, movimento, modo, maiorMelhor = null }) {
    const r = resumo || {};
    const reg = {
        esporte,
        chave: chaveDoMovimento(esporte, movimento),
        movimento: String(movimento || "").slice(0, 120),
        modo,
        tipo: "reps",
        duracaoSeg: num(r.duracaoSeg),
        qualidade: num(parseInt(r.qualidadeMedicao, 10))
    };
    let erros = [];
    if (Array.isArray(r.analise)) {
        reg.tipo = "analise";
        const ok = r.analise.filter((t) => t.startsWith("OK")).length;
        reg.aproveitamento = pct(ok, r.analise.length);
        erros = r.analise.filter((t) => !t.startsWith("OK")).map((t) => ({ texto: t.replace(/^Atenção:\s*/, "").replace(/\s*\([^)]*\)$/, ""), n: 1 }));
    } else if (r.tempoTotalSeg != null) {
        reg.tipo = "tempo";
        reg.tempoTotalSeg = num(r.tempoTotalSeg);
        reg.tempoBomSeg = num(r.tempoEmBoaPosicaoSeg);
        reg.aproveitamento = pct(reg.tempoBomSeg || 0, reg.tempoTotalSeg);
        erros = (r.erros || []).map((e) => ({ texto: e.texto, n: num(e.segundos) || 0 }));
    } else {
        if (r.modo && String(r.modo).startsWith("livre")) reg.tipo = "livre";
        reg.repeticoes = num(r.repeticoes) ?? 0;
        reg.semErro = num(r.repeticoesSemErro) ?? 0;
        reg.aproveitamento = pct(reg.semErro, reg.repeticoes);
        if (r.amplitude?.media != null) {
            reg.amplitude = Math.round(r.amplitude.media);
            reg.amplitudeMedida = String(r.amplitude.medida || "").slice(0, 60);
            // Modo livre: amplitude = quanto a articulação se moveu (maior é melhor)
            reg.amplitudeMaiorMelhor = reg.tipo === "livre" ? true : maiorMelhor ?? (r.amplitude.melhor != null && r.amplitude.pior != null ? r.amplitude.melhor > r.amplitude.pior : null);
        }
        if (r.passosPorMinuto) reg.passosPorMinuto = num(r.passosPorMinuto);
        if (r.segundosPorRepeticao) reg.segPorRep = num(r.segundosPorRepeticao);
        erros = (r.erros || []).map((e) => ({ texto: e.texto, n: num(e.emQuantasRepeticoes) || 0 }));
    }
    reg.erros = erros.filter((e) => e.texto).sort((a, b) => b.n - a.n).slice(0, MAX_ERROS)
        .map((e) => ({ texto: String(e.texto).slice(0, 120), n: Math.max(0, Math.round(e.n)) }));
    for (const k of Object.keys(reg)) if (reg[k] == null || (Array.isArray(reg[k]) && !reg[k].length)) delete reg[k];
    return reg;
}

// Frequência de um erro: % das repetições (ou do tempo) em que apareceu
function frequencia(reg, erro) {
    if (!erro) return 0;
    if (reg.tipo === "tempo") return pct(erro.n, reg.tempoTotalSeg) ?? 0;
    if (reg.tipo === "analise") return 100;
    return pct(erro.n, reg.repeticoes) ?? 0;
}

const listaErros = (reg) => (Array.isArray(reg.erros) ? reg.erros : Object.values(reg.erros || {}));

function tendencia(antes, agora, maiorMelhor, limiar) {
    if (antes == null || agora == null) return null;
    const d = agora - antes;
    if (Math.abs(d) < limiar) return "igual";
    if (maiorMelhor == null) return d > 0 ? "subiu" : "desceu";
    return (d > 0) === maiorMelhor ? "melhorou" : "piorou";
}

// Compara o teste de agora com o anterior do mesmo movimento.
// -> { quando, itens: [{ rotulo, antes, agora, unidade, tendencia }], corrigidos, novos, persistentes, melhorou, piorou, frase }
export function compararComAnterior(atual, anterior) {
    if (!atual || !anterior) return null;
    const itens = [];
    const add = (rotulo, antes, agora, unidade, maiorMelhor, limiar = 1) => {
        if (antes == null && agora == null) return;
        itens.push({ rotulo, antes: antes ?? null, agora: agora ?? null, unidade, tendencia: tendencia(antes, agora, maiorMelhor, limiar) });
    };
    if (atual.tipo === "tempo" || anterior.tipo === "tempo") {
        add("Tempo em boa posição", anterior.aproveitamento, atual.aproveitamento, "%", true, LIMIAR.aproveitamento);
        add("Tempo total", anterior.tempoTotalSeg, atual.tempoTotalSeg, "s", true, 2);
    } else if (atual.tipo === "analise" || anterior.tipo === "analise") {
        add("Pontos da postura em ordem", anterior.aproveitamento, atual.aproveitamento, "%", true, LIMIAR.aproveitamento);
    } else {
        add("Repetições sem erro", anterior.aproveitamento, atual.aproveitamento, "%", true, LIMIAR.aproveitamento);
        add("Repetições", anterior.repeticoes, atual.repeticoes, "", null, 1);
        if (atual.amplitudeMedida === anterior.amplitudeMedida || anterior.amplitude == null || atual.amplitude == null) {
            add("Amplitude média", anterior.amplitude, atual.amplitude, "°", atual.amplitudeMaiorMelhor ?? anterior.amplitudeMaiorMelhor ?? null, LIMIAR.amplitude);
        }
        add("Passos por minuto", anterior.passosPorMinuto, atual.passosPorMinuto, "", null, 3);
    }

    const errosAntes = listaErros(anterior), errosAgora = listaErros(atual);
    const achar = (lista, t) => lista.find((e) => e.texto === t);
    const corrigidos = errosAntes.filter((e) => !achar(errosAgora, e.texto)).map((e) => e.texto);
    const novos = errosAgora.filter((e) => !achar(errosAntes, e.texto)).map((e) => e.texto);
    const persistentes = errosAgora.filter((e) => achar(errosAntes, e.texto)).map((e) => {
        const antes = frequencia(anterior, achar(errosAntes, e.texto)), agora = frequencia(atual, e);
        return { texto: e.texto, antes, agora, tendencia: tendencia(antes, agora, false, LIMIAR.erro) };
    });

    const contagem = (t) => itens.filter((i) => i.tendencia === t).length + persistentes.filter((p) => p.tendencia === t).length;
    const melhorou = contagem("melhorou") + corrigidos.length;
    const piorou = contagem("piorou") + novos.length;

    const principal = itens[0];
    let frase;
    if (principal?.antes != null && principal?.agora != null) {
        const d = principal.agora - principal.antes;
        frase = `${principal.rotulo}: de ${principal.antes}% para ${principal.agora}%` + (d ? ` (${d > 0 ? "+" : ""}${d} pontos)` : " (igual)") + ".";
    } else frase = "";
    if (corrigidos.length) frase += ` Corrigiu: ${corrigidos.join("; ")}.`;
    if (novos.length) frase += ` Apareceu: ${novos.join("; ")}.`;
    const veredito = melhorou > piorou ? "Você evoluiu desde o último teste!" : piorou > melhorou ? "Desta vez caiu um pouco em relação ao último teste." : "Resultado parecido com o do último teste.";

    return { quando: anterior.criadoEm ?? null, itens, corrigidos, novos, persistentes, melhorou, piorou, veredito, frase: frase.trim() };
}

// Versão curta para a IA (vai junto do resumo da série)
export function comparacaoParaIA(c, testesAnteriores) {
    if (!c) return null;
    return {
        testesAnterioresDesteMovimento: testesAnteriores,
        dataDoUltimoTeste: c.quando ? new Date(c.quando).toISOString().slice(0, 10) : null,
        veredito: c.veredito,
        medidas: c.itens.map((i) => `${i.rotulo}: ${i.antes ?? "-"}${i.unidade} -> ${i.agora ?? "-"}${i.unidade} (${i.tendencia ?? "sem comparação"})`),
        errosCorrigidos: c.corrigidos,
        errosNovos: c.novos,
        errosQueContinuam: c.persistentes.map((p) => `${p.texto}: ${p.antes}% -> ${p.agora}% (${p.tendencia})`)
    };
}

// Texto curto do último teste (tela de escolha do movimento)
export function textoUltimoTeste(reg) {
    if (!reg) return "";
    const d = reg.criadoEm ? new Date(reg.criadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
    const partes = [];
    if (reg.tipo === "tempo") partes.push(`${reg.aproveitamento ?? 0}% do tempo em boa posição`);
    else if (reg.tipo === "analise") partes.push(`${reg.aproveitamento ?? 0}% dos pontos em ordem`);
    else {
        if (reg.repeticoes != null) partes.push(`${reg.repeticoes} rep.`);
        if (reg.aproveitamento != null) partes.push(`${reg.aproveitamento}% sem erro`);
        if (reg.passosPorMinuto) partes.push(`${reg.passosPorMinuto} passos/min`);
    }
    return `Último teste${d ? " (" + d + ")" : ""}: ${partes.join(" · ")}. Faça de novo para ver a sua evolução.`;
}
