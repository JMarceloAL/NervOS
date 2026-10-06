// Terminal do Windows (PowerShell ou Prompt de Comando) pelo painel: WebSocket /api/sistema/terminal?token=...&shell=...
// Da controle total do servidor, entao: so o perfil Administrador, e pede a senha de novo ao abrir
// (um token roubado sozinho nao abre). Sem TTY (o Windows nao tem sem dependencia nativa): modo linha.
// Mensagens do painel: { t: 'senha', d }, { t: 'entrada', d }. Para o painel: { t: 'senha' | 'senha-errada' | 'pronto' | 'saida' | 'erro' | 'fim', d }.
const os = require('os');
const { spawn, execFileSync } = require('child_process');
const { StringDecoder } = require('string_decoder');
const auth = require('./auth');
const atividades = require('./atividades');

const ehWindows = process.platform === 'win32';
// eco: o shell nao repete o comando digitado (sem TTY), entao o NervOS mostra ele depois do prompt
const SHELLS = ehWindows ? {
  powershell: {
    nome: 'PowerShell', bin: 'powershell.exe', eco: true, fimLinha: '\n',
    args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-InputFormat', 'Text', '-OutputFormat', 'Text', '-Command', '-'],
    // acentos certos na saida e sem a barra de progresso (que vira lixo sem console)
    inicio: '[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::InputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"\n',
    prompt: 'Write-Host -NoNewline ("PS " + (Get-Location).Path + "> ")\n'
  },
  cmd: { nome: 'Prompt de Comando', bin: 'cmd.exe', args: ['/K', 'chcp 65001 >nul'], eco: false, fimLinha: '\r\n', inicio: '', prompt: '' }
} : {
  sh: { nome: 'sh', bin: 'sh', args: ['-i'], eco: true, fimLinha: '\n', inicio: '', prompt: '' }   // para testar fora do Windows
};
const PADRAO = ehWindows ? 'powershell' : 'sh';
const MAX_TENTATIVAS = 3, ESPERA_SENHA = 60 * 1000, MAX_POR_USUARIO = 2;
const abertos = new Map();   // usuario -> quantos terminais do sistema
const vivos = new Set();     // processos de shell rodando (encerrados ao fechar o NervOS)

const matarArvore = p => {
  if (!p || p.exitCode !== null) return;
  if (ehWindows && p.pid) { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { } }
  try { p.kill('SIGKILL'); } catch { }
};
const encerrarTodos = () => { for (const p of vivos) matarArvore(p); };
const ehAdmin = u => !!u.perfil && u.perfil.id === auth.ADMIN;

// c = conexao WebSocket ja aceita (src/ws.js); url = endereco pedido
const conectar = (c, url) => {
  const mandar = (t, d) => c.enviar(JSON.stringify({ t, d }));
  const falhar = msg => { mandar('erro', msg); c.fechar(4000, 'erro'); };
  const token = url.searchParams.get('token') || '';
  const chave = url.searchParams.get('shell') || PADRAO;
  const shell = SHELLS[chave];
  let user;
  try { user = auth.usuarioDoToken(token); } catch (e) { return falhar(e.message); }
  if (user.trocarSenha) return falhar('Troque a sua senha para continuar');
  if (!ehAdmin(user)) return falhar('O terminal do Windows é só para o perfil Administrador');
  if (!shell) return falhar('Shell inválido');
  if ((abertos.get(user.usuario) || 0) >= MAX_POR_USUARIO) return falhar(`Você já tem ${MAX_POR_USUARIO} terminais do Windows abertos. Feche algum antes.`);
  abertos.set(user.usuario, (abertos.get(user.usuario) || 0) + 1);

  let proc = null, fechado = false, tentativas = 0;
  const iniciarShell = () => {
    const p = proc = spawn(shell.bin, shell.args, { cwd: os.homedir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    vivos.add(p);
    const out = new StringDecoder('utf8'), err = new StringDecoder('utf8');
    p.stdout.on('data', d => mandar('saida', out.write(d)));
    p.stderr.on('data', d => mandar('saida', err.write(d)));
    p.stdin.on('error', () => { });
    p.on('error', e => { vivos.delete(p); if (proc === p) falhar(`Não foi possível abrir o ${shell.nome}: ${e.message}`); });
    p.on('exit', () => { vivos.delete(p); if (proc === p && !fechado) { mandar('fim', `O ${shell.nome} foi encerrado.`); c.fechar(); } });
    if (shell.inicio) p.stdin.write(shell.inicio);
    if (shell.prompt) p.stdin.write(shell.prompt);
  };

  // 1o passo: confirmar a senha (com tempo limite)
  mandar('senha', `Confirme a sua senha para abrir o ${shell.nome} do servidor`);
  const prazo = setTimeout(() => falhar('Tempo esgotado para confirmar a senha'), ESPERA_SENHA);
  c.on('mensagem', txt => {
    let m;
    try { m = JSON.parse(txt); } catch { return; }
    if (m.t === 'senha' && !proc) {
      const u = auth.store.ler().usuarios.find(x => x.usuario === user.usuario);
      if (u && auth.conferirSenha(String(m.d || ''), u.hash)) {
        clearTimeout(prazo);
        atividades.registrar(user.usuario, 'sistema', `abriu o terminal do Windows (${shell.nome})`);
        mandar('pronto', shell.nome);
        return iniciarShell();
      }
      tentativas++;
      atividades.registrar(user.usuario, 'sistema', `errou a senha ao abrir o terminal do Windows (${shell.nome})`, false);
      if (tentativas >= MAX_TENTATIVAS) return falhar('Senha incorreta. Conexão encerrada.');
      return mandar('senha-errada', `Senha incorreta (${MAX_TENTATIVAS - tentativas} tentativa(s) restante(s))`);
    }
    if (m.t !== 'entrada' || typeof m.d !== 'string' || !proc) return;
    // Ctrl+C: sem console nao da para interromper so o comando; encerra o shell e abre outro
    if (m.d.includes('\x03')) {
      const velho = proc; proc = null; matarArvore(velho);
      mandar('saida', `\n[NervOS] comando interrompido: o ${shell.nome} foi reaberto (a pasta atual volta para o início)\n`);
      return iniciarShell();
    }
    for (const linha of m.d.replace(/[\t\x04]/g, '').split('\r').slice(0, -1)) {
      if (shell.eco) mandar('saida', linha + '\n');
      proc.stdin.write(linha + shell.fimLinha + shell.prompt);
    }
  });
  // a cada 30 s: sessao encerrada ou deixou de ser Administrador -> fecha
  const vigia = setInterval(() => {
    try { const u = auth.usuarioDoToken(token); if (u.trocarSenha || !ehAdmin(u)) throw 0; }
    catch { mandar('fim', 'Sessão encerrada ou permissão removida.'); c.fechar(4001, 'sem acesso'); }
  }, 30000);
  c.on('fechar', () => {
    fechado = true;
    clearTimeout(prazo); clearInterval(vigia);
    abertos.set(user.usuario, Math.max(0, (abertos.get(user.usuario) || 1) - 1));
    if (proc) { matarArvore(proc); atividades.registrar(user.usuario, 'sistema', `fechou o terminal do Windows (${shell.nome})`); }
  });
};

const shells = () => Object.entries(SHELLS).map(([id, s]) => ({ id, nome: s.nome }));

module.exports = { conectar, encerrarTodos, shells };
