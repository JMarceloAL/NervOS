// Historico para os graficos: CPU, RAM, discos e consumo de cada container e app do sistema
// Pontos de 1 min nas ultimas 24 h e medias de 15 min nos ultimos 7 dias (historico.json).
const os = require('os');
const si = require('systeminformation');
const config = require('./config');
const { criarStore } = require('./store');
const { docker } = require('./docker');
const discos = require('./discos');
const apps = require('./apps');

const INTERVALO = Number(process.env.HISTORICO_INTERVALO_MS) || 60 * 1000;
const BLOCO = 15 * 60 * 1000;   // tamanho da media longa
const DIA = 24 * 3600 * 1000, SEMANA = 7 * DIA;
const store = criarStore(config.ARQ_HISTORICO, { m1: [], m15: [] });

let dados;
try { dados = store.ler(); } catch { dados = { m1: [], m15: [] }; }
const limpar = () => {
  const agora = Date.now();
  dados.m1 = dados.m1.filter(p => agora - p.t <= DIA);
  dados.m15 = dados.m15.filter(p => agora - p.t <= SEMANA);
};
limpar();

const r1 = n => Math.round(n * 10) / 10;

// ---- coleta ----
let cpuAnt = os.cpus();
const cpuDoIntervalo = () => {   // media do intervalo inteiro (nao so do instante)
  const at = os.cpus(); let idle = 0, total = 0;
  at.forEach((c, i) => { const p = (cpuAnt[i] || c).times, t = c.times; total += (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq) + (t.idle - p.idle); idle += t.idle - p.idle; });
  cpuAnt = at;
  return total ? 100 - 100 * idle / total : 0;
};

// CPU em % da maquina toda e memoria em MB de cada container rodando
const containers = async () => {
  const r = {};
  let lista;
  try { lista = await docker.listContainers(); } catch { return r; }   // Docker fechado
  await Promise.all(lista.map(async c => {
    try {
      const s = await docker.getContainer(c.Id).stats({ stream: false });
      const cpuD = s.cpu_stats.cpu_usage.total_usage - (s.precpu_stats.cpu_usage || {}).total_usage;
      const sisD = s.cpu_stats.system_cpu_usage - (s.precpu_stats.system_cpu_usage || 0);
      const m = s.memory_stats || {}, cache = (m.stats && (m.stats.inactive_file ?? m.stats.cache)) || 0;
      r[c.Names[0].slice(1)] = [r1(sisD > 0 && cpuD > 0 ? 100 * cpuD / sisD : 0), Math.round(((m.usage || 0) - cache) / 1048576)];
    } catch { }
  }));
  return r;
};

// apps do sistema: soma o processo principal e todos os filhos
const appsSistema = async () => {
  const r = {}, ativos = apps.pids();
  if (!ativos.length) return r;
  let lista;
  try { lista = (await si.processes()).list || []; } catch { return r; }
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
  }
  return r;
};

// media de varios pontos (para o bloco de 15 min e para encolher as respostas)
const media = (pontos, t) => {
  const n = pontos.length, med = sel => {
    const acc = {};
    for (const p of pontos) for (const [k, v] of Object.entries(sel(p) || {})) (acc[k] = acc[k] || []).push(v);
    return acc;
  };
  const media1 = l => r1(l.reduce((s, v) => s + v, 0) / l.length);
  const d = Object.fromEntries(Object.entries(med(p => p.d)).map(([k, l]) => [k, media1(l)]));
  const par = sel => Object.fromEntries(Object.entries(med(sel)).map(([k, l]) => [k, [media1(l.map(x => x[0])), Math.round(l.reduce((s, x) => s + x[1], 0) / l.length)]]));
  return { t, cpu: media1(pontos.map(p => p.cpu)), ram: media1(pontos.map(p => p.ram)), d, c: par(p => p.c), a: par(p => p.a), n };
};

let ultimoBloco = dados.m1.length ? Math.floor(dados.m1[dados.m1.length - 1].t / BLOCO) : null;
const coletar = async () => {
  const t = Date.now();
  const d = {};
  for (const x of discos.usoTodos()) if (x.total) d[x.ponto] = r1(100 * x.usado / x.total);
  const [c, a] = await Promise.all([containers(), appsSistema()]);
  const ponto = { t, cpu: r1(cpuDoIntervalo()), ram: r1(100 * (1 - os.freemem() / os.totalmem())), d, c, a };
  // fechou um bloco de 15 min: guarda a media dele no historico longo
  const bloco = Math.floor(t / BLOCO);
  if (ultimoBloco !== null && bloco !== ultimoBloco) {
    const doBloco = dados.m1.filter(p => Math.floor(p.t / BLOCO) === ultimoBloco);
    if (doBloco.length) dados.m15.push(media(doBloco, ultimoBloco * BLOCO));
  }
  ultimoBloco = bloco;
  dados.m1.push(ponto);
  limpar();
  require('./eventos').emitir('historico');   // graficos abertos atualizam na hora
};

const salvar = () => { try { store.gravar(dados); } catch (e) { console.error('[NervOS] historico:', e.message); } };
let rodando = false;
const iniciar = () => {
  const tique = async () => { if (rodando) return; rodando = true; try { await coletar(); } catch { } rodando = false; };
  setTimeout(tique, Math.min(INTERVALO, 10000)).unref();   // primeiro ponto logo depois de abrir
  setInterval(tique, INTERVALO).unref();
  setInterval(salvar, Math.max(INTERVALO, 5 * 60 * 1000)).unref();
};

// ---- consulta: 24h em blocos de 5 min; 7d em blocos de 15 min ----
const consultar = (periodo, podeVer) => {
  const agora = Date.now();
  const filtrar = p => ({ ...p, c: Object.fromEntries(Object.entries(p.c || {}).filter(([n]) => podeVer('container', n))), a: Object.fromEntries(Object.entries(p.a || {}).filter(([n]) => podeVer('projeto', n))) });
  let pontos;
  if (periodo === '7d') {
    const atual = dados.m1.filter(p => Math.floor(p.t / BLOCO) === Math.floor(agora / BLOCO));   // bloco ainda aberto
    pontos = [...dados.m15, ...(atual.length ? [media(atual, Math.floor(agora / BLOCO) * BLOCO)] : [])];
  } else {
    const passo = 5 * 60 * 1000, grupos = new Map();
    for (const p of dados.m1) { const k = Math.floor(p.t / passo); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); }
    pontos = [...grupos].map(([k, l]) => l.length === 1 ? l[0] : media(l, k * passo));
  }
  pontos = pontos.map(filtrar);
  // quem pesa: media e pico de cada container/app no periodo
  const resumo = (chave, tipo) => {
    const acc = {};
    for (const p of pontos) for (const [n, [cpu, mem]] of Object.entries(p[chave] || {})) {
      const r = acc[n] = acc[n] || { nome: n, tipo, cpu: 0, mem: 0, memMax: 0, n: 0 };
      r.cpu += cpu; r.mem += mem; r.memMax = Math.max(r.memMax, mem); r.n++;
    }
    return Object.values(acc).map(r => ({ nome: r.nome, tipo: r.tipo, cpu: r1(r.cpu / r.n), mem: Math.round(r.mem / r.n), memMax: r.memMax }));
  };
  return { periodo: periodo === '7d' ? '7d' : '24h', intervaloMs: INTERVALO, memTotalMB: Math.round(os.totalmem() / 1048576), pontos, consumo: [...resumo('c', 'container'), ...resumo('a', 'projeto')] };
};

module.exports = { iniciar, salvar, consultar, coletar };
