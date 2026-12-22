// Gerenciador dos apps locais (Node ou .exe) que rodam fora do Docker
const fs = require('fs'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');

const ehWindows = process.platform === 'win32';
// avisos para o painel ao vivo: 'mudou' (ligou/parou/caiu) e 'log' (linha nova)
const avisos = new EventEmitter();
avisos.setMaxListeners(0);
const runs = new Map();     // nome -> execucao atual
const quedas = new Map();   // nome -> horarios das ultimas quedas (limita o reinicio automatico)
const MAX_QUEDAS = 3, JANELA_QUEDAS = 5 * 60 * 1000, ESPERA_REINICIO = 5000;
const MAX_LOG = 512 * 1024, MAX_PEDACOS = 2000;   // log guardado de cada app (o mais antigo sai)

// encerra o processo e os filhos dele (no Windows, kill() so mata o processo principal)
const matarArvore = proc => {
  if (ehWindows && proc.pid) { try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { } }
  try { proc.kill(); } catch { }
};

const rodando = nome => {
  const r = runs.get(nome); if (!r) return false;
  return r.proc.exitCode === null && r.proc.signalCode === null;
};

const resolveRuntime = (pasta, arquivo, cmd) => {
  if (arquivo && fs.existsSync(arquivo)) {
    const full = path.resolve(arquivo);
    if (/\.exe$/i.test(full)) return { bin: full, args: [], cwd: path.dirname(full) };
    if (/\.js$/i.test(full)) return { bin: process.execPath, args: [full], cwd: path.dirname(full) };
  }
  if (cmd && /\.exe"?$/i.test(cmd)) { const exe = cmd.replace(/"/g, ''); return { bin: exe, args: [], cwd: path.dirname(exe) }; }
  const [bin, ...args] = (cmd || 'node server.js').trim().split(/\s+/);
  return { bin, args: args.length ? args : ['server.js'], cwd: pasta };
};

