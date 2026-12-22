// Atualizar containers: avisa quando a imagem tem versao nova e recria o container mantendo dados e configuracao
const crypto = require('crypto');
const { docker, puxarImagem, traduzirErro } = require('./docker');
const { erro } = require('./util');

const SEIS_HORAS = 6 * 3600 * 1000;
// imagens referenciadas so por id/digest nao tem "versao nova" para buscar
const atualizavel = img => !!img && !/^sha256:/.test(img) && !img.includes('@');

// ---- existe versao nova? compara o digest do registro com o da imagem local (sem baixar nada) ----
const verificacoes = new Map();   // imagem -> { disponivel: true|false|null, em, erro }
const verificarImagem = async img => {
  if (!atualizavel(img)) return { disponivel: false };
  let r;
  try {
    const [remoto, local] = await Promise.all([docker.getImage(img).distribution(), docker.getImage(img).inspect().catch(() => null)]);
    const digest = remoto && remoto.Descriptor && remoto.Descriptor.digest;
    const locais = (local && local.RepoDigests || []).map(d => d.split('@')[1]);
    // imagem feita localmente (sem digest do registro) nao da para comparar
    r = { disponivel: !!digest && locais.length > 0 && !locais.includes(digest), em: Date.now() };
  } catch (e) { r = { disponivel: null, erro: e.message, em: Date.now() }; }
  verificacoes.set(img, r);
  return r;
};
let verificando = null;
const verificarTodas = () => verificando || (verificando = (async () => {
  try {
    const l = await docker.listContainers({ all: true });
    for (const img of [...new Set(l.map(c => c.Image))]) await verificarImagem(img);
  } finally { verificando = null; }
})());
const disponivel = img => (verificacoes.get(img) || {}).disponivel === true;
setTimeout(() => { verificarTodas().catch(() => { }); setInterval(() => verificarTodas().catch(() => { }), SEIS_HORAS).unref(); }, 60 * 1000).unref();

// ---- recriar: o Docker nao muda a configuracao de um container que ja existe, entao cria outro igual ----
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const semPadrao = (v, padrao) => igual(v, padrao) ? undefined : v;   // o que veio da imagem continua vindo dela
// destino de um bind "origem:/destino[:opcoes]" (a origem pode ter ":" no Windows, ex.: D:\Midia)
const destinoBind = b => { const m = /:(\/[^:]*)(?::[a-z,]+)?$/i.exec(b); return m ? m[1] : ''; };

// configuracao para criar o container de novo: so o que foi escolhido para ele (padrao = Config da imagem dele)
const montarConfig = (info, padrao, img) => {
  padrao = padrao || {};
  const envPadrao = new Set(padrao.Env || []), rotulosPadrao = padrao.Labels || {};
  const config = {
    ...info.Config,
    Image: img,
    Env: (info.Config.Env || []).filter(e => !envPadrao.has(e)),
    Cmd: semPadrao(info.Config.Cmd, padrao.Cmd),
    Entrypoint: semPadrao(info.Config.Entrypoint, padrao.Entrypoint),
    WorkingDir: semPadrao(info.Config.WorkingDir, padrao.WorkingDir) || undefined,
    User: semPadrao(info.Config.User, padrao.User) || undefined,
    Volumes: semPadrao(info.Config.Volumes, padrao.Volumes),
    Healthcheck: semPadrao(info.Config.Healthcheck, padrao.Healthcheck),
    StopSignal: semPadrao(info.Config.StopSignal, padrao.StopSignal),
    Labels: Object.fromEntries(Object.entries(info.Config.Labels || {}).filter(([k, v]) => rotulosPadrao[k] !== v)),
    Hostname: info.Config.Hostname === info.Id.slice(0, 12) ? undefined : info.Config.Hostname
  };
  delete config.MacAddress;
  // volumes sem nome (anonimos) sao religados ao container novo para os dados nao se perderem
  const hostConfig = { ...info.HostConfig, Binds: [...(info.HostConfig.Binds || [])] };
  // campos que o inspect devolve "preenchidos" mas que nao foram escolhidos e quebram a criacao
  // (ex.: MemorySwappiness=0 e recusado em cgroup v2, usado pelo Docker Desktop/WSL2)
  if (!(hostConfig.MemorySwappiness > 0 && hostConfig.MemorySwappiness <= 100)) delete hostConfig.MemorySwappiness;
  for (const [k, v] of Object.entries(hostConfig)) if (v === null || v === '' || (Array.isArray(v) && !v.length)) delete hostConfig[k];
  delete hostConfig.ContainerIDFile;
  hostConfig.Binds = hostConfig.Binds || [];   // a limpeza acima apaga a lista vazia
  for (const m of info.Mounts || []) {
    if (m.Type === 'volume' && m.Name && !hostConfig.Binds.some(b => destinoBind(b) === m.Destination) && !(hostConfig.Mounts || []).some(x => x.Target === m.Destination))
      hostConfig.Binds.push(`${m.Name}:${m.Destination}${m.RW === false ? ':ro' : ''}`);
  }
  const redes = Object.entries(info.NetworkSettings.Networks || {});
  const redeExtra = !['default', 'bridge', 'host', 'none'].includes(hostConfig.NetworkMode) && redes.length;
  const networking = redeExtra ? { EndpointsConfig: Object.fromEntries(redes.slice(0, 1).map(([n, r]) => [n, { Aliases: (r.Aliases || []).filter(a => a !== info.Id.slice(0, 12)) }])) } : undefined;
  return { config, hostConfig, networking, redes, redeExtra };
};

