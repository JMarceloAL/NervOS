// Loja de apps: junta o catalogo proprio (catalogo.js) com bibliotecas importadas.
// Uma biblioteca e uma URL de templates no formato do Portainer (v2 ou v3), o padrao usado pela comunidade.
const fs = require('fs'), path = require('path');
const config = require('./config');
const { criarStore } = require('./store');
const { erro } = require('./util');
const CATALOGO = require('./catalogo');

const PROPRIA = 'nervos';   // id da biblioteca embutida (catalogo.js)
const SUGESTOES = [
  { nome: 'Portainer (oficial)', url: 'https://raw.githubusercontent.com/portainer/templates/v3/templates.json' },
  { nome: 'LinuxServer.io', url: 'https://raw.githubusercontent.com/technorabilia/portainer-templates/main/lsio/templates/templates.json' },
  { nome: 'Comunidade (Lissy93)', url: 'https://raw.githubusercontent.com/Lissy93/portainer-templates/main/templates.json' }   // ~430 apps, inclui McMyAdmin
];
const MAX_BYTES = 20 * 1024 * 1024, ATUALIZAR_A_CADA = 24 * 3600 * 1000;

const arqCache = id => path.join(config.DIR_CACHE, `loja-${id}.json`);
const cache = new Map();   // id -> { apps, atualizadaEm, erro }

// ---- conversao dos templates para o formato interno ----
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const texto = (s, max = 600) => String(s || '')
  .replace(/<[^>]*>/g, ' ')                     // tags HTML das notas
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')      // links markdown [texto](url)
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const IMAGEM = /^[a-z0-9][a-z0-9._\/:@-]*$/i;
const WEB = /^\d+(:https?)?(,\d+(:https?)?)*$/;   // ex.: '8443:https' (extensao do NervOS ao formato do Portainer)
const httpUrl = s => /^https?:\/\//i.test(String(s || '')) ? String(s) : '';

// "8080:80/tcp", "80/tcp", "0.0.0.0:53:53/udp", "25500-25600:25500-25600" -> { container, host, proto, qtd }
// qtd > 1 = faixa de portas seguidas (container..container+qtd-1 -> host..host+qtd-1)
const MAX_FAIXA = 1000;
const lerPorta = p => {
  const m = String(p).trim().match(/^(?:\d{1,3}(?:\.\d{1,3}){3}:)?(?:(\d+)(?:-(\d+))?:)?(\d+)(?:-(\d+))?(?:\/(tcp|udp))?$/i);
  if (!m) return null;
  const container = Number(m[3]), host = Number(m[1] || m[3]);
  const qtd = (m[4] ? Number(m[4]) : container) - container + 1;
  if (m[2] && Number(m[2]) - host + 1 !== qtd) return null;   // faixas de tamanhos diferentes
  if (!(container > 0) || qtd < 1 || qtd > MAX_FAIXA || container + qtd - 1 > 65535 || host + qtd - 1 > 65535) return null;
  return { container, host, proto: (m[5] || 'tcp').toLowerCase(), qtd };
};
// "sh -c 'echo oi'" -> ['sh', '-c', 'echo oi']
const lerComando = c => Array.isArray(c) ? c.map(String) : (String(c || '').match(/"[^"]*"|'[^']*'|\S+/g) || []).map(s => s.replace(/^(["'])(.*)\1$/, '$2'));

const doTemplate = (t, bib) => {
  if (Number(t.type) !== 1 || !IMAGEM.test(String(t.image || '').trim())) return null;   // so containers simples (stacks ficam de fora)
  if (t.platform && String(t.platform).toLowerCase() !== 'linux') return null;
  const nome = texto(t.title || t.name || t.image, 80);
  const id = slug(t.name || t.title || String(t.image).split('/').pop().split(':')[0]);
  if (!id) return null;
  return {
    chave: `${bib}/${id}`, id, nome, biblioteca: bib,
    desc: texto(t.description, 4000), nota: texto(t.note, 4000), logo: httpUrl(t.logo),   // completas: o card corta, o modal de detalhes mostra tudo
    categorias: [...new Set((Array.isArray(t.categories) ? t.categories : []).map(c => texto(c, 30)).filter(Boolean))],
    imagem: String(t.image).trim(),
    portas: (Array.isArray(t.ports) ? t.ports : []).map(lerPorta).filter(Boolean),
    volumes: (Array.isArray(t.volumes) ? t.volumes : []).filter(v => v && v.container).map(v => ({ container: String(v.container), somenteLeitura: !!v.readonly })),
    env: (Array.isArray(t.env) ? t.env : []).filter(e => e && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name)).map(e => ({
      nome: e.name, rotulo: texto(e.label || e.name, 80), ajuda: texto(e.description, 200),
      valor: String(e.default ?? (Array.isArray(e.select) ? (e.select.find(s => s.default) || e.select[0] || {}).value ?? '' : '')),
      fixo: !!e.preset,
      opcoes: Array.isArray(e.select) ? e.select.map(s => ({ texto: texto(s.text, 60), valor: String(s.value ?? '') })) : null
    })),
    comando: t.command ? lerComando(t.command) : null,
    privilegiado: !!t.privileged, rede: t.network === 'host' ? 'host' : null,
    hostname: t.hostname ? slug(t.hostname) : null, interativo: !!t.interactive,
    rotulos: (Array.isArray(t.labels) ? t.labels : []).filter(l => l && l.name).map(l => ({ nome: String(l.name), valor: String(l.value ?? '') })),
    web: typeof t.web === 'string' && WEB.test(t.web) ? t.web : ''
  };
};

