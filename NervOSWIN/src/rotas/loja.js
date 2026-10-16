// Loja de apps: catalogo (com bibliotecas importadas) e instalacao no Docker Desktop
const router = require('express').Router();
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const loja = require('../loja');
const discos = require('../discos');
const { docker, puxarImagem, traduzirErro, dockerPath } = require('../docker');
const { exigir } = require('../auth');
const estados = require('../estados');
const atividades = require('../atividades');
const { rota, erro, seguro, ehRaiz, dentroDe, protegido, contemProtegida, semProtegida, naLixeira } = require('../util');

const POR_PAGINA = 48, MAX_POR_PAGINA = 120;   // a tela pede o tamanho da pagina (colunas x 3 linhas)
const NOME_CONTAINER = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;

// containers existentes (para marcar "instalado" e checar conflitos); Docker fechado = lista vazia
const containers = async () => { try { return await docker.listContainers({ all: true }); } catch { return []; } };

const resumo = a => ({
  chave: a.chave, nome: a.nome, biblioteca: a.biblioteca, logo: a.logo, categorias: a.categorias.slice(0, 4),
  desc: a.desc.length > 180 ? a.desc.slice(0, 177) + '...' : a.desc
});

// ---- catalogo ----
router.get('/catalogo', exigir('loja.instalar'), rota(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase(), cat = String(req.query.cat || ''), bib = String(req.query.bib || '');
  const por = Math.min(MAX_POR_PAGINA, Math.max(1, Math.floor(Number(req.query.por)) || POR_PAGINA));
  const libs = loja.bibliotecas();
  let lista = loja.todos();
  if (bib) lista = lista.filter(a => a.biblioteca === bib);
  // categorias (com contagem) da biblioteca escolhida, antes de filtrar por categoria/busca
  const contagem = {};
  lista.forEach(a => a.categorias.forEach(c => { contagem[c] = (contagem[c] || 0) + 1; }));
  if (cat) lista = lista.filter(a => a.categorias.includes(cat));
  if (q) lista = lista.filter(a => a.nome.toLowerCase().includes(q) || a.imagem.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q))
    .sort((x, y) => Number(!x.nome.toLowerCase().includes(q)) - Number(!y.nome.toLowerCase().includes(q)));   // nome bate primeiro
  const instalados = new Set((await containers()).map(c => c.Labels && c.Labels['painel.app']).filter(Boolean));
  const paginas = Math.max(1, Math.ceil(lista.length / por));
  const pag = Math.min(paginas, Math.max(1, Math.floor(Number(req.query.pag)) || 1));   // pagina alem do fim vira a ultima
  res.json({
    total: lista.length, pagina: pag, paginas, porPagina: por,
    itens: lista.slice((pag - 1) * por, pag * por).map(a => ({ ...resumo(a), instalado: instalados.has(a.chave) })),
    categorias: Object.entries(contagem).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([nome, n]) => ({ nome, n })),
    bibliotecas: libs.map(b => ({ id: b.id, nome: b.nome, total: b.total }))
  });
}));

// seletor de pasta dos volumes na instalacao: so pastas, dentro das liberadas para o perfil
// (quem instala apps pode nao ter a permissao de ver arquivos, por isso uma rota propria)
const OCULTAS = new Set(['$recycle.bin', 'system volume information']);
router.get('/loja/pastas', exigir('loja.instalar'), rota((req, res) => {
  const raizes = req.user.pastas;
  if (!req.query.p) return res.json({ caminho: '', pai: null, raiz: '', podeUsar: false, itens: raizes.map(r => ({ nome: r, caminho: r, pasta: true, disco: discos.ehDisco(r) })) });
  const d = seguro(req.query.p, req.user);
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) throw erro(404, 'Pasta não encontrada');
  const itens = [], esconder = contemProtegida(d, req.user);
  for (const n of fs.readdirSync(d)) {
    try {
      const f = path.join(d, n);
      if (OCULTAS.has(n.toLowerCase()) || (esconder && protegido(f, req.user)) || naLixeira(f) || !fs.statSync(f).isDirectory()) continue;
      itens.push({ nome: n, caminho: f, pasta: true });
    } catch { }
  }
  const raiz = raizes.filter(b => dentroDe(d, b)).sort((a, b) => b.length - a.length)[0] || '';
  // podeUsar: a instalacao recusa montar uma pasta que contenha a do NervOS
  res.json({ caminho: d, pai: ehRaiz(d, raizes) ? '' : path.dirname(d), raiz, podeUsar: !contemProtegida(d, req.user), itens: itens.sort((a, b) => a.nome.localeCompare(b.nome)) });
}));

