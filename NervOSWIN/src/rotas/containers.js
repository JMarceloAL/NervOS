// Containers do Docker Desktop
const router = require('express').Router();
const { PassThrough } = require('stream');
const { StringDecoder } = require('string_decoder');
const { docker, traduzirErro, status, abrir, pastaWindows } = require('../docker');
const edicao = require('../edicao');
const { exigir, podeApp } = require('../auth');
const estados = require('../estados');
const atualizacoes = require('../atualizacoes');
const atividades = require('../atividades');
const eventos = require('../eventos');
const memoria = require('../memoria');
const icones = require('../icones');
const { rota, erro } = require('../util');

const dk = fn => rota(async (req, res) => { try { await fn(req, res); } catch (e) { throw traduzirErro(e); } });
const ID = /^[a-zA-Z0-9_.-]+$/;
const VERBOS = { start: 'iniciou', stop: 'parou', restart: 'reiniciou', reset: 'reiniciou', remove: 'removeu' };

// situacao do Docker Desktop (instalado / rodando / abrindo): qualquer usuario logado pode ver
router.get('/docker/status', rota(async (req, res) => res.json(await status(req.query.atualizar === '1'))));
router.post('/docker/abrir', exigir('containers.controlar'), rota(async (req, res) => {
  console.log(`[NervOS] ${req.user.usuario} pediu para abrir o Docker Desktop`);
  req.atividade('containers', 'abriu o Docker Desktop');
  res.json(await abrir());
}));

router.get('/containers', exigir('containers.ver'), dk(async (req, res) => {
  const l = await docker.listContainers({ all: true });
  res.json(l.map(c => ({
    id: c.Id.slice(0, 12), nome: c.Names[0].slice(1), imagem: c.Image, estado: c.State, status: c.Status,
    portas: [...new Set(c.Ports.filter(p => p.PublicPort && p.Type === 'tcp').map(p => p.PublicPort))].sort((x, y) => x - y).slice(0, 6),
    web: c.Labels['painel.web'] || '', projeto: c.Labels['painel.projeto'] === '1',
    grupo: c.Labels['com.docker.compose.project'] || '', servico: c.Labels['com.docker.compose.service'] || '',   // docker-compose: varios containers, um app
    titulo: icones.titulo('container', c.Names[0].slice(1)), tituloGrupo: icones.titulo('grupo', c.Labels['com.docker.compose.project'] || ''),   // nomes exibidos nos cards
    icone: icones.de('container', c.Names[0].slice(1), c.Image, c.Labels['painel.app']), iconeProprio: !!icones.escolhido('container', c.Names[0].slice(1)),
    atualizacao: atualizacoes.disponivel(c.Image), atualizavel: atualizacoes.atualizavel(c.Image)
  })).filter(c => podeApp(req.user, 'container', c.nome)));   // perfis com apps escolhidos so veem esses
}));

