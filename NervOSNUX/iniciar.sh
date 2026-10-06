#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  npm install
fi

# Na primeira vez o NervOS pergunta aqui no terminal o usuario e a senha do administrador.
# Depois disso, troque a senha pelo painel (Minha senha) e gerencie as contas na aba Usuarios.
export PASTAS="/"

# O botao Sistema > Reiniciar do painel fecha o NervOS com o codigo 75
# e este laco abre ele de novo. Qualquer outro codigo (fechou de verdade) para aqui.
export NERVOS_SUPERVISOR=1

while true; do
  node server.js
  if [ $? -eq 75 ]; then
    echo ""
    echo "Reiniciando o NervOS..."
  else
    break
  fi
done
