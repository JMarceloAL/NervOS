// Containers do Docker Desktop
const router = require('express').Router();
const { PassThrough } = require('stream');
const { StringDecoder } = require('string_decoder');
const { docker, traduzirErro, status, abrir } = require('../docker');
const { exigir, podeApp } = require('../auth');
const estados = require('../estados');
const atualizacoes = require('../atualizacoes');
const atividades = require('../atividades');
const eventos = require('../eventos');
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
    if (j.fase === 'concluido') atividades.registrar(usuario, 'containers', `atualizou o container ${nome}`);
    else if (j.fase === 'erro') atividades.registrar(usuario, 'containers', `falhou ao atualizar o container ${nome}: ${j.erro}`, false);
  }));
}));
router.get('/atualizacoes/:job', exigir('containers.ver'), (req, res) => {
  const j = atualizacoes.job(req.params.job);
  j ? res.json(j) : res.status(404).json({ erro: 'Atualização não encontrada' });
});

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
