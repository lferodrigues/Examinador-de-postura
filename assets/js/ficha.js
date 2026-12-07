// Ficha do aluno, ligada pelo CPF (sem Firebase: só monta as escritas, para testar no Node).
//
// Banco (Realtime Database):
//   cpfs/{cpf}                      = uid da conta dona do CPF (um CPF por conta)
//   alunos/{cpf}/dados              nome, email, whatsapp, nascimento, criadoPor, criadoEm
//   alunos/{cpf}/conta              uid do próprio aluno, quando ele tem login
//   alunos/{cpf}/professores/{uid}  professores que acompanham o aluno (nome, desde)
//   alunos/{cpf}/pedidos/{uid}      professor pedindo para acompanhar um aluno que já tem cadastro
//   alunos/{cpf}/anamnese           anamnese (lesões etc.)
//   alunos/{cpf}/historico/{id}     análises (de qualquer um: aluno ou professor)
//   professores/{uid}/alunos/{cpf}  lista do professor;  professores/{uid}/pendentes/{cpf}: pedidos enviados
//
// Quem vê a ficha: o próprio aluno (conta) e os professores ligados a ela.
// - Professor cadastra um CPF novo: a ficha nasce ligada a ele.
// - Aluno entra depois com o mesmo CPF: a conta dele se liga à ficha se o e-mail confirmado for o
//   mesmo que o professor colocou no cadastro.
// - CPF que já tem ficha: o professor manda um pedido e só passa a ver quando o aluno aceita.

export const SERVIDOR = { ".sv": "timestamp" };

export function soDigitos(t) { return String(t || "").replace(/\D/g, ""); }

// Confere os dígitos verificadores do CPF
export function cpfValido(t) {
    const c = soDigitos(t);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (const n of [9, 10]) {
        let soma = 0;
        for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
        const dv = ((soma * 10) % 11) % 10;
        if (dv !== Number(c[n])) return false;
    }
    return true;
}

export function formatarCpf(t) {
    const c = soDigitos(t);
    return c.length === 11 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : t || "";
}

// Mostra só o começo e o fim (lista do professor)
export function cpfMascarado(t) {
    const c = soDigitos(t);
    return c.length === 11 ? `${c.slice(0, 3)}.***.***-${c.slice(9)}` : "";
}

export function mascararCpf(t) {
    const c = soDigitos(t).slice(0, 11);
    if (c.length <= 3) return c;
    if (c.length <= 6) return `${c.slice(0, 3)}.${c.slice(3)}`;
    if (c.length <= 9) return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6)}`;
    return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

const sem = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ""));

// Perfil da conta (+ reserva do CPF na primeira vez)
export function escritasPerfil(uid, perfil, cpfNovo) {
    const e = { [`usuarios/${uid}/perfil`]: perfil };
    if (cpfNovo) e[`cpfs/${perfil.cpf}`] = uid;
    return e;
}

function dadosDaFicha(uid, d) {
    return sem({
        nome: d.nome, email: d.email ? String(d.email).trim().toLowerCase() : null,
        whatsapp: d.whatsapp || null, nascimento: d.nascimento || null,
        criadoPor: uid, criadoEm: SERVIDOR
    });
}

// Professor cadastra um aluno novo (CPF sem ficha)
export function escritasNovoAlunoDoProfessor(prof, cpf, dados) {
    return {
        [`alunos/${cpf}/dados`]: dadosDaFicha(prof.uid, dados),
        [`alunos/${cpf}/professores/${prof.uid}`]: { nome: prof.nome, desde: SERVIDOR },
        [`professores/${prof.uid}/alunos/${cpf}`]: { nome: dados.nome, desde: SERVIDOR }
    };
}

// Aluno com login cria a própria ficha (CPF sem ficha)
export function escritasNovaFichaDoAluno(uid, cpf, dados) {
    return {
        [`alunos/${cpf}/dados`]: dadosDaFicha(uid, dados),
        [`alunos/${cpf}/conta`]: uid
    };
}

// Aluno com login assume a ficha que um professor criou (mesmo e-mail)
export function escritasAssumirFicha(uid, cpf) {
    return { [`alunos/${cpf}/conta`]: uid };
}

// Professor pede para acompanhar um CPF que já tem ficha
export function escritasPedido(prof, cpf, nomeDigitado) {
    return {
        [`alunos/${cpf}/pedidos/${prof.uid}`]: sem({ nome: prof.nome, email: prof.email || null, criadoEm: SERVIDOR }),
        [`professores/${prof.uid}/pendentes/${cpf}`]: { nome: nomeDigitado, criadoEm: SERVIDOR }
    };
}

// Aluno aceita / recusa o pedido de um professor
export function escritasAceitar(cpf, nomeAluno, profUid, nomeProf) {
    return {
        [`alunos/${cpf}/professores/${profUid}`]: { nome: nomeProf, desde: SERVIDOR },
        [`professores/${profUid}/alunos/${cpf}`]: { nome: nomeAluno, desde: SERVIDOR },
        [`alunos/${cpf}/pedidos/${profUid}`]: null,
        [`professores/${profUid}/pendentes/${cpf}`]: null
    };
}

export function escritasRecusar(cpf, profUid) {
    return { [`alunos/${cpf}/pedidos/${profUid}`]: null, [`professores/${profUid}/pendentes/${cpf}`]: null };
}

// Desfaz o vínculo (o aluno tira o professor, ou o professor tira o aluno da lista)
export function escritasDesligar(cpf, profUid) {
    return { [`alunos/${cpf}/professores/${profUid}`]: null, [`professores/${profUid}/alunos/${cpf}`]: null };
}
