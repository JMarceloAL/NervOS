// Login, conta do proprio usuario e administracao de usuarios e perfis
const express = require('express');
const path = require('path');
const auth = require('../auth');
const discos = require('../discos');
const atividades = require('../atividades');
const { docker } = require('../docker');
const { rota, erro, dentroDe } = require('../util');

const { store, ADMIN, IDS, exigir } = auth;
const publico = express.Router();   // rotas sem login
const router = express.Router();

const USUARIO = /^[a-z0-9._-]{2,32}$/;
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
const semHash = ({ hash, ...u }) => u;

// depois de qualquer mudanca precisa sobrar um administrador ativo, senao ninguem consegue mais gerenciar o painel
const garantirAdmin = d => {
  if (!d.usuarios.some(u => u.ativo && u.perfil === ADMIN)) throw erro(400, 'Precisa existir pelo menos um administrador ativo');
};
// so o Administrador cria, edita ou da o perfil Administrador: senao quem gerencia usuarios viraria admin
// (e ganharia a pasta do NervOS, que e protegida)
const soAdmin = (req, msg) => { if (!req.user.perfil || req.user.perfil.id !== ADMIN) throw erro(403, msg); };
// permissoes extras liberadas direto no usuario (hoje so o terminal do servidor); so o Administrador concede
const permissoesExtraValidas = (body) => [...new Set((Array.isArray(body.permissoesExtra) ? body.permissoesExtra : []).filter(p => IDS.has(p)))];
// permissoes perigosas dao controle amplo do servidor (rodar programas, montar pastas em containers, terminal,
// gerenciar usuarios...): so o Administrador as coloca num perfil, edita um perfil que as tem ou da a alguem um
// perfil com alguma que a pessoa ainda nao tinha. Senao quem gerencia usuarios se daria qualquer poder.
const PERIGOSAS = new Map(auth.PERMISSOES.filter(p => p.perigosa).map(p => [p.id, p.nome]));
const perigosasDe = p => ((p && p.permissoes) || []).filter(x => PERIGOSAS.has(x));
const listaPerigosas = ids => ids.slice(0, 3).map(x => `"${PERIGOSAS.get(x)}"`).join(', ') + (ids.length > 3 ? ` e mais ${ids.length - 3}` : '');
const soAdminPerigosas = (req, novo, antigo) => {
  const antes = new Set(perigosasDe(antigo)), novas = perigosasDe(novo).filter(x => !antes.has(x));
  if (novas.length) soAdmin(req, `Só um Administrador pode liberar permissões perigosas: ${listaPerigosas(novas)}`);
};
// perfil com permissoes perigosas (antes ou depois da edicao): so o Administrador edita (nem tirar acesso a pastas
// de quem pode rodar programas faria sentido sem ele, e isso impede alguem de ampliar o proprio perfil)
const soAdminPerfilPerigoso = (req, novo, antigo) => {
  if (perigosasDe(novo).length || perigosasDe(antigo).length) soAdmin(req, 'Só um Administrador pode criar ou editar perfis com permissões perigosas');
};
// permissoes perigosas de um usuario (perfil + extras): trocar a senha dele daria essas permissoes a quem trocou
const perigosasDoUsuario = (d, u) => [...new Set([...perigosasDe(d.perfis.find(p => p.id === u.perfil)), ...(u.permissoesExtra || []).filter(x => PERIGOSAS.has(x))])];
const validarPerfilDados = (body) => {
  const nome = String(body.nome || '').trim();
  if (nome.length < 2 || nome.length > 40) throw erro(400, 'Nome do perfil: de 2 a 40 caracteres');
  const permissoes = [...new Set((Array.isArray(body.permissoes) ? body.permissoes : []).filter(p => IDS.has(p)))];
  // discos marcados = acesso ao disco inteiro; pastas = acesso so a elas (para discos bloqueados)
  const ehRaiz = p => discos.ehDisco(p) || path.parse(p).root === p;   // aceita disco desconectado (ex.: pendrive)
  const lista = v => [...new Set((Array.isArray(v) ? v : []).map(p => String(p).trim()).filter(Boolean))];
  const ds = lista(body.discos).map(p => path.resolve(p));
  const ruim = ds.find(d => !ehRaiz(d));
  if (ruim) throw erro(400, `${ruim} não é um disco do sistema`);
  const brutas = lista(body.pastas);
  const relativa = brutas.find(p => !path.isAbsolute(p));
  if (relativa) throw erro(400, `Use o caminho completo da pasta (ex.: /srv/compartilhado), não "${relativa}"`);
  const pastas = brutas.map(p => path.resolve(p)).filter(p => !ds.some(d => dentroDe(p, d)));   // pasta em disco ja liberado e redundante
  // apps: null = todos; { containers: [...], projetos: [...] } = so esses (por nome)
  let apps = null;
  if (body.apps && typeof body.apps === 'object') {
    const nomes = v => [...new Set((Array.isArray(v) ? v : []).map(n => String(n).trim()).filter(n => /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(n)))];
    apps = { containers: nomes(body.apps.containers), projetos: nomes(body.apps.projetos) };
  }
  return { nome, descricao: String(body.descricao || '').trim().slice(0, 120), permissoes, discos: ds, pastas, apps };
};

