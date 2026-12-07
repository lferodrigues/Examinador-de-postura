// Fichas dos alunos (ligadas pelo CPF), anamnese e telas do professor e do aluno.
// - Professor: botão "Alunos" no topo, lista, cadastro de alunos (sem limite), escolhe um aluno e treina com ele.
// - Aluno: só a própria ficha; aceita ou recusa pedidos de professores.
// - Antes do primeiro treino, a anamnese é obrigatória. As limitações dela vão para a IA (correção adaptada).
import {
    garantirFichaDoAluno, carregarFicha, salvarAnamnese, salvarDadosDoAluno, listarAlunos, cadastrarAluno, cancelarPedido,
    aceitarPedido, recusarPedido, desligar, historicoRecente
} from "./perfil.js?v=4";
import { cpfValido, soDigitos, mascararCpf, formatarCpf, cpfMascarado } from "./ficha.js?v=1";
import {
    REGIOES, LADOS, CONDICOES, PARQ, montarAnamnese, formularioDe, textoLimitacoes, resumoLimitacoes, pedeLiberacaoMedica, lesoesDe
} from "./anamnese.js?v=1";
import { normalizarWhatsapp, formatarWhatsapp, mascararWhatsapp, validarNascimento } from "./perfil-util.js?v=2";
import { ESPORTES } from "./esportes.js?v=1";

const $ = (id) => document.getElementById(id);
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

let ctx = null;      // { aviso, mostrarView(id), mostrarEsportes(), aoMudarAluno(atual) }
let conta = null;    // { user, perfil } de quem está logado
let atual = null;    // aluno em foco: { cpf, nome, ficha, limitacoes, resumo, bloqueio }
let lista = { alunos: [], pendentes: [] };
let editando = null; // CPF do aluno cujos dados o professor está editando
let depoisDaAnamnese = null;
let lesoesForm = [];

export const ehProfessor = () => conta?.perfil?.tipo === "professor";
export const alunoAtual = () => atual;
const nomeConta = () => conta?.perfil?.nome || conta?.user?.displayName || "";

function mensagem(form, texto, tipo = "erro") {
    const m = form.querySelector(".msg");
    m.textContent = texto;
    m.className = "msg " + tipo;
    m.hidden = !texto;
}

async function ocupado(botao, tarefa) {
    const antes = botao.innerHTML;
    botao.disabled = true;
    botao.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Aguarde...';
    try { return await tarefa(); } finally { botao.disabled = false; botao.innerHTML = antes; }
}

const erroDoBanco = (e) => (/permission/i.test(e?.code || e?.message || "")
    ? "O banco recusou. Confira os dados (e se as regras do banco foram publicadas)."
    : e?.message || "Não consegui salvar.");

/* =================== Entrada =================== */

export function configurarFichas(c) {
    ctx = c;
    ligar();
}

export function sairDasFichas() {
    conta = null; atual = null; lista = { alunos: [], pendentes: [] };
}

// Depois do login (perfil completo)
export async function entrarNasFichas(user, perfil) {
    conta = { user, perfil };
    $("topo-alunos").hidden = !ehProfessor();
    if (ehProfessor()) {
        if (atual && lista.alunos.some((a) => a.cpf === atual.cpf)) return ctx.mostrarEsportes();
        atual = null;
        mudouAluno();
        return abrirAlunos();
    }
    let r;
    try { r = await garantirFichaDoAluno(user, perfil); }
    catch (e) { r = { ok: false, erro: e }; }
    if (!r.ok) {
        atual = {
            cpf: perfil.cpf, nome: perfil.nome, ficha: null,
            bloqueio: r.motivo === "email"
                ? `Este CPF já tem uma ficha criada por um professor, com outro e-mail. Peça para ele colocar o e-mail ${user.email || "da sua conta"} no seu cadastro e entre de novo.`
                : "Não consegui abrir a sua ficha agora. Confira a internet e entre de novo."
        };
        mudouAluno();
        return ctx.mostrarEsportes();
    }
    await selecionar(perfil.cpf);
    if (atual && !atual.ficha?.anamnese) return abrirAnamnese({ primeira: true });
    ctx.mostrarEsportes();
}