// catalogo.js usa um formato mais curto; converte para o mesmo formato
const doCatalogoProprio = a => ({
  chave: a.id, id: a.id, nome: a.nome, biblioteca: PROPRIA, desc: a.desc || '', sobre: a.sobre || '', nota: '', logo: a.logo || '', categorias: a.categorias || [],
  imagem: a.imagem,
  portas: [
    ...Object.entries(a.portas || {}).map(([c, h]) => ({ container: Number(c), host: Number(h), proto: 'tcp' })),
    ...Object.entries(a.udp || {}).map(([c, h]) => ({ container: Number(c), host: Number(h), proto: 'udp' })),
    ...(a.faixas || []).map(([de, ate]) => ({ container: de, host: de, proto: 'tcp', qtd: ate - de + 1 }))
  ].map(p => ({ qtd: 1, ...p })),
  volumes: (a.vol || []).map(v => ({ container: v, somenteLeitura: false })),
  env: (a.env || []).map(e => { const [n, ...v] = e.split('='); return { nome: n, rotulo: n, ajuda: '', valor: v.join('='), fixo: false, opcoes: null }; }),
  comando: null, privilegiado: false, rede: null, hostname: null, interativo: false, rotulos: [], web: a.web || ''
});

const converterLista = (json, bib) => {
  const lista = Array.isArray(json) ? json : json && Array.isArray(json.templates) ? json.templates : null;
  if (!lista) throw erro(400, 'O arquivo não parece uma lista de templates (esperado { "templates": [...] })');
  const vistos = new Set(), apps = [];
  for (const t of lista) {
    const a = t && typeof t === 'object' ? doTemplate(t, bib) : null;
    if (!a) continue;
    let k = a.chave, n = 2;
    while (vistos.has(k)) k = `${a.chave}-${n++}`;   // mesmo nome repetido na lista
    vistos.add(k); apps.push({ ...a, chave: k });
  }
  return { apps, ignorados: lista.length - apps.length };
};

// na primeira vez ja vem com as duas bibliotecas mais confiaveis
const store = criarStore(config.ARQ_LOJAS, []);
if (!store.existe()) store.gravar(SUGESTOES.slice(0, 2).map(s => ({ id: slug(s.nome), ...s })));

// ---- download e cache ----
const baixar = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw erro(502, `A biblioteca respondeu ${r.status} ${r.statusText}`);
  const txt = await r.text();
  if (txt.length > MAX_BYTES) throw erro(400, 'Biblioteca grande demais (máx. 20 MB)');
  try { return JSON.parse(txt.replace(/^﻿/, '')); } catch { throw erro(400, 'A URL não retornou um JSON válido'); }
};

const lerCache = id => {
  if (cache.has(id)) return cache.get(id);
  try { const c = JSON.parse(fs.readFileSync(arqCache(id), 'utf8')); cache.set(id, c); return c; } catch { return null; }
};

const atualizando = new Map();   // id -> promessa (evita baixar a mesma biblioteca duas vezes ao mesmo tempo)
const atualizar = (bib) => {
  if (atualizando.has(bib.id)) return atualizando.get(bib.id);
  const p = (async () => {
    try {
      const { apps, ignorados } = converterLista(await baixar(bib.url), bib.id);
      const c = { apps, ignorados, atualizadaEm: new Date().toISOString(), erro: null };
      fs.mkdirSync(config.DIR_CACHE, { recursive: true });
      fs.writeFileSync(arqCache(bib.id), JSON.stringify(c));
      cache.set(bib.id, c);
      return c;
    } catch (e) {
      const msg = e.name === 'TimeoutError' ? 'Tempo esgotado ao baixar a biblioteca' : e.message;
      const antigo = lerCache(bib.id);   // sem internet: continua usando a ultima copia baixada
      cache.set(bib.id, { ...(antigo || { apps: [], ignorados: 0, atualizadaEm: null }), erro: msg });
      throw Object.assign(e, { message: msg });
    } finally { atualizando.delete(bib.id); }
  })();
  atualizando.set(bib.id, p);
  return p;
};

// atualiza em segundo plano as bibliotecas sem cache ou com mais de 24 h
const atualizarVencidas = () => {
  for (const b of store.ler()) {
    const c = lerCache(b.id);
    if (!c || !c.atualizadaEm || Date.now() - new Date(c.atualizadaEm) > ATUALIZAR_A_CADA) atualizar(b).catch(e => console.log(`[loja] ${b.nome}: ${e.message}`));
  }
};
setTimeout(atualizarVencidas, 3000).unref();
setInterval(atualizarVencidas, 3600 * 1000).unref();

