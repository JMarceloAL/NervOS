// Meus projetos: apps locais (Node / .exe) e projetos Node em container
const router = require('express').Router();
const fs = require('fs'), fsp = fs.promises, path = require('path');
const config = require('../config');
const apps = require('../apps');
const { docker, puxarImagem, traduzirErro, dockerPath } = require('../docker');
const { criarStore } = require('../store');
const icones = require('../icones');
const { exigir, podeApp } = require('../auth');
const { rota, erro, seguro, ehRaiz, protegido, contemProtegida, semProtegida } = require('../util');

const store = criarStore(config.ARQ_PROJETOS, []);
const NOME = /^[a-z0-9-]+$/;
const cfgDe = p => ({ pasta: p.pasta, porta: p.porta, comando: p.comando, arquivo: p.arquivo });
const buscar = nome => { const p = store.ler().find(x => x.nome === nome); if (!p) throw erro(404, 'Projeto não encontrado'); return p; };
// projeto que o perfil pode ver/controlar (perfis com apps escolhidos so mexem nos seus)
const buscarDo = (req, nome) => {
  const p = buscar(nome);
  if (!podeApp(req.user, 'projeto', p.nome)) throw erro(403, 'Seu perfil não tem acesso a este projeto');
  return p;
};
const marcarAuto = (nome, v) => store.atualizar(l => { const i = l.find(p => p.nome === nome); if (i) i.autostart = v; });
const validarPorta = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 65535) throw erro(400, 'Porta inválida (use 1 a 65535)'); return n; };

router.get('/projetos', exigir('projetos.ver'), rota((req, res) => {
  res.json(store.ler().filter(p => podeApp(req.user, 'projeto', p.nome)).map(p => ({
    ...p, status: apps.rodando(p.nome) ? 'running' : 'stopped',
    titulo: icones.titulo(p.tipo === 'docker' ? 'container' : 'projeto', p.nome),
    icone: icones.de(p.tipo === 'docker' ? 'container' : 'projeto', p.nome, 'node')
  })));
}));

// navegador de pastas do modal "Adicionar projeto"
router.get('/apps', exigir('projetos.gerenciar'), rota(async (req, res) => {
  const raizes = req.user.pastas;
  if (!req.query.p) return res.json({ caminho: '', pai: null, itens: raizes.map(r => ({ name: r, path: r, isDirectory: true, isExecutable: false })) });
  const dir = seguro(req.query.p, req.user);
  if (!fs.existsSync(dir)) throw erro(404, 'Pasta não encontrada');
  const ignorar = new Set(['node_modules', '$recycle.bin', 'system volume information']);
  const esconder = contemProtegida(dir, req.user);
  const itens = (await Promise.all((await fsp.readdir(dir, { withFileTypes: true })).map(async i => {
    if (i.name.startsWith('.') || ignorar.has(i.name.toLowerCase())) return null;
    const f = path.join(dir, i.name);
    if (esconder && protegido(f, req.user)) return null;   // pasta do NervOS: so o Administrador
    // pula pastas sem acesso: so abrir basta (ler a lista inteira de cada uma era lento em pastas como C:\Windows)
    if (i.isDirectory()) { try { await (await fsp.opendir(f)).close(); } catch { return null; } }
    return { name: i.name, path: f, isDirectory: i.isDirectory(), isExecutable: !i.isDirectory() && ['.exe', '.js'].includes(path.extname(i.name).toLowerCase()) };
  }))).filter(Boolean);
  itens.sort((x, y) => Number(y.isDirectory) - Number(x.isDirectory) || x.name.localeCompare(y.name));
  res.json({ caminho: dir, pai: ehRaiz(dir, raizes) ? '' : path.dirname(dir), itens });
}));