router.get('/catalogo/app', exigir('loja.instalar'), rota((req, res) => {
  const a = loja.buscarApp(String(req.query.chave || ''));
  if (!a) throw erro(404, 'App não encontrado (a biblioteca foi removida?)');
  res.json(a);
}));

// ---- instalacao em segundo plano: a tela acompanha por /instalacoes ----
const jobs = new Map();   // id -> { id, chave, app, container, fase, progresso, erro, usuario, inicio, fim }
setInterval(() => { for (const [id, j] of jobs) if (j.fim && Date.now() - j.fim > 10 * 60 * 1000) jobs.delete(id); }, 60 * 1000).unref();

// monta a configuracao do container a partir do app + o que o usuario ajustou na tela
const montar = (a, body, user) => {
  const nome = String(body.nome || a.id).trim();
  if (!NOME_CONTAINER.test(nome)) throw erro(400, 'Nome do container: letras, números, ponto, hífen ou _ (começando com letra ou número)');
  if (a.privilegiado && !body.confirmarPrivilegiado) throw erro(400, 'Este app pede modo privilegiado: confirme para instalar');

  const hostRede = a.rede === 'host';
  const exp = {}, bind = {}, usadas = new Set();
  a.portas.forEach((p, i) => {
    const qtd = p.qtd || 1;   // faixa: o usuario informa so a primeira porta no PC
    const v = body.portas && body.portas[i] !== undefined ? body.portas[i] : p.host;
    const nome = qtd > 1 ? `${p.container}-${p.container + qtd - 1}/${p.proto}` : `${p.container}/${p.proto}`;
    for (let k = 0; k < qtd; k++) exp[`${p.container + k}/${p.proto}`] = {};
    if (v === '' || v === null || hostRede) return;   // vazio = nao publica essa porta no PC
    const h = Number(v);
    if (!Number.isInteger(h) || h < 1 || h + qtd - 1 > 65535) throw erro(400, `Porta inválida para ${nome}: ${v}`);
    for (let k = 0; k < qtd; k++) {
      const u = `${h + k}/${p.proto}`;
      if (usadas.has(u)) throw erro(400, `A porta ${u} foi usada duas vezes`);
      usadas.add(u);
      bind[`${p.container + k}/${p.proto}`] = [{ HostPort: String(h + k) }];
    }
  });

  const env = [];
  a.env.forEach(e => {
    const v = e.fixo ? e.valor : String(body.env && body.env[e.nome] !== undefined ? body.env[e.nome] : e.valor);
    if (v !== '') env.push(`${e.nome}=${v}`);
  });

  const binds = a.volumes.map((v, i) => {
    const pasta = String((body.volumes || [])[i] || '').trim();
    const ro = v.somenteLeitura ? ':ro' : '';
    if (!pasta) return `${nome}_${i}:${v.container}${ro}`;   // volume do Docker (dados ficam mesmo removendo o container)
    const p = semProtegida(seguro(pasta, user), user);   // montar D:\Server levaria a pasta do NervOS junto
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw erro(400, `Pasta não encontrada: ${p}`);
    return `${dockerPath(p)}:${v.container}${ro}`;
  });

  // botao "Abrir": o template indica a porta do app (ex.: 8443:https); troca pela porta escolhida no PC
  const web = (a.web || '').split(',').filter(Boolean).map(w => {
    const [porta, esq] = w.split(':'), b = bind[`${porta}/tcp`];
    return b ? `${b[0].HostPort}${esq ? ':' + esq : ''}` : hostRede ? w : null;
  }).filter(Boolean).join(',');

  return {
    nome, usadas,
    opcoes: {
      name: nome, Image: a.imagem, Env: env, ExposedPorts: exp, Hostname: a.hostname || undefined,
      Cmd: a.comando && a.comando.length ? a.comando : undefined,
      Tty: a.interativo, OpenStdin: a.interativo,
      Labels: { ...Object.fromEntries(a.rotulos.map(l => [l.nome, l.valor])), 'painel.app': a.chave, 'painel.biblioteca': a.biblioteca, ...(web ? { 'painel.web': web } : {}) },
      HostConfig: {
        RestartPolicy: { Name: 'unless-stopped' }, PortBindings: bind, Binds: binds,
        Privileged: a.privilegiado, ...(hostRede ? { NetworkMode: 'host' } : {})
      }
    }
  };
};

