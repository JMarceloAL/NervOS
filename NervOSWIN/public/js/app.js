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
    { k: 'apps', nome: 'Containers', perm: 'containers.ver' },
    { k: 'loja', nome: 'Loja', perm: 'loja.instalar' },
    { k: 'projetos', nome: 'Projetos', perm: 'projetos.ver' },
    { k: 'processos', nome: 'Processos', perm: 'processos.ver' },
    { k: 'arquivos', nome: 'Arquivos', perm: 'arquivos.ver' },
    { k: 'graficos', nome: 'Gráficos', perm: 'monitor.ver' },
    { k: 'tarefas', nome: 'Tarefas', perm: 'tarefas.gerenciar' },
    { k: 'atividades', nome: 'Atividades', perm: 'atividades.ver' },
    { k: 'usuarios', nome: 'Usuários', perm: 'usuarios.gerenciar' }
];
const gb = b => b == null ? '-' : (b / 1073741824).toFixed(1) + ' GB';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const q = s => JSON.stringify(s).replace(/"/g, '&quot;');   // valor seguro dentro de onclick="..."
const pode = p => !!ME && ME.permissoes.includes(p);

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
        window.location.href = '/painel';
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
    window.location.href = '/login.html';
}

async function iniciar() {
    try { ME = await api('/api/me'); }
    catch (e) { if (e) $('#m').innerHTML = `<div class=card><p>${esc(e.message)}</p></div>`; return; }
    montarNav();
    ir('inicio');
}

function montarNav() {
    const navEl = $('#nav'); if (!navEl) return;
    const u = $('#usuario-atual');
    if (u) u.innerHTML = `<b>${esc(ME.usuario)}</b><span>${esc(ME.perfil ? ME.perfil.nome : 'sem perfil')}</span>`;
    // Sistema aparece para todos: quem nao administra ve so "Minha conta" (trocar a propria senha)
    navEl.innerHTML = ABAS.filter(a => !a.perm || pode(a.perm)).map(a => `<button data-k=${a.k} onclick="ir('${a.k}')">${a.nome}</button>`).join('')
        + '<button class="nav-sep" onclick="modalSistema()">Sistema</button><button onclick="sair()">Sair</button>';
}

// recarrega as permissoes (ex.: depois de editar o proprio usuario)
async function atualizarSessao() {
    ME = await api('/api/me');
    montarNav();
    const a = ABAS.find(x => x.k === aba);
    ir(a && (!a.perm || pode(a.perm)) ? aba : 'inicio');
}

function ir(k) {
    aba = k;
    clearInterval(timer);
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    const m = $('#m'); if (m) { m.classList.remove('ent'); void m.offsetWidth; m.classList.add('ent'); }   // revela o conteudo so ao trocar de aba
    render();
    if (k === 'inicio' || k === 'apps') timer = setInterval(() => { if (!renderizando && !document.querySelector('.modal-bg')) render(); }, 4000);
}

// botoes "Abrir" de um container: usa a porta web marcada no catalogo (ex.: 8443:https) ou as primeiras portas TCP
const botoesWeb = c => {
    const lista = c.web
        ? c.web.split(',').map(x => { const [p, e] = x.split(':'); return { p, esq: e || 'http' }; })
        : c.portas.slice(0, 4).map(p => ({ p, esq: [443, 8443, 9443].includes(Number(p)) ? 'https' : 'http' }));
    return lista.map(({ p, esq }) => `<a class="btn p" href="${esq}://${location.hostname}:${encodeURIComponent(p)}" target="_blank" rel="noopener">Abrir :${esc(p)}</a>`).join('');
};

const bar = (p) => `<div class=bar><i style="width:${Math.min(100, p || 0)}%"></i></div>`;
const pill = on => `<span class="status-pill ${on ? '' : 'offline'}">${on ? 'online' : 'offline'}</span>`;

// botoes de um app local (projeto), conforme as permissoes
const botoesProjeto = p => {
    const on = p.status === 'running';
    return (pode('projetos.controlar') ? (on
        ? `<button class="btn" onclick="acaoProjeto(${q(p.nome)},'restart')">Reiniciar</button><button class="btn" onclick="acaoProjeto(${q(p.nome)},'stop')">Parar</button>`
        : `<button class="btn p" onclick="acaoProjeto(${q(p.nome)},'start')">Iniciar</button>`) : '')
        + `<button class="btn" onclick="logsProjeto(${q(p.nome)})">Logs</button>`
        + (pode('projetos.gerenciar') ? `<button class="btn" onclick="editarProjeto(${q(p.nome)})">Editar</button><button class="btn d" onclick="removerProjeto(${q(p.nome)})">Remover</button>` : '');
};
// botoes de um container, conforme as permissoes
const botoesContainer = (c, completo) => {
    const on = c.estado === 'running';
    return (pode('containers.controlar') ? (on
        ? `<button class=btn onclick="acao('${c.id}','restart')">Reiniciar</button><button class=btn onclick="acao('${c.id}','stop')">Parar</button>${completo ? `<button class=btn onclick="acao('${c.id}','reset')">Reset</button>` : ''}`
        : `<button class="btn p" onclick="acao('${c.id}','start')">Iniciar</button>`) : '')
        + `<button class=btn onclick="logs('${c.id}')">Logs</button>`
        + (completo && c.atualizavel && pode('containers.atualizar') ? `<button class="btn ${c.atualizacao ? 'p' : ''}" onclick="confirmarAtualizacao('${c.id}', ${q(c.nome)})">Atualizar</button>` : '')
        + (completo && pode('containers.remover') ? `<button class="btn d" onclick="removerContainer('${c.id}', ${q(c.nome)})">Remover</button>` : '');
};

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

const cardProjeto = p => `
    <div class="card app-mini${classeCard('p:' + p.nome)}">
        <div class="topo"><h3 title="${esc(p.nome)}">${esc(p.nome)}</h3>${pill(p.status === 'running')}</div>
        <div class="mu linha1" title="${esc(p.pasta || '')}">${esc(p.pasta || 'Sem pasta')} · porta ${esc(p.porta || '-')}</div>
        <div class="acoes">
            ${p.porta ? `<a class="btn p" href="http://${location.hostname}:${encodeURIComponent(p.porta)}" target="_blank" rel="noopener">Abrir</a>` : ''}
            ${p.tipo === 'docker' ? '<span class=mu>Gerencie na aba Containers</span>' : botoesProjeto(p)}
        </div>
        ${camadaCarregando('p:' + p.nome)}
    </div>`;
const cardContainer = (c, completo) => `
    <div class="card app-mini${classeCard('c:' + c.id)}">
        <div class="topo"><h3 title="${esc(c.nome)}">${esc(c.nome)}</h3>${pill(c.estado === 'running')}</div>
        <div class="mu linha1" title="${esc(c.imagem)}">${esc(c.imagem)}</div>
        <div class="mu linha1">${esc(c.status || c.estado || '')}</div>
        ${c.atualizacao ? '<span class="selo-atualizacao" title="Existe uma versão mais nova desta imagem">⬆ atualização disponível</span>' : ''}
        <div class="acoes">${c.estado === 'running' ? botoesWeb(c) : ''}${botoesContainer(c, completo)}</div>
        ${camadaCarregando('c:' + c.id)}
    </div>`;

const SECOES = {
    sis: { vazio: 'Nenhum app do sistema cadastrado.', on: p => p.status === 'running', texto: p => [p.nome, p.pasta, p.porta].join(' '), card: cardProjeto, aba: 'projetos', limite: 12 },
    dk: { vazio: 'Nenhum container no Docker ainda. Instale apps pela Loja.', on: c => c.estado === 'running', texto: c => [c.nome, c.imagem, c.status, ...(c.portas || [])].join(' '), card: c => cardContainer(c, false), aba: 'apps', limite: 12 },
    proj: { vazio: 'Nenhum projeto adicionado ainda.', on: p => p.status === 'running', texto: p => [p.nome, p.pasta, p.porta].join(' '), card: cardProjeto },
    cont: { vazio: 'Nenhum container no Docker ainda. Instale apps pela Loja.', on: c => c.estado === 'running', texto: c => [c.nome, c.imagem, c.status, ...(c.portas || [])].join(' '), card: c => cardContainer(c, true) }
};
const FILTROS = {}, DADOS = {};

