#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  npm install
fi

# Se o usuario esta no grupo docker mas a sessao atual do shell ainda nao carregou o grupo, executa via sg docker
if [ -z "$NERVOS_DOCKER_OK" ] && grep -q "\bdocker\b.*$(whoami)" /etc/group 2>/dev/null && ! id -Gn | grep -q "\bdocker\b"; then
  export NERVOS_DOCKER_OK=1
  exec sg docker -c "$0 $*"
fi

# Na primeira vez o NervOS pergunta aqui no terminal o usuario e a senha do administrador.
# Depois disso, troque a senha pelo painel (Minha senha) e gerencie as contas na aba Usuarios.
export PASTAS="/"
export PORT="${PORT:-8086}"

# O botao Sistema > Reiniciar do painel fecha o NervOS com o codigo 75
# e este laco abre ele de novo. Qualquer outro codigo (fechou de verdade) para aqui.
export NERVOS_SUPERVISOR=1

# Abre o navegador automaticamente quando o servidor estiver pronto
(
  PORTA="${PORT:-8086}"
  for i in $(seq 1 30); do
    if curl -s "http://localhost:${PORTA}/" >/dev/null 2>&1; then
      if command -v google-chrome >/dev/null 2>&1; then
        google-chrome --app="http://localhost:${PORTA}/" >/dev/null 2>&1 &
      elif command -v xdg-open >/dev/null 2>&1; then
        xdg-open "http://localhost:${PORTA}/" >/dev/null 2>&1 &
      fi
      break
    fi
    sleep 0.5
  done
) &

while true; do
  node server.js
  if [ $? -eq 75 ]; then
    echo ""
    echo "Reiniciando o NervOS..."
  else
    break
  fi
done
