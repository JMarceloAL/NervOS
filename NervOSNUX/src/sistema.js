// Ciclo de vida do NervOS: desligar com limpeza, reiniciar e iniciar junto com o Linux
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const { spawn, execFileSync } = require('child_process');
const config = require('./config');

const INICIADO_EM = new Date().toISOString();
const CODIGO_REINICIAR = 75;   // o iniciar.sh abre o NervOS de novo quando ele sai com este codigo
const CODIGO_PARAR = 76;       // parado pelo painel: o iniciar.sh termina sem erro (o systemd nao reabre)
const limpezas = [], salvamentos = [];
const aoDesligar = fn => limpezas.push(fn);
// gravar dados (sessoes, atividades, graficos): roda ao desligar e tambem antes de reiniciar o servidor
const aoSalvar = fn => salvamentos.push(fn);
const salvarTudo = () => { for (const fn of salvamentos) { try { fn(); } catch (e) { console.error('[NervOS] erro ao salvar:', e.message); } } };

// como o NervOS foi aberto: define como o reinicio funciona
const modo = () => process.env.pm_id !== undefined ? 'pm2' : process.env.NERVOS_SUPERVISOR ? 'iniciar.sh' : 'direto';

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
    // aberto com "node server.js" sem o iniciar.sh: abre um NervOS novo antes de sair
    // (o novo espera a porta liberar; no Windows ele ganha uma janela propria com os logs)
    const args = [process.argv[1], ...process.argv.slice(2)];
    const p = process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', `start "NervOS" "${process.execPath}" ${args.map(a => `"${a}"`).join(' ')}`], { cwd: config.RAIZ, detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
      : spawn(process.execPath, args, { cwd: config.RAIZ, detached: true, stdio: 'ignore' });
    p.unref();
  }
  sair(modo() === 'iniciar.sh' ? CODIGO_REINICIAR : 0, 'reiniciando');   // pm2 reabre sozinho
};

// encerra de vez; no pm2 nao adianta sair (ele reabre), tem que ser "pm2 stop" no servidor
const parar = () => sair(modo() === 'iniciar.sh' ? CODIGO_PARAR : 0, 'parado pelo painel');

// ---- iniciar com o Linux: um servico systemd de usuario ----
const pastaInicializar = () => process.env.HOME && path.join(process.env.HOME, '.config', 'systemd', 'user');
const arqInicializar = () => { const p = pastaInicializar(); return p && path.join(p, 'nervos.service'); };
const iniciaComWindows = () => { const a = arqInicializar(); return !!a && fs.existsSync(a); };
const definirInicioComWindows = ligar => {
  const a = arqInicializar();
  if (!a) throw Object.assign(new Error('Não foi possível determinar a pasta do usuário'), { status: 400 });
  if (!ligar) {
    // sem --now: se o NervOS estiver rodando pelo servico, desativar nao pode derrubar o painel
    try { execFileSync('systemctl', ['--user', 'disable', 'nervos.service'], { stdio: 'ignore', timeout: 15000 }); } catch (e) { }
    fs.rmSync(a, { force: true }); return false;
  }
  fs.mkdirSync(pastaInicializar(), { recursive: true });
  const script = path.join(config.RAIZ, 'iniciar.sh');
  fs.writeFileSync(a, `[Unit]
Description=NervOS Web Panel
After=network.target

[Service]
ExecStart=/bin/bash "${script.replace(/%/g, '%%')}"
Restart=on-failure
RestartSec=5
Environment=NERVOS_SUPERVISOR=1
Environment="PATH=${[...new Set([path.dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin'])].join(':').replace(/%/g, '%%')}"

[Install]
WantedBy=default.target
`);
  // sem --now: o NervOS ja esta aberto; um segundo ficaria disputando a porta
  try { execFileSync('systemctl', ['--user', 'enable', 'nervos.service'], { stdio: 'pipe', timeout: 15000 }); }
  catch (e) {
    fs.rmSync(a, { force: true });
    throw Object.assign(new Error('O systemd não aceitou o serviço: ' + (String(e.stderr || '').trim() || e.message)), { status: 500 });
  }
  return true;
};

// o Docker esta configurado para abrir com o sistema? (null = nao deu para saber)
const dockerIniciaSozinho = () => {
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
  windows: false, linux: true, iniciaComWindows: iniciaComWindows(), dockerIniciaSozinho: dockerIniciaSozinho(),
  maquina: os.hostname()
});

// ---- reiniciar / desligar o Servidor (tarefas agendadas) ----
const reinicioPendente = () => {
  return fs.existsSync('/var/run/reboot-required');
};
const ESPERA_WINDOWS = 60;   // segundos de aviso antes de reiniciar
const erroShutdown = e => {
  const msg = String((e.stderr && e.stderr.toString()) || e.message || '').trim();
  return Object.assign(new Error(/acesso|access|privil|EPERM/i.test(msg) ? 'O Linux negou o pedido: a conta que roda o NervOS precisa de permissão (sudo sem senha para shutdown)' : msg || 'Não foi possível desligar o servidor'), { status: 500 });
};
const desligarWindows = (reiniciarPc, soSePendente) => {
  if (soSePendente && !reinicioPendente()) return 'nenhuma atualização pedindo reinício; não reiniciou';
  salvarTudo();
  try {
    // Tenta usar sudo se possível
    execFileSync('sudo', ['shutdown', reiniciarPc ? '-r' : '-h', `+${Math.ceil(ESPERA_WINDOWS/60)}`], { stdio: 'pipe' });
  } catch (e) {
    try {
      execFileSync('shutdown', [reiniciarPc ? '-r' : '-h', `+${Math.ceil(ESPERA_WINDOWS/60)}`], { stdio: 'pipe' });
    } catch (e2) { throw erroShutdown(e2); }
  }
  console.log(`[NervOS] o servidor vai ${reiniciarPc ? 'reiniciar' : 'desligar'} em ${Math.ceil(ESPERA_WINDOWS/60)} min`);
  return `o servidor vai ${reiniciarPc ? 'reiniciar' : 'desligar'} em ${Math.ceil(ESPERA_WINDOWS/60)} min`;
};
const cancelarDesligamento = () => {
  try { execFileSync('sudo', ['shutdown', '-c'], { stdio: 'pipe' }); }
  catch (e) {
    try { execFileSync('shutdown', ['-c'], { stdio: 'pipe' }); }
    catch (e2) { throw erroShutdown(e2); }
  }
};

module.exports = { aoDesligar, aoSalvar, sair, reiniciar, parar, info, definirInicioComWindows, modo, portaLivre, desligarWindows, cancelarDesligamento, reinicioPendente };
