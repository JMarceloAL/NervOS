// Gerenciamento do Nginx, Proxy Reverso e Rotas
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const http = require('http');
const https = require('https');
const { URL } = require('url');
const { exigir } = require('../auth');
const { rota, erro } = require('../util');
const { docker } = require('../docker');
const { criarStore } = require('../store');
const config = require('../config');

const CONF_FILE = '/home/achei_server/ssl/peuller-ssl.conf';
const BACKUP_DIR = '/home/achei_server/ssl/backups';
const projetos = criarStore(config.ARQ_PROJETOS, []);

// Garante que a pasta de backups exista
try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); } catch { }

function executarComando(cmd, timeout = 7000) {
  try {
    const out = execSync(cmd, { encoding: 'utf8', timeout });
    return { ok: true, saida: out.trim() };
  } catch (e) {
    return { ok: false, saida: (e.stdout || '') + (e.stderr || '') || e.message };
  }
}

function testarNginx() {
  return executarComando('docker run --rm --privileged -v /:/host alpine chroot /host /usr/sbin/nginx -t 2>&1');
}

function recarregarNginx() {
  const t = testarNginx();
  if (!t.ok) throw erro(400, 'Configuração inválida do Nginx:\n' + t.saida);
  const r = executarComando('docker run --rm --privileged --pid=host -v /:/host alpine chroot /host /usr/sbin/nginx -s reload 2>&1');
  if (!r.ok) throw erro(500, 'Falha ao recarregar Nginx:\n' + r.saida);
  return r.saida;
}

function criarBackup() {
  try {
    if (!fs.existsSync(CONF_FILE)) return;
    const agora = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(BACKUP_DIR, `peuller-ssl.conf.bak-${agora}`);
    fs.copyFileSync(CONF_FILE, dest);

    // Mantém no máximo os 20 backups mais recentes
    const arquivos = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('peuller-ssl.conf.bak-'))
      .sort()
      .reverse();
    if (arquivos.length > 20) {
      for (const velho of arquivos.slice(20)) {
        try { fs.unlinkSync(path.join(BACKUP_DIR, velho)); } catch { }
      }
    }
  } catch (e) {
    console.error('[NervOS Proxy] Erro ao criar backup:', e.message);
  }
}

