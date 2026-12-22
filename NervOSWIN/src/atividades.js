// Registro de atividades: quem fez o que e quando ("maria parou o container crafty")
// Guarda as ultimas MAX entradas em atividades.json (as mais antigas saem sozinhas).
const config = require('./config');
const { criarStore } = require('./store');

const MAX = 5000;
const store = criarStore(config.ARQ_ATIVIDADES, [], { compacto: true });   // ate 5000 linhas, regravado a cada atividade
let lista;
try { lista = store.ler(); } catch (e) { console.error('[NervOS]', e.message); lista = []; }

// grava em lote: varias atividades seguidas viram uma escrita so
let gravarTimer = null;
const gravarLogo = () => {
  if (gravarTimer) return;
  gravarTimer = setTimeout(() => { gravarTimer = null; try { store.gravar(lista); } catch (e) { console.error('[NervOS] atividades:', e.message); } }, 1000);
  gravarTimer.unref();
};

// tipo: login | containers | projetos | loja | arquivos | usuarios | sistema | tarefas | processos
const registrar = (usuario, tipo, texto, ok = true) => {
  lista.push({ em: new Date().toISOString(), usuario: usuario || 'sistema', tipo, texto: String(texto).slice(0, 300), ok });
  if (lista.length > MAX) lista.splice(0, lista.length - MAX);
  gravarLogo();
};

// middleware: req.atividade(tipo, texto) so e gravada se a resposta der certo (status < 400)
const middleware = (req, res, next) => {
  const pendentes = [];
  req.atividade = (tipo, texto) => pendentes.push([tipo, texto]);
  res.on('finish', () => {
    if (res.statusCode < 400) for (const [tipo, texto] of pendentes) registrar(req.user && req.user.usuario, tipo, texto);
  });
  next();
};

// comandos digitados no terminal do Windows podem ter senhas: so quem tambem pode abrir o terminal ve o texto
const TERMINAL = /^(terminal \([^)]*\)): [\s\S]*$/;
const mascarar = a => a.tipo === 'sistema' && TERMINAL.test(a.texto) ? { ...a, texto: a.texto.replace(TERMINAL, '$1: (comando oculto)') } : a;
// numeros do topo da aba: ultimas 24 h, quantas por tipo e por dia (14 dias, pelo relogio do servidor)
const chaveDia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const resumo = () => {
  const desde = Date.now() - 864e5, dias = [], idx = new Map(), porTipo = {}, pessoas = new Set();
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i); idx.set(chaveDia(d), dias.length); dias.push({ dia: chaveDia(d), n: 0, falhas: 0 }); }
  let h24 = 0, falhas24 = 0;
  for (const a of lista) {
    porTipo[a.tipo] = (porTipo[a.tipo] || 0) + 1;
    const t = new Date(a.em), falhou = a.ok === false;
    if (t.getTime() >= desde) { h24++; if (falhou) falhas24++; if (a.usuario !== 'sistema') pessoas.add(a.usuario); }
    const i = idx.get(chaveDia(t)); if (i != null) { dias[i].n++; if (falhou) dias[i].falhas++; }
  }
  return { h24, falhas24, pessoas24: pessoas.size, porTipo, dias };
};
const consultar = ({ q = '', usuario = '', tipo = '', falhas = '', pag = 1, por = 50 } = {}, { ocultarTerminal = false } = {}) => {
  const termo = String(q).trim().toLowerCase();
  const filt = (ocultarTerminal ? lista.map(mascarar) : lista).filter(a => (!usuario || a.usuario === usuario) && (!tipo || a.tipo === tipo) && (!falhas || a.ok === false)
    && (!termo || `${a.usuario} ${a.texto}`.toLowerCase().includes(termo))).reverse();   // mais recentes primeiro
  por = Math.min(200, Math.max(1, Number(por) || 50));
  const paginas = Math.max(1, Math.ceil(filt.length / por));
  pag = Math.min(paginas, Math.max(1, Number(pag) || 1));
  return { total: filt.length, pagina: pag, paginas, itens: filt.slice((pag - 1) * por, pag * por), usuarios: [...new Set(lista.map(a => a.usuario))].sort(), resumo: resumo() };
};

// apps instalados pela Loja que nao foram removidos/desinstalados pelo NervOS depois (em ordem do registro):
// container -> { app (nome do app na loja), em }. Usado pela Loja para sugerir reinstalar (src/memoria.js)
const instalacoes = () => {
  const r = new Map();
  for (const a of lista) {
    if (a.ok === false) continue;
    let m = a.tipo === 'loja' && /^instalou (.+) como "(.+)"$/.exec(a.texto);
    if (m) { r.set(m[2], { app: m[1], em: a.em }); continue; }
    m = a.tipo === 'containers' && /^(?:removeu o container (\S+)|desinstalou o app (\S+) \()/.exec(a.texto);
    if (m) r.delete(m[1] || m[2]);
  }
  return r;
};

const gravarAgora =() => { clearTimeout(gravarTimer); gravarTimer = null; try { store.gravar(lista); } catch { } };

module.exports = { registrar, middleware, consultar, gravarAgora, instalacoes };
