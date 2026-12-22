// Terminal do servidor (Bash ou sh) pelo painel: WebSocket /api/sistema/terminal?token=...&shell=...
// Sem TTY (precisaria de dependencia nativa): cada comando roda como um processo novo, e o NervOS
// guarda a pasta atual entre um comando e o seguinte (por isso "cd" funciona normalmente).
// Continua pedindo a senha de novo ao abrir: da controle total do servidor, mesmo para quem recebeu so a
// permissao "sistema.terminal" (sem ser Administrador).
// Do painel: { t: 'senha', d }, { t: 'entrada', d }, { t: 'completar', d }. ?pasta=... abre numa pasta (ex.: "Duplicar").
// Para o painel: { t: 'senha' | 'senha-errada' | 'pronto' | 'saida' | 'erro' | 'fim' | 'completar' | 'pasta', d }.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');
const auth = require('./auth');
const atividades = require('./atividades');
const config = require('./config');

const SHELLS = { bash: { nome: 'Bash', bin: 'bash' }, sh: { nome: 'sh', bin: 'sh' } };
const PADRAO = 'bash';
const MAX_TENTATIVAS = 3, ESPERA_SENHA = 60 * 1000, MAX_POR_USUARIO = 6;
const abertos = new Map();   // usuario -> quantos terminais do sistema
const vivos = new Set();     // processos rodando agora (encerrados ao fechar o NervOS)
// marcador interno pra descobrir a pasta atual depois do comando (\x1d = separador de grupo, nunca aparece em uso normal)
const SENT = '\x1dNERVOSCWD\x1d';

// cada comando roda no proprio grupo de processos (detached): o -pid encerra o shell e tudo o que ele abriu
const matarArvore = p => {
  if (!p || !p.pid || p.exitCode !== null || p.signalCode !== null) return;
  try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { } }
};
const encerrarTodos = () => { for (const p of vivos) matarArvore(p); };

