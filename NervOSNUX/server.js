// NervOS - roda direto no Windows: abra o iniciar.bat (ou: node server.js)
// Estrutura: src/config.js (ambiente), src/auth.js (usuarios/perfis), src/apps.js (apps locais), src/rotas/* (API)
const config = require('./src/config');

// na primeira execucao pergunta no terminal o usuario e a senha do administrador;
// so depois carrega o resto (o src/auth.js cria o usuarios.json ao ser carregado)
require('./src/primeiro-acesso')().then(iniciar);

function iniciar() {
  const express = require('express');
  const path = require('path');
  const auth = require('./src/auth');
  const apps = require('./src/apps');
  const sistema = require('./src/sistema');
  const estados = require('./src/estados');
  const atividades = require('./src/atividades');
  const historico = require('./src/historico');
  const tarefas = require('./src/tarefas');
  const lixeira = require('./src/lixeira');
  const eventos = require('./src/eventos');
  const terminal = require('./src/terminal');
  const usuarios = require('./src/rotas/usuarios');
  const projetos = require('./src/rotas/projetos');

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' });
    next();
  });
  // Suporte a acesso transparente sob /nervos ou direto
  app.use((req, res, next) => {
    if (req.url.startsWith('/nervos/')) {
      req.url = req.url.slice(7) || '/';
    } else if (req.url === '/nervos') {
      return res.redirect(301, '/nervos/');
    }
    next();
  });
  // o upload chega como stream bruto; a restauracao da configuracao tem leitor proprio (maior, so depois do login);
  // o resto da API e JSON
  app.use(express.json({ limit: '5mb', type: r => !r.url.startsWith('/api/upload') && !r.url.startsWith('/api/sistema/configuracao') && /json/.test(r.headers['content-type'] || '') }));

  // ---- API ----
  app.use('/api', usuarios.publico);   // login
  app.use('/api', auth.autenticar);    // tudo abaixo exige login
  app.use('/api', atividades.middleware);   // req.atividade(): registra quem fez o que (so se der certo)
  app.get('/api/eventos', eventos.painel);  // tempo real (SSE); cada aviso so vai para quem tem a permissao dele
  app.use('/api', usuarios.router);
  app.use('/api', require('./src/rotas/monitor'));
  app.use('/api', require('./src/rotas/containers'));
  app.use('/api', require('./src/rotas/loja'));
  app.use('/api', projetos);
  app.use('/api', require('./src/rotas/processos'));
  app.use('/api', require('./src/rotas/arquivos'));
  app.use('/api', require('./src/rotas/sistema'));
  app.use('/api', require('./src/rotas/tarefas'));
  app.use('/api', require('./src/rotas/recursos'));
  app.use('/api', require('./src/rotas/atalhos'));
  app.use('/api', require('./src/rotas/proxy'));
  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));
  // JSON invalido no corpo e outros erros que escaparam das rotas
  app.use((e, req, res, next) => {
    if (e.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido' });
    if (e.type === 'entity.too.large') return res.status(413).json({ erro: 'Conteúdo grande demais' });
    console.error('[erro]', req.method, req.originalUrl, e);
    res.status(500).json({ erro: 'Erro interno' });
  });

  // ---- telas ----
  const pagina = arq => (req, res) => res.sendFile(path.join(config.PUBLIC, arq));
  app.get(['/', '/login.html'], pagina('login.html'));
  app.get('/painel', pagina('painel.html'));
  app.use(express.static(config.PUBLIC));

  // ---- robustez: um erro inesperado e registrado, mas nao derruba o painel ----
  process.on('unhandledRejection', e => console.error('[NervOS] promessa rejeitada sem tratamento:', e));
  process.on('uncaughtException', e => console.error('[NervOS] erro inesperado:', e));

  // ao fechar: encerra os apps locais (para nao deixar portas presas) e salva as sessoes.
  // O estado ligado/desligado de cada app continua salvo e e restaurado na proxima abertura.
  sistema.aoDesligar(() => apps.pararTodos());
  sistema.aoDesligar(() => require('./src/terminal-sistema').encerrarTodos());   // nao deixa PowerShell orfao
  sistema.aoSalvar(() => auth.salvarSessoes());   // tambem antes de reiniciar o Windows por uma tarefa
  sistema.aoSalvar(() => historico.salvar());
  sistema.aoSalvar(() => atividades.gravarAgora());
  ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'].forEach(s => process.on(s, () => sistema.sair(0, s)));

  // num reinicio o NervOS antigo pode ainda estar soltando a porta: tenta por ate 15 s.
  // Os apps so sao religados depois de conseguir a porta (assim um NervOS aberto duas vezes nao duplica nada).
  // Se a porta escolhida no painel continuar ocupada, usa a porta padrao para o painel nao ficar inacessivel.
  let tentativas = 0, porta = config.PORT;
  const ouvir = () => {
    const servidor = app.listen(porta, '0.0.0.0', () => {
      config.PORT = porta;
      console.log(`NervOS em http://localhost:${porta} (modo: ${sistema.modo()})`);
      projetos.religar();                      // apps do sistema que estavam ligados
      estados.reconciliarQuandoDockerAbrir();  // containers ligados/desligados como o usuario deixou
      historico.iniciar();                     // pontos para os graficos
      tarefas.iniciarRelogio();                // tarefas agendadas
      lixeira.iniciarLimpeza();                // apaga de vez o que esta na lixeira ha mais de N dias
    });
    // terminal dos containers (WebSocket); outros pedidos de upgrade sao descartados
    servidor.on('upgrade', (req, socket) => {
      socket.on('error', () => { });
      terminal.conectar(req, socket).then(ok => { if (!ok) socket.destroy(); }, e => { console.error('[NervOS] terminal:', e.message); socket.destroy(); });
    });
    servidor.on('error', e => {
      if (e.code === 'EADDRINUSE' && ++tentativas <= 15) return setTimeout(ouvir, 1000);
      if (e.code === 'EADDRINUSE' && porta !== config.PORTA_RESERVA && config.PORTA_ORIGEM === 'painel') {
        console.error(`[NervOS] ATENÇÃO: a porta ${porta} (escolhida no painel) está ocupada; abrindo na porta padrão ${config.PORTA_RESERVA}`);
        porta = config.PORTA_RESERVA; tentativas = 10;   // mais 5 tentativas na porta padrao
        config.PORTA_ORIGEM = 'padrão (a porta do painel estava ocupada)';
        return ouvir();
      }
      console.error(e.code === 'EADDRINUSE' ? `[NervOS] a porta ${porta} já está em uso (o NervOS já está aberto?)` : e);
      sistema.sair(1, 'falha ao abrir a porta');
    });
  };
  ouvir();
}
