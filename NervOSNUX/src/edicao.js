// Editar um container: portas, variaveis de ambiente e pastas montadas (as mesmas opcoes da instalacao pela Loja).
// O Docker nao muda isso num container existente: ele e recriado com a configuracao nova (mesmo nome),
// mantendo volumes, redes e o resto; se falhar, o antigo volta como estava (atualizacoes.trocar).
const fs = require('fs');
const { docker, dockerPath, pastaWindows } = require('./docker');
const { comTrava, montarConfig, trocar, destinoBind } = require('./atualizacoes');
const { erro, seguro, semProtegida } = require('./util');

const VAR = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ANONIMO = /^[0-9a-f]{64}$/;   // volume sem nome: o Docker usa um id
const mesmaPasta = (a, b) => String(a).replace(/\/+$/, '') === String(b).replace(/\/+$/, '');   // no Linux /Dados e /dados sao pastas diferentes

const inspecionar = async nome => {
  const info = await docker.getContainer(nome).inspect();
  const imagem = await docker.getImage(info.Image).inspect().catch(() => ({ Config: {} }));
  return { info, padrao: imagem.Config || {} };
};

// o que a tela mostra: portas (faixas seguidas numa linha so), variaveis escolhidas (nao as da imagem) e pastas
const descrever = (info, padrao) => {
  const binds = info.HostConfig.PortBindings || {};
  const lista = [...new Set([...Object.keys(info.Config.ExposedPorts || {}), ...Object.keys(binds)])]
    .map(k => {
      const [p, proto = 'tcp'] = k.split('/'), b = (binds[k] || []).find(x => x && x.HostPort);
      return { container: Number(p), proto, host: b ? Number(b.HostPort) : null };
    })
    .filter(x => x.container > 0)
    .sort((a, b) => a.proto.localeCompare(b.proto) || a.container - b.container);
  // ex.: 25500..25600 -> 25500..25600 vira { container: 25500, host: 25500, qtd: 101 }
  const portas = [];
  for (const p of lista) {
    const u = portas[portas.length - 1];
    if (u && u.proto === p.proto && u.host !== null && p.container === u.container + u.qtd && p.host === u.host + u.qtd) u.qtd++;
    else portas.push({ ...p, qtd: 1 });
  }
  const envPadrao = new Set(padrao.Env || []);
  const env = (info.Config.Env || []).filter(e => !envPadrao.has(e)).map(e => { const i = e.indexOf('='); return { nome: i < 0 ? e : e.slice(0, i), valor: i < 0 ? '' : e.slice(i + 1) }; });
  const volumes = (info.Mounts || []).filter(m => (m.Type === 'bind' || m.Type === 'volume') && m.Destination).map(m => ({
    destino: m.Destination, tipo: m.Type === 'bind' ? 'pasta' : 'volume',
    origem: m.Type === 'bind' ? pastaWindows(m.Source) : m.Name, anonimo: m.Type === 'volume' && ANONIMO.test(m.Name || ''),
    somenteLeitura: m.RW === false
  })).sort((a, b) => a.destino.localeCompare(b.destino));
  const rotulos = info.Config.Labels || {};
  return {
    nome: info.Name.replace(/^\//, ''), imagem: info.Config.Image, rodando: !!info.State.Running,
    rede: info.HostConfig.NetworkMode === 'host' ? 'host' : null,
    app: rotulos['painel.app'] || '', compose: rotulos['com.docker.compose.project'] || '', projeto: rotulos['painel.projeto'] === '1',
    portas, env, volumes
  };
};

const ler = async nome => { const { info, padrao } = await inspecionar(nome); return descrever(info, padrao); };

// body = { portas: [porta no PC por linha de "portas" ('' = nao publica)], env: [{ nome, valor }], volumes: [pasta do PC por linha ('' = volume do Docker)] }
const aplicar = (nome, body, user) => comTrava(nome, async () => {
  const { info, padrao } = await inspecionar(nome);
  const atual = descrever(info, padrao);
  const montado = montarConfig(info, padrao, info.Config.Image);
  const { config, hostConfig } = montado;
  const partes = [];

  // ---- portas ----
  const novaPorta = {};   // porta antiga no PC -> nova (null = deixou de publicar): corrige o botao Abrir
  let primeira = null;
  if (!atual.rede && Array.isArray(body.portas)) {
    const pb = {}, usadas = new Set();
    let mudou = false;
    atual.portas.forEach((p, i) => {
      const v = String(body.portas[i] ?? '').trim();
      if (v !== String(p.host ?? '')) mudou = true;
      if (!v) { if (p.host) for (let k = 0; k < p.qtd; k++) novaPorta[p.host + k] = null; return; }
      const h = Number(v);
      if (!Number.isInteger(h) || h < 1 || h + p.qtd - 1 > 65535) throw erro(400, `Porta inválida para ${p.container}/${p.proto}: ${v}`);
      for (let k = 0; k < p.qtd; k++) {
        const chave = `${h + k}/${p.proto}`;
        if (usadas.has(chave)) throw erro(400, `A porta ${h + k}/${p.proto} do PC foi usada duas vezes`);
        usadas.add(chave);
        pb[`${p.container + k}/${p.proto}`] = [{ HostPort: String(h + k) }];
        if (p.host) novaPorta[p.host + k] = h + k;
      }
      if (primeira === null && p.proto === 'tcp') primeira = h;
    });
    if (mudou) {
      // porta ja usada por outro container ligado: avisa antes (senao o Docker so recusa ao iniciar)
      for (const o of await docker.listContainers()) {
        if (o.Id === info.Id) continue;
        const ocupada = (o.Ports || []).find(x => x.PublicPort && usadas.has(`${x.PublicPort}/${x.Type}`));
        if (ocupada) throw erro(409, `A porta ${ocupada.PublicPort} já está em uso pelo container ${o.Names[0].slice(1)}`);
      }
      hostConfig.PortBindings = pb;
      partes.push('portas');
    }
  }

  // ---- variaveis de ambiente (as da imagem continuam vindo dela) ----
  if (Array.isArray(body.env)) {
    const vistos = new Set();
    const env = body.env.map(e => {
      const n = String((e && e.nome) || '').trim(), v = String((e && e.valor) ?? '');
      if (!VAR.test(n)) throw erro(400, `Nome de variável inválido: ${n || '(vazio)'}`);
      if (vistos.has(n)) throw erro(400, `A variável ${n} aparece duas vezes`);
      if (v.length > 32768) throw erro(400, `Valor muito grande na variável ${n}`);
      vistos.add(n);
      return `${n}=${v}`;
    });
    if (JSON.stringify(env) !== JSON.stringify(config.Env || [])) { config.Env = env; partes.push('variáveis'); }
  }

  // ---- pastas: trocar so a origem de cada destino (o resto dos binds fica como estava) ----
  if (Array.isArray(body.volumes)) {
    let mudou = false;
    atual.volumes.forEach((v, i) => {
      const pedido = String(body.volumes[i] ?? '').trim();
      if (v.tipo === 'pasta' ? mesmaPasta(pedido, v.origem) : !pedido) return;   // nao mudou
      const ro = v.somenteLeitura ? ':ro' : '';
      hostConfig.Binds = (hostConfig.Binds || []).filter(b => destinoBind(b) !== v.destino);
      if (hostConfig.Mounts) hostConfig.Mounts = hostConfig.Mounts.filter(m => m.Target !== v.destino);
      if (!pedido) {   // era uma pasta do PC e voltou para um volume do Docker
        const vol = `${nome}_${v.destino.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || i}`;
        hostConfig.Binds.push(`${vol}:${v.destino}${ro}`);
      } else {
        const p = semProtegida(seguro(pedido, user), user);   // montar /srv levaria a pasta do NervOS junto
        if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw erro(400, `Pasta não encontrada: ${p}`);
        hostConfig.Binds.push(`${dockerPath(p)}:${v.destino}${ro}`);
      }
      mudou = true;
    });
    if (mudou) partes.push('pastas');
  }

  if (!partes.length) return { mudou: false, partes };

  // botao "Abrir" (rotulo painel.web guarda a porta do PC): acompanha a porta nova
  const web = (config.Labels || {})['painel.web'];
  if (web && partes.includes('portas')) {
    const novo = web.split(',').map(w => { const [p, esq] = w.split(':'), n = Number(p) in novaPorta ? novaPorta[Number(p)] : Number(p); return n ? `${n}${esq ? ':' + esq : ''}` : null; }).filter(Boolean).join(',');
    if (novo) config.Labels['painel.web'] = novo; else delete config.Labels['painel.web'];
  }

  await trocar(nome, info, montado);
  return { mudou: true, partes, projeto: atual.projeto, primeiraPorta: primeira };
});

module.exports = { ler, aplicar };