function parsearRotas(conteudo) {
  const regex = /(?:((?:[ \t]*#[^\r\n]*[\r\n]+)+))?[ \t]*location\s*(\^~|~|\*~|=|~)?\s*([^{\s]+)\s*\{([^}]+)\}/g;
  const rotas = [];
  let m;
  while ((m = regex.exec(conteudo)) !== null) {
    const rawComment = m[1] || '';
    const modificador = (m[2] || '').trim();
    const caminho = m[3].trim();
    const corpo = m[4];

    let titulo = '';
    const linhasComentario = rawComment.split(/[\r\n]+/)
      .map(l => l.replace(/^[ \t]*#[ \t]*/, '').trim())
      .filter(l => l && !l.startsWith('==='));
    if (linhasComentario.length) {
      titulo = linhasComentario[0].replace(/^[0-9.]+\s*/, '').replace(/:\s*\/.*$/, '').trim();
    }
    if (!titulo) {
      if (caminho === '/nervos/' || caminho === '/nervos') titulo = 'NervOS (Painel Local)';
      else if (caminho === '/') titulo = 'Raiz (Default)';
      else titulo = caminho.replace(/^\/+|\/+$/g, '');
    }

    const proxyPass = (corpo.match(/proxy_pass\s+([^;\s]+);/) || [])[1] || '';
    const proxyRedirect = (corpo.match(/proxy_redirect\s+([^;\r\n]+);/) || [])[1] || '';
    const websocket = /Upgrade\s+\$http_upgrade/i.test(corpo) || /Connection\s+"?upgrade"?/i.test(corpo);
    const maxBody = (corpo.match(/client_max_body_size\s+([^;\s]+);/) || [])[1] || '';
    const ehProtegida = caminho === '/' || caminho === '/nervos/' || caminho === '/nervos';

    rotas.push({
      id: Buffer.from(caminho).toString('base64url'),
      titulo,
      caminho,
      modificador,
      proxyPass,
      proxyRedirect,
      websocket,
      maxBody,
      corpoBruto: corpo.trim(),
      blocoCompleto: m[0],
      ehRaiz: ehProtegida
    });
  }
  return rotas;
}

function obterStatusNginx() {
  const psOut = executarComando("docker run --rm --privileged -v /:/host alpine chroot /host sh -c 'ps aux | grep \"nginx: master\" | grep -v grep' 2>&1");
  const rodando = psOut.ok && psOut.saida.includes('nginx');
  const verOut = executarComando('docker run --rm --privileged -v /:/host alpine chroot /host /usr/sbin/nginx -v 2>&1');
  const versao = (verOut.saida.match(/nginx\/([\d.]+)/) || [])[1] || '1.24.0';

  let pid = null;
  if (rodando) {
    const m = psOut.saida.match(/^\s*(\d+)/);
    if (m) pid = Number(m[1]);
  }

  return { rodando, versao, pid, rawProcess: psOut.saida };
}

// -------------------------------------------------------------
// ROTAS DA API
// -------------------------------------------------------------

// Informações completas do Nginx e rotas ativas
router.get('/proxy', exigir('sistema.gerenciar'), rota(async (req, res) => {
  const status = obterStatusNginx();
  const teste = testarNginx();
  const conteudo = fs.existsSync(CONF_FILE) ? fs.readFileSync(CONF_FILE, 'utf8') : '';
  const rotas = parsearRotas(conteudo);

  // Lista containers Docker e seus mapeamentos de portas para facilitar a criação de proxies
  let containers = [];
  try {
    const lista = await docker.listContainers({ all: false });
    containers = lista.map(c => ({
      nome: c.Names[0].replace(/^\//, ''),
      imagem: c.Image,
      portas: (c.Ports || []).filter(p => p.PublicPort && p.Type === 'tcp').map(p => ({
        publica: p.PublicPort,
        privada: p.PrivatePort,
        ip: p.IP || '127.0.0.1'
      }))
    })).filter(c => c.portas.length > 0);
  } catch (e) { }

  // Projetos locais cadastrados no NervOS
  let appsLocais = [];
  try {
    appsLocais = projetos.ler().filter(p => p.tipo === 'local' && p.porta).map(p => ({
      nome: p.nome,
      porta: p.porta
    }));
  } catch { }

  // Lista de backups disponíveis
  let backups = [];
  try {
    backups = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('peuller-ssl.conf.bak-'))
      .map(f => {
        const stat = fs.statSync(path.join(BACKUP_DIR, f));
        return { nome: f, criadoEm: stat.mtime, tamanho: stat.size };
      })
      .sort((a, b) => new Date(b.criadoEm) - new Date(a.criadoEm));
  } catch { }

  res.json({
    statusNginx: status,
    sintaxe: teste,
    rotas,
    conteudoArquivo: conteudo,
    caminhoArquivo: CONF_FILE,
    containers,
    appsLocais,
    backups,
    ipLocal: '192.168.1.19',
    dominio: 'peuller.ddns.net'
  });
}));

// Testa se um endereço de destino (upstream) está respondendo
router.get('/proxy/ping-alvo', exigir('sistema.gerenciar'), (req, res) => {
  const urlAlvo = req.query.url;
  if (!urlAlvo) return res.status(400).json({ online: false, erro: 'URL não informada' });

  try {
    const parsed = new URL(urlAlvo);
    const mod = parsed.protocol === 'https:' ? https : http;
    const reqPing = mod.request(parsed, { method: 'GET', timeout: 2000 }, (resp) => {
      res.json({ online: true, statusCode: resp.statusCode });
    });
    reqPing.on('timeout', () => { reqPing.destroy(); res.json({ online: false, erro: 'Timeout' }); });
    reqPing.on('error', (err) => res.json({ online: false, erro: err.message }));
    reqPing.end();
  } catch (e) {
    res.json({ online: false, erro: e.message });
  }
});

// Adicionar ou editar uma rota
router.post('/proxy/salvar-rota', exigir('sistema.gerenciar'), rota(async (req, res) => {
  let { caminho, destino, titulo, modificador = '^~', proxyRedirect, websocket = false, maxBody } = req.body;

  if (!caminho || !destino) throw erro(400, 'Caminho e Destino são obrigatórios');
  caminho = caminho.trim();
  destino = destino.trim();
  titulo = (titulo || caminho.replace(/^\/+|\/+$/g, '')).trim();

  // Formata o caminho para iniciar com /
  if (!caminho.startsWith('/')) caminho = '/' + caminho;

  const conteudoAtual = fs.existsSync(CONF_FILE) ? fs.readFileSync(CONF_FILE, 'utf8') : '';
  const rotasExistentes = parsearRotas(conteudoAtual);

  // Constrói o novo bloco de location
  const linhasBloco = [];
  linhasBloco.push(`    # ============================================================`);
  linhasBloco.push(`    # ${titulo}: ${caminho}`);
  linhasBloco.push(`    # ============================================================`);
  const modStr = modificador ? `${modificador} ` : '';
  linhasBloco.push(`    location ${modStr}${caminho} {`);
  linhasBloco.push(`        proxy_pass ${destino};`);
  if (proxyRedirect) {
    linhasBloco.push(`        proxy_redirect ${proxyRedirect};`);
  }
  if (websocket) {
    linhasBloco.push(`        proxy_http_version 1.1;`);
    linhasBloco.push(`        proxy_set_header Upgrade $http_upgrade;`);
    linhasBloco.push(`        proxy_set_header Connection "upgrade";`);
  }
  if (maxBody) {
    linhasBloco.push(`        client_max_body_size ${maxBody};`);
  }
  linhasBloco.push(`    }`);
  const novoBloco = linhasBloco.join('\n');

  // Verifica se o caminho já existe nas rotas
  const rotaExistente = rotasExistentes.find(r => r.caminho === caminho);

  let novoConteudo = '';
  if (rotaExistente) {
    // Substitui o bloco existente
    novoConteudo = conteudoAtual.replace(rotaExistente.blocoCompleto, novoBloco);
  } else {
    // Insere antes da rota raiz '/' ou antes do último '}' do bloco server
    const idxRaiz = conteudoAtual.search(/[ \t]*location\s*\/[ \t]*\{/);
    if (idxRaiz !== -1) {
      // Localiza a linha do comentário imediatamente antes da rota raiz, se houver
      const preRaiz = conteudoAtual.slice(0, idxRaiz);
      const mComent = preRaiz.match(/(?:[ \t]*#[^\r\n]*[\r\n]+)+$/);
      const splitIdx = mComent ? idxRaiz - mComent[0].length : idxRaiz;
      novoConteudo = conteudoAtual.slice(0, splitIdx) + novoBloco + '\n\n' + conteudoAtual.slice(splitIdx);
    } else {
      // Insere antes do último '}'
      const ultimoFechamento = conteudoAtual.lastIndexOf('}');
      if (ultimoFechamento === -1) throw erro(500, 'Arquivo Nginx malformado (sem fechamento de server)');
      novoConteudo = conteudoAtual.slice(0, ultimoFechamento) + '\n' + novoBloco + '\n' + conteudoAtual.slice(ultimoFechamento);
    }
  }

  // Backup antes de salvar
  criarBackup();
  fs.writeFileSync(CONF_FILE, novoConteudo, 'utf8');

  // Teste de validação
  const teste = testarNginx();
  if (!teste.ok) {
    // Reverte para o conteúdo original
    fs.writeFileSync(CONF_FILE, conteudoAtual, 'utf8');
    throw erro(400, 'A configuração gerou erro no Nginx e foi revertida:\n' + teste.saida);
  }

  // Recarrega Nginx
  recarregarNginx();
  req.atividade('proxy', `configurou rota de proxy ${caminho} -> ${destino}`);
  res.json({ ok: true, mensagem: `Rota ${caminho} salva e Nginx recarregado com sucesso!` });
}));

// Remover uma rota
router.post('/proxy/remover-rota', exigir('sistema.gerenciar'), rota(async (req, res) => {
  if (!caminho) throw erro(400, 'Caminho não informado');
  if (caminho === '/' || caminho === '/nervos/' || caminho === '/nervos') {
    throw erro(400, 'A rota do NervOS ou da raiz é protegida e não pode ser removida');
  }

  const conteudoAtual = fs.existsSync(CONF_FILE) ? fs.readFileSync(CONF_FILE, 'utf8') : '';
  const rotasExistentes = parsearRotas(conteudoAtual);
  const rotaRemover = rotasExistentes.find(r => r.caminho === caminho);

  if (!rotaRemover) throw erro(404, 'Rota não encontrada no arquivo de configuração');

  // Remove o bloco completo e comentários anteriores
  let novoConteudo = conteudoAtual.replace(rotaRemover.blocoCompleto, '');
  // Limpa linhas em branco duplicadas
  novoConteudo = novoConteudo.replace(/\n{3,}/g, '\n\n');

  criarBackup();
  fs.writeFileSync(CONF_FILE, novoConteudo, 'utf8');

  const teste = testarNginx();
  if (!teste.ok) {
    fs.writeFileSync(CONF_FILE, conteudoAtual, 'utf8');
    throw erro(400, 'A remoção gerou erro de sintaxe e foi revertida:\n' + teste.saida);
  }

  recarregarNginx();
  req.atividade('proxy', `removeu a rota de proxy ${caminho}`);
  res.json({ ok: true, mensagem: `Rota ${caminho} removida e Nginx recarregado!` });
}));

// Salvar arquivo de configuração bruto (via editor de texto da interface)
router.post('/proxy/salvar-bruto', exigir('sistema.gerenciar'), rota(async (req, res) => {
  const { conteudo } = req.body;
  if (typeof conteudo !== 'string' || !conteudo.trim()) throw erro(400, 'Conteúdo inválido');

  const conteudoAtual = fs.existsSync(CONF_FILE) ? fs.readFileSync(CONF_FILE, 'utf8') : '';
  criarBackup();
  fs.writeFileSync(CONF_FILE, conteudo, 'utf8');

  const teste = testarNginx();
  if (!teste.ok) {
    fs.writeFileSync(CONF_FILE, conteudoAtual, 'utf8');
    throw erro(400, 'Erro de sintaxe no Nginx (alteração não aplicada):\n' + teste.saida);
  }

  recarregarNginx();
  req.atividade('proxy', 'editou o arquivo de configuração bruto do Nginx');
  res.json({ ok: true, mensagem: 'Arquivo salvo e Nginx recarregado com sucesso!' });
}));

// Testar sintaxe manualmente
router.post('/proxy/testar', exigir('sistema.gerenciar'), rota((req, res) => {
  const teste = testarNginx();
  res.json(teste);
}));

// Recarregar Nginx manualmente
router.post('/proxy/recarregar', exigir('sistema.gerenciar'), rota((req, res) => {
  const saida = recarregarNginx();
  req.atividade('proxy', 'recarregou o serviço do Nginx manualmente');
  res.json({ ok: true, mensagem: 'Nginx recarregado com sucesso!', saida });
}));

// Logs do Nginx
router.get('/proxy/logs', exigir('sistema.gerenciar'), rota((req, res) => {
  const tipo = req.query.tipo === 'error' ? 'error.log' : 'access.log';
  const arq = path.join('/var/log/nginx', tipo);
  let linhas = [];
  try {
    if (fs.existsSync(arq)) {
      const conteudo = fs.readFileSync(arq, 'utf8');
      linhas = conteudo.trim().split('\n').slice(-100).reverse();
    }
  } catch (e) {
    linhas = [`[Erro ao ler ${tipo}: ${e.message}]`];
  }
  res.json({ tipo, linhas });
}));

// Restaurar backup
router.post('/proxy/restaurar-backup', exigir('sistema.gerenciar'), rota(async (req, res) => {
  const { arquivo } = req.body;
  if (!arquivo || !arquivo.startsWith('peuller-ssl.conf.bak-')) throw erro(400, 'Nome de backup inválido');

  const caminhoBkp = path.join(BACKUP_DIR, path.basename(arquivo));
  if (!fs.existsSync(caminhoBkp)) throw erro(404, 'Arquivo de backup não encontrado');

  const conteudoBkp = fs.readFileSync(caminhoBkp, 'utf8');
  const conteudoAtual = fs.existsSync(CONF_FILE) ? fs.readFileSync(CONF_FILE, 'utf8') : '';

  criarBackup();
  fs.writeFileSync(CONF_FILE, conteudoBkp, 'utf8');

  const teste = testarNginx();
  if (!teste.ok) {
    fs.writeFileSync(CONF_FILE, conteudoAtual, 'utf8');
    throw erro(400, 'O backup contém erros de sintaxe e não pôde ser aplicado:\n' + teste.saida);
  }

  recarregarNginx();
  req.atividade('proxy', `restaurou backup do Nginx: ${arquivo}`);
  res.json({ ok: true, mensagem: `Backup ${arquivo} restaurado com sucesso!` });
}));

module.exports = router;
