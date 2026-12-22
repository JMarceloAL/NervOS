// Terminal dos containers: WebSocket /api/containers/:id/terminal?token=... ligado a um "docker exec" com TTY.
// /api/sistema/terminal (PowerShell/cmd do Windows) fica em src/terminal-sistema.js.
// Mensagens em JSON. Do painel: { t: 'entrada', d } e { t: 'tamanho', l, a }. Para o painel: { t: 'saida' | 'erro' | 'fim', d }.
const { StringDecoder } = require('string_decoder');
const auth = require('./auth');
const ws = require('./ws');
const { docker, traduzirErro } = require('./docker');
const atividades = require('./atividades');

const ROTA = /^\/api\/containers\/([a-zA-Z0-9_.-]+)\/terminal$/;
const ROTA_SISTEMA = '/api/sistema/terminal';
const MAX_POR_USUARIO = 8;
const abertos = new Map();   // usuario -> quantos terminais
// usa bash se a imagem tiver; senao sh (imagens minimas como alpine)
const SHELL = ['/bin/sh', '-c', 'if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi'];
const entre = (v, min, max) => Math.min(max, Math.max(min, Math.floor(Number(v)) || min));

// retorna false se o pedido de upgrade nao e do terminal (o servidor descarta a conexao)
const conectar = async (req, socket) => {
  const url = new URL(req.url, 'http://nervos');
  const m = url.pathname.match(ROTA), sistema = url.pathname === ROTA_SISTEMA;
  if (!m && !sistema) return false;
  // outra pagina abrindo o terminal pelo navegador de quem esta logado: so aceita a propria origem
  let origemOk = true;
  try { origemOk = !req.headers.origin || new URL(req.headers.origin).host === req.headers.host; } catch { origemOk = false; }
  if (!origemOk) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return true; }

  const c = ws.aceitar(req, socket);
  if (!c) return true;
  if (sistema) { require('./terminal-sistema').conectar(c, url); return true; }
  let saiu = false;   // o navegador pode fechar enquanto o exec ainda esta abrindo
  c.once('fechar', () => { saiu = true; });
  const mandar = (t, d) => c.enviar(JSON.stringify({ t, d }));
  const falhar = msg => { mandar('erro', msg); c.fechar(4000, 'erro'); };
  const token = url.searchParams.get('token') || '';
  let user;
  try { user = auth.usuarioDoToken(token); } catch (e) { return falhar(e.message); }
  if (user.trocarSenha) return falhar('Troque a sua senha para continuar');
  if (!user.permissoes.has('containers.terminal')) return falhar('Seu perfil não tem permissão para abrir o terminal');
  if ((abertos.get(user.usuario) || 0) >= MAX_POR_USUARIO) return falhar(`Você já tem ${MAX_POR_USUARIO} terminais abertos. Feche algum antes.`);

  let nome, exec, fluxo;
  try {
    const cont = docker.getContainer(m[1]);
    const info = await cont.inspect();
    nome = info.Name.replace(/^\//, '');
    if (!auth.podeApp(user, 'container', nome)) return falhar('Seu perfil não tem acesso a este container');
    if (!info.State.Running) return falhar('O container está parado. Inicie ele para abrir o terminal.');
    exec = await cont.exec({ Cmd: SHELL, AttachStdin: true, AttachStdout: true, AttachStderr: true, Tty: true, Env: ['TERM=xterm'] });
    fluxo = await exec.start({ hijack: true, stdin: true, Tty: true });
  } catch (e) { return falhar(e.statusCode === 404 ? 'Container não encontrado' : traduzirErro(e).message); }
  if (saiu) { try { fluxo.end(); } catch { } return true; }

  abertos.set(user.usuario, (abertos.get(user.usuario) || 0) + 1);
  atividades.registrar(user.usuario, 'containers', `abriu o terminal do container ${nome}`);
  const dec = new StringDecoder('utf8');   // um caractere acentuado pode vir dividido em dois pedacos
  fluxo.on('data', d => { mandar('saida', dec.write(d)); c.segurar(fluxo); });   // saida enorme: espera o navegador
  fluxo.on('end', () => { mandar('fim', 'O terminal foi encerrado (o shell saiu).'); c.fechar(); });
  fluxo.on('error', () => c.fechar());
  c.on('mensagem', txt => {
    let msg;
    try { msg = JSON.parse(txt); } catch { return; }
    if (msg.t === 'entrada' && typeof msg.d === 'string') fluxo.write(msg.d);
    else if (msg.t === 'tamanho') exec.resize({ w: entre(msg.l, 20, 400), h: entre(msg.a, 5, 200) }).catch(() => { });
  });
  // a cada 30 s: se a sessao acabou (saiu, senha trocada, conta desativada) ou perdeu a permissao, fecha
  const vigia = setInterval(() => {
    try {
      const u = auth.usuarioDoToken(token);
      if (u.trocarSenha || !u.permissoes.has('containers.terminal') || !auth.podeApp(u, 'container', nome)) throw 0;
    } catch { mandar('fim', 'Sessão encerrada ou permissão removida.'); c.fechar(4001, 'sem acesso'); }
  }, 30000);
  c.on('fechar', () => {
    clearInterval(vigia);
    abertos.set(user.usuario, Math.max(0, (abertos.get(user.usuario) || 1) - 1));
    try { fluxo.end(); } catch { }   // fecha a entrada: o shell recebe fim de arquivo e sai
    setTimeout(() => { try { fluxo.destroy(); } catch { } }, 2000).unref();
  });
  return true;
};

module.exports = { conectar };
