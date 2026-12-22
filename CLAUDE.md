# CLAUDE.md

Guia para o Claude Code trabalhar neste repositório.

## O que é

**NervOS** é um painel web para administrar um servidor doméstico **Windows**: login com usuários e perfis de
permissão, containers do Docker Desktop, loja de apps Docker (catálogo próprio + bibliotecas importadas no formato
de templates do Portainer), apps locais (Node/.exe) chamados de "Projetos", processos, arquivos, tarefas agendadas,
gráficos de consumo e registro de atividades. Prioridades: **segurança** e **praticidade** para quem administra.

| Pasta | Plataforma | Situação |
|---|---|---|
| `NervOSWIN/` | Windows | Versão principal: as novidades nascem aqui (é a que roda no servidor) |
| `NervOSNUX/` | Linux | Cópia adaptada da versão Windows; recebe as novidades depois (ver abaixo) |

A documentação de uso para o usuário final está em `NervOSWIN/LEIAME.md`. Ao mudar comportamento visível
(abas, permissões, arquivos de dados, variáveis do `iniciar.bat`), **atualize o LEIAME.md** junto.

### Levar mudanças para o `NervOSNUX/`
A estrutura é a mesma; traga as mudanças com merge de três vias (`git merge-file`), usando como base a versão do
`NervOSWIN/` que foi portada por último, e não copiando arquivos por cima. O que é diferente de propósito no Linux:
- `docker.js`: `dockerPath`/`pastaWindows` devolvem o caminho como está; o NervOS não abre o Docker sozinho.
- `terminal-sistema.js`: Bash/sh, com cada comando no próprio grupo de processos (Ctrl+C encerra os filhos).
- `sistema.js` + `iniciar.sh`: serviço systemd do usuário; códigos 75 (reiniciar) e 76 (parar) como no `iniciar.bat`.
- Caminhos: só `/`, e maiúsculas fazem diferença (`rotas/arquivos.js`, `edicao.js`, `normArq` no `app.js`).
- `rotas/loja.js`: em "Instalados antes", sockets e `/proc`, `/sys`, `/dev`, `/run` são acessos especiais.
- Aqui dá para testar de verdade no PC Linux (Docker, ou Podman com `DOCKER_HOST`).

## Ambiente de desenvolvimento

