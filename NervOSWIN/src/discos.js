// Discos do sistema: quais existem (C:\, D:\, ...) e quanto espaco cada um usa
const fs = require('fs'), path = require('path');
const si = require('systeminformation');

const ehWindows = process.platform === 'win32';
const mesmo = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';   // no Windows nao diferencia maiusculas

// raizes dos discos, ex.: ['C:\\', 'D:\\']; DISCOS=... (separado por ;) substitui a deteccao
// A lista e atualizada a cada 30 s em segundo plano: conferir C: a Z: na hora podia travar o painel por segundos
// (ex.: unidade de rede desconectada). So a primeira vez, ao abrir o NervOS, confere na hora.
const LETRAS = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(x => `${x}:\\`);
const fixa = () => process.env.DISCOS ? process.env.DISCOS.split(';').map(s => s.trim()).filter(Boolean).map(p => path.resolve(p)) : ehWindows ? null : ['/'];
let cacheLista = null;
const listar = () => cacheLista || (cacheLista = fixa() || LETRAS.filter(r => { try { fs.accessSync(r); return true; } catch { return false; } }));

// uso e rotulo coletados em segundo plano (no Windows a coleta e lenta)
let uso = [], rotulos = {};
const lento = (fn, ms) => { let ocupado = false; const rodar = async () => { if (ocupado) return; ocupado = true; try { await fn(); } catch { } ocupado = false; }; rodar(); setInterval(rodar, ms).unref(); };
lento(async () => { cacheLista = fixa() || (await Promise.all(LETRAS.map(r => fs.promises.access(r).then(() => r, () => null)))).filter(Boolean); }, 30000);
lento(async () => {
  uso = (await si.fsSize()).map(d => ({ ponto: d.mount, raiz: ehWindows ? d.mount.replace(/[\\/]*$/, '\\') : d.mount, usado: d.used, total: d.size, tipo: d.type }));
}, 30000);
lento(async () => {
  const r = {};
  for (const b of await si.blockDevices()) if (b.mount && b.label) r[ehWindows ? b.mount.replace(/[\\/]*$/, '\\').toUpperCase() : b.mount] = b.label;
  rotulos = r;
}, 120000);

const rotuloDe = raiz => rotulos[ehWindows ? raiz.toUpperCase() : raiz] || '';
const usoDe = raiz => uso.find(u => mesmo(u.raiz, raiz)) || null;

// para a aba Inicio: todos os pontos montados com uso
const usoTodos = () => uso.map(u => ({ ...u, rotulo: rotuloDe(u.raiz) }));
// para Arquivos e perfis: cada disco com rotulo e uso (quando ja coletado)
const info = () => listar().map(raiz => { const u = usoDe(raiz); return { raiz, rotulo: rotuloDe(raiz), usado: u ? u.usado : null, total: u ? u.total : null }; });
const ehDisco = p => listar().some(d => mesmo(d, p));

module.exports = { listar, info, usoTodos, usoDe, rotuloDe, ehDisco, mesmo };
