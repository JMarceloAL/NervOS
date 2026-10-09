// Processos do sistema
const router = require('express').Router();
const si = require('systeminformation');
const { execFileSync } = require('child_process');
const { exigir } = require('../auth');
const { rota, erro } = require('../util');

const CRITICOS = new Set(['systemd', 'init', 'kthreadd', 'kworker', 'rcu_sched', 'dbus-daemon', 'sshd']);
const cache = { t: 0, lista: [], p: null };
const listar = async () => {
  if (Date.now() - cache.t < 2500) return cache.lista;
  if (!cache.p) {   // varias requisicoes simultaneas dividem a mesma coleta (no Windows ela e lenta)
    cache.p = si.processes().then(r => {
      cache.lista = (r.list || []).map(p => ({
        pid: p.pid, nome: p.name || '(sem nome)', cpu: Number(p.cpu || 0), mem: Math.round((p.memRss || 0) / 1024),   // memRss vem em KB -> MB
        usuario: p.user || '', caminho: p.path || '',
        protegido: p.pid <= 4 || CRITICOS.has(String(p.name || '').toLowerCase())
      }));
      cache.t = Date.now();
      return cache.lista;
    }).finally(() => { cache.p = null; });
  }
  return cache.p;
};

router.get('/processos', exigir('processos.ver'), rota(async (req, res) => res.json({ self: process.pid, lista: await listar() })));

router.post('/processos/:pid/encerrar', exigir('processos.encerrar'), rota(async (req, res) => {
  const pid = Number(req.params.pid);
  if (!Number.isInteger(pid) || pid <= 0) throw erro(400, 'PID inválido');
  if (pid === process.pid) throw erro(403, 'O NervOS não pode encerrar a si mesmo');
  const alvo = (await listar()).find(p => p.pid === pid);
  if (!alvo) throw erro(404, 'Processo não encontrado (talvez já tenha encerrado)');
  if (alvo.protegido) throw erro(403, 'Processo crítico do sistema: encerrar derrubaria o servidor Linux');
  try {
    process.kill(pid, 'SIGKILL');
  } catch (e) {
    const msg = String((e.stderr && e.stderr.toString()) || e.message || '');
    throw erro(500, /acesso|access|EPERM/i.test(msg) ? 'Acesso negado: esse processo pertence a outro usuário ou está elevado' : msg.trim() || 'Não foi possível encerrar o processo');
  }
  cache.t = 0;   // forca nova coleta na proxima listagem
  req.atividade('processos', `encerrou o processo ${alvo.nome} (PID ${pid})`);
  res.json({ ok: true });
}));

module.exports = router;