// campo de busca + Todos/Online/Offline (com contagem)
const barraFiltro = k => {
    const f = FILTROS[k] = FILTROS[k] || { q: '', st: '' };
    return `<div class="filtro-bar">
        <input id="f-${k}" placeholder="Filtrar por nome, imagem, pasta ou porta..." value="${esc(f.q)}" autocomplete="off" oninput="filtrarLista('${k}', this.value)">
        <select id="fs-${k}" onchange="filtrarLista('${k}', null, this.value)"></select>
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
    const termo = f.q.trim().toLowerCase();
    const filt = l.filter(x => (!f.st || (f.st === 'on') === sec.on(x)) && (!termo || sec.texto(x).toLowerCase().includes(termo)));
    const mostrar = sec.limite ? filt.slice(0, sec.limite) : filt;
    el.innerHTML = mostrar.map(sec.card).join('')
        || `<div class="card app-mini"><div class=mu>${l.length ? 'Nenhum app corresponde ao filtro.' : sec.vazio}</div></div>`;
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

// discos no Inicio: grade compacta (cabe muitos discos); acima de 90% fica em alerta
const cartaoDisco = d => {
    const p = (d.usado / d.total * 100) || 0;
    return `<div class="disco ${p >= 90 ? 'cheio' : ''}">
        <div class="disco-topo"><b title="${esc(d.ponto)}">${esc(d.ponto)}</b><span class="mu">${esc(d.rotulo || '')}</span><span class="pct">${p.toFixed(0)}%</span></div>
        ${bar(p)}
        <div class="mu">${gb(d.total - d.usado)} livres de ${gb(d.total)}</div>
    </div>`;
};

// ---- Docker Desktop ausente ou fechado: aviso com a acao certa ----
let DOCKER = null;   // ultimo status conhecido { instalado, rodando, abrindo, podeAbrir, versao, download }
async function statusDocker(atualizar) {
    try { DOCKER = await api('/api/docker/status' + (atualizar ? '?atualizar=1' : '')); } catch (e) { if (e === 0) throw e; }
    return DOCKER;
}
const ehErroDocker = e => e && /Docker Desktop/.test(e.message || '');

const avisoDocker = d => {
    if (!d || d.rodando) return '';
    const verificar = '<button class="btn" onclick="verificarDocker(this)">Verificar de novo</button>';
    if (!d.instalado) return `
        <div class="aviso-docker">
            <div class="ad-icone">🐳</div>
            <div class="ad-texto">
                <b>Docker Desktop não está instalado</b>
                <div class="mu">Containers e a Loja precisam do Docker Desktop. Os apps do sistema (aba Projetos), arquivos e processos funcionam normalmente sem ele.</div>
                <div class="acoes"><a class="btn p" href="${esc(d.download)}" target="_blank" rel="noopener">Baixar Docker Desktop</a>${verificar}</div>
            </div>
        </div>`;
    if (d.abrindo) return `
        <div class="aviso-docker abrindo">
            <div class="ad-icone"><span class="giro"></span></div>
            <div class="ad-texto">
                <b>Abrindo o Docker Desktop…</b>
                <div class="mu">Pode levar até 1 minuto. Esta tela atualiza sozinha quando ele estiver pronto.</div>
            </div>
            <i class="faixa-carga"></i>
        </div>`;
    return `
        <div class="aviso-docker">
            <div class="ad-icone">🐳</div>
            <div class="ad-texto">
                <b>Docker Desktop está fechado</b>
                <div class="mu">Abra o Docker Desktop para ver e controlar os containers e instalar apps da Loja.</div>
                <div class="acoes">${d.podeAbrir && pode('containers.controlar') ? '<button class="btn p" onclick="abrirDocker(this)">Abrir Docker Desktop</button>' : '<span class="mu">Abra o Docker Desktop no servidor.</span>'}${verificar}</div>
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
        const barra = $('#f-' + k) && $('#f-' + k).closest('.filtro-bar');
        if (barra) barra.style.display = fora ? 'none' : '';
        if (fora) { l.innerHTML = `<div data-aviso-docker style="grid-column:1/-1;">${avisoDocker(DOCKER)}</div>`; const m = $('#m-' + k); if (m) m.innerHTML = ''; }
    });
}