// projeto Node novo dentro de um container
router.post('/projetos', exigir('projetos.gerenciar'), rota(async (req, res) => {
  const { nome, pasta, node = '20', comando = 'node server.js', externo } = req.body;
  if (!NOME.test(nome || '')) throw erro(400, 'Nome: minúsculas, números e hífen');
  const porta = validarPorta(req.body.porta);
  const dir = semProtegida(seguro(pasta, req.user), req.user);   // o container nao pode montar a pasta do NervOS
  // um app local com o mesmo nome sumiria da lista e continuaria rodando sem controle
  if (store.ler().some(p => p.nome === nome && p.tipo === 'local')) throw erro(409, `Já existe um app local "${nome}". Escolha outro nome.`);
  if (!externo) {
    try {
      await puxarImagem(`node:${node}`);
      const c = await docker.createContainer({
        name: nome, Image: `node:${node}`, WorkingDir: '/app', Labels: { 'painel.projeto': '1' }, Env: ['TZ=America/Sao_Paulo'],
        Cmd: ['sh', '-c', `[ -f package.json ] && npm install --omit=dev; ${comando}`], ExposedPorts: { [porta + '/tcp']: {} },
        HostConfig: { RestartPolicy: { Name: 'unless-stopped' }, PortBindings: { [porta + '/tcp']: [{ HostPort: String(porta) }] }, Binds: [`${dockerPath(dir)}:/app`, `${nome}_modules:/app/node_modules`] }
      });
      await c.start();
    } catch (e) { throw traduzirErro(e); }
  }
  store.atualizar(l => { const i = l.findIndex(p => p.nome === nome); if (i >= 0) l.splice(i, 1); l.push({ nome, pasta: dir, porta, externo: !!externo, tipo: 'docker' }); });
  req.atividade('projetos', `adicionou o projeto ${nome}`);
  res.json({ ok: true });
}));

// app local: roda onde ele esta (qualquer pasta liberada), sem copiar
router.post('/projetos/auto', exigir('projetos.gerenciar'), rota((req, res) => {
  const { nome, pasta, comando, arquivo, executavel } = req.body;
  if (!nome || !pasta) throw erro(400, 'Informe a pasta do app');
  const limpo = String(nome).trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
  if (!NOME.test(limpo)) throw erro(400, 'Nome inválido. Use apenas letras minúsculas, números e hífen.');
  if (store.ler().some(p => p.nome === limpo)) throw erro(409, `Já existe um projeto "${limpo}". Escolha outro nome ou edite o existente.`);
  const porta = validarPorta(req.body.porta || 3000);
  const appPath = seguro(pasta, req.user);
  const escolhido = (arquivo || executavel) ? seguro(arquivo || executavel, req.user) : null;
  const serverJs = path.join(appPath, 'server.js');
  const item = { nome: limpo, pasta: appPath, porta, externo: true, tipo: 'local', comando: comando || 'node server.js', arquivo: escolhido || (fs.existsSync(serverJs) ? serverJs : null), autostart: true };
  apps.iniciar(limpo, cfgDe(item));   // valida e inicia antes de salvar
  store.atualizar(l => { l.push(item); });
  req.atividade('projetos', `adicionou o projeto ${limpo} (${item.arquivo || appPath})`);
  res.json({ ok: true, status: 'running', nome: limpo, pasta: appPath, executavel: item.arquivo });
}));

router.post('/projetos/:nome/restart', exigir('projetos.controlar'), rota((req, res) => {
  const item = buscarDo(req, req.params.nome);
  if (item.tipo !== 'local') throw erro(400, 'Gerencie esse projeto na aba Containers');
  const estava = apps.rodando(item.nome);
  apps.reiniciar(item.nome, cfgDe(item));
  marcarAuto(item.nome, true);
  req.atividade('projetos', `${estava ? 'reiniciou' : 'iniciou'} o projeto ${item.nome}`);
  res.json({ ok: true, status: 'running' });
}));

router.post('/projetos/:nome/stop', exigir('projetos.controlar'), rota((req, res) => {
  const item = buscarDo(req, req.params.nome);
  const stopped = apps.parar(item.nome);
  marcarAuto(item.nome, false);
  req.atividade('projetos', `parou o projeto ${item.nome}`);
  res.json({ ok: true, stopped });
}));

router.get('/projetos/:nome/logs', exigir('projetos.ver'), rota((req, res) => res.type('text').send(apps.logs(buscarDo(req, req.params.nome).nome))));
// logs ao vivo (SSE): o que ja tem e depois cada linha nova
router.get('/projetos/:nome/logs/ao-vivo', exigir('projetos.ver'), rota((req, res) => {
  const nome = buscarDo(req, req.params.nome).nome;
  const canal = require('../eventos').abrir(req, res, u => u.permissoes.has('projetos.ver') && podeApp(u, 'projeto', nome));
  canal.enviar('inicio', apps.logs(nome));
  canal.aoFechar(apps.aoLog(nome, t => canal.enviar('log', t)));
}));

