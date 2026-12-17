#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  npm install
fi

# Na primeira vez o NervOS pergunta aqui no terminal o usuario e a senha do administrador.
# Depois disso, troque a senha pelo painel (Minha senha) e gerencie as contas na aba Usuarios.
export PASTAS="/"

# O botao Sistema > Reiniciar do painel fecha o NervOS com o codigo 75 e este laco abre ele de novo.
# 76 = parado pelo painel: sai sem erro, para o systemd (Restart=on-failure) nao reabrir.
# Qualquer outro codigo (fechou de verdade ou falhou) para aqui.
export NERVOS_SUPERVISOR=1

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
