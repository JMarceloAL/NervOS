const fs = require('fs'), path = require('path');

// erro com status HTTP: throw erro(404, 'Não encontrado')
const erro = (status, msg) => Object.assign(new Error(msg), { status });

// envolve uma rota async: qualquer erro vira { erro } com o status certo, e o servidor nunca cai
const rota = fn => (req, res) => Promise.resolve().then(() => fn(req, res)).catch(e => {
  const status = e.status || 500;
  if (status >= 500 && !(e.extra && e.extra.docker)) console.error(`[erro] ${req.method} ${req.originalUrl}:`, e.message);   // Docker fechado e situacao esperada: nao enche o log
  if (!res.headersSent) res.status(status).json({ erro: e.message || 'Erro interno', ...(e.extra || {}) });
});

// alvo esta dentro de base? (compara por partes do caminho, entao D:\Server2 nao passa por D:\Server)
const dentroDe = (alvo, base) => {
  const rel = path.relative(base, alvo);
  return rel === '' || (rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel));
};

// ---- pastas protegidas (a do proprio NervOS): user.protegidas vem vazio so para o Administrador ----
// caminho real no disco: desfaz atalhos/junctions e nomes curtos do Windows (NERVOS~1).
// Se ainda nao existe (pasta nova, upload), resolve a parte que existe e junta o resto.
const real = p => {
  const resto = [];
  for (let base = p; ;) {
    try { return path.join(fs.realpathSync.native(base), ...resto); } catch { }
    const pai = path.dirname(base);
    if (pai === base) return p;
    resto.unshift(path.basename(base)); base = pai;
  }
};
// o Windows ignora ponto/espaco no fim do nome ("NervOS." abre "NervOS")
const semPontoFinal = p => p.split(path.sep).map(s => s.replace(/[. ]+$/, '') || s).join(path.sep);
const formas = p => [...new Set([p, semPontoFinal(p), real(p)])];
const MSG_PROTEGIDA = 'A pasta do NervOS só pode ser acessada pelo Administrador';
// lixeira do NervOS (uma pasta oculta na raiz de cada disco): so pela tela Lixeira, nunca pelo navegador de arquivos
const LIXEIRA = '.nervos-lixeira';
const naLixeira = p => String(p).split(/[\\/]/).some(s => s.toLowerCase() === LIXEIRA);
// p esta dentro de uma pasta protegida?
const protegido = (p, user) => !!user.protegidas.length && formas(p).some(f => user.protegidas.some(b => dentroDe(f, b)));
// p e uma pasta protegida ou contem uma (ex.: D:\Server contem D:\Server\NervOS)?
const contemProtegida = (p, user) => !!user.protegidas.length && formas(p).some(f => user.protegidas.some(b => dentroDe(b, f)));
// para apagar/mover/copiar/montar pastas inteiras: nao deixa levar a pasta do NervOS junto
const semProtegida = (p, user) => { if (contemProtegida(p, user)) throw erro(403, 'Essa pasta contém a pasta do NervOS, que só o Administrador pode acessar'); return p; };

// resolve o caminho e garante que esta numa das pastas liberadas (e fora das protegidas)
const seguro = (p, user) => {
  if (!p) throw erro(400, 'Caminho não informado');
  const r = path.resolve(String(p));
  if (r.indexOf(':', 2) >= 0) throw erro(400, 'Caminho inválido');   // fluxos alternativos do NTFS (arquivo::$DATA)
  if (!user.pastas.some(b => dentroDe(r, b))) throw erro(403, 'Pasta não liberada para o seu perfil');
  // atalho/junction/link dentro de uma pasta liberada: o destino real tambem precisa estar numa pasta liberada
  const rr = real(r);
  if (rr !== r && !user.pastas.some(b => dentroDe(rr, b) || dentroDe(rr, real(b)))) throw erro(403, 'Esse caminho aponta para fora das pastas liberadas para o seu perfil');
  if (protegido(r, user)) throw erro(403, MSG_PROTEGIDA);
  if (naLixeira(r)) throw erro(403, 'A lixeira só pode ser aberta pelo botão Lixeira da aba Arquivos');
  return r;
};
const ehRaiz = (p, raizes) => raizes.some(b => path.relative(b, p) === '');

module.exports = { erro, rota, dentroDe, seguro, ehRaiz, protegido, contemProtegida, semProtegida, LIXEIRA, naLixeira };