router.post('/instalar', exigir('loja.instalar'), rota(async (req, res) => {
  const a = loja.buscarApp(String(req.body.chave || ''));
  if (!a) throw erro(404, 'App não existe');
  const { nome, usadas, opcoes } = montar(a, req.body, req.user);
  if ([...jobs.values()].some(j => !j.fim && j.container === nome)) throw erro(409, `"${nome}" já está sendo instalado`);

  // conflitos com containers que ja existem
  let lista;
  try { lista = await docker.listContainers({ all: true }); } catch (e) { throw traduzirErro(e); }
  if ([...jobs.values()].some(j => !j.fim && j.container === nome)) throw erro(409, `"${nome}" já está sendo instalado`);   // outra pessoa pediu enquanto listava
  if (lista.some(c => c.Names.includes('/' + nome))) throw erro(409, `Já existe um container "${nome}". Escolha outro nome ou remova o antigo na aba Containers.`);
  for (const c of lista.filter(c => c.State === 'running')) {
    const p = c.Ports.find(p => p.PublicPort && usadas.has(`${p.PublicPort}/${p.Type}`));
    if (p) throw erro(409, `A porta ${p.PublicPort}/${p.Type} já é usada por "${c.Names[0].slice(1)}". Troque a porta no PC.`);
  }

  const job = { id: crypto.randomBytes(6).toString('hex'), chave: a.chave, app: a.nome, container: nome, fase: 'baixando', progresso: 0, erro: null, usuario: req.user.usuario, inicio: Date.now(), fim: null };
  jobs.set(job.id, job);
  (async () => {
    try {
      await puxarImagem(a.imagem, p => { job.progresso = p; });
      job.fase = 'criando'; job.progresso = 100;
      const c = await docker.createContainer(opcoes);
      job.fase = 'iniciando';
      try { await c.start(); }
      catch (e) { await c.remove({ force: true }).catch(() => { }); throw new Error('Não foi possível iniciar (porta em uso?): ' + (e.json && e.json.message || e.message)); }
      job.fase = 'concluido';
      estados.definir(nome, 'ligado');
      atividades.registrar(job.usuario, 'loja', `instalou ${a.nome} como "${nome}"`);
    } catch (e) {
      job.fase = 'erro';
      atividades.registrar(job.usuario, 'loja', `falhou ao instalar ${a.nome}`, false);
      job.erro = traduzirErro(e).message.replace(/^\(HTTP code \d+\)[^-]*- /, '');
      console.log(`[loja] falha ao instalar ${a.chave}: ${job.erro}`);
    } finally { job.fim = Date.now(); }
  })();
  res.json(job);
}));

router.get('/instalacoes', exigir('loja.instalar'), (req, res) => res.json([...jobs.values()].sort((a, b) => b.inicio - a.inicio)));

// ---- bibliotecas ----
router.get('/lojas', exigir('loja.instalar'), (req, res) => res.json({ bibliotecas: loja.bibliotecas(), sugestoes: loja.SUGESTOES }));
router.post('/lojas', exigir('loja.gerenciar'), rota(async (req, res) => { const b = await loja.adicionar(req.body.nome, String(req.body.url || '').trim()); req.atividade('loja', `importou a biblioteca ${b.nome}`); res.json(b); }));
router.post('/lojas/:id/atualizar', exigir('loja.gerenciar'), rota(async (req, res) => { const c = await loja.atualizarUma(req.params.id); res.json({ ok: true, total: c.apps.length }); }));
router.delete('/lojas/:id', exigir('loja.gerenciar'), rota((req, res) => { loja.remover(req.params.id); req.atividade('loja', `removeu a biblioteca ${req.params.id}`); res.json({ ok: true }); }));

module.exports = router;