- O repositório fica no servidor Windows (`D:\Server\NervOS`) e costuma ser editado de um PC Linux por um
  compartilhamento SMB. Comandos de shell rodam no Linux, **não** no servidor: não dá para testar aqui o que
  depende de Windows (taskkill, pasta Inicializar, Docker Desktop via named pipe, discos `C:\`/`D:\`).
- Não há testes automatizados, linter nem build. Para validar sintaxe: `node --check arquivo.js`.
- Para rodar: no servidor, `NervOSWIN\iniciar.bat` (faz `npm install` na 1ª vez e reabre o processo quando ele
  sai com código 75). Painel em http://localhost:8080.
- Arquivos `*.json` de dados na raiz de `NervOSWIN/` (usuários, sessões, projetos...) são do servidor em
  produção e estão no `.gitignore`. **Não leia, edite, apague nem comite** esses arquivos sem pedido explícito:
  contêm hashes de senha e estado real do servidor.

## Stack

- Node.js 20+, CommonJS (`require`), sem TypeScript e sem bundler.
- Dependências: `express`, `dockerode`, `systeminformation`. Evite adicionar dependências novas; o projeto
  prefere módulos nativos do Node (ex.: senhas com `crypto.scrypt`, zip em `src/zip.js` feito à mão).
- Frontend: HTML + CSS + **um único** `public/js/app.js` em JS puro (sem framework), renderizando com template
  strings.

## Arquitetura (`NervOSWIN/`)

- `server.js`: roda `src/primeiro-acesso.js` (pergunta o admin no terminal na 1ª vez) e depois monta o Express.
  Ordem dos middlewares em `/api`: rotas públicas (login) → `auth.autenticar` → `atividades.middleware` → rotas.
  Também registra limpezas de desligamento (`sistema.aoDesligar`) e tenta a porta por até 15 s ao reiniciar.
- `src/config.js`: caminhos dos arquivos de dados e variáveis do `iniciar.bat` (`PORT`, `PASTAS`,
  `SESSAO_HORAS`, `PAINEL_USUARIO`/`PAINEL_SENHA`, `DOCKER_DESKTOP_EXE`). Ajustes da tela Sistema ficam em
  `nervos.json` e têm prioridade.
- `src/store.js`: `criarStore(arquivo, padrao, { compacto })` → `{ ler, gravar, atualizar, existe }`. É o "banco de
  dados": grava em `.tmp` e renomeia (atômico); guarda uma cópia em memória conferida pela data/tamanho do arquivo e
  cada `ler()` devolve uma cópia própria (pode chamar a cada requisição). Todo dado persistente novo deve usar isso e ter seu caminho em `config.js`
  e uma linha no `.gitignore`.
- `src/util.js`: `erro(status, msg)`, `rota(fn)` (envolve handlers async e converte erros em `{ erro }`),
  `seguro(caminho, req.user)` e `dentroDe` (proteção contra path traversal), e `protegido`/`contemProtegida`/
  `semProtegida` (pasta do NervOS, `config.PROTEGIDAS`, só para o perfil admin: `req.user.protegidas` vem vazio).
- `src/auth.js`: lista `PERMISSOES` (fonte única; a tela de perfis é gerada a partir dela), perfis, sessões,
  `exigir(...perms)`, `podeApp(user, tipo, nome)`, bloqueio por tentativas de senha.
- `src/rotas/*.js`: um router Express por aba (`containers`, `recursos` (imagens/volumes/redes do Docker), `loja`,
  `projetos`, `processos`, `arquivos` (inclui a lixeira), `usuarios` (inclui sessões), `monitor`, `sistema`
  (inclui backup/restauração da configuração), `tarefas`, `atalhos` (aba Meus apps)).
- Demais módulos: `apps.js` (inicia/para Projetos, reinício automático, avisa mudanças e logs), `docker.js` (conexão
  e status do Docker Desktop, `traduzirErro`, `dockerPath`), `estados.js` (estado ligado/desligado lembrado dos
  containers), `atualizacoes.js` (atualizar e o `montarConfig`/`trocar` que recriam um container mantendo tudo, com
  `comTrava`), `edicao.js` (editar portas/variáveis/pastas de um container: recria via `atualizacoes`), `loja.js` + `catalogo.js`, `historico.js`, `consumo.js` (CPU/memoria de cada app: graficos e
  `/api/consumo`, a barra dos cards; medicao compartilhada, so com alguem olhando), `icones.js` (nome exibido no card (`titulo`, so visual) e icone dos apps: escolhido em `icones.json` > Loja; so PNG conferido ou link http(s), nunca SVG enviado), `tarefas.js` (inclui tipos backup e
  windows), `backup.js`, `lixeira.js`, `atividades.js`, `discos.js`, `memoria.js` (configuracao de cada container
  em `instalados.json`, a cada 1 min; nunca apaga quem sumiu, so Desinstalar/Remover/Esquecer; a Loja mostra os
  que faltam em "Instalados antes" e recria pela rota `/instalados-antes/:nome/reinstalar`), `sistema.js` (reiniciar/desligar/iniciar com o
  Windows, `aoSalvar`, reiniciar/desligar o Windows).
- Tempo real: `eventos.js` (SSE em `/api/eventos` e logs ao vivo; os avisos não levam dados, o painel busca nas
  rotas normais) e `terminal.js` + `ws.js` (WebSocket feito à mão, ligado no `upgrade` do servidor em
  `server.js`). `terminal-sistema.js`: PowerShell/cmd do Windows, só com a permissão `sistema.terminal` e com a senha pedida de novo
  (não relaxar: ele passa por cima de todas as proteções do painel). Conexões longas usam `auth.usuarioDoToken` e reconferem a sessão/permissão periodicamente.
- `bibliotecas/*.json`: bibliotecas locais da loja (formato Portainer v2/v3 + extensões do NervOS: campo `nome`,
  `"web": "8443:https"`, faixas de porta `"25500-25600:25500-25600/tcp"`).

## Padrão de uma rota

```js
router.post('/coisa/:id/acao', exigir('grupo.permissao'), rota(async (req, res) => {
  if (!valido) throw erro(400, 'Mensagem em português para o usuário');
  if (!podeApp(req.user, 'container', nome)) throw erro(403, 'Seu perfil não tem acesso a este container');
  // ... faz a ação ...
  req.atividade('containers', `parou o container ${nome}`);   // só é gravado se a resposta for < 400
  res.json({ ok: true });
}));
```

## Regras de segurança (não relaxar)

- Toda rota nova sob `/api` precisa de `exigir(...)` com a permissão adequada. Permissão nova → adicionar em
  `PERMISSOES` (`src/auth.js`) com `grupo`, `nome` e `perigosa: true` se der controle amplo do servidor; e,
  se for uma aba nova, em `ABAS` no `public/js/app.js`.
- Todo caminho vindo do cliente passa por `seguro(p, req.user)`; operações destrutivas também por
  `naoRaiz` (veja `src/rotas/arquivos.js`). Apagar/mover/copiar uma pasta inteira ou montá-la num container
  passa por `semProtegida` (não pode conter a pasta do NervOS); listagens escondem itens `protegido` e a pasta
  `.nervos-lixeira` (`naLixeira`; `seguro` recusa caminhos dentro dela).
- Só o perfil admin cria/edita/exclui administradores ou dá o perfil admin (`soAdmin` em `src/rotas/usuarios.js`).
  Permissões `perigosa`: só o admin cria/edita perfis que as têm, dá a alguém uma que ele não tinha ou troca a senha
  de quem tem (`soAdminPerigosas`/`soAdminPerfilPerigoso`). Senha pedida de novo usa `auth.confirmarSenha` (bloqueio por conta).
- Nada de operação de disco longa síncrona em rota (apagar/listar pastas grandes, zip): use `fs.promises`.
- Respeitar o filtro de apps do perfil com `podeApp` em listagens e ações de containers/projetos/tarefas.
- Executar programas sempre com `execFile`/`spawn` e array de argumentos, nunca concatenando strings no shell.
  Usar `windowsHide: true`.
- Ações relevantes chamam `req.atividade(tipo, texto)` (tipos: `login | containers | projetos | loja | arquivos |
  usuarios | sistema | tarefas | processos`).
- No frontend, todo dado interpolado em HTML passa por `esc()`; valores dentro de `onclick="..."` por `q()`.
- Senhas: só hash scrypt; sessões guardam só o sha256 do token (o id mostrado no painel é um pedaço dele).
  Nunca logar senhas ou tokens. Usuário com `trocarSenha` só acessa `/me`, `/me/senha` e `/logout`.
- O perfil `admin` é fixo e o sistema não pode ficar sem administrador ativo.
- Processos críticos do Windows e o próprio PID do NervOS não podem ser encerrados.

## Convenções de código

- Tudo em **português**: nomes de variáveis/funções, mensagens de erro, logs e textos da interface.
  Comentários sem acentos (ex.: `// so grava se der certo`); strings visíveis ao usuário com acentos.
- Estilo compacto: arrow functions, linhas longas, 2 espaços no backend e 4 no `app.js`. Comentários curtos
  explicando o *porquê*.
- Logs no console com prefixo `[NervOS]`.
- O servidor nunca deve cair por erro de uma rota ou do Docker: tratar erros, usar `docker.traduzirErro` para
  mensagens amigáveis quando o Docker Desktop estiver fechado/ausente (o painel funciona sem Docker).
- Gravações frequentes são agrupadas com timer `.unref()` (ver `atividades.js` e `auth.js`), e salvas de vez
  no desligamento via `sistema.aoDesligar`.
- Considerar Windows: caminhos com `path` (não `/` fixo), BOM do Bloco de Notas ao ler JSON, antivírus
  segurando arquivos, `dockerPath()` para montar pastas do Windows em containers.

## Commits

Mensagens em português, curtas, descrevendo a mudança.
