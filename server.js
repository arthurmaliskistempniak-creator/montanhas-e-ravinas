// Montanhas e Ravinas — servidor Node puro (zero dependências).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ===== armazenamento ===== */
const { db, carregar, salvar, flush, remoto } = (() => {
// Armazenamento: tudo em memória, salvo em data/db.json ou (opcional) no Supabase.

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DIR, 'db.json');
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_KEY || '';
const remoto = Boolean(SB_URL && SB_KEY);

const vazio = () => ({ usuarios: {}, turmas: {}, expedicoes: {}, sessoes: {}, tentativas: {} });
const db = vazio();
let timer = null, sujo = false, fila = Promise.resolve();

function headers(extra) {
  const h = { apikey: SB_KEY, 'Content-Type': 'application/json', ...extra };
  if (SB_KEY.startsWith('eyJ')) h.Authorization = 'Bearer ' + SB_KEY;
  return h;
}

async function carregar() {
  if (remoto) {
    // Se falhar, o servidor não sobe: melhor que sobrescrever os dados com um banco vazio.
    const r = await fetch(`${SB_URL}/rest/v1/estado?id=eq.1&select=dados`, { headers: headers() });
    if (!r.ok) throw new Error('Supabase respondeu ' + r.status + ' ao carregar');
    const linhas = await r.json();
    if (linhas[0]) Object.assign(db, vazio(), linhas[0].dados);
  } else if (fs.existsSync(FILE)) {
    Object.assign(db, vazio(), JSON.parse(fs.readFileSync(FILE, 'utf8')));
  }
}

async function gravar() {
  if (!sujo) return;
  sujo = false;
  try {
    if (remoto) {
      const r = await fetch(`${SB_URL}/rest/v1/estado`, {
        method: 'POST',
        headers: headers({ Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({ id: 1, dados: db }),
      });
      if (!r.ok) throw new Error('Supabase respondeu ' + r.status);
    } else {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
      fs.renameSync(FILE + '.tmp', FILE);
    }
  } catch (e) {
    sujo = true;
    console.error('Falha ao salvar:', e.message);
    agendar(10000);
  }
}

function agendar(ms) {
  if (!timer) timer = setTimeout(() => { timer = null; flush(); }, ms);
}
function salvar() { sujo = true; agendar(remoto ? 3000 : 300); }
function flush() { fila = fila.then(gravar); return fila; }

return { db, carregar, salvar, flush, remoto };
})();

/* ===== conteúdo (questões) ===== */
const { NIVEIS, JOGOS, FASES, banco, oficiais } = (() => {
// Conteúdo oficial. Níveis: f1 (1º–5º EF), f2 (6º–9º EF), em (Ensino Médio).
const quiz = (tema, bncc, enunciado, alternativas, explicacao) =>
  ({ tipo: 'QUIZ', tema, bncc, enunciado, params: { alternativas, correta: 0 }, explicacao });
const pino = (tema, bncc, enunciado, lat, lng, raioKm, explicacao, dica = '') =>
  ({ tipo: 'PIN_MAPA', tema, bncc, enunciado, params: { lat, lng, raioKm, dica }, explicacao });
const bioma = (tema, bncc, enunciado, alvo, explicacao) =>
  ({ tipo: 'BIOMA_SIM', tema, bncc, enunciado, params: { alvo }, explicacao });
const crisis = (tema, bncc, enunciado, opcoes, explicacao) =>
  ({ tipo: 'CRISIS_CARTA', tema, bncc, enunciado, params: { opcoes: opcoes.map(([texto, eco, amb, soc]) => ({ texto, eco, amb, soc })) }, explicacao });
const rota = (tema, bncc, enunciado, orcamento, prazo, trechos, explicacao) =>
  ({ tipo: 'ROTA', tema, bncc, enunciado, params: { orcamento, prazo, trechos: trechos.map(([nome, ops]) => ({ nome, opcoes: ops.map(([modal, custo, dias]) => ({ modal, custo, dias })) })) }, explicacao });

const f1 = [
  quiz('Cartografia', 'EF02GE10', 'O Sol aparece pela manhã em qual direção aproximada?', ['Leste', 'Oeste', 'Norte', 'Sul'], 'O Sol nasce no lado leste e se põe no lado oeste.'),
  quiz('Cartografia', 'EF02GE10', 'Se o Norte está à sua frente, o que está atrás de você?', ['Sul', 'Leste', 'Oeste', 'Norte'], 'Sul é o ponto cardeal oposto ao Norte.'),
  quiz('Lugar e moradia', 'EF01GE01', 'Qual moradia é construída sobre estacas, comum em áreas que alagam?', ['Palafita', 'Iglu', 'Apartamento', 'Tenda'], 'As palafitas ficam acima do nível da água.'),
  quiz('Brasil', 'EF03GE01', 'Qual é a capital do Brasil?', ['Brasília', 'São Paulo', 'Rio de Janeiro', 'Salvador'], 'Brasília é a capital desde 1960.'),
  quiz('Brasil', 'EF04GE05', 'Qual é a capital da Bahia?', ['Salvador', 'Recife', 'Fortaleza', 'Aracaju'], 'Salvador foi também a primeira capital do Brasil.'),
  quiz('Brasil', 'EF04GE05', 'Manaus é a capital de qual estado?', ['Amazonas', 'Pará', 'Acre', 'Rondônia'], 'Manaus fica no Amazonas, às margens do rio Negro.'),
  pino('Biomas', 'EF04GE11', 'Crave o pino na região da Floresta Amazônica.', -4, -63, 1100, 'A Amazônia ocupa principalmente a Região Norte.', 'Muita chuva, calor e rios enormes.'),
  pino('Brasil', 'EF04GE05', 'Onde fica a cidade do Rio de Janeiro?', -22.9, -43.2, 500, 'O Rio fica no litoral do Sudeste.', 'Litoral do Sudeste.'),
  pino('Brasil', 'EF03GE01', 'Onde fica o Pantanal?', -18, -56.5, 600, 'O Pantanal está em Mato Grosso e Mato Grosso do Sul.', 'Planície que alaga, no Centro-Oeste.'),
  bioma('Biomas', 'EF04GE11', 'Ajuste o ambiente para criar uma floresta tropical.', { temperatura: [24, 30], umidade: [75, 100] }, 'Florestas tropicais são quentes e muito úmidas.'),
  bioma('Biomas', 'EF04GE11', 'Crie um deserto quente.', { temperatura: [28, 45], umidade: [0, 20] }, 'Desertos quentes têm pouquíssima chuva.'),
  crisis('Meio ambiente', 'EF05GE10', 'A cidade precisa de uma ponte sobre o rio. Como construir?', [['Ponte alta, sem pilares dentro do rio', -10, 5, 15], ['Aterrar parte do rio, é mais barato', 5, -30, 5], ['Não construir nada', -10, 5, -20]], 'Obras podem atender pessoas reduzindo o dano ao rio.'),
  crisis('Meio ambiente', 'EF05GE11', 'O lixo está se acumulando no bairro. E agora?', [['Coleta seletiva e cooperativa de reciclagem', -5, 20, 15], ['Queimar o lixo em um terreno', 5, -30, -15], ['Deixar como está', 0, -15, -15]], 'Reciclar protege o ambiente e gera trabalho.'),
  rota('Transportes', 'EF04GE07', 'Leve as frutas da fazenda até a feira antes que estraguem.', 50, 2, [['Fazenda → Cidade', [['Caminhão', 30, 1], ['Carroça', 10, 4]]], ['Cidade → Feira', [['Van', 15, 1], ['Avião', 90, 1]]]], 'Para distâncias curtas, caminhão e van equilibram custo e tempo.'),
  rota('Transportes', 'EF04GE07', 'Leve livros da gráfica até uma escola ribeirinha.', 60, 4, [['Gráfica → Porto', [['Caminhão', 20, 1], ['Avião', 80, 1]]], ['Porto → Escola', [['Barco', 25, 2], ['Helicóptero', 100, 1]]]], 'Em muitas áreas da Amazônia, os rios são as principais vias.'),
];

const f2 = [
  quiz('Cartografia', 'EF06GE08', 'Em uma escala 1:100.000, 1 cm no mapa equivale a quanto no terreno?', ['1 km', '100 m', '10 km', '100 km'], '100.000 cm = 1.000 m = 1 km.'),
  quiz('Fusos horários', 'EF06GE03', 'São 12h em Brasília. Que horas são em Manaus (UTC−4)?', ['11h', '13h', '10h', '12h'], 'Brasília está em UTC−3, uma hora à frente de Manaus.'),
  quiz('Fusos horários', 'EF06GE03', 'São 15h em Brasília. Que horas são em Rio Branco, no Acre (UTC−5)?', ['13h', '14h', '17h', '15h'], 'O Acre fica duas horas atrás de Brasília.'),
  quiz('Relevo', 'EF06GE05', 'Qual forma de relevo é uma superfície elevada onde predomina o desgaste (erosão)?', ['Planalto', 'Planície', 'Depressão absoluta', 'Fossa oceânica'], 'Nos planaltos a erosão supera a deposição.'),
  quiz('Biomas', 'EF07GE11', 'Qual bioma brasileiro é exclusivo do território nacional e típico do semiárido?', ['Caatinga', 'Pampa', 'Pantanal', 'Mata Atlântica'], 'A Caatinga tem vegetação adaptada à seca.'),
  quiz('Geopolítica', 'EF08GE05', 'Qual destes países é membro fundador do Mercosul?', ['Paraguai', 'Chile', 'México', 'Peru'], 'Os fundadores são Argentina, Brasil, Paraguai e Uruguai.'),
  pino('Coordenadas', 'EF06GE09', 'Localize o ponto 30° N, 31° L (um país do nordeste da África).', 30, 31, 700, 'É a região do Cairo, no Egito.', 'Latitude 30° Norte, longitude 31° Leste.'),
  pino('Coordenadas', 'EF09GE14', 'Crave o pino no Japão.', 36, 138, 800, 'O Japão é um arquipélago no leste da Ásia.', 'Arquipélago a leste da China e da Coreia.'),
  pino('Relevo', 'EF06GE05', 'Onde se localiza o Planalto Central brasileiro?', -15.5, -48, 650, 'O Planalto Central abrange Goiás, o DF e arredores.', 'Berço de nascentes, no meio do país.'),
  bioma('Biomas', 'EF07GE11', 'Configure o ambiente do Cerrado.', { temperatura: [21, 27], umidade: [40, 65], altitude: [300, 1200], solo: [10, 40] }, 'Cerrado: clima tropical com estação seca e solos ácidos e pouco férteis.'),
  bioma('Biomas', 'EF07GE11', 'Configure o ambiente da Caatinga.', { temperatura: [25, 32], umidade: [10, 35], altitude: [0, 800] }, 'Caatinga: quente, com chuvas escassas e irregulares.'),
  crisis('Recursos hídricos', 'EF07GE06', 'Os reservatórios da metrópole estão em 15%. Qual a sua decisão?', [['Campanha, reparo de vazamentos e tarifa progressiva', -5, 15, 5], ['Racionar só nos bairros pobres', 5, 0, -35], ['Ignorar e esperar a chuva', 5, -15, -20]], 'Reduzir perdas e consumo distribui melhor o esforço.'),
  crisis('Urbanização', 'EF07GE06', 'Uma indústria quer se instalar perto de uma área de mananciais.', [['Oferecer um distrito industrial afastado', 10, 5, 5], ['Autorizar sem condições', 25, -35, -5], ['Proibir toda indústria no município', -25, 10, -15]], 'Planejar o uso do solo concilia emprego e proteção da água.'),
  rota('Logística', 'EF07GE07', 'Escoe soja de Mato Grosso até o porto de Santos.', 100, 9, [['Fazenda → Terminal', [['Caminhão', 25, 1], ['Avião', 120, 1]]], ['Terminal → Santos', [['Trem', 45, 4], ['Caminhão', 85, 3], ['Hidrovia + caminhão', 40, 12]]], ['Porto → Navio', [['Terminal automatizado', 25, 2], ['Fila comum', 15, 6]]]], 'A ferrovia carrega grandes volumes a custo menor em longas distâncias.'),
  rota('Logística', 'EF07GE07', 'Leve vacinas, que não podem demorar, do Sudeste ao interior do Norte.', 150, 4, [['São Paulo → Manaus', [['Avião', 100, 1], ['Caminhão + balsa', 50, 9]]], ['Manaus → Município', [['Barco rápido', 30, 2], ['Balsa comum', 10, 6]]]], 'Cargas urgentes e sensíveis justificam o custo do avião.'),
];

const em = [
  quiz('Energia', 'EM13CHS302', 'Qual é a principal fonte da matriz elétrica brasileira?', ['Hidrelétrica', 'Carvão mineral', 'Nuclear', 'Gás natural'], 'A hidreletricidade lidera a geração elétrica no país.'),
  quiz('Geopolítica', 'EM13CHS603', 'A sigla BRICS surgiu associada originalmente a quais economias (BRIC)?', ['Brasil, Rússia, Índia e China', 'Bélgica, Romênia, Itália e Canadá', 'Brasil, Reino Unido, Irã e Chile', 'Bolívia, Rússia, Indonésia e Cuba'], 'A África do Sul entrou depois, e o grupo foi ampliado posteriormente.'),
  quiz('Demografia', 'EM13CHS201', 'O envelhecimento da população resulta principalmente de:', ['Queda da fecundidade e aumento da expectativa de vida', 'Alta natalidade e alta mortalidade', 'Redução da urbanização', 'Aumento da mortalidade infantil'], 'É a fase avançada da transição demográfica.'),
  quiz('Urbanização', 'EM13CHS206', 'A fusão física de manchas urbanas de municípios vizinhos chama-se:', ['Conurbação', 'Gentrificação', 'Êxodo rural', 'Verticalização'], 'Na conurbação os limites entre cidades deixam de ser visíveis.'),
  quiz('Clima', 'EM13CHS304', 'O fenômeno El Niño é caracterizado por:', ['Aquecimento anormal das águas do Pacífico equatorial', 'Resfriamento do Atlântico Norte', 'Redução da camada de ozônio', 'Inversão térmica urbana'], 'O aquecimento altera a circulação atmosférica global.'),
  pino('Placas tectônicas', 'EM13CHS103', 'Marque a Islândia, país situado sobre a Dorsal Mesoatlântica.', 65, -18.5, 500, 'A Islândia fica no limite divergente entre duas placas.', 'Ilha vulcânica no Atlântico Norte.'),
  pino('Geopolítica', 'EM13CHS603', 'Localize o Estreito de Ormuz, ponto estratégico do petróleo.', 26.6, 56.4, 450, 'Liga o Golfo Pérsico ao Golfo de Omã.', 'Entre o Irã e a Península Arábica.'),
  pino('Geopolítica', 'EM13CHS603', 'Onde fica o Canal do Panamá?', 9.1, -79.7, 450, 'O canal liga os oceanos Atlântico e Pacífico.', 'Istmo na América Central.'),
  bioma('Biomas', 'EM13CHS301', 'Recrie as condições da Taiga (floresta boreal).', { temperatura: [-10, 5], umidade: [40, 70], latitude: [50, 70] }, 'Taiga: altas latitudes, inverno longo e coníferas.'),
  bioma('Biomas', 'EM13CHS301', 'Recrie as condições da Tundra.', { temperatura: [-20, -5], latitude: [60, 80], solo: [0, 25] }, 'Tundra: frio intenso, solo congelado e vegetação rasteira.'),
  crisis('Clima', 'EM13CHS305', 'Cúpula do clima: qual compromisso o seu país assume?', [['Transição gradual com requalificação de trabalhadores', -10, 20, 10], ['Fechar todas as termelétricas amanhã', -30, 25, -20], ['Abandonar o acordo', 10, -30, -10]], 'Transições planejadas reduzem custos sociais.'),
  crisis('Energia', 'EM13CHS302', 'A demanda por energia disparou. Onde investir?', [['Solar, eólica e eficiência energética', 5, 10, 5], ['Novas usinas a carvão', 15, -30, -5], ['Grande barragem sem consultar comunidades', 15, -20, -25]], 'Cada fonte tem impactos; diversificar e consultar reduz conflitos.'),
  rota('Comércio global', 'EM13CHS202', 'Exporte uma carga da Ásia à Europa. O Canal de Suez está com bloqueios.', 130, 40, [['Ásia → Oriente Médio', [['Navio', 40, 14], ['Avião cargueiro', 130, 2]]], ['Oriente Médio → Europa', [['Contornar a África (Cabo)', 55, 22], ['Esperar na fila de Suez', 45, 40], ['Avião cargueiro', 140, 2]]], ['Porto → Destino', [['Trem', 20, 3], ['Caminhão', 35, 2]]]], 'Rotas alternativas custam tempo e combustível, mas evitam a paralisação.'),
];

// Perguntas com ilustração (o desenho fica no index.html). Entram no fim para não mudar os ids antigos.
const paisagem = (figura, enunciado, alternativas, explicacao, bncc) => {
  const q = quiz('Paisagens', bncc, enunciado, alternativas, explicacao);
  q.params.figura = figura; return q;
};
f1.push(
  paisagem('montanha', 'Que forma de relevo aparece em destaque?', ['Montanha', 'Planície', 'Ilha', 'Vale'], 'As montanhas são as grandes elevações do relevo, com topos altos.', 'EF02GE09'),
  paisagem('ilha', 'Como se chama uma porção de terra cercada de água por todos os lados?', ['Ilha', 'Península', 'Montanha', 'Deserto'], 'A ilha tem água em toda a sua volta.', 'EF02GE09'),
  paisagem('vulcao', 'O que é esta elevação que solta lava e cinzas?', ['Vulcão', 'Duna', 'Chapada', 'Colina'], 'Vulcões são aberturas por onde o magma chega à superfície.', 'EF03GE04'),
  paisagem('duna', 'Como se chamam estes montes de areia formados pelo vento?', ['Dunas', 'Falésias', 'Geleiras', 'Mangues'], 'O vento transporta e acumula a areia, formando dunas.', 'EF03GE04'),
);
f2.push(
  paisagem('planalto', 'Superfície elevada e de topo quase plano, como a desta paisagem, é típica de um(a):', ['Planalto', 'Planície', 'Fossa oceânica', 'Restinga'], 'As chapadas são formas de topo plano encontradas em planaltos.', 'EF06GE05'),
  paisagem('planicie', 'Que forma de relevo é baixa, plana e marcada pela deposição de sedimentos?', ['Planície', 'Planalto', 'Serra', 'Cânion'], 'Nas planícies a deposição supera a erosão.', 'EF06GE05'),
  paisagem('canion', 'Este vale profundo, de paredes íngremes, escavado por um rio, é um:', ['Cânion', 'Delta', 'Istmo', 'Atol'], 'O rio aprofunda o vale ao longo de muito tempo.', 'EF06GE05'),
  paisagem('falesia', 'O paredão à beira-mar desgastado pelas ondas chama-se:', ['Falésia', 'Duna', 'Mangue', 'Delta'], 'A abrasão marinha esculpe as falésias.', 'EF06GE05'),
  paisagem('meandro', 'As curvas acentuadas deste rio em área plana são chamadas de:', ['Meandros', 'Afluentes', 'Cachoeiras', 'Nascentes'], 'Em terrenos planos o rio serpenteia, erodindo uma margem e depositando na outra.', 'EF06GE04'),
);
em.push(
  paisagem('delta', 'Vista do alto: a foz com vários canais e ilhas de sedimentos é um(a):', ['Delta', 'Estuário de canal único', 'Fiorde', 'Istmo'], 'No delta, os sedimentos acumulados dividem o rio em vários braços.', 'EM13CHS301'),
  paisagem('peninsula', 'Porção de terra cercada de água, mas ligada ao continente por um lado:', ['Península', 'Arquipélago', 'Ilha', 'Estreito'], 'A península mantém ligação terrestre com o continente.', 'EM13CHS101'),
  paisagem('arquipelago', 'Este conjunto de ilhas próximas é chamado de:', ['Arquipélago', 'Península', 'Cordilheira', 'Enseada'], 'Fernando de Noronha é um exemplo brasileiro de arquipélago.', 'EM13CHS101'),
);

let misterio = 0;
const lugarq = (titulo, dicas, alternativas, explicacao, bncc) =>
  ({ tipo: 'DICAS', tema: titulo, bncc, enunciado: `${titulo} (mistério ${++misterio})`, params: { dicas, alternativas, correta: 0 }, explicacao });
const quem = 'Que lugar sou eu?';
f1.push(
  lugarq(quem, ['Tenho muitas árvores e rios enormes.', 'Chove bastante e faz calor.', 'Ocupo grande parte do Norte do Brasil.'], ['Floresta Amazônica', 'Caatinga', 'Pampa', 'Deserto do Saara'], 'A Amazônia é a maior floresta tropical do mundo.', 'EF04GE11'),
  lugarq(quem, ['Sou uma cidade planejada.', 'Vista do alto, lembro um avião.', 'Sou a capital do Brasil.'], ['Brasília', 'Salvador', 'Manaus', 'Curitiba'], 'Brasília foi inaugurada em 1960.', 'EF03GE01'),
  lugarq(quem, ['Sou muito frio e quase todo coberto de gelo.', 'Fico no extremo sul do planeta.', 'Pinguins vivem no meu litoral.'], ['Antártida', 'Groenlândia', 'Amazônia', 'Austrália'], 'A Antártida envolve o Polo Sul.', 'EF04GE11'),
);
f2.push(
  lugarq(quem, ['Passo parte do ano alagado.', 'Tenho jacarés, tuiuiús e onças.', 'Fico em Mato Grosso e Mato Grosso do Sul.'], ['Pantanal', 'Cerrado', 'Mata Atlântica', 'Pampa'], 'O Pantanal é uma extensa planície inundável.', 'EF07GE11'),
  lugarq(quem, ['Sou uma grande cadeia de montanhas.', 'Acompanho um oceano de norte a sul de um continente.', 'Fico no oeste da América do Sul.'], ['Cordilheira dos Andes', 'Himalaia', 'Alpes', 'Serra do Mar'], 'Os Andes margeiam o Pacífico.', 'EF08GE15'),
  lugarq(quem, ['Quase não chove em mim.', 'Sou o maior deserto quente do mundo.', 'Fico no norte da África.'], ['Saara', 'Atacama', 'Gobi', 'Kalahari'], 'O Saara atravessa o norte africano.', 'EF08GE15'),
);
em.push(
  lugarq(quem, ['Sou uma ilha com vulcões e geleiras.', 'Duas placas tectônicas se afastam sob mim.', 'Fico no Atlântico Norte.'], ['Islândia', 'Japão', 'Madagascar', 'Cuba'], 'A Islândia está sobre a Dorsal Mesoatlântica.', 'EM13CHS103'),
  lugarq(quem, ['Sou uma passagem artificial para navios.', 'Ligo o Mar Vermelho ao Mediterrâneo.', 'Fico no Egito.'], ['Canal de Suez', 'Canal do Panamá', 'Estreito de Ormuz', 'Estreito de Gibraltar'], 'Suez encurta a rota entre Ásia e Europa.', 'EM13CHS202'),
  lugarq(quem, ['Tenho o ponto mais alto da superfície acima do nível do mar.', 'Surgi do choque entre duas placas.', 'Separo o subcontinente indiano do Planalto do Tibete.'], ['Himalaia', 'Andes', 'Montanhas Rochosas', 'Urais'], 'O Himalaia resulta da colisão das placas Indiana e Euroasiática.', 'EM13CHS103'),
);

const NIVEIS = { f1: 'Fundamental I', f2: 'Fundamental II', em: 'Ensino Médio' };
const JOGOS = {
  escalada: { nome: 'A Escalada', tipos: ['QUIZ', 'PIN_MAPA', 'BIOMA_SIM'] },
  detetive: { nome: 'Detetive de Coordenadas', tipos: ['PIN_MAPA'] },
  bioma: { nome: 'Engenheiro de Biomas', tipos: ['BIOMA_SIM'] },
  crisis: { nome: 'Crisis: Gestor Global', tipos: ['CRISIS_CARTA'] },
  ponte: { nome: 'Ponte sobre a Ravina', tipos: ['QUIZ'] },
  rota: { nome: 'Rota das Mercadorias', tipos: ['ROTA'] },
  paisagem: { nome: 'Olhar de Geógrafo', tipos: ['QUIZ'], figuras: true },
  lugar: { nome: 'Que lugar sou eu?', tipos: ['DICAS'] },
};

const banco = {};
for (const [nivel, lista] of Object.entries({ f1, f2, em }))
  banco[nivel] = lista.map((q, i) => ({ ...q, id: `${nivel}-${i}`, tempo: q.tipo === 'QUIZ' || q.tipo === 'PIN_MAPA' ? 30 : 60, altitude: 200 }));

const oficiais = Object.keys(banco).map((nivel) => ({
  id: 'oficial-' + nivel, oficial: true, publica: true, nivel,
  titulo: `Expedição Oficial — ${NIVEIS[nivel]}`, pasta: 'Oficiais', questoes: banco[nivel],
}));
oficiais.push({ id: 'oficial-paisagens', oficial: true, publica: true, nivel: 'f2', titulo: 'Expedição Oficial — Paisagens ilustradas', pasta: 'Oficiais', questoes: Object.values(banco).flat().filter((q) => q.params.figura) });

oficiais.push({ id: 'oficial-lugar', oficial: true, publica: true, nivel: 'f2', titulo: 'Expedição Oficial — Que lugar sou eu?', pasta: 'Oficiais', questoes: Object.values(banco).flat().filter((q) => q.tipo === 'DICAS') });

// Fases da Trilha Vertical, da base ao cume.
const FASES = [
  { nome: 'Acampamento Base', icone: '⛺', filtro: (q) => q.tipo === 'QUIZ' && !q.params.figura },
  { nome: 'Floresta Fechada', icone: '🌳', filtro: (q) => q.tipo === 'BIOMA_SIM' },
  { nome: 'Mirante das Paisagens', icone: '🔭', filtro: (q) => !!q.params.figura },
  { nome: 'Vila dos Tropeiros', icone: '🛖', filtro: (q) => q.tipo === 'ROTA' || q.tipo === 'CRISIS_CARTA' },
  { nome: 'Paredão das Coordenadas', icone: '🪨', filtro: (q) => q.tipo === 'PIN_MAPA' },
  { nome: 'O Cume', icone: '🏔️', filtro: (q) => q.tipo === 'QUIZ' || q.tipo === 'PIN_MAPA' },
];

return { NIVEIS, JOGOS, FASES, banco, oficiais };
})();

/* ===== regras do jogo ===== */
const jogo = (() => {
// Regras do jogo. A correção acontece só no servidor.

const embaralhar = (a) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
};

function distanciaKm(a, b, c, d) {
  const r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function novaTentativa(jogo, nivel, questoes, extra) {
  return {
    id: crypto.randomUUID(), jogo, nivel, questoes: JSON.parse(JSON.stringify(questoes)),
    indice: 0, combo: 0, maxCombo: 0, resgates: 0, medalhas: [], altitude: 0, acertos: 0, erros: 0, seguidos: 0, quedas: 0,
    ravina: null, barras: { eco: 50, amb: 50, soc: 50 }, ponte: { voce: 0, rival: 0, meta: Math.max(1, Math.ceil(questoes.length * 0.6)) },
    respostas: [], fim: false, quartzo: 0, ordem: null, inicio: Date.now(), criada: Date.now(), ...extra,
  };
}

function atual(t) {
  if (t.fim) return null;
  return t.ravina ? t.ravina.fila[0] : t.questoes[t.indice];
}

// Versão da questão sem o gabarito.
function publica(t) {
  const q = atual(t);
  if (!q) return null;
  const base = { chefe: Boolean(q.chefe), tipo: q.tipo, tema: q.tema, bncc: q.bncc, enunciado: q.enunciado, tempo: q.tempo, altitude: q.altitude };
  if (q.tipo === 'QUIZ' || q.tipo === 'DICAS') {
    if (!t.ordem) t.ordem = embaralhar(q.params.alternativas.map((_, i) => i));
    base.alternativas = t.ordem.map((i) => q.params.alternativas[i]);
    if (q.params.figura) base.figura = q.params.figura;
    if (q.tipo === 'DICAS') { base.dicas = q.params.dicas.slice(0, t.dicas || 1); base.maisDicas = q.params.dicas.length - base.dicas.length; }
    base.cortadas = t.cortadas || [];
  } else if (q.tipo === 'PIN_MAPA') base.dica = q.params.dica;
  else if (q.tipo === 'BIOMA_SIM') base.controles = Object.keys(q.params.alvo);
  else if (q.tipo === 'CRISIS_CARTA') base.opcoes = q.params.opcoes.map((o) => o.texto);
  else if (q.tipo === 'ROTA') Object.assign(base, q.params);
  return base;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

function corrigir(t, q, r) {
  const p = q.params;
  if (q.tipo === 'QUIZ' || q.tipo === 'DICAS') {
    const escolha = t.ordem?.[r.opcao];
    return { certo: escolha === p.correta, gabarito: p.alternativas[p.correta] };
  }
  if (q.tipo === 'PIN_MAPA') {
    const d = distanciaKm(num(r.lat), num(r.lng), p.lat, p.lng);
    return { certo: d <= p.raioKm, distancia: Number.isFinite(d) ? Math.round(d) : null, alvo: { lat: p.lat, lng: p.lng, raioKm: p.raioKm } };
  }
  if (q.tipo === 'BIOMA_SIM') {
    const fora = Object.entries(p.alvo).filter(([k, [min, max]]) => !(num(r.valores?.[k]) >= min && num(r.valores?.[k]) <= max));
    return { certo: fora.length === 0, ajustar: fora.map(([k]) => k), alvo: p.alvo };
  }
  if (q.tipo === 'CRISIS_CARTA') {
    const o = p.opcoes[r.opcao];
    if (!o) return { certo: false };
    for (const k of ['eco', 'amb', 'soc']) t.barras[k] = Math.max(0, Math.min(100, t.barras[k] + o[k]));
    return { certo: o.eco + o.amb + o.soc > 0 && Math.min(...Object.values(t.barras)) > 0, efeitos: o };
  }
  let custo = 0, dias = 0, completo = true;
  p.trechos.forEach((tr, i) => {
    const o = tr.opcoes[r.escolhas?.[i]];
    if (!o) completo = false; else { custo += o.custo; dias += o.dias; }
  });
  return { certo: completo && custo <= p.orcamento && dias <= p.prazo, custo, dias };
}

function responder(t, r) {
  const q = atual(t);
  const noResgate = Boolean(t.ravina);
  const gasto = (Date.now() - (t.inicio || Date.now())) / 1000;
  const estourou = q.tempo > 0 && gasto > q.tempo + 5;
  const res = corrigir(t, q, r || {});
  if (estourou || r?.pulou) res.certo = false;
  res.estourou = estourou;
  res.explicacao = q.explicacao;
  res.noResgate = noResgate;
  const registro = { explicacao: q.explicacao, gabarito: q.tipo === 'QUIZ' || q.tipo === 'DICAS' ? q.params.alternativas[q.params.correta] : '', figura: q.params.figura || '', distancia: res.distancia ?? null, qid: q.id, enunciado: q.enunciado, bncc: q.bncc, tema: q.tema, certo: res.certo, resgate: noResgate, seg: Math.round(q.tempo ? Math.min(gasto, q.tempo) : gasto), caiu: false };
  const evento = eventoDe(t), dicasUsadas = t.dicas || 1;
  t.respostas.push(registro);
  t.ordem = null; t.cortadas = null; t.dicas = 1;

  if (noResgate) {
    t.ravina.fila.push(t.ravina.fila.shift());
    t.ravina.acertos = res.certo ? t.ravina.acertos + 1 : 0; // precisam ser seguidos
    if (t.ravina.acertos >= 3) { t.ravina = null; res.resgatado = true; t.resgates = (t.resgates || 0) + 1; }
  } else {
    t.indice++;
    let ganho = res.certo ? q.altitude : 0;
    // No Detetive, a altitude diminui conforme o pino se afasta do alvo.
    if (t.jogo === 'detetive' && res.distancia != null && !res.estourou && !r?.pulou)
      ganho = Math.round(q.altitude * Math.max(0, 1 - res.distancia / (2 * q.params.raioKm)));
    if (q.tipo === 'DICAS' && res.certo) ganho = Math.round((q.altitude * (4 - dicasUsadas)) / 3);
    if (evento === 'avalanche' && res.certo) ganho *= 2;
    if (evento === 'vento' && res.certo && gasto <= 10) ganho += 100;
    res.evento = res.certo ? evento : null;
    // Combo: a partir do 3º acerto seguido, ganha altitude extra.
    t.combo = res.certo ? (t.combo || 0) + 1 : 0;
    t.maxCombo = Math.max(t.maxCombo || 0, t.combo);
    res.combo = t.combo;
    res.bonus = t.combo >= 3 ? 50 * Math.min(t.combo - 2, 4) : 0;
    ganho += res.bonus;
    t.altitude += ganho; res.ganho = ganho;
    if (res.certo) { t.acertos++; t.seguidos = 0; t.quartzo += 5; }
    else { t.erros++; t.seguidos++; }
    if (t.jogo === 'ponte') {
      if (res.certo) t.ponte.voce++;
      if (crypto.randomInt(100) < 60) t.ponte.rival++;
    }
    if (t.jogo === 'escalada' && t.seguidos >= 2 && t.indice < t.questoes.length) {
      const fila = embaralhar(banco[t.nivel].filter((x) => x.tipo === 'QUIZ'));
      t.ravina = { fila, acertos: 0 };
      t.seguidos = 0; t.quedas++; t.altitude = Math.max(0, t.altitude - 200);
      res.caiu = registro.caiu = true;
    }
  }
  const ponteFim = t.jogo === 'ponte' && (t.ponte.voce >= t.ponte.meta || t.ponte.rival >= t.ponte.meta);
  const colapso = t.jogo === 'crisis' && Math.min(...Object.values(t.barras)) <= 0;
  if (!t.ravina && (t.indice >= t.questoes.length || ponteFim || colapso)) t.fim = true;
  t.inicio = null; // o cronômetro volta quando a próxima questão for pedida
  return res;
}

// Eventos surpresa: sorteados pela sala e pelo número da questão, então valem igual para todos.
function eventoDe(t) {
  if (!t.eventos || t.ravina || t.fim) return null;
  const h = crypto.createHash('sha256').update(t.sessaoId + ':' + t.indice).digest()[0] % 7;
  return h === 0 ? 'avalanche' : h === 1 ? 'vento' : null;
}

function estado(t) {
  t.poderes ||= { gelo: 1, tesoura: 1, corda: 1 };
  const q = atual(t);
  if (q && !t.inicio) t.inicio = Date.now();
  return {
    passo: t.respostas.length,
    restante: q && q.tempo > 0 ? Math.max(0, Math.round(q.tempo - (Date.now() - t.inicio) / 1000)) : null,
    id: t.id, jogo: t.jogo, indice: t.indice, total: t.questoes.length, altitude: t.altitude,
    acertos: t.acertos, erros: t.erros, quedas: t.quedas, quartzo: t.quartzo, fim: t.fim,
    ravina: t.ravina ? { acertos: t.ravina.acertos } : null,
    barras: t.jogo === 'crisis' || q?.tipo === 'CRISIS_CARTA' ? t.barras : null,
    ponte: t.jogo === 'ponte' ? t.ponte : null,
    questao: publica(t),
    evento: eventoDe(t), poderes: t.poderes, catados: t.catados || 0, bau: !!t.bau,
    combo: t.combo || 0, maxCombo: t.maxCombo || 0, avatar: t.avatar || null, fase: t.fase ?? null,
    medalhas: t.fim ? t.medalhas || [] : [],
    revisao: t.fim ? t.respostas.filter((r, i) => !r.certo && t.respostas.findIndex((x) => !x.certo && x.qid === r.qid) === i).map((r) => ({ enunciado: r.enunciado, tema: r.tema, gabarito: r.gabarito, explicacao: r.explicacao, figura: r.figura })) : [],
  };
}

return { novaTentativa, responder, estado, atual, publica, embaralhar, distanciaKm };
})();

/* ===== login com Google ===== */
const google = (() => {
// Login com Google (OAuth 2.0, fluxo de código). Ativa quando as variáveis existem.

const env = () => ({ id: process.env.GOOGLE_CLIENT_ID, segredo: process.env.GOOGLE_CLIENT_SECRET, base: (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:' + (process.env.PORT || 3000)).replace(/\/$/, ''), tokenUrl: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token' });
const ativo = () => Boolean(env().id && env().segredo);
const cookie = (req, nome) => (req.headers.cookie || '').split(';').map((x) => x.trim().split('=')).find(([k]) => k === nome)?.[1];

function entrarComo(p) {
  const lista = Object.values(db.usuarios);
  let u = lista.find((x) => x.googleSub === p.sub);
  if (u) return u;
  const email = String(p.email).toLowerCase();
  u = lista.find((x) => x.email === email);
  if (u) {
    // O e-mail da conta com senha nunca foi verificado: o dono real (Google) assume e a senha antiga cai.
    u.googleSub = p.sub; u.senhaHash = null; u.v = (u.v || 0) + 1;
  } else {
    u = { id: crypto.randomUUID(), nome: String(p.name || email).slice(0, 60), email, googleSub: p.sub, papel: null, nivel: 'f2', quartzo: 0, altitude: 0, altSemana: 0, semana: '', itens: [], carimbos: [] };
    db.usuarios[u.id] = u;
  }
  salvar();
  return u;
}

async function tratar(req, res, url, tokenDe) {
  const c = env();
  const ir = (destino, cookies) => { res.writeHead(302, { Location: destino, ...(cookies ? { 'Set-Cookie': cookies } : {}) }); res.end(); };
  const flags = 'HttpOnly; SameSite=Lax; Path=/' + (c.base.startsWith('https') ? '; Secure' : '');
  if (!ativo()) return ir('/#/login');
  const redirect = c.base + '/auth/google/callback';
  if (url.pathname === '/auth/google') {
    const state = crypto.randomBytes(16).toString('hex');
    const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' });
    return ir('https://accounts.google.com/o/oauth2/v2/auth?' + q, `mr_state=${state}; Max-Age=600; ${flags}`);
  }
  try {
    const state = url.searchParams.get('state');
    if (!state || state !== cookie(req, 'mr_state')) throw new Error('state inválido');
    const r = await fetch(c.tokenUrl, { method: 'POST', body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: c.id, client_secret: c.segredo, redirect_uri: redirect, grant_type: 'authorization_code' }) });
    if (!r.ok) throw new Error('token ' + r.status);
    // O id_token vem direto do Google por HTTPS; conferimos emissor, destinatário e validade.
    const p = JSON.parse(Buffer.from((await r.json()).id_token.split('.')[1], 'base64url'));
    if (p.aud !== c.id || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss) || p.exp < Date.now() / 1000 || !p.email_verified) throw new Error('id_token recusado');
    return ir('/#/oauth', [`mr_login=${tokenDe(entrarComo(p))}; Max-Age=120; ${flags}`, `mr_state=; Max-Age=0; ${flags}`]);
  } catch (e) {
    console.error('Google:', e.message);
    return ir('/#/login');
  }
}
return { ativo, tratar, cookie };
})();

