// Usuarios, perfis (grupos de permissoes) e sessoes de login
const crypto = require('crypto');
const config = require('./config');
const { criarStore } = require('./store');
const { erro, dentroDe, protegido } = require('./util');
const discos = require('./discos');

// ---- catalogo de permissoes (o painel monta a tela de perfis a partir desta lista) ----
const PERMISSOES = [
  { id: 'monitor.ver', grupo: 'Início', nome: 'Ver status do sistema (CPU, memória, discos)' },
  { id: 'containers.ver', grupo: 'Containers', nome: 'Ver containers e logs' },
  { id: 'containers.controlar', grupo: 'Containers', nome: 'Iniciar, parar e reiniciar' },
  { id: 'containers.remover', grupo: 'Containers', nome: 'Remover containers' },
  { id: 'containers.atualizar', grupo: 'Containers', nome: 'Atualizar containers (baixa a versão nova e recria)' },
  { id: 'loja.instalar', grupo: 'Loja', nome: 'Ver a loja e instalar apps' },
  { id: 'loja.gerenciar', grupo: 'Loja', nome: 'Importar e remover bibliotecas de apps', perigosa: true },
  { id: 'projetos.ver', grupo: 'Projetos', nome: 'Ver projetos e logs' },
  { id: 'projetos.controlar', grupo: 'Projetos', nome: 'Iniciar, parar e reiniciar' },
  { id: 'projetos.gerenciar', grupo: 'Projetos', nome: 'Adicionar, editar e remover', perigosa: true },
  { id: 'processos.ver', grupo: 'Processos', nome: 'Ver processos' },
  { id: 'processos.encerrar', grupo: 'Processos', nome: 'Encerrar processos', perigosa: true },
  { id: 'arquivos.ver', grupo: 'Arquivos', nome: 'Navegar e baixar' },
  { id: 'arquivos.editar', grupo: 'Arquivos', nome: 'Enviar, criar pastas, renomear, copiar e editar' },
  { id: 'arquivos.apagar', grupo: 'Arquivos', nome: 'Apagar arquivos e pastas' },
  { id: 'tarefas.gerenciar', grupo: 'Tarefas', nome: 'Criar, editar e executar tarefas agendadas', perigosa: true },
  { id: 'atividades.ver', grupo: 'Administração', nome: 'Ver o registro de atividades' },
  { id: 'usuarios.gerenciar', grupo: 'Administração', nome: 'Gerenciar usuários e perfis', perigosa: true },
  { id: 'sistema.gerenciar', grupo: 'Administração', nome: 'Reiniciar o NervOS e configurar a inicialização', perigosa: true }
];
const IDS = new Set(PERMISSOES.map(p => p.id));
const ADMIN = 'admin';   // perfil fixo com todas as permissoes

