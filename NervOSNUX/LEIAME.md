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
- A aba funciona como o gerenciador de arquivos do computador: **← →** voltam e avançam pelas pastas já abertas,
  **↑** sobe uma pasta e **⟳** atualiza. O painel **Este servidor**, à esquerda, mostra os discos e pastas
  liberados (com o espaço livre) e a **Lixeira**; no celular ele vira uma faixa de botões acima da lista.
- **Clique** num item para abrir (pasta) ou pré-visualizar (arquivo). O caminho no topo é clicável; clicando num
  espaço vazio dele (ou Ctrl+L) dá para digitar ou colar um caminho e ir direto com Enter.
- **Exibição**: ☰ mostra os detalhes (nome, tipo, tamanho, data) e ▦ mostra ícones grandes, com miniatura das
  imagens. A escolha fica salva no navegador. Dá para ordenar por nome, tipo, tamanho ou data (clicando na
  coluna ou pela lista **Ordenar**) e buscar pelo nome na pasta aberta.
- **⋯** no fim da linha (ou botão direito) mostra as ações do item: Baixar, Editar texto, Renomear, Mover para…,
  Copiar para…, Apagar. O **⋯** da barra do topo tem as ações da pasta (baixar como .zip, lixeira, atualizar...).
- **Vários itens**: marque a caixinha que aparece ao passar o mouse (ou Ctrl/Shift+clique). A barra do topo vira a
  barra de seleção (Baixar, Mover para…, Copiar para…, Renomear, Apagar); enquanto houver itens marcados, clicar
  numa linha marca/desmarca. ✕ ou Esc limpa a seleção.
- **Mover para… / Copiar para…** abrem um navegador de pastas (com **Nova pasta**) para escolher o destino.
  Também dá para **arrastar** itens para uma pasta da lista ou do caminho no topo (segurando Ctrl, copia).
- Atalhos: Ctrl+A, Ctrl+X / Ctrl+C e depois Ctrl+V na pasta de destino, F2 renomeia, Delete apaga,
  Enter abre, Backspace sobe uma pasta, Alt+← / Alt+→ voltam e avançam, Ctrl+L edita o caminho, F5 atualiza a lista.
- Mover entre discos diferentes (ex.: / para /mnt/dados) copia e depois apaga a origem. Se já existir um item com
  o mesmo nome no destino, o painel pergunta: **manter os dois** (o novo vira `nome (2)`) ou **pular**.
  Nada é sobrescrito.

**Processos** (como o Gerenciador de Tarefas):
- O topo mostra quantos processos estão abertos e o uso total de CPU e memória do servidor; a lista atualiza
  sozinha a cada 5 s (⏸ pausa, ⟳ atualiza na hora).
- Clique no título de uma coluna para ordenar (de novo inverte). CPU e memória ficam mais coloridas quanto
  mais o processo consome. A busca procura no nome, PID, usuário e caminho.
- **Agrupar pelo nome** junta as cópias de um mesmo programa (ex.: `firefox`) numa linha com a soma do consumo;
  clicando na linha, aparecem as cópias.
- Clique num processo para ver os detalhes (caminho, processo pai e filhos) e o botão **Encerrar**.
  Processos críticos do sistema e o próprio NervOS aparecem com 🔒 e não podem ser encerrados.

**Lixeira**: apagar pela aba Arquivos move o item para a pasta oculta `.nervos-lixeira` na raiz do mesmo disco
(ex.: `/.nervos-lixeira`), então é instantâneo mesmo para pastas grandes. O botão **🗑 Lixeira** lista o que foi
apagado, com **Restaurar** e **Apagar de vez**; cada um só vê o que conseguiria acessar no lugar original.
Itens com mais de 30 dias são apagados sozinhos (quem tem a permissão de Sistema muda os dias na própria Lixeira;
0 = nunca). Para apagar sem passar pela lixeira, marque **Apagar definitivamente** na confirmação.
A pasta `.nervos-lixeira` não aparece na aba Arquivos nem entra nos `.zip`. O índice fica em `lixeira.json`.

