// Configuracao lida das variaveis de ambiente (definidas no iniciar.bat)
const fs = require('fs'), path = require('path'), os = require('os');

const RAIZ = path.join(__dirname, '..');

// ajustes feitos pelo painel (Sistema): tem prioridade sobre as variaveis do iniciar.bat
const ARQ_AJUSTES = path.join(RAIZ, 'nervos.json');
let ajustes = {};
try { if (fs.existsSync(ARQ_AJUSTES)) ajustes = JSON.parse(fs.readFileSync(ARQ_AJUSTES, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { console.error(`[NervOS] nervos.json inválido (${e.message}); usando os valores padrão`); }

// pasta do NervOS (dados, senhas, sessoes): so o perfil Administrador acessa pelo painel.
// Se o NervOSWIN estiver dentro do repositorio (pasta com .git), protege o repositorio inteiro.
const REPO = path.dirname(RAIZ);
const realOu = p => { try { return fs.realpathSync.native(p); } catch { return p; } };
const PROTEGIDAS = [...new Set([fs.existsSync(path.join(REPO, '.git')) ? REPO : RAIZ].flatMap(p => [path.resolve(p), realOu(p)]))];

const portaValida =v => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 65535 ? Number(v) : null;
const PORTA_RESERVA = portaValida(process.env.PORT) || 8080;   // usada se a porta do painel estiver ocupada

module.exports = {
  RAIZ, PROTEGIDAS,
  PUBLIC: path.join(RAIZ, 'public'),
  PORT: portaValida(ajustes.porta) || PORTA_RESERVA,
  PORTA_ORIGEM: portaValida(ajustes.porta) ? 'painel' : portaValida(process.env.PORT) ? 'variável PORT' : 'padrão',
  PORTA_RESERVA, ARQ_AJUSTES, portaValida,
  // usados so na primeira vez, para criar o usuario administrador em usuarios.json.
  // Sem eles, src/primeiro-acesso.js pergunta no terminal e preenche estes campos.
  USUARIO_INICIAL: process.env.PAINEL_USUARIO || '',
  SENHA_INICIAL: process.env.PAINEL_SENHA || '',
  // pastas liberadas para o navegador de arquivos e o seletor de projetos (ex.: C:\;D:\)
  PASTAS: (process.env.PASTAS || 'C:\\;D:\\').split(';').map(s => s.trim()).filter(Boolean).map(p => path.resolve(p)),
  // pasta onde o terminal do Windows abre (padrao: disco D; se nao existir, a pasta do usuario)
  PASTA_TERMINAL: (() => {
    const p = (process.env.PASTA_TERMINAL || 'D:\\').trim();
    try { return fs.existsSync(p) ? path.resolve(p) : os.homedir(); } catch { return os.homedir(); }
  })(),
  ARQ_PROJETOS: path.join(RAIZ, 'projetos.json'),
  ARQ_USUARIOS: path.join(RAIZ, 'usuarios.json'),
  ARQ_LOJAS: path.join(RAIZ, 'lojas.json'),
  ARQ_ESTADOS: path.join(RAIZ, 'estado-containers.json'),
  ARQ_SESSOES: path.join(RAIZ, 'sessoes.json'),
  ARQ_ATIVIDADES: path.join(RAIZ, 'atividades.json'),
  ARQ_TAREFAS: path.join(RAIZ, 'tarefas.json'),
  ARQ_HISTORICO: path.join(RAIZ, 'historico.json'),
  ARQ_LIXEIRA: path.join(RAIZ, 'lixeira.json'),
  ARQ_ATALHOS: path.join(RAIZ, 'atalhos.json'),
  ARQ_INSTALADOS: path.join(RAIZ, 'instalados.json'),   // memoria dos containers (src/memoria.js)
  ARQ_ICONES: path.join(RAIZ, 'icones.json'),           // icones escolhidos para os apps (src/icones.js)
  DIR_CACHE: path.join(RAIZ, 'cache'),
  DIR_BIBLIOTECAS: path.join(RAIZ, 'bibliotecas'),
  SESSAO_HORAS: Number(process.env.SESSAO_HORAS) || 12
};
