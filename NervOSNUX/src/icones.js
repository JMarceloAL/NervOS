// Aparencia dos apps nos cards (Inicio, Containers, Projetos e Meus apps): icone e nome exibido.
// Ordem: o que a pessoa escolheu na edicao (icones.json) > o da Loja (pelo app instalado ou pela imagem) > nenhum.
// A imagem enviada ja chega do navegador como PNG de 128x128: fica dentro do icones.json, entao vai junto no backup da configuracao.
const crypto = require('crypto');
const config = require('./config');
const { criarStore } = require('./store');
const loja = require('./loja');
const { erro } = require('./util');

const store = criarStore(config.ARQ_ICONES, {});   // 'c:nome' (container), 'p:nome' (projeto) ou 'g:nome' (app do compose) -> { url } ou { id, png (base64) }, e { titulo }
let mem = null;   // copia em memoria: as listas consultam a cada atualizacao da tela
const ler = () => { if (!mem) { try { mem = store.ler(); } catch (e) { console.error('[NervOS]', e.message); mem = {}; } } return mem; };
const chave = (tipo, nome) => ({ container: 'c:', grupo: 'g:' }[tipo] || 'p:') + nome;

const MAX_PNG = 200 * 1024;
const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const URL_OK = /^https?:\/\/[^\s"'<>`\\]{1,490}$/i;

// ---- icone da Loja: o app que instalou (rotulo painel.app) ou um app com a mesma imagem ----
// "lscr.io/linuxserver/jellyfin:latest" e "linuxserver/jellyfin" sao a mesma imagem para este fim
const repositorio = img => String(img || '').toLowerCase().split('@')[0].replace(/:[^/:]*$/, '').replace(/^(docker\.io|index\.docker\.io|lscr\.io|ghcr\.io|localhost)\//, '').replace(/^library\//, '');
let indice = { t: 0, chaves: new Map(), imagens: new Map() };
const daLoja = (imagem, app) => {
  if (Date.now() - indice.t > 60000) {   // as bibliotecas mudam pouco: refaz no maximo 1x por minuto
    const chaves = new Map(), imagens = new Map();
    for (const a of loja.todos()) {
      if (!a.logo) continue;
      chaves.set(a.chave, a.logo);
      const r = repositorio(a.imagem);
      if (!imagens.has(r)) imagens.set(r, a.logo);
    }
    indice = { t: Date.now(), chaves, imagens };
  }
  return (app && indice.chaves.get(app)) || indice.imagens.get(repositorio(imagem)) || '';
};

const escolhido = (tipo, nome) => {
  const i = ler()[chave(tipo, nome)];
  return !i ? '' : i.url ? String(i.url) : i.id ? `/api/icones/${i.id}` : '';
};
// endereco do icone para a tela ('' = nao tem)
const de = (tipo, nome, imagem, app) => escolhido(tipo, nome) || (tipo === 'container' ? daLoja(imagem, app) : '');

// altera so uma parte (icone ou nome) e apaga a entrada quando nao sobra nada
const trocar = (tipo, nome, fn) => {
  const k = chave(tipo, nome);
  mem = null;
  store.atualizar(d => { const n = fn(d[k] || {}); if (Object.keys(n).length) d[k] = n; else delete d[k]; });
};
// pedido = { png: 'data:image/png;base64,...' } ou { url } ou {} (volta para o da Loja)
const definir = (tipo, nome, pedido) => {
  const { png, url } = pedido || {};
  let novo = null;
  if (png) {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(png));
    const b = m && Buffer.from(m[1], 'base64');
    if (!b || !b.subarray(0, 8).equals(ASSINATURA_PNG)) throw erro(400, 'O ícone enviado não é uma imagem válida');
    if (b.length > MAX_PNG) throw erro(400, 'Ícone grande demais (máx. 200 KB)');
    novo = { id: crypto.createHash('sha256').update(b).digest('hex').slice(0, 32), png: b.toString('base64') };
  } else if (url) {
    if (!URL_OK.test(String(url).trim())) throw erro(400, 'Endereço do ícone inválido: use um link http:// ou https:// de uma imagem');
    novo = { url: String(url).trim() };
  }
  trocar(tipo, nome, ({ titulo }) => ({ ...(titulo && { titulo }), ...novo }));
};

// ---- nome exibido no card: so na tela. O nome de verdade (container, pasta de dados, tarefas, permissoes) nao muda ----
const MAX_TITULO = 40;
const titulo = (tipo, nome) => String((ler()[chave(tipo, nome)] || {}).titulo || '');
// vazio (ou igual ao nome de verdade) volta ao padrao; devolve o que ficou valendo
const definirTitulo = (tipo, nome, texto) => {
  if (typeof texto !== 'string') throw erro(400, 'Informe o nome do card');
  const t = texto.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();   // sem quebras nem caracteres invisiveis
  if ([...t].length > MAX_TITULO) throw erro(400, `Nome do card muito grande (máx. ${MAX_TITULO} letras)`);
  const novo = t === nome ? '' : t;
  trocar(tipo, nome, ({ titulo: _, ...icone }) => ({ ...icone, ...(novo && { titulo: novo }) }));
  return novo;
};
// app removido pelo NervOS: o icone e o nome escolhidos saem junto
const esquecer = (tipo, nomes) => {
  const ks = [].concat(nomes).map(n => chave(tipo, n)).filter(k => k in ler());
  if (!ks.length) return;
  mem = null;
  store.atualizar(d => { for (const k of ks) delete d[k]; });
};
// imagem guardada e os apps que usam ela (a rota confere se a pessoa pode ver algum)
const imagem = id => {
  const usos = Object.entries(ler()).filter(([, i]) => i && i.id === id && i.png);
  return usos.length ? { png: Buffer.from(usos[0][1].png, 'base64'), apps: usos.map(([k]) => ({ tipo: k[0] === 'c' ? 'container' : 'projeto', nome: k.slice(2) })) } : null;
};

module.exports = { de, escolhido, daLoja, definir, titulo, definirTitulo, esquecer, imagem };
