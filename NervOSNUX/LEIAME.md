# NervOS

Painel para gerenciar o servidor, os projetos Node e os apps Docker.

## Como iniciar
1. Instale o Node 20+ e certifique-se de ter o Docker rodando no servidor.
2. Execute o `./iniciar.sh` pelo terminal.
   Na primeira vez ele roda `npm install` sozinho.
   Na **primeira vez** o terminal pergunta o **usuário** e a **senha** do administrador (a senha aparece como `*` ao digitar
   e é pedida duas vezes).
3. Abra http://localhost:8080 (ou a porta escolhida em Sistema) e entre com esse usuário e senha.
   Num servidor com tela, o navegador abre sozinho (para não abrir: `NERVOS_SEM_NAVEGADOR=1 ./iniciar.sh`).

Na aba **Arquivos** dá para arrastar arquivos do seu computador para enviar (com barra de progresso),
baixar uma pasta inteira como `.zip` e pré-visualizar imagens e logs (logs grandes abrem já no final).
A aba **Arquivos** mostra todos os discos do PC (ex: /, /home, /mnt...). Quem vê cada disco é
definido no **perfil** (aba Usuários > Perfis > Editar): cada disco fica liberado ou bloqueado, e dá para
liberar só algumas pastas de um disco bloqueado. O Administrador sempre vê todos os discos.
O `PASTAS` do `iniciar.sh` agora só vale para perfis criados antes dessa opção (até serem editados).

**Gerenciar arquivos**:
- **Clique** num item para abrir (pasta) ou pré-visualizar (arquivo). O caminho no topo é clicável; ← volta uma pasta.
- **⋯** no fim da linha (ou botão direito) mostra as ações do item: Baixar, Editar texto, Renomear, Mover para…,
  Copiar para…, Apagar. O **⋯** da barra do topo tem as ações da pasta (baixar como .zip, lixeira, atualizar...).
- **Vários itens**: marque a caixinha que aparece ao passar o mouse (ou Ctrl/Shift+clique). A barra do topo vira a
  barra de seleção (Baixar, Mover para…, Copiar para…, Renomear, Apagar); enquanto houver itens marcados, clicar
  numa linha marca/desmarca. ✕ ou Esc limpa a seleção.
- **Mover para… / Copiar para…** abrem um navegador de pastas (com **Nova pasta**) para escolher o destino.
  Também dá para **arrastar** itens para uma pasta da lista ou do caminho no topo (segurando Ctrl, copia).
- Atalhos: Ctrl+A, Ctrl+X / Ctrl+C e depois Ctrl+V na pasta de destino, F2 renomeia, Delete apaga,
  Enter abre, Backspace volta.
- Mover entre discos diferentes (ex.: / para /mnt/dados) copia e depois apaga a origem. Se já existir um item com
  o mesmo nome no destino, o painel pergunta: **manter os dois** (o novo vira `nome (2)`) ou **pular**.
  Nada é sobrescrito.

**Lixeira**: apagar pela aba Arquivos move o item para a pasta oculta `.nervos-lixeira` na raiz do mesmo disco
(ex.: `/.nervos-lixeira`), então é instantâneo mesmo para pastas grandes. O botão **🗑 Lixeira** lista o que foi
apagado, com **Restaurar** e **Apagar de vez**; cada um só vê o que conseguiria acessar no lugar original.
Itens com mais de 30 dias são apagados sozinhos (quem tem a permissão de Sistema muda os dias na própria Lixeira;
0 = nunca). Para apagar sem passar pela lixeira, marque **Apagar definitivamente** na confirmação.
A pasta `.nervos-lixeira` não aparece na aba Arquivos nem entra nos `.zip`. O índice fica em `lixeira.json`.

## Reiniciar e estado dos apps (botão **Sistema** no menu)
- **Reiniciar NervOS**: recarrega o código sem precisar fechar a janela e **sem deslogar ninguém**
  (as sessões ficam em `sessoes.json`, que guarda só o hash dos tokens). A página espera e recarrega sozinha.
  Os apps da aba Projetos reiniciam junto; containers Docker não são afetados.
  Funciona com o `iniciar.sh` (ele reabre o NervOS), com pm2, com systemd e com `node server.js` direto (reabre em segundo plano).
- **Parar NervOS** (ao lado de Reiniciar): desliga o NervOS de vez, depois de confirmar. O painel sai do ar para todos, os apps da aba Projetos
  param junto e os containers Docker continuam rodando. Para ligar de novo, execute o `./iniciar.sh` no servidor (ou
  `systemctl --user start nervos`, se ele abre com o sistema). Rodando pelo pm2 o botão fica desativado (use `pm2 stop`).