## Interfaces Nerv e Clássica
O NervOS tem duas interfaces. A **Nerv** (`nova.html`) é a padrão: um visual de central de comando, com fundo preto,
linhas finas, letras estreitas e cores neon (laranja, vermelho, verde-água, ciano, azul e violeta). A **Clássica** é
a interface anterior, mais simples. Em **Sistema › Minha conta**, o quadro **Interface** troca entre as duas.
A escolha fica guardada no navegador (cada computador ou celular lembra a sua); quem nunca escolheu abre a Nerv.
As duas usam o mesmo login e as mesmas permissões, e as abas são as mesmas: a Nerv só troca a aparência e acrescenta
a telemetria ao lado.

**Temas da Nerv.** Em **Sistema › Minha conta**, logo abaixo da interface, o quadro **Tema da Nerv** troca as cores
na hora: **NERV** (laranja e ciano, o padrão), **EVA-01** (roxo e verde) e **EVA-02** (vermelho e laranja). O tema muda
destaques, linhas, botões, o gráfico da telemetria e a tela de login; as cores de estado continuam fáceis de separar
(ok em verde, aviso em amarelo, falha em vermelho). A escolha fica guardada neste navegador. A Clássica não tem temas.

**Login animado.** A Nerv abre com uma sequência de abertura: emblema girando, a coluna **Estação do operador**
(navegador, sistema, tela, idioma e fuso deste aparelho) e a coluna **Enlace com o servidor** (5 medidas reais do
tempo de resposta). Ao entrar, três colunas (Servidor, Operador, Interface) acendem fase por fase enquanto o login é
conferido. Senha errada mostra **ERRO / ACESSO NEGADO** em tela cheia e volta ao formulário; senha certa mostra
**AUTORIZADO** e abre o painel. Com a sessão já salva, a abertura é curta. A Clássica só se escolhe depois de entrar,
em Sistema › Minha conta.

**Moldura.** No topo: código e nome da aba, a faixa de avisos, há quanto tempo o servidor está ligado, o relógio,
o estado do tempo real (AO VIVO / RECONECTANDO) e os botões **TELEMETRIA** (mostra ou esconde a coluna da direita)
e **MOVIMENTO** (NORMAL ou REDUZIDO: desliga as animações; já começa reduzido se o sistema pedir menos movimento).
Cada troca de aba passa uma varredura pelo conteúdo.

**Telemetria** (coluna da direita, em telas com mais de 1180 px; cada painel só aparece com a permissão certa):
- **01 Módulos**: Servidor (tempo real), Docker e Rede, ligados ao núcleo "NERVOS N/3 OK";
- **02 Containers**: radar com um alvo por container (rodando acende e pisca; parado fica apagado); sem Docker, "OFF";
- **03 CPU · Memória**: linhas que correm com o uso a cada 3 s, mais temperatura e tempo ligado;
- **04 Matriz de memória**: hexágonos que enchem de baixo para cima conforme a memória em uso;
- **05 Discos**: colunas por partição com a linha de limite em 90%;
- **06 Registro**: as últimas atividades (quem entrou, errou a senha, mexeu em algo), digitadas quando chegam.

Para mudar a ordem dos painéis, segure o título de um deles (onde aparecem os pontinhos à direita) e arraste para
cima ou para baixo; perto da borda a coluna rola sozinha. Pelo teclado: clique no título (ou chegue nele com Tab) e
use Alt + seta para cima/baixo. A ordem fica guardada neste navegador.

Tudo isso vem de dados reais do servidor. É só enfeite: a grade do fundo, as réguas, o giro do emblema e do radar,
os números de fase da animação de login e os textos "CENTRAL DE CONTROLE".

