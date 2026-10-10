# NervOS

Painel para gerenciar o servidor, os projetos Node e os apps Docker.

## Como iniciar
1. Instale o Node 20+ e deixe o Docker Desktop aberto.
2. Dê **duplo clique** em `iniciar.bat`.
   Na primeira vez ele roda `npm install` sozinho.
   Na **primeira vez** o terminal pergunta o **usuário** e a **senha** do administrador (a senha aparece como `*` ao digitar
   e é pedida duas vezes).
3. Abra http://localhost:8080 (ou a porta escolhida em Sistema) e entre com esse usuário e senha.

Na aba **Arquivos** dá para arrastar arquivos do seu computador para enviar (com barra de progresso),
baixar uma pasta inteira como `.zip` e pré-visualizar imagens e logs (logs grandes abrem já no final).
A aba **Arquivos** mostra todos os discos do PC (C:\, D:\, pendrives...). Quem vê cada disco é
definido no **perfil** (aba Usuários > Perfis > Editar): cada disco fica liberado ou bloqueado, e dá para
liberar só algumas pastas de um disco bloqueado. O Administrador sempre vê todos os discos.
O `PASTAS` do `iniciar.bat` agora só vale para perfis criados antes dessa opção (até serem editados).

**Lixeira**: apagar pela aba Arquivos move o item para a pasta oculta `.nervos-lixeira` na raiz do mesmo disco
(ex.: `D:\.nervos-lixeira`), então é instantâneo mesmo para pastas grandes. O botão **🗑 Lixeira** lista o que foi
apagado, com **Restaurar** e **Apagar de vez**; cada um só vê o que conseguiria acessar no lugar original.
Itens com mais de 30 dias são apagados sozinhos (quem tem a permissão de Sistema muda os dias na própria Lixeira;
0 = nunca). Para apagar sem passar pela lixeira, marque **Apagar definitivamente** na confirmação.
A pasta `.nervos-lixeira` não aparece na aba Arquivos nem entra nos `.zip`. O índice fica em `lixeira.json`.

## Reiniciar e estado dos apps (botão **Sistema** no menu)
- **Reiniciar NervOS**: recarrega o código sem precisar fechar a janela e **sem deslogar ninguém**
  (as sessões ficam em `sessoes.json`, que guarda só o hash dos tokens). A página espera e recarrega sozinha.
  Os apps da aba Projetos reiniciam junto; containers Docker não são afetados.
  Funciona com o `iniciar.bat` (ele reabre o NervOS), com pm2 e com `node server.js` direto (abre uma janela nova).
- **Parar NervOS** (ao lado de Reiniciar): desliga o NervOS de vez, depois de confirmar. O painel sai do ar para todos, os apps da aba Projetos
  param junto e os containers Docker continuam rodando. A janela do `iniciar.bat` fecha sozinha; para ligar de novo,
  abra o `iniciar.bat` no servidor. Rodando pelo pm2 o botão fica desativado (use `pm2 stop`).
- **Porta do painel**: digite a nova porta e clique em **Mudar porta**. O NervOS confere se ela está livre
  e não é de nenhum projeto, salva em `nervos.json` e reinicia nela; a página vai junto, já logada.
  Prioridade: porta do painel > `PORT` do `iniciar.bat` > 8080. **Voltar para…** desfaz.
  Se ao abrir a porta escolhida estiver ocupada, o NervOS usa a porta padrão (avisa na janela e na tela Sistema).
  Lembre de atualizar favoritos e de liberar a porta no firewall se acessar de outros PCs.
- **Estado lembrado**: o que você deixou ligado volta ligado quando o servidor religar; o que deixou desligado
  continua desligado. Vale mesmo se o PC desligar de repente (é salvo na hora do clique).
  - Apps do sistema: campo `autostart` no `projetos.json`.
  - Containers: `estado-containers.json` guarda o que você escolheu pelo NervOS (ligar/parar/reiniciar/instalar).
    Ao abrir, o NervOS espera o Docker Desktop (até 30 min) e acerta os containers, inclusive os criados
    fora do NervOS com política de reinício "no" (não voltariam) ou "always" (voltariam mesmo desligados).
- **Quando o servidor ligar** precisam abrir sozinhos:
  - o NervOS: **Sistema > Ativar** cria um atalho na pasta Inicializar do Windows (não precisa de administrador);
  - o Docker Desktop: Settings > General > "Start Docker Desktop when you sign in" (a tela Sistema avisa se estiver desligado).
  - Os dois abrem quando o usuário **entra no Windows**. Num servidor sem ninguém para logar, ative o
    logon automático do Windows.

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
  e precisam do Docker Desktop aberto. O backup roda com as permissões de hoje de quem criou a tarefa
  (pastas liberadas, pasta do NervOS) e exige também a permissão de editar arquivos.
  "Executar agora" roda em segundo plano; o resultado aparece em "Última execução".
