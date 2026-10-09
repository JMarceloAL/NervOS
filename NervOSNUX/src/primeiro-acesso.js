// Primeira execucao: sem usuarios.json, pergunta no terminal o usuario e a senha do administrador.
// Para instalar sem terminal (ex.: pm2), defina PAINEL_USUARIO e PAINEL_SENHA antes da primeira vez.
const fs = require('fs');
const readline = require('readline');
const config = require('./config');

const USUARIO = /^[a-z0-9._-]{2,32}$/;   // mesma regra da aba Usuarios

const lerLinha = texto => new Promise(ok => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on('SIGINT', () => { process.stdout.write('\n'); process.exit(1); });
  rl.question(texto, r => { rl.close(); ok(r); });
});

// le a senha sem mostrar o que foi digitado (aparece um * por caractere)
const lerSenha = texto => new Promise(ok => {
  const ent = process.stdin;
  let s = '';
  process.stdout.write(texto);
  ent.setRawMode(true); ent.setEncoding('utf8'); ent.resume();
  const fim = () => { ent.off('data', tecla); ent.setRawMode(false); ent.pause(); process.stdout.write('\n'); };
  const tecla = txt => {
    if (txt.startsWith('\u001b')) return;                     // setas e outras teclas especiais
    for (const c of txt) {
      if (c === '\u0003') { fim(); process.exit(1); }         // Ctrl+C
      if (c === '\r' || c === '\n') { fim(); return ok(s); }
      if (c === '\b' || c === '\u007f') { if (s) { s = s.slice(0, -1); process.stdout.write('\b \b'); } continue; }
      if (c >= ' ') { s += c; process.stdout.write('*'); }
    }
  };
  ent.on('data', tecla);
});

module.exports = async () => {
  if (fs.existsSync(config.ARQ_USUARIOS)) return;
  if (config.USUARIO_INICIAL && config.SENHA_INICIAL) return;   // veio das variaveis de ambiente
  if (!process.stdin.isTTY) {
    console.error('[NervOS] primeira execução: abra o NervOS num terminal (iniciar.bat) para criar o administrador,');
    console.error('          ou defina PAINEL_USUARIO e PAINEL_SENHA.');
    process.exit(1);
  }

  console.log('\n=== NervOS - primeiro acesso ===');
  console.log('Crie o usuário administrador que será usado para entrar no painel.\n');
  let usuario;
  for (;;) {
    usuario = (await lerLinha('Usuário: ')).trim().toLowerCase();
    if (USUARIO.test(usuario)) break;
    console.log('  Use de 2 a 32 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.');
  }
  let senha;
  for (;;) {
    senha = await lerSenha('Senha: ');
    if (senha.length < 6) { console.log('  A senha precisa ter pelo menos 6 caracteres.'); continue; }
    if (await lerSenha('Confirme a senha: ') === senha) break;
    console.log('  As senhas não conferem. Tente de novo.');
  }
  config.USUARIO_INICIAL = usuario;
  config.SENHA_INICIAL = senha;
  console.log('');
};
