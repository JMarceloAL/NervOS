let T = localStorage.t || '', aba = 'inicio', timer, ME = null;
// ao trocar a porta do NervOS a pagina chega com #t=TOKEN: guarda e limpa da barra de endereco
if (location.hash.startsWith('#t=')) {
    T = decodeURIComponent(location.hash.slice(3));
    try { localStorage.t = T; } catch { }
    history.replaceState(null, '', location.pathname + location.search);
}
const $ = s => document.querySelector(s);
const ABAS = [
    { k: 'inicio', nome: 'Início' },
    { k: 'atalhos', nome: 'Meus apps', perm: 'atalhos.ver' },
    { k: 'apps', nome: 'Containers', perm: 'containers.ver' },
    { k: 'loja', nome: 'Loja', perm: 'loja.instalar' },
    { k: 'projetos', nome: 'Projetos', perm: 'projetos.ver' },
    { k: 'processos', nome: 'Processos', perm: 'processos.ver' },
    { k: 'arquivos', nome: 'Arquivos', perm: 'arquivos.ver' },
    { k: 'terminal', nome: 'Terminal', perm: ['sistema.terminal', 'containers.terminal'] },
    { k: 'graficos', nome: 'Gráficos', perm: 'monitor.ver' },
    { k: 'tarefas', nome: 'Tarefas', perm: 'tarefas.gerenciar' },
    { k: 'atividades', nome: 'Atividades', perm: 'atividades.ver' },
    { k: 'usuarios', nome: 'Usuários', perm: 'usuarios.gerenciar' },
    { k: 'sistema', nome: 'Sistema', fim: true }   // fim: no menu, separada das outras (todos veem: tem a Minha conta)
];
const gb = b => b == null ? '-' : (b / 1073741824).toFixed(1) + ' GB';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// valor seguro dentro de onclick="...": escapa tambem o & (um nome de arquivo com "&quot;" fecharia a string do JS)
const q = s => esc(JSON.stringify(s));
const pode = p => !!ME && ME.permissoes.includes(p);
const podeAba = a => !a.perm || [].concat(a.perm).some(pode);   // perm pode ser uma lista (basta uma)

// interface escolhida neste navegador: a classica (este painel) ou a nova (nova.html, em teste). Vale para o login
// e para quem abre o endereco do NervOS ja logado; cada navegador lembra a sua escolha.
const INTERFACES = { classica: '/painel', nova: '/nova.html' };
// a Nerv (chave interna 'nova', arquivo nova.html) e a padrao: so abre a classica quem escolheu ela neste navegador
const interfaceEscolhida = () => { try { return localStorage.interface === 'classica' ? 'classica' : 'nova'; } catch { return 'nova'; } };
function trocarInterface(k) {
    try { localStorage.interface = k; } catch { }
    window.location.href = INTERFACES[k];
}
// a interface Nerv (nova.html) carrega este mesmo arquivo para as abas; estes avisos alimentam a moldura dela
// (troca de aba, tempo real e conexao). Na classica ninguem escuta e nada muda.
const INTERFACE_ATUAL = location.pathname.startsWith('/nova') ? 'nova' : 'classica';
const avisarInterface = (nome, detalhe) => document.dispatchEvent(new CustomEvent('nervos:' + nome, { detail: detalhe }));

const isLoginPage = !!document.getElementById('login');
const isPainelPage = !!document.getElementById('app');

async function api(u, o = {}) {
    o.headers = { ...o.headers, Authorization: 'Bearer ' + T, 'Content-Type': 'application/json' };
    const r = await fetch(u, o);
    if (r.status === 401) { sair(false); throw 0; }
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw Object.assign(new Error(j.erro || 'Erro'), { status: r.status });
    return j;
}

async function entrar() {
    const senhaEl = $('#senha');
    if (!senhaEl) return;

    try {
        const r = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usuario: ($('#usuario') || {}).value || '', senha: senhaEl.value })
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.erro);
        T = localStorage.t = j.token;
        window.location.href = INTERFACES[interfaceEscolhida()];
    } catch (e) {
        const errEl = $('#lerr');
        if (errEl) errEl.textContent = e.message;
        const box = $('#login'); if (box) { box.classList.remove('erro'); void box.offsetWidth; box.classList.add('erro'); }
    }
}

async function sair(avisarServidor = true) {
    if (avisarServidor && T) { try { await fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + T } }); } catch { } }
    localStorage.removeItem('t');
    T = '';
    window.location.href = INTERFACE_ATUAL === 'nova' ? INTERFACES.nova : '/login.html';   // a Nerv tem o proprio login
}

async function iniciar() {
    try { ME = await api('/api/me'); }
    catch (e) { if (e) $('#m').innerHTML = `<div class=card><p>${esc(e.message)}</p></div>`; return; }
    if (ME.trocarSenha) return telaTrocarSenha();
    montarNav();
    conectarEventos();
    // quem so usa os apps (sem status, containers nem projetos) cai direto em Meus apps
    ir(pode('atalhos.ver') && !pode('monitor.ver') && !pode('containers.ver') && !pode('projetos.ver') ? 'atalhos' : 'inicio');
}

// ---- troca de senha obrigatoria (usuario novo ou senha redefinida pelo administrador) ----
function telaTrocarSenha() {
    const u = $('#usuario-atual');
    if (u) u.innerHTML = `<b>${esc(ME.usuario)}</b><span>${esc(ME.perfil ? ME.perfil.nome : 'sem perfil')}</span>`;
    $('#nav').innerHTML = '<button onclick="sair()">Sair</button>';
    $('#m').innerHTML = `
        <div class="card troca-senha">
            <h3>Crie a sua senha</h3>
            <div class="mu">O administrador pediu para você criar uma senha nova antes de usar o painel. Só você vai saber a senha nova.</div>
            <label class="mu">Senha atual (a que você recebeu)</label><input id="ts-atual" type="password" autocomplete="current-password">
            <label class="mu">Nova senha (mínimo 6 caracteres)</label><input id="ts-nova" type="password" autocomplete="new-password">
            <label class="mu">Repita a nova senha</label><input id="ts-rep" type="password" autocomplete="new-password">
            <button class="btn p" onclick="salvarSenhaObrigatoria(this)">Salvar e entrar</button>
            <div id="ts-erro" class="erro-txt" style="min-height:20px;margin-top:8px;"></div>
        </div>`;
    $('#m').querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') salvarSenhaObrigatoria(); }));
    $('#ts-atual').focus();
}
async function salvarSenhaObrigatoria(b) {
    const erro = $('#ts-erro');
    try {
        if ($('#ts-nova').value !== $('#ts-rep').value) throw new Error('As senhas novas não conferem');
        if (b) b.disabled = true;
        await api('/api/me/senha', { method: 'POST', body: JSON.stringify({ atual: $('#ts-atual').value, nova: $('#ts-nova').value }) });
        iniciar();
    } catch (e) { if (e && erro) erro.textContent = e.message; if (b) b.disabled = false; }
}

// ---- tempo real (SSE): o servidor avisa quando algo muda; sem ele, a tela volta a perguntar a cada 4 s ----
let EVENTOS = null, EVENTOS_OK = false, AO_VIVO_TIMER = null;
function conectarEventos() {
    if (!window.EventSource || EVENTOS) return;
    const es = EVENTOS = new EventSource('/api/eventos?token=' + encodeURIComponent(T));
    es.addEventListener('pronto', () => { EVENTOS_OK = true; avisarInterface('conexao', { ok: true }); });
    es.onerror = () => {
        EVENTOS_OK = false;
        avisarInterface('conexao', { ok: false });
        if (es.readyState === 2) { EVENTOS = null; setTimeout(conectarEventos, 15000); }   // fechou de vez (ex.: reinicio): tenta de novo
    };
    es.addEventListener('stats', e => {
        const s = JSON.parse(e.data);
        avisarInterface('sse', { tipo: 'stats', dados: s });
        if (aba === 'inicio' && $('#ini-status')) desenharStatus(s);
    });
    ['containers', 'projetos'].forEach(t => es.addEventListener(t, () => {
        avisarInterface('sse', { tipo: t });
        if (!['inicio', 'apps', 'projetos', 'atalhos'].includes(aba)) return;
        clearTimeout(AO_VIVO_TIMER);
        AO_VIVO_TIMER = setTimeout(() => { if (!renderizando && !document.querySelector('.modal-bg')) render(); }, 300);
    }));
    es.addEventListener('historico', () => { if (aba === 'graficos') carregarGraficos(); });
}

function montarNav() {
    const navEl = $('#nav'); if (!navEl) return;
    const u = $('#usuario-atual');
    if (u) u.innerHTML = `<b>${esc(ME.usuario)}</b><span>${esc(ME.perfil ? ME.perfil.nome : 'sem perfil')}</span>`;
    // Sistema aparece para todos: quem nao administra ve so "Minha conta" (trocar a propria senha)
    navEl.innerHTML = ABAS.filter(podeAba).map(a => `<button data-k=${a.k}${a.fim ? ' class="nav-sep"' : ''} onclick="ir('${a.k}')">${a.nome}</button>`).join('')
        + '<button onclick="sair()">Sair</button>';
    if (TERMS.raiz) termDesenharAbas();   // mantem o contador de terminais abertos
}

// recarrega as permissoes (ex.: depois de editar o proprio usuario)
async function atualizarSessao() {
    ME = await api('/api/me');
    montarNav();
    const a = ABAS.find(x => x.k === aba);
    ir(a && podeAba(a) ? aba : 'inicio');
}

// menu recolhivel do celular (no computador o botao fica escondido pelo CSS)
function alternarMenu(abrir) {
    const app = $('#app'); if (!app) return;
    abrir = abrir ?? !app.classList.contains('menu-aberto');
    app.classList.toggle('menu-aberto', abrir);
    const b = $('#menu-btn'); if (b) { b.textContent = abrir ? '✕' : '☰'; b.setAttribute('aria-expanded', abrir); }
}
if (isPainelPage) {
    $('#nav').addEventListener('click', e => { if (e.target.closest('button')) alternarMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') alternarMenu(false); });
}

function ir(k) {
    aba = k;
    clearInterval(timer);
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    const t = $('#aba-atual'), a = ABAS.find(x => x.k === k); if (t) t.textContent = a ? a.nome : '';
    const m = $('#m'); if (m) { m.classList.remove('ent'); void m.offsetWidth; m.classList.add('ent'); m.scrollTop = 0; }   // revela o conteudo so ao trocar de aba (e volta ao topo: so o conteudo rola)
    render();
    // com o tempo real ligado, so redesenha a cada 30 s (o texto "Up 5 minutes" muda sozinho); sem ele, a cada 4 s
    if (['inicio', 'apps', 'atalhos'].includes(k)) timer = setInterval(() => {
        if (EVENTOS_OK && Date.now() - ULTIMO_RENDER < (k === 'atalhos' ? 15000 : 30000)) return;
        if (!renderizando && !document.querySelector('.modal-bg')) render();
    }, 4000);
    avisarInterface('aba', { k, nome: a ? a.nome : '' });
}

// botoes "Abrir" de um container: usa a porta web marcada no catalogo (ex.: 8443:https) ou as primeiras portas TCP
// paginas web do container: as do rotulo painel.web (porta:esquema) ou as portas publicadas
const esqPadrao = p => [443, 8443, 9443].includes(Number(p)) ? 'https' : 'http';
const linksWeb = c => c.web
    ? c.web.split(',').map(x => { const [p, e] = x.split(':'); return { p, esq: e === 'https' ? 'https' : 'http' }; })
    : c.portas.slice(0, 4).map(p => ({ p, esq: esqPadrao(p) }));
const urlWeb = ({ p, esq }) => `${esq}://${location.hostname}:${encodeURIComponent(p)}`;

const bar = (p) => `<div class=bar><i style="width:${Math.min(100, p || 0)}%"></i></div>`;
const pill = on => `<span class="status-pill ${on ? '' : 'offline'}">${on ? 'online' : 'offline'}</span>`;

// ---- icone do app: o escolhido na edicao ou o da Loja (o servidor decide); sem icone, um desenho padrao ----
const ICONES_RUINS = new Set();   // links que nao abriram: nao tenta de novo a cada atualizacao da tela
const srcIcone = u => u.startsWith('/api/') ? u + '?token=' + encodeURIComponent(T) : u;
function iconeFalhou(img) {
    ICONES_RUINS.add(img.dataset.u);
    img.replaceWith(Object.assign(document.createElement('div'), { className: 'app-ic app-sem-logo', textContent: img.dataset.p }));
}
const iconeApp = (u, padrao = '📦') => u && !ICONES_RUINS.has(u)
    ? `<img class="app-ic" src="${esc(srcIcone(u))}" data-u="${esc(u)}" data-p="${padrao}" alt="" referrerpolicy="no-referrer" onerror="iconeFalhou(this)">`
    : `<div class="app-ic app-sem-logo">${padrao}</div>`;

// ---- nome do app: o escolhido na edicao (so aparece na tela) ou o de verdade ----
const tituloApp = x => x.titulo || x.nome;
const rotuloApp = x => x.titulo ? `${x.titulo} (${x.nome})` : x.nome;   // confirmacoes: mostra os dois
const h3App = x => `<h3 title="${esc(rotuloApp(x))}">${esc(tituloApp(x))}</h3>`;

// ---- barra de memoria dos cards: % da memoria do servidor que o app usa agora ----
// chaves: 'c:nome' (container) ou 'p:nome' (projeto), separadas por virgula (app do compose = soma dos containers)
let CONSUMO = null;   // ultima medicao { total, c: { nome: MB }, p: { nome: MB } }
let CONSUMO_EM = 0;
const ABAS_CONSUMO = ['inicio', 'apps', 'projetos', 'atalhos'];
const tamMB = mb => mb >= 1024 ? (mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB' : Math.round(mb) + ' MB';
const conteudoMem = chaves => {
    const v = CONSUMO ? chaves.split(',').map(k => (CONSUMO[k[0]] || {})[k.slice(2)]).filter(x => x != null) : [];
    if (!v.length) return `<div class="mem-topo"><span>Memória</span><span>medindo…</span></div>${bar(0)}`;
    const mb = v.reduce((s, x) => s + x, 0), p = mb / CONSUMO.total * 100;
    return `<div class="mem-topo"><span>Memória</span><span>${tamMB(mb)} · <b>${p.toLocaleString('pt-BR', { maximumFractionDigits: p < 10 ? 1 : 0 })}%</b></span></div>${bar(p)}`;
};
const barraMem = chaves => {
    const ks = chaves.filter(k => pode(k[0] === 'c' ? 'containers.ver' : 'projetos.ver'));
    return ks.length ? `<div class="mem" data-mem="${esc(ks.join(','))}" title="Memória que este app usa agora, em % da memória do servidor">${conteudoMem(ks.join(','))}</div>` : '';
};
// muda so as barras que estao na tela (sem redesenhar os cards)
async function atualizarMem() {
    if (document.hidden || !ABAS_CONSUMO.includes(aba) || !document.querySelector('.mem') || Date.now() - CONSUMO_EM < 9000) return;
    CONSUMO_EM = Date.now();
    try { CONSUMO = await api('/api/consumo'); } catch { return; }
    document.querySelectorAll('.mem').forEach(el => { el.innerHTML = conteudoMem(el.dataset.mem); });
    if (aba === 'apps') resumoCont();
    if (aba === 'projetos') resumoProj();
}
if (isPainelPage) setInterval(() => { if (ME) atualizarMem(); }, 2000);


// ---- listas de apps com filtro (Inicio, Projetos e Containers) ----
// O filtro fica fora da area atualizada a cada 4 s, entao o campo nao perde o foco nem o texto.
// ---- animacao de carregamento nos cards (iniciar / parar / reiniciar) ----
// O estado fica guardado por app: a lista se redesenha a cada 4 s e o card ja volta com a animacao.
const OCUPADOS = new Map();   // 'c:<id>' (container) ou 'p:<nome>' (projeto) -> texto exibido
const FEITOS = new Set();     // brilho verde rapido ao terminar
const ROTULOS = { start: 'Iniciando', stop: 'Parando', restart: 'Reiniciando', reset: 'Reiniciando', update: 'Atualizando' };
const classeCard = k => OCUPADOS.has(k) ? ' ocupado' : FEITOS.has(k) ? ' feito' : '';
const camadaCarregando = k => OCUPADOS.has(k)
    ? `<div class="card-carregando" role="status" aria-live="polite"><span class="giro"></span><span class="txt">${esc(OCUPADOS.get(k))}</span><i class="faixa-carga"></i></div>` : '';
function redesenharCards() { Object.keys(SECOES).forEach(k => { if ($('#l-' + k)) desenharLista(k); }); }

async function comCarregando(chave, acao, fn) {
    if (OCUPADOS.has(chave)) return;   // ja tem uma acao rodando nesse app
    OCUPADOS.set(chave, (ROTULOS[acao] || 'Aguarde') + '…');
    redesenharCards();
    const inicio = Date.now();
    let ok = true;
    try { await fn(); } catch (e) { ok = false; if (e) alert(e.message); }
    const falta = 700 - (Date.now() - inicio);   // tempo minimo para a animacao ser vista
    if (falta > 0) await new Promise(r => setTimeout(r, falta));
    OCUPADOS.delete(chave);
    if (ok) { FEITOS.add(chave); setTimeout(() => { FEITOS.delete(chave); redesenharCards(); }, 1500); }
    redesenharCards();
    await render();
}

// ---- apps de docker-compose (ex.: jitsi-web-1, jitsi-jvb-1...): um card so, com abinha para ver cada container ----
const EXPANDIDOS = new Set();   // nomes dos grupos abertos (a lista se redesenha a cada 4 s)
const agruparContainers = l => {
    const grupos = new Map();
    l.forEach(c => { if (c.grupo) grupos.set(c.grupo, [...(grupos.get(c.grupo) || []), c]); });
    const vistos = new Set();
    return l.flatMap(c => {
        const g = c.grupo && grupos.get(c.grupo);
        if (!g || g.length < 2) return [c];
        if (vistos.has(c.grupo)) return [];
        vistos.add(c.grupo);
        return [{ nome: c.grupo, titulo: c.tituloGrupo, membros: g, rodando: g.filter(m => m.estado === 'running').length }];
    });
};
const acharGrupo = nome => ['dk', 'cont'].map(k => (DADOS[k] || []).find(x => x.membros && x.nome === nome)).find(Boolean);
function alternarGrupo(nome) {
    EXPANDIDOS.has(nome) ? EXPANDIDOS.delete(nome) : EXPANDIDOS.add(nome);
    redesenharCards();
}
// iniciar / parar / reiniciar o app inteiro: a acao vale para todos os containers do grupo
function acaoGrupo(nome, a) {
    const g = acharGrupo(nome); if (!g) return;
    const alvos = g.membros.filter(m => a === 'start' ? m.estado !== 'running' : a === 'stop' ? m.estado === 'running' : true);
    return comCarregando('g:' + nome, a, async () => {
        const r = await Promise.allSettled(alvos.map(m => api(`/api/containers/${m.id}/${a}`, { method: 'POST' })));
        const falhas = r.filter(x => x.status === 'rejected' && x.reason).map(x => x.reason.message);
        if (falhas.length) throw new Error(falhas.join('\n'));
    });
}
// icone do grupo: o escolhido em algum container; senao o do container com pagina web (e nao, por ex., o do banco de dados)
const iconeGrupo = g => (g.membros.find(m => m.iconeProprio) || g.membros.find(m => m.icone && (m.web || m.portas.length)) || g.membros.find(m => m.icone) || {}).icone;
// ---- cards dos containers (aba Containers e Inicio): imagem, tempo ligado, portas e menu ⋯ ----
const UNIDADES_PT = { second: ['segundo', 'segundos'], minute: ['minuto', 'minutos'], hour: ['hora', 'horas'], day: ['dia', 'dias'], week: ['semana', 'semanas'], month: ['mês', 'meses'], year: ['ano', 'anos'] };
const tempoPt = t => t.replace(/^Less than a second$/i, '1 second').replace(/^About an? (\w+)$/i, '1 $1')
    .replace(/^(\d+) (second|minute|hour|day|week|month|year)s?$/i, (_, n, u) => `${n} ${UNIDADES_PT[u.toLowerCase()][n === '1' ? 0 : 1]}`);
const SAUDE_PT = { healthy: 'saudável', unhealthy: 'com problema', 'health: starting': 'iniciando', paused: 'pausado' };
const SAIDA_NORMAL = [0, 130, 137, 143];   // parado pelo docker stop (SIGTERM/SIGKILL) ou Ctrl+C: nao e erro
const codigoSaida = c => { const m = /^Exited \((-?\d+)\)/i.exec(c.status || ''); return m ? Number(m[1]) : null; };
// "Up 3 hours (healthy)", "Exited (1) 2 days ago"... do Docker, em portugues
function statusPt(s) {
    s = String(s || '');
    let m = s.match(/^Up (.+?)(?: \(([^)]+)\))?$/i);
    if (m) return `ligado há ${tempoPt(m[1])}${m[2] ? ' · ' + (SAUDE_PT[m[2].toLowerCase()] || m[2]) : ''}`;
    if ((m = s.match(/^Exited \((-?\d+)\) (.+) ago$/i))) return SAIDA_NORMAL.includes(Number(m[1])) ? `parado há ${tempoPt(m[2])}` : `parou com erro (código ${m[1]}) há ${tempoPt(m[2])}`;
    if ((m = s.match(/^Restarting \((-?\d+)\) (.+) ago$/i))) return `reiniciando sem parar (código ${m[1]})`;
    if (/^Created$/i.test(s)) return 'criado, nunca foi ligado';
    if (/^Dead$/i.test(s)) return 'travado no Docker (dead)';
    if (/^Removal/i.test(s)) return 'sendo removido';
    return s;
}
const alertaCont = c => ['restarting', 'dead'].includes(c.estado) || /unhealthy/i.test(c.status || '') || (codigoSaida(c) !== null && !SAIDA_NORMAL.includes(codigoSaida(c)));
const classeEst = c => alertaCont(c) || c.estado === 'paused' ? 'est-alerta' : c.estado === 'running' ? 'est-on' : 'est-off';
const pillCont = c => c.estado === 'restarting' ? '<span class="status-pill parcial">reiniciando</span>'
    : c.estado === 'paused' ? '<span class="status-pill neutro">pausado</span>' : pill(c.estado === 'running');
// "jellyfin/jellyfin:latest" -> ['jellyfin/jellyfin', 'latest']
const partesImagem = img => {
    img = String(img || '');
    const a = img.indexOf('@');
    if (a > 0) return [img.slice(0, a), img.slice(a + 1, a + 20)];
    if (/^sha256:/.test(img)) return [img.slice(7, 19), ''];
    const i = img.lastIndexOf(':');
    return i > img.lastIndexOf('/') ? [img.slice(0, i), img.slice(i + 1)] : [img, ''];
};
const ICONES_CNT = {
    abrir: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
    iniciar: '<path d="M7.5 5v14l11-7z"/>',
    parar: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    reiniciar: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
    logs: '<path d="M5 6h14M5 10h14M5 14h9M5 18h6"/>',
    terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7 9.5 3 2.5-3 2.5M12.5 15H17"/>',
    mais: '<circle cx="5.5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor"/>',
    imagem: '<path d="M12 3 3 7.5 12 12l9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>',
    relogio: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    novo: '<path d="M12 19V5M6 11l6-6 6 6"/>'
};
const icoCnt = k => svgTar(ICONES_CNT[k]);
const botaoIco = (k, titulo, acao) => `<button class="btn cnt-ib" onclick="${acao}" title="${titulo}" aria-label="${titulo}">${icoCnt(k)}</button>`;
const botaoMais = chave => `<button class="btn cnt-ib cnt-mais-btn" onclick="menuCont(event, ${q(chave)})" title="Mais opções" aria-label="Mais opções" aria-haspopup="menu">${icoCnt('mais')}</button>`;

// portas publicadas: com o container ligado, cada uma abre a pagina dela
const chipsPortas = cs => {
    const l = cs.flatMap(c => {
        const web = linksWeb(c), on = c.estado === 'running';
        return [...new Set([...web.map(w => String(w.p)), ...c.portas.map(String)])]
            .map(p => ({ p, esq: (web.find(w => String(w.p) === p) || { esq: esqPadrao(p) }).esq, on }));
    });
    if (!l.length) return '<div class="cnt-portas"><span class="cnt-sem-porta">sem portas publicadas</span></div>';
    return `<div class="cnt-portas">${l.slice(0, 6).map(x => x.on
        ? `<a class="cnt-porta" href="${urlWeb(x)}" target="_blank" rel="noopener" title="Abrir ${esc(urlWeb(x))}">:${esc(x.p)}<span aria-hidden="true">↗</span></a>`
        : `<span class="cnt-porta off" title="Ligue o container para abrir">:${esc(x.p)}</span>`).join('')}${l.length > 6 ? `<span class="cnt-sem-porta">+${l.length - 6}</span>` : ''}</div>`;
};

// opcoes do menu ⋯ ([rotulo, acao, classe] ou '-')
const opcoesMenuCont = (c, membro) => {
    const op = [], id = c.id, r = q(rotuloApp(c));
    if (pode('containers.editar')) op.push(['Editar portas, variáveis e pastas', `editarContainer('${id}')`]);
    if (c.atualizavel && pode('containers.atualizar')) op.push([c.atualizacao ? 'Atualizar para a versão nova' : 'Atualizar a imagem', `confirmarAtualizacao('${id}', ${r})`]);
    op.push('-');
    if (pode('containers.remover')) op.push(['Remover container', `removerContainer('${id}', ${r})`, 'd']);
    if (!membro && pode('containers.desinstalar')) op.push(['Desinstalar app…', `desinstalarApp('${id}')`, 'd']);
    return op;
};
const opcoesMenuGrupo = g => [
    ...(pode('containers.editar') ? [['Renomear', `renomearGrupo(${q(g.nome)})`]] : []), '-',
    ...(pode('containers.desinstalar') ? [['Desinstalar app (todos os containers)…', `desinstalarApp('${g.membros[0].id}')`, 'd']] : [])
];
const temMenu = op => op.some(o => o !== '-');

const botoesCont = (c, membro) => {
    const on = c.estado === 'running', ativo = on || ['restarting', 'paused'].includes(c.estado), ctl = pode('containers.controlar'), id = c.id;
    const web = on && linksWeb(c)[0];
    const principal = web ? `<a class="btn p cnt-abrir" href="${urlWeb(web)}" target="_blank" rel="noopener" title="Abrir ${esc(urlWeb(web))}">${icoCnt('abrir')}Abrir</a>`
        : !ativo && ctl ? `<button class="btn p cnt-abrir" onclick="acao('${id}','start')">${icoCnt('iniciar')}Iniciar</button>` : '';
    return `${principal}<span class="cnt-ibs">`
        + (ativo && ctl ? botaoIco('parar', 'Parar', `acao('${id}','stop')`) : '')
        + (on && ctl ? botaoIco('reiniciar', 'Reiniciar', `acao('${id}','restart')`) : '')
        + botaoIco('logs', 'Logs', `logs('${id}')`)
        + (on && pode('containers.terminal') ? botaoIco('terminal', 'Terminal', `modalTerminal('${id}', ${q(c.nome)})`) : '')
        + (temMenu(opcoesMenuCont(c, membro)) ? botaoMais('c:' + id) : '')
        + '</span>';
};

const cardCont = (c, membro) => {
    const on = c.estado === 'running', [repo, tag] = partesImagem(c.imagem);
    const sub = [c.titulo && c.nome, membro && c.servico && 'serviço ' + c.servico].filter(Boolean).join(' · ');
    const atualizar = c.atualizavel && pode('containers.atualizar') ? `<button class="btn" onclick="confirmarAtualizacao('${c.id}', ${q(rotuloApp(c))})">Atualizar</button>` : '';
    return `
    <div class="card app-mini cnt-card ${classeEst(c)}${classeCard('c:' + c.id)}">
        <div class="topo">${iconeApp(c.icone)}<div class="cnt-nome">${h3App(c)}${sub ? `<span class="mu linha1">${esc(sub)}</span>` : ''}</div>${pillCont(c)}</div>
        <div class="cnt-meta">
            <span class="cnt-linha" title="Imagem: ${esc(c.imagem)}">${icoCnt('imagem')}<span class="linha1">${esc(repo)}</span>${tag ? `<b class="cnt-tag">${esc(tag)}</b>` : ''}</span>
            <span class="cnt-linha cnt-tempo" title="${esc(c.status || '')}">${icoCnt('relogio')}<span class="linha1">${esc(statusPt(c.status) || c.estado)}</span></span>
        </div>
        ${chipsPortas([c])}
        ${on ? barraMem(['c:' + c.nome]) : ''}
        ${c.atualizacao ? `<div class="cnt-novo" title="Existe uma versão mais nova desta imagem">${icoCnt('novo')}<span>Versão nova disponível</span>${atualizar}</div>` : ''}
        <div class="cnt-acoes">${botoesCont(c, membro)}</div>
        ${camadaCarregando('c:' + c.id)}
    </div>`;
};

const cardGrupoCont = g => {
    const n = g.membros.length, aberto = EXPANDIDOS.has(g.nome), nm = q(g.nome), ctl = pode('containers.controlar');
    const ligados = g.membros.filter(m => m.estado === 'running'), upd = g.membros.filter(m => m.atualizacao).length;
    const estado = g.rodando === n ? pill(true) : !g.rodando ? pill(false) : `<span class="status-pill parcial">${g.rodando}/${n} online</span>`;
    const cls = g.membros.some(alertaCont) || (g.rodando && g.rodando < n) ? 'est-alerta' : g.rodando ? 'est-on' : 'est-off';
    const web = ligados.map(m => linksWeb(m)[0]).find(Boolean);
    const principal = web ? `<a class="btn p cnt-abrir" href="${urlWeb(web)}" target="_blank" rel="noopener" title="Abrir ${esc(urlWeb(web))}">${icoCnt('abrir')}Abrir</a>`
        : ctl && g.rodando < n ? `<button class="btn p cnt-abrir" onclick="acaoGrupo(${nm},'start')">${icoCnt('iniciar')}${g.rodando ? 'Iniciar todos' : 'Iniciar'}</button>` : '';
    const icones = (web && ctl && g.rodando < n ? botaoIco('iniciar', 'Iniciar os que estão parados', `acaoGrupo(${nm},'start')`) : '')
        + (g.rodando && ctl ? botaoIco('parar', 'Parar todos', `acaoGrupo(${nm},'stop')`) + botaoIco('reiniciar', 'Reiniciar todos', `acaoGrupo(${nm},'restart')`) : '')
        + (temMenu(opcoesMenuGrupo(g)) ? botaoMais('g:' + g.nome) : '');
    return `
    <div class="card app-mini grupo cnt-card cnt-grupo ${cls}${aberto ? ' aberto' : ''}${classeCard('g:' + g.nome)}">
        <div class="topo">${iconeApp(iconeGrupo(g))}<div class="cnt-nome">${h3App(g)}<span class="mu linha1">${n} containers · docker-compose</span></div>${estado}</div>
        <div class="cnt-svcs">${g.membros.map(m => `<span class="cnt-svc ${classeEst(m)}" title="${esc(m.nome)} · ${esc(statusPt(m.status))}"><i></i>${esc(m.servico || m.nome)}</span>`).join('')}</div>
        ${chipsPortas(g.membros)}
        ${g.rodando ? barraMem(ligados.map(m => 'c:' + m.nome)) : ''}
        ${upd ? `<div class="cnt-novo">${icoCnt('novo')}<span>Versão nova em ${upd} container${upd > 1 ? 's' : ''}</span>${aberto ? '' : `<button class="btn" onclick="alternarGrupo(${nm})">Ver</button>`}</div>` : ''}
        <div class="cnt-acoes">${principal}<span class="cnt-ibs">${icones}</span></div>
        ${aberto ? `<div class="grid apps-grid grupo-membros">${g.membros.map(m => cardCont(m, true)).join('')}</div>` : ''}
        <button class="aba-grupo" onclick="alternarGrupo(${nm})" aria-expanded="${aberto}">${aberto ? '▴ recolher' : `▾ ver os ${n} containers`}</button>
        ${camadaCarregando('g:' + g.nome)}
    </div>`;
};

// menu ⋯: fica no body (o card nao corta e a lista pode se redesenhar com ele aberto)
function fecharMenuCont() { const m = document.getElementById('cnt-menu'); if (m) m.remove(); }
function menuCont(e, chave) {
    e.stopPropagation();
    const velho = document.getElementById('cnt-menu');
    fecharMenuCont();
    if (velho && velho.dataset.dono === chave) return;   // segundo clique no mesmo ⋯ fecha
    const id = chave.slice(2), l = (aba === 'inicio' ? DADOS.dk : DADOS.cont) || [];
    let op = [];
    if (chave[0] === 'g') { const g = acharGrupo(id); if (g) op = opcoesMenuGrupo(g); }
    else if (chave[0] === 'p') { const p = ((aba === 'inicio' ? DADOS.sis : DADOS.proj) || []).find(x => x.nome === id); if (p) op = opcoesMenuProj(p); }
    else {
        const solto = l.find(x => !x.membros && x.id === id), membro = !solto && l.flatMap(x => x.membros || []).find(m => m.id === id);
        if (solto || membro) op = opcoesMenuCont(solto || membro, !solto);
    }
    op = op.filter((o, i) => o !== '-' || (i > 0 && op[i - 1] !== '-'));
    while (op[0] === '-') op.shift();
    while (op[op.length - 1] === '-') op.pop();
    if (!op.length) return;
    const m = document.createElement('div');
    m.id = 'cnt-menu'; m.className = 'menu-ctx'; m.dataset.dono = chave; m.setAttribute('role', 'menu');
    m.innerHTML = op.map(o => o === '-' ? '<hr>' : `<button role="menuitem" class="${o[2] || ''}" onclick="fecharMenuCont();${o[1]}">${esc(o[0])}</button>`).join('');
    document.body.appendChild(m);
    const r = e.currentTarget.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, r.bottom + 4 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4) + 'px';
    m.querySelector('button').focus({ preventScroll: true });
}
document.addEventListener('mousedown', e => { if (!e.target.closest('#cnt-menu, .cnt-mais-btn')) fecharMenuCont(); });
window.addEventListener('scroll', fecharMenuCont, true);
window.addEventListener('blur', fecharMenuCont);
document.addEventListener('keydown', e => {
    const menu = document.getElementById('cnt-menu'); if (!menu) return;
    const bs = [...menu.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
    if (e.key === 'Escape') fecharMenuCont();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
});

// ---- cards dos projetos (aba Projetos e Inicio): pasta, arquivo, porta e menu ⋯ ----
const ICONES_PRJ = {
    pasta: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
    arquivo: '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5z"/><path d="M14 3.5V8h4"/>',
    docker: '<path d="M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7z"/><path d="M12 12 3.5 7M12 12l8.5-5M12 12v9.5"/>'
};
const nomeArquivo = c => String(c || '').split(/[\\/]/).pop();
// projeto em Docker: como antes, se gerencia na aba Containers (sem menu aqui)
const opcoesMenuProj = p => pode('projetos.gerenciar') && p.tipo !== 'docker'
    ? [['Editar arquivo e porta', `editarProjeto(${q(p.nome)})`], '-', ['Remover do NervOS', `removerProjeto(${q(p.nome)})`, 'd']] : [];
// projeto em Docker: abre a aba Containers ja filtrada nele
function verNoContainers(nome) { FILTROS.cont = { q: nome, st: '' }; ir('apps'); }

const cardProj = p => {
    const on = p.status === 'running', docker = p.tipo === 'docker', ctl = pode('projetos.controlar'), nm = q(p.nome);
    const web = p.porta ? { p: p.porta, esq: esqPadrao(p.porta) } : null, abre = on || docker;   // o estado do projeto em Docker fica na aba Containers
    const sub = [p.titulo && p.nome, docker ? 'projeto em Docker' : 'app do sistema'].filter(Boolean).join(' · ');
    const exec = docker ? `container Node.js · ${p.comando || 'node server.js'}` : p.arquivo ? nomeArquivo(p.arquivo) : (p.comando || 'node server.js');
    const portas = web ? `<div class="cnt-portas">${abre ? `<a class="cnt-porta" href="${urlWeb(web)}" target="_blank" rel="noopener" title="Abrir ${esc(urlWeb(web))}">:${esc(p.porta)}<span aria-hidden="true">↗</span></a>` : `<span class="cnt-porta off" title="Ligue o app para abrir">:${esc(p.porta)}</span>`}</div>`
        : '<div class="cnt-portas"><span class="cnt-sem-porta">sem porta</span></div>';
    const principal = abre && web ? `<a class="btn p cnt-abrir" href="${urlWeb(web)}" target="_blank" rel="noopener" title="Abrir ${esc(urlWeb(web))}">${icoCnt('abrir')}Abrir</a>`
        : !on && ctl && !docker ? `<button class="btn p cnt-abrir" onclick="acaoProjeto(${nm},'start')">${icoCnt('iniciar')}Iniciar</button>` : '';
    const icones = docker
        ? `<button class="btn cnt-ib" onclick="verNoContainers(${nm})" title="Ligar, parar e ver os logs na aba Containers" aria-label="Ver na aba Containers">${svgTar(ICONES_PRJ.docker)}</button>`
        : (on && ctl ? botaoIco('parar', 'Parar', `acaoProjeto(${nm},'stop')`) + botaoIco('reiniciar', 'Reiniciar', `acaoProjeto(${nm},'restart')`) : '')
            + botaoIco('logs', 'Logs', `logsProjeto(${nm})`);
    return `
    <div class="card app-mini cnt-card prj-card ${on ? 'est-on' : 'est-off'}${docker ? ' prj-docker' : ''}${classeCard('p:' + p.nome)}">
        <div class="topo">${iconeApp(p.icone, '⚙️')}<div class="cnt-nome">${h3App(p)}<span class="mu linha1">${esc(sub)}</span></div>${pill(on)}</div>
        <div class="cnt-meta">
            <span class="cnt-linha" title="${esc(p.pasta || '')}">${svgTar(ICONES_PRJ.pasta)}<span class="linha1">${esc(p.pasta || 'Sem pasta')}</span></span>
            <span class="cnt-linha" title="${esc(docker ? '' : p.arquivo || p.comando || '')}">${svgTar(docker ? ICONES_PRJ.docker : ICONES_PRJ.arquivo)}<span class="linha1">${esc(exec)}</span></span>
        </div>
        ${portas}
        ${on ? barraMem(['p:' + p.nome]) : ''}
        <div class="cnt-acoes">${principal}<span class="cnt-ibs">${icones}${opcoesMenuProj(p).length ? botaoMais('p:' + p.nome) : ''}</span></div>
        ${camadaCarregando('p:' + p.nome)}
    </div>`;
};

// resumo do topo da aba Projetos
function resumoProj() {
    const el = $('#prj-resumo'); if (!el || !DADOS.proj) return;
    const l = DADOS.proj, on = l.filter(p => p.status === 'running'), docker = l.filter(p => p.tipo === 'docker').length;
    const mb = !on.length ? 0 : CONSUMO ? on.reduce((s, p) => s + ((CONSUMO.p || {})[p.nome] || 0), 0) : null;
    const pct = mb && CONSUMO ? mb / CONSUMO.total * 100 : 0;
    const cartao = (rot, val, sub, cls = '', st = null, dica = '') => `<div class="proc-stat tar-stat ${cls}"${st !== null ? ` onclick="filtrarLista('proj', null, '${st}')" title="${dica}"` : ''}><span class="proc-stat-rot">${rot}</span><b>${val}</b><small>${sub}</small></div>`;
    const html = cartao('Rodando', `${on.length}<span class="mu"> / ${l.length}</span>`, `${l.length} projeto${l.length === 1 ? '' : 's'}`, on.length && on.length === l.length ? 'tar-stat-ok' : '', 'on', 'Mostrar só os ligados')
        + cartao('Parados', l.length - on.length, l.length - on.length ? 'clique para ver' : 'todos ligados', '', 'off', 'Mostrar só os parados')
        + cartao('Memória', mb == null ? '—' : tamMB(mb), mb == null ? 'medindo…' : `${pct.toLocaleString('pt-BR', { maximumFractionDigits: pct < 10 ? 1 : 0 })}% do servidor`)
        + cartao('Tipos', `${l.length - docker}<span class="mu"> + ${docker}</span>`, 'do sistema + em Docker');
    if (el.htmlAtual !== html) el.innerHTML = el.htmlAtual = html;
}

// resumo do topo: conta containers (um app do compose conta todos os dele)
function resumoCont() {
    const el = $('#cnt-resumo'); if (!el || !DADOS.cont) return;
    const l = DADOS.cont.flatMap(x => x.membros || [x]), on = l.filter(c => c.estado === 'running');
    const erro = l.filter(alertaCont).length, upd = l.filter(c => c.atualizacao).length, parados = l.length - on.length;
    const mb = !on.length ? 0 : CONSUMO ? on.reduce((s, c) => s + ((CONSUMO.c || {})[c.nome] || 0), 0) : null;
    const pct = mb && CONSUMO ? mb / CONSUMO.total * 100 : 0;
    const cartao = (rot, val, sub, cls = '', st = null, dica = '') => `<div class="proc-stat tar-stat ${cls}"${st !== null ? ` onclick="filtrarLista('cont', null, '${st}')" title="${dica}"` : ''}><span class="proc-stat-rot">${rot}</span><b>${val}</b><small>${sub}</small></div>`;
    const html = cartao('Rodando', `${on.length}<span class="mu"> / ${l.length}</span>`, `${DADOS.cont.length} app${DADOS.cont.length === 1 ? '' : 's'} · ${l.length} container${l.length === 1 ? '' : 's'}`, on.length && on.length === l.length ? 'tar-stat-ok' : '', 'on', 'Mostrar só os ligados')
        + cartao('Parados', parados, erro ? `${erro} com erro` : parados ? 'nenhum com erro' : 'todos ligados', erro ? 'cheio' : '', 'off', 'Mostrar só os parados')
        + cartao('Memória', mb == null ? '—' : tamMB(mb), mb == null ? 'medindo…' : `${pct.toLocaleString('pt-BR', { maximumFractionDigits: pct < 10 ? 1 : 0 })}% do servidor`)
        + cartao('Atualizações', upd, upd ? `imagem${upd > 1 ? 's' : ''} com versão nova` : 'tudo em dia', upd ? 'tar-stat-rodando' : 'tar-stat-ok', upd ? 'upd' : null, 'Mostrar só os que têm atualização');
    if (el.htmlAtual !== html) el.innerHTML = el.htmlAtual = html;
}

const textoContainer = c => [c.nome, c.titulo, c.tituloGrupo, c.imagem, c.status, c.grupo, ...(c.portas || [])].join(' ');
const SECAO_CONTAINERS = completo => ({
    vazio: 'Nenhum container no Docker ainda. Instale apps pela Loja.',
    on: x => x.membros ? x.rodando > 0 : x.estado === 'running',
    texto: x => x.membros ? x.membros.map(textoContainer).join(' ') : textoContainer(x),
    card: x => x.membros ? cardGrupoCont(x) : cardCont(x)
});

const SECOES = {
    sis: { vazio: 'Nenhum app do sistema cadastrado.', on: p => p.status === 'running', texto: p => [p.nome, p.titulo, p.pasta, p.porta, p.arquivo, p.comando].join(' '), card: cardProj, aba: 'projetos', limite: 12 },
    dk: { ...SECAO_CONTAINERS(false), aba: 'apps', limite: 12 },
    proj: {
        vazio: 'Nenhum projeto adicionado ainda.', on: p => p.status === 'running', texto: p => [p.nome, p.titulo, p.pasta, p.porta, p.arquivo, p.comando].join(' '), card: cardProj,
        vazioHtml: () => `<div class="cnt-vazio">${svgTar(ICONES_INI.sis)}<b>Nenhum projeto ainda</b><span class="mu">Adicione um app que está numa pasta do servidor (ex.: um server.js): o NervOS liga, para e mostra os logs dele.</span>${pode('projetos.gerenciar') ? '<button class="btn p" onclick="abrirSelectorApps()">＋ Adicionar projeto</button>' : ''}</div>`
    },
    cont: {
        ...SECAO_CONTAINERS(true),
        upd: x => (x.membros || [x]).some(m => m.atualizacao),
        vazioHtml: () => `<div class="cnt-vazio">${svgTar(ICONES_INI.dk)}<b>Nenhum container no Docker ainda</b><span class="mu">Instale apps prontos (Jellyfin, Nextcloud, Minecraft...) pela Loja.</span>${podeAba(ABAS.find(a => a.k === 'loja')) ? `<button class="btn p" onclick="ir('loja')">Abrir a Loja</button>` : ''}</div>`
    },
    // Inicio > Em execucao agora: apps do sistema e do Docker ligados, com os mesmos cards das outras listas
    exec: {
        vazio: 'Nada rodando agora.', on: () => true,
        texto: x => 'estado' in x || x.membros ? SECAO_CONTAINERS(false).texto(x) : SECOES.sis.texto(x),
        card: x => 'estado' in x || x.membros ? SECAO_CONTAINERS(false).card(x) : cardProj(x)
    }
};
const FILTROS = {}, DADOS = {};

// campo de busca + Todos/Online/Offline (com contagem); sem estado: so a busca (lista que so tem apps ligados)
const barraFiltro = (k, comEstado = true) => {
    const f = FILTROS[k] = FILTROS[k] || { q: '', st: '' };
    return `<div class="filtro-bar">
        <input id="f-${k}" placeholder="Filtrar por nome, imagem, pasta ou porta..." value="${esc(f.q)}" autocomplete="off" oninput="filtrarLista('${k}', this.value)">
        ${comEstado ? `<select id="fs-${k}" onchange="filtrarLista('${k}', null, this.value)"></select>` : ''}
    </div>`;
};
const areaLista = k => `<div class="grid apps-grid" id="l-${k}"></div><div class="mais" id="m-${k}"></div>`;

function filtrarLista(k, q, st) {
    const f = FILTROS[k] = FILTROS[k] || { q: '', st: '' };
    if (q !== null && q !== undefined) f.q = q;
    if (st !== undefined) f.st = st;
    desenharLista(k);
}

function desenharLista(k) {
    const sec = SECOES[k], el = $('#l-' + k); if (!el) return;
    const f = FILTROS[k] = FILTROS[k] || { q: '', st: '' }, l = DADOS[k] || [];
    const on = l.filter(sec.on).length;
    const sel = $('#fs-' + k);
    if (sel) sel.innerHTML = [['', `Todos (${l.length})`], ['on', `Online (${on})`], ['off', `Offline (${l.length - on})`]]
        .map(([v, t]) => `<option value="${v}" ${f.st === v ? 'selected' : ''}>${t}</option>`).join('');
    const pilulas = $('#fa-' + k);   // aba Containers: filtros em pilulas, com contagem
    if (pilulas) {
        const n = { '': l.length, on, off: l.length - on, upd: sec.upd ? l.filter(sec.upd).length : 0 };
        pilulas.querySelectorAll('[data-st]').forEach(b => { b.classList.toggle('on', b.dataset.st === f.st); b.setAttribute('aria-selected', b.dataset.st === f.st); b.lastElementChild.textContent = n[b.dataset.st]; });
    }
    const termo = f.q.trim().toLowerCase();
    const passa = x => !f.st || (f.st === 'upd' ? !!(sec.upd && sec.upd(x)) : (f.st === 'on') === sec.on(x));
    const filt = l.filter(x => passa(x) && (!termo || sec.texto(x).toLowerCase().includes(termo)));
    const mostrar = sec.limite ? filt.slice(0, sec.limite) : filt;
    const html = mostrar.map(sec.card).join('')
        || (!l.length && sec.vazioHtml ? sec.vazioHtml() : `<div class="card app-mini"><div class=mu>${l.length ? 'Nenhum app corresponde ao filtro.' : sec.vazio}</div></div>`);
    if (el.htmlAtual !== html) el.innerHTML = el.htmlAtual = html;   // nada mudou: nao redesenha (os icones nao piscam)
    const m = $('#m-' + k);
    if (m) m.innerHTML = filt.length > mostrar.length
        ? `<span class=mu>Mostrando ${mostrar.length} de ${filt.length}.</span> <a class="link" onclick="irComFiltro('${k}')">Ver todos na aba ${sec.aba === 'apps' ? 'Containers' : 'Projetos'} →</a>`
        : (termo || f.st) && l.length ? `<span class=mu>${filt.length} de ${l.length}</span>` : '';
}

// "ver todos": abre a aba levando o mesmo filtro
function irComFiltro(k) {
    const destino = k === 'sis' ? 'proj' : 'cont';
    FILTROS[destino] = { ...FILTROS[k] };
    ir(SECOES[k].aba);
}

// ---- Inicio: atalhos, medidores ao vivo, maquina e discos ----
const ATALHOS_INI = [['atalhos', 'Meus apps'], ['loja', 'Loja'], ['arquivos', 'Arquivos'], ['processos', 'Processos'], ['graficos', 'Gráficos']];
const ICONES_INI = {
    atalhos: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    loja: '<path d="M5 8h14l-1.2 11.5a1.5 1.5 0 0 1-1.5 1.5H7.7a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
    arquivos: '<path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
    processos: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
    graficos: '<path d="M4 20V4M4 20h16"/><path d="m7.5 15 4-4.5 3 3 5-6"/>',
    exec: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
    sis: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    dk: '<path d="M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7z"/><path d="M12 12 3.5 7M12 12l8.5-5M12 12v9.5"/>',
};
// cor pelo uso: verde, laranja a partir de 70%, vermelho a partir de 90%
const nivelUso = p => p >= 90 ? 'alto' : p >= 70 ? 'medio' : '';
const anelIni = p => `<svg class="ini-anel" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.9" pathLength="100"/><circle class="v" cx="18" cy="18" r="15.9" pathLength="100" stroke-dasharray="${Math.max(0, Math.min(100, p || 0)).toFixed(1)} 100"/></svg>`;
// rot, centro, linha1 e linha2 ja chegam escapados
const medidorIni = (rot, p, centro, linha1, linha2, nivel) => `<div class="card ini-med ${nivel}">
    <div class="ini-med-anel">${anelIni(p)}<b>${centro}</b></div>
    <div class="ini-med-txt"><span class="proc-stat-rot" title="${rot}">${rot}</span><b>${linha1}</b><small class="mu">${linha2}</small></div>
</div>`;

// discos: clicar abre o disco na aba Arquivos (so os que o perfil pode abrir)
const dentroArq = (f, base) => { const a = normArq(f), b = normArq(base); return a === b || a.startsWith(b + (/\\|^[a-z]:$/.test(b) ? '\\' : '/')); };
const podeDisco = raiz => !!raiz && pode('arquivos.ver') && (ME.pastas || []).some(p => dentroArq(raiz, p));
let AR_ABRIR = '';   // pasta que a aba Arquivos abre ao entrar
function abrirDisco(raiz) { AR_ABRIR = raiz; ir('arquivos'); }
const cartaoDisco = d => {
    const p = (d.usado / d.total * 100) || 0, abre = podeDisco(d.raiz);
    return `<div class="ini-disco ${nivelUso(p)}${abre ? ' disco-link' : ''}"${abre ? ` role="button" tabindex="0" data-raiz="${esc(d.raiz)}" title="Abrir ${esc(d.ponto)} na aba Arquivos" onclick="abrirDisco(${q(d.raiz)})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirDisco(${q(d.raiz)})}"` : ''}>
        <span class="ini-disco-ico">${svgTar(ICONES_SIS.disco)}</span>
        <div class="ini-disco-txt">
            <div class="ini-disco-topo"><b title="${esc(d.ponto)}">${esc(d.ponto)}</b><span class="mu">${esc(d.rotulo || '')}</span><span class="pct">${p.toFixed(0)}%</span></div>
            <div class="ini-barra"><i style="width:${Math.min(100, p).toFixed(1)}%"></i></div>
            <small class="mu">${gb(d.total - d.usado)} livres de ${gb(d.total)}</small>
        </div>
    </div>`;
};

// temperatura: laranja a partir de 70 °C, vermelho a partir de 85 °C
const corTemp = t => t >= 85 ? 'quente' : t >= 70 ? 'morno' : '';
const chipTemp = (nome, t) => `<span class="temp ${corTemp(t)}" title="${esc(nome)}"><span class="linha1">${esc(nome)}</span><b>${Math.round(t)} °C</b></span>`;
const SMART = { ok: ['OK', ''], falha: ['FALHA PREVISTA', 'offline'], desconhecido: ['sem dados', 'neutro'] };
const cartaoFisico = d => {
    const [txt, cls] = SMART[d.smart] || SMART.desconhecido;
    const det = [esc([d.tipo, d.interface].filter(Boolean).join(' · ')), d.tamanho ? gb(d.tamanho) : '',
        d.temp ? `<span class="${corTemp(d.temp) ? 'erro-txt' : ''}">${Math.round(d.temp)} °C</span>` : '', d.horas != null ? `${Number(d.horas).toLocaleString('pt-BR')} h ligado` : ''].filter(Boolean).join(' · ');
    return `<div class="ini-disco${d.smart === 'falha' ? ' alto' : ''}">
        <span class="ini-disco-ico">${svgTar(ICONES_SIS.disco)}</span>
        <div class="ini-disco-txt">
            <div class="ini-disco-topo"><b title="${esc(d.nome)}">${esc(d.nome)}</b><span class="status-pill ${cls}" title="Estado S.M.A.R.T. informado pelo disco">${txt}</span></div>
            <small class="mu">${det}</small>
            ${d.smart === 'falha' ? '<div class="erro-txt" style="font-size:13px;">O disco avisa que pode falhar: faça backup e troque.</div>' : ''}
        </div>
    </div>`;
};
// processador, memoria, placa de video e sistema operacional
const cartaoMaquina = (m, ramTotal) => {
    const item = (ico, rotulo, nome, det) => `<div class="ini-maq"><span class="sis-ico" style="--h:${COR_SIS[ico]}">${svgTar(ICONES_SIS[ico])}</span><div><span class="proc-stat-rot">${rotulo}</span><b>${nome ? esc(nome) : '<span class="mu">identificando…</span>'}</b>${det ? `<small class="mu">${esc(det)}</small>` : ''}</div></div>`;
    const c = m.cpu || {}, r = m.ram, so = m.so, gpus = m.gpus;
    const total = r ? r.total : ramTotal, inteiro = total / 1073741824;
    const nomesGpu = gpus && [...new Set(gpus.map(g => g.nome))];
    return `<div class="ini-maqs">
        ${item('cpu', 'Processador', c.nome, [c.nucleos ? `${c.nucleos} núcleos` : '', c.threads ? `${c.threads} threads` : ''].filter(Boolean).join(' · '))}
        ${item('ram', 'Memória', `${inteiro.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB${r && r.tipo ? ' ' + r.tipo : ''}`, r ? [r.mhz ? `${r.mhz} MHz` : '', r.pentes ? `${r.pentes} pente${r.pentes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') : '')}
        ${item('gpu', 'Placa de vídeo', gpus ? nomesGpu.join(' + ') || 'não encontrada' : '', gpus ? gpus.filter(g => g.vram).map(g => `${Math.round(g.vram / 1024)} GB`).join(' + ') : '')}
        ${item('so', 'Sistema operacional', so && `${so.nome}${so.kernel ? ' ' + so.versao : ''}`, so ? [so.kernel ? `kernel ${so.kernel}` : so.versao ? `versão ${so.versao}` : '', /64/.test(so.arq) ? '64 bits' : so.arq].filter(Boolean).join(' · ') : '')}
    </div>`;
};
// medidores, maquina e discos do Inicio (chega pelo tempo real a cada 3 s ou pela rota /api/stats)
function desenharStatus(s) {
    const el = $('#ini-status'); if (!el) return;
    if (el.querySelector('.disco-link:active')) return;   // clique em andamento: redesenhar agora faria ele se perder
    const foco = el.contains(document.activeElement) ? document.activeElement.dataset.raiz : null;
    const ram = (s.ram.usado / s.ram.total * 100) || 0;
    const ds = [...s.discos].sort((a, b) => String(a.ponto).localeCompare(String(b.ponto)));
    const temps = [
        s.cpu.temp ? ['CPU', s.cpu.temp] : null,
        ...(s.gpus || []).filter(g => g.temp).map(g => [g.nome || 'GPU', g.temp]),
        ...(s.fisicos || []).filter(d => d.temp).map(d => [d.nome, d.temp])
    ].filter(Boolean);
    const fisicos = s.fisicos || [];
    // disco do medidor: o maior (no empate, o primeiro da lista)
    const princ = ds.reduce((a, d) => !a || d.total > a.total ? d : a, null), pd = princ ? (princ.usado / princ.total * 100) || 0 : 0;
    const quente = temps.reduce((a, t) => !a || t[1] > a[1] ? t : a, null);
    const c = (s.maquina && s.maquina.cpu) || {};
    const up = $('#ini-up'); if (up && s.uptime) up.textContent = 'Servidor ligado há ' + duracao(s.uptime);
    el.innerHTML = `
        <div class="ini-medidores">
            ${medidorIni('Processador', s.cpu.uso, s.cpu.uso.toFixed(0) + '%', s.cpu.temp ? Math.round(s.cpu.temp) + ' °C' : 'em uso agora', [c.nucleos ? c.nucleos + ' núcleos' : '', c.threads ? c.threads + ' threads' : ''].filter(Boolean).join(' · ') || 'temperatura indisponível', nivelUso(s.cpu.uso))}
            ${medidorIni('Memória', ram, ram.toFixed(0) + '%', `${gb(s.ram.usado)} de ${gb(s.ram.total)}`, `${gb(s.ram.total - s.ram.usado)} livres`, nivelUso(ram))}
            ${princ ? medidorIni('Disco ' + esc(princ.ponto), pd, pd.toFixed(0) + '%', `${gb(princ.total - princ.usado)} livres`, `de ${gb(princ.total)}`, nivelUso(pd)) : ''}
            ${quente ? medidorIni('Temperatura', quente[1], Math.round(quente[1]) + '°', `${Math.round(quente[1])} °C`, `mais quente: ${esc(quente[0])}`, corTemp(quente[1]) === 'quente' ? 'alto' : corTemp(quente[1]) ? 'medio' : '')
                : medidorIni('Temperatura', 0, '—', 'indisponível', 'nenhum sensor informado', 'neutro')}
        </div>
        <div class="ini-duas">
            <div class="card ini-bloco">
                <div class="ini-bloco-tit"><h3>Máquina</h3></div>
                ${s.maquina ? cartaoMaquina(s.maquina, s.ram.total) : ''}
                <div class="sec">Temperaturas <span class="mu">${temps.length || ''}</span></div>
                ${temps.length ? `<div class="temps">${temps.map(([n, t]) => chipTemp(n, t)).join('')}</div>`
                    : '<div class="mu">O servidor não informou nenhuma temperatura. Instalar o <code>lm-sensors</code> (CPU) e o <code>smartmontools</code> (discos) costuma resolver.</div>'}
            </div>
            <div class="card ini-bloco">
                <div class="ini-bloco-tit"><h3>Armazenamento</h3>${ds.length ? `<span class="mu">${ds.length} partiç${ds.length === 1 ? 'ão' : 'ões'}</span>` : ''}</div>
                ${ds.length ? `<div class="ini-discos">${ds.map(cartaoDisco).join('')}</div>` : '<div class="mu">Nenhum disco informado.</div>'}
                ${fisicos.length ? `<div class="sec">Saúde dos discos <span class="mu">S.M.A.R.T., atualizado a cada 5 min</span></div><div class="ini-discos">${fisicos.map(cartaoFisico).join('')}</div>` : ''}
            </div>
        </div>`;
    if (foco) { const d = [...el.querySelectorAll('.disco-link')].find(x => x.dataset.raiz === foco); if (d) d.focus({ preventScroll: true }); }
}

// ---- Docker ausente ou fechado: aviso com a acao certa ----
let DOCKER = null;   // ultimo status conhecido { instalado, rodando, abrindo, podeAbrir, versao, download }
async function statusDocker(atualizar) {
    try { DOCKER = await api('/api/docker/status' + (atualizar ? '?atualizar=1' : '')); } catch (e) { if (e === 0) throw e; }
    return DOCKER;
}
const ehErroDocker = e => e && /^((O )?Docker (não )?está|Sem permissão para acessar o Docker)/.test(e.message || '');

const avisoDocker = d => {
    if (!d || d.rodando) return '';
    const verificar = '<button class="btn" onclick="verificarDocker(this)">Verificar de novo</button>';
    if (!d.instalado) return `
        <div class="aviso-docker">
            <div class="ad-icone">🐳</div>
            <div class="ad-texto">
                <b>Docker não está instalado</b>
                <div class="mu">Containers e a Loja precisam do Docker. Os apps do sistema (aba Projetos), arquivos e processos funcionam normalmente sem ele.</div>
                <div class="acoes"><a class="btn p" href="${esc(d.download)}" target="_blank" rel="noopener">Baixar Docker</a>${verificar}</div>
            </div>
        </div>`;
    if (d.abrindo) return `
        <div class="aviso-docker abrindo">
            <div class="ad-icone"><span class="giro"></span></div>
            <div class="ad-texto">
                <b>Abrindo o Docker…</b>
                <div class="mu">Pode levar até 1 minuto. Esta tela atualiza sozinha quando ele estiver pronto.</div>
            </div>
            <i class="faixa-carga"></i>
        </div>`;
    if (d.semPermissao) return `
        <div class="aviso-docker">
            <div class="ad-icone">🐳</div>
            <div class="ad-texto">
                <b>Sem permissão para acessar o Docker</b>
                <div class="mu">A conta que abriu o NervOS não está no grupo docker. No servidor, rode <code>sudo usermod -aG docker USUARIO</code> e abra o NervOS de novo.</div>
                <div class="acoes">${verificar}</div>
            </div>
        </div>`;
    return `
        <div class="aviso-docker">
            <div class="ad-icone">🐳</div>
            <div class="ad-texto">
                <b>O Docker está parado</b>
                <div class="mu">Inicie o Docker para ver e controlar os containers e instalar apps da Loja.</div>
                <div class="acoes">${d.podeAbrir && pode('containers.controlar') ? '<button class="btn p" onclick="abrirDocker(this)">Abrir Docker</button>' : '<span class="mu">No servidor: <code>sudo systemctl start docker</code></span>'}${verificar}</div>
            </div>
        </div>`;
};

async function abrirDocker(b) {
    if (b) { b.disabled = true; b.textContent = 'Abrindo…'; }
    try { DOCKER = await api('/api/docker/abrir', { method: 'POST' }); }
    catch (e) { if (e) alert(e.message); }
    esperarDocker();
}

// enquanto abre, confere a cada 3 s; quando responder, redesenha a tela atual
let DOCKER_ESPERA = null;
function esperarDocker() {
    clearTimeout(DOCKER_ESPERA);
    mostrarAvisosDocker();
    if (!DOCKER || DOCKER.rodando || !DOCKER.abrindo) { if (DOCKER && DOCKER.rodando) render(); return; }
    DOCKER_ESPERA = setTimeout(async () => { await statusDocker(true); esperarDocker(); }, 3000);
}

async function verificarDocker(b) {
    if (b) { b.disabled = true; b.textContent = 'Verificando…'; }
    await statusDocker(true);
    if (DOCKER && DOCKER.rodando) render(); else mostrarAvisosDocker();
}

// atualiza os avisos que estao na tela (Inicio, Containers, Loja) sem redesenhar o resto
function mostrarAvisosDocker() {
    document.querySelectorAll('[data-aviso-docker]').forEach(el => { el.innerHTML = avisoDocker(DOCKER); });
    ['dk', 'cont'].forEach(k => {
        const l = $('#l-' + k); if (!l) return;
        const fora = DOCKER && !DOCKER.rodando;
        const barra = $('#f-' + k) && $('#f-' + k).closest('.filtro-bar, .tar-bar');
        if (barra) barra.style.display = fora ? 'none' : '';
        if (k === 'cont' && $('#cnt-resumo')) $('#cnt-resumo').style.display = fora ? 'none' : '';
        if (fora) { l.innerHTML = `<div data-aviso-docker style="grid-column:1/-1;">${avisoDocker(DOCKER)}</div>`; l.htmlAtual = null; const m = $('#m-' + k); if (m) m.innerHTML = ''; }
    });
}

let renderizando = false, ULTIMO_RENDER = 0;
async function render() {
    renderizando = true;
    ULTIMO_RENDER = Date.now();
    try {
        await V[aba]();
    } catch (e) {
        if (e) $('#m').innerHTML = `<div class=card><p>${esc(e.message)}</p></div>`;
    } finally {
        renderizando = false;
    }
    atualizarMem();
}

const V = {
    async inicio() {
        const [s, apps, dockerApps] = await Promise.all([
            pode('monitor.ver') ? api('/api/stats') : null,
            pode('projetos.ver') ? api('/api/projetos') : null,
            pode('containers.ver') ? api('/api/containers').catch(e => { if (e === 0) throw e; return { erroDocker: e }; }) : null
        ]);
        // a estrutura (com os filtros) e montada uma vez; a cada 4 s so o conteudo e atualizado
        if (!$('#ini')) {
            const h = new Date().getHours(), oi = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
            // atalhos so para as abas que o perfil abre
            const atalhos = ATALHOS_INI.filter(([k]) => podeAba(ABAS.find(a => a.k === k)))
                .map(([k, n]) => `<button class="ini-atalho" onclick="ir('${k}')">${svgTar(ICONES_INI[k])}<span>${n}</span></button>`).join('');
            const titulo = (ico, nome) => `<h3><span class="sis-ico" style="--h:${ico === 'dk' ? 205 : ico === 'sis' ? 30 : 140}">${svgTar(ICONES_INI[ico])}</span>${nome}</h3>`;
            const partes = [`
                <div class="card ini-hero">
                    <div class="ini-hero-txt">
                        <span class="proc-vivo">${s ? '<span class="pulso"></span>ao vivo' : ''}</span>
                        <h2>${oi}, ${esc(ME.usuario)}</h2>
                        <span class="mu"><span id="ini-up"></span><span id="ini-rodando"></span></span>
                    </div>
                    ${atalhos ? `<div class="ini-atalhos">${atalhos}</div>` : ''}
                </div>`];
            if (s) partes.push('<div id="ini-status" class="ini-status"></div>');
            if (apps || dockerApps) partes.push(`<div class="card ini-lista"><div class="secao-topo">${titulo('exec', 'Em execução agora')}${barraFiltro('exec', false)}<span class="mu" id="exec-n"></span></div>${areaLista('exec')}<div class="mu" id="exec-aviso" style="margin-top:8px;"></div></div>`);
            if (apps) partes.push(`<div class="card ini-lista"><div class="secao-topo">${titulo('sis', 'Apps do sistema')}${barraFiltro('sis')}</div>${areaLista('sis')}</div>`);
            if (dockerApps) partes.push(`<div class="card ini-lista"><div class="secao-topo">${titulo('dk', 'Apps do Docker')}${barraFiltro('dk')}</div>${areaLista('dk')}</div>`);
            if (partes.length === 1) partes.push(`<div class=card><h3>Bem-vindo, ${esc(ME.usuario)}</h3><div class=mu>Seu perfil ainda não tem permissões. Peça a um administrador para liberar o que você precisa.</div></div>`);
            $('#m').innerHTML = `<div id="ini" class="ini">${partes.join('')}</div>`;
        }
        if (s) desenharStatus(s);
        if (apps) { DADOS.sis = apps.filter(p => p.tipo === 'local'); desenharLista('sis'); }
        if (dockerApps && dockerApps.erroDocker) { await statusDocker(); mostrarAvisosDocker(); }
        else if (dockerApps) { DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker(); DADOS.dk = agruparContainers(dockerApps); desenharLista('dk'); }
        // em execucao: os ligados das duas listas acima (com o Docker fechado, so os apps do sistema)
        if ($('#l-exec')) {
            const dockerFora = !!(dockerApps && dockerApps.erroDocker);
            const sis = apps ? DADOS.sis.filter(SECOES.sis.on) : [], dk = dockerApps && !dockerFora ? DADOS.dk.filter(SECOES.dk.on) : [];
            DADOS.exec = [...sis, ...dk].sort((a, b) => tituloApp(a).localeCompare(tituloApp(b)));
            desenharLista('exec');
            $('#exec-n').textContent = DADOS.exec.length ? `${DADOS.exec.length} rodando · ${sis.length} do sistema · ${dk.length} do Docker` : '';
            $('#exec-aviso').textContent = dockerFora ? 'O Docker não está respondendo: os containers não aparecem aqui.' : '';
            const r = $('#ini-rodando'); if (r) r.textContent = `${DADOS.exec.length} app${DADOS.exec.length === 1 ? '' : 's'} rodando`;
        }
    },
    async apps() {
        let l = null, falha = null;
        try { l = await api('/api/containers'); } catch (e) { if (!ehErroDocker(e)) throw e; falha = e; }
        // a estrutura (topo, resumo e filtros) e montada uma vez; a cada 4 s so o resumo e os cards mudam
        if (!$('#cont')) {
            const f = FILTROS.cont = FILTROS.cont || { q: '', st: '' };
            const filtros = [['', 'Todos'], ['on', 'Online'], ['off', 'Offline'], ['upd', 'Com atualização']];
            $('#m').innerHTML = `
            <div class="card tar cnt" id="cont">
                <div class="tar-topo">
                    <span class="sis-ico" style="--h:205">${svgTar(ICONES_INI.dk)}</span>
                    <div class="tar-tit"><h3>Containers</h3><span class="mu">Apps do Docker deste servidor: ligue, pare, abra, veja os logs e atualize.</span></div>
                    <div class="cnt-topo-acoes">
                        <button class="btn" onclick="verificarAtualizacoes(this)" title="Procura versões novas das imagens (também é feito sozinho a cada 6 h)">Verificar atualizações</button>
                        ${ME.todosApps ? '<button class="btn" onclick="modalRecursos()" title="Espaço usado pelo Docker: imagens, volumes e redes">Imagens e volumes</button>' : ''}
                        ${podeAba(ABAS.find(a => a.k === 'loja')) ? `<button class="btn p" onclick="ir('loja')">＋ Instalar app</button>` : ''}
                    </div>
                </div>
                <div class="tar-resumo cnt-resumo" id="cnt-resumo"></div>
                <div class="tar-bar">
                    <div class="tar-filtros" id="fa-cont" role="tablist">${filtros.map(([v, n]) => `<button class="tar-filtro${f.st === v ? ' on' : ''}" data-st="${v}" role="tab" onclick="filtrarLista('cont', null, '${v}')">${n} <span></span></button>`).join('')}</div>
                    <label class="proc-busca tar-busca"><span aria-hidden="true">⌕</span><input id="f-cont" type="search" placeholder="Buscar por nome, imagem ou porta" value="${esc(f.q)}" oninput="filtrarLista('cont', this.value)" autocomplete="off"></label>
                </div>
                <div class="grid apps-grid cnt-grade" id="l-cont"></div>
                <div class="mais cnt-rodape" id="m-cont"></div>
            </div>`;
        }
        if (falha) { await statusDocker(); mostrarAvisosDocker(); return; }
        DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker();
        DADOS.cont = agruparContainers(l); desenharLista('cont'); resumoCont();
    },
    async loja() {
        // topo com a busca, bibliotecas e categorias em pilulas; instalacoes, avisos e os apps no mesmo bloco
        $('#m').innerHTML = `
            <div class="card tar loja" id="loja">
                <div class="tar-topo">
                    <span class="sis-ico" style="--h:30">${svgTar(ICONES_INI.loja)}</span>
                    <div class="tar-tit"><h3>Loja de apps</h3><span class="mu">Apps prontos para o Docker: escolha, ajuste as portas e as pastas e instale.</span></div>
                    ${pode('loja.gerenciar') ? '<button class="btn" onclick="modalBibliotecas()" title="Adicionar, atualizar ou remover bibliotecas de apps">Bibliotecas</button>' : ''}
                </div>
                <div class="loja-busca-area">
                    <label class="proc-busca loja-busca"><span aria-hidden="true">⌕</span><input id="lj-q" type="search" placeholder="Buscar app por nome, imagem ou descrição" autocomplete="off" value="${esc(LOJA.q)}"></label>
                    <span class="mu loja-n" id="lj-n"></span>
                </div>
                <div class="loja-filtros">
                    <div class="tar-filtros" id="lj-bibs" role="tablist" aria-label="Bibliotecas"></div>
                    <div class="loja-cats" id="lj-cats" role="tablist" aria-label="Categorias" onwheel="rolarCats(event, this)"></div>
                </div>
                <div class="loja-jobs" id="lj-jobs"></div>
                <div class="loja-aviso" data-aviso-docker id="lj-docker"></div>
                <div id="lj-antes"></div>
                <div class="lj-janela"><div class="grid loja-grade" id="lj-lista"><div class=mu>Carregando...</div></div></div>
                <div class="paginacao" id="lj-pag" role="navigation" aria-label="Páginas da loja"></div>
            </div>`;
        $('#lj-q').oninput = () => { clearTimeout(LOJA_BUSCA); LOJA_BUSCA = setTimeout(() => { LOJA.q = $('#lj-q').value; LOJA.pag = 1; carregarLoja(); }, 250); };
        LOJA.pag = 1; JOBS_VISTOS = null;
        timer = setInterval(atualizarJobs, 2000);   // o ir() limpa este timer ao trocar de aba
        await Promise.all([carregarLoja(), carregarAntes(), atualizarJobs(), statusDocker().then(mostrarAvisosDocker)]);
        if (DOCKER && DOCKER.abrindo) esperarDocker();
    },
    async projetos() {
        const l = await api('/api/projetos');
        // a estrutura e montada uma vez; a cada 4 s so o resumo e os cards mudam
        if (!$('#proj')) {
            const f = FILTROS.proj = FILTROS.proj || { q: '', st: '' };
            const filtros = [['', 'Todos'], ['on', 'Online'], ['off', 'Offline']];
            $('#m').innerHTML = `
            <div class="card tar cnt" id="proj">
                <div class="tar-topo">
                    <span class="sis-ico" style="--h:30">${svgTar(ICONES_INI.sis)}</span>
                    <div class="tar-tit"><h3>Projetos</h3><span class="mu">Apps que rodam direto neste servidor: o NervOS liga, para, mostra os logs e religa se caírem.</span></div>
                    ${pode('projetos.gerenciar') ? '<div class="cnt-topo-acoes"><button class="btn p" onclick="abrirSelectorApps()">＋ Adicionar projeto</button></div>' : ''}
                </div>
                <div class="tar-resumo cnt-resumo" id="prj-resumo"></div>
                <div class="tar-bar">
                    <div class="tar-filtros" id="fa-proj" role="tablist">${filtros.map(([v, n]) => `<button class="tar-filtro${f.st === v ? ' on' : ''}" data-st="${v}" role="tab" onclick="filtrarLista('proj', null, '${v}')">${n} <span></span></button>`).join('')}</div>
                    <label class="proc-busca tar-busca"><span aria-hidden="true">⌕</span><input id="f-proj" type="search" placeholder="Buscar por nome, pasta, arquivo ou porta" value="${esc(f.q)}" oninput="filtrarLista('proj', this.value)" autocomplete="off"></label>
                </div>
                <div class="grid apps-grid cnt-grade" id="l-proj"></div>
                <div class="mais cnt-rodape" id="m-proj"></div>
            </div>`;
        }
        DADOS.proj = l; desenharLista('proj'); resumoProj();
    },
    async processos() {
        PROC_VISTA.aberto = null; PROC_VISTA.limite = 200;
        const th = (k, t, cls = '') => `<th class="${cls}"><a data-ord="${k}" onclick="ordenarProc('${k}')" title="Ordenar por ${t.toLowerCase()}">${t}</a></th>`;
        const ordens = [['cpu', 'Mais CPU'], ['mem', 'Mais memória'], ['nome', 'Nome'], ['pid', 'PID'], ['usuario', 'Usuário']];
        // como um gerenciador de tarefas: resumo no topo, busca e opcoes, tabela com rolagem propria e barra de status
        $('#m').innerHTML = `
            <div class="card proc" id="proc">
                <div class="proc-topo">
                    <div class="proc-tit"><h3>Processos</h3><span class="proc-vivo" id="proc-vivo"></span></div>
                    <div class="proc-resumo" id="proc-resumo"></div>
                </div>
                <div class="proc-bar">
                    <label class="proc-busca"><span aria-hidden="true">⌕</span><input id="proc-f" type="search" placeholder="Buscar processo (nome, PID, usuário…)" oninput="PROC_VISTA.limite = 200; listarProc()" autocomplete="off"></label>
                    <label class="proc-ordem"><span class="mu">Ordenar</span><select id="proc-o" onchange="ordenarProc(this.value, true)" aria-label="Ordenar por">${ordens.map(([k, t]) => `<option value="${k}"${PROC_VISTA.ord === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
                    <label class="check proc-agrupar" title="Junta as várias cópias de um programa (ex.: chrome.exe) numa linha só"><input type="checkbox" id="proc-g"${PROC_VISTA.agrupar ? ' checked' : ''} onchange="agruparProc(this.checked)"><span>Agrupar pelo nome</span></label>
                    <span class="proc-acoes">
                        <button class="btn ic" id="proc-pausa" onclick="pausarProc()" title="${PROC_VISTA.pausado ? 'Continuar' : 'Pausar'} a atualização automática">${PROC_VISTA.pausado ? '▶' : '⏸'}</button>
                        <button class="btn ic" onclick="carregarProc()" title="Atualizar agora">⟳</button>
                    </span>
                </div>
                <div class="tabela-wrap proc-wrap">
                    <table class="tabela proc-tabela">
                        <thead><tr>${th('nome', 'Nome', 'proc-c-nome')}${th('pid', 'PID', 'num proc-pid')}${th('cpu', 'CPU', 'num proc-c-cpu')}${th('mem', 'Memória', 'num proc-c-mem')}${th('usuario', 'Usuário', 'proc-usu')}<th class="acao proc-c-acao"></th></tr></thead>
                        <tbody id="proc-t"><tr><td colspan="6" class="mu">Carregando...</td></tr></tbody>
                    </table>
                </div>
                <div class="proc-rodape"><span id="proc-n"></span><span>Clique num processo para ver os detalhes</span></div>
            </div>`;
        timer = setInterval(() => { if (!PROC_VISTA.pausado && !document.hidden) carregarProc(); }, 5000);   // o ir() limpa este timer ao trocar de aba
        await carregarProc();
    },
    async arquivos(p) {
        const entrou = p === undefined;
        if (entrou) { p = AR_ABRIR; AR_ABRIR = ''; }   // entrou pela aba: comeca nos discos, ou no disco clicado no Inicio
        // discos e pastas do painel "Este servidor": busca ao entrar na aba (a raiz ja traz a lista)
        const [j, locais] = await Promise.all([api('/api/arquivos?p=' + encodeURIComponent(p)), p && (entrou || !AR_LOCAIS) ? api('/api/arquivos?p=').catch(() => null) : null]);
        if (locais) AR_LOCAIS = locais.itens;
        if (!j.caminho) AR_LOCAIS = j.itens;
        fecharMenuArq();
        // historico de pastas (voltar/avancar), como num gerenciador de arquivos
        if (entrou) { AR_HIST.voltar = []; AR_HIST.avancar = []; }
        else if (j.caminho !== AR && !AR_HIST.andando) { AR_HIST.voltar.push(AR); AR_HIST.voltar.splice(0, AR_HIST.voltar.length - 50); AR_HIST.avancar = []; }
        AR_HIST.andando = false;
        if (j.caminho !== AR) { AR_SEL.clear(); AR_ULTIMO = null; AR_VISTA.q = ''; }   // outra pasta: comeca sem selecao nem filtro
        AR = j.caminho; AR_RAIZ = j.raiz || ''; AR_ITENS = j.itens;
        const existem = new Set(j.itens.map(i => i.caminho));
        [...AR_SEL].forEach(f => { if (!existem.has(f)) AR_SEL.delete(f); });   // apagados/movidos saem da selecao
        const ed = pode('arquivos.editar'), raiz = !j.caminho, grade = AR_VISTA.modo === 'grade';
        const col = (k, t) => `<a class="${AR_VISTA.ord === k ? 'on' : ''}" onclick="ordenarArq('${k}')" title="Ordenar por ${t.toLowerCase()}">${t}${AR_VISTA.ord === k ? (AR_VISTA.inv ? ' ↓' : ' ↑') : ''}</a>`;
        const ordens = [['nome', 'Nome'], ['tipo', 'Tipo'], ['tam', 'Tamanho'], ['mod', 'Modificado']];
        // janela: navegacao + endereco + busca; barra de comandos (que vira a barra da selecao); painel "Este servidor"
        // ao lado; conteudo com rolagem propria; barra de status. A barra normal nao e redesenhada (o filtro nao perde o foco)
        $('#m').innerHTML = `<div class="card arq explorador modo-${grade ? 'grade' : 'lista'}${raiz ? ' na-raiz' : ''}" id="arq"${raiz ? '' : ' oncontextmenu="menuArq(event, null)"'}>
<div class="arq-topo">
    <span class="arq-nav">
        <button class="btn arq-ic" onclick="arqHistorico(-1)" title="Voltar (Alt+←)" aria-label="Voltar"${AR_HIST.voltar.length ? '' : ' disabled'}>←</button>
        <button class="btn arq-ic" onclick="arqHistorico(1)" title="Avançar (Alt+→)" aria-label="Avançar"${AR_HIST.avancar.length ? '' : ' disabled'}>→</button>
        <button class="btn arq-ic" id="arq-acima" onclick="V.arquivos(${q(j.pai || '')})" title="Pasta acima (Backspace)" aria-label="Pasta acima"${raiz ? ' disabled' : ''}>↑</button>
        <button class="btn arq-ic" onclick="V.arquivos(AR)" title="Atualizar (F5)" aria-label="Atualizar">⟳</button>
    </span>
    <div class="arq-endereco" onclick="if (!event.target.closest('a, input')) editarEndereco()" title="Clique para digitar um caminho (Ctrl+L)">${trilhaEndereco()}</div>
    ${raiz ? '' : `<label class="arq-busca"><span aria-hidden="true">⌕</span><input id="arq-q" type="search" placeholder="Buscar em ${esc(nomeArq(j.caminho))}" autocomplete="off" value="${esc(AR_VISTA.q)}" oninput="AR_VISTA.q=this.value;desenharArquivos()"></label>`}
</div>
<div class="arq-barra arq-normal">
    ${raiz ? '<span class="mu">Escolha um disco ou uma pasta para abrir</span>' : `${ed ? `<button class="btn" onclick="novaPasta()">＋ Nova pasta</button><label class="btn p">⬆ Enviar<input type=file multiple hidden onchange="enviar(this)"></label><span class="arq-div"></span>` : ''}
    <label class="arq-ordem"><span class="mu">Ordenar</span><select onchange="ordenarArq(this.value, true)" aria-label="Ordenar por">${ordens.map(([k, t]) => `<option value="${k}"${AR_VISTA.ord === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <button class="btn arq-ic" onclick="ordenarArq(AR_VISTA.ord)" title="${AR_VISTA.inv ? 'Decrescente' : 'Crescente'} (clique para inverter)">${AR_VISTA.inv ? '↓' : '↑'}</button>
    <span class="arq-modos" role="group" aria-label="Exibição">
        <button class="btn arq-ic${grade ? '' : ' on'}" onclick="modoArq('lista')" title="Detalhes" aria-pressed="${!grade}">☰</button>
        <button class="btn arq-ic${grade ? ' on' : ''}" onclick="modoArq('grade')" title="Ícones grandes" aria-pressed="${grade}">▦</button>
    </span>
    <button class="btn arq-ic arq-menu-btn" onclick="menuArq(event, null)" title="Mais opções">⋯</button>`}
</div>
<div class="arq-barra arq-sel" id="arq-sel"></div>
<div class="arq-corpo">
    <aside class="arq-lado" aria-label="Este servidor">${ladoArq()}</aside>
    <section class="arq-conteudo">
        <div id="arq-area"></div>
        ${raiz ? raizArq(j.itens) : `<div class="arq-cab"><input type="checkbox" class="arq-check" id="arq-todos" title="Selecionar tudo (Ctrl+A)" onclick="selecionarTudoArq(this.checked)">${col('nome', 'Nome')}<span class="arq-tipo">${col('tipo', 'Tipo')}</span><span class="arq-tam">${col('tam', 'Tamanho')}</span><span class="arq-data">${col('mod', 'Modificado')}</span><span></span></div>
        <div id="arq-lista" class="arq-lista"></div>`}
    </section>
</div>
<div class="arq-rodape"><span id="arq-n">${raiz ? `${j.itens.length} ${j.itens.length === 1 ? 'local' : 'locais'}` : ''}</span><span>${livreArq()}</span></div>
</div>`;
        if (raiz) return;
        desenharArquivos();
        const t = $('#arq .trilha'); if (t) t.scrollLeft = t.scrollWidth;   // caminho longo: mostra o fim (a pasta atual)
    },
    async usuarios() {
        const [us, ps, cat] = await Promise.all([api('/api/usuarios'), api('/api/perfis'), catalogoPerm()]);
        PERFIS = ps; USUARIOS = us;
        const ativos = us.filter(u => u.ativo).length, online = us.filter(u => u.sessoes > 0).length, aparelhos = us.reduce((s, u) => s + (u.sessoes || 0), 0), trocar = us.filter(u => u.trocarSenha).length;
        const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
        const cartao = (rot, val, sub, cls = '') => `<div class="proc-stat tar-stat ${cls}"><span class="proc-stat-rot">${rot}</span><b>${val}</b><small>${sub}</small></div>`;
        // resumo, alternar entre usuarios e perfis e cartoes (busca e filtros sem buscar de novo no servidor)
        $('#m').innerHTML = `
            <div class="card usr" id="usr">
                <div class="tar-topo">
                    <div class="tar-tit"><h3>Usuários e perfis</h3><span class="mu">Quem pode entrar no painel e o que cada perfil pode fazer.</span></div>
                    <div class="usr-novos"><button class="btn" onclick="modalPerfil()">＋ Novo perfil</button><button class="btn p" onclick="modalUsuario()">＋ Novo usuário</button></div>
                </div>
                <div class="usr-resumo">
                    ${cartao('Usuários', us.length, us.length - ativos ? `${plural(ativos, 'ativo', 'ativos')} · ${plural(us.length - ativos, 'desativado', 'desativados')}` : 'todos ativos')}
                    ${cartao('Conectados agora', online, aparelhos ? plural(aparelhos, 'aparelho', 'aparelhos') : 'ninguém no painel', online ? 'tar-stat-ok' : '')}
                    ${cartao('Perfis', ps.length, `${plural(ps.filter(p => !p.sistema).length, 'personalizado', 'personalizados')} + administrador`)}
                    ${trocar ? cartao('Trocar senha', trocar, 'no próximo acesso', 'tar-stat-rodando') : ''}
                </div>
                <div class="tar-bar usr-bar">
                    <div class="usr-abas" role="tablist">
                        <button class="usr-aba" data-a="usuarios" role="tab" onclick="abaUsr('usuarios')">Usuários <span>${us.length}</span></button>
                        <button class="usr-aba" data-a="perfis" role="tab" onclick="abaUsr('perfis')">Perfis <span>${ps.length}</span></button>
                    </div>
                    <div class="tar-filtros" id="usr-filtros"></div>
                    <label class="proc-busca tar-busca"><span aria-hidden="true">⌕</span><input id="usr-q" type="search" placeholder="Buscar usuário ou perfil" value="${esc(USR_VISTA.q)}" oninput="USR_VISTA.q = this.value; desenharUsr()" autocomplete="off"></label>
                </div>
                <div id="usr-corpo" class="tar-grade usr-grade"></div>
            </div>`;
        desenharUsr();
    }
};

// ---- nome exibido no card, na edicao de um app ----
const campoNome = x => `<input id="ed-titulo" maxlength="40" value="${esc(x.titulo || '')}" data-era="${esc(x.titulo || '')}" placeholder="${esc(x.nome)}" autocomplete="off" aria-label="Nome no card">
    <div class="mu">Vazio = nome original (<code>${esc(x.nome)}</code>). Muda só o que aparece no card: o app não reinicia.</div>`;
const salvarNome = async rota => {
    const i = $('#ed-titulo'); if (!i || i.value.trim() === i.dataset.era) return;
    i.dataset.era = (await api(rota, { method: 'PUT', body: JSON.stringify({ titulo: i.value }) })).titulo;
};
// app do docker-compose: o card e do grupo, entao o nome dele tem um botao proprio
function renomearGrupo(nome) {
    const g = acharGrupo(nome); if (!g) return;
    modalConfirmar('Renomear ' + tituloApp(g), `<div class="sec" style="margin-top:0;">Nome no card</div>${campoNome(g)}`, 'Salvar', async () => {
        await salvarNome(`/api/containers-grupos/${encodeURIComponent(nome)}/nome`);
        setTimeout(render, 0);
    });
}

// ---- icone na edicao de um app: enviar uma imagem, colar um link ou voltar ao padrao ----
let ICONE_ED = null;   // { mudou, atual, loja, padrao, pedido: {} | { png } | { url } }
const campoIcone = (atual, loja, padrao) => {
    ICONE_ED = { mudou: false, atual: atual || '', loja: loja || '', padrao, pedido: {} };
    return `<div class="ic-campo">
        <span id="ic-ver">${iconeApp(atual || loja, padrao)}</span>
        <div class="ic-opcoes">
            <label class="btn" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}">⬆ Enviar imagem<input type="file" accept="image/*" hidden data-livre onchange="iconeArquivo(this)"></label>
            <input id="ic-url" data-livre value="${/^https?:/i.test(atual || '') ? esc(atual) : ''}" placeholder="ou cole o link de uma imagem (https://...)" autocomplete="off" spellcheck="false" oninput="iconeLink(this.value)">
            <button type="button" class="btn" id="ic-tirar" onclick="iconePadrao()" ${atual ? '' : 'hidden'}>${loja ? 'Usar o da Loja' : 'Tirar ícone'}</button>
        </div>
        <div class="mu" id="ic-aviso"></div>
    </div>`;
};
function mostrarIconeEd(u, aviso = '', tirar = true) {
    const v = $('#ic-ver'); if (!v) return;
    v.innerHTML = iconeApp(u || ICONE_ED.loja, ICONE_ED.padrao);
    $('#ic-aviso').textContent = aviso; $('#ic-tirar').hidden = !tirar;
}
// qualquer formato que o navegador abre vira um PNG de 128x128 (o servidor so aceita esse)
async function iconeArquivo(input) {
    const f = input.files[0]; input.value = ''; if (!f) return;
    const url = URL.createObjectURL(f);
    try {
        const img = new Image(); img.src = url; await img.decode();
        const l = img.naturalWidth || 128, a = img.naturalHeight || 128, k = 128 / Math.max(l, a);
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
        x.drawImage(img, (128 - l * k) / 2, (128 - a * k) / 2, l * k, a * k);
        const png = c.toDataURL('image/png');
        if (!$('#ic-ver')) return;   // fechou a janela enquanto abria a imagem
        Object.assign(ICONE_ED, { mudou: true, pedido: { png } });
        $('#ic-url').value = '';
        mostrarIconeEd(png, 'Imagem nova: salve para aplicar.');
    } catch { if ($('#ic-aviso')) $('#ic-aviso').textContent = 'Não foi possível abrir esse arquivo como imagem.'; }
    finally { URL.revokeObjectURL(url); }
}
let ICONE_LINK = null;
function iconeLink(v) {
    v = v.trim(); clearTimeout(ICONE_LINK);
    if (!v) return iconePadrao();
    Object.assign(ICONE_ED, { mudou: true, pedido: { url: v } });
    ICONE_LINK = setTimeout(() => {
        if (!/^https?:\/\/\S+$/i.test(v)) return mostrarIconeEd('', 'O link precisa começar com http:// ou https://');
        ICONES_RUINS.delete(v); mostrarIconeEd(v, 'Link novo: salve para aplicar.');
    }, 400);
}
function iconePadrao() {
    clearTimeout(ICONE_LINK);
    Object.assign(ICONE_ED, { mudou: !!ICONE_ED.atual, pedido: {} });
    $('#ic-url').value = '';
    mostrarIconeEd('', ICONE_ED.atual ? 'Salve para aplicar.' : '', false);
}
const salvarIcone = async rota => { if (ICONE_ED && ICONE_ED.mudou) { await api(rota, { method: 'PUT', body: JSON.stringify(ICONE_ED.pedido) }); ICONE_ED.mudou = false; } };

// ---- editar container: as mesmas opcoes da instalacao (portas, variaveis, pastas); o servidor recria o container ----
const linhaEnv = (n = '', v = '') => `<div class="ed-env"><input class="ed-env-n" value="${esc(n)}" placeholder="NOME" autocomplete="off" spellcheck="false"><input class="ed-env-v" value="${esc(v)}" placeholder="valor" autocomplete="off" spellcheck="false"><button type="button" class="btn" onclick="this.parentNode.remove()" title="Remover variável">✕</button></div>`;
async function editarContainer(id) {
    let c;
    try { c = await api(`/api/containers/${id}/config`); } catch (e) { if (e) alert(e.message); return; }
    const portas = c.rede === 'host' ? '<p class="mu">Este container usa a rede do host: as portas não são mapeadas.</p>'
        : c.portas.length ? `<div class="form-grid">${c.portas.map((p, i) => p.qtd > 1
            ? `<label class="mu">${p.container}-${p.container + p.qtd - 1}/${p.proto}</label><div class="faixa-porta"><input class="ed-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host ?? ''}" placeholder="não publicada"><span class="mu">faixa de ${p.qtd} portas (informe a primeira)</span></div>`
            : `<label class="mu">${p.container}/${p.proto}</label><input class="ed-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host ?? ''}" placeholder="não publicada">`).join('')}</div>`
        : '<p class="mu">A imagem não declara portas.</p>';
    const volumes = c.volumes.length ? `<div class="form-grid">${c.volumes.map((v, i) => `<label class="mu" title="${esc(v.destino)}">${esc(v.destino)}${v.somenteLeitura ? ' (leitura)' : ''}</label>
            <div class="vol-campo"><input class="in-vol" data-i="${i}" value="${v.tipo === 'pasta' ? esc(v.origem) : ''}" placeholder="${v.tipo === 'volume' && !v.anonimo ? `volume do Docker: ${esc(v.origem)}` : 'volume do Docker'}" autocomplete="off"><button type="button" class="btn" onclick="escolherPastaVolume(${i})" title="Escolher uma pasta do PC">📁 Selecionar</button></div>`).join('')}</div>
            <p class="mu">Trocar a pasta não copia os dados: o app passa a ver o que tem na pasta nova. O volume ou a pasta antiga continua guardado.</p>`
        : '<p class="mu">Este container não tem pastas montadas.</p>';
    modalConfirmar('Editar ' + tituloApp(c), `
        ${c.compose ? `<p class="aviso-txt">⚠ Este container faz parte do docker-compose <b>${esc(c.compose)}</b>. Se o compose for executado de novo, ele pode desfazer estas mudanças.</p>` : ''}
        <div class="mu" style="word-break:break-all;">Imagem: ${esc(c.imagem)}</div>
        <div class="sec">Nome no card</div>${campoNome(c)}
        <div class="sec">Ícone</div>${campoIcone(c.icone, c.iconeLoja, '📦')}
        <p class="mu">Trocar só o nome ou o ícone não mexe no app. Se mudar portas, variáveis ou pastas, o container é recriado com a configuração nova${c.rodando ? ' e fica fora do ar por alguns segundos' : ''}. Dados e volumes são mantidos; se algo der errado, o container antigo volta como estava.</p>
        <div class="sec">Portas <span class="mu">porta no PC para cada porta do app (vazio = não publica)</span></div>${portas}
        <div class="sec">Variáveis de ambiente <span class="mu">as que vêm da imagem não aparecem aqui</span></div>
        <div id="ed-envs">${c.env.map(e => linhaEnv(e.nome, e.valor)).join('')}</div>
        <button type="button" class="btn" onclick="document.getElementById('ed-envs').insertAdjacentHTML('beforeend', linhaEnv())">+ Variável</button>
        <div class="sec">Dados <span class="mu">vazio = volume do Docker; ou uma pasta do PC, ex.: /mnt/midia</span></div>${volumes}`,
        'Salvar', async () => {
            const portas = [], volumes = [];
            document.querySelectorAll('#confirm-modal .ed-porta').forEach(i => { portas[i.dataset.i] = i.value; });
            document.querySelectorAll('#confirm-modal .in-vol').forEach(i => { volumes[i.dataset.i] = i.value; });
            const env = [...document.querySelectorAll('#confirm-modal .ed-env')].map(r => ({ nome: r.querySelector('.ed-env-n').value.trim(), valor: r.querySelector('.ed-env-v').value }))
                .filter(e => e.nome || e.valor);   // linha vazia: ignora
            const ok = $('#cf-ok'), rotulo = ok.textContent;
            ok.textContent = 'Salvando…';
            try {
                await salvarNome(`/api/containers/${id}/nome`);
                await salvarIcone(`/api/containers/${id}/icone`);   // antes: se o container for recriado, o id muda
                await api(`/api/containers/${id}/config`, { method: 'PUT', body: JSON.stringify({ portas, env, volumes }) });
                setTimeout(render, 0);
            } finally { if (document.getElementById('cf-ok')) ok.textContent = rotulo; }
        }, 'modal-md');
}

// ---- atualizar container: baixa a imagem nova e recria mantendo dados e configuracao ----
function confirmarAtualizacao(id, nome) {
    modalConfirmar('Atualizar ' + nome, `
        <p>O NervOS baixa a versão mais nova da imagem e recria o container <b>${esc(nome)}</b> com as mesmas portas, variáveis, pastas e volumes.</p>
        <p class="mu">O app fica fora do ar por alguns segundos. Se algo der errado, o container antigo volta a funcionar como estava.</p>`,
        'Atualizar', async () => { fecharConfirmar(); atualizarContainer(id, nome); });
}
function atualizarContainer(id, nome) {
    const chave = 'c:' + id;
    return comCarregando(chave, 'update', async () => {
        const inicio = await api(`/api/containers/${id}/atualizar`, { method: 'POST' });
        let j = inicio;
        while (!j.fim) {
            await new Promise(r => setTimeout(r, 1000));
            j = await api('/api/atualizacoes/' + inicio.id);
            OCUPADOS.set(chave, j.fase === 'baixando' ? `Baixando ${j.progresso}%` : 'Recriando…');
            redesenharCards();
        }
        if (j.fase === 'erro') throw new Error(j.erro);
        if (j.fase === 'sem-novidade') alert(`${nome} já está na versão mais recente.`);
    });
}
async function verificarAtualizacoes(b) {
    b.disabled = true; b.textContent = 'Verificando…';
    try { await api('/api/containers-atualizacoes/verificar', { method: 'POST' }); } catch (e) { if (e) alert(e.message); }
    b.disabled = false; b.textContent = 'Verificar atualizações';
    render();
}

function acao(id, a) {
    return comCarregando('c:' + id, a, () => api(`/api/containers/${id}/${a}`, { method: 'POST' }));
}

function removerContainer(id, nome) {
    modalConfirmar('Remover container', `<p>Remover <b>${esc(nome)}</b>?</p><p class="mu">Os volumes de dados continuam no Docker.</p>`, 'Remover', async () => {
        await api(`/api/containers/${id}/remove`, { method: 'POST' });
        render();
    });
}

// ---- desinstalar: mostra tudo o que sai do Docker antes de confirmar ----
async function desinstalarApp(id) {
    let p;
    try { p = await api(`/api/containers/${id}/desinstalar`); } catch (e) { if (e) alert(e.message); return; }
    const lista = (titulo, l) => l.length ? `<p style="margin:10px 0 4px;"><b>${titulo}</b></p><ul class="mu" style="margin:0;padding-left:18px;">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const corpo = `<p>Desinstalar <b>${esc(rotuloApp({ nome: p.app, titulo: p.titulo }))}</b>? Tudo isto será apagado do Docker:</p>`
        + lista('Containers', p.containers) + lista('Imagens', p.imagens) + lista('Volumes (com os dados do app)', p.volumes) + lista('Redes', p.redes)
        + (p.mantidas.length ? `<p class="mu">Imagem mantida porque outro container também usa: ${esc(p.mantidas.join(', '))}</p>` : '')
        + (p.pastas.length ? `<p class="mu">Pastas do PC usadas pelo app <b>não</b> são apagadas: ${esc(p.pastas.join(', '))}</p>` : '')
        + '<p class="mu">As tarefas agendadas deste app também são removidas.</p>'
        + (p.volumes.length ? '<label style="display:flex;gap:6px;align-items:center;margin-top:10px;"><input type="checkbox" id="ds-ok"> Entendo que os dados do app serão apagados e não dá para desfazer</label>' : '');
    modalConfirmar('Desinstalar app', corpo, 'Desinstalar', async () => {
        const marcado = $('#ds-ok');
        if (marcado && !marcado.checked) throw new Error('Marque a confirmação para apagar os dados');
        const ok = $('#cf-ok');
        ok.textContent = 'Desinstalando…';
        let r;
        try { r = await api(`/api/containers/${id}/desinstalar`, { method: 'POST' }); }
        catch (e) { ok.textContent = 'Desinstalar'; throw e; }
        render();
        // o modal de confirmacao fecha logo depois desta funcao: o aviso abre em seguida
        if (r.falhas.length) setTimeout(() => modalConfirmar('Desinstalação incompleta', `<p>${esc(r.app)} : nem tudo foi apagado.</p>${lista('Falhas', r.falhas)}<p class="mu">Dá para apagar o que sobrou em Containers → Imagens e volumes.</p>`, null, null), 0);
    }, 'modal-md');
}

// ---- imagens, volumes e redes do Docker: espaco usado e limpeza ----
function fecharRecursos() { const m = document.getElementById('dk-modal'); if (m) m.remove(); }
function modalRecursos() {
    fecharRecursos();
    const bg = document.createElement('div');
    bg.id = 'dk-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharRecursos(); });
    bg.innerHTML = `
        <div class="modal modal-lg" role="dialog" aria-modal="true">
            <div class="modal-h"><h3>Docker: imagens, volumes e redes</h3>
                <div style="display:flex;gap:6px;"><button class="btn" style="margin:0;" onclick="desenharRecursos()">Atualizar</button><button class="btn" style="margin:0;" onclick="fecharRecursos()" title="Fechar">✕</button></div>
            </div>
            <div class="modal-b" id="dk-corpo"><div class="mu">Calculando o espaço usado… (pode levar alguns segundos)</div></div>
        </div>`;
    document.body.appendChild(bg);
    desenharRecursos();
}
const usadoPor = l => l.length ? l.map(esc).join(', ') : '<span class="tag">sem uso</span>';
async function desenharRecursos() {
    const corpo = $('#dk-corpo'); if (!corpo) return;
    try {
        const r = await api('/api/docker/recursos');
        const lim = pode('docker.limpar'), u = r.uso;
        const semUso = { imagens: r.imagens.filter(i => !i.containers.length), volumes: r.volumes.filter(v => !v.containers.length), redes: r.redes.filter(n => !n.padrao && !n.containers.length) };
        const somaT = l => l.reduce((s, x) => s + (x.tamanho || 0), 0);
        corpo.innerHTML = `
            <div class="stat-grid">
                <div><div class="mu">Imagens</div><div class="big">${tamanho(u.imagens)}</div><div class="mu">${r.imagens.length} imagens</div></div>
                <div><div class="mu">Volumes (dados)</div><div class="big">${tamanho(u.volumes)}</div><div class="mu">${r.volumes.length} volumes</div></div>
                <div><div class="mu">Containers</div><div class="big">${tamanho(u.containers)}</div><div class="mu">camada gravável</div></div>
                <div><div class="mu">Cache de build</div><div class="big">${tamanho(u.cache)}</div></div>
            </div>
            ${lim ? `<div class="sec">Limpar o que não está em uso <span class="mu">nenhum container, nem parado, usa</span></div>
            <label class="check"><input type="checkbox" class="dk-limpar" value="imagens" checked> <span>Imagens sem container (${semUso.imagens.length}, ${tamanho(somaT(semUso.imagens))}) <span class="mu">são baixadas de novo se precisar</span></span></label>
            <label class="check"><input type="checkbox" class="dk-limpar" value="cache" checked> <span>Cache de build (${tamanho(u.cache)})</span></label>
            <label class="check"><input type="checkbox" class="dk-limpar" value="redes" checked> <span>Redes sem container (${semUso.redes.length})</span></label>
            <label class="check aviso"><input type="checkbox" class="dk-limpar" value="volumes"> <span>Volumes sem container (${semUso.volumes.length}, ${tamanho(somaT(semUso.volumes))}): <b>apaga os dados deles</b> (ex.: mundo de um servidor cujo container foi removido)</span></label>
            <button class="btn p" onclick="limparDocker(this)">Limpar</button>` : ''}
            <div id="dk-msg" class="mu" style="min-height:20px;margin-top:6px;"></div>
            <div class="sec">Imagens <span class="mu">${r.imagens.length}</span></div>
            <div class="tabela-wrap dk-tabela"><table class="tabela">
                <thead><tr><th>Imagem</th><th class="num">Tamanho</th><th>Baixada em</th><th>Usada por</th><th></th></tr></thead>
                <tbody>${r.imagens.map(i => `<tr><td>${i.tags.length ? i.tags.map(esc).join('<br>') : `<span class="mu">sem nome · ${esc(i.curto)}</span>`}</td><td class="num">${tamanho(i.tamanho)}</td><td class="mu">${quando(i.criada)}</td><td>${usadoPor(i.containers)}</td>
                    <td class="acao">${lim && !i.containers.length ? `<button class="btn d" onclick="apagarRecurso('imagens', ${q(i.id)}, ${q(i.tags[0] || i.curto)}, this)">Apagar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="mu">Nenhuma imagem.</td></tr>'}</tbody>
            </table></div>
            <div class="sec">Volumes <span class="mu">${r.volumes.length} · onde ficam os dados dos containers</span></div>
            <div class="tabela-wrap dk-tabela"><table class="tabela">
                <thead><tr><th>Volume</th><th class="num">Tamanho</th><th>Usado por</th><th></th></tr></thead>
                <tbody>${r.volumes.map(v => `<tr><td style="word-break:break-all;">${v.anonimo ? `<span class="mu">anônimo · ${esc(v.nome.slice(0, 12))}</span>` : esc(v.nome)}</td><td class="num">${v.tamanho == null ? '—' : tamanho(v.tamanho)}</td><td>${usadoPor(v.containers)}</td>
                    <td class="acao">${lim && !v.containers.length ? `<button class="btn d" onclick="apagarRecurso('volumes', ${q(v.nome)}, ${q(v.nome)}, this)">Apagar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="mu">Nenhum volume.</td></tr>'}</tbody>
            </table></div>
            <div class="sec">Redes <span class="mu">${r.redes.length}</span></div>
            <div class="tabela-wrap dk-tabela"><table class="tabela">
                <thead><tr><th>Rede</th><th>Tipo</th><th>Containers</th><th></th></tr></thead>
                <tbody>${r.redes.map(n => `<tr><td>${esc(n.nome)}${n.padrao ? ' <span class="tag">padrão</span>' : ''}</td><td class="mu">${esc(n.driver)}</td><td>${n.padrao && !n.containers.length ? '<span class="mu">—</span>' : usadoPor(n.containers)}</td>
                    <td class="acao">${lim && !n.padrao && !n.containers.length ? `<button class="btn d" onclick="apagarRecurso('redes', ${q(n.id)}, ${q(n.nome)}, this)">Apagar</button>` : ''}</td></tr>`).join('')}</tbody>
            </table></div>`;
    } catch (e) { if (e) corpo.innerHTML = `${ehErroDocker(e) ? avisoDocker(await statusDocker()) : ''}<div class=mu>${esc(e.message)}</div>`; }
}
async function limparDocker(b) {
    const o = {};
    document.querySelectorAll('#dk-modal .dk-limpar:checked').forEach(i => { o[i.value] = true; });
    if (!Object.keys(o).length) return;
    if (o.volumes && !confirm('Os volumes sem container serão apagados COM OS DADOS. Continuar?')) return;
    b.disabled = true; b.textContent = 'Limpando…';
    try {
        const r = await api('/api/docker/recursos/limpar', { method: 'POST', body: JSON.stringify(o) });
        await desenharRecursos();
        const m = $('#dk-msg'); if (m) m.innerHTML = `<span class="ok-txt">✔ ${tamanho(r.liberado)} liberados</span> · ${r.imagens} imagens, ${r.volumes} volumes, ${r.redes} redes apagadas`;
    } catch (e) { if (e && $('#dk-msg')) $('#dk-msg').innerHTML = `<span class="erro-txt">${esc(e.message)}</span>`; b.disabled = false; b.textContent = 'Limpar'; }
}
async function apagarRecurso(tipo, id, nome, b) {
    if (!confirm(tipo === 'volumes' ? `Apagar o volume "${nome}" e TODOS os dados dele?` : `Apagar ${tipo === 'imagens' ? 'a imagem' : 'a rede'} "${nome}"?`)) return;
    b.disabled = true;
    try { await api(`/api/docker/recursos/${tipo}/${encodeURIComponent(id)}`, { method: 'DELETE' }); await desenharRecursos(); }
    catch (e) { if (e && $('#dk-msg')) $('#dk-msg').innerHTML = `<span class="erro-txt">${esc(e.message)}</span>`; b.disabled = false; }
}

// ---- aba Terminal: varios terminais em abas (Bash/sh do servidor e containers) ----
// Modo linha: digita o comando e Enter (Shift+Enter = nova linha). Cores ANSI aparecem; movimentos de cursor sao
// removidos, entao programas de tela cheia (vim, top, nano) nao funcionam aqui.
// Os terminais continuam abertos ao trocar de aba do painel; so fecham no ✕ (ou ao sair/recarregar a pagina).
const TERMS = { lista: [], ativo: null, seq: 0, raiz: null, lado: false, fonte: 13, hist: {} };
try { TERMS.fonte = Math.min(22, Math.max(9, Number(localStorage.termFonte) || 13)); TERMS.lado = localStorage.termLado === '1'; } catch { }
const TERM_MAX = 200000;
const TERM_TIPOS = { bash: 'Bash', sh: 'sh', container: 'Container' };
const ICONES_TERM = {
    parar: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    limpar: '<path d="M8 19.5h11.5"/><path d="M4.9 15.1 13.6 6.4a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-7.5 7.6H8.6z"/><path d="m9.5 10.5 4.5 4.5"/>',
    copiar: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
    salvar: '<path d="M12 4.5v10.5M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
    duplicar: '<rect x="4.5" y="4.5" width="11" height="11" rx="1.5"/><path d="M19.5 8.5v9a2 2 0 0 1-2 2h-9"/><path d="M10 7.5v5M7.5 10h5"/>',
    lado: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 5v14"/>'
};
// botao da barra: icone + nome (no celular so o icone)
const termIco = (k, nome) => `${svgTar(ICONES_TERM[k])}<span>${nome}</span>`;
const termAtual = () => TERMS.lista.find(t => t.id === TERMS.ativo) || null;
const termDe = id => TERMS.lista.find(t => t.id === id) || null;

// tira as sequencias de escape que nao sao cor (titulo da janela, cursor, modos); as de cor (…m) ficam para o desenho
const limparAnsi = s => s
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?<>=]*[ -\/]*[@-ln-~]/g, '')
    .replace(/\x1b\[[?<>=][0-9;]*m/g, '')
    .replace(/\x1b[()*+][A-Za-z0-9]/g, '')
    .replace(/\x1b[=>78DEHMc]/g, '');
const ANSI_16 = ['#1c1c1c', '#e0443e', '#35e08a', '#e5c33a', '#4a8cf0', '#c66be0', '#3ac4d6', '#d8cfc6', '#7a6f68', '#ff6b61', '#6cf0ac', '#ffe066', '#7aaeff', '#e79bff', '#7ae4f0', '#ffffff'];
const ansi256 = n => {
    if (n < 16) return ANSI_16[n];
    if (n >= 232) { const v = 8 + (n - 232) * 10; return `rgb(${v},${v},${v})`; }
    n -= 16; const g = [0, 95, 135, 175, 215, 255];
    return `rgb(${g[Math.floor(n / 36)]},${g[Math.floor(n / 6) % 6]},${g[n % 6]})`;
};
// texto com codigos de cor (SGR) -> HTML com <span style>; todo o texto passa por esc()
function ansiHtml(s) {
    let fg = null, bg = null, neg = false, sub = false, fraco = false, inv = false, out = '';
    const partes = s.split(/\x1b\[([0-9;]*)m/);
    for (let k = 0; k < partes.length; k++) {
        if (k % 2 === 0) {
            if (!partes[k]) continue;
            const f = inv ? (bg || '#000') : fg, b = inv ? (fg || '#d8cfc6') : bg;
            const st = (f ? `color:${f};` : '') + (b ? `background:${b};` : '') + (neg ? 'font-weight:700;' : '') + (sub ? 'text-decoration:underline;' : '') + (fraco ? 'opacity:.7;' : '');
            out += st ? `<span style="${st}">${esc(partes[k])}</span>` : esc(partes[k]);
            continue;
        }
        const c = (partes[k] || '0').split(';').map(Number);
        for (let i = 0; i < c.length; i++) {
            const v = c[i];
            if (v === 0) { fg = bg = null; neg = sub = fraco = inv = false; }
            else if (v === 1) neg = true; else if (v === 2) fraco = true; else if (v === 4) sub = true; else if (v === 7) inv = true;
            else if (v === 22) neg = fraco = false; else if (v === 24) sub = false; else if (v === 27) inv = false;
            else if (v >= 30 && v <= 37) fg = ANSI_16[v - 30]; else if (v >= 90 && v <= 97) fg = ANSI_16[v - 82];
            else if (v >= 40 && v <= 47) bg = ANSI_16[v - 40]; else if (v >= 100 && v <= 107) bg = ANSI_16[v - 92];
            else if (v === 39) fg = null; else if (v === 49) bg = null;
            else if (v === 38 || v === 48) {
                let cor = null;
                if (c[i + 1] === 5) { cor = ansi256((c[i + 2] || 0) & 255); i += 2; }
                else if (c[i + 1] === 2) { cor = `rgb(${c[i + 2] & 255},${c[i + 3] & 255},${c[i + 4] & 255})`; i += 4; }
                if (v === 38) fg = cor; else bg = cor;
            }
        }
    }
    return out;
}
const semCor = s => s.replace(/\x1b\[[0-9;]*m/g, '');

function termEscrever(t, d) {
    if (!t) return;
    let x = t.texto;
    for (const ch of limparAnsi(d).replace(/\r\n/g, '\n')) {
        if (ch === '\r') x = x.slice(0, x.lastIndexOf('\n') + 1);   // volta ao inicio da linha
        else if (ch === '\b') { if (x && !x.endsWith('\n')) x = x.slice(0, -1); }
        else if (ch === '\n' || ch === '\t' || ch === '\x1b' || ch >= ' ') x += ch;
    }
    t.texto = x.length > TERM_MAX ? x.slice(x.indexOf('\n', x.length - TERM_MAX) + 1) : x;
    if (t.id !== TERMS.ativo && !TERMS.lado && d.trim()) { t.novo = true; termDesenharAbas(); }
    if (!t.pendente) t.pendente = requestAnimationFrame(() => {
        t.pendente = null;
        const pre = t.el.pre;
        const fim = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
        pre.innerHTML = ansiHtml(t.texto);
        if (fim) pre.scrollTop = pre.scrollHeight;
    });
}
function termAviso(t, msg, erro, reabrir) {
    t.el.aviso.innerHTML = esc(msg) + (reabrir ? ` <a onclick="termReabrir(${t.id})">Reabrir</a>` : '');
    t.el.aviso.className = 'tm-aviso ' + (erro ? 'erro-txt' : 'mu');
}
// estado: conectando | senha | pronto | fechado (bolinha na aba)
function termEstado(t, e) { t.estado = e; termDesenharAbas(); }
function termLimpar(t = termAtual()) { if (!t) return; t.texto = t.texto.slice(t.texto.lastIndexOf('\n') + 1); termEscrever(t, ''); }
function termEnviar(d, t = termAtual()) { if (t && t.sock && t.sock.readyState === 1) t.sock.send(JSON.stringify({ t: 'entrada', d })); }
function termTamanho(t) {
    if (!t || t.tipo !== 'container' || !t.sock || t.sock.readyState !== 1) return;
    const pre = t.el.pre; if (!pre.clientWidth) return;
    t.sock.send(JSON.stringify({ t: 'tamanho', l: Math.floor((pre.clientWidth - 24) / (TERMS.fonte * 0.6)), a: Math.floor((pre.clientHeight - 24) / (TERMS.fonte * 1.5)) }));
}
const termTitulo = t => t.nomeProprio || (t.tipo === 'container' ? t.nome : TERM_TIPOS[t.tipo] + (t.pasta ? ' · ' + (t.pasta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || t.pasta) : ''));

// monta a estrutura da aba uma vez; ela fica guardada em TERMS.raiz e e reaproveitada ao voltar para a aba
function termRaiz() {
    if (TERMS.raiz) return TERMS.raiz;
    const r = document.createElement('div');
    r.className = 'card tar term'; r.id = 'term-aba';
    const win = pode('sistema.terminal'), cont = pode('containers.terminal') && pode('containers.ver');
    r.innerHTML = `
        <div class="tar-topo">
            <span class="sis-ico" style="--h:150">${svgTar(ICONES_CNT.terminal)}</span>
            <div class="tar-tit"><h3>Terminal</h3><span class="mu" id="term-sub"></span></div>
            <div class="term-novo">
                ${win ? `<button class="btn" onclick="abrirTerminal({ tipo: 'bash' })" title="Novo terminal Bash do servidor">+ Bash</button>
                <button class="btn" onclick="abrirTerminal({ tipo: 'sh' })" title="Novo terminal sh do servidor">+ sh</button>` : ''}
                ${cont ? `<button class="btn" onclick="termEscolherContainer(this)" title="Abrir o terminal de um container ligado">+ Container</button>` : ''}
            </div>
        </div>
        ${win ? '<div class="term-dica" role="note">O Bash e o sh rodam no servidor com a conta que abriu o NervOS, sem passar pelas proteções do painel, e pedem a sua senha a cada terminal aberto.</div>' : ''}
        <div class="term-janela">
            <div class="term-abas" id="term-abas" role="tablist"></div>
            <div class="term-ferr" id="term-ferr">
            <button class="btn" onclick="termEnviar('\\x03')" title="Interrompe o comando que está rodando (Ctrl+C)">${termIco('parar', 'Ctrl+C')}</button>
            <button class="btn" onclick="termLimpar()" title="Limpa a tela (Ctrl+L ou clear)">${termIco('limpar', 'Limpar')}</button>
            <button class="btn" onclick="termCopiar()" title="Copia todo o texto do terminal">${termIco('copiar', 'Copiar')}</button>
            <button class="btn" onclick="termSalvar()" title="Baixa o texto do terminal num arquivo .txt">${termIco('salvar', 'Salvar .txt')}</button>
            <button class="btn" onclick="termDuplicar()" title="Abre outro terminal igual, na mesma pasta">${termIco('duplicar', 'Duplicar')}</button>
            <span class="term-fonte"><button class="btn" onclick="termFonte(-1)" title="Diminuir a letra" aria-label="Diminuir a letra">A−</button><button class="btn" onclick="termFonte(1)" title="Aumentar a letra" aria-label="Aumentar a letra">A+</button></span>
            <button class="btn" id="term-lado" onclick="termLado()" title="Mostra todos os terminais abertos ao mesmo tempo">${termIco('lado', 'Lado a lado')}</button>
            </div>
            <div class="term-paineis" id="term-paineis"></div>
            <div class="term-vazio cnt-vazio" id="term-vazio">${svgTar(ICONES_CNT.terminal)}<b>Nenhum terminal aberto</b><span class="mu">Use os botões <b>＋</b> no topo para abrir um. Os terminais continuam abertos ao trocar de aba do painel.</span></div>
        </div>`;
    TERMS.raiz = r;
    termAplicarVisual();
    return r;
}
function termAplicarVisual() {
    const r = TERMS.raiz; if (!r) return;
    r.style.setProperty('--term-fonte', TERMS.fonte + 'px');
    r.querySelector('#term-paineis').classList.toggle('lado', TERMS.lado);
    r.querySelector('#term-lado').classList.toggle('on', TERMS.lado);
}
function termDesenharAbas() {
    const r = TERMS.raiz; if (!r) return;
    r.querySelector('#term-abas').innerHTML = TERMS.lista.map((t, i) => `
        <div class="term-aba ${t.id === TERMS.ativo ? 'on' : ''} ${t.novo ? 'novo' : ''}" role="tab" onclick="termAtivar(${t.id})" ondblclick="termRenomear(${t.id})" title="${esc(termTitulo(t))}${i < 9 ? ` (Alt+${i + 1})` : ''} · clique duplo para renomear">
            <span class="term-bola ${t.estado}"></span><span class="term-aba-nome">${esc(termTitulo(t))}</span>
            <button class="term-x" onclick="event.stopPropagation();fecharTerminal(${t.id})" title="Fechar este terminal" aria-label="Fechar">✕</button>
        </div>`).join('');
    r.querySelector('#term-vazio').style.display = TERMS.lista.length ? 'none' : '';
    r.querySelector('#term-ferr').style.display = r.querySelector('#term-abas').style.display = TERMS.lista.length ? '' : 'none';
    const n = TERMS.lista.length, prontos = TERMS.lista.filter(t => t.estado === 'pronto').length;
    r.querySelector('#term-sub').textContent = n ? `${n} ${n === 1 ? 'terminal aberto' : 'terminais abertos'}${prontos < n ? ` (${prontos} conectado${prontos === 1 ? '' : 's'})` : ''} · Alt+1…9 troca · clique duplo na aba renomeia`
        : 'Linha de comando no navegador, em abas: abra quantos quiser.';
    TERMS.lista.forEach(t => { t.el.titulo.textContent = termTitulo(t); t.el.painel.classList.toggle('on', t.id === TERMS.ativo); });
    // contador no menu: lembra que ha terminais abertos mesmo em outra aba do painel
    const b = document.querySelector('nav button[data-k="terminal"]');
    if (b) b.textContent = 'Terminal' + (TERMS.lista.length ? ` (${TERMS.lista.length})` : '');
}
function termAtivar(id, focar = true) {
    const t = termDe(id); if (!t) return;
    TERMS.ativo = id; t.novo = false;
    termDesenharAbas();
    t.el.pre.scrollTop = t.el.pre.scrollHeight;
    if (focar) { const i = t.senha ? t.el.senha : t.el.in; if (!i.disabled) i.focus(); }
    termTamanho(t);
}
function termRenomear(id) {
    const t = termDe(id); if (!t) return;
    const n = prompt('Nome deste terminal (vazio = automático):', t.nomeProprio || '');
    if (n === null) return;
    t.nomeProprio = n.trim().slice(0, 40);
    termDesenharAbas();
}
function termFonte(d) {
    TERMS.fonte = Math.min(22, Math.max(9, TERMS.fonte + d));
    try { localStorage.termFonte = TERMS.fonte; } catch { }
    termAplicarVisual(); TERMS.lista.forEach(termTamanho);
}
function termLado() {
    TERMS.lado = !TERMS.lado;
    try { localStorage.termLado = TERMS.lado ? '1' : '0'; } catch { }
    termAplicarVisual(); setTimeout(() => TERMS.lista.forEach(termTamanho), 50);
}
async function termCopiar() {
    const t = termAtual(); if (!t) return;
    try { await navigator.clipboard.writeText(semCor(t.texto)); termAviso(t, 'Texto copiado.', false); }
    catch { termAviso(t, 'O navegador não deixou copiar (precisa de HTTPS ou localhost). Selecione o texto e use Ctrl+C.', true); }
}
function termSalvar() {
    const t = termAtual(); if (!t) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([semCor(t.texto)], { type: 'text/plain;charset=utf-8' }));
    a.download = `terminal-${termTitulo(t).replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function termDuplicar() {
    const t = termAtual(); if (!t) return;
    abrirTerminal({ tipo: t.tipo, id: t.cid, nome: t.nome, pasta: t.pasta });
}
// lista os containers ligados para escolher qual terminal abrir
async function termEscolherContainer(b) {
    const velho = document.getElementById('term-menu'); if (velho) { velho.remove(); return; }
    let l;
    try { l = (await api('/api/containers')).filter(c => c.estado === 'running'); }
    catch (e) { if (e) alert(e.message); return; }
    const m = document.createElement('div');
    m.id = 'term-menu'; m.className = 'term-menu';
    m.innerHTML = l.length ? l.map(c => `<button onclick="document.getElementById('term-menu').remove();abrirTerminal({ tipo: 'container', id: ${q(c.id)}, nome: ${q(c.nome)} })">${esc(c.nome)} <span class="mu">${esc(c.imagem)}</span></button>`).join('')
        : '<div class="mu" style="padding:8px 10px;">Nenhum container ligado.</div>';
    b.parentNode.appendChild(m);
    setTimeout(() => document.addEventListener('click', function fora(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', fora); } }), 0);
}
// botao "Terminal" da aba Containers: abre uma aba nova no Terminal
function modalTerminal(id, nome) { abrirTerminal({ tipo: 'container', id, nome }); }

// cria um terminal novo (aba + painel) e conecta
function abrirTerminal(o) {
    termRaiz();
    const t = { id: ++TERMS.seq, tipo: o.tipo, cid: o.id, nome: o.nome, pasta: o.pasta || '', texto: '', pos: 0, estado: 'conectando', sock: null, pendente: null };
    t.sistema = t.tipo !== 'container';
    t.hist = TERMS.hist[t.tipo] = TERMS.hist[t.tipo] || [];   // historico compartilhado entre terminais do mesmo tipo (so na memoria)
    const p = document.createElement('div');
    p.className = 'term-painel';
    p.innerHTML = `
        <div class="term-painel-topo"><span class="term-painel-titulo"></span><button class="term-x" title="Fechar este terminal" aria-label="Fechar">✕</button></div>
        <pre class="log terminal"></pre>
        <div class="term-linha"><span class="term-prompt">›</span>
            <textarea class="tm-in" rows="1" autocomplete="off" autocapitalize="off" spellcheck="false" disabled
                placeholder="Comando e Enter (Shift+Enter = nova linha, ↑ ↓ = histórico, Tab = completar)"></textarea>
            <input class="tm-senha" type="password" autocomplete="new-password" placeholder="Sua senha do NervOS e Enter" style="display:none;">
        </div>
        <div class="tm-aviso mu">Conectando…</div>`;
    t.el = { painel: p, pre: p.querySelector('pre'), in: p.querySelector('.tm-in'), senha: p.querySelector('.tm-senha'), aviso: p.querySelector('.tm-aviso'), titulo: p.querySelector('.term-painel-titulo') };
    p.querySelector('.term-x').onclick = () => fecharTerminal(t.id);
    p.addEventListener('mousedown', () => { if (TERMS.ativo !== t.id) termAtivar(t.id, false); });
    // clicar no texto (sem selecionar nada) foca o campo de comando
    t.el.pre.addEventListener('mouseup', () => { if (!String(getSelection())) (t.senha ? t.el.senha : t.el.in).focus(); });
    t.el.in.addEventListener('keydown', e => termTecla(t, e));
    t.el.in.addEventListener('input', () => termAjustarAltura(t));
    t.el.senha.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || !t.sock || t.sock.readyState !== 1) return;
        e.preventDefault();   // a senha nao vai para o historico nem para a tela
        t.sock.send(JSON.stringify({ t: 'senha', d: t.el.senha.value })); t.el.senha.value = ''; t.el.senha.disabled = true;
    });
    TERMS.raiz.querySelector('#term-paineis').appendChild(p);
    TERMS.lista.push(t);
    termConectar(t);
    if (aba !== 'terminal') ir('terminal');
    termAtivar(t.id);
    return t;
}
function termAjustarAltura(t) { const i = t.el.in; i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 160) + 'px'; }
function termModoSenha(t, liga, msg, erro) {
    t.senha = liga;
    t.el.senha.style.display = liga ? '' : 'none';
    t.el.in.style.display = liga ? 'none' : '';
    const i = liga ? t.el.senha : t.el.in;
    i.disabled = false; if (t.id === TERMS.ativo) i.focus();
    termAviso(t, msg || '', erro);
    termEstado(t, liga ? 'senha' : 'pronto');
}
function termConectar(t) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const caminho = t.tipo === 'container' ? `/api/containers/${encodeURIComponent(t.cid)}/terminal?`
        : `/api/sistema/terminal?shell=${encodeURIComponent(t.tipo)}${t.pasta ? '&pasta=' + encodeURIComponent(t.pasta) : ''}&`;
    const sock = t.sock = new WebSocket(`${proto}://${location.host}${caminho}token=${encodeURIComponent(T)}`);
    t.terminou = false; t.mediu = false; t.ciclo = null;
    termEstado(t, 'conectando');
    sock.onopen = () => {
        if (t.sistema) return;   // o do servidor ainda pede a senha
        termAviso(t, '', false); termEstado(t, 'pronto');
        t.el.in.disabled = false; if (t.id === TERMS.ativo) t.el.in.focus();
        termTamanho(t);
    };
    sock.onmessage = e => {
        if (t.sock !== sock) return;
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'saida') { if (!t.mediu && !t.sistema) { t.mediu = true; termTamanho(t); } termEscrever(t, m.d); }
        else if (m.t === 'senha') termModoSenha(t, true, m.d);
        else if (m.t === 'senha-errada') termModoSenha(t, true, m.d, true);
        else if (m.t === 'pronto') termModoSenha(t, false, 'Cuidado: os comandos rodam direto no servidor Linux. Programas de tela cheia (vim, top, nano) ou que pedem senha no terminal (sudo) não funcionam aqui.');
        else if (m.t === 'pasta') { t.pasta = m.d; termDesenharAbas(); }
        else if (m.t === 'completar') termCompletar(t, m.d);
        else if (m.t === 'erro' || m.t === 'fim') { t.terminou = true; termFim(t, m.d, m.t === 'erro'); }
    };
    sock.onclose = () => { if (t.sock === sock && !t.terminou) termFim(t, 'Conexão encerrada.', false); };
}
function termFim(t, msg, erro) {
    t.el.in.disabled = true; t.el.senha.disabled = true;
    termAviso(t, msg, erro, true);
    termEstado(t, 'fechado');
}
function termReabrir(id) {
    const t = termDe(id); if (!t) return;
    try { t.sock.close(); } catch { }
    termEscrever(t, '\n\x1b[2m──── reaberto ────\x1b[0m\n');
    termModoSenha(t, false); t.el.in.disabled = true;
    termAviso(t, 'Conectando…', false);
    termConectar(t);
}
function fecharTerminal(id) {
    if (id == null) return;
    const i = TERMS.lista.findIndex(t => t.id === id); if (i < 0) return;
    const t = TERMS.lista[i];
    t.terminou = true;
    try { t.sock.close(); } catch { }
    t.el.painel.remove();
    TERMS.lista.splice(i, 1);
    if (TERMS.ativo === id) { const p = TERMS.lista[Math.min(i, TERMS.lista.length - 1)]; TERMS.ativo = p ? p.id : null; }
    termDesenharAbas();
    if (TERMS.ativo) termAtivar(TERMS.ativo);
}

function termTecla(t, e) {
    if (e.isComposing) return;
    const i = t.el.in;
    if (e.key !== 'Tab' && e.key !== 'Shift') t.ciclo = null;   // digitou outra coisa: o proximo Tab pergunta de novo
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const v = i.value;
        // cls/clear: nao ha console de verdade do outro lado (sem TTY), entao limpa so a tela aqui
        if (t.sistema && /^(cls|clear)$/.test(v.trim())) { termLimpar(t); i.value = ''; termAjustarAltura(t); return; }
        if (v.trim() && t.hist[t.hist.length - 1] !== v) { t.hist.push(v); if (t.hist.length > 300) t.hist.shift(); }
        t.pos = t.hist.length;
        termEnviar(v + '\r', t); i.value = ''; termAjustarAltura(t);
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !i.value.includes('\n')) {
        e.preventDefault();
        t.pos = Math.max(0, Math.min(t.hist.length, t.pos + (e.key === 'ArrowUp' ? -1 : 1)));
        i.value = t.hist[t.pos] || ''; termAjustarAltura(t);
    } else if (e.ctrlKey && !e.altKey && !e.shiftKey && ['c', 'd', 'l'].includes(e.key.toLowerCase()) && !(e.key.toLowerCase() === 'c' && i.selectionStart !== i.selectionEnd)) {
        e.preventDefault();
        if (e.key.toLowerCase() === 'l') termLimpar(t); else termEnviar(e.key.toLowerCase() === 'c' ? '\x03' : '\x04', t);
    } else if (e.key === 'Tab') {
        e.preventDefault();
        if (!t.sistema) { termEnviar(i.value + '\t', t); i.value = ''; }
        else if (t.ciclo && i.value === t.ciclo.valor) {   // Tab de novo: proxima opcao (Shift+Tab volta)
            const c = t.ciclo, n = c.lista.length;
            c.pos = (c.pos + (e.shiftKey ? n - 1 : 1)) % n;
            i.value = c.valor = c.antes + c.lista[c.pos];
        } else if (t.sock.readyState === 1) { t.pedido = i.value; t.sock.send(JSON.stringify({ t: 'completar', d: i.value })); }
    }
}
// resultado do autocompletar do terminal do servidor: preenche a 1a opção; com várias, mostra a lista e o Tab seguinte passa para a próxima
function termCompletar(t, r) {
    const i = t.el.in; if (i.value !== t.pedido) return;   // digitou outra coisa enquanto a resposta vinha
    const lista = (r && r.sugestoes) || [];
    if (!lista.length) return;
    i.value = r.antes + lista[0];
    i.setSelectionRange(i.value.length, i.value.length);
    t.ciclo = lista.length > 1 ? { antes: r.antes, lista, pos: 0, valor: i.value } : null;
    if (lista.length > 1) termEscrever(t, '\n\x1b[2m' + lista.join('   ') + '\x1b[0m\n');
}
window.addEventListener('resize', () => { clearTimeout(window.TERM_RESIZE); window.TERM_RESIZE = setTimeout(() => TERMS.lista.forEach(termTamanho), 200); });
// Alt+1..9 troca de terminal (so com a aba Terminal na tela)
document.addEventListener('keydown', e => {
    if (aba !== 'terminal' || !e.altKey || e.ctrlKey || !/^[1-9]$/.test(e.key)) return;
    const t = TERMS.lista[Number(e.key) - 1]; if (t) { e.preventDefault(); termAtivar(t.id); }
});

async function abaTerminal() {
    const r = termRaiz();
    if (r.parentNode !== $('#m')) {
        $('#m').innerHTML = '';
        $('#m').appendChild(r);
        TERMS.lista.forEach(t => { t.el.pre.scrollTop = t.el.pre.scrollHeight; });
    }
    termDesenharAbas();
    // primeira vez: ja abre um terminal do tipo que a pessoa pode usar
    if (!TERMS.lista.length && !TERMS.abriuSozinho) {
        TERMS.abriuSozinho = true;
        if (pode('sistema.terminal')) abrirTerminal({ tipo: 'bash' });
    } else if (TERMS.ativo) termAtivar(TERMS.ativo);
}

async function logs(id) {
    modalLogs(String(id).slice(0, 12), () => api(`/api/containers/${id}/logs`), `/api/containers/${id}/logs/ao-vivo`);
}

// ---- loja ----
let LOJA = { q: '', cat: '', bib: '', pag: 1, paginas: 1, por: 12, bibs: {} }, LOJA_BUSCA = null, JOBS_VISTOS = null;
const LOJA_LINHAS = 3;

// quantos apps cabem em 3 linhas: colunas que a grade tem agora x 3
function porPaginaLoja() {
    const g = $('#lj-lista'); if (!g) return LOJA.por;
    const trilhas = getComputedStyle(g).gridTemplateColumns;
    const cols = /^[\d.]+px( [\d.]+px)*$/.test(trilhas) ? trilhas.split(' ').length
        : Math.max(1, Math.floor((g.clientWidth + 14) / (250 + 14)));   // 250px = largura minima do card, 14px = espaco
    return cols * (cols === 1 ? 6 : LOJA_LINHAS);   // no celular (1 coluna) 3 apps por pagina seria pouco
}

// barra de paginas: ‹ 1 … 4 5 6 … 20 ›
function paginacaoLoja(p, total) {
    if (total <= 1) return '';
    const nums = [...new Set([1, p - 1, p, p + 1, total])].filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
    let html = '', ant = 0;
    for (const n of nums) {
        if (n - ant > 1) html += '<span class="reticencias">…</span>';
        html += `<button class="btn ${n === p ? 'on' : ''}" onclick="irPaginaLoja(${n})" ${n === p ? 'aria-current="page"' : ''}>${n}</button>`;
        ant = n;
    }
    return `<button class="btn seta" onclick="irPaginaLoja(${p - 1})" ${p <= 1 ? 'disabled' : ''} title="Página anterior (←)">‹</button>
        ${html}
        <button class="btn seta" onclick="irPaginaLoja(${p + 1})" ${p >= total ? 'disabled' : ''} title="Próxima página (→)">›</button>
        <span class="mu">página ${p} de ${total}</span>`;
}

function irPaginaLoja(n) {
    n = Math.min(LOJA.paginas, Math.max(1, n));
    if (n === LOJA.pag) return;
    const direcao = n > LOJA.pag ? 1 : -1;
    LOJA.pag = n;
    carregarLoja(direcao);
}

// setas do teclado (fora de campos de texto e sem janela aberta) e arrastar para o lado no celular
document.addEventListener('keydown', e => {
    if (aba !== 'loja' || !$('#lj-lista') || document.querySelector('.modal-bg')) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target || {}).tagName || '')) return;
    if (e.key === 'ArrowLeft') irPaginaLoja(LOJA.pag - 1);
    if (e.key === 'ArrowRight') irPaginaLoja(LOJA.pag + 1);
});
let LOJA_TOQUE = null;
document.addEventListener('touchstart', e => { LOJA_TOQUE = e.target.closest && e.target.closest('#lj-lista') ? e.touches[0].clientX : null; }, { passive: true });
document.addEventListener('touchend', e => {
    if (LOJA_TOQUE === null) return;
    const dx = e.changedTouches[0].clientX - LOJA_TOQUE; LOJA_TOQUE = null;
    if (Math.abs(dx) > 60) irPaginaLoja(LOJA.pag + (dx < 0 ? 1 : -1));
});
// ao redimensionar a janela o numero de colunas muda: recalcula a pagina mantendo o primeiro app visivel
let LOJA_RESIZE = null;
window.addEventListener('resize', () => {
    clearTimeout(LOJA_RESIZE);
    LOJA_RESIZE = setTimeout(() => {
        if (aba !== 'loja' || !$('#lj-lista')) return;
        const novo = porPaginaLoja();
        if (novo === LOJA.por) return;
        LOJA.pag = Math.floor((LOJA.pag - 1) * LOJA.por / novo) + 1;
        carregarLoja();
    }, 250);
});
const FASES = { baixando: 'baixando imagem', criando: 'criando container', iniciando: 'iniciando', concluido: 'instalado ✔', erro: 'falhou' };

const logoApp = a => a.logo ? `<img src="${esc(a.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'app-sem-logo',textContent:'📦'}))">` : '<div class="app-sem-logo">📦</div>';
// biblioteca e categorias do app (a biblioteca NervOS fica destacada)
const tagsApp = a => `<div class="loja-tags"><span class="loja-bib${a.biblioteca === 'nervos' ? ' nervos' : ''}">${esc(LOJA.bibs[a.biblioteca] || a.biblioteca)}</span>${(a.categorias || []).slice(0, 2).map(c => `<span class="loja-cat-mini">${esc(c)}</span>`).join('')}</div>`;
// o card inteiro abre os detalhes; o botao Instalar vai direto para a instalacao
const cardApp = a => `
    <div class="card app-card loja-card clicavel${a.instalado ? ' instalado' : ''}" tabindex="0" role="button" title="Ver detalhes de ${esc(a.nome)}" onclick="detalhesApp(${q(a.chave)})" onkeydown="if((event.key==='Enter'||event.key===' ')&&event.target===this){event.preventDefault();detalhesApp(${q(a.chave)})}">
        <div class="app-topo">
            ${logoApp(a)}
            <div class="loja-nome"><h3>${esc(a.nome)}</h3>${tagsApp(a)}</div>
            ${a.instalado ? '<span class="status-pill">instalado</span>' : ''}
        </div>
        <div class="mu app-desc">${esc(a.desc || 'Sem descrição.')}</div>
        <div class="loja-pe">
            <button class="btn ${a.instalado ? '' : 'p'}" onclick="event.stopPropagation();modalInstalar(${q(a.chave)})">${a.instalado ? 'Instalar outra cópia' : 'Instalar'}</button>
            <span class="mu app-mais">Detalhes →</span>
        </div>
    </div>`;

// bibliotecas e categorias: um clique filtra (a categoria volta para "todas" ao trocar de biblioteca)
function filtrarLoja(tipo, v) {
    if (tipo === 'bib') { if (LOJA.bib === v) return; LOJA.bib = v; LOJA.cat = ''; }
    else { if (LOJA.cat === v) return; LOJA.cat = v; }
    LOJA.pag = 1; carregarLoja();
}
function limparFiltrosLoja() {
    LOJA.q = ''; LOJA.cat = ''; LOJA.bib = ''; LOJA.pag = 1;
    const c = $('#lj-q'); if (c) c.value = '';
    carregarLoja();
}
// a roda do mouse rola a faixa de categorias para o lado (so quando ela nao cabe na tela)
function rolarCats(e, el) {
    if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const antes = el.scrollLeft;
    el.scrollLeft += e.deltaY;
    if (el.scrollLeft !== antes) e.preventDefault();   // no fim da faixa a pagina rola normalmente
}

// ---- detalhes de um app da loja: descricao completa, notas e o que ele precisa ----
function fecharDetalhesApp() { const m = document.getElementById('app-modal'); if (m) m.remove(); }
// pagina do Docker Hub (so para imagens de la: sem dominio de outro registro na frente)
const linkHub = img => {
    const sem = String(img || '').split('@')[0].replace(/:[^/]*$/, ''), partes = sem.split('/');
    if (partes.length > 1 && /[.:]|^localhost$/.test(partes[0])) return '';
    return partes.length === 1 ? `https://hub.docker.com/_/${encodeURIComponent(sem)}` : `https://hub.docker.com/r/${partes.map(encodeURIComponent).join('/')}`;
};
async function detalhesApp(chave) {
    let a;
    try { a = await api('/api/catalogo/app?chave=' + encodeURIComponent(chave)); } catch (e) { if (e) alert(e.message); return; }
    const instalado = !!((LOJA.itens || []).find(x => x.chave === chave) || {}).instalado;
    const hub = linkHub(a.imagem), envVis = a.env.filter(e => !e.fixo);
    const portas = a.rede === 'host' ? '<span class="mu">usa a rede do host (portas não são mapeadas)</span>'
        : a.portas.length ? a.portas.map(p => `<code>${p.qtd > 1 ? `${p.host}-${p.host + p.qtd - 1}` : p.host}</code> <span class="mu">→ ${p.container}${p.qtd > 1 ? `-${p.container + p.qtd - 1}` : ''}/${p.proto}</span>`).join('<br>') : '<span class="mu">nenhuma</span>';
    const web = a.web ? a.web.split(',').map(x => { const [p, e] = x.split(':'); return `${e || 'http'}://${location.hostname}:${p}`; }) : [];
    fecharDetalhesApp();
    const bg = document.createElement('div');
    bg.id = 'app-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharDetalhesApp(); });
    bg.innerHTML = `
        <div class="modal modal-md" role="dialog" aria-modal="true" aria-labelledby="ad-titulo">
            <div class="modal-h">
                <div class="app-topo app-det-topo">${logoApp(a)}<div style="min-width:0;"><h3 id="ad-titulo">${esc(a.nome)}</h3>
                    <div class="app-det-tags"><span class="tag">${esc(LOJA.bibs[a.biblioteca] || a.biblioteca)}</span>${(a.categorias || []).map(c => `<span class="tag">${esc(c)}</span>`).join('')}${instalado ? '<span class="status-pill" style="margin:0 0 0 6px;">instalado</span>' : ''}</div></div></div>
                <button class="btn" style="margin:0;" onclick="fecharDetalhesApp()" title="Fechar">✕</button>
            </div>
            <div class="modal-b">
                <div class="app-det-desc">${esc(a.sobre || a.desc || 'Este app não tem descrição.')}</div>
                ${a.nota ? `<div class="sec">Notas do autor</div><div class="mu app-det-desc">${esc(a.nota)}</div>` : ''}
                ${a.privilegiado ? '<p class="aviso-txt">⚠ Pede <b>modo privilegiado</b>: o container tem acesso total ao servidor. Só o Administrador pode instalar.</p>' : ''}
                <div class="sec">Detalhes técnicos</div>
                <dl class="app-det-info">
                    <dt>Imagem</dt><dd><code>${esc(a.imagem)}</code>${hub ? ` · <a class="link" href="${esc(hub)}" target="_blank" rel="noopener noreferrer">ver no Docker Hub ↗</a>` : ''}</dd>
                    <dt>Portas</dt><dd>${portas}</dd>
                    ${web.length ? `<dt>Endereço</dt><dd>${web.map(u => `<code>${esc(u)}</code>`).join('<br>')} <span class="mu">depois de instalado</span></dd>` : ''}
                    <dt>Dados</dt><dd>${a.volumes.length ? a.volumes.map(v => `<code>${esc(v.container)}</code>${v.somenteLeitura ? ' <span class="mu">(leitura)</span>' : ''}`).join('<br>') : '<span class="mu">não guarda dados em volume</span>'}</dd>
                    ${envVis.length ? `<dt>Configurações</dt><dd>${envVis.map(e => `<span title="${esc(e.ajuda || e.nome)}">${esc(e.rotulo)}</span>`).join(', ')} <span class="mu">(preenchidas na instalação)</span></dd>` : ''}
                </dl>
            </div>
            <div class="modal-f" style="display:flex;justify-content:flex-end;gap:8px;">
                <button class="btn" style="margin:0;" onclick="fecharDetalhesApp()">Fechar</button>
                <button class="btn p" style="margin:0;" id="ad-instalar" onclick="fecharDetalhesApp();modalInstalar(${q(chave)})">${instalado ? 'Instalar outra cópia' : 'Instalar'}</button>
            </div>
        </div>`;
    document.body.appendChild(bg);
    $('#ad-instalar').focus();
}

// direcao: 1 = avancou (desliza da direita), -1 = voltou (desliza da esquerda)
async function carregarLoja(direcao) {
    const lista = $('#lj-lista'); if (!lista) return;
    LOJA.por = porPaginaLoja();
    try {
        const j = await api('/api/catalogo?' + new URLSearchParams({ q: LOJA.q, cat: LOJA.cat, bib: LOJA.bib, pag: LOJA.pag, por: LOJA.por }));
        if (aba !== 'loja' || !$('#lj-lista')) return;
        LOJA.bibs = Object.fromEntries(j.bibliotecas.map(b => [b.id, b.nome]));
        LOJA.pag = j.pagina; LOJA.paginas = j.paginas; LOJA.itens = j.itens;
        const todosBib = j.bibliotecas.reduce((s, b) => s + b.total, 0);
        $('#lj-bibs').innerHTML = [['', 'Todas', todosBib], ...j.bibliotecas.map(b => [b.id, b.nome, b.total])]
            .map(([id, nome, n]) => `<button class="tar-filtro${id === LOJA.bib ? ' on' : ''}" role="tab" aria-selected="${id === LOJA.bib}" onclick="filtrarLoja('bib', ${q(id)})">${esc(nome)} <span>${n}</span></button>`).join('');
        const cats = j.categorias.some(c => c.nome === LOJA.cat) || !LOJA.cat ? j.categorias : [{ nome: LOJA.cat, n: 0 }, ...j.categorias];
        const faixa = $('#lj-cats');
        faixa.innerHTML = [['', 'Todas as categorias', null], ...cats.map(c => [c.nome, c.nome, c.n])]
            .map(([v, nome, n]) => `<button class="loja-cat${v === LOJA.cat ? ' on' : ''}" role="tab" aria-selected="${v === LOJA.cat}" onclick="filtrarLoja('cat', ${q(v)})">${esc(nome)}${n !== null ? ` <span>${n}</span>` : ''}</button>`).join('');
        const ativa = faixa.querySelector('.on');   // categoria escolhida sempre a vista na faixa
        if (ativa && (ativa.offsetLeft < faixa.scrollLeft || ativa.offsetLeft + ativa.offsetWidth > faixa.scrollLeft + faixa.clientWidth)) faixa.scrollLeft = ativa.offsetLeft - 24;
        $('#lj-n').textContent = `${j.total} app${j.total === 1 ? '' : 's'}${LOJA.q || LOJA.cat || LOJA.bib ? ` encontrado${j.total === 1 ? '' : 's'}` : ` em ${j.bibliotecas.length} biblioteca${j.bibliotecas.length === 1 ? '' : 's'}`}`;
        const filtrado = LOJA.q || LOJA.cat || LOJA.bib;
        lista.innerHTML = j.itens.map(cardApp).join('') || `<div class="cnt-vazio">${svgTar(ICONES_INI.loja)}<b>Nenhum app encontrado</b><span class="mu">${filtrado ? 'Tente outra busca, categoria ou biblioteca.' : 'As bibliotecas ainda não têm apps.'}</span>${filtrado ? '<button class="btn" onclick="limparFiltrosLoja()">Limpar filtros</button>' : ''}</div>`;
        if (direcao) { lista.classList.remove('desliza-esq', 'desliza-dir'); void lista.offsetWidth; lista.classList.add(direcao > 0 ? 'desliza-esq' : 'desliza-dir'); }
        $('#lj-pag').innerHTML = paginacaoLoja(j.pagina, j.paginas);
    } catch (e) { if (e) lista.innerHTML = `<div class=card><div class=mu>${esc(e.message)}</div></div>`; }
}

async function atualizarJobs() {
    const el = $('#lj-jobs'); if (!el) return;
    let l; try { l = await api('/api/instalacoes'); } catch { return; }
    el.innerHTML = l.map(j => `
        <div class="job ${j.fase}">
            <div><b>${esc(j.app)}</b> <span class="mu">→ ${esc(j.container)}</span> · ${FASES[j.fase] || j.fase}${j.fase === 'baixando' ? ` ${j.progresso}%` : ''}${j.erro ? `: ${esc(j.erro)}` : ''}</div>
            ${j.fase === 'baixando' ? bar(j.progresso) : ''}
        </div>`).join('');
    // quando uma instalacao termina, atualiza os cards para marcar "instalado"
    const novos = l.filter(j => j.fim && JOBS_VISTOS && !JOBS_VISTOS.has(j.id));
    JOBS_VISTOS = new Set(l.filter(j => j.fim).map(j => j.id));
    if (novos.some(j => j.fase === 'concluido')) { carregarLoja(); carregarAntes(); }
}

// ---- instalados antes: containers que sumiram do Docker (ex.: servidor formatado) e que o NervOS lembra ----
let ANTES = [];
const cardAntes = i => {
    const memoria = i.origem === 'memoria';
    const info = memoria ? [
        i.portas.length && 'Portas ' + i.portas.map(p => p.pc).join(', '),
        i.pastas.length && 'Pastas ' + i.pastas.map(p => p.pasta + (p.existe ? '' : ' (não existe mais)')).join(', '),
        i.volumes.length && `${i.volumes.length} volume${i.volumes.length === 1 ? '' : 's'} do Docker`,
        i.compose && 'docker-compose: ' + i.compose,
        i.ligado ? 'estava ligado' : 'estava desligado'
    ].filter(Boolean).join(' · ') : 'Instalado pela Loja antes do NervOS guardar a configuração: instale de novo escolhendo as portas e as pastas.';
    return `
    <div class="card app-card loja-card antes">
        <div class="app-topo">
            ${logoApp(i)}
            <div class="loja-nome"><h3>${esc(i.nome)}</h3><div class="loja-tags"><span class="loja-bib" title="${esc(i.imagem)}">${esc(i.app || i.imagem)}</span></div></div>
        </div>
        <div class="mu app-desc">${esc(info)}</div>
        <div class="loja-pe">
            ${memoria ? `<button class="btn p" onclick="reinstalarAntigo(${q(i.nome)})" ${i.reinstalavel ? '' : 'disabled title="Imagem sem nome e versão: não dá para baixar de novo"'}>Reinstalar</button>`
                : `<button class="btn p" onclick="modalInstalar(${q(i.chave)}, ${q(i.nome)})">Instalar</button>`}
            <button class="btn" onclick="esquecerAntigo(${q(i.nome)})" title="Não mostrar mais aqui">Esquecer</button>
        </div>
    </div>`;
};
async function carregarAntes() {
    const el = $('#lj-antes'); if (!el) return;
    let j; try { j = await api('/api/instalados-antes'); } catch { return; }
    if (aba !== 'loja' || !$('#lj-antes')) return;
    ANTES = j.itens;
    if (!ANTES.length) { el.innerHTML = ''; return; }
    const todos = ANTES.filter(i => i.origem === 'memoria' && i.reinstalavel);
    el.innerHTML = `
        <div class="loja-antes">
            <div class="loja-antes-topo"><span class="sis-ico" style="--h:35">${svgTar('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/><path d="M12 8.5V12l2.5 1.5"/>')}</span><h3>Instalados antes <span class="mu">(${ANTES.length})</span></h3>
                ${todos.length > 1 ? `<button class="btn p" onclick="reinstalarTodos()">Reinstalar todos (${todos.length})</button>` : ''}</div>
            <div class="mu" style="margin-bottom:10px;">Apps que estavam no Docker e não existem mais (ex.: depois de formatar o servidor ou reinstalar o Docker).
                <b>Reinstalar</b> recria com a mesma configuração: os dados em pastas do PC voltam; volumes do Docker que foram apagados começam vazios.</div>
            <div class="grid loja-grade">${ANTES.map(cardAntes).join('')}</div>
        </div>`;
}
const resumoAntes = i => `
    <dl class="app-det-info">
        <dt>Imagem</dt><dd><code>${esc(i.imagem)}</code></dd>
        <dt>Portas</dt><dd>${i.redeHost ? '<span class="mu">rede do host</span>' : i.portas.length ? i.portas.map(p => `<code>${p.pc}</code> <span class="mu">→ ${esc(p.app)}</span>`).join('<br>') : '<span class="mu">nenhuma</span>'}</dd>
        ${i.pastas.length ? `<dt>Pastas do PC</dt><dd>${i.pastas.map(p => `<code>${esc(p.pasta)}</code> <span class="mu">→ ${esc(p.destino)}</span>${p.existe ? '' : ' <b style="color:var(--rd);">não existe mais</b>'}`).join('<br>')}</dd>` : ''}
        ${i.volumes.length ? `<dt>Volumes</dt><dd>${i.volumes.map(v => `<code>${esc(v)}</code>`).join('<br>')}</dd>` : ''}
    </dl>`;
async function reinstalarAntigo(nome) {
    const i = ANTES.find(x => x.nome === nome); if (!i) return;
    await statusDocker();
    modalConfirmar('Reinstalar ' + nome, `
        <div data-aviso-docker>${avisoDocker(DOCKER)}</div>
        <p>Recria <b>${esc(nome)}</b> como estava, baixando a imagem de novo.</p>
        ${resumoAntes(i)}
        ${i.volumes.length ? '<p class="mu">Se o Docker foi apagado (ex.: servidor formatado), os volumes voltam <b>vazios</b>: só as pastas do PC mantêm os dados.</p>' : ''}
        ${i.especiais.length ? `<p class="aviso-txt">⚠ Usa ${esc(i.especiais.join(', '))}: só o Administrador pode reinstalar.</p>` : ''}
        ${i.privilegiado ? '<label class="check aviso"><input id="in-priv" type="checkbox"> <span>Este container usava <b>modo privilegiado</b> (acesso total ao servidor). Entendo o risco.</span></label>' : ''}
        <p class="mu">${i.ligado ? 'Ele será ligado no fim.' : 'Estava desligado: será criado sem ligar.'}</p>`,
        'Reinstalar', async () => {
            await api(`/api/instalados-antes/${encodeURIComponent(nome)}/reinstalar`, { method: 'POST', body: JSON.stringify({ confirmarPrivilegiado: !!($('#in-priv') || {}).checked }) });
            atualizarJobs();
        }, 'modal-md');
}
async function reinstalarTodos() {
    const l = ANTES.filter(i => i.origem === 'memoria' && i.reinstalavel); if (!l.length) return;
    const priv = l.filter(i => i.privilegiado), vols = l.some(i => i.volumes.length);
    await statusDocker();
    modalConfirmar('Reinstalar todos', `
        <div data-aviso-docker>${avisoDocker(DOCKER)}</div>
        <p>Recria estes ${l.length} containers com a configuração lembrada:</p>
        <p>${l.map(i => `<code>${esc(i.nome)}</code>`).join(' ')}</p>
        ${vols ? '<p class="mu">Volumes do Docker que foram apagados voltam <b>vazios</b>: só as pastas do PC mantêm os dados.</p>' : ''}
        ${priv.length ? `<label class="check aviso"><input id="in-priv" type="checkbox"> <span>${priv.map(i => esc(i.nome)).join(', ')} usava${priv.length > 1 ? 'm' : ''} <b>modo privilegiado</b>. Entendo o risco.</span></label>` : ''}`,
        'Reinstalar todos', async () => {
            const confirmarPrivilegiado = !!($('#in-priv') || {}).checked, falhas = [];
            for (const i of l) {
                try { await api(`/api/instalados-antes/${encodeURIComponent(i.nome)}/reinstalar`, { method: 'POST', body: JSON.stringify({ confirmarPrivilegiado }) }); }
                catch (e) { if (e) falhas.push(`${i.nome}: ${e.message}`); }
            }
            atualizarJobs();
            if (falhas.length) { carregarAntes(); throw new Error(`Não iniciados: ${falhas.join(' | ')}`); }
        }, 'modal-md');
}
function esquecerAntigo(nome) {
    modalConfirmar('Esquecer ' + nome, `<p><b>${esc(nome)}</b> sai da lista "Instalados antes" e a configuração lembrada é apagada.</p><p class="mu">Nada no Docker nem nas pastas do PC é mexido.</p>`, 'Esquecer', async () => {
        await api(`/api/instalados-antes/${encodeURIComponent(nome)}`, { method: 'DELETE' });
        carregarAntes();
    });
}

async function modalInstalar(chave, nomeSugerido) {
    let a;
    try { a = await api('/api/catalogo/app?chave=' + encodeURIComponent(chave)); } catch (e) { if (e) alert(e.message); return; }
    const envVis = a.env.filter(e => !e.fixo);
    await statusDocker();
    modalConfirmar('Instalar ' + a.nome, `
        <div data-aviso-docker>${avisoDocker(DOCKER)}</div>
        <div class="mu" style="word-break:break-all;">Imagem: ${esc(a.imagem)}</div>
        ${a.desc ? `<p class="mu app-desc" title="A descrição completa fica nos detalhes do app">${esc(a.desc)}</p>` : ''}
        ${a.nota ? `<details class="nota"><summary>Notas do autor</summary><div class="mu">${esc(a.nota)}</div></details>` : ''}
        <label class="mu">Nome do container</label>
        <input id="in-nome" value="${esc(nomeSugerido || a.id)}" autocomplete="off">
        ${a.rede === 'host' ? '<p class="mu">Este app usa a rede do host: as portas não são mapeadas.</p>' : a.portas.length ? `
            <div class="sec">Portas <span class="mu">porta no PC para cada porta do app (vazio = não publica)</span></div>
            <div class="form-grid">${a.portas.map((p, i) => p.qtd > 1
                ? `<label class="mu">${p.container}-${p.container + p.qtd - 1}/${p.proto}</label><div class="faixa-porta"><input class="in-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host}"><span class="mu">faixa de ${p.qtd} portas (informe a primeira)</span></div>`
                : `<label class="mu">${p.container}/${p.proto}</label><input class="in-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host}">`).join('')}</div>` : ''}
        ${envVis.length ? `<div class="sec">Variáveis de ambiente</div>${envVis.map(e => `
            <label class="mu">${esc(e.rotulo)}${e.rotulo !== e.nome ? ` <code>${esc(e.nome)}</code>` : ''}${e.ajuda ? ` · ${esc(e.ajuda)}` : ''}</label>
            ${e.opcoes ? `<select class="in-env" data-n="${esc(e.nome)}">${e.opcoes.map(o => `<option value="${esc(o.valor)}" ${o.valor === e.valor ? 'selected' : ''}>${esc(o.texto || o.valor)}</option>`).join('')}</select>`
                : `<input class="in-env" data-n="${esc(e.nome)}" value="${esc(e.valor)}" autocomplete="off">`}`).join('')}` : ''}
        ${a.volumes.length ? `<div class="sec">Dados <span class="mu">vazio = volume do Docker (recomendado); ou uma pasta do PC, ex.: /mnt/midia</span></div>
            <div class="form-grid">${a.volumes.map((v, i) => `<label class="mu">${esc(v.container)}${v.somenteLeitura ? ' (leitura)' : ''}</label>
                <div class="vol-campo"><input class="in-vol" data-i="${i}" placeholder="volume do Docker" autocomplete="off"><button type="button" class="btn" onclick="escolherPastaVolume(${i})" title="Escolher uma pasta do PC">📁 Selecionar</button></div>`).join('')}</div>` : ''}
        ${a.privilegiado ? '<label class="check aviso"><input id="in-priv" type="checkbox"> <span>Este app pede <b>modo privilegiado</b> (acesso total ao servidor). Entendo o risco.</span></label>' : ''}`,
        'Instalar', async () => {
            const portas = a.portas.map(p => p.host), env = {}, volumes = [];
            document.querySelectorAll('#confirm-modal .in-porta').forEach(i => { portas[i.dataset.i] = i.value; });
            document.querySelectorAll('#confirm-modal .in-env').forEach(i => { env[i.dataset.n] = i.value; });
            document.querySelectorAll('#confirm-modal .in-vol').forEach(i => { volumes[i.dataset.i] = i.value; });
            await api('/api/instalar', {
                method: 'POST',
                body: JSON.stringify({ chave, nome: $('#in-nome').value, portas, env, volumes, confirmarPrivilegiado: !!($('#in-priv') || {}).checked })
            });
            atualizarJobs();
        }, 'modal-md');
}

// ---- bibliotecas (importar listas de apps) ----
function fecharBibliotecas() {
    const m = document.getElementById('bib-modal');
    if (!m) return;
    m.remove();
    if (aba === 'loja') { LOJA.pag = 1; carregarLoja(); }
}

function modalBibliotecas() {
    fecharBibliotecas();
    const bg = document.createElement('div');
    bg.id = 'bib-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharBibliotecas(); });
    bg.innerHTML = `
        <div class="modal modal-md" role="dialog" aria-modal="true">
            <div class="modal-h"><h3>Bibliotecas de apps</h3><button class="btn" style="margin:0;" onclick="fecharBibliotecas()" title="Fechar">✕</button></div>
            <div class="modal-b" id="bib-corpo"><div class="mu">Carregando...</div></div>
        </div>`;
    document.body.appendChild(bg);
    desenharBibliotecas();
}

async function desenharBibliotecas() {
    const corpo = $('#bib-corpo'); if (!corpo) return;
    try {
        const j = await api('/api/lojas');
        const usadas = new Set(j.bibliotecas.map(b => b.url)), sug = j.sugestoes.filter(s => !usadas.has(s.url));
        corpo.innerHTML = j.bibliotecas.map(b => `
            <div class="row" style="align-items:flex-start;">
                <div style="min-width:0;">
                    <b>${esc(b.nome)}</b> <span class="mu">${b.carregando ? 'baixando...' : `${b.total} apps`}${b.ignorados ? ` · ${b.ignorados} ignorados (stacks)` : ''}${b.atualizadaEm ? ' · atualizada ' + new Date(b.atualizadaEm).toLocaleString('pt-BR') : ''}</span>
                    ${b.url || b.arquivo ? `<div class="mu" style="word-break:break-all;">${esc(b.url || b.arquivo)}</div>` : ''}
                    ${b.erro ? `<div style="color:var(--rd);font-size:13px;">${esc(b.erro)}</div>` : ''}
                </div>
                <span style="white-space:nowrap;">${b.fixa ? `<span class="tag">${b.local ? 'arquivo local' : 'embutida'}</span>` : `<button class="btn" onclick="acaoBiblioteca(${q(b.id)},'atualizar',this)">Atualizar</button><button class="btn d" onclick="acaoBiblioteca(${q(b.id)},'remover',this)">Remover</button>`}</span>
            </div>`).join('') + `
            <div class="sec">Importar biblioteca</div>
            <div class="mu">Cole a URL de um JSON de templates no formato do Portainer (v2 ou v3). Só containers simples são importados; stacks (docker-compose) são ignorados. Arquivos .json colocados na pasta <code>bibliotecas/</code> do NervOS entram na biblioteca NervOS.</div>
            <input id="bib-nome" placeholder="Nome (ex.: Meus apps)" autocomplete="off">
            <input id="bib-url" placeholder="https://.../templates.json" autocomplete="off">
            <button class="btn p" onclick="importarBiblioteca(this)">Importar</button>
            ${sug.length ? `<div class="mu" style="margin-top:10px;">Sugestões: ${sug.map(s => `<a class="link" onclick="sugerirBiblioteca(${q(s.nome)}, ${q(s.url)})">${esc(s.nome)}</a>`).join(' · ')}</div>` : ''}
            <div id="bib-erro" style="color:var(--rd);min-height:20px;margin-top:6px;"></div>`;
    } catch (e) { if (e) corpo.innerHTML = `<div class=mu>${esc(e.message)}</div>`; }
}

function sugerirBiblioteca(nome, url) { $('#bib-nome').value = nome; $('#bib-url').value = url; }

async function importarBiblioteca(b) {
    b.disabled = true; b.textContent = 'Baixando…';
    try {
        await api('/api/lojas', { method: 'POST', body: JSON.stringify({ nome: $('#bib-nome').value, url: $('#bib-url').value }) });
        desenharBibliotecas();
    } catch (e) {
        if (e && $('#bib-erro')) $('#bib-erro').textContent = e.message;
        b.disabled = false; b.textContent = 'Importar';
    }
}

async function acaoBiblioteca(id, acao, b) {
    if (acao === 'remover' && !confirm('Remover esta biblioteca? Os apps já instalados continuam funcionando.')) return;
    b.disabled = true;
    try {
        if (acao === 'remover') await api('/api/lojas/' + encodeURIComponent(id), { method: 'DELETE' });
        else { b.textContent = 'Baixando…'; await api(`/api/lojas/${encodeURIComponent(id)}/atualizar`, { method: 'POST' }); }
    } catch (e) { if (e && $('#bib-erro')) $('#bib-erro').textContent = e.message; }
    desenharBibliotecas();
}

// ---- modal "Adicionar / Editar projeto": navega pelos discos e escolhe o server.js / .exe ----
let APP_DIR = '', APP_PAI = null, APP_ITENS = [], APP_SEL = null, APP_EDIT = null;
const dirDe = p => p ? String(p).replace(/\/[^/]*$/, '') || '/' : '';

async function abrirSelectorApps(edit) {
    fecharSelectorApps();
    APP_EDIT = edit && edit.nome ? edit : null;
    const bg = document.createElement('div');
    bg.id = 'app-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharSelectorApps(); });
    bg.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
            <div class="modal-h">
                <h3>${APP_EDIT ? 'Editar projeto: ' + esc(tituloApp(APP_EDIT)) : 'Adicionar projeto'}</h3>
                <button class="btn" style="margin:0;" onclick="fecharSelectorApps()" title="Fechar">✕</button>
            </div>
            <div class="modal-b">
                ${APP_EDIT ? `<div class="sec" style="margin-top:0;">Nome no card</div>${campoNome(APP_EDIT)}<div class="sec">Ícone</div>${campoIcone(APP_EDIT.icone, '', '⚙️')}<div class="sec">Arquivo do app</div>` : ''}
                <div class="mu" id="app-caminho" style="word-break:break-all;"></div>
                <input id="app-filtro" placeholder="Filtrar nesta pasta..." oninput="listarApps()" autocomplete="off">
                <div id="app-lista"></div>
            </div>
            <div class="modal-f" id="app-confirm"></div>
        </div>`;
    document.body.appendChild(bg);
    if (APP_EDIT) {
        // abre na pasta do arquivo atual, com ele ja selecionado; escolher outro arquivo troca a selecao
        APP_SEL = APP_EDIT.arquivo ? { pasta: dirDe(APP_EDIT.arquivo), exe: APP_EDIT.arquivo } : null;
        if (!(await navegarApps(dirDe(APP_EDIT.arquivo || APP_EDIT.pasta)))) await navegarApps('');
        rodapeApp();
    } else {
        APP_SEL = null;
        navegarApps('');
    }
}

function fecharSelectorApps() {
    APP_EDIT = null;
    const m = document.getElementById('app-modal');
    if (m) m.remove();
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (document.getElementById('dest-modal')) return fecharDestino(); if (document.getElementById('confirm-modal')) return fecharConfirmar(); fecharBibliotecas(); fecharSelectorApps(); fecharModalLogs(); fecharLixeira(); fecharRecursos(); fecharDestino(); fecharDetalhesApp(); } });

async function navegarApps(p) {
    try {
        const j = await api('/api/apps?p=' + encodeURIComponent(p || ''));
        APP_DIR = j.caminho; APP_PAI = j.pai; APP_ITENS = j.itens;
        if (!APP_EDIT) { APP_SEL = null; const conf = $('#app-confirm'); if (conf) conf.innerHTML = ''; }   // na edicao a selecao atual continua ao navegar
        const f = $('#app-filtro'); if (f) f.value = '';
        listarApps();
        return true;
    } catch (e) {
        const l = $('#app-lista');
        if (e && l) l.innerHTML = `<div class=mu style="padding:12px 4px;">${esc(e.message)}</div>`;
        return false;
    }
}

function listarApps() {
    const lista = $('#app-lista'); if (!lista) return;
    $('#app-caminho').textContent = APP_DIR || 'Escolha o disco';
    const f = (($('#app-filtro') || {}).value || '').toLowerCase();
    const voltar = APP_PAI !== null
        ? `<div class=row style="cursor:pointer" onclick="navegarApps(${q(APP_PAI)})"><span>⬆ Voltar</span></div>` : '';
    const itens = APP_ITENS.filter(i => !f || i.name.toLowerCase().includes(f)).map(i => i.isDirectory
        ? `<div class=row style="cursor:pointer" onclick="navegarApps(${q(i.path)})"><span>📁 ${esc(i.name)}</span></div>`
        : i.isExecutable
            ? `<div class="row ${APP_SEL && APP_SEL.exe === i.path ? 'sel' : ''}" style="cursor:pointer" onclick="escolherExecutavel(${q(i.path)})"><span>⚙️ ${esc(i.name)}</span><span class=mu>${APP_SEL && APP_SEL.exe === i.path ? 'selecionado' : 'selecionar'}</span></div>`
            : `<div class=row><span class=mu>📄 ${esc(i.name)}</span></div>`).join('');
    lista.innerHTML = voltar + (itens || '<div class=mu style="padding:12px 4px;">Nada por aqui.</div>');
}

function rodapeApp(nomeSug = '') {
    const conf = $('#app-confirm'); if (!conf) return;
    const ed = !!APP_EDIT;
    const portaAtual = ($('#apPorta') || {}).value || (ed ? APP_EDIT.porta : 3000);
    conf.innerHTML = `
        <div class=mu style="word-break:break-all;">Arquivo: ${APP_SEL ? esc(APP_SEL.exe) : 'nenhum selecionado'}</div>
        ${ed ? '<div class=mu>Escolha outro arquivo na lista para trocar, ou altere só a porta.</div>' : ''}
        <div style="display:flex;gap:8px;align-items:center;margin-top:8px;">
            <input id="apNome" value="${esc(ed ? APP_EDIT.nome : nomeSug)}" placeholder="Nome (minúsculas, números e hífen)" style="margin:0;flex:1;" ${ed ? 'disabled' : ''}>
            <input id="apPorta" type="number" value="${esc(portaAtual)}" placeholder="Porta" style="margin:0;width:100px;">
            <button class="btn p" style="margin:0;white-space:nowrap;" onclick="${ed ? 'salvarProjeto()' : 'confirmarApp()'}">${ed ? 'Salvar' : 'Adicionar e iniciar'}</button>
        </div>
        <div id="ap-erro" style="color:var(--rd);min-height:20px;margin-top:6px;"></div>`;
    conf.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => e.key === 'Enter' && (ed ? salvarProjeto() : confirmarApp())));
}

function escolherExecutavel(exe) {
    const partes = exe.split('/'), arq = partes.pop();
    const pasta = partes.join('/') || '/';
    const solto = pasta === '/';           // arquivo direto na raiz do disco
    const bruto = solto ? arq.replace(/\.[^.]+$/, '') : partes[partes.length - 1];
    const nome = bruto.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
    APP_SEL = { pasta, exe };
    listarApps();
    rodapeApp(nome);
}

function confirmarApp() {
    if (APP_SEL) adicionarAppAuto(APP_SEL.pasta, $('#apNome').value, APP_SEL.exe, $('#apPorta').value);
}

async function editarProjeto(nome) {
    try {
        const p = (await api('/api/projetos')).find(x => x.nome === nome);
        if (!p) return alert('Projeto não encontrado.');
        abrirSelectorApps(p);
    } catch (e) { if (e) alert(e.message); }
}

async function salvarProjeto() {
    const erro = $('#ap-erro');
    try {
        const porta = Number($('#apPorta').value);
        if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Error('Informe uma porta entre 1 e 65535.');
        await salvarNome(`/api/projetos/${encodeURIComponent(APP_EDIT.nome)}/nome`);
        await salvarIcone(`/api/projetos/${encodeURIComponent(APP_EDIT.nome)}/icone`);
        await api(`/api/projetos/${encodeURIComponent(APP_EDIT.nome)}`, {
            method: 'PUT',
            body: JSON.stringify({ porta, arquivo: APP_SEL ? APP_SEL.exe : null })
        });
        fecharSelectorApps();
        render();
    } catch (e) { if (e && erro) erro.textContent = e.message; }
}

async function adicionarAppAuto(pasta, nome, executavel, porta = 3000) {
    const erro = $('#ap-erro');
    try {
        if (!pasta) throw new Error('Selecione a pasta do app.');
        const exe = String(executavel || (pasta.replace(/\/$/, '') + '/server.js'));
        const comando = /\.exe$/i.test(exe) ? `"${exe}"` : `node "${exe}"`;
        await api('/api/projetos/auto', {
            method: 'POST',
            body: JSON.stringify({ nome, pasta, porta: Number(porta) || 3000, comando, arquivo: exe })
        });
        fecharSelectorApps();
        render();
    } catch (e) {
        if (e && erro) erro.textContent = e.message;
    }
}

// ---- processos ----
let PROCS = [], PROC_SELF = 0, PROC_SIS = null;
// ordenacao, agrupamento, pausa, quantas linhas mostrar e o que esta aberto (detalhes de um processo, grupos)
const PROC_VISTA = { ord: 'cpu', inv: false, agrupar: false, pausado: false, limite: 200, aberto: null, grupos: new Set() };
try { PROC_VISTA.agrupar = localStorage.procAgrupar === '1'; } catch { }
// cada coluna tem a sua ordem natural: CPU e memoria do maior para o menor, o resto em ordem alfabetica/crescente
const PROC_ORD = {
    cpu: (a, b) => b.cpu - a.cpu, mem: (a, b) => b.mem - a.mem, pid: (a, b) => a.pid - b.pid,
    nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'), usuario: (a, b) => a.usuario.localeCompare(b.usuario, 'pt-BR'),
};

async function carregarProc() {
    if (aba !== 'processos') return;
    try {
        const j = await api('/api/processos');
        PROCS = j.lista; PROC_SELF = j.self; PROC_SIS = j.sistema || null;
        listarProc(); resumoProc();
    } catch (e) {
        const t = $('#proc-t');
        if (e && t) t.innerHTML = `<tr><td colspan="6" class="mu">${esc(e.message)}</td></tr>`;
    }
}

// cartoes do topo: quantos processos, CPU e memoria do servidor
function resumoProc() {
    const el = $('#proc-resumo'); if (!el) return;
    const s = PROC_SIS || {}, cpu = s.cpu, usada = s.memTotal ? s.memTotal - s.memLivre : PROCS.reduce((t, p) => t + p.mem, 0), pm = s.memTotal ? usada / s.memTotal * 100 : null;
    const cartao = (rot, val, sub, pct) => `<div class="proc-stat${pct >= 90 ? ' cheio' : ''}"><span class="proc-stat-rot">${rot}</span><b>${val}</b>${pct != null ? `<span class="arq-uso"><i style="width:${Math.min(100, pct).toFixed(0)}%"></i></span>` : ''}<small>${sub}</small></div>`;
    el.innerHTML = cartao('Processos', PROCS.length, `${new Set(PROCS.map(p => p.nome.toLowerCase())).size} programas`)
        + cartao('CPU', cpu == null ? '—' : `${cpu.toFixed(0)}%`, s.nucleos ? `${s.nucleos} núcleos lógicos` : 'uso total', cpu)
        + cartao('Memória', pm == null ? tamMB(usada) : `${pm.toFixed(0)}%`, s.memTotal ? `${tamMB(usada)} de ${tamMB(s.memTotal)}` : 'usada pelos processos', pm);
    const v = $('#proc-vivo');
    if (v) v.innerHTML = PROC_VISTA.pausado ? '<i class="pulso parado"></i> atualização pausada' : `<i class="pulso"></i> ao vivo · ${new Date().toLocaleTimeString('pt-BR')}`;
}

function ordenarProc(k, nova) {
    PROC_VISTA.inv = PROC_VISTA.ord === k && !nova ? !PROC_VISTA.inv : false;
    PROC_VISTA.ord = k;
    const s = $('#proc-o'); if (s) s.value = k;
    listarProc();
}
function agruparProc(v) { PROC_VISTA.agrupar = v; PROC_VISTA.limite = 200; try { localStorage.procAgrupar = v ? '1' : '0'; } catch { } listarProc(); }
function pausarProc() {
    PROC_VISTA.pausado = !PROC_VISTA.pausado;
    const b = $('#proc-pausa'); if (b) { b.textContent = PROC_VISTA.pausado ? '▶' : '⏸'; b.title = `${PROC_VISTA.pausado ? 'Continuar' : 'Pausar'} a atualização automática`; b.classList.toggle('on', PROC_VISTA.pausado); }
    if (PROC_VISTA.pausado) resumoProc(); else carregarProc();
}
function abrirProc(pid) {
    PROC_VISTA.aberto = PROC_VISTA.aberto === pid ? null : pid;
    // agrupado: abre o grupo do processo (ex.: veio pelo link de pai/filho) e rola ate ele
    const p = PROCS.find(x => x.pid === pid);
    if (p && PROC_VISTA.agrupar && PROC_VISTA.aberto) PROC_VISTA.grupos.add(p.nome.toLowerCase());
    listarProc();
    const l = document.querySelector('#proc-t .proc-linha.aberto'); if (l) l.scrollIntoView({ block: 'nearest' });
}
function abrirGrupoProc(k) { PROC_VISTA.grupos.has(k) ? PROC_VISTA.grupos.delete(k) : PROC_VISTA.grupos.add(k); listarProc(); }

// "mapa de calor" como no Gerenciador de Tarefas: quanto mais consome, mais forte a cor da celula
const calorProc = (v, cheio) => v > 0 ? ` style="--calor:${Math.min(1, v / cheio).toFixed(2)}"` : '';
const memPctProc = mb => PROC_SIS && PROC_SIS.memTotal ? mb / PROC_SIS.memTotal * 100 : 0;
// "icone" do processo: a inicial do nome numa cor tirada do proprio nome (o mesmo programa tem sempre a mesma cor)
const avatarProc = n => { let h = 0; for (const c of n.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return `<span class="proc-av" style="--h:${h}" aria-hidden="true">${esc((n.replace(/^[^a-z0-9]+/i, '')[0] || '?').toUpperCase())}</span>`; };
const podeEncerrarProc = p => pode('processos.encerrar') && !p.protegido && p.pid !== PROC_SELF;
const celulasProc = p => `<td class="num proc-pid">${p.grupo ? '<span class="mu">—</span>' : p.pid}</td>
            <td class="num calor"${calorProc(p.cpu, 50)}>${p.cpu.toFixed(1)}%</td>
            <td class="num calor"${calorProc(memPctProc(p.mem), 15)}>${tamMB(p.mem)}</td>
            <td class="proc-usu" title="${esc(p.usuario)}">${esc(p.usuario)}</td>`;
const linhaProc = (p, filho) => {
    const eu = p.pid === PROC_SELF, aberto = PROC_VISTA.aberto === p.pid;
    return `<tr class="proc-linha${aberto ? ' aberto' : ''}${filho ? ' filho' : ''}" onclick="abrirProc(${p.pid})">
            <td class="proc-nome"><div>${avatarProc(p.nome)}<span class="proc-nome-txt"><b>${esc(p.nome)}${eu ? ' <span class="tag">NervOS</span>' : ''}${p.protegido ? ' <span class="tag proc-sis" title="Processo crítico do sistema: não pode ser encerrado">sistema</span>' : ''}</b><small>${esc(p.caminho || ' ')}</small></span></div></td>
            ${celulasProc(p)}
            <td class="acao">${podeEncerrarProc(p) ? `<button class="btn d proc-encerrar" onclick="event.stopPropagation();encerrarProc(${p.pid}, ${q(p.nome)})">Encerrar</button>` : pode('processos.encerrar') ? '<span class="proc-cadeado" title="Protegido: não pode ser encerrado">🔒</span>' : ''}</td>
        </tr>${aberto ? detalheProc(p) : ''}`;
};
// detalhes ao clicar: caminho completo, processo pai e filhos
const detalheProc = p => {
    const pai = PROCS.find(x => x.pid === p.pai), filhos = PROCS.filter(x => x.pai === p.pid);
    return `<tr class="proc-det"><td colspan="6"><div class="proc-det-box">
            <dl class="ficha">
                <dt>Caminho</dt><dd>${esc(p.caminho || '—')}</dd>
                <dt>PID</dt><dd>${p.pid}</dd>
                <dt>Processo pai</dt><dd>${pai ? `<a onclick="abrirProc(${pai.pid})">${esc(pai.nome)}</a> <span class="mu">(PID ${pai.pid})</span>` : p.pai ? `PID ${p.pai}` : '—'}</dd>
                <dt>Processos filhos</dt><dd>${filhos.length ? filhos.slice(0, 6).map(f => `<a onclick="abrirProc(${f.pid})">${esc(f.nome)}</a>`).join(', ') + (filhos.length > 6 ? ` <span class="mu">e mais ${filhos.length - 6}</span>` : '') : '—'}</dd>
                <dt>Usuário</dt><dd>${esc(p.usuario || '—')}</dd>
            </dl>
            ${podeEncerrarProc(p) ? `<div class="acoes"><button class="btn d" onclick="encerrarProc(${p.pid}, ${q(p.nome)})">Encerrar processo</button></div>`
                : p.protegido ? '<p class="mu">Processo crítico do sistema: não pode ser encerrado pelo painel.</p>' : p.pid === PROC_SELF ? '<p class="mu">Este é o próprio NervOS.</p>' : ''}
        </div></td></tr>`;
};

function listarProc() {
    const tb = $('#proc-t'); if (!tb) return;
    const f = ($('#proc-f').value || '').trim().toLowerCase(), { ord, inv, agrupar, limite } = PROC_VISTA;
    const cmp = (a, b) => (inv ? -1 : 1) * PROC_ORD[ord](a, b) || a.pid - b.pid;
    // seta no cabecalho da coluna ordenada (↓ = do maior para o menor)
    const desce = ['cpu', 'mem'].includes(ord) !== inv;
    document.querySelectorAll('#proc th a[data-ord]').forEach(a => { const on = a.dataset.ord === ord; a.classList.toggle('on', on); a.dataset.seta = on ? (desce ? ' ↓' : ' ↑') : ''; });
    const l = PROCS.filter(p => !f || p.nome.toLowerCase().includes(f) || String(p.pid).includes(f) || p.usuario.toLowerCase().includes(f) || p.caminho.toLowerCase().includes(f));
    let linhas;
    if (agrupar) {   // uma linha por programa, com a soma do consumo; clicando, abre as copias
        const g = new Map();
        l.forEach(p => { const k = p.nome.toLowerCase(); if (!g.has(k)) g.set(k, []); g.get(k).push(p); });
        linhas = [...g.entries()].map(([k, ps]) => ps.length === 1 ? ps[0] : {
            grupo: k, nome: ps[0].nome, pid: Math.min(...ps.map(p => p.pid)), cpu: ps.reduce((s, p) => s + p.cpu, 0), mem: ps.reduce((s, p) => s + p.mem, 0),
            usuario: new Set(ps.map(p => p.usuario)).size > 1 ? 'vários' : ps[0].usuario, caminho: ps[0].caminho, itens: ps.sort(cmp)
        }).sort(cmp);
    } else linhas = l.sort(cmp);
    const total = linhas.length;
    tb.innerHTML = linhas.slice(0, limite).map(p => {
        if (!p.grupo) return linhaProc(p);
        const aberto = PROC_VISTA.grupos.has(p.grupo);
        return `<tr class="proc-linha proc-grupo${aberto ? ' aberto' : ''}" onclick="abrirGrupoProc(${q(p.grupo)})" title="${aberto ? 'Esconder' : 'Mostrar'} as ${p.itens.length} cópias">
            <td class="proc-nome"><div><span class="proc-seta" aria-hidden="true">${aberto ? '▾' : '▸'}</span>${avatarProc(p.nome)}<span class="proc-nome-txt"><b>${esc(p.nome)} <span class="proc-qtd">${p.itens.length}</span></b><small>${esc(p.caminho || ' ')}</small></span></div></td>
            ${celulasProc(p)}<td class="acao"></td>
        </tr>${aberto ? p.itens.map(x => linhaProc(x, true)).join('') : ''}`;
    }).join('') + (total > limite ? `<tr class="proc-mais"><td colspan="6"><button class="btn" onclick="PROC_VISTA.limite += 200; listarProc()">Mostrar mais (${total - limite} restantes)</button></td></tr>` : '')
        || `<tr><td colspan="6" class="mu proc-vazio">${f ? 'Nenhum processo encontrado para essa busca.' : 'Nenhum processo.'}</td></tr>`;
    const n = $('#proc-n');
    if (n) n.textContent = `${l.length} processo${l.length === 1 ? '' : 's'}${f ? ` encontrado${l.length === 1 ? '' : 's'}` : ''}${agrupar ? ` · ${total} programa${total === 1 ? '' : 's'}` : ''}`;
}

function encerrarProc(pid, nome) {
    const aviso = /^node(\.exe)?$/i.test(nome)
        ? '<p style="color:var(--or);">Atenção: pode ser o NervOS ou um dos seus projetos.</p>' : '';
    modalConfirmar('Encerrar processo', `
        <p>Encerrar <b>${esc(nome)}</b> (PID ${pid})?</p>
        <p class="mu">O programa é finalizado na hora e dados não salvos serão perdidos.</p>
        ${aviso}
        <label class="check"><input id="proc-arv" type="checkbox"> Encerrar também os processos filhos</label>`, 'Encerrar', async () => {
        await api(`/api/processos/${pid}/encerrar`, { method: 'POST', body: JSON.stringify({ arvore: $('#proc-arv').checked }) });
        if (PROC_VISTA.aberto === pid) PROC_VISTA.aberto = null;
        carregarProc();
    });
}

// ---- modal de confirmação / formulário (substitui o confirm() do navegador) ----
function fecharConfirmar() {
    const m = document.getElementById('confirm-modal');
    if (m) { m.remove(); if (m.aoFechar) m.aoFechar(); }   // aoFechar: quem espera a resposta fica sabendo que foi cancelado
}

function modalConfirmar(titulo, corpo, rotulo, acao, classe = 'modal-sm') {
    fecharConfirmar();
    const bg = document.createElement('div');
    bg.id = 'confirm-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharConfirmar(); });
    bg.innerHTML = `
        <div class="modal ${classe}" role="alertdialog" aria-modal="true">
            <div class="modal-h"><h3>${esc(titulo)}</h3></div>
            <div class="modal-b">${corpo}<div id="cf-erro" style="color:var(--rd);min-height:20px;"></div></div>
            <div class="modal-f" style="display:flex;justify-content:flex-end;gap:8px;">
                <button class="btn" style="margin:0;" onclick="fecharConfirmar()">${rotulo ? 'Cancelar' : 'Fechar'}</button>
                ${rotulo ? `<button class="btn p" id="cf-ok" style="margin:0;">${esc(rotulo)}</button>` : ''}
            </div>
        </div>`;
    document.body.appendChild(bg);
    const ok = $('#cf-ok') || { click() { }, focus() { } };
    ok.onclick = async () => {
        ok.disabled = true;
        try { await acao(); fecharConfirmar(); }
        catch (err) { if (err) $('#cf-erro').textContent = err.message; ok.disabled = false; }
    };
    // em formularios: Enter num campo de texto confirma, e o foco vai para o primeiro campo
    // (campos com data-livre tem acao propria e ficam fora disso)
    const campos = bg.querySelectorAll('.modal-b input:not([type=checkbox]):not([disabled]):not([data-livre])');
    campos.forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); }));
    (campos[0] || ok).focus();
}

function acaoProjeto(nome, acao) {
    return comCarregando('p:' + nome, acao, () => api(`/api/projetos/${encodeURIComponent(nome)}/${acao === 'stop' ? 'stop' : 'restart'}`, { method: 'POST' }));
}

function removerProjeto(nome) {
    modalConfirmar('Remover projeto', `<p>Remover <b>${esc(nome)}</b> do NervOS?</p><p class="mu">O processo será parado, mas os arquivos do projeto NÃO são apagados. Depois você pode adicioná-lo de novo.</p>`, 'Remover', async () => {
        await api(`/api/projetos/${encodeURIComponent(nome)}`, { method: 'DELETE' });
        render();
    });
}

function logsProjeto(nome) {
    modalLogs(nome, () => api(`/api/projetos/${encodeURIComponent(nome)}/logs`), `/api/projetos/${encodeURIComponent(nome)}/logs/ao-vivo`);
}

// ---- usuários e perfis ----
let PERFIS = [], USUARIOS = [], CAT_PERM = null;   // carregados pela aba Usuarios
const catalogoPerm = async () => CAT_PERM || (CAT_PERM = await api('/api/permissoes'));

// ---- aba Usuarios: cartoes de usuarios e de perfis ----
const USR_VISTA = { aba: 'usuarios', q: '', filtro: 'todos' };
const matizNome = n => { let h = 0; for (const c of String(n).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const inicialNome = n => esc((String(n).replace(/^[^a-z0-9]+/i, '')[0] || '?').toUpperCase());
const nomePerfilUsr = id => (PERFIS.find(p => p.id === id) || {}).nome || `${id} (removido)`;
const FILTROS_USR = { todos: ['Todos', () => true], ativos: ['Ativos', u => u.ativo], conectados: ['Conectados', u => u.sessoes > 0], desativados: ['Desativados', u => !u.ativo] };
// funcao (e nao constante): o svgTar e declarado mais abaixo no arquivo
const svgPerfil = () => svgTar('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>');

function abaUsr(a) { USR_VISTA.aba = a; desenharUsr(); }
function filtroUsr(f) { USR_VISTA.filtro = f; desenharUsr(); }
// "Usuários" de um perfil: mostra a lista de usuarios ja filtrada por ele
function membrosPerfil(nome) {
    Object.assign(USR_VISTA, { aba: 'usuarios', q: nome, filtro: 'todos' });
    const i = $('#usr-q'); if (i) i.value = nome;
    desenharUsr();
}

const cartaoUsuario = u => {
    const eu = u.usuario === ME.usuario, on = u.sessoes > 0, p = PERFIS.find(x => x.id === u.perfil);
    const terminal = (u.permissoesExtra || []).includes('sistema.terminal');
    const tags = (u.trocarSenha ? '<span class="usr-tag aviso" title="Precisa criar uma senha nova no próximo acesso">🔑 trocar senha</span>' : '')
        + (terminal ? `<span class="usr-tag perigo" title="Pode abrir o terminal do servidor mesmo sem ser administrador">⌨ terminal</span>` : '');
    return `<article class="tar-item usr-item${u.ativo ? '' : ' inativo'}${eu ? ' eu' : ''}">
        <div class="tar-cab usr-cab">
            <span class="usr-av${on ? ' on' : ''}" style="--h:${matizNome(u.usuario)}" title="${on ? 'Conectado agora' : 'Desconectado'}">${inicialNome(u.usuario)}</span>
            <div class="usr-nome"><b>${esc(u.usuario)}${eu ? ' <span class="tag">você</span>' : ''}</b>
                <span class="usr-perfil${p && p.sistema ? ' admin' : ''}" style="--h:${matizNome(u.perfil)}">${esc(nomePerfilUsr(u.perfil))}</span></div>
            <span class="usr-estado${u.ativo ? '' : ' off'}">${u.ativo ? 'ativo' : 'desativado'}</span>
        </div>
        <div class="tar-info">
            <div><span class="tar-rot">Último acesso</span>${u.ultimoAcesso ? `<b title="${esc(new Date(u.ultimoAcesso).toLocaleString('pt-BR'))}">${esc(haQuanto(u.ultimoAcesso))}</b><small>${esc(fmtHora(u.ultimoAcesso, true))}</small>` : '<b class="mu">nunca entrou</b>'}</div>
            <div><span class="tar-rot">Aparelhos</span>${on ? `<a class="usr-on" onclick="modalSessoes(${q(u.usuario)})" title="Ver e desconectar os aparelhos"><i></i>${u.sessoes} conectado${u.sessoes === 1 ? '' : 's'}</a>` : '<b class="mu">nenhum</b>'}</div>
        </div>
        ${tags ? `<div class="usr-tags">${tags}</div>` : ''}
        <div class="tar-acoes">
            <button class="btn" onclick="modalUsuario(${q(u.usuario)})">✎ Editar</button>
            ${on ? `<button class="btn" onclick="modalSessoes(${q(u.usuario)})" title="Ver e desconectar os aparelhos">Aparelhos</button>` : ''}
            <span class="tar-esp"></span>
            ${eu ? '' : `<button class="btn ic d" onclick="excluirUsuario(${q(u.usuario)})" title="Excluir usuário" aria-label="Excluir usuário">🗑</button>`}
        </div>
    </article>`;
};

const cartaoPerfil = p => {
    const todas = CAT_PERM ? CAT_PERM.permissoes : [], ids = new Set(p.permissoes);
    const n = p.sistema ? todas.length : p.permissoes.length, perig = todas.filter(x => x.perigosa && (p.sistema || ids.has(x.id))).length;
    const chips = (l, max = 4) => l.slice(0, max).map(x => `<span class="usr-chip">${esc(x)}</span>`).join('') + (l.length > max ? `<span class="usr-chip mais" title="${esc(l.slice(max).join(', '))}">+${l.length - max}</span>` : '');
    const apps = p.sistema || !p.apps ? '<span class="usr-chip todos">todos</span>' : (() => { const l = [...p.apps.containers, ...p.apps.projetos]; return l.length ? chips(l) : '<span class="mu">nenhum</span>'; })();
    const locais = [...p.acesso.discos, ...p.acesso.pastas];
    const arquivos = p.acesso.todos ? '<span class="usr-chip todos">todos os discos</span>' : locais.length ? chips(locais, 3) : '<span class="erro-txt">tudo bloqueado</span>';
    const membros = USUARIOS.filter(u => u.perfil === p.id);
    return `<article class="tar-item usr-item usr-perfil-item${p.sistema ? ' sistema' : ''}" style="--h:${matizNome(p.id)}">
        <div class="tar-cab usr-cab">
            <span class="usr-pic">${svgPerfil()}</span>
            <div class="usr-nome"><b>${esc(p.nome)}${p.sistema ? ' <span class="tag">fixo</span>' : ''}</b><small title="${esc(p.descricao || '')}">${esc(p.descricao || 'Sem descrição')}</small></div>
        </div>
        <div class="usr-perms">
            <div class="usr-perms-top"><span><b>${n}</b> de ${todas.length} permissões</span>${perig ? `<span class="usr-tag perigo" title="Permissões sensíveis: dão controle amplo do servidor">⚠ ${perig} sensíve${perig === 1 ? 'l' : 'is'}</span>` : ''}</div>
            <span class="arq-uso"><i style="width:${todas.length ? (n / todas.length * 100).toFixed(0) : 0}%"></i></span>
        </div>
        <dl class="usr-ficha">
            <dt>Apps</dt><dd>${apps}</dd>
            <dt>Arquivos</dt><dd>${arquivos}</dd>
            <dt>Usuários</dt><dd>${p.usuarios ? `<a class="usr-membros" onclick="membrosPerfil(${q(p.nome)})" title="Ver os usuários deste perfil">${membros.slice(0, 5).map(u => `<i style="--h:${matizNome(u.usuario)}" title="${esc(u.usuario)}">${inicialNome(u.usuario)}</i>`).join('')}<span>${p.usuarios} usuário${p.usuarios === 1 ? '' : 's'}</span></a>` : '<span class="mu">ninguém usa</span>'}</dd>
        </dl>
        <div class="tar-acoes">${p.sistema ? '<span class="mu">Sempre tem acesso total.</span>'
            : `<button class="btn" onclick="modalPerfil(${q(p.id)})">✎ Editar permissões</button><span class="tar-esp"></span><button class="btn ic d" onclick="excluirPerfil(${q(p.id)})" title="Excluir perfil" aria-label="Excluir perfil">🗑</button>`}</div>
    </article>`;
};

function desenharUsr() {
    const el = $('#usr-corpo'); if (!el) return;
    const k = USR_VISTA.q.trim().toLowerCase(), perfis = USR_VISTA.aba === 'perfis';
    document.querySelectorAll('#usr .usr-aba').forEach(b => { const on = b.dataset.a === USR_VISTA.aba; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const fs = $('#usr-filtros');
    if (perfis) {
        fs.innerHTML = '';
        const l = PERFIS.filter(p => !k || p.nome.toLowerCase().includes(k) || (p.descricao || '').toLowerCase().includes(k));
        el.innerHTML = l.map(cartaoPerfil).join('') || '<div class="mu tar-nada">Nenhum perfil encontrado.</div>';
        return;
    }
    fs.innerHTML = Object.entries(FILTROS_USR).map(([f, [nome, fn]]) => `<button class="tar-filtro${USR_VISTA.filtro === f ? ' on' : ''}" onclick="filtroUsr('${f}')">${nome} <span>${USUARIOS.filter(fn).length}</span></button>`).join('');
    // voce primeiro, depois os ativos e por nome
    const l = USUARIOS.filter(FILTROS_USR[USR_VISTA.filtro][1])
        .filter(u => !k || u.usuario.toLowerCase().includes(k) || nomePerfilUsr(u.perfil).toLowerCase().includes(k))
        .sort((a, b) => (b.usuario === ME.usuario) - (a.usuario === ME.usuario) || b.ativo - a.ativo || a.usuario.localeCompare(b.usuario, 'pt-BR'));
    el.innerHTML = l.map(cartaoUsuario).join('') || `<div class="mu tar-nada">Nenhum usuário ${k ? 'encontrado para essa busca' : 'aqui'}.</div>`;
}

function modalUsuario(usuario) {
    const u = usuario ? USUARIOS.find(x => x.usuario === usuario) : null;
    if (usuario && !u) return;
    const eu = u && u.usuario === ME.usuario;
    const padrao = (PERFIS.find(p => !p.sistema) || PERFIS[0] || {}).id;
    modalConfirmar(u ? 'Editar usuário: ' + u.usuario : 'Novo usuário', `
        <label class="mu">Usuário</label>
        <input id="us-nome" value="${esc(u ? u.usuario : '')}" ${u ? 'disabled' : ''} placeholder="ex.: joao" autocomplete="off">
        <label class="mu">Perfil</label>
        <select id="us-perfil" class="campo">${PERFIS.map(p => `<option value="${esc(p.id)}" ${(u ? u.perfil : padrao) === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
        <label class="mu">${u ? 'Nova senha (deixe vazio para manter a atual)' : 'Senha inicial (mínimo 6 caracteres)'}</label>
        <input id="us-senha" type="password" autocomplete="new-password">
        ${eu ? '' : `<label class="check"><input id="us-trocar" type="checkbox" checked> ${u ? 'Se trocar a senha: pedir para a pessoa criar a dela no próximo acesso' : 'Pedir para a pessoa criar a própria senha no primeiro acesso'}</label>`}
        <label class="check"><input id="us-ativo" type="checkbox" ${!u || u.ativo ? 'checked' : ''} ${eu ? 'disabled' : ''}> Conta ativa (pode entrar no painel)</label>
        ${ME.perfil && ME.perfil.id === 'admin' ? `<label class="check"><input id="us-terminal" type="checkbox" ${u && (u.permissoesExtra || []).includes('sistema.terminal') ? 'checked' : ''}> Pode abrir o terminal do servidor, mesmo sem ser Administrador <span class="tag" title="Dá controle total do servidor">sensível</span></label>` : ''}
        ${eu ? '<div class="mu">Esta é a sua conta: se tirar seu próprio acesso de administrador, você perde esta tela.</div>' : ''}`,
        'Salvar', async () => {
            const corpo = { perfil: $('#us-perfil').value, ativo: $('#us-ativo').checked, trocarSenha: !!($('#us-trocar') || {}).checked };
            if ($('#us-senha').value) corpo.senha = $('#us-senha').value;
            // so o checkbox do terminal e exposto aqui, entao a lista de permissoesExtra tem so esse 1 item hoje
            if (ME.perfil && ME.perfil.id === 'admin') corpo.permissoesExtra = $('#us-terminal').checked ? ['sistema.terminal'] : [];
            if (u) await api('/api/usuarios/' + encodeURIComponent(u.usuario), { method: 'PUT', body: JSON.stringify(corpo) });
            else await api('/api/usuarios', { method: 'POST', body: JSON.stringify({ ...corpo, usuario: $('#us-nome').value, senha: $('#us-senha').value }) });
            if (eu) await atualizarSessao(); else render();
        });
}
function excluirUsuario(usuario) {
    modalConfirmar('Excluir usuário', `<p>Excluir <b>${esc(usuario)}</b>?</p><p class="mu">Ele é desconectado na hora e não consegue mais entrar.</p>`, 'Excluir', async () => {
        await api('/api/usuarios/' + encodeURIComponent(usuario), { method: 'DELETE' });
        render();
    });
}

async function modalPerfil(id) {
    let cat;
    let appsSistema;
    try { [cat, appsSistema] = await Promise.all([api('/api/permissoes'), api('/api/perfis-apps')]); CAT_PERM = cat; } catch (e) { if (e) alert(e.message); return; }   // sempre atual: discos e apps podem ter mudado
    const p = id ? PERFIS.find(x => x.id === id) : { nome: '', descricao: '', permissoes: ['monitor.ver'], acesso: { discos: [], pastas: [] }, apps: null };
    // apps escolhidos que nao existem agora (ex.: container removido) continuam na lista
    const escolhidos = p.apps || { containers: [], projetos: [] };
    const listaApps = tipo => [...new Set([...appsSistema[tipo], ...escolhidos[tipo]])].sort();
    if (!p) return;
    const grupos = {};
    cat.permissoes.forEach(x => (grupos[x.grupo] = grupos[x.grupo] || []).push(x));
    const tem = new Set(p.permissoes);
    modalConfirmar(id ? 'Editar perfil: ' + p.nome : 'Novo perfil', `
        <label class="mu">Nome</label>
        <input id="pf-nome" value="${esc(p.nome)}" maxlength="40" placeholder="ex.: Operador">
        <label class="mu">Descrição</label>
        <input id="pf-desc" value="${esc(p.descricao || '')}" maxlength="120" placeholder="Para que serve este perfil">
        <div class="perm-topo"><b>Permissões</b><span class="mu"><a onclick="marcarPerms(true)">marcar todas</a> · <a onclick="marcarPerms(false)">nenhuma</a></span></div>
        <div class="perm-grid">${Object.entries(grupos).map(([g, l]) => `
            <fieldset class="perm-grupo"><legend>${esc(g)}</legend>${l.map(x => `
                <label class="check"><input type="checkbox" class="perm" value="${esc(x.id)}" ${tem.has(x.id) ? 'checked' : ''}> <span>${esc(x.nome)}${x.perigosa ? ' <span class="tag" title="Dá muito controle sobre o servidor">sensível</span>' : ''}</span></label>`).join('')}
            </fieldset>`).join('')}
        </div>
        <div class="perm-topo"><b>Discos</b><span class="mu">marcado = liberado · desmarcado = bloqueado (vale para Arquivos, Projetos e pastas na Loja)</span></div>
        <div class="discos-perm">${discosDoPerfil(cat.discos, p.acesso.discos).map(d => `
            <label class="check disco-check"><input type="checkbox" class="disco-perm" value="${esc(d.raiz)}" ${d.liberado ? 'checked' : ''}>
                <span><b>💽 ${esc(d.raiz)}</b> ${d.rotulo ? `<span class="mu">${esc(d.rotulo)}</span>` : ''}
                <span class="mu">${d.ausente ? '(desconectado)' : d.total ? `${gb(d.total - d.usado)} livres de ${gb(d.total)}` : ''}</span></span></label>`).join('') || '<span class=mu>Nenhum disco encontrado.</span>'}
        </div>
        <div class="perm-topo"><b>Apps</b><span class="mu">quais containers e apps do sistema este perfil vê e controla (Início, Containers, Projetos, Gráficos e Tarefas)</span></div>
        <label class="check"><input type="radio" name="pf-apps" value="todos" ${p.apps ? '' : 'checked'} onchange="$('#pf-apps-lista').style.display='none'"> Todos os apps</label>
        <label class="check"><input type="radio" name="pf-apps" value="escolhidos" ${p.apps ? 'checked' : ''} onchange="$('#pf-apps-lista').style.display=''"> Só os escolhidos</label>
        <div id="pf-apps-lista" class="apps-perm" style="${p.apps ? '' : 'display:none'}">
            ${[['containers', 'Containers (Docker)'], ['projetos', 'Apps do sistema (Projetos)']].map(([tipo, titulo]) => `
                <fieldset class="perm-grupo"><legend>${titulo}</legend>${listaApps(tipo).map(n => `
                    <label class="check"><input type="checkbox" class="app-perm" data-tipo="${tipo}" value="${esc(n)}" ${escolhidos[tipo].includes(n) ? 'checked' : ''}> ${esc(n)}${appsSistema[tipo].includes(n) ? '' : ' <span class="mu">(não existe mais)</span>'}</label>`).join('') || '<span class="mu">nenhum</span>'}
                </fieldset>`).join('')}
        </div>
        <label class="mu">Pastas específicas em discos bloqueados (opcional, uma por linha)</label>
        <textarea id="pf-pastas" class="ta-sm" spellcheck="false" placeholder="ex.: /srv/compartilhado">${esc(p.acesso.pastas.join('\n'))}</textarea>`,
        'Salvar', async () => {
            const corpo = {
                nome: $('#pf-nome').value,
                descricao: $('#pf-desc').value,
                permissoes: [...document.querySelectorAll('#confirm-modal .perm:checked')].map(i => i.value),
                discos: [...document.querySelectorAll('#confirm-modal .disco-perm:checked')].map(i => i.value),
                apps: document.querySelector('#confirm-modal input[name=pf-apps]:checked').value === 'todos' ? null : {
                    containers: [...document.querySelectorAll('#confirm-modal .app-perm[data-tipo=containers]:checked')].map(i => i.value),
                    projetos: [...document.querySelectorAll('#confirm-modal .app-perm[data-tipo=projetos]:checked')].map(i => i.value)
                },
                pastas: $('#pf-pastas').value.split('\n').map(s => s.trim()).filter(Boolean)
            };
            await api(id ? '/api/perfis/' + encodeURIComponent(id) : '/api/perfis', { method: id ? 'PUT' : 'POST', body: JSON.stringify(corpo) });
            if (ME.perfil && ME.perfil.id === id) await atualizarSessao(); else render();
        }, 'modal-md');
}

// discos do sistema + discos liberados que nao estao conectados agora (ex.: pendrive), para nao sumirem ao salvar
function discosDoPerfil(sistema, liberados) {
    const igual = (a, b) => a.toLowerCase() === b.toLowerCase();
    const l = sistema.map(d => ({ ...d, liberado: liberados.some(x => igual(x, d.raiz)) }));
    liberados.filter(x => !sistema.some(d => igual(d.raiz, x))).forEach(x => l.push({ raiz: x, liberado: true, ausente: true }));
    return l;
}

function marcarPerms(v) { document.querySelectorAll('#confirm-modal .perm').forEach(i => { i.checked = v; }); }

function excluirPerfil(id) {
    const p = PERFIS.find(x => x.id === id) || { nome: id };
    modalConfirmar('Excluir perfil', `<p>Excluir o perfil <b>${esc(p.nome)}</b>?</p>`, 'Excluir', async () => {
        await api('/api/perfis/' + encodeURIComponent(id), { method: 'DELETE' });
        render();
    });
}

function minhaSenha() {
    modalConfirmar('Trocar minha senha', `
        <label class="mu">Senha atual</label><input id="ms-atual" type="password" autocomplete="current-password">
        <label class="mu">Nova senha (mínimo 6 caracteres)</label><input id="ms-nova" type="password" autocomplete="new-password">
        <label class="mu">Repita a nova senha</label><input id="ms-rep" type="password" autocomplete="new-password">`,
        'Trocar senha', async () => {
            if ($('#ms-nova').value !== $('#ms-rep').value) throw new Error('As senhas novas não conferem');
            await api('/api/me/senha', { method: 'POST', body: JSON.stringify({ atual: $('#ms-atual').value, nova: $('#ms-nova').value }) });
            alert('Senha alterada. Outros aparelhos conectados com a sua conta foram desconectados.');
        });
}

// ---- aba Sistema: a maquina (para quem ve o status), a propria conta e o NervOS (reiniciar, porta, inicializacao, backup) ----
const duracao = s => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} dia${d === 1 ? '' : 's'} e ${h} h` : h ? `${h} h e ${m} min` : `${m} min`; };
const ghz = v => v ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' GHz' : '';
const tamCache = b => b ? (b >= 1048576 ? b / 1048576 + ' MB' : b / 1024 + ' KB') : '';
const tamDisco = b => b >= 1e12 ? (b / 1e12).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' TB' : Math.round(b / 1e9) + ' GB';   // como vem escrito no disco
// lista "rotulo: valor" que pula o que nao veio
const ficha = l => `<dl class="ficha">${l.filter(([, v]) => v !== '' && v != null && v !== false).map(([r, v]) => `<dt>${r}</dt><dd>${v === true ? 'sim' : esc(v)}</dd>`).join('')}</dl>`;
// ---- aba Sistema ----
// icones das secoes (tracos de 24x24, desenhados por svgTar na hora de montar a aba)
const ICONES_SIS = {
    servidor: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3"/>',
    ram: '<rect x="2.5" y="7" width="19" height="9" rx="1"/><path d="M6 10v3M10 10v3M14 10v3M18 10v3M5 16v2.5M19 16v2.5"/>',
    gpu: '<rect x="2.5" y="6" width="19" height="11" rx="1.5"/><circle cx="15" cy="11.5" r="3"/><path d="M6 9.5h4M6 13.5h4M5 17v2"/>',
    placa: '<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><rect x="7" y="7" width="5" height="5"/><path d="M15 7h2M15 10h2M7 15.5h10"/>',
    so: '<rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
    disco: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    rede: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    nervos: '<path d="M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7z"/><path d="M12 12 3.5 7M12 12l8.5-5M12 12v9.5"/>',
    energia: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    estado: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4.5H8"/><path d="M12 8v4l3 2"/>',
    backup: '<path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/><path d="M4 17v2.5h16V17"/>',
    conta: '<circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c1.2-4 4.3-6 8-6s6.8 2 8 6"/>',
};
// cor de cada secao (matiz do hsl)
const COR_SIS = { servidor: 0, cpu: 205, ram: 275, gpu: 140, placa: 30, so: 350, disco: 48, rede: 185, nervos: 0, energia: 40, estado: 160, backup: 220, conta: 300 };
const cardSis = (ico, titulo, corpo, extra = '', id = '') => `<div class="card sis-card${extra}"${id ? ` id="${id}"` : ''} style="--h:${COR_SIS[ico] ?? 0}"><div class="sis-titulo"><span class="sis-ico">${svgTar(ICONES_SIS[ico] || '')}</span><h3>${titulo}</h3></div>${corpo}</div>`;
const tabelaSis = (cab, linhas) => linhas.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${linhas.map(l => `<tr>${l.map(x => `<td>${x === '' || x == null ? '<span class="mu">—</span>' : esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
// numeros grandes no alto do cartao: [valor, legenda]; pula os vazios
const specsSis = l => { l = l.filter(([v]) => v !== '' && v != null && v !== false); return l.length ? `<div class="sis-specs">${l.map(([v, r]) => `<div><b>${esc(v)}</b><span>${r}</span></div>`).join('')}</div>` : ''; };
const secaoSis = (id, titulo, sub) => `<div class="sis-secao sis-larga" id="${id}"><h3>${titulo}</h3><span class="mu">${sub}</span></div>`;
function irSecaoSis(id) { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

function desenharMaquina(m) {
    const el = $('#sis-maquina'); if (!el) return;
    if (!m) { el.innerHTML = cardSis('servidor', 'Esta máquina', '<div class="mu"><span class="giro"></span> Lendo as peças do servidor… (no Windows a primeira leitura leva alguns segundos)</div>', ' sis-larga'); return; }
    const c = m.cpu || {}, r = m.ram || {}, so = m.so || {}, pc = m.computador || {}, pl = m.placa || {}, bi = m.bios || {};
    const gb1 = b => b ? (b / 1073741824).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB' : '';
    const pentes = r.pentes || [], discos = m.discos || [], rede = m.rede || [];
    const modeloPc = [pc.fabricante, pc.modelo].filter(Boolean).join(' ');
    const bits = /64/.test(so.arq || '') ? '64 bits' : so.arq;
    const principal = rede.find(n => n.principal && n.ativa) || rede.find(n => n.ativa && !n.virtual) || rede.find(n => n.ativa);
    const totalDiscos = discos.reduce((s, d) => s + (d.tamanho || 0), 0);
    const tile = (alvo, rot, val, sub) => `<button class="proc-stat sis-tile" onclick="irSecaoSis('${alvo}')"><span class="proc-stat-rot">${rot}</span><b>${esc(val || '—')}</b><small>${esc(sub || '')}</small></button>`;
    const saude = d => ({ Ok: '<span class="sis-ok">saudável</span>', Predicted: '<span class="sis-ruim">falha prevista</span>' })[d.saude] || '';
    el.innerHTML = `
        <div class="card sis-card sis-larga sis-hero" style="--h:0">
            <span class="sis-hero-ico">${svgTar(ICONES_SIS.servidor)}</span>
            <div class="sis-hero-txt">
                <span class="proc-stat-rot">Servidor</span>
                <b class="sis-nome">${esc(m.nome)}</b>
                <span class="mu">${esc([modeloPc, pc.tipo, pc.virtual ? 'máquina virtual' : ''].filter(Boolean).join(' · ')) || '&nbsp;'}</span>
                <div class="sis-chips">${[[so.nome, so.versao].filter(Boolean).join(' '), bits, so.uefi ? 'UEFI' : '', m.node ? 'Node.js ' + m.node : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</div>
            </div>
            <div class="sis-hero-up">
                <span class="proc-stat-rot">Ligado há</span>
                <b>${duracao(m.ligadoHa)}</b>
                <small class="mu">desde ${new Date(Date.now() - m.ligadoHa * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small>
                <button class="btn" onclick="atualizarMaquina(this)" title="Ler as peças de novo (a leitura fica guardada por 10 min)">↻ Atualizar</button>
            </div>
        </div>
        <div class="sis-larga sis-tiles">
            ${tile('sis-cpu', 'Processador', c.threads ? `${c.threads} threads` : c.nome, [c.nucleos && c.nucleos + ' núcleos', c.ghzMax ? 'até ' + ghz(c.ghzMax) : ghz(c.ghz)].filter(Boolean).join(' · '))}
            ${tile('sis-ram', 'Memória', gb1(r.total), pentes[0] && pentes[0].tipo ? `${pentes[0].tipo}${pentes[0].mhz ? ' · ' + pentes[0].mhz + ' MHz' : ''}` : r.swap ? '+ ' + gb1(r.swap) + ' de ' + 'swap' : '')}
            ${tile('sis-disco', 'Armazenamento', totalDiscos ? tamDisco(totalDiscos) : '', `${discos.length} disco${discos.length === 1 ? '' : 's'}`)}
            ${tile('sis-rede', 'Rede', principal ? principal.ip : 'sem conexão', principal ? principal.nome : '')}
        </div>
        ${secaoSis('sis-pecas', 'Peças do servidor', 'Lidas do próprio hardware (a leitura fica guardada por 10 minutos).')}
        ${cardSis('cpu', 'Processador', `<div class="sis-destaque">${esc(c.nome || '—')}</div>` + specsSis([
            [c.nucleos, 'núcleos'], [c.threads, 'threads'], [(c.ghzMax || c.ghz) ? (c.ghzMax || c.ghz).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '', c.ghzMax ? 'GHz máximo' : 'GHz'], [c.cache && c.cache.l3 ? tamCache(c.cache.l3) : '', 'cache L3']
        ]) + ficha([
            ['Tipos de núcleo', c.desempenho && c.eficiencia ? `${c.desempenho} de desempenho + ${c.eficiencia} de eficiência` : ''],
            ['Frequência', [ghz(c.ghz), c.ghzMax && c.ghzMax !== c.ghz ? 'até ' + ghz(c.ghzMax) : ''].filter(Boolean).join(' · ')],
            ['Cache', [c.cache && c.cache.l2 && 'L2 ' + tamCache(c.cache.l2), c.cache && c.cache.l3 && 'L3 ' + tamCache(c.cache.l3)].filter(Boolean).join(' · ')],
            ['Soquete', c.soquete], ['Virtualização', c.virtualizacao === null ? '' : c.virtualizacao ? 'ativada' : 'desativada']
        ]), '', 'sis-cpu')}
        ${cardSis('ram', 'Memória', `<div class="sis-destaque">${gb1(r.total)}${pentes[0] && pentes[0].tipo ? ' ' + esc(pentes[0].tipo) : ''}</div>` + specsSis([
            [gb1(r.total), 'instalada'], [r.swap ? gb1(r.swap) : '', 'swap'],
            [pentes.length || '', pentes.length === 1 ? 'pente' : 'pentes'], [r.slots, 'encaixes'], [pentes[0] && pentes[0].mhz ? pentes[0].mhz : '', 'MHz'], [r.maximo ? gb1(r.maximo) : '', 'máximo da placa']
        ]) + tabelaSis(['Encaixe', 'Tamanho', 'Tipo', 'MHz', 'Fabricante', 'Modelo'], pentes.map(p => [p.local, gb1(p.tamanho), p.tipo, p.mhz || '', p.fabricante, p.modelo]))
            + (pentes.length ? '' : '<div class="mu sis-nota">Os detalhes de cada pente só aparecem com o NervOS rodando como root.</div>'), ' sis-dupla', 'sis-ram')}
        ${cardSis('gpu', 'Placa de vídeo', ((m.gpus || []).map(g => `<div class="sis-destaque">${esc(g.nome)}</div>` + ficha([['Fabricante', g.fabricante], ['Memória de vídeo', g.vram ? gb1(g.vram * 1048576) : ''], ['Driver', g.driver]])).join('') || '<div class="mu">Nenhuma encontrada.</div>')
            + ((m.telas || []).length ? `<div class="sec">Telas</div>` + ficha(m.telas.map((t, i) => [t.nome || 'Tela ' + (i + 1), `${t.resolucao}${t.hz ? ' · ' + t.hz + ' Hz' : ''}${t.principal && m.telas.length > 1 ? ' · principal' : ''}`])) : ''))}
        ${cardSis('placa', 'Placa-mãe', `<div class="sis-destaque">${esc([pl.fabricante, pl.modelo].filter(Boolean).join(' ') || '—')}</div>` + ficha([
            ['Versão', pl.versao], ['BIOS', [bi.fabricante, bi.versao].filter(Boolean).join(' · ')], ['Data da BIOS', bi.data], ['Modo de boot', so.uefi === null || so.uefi === undefined ? '' : so.uefi ? 'UEFI' : 'Legado (BIOS)']
        ]))}
        ${cardSis('so', 'Sistema operacional', `<div class="sis-destaque">${esc(so.nome || '—')}</div>` + ficha([
            ['Versão', so.versao], ['Build', so.build], ['Kernel', so.kernel], ['Arquitetura', bits], ['Node.js', m.node]
        ]))}
        ${cardSis('disco', 'Armazenamento', discos.length ? `<div class="sis-lista">${discos.map(d => `
            <div class="sis-linha">
                <span class="sis-linha-ico">${svgTar(ICONES_SIS.disco)}</span>
                <div class="sis-linha-txt"><b title="${esc(d.nome)}">${esc(d.nome)}</b><span class="mu">${esc([d.tipo, d.interface].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ') || 'disco')}</span></div>
                ${saude(d)}<b class="sis-linha-val">${tamDisco(d.tamanho)}</b>
            </div>`).join('')}</div>` : '<div class="mu">Nenhum disco informado.</div>', ' sis-dupla', 'sis-disco')}
        ${cardSis('rede', 'Rede', rede.length ? `<div class="sis-lista">${rede.map(n => `
            <div class="sis-linha${n.ativa ? '' : ' off'}">
                <span class="sis-bola${n.ativa ? ' on' : ''}" title="${n.ativa ? 'conectada' : 'desconectada'}"></span>
                <div class="sis-linha-txt"><b>${esc(n.nome)}${n.principal ? ' <span class="tag">principal</span>' : ''}${n.virtual ? ' <span class="tag">virtual</span>' : ''}</b><span class="mu">${n.ativa ? 'conectada' : 'desconectada'}${n.mbps ? ' · ' + (n.mbps >= 1000 ? n.mbps / 1000 + ' Gbps' : n.mbps + ' Mbps') : ''}</span></div>
                <code class="sis-ip">${esc(n.ip || '—')}</code>
            </div>`).join('')}</div>` : '<div class="mu">Nenhuma placa de rede ativa.</div>', ' sis-dupla', 'sis-rede')}`;
}
async function atualizarMaquina(b) {
    b.disabled = true; b.textContent = 'Lendo…';
    try { desenharMaquina(await api('/api/sistema/maquina?atualizar=1')); } catch (e) { if (e) alert(e.message); b.disabled = false; b.textContent = '↻ Atualizar'; }
}
// as acoes da aba (porta, inicializacao) mostram o erro na propria pagina
const erroSis = e => { if (!e) return; const el = $('#sis-erro'); if (el) { el.textContent = e.message; el.scrollIntoView({ block: 'nearest' }); } else alert(e.message); };

// escolha da interface (fica em Minha conta: todos veem; vale so para este navegador)
function opcoesInterface() {
    const ops = [['nova', 'Nerv', 'Visual de central de comando, com telemetria ao lado. É a padrão.'], ['classica', 'Clássica', 'A interface anterior, mais simples.']];
    return `<div class="sis-interface">
            <span class="proc-stat-rot">Interface</span>
            <div class="sis-interface-ops" role="group" aria-label="Interface">${ops.map(([k, n, d]) => k === INTERFACE_ATUAL
                ? `<button class="atual" aria-pressed="true" title="Você está usando esta interface"><b>${n}<small>em uso</small></b><span>${d}</span></button>`
                : `<button aria-pressed="false" onclick="trocarInterface('${k}')" title="Mudar para a interface ${n.toLowerCase()}"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
            <span class="mu">A escolha fica guardada só neste navegador; os outros computadores e celulares lembram a deles.</span>
            ${opcoesTema()}
        </div>`;
}
// tema de cores da Nerv (so aparece nela: o nova.js e quem aplica)
function opcoesTema() {
    if (INTERFACE_ATUAL !== 'nova' || !window.NV || !NV.temas) return '';
    const atual = NV.temaAtual();
    return `<span class="proc-stat-rot">Tema da Nerv</span>
            <div class="sis-interface-ops sis-temas" role="group" aria-label="Tema da Nerv">${Object.entries(NV.temas).map(([k, t]) =>
                `<button data-tema="${k}" class="${k === atual ? 'atual' : ''}" aria-pressed="${k === atual}" onclick="escolherTema('${k}')"><b><i class="sis-tema-cor"></i>${esc(t.nome)}<small>em uso</small></b><span>${esc(t.desc)}</span></button>`).join('')}</div>`;
}
function escolherTema(k) {
    k = NV.tema(k);
    document.querySelectorAll('.sis-temas button').forEach(b => { const on = b.dataset.tema === k; b.classList.toggle('atual', on); b.setAttribute('aria-pressed', String(on)); });
}

async function abaSistema() {
    const conta = cardSis('conta', 'Minha conta', `
        <div class="sis-conta">
            <span class="usr-av" style="--h:${matizNome(ME.usuario)}">${inicialNome(ME.usuario)}</span>
            <div class="usr-nome"><b>${esc(ME.usuario)}</b><span class="usr-perfil${ME.perfil && ME.perfil.id === 'admin' ? ' admin' : ''}" style="--h:${matizNome(ME.perfil ? ME.perfil.id : '')}">${esc(ME.perfil ? ME.perfil.nome : 'sem perfil')}</span></div>
        </div>
        <div class="acoes"><button class="btn" onclick="minhaSenha()">🔑 Trocar minha senha</button><button class="btn" onclick="modalSessoes()">Aparelhos conectados</button></div>
        ${opcoesInterface()}`, '', 'sis-conta');
    const verMaquina = pode('monitor.ver'), gerencia = pode('sistema.gerenciar');
    // atalhos para as secoes: so quando a pagina tem mais de uma
    const nav = [verMaquina && ['sis-maquina', 'Visão geral'], verMaquina && ['sis-pecas', 'Peças'], gerencia && ['sis-sec-nervos', 'NervOS'], ['sis-conta', 'Minha conta']].filter(Boolean);
    $('#m').innerHTML = `<div class="sis-grid">
        ${nav.length > 1 ? `<div class="sis-nav" role="navigation" aria-label="Seções da aba Sistema">${nav.map(([id, n]) => `<button onclick="irSecaoSis('${id}')">${n}</button>`).join('')}</div>` : ''}
        ${verMaquina ? '<div id="sis-maquina" class="sis-sub"></div>' : ''}<div id="sis-nervos" class="sis-sub">${conta}</div></div>`;
    if (verMaquina) { desenharMaquina(null); api('/api/sistema/maquina').then(m => { if (aba === 'sistema') desenharMaquina(m); }, e => { const el = $('#sis-maquina'); if (e && el) el.innerHTML = cardSis('servidor', 'Esta máquina', `<div class="mu">${esc(e.message)}</div>`, ' sis-larga'); }); }
    if (!gerencia) return;
    const [s] = await Promise.all([api('/api/sistema'), statusDocker(true)]);
    if (aba !== 'sistema') return;
    const dk = !DOCKER ? '<span class="mu">não foi possível verificar</span>'
        : DOCKER.rodando ? `<span class="status-pill" style="margin:0;">rodando</span> <span class="mu">${esc(DOCKER.versao || '')}</span>`
        : DOCKER.abrindo ? '<span class="mu">abrindo…</span>'
        : !DOCKER.instalado ? `<span class="status-pill offline" style="margin:0;">não instalado</span> <a class="link" href="${esc(DOCKER.download)}" target="_blank" rel="noopener">baixar</a>`
        : `<span class="status-pill offline" style="margin:0;">${DOCKER.semPermissao ? 'sem permissão' : 'parado'}</span>${DOCKER.podeAbrir ? ' <button class="btn" style="margin:0 0 0 8px;" onclick="abrirDocker(this)">Abrir</button>' : ''}`;
    const MODOS = { 'iniciar.sh': 'iniciar.sh (reabre sozinho)', pm2: 'pm2 (reabre sozinho)', direto: 'node direto (reabre em segundo plano)' };
    const sim = v => v === null ? '<span class="mu">não foi possível verificar</span>' : v ? '<span class="status-pill" style="margin:0;">sim</span>' : '<span class="status-pill offline" style="margin:0;">não</span>';
    const lista = l => l.length ? `<div class="sis-estados">${l.map(x => `<span class="sis-estado${x.ligado ? ' on' : ''}" title="${x.ligado ? 'Liga quando o servidor ligar' : 'Fica desligado'}"><i></i>${esc(x.nome)}</span>`).join('')}</div>` : '<span class="mu">nenhum</span>';
    const aberto = Math.max(0, (Date.now() - new Date(s.iniciadoEm)) / 1000);
    // inicializacao do NervOS: chave liga/desliga (null = nao deu para verificar)
    const chaveIni = !s.linux ? '<span class="mu">só no Linux</span>'
        : s.iniciaComWindows === null ? sim(null)
        : `<label class="chave" title="${s.iniciaComWindows ? 'Desativar' : 'Ativar'}"><input type="checkbox" ${s.iniciaComWindows ? 'checked' : ''} onchange="this.disabled=true;alternarInicializacao(this.checked)" aria-label="NervOS abre com o sistema (Linux)"><i></i></label>`;
    $('#sis-nervos').innerHTML = secaoSis('sis-sec-nervos', 'NervOS', 'O painel em si: reiniciar, porta, o que abre sozinho e backup.')
        + cardSis('nervos', 'NervOS', `
        <div class="sis-vivo"><span class="pulso"></span><b>Rodando</b><span class="mu">desde ${new Date(s.iniciadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
        ${specsSis([[s.porta, 'porta'], [duracao(aberto), 'no ar'], [s.maquina, 'máquina']])}
        <div class="sis-pares sis-pares-linha">
            <span class="mu">Rodando via</span><span>${esc(MODOS[s.modo] || s.modo)}</span>
            <span class="mu">Docker</span><span>${dk}</span>
        </div>
        <div class="acoes">
            <button class="btn p" onclick="this.disabled=true;reiniciarNervos().catch(e=>{this.disabled=false;erroSis(e);})">↻ Reiniciar NervOS</button>
            <button class="btn d" ${s.modo === 'pm2' ? 'disabled title="Rodando pelo pm2: use &quot;pm2 stop&quot; no servidor"' : `onclick="confirmarPararNervos(${!!s.iniciaComWindows})"`}>⏻ Parar NervOS</button>
        </div>
        <p class="mu sis-nota">Reiniciar recarrega o código do NervOS sem deslogar ninguém. Os apps do sistema (aba Projetos) reiniciam junto; os containers Docker não são afetados.</p>
        <div class="sis-porta">
            <div><b>Porta do painel</b><span class="mu">atual: ${s.porta} (${esc(s.portaOrigem)})</span></div>
            <div class="sis-porta-campo">
                <input id="sis-porta" type="number" min="1" max="65535" value="${s.porta}" onkeydown="if(event.key==='Enter')mudarPorta()" aria-label="Porta nova">
                <button class="btn" onclick="mudarPorta()">Mudar porta</button>
                ${s.porta !== s.portaPadrao ? `<button class="btn" onclick="mudarPorta(true)">Voltar para ${s.portaPadrao}</button>` : ''}
            </div>
            <span class="mu">O NervOS reinicia na porta nova e esta página vai junto. Atualize favoritos e atalhos para o novo endereço.</span>
        </div>
        <div id="sis-erro" role="alert"></div>`, ' sis-dupla')
        + cardSis('energia', 'Quando o servidor ligar', `
            <div class="sis-opcao"><div><b>NervOS abre com o sistema (Linux)</b><span class="mu">Abre o painel sozinho depois de reiniciar o servidor.</span></div>${chaveIni}</div>
            <div class="sis-opcao"><div><b>Docker abre com o sistema</b><span class="mu">Sem ele os containers não voltam.</span>${s.dockerIniciaSozinho === false ? `<span> <span class="mu">configure seu serviço docker</span></span>` : ''}</div>${sim(s.dockerIniciaSozinho)}</div>`)
        + cardSis('estado', 'Estado lembrado', `<div class="mu sis-nota">O que você deixou ligado volta ligado; o que deixou desligado continua desligado.</div>
            <div class="sis-rot">Apps do sistema</div>${lista(s.apps)}
            <div class="sis-rot">Containers (alterados pelo NervOS)</div>${lista(s.containers)}`)
        + (ME.perfil && ME.perfil.id === 'admin' ? cardSis('backup', 'Configuração do NervOS', `
            <div class="mu sis-nota">Usuários, perfis, projetos, bibliotecas, tarefas e ajustes num arquivo só. Use para migrar de máquina ou depois de formatar.</div>
            <div class="sis-backup">
                <button class="btn" onclick="baixarConfiguracao()"><b>⬇ Baixar backup</b><span class="mu">um arquivo .json com a configuração</span></button>
                <label class="btn" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}"><b>⬆ Restaurar</b><span class="mu">de um arquivo de backup…</span><input type="file" accept=".json,application/json" hidden onchange="restaurarConfiguracao(this)"></label>
            </div>
            <div class="mu sis-nota">O arquivo tem os hashes das senhas: guarde em lugar seguro. Não leva as sessões, os gráficos nem o registro de atividades.</div>`) : '')
        + conta;
}
// chamado depois de mudar algo (ex.: abrir o Docker): redesenha a aba se ela estiver aberta
function irSistema() { fecharConfirmar(); if (aba === 'sistema') render(); else ir('sistema'); }

// ---- backup / restauracao da configuracao (so o perfil Administrador) ----
function baixarConfiguracao() {
    location.href = '/api/sistema/configuracao?token=' + encodeURIComponent(T);
}
async function restaurarConfiguracao(input) {
    const arq = input.files && input.files[0]; input.value = '';
    if (!arq) return;
    let p;
    try { p = JSON.parse((await arq.text()).replace(/^﻿/, '')); } catch { return alert('Esse arquivo não é um JSON válido.'); }
    if (!p || p.nervos !== 'configuracao' || !p.arquivos) return alert('Esse arquivo não é um backup de configuração do NervOS.');
    const arquivos = Object.keys(p.arquivos), bibs = Object.keys(p.bibliotecas || {});
    const usuarios = p.arquivos['usuarios.json'] && Array.isArray(p.arquivos['usuarios.json'].usuarios) ? p.arquivos['usuarios.json'].usuarios.length : null;
    modalConfirmar('Restaurar configuração', `
        <p>Backup de <b>${esc(p.maquina || '?')}</b> feito em <b>${p.criadoEm ? esc(new Date(p.criadoEm).toLocaleString('pt-BR')) : '?'}</b>.</p>
        <div class="mu">Arquivos: ${arquivos.map(esc).join(', ') || 'nenhum'}${bibs.length ? ` · ${bibs.length} biblioteca(s) local(is)` : ''}${usuarios !== null ? ` · ${usuarios} usuário(s)` : ''}</div>
        <p class="mu">O que existe hoje é substituído (antes, uma cópia vai para a pasta <code>backup-AAAA-MM-DD…</code> do NervOS) e o NervOS reinicia.
        Se a sua conta não existir no backup, você precisará entrar com uma conta dele. Caminhos de projetos e pastas precisam existir nesta máquina.</p>`,
        'Restaurar e reiniciar', async () => {
            const antes = (await api('/api/sistema')).iniciadoEm;
            const r = await api('/api/sistema/configuracao', { method: 'POST', body: JSON.stringify(p) });
            if (r.porta && r.porta !== Number(location.port || (location.protocol === 'https:' ? 443 : 80))) esperarNervos(`Restaurando… o NervOS volta na porta ${r.porta}`, null, r.porta);
            else esperarNervos('Restaurando a configuração…', antes);
        });
}

// ---- aparelhos conectados (sessoes): os meus, ou de outro usuario na aba Usuarios ----
const aparelho = ua => {
    ua = String(ua || '');
    const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    const so = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone/iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return nav || so ? `${nav || 'Navegador'}${so ? ' no ' + so : ''}` : ua ? ua.slice(0, 40) : 'desconhecido';
};
const quando = t => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

async function modalSessoes(usuario) {
    const meu = !usuario || usuario === ME.usuario;
    const base = meu ? '/api/me/sessoes' : `/api/usuarios/${encodeURIComponent(usuario)}/sessoes`;
    let l;
    try { l = await api(base); } catch (e) { if (e) alert(e.message); return; }
    const outros = l.filter(s => !s.atual).length;
    modalConfirmar(meu ? 'Meus aparelhos conectados' : `Aparelhos de ${usuario}`, `
        <div class="mu" style="margin-bottom:8px;">Cada linha é um navegador com login feito. Encerrar desconecta na hora (a pessoa precisa entrar de novo nele).</div>
        <div class="tabela-wrap"><table class="tabela">
            <thead><tr><th>Aparelho</th><th>IP</th><th>Último acesso</th><th>Entrou em</th><th></th></tr></thead>
            <tbody>${l.map(s => `
                <tr>
                    <td title="${esc(s.agente)}">${esc(aparelho(s.agente))}${s.atual ? ' <span class="tag">este</span>' : ''}</td>
                    <td class="num">${esc(s.ip || '—')}</td>
                    <td class="mu">${quando(s.visto)}</td>
                    <td class="mu">${quando(s.criada)}</td>
                    <td class="acao">${s.atual ? '' : `<button class="btn d" onclick="encerrarSessao(${q(usuario || '')}, ${q(s.id)})">Encerrar</button>`}</td>
                </tr>`).join('') || '<tr><td colspan="5" class="mu">Nenhum aparelho conectado.</td></tr>'}
            </tbody>
        </table></div>`,
        outros ? (meu ? 'Sair de todos os outros aparelhos' : 'Desconectar de todos') : null,
        async () => {
            const r = meu ? await api('/api/me/sessoes/sair-dos-outros', { method: 'POST' }) : await api(base, { method: 'DELETE' });
            alert(`${r.encerradas} aparelho${r.encerradas === 1 ? '' : 's'} desconectado${r.encerradas === 1 ? '' : 's'}.`);
            if (!meu && aba === 'usuarios') render();
        }, 'modal-md');
}
async function encerrarSessao(usuario, id) {
    const meu = !usuario || usuario === ME.usuario;
    try {
        await api(meu ? `/api/me/sessoes/${encodeURIComponent(id)}` : `/api/usuarios/${encodeURIComponent(usuario)}/sessoes/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await modalSessoes(usuario);
        if (!meu && aba === 'usuarios') render();
    } catch (e) { if (e && $('#cf-erro')) $('#cf-erro').textContent = e.message; }
}

async function alternarInicializacao(ligar) {
    try { await api('/api/sistema/inicializacao', { method: 'POST', body: JSON.stringify({ ligar }) }); irSistema(); }
    catch (e) { erroSis(e); }
}

// pede o reinicio e espera o NervOS voltar para recarregar a pagina
async function reiniciarNervos() {
    const antes = (await api('/api/sistema')).iniciadoEm;
    await api('/api/sistema/reiniciar', { method: 'POST' });
    esperarNervos('Reiniciando o NervOS…', antes);
}

// parar e diferente de reiniciar: ninguem consegue religar pelo painel, entao pede confirmacao
function confirmarPararNervos(comWindows) {
    modalConfirmar('Parar o NervOS', `
        <p>Tem certeza que quer <b>parar o NervOS</b>?</p>
        <ul class="mu" style="margin:0 0 8px;padding-left:18px;">
            <li>O painel sai do ar para todos os usuários.</li>
            <li>Os apps do sistema (aba Projetos) param junto; os containers Docker continuam rodando.</li>
            <li>Tarefas agendadas não rodam enquanto ele estiver parado.</li>
            <li><b>Não dá para ligar de novo pelo painel</b>: é preciso abrir o <code>iniciar.sh</code> no servidor${comWindows ? ' (ou reiniciar o servidor, já que o NervOS abre com ele)' : ''}.</li>
        </ul>`,
        'Sim, parar o NervOS', async () => {
            await api('/api/sistema/parar', { method: 'POST' });
            nervosParado();
        });
    const ok = $('#cf-ok');
    if (ok) { ok.classList.remove('p'); ok.classList.add('d'); }
    const voltar = document.querySelector('#confirm-modal .modal-f .btn:not(.d)');
    if (voltar) voltar.focus();   // foco no Cancelar: Enter nao para sem querer
}

function nervosParado() {
    fecharConfirmar();
    clearInterval(timer);
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal modal-sm"><div class="modal-b" style="text-align:center;"><h3>NervOS parado</h3><div class="mu">O painel foi desligado. Para ligar de novo, abra o <code>iniciar.sh</code> no servidor e depois atualize esta página.</div></div></div>`;
    document.body.appendChild(bg);
}

async function mudarPorta(padrao) {
    const erro = { set textContent(v) { erroSis(new Error(v)); } };
    try {
        const porta = padrao ? null : Number($('#sis-porta').value);
        if (!padrao && (!Number.isInteger(porta) || porta < 1 || porta > 65535)) throw new Error('Informe uma porta de 1 a 65535');
        const r = await api('/api/sistema/porta', { method: 'POST', body: JSON.stringify({ porta }) });
        esperarNervos(`Mudando o NervOS para a porta ${r.porta}…`, null, r.porta);
    } catch (e) { if (e && erro) erro.textContent = e.message; }
}

// tela de espera: recarrega quando o NervOS volta (ou vai para a porta nova levando o login)
function esperarNervos(titulo, antes, porta) {
    fecharConfirmar();
    clearInterval(timer);
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.id = 'reinicio';
    bg.innerHTML = `<div class="modal modal-sm"><div class="modal-b" style="text-align:center;"><h3>${esc(titulo)}</h3><div class="bar carregando"><i></i></div><div class="mu" id="rn-msg">Aguardando o servidor voltar</div></div></div>`;
    document.body.appendChild(bg);
    const base = porta ? `${location.protocol}//${location.hostname}:${porta}` : '';
    // outra porta = outra origem: testa carregando uma imagem dela (fetch seria bloqueado pelo navegador)
    const noAr = () => porta
        ? new Promise(ok => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = `${base}/img/icon_nerv.png?t=${Date.now()}`; })
        : fetch('/api/sistema', { headers: { Authorization: 'Bearer ' + T } }).then(async r => {
            if (r.status === 401) { sair(false); return false; }
            return r.ok && (await r.json()).iniciadoEm !== antes;
        }).catch(() => false);
    const inicio = Date.now();
    const tentar = async () => {
        if (await noAr()) return porta ? location.assign(`${base}${INTERFACES[INTERFACE_ATUAL]}#t=${encodeURIComponent(T)}`) : location.reload();
        if (Date.now() - inicio > 90000) {
            $('#rn-msg').innerHTML = porta
                ? `O NervOS não respondeu na porta ${porta} em 90 s. Tente abrir <a class="link" href="${base}/">${esc(base)}</a> ou veja a janela dele no servidor.`
                : 'O NervOS não voltou em 90 s. Verifique a janela dele no servidor.';
            return;
        }
        setTimeout(tentar, 1500);
    };
    setTimeout(tentar, 1500);
}

// ---- modal de logs (atualiza sozinho a cada 3 s enquanto aberto) ----
let LOGS_TIMER = null, LOGS_ES = null;
const LOGS_MAX = 400000;   // caracteres mantidos na janela (o comeco sai quando passa disso)

function fecharModalLogs() {
    clearInterval(LOGS_TIMER);
    if (LOGS_ES) { LOGS_ES.close(); LOGS_ES = null; }
    const m = document.getElementById('logs-modal');
    if (m) m.remove();
}

const colorirLog = t => esc(t).split('\n').map(l =>
    /erro|falhou|error|EADDRINUSE|encerrado|caiu/i.test(l) ? `<span class="le">${l}</span>`
        : /^\[/.test(l) ? `<span class="lt">${l}</span>` : l).join('\n');

// aoVivo: rota SSE que manda as linhas novas na hora; sem ela (ou se cair) volta a buscar tudo a cada 3 s
function modalLogs(titulo, carregar, aoVivo) {
    fecharModalLogs();
    const bg = document.createElement('div');
    bg.id = 'logs-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalLogs(); });
    bg.innerHTML = `
        <div class="modal modal-lg" role="dialog" aria-modal="true">
            <div class="modal-h">
                <h3>Logs: ${esc(titulo)} <span class="tag" id="lg-vivo" style="display:none" title="As linhas novas aparecem na hora">ao vivo</span></h3>
                <div style="display:flex;gap:6px;">
                    <button class="btn" id="lg-atualizar" style="margin:0;">Atualizar</button>
                    <button class="btn" id="lg-copiar" style="margin:0;">Copiar</button>
                    <button class="btn" style="margin:0;" onclick="fecharModalLogs()" title="Fechar">✕</button>
                </div>
            </div>
            <div class="modal-b"><pre class="log" id="lg-txt">Carregando...</pre></div>
        </div>`;
    document.body.appendChild(bg);
    let bruto = '';
    const atualizar = async () => {
        const pre = document.getElementById('lg-txt'); if (!pre) return;
        try {
            const novo = String(await carregar() || '');
            if (novo === bruto && pre.dataset.ok) return;
            const fim = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;   // so acompanha se ja estava no fim
            bruto = novo; pre.dataset.ok = 1;
            pre.innerHTML = novo ? colorirLog(novo) : '<span class="lt">Sem logs ainda.</span>';
            if (fim || !pre.dataset.rolou) { pre.scrollTop = pre.scrollHeight; pre.dataset.rolou = 1; }
        } catch (e) { if (e) pre.textContent = e.message; }
    };
    $('#lg-atualizar').onclick = atualizar;
    $('#lg-copiar').onclick = async e => {
        const b = e.target;
        try { await navigator.clipboard.writeText(bruto); b.textContent = 'Copiado'; } catch { b.textContent = 'Falhou'; }
        setTimeout(() => { b.textContent = 'Copiar'; }, 1500);
    };
    const porPergunta = () => { if (LOGS_TIMER || !document.getElementById('logs-modal')) return; atualizar(); LOGS_TIMER = setInterval(atualizar, 3000); };
    if (!aoVivo || !window.EventSource) return porPergunta();

    // ao vivo: junta as linhas e redesenha no maximo 4x por segundo
    let pendente = null;
    const desenhar = () => {
        pendente = null;
        const pre = document.getElementById('lg-txt'); if (!pre) return;
        const fim = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40 || !pre.dataset.rolou;
        pre.innerHTML = bruto ? colorirLog(bruto) : '<span class="lt">Sem logs ainda.</span>';
        if (fim) { pre.scrollTop = pre.scrollHeight; pre.dataset.rolou = 1; }
    };
    const juntar = t => { bruto += t; if (bruto.length > LOGS_MAX) bruto = bruto.slice(bruto.indexOf('\n', bruto.length - LOGS_MAX) + 1); if (!pendente) pendente = setTimeout(desenhar, 250); };
    const es = LOGS_ES = new EventSource(aoVivo + (aoVivo.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(T));
    let recebeu = false;
    es.onopen = () => { const v = $('#lg-vivo'); if (v) v.style.display = ''; };
    es.addEventListener('inicio', e => { recebeu = true; bruto = ''; juntar(JSON.parse(e.data) || ''); });
    es.addEventListener('log', e => { if (!recebeu) { recebeu = true; bruto = ''; } juntar(JSON.parse(e.data) || ''); });
    es.addEventListener('fim', e => { es.close(); juntar(`\n[NervOS] ${JSON.parse(e.data) || 'fim dos logs'}\n`); const v = $('#lg-vivo'); if (v) v.style.display = 'none'; });
    es.onerror = () => {   // nao conseguiu (ou caiu): fecha e volta para o modo antigo
        es.close(); if (LOGS_ES === es) LOGS_ES = null;
        const v = $('#lg-vivo'); if (v) v.style.display = 'none';
        porPergunta();
    };
    setTimeout(() => { if (!recebeu && document.getElementById('lg-txt') && document.getElementById('lg-txt').textContent === 'Carregando...') { bruto = ''; desenhar(); } }, 3000);
}

// ---- arquivos ----
let AR = '';
// junta pasta + nome com o separador que o proprio caminho usa (\\ no Windows, / nos outros)
const sepd = d => d + (/[\\/]$/.test(d) ? '' : d.includes('\\') ? '\\' : '/');

// ---- arquivos: tamanho legivel, envio com progresso (arrastar e soltar), .zip e pre-visualizacao ----
const tamanho = b => b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`;
// realce para arquivos de log/texto: so erros (vermelho) e avisos (laranja); o resto fica normal
const colorirArquivo = txt => esc(txt).split('\n').map(l =>
    /\b(error|erro|exception|fatal|severe|falhou|failed|traceback)\b/i.test(l) ? `<span class="le">${l}</span>`
        : /\b(warn|warning|aviso|atenção)\b/i.test(l) ? `<span class="lt">${l}</span>` : l).join('\n');
const EXT_IMAGEM = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i;
const EXT_TEXTO = /\.(log|txt|md|json|ya?ml|xml|csv|ini|cfg|conf|properties|toml|env|js|ts|css|html?|bat|cmd|ps1|sh|py|java|sql|out|err)$/i;

function abrirArquivo(f, tam) {
    if (EXT_IMAGEM.test(f)) return previaImagem(f);
    if (EXT_TEXTO.test(f) || !/\.[a-z0-9]{1,6}$/i.test(f.split(/[\\/]/).pop())) return previaTexto(f);
    baixar(f);
}

function modalPrevia(titulo, corpo, f) {
    fecharModalLogs();
    const bg = document.createElement('div');
    bg.id = 'logs-modal';   // reaproveita o fechar com Esc / clique fora do modal de logs
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalLogs(); });
    bg.innerHTML = `
        <div class="modal modal-lg" role="dialog" aria-modal="true">
            <div class="modal-h">
                <h3 style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(f)}">${esc(titulo)}</h3>
                <div style="display:flex;gap:6px;flex:0 0 auto;" id="pv-botoes">
                    <button class="btn" style="margin:0;" onclick="baixar(${q(f)})">Baixar</button>
                    <button class="btn" style="margin:0;" onclick="fecharModalLogs()" title="Fechar">✕</button>
                </div>
            </div>
            <div class="modal-b" id="pv-corpo">${corpo}</div>
        </div>`;
    document.body.appendChild(bg);
}

function previaImagem(f) {
    const url = '/api/arquivos/ver?token=' + encodeURIComponent(T) + '&p=' + encodeURIComponent(f);
    modalPrevia(f.split(/[\\/]/).pop(), `<div class="pv-imagem"><img src="${url}" alt="${esc(f)}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'mu',textContent:'Não foi possível abrir a imagem.'}))"></div>`, f);
}

async function previaTexto(f) {
    modalPrevia(f.split(/[\\/]/).pop(), '<pre class="log" id="pv-texto">Carregando...</pre>', f);
    const botoes = $('#pv-botoes');
    if (botoes) botoes.insertAdjacentHTML('afterbegin', `<button class="btn" style="margin:0;" onclick="previaTexto(${q(f)})">Recarregar</button>${pode('arquivos.editar') ? `<button class="btn" style="margin:0;" onclick="fecharModalLogs();editar(${q(f)})">Editar</button>` : ''}`);
    try {
        const r = await api('/api/arquivos/previa?p=' + encodeURIComponent(f));
        const pre = $('#pv-texto'); if (!pre) return;
        pre.insertAdjacentHTML('beforebegin', `<div class="mu" style="margin-bottom:6px;">${tamanho(r.tamanho)} · modificado ${new Date(r.modificado).toLocaleString('pt-BR')}${r.truncado ? ` · mostrando o final (${tamanho(r.mostrando)})` : ''}</div>`);
        pre.innerHTML = r.texto ? colorirArquivo(r.texto) : '<span class="lt">Arquivo vazio.</span>';
        pre.scrollTop = pre.scrollHeight;   // logs: as linhas novas ficam no fim
    } catch (e) { const pre = $('#pv-texto'); if (e && pre) pre.textContent = e.message; }
}

function baixarZip(pasta) {
    location.href = '/api/arquivos/zip?token=' + encodeURIComponent(T) + '&p=' + encodeURIComponent(pasta);
}

// envio com barra de progresso por arquivo (XMLHttpRequest informa o progresso; fetch nao)
function enviarArquivo(arquivo, destino, aoProgredir) {
    return new Promise((ok, no) => {
        const x = new XMLHttpRequest();
        x.open('PUT', '/api/upload?p=' + encodeURIComponent(destino));
        x.setRequestHeader('Authorization', 'Bearer ' + T);
        x.setRequestHeader('Content-Type', 'application/octet-stream');
        x.upload.onprogress = e => { if (e.lengthComputable) aoProgredir(100 * e.loaded / e.total); };
        x.onload = () => {
            if (x.status === 401) { sair(false); return no(0); }
            if (x.status >= 400) { let m = x.status; try { m = JSON.parse(x.responseText).erro || m; } catch { } return no(new Error(m)); }
            ok();
        };
        x.onerror = () => no(new Error('falha de conexão'));
        x.send(arquivo);
    });
}

async function enviarLista(arquivos) {
    const pasta = AR, lista = [...arquivos];
    if (!lista.length || !pasta) return;
    let painel = $('#envios');
    if (!painel) { $('#m .card').insertAdjacentHTML('afterbegin', '<div id="envios" class="envios"></div>'); painel = $('#envios'); }
    const itens = lista.map((f, i) => {
        const id = `env-${Date.now()}-${i}`;
        painel.insertAdjacentHTML('beforeend', `<div class="envio" id="${id}"><div class="envio-topo"><span class="linha1">⬆ ${esc(f.name)}</span><span class="mu">${tamanho(f.size)}</span><b class="pct">0%</b></div>${bar(0)}</div>`);
        return { f, id };
    });
    let falhas = 0;
    for (const { f, id } of itens) {
        const el = () => document.getElementById(id);
        try {
            await enviarArquivo(f, sepd(pasta) + f.name, p => { const e = el(); if (e) { e.querySelector('.pct').textContent = p.toFixed(0) + '%'; e.querySelector('.bar i').style.width = p + '%'; } });
            const e = el(); if (e) { e.classList.add('feito'); e.querySelector('.pct').textContent = '✔'; e.querySelector('.bar i').style.width = '100%'; }
        } catch (err) {
            falhas++;
            const e = el(); if (e) { e.classList.add('erro'); e.querySelector('.pct').textContent = '✖'; e.insertAdjacentHTML('beforeend', `<div class="mu" style="color:var(--rd)">${esc(err ? err.message : 'cancelado')}</div>`); }
        }
    }
    if (AR === pasta) {   // ainda na mesma pasta: atualiza a lista e some com as barras concluidas
        setTimeout(() => { if (AR === pasta && !falhas) V.arquivos(pasta); else if (AR === pasta) recarregarListaArquivos(); }, falhas ? 0 : 1200);
    }
}
async function recarregarListaArquivos() { const envios = $('#envios') && $('#envios').outerHTML; await V.arquivos(AR); if (envios && $('#m .card')) $('#m .card').insertAdjacentHTML('afterbegin', envios); }

function enviar(input) { enviarLista(input.files); input.value = ''; }

// arrastar e soltar arquivos em cima da pasta aberta
let ARRASTO = 0;
document.addEventListener('dragenter', e => {
    if (aba !== 'arquivos' || !AR || !pode('arquivos.editar') || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    ARRASTO++;
    if (!$('#solte')) document.body.insertAdjacentHTML('beforeend', `<div id="solte" class="solte"><div><b>Solte para enviar</b><span class="mu">para ${esc(AR)}</span></div></div>`);
});
document.addEventListener('dragleave', () => { if (--ARRASTO <= 0) { ARRASTO = 0; const s = $('#solte'); if (s) s.remove(); } });
document.addEventListener('dragover', e => { if ($('#solte')) e.preventDefault(); });
document.addEventListener('drop', e => {
    const s = $('#solte'); if (!s) return;
    e.preventDefault(); s.remove(); ARRASTO = 0;
    const arquivos = [...e.dataTransfer.files].filter(f => f.size > 0 || f.type);   // pastas arrastadas vem vazias: ignora
    if (arquivos.length) enviarLista(arquivos);
});

function baixar(f) {
    location.href = '/api/download?token=' + encodeURIComponent(T) + '&p=' + encodeURIComponent(f);
}

// ---- gerenciador: selecao, ordenacao, recortar/copiar/colar, mover para, arrastar para uma pasta ----
let AR_RAIZ = '', AR_ITENS = [], AR_VIS = [], AR_ULTIMO = null;
const AR_SEL = new Set();                              // caminhos marcados na pasta aberta
const AR_VISTA = { q: '', ord: 'nome', inv: false, modo: 'lista' };   // filtro, ordenacao e exibicao (lista ou icones)
try { if (localStorage.arqModo === 'grade') AR_VISTA.modo = 'grade'; } catch { }
let AR_LOCAIS = null;                                   // discos e pastas liberadas (painel "Este servidor")
const AR_HIST = { voltar: [], avancar: [], andando: false };   // historico de pastas (botoes voltar/avancar)
let AREA = null;                                       // "area de transferencia": { modo: 'mover' | 'copiar', itens, de }
const nomeArq = f => f.split(/[\\/]/).filter(Boolean).pop() || f;
const paiArq = f => f.slice(0, f.length - nomeArq(f).length);
// compara caminhos sem a barra do fim (no Linux maiusculas fazem diferenca)
const normArq = f => f.replace(/\/+$/, '');
const NOME_INVALIDO = /[\\/:]/;

// caminho clicavel: so a partir da pasta liberada (acima dela o servidor recusa)
function trilhaArq(caminho, raiz, fn, alvo) {
    if (!caminho) return `<span class="atual">💽 Discos e pastas</span>`;
    const base = raiz && normArq(caminho).startsWith(normArq(raiz)) ? raiz : caminho;
    const sep = caminho.includes('\\') ? '\\' : '/';
    const resto = caminho.slice(base.length).split(/[\\/]/).filter(Boolean);
    const partes = [{ nome: base.replace(/[\\/]+$/, '') || base, p: base }];
    resto.forEach((n, i) => partes.push({ nome: n, p: sepd(base) + resto.slice(0, i + 1).join(sep) }));
    const solta = p => alvo ? ` ondragover="sobrePastaArq(event, ${q(p)})" ondragleave="this.classList.remove('alvo')" ondrop="soltarArq(event, ${q(p)})"` : '';
    return `<a onclick="${fn}('')" title="Discos e pastas liberados">💽</a><span class="sep">›</span>`
        + partes.map((x, i) => i === partes.length - 1 ? `<span class="atual"${solta(x.p)}>${esc(x.nome)}</span>` : `<a onclick="${fn}(${q(x.p)})"${solta(x.p)}>${esc(x.nome)}</a><span class="sep">›</span>`).join('');
}

// mesma coluna inverte a ordem; outra (ou escolhida na lista) comeca na ordem natural
function ordenarArq(k, nova) {
    AR_VISTA.inv = AR_VISTA.ord === k && !nova ? !AR_VISTA.inv : k === 'tam' || k === 'mod';   // tamanho e data: maiores/mais novos primeiro
    AR_VISTA.ord = k;
    V.arquivos(AR);
}
function modoArq(m) { AR_VISTA.modo = m; try { localStorage.arqModo = m; } catch { } V.arquivos(AR); }
function arqHistorico(d) {
    const de = d < 0 ? AR_HIST.voltar : AR_HIST.avancar, para = d < 0 ? AR_HIST.avancar : AR_HIST.voltar;
    if (!de.length) return;
    const alvo = de.pop(); para.push(AR); AR_HIST.andando = true;
    V.arquivos(alvo).catch(e => { AR_HIST.andando = false; if (e) alert(e.message); });
}

// barra de endereco: clicar num espaco vazio (ou Ctrl+L) deixa digitar/colar um caminho
const trilhaEndereco = () => `<div class="trilha" role="navigation" aria-label="Caminho">${trilhaArq(AR, AR_RAIZ, 'V.arquivos', true)}</div>`;
function editarEndereco() {
    const e = $('#arq .arq-endereco'); if (!e || e.querySelector('input')) return;
    e.innerHTML = `<input class="arq-end-input" value="${esc(AR)}" spellcheck="false" autocomplete="off" placeholder="Digite o caminho de uma pasta" aria-label="Caminho da pasta" onkeydown="if (event.key === 'Enter') irEndereco(this); else if (event.key === 'Escape') this.blur()" onblur="if (!this.dataset.indo) restaurarEndereco()">`;
    const i = e.querySelector('input'); i.focus(); i.select();
}
async function irEndereco(inp) {
    inp.dataset.indo = 1;
    try { await V.arquivos(inp.value.trim()); } catch (e) { if (e) alert(e.message); restaurarEndereco(); }
}
function restaurarEndereco() { const e = $('#arq .arq-endereco'); if (!e) return; e.innerHTML = trilhaEndereco(); const t = e.querySelector('.trilha'); t.scrollLeft = t.scrollWidth; }

// tipo de arquivo pela extensao: nome mostrado na coluna Tipo e cor do icone
const TIPOS_ARQ = [
    [/^(png|jpe?g|gif|webp|bmp|ico|svg|heic|avif|tiff?)$/, 'Imagem', '#38b6ff'],
    [/^(mp4|mkv|avi|mov|wmv|webm|m4v|flv)$/, 'Vídeo', '#b46bff'],
    [/^(mp3|wav|flac|ogg|m4a|aac|wma|opus)$/, 'Áudio', '#ff5fa2'],
    [/^(zip|rar|7z|tar|gz|tgz|bz2|xz|iso|cab)$/, 'Compactado', '#ffb000'],
    [/^pdf$/, 'Documento', '#ff3b30'],
    [/^(docx?|odt|rtf)$/, 'Documento', '#4c8dff'],
    [/^(xlsx?|ods|csv)$/, 'Planilha', '#2fbf71'],
    [/^(pptx?|odp)$/, 'Apresentação', '#ff7a1a'],
    [/^(exe|msi|appimage|deb|rpm|apk|dll|sys)$/, 'Programa', '#ff5043'],
    [/^(bat|cmd|ps1|sh|vbs)$/, 'Script', '#e8e04a'],
    [/^(js|mjs|cjs|ts|jsx|tsx|py|java|c|cpp|h|cs|go|rs|php|rb|html?|css|scss|json|xml|ya?ml|toml|sql|ini|cfg|conf|env|properties)$/, 'Código', '#29d3c2'],
    [/^(txt|md|log|out|err|nfo)$/, 'Texto', '#cfc6bb'],
];
const extArq = n => { const m = /\.([a-z0-9]{1,8})$/i.exec(n); return m ? m[1].toLowerCase() : ''; };
const infoTipo = i => { const e = extArq(i.nome), t = e && TIPOS_ARQ.find(x => x[0].test(e)); return { ext: e, nome: t ? t[1] : 'Arquivo', cor: t ? t[2] : '#8d8a86' }; };
const tipoArq = i => { if (i.pasta) return 'Pasta'; const t = infoTipo(i); return t.ext ? `${t.nome} ${t.ext.toUpperCase()}` : t.nome; };

// icones desenhados (SVG): pasta, disco e folha com a cor e a extensao do tipo
const SVG_PASTA = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 9.5A2.5 2.5 0 0 1 5.5 7H12l3 3h11.5A2.5 2.5 0 0 1 29 12.5V13H3z" fill="#c86f00"/><path d="M3 12.5h26v12a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 3 24.5z" fill="#ffa51f"/><path d="M3 12.5h26v2H3z" fill="#ffd27a" opacity=".45"/></svg>';
const SVG_DISCO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="9" width="26" height="14" rx="3" fill="#24272d" stroke="#5b5f66"/><rect x="6" y="18" width="13" height="2" rx="1" fill="#ff9a00"/><circle cx="24.5" cy="19" r="1.6" fill="#35e08a"/></svg>';
const svgArquivo = i => {
    const t = infoTipo(i), r = esc(t.ext.slice(0, 4).toUpperCase()), w = Math.max(12, r.length * 4.4 + 4);
    return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 3H19l7 7v17.5a1.5 1.5 0 0 1-1.5 1.5h-16A1.5 1.5 0 0 1 7 27.5v-23A1.5 1.5 0 0 1 8.5 3z" fill="#1d2025" stroke="${t.cor}" stroke-opacity=".75"/><path d="M19 3v5.5a1.5 1.5 0 0 0 1.5 1.5H26" fill="${t.cor}" fill-opacity=".35" stroke="${t.cor}" stroke-opacity=".75"/>${r
        ? `<rect x="4" y="16" width="${w}" height="8.5" rx="1.5" fill="${t.cor}"/><text x="${4 + w / 2}" y="22.6" text-anchor="middle" font-size="6.2" font-weight="700" font-family="Segoe UI, system-ui, sans-serif" fill="#0a0a0b">${r}</text>`
        : `<path d="M11 15h10M11 19h10M11 23h6" stroke="${t.cor}" stroke-opacity=".6" stroke-width="1.4"/>`}</svg>`;
};
// nos icones grandes, imagens de ate 8 MB mostram a propria imagem (se nao carregar, fica o icone)
const iconeArq = (i, grande) => i.pasta ? SVG_PASTA : grande && EXT_IMAGEM.test(i.nome) && i.tam < 8 * 1048576
    ? `<span class="arq-thumb">${svgArquivo(i)}<img loading="lazy" alt="" draggable="false" src="/api/arquivos/ver?token=${encodeURIComponent(T)}&amp;p=${encodeURIComponent(i.caminho)}" onload="this.parentNode.classList.add('ok')" onerror="this.remove()"></span>`
    : svgArquivo(i);

// painel "Este servidor": discos e pastas liberadas, com o espaco livre; a pasta aberta fica marcada
const localAtivo = () => (AR_LOCAIS || []).map(i => i.caminho).filter(c => AR && dentroArq(AR, c)).sort((a, b) => b.length - a.length)[0] || '';
const usoLocal = i => { const d = i.disco, pct = d && d.total ? d.usado / d.total * 100 : null; return { d, pct, cheio: pct >= 90 }; };
const ladoArq = () => {
    const ativo = localAtivo();
    return '<div class="arq-lado-tit">Este servidor</div>' + ((AR_LOCAIS || []).map(i => {
        const { d, pct, cheio } = usoLocal(i);
        return `<a class="arq-local${i.caminho === ativo ? ' on' : ''}${cheio ? ' cheio' : ''}" onclick="V.arquivos(${q(i.caminho)})" title="${esc(i.caminho)}${d && d.rotulo ? ` (${esc(d.rotulo)})` : ''}"><span class="arq-local-ico">${d ? SVG_DISCO : SVG_PASTA}</span><span class="arq-local-txt"><b>${esc(i.nome)}</b>${pct !== null ? `<span class="arq-uso"><i style="width:${pct.toFixed(0)}%"></i></span><small>${gb(d.total - d.usado)} livres</small>` : `<small>${d ? 'disco' : 'pasta liberada'}</small>`}</span></a>`;
    }).join('') || '<div class="mu arq-lado-vazio">Nada liberado para o seu perfil</div>')
        + (pode('arquivos.apagar') ? '<div class="arq-lado-tit">Outros</div><a class="arq-local" onclick="modalLixeira()"><span class="arq-local-ico arq-lixo" aria-hidden="true">🗑</span><span class="arq-local-txt"><b>Lixeira</b><small>itens apagados</small></span></a>' : '');
};
const livreArq = () => { const l = (AR_LOCAIS || []).find(i => i.caminho === localAtivo()), d = l && l.disco; return d && d.total ? `${gb(d.total - d.usado)} livres de ${gb(d.total)}` : ''; };
// raiz: cartoes grandes dos discos e pastas
const raizArq = itens => itens.length ? `<div class="arq-sec">Discos e pastas <span>${itens.length}</span></div><div class="arq-drives">${itens.map(i => {
    const { d, pct, cheio } = usoLocal(i);
    return `<a class="arq-drive${cheio ? ' cheio' : ''}" onclick="V.arquivos(${q(i.caminho)})" title="Abrir ${esc(i.caminho)}"><span class="arq-drive-ico">${d ? SVG_DISCO : SVG_PASTA}</span><span class="arq-drive-txt"><b>${esc(i.nome)}${d && d.rotulo ? ` <span class="mu">${esc(d.rotulo)}</span>` : ''}</b>${pct !== null ? `<span class="arq-uso"><i style="width:${pct.toFixed(0)}%"></i></span><small>${gb(d.total - d.usado)} livres de ${gb(d.total)} · ${pct.toFixed(0)}% usado</small>` : `<small>${d ? 'Disco' : 'Pasta liberada para o seu perfil'}</small>`}</span></a>`;
}).join('')}</div>` : '<div class="arq-vazio mu">Nenhum disco ou pasta liberado para o seu perfil. Peça a um administrador.</div>';
const dataArq = t => t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

function desenharArquivos() {
    const el = $('#arq-lista'); if (!el) return;
    const ed = pode('arquivos.editar'), ap = pode('arquivos.apagar');
    const termo = AR_VISTA.q.trim().toLowerCase(), { ord, inv } = AR_VISTA;
    const cmp = { nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }), tipo: (a, b) => tipoArq(a).localeCompare(tipoArq(b), 'pt-BR'), tam: (a, b) => a.tam - b.tam, mod: (a, b) => a.mod - b.mod }[ord];
    AR_VIS = AR_ITENS.filter(i => !termo || i.nome.toLowerCase().includes(termo))
        .sort((a, b) => b.pasta - a.pasta || (inv ? -1 : 1) * cmp(a, b) || a.nome.localeCompare(b.nome));   // pastas sempre primeiro
    const cortados = AREA && AREA.modo === 'mover' ? new Set(AREA.itens) : null, grade = AR_VISTA.modo === 'grade';
    el.innerHTML = AR_VIS.map((i, n) => {
        const pasta = i.pasta ? ` ondragover="sobrePastaArq(event, ${q(i.caminho)})" ondragleave="this.classList.remove('alvo')" ondrop="soltarArq(event, ${q(i.caminho)})"` : '';
        const marcado = AR_SEL.has(i.caminho);
        return `<div class="row arq-item${marcado ? ' sel' : ''}${cortados && cortados.has(i.caminho) ? ' cortado' : ''}" onclick="cliqueArq(event, ${n})" oncontextmenu="menuArq(event, ${n})"${ed ? ` draggable="true" ondragstart="arrastarArq(event, ${n})"` : ''}${pasta}>
            <input type="checkbox" class="arq-check" ${marcado ? 'checked' : ''} onclick="event.stopPropagation();marcarArq(event, ${n})" aria-label="Selecionar ${esc(i.nome)}">
            <span class="arq-nome" title="${esc(i.nome)}"><span class="arq-ico">${iconeArq(i, grade)}</span><span class="arq-nome-txt">${esc(i.nome)}</span></span>
            <span class="mu arq-tipo">${esc(tipoArq(i))}</span>
            <span class="mu arq-tam">${i.pasta ? '' : tamanho(i.tam)}</span>
            <span class="mu arq-data">${dataArq(i.mod)}</span>
            <button class="arq-mais" title="Opções" aria-label="Opções de ${esc(i.nome)}" onclick="event.stopPropagation();menuArq(event, ${n})">⋯</button>
        </div>`;
    }).join('') || (AR_ITENS.length ? '<div class="arq-vazio mu">Nenhum item corresponde ao filtro.</div>'
        : `<div class="arq-vazio"><div class="arq-vazio-ico">📂</div><b>Esta pasta está vazia</b>${ed ? '<div class="mu">Arraste arquivos para cá ou use ⬆ Enviar.</div>' : ''}</div>`);
    // rodape, "selecionar tudo" e a barra de selecao
    const pastas = AR_ITENS.filter(i => i.pasta).length, arqs = AR_ITENS.length - pastas, total = AR_ITENS.reduce((s, i) => s + (i.pasta ? 0 : i.tam), 0);
    const n = $('#arq-n'); if (n) n.textContent = `${pastas} pasta${pastas === 1 ? '' : 's'} · ${arqs} arquivo${arqs === 1 ? '' : 's'} · ${tamanho(total) || '0 B'}${termo ? ` · ${AR_VIS.length} no filtro` : ''}`;
    const todos = $('#arq-todos');
    if (todos) { const m = AR_VIS.filter(i => AR_SEL.has(i.caminho)).length; todos.checked = !!m && m === AR_VIS.length; todos.indeterminate = !!m && m < AR_VIS.length; }
    desenharBarrasArq();
}

// com algo marcado, a barra do topo vira a barra de selecao (as acoes sobre os itens marcados)
function desenharBarrasArq() {
    const arq = $('#arq'), el = $('#arq-sel'), area = $('#arq-area'); if (!arq || !el) return;
    const ed = pode('arquivos.editar'), ap = pode('arquivos.apagar'), sel = AR_ITENS.filter(i => AR_SEL.has(i.caminho));
    arq.classList.toggle('selecionando', sel.length > 0);
    if (sel.length) {
        const tam = sel.reduce((s, i) => s + (i.pasta ? 0 : i.tam), 0), um = sel.length === 1 ? sel[0] : null;
        el.innerHTML = `<button class="btn arq-ic" onclick="selecionarTudoArq(false)" title="Limpar seleção (Esc)">✕</button>
            <span class="arq-sel-n"><b>${sel.length} selecionado${sel.length === 1 ? '' : 's'}</b>${tam ? ` <span class="mu">· ${tamanho(tam)}</span>` : ''}</span>
            <span class="arq-ferramentas">
                ${um ? `<button class="btn" onclick="${um.pasta ? `baixarZip(${q(um.caminho)})` : `baixar(${q(um.caminho)})`}">⬇ Baixar</button>` : ''}
                ${ed ? `<button class="btn" onclick="modalDestino('mover')">Mover para…</button><button class="btn" onclick="modalDestino('copiar')">Copiar para…</button>` : ''}
                ${um && ed ? `<button class="btn" onclick="renomear(${q(um.caminho)})" title="F2">Renomear</button>` : ''}
                ${ap ? '<button class="btn d" onclick="apagarSel()" title="Delete">🗑 Apagar</button>' : ''}
            </span>`;
    } else el.innerHTML = '';
    // itens recortados/copiados (Ctrl+X / Ctrl+C) esperando o Colar
    if (area) {
        const n = AREA && ed ? AREA.itens.length : 0, mesma = n && AREA.modo === 'mover' && normArq(AREA.de) === normArq(AR);
        area.innerHTML = n ? `<div class="arq-aviso"><span>📋 <b>${n} ${n === 1 ? 'item' : 'itens'}</b> ${AREA.modo === 'mover' ? 'recortado' : 'copiado'}${n === 1 ? '' : 's'} ${mesma ? '<span class="mu">· abra a pasta de destino para colar</span>' : `<span class="mu">de ${esc(nomeArq(AREA.de))}</span>`}</span>
            ${mesma ? '' : '<button class="btn p" onclick="colarArq()" title="Ctrl+V">Colar aqui</button>'}<button class="btn arq-ic" onclick="AREA=null;desenharArquivos()" title="Cancelar">✕</button></div>` : '';
    }
}

// clique: abre o item; com Ctrl/Shift, ou se ja tem algo marcado, marca/desmarca
function cliqueArq(e, n) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || AR_SEL.size) return marcarArq(e, n);
    abrirItemArq(n);
}
// marca/desmarca; Shift marca o intervalo desde o ultimo marcado
function marcarArq(e, n) {
    const f = AR_VIS[n] && AR_VIS[n].caminho; if (!f) return;
    const ult = AR_VIS.findIndex(i => i.caminho === AR_ULTIMO);
    if (e.shiftKey && ult >= 0) AR_VIS.slice(Math.min(ult, n), Math.max(ult, n) + 1).forEach(i => AR_SEL.add(i.caminho));
    else if (AR_SEL.has(f)) AR_SEL.delete(f); else AR_SEL.add(f);
    AR_ULTIMO = f;
    desenharArquivos();
}
function selecionarTudoArq(marcar) {
    if (marcar) AR_VIS.forEach(i => AR_SEL.add(i.caminho)); else AR_SEL.clear();
    desenharArquivos();
}
function abrirItemArq(n) {
    const i = AR_VIS[n]; if (!i) return;
    i.pasta ? V.arquivos(i.caminho) : abrirArquivo(i.caminho);
}

// ---- menu do botao direito (e do botao ⋯) ----
function fecharMenuArq() { const m = document.getElementById('arq-menu'); if (m) m.remove(); }
// itens sobre os quais o menu age: o item clicado, ou toda a selecao se ele estiver marcado
let MENU_ALVO = [];
function menuArq(e, n) {
    const botao = e.target.closest('.arq-mais, .arq-menu-btn');
    if (n === null && !botao && e.target.closest('input, textarea, select, button, .btn, .arq-item')) return;   // campos e botoes: menu normal do navegador
    e.preventDefault(); e.stopPropagation();
    fecharMenuArq();
    const r = botao ? botao.getBoundingClientRect() : null;
    const ed = pode('arquivos.editar'), ap = pode('arquivos.apagar'), i = n === null ? null : AR_VIS[n];
    const op = [];   // [rotulo, acao, classe, atalho] ou '-'
    if (i) {
        MENU_ALVO = AR_SEL.has(i.caminho) ? [...AR_SEL] : [i.caminho];
        const varios = MENU_ALVO.length > 1;
        if (!varios) {
            op.push([i.pasta ? 'Abrir' : 'Abrir / pré-visualizar', `abrirItemArq(${n})`]);
            op.push(['Baixar' + (i.pasta ? ' (.zip)' : ''), i.pasta ? `baixarZip(${q(i.caminho)})` : `baixar(${q(i.caminho)})`]);
            if (ed && !i.pasta && (EXT_TEXTO.test(i.nome) || !/\.[a-z0-9]{1,6}$/i.test(i.nome))) op.push(['Editar texto', `editar(${q(i.caminho)})`]);
            if (ed) op.push(['Renomear', `renomear(${q(i.caminho)})`, '', 'F2']);
            op.push('-');
        }
        if (ed) op.push(['Mover para…', "modalDestino('mover', MENU_ALVO)"], ['Copiar para…', "modalDestino('copiar', MENU_ALVO)"],
            ['Recortar', "areaArq('mover', MENU_ALVO)", '', 'Ctrl+X'], ['Copiar', "areaArq('copiar', MENU_ALVO)", '', 'Ctrl+C'], '-');
        if (ap) op.push([`Apagar${varios ? ` ${MENU_ALVO.length} itens` : ''}`, 'apagarSel(MENU_ALVO)', 'd', 'Del']);
    } else {   // fundo da lista ou botao ⋯ da barra: acoes da pasta aberta
        if (AREA && ed) op.push([`Colar ${AREA.itens.length} ${AREA.itens.length === 1 ? 'item' : 'itens'} aqui`, 'colarArq()', '', 'Ctrl+V'], '-');
        if (ed) op.push(['Nova pasta', 'novaPasta()'], ['Enviar arquivos', "$('#arq input[type=file]').click()"], '-');
        op.push(['Selecionar tudo', 'selecionarTudoArq(true)', '', 'Ctrl+A'], ['Baixar esta pasta (.zip)', 'baixarZip(AR)']);
        if (ap) op.push(['Abrir a lixeira', 'modalLixeira()']);
        op.push(['Atualizar', 'V.arquivos(AR)']);
    }
    while (op[0] === '-') op.shift();
    while (op[op.length - 1] === '-') op.pop();
    if (!op.length) return;
    const m = document.createElement('div');
    m.id = 'arq-menu'; m.className = 'menu-ctx'; m.setAttribute('role', 'menu');
    m.innerHTML = op.map(o => o === '-' ? '<hr>' : `<button role="menuitem" class="${o[2] || ''}" onclick="fecharMenuArq();${o[1]}"><span>${esc(o[0])}</span>${o[3] ? `<kbd>${o[3]}</kbd>` : ''}</button>`).join('');
    document.body.appendChild(m);
    // abre no cursor (ou embaixo do botao ⋯) sem sair da tela
    const x = r ? r.right - m.offsetWidth : e.clientX, y = r ? r.bottom + 2 : e.clientY;
    m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 4)) + 'px';
    m.querySelector('button').focus();
}
document.addEventListener('mousedown', e => { if (!e.target.closest('#arq-menu')) fecharMenuArq(); });
window.addEventListener('scroll', fecharMenuArq, true);
window.addEventListener('blur', fecharMenuArq);

// atalhos de teclado na pasta aberta (fora de campos de texto e sem janela aberta)
document.addEventListener('keydown', e => {
    if (aba !== 'arquivos' || !$('#arq-lista') || document.querySelector('.modal-bg')) return;
    const menu = document.getElementById('arq-menu');
    if (menu) {   // setas navegam no menu aberto
        const bs = [...menu.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
        if (e.key === 'Escape') fecharMenuArq();
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
        return;
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target || {}).tagName || '')) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), ed = pode('arquivos.editar');
    if (ctrl && ['c', 'x'].includes(k) && String(window.getSelection())) return;   // texto selecionado na pagina: copia normal
    if (ctrl && k === 'a') selecionarTudoArq(true);
    else if (ctrl && k === 'x' && ed && AR_SEL.size) areaArq('mover');
    else if (ctrl && k === 'c' && ed && AR_SEL.size) areaArq('copiar');
    else if (ctrl && k === 'v' && ed && AREA) colarArq();
    else if (e.key === 'Delete' && pode('arquivos.apagar') && AR_SEL.size) apagarSel();
    else if (e.key === 'F2' && ed && AR_SEL.size === 1) renomear([...AR_SEL][0]);
    else if (e.key === 'Escape' && AR_SEL.size) selecionarTudoArq(false);
    else if (e.key === 'Enter' && AR_SEL.size === 1) { const n = AR_VIS.findIndex(i => AR_SEL.has(i.caminho)); if (n >= 0) abrirItemArq(n); }
    else if (e.key === 'Backspace' && !ctrl) { const acima = $('#arq-acima'); if (acima && !acima.disabled) acima.click(); }
    else if (ctrl && k === 'l') editarEndereco();
    else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) arqHistorico(e.key === 'ArrowLeft' ? -1 : 1);
    else if (e.key === 'F5' && !ctrl) V.arquivos(AR);
    else return;
    e.preventDefault();
});

// ---- recortar / copiar / colar ----
function areaArq(modo, itens = [...AR_SEL]) {
    itens = [...itens]; if (!itens.length) return;
    AREA = { modo, itens, de: AR };
    AR_SEL.clear();
    desenharArquivos();
}
async function colarArq() {
    if (!AREA || !AR) return;
    const { modo, itens } = AREA;
    if (await transferirArq(modo, itens, AR) && modo === 'mover') AREA = null;   // copiar: da para colar de novo em outra pasta
    desenharArquivos();
}

// pergunta o que fazer com nomes repetidos; null = cancelou
const perguntarConflito = (lista, modo) => new Promise(ok => {
    modalConfirmar('Itens com o mesmo nome', `
        <p>${lista.length === 1 ? 'Já existe um item' : `Já existem ${lista.length} itens`} com o mesmo nome no destino:</p>
        <ul class="mu lista-curta">${lista.slice(0, 8).map(f => `<li>${esc(nomeArq(f))}</li>`).join('')}${lista.length > 8 ? `<li>e mais ${lista.length - 8}…</li>` : ''}</ul>
        <label class="check"><input type="radio" name="cf-conf" value="renomear" checked> <span>Manter os dois: ${modo === 'mover' ? 'o item movido' : 'a cópia'} ganha um nome como <b>nome (2)</b></span></label>
        <label class="check"><input type="radio" name="cf-conf" value="pular"> <span>Pular esses itens</span></label>`,
        'Continuar', async () => ok(document.querySelector('#confirm-modal input[name=cf-conf]:checked').value));
    document.getElementById('confirm-modal').aoFechar = () => ok(null);
});

// move/copia uma lista de caminhos para a pasta destino, um de cada vez, com progresso; true = tudo certo
let TRANSFERINDO = false;
async function transferirArq(modo, itens, destino) {
    if (TRANSFERINDO) { alert('Espere terminar a operação em andamento.'); return false; }
    const mesmaPasta = f => normArq(paiArq(f)) === normArq(destino);
    const dentro = itens.filter(f => normArq(destino) === normArq(f) || normArq(destino).startsWith(normArq(f) + '/'));
    if (dentro.length) alert(`Não dá para colocar uma pasta dentro dela mesma: ${dentro.map(nomeArq).join(', ')}`);
    // mover para onde ja esta nao faz nada; copiar para a mesma pasta cria "nome (2)"
    const lista = itens.filter(f => !dentro.includes(f) && !(modo === 'mover' && mesmaPasta(f)));
    if (!lista.length) return !dentro.length;
    let existentes;
    try { existentes = new Set((await api('/api/arquivos?p=' + encodeURIComponent(destino))).itens.map(i => i.nome.toLowerCase())); }
    catch (e) { if (e) alert(e.message); return false; }
    const conflitos = lista.filter(f => !mesmaPasta(f) && existentes.has(nomeArq(f).toLowerCase()));
    const escolha = conflitos.length ? await perguntarConflito(conflitos, modo) : 'renomear';
    if (!escolha) return false;
    const fazer = escolha === 'pular' ? lista.filter(f => !conflitos.includes(f)) : lista;
    const falhas = [], verbo = modo === 'mover' ? 'Movendo' : 'Copiando';
    TRANSFERINDO = true;
    try {
        for (const [n, f] of fazer.entries()) {
            progressoArq(`${verbo} ${fazer.length > 1 ? `${n + 1} de ${fazer.length}: ` : ''}${nomeArq(f)}`, destino);
            try { await api('/api/arquivos/' + modo, { method: 'POST', body: JSON.stringify({ de: f, para: sepd(destino) + nomeArq(f), conflito: escolha === 'renomear' ? 'renomear' : undefined }) }); }
            catch (e) { if (e === 0) return false; falhas.push(`${nomeArq(f)}: ${e.message}`); }
        }
    } finally { TRANSFERINDO = false; progressoArq(null); }
    if (aba === 'arquivos' && AR) await V.arquivos(AR).catch(() => { });
    if (falhas.length) alert(`${falhas.length} de ${fazer.length} não ${falhas.length === 1 ? 'pôde' : 'puderam'} ser ${modo === 'mover' ? 'movido(s)' : 'copiado(s)'}:\n\n${falhas.join('\n')}`);
    return !falhas.length && !dentro.length;
}
// aviso fixo no canto: continua visivel se a pessoa trocar de pasta durante a operacao
function progressoArq(texto, destino) {
    let el = document.getElementById('arq-progresso');
    if (!texto) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'arq-progresso'; el.className = 'toast-arq'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = `<div class="linha1"><b>${esc(texto)}</b></div><div class="mu linha1">para ${esc(destino)}</div><div class="bar carregando"><i></i></div>`;
}

// ---- arrastar itens da lista para uma pasta (da lista ou do caminho no topo) ----
let ARQ_ARRASTO = null;
function arrastarArq(e, n) {
    const i = AR_VIS[n]; if (!i) return;
    ARQ_ARRASTO = AR_SEL.has(i.caminho) ? [...AR_SEL] : [i.caminho];   // arrastou um marcado: leva toda a selecao
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-nervos', String(ARQ_ARRASTO.length));
}
function sobrePastaArq(e, destino) {
    if (!ARQ_ARRASTO || ARQ_ARRASTO.some(f => normArq(destino) === normArq(f) || normArq(destino).startsWith(normArq(f) + '/'))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
    e.currentTarget.classList.add('alvo');
}
async function soltarArq(e, destino) {
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.classList.remove('alvo');
    const itens = ARQ_ARRASTO; ARQ_ARRASTO = null;
    if (!itens) return;
    if (await transferirArq(e.ctrlKey ? 'copiar' : 'mover', itens, destino)) { itens.forEach(f => AR_SEL.delete(f)); desenharArquivos(); }
}
document.addEventListener('dragend', () => { ARQ_ARRASTO = null; document.querySelectorAll('.alvo').forEach(x => x.classList.remove('alvo')); });

// ---- seletor de pasta: "Mover para..." / "Copiar para..." e a pasta de um volume na Loja ----
// o = { titulo, rotulo, url (lista as pastas), inicio, bloqueadas: [caminhos que nao da para abrir], novaPasta, aoEscolher(pasta) }
let DESTINO = null;
function fecharDestino() { const m = document.getElementById('dest-modal'); if (m) m.remove(); DESTINO = null; }
function modalPastas(o) {
    fecharDestino();
    DESTINO = { ...o, pasta: '', bloqueadas: new Set((o.bloqueadas || []).map(normArq)) };
    const bg = document.createElement('div');
    bg.id = 'dest-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharDestino(); });
    bg.innerHTML = `
        <div class="modal modal-md" role="dialog" aria-modal="true">
            <div class="modal-h"><h3>${esc(o.titulo)}</h3><button class="btn" style="margin:0;" onclick="fecharDestino()" title="Fechar">✕</button></div>
            <div class="modal-b"><div class="trilha" role="navigation" aria-label="Caminho" id="dest-trilha"></div><div class="dest-lista" id="dest-lista"><div class="mu" style="padding:8px;">Carregando...</div></div><div id="dest-erro" class="erro-txt" style="min-height:20px;margin-top:6px;"></div></div>
            <div class="modal-f dest-rodape">
                ${o.novaPasta ? '<button class="btn" style="margin:0;" id="dest-nova" onclick="novaPastaDestino()">📁 Nova pasta</button>' : ''}
                <span class="mu linha1" id="dest-atual"></span>
                <span style="display:flex;gap:8px;"><button class="btn" style="margin:0;" onclick="fecharDestino()">Cancelar</button><button class="btn p" style="margin:0;" id="dest-ok" onclick="confirmarDestino()" disabled>${esc(o.rotulo)}</button></span>
            </div>
        </div>`;
    document.body.appendChild(bg);
    navegarDestino(o.inicio || '', true);
}
async function navegarDestino(p, primeira) {
    if (!DESTINO) return;
    try {
        const j = await api(DESTINO.url + '?p=' + encodeURIComponent(p || ''));
        if (!DESTINO) return;
        DESTINO.pasta = j.caminho;
        const pastas = j.itens.filter(i => i.pasta);
        const tr = $('#dest-trilha'); tr.innerHTML = trilhaArq(j.caminho, j.raiz || '', 'navegarDestino', false); tr.scrollLeft = tr.scrollWidth;
        $('#dest-lista').innerHTML = (j.caminho ? `<div class="row"><a onclick="navegarDestino(${q(j.pai)})">← Voltar</a></div>` : '')
            + (pastas.map(i => DESTINO.bloqueadas.has(normArq(i.caminho))   // ex.: nao da para entrar numa pasta que esta sendo movida
                ? `<div class="row off"><span>📁 ${esc(i.nome)} <span class="mu">(selecionada)</span></span></div>`
                : `<div class="row"><a onclick="navegarDestino(${q(i.caminho)})">${i.disco ? '💽' : '📁'} ${esc(i.nome)}</a></div>`).join('')
                || `<div class="mu" style="padding:8px 6px;">${j.caminho ? 'Nenhuma subpasta.' : 'Nenhum disco ou pasta liberado.'}</div>`);
        const usar = !!j.caminho && j.podeUsar !== false;   // podeUsar = false: contem a pasta do NervOS
        const ok = $('#dest-ok'); if (ok) { ok.disabled = !usar; ok.title = !j.caminho ? 'Escolha um disco ou pasta' : usar ? j.caminho : 'Esta pasta contém a pasta do NervOS e não pode ser usada'; }
        const nova = $('#dest-nova'); if (nova) nova.disabled = !j.caminho;
        $('#dest-atual').textContent = j.caminho ? (usar ? j.caminho : 'Esta pasta contém a do NervOS: escolha uma subpasta') : '';
        $('#dest-atual').title = j.caminho;
        $('#dest-erro').textContent = '';
    } catch (e) {
        if (primeira && p) return navegarDestino('');   // pasta inicial nao existe mais (ou nao e liberada): comeca pelos discos
        if (e && $('#dest-erro')) $('#dest-erro').textContent = e.message;
    }
}
async function novaPastaDestino() {
    if (!DESTINO || !DESTINO.pasta) return;
    const n = (prompt('Nome da nova pasta') || '').trim(); if (!n) return;
    try {
        if (NOME_INVALIDO.test(n)) throw new Error('O nome não pode ter \\ / :');
        const p = sepd(DESTINO.pasta) + n;
        await api('/api/arquivos/pasta', { method: 'POST', body: JSON.stringify({ p }) });
        navegarDestino(p);
    } catch (e) { if (e) $('#dest-erro').textContent = e.message; }
}
function confirmarDestino() {
    if (!DESTINO || !DESTINO.pasta) return;
    const { pasta, aoEscolher } = DESTINO;
    fecharDestino();
    aoEscolher(pasta);
}
function modalDestino(modo, itens = [...AR_SEL]) {
    itens = [...itens]; if (!itens.length) return;
    const n = itens.length === 1 ? `"${nomeArq(itens[0])}"` : `${itens.length} itens`;
    modalPastas({
        titulo: `${modo === 'mover' ? 'Mover' : 'Copiar'} ${n} para…`, rotulo: modo === 'mover' ? 'Mover aqui' : 'Copiar aqui',
        url: '/api/arquivos', inicio: AR, bloqueadas: itens, novaPasta: pode('arquivos.editar'),
        aoEscolher: async pasta => { if (await transferirArq(modo, itens, pasta)) { itens.forEach(f => AR_SEL.delete(f)); desenharArquivos(); } }
    });
}
// Loja: escolhe a pasta do PC que vai guardar os dados de um volume do app
function escolherPastaVolume(i) {
    const campo = document.querySelector(`#confirm-modal .in-vol[data-i="${i}"]`); if (!campo) return;
    modalPastas({
        titulo: 'Pasta do PC para os dados', rotulo: 'Usar esta pasta', url: '/api/loja/pastas',
        inicio: campo.value.trim(), novaPasta: pode('arquivos.editar'),
        aoEscolher: pasta => { campo.value = pasta; campo.focus(); }
    });
}

function novaPasta() {
    modalConfirmar('Nova pasta', `<label class="mu">Nome da pasta</label><input id="np-nome" autocomplete="off">`, 'Criar', async () => {
        const n = $('#np-nome').value.trim();
        if (!n) throw new Error('Informe o nome');
        if (NOME_INVALIDO.test(n)) throw new Error('O nome não pode ter \\ / :');
        await api('/api/arquivos/pasta', { method: 'POST', body: JSON.stringify({ p: sepd(AR) + n }) });
        await V.arquivos(AR);
    });
}

function renomear(f) {
    const atual = nomeArq(f);
    modalConfirmar('Renomear', `<div class="mu" style="word-break:break-all;">${esc(f)}</div><label class="mu">Novo nome</label><input id="rn-nome" value="${esc(atual)}" autocomplete="off">`, 'Renomear', async () => {
        const n = $('#rn-nome').value.trim();
        if (!n || n === atual) return;
        if (NOME_INVALIDO.test(n)) throw new Error('O nome não pode ter \\ / :');
        await api('/api/arquivos/mover', { method: 'POST', body: JSON.stringify({ de: f, para: sepd(paiArq(f)) + n }) });
        if (AR_SEL.delete(f)) AR_SEL.add(sepd(paiArq(f)) + n);   // continua selecionado com o nome novo
        await V.arquivos(AR);
    });
    // como no Explorer: ja vem selecionado o nome sem a extensao
    const i = $('#rn-nome'), ponto = atual.lastIndexOf('.');
    if (i) i.setSelectionRange(0, ponto > 0 ? ponto : atual.length);
}

function apagarSel(lista = [...AR_SEL]) {
    if (!lista.length) return;
    const um = lista.length === 1;
    modalConfirmar('Apagar', `<p>Apagar ${um ? `<b>${esc(lista[0])}</b>` : `<b>${lista.length} itens</b>`}?</p>
        ${um ? '' : `<ul class="mu lista-curta">${lista.slice(0, 8).map(f => `<li>${esc(nomeArq(f))}</li>`).join('')}${lista.length > 8 ? `<li>e mais ${lista.length - 8}…</li>` : ''}</ul>`}
        <p class="mu">Vai para a <b>Lixeira</b> (botão 🗑 Lixeira desta aba), de onde dá para restaurar. Pastas vão com tudo o que tem dentro.</p>
        <label class="check aviso"><input id="ap-def" type="checkbox"> <span>Apagar definitivamente (não passa pela lixeira e não tem como desfazer)</span></label>`, 'Apagar', async () => {
        const def = $('#ap-def').checked, falhas = [], apagados = new Set();
        for (const f of lista) {
            try { await api('/api/arquivos?p=' + encodeURIComponent(f) + (def ? '&definitivo=1' : ''), { method: 'DELETE' }); AR_SEL.delete(f); apagados.add(f); }
            catch (e) { if (e === 0) throw e; falhas.push(`${nomeArq(f)}: ${e.message}`); }
        }
        if (AREA) { AREA.itens = AREA.itens.filter(f => !apagados.has(f)); if (!AREA.itens.length) AREA = null; }   // apagados saem da area de transferencia
        await V.arquivos(AR);
        if (falhas.length) alert(`${falhas.length} de ${lista.length} não ${falhas.length === 1 ? 'pôde' : 'puderam'} ser apagado(s):\n\n${falhas.join('\n')}`);
    });
}

// ---- lixeira: itens apagados pelo painel (cada um ve so o que poderia acessar no lugar original) ----
function fecharLixeira() { const m = document.getElementById('lix-modal'); if (m) m.remove(); }
function modalLixeira() {
    fecharLixeira();
    const bg = document.createElement('div');
    bg.id = 'lix-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharLixeira(); });
    bg.innerHTML = `
        <div class="modal modal-lg" role="dialog" aria-modal="true">
            <div class="modal-h"><h3>🗑 Lixeira</h3><button class="btn" style="margin:0;" onclick="fecharLixeira()" title="Fechar">✕</button></div>
            <div class="modal-b" id="lix-corpo"><div class="mu">Carregando...</div></div>
        </div>`;
    document.body.appendChild(bg);
    desenharLixeira();
}
async function desenharLixeira() {
    const corpo = $('#lix-corpo'); if (!corpo) return;
    try {
        const r = await api('/api/lixeira');
        corpo.innerHTML = `
            <div class="secao-topo">
                <span class="mu" style="flex:1;">${r.dias ? `Itens com mais de <b>${r.dias} dias</b> na lixeira são apagados de vez sozinhos.` : 'A limpeza automática está desligada: os itens ficam até alguém apagar.'}</span>
                ${pode('sistema.gerenciar') ? `<span class="faixa-porta"><input id="lix-dias" data-livre type="number" min="0" max="3650" value="${r.dias}" style="margin:0;" title="0 = nunca apagar sozinho"><button class="btn" style="margin:0;" onclick="diasLixeira(this)">Salvar dias</button></span>` : ''}
                ${r.itens.length ? '<button class="btn d" style="margin:0;" onclick="esvaziarLixeira(this)">Esvaziar lixeira</button>' : ''}
            </div>
            ${r.itens.length ? `<div class="tabela-wrap"><table class="tabela">
                <thead><tr><th>Item</th><th>Estava em</th><th>Apagado</th><th class="num">Tamanho</th><th>Sai em</th><th></th></tr></thead>
                <tbody>${r.itens.map(i => `
                    <tr class="${i.existe ? '' : 'inativa'}">
                        <td>${i.pasta ? '📁' : '📄'} ${esc(i.nome)}${i.existe ? '' : ' <span class="tag">sumiu</span>'}</td>
                        <td class="mu" style="word-break:break-all;">${esc(i.original)}</td>
                        <td class="mu">${quando(i.em)}<div>por ${esc(i.por)}</div></td>
                        <td class="num">${i.pasta ? 'pasta' : tamanho(i.tam)}</td>
                        <td class="mu">${i.expira ? quando(i.expira) : 'nunca'}</td>
                        <td class="acao">${i.existe ? `<button class="btn" onclick="restaurarLixeira(${q(i.id)}, this)">Restaurar</button>` : ''}<button class="btn d" onclick="apagarDaLixeira(${q(i.id)}, ${q(i.nome)}, this)">Apagar de vez</button></td>
                    </tr>`).join('')}
                </tbody></table></div>` : '<div class="mu" style="padding:8px 0;">A lixeira está vazia.</div>'}
            <div id="lix-erro" class="erro-txt" style="min-height:20px;margin-top:6px;"></div>`;
    } catch (e) { if (e) corpo.innerHTML = `<div class=mu>${esc(e.message)}</div>`; }
}
async function acaoLixeira(b, fn) {
    if (b) b.disabled = true;
    try { await fn(); await desenharLixeira(); if (aba === 'arquivos' && AR) V.arquivos(AR); }
    catch (e) { if (e && $('#lix-erro')) $('#lix-erro').textContent = e.message; if (b) b.disabled = false; }
}
function restaurarLixeira(id, b) { acaoLixeira(b, () => api(`/api/lixeira/${encodeURIComponent(id)}/restaurar`, { method: 'POST' })); }
function apagarDaLixeira(id, nome, b) {
    if (!confirm(`Apagar "${nome}" de vez? Não tem como desfazer.`)) return;
    acaoLixeira(b, () => api('/api/lixeira/' + encodeURIComponent(id), { method: 'DELETE' }));
}
function esvaziarLixeira(b) {
    if (!confirm('Apagar de vez todos os itens da lixeira que você vê? Não tem como desfazer.')) return;
    acaoLixeira(b, async () => { const r = await api('/api/lixeira', { method: 'DELETE' }); if (r.falhas) alert(`${r.falhas} item(ns) em uso não puderam ser apagados.`); });
}
function diasLixeira(b) { acaoLixeira(b, () => api('/api/lixeira/dias', { method: 'PUT', body: JSON.stringify({ dias: Number($('#lix-dias').value) }) })); }


async function editar(f) {
    try {
        const r = await api('/api/texto?p=' + encodeURIComponent(f));
        const ed = pode('arquivos.editar');
        ED_MODIFICADO = r.modificado;
        $('#m').innerHTML = `<div class=card><div class=mu>${esc(f)}</div><textarea id=ed spellcheck=false ${ed ? '' : 'readonly'}>${esc(r.texto)}</textarea>${ed ? `<button class="btn p" onclick="salvar(${q(f)})">Salvar</button>` : ''}<button class=btn onclick="V.arquivos(AR)">Fechar</button></div>`;
    } catch (e) {
        if (e) alert(e.message);
    }
}

let ED_MODIFICADO = null;   // data do arquivo quando foi aberto: o servidor avisa se alguem salvou depois
async function salvar(f, forcar = false) {
    try {
        await api('/api/texto?p=' + encodeURIComponent(f), { method: 'PUT', body: JSON.stringify({ conteudo: $('#ed').value, modificado: ED_MODIFICADO, forcar }) });
        V.arquivos(AR);
    } catch (e) {
        if (e && e.status === 409) { if (confirm(e.message + '.\n\nSalvar mesmo assim e substituir as alterações da outra pessoa?\n(Cancelar mantém o editor aberto; copie seu texto antes de recarregar.)')) salvar(f, true); }
        else if (e) alert(e.message);
    }
}

// =====================================================================
// Graficos (SVG, sem biblioteca), Tarefas agendadas e Atividades
// =====================================================================

// paleta categorica validada (contraste e daltonismo) no fundo escuro do NervOS (#131416)
const CORES_SERIE = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
const fmtHora = (t, comDia) => {
    const d = new Date(t), h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return comDia ? `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${h}` : h;
};
const topoBonito = v => { if (!(v > 0)) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
// rede: velocidade em bits por segundo (como o Gerenciador de Tarefas e os planos de internet); quantidade em bytes
const fmtBits = v => v >= 1e9 ? `${(v / 1e9).toFixed(1)} Gbps` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)} Mbps` : v >= 1e3 ? `${Math.round(v / 1e3)} kbps` : `${Math.round(v)} bps`;
const fmtBytes = b => b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${Math.round(b || 0)} B`;
const fmtMB = v => v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${Math.round(v)} MB`;
const AVISO_GRAF = '<div class="mu">Coletando dados… o gráfico aparece depois de alguns minutos com o NervOS ligado.</div>';
ICONES_SIS.apps = '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>';
COR_SIS.apps = 15;

// grafico de linhas: series = [{ nome, valores: [v|null por ponto] }], tempos = [t...]
// area: preenche embaixo da linha (bom com 1 ou 2 series); minTopo: escala minima (rede parada nao vira "1 bps")
let G_UID = 0;
function graficoLinhas(el, { series, tempos, max, fmt, passoMs, comDia, area, minTopo }) {
    if (!el) return;
    const W = Math.max(300, el.clientWidth || 800), rotular = series.length >= 2 && series.length <= 4 && W >= 520;
    const H = 230, m = { e: 58, d: rotular ? 110 : 16, t: 12, b: 28 };
    const iw = W - m.e - m.d, ih = H - m.t - m.b;
    const vals = series.flatMap(s => s.valores).filter(v => v != null);
    const topo = max || topoBonito(Math.max(...vals, minTopo || 0) * 1.1);
    const t0 = tempos[0], t1 = tempos[tempos.length - 1], uid = 'g' + (++G_UID);
    const x = t => m.e + (t1 === t0 ? iw / 2 : (t - t0) / (t1 - t0) * iw);
    const y = v => m.t + ih - Math.min(v, topo) / topo * ih;
    let svg = '', defs = '', areas = '', linhas = '';
    for (let i = 0; i <= 4; i++) {   // grade e eixo Y (recessivos)
        const v = topo * i / 4, yy = y(v);
        svg += `<line x1="${m.e}" x2="${m.e + iw}" y1="${yy}" y2="${yy}" class="g-grade"/><text x="${m.e - 6}" y="${yy + 4}" class="g-eixo" text-anchor="end">${fmt(v)}</text>`;
    }
    const nx = Math.min(comDia ? (W < 760 ? 3 : W < 1000 ? 4 : 6) : W < 520 ? 4 : 6, tempos.length);   // com a data o rotulo e mais largo
    for (let i = 0; i < nx; i++) {   // eixo X
        const t = tempos[Math.round(i * (tempos.length - 1) / Math.max(1, nx - 1))];
        svg += `<text x="${x(t)}" y="${H - 8}" class="g-eixo" text-anchor="${i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle'}">${fmtHora(t, comDia)}</text>`;
    }
    const finais = [];
    series.forEach((s, si) => {
        const cor = CORES_SERIE[si % CORES_SERIE.length];
        let d = '', ant = null, trecho = [];
        if (area) defs += `<linearGradient id="${uid}-${si}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cor}" stop-opacity="0.32"/><stop offset="1" stop-color="${cor}" stop-opacity="0"/></linearGradient>`;
        const fecharTrecho = () => {
            if (trecho.length === 1) linhas += `<circle cx="${trecho[0][0]}" cy="${trecho[0][1]}" r="2.5" fill="${cor}"/>`;   // ponto isolado: bolinha
            else if (trecho.length > 1 && area) areas += `<path d="M${trecho[0][0]},${m.t + ih}L${trecho.map(q => q.join(',')).join('L')}L${trecho[trecho.length - 1][0]},${m.t + ih}Z" fill="url(#${uid}-${si})"/>`;
            trecho = [];
        };
        s.valores.forEach((v, i) => {
            if (v == null) { ant = null; fecharTrecho(); return; }
            const salto = ant !== null && tempos[i] - tempos[ant] > passoMs * 2.5;   // NervOS desligado: interrompe a linha
            if (ant === null || salto) fecharTrecho();
            const px = x(tempos[i]).toFixed(1), py = y(v).toFixed(1);
            d += `${ant === null || salto ? 'M' : 'L'}${px},${py}`;
            trecho.push([px, py]);
            ant = i;
        });
        fecharTrecho();
        if (d) linhas += `<path d="${d}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        let ult = null; s.valores.forEach((v, i) => { if (v != null) ult = i; });
        if (ult !== null) finais.push({ si, y: y(s.valores[ult]), x: x(tempos[ult]) });
    });
    svg += (defs ? `<defs>${defs}</defs>` : '') + areas + linhas;
    if (rotular) {   // rotulo direto no fim de cada linha (sem sobrepor)
        finais.sort((a, b) => a.y - b.y);
        for (let i = 1; i < finais.length; i++) if (finais[i].y - finais[i - 1].y < 14) finais[i].y = finais[i - 1].y + 14;
        for (const f of finais) svg += `<circle cx="${f.x}" cy="${f.y}" r="3" fill="${CORES_SERIE[f.si % CORES_SERIE.length]}"/><text x="${m.e + iw + 8}" y="${f.y + 4}" class="g-rotulo">${esc(series[f.si].nome).slice(0, 16)}</text>`;
    }
    svg += `<line class="g-cursor" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" style="display:none"/><rect class="g-alvo" x="${m.e}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/>`;
    const legenda = series.length >= 2 ? `<div class="g-legenda">${series.map((s, i) => `<span><i style="background:${CORES_SERIE[i % CORES_SERIE.length]}"></i>${esc(s.nome)}</span>`).join('')}</div>` : '';
    const resumo = series.map(s => { const l = s.valores.filter(v => v != null); return l.length ? { nome: s.nome, min: Math.min(...l), med: l.reduce((a, b) => a + b, 0) / l.length, max: Math.max(...l) } : null; }).filter(Boolean);
    el.innerHTML = `${legenda}<div class="g-area"><svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(series.map(s => s.nome).join(', '))}">${svg}</svg><div class="g-dica" style="display:none"></div></div>
        <details class="g-tabela"><summary>Ver como tabela</summary><table class="tabela"><thead><tr><th>Série</th><th class="num">Mínimo</th><th class="num">Média</th><th class="num">Máximo</th></tr></thead><tbody>${resumo.map(r => `<tr><td>${esc(r.nome)}</td><td class="num">${fmt(r.min)}</td><td class="num">${fmt(r.med)}</td><td class="num">${fmt(r.max)}</td></tr>`).join('')}</tbody></table></details>`;
    // linha-guia + dica ao passar o mouse
    const caixa = el.querySelector('.g-area'), alvo = el.querySelector('.g-alvo'), cursor = el.querySelector('.g-cursor'), dica = el.querySelector('.g-dica');
    const mover = ev => {
        const r = caixa.getBoundingClientRect();
        if (!r.width) return;   // ainda sem tamanho na tela
        const px = (ev.clientX - r.left) * W / r.width;
        let i = 0, melhor = Infinity;
        tempos.forEach((t, k) => { const dd = Math.abs(x(t) - px); if (dd < melhor) { melhor = dd; i = k; } });
        cursor.setAttribute('x1', x(tempos[i])); cursor.setAttribute('x2', x(tempos[i])); cursor.style.display = '';
        dica.innerHTML = `<b>${fmtHora(tempos[i], true)}</b>` + series.map((s, si) => `<div><i style="background:${CORES_SERIE[si % CORES_SERIE.length]}"></i>${esc(s.nome)} <b>${s.valores[i] == null ? '—' : fmt(s.valores[i])}</b></div>`).join('');
        dica.style.display = '';
        const esq = x(tempos[i]) * r.width / W;
        dica.style.left = Math.min(Math.max(0, esq + 12), r.width - dica.offsetWidth - 4) + 'px';
    };
    alvo.addEventListener('mousemove', mover);
    alvo.addEventListener('mouseleave', () => { cursor.style.display = 'none'; dica.style.display = 'none'; });
}

// barras horizontais (ranking de "quem pesa"): um tom so, valor escrito ao lado; extra = linha de detalhe embaixo
function graficoBarras(el, itens, fmt, extra, vazio = 'Nenhum app rodando no período.') {
    if (!el) return;
    if (!itens.length) { el.innerHTML = `<div class="mu">${vazio}</div>`; return; }
    const max = Math.max(...itens.map(i => i.v), 0.0001);
    el.innerHTML = itens.map(i => `
        <div class="g-barra" title="${esc(i.nome)}: ${fmt(i.v)}${extra ? ' · ' + esc(extra(i)) : ''}">
            <span class="g-nome"><span class="tag">${i.tipo === 'container' ? 'docker' : 'app'}</span>${esc(i.nome)}</span>
            <span class="g-trilho"><i style="width:${Math.max(0.5, 100 * i.v / max)}%"></i></span>
            <b class="g-valor">${fmt(i.v)}</b>
            ${extra ? `<small class="g-barra-extra">${esc(extra(i))}</small>` : ''}
        </div>`).join('');
}

let GRAF = { periodo: '24h', dados: null, pesa: 'mem', vivo: null, tique: 0 };
async function carregarGraficos() {
    if (aba !== 'graficos' || !$('#graf')) return;
    try { GRAF.dados = await api('/api/historico?periodo=' + GRAF.periodo); desenharGraficos(); }
    catch (e) { if (e) $('#g-sis').innerHTML = `<div class=mu>${esc(e.message)}</div>`; }
}
function periodoGraf(p) { GRAF.periodo = p; carregarGraficos(); }

// rede agora (a cada 5 s com a aba aberta): velocidade total no resumo e de cada placa
async function redeAgora() {
    if (aba !== 'graficos' || !$('#graf') || document.hidden) return;
    try { GRAF.vivo = await api('/api/rede'); GRAF.redeFalha = ''; }
    catch (e) {
        GRAF.vivo = null;
        // 404: o NervOS rodando e de antes da medicao da rede (o painel ja foi atualizado, o servidor nao)
        GRAF.redeFalha = e && e.status === 404 ? 'O NervOS que está rodando ainda não mede a rede: reinicie o NervOS (aba Sistema > Reiniciar) para ativar.'
            : `Não foi possível ler as placas de rede agora${e && e.message ? ` (${e.message})` : ''}.`;
    }
    desenharRedeVivo();
}
// por que a rede nao foi medida (servidor sem a rota, ou o motivo que ele mandou)
const textoFalhaRede = () => GRAF.vivo && GRAF.vivo.erro ? `Não foi possível medir a rede: ${GRAF.vivo.erro.replace(/[.\s]+$/, '')}.` : GRAF.redeFalha || '';
function desenharRedeVivo() {
    const v = GRAF.vivo, um = (id, val) => { const e = $(id); if (e) e.textContent = val; };
    um('#g-agora-rx', v && v.rx != null ? fmtBits(v.rx * 8) : '—');
    um('#g-agora-tx', v && v.tx != null ? fmtBits(v.tx * 8) : '—');
    const el = $('#g-placas'); if (!el) return;
    if (!v || (v.erro && !v.placas.length)) { el.innerHTML = `<div class="g-rede-erro">${esc(textoFalhaRede())}</div>`; return; }
    if (!v.placas.length) { el.innerHTML = '<div class="mu">Nenhuma placa de rede física encontrada.</div>'; return; }
    const link = mbps => mbps >= 1000 ? `${+(mbps / 1000).toFixed(1)} Gbps` : `${mbps} Mbps`;
    el.innerHTML = [...v.placas].sort((a, b) => b.ativa - a.ativa).map(p => `
        <div class="g-placa${p.ativa ? '' : ' off'}">
            <span class="g-placa-nome"><b title="${esc(p.nome)}">${esc(p.nome)}</b><small class="mu">${p.ativa ? esc([p.ip, p.mbps ? `link de ${link(p.mbps)}` : ''].filter(Boolean).join(' · ') || 'conectada') : 'desconectada'}</small></span>
            <span class="g-placa-v" title="Recebendo"><i class="g-seta rx">↓</i>${p.rx != null ? fmtBits(p.rx * 8) : '—'}</span>
            <span class="g-placa-v" title="Enviando"><i class="g-seta tx">↑</i>${p.tx != null ? fmtBits(p.tx * 8) : '—'}</span>
        </div>`).join('');
}

function desenharGraficos() {
    const h = GRAF.dados; if (!h || !$('#graf')) return;
    document.querySelectorAll('#graf .g-periodo .usr-aba').forEach(b => b.classList.toggle('on', b.dataset.p === h.periodo));
    const p = h.pontos, sete = h.periodo === '7d', pct = v => `${Math.round(v)}%`;
    const base = { tempos: p.map(x => x.t), passoMs: sete ? 15 * 60000 : 5 * 60000, comDia: sete };
    // resumo do periodo (a rede "agora" vem do /api/rede)
    const estat = l => { l = l.filter(v => v != null); return l.length ? { med: l.reduce((a, b) => a + b, 0) / l.length, max: Math.max(...l) } : null; };
    const cpu = estat(p.map(x => x.cpu)), ram = estat(p.map(x => x.ram)), rx = estat(p.map(x => x.r ? x.r[0] : null)), tx = estat(p.map(x => x.r ? x.r[1] : null));
    const tile = (rot, val, sub, id) => `<div class="proc-stat g-stat"><span class="proc-stat-rot">${rot}</span><b${id ? ` id="${id}"` : ''}>${val}</b><small>${sub}</small></div>`;
    $('#g-resumo').innerHTML = [
        tile('CPU', cpu ? pct(cpu.med) : '—', cpu ? `média · pico ${pct(cpu.max)}` : 'coletando…'),
        tile('Memória', ram ? pct(ram.med) : '—', ram ? `média · pico ${pct(ram.max)}` : 'coletando…'),
        tile('↓ Download', '—', rx ? `pico ${fmtBits(rx.max * 8)}` : 'recebendo agora', 'g-agora-rx'),
        tile('↑ Upload', '—', tx ? `pico ${fmtBits(tx.max * 8)}` : 'enviando agora', 'g-agora-tx'),
        tile('Tráfego total', h.rede ? fmtBytes(h.rede.rx + h.rede.tx) : '—', h.rede ? `↓ ${fmtBytes(h.rede.rx)} · ↑ ${fmtBytes(h.rede.tx)}` : 'medindo…')
    ].join('');
    desenharRedeVivo();   // repoe a velocidade de agora no resumo recem-desenhado
    if (p.length < 2) ['#g-sis', '#g-rede', '#g-disco'].forEach(s => { $(s).innerHTML = AVISO_GRAF; });
    else {
        graficoLinhas($('#g-sis'), { ...base, series: [{ nome: 'CPU', valores: p.map(x => x.cpu) }, { nome: 'Memória', valores: p.map(x => x.ram) }], max: 100, fmt: pct, area: true });
        if (p.some(x => x.r)) graficoLinhas($('#g-rede'), { ...base, series: [{ nome: 'Download', valores: p.map(x => x.r ? x.r[0] * 8 : null) }, { nome: 'Upload', valores: p.map(x => x.r ? x.r[1] * 8 : null) }], fmt: fmtBits, area: true, minTopo: 1e4 });
        else $('#g-rede').innerHTML = textoFalhaRede() ? '<div class="g-rede-erro">A rede não está sendo medida: o motivo aparece logo abaixo, em Placas de rede.</div>' : '<div class="mu">Medindo a rede… o gráfico aparece em alguns minutos.</div>';
        // todos os discos que aparecem no periodo (pendrive que saiu continua no historico); ate 8, os mais cheios
        const ultimo = {}; p.forEach(x => Object.entries(x.d || {}).forEach(([k, v]) => { ultimo[k] = v; }));
        const discos = Object.keys(ultimo).sort((a, b) => ultimo[b] - ultimo[a]).slice(0, 8).sort();
        graficoLinhas($('#g-disco'), { ...base, series: discos.map(d => ({ nome: d, valores: p.map(x => x.d && x.d[d] != null ? x.d[d] : null) })), max: 100, fmt: pct, area: discos.length === 1 });
    }
    desenharPesa();
}

// "quem esta pesando": ranking da media no periodo e a linha do tempo dos 5 primeiros, por memoria, CPU ou rede
function desenharPesa() {
    const h = GRAF.dados; if (!h || !$('#g-top')) return;
    document.querySelectorAll('#graf .g-pesa-abas .usr-aba').forEach(b => b.classList.toggle('on', b.dataset.k === GRAF.pesa));
    const p = h.pontos, sete = h.periodo === '7d', ram = h.memTotalMB;
    const base = { tempos: p.map(x => x.t), passoMs: sete ? 15 * 60000 : 5 * 60000, comDia: sete };
    const chave = t => t.tipo === 'container' ? 'c' : 'a', pct1 = v => `${v.toFixed(1)}%`;
    const linhasApps = (top, pega, fmt, extra = {}) => {
        if (p.length < 2) { $('#g-app').innerHTML = AVISO_GRAF; return; }
        if (!top.length) { $('#g-app').innerHTML = '<div class="mu">Nenhum app rodando no período.</div>'; return; }
        graficoLinhas($('#g-app'), { ...base, ...extra, fmt, series: top.map(t => ({ nome: t.nome, valores: p.map(x => { const v = x[chave(t)] && x[chave(t)][t.nome]; return v ? pega(v) : null; }) })) });
    };
    $('#g-nota').innerHTML = '';
    if (GRAF.pesa === 'cpu') {
        const l = [...h.consumo].sort((a, b) => b.cpu - a.cpu);
        graficoBarras($('#g-top'), l.slice(0, 10).map(c => ({ ...c, v: c.cpu })), pct1);
        $('#g-app-t').textContent = 'CPU ao longo do tempo (% da máquina)';
        linhasApps(l.slice(0, 5), v => v[0], pct1);
    } else if (GRAF.pesa === 'rede') {
        // trafego so dos apps do Docker; os apps do sistema mostram as conexoes abertas
        const dk = h.consumo.filter(c => c.rx != null).map(c => ({ ...c, v: (c.rx + c.tx) * 8 })).sort((a, b) => b.v - a.v);
        graficoBarras($('#g-top'), dk.slice(0, 10), fmtBits, i => `↓ ${fmtBytes(i.rxTotal)} recebidos · ↑ ${fmtBytes(i.txTotal)} enviados no período`, 'Nenhum app do Docker com a rede medida no período.');
        const sis = h.consumo.filter(c => c.conexoes != null).sort((a, b) => b.conexoes - a.conexoes);
        $('#g-nota').innerHTML = (sis.length ? '<h4 class="g-titulo">Apps do sistema <span class="mu">conexões abertas, média no período</span></h4><div id="g-conex"></div>' : '')
            + '<p class="mu g-nota-txt">O Linux não informa quanto cada programa trafega na rede: o tráfego aparece nos apps do Docker, e os apps do sistema mostram quantas conexões estão abertas.</p>';
        if (sis.length) graficoBarras($('#g-conex'), sis.slice(0, 10).map(c => ({ ...c, v: c.conexoes })), v => `${+v.toFixed(1)} ${v >= 0.95 && v < 1.05 ? 'conexão' : 'conexões'}`);
        $('#g-app-t').textContent = 'Rede dos apps do Docker ao longo do tempo (download + upload)';
        linhasApps(dk.slice(0, 5), v => v[2] != null ? (v[2] + (v[3] || 0)) * 8 : null, fmtBits, { minTopo: 1e4 });
    } else {
        const l = [...h.consumo].sort((a, b) => b.mem - a.mem);
        graficoBarras($('#g-top'), l.slice(0, 10).map(c => ({ ...c, v: c.mem })), fmtMB, i => `pico de ${fmtMB(i.memMax)} · ${(100 * i.mem / ram).toFixed(1)}% da memória`);
        $('#g-app-t').textContent = 'Memória ao longo do tempo';
        linhasApps(l.slice(0, 5), v => v[1], fmtMB);
    }
}
window.addEventListener('resize', () => { clearTimeout(GRAF.resize); GRAF.resize = setTimeout(() => { if (aba === 'graficos') desenharGraficos(); }, 200); });

// ---- tarefas agendadas ----
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const TAR_VISTA = { filtro: 'todas', q: '' };
const NOMES_ACAO = { start: 'Iniciar', stop: 'Parar', restart: 'Reiniciar', shutdown: 'Desligar', backup: 'Backup' };
const NOMES_TIPO = { container: 'Container', projeto: 'App do sistema', backup: 'Backup', nervos: 'NervOS', windows: 'Servidor' };
// icones em SVG (cor pelo CSS, currentColor)
const svgTar = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONES_TAREFA = {
    container: svgTar('<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>'),
    projeto: svgTar('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13l-2 2 2 2M12 17h4"/>'),
    backup: svgTar('<path d="M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M3 4h18v3H3zM12 10v7M9 14l3 3 3-3"/>'),
    nervos: svgTar('<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4.5h-4.5"/>'),
    windows: svgTar('<path d="M3 5.5 10.5 4.5v7H3zM13 4.2 21 3v8.5h-8zM3 13h7.5v7L3 19zM13 13h8v8l-8-1.2z"/>'),
    relogio: svgTar('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
};
// "em 2 h 10 min", "em 3 dias"
const emQuanto = iso => {
    const min = Math.round((new Date(iso) - Date.now()) / 60000);
    if (min < 1) return 'em instantes';
    if (min < 60) return `em ${min} min`;
    if (min < 1440) return `em ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
    const d = Math.round(min / 1440); return `em ${d} dia${d > 1 ? 's' : ''}`;
};
const haQuanto = iso => {
    const min = Math.round((Date.now() - new Date(iso)) / 60000);
    if (min < 1) return 'agora há pouco';
    if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.floor(min / 60)} h`;
    const d = Math.round(min / 1440); return d === 1 ? 'ontem' : `há ${d} dias`;
};
const falhouTarefa = t => !t.rodando && t.ultima && !t.ultima.ok;
const FILTROS_TAREFA = { todas: () => true, ativas: t => t.ativa, pausadas: t => !t.ativa, falhas: falhouTarefa };

function filtrarTarefas(f) {
    TAR_VISTA.filtro = f;
    document.querySelectorAll('#tar .tar-filtro').forEach(b => b.classList.toggle('on', b.dataset.f === f));
    listarTarefas();
}
// so o que muda com o tempo/estado: resumo, linha do tempo e cartoes
function desenharTarefas() {
    if (aba !== 'tarefas' || !$('#tar-grade')) return;
    resumoTarefas(); linhaTempoTarefas(); listarTarefas();
}

function resumoTarefas() {
    const ativas = TAREFAS.filter(t => t.ativa), falhas = TAREFAS.filter(falhouTarefa), rodando = TAREFAS.filter(t => t.rodando);
    const prox = ativas.filter(t => t.proxima).sort((a, b) => new Date(a.proxima) - new Date(b.proxima))[0];
    const cartao = (rot, val, sub, cls = '', extra = '') => `<div class="proc-stat tar-stat ${cls}"${extra}><span class="proc-stat-rot">${rot}</span><b>${val}</b><small>${sub}</small></div>`;
    $('#tar-resumo').innerHTML = cartao('Ativas', `${ativas.length}<span class="mu"> / ${TAREFAS.length}</span>`, TAREFAS.length - ativas.length ? `${TAREFAS.length - ativas.length} pausada${TAREFAS.length - ativas.length > 1 ? 's' : ''}` : 'todas ligadas')
        + cartao('Próxima', prox ? esc(emQuanto(prox.proxima)) : '—', prox ? `${esc(prox.nome)} · ${esc(fmtHora(prox.proxima, true))}` : 'nada agendado', 'tar-stat-prox', prox ? ` onclick="focarTarefa(${q(prox.id)})" title="Ver a tarefa"` : '')
        + (rodando.length ? cartao('Rodando agora', rodando.length, esc(rodando.map(t => t.nome).join(', ')), 'tar-stat-rodando')
            : cartao('Com falha', falhas.length, falhas.length ? 'na última execução' : 'tudo certo', falhas.length ? 'cheio' : 'tar-stat-ok', falhas.length ? ` onclick="filtrarTarefas('falhas')" title="Mostrar só as que falharam"` : ''));
    for (const [k, f] of Object.entries(FILTROS_TAREFA)) { const n = $('#tar-n-' + k); if (n) n.textContent = TAREFAS.filter(f).length; }
}

// faixa das proximas 24 h: cada tarefa ativa aparece no horario da proxima execucao (relogio do servidor)
function linhaTempoTarefas() {
    const el = $('#tar-tempo'); if (!el) return;
    const agora = Date.now(), DIA = 864e5, pos = ms => (ms - agora) / DIA * 100;
    const marcas = TAREFAS.filter(t => t.ativa && t.proxima && new Date(t.proxima) - agora < DIA).map(t => ({ t, p: pos(new Date(t.proxima).getTime()) })).sort((a, b) => a.p - b.p);
    let ticks = '';
    const h0 = new Date(agora); h0.setMinutes(0, 0, 0);
    for (let k = 1; k <= 24; k++) {
        const d = new Date(h0.getTime() + k * 36e5), p = pos(d.getTime());
        if (p > 100) break;
        const forte = d.getHours() % 6 === 0;
        ticks += `<i class="tar-tick${forte ? ' forte' : ''}" style="left:${p.toFixed(2)}%">${d.getHours() % 3 === 0 && p > 8 && p < 96 ? `<span>${d.getHours() === 0 ? DIAS[d.getDay()] : String(d.getHours()).padStart(2, '0') + 'h'}</span>` : ''}</i>`;
    }
    // marcas no mesmo horario (ou muito perto) sobem uma linha
    const nivel = [];
    el.innerHTML = `<div class="tar-tempo-cab"><b>Próximas 24 horas</b><span class="mu">${marcas.length ? `${marcas.length} execuç${marcas.length > 1 ? 'ões' : 'ão'} programada${marcas.length > 1 ? 's' : ''}` : 'nenhuma execução programada'}</span></div>
        <div class="tar-trilho"><i class="tar-agora" title="Agora"><span>agora</span></i>${ticks}${marcas.map(({ t, p }) => {
            let n = 0; while (nivel[n] != null && p - nivel[n] < 5) n++; nivel[n] = p;
            return `<button class="tar-marca tipo-${t.alvo.tipo}${t.rodando ? ' rodando' : ''}" style="left:${p.toFixed(2)}%;--n:${Math.min(n, 3)}" onclick="focarTarefa(${q(t.id)})" title="${esc(t.nome)} · ${esc(fmtHora(t.proxima, true))} (${esc(emQuanto(t.proxima))})"><span>${esc(t.hora)}</span></button>`;
        }).join('')}</div>`;
}

const cartaoTarefa = t => {
    const tipo = t.alvo.tipo, falhou = falhouTarefa(t), u = t.ultima;
    const ultima = t.rodando ? '<span class="tar-status rodando"><i class="pulso"></i>rodando…</span>'
        : u ? `<span class="tar-status ${u.ok ? 'ok' : 'erro'}">${u.ok ? '✔ concluída' : '✖ falhou'}</span><small title="${esc(fmtHora(u.em, true))}${u.msg && u.msg !== 'ok' ? ' · ' + esc(u.msg) : ''}">${esc(haQuanto(u.em))}</small>`
        : '<span class="tar-status">ainda não rodou</span>';
    return `<article class="tar-item tipo-${tipo}${t.ativa ? '' : ' inativa'}${t.rodando ? ' rodando' : ''}${falhou ? ' falhou' : ''}" id="tar-${esc(t.id)}">
        <div class="tar-cab">
            <span class="tar-ic" title="${NOMES_TIPO[tipo] || ''}">${ICONES_TAREFA[tipo] || ICONES_TAREFA.relogio}</span>
            <div class="tar-nome"><b title="${esc(t.nome)}">${esc(t.nome)}</b><small title="${esc(t.descricao)}">${esc(t.nome !== t.descricao ? t.descricao : NOMES_TIPO[tipo] || '')}</small></div>
            <label class="chave" title="${t.ativa ? 'Pausar' : 'Ativar'} a tarefa"><input type="checkbox" ${t.ativa ? 'checked' : ''} onchange="alternarTarefa(${q(t.id)}, this.checked)" aria-label="Tarefa ativa"><i></i></label>
        </div>
        <div class="tar-quando">
            <span class="tar-hora">${esc(t.hora)}</span>
            <div class="tar-dias-col"><span class="tar-dias" title="${esc(diasTexto(t.dias))}">${DIAS.map((d, i) => `<i class="${t.dias.includes(i) ? 'on' : ''}" title="${DIAS_LONGOS[i]}">${d[0]}</i>`).join('')}</span><small>${esc(diasTexto(t.dias))}</small></div>
            <span class="tar-acao a-${esc(t.acao)}">${NOMES_ACAO[t.acao] || esc(t.acao)}</span>
        </div>
        <div class="tar-info">
            <div><span class="tar-rot">Próxima</span>${t.proxima ? `<b>${esc(emQuanto(t.proxima))}</b><small>${esc(fmtHora(t.proxima, true))}</small>` : `<b class="mu">${t.ativa ? '—' : 'pausada'}</b>`}</div>
            <div><span class="tar-rot">Última execução</span>${ultima}</div>
        </div>
        ${falhou && u.msg ? `<div class="tar-erro" title="${esc(u.msg)}">${esc(String(u.msg).slice(0, 160))}</div>` : ''}
        <div class="tar-acoes">
            ${t.rodando ? '<button class="btn" disabled>Executando…</button>' : `<button class="btn tar-exec" onclick="executarTarefa(${q(t.id)}, this)" title="Rodar agora, sem esperar o horário">▶ Executar</button>`}
            ${tipo === 'windows' ? '<button class="btn" onclick="cancelarWindows(this)" title="Cancela um reinício/desligamento do servidor que já está na contagem de 60 s">Cancelar</button>' : ''}
            <span class="tar-esp"></span>
            <button class="btn ic" onclick="modalTarefa(${q(t.id)})" title="Editar" aria-label="Editar">✎</button>
            <button class="btn ic d" onclick="excluirTarefa(${q(t.id)})" title="Excluir" aria-label="Excluir">🗑</button>
        </div>
    </article>`;
};

function listarTarefas() {
    const g = $('#tar-grade'); if (!g) return;
    const f = TAR_VISTA.q.trim().toLowerCase();
    // rodando e com falha primeiro, depois pela proxima execucao; pausadas no fim
    const ordem = t => t.rodando ? 0 : falhouTarefa(t) ? 1 : t.ativa ? 2 : 3;
    const l = TAREFAS.filter(FILTROS_TAREFA[TAR_VISTA.filtro] || FILTROS_TAREFA.todas)
        .filter(t => !f || t.nome.toLowerCase().includes(f) || t.descricao.toLowerCase().includes(f))
        .sort((a, b) => ordem(a) - ordem(b) || (a.proxima ? new Date(a.proxima) : Infinity) - (b.proxima ? new Date(b.proxima) : Infinity) || a.nome.localeCompare(b.nome, 'pt-BR'));
    g.innerHTML = l.map(cartaoTarefa).join('') || `<div class="mu tar-nada">Nenhuma tarefa ${f ? 'encontrada para essa busca' : TAR_VISTA.filtro === 'falhas' ? 'com falha' : TAR_VISTA.filtro === 'pausadas' ? 'pausada' : 'ativa'}.</div>`;
}

// leva ate o cartao (vindo da linha do tempo ou do resumo) e pisca
function focarTarefa(id) {
    if (TAR_VISTA.filtro !== 'todas' || TAR_VISTA.q) { TAR_VISTA.q = ''; const i = $('#tar-q'); if (i) i.value = ''; filtrarTarefas('todas'); }
    const c = document.getElementById('tar-' + id); if (!c) return;
    c.scrollIntoView({ behavior: 'smooth', block: 'center' });
    c.classList.remove('foco'); void c.offsetWidth; c.classList.add('foco');
}
const diasTexto = d => d.length === 7 ? 'Todos os dias' : d.join() === '1,2,3,4,5' ? 'Dias úteis' : d.join() === '0,6' ? 'Fim de semana' : d.map(i => DIAS[i]).join(', ');
let TAREFAS = [];

async function modalTarefa(id) {
    let alvos;
    try { alvos = await api('/api/tarefas/alvos'); } catch (e) { if (e) alert(e.message); return; }
    const t = id ? TAREFAS.find(x => x.id === id) : { nome: '', alvo: { tipo: alvos.containers.length ? 'container' : 'projeto', nome: '' }, acao: 'restart', hora: '05:00', dias: [0, 1, 2, 3, 4, 5, 6], ativa: true };
    if (!t) return;
    // app que ja estava na tarefa mas nao existe mais continua na lista
    if (t.alvo.tipo === 'container' && t.alvo.nome && !alvos.containers.includes(t.alvo.nome)) alvos.containers.push(t.alvo.nome);
    if (t.alvo.tipo === 'projeto' && t.alvo.nome && !alvos.projetos.includes(t.alvo.nome)) alvos.projetos.push(t.alvo.nome);
    const b = t.backup || { fonte: 'pasta', origem: '', destino: '', manter: 7, parar: false };
    if (b.fonte === 'container' && b.origem && !alvos.containers.includes(b.origem)) alvos.containers.push(b.origem);
    if (b.fonte === 'volume' && b.origem && !alvos.volumes.includes(b.origem)) alvos.volumes.push(b.origem);
    const opcoes = (l, sel) => l.length ? l.map(n => `<option ${sel === n ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option value="">(nenhum disponível)</option>';
    modalConfirmar(id ? 'Editar tarefa' : 'Nova tarefa', `
        <label class="mu">Nome (opcional)</label>
        <input id="tf-nome" value="${esc(t.nome)}" maxlength="60" placeholder="ex.: Reiniciar o servidor de madrugada">
        <div class="form-grid" style="margin-top:6px;">
            <label class="mu">Controlar</label>
            <select id="tf-tipo" onchange="alvosTarefa()">
                <option value="container" ${t.alvo.tipo === 'container' ? 'selected' : ''}>Container (Docker)</option>
                <option value="projeto" ${t.alvo.tipo === 'projeto' ? 'selected' : ''}>App do sistema (Projetos)</option>
                ${alvos.backup || t.alvo.tipo === 'backup' ? `<option value="backup" ${t.alvo.tipo === 'backup' ? 'selected' : ''}>Backup (pasta, container ou volume)</option>` : ''}
                ${alvos.nervos || t.alvo.tipo === 'nervos' ? `<option value="nervos" ${t.alvo.tipo === 'nervos' ? 'selected' : ''}>O próprio NervOS</option>` : ''}
                ${alvos.windows || t.alvo.tipo === 'windows' ? `<option value="windows" ${t.alvo.tipo === 'windows' ? 'selected' : ''}>O Servidor (reiniciar / desligar o Linux)</option>` : ''}
            </select>
            <span id="tf-l-app" style="display:contents"><label class="mu">App</label><select id="tf-app"></select></span>
            <span id="tf-l-acao" style="display:contents"><label class="mu">Ação</label><select id="tf-acao"></select></span>
            <label class="mu">Horário</label><input id="tf-hora" type="time" value="${esc(t.hora)}" style="max-width:140px;">
        </div>
        <div id="tf-backup" style="display:none">
            <div class="sec">Backup</div>
            <div class="form-grid">
                <label class="mu">Do quê</label>
                <select id="tf-bk-fonte" onchange="alvosTarefa()">
                    <option value="pasta" ${b.fonte === 'pasta' ? 'selected' : ''}>Uma pasta do PC (.zip)</option>
                    <option value="container" ${b.fonte === 'container' ? 'selected' : ''}>Os dados de um container (.tar.gz)</option>
                    ${alvos.volumes.length || b.fonte === 'volume' ? `<option value="volume" ${b.fonte === 'volume' ? 'selected' : ''}>Um volume do Docker (.tar.gz)</option>` : ''}
                </select>
                <span id="tf-bk-l-pasta" style="display:contents"><label class="mu">Pasta</label><input id="tf-bk-pasta" value="${esc(b.fonte === 'pasta' ? b.origem : '')}" placeholder="ex.: /srv/jogos/mundos" autocomplete="off"></span>
                <span id="tf-bk-l-cont" style="display:contents"><label class="mu">Container</label><select id="tf-bk-cont">${opcoes(alvos.containers, b.fonte === 'container' ? b.origem : '')}</select></span>
                <span id="tf-bk-l-vol" style="display:contents"><label class="mu">Volume</label><select id="tf-bk-vol">${opcoes(alvos.volumes, b.fonte === 'volume' ? b.origem : '')}</select></span>
                <label class="mu">Salvar em</label><input id="tf-bk-destino" value="${esc(b.destino)}" placeholder="ex.: /mnt/backups/mundos" autocomplete="off">
                <label class="mu">Guardar</label><div class="faixa-porta"><input id="tf-bk-manter" type="number" min="1" max="100" value="${esc(b.manter)}"><span class="mu">últimas cópias (as mais antigas são apagadas)</span></div>
            </div>
            <label class="check" id="tf-bk-l-parar"><input id="tf-bk-parar" type="checkbox" ${b.parar ? 'checked' : ''}> <span>Parar o container durante o backup (evita arquivos pela metade, ex.: mundo do Minecraft); ele volta a ligar no fim</span></label>
            <div class="mu">Cada cópia vira um arquivo <code>${esc(b.prefixo || 'nome-da-tarefa')}-AAAA-MM-DD_HH-MM</code> na pasta escolhida. Container e volume usam um container auxiliar (alpine) e precisam do Docker rodando.</div>
        </div>
        <div id="tf-windows" style="display:none">
            <label class="check"><input id="tf-win-pend" type="checkbox" ${t.soSePendente ? 'checked' : ''}> <span>Só reiniciar se o servidor estiver pedindo reinício (reboot-required)</span></label>
            <div class="mu">O servidor avisa e espera 60 s antes de reiniciar. Para os apps voltarem sozinhos, ative <b>Sistema &gt; NervOS abre com o sistema</b>.</div>
        </div>
        <div class="perm-topo"><b>Dias</b><span class="mu"><a onclick="diasTarefa([0,1,2,3,4,5,6])">todos</a> · <a onclick="diasTarefa([1,2,3,4,5])">dias úteis</a> · <a onclick="diasTarefa([0,6])">fim de semana</a></span></div>
        <div class="dias-tarefa">${DIAS.map((d, i) => `<label class="check" title="${DIAS_LONGOS[i]}"><input type="checkbox" class="tf-dia" value="${i}" ${t.dias.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
        <label class="check"><input id="tf-ativa" type="checkbox" ${t.ativa ? 'checked' : ''}> Tarefa ativa</label>
        <div class="mu">Os horários seguem o relógio do servidor. Se o NervOS estiver desligado no horário, a tarefa não roda naquele dia.</div>`,
        'Salvar', async () => {
            const tipo = $('#tf-tipo').value, fonte = $('#tf-bk-fonte').value;
            const corpo = {
                nome: $('#tf-nome').value, alvo: { tipo, nome: $('#tf-app').value }, acao: tipo === 'backup' ? 'backup' : $('#tf-acao').value,
                hora: $('#tf-hora').value, dias: [...document.querySelectorAll('#confirm-modal .tf-dia:checked')].map(i => Number(i.value)), ativa: $('#tf-ativa').checked,
                soSePendente: $('#tf-win-pend').checked
            };
            if (tipo === 'backup') corpo.backup = {
                fonte, origem: fonte === 'pasta' ? $('#tf-bk-pasta').value : fonte === 'container' ? $('#tf-bk-cont').value : $('#tf-bk-vol').value,
                destino: $('#tf-bk-destino').value, manter: Number($('#tf-bk-manter').value), parar: $('#tf-bk-parar').checked,
                prefixo: b.prefixo   // continua o mesmo ao editar: as copias antigas seguem sendo reconhecidas
            };
            await api(id ? '/api/tarefas/' + id : '/api/tarefas', { method: id ? 'PUT' : 'POST', body: JSON.stringify(corpo) });
            render();
        }, 'modal-md');
    TAREFA_ALVOS = alvos; TAREFA_ATUAL = t;
    alvosTarefa();
}
let TAREFA_ALVOS = null, TAREFA_ATUAL = null;
function alvosTarefa() {
    const tipo = $('#tf-tipo').value, app = $('#tf-app'), acao = $('#tf-acao');
    const mostrar = (sel, v, modo = 'contents') => { const el = $(sel); if (el) el.style.display = v ? modo : 'none'; };
    const comApp = tipo === 'container' || tipo === 'projeto';
    mostrar('#tf-l-app', comApp);
    mostrar('#tf-l-acao', tipo !== 'backup');
    mostrar('#tf-backup', tipo === 'backup', 'block');
    mostrar('#tf-windows', tipo === 'windows', 'block');
    const lista = tipo === 'container' ? TAREFA_ALVOS.containers : tipo === 'projeto' ? TAREFA_ALVOS.projetos : [];
    app.innerHTML = !comApp ? '<option value="">—</option>' : lista.length ? lista.map(n => `<option ${TAREFA_ATUAL.alvo.nome === n ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option value="">(nenhum disponível)</option>';
    const acoes = tipo === 'nervos' ? [['restart', 'Reiniciar']] : tipo === 'windows' ? [['restart', 'Reiniciar'], ['shutdown', 'Desligar']] : [['start', 'Iniciar'], ['stop', 'Parar'], ['restart', 'Reiniciar']];
    const atual = acao.value || TAREFA_ATUAL.acao;
    acao.innerHTML = acoes.map(([v, n]) => `<option value="${v}" ${atual === v ? 'selected' : ''}>${n}</option>`).join('');
    const fonte = $('#tf-bk-fonte').value;
    mostrar('#tf-bk-l-pasta', fonte === 'pasta'); mostrar('#tf-bk-l-cont', fonte === 'container'); mostrar('#tf-bk-l-vol', fonte === 'volume');
    mostrar('#tf-bk-l-parar', fonte === 'container', 'flex');
}
function diasTarefa(l) { document.querySelectorAll('#confirm-modal .tf-dia').forEach(c => { c.checked = l.includes(Number(c.value)); }); }

async function alternarTarefa(id, ativa) {
    const t = TAREFAS.find(x => x.id === id); if (!t) return;
    const c = document.getElementById('tar-' + id); if (c) c.classList.toggle('inativa', !ativa);
    try { await api('/api/tarefas/' + id, { method: 'PUT', body: JSON.stringify({ ativa }) }); } catch (e) { if (e) alert(e.message); }   // so o interruptor: nao desfaz edicao de outra pessoa
    render();
}
async function executarTarefa(id, b) {
    b.disabled = true; b.textContent = 'Executando…';
    try {
        const r = await api(`/api/tarefas/${id}/executar`, { method: 'POST' });
        if (!r.ok) alert('A tarefa falhou: ' + r.msg);
        else if (r.emSegundoPlano) acompanharTarefa(id);
    } catch (e) { if (e) alert(e.message); }
    render();
}
// backup rodando: atualiza a lista ate terminar (a cada 3 s, enquanto estiver na aba)
function acompanharTarefa(id) {
    setTimeout(async () => {
        if (aba !== 'tarefas') return;
        await render();
        const t = TAREFAS.find(x => x.id === id);
        if (t && t.rodando) acompanharTarefa(id);
    }, 3000);
}
async function cancelarWindows(b) {
    b.disabled = true;
    try { await api('/api/sistema/windows/cancelar', { method: 'POST' }); alert('Reinício/desligamento do servidor cancelado.'); }
    catch (e) { if (e) alert(e.message); }
    b.disabled = false;
}
function excluirTarefa(id) {
    const t = TAREFAS.find(x => x.id === id) || { nome: id };
    modalConfirmar('Excluir tarefa', `<p>Excluir a tarefa <b>${esc(t.nome)}</b>?</p>`, 'Excluir', async () => { await api('/api/tarefas/' + id, { method: 'DELETE' }); render(); });
}

// ---- atividades ----
const TIPOS_ATIV = { login: 'Login', containers: 'Containers', projetos: 'Projetos', loja: 'Loja', arquivos: 'Arquivos', usuarios: 'Usuários', sistema: 'Sistema', tarefas: 'Tarefas', processos: 'Processos' };
const ICONES_ATIV = {
    login: svgTar('<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M16 7l3 3M14 9l2 2"/>'),
    containers: ICONES_TAREFA.container, projetos: ICONES_TAREFA.projeto, tarefas: ICONES_TAREFA.relogio,
    loja: svgTar('<path d="M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'),
    arquivos: svgTar('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    usuarios: svgTar('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14a6.5 6.5 0 0 1 3 6"/>'),
    sistema: svgTar('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
    processos: svgTar('<path d="M3 12h4l3-7 4 14 3-7h4"/>'),
};
let ATIV = { q: '', usuario: '', tipo: '', falhas: '', pag: 1 }, ATIV_BUSCA = null, ATIV_ITENS = [];

// a mesma pessoa tem sempre a mesma cor
const avatarAtiv = u => { let h = 0; for (const c of u.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return `<i class="ativ-av" style="--h:${h}" aria-hidden="true">${esc((u[0] || '?').toUpperCase())}</i>`; };
// destaca o termo buscado no texto (tudo escapado)
const marcarAtiv = (t, termo) => {
    t = String(t); const k = (termo || '').trim().toLowerCase(); if (!k) return esc(t);
    const low = t.toLowerCase(); let i = 0, j, out = '';
    while ((j = low.indexOf(k, i)) >= 0) { out += esc(t.slice(i, j)) + `<mark>${esc(t.slice(j, j + k.length))}</mark>`; i = j + k.length; }
    return out + esc(t.slice(i));
};
const diaAtiv = iso => {
    const d = new Date(iso), h = new Date(); d.setHours(0, 0, 0, 0); h.setHours(0, 0, 0, 0);
    const n = Math.round((h - d) / 864e5), longo = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    return n === 0 ? ['Hoje', longo] : n === 1 ? ['Ontem', longo] : [longo, d.getFullYear() !== h.getFullYear() ? String(d.getFullYear()) : ''];
};
const itemAtiv = a => {
    const d = new Date(a.em), falhou = a.ok === false, nomeTipo = TIPOS_ATIV[a.tipo] || a.tipo;
    return `<div class="ativ-item at-${esc(a.tipo)}${falhou ? ' falhou' : ''}">
            <time class="ativ-hora" title="${esc(d.toLocaleString('pt-BR'))}">${esc(d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</time>
            <span class="ativ-ic" title="${esc(nomeTipo)}">${ICONES_ATIV[a.tipo] || ICONES_TAREFA.relogio}</span>
            <div class="ativ-corpo">
                <div class="ativ-linha"><a class="ativ-usu" onclick="filtrarAtiv('usuario', ${q(a.usuario)})" title="Ver só as atividades de ${esc(a.usuario)}">${avatarAtiv(a.usuario)}${esc(a.usuario)}</a> <span class="ativ-txt">${marcarAtiv(a.texto, ATIV.q)}</span></div>
                <div class="ativ-meta"><a onclick="filtrarAtiv('tipo', ${q(a.tipo)})" title="Ver só ${esc(nomeTipo)}">${esc(nomeTipo)}</a><span>${esc(haQuanto(a.em))}</span>${falhou ? '<b class="ativ-falha">falhou</b>' : ''}</div>
            </div>
        </div>`;
};

// campo: usuario | tipo | falhas; clicar de novo no mesmo filtro tira o filtro (exceto vindo do select/botao)
function filtrarAtiv(campo, v, direto) {
    ATIV[campo] = !direto && ATIV[campo] === v ? '' : v;
    const s = $('#at-u'); if (s) s.value = ATIV.usuario;
    const f = $('#at-falhas'); if (f) f.classList.toggle('on', !!ATIV.falhas);
    carregarAtividades();
}

function resumoAtiv(r) {
    const s = r.resumo; if (!s) return;
    const cartao = (rot, val, sub, cls = '', extra = '') => `<div class="proc-stat tar-stat ${cls}"${extra}><span class="proc-stat-rot">${rot}</span><b>${val}</b><small>${sub}</small></div>`;
    const max = Math.max(1, ...s.dias.map(d => d.n));
    const nomeDia = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }); };
    $('#at-resumo').innerHTML = cartao('Últimas 24 h', s.h24, `ação${s.h24 === 1 ? '' : 'ões'} no painel`)
        + cartao('Falhas (24 h)', s.falhas24, s.falhas24 ? 'clique para ver' : 'nenhuma', s.falhas24 ? 'cheio' : 'tar-stat-ok', s.falhas24 ? ` onclick="filtrarAtiv('falhas', '1', true)" title="Mostrar só as falhas"` : '')
        + cartao('Pessoas (24 h)', s.pessoas24, s.pessoas24 === 1 ? 'usou o painel' : 'usaram o painel')
        + `<div class="proc-stat ativ-grafico"><span class="proc-stat-rot">Últimos 14 dias</span>
            <div class="ativ-barras">${s.dias.map((d, i) => `<i class="${i === s.dias.length - 1 ? 'hoje' : ''}" style="--v:${Math.max(d.n ? 6 : 2, d.n / max * 100).toFixed(0)}%;--f:${d.n ? (d.falhas / d.n * 100).toFixed(0) : 0}%" title="${esc(nomeDia(d.dia))}: ${d.n} atividade${d.n === 1 ? '' : 's'}${d.falhas ? `, ${d.falhas} com falha` : ''}"></i>`).join('')}</div>
            <small class="ativ-barras-leg"><span>${esc(nomeDia(s.dias[0].dia))}</span><span>hoje</span></small></div>`;
    // chips de tipo com a quantidade de cada (so os que ja aconteceram)
    const tipos = Object.keys(TIPOS_ATIV).filter(k => s.porTipo[k] || ATIV.tipo === k), total = Object.values(s.porTipo).reduce((a, n) => a + n, 0);
    $('#at-tipos').innerHTML = `<button class="ativ-chip${ATIV.tipo ? '' : ' on'}" onclick="filtrarAtiv('tipo', '', true)">Todos <span>${total}</span></button>`
        + tipos.map(k => `<button class="ativ-chip at-${k}${ATIV.tipo === k ? ' on' : ''}" onclick="filtrarAtiv('tipo', '${k}', true)">${ICONES_ATIV[k]}${TIPOS_ATIV[k]} <span>${s.porTipo[k] || 0}</span></button>`).join('');
}

async function carregarAtividades(mais) {
    const t = $('#at-t'); if (!t) return;
    const pag = mais ? ATIV.pag + 1 : 1;
    try {
        const r = await api('/api/atividades?' + new URLSearchParams({ q: ATIV.q, usuario: ATIV.usuario, tipo: ATIV.tipo, falhas: ATIV.falhas, pag, por: 50 }));
        if (!$('#at-t')) return;
        if (mais && r.pagina !== pag) return;   // a lista encolheu no meio: nada novo para juntar
        ATIV.pag = r.pagina;
        ATIV_ITENS = mais ? ATIV_ITENS.concat(r.itens) : r.itens;
        const sel = $('#at-u');
        if (sel && document.activeElement !== sel) sel.innerHTML = '<option value="">Todos os usuários</option>' + [...new Set([...r.usuarios, ATIV.usuario].filter(Boolean))].map(u => `<option ${ATIV.usuario === u ? 'selected' : ''}>${esc(u)}</option>`).join('');
        resumoAtiv(r);
        // agrupa por dia
        let html = '', diaAtual = '';
        for (const a of ATIV_ITENS) {
            const [tit, sub] = diaAtiv(a.em);
            if (tit !== diaAtual) { html += `${diaAtual ? '</div></section>' : ''}<section class="ativ-dia"><h4 class="ativ-dia-tit"><span>${esc(tit)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</h4><div class="ativ-lista">`; diaAtual = tit; }
            html += itemAtiv(a);
        }
        const filtrado = ATIV.q || ATIV.usuario || ATIV.tipo || ATIV.falhas;
        t.innerHTML = html ? html + '</div></section>' : `<div class="ativ-vazio"><b>${filtrado ? 'Nenhuma atividade com esses filtros' : 'Nenhuma atividade ainda'}</b>${filtrado ? `<button class="btn" onclick="limparAtiv()">Limpar filtros</button>` : '<span class="mu">Tudo o que for feito no painel aparece aqui.</span>'}</div>`;
        $('#at-n').textContent = `${r.total} atividade${r.total === 1 ? '' : 's'}${filtrado ? ' encontrada' + (r.total === 1 ? '' : 's') : ''}`;
        $('#at-pag').innerHTML = r.pagina < r.paginas ? `<button class="btn" onclick="this.disabled=true;carregarAtividades(true)">Carregar mais <span class="mu">(${r.total - ATIV_ITENS.length} restantes)</span></button>`
            : ATIV_ITENS.length > 8 ? '<span class="mu">Fim do registro</span>' : '';
        const v = $('#at-vivo'); if (v) v.innerHTML = ATIV.pag === 1 ? '<i class="pulso"></i> ao vivo' : '<i class="pulso parado"></i> pausado (volte ao topo para atualizar)';
    } catch (e) { if (e && $('#at-t')) t.innerHTML = `<div class="mu ativ-vazio">${esc(e.message)}</div>`; }
}
function limparAtiv() {
    Object.assign(ATIV, { q: '', usuario: '', tipo: '', falhas: '' });
    const i = $('#at-q'); if (i) i.value = '';
    filtrarAtiv('tipo', '', true);
}

// ---- Meus apps: atalhos dos apps web com online/offline, favoritos no topo e links extras ----
let ATALHOS = null, ATALHOS_Q = '';
// {host} nos links extras vira o endereco usado para abrir o painel
const urlLink = u => String(u).replace(/\{host\}/g, location.hostname);
const urlApp = l => `${l.esquema}://${location.hostname}:${l.porta}`;
const estadoApp = a => a.online ? ['online', ''] : a.ligado ? ['sem resposta', 'offline'] : ['desligado', 'offline'];
// icones grandes, como a tela inicial de um celular: clicar abre o app; a estrela fixa no topo
let ATALHOS_F = '';   // filtro: '' todos, 'on' online, 'fav' favoritos
const hostLink = u => { try { return new URL(urlLink(u)).host; } catch { return urlLink(u); } };
const estrelaAtalho = (chave, nome) => {
    const fav = ATALHOS.favoritos.includes(chave);
    return `<button class="ma-estrela${fav ? ' on' : ''}" onclick="favoritar(${q(chave)})" title="${fav ? 'Tirar dos favoritos' : 'Favoritar (fica no topo)'}" aria-label="${fav ? 'Tirar dos favoritos' : 'Favoritar'}: ${esc(nome)}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button>`;
};
const cardAtalho = a => {
    const [txt, cls] = estadoApp(a), nome = tituloApp(a), l0 = a.links[0];
    const estado = a.online ? 'on' : a.ligado ? 'alerta' : 'off';
    return `<div class="ma-tile est-${estado}">
        <a class="ma-abrir" href="${esc(urlApp(l0))}" target="_blank" rel="noopener" title="Abrir ${esc(rotuloApp(a))} (${esc(urlApp(l0))})${a.ligado && !a.online ? ' · ligado, mas a porta não respondeu' : ''}">
            <span class="ma-ic">${iconeApp(a.icone, a.tipo === 'container' ? '📦' : '⚙️')}<i class="ma-ponto" aria-hidden="true"></i></span>
            <b class="ma-nome">${esc(nome)}</b>
            <span class="ma-estado ${cls}">${txt}</span>
        </a>
        ${a.links.length > 1 ? `<div class="ma-portas">${a.links.map(l => `<a class="cnt-porta" href="${esc(urlApp(l))}" target="_blank" rel="noopener" title="Abrir ${esc(urlApp(l))}">:${esc(l.porta)}</a>`).join('')}</div>` : ''}
        ${a.ligado ? `<div class="ma-mem">${barraMem([a.chave])}</div>` : ''}
        ${estrelaAtalho(a.chave, nome)}
    </div>`;
};
const cardLink = l => {
    const chave = 'l:' + l.id;
    return `<div class="ma-tile ma-link">
        <a class="ma-abrir" href="${esc(urlLink(l.url))}" target="_blank" rel="noopener" title="${esc(l.desc ? l.desc + ' · ' : '')}${esc(urlLink(l.url))}">
            <span class="ma-ic"><span class="app-ic app-sem-logo ma-link-ic">${svgTar('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>')}</span></span>
            <b class="ma-nome">${esc(l.nome)}</b>
            <span class="ma-estado">${esc(l.desc || hostLink(l.url))}</span>
        </a>
        ${estrelaAtalho(chave, l.nome)}
        ${pode('atalhos.gerenciar') ? `<button class="ma-remover" onclick="removerLink(${q(l.id)}, ${q(l.nome)})" title="Remover este link" aria-label="Remover o link ${esc(l.nome)}">✕</button>` : ''}
    </div>`;
};
function filtrarAtalhos(f) { ATALHOS_F = f; desenharAtalhos(); }
function desenharAtalhos() {
    const el = $('#ma-lista'); if (!el || !ATALHOS) return;
    const termo = ATALHOS_Q.trim().toLowerCase();
    const bate = (...t) => !termo || t.join(' ').toLowerCase().includes(termo);
    const fav = k => ATALHOS.favoritos.includes(k);
    const todos = [
        ...ATALHOS.apps.map(a => ({ chave: a.chave, app: true, on: a.online, ok: bate(a.nome, a.titulo, a.links.map(l => l.porta).join(' ')), html: () => cardAtalho(a) })),
        ...ATALHOS.links.map(l => ({ chave: 'l:' + l.id, app: false, on: true, ok: bate(l.nome, l.desc, l.url), html: () => cardLink(l) }))
    ];
    const n = { '': todos.length, on: ATALHOS.apps.filter(a => a.online).length, fav: todos.filter(i => fav(i.chave)).length };
    document.querySelectorAll('#ma-filtros [data-f]').forEach(b => { b.classList.toggle('on', b.dataset.f === ATALHOS_F); b.setAttribute('aria-selected', b.dataset.f === ATALHOS_F); b.lastElementChild.textContent = n[b.dataset.f]; });
    const itens = todos.filter(i => i.ok && (!ATALHOS_F || (ATALHOS_F === 'on' ? i.app && i.on : fav(i.chave))));
    const online = n.on, total = ATALHOS.apps.length;
    $('#ma-n').innerHTML = total ? `<span class="pulso${online ? '' : ' parado'}"></span>${online} de ${total} app${total === 1 ? '' : 's'} online` : '';
    const grade = (titulo, l) => l.length ? `<div class="ma-sec">${titulo} <span>${l.length}</span></div><div class="ma-grade">${l.map(i => i.html()).join('')}</div>` : '';
    const favs = itens.filter(i => fav(i.chave)), resto = itens.filter(i => !fav(i.chave));
    const html = grade('★ Favoritos', favs) + grade(favs.length ? 'Outros apps' : 'Apps', resto.filter(i => i.app)) + grade('Links', resto.filter(i => !i.app))
        + (!itens.length ? `<div class="cnt-vazio">${svgTar(ICONES_INI.atalhos)}<b>${termo || ATALHOS_F ? 'Nada encontrado' : 'Nenhum app com página web ainda'}</b><span class="mu">${termo || ATALHOS_F ? 'Tente outra busca ou outro filtro.' : 'Apps da Loja e projetos com porta aparecem aqui sozinhos.'}</span>${termo || ATALHOS_F ? `<button class="btn" onclick="ATALHOS_Q='';ATALHOS_F='';$('#ma-f').value='';desenharAtalhos()">Limpar filtros</button>` : ''}</div>` : '')
        + (!ATALHOS.docker ? '<div class="ma-aviso">O Docker está parado: os containers não aparecem agora.</div>' : '');
    if (el.htmlAtual !== html) el.innerHTML = el.htmlAtual = html;   // a cada 15 s: so redesenha se mudou
}
async function favoritar(chave) {
    const l = ATALHOS.favoritos.includes(chave) ? ATALHOS.favoritos.filter(k => k !== chave) : [...ATALHOS.favoritos, chave];
    ATALHOS.favoritos = l; desenharAtalhos();
    try { ATALHOS.favoritos = (await api('/api/atalhos/favoritos', { method: 'PUT', body: JSON.stringify({ favoritos: l }) })).favoritos; }
    catch (e) { if (e) alert(e.message); }
}
function modalLink() {
    modalConfirmar('Novo link', `
        <div class="mu">Um atalho para algo que não é um app do NervOS (roteador, impressora, outro servidor...). Use <code>{host}</code> para o endereço deste servidor.</div>
        <label class="mu">Nome</label><input id="lk-nome" maxlength="40" placeholder="ex.: Roteador">
        <label class="mu">Endereço</label><input id="lk-url" placeholder="ex.: http://192.168.0.1 ou http://{host}:9000">
        <label class="mu">Descrição (opcional)</label><input id="lk-desc" maxlength="120">`,
        'Adicionar', async () => {
            await api('/api/atalhos/links', { method: 'POST', body: JSON.stringify({ nome: $('#lk-nome').value, url: $('#lk-url').value, desc: $('#lk-desc').value }) });
            render();
        });
}
function removerLink(id, nome) {
    modalConfirmar('Remover link', `<p>Remover o link <b>${esc(nome)}</b> de Meus apps?</p>`, 'Remover', async () => {
        await api('/api/atalhos/links/' + encodeURIComponent(id), { method: 'DELETE' });
        render();
    });
}

// ---- views novas ----
Object.assign(V, {
    async atalhos() {
        const r = await api('/api/atalhos');
        ATALHOS = r;
        if (!$('#atalhos')) {
            const filtros = [['', 'Todos'], ['on', 'Online'], ['fav', '★ Favoritos']];
            $('#m').innerHTML = `
                <div id="atalhos" class="card tar ma">
                    <div class="tar-topo">
                        <span class="sis-ico" style="--h:140">${svgTar(ICONES_INI.atalhos)}</span>
                        <div class="tar-tit"><h3>Meus apps</h3><span class="mu">Os apps com página web deste servidor: clique no ícone para abrir. A ☆ fixa o app no topo.</span></div>
                        <span class="proc-vivo ma-n" id="ma-n"></span>
                        ${pode('atalhos.gerenciar') ? '<div class="cnt-topo-acoes"><button class="btn" onclick="modalLink()" title="Atalho para algo que não é um app do NervOS (roteador, impressora...)">＋ Adicionar link</button></div>' : ''}
                    </div>
                    <div class="tar-bar">
                        <div class="tar-filtros" id="ma-filtros" role="tablist">${filtros.map(([v, t]) => `<button class="tar-filtro${ATALHOS_F === v ? ' on' : ''}" data-f="${v}" role="tab" onclick="filtrarAtalhos('${v}')">${t} <span></span></button>`).join('')}</div>
                        <label class="proc-busca tar-busca"><span aria-hidden="true">⌕</span><input id="ma-f" type="search" placeholder="Buscar app ou porta" value="${esc(ATALHOS_Q)}" autocomplete="off" oninput="ATALHOS_Q=this.value;desenharAtalhos()"></label>
                    </div>
                    <div id="ma-lista" class="ma-lista"></div>
                </div>`;
        }
        desenharAtalhos();
    },
    async terminal() { await abaTerminal(); },
    async sistema() { await abaSistema(); },
    async graficos() {
        if (!$('#graf')) {
            const caixa = id => `<div id="${id}" class="g-caixa"></div>`;
            const abas = [['mem', 'Memória'], ['cpu', 'CPU'], ['rede', 'Rede']].map(([k, n]) => `<button class="usr-aba" data-k="${k}" role="tab" onclick="GRAF.pesa='${k}';desenharPesa()">${n}</button>`).join('');
            $('#m').innerHTML = `
                <div id="graf" class="graf">
                    <div class="card graf-cab">
                        <div class="tar-topo">
                            <div class="tar-tit"><h3>Gráficos</h3><span class="proc-vivo"><span class="pulso"></span>uso do servidor e dos apps · a rede atualiza a cada 5 s</span></div>
                            <div class="usr-abas g-periodo" role="tablist"><button class="usr-aba" data-p="24h" role="tab" onclick="periodoGraf('24h')">Últimas 24 h</button><button class="usr-aba" data-p="7d" role="tab" onclick="periodoGraf('7d')">Últimos 7 dias</button></div>
                        </div>
                        <div class="graf-resumo" id="g-resumo"></div>
                    </div>
                    <div class="graf-duas">
                        ${cardSis('cpu', 'CPU e memória', caixa('g-sis'))}
                        ${cardSis('rede', 'Rede do servidor', `${caixa('g-rede')}<h4 class="g-titulo">Placas de rede <span class="mu">agora</span></h4><div id="g-placas" class="g-placas"><div class="mu">Lendo…</div></div>`)}
                    </div>
                    ${cardSis('disco', 'Uso dos discos', caixa('g-disco'))}
                    ${cardSis('apps', 'Quem está pesando', `<div class="g-pesa-cab"><div class="usr-abas g-pesa-abas" role="tablist">${abas}</div><span class="mu">média no período</span></div>
                        <div id="g-top"></div><div id="g-nota"></div><h4 class="g-titulo" id="g-app-t"></h4>${caixa('g-app')}`)}
                </div>`;
            GRAF.tique = 0;
            // rede a cada 5 s e o historico a cada minuto; o ir() limpa este timer ao trocar de aba
            timer = setInterval(() => { redeAgora(); if (++GRAF.tique % 12 === 0) carregarGraficos(); }, 5000);
            redeAgora();
        }
        await carregarGraficos();
    },
    async tarefas() {
        TAREFAS = await api('/api/tarefas');
        const filtros = [['todas', 'Todas'], ['ativas', 'Ativas'], ['pausadas', 'Pausadas'], ['falhas', 'Com falha']];
        // resumo, linha do tempo das proximas 24 h e os cartoes das tarefas (filtro e busca sem buscar de novo no servidor)
        $('#m').innerHTML = `
            <div class="card tar" id="tar">
                <div class="tar-topo">
                    <div class="tar-tit"><h3>Tarefas agendadas</h3><span class="mu">Ligar, desligar ou reiniciar apps, o NervOS e o servidor, e fazer backups em horários fixos.</span></div>
                    <button class="btn p" onclick="modalTarefa()">＋ Nova tarefa</button>
                </div>
                ${TAREFAS.length ? `
                <div class="tar-resumo" id="tar-resumo"></div>
                <div class="tar-tempo" id="tar-tempo"></div>
                <div class="tar-bar">
                    <div class="tar-filtros" role="tablist">${filtros.map(([k, n]) => `<button class="tar-filtro${TAR_VISTA.filtro === k ? ' on' : ''}" data-f="${k}" onclick="filtrarTarefas('${k}')">${n} <span id="tar-n-${k}"></span></button>`).join('')}</div>
                    <label class="proc-busca tar-busca"><span aria-hidden="true">⌕</span><input id="tar-q" type="search" placeholder="Buscar tarefa ou app" value="${esc(TAR_VISTA.q)}" oninput="TAR_VISTA.q = this.value; listarTarefas()" autocomplete="off"></label>
                </div>
                <div class="tar-grade" id="tar-grade"></div>`
                : `<div class="tar-vazio">
                    <div class="tar-vazio-ic">${ICONES_TAREFA.relogio}</div>
                    <b>Nenhuma tarefa agendada</b>
                    <span class="mu">Exemplos: reiniciar um container todo dia às 05:00, fazer backup de uma pasta toda noite ou reiniciar o servidor nos domingos.</span>
                    <button class="btn p" onclick="modalTarefa()">Criar a primeira tarefa</button>
                </div>`}
            </div>`;
        desenharTarefas();
        // os "em 2 h 10 min" andam sozinhos e o resultado das tarefas que o relogio rodou aparece sem recarregar
        clearInterval(timer);
        timer = setInterval(async () => { if (document.hidden) return; try { TAREFAS = await api('/api/tarefas'); } catch { } desenharTarefas(); }, 30000);
    },
    async atividades() {
        ATIV.pag = 1;
        // feed agrupado por dia, como o historico de um app: resumo, filtros por tipo e "carregar mais"
        $('#m').innerHTML = `
            <div class="card ativ" id="ativ">
                <div class="tar-topo">
                    <div class="tar-tit"><h3>Atividades</h3><span class="mu">Quem fez o quê e quando: logins, apps, arquivos, usuários, tarefas e sistema.</span></div>
                    <span class="proc-vivo" id="at-vivo"><i class="pulso"></i> ao vivo</span>
                </div>
                <div class="ativ-resumo" id="at-resumo"></div>
                <div class="ativ-bar">
                    <label class="proc-busca ativ-busca"><span aria-hidden="true">⌕</span><input id="at-q" type="search" placeholder="Buscar (ex.: crafty, maria, apagou)" value="${esc(ATIV.q)}" autocomplete="off"></label>
                    <select id="at-u" onchange="filtrarAtiv('usuario', this.value, true)" aria-label="Usuário"><option value="">Todos os usuários</option></select>
                    <button class="tar-filtro ativ-sofalhas${ATIV.falhas ? ' on' : ''}" id="at-falhas" onclick="filtrarAtiv('falhas', ATIV.falhas ? '' : '1', true)">⚠ Só falhas</button>
                    <span class="mu ativ-n" id="at-n"></span>
                </div>
                <div class="ativ-tipos" id="at-tipos"></div>
                <div class="ativ-feed" id="at-t"><div class="mu ativ-vazio">Carregando...</div></div>
                <div class="ativ-mais" id="at-pag"></div>
            </div>`;
        $('#at-q').oninput = () => { clearTimeout(ATIV_BUSCA); ATIV_BUSCA = setTimeout(() => { ATIV.q = $('#at-q').value; carregarAtividades(); }, 250); };
        // so atualiza sozinho enquanto a pessoa esta no topo da lista (sem "carregar mais") e nao esta digitando
        timer = setInterval(() => { if (ATIV.pag === 1 && !document.hidden && document.activeElement !== $('#at-q')) carregarAtividades(); }, 10000);
        await carregarAtividades();
    }
});

if (isLoginPage) {
    const senhaEl = $('#senha');
    if (senhaEl) senhaEl.addEventListener('keydown', e => e.key === 'Enter' && entrar());
    const usuarioEl = $('#usuario');
    if (usuarioEl) usuarioEl.addEventListener('keydown', e => e.key === 'Enter' && entrar());
    // a Nerv e a padrao e tem a propria tela de login; a classica fica aqui para quem escolheu ela
    if (interfaceEscolhida() === 'nova') window.location.replace(INTERFACES.nova);
    else if (T) window.location.href = INTERFACES[interfaceEscolhida()];
}

if (isPainelPage) {
    if (!T) {
        window.location.href = '/login.html';
    } else {
        iniciar();
    }
}