- **Windows**: reiniciar ou desligar o PC (ex.: de madrugada, depois do Windows Update). A opção "Só reiniciar
  se o Windows Update estiver pedindo" confere o aviso de reinício pendente do Windows. O Windows avisa e espera
  60 s; o botão **Cancelar** da tarefa (ou `shutdown /a` no servidor) desiste. Exige a permissão
  "Reiniciar e desligar o Windows". Para tudo voltar sozinho, ative **Sistema > NervOS abre com o Windows**,
  o Docker Desktop abrindo com o Windows e o logon automático do Windows.

## Início: temperatura e saúde dos discos
O status do sistema mostra as temperaturas que o Windows informa (CPU, placa de vídeo e discos) e a **saúde dos
discos** (estado S.M.A.R.T.: OK, FALHA PREVISTA ou sem dados). No Windows a temperatura da CPU muitas vezes só
aparece com o NervOS aberto como administrador; com o [smartmontools](https://www.smartmontools.org/) instalado,
os discos mostram também temperatura e horas ligado. "FALHA PREVISTA" = faça backup e troque o disco.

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

## Atualizar containers
Na aba Containers, **Atualizar** baixa a versão nova da imagem e recria o container com as mesmas portas,
variáveis, pastas, volumes e política de reinício. Se algo der errado, o container antigo volta como estava.
O NervOS verifica sozinho a cada 6 h (ou em **Verificar atualizações**) e marca "⬆ atualização disponível".
Permissão: "Atualizar containers".

## Aba Terminal (vários terminais)
A aba **Terminal** abre vários terminais ao mesmo tempo, cada um numa aba: **+ PowerShell**, **+ CMD** e
**+ Container** (escolhe um container ligado). O botão **Terminal** de um container na aba Containers também abre
uma aba aqui. Os terminais continuam abertos ao ir para outra aba do painel (o menu mostra quantos estão abertos)
e só fecham no ✕, ao sair ou ao recarregar a página.
- Enter roda o comando, **Shift+Enter** quebra a linha (vários comandos de uma vez), ↑/↓ = histórico (compartilhado
  entre terminais do mesmo tipo), Tab completa, Ctrl+C interrompe, Ctrl+L limpa, **Alt+1…9** troca de terminal.
- Clique duplo na aba renomeia. **Duplicar** abre outro terminal igual, na mesma pasta. **Lado a lado** mostra todos
  juntos. **A− / A+** muda o tamanho da letra. **Copiar** e **Salvar .txt** pegam todo o texto do terminal.
- Mostra as cores dos programas (ex.: `ls --color` nos containers); erros do Windows aparecem em vermelho.
  Se a conexão cair, o link **Reabrir** conecta de novo no mesmo terminal.
- A aba aparece para quem pode abrir o terminal do Windows ou o dos containers.

## Terminal dos containers
O botão **Terminal** (container ligado) abre um shell dentro do container (`bash`, ou `sh` nas imagens mínimas).
Digite o comando e Enter; ↑/↓ trazem os comandos anteriores, Ctrl+C interrompe e Ctrl+L limpa a tela.
Funciona em modo linha: programas de tela cheia (vim, nano, top) não funcionam aqui.
Permissão **sensível** "Abrir o terminal dos containers": quem tem pode fazer qualquer coisa dentro do container
(e com pastas do PC montadas, nelas também). Abrir o terminal fica no registro de atividades. A conexão fecha
sozinha se a pessoa sair, trocar a senha ou perder a permissão. Até 8 terminais de container abertos por usuário.

## Terminal do Windows (aba **Terminal**, só o perfil Administrador)
Abre um **PowerShell** ou **Prompt de Comando** do servidor no navegador, para resolver algo no Windows sem precisar
de acesso remoto. Os comandos rodam com a conta que abriu o NervOS e **não passam pelas proteções do painel**
(pastas liberadas, pasta do NervOS, processos críticos): use só quando precisar.
- Por segurança, só abre quem é **Administrador** ou recebeu a permissão **Abrir o terminal do Windows** (dada só
  por um Administrador), e a sua **senha é pedida de novo** a cada abertura: alguém com a sessão aberta no seu navegador
  ou com o token não consegue usar sem a senha. 3 senhas erradas fecham a conexão. Abrir, fechar, os comandos e as
  senhas erradas ficam no registro de atividades. Até 6 terminais do Windows abertos por usuário; a senha é pedida
  em cada um.
- Funciona em modo linha: digite o comando e Enter (↑/↓ = histórico, Tab completa pastas, arquivos, comandos e
  programas do PATH). Programas que pedem confirmação interativa (S/N)
  ou abrem janela não funcionam (use `-Force`/`/Y`, ex.: `Remove-Item x -Force`).
- **Tab** completa comandos e nomes da pasta atual (sem diferenciar maiúsculas): `cd S` + Tab vira `cd Server\`. Depois de
  `cd`, `pushd` e `rd` só aparecem pastas. Com várias opções, a lista aparece na tela e cada Tab passa para a próxima
  (Shift+Tab volta). Se nenhum nome começar com o texto, procura nomes que tenham o texto em qualquer parte.
- **Ctrl+C** interrompe o comando que está rodando; a pasta atual continua a mesma.
- A conexão fecha se você sair, trocar a senha ou deixar de ser Administrador; ao fechar a janela ou o NervOS,
  o shell e os programas abertos por ele são encerrados. Até 2 terminais do Windows por usuário.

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
- **Pasta do NervOS protegida**: a pasta onde o NervOS roda (a do repositório, ex.: `D:\Server\NervOS`, ou só
  a `NervOSWIN` se ela não estiver num repositório) só é acessível pelo perfil **Administrador**, mesmo que o
  perfil tenha o disco inteiro liberado. Para os outros perfis ela some da aba Arquivos e do seletor de
  pastas dos Projetos, não pode ser aberta, baixada, editada nem enviada, fica fora do `.zip` da pasta-mãe,
  e não dá para apagar, mover ou copiar uma pasta que a contenha (ex.: `D:\Server`) nem montá-la num
  container (Loja e Projetos em Docker). Atalhos/junctions e nomes curtos do Windows também são barrados.
  Isso protege pelo painel; quem tem "gerenciar projetos" ainda roda programas próprios no servidor,
  e compartilhamentos de rede do Windows seguem as permissões do próprio Windows.
- Permissões marcadas como **sensível** (gerenciar projetos, encerrar processos, gerenciar usuários, terminal dos
  containers, limpar o Docker, reiniciar o Windows...) dão controle praticamente total do servidor: libere só para quem confia.
- 5 senhas erradas seguidas bloqueiam o IP por 1 minuto (o tempo dobra a cada nova tentativa, até 15 min).
- Sessões duram 12 horas sem uso (`SESSAO_HORAS` no `iniciar.bat` muda isso). Reiniciar o NervOS desloga todos.

**Esqueci a senha do administrador:** feche o NervOS, renomeie o `usuarios.json`
(ex.: `usuarios.json.old`) e abra de novo pelo `iniciar.bat`. Ele pergunta um novo administrador no terminal
(os outros usuários e perfis ficam no arquivo antigo).

## Estrutura
- `server.js`: liga as peças e inicia o servidor
- `src/config.js`: configurações vindas do `iniciar.bat`
- `src/primeiro-acesso.js`: pergunta o administrador no terminal na primeira execução
- `src/auth.js`: usuários, perfis, sessões e a **lista de permissões**
- `src/apps.js`: inicia/para os apps locais (Node e .exe), reinício automático
- `src/sistema.js`: reiniciar, desligar com limpeza, iniciar com o Windows
- `src/estados.js`: estado ligado/desligado lembrado dos containers
- `src/discos.js`: discos do sistema, uso e rótulo de cada um
- `src/tarefas.js`, `src/historico.js`, `src/atividades.js`: tarefas agendadas, gráficos e registro de atividades
- `src/backup.js`: backups das tarefas (.zip de pastas, .tar.gz de containers e volumes)
- `src/lixeira.js`: lixeira dos arquivos apagados pelo painel
- `src/eventos.js`: tempo real (Server-Sent Events); `src/terminal.js` + `src/ws.js`: terminal dos containers (WebSocket);
  `src/terminal-sistema.js`: terminal do Windows (PowerShell/cmd)
- `src/atualizacoes.js`: atualizar containers; `src/zip.js`: baixar pastas como .zip
- `src/docker.js`: conexão com o Docker Desktop
- `src/loja.js`, `src/catalogo.js`: bibliotecas da loja e catálogo próprio
- `src/store.js`: leitura/gravação segura dos arquivos `.json`
- `src/rotas/`: a API, um arquivo por aba (`containers`, `recursos` (imagens/volumes), `loja`, `projetos`, `processos`, `arquivos`, `usuarios`, `monitor`, `sistema`, `tarefas`, `atalhos` (Meus apps))
- `projetos.json`, `usuarios.json`, `lojas.json`, `estado-containers.json`, `sessoes.json`: dados (criados/atualizados pelo painel)
- `nervos.json`: ajustes feitos pela tela Sistema (ex.: porta)
- `tarefas.json`, `historico.json`, `atividades.json`: tarefas, dados dos gráficos e registro de atividades
- `lixeira.json`: índice da lixeira; `atalhos.json`: links extras de Meus apps
- `cache/`: cópia das bibliotecas baixadas (pode apagar; é baixada de novo)
- `public/`: telas (`login.html`, `painel.html`), `css/`, `js/`, `img/`

## Projetos (aba Projetos)
Clique em **Adicionar**, escolha o `server.js` (ou `.exe`) e a porta. O projeto roda onde está.
O app precisa ler `process.env.PORT` para usar a porta escolhida.

Se um app cair (sair com erro), o NervOS o reinicia sozinho após 5 s, até 3 vezes em 5 minutos.
Depois disso ele desiste e registra nos **Logs**; use **Iniciar** depois de corrigir.
Ao fechar o NervOS, os apps locais são encerrados e voltam a ligar quando ele abrir de novo.

## Sem Docker Desktop
O NervOS funciona sem o Docker: apps do sistema (Projetos), arquivos, processos e usuários seguem normais.
- **Não instalado**: Início, Containers e Loja mostram um aviso com o link para baixar o Docker Desktop.
- **Instalado mas fechado**: o aviso tem o botão **Abrir Docker Desktop** (para quem pode controlar containers).
  O NervOS abre o programa e a tela volta sozinha quando ele estiver pronto (leva ~30 s a 1 min).
- A tela **Sistema** mostra a situação do Docker Desktop. Se ele estiver instalado num lugar diferente do padrão,
  defina `DOCKER_DESKTOP_EXE` no `iniciar.bat` com o caminho do `Docker Desktop.exe`.

## Loja de apps Docker
A loja junta o catálogo próprio do NervOS com **bibliotecas importadas**: listas de templates no
formato do Portainer (v2 ou v3), o padrão usado pela comunidade.

- Já vêm duas bibliotecas: **Portainer (oficial)** e **LinuxServer.io**. Elas são baixadas sozinhas,
  atualizadas a cada 24 h e guardadas em `cache/`, então a loja funciona mesmo sem internet.
- Botão **Bibliotecas** (permissão "Importar e remover bibliotecas"): cole a URL de qualquer
  `templates.json`, atualize ou remova. Tem uma sugestão extra com ~430 apps da comunidade (Lissy93).
- Busque por nome, filtre por biblioteca e categoria. Ao clicar em **Instalar**, dá para ajustar
  o nome do container, a porta no PC de cada porta, as variáveis de ambiente e onde ficam os dados
  (volume do Docker ou uma pasta do PC, ex.: `D:\Midia`).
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
- Libere no firewall do Windows as portas que os jogadores vão usar (ex.: 25565 TCP, 19132 UDP).

### Mídia e conversores (`bibliotecas/midia.json`)
- **MeTube** (porta 8081): baixa vídeos do YouTube e de outros sites; para só o áudio, escolha o formato MP3.
  Aponte o volume `/downloads` para uma pasta do PC (ex.: `D:\Downloads\YouTube`) para ver os arquivos na aba **Arquivos**.
- **yt-dlp Web UI** (porta 3033): alternativa ao MeTube, com mais opções do yt-dlp.
- **ConvertX** (porta 3000): converte arquivos enviados pelo navegador: vídeo → MP3 e imagens (PNG, JPG, WEBP,
  HEIC, AVIF...), entre outros. A primeira conta criada vira a conta do painel. Preencha a **chave secreta das
  sessões** na instalação para o login não cair a cada reinício. Os arquivos são apagados sozinhos (padrão: 24 h).
- MeTube e yt-dlp Web UI não têm login: qualquer pessoa da rede consegue usar. Não exponha essas portas na internet.

### Comunicação (`bibliotecas/comunicacao.json`)
- **TeamSpeak 6**: servidor de voz com canais, chat, câmera e compartilhamento de tela (grátis até 32 pessoas).
  Todos usam o cliente TeamSpeak 6 e conectam em `IP-DO-SERVIDOR` (porta 9987/udp; 30033/tcp para arquivos).
  Na primeira execução, a chave de administrador (linha com `token`) aparece nos **Logs** do container: no
  cliente, use **Usar chave de privilégio**. Aponte o volume `/var/tsserver` para uma pasta do PC (ex.: `D:\TeamSpeak`).
- Para amigos de fora da rede, libere 9987 UDP e 30033 TCP no firewall do Windows e no roteador.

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