**Alertas reais em tela cheia.** Memória ou um disco em 95% ou mais mostra **ALERTA** uma vez (só volta a mostrar
depois de cair abaixo de 92%) e deixa a faixa vermelha no topo; 90% ou mais, ou processador acima de 90% por três
leituras seguidas, deixa a faixa amarela. Se o servidor parar de responder, aparece **PERDIDO** e a página tenta de
novo a cada 5 segundos; quando ele volta, aparece **RESTABELECIDO**.

**Testar os estados visuais sem provocar um problema.** Abra o endereço com `?estado=` no fim, por exemplo
`http://servidor:8080/nova.html?estado=alert`. Valores: `alert` (ALERTA de disco cheio), `error` (ACESSO NEGADO),
`lost` (PERDIDO), `captured` (RESTABELECIDO), `warning` (faixa amarela de processador), `offline` (Docker parado na
telemetria) e `scanning` (módulos varrendo). Todos dizem "(DEMONSTRAÇÃO)" e não mudam nada no servidor; os estados
da telemetria voltam ao real na leitura seguinte. Clique ou Esc fecha os alertas.

## Aba **Sistema**
Fica no fim do menu e abre em página inteira. Todo mundo vê **Minha conta** (trocar a senha, aparelhos conectados e a escolha da interface, Nerv ou Clássica).
Quem tem a permissão "Ver status do sistema" vê a ficha da máquina:
- **Processador**: nome, núcleos e threads (e núcleos de desempenho/eficiência), frequência, cache e virtualização;
- **Memória**: total instalado, tipo, velocidade e cada pente com encaixe, fabricante e modelo (com o Linux, os detalhes de cada pente só aparecem com o NervOS rodando como root), além do swap;
- **Placa de vídeo** (memória e driver) e as telas ligadas; **placa-mãe**, BIOS e modo de boot; **sistema operacional**;
- **Armazenamento** (cada disco físico, tipo, tamanho e saúde) e **rede** (placas com a bolinha verde de conectada, IP e velocidade);
- no topo, o nome do servidor, o modelo do computador, o sistema e há quanto tempo está ligado, e um resumo com processador,
  memória, armazenamento e IP principal: clicar num deles leva ao cartão da peça. Cada cartão mostra os números principais
  em destaque (núcleos, threads, GHz, cache, memória) e o resto em lista.
A leitura das peças fica guardada por 10 minutos (o botão **Atualizar** lê de novo). Número de série, UUID e endereço MAC não são mostrados.
Quem tem a permissão "Reiniciar o NervOS e configurar a inicialização" vê também os ajustes do NervOS abaixo.
Uma barra no alto (**Visão geral**, **Peças**, **NervOS**, **Minha conta**) leva direto a cada parte e continua visível ao rolar.

## Reiniciar e estado dos apps (aba **Sistema**)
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
  - o NervOS: ligar a chave em **Sistema > Quando o servidor ligar** cria um serviço systemd (`nervos.service`) para o usuário atual, que passa a valer no próximo
    login. Para abrir sem ninguém entrar no servidor, rode uma vez `sudo loginctl enable-linger SEU_USUARIO`. Se ativou numa
    versão anterior, desative e ative de novo (o serviço antigo religava o NervOS mesmo depois de **Parar**);
  - o Docker: Certifique-se de configurar o daemon do docker para inicializar junto com o servidor usando `systemctl enable --now docker`.

## Tarefas agendadas (aba Tarefas)
Ligar, parar ou reiniciar um container, um app do sistema ou o próprio NervOS em dias e horário fixos
(ex.: "reiniciar o crafty todo dia às 05:00"). **▶ Executar** testa a tarefa; o interruptor do cartão pausa/ativa.
Os horários seguem o relógio do servidor; se o NervOS estiver desligado no horário, a tarefa não roda naquele dia.
Permissão: "Criar, editar e executar tarefas agendadas" (reiniciar o NervOS também exige a de Sistema).