// cfg = { pasta, porta, comando, arquivo }
const iniciar = (nome, cfg, logsAnteriores) => {
  const { pasta, porta } = cfg;
  if (!pasta || !fs.existsSync(pasta)) throw new Error('Pasta do app não encontrada');
  const serverFile = path.join(pasta, 'server.js');
  const arquivo = cfg.arquivo || (fs.existsSync(serverFile) ? serverFile : null);
  if (!arquivo) throw new Error('A pasta selecionada não contém server.js');
  if (arquivo && !fs.existsSync(arquivo)) throw new Error('Arquivo do app não encontrado: ' + arquivo);
  if (rodando(nome)) return runs.get(nome);

  const runtime = resolveRuntime(pasta, arquivo, cfg.comando);
  const env = { ...process.env, PORT: String(porta || 3000), NODE_ENV: 'production' };
  const logs = logsAnteriores || [];
  let tamLog = logs.reduce((s, t) => s + t.length, 0);
  const add = t => {
    if (t.length > MAX_LOG) t = t.slice(-MAX_LOG);
    logs.push(t); tamLog += t.length;
    if (tamLog > MAX_LOG || logs.length > MAX_PEDACOS) {
      let i = 0;
      while (i < logs.length - 1 && (tamLog > MAX_LOG || logs.length - i > MAX_PEDACOS)) tamLog -= logs[i++].length;
      logs.splice(0, i);
    }
    avisos.emit('log', nome, t);
  };
  const run = { proc: { exitCode: null, signalCode: null, kill() { } }, cfg, logs, lastStart: Date.now() };
  runs.set(nome, run);

  // reinicio automatico se o app cair (codigo != 0), no maximo MAX_QUEDAS vezes em 5 min
  const aoCair = code => {
    if (runs.get(nome) !== run || code === 0) return;   // parado pelo painel ou saiu normalmente
    const agora = Date.now(), l = (quedas.get(nome) || []).filter(t => agora - t < JANELA_QUEDAS);
    l.push(agora); quedas.set(nome, l);
    if (l.length > MAX_QUEDAS) return add(`[NervOS] o app caiu ${l.length} vezes em 5 min; reinício automático suspenso. Use Iniciar depois de corrigir.\n`);
    add(`[NervOS] o app caiu; reiniciando em ${ESPERA_REINICIO / 1000} s (tentativa ${l.length}/${MAX_QUEDAS})\n`);
    setTimeout(() => {
      if (runs.get(nome) !== run) return;   // alguem parou/iniciou nesse meio tempo
      runs.delete(nome);
      try { iniciar(nome, cfg, logs); } catch (e) { add(`[NervOS] falha ao reiniciar: ${e.message}\n`); }
    }, ESPERA_REINICIO).unref();
  };

  const lancar = () => {
    if (runs.get(nome) !== run) return;   // foi parado enquanto instalava
    add(`[iniciando] ${runtime.bin} ${runtime.args.join(' ')}\n[pasta] ${runtime.cwd}  [PORT=${porta || 3000}]\n`);
    const proc = spawn(runtime.bin, runtime.args, {
      cwd: runtime.cwd, env, shell: false, windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']   // stdin aberto: alguns apps encerram se receberem EOF no console
    });
    run.proc = proc;
    proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');   // um acento dividido entre dois pedacos nao vira lixo
    proc.stdout.on('data', d => add(d.toString()));
    proc.stderr.on('data', d => add(d.toString()));
    proc.stdin.on('error', () => { });   // app fechou o stdin: ignora em vez de derrubar o NervOS
    proc.on('error', e => add(`\n[erro ao iniciar] ${e.message}\n`));
    proc.on('exit', code => { add(`\n[processo encerrado] codigo=${code ?? 0}\n`); avisos.emit('mudou', nome); aoCair(code); });
    proc.on('spawn', () => avisos.emit('mudou', nome));
  };

  // apps Node sem node_modules: instala em segundo plano (o painel nao trava) e mostra a saida nos Logs
  const precisaInstalar = runtime.bin === process.execPath && fs.existsSync(path.join(runtime.cwd, 'package.json')) && !fs.existsSync(path.join(runtime.cwd, 'node_modules'));
  if (precisaInstalar) {
    add('[npm install] instalando dependencias...\n');
    const npm = spawn('npm install --omit=dev', { cwd: runtime.cwd, shell: true, windowsHide: true });
    run.proc = { pid: npm.pid, exitCode: null, signalCode: null, kill() { try { npm.kill(); } catch { } } };
    npm.stdout.setEncoding('utf8'); npm.stderr.setEncoding('utf8');
    npm.stdout.on('data', d => add(d.toString()));
    npm.stderr.on('data', d => add(d.toString()));
    npm.on('error', e => { add(`\n[npm install falhou] ${e.message}\n`); run.proc = { exitCode: 1, signalCode: null, kill() { } }; });
    npm.on('close', code => {
      if (code === 0) { add('[npm install] ok\n'); lancar(); }
      else { add(`\n[npm install falhou] codigo=${code}\n`); run.proc = { exitCode: code ?? 1, signalCode: null, kill() { } }; }
    });
  } else lancar();
  return run;
};

const parar = nome => {
  const run = runs.get(nome);
  if (!run) return false;
  const vivo = rodando(nome);
  runs.delete(nome);   // antes de matar: assim o 'exit' sabe que foi o painel e nao reinicia
  if (vivo) matarArvore(run.proc);
  avisos.emit('mudou', nome);
  return true;
};

const reiniciar = (nome, cfg) => { parar(nome); quedas.delete(nome); return iniciar(nome, cfg); };
const pararTodos = () => { for (const nome of [...runs.keys()]) parar(nome); };
const logs = nome => (runs.get(nome)?.logs || []).join('');// processos principais dos apps rodando (para medir CPU e memoria nos graficos)
const pids = () => [...runs].filter(([n]) => rodando(n)).map(([nome, r]) => ({ nome, pid: r.proc.pid })).filter(x => x.pid);

const aoMudar = fn => avisos.on('mudou', fn);
// assina as linhas novas de log de um app; retorna a funcao que cancela
const aoLog = (nome, fn) => { const f = (n, t) => { if (n === nome) fn(t); }; avisos.on('log', f); return () => avisos.off('log', f); };

module.exports = { iniciar, parar, reiniciar, pararTodos, rodando, logs, pids, aoMudar, aoLog };
