// Lembra se cada container deve ficar ligado ou desligado (o que o usuario escolheu pelo NervOS)
// e, quando o NervOS abre, deixa os containers assim. Cobre containers com politica de reinicio
// "no" (nao voltariam sozinhos) e "always" (voltariam mesmo tendo sido desligados).
const config = require('./config');
const { criarStore } = require('./store');
const { docker, status } = require('./docker');

const store = criarStore(config.ARQ_ESTADOS, {});   // nome do container -> 'ligado' | 'desligado'

const definir = (nome, estado) => {
  if (!nome) return;
  store.atualizar(d => { if (estado) d[nome] = estado; else delete d[nome]; });
};
const ler = () => { try { return store.ler(); } catch { return {}; } };

// aplica os estados lembrados; retorna o que fez
const reconciliar = async () => {
  const desejados = ler(), feitos = [];
  if (!Object.keys(desejados).length) return feitos;
  const lista = await docker.listContainers({ all: true });   // lanca erro se o Docker ainda nao abriu
  for (const c of lista) {
    const nome = c.Names[0].slice(1), quer = desejados[nome];
    if (!quer) continue;
    const ligado = c.State === 'running' || c.State === 'restarting';
    try {
      if (quer === 'ligado' && !ligado) { await docker.getContainer(c.Id).start(); feitos.push(`${nome}: ligado`); }
      else if (quer === 'desligado' && ligado) { await docker.getContainer(c.Id).stop(); feitos.push(`${nome}: desligado`); }
    } catch (e) { feitos.push(`${nome}: falhou (${e.message})`); }
  }
  // containers que nao existem mais saem da lista
  const existentes = new Set(lista.map(c => c.Names[0].slice(1)));
  if (Object.keys(desejados).some(n => !existentes.has(n))) store.atualizar(d => { for (const n of Object.keys(d)) if (!existentes.has(n)) delete d[n]; });
  return feitos;
};

// o Docker Desktop costuma abrir depois do NervOS: tenta a cada 20 s por ate 30 min
const reconciliarQuandoDockerAbrir = () => {
  const limite = Date.now() + 30 * 60 * 1000;
  let avisou = false;
  const tentar = async () => {
    try {
      const feitos = await reconciliar();
      if (feitos.length) console.log('[NervOS] estados dos containers restaurados:', feitos.join(', '));
    } catch {
      if (!avisou) {
        avisou = true;
        const s = await status(true).catch(() => null);
        if (s && !s.instalado) console.log('[NervOS] Docker não está instalado: só os apps do sistema (Projetos) serão gerenciados');
        else console.log('[NervOS] Docker não está acessível no momento: os containers serão ajustados assim que o Docker responder');
      }
      if (Date.now() < limite) setTimeout(tentar, 20000).unref();
      else console.log('[NervOS] Docker não respondeu em 30 min; estados dos containers não foram restaurados');
    }
  };
  setTimeout(tentar, 3000).unref();
};

module.exports = { definir, ler, reconciliar, reconciliarQuandoDockerAbrir };
