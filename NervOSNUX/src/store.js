// Arquivo JSON usado como banco de dados simples.
// Grava num .tmp e renomeia: se o PC desligar no meio da gravacao, o arquivo antigo continua inteiro.
const fs = require('fs'), path = require('path');

const criarStore = (arquivo, padrao) => {
  const ler = () => {
    if (!fs.existsSync(arquivo)) return typeof padrao === 'function' ? padrao() : structuredClone(padrao);
    const txt = fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, '');   // BOM do Bloco de Notas
    try { return JSON.parse(txt); }
    catch (e) { throw new Error(`${path.basename(arquivo)} está corrompido (${e.message}). Corrija o arquivo ou restaure um backup.`); }
  };
  const gravar = dados => {
    const tmp = arquivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(dados, null, 2));
    try { fs.renameSync(tmp, arquivo); }
    catch { fs.writeFileSync(arquivo, JSON.stringify(dados, null, 2)); fs.rmSync(tmp, { force: true }); }   // antivirus segurando o arquivo
  };
  // le, deixa a funcao alterar e grava; retorna o que a funcao retornar
  const atualizar = fn => { const d = ler(), r = fn(d); gravar(d); return r; };
  return { ler, gravar, atualizar, existe: () => fs.existsSync(arquivo) };
};

module.exports = { criarStore };