// nome do container a partir do id, conferindo se o perfil pode mexer nele
const conferir = async (req, id) => {
  if (!ID.test(id)) throw erro(400, 'Container inválido');
  const c = docker.getContainer(id);
  const nome = (await c.inspect()).Name.replace(/^\//, '');
  if (!podeApp(req.user, 'container', nome)) throw erro(403, 'Seu perfil não tem acesso a este container');
  return { c, nome };
};

// ---- atualizar (antes da rota generica /:acao) ----
router.post('/containers-atualizacoes/verificar', exigir('containers.ver'), dk(async (req, res) => {
  await atualizacoes.verificarTodas();
  res.json({ ok: true });
}));
router.post('/containers/:id/atualizar', exigir('containers.atualizar'), dk(async (req, res) => {
  const { nome } = await conferir(req, req.params.id);
  const usuario = req.user.usuario;
  res.json(atualizacoes.atualizar(nome, j => {
    if (j.fase === 'concluido') { atividades.registrar(usuario, 'containers', `atualizou o container ${nome}`); memoria.lembrarLogo(); }
    else if (j.fase === 'erro') atividades.registrar(usuario, 'containers', `falhou ao atualizar o container ${nome}: ${j.erro}`, false);
  }));
}));
router.get('/atualizacoes/:job', exigir('containers.ver'), (req, res) => {
  const j = atualizacoes.job(req.params.job);
  j ? res.json(j) : res.status(404).json({ erro: 'Atualização não encontrada' });
});

// ---- editar: portas, variaveis e pastas (recria o container com a configuracao nova) ----
router.get('/containers/:id/config', exigir('containers.editar'), dk(async (req, res) => {
  const { nome } = await conferir(req, req.params.id);
  const c = await edicao.ler(nome);
  res.json({ ...c, titulo: icones.titulo('container', nome), icone: icones.escolhido('container', nome), iconeLoja: icones.daLoja(c.imagem, c.app) });
}));
// trocar o icone nao mexe no container (nao recria nem reinicia)
router.put('/containers/:id/icone', exigir('containers.editar'), dk(async (req, res) => {
  const { nome } = await conferir(req, req.params.id);
  icones.definir('container', nome, req.body);
  req.atividade('containers', `trocou o ícone do container ${nome}`);
  res.json({ ok: true });
}));
// nome exibido no card: tambem nao mexe no container (o nome dele no Docker continua o mesmo)
router.put('/containers/:id/nome', exigir('containers.editar'), dk(async (req, res) => {
  const { nome } = await conferir(req, req.params.id);
  const titulo = icones.definirTitulo('container', nome, (req.body || {}).titulo);
  req.atividade('containers', titulo ? `mudou o nome no card do container ${nome} para "${titulo}"` : `voltou o card do container ${nome} ao nome original`);
  res.json({ ok: true, titulo });
}));
// app do docker-compose: o card e do grupo inteiro
router.put('/containers-grupos/:grupo/nome', exigir('containers.editar'), dk(async (req, res) => {
  const grupo = req.params.grupo, membros = (await docker.listContainers({ all: true })).filter(c => projetoDe(c) === grupo);
  if (!membros.length) throw erro(404, 'App não encontrado');
  if (!membros.every(c => podeApp(req.user, 'container', nomeDe(c)))) throw erro(403, 'Seu perfil não tem acesso a todos os containers deste app');
  const titulo = icones.definirTitulo('grupo', grupo, (req.body || {}).titulo);
  req.atividade('containers', titulo ? `mudou o nome no card do app ${grupo} para "${titulo}"` : `voltou o card do app ${grupo} ao nome original`);
  res.json({ ok: true, titulo });
}));
router.put('/containers/:id/config', exigir('containers.editar'), dk(async (req, res) => {
  const { nome } = await conferir(req, req.params.id);
  const r = await edicao.aplicar(nome, req.body || {}, req.user);
  if (r.mudou) {
    if (r.projeto && r.primeiraPorta) require('./projetos').portaDocker(nome, r.primeiraPorta);   // projeto Node em container: o Abrir da aba Projetos usa essa porta
    req.atividade('containers', `editou o container ${nome} (${r.partes.join(', ')})`);
    memoria.lembrarLogo();
  }
  res.json(r);
}));

// ---- desinstalar: o app some do Docker Desktop (containers, imagens, volumes e redes) ----
// App do docker-compose = todos os containers do projeto. So apaga imagem, volume ou rede que nenhum outro
// container (nem parado) usa. Pastas do PC montadas no container ficam: podem ter outras coisas (ex.: D:\Filmes).
const REDES_PADRAO = new Set(['bridge', 'host', 'none']);
const nomeDe = c => c.Names[0].slice(1);
const projetoDe = c => (c.Labels && c.Labels['com.docker.compose.project']) || '';
const volumesDe = c => (c.Mounts || []).filter(m => m.Type === 'volume' && m.Name).map(m => m.Name);
const redesDe = c => Object.entries((c.NetworkSettings && c.NetworkSettings.Networks) || {}).filter(([n]) => !REDES_PADRAO.has(n)).map(([, r]) => r.NetworkID).filter(Boolean);
const desinstalando = new Set();   // apps sendo desinstalados agora

const planoDesinstalar = async (req, id) => {
  const { nome } = await conferir(req, id);
  const [lista, todasRedes] = await Promise.all([docker.listContainers({ all: true }), docker.listNetworks()]);
  const alvo = lista.find(c => nomeDe(c) === nome);
  if (!alvo) throw erro(404, 'Container não encontrado');
  const grupo = projetoDe(alvo);
  const doApp = grupo ? lista.filter(c => projetoDe(c) === grupo) : [alvo];
  const nomes = doApp.map(nomeDe);
  const semAcesso = nomes.find(n => !podeApp(req.user, 'container', n));
  if (semAcesso) throw erro(403, `Seu perfil não tem acesso ao container ${semAcesso}, que faz parte deste app`);
  const ids = new Set(doApp.map(c => c.Id)), resto = lista.filter(c => !ids.has(c.Id));
  const usadas = { img: new Set(resto.map(c => c.ImageID)), vol: new Set(resto.flatMap(volumesDe)), rede: new Set(resto.flatMap(redesDe)) };
  // compose: volumes e redes criados para o projeto contam mesmo sem container ligado a eles
  const doCompose = l => grupo ? l.filter(x => x.Labels && x.Labels['com.docker.compose.project'] === grupo) : [];
  const vols = grupo ? (await docker.listVolumes()).Volumes || [] : [];
  const imagens = new Map();   // id -> nome mostrado
  for (const c of doApp) if (!usadas.img.has(c.ImageID) && !imagens.has(c.ImageID)) imagens.set(c.ImageID, c.Image);
  const redes = [...new Set([...doApp.flatMap(redesDe), ...doCompose(todasRedes).map(r => r.Id)])].filter(r => !usadas.rede.has(r))
    .map(id => ({ id, nome: (todasRedes.find(r => r.Id === id) || {}).Name || id.slice(0, 12) })).filter(r => !REDES_PADRAO.has(r.nome));
  return {
    app: grupo || nome, grupo, ids: doApp.map(c => c.Id), containers: nomes,
    projetos: doApp.filter(c => c.Labels && c.Labels['painel.projeto'] === '1').map(nomeDe),
    imagens: [...imagens].map(([id, n]) => ({ id, nome: n })),
    volumes: [...new Set([...doApp.flatMap(volumesDe), ...doCompose(vols).map(v => v.Name)])].filter(v => !usadas.vol.has(v)),
    redes,
    pastas: [...new Set(doApp.flatMap(c => (c.Mounts || []).filter(m => m.Type === 'bind' && m.Source).map(m => pastaWindows(m.Source))))],
    mantidas: [...new Set(doApp.filter(c => usadas.img.has(c.ImageID)).map(c => c.Image))]   // imagens que outro container usa
  };
};
const resumoPlano = p => ({ app: p.app, titulo: icones.titulo(p.grupo ? 'grupo' : 'container', p.app), grupo: p.grupo, containers: p.containers, imagens: p.imagens.map(i => i.nome), volumes: p.volumes, redes: p.redes.map(r => r.nome), pastas: p.pastas, mantidas: p.mantidas });

// o que sera apagado (a tela mostra antes de confirmar)
router.get('/containers/:id/desinstalar', exigir('containers.desinstalar'), dk(async (req, res) => res.json(resumoPlano(await planoDesinstalar(req, req.params.id)))));

router.post('/containers/:id/desinstalar', exigir('containers.desinstalar'), dk(async (req, res) => {
  const p = await planoDesinstalar(req, req.params.id);
  const ocupado = p.containers.find(n => atualizacoes.emAndamento(n));
  if (ocupado) throw erro(409, `O container ${ocupado} está sendo atualizado. Aguarde terminar.`);
  if (desinstalando.has(p.app)) throw erro(409, `"${p.app}" já está sendo desinstalado`);
  desinstalando.add(p.app);
  const falhas = [], saiu = [], feito = { containers: 0, imagens: 0, volumes: [], redes: 0 };
  const msg = e => (e.json && e.json.message) || e.message;
  // 404 = ja nao existia (o objetivo era sumir com ele de qualquer jeito)
  const apagar = async (rotulo, fn) => { try { await fn(); return true; } catch (e) { if (e.statusCode === 404) return true; falhas.push(`${rotulo}: ${msg(e)}`); return false; } };
  try {
    // v: true apaga junto os volumes anonimos do container
    for (const [i, id] of p.ids.entries()) if (await apagar(`container ${p.containers[i]}`, () => docker.getContainer(id).remove({ force: true, v: true }))) { feito.containers++; saiu.push(p.containers[i]); estados.definir(p.containers[i], null); }
    // container que nao saiu ainda usa a imagem, os volumes e as redes: apagar agora estragaria ele
    if (feito.containers < p.ids.length) throw Object.assign(new Error(), { parar: true });
    for (const v of p.volumes) {
      // logo depois de remover o container o Docker Desktop as vezes ainda segura o volume por um instante
      const ok = await apagar(`volume ${v}`, async () => {
        try { await docker.getVolume(v).remove(); }
        catch (e) { if (e.statusCode !== 409) throw e; await new Promise(r => setTimeout(r, 1500)); await docker.getVolume(v).remove(); }
      });
      if (ok) feito.volumes.push(v);
    }
    for (const r of p.redes) if (await apagar(`rede ${r.nome}`, () => docker.getNetwork(r.id).remove())) feito.redes++;
    // force: a mesma imagem pode ter mais de um nome (tag); ja foi conferido que nenhum outro container usa
    for (const i of p.imagens) if (await apagar(`imagem ${i.nome}`, () => docker.getImage(i.id).remove({ force: true }))) feito.imagens++;
  } catch (e) { if (!e.parar) throw e; falhas.push('imagens, volumes e redes não foram apagados porque algum container não saiu'); }
  finally { desinstalando.delete(p.app); }

  // o que o NervOS guardava do app (so do que saiu de verdade)
  icones.esquecer('container', saiu);
  if (p.grupo && saiu.length === p.containers.length) icones.esquecer('grupo', p.grupo);
  memoria.esquecer(saiu);   // desinstalado de proposito: nao aparece na Loja para reinstalar
  const tarefas = require('../tarefas').esquecerApp(saiu, feito.volumes);
  for (const n of p.projetos.filter(n => saiu.includes(n))) require('./projetos').esquecerDocker(n);
  const partes = [`${feito.containers} container${feito.containers === 1 ? '' : 's'}`, `${feito.imagens} imagens`, `${feito.volumes.length} volumes`, `${feito.redes} redes`, tarefas.length && `${tarefas.length} tarefas`].filter(Boolean);
  console.log(`[NervOS] ${req.user.usuario} desinstalou ${p.app}: ${partes.join(', ')}${falhas.length ? ' | falhas: ' + falhas.join('; ') : ''}`);
  req.atividade('containers', `desinstalou o app ${p.app} (${partes.join(', ')})${falhas.length ? ` com ${falhas.length} falha(s)` : ''}`);
  res.json({ ok: !falhas.length, app: p.app, ...feito, tarefas, pastas: p.pastas, mantidas: p.mantidas, falhas });
}));

const ACOES = {
  start: { perm: 'containers.controlar', fn: c => c.start(), estado: 'ligado' },
  stop: { perm: 'containers.controlar', fn: c => c.stop(), estado: 'desligado' },
  restart: { perm: 'containers.controlar', fn: c => c.restart(), estado: 'ligado' },
  reset: { perm: 'containers.controlar', fn: c => c.restart(), estado: 'ligado' },
  remove: { perm: 'containers.remover', fn: c => c.remove({ force: true }), estado: null }
};
// executa uma acao num container pelo nome (usado tambem pelas tarefas agendadas)
const acaoContainer = async (nome, acao) => {
  const a = ACOES[acao];
  if (!a) throw erro(400, 'Ação inválida');
  // durante a atualizacao o container e parado, renomeado e recriado: mexer nele no meio quebraria a troca
  if (atualizacoes.emAndamento(nome)) throw erro(409, `O container ${nome} está sendo atualizado. Aguarde terminar.`);
  try { await a.fn(docker.getContainer(nome)); }
  catch (e) { if (e.statusCode !== 304) throw traduzirErro(e); }   // 304 = ja estava no estado pedido
  estados.definir(nome, a.estado);   // lembrado para quando o servidor religar
  if (acao === 'remove') { memoria.esquecer(nome); icones.esquecer('container', nome); }   // removido de proposito: nao aparece na Loja para reinstalar
};
router.post('/containers/:id/:acao', dk(async (req, res) => {
  const a = ACOES[req.params.acao];
  if (!a) throw erro(400, 'Ação inválida');
  if (!req.user.permissoes.has(a.perm)) throw erro(403, 'Seu perfil não tem permissão para isso');
  const { nome } = await conferir(req, req.params.id);
  await acaoContainer(nome, req.params.acao);
  req.atividade('containers', `${VERBOS[req.params.acao]} o container ${nome}`);
  res.json({ ok: true });
}));

const semControle = t => t.replace(/[\u0000-\u0008\u000e-\u001f]/g, '');
router.get('/containers/:id/logs', exigir('containers.ver'), dk(async (req, res) => {
  const { c } = await conferir(req, req.params.id);
  const b = await c.logs({ stdout: true, stderr: true, tail: 300 });
  res.type('text').send(semControle(b.toString('utf8')));
}));

// logs ao vivo (SSE): as ultimas 300 linhas e depois cada linha nova, ate fechar a janela
router.get('/containers/:id/logs/ao-vivo', exigir('containers.ver'), dk(async (req, res) => {
  const { c, nome } = await conferir(req, req.params.id);
  const tty = !!(await c.inspect()).Config.Tty;
  const fluxo = await c.logs({ stdout: true, stderr: true, tail: 300, follow: true });
  const canal = eventos.abrir(req, res, u => u.permissoes.has('containers.ver') && podeApp(u, 'container', nome));
  // sem TTY o Docker mistura stdout e stderr num formato com cabecalhos: separa antes de mandar
  const saida = new PassThrough(), dec = new StringDecoder('utf8');
  if (tty) fluxo.pipe(saida); else docker.modem.demuxStream(fluxo, saida, saida);
  saida.on('data', d => canal.enviar('log', semControle(dec.write(d))));
  fluxo.on('end', () => { canal.enviar('fim', 'O container parou.'); canal.fechar(); });
  fluxo.on('error', () => canal.fechar());
  canal.aoFechar(() => { try { fluxo.destroy(); } catch { } });
}));

module.exports = Object.assign(router, { acaoContainer });