// Antes de abrir um esporte: tem aluno em foco e anamnese? Senão, leva para o passo que falta.
export function prontoParaTreinar(continuar) {
    if (atual?.bloqueio) { ctx.aviso(atual.bloqueio); return false; }
    if (!atual) { if (ehProfessor()) abrirAlunos(); return false; }
    if (!atual.ficha?.anamnese) { abrirAnamnese({ primeira: true, depois: continuar }); return false; }
    return true;
}

async function selecionar(cpf) {
    const ficha = await carregarFicha(cpf);
    const nome = ficha.dados?.nome || lista.alunos.find((a) => a.cpf === cpf)?.nome || conta?.perfil?.nome || "";
    atual = { cpf, nome, ficha };
    calcularLimitacoes();
    mudouAluno();
}

function calcularLimitacoes() {
    const a = atual?.ficha?.anamnese;
    atual.limitacoes = textoLimitacoes(a);
    atual.resumo = resumoLimitacoes(a);
    atual.lesao = lesoesDe(a).length > 0;
}

function mudouAluno() {
    desenharFicha();
    ctx.aoMudarAluno?.(atual, ehProfessor());
}

/* =================== Professor: alunos =================== */

export async function abrirAlunos() {
    ctx.mostrarView("view-alunos");
    $("alunos-busca").value = "";
    $("alunos-lista").replaceChildren(itemCarregando());
    try {
        lista = await listarAlunos(conta.user.uid);
    } catch (e) {
        $("alunos-lista").replaceChildren();
        ctx.aviso(erroDoBanco(e));
        return;
    }
    desenharAlunos();
}

function itemCarregando() {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "Carregando os alunos...";
    return li;
}

function desenharAlunos() {
    const busca = $("alunos-busca").value.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const filtra = (a) => !busca || a.nome.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(busca) || soDigitos(busca) && a.cpf.startsWith(soDigitos(busca));
    const alunos = lista.alunos.filter(filtra);
    $("alunos-lista").replaceChildren(...alunos.map((a) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.className = "aluno-item";
        b.innerHTML = '<span class="ficha-avatar"></span><div><strong></strong><small></small></div><i class="fa-solid fa-chevron-right"></i>';
        b.querySelector(".ficha-avatar").textContent = (a.nome[0] || "?").toUpperCase();
        b.querySelector("strong").textContent = a.nome;
        b.querySelector("small").textContent = "CPF " + cpfMascarado(a.cpf);
        b.addEventListener("click", () => abrirAluno(a.cpf, b));
        li.append(b);
        return li;
    }));
    $("alunos-vazio").hidden = lista.alunos.length > 0;
    $("alunos-pendentes-bloco").hidden = !lista.pendentes.length;
    $("alunos-pendentes").replaceChildren(...lista.pendentes.map((p) => {
        const li = document.createElement("li");
        li.className = "aluno-item pendente";
        li.innerHTML = '<span class="ficha-avatar"><i class="fa-solid fa-hourglass-half"></i></span><div><strong></strong><small></small></div><button type="button" class="link">Cancelar</button>';
        li.querySelector("strong").textContent = p.nome;
        li.querySelector("small").textContent = "CPF " + cpfMascarado(p.cpf) + " · pedido enviado";
        li.querySelector("button").addEventListener("click", async () => {
            await cancelarPedido(conta.user.uid, p.cpf).catch((e) => ctx.aviso(erroDoBanco(e)));
            abrirAlunos();
        });
        return li;
    }));
}

async function abrirAluno(cpf, botao) {
    try {
        await ocupado(botao, () => selecionar(cpf));
    } catch (e) {
        ctx.aviso(erroDoBanco(e));
        return abrirAlunos();
    }
    if (!atual.ficha?.anamnese) return abrirAnamnese({ primeira: true });
    ctx.mostrarEsportes();
}

function abrirFormAluno(cpf = null) {
    editando = cpf;
    const d = cpf ? atual?.ficha?.dados || {} : {};
    $("aluno-form-titulo").textContent = cpf ? "Dados do aluno" : "Novo aluno";
    $("aluno-form-salvar").innerHTML = cpf ? '<i class="fa-solid fa-floppy-disk"></i> Salvar' : '<i class="fa-solid fa-floppy-disk"></i> Salvar e fazer a anamnese';
    $("aluno-nome").value = d.nome || "";
    $("aluno-cpf").value = cpf ? formatarCpf(cpf) : "";
    $("aluno-cpf").readOnly = !!cpf;
    $("aluno-email").value = d.email || "";
    $("aluno-whatsapp").value = d.whatsapp ? formatarWhatsapp(d.whatsapp) : "";
    $("aluno-nascimento").value = d.nascimento || "";
    mensagem($("form-aluno"), "");
    ctx.mostrarView("view-aluno-form");
    $("aluno-nome").focus();
}

