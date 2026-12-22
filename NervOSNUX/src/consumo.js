// Consumo de cada container e app do sistema agora: [CPU em %, memoria em MB].
// Usado pelos graficos (um ponto por minuto) e pela barra de memoria dos cards (so enquanto alguem esta olhando).
// Tambem guarda os bytes de rede de cada container (acumulados desde que ligou) e os processos de cada app do sistema.
const si = require('systeminformation');
const { docker } = require('./docker');
const apps = require('./apps');

const r1 = n => Math.round(n * 10) / 10;

// CPU em % da maquina toda e memoria em MB de cada container rodando; bytes = [id, recebidos, enviados]
const containers = async () => {
  const r = {}, bytes = {};
  let lista;
  try { lista = await docker.listContainers(); } catch { return { r, bytes }; }   // Docker fechado
  await Promise.all(lista.map(async c => {
    try {
      const s = await docker.getContainer(c.Id).stats({ stream: false });
      const cpuD = s.cpu_stats.cpu_usage.total_usage - (s.precpu_stats.cpu_usage || {}).total_usage;
      const sisD = s.cpu_stats.system_cpu_usage - (s.precpu_stats.system_cpu_usage || 0);
      const m = s.memory_stats || {}, cache = (m.stats && (m.stats.inactive_file ?? m.stats.cache)) || 0;
      const nome = c.Names[0].slice(1);
      r[nome] = [r1(sisD > 0 && cpuD > 0 ? 100 * cpuD / sisD : 0), Math.round(((m.usage || 0) - cache) / 1048576)];
      // soma das placas do container; com a rede do host (network_mode: host) o Docker nao informa
      const redes = Object.values(s.networks || {});
      if (redes.length) bytes[nome] = [c.Id, redes.reduce((t, n) => t + (n.rx_bytes || 0), 0), redes.reduce((t, n) => t + (n.tx_bytes || 0), 0)];
    } catch { }
  }));
  return { r, bytes };
};

// apps do sistema: soma o processo principal e todos os filhos
const appsSistema = async () => {
  const r = {}, pids = {}, ativos = apps.pids();
  if (!ativos.length) return { r, pids };
  let lista;
  try { lista = (await si.processes()).list || []; } catch { return { r, pids }; }
  const filhos = new Map();
  for (const p of lista) { if (!filhos.has(p.parentPid)) filhos.set(p.parentPid, []); filhos.get(p.parentPid).push(p); }
  const porPid = new Map(lista.map(p => [p.pid, p]));
  for (const { nome, pid } of ativos) {
    let cpu = 0, mem = 0;
    const fila = [porPid.get(pid)].filter(Boolean), vistos = new Set();
    while (fila.length) {
      const p = fila.shift(); if (vistos.has(p.pid)) continue; vistos.add(p.pid);
      cpu += Number(p.cpu || 0); mem += Number(p.memRss || 0);
      fila.push(...(filhos.get(p.pid) || []));
    }
    r[nome] = [r1(cpu), Math.round(mem / 1024)];
    pids[nome] = [...vistos];
  }
  return { r, pids };
};

// medir e caro (o Docker leva 1 a 2 s por container; no Windows a lista de processos tambem demora):
// quem pede ao mesmo tempo divide a mesma coleta, e uma recente (idade em ms) e reaproveitada
let ultima = { t: 0, c: {}, a: {}, bytes: {}, pids: {} }, medindo = null;
const medir = (idade = 0) => {
  if (medindo) return medindo;
  if (idade && Date.now() - ultima.t < idade) return Promise.resolve(ultima);
  medindo = Promise.all([containers(), appsSistema()])
    .then(([c, a]) => (ultima = { t: Date.now(), c: c.r, a: a.r, bytes: c.bytes, pids: a.pids }))
    .finally(() => { medindo = null; });
  return medindo;
};

// rede de cada container em bytes por segundo entre duas medicoes: [recebidos, enviados].
// Container recriado (outro id) ou com o contador zerado fica de fora desse intervalo.
const taxas = (ant, at) => {
  const r = {}, s = ant && at ? (at.t - ant.t) / 1000 : 0;
  if (!ant || !ant.t || s <= 0) return r;
  for (const [nome, [id, rx, tx]] of Object.entries(at.bytes || {})) {
    const a = (ant.bytes || {})[nome];
    if (a && a[0] === id && rx >= a[1] && tx >= a[2]) r[nome] = [Math.round((rx - a[1]) / s), Math.round((tx - a[2]) / s)];
  }
  return r;
};

// conexoes abertas (estabelecidas) de cada app do sistema, somando os processos dele.
// O sistema nao informa quantos bytes cada programa trafega; as conexoes mostram quem esta usando a rede.
const conexoes = async pids => {
  const r = {}, dono = new Map();
  for (const [nome, lista] of Object.entries(pids || {})) for (const pid of lista) dono.set(pid, nome);
  if (!dono.size) return r;
  let lista;
  try { lista = await si.networkConnections(); } catch { return r; }
  for (const c of lista) {
    const nome = /^(ESTABLISHED|ESTABELECID)/i.test(c.state || '') && dono.get(Number(c.pid));   // netstat do Windows em portugues: ESTABELECIDA
    if (nome) r[nome] = (r[nome] || 0) + 1;
  }
  return r;
};

module.exports = { medir, taxas, conexoes };
