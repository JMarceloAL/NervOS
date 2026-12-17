# NervOS

Painel web para administrar um servidor doméstico: containers Docker, loja de apps, projetos locais,
processos, arquivos, tarefas agendadas e usuários com perfis de permissão.

| Pasta | Plataforma | Situação |
|---|---|---|
| [`NervOSWIN/`](NervOSWIN/) | Windows | Pronto para uso |
| [`NervOSNUX/`](NervOSNUX/) | Linux | Em testes |

## Começar (Windows)

1. Instale o [Node.js](https://nodejs.org) 20 ou mais novo e, para containers, o Docker Desktop.
2. Abra `NervOSWIN\iniciar.bat`.
3. Na primeira vez o terminal pede o **usuário** e a **senha** do administrador.
4. Acesse http://localhost:8080 e entre com essa conta.

Detalhes completos em [`NervOSWIN/LEIAME.md`](NervOSWIN/LEIAME.md).

## Começar (Linux)

1. Instale o Node.js 20 ou mais novo e, para containers, o Docker.
2. Execute `./NervOSNUX/iniciar.sh` num terminal.
3. Na primeira vez o terminal pede o **usuário** e a **senha** do administrador.
4. Acesse http://localhost:8080 e entre com essa conta.

Detalhes completos em [`NervOSNUX/LEIAME.md`](NervOSNUX/LEIAME.md).
