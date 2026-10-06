// Ciclo de vida do NervOS: desligar com limpeza, reiniciar e iniciar junto com o Windows
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const { spawn } = require('child_process');
const config = require('./config');

const INICIADO_EM = new Date().toISOString();
const CODIGO_REINICIAR = 75;   // o iniciar.bat abre o NervOS de novo quando ele sai com este codigo
const limpezas = [];
const aoDesligar = fn => limpezas.push(fn);

// como o NervOS foi aberto: define como o reinicio funciona
const modo = () => process.env.pm_id !== undefined ? 'pm2' : process.env.NERVOS_SUPERVISOR ? 'iniciar.bat' : 'direto';

const limpar = () => { for (const fn of limpezas.splice(0)) { try { fn(); } catch (e) { console.error('[NervOS] erro ao encerrar:', e.message); } } };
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

module.exports = { aoDesligar, sair, reiniciar, info, definirInicioComWindows, modo, portaLivre };
