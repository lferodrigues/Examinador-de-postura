// Esportes do Vandinho: movimentos de cada um, dicas de câmera e a BASE DE CONHECIMENTO que a IA recebe
// (api/vandinho.js coloca o texto do esporte escolhido no prompt). Usado no navegador e no servidor.
//
// Movimento: { nome, regra?: id de postura-regras.js (regra própria), regraFixa?: regra pronta no formato da IA }
// Sem regra: o Vandinho monta a correção daquele movimento com a IA (uma vez) e, se não der, usa o modo livre.
//
// Revisado em dezembro de 2026. Fontes das regras de competição: ITF (beach tennis, regras e guia oficial),
// IBJJF (mudanças de regras para 2027), IFMA (regras e pontuação do muaythai) e guias de cadência de corrida (2026).

export const ATUALIZADO_EM = "dezembro de 2026";

export const ESPORTES = {
    "musculacao": {
        nome: "Musculação", icone: "fa-dumbbell",
        resumo: "Agachamento, supino, remada, terra e mais",
        camera: "De lado para quase tudo (de frente para elevação lateral e para ver joelhos no agachamento), a 2–3 m, com o corpo inteiro no quadro.",
        movimentos: [
            { nome: "Agachamento livre", regra: "agachamento" },
            { nome: "Agachamento (de frente: joelhos)", regra: "agachamentoFrente" },
            { nome: "Supino reto" }, { nome: "Levantamento terra" }, { nome: "Remada curvada" },
            { nome: "Desenvolvimento com halteres" }, { nome: "Elevação lateral" }, { nome: "Afundo" }, { nome: "Stiff" },
            { nome: "Rosca direta", regra: "rosca" }, { nome: "Flexão de braço", regra: "flexao" }, { nome: "Prancha", regra: "prancha" },
            { nome: "Postura em pé", regra: "postura" }
        ],
        conhecimento: `MUSCULAÇÃO — fundamentos que você deve usar:
- Técnica antes de carga: amplitude completa e controlada, coluna neutra (sem arredondar a lombar nem hiperestender), respiração (expira na fase de esforço; em cargas altas, manobra de bracing com abdômen firme).
- Agachamento: pés na largura dos ombros ou um pouco mais, pontas levemente para fora; joelhos acompanham a direção dos pés (evitar valgo, joelho "para dentro"); calcanhar no chão; descer até a coxa paralela ou abaixo se a mobilidade permitir, sem perder a coluna neutra ("butt wink" exagerado = parar um pouco antes); tronco inclina naturalmente, mas o peito não deve "cair".
- Levantamento terra e stiff: barra perto do corpo, quadril como dobradiça, coluna neutra do início ao fim; no terra os joelhos dobram mais; no stiff joelhos semiflexionados e a descida vai até onde a lombar continua neutra.
- Supino: escápulas retraídas e deprimidas, pés firmes, barra desce na linha do peito/mamilos, cotovelos ~45–70° do tronco (não abrir a 90°), punho alinhado ao antebraço.
- Remada curvada: tronco inclinado e estável (não "balançar"), puxar com as costas levando os cotovelos para trás, sem encolher os ombros.
- Desenvolvimento: sem hiperestender a lombar, antebraço vertical, terminar com os braços alinhados acima da cabeça.
- Elevação lateral: cotovelos levemente dobrados, subir até a linha dos ombros, sem impulso do tronco.
- Afundo: passo estável, joelho da frente alinhado ao pé, tronco ereto, joelho de trás desce perto do chão.
- Progressão: aumentar carga só quando a técnica se mantém em todas as repetições; cadência controlada na descida (2–3 s) ajuda a técnica.`
    },
    "funcional": {
        nome: "Funcional", icone: "fa-bolt",
        resumo: "Burpee, swing, afundo, mountain climber",
        camera: "De lado na maioria dos exercícios, a 2–3 m, corpo inteiro no quadro. Para polichinelo, de frente.",
        movimentos: [
            { nome: "Burpee" }, { nome: "Agachamento com salto" }, { nome: "Afundo alternado" }, { nome: "Kettlebell swing" },
            { nome: "Mountain climber" }, { nome: "Polichinelo" }, { nome: "Thruster" }, { nome: "Wall ball" },
            { nome: "Flexão de braço", regra: "flexao" }, { nome: "Prancha", regra: "prancha" }
        ],
        conhecimento: `TREINO FUNCIONAL — fundamentos:
- Padrões de movimento: agachar, dobrar o quadril (hinge), empurrar, puxar, avançar (afundo), girar/antirrotação e locomoção. Qualidade primeiro, depois velocidade.
- Saltos (agachamento com salto, burpee): aterrissar macio, com joelhos e quadril flexionando para absorver, joelhos alinhados aos pés (sem valgo), peso no meio do pé.
- Burpee: mão no chão, pés para trás em prancha com corpo alinhado (quadril sem cair), volta com os pés para perto das mãos e salta estendendo o corpo.
- Kettlebell swing: é um movimento de quadril (hinge), não de agachamento nem de braço; coluna neutra, quadril explode para frente, glúteos contraem no topo, braços só guiam o sino até a altura do peito; sem hiperestender a lombar no topo.
- Mountain climber: prancha alta estável, ombros sobre os punhos, quadril na linha do corpo, joelhos trazidos à frente sem o quadril subir.
- Thruster e wall ball: agachamento completo com tronco firme e transição contínua para empurrar acima da cabeça usando o impulso das pernas.
- Em circuitos com tempo, a técnica costuma piorar no fim: oriente reduzir o ritmo antes de perder a forma.`
    },
    "corrida": {
        nome: "Corrida", icone: "fa-person-running",
        resumo: "Passada, cadência, postura e educativos",
        camera: "De lado, na esteira ou com alguém filmando acompanhando, a 2–4 m, corpo inteiro no quadro.",
        movimentos: [
            {
                nome: "Passada e cadência (de lado)",
                regraFixa: {
                    tipo: "reps", vista: "lateral", passadas: true,
                    dica: "Celular de lado para a esteira, na altura do quadril, a uns 3 m. O corpo inteiro precisa aparecer.",
                    curta: "Recolha mais o calcanhar na fase aérea",
                    movimento: { medida: "angulo_joelho", inicio: 165, fim: 95 },
                    checagens: [{ medida: "tronco_vertical", max: 20, fase: "sempre", texto: "Corpo alto: leve inclinação à frente, sem curvar" }]
                }
            },
            { nome: "Skipping alto" }, { nome: "Anfersen (calcanhar ao glúteo)" }, { nome: "Dribling (educativo)" }, { nome: "Postura de corrida", regra: "postura" }
        ],
        conhecimento: `CORRIDA — fundamentos e dados atuais:
- Cadência = passos por minuto (os dois pés). A maioria dos corredores fica entre 150 e 190 passos/min, conforme o ritmo e o corpo; referências comuns: trote leve ~150–165, ritmo moderado ~160–180, rápido/prova ~170–190. O número 180 vem de observações de atletas de elite em ritmo de prova e não é regra universal (guias atualizados em 2026).
- Aumentos pequenos de cadência (~5–10%) costumam reduzir a passada longa demais (overstriding: o pé tocando muito à frente do quadril, com a perna quase esticada, como um "freio") e o impacto. Dica: o pé deve tocar o chão perto da linha do quadril, com o joelho levemente flexionado.
- Postura: corpo alto, leve inclinação à frente a partir dos tornozelos (não da cintura), olhar à frente, ombros relaxados, braços a ~90° balançando para frente e para trás sem cruzar a linha do corpo.
- Educativos: skipping (joelho alto, apoio no antepé, tronco ereto), anfersen (calcanhar ao glúteo, joelho apontando para baixo), dribling (passos curtos e rápidos).
- No app, cada repetição da passada = uma passada completa da perna que a câmera vê (2 passos). O app calcula os passos por minuto (campo passosPorMinuto) quando disponível; use esse número.
- Mudanças de técnica e de volume devem ser graduais para evitar lesão (aumentos de volume semanal moderados).`
    },
    "beach-tennis": {
        nome: "Beach tennis", icone: "fa-table-tennis-paddle-ball",
        resumo: "Forehand, backhand, saque, smash e voleio",
        camera: "Para golpes: de lado para quem bate, a 3–4 m, corpo inteiro no quadro. Para o saque, de lado ou levemente na diagonal.",
        movimentos: [
            { nome: "Forehand (direita)" }, { nome: "Backhand (esquerda)" }, { nome: "Saque" }, { nome: "Smash" },
            { nome: "Voleio" }, { nome: "Bandeja (lob defensivo)" }, { nome: "Base e split step" }
        ],
        conhecimento: `BEACH TENNIS — fundamentos e regras atuais (ITF):
- Regras: a bola não pode quicar na areia; é jogado com raquete sem cordas e bola de baixa compressão (estágio 2, "laranja"). Pontuação igual à do tênis, mas sempre sem vantagem após o empate (no-ad), sem segundo saque e sem "let" no saque (ITF). Desde 2020, o terceiro set costuma ser um match tie-break de 10 pontos. Em 2025 a ITF passou a permitir orientação do técnico de fora da quadra durante o jogo, se o organizador autorizar; em 2026 houve ajuste na regra de tempo entre pontos nos torneios ITF.
- Base: joelhos semiflexionados, peso na ponta dos pés, raquete à frente na altura do peito; split step (pequeno salto) no momento em que o adversário bate.
- Golpes (forehand/backhand/voleio): preparação curta (a bola é rápida e próxima), ponto de contato à frente do corpo, punho firme, transferir o peso para frente; na areia, deslocar com passos curtos e baixar o centro de gravidade em vez de só esticar o braço.
- Saque: lançamento consistente à frente do ombro, contato no ponto mais alto possível com o braço estendido, terminar o movimento cruzando o corpo; no beach tennis o saque é a única chance (sem segundo serviço), então consistência vale mais que força.
- Smash: posicionar-se embaixo da bola com o lado do corpo virado, braço livre apontando para a bola, contato alto e à frente, rotação de tronco e ombro.
- Erros comuns: bater com o braço esticado e o corpo parado, contato atrás do corpo, punho solto, ficar com as pernas esticadas, levantar o tronco no voleio.
- Lesões mais comuns: ombro (smash/saque) e cotovelo; aquecimento de ombros e técnica de rotação de tronco ajudam a proteger.
- No app, cada repetição = um golpe; a câmera mede principalmente ombro, cotovelo e rotação do tronco.`
    },
    "muay-thai": {
        nome: "Muay thai", icone: "fa-hand-fist",
        resumo: "Jab, direto, chute, teep, joelhada e guarda",
        camera: "De lado para chutes, teep e joelhadas; de frente (ou levemente na diagonal) para socos e guarda. A 2–3 m, corpo inteiro no quadro.",
        movimentos: [
            { nome: "Guarda e base" }, { nome: "Jab" }, { nome: "Direto (cruzado de trás)" }, { nome: "Gancho" }, { nome: "Upper" },
            { nome: "Chute circular (te tat)" }, { nome: "Teep (chute frontal)" }, { nome: "Joelhada (ti khao)" }, { nome: "Cotovelada (sok)" }
        ],
        conhecimento: `MUAY THAI — fundamentos e regras atuais (IFMA):
- Base e guarda: pés na largura dos ombros, base levemente de lado, peso distribuído (um pouco mais na perna de trás para chutar com a da frente), calcanhar de trás levemente elevado; mãos altas na altura das têmporas/sobrancelhas, cotovelos fechados protegendo o tronco, queixo baixo.
- Socos: o punho volta para a guarda pelo mesmo caminho; girar o pé e o quadril no direto; a mão que não bate fica protegendo o rosto; não "abaixar a guarda" antes de bater.
- Chute circular (te tat): girar o pé de apoio (calcanhar aponta para o alvo, ~90° ou mais), quadril vira por completo, a canela é a superfície de contato, braço do mesmo lado desce para dar equilíbrio enquanto a outra mão protege o rosto; perna de apoio com leve flexão.
- Teep: levantar o joelho primeiro, empurrar com a sola/planta do pé estendendo o quadril; volta rápida para a base.
- Joelhada: quadril projetado à frente, joelho apontando para o alvo, tronco levemente para trás, puxar com as mãos no clinch.
- Erros comuns: guarda baixa, olhar para o chão, não girar o pé de apoio no chute, inclinar demais o tronco, perder a base depois do golpe.
- Regras/pontuação (IFMA): um ponto para cada técnica de muaythai limpa que acerta uma área válida sem ser bloqueada; os juízes valorizam técnicas efetivas, equilíbrio, defesa e domínio, e não só o volume; sistema de 10 pontos por round. Em categorias de base há restrições (por exemplo, sem cotoveladas e joelhadas na cabeça em classes iniciantes, conforme a federação).
- Segurança: treinar golpes no ar ou no saco com proteção nas mãos (bandagem/luva); controle total em treinos com parceiro.`
    },
    "jiu-jitsu": {
        nome: "Jiu-jitsu", icone: "fa-user-ninja",
        resumo: "Fuga de quadril, ponte, levantada técnica",
        camera: "De lado, a 2–3 m, no chão (altura do tatame) ou um pouco acima. O corpo inteiro precisa aparecer.",
        movimentos: [
            { nome: "Fuga de quadril (shrimp)" }, { nome: "Ponte (upa)" }, { nome: "Levantada técnica" }, { nome: "Sprawl" },
            { nome: "Rolamento para trás" }, { nome: "Entrada de baiana (double leg)" }, { nome: "Postura na guarda" }
        ],
        conhecimento: `JIU-JITSU — fundamentos e regras atuais (IBJJF):
- Fuga de quadril (shrimp): deitado de lado, apoiar o pé no chão e empurrar o quadril para trás, mãos "enquadrando" à frente; objetivo é criar espaço e recolocar a guarda. Erro comum: só arrastar o corpo sem tirar o quadril.
- Ponte (upa): pés perto do glúteo, explodir o quadril para cima e por cima do ombro (não reto para o teto), olhar para o lado da ponte.
- Levantada técnica (technical stand-up): uma mão na base atrás, pé do mesmo lado firme, a outra mão protege o rosto, quadril sobe e a perna passa por trás; levantar já em guarda.
- Sprawl: jogar as pernas para trás e o quadril para baixo contra a entrada de queda, peso no adversário, cabeça alta.
- Postura na guarda (por cima): coluna ereta, quadril para frente, mãos controlando o quadril/cinto do adversário, sem deixar a cabeça descer.
- Regras IBJJF que mudam em 1º de janeiro de 2027 (anunciadas em novembro de 2026): pular na guarda fechada em adversário em pé vira falta grave com desclassificação imediata nas divisões até 15 anos (todas as faixas) e na faixa branca de qualquer idade; a chave de pé reta passa a ser proibida para juvenis de 16–17, faixas brancas e do Adulto ao Master 8; faixas azul e roxa podem girar para o lado do pé que não está sendo atacado; na puxada dupla de guarda o árbitro passa a parar a luta ao fim dos 20 s e punir os dois; a regra de progressão passa a valer também na passagem de guarda; a IBJJF pode desclassificar quem tenta lesionar o adversário; nova categoria Master 8 (66+).
- Segurança: soltar a finalização ao primeiro tapa; aquecer pescoço e ombros; quedas com parceiro só com supervisão.`
    },
    "capoeira": {
        nome: "Capoeira", icone: "fa-drum",
        resumo: "Ginga, meia-lua, armada, au, negativa",
        camera: "De frente para a ginga e a negativa; de lado ou na diagonal para os chutes giratórios. A 3 m, corpo inteiro no quadro.",
        movimentos: [
            { nome: "Ginga" }, { nome: "Meia-lua de frente" }, { nome: "Armada" }, { nome: "Queixada" }, { nome: "Martelo" },
            { nome: "Au (estrela)" }, { nome: "Negativa" }, { nome: "Esquiva" }, { nome: "Cocorinha" }
        ],
        conhecimento: `CAPOEIRA — fundamentos:
- A roda de capoeira é Patrimônio Cultural Imaterial da Humanidade (UNESCO, 2014) e a capoeira é patrimônio cultural do Brasil (IPHAN, 2008). Há estilos (Angola, Regional, Contemporânea) com diferenças de ritmo e postura: respeite o estilo que o aluno disser.
- Ginga: movimento base, contínuo, em triângulo; pés afastados, joelhos flexionados, tronco levemente inclinado à frente, braço da frente protegendo o rosto; nunca ficar parado com as pernas esticadas.
- Meia-lua de frente: perna estendida descreve um arco de fora para dentro na frente do corpo, tronco equilibrado, guarda com os braços.
- Armada: giro de 360° com a perna de trás estendida, olhar acompanha o giro (encontra o parceiro antes do chute), quadril gira por completo.
- Queixada e martelo: na queixada a perna vem de dentro para fora em arco; no martelo, chute circular com o peito do pé, joelho aponta para o alvo antes de estender.
- Au (estrela): mãos no chão uma de cada vez, quadril passa por cima, pernas abertas, olhar no parceiro; começar baixo e com apoio firme dos braços.
- Esquiva e negativa: abaixar com o corpo e a cabeça fora da linha do golpe, um braço protegendo o rosto; na negativa, uma perna estendida e a outra dobrada com apoio da mão.
- Erros comuns: tirar o olho do parceiro, girar sem olhar, perder a base, pernas esticadas na ginga, guarda baixa.
- Segurança: aquecimento de quadril, joelhos e punhos (au e apoios); chutes giratórios exigem mobilidade de quadril.`
    },
    "natacao": {
        nome: "Natação", icone: "fa-person-swimming",
        resumo: "Braçada, pernada, streamline (fora e dentro d'água)",
        camera: "A câmera enxerga mal dentro da água: filme da borda, de lado, ou faça os educativos fora da água (em pé ou deitado no banco).",
        aviso: "Dentro da água a detecção do corpo é bem menos precisa (reflexos, respingos e partes submersas). Para correções mais confiáveis, filme os educativos fora da água ou da borda, de lado.",
        movimentos: [
            { nome: "Braçada do crawl (fora da água)" }, { nome: "Streamline (posição hidrodinâmica)" }, { nome: "Pernada de crawl" },
            { nome: "Braçada de costas (fora da água)" }, { nome: "Rotação e respiração (fora da água)" }, { nome: "Saída (mergulho da borda)" }
        ],
        conhecimento: `NATAÇÃO — fundamentos:
- Posição do corpo: horizontal e alinhada (cabeça neutra, olhar para o fundo no crawl), quadril perto da superfície; o arrasto é o principal inimigo.
- Streamline: braços estendidos acima da cabeça, uma mão sobre a outra, bíceps apertando as orelhas, corpo totalmente alongado, pés estendidos.
- Crawl: entrada da mão à frente do ombro (não cruzar a linha da cabeça), alcance longo, "pegada" com cotovelo alto (antebraço vertical cedo), puxada até a coxa; rotação de ombros e quadril juntos (~35–45°); respiração virando a cabeça com a rotação, um olho na água; pernada contínua a partir do quadril, joelhos pouco flexionados, pés estendidos.
- Costas: cabeça imóvel, quadril alto, braço entra estendido na linha do ombro (dedo mínimo primeiro), rotação do corpo.
- Erros comuns: cabeça alta (afunda o quadril), cruzar a mão na entrada, cotovelo baixo na puxada, pernada a partir do joelho ("bicicleta"), segurar a respiração (expirar na água de forma contínua).
- Educativos fora d'água com elástico ajudam a treinar o cotovelo alto e a rotação.
- Segurança: nunca treinar sozinho em águas abertas; mergulho de saída só em profundidade adequada.
- Limite do app: dentro da água a câmera erra mais; avise quando a qualidade da medição estiver baixa e prefira comentar técnica pelo nome do movimento.`
    }
};

export const ESPORTES_IDS = Object.keys(ESPORTES);

// Movimento do esporte pelo nome (ou null)
export function movimentoDoEsporte(esporte, nome) {
    const n = String(nome || "").trim().toLowerCase();
    return ESPORTES[esporte]?.movimentos.find((m) => m.nome.toLowerCase() === n) || null;
}
