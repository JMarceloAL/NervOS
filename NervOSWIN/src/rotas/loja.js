// Loja de apps: catalogo (com bibliotecas importadas) e instalacao no Docker Desktop
const router = require('express').Router();
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const loja = require('../loja');
const discos = require('../discos');
const { docker, puxarImagem, traduzirErro, dockerPath, pastaWindows } = require('../docker');
const { exigir, podeApp, ADMIN } = require('../auth');
const estados = require('../estados');
const atividades = require('../atividades');
const memoria = require('../memoria');
const { atualizavel } = require('../atualizacoes');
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
router.get('/loja/pastas', exigir('loja.instalar'), rota(async (req, res) => {
  const raizes = req.user.pastas;
  if (!req.query.p) return res.json({ caminho: '', pai: null, raiz: '', podeUsar: false, itens: raizes.map(r => ({ nome: r, caminho: r, pasta: true, disco: discos.ehDisco(r) })) });
  const d = seguro(req.query.p, req.user);
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) throw erro(404, 'Pasta não encontrada');
  const itens = [], esconder = contemProtegida(d, req.user);
  await Promise.all((await fs.promises.readdir(d)).map(async n => {
    try {
      const f = path.join(d, n);
      if (OCULTAS.has(n.toLowerCase()) || (esconder && protegido(f, req.user)) || naLixeira(f) || !(await fs.promises.stat(f)).isDirectory()) return;
      itens.push({ nome: n, caminho: f, pasta: true });
    } catch { }
  }));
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
  // privilegiado ou na rede do host o container alcanca o servidor inteiro (inclusive a pasta do NervOS)
  if ((a.privilegiado || a.rede === 'host') && !ehAdmin(user)) throw erro(403, `Só o Administrador pode instalar este app: ele pede ${a.privilegiado ? 'modo privilegiado' : 'a rede do host'}, que dá acesso a todo o servidor`);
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
      memoria.lembrarLogo();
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

// ---- instalados antes: containers que o NervOS lembra (src/memoria.js) e que nao existem mais no Docker ----
// (ex.: depois de formatar o Windows ou reinstalar o Docker Desktop). Reinstalar recria igual: mesma imagem,
// portas, variaveis, pastas do PC, volumes (vazios se o Docker foi apagado) e redes.
const ehAdmin = user => !!user.perfil && user.perfil.id === ADMIN;
// origem e destino de um bind "origem:/destino[:opcoes]" (a origem pode ter ":" no Windows, ex.: D:\Midia)
const partesBind = b => { const m = /^(.*):(\/[^:]*)(?::[a-z,]+)?$/i.exec(b); return m ? { origem: m[1], destino: m[2] } : { origem: '', destino: b }; };
const ehPastaPC = o => /^[a-z]:[\\/]/i.test(o) || /^\/(run\/desktop\/mnt\/host|host_mnt)\/[a-z](\/|$)/i.test(o);
const paraWindows = o => /^[a-z]:[\\/]/i.test(o) ? path.resolve(o) : pastaWindows(o);

// o que o container usa do PC: pastas do Windows, volumes do Docker e acessos especiais (so o Administrador recria)
const analisar = e => {
  const h = e.opcoes.hostConfig || {}, pastas = [], volumes = [], especiais = [];
  const origens = [...(h.Binds || []).map(partesBind), ...(h.Mounts || []).filter(m => m.Type === 'bind' || m.Type === 'volume').map(m => ({ origem: m.Type === 'volume' ? m.Source || '' : m.Source, destino: m.Target, volume: m.Type === 'volume' }))];
  for (const { origem, destino, volume } of origens) {
    if (!origem) continue;
    if (!volume && ehPastaPC(origem)) pastas.push({ pasta: paraWindows(origem), destino });
    else if (!volume && origem.startsWith('/')) especiais.push(`pasta interna do Docker ${origem}`);   // ex.: /var/run/docker.sock
    else volumes.push(origem);
  }
  if (h.PidMode === 'host' || h.IpcMode === 'host' || h.UsernsMode === 'host') especiais.push('processos do host');
  if ((h.CapAdd || []).length) especiais.push(`permissões extras (${h.CapAdd.join(', ')})`);
  if ((h.Devices || []).length) especiais.push('dispositivos do host');
  if (/^container:/.test(h.NetworkMode || '')) especiais.push('rede de outro container');
  const portas = Object.entries(h.PortBindings || {}).flatMap(([p, l]) => (l || []).filter(b => b.HostPort).map(b => ({ pc: Number(b.HostPort), app: p })));
  return { pastas, volumes, especiais, portas, privilegiado: !!h.Privileged, redeHost: h.NetworkMode === 'host' };
};

router.get('/instalados-antes', exigir('loja.instalar'), rota(async (req, res) => {
  let lista;
  try { lista = await docker.listContainers({ all: true }); } catch (e) { return res.json({ docker: false, itens: [] }); }
  const existe = new Set(lista.map(c => c.Names[0].slice(1)));
  const mem = memoria.ler(), apps = loja.todos();
  const itens = memoria.faltando(lista).filter(e => podeApp(req.user, 'container', e.nome)).map(e => {
    const a = analisar(e), app = e.app && loja.buscarApp(e.app);
    return {
      origem: 'memoria', nome: e.nome, imagem: e.imagem, app: app ? app.nome : '', chave: app ? app.chave : '', logo: app ? app.logo : '',
      compose: e.compose, ligado: e.ligado, lembradoEm: e.lembradoEm, portas: a.portas, volumes: a.volumes, redeHost: a.redeHost,
      pastas: a.pastas.map(p => ({ ...p, existe: fs.existsSync(p.pasta) })), especiais: a.especiais, privilegiado: a.privilegiado,
      reinstalavel: atualizavel(e.imagem), soAdmin: a.especiais.length > 0 || a.privilegiado || a.redeHost
    };
  });
  // instalados pela Loja antes desta memoria existir: so o app e o nome (a configuracao escolhida nao foi guardada)
  for (const [nome, h] of atividades.instalacoes()) {
    if (existe.has(nome) || mem[nome] || !podeApp(req.user, 'container', nome)) continue;
    const app = apps.find(a => a.nome === h.app && a.biblioteca === loja.PROPRIA) || apps.find(a => a.nome === h.app);
    if (app) itens.push({ origem: 'historico', nome, app: app.nome, chave: app.chave, logo: app.logo, imagem: app.imagem, lembradoEm: h.em });
  }
  res.json({ docker: true, itens: itens.sort((a, b) => a.nome.localeCompare(b.nome)) });
}));

router.post('/instalados-antes/:nome/reinstalar', exigir('loja.instalar'), rota(async (req, res) => {
  const nome = req.params.nome, e = memoria.ler()[nome];
  if (!NOME_CONTAINER.test(nome) || !e || e.esquecido) throw erro(404, 'O NervOS não tem a configuração deste container');
  if (!podeApp(req.user, 'container', nome)) throw erro(403, 'Seu perfil não tem acesso a este container');
  if (!atualizavel(e.imagem)) throw erro(400, 'Este container usava uma imagem sem nome e versão: não dá para baixar de novo');
  const a = analisar(e);
  const especiais = [...a.especiais, ...(a.privilegiado ? ['modo privilegiado'] : []), ...(a.redeHost ? ['rede do host'] : [])];
  if (especiais.length && !ehAdmin(req.user)) throw erro(403, `Só o Administrador pode reinstalar este container: ele usa ${especiais.join(', ')}`);
  if (a.privilegiado && !req.body.confirmarPrivilegiado) throw erro(400, 'Este container usava modo privilegiado: confirme para reinstalar');
  for (const p of a.pastas) {
    const ok = semProtegida(seguro(p.pasta, req.user), req.user);   // mesmas regras da instalacao pela Loja
    if (!fs.existsSync(ok) || !fs.statSync(ok).isDirectory()) throw erro(400, `A pasta ${ok} (usada em ${p.destino}) não existe mais. Crie a pasta ou instale pela Loja escolhendo outra.`);
  }
  if ([...jobs.values()].some(j => !j.fim && j.container === nome)) throw erro(409, `"${nome}" já está sendo instalado`);
  let lista;
  try { lista = await docker.listContainers({ all: true }); } catch (x) { throw traduzirErro(x); }
  if (lista.some(c => c.Names.includes('/' + nome))) throw erro(409, `Já existe um container "${nome}"`);
  if (e.ligado) {
    const usadas = new Set(a.portas.map(p => `${p.pc}/${p.app.split('/')[1] || 'tcp'}`));
    for (const c of lista.filter(c => c.State === 'running')) {
      const p = c.Ports.find(p => p.PublicPort && usadas.has(`${p.PublicPort}/${p.Type}`));
      if (p) throw erro(409, `A porta ${p.PublicPort}/${p.Type} já é usada por "${c.Names[0].slice(1)}". Pare ele ou instale pela Loja com outra porta.`);
    }
  }

  const job = { id: crypto.randomBytes(6).toString('hex'), chave: e.app || '', app: e.app && (loja.buscarApp(e.app) || {}).nome || e.imagem, container: nome, fase: 'baixando', progresso: 0, erro: null, usuario: req.user.usuario, inicio: Date.now(), fim: null, reinstalar: true };
  jobs.set(job.id, job);
  (async () => {
    let c;
    try {
      // imagem feita no proprio PC nao baixa: se ainda existir, usa a que esta aqui
      try { await puxarImagem(e.imagem, p => { job.progresso = p; }); }
      catch (x) { if (!(await docker.getImage(e.imagem).inspect().catch(() => null))) throw x; }
      job.fase = 'criando'; job.progresso = 100;
      for (const r of e.redes || []) {
        const existeRede = await docker.getNetwork(r.nome).inspect().then(() => true, () => false);
        if (!existeRede) await docker.createNetwork({ Name: r.nome, Driver: 'bridge', CheckDuplicate: true });
      }
      const { config: cfg, hostConfig, networking } = e.opcoes;
      c = await docker.createContainer({ ...cfg, name: nome, HostConfig: hostConfig, NetworkingConfig: networking });
      const primeira = networking && Object.keys(networking.EndpointsConfig || {})[0];
      for (const r of (e.redes || []).filter(r => r.nome !== primeira)) await docker.getNetwork(r.nome).connect({ Container: c.id, EndpointConfig: { Aliases: r.aliases } }).catch(() => { });
      if (e.ligado) {
        job.fase = 'iniciando';
        try { await c.start(); }
        catch (x) { await c.remove({ force: true }).catch(() => { }); throw new Error('Não foi possível iniciar (porta em uso?): ' + (x.json && x.json.message || x.message)); }
      }
      job.fase = 'concluido';
      estados.definir(nome, e.ligado ? 'ligado' : 'desligado');
      memoria.lembrarLogo();
      atividades.registrar(job.usuario, 'loja', `reinstalou o container "${nome}" (${e.imagem}) com a configuração lembrada`);
    } catch (x) {
      job.fase = 'erro';
      job.erro = traduzirErro(x).message.replace(/^\(HTTP code \d+\)[^-]*- /, '');
      atividades.registrar(job.usuario, 'loja', `falhou ao reinstalar o container "${nome}": ${job.erro}`, false);
      console.log(`[loja] falha ao reinstalar ${nome}: ${job.erro}`);
    } finally { job.fim = Date.now(); }
  })();
  res.json(job);
}));

router.delete('/instalados-antes/:nome', exigir('loja.instalar'), rota((req, res) => {
  const nome = req.params.nome;
  if (!NOME_CONTAINER.test(nome)) throw erro(400, 'Nome inválido');
  if (!podeApp(req.user, 'container', nome)) throw erro(403, 'Seu perfil não tem acesso a este container');
  memoria.marcarEsquecido(nome);
  req.atividade('loja', `esqueceu o container "${nome}" (não aparece mais para reinstalar)`);
  res.json({ ok: true });
}));

// ---- bibliotecas ----
router.get('/lojas', exigir('loja.instalar'), (req, res) => res.json({ bibliotecas: loja.bibliotecas(), sugestoes: loja.SUGESTOES }));
router.post('/lojas', exigir('loja.gerenciar'), rota(async (req, res) => { const b = await loja.adicionar(req.body.nome, String(req.body.url || '').trim()); req.atividade('loja', `importou a biblioteca ${b.nome}`); res.json(b); }));
router.post('/lojas/:id/atualizar', exigir('loja.gerenciar'), rota(async (req, res) => { const c = await loja.atualizarUma(req.params.id); res.json({ ok: true, total: c.apps.length }); }));
router.delete('/lojas/:id', exigir('loja.gerenciar'), rota((req, res) => { loja.remover(req.params.id); req.atividade('loja', `removeu a biblioteca ${req.params.id}`); res.json({ ok: true }); }));

module.exports = router;