async function salvarFormAluno(e) {
    e.preventDefault();
    const f = e.currentTarget;
    const nome = $("aluno-nome").value.trim().replace(/\s+/g, " ");
    const cpf = editando || soDigitos($("aluno-cpf").value);
    const email = $("aluno-email").value.trim().toLowerCase();
    const whatsTexto = $("aluno-whatsapp").value.trim();
    const whatsapp = whatsTexto ? normalizarWhatsapp(whatsTexto) : "";
    const nascimento = $("aluno-nascimento").value;
    if (nome.length < 2) return mensagem(f, "Digite o nome do aluno.");
    if (!editando && !cpfValido(cpf)) return mensagem(f, "CPF inválido. Confira os números.");
    if (email && !emailValido(email)) return mensagem(f, "E-mail inválido.");
    if (whatsTexto && !whatsapp) return mensagem(f, "WhatsApp inválido. Ex.: (32) 99999-9999.");
    if (nascimento) { const err = validarNascimento(nascimento); if (err) return mensagem(f, err); }
    const dados = { nome, email, whatsapp, nascimento };
    const botao = $("aluno-form-salvar");
    if (editando) {
        try {
            atual.ficha.dados = await ocupado(botao, () => salvarDadosDoAluno(cpf, dados, atual.ficha.dados));
            atual.nome = nome;
            mudouAluno();
            ctx.aviso("Dados do aluno salvos.");
            return ctx.mostrarEsportes();
        } catch (err) { return mensagem(f, erroDoBanco(err)); }
    }
    if (lista.alunos.some((a) => a.cpf === cpf)) {
        ctx.aviso("Este aluno já está na sua lista.");
        return abrirAluno(cpf, botao);
    }
    if (cpf === conta.perfil.cpf) return mensagem(f, "Esse é o seu próprio CPF.");
    try {
        const prof = { uid: conta.user.uid, nome: nomeConta(), email: conta.user.email || "" };
        const r = await ocupado(botao, () => cadastrarAluno(prof, cpf, dados));
        if (r === "pedido") {
            ctx.aviso("Este CPF já tem ficha no Vandinho. Enviamos um pedido: quando o aluno aceitar no app dele, ele aparece na sua lista.");
            return abrirAlunos();
        }
        lista.alunos.push({ cpf, nome, desde: Date.now() });
        await selecionar(cpf);
        abrirAnamnese({ primeira: true });
    } catch (err) { mensagem(f, erroDoBanco(err)); }
}

/* =================== Ficha (topo da tela dos esportes) =================== */