// ---- bibliotecas locais: os arquivos .json da pasta bibliotecas/ entram na biblioteca do NervOS ----
// (le de novo so quando o arquivo muda; a chave continua "arquivo/app" para nao confundir apps de arquivos diferentes)
const locaisCache = new Map();   // arquivo -> { mtime, bib }
const locais = () => {
  let arquivos = [];
  try { arquivos = fs.readdirSync(config.DIR_BIBLIOTECAS).filter(f => /\.json$/i.test(f)).sort(); } catch { return []; }
  return arquivos.map(f => {
    const arq = path.join(config.DIR_BIBLIOTECAS, f), id = slug(f.replace(/\.json$/i, ''));
    let mtime = 0;
    try { mtime = fs.statSync(arq).mtimeMs; } catch { return null; }
    const c = locaisCache.get(arq);
    if (c && c.mtime === mtime) return c.bib;
    let bib;
    try {
      const json = JSON.parse(fs.readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''));
      const { apps, ignorados } = converterLista(json, id);
      apps.forEach(a => { a.biblioteca = PROPRIA; });
      bib = { id, nome: texto(json.nome || f.replace(/\.json$/i, ''), 40), url: '', arquivo: 'bibliotecas/' + f, fixa: true, local: true, apps, total: apps.length, ignorados, atualizadaEm: new Date(mtime).toISOString(), erro: null };
    } catch (e) {
      bib = { id, nome: f, url: '', arquivo: 'bibliotecas/' + f, fixa: true, local: true, apps: [], total: 0, ignorados: 0, atualizadaEm: null, erro: 'Arquivo inválido: ' + e.message };
    }
    locaisCache.set(arq, { mtime, bib });
    return bib;
  }).filter(b => b && b.id && b.id !== PROPRIA);
};

// ---- consultas ----
const proprios = CATALOGO.map(doCatalogoProprio);
const bibliotecas = () => {
  const loc = locais();
  return [
    { id: PROPRIA, nome: 'NervOS', url: '', arquivo: ['src/catalogo.js', ...loc.map(b => b.arquivo)].join(', '), fixa: true,
      total: proprios.length + loc.reduce((s, b) => s + b.total, 0), ignorados: loc.reduce((s, b) => s + b.ignorados, 0),
      atualizadaEm: null, erro: loc.filter(b => b.erro).map(b => `${b.arquivo}: ${b.erro}`).join(' · ') || null },
    ...store.ler().map(b => { const c = lerCache(b.id) || {}; return { ...b, total: (c.apps || []).length, ignorados: c.ignorados || 0, atualizadaEm: c.atualizadaEm || null, erro: c.erro || null, carregando: atualizando.has(b.id) }; })
  ];
};
const todos = () => [...proprios, ...locais().flatMap(b => b.apps), ...store.ler().flatMap(b => (lerCache(b.id) || {}).apps || [])];
const buscarApp = chave => todos().find(a => a.chave === chave);

const adicionar = async (nome, url) => {
  nome = String(nome || '').trim().slice(0, 40);
  if (!/^https?:\/\/\S+$/i.test(String(url || ''))) throw erro(400, 'Informe uma URL http(s) válida');
  const id = slug(nome);
  if (!id || id === PROPRIA) throw erro(400, 'Dê um nome para a biblioteca');
  if (store.ler().some(b => b.id === id) || locais().some(b => b.id === id)) throw erro(409, 'Já existe uma biblioteca (ou arquivo em bibliotecas/) com esse nome');
  if (store.ler().some(b => b.url === url)) throw erro(409, 'Essa URL já foi importada');
  const bib = { id, nome, url };
  const c = await atualizar(bib);   // so salva se baixar e tiver apps
  if (!c.apps.length) { cache.delete(id); fs.rmSync(arqCache(id), { force: true }); throw erro(400, 'Nenhum app compatível nessa biblioteca (só containers simples são suportados)'); }
  // confere de novo: outra pessoa pode ter importado a mesma enquanto baixava
  store.atualizar(l => { if (l.some(b => b.id === id || b.url === url)) throw erro(409, 'Essa biblioteca acabou de ser importada por outra pessoa'); l.push(bib); });
  return { ...bib, total: c.apps.length, ignorados: c.ignorados };
};

const remover = id => {
  if (id === PROPRIA) throw erro(403, 'A biblioteca do NervOS não pode ser removida');
  store.atualizar(l => { const i = l.findIndex(b => b.id === id); if (i < 0) throw erro(404, 'Biblioteca não encontrada'); l.splice(i, 1); });
  cache.delete(id); fs.rmSync(arqCache(id), { force: true });
};

const atualizarUma = id => {
  const b = store.ler().find(x => x.id === id);
  if (!b) throw erro(404, 'Biblioteca não encontrada');
  return atualizar(b);
};

module.exports = { PROPRIA, SUGESTOES, bibliotecas, todos, buscarApp, adicionar, remover, atualizarUma, converterLista, lerPorta, lerComando };