let renderizando = false;
async function render() {
    renderizando = true;
    try {
        await V[aba]();
    } catch (e) {
        if (e) $('#m').innerHTML = `<div class=card><p>${esc(e.message)}</p></div>`;
    } finally {
        renderizando = false;
    }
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
            const partes = [];
            if (s) partes.push('<div class="card" style="min-width:0;"><h3>Status do sistema</h3><div id="ini-status"></div></div>');
            if (apps) partes.push(`<div class="card" style="min-width:0;"><div class="secao-topo"><h3>Apps do sistema</h3>${barraFiltro('sis')}</div>${areaLista('sis')}</div>`);
            if (dockerApps) partes.push(`<div class="card" style="min-width:0;"><div class="secao-topo"><h3>Apps do Docker</h3>${barraFiltro('dk')}</div>${areaLista('dk')}</div>`);
            if (!partes.length) partes.push(`<div class=card><h3>Bem-vindo, ${esc(ME.usuario)}</h3><div class=mu>Seu perfil ainda não tem permissões. Peça a um administrador para liberar o que você precisa.</div></div>`);
            $('#m').innerHTML = `<div id="ini" style="display:grid;gap:18px;">${partes.join('')}</div>`;
        }
        if (s) {
            const ram = (s.ram.usado / s.ram.total * 100) || 0;
            const ds = [...s.discos].sort((a, b) => String(a.ponto).localeCompare(String(b.ponto)));
            $('#ini-status').innerHTML = `
                <div class="stat-grid">
                    <div><div class=mu>CPU</div><div class=big>${s.cpu.uso.toFixed(0)}%</div>${bar(s.cpu.uso)}<div class=mu>${s.cpu.temp ? s.cpu.temp + ' °C' : 'Temperatura indisponível'}</div></div>
                    <div><div class=mu>Memória</div><div class=big>${ram.toFixed(0)}%</div>${bar(ram)}<div class=mu>${gb(s.ram.usado)} de ${gb(s.ram.total)}</div></div>
                </div>
                ${ds.length ? `<div class="sec">Discos <span class="mu">${ds.length}</span></div><div class="discos-grid">${ds.map(cartaoDisco).join('')}</div>` : ''}`;
        }
        if (apps) { DADOS.sis = apps.filter(p => p.tipo === 'local'); desenharLista('sis'); }
        if (dockerApps && dockerApps.erroDocker) { await statusDocker(); mostrarAvisosDocker(); }
        else if (dockerApps) { DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker(); DADOS.dk = dockerApps; desenharLista('dk'); }
    },
    async apps() {
        let l = null, falha = null;
        try { l = await api('/api/containers'); } catch (e) { if (!ehErroDocker(e)) throw e; falha = e; }
        if (!$('#cont')) $('#m').innerHTML = `<div id="cont" class="card" style="min-width:0;"><div class="secao-topo"><h3>Containers</h3>${barraFiltro('cont')}<button class="btn" style="margin:0;" onclick="verificarAtualizacoes(this)" title="Procura versões novas das imagens (também é feito sozinho a cada 6 h)">Verificar atualizações</button></div>${areaLista('cont')}</div>`;
        if (falha) { await statusDocker(); mostrarAvisosDocker(); return; }
        DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker();
        DADOS.cont = l; desenharLista('cont');
    },
    async loja() {
        $('#m').innerHTML = `
            <div style="display:grid;gap:14px;">
                <div class="card" style="min-width:0;">
                    <div class="loja-bar">
                        <input id="lj-q" placeholder="Buscar app (nome, imagem ou descrição)..." autocomplete="off" value="${esc(LOJA.q)}">
                        <select id="lj-bib"></select>
                        <select id="lj-cat"></select>
                        ${pode('loja.gerenciar') ? '<button class="btn" style="margin:0;" onclick="modalBibliotecas()">Bibliotecas</button>' : ''}
                        <span class="mu" id="lj-n"></span>
                    </div>
                    <div id="lj-jobs"></div>
                    <div data-aviso-docker id="lj-docker"></div>
                </div>
                <div class="lj-janela"><div class="grid" id="lj-lista"><div class=mu>Carregando...</div></div></div>
                <div class="paginacao" id="lj-pag" role="navigation" aria-label="Páginas da loja"></div>
            </div>`;
        $('#lj-q').oninput = () => { clearTimeout(LOJA_BUSCA); LOJA_BUSCA = setTimeout(() => { LOJA.q = $('#lj-q').value; LOJA.pag = 1; carregarLoja(); }, 250); };
        $('#lj-bib').onchange = () => { LOJA.bib = $('#lj-bib').value; LOJA.cat = ''; LOJA.pag = 1; carregarLoja(); };
        $('#lj-cat').onchange = () => { LOJA.cat = $('#lj-cat').value; LOJA.pag = 1; carregarLoja(); };
        LOJA.pag = 1; JOBS_VISTOS = null;
        timer = setInterval(atualizarJobs, 2000);   // o ir() limpa este timer ao trocar de aba
        await Promise.all([carregarLoja(), atualizarJobs(), statusDocker().then(mostrarAvisosDocker)]);
        if (DOCKER && DOCKER.abrindo) esperarDocker();
    },
    async projetos() {
        const l = await api('/api/projetos');
        if (!$('#proj')) $('#m').innerHTML = `
            <div id="proj" class="card" style="min-width:0;">
                <div class="secao-topo"><h3>Projetos</h3>${barraFiltro('proj')}${pode('projetos.gerenciar') ? '<button class="btn p" style="margin:0;" onclick="abrirSelectorApps()">Adicionar</button>' : ''}</div>
                ${areaLista('proj')}
            </div>`;
        DADOS.proj = l; desenharLista('proj');
    },
    async processos() {
        $('#m').innerHTML = `
            <div class="card" style="min-width:0;">
                <div class="proc-bar">
                    <h3 style="margin:0;">Processos</h3>
                    <input id="proc-f" placeholder="Filtrar por nome, PID ou usuário..." oninput="listarProc()" autocomplete="off" style="margin:0;">
                    <select id="proc-o" onchange="listarProc()">
                        <option value="cpu">Mais CPU</option>
                        <option value="mem">Mais memória</option>
                        <option value="nome">Nome</option>
                        <option value="pid">PID</option>
                    </select>
                    <button class="btn" style="margin:0;" onclick="carregarProc()">Atualizar</button>
                    <span class="mu" id="proc-n"></span>
                </div>
                <div class="tabela-wrap">
                    <table class="tabela">
                        <thead><tr><th>Nome</th><th class="num">PID</th><th class="num">CPU</th><th class="num">Memória</th><th>Usuário</th><th></th></tr></thead>
                        <tbody id="proc-t"><tr><td colspan="6" class="mu">Carregando...</td></tr></tbody>
                    </table>
                </div>
            </div>`;
        timer = setInterval(carregarProc, 5000);   // o ir() limpa este timer ao trocar de aba
        await carregarProc();
    },
    async arquivos(p = '') {
        const j = await api('/api/arquivos?p=' + encodeURIComponent(p));
        AR = j.caminho;
        if (!j.caminho) {   // raiz: discos (com uso) e pastas liberadas para o perfil
            $('#m').innerHTML = `<div class=card><h3>Discos e pastas</h3>${j.itens.length ? `<div class="discos-grid">${j.itens.map(i => {
                const d = i.disco, pct = d && d.total ? (d.usado / d.total * 100) : null;
                return `<a class="disco disco-link ${pct >= 90 ? 'cheio' : ''}" onclick="V.arquivos(${q(i.caminho)})">
                    <div class="disco-topo"><b>${d ? '💽' : '📁'} ${esc(i.nome)}</b><span class="mu">${esc(d && d.rotulo || '')}</span>${pct !== null ? `<span class="pct">${pct.toFixed(0)}%</span>` : ''}</div>
                    ${pct !== null ? bar(pct) + `<div class="mu">${gb(d.total - d.usado)} livres de ${gb(d.total)}</div>` : `<div class="mu">${d ? 'disco' : 'pasta liberada'}</div>`}
                </a>`;
            }).join('')}</div>` : '<div class=mu>Nenhum disco ou pasta liberado para o seu perfil. Peça a um administrador.</div>'}</div>`;
            return;
        }
        const ed = pode('arquivos.editar'), ap = pode('arquivos.apagar');
        const icone = i => i.pasta ? '📁' : EXT_IMAGEM.test(i.nome) ? '🖼️' : EXT_TEXTO.test(i.nome) ? '📃' : '📄';
        $('#m').innerHTML = `<div class=card>
<div class="mu" style="word-break:break-all;">${esc(j.caminho)}</div>
<div class=row><a onclick="V.arquivos(${q(j.pai)})">⬆ Voltar</a><span class="arq-acoes">
    <button class=btn onclick="baixarZip(${q(j.caminho)})" title="Baixa esta pasta inteira compactada">⬇ Baixar pasta (.zip)</button>
    ${ed ? `<button class=btn onclick="novaPasta()">Nova pasta</button><label class="btn p">⬆ Enviar arquivos<input type=file multiple hidden onchange="enviar(this)"></label>` : ''}
</span></div>
${ed ? '<div class="mu dica-arrastar">Dica: arraste arquivos do seu computador para esta janela para enviar.</div>' : ''}
${j.itens.map(i => `<div class=row><a onclick="${i.pasta ? `V.arquivos(${q(i.caminho)})` : `abrirArquivo(${q(i.caminho)})`}" title="${i.pasta ? 'Abrir pasta' : 'Pré-visualizar'}">${icone(i)} ${esc(i.nome)}</a><span class="mu arq-icones">${i.pasta ? `<a title="Baixar como .zip" onclick="baixarZip(${q(i.caminho)})">⬇</a>` : `${tamanho(i.tam)} <a title="Baixar" onclick="baixar(${q(i.caminho)})">⬇</a> <a title="${ed ? 'Editar texto' : 'Ver texto'}" onclick="editar(${q(i.caminho)})">📝</a>`}${ed ? ` <a title="Renomear ou mover" onclick="renomear(${q(i.caminho)})">✏️</a> <a title="Copiar" onclick="copiar(${q(i.caminho)})">⧉</a>` : ''}${ap ? ` <a title="Apagar" onclick="apagar(${q(i.caminho)})">🗑</a>` : ''}</span></div>`).join('') || '<div class=mu style="padding:8px 6px;">Pasta vazia.</div>'}</div>`;
    },
    async usuarios() {
        const [us, ps, cat] = await Promise.all([api('/api/usuarios'), api('/api/perfis'), catalogoPerm()]);
        PERFIS = ps; USUARIOS = us;
        const nomePerfil = id => (ps.find(p => p.id === id) || {}).nome || `${id} (removido)`;
        $('#m').innerHTML = `
            <div style="display:grid;gap:18px;">
                <div class="card" style="min-width:0;">
                    <div class="topo"><h3 style="margin:0;">Usuários</h3><button class="btn p" style="margin:0;" onclick="modalUsuario()">Novo usuário</button></div>
                    <div class="tabela-wrap" style="margin-top:12px;">
                        <table class="tabela">
                            <thead><tr><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead>
                            <tbody>${us.map(u => `
                                <tr>
                                    <td>${esc(u.usuario)}${u.usuario === ME.usuario ? ' <span class="tag">você</span>' : ''}</td>
                                    <td>${esc(nomePerfil(u.perfil))}</td>
                                    <td>${u.ativo ? '<span class="status-pill" style="margin:0;">ativo</span>' : '<span class="status-pill offline" style="margin:0;">desativado</span>'}</td>
                                    <td class="mu">${u.ultimoAcesso ? new Date(u.ultimoAcesso).toLocaleString('pt-BR') : 'nunca entrou'}</td>
                                    <td class="acao"><button class="btn" onclick="modalUsuario(${q(u.usuario)})">Editar</button>${u.usuario === ME.usuario ? '' : ` <button class="btn d" onclick="excluirUsuario(${q(u.usuario)})">Excluir</button>`}</td>
                                </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
                <div class="card" style="min-width:0;">
                    <div class="topo"><h3 style="margin:0;">Perfis</h3><button class="btn p" style="margin:0;" onclick="modalPerfil()">Novo perfil</button></div>
                    <div class="mu">Um perfil é um conjunto de permissões. Cada usuário tem um perfil; mudar o perfil vale na hora para todos que o usam.</div>
                    <div class="grid" style="margin-top:12px;">${ps.map(p => `
                        <div class="card">
                            <h3>${esc(p.nome)}${p.sistema ? ' <span class="tag">fixo</span>' : ''}</h3>
                            <div class=mu>${esc(p.descricao || 'Sem descrição')}</div>
                            <div class=mu>${p.permissoes.length} de ${cat.permissoes.length} permissões · ${p.usuarios} usuário${p.usuarios === 1 ? '' : 's'}</div>
                            <div class=mu>Apps: ${p.sistema || !p.apps ? 'todos' : [...p.apps.containers, ...p.apps.projetos].map(esc).join(', ') || 'nenhum'}</div>
                            <div class=mu>Arquivos: ${p.acesso.todos ? 'todos os discos' : (p.acesso.discos.length || p.acesso.pastas.length) ? [...p.acesso.discos, ...p.acesso.pastas].map(esc).join(', ') : 'tudo bloqueado'}</div>
                            <div>${p.sistema ? '<span class=mu>Sempre tem acesso total.</span>' : `<button class="btn" onclick="modalPerfil(${q(p.id)})">Editar permissões</button><button class="btn d" onclick="excluirPerfil(${q(p.id)})">Excluir</button>`}</div>
                        </div>`).join('')}
                    </div>
                </div>
            </div>`;
    }
};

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

async function logs(id) {
    modalLogs(String(id).slice(0, 12), () => api(`/api/containers/${id}/logs`));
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
    return cols * LOJA_LINHAS;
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

const cardApp = a => `
    <div class="card app-card">
        <div class="app-topo">
            ${a.logo ? `<img src="${esc(a.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'app-sem-logo',textContent:'📦'}))">` : '<div class="app-sem-logo">📦</div>'}
            <div style="min-width:0;"><h3>${esc(a.nome)}</h3><span class="tag" style="margin:0;">${esc(LOJA.bibs[a.biblioteca] || a.biblioteca)}</span></div>
        </div>
        <div class="mu app-desc">${esc(a.desc || 'Sem descrição.')}</div>
        <div class="acoes">
            ${a.instalado ? '<span class="status-pill" style="margin:0;">instalado</span>' : ''}
            <button class="btn ${a.instalado ? '' : 'p'}" onclick="modalInstalar(${q(a.chave)})">${a.instalado ? 'Instalar outra cópia' : 'Instalar'}</button>
        </div>
    </div>`;

// direcao: 1 = avancou (desliza da direita), -1 = voltou (desliza da esquerda)
async function carregarLoja(direcao) {
    const lista = $('#lj-lista'); if (!lista) return;
    LOJA.por = porPaginaLoja();
    try {
        const j = await api('/api/catalogo?' + new URLSearchParams({ q: LOJA.q, cat: LOJA.cat, bib: LOJA.bib, pag: LOJA.pag, por: LOJA.por }));
        if (aba !== 'loja' || !$('#lj-lista')) return;
        LOJA.bibs = Object.fromEntries(j.bibliotecas.map(b => [b.id, b.nome]));
        LOJA.pag = j.pagina; LOJA.paginas = j.paginas;
        $('#lj-bib').innerHTML = '<option value="">Todas as bibliotecas</option>' + j.bibliotecas.map(b => `<option value="${esc(b.id)}" ${b.id === LOJA.bib ? 'selected' : ''}>${esc(b.nome)} (${b.total})</option>`).join('');
        const cats = j.categorias.some(c => c.nome === LOJA.cat) || !LOJA.cat ? j.categorias : [{ nome: LOJA.cat, n: 0 }, ...j.categorias];
        $('#lj-cat').innerHTML = '<option value="">Todas as categorias</option>' + cats.map(c => `<option value="${esc(c.nome)}" ${c.nome === LOJA.cat ? 'selected' : ''}>${esc(c.nome)} (${c.n})</option>`).join('');
        $('#lj-n').textContent = `${j.total} app${j.total === 1 ? '' : 's'}`;
        lista.innerHTML = j.itens.map(cardApp).join('') || '<div class=card><div class=mu>Nenhum app encontrado.</div></div>';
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
    if (novos.some(j => j.fase === 'concluido')) carregarLoja();
}

async function modalInstalar(chave) {
    let a;
    try { a = await api('/api/catalogo/app?chave=' + encodeURIComponent(chave)); } catch (e) { if (e) alert(e.message); return; }
    const envVis = a.env.filter(e => !e.fixo);
    await statusDocker();
    modalConfirmar('Instalar ' + a.nome, `
        <div data-aviso-docker>${avisoDocker(DOCKER)}</div>
        <div class="mu" style="word-break:break-all;">Imagem: ${esc(a.imagem)}</div>
        ${a.desc ? `<p class="mu">${esc(a.desc)}</p>` : ''}
        ${a.nota ? `<details class="nota"><summary>Notas do autor</summary><div class="mu">${esc(a.nota)}</div></details>` : ''}
        <label class="mu">Nome do container</label>
        <input id="in-nome" value="${esc(a.id)}" autocomplete="off">
        ${a.rede === 'host' ? '<p class="mu">Este app usa a rede do host: as portas não são mapeadas.</p>' : a.portas.length ? `
            <div class="sec">Portas <span class="mu">porta no PC para cada porta do app (vazio = não publica)</span></div>
            <div class="form-grid">${a.portas.map((p, i) => p.qtd > 1
                ? `<label class="mu">${p.container}-${p.container + p.qtd - 1}/${p.proto}</label><div class="faixa-porta"><input class="in-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host}"><span class="mu">faixa de ${p.qtd} portas (informe a primeira)</span></div>`
                : `<label class="mu">${p.container}/${p.proto}</label><input class="in-porta" data-i="${i}" type="number" min="1" max="65535" value="${p.host}">`).join('')}</div>` : ''}
        ${envVis.length ? `<div class="sec">Variáveis de ambiente</div>${envVis.map(e => `
            <label class="mu">${esc(e.rotulo)}${e.rotulo !== e.nome ? ` <code>${esc(e.nome)}</code>` : ''}${e.ajuda ? ` · ${esc(e.ajuda)}` : ''}</label>
            ${e.opcoes ? `<select class="in-env" data-n="${esc(e.nome)}">${e.opcoes.map(o => `<option value="${esc(o.valor)}" ${o.valor === e.valor ? 'selected' : ''}>${esc(o.texto || o.valor)}</option>`).join('')}</select>`
                : `<input class="in-env" data-n="${esc(e.nome)}" value="${esc(e.valor)}" autocomplete="off">`}`).join('')}` : ''}
        ${a.volumes.length ? `<div class="sec">Dados <span class="mu">vazio = volume do Docker (recomendado); ou uma pasta do PC, ex.: D:\\Midia</span></div>
            <div class="form-grid">${a.volumes.map((v, i) => `<label class="mu">${esc(v.container)}${v.somenteLeitura ? ' (leitura)' : ''}</label><input class="in-vol" data-i="${i}" placeholder="volume do Docker">`).join('')}</div>` : ''}
        ${a.privilegiado ? '<label class="check aviso"><input id="in-priv" type="checkbox"> <span>Este app pede <b>modo privilegiado</b> (acesso total à máquina virtual do Docker). Entendo o risco.</span></label>' : ''}`,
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
            <div class="mu">Cole a URL de um JSON de templates no formato do Portainer (v2 ou v3). Só containers simples são importados; stacks (docker-compose) são ignorados. Também dá para colocar arquivos .json na pasta <code>bibliotecas/</code> do NervOS.</div>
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
const dirDe = p => { const d = String(p || '').replace(/[\\/][^\\/]*$/, ''); return /^[a-z]:$/i.test(d) ? d + '\\' : d; };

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
                <h3>${APP_EDIT ? 'Editar projeto: ' + esc(APP_EDIT.nome) : 'Adicionar projeto'}</h3>
                <button class="btn" style="margin:0;" onclick="fecharSelectorApps()" title="Fechar">✕</button>
            </div>
            <div class="modal-b">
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

document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (document.getElementById('confirm-modal')) return fecharConfirmar(); fecharBibliotecas(); fecharSelectorApps(); fecharModalLogs(); } });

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
    const partes = exe.split(/[\\/]/), arq = partes.pop();
    let pasta = partes.join('\\');
    if (/^[a-z]:$/i.test(pasta)) pasta += '\\';           // arquivo direto na raiz do disco
    const solto = /^[a-z]:\\?$/i.test(pasta);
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
        const exe = String(executavel || (pasta.replace(/[\\/]$/, '') + '\\server.js'));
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
let PROCS = [], PROC_SELF = 0;

async function carregarProc() {
    if (aba !== 'processos') return;
    try {
        const j = await api('/api/processos');
        PROCS = j.lista; PROC_SELF = j.self;
        listarProc();
    } catch (e) {
        const t = $('#proc-t');
        if (e && t) t.innerHTML = `<tr><td colspan="6" class="mu">${esc(e.message)}</td></tr>`;
    }
}

function listarProc() {
    const tb = $('#proc-t'); if (!tb) return;
    const f = ($('#proc-f').value || '').trim().toLowerCase();
    const ord = {
        cpu: (a, b) => b.cpu - a.cpu,
        mem: (a, b) => b.mem - a.mem,
        nome: (a, b) => a.nome.localeCompare(b.nome),
        pid: (a, b) => a.pid - b.pid
    }[$('#proc-o').value];
    let l = PROCS.filter(p => !f || p.nome.toLowerCase().includes(f) || String(p.pid).includes(f) || p.usuario.toLowerCase().includes(f)).sort(ord);
    const total = l.length;
    l = l.slice(0, 200);
    $('#proc-n').textContent = `${total} processo${total === 1 ? '' : 's'}${total > 200 ? ' (mostrando 200)' : ''}`;
    const podeEncerrar = pode('processos.encerrar');
    tb.innerHTML = l.map(p => `
        <tr>
            <td title="${esc(p.caminho)}">${esc(p.nome)}${p.pid === PROC_SELF ? ' <span class="tag">NervOS</span>' : ''}</td>
            <td class="num">${p.pid}</td>
            <td class="num">${p.cpu.toFixed(1)}%</td>
            <td class="num">${p.mem} MB</td>
            <td>${esc(p.usuario)}</td>
            <td class="acao">${!podeEncerrar ? '' : p.protegido || p.pid === PROC_SELF
            ? '<span class="mu">protegido</span>'
            : `<button class="btn d" onclick="encerrarProc(${p.pid}, ${q(p.nome)})">Encerrar</button>`}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="mu">Nenhum processo encontrado.</td></tr>';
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
        carregarProc();
    });
}

