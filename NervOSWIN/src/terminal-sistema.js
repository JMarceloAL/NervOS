// Terminal do Windows (PowerShell ou Prompt de Comando) pelo painel: WebSocket /api/sistema/terminal?token=...&shell=...
// Sem TTY (o Windows nao tem sem dependencia nativa): cada comando roda como um processo novo, e o NervOS
// guarda a pasta atual entre um comando e o seguinte (por isso "cd" funciona normalmente).
// Continua pedindo a senha de novo ao abrir: da controle total do servidor, mesmo para quem recebeu so a
// permissao "sistema.terminal" (sem ser Administrador).
// Do painel: { t: 'senha', d }, { t: 'entrada', d }, { t: 'completar', d }. ?pasta=... abre numa pasta (ex.: "Duplicar").
// Para o painel: { t: 'senha' | 'senha-errada' | 'pronto' | 'saida' | 'erro' | 'fim' | 'completar' | 'pasta', d }.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');
const { StringDecoder } = require('string_decoder');
const auth = require('./auth');
const atividades = require('./atividades');
const config = require('./config');

const ehWindows = process.platform === 'win32';
const SHELLS = ehWindows
  ? { powershell: { nome: 'PowerShell', bin: 'powershell.exe' }, cmd: { nome: 'Prompt de Comando', bin: 'cmd.exe' } }
  : { sh: { nome: 'sh', bin: 'sh' } };   // para testar fora do Windows
const PADRAO = ehWindows ? 'powershell' : 'sh';
const MAX_TENTATIVAS = 3, ESPERA_SENHA = 60 * 1000, MAX_POR_USUARIO = 6;
const abertos = new Map();   // usuario -> quantos terminais do sistema
const vivos = new Set();     // processos rodando agora (encerrados ao fechar o NervOS)
// marcador interno pra descobrir a pasta atual depois do comando (\x1d = separador de grupo, nunca aparece em uso
// normal; evita NUL de propósito porque embutido numa string de argumento de linha de comando no Windows corta o resto)
const SENT = '\x1dNERVOSCWD\x1d';

const matarArvore = p => {
  if (!p || p.exitCode !== null) return;
  if (ehWindows && p.pid) { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { } }
  try { p.kill('SIGKILL'); } catch { }
};
const encerrarTodos = () => { for (const p of vivos) matarArvore(p); };

// PATH atual do Windows: o NervOS fica com o PATH de quando a janela do iniciar.bat abriu (reiniciar reaproveita),
// entao programas instalados depois (git, python...) nao seriam achados. Le de novo do registro, como uma janela
// nova do PowerShell faria; cache curto, atualizado em segundo plano para nao atrasar o comando.
let pathAtual = null, pathEm = 0, lendoPath = false;
const atualizarPath = () => {
  if (!ehWindows || lendoPath || Date.now() - pathEm < 30000) return;
  lendoPath = true;
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;[Environment]::GetEnvironmentVariable('Path','Machine');[Environment]::GetEnvironmentVariable('Path','User')";
  execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', script], { windowsHide: true, timeout: 15000 }, (e, out) => {
    lendoPath = false;
    if (e) return;
    const vistos = new Set(), lista = [];
    for (const p of (String(out) + ';' + (process.env.PATH || '')).split(/[;\r\n]+/).map(s => s.trim()).filter(Boolean)) {
      const k = p.toLowerCase().replace(/\\+$/, '');
      if (!vistos.has(k)) { vistos.add(k); lista.push(p); }
    }
    pathAtual = lista.join(';'); pathEm = Date.now();
  });
};
const ambiente = () => {
  atualizarPath();
  if (!pathAtual) return process.env;
  const env = { ...process.env };
  // no Windows a chave costuma ser "Path": troca a mesma chave para nao ficar com duas
  env[Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'Path'] = pathAtual;
  return env;
};

