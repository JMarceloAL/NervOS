// Gera um .zip de uma pasta em streaming (sem dependencias): cada arquivo e comprimido e
// enviado na hora, entao pastas grandes nao enchem a memoria. Limite do formato ZIP simples: 4 GB.
const fs = require('fs'), fsp = fs.promises, path = require('path'), zlib = require('zlib');

const LIMITE = 0xFFFFFFFF - 1024 * 1024;   // ~4 GB (sem ZIP64)
const TABELA = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (crc, buf) => { crc = ~crc; for (let i = 0; i < buf.length; i++) crc = TABELA[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8); return ~crc; };
// campo extra "Info-ZIP Unicode Path" (0x7075): garante acentos em descompactadores que ignoram a marca UTF-8
const extraUnicode = nome => { const e = Buffer.alloc(9); e.writeUInt16LE(0x7075, 0); e.writeUInt16LE(5 + nome.length, 2); e.writeUInt8(1, 4); e.writeInt32LE(crc32(0, nome), 5); return Buffer.concat([e, nome]); };
const dosData = d => ({ hora: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), data: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

const MAX_ITENS = 65000;
const grande = () => Object.assign(new Error('Pasta grande demais para baixar como .zip (máximo 4 GB)'), { status: 400 });
const demais = () => Object.assign(new Error('Pasta com arquivos demais para um .zip (máximo 65.000)'), { status: 400 });

// percorre a pasta: arquivos e pastas vazias (sem seguir atalhos/links). pular(pasta) = true deixa a pasta de fora.
// Assincrono (uma pasta enorme nao trava o painel) e para assim que passa do limite do formato
const listar = async (raiz, pular) => {
  const itens = [];
  let total = 0;
  const andar = async (dir, rel) => {
    let nomes;
    try { nomes = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }   // sem acesso: pula
    if (!nomes.length && rel) itens.push({ rel: rel + '/', pasta: true, mtime: new Date() });
    const stats = await Promise.all(nomes.map(n => n.isFile() ? fsp.stat(path.join(dir, n.name)).catch(() => null) : null));
    for (const [k, n] of nomes.entries()) {
      const f = path.join(dir, n.name), r = rel ? `${rel}/${n.name}` : n.name;
      if (n.isSymbolicLink()) continue;
      if (n.isDirectory()) { if (!pular || !pular(f)) await andar(f, r); }
      else if (stats[k]) { itens.push({ rel: r, caminho: f, tam: stats[k].size, mtime: stats[k].mtime }); total += stats[k].size; }
      if (total > LIMITE) throw grande();
      if (itens.length > MAX_ITENS) throw demais();
    }
  };
  await andar(raiz, '');
  return { itens, total };
};

// escreve o zip em "saida" (stream); retorna uma Promise. pular: pastas que ficam fora do zip
const zipar = async (raiz, saida, pular) => {
  const { itens } = await listar(raiz, pular);
  let offset = 0, fechada = false;
  const central = [], pulados = [];
  saida.on('close', () => { fechada = true; }); saida.on('error', () => { fechada = true; });
  // espera o navegador consumir; se ele cancelar o download, para tudo
  const aguardar = () => new Promise((ok, no) => {
    if (fechada) return no(new Error('download cancelado'));
    const cancelou = () => { saida.off('drain', pronto); no(new Error('download cancelado')); };
    const pronto = () => { saida.off('close', cancelou); ok(); };
    saida.once('drain', pronto); saida.once('close', cancelou);
  });
  const escrever = async buf => { if (fechada) throw new Error('download cancelado'); offset += buf.length; if (!saida.write(buf)) await aguardar(); };
  for (const it of itens) {
    // arquivo travado por outro programa (ex.: mundo do Minecraft em uso): pula em vez de quebrar o zip
    if (!it.pasta) { try { await (await fsp.open(it.caminho, 'r')).close(); } catch { pulados.push(it.rel); continue; } }
    const nome = Buffer.from(it.rel, 'utf8'), { hora, data } = dosData(it.mtime);
    const metodo = it.pasta ? 0 : 8, inicio = offset, extra = extraUnicode(nome);
    // cabecalho local: tamanhos e CRC vao no "data descriptor" depois dos dados (bit 3)
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(metodo, 8);
    h.writeUInt16LE(hora, 10); h.writeUInt16LE(data, 12); h.writeUInt16LE(nome.length, 26); h.writeUInt16LE(extra.length, 28);
    await escrever(h); await escrever(nome); await escrever(extra);
    let crc = 0, tamC = 0, tam = 0;
    if (!it.pasta) {
      await new Promise((ok, no) => {
        const z = zlib.createDeflateRaw({ level: 6 });
        const leitor = fs.createReadStream(it.caminho);
        leitor.on('data', b => { crc = crc32(crc, b); tam += b.length; });
        leitor.on('error', no); z.on('error', no);
        z.on('data', b => {
          if (fechada) { leitor.destroy(); return no(new Error('download cancelado')); }
          tamC += b.length; offset += b.length;
          if (!saida.write(b)) { z.pause(); aguardar().then(() => z.resume(), no); }
        });
        z.on('end', ok);
        leitor.pipe(z);
      });
    }
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0); dd.writeInt32LE(crc, 4); dd.writeUInt32LE(tamC, 8); dd.writeUInt32LE(tam, 12);
    await escrever(dd);
    central.push({ nome, extra, metodo, hora, data, crc, tamC, tam, inicio, pasta: it.pasta });
  }
  const inicioCentral = offset;
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0808, 8); h.writeUInt16LE(c.metodo, 10);
    h.writeUInt16LE(c.hora, 12); h.writeUInt16LE(c.data, 14); h.writeInt32LE(c.crc, 16); h.writeUInt32LE(c.tamC, 20); h.writeUInt32LE(c.tam, 24);
    h.writeUInt16LE(c.nome.length, 28); h.writeUInt16LE(c.extra.length, 30); h.writeUInt32LE(c.pasta ? 0x10 : 0, 38); h.writeUInt32LE(c.inicio, 42);
    await escrever(h); await escrever(c.nome); await escrever(c.extra);
  }
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(central.length, 8); fim.writeUInt16LE(central.length, 10);
  fim.writeUInt32LE(offset - inicioCentral, 12); fim.writeUInt32LE(inicioCentral, 16);
  await escrever(fim);
  return { arquivos: central.filter(c => !c.pasta).length, total: itens.reduce((s, it) => s + (it.tam || 0), 0), pulados };
};

module.exports = { zipar, listar };