function desenharFicha() {
    const caixa = $("ficha");
    caixa.hidden = !atual;
    if (!atual) return;
    const prof = ehProfessor();
    const f = atual.ficha;
    $("ficha-inicial").textContent = (atual.nome[0] || "?").toUpperCase();
    $("ficha-nome").textContent = prof ? atual.nome : "Sua ficha";
    $("ficha-sub").textContent = prof
        ? "CPF " + cpfMascarado(atual.cpf) + (f?.conta ? " · tem login próprio" : "")
        : atual.nome + " · CPF " + cpfMascarado(atual.cpf);
    $("ficha-trocar").hidden = !prof;
    $("ficha-dados").hidden = !prof;
    $("ficha-remover").hidden = !prof;
    $("ficha-anamnese").hidden = !!atual.bloqueio;
    $("ficha-historico-btn").hidden = !!atual.bloqueio;

    const alertas = [];
    if (atual.bloqueio) alertas.push(atual.bloqueio);
    else if (!f?.anamnese) alertas.push("Responda a anamnese antes do primeiro treino.");
    else if (pedeLiberacaoMedica(f.anamnese)) alertas.push("Pela anamnese (PAR-Q), é recomendado ter liberação médica antes de treinar.");
    $("ficha-alerta").textContent = alertas.join(" ");
    $("ficha-alerta").hidden = !alertas.length;
    $("ficha-adaptado").textContent = atual.resumo ? "Correções adaptadas para: " + atual.resumo + "." : "";
    $("ficha-adaptado").hidden = !atual.resumo;

    // Aluno: pedidos de professores e professores ligados
    const pedidos = prof || !f ? [] : Object.entries(f.pedidos || {});
    $("ficha-pedidos").hidden = !pedidos.length;
    $("ficha-pedidos").replaceChildren(...pedidos.map(([uid, p]) => {
        const d = document.createElement("div");
        d.className = "ficha-pedido";
        d.innerHTML = '<span><i class="fa-solid fa-chalkboard-user"></i> <b></b> quer acompanhar os seus treinos. Se aceitar, ele vê a sua anamnese e o seu histórico.</span>' +
            '<button type="button" class="btn btn-primario">Aceitar</button><button type="button" class="btn btn-secundario">Recusar</button>';
        d.querySelector("b").textContent = p.nome + (p.email ? ` (${p.email})` : "");
        const [aceitar, recusar] = d.querySelectorAll("button");
        aceitar.addEventListener("click", () => ocupado(aceitar, async () => {
            await aceitarPedido(atual.cpf, atual.nome, uid, p.nome).catch((e) => ctx.aviso(erroDoBanco(e)));
            await selecionar(atual.cpf);
            ctx.aviso("Pronto! " + p.nome + " agora acompanha os seus treinos.");
        }));
        recusar.addEventListener("click", () => ocupado(recusar, async () => {
            await recusarPedido(atual.cpf, uid).catch((e) => ctx.aviso(erroDoBanco(e)));
            await selecionar(atual.cpf);
        }));
        return d;
    }));
    const profs = prof || !f ? [] : Object.entries(f.professores || {});
    $("ficha-professores").hidden = !profs.length;
    $("ficha-professores").replaceChildren(...profs.map(([uid, p]) => {
        const linha = document.createElement("p");
        linha.innerHTML = '<i class="fa-solid fa-chalkboard-user"></i> <span></span><button type="button" class="link">Remover</button>';
        linha.querySelector("span").textContent = "Professor: " + p.nome;
        linha.querySelector("button").addEventListener("click", async () => {
            if (!confirm(`Remover ${p.nome}? Ele deixa de ver a sua ficha e o seu histórico.`)) return;
            await desligar(atual.cpf, uid).catch((e) => ctx.aviso(erroDoBanco(e)));
            await selecionar(atual.cpf);
        });
        return linha;
    }));
    $("ficha-historico").hidden = true;
}

