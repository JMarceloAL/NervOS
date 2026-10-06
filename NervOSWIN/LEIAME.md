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

## Reiniciar e estado dos apps (botão **Sistema** no menu)
- **Reiniciar NervOS**: recarrega o código sem precisar fechar a janela e **sem deslogar ninguém**
  (as sessões ficam em `sessoes.json`, que guarda só o hash dos tokens). A página espera e recarrega sozinha.
  Os apps da aba Projetos reiniciam junto; containers Docker não são afetados.
  Funciona com o `iniciar.bat` (ele reabre o NervOS), com pm2 e com `node server.js` direto (abre uma janela nova).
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
- Permissões marcadas como **sensível** (gerenciar projetos, encerrar processos, gerenciar usuários)
  dão controle praticamente total do servidor: libere só para quem confia.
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
- `src/atualizacoes.js`: atualizar containers; `src/zip.js`: baixar pastas como .zip
- `src/docker.js`: conexão com o Docker Desktop
- `src/loja.js`, `src/catalogo.js`: bibliotecas da loja e catálogo próprio
- `src/store.js`: leitura/gravação segura dos arquivos `.json`
- `src/rotas/`: a API, um arquivo por aba (`containers`, `loja`, `projetos`, `processos`, `arquivos`, `usuarios`, `monitor`, `sistema`, `tarefas`)
- `projetos.json`, `usuarios.json`, `lojas.json`, `estado-containers.json`, `sessoes.json`: dados (criados/atualizados pelo painel)
- `nervos.json`: ajustes feitos pela tela Sistema (ex.: porta)
- `tarefas.json`, `historico.json`, `atividades.json`: tarefas, dados dos gráficos e registro de atividades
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
- **Bibliotecas locais**: cada arquivo `.json` na pasta `bibliotecas/` vira uma biblioteca (mesmo formato;
  o campo opcional `"nome"` define o nome exibido). O NervOS relê o arquivo sozinho quando ele muda.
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

Para incluir um app no catálogo próprio, adicione um item em `src/catalogo.js`:
`{ id, nome, desc, imagem, portas: { portaContainer: portaPC }, vol: ["/pasta/dados"] }`
Campos opcionais: `env`, `udp`, `faixas`, `web` (ex.: `"8443:https"`), `logo`, `categorias`.

## Rodar sempre
`npm i -g pm2` e `pm2 start server.js --name nervos`.
O serviço deve rodar com a sua conta de usuário (não como administrador/SYSTEM).

## Backup
Copie `usuarios.json`, `projetos.json`, `lojas.json`, `estado-containers.json`, `nervos.json` e `tarefas.json`.
