// Navegador de arquivos: so dentro das pastas liberadas para o perfil do usuario
const router = require('express').Router();
const fs = require('fs'), fsp = fs.promises, path = require('path'), crypto = require('crypto');
const { exigir } = require('../auth');
const discos = require('../discos');
const lixeira = require('../lixeira');
const { zipar } = require('../zip');
const { rota, erro, seguro, ehRaiz, dentroDe, protegido, contemProtegida, semProtegida, naLixeira } = require('../util');

const MAX_TEXTO = 2 * 1024 * 1024;
// apagar/mover/copiar: nem a raiz liberada, nem uma pasta que contenha a do NervOS
const naoRaiz = (p, req) => { if (ehRaiz(p, req.user.pastas)) throw erro(403, 'Não é possível alterar a pasta raiz liberada'); return semProtegida(p, req.user); };

router.get('/arquivos', exigir('arquivos.ver'), rota(async (req, res) => {
  const raizes = req.user.pastas;
  // raiz: discos e pastas liberados, com rotulo e uso de cada disco
  if (!req.query.p) return res.json({ caminho: '', pai: null, itens: raizes.map(r => {
    const u = discos.ehDisco(r) && discos.usoDe(r);
    return { nome: r, pasta: true, tam: 0, caminho: r, disco: discos.ehDisco(r) ? { rotulo: discos.rotuloDe(r), usado: u ? u.usado : null, total: u ? u.total : null } : null };
  }) });
  const d = seguro(req.query.p, req.user);
  if (!fs.existsSync(d)) throw erro(404, 'Pasta não encontrada');
  const itens = [], esconder = contemProtegida(d, req.user);   // pasta que contem a do NervOS: ela some da lista
  // assincrono: pasta com milhares de arquivos (ou disco lento) nao trava o painel para os outros
  await Promise.all((await fsp.readdir(d)).map(async n => {
    try { const f = path.join(d, n); if ((esconder && protegido(f, req.user)) || naLixeira(f)) return; const s = await fsp.stat(f); itens.push({ nome: n, pasta: s.isDirectory(), tam: s.size, mod: s.mtimeMs, caminho: f }); } catch { }
  }));
  // raiz: a pasta liberada mais funda que contem d (o painel so deixa clicar no caminho a partir dela)
  const raiz = raizes.filter(b => dentroDe(d, b)).sort((a, b) => b.length - a.length)[0] || '';
  res.json({ caminho: d, pai: ehRaiz(d, raizes) ? '' : path.dirname(d), raiz, itens: itens.sort((a, b) => b.pasta - a.pasta || a.nome.localeCompare(b.nome)) });
}));

router.get('/download', exigir('arquivos.ver'), rota((req, res) => {
  const f = seguro(req.query.p, req.user);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) throw erro(404, 'Arquivo não encontrado');
  res.download(f);
}));

