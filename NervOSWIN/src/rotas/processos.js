// Processos do sistema
const router = require('express').Router();
const os = require('os'), si = require('systeminformation');
const { execFileSync } = require('child_process');
const { exigir } = require('../auth');
const { rota, erro } = require('../util');

const CRITICOS = new Set(['system', 'system idle process', 'registry', 'memory compression', 'secure system', 'smss.exe', 'csrss.exe', 'wininit.exe', 'services.exe', 'lsass.exe', 'lsaiso.exe', 'winlogon.exe', 'dwm.exe', 'svchost.exe']);
const cache = { t: 0, lista: [], p: null };
const listar = async () => {
  if (Date.now() - cache.t < 2500) return cache.lista;
  if (!cache.p) {   // varias requisicoes simultaneas dividem a mesma coleta (no Windows ela e lenta)
    cache.p = si.processes().then(r => {
      // o comando que o proprio systeminformation abre para listar (ps no Linux, via sh) apareceria no topo da CPU
      const filhos = new Set((r.list || []).filter(p => p.parentPid === process.pid).map(p => p.pid));
      cache.lista = (r.list || []).filter(p => !(/^ps$/i.test(p.name || '') && (p.parentPid === process.pid || filhos.has(p.parentPid)))).map(p => ({
        pid: p.pid, nome: p.name || '(sem nome)', cpu: Number(p.cpu || 0), mem: Math.round((p.memRss || 0) / 1024),   // memRss vem em KB -> MB
        usuario: p.user || '', caminho: p.path || '', pai: p.parentPid || 0,
        protegido: p.pid <= 4 || CRITICOS.has(String(p.name || '').toLowerCase())
      }));
      cache.t = Date.now();
      return cache.lista;
    }).finally(() => { cache.p = null; });
  }
  return cache.p;
};

// uso total da CPU desde a coleta anterior (os.cpus funciona igual no Windows e no Linux) e memoria do sistema,
// para os cartoes de resumo da aba
let cpuAnt = os.cpus(), cpuUso = null;
const usoCpu = () => {
  const at = os.cpus(); let idle = 0, total = 0;
  at.forEach((c, i) => { const p = (cpuAnt[i] || c).times, t = c.times; for (const k of Object.keys(t)) total += t[k] - p[k]; idle += t.idle - p.idle; });
  if (total > 0) { cpuUso = Math.max(0, Math.min(100, 100 - 100 * idle / total)); cpuAnt = at; }
  return cpuUso;
};
router.get('/processos', exigir('processos.ver'), rota(async (req, res) => res.json({
  self: process.pid, lista: await listar(),
  sistema: { cpu: usoCpu(), nucleos: os.cpus().length, memTotal: Math.round(os.totalmem() / 1048576), memLivre: Math.round(os.freemem() / 1048576) }
})));

router.post('/processos/:pid/encerrar', exigir('processos.encerrar'), rota(async (req, res) => {
  const pid = Number(req.params.pid);
  if (!Number.isInteger(pid) || pid <= 0) throw erro(400, 'PID inválido');
  if (pid === process.pid) throw erro(403, 'O NervOS não pode encerrar a si mesmo');
  const lista = await listar(), alvo = lista.find(p => p.pid === pid);
  if (!alvo) throw erro(404, 'Processo não encontrado (talvez já tenha encerrado)');
  if (alvo.protegido) throw erro(403, 'Processo crítico do sistema: encerrar derrubaria o Windows');
  // quem abriu o NervOS (ex.: a janela do iniciar.bat, que o reabre ao reiniciar) e, encerrando a arvore, quem esta acima dele
  const acima = [];
  for (let p = lista.find(x => x.pid === process.pid); p && p.pai && acima.length < 30; p = lista.find(x => x.pid === p.pai)) acima.push(p.pai);
  if (pid === process.ppid || (req.body.arvore && acima.includes(pid))) throw erro(403, 'Esse processo abriu o NervOS: encerrar derrubaria o painel');
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), ...(req.body.arvore ? ['/T'] : []), '/F'], { stdio: 'pipe', windowsHide: true });
    else process.kill(pid, 'SIGTERM');
  } catch (e) {
    const msg = String((e.stderr && e.stderr.toString()) || e.message || '');
    throw erro(500, /acesso|access|EPERM/i.test(msg) ? 'Acesso negado: esse processo pertence a outro usuário ou está elevado' : msg.trim() || 'Não foi possível encerrar o processo');
  }
  cache.t = 0;   // forca nova coleta na proxima listagem
  req.atividade('processos', `encerrou o processo ${alvo.nome} (PID ${pid})`);
  res.json({ ok: true });
}));

module.exports = router;
