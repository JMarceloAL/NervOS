// Ciclo de vida do NervOS: desligar com limpeza, reiniciar e iniciar junto com o Windows
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const { spawn, execFileSync } = require('child_process');
const config = require('./config');

const INICIADO_EM = new Date().toISOString();
const CODIGO_REINICIAR = 75;   // o iniciar.bat abre o NervOS de novo quando ele sai com este codigo
const CODIGO_PARAR = 76;       // parado pelo painel: o iniciar.bat fecha a janela sem o "pause"
const limpezas = [], salvamentos = [];
const aoDesligar = fn => limpezas.push(fn);
// gravar dados (sessoes, atividades, graficos): roda ao desligar e tambem antes de reiniciar o Windows
const aoSalvar = fn => salvamentos.push(fn);
const salvarTudo = () => { for (const fn of salvamentos) { try { fn(); } catch (e) { console.error('[NervOS] erro ao salvar:', e.message); } } };

// como o NervOS foi aberto: define como o reinicio funciona
const modo = () => process.env.pm_id !== undefined ? 'pm2' : process.env.NERVOS_SUPERVISOR ? 'iniciar.bat' : 'direto';

const limpar = () => {
  for (const fn of limpezas.splice(0)) { try { fn(); } catch (e) { console.error('[NervOS] erro ao encerrar:', e.message); } }
  salvarTudo();
};
let saindo = false;
const sair = (codigo, motivo) => {
  if (saindo) return; saindo = true;
  console.log(`[NervOS] ${motivo}: encerrando...`);
  limpar();
  process.exit(codigo);
};

const reiniciar = () => {
  if (modo() === 'direto') {
    limpar();   // grava sessoes e atividades antes: o NervOS novo le esses arquivos ao abrir
    // aberto com "node server.js" sem o iniciar.bat: abre um NervOS novo antes de sair
    // (o novo espera a porta liberar; no Windows ele ganha uma janela propria com os logs)
    const args = [process.argv[1], ...process.argv.slice(2)];
    const p = process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', `start "NervOS" "${process.execPath}" ${args.map(a => `"${a}"`).join(' ')}`], { cwd: config.RAIZ, detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
      : spawn(process.execPath, args, { cwd: config.RAIZ, detached: true, stdio: 'ignore' });
    p.unref();
  }
  sair(modo() === 'iniciar.bat' ? CODIGO_REINICIAR : 0, 'reiniciando');   // pm2 reabre sozinho
};

// encerra de vez; no pm2 nao adianta sair (ele reabre), tem que ser "pm2 stop" no servidor
const parar = () => sair(modo() === 'iniciar.bat' ? CODIGO_PARAR : 0, 'parado pelo painel');

// ---- iniciar com o Windows: um atalho .cmd na pasta Inicializar do usuario (nao precisa de administrador) ----
const pastaInicializar = () => process.env.APPDATA && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const arqInicializar = () => { const p = pastaInicializar(); return p && path.join(p, 'NervOS.cmd'); };
const iniciaComWindows = () => { const a = arqInicializar(); return !!a && fs.existsSync(a); };
const definirInicioComWindows = ligar => {
  const a = arqInicializar();
  if (process.platform !== 'win32' || !a) throw Object.assign(new Error('Disponível só no Windows'), { status: 400 });
  if (!ligar) { fs.rmSync(a, { force: true }); return false; }
  const bat = path.join(config.RAIZ, 'iniciar.bat');
  fs.writeFileSync(a, `@echo off\r\nrem Criado pelo NervOS (Sistema > Iniciar com o Windows)\r\nstart "NervOS" /min "${bat}"\r\n`);
  return true;
};

// o Docker Desktop esta configurado para abrir com o Windows? (null = nao deu para saber)
const dockerIniciaSozinho = () => {
  const dir = process.env.APPDATA && path.join(process.env.APPDATA, 'Docker');
  if (!dir) return null;
  for (const [arq, chave] of [['settings-store.json', 'AutoStart'], ['settings.json', 'autoStart']]) {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, arq), 'utf8')); if (chave in j) return !!j[chave]; } catch { }
  }
  return null;
};

