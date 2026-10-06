// Registro de atividades: quem fez o que e quando ("maria parou o container crafty")
// Guarda as ultimas MAX entradas em atividades.json (as mais antigas saem sozinhas).
const config = require('./config');
const { criarStore } = require('./store');

const MAX = 5000;
const store = criarStore(config.ARQ_ATIVIDADES, []);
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

const consultar = ({ q = '', usuario = '', tipo = '', pag = 1, por = 50 } = {}) => {
  const termo = String(q).trim().toLowerCase();
  const filt = lista.filter(a => (!usuario || a.usuario === usuario) && (!tipo || a.tipo === tipo)
    && (!termo || `${a.usuario} ${a.texto}`.toLowerCase().includes(termo))).reverse();   // mais recentes primeiro
  por = Math.min(200, Math.max(1, Number(por) || 50));
  const paginas = Math.max(1, Math.ceil(filt.length / por));
  pag = Math.min(paginas, Math.max(1, Number(pag) || 1));
  return { total: filt.length, pagina: pag, paginas, itens: filt.slice((pag - 1) * por, pag * por), usuarios: [...new Set(lista.map(a => a.usuario))].sort() };
};

const gravarAgora = () => { clearTimeout(gravarTimer); gravarTimer = null; try { store.gravar(lista); } catch { } };

module.exports = { registrar, middleware, consultar, gravarAgora };
