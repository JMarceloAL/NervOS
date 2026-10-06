// Tarefas agendadas: "reiniciar o container X todo dia as 05:00", "parar o projeto Y de segunda a sexta as 23:30"
const crypto = require('crypto');
const config = require('./config');
const { criarStore } = require('./store');
const { erro } = require('./util');
const atividades = require('./atividades');

const store = criarStore(config.ARQ_TAREFAS, []);
const ACOES = { start: 'iniciar', stop: 'parar', restart: 'reiniciar' };
const TIPOS = { container: 'o container', projeto: 'o projeto', nervos: 'o NervOS' };
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const NOME_APP = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;

const ler = () => { try { return store.ler(); } catch (e) { console.error('[NervOS]', e.message); return []; } };
const pad = n => String(n).padStart(2, '0');
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const descrever = t => `${ACOES[t.acao]} ${TIPOS[t.alvo.tipo]}${t.alvo.tipo === 'nervos' ? '' : ' ' + t.alvo.nome}`;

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

const validar = (body, user) => {
  const nome = String(body.nome || '').trim().slice(0, 60);
  const alvo = body.alvo || {};
  if (!TIPOS[alvo.tipo]) throw erro(400, 'Escolha o que a tarefa controla');
  if (alvo.tipo !== 'nervos' && !NOME_APP.test(String(alvo.nome || ''))) throw erro(400, 'Escolha o app');
  if (!ACOES[body.acao]) throw erro(400, 'Escolha a ação');
  if (alvo.tipo === 'nervos' && body.acao !== 'restart') throw erro(400, 'Para o NervOS só existe "reiniciar"');
  if (alvo.tipo === 'nervos' && !user.permissoes.has('sistema.gerenciar')) throw erro(403, 'Reiniciar o NervOS exige a permissão de Sistema');
  if (alvo.tipo !== 'nervos' && !require('./auth').podeApp(user, alvo.tipo, alvo.nome)) throw erro(403, 'Seu perfil não tem acesso a esse app');
  if (!HORA.test(String(body.hora || ''))) throw erro(400, 'Horário inválido (use HH:MM)');
  const dias = [...new Set((Array.isArray(body.dias) ? body.dias : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!dias.length) throw erro(400, 'Escolha pelo menos um dia da semana');
  const t = { alvo: { tipo: alvo.tipo, nome: alvo.tipo === 'nervos' ? '' : String(alvo.nome) }, acao: body.acao, hora: body.hora, dias, ativa: body.ativa !== false };
  return { ...t, nome: nome || descrever(t) };
};

// ---- execucao ----
const executar = async (t, quem) => {
  const texto = `tarefa "${t.nome}": ${descrever(t)}`;
  let ok = true, msg = 'ok';
  try {
    if (t.alvo.tipo === 'container') await require('./rotas/containers').acaoContainer(t.alvo.nome, t.acao);
    else if (t.alvo.tipo === 'projeto') require('./rotas/projetos').acaoProjeto(t.alvo.nome, t.acao);
    else {   // reiniciar o NervOS: grava o resultado antes de sair
      registrarResultado(t.id, true, 'ok');
      atividades.registrar(quem || 'agendador', 'tarefas', texto);
      atividades.gravarAgora();
      setTimeout(() => require('./sistema').reiniciar(), 500);
      return { ok: true, msg: 'reiniciando' };
    }
  } catch (e) { ok = false; msg = e.message; }
  registrarResultado(t.id, ok, msg);
  atividades.registrar(quem || 'agendador', 'tarefas', ok ? texto : `${texto} falhou: ${msg}`, ok);
  return { ok, msg };
};
const registrarResultado = (id, ok, msg) => store.atualizar(l => { const t = l.find(x => x.id === id); if (t) t.ultima = { em: new Date().toISOString(), ok, msg: String(msg).slice(0, 200) }; });

// relogio: a cada 15 s confere se alguma tarefa vence neste minuto (cada uma roda uma vez por horario)
const rodadas = new Set();   // "id|2026-10-06 05:00"
const tique = () => {
  const agora = new Date(), minuto = hhmm(agora), chaveDia = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())} ${minuto}`;
  for (const t of ler()) {
    if (!t.ativa || t.hora !== minuto || !t.dias.includes(agora.getDay())) continue;
    const chave = `${t.id}|${chaveDia}`;
    if (rodadas.has(chave)) continue;
    rodadas.add(chave);
    executar(t).catch(() => { });
  }
  if (rodadas.size > 500) rodadas.clear();
};
const iniciarRelogio = () => setInterval(tique, 15000).unref();

// ---- cadastro ----
const listar = () => ler().map(t => ({ ...t, descricao: descrever(t), proxima: proxima(t) }));
const criar = (body, user) => {
  const t = { id: crypto.randomBytes(5).toString('hex'), ...validar(body, user), criadaPor: user.usuario, criadaEm: new Date().toISOString(), ultima: null };
  store.atualizar(l => { l.push(t); });
  return t;
};
const editar = (id, body, user) => {
  const dados = validar(body, user);
  return store.atualizar(l => { const t = l.find(x => x.id === id); if (!t) throw erro(404, 'Tarefa não encontrada'); return Object.assign(t, dados); });
};
const remover = id => store.atualizar(l => { const i = l.findIndex(x => x.id === id); if (i < 0) throw erro(404, 'Tarefa não encontrada'); return l.splice(i, 1)[0]; });
const buscar = id => { const t = ler().find(x => x.id === id); if (!t) throw erro(404, 'Tarefa não encontrada'); return t; };

module.exports = { listar, criar, editar, remover, buscar, executar, iniciarRelogio, descrever, tique };
