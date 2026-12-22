// Memoria dos containers instalados: guarda em instalados.json (na pasta do NervOS) a configuracao de cada
// container (imagem, portas, variaveis, pastas, volumes, redes e se estava ligado).
// Se um container some sem ser pelo NervOS (Windows formatado, Docker Desktop reinstalado ou resetado,
// apagado por fora), a Loja mostra ele em "Instalados antes" para reinstalar igual.
// Desinstalar/Remover pelo NervOS ou "Esquecer" na Loja tiram o container da memoria.
const config = require('./config');
const { criarStore } = require('./store');
const { docker } = require('./docker');
const atualizacoes = require('./atualizacoes');
const estados = require('./estados');

const store = criarStore(config.ARQ_INSTALADOS, {});   // nome do container -> entrada
const ler = () => { try { return store.ler(); } catch (e) { console.error('[NervOS]', e.message); return {}; } };

const REDES_PADRAO = new Set(['default', 'bridge', 'host', 'none']);
// containers que nao sao "apps": auxiliares do backup, projetos Node (a aba Projetos recria) e o antigo no meio de uma atualizacao
const ignorar = (nome, rotulos) => rotulos['painel.auxiliar'] || rotulos['painel.projeto'] === '1' || /-antigo-\d+$/.test(nome) || atualizacoes.emAndamento(nome);

// entrada da memoria a partir do inspect do container
const entrada = async (info, anterior) => {
  const nome = info.Name.replace(/^\//, ''), img = info.Config.Image;
  const padrao = (await docker.getImage(info.Image).inspect().catch(() => ({ Config: {} }))).Config;
  const { config: cfg, hostConfig, networking, redes, redeExtra } = atualizacoes.montarConfig(info, padrao, img);
  const rotulos = info.Config.Labels || {}, lembrado = estados.ler()[nome];
  // parado com reinicio automatico e antes ligado = o Docker/Windows desligou, nao a pessoa
  const voltaSozinho = ['always', 'unless-stopped'].includes((info.HostConfig.RestartPolicy || {}).Name) && !!(anterior && anterior.ligado);
  return {
    nome, imagem: img,
    app: rotulos['painel.app'] || '', compose: rotulos['com.docker.compose.project'] || '',
    // o que a pessoa escolheu pelo NervOS; sem escolha, como estava
    ligado: lembrado ? lembrado === 'ligado' : info.State.Running || voltaSozinho,
    criado: info.Created,
    redes: redeExtra ? redes.map(([n, r]) => ({ nome: n, aliases: (r.Aliases || []).filter(a => a !== info.Id.slice(0, 12)) })).filter(r => !REDES_PADRAO.has(r.nome)) : [],
    opcoes: { config: cfg, hostConfig, networking }
  };
};

// ---- atualiza a memoria com os containers que existem agora (nunca apaga quem sumiu) ----
// assinatura de cada container na ultima vez: sem mudanca, nao inspeciona de novo (eram 2 consultas ao Docker
// por container a cada minuto). A configuracao so muda recriando (id novo); estado, imagem e redes mudam sem recriar
const vistos = new Map();   // nome -> assinatura
const assinatura = (c, lembrado) => [c.Id, c.State, c.ImageID, Object.keys((c.NetworkSettings && c.NetworkSettings.Networks) || {}).sort().join(','), lembrado || ''].join('|');
let rodando = null;
const lembrar = () => rodando || (rodando = (async () => {
  try {
    const lista = await docker.listContainers({ all: true });   // Docker fechado: lanca e nao mexe em nada
    const atual = ler(), novo = { ...atual }, lembrados = estados.ler();
    for (const n of vistos.keys()) if (!lista.some(c => c.Names[0].slice(1) === n)) vistos.delete(n);
    for (const c of lista) {
      const nome = c.Names[0].slice(1);
      if (ignorar(nome, c.Labels || {})) continue;
      const a = assinatura(c, lembrados[nome]);
      if (atual[nome] && !atual[nome].esquecido && vistos.get(nome) === a) continue;
      try {
        const e = await entrada(await docker.getContainer(c.Id).inspect(), atual[nome]);
        const { lembradoEm, ...antes } = atual[nome] || {};
        novo[nome] = JSON.stringify(antes) === JSON.stringify(e) ? atual[nome] : { ...e, lembradoEm: new Date().toISOString() };
        vistos.set(nome, a);
      } catch { }   // container sumiu entre listar e inspecionar
    }
    if (JSON.stringify(novo) !== JSON.stringify(atual)) store.gravar(novo);
    return lista;
  } finally { rodando = null; }
})());
let timer = null;
const lembrarLogo = () => { clearTimeout(timer); timer = setTimeout(() => lembrar().catch(() => { }), 3000); timer.unref(); };
const iniciar = () => {
  setTimeout(() => lembrar().catch(() => { }), 15000).unref();
  setInterval(() => lembrar().catch(() => { }), 60 * 1000).unref();
};

// tirado pelo NervOS (desinstalar, remover): sai da memoria e nao aparece para reinstalar
const esquecer = nomes => {
  nomes = [].concat(nomes).filter(Boolean);
  if (nomes.some(n => n in ler())) store.atualizar(d => { for (const n of nomes) delete d[n]; });
};
// "Esquecer" da Loja: marca, para nao voltar tambem pela sugestao do registro de atividades.
// Se um container com esse nome for criado de novo, a marca e trocada pela configuracao nova.
const marcarEsquecido = nome => store.atualizar(d => { d[nome] = { nome, esquecido: true, em: new Date().toISOString() }; });

// os que estao na memoria e nao existem no Docker (lista = listContainers)
const faltando = lista => {
  const existe = new Set(lista.map(c => c.Names[0].slice(1)));
  return Object.values(ler()).filter(e => !e.esquecido && !existe.has(e.nome));
};

module.exports = { ler, lembrar, lembrarLogo, iniciar, esquecer, marcarEsquecido, faltando, ignorar };
