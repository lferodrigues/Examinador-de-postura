// Regras do Realtime Database (database.rules.json) nos cenários de professor e aluno ligados pelo CPF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Banco } from "./_regras.mjs";
import {
    escritasPerfil, escritasNovoAlunoDoProfessor, escritasNovaFichaDoAluno, escritasAssumirFicha, escritasPedido,
    escritasAceitar, escritasRecusar, escritasDesligar, SERVIDOR, cpfValido, formatarCpf, mascararCpf, cpfMascarado
} from "../assets/js/ficha.js";
import { montarAnamnese, textoLimitacoes, resumoLimitacoes, pedeLiberacaoMedica } from "../assets/js/anamnese.js";

const REGRAS = JSON.parse(readFileSync(new URL("../database.rules.json", import.meta.url)));
const CPF_ANA = "52998224725", CPF_BIA = "11144477735", CPF_PROF = "39053344705", CPF_PROF2 = "16899535009";

const auth = (uid, email, verificado = true) => ({ uid, token: { email, email_verified: verificado } });
const PROF = auth("prof", "prof@x.com"), PROF2 = auth("prof2", "outro@x.com");
const ANA = auth("ana", "ana@x.com"), BIA = auth("bia", "bia@x.com"), INTRUSO = auth("intruso", "mal@x.com");

const perfil = (tipo, cpf, nome = "Pessoa") => ({
    nome, whatsapp: "+5532999998888", nascimento: "1995-03-10", provedor: "password", tipo, cpf,
    criadoEm: SERVIDOR, atualizadoEm: SERVIDOR
});

function bancoComContas() {
    const b = new Banco(REGRAS);
    b.escrever(PROF, escritasPerfil("prof", perfil("professor", CPF_PROF, "Prof. Carlos"), true));
    b.escrever(PROF2, escritasPerfil("prof2", perfil("professor", CPF_PROF2, "Prof. Dani"), true));
    b.escrever(ANA, escritasPerfil("ana", perfil("aluno", CPF_ANA, "Ana"), true));
    b.escrever(BIA, escritasPerfil("bia", perfil("aluno", CPF_BIA, "Bia"), true));
    return b;
}
const negado = (fn) => assert.throws(fn, /PERMISSION_DENIED|VALIDACAO/);
const anamnese = (quem) => ({
    ...montarAnamnese({ lesao: true, lesoes: [{ regiao: "joelho", lado: "direito", quando: "atual", dor: 4, descricao: "menisco" }], nivel: "iniciante", parq: { p5: true }, consentimento: true }),
    atualizadoEm: SERVIDOR, atualizadoPor: quem, atualizadoPorNome: "Quem preencheu"
});
const registro = (por) => ({ esporte: "musculacao", chave: "musculacao:agachamento-livre", movimento: "Agachamento livre", modo: "aovivo", tipo: "reps", repeticoes: 8, semErro: 6, aproveitamento: 75, erros: { e0: { texto: "Tronco", n: 2 } }, por, porNome: "X", criadoEm: SERVIDOR });

test("CPF: dígitos verificadores e máscaras", () => {
    assert.ok(cpfValido("529.982.247-25"));
    assert.ok(!cpfValido("529.982.247-24"));
    assert.ok(!cpfValido("111.111.111-11"));
    assert.equal(formatarCpf("52998224725"), "529.982.247-25");
    assert.equal(mascararCpf("5299822"), "529.982.2");
    assert.equal(cpfMascarado("52998224725"), "529.***.***-25");
});

test("perfil: um CPF por conta e CPF/tipo não mudam depois", () => {
    const b = bancoComContas();
    negado(() => b.escrever(INTRUSO, escritasPerfil("intruso", perfil("aluno", CPF_ANA), true))); // CPF já é da Ana
    negado(() => b.escrever(INTRUSO, escritasPerfil("intruso", perfil("aluno", CPF_ANA), false))); // sem reservar o CPF
    negado(() => b.escrever(ANA, escritasPerfil("ana", perfil("aluno", CPF_BIA), false)));
    negado(() => b.escrever(ANA, escritasPerfil("ana", perfil("professor", CPF_ANA), false)));
    b.escrever(ANA, escritasPerfil("ana", { ...perfil("aluno", CPF_ANA, "Ana Souza"), criadoEm: b.ler(ANA, "usuarios/ana/perfil/criadoEm") }, false));
    negado(() => b.ler(INTRUSO, "usuarios/ana/perfil"));
});

