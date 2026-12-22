// WebSocket minimo (RFC 6455) sem dependencias: so o que o terminal dos containers precisa
// (mensagens de texto, ping/pong e fechamento). Limite de 1 MB por mensagem.
const crypto = require('crypto');
const { EventEmitter } = require('events');

const MAX = 1024 * 1024;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const quadro = (op, dados) => {
  const n = dados.length;
  let cab;
  if (n < 126) cab = Buffer.from([0x80 | op, n]);
  else if (n < 65536) { cab = Buffer.alloc(4); cab[0] = 0x80 | op; cab[1] = 126; cab.writeUInt16BE(n, 2); }
  else { cab = Buffer.alloc(10); cab[0] = 0x80 | op; cab[1] = 127; cab.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([cab, dados]);
};

// responde o "upgrade" e devolve a conexao: .enviar(texto), .fechar(), eventos 'mensagem' e 'fechar'
const aceitar = (req, socket) => {
  const chave = req.headers['sec-websocket-key'];
  if (!chave || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  const aceite = crypto.createHash('sha1').update(chave + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);

  const ws = new EventEmitter();
  let buf = Buffer.alloc(0), partes = [], tamPartes = 0, fechado = false;
  const terminar = () => { if (fechado) return; fechado = true; ws.emit('fechar'); };
  // retorna false se o navegador nao esta dando conta de receber: quem envia pausa ate o evento 'drain'
  ws.enviar = txt => (fechado || !socket.writable) ? true : socket.write(quadro(1, Buffer.from(String(txt), 'utf8')));
  ws.fechar = (codigo = 1000, motivo = '') => {
    if (fechado) return;
    const c = Buffer.alloc(2); c.writeUInt16BE(codigo);
    try { socket.end(quadro(8, Buffer.concat([c, Buffer.from(String(motivo)).subarray(0, 120)]))); } catch { }
    // o end() so fecha o envio: sem o destroy o outro lado continuaria mandando mensagens
    setTimeout(() => socket.destroy(), 1000).unref();
    terminar();
  };
  socket.on('drain', () => ws.emit('drain'));
  // muita coisa esperando para sair (comando com saida enorme): quem envia deve pausar ate o 'drain'
  ws.cheio = () => !fechado && socket.writableLength > 1024 * 1024;
  // pausa os fluxos enquanto o navegador nao consome o que ja foi mandado
  ws.segurar = (...fluxos) => {
    if (!ws.cheio() || ws.segurando) return;
    ws.segurando = true;
    fluxos.forEach(f => f.pause());
    ws.once('drain', () => { ws.segurando = false; fluxos.forEach(f => { try { f.resume(); } catch { } }); });
  };

  socket.on('data', d => {
    if (fechado) return;   // ja fechado (senha errada, sessao encerrada...): ignora o que ainda chegar
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 2 && !fechado) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, mascarado = buf[1] & 0x80;
      let n = buf[1] & 0x7f, pos = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); pos = 4; }
      else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); pos = 10; }
      if (!mascarado || n > MAX) return ws.fechar(1002, 'quadro inválido');   // o navegador sempre manda mascarado
      if (buf.length < pos + 4 + n) return;   // quadro ainda incompleto
      const mascara = buf.subarray(pos, pos + 4), dados = Buffer.from(buf.subarray(pos + 4, pos + 4 + n));
      for (let i = 0; i < n; i++) dados[i] ^= mascara[i & 3];
      buf = buf.subarray(pos + 4 + n);
      if (op === 8) return ws.fechar();
      if (op === 9) { if (socket.writable) socket.write(quadro(10, dados)); continue; }   // ping -> pong
      if (op === 10) continue;
      if (op <= 2) {   // 0 = continuacao, 1 = texto, 2 = binario
        partes.push(dados); tamPartes += n;
        if (tamPartes > MAX) return ws.fechar(1009, 'mensagem grande demais');
        if (fin) { const msg = Buffer.concat(partes).toString('utf8'); partes = []; tamPartes = 0; ws.emit('mensagem', msg); }
      }
    }
  });
  socket.on('close', terminar);
  socket.on('error', terminar);
  return ws;
};

module.exports = { aceitar };
