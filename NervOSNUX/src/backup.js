// Backups das tarefas agendadas:
// - pasta do PC -> .zip (src/zip.js, sem programas externos)
// - dados de um container ou um volume do Docker -> .tar.gz, feito por um container auxiliar (alpine)
//   que monta os dados (somente leitura) e a pasta de destino. Funciona com o Docker Desktop no Windows.
// Guarda so as ultimas N copias de cada tarefa (as mais antigas sao apagadas).
const fs = require('fs'), path = require('path');
const { zipar } = require('./zip');
const { docker, puxarImagem, traduzirErro, dockerPath } = require('./docker');
const { protegido, naLixeira } = require('./util');

const AUXILIAR = 'alpine:3';
const pad = n => String(n).padStart(2, '0');
const carimbo = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const tamanho = b => b < 1048576 ? `${Math.round(b / 1024)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`;

const nomeLivre = (destino, prefixo, ext) => {
  const base = `${prefixo}-${carimbo(new Date())}`;
  let n = base, i = 2;
  while (fs.existsSync(path.join(destino, n + ext))) n = `${base}-${i++}`;
  return n + ext;
};

// so mexe nos arquivos que este backup criou (prefixo-AAAA-MM-DD_HH-MM.zip / .tar.gz)
const limparAntigos = (destino, prefixo, manter) => {
  const rx = new RegExp(`^${prefixo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}(-\\d+)?\\.(zip|tar\\.gz)$`);
  const copias = fs.readdirSync(destino).filter(f => rx.test(f))
    .map(f => { try { return { f, t: fs.statSync(path.join(destino, f)).mtimeMs }; } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.t - a.t);
  let n = 0;
  for (const { f } of copias.slice(manter)) { try { fs.rmSync(path.join(destino, f), { force: true }); n++; } catch { } }
  return n;
};

const daPasta = async (b, user, prefixo) => {
  if (!fs.existsSync(b.origem) || !fs.statSync(b.origem).isDirectory()) throw new Error(`pasta não encontrada: ${b.origem}`);
  const final = path.join(b.destino, nomeLivre(b.destino, prefixo, '.zip')), tmp = final + '.parcial';
  const saida = fs.createWriteStream(tmp);
  try {
    // a pasta do NervOS (para quem nao e Administrador) e a lixeira ficam de fora, como no download .zip
    const r = await zipar(b.origem, saida, f => protegido(f, user) || naLixeira(f));
    await new Promise((ok, no) => { saida.once('error', no); saida.end(ok); });
    fs.renameSync(tmp, final);
    return { arquivo: final, detalhe: `${r.arquivos} arquivos${r.pulados.length ? `, ${r.pulados.length} em uso pulados` : ''}` };
  } catch (e) {
    saida.destroy();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
};

const garantirAuxiliar = async () => { try { await docker.getImage(AUXILIAR).inspect(); } catch { await puxarImagem(AUXILIAR); } };

const doDocker = async (b, prefixo) => {
  const arq = nomeLivre(b.destino, prefixo, '.tar.gz'), tmp = `.${arq}.parcial`;
  const binds = [`${dockerPath(b.destino)}:/backup`];
  let volumesFrom, cmd, alvo = null, religar = false;
  try {
    if (b.fonte === 'volume') {
      try { await docker.getVolume(b.origem).inspect(); } catch (e) { if (e.statusCode === 404) throw new Error(`volume não encontrado: ${b.origem}`); throw e; }
      binds.push(`${b.origem}:/dados:ro`);
      cmd = ['tar', 'czf', `/backup/${tmp}`, '-C', '/dados', '.'];
    } else {
      alvo = docker.getContainer(b.origem);
      let info;
      try { info = await alvo.inspect(); } catch (e) { if (e.statusCode === 404) throw new Error(`container não encontrado: ${b.origem}`); throw e; }
      const pastas = [...new Set((info.Mounts || []).map(m => m.Destination).filter(Boolean))];
      if (!pastas.length) throw new Error(`o container ${b.origem} não tem volumes nem pastas montadas: não há dados para salvar`);
      volumesFrom = [`${info.Id}:ro`];   // o auxiliar enxerga os mesmos volumes e pastas, sem poder alterar
      cmd = ['tar', 'czf', `/backup/${tmp}`, '-C', '/', ...pastas.map(p => p.replace(/^\/+/, ''))];
      if (b.parar && info.State.Running) {
        if (require('./atualizacoes').emAndamento(b.origem)) throw new Error('o container está sendo atualizado agora');
        await alvo.stop();
        religar = true;
      }
    }
    await garantirAuxiliar();
    const c = await docker.createContainer({ Image: AUXILIAR, Cmd: cmd, Labels: { 'painel.auxiliar': 'backup' }, HostConfig: { Binds: binds, VolumesFrom: volumesFrom, NetworkMode: 'none' } });
    try {
      await c.start();
      const r = await c.wait();
      if (r.StatusCode !== 0) {
        const log = (await c.logs({ stdout: true, stderr: true, tail: 20 }).catch(() => Buffer.alloc(0))).toString('utf8').replace(/[\u0000-\u0008\u000e-\u001f]/g, '').trim();
        throw new Error(`o tar terminou com erro (código ${r.StatusCode})${log ? ': ' + log.slice(-300) : ''}`);
      }
    } finally { await c.remove({ force: true }).catch(() => { }); }
    fs.renameSync(path.join(b.destino, tmp), path.join(b.destino, arq));
    return { arquivo: path.join(b.destino, arq), detalhe: religar ? 'container parado durante o backup' : '' };
  } catch (e) {
    fs.rmSync(path.join(b.destino, tmp), { force: true });
    throw traduzirErro(e);
  } finally {
    if (religar) await alvo.start().catch(e => console.error(`[NervOS] backup: não foi possível religar ${b.origem}:`, e.message));
  }
};

// b = { fonte: pasta|container|volume, origem, destino, manter, parar, prefixo }; retorna o texto do resultado
const fazer = async (b, user) => {
  fs.mkdirSync(b.destino, { recursive: true });
  const r = b.fonte === 'pasta' ? await daPasta(b, user, b.prefixo) : await doDocker(b, b.prefixo);
  const tam = fs.statSync(r.arquivo).size;
  const apagadas = limparAntigos(b.destino, b.prefixo, b.manter);
  return `${path.basename(r.arquivo)} (${tamanho(tam)}${r.detalhe ? ', ' + r.detalhe : ''})${apagadas ? ` · ${apagadas} cópia(s) antiga(s) apagada(s)` : ''}`;
};

module.exports = { fazer, slug };
