// Tarefas agendadas: "reiniciar o container X todo dia as 05:00", "parar o projeto Y de segunda a sexta as 23:30",
// "backup da pasta D:\Mundos toda noite", "reiniciar o Windows de madrugada se o Windows Update pedir"
const crypto = require('crypto'), path = require('path');
const config = require('./config');
const { criarStore } = require('./store');
const { erro, seguro, semProtegida, dentroDe } = require('./util');
const atividades = require('./atividades');

const store = criarStore(config.ARQ_TAREFAS, []);
const ACOES = { start: 'iniciar', stop: 'parar', restart: 'reiniciar', shutdown: 'desligar', backup: 'fazer backup' };
const TIPOS = { container: 'o container', projeto: 'o projeto', nervos: 'o NervOS', windows: 'o servidor', backup: 'backup' };
const FONTES = { pasta: 'da pasta', container: 'do container', volume: 'do volume' };
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const NOME_APP = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
const NOME_VOLUME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/;
const emExecucao = new Set();   // backups rodando agora (um backup pode levar minutos)

const ler = () => { try { return store.ler(); } catch (e) { console.error('[NervOS]', e.message); return []; } };
const pad = n => String(n).padStart(2, '0');
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const descrever = t => t.alvo.tipo === 'backup' && t.backup ? `backup ${FONTES[t.backup.fonte]} ${t.backup.origem} em ${t.backup.destino}`
  : t.alvo.tipo === 'windows' ? `${ACOES[t.acao]} o servidor${t.soSePendente ? ' (só se houver reinício pendente)' : ''}`
  : `${ACOES[t.acao]} ${TIPOS[t.alvo.tipo]}${t.alvo.tipo === 'nervos' ? '' : ' ' + t.alvo.nome}`;

// proxima vez que a tarefa roda (horario local do servidor)
const proxima = t => {
  if (!t.ativa || !t.dias.length) return null;
  const [h, m] = t.hora.split(':').map(Number), agora = new Date();
  for (let i = 0; i < 8; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i, h, m, 0, 0);
    if (d > agora && t.dias.includes(d.getDay())) return d.toISOString();
  }
  return null;
};

// backup: confere as pastas com as regras do perfil (pastas liberadas, pasta do NervOS) e o acesso ao app
const validarBackup = (b, user, nomeTarefa) => {
  b = b && typeof b === 'object' ? b : {};
  if (!FONTES[b.fonte]) throw erro(400, 'Escolha do que fazer o backup');
  if (!user.permissoes.has('arquivos.editar')) throw erro(403, 'O backup grava arquivos: exige a permissão "Enviar, criar pastas, renomear, copiar e editar" de Arquivos');
  const caminho = (v, rotulo) => {
    const p = String(v || '').trim();
    if (!p) throw erro(400, `Informe ${rotulo}`);
    if (!path.isAbsolute(p)) throw erro(400, `Use o caminho completo (ex.: /mnt/backups), não "${p}"`);
    return p;
  };
  // o destino e montado no container auxiliar: nao pode levar a pasta do NervOS junto
  const destino = semProtegida(seguro(caminho(b.destino, 'a pasta onde salvar o backup'), user), user);
  let origem;
  if (b.fonte === 'pasta') {
    if (!user.permissoes.has('arquivos.ver')) throw erro(403, 'Seu perfil não pode ler arquivos');
    origem = seguro(caminho(b.origem, 'a pasta para fazer backup'), user);
    if (dentroDe(destino, origem)) throw erro(400, 'A pasta onde salvar não pode ficar dentro da pasta do backup');
  } else if (b.fonte === 'container') {
    origem = String(b.origem || '');
    if (!NOME_APP.test(origem)) throw erro(400, 'Escolha o container');
    if (!require('./auth').podeApp(user, 'container', origem)) throw erro(403, 'Seu perfil não tem acesso a esse container');
  } else {
    origem = String(b.origem || '');
    if (!NOME_VOLUME.test(origem)) throw erro(400, 'Escolha o volume');
    if (user.apps) throw erro(403, 'Backup de volume só para perfis com acesso a todos os apps');
  }
  const manter = Math.min(100, Math.max(1, Math.floor(Number(b.manter)) || 7));
  // prefixo dos arquivos: fica o mesmo mesmo renomeando a tarefa (senao as copias antigas nunca seriam apagadas)
  const prefixo = typeof b.prefixo === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(b.prefixo) ? b.prefixo : require('./backup').slug(nomeTarefa || path.basename(origem) || origem) || 'backup';
  return { fonte: b.fonte, origem, destino, manter, parar: b.fonte === 'container' && !!b.parar, prefixo };
};