test("professor cadastra aluno novo, faz a anamnese e grava o histórico", () => {
    const b = bancoComContas();
    const prof = { uid: "prof", nome: "Prof. Carlos" };
    negado(() => b.escrever(ANA, escritasNovoAlunoDoProfessor({ uid: "ana", nome: "Ana" }, CPF_BIA, { nome: "Bia" }))); // aluno não é professor
    b.escrever(PROF, escritasNovoAlunoDoProfessor(prof, CPF_BIA, { nome: "Bia Lima", email: "Bia@X.com" }));
    assert.equal(b.ler(PROF, `alunos/${CPF_BIA}/dados/email`), "bia@x.com");
    assert.ok(b.ler(PROF, "professores/prof/alunos/" + CPF_BIA));
    b.escrever(PROF, { [`alunos/${CPF_BIA}/anamnese`]: anamnese("prof") });
    b.escrever(PROF, { [`alunos/${CPF_BIA}/historico/h1`]: registro("prof") });
    b.escrever(PROF, { [`alunos/${CPF_BIA}/historico/h1/pdf`]: "https://abc.public.blob.vercel-storage.com/videos/prof/2.pdf" });
    negado(() => b.escrever(PROF, { [`alunos/${CPF_BIA}/historico/h1`]: null })); // histórico não se apaga
    negado(() => b.escrever(PROF, { [`alunos/${CPF_BIA}/anamnese`]: { ...anamnese("prof"), consentimento: false } }));
    negado(() => b.escrever(PROF, { [`alunos/${CPF_BIA}/anamnese`]: anamnese("outra-pessoa") }));
    // Outro professor não vê nem cria por cima
    negado(() => b.ler(PROF2, `alunos/${CPF_BIA}`));
    negado(() => b.escrever(PROF2, escritasNovoAlunoDoProfessor({ uid: "prof2", nome: "Dani" }, CPF_BIA, { nome: "Bia" })));
    negado(() => b.escrever(PROF2, { [`alunos/${CPF_BIA}/historico/h2`]: registro("prof2") }));
    negado(() => b.escrever(PROF2, { [`professores/prof2/alunos/${CPF_BIA}`]: { nome: "Bia", desde: SERVIDOR } }));
});

test("aluno entra com o mesmo CPF e e-mail: assume a ficha e vê o que o professor gravou", () => {
    const b = bancoComContas();
    b.escrever(PROF, escritasNovoAlunoDoProfessor({ uid: "prof", nome: "Prof. Carlos" }, CPF_BIA, { nome: "Bia", email: "bia@x.com" }));
    b.escrever(PROF, { [`alunos/${CPF_BIA}/historico/h1`]: registro("prof") });
    negado(() => b.ler(BIA, `alunos/${CPF_BIA}`)); // ainda não ligada
    negado(() => b.escrever(BIA, escritasNovaFichaDoAluno("bia", CPF_BIA, { nome: "Bia" }))); // a ficha já existe
    negado(() => b.escrever(auth("bia", "bia@x.com", false), escritasAssumirFicha("bia", CPF_BIA))); // e-mail não confirmado
    b.escrever(BIA, escritasAssumirFicha("bia", CPF_BIA));
    assert.equal(b.ler(BIA, `alunos/${CPF_BIA}/historico/h1/por`), "prof");
    b.escrever(BIA, { [`alunos/${CPF_BIA}/historico/h2`]: registro("bia") });
    assert.equal(Object.keys(b.ler(PROF, `alunos/${CPF_BIA}/historico`)).length, 2); // o professor vê o treino da aluna
    negado(() => b.escrever(INTRUSO, escritasAssumirFicha("intruso", CPF_BIA)));
});

