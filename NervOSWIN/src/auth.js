// Usuarios, perfis (grupos de permissoes) e sessoes de login
const crypto = require('crypto');
const config = require('./config');
const { criarStore } = require('./store');
const { erro, dentroDe, protegido } = require('./util');
const discos = require('./discos');

// ---- catalogo de permissoes (o painel monta a tela de perfis a partir desta lista) ----
const PERMISSOES = [
  { id: 'monitor.ver', grupo: 'Início', nome: 'Ver status do sistema (CPU, memória, discos, temperatura)' },
  { id: 'atalhos.ver', grupo: 'Início', nome: 'Ver a página Meus apps (atalhos dos apps com online/offline)' },
  { id: 'atalhos.gerenciar', grupo: 'Início', nome: 'Adicionar e remover links extras em Meus apps' },
  { id: 'containers.ver', grupo: 'Containers', nome: 'Ver containers e logs' },
  { id: 'containers.controlar', grupo: 'Containers', nome: 'Iniciar, parar e reiniciar' },
  { id: 'containers.remover', grupo: 'Containers', nome: 'Remover containers' },
  { id: 'containers.desinstalar', grupo: 'Containers', nome: 'Desinstalar apps (apaga containers, imagens, volumes com os dados e redes do app)', perigosa: true },
  { id: 'containers.atualizar', grupo: 'Containers', nome: 'Atualizar containers (baixa a versão nova e recria)' },
  { id: 'containers.editar', grupo: 'Containers', nome: 'Editar containers (portas, variáveis e pastas montadas; recria o container)', perigosa: true },
  { id: 'containers.terminal', grupo: 'Containers', nome: 'Abrir o terminal dos containers (rodar comandos dentro deles)', perigosa: true },
  { id: 'docker.limpar', grupo: 'Containers', nome: 'Apagar imagens, volumes e redes do Docker e limpar o que não está em uso', perigosa: true },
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
  { id: 'sistema.gerenciar', grupo: 'Administração', nome: 'Reiniciar o NervOS e configurar a inicialização', perigosa: true },
  { id: 'sistema.windows', grupo: 'Administração', nome: 'Reiniciar e desligar o Windows (tarefas agendadas)', perigosa: true },
  { id: 'sistema.terminal', grupo: 'Administração', nome: 'Abrir o terminal do Windows do servidor (PowerShell/CMD)', perigosa: true }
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
    { id: 'visualizador', nome: 'Visualizador', descricao: 'Só acompanha o servidor, sem alterar nada', permissoes: ['monitor.ver', 'atalhos.ver', 'containers.ver', 'projetos.ver', 'processos.ver'], pastas: [] }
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
// cada sessao lembra o aparelho (navegador), o IP e o ultimo acesso, para a tela "Aparelhos conectados"
const sessoes = new Map();   // sha256(token) -> { usuario, expira, criada, visto, ip, agente }
const DURACAO = config.SESSAO_HORAS * 3600 * 1000;
const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');
// id mostrado no painel: um pedaco do hash (nao da para chegar no token a partir dele)
const idSessao = h => h.slice(0, 16);
const ipDe = req => String(req.ip || (req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
const arqSessoes = criarStore(config.ARQ_SESSOES, []);
try { for (const [h, s] of arqSessoes.ler()) if (s && s.expira > Date.now()) sessoes.set(h, s); } catch { }
const salvarSessoes = () => {
  const agora = Date.now();
  try { arqSessoes.gravar([...sessoes].filter(([, s]) => s.expira > agora)); } catch (e) { console.error('[NervOS] não foi possível salvar as sessões:', e.message); }
};
let salvarTimer = null;
const salvarLogo = () => { clearTimeout(salvarTimer); salvarTimer = setTimeout(salvarSessoes, 2000); salvarTimer.unref(); };
const novaSessao = (usuario, req) => {
  const t = crypto.randomBytes(24).toString('hex'), agora = Date.now();
  sessoes.set(hashToken(t), { usuario, expira: agora + DURACAO, criada: agora, visto: agora, ip: ipDe(req), agente: String(req.headers['user-agent'] || '').slice(0, 300) });
  salvarLogo();
  return t;
};
// encerra as sessoes do usuario (menos a do token "exceto"); retorna quantas encerrou
const encerrarSessoes = (usuario, exceto) => {
  const h = exceto ? hashToken(exceto) : null;
  let n = 0;
  for (const [k, s] of sessoes) if (s.usuario === usuario && k !== h) { sessoes.delete(k); n++; }
  salvarLogo();
  return n;
};
const encerrarSessao = (usuario, id) => {
  for (const [k, s] of sessoes) if (s.usuario === usuario && idSessao(k) === id) { sessoes.delete(k); salvarLogo(); return true; }
  return false;
};
const listarSessoes = (usuario, tokenAtual) => {
  const atual = hashToken(tokenAtual), agora = Date.now();
  return [...sessoes].filter(([, s]) => s.usuario === usuario && s.expira > agora)
    .map(([k, s]) => ({ id: idSessao(k), criada: s.criada || null, visto: s.visto || null, ip: s.ip || '', agente: s.agente || '', expira: s.expira, atual: k === atual }))
    .sort((a, b) => b.atual - a.atual || (b.visto || 0) - (a.visto || 0));
};
const contarSessoes = usuario => { const agora = Date.now(); let n = 0; for (const s of sessoes.values()) if (s.usuario === usuario && s.expira > agora) n++; return n; };
// o ultimo acesso e o IP mudam a cada requisicao: ficam so na memoria e vao para o arquivo no salvamento de 5 em 5 min
setInterval(() => { const agora = Date.now(); for (const [k, s] of sessoes) if (s.expira < agora) sessoes.delete(k); salvarSessoes(); }, 5 * 60 * 1000).unref();

const tokenDe = req => (req.headers.authorization || '').replace(/^Bearer /, '') || req.query.token || '';

// usuario com perfil e permissoes atuais (le o usuarios.json a cada vez, entao mudar um perfil vale na hora)
const montarUsuario = (dados, u) => {
  const perfil = dados.perfis.find(p => p.id === u.perfil);
  // a pasta do NervOS so e liberada para o perfil Administrador (nem como raiz de outro perfil)
  const protegidas = perfil && perfil.id === ADMIN ? [] : config.PROTEGIDAS;
  // permissoes extras liberadas direto no usuario (sem precisar mudar o perfil dele todo) - so o Administrador concede
  const extra = Array.isArray(u.permissoesExtra) ? u.permissoesExtra.filter(p => IDS.has(p)) : [];
  const user = { usuario: u.usuario, perfil: perfil ? { id: perfil.id, nome: perfil.nome } : null, permissoes: new Set([...permissoesDo(perfil), ...extra]), pastas: [], protegidas, apps: appsDo(perfil), trocarSenha: !!u.trocarSenha };
  user.pastas = pastasDo(perfil).filter(p => !protegido(p, user));
  return user;
};
// confere o token; usado pelo middleware e pelas conexoes longas (terminal e eventos ao vivo)
const usuarioDoToken = token => {
  const h = hashToken(token), s = sessoes.get(h);
  if (!token || !s || s.expira < Date.now()) { sessoes.delete(h); throw erro(401, 'Não autenticado'); }
  const dados = store.ler();
  const u = dados.usuarios.find(x => x.usuario === s.usuario);
  if (!u || !u.ativo) { encerrarSessoes(s.usuario); throw erro(401, 'Usuário desativado'); }
  s.expira = Date.now() + DURACAO;   // sessao renova enquanto estiver em uso
  s.visto = Date.now();
  return { ...montarUsuario(dados, u), token, sessao: s };
};
// para tarefas agendadas: o usuario que criou a tarefa, com as permissoes de hoje (null = nao existe ou desativado)
const usuarioPorNome = nome => {
  const dados = store.ler(), u = dados.usuarios.find(x => x.usuario === nome);
  return u && u.ativo ? montarUsuario(dados, u) : null;
};

// com a troca de senha pendente (usuario novo ou senha redefinida pelo administrador) so isto funciona
const SEM_TROCAR_SENHA = new Set(['/me', '/me/senha', '/logout']);
// middleware: confere o token e preenche req.user
const autenticar = (req, res, next) => {
  let user;
  try { user = usuarioDoToken(tokenDe(req)); } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
  user.sessao.ip = ipDe(req);
  if (user.trocarSenha && !SEM_TROCAR_SENHA.has(req.path)) return res.status(403).json({ erro: 'Troque a sua senha para continuar', trocarSenha: true });
  req.user = user;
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

const login = (usuario, senha, req) => {
  const ip = ipDe(req), ate = bloqueadoAte(ip);
  if (ate) throw erro(429, `Muitas tentativas. Tente de novo em ${Math.ceil((ate - Date.now()) / 1000)} s`);
  const nome = String(usuario || '').trim().toLowerCase();
  const u = store.ler().usuarios.find(x => x.usuario === nome);
  if (!u || !conferirSenha(senha, u.hash) || !u.ativo) {
    registrarFalha(ip);
    throw erro(401, u && !u.ativo && conferirSenha(senha, u.hash) ? 'Usuário desativado' : 'Usuário ou senha incorretos');
  }
  tentativas.delete(ip);
  store.atualizar(d => { const x = d.usuarios.find(y => y.usuario === nome); if (x) x.ultimoAcesso = new Date().toISOString(); });
  return novaSessao(nome, req);
};
const logout = token => { sessoes.delete(hashToken(token)); salvarLogo(); };

module.exports = {
  PERMISSOES, IDS, ADMIN, store, hashSenha, conferirSenha, validarSenha, ipDe,
  autenticar, exigir, login, logout, encerrarSessoes, encerrarSessao, listarSessoes, contarSessoes,
  usuarioDoToken, usuarioPorNome, permissoesDo, salvarSessoes, acessoDo, appsDo, podeApp
};
