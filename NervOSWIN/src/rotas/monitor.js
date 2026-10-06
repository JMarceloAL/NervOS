// Status do sistema: coleta em segundo plano; a rota so le o cache, entao nunca trava
const router = require('express').Router();
const os = require('os'), si = require('systeminformation');
const { exigir, podeApp } = require('../auth');
const historico = require('../historico');
const discos = require('../discos');

const cache = { cpu: 0, temp: null, gpus: [] };
let cpuAnt = os.cpus();
setInterval(() => {
  const at = os.cpus(); let idle = 0, total = 0;
  at.forEach((c, i) => { const p = (cpuAnt[i] || c).times, t = c.times; total += (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq) + (t.idle - p.idle); idle += t.idle - p.idle; });
  cpuAnt = at; cache.cpu = total ? 100 - 100 * idle / total : 0;
}, 2000).unref();

const lento = (fn, ms) => { let ocupado = false; const rodar = async () => { if (ocupado) return; ocupado = true; try { await fn(); } catch { } ocupado = false; }; rodar(); setInterval(rodar, ms).unref(); };
lento(async () => { cache.gpus = (await si.graphics()).controllers.map(g => ({ nome: g.model, uso: g.utilizationGpu ?? null, vramUsada: g.memoryUsed ?? null, vram: g.memoryTotal ?? null, temp: g.temperatureGpu ?? null })); }, 30000);
lento(async () => { cache.temp = (await si.cpuTemperature()).main; }, 60000);

router.get('/stats', exigir('monitor.ver'), (req, res) => res.json({
  cpu: { uso: cache.cpu, temp: cache.temp },
  ram: { usado: os.totalmem() - os.freemem(), total: os.totalmem() },
  gpus: cache.gpus, discos: discos.usoTodos(), uptime: os.uptime()
}));

// historico para os graficos (24h ou 7d); perfis com apps escolhidos so veem o consumo desses
router.get('/historico', exigir('monitor.ver'), (req, res) =>
  res.json(historico.consultar(req.query.periodo, (tipo, nome) => podeApp(req.user, tipo, nome))));

module.exports = router;
