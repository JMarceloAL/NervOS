// Reiniciar o NervOS e configurar a inicializacao
const router = require('express').Router();
const sistema = require('../sistema');
const estados = require('../estados');
const config = require('../config');
const { criarStore } = require('../store');
const { exigir } = require('../auth');
const { rota, erro } = require('../util');
const atividades = require('../atividades');

const projetos = criarStore(config.ARQ_PROJETOS, []);

router.get('/sistema', exigir('sistema.gerenciar'), rota((req, res) => {
  let locais = [];
  try { locais = projetos.ler().filter(p => p.tipo === 'local').map(p => ({ nome: p.nome, ligado: !!p.autostart })); } catch { }
  const cont = Object.entries(estados.ler()).map(([nome, estado]) => ({ nome, ligado: estado === 'ligado' }));
  res.json({ ...sistema.info(), apps: locais, containers: cont });
}));

router.post('/sistema/reiniciar', exigir('sistema.gerenciar'), (req, res) => {
  console.log(`[NervOS] reinício pedido por ${req.user.usuario}`);
  atividades.registrar(req.user.usuario, 'sistema', 'reiniciou o NervOS');
  res.json({ ok: true, modo: sistema.modo() });
  setTimeout(() => sistema.reiniciar(), 300);   // responde antes de sair
});

router.post('/sistema/inicializacao', exigir('sistema.gerenciar'), rota((req, res) => {
  const r = sistema.definirInicioComWindows(!!req.body.ligar);
  req.atividade('sistema', `${r ? 'ativou' : 'desativou'} iniciar o NervOS com o Windows`);
  res.json({ iniciaComWindows: r });
}));

// muda a porta do painel (salva em nervos.json) e reinicia ja nela; porta vazia = volta ao padrao
router.post('/sistema/porta', exigir('sistema.gerenciar'), rota(async (req, res) => {
  const vazia = req.body.porta === null || req.body.porta === '' || req.body.porta === undefined;
  const nova = vazia ? config.PORTA_RESERVA : config.portaValida(req.body.porta);
  if (!nova) throw erro(400, 'Porta inválida (use um número de 1 a 65535)');
  if (nova === config.PORT) throw erro(400, `O NervOS já está na porta ${nova}`);
  let usada;
  try { usada = projetos.ler().find(p => Number(p.porta) === nova); } catch { }
  if (usada) throw erro(409, `A porta ${nova} é do projeto "${usada.nome}". Escolha outra.`);
  if (!(await sistema.portaLivre(nova))) throw erro(409, `A porta ${nova} já está em uso por outro programa ou container`);
  const ajustes = criarStore(config.ARQ_AJUSTES, {});
  ajustes.atualizar(a => { if (vazia) delete a.porta; else a.porta = nova; });
  console.log(`[NervOS] porta alterada para ${nova} por ${req.user.usuario}; reiniciando`);
  atividades.registrar(req.user.usuario, 'sistema', `mudou a porta do NervOS para ${nova}`);
  res.json({ ok: true, porta: nova });
  setTimeout(() => sistema.reiniciar(), 300);
}));

module.exports = router;
