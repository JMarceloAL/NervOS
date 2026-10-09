// Status do sistema: coleta em segundo plano; a rota so le o cache, entao nunca trava
const router = require('express').Router();
const os = require('os'), si = require('systeminformation');
const { exigir, podeApp } = require('../auth');
const historico = require('../historico');
const discos = require('../discos');
const eventos = require('../eventos');

const cache = { cpu: 0, temp: null, gpus: [], fisicos: [] };
let cpuAnt = os.cpus();
setInterval(() => {
  const at = os.cpus(); let idle = 0, total = 0;
  at.forEach((c, i) => { const p = (cpuAnt[i] || c).times, t = c.times; total += (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq) + (t.idle - p.idle); idle += t.idle - p.idle; });
  cpuAnt = at; cache.cpu = total ? 100 - 100 * idle / total : 0;
}, 2000).unref();

const lento = (fn, ms) => { let ocupado = false; const rodar = async () => { if (ocupado) return; ocupado = true; try { await fn(); } catch { } ocupado = false; }; rodar(); setInterval(rodar, ms).unref(); };
lento(async () => { cache.gpus = (await si.graphics()).controllers.map(g => ({ nome: g.model, uso: g.utilizationGpu ?? null, vramUsada: g.memoryUsed ?? null, vram: g.memoryTotal ?? null, temp: g.temperatureGpu ?? null })); }, 30000);
lento(async () => { const t = await si.cpuTemperature(); cache.temp = t.main || (t.cores && t.cores.length ? Math.max(...t.cores) : null) || null; }, 60000);
// discos fisicos: estado SMART (pelo Windows; com o smartmontools instalado vem tambem temperatura e horas ligado)
lento(async () => {
  cache.fisicos = (await si.diskLayout()).map(d => {
    const sm = d.smartData || {};
    const smart = /^ok$/i.test(d.smartStatus) ? 'ok' : /predicted failure|fail/i.test(d.smartStatus) ? 'falha' : 'desconhecido';
    return {
      nome: d.name || d.device || 'Disco', tipo: d.type || '', interface: d.interfaceType || '', tamanho: d.size || 0,
      smart, temp: d.temperature || (sm.temperature && sm.temperature.current) || null,
      horas: sm.power_on_time && sm.power_on_time.hours != null ? sm.power_on_time.hours : null
    };
  });
}, 5 * 60 * 1000);

const stats = () => ({
  cpu: { uso: cache.cpu, temp: cache.temp },
  ram: { usado: os.totalmem() - os.freemem(), total: os.totalmem() },
  gpus: cache.gpus, discos: discos.usoTodos(), fisicos: cache.fisicos, uptime: os.uptime()
});
router.get('/stats', exigir('monitor.ver'), (req, res) => res.json(stats()));
// ao vivo: so calcula e envia se alguem com a permissao esta com o painel aberto
setInterval(() => { if (eventos.temOuvinte('stats')) eventos.emitir('stats', stats()); }, 3000).unref();

// historico para os graficos (24h ou 7d); perfis com apps escolhidos so veem o consumo desses
router.get('/historico', exigir('monitor.ver'), (req, res) =>
  res.json(historico.consultar(req.query.periodo, (tipo, nome) => podeApp(req.user, tipo, nome))));

module.exports = router;