router.put('/projetos/:nome', exigir('projetos.gerenciar'), rota((req, res) => {
  const atual = buscarDo(req, req.params.nome);
  if (atual.tipo !== 'local') throw erro(400, 'Só projetos locais podem ser editados aqui');
  const porta = validarPorta(req.body.porta ?? atual.porta);
  let { arquivo, pasta, comando } = atual;
  if (req.body.arquivo) {
    arquivo = seguro(req.body.arquivo, req.user);
    if (!fs.existsSync(arquivo)) throw erro(400, 'Arquivo não encontrado');
    pasta = path.dirname(arquivo);
    comando = /\.exe$/i.test(arquivo) ? `"${arquivo}"` : `node "${arquivo}"`;
  }
  const mudou = arquivo !== atual.arquivo || porta !== atual.porta;
  const estavaRodando = apps.rodando(atual.nome);
  const item = store.atualizar(l => { const p = l.find(x => x.nome === atual.nome); if (!p) throw erro(404, 'Projeto não encontrado'); return Object.assign(p, { porta, arquivo, pasta, comando }); });
  if (mudou && estavaRodando) apps.reiniciar(item.nome, cfgDe(item));   // aplica na hora
  req.atividade('projetos', `editou o projeto ${item.nome} (porta ${porta})`);
  res.json({ ok: true, reiniciado: mudou && estavaRodando });
}));

router.put('/projetos/:nome/icone', exigir('projetos.gerenciar'), rota((req, res) => {
  const p = buscarDo(req, req.params.nome);
  if (p.tipo !== 'local') throw erro(400, 'Troque o ícone desse projeto na aba Containers');
  icones.definir('projeto', p.nome, req.body);
  req.atividade('projetos', `trocou o ícone do projeto ${p.nome}`);
  res.json({ ok: true });
}));

// nome exibido no card (o nome do projeto, usado nas tarefas e permissoes, nao muda)
router.put('/projetos/:nome/nome', exigir('projetos.gerenciar'), rota((req, res) => {
  const p = buscarDo(req, req.params.nome);
  if (p.tipo !== 'local') throw erro(400, 'Troque o nome desse projeto na aba Containers');
  const titulo = icones.definirTitulo('projeto', p.nome, (req.body || {}).titulo);
  req.atividade('projetos', titulo ? `mudou o nome no card do projeto ${p.nome} para "${titulo}"` : `voltou o card do projeto ${p.nome} ao nome original`);
  res.json({ ok: true, titulo });
}));

router.delete('/projetos/:nome', exigir('projetos.gerenciar'), rota((req, res) => {
  buscarDo(req, req.params.nome);
  apps.parar(req.params.nome);
  icones.esquecer('projeto', req.params.nome);
  req.atividade('projetos', `removeu o projeto ${req.params.nome}`);
  store.atualizar(l => { const i = l.findIndex(p => p.nome === req.params.nome); if (i >= 0) l.splice(i, 1); });
  res.json({ ok: true });
}));

// ao iniciar o NervOS, religa os apps locais que estavam ligados
const religar = () => {
  let lista = [];
  try { lista = store.ler(); } catch (e) { return console.error('[NervOS]', e.message); }
  lista.filter(p => p.tipo === 'local' && p.autostart).forEach(p => {
    try { apps.iniciar(p.nome, cfgDe(p)); console.log('[NervOS] iniciado:', p.nome); }
    catch (e) { console.log('[NervOS] falha ao iniciar', p.nome, '-', e.message); }
  });
};

// executa uma acao num projeto pelo nome (usado pelas tarefas agendadas)
const acaoProjeto = (nome, acao) => {
  const item = buscar(nome);
  if (item.tipo !== 'local') throw erro(400, 'Projeto em container: use a tarefa de container');
  if (acao === 'stop') { apps.parar(item.nome); marcarAuto(item.nome, false); }
  else if (acao === 'start') { if (!apps.rodando(item.nome)) apps.iniciar(item.nome, cfgDe(item)); marcarAuto(item.nome, true); }
  else if (acao === 'restart') { apps.reiniciar(item.nome, cfgDe(item)); marcarAuto(item.nome, true); }
  else throw erro(400, 'Ação inválida');
};

// container de um projeto em Docker foi desinstalado: o projeto sai da lista (os arquivos da pasta ficam)
const esquecerDocker = nome => store.atualizar(l => { const i = l.findIndex(p => p.nome === nome && p.tipo === 'docker'); if (i >= 0) l.splice(i, 1); return i >= 0; });
// a porta do container de um projeto foi trocada na edicao do container
const portaDocker = (nome, porta) => store.atualizar(l => { const p = l.find(x => x.nome === nome && x.tipo === 'docker'); if (p) p.porta = porta; });
module.exports = Object.assign(router, { religar, acaoProjeto, esquecerDocker, portaDocker, listar: () => store.ler() });