// ---- login / sessao ----
publico.post('/login', rota((req, res) => {
  const usuario = String(req.body.usuario || '').trim().toLowerCase().slice(0, 32);
  const ip = auth.ipDe(req);
  try {
    const token = auth.login(req.body.usuario, req.body.senha, req);
    atividades.registrar(usuario, 'login', `entrou (${ip})`);
    res.json({ token });
  } catch (e) {
    atividades.registrar(usuario || '?', 'login', `${e.status === 429 ? 'bloqueado por excesso de tentativas' : 'errou a senha'} (${ip})`, false);
    throw e;
  }
}));

router.post('/logout', (req, res) => { auth.logout(req.user.token); atividades.registrar(req.user.usuario, 'login', 'saiu'); res.json({ ok: true }); });

router.get('/me', (req, res) => res.json({
  usuario: req.user.usuario, perfil: req.user.perfil, permissoes: [...req.user.permissoes],
  trocarSenha: req.user.trocarSenha, todosApps: !req.user.apps,
  pastas: req.user.permissoes.has('arquivos.ver') ? req.user.pastas : []   // discos e pastas que abrem na aba Arquivos
}));

router.post('/me/senha', rota((req, res) => {
  const { atual, nova } = req.body;
  auth.validarSenha(nova);
  if (atual === nova) throw erro(400, 'A nova senha precisa ser diferente da atual');
  if (!auth.confirmarSenha(req.user.usuario, atual)) throw erro(400, 'Senha atual incorreta');   // erros seguidos bloqueiam a conta
  store.atualizar(d => {
    const u = d.usuarios.find(x => x.usuario === req.user.usuario);
    if (!u) throw erro(404, 'Usuário não encontrado');
    u.hash = auth.hashSenha(nova);
    delete u.trocarSenha;
  });
  auth.encerrarSessoes(req.user.usuario, req.user.token);   // desloga os outros aparelhos
  req.atividade('usuarios', req.user.trocarSenha ? 'criou a própria senha (troca pedida pelo administrador)' : 'trocou a própria senha');
  res.json({ ok: true });
}));

// ---- aparelhos conectados (sessoes) da propria conta ----
router.get('/me/sessoes', (req, res) => res.json(auth.listarSessoes(req.user.usuario, req.user.token)));
router.delete('/me/sessoes/:id', rota((req, res) => {
  const atual = auth.listarSessoes(req.user.usuario, req.user.token).find(s => s.atual);
  if (atual && atual.id === req.params.id) throw erro(400, 'Para encerrar esta sessão, use Sair');
  if (!auth.encerrarSessao(req.user.usuario, req.params.id)) throw erro(404, 'Sessão não encontrada (talvez já tenha saído)');
  req.atividade('login', 'desconectou um dos seus aparelhos');
  res.json({ ok: true });
}));
router.post('/me/sessoes/sair-dos-outros', (req, res) => {
  const n = auth.encerrarSessoes(req.user.usuario, req.user.token);
  req.atividade('login', `saiu de todos os outros aparelhos (${n})`);
  res.json({ ok: true, encerradas: n });
});

// ---- daqui pra baixo: so quem gerencia usuarios ----
router.use(['/permissoes', '/perfis', '/perfis-apps', '/usuarios'], exigir('usuarios.gerenciar'));

router.get('/permissoes', (req, res) => res.json({ permissoes: auth.PERMISSOES, discos: discos.info() }));

// apps que existem agora (para escolher no perfil): containers do Docker + projetos
router.get('/perfis-apps', rota(async (req, res) => {
  let containers = [];
  try { containers = (await docker.listContainers({ all: true })).map(c => c.Names[0].slice(1)).sort(); } catch { }   // Docker fechado: so os ja escolhidos
  res.json({ containers, projetos: require('./projetos').listar().map(p => p.nome).sort() });
}));

