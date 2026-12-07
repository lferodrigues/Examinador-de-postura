// Avaliador simples das regras do Realtime Database, só para os testes (sem emulador).
// Cobre o que database.rules.json usa: .read/.write em cascata, .validate em todos os nós
// escritos e nos nós acima deles, variáveis $, root/data/newData, auth, now, update em vários caminhos.
// As expressões das regras são quase JavaScript; os métodos de texto do Firebase
// (matches, beginsWith, contains) entram só durante a avaliação.

const partes = (p) => String(p).split("/").filter(Boolean);
const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));

function ler(arvore, caminho) {
    let n = arvore;
    for (const k of caminho) { if (n == null || typeof n !== "object") return null; n = n[k]; }
    return n ?? null;
}

function gravar(arvore, caminho, valor) {
    if (!caminho.length) return valor == null ? {} : clone(valor);
    let n = arvore;
    for (const k of caminho.slice(0, -1)) { if (n[k] == null || typeof n[k] !== "object") n[k] = {}; n = n[k]; }
    if (valor == null) delete n[caminho.at(-1)]; else n[caminho.at(-1)] = clone(valor);
    return arvore;
}

// Tira nós vazios (no Firebase, um objeto sem filhos não existe)
function limpar(n) {
    if (n == null || typeof n !== "object") return n;
    for (const k of Object.keys(n)) { n[k] = limpar(n[k]); if (n[k] == null) delete n[k]; }
    return Object.keys(n).length ? n : null;
}

class Snap {
    constructor(arvore, caminho) { this.arvore = arvore; this.caminho = caminho; }
    val() { const v = ler(this.arvore, this.caminho); return v === undefined ? null : v; }
    child(p) { return new Snap(this.arvore, [...this.caminho, ...partes(p)]); }
    parent() { return new Snap(this.arvore, this.caminho.slice(0, -1)); }
    exists() { return this.val() != null; }
    hasChild(p) { return this.child(p).exists(); }
    hasChildren(lista) {
        const v = this.val();
        if (!lista) return !!v && typeof v === "object" && Object.keys(v).length > 0;
        return lista.every((k) => this.child(k).exists());
    }
    isString() { return typeof this.val() === "string"; }
    isNumber() { return typeof this.val() === "number"; }
    isBoolean() { return typeof this.val() === "boolean"; }
}

function avaliar(expr, ctx) {
    if (expr === true || expr === false) return expr;
    const nomes = Object.keys(ctx);
    const S = String.prototype;
    const antes = { matches: S.matches, beginsWith: S.beginsWith, contains: S.contains };
    S.matches = function (re) { return re.test(String(this)); };
    S.beginsWith = function (t) { return String(this).startsWith(t); };
    S.contains = function (t) { return String(this).includes(t); };
    try {
        // eslint-disable-next-line no-new-func
        return new Function(...nomes, `"use strict"; return (${expr});`)(...nomes.map((n) => ctx[n])) === true;
    } catch {
        return false; // erro na regra = negado (como no Firebase)
    } finally {
        Object.assign(S, antes);
        for (const k of Object.keys(antes)) if (antes[k] === undefined) delete S[k];
    }
}

// Percorre as regras seguindo o caminho; devolve [{ regras, caminho, vars }] da raiz até o nó
function trilha(regras, caminho) {
    const nos = [{ regras, caminho: [], vars: {} }];
    let atual = regras, vars = {};
    for (let i = 0; i < caminho.length; i++) {
        if (!atual) break;
        const k = caminho[i];
        let prox = atual[k];
        if (prox === undefined) {
            const coringa = Object.keys(atual).find((c) => c.startsWith("$"));
            if (coringa) { prox = atual[coringa]; vars = { ...vars, [coringa]: k }; }
        }
        atual = prox;
        nos.push({ regras: atual || null, caminho: caminho.slice(0, i + 1), vars });
    }
    return nos;
}

export class Banco {
    constructor(regras, dados = {}) {
        this.regras = regras.rules;
        this.dados = clone(dados);
        this.agora = 1_800_000_000_000;
    }

    ctx(auth, vars, caminho, antes, depois) {
        return {
            auth, now: this.agora,
            root: new Snap(antes, []),
            data: new Snap(antes, caminho),
            newData: new Snap(depois, caminho),
            ...vars
        };
    }

    ler(auth, caminho) {
        const c = partes(caminho);
        const ok = trilha(this.regras, c).some((n) => n.regras?.[".read"] !== undefined && avaliar(n.regras[".read"], this.ctx(auth, n.vars, n.caminho, this.dados, this.dados)));
        if (!ok) throw Object.assign(new Error("PERMISSION_DENIED leitura " + caminho), { code: "PERMISSION_DENIED" });
        return clone(ler(this.dados, c));
    }

    // escritas: { "caminho": valor, ... } (como update() na raiz). Tudo ou nada.
    escrever(auth, escritas) {
        const antes = this.dados;
        let depois = clone(antes) || {};
        const resolver = (v) => (v && typeof v === "object" ? (v[".sv"] === "timestamp" ? this.agora : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolver(x)]))) : v);
        for (const [p, v] of Object.entries(escritas)) depois = gravar(depois, partes(p), resolver(v));
        depois = limpar(depois) || {};
        for (const p of Object.keys(escritas)) {
            const c = partes(p);
            const nos = trilha(this.regras, c);
            // .write: basta uma regra verdadeira no caminho (da raiz até o nó escrito)
            const pode = nos.some((n) => n.regras?.[".write"] !== undefined && avaliar(n.regras[".write"], this.ctx(auth, n.vars, n.caminho, antes, depois)));
            if (!pode) throw Object.assign(new Error("PERMISSION_DENIED escrita " + p), { code: "PERMISSION_DENIED" });
            // .validate: nós acima do caminho e todos os nós do que foi escrito (só se o novo valor existe)
            const validar = (n) => {
                if (!n.regras || ler(depois, n.caminho) == null) return true;
                const v = n.regras[".validate"];
                return v === undefined || avaliar(v, this.ctx(auth, n.vars, n.caminho, antes, depois));
            };
            for (const n of nos) if (!validar(n)) throw Object.assign(new Error("VALIDACAO " + n.caminho.join("/")), { code: "PERMISSION_DENIED" });
            const descer = (regras, caminho, vars) => {
                const valor = ler(depois, caminho);
                if (valor == null || typeof valor !== "object") return;
                for (const k of Object.keys(valor)) {
                    let r = regras?.[k], vs = vars;
                    if (r === undefined && regras) {
                        const coringa = Object.keys(regras).find((c2) => c2.startsWith("$"));
                        if (coringa) { r = regras[coringa]; vs = { ...vars, [coringa]: k }; }
                    }
                    const no = { regras: r || null, caminho: [...caminho, k], vars: vs };
                    if (!validar(no)) throw Object.assign(new Error("VALIDACAO " + no.caminho.join("/")), { code: "PERMISSION_DENIED" });
                    descer(r, no.caminho, vs);
                }
            };
            const ultimo = nos.at(-1);
            if (nos.length === c.length + 1) descer(ultimo.regras, c, ultimo.vars);
        }
        this.dados = depois;
    }
}
