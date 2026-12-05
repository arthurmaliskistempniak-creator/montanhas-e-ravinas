// Sprite Vault - servidor sem nenhuma dependencia (Node 18+)
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const API = process.env.POKEAPI_BASE || 'https://pokeapi.co/api/v2';
const TTL = 1000 * 60 * 60 * 12; // 12h de cache

// So estes arquivos podem ser acessados pelo navegador
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/shim.js': ['shim.js', 'application/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon.ico': ['favicon.svg', 'image/svg+xml'],
};

const cache = new Map();

async function buscar(caminho, enxugar) {
  const salvo = cache.get(caminho);
  if (salvo && Date.now() - salvo.t < TTL) return salvo.dados;
  try {
    const r = await fetch(API + caminho, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw Object.assign(new Error('PokeAPI ' + r.status), { status: r.status });
    const dados = enxugar(await r.json());
    if (cache.size > 3000) cache.delete(cache.keys().next().value);
    cache.set(caminho, { t: Date.now(), dados });
    return dados;
  } catch (e) {
    if (salvo) return salvo.dados; // usa cache velho se a PokeAPI cair
    throw e;
  }
}

const idDaUrl = (u) => Number(u.split('/').filter(Boolean).pop());

const ROTAS = [
  [/^\/api\/lista$/, () => buscar('/pokemon-species?limit=3000', (j) =>
    j.results.map((p) => ({ id: idDaUrl(p.url), nome: p.name })).sort((a, b) => a.id - b.id))],
  [/^\/api\/tipo\/([a-z]+)$/, (t) => buscar('/type/' + t, (j) =>
    j.pokemon.map((p) => idDaUrl(p.pokemon.url)))],
  [/^\/api\/especie\/(\d+)$/, (id) => buscar('/pokemon-species/' + id, (j) => ({
    id: j.id,
    nome: j.name,
    variantes: j.varieties.map((v) => ({ nome: v.pokemon.name, padrao: v.is_default })),
  }))],
  [/^\/api\/pokemon\/([a-z0-9-]+)$/, (n) => buscar('/pokemon/' + n, (j) => ({
    id: j.id,
    nome: j.name,
    tipos: j.types.map((t) => t.type.name),
    formas: j.forms.map((f) => f.name),
    sprites: j.sprites,
  }))],
  [/^\/api\/forma\/([a-z0-9-]+)$/, (n) => buscar('/pokemon-form/' + n, (j) => ({
    nome: j.name,
    sprites: j.sprites,
  }))],
];

function responder(req, res, status, tipo, corpo, cacheControl) {
  const headers = {
    'Content-Type': tipo,
    'Cache-Control': cacheControl || 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  let buf = Buffer.from(corpo);
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    buf = zlib.gzipSync(buf);
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

const json = (req, res, status, obj, cc) =>
  responder(req, res, status, 'application/json; charset=utf-8', JSON.stringify(obj), cc);

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') return json(req, res, 200, { ok: true, cache: cache.size });

  if (Object.hasOwn(ESTATICOS, url)) {
    const [arquivo, tipo] = ESTATICOS[url];
    return fs.readFile(path.join(__dirname, arquivo), (erro, dados) => {
      if (erro) return json(req, res, 500, { erro: 'Arquivo ausente: ' + arquivo });
      responder(req, res, 200, tipo, dados);
    });
  }

  for (const [regex, fn] of ROTAS) {
    const m = url.match(regex);
    if (!m) continue;
    try {
      return json(req, res, 200, await fn(m[1]), 'public, max-age=3600');
    } catch (e) {
      console.error(url, e.message);
      return json(req, res, e.status === 404 ? 404 : 502, { erro: e.message });
    }
  }
  json(req, res, 404, { erro: 'Nao encontrado' });
}).listen(PORT, () => console.log('Sprite Vault rodando na porta ' + PORT));
