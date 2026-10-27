// NervOS - Módulo de Gerenciamento do Nginx & Proxy Reverso
(function () {
    let DADOS_PROXY = null;
    let LOGS_TIPO = 'access';

    // Registra a tela no objeto V do painel
    if (!window.V) window.V = {};
    window.V.proxy = async function () {
        $('#m').innerHTML = `
            <div id="proxy-area" style="display:flex;flex-direction:column;gap:18px;">
                <div class="card" style="min-width:0;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px;">
                        <div>
                            <h3 style="margin:0 0 4px;">Proxy Reverso & Nginx</h3>
                            <div class="mu">Gerenciamento de rotas de acesso, subcaminhos e redirecionamento de containers</div>
                            <div id="proxy-status-tags" style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center;">
                                <span class="tag">Carregando status...</span>
                            </div>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                            <button class="btn p" onclick="abrirModalRota()" style="margin:0;">+ Nova Rota de Proxy</button>
                            <button class="btn" onclick="testarSintaxeNginx()" style="margin:0;">Validar Sintaxe</button>
                            <button class="btn" onclick="recarregarNginxBtn(this)" style="margin:0;">Recarregar Nginx</button>
                            <button class="btn" onclick="abrirModalLogsNginx()" style="margin:0;">Logs</button>
                            <button class="btn" onclick="abrirModalEditorConf()" style="margin:0;">Configuração (.conf)</button>
                        </div>
                    </div>
                </div>

                <!-- Lista de Rotas Ativas -->
                <div class="card" style="min-width:0;">
                    <div class="secao-topo" style="margin-bottom:14px;">
                        <h3 style="margin:0;">Rotas & Proxies Ativos</h3>
                        <span class="mu" id="proxy-n-rotas"></span>
                    </div>
                    <div id="proxy-lista-rotas" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(360px, 1fr));gap:14px;">
                        <div class="mu" style="padding:20px;">Carregando rotas...</div>
                    </div>
                </div>

                <!-- Containers Docker Sugeridos -->
                <div class="card" style="min-width:0;">
                    <div class="secao-topo" style="margin-bottom:12px;">
                        <h3 style="margin:0;">Containers Docker Detectados no Servidor</h3>
                        <span class="mu">Clique em um container para criar uma rota reversa automaticamente</span>
                    </div>
                    <div id="proxy-containers-sugeridos" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:10px;">
                        <div class="mu">Carregando containers...</div>
                    </div>
                </div>
            </div>
        `;

        await carregarDadosProxy();
    };

    async function carregarDadosProxy() {
        try {
            DADOS_PROXY = await api('/api/proxy');
            desenharCabecalhoProxy();
            desenharRotasProxy();
            desenharContainersSugeridos();
        } catch (e) {
            const area = $('#proxy-area');
            if (area) area.innerHTML = `<div class="card"><p class="erro-txt">${esc(e.message)}</p></div>`;
        }
    }

    function desenharCabecalhoProxy() {
        const el = $('#proxy-status-tags');
        if (!el || !DADOS_PROXY) return;

        const st = DADOS_PROXY.statusNginx || {};
        const sintaxe = DADOS_PROXY.sintaxe || {};

        el.innerHTML = `
            <span class="status-pill ${st.rodando ? '' : 'offline'}">${st.rodando ? `Nginx Ativo (v${esc(st.versao || '')}${st.pid ? ` · PID ${st.pid}` : ''})` : 'Nginx Parado'}</span>
            <span class="status-pill ${sintaxe.ok ? '' : 'offline'}">${sintaxe.ok ? 'Sintaxe Válida ✓' : 'Sintaxe com Erro ⚠'}</span>
            <span class="tag" style="font-family:var(--mono);">Portas: 80 (HTTP) & 443 (HTTPS)</span>
            <span class="tag" style="font-family:var(--mono);">Host: ${esc(DADOS_PROXY.dominio || location.hostname)}</span>
        `;
    }

    function desenharRotasProxy() {
        const c = $('#proxy-lista-rotas');
        if (!c || !DADOS_PROXY) return;

        const rotas = DADOS_PROXY.rotas || [];
        $('#proxy-n-rotas').textContent = `${rotas.length} ${rotas.length === 1 ? 'rota configurada' : 'rotas configuradas'}`;

        if (!rotas.length) {
            c.innerHTML = '<div class="mu" style="padding:20px;">Nenhuma rota configurada no momento.</div>';
            return;
        }

        const proto = location.protocol;
        const host = location.hostname;

        c.innerHTML = rotas.map(r => {
            const linkUrl = `${proto}//${host}${r.caminho.startsWith('/') ? '' : '/'}${r.caminho}`;
            return `
                <div class="card" style="background:#08090a;border:1px solid ${r.ehRaiz ? 'var(--ac)' : 'var(--bd)'};display:flex;flex-direction:column;justify-content:space-between;padding:16px;gap:12px;">
                    <div>
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                            <div>
                                <b style="font-size:16px;display:block;margin-bottom:2px;">${esc(r.titulo)}</b>
                                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                    <a href="${esc(linkUrl)}" target="_blank" rel="noopener" style="font-family:var(--mono);color:var(--tx);font-weight:700;font-size:14px;text-decoration:underline;">
                                        ${esc(r.caminho)} ↗
                                    </a>
                                    ${r.modificador ? `<span class="tag" style="font-size:11px;">${esc(r.modificador)}</span>` : ''}
                                    ${r.caminho.includes('nervos') ? '<span class="tag" style="color:var(--ok);border-color:var(--ok);font-size:11px;">Painel Local ✓</span>' : (r.ehRaiz ? '<span class="tag" style="color:var(--ac);border-color:var(--ac);font-size:11px;">Raiz</span>' : '')}
                                </div>
                            </div>
                            <div id="ping-${r.id}">
                                <span class="status-pill" style="opacity:0.6;">Testando...</span>
                            </div>
                        </div>

                        <div style="margin-top:10px;padding:8px 10px;background:#050506;border-radius:6px;border:1px solid #1a1b1e;font-family:var(--mono);font-size:13px;word-break:break-all;">
                            <span class="mu">Destino: </span><b style="color:var(--or);">${esc(r.proxyPass || '(nenhum)')}</b>
                        </div>

                        <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;">
                            ${r.websocket ? '<span class="tag" style="font-size:11px;color:var(--ok);">WebSocket / Upgrade</span>' : ''}
                            ${r.proxyRedirect ? `<span class="tag" style="font-size:11px;">Redirect: ${esc(r.proxyRedirect)}</span>` : ''}
                            ${r.maxBody ? `<span class="tag" style="font-size:11px;">Upload: ${esc(r.maxBody)}</span>` : ''}
                        </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #1a1b1e;padding-top:10px;margin-top:4px;">
                        <button class="btn" style="margin:0;font-size:12px;padding:4px 8px;" onclick="testarAlvoProxy(${q(r.id)}, ${q(r.proxyPass)})">Testar Destino</button>
                        <div style="display:flex;gap:6px;">
                            <button class="btn" style="margin:0;font-size:12px;padding:4px 8px;" onclick="abrirModalEditarRota(${q(r)})">Editar</button>
                            ${r.ehRaiz
                    ? '<button class="btn" style="margin:0;font-size:12px;padding:4px 8px;opacity:0.4;cursor:not-allowed;" title="A rota raiz do NervOS é protegida" disabled>Remover</button>'
                    : `<button class="btn d" style="margin:0;font-size:12px;padding:4px 8px;" onclick="confirmarRemoverRota(${q(r.caminho)}, ${q(r.titulo)})">Remover</button>`
                }
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Dispara o ping para cada rota em background
        rotas.forEach(r => {
            if (r.proxyPass) testarAlvoProxy(r.id, r.proxyPass);
        });
    }

    async function testarAlvoProxy(id, url) {
        const el = document.getElementById('ping-' + id);
        if (!el || !url) return;
        try {
            const res = await api(`/api/proxy/ping-alvo?url=${encodeURIComponent(url)}`);
            if (res.online) {
                el.innerHTML = `<span class="status-pill" title="Código HTTP: ${res.statusCode || 200}">Online</span>`;
            } else {
                el.innerHTML = `<span class="status-pill offline" title="${esc(res.erro || 'Inacessível')}">Inacessível</span>`;
            }
        } catch {
            el.innerHTML = `<span class="status-pill offline">Inacessível</span>`;
        }
    }

    function desenharContainersSugeridos() {
        const c = $('#proxy-containers-sugeridos');
        if (!c || !DADOS_PROXY) return;

        const containers = DADOS_PROXY.containers || [];
        const appsLocais = DADOS_PROXY.appsLocais || [];
        const rotasExistentes = (DADOS_PROXY.rotas || []).map(r => r.proxyPass);

        const itens = [];

        containers.forEach(cont => {
            cont.portas.forEach(p => {
                const target = `http://127.0.0.1:${p.publica}`;
                const jaConfigurado = rotasExistentes.some(r => r.includes(`:${p.publica}`));
                itens.push({
                    tipo: 'container',
                    nome: cont.nome,
                    subtitulo: cont.imagem,
                    porta: p.publica,
                    target,
                    jaConfigurado
                });
            });
        });

        appsLocais.forEach(app => {
            const target = `http://127.0.0.1:${app.porta}`;
            const jaConfigurado = rotasExistentes.some(r => r.includes(`:${app.porta}`));
            itens.push({
                tipo: 'local',
                nome: app.nome,
                subtitulo: 'Projeto local NervOS',
                porta: app.porta,
                target,
                jaConfigurado
            });
        });

        if (!itens.length) {
            c.innerHTML = '<div class="mu">Nenhum container com porta pública detectado no momento.</div>';
            return;
        }

        c.innerHTML = itens.map(item => `
            <div style="background:#070809;border:1px solid #1a1b1e;border-radius:8px;padding:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div style="min-width:0;">
                    <b style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.nome)}</b>
                    <span class="mu" style="font-size:11px;font-family:var(--mono);">${esc(item.target)}</span>
                </div>
                <div>
                    ${item.jaConfigurado
                ? '<span class="tag" style="font-size:11px;color:var(--ok);">Em uso ✓</span>'
                : `<button class="btn p" style="margin:0;font-size:11px;padding:4px 8px;" onclick="preencherNovaRotaDoContainer(${q(item.nome)}, ${q(item.target)})">+ Criar Rota</button>`
            }
                </div>
            </div>
        `).join('');
    }

    // Preenche automaticamente o modal a partir do container clicado
    window.preencherNovaRotaDoContainer = function (nome, target) {
        // Gera sugestão de caminho limpo (ex: "cinele-app" -> "/cinele")
        let slug = nome.replace(/-app(-\d+)?$/, '').replace(/_app$/, '').replace(/[_\s]+/g, '-').toLowerCase();
        if (!slug.startsWith('/')) slug = '/' + slug;

        abrirModalRota({
            titulo: nome,
            caminho: slug,
            destino: target,
            modificador: '^~',
            proxyRedirect: `/ ${slug}/`,
            websocket: true
        });
    };

    // Modal de Criar ou Editar Rota
    window.abrirModalRota = function (dados = {}) {
        fecharModalRota();

        const containers = (DADOS_PROXY && DADOS_PROXY.containers) || [];
        const appsLocais = (DADOS_PROXY && DADOS_PROXY.appsLocais) || [];

        let opcoesDestino = '<option value="">-- Ou selecione um serviço detectado --</option>';
        containers.forEach(c => {
            c.portas.forEach(p => {
                const val = `http://127.0.0.1:${p.publica}`;
                opcoesDestino += `<option value="${esc(val)}" data-nome="${esc(c.nome)}">Container: ${esc(c.nome)} (${p.publica})</option>`;
            });
        });
        appsLocais.forEach(a => {
            const val = `http://127.0.0.1:${a.porta}`;
            opcoesDestino += `<option value="${esc(val)}" data-nome="${esc(a.nome)}">Projeto: ${esc(a.nome)} (${a.porta})</option>`;
        });

        const bg = document.createElement('div');
        bg.id = 'proxy-modal-rota';
        bg.className = 'modal-bg';
        bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalRota(); });

        bg.innerHTML = `
            <div class="modal modal-md" role="dialog" aria-modal="true">
                <div class="modal-h">
                    <h3>${dados.caminho ? 'Editar Rota de Proxy' : 'Nova Rota de Proxy Reverso'}</h3>
                </div>
                <div class="modal-b" style="display:flex;flex-direction:column;gap:12px;">
                    <div>
                        <label class="mu" style="display:block;margin-bottom:4px;">Preenchimento Rápido (Opcional):</label>
                        <select id="prx-seletor-rapido" style="width:100%;margin:0;" onchange="aoSelecionarServicoRapido(this)">
                            ${opcoesDestino}
                        </select>
                    </div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div>
                            <label class="mu" style="display:block;margin-bottom:4px;">Nome / Título:</label>
                            <input id="prx-titulo" placeholder="Ex: Meu Jogo" value="${esc(dados.titulo || '')}" style="width:100%;margin:0;">
                        </div>
                        <div>
                            <label class="mu" style="display:block;margin-bottom:4px;">Caminho Público no Nginx:</label>
                            <input id="prx-caminho" placeholder="Ex: /meuapp ou /meuapp/" value="${esc(dados.caminho || '')}" style="width:100%;margin:0;font-family:var(--mono);">
                        </div>
                    </div>

                    <div>
                        <label class="mu" style="display:block;margin-bottom:4px;">Destino Interno (proxy_pass):</label>
                        <input id="prx-destino" placeholder="Ex: http://127.0.0.1:3000" value="${esc(dados.destino || dados.proxyPass || '')}" style="width:100%;margin:0;font-family:var(--mono);">
                    </div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div>
                            <label class="mu" style="display:block;margin-bottom:4px;">Modificador de Correspondência:</label>
                            <select id="prx-modificador" style="width:100%;margin:0;">
                                <option value="^~" ${(dados.modificador === '^~' || !dados.modificador) ? 'selected' : ''}>^~ (Prioridade máxima sobre regex)</option>
                                <option value="" ${dados.modificador === '' ? 'selected' : ''}>Padrão (Prefixo normal)</option>
                                <option value="=" ${dados.modificador === '=' ? 'selected' : ''}>= (Exato)</option>
                                <option value="~" ${dados.modificador === '~' ? 'selected' : ''}>~ (Expressão regular sensível)</option>
                            </select>
                        </div>
                        <div>
                            <label class="mu" style="display:block;margin-bottom:4px;">Limite de Upload (client_max_body_size):</label>
                            <input id="prx-max-body" placeholder="Ex: 500M ou vazio" value="${esc(dados.maxBody || '')}" style="width:100%;margin:0;">
                        </div>
                    </div>

                    <div>
                        <label class="mu" style="display:block;margin-bottom:4px;">Redirecionamento de Proxy (proxy_redirect):</label>
                        <input id="prx-redirect" placeholder="Ex: / /meuapp/ (opcional)" value="${esc(dados.proxyRedirect || '')}" style="width:100%;margin:0;font-family:var(--mono);">
                    </div>

                    <div style="background:#070809;border:1px solid #1a1b1e;padding:10px 12px;border-radius:6px;display:flex;align-items:center;gap:10px;">
                        <input type="checkbox" id="prx-websocket" ${dados.websocket ? 'checked' : ''} style="margin:0;cursor:pointer;">
                        <label for="prx-websocket" style="cursor:pointer;user-select:none;font-size:13px;">
                            <b>Suporte a WebSockets e Upgrade HTTP</b>
                            <div class="mu" style="font-size:11px;">Necessário para aplicações interativas em tempo real (Next.js HMR, chat, sockets)</div>
                        </label>
                    </div>

                    <div id="prx-erro" class="erro-txt" style="min-height:18px;"></div>
                </div>
                <div class="modal-f" style="display:flex;justify-content:flex-end;gap:8px;">
                    <button class="btn" style="margin:0;" onclick="fecharModalRota()">Cancelar</button>
                    <button class="btn p" id="prx-btn-salvar" style="margin:0;" onclick="salvarRotaProxy()">Salvar e Aplicar</button>
                </div>
            </div>
        `;

        document.body.appendChild(bg);
        $('#prx-titulo').focus();
    };

    window.fecharModalRota = function () {
        const m = document.getElementById('proxy-modal-rota');
        if (m) m.remove();
    };

    window.aoSelecionarServicoRapido = function (sel) {
        const val = sel.value;
        if (!val) return;
        const opt = sel.options[sel.selectedIndex];
        const nome = opt.getAttribute('data-nome') || '';

        $('#prx-destino').value = val;
        if (!$('#prx-titulo').value) $('#prx-titulo').value = nome;
        if (!$('#prx-caminho').value) {
            let slug = nome.replace(/-app(-\d+)?$/, '').replace(/_app$/, '').replace(/[_\s]+/g, '-').toLowerCase();
            if (!slug.startsWith('/')) slug = '/' + slug;
            $('#prx-caminho').value = slug;
            $('#prx-redirect').value = `/ ${slug}/`;
        }
        $('#prx-websocket').checked = true;
    };

    window.abrirModalEditarRota = function (rota) {
        abrirModalRota(rota);
    };

    window.salvarRotaProxy = async function () {
        const btn = $('#prx-btn-salvar');
        const errEl = $('#prx-erro');
        if (errEl) errEl.textContent = '';

        const titulo = ($('#prx-titulo') || {}).value;
        const caminho = ($('#prx-caminho') || {}).value;
        const destino = ($('#prx-destino') || {}).value;
        const modificador = ($('#prx-modificador') || {}).value;
        const proxyRedirect = ($('#prx-redirect') || {}).value;
        const maxBody = ($('#prx-max-body') || {}).value;
        const websocket = ($('#prx-websocket') || {}).checked;

        if (!caminho || !destino) {
            if (errEl) errEl.textContent = 'Preencha o Caminho Público e o Destino Interno.';
            return;
        }

        btn.disabled = true;
        btn.textContent = 'Testando e aplicando...';

        try {
            const resp = await api('/api/proxy/salvar-rota', {
                method: 'POST',
                body: JSON.stringify({ titulo, caminho, destino, modificador, proxyRedirect, maxBody, websocket })
            });

            fecharModalRota();
            await carregarDadosProxy();
        } catch (e) {
            if (errEl) errEl.textContent = e.message;
            btn.disabled = false;
            btn.textContent = 'Salvar e Aplicar';
        }
    };

    window.confirmarRemoverRota = function (caminho, titulo) {
        modalConfirmar(
            'Remover Rota de Proxy',
            `<p>Tem certeza que deseja remover a rota <b>${esc(caminho)}</b> (${esc(titulo)}) do Nginx?</p>
             <p class="mu" style="font-size:13px;">Um backup da configuração atual será salvo antes da alteração.</p>`,
            'Remover',
            async () => {
                await api('/api/proxy/remover-rota', {
                    method: 'POST',
                    body: JSON.stringify({ caminho })
                });
                await carregarDadosProxy();
            }
        );
    };

    // Teste de sintaxe manual com exibição clara
    window.testarSintaxeNginx = async function () {
        try {
            const res = await api('/api/proxy/testar', { method: 'POST' });
            modalConfirmar(
                res.ok ? 'Sintaxe do Nginx Válida ✓' : 'Erro de Sintaxe no Nginx ⚠',
                `<div style="font-family:var(--mono);font-size:13px;padding:12px;background:#050506;border:1px solid ${res.ok ? 'var(--ok)' : 'var(--rd)'};border-radius:6px;white-space:pre-wrap;max-height:300px;overflow-y:auto;color:${res.ok ? 'var(--ok)' : 'var(--rd)'};">${esc(res.saida)}</div>`,
                '',
                () => { },
                'modal-md'
            );
        } catch (e) {
            alert('Erro ao testar Nginx: ' + e.message);
        }
    };

    // Recarregar Nginx manualmente
    window.recarregarNginxBtn = async function (btn) {
        btn.disabled = true;
        const textoOriginal = btn.textContent;
        btn.textContent = 'Recarregando...';
        try {
            const res = await api('/api/proxy/recarregar', { method: 'POST' });
            btn.textContent = 'Recarregado ✓';
            setTimeout(() => { btn.disabled = false; btn.textContent = textoOriginal; }, 1800);
            await carregarDadosProxy();
        } catch (e) {
            btn.disabled = false;
            btn.textContent = textoOriginal;
            alert('Falha ao recarregar: ' + e.message);
        }
    };

    // Modal com editor de configuração (.conf)
    window.abrirModalEditorConf = function () {
        fecharModalEditorConf();
        if (!DADOS_PROXY) return;

        const backups = DADOS_PROXY.backups || [];
        let backupsHtml = '';
        if (backups.length) {
            backupsHtml = `
                <div style="margin-top:12px;border-top:1px solid #1a1b1e;padding-top:10px;">
                    <b style="font-size:13px;display:block;margin-bottom:6px;">Backups Automáticos Recentes:</b>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;max-height:100px;overflow-y:auto;">
                        ${backups.slice(0, 8).map(b => `
                            <button class="btn" style="margin:0;font-size:11px;padding:3px 8px;" onclick="restaurarBackupProxy(${q(b.nome)})">
                                ↺ ${esc(b.nome.replace('peuller-ssl.conf.bak-', ''))}
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        const bg = document.createElement('div');
        bg.id = 'proxy-modal-editor';
        bg.className = 'modal-bg';
        bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalEditorConf(); });

        bg.innerHTML = `
            <div class="modal modal-lg" role="dialog" aria-modal="true" style="width:min(900px, 95vw);">
                <div class="modal-h" style="display:flex;justify-content:space-between;align-items:center;">
                    <h3>Configuração Nginx (${esc(DADOS_PROXY.caminhoArquivo || 'peuller-ssl.conf')})</h3>
                    <span class="mu" style="font-size:12px;font-family:var(--mono);">Edição Direta</span>
                </div>
                <div class="modal-b" style="display:flex;flex-direction:column;gap:10px;">
                    <div class="mu" style="font-size:13px;">
                        Ao salvar, a sintaxe do arquivo é validada com <code>nginx -t</code>. Se houver erro, a alteração é rejeitada com segurança para não derrubar o servidor.
                    </div>
                    <textarea id="prx-editor-txt" rows="18" style="width:100%;font-family:var(--mono);font-size:13px;line-height:1.45;background:#050506;border:1px solid var(--bd);color:var(--tx);padding:12px;border-radius:6px;white-space:pre;tab-size:4;" spellcheck="false">${esc(DADOS_PROXY.conteudoArquivo || '')}</textarea>
                    ${backupsHtml}
                    <div id="prx-editor-erro" class="erro-txt" style="min-height:18px;"></div>
                </div>
                <div class="modal-f" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                    <div>
                        <button class="btn" style="margin:0;" onclick="testarEditorSintaxe()">Testar Sintaxe</button>
                    </div>
                    <div style="display:flex;gap:8px;">
                        <button class="btn" style="margin:0;" onclick="fecharModalEditorConf()">Fechar</button>
                        <button class="btn p" id="prx-btn-salvar-bruto" style="margin:0;" onclick="salvarEditorBruto()">Salvar e Recarregar</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(bg);
    };

    window.fecharModalEditorConf = function () {
        const m = document.getElementById('proxy-modal-editor');
        if (m) m.remove();
    };

    window.testarEditorSintaxe = async function () {
        const txt = $('#prx-editor-txt').value;
        const errEl = $('#prx-editor-erro');
        if (errEl) errEl.textContent = 'Validando sintaxe...';

        try {
            // Salva temporariamente num endpoint ou valida diretamente
            const res = await api('/api/proxy/testar', { method: 'POST' });
            if (errEl) {
                errEl.style.color = res.ok ? 'var(--ok)' : 'var(--rd)';
                errEl.textContent = res.ok ? 'Sintaxe atual do servidor está OK ✓' : 'Aviso: ' + res.saida;
            }
        } catch (e) {
            if (errEl) errEl.textContent = e.message;
        }
    };

    window.salvarEditorBruto = async function () {
        const txt = $('#prx-editor-txt').value;
        const errEl = $('#prx-editor-erro');
        const btn = $('#prx-btn-salvar-bruto');

        if (errEl) { errEl.style.color = 'var(--rd)'; errEl.textContent = ''; }
        btn.disabled = true;
        btn.textContent = 'Salvando e testando...';

        try {
            await api('/api/proxy/salvar-bruto', {
                method: 'POST',
                body: JSON.stringify({ conteudo: txt })
            });

            fecharModalEditorConf();
            await carregarDadosProxy();
        } catch (e) {
            if (errEl) errEl.textContent = e.message;
            btn.disabled = false;
            btn.textContent = 'Salvar e Recarregar';
        }
    };

    window.restaurarBackupProxy = function (nomeArquivo) {
        modalConfirmar(
            'Restaurar Backup do Nginx',
            `<p>Deseja restaurar a versão de backup <b>${esc(nomeArquivo)}</b>?</p>`,
            'Restaurar',
            async () => {
                await api('/api/proxy/restaurar-backup', {
                    method: 'POST',
                    body: JSON.stringify({ arquivo: nomeArquivo })
                });
                fecharModalEditorConf();
                await carregarDadosProxy();
            }
        );
    };

    // Modal de Logs do Nginx
    window.abrirModalLogsNginx = async function () {
        fecharModalLogsNginx();

        const bg = document.createElement('div');
        bg.id = 'proxy-modal-logs';
        bg.className = 'modal-bg';
        bg.addEventListener('mousedown', e => { if (e.target === bg) fecharModalLogsNginx(); });

        bg.innerHTML = `
            <div class="modal modal-lg" role="dialog" aria-modal="true" style="width:min(900px, 95vw);">
                <div class="modal-h" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                    <h3>Logs do Nginx</h3>
                    <div style="display:flex;gap:6px;">
                        <button class="btn ${LOGS_TIPO === 'access' ? 'p' : ''}" style="margin:0;font-size:12px;padding:4px 10px;" onclick="alternarTipoLogNginx('access')">access.log</button>
                        <button class="btn ${LOGS_TIPO === 'error' ? 'p' : ''}" style="margin:0;font-size:12px;padding:4px 10px;" onclick="alternarTipoLogNginx('error')">error.log</button>
                        <button class="btn" style="margin:0;font-size:12px;padding:4px 10px;" onclick="carregarLogsNginx()">Atualizar</button>
                    </div>
                </div>
                <div class="modal-b" style="display:flex;flex-direction:column;gap:8px;">
                    <div style="display:flex;gap:8px;align-items:center;">
                        <input id="prx-filtro-log" placeholder="Filtrar linhas do log..." oninput="filtrarLinhasLogsNginx()" style="margin:0;width:100%;font-size:13px;">
                    </div>
                    <pre id="prx-logs-box" style="margin:0;padding:12px;background:#050506;border:1px solid #1a1b1e;border-radius:6px;font-family:var(--mono);font-size:12px;color:#dcd8d0;line-height:1.4;max-height:450px;overflow:auto;white-space:pre-wrap;word-break:break-all;">Carregando logs...</pre>
                </div>
                <div class="modal-f" style="display:flex;justify-content:flex-end;">
                    <button class="btn" style="margin:0;" onclick="fecharModalLogsNginx()">Fechar</button>
                </div>
            </div>
        `;

        document.body.appendChild(bg);
        await carregarLogsNginx();
    };

    window.fecharModalLogsNginx = function () {
        const m = document.getElementById('proxy-modal-logs');
        if (m) m.remove();
    };

    let ULTIMAS_LINHAS_LOG = [];

    window.alternarTipoLogNginx = async function (tipo) {
        LOGS_TIPO = tipo;
        const bAccess = document.querySelector('#proxy-modal-logs button:nth-child(1)');
        const bError = document.querySelector('#proxy-modal-logs button:nth-child(2)');
        if (bAccess && bError) {
            bAccess.className = `btn ${tipo === 'access' ? 'p' : ''}`;
            bError.className = `btn ${tipo === 'error' ? 'p' : ''}`;
        }
        await carregarLogsNginx();
    };

    window.carregarLogsNginx = async function () {
        const box = $('#prx-logs-box');
        if (!box) return;
        try {
            const res = await api(`/api/proxy/logs?tipo=${LOGS_TIPO}`);
            ULTIMAS_LINHAS_LOG = res.linhas || [];
            filtrarLinhasLogsNginx();
        } catch (e) {
            box.textContent = 'Erro ao carregar logs: ' + e.message;
        }
    };

    window.filtrarLinhasLogsNginx = function () {
        const box = $('#prx-logs-box');
        const termo = ($('#prx-filtro-log') || {}).value || '';
        if (!box) return;

        let filtradas = ULTIMAS_LINHAS_LOG;
        if (termo.trim()) {
            const qLower = termo.toLowerCase();
            filtradas = filtradas.filter(l => l.toLowerCase().includes(qLower));
        }

        box.textContent = filtradas.join('\n') || '(Nenhum registro encontrado)';
    };
})();
