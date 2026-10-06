# Plano de Implementação: NervOSNUX (Port para Linux)

Este plano descreve o passo a passo para portar o NervOS (atualmente otimizado para Windows) para um ambiente Linux.

## 1. Estrutura Base
- Copiar todos os arquivos de `NervOSWIN/` para a pasta `NervOSNUX/`.
- Substituir o arquivo `iniciar.bat` por um script bash `iniciar.sh` equivalente. Este script fará o `npm install` inicial, definirá variáveis essenciais (ex: `PASTAS=/`) e manterá um loop de supervisão (`while true; do node server.js; ...`) reabrindo o processo quando o painel enviar código 75.

## 2. Configurações de Sistema (`src/config.js`)
- Alterar o `PASTAS` padrão (que hoje é `C:\;D:\`) para mapear a raiz do sistema de arquivos Linux `/` (ou `/home;/mnt`).
- Garantir a checagem correta de permissões nos arquivos sensíveis de banco de dados (`.json`), assegurando permissões restritas (600) via script no Linux.

## 3. Docker (`src/docker.js`)
- **Remover buscas Windows:** A função `exeDesktop()` e outros meios de procurar por `Docker Desktop.exe` não são ideais. O Linux roda Docker como um daemon nativo. A detecção passará a validar apenas o `DOCKER_HOST` ou a existência do socket padrão em `/var/run/docker.sock` ou sockets *rootless* no diretório do usuário.
- **Caminhos de Montagem:** A função `dockerPath()` possui regras de conversão `C:\pasta -> /run/desktop/...`. No Linux puro, essa conversão será uma função de identidade: os caminhos locais são passados integralmente para o Docker (`p => p`).

## 4. Gestão de Processos (`src/rotas/processos.js`)
- Atualizar a lista contínua de processos `CRITICOS`. Trocar processos do Windows (`smss.exe`, `lsass.exe`, `system idle process`) por processos críticos de kernel e de base do Linux (como `systemd`, `init`, `kthreadd`, `kworker`).
- A lógica de matar processos já possui fallback (`process.kill()`) para ambientes não-Windows, mas é preciso tratar explicitamente os erros de permissão (`EPERM`) ao tentar derrubar processos rodando como root/outros usuários.

## 5. Gerenciamento do Sistema Operacional (`src/sistema.js`)
- **Desligar/Reiniciar:** Substituir chamadas ao utilitário `shutdown` do Windows por comandos Linux compatíveis (ex: `sudo shutdown -r +1` ou `systemctl reboot`). Como desligar geralmente requer `sudo`, o painel poderá interagir com DBus ou precisar ser adicionado no `sudoers` sem senha.
- **Início Automático:** Substituir `definirInicioComWindows` (atalho no `Startup` do usuário) pela criação/habilitação de um serviço do systemd a nível de usuário (`~/.config/systemd/user/nervos.service`), permitindo uso através do `systemctl --user`.
- **Verificação de Reinício Pendente:** Em vez de checar os registros do *Windows Update*, o sistema Linux testará a presença de arquivos como `/var/run/reboot-required` (padrão em base Debian/Ubuntu).

## 6. Terminal de Sistema (`src/terminal-sistema.js`)
- Adaptar o dicionário de terminais para exibir e utilizar `bash` em vez do fallback `sh`, configurando corretamente o `.bashrc` ou passando argumentos apropriados para emular a ausência de um TTY real.

## 7. Ajustes no Frontend e Documentação
- Alterar todas as referências literais de `C:\` e ferramentas Windows na interface (`public/js/app.js` e `.html`).
- Criar a versão de `LEIAME.md` sob a pasta `NervOSNUX/`, com instruções claras de uso para servidores ou computadores desktop rodando Linux.
