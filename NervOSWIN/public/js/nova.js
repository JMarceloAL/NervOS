// Interface Nerv do NervOS (a padrao): visual de paineis tecnicos no estilo Evangelion, seguindo o guia visual do
// usuario (Guia_Visual_Evangelion_para_Claude.docx). As abas sao as mesmas da classica: depois do login este arquivo
// monta a moldura (topo HUD + menu + coluna de telemetria) e carrega o app.js, entao todas as funcoes continuam iguais.
// Aqui ficam: abertura, login animado, componentes visuais, telemetria (so dados reais da API) e alertas em tela cheia.
// Tudo fica dentro desta funcao: o app.js declara nomes globais ($, esc, T, ME, api...) que nao podem ser repetidos.
// Para testar os estados visuais sem esperar um problema real: nova.html?estado=alert (ou NV.demo('alert') no console).
(() => {
    'use strict';

    // ================= utilidades =================
    const $ = (s, r = document) => r.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pad = (n, k = 2) => String(Math.floor(Math.abs(n))).padStart(k, '0');
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
    const calmo = () => document.documentElement.classList.contains('nv-calmo');
    const espera = ms => new Promise(r => setTimeout(r, calmo() ? Math.min(ms, 80) : ms));
    const gb = b => b == null ? '—' : (b / 1073741824).toFixed(1) + ' GB';
    const bits = b => { if (b == null) return '—'; const v = b * 8; return v >= 1e9 ? (v / 1e9).toFixed(1) + ' Gbps' : v >= 1e6 ? (v / 1e6).toFixed(1) + ' Mbps' : v >= 1e3 ? Math.round(v / 1e3) + ' kbps' : Math.round(v) + ' bps'; };
    const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
    const relogio = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const duracao = s => { s = Math.max(0, Math.floor(s)); const d = Math.floor(s / 86400); return `${d ? d + 'D ' : ''}${pad(s % 86400 / 3600)}:${pad(s % 3600 / 60)}:${pad(s % 60)}`; };
    const nivel = v => v >= 95 ? 'critical' : v >= 85 ? 'warning' : 'active';
    const MONO = 'Consolas, "Cascadia Mono", "DejaVu Sans Mono", "Liberation Mono", monospace';

    // ================= sessao e interface =================
    const INTERFACES = { classica: '/painel', nova: '/nova.html' };
    let T = '';
    try { T = localStorage.t || ''; } catch { }
    // ao trocar a porta do NervOS a pagina chega com #t=TOKEN (como na classica): guarda e limpa da barra de endereco
    if (location.hash.startsWith('#t=')) {
        T = decodeURIComponent(location.hash.slice(3));
        try { localStorage.t = T; } catch { }
        history.replaceState(null, '', location.pathname + location.search);
    }
    function esquecerToken() { T = ''; try { localStorage.removeItem('t'); } catch { } }

    // movimento reduzido: o que a pessoa escolheu no botao MOVIMENTO, senao o que o sistema pede
    const lerAjuste = k => { try { return localStorage[k] || ''; } catch { return ''; } };
    const gravarAjuste = (k, v) => { try { localStorage[k] = v; } catch { } };
    function aplicarMovimento() {
        const s = lerAjuste('nv-movimento');
        const reduz = s ? s === 'reduzido' : matchMedia('(prefers-reduced-motion: reduce)').matches;
        document.documentElement.classList.toggle('nv-calmo', reduz);
        const b = $('[data-acao="mov"]'); if (b) { b.setAttribute('aria-pressed', String(!reduz)); b.querySelector('b').textContent = reduz ? 'REDUZIDO' : 'NORMAL'; }
    }
    aplicarMovimento();

    // ---- temas da Nerv: so trocam as cores (nova.css, html[data-tema]); a escolha fica neste navegador ----
    const TEMAS = {
        nerv: { nome: 'NERV', desc: 'Laranja e ciano. É o padrão.' },
        eva01: { nome: 'EVA-01', desc: 'Roxo e verde.' },
        eva02: { nome: 'EVA-02', desc: 'Vermelho e laranja.' }
    };
    let PALETA = {};   // cores lidas do CSS para o que e desenhado em canvas
    function aplicarTema(k) {
        if (!TEMAS[k]) k = 'nerv';
        if (k === 'nerv') delete document.documentElement.dataset.tema; else document.documentElement.dataset.tema = k;
        const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
        PALETA = { '--nv-ciano': v('--nv-ciano'), l: v('--nv-l-rgb'), t: v('--nv-t-rgb') };
        return k;
    }
    aplicarTema(lerAjuste('nv-tema'));
    function escolherTema(k) {
        k = aplicarTema(k);
        gravarAjuste('nv-tema', k);
        window.dispatchEvent(new Event('resize'));   // o grafico em canvas redesenha com as cores novas
        return k;
    }

    // ---- conexao com o servidor: falhas de rede seguidas viram a tela PERDIDO (ver vigiarConexao) ----
    const CONEXAO = { ouvintes: [] };
    const avisarConexao = ok => CONEXAO.ouvintes.forEach(f => f(ok));

    async function api(u, o = {}) {
        o.headers = { ...o.headers, Authorization: 'Bearer ' + T, 'Content-Type': 'application/json' };
        let r;
        try { r = await fetch(u, o); }
        catch { avisarConexao(false); throw Object.assign(new Error('Sem resposta do servidor'), { rede: true }); }
        avisarConexao(true);
        if (r.status === 401) { esquecerToken(); location.replace(INTERFACES.nova); throw 0; }
        const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
        if (!r.ok) throw Object.assign(new Error(j.erro || 'Erro'), { status: r.status });
        return j;
    }

    // ================= estados semanticos (cor, brilho e texto de cada estado; as cores estao no nova.css) =================
    const ESTADOS = {
        idle: 'EM ESPERA', scanning: 'VARRENDO', active: 'ATIVO', warning: 'AVISO', critical: 'CRÍTICO',
        error: 'ERRO', lost: 'SINAL PERDIDO', captured: 'CAPTURADO', offline: 'FORA DO AR'
    };

    // ================= componentes =================
    // Cada componente devolve { el, ... } e muda de estado pelo atributo data-estado (o nova.css decide cor e animacao).

    // StatusIndicator: ponto + rotulo + estado por extenso (o estado nunca depende so da cor)
    function Indicador(rotulo, estado = 'idle') {
        const e = el('span', 'nv-ind', `<i aria-hidden="true"></i><b>${esc(rotulo)}</b><em></em>`);
        const o = { el: e, estado(s, texto) { e.dataset.estado = s; e.querySelector('em').textContent = texto || ESTADOS[s]; return o; } };
        return o.estado(estado);
    }

    // NeonPanel: moldura de linhas finas com cantoneiras, codigo, titulo e estado
    function Painel({ codigo = '', titulo, estado = 'idle', classe = '' }) {
        const e = el('section', ('nv-painel ' + classe).trim());
        e.innerHTML = `<div class="nv-painel-topo"><span class="nv-cod">${esc(codigo)}</span><h4>${esc(titulo)}</h4><span class="nv-painel-est"></span></div><div class="nv-painel-corpo"></div>`;
        const o = {
            el: e, corpo: e.querySelector('.nv-painel-corpo'),
            estado(s, texto) { e.dataset.estado = s; e.querySelector('.nv-painel-est').textContent = texto || ESTADOS[s]; return o; }
        };
        return o.estado(estado);
    }

    // DataColumn: lista compacta de rotulo/valor; o valor que muda pisca uma vez
    function ColunaDados({ titulo = '', classe = '' } = {}) {
        const e = el('div', ('nv-coluna ' + classe).trim(), `${titulo ? `<div class="nv-coluna-tit">${esc(titulo)}</div>` : ''}<ol></ol>`);
        const ol = e.querySelector('ol');
        const o = {
            el: e,
            definir(linhas) {   // [[rotulo, valor, estado?]]
                linhas.forEach(([r, v, s], i) => {
                    let li = ol.children[i];
                    if (!li) { li = el('li', '', '<span></span><b></b>'); li.style.setProperty('--i', i); ol.appendChild(li); }
                    li.firstChild.textContent = r;
                    const b = li.lastChild, txt = String(v);
                    if (b.textContent !== txt) {
                        if (b.textContent) { b.classList.remove('nv-muda'); void b.offsetWidth; b.classList.add('nv-muda'); }
                        b.textContent = txt;
                    }
                    if (s) li.dataset.estado = s; else delete li.dataset.estado;
                });
                while (ol.children.length > linhas.length) ol.lastChild.remove();
                return o;
            }
        };
        return o;
    }

    // TerminalLog: linhas monoespacadas digitadas uma a uma, com cursor piscando
    function Terminal({ max = 9, classe = '' } = {}) {
        const e = el('div', ('nv-term ' + classe).trim(), '<div class="nv-term-linhas"></div><span class="nv-cursor" aria-hidden="true">▌</span>');
        e.setAttribute('role', 'log');
        const box = e.firstChild, fila = [];
        let digitando = false;
        async function seguir() {
            if (digitando) return;
            digitando = true;
            while (fila.length) {
                const { texto, estado } = fila.shift();
                const l = el('div', 'nv-term-l'); if (estado) l.dataset.estado = estado;
                box.appendChild(l);
                while (box.children.length > max) box.firstChild.remove();
                if (calmo() || document.hidden) l.textContent = texto;
                else for (let i = 0; i < texto.length; i += 3) { l.textContent = texto.slice(0, i + 3); await new Promise(r => setTimeout(r, 14)); }
            }
            digitando = false;
        }
        const o = {
            el: e,
            linha(texto, estado) { fila.push({ texto, estado }); seguir(); return o; },
            async fim() { while (digitando || fila.length) await new Promise(r => setTimeout(r, 30)); },
            limpar() { box.innerHTML = ''; fila.length = 0; return o; }
        };
        return o;
    }

    // WaveGraph: series continuas em canvas; cada serie e desenhada como um feixe de linhas desencontradas
    // (o visual de fibras entrelacadas das capturas) e desliza suavemente ate a leitura nova
    function GraficoOndas({ series, max = 100, pontos = 60, intervalo = 3000 }) {
        const e = el('div', 'nv-ondas');
        const cv = el('canvas'); cv.setAttribute('aria-hidden', 'true');
        const leg = el('div', 'nv-ondas-leg');
        e.append(cv, leg);
        series.forEach(s => {
            s.dados = [];
            // cor '--nome' vem do tema (variavel CSS); as outras sao fixas
            s.leg = el('span', '', `<i style="background:${s.cor.startsWith('--') ? `var(${s.cor})` : s.cor}"></i>${esc(s.nome)} <b>—</b>`);
            leg.appendChild(s.leg);
        });
        let desde = performance.now(), ultimoQuadro = 0, rodando = false;
        function desenhar(agora) {
            const w = cv.clientWidth, h = cv.clientHeight;
            if (!w || !h) return;
            const dpr = window.devicePixelRatio || 1;
            if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
            const c = cv.getContext('2d');
            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            c.clearRect(0, 0, w, h);
            // grade, cruzes e regua (fixas)
            c.lineWidth = 1;
            c.strokeStyle = `rgba(${PALETA.l}, 0.16)`;
            for (let i = 1; i < 4; i++) { const y = Math.round(h * i / 4) + 0.5; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
            c.strokeStyle = `rgba(${PALETA.t}, 0.45)`;
            for (let i = 0; i <= 20; i++) { const x = Math.round((w - 1) * i / 20) + 0.5; c.beginPath(); c.moveTo(x, h - (i % 5 ? 3 : 7)); c.lineTo(x, h); c.stroke(); }
            c.strokeStyle = `rgba(${PALETA.t}, 0.3)`;
            for (let gx = 1; gx < 6; gx++) for (let gy = 1; gy < 3; gy++) {
                const x = Math.round(w * gx / 6) + 0.5, y = Math.round(h * gy / 3) + 0.5;
                c.beginPath(); c.moveTo(x - 4, y); c.lineTo(x + 4, y); c.moveTo(x, y - 4); c.lineTo(x, y + 4); c.stroke();
            }
            const frac = calmo() ? 1 : Math.min(1, (agora - desde) / intervalo);
            const passo = w / (pontos - 1), t = calmo() ? 0 : agora / 900;
            series.forEach(s => {
                const d = s.dados;
                if (d.length < 2) return;
                for (let f = 3; f >= 0; f--) {
                    c.strokeStyle = PALETA[s.cor] || s.cor; c.globalAlpha = f ? 0.17 : 0.95; c.lineWidth = f ? 1 : 1.6;
                    c.beginPath();
                    d.forEach((v, i) => {
                        const x = w - (d.length - 1 - i) * passo + (1 - frac) * passo;
                        const y = h - 6 - (Math.min(max, Math.max(0, v)) / max) * (h - 14) + (f ? Math.sin(i * 0.9 + f * 1.7 + t) * f * 2.2 : 0);
                        i ? c.lineTo(x, y) : c.moveTo(x, y);
                    });
                    c.stroke();
                }
            });
            c.globalAlpha = 1;
        }
        // ~25 quadros por segundo e so com a aba visivel; com movimento reduzido desenha so quando chega leitura
        function laco(agora) {
            if (!e.isConnected || calmo()) { rodando = false; return; }
            if (!document.hidden && agora - ultimoQuadro > 38) { ultimoQuadro = agora; desenhar(agora); }
            requestAnimationFrame(laco);
        }
        const ligar = () => { if (!rodando && !calmo()) { rodando = true; requestAnimationFrame(laco); } };
        window.addEventListener('resize', () => desenhar(performance.now()));
        return {
            el: e,
            adicionar(valores, textos = []) {
                series.forEach((s, i) => {
                    s.dados.push(valores[i] ?? 0);
                    if (s.dados.length > pontos + 1) s.dados.shift();
                    s.leg.querySelector('b').textContent = textos[i] ?? Math.round(valores[i] ?? 0) + '%';
                });
                desde = performance.now();
                if (calmo()) desenhar(desde); else ligar();
            }
        };
    }

    // Radar: aneis concentricos, regua angular, varredura girando e um alvo por item (o alvo acende quando a varredura passa)
    function Radar({ rotulo = 'ATIVOS' } = {}) {
        const e = el('div', 'nv-radar');
        const marca = (a, r1, r2) => `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * r2).toFixed(1)}" y2="${(Math.sin(a) * r2).toFixed(1)}"/>`;
        const fatia = (a0, a1) => `M0 0L${(96 * Math.cos(a0)).toFixed(1)} ${(96 * Math.sin(a0)).toFixed(1)}A96 96 0 0 1 ${(96 * Math.cos(a1)).toFixed(1)} ${(96 * Math.sin(a1)).toFixed(1)}Z`;
        const RAD = Math.PI / 180;
        e.innerHTML = `<svg viewBox="-110 -110 220 220" aria-hidden="true">
            <rect class="nv-radar-moldura" x="-106" y="-106" width="212" height="212"/>
            ${[[-106, -106, 1, 1], [106, -106, -1, 1], [-106, 106, 1, -1], [106, 106, -1, -1]].map(([x, y, sx, sy]) => `<path class="nv-radar-canto" d="M${x} ${y + sy * 14}V${y}H${x + sx * 14}"/>`).join('')}
            ${[28, 52, 76, 96].map(r => `<circle class="nv-radar-anel" r="${r}"/>`).join('')}
            <g class="nv-radar-regua">${Array.from({ length: 72 }, (_, i) => marca(i * 5 * RAD, i % 6 ? 92 : 86, 96)).join('')}</g>
            <line class="nv-radar-eixo" x1="-106" y1="0" x2="106" y2="0"/><line class="nv-radar-eixo" x1="0" y1="-106" x2="0" y2="106"/>
            <g class="nv-radar-varre">${[0.07, 0.13, 0.22, 0.4].map((op, i) => `<path d="${fatia((-40 + i * 10) * RAD, (-30 + i * 10) * RAD)}" style="opacity:${op}"/>`).join('')}<line x1="0" y1="0" x2="96" y2="0"/></g>
            <g class="nv-radar-alvos"></g>
            <circle class="nv-radar-centro" r="23"/>
            <text class="nv-radar-num" y="3">—</text><text class="nv-radar-sub" y="13">${esc(rotulo)}</text>
        </svg><div class="nv-radar-info"></div>`;
        const g = e.querySelector('.nv-radar-alvos');
        const antes = new Map();
        const o = {
            el: e,
            // itens: [{ id, nome, estado }] (estado semantico); total/ativos vao no centro
            definir(itens, ativos) {
                delete e.dataset.estado;
                const VOLTA = 4;   // segundos por volta (igual ao nova.css)
                g.innerHTML = itens.map(it => {
                    const h = hash(it.id || it.nome), ang = h % 360, raio = 34 + (h >>> 9) % 56;
                    const x = (Math.cos(ang * RAD) * raio).toFixed(1), y = (Math.sin(ang * RAD) * raio).toFixed(1);
                    const novo = it.estado === 'active' && antes.has(it.id) && antes.get(it.id) !== 'active';
                    return `<g class="nv-alvo" data-estado="${it.estado}" style="animation-delay:${(ang / 360 * VOLTA - VOLTA).toFixed(2)}s">`
                        + `<title>${esc(it.nome)} · ${esc(ESTADOS[it.estado])}</title>`
                        + (novo ? `<circle class="nv-alvo-captura" cx="${x}" cy="${y}" r="4"/>` : '')
                        + `<rect x="${(x - 3.5).toFixed(1)}" y="${(y - 3.5).toFixed(1)}" width="7" height="7" transform="rotate(45 ${x} ${y})"/></g>`;
                }).join('');
                antes.clear(); itens.forEach(it => antes.set(it.id, it.estado));
                e.querySelector('.nv-radar-num').textContent = `${ativos}/${itens.length}`;
                return o;
            },
            offline(texto) {
                e.dataset.estado = 'offline'; g.innerHTML = '';
                e.querySelector('.nv-radar-num').textContent = 'OFF';
                e.querySelector('.nv-radar-info').textContent = texto || '';
                return o;
            },
            info(texto) { e.querySelector('.nv-radar-info').textContent = texto; return o; }
        };
        return o;
    }

    // BarGraph: colunas segmentadas com escala e linha de limite; os segmentos acendem em sequencia de baixo para cima
    function Barras({ limite = 90, segmentos = 16 } = {}) {
        const e = el('div', 'nv-barras', `<div class="nv-barras-escala" aria-hidden="true">${[100, 75, 50, 25, 0].map(v => `<span>${v}</span>`).join('')}</div>`
            + `<div class="nv-barras-area"><div class="nv-barras-limite" style="bottom:${limite}%"><span>LIMITE ${limite}%</span></div><div class="nv-barras-cols"></div></div>`);
        const cols = e.querySelector('.nv-barras-cols');
        const o = {
            el: e,
            definir(itens) {   // [{ nome, pct, info }]
                itens.forEach((it, i) => {
                    let c = cols.children[i];
                    if (!c) {
                        c = el('div', 'nv-barra', `<b class="nv-barra-v"></b><div class="nv-barra-segs">${Array.from({ length: segmentos }, (_, k) => `<i style="--i:${k}"></i>`).join('')}</div><span class="nv-barra-n"></span>`);
                        cols.appendChild(c);
                    }
                    const acesos = Math.round(Math.min(100, Math.max(0, it.pct)) / 100 * segmentos);
                    c.dataset.estado = it.pct >= 95 ? 'critical' : it.pct >= limite ? 'warning' : 'active';
                    c.title = `${it.nome}: ${it.pct.toFixed(0)}%${it.info ? ' · ' + it.info : ''}`;
                    c.querySelector('.nv-barra-v').textContent = it.pct.toFixed(0) + '%';
                    c.querySelector('.nv-barra-n').textContent = it.nome;
                    c.querySelectorAll('.nv-barra-segs i').forEach((s, k) => s.classList.toggle('on', k < acesos));
                });
                while (cols.children.length > itens.length) cols.lastChild.remove();
                return o;
            }
        };
        return o;
    }

    // HexGrid: malha hexagonal; ao mudar o valor, as celulas trocam de estado em grupos (a fronteira avanca aos poucos)
    function MalhaHex({ colunas = 13, linhas = 6 } = {}) {
        const r = 10, w = Math.sqrt(3) * r;
        const cel = [];
        let pts = '';
        for (let lin = 0; lin < linhas; lin++) for (let col = 0; col < colunas; col++) {
            const cx = w / 2 + col * w + (lin % 2 ? w / 2 : 0) + 1, cy = r + lin * r * 1.5 + 1;
            const p = Array.from({ length: 6 }, (_, k) => { const a = (60 * k - 90) * Math.PI / 180; return `${(cx + Math.cos(a) * (r - 1)).toFixed(1)},${(cy + Math.sin(a) * (r - 1)).toFixed(1)}`; }).join(' ');
            cel.push({ lin, col }); pts += `<polygon points="${p}"/>`;
        }
        const largura = w * colunas + w / 2 + 2, altura = r * 1.5 * (linhas - 1) + 2 * r + 2;
        const e = el('div', 'nv-hex', `<svg viewBox="0 0 ${largura.toFixed(1)} ${altura.toFixed(1)}" aria-hidden="true">${pts}</svg><div class="nv-hex-leg"></div>`);
        const polys = [...e.querySelectorAll('polygon')];
        // ordem de preenchimento: de baixo para cima, como uma condicao que se espalha
        const ordem = cel.map((c, i) => i).sort((a, b) => (cel[b].lin - cel[a].lin) || (cel[a].col - cel[b].col));
        let acesas = 0;
        return {
            el: e,
            definir(pct, legenda) {
                const n = Math.round(Math.min(100, Math.max(0, pct)) / 100 * polys.length);
                const [de, ate] = n > acesas ? [acesas, n] : [n, acesas];
                for (let k = de; k < ate; k++) {
                    const p = polys[ordem[k]];
                    p.style.transitionDelay = calmo() ? '0s' : ((n > acesas ? k - de : ate - 1 - k) * 0.025).toFixed(3) + 's';
                    p.classList.toggle('on', n > acesas);
                }
                acesas = n;
                e.dataset.estado = nivel(pct);
                e.querySelector('.nv-hex-leg').textContent = legenda;
            }
        };
    }

    // BarrierGrid (grade de canais): colunas com cabecalho e blocos por fase; os blocos acendem um a um
    function GradeCanais({ colunas, fases = 6 }) {
        const e = el('div', 'nv-canais', colunas.map(c => `<div class="nv-canal" data-estado="idle"><span class="nv-canal-tit">${esc(c)}</span>`
            + Array.from({ length: fases }, (_, k) => `<div class="nv-fase" style="--i:${k}"><span>FASE ${pad(k + 1)}</span><i></i></div>`).join('') + '</div>').join(''));
        const cs = [...e.children];
        return {
            el: e,
            // devolve uma promessa que termina quando a sequencia de blocos acaba (para encadear as etapas)
            estado(i, s) { cs[i].dataset.estado = s; return espera(s === 'active' ? fases * 70 + 120 : 0); }
        };
    }

    // NodeMap (tres modulos ligados a um nucleo): cada modulo tem seu estado; o nucleo mostra quantos estao ativos
    function Triade({ nos, nucleo = 'NERVOS' }) {
        const forma = [
            'M8 8H96L108 20V62L96 74H8Z', 'M132 8H220L232 20V62L220 74H132Z', 'M70 112H158L170 124V166L158 178H70Z'
        ];
        const centro = [[58, 41], [182, 41], [120, 145]];
        const e = el('div', 'nv-triade', `<svg viewBox="0 0 240 186" aria-hidden="true">
            <g class="nv-tri-lig"><path d="M108 41L120 41L120 112"/><path d="M132 41L120 41"/><circle cx="120" cy="88" r="21"/></g>
            ${nos.map((n, i) => `<g class="nv-tri-no" data-k="${esc(n.k)}" data-estado="idle"><path d="${forma[i]}"/><text x="${centro[i][0]}" y="${centro[i][1] - 4}" class="nv-tri-nome">${esc(n.nome)}</text><text x="${centro[i][0]}" y="${centro[i][1] + 12}" class="nv-tri-est">—</text></g>`).join('')}
            <text x="120" y="86" class="nv-tri-nucleo">${esc(nucleo)}</text><text x="120" y="98" class="nv-tri-cont">—</text>
        </svg>`);
        const o = {
            el: e,
            definir(k, s, texto) {
                const g = e.querySelector(`.nv-tri-no[data-k="${k}"]`); if (!g) return o;
                g.dataset.estado = s;
                g.querySelector('.nv-tri-est').textContent = (texto || ESTADOS[s]).slice(0, 22);
                const todos = [...e.querySelectorAll('.nv-tri-no')], ok = todos.filter(x => x.dataset.estado === 'active').length;
                e.querySelector('.nv-tri-cont').textContent = `${ok}/${todos.length} OK`;
                e.dataset.estado = ok === todos.length ? 'active' : todos.some(x => ['error', 'critical', 'lost'].includes(x.dataset.estado)) ? 'critical' : 'warning';
                return o;
            }
        };
        return o;
    }

    // AlertScreen: interrompe a tela com vermelho, listras diagonais e uma palavra enorme (ou a mira de CAPTURA)
    const Alerta = (() => {
        const raiz = el('div', 'nv-alerta');
        raiz.hidden = true;
        raiz.setAttribute('role', 'alert');
        let timer = 0, atual = null, fim = null;
        function mostrar({ tipo = 'alert', palavra = 'ALERTA', titulo = '', linhas = [], duracao = 2600, persistente = false }) {
            if (!raiz.isConnected) document.body.appendChild(raiz);
            clearTimeout(timer);
            if (fim) fim();
            atual = { tipo, persistente };
            raiz.dataset.tipo = tipo;
            const txt = `<div class="nv-al-tit">${esc(titulo)}</div><div class="nv-al-palavra">${esc(palavra)}</div>`
                + `<div class="nv-al-linhas">${linhas.map(l => `<div>${esc(l)}</div>`).join('')}</div>`
                + (persistente ? '' : '<div class="nv-al-dica">clique ou Esc para fechar</div>');
            raiz.innerHTML = tipo === 'captured'
                ? `<div class="nv-al-mira"><svg viewBox="0 0 400 240" aria-hidden="true"><path class="nv-al-caixa" d="M40 30H360V210H40Z"/><path class="nv-al-caixa2" d="M60 44H340V196H60Z"/><ellipse cx="200" cy="120" rx="150" ry="70"/><path class="nv-al-cruz" d="M0 120H40M360 120H400M200 0V30M200 210V240"/></svg><div class="nv-al-centro">${txt}</div></div>`
                : `<div class="nv-al-faixa"></div><div class="nv-al-centro">${txt}</div><div class="nv-al-faixa nv-al-faixa-b"></div>`;
            raiz.hidden = false;
            raiz.classList.remove('nv-al-entra'); void raiz.offsetWidth; raiz.classList.add('nv-al-entra');
            if (!persistente && duracao) timer = setTimeout(esconder, duracao);
            return new Promise(res => { fim = res; });
        }
        function esconder() {
            clearTimeout(timer);
            if (raiz.hidden) return;
            raiz.hidden = true; raiz.innerHTML = ''; atual = null;
            const f = fim; fim = null; if (f) f();
        }
        raiz.addEventListener('click', () => { if (atual && !atual.persistente) esconder(); });
        document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && atual && !atual.persistente) esconder(); });
        return { mostrar, esconder, get tipo() { return atual && atual.tipo; } };
    })();

    // emblema da abertura: aneis e moldura desenhados aqui (nao e imagem de fundo) com o icone do NervOS no meio
    function emblema() {
        const oct = r => Array.from({ length: 8 }, (_, k) => { const a = (45 * k + 22.5) * Math.PI / 180; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join(' ');
        const hex = r => Array.from({ length: 6 }, (_, k) => { const a = (60 * k - 90) * Math.PI / 180; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join(' ');
        return `<svg class="nv-emblema" viewBox="-120 -120 240 240" aria-hidden="true">
            <polygon class="nv-em-oct" points="${oct(112)}"/>
            <circle class="nv-em-anel nv-em-a1" r="100"/>
            <circle class="nv-em-anel nv-em-a2" r="88"/>
            <circle class="nv-em-anel nv-em-a3" r="76"/>
            <g class="nv-em-raios">${Array.from({ length: 6 }, (_, k) => `<line x1="0" y1="-112" x2="0" y2="-96" transform="rotate(${k * 60})"/>`).join('')}</g>
            <polygon class="nv-em-hex" points="${hex(62)}"/>
            <image href="img/icon_nerv.png" x="-44" y="-44" width="88" height="88"/>
        </svg>`;
    }

    // ================= abertura e login =================
    const RAIZ = () => $('#nv-raiz');

    function infoEstacao() {
        const ua = navigator.userAgent;
        const nav = (/Edg\/(\d+)/.exec(ua) && 'EDGE ' + /Edg\/(\d+)/.exec(ua)[1]) || (/Firefox\/(\d+)/.exec(ua) && 'FIREFOX ' + /Firefox\/(\d+)/.exec(ua)[1])
            || (/Chrome\/(\d+)/.exec(ua) && 'CHROME ' + /Chrome\/(\d+)/.exec(ua)[1]) || (/Safari\//.test(ua) && 'SAFARI') || 'NAVEGADOR';
        const so = /Windows/.test(ua) ? 'WINDOWS' : /Android/.test(ua) ? 'ANDROID' : /iPhone|iPad/.test(ua) ? 'IOS' : /Mac OS/.test(ua) ? 'MACOS' : /Linux/.test(ua) ? 'LINUX' : '—';
        let fuso = '—'; try { fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || '—'; } catch { }
        return { nav, so, linhas: [
            ['NAVEGADOR', nav], ['SISTEMA', so], ['TELA', `${screen.width}×${screen.height}`], ['JANELA', `${innerWidth}×${innerHeight}`],
            ['IDIOMA', (navigator.language || '—').toUpperCase()], ['FUSO', fuso.toUpperCase()], ['NÚCLEOS', navigator.hardwareConcurrency || '—'],
            ['MOVIMENTO', calmo() ? 'REDUZIDO' : 'NORMAL']
        ] };
    }

    // tempo de resposta do servidor (arquivo pequeno, sem cache); null se nao respondeu
    async function medirEnlace() {
        const t0 = performance.now();
        try {
            const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
            const r = await fetch('img/icon_nerv.png?e=' + Date.now(), { method: 'HEAD', cache: 'no-store', signal: ctl.signal });
            clearTimeout(to);
            return r.ok ? Math.max(1, Math.round(performance.now() - t0)) : null;
        } catch { return null; }
    }

    let TERM_AB = null, GRADE = null;

    async function abertura() {
        const comSessao = !!T;
        const r = RAIZ();
        r.innerHTML = `<div class="nv-ab">
            <div class="nv-ab-topo"><span>NERVOS // SEQUÊNCIA DE ABERTURA</span><span class="nv-ab-int">INTERFACE NERV</span><span class="nv-ab-rel">--:--:--</span></div>
            <div class="nv-ab-esq"></div>
            <div class="nv-ab-centro">
                <div class="nv-ab-emblema">${emblema()}</div>
                <h1 class="nv-ab-titulo" aria-label="NervOS">NERVOS</h1>
                <p class="nv-ab-sub">CENTRAL DE CONTROLE DO SERVIDOR</p>
                <div class="nv-ab-acao"></div>
            </div>
            <div class="nv-ab-dir"></div>
            <div class="nv-ab-term"></div>
            <div class="nv-ab-regua" aria-hidden="true">${Array.from({ length: 11 }, (_, i) => `<span>${i - 5 > 0 ? '+' : ''}${i - 5}</span>`).join('')}</div>
            <div class="nv-varredura" aria-hidden="true"></div>
        </div>`;
        const tick = () => { const x = $('.nv-ab-rel'); if (x) x.textContent = relogio(new Date()); };
        tick(); const relTimer = setInterval(() => { if (!$('.nv-ab-rel')) clearInterval(relTimer); else tick(); }, 1000);

        const info = infoEstacao();
        const esq = ColunaDados({ titulo: 'ESTAÇÃO DO OPERADOR' }), dir = ColunaDados({ titulo: 'ENLACE COM O SERVIDOR' });
        $('.nv-ab-esq').appendChild(esq.el); $('.nv-ab-dir').appendChild(dir.el);
        TERM_AB = Terminal({ max: 6 });
        $('.nv-ab-term').appendChild(TERM_AB.el);

        await espera(comSessao ? 150 : 650);
        r.firstElementChild.dataset.fase = '1';   // o nova.css revela as colunas em sequencia
        esq.definir(info.linhas);
        const enlace = [['ENDEREÇO', location.host.toUpperCase()], ['PROTOCOLO', location.protocol.replace(':', '').toUpperCase()], ['SESSÃO SALVA', comSessao ? 'ENCONTRADA' : 'NENHUMA']];
        dir.definir(enlace);
        TERM_AB.linha('NERVOS INTERFACE NERV ............ CARREGADA');
        TERM_AB.linha(`ESTAÇÃO ......................... ${info.nav} / ${info.so}`);
        // amostras reais do tempo de resposta (as colunas vao se preenchendo como uma inicializacao)
        const amostras = [];
        for (let i = 0; i < (comSessao ? 2 : 5); i++) {
            const ms = await medirEnlace();
            amostras.push(ms);
            dir.definir([...enlace, ...amostras.map((v, k) => [`AMOSTRA ${pad(k + 1)}`, v == null ? 'SEM RESPOSTA' : v + ' MS', v == null ? 'error' : undefined])]);
            if (!comSessao) await espera(160);
        }
        const bons = amostras.filter(v => v != null);
        TERM_AB.linha(bons.length ? `ENLACE COM ${location.host.toUpperCase()} ......... ${Math.round(bons.reduce((a, b) => a + b, 0) / bons.length)} MS` : 'ENLACE COM O SERVIDOR ............ SEM RESPOSTA', bons.length ? undefined : 'error');
        r.firstElementChild.dataset.fase = '2';
        if (comSessao) {
            TERM_AB.linha('SESSÃO SALVA ..................... VALIDANDO');
            await TERM_AB.fim();
            return abrirPainel({ curto: true });
        }
        TERM_AB.linha('AGUARDANDO IDENTIFICAÇÃO DO OPERADOR');
        await TERM_AB.fim();
        mostrarLogin();
    }

    function mostrarLogin(msgErro) {
        const acao = $('.nv-ab-acao'); if (!acao) return;
        acao.innerHTML = `<form class="nv-login" novalidate>
            <div class="nv-login-tit"><span class="nv-cod">ID</span>IDENTIFICAÇÃO DO OPERADOR</div>
            <label class="nv-campo"><span>USUÁRIO</span><input id="nv-usuario" autocomplete="username" spellcheck="false" autocapitalize="off"></label>
            <label class="nv-campo"><span>SENHA</span><input id="nv-senha" type="password" autocomplete="current-password"></label>
            <div class="nv-login-erro" role="alert">${esc(msgErro || '')}</div>
            <button class="nv-btn nv-btn-p" type="submit">ENTRAR</button>
        </form>`;
        const f = acao.firstElementChild;
        f.addEventListener('submit', entrar);
        if (msgErro) { f.classList.add('nv-tremer'); $('#nv-senha').focus(); } else $('#nv-usuario').focus();
    }

    function mostrarGrade() {
        const acao = $('.nv-ab-acao');
        GRADE = GradeCanais({ colunas: ['SERVIDOR', 'OPERADOR', 'INTERFACE'] });
        acao.innerHTML = '';
        acao.appendChild(GRADE.el);
        return GRADE;
    }

    async function entrar(ev) {
        ev.preventDefault();
        const usuario = $('#nv-usuario').value.trim(), senha = $('#nv-senha').value;
        if (!usuario || !senha) {
            const e = $('.nv-login-erro'); e.textContent = 'Informe usuário e senha.';
            const f = $('.nv-login'); f.classList.remove('nv-tremer'); void f.offsetWidth; f.classList.add('nv-tremer');
            return;
        }
        const grade = mostrarGrade();
        grade.estado(0, 'scanning');
        TERM_AB.linha(`AUTENTICANDO OPERADOR ${usuario.toUpperCase()}`);
        let j;
        try {
            const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario, senha }) });
            j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.erro || 'Não foi possível entrar');
        } catch (e) {
            const msg = e instanceof TypeError ? 'Sem resposta do servidor' : e.message;
            await grade.estado(0, 'error');
            TERM_AB.linha('ACESSO NEGADO: ' + msg.toUpperCase(), 'error');
            await Alerta.mostrar({ tipo: 'error', palavra: 'ERRO', titulo: 'ACESSO NEGADO', linhas: [msg], duracao: 2200 });
            mostrarLogin(msg);
            $('#nv-usuario').value = usuario;
            return;
        }
        T = j.token;
        try { localStorage.t = T; } catch { }
        await grade.estado(0, 'active');
        abrirPainel({ curto: false });
    }

    // valida a sessao, monta a moldura e carrega o app.js (as abas); cada etapa real acende uma coluna da grade
    async function abrirPainel({ curto }) {
        const grade = GRADE || mostrarGrade();
        if (curto) await grade.estado(0, 'active');
        grade.estado(1, 'scanning');
        let me;
        try {
            const r = await fetch('/api/me', { headers: { Authorization: 'Bearer ' + T } });
            if (r.status === 401) { esquecerToken(); TERM_AB.linha('SESSÃO SALVA ..................... EXPIRADA'); await grade.estado(1, 'error'); GRADE = null; return mostrarLogin(); }
            me = await r.json();
            if (!r.ok) throw new Error(me.erro || 'Erro ao ler o operador');
        } catch (e) {
            const msg = e instanceof TypeError ? 'Sem resposta do servidor' : e.message;
            await grade.estado(1, 'error');
            TERM_AB.linha('FALHA: ' + msg.toUpperCase(), 'error');
            await Alerta.mostrar({ tipo: 'error', palavra: 'ERRO', titulo: 'OPERADOR NÃO VALIDADO', linhas: [msg], duracao: 2400 });
            GRADE = null;
            return mostrarLogin(msg);
        }
        TERM_AB.linha(`OPERADOR ${me.usuario.toUpperCase()} · PERFIL ${(me.perfil ? me.perfil.nome : 'SEM PERFIL').toUpperCase()}`);
        await grade.estado(1, 'active');
        grade.estado(2, 'scanning');
        montarMoldura(me);
        try { await carregarApp(); }
        catch (e) {
            await grade.estado(2, 'error');
            await Alerta.mostrar({ tipo: 'error', palavra: 'ERRO', titulo: 'INTERFACE', linhas: [e.message], persistente: true });
            return;
        }
        await grade.estado(2, 'active');
        if (!curto) await Alerta.mostrar({ tipo: 'captured', palavra: 'AUTORIZADO', titulo: 'ACESSO DO OPERADOR', linhas: [`OPERADOR ${me.usuario}`, `PERFIL ${me.perfil ? me.perfil.nome : 'sem perfil'}`], duracao: 1300 });
        // corte seco para o painel (sem transicao de navegacao convencional)
        RAIZ().innerHTML = ''; RAIZ().hidden = true;
        document.body.classList.add('nv-no-painel');
        $('#app').classList.add('nv-entra');
        if (!me.trocarSenha) iniciarTelemetria(me);
        else { ESPERA_SENHA = true; if (TOPO) TOPO.aba('--', 'Nova senha'); }
        demoPelaUrl();
    }

    const carregarApp = () => new Promise((ok, falha) => {
        const s = el('script');
        s.src = 'js/app.js';
        s.onload = ok;
        s.onerror = () => falha(new Error('Não foi possível carregar js/app.js'));
        document.body.appendChild(s);
    });

    // ================= moldura: topo HUD + menu (do app.js) + conteudo + coluna de telemetria =================
    let TOPO = null;

    function montarMoldura(me) {
        const app = el('div', 'nv-app');
        app.id = 'app';
        if (lerAjuste('nv-hud') === 'off') app.classList.add('nv-sem-hud');
        app.innerHTML = `
            <header>
                <div class="stripe"></div>
                <div class="brand">
                    <img src="img/icon_nerv.png" alt="">
                    <div><b>NervOS</b><span>Central de controle</span></div>
                    <span class="aba-atual" id="aba-atual"></span>
                    <button class="menu-btn" id="menu-btn" aria-label="Abrir menu" aria-expanded="false" onclick="alternarMenu()">☰</button>
                </div>
                <div class="nav-user" id="usuario-atual"></div>
                <nav id="nav"></nav>
            </header>
            <main id="m"></main>
            <aside id="nv-hud" aria-label="Telemetria do servidor"></aside>`;
        TOPO = Topo(me);
        app.prepend(TOPO.el);
        document.body.appendChild(app);
    }

    // HUDHeader: aba atual com codigo, faixa de avisos, relogio, tempo ligado, tempo real e ajustes da tela
    function Topo(me) {
        const e = el('div', 'nv-topo');
        e.id = 'nv-topo';
        e.innerHTML = `
            <div class="nv-topo-aba"><span class="nv-topo-cod">00</span><b class="nv-topo-nome">—</b></div>
            <div class="nv-topo-faixa" aria-live="polite"></div>
            <div class="nv-topo-dados"><span class="nv-topo-lig" title="Tempo ligado do servidor"></span><span class="nv-topo-rel" title="Hora deste computador">--:--:--</span></div>
            <div class="nv-topo-ind"></div>
            <div class="nv-topo-btns">
                <button class="nv-tbtn" data-acao="hud" title="Mostrar ou esconder a coluna de telemetria">TELEMETRIA <b></b></button>
                <button class="nv-tbtn" data-acao="mov" title="Reduzir animações e piscadas">MOVIMENTO <b></b></button>
            </div>`;
        const ind = Indicador('TEMPO REAL', 'scanning').estado('scanning', 'CONECTANDO');
        e.querySelector('.nv-topo-ind').appendChild(ind.el);
        let ligado = null;
        const tick = () => {
            e.querySelector('.nv-topo-rel').textContent = relogio(new Date());
            if (ligado) e.querySelector('.nv-topo-lig').textContent = 'LIGADO ' + duracao(ligado.s + (Date.now() - ligado.em) / 1000);
        };
        tick(); setInterval(tick, 1000);
        const hudBtn = e.querySelector('[data-acao="hud"]');
        const marcarHud = () => { const on = !$('#app').classList.contains('nv-sem-hud'); hudBtn.setAttribute('aria-pressed', String(on)); hudBtn.querySelector('b').textContent = on ? 'ON' : 'OFF'; };
        hudBtn.addEventListener('click', () => { const a = $('#app'); a.classList.toggle('nv-sem-hud'); gravarAjuste('nv-hud', a.classList.contains('nv-sem-hud') ? 'off' : 'on'); marcarHud(); window.dispatchEvent(new Event('resize')); });
        e.querySelector('[data-acao="mov"]').addEventListener('click', () => { gravarAjuste('nv-movimento', calmo() ? 'normal' : 'reduzido'); aplicarMovimento(); });
        setTimeout(() => { marcarHud(); aplicarMovimento(); });
        return {
            el: e, ind,
            aba(cod, nome) {
                e.querySelector('.nv-topo-cod').textContent = cod;
                const n = e.querySelector('.nv-topo-nome'); n.textContent = nome.toUpperCase();
                n.classList.remove('nv-muda'); void n.offsetWidth; n.classList.add('nv-muda');
            },
            ligado(seg) { ligado = { s: seg, em: Date.now() }; tick(); },
            // avisos: [{ estado, texto }] (o mais grave define a cor da faixa)
            faixa(avisos) {
                const f = e.querySelector('.nv-topo-faixa');
                if (!avisos.length) { f.innerHTML = ''; delete f.dataset.estado; return; }
                f.dataset.estado = avisos.some(a => a.estado === 'critical') ? 'critical' : 'warning';
                const txt = avisos.map(a => `${a.estado === 'critical' ? 'CRÍTICO' : 'AVISO'} // ${a.texto}`).join('   ·   ');
                if (f.dataset.txt !== txt) { f.dataset.txt = txt; f.innerHTML = `<span>${esc(txt)}</span>`; }
            }
        };
    }

    // avisos do app.js (troca de aba, tempo real e conexao), so na interface Nerv
    document.addEventListener('nervos:aba', ev => {
        const { k, nome } = ev.detail || {};
        const botoes = [...document.querySelectorAll('nav button[data-k]')];
        const i = botoes.findIndex(b => b.dataset.k === k);
        if (TOPO) TOPO.aba(pad(i + 1), nome || k);
        const m = $('#m');
        if (m && !calmo()) { m.classList.remove('nv-varre'); void m.offsetWidth; m.classList.add('nv-varre'); }
    });

    // ================= telemetria (coluna da direita; so dados reais, cada bloco so com a permissao certa) =================
    // o canal de tempo real pode abrir antes da telemetria comecar: o ultimo estado fica guardado em SSE_OK
    const OUVIR = { stats: [], containers: [], conexao: [] };
    let SSE_OK = null;
    document.addEventListener('nervos:sse', ev => { const d = ev.detail || {}; (OUVIR[d.tipo] || []).forEach(f => f(d.dados)); });
    document.addEventListener('nervos:conexao', ev => { SSE_OK = !!(ev.detail && ev.detail.ok); OUVIR.conexao.forEach(f => f(SSE_OK)); });

    // repete fn a cada ms (pula enquanto a aba do navegador esta escondida)
    const cada = (ms, fn) => { const r = () => { if (!document.hidden) fn(); }; r(); return setInterval(r, ms); };

    let TELEMETRIA = null, ESPERA_SENHA = false;
    // quem precisou trocar a senha ve a telemetria assim que o app.js abre a primeira aba depois da troca
    document.addEventListener('nervos:aba', () => {
        if (!ESPERA_SENHA) return;
        ESPERA_SENHA = false;
        api('/api/me').then(m => { if (!m.trocarSenha) iniciarTelemetria(m); else ESPERA_SENHA = true; }).catch(() => { ESPERA_SENHA = true; });
    });

    function iniciarTelemetria(me) {
        if (TELEMETRIA) return;
        const pode = p => me.permissoes.includes(p);
        const hud = $('#nv-hud');
        const blocos = [];
        const novo = (cfg) => { const p = Painel(cfg); p.el.dataset.cod = cfg.codigo; p.el.style.setProperty('--i', blocos.length); blocos.push(p); hud.appendChild(p.el); return p; };
        TELEMETRIA = {};

        // ---- 01 modulos: servidor (tempo real), Docker e rede ----
        const pMod = novo({ codigo: '01', titulo: 'MÓDULOS', estado: 'scanning' });
        const tri = Triade({ nos: [{ k: 'srv', nome: 'SERVIDOR' }, { k: 'dk', nome: 'DOCKER' }, { k: 'net', nome: 'REDE' }] });
        pMod.corpo.appendChild(tri.el);
        tri.definir('srv', 'scanning', 'CONECTANDO').definir('dk', 'scanning', 'CONSULTANDO').definir('net', pode('monitor.ver') ? 'scanning' : 'offline', pode('monitor.ver') ? 'MEDINDO' : 'SEM PERMISSÃO');
        const estadoMod = () => { const s = tri.el.dataset.estado; pMod.estado(s === 'active' ? 'active' : s, s === 'active' ? 'OPERACIONAL' : s === 'critical' ? 'FALHA' : 'ATENÇÃO'); };
        TELEMETRIA.tri = tri;

        // tempo real: o app.js avisa quando o canal abre ou cai
        const marcarTempoReal = ok => {
            TOPO.ind.estado(ok ? 'active' : 'warning', ok ? 'AO VIVO' : 'RECONECTANDO');
            tri.definir('srv', ok ? 'active' : 'warning', ok ? 'TEMPO REAL' : 'RECONECTANDO'); estadoMod();
        };
        OUVIR.conexao.push(ok => { marcarTempoReal(ok); if (!ok) sondar(); });
        if (SSE_OK !== null) marcarTempoReal(SSE_OK);

        const lerDocker = async () => {
            try {
                const s = await api('/api/docker/status');
                tri.definir('dk', s.rodando ? 'active' : s.abrindo ? 'scanning' : 'offline', s.rodando ? (s.versao ? 'V' + s.versao : 'RODANDO') : s.abrindo ? 'ABRINDO' : s.instalado ? 'PARADO' : 'NÃO INSTALADO');
            } catch (e) { if (e) tri.definir('dk', 'error', 'SEM RESPOSTA'); }
            estadoMod();
        };
        cada(20000, lerDocker);

        // ---- 02 containers no radar ----
        if (pode('containers.ver')) {
            const p = novo({ codigo: '02', titulo: 'CONTAINERS', estado: 'scanning' });
            const radar = Radar({ rotulo: 'RODANDO' });
            p.corpo.appendChild(radar.el);
            const MAPA = { running: 'active', restarting: 'warning', paused: 'warning', created: 'idle', exited: 'offline', dead: 'error', removing: 'warning' };
            let lendo = false, pend = 0;
            const ler = async () => {
                if (lendo) return; lendo = true;
                try {
                    const l = await api('/api/containers');
                    const ativos = l.filter(c => c.estado === 'running').length;
                    radar.definir(l.map(c => ({ id: c.id, nome: c.titulo || c.nome, estado: MAPA[c.estado] || 'idle' })), ativos)
                        .info(l.length ? `${ativos} RODANDO · ${l.length - ativos} PARADOS` : 'NENHUM CONTAINER');
                    p.estado(l.some(c => c.estado === 'dead') ? 'error' : ativos ? 'active' : 'idle', l.length ? `${ativos}/${l.length} RODANDO` : 'VAZIO');
                } catch (e) {
                    if (e && e.status === 503) { radar.offline('O DOCKER NÃO ESTÁ RODANDO'); p.estado('offline'); }
                    else if (e) p.estado('error', 'SEM RESPOSTA');
                }
                lendo = false;
            };
            cada(15000, ler);
            OUVIR.containers.push(() => { clearTimeout(pend); pend = setTimeout(ler, 500); });   // o Docker avisou que algo mudou
            TELEMETRIA.radar = radar; TELEMETRIA.pCont = p;
        }

        // ---- 03 processador e memoria, 04 matriz de memoria, 05 discos (vem do canal de tempo real, a cada 3 s) ----
        if (pode('monitor.ver')) {
            const pOnd = novo({ codigo: '03', titulo: 'CPU · MEMÓRIA', estado: 'scanning' });
            const ondas = GraficoOndas({ series: [{ nome: 'CPU', cor: '#ff4fd8' }, { nome: 'MEM', cor: '--nv-ciano' }] });
            const dados = ColunaDados({ classe: 'nv-coluna-mini' });
            pOnd.corpo.append(ondas.el, dados.el);
            const pHex = novo({ codigo: '04', titulo: 'MATRIZ DE MEMÓRIA', estado: 'scanning' });
            const malha = MalhaHex();
            pHex.corpo.appendChild(malha.el);
            const pDis = novo({ codigo: '05', titulo: 'DISCOS', estado: 'scanning' });
            const barras = Barras({ limite: 90 });
            pDis.corpo.appendChild(barras.el);
            let ultimo = 0;
            const aplicar = s => {
                if (!s || !s.cpu) return;
                ultimo = Date.now();
                const cpu = s.cpu.uso || 0, ram = s.ram.total ? s.ram.usado / s.ram.total * 100 : 0;
                ondas.adicionar([cpu, ram], [cpu.toFixed(0) + '%', ram.toFixed(0) + '%']);
                dados.definir([
                    ['CPU', cpu.toFixed(0) + '%', nivel(cpu)], ['TEMP', s.cpu.temp ? Math.round(s.cpu.temp) + ' °C' : '—'],
                    ['MEM', `${(s.ram.usado / 1073741824).toFixed(1)}/${gb(s.ram.total)}`, nivel(ram)], ['LIGADO', duracao(s.uptime)]
                ]);
                pOnd.estado(nivel(Math.max(cpu, ram)));
                malha.definir(ram, `${ram.toFixed(0)}% EM USO · ${gb(s.ram.usado)} DE ${gb(s.ram.total)} · ${gb(s.ram.total - s.ram.usado)} LIVRES`);
                pHex.estado(nivel(ram), ram.toFixed(0) + '%');
                const ds = [...(s.discos || [])].filter(d => d.total).sort((a, b) => String(a.ponto).localeCompare(String(b.ponto))).slice(0, 8);
                barras.definir(ds.map(d => ({ nome: String(d.ponto).replace(/[\\/]$/, '') || '/', pct: d.usado / d.total * 100, info: `${gb(d.total - d.usado)} livres de ${gb(d.total)}` })));
                const pior = ds.reduce((m, d) => Math.max(m, d.usado / d.total * 100), 0);
                pDis.estado(ds.length ? nivel(pior) : 'idle', ds.length ? `MAIOR USO ${pior.toFixed(0)}%` : 'SEM DADOS');
                TOPO.ligado(s.uptime);
                regras(cpu, ram, ds);
            };
            OUVIR.stats.push(aplicar);
            // primeira leitura na hora, e de novo se o tempo real ficar mudo (ex.: reconectando)
            cada(6000, () => { if (Date.now() - ultimo > 8000) api('/api/stats').then(aplicar).catch(() => { }); });

            // rede: velocidade das placas de verdade (a mesma medicao da aba Graficos)
            const lerRede = async () => {
                try {
                    const r = await api('/api/rede');
                    if (r.rx != null) tri.definir('net', 'active', `↓${bits(r.rx)} ↑${bits(r.tx)}`);
                    else if (r.erro) tri.definir('net', 'error', 'SEM MEDIÇÃO');
                    else tri.definir('net', 'scanning', 'MEDINDO');
                } catch (e) { if (e) tri.definir('net', e.status === 404 ? 'offline' : 'error', e.status === 404 ? 'REINICIE O NERVOS' : 'SEM RESPOSTA'); }
                estadoMod();
            };
            cada(10000, lerRede);
        }

        // ---- 06 registro de atividades no terminal ----
        if (pode('atividades.ver')) {
            const p = novo({ codigo: '06', titulo: 'REGISTRO', estado: 'scanning', classe: 'nv-painel-reg' });
            const term = Terminal({ max: 8 });
            p.corpo.appendChild(term.el);
            const vistos = new Set();
            const ler = async () => {
                try {
                    const r = await api('/api/atividades?por=8');
                    const novos = r.itens.filter(a => !vistos.has(a.em + a.texto)).reverse();
                    novos.forEach(a => {
                        vistos.add(a.em + a.texto);
                        const d = new Date(a.em);
                        term.linha(`${pad(d.getHours())}:${pad(d.getMinutes())} ${a.usuario} ${a.texto}`, a.ok === false ? 'error' : undefined);
                    });
                    p.estado(r.itens.some(a => a.ok === false) ? 'warning' : 'active', `${r.total} REGISTROS`);
                } catch (e) { if (e) p.estado('error', 'SEM RESPOSTA'); }
            };
            cada(20000, ler);
        }

        if (blocos.length === 1) hud.classList.add('nv-hud-curto');
        else ordenarHud(hud);
    }

    // ---- ordem da telemetria: arrastar um painel pelo titulo (ou Alt + setas) muda a ordem; fica guardada neste navegador ----
    function ordenarHud(hud) {
        const paineis = () => [...hud.children].filter(e => e.classList.contains('nv-painel'));
        const gravar = () => gravarAjuste('nv-hud-ordem', paineis().map(e => e.dataset.cod).join(','));
        // a entrada dos paineis e uma animacao CSS que recomeca quando o elemento muda de lugar: desliga antes de mover
        const soltar = e => { e.style.animation = 'none'; };
        const salva = lerAjuste('nv-hud-ordem').split(',').filter(Boolean);
        if (salva.length) {
            // painel que nao estava na ordem salva (ex.: permissao nova) vai para o fim, na ordem de sempre
            const pos = e => { const i = salva.indexOf(e.dataset.cod); return i < 0 ? 100 + Number(e.dataset.cod) : i; };
            paineis().sort((a, b) => pos(a) - pos(b)).forEach((e, i) => { e.style.setProperty('--i', i); hud.appendChild(e); });
        }
        paineis().forEach(e => {
            const t = e.querySelector('.nv-painel-topo');
            t.tabIndex = 0;
            t.title = 'Arraste para mudar a ordem (ou Alt + seta para cima/baixo)';
        });

        let arr = null;   // painel sendo arrastado: { el, id, y0, moveu }
        const mover = ev => {
            if (!arr || ev.pointerId !== arr.id) return;
            if (!arr.moveu) {
                if (Math.abs(ev.clientY - arr.y0) < 5) return;   // so um clique: nao arrasta
                arr.moveu = true;
                paineis().forEach(soltar);
                arr.el.classList.add('nv-arrastando');
                document.documentElement.classList.add('nv-hud-arrastando');
            }
            // perto da borda da coluna, rola para alcancar os paineis de fora da tela
            const r = hud.getBoundingClientRect();
            if (ev.clientY < r.top + 40) hud.scrollTop -= 14; else if (ev.clientY > r.bottom - 40) hud.scrollTop += 14;
            // entra antes do primeiro painel cuja metade esta abaixo do ponteiro; se nenhum, vai para o fim
            const antes = paineis().find(e => e !== arr.el && ev.clientY < e.getBoundingClientRect().top + e.offsetHeight / 2);
            if (antes) { if (arr.el.nextElementSibling !== antes) hud.insertBefore(arr.el, antes); }
            else if (hud.lastElementChild !== arr.el) hud.appendChild(arr.el);
        };
        const fim = ev => {
            if (!arr || ev.pointerId !== arr.id) return;
            document.removeEventListener('pointermove', mover);
            document.removeEventListener('pointerup', fim);
            document.removeEventListener('pointercancel', fim);
            if (arr.moveu) { arr.el.classList.remove('nv-arrastando'); document.documentElement.classList.remove('nv-hud-arrastando'); gravar(); }
            arr = null;
        };
        hud.addEventListener('pointerdown', ev => {
            const t = ev.target.closest('.nv-painel-topo');
            if (!t || ev.button !== 0 || arr) return;
            ev.preventDefault();   // nao seleciona texto ao arrastar
            arr = { el: t.parentElement, id: ev.pointerId, y0: ev.clientY, moveu: false };
            // escuta no documento: mover o painel no DOM cancelaria a captura do ponteiro
            document.addEventListener('pointermove', mover);
            document.addEventListener('pointerup', fim);
            document.addEventListener('pointercancel', fim);
        });
        hud.addEventListener('keydown', ev => {
            const t = ev.target.closest('.nv-painel-topo');
            if (!t || !ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
            ev.preventDefault();
            const e = t.parentElement, viz = ev.key === 'ArrowUp' ? e.previousElementSibling : e.nextElementSibling;
            if (!viz) return;
            paineis().forEach(soltar);
            if (ev.key === 'ArrowUp') hud.insertBefore(e, viz); else hud.insertBefore(viz, e);
            t.focus();
            e.scrollIntoView({ block: 'nearest' });
            gravar();
        });
    }

    // ================= alertas a partir dos dados reais =================
    const JA_ALERTOU = new Set();
    let cpuAlta = 0, demoFaixaAte = 0;   // a faixa de uma demonstracao fica 8 s antes de voltar aos avisos reais
    function regras(cpu, ram, discos) {
        const avisos = [];
        cpuAlta = cpu >= 90 ? cpuAlta + 1 : 0;
        if (cpuAlta >= 3) avisos.push({ estado: 'warning', texto: `CPU EM ${cpu.toFixed(0)}% HÁ ${cpuAlta * 3} S` });
        const checar = (chave, v, nome, extra) => {
            if (v >= 95) {
                avisos.push({ estado: 'critical', texto: `${nome} ${v.toFixed(0)}%` });
                // tela cheia so na primeira vez que passa do limite (volta a avisar se cair abaixo de 92% e subir de novo)
                if (!JA_ALERTOU.has(chave) && !Alerta.tipo) {
                    JA_ALERTOU.add(chave);
                    Alerta.mostrar({ tipo: 'alert', palavra: 'ALERTA', titulo: `${nome} QUASE ${chave === 'ram' ? 'ESGOTADA' : 'CHEIO'}`, linhas: [`${v.toFixed(0)}% EM USO`, extra], duracao: 4200 });
                }
            } else {
                if (v >= 90) avisos.push({ estado: 'warning', texto: `${nome} ${v.toFixed(0)}%` });
                if (v < 92) JA_ALERTOU.delete(chave);
            }
        };
        checar('ram', ram, 'MEMÓRIA', 'Feche apps ou aumente a memória do servidor.');
        discos.forEach(d => checar('disco:' + d.ponto, d.usado / d.total * 100, 'DISCO ' + d.ponto, `${gb(d.total - d.usado)} livres de ${gb(d.total)}`));
        if (Date.now() > demoFaixaAte) TOPO.faixa(avisos);
    }

    // ---- servidor sumiu: duas falhas de rede seguidas viram PERDIDO; volta sozinho quando o servidor responde ----
    let sondando = false;
    async function sondar() {
        if (sondando) return;
        sondando = true;
        let falhas = 0;
        while (true) {
            let ok = false;
            try {
                const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
                const r = await fetch('/api/docker/status', { headers: { Authorization: 'Bearer ' + T }, signal: ctl.signal, cache: 'no-store' });
                clearTimeout(to);
                ok = r.status < 500;
            } catch { ok = false; }
            if (ok) break;
            if (++falhas === 2) {
                if (TELEMETRIA) TELEMETRIA.tri.definir('srv', 'lost', 'SEM RESPOSTA');
                Alerta.mostrar({ tipo: 'lost', palavra: 'PERDIDO', titulo: 'SINAL DO SERVIDOR', linhas: ['O servidor não responde.', 'Tentando de novo a cada 5 segundos.'], persistente: true });
            }
            await new Promise(r => setTimeout(r, falhas < 2 ? 2000 : 5000));
        }
        sondando = false;
        if (Alerta.tipo === 'lost') {
            Alerta.esconder();
            Alerta.mostrar({ tipo: 'captured', palavra: 'RESTABELECIDO', titulo: 'SINAL DO SERVIDOR', linhas: ['O servidor voltou a responder.'], duracao: 1600 });
        }
    }
    CONEXAO.ouvintes.push(ok => { if (!ok) sondar(); });

    // ================= demonstracao dos estados visuais (para testar sem provocar um problema real) =================
    function demo(estado) {
        const D = '(DEMONSTRAÇÃO)';
        switch (estado) {
            case 'alert': case 'critical':
                demoFaixaAte = Date.now() + 8000;
                if (TOPO) TOPO.faixa([{ estado: 'critical', texto: `DISCO C: 97% ${D}` }]);
                return Alerta.mostrar({ tipo: 'alert', palavra: 'ALERTA', titulo: `DISCO QUASE CHEIO ${D}`, linhas: ['97% EM USO', 'Nenhum dado real foi alterado.'], duracao: 5000 });
            case 'error': return Alerta.mostrar({ tipo: 'error', palavra: 'ERRO', titulo: `ACESSO NEGADO ${D}`, linhas: ['Usuário ou senha incorretos'], duracao: 4000 });
            case 'lost': return Alerta.mostrar({ tipo: 'lost', palavra: 'PERDIDO', titulo: `SINAL DO SERVIDOR ${D}`, linhas: ['Clique ou Esc para fechar a demonstração.'], duracao: 0 });
            case 'captured': return Alerta.mostrar({ tipo: 'captured', palavra: 'AUTORIZADO', titulo: `ACESSO DO OPERADOR ${D}`, linhas: ['OPERADOR demonstração'], duracao: 3000 });
            case 'warning': demoFaixaAte = Date.now() + 8000; if (TOPO) TOPO.faixa([{ estado: 'warning', texto: `CPU EM 93% HÁ 9 S ${D}` }]); return;
            case 'offline':
                if (TELEMETRIA && TELEMETRIA.radar) { TELEMETRIA.radar.offline(`DOCKER PARADO ${D}`); TELEMETRIA.pCont.estado('offline'); }
                if (TELEMETRIA) TELEMETRIA.tri.definir('dk', 'offline', 'PARADO ' + D);
                return;
            case 'scanning': {
                const m = $('#m'); if (m) { m.classList.remove('nv-varre'); void m.offsetWidth; m.classList.add('nv-varre'); }
                if (TELEMETRIA) TELEMETRIA.tri.definir('srv', 'scanning').definir('dk', 'scanning').definir('net', 'scanning');
                return;
            }
        }
    }
    function demoPelaUrl() {
        const e = new URLSearchParams(location.search).get('estado');
        if (e) setTimeout(() => demo(e), 1500);
    }
    window.NV = { demo, alerta: Alerta, temas: TEMAS, tema: escolherTema, temaAtual: () => document.documentElement.dataset.tema || 'nerv' };

    // ================= inicio =================
    abertura();
})();
