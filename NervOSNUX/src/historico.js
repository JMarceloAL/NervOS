// Historico para os graficos: CPU, RAM, discos, rede e consumo de cada container e app do sistema
// Pontos de 1 min nas ultimas 24 h e medias de 15 min nos ultimos 7 dias (historico.json).
// Cada ponto: r = [recebidos, enviados] da rede do servidor em bytes/s; c (containers) = [cpu, mem, recebidos, enviados];
// a (apps do sistema) = [cpu, mem, conexoes abertas]. Pontos antigos so tem [cpu, mem].
const os = require('os');
const config = require('./config');
const { criarStore } = require('./store');
const discos = require('./discos');
const consumo = require('./consumo');
const rede = require('./rede');

const INTERVALO = Number(process.env.HISTORICO_INTERVALO_MS) || 60 * 1000;
const BLOCO = 15 * 60 * 1000;   // tamanho da media longa
const DIA = 24 * 3600 * 1000, SEMANA = 7 * DIA;
const store = criarStore(config.ARQ_HISTORICO, { m1: [], m15: [] }, { compacto: true });   // grande e regravado a cada 5 min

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

// media de cada posicao de uma lista de valores [cpu, mem, ...]; posicao sem valor fica null
const mediaLista = l => {
  const n = Math.max(0, ...l.map(x => x.length));
  return Array.from({ length: n }, (_, i) => {
    const v = l.map(x => x[i]).filter(x => x != null);
    if (!v.length) return null;
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    return i === 0 ? r1(m) : Math.round(m);
  });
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
  const par = sel => Object.fromEntries(Object.entries(med(sel)).map(([k, l]) => [k, mediaLista(l)]));
  const comRede = pontos.filter(p => p.r);
  const r = comRede.length ? { r: mediaLista(comRede.map(p => p.r)), nr: comRede.reduce((s, p) => s + (p.nr || 1), 0) } : {};
  return { t, cpu: media1(pontos.map(p => p.cpu)), ram: media1(pontos.map(p => p.ram)), d, c: par(p => p.c), a: par(p => p.a), ...r, n: pontos.reduce((s, p) => s + (p.n || 1), 0) };
};

let ultimoBloco = dados.m1.length ? Math.floor(dados.m1[dados.m1.length - 1].t / BLOCO) : null;
let antRede = null, antApps = null;   // leituras do ponto anterior (a rede sai da diferenca)
const recente = (ant, at) => ant && at && at.t > ant.t && at.t - ant.t <= INTERVALO * 2.5;
const coletar = async () => {
  const t = Date.now();
  const d = {};
  for (const x of discos.usoTodos()) if (x.total) d[x.ponto] = r1(100 * x.usado / x.total);
  const [m, placas] = await Promise.all([consumo.medir(), rede.medir()]);
  const c = Object.fromEntries(Object.entries(m.c).map(([n, v]) => [n, [...v]]));
  const a = Object.fromEntries(Object.entries(m.a).map(([n, v]) => [n, [...v]]));
  const ponto = { t, cpu: r1(cpuDoIntervalo()), ram: r1(100 * (1 - os.freemem() / os.totalmem())), d, c, a };
  // rede: media do intervalo desde o ponto anterior (NervOS acabou de abrir ou ficou parado: sem valor)
  if (recente(antRede, placas)) { const x = rede.taxa(antRede, placas); if (x.rx != null) ponto.r = [x.rx, x.tx]; }
  if (placas) antRede = placas;
  if (recente(antApps, m)) for (const [n, [rx, tx]] of Object.entries(consumo.taxas(antApps, m))) if (c[n]) c[n].push(rx, tx);
  antApps = m;
  const conex = await consumo.conexoes(m.pids);
  for (const n of Object.keys(a)) a[n].push(conex[n] || 0);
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
  // bytes trafegados no periodo: soma de cada minuto medido (velocidade x duracao); os pontos de 15 min valem n minutos
  const brutos = (periodo === '7d' ? [...dados.m15, ...dados.m1.filter(p => Math.floor(p.t / BLOCO) === Math.floor(agora / BLOCO))] : dados.m1).map(filtrar);
  const seg = INTERVALO / 1000, total = { rx: 0, tx: 0, medido: false }, porApp = {};
  for (const p of brutos) {
    if (p.r) { const k = (p.nr || p.n || 1) * seg; total.rx += p.r[0] * k; total.tx += p.r[1] * k; total.medido = true; }
    for (const [n, v] of Object.entries(p.c || {})) if (v[2] != null) {
      const k = (p.n || 1) * seg, x = porApp[n] = porApp[n] || [0, 0];
      x[0] += v[2] * k; x[1] += v[3] * k;
    }
  }
  // quem pesa: media e pico de cada container/app no periodo (rede: media dos minutos medidos)
  const resumo = (chave, tipo) => {
    const acc = {};
    for (const p of pontos) for (const [n, [cpu, mem, x, y]] of Object.entries(p[chave] || {})) {
      const r = acc[n] = acc[n] || { nome: n, tipo, cpu: 0, mem: 0, memMax: 0, n: 0, x: 0, y: 0, nx: 0 };
      r.cpu += cpu; r.mem += mem; r.memMax = Math.max(r.memMax, mem); r.n++;
      if (x != null) { r.x += x; r.y += y || 0; r.nx++; }
    }
    return Object.values(acc).map(r => {
      const o = { nome: r.nome, tipo: r.tipo, cpu: r1(r.cpu / r.n), mem: Math.round(r.mem / r.n), memMax: r.memMax };
      if (tipo === 'container' && r.nx) Object.assign(o, { rx: Math.round(r.x / r.nx), tx: Math.round(r.y / r.nx), rxTotal: Math.round((porApp[r.nome] || [0])[0]), txTotal: Math.round((porApp[r.nome] || [0, 0])[1]) });
      if (tipo === 'projeto' && r.nx) o.conexoes = r1(r.x / r.nx);
      return o;
    });
  };
  return {
    periodo: periodo === '7d' ? '7d' : '24h', intervaloMs: INTERVALO, memTotalMB: Math.round(os.totalmem() / 1048576), pontos,
    rede: total.medido ? { rx: Math.round(total.rx), tx: Math.round(total.tx) } : null,
    consumo: [...resumo('c', 'container'), ...resumo('a', 'projeto')]
  };
};

module.exports = { iniciar, salvar, consultar, coletar };