// ---- modal de confirmação / formulário (substitui o confirm() do navegador) ----
function fecharConfirmar() {
    const m = document.getElementById('confirm-modal');
    if (m) m.remove();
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
    modalLogs(nome, () => api(`/api/projetos/${encodeURIComponent(nome)}/logs`));
}

// ---- usuários e perfis ----
let PERFIS = [], USUARIOS = [], CAT_PERM = null;   // carregados pela aba Usuarios
const catalogoPerm = async () => CAT_PERM || (CAT_PERM = await api('/api/permissoes'));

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
        <label class="mu">${u ? 'Nova senha (deixe vazio para manter a atual)' : 'Senha (mínimo 6 caracteres)'}</label>
        <input id="us-senha" type="password" autocomplete="new-password">
        <label class="check"><input id="us-ativo" type="checkbox" ${!u || u.ativo ? 'checked' : ''} ${eu ? 'disabled' : ''}> Conta ativa (pode entrar no painel)</label>
        ${eu ? '<div class="mu">Esta é a sua conta: se tirar seu próprio acesso de administrador, você perde esta tela.</div>' : ''}`,
        'Salvar', async () => {
            const corpo = { perfil: $('#us-perfil').value, ativo: $('#us-ativo').checked };
            if ($('#us-senha').value) corpo.senha = $('#us-senha').value;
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
        <textarea id="pf-pastas" class="ta-sm" spellcheck="false" placeholder="ex.: C:\\Compartilhado">${esc(p.acesso.pastas.join('\n'))}</textarea>`,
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
    // Cancelar volta para a tela Sistema, de onde a troca de senha e aberta
    const cancelar = document.querySelector('#confirm-modal .modal-f .btn:not(.p)');
    if (cancelar) { cancelar.textContent = 'Voltar'; cancelar.onclick = () => modalSistema(); }
}

