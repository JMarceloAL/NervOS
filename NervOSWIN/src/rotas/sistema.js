// Reiniciar o NervOS, configurar a inicializacao e backup/restauracao da configuracao
const router = require('express').Router();
const express = require('express');
const fs = require('fs'), path = require('path'), os = require('os');
const sistema = require('../sistema');
const estados = require('../estados');
const config = require('../config');
const { criarStore } = require('../store');
const { exigir, ADMIN } = require('../auth');
const { rota, erro } = require('../util');
const atividades = require('../atividades');

const projetos = criarStore(config.ARQ_PROJETOS, []);

router.get('/sistema', exigir('sistema.gerenciar'), rota((req, res) => {
  let locais = [];
  try { locais = projetos.ler().filter(p => p.tipo === 'local').map(p => ({ nome: p.nome, ligado: !!p.autostart })); } catch { }
  const cont = Object.entries(estados.ler()).map(([nome, estado]) => ({ nome, ligado: estado === 'ligado' }));
  res.json({ ...sistema.info(), apps: locais, containers: cont, shells: require('../terminal-sistema').shells() });
}));

router.post('/sistema/reiniciar', exigir('sistema.gerenciar'), (req, res) => {
  console.log(`[NervOS] reinício pedido por ${req.user.usuario}`);
  atividades.registrar(req.user.usuario, 'sistema', 'reiniciou o NervOS');
  res.json({ ok: true, modo: sistema.modo() });
  setTimeout(() => sistema.reiniciar(), 300);   // responde antes de sair
});

// para o NervOS de vez: o painel sai do ar e so volta abrindo o iniciar.bat no servidor
router.post('/sistema/parar', exigir('sistema.gerenciar'), rota((req, res) => {
  if (sistema.modo() === 'pm2') throw erro(400, 'O NervOS está rodando pelo pm2, que abre ele de novo sozinho. Use "pm2 stop" no servidor.');
  console.log(`[NervOS] parada pedida por ${req.user.usuario}`);
  atividades.registrar(req.user.usuario, 'sistema', 'parou o NervOS');
  res.json({ ok: true });
  setTimeout(() => sistema.parar(), 300);   // responde antes de sair
}));

router.post('/sistema/inicializacao', exigir('sistema.gerenciar'), rota((req, res) => {
  const r = sistema.definirInicioComWindows(!!req.body.ligar);
  req.atividade('sistema', `${r ? 'ativou' : 'desativou'} iniciar o NervOS com o Windows`);
  res.json({ iniciaComWindows: r });
}));

// muda a porta do painel (salva em nervos.json) e reinicia ja nela; porta vazia = volta ao padrao
router.post('/sistema/porta', exigir('sistema.gerenciar'), rota(async (req, res) => {
  const vazia = req.body.porta === null || req.body.porta === '' || req.body.porta === undefined;
  const nova = vazia ? config.PORTA_RESERVA : config.portaValida(req.body.porta);
  if (!nova) throw erro(400, 'Porta inválida (use um número de 1 a 65535)');
  if (nova === config.PORT) throw erro(400, `O NervOS já está na porta ${nova}`);
  let usada;
  try { usada = projetos.ler().find(p => Number(p.porta) === nova); } catch { }
  if (usada) throw erro(409, `A porta ${nova} é do projeto "${usada.nome}". Escolha outra.`);
  if (!(await sistema.portaLivre(nova))) throw erro(409, `A porta ${nova} já está em uso por outro programa ou container`);
  const ajustes = criarStore(config.ARQ_AJUSTES, {});
  ajustes.atualizar(a => { if (vazia) delete a.porta; else a.porta = nova; });
  console.log(`[NervOS] porta alterada para ${nova} por ${req.user.usuario}; reiniciando`);
  atividades.registrar(req.user.usuario, 'sistema', `mudou a porta do NervOS para ${nova}`);
  res.json({ ok: true, porta: nova });
  setTimeout(() => sistema.reiniciar(), 300);
}));

// reinicio/desligamento do Windows agendado por uma tarefa: ainda da para cancelar nos 60 s de aviso
router.post('/sistema/windows/cancelar', exigir('sistema.windows'), rota((req, res) => {
  sistema.cancelarDesligamento();
  req.atividade('sistema', 'cancelou o reinício/desligamento do Windows');
  res.json({ ok: true });
}));

// ---- backup e restauracao da configuracao (um arquivo .json so) ----
// leva usuarios (com os hashes das senhas), perfis, projetos, bibliotecas, tarefas e ajustes.
// Nao leva sessoes (todos entram de novo), historico dos graficos nem registro de atividades.
const ARQUIVOS = {
  'usuarios.json': { arq: config.ARQ_USUARIOS, tipo: 'usuarios' },
  'projetos.json': { arq: config.ARQ_PROJETOS, tipo: 'lista' },
  'lojas.json': { arq: config.ARQ_LOJAS, tipo: 'lista' },
  'tarefas.json': { arq: config.ARQ_TAREFAS, tipo: 'lista' },
  'atalhos.json': { arq: config.ARQ_ATALHOS, tipo: 'lista' },
  'icones.json': { arq: config.ARQ_ICONES, tipo: 'objeto' },
  'nervos.json': { arq: config.ARQ_AJUSTES, tipo: 'objeto' },
  'estado-containers.json': { arq: config.ARQ_ESTADOS, tipo: 'objeto' },
  'instalados.json': { arq: config.ARQ_INSTALADOS, tipo: 'objeto' }   // memoria dos containers (reinstalar depois de formatar)
};
const NOME_BIBLIOTECA = /^[\w .-]{1,80}\.json$/i;
const soAdmin = req => { if (!req.user.perfil || req.user.perfil.id !== ADMIN) throw erro(403, 'Só o perfil Administrador pode fazer backup ou restaurar a configuração (ela tem as senhas de todos)'); };
const pad = n => String(n).padStart(2, '0');
const carimbo = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const bibliotecasLocais = () => { try { return fs.readdirSync(config.DIR_BIBLIOTECAS).filter(f => NOME_BIBLIOTECA.test(f)); } catch { return []; } };