// baixar uma pasta inteira como .zip (gerado na hora, sem arquivo temporario)
router.get('/arquivos/zip', exigir('arquivos.ver'), rota(async (req, res) => {
  const d = seguro(req.query.p, req.user);
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) throw erro(404, 'Pasta não encontrada');
  const nome = (path.basename(d) || d.replace(/[^a-z0-9]/gi, '') || 'pasta') + '.zip';
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${nome.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(nome)}` });
  try {
    const r = await zipar(d, res, f => protegido(f, req.user) || naLixeira(f));   // a pasta do NervOS e a lixeira ficam fora do zip
    res.end();
    require('../atividades').registrar(req.user.usuario, 'arquivos', `baixou a pasta ${d} como .zip (${r.arquivos} arquivos${r.pulados.length ? `, ${r.pulados.length} em uso pulados` : ''})`);
  } catch (e) {
    if (!res.headersSent) throw e;
    res.destroy();   // ja comecou a enviar: corta a conexao (o navegador mostra falha no download)
  }
}));

// imagem para pre-visualizar (sandbox: um SVG nao consegue rodar script no painel)
const IMAGENS = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
router.get('/arquivos/ver', exigir('arquivos.ver'), rota((req, res) => {
  const f = seguro(req.query.p, req.user), tipo = IMAGENS[path.extname(f).toLowerCase()];
  if (!tipo) throw erro(400, 'Só imagens podem ser pré-visualizadas aqui');
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) throw erro(404, 'Arquivo não encontrado');
  res.set({ 'Content-Type': tipo, 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'private, max-age=60' });
  fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
}));

// pre-visualizar texto/log: arquivos grandes mostram so o final (as linhas mais recentes)
const MAX_PREVIA = 512 * 1024;
router.get('/arquivos/previa', exigir('arquivos.ver'), rota((req, res) => {
  const f = seguro(req.query.p, req.user);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) throw erro(404, 'Arquivo não encontrado');
  const tam = fs.statSync(f).size, ler = Math.min(tam, MAX_PREVIA);
  const buf = Buffer.alloc(ler), fd = fs.openSync(f, 'r');
  try { fs.readSync(fd, buf, 0, ler, tam - ler); } finally { fs.closeSync(fd); }
  if (buf.subarray(0, 8000).includes(0)) throw erro(400, 'Arquivo binário: use Baixar');
  let txt = buf.toString('utf8');
  if (tam > ler) txt = txt.slice(txt.indexOf('\n') + 1);   // comeca numa linha inteira
  res.json({ tamanho: tam, truncado: tam > ler, mostrando: Buffer.byteLength(txt), texto: txt, modificado: fs.statSync(f).mtime });
}));

router.get('/texto', exigir('arquivos.ver'), rota((req, res) => {
  const f = seguro(req.query.p, req.user);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) throw erro(404, 'Arquivo não encontrado');
  const s = fs.statSync(f);
  if (s.size > MAX_TEXTO) throw erro(400, 'Arquivo grande demais para editar (máx. 2 MB)');
  res.json({ texto: fs.readFileSync(f, 'utf8'), modificado: s.mtimeMs });   // modificado: o PUT confere se mudou nesse meio tempo
}));

router.put('/texto', exigir('arquivos.editar'), rota((req, res) => {
  if (typeof req.body.conteudo !== 'string') throw erro(400, 'Conteúdo inválido');
  const f = seguro(req.query.p, req.user);
  const { modificado, forcar } = req.body;
  if (modificado !== undefined && !forcar && fs.existsSync(f) && fs.statSync(f).mtimeMs !== modificado)
    throw erro(409, 'Este arquivo foi alterado (por outra pessoa ou programa) depois que você o abriu');
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) throw erro(400, 'Esse caminho é uma pasta');
  try { fs.writeFileSync(f, req.body.conteudo); } catch (e) { throw falhaFs(e); }
  req.atividade('arquivos', `editou ${f}`);
  res.json({ ok: true });
}));

router.post('/arquivos/pasta', exigir('arquivos.editar'), rota((req, res) => {
  const p = seguro(req.body.p, req.user);
  if (fs.existsSync(p)) throw erro(409, 'Já existe um item com esse nome');
  if (!fs.existsSync(path.dirname(p))) throw erro(404, 'A pasta onde criar não existe');
  try { fs.mkdirSync(p); } catch (e) { throw falhaFs(e); }
  req.atividade('arquivos', `criou a pasta ${p}`);
  res.json({ ok: true });
}));

// nome livre no destino: "foto.png" -> "foto (2).png" (pastas nao tem extensao)
const nomeLivre = (p, pasta) => {
  const ext = pasta ? '' : path.extname(p), base = p.slice(0, p.length - ext.length);
  for (let n = 2; ; n++) { const t = `${base} (${n})${ext}`; if (!fs.existsSync(t)) return t; }
};
// erros comuns do Windows em mensagens que o usuario entende
const falhaFs = e => {
  if (e.status) return e;
  if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return erro(409, 'Item em uso por outro programa ou sem permissão no Windows');
  if (e.code === 'ENOENT') return erro(404, 'Item ou pasta de destino não encontrado');
  if (e.code === 'ENOSPC') return erro(507, 'Sem espaço no disco de destino');
  return e;
};

// conflito: 'renomear' = se ja existir no destino, cria "nome (2)"; sem ele responde 409
const origemDestino = req => {
  const de = naoRaiz(seguro(req.body.de, req.user), req);
  if (!fs.existsSync(de)) throw erro(404, 'Item não encontrado (talvez já tenha sido movido ou apagado)');
  if (!req.body.para) throw erro(400, 'Informe o destino');
  let para = seguro(path.isAbsolute(req.body.para) ? req.body.para : path.join(path.dirname(de), req.body.para), req.user);
  if (!path.basename(para)) throw erro(400, 'Nome inválido');
  const soMaiusculas = para !== de && para.toLowerCase() === de.toLowerCase();   // "foto.PNG" -> "foto.png": no Windows e o mesmo arquivo
  if (!soMaiusculas) {
    if (path.relative(de, para) === '') throw erro(400, 'O destino é o próprio item');
    if (dentroDe(para, de)) throw erro(400, 'Não dá para colocar uma pasta dentro dela mesma');
    if (fs.existsSync(para)) {
      if (req.body.conflito !== 'renomear') throw erro(409, `Já existe "${path.basename(para)}" no destino`);
      para = nomeLivre(para, fs.statSync(de).isDirectory());
    }
  }
  if (!fs.existsSync(path.dirname(para))) throw erro(404, 'A pasta de destino não existe');
  return [de, para];
};
// copia sem sobrescrever; se falhar no meio, apaga a copia pela metade (mas nunca algo que ja existia no destino)
const copiarItem = async (a, b) => {
  try { await fsp.cp(a, b, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true }); }
  catch (e) {
    if (/EEXIST/.test(e.code || '')) throw erro(409, `Já existe "${path.basename(b)}" no destino`);
    await fsp.rm(b, { recursive: true, force: true }).catch(() => { });
    throw falhaFs(e);
  }
};
router.post('/arquivos/mover', exigir('arquivos.editar'), rota(async (req, res) => {
  const [a, b] = origemDestino(req);
  try { await fsp.rename(a, b); }
  catch (e) {
    if (e.code !== 'EXDEV') throw falhaFs(e);
    await copiarItem(a, b);   // outro disco: o rename nao funciona, entao copia e depois apaga a origem
    try { await fsp.rm(a, { recursive: true }); }
    catch (e3) { throw erro(409, `Copiado para ${b}, mas parte da origem não pôde ser apagada (em uso?): ${falhaFs(e3).message}`); }
  }
  req.atividade('arquivos', `moveu ${a} para ${b}`);
  res.json({ ok: true, caminho: b });
}));
router.post('/arquivos/copiar', exigir('arquivos.editar'), rota(async (req, res) => {
  const [a, b] = origemDestino(req);
  await copiarItem(a, b);
  req.atividade('arquivos', `copiou ${a} para ${b}`);
  res.json({ ok: true, caminho: b });
}));

router.put('/upload', exigir('arquivos.editar'), rota((req, res) => new Promise((ok, no) => {
  const destino = seguro(req.query.p, req.user);
  // so vira o arquivo final quando o envio termina inteiro; nome unico: duas pessoas enviando o mesmo arquivo nao misturam os dados
  const tmp = `${destino}.${crypto.randomBytes(4).toString('hex')}.parcial`;
  const o = fs.createWriteStream(tmp);
  const falhar = e => { o.destroy(); fs.rm(tmp, { force: true }, () => { }); no(e); };
  req.on('aborted', () => falhar(new Error('Envio cancelado')));
  o.on('error', falhar);
  o.on('finish', () => { try { fs.renameSync(tmp, destino); req.atividade('arquivos', `enviou ${destino}`); res.json({ ok: true }); ok(); } catch (e) { falhar(e); } });
  req.pipe(o);
})));

// apagar: vai para a lixeira do disco; com definitivo=1 apaga de vez
router.delete('/arquivos', exigir('arquivos.apagar'), rota(async (req, res) => {
  const alvo = naoRaiz(seguro(req.query.p, req.user), req);
  if (!fs.existsSync(alvo)) throw erro(404, 'Item não encontrado (talvez já tenha sido apagado)');
  if (req.query.definitivo === '1') {
    try { await fsp.rm(alvo, { recursive: true }); } catch (e) { throw falhaFs(e); }   // pasta enorme nao trava o painel
    req.atividade('arquivos', `apagou de vez ${alvo}`);
  } else {
    lixeira.mover(alvo, req.user.usuario);
    req.atividade('arquivos', `moveu para a lixeira ${alvo}`);
  }
  res.json({ ok: true });
}));

// ---- lixeira: cada um ve e restaura so o que poderia acessar no lugar original ----
router.get('/lixeira', exigir('arquivos.apagar'), rota((req, res) => res.json({ dias: lixeira.dias(), itens: lixeira.listar(req.user) })));
router.post('/lixeira/:id/restaurar', exigir('arquivos.apagar'), rota((req, res) => {
  const i = lixeira.restaurar(req.params.id, req.user);
  req.atividade('arquivos', `restaurou da lixeira ${i.original}`);
  res.json({ ok: true, caminho: i.original });
}));
router.delete('/lixeira/:id', exigir('arquivos.apagar'), rota(async (req, res) => {
  const i = await lixeira.apagarDeVez(req.params.id, req.user);
  req.atividade('arquivos', `apagou de vez da lixeira ${i.original}`);
  res.json({ ok: true });
}));
router.delete('/lixeira', exigir('arquivos.apagar'), rota(async (req, res) => {
  const r = await lixeira.esvaziar(req.user);
  req.atividade('arquivos', `esvaziou a lixeira (${r.apagados} itens${r.falhas ? `, ${r.falhas} em uso ficaram` : ''})`);
  res.json(r);
}));
router.put('/lixeira/dias', exigir('sistema.gerenciar'), rota((req, res) => {
  const d = lixeira.definirDias(req.body.dias);
  req.atividade('sistema', d ? `definiu a lixeira para apagar itens com mais de ${d} dias` : 'desligou a limpeza automática da lixeira');
  res.json({ dias: d });
}));

module.exports = router;