// ---- sistema: reiniciar o NervOS e inicializacao ----
async function modalSistema() {
    const conta = `
        <div class="sec" style="margin-top:0;">Minha conta</div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <span><b>${esc(ME.usuario)}</b> <span class="mu">· ${esc(ME.perfil ? ME.perfil.nome : 'sem perfil')}</span></span>
            <button class="btn" style="margin:0;" onclick="minhaSenha()">Trocar minha senha</button>
        </div>`;
    if (!pode('sistema.gerenciar')) return modalConfirmar('Sistema', conta, null, null, 'modal-sm');
    let s;
    try { [s] = await Promise.all([api('/api/sistema'), statusDocker(true)]); } catch (e) { if (e) alert(e.message); return; }
    const dk = !DOCKER ? '<span class="mu">não foi possível verificar</span>'
        : DOCKER.rodando ? `<span class="status-pill" style="margin:0;">rodando</span> <span class="mu">${esc(DOCKER.versao || '')}</span>`
        : DOCKER.abrindo ? '<span class="mu">abrindo…</span>'
        : !DOCKER.instalado ? `<span class="status-pill offline" style="margin:0;">não instalado</span> <a class="link" href="${esc(DOCKER.download)}" target="_blank" rel="noopener">baixar</a>`
        : `<span class="status-pill offline" style="margin:0;">fechado</span>${DOCKER.podeAbrir ? ' <button class="btn" style="margin:0 0 0 8px;" onclick="abrirDocker(this)">Abrir</button>' : ''}`;
    const MODOS = { 'iniciar.bat': 'iniciar.bat (reabre sozinho)', pm2: 'pm2 (reabre sozinho)', direto: 'node direto (abre uma janela nova)' };
    const sim = v => v === null ? '<span class="mu">não foi possível verificar</span>' : v ? '<span class="status-pill" style="margin:0;">sim</span>' : '<span class="status-pill offline" style="margin:0;">não</span>';
    const lista = l => l.length ? l.map(x => `<span class="tag" style="${x.ligado ? 'border-color:var(--ok);color:var(--ok)' : ''}">${esc(x.nome)}: ${x.ligado ? 'liga' : 'fica desligado'}</span>`).join(' ') : '<span class="mu">nenhum</span>';
    modalConfirmar('Sistema', conta + `
        <div class="sec">Servidor</div>
        <div class="form-grid">
            <span class="mu">Máquina</span><span>${esc(s.maquina)}</span>
            <span class="mu">Aberto em</span><span>${new Date(s.iniciadoEm).toLocaleString('pt-BR')}</span>
            <span class="mu">Rodando via</span><span>${esc(MODOS[s.modo] || s.modo)}</span>
            <span class="mu">Docker Desktop</span><span>${dk}</span>
        </div>
        <p class="mu">Reiniciar recarrega o código do NervOS sem deslogar ninguém. Os apps do sistema (aba Projetos) reiniciam junto; os containers Docker não são afetados.</p>
        <div class="sec">Porta do painel <span class="mu">atual: ${s.porta} (${esc(s.portaOrigem)})</span></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="sis-porta" data-livre type="number" min="1" max="65535" value="${s.porta}" style="width:120px;margin:0;" onkeydown="if(event.key==='Enter')mudarPorta()">
            <button class="btn" style="margin:0;" onclick="mudarPorta()">Mudar porta</button>
            ${s.porta !== s.portaPadrao ? `<button class="btn" style="margin:0;" onclick="mudarPorta(true)">Voltar para ${s.portaPadrao}</button>` : ''}
        </div>
        <div class="mu">O NervOS reinicia na porta nova e esta página vai junto. Atualize favoritos e atalhos para o novo endereço.</div>
        <div class="sec">Quando o servidor ligar</div>
        <div class="form-grid">
            <span class="mu">NervOS abre com o Windows</span>
            <span>${s.windows ? `${sim(s.iniciaComWindows)} <button class="btn" style="margin:0 0 0 8px;" onclick="alternarInicializacao(${!s.iniciaComWindows})">${s.iniciaComWindows ? 'Desativar' : 'Ativar'}</button>` : '<span class="mu">só no Windows</span>'}</span>
            <span class="mu">Docker Desktop abre com o Windows</span>
            <span>${sim(s.dockerIniciaSozinho)}${s.dockerIniciaSozinho === false ? ' <span class="mu">ative em Docker Desktop &gt; Settings &gt; General &gt; "Start Docker Desktop when you sign in"</span>' : ''}</span>
        </div>
        <div class="sec">Estado lembrado <span class="mu">o que você deixou ligado volta ligado; o que deixou desligado continua desligado</span></div>
        <div class="mu" style="margin-bottom:4px;">Apps do sistema</div><div>${lista(s.apps)}</div>
        <div class="mu" style="margin:8px 0 4px;">Containers (alterados pelo NervOS)</div><div>${lista(s.containers)}</div>`,
        'Reiniciar NervOS', reiniciarNervos, 'modal-md');
}

async function alternarInicializacao(ligar) {
    try { await api('/api/sistema/inicializacao', { method: 'POST', body: JSON.stringify({ ligar }) }); modalSistema(); }
    catch (e) { if (e && $('#cf-erro')) $('#cf-erro').textContent = e.message; }
}

