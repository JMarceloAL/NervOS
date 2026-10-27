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

// ---- o Docker esta instalado? esta rodando? ----
const exeDesktop = () => {
  return null; // No Linux não usamos o executável do Docker Desktop, mas sim o daemon via socket.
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

// abre o Docker
const abrir = async () => {
  const s = await status(true);
  if (s.rodando || Date.now() - pedidoAbrirEm < 60 * 1000) return s;   // outra pessoa acabou de pedir para abrir
  throw Object.assign(new Error(s.instalado ? 'No Linux o NervOS não inicia o Docker sozinho. Por favor, inicie o daemon do Docker no servidor.' : 'Docker não está instalado neste computador'), { status: 400 });
};

// mensagem amigavel quando o Docker nao responde: diz se falta instalar, permissao ou so abrir
const ehErroConexao = e => /ENOENT|ECONNREFUSED|ECONNRESET|EACCES|docker_engine|pipe|socket hang up|tempo esgotado/i.test(e && e.message || '');
const traduzirErro = e => {
  if (!ehErroConexao(e)) return e;
  if (/EACCES/i.test(e && e.message || '')) {
    return Object.assign(new Error('Sem permissão para acessar o Docker (/var/run/docker.sock). Adicione seu usuário ao grupo docker: sudo usermod -aG docker $USER && newgrp docker'), { status: 500, extra: { docker: 'permissao' } });
  }
  status(true).catch(() => { });   // atualiza o status para a proxima vez
  const ausente = ultimo && !ultimo.instalado;
  return Object.assign(new Error(ausente ? 'Docker não está instalado neste computador' : ultimo && ultimo.abrindo
    ? 'O Docker está abrindo. Aguarde alguns segundos.' : 'Docker não está rodando. Inicie o serviço do Docker no servidor.'),
  { status: 503, extra: { docker: ausente ? 'ausente' : 'parado' } });
};

// No Linux, o path local é mapeado diretamente para o Docker
const dockerPath = p => p;
const pastaWindows = p => p;

status().catch(() => { });   // ja sabe a situacao do Docker quando o painel abrir

module.exports = { docker, puxarImagem, traduzirErro, dockerPath, pastaWindows, status, abrir };
