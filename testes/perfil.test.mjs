// Testes dos dados do perfil e da função api/foto.js (sharp simulado).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarWhatsapp, formatarWhatsapp, mascararWhatsapp, validarNascimento, perfilCompleto } from "../assets/js/perfil-util.js";

test("WhatsApp: normaliza para +55 e recusa número inválido", () => {
    assert.equal(normalizarWhatsapp("(32) 99999-8888"), "+5532999998888");
    assert.equal(normalizarWhatsapp("+55 32 99999-8888"), "+5532999998888");
    assert.equal(normalizarWhatsapp("3232411234"), "+553232411234");
    assert.equal(normalizarWhatsapp("32 89999-8888"), null, "celular com 11 dígitos começa com 9");
    assert.equal(normalizarWhatsapp("99999-8888"), null, "sem DDD");
    assert.equal(normalizarWhatsapp("(02) 99999-8888"), null);
    assert.equal(formatarWhatsapp("+5532999998888"), "(32) 99999-8888");
    assert.equal(mascararWhatsapp("32999998888"), "(32) 99999-8888");
    // mesma regra do firestore.rules
    for (const n of ["+5532999998888", "+553232411234"]) assert.match(n, /^[+]55[1-9][0-9][0-9]{8,9}$/);
});

test("nascimento: data real, não no futuro, de 1900 em diante", () => {
    const hoje = new Date("2026-12-07T12:00:00Z");
    assert.equal(validarNascimento("1998-05-20", hoje), "");
    assert.match(validarNascimento("", hoje), /Informe/);
    assert.match(validarNascimento("1998-02-30", hoje), /inválida/);
    assert.match(validarNascimento("1890-01-01", hoje), /inválida/);
    assert.match(validarNascimento("2027-01-01", hoje), /futuro/);
    assert.ok(perfilCompleto({ nome: "Ana", whatsapp: "+5532999998888", nascimento: "1998-05-20", tipo: "aluno", cpf: "52998224725" }));
    assert.ok(!perfilCompleto({ nome: "Ana", whatsapp: "+5532999998888", nascimento: "1998-05-20" })); // sem tipo e CPF (contas antigas)
    assert.ok(!perfilCompleto({ nome: "Ana", whatsapp: "", nascimento: "1998-05-20" }));
});