test("e-mail diferente: o aluno não assume a ficha do professor", () => {
    const b = bancoComContas();
    b.escrever(PROF, escritasNovoAlunoDoProfessor({ uid: "prof", nome: "Prof. Carlos" }, CPF_BIA, { nome: "Bia", email: "outro@email.com" }));
    negado(() => b.escrever(BIA, escritasAssumirFicha("bia", CPF_BIA)));
    // O professor corrige o e-mail e aí dá
    b.escrever(PROF, { [`alunos/${CPF_BIA}/dados/email`]: "bia@x.com" });
    b.escrever(BIA, escritasAssumirFicha("bia", CPF_BIA));
});

test("aluno com ficha própria: professor pede, aluno aceita, depois desliga", () => {
    const b = bancoComContas();
    b.escrever(ANA, escritasNovaFichaDoAluno("ana", CPF_ANA, { nome: "Ana", email: "ana@x.com" }));
    negado(() => b.escrever(INTRUSO, escritasNovaFichaDoAluno("intruso", CPF_BIA, { nome: "Bia" }))); // CPF que não é dele
    b.escrever(ANA, { [`alunos/${CPF_ANA}/anamnese`]: anamnese("ana") });
    const prof = { uid: "prof", nome: "Prof. Carlos", email: "prof@x.com" };
    negado(() => b.escrever(PROF, escritasNovoAlunoDoProfessor(prof, CPF_ANA, { nome: "Ana" })));
    negado(() => b.escrever(ANA, escritasPedido({ uid: "ana", nome: "Ana" }, CPF_ANA, "Ana"))); // aluno não manda pedido
    b.escrever(PROF, escritasPedido(prof, CPF_ANA, "Ana Souza"));
    negado(() => b.ler(PROF, `alunos/${CPF_ANA}/anamnese`));
    assert.equal(b.ler(ANA, `alunos/${CPF_ANA}/pedidos/prof/nome`), "Prof. Carlos");
    negado(() => b.escrever(PROF, { [`alunos/${CPF_ANA}/professores/prof`]: { nome: "Carlos", desde: SERVIDOR } })); // não se autoaceita
    b.escrever(ANA, escritasAceitar(CPF_ANA, "Ana", "prof", "Prof. Carlos"));
    assert.equal(b.ler(PROF, `alunos/${CPF_ANA}/anamnese/lesoes/l0/regiao`), "joelho");
    assert.ok(b.ler(PROF, `professores/prof/alunos/${CPF_ANA}`));
    assert.equal(b.ler(PROF, "professores/prof/pendentes"), null);
    b.escrever(PROF, { [`alunos/${CPF_ANA}/historico/h1`]: registro("prof") });
    // Aluna tira o professor: ele perde o acesso
    b.escrever(ANA, escritasDesligar(CPF_ANA, "prof"));
    negado(() => b.ler(PROF, `alunos/${CPF_ANA}`));
    // Segundo professor: aluna recusa
    b.escrever(PROF2, escritasPedido({ uid: "prof2", nome: "Dani" }, CPF_ANA, "Ana"));
    b.escrever(ANA, escritasRecusar(CPF_ANA, "prof2"));
    assert.equal(b.ler(ANA, `alunos/${CPF_ANA}/pedidos`), null);
});

test("professor tira o aluno da lista", () => {
    const b = bancoComContas();
    b.escrever(PROF, escritasNovoAlunoDoProfessor({ uid: "prof", nome: "Prof. Carlos" }, CPF_BIA, { nome: "Bia" }));
    b.escrever(PROF, escritasDesligar(CPF_BIA, "prof"));
    negado(() => b.ler(PROF, `alunos/${CPF_BIA}`));
    assert.equal(b.ler(PROF, "professores/prof/alunos"), null);
});

test("anamnese: limitações para a IA e alerta do PAR-Q", () => {
    const a = anamnese("ana");
    assert.equal(resumoLimitacoes(a), "joelho direito (atual)");
    assert.match(textoLimitacoes(a), /^Lesões: joelho direito, lesão atual, dor 4\/10, menisco\. .*PAR-Q com resposta sim: .*ossos.*Nível: iniciante\.$/);
    assert.ok(pedeLiberacaoMedica(a));
    assert.throws(() => montarAnamnese({ lesao: true, lesoes: [], consentimento: true }), /onde é a lesão/);
    assert.throws(() => montarAnamnese({ lesao: false }), /autorizar/);
    assert.equal(textoLimitacoes(montarAnamnese({ lesao: false, consentimento: true })), "");
});