- **Porta do painel**: digite a nova porta e clique em **Mudar porta**. O NervOS confere se ela está livre
  e não é de nenhum projeto, salva em `nervos.json` e reinicia nela; a página vai junto, já logada.
  Prioridade: porta do painel > `PORT` do `iniciar.sh` > 8080. **Voltar para…** desfaz.
  Se ao abrir a porta escolhida estiver ocupada, o NervOS usa a porta padrão (avisa na janela e na tela Sistema).
  Lembre de atualizar favoritos e de liberar a porta no firewall se acessar de outros PCs.
- **Estado lembrado**: o que você deixou ligado volta ligado quando o servidor religar; o que deixou desligado
  continua desligado. Vale mesmo se o PC desligar de repente (é salvo na hora do clique).
  - Apps do sistema: campo `autostart` no `projetos.json`.
  - Containers: `estado-containers.json` guarda o que você escolheu pelo NervOS (ligar/parar/reiniciar/instalar).
    Ao abrir, o NervOS espera o Docker (até 30 min) e acerta os containers, inclusive os criados
    fora do NervOS com política de reinício "no" (não voltariam) ou "always" (voltariam mesmo desligados).
- **Quando o servidor ligar** precisam abrir sozinhos:
  - o NervOS: **Sistema > Ativar** cria um serviço systemd (`nervos.service`) para o usuário atual, que passa a valer no próximo
    login. Para abrir sem ninguém entrar no servidor, rode uma vez `sudo loginctl enable-linger SEU_USUARIO`. Se ativou numa
    versão anterior, desative e ative de novo (o serviço antigo religava o NervOS mesmo depois de **Parar**);
  - o Docker: Certifique-se de configurar o daemon do docker para inicializar junto com o servidor usando `systemctl enable --now docker`.

## Tarefas agendadas (aba Tarefas)
Ligar, parar ou reiniciar um container, um app do sistema ou o próprio NervOS em dias e horário fixos
(ex.: "reiniciar o crafty todo dia às 05:00"). **Executar agora** testa a tarefa; o interruptor liga/desliga.
Os horários seguem o relógio do servidor; se o NervOS estiver desligado no horário, a tarefa não roda naquele dia.
Permissão: "Criar, editar e executar tarefas agendadas" (reiniciar o NervOS também exige a de Sistema).

- **Backup**: de uma pasta do PC (vira `.zip`), dos dados de um container (todos os volumes e pastas montadas
  dele, vira `.tar.gz`) ou de um volume do Docker (`.tar.gz`). Escolha onde salvar e quantas cópias guardar
  (as mais antigas são apagadas). Os arquivos se chamam `nome-da-tarefa-AAAA-MM-DD_HH-MM`.
  Para container, dá para **parar o container durante o backup** (ex.: mundo do Minecraft sem arquivos pela
  metade); ele volta a ligar no fim. Container e volume usam um container auxiliar `alpine` (baixado na 1ª vez)
  e precisam do Docker rodando. O backup roda com as permissões de hoje de quem criou a tarefa
  (pastas liberadas, pasta do NervOS) e exige também a permissão de editar arquivos.
  "Executar agora" roda em segundo plano; o resultado aparece em "Última execução".
- **Servidor**: reiniciar ou desligar o Linux (ex.: de madrugada, depois das atualizações). A opção "Só reiniciar se o
  servidor estiver pedindo reinício" confere o arquivo `/var/run/reboot-required` (padrão no Debian e no Ubuntu). O aviso
  é de 1 minuto; o botão **Cancelar** da tarefa (ou `shutdown -c` no servidor) desiste. Exige a permissão "Reiniciar e
  desligar o servidor", e a conta que roda o NervOS precisa poder usar o `shutdown` (ex.: `sudo` sem senha só para ele).

## Início: em execução agora
Logo abaixo do status do sistema, a seção **Em execução agora** mostra, com os mesmos cards de "Apps do sistema"
e "Apps do Docker", tudo o que está ligado no momento (apps de docker-compose aparecem num card só), com campo
de busca. Os botões de cada card (Abrir, Logs, Parar...) seguem as permissões do perfil; ao parar, o app sai da lista.

