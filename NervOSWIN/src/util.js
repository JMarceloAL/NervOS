const path = require('path');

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

// resolve o caminho e garante que esta numa das pastas liberadas
const seguro = (p, raizes) => {
  if (!p) throw erro(400, 'Caminho não informado');
  const r = path.resolve(String(p));
  if (!raizes.some(b => dentroDe(r, b))) throw erro(403, 'Pasta não liberada para o seu perfil');
  return r;
};
const ehRaiz = (p, raizes) => raizes.some(b => path.relative(b, p) === '');

module.exports = { erro, rota, dentroDe, seguro, ehRaiz };