- A aba mostra um resumo (tarefas ativas, a próxima a rodar e as que falharam), a faixa **Próximas 24 horas**
  com cada execução programada (clique numa marca para ir até a tarefa) e um cartão por tarefa com horário,
  dias da semana, próxima execução e o resultado da última (a mensagem de erro aparece no cartão). Os filtros
  Todas / Ativas / Pausadas / Com falha e a busca ajudam quando há muitas tarefas.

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

## Início: visão geral
A aba abre com uma saudação, há quanto tempo o servidor está ligado, quantos apps estão rodando e atalhos para as
abas que o seu perfil pode abrir (Meus apps, Loja, Arquivos, Processos e Gráficos). Quem tem a permissão "Ver status do
sistema" vê logo abaixo quatro medidores ao vivo (atualizam a cada 3 s): **processador**, **memória**, o **maior disco**
e a **temperatura** mais alta. A cor passa de verde para laranja a partir de 70% (ou 70 °C) e para vermelho a partir de
90% (ou 85 °C). Em seguida vêm os blocos **Máquina** (peças e temperaturas) e **Armazenamento** (uso de cada disco e
saúde S.M.A.R.T.).

## Início: em execução agora
Logo abaixo dos blocos Máquina e Armazenamento, a seção **Em execução agora** mostra, com os mesmos cards de "Apps do sistema"
e "Apps do Docker", tudo o que está ligado no momento (apps de docker-compose aparecem num card só), com campo
de busca. Os botões de cada card (Abrir, Logs, Parar...) seguem as permissões do perfil; ao parar, o app sai da lista.
Os cards do Início são os mesmos das abas Projetos (apps do sistema: pasta, arquivo, porta, memória e o **⋯** com
Editar e Remover) e Containers (apps do Docker: imagem, tempo ligado, portas, memória e o **⋯** com Editar, Atualizar,
Remover e Desinstalar), com a borda colorida pelo estado.

## Início: informações da máquina e discos
No bloco **Máquina** aparecem o **processador**, a **memória** instalada, a **placa de vídeo** e a versão
do **sistema operacional**. Logo depois de ligar o PC, algum item pode levar até um minuto para ser identificado. No Linux, o tipo e a velocidade da memória só aparecem se o NervOS puder ler esses
dados do hardware (normalmente só como root); sem isso, aparece só o total.

**Clique em um disco** para abrir ele (ex.: `/mnt/dados`) na aba Arquivos. Só são clicáveis os discos liberados no seu perfil.

## Memória e ícones nos cards dos apps
- Cada app ligado mostra uma barra com a **memória que está usando agora**, em % da memória do servidor (e em MB/GB).
  Vale para containers, projetos (soma os processos que ele abriu) e grupos do docker-compose (soma dos containers).
  Atualiza a cada 10 s, e só mede com uma dessas telas aberta.
- **Ícones**: apps do Docker usam o ícone da Loja (do app instalado ou de um app com a mesma imagem). Para escolher
  outro, ou se o app não tiver, use **Editar** > **Ícone**: envie uma imagem do seu aparelho ou cole um link. Trocar o ícone
  não reinicia o app. **Usar o da Loja** / **Tirar ícone** volta ao padrão.
- **Nome no card**: em **Editar**, escreva o nome que deve aparecer (até 40 letras); vazio volta ao original. Nos apps do
  docker-compose, use **Renomear** (botão do card no Início, menu **⋯** na aba Containers). Muda só o que aparece nos cards: o app não reinicia, e o nome original
  continua no Docker, nas tarefas, nos gráficos e nos perfis. Ele aparece ao passar o mouse no nome, e o filtro acha pelos dois.