// ---- senhas (scrypt, sem dependencias externas) ----
const hashSenha = senha => {
  const sal = crypto.randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${crypto.scryptSync(String(senha), sal, 64).toString('hex')}`;
};
const conferirSenha = (senha, hash) => {
  const [alg, sal, h] = String(hash || '').split('$');
  if (alg !== 'scrypt' || !sal || !h) return false;
  const esperado = Buffer.from(h, 'hex'), obtido = crypto.scryptSync(String(senha), Buffer.from(sal, 'hex'), esperado.length);
  return crypto.timingSafeEqual(esperado, obtido);
};
const validarSenha = s => { if (typeof s !== 'string' || s.length < 6) throw erro(400, 'A senha precisa ter pelo menos 6 caracteres'); };

// ---- dados (usuarios.json). Na primeira vez cria o admin informado no terminal (src/primeiro-acesso.js) ----
const dadosIniciais = () => ({
  perfis: [
    { id: ADMIN, nome: 'Administrador', descricao: 'Acesso total ao NervOS', permissoes: [...IDS], pastas: [], sistema: true },
    { id: 'visualizador', nome: 'Visualizador', descricao: 'Só acompanha o servidor, sem alterar nada', permissoes: ['monitor.ver', 'containers.ver', 'projetos.ver', 'processos.ver'], pastas: [] }
  ],
  usuarios: [{ usuario: config.USUARIO_INICIAL.trim().toLowerCase(), perfil: ADMIN, hash: hashSenha(config.SENHA_INICIAL), ativo: true, criadoEm: new Date().toISOString() }]
});
const store = criarStore(config.ARQ_USUARIOS, dadosIniciais);
if (!store.existe()) {
  store.gravar(dadosIniciais());
  console.log(`[NervOS] usuarios.json criado com o administrador "${config.USUARIO_INICIAL.toLowerCase()}". Agora a senha é gerenciada pelo painel.`);
}

const permissoesDo = (perfil) => perfil && perfil.id === ADMIN ? [...IDS] : (perfil ? perfil.permissoes.filter(p => IDS.has(p)) : []);
// acesso a arquivos do perfil: discos inteiros liberados + pastas especificas (em discos bloqueados)
// O Administrador sempre ve todos os discos. Perfis criados antes da escolha por disco (sem o campo
// "discos") continuam como eram: pastas vazias = as pastas do PASTAS do iniciar.bat.
const acessoDo = (perfil) => {
  if (!perfil) return { todos: false, discos: [], pastas: [] };
  if (perfil.id === ADMIN) return { todos: true, discos: discos.listar(), pastas: [] };
  if (Array.isArray(perfil.discos)) return { todos: false, discos: perfil.discos, pastas: perfil.pastas || [] };
  const base = (perfil.pastas || []).length ? perfil.pastas : config.PASTAS;
  return { todos: false, discos: base.filter(p => discos.ehDisco(p)), pastas: base.filter(p => !discos.ehDisco(p)) };
};
// apps que o perfil pode ver e controlar (Inicio, Containers, Projetos, Graficos, Tarefas). null = todos
const appsDo = (perfil) => {
  if (!perfil || perfil.id === ADMIN || !perfil.apps) return null;
  return { containers: perfil.apps.containers || [], projetos: perfil.apps.projetos || [] };
};
const podeApp = (user, tipo, nome) => !user.apps || user.apps[tipo === 'container' ? 'containers' : 'projetos'].includes(nome);

const pastasDo = (perfil) => {
  const a = acessoDo(perfil);
  return [...a.discos, ...a.pastas.filter(p => !a.discos.some(d => dentroDe(p, d)))];
};

// ---- sessoes: em memoria e salvas em sessoes.json, para reiniciar o NervOS sem deslogar ninguem ----
// guarda so o hash do token: quem ler o arquivo nao consegue usar as sessoes
const sessoes = new Map();   // sha256(token) -> { usuario, expira }
const DURACAO = config.SESSAO_HORAS * 3600 * 1000;
const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const arqSessoes = criarStore(config.ARQ_SESSOES, []);
try { for (const [h, s] of arqSessoes.ler()) if (s && s.expira > Date.now()) sessoes.set(h, s); } catch { }
const salvarSessoes = () => {
  const agora = Date.now();
  try { arqSessoes.gravar([...sessoes].filter(([, s]) => s.expira > agora)); } catch (e) { console.error('[NervOS] não foi possível salvar as sessões:', e.message); }
};
let salvarTimer = null;
const salvarLogo = () => { clearTimeout(salvarTimer); salvarTimer = setTimeout(salvarSessoes, 2000); salvarTimer.unref(); };
const novaSessao = usuario => { const t = crypto.randomBytes(24).toString('hex'); sessoes.set(hashToken(t), { usuario, expira: Date.now() + DURACAO }); salvarLogo(); return t; };
const encerrarSessoes = (usuario, exceto) => {
  const h = exceto ? hashToken(exceto) : null;
  for (const [k, s] of sessoes) if (s.usuario === usuario && k !== h) sessoes.delete(k);
  salvarLogo();
};
setInterval(() => { const agora = Date.now(); for (const [k, s] of sessoes) if (s.expira < agora) sessoes.delete(k); salvarSessoes(); }, 5 * 60 * 1000).unref();

const tokenDe = req => (req.headers.authorization || '').replace(/^Bearer /, '') || req.query.token || '';

// middleware: confere o token e preenche req.user com perfil e permissoes atuais
// (le o usuarios.json a cada requisicao, entao mudar um perfil vale na hora)
const autenticar = (req, res, next) => {
  const token = tokenDe(req), h = hashToken(token), s = sessoes.get(h);
  if (!s || s.expira < Date.now()) { sessoes.delete(h); return res.status(401).json({ erro: 'Não autenticado' }); }
  let dados;
  try { dados = store.ler(); } catch (e) { return res.status(500).json({ erro: e.message }); }
  const u = dados.usuarios.find(x => x.usuario === s.usuario);
  if (!u || !u.ativo) { encerrarSessoes(s.usuario); return res.status(401).json({ erro: 'Usuário desativado' }); }
  s.expira = Date.now() + DURACAO;   // sessao renova enquanto estiver em uso
  const perfil = dados.perfis.find(p => p.id === u.perfil);
  // a pasta do NervOS so e liberada para o perfil Administrador (nem como raiz de outro perfil)
  const protegidas = perfil && perfil.id === ADMIN ? [] : config.PROTEGIDAS;
  req.user = { usuario: u.usuario, token, perfil: perfil ? { id: perfil.id, nome: perfil.nome } : null, permissoes: new Set(permissoesDo(perfil)), pastas: [], protegidas, apps: appsDo(perfil) };
  req.user.pastas = pastasDo(perfil).filter(p => !protegido(p, req.user));
  next();
};

// middleware: exige pelo menos uma das permissoes
const exigir = (...perms) => (req, res, next) =>
  perms.some(p => req.user.permissoes.has(p)) ? next() : res.status(403).json({ erro: 'Seu perfil não tem permissão para isso' });

// ---- protecao contra tentativa de senha: 5 erros seguidos bloqueiam o IP por 1 min (dobrando ate 15 min) ----
const tentativas = new Map();   // ip -> { falhas, ate }
const bloqueadoAte = ip => { const t = tentativas.get(ip); return t && t.ate > Date.now() ? t.ate : 0; };
const registrarFalha = ip => {
  const t = tentativas.get(ip) || { falhas: 0, ate: 0 };
  t.falhas++;
  if (t.falhas >= 5) t.ate = Date.now() + Math.min(15 * 60, 60 * 2 ** (t.falhas - 5)) * 1000;
  tentativas.set(ip, t);
};

const login = (usuario, senha, ip) => {
  const ate = bloqueadoAte(ip);
  if (ate) throw erro(429, `Muitas tentativas. Tente de novo em ${Math.ceil((ate - Date.now()) / 1000)} s`);
  const nome = String(usuario || '').trim().toLowerCase();
  const u = store.ler().usuarios.find(x => x.usuario === nome);
  if (!u || !conferirSenha(senha, u.hash) || !u.ativo) {
    registrarFalha(ip);
    throw erro(401, u && !u.ativo && conferirSenha(senha, u.hash) ? 'Usuário desativado' : 'Usuário ou senha incorretos');
  }
  tentativas.delete(ip);
  store.atualizar(d => { const x = d.usuarios.find(y => y.usuario === nome); if (x) x.ultimoAcesso = new Date().toISOString(); });
  return novaSessao(nome);
};
const logout = token => { sessoes.delete(hashToken(token)); salvarLogo(); };

module.exports = {
  PERMISSOES, IDS, ADMIN, store, hashSenha, conferirSenha, validarSenha,
  autenticar, exigir, login, logout, encerrarSessoes, permissoesDo, salvarSessoes, acessoDo, appsDo, podeApp
};