// a porta esta livre agora? (tenta abrir e fecha na hora)
const portaLivre = porta => new Promise(ok => {
  const s = net.createServer();
  s.once('error', () => ok(false));
  s.once('listening', () => s.close(() => ok(true)));
  s.listen(porta, '0.0.0.0');
});

const info = () => ({
  porta: config.PORT, portaOrigem: config.PORTA_ORIGEM, portaPadrao: config.PORTA_RESERVA,
  modo: modo(), pid: process.pid, node: process.version, iniciadoEm: INICIADO_EM,
  windows: process.platform === 'win32', iniciaComWindows: iniciaComWindows(), dockerIniciaSozinho: dockerIniciaSozinho(),
  maquina: os.hostname()
});

// ---- reiniciar / desligar o Windows (tarefas agendadas) ----
// o Windows Update deixa uma destas chaves quando precisa reiniciar para terminar de instalar
const CHAVES_REINICIO = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired',
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending'
];
const reinicioPendente = () => CHAVES_REINICIO.some(k => {
  try { execFileSync('reg', ['query', k], { stdio: 'ignore', windowsHide: true, timeout: 10000 }); return true; } catch { return false; }
});
const ESPERA_WINDOWS = 60;   // segundos de aviso antes de reiniciar (da para cancelar com "shutdown /a")
const erroShutdown = e => {
  const msg = String((e.stderr && e.stderr.toString()) || e.message || '').trim();
  return Object.assign(new Error(/1190|agendad|scheduled/i.test(msg) ? 'O Windows já tem um desligamento agendado' : /acesso|access|privil/i.test(msg) ? 'O Windows negou o pedido: a conta que roda o NervOS não pode desligar o computador' : msg || 'Não foi possível desligar o Windows'), { status: 500 });
};
const desligarWindows = (reiniciarPc, soSePendente) => {
  if (process.platform !== 'win32') throw Object.assign(new Error('Disponível só no Windows'), { status: 400 });
  if (soSePendente && !reinicioPendente()) return 'nenhuma atualização do Windows pedindo reinício; não reiniciou';
  salvarTudo();   // o Windows encerra o NervOS sem avisar: grava sessoes, atividades e graficos antes
  try {
    execFileSync('shutdown', [reiniciarPc ? '/r' : '/s', '/t', String(ESPERA_WINDOWS), '/d', 'p:0:0', '/c', `NervOS: ${reiniciarPc ? 'reinício' : 'desligamento'} agendado`], { stdio: 'pipe', windowsHide: true, timeout: 15000 });
  } catch (e) { throw erroShutdown(e); }
  console.log(`[NervOS] o Windows vai ${reiniciarPc ? 'reiniciar' : 'desligar'} em ${ESPERA_WINDOWS} s`);
  return `o Windows vai ${reiniciarPc ? 'reiniciar' : 'desligar'} em ${ESPERA_WINDOWS} s`;
};
const cancelarDesligamento = () => {
  if (process.platform !== 'win32') throw Object.assign(new Error('Disponível só no Windows'), { status: 400 });
  try { execFileSync('shutdown', ['/a'], { stdio: 'pipe', windowsHide: true, timeout: 15000 }); }
  catch (e) {
    const msg = String((e.stderr && e.stderr.toString()) || '');
    if (/1116|não está em andamento|not in progress/i.test(msg)) throw Object.assign(new Error('Não há nenhum reinício ou desligamento agendado'), { status: 409 });
    throw erroShutdown(e);
  }
};

module.exports = { aoDesligar, aoSalvar, sair, reiniciar, parar, info, definirInicioComWindows, modo, portaLivre, desligarWindows, cancelarDesligamento, reinicioPendente };