// ---- autocompletar (Tab): 1a palavra = comandos comuns e programas do PATH; o resto = arquivos/pastas da pasta atual ----
const COMANDOS_COMUNS = [
  'cd', 'ls', 'pwd', 'clear', 'echo', 'cat', 'less', 'head', 'tail', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'ln', 'chmod', 'chown',
  'find', 'grep', 'sed', 'awk', 'sort', 'wc', 'df', 'du', 'free', 'ps', 'kill', 'uptime', 'whoami', 'hostname', 'ip', 'ss', 'ping',
  'systemctl', 'journalctl', 'docker', 'git', 'npm', 'npx', 'node', 'python3', 'curl', 'wget', 'tar', 'unzip', 'export', 'history', 'which'
];
// programas do PATH (git, python3, node...) para completar a 1a palavra; lista guardada por 1 min
let progs = [], progsEm = 0;
const programas = () => {
  if (Date.now() - progsEm < 60000) return progs;
  const vistos = new Set();
  for (const p of String(process.env.PATH || '').split(path.delimiter).filter(Boolean).slice(0, 60)) {
    try { for (const n of fs.readdirSync(p)) vistos.add(n); } catch { }
  }
  progs = [...vistos]; progsEm = Date.now();
  return progs;
};
// comandos que so recebem pasta: o Tab mostra so pastas (ex.: "cd S" + Tab -> "cd Servidor/")
const SO_PASTAS = new Set(['cd', 'pushd', 'rmdir']);
const dividir = txt => txt.match(/"[^"]*"?|'[^']*'?|\S+/g) || [];
const ordenar = l => l.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
const ehPasta = (dir, e) => { if (!e.isSymbolicLink()) return e.isDirectory(); try { return fs.statSync(path.join(dir, e.name)).isDirectory(); } catch { return false; } };
// nome com espaco ou simbolo do shell vai entre aspas simples (nada dentro delas e interpretado); o ~ nao vale entre aspas
const citar = v => /[\s'"\\$`!&|;<>()*?[\]{}#]/.test(v) ? `'${v.replace(/^~(?=\/)/, os.homedir()).replace(/'/g, `'\\''`)}'` : v;
const completar = (texto, cwd) => {
  const semEspacoNoFim = texto.replace(/\s+$/, '') === texto;
  const partes = dividir(texto);
  const atual = semEspacoNoFim ? (partes.pop() || '') : '';
  const antes = texto.slice(0, texto.length - atual.length);
  const semAspas = atual.replace(/^["']|["']$/g, '');
  const soPastas = partes.length > 0 && SO_PASTAS.has(partes[0]);
  const comandos = partes.length === 0 && !semAspas.includes('/') && semAspas
    ? [...COMANDOS_COMUNS.filter(c => c.startsWith(semAspas)), ...ordenar(programas().filter(c => c.startsWith(semAspas)))]
    : [];
  let itens = [];
  try {
    const corte = semAspas.lastIndexOf('/');
    const pastaDigitada = semAspas.slice(0, corte + 1), nome = semAspas.slice(corte + 1).toLowerCase();
    const pastaReal = path.resolve(cwd, pastaDigitada.replace(/^~(?=\/)/, os.homedir()));
    const entradas = fs.readdirSync(pastaReal, { withFileTypes: true })
      .filter(e => (nome.startsWith('.') || !e.name.startsWith('.')) && (!soPastas || ehPasta(pastaReal, e)));   // ocultos so se a pessoa digitou o ponto
    // primeiro quem comeca com o texto; se ninguem, quem tem o texto em qualquer parte do nome
    let achados = entradas.filter(e => e.name.toLowerCase().startsWith(nome));
    if (!achados.length && nome) achados = entradas.filter(e => e.name.toLowerCase().includes(nome));
    itens = ordenar(achados.map(e => pastaDigitada + e.name + (ehPasta(pastaReal, e) ? '/' : ''))).map(citar);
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
// o trap escreve a pasta atual quando o shell termina, mesmo se o comando tiver "exit"
const montarScript = linha => `trap 'printf "%s%s" "${SENT}" "$PWD"' EXIT\n${linha}\n`;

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
  if (!user.permissoes.has('sistema.terminal')) return falhar('Você não tem permissão para abrir o terminal do servidor');
  if (!shell) return falhar('Shell inválido');
  if ((abertos.get(user.usuario) || 0) >= MAX_POR_USUARIO) return falhar(`Você já tem ${MAX_POR_USUARIO} terminais do servidor abertos. Feche algum antes.`);
  abertos.set(user.usuario, (abertos.get(user.usuario) || 0) + 1);

  let cwdAtual = config.PASTA_TERMINAL;
  // pasta pedida pelo painel (ex.: duplicar um terminal): so se existir; este terminal ja tem acesso total
  const pedida = url.searchParams.get('pasta');
  try { if (pedida && path.isAbsolute(pedida) && fs.statSync(pedida).isDirectory()) cwdAtual = pedida; } catch { }
  let liberado = false, proc = null, tentativas = 0;
  // sem TTY o shell nao mostra prompt: o NervOS escreve um (logo ao abrir e ao fim de cada comando), como num terminal normal
  let ultimo = '\n';   // ultimo caractere mandado para a tela: o prompt sempre comeca numa linha nova
  const saida = t => { if (!t) return; const limpo = t.replace(/\x1b\[[0-9;]*m/g, ''); if (limpo) ultimo = limpo.slice(-1); mandar('saida', t); };
  const saidaErro = t => { if (t) saida(`\x1b[91m${t}\x1b[0m`); };   // stderr em vermelho no painel
  let conta = '';
  try { conta = os.userInfo().username; } catch { }
  const casa = p => p === os.homedir() ? '~' : p.startsWith(os.homedir() + '/') ? '~' + p.slice(os.homedir().length) : p;
  const prompt = () => {
    mandar('pasta', cwdAtual);
    saida((ultimo === '\n' ? '' : '\n') + `\x1b[92m${conta}@${os.hostname()}\x1b[0m:\x1b[96m${casa(cwdAtual)}\x1b[0m${conta === 'root' ? '#' : '$'} `);
  };
  const cabecalho = () => {
    saida(`${shell.nome} do servidor ${os.hostname()}${conta ? ` (conta ${conta})` : ''}\nCada comando roda num processo novo; "cd" funciona normalmente. Tab completa nomes, ↑ ↓ = histórico.\n\n`);
  };

  const rodarComando = (linha) => {
    saida(linha + '\n');   // o prompt ja esta na tela: so repete o comando digitado
    const p = proc = spawn(shell.bin, ['-c', montarScript(linha)], { cwd: cwdAtual, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    vivos.add(p);
    const out = new StringDecoder('utf8'), err = new StringDecoder('utf8');
    const leitor = criarLeitor(saida, pasta => { if (pasta) cwdAtual = pasta; });
    p.stdout.on('data', d => { leitor.escrever(out.write(d)); c.segurar(p.stdout, p.stderr); });   // saida enorme: espera o navegador
    p.stderr.on('data', d => { saidaErro(err.write(d)); c.segurar(p.stdout, p.stderr); });
    p.stdin.on('error', () => { });
    p.on('error', e => { vivos.delete(p); if (proc === p) { proc = null; saidaErro(`\n[NervOS] não foi possível rodar o comando: ${e.message}\n`); prompt(); } });
    // 'close' = terminou e toda a saida ja chegou; um programa em segundo plano (&) segura a saida, entao nao espera mais que isso
    const fim = () => { vivos.delete(p); if (proc === p) { leitor.finalizar(); proc = null; prompt(); } };
    p.on('close', fim);
    p.on('exit', () => setTimeout(fim, 500).unref());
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
        atividades.registrar(user.usuario, 'sistema', `abriu o terminal do servidor (${shell.nome})`);
        mandar('pronto', shell.nome);
        cabecalho(); return prompt();
      }
      tentativas++;
      atividades.registrar(user.usuario, 'sistema', `errou a senha ao abrir o terminal do servidor (${shell.nome})`, false);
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
    const linha = m.d.replace(/[\r\n]+$/, '');   // varias linhas (Shift+Enter no painel) rodam como um script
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
    if (liberado) atividades.registrar(user.usuario, 'sistema', `fechou o terminal do servidor (${shell.nome})`);
  });
};

const shells = () => Object.entries(SHELLS).map(([id, s]) => ({ id, nome: s.nome }));

module.exports = { conectar, encerrarTodos, shells };