// troca o container antigo pelo novo (mesmo nome); se der errado, volta exatamente como estava
const trocar = async (nome, info, { config, hostConfig, networking, redes, redeExtra }) => {
  const c = docker.getContainer(info.Id);   // pelo id: depois de renomear, o nome passa a ser do container novo
  const estavaRodando = info.State.Running;
  if (estavaRodando) await c.stop().catch(e => { if (e.statusCode !== 304) throw e; });
  try { await c.rename({ name: `${nome}-antigo-${Date.now()}` }); }
  catch (e) { if (estavaRodando) await c.start().catch(() => { }); throw e; }   // nada mudou: so volta a ligar
  let novo;
  try {
    novo = await docker.createContainer({ ...config, name: nome, HostConfig: hostConfig, NetworkingConfig: networking });
    for (const [n] of redeExtra ? redes.slice(1) : []) await docker.getNetwork(n).connect({ Container: novo.id }).catch(() => { });
    if (estavaRodando) await novo.start();
  } catch (e) {
    // deu errado: volta exatamente como estava
    if (novo) await novo.remove({ force: true }).catch(() => { });
    await c.rename({ name: nome }).catch(() => { });
    if (estavaRodando) await c.start().catch(() => { });
    throw new Error('Não foi possível recriar o container; o antigo foi restaurado. Motivo: ' + (e.json && e.json.message || e.message));
  }
  await c.remove({ force: true }).catch(() => { });   // remove so o container antigo; os volumes continuam
};

// ---- atualizar: baixa a imagem nova e recria com ela ----
const recriar = async (nome, aoProgredir, aoFase) => {
  const info = await docker.getContainer(nome).inspect();
  const img = info.Config.Image;
  if (!atualizavel(img)) throw erro(400, 'Este container usa uma imagem fixa (sem nome e versão) e não pode ser atualizado');
  const velha = await docker.getImage(info.Image).inspect().catch(() => ({ Config: {} }));
  await puxarImagem(img, aoProgredir);
  const nova = await docker.getImage(img).inspect();
  verificacoes.set(img, { disponivel: false, em: Date.now() });
  if (nova.Id === info.Image) return { atualizado: false };
  aoFase && aoFase('recriando');
  await trocar(nome, info, montarConfig(info, velha.Config, img));
  return { atualizado: true };
};

// ---- em segundo plano, com progresso para a tela ----
const jobs = new Map();
setInterval(() => { for (const [id, j] of jobs) if (j.fim && Date.now() - j.fim > 10 * 60 * 1000) jobs.delete(id); }, 60 * 1000).unref();
const atualizar = (nome, aoTerminar) => {
  if (emAndamento(nome)) throw erro(409, `"${nome}" já está sendo atualizado`);
  const job = { id: crypto.randomBytes(6).toString('hex'), container: nome, fase: 'baixando', progresso: 0, erro: null, fim: null };
  jobs.set(job.id, job);
  recriar(nome, p => { job.progresso = p; }, f => { job.fase = f; job.progresso = 100; })
    .then(r => { job.fase = r.atualizado ? 'concluido' : 'sem-novidade'; })
    .catch(e => { job.fase = 'erro'; job.erro = traduzirErro(e).message; })
    .finally(() => { job.fim = Date.now(); aoTerminar && aoTerminar(job); });
  return job;
};
const job = id => jobs.get(id);
const editando = new Set();   // containers sendo recriados pela edicao (src/edicao.js)
const emAndamento = nome => editando.has(nome) || [...jobs.values()].some(j => !j.fim && j.container === nome);
// roda fn com o container travado: ninguem atualiza, edita, liga ou desliga ele no meio da troca
const comTrava = async (nome, fn) => {
  if (emAndamento(nome)) throw erro(409, `O container ${nome} está sendo alterado agora. Aguarde terminar.`);
  editando.add(nome);
  try { return await fn(); } finally { editando.delete(nome); }
};

module.exports = { verificarImagem, verificarTodas, disponivel, atualizar, job, atualizavel, verificacoes, emAndamento, comTrava, montarConfig, trocar, destinoBind };
