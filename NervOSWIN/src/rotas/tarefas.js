// Tarefas agendadas e registro de atividades
const router = require('express').Router();
const tarefas = require('../tarefas');
const atividades = require('../atividades');
const { docker } = require('../docker');
const { exigir, podeApp } = require('../auth');
const { rota, erro } = require('../util');

// perfil com apps escolhidos so ve as tarefas desses apps
const visivel = (req, t) => t.alvo.tipo === 'nervos' ? req.user.permissoes.has('sistema.gerenciar') : podeApp(req.user, t.alvo.tipo, t.alvo.nome);

router.use('/tarefas', exigir('tarefas.gerenciar'));
router.get('/tarefas', (req, res) => res.json(tarefas.listar().filter(t => visivel(req, t))));

// o que pode ser alvo de uma tarefa (para a tela de cadastro)
router.get('/tarefas/alvos', rota(async (req, res) => {
  let containers = [];
  try { containers = (await docker.listContainers({ all: true })).map(c => c.Names[0].slice(1)); } catch { }   // Docker fechado
  res.json({
    containers: containers.filter(n => podeApp(req.user, 'container', n)).sort(),
    projetos: require('./projetos').listar().filter(p => p.tipo === 'local' && podeApp(req.user, 'projeto', p.nome)).map(p => p.nome).sort(),
    nervos: req.user.permissoes.has('sistema.gerenciar')
  });
}));

router.post('/tarefas', rota((req, res) => {
  const t = tarefas.criar(req.body, req.user);
  req.atividade('tarefas', `criou a tarefa "${t.nome}" (${tarefas.descrever(t)} às ${t.hora})`);
  res.json(t);
}));
router.put('/tarefas/:id', rota((req, res) => {
  const antes = tarefas.buscar(req.params.id);
  if (!visivel(req, antes)) throw erro(403, 'Seu perfil não tem acesso a essa tarefa');
  const t = tarefas.editar(req.params.id, { ...antes, ...req.body }, req.user);   // campos nao enviados ficam como estao agora
  const soAtivou = antes.ativa !== t.ativa && antes.hora === t.hora && antes.acao === t.acao && antes.alvo.nome === t.alvo.nome && antes.dias.join() === t.dias.join();
  req.atividade('tarefas', soAtivou ? `${t.ativa ? 'ativou' : 'desativou'} a tarefa "${t.nome}"` : `editou a tarefa "${t.nome}"`);
  res.json(t);
}));
router.delete('/tarefas/:id', rota((req, res) => {
  if (!visivel(req, tarefas.buscar(req.params.id))) throw erro(403, 'Seu perfil não tem acesso a essa tarefa');
  const t = tarefas.remover(req.params.id);
  req.atividade('tarefas', `excluiu a tarefa "${t.nome}"`);
  res.json({ ok: true });
}));
router.post('/tarefas/:id/executar', rota(async (req, res) => {
  const t = tarefas.buscar(req.params.id);
  if (!visivel(req, t)) throw erro(403, 'Seu perfil não tem acesso a essa tarefa');
  res.json(await tarefas.executar(t, req.user.usuario));
}));

// ---- registro de atividades ----
router.get('/atividades', exigir('atividades.ver'), (req, res) => res.json(atividades.consultar(req.query)));

module.exports = router;