// ---- perfis ----
router.get('/perfis', rota((req, res) => {
  const d = store.ler();
  res.json(d.perfis.map(p => ({ ...p, permissoes: auth.permissoesDo(p), acesso: auth.acessoDo(p), usuarios: d.usuarios.filter(u => u.perfil === p.id).length })));
}));

router.post('/perfis', rota((req, res) => {
  const dados = validarPerfilDados(req.body);
  const id = slug(dados.nome);
  if (!id) throw erro(400, 'Nome do perfil inválido');
  soAdminPerfilPerigoso(req, dados);
  const perfil = store.atualizar(d => {
    if (d.perfis.some(p => p.id === id)) throw erro(409, 'Já existe um perfil com esse nome');
    const p = { id, ...dados };
    d.perfis.push(p);
    return p;
  });
  req.atividade('usuarios', `criou o perfil ${perfil.nome}`);
  res.json(perfil);
}));

router.put('/perfis/:id', rota((req, res) => {
  const dados = validarPerfilDados(req.body);
  const perfil = store.atualizar(d => {
    const p = d.perfis.find(x => x.id === req.params.id);
    if (!p) throw erro(404, 'Perfil não encontrado');
    if (p.sistema) throw erro(403, 'O perfil Administrador é fixo e sempre tem todas as permissões');
    soAdminPerfilPerigoso(req, dados, p);
    return Object.assign(p, dados);   // o id continua o mesmo, entao os usuarios seguem ligados
  });
  req.atividade('usuarios', `editou o perfil ${perfil.nome}`);
  res.json(perfil);
}));

router.delete('/perfis/:id', rota((req, res) => {
  store.atualizar(d => {
    const i = d.perfis.findIndex(x => x.id === req.params.id);
    if (i < 0) throw erro(404, 'Perfil não encontrado');
    if (d.perfis[i].sistema) throw erro(403, 'O perfil Administrador não pode ser excluído');
    const n = d.usuarios.filter(u => u.perfil === req.params.id).length;
    if (n) throw erro(409, `Esse perfil está em uso por ${n} usuário(s). Mude o perfil deles antes de excluir.`);
    d.perfis.splice(i, 1);
  });
  req.atividade('usuarios', `excluiu o perfil ${req.params.id}`);
  res.json({ ok: true });
}));

// ---- usuarios ----
router.get('/usuarios', rota((req, res) => res.json(store.ler().usuarios.map(u => ({ ...semHash(u), sessoes: auth.contarSessoes(u.usuario) })))));

router.post('/usuarios', rota((req, res) => {
  const usuario = String(req.body.usuario || '').trim().toLowerCase();
  if (!USUARIO.test(usuario)) throw erro(400, 'Usuário: 2 a 32 caracteres (letras minúsculas, números, ponto, hífen ou _)');
  auth.validarSenha(req.body.senha);
  if (req.body.perfil === ADMIN) soAdmin(req, 'Só um Administrador pode criar outro administrador');
  const extra = permissoesExtraValidas(req.body);
  if (extra.length) soAdmin(req, 'Só um Administrador pode liberar permissões extras (como o terminal do servidor) para outro usuário');
  const novo = store.atualizar(d => {
    if (d.usuarios.some(u => u.usuario === usuario)) throw erro(409, 'Esse usuário já existe');
    const doPerfil = d.perfis.find(p => p.id === req.body.perfil);
    if (!doPerfil) throw erro(400, 'Escolha um perfil válido');
    soAdminPerigosas(req, doPerfil);
    const u = { usuario, perfil: req.body.perfil, hash: auth.hashSenha(req.body.senha), ativo: req.body.ativo !== false, criadoEm: new Date().toISOString() };
    if (req.body.trocarSenha !== false) u.trocarSenha = true;   // a senha foi escolhida por outra pessoa: troca no 1o acesso
    if (extra.length) u.permissoesExtra = extra;
    d.usuarios.push(u);
    return u;
  });
  req.atividade('usuarios', `criou o usuário ${novo.usuario} (perfil ${novo.perfil})`);
  res.json(semHash(novo));
}));