async function alternarHistorico() {
    const ul = $("ficha-historico");
    if (!ul.hidden) { ul.hidden = true; return; }
    ul.hidden = false;
    ul.replaceChildren(itemCarregando());
    try {
        const itens = await historicoRecente(atual.cpf, 15);
        if (!itens.length) {
            const li = document.createElement("li");
            li.textContent = "Ainda não tem nenhuma análise. Escolha um esporte e faça o primeiro teste.";
            return ul.replaceChildren(li);
        }
        ul.replaceChildren(...itens.map((h) => {
            const li = document.createElement("li");
            const quando = h.criadoEm ? new Date(h.criadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "";
            const nota = h.tipo === "tempo" ? `${h.aproveitamento ?? 0}% do tempo em boa posição` : h.aproveitamento != null ? `${h.aproveitamento}% sem erro` : "";
            li.innerHTML = '<div><strong></strong><small></small></div>';
            li.querySelector("strong").textContent = `${ESPORTES[h.esporte]?.nome || h.esporte}: ${h.movimento}`;
            li.querySelector("small").textContent = [quando, h.repeticoes != null ? h.repeticoes + " rep." : "", nota, h.porNome ? "por " + h.porNome : ""].filter(Boolean).join(" · ");
            if (h.pdf && (!h.expiraEm || h.expiraEm > Date.now())) {
                const a = document.createElement("a");
                a.href = h.pdf; a.target = "_blank"; a.rel = "noopener";
                a.innerHTML = '<i class="fa-solid fa-file-pdf"></i> PDF';
                li.append(a);
            }
            return li;
        }));
    } catch (e) {
        ul.replaceChildren();
        ctx.aviso(erroDoBanco(e));
    }
}

/* =================== Anamnese =================== */

function abrirAnamnese({ primeira = false, depois = null } = {}) {
    depoisDaAnamnese = depois;
    const prof = ehProfessor();
    $("anamnese-titulo").textContent = prof ? "Anamnese de " + atual.nome : "Sua anamnese";
    $("anamnese-sub").textContent = (primeira ? "Antes do primeiro treino, responda a anamnese. " : "") +
        "Com estas respostas, o Vandinho adapta a correção dos movimentos às lesões e limitações" + (prof ? " do aluno." : ".");
    const f = formularioDe(atual.ficha?.anamnese);
    $("an-objetivo").value = f.objetivo;
    $("an-nivel").value = f.nivel;
    document.querySelector(`input[name="an-lesao"][value="${f.lesao ? "sim" : "nao"}"]`).checked = true;
    lesoesForm = f.lesoes.length ? f.lesoes.map((l) => ({ ...l })) : [];
    desenharLesoes();
    $("an-cirurgia").value = f.cirurgia;
    document.querySelectorAll("#an-condicoes input").forEach((c) => { c.checked = !!f.condicoes[c.value]; });
    $("an-outras").value = f.outrasCondicoes;
    $("an-medicamentos").value = f.medicamentos;
    Object.keys(PARQ).forEach((q) => { document.querySelector(`input[name="an-${q}"][value="${f.parq[q] ? "sim" : "nao"}"]`).checked = true; });
    $("an-observacoes").value = f.observacoes;
    $("an-consentimento").checked = f.consentimento;
    $("anamnese-voltar").hidden = primeira && !prof;
    mensagem($("form-anamnese"), "");
    ctx.mostrarView("view-anamnese");
}

function opcoes(obj, atualValor) {
    const rotulo = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "Não se aplica");
    return Object.entries(obj).map(([v, t]) => `<option value="${v}"${v === atualValor ? " selected" : ""}>${rotulo(t)}</option>`).join("");
}

function desenharLesoes() {
    const sim = document.querySelector('input[name="an-lesao"]:checked').value === "sim";
    $("an-lesoes").hidden = !sim;
    if (sim && !lesoesForm.length) lesoesForm.push({ regiao: "joelho", lado: "direito", quando: "atual", dor: "", descricao: "" });
    $("an-lesoes-lista").replaceChildren(...lesoesForm.map((l, i) => {
        const d = document.createElement("div");
        d.className = "an-lesao";
        d.innerHTML = `
            <label>Onde<select data-k="regiao">${opcoes(REGIOES, l.regiao)}</select></label>
            <label>Lado<select data-k="lado">${opcoes(LADOS, l.lado || "nao-se-aplica")}</select></label>
            <label>É<select data-k="quando"><option value="atual"${l.quando !== "antiga" ? " selected" : ""}>Atual</option><option value="antiga"${l.quando === "antiga" ? " selected" : ""}>Antiga</option></select></label>
            <label>Dor hoje (0 a 10)<input type="number" data-k="dor" min="0" max="10" inputmode="numeric" placeholder="0 a 10"></label>
            <label class="an-largo">Qual lesão? <input type="text" data-k="descricao" maxlength="200" placeholder="Ex.: menisco, tendinite, hérnia de disco"></label>
            ${lesoesForm.length > 1 ? '<button type="button" class="link">Remover</button>' : ""}`;
        d.querySelector('[data-k="dor"]').value = l.dor ?? "";
        d.querySelector('[data-k="descricao"]').value = l.descricao || "";
        d.querySelectorAll("[data-k]").forEach((c) => c.addEventListener("input", () => { lesoesForm[i][c.dataset.k] = c.value; }));
        d.querySelector(".link")?.addEventListener("click", () => { lesoesForm.splice(i, 1); desenharLesoes(); });
        return d;
    }));
}

function montarFormularioAnamnese() {
    $("an-condicoes").innerHTML = Object.entries(CONDICOES).map(([v, t]) => `<label class="check"><input type="checkbox" value="${v}"><span>${t}</span></label>`).join("");
    $("an-parq").innerHTML = Object.entries(PARQ).map(([q, t]) => `
        <div class="an-parq-item"><span>${t}</span>
            <div class="an-sim-nao">
                <label class="opcao"><input type="radio" name="an-${q}" value="nao" checked><span>Não</span></label>
                <label class="opcao"><input type="radio" name="an-${q}" value="sim"><span>Sim</span></label>
            </div>
        </div>`).join("");
}