// pede o reinicio e espera o NervOS voltar para recarregar a pagina
async function reiniciarNervos() {
    const antes = (await api('/api/sistema')).iniciadoEm;
    await api('/api/sistema/reiniciar', { method: 'POST' });
    esperarNervos('Reiniciando o NervOS…', antes);
}

async function mudarPorta(padrao) {
    const erro = $('#cf-erro');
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
        if (await noAr()) return porta ? location.assign(`${base}/painel#t=${encodeURIComponent(T)}`) : location.reload();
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
let LOGS_TIMER = null;

function fecharModalLogs() {
    clearInterval(LOGS_TIMER);
    const m = document.getElementById('logs-modal');
    if (m) m.remove();
}

const colorirLog = t => esc(t).split('\n').map(l =>
    /erro|falhou|error|EADDRINUSE|encerrado|caiu/i.test(l) ? `<span class="le">${l}</span>`
        : /^\[/.test(l) ? `<span class="lt">${l}</span>` : l).join('\n');

function modalLogs(titulo, carregar) {
    fecharModalLogs();
    const bg = document.createElement('div');
    bg.id = 'logs-modal';
    bg.className = 'modal-bg';
    bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalLogs(); });
    bg.innerHTML = `
        <div class="modal modal-lg" role="dialog" aria-modal="true">
            <div class="modal-h">
                <h3>Logs: ${esc(titulo)}</h3>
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
    atualizar();
    LOGS_TIMER = setInterval(atualizar, 3000);
}

// ---- arquivos ----
let AR = '';
// junta pasta + nome com o separador que o proprio caminho usa (\\ no Windows, / nos outros)
const sepd = d => d + (/[\\/]$/.test(d) ? '' : d.includes('\\') ? '\\' : '/');
const post = (u, b) => api(u, { method: 'POST', body: JSON.stringify(b) }).then(() => V.arquivos(AR)).catch(e => e && alert(e.message));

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

function novaPasta() {
    const n = prompt('Nome da nova pasta');
    if (n) post('/api/arquivos/pasta', { p: sepd(AR) + n });
}

function renomear(f) {
    const n = prompt('Novo nome (ou caminho completo, para mover):', f.split('\\').pop());
    if (n) post('/api/arquivos/mover', { de: f, para: n });
}

function copiar(f) {
    const n = prompt('Nome da cópia (ou caminho completo):', f.split('\\').pop() + ' - cópia');
    if (n) post('/api/arquivos/copiar', { de: f, para: n });
}

function apagar(f) {
    modalConfirmar('Apagar', `<p>Apagar <b>${esc(f)}</b>?</p><p class="mu">Pastas são apagadas com tudo o que tem dentro. Não vai para a lixeira.</p>`, 'Apagar', async () => {
        await api('/api/arquivos?p=' + encodeURIComponent(f), { method: 'DELETE' });
        V.arquivos(AR);
    });
}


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

// grafico de linhas: series = [{ nome, valores: [v|null por ponto] }], tempos = [t...]
function graficoLinhas(el, { series, tempos, max, fmt, passoMs, comDia }) {
    if (!el) return;
    const rotular = series.length >= 2 && series.length <= 4;
    const W = Math.max(320, el.clientWidth || 800), H = 230, m = { e: 52, d: rotular ? 110 : 16, t: 12, b: 28 };
    const iw = W - m.e - m.d, ih = H - m.t - m.b;
    const vals = series.flatMap(s => s.valores).filter(v => v != null);
    const topo = max || topoBonito(Math.max(...vals, 0) * 1.1);
    const t0 = tempos[0], t1 = tempos[tempos.length - 1];
    const x = t => m.e + (t1 === t0 ? iw / 2 : (t - t0) / (t1 - t0) * iw);
    const y = v => m.t + ih - Math.min(v, topo) / topo * ih;
    let svg = '';
    for (let i = 0; i <= 4; i++) {   // grade e eixo Y (recessivos)
        const v = topo * i / 4, yy = y(v);
        svg += `<line x1="${m.e}" x2="${m.e + iw}" y1="${yy}" y2="${yy}" class="g-grade"/><text x="${m.e - 6}" y="${yy + 4}" class="g-eixo" text-anchor="end">${fmt(v)}</text>`;
    }
    const nx = Math.min(6, tempos.length);
    for (let i = 0; i < nx; i++) {   // eixo X
        const t = tempos[Math.round(i * (tempos.length - 1) / Math.max(1, nx - 1))];
        svg += `<text x="${x(t)}" y="${H - 8}" class="g-eixo" text-anchor="${i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle'}">${fmtHora(t, comDia)}</text>`;
    }
    const finais = [];
    series.forEach((s, si) => {
        let d = '', ant = null, trecho = [];
        const fecharTrecho = () => { if (trecho.length === 1) svg += `<circle cx="${trecho[0][0]}" cy="${trecho[0][1]}" r="2.5" fill="${CORES_SERIE[si]}"/>`; trecho = []; };   // ponto isolado: bolinha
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
        if (d) svg += `<path d="${d}" fill="none" stroke="${CORES_SERIE[si]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        if (ant !== null) finais.push({ si, y: y(s.valores[ant]), x: x(tempos[ant]) });
    });
    if (rotular) {   // rotulo direto no fim de cada linha (sem sobrepor)
        finais.sort((a, b) => a.y - b.y);
        for (let i = 1; i < finais.length; i++) if (finais[i].y - finais[i - 1].y < 14) finais[i].y = finais[i - 1].y + 14;
        for (const f of finais) svg += `<circle cx="${f.x}" cy="${f.y}" r="3" fill="${CORES_SERIE[f.si]}"/><text x="${m.e + iw + 8}" y="${f.y + 4}" class="g-rotulo">${esc(series[f.si].nome).slice(0, 16)}</text>`;
    }
    svg += `<line class="g-cursor" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" style="display:none"/><rect class="g-alvo" x="${m.e}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/>`;
    const legenda = series.length >= 2 ? `<div class="g-legenda">${series.map((s, i) => `<span><i style="background:${CORES_SERIE[i]}"></i>${esc(s.nome)}</span>`).join('')}</div>` : '';
    const resumo = series.map(s => { const l = s.valores.filter(v => v != null); return l.length ? { nome: s.nome, min: Math.min(...l), med: l.reduce((a, b) => a + b, 0) / l.length, max: Math.max(...l) } : null; }).filter(Boolean);
    el.innerHTML = `${legenda}<div class="g-area"><svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(series.map(s => s.nome).join(', '))}">${svg}</svg><div class="g-dica" style="display:none"></div></div>
        <details class="g-tabela"><summary>Ver como tabela</summary><table class="tabela"><thead><tr><th>Série</th><th class="num">Mínimo</th><th class="num">Média</th><th class="num">Máximo</th></tr></thead><tbody>${resumo.map(r => `<tr><td>${esc(r.nome)}</td><td class="num">${fmt(r.min)}</td><td class="num">${fmt(r.med)}</td><td class="num">${fmt(r.max)}</td></tr>`).join('')}</tbody></table></details>`;
    // linha-guia + dica ao passar o mouse
    const area = el.querySelector('.g-area'), alvo = el.querySelector('.g-alvo'), cursor = el.querySelector('.g-cursor'), dica = el.querySelector('.g-dica');
    const mover = ev => {
        const r = area.getBoundingClientRect();
        if (!r.width) return;   // ainda sem tamanho na tela
        const px = (ev.clientX - r.left) * W / r.width;
        let i = 0, melhor = Infinity;
        tempos.forEach((t, k) => { const dd = Math.abs(x(t) - px); if (dd < melhor) { melhor = dd; i = k; } });
        cursor.setAttribute('x1', x(tempos[i])); cursor.setAttribute('x2', x(tempos[i])); cursor.style.display = '';
        dica.innerHTML = `<b>${fmtHora(tempos[i], true)}</b>` + series.map((s, si) => `<div><i style="background:${CORES_SERIE[si]}"></i>${esc(s.nome)} <b>${s.valores[i] == null ? '—' : fmt(s.valores[i])}</b></div>`).join('');
        dica.style.display = '';
        const esq = x(tempos[i]) * r.width / W;
        dica.style.left = Math.min(Math.max(0, esq + 12), r.width - dica.offsetWidth - 4) + 'px';
    };
    alvo.addEventListener('mousemove', mover);
    alvo.addEventListener('mouseleave', () => { cursor.style.display = 'none'; dica.style.display = 'none'; });
}

