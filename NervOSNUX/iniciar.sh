#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  npm install
fi

# Conta colocada no grupo docker ha pouco: esta sessao ainda nao tem o grupo, entao abre com ele via sg (sem precisar sair e entrar)
if [ -z "$NERVOS_DOCKER_OK" ] && command -v sg >/dev/null 2>&1 \
  && id -nG "$(id -un)" | grep -qw docker && ! id -nG | grep -qw docker; then
  export NERVOS_DOCKER_OK=1
  exec sg docker -c "exec bash ./iniciar.sh"
fi

# Na primeira vez o NervOS pergunta aqui no terminal o usuario e a senha do administrador.
# Depois disso, troque a senha pelo painel (Minha senha) e gerencie as contas na aba Usuarios.
export PASTAS="/"
export PORT="${PORT:-8080}"

# O botao Sistema > Reiniciar do painel fecha o NervOS com o codigo 75 e este laco abre ele de novo.
# 76 = parado pelo painel: sai sem erro, para o systemd (Restart=on-failure) nao reabrir.
# Qualquer outro codigo (fechou de verdade ou falhou) para aqui.
export NERVOS_SUPERVISOR=1

# Abre o navegador quando o painel responder. So quando alguem abriu num terminal com tela: no systemd e por SSH, nao.
# Para nunca abrir: NERVOS_SEM_NAVEGADOR=1
if [ -z "$NERVOS_SEM_NAVEGADOR" ] && [ -t 1 ] && [ -n "$DISPLAY$WAYLAND_DISPLAY" ] && command -v curl >/dev/null 2>&1; then
  (
    # a porta pode ter sido trocada na tela Sistema; espera ate 2 min (a 1a vez pergunta o administrador)
    URL="http://localhost:$(node -p "require('./src/config').PORT")/"
    for i in $(seq 1 120); do
      sleep 1
      kill -0 $$ 2>/dev/null || exit 0   # o NervOS ja fechou
      if curl -s -o /dev/null "$URL"; then
        if command -v google-chrome >/dev/null 2>&1; then google-chrome --app="$URL"
        elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"; fi
        break
      fi
    done
  ) >/dev/null 2>&1 &
fi

while true; do
  node server.js
  codigo=$?
  if [ $codigo -eq 75 ]; then
    echo ""
    echo "Reiniciando o NervOS..."
  elif [ $codigo -eq 76 ]; then
    echo "NervOS parado pelo painel."
    exit 0
  else
    exit $codigo
  fi
done