/* ===== servidor ===== */
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
// Só estes arquivos são públicos (projeto plano, sem pastas).
const ARQUIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/shim.js': ['shim.js', 'application/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon.ico': ['favicon.svg', 'image/svg+xml'],
};

const LOJA = [
  { id: 'botas', nome: 'Botas de neve', icone: '🥾', preco: 30 },
  { id: 'picareta', nome: 'Picareta', icone: '⛏️', preco: 40 },
  { id: 'mochila', nome: 'Mochila', icone: '🎒', preco: 50 },
  { id: 'barraca', nome: 'Barraca', icone: '⛺', preco: 80 },
  { id: 'bussola', nome: 'Bússola', icone: '🧭', preco: 100 },
  { id: 'drone', nome: 'Drone cartográfico', icone: '🛸', preco: 200 },
];

class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const exigir = (cond, msg, status = 400) => { if (!cond) throw new Erro(status, msg); };
const texto = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const proprio = (obj, k) => (Object.hasOwn(obj, k) ? obj[k] : undefined);

// ---------- alpinista e medalhas ----------
const AVATAR = { roupa: 5, pet: 7, pele: 5, cabelo: 5, penteado: 4, jaqueta: 8, calca: 4, chapeu: 5, corChapeu: 8, mochila: 4, acessorio: 4 };
const limparAvatar = (a) => Object.fromEntries(Object.entries(AVATAR).map(([k, n]) => { const v = Number(a?.[k]); return [k, Number.isInteger(v) && v >= 0 && v < n ? v : 0]; }));
const sortearAvatar = () => Object.fromEntries(Object.entries(AVATAR).map(([k, n]) => [k, crypto.randomInt(n)]));
const MEDALHAS = {
  estreia: ['🥾', 'Primeiros Passos', 'Terminou uma expedição'],
  perfeita: ['💯', 'Trilha Perfeita', 'Acertou tudo'],
  combo: ['🔥', 'Em Chamas', '5 acertos seguidos'],
  resgate: ['🪢', 'Mestre das Ravinas', 'Escapou de uma ravina'],
  mira: ['🎯', 'Mira de Satélite', 'Pino a menos de 100 km'],
  olho: ['👁️', 'Olho de Geógrafo', '3 paisagens certas'],
  everest: ['👑', 'Lenda do Everest', '10.000 m acumulados'],
};
function medalhasDe(t) {
  const feitas = t.respostas.filter((r) => !r.resgate);
  if (!feitas.length) return [];
  const m = ['estreia'];
  if (t.questoes.length >= 3 && t.acertos === t.questoes.length) m.push('perfeita');
  if ((t.maxCombo || 0) >= 5) m.push('combo');
  if (t.resgates) m.push('resgate');
  if (feitas.some((r) => r.certo && r.distancia != null && r.distancia <= 100)) m.push('mira');
  if (feitas.filter((r) => r.certo && r.figura).length >= 3) m.push('olho');
  return m;
}

