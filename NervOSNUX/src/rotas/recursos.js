// Imagens, volumes e redes do Docker Desktop: espaco usado, apagar um a um e limpar o que nao esta em uso
const router = require('express').Router();
const { docker, traduzirErro } = require('../docker');
const { exigir } = require('../auth');
const { rota, erro } = require('../util');

const dk = fn => rota(async (req, res) => { try { await fn(req, res); } catch (e) { throw traduzirErro(e); } });
const ID_IMAGEM = /^(sha256:)?[a-f0-9]{12,64}$/, NOME_VOLUME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/, ID_REDE = /^[a-f0-9]{12,64}$/;
const PADRAO = new Set(['bridge', 'host', 'none']);   // redes do proprio Docker: nao da para apagar
// imagens e volumes sao de todos os containers: perfis com apps escolhidos ficam de fora desta tela
router.use('/docker/recursos', exigir('containers.ver'), (req, res, next) =>
  req.user.apps ? res.status(403).json({ erro: 'Disponível só para perfis com acesso a todos os apps' }) : next());

router.get('/docker/recursos', dk(async (req, res) => {
  const [df, conts, redes] = await Promise.all([docker.df(), docker.listContainers({ all: true }), docker.listNetworks()]);
  const porImagem = {}, porVolume = {}, porRede = {};
  const junta = (mapa, k, n) => { (mapa[k] = mapa[k] || []).push(n); };
  for (const c of conts) {
    const n = c.Names[0].slice(1);
    junta(porImagem, c.ImageID, n);
    for (const m of c.Mounts || []) if (m.Type === 'volume' && m.Name) junta(porVolume, m.Name, n);
    for (const r of Object.values((c.NetworkSettings && c.NetworkSettings.Networks) || {})) if (r.NetworkID) junta(porRede, r.NetworkID, n);
  }
  const imagens = (df.Images || []).map(i => ({
    id: i.Id, curto: i.Id.replace(/^sha256:/, '').slice(0, 12), tags: (i.RepoTags || []).filter(t => t !== '<none>:<none>'),
    tamanho: i.Size, criada: i.Created * 1000, containers: porImagem[i.Id] || []
  })).sort((a, b) => b.tamanho - a.tamanho);
  const volumes = (df.Volumes || []).map(v => ({
    nome: v.Name, tamanho: v.UsageData && v.UsageData.Size >= 0 ? v.UsageData.Size : null, criado: v.CreatedAt || null,
    anonimo: /^[0-9a-f]{64}$/.test(v.Name), containers: porVolume[v.Name] || []
  })).sort((a, b) => (b.tamanho || 0) - (a.tamanho || 0));
  const listaRedes = redes.map(r => ({ id: r.Id, curto: r.Id.slice(0, 12), nome: r.Name, driver: r.Driver, padrao: PADRAO.has(r.Name), containers: porRede[r.Id] || [] }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const soma = (l, f) => l.reduce((s, x) => s + (f(x) || 0), 0);
  res.json({
    imagens, volumes, redes: listaRedes,
    uso: {
      imagens: df.LayersSize || soma(imagens, i => i.tamanho),
      containers: soma(df.Containers || [], c => c.SizeRw),
      volumes: soma(volumes, v => v.tamanho),
      cache: soma(df.BuildCache || [], b => b.Size)
    }
  });
}));

const emUso = (e, msg = 'Está em uso por um container') => { if (e.statusCode === 409) throw erro(409, msg); if (e.statusCode === 404) throw erro(404, 'Não encontrado (talvez já tenha sido apagado)'); throw e; };

router.delete('/docker/recursos/imagens/:id', exigir('docker.limpar'), dk(async (req, res) => {
  if (!ID_IMAGEM.test(req.params.id)) throw erro(400, 'Imagem inválida');
  const img = docker.getImage(req.params.id);
  const tags = ((await img.inspect().catch(e => emUso(e))).RepoTags || []).join(', ');
  await img.remove().catch(e => emUso(e, 'A imagem está em uso por um container (mesmo parado). Remova o container antes.'));
  req.atividade('containers', `apagou a imagem ${tags || req.params.id.slice(0, 19)}`);
  res.json({ ok: true });
}));

router.delete('/docker/recursos/volumes/:nome', exigir('docker.limpar'), dk(async (req, res) => {
  if (!NOME_VOLUME.test(req.params.nome)) throw erro(400, 'Volume inválido');
  await docker.getVolume(req.params.nome).remove().catch(e => emUso(e, 'O volume está em uso por um container (mesmo parado). Remova o container antes.'));
  req.atividade('containers', `apagou o volume ${req.params.nome} (com os dados dele)`);
  res.json({ ok: true });
}));

router.delete('/docker/recursos/redes/:id', exigir('docker.limpar'), dk(async (req, res) => {
  if (!ID_REDE.test(req.params.id)) throw erro(400, 'Rede inválida');
  const rede = docker.getNetwork(req.params.id);
  const info = await rede.inspect().catch(e => emUso(e));
  if (PADRAO.has(info.Name)) throw erro(403, 'As redes padrão do Docker (bridge, host, none) não podem ser apagadas');
  await rede.remove().catch(e => emUso(e, 'A rede está em uso por um container. Remova o container ou tire ele da rede antes.'));
  req.atividade('containers', `apagou a rede ${info.Name}`);
  res.json({ ok: true });
}));

// limpar: so o que nenhum container (nem parado) usa
router.post('/docker/recursos/limpar', exigir('docker.limpar'), dk(async (req, res) => {
  const { imagens, volumes, redes, cache } = req.body || {};
  if (!imagens && !volumes && !redes && !cache) throw erro(400, 'Escolha o que limpar');
  const r = { liberado: 0, imagens: 0, volumes: 0, redes: 0 };
  if (imagens) {   // dangling=false: todas as imagens sem container, nao so as "<none>"
    const x = await docker.pruneImages({ filters: { dangling: ['false'] } });
    r.imagens = (x.ImagesDeleted || []).filter(d => d.Deleted).length; r.liberado += x.SpaceReclaimed || 0;
  }
  if (volumes) {   // all=true inclui volumes com nome (o Docker novo so limpa os anonimos sem ele)
    let x;
    try { x = await docker.pruneVolumes({ filters: { all: ['true'] } }); }
    catch (e) { if (!/all/i.test(e.message || '')) throw e; x = await docker.pruneVolumes(); }   // Docker antigo nao conhece o filtro
    r.volumes = (x.VolumesDeleted || []).length; r.liberado += x.SpaceReclaimed || 0;
  }
  if (redes) { const x = await docker.pruneNetworks(); r.redes = (x.NetworksDeleted || []).length; }
  if (cache) { const x = await docker.pruneBuilder(); r.liberado += x.SpaceReclaimed || 0; }
  const partes = [imagens && `${r.imagens} imagens`, volumes && `${r.volumes} volumes`, redes && `${r.redes} redes`, cache && 'cache de build'].filter(Boolean);
  req.atividade('containers', `limpou o Docker (${partes.join(', ')}; ${(r.liberado / 1073741824).toFixed(2)} GB liberados)`);
  res.json(r);
}));

module.exports = router;
