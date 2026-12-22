// Atualizacoes em tempo real (Server-Sent Events, nativo do navegador): substitui o "perguntar a cada 4 s".
// /api/eventos avisa o painel: "stats" (a cada 3 s), "containers" e "projetos" (quando algo liga, para ou muda)
// e "historico" (ponto novo nos graficos). Os avisos nao levam dados de apps: o painel busca nas rotas normais,
// que ja filtram pelo perfil. Os logs ao vivo usam o mesmo canal (abrir), um por janela de logs.
const auth = require('./auth');
const { docker } = require('./docker');
const apps = require('./apps');

const canais = new Set();

// abre a resposta SSE e devolve o canal: .enviar(tipo, dados), .fechar(), .aoFechar(fn)
// conferir(user): chamado a cada 25 s; se retornar false (perdeu a permissao) o canal fecha
const abrir = (req, res, conferir) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n');
  const fechar = [];
  const canal = {
    user: req.user, token: req.user.token, conferir, painel: false, fechado: false,
    enviar: (tipo, dados) => {
      if (canal.fechado) return;
      // navegador sem dar conta (conexao lenta, aba congelada): fecha em vez de acumular na memoria; o EventSource reconecta
      if (res.writableLength > 4 * 1024 * 1024) return canal.fechar();
      res.write(`event: ${tipo}\ndata: ${JSON.stringify(dados ?? null)}\n\n`);
    },
    aoFechar: fn => fechar.push(fn),
    fechar: () => {
      if (canal.fechado) return;
      canal.fechado = true; canais.delete(canal);
      for (const fn of fechar) { try { fn(); } catch { } }
      try { res.end(); } catch { }
    },
    res
  };
  canais.add(canal);
  req.on('close', canal.fechar);
  return canal;
};

// a cada 25 s: comentario para a conexao nao cair por inatividade e confere se a sessao continua valida
// (saiu, senha trocada, conta desativada ou perfil mudou: o canal fecha)
setInterval(() => {
  for (const c of canais) {
    try {
      c.user = auth.usuarioDoToken(c.token);
      if (c.user.trocarSenha || (c.conferir && !c.conferir(c.user))) throw 0;
      c.res.write(': ping\n\n');
    } catch { c.fechar(); }
  }
}, 25000).unref();

const PERMISSAO = { stats: 'monitor.ver', historico: 'monitor.ver', containers: 'containers.ver', projetos: 'projetos.ver' };
const temOuvinte = tipo => [...canais].some(c => c.painel && c.user.permissoes.has(PERMISSAO[tipo]));
const emitir = (tipo, dados) => { for (const c of canais) if (c.painel && c.user.permissoes.has(PERMISSAO[tipo])) c.enviar(tipo, dados ?? {}); };
// varios eventos seguidos (ex.: Docker parando 5 containers) viram um aviso so
const timers = {};
const avisar = tipo => { clearTimeout(timers[tipo]); timers[tipo] = setTimeout(() => emitir(tipo), 400); timers[tipo].unref(); };

// ---- eventos do Docker: so fica ligado enquanto alguem esta com o painel aberto ----
let fluxoDocker = null, tentando = null;
const vigiarDocker = async () => {
  if (fluxoDocker || tentando || !temOuvinte('containers')) return;
  tentando = (async () => {
    try {
      fluxoDocker = await docker.getEvents({ filters: { type: ['container'] } });
      fluxoDocker.on('data', () => avisar('containers'));
      const fim = () => { fluxoDocker = null; avisar('containers'); setTimeout(vigiarDocker, 10000).unref(); };   // Docker fechou: tenta de novo
      fluxoDocker.on('end', fim); fluxoDocker.on('error', fim);
    } catch { setTimeout(vigiarDocker, 15000).unref(); }   // Docker fechado: tenta a cada 15 s enquanto houver ouvinte
    tentando = null;
  })();
};
// ninguem olhando: solta a conexao com o Docker
setInterval(() => { if (fluxoDocker && !temOuvinte('containers')) { try { fluxoDocker.destroy(); } catch { } fluxoDocker = null; } }, 60000).unref();

apps.aoMudar(() => avisar('projetos'));

// rota /api/eventos (qualquer usuario logado; cada aviso so vai para quem tem a permissao dele)
const painel = (req, res) => {
  const canal = abrir(req, res);
  canal.painel = true;
  canal.enviar('pronto', {});
  vigiarDocker();
};

module.exports = { abrir, painel, emitir, avisar, temOuvinte };