// ---- sessoes de outro usuario ----
const contaAlvo = (req, acao) => {
  const u = store.ler().usuarios.find(x => x.usuario === req.params.usuario);
  if (!u) throw erro(404, 'Usuário não encontrado');
  if (acao && u.perfil === ADMIN && u.usuario !== req.user.usuario) soAdmin(req, 'Só um Administrador pode desconectar um administrador');
  return u;
};
router.get('/usuarios/:usuario/sessoes', rota((req, res) => res.json(auth.listarSessoes(contaAlvo(req).usuario, req.user.token))));
router.delete('/usuarios/:usuario/sessoes', rota((req, res) => {
  const u = contaAlvo(req, true);
  const n = auth.encerrarSessoes(u.usuario, u.usuario === req.user.usuario ? req.user.token : undefined);
  req.atividade('usuarios', `desconectou ${u.usuario} de todos os aparelhos (${n})`);
  res.json({ ok: true, encerradas: n });
}));
router.delete('/usuarios/:usuario/sessoes/:id', rota((req, res) => {
  const u = contaAlvo(req, true);
  if (!auth.encerrarSessao(u.usuario, req.params.id)) throw erro(404, 'Sessão não encontrada (talvez já tenha saído)');
  req.atividade('usuarios', `desconectou um aparelho de ${u.usuario}`);
  res.json({ ok: true });
}));

router.put('/usuarios/:usuario', rota((req, res) => {
  const { perfil, senha, ativo } = req.body;
  if (senha) auth.validarSenha(senha);
  const eu = req.params.usuario === req.user.usuario;
  const extra = req.body.permissoesExtra !== undefined ? permissoesExtraValidas(req.body) : undefined;
  if (extra !== undefined) soAdmin(req, 'Só um Administrador pode liberar permissões extras (como o terminal do servidor) para outro usuário');
  const u = store.atualizar(d => {
    const u = d.usuarios.find(x => x.usuario === req.params.usuario);
    if (!u) throw erro(404, 'Usuário não encontrado');
    if (u.perfil === ADMIN) soAdmin(req, 'Só um Administrador pode alterar a conta de um administrador');
    if (perfil === ADMIN) soAdmin(req, 'Só um Administrador pode dar o perfil Administrador');
    if (senha && !eu && perigosasDoUsuario(d, u).length) soAdmin(req, 'Só um Administrador pode trocar a senha de quem tem permissões perigosas');
    if (perfil !== undefined) {
      const doPerfil = d.perfis.find(p => p.id === perfil);
      if (!doPerfil) throw erro(400, 'Escolha um perfil válido');
      soAdminPerigosas(req, doPerfil, d.perfis.find(p => p.id === u.perfil));
      u.perfil = perfil;
    }
    if (ativo !== undefined) {
      if (eu && !ativo) throw erro(400, 'Você não pode desativar a sua própria conta');
      u.ativo = !!ativo;
    }
    if (senha) {
      u.hash = auth.hashSenha(senha);
      // senha redefinida por outra pessoa: pede para o dono criar a dele no proximo acesso
      if (req.body.trocarSenha && !eu) u.trocarSenha = true; else delete u.trocarSenha;
    }
    if (extra !== undefined) { if (extra.length) u.permissoesExtra = extra; else delete u.permissoesExtra; }
    garantirAdmin(d);
    return u;
  });
  if (senha || !u.ativo) auth.encerrarSessoes(u.usuario, eu ? req.user.token : undefined);   // senha trocada / conta desativada: derruba as sessoes
  req.atividade('usuarios', `editou o usuário ${u.usuario}${perfil !== undefined ? ` (perfil ${u.perfil})` : ''}${senha ? `, trocou a senha${u.trocarSenha ? ' (pediu troca no próximo acesso)' : ''}` : ''}${ativo === false ? ', desativou' : ''}`);
  res.json(semHash(u));
}));

router.delete('/usuarios/:usuario', rota((req, res) => {
  if (req.params.usuario === req.user.usuario) throw erro(400, 'Você não pode excluir a sua própria conta');
  store.atualizar(d => {
    const i = d.usuarios.findIndex(x => x.usuario === req.params.usuario);
    if (i < 0) throw erro(404, 'Usuário não encontrado');
    if (d.usuarios[i].perfil === ADMIN) soAdmin(req, 'Só um Administrador pode excluir um administrador');
    d.usuarios.splice(i, 1);
    garantirAdmin(d);
  });
  auth.encerrarSessoes(req.params.usuario);
  req.atividade('usuarios', `excluiu o usuário ${req.params.usuario}`);
  res.json({ ok: true });
}));

module.exports = { publico, router };