- Os ícones e nomes escolhidos ficam em `icones.json` e vão junto no backup da configuração.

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
Cada app aparece como um ícone grande, como na tela inicial de um celular: clique no ícone para abrir. A bolinha
no canto do ícone mostra o estado (verde online, laranja sem resposta, apagada desligado), e os apps ligados
mostram a memória que usam. Apps com mais de uma porta têm um botão para cada uma.
A estrela ☆ (aparece ao passar o mouse; no celular fica sempre visível) fixa um app no topo, em **★ Favoritos**
(os favoritos ficam na conta e valem em qualquer aparelho). Os filtros **Todos / Online / ★ Favoritos** e a busca
(nome ou porta) ficam acima da lista; os links extras ficam numa seção própria, **Links**.
Quem tem "Adicionar e remover links extras" cadastra links para outras coisas (roteador, impressora...) em
**＋ Adicionar link** e remove pelo ✕ no canto do link; `{host}` no endereço vira o endereço do servidor
(ex.: `http://{host}:9000`).
É a página inicial de quem tem "Ver a página Meus apps" mas não vê status, containers nem projetos
(ex.: um perfil "Família" que só abre o Jellyfin). Respeita os apps escolhidos no perfil.

## Gráficos (aba Gráficos)
CPU, memória, rede e discos das últimas 24 h e 7 dias, e o consumo de cada container e app do sistema. Coleta a cada
minuto e guarda em `historico.json` (24 h com detalhe de 1 min, 7 dias em médias de 15 min). Passe o mouse no gráfico
para ver os valores; **Ver como tabela** mostra mínimo, média e máximo.

- No topo: média e pico de CPU e memória no período, a velocidade da rede **agora** (download e upload, atualiza a
  cada 5 s com a aba aberta) e o **tráfego total** do período (quanto o servidor recebeu e enviou).
- **Rede do servidor**: gráfico de download e upload e a lista das placas de rede (nome, IP, velocidade do link e
  quanto cada uma está recebendo e enviando agora). Conta só as placas de verdade: o loopback e as placas virtuais
  (Docker, WSL, Hyper-V, VPN) ficam de fora para o mesmo tráfego não ser somado duas vezes. A velocidade aparece em
  bits por segundo (kbps, Mbps), como no plano de internet; o tráfego total, em bytes (MB, GB).
  Se a rede não puder ser medida, o motivo aparece no lugar das placas e no log do NervOS (linha `[NervOS] rede:`).
  Depois de atualizar os arquivos do NervOS, reinicie-o (aba **Sistema > Reiniciar NervOS**) para a medição começar.
- **Quem está pesando**: ranking pela média no período em **Memória**, **CPU** ou **Rede**, e a linha do tempo dos
  5 primeiros. Em Rede, os apps do Docker mostram a velocidade média e quanto receberam e enviaram no período.
  O Linux não informa quanto cada programa trafega, então os apps do sistema mostram quantas conexões estão abertas.
- Perfis com apps escolhidos só veem o consumo desses apps. A rede de cada app só começa a ser medida depois desta
  atualização (o histórico antigo continua aparecendo, sem a rede).

## Atividades (aba Atividades)
Registro de quem fez o quê e quando: logins (inclusive senha errada), ligar/parar/atualizar apps, instalações,
arquivos enviados/apagados, mudanças de usuários e perfis, tarefas e reinícios. Guarda as últimas 5.000 em
`atividades.json`. Permissão: "Ver o registro de atividades".

- A lista é uma linha do tempo agrupada por dia (Hoje, Ontem...), com ícone e cor por tipo, e atualiza sozinha a
  cada 10 s enquanto você está no topo. **Carregar mais** traz as mais antigas (e pausa a atualização).
- No topo: quantas ações, falhas e pessoas nas últimas 24 h e um gráfico dos últimos 14 dias (em vermelho, a parte
  que falhou). Clique em "Falhas" ou em **⚠ Só falhas** para ver só o que deu errado.
