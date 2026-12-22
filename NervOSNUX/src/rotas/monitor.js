// Status do sistema: coleta em segundo plano; a rota so le o cache, entao nunca trava
const router = require('express').Router();
const os = require('os'), si = require('systeminformation');
const { exigir, podeApp } = require('../auth');
const { rota, erro } = require('../util');
const consumo = require('../consumo');
const historico = require('../historico');
const rede = require('../rede');
const discos = require('../discos');
const eventos = require('../eventos');

const cache = { cpu: 0, temp: null, gpus: null, fisicos: [] };
let cpuAnt = os.cpus();
setInterval(() => {
  const at = os.cpus(); let idle = 0, total = 0;
  at.forEach((c, i) => { const p = (cpuAnt[i] || c).times, t = c.times; total += (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq) + (t.idle - p.idle); idle += t.idle - p.idle; });
  cpuAnt = at; cache.cpu = total ? 100 - 100 * idle / total : 0;
}, 2000).unref();

const lento = (fn, ms) => { let ocupado = false; const rodar = async () => { if (ocupado) return; ocupado = true; try { await fn(); } catch { } ocupado = false; }; rodar(); setInterval(rodar, ms).unref(); };
lento(async () => { cache.gpus = (await si.graphics()).controllers.map(g => ({ nome: g.model, uso: g.utilizationGpu ?? null, vramUsada: g.memoryUsed ?? null, vram: g.memoryTotal ?? (g.vram >= 1024 && !g.vramDynamic ? g.vram : null), temp: g.temperatureGpu ?? null })); }, 30000);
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

// o que a maquina tem (card Status do sistema). O nome do processador vem na hora; o resto e coletado uma vez,
// e tenta de novo a cada minuto so o que ainda nao veio (logo depois de ligar o PC o Windows demora a responder)
const maquina = {
  cpu: { nome: ((os.cpus()[0] || {}).model || '').replace(/\((R|TM)\)/gi, '').replace(/\s+(\d+-Core Processor|CPU)\b/gi, '').replace(/\s*@.*$/, '').replace(/\s+/g, ' ').trim(), nucleos: null, threads: os.cpus().length },
  ram: null, so: null
};
lento(async () => {
  if (maquina.cpu.nucleos === null) { try { maquina.cpu.nucleos = (await si.cpu()).physicalCores || 0; } catch { } }
  if (!maquina.ram) {
    try {
      const pentes = (await si.memLayout()).filter(p => p.size > 0), p = pentes.find(x => x.type) || null;
      // sem o tipo (ex.: Linux sem root) a lista nao e confiavel: mostra so o total que o sistema enxerga
      maquina.ram = p ? { total: pentes.reduce((s, x) => s + x.size, 0), tipo: p.type, mhz: p.clockSpeed || null, pentes: pentes.length } : { total: os.totalmem(), tipo: '', mhz: null, pentes: null };
    } catch { }
  }
  if (!maquina.so) {
    try {
      const o = await si.osInfo();
      if (o.distro) maquina.so = { nome: o.distro.replace(/^Microsoft /, ''), versao: o.release || '', kernel: process.platform === 'win32' ? '' : o.kernel || '', arq: o.arch || '' };
    } catch { }
  }
}, 60000);

const stats = () => ({
  maquina: { ...maquina, gpus: cache.gpus && cache.gpus.filter(g => g.nome).map(g => ({ nome: g.nome, vram: g.vram })) },
  cpu: { uso: cache.cpu, temp: cache.temp },
  ram: { usado: os.totalmem() - os.freemem(), total: os.totalmem() },
  gpus: cache.gpus || [], discos: discos.usoTodos(), fisicos: cache.fisicos, uptime: os.uptime()
});
router.get('/stats', exigir('monitor.ver'), (req, res) => res.json(stats()));
// ao vivo: so calcula e envia se alguem com a permissao esta com o painel aberto
setInterval(() => { if (eventos.temOuvinte('stats')) eventos.emitir('stats', stats()); }, 3000).unref();

