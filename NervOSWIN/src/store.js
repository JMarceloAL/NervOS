// Arquivo JSON usado como banco de dados simples.
// Grava num .tmp e renomeia: se o PC desligar no meio da gravacao, o arquivo antigo continua inteiro.
// Guarda uma copia na memoria, conferida pela data e pelo tamanho do arquivo: ler a cada requisicao (ex.: o
// usuarios.json no login de cada pedido) nao le nem interpreta o arquivo de novo, e uma edicao feita por fora
// continua valendo. Cada ler() devolve uma copia propria (quem altera o resultado nao estraga a da memoria).
// opcoes.compacto: grava sem indentacao (arquivos grandes regravados com frequencia, ex.: historico)
const fs = require('fs'), path = require('path');

const criarStore = (arquivo, padrao, opcoes = {}) => {
  let cache = null;   // { mtime, tam, dados }
  const ler = () => {
    let st;
    try { st = fs.statSync(arquivo); } catch { st = null; }
    if (!st) return typeof padrao === 'function' ? padrao() : structuredClone(padrao);
    if (cache && cache.mtime === st.mtimeMs && cache.tam === st.size) return structuredClone(cache.dados);
    const txt = fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, '');   // BOM do Bloco de Notas
    let dados;
    try { dados = JSON.parse(txt); }
    catch (e) { throw new Error(`${path.basename(arquivo)} está corrompido (${e.message}). Corrija o arquivo ou restaure um backup.`); }
    cache = { mtime: st.mtimeMs, tam: st.size, dados };
    return structuredClone(dados);
  };
  const gravar = dados => {
    const tmp = arquivo + '.tmp', txt = opcoes.compacto ? JSON.stringify(dados) : JSON.stringify(dados, null, 2);
    cache = null;
    fs.writeFileSync(tmp, txt);
    try { fs.renameSync(tmp, arquivo); }
    catch { fs.writeFileSync(arquivo, txt); fs.rmSync(tmp, { force: true }); }   // antivirus segurando o arquivo
  };
  // le, deixa a funcao alterar e grava; retorna o que a funcao retornar
  const atualizar = fn => { const d = ler(), r = fn(d); gravar(d); return r; };
  return { ler, gravar, atualizar, existe: () => fs.existsSync(arquivo) };
};

module.exports = { criarStore };