- Filtre pela busca (o termo fica destacado), pelo usuário ou pelos botões de tipo. Clicar no nome de alguém ou no
  tipo de uma linha também filtra (clicar de novo tira o filtro).
Os comandos digitados no terminal do Windows (que podem ter senhas) só aparecem para quem também pode abrir esse
terminal; para os outros, aparece "(comando oculto)".

## Containers (aba Containers)
No topo, um resumo: quantos containers estão **rodando** e **parados** (e quantos pararam com erro ou ficam
reiniciando sem parar), a **memória** que os ligados usam juntos e quantos têm **atualização**. Clicar em
Rodando, Parados ou Atualizações filtra a lista; logo abaixo ficam os filtros **Todos / Online / Offline / Com
atualização** (com a contagem) e a busca por nome, imagem ou porta.
Cada card mostra a imagem e a versão (tag), há quanto tempo está ligado ou parado (com a saúde, quando a imagem
informa), as **portas** publicadas (com o container ligado, clicar numa porta abre a página dela), a memória e o
aviso de versão nova com o botão **Atualizar**. A borda do card fica verde (ligado), laranja (parou com erro,
reiniciando sem parar ou parte do app parada) ou vermelho-escura (parado).
Botões: **Abrir** (ou **Iniciar**, se estiver parado) e os ícones Parar, Reiniciar, Logs e Terminal (o nome aparece
ao passar o mouse). O **⋯** abre o resto: Editar, Atualizar, Remover e Desinstalar (Renomear e Desinstalar nos
apps do docker-compose). Só aparece o que o perfil permite.
Apps do docker-compose ficam num card só, com uma bolinha por serviço (verde = ligado, laranja = com erro); **ver
os N containers** abre o card de cada um. O Início usa os mesmos cards.

## Editar containers
O botão **Editar** dos containers (no Início; na aba Containers, no menu **⋯** do card) abre as mesmas opções da instalação pela Loja:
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
Na aba Containers, **Atualizar** (no aviso de versão nova do card ou no menu **⋯**) baixa a versão nova da imagem e recria o container com as mesmas portas,
variáveis, pastas, volumes e política de reinício. Se algo der errado, o container antigo volta como estava.
O NervOS verifica sozinho a cada 6 h (ou em **Verificar atualizações**) e marca o card ("Versão nova disponível"
na aba Containers, "⬆ atualização disponível" no Início).
Permissão: "Atualizar containers".

## Desinstalar apps
Na aba Containers, **Desinstalar** (menu **⋯** do card) tira o app do Docker por completo: o container (ou todos os containers,
se for um app do docker-compose), a imagem, os volumes (com os dados) e as redes dele. Antes de confirmar, a tela
mostra tudo o que será apagado; se houver volumes, é preciso marcar que entende que os dados serão perdidos.
- Imagem, volume ou rede que **outro** container (mesmo parado) também usa fica, para não estragar o outro app.
- **Pastas do PC** montadas no app não são apagadas (podem ter outras coisas); a tela avisa quais eram.
- Também some do NervOS: o estado lembrado do container, as tarefas agendadas dele (inclusive backups) e, se era
  um projeto em Docker, o projeto da aba Projetos (os arquivos da pasta ficam).