const validar = (body, user) => {
  const nome = String(body.nome || '').trim().slice(0, 60);
  const alvo = body.alvo || {};
  const tipo = alvo.tipo, extra = {};
  if (!TIPOS[tipo]) throw erro(400, 'Escolha o que a tarefa controla');
  let acao = body.acao;
  if (tipo === 'backup') {
    acao = 'backup';
    extra.backup = validarBackup(body.backup, user, nome);
  } else if (tipo === 'windows') {
    if (!['restart', 'shutdown'].includes(acao)) throw erro(400, 'Para o servidor só existe "reiniciar" ou "desligar"');
    if (!user.permissoes.has('sistema.windows')) throw erro(403, 'Reiniciar ou desligar o servidor exige a permissão "Reiniciar e desligar o servidor"');
    extra.soSePendente = acao === 'restart' && !!body.soSePendente;
  } else if (tipo === 'nervos') {
    if (acao !== 'restart') throw erro(400, 'Para o NervOS só existe "reiniciar"');
    if (!user.permissoes.has('sistema.gerenciar')) throw erro(403, 'Reiniciar o NervOS exige a permissão de Sistema');
  } else {
    if (!NOME_APP.test(String(alvo.nome || ''))) throw erro(400, 'Escolha o app');
    if (!['start', 'stop', 'restart'].includes(acao)) throw erro(400, 'Escolha a ação');
    if (!require('./auth').podeApp(user, tipo, alvo.nome)) throw erro(403, 'Seu perfil não tem acesso a esse app');
  }
  if (!HORA.test(String(body.hora || ''))) throw erro(400, 'Horário inválido (use HH:MM)');
  const dias = [...new Set((Array.isArray(body.dias) ? body.dias : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!dias.length) throw erro(400, 'Escolha pelo menos um dia da semana');
  const comApp = tipo === 'container' || tipo === 'projeto';
  const t = { alvo: { tipo, nome: comApp ? String(alvo.nome) : '' }, acao, hora: body.hora, dias, ativa: body.ativa !== false, ...extra };
  return { ...t, nome: nome || descrever(t) };
};

// quem ve (e edita) a tarefa: as mesmas regras de quem pode criar
const visivel = (t, user) => {
  if (t.alvo.tipo === 'nervos') return user.permissoes.has('sistema.gerenciar');
  if (t.alvo.tipo === 'windows') return user.permissoes.has('sistema.windows');
  if (t.alvo.tipo === 'backup') { try { validarBackup(t.backup, user, t.nome); return true; } catch { return false; } }
  return require('./auth').podeApp(user, t.alvo.tipo, t.alvo.nome);
};

// backup roda com as permissoes de HOJE de quem criou a tarefa (se perdeu o acesso a pasta, para de funcionar)
const executarBackup = async t => {
  const user = require('./auth').usuarioPorNome(t.criadaPor);
  if (!user) throw new Error(`o usuário ${t.criadaPor}, que criou a tarefa, não existe mais ou está desativado`);
  return require('./backup').fazer(validarBackup(t.backup, user, t.nome), user);
};

// ---- execucao ----
const executar = async (t, quem) => {
  const texto = `tarefa "${t.nome}": ${descrever(t)}`;
  let ok = true, msg = 'ok';
  if (emExecucao.has(t.id)) return { ok: false, msg: 'Esta tarefa ainda está rodando' };
  emExecucao.add(t.id);
  try {
    if (t.alvo.tipo === 'container') await require('./rotas/containers').acaoContainer(t.alvo.nome, t.acao);
    else if (t.alvo.tipo === 'projeto') require('./rotas/projetos').acaoProjeto(t.alvo.nome, t.acao);
    else if (t.alvo.tipo === 'backup') msg = await executarBackup(t);
    else if (t.alvo.tipo === 'windows') msg = require('./sistema').desligarWindows(t.acao === 'restart', t.soSePendente);
    else {   // reiniciar o NervOS: grava o resultado antes de sair
      registrarResultado(t.id, true, 'ok');
      atividades.registrar(quem || 'agendador', 'tarefas', texto);
      atividades.gravarAgora();
      setTimeout(() => require('./sistema').reiniciar(), 500);
      return { ok: true, msg: 'reiniciando' };
    }
  } catch (e) { ok = false; msg = e.message; }
  finally { emExecucao.delete(t.id); }
  registrarResultado(t.id, ok, msg);
  atividades.registrar(quem || 'agendador', 'tarefas', ok ? `${texto}${msg !== 'ok' ? ': ' + msg : ''}` : `${texto} falhou: ${msg}`, ok);
  return { ok, msg };
};
const registrarResultado = (id, ok, msg) => store.atualizar(l => { const t = l.find(x => x.id === id); if (t) t.ultima = { em: new Date().toISOString(), ok, msg: String(msg).slice(0, 300) }; });

// relogio: a cada 15 s confere se alguma tarefa vence neste minuto (cada uma roda uma vez por horario)
const rodadas = new Set();   // "id|2026-10-06 05:00"
const chaveMinuto = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm(d)}`;
const tique = () => {
  const agora = new Date(), minuto = hhmm(agora), chaveDia = chaveMinuto(agora);
  for (const k of rodadas) if (!k.endsWith('|' + chaveDia)) rodadas.delete(k);   // so as deste minuto importam
  for (const t of ler()) {
    if (!t.ativa || t.hora !== minuto || !t.dias.includes(agora.getDay())) continue;
    const chave = `${t.id}|${chaveDia}`;
    // "ultima" neste minuto: ja rodou, mesmo que num NervOS anterior (ex.: a tarefa que reinicia o NervOS
    // rodaria de novo no processo novo, que abre ainda dentro do mesmo minuto)
    if (rodadas.has(chave) || (t.ultima && t.ultima.em && chaveMinuto(new Date(t.ultima.em)) === chaveDia)) continue;
    rodadas.add(chave);
    executar(t).catch(() => { });
  }
};
const iniciarRelogio = () => setInterval(tique, 15000).unref();

// ---- cadastro ----
// o rodizio apaga as copias antigas pelo prefixo: duas tarefas com o mesmo prefixo na mesma pasta apagariam as
// copias uma da outra (ex.: "Backup diário" e "Backup diario"). A segunda ganha "-2", "-3"...
const mesmaPasta = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';
const prefixoLivre = (l, t) => {
  if (!t.backup) return;
  const base = t.backup.prefixo.slice(0, 36);
  const usado = p => l.some(o => o.id !== t.id && o.backup && o.backup.prefixo === p && mesmaPasta(o.backup.destino, t.backup.destino));
  for (let n = 2; usado(t.backup.prefixo); n++) t.backup.prefixo = `${base}-${n}`;
};
const listar = () => ler().map(t => ({ ...t, descricao: descrever(t), proxima: proxima(t), rodando: emExecucao.has(t.id) }));
const criar = (body, user) => {
  const t = { id: crypto.randomBytes(5).toString('hex'), ...validar(body, user), criadaPor: user.usuario, criadaEm: new Date().toISOString(), ultima: null };
  store.atualizar(l => { prefixoLivre(l, t); l.push(t); });
  return t;
};
const editar = (id, body, user) => {
  const dados = validar(body, user);
  return store.atualizar(l => { const t = l.find(x => x.id === id); if (!t) throw erro(404, 'Tarefa não encontrada'); Object.assign(t, dados); prefixoLivre(l, t); return t; });
};
const remover = id => store.atualizar(l => { const i = l.findIndex(x => x.id === id); if (i < 0) throw erro(404, 'Tarefa não encontrada'); return l.splice(i, 1)[0]; });
// app desinstalado: tarefas que controlam ou fazem backup dos containers/volumes dele so dariam erro
const esquecerApp = (containers, volumes) => store.atualizar(l => {
  const doApp = t => (t.alvo.tipo === 'container' && containers.includes(t.alvo.nome))
    || (t.alvo.tipo === 'backup' && !!t.backup && ((t.backup.fonte === 'container' && containers.includes(t.backup.origem)) || (t.backup.fonte === 'volume' && volumes.includes(t.backup.origem))));
  const removidas = l.filter(doApp);
  for (const t of removidas) l.splice(l.indexOf(t), 1);
  return removidas.map(t => t.nome);
});
const buscar = id => { const t = ler().find(x => x.id === id); if (!t) throw erro(404, 'Tarefa não encontrada'); return t; };

module.exports = { listar, criar, editar, remover, esquecerApp, buscar, executar, iniciarRelogio, descrever, tique, visivel, rodando: id => emExecucao.has(id) };
