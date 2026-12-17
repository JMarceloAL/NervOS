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
    { k: 'usuarios', nome: 'Usuários', perm: 'usuarios.gerenciar' }
];
const gb = b => b == null ? '-' : (b / 1073741824).toFixed(1) + ' GB';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const q = s => JSON.stringify(s).replace(/"/g, '&quot;');   // valor seguro dentro de onclick="..."
const pode = p => !!ME && ME.permissoes.includes(p);
const podeAba = a => !a.perm || [].concat(a.perm).some(pode);   // perm pode ser uma lista (basta uma)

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
    es.addEventListener('pronto', () => { EVENTOS_OK = true; });
    es.onerror = () => {
        EVENTOS_OK = false;
        if (es.readyState === 2) { EVENTOS = null; setTimeout(conectarEventos, 15000); }   // fechou de vez (ex.: reinicio): tenta de novo
    };
    es.addEventListener('stats', e => { if (aba === 'inicio' && $('#ini-status')) desenharStatus(JSON.parse(e.data)); });
    ['containers', 'projetos'].forEach(t => es.addEventListener(t, () => {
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
    navEl.innerHTML = ABAS.filter(podeAba).map(a => `<button data-k=${a.k} onclick="ir('${a.k}')">${a.nome}</button>`).join('')
        + '<button class="nav-sep" onclick="modalSistema()">Sistema</button><button onclick="sair()">Sair</button>';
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
    const m = $('#m'); if (m) { m.classList.remove('ent'); void m.offsetWidth; m.classList.add('ent'); }   // revela o conteudo so ao trocar de aba
    render();
    // com o tempo real ligado, so redesenha a cada 30 s (o texto "Up 5 minutes" muda sozinho); sem ele, a cada 4 s
    if (['inicio', 'apps', 'atalhos'].includes(k)) timer = setInterval(() => {
        if (EVENTOS_OK && Date.now() - ULTIMO_RENDER < (k === 'atalhos' ? 15000 : 30000)) return;
        if (!renderizando && !document.querySelector('.modal-bg')) render();
    }, 4000);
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
// botoes de um container, conforme as permissoes (membro = container dentro do card de um app do compose)
const botoesContainer = (c, completo, membro) => {
    const on = c.estado === 'running';
    return (pode('containers.controlar') ? (on
        ? `<button class=btn onclick="acao('${c.id}','restart')">Reiniciar</button><button class=btn onclick="acao('${c.id}','stop')">Parar</button>${completo ? `<button class=btn onclick="acao('${c.id}','reset')">Reset</button>` : ''}`
        : `<button class="btn p" onclick="acao('${c.id}','start')">Iniciar</button>`) : '')
        + `<button class=btn onclick="logs('${c.id}')">Logs</button>`
        + (on && pode('containers.terminal') ? `<button class=btn onclick="modalTerminal('${c.id}', ${q(c.nome)})" title="Rodar comandos dentro do container">Terminal</button>` : '')
        + (pode('containers.editar') ? `<button class=btn onclick="editarContainer('${c.id}')" title="Portas, variáveis e pastas do container">Editar</button>` : '')
        + (completo && c.atualizavel && pode('containers.atualizar') ? `<button class="btn ${c.atualizacao ? 'p' : ''}" onclick="confirmarAtualizacao('${c.id}', ${q(c.nome)})">Atualizar</button>` : '')
        + (completo && pode('containers.remover') ? `<button class="btn d" onclick="removerContainer('${c.id}', ${q(c.nome)})">Remover</button>` : '')
        + (completo && !membro && pode('containers.desinstalar') ? `<button class="btn d" onclick="desinstalarApp('${c.id}')" title="Apaga o container, a imagem, os volumes e as redes do app">Desinstalar</button>` : '');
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
const cardContainer = (c, completo, membro) => `
    <div class="card app-mini${classeCard('c:' + c.id)}">
        <div class="topo"><h3 title="${esc(c.nome)}">${esc(c.nome)}</h3>${pill(c.estado === 'running')}</div>
        <div class="mu linha1" title="${esc(c.imagem)}">${esc(c.imagem)}</div>
        <div class="mu linha1">${esc(c.status || c.estado || '')}</div>
        ${c.atualizacao ? '<span class="selo-atualizacao" title="Existe uma versão mais nova desta imagem">⬆ atualização disponível</span>' : ''}
        <div class="acoes">${c.estado === 'running' ? botoesWeb(c) : ''}${botoesContainer(c, completo, membro)}</div>
        ${camadaCarregando('c:' + c.id)}
    </div>`;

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
        return [{ nome: c.grupo, membros: g, rodando: g.filter(m => m.estado === 'running').length }];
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
const cardGrupo = (g, completo) => {
    const n = g.membros.length, aberto = EXPANDIDOS.has(g.nome), nm = q(g.nome);
    const estado = g.rodando === n ? pill(true) : !g.rodando ? pill(false) : `<span class="status-pill parcial">${g.rodando}/${n} online</span>`;
    const servicos = g.membros.map(m => m.servico || m.nome).join(', ');
    const controles = pode('containers.controlar') ? (g.rodando
        ? `${g.rodando < n ? `<button class="btn p" onclick="acaoGrupo(${nm},'start')">Iniciar todos</button>` : ''}<button class=btn onclick="acaoGrupo(${nm},'restart')">Reiniciar</button><button class=btn onclick="acaoGrupo(${nm},'stop')">Parar</button>`
        : `<button class="btn p" onclick="acaoGrupo(${nm},'start')">Iniciar</button>`) : '';
    const desinstalar = completo && pode('containers.desinstalar') ? `<button class="btn d" onclick="desinstalarApp('${g.membros[0].id}')" title="Apaga todos os containers, imagens, volumes e redes do app">Desinstalar</button>` : '';
    return `
    <div class="card app-mini grupo${aberto ? ' aberto' : ''}${classeCard('g:' + g.nome)}">
        <div class="topo"><h3 title="${esc(g.nome)}">${esc(g.nome)}</h3>${estado}</div>
        <div class="mu linha1" title="${esc(servicos)}">${n} containers · ${esc(servicos)}</div>
        <div class="mu linha1">${g.rodando === n ? 'Todos rodando' : g.rodando ? `${g.rodando} de ${n} rodando` : 'Todos parados'}</div>
        ${g.membros.some(m => m.atualizacao) ? '<span class="selo-atualizacao" title="Algum container deste app tem versão mais nova">⬆ atualização disponível</span>' : ''}
        <div class="acoes">${g.membros.filter(m => m.estado === 'running').map(botoesWeb).join('')}${controles}${desinstalar}</div>
        ${aberto ? `<div class="grid apps-grid grupo-membros">${g.membros.map(m => cardContainer(m, completo, true)).join('')}</div>` : ''}
        <button class="aba-grupo" onclick="alternarGrupo(${nm})" aria-expanded="${aberto}">${aberto ? '▴ recolher' : `▾ ver os ${n} containers`}</button>
        ${camadaCarregando('g:' + g.nome)}
    </div>`;
};

const textoContainer = c => [c.nome, c.imagem, c.status, c.grupo, ...(c.portas || [])].join(' ');
const SECAO_CONTAINERS = completo => ({
    vazio: 'Nenhum container no Docker ainda. Instale apps pela Loja.',
    on: x => x.membros ? x.rodando > 0 : x.estado === 'running',
    texto: x => x.membros ? x.membros.map(textoContainer).join(' ') : textoContainer(x),
    card: x => x.membros ? cardGrupo(x, completo) : cardContainer(x, completo)
});

const SECOES = {
    sis: { vazio: 'Nenhum app do sistema cadastrado.', on: p => p.status === 'running', texto: p => [p.nome, p.pasta, p.porta].join(' '), card: cardProjeto, aba: 'projetos', limite: 12 },
    dk: { ...SECAO_CONTAINERS(false), aba: 'apps', limite: 12 },
    proj: { vazio: 'Nenhum projeto adicionado ainda.', on: p => p.status === 'running', texto: p => [p.nome, p.pasta, p.porta].join(' '), card: cardProjeto },
    cont: SECAO_CONTAINERS(true),
    // Inicio > Em execucao agora: apps do sistema e do Docker ligados, com os mesmos cards das outras listas
    exec: {
        vazio: 'Nada rodando agora.', on: () => true,
        texto: x => 'estado' in x || x.membros ? SECAO_CONTAINERS(false).texto(x) : SECOES.sis.texto(x),
        card: x => 'estado' in x || x.membros ? SECAO_CONTAINERS(false).card(x) : cardProjeto(x)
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

// temperatura: laranja a partir de 70 °C, vermelho a partir de 85 °C
const corTemp = t => t >= 85 ? 'quente' : t >= 70 ? 'morno' : '';
const chipTemp = (nome, t) => `<span class="temp ${corTemp(t)}" title="${esc(nome)}"><span class="linha1">${esc(nome)}</span><b>${Math.round(t)} °C</b></span>`;
const SMART = { ok: ['OK', ''], falha: ['FALHA PREVISTA', 'offline'], desconhecido: ['sem dados', 'neutro'] };
const cartaoFisico = d => {
    const [txt, cls] = SMART[d.smart] || SMART.desconhecido;
    return `<div class="disco ${d.smart === 'falha' ? 'cheio' : ''}">
        <div class="disco-topo"><b title="${esc(d.nome)}">${esc(d.nome)}</b><span class="status-pill ${cls}" title="Estado S.M.A.R.T. informado pelo disco">${txt}</span></div>
        <div class="mu">${esc([d.tipo, d.interface].filter(Boolean).join(' · '))}${d.tamanho ? ' · ' + gb(d.tamanho) : ''}</div>
        <div class="mu">${d.temp ? `<span class="${corTemp(d.temp) ? 'erro-txt' : ''}">${Math.round(d.temp)} °C</span>` : ''}${d.temp && d.horas != null ? ' · ' : ''}${d.horas != null ? `${Number(d.horas).toLocaleString('pt-BR')} h ligado` : ''}</div>
        ${d.smart === 'falha' ? '<div class="erro-txt" style="font-size:13px;">O disco avisa que pode falhar: faça backup e troque.</div>' : ''}
    </div>`;
};
// bloco "Status do sistema" do Inicio (chega pelo tempo real a cada 3 s ou pela rota /api/stats)
function desenharStatus(s) {
    const el = $('#ini-status'); if (!el) return;
    const ram = (s.ram.usado / s.ram.total * 100) || 0;
    const ds = [...s.discos].sort((a, b) => String(a.ponto).localeCompare(String(b.ponto)));
    const temps = [
        s.cpu.temp ? ['CPU', s.cpu.temp] : null,
        ...(s.gpus || []).filter(g => g.temp).map(g => [g.nome || 'GPU', g.temp]),
        ...(s.fisicos || []).filter(d => d.temp).map(d => [d.nome, d.temp])
    ].filter(Boolean);
    const fisicos = s.fisicos || [];
    el.innerHTML = `
        <div class="stat-grid">
            <div><div class=mu>CPU</div><div class=big>${s.cpu.uso.toFixed(0)}%</div>${bar(s.cpu.uso)}<div class=mu>${s.cpu.temp ? Math.round(s.cpu.temp) + ' °C' : 'Temperatura indisponível'}</div></div>
            <div><div class=mu>Memória</div><div class=big>${ram.toFixed(0)}%</div>${bar(ram)}<div class=mu>${gb(s.ram.usado)} de ${gb(s.ram.total)}</div></div>
        </div>
        <div class="sec">Temperaturas</div>
        ${temps.length ? `<div class="temps">${temps.map(([n, t]) => chipTemp(n, t)).join('')}</div>`
            : '<div class="mu">O servidor não informou nenhuma temperatura. Instalar o <code>lm-sensors</code> (CPU) e o <code>smartmontools</code> (discos) costuma resolver.</div>'}
        ${ds.length ? `<div class="sec">Discos <span class="mu">${ds.length}</span></div><div class="discos-grid">${ds.map(cartaoDisco).join('')}</div>` : ''}
        ${fisicos.length ? `<div class="sec">Saúde dos discos <span class="mu">S.M.A.R.T., atualizado a cada 5 min</span></div><div class="discos-grid">${fisicos.map(cartaoFisico).join('')}</div>` : ''}`;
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
        const barra = $('#f-' + k) && $('#f-' + k).closest('.filtro-bar');
        if (barra) barra.style.display = fora ? 'none' : '';
        if (fora) { l.innerHTML = `<div data-aviso-docker style="grid-column:1/-1;">${avisoDocker(DOCKER)}</div>`; const m = $('#m-' + k); if (m) m.innerHTML = ''; }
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
            if (apps || dockerApps) partes.push(`<div class="card" style="min-width:0;"><div class="secao-topo"><h3>Em execução agora</h3>${barraFiltro('exec', false)}<span class="mu" id="exec-n"></span></div>${areaLista('exec')}<div class="mu" id="exec-aviso" style="margin-top:8px;"></div></div>`);
            if (apps) partes.push(`<div class="card" style="min-width:0;"><div class="secao-topo"><h3>Apps do sistema</h3>${barraFiltro('sis')}</div>${areaLista('sis')}</div>`);
            if (dockerApps) partes.push(`<div class="card" style="min-width:0;"><div class="secao-topo"><h3>Apps do Docker</h3>${barraFiltro('dk')}</div>${areaLista('dk')}</div>`);
            if (!partes.length) partes.push(`<div class=card><h3>Bem-vindo, ${esc(ME.usuario)}</h3><div class=mu>Seu perfil ainda não tem permissões. Peça a um administrador para liberar o que você precisa.</div></div>`);
            $('#m').innerHTML = `<div id="ini" style="display:grid;gap:18px;">${partes.join('')}</div>`;
        }
        if (s) desenharStatus(s);
        if (apps) { DADOS.sis = apps.filter(p => p.tipo === 'local'); desenharLista('sis'); }
        if (dockerApps && dockerApps.erroDocker) { await statusDocker(); mostrarAvisosDocker(); }
        else if (dockerApps) { DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker(); DADOS.dk = agruparContainers(dockerApps); desenharLista('dk'); }
        // em execucao: os ligados das duas listas acima (com o Docker fechado, so os apps do sistema)
        if ($('#l-exec')) {
            const dockerFora = !!(dockerApps && dockerApps.erroDocker);
            const sis = apps ? DADOS.sis.filter(SECOES.sis.on) : [], dk = dockerApps && !dockerFora ? DADOS.dk.filter(SECOES.dk.on) : [];
            DADOS.exec = [...sis, ...dk].sort((a, b) => a.nome.localeCompare(b.nome));
            desenharLista('exec');
            $('#exec-n').textContent = DADOS.exec.length ? `${DADOS.exec.length} rodando · ${sis.length} do sistema · ${dk.length} do Docker` : '';
            $('#exec-aviso').textContent = dockerFora ? 'O Docker não está respondendo: os containers não aparecem aqui.' : '';
        }
    },
    async apps() {
        let l = null, falha = null;
        try { l = await api('/api/containers'); } catch (e) { if (!ehErroDocker(e)) throw e; falha = e; }
        if (!$('#cont')) $('#m').innerHTML = `<div id="cont" class="card" style="min-width:0;"><div class="secao-topo"><h3>Containers</h3>${barraFiltro('cont')}<button class="btn" style="margin:0;" onclick="verificarAtualizacoes(this)" title="Procura versões novas das imagens (também é feito sozinho a cada 6 h)">Verificar atualizações</button>${ME.todosApps ? '<button class="btn" style="margin:0;" onclick="modalRecursos()" title="Espaço usado pelo Docker: imagens, volumes e redes">Imagens e volumes</button>' : ''}</div>${areaLista('cont')}</div>`;
        if (falha) { await statusDocker(); mostrarAvisosDocker(); return; }
        DOCKER = DOCKER && { ...DOCKER, rodando: true, abrindo: false }; mostrarAvisosDocker();
        DADOS.cont = agruparContainers(l); desenharLista('cont');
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
                <div id="lj-antes"></div>
                <div class="lj-janela"><div class="grid" id="lj-lista"><div class=mu>Carregando...</div></div></div>
                <div class="paginacao" id="lj-pag" role="navigation" aria-label="Páginas da loja"></div>
            </div>`;
        $('#lj-q').oninput = () => { clearTimeout(LOJA_BUSCA); LOJA_BUSCA = setTimeout(() => { LOJA.q = $('#lj-q').value; LOJA.pag = 1; carregarLoja(); }, 250); };
        $('#lj-bib').onchange = () => { LOJA.bib = $('#lj-bib').value; LOJA.cat = ''; LOJA.pag = 1; carregarLoja(); };
        $('#lj-cat').onchange = () => { LOJA.cat = $('#lj-cat').value; LOJA.pag = 1; carregarLoja(); };
        LOJA.pag = 1; JOBS_VISTOS = null;
        timer = setInterval(atualizarJobs, 2000);   // o ir() limpa este timer ao trocar de aba
        await Promise.all([carregarLoja(), carregarAntes(), atualizarJobs(), statusDocker().then(mostrarAvisosDocker)]);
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
        fecharMenuArq();
        if (j.caminho !== AR) { AR_SEL.clear(); AR_ULTIMO = null; AR_VISTA.q = ''; }   // outra pasta: comeca sem selecao nem filtro
        AR = j.caminho; AR_RAIZ = j.raiz || ''; AR_ITENS = j.itens;
        const existem = new Set(j.itens.map(i => i.caminho));
        [...AR_SEL].forEach(f => { if (!existem.has(f)) AR_SEL.delete(f); });   // apagados/movidos saem da selecao
        if (!j.caminho) {   // raiz: discos (com uso) e pastas liberadas para o perfil
            $('#m').innerHTML = `<div class=card><div class="topo"><h3>Discos e pastas</h3>${pode('arquivos.apagar') ? '<button class="btn" style="margin:0;" onclick="modalLixeira()">🗑 Lixeira</button>' : ''}</div>${j.itens.length ? `<div class="discos-grid">${j.itens.map(i => {
                const d = i.disco, pct = d && d.total ? (d.usado / d.total * 100) : null;
                return `<a class="disco disco-link ${pct >= 90 ? 'cheio' : ''}" onclick="V.arquivos(${q(i.caminho)})">
                    <div class="disco-topo"><b>${d ? '💽' : '📁'} ${esc(i.nome)}</b><span class="mu">${esc(d && d.rotulo || '')}</span>${pct !== null ? `<span class="pct">${pct.toFixed(0)}%</span>` : ''}</div>
                    ${pct !== null ? bar(pct) + `<div class="mu">${gb(d.total - d.usado)} livres de ${gb(d.total)}</div>` : `<div class="mu">${d ? 'disco' : 'pasta liberada'}</div>`}
                </a>`;
            }).join('')}</div>` : '<div class=mu>Nenhum disco ou pasta liberado para o seu perfil. Peça a um administrador.</div>'}</div>`;
            return;
        }
        const ed = pode('arquivos.editar');
        const col = (k, t) => `<a class="${AR_VISTA.ord === k ? 'on' : ''}" onclick="ordenarArq('${k}')" title="Ordenar por ${t.toLowerCase()}">${t}${AR_VISTA.ord === k ? (AR_VISTA.inv ? ' ↓' : ' ↑') : ''}</a>`;
        // barra normal e barra de selecao ficam no mesmo lugar (uma ou outra aparece);
        // a normal nao e redesenhada, entao o filtro nao perde o foco
        $('#m').innerHTML = `<div class="card arq" id="arq" oncontextmenu="menuArq(event, null)">
<div class="arq-barra arq-normal">
    <button class="btn arq-ic" onclick="V.arquivos(${q(j.pai)})" title="Voltar para a pasta acima (Backspace)">←</button>
    <div class="trilha" role="navigation" aria-label="Caminho">${trilhaArq(j.caminho, AR_RAIZ, 'V.arquivos', true)}</div>
    <span class="arq-ferramentas">
        <input id="arq-q" type="search" placeholder="Filtrar…" autocomplete="off" value="${esc(AR_VISTA.q)}" oninput="AR_VISTA.q=this.value;desenharArquivos()">
        ${ed ? `<button class="btn" onclick="novaPasta()">+ Pasta</button><label class="btn p">⬆ Enviar<input type=file multiple hidden onchange="enviar(this)"></label>` : ''}
        <button class="btn arq-ic arq-menu-btn" onclick="menuArq(event, null)" title="Mais opções">⋯</button>
    </span>
</div>
<div class="arq-barra arq-sel" id="arq-sel"></div>
<div id="arq-area"></div>
<div class="arq-cab"><input type="checkbox" class="arq-check" id="arq-todos" title="Selecionar tudo (Ctrl+A)" onclick="selecionarTudoArq(this.checked)">${col('nome', 'Nome')}<span class="arq-tam">${col('tam', 'Tamanho')}</span><span class="arq-data">${col('mod', 'Modificado')}</span><span></span></div>
<div id="arq-lista"></div>
<div class="arq-rodape mu"><span id="arq-n"></span>${ed ? '<span>Arraste arquivos do computador para cá para enviar · botão direito para mais opções</span>' : ''}</div>
</div>`;
        desenharArquivos();
        const t = $('#arq .trilha'); if (t) t.scrollLeft = t.scrollWidth;   // caminho longo: mostra o fim (a pasta atual)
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
                            <thead><tr><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th class="num">Aparelhos</th><th></th></tr></thead>
                            <tbody>${us.map(u => `
                                <tr>
                                    <td>${esc(u.usuario)}${u.usuario === ME.usuario ? ' <span class="tag">você</span>' : ''}${u.trocarSenha ? ' <span class="tag" title="Precisa criar uma senha nova no próximo acesso">trocar senha</span>' : ''}</td>
                                    <td>${esc(nomePerfil(u.perfil))}</td>
                                    <td>${u.ativo ? '<span class="status-pill" style="margin:0;">ativo</span>' : '<span class="status-pill offline" style="margin:0;">desativado</span>'}</td>
                                    <td class="mu">${u.ultimoAcesso ? new Date(u.ultimoAcesso).toLocaleString('pt-BR') : 'nunca entrou'}</td>
                                    <td class="num">${u.sessoes ? `<a class="link" onclick="modalSessoes(${q(u.usuario)})" title="Ver e desconectar os aparelhos">${u.sessoes} conectado${u.sessoes === 1 ? '' : 's'}</a>` : '<span class="mu">nenhum</span>'}</td>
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
    modalConfirmar('Editar ' + c.nome, `
        ${c.compose ? `<p class="aviso-txt">⚠ Este container faz parte do docker-compose <b>${esc(c.compose)}</b>. Se o compose for executado de novo, ele pode desfazer estas mudanças.</p>` : ''}
        <div class="mu" style="word-break:break-all;">Imagem: ${esc(c.imagem)}</div>
        <p class="mu">Ao salvar, o container é recriado com a configuração nova${c.rodando ? ' e fica fora do ar por alguns segundos' : ''}. Dados e volumes são mantidos; se algo der errado, o container antigo volta como estava.</p>
        <div class="sec">Portas <span class="mu">porta no PC para cada porta do app (vazio = não publica)</span></div>${portas}
        <div class="sec">Variáveis de ambiente <span class="mu">as que vêm da imagem não aparecem aqui</span></div>
        <div id="ed-envs">${c.env.map(e => linhaEnv(e.nome, e.valor)).join('')}</div>
        <button type="button" class="btn" onclick="document.getElementById('ed-envs').insertAdjacentHTML('beforeend', linhaEnv())">+ Variável</button>
        <div class="sec">Dados <span class="mu">vazio = volume do Docker; ou uma pasta do PC, ex.: /mnt/midia</span></div>${volumes}`,
        'Salvar e recriar', async () => {
            const portas = [], volumes = [];
            document.querySelectorAll('#confirm-modal .ed-porta').forEach(i => { portas[i.dataset.i] = i.value; });
            document.querySelectorAll('#confirm-modal .in-vol').forEach(i => { volumes[i.dataset.i] = i.value; });
            const env = [...document.querySelectorAll('#confirm-modal .ed-env')].map(r => ({ nome: r.querySelector('.ed-env-n').value.trim(), valor: r.querySelector('.ed-env-v').value }))
                .filter(e => e.nome || e.valor);   // linha vazia: ignora
            const ok = $('#cf-ok'), rotulo = ok.textContent;
            ok.textContent = 'Recriando…';
            try {
                const r = await api(`/api/containers/${id}/config`, { method: 'PUT', body: JSON.stringify({ portas, env, volumes }) });
                if (r.mudou) setTimeout(render, 0);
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
    const corpo = `<p>Desinstalar <b>${esc(p.app)}</b>? Tudo isto será apagado do Docker:</p>`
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
    r.className = 'card'; r.id = 'term-aba';
    const win = pode('sistema.terminal'), cont = pode('containers.terminal') && pode('containers.ver');
    r.innerHTML = `
        <div class="term-topo">
            <div class="term-abas" id="term-abas" role="tablist"></div>
            <div class="term-novo">
                ${win ? `<button class="btn" onclick="abrirTerminal({ tipo: 'bash' })" title="Novo terminal Bash do servidor">+ Bash</button>
                <button class="btn" onclick="abrirTerminal({ tipo: 'sh' })" title="Novo terminal sh do servidor">+ sh</button>` : ''}
                ${cont ? `<button class="btn" onclick="termEscolherContainer(this)" title="Abrir o terminal de um container ligado">+ Container</button>` : ''}
            </div>
        </div>
        <div class="term-ferr">
            <button class="btn" onclick="termEnviar('\\x03')" title="Interrompe o comando que está rodando (Ctrl+C)">Ctrl+C</button>
            <button class="btn" onclick="termLimpar()" title="Limpa a tela (Ctrl+L ou clear)">Limpar</button>
            <button class="btn" onclick="termCopiar()" title="Copia todo o texto do terminal">Copiar</button>
            <button class="btn" onclick="termSalvar()" title="Baixa o texto do terminal num arquivo .txt">Salvar .txt</button>
            <button class="btn" onclick="termDuplicar()" title="Abre outro terminal igual, na mesma pasta">Duplicar</button>
            <span class="term-sep"></span>
            <button class="btn" onclick="termFonte(-1)" title="Diminuir a letra">A−</button>
            <button class="btn" onclick="termFonte(1)" title="Aumentar a letra">A+</button>
            <button class="btn" id="term-lado" onclick="termLado()" title="Mostra todos os terminais abertos ao mesmo tempo">Lado a lado</button>
        </div>
        ${win ? '<div class="mu term-dica">O Bash e o sh rodam no servidor com a conta que abriu o NervOS, sem passar pelas proteções do painel, e pedem a sua senha a cada terminal aberto.</div>' : ''}
        <div class="term-paineis" id="term-paineis"></div>
        <div class="term-vazio mu" id="term-vazio">Nenhum terminal aberto. Use os botões acima para abrir um.</div>`;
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
// o card inteiro abre os detalhes; o botao Instalar vai direto para a instalacao
const cardApp = a => `
    <div class="card app-card clicavel" tabindex="0" role="button" title="Ver detalhes de ${esc(a.nome)}" onclick="detalhesApp(${q(a.chave)})" onkeydown="if((event.key==='Enter'||event.key===' ')&&event.target===this){event.preventDefault();detalhesApp(${q(a.chave)})}">
        <div class="app-topo">
            ${logoApp(a)}
            <div style="min-width:0;"><h3>${esc(a.nome)}</h3><span class="tag" style="margin:0;">${esc(LOJA.bibs[a.biblioteca] || a.biblioteca)}</span></div>
        </div>
        <div class="mu app-desc">${esc(a.desc || 'Sem descrição.')}</div>
        <div class="acoes">
            ${a.instalado ? '<span class="status-pill" style="margin:0;">instalado</span>' : ''}
            <button class="btn ${a.instalado ? '' : 'p'}" onclick="event.stopPropagation();modalInstalar(${q(a.chave)})">${a.instalado ? 'Instalar outra cópia' : 'Instalar'}</button>
            <span class="mu app-mais">Detalhes →</span>
        </div>
    </div>`;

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
                ${a.privilegiado ? '<p class="aviso-txt">⚠ Pede <b>modo privilegiado</b>: o container tem acesso total ao servidor.</p>' : ''}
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
    <div class="card app-card">
        <div class="app-topo">
            ${logoApp(i)}
            <div style="min-width:0;"><h3>${esc(i.nome)}</h3><span class="tag" style="margin:0;" title="${esc(i.imagem)}">${esc(i.app || i.imagem)}</span></div>
        </div>
        <div class="mu app-desc">${esc(info)}</div>
        <div class="acoes">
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
        <div class="card" style="min-width:0;">
            <div class="secao-topo"><h3>Instalados antes <span class="mu">(${ANTES.length})</span></h3>
                ${todos.length > 1 ? `<button class="btn p" style="margin:0;" onclick="reinstalarTodos()">Reinstalar todos (${todos.length})</button>` : ''}</div>
            <div class="mu" style="margin-bottom:10px;">Apps que estavam no Docker e não existem mais (ex.: depois de formatar o servidor ou reinstalar o Docker).
                <b>Reinstalar</b> recria com a mesma configuração: os dados em pastas do PC voltam; volumes do Docker que foram apagados começam vazios.</div>
            <div class="grid">${ANTES.map(cardAntes).join('')}</div>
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
            <button class="btn" style="margin:0;" onclick="modalSessoes()">Aparelhos conectados</button>
        </div>`;
    if (!pode('sistema.gerenciar')) return modalConfirmar('Sistema', conta, null, null, 'modal-sm');
    let s;
    try { [s] = await Promise.all([api('/api/sistema'), statusDocker(true)]); } catch (e) { if (e) alert(e.message); return; }
    const dk = !DOCKER ? '<span class="mu">não foi possível verificar</span>'
        : DOCKER.rodando ? `<span class="status-pill" style="margin:0;">rodando</span> <span class="mu">${esc(DOCKER.versao || '')}</span>`
        : DOCKER.abrindo ? '<span class="mu">abrindo…</span>'
        : !DOCKER.instalado ? `<span class="status-pill offline" style="margin:0;">não instalado</span> <a class="link" href="${esc(DOCKER.download)}" target="_blank" rel="noopener">baixar</a>`
        : `<span class="status-pill offline" style="margin:0;">${DOCKER.semPermissao ? 'sem permissão' : 'parado'}</span>${DOCKER.podeAbrir ? ' <button class="btn" style="margin:0 0 0 8px;" onclick="abrirDocker(this)">Abrir</button>' : ''}`;
    const MODOS = { 'iniciar.sh': 'iniciar.sh (reabre sozinho)', pm2: 'pm2 (reabre sozinho)', direto: 'node direto (reabre em segundo plano)' };
    const sim = v => v === null ? '<span class="mu">não foi possível verificar</span>' : v ? '<span class="status-pill" style="margin:0;">sim</span>' : '<span class="status-pill offline" style="margin:0;">não</span>';
    const lista = l => l.length ? l.map(x => `<span class="tag" style="${x.ligado ? 'border-color:var(--ok);color:var(--ok)' : ''}">${esc(x.nome)}: ${x.ligado ? 'liga' : 'fica desligado'}</span>`).join(' ') : '<span class="mu">nenhum</span>';
    modalConfirmar('Sistema', conta + `
        <div class="sec">Servidor</div>
        <div class="form-grid">
            <span class="mu">Máquina</span><span>${esc(s.maquina)}</span>
            <span class="mu">Aberto em</span><span>${new Date(s.iniciadoEm).toLocaleString('pt-BR')}</span>
            <span class="mu">Rodando via</span><span>${esc(MODOS[s.modo] || s.modo)}</span>
            <span class="mu">Docker</span><span>${dk}</span>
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
            <span class="mu">NervOS abre com o sistema (Linux)</span>
            <span>${s.linux ? `${sim(s.iniciaComWindows)} <button class="btn" style="margin:0 0 0 8px;" onclick="alternarInicializacao(${!s.iniciaComWindows})">${s.iniciaComWindows ? 'Desativar' : 'Ativar'}</button>` : '<span class="mu">só no Linux</span>'}</span>
            <span class="mu">Docker abre com o sistema</span>
            <span>${sim(s.dockerIniciaSozinho)}${s.dockerIniciaSozinho === false ? ' <span class="mu">configure seu serviço docker</span>' : ''}</span>
        </div>
        <div class="sec">Estado lembrado <span class="mu">o que você deixou ligado volta ligado; o que deixou desligado continua desligado</span></div>
        <div class="mu" style="margin-bottom:4px;">Apps do sistema</div><div>${lista(s.apps)}</div>
        <div class="mu" style="margin:8px 0 4px;">Containers (alterados pelo NervOS)</div><div>${lista(s.containers)}</div>
        ${ME.perfil && ME.perfil.id === 'admin' ? `
        <div class="sec">Configuração do NervOS <span class="mu">usuários, perfis, projetos, bibliotecas, tarefas e ajustes num arquivo só</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn" style="margin:0;" onclick="baixarConfiguracao()">⬇ Baixar backup da configuração</button>
            <label class="btn" style="margin:0;">⬆ Restaurar de um arquivo…<input type="file" accept=".json,application/json" hidden onchange="restaurarConfiguracao(this)"></label>
        </div>
        <div class="mu">Use para migrar de máquina ou depois de formatar. O arquivo tem os hashes das senhas: guarde em lugar seguro. Não leva as sessões, os gráficos nem o registro de atividades.</div>` : ''}`,
        'Reiniciar NervOS', reiniciarNervos, 'modal-md');
    // Parar NervOS fica no rodape, entre Cancelar e Reiniciar (tem confirmacao propria)
    const parar = document.createElement('button');
    parar.className = 'btn d';
    parar.style.margin = '0';
    parar.textContent = 'Parar NervOS';
    if (s.modo === 'pm2') { parar.disabled = true; parar.title = 'Rodando pelo pm2: use "pm2 stop" no servidor'; }
    else parar.onclick = () => confirmarPararNervos(!!s.iniciaComWindows);
    const ok = $('#cf-ok');
    if (ok) ok.before(parar);
}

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
    if (meu) {   // aberta pela tela Sistema: Cancelar/Fechar volta para ela
        const voltar = document.querySelector('#confirm-modal .modal-f .btn:not(.p)');
        if (voltar) { voltar.textContent = 'Voltar'; voltar.onclick = () => modalSistema(); }
    }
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
    try { await api('/api/sistema/inicializacao', { method: 'POST', body: JSON.stringify({ ligar }) }); modalSistema(); }
    catch (e) { if (e && $('#cf-erro')) $('#cf-erro').textContent = e.message; }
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
    if (voltar) { voltar.textContent = 'Voltar'; voltar.onclick = () => modalSistema(); voltar.focus(); }   // foco no Voltar: Enter nao para sem querer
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
const AR_VISTA = { q: '', ord: 'nome', inv: false };   // filtro e ordenacao da lista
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

function ordenarArq(k) {
    AR_VISTA.inv = AR_VISTA.ord === k ? !AR_VISTA.inv : k !== 'nome';   // tamanho e data: maiores/mais novos primeiro
    AR_VISTA.ord = k;
    V.arquivos(AR);
}

const iconeArq = i => i.pasta ? '📁' : EXT_IMAGEM.test(i.nome) ? '🖼️' : EXT_TEXTO.test(i.nome) ? '📃' : '📄';
const dataArq = t => t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

function desenharArquivos() {
    const el = $('#arq-lista'); if (!el) return;
    const ed = pode('arquivos.editar'), ap = pode('arquivos.apagar');
    const termo = AR_VISTA.q.trim().toLowerCase(), { ord, inv } = AR_VISTA;
    const cmp = { nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }), tam: (a, b) => a.tam - b.tam, mod: (a, b) => a.mod - b.mod }[ord];
    AR_VIS = AR_ITENS.filter(i => !termo || i.nome.toLowerCase().includes(termo))
        .sort((a, b) => b.pasta - a.pasta || (inv ? -1 : 1) * cmp(a, b) || a.nome.localeCompare(b.nome));   // pastas sempre primeiro
    const cortados = AREA && AREA.modo === 'mover' ? new Set(AREA.itens) : null;
    el.innerHTML = AR_VIS.map((i, n) => {
        const pasta = i.pasta ? ` ondragover="sobrePastaArq(event, ${q(i.caminho)})" ondragleave="this.classList.remove('alvo')" ondrop="soltarArq(event, ${q(i.caminho)})"` : '';
        const marcado = AR_SEL.has(i.caminho);
        return `<div class="row arq-item${marcado ? ' sel' : ''}${cortados && cortados.has(i.caminho) ? ' cortado' : ''}" onclick="cliqueArq(event, ${n})" oncontextmenu="menuArq(event, ${n})"${ed ? ` draggable="true" ondragstart="arrastarArq(event, ${n})"` : ''}${pasta}>
            <input type="checkbox" class="arq-check" ${marcado ? 'checked' : ''} onclick="event.stopPropagation();marcarArq(event, ${n})" aria-label="Selecionar ${esc(i.nome)}">
            <span class="arq-nome" title="${esc(i.nome)}"><span class="arq-ico">${iconeArq(i)}</span>${esc(i.nome)}</span>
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
    else if (e.key === 'Backspace' && !ctrl) { const voltar = $('#arq .arq-normal .arq-ic'); if (voltar) voltar.click(); }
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
        <div class="dias-tarefa">${DIAS.map((d, i) => `<label class="check"><input type="checkbox" class="tf-dia" value="${i}" ${t.dias.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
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

// ---- Meus apps: atalhos dos apps web com online/offline, favoritos no topo e links extras ----
let ATALHOS = null, ATALHOS_Q = '';
// {host} nos links extras vira o endereco usado para abrir o painel
const urlLink = u => String(u).replace(/\{host\}/g, location.hostname);
const urlApp = l => `${l.esquema}://${location.hostname}:${l.porta}`;
const estadoApp = a => a.online ? ['online', ''] : a.ligado ? ['sem resposta', 'offline'] : ['desligado', 'offline'];
const cardAtalho = a => {
    const fav = ATALHOS.favoritos.includes(a.chave), [txt, cls] = estadoApp(a);
    return `<div class="card app-mini atalho">
        <div class="topo"><h3 title="${esc(a.nome)}">${esc(a.nome)}</h3><span class="status-pill ${cls}" title="${a.ligado && !a.online ? 'Ligado, mas a porta não respondeu' : ''}">${txt}</span></div>
        <div class="mu linha1">${a.tipo === 'container' ? 'container' : 'app do sistema'} · ${a.links.map(l => ':' + l.porta).join(' ')}</div>
        <div class="acoes">
            ${a.links.map(l => `<a class="btn ${a.online ? 'p' : ''}" href="${esc(urlApp(l))}" target="_blank" rel="noopener">Abrir${a.links.length > 1 ? ' :' + l.porta : ''}</a>`).join('')}
            <button class="btn estrela ${fav ? 'on' : ''}" onclick="favoritar(${q(a.chave)})" title="${fav ? 'Tirar dos favoritos' : 'Favoritar (fica no topo)'}">${fav ? '★' : '☆'}</button>
        </div>
    </div>`;
};
const cardLink = l => {
    const chave = 'l:' + l.id, fav = ATALHOS.favoritos.includes(chave);
    return `<div class="card app-mini atalho">
        <div class="topo"><h3 title="${esc(l.nome)}">${esc(l.nome)}</h3><span class="tag" style="margin:0;">link</span></div>
        <div class="mu linha1" title="${esc(urlLink(l.url))}">${esc(l.desc || urlLink(l.url))}</div>
        <div class="acoes">
            <a class="btn p" href="${esc(urlLink(l.url))}" target="_blank" rel="noopener">Abrir</a>
            <button class="btn estrela ${fav ? 'on' : ''}" onclick="favoritar(${q(chave)})" title="${fav ? 'Tirar dos favoritos' : 'Favoritar (fica no topo)'}">${fav ? '★' : '☆'}</button>
            ${pode('atalhos.gerenciar') ? `<button class="btn d" onclick="removerLink(${q(l.id)}, ${q(l.nome)})">Remover</button>` : ''}
        </div>
    </div>`;
};
function desenharAtalhos() {
    const el = $('#ma-lista'); if (!el || !ATALHOS) return;
    const termo = ATALHOS_Q.trim().toLowerCase();
    const bate = (...t) => !termo || t.join(' ').toLowerCase().includes(termo);
    const itens = [
        ...ATALHOS.apps.filter(a => bate(a.nome, a.links.map(l => l.porta).join(' '))).map(a => ({ chave: a.chave, html: cardAtalho(a), on: a.online })),
        ...ATALHOS.links.filter(l => bate(l.nome, l.desc, l.url)).map(l => ({ chave: 'l:' + l.id, html: cardLink(l), on: true }))
    ];
    const favs = itens.filter(i => ATALHOS.favoritos.includes(i.chave)), resto = itens.filter(i => !ATALHOS.favoritos.includes(i.chave));
    const online = ATALHOS.apps.filter(a => a.online).length;
    $('#ma-n').textContent = `${online} de ${ATALHOS.apps.length} app${ATALHOS.apps.length === 1 ? '' : 's'} online`;
    el.innerHTML = (favs.length ? `<div class="sec">★ Favoritos</div><div class="grid apps-grid">${favs.map(i => i.html).join('')}</div>` : '')
        + (resto.length ? `${favs.length ? '<div class="sec">Todos</div>' : ''}<div class="grid apps-grid">${resto.map(i => i.html).join('')}</div>` : '')
        + (!itens.length ? `<div class="mu" style="padding:8px 0;">${termo ? 'Nenhum app corresponde ao filtro.' : 'Nenhum app com página web ainda. Apps da Loja e Projetos com porta aparecem aqui.'}</div>` : '')
        + (!ATALHOS.docker ? '<div class="mu" style="margin-top:10px;">O Docker está parado: os containers não aparecem agora.</div>' : '');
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
            $('#m').innerHTML = `
                <div id="atalhos" class="card" style="min-width:0;">
                    <div class="secao-topo"><h3>Meus apps</h3>
                        <div class="filtro-bar"><input id="ma-f" placeholder="Filtrar por nome ou porta..." value="${esc(ATALHOS_Q)}" autocomplete="off" oninput="ATALHOS_Q=this.value;desenharAtalhos()"></div>
                        <span class="mu" id="ma-n"></span>
                        ${pode('atalhos.gerenciar') ? '<button class="btn" style="margin:0;" onclick="modalLink()">Adicionar link</button>' : ''}
                    </div>
                    <div id="ma-lista"></div>
                </div>`;
        }
        desenharAtalhos();
    },
    async terminal() { await abaTerminal(); },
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
                <div class="secao-topo"><h3>Tarefas agendadas</h3><span class="mu" style="flex:1;">Ligar, desligar ou reiniciar apps, o NervOS e o servidor, e fazer backups em horários fixos.</span><button class="btn p" style="margin:0;" onclick="modalTarefa()">Nova tarefa</button></div>
                ${TAREFAS.length ? `<div class="tabela-wrap"><table class="tabela tarefas">
                    <thead><tr><th>Ativa</th><th>Tarefa</th><th>Quando</th><th>Próxima</th><th>Última execução</th><th></th></tr></thead>
                    <tbody>${TAREFAS.map(t => `
                        <tr class="${t.ativa ? '' : 'inativa'}">
                            <td><input type="checkbox" class="interruptor" ${t.ativa ? 'checked' : ''} onchange="alternarTarefa(${q(t.id)}, this.checked)" title="Ativar/desativar"></td>
                            <td><b>${esc(t.nome)}</b>${t.nome !== t.descricao ? `<div class="mu">${esc(t.descricao)}</div>` : ''}</td>
                            <td>${esc(diasTexto(t.dias))}<div class="mu">às ${esc(t.hora)}</div></td>
                            <td class="mu">${t.proxima ? esc(fmtHora(t.proxima, true)) : '—'}</td>
                            <td>${t.rodando ? '<span class="rodando-txt">⏳ rodando…</span>' : t.ultima ? `<span class="${t.ultima.ok ? 'ok-txt' : 'erro-txt'}">${t.ultima.ok ? '✔ ok' : '✖ falhou'}</span><div class="mu" title="${esc(t.ultima.msg)}">${esc(fmtHora(t.ultima.em, true))}${t.ultima.ok && t.ultima.msg === 'ok' ? '' : ' · ' + esc(String(t.ultima.msg).slice(0, 90))}</div>` : '<span class="mu">nunca</span>'}</td>
                            <td class="acao">${t.rodando ? '' : `<button class="btn" onclick="executarTarefa(${q(t.id)}, this)">Executar agora</button>`}${t.alvo.tipo === 'windows' ? '<button class="btn" onclick="cancelarWindows(this)" title="Cancela um reinício/desligamento do servidor que já está na contagem de 60 s">Cancelar</button>' : ''}<button class="btn" onclick="modalTarefa(${q(t.id)})">Editar</button><button class="btn d" onclick="excluirTarefa(${q(t.id)})">Excluir</button></td>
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