- **Remover** (também no menu **⋯**) continua apagando só o container e deixando volumes e imagem.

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
  ou com o token não consegue usar sem a senha. 3 senhas erradas fecham a conexão, e 5 erradas seguidas (somando
  todas as conexões e aparelhos) bloqueiam a conta por 1 min, dobrando até 15 min; o mesmo bloqueio vale para a
  senha atual em **Minha senha**. Abrir, fechar, os comandos e as senhas erradas ficam no registro de atividades.
  Até 6 terminais do servidor abertos por usuário; a senha é pedida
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
- **Na tela**: o topo mostra quantos terminais estão abertos e os botões **+** para abrir outro (ou o de um container).
  Cada terminal fica numa aba; a bolinha mostra o estado (verde conectado, laranja conectando ou pedindo a senha,
  apagada encerrado, com **Reabrir** embaixo). Clique duplo na aba renomeia; Alt+1…9 troca de terminal. A barra acima
  do texto tem Ctrl+C, Limpar, Copiar, Salvar .txt, Duplicar, o tamanho da letra (A− A+) e **Lado a lado**; no celular
  ela mostra só os ícones (o nome aparece ao passar o mouse).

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
  - **Visão geral**: no topo, quantos usuários existem (ativos e desativados), quantos estão conectados agora e em
    quantos aparelhos, quantos perfis e quantos ainda precisam trocar a senha. Abaixo, as abas **Usuários** e
    **Perfis** mostram cada um num cartão, com busca por nome (ou nome do perfil) e, nos usuários, os filtros
    Todos, Ativos, Conectados e Desativados.
  - **Cartão do usuário**: letra inicial com a bolinha verde quando está conectado, o perfil, ativo ou desativado,
    último acesso ("há 2 h") e quantos aparelhos estão conectados. Selos avisam "trocar senha" e quem tem o
    terminal liberado sem ser Administrador. Você aparece primeiro, com a marca "você".
  - **Cartão do perfil**: descrição, quantas permissões tem (com a barra) e quantas são sensíveis, os apps e os
    discos ou pastas liberados, e as iniciais de quem usa. Clicar em "N usuários" mostra esses usuários na aba
    Usuários.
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
    o painel. O cartão mostra "trocar senha" enquanto isso não acontece.
  - **Aparelhos conectados**: o cartão mostra quantos navegadores estão com login; clicando (ou em **Aparelhos**), dá para
    ver navegador, IP, último acesso e desconectar um ou todos. Cada um vê os próprios em
    **Sistema > Aparelhos conectados**, com o botão **Sair de todos os outros aparelhos**.
    Só um Administrador desconecta outro administrador.
- O perfil **Administrador** é fixo (sempre tem tudo) e o painel não deixa ficar sem
  nenhum administrador ativo. Só um Administrador pode criar, editar ou excluir outro administrador,
  ou dar o perfil Administrador a alguém.
- **Permissões perigosas** (marcadas na tela de perfis: rodar programas, terminal, editar containers, tarefas,
  gerenciar usuários...) dão controle amplo do servidor. Por isso só um Administrador cria ou edita um perfil que tenha
  alguma delas, dá a alguém um perfil com uma perigosa que a pessoa ainda não tinha, ou troca a senha de quem tem
  alguma. Quem só gerencia usuários continua cuidando dos perfis e usuários comuns.
- **Pasta do NervOS protegida**: a pasta onde o NervOS roda (a do repositório, ex.: `/srv/NervOS`, ou só
  a `NervOSNUX` se ela não estiver num repositório) só é acessível pelo perfil **Administrador**, mesmo que o
  perfil tenha o disco inteiro liberado. Para os outros perfis ela some da aba Arquivos e do seletor de
  pastas dos Projetos, não pode ser aberta, baixada, editada nem enviada, fica fora do `.zip` da pasta-mãe,
  e não dá para apagar, mover ou copiar uma pasta que a contenha (ex.: `/srv`) nem montá-la num
  container (Loja e Projetos em Docker). Atalhos (links simbólicos) também são barrados, e um link dentro
  de uma pasta liberada que aponta para fora das pastas liberadas não abre.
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
- `src/consumo.js`: CPU e memória de cada app (gráficos e barra dos cards)
- `src/store.js`: leitura/gravação segura dos arquivos `.json`
- `src/rotas/`: a API, um arquivo por aba (`containers`, `recursos` (imagens/volumes), `loja`, `projetos`, `processos`, `arquivos`, `usuarios`, `monitor`, `sistema`, `tarefas`, `atalhos` (Meus apps))
- `projetos.json`, `usuarios.json`, `lojas.json`, `estado-containers.json`, `sessoes.json`: dados (criados/atualizados pelo painel)
- `nervos.json`: ajustes feitos pela tela Sistema (ex.: porta)
- `tarefas.json`, `historico.json`, `atividades.json`: tarefas, dados dos gráficos e registro de atividades
- `lixeira.json`: índice da lixeira; `atalhos.json`: links extras de Meus apps
- `icones.json`: ícones e nomes dos cards escolhidos para os apps; `src/icones.js` cuida dele
- `instalados.json`: configuração lembrada dos containers (Loja > Instalados antes); `src/memoria.js` cuida dele
- `cache/`: cópia das bibliotecas baixadas (pode apagar; é baixada de novo)
- `public/`: telas (`login.html`, `painel.html`), `css/`, `js/`, `img/`; a interface Nerv (a padrão) é `nova.html`
  com `css/nova.css` e `js/nova.js`