// ---- autocompletar (Tab): 1a palavra = comandos comuns; o resto = arquivos/pastas da pasta atual ----
const COMANDOS_COMUNS = [
  'cd', 'dir', 'ls', 'pwd', 'cls', 'clear', 'echo', 'type', 'copy', 'move', 'del', 'erase', 'mkdir', 'md', 'rmdir', 'rd',
  'ren', 'rename', 'where', 'whoami', 'hostname', 'tasklist', 'taskkill', 'ipconfig', 'ping', 'tracert', 'netstat',
  'git', 'npm', 'npx', 'node', 'docker', 'docker-compose', 'code', 'notepad', 'powershell', 'cmd', 'python', 'pip', 'curl',
  'Get-ChildItem', 'Set-Location', 'Get-Location', 'Get-Content', 'Set-Content', 'Add-Content', 'Copy-Item', 'Move-Item',
  'Remove-Item', 'Rename-Item', 'New-Item', 'Test-Path', 'Resolve-Path', 'Get-Item', 'Get-ItemProperty', 'Get-Process',
  'Stop-Process', 'Get-Service', 'Start-Service', 'Stop-Service', 'Restart-Service', 'Get-NetIPAddress', 'Get-NetTCPConnection',
  'Test-NetConnection', 'Get-Command', 'Get-Help', 'Get-Alias', 'Select-String', 'Where-Object', 'Select-Object', 'Sort-Object',
  'Measure-Object', 'Format-Table', 'Format-List', 'Out-File', 'Write-Output', 'Get-Date', 'Invoke-WebRequest', 'Invoke-RestMethod',
  'Expand-Archive', 'Compress-Archive', 'Get-Volume', 'Get-Disk', 'Get-PSDrive', 'Get-WinEvent', 'Get-ScheduledTask', 'Get-FileHash',
  'Get-ComputerInfo', 'Get-Acl', 'Clear-Host'
];
// programas do PATH (git, python, node...) para completar a 1a palavra; lista guardada por 1 min
let progs = [], progsEm = 0;
const programas = () => {
  if (Date.now() - progsEm < 60000) return progs;
  const env = ambiente(), exts = ehWindows ? ['.exe', '.cmd', '.bat', '.com', '.ps1'] : null, vistos = new Set();
  const pastas = String(env[Object.keys(env).find(k => k.toUpperCase() === 'PATH')] || '').split(path.delimiter).filter(Boolean);
  for (const p of pastas.slice(0, 60)) {
    let nomes = [];
    try { nomes = fs.readdirSync(p); } catch { continue; }
    for (const n of nomes) {
      const ext = path.extname(n).toLowerCase();
      if (exts && !exts.includes(ext)) continue;
      vistos.add(exts ? n.slice(0, -ext.length) : n);
    }
  }
  progs = [...vistos]; progsEm = Date.now();
  return progs;
};
// comandos que so recebem pasta: o Tab mostra so pastas (ex.: "cd S" + Tab -> "cd Server\")
const SO_PASTAS = new Set(['cd', 'chdir', 'set-location', 'sl', 'pushd', 'rd', 'rmdir']);
const dividir = txt => txt.match(/"[^"]*"?|'[^']*'?|\S+/g) || [];
const ordenar = l => l.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
const completar = (texto, cwd) => {
  const semEspacoNoFim = texto.replace(/\s+$/, '') === texto;
  const partes = dividir(texto);
  const atual = semEspacoNoFim ? (partes.pop() || '') : '';
  const antes = texto.slice(0, texto.length - atual.length);
  const semAspas = atual.replace(/^["']|["']$/g, '');
  const soPastas = partes.length > 0 && SO_PASTAS.has(partes[0].toLowerCase());
  const inicio = semAspas.toLowerCase();
  const comandos = partes.length === 0 && !/[\\/]/.test(semAspas) && semAspas
    ? [...COMANDOS_COMUNS.filter(c => c.toLowerCase().startsWith(inicio)), ...ordenar(programas().filter(c => c.toLowerCase().startsWith(inicio)))]
    : [];
  let itens = [];
  try {
    const base = semAspas.replace(/\//g, '\\');
    const corte = base.lastIndexOf('\\');
    const pastaDigitada = corte >= 0 ? base.slice(0, corte + 1) : '';
    const nome = (corte >= 0 ? base.slice(corte + 1) : base).toLowerCase();
    const absoluta = /^[a-zA-Z]:\\/.test(pastaDigitada) || pastaDigitada.startsWith('\\\\');
    const pastaReal = pastaDigitada ? (absoluta ? pastaDigitada : path.join(cwd, pastaDigitada)) : cwd;
    const entradas = fs.readdirSync(pastaReal, { withFileTypes: true }).filter(e => !soPastas || e.isDirectory());
    // primeiro quem comeca com o texto; se ninguem, quem tem o texto em qualquer parte do nome
    let achados = entradas.filter(e => e.name.toLowerCase().startsWith(nome));
    if (!achados.length && nome) achados = entradas.filter(e => e.name.toLowerCase().includes(nome));
    itens = ordenar(achados.map(e => {
      const v = pastaDigitada + e.name + (e.isDirectory() ? '\\' : '');
      return /\s/.test(v) ? `"${v}"` : v;   // nome com espaco vai entre aspas (funciona no PowerShell e no cmd)
    }));
  } catch { }
  return { antes, sugestoes: [...new Set([...comandos, ...itens])].slice(0, 60) };
};

// junta pedacos de saida ate achar o marcador da pasta atual (pode vir dividido entre varios "data")
const criarLeitor = (onTexto, onPasta) => {
  let pendente = '';
  return {
    escrever(txt) {
      pendente += txt;
      const i = pendente.indexOf(SENT);
      if (i === -1) {
        let seguro = pendente.length;
        for (let k = 1; k < SENT.length; k++) if (pendente.endsWith(SENT.slice(0, k))) { seguro = pendente.length - k; break; }
        if (seguro > 0) { onTexto(pendente.slice(0, seguro)); pendente = pendente.slice(seguro); }
      } else {
        if (i > 0) onTexto(pendente.slice(0, i));
        onPasta(pendente.slice(i + SENT.length).trim());
        pendente = '';
      }
    },
    finalizar() { if (pendente) { onTexto(pendente); pendente = ''; } }
  };
};
const montarScript = (chave, linha) => chave === 'cmd'
  ? `chcp 65001>nul & ${linha} & echo ${SENT}%CD%`
  : chave === 'powershell'
    ? `$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8\n${linha}\nWrite-Host -NoNewline ('${SENT}' + (Get-Location).Path)`
    : `${linha}\necho "${SENT}$(pwd)"`;   // sh (so para testar fora do Windows)
const montarArgv = (chave, script) => chave === 'cmd' ? ['/d', '/s', '/c', script]
  : chave === 'powershell' ? ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]
    : ['-c', script];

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
  if (!user.permissoes.has('sistema.terminal')) return falhar('Você não tem permissão para abrir o terminal do Windows');
  if (!shell) return falhar('Shell inválido');
  if ((abertos.get(user.usuario) || 0) >= MAX_POR_USUARIO) return falhar(`Você já tem ${MAX_POR_USUARIO} terminais do Windows abertos. Feche algum antes.`);
  abertos.set(user.usuario, (abertos.get(user.usuario) || 0) + 1);

  let cwdAtual = config.PASTA_TERMINAL;
  // pasta pedida pelo painel (ex.: duplicar um terminal): so se existir; o terminal do Windows ja tem acesso total
  const pedida = url.searchParams.get('pasta');
  try { if (pedida && path.isAbsolute(pedida) && fs.statSync(pedida).isDirectory()) cwdAtual = pedida; } catch { }
  let liberado = false, proc = null, tentativas = 0;
  // sem TTY o shell nao mostra prompt: o NervOS escreve um (logo ao abrir e ao fim de cada comando), como num terminal normal
  let ultimo = '\n';   // ultimo caractere mandado para a tela: o prompt sempre comeca numa linha nova
  const saida = t => { if (!t) return; const limpo = t.replace(/\x1b\[[0-9;]*m/g, ''); if (limpo) ultimo = limpo.slice(-1); mandar('saida', t); };
  const saidaErro = t => { if (t) saida(`\x1b[91m${t}\x1b[0m`); };   // stderr em vermelho no painel
  const prompt = () => {
    mandar('pasta', cwdAtual);
    saida((ultimo === '\n' ? '' : '\n') + (chave === 'powershell' ? `\x1b[92mPS\x1b[0m \x1b[96m${cwdAtual}\x1b[0m> ` : `\x1b[96m${cwdAtual}\x1b[0m>`));
  };
  const cabecalho = () => {
    let conta = '';
    try { conta = os.userInfo().username; } catch { }
    saida(`${shell.nome} do servidor ${os.hostname()}${conta ? ` (conta ${conta})` : ''}\nCada comando roda num processo novo; "cd" funciona normalmente. Tab completa nomes, ↑ ↓ = histórico.\n\n`);
  };

  const rodarComando = (linha) => {
    saida(linha + '\n');   // o prompt ja esta na tela: so repete o comando digitado
    const script = montarScript(chave, linha);
    const p = proc = spawn(shell.bin, montarArgv(chave, script), { cwd: cwdAtual, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: ambiente() });
    vivos.add(p);
    const out = new StringDecoder('utf8'), err = new StringDecoder('utf8');
    const leitor = criarLeitor(saida, pasta => { if (pasta) cwdAtual = pasta; });
    p.stdout.on('data', d => { leitor.escrever(out.write(d)); c.segurar(p.stdout, p.stderr); });   // saida enorme: espera o navegador
    p.stderr.on('data', d => { saidaErro(err.write(d)); c.segurar(p.stdout, p.stderr); });
    p.stdin.on('error', () => { });
    p.on('error', e => { vivos.delete(p); if (proc === p) { proc = null; saidaErro(`\n[NervOS] não foi possível rodar o comando: ${e.message}\n`); prompt(); } });
    p.on('exit', () => { vivos.delete(p); if (proc === p) { leitor.finalizar(); proc = null; prompt(); } });
  };

  // 1o passo: confirmar a senha (com tempo limite)
  mandar('senha', `Confirme a sua senha para abrir o ${shell.nome} do servidor`);
  const prazo = setTimeout(() => falhar('Tempo esgotado para confirmar a senha'), ESPERA_SENHA);
  c.on('mensagem', txt => {
    let m;
    try { m = JSON.parse(txt); } catch { return; }
    if (m.t === 'senha' && !liberado) {
      let ok;
      try { ok = auth.confirmarSenha(user.usuario, String(m.d || '')); } catch (e) { return falhar(e.message); }   // conta bloqueada por erros seguidos
      if (ok) {
        clearTimeout(prazo);
        liberado = true;
        atualizarPath();   // ja deixa o PATH pronto para o 1o comando
        atividades.registrar(user.usuario, 'sistema', `abriu o terminal do Windows (${shell.nome})`);
        mandar('pronto', shell.nome);
        cabecalho(); return prompt();
      }
      tentativas++;
      atividades.registrar(user.usuario, 'sistema', `errou a senha ao abrir o terminal do Windows (${shell.nome})`, false);
      if (tentativas >= MAX_TENTATIVAS) return falhar('Senha incorreta. Conexão encerrada.');
      return mandar('senha-errada', `Senha incorreta (${MAX_TENTATIVAS - tentativas} tentativa(s) restante(s))`);
    }
    if (!liberado) return;
    if (m.t === 'completar' && typeof m.d === 'string') return mandar('completar', completar(m.d, cwdAtual));
    if (m.t !== 'entrada' || typeof m.d !== 'string') return;
    if (m.d === '\x03') {   // Ctrl+C: interrompe so o comando atual; a pasta atual continua a mesma
      if (proc) { const velho = proc; proc = null; matarArvore(velho); saida('\n\x1b[93m[NervOS] comando interrompido\x1b[0m\n'); prompt(); }
      return;
    }
    if (m.d === '\x04') return;   // sem um processo interativo esperando entrada agora: nao faz nada
    let linha = m.d.replace(/[\r\n]+$/, '');
    // varias linhas (Shift+Enter no painel): o PowerShell roda como script; o cmd para na 1a quebra, entao junta com &
    if (chave === 'cmd' && !proc) linha = linha.split(/\r?\n/).filter(l => l.trim()).join(' & ');
    if (proc) { try { proc.stdin.write(linha + '\n'); } catch { } return; }   // comando atual ainda rodando e esperando entrada (ex.: confirmacao s/n)
    if (!linha.trim()) { saida('\n'); return prompt(); }   // Enter vazio: prompt novo, como no terminal
    atividades.registrar(user.usuario, 'sistema', `terminal (${shell.nome}): ${linha.slice(0, 200)}`);
    rodarComando(linha);
  });
  // a cada 30 s: sessao encerrada ou perdeu a permissao -> fecha
  const vigia = setInterval(() => {
    try { const u = auth.usuarioDoToken(token); if (u.trocarSenha || !u.permissoes.has('sistema.terminal')) throw 0; }
    catch { mandar('fim', 'Sessão encerrada ou permissão removida.'); c.fechar(4001, 'sem acesso'); }
  }, 30000);
  c.on('fechar', () => {
    clearTimeout(prazo); clearInterval(vigia);
    abertos.set(user.usuario, Math.max(0, (abertos.get(user.usuario) || 1) - 1));
    if (proc) matarArvore(proc);
    if (liberado) atividades.registrar(user.usuario, 'sistema', `fechou o terminal do Windows (${shell.nome})`);
  });
};

const shells = () => Object.entries(SHELLS).map(([id, s]) => ({ id, nome: s.nome }));

module.exports = { conectar, encerrarTodos, shells };