// ---------- autenticação (JWT HS256 + scrypt) ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const assinar = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function criarToken(dados) {
  const corpo = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...dados, exp: Math.floor(Date.now() / 1000) + 7 * 86400 })}`;
  return `${corpo}.${assinar(corpo)}`;
}
function lerToken(tk) {
  const [h, p, s] = String(tk || '').split('.');
  if (!s) return null;
  const esperado = assinar(`${h}.${p}`);
  if (s.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(esperado))) return null;
  const d = JSON.parse(Buffer.from(p, 'base64url'));
  if (!(d.exp > Date.now() / 1000)) return null;
  if (d.uid && (proprio(db.usuarios, d.uid)?.v || 0) !== (d.v || 0)) return null;
  return d;
}
const tokenDe = (u) => criarToken({ uid: u.id, v: u.v || 0 });
const hash = (senha, sal) => new Promise((ok, no) => crypto.scrypt(senha, sal, 64, (e, k) => (e ? no(e) : ok(k.toString('hex')))));

const tentativasLogin = new Map();
function limitar(chave, max) {
  const agora = Date.now();
  let r = tentativasLogin.get(chave);
  if (!r || agora > r.ate) tentativasLogin.set(chave, (r = { n: 0, ate: agora + 60000 }));
  exigir(++r.n <= max, 'Muitas tentativas. Espere um minuto.', 429);
}

const semana = () => { const d = new Date(Date.now() - 3 * 3600e3); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const altSemana = (u) => (u.semana === semana() ? u.altSemana : 0);
const liga = (m) => (m >= 10000 ? 'Everest' : m >= 5000 ? 'Cordilheira' : m >= 2000 ? 'Planalto' : 'Vale');
const perfil = (u) => ({ estoque: u.estoque || {}, album: u.album || [], pintados: u.pintados || 0, erradas: (u.erradas || []).length, id: u.id, nome: u.nome, email: u.email, papel: u.papel, nivel: u.nivel, escola: u.escola || '', series: u.series || [], avatar: u.avatar ? limparAvatar(u.avatar) : null, trilha: u.trilha || {}, medalhas: u.medalhas || [], quartzo: u.quartzo, altitude: u.altitude, altitudeSemana: altSemana(u), liga: liga(altSemana(u)), itens: u.itens, carimbos: u.carimbos });

function usuario(ctx, papel) {
  const u = ctx.auth?.uid && proprio(db.usuarios, ctx.auth.uid);
  exigir(u, 'Faça login para continuar.', 401);
  exigir(u.papel, 'Complete seu cadastro primeiro.', 403);
  exigir(!papel || u.papel === papel, 'Seu perfil não tem acesso a esta área.', 403);
  return u;
}

function codigoUnico(lista, campo) {
  let c;
  do c = String(crypto.randomInt(100000, 1000000)); while (Object.values(lista).some((x) => x[campo] === c));
  return c;
}

// ---------- expedições ----------
const acharExp = (id) => oficiais.find((e) => e.id === id) || proprio(db.expedicoes, id);
const resumoExp = (e) => ({ id: e.id, titulo: e.titulo, nivel: e.nivel, pasta: e.pasta, publica: e.publica, oficial: !!e.oficial, taxa: taxaMedia(e.id), total: e.questoes.length, temas: [...new Set(e.questoes.map((q) => q.tema))], bncc: [...new Set(e.questoes.map((q) => q.bncc))], tipos: [...new Set(e.questoes.map((q) => q.tipo))] });

const FIGURAS = ['montanha', 'ilha', 'vulcao', 'duna', 'planalto', 'planicie', 'canion', 'falesia', 'meandro', 'delta', 'peninsula', 'arquipelago'];
function validarQuestao(q) {
  const faixa = (v, a, b) => { const n = Number(v); exigir(v !== '' && v != null && n >= a && n <= b, `Valor fora da faixa (${a} a ${b}).`); return n; };
  const base = { id: crypto.randomUUID(), tipo: q.tipo, tema: texto(q.tema, 40) || 'Geral', bncc: texto(q.bncc, 20) || 'sem código', enunciado: texto(q.enunciado, 400), explicacao: texto(q.explicacao, 400), tempo: faixa(q.tempo ?? 30, 0, 600), altitude: faixa(q.altitude ?? 200, 50, 1000) };
  // Desafios prontos (crise, rota, mistério) trazem o próprio enunciado do banco.
  exigir(base.enunciado || !['QUIZ', 'PIN_MAPA', 'BIOMA_SIM'].includes(q.tipo), 'Toda questão precisa de um enunciado.');
  const p = q.params || {};
  if (q.tipo === 'QUIZ') {
    const alternativas = (Array.isArray(p.alternativas) ? p.alternativas : []).slice(0, 6).map((a) => texto(a));
    exigir(alternativas.length >= 2 && alternativas.every(Boolean), 'O quiz precisa de ao menos 2 alternativas preenchidas.');
    base.params = { alternativas, correta: faixa(p.correta, 0, alternativas.length - 1) };
    if (FIGURAS.includes(p.figura)) base.params.figura = p.figura;
  } else if (q.tipo === 'PIN_MAPA') {
    base.params = { lat: faixa(p.lat, -90, 90), lng: faixa(p.lng, -180, 180), raioKm: faixa(p.raioKm, 10, 5000), dica: texto(p.dica) };
  } else if (q.tipo === 'BIOMA_SIM') {
    const alvo = {};
    for (const k of ['temperatura', 'umidade', 'altitude', 'latitude', 'solo']) if (p.alvo?.[k]) {
      const [a, b] = [Number(p.alvo[k][0]), Number(p.alvo[k][1])];
      exigir(a <= b, 'No bioma, o mínimo deve ser menor que o máximo.'); alvo[k] = [a, b];
    }
    exigir(Object.keys(alvo).length, 'Defina ao menos um controle do bioma.');
    base.params = { alvo };
  } else {
    // Crisis e Rota entram na prova copiando um desafio pronto do banco oficial.
    const pronto = Object.values(banco).flat().find((x) => x.id === q.modeloId && x.tipo === q.tipo);
    exigir(pronto, 'Tipo de desafio inválido.');
    return { ...pronto, id: base.id, altitude: base.altitude, tempo: base.tempo };
  }
  return base;
}

function dadosExp(b) {
  exigir(NIVEIS[b.nivel] && Object.hasOwn(NIVEIS, b.nivel), 'Escolha o nível.');
  exigir(texto(b.titulo), 'Dê um título à expedição.');
  exigir(Array.isArray(b.questoes) && b.questoes.length >= 1 && b.questoes.length <= 50, 'A expedição precisa ter de 1 a 50 desafios.');
  return { titulo: texto(b.titulo, 100), nivel: b.nivel, pasta: texto(b.pasta, 60) || 'Geral', publica: !!b.publica, questoes: b.questoes.map(validarQuestao) };
}

// ---------- sessões ----------
const todas = (s) => Object.values(db.tentativas).filter((t) => t.sessaoId === s.id);
// Com várias tentativas, vale a melhor de cada aluno.
function participantes(s) {
  const m = new Map();
  for (const t of todas(s)) { const k = t.alunoId || t.id; if (!m.has(k) || t.altitude > m.get(k).altitude) m.set(k, t); }
  return [...m.values()];
}
const turmaDe = (s) => (s.turmaId ? proprio(db.turmas, s.turmaId) : null);
function boletim(s) {
  const linha = (t) => {
    const proprias = t.respostas.filter((r) => !r.resgate);
    return { nome: t.nome, email: (t.alunoId && db.usuarios[t.alunoId]?.email) || '', status: t.fim ? 'Concluído' : 'Em andamento', altitude: t.altitude, acertos: t.acertos, total: t.questoes.length, quedas: t.quedas, nota: Math.round((100 * t.acertos) / t.questoes.length) / 10, tempoMedio: proprias.length ? Math.round(proprias.reduce((a, r) => a + r.seg, 0) / proprias.length) : null };
  };
  const l = participantes(s);
  const faltam = (turmaDe(s)?.alunos || []).filter((id) => db.usuarios[id] && !l.some((t) => t.alunoId === id));
  return [...l.map(linha), ...faltam.map((id) => ({ nome: db.usuarios[id].nome, email: db.usuarios[id].email, status: 'Não iniciou', altitude: 0, acertos: 0, total: s.questoes.length, quedas: 0, nota: null, tempoMedio: null }))];
}
function matriz(s) {
  const l = participantes(s);
  return s.questoes.map((q, i) => {
    const rs = l.flatMap((t) => t.respostas.filter((r) => r.qid === q.id && !r.resgate).map((r) => ({ ...r, nome: t.nome })));
    const pct = (n) => (rs.length ? Math.round((100 * n) / rs.length) : null);
    return { n: i + 1, qid: q.id, tipo: q.tipo, enunciado: q.enunciado, bncc: q.bncc, tema: q.tema, acerto: pct(rs.filter((r) => r.certo).length), queda: pct(rs.filter((r) => r.caiu).length), erraram: rs.filter((r) => !r.certo).map((r) => r.nome) };
  });
}
function taxaMedia(expId) {
  let c = 0, n = 0;
  for (const s of Object.values(db.sessoes)) if (s.expedicaoId === expId) for (const t of participantes(s)) { c += t.acertos; n += t.acertos + t.erros; }
  return n ? Math.round((100 * c) / n) : null;
}
function ranking(s) {
  const lista = participantes(s).map((t) => ({ chave: chaveDe(t), avatar: t.avatar || null, nome: t.nome, equipe: t.equipe, altitude: t.altitude, acertos: t.acertos, erros: t.erros, quedas: t.quedas, respondidas: t.indice, fim: t.fim })).sort((a, b) => b.altitude - a.altitude);
  let equipes = null;
  if (s.modo === 'EQUIPE') {
    const g = {};
    for (const p of lista) if (p.equipe) (g[p.equipe] ||= []).push(p);
    equipes = Object.entries(g).map(([n, m]) => ({ equipe: Number(n), membros: m.map((x) => x.nome), altitude: Math.round(m.reduce((a, x) => a + x.altitude, 0) / m.length) })).sort((a, b) => b.altitude - a.altitude);
  }
  return { lista, equipes };
}
function relatorio(s) {
  const mapa = {}, questoes = {};
  let certas = 0, total = 0;
  for (const t of participantes(s)) for (const r of t.respostas) {
    if (r.resgate) continue;
    total++; if (r.certo) certas++;
    for (const [obj, k, base] of [[mapa, r.bncc, { bncc: r.bncc, tema: r.tema }], [questoes, r.qid, { enunciado: r.enunciado, gabarito: r.gabarito, explicacao: r.explicacao }]]) {
      obj[k] ||= { ...base, total: 0, erros: 0 }; obj[k].total++; if (!r.certo) obj[k].erros++;
    }
  }
  const ordenar = (o) => Object.values(o).map((x) => ({ ...x, taxaErro: Math.round((100 * x.erros) / x.total) })).sort((a, b) => b.taxaErro - a.taxaErro);
  return { titulos: titulos(s), precisao: total ? Math.round((100 * certas) / total) : null, habilidades: ordenar(mapa), questoes: ordenar(questoes), ...ranking(s) };
}
const infoSessao = (s) => ({ pausa: !!s.pausa, cenario: s.cenario || 0, clima: s.clima || 0, ieti: ietiDe(s), guerra: guerraDe(s), chao: chaoDe(s), vencido: !!s.vencido, turma: turmaDe(s)?.nome || '', expedicaoId: s.expedicaoId, maxTentativas: s.maxTentativas || 1, id: s.id, pin: s.pin, modo: s.modo, status: s.expira && Date.now() > s.expira ? 'FINALIZADA' : s.status, titulo: s.titulo, expira: s.expira, criada: s.criada });
// ---------- modos especiais ----------
function ietiDe(s) {
  if (s.modo !== 'IETI' || !s.vida) return null;
  const dano = participantes(s).reduce((a, t) => a + t.acertos, 0);
  return { vida: s.vida, resta: Math.max(0, s.vida - dano) };
}
function guerraDe(s) {
  if (s.modo !== 'GUERRA') return null;
  const media = (n) => { const l = participantes(s).filter((t) => t.equipe === n); return l.length ? Math.round(l.reduce((a, t) => a + t.altitude, 0) / l.length) : 0; };
  return { vermelha: media(1), azul: media(2) };
}
function encerrar(s) { s.status = 'FINALIZADA'; s.pausa = null; participantes(s).forEach((t) => { t.fim = true; premiar(t); }); }
const TEMPO_CHAO = 25;
// Quiz no chão: quando o tempo acaba, vale a posição de cada boneco naquele instante.
function resolverChao(s) {
  const c = s.chao;
  if (s.modo !== 'CHAO' || s.status !== 'EM_ANDAMENTO' || !c || c.revelada || Date.now() < c.fim) return;
  const q = s.questoes[c.i], n = c.ordem.length;
  for (const t of participantes(s)) {
    const p = lugar(t);
    const escolha = Date.now() - p.visto < 60000 ? c.ordem[Math.min(n - 1, Math.floor((p.x / 100) * n))] : null;
    const certo = escolha === q.params.correta;
    t.respostas.push({ qid: q.id, enunciado: q.enunciado, bncc: q.bncc, tema: q.tema, certo, resgate: false, seg: TEMPO_CHAO, caiu: false, explicacao: q.explicacao, gabarito: q.params.alternativas[q.params.correta], figura: q.params.figura || '' });
    t.indice++;
    if (certo) { t.acertos++; t.altitude += q.altitude; t.quartzo += 5; t.combo = (t.combo || 0) + 1; t.maxCombo = Math.max(t.maxCombo || 0, t.combo); }
    else { t.erros++; t.combo = 0; }
  }
  c.revelada = true; salvar();
}
function novaRodada(s, i) {
  s.chao = { i, fim: Date.now() + TEMPO_CHAO * 1000, revelada: false, ordem: jogo.embaralhar(s.questoes[i].params.alternativas.map((_, k) => k)) };
}
function chaoDe(s) {
  const c = s.chao;
  if (s.modo !== 'CHAO' || !c) return null;
  const q = s.questoes[c.i];
  return { i: c.i, total: s.questoes.length, enunciado: q.enunciado, figura: q.params.figura || '', alternativas: c.ordem.map((k) => q.params.alternativas[k]), restante: Math.max(0, Math.ceil((c.fim - Date.now()) / 1000)), revelada: c.revelada, correta: c.revelada ? c.ordem.indexOf(q.params.correta) : null, explicacao: c.revelada ? q.explicacao : '' };
}
function titulos(s) {
  const l = participantes(s).filter((t) => t.respostas.length);
  const dar = (icone, nome, valor, minimo) => { const m = [...l].sort((a, b) => valor(b) - valor(a))[0]; return m && valor(m) >= minimo ? { icone, titulo: nome, nome: m.nome } : null; };
  return [
    dar('🎯', 'Mira Laser', (t) => t.acertos / t.respostas.length, 0.5),
    dar('🔥', 'Foguete Humano', (t) => t.maxCombo || 0, 2),
    dar('🕳️', 'Rei da Ravina', (t) => t.quedas, 1),
    dar('🐢', 'Pensador Profundo', (t) => t.respostas.reduce((a, r) => a + r.seg, 0) / t.respostas.length, 8),
    dar('💎', 'Garimpeiro', (t) => t.catados || 0, 1),
  ].filter(Boolean);
}

function minhaSessao(ctx) {
  const u = usuario(ctx, 'PROFESSOR');
  const s = proprio(db.sessoes, ctx.p[0]);
  exigir(s && s.professorId === u.id, 'Sessão não encontrada.', 404);
  return s;
}

function premiar(t) {
  if (t.premiada || !t.fim) return;
  t.premiada = true;
  t.medalhas = medalhasDe(t);
  const u = t.alunoId && proprio(db.usuarios, t.alunoId);
  if (!u) return;
  u.medalhas = [...new Set([...(u.medalhas || []), ...t.medalhas])];
  if (u.altitude + t.altitude >= 10000 && !u.medalhas.includes('everest')) { u.medalhas.push('everest'); t.medalhas.push('everest'); }
  if (t.jogo === 'trilha' && t.acertos >= Math.ceil(t.questoes.length * 0.6)) { u.trilha ||= {}; u.trilha[t.nivel] = Math.max(u.trilha[t.nivel] || 0, t.fase + 1); }
  if (t.sessaoId && Object.values(db.tentativas).some((x) => x !== t && x.sessaoId === t.sessaoId && x.alunoId === t.alunoId && x.premiada)) { t.quartzo = 0; return; }
  u.altSemana = altSemana(u) + t.altitude; u.semana = semana();
  u.altitude += t.altitude; u.quartzo += t.quartzo;
  const achados = (t.catados || 0) + (t.bau ? 10 : 0);
  t.quartzo += achados; u.quartzo += achados;
  const erradas = new Set(u.erradas || []), album = new Set(u.album || []);
  for (const r of t.respostas) {
    if (r.certo) { u.pintados = (u.pintados || 0) + 1; if (r.figura) album.add(r.figura); erradas.delete(r.qid); }
    else if (/^(f1|f2|em)-\d+$/.test(r.qid)) erradas.add(r.qid);
  }
  u.erradas = [...erradas].slice(-60); u.album = [...album];
  const temas = {};
  for (const r of t.respostas) if (!r.resgate) (temas[r.tema] ||= []).push(r.certo);
  for (const [tema, l] of Object.entries(temas))
    if (l.every(Boolean) && !u.carimbos.some((c) => c.tema === tema))
      u.carimbos.push({ tema, curiosidade: t.questoes.find((q) => q.tema === tema)?.explicacao || '', data: new Date().toISOString() });
}

function minhaTentativa(ctx) {
  const t = proprio(db.tentativas, ctx.p[0]);
  exigir(t, 'Partida não encontrada.', 404);
  const dono = t.alunoId ? ctx.auth?.uid === t.alunoId : ctx.auth?.tid === t.id;
  exigir(dono, 'Esta partida é de outra pessoa.', 403);
  return t;
}
function estadoDe(t) {
  const s = t.sessaoId && proprio(db.sessoes, t.sessaoId);
  const status = s ? infoSessao(s).status : null;
  if (s) {
    if (status === 'FINALIZADA' && !t.fim) { t.fim = true; premiar(t); salvar(); }
    resolverChao(s);
    if (s.pausa && status === 'EM_ANDAMENTO' && !t.fim) return { id: t.id, pausada: true, nome: t.nome, avatar: t.avatar || null };
    if (status === 'AGUARDANDO' || (s.modo === 'CHAO' && status === 'EM_ANDAMENTO')) return { id: t.id, aguardando: true, equipe: t.equipe, nome: t.nome, avatar: t.avatar || null, pin: s.pin, modo: s.modo };
  }
  let rival = null;
  if (s?.modo === 'DUELO') {
    const r = todas(s).find((x) => x.id !== t.id);
    if (r) rival = { nome: r.nome, avatar: r.avatar || null, altitude: r.altitude, respondidas: r.indice, fim: r.fim };
  }
  const base = jogo.estado(t);
  const u = t.alunoId && proprio(db.usuarios, t.alunoId);
  const poderes = Object.fromEntries(Object.entries(base.poderes).map(([k, n]) => [k, n + (u?.estoque?.[k] || 0)]));
  return { ...base, poderes, equipe: t.equipe, sessao: status, modo: s ? s.modo : null, rival, ieti: s ? ietiDe(s) : null, guerra: s ? guerraDe(s) : null, vencido: !!s?.vencido };
}

// Remove partidas avulsas antigas para o armazenamento não crescer sem limite.
function limpar() {
  const limite = Date.now() - 86400e3;
  for (const s of Object.values(db.sessoes)) if (s.modo === 'DUELO' && s.criada < limite) { for (const t of todas(s)) delete db.tentativas[t.id]; delete db.sessoes[s.id]; }
  for (const t of Object.values(db.tentativas)) if (!t.sessaoId && t.criada < limite) delete db.tentativas[t.id];
}

// ---------- lobby (posições ficam só na memória: não gastam o banco) ----------
const chaveDe = (t) => crypto.createHash('sha256').update(t.id).digest('hex').slice(0, 12);
const presencas = new Map();
function lugar(t) {
  let p = presencas.get(t.id);
  if (!p) { p = { x: 10 + crypto.randomInt(80), y: 55 + crypto.randomInt(35), gesto: null, gestoAte: 0, visto: 0 }; presencas.set(t.id, p); }
  return p;
}
const tesouros = new Map();
function tesouro(s) {
  let x = tesouros.get(s.id);
  const sorteio = () => ({ id: crypto.randomUUID().slice(0, 8), x: 5 + crypto.randomInt(90), y: 55 + crypto.randomInt(40) });
  if (!x) tesouros.set(s.id, (x = { cristais: Array.from({ length: 5 }, sorteio), bau: sorteio(), dono: null, sorteio }));
  return x;
}
// Só na sala de espera: quem passa por cima cata o cristal ou abre o baú escondido.
function catar(s, t, p) {
  if (infoSessao(s).status !== 'AGUARDANDO') return;
  const x = tesouro(s), perto = (o, r) => Math.hypot(o.x - p.x, o.y - p.y) < r;
  x.cristais = x.cristais.map((c) => { if ((t.catados || 0) < 15 && perto(c, 4)) { t.catados = (t.catados || 0) + 1; return x.sorteio(); } return c; });
  if (!x.dono && perto(x.bau, 5)) { x.dono = t.nome; t.bau = true; }
}
function lobbyDe(s, eu) {
  resolverChao(s);
  const agora = Date.now(), info = infoSessao(s), x = tesouro(s), p0 = eu && lugar(eu);
  const bauVisivel = x.dono || (p0 && Math.hypot(x.bau.x - p0.x, x.bau.y - p0.y) < 18);
  return {
    status: info.status, cenario: info.cenario, clima: info.clima, chao: info.chao,
    cristais: info.status === 'AGUARDANDO' ? x.cristais : [],
    bau: info.status === 'AGUARDANDO' && bauVisivel ? { x: x.bau.x, y: x.bau.y, dono: x.dono } : null,
    catados: eu ? eu.catados || 0 : null,
    jogadores: participantes(s).map((t) => { const p = lugar(t); return { equipe: t.equipe, altitude: t.altitude, chave: chaveDe(t), nome: t.nome, avatar: t.avatar || null, x: p.x, y: p.y, gesto: p.gestoAte > agora ? p.gesto : null, online: agora - p.visto < 7000, eu: t === eu }; }),
  };
}

// ---------- rotas ----------
const rotas = [];
const rota = (m, re, fn) => rotas.push({ m, re: new RegExp(`^${re}$`), fn });
const ID = '([\\w-]+)';

rota('POST', '/api/oauth/sessao', (c) => {
  const d = lerToken(google.cookie(c.req, 'mr_login'));
  exigir(d?.uid, 'Login com Google expirou. Tente de novo.', 401);
  c.res.setHeader('Set-Cookie', 'mr_login=; Path=/; Max-Age=0');
  return { token: tokenDe(db.usuarios[d.uid]), usuario: perfil(db.usuarios[d.uid]) };
});
rota('GET', '/api/saude', () => ({ ok: true }));
rota('GET', '/api/meta', () => ({ niveis: NIVEIS, jogos: JOGOS, google: google.ativo(), persistente: remoto, medalhas: MEDALHAS, fases: FASES.map(({ nome, icone }) => ({ nome, icone })), modelos: Object.values(banco).flat().filter((q) => ['CRISIS_CARTA', 'ROTA', 'DICAS'].includes(q.tipo)).map((q) => ({ resposta: q.tipo === 'DICAS' ? q.params.alternativas[0] : '', id: q.id, tipo: q.tipo, enunciado: q.enunciado })) }));

rota('POST', '/api/cadastro', async (c) => {
  limitar('cad:' + c.ip, 40);
  const { papel, nivel } = c.body;
  const nome = texto(c.body.nome, 60), email = texto(c.body.email, 120).toLowerCase(), senha = String(c.body.senha || '');
  exigir(nome && /^\S+@\S+\.\S+$/.test(email), 'Informe nome e e-mail válidos.');
  exigir(senha.length >= 8 && senha.length <= 200, 'A senha precisa ter pelo menos 8 caracteres.');
  exigir(papel === 'PROFESSOR' || papel === 'ALUNO', 'Escolha seu papel.');
  const sal = crypto.randomBytes(16).toString('hex');
  const senhaHash = await hash(senha, sal);
  exigir(!Object.values(db.usuarios).some((u) => u.email === email), 'Este e-mail já está cadastrado.', 409);
  const u = { id: crypto.randomUUID(), nome, email, papel, sal, senhaHash, nivel: Object.hasOwn(NIVEIS, nivel) ? nivel : 'f2', quartzo: 0, altitude: 0, altSemana: 0, semana: semana(), itens: [], carimbos: [] };
  db.usuarios[u.id] = u; salvar();
  return { token: tokenDe(u), usuario: perfil(u) };
});
rota('POST', '/api/login', async (c) => {
  const email = texto(c.body.email, 120).toLowerCase();
  limitar(`login:${c.ip}:${email}`, 10);
  const u = Object.values(db.usuarios).find((x) => x.email === email);
  const h = await hash(String(c.body.senha || '').slice(0, 200), u?.sal || 'x');
  exigir(u?.senhaHash && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(u.senhaHash)), 'E-mail ou senha incorretos.', 401);
  return { token: tokenDe(u), usuario: perfil(u) };
});
rota('GET', '/api/eu', (c) => { const u = c.auth?.uid && proprio(db.usuarios, c.auth.uid); exigir(u, 'Faça login para continuar.', 401); return perfil(u); });
rota('POST', '/api/onboarding', (c) => {
  const u = c.auth?.uid && proprio(db.usuarios, c.auth.uid);
  exigir(u, 'Faça login para continuar.', 401);
  exigir(!u.papel, 'Seu perfil já foi escolhido.');
  const b = c.body;
  exigir(b.papel === 'PROFESSOR' || b.papel === 'ALUNO', 'Escolha seu papel.');
  u.papel = b.papel;
  if (u.papel === 'PROFESSOR') { u.escola = texto(b.escola, 100); u.series = (Array.isArray(b.series) ? b.series : []).slice(0, 12).map((x) => texto(x, 12)); }
  else { u.nivel = Object.hasOwn(NIVEIS, b.nivel) ? b.nivel : 'f2'; const a = b.avatar || {}; u.avatar = limparAvatar(a); }
  salvar(); return perfil(u);
});

rota('GET', '/api/explorar', (c) => { usuario(c, 'PROFESSOR'); return [...oficiais, ...Object.values(db.expedicoes).filter((e) => e.publica)].map(resumoExp); });
rota('GET', '/api/biblioteca', (c) => { const u = usuario(c, 'PROFESSOR'); return Object.values(db.expedicoes).filter((e) => e.criadorId === u.id).map(resumoExp); });
rota('GET', `/api/expedicoes/${ID}`, (c) => { const u = usuario(c, 'PROFESSOR'); const e = acharExp(c.p[0]); exigir(e && (e.publica || e.criadorId === u.id), 'Expedição não encontrada.', 404); return e; });
rota('POST', '/api/expedicoes', (c) => { const u = usuario(c, 'PROFESSOR'); const e = { id: crypto.randomUUID(), criadorId: u.id, ...dadosExp(c.body) }; db.expedicoes[e.id] = e; salvar(); return e; });
rota('PUT', `/api/expedicoes/${ID}`, (c) => { const u = usuario(c, 'PROFESSOR'); const e = proprio(db.expedicoes, c.p[0]); exigir(e && e.criadorId === u.id, 'Você só edita as suas expedições.', 403); Object.assign(e, dadosExp(c.body)); salvar(); return e; });
rota('DELETE', `/api/expedicoes/${ID}`, (c) => { const u = usuario(c, 'PROFESSOR'); const e = proprio(db.expedicoes, c.p[0]); exigir(e && e.criadorId === u.id, 'Você só apaga as suas expedições.', 403); delete db.expedicoes[e.id]; salvar(); return { ok: true }; });
rota('POST', `/api/expedicoes/${ID}/clonar`, (c) => { const u = usuario(c, 'PROFESSOR'); const o = acharExp(c.p[0]); exigir(o && (o.publica || o.criadorId === u.id), 'Expedição não encontrada.', 404); const e = { id: crypto.randomUUID(), criadorId: u.id, titulo: `${o.titulo} (cópia)`.slice(0, 100), nivel: o.nivel, pasta: 'Clonadas', publica: false, questoes: JSON.parse(JSON.stringify(o.questoes)) }; db.expedicoes[e.id] = e; salvar(); return e; });

rota('POST', '/api/sessoes', (c) => {
  const u = usuario(c, 'PROFESSOR'); const e = acharExp(c.body.expedicaoId);
  exigir(e && (e.publica || e.criadorId === u.id), 'Expedição não encontrada.', 404);
  const modo = c.body.modo; exigir(['AO_VIVO', 'DEVER_CASA', 'EQUIPE', 'IETI', 'GUERRA', 'CHAO'].includes(modo), 'Modo inválido.');
  const questoes = e.questoes.filter((q) => modo !== 'CHAO' || (q.tipo === 'QUIZ' && q.params.alternativas.length <= 4));
  exigir(questoes.length, 'O Quiz no chão precisa de uma expedição com perguntas de quiz.');
  let expira = null;
  if (modo === 'DEVER_CASA') { expira = Date.parse(c.body.expira); exigir(expira > Date.now(), 'Escolha um prazo no futuro.'); }
  const turmaId = c.body.turmaId || null;
  exigir(!turmaId || proprio(db.turmas, turmaId)?.professorId === u.id, 'Turma não encontrada.', 404);
  const maxTentativas = modo === 'DEVER_CASA' ? Math.min(10, Math.max(1, Math.floor(Number(c.body.maxTentativas)) || 1)) : 1;
  const s = { turmaId, maxTentativas, expedicaoId: e.id, id: crypto.randomUUID(), pin: codigoUnico(db.sessoes, 'pin'), professorId: u.id, titulo: e.titulo, nivel: e.nivel, questoes: JSON.parse(JSON.stringify(questoes)), modo, expira, status: modo === 'DEVER_CASA' ? 'EM_ANDAMENTO' : 'AGUARDANDO', criada: Date.now() };
  db.sessoes[s.id] = s; salvar(); return infoSessao(s);
});
rota('GET', '/api/sessoes', (c) => { const u = usuario(c, 'PROFESSOR'); return Object.values(db.sessoes).filter((s) => s.professorId === u.id).sort((a, b) => b.criada - a.criada).map((s) => ({ ...infoSessao(s), jogadores: participantes(s).length, precisao: relatorio(s).precisao })); });
rota('GET', `/api/sessoes/${ID}`, (c) => { const s = minhaSessao(c); return { ...infoSessao(s), ...relatorio(s), boletim: boletim(s), matriz: matriz(s) }; });
rota('POST', `/api/sessoes/${ID}/iniciar`, (c) => {
  const s = minhaSessao(c); exigir(s.status === 'AGUARDANDO', 'A sessão já começou.');
  const l = jogo.embaralhar(participantes(s)); exigir(l.length, 'Espere pelo menos um alpinista entrar.');
  if (s.modo === 'EQUIPE') { const n = Math.ceil(l.length / 4); l.forEach((t, i) => (t.equipe = (i % n) + 1)); }
  if (s.modo === 'GUERRA') { exigir(l.length >= 2, 'A guerra precisa de pelo menos 2 alpinistas.'); l.forEach((t, i) => (t.equipe = (i % 2) + 1)); }
  if (s.modo === 'IETI') s.vida = Math.max(3, Math.round(l.length * s.questoes.length * 0.5));
  if (s.modo === 'CHAO') novaRodada(s, 0);
  l.forEach((t) => (t.inicio = Date.now()));
  s.status = 'EM_ANDAMENTO'; salvar(); return infoSessao(s);
});
rota('POST', `/api/sessoes/${ID}/encerrar`, (c) => { const s = minhaSessao(c); encerrar(s); salvar(); return infoSessao(s); });
rota('POST', `/api/sessoes/${ID}/revisao`, (c) => {
  const s = minhaSessao(c);
  const alvo = c.body.qid ? s.questoes.find((q) => q.id === c.body.qid) : null;
  const ruins = new Set(alvo ? [alvo.bncc] : relatorio(s).habilidades.filter((h) => h.erros).slice(0, 3).map((h) => h.bncc));
  const questoes = s.questoes.filter((q) => ruins.has(q.bncc));
  exigir(questoes.length, 'Nenhum erro registrado: não há o que revisar.');
  const e = { id: crypto.randomUUID(), criadorId: s.professorId, titulo: `Revisão — ${s.titulo}`.slice(0, 100), nivel: s.nivel, pasta: 'Revisões', publica: false, questoes };
  db.expedicoes[e.id] = e; salvar(); return resumoExp(e);
});

rota('GET', `/api/sessoes/${ID}/lobby`, (c) => lobbyDe(minhaSessao(c)));
rota('DELETE', `/api/sessoes/${ID}/jogadores/${ID}`, (c) => {
  const s = minhaSessao(c); exigir(s.status === 'AGUARDANDO', 'Só dá para remover antes de iniciar.');
  for (const t of todas(s)) if (chaveDe(t) === c.p[1]) { delete db.tentativas[t.id]; presencas.delete(t.id); }
  salvar(); return { ok: true };
});
rota('POST', `/api/partidas/${ID}/lobby`, (c) => {
  const t = minhaTentativa(c); const s = t.sessaoId && proprio(db.sessoes, t.sessaoId);
  exigir(s, 'Esta partida não tem sala.', 404);
  resolverChao(s); // decide a rodada antes de aceitar a nova posição
  const p = lugar(t), n = (v, a, b, atual) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : atual);
  p.x = n(c.body.x, 3, 97, p.x); p.y = n(c.body.y, 48, 96, p.y); p.visto = Date.now();
  if (Number.isInteger(c.body.gesto) && c.body.gesto >= 0 && c.body.gesto < 8) { p.gesto = c.body.gesto; p.gestoAte = Date.now() + 3500; }
  catar(s, t, p);
  return lobbyDe(s, t);
});
rota('POST', `/api/partidas/${ID}/avatar`, (c) => {
  const t = minhaTentativa(c); t.avatar = limparAvatar(c.body.avatar);
  const u = t.alunoId && proprio(db.usuarios, t.alunoId); if (u) u.avatar = t.avatar;
  salvar(); return { avatar: t.avatar };
});
rota('GET', `/api/partidas/${ID}/podio`, (c) => {
  const t = minhaTentativa(c); const s = t.sessaoId && proprio(db.sessoes, t.sessaoId);
  exigir(s, 'Esta partida não tem sala.', 404);
  const finalizada = infoSessao(s).status === 'FINALIZADA';
  const r = ranking(s);
  return { finalizada, titulos: finalizada ? titulos(s) : [], vencido: !!s.vencido, guerra: guerraDe(s), modo: s.modo, total: r.lista.length, posicao: r.lista.findIndex((x) => x.chave === chaveDe(t)) + 1, equipe: t.equipe,
    top: finalizada ? r.lista.slice(0, 3).map((x) => ({ nome: x.nome, altitude: x.altitude, avatar: x.avatar, eu: x.chave === chaveDe(t) })) : [],
    equipes: finalizada && r.equipes ? r.equipes.slice(0, 3) : null };
});

rota('POST', '/api/avatar', (c) => { const u = usuario(c, 'ALUNO'); u.avatar = limparAvatar(c.body.avatar); salvar(); return perfil(u); });
rota('POST', '/api/duelos', (c) => {
  const u = usuario(c, 'ALUNO'); const nivel = c.body.nivel;
  exigir(Object.hasOwn(NIVEIS, nivel), 'Nível inválido.'); limitar('duelo:' + u.id, 10); limpar();
  const q = jogo.embaralhar(banco[nivel].filter((x) => x.tipo === 'QUIZ' || x.tipo === 'PIN_MAPA')).slice(0, 7);
  const s = { id: crypto.randomUUID(), pin: codigoUnico(db.sessoes, 'pin'), professorId: null, expedicaoId: null, turmaId: null, maxTentativas: 1, titulo: 'Duelo 1v1', nivel, questoes: q, modo: 'DUELO', expira: null, status: 'AGUARDANDO', criada: Date.now() };
  const t = jogo.novaTentativa('duelo', nivel, q, { sessaoId: s.id, eventos: true, alunoId: u.id, nome: u.nome.slice(0, 30), equipe: null, avatar: u.avatar ? limparAvatar(u.avatar) : sortearAvatar() });
  db.sessoes[s.id] = s; db.tentativas[t.id] = t; salvar();
  return { id: t.id, pin: s.pin };
});
rota('POST', '/api/trilha', (c) => {
  const u = usuario(c, 'ALUNO'); const { nivel } = c.body; const fase = Number(c.body.fase);
  exigir(Object.hasOwn(NIVEIS, nivel) && Number.isInteger(fase) && FASES[fase], 'Fase inválida.');
  exigir(fase <= (u.trilha?.[nivel] || 0), 'Essa fase ainda está trancada.', 403);
  limpar();
  const q = jogo.embaralhar(banco[nivel].filter(FASES[fase].filtro)).slice(0, fase === 5 ? 6 : 4);
  if (fase === 5) q[q.length - 1] = { ...q[q.length - 1], chefe: true, altitude: q[q.length - 1].altitude * 2 };
  const t = jogo.novaTentativa('trilha', nivel, q, { alunoId: u.id, nome: u.nome, fase, avatar: u.avatar ? limparAvatar(u.avatar) : null });
  db.tentativas[t.id] = t; salvar(); return { id: t.id };
});

rota('POST', `/api/sessoes/${ID}/ambiente`, (c) => {
  const s = minhaSessao(c), n = (v, max, atual) => (Number.isInteger(v) && v >= 0 && v < max ? v : atual);
  s.cenario = n(c.body.cenario, 5, s.cenario || 0); s.clima = n(c.body.clima, 4, s.clima || 0); salvar(); return infoSessao(s);
});
rota('POST', `/api/sessoes/${ID}/pausar`, (c) => {
  const s = minhaSessao(c); exigir(infoSessao(s).status === 'EM_ANDAMENTO' && !['CHAO', 'DEVER_CASA'].includes(s.modo), 'Não dá para pausar agora.');
  if (s.pausa) { const d = Date.now() - s.pausa; todas(s).forEach((t) => t.inicio && (t.inicio += d)); s.pausa = null; } else s.pausa = Date.now();
  salvar(); return infoSessao(s);
});
rota('POST', `/api/sessoes/${ID}/rodada`, (c) => {
  const s = minhaSessao(c); exigir(s.modo === 'CHAO' && s.status === 'EM_ANDAMENTO', 'Esta sala não está no quiz no chão.');
  resolverChao(s);
  if (!s.chao.revelada) { s.chao.fim = Date.now(); resolverChao(s); }
  else if (s.chao.i + 1 < s.questoes.length) novaRodada(s, s.chao.i + 1);
  else encerrar(s);
  salvar(); return infoSessao(s);
});
rota('POST', `/api/partidas/${ID}/poder`, (c) => {
  const t = minhaTentativa(c), e = estadoDe(t), nome = c.body.nome;
  exigir(!e.aguardando && !e.pausada && !t.fim && c.body.passo === t.respostas.length, 'Agora não dá.', 409);
  const q = jogo.atual(t);
  if (nome === 'dica') { exigir(q.tipo === 'DICAS' && (t.dicas || 1) < q.params.dicas.length, 'Não há mais dicas.'); t.dicas = (t.dicas || 1) + 1; salvar(); return estadoDe(t); }
  exigir(['gelo', 'tesoura', 'corda'].includes(nome), 'Poder desconhecido.');
  if (nome === 'gelo') exigir(q.tempo > 0 && t.inicio, 'Esta questão não tem relógio.');
  if (nome === 'tesoura') exigir(t.ordem && t.ordem.length > 2 && !t.cortadas, 'A tesoura só corta alternativas (uma vez por questão).');
  if (nome === 'corda') exigir(t.ravina, 'A corda só serve dentro da ravina.');
  const u = t.alunoId && proprio(db.usuarios, t.alunoId);
  if (t.poderes[nome] > 0) t.poderes[nome]--;
  else { exigir(u?.estoque?.[nome] > 0, 'Você não tem mais esse poder.'); u.estoque[nome]--; }
  if (nome === 'gelo') t.inicio += 15000;
  if (nome === 'tesoura') t.cortadas = jogo.embaralhar(t.ordem.map((orig, i) => (orig === q.params.correta ? -1 : i)).filter((i) => i >= 0)).slice(0, 2);
  if (nome === 'corda') { t.ravina = null; t.ordem = null; t.cortadas = null; t.inicio = null; if (t.indice >= t.questoes.length) { t.fim = true; premiar(t); } }
  salvar(); return estadoDe(t);
});
rota('POST', '/api/loja/poder', (c) => {
  const u = usuario(c, 'ALUNO'), nome = c.body.nome;
  exigir(['gelo', 'tesoura', 'corda'].includes(nome), 'Poder desconhecido.'); exigir(u.quartzo >= 25, 'Cristais insuficientes.');
  u.estoque ||= {}; exigir((u.estoque[nome] || 0) < 9, 'Estoque cheio.'); u.quartzo -= 25; u.estoque[nome] = (u.estoque[nome] || 0) + 1; salvar(); return perfil(u);
});
rota('POST', '/api/treino', (c) => {
  const u = usuario(c, 'ALUNO'); const ids = new Set(u.erradas || []);
  const q = jogo.embaralhar(Object.values(banco).flat().filter((x) => ids.has(x.id))).slice(0, 8);
  exigir(q.length, 'Nenhum erro guardado. Jogue uma partida primeiro!');
  limpar();
  const t = jogo.novaTentativa('treino', u.nivel, q, { alunoId: u.id, nome: u.nome, avatar: u.avatar ? limparAvatar(u.avatar) : null });
  db.tentativas[t.id] = t; salvar(); return { id: t.id };
});

rota('POST', '/api/entrar', (c) => {
  limitar('pin:' + c.ip, 200); // uma sala inteira costuma sair pelo mesmo IP
  const pin = String(c.body.pin || '').replace(/\D/g, '');
  const s = Object.values(db.sessoes).find((x) => x.pin === pin);
  exigir(s, 'Código não encontrado.', 404);
  exigir(infoSessao(s).status !== 'FINALIZADA', 'Esta expedição já terminou.');
  const u = c.auth?.uid && proprio(db.usuarios, c.auth.uid);
  exigir(!u || u.papel === 'ALUNO', 'Professores não entram como alunos. Saia da conta para testar.');
  const nome = u ? u.nome : texto(c.body.nome, 30);
  exigir(nome, 'Diga seu nome de alpinista.');
  const lista = participantes(s);
  if (u) {
    const minhas = todas(s).filter((t) => t.alunoId === u.id);
    const aberta = minhas.find((t) => !t.fim);
    if (aberta) return { id: aberta.id };
    if (minhas.length >= (s.maxTentativas || 1)) return { id: minhas.at(-1).id };
  }
  exigir(lista.length < (s.modo === 'DUELO' ? 2 : 100), s.modo === 'DUELO' ? 'Esse duelo já tem dois alpinistas.' : 'A sala está cheia.');
  exigir(!lista.some((t) => (!u || t.alunoId !== u.id) && t.nome.toLowerCase() === nome.toLowerCase()), 'Já tem alguém com esse nome na sala.');
  const t = jogo.novaTentativa(s.modo === 'DUELO' ? 'duelo' : 'escalada', s.nivel, s.questoes, { sessaoId: s.id, alunoId: u ? u.id : null, nome, equipe: null, avatar: u?.avatar ? limparAvatar(u.avatar) : sortearAvatar() });
  if (s.modo === 'EQUIPE' && s.status === 'EM_ANDAMENTO') {
    const n = {}; lista.forEach((x) => (n[x.equipe] = (n[x.equipe] || 0) + 1));
    const vaga = Object.entries(n).sort((a, b) => a[1] - b[1])[0];
    t.equipe = vaga && vaga[1] < 4 ? Number(vaga[0]) : Object.keys(n).length + 1;
  }
  t.eventos = ['AO_VIVO', 'EQUIPE', 'DUELO', 'IETI', 'GUERRA'].includes(s.modo);
  if (s.modo === 'GUERRA' && s.status === 'EM_ANDAMENTO') t.equipe = lista.filter((x) => x.equipe === 1).length <= lista.filter((x) => x.equipe === 2).length ? 1 : 2;
  db.tentativas[t.id] = t;
  // O duelo começa sozinho quando o segundo chega (com 4 s para a contagem aparecer).
  if (s.modo === 'DUELO' && participantes(s).length === 2) { s.status = 'EM_ANDAMENTO'; todas(s).forEach((x) => (x.inicio = null)); }
  salvar();
  return { id: t.id, token: u ? null : criarToken({ tid: t.id }) };
});
rota('POST', '/api/partidas', (c) => {
  const u = usuario(c); const { jogo: j, nivel } = c.body;
  exigir(Object.hasOwn(JOGOS, j) && Object.hasOwn(NIVEIS, nivel), 'Jogo ou nível inválido.');
  limpar();
  let q = jogo.embaralhar(banco[nivel].filter((x) => JOGOS[j].tipos.includes(x.tipo) && (!JOGOS[j].figuras || x.params.figura)));
  if (j === 'escalada') {
    q = q.slice(0, 9);
    const ultimo = q.length - 1;
    q[ultimo] = { ...q[ultimo], chefe: true, altitude: q[ultimo].altitude * 2 }; // Pico Chefe
  }
  const t = jogo.novaTentativa(j, nivel, q, { alunoId: u.id, nome: u.nome, avatar: u.avatar ? limparAvatar(u.avatar) : null });
  db.tentativas[t.id] = t; salvar(); return { id: t.id };
});
rota('GET', `/api/partidas/${ID}`, (c) => estadoDe(minhaTentativa(c)));
rota('POST', `/api/partidas/${ID}/responder`, (c) => {
  const t = minhaTentativa(c); const antes = estadoDe(t);
  exigir(!antes.aguardando, 'A expedição ainda não começou.');
  exigir(!antes.pausada, 'O professor pausou a expedição.', 409);
  exigir(!t.fim, 'Partida encerrada.');
  // impede que um clique duplo responda a questão seguinte
  exigir(c.body.passo === t.respostas.length, 'Essa questão já foi respondida.', 409);
  const resultado = jogo.responder(t, c.body.resposta);
  premiar(t);
  const s = t.sessaoId && proprio(db.sessoes, t.sessaoId);
  if (s?.modo === 'DUELO' && todas(s).every((x) => x.fim)) s.status = 'FINALIZADA';
  if (s?.modo === 'IETI' && ietiDe(s)?.resta === 0) { s.vencido = true; encerrar(s); }
  salvar();
  return { resultado };
});

rota('GET', '/api/loja', (c) => { usuario(c, 'ALUNO'); return LOJA; });
rota('POST', '/api/loja/comprar', (c) => {
  const u = usuario(c, 'ALUNO'); const i = LOJA.find((x) => x.id === c.body.item);
  exigir(i, 'Item inexistente.'); exigir(!u.itens.includes(i.id), 'Você já tem este item.'); exigir(u.quartzo >= i.preco, 'Cristais insuficientes.');
  u.quartzo -= i.preco; u.itens.push(i.id); salvar(); return perfil(u);
});
rota('GET', '/api/liga', (c) => {
  const eu = usuario(c, 'ALUNO'); const minha = liga(altSemana(eu));
  return { liga: minha, ranking: Object.values(db.usuarios).filter((u) => u.papel === 'ALUNO' && liga(altSemana(u)) === minha).map((u) => ({ nome: u.nome.split(' ')[0], altitude: altSemana(u), eu: u.id === eu.id })).sort((a, b) => b.altitude - a.altitude).slice(0, 30) };
});
rota('GET', '/api/turmas', (c) => {
  const u = usuario(c);
  return Object.values(db.turmas).filter((t) => (u.papel === 'PROFESSOR' ? t.professorId === u.id : t.alunos.includes(u.id)))
    .map((t) => ({ id: t.id, nome: t.nome, codigo: t.codigo, alunos: u.papel === 'PROFESSOR' ? t.alunos.map((id) => db.usuarios[id]).filter(Boolean).map((a) => ({ nome: a.nome, altitude: a.altitude, semana: altSemana(a) })) : undefined }));
});
rota('POST', '/api/turmas', (c) => { const u = usuario(c, 'PROFESSOR'); const nome = texto(c.body.nome, 60); exigir(nome, 'Dê um nome à turma.'); const t = { id: crypto.randomUUID(), professorId: u.id, nome, codigo: codigoUnico(db.turmas, 'codigo'), alunos: [] }; db.turmas[t.id] = t; salvar(); return t; });
rota('POST', '/api/turmas/entrar', (c) => { const u = usuario(c, 'ALUNO'); limitar('turma:' + u.id, 15); const t = Object.values(db.turmas).find((x) => x.codigo === String(c.body.codigo || '').trim()); exigir(t, 'Turma não encontrada.', 404); if (!t.alunos.includes(u.id)) t.alunos.push(u.id); salvar(); return { nome: t.nome }; });

// ---------- servidor ----------
function lerCorpo(req) {
  return new Promise((ok, no) => {
    let s = '', grande = false;
    req.on('data', (d) => { if (s.length > 300000) grande = true; else s += d; });
    req.on('end', () => { if (grande) return no(new Erro(413, 'Envio grande demais.')); try { const j = s ? JSON.parse(s) : {}; ok(j && typeof j === 'object' ? j : {}); } catch { no(new Erro(400, 'JSON inválido.')); } });
    req.on('error', no);
  });
}
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const json = (st, o) => { res.writeHead(st, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/auth/google')) return await google.tratar(req, res, url, tokenDe);
    if (url.pathname.startsWith('/api/')) {
      for (const r of rotas) {
        const m = r.m === req.method && url.pathname.match(r.re);
        if (!m) continue;
        const ctx = { req, res, p: m.slice(1), body: req.method === 'GET' ? {} : await lerCorpo(req), auth: lerToken(req.headers.authorization?.replace('Bearer ', '')), ip: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim() };
        return json(200, await r.fn(ctx));
      }
      return json(404, { erro: 'Rota não encontrada.' });
    }
    if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    const alvo = Object.hasOwn(ARQUIVOS, url.pathname) ? ARQUIVOS[url.pathname] : null;
    if (!alvo) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 — trilha não encontrada.'); }
    res.writeHead(200, { 'Content-Type': alvo[1], 'Cache-Control': 'no-cache' });
    fs.createReadStream(path.join(__dirname, alvo[0])).pipe(res);
  } catch (e) {
    if (!e.status) console.error(e);
    json(e.status || 500, { erro: e.status ? e.message : 'Algo deu errado no servidor.' });
  }
});

carregar().then(() => {
  server.listen(PORT, () => console.log('Montanhas e Ravinas na porta ' + PORT));
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => flush().finally(() => process.exit(0)));
}).catch((e) => { console.error(e.message); process.exit(1); });