## Projetos (aba Projetos)
Clique em **＋ Adicionar projeto**, escolha o `server.js` e a porta. O projeto roda onde está.
O app precisa ler `process.env.PORT` para usar a porta escolhida.

Se um app cair (sair com erro), o NervOS o reinicia sozinho após 5 s, até 3 vezes em 5 minutos.
Depois disso ele desiste e registra nos **Logs**; use **Iniciar** depois de corrigir.
Ao fechar o NervOS, os apps locais são encerrados e voltam a ligar quando ele abrir de novo.

A aba mostra no topo quantos projetos estão rodando e parados (clique para filtrar), a memória que os ligados
usam e quantos são do sistema ou em Docker; abaixo, os filtros **Todos / Online / Offline** e a busca (nome, pasta,
arquivo ou porta). Cada card mostra a pasta, o arquivo que roda, a porta (com o app ligado, clicar abre a página)
e a memória. Botões: **Abrir** (ou **Iniciar**), os ícones Parar, Reiniciar e Logs (o nome aparece ao passar o
mouse) e o **⋯** com Editar e Remover. Projetos em Docker têm a borda azul e um botão que abre a aba Containers
já filtrada neles, onde se liga, para e vê os logs.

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
- Busque por nome, imagem ou descrição e filtre clicando na biblioteca (Todas, NervOS, Portainer...) e na
  categoria (a faixa de categorias rola para o lado; a roda do mouse também rola). Os apps já instalados
  ficam com a borda verde e o selo **instalado**. Ao clicar em **Instalar**, dá para ajustar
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
- Apps marcados como **privilegiados** ou que usam a **rede do host** alcançam o servidor inteiro: só o
  Administrador instala, e o modo privilegiado ainda pede confirmação extra.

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
- Containers com acessos especiais (ex.: `/var/run/docker.sock`, dispositivos, permissões extras, modo
  privilegiado, rede do host) só o Administrador reinstala; modo privilegiado pede confirmação, como na instalação.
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

## Backup da configuração (aba **Sistema**, só o perfil Administrador)
**Baixar backup da configuração** gera um arquivo `.json` só com usuários (com os hashes das senhas), perfis,
projetos, bibliotecas importadas e locais (`bibliotecas/`), tarefas, links de Meus apps, ícones e nomes dos cards, ajustes (`nervos.json`)
e o estado lembrado dos containers. Não leva sessões, gráficos nem o registro de atividades.
Guarde em lugar seguro: quem tem o arquivo pode tentar descobrir as senhas.

**Restaurar de um arquivo…** (para migrar de máquina ou depois de formatar) confere o arquivo, copia o que existe
hoje para a pasta `backup-AAAA-MM-DD_HH-MM-SS` do NervOS e reinicia já com a configuração do backup (se ela tiver
outra porta, a página vai para a porta nova). Os caminhos de projetos e pastas precisam existir na máquina nova.
Os dados dos containers não entram aqui: use uma tarefa de **Backup** para eles.