router.get('/sistema/configuracao', exigir('sistema.gerenciar'), rota((req, res) => {
  soAdmin(req);
  const arquivos = {}, bibliotecas = {};
  for (const [nome, { arq }] of Object.entries(ARQUIVOS)) if (fs.existsSync(arq)) arquivos[nome] = criarStore(arq, null).ler();
  for (const f of bibliotecasLocais()) bibliotecas[f] = fs.readFileSync(path.join(config.DIR_BIBLIOTECAS, f), 'utf8').replace(/^﻿/, '');
  const pacote = { nervos: 'configuracao', versao: 1, criadoEm: new Date().toISOString(), maquina: os.hostname(), arquivos, bibliotecas };
  const nome = `nervos-configuracao-${os.hostname().replace(/[^a-z0-9-]/gi, '') || 'servidor'}-${carimbo().slice(0, 10)}.json`;
  res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${nome}"`, 'Cache-Control': 'no-store' });
  req.atividade('sistema', 'baixou o backup da configuração do NervOS');
  res.send(JSON.stringify(pacote, null, 2));
}));

const conferirConteudo = (nome, tipo, v) => {
  const ruim = msg => erro(400, `${nome} no backup é inválido: ${msg}`);
  if (tipo === 'lista' && !Array.isArray(v)) throw ruim('esperava uma lista');
  if (tipo === 'objeto' && (!v || typeof v !== 'object' || Array.isArray(v))) throw ruim('esperava um objeto');
  if (tipo === 'usuarios') {
    if (!v || !Array.isArray(v.perfis) || !Array.isArray(v.usuarios)) throw ruim('faltam perfis ou usuários');
    if (!v.perfis.some(p => p && p.id === ADMIN)) throw ruim('falta o perfil Administrador');
    if (v.usuarios.some(u => !u || typeof u.usuario !== 'string' || typeof u.hash !== 'string')) throw ruim('usuário sem nome ou senha');
    if (!v.usuarios.some(u => u.ativo && u.perfil === ADMIN)) throw ruim('nenhum administrador ativo (ninguém conseguiria gerenciar o painel)');
  }
};

// o backup pode passar do limite normal de 5 MB (bibliotecas grandes): leitor proprio, so depois do login
router.post('/sistema/configuracao', exigir('sistema.gerenciar'), express.json({ limit: '30mb' }), rota((req, res) => {
  soAdmin(req);
  const p = req.body || {};
  if (p.nervos !== 'configuracao' || !p.arquivos || typeof p.arquivos !== 'object') throw erro(400, 'Esse arquivo não é um backup de configuração do NervOS');
  const restaurar = Object.entries(p.arquivos).filter(([nome]) => ARQUIVOS[nome]);
  for (const [nome, v] of restaurar) conferirConteudo(nome, ARQUIVOS[nome].tipo, v);
  const bibs = Object.entries(p.bibliotecas && typeof p.bibliotecas === 'object' ? p.bibliotecas : {});
  for (const [f, txt] of bibs) {
    if (!NOME_BIBLIOTECA.test(f) || f !== path.basename(f)) throw erro(400, `Nome de biblioteca inválido no backup: ${f}`);
    try { JSON.parse(String(txt)); } catch { throw erro(400, `A biblioteca ${f} do backup não é um JSON válido`); }
  }
  if (!restaurar.length && !bibs.length) throw erro(400, 'O backup está vazio');

  // antes de sobrescrever, guarda o que existe hoje numa pasta backup-<data> (fica fora do git)
  const copia = path.join(config.RAIZ, `backup-${carimbo()}`);
  fs.mkdirSync(path.join(copia, 'bibliotecas'), { recursive: true });
  for (const [nome, { arq }] of Object.entries(ARQUIVOS)) if (fs.existsSync(arq)) fs.copyFileSync(arq, path.join(copia, nome));
  for (const f of bibliotecasLocais()) fs.copyFileSync(path.join(config.DIR_BIBLIOTECAS, f), path.join(copia, 'bibliotecas', f));

  for (const [nome, v] of restaurar) criarStore(ARQUIVOS[nome].arq, null).gravar(v);
  if (bibs.length) fs.mkdirSync(config.DIR_BIBLIOTECAS, { recursive: true });
  for (const [f, txt] of bibs) fs.writeFileSync(path.join(config.DIR_BIBLIOTECAS, f), String(txt));

  const texto = `restaurou a configuração do NervOS (backup de ${p.maquina || '?'} em ${p.criadoEm || '?'}); a anterior ficou em ${path.basename(copia)}`;
  console.log(`[NervOS] ${req.user.usuario} ${texto}; reiniciando`);
  atividades.registrar(req.user.usuario, 'sistema', texto);
  // o nervos.json do backup pode trazer outra porta: a pagina precisa saber onde o NervOS vai voltar
  const ajustes = p.arquivos['nervos.json'];
  const porta = ajustes ? config.portaValida(ajustes.porta) || config.PORTA_RESERVA : config.PORT;
  res.json({ ok: true, copia, arquivos: restaurar.map(([n]) => n), bibliotecas: bibs.length, porta });
  setTimeout(() => sistema.reiniciar(), 500);   // os modulos guardam parte dos dados na memoria: recarrega tudo
}));

module.exports = router;
