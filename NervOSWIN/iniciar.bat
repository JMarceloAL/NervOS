@echo off
cd /d "%~dp0"

if not exist node_modules call npm install
rem Na primeira vez o NervOS pergunta aqui no terminal o usuario e a senha do administrador.
rem Depois disso, troque a senha pelo painel (Minha senha) e gerencie as contas na aba Usuarios.
set PASTAS=D:\
rem O botao Sistema > Reiniciar do painel fecha o NervOS com o codigo 75
rem e este laco abre ele de novo. O botao Sistema > Parar sai com o codigo 76 e fecha
rem esta janela. Qualquer outro codigo (fechou por erro) para aqui para mostrar a mensagem.
set NERVOS_SUPERVISOR=1
:iniciar
node server.js
if %errorlevel%==75 (
  echo.
  echo Reiniciando o NervOS...
  goto iniciar
)
if %errorlevel%==76 exit
pause