async function salvarFormAnamnese(e) {
    e.preventDefault();
    const f = e.currentTarget;
    const lesao = document.querySelector('input[name="an-lesao"]:checked').value === "sim";
    let a;
    try {
        a = montarAnamnese({
            lesao, lesoes: lesao ? lesoesForm : [],
            objetivo: $("an-objetivo").value, nivel: $("an-nivel").value, cirurgia: $("an-cirurgia").value,
            condicoes: Object.fromEntries([...document.querySelectorAll("#an-condicoes input")].map((c) => [c.value, c.checked])),
            outrasCondicoes: $("an-outras").value, medicamentos: $("an-medicamentos").value,
            parq: Object.fromEntries(Object.keys(PARQ).map((q) => [q, document.querySelector(`input[name="an-${q}"]:checked`).value === "sim"])),
            observacoes: $("an-observacoes").value, consentimento: $("an-consentimento").checked
        });
    } catch (err) { return mensagem(f, err.message); }
    try {
        atual.ficha.anamnese = await ocupado(f.querySelector("[type=submit]"), () => salvarAnamnese(atual.cpf, a, conta.user, nomeConta()));
    } catch (err) { return mensagem(f, erroDoBanco(err)); }
    calcularLimitacoes();
    mudouAluno();
    ctx.aviso(pedeLiberacaoMedica(a) ? "Anamnese salva. Pelo PAR-Q, procure liberação médica antes de treinar." : "Anamnese salva.");
    const depois = depoisDaAnamnese;
    depoisDaAnamnese = null;
    ctx.mostrarEsportes();
    depois?.();
}

/* =================== Eventos =================== */

function ligar() {
    montarFormularioAnamnese();
    $("topo-alunos").addEventListener("click", () => abrirAlunos());
    $("ficha-trocar").addEventListener("click", () => abrirAlunos());
    $("alunos-novo").addEventListener("click", () => abrirFormAluno());
    $("alunos-busca").addEventListener("input", desenharAlunos);
    $("aluno-form-cancelar").addEventListener("click", () => (editando ? ctx.mostrarEsportes() : abrirAlunos()));
    $("form-aluno").addEventListener("submit", salvarFormAluno);
    $("aluno-cpf").addEventListener("input", (e) => { if (!e.target.readOnly) e.target.value = mascararCpf(e.target.value); });
    $("aluno-whatsapp").addEventListener("input", (e) => { e.target.value = mascararWhatsapp(e.target.value); });
    $("aluno-nascimento").max = new Date().toISOString().slice(0, 10);
    $("ficha-anamnese").addEventListener("click", () => abrirAnamnese());
    $("ficha-historico-btn").addEventListener("click", alternarHistorico);
    $("ficha-dados").addEventListener("click", () => abrirFormAluno(atual.cpf));
    $("ficha-remover").addEventListener("click", async () => {
        if (!confirm(`Tirar ${atual.nome} da sua lista? Você deixa de ver a ficha e o histórico dele.`)) return;
        try { await desligar(atual.cpf, conta.user.uid); }
        catch (e) { return ctx.aviso(erroDoBanco(e)); }
        atual = null;
        mudouAluno();
        abrirAlunos();
    });
    document.querySelectorAll('input[name="an-lesao"]').forEach((r) => r.addEventListener("change", desenharLesoes));
    $("an-lesao-mais").addEventListener("click", () => {
        if (lesoesForm.length >= 8) return;
        lesoesForm.push({ regiao: "joelho", lado: "nao-se-aplica", quando: "atual", dor: "", descricao: "" });
        desenharLesoes();
    });
    $("form-anamnese").addEventListener("submit", salvarFormAnamnese);
    $("anamnese-voltar").addEventListener("click", () => {
        depoisDaAnamnese = null;
        if (atual?.ficha?.anamnese) ctx.mostrarEsportes();
        else if (ehProfessor()) abrirAlunos();
        else ctx.mostrarEsportes();
    });
}
