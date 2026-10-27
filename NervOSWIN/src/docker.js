// Conexao com o Docker Desktop (pipe padrao do Windows)
const fs = require('fs'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const Docker = require('dockerode');

const docker = new Docker();
const DOWNLOAD = 'https://www.docker.com/products/docker-desktop/';

// baixa a imagem e espera terminar; aoProgredir(0..100) recebe o andamento do download
const puxarImagem = (imagem, aoProgredir) => new Promise((ok, no) => {
  const camadas = {};   // id da camada -> fracao concluida (download vale 70%, extracao 30%)
  const progresso = ev => {
    if (!ev.id || !aoProgredir) return;
    const d = ev.progressDetail || {}, f = d.total ? Math.min(1, d.current / d.total) : 0;
    if (/^Downloading/.test(ev.status)) camadas[ev.id] = 0.7 * f;
    else if (/^Extracting/.test(ev.status)) camadas[ev.id] = 0.7 + 0.3 * f;
    else if (/complete|Already exists/i.test(ev.status)) camadas[ev.id] = 1;
    else if (!(ev.id in camadas)) camadas[ev.id] = 0;
    const v = Object.values(camadas);
    if (v.length) aoProgredir(Math.round(100 * v.reduce((s, x) => s + x, 0) / v.length));
  };
  docker.pull(imagem, (e, st) => e ? no(e) : docker.modem.followProgress(st, e2 => e2 ? no(e2) : ok(), progresso));
});

// ---- o Docker Desktop esta instalado? esta rodando? ----
// onde o Docker Desktop costuma ficar (DOCKER_DESKTOP_EXE substitui, util para testes ou instalacao diferente)
const exeDesktop = () => {
  if (process.env.DOCKER_DESKTOP_EXE) return fs.existsSync(process.env.DOCKER_DESKTOP_EXE) ? process.env.DOCKER_DESKTOP_EXE : null;
  if (process.platform !== 'win32') return null;
  const bases = [process.env.ProgramW6432, process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  for (const b of bases) { const f = path.join(b, 'Docker', 'Docker', 'Docker Desktop.exe'); if (fs.existsSync(f)) return f; }
  return null;
};
const cliInstalado = () => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', ['docker'], { stdio: 'ignore', windowsHide: true, timeout: 3000 }); return true; } catch { return false; }
};
// DOCKER_HOST apontando para um socket que existe tambem conta como instalado (ex.: Podman, Docker remoto)
const hostConfigurado = () => {
  const h = process.env.DOCKER_HOST || '';
  if (h.startsWith('unix://')) return fs.existsSync(h.slice(7));
  return /^(tcp|npipe|ssh):/.test(h);
};

let ultimo = null, cacheEm = 0, pedidoAbrirEm = 0;
const status = async (forcar) => {
  if (!forcar && ultimo && Date.now() - cacheEm < 3000) return ultimo;
  let rodando = false, versao = null;
  try {
    const v = await Promise.race([docker.version(), new Promise((_, no) => setTimeout(() => no(new Error('tempo esgotado')), 4000))]);
    rodando = true; versao = v.Version || null;
  } catch { }
  if (rodando) pedidoAbrirEm = 0;
  const exe = exeDesktop();
  const instalado = rodando || !!exe || hostConfigurado() || cliInstalado();
  const abrindo = !rodando && pedidoAbrirEm > 0 && Date.now() - pedidoAbrirEm < 3 * 60 * 1000;   // da ate 3 min para abrir
  ultimo = { instalado, rodando, abrindo, versao, podeAbrir: !rodando && !!exe, download: DOWNLOAD };
  cacheEm = Date.now();
  return ultimo;
};

// abre o Docker Desktop (no Windows ele demora ~30 s a 1 min para aceitar comandos)
const abrir = async () => {
  const s = await status(true);
  if (s.rodando || Date.now() - pedidoAbrirEm < 60 * 1000) return s;   // outra pessoa acabou de pedir para abrir
  const exe = exeDesktop();
  if (!exe) throw Object.assign(new Error(s.instalado ? 'Não encontrei o Docker Desktop para abrir. Abra ele manualmente no servidor.' : 'Docker Desktop não está instalado neste computador'), { status: 400 });
  const p = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false });
  p.on('error', e => console.error('[NervOS] falha ao abrir o Docker Desktop:', e.message));
  p.unref();
  pedidoAbrirEm = Date.now();
  console.log('[NervOS] abrindo o Docker Desktop:', exe);
  return status(true);
};

// mensagem amigavel quando o Docker nao responde: diz se falta instalar ou so abrir
const ehErroConexao = e => /ENOENT|ECONNREFUSED|ECONNRESET|docker_engine|pipe|socket hang up|tempo esgotado/i.test(e && e.message || '');
const traduzirErro = e => {
  if (!ehErroConexao(e)) return e;
  status(true).catch(() => { });   // atualiza o status para a proxima vez
  const ausente = ultimo && !ultimo.instalado;
  return Object.assign(new Error(ausente ? 'Docker Desktop não está instalado neste computador' : ultimo && ultimo.abrindo
    ? 'O Docker Desktop está abrindo. Aguarde alguns segundos.' : 'Docker Desktop não está rodando. Abra o Docker Desktop para continuar.'),
  { status: 503, extra: { docker: ausente ? 'ausente' : 'parado' } });
};

// C:\pasta -> caminho que o Docker Desktop entende para montar pastas do Windows
const dockerPath = p => p.replace(/^([A-Za-z]):[\\/]/, (m, d) => `/run/desktop/mnt/host/${d.toLowerCase()}/`).replace(/\\/g, '/');
// o caminho inverso: /run/desktop/mnt/host/d/Filmes (como o Docker Desktop guarda) -> D:\Filmes
const pastaWindows = p => { const m = /^\/(?:run\/desktop\/mnt\/host|host_mnt)\/([a-z])(\/.*)?$/i.exec(p); return m ? `${m[1].toUpperCase()}:${(m[2] || '/').replace(/\//g, '\\')}` : p; };

status().catch(() => { });   // ja sabe a situacao do Docker quando o painel abrir

module.exports = { docker, puxarImagem, traduzirErro, dockerPath, pastaWindows, status, abrir };
