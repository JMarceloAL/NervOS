// Rede do servidor: bytes recebidos e enviados pelas placas de rede de verdade. Fica de fora o loopback e as placas
// virtuais (Docker, WSL, Hyper-V, VPN), que contariam o mesmo trafego duas vezes. Os contadores sao acumulados
// desde que a placa ligou; a velocidade sai da diferenca entre duas medicoes.
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

// erro curto para a tela e o log (sem a linha de comando inteira que o execFile poe na mensagem)
const motivo = (e, stderr, prog) => e.code === 'ENOENT' ? `${prog} não encontrado`
  : e.killed ? `${prog} não respondeu a tempo`
  : (String(stderr || '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || `${prog} falhou (código ${e.code})`).slice(0, 200);

// Windows: uma chamada do PowerShell traz as placas fisicas (nome, bytes, estado e velocidade do link). Sem nenhuma
// fisica (maquina virtual, placa de rede USB que o Windows nao marca como fisica...) usa as ligadas, menos o loopback.
// A saida vai em UTF-8 para nomes como "Conexão Local" chegarem certos (e baterem com os de os.networkInterfaces).
const SCRIPT_WIN = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; "
  + "$l = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue); "
  + "if (-not $l.Count) { $l = @(Get-NetAdapter -ErrorAction Stop | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -notmatch 'Loopback' }) }; "
  + "foreach ($a in $l) { $s = $a | Get-NetAdapterStatistics -ErrorAction SilentlyContinue; "
  + "'{0}|{1}|{2}|{3}|{4}' -f $a.Name, [uint64]$s.ReceivedBytes, [uint64]$s.SentBytes, $a.Status, [uint64]$a.ReceiveLinkSpeed }";
const lerPowerShell = () => new Promise((resolve, reject) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT_WIN], { windowsHide: true, timeout: 15000 }, (e, out, err) => {
    if (e) return reject(new Error(motivo(e, err, 'PowerShell')));
    const placas = String(out).split(/\r?\n/).map(l => l.trim().split('|')).filter(p => p.length === 5 && p[0])
      .map(([nome, rx, tx, estado, vel]) => ({ nome, rx: Number(rx) || 0, tx: Number(tx) || 0, ativa: /^up$/i.test(estado), mbps: Number(vel) > 0 ? Math.round(Number(vel) / 1e6) : null }));
    if (!placas.length) return reject(new Error('o Windows não listou nenhuma placa de rede (Get-NetAdapter)'));
    resolve(placas);
  });
});
// reserva sem PowerShell: "netstat -e" da o total de todas as placas. A primeira linha com dois numeros e a de bytes
// (o nome da linha muda com o idioma do Windows, a ordem nao)
const lerNetstat = () => new Promise((resolve, reject) => {
  execFile('netstat.exe', ['-e'], { windowsHide: true, timeout: 10000 }, (e, out, err) => {
    if (e) return reject(new Error(motivo(e, err, 'netstat')));
    const m = String(out).split(/\r?\n/).map(l => /\s(\d+)\s+(\d+)\s*$/.exec(l)).find(Boolean);
    if (!m) return reject(new Error('o netstat não mostrou os bytes da rede'));
    resolve([{ nome: 'Todas as placas', rx: Number(m[1]), tx: Number(m[2]), ativa: true, mbps: null }]);
  });
});
const lerWindows = () => lerPowerShell().catch(e1 => lerNetstat().catch(e2 => { throw new Error(`${e1.message}; reserva: ${e2.message}`); }));

// Linux: /sys/class/net (as virtuais ficam em /sys/devices/virtual/net)
const lerLinux = async () => {
  let nomes;
  try { nomes = fs.readdirSync('/sys/class/net'); } catch (e) { throw new Error(`não deu para ler /sys/class/net (${e.code || e.message})`); }
  const ler = (n, arq) => { try { return fs.readFileSync(`/sys/class/net/${n}/${arq}`, 'utf8').trim(); } catch { return ''; } };
  const placas = nomes.filter(n => { try { return !fs.realpathSync(`/sys/class/net/${n}`).includes('/virtual/'); } catch { return false; } })
    .map(n => {
      const vel = Number(ler(n, 'speed'));   // Wi-Fi nao informa
      return { nome: n, rx: Number(ler(n, 'statistics/rx_bytes')) || 0, tx: Number(ler(n, 'statistics/tx_bytes')) || 0, ativa: ler(n, 'operstate') === 'up', mbps: vel > 0 ? vel : null };
    });
  if (!placas.length) throw new Error('nenhuma placa de rede física em /sys/class/net');
  return placas;
};

const ipDe = nome => ((os.networkInterfaces()[nome] || []).find(e => e.family === 'IPv4' && !e.internal) || {}).address || '';

// quem pede ao mesmo tempo divide a mesma leitura, e uma recente (idade em ms) e reaproveitada.
// falha: o motivo da ultima leitura que nao deu certo (vai para a tela e, quando muda, para o log)
let ultima = null, penultima = null, medindo = null, falha = '';
const medir = (idade = 0) => {
  if (medindo) return medindo;
  if (idade && ultima && Date.now() - ultima.t < idade) return Promise.resolve(ultima);
  medindo = (process.platform === 'win32' ? lerWindows() : lerLinux())
    .then(placas => {
      if (falha) console.log('[NervOS] rede: leitura voltou a funcionar');
      falha = '';
      penultima = ultima;
      ultima = { t: Date.now(), placas: placas.map(p => ({ ...p, ip: ipDe(p.nome) })) };
      return ultima;
    })
    .catch(e => {
      const m = e.message || String(e);
      if (m !== falha) console.log(`[NervOS] rede: não consegui medir (${m})`);
      falha = m; ultima = penultima = null;
      return null;
    })
    .finally(() => { medindo = null; });
  return medindo;
};

// bytes por segundo entre duas leituras: de cada placa e o total (placa que zerou o contador fica sem valor)
const taxa = (ant, at) => {
  const s = ant && at ? (at.t - ant.t) / 1000 : 0;
  const placas = (at ? at.placas : []).map(p => {
    const a = s > 0 && ant.placas.find(x => x.nome === p.nome), ok = a && p.rx >= a.rx && p.tx >= a.tx;
    return { nome: p.nome, ip: p.ip, ativa: p.ativa, mbps: p.mbps, rx: ok ? Math.round((p.rx - a.rx) / s) : null, tx: ok ? Math.round((p.tx - a.tx) / s) : null };
  });
  const com = placas.filter(p => p.rx != null), soma = k => com.reduce((t, p) => t + p[k], 0);
  return { rx: com.length ? soma('rx') : null, tx: com.length ? soma('tx') : null, placas };
};

// agora: velocidade entre as duas ultimas leituras (a tela de graficos pede a cada poucos segundos)
const agora = async () => {
  await medir(2500);
  if (ultima && !penultima) { await new Promise(r => setTimeout(r, 1000)); await medir(); }   // primeira vez: precisa de duas leituras
  return { t: ultima ? ultima.t : Date.now(), ...taxa(penultima, ultima), ...(falha ? { erro: falha } : {}) };
};

module.exports = { medir, taxa, agora };
