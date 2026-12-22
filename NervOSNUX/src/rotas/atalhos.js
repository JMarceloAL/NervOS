// Meus apps: atalhos para os apps web (containers com porta e projetos) com online/offline,
// favoritos de cada usuario e links extras (ex.: roteador, impressora) cadastrados no painel
const router = require('express').Router();
const net = require('net'), crypto = require('crypto');
const config = require('../config');
const { criarStore } = require('../store');
const { docker } = require('../docker');
const apps = require('../apps');
const auth = require('../auth');
const icones = require('../icones');
const { rota, erro } = require('../util');

const { exigir, podeApp } = auth;
const links = criarStore(config.ARQ_ATALHOS, []);   // [{ id, nome, url, desc }]
const lerLinks = () => { try { return links.ler(); } catch (e) { console.error('[NervOS]', e.message); return []; } };
const WEB_SEGURO = [443, 8443, 9443];
const portaValida = p => Number.isInteger(p) && p > 0 && p < 65536;

// a porta responde no proprio servidor? (online de verdade, nao so "container ligado"); cache de 10 s
const testes = new Map();   // porta -> { t, p }
const responde = porta => {
  const c = testes.get(porta);
  if (c && Date.now() - c.t < 10000) return c.p;
  const p = new Promise(ok => {
    const s = net.connect({ host: '127.0.0.1', port: porta });
    const fim = v => { s.destroy(); ok(v); };
    s.setTimeout(800, () => fim(false));
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
  });
  testes.set(porta, { t: Date.now(), p });
  if (testes.size > 500) testes.clear();
  return p;
};

router.get('/atalhos', exigir('atalhos.ver'), rota(async (req, res) => {
  const lista = [];
  let dockerOk = true, conts = [];
  try { conts = await docker.listContainers({ all: true }); } catch { dockerOk = false; }
  for (const c of conts) {
    const nome = c.Names[0].slice(1);
    if (!podeApp(req.user, 'container', nome) || (c.Labels && c.Labels['painel.auxiliar'])) continue;
    const web = (c.Labels && c.Labels['painel.web']) || '';
    const portas = [...new Set(c.Ports.filter(p => p.PublicPort && p.Type === 'tcp').map(p => p.PublicPort))].sort((a, b) => a - b);
    // mesma regra do botao Abrir: a porta web do catalogo (ex.: 8443:https) ou as primeiras portas TCP
    const ls = (web ? web.split(',').map(w => { const [p, e] = w.split(':'); return { porta: Number(p), esquema: e === 'https' ? 'https' : 'http' }; })
      : portas.slice(0, 4).map(p => ({ porta: p, esquema: WEB_SEGURO.includes(p) ? 'https' : 'http' }))).filter(l => portaValida(l.porta));
    if (!ls.length) continue;   // sem porta: nao e um app para abrir no navegador
    lista.push({ chave: 'c:' + nome, nome, titulo: icones.titulo('container', nome), tipo: 'container', ligado: c.State === 'running', links: ls, icone: icones.de('container', nome, c.Image, c.Labels && c.Labels['painel.app']) });
  }
  for (const p of require('./projetos').listar()) {
    if (p.tipo !== 'local' || !portaValida(Number(p.porta)) || !podeApp(req.user, 'projeto', p.nome)) continue;   // projetos em Docker ja aparecem como container
    lista.push({ chave: 'p:' + p.nome, nome: p.nome, titulo: icones.titulo('projeto', p.nome), tipo: 'projeto', ligado: apps.rodando(p.nome), icone: icones.de('projeto', p.nome), links: [{ porta: Number(p.porta), esquema: 'http' }] });
  }
  await Promise.all(lista.map(async a => { a.online = a.ligado && (await Promise.all(a.links.map(l => responde(l.porta)))).some(Boolean); }));
  const u = auth.store.ler().usuarios.find(x => x.usuario === req.user.usuario) || {};
  res.json({ apps: lista.sort((a, b) => (a.titulo || a.nome).localeCompare(b.titulo || b.nome)), links: lerLinks(), favoritos: u.favoritos || [], docker: dockerOk });
}));

// icone enviado na edicao de um app. O id muda junto com a imagem, entao o navegador pode guardar
router.get('/icones/:id', exigir('atalhos.ver', 'containers.ver', 'projetos.ver'), rota((req, res) => {
  const i = /^[0-9a-f]{32}$/.test(req.params.id) && icones.imagem(req.params.id);
  if (!i || !i.apps.some(a => podeApp(req.user, a.tipo, a.nome))) throw erro(404, 'Ícone não encontrado');
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=604800, immutable' }).send(i.png);
}));

// favoritos: ficam na conta (valem em qualquer aparelho)
router.put('/atalhos/favoritos', exigir('atalhos.ver'), rota((req, res) => {
  const lista = [...new Set((Array.isArray(req.body.favoritos) ? req.body.favoritos : []).map(String).filter(k => /^[cpl]:[a-zA-Z0-9_.-]{1,64}$/.test(k)))].slice(0, 200);
  auth.store.atualizar(d => { const u = d.usuarios.find(x => x.usuario === req.user.usuario); if (u) u.favoritos = lista; });
  res.json({ favoritos: lista });
}));

// ---- links extras ----
// so http(s); {host} vira o endereco usado para abrir o painel (ex.: http://{host}:9000)
const URL_OK = /^https?:\/\/[^\s"'<>`]{1,490}$/i;
router.post('/atalhos/links', exigir('atalhos.gerenciar'), rota((req, res) => {
  const nome = String(req.body.nome || '').trim().slice(0, 40), url = String(req.body.url || '').trim(), desc = String(req.body.desc || '').trim().slice(0, 120);
  if (!nome) throw erro(400, 'Dê um nome para o link');
  if (!URL_OK.test(url)) throw erro(400, 'Endereço inválido: use http:// ou https:// (ex.: http://{host}:9000 ou https://192.168.0.1)');
  const l = { id: crypto.randomBytes(5).toString('hex'), nome, url, desc };
  links.atualizar(x => { if (x.length >= 100) throw erro(400, 'Limite de 100 links'); x.push(l); });
  req.atividade('sistema', `adicionou o link "${nome}" em Meus apps`);
  res.json(l);
}));
router.delete('/atalhos/links/:id', exigir('atalhos.gerenciar'), rota((req, res) => {
  const l = links.atualizar(x => { const i = x.findIndex(y => y.id === req.params.id); if (i < 0) throw erro(404, 'Link não encontrado'); return x.splice(i, 1)[0]; });
  req.atividade('sistema', `removeu o link "${l.nome}" de Meus apps`);
  res.json({ ok: true });
}));

module.exports = router;
