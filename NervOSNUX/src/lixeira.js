// Lixeira: apagar pelo painel move o item para a pasta oculta .nervos-lixeira na raiz do MESMO disco
// (mover dentro do disco e instantaneo, ate para pastas enormes). O indice fica em lixeira.json.
// Itens com mais de N dias (padrao 30, ajustavel na propria tela) sao apagados de vez sozinhos.
const fs = require('fs'), fsp = fs.promises, path = require('path'), crypto = require('crypto');
const { execFile } = require('child_process');
const config = require('./config');
const { criarStore } = require('./store');
const { erro, seguro, LIXEIRA } = require('./util');

const store = criarStore(config.ARQ_LIXEIRA, []);
const ajustes = criarStore(config.ARQ_AJUSTES, {});
const DIAS_PADRAO = 30;

const ler = () => { try { return store.ler(); } catch (e) { console.error('[NervOS]', e.message); return []; } };
const dias = () => { try { const d = Number(ajustes.ler().lixeiraDias); return Number.isInteger(d) && d >= 0 && d <= 3650 ? d : DIAS_PADRAO; } catch { return DIAS_PADRAO; } };
const definirDias = d => {
  d = Number(d);
  if (!Number.isInteger(d) || d < 0 || d > 3650) throw erro(400, 'Informe de 0 a 3650 dias (0 = nunca apagar sozinho)');
  ajustes.atualizar(a => { a.lixeiraDias = d; });
  return d;
};
const pastaDe = alvo => path.join(path.parse(alvo).root, LIXEIRA);
const expiraEm = (i, d = dias()) => d ? new Date(new Date(i.em).getTime() + d * 86400000).toISOString() : null;
// a pasta do id fica vazia depois de restaurar/apagar: tira ela tambem
const limparPastaId = i => { try { fs.rmdirSync(path.dirname(i.caminho)); } catch { } };
const tirarDoIndice = id => store.atualizar(l => { const k = l.findIndex(x => x.id === id); if (k >= 0) l.splice(k, 1); });

// o usuario so ve o que ele poderia acessar no lugar original (mesmas regras de pastas e da pasta do NervOS)
const podeVer = (i, user) => { try { seguro(i.original, user); return true; } catch { return false; } };
const buscar = (id, user) => {
  const i = ler().find(x => x.id === id);
  if (!i || !podeVer(i, user)) throw erro(404, 'Item não encontrado na lixeira');
  return i;
};

const MOTIVOS = { EBUSY: 'o item está em uso por outro programa', EPERM: 'sem permissão ou item em uso', EACCES: 'sem permissão', EXDEV: 'disco diferente', EROFS: 'disco somente leitura' };
const mover = (alvo, usuario) => {
  const st = fs.statSync(alvo);
  const dir = pastaDe(alvo), id = crypto.randomBytes(6).toString('hex');
  const destino = path.join(dir, id, path.basename(alvo));
  const nova = !fs.existsSync(dir);
  try {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    if (nova && process.platform === 'win32') execFile('attrib', ['+h', dir], { windowsHide: true }, () => { });   // pasta oculta no Explorer
    fs.renameSync(alvo, destino);
  } catch (e) {
    try { fs.rmdirSync(path.dirname(destino)); } catch { }
    throw erro(409, `Não foi possível mover para a lixeira (${MOTIVOS[e.code] || e.message}). Marque "Apagar definitivamente" para apagar sem passar pela lixeira.`);
  }
  const item = { id, nome: path.basename(alvo), original: alvo, caminho: destino, pasta: st.isDirectory(), tam: st.isDirectory() ? null : st.size, em: new Date().toISOString(), por: usuario };
  store.atualizar(l => { l.push(item); });
  return item;
};

const listar = user => {
  const d = dias();
  return ler().filter(i => podeVer(i, user)).map(i => ({ ...i, caminho: undefined, existe: fs.existsSync(i.caminho), expira: expiraEm(i, d) }))
    .sort((a, b) => b.em.localeCompare(a.em));
};

const restaurar = (id, user) => {
  const i = buscar(id, user);
  if (!fs.existsSync(i.caminho)) { tirarDoIndice(id); throw erro(410, 'O item não está mais na lixeira (foi apagado fora do NervOS)'); }
  if (fs.existsSync(i.original)) throw erro(409, `Já existe um item em ${i.original}. Renomeie ou apague esse item antes de restaurar.`);
  try {
    fs.mkdirSync(path.dirname(i.original), { recursive: true });   // a pasta de origem pode ter sido apagada depois
    fs.renameSync(i.caminho, i.original);
  } catch (e) { throw erro(409, `Não foi possível restaurar (${MOTIVOS[e.code] || e.message})`); }
  limparPastaId(i);
  tirarDoIndice(id);
  return i;
};

// assincrono: apagar uma pasta enorme nao trava o painel (o Node atende tudo numa linha so)
const apagarItem = async i => {
  await fsp.rm(i.caminho, { recursive: true, force: true });
  limparPastaId(i);
};
const tirarVarios = ids => { if (ids.length) { const s = new Set(ids); store.atualizar(l => { for (let k = l.length - 1; k >= 0; k--) if (s.has(l[k].id)) l.splice(k, 1); }); } };
const apagarDeVez = async (id, user) => {
  const i = buscar(id, user);
  try { await apagarItem(i); } catch (e) { throw erro(409, `Não foi possível apagar (${MOTIVOS[e.code] || e.message})`); }
  tirarDoIndice(id);
  return i;
};
// esvazia so o que o usuario consegue ver; o que estiver em uso fica para a proxima
const esvaziar = async user => {
  let falhas = 0;
  const saiu = [];
  for (const i of ler().filter(x => podeVer(x, user))) { try { await apagarItem(i); saiu.push(i.id); } catch { falhas++; } }
  tirarVarios(saiu);
  return { apagados: saiu.length, falhas };
};

// limpeza automatica: itens vencidos e entradas cujo arquivo sumiu
let limpando = false;
const limparVencidos = async () => {
  if (limpando) return;
  limpando = true;
  const d = dias(), agora = Date.now(), saiu = [];
  try {
    for (const i of ler()) {
      if (!fs.existsSync(i.caminho)) { saiu.push(i.id); continue; }
      if (!d || agora - new Date(i.em).getTime() < d * 86400000) continue;
      try { await apagarItem(i); saiu.push(i.id); console.log(`[NervOS] lixeira: apagado de vez ${i.original} (mais de ${d} dias)`); }
      catch (e) { console.error(`[NervOS] lixeira: não foi possível apagar ${i.caminho}: ${e.message}`); }
    }
  } finally { tirarVarios(saiu); limpando = false; }
};
const iniciarLimpeza = () => {
  const rodar = () => limparVencidos().catch(e => console.error('[NervOS] lixeira:', e.message));
  setTimeout(rodar, 60 * 1000).unref();
  setInterval(rodar, 3600 * 1000).unref();
};

module.exports = { mover, listar, restaurar, apagarDeVez, esvaziar, dias, definirDias, iniciarLimpeza };