## Início: temperatura e saúde dos discos
O status do sistema mostra as temperaturas que o servidor informa (CPU, placa de vídeo e discos) e a **saúde dos
discos** (estado S.M.A.R.T.: OK, FALHA PREVISTA ou sem dados). Sem temperatura da CPU, instale o `lm-sensors`; com o
[smartmontools](https://www.smartmontools.org/) instalado, os discos mostram também temperatura e horas ligado.
"FALHA PREVISTA" = faça backup e troque o disco.

## Tempo real
O painel recebe as mudanças na hora (Server-Sent Events): container ligou/parou, app do sistema caiu, status da
CPU/memória a cada 3 s e ponto novo nos gráficos. Os **Logs** de containers e apps mostram as linhas novas na hora
(marca "ao vivo"). Se a conexão cair, a tela volta a atualizar sozinha a cada 4 s como antes.

## Meus apps (aba Meus apps)
Atalhos para os apps com página web: containers com porta (a mesma do botão **Abrir**) e apps do sistema, com
**online** (a porta respondeu), **sem resposta** (ligado, mas a porta não respondeu) ou **desligado**.
A estrela ★ fixa um app no topo (os favoritos ficam na conta e valem em qualquer aparelho).
Quem tem "Adicionar e remover links extras" cadastra links para outras coisas (roteador, impressora...);
`{host}` no endereço vira o endereço do servidor (ex.: `http://{host}:9000`).
É a página inicial de quem tem "Ver a página Meus apps" mas não vê status, containers nem projetos
(ex.: um perfil "Família" que só abre o Jellyfin). Respeita os apps escolhidos no perfil.

## Gráficos (aba Gráficos)
CPU, memória e discos das últimas 24 h e 7 dias, e o consumo (CPU e memória) de cada container e app do sistema:
"Quem está pesando" mostra a média e o pico de cada um. Coleta a cada minuto e guarda em `historico.json`
(24 h com detalhe de 1 min, 7 dias em médias de 15 min). Passe o mouse no gráfico para ver os valores.

## Atividades (aba Atividades)
Registro de quem fez o quê e quando: logins (inclusive senha errada), ligar/parar/atualizar apps, instalações,
arquivos enviados/apagados, mudanças de usuários e perfis, tarefas e reinícios. Busca e filtro por usuário e tipo.
Guarda as últimas 5.000 em `atividades.json`. Permissão: "Ver o registro de atividades".

## Editar containers
O botão **Editar** dos containers (Início e Containers) abre as mesmas opções da instalação pela Loja:
**portas** (porta no PC de cada porta do app; vazio = não publica), **variáveis de ambiente** (editar, remover
ou adicionar; as que vêm da imagem não aparecem) e **pastas** de dados (vazio = volume do Docker, ou uma pasta do
PC com **📁 Selecionar**). O Docker não muda isso num container que já existe, então ao salvar o NervOS **recria o
container** com o mesmo nome, mantendo volumes, redes e o resto da configuração (como no Atualizar); se algo der
errado, o container antigo volta como estava. Se estava ligado, fica fora do ar por alguns segundos.
- Trocar a pasta não copia os dados: o app passa a ver o conteúdo da pasta nova (o volume/pasta antigo continua lá).
- O botão **Abrir** acompanha a porta nova. Porta já usada por outro container ligado é recusada antes de recriar.
- Containers de docker-compose podem ser editados, mas rodar o compose de novo pode desfazer a mudança.
- Permissão: "Editar containers" (perigosa). As pastas seguem as liberadas no perfil e a pasta do NervOS não pode ser montada.

## Atualizar containers
Na aba Containers, **Atualizar** baixa a versão nova da imagem e recria o container com as mesmas portas,
variáveis, pastas, volumes e política de reinício. Se algo der errado, o container antigo volta como estava.
O NervOS verifica sozinho a cada 6 h (ou em **Verificar atualizações**) e marca "⬆ atualização disponível".
Permissão: "Atualizar containers".

## Desinstalar apps
Na aba Containers, **Desinstalar** tira o app do Docker por completo: o container (ou todos os containers,
se for um app do docker-compose), a imagem, os volumes (com os dados) e as redes dele. Antes de confirmar, a tela
mostra tudo o que será apagado; se houver volumes, é preciso marcar que entende que os dados serão perdidos.
- Imagem, volume ou rede que **outro** container (mesmo parado) também usa fica, para não estragar o outro app.
- **Pastas do PC** montadas no app não são apagadas (podem ter outras coisas); a tela avisa quais eram.
- Também some do NervOS: o estado lembrado do container, as tarefas agendadas dele (inclusive backups) e, se era
  um projeto em Docker, o projeto da aba Projetos (os arquivos da pasta ficam).
- **Remover** (dentro do card) continua apagando só o container e deixando volumes e imagem.

Permissão **sensível**: "Desinstalar apps".

## Aba Terminal (vários terminais)
A aba **Terminal** abre vários terminais ao mesmo tempo, cada um numa aba: **+ Bash**, **+ sh** e
**+ Container** (escolhe um container ligado). O botão **Terminal** de um container na aba Containers também abre
uma aba aqui. Os terminais continuam abertos ao ir para outra aba do painel (o menu mostra quantos estão abertos)
e só fecham no ✕, ao sair ou ao recarregar a página.
- Enter roda o comando, **Shift+Enter** quebra a linha (vários comandos de uma vez), ↑/↓ = histórico (compartilhado
  entre terminais do mesmo tipo), Tab completa, Ctrl+C interrompe, Ctrl+L limpa, **Alt+1…9** troca de terminal.
- Clique duplo na aba renomeia. **Duplicar** abre outro terminal igual, na mesma pasta. **Lado a lado** mostra todos
  juntos. **A− / A+** muda o tamanho da letra. **Copiar** e **Salvar .txt** pegam todo o texto do terminal.
- Mostra as cores dos programas (ex.: `ls --color` nos containers); erros do servidor aparecem em vermelho.
  Se a conexão cair, o link **Reabrir** conecta de novo no mesmo terminal.
- A aba aparece para quem pode abrir o terminal do servidor ou o dos containers.

## Terminal dos containers
O botão **Terminal** (container ligado) abre um shell dentro do container (`bash`, ou `sh` nas imagens mínimas).
Digite o comando e Enter; ↑/↓ trazem os comandos anteriores, Ctrl+C interrompe e Ctrl+L limpa a tela.
Funciona em modo linha: programas de tela cheia (vim, nano, top) não funcionam aqui.
Permissão **sensível** "Abrir o terminal dos containers": quem tem pode fazer qualquer coisa dentro do container
(e com pastas do PC montadas, nelas também). Abrir o terminal fica no registro de atividades. A conexão fecha
sozinha se a pessoa sair, trocar a senha ou perder a permissão. Até 8 terminais de container abertos por usuário.

## Terminal do servidor (aba **Terminal**)
Abre um **Bash** ou **sh** do servidor no navegador, para resolver algo sem precisar de SSH. Os comandos rodam com a
conta que abriu o NervOS e **não passam pelas proteções do painel** (pastas liberadas, pasta do NervOS, processos
críticos): use só quando precisar.
- Por segurança, só abre quem é **Administrador** ou recebeu a permissão **Abrir o terminal do servidor** (dada só
  por um Administrador), e a sua **senha é pedida de novo** a cada abertura: alguém com a sessão aberta no seu navegador
  ou com o token não consegue usar sem a senha. 3 senhas erradas fecham a conexão. Abrir, fechar, os comandos e as
  senhas erradas ficam no registro de atividades. Até 6 terminais do servidor abertos por usuário; a senha é pedida
  em cada um.
- Funciona em modo linha: digite o comando e Enter (↑/↓ = histórico, Tab completa). Cada comando roda num shell novo:
  o NervOS guarda a pasta atual, mas variáveis (`export`), aliases e o `.bashrc` não passam de um comando para o outro.
  Programas de tela cheia (vim, top, nano) e os que pedem senha no terminal (`sudo`) não funcionam.
- **Tab** completa comandos, programas do PATH e nomes de arquivos. Depois de `cd`, `pushd` e `rmdir` só aparecem pastas;
  os ocultos só aparecem digitando o ponto. Com várias opções, a lista aparece na tela e cada Tab passa para a próxima
  (Shift+Tab volta). Se nenhum nome começar com o texto, procura nomes que tenham o texto em qualquer parte.
- **Ctrl+C** interrompe o comando que está rodando e tudo o que ele abriu; a pasta atual continua a mesma.
- A conexão fecha se você sair, trocar a senha ou perder a permissão; ao fechar o terminal ou o NervOS, o comando que
  estiver rodando é encerrado.

## Imagens, volumes e redes do Docker
Na aba Containers, **Imagens e volumes** mostra o espaço usado pelo Docker (imagens, volumes, containers e cache)
e o que cada imagem, volume e rede tem de container usando. **Limpar** apaga o que nenhum container (nem parado)
usa: imagens, cache de build e redes vêm marcados; **volumes sem container** vêm desmarcados porque apagam os
dados (ex.: o mundo de um servidor cujo container foi removido). Também dá para apagar um item por vez.
Ver: "Ver containers e logs"; apagar e limpar: "Apagar imagens, volumes e redes" (sensível).
Só para perfis com acesso a todos os apps.

## Usuários e perfis
- Na **primeira vez** que o NervOS abre, ele pergunta no terminal o usuário e a senha do administrador
  e cria o `usuarios.json`. Depois disso, troque a senha em **Minha senha**.
  Para instalar sem terminal (ex.: pm2), defina `PAINEL_USUARIO` e `PAINEL_SENHA` só na primeira execução.
- Aba **Usuários** (só para quem tem a permissão "Gerenciar usuários e perfis"):
  - **Perfis**: um perfil é um conjunto de permissões (ver/controlar containers, projetos,
    processos, arquivos...) e os **discos** liberados (marcado = liberado, desmarcado = bloqueado),
    mais pastas específicas opcionais. Perfil novo começa com todos os discos bloqueados.
    Os discos valem para Arquivos, para escolher a pasta de um Projeto e para montar pastas na Loja.
  - **Apps do perfil**: "Todos os apps" ou "Só os escolhidos" (ex.: um amigo que só liga e desliga o servidor
    de Minecraft). Vale para Início, Containers, Projetos, Gráficos e Tarefas.
    Mudar um perfil vale na hora para todos os usuários dele.
  - **Usuários**: cada usuário tem um perfil. Dá para trocar a senha, mudar o perfil ou desativar.
  - **Senha no primeiro acesso**: ao criar um usuário (ou redefinir a senha de alguém) a opção "Pedir para a
    pessoa criar a própria senha" vem marcada: no próximo login ela só consegue criar a senha nova antes de usar
    o painel. A lista mostra "trocar senha" enquanto isso não acontece.
  - **Aparelhos conectados**: a coluna "Aparelhos" mostra quantos navegadores estão com login; clicando, dá para
    ver navegador, IP, último acesso e desconectar um ou todos. Cada um vê os próprios em
    **Sistema > Aparelhos conectados**, com o botão **Sair de todos os outros aparelhos**.
    Só um Administrador desconecta outro administrador.
- O perfil **Administrador** é fixo (sempre tem tudo) e o painel não deixa ficar sem
  nenhum administrador ativo. Só um Administrador pode criar, editar ou excluir outro administrador,
  ou dar o perfil Administrador a alguém.
- **Pasta do NervOS protegida**: a pasta onde o NervOS roda (a do repositório, ex.: `/srv/NervOS`, ou só
  a `NervOSNUX` se ela não estiver num repositório) só é acessível pelo perfil **Administrador**, mesmo que o
  perfil tenha o disco inteiro liberado. Para os outros perfis ela some da aba Arquivos e do seletor de
  pastas dos Projetos, não pode ser aberta, baixada, editada nem enviada, fica fora do `.zip` da pasta-mãe,
  e não dá para apagar, mover ou copiar uma pasta que a contenha (ex.: `/srv`) nem montá-la num
  container (Loja e Projetos em Docker). Atalhos (links simbólicos) também são barrados.
  Isso protege pelo painel; quem tem "gerenciar projetos" ainda roda programas próprios no servidor,
  e compartilhamentos de rede (Samba, NFS) seguem as permissões do próprio sistema.
- Permissões marcadas como **sensível** (gerenciar projetos, encerrar processos, gerenciar usuários, terminal dos
  containers, limpar o Docker, reiniciar o servidor...) dão controle praticamente total do servidor: libere só para quem confia.
- 5 senhas erradas seguidas bloqueiam o IP por 1 minuto (o tempo dobra a cada nova tentativa, até 15 min).
- Sessões duram 12 horas sem uso (`SESSAO_HORAS` no `iniciar.sh` muda isso). Reiniciar o NervOS não desloga ninguém.

**Esqueci a senha do administrador:** feche o NervOS, renomeie o `usuarios.json`
(ex.: `usuarios.json.old`) e abra de novo pelo `iniciar.sh`. Ele pergunta um novo administrador no terminal
(os outros usuários e perfis ficam no arquivo antigo).

## Estrutura
- `server.js`: liga as peças e inicia o servidor
- `src/config.js`: configurações vindas do `iniciar.sh`
- `src/primeiro-acesso.js`: pergunta o administrador no terminal na primeira execução
- `src/auth.js`: usuários, perfis, sessões e a **lista de permissões**
- `src/apps.js`: inicia/para os apps locais (Node), reinício automático
- `src/sistema.js`: reiniciar, desligar com limpeza, iniciar com o sistema
- `src/estados.js`: estado ligado/desligado lembrado dos containers
- `src/discos.js`: discos do sistema, uso e rótulo de cada um
- `src/tarefas.js`, `src/historico.js`, `src/atividades.js`: tarefas agendadas, gráficos e registro de atividades
- `src/backup.js`: backups das tarefas (.zip de pastas, .tar.gz de containers e volumes)
- `src/lixeira.js`: lixeira dos arquivos apagados pelo painel
- `src/eventos.js`: tempo real (Server-Sent Events); `src/terminal.js` + `src/ws.js`: terminal dos containers (WebSocket);
  `src/terminal-sistema.js`: terminal do servidor (Bash/sh)
- `src/edicao.js`: editar containers; `src/memoria.js`: containers lembrados (Instalados antes)
- `src/atualizacoes.js`: atualizar containers; `src/zip.js`: baixar pastas como .zip
- `src/docker.js`: conexão com o Docker
- `src/loja.js`, `src/catalogo.js`: bibliotecas da loja e catálogo próprio
- `src/store.js`: leitura/gravação segura dos arquivos `.json`
- `src/rotas/`: a API, um arquivo por aba (`containers`, `recursos` (imagens/volumes), `loja`, `projetos`, `processos`, `arquivos`, `usuarios`, `monitor`, `sistema`, `tarefas`, `atalhos` (Meus apps))
- `projetos.json`, `usuarios.json`, `lojas.json`, `estado-containers.json`, `sessoes.json`: dados (criados/atualizados pelo painel)
- `nervos.json`: ajustes feitos pela tela Sistema (ex.: porta)
- `tarefas.json`, `historico.json`, `atividades.json`: tarefas, dados dos gráficos e registro de atividades
- `lixeira.json`: índice da lixeira; `atalhos.json`: links extras de Meus apps
- `instalados.json`: configuração lembrada dos containers (Loja > Instalados antes); `src/memoria.js` cuida dele
- `cache/`: cópia das bibliotecas baixadas (pode apagar; é baixada de novo)
- `public/`: telas (`login.html`, `painel.html`), `css/`, `js/`, `img/`

## Projetos (aba Projetos)
Clique em **Adicionar**, escolha o `server.js` e a porta. O projeto roda onde está.
O app precisa ler `process.env.PORT` para usar a porta escolhida.

Se um app cair (sair com erro), o NervOS o reinicia sozinho após 5 s, até 3 vezes em 5 minutos.
Depois disso ele desiste e registra nos **Logs**; use **Iniciar** depois de corrigir.
Ao fechar o NervOS, os apps locais são encerrados e voltam a ligar quando ele abrir de novo.

## Sem Docker
O NervOS funciona sem o Docker: apps do sistema (Projetos), arquivos, processos e usuários seguem normais.
- **Não instalado**: Início, Containers e Loja mostram um aviso com o link para instalar o Docker.
- **Instalado mas parado**: o aviso mostra o comando para iniciar (`sudo systemctl start docker`); o NervOS não inicia o
  Docker sozinho. Depois, use **Verificar de novo**.
- **Sem permissão**: a conta que roda o NervOS precisa estar no grupo docker (`sudo usermod -aG docker SEU_USUARIO`). Depois,
  feche e abra o `./iniciar.sh`: ele já entra no grupo novo, sem precisar sair da sessão.
  Para usar outro socket (ex.: Podman), defina `DOCKER_HOST=unix:///caminho/do/socket`.

## Loja de apps Docker
A loja junta o catálogo próprio do NervOS com **bibliotecas importadas**: listas de templates no
formato do Portainer (v2 ou v3), o padrão usado pela comunidade.

- Já vêm duas bibliotecas: **Portainer (oficial)** e **LinuxServer.io**. Elas são baixadas sozinhas,
  atualizadas a cada 24 h e guardadas em `cache/`, então a loja funciona mesmo sem internet.
- Botão **Bibliotecas** (permissão "Importar e remover bibliotecas"): cole a URL de qualquer
  `templates.json`, atualize ou remova. Tem uma sugestão extra com ~430 apps da comunidade (Lissy93).
- **Clique num app** para ver os detalhes: descrição completa, notas do autor, imagem (com link para o
  Docker Hub), portas, onde ficam os dados e o que é pedido na instalação. No catálogo próprio, a descrição
  longa vem do campo opcional `sobre` em `src/catalogo.js`. Descrições de bibliotecas importadas aparecem
  completas depois da próxima atualização da biblioteca (sozinha em 24 h, ou **Bibliotecas > Atualizar**).
- Busque por nome, filtre por biblioteca e categoria. Ao clicar em **Instalar**, dá para ajustar
  o nome do container, a porta no PC de cada porta, as variáveis de ambiente e onde ficam os dados
  (volume do Docker ou uma pasta do PC, ex.: `/mnt/midia`). O botão **📁 Selecionar** ao lado de cada volume abre
  um navegador para escolher a pasta (só as pastas liberadas no perfil; quem pode editar arquivos também cria
  pastas novas ali). Pastas que contêm a do NervOS não podem ser usadas.
- A instalação roda em segundo plano, com o progresso do download no topo da loja.
- **Bibliotecas locais**: os apps de cada arquivo `.json` na pasta `bibliotecas/` (mesmo formato) entram na
  biblioteca **NervOS**, junto com o catálogo próprio. As importadas por URL continuam separadas.
  O NervOS relê o arquivo sozinho quando ele muda.
  Extensão do NervOS ao formato: `"web": "8443:https"` define o botão **Abrir** do container, e
  portas aceitam faixas, ex.: `"25500-25600:25500-25600/tcp"`.
- Só containers simples são importados. Stacks (docker-compose) aparecem como "ignorados".
- Apps marcados como **privilegiados** pedem confirmação extra antes de instalar.

### Minecraft (`bibliotecas/minecraft.json`)
- **Crafty Controller**: painel para criar vários servidores Java e Bedrock. Abra em `https://IP:8443`
  (aceite o aviso de certificado). Usuário `admin`; a senha inicial fica em `default-creds.txt`
  no volume `/crafty/app/config`. Aponte esse volume para uma pasta do PC na instalação para ler o arquivo
  pela aba **Arquivos**. Servidores criados no Crafty devem usar portas 25500–25600 (Java) ou 19132 (Bedrock).
- **Minecraft Java**: servidor pronto (Vanilla, Paper, Purpur, Spigot, Fabric, Forge, NeoForge ou Quilt), porta 25565.
- **Minecraft Bedrock**: para celular, consoles e Windows, porta 19132/udp.
- Crafty e Bedrock usam a 19132/udp: para ter os dois, troque a porta de um deles na instalação.
- Libere no firewall do servidor as portas que os jogadores vão usar (ex.: 25565 TCP, 19132 UDP).

### Mídia e conversores (`bibliotecas/midia.json`)
- **MeTube** (porta 8081): baixa vídeos do YouTube e de outros sites; para só o áudio, escolha o formato MP3.
  Aponte o volume `/downloads` para uma pasta do PC (ex.: `/mnt/downloads/youtube`) para ver os arquivos na aba **Arquivos**.
- **yt-dlp Web UI** (porta 3033): alternativa ao MeTube, com mais opções do yt-dlp.
- **ConvertX** (porta 3000): converte arquivos enviados pelo navegador: vídeo → MP3 e imagens (PNG, JPG, WEBP,
  HEIC, AVIF...), entre outros. A primeira conta criada vira a conta do painel. Preencha a **chave secreta das
  sessões** na instalação para o login não cair a cada reinício. Os arquivos são apagados sozinhos (padrão: 24 h).
- **qBittorrent** (porta 8090): cliente de torrent pela web. Aponte `/downloads` para a pasta de filmes que o
  Jellyfin lê (ex.: `/mnt/media/filmes`) e `/incompletos` para uma pasta fora dela (ex.: `/mnt/downloads/incompletos`);
  depois, em **Opções > Downloads**, marque "Manter torrents incompletos em" `/incompletos`. Entre com `admin` e a
  senha temporária que aparece nos **Logs** do container, e troque-a em **Opções > Interface Web**. Para receber
  conexões, encaminhe no roteador só a porta 49160 TCP e UDP (nunca a 8090). O Jellyfin em Docker não percebe
  arquivos novos sozinho: agende "Escanear biblioteca de mídia" nas tarefas agendadas dele.
- MeTube e yt-dlp Web UI não têm login: qualquer pessoa da rede consegue usar. Não exponha essas portas na internet.

### Comunicação (`bibliotecas/comunicacao.json`)
- **TeamSpeak 6**: servidor de voz com canais, chat, câmera e compartilhamento de tela (grátis até 32 pessoas).
  Todos usam o cliente TeamSpeak 6 e conectam em `IP-DO-SERVIDOR` (porta 9987/udp; 30033/tcp para arquivos).
  Na primeira execução, a chave de administrador (linha com `token`) aparece nos **Logs** do container: no
  cliente, use **Usar chave de privilégio**. Aponte o volume `/var/tsserver` para uma pasta do PC (ex.: `/srv/teamspeak`).
- Para amigos de fora da rede, libere 9987 UDP e 30033 TCP no firewall do servidor e no roteador.

### Rede e acesso externo (`bibliotecas/rede.json`)
- **Nginx Proxy Manager** (painel na porta 81): publica um app do servidor (ex.: Jellyfin) num endereço
  `https://` com certificado Let's Encrypt automático, usando um domínio ou DDNS (ex.: No-IP).
  1. No roteador, reserve o IP do servidor e encaminhe só **80 e 443 TCP** para ele (nunca a 81, nem a porta
     do app). O IP público dinâmico é resolvido pelo DDNS (cliente DUC da No-IP ou opção DDNS do roteador).
  2. Abra `http://IP-DO-SERVIDOR:81`, crie/troque o usuário e a senha (padrão antigo: `admin@example.com` /
     `changeme`).
  3. **Hosts > Proxy Hosts > Add**: o domínio, scheme `http`, host `host.docker.internal` e a porta do app
     (Jellyfin: 8096); marque **Block Common Exploits** e **Websockets Support**; na aba **SSL**, peça um
     certificado novo e marque **Force SSL**, **HTTP/2** e **HSTS**.
  4. No Jellyfin (**Painel > Rede**), coloque o IP do proxy em **Known proxies**, para ele ver o IP real
     de quem acessa e o bloqueio por tentativas de senha funcionar.
- As portas 80 e 443 precisam estar livres no servidor (Apache e nginx usam a 80).
- Não publique o NervOS pelo proxy (ele tem terminal e arquivos do servidor): para o painel, use uma VPN como o Tailscale.
- **DuckDNS** (sem porta nem página web): mantém `meunome.duckdns.org` apontando para o IP da casa. Use quando a
  operadora bloqueia as portas 80/443 (sem elas o Let's Encrypt não valida pela porta 80, e a No-IP grátis não
  permite validar pelo DNS). Preencha o subdomínio (só o nome) e o token do duckdns.org; nos **Logs** deve aparecer
  "Your IP was updated". No NPM, crie o certificado em **SSL Certificates > Add > Let's Encrypt** com
  **Use a DNS Challenge** (DuckDNS, `dns_duckdns_token=SEU_TOKEN`), encaminhe no roteador uma porta alta
  (ex.: 8920) para a 443 do NPM e acesse `https://meunome.duckdns.org:8920`.

### Instalados antes (reinstalar depois de formatar)
O NervOS guarda a configuração de cada container (imagem, portas, variáveis, pastas do PC, volumes, redes e se
estava ligado) em `instalados.json`, na pasta dele, atualizada a cada minuto e logo depois de instalar, editar ou
atualizar. Se os containers sumirem sem ser pelo NervOS (servidor formatado, Docker reinstalado,
apagado com `docker rm`), eles aparecem no topo da **Loja** em **Instalados antes**:
- **Reinstalar** recria o container igual (baixa a imagem de novo) e liga se estava ligado; **Reinstalar todos** faz
  isso com todos de uma vez. Pastas do PC (ex.: `/mnt/media`) mantêm os dados; **volumes do Docker apagados voltam
  vazios** (por isso, para dados importantes, use pastas do PC ou tarefas de **Backup**).
- Se uma pasta do PC usada não existir mais, a reinstalação avisa e não cria o container.
- Containers com acessos especiais (ex.: `/var/run/docker.sock`, dispositivos, permissões extras) só o
  Administrador reinstala; modo privilegiado pede confirmação, como na instalação.
- Apps instalados pela Loja antes dessa memória existir também aparecem (achados no registro de atividades), mas só
  com o nome: o botão **Instalar** abre a instalação normal com o nome antigo preenchido.
- **Esquecer** tira o item da lista. Desinstalar ou Remover um container pelo NervOS também o tira da memória.
- Projetos Node em Docker (aba Projetos) e containers auxiliares do backup não entram: a aba Projetos já recria os seus.
- O `instalados.json` vai junto no **backup da configuração**. Ele guarda as variáveis de ambiente dos containers
  (podem ter senhas de apps), por isso fica na pasta protegida do NervOS.

Para incluir um app no catálogo próprio, adicione um item em `src/catalogo.js`:
`{ id, nome, desc, imagem, portas: { portaContainer: portaPC }, vol: ["/pasta/dados"] }`
Campos opcionais: `env`, `udp`, `faixas`, `web` (ex.: `"8443:https"`), `logo`, `categorias`.

## Rodar sempre
`npm i -g pm2` e `pm2 start server.js --name nervos`.
O serviço deve rodar com a sua conta de usuário (não como administrador/SYSTEM).

## Backup da configuração (botão **Sistema**, só o perfil Administrador)
**Baixar backup da configuração** gera um arquivo `.json` só com usuários (com os hashes das senhas), perfis,
projetos, bibliotecas importadas e locais (`bibliotecas/`), tarefas, links de Meus apps, ajustes (`nervos.json`)
e o estado lembrado dos containers. Não leva sessões, gráficos nem o registro de atividades.
Guarde em lugar seguro: quem tem o arquivo pode tentar descobrir as senhas.

**Restaurar de um arquivo…** (para migrar de máquina ou depois de formatar) confere o arquivo, copia o que existe
hoje para a pasta `backup-AAAA-MM-DD_HH-MM-SS` do NervOS e reinicia já com a configuração do backup (se ela tiver
outra porta, a página vai para a porta nova). Os caminhos de projetos e pastas precisam existir na máquina nova.
Os dados dos containers não entram aqui: use uma tarefa de **Backup** para eles.