// ficha completa da maquina (aba Sistema). No Windows cada consulta abre o PowerShell e leva alguns segundos:
// guarda por 10 min e quem pede ao mesmo tempo espera a mesma coleta. Sem numero de serie, UUID nem MAC.
let ficha = null, fichaEm = 0, coletando = null;
const texto = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const generico = v => /^(to be filled|default string|system product name|system manufacturer|not specified|none|n\/a|o\.e\.m\.?|unknown)$/i.test(texto(v)) ? '' : texto(v);
const coletarFicha = async () => {
  const pega = p => p.catch(() => null);   // uma parte que falha nao derruba o resto
  const [c, m, ml, g, b, bi, sy, ch, o, dl, ni] = await Promise.all([si.cpu(), si.mem(), si.memLayout(), si.graphics(), si.baseboard(), si.bios(), si.system(), si.chassis(), si.osInfo(), si.diskLayout(), si.networkInterfaces()].map(pega));
  const pentes = (ml || []).filter(p => p.size > 0);
  return {
    cpu: c && {
      nome: maquina.cpu.nome || texto(`${c.manufacturer} ${c.brand}`), fabricante: texto(c.manufacturer),
      nucleos: c.physicalCores || null, threads: c.cores || os.cpus().length,
      desempenho: c.performanceCores || null, eficiencia: c.efficiencyCores || null,
      ghz: c.speed || null, ghzMax: c.speedMax || null, soquete: generico(c.socket),
      cache: { l2: (c.cache || {}).l2 || null, l3: (c.cache || {}).l3 || null }, virtualizacao: c.virtualization ?? null
    },
    ram: {
      total: os.totalmem(), swap: m ? m.swaptotal : null, slots: (b && b.memSlots) || null, maximo: (b && b.memMax) || null,
      // sem o tipo (ex.: Linux sem root) a lista de pentes nao e confiavel
      pentes: pentes.some(p => p.type) ? pentes.map(p => ({ tamanho: p.size, tipo: texto(p.type), mhz: p.clockSpeed || null, fabricante: generico(p.manufacturer), modelo: generico(p.partNum), local: texto(p.bank), formato: texto(p.formFactor) })) : []
    },
    gpus: g ? g.controllers.filter(x => x.model).map(x => ({ nome: texto(x.model), fabricante: texto(x.vendor), vram: x.memoryTotal ?? (x.vram >= 256 && !x.vramDynamic ? x.vram : null), driver: texto(x.driverVersion) })) : [],
    telas: g ? g.displays.filter(d => d.currentResX).map(d => ({ nome: generico(d.model), resolucao: `${d.currentResX}×${d.currentResY}`, hz: d.currentRefreshRate || null, principal: !!d.main })) : [],
    placa: b && { fabricante: generico(b.manufacturer), modelo: generico(b.model), versao: generico(b.version) },
    bios: bi && { fabricante: generico(bi.vendor), versao: texto(bi.version), data: texto(bi.releaseDate) },
    computador: sy && { fabricante: generico(sy.manufacturer), modelo: generico(sy.model), virtual: !!sy.virtual, tipo: ch ? generico(ch.type) : '' },
    so: o && { nome: texto(o.distro).replace(/^Microsoft /, ''), versao: texto(o.release), build: texto(o.build), kernel: process.platform === 'win32' ? '' : texto(o.kernel), arq: texto(o.arch), uefi: o.uefi ?? null },
    discos: (dl || []).filter(d => d.size > 0).map(d => ({ nome: generico(d.name) || texto(d.device), tipo: texto(d.type), interface: texto(d.interfaceType), tamanho: d.size, saude: texto(d.smartStatus) })),
    rede: (ni || []).filter(i => !i.internal && (i.ip4 || i.operstate === 'up')).map(i => ({ nome: texto(i.ifaceName || i.iface), ip: texto(i.ip4), tipo: texto(i.type), mbps: i.speed > 0 ? Math.round(i.speed) : null, ativa: i.operstate === 'up' || (i.operstate !== 'down' && !!i.ip4), principal: !!i.default, virtual: !!i.virtual }))
      .sort((a, b) => b.principal - a.principal || b.ativa - a.ativa || a.virtual - b.virtual)
  };
};
router.get('/sistema/maquina', exigir('monitor.ver'), rota(async (req, res) => {
  if (req.query.atualizar === '1' || !ficha || Date.now() - fichaEm > 600000) {
    coletando = coletando || coletarFicha().then(f => { ficha = f; fichaEm = Date.now(); }).finally(() => { coletando = null; });
    await coletando;
  }
  // o que muda a toda hora vem na hora
  res.json({ ...ficha, nome: os.hostname(), ligadoHa: os.uptime(), node: process.version, coletadoEm: fichaEm });
}));

// memoria que cada app usa agora (barra dos cards), em MB. Cada um so recebe os apps que pode ver.
// O painel pede a cada 10 s so com uma tela de apps aberta; sem ninguem olhando, nada e medido.
router.get('/consumo', exigir('containers.ver', 'projetos.ver', 'atalhos.ver'), rota(async (req, res) => {
  const p = req.user.permissoes, m = await consumo.medir(8000);
  const memoria = (ver, dados, tipo) => p.has(ver) ? Object.fromEntries(Object.entries(dados).filter(([n]) => podeApp(req.user, tipo, n)).map(([n, [, mb]]) => [n, mb])) : {};
  res.json({ total: Math.round(os.totalmem() / 1048576), c: memoria('containers.ver', m.c, 'container'), p: memoria('projetos.ver', m.a, 'projeto') });
}));

// rede do servidor agora (aba Graficos, a cada 5 s so com ela aberta): velocidade total e de cada placa
router.get('/rede', exigir('monitor.ver'), rota(async (req, res) => res.json(await rede.agora())));

// historico para os graficos (24h ou 7d); perfis com apps escolhidos so veem o consumo desses
router.get('/historico', exigir('monitor.ver'), (req, res) =>
  res.json(historico.consultar(req.query.periodo, (tipo, nome) => podeApp(req.user, tipo, nome))));

module.exports = router;