// barras horizontais (ranking de "quem pesa"): um tom so, valor escrito ao lado
function graficoBarras(el, itens, fmt, extra) {
    if (!el) return;
    if (!itens.length) { el.innerHTML = '<div class="mu">Nenhum app rodando no período.</div>'; return; }
    const max = Math.max(...itens.map(i => i.v), 0.0001);
    el.innerHTML = itens.map(i => `
        <div class="g-barra" title="${esc(i.nome)}: ${fmt(i.v)}${extra ? ' · ' + extra(i) : ''}">
            <span class="g-nome"><span class="tag">${i.tipo === 'container' ? 'docker' : 'app'}</span>${esc(i.nome)}</span>
            <span class="g-trilho"><i style="width:${Math.max(0.5, 100 * i.v / max)}%"></i></span>
            <b class="g-valor">${fmt(i.v)}</b>
        </div>`).join('');
}

let GRAF = { periodo: '24h', dados: null };
async function carregarGraficos() {
    if (aba !== 'graficos' || !$('#graf')) return;
    try { GRAF.dados = await api('/api/historico?periodo=' + GRAF.periodo); desenharGraficos(); }
    catch (e) { if (e) $('#g-sis').innerHTML = `<div class=mu>${esc(e.message)}</div>`; }
}
function desenharGraficos() {
    const h = GRAF.dados; if (!h || !$('#graf')) return;
    document.querySelectorAll('#graf .g-periodo .btn').forEach(b => b.classList.toggle('on', b.dataset.p === h.periodo));
    const p = h.pontos, tempos = p.map(x => x.t), sete = h.periodo === '7d';
    const passo = sete ? 15 * 60000 : 5 * 60000, pct = v => `${Math.round(v)}%`, mb = v => v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${Math.round(v)} MB`;
    if (p.length < 2) {
        const msg = '<div class="mu">Coletando dados… o gráfico aparece depois de alguns minutos com o NervOS ligado.</div>';
        ['#g-sis', '#g-disco', '#g-mem'].forEach(s => { $(s).innerHTML = msg; });
    } else {
        graficoLinhas($('#g-sis'), { series: [{ nome: 'CPU', valores: p.map(x => x.cpu) }, { nome: 'Memória', valores: p.map(x => x.ram) }], tempos, max: 100, fmt: pct, passoMs: passo, comDia: sete });
        // todos os discos que aparecem no periodo (pendrive que saiu continua no historico); ate 8, os mais cheios
        const ultimo = {}; p.forEach(x => Object.entries(x.d || {}).forEach(([k, v]) => { ultimo[k] = v; }));
        const discos = Object.keys(ultimo).sort((a, b) => ultimo[b] - ultimo[a]).slice(0, 8).sort();
        graficoLinhas($('#g-disco'), { series: discos.map(d => ({ nome: d, valores: p.map(x => x.d && x.d[d] != null ? x.d[d] : null) })), tempos, max: 100, fmt: pct, passoMs: passo, comDia: sete });
        const top = [...h.consumo].sort((a, b) => b.mem - a.mem).slice(0, 5);
        const chave = t => t.tipo === 'container' ? 'c' : 'a';
        $('#g-mem-t').textContent = top.length ? `Memória dos ${top.length} apps que mais usam` : 'Memória por app';
        if (top.length) graficoLinhas($('#g-mem'), { series: top.map(t => ({ nome: t.nome, valores: p.map(x => x[chave(t)] && x[chave(t)][t.nome] ? x[chave(t)][t.nome][1] : null) })), tempos, fmt: mb, passoMs: passo, comDia: sete });
        else $('#g-mem').innerHTML = '<div class="mu">Nenhum app rodando no período.</div>';
    }
    const ram = h.memTotalMB;
    graficoBarras($('#g-top-mem'), [...h.consumo].sort((a, b) => b.mem - a.mem).slice(0, 10).map(c => ({ ...c, v: c.mem })), mb, i => `pico ${mb(i.memMax)} · ${(100 * i.mem / ram).toFixed(1)}% da RAM`);
    graficoBarras($('#g-top-cpu'), [...h.consumo].sort((a, b) => b.cpu - a.cpu).slice(0, 10).map(c => ({ ...c, v: c.cpu })), v => `${v.toFixed(1)}%`);
}
window.addEventListener('resize', () => { clearTimeout(GRAF.resize); GRAF.resize = setTimeout(() => { if (aba === 'graficos') desenharGraficos(); }, 200); });

// ---- tarefas agendadas ----
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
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
    modalConfirmar(id ? 'Editar tarefa' : 'Nova tarefa', `
        <label class="mu">Nome (opcional)</label>
        <input id="tf-nome" value="${esc(t.nome)}" maxlength="60" placeholder="ex.: Reiniciar o servidor de madrugada">
        <div class="form-grid" style="margin-top:6px;">
            <label class="mu">Controlar</label>
            <select id="tf-tipo" onchange="alvosTarefa()">
                <option value="container" ${t.alvo.tipo === 'container' ? 'selected' : ''}>Container (Docker)</option>
                <option value="projeto" ${t.alvo.tipo === 'projeto' ? 'selected' : ''}>App do sistema (Projetos)</option>
                ${alvos.nervos || t.alvo.tipo === 'nervos' ? `<option value="nervos" ${t.alvo.tipo === 'nervos' ? 'selected' : ''}>O próprio NervOS</option>` : ''}
            </select>
            <label class="mu">App</label><select id="tf-app"></select>
            <label class="mu">Ação</label><select id="tf-acao"></select>
            <label class="mu">Horário</label><input id="tf-hora" type="time" value="${esc(t.hora)}" style="max-width:140px;">
        </div>
        <div class="perm-topo"><b>Dias</b><span class="mu"><a onclick="diasTarefa([0,1,2,3,4,5,6])">todos</a> · <a onclick="diasTarefa([1,2,3,4,5])">dias úteis</a> · <a onclick="diasTarefa([0,6])">fim de semana</a></span></div>
        <div class="dias-tarefa">${DIAS.map((d, i) => `<label class="check"><input type="checkbox" class="tf-dia" value="${i}" ${t.dias.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
        <label class="check"><input id="tf-ativa" type="checkbox" ${t.ativa ? 'checked' : ''}> Tarefa ativa</label>
        <div class="mu">Os horários seguem o relógio do servidor. Se o NervOS estiver desligado no horário, a tarefa não roda naquele dia.</div>`,
        'Salvar', async () => {
            const corpo = {
                nome: $('#tf-nome').value, alvo: { tipo: $('#tf-tipo').value, nome: $('#tf-app').value }, acao: $('#tf-acao').value,
                hora: $('#tf-hora').value, dias: [...document.querySelectorAll('#confirm-modal .tf-dia:checked')].map(i => Number(i.value)), ativa: $('#tf-ativa').checked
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
    const lista = tipo === 'container' ? TAREFA_ALVOS.containers : tipo === 'projeto' ? TAREFA_ALVOS.projetos : [];
    app.innerHTML = tipo === 'nervos' ? '<option value="">—</option>' : lista.length ? lista.map(n => `<option ${TAREFA_ATUAL.alvo.nome === n ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option value="">(nenhum disponível)</option>';
    app.disabled = tipo === 'nervos';
    const acoes = tipo === 'nervos' ? [['restart', 'Reiniciar']] : [['start', 'Iniciar'], ['stop', 'Parar'], ['restart', 'Reiniciar']];
    acao.innerHTML = acoes.map(([v, n]) => `<option value="${v}" ${TAREFA_ATUAL.acao === v ? 'selected' : ''}>${n}</option>`).join('');
}
function diasTarefa(l) { document.querySelectorAll('#confirm-modal .tf-dia').forEach(c => { c.checked = l.includes(Number(c.value)); }); }

async function alternarTarefa(id, ativa) {
    const t = TAREFAS.find(x => x.id === id); if (!t) return;
    try { await api('/api/tarefas/' + id, { method: 'PUT', body: JSON.stringify({ ativa }) }); } catch (e) { if (e) alert(e.message); }   // so o interruptor: nao desfaz edicao de outra pessoa
    render();
}
async function executarTarefa(id, b) {
    b.disabled = true; b.textContent = 'Executando…';
    try { const r = await api(`/api/tarefas/${id}/executar`, { method: 'POST' }); if (!r.ok) alert('A tarefa falhou: ' + r.msg); }
    catch (e) { if (e) alert(e.message); }
    render();
}
function excluirTarefa(id) {
    const t = TAREFAS.find(x => x.id === id) || { nome: id };
    modalConfirmar('Excluir tarefa', `<p>Excluir a tarefa <b>${esc(t.nome)}</b>?</p>`, 'Excluir', async () => { await api('/api/tarefas/' + id, { method: 'DELETE' }); render(); });
}

// ---- atividades ----
const TIPOS_ATIV = { login: 'Login', containers: 'Containers', projetos: 'Projetos', loja: 'Loja', arquivos: 'Arquivos', usuarios: 'Usuários', sistema: 'Sistema', tarefas: 'Tarefas', processos: 'Processos' };
let ATIV = { q: '', usuario: '', tipo: '', pag: 1 }, ATIV_BUSCA = null;
async function carregarAtividades() {
    const t = $('#at-t'); if (!t) return;
    try {
        const r = await api('/api/atividades?' + new URLSearchParams({ ...ATIV, por: 50 }));
        ATIV.pag = r.pagina;
        const sel = $('#at-u'); if (sel && sel.options.length <= 1) sel.innerHTML = '<option value="">Todos os usuários</option>' + r.usuarios.map(u => `<option ${ATIV.usuario === u ? 'selected' : ''}>${esc(u)}</option>`).join('');
        t.innerHTML = r.itens.map(a => `
            <tr class="${a.ok ? '' : 'falhou'}">
                <td class="num mu" title="${esc(new Date(a.em).toLocaleString('pt-BR'))}">${esc(new Date(a.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</td>
                <td><b>${esc(a.usuario)}</b></td>
                <td><span class="tag">${esc(TIPOS_ATIV[a.tipo] || a.tipo)}</span></td>
                <td>${a.ok ? '' : '⚠ '}${esc(a.texto)}</td>
            </tr>`).join('') || '<tr><td colspan="4" class="mu">Nenhuma atividade encontrada.</td></tr>';
        $('#at-n').textContent = `${r.total} atividade${r.total === 1 ? '' : 's'}`;
        $('#at-pag').innerHTML = r.paginas > 1 ? `<button class="btn seta" onclick="ATIV.pag--;carregarAtividades()" ${r.pagina <= 1 ? 'disabled' : ''}>‹</button><span class="mu">página ${r.pagina} de ${r.paginas}</span><button class="btn seta" onclick="ATIV.pag++;carregarAtividades()" ${r.pagina >= r.paginas ? 'disabled' : ''}>›</button>` : '';
    } catch (e) { if (e) t.innerHTML = `<tr><td colspan="4" class="mu">${esc(e.message)}</td></tr>`; }
}

// ---- views novas ----
Object.assign(V, {
    async graficos() {
        if (!$('#graf')) {
            $('#m').innerHTML = `
                <div id="graf" style="display:grid;gap:18px;">
                    <div class="card" style="min-width:0;">
                        <div class="secao-topo"><h3>Gráficos</h3>
                            <div class="g-periodo"><button class="btn" data-p="24h" onclick="GRAF.periodo='24h';carregarGraficos()">Últimas 24 h</button><button class="btn" data-p="7d" onclick="GRAF.periodo='7d';carregarGraficos()">Últimos 7 dias</button></div>
                            <span class="mu">atualiza a cada minuto</span>
                        </div>
                        <h4 class="g-titulo">CPU e memória do servidor</h4><div id="g-sis" class="g-caixa"></div>
                    </div>
                    <div class="card" style="min-width:0;"><h4 class="g-titulo" style="margin-top:0;">Uso dos discos</h4><div id="g-disco" class="g-caixa"></div></div>
                    <div class="card" style="min-width:0;">
                        <h4 class="g-titulo" style="margin-top:0;">Quem está pesando <span class="mu">média no período</span></h4>
                        <div class="g-duas">
                            <div><div class="mu g-sub">Memória</div><div id="g-top-mem"></div></div>
                            <div><div class="mu g-sub">CPU (% da máquina)</div><div id="g-top-cpu"></div></div>
                        </div>
                        <h4 class="g-titulo" id="g-mem-t">Memória por app</h4><div id="g-mem" class="g-caixa"></div>
                    </div>
                </div>`;
            timer = setInterval(carregarGraficos, 60000);   // o ir() limpa este timer ao trocar de aba
        }
        await carregarGraficos();
    },
    async tarefas() {
        TAREFAS = await api('/api/tarefas');
        $('#m').innerHTML = `
            <div class="card" style="min-width:0;">
                <div class="secao-topo"><h3>Tarefas agendadas</h3><span class="mu" style="flex:1;">Ligar, desligar ou reiniciar apps e o NervOS em horários fixos.</span><button class="btn p" style="margin:0;" onclick="modalTarefa()">Nova tarefa</button></div>
                ${TAREFAS.length ? `<div class="tabela-wrap"><table class="tabela tarefas">
                    <thead><tr><th>Ativa</th><th>Tarefa</th><th>Quando</th><th>Próxima</th><th>Última execução</th><th></th></tr></thead>
                    <tbody>${TAREFAS.map(t => `
                        <tr class="${t.ativa ? '' : 'inativa'}">
                            <td><input type="checkbox" class="interruptor" ${t.ativa ? 'checked' : ''} onchange="alternarTarefa(${q(t.id)}, this.checked)" title="Ativar/desativar"></td>
                            <td><b>${esc(t.nome)}</b>${t.nome !== t.descricao ? `<div class="mu">${esc(t.descricao)}</div>` : ''}</td>
                            <td>${esc(diasTexto(t.dias))}<div class="mu">às ${esc(t.hora)}</div></td>
                            <td class="mu">${t.proxima ? esc(fmtHora(t.proxima, true)) : '—'}</td>
                            <td>${t.ultima ? `<span class="${t.ultima.ok ? 'ok-txt' : 'erro-txt'}">${t.ultima.ok ? '✔ ok' : '✖ falhou'}</span><div class="mu" title="${esc(t.ultima.msg)}">${esc(fmtHora(t.ultima.em, true))}${t.ultima.ok ? '' : ' · ' + esc(t.ultima.msg).slice(0, 60)}</div>` : '<span class="mu">nunca</span>'}</td>
                            <td class="acao"><button class="btn" onclick="executarTarefa(${q(t.id)}, this)">Executar agora</button><button class="btn" onclick="modalTarefa(${q(t.id)})">Editar</button><button class="btn d" onclick="excluirTarefa(${q(t.id)})">Excluir</button></td>
                        </tr>`).join('')}</tbody></table></div>`
                : '<div class="mu" style="padding:8px 0;">Nenhuma tarefa ainda. Exemplo: reiniciar um container todo dia às 05:00.</div>'}
            </div>`;
    },
    async atividades() {
        $('#m').innerHTML = `
            <div class="card" style="min-width:0;">
                <div class="secao-topo"><h3>Atividades</h3>
                    <div class="filtro-bar">
                        <input id="at-q" placeholder="Buscar (ex.: crafty, maria, apagou)..." value="${esc(ATIV.q)}" autocomplete="off">
                        <select id="at-u" onchange="ATIV.usuario=this.value;ATIV.pag=1;carregarAtividades()"><option value="">Todos os usuários</option></select>
                        <select id="at-tp" onchange="ATIV.tipo=this.value;ATIV.pag=1;carregarAtividades()"><option value="">Todos os tipos</option>${Object.entries(TIPOS_ATIV).map(([k, v]) => `<option value="${k}" ${ATIV.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
                    </div>
                    <span class="mu" id="at-n"></span>
                </div>
                <div class="tabela-wrap"><table class="tabela atividades"><thead><tr><th class="num">Quando</th><th>Usuário</th><th>Tipo</th><th>O que fez</th></tr></thead><tbody id="at-t"><tr><td colspan="4" class="mu">Carregando...</td></tr></tbody></table></div>
                <div class="paginacao" id="at-pag"></div>
            </div>`;
        $('#at-q').oninput = () => { clearTimeout(ATIV_BUSCA); ATIV_BUSCA = setTimeout(() => { ATIV.q = $('#at-q').value; ATIV.pag = 1; carregarAtividades(); }, 250); };
        timer = setInterval(() => { if (ATIV.pag === 1 && document.activeElement !== $('#at-q')) carregarAtividades(); }, 10000);
        await carregarAtividades();
    }
});

if (isLoginPage) {
    const senhaEl = $('#senha');
    if (senhaEl) senhaEl.addEventListener('keydown', e => e.key === 'Enter' && entrar());
    const usuarioEl = $('#usuario');
    if (usuarioEl) usuarioEl.addEventListener('keydown', e => e.key === 'Enter' && entrar());
    if (T) window.location.href = '/painel';
}

if (isPainelPage) {
    if (!T) {
        window.location.href = '/login.html';
    } else {
        iniciar();
    }
}
