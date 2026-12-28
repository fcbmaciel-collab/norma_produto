// =============================================================
// tests/importacao.test.js — Testes do módulo de importação
// Executar: node --test tests/   (ou: npm test)
// Usa apenas recursos nativos do Node (node:test, node:assert).
// =============================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { decodificar, dividirLinha, detectarDelimitador, parseArquivo, CP850_ALTO } =
  require('../public/importacao.js');

const encoder = new TextEncoder();
const utf8 = (s) => encoder.encode(s);

// Constrói bytes CP850 a partir de um texto, usando a tabela inversa
function paraCP850(texto) {
  const reversa = new Map();
  CP850_ALTO.forEach((cp, i) => {
    if (!reversa.has(cp)) reversa.set(cp, 0x80 + i);
  });
  const bytes = [];
  for (const ch of texto) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) {
      bytes.push(cp);
    } else {
      const b = reversa.get(cp);
      bytes.push(b === undefined ? 0x3f : b);
    }
  }
  return Uint8Array.from(bytes);
}

// ---------- 1. Cabeçalho SEQPRODUTO ----------
test('1. reconhece cabeçalho SEQPRODUTO e usa a coluna correta', () => {
  const dados = utf8('SEQPRODUTO;NORMA;DESCRICAO_1\n123;RB-01;Parafuso\n456;;Porca\n');
  const r = parseArquivo(dados, 'teste.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.idxIdentificador, 0);
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'SEQPRODUTO');
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.strictEqual(r.relatorio.codificacao, 'UTF-8');
});

// ---------- 2. Cabeçalho CODIGO (caso do CadastroLogistico.txt) ----------
test('2. reconhece cabeçalho CODIGO e NÃO usa RUA como identificador', () => {
  const dados = utf8('RUA;ENDEREÇO;CODIGO;DESCRIÇÃO;NORMA\n001;Rua A;1114876;Alimento;30 x 6\n002;Rua B;2222222;Amaciante;12 x 3\n');
  const r = parseArquivo(dados, 'CadastroLogistico.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.idxIdentificador, 2); // CODIGO, não RUA (coluna 0)
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'CODIGO');
  assert.strictEqual(r.relatorio.registrosValidos, 2);
});

// ---------- 3. Delimitado por tabulação ----------
test('3. detecta delimitador tabulação', () => {
  const dados = utf8('SEQPRODUTO\tNORMA\n123\tRB-01\n');
  const r = parseArquivo(dados, 'tabs.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Tabulação');
  assert.strictEqual(r.linhas[0][0], '123');
  assert.strictEqual(r.linhas[0][1], 'RB-01');
});

// ---------- 4. Delimitado por ponto e vírgula ----------
test('4. detecta delimitador ponto e vírgula', () => {
  const dados = utf8('SEQPRODUTO;NORMA;DESC\n123;RB-01;Parafuso\n');
  const r = parseArquivo(dados, 'semi.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.linhas[0].length, 3);
});

// ---------- 5. Campos contendo vírgulas ----------
test('5. campos com vírgulas (decimais) não são divididos incorretamente', () => {
  // Arquivo tabulado com vírgulas decimais dentro dos campos
  const dados = utf8('SEQPRODUTO;M3;NORMA\n123;0,6138;30 x 6\n456;3,05136;12 x 3\n');
  const r = parseArquivo(dados, 'decimais.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.linhas[0][1], '0,6138'); // vírgula decimal preservada
  assert.strictEqual(r.linhas[0].length, 3);

  // Arquivo puramente delimitado por vírgulas
  const dados2 = utf8('SEQPRODUTO,DESCRICAO\n123,Parafuso grande\n456,Porca pequena\n');
  const r2 = parseArquivo(dados2, 'virgulas.txt');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.relatorio.delimitador, 'Vírgula');
  assert.strictEqual(r2.linhas[0].length, 2);
});

// ---------- 6. Campos entre aspas ----------
test('6. campos entre aspas com o delimitador interno não são divididos', () => {
  const dados = utf8('SEQPRODUTO;OBS;NORMA\n123;"30;40;50";RB-01\n');
  const r = parseArquivo(dados, 'aspas.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.linhas[0].length, 3);
  assert.strictEqual(r.linhas[0][1], '30;40;50'); // aspas removidas, conteúdo íntegro
});

// ---------- 7. Arquivo UTF-8 ----------
test('7. detecta UTF-8 e preserva acentos', () => {
  const dados = utf8('SEQPRODUTO;DESCRICAO\n123;Açãoção ção ãõéíóú\n');
  const r = parseArquivo(dados, 'utf8.txt');
  assert.strictEqual(r.ok, true);
  assert.match(r.relatorio.codificacao, /^UTF-8/);
  assert.strictEqual(r.linhas[0][1], 'Açãoção ção ãõéíóú');
});

// ---------- 8. Codificação legada (CP850 e Windows-1252) ----------
test('8a. detecta CP850 e preserva acentuação correta', () => {
  const texto = 'RUA;ENDEREÇO;CODIGO;DESCRIÇÃO;NORMA\n001;Endereço;1114876;Ação ção ãõ;30 x 6\n';
  const dados = paraCP850(texto);
  // sanity: os bytes não são UTF-8 válido
  assert.throws(() => new TextDecoder('utf-8', { fatal: true }).decode(dados));
  const r = parseArquivo(dados, 'legado.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.codificacao, 'CP850');
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'CODIGO');
  assert.match(r.linhas[0][1], /Endereço/);
  assert.match(r.linhas[0][3], /Ação ção ãõ/);
});

test('8b. detecta Windows-1252 quando o conteúdo indica 1252', () => {
  // Texto com acentos minúsculos típicos de CP1252 (ç=E7, ã=E3)
  const texto = 'RUA;ENDEREÇO;CODIGO;DESCRIÇÃO;NORMA\n001;endereço;1114876;ação ção ãõ;30 x 6\n';
  const reversa = new Map();
  CP850_ALTO.forEach((cp, i) => { if (!reversa.has(cp)) reversa.set(cp, 0x80 + i); });
  // bytes CP1252: ç=0xE7, ã=0xE3, õ=0xF5, é=0xE9, ó=0xF3, ú=0xFA, à=0xE0
  const mapa1252 = { 'ç': 0xE7, 'Ç': 0xC7, 'ã': 0xE3, 'Õ': 0xD5, 'é': 0xE9, 'ó': 0xF3, 'ú': 0xFA, 'à': 0xE0, 'õ': 0xF5 };
  const dados = Uint8Array.from([...texto].map((ch) => {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) return cp;
    return mapa1252[ch] !== undefined ? mapa1252[ch] : 0x3f;
  }));
  const r = parseArquivo(dados, '1252.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.codificacao, 'Windows-1252');
  assert.match(r.linhas[0][3], /ação ção ãõ/);
});

test('8c. valida o arquivo real CadastroLogistico.txt (se disponível)', () => {
  const caminhos = [
    process.env.CADASTRO_LOGISTICO,
    'C:/Users/Maciel/Desktop/CadastroLogistico.txt',
  ].filter(Boolean);
  const caminho = caminhos.find((c) => fs.existsSync(c));
  if (!caminho) {
    console.log('  (arquivo real CadastroLogistico.txt não encontrado — teste 8c ignorado)');
    return;
  }
  const dados = new Uint8Array(fs.readFileSync(caminho));
  const r = parseArquivo(dados, path.basename(caminho));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.codificacao, 'CP850');
  assert.strictEqual(r.relatorio.delimitador, 'Tabulação');
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'CODIGO');
  assert.strictEqual(r.relatorio.registrosValidos, 3275);
  assert.strictEqual(r.relatorio.codigosDuplicados, 0);
  assert.strictEqual(r.relatorio.registrosRejeitados, 0);
  // a coluna RUA (43 valores distintos) NÃO é mais a identificador
  assert.notStrictEqual(r.idxIdentificador, 0);
});

// ---------- 9. Códigos duplicados ----------
test('9. conta códigos duplicados sem descartar o primeiro', () => {
  const dados = utf8('SEQPRODUTO;NORMA\n123;A\n123;B\n123;C\n456;D\n');
  const r = parseArquivo(dados, 'dup.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.strictEqual(r.relatorio.codigosDuplicados, 2);
});

// ---------- 10. Cabeçalho não reconhecido ----------
test('10. cabeçalho não reconhecido gera mensagem explicativa', () => {
  const dados = utf8('COLUNA_A;COLUNA_B;COLUNA_C\n1;2;3\n');
  const r = parseArquivo(dados, 'estranho.txt');
  assert.strictEqual(r.ok, false);
  assert.match(r.erro, /SEQPRODUTO.*CODIGO/s);
  assert.strictEqual(r.idxIdentificador, -1);
});

// ---------- 11. Arquivo vazio ----------
test('11. arquivo vazio é reportado, não quebra', () => {
  for (const conteudo of ['', '\n', '\r\n\r\n', '   \n  \n']) {
    const r = parseArquivo(utf8(conteudo), 'vazio.txt');
    assert.strictEqual(r.ok, false);
    assert.match(r.erro, /vazio/i);
  }
});

// ---------- 12. Linhas incompletas ----------
test('12. linhas incompletas são contadas e reportadas sem perder as válidas', () => {
  const dados = utf8('SEQPRODUTO;NORMA;DESC\n123;A;Completa\n456;B\n78;;C\n');
  const r = parseArquivo(dados, 'incompleto.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula'); // tab não engana mais a detecção
  assert.strictEqual(r.relatorio.linhasCamposDivergentes, 1); // linha 456 com 2 campos
  assert.strictEqual(r.relatorio.registrosValidos, 3); // 123, 456 e 78 têm identificador
  assert.strictEqual(r.relatorio.registrosRejeitados, 0);
});

// ---------- bônus: dividirLinha e detectarDelimitador diretos ----------
test('13. dividirLinha protege delimitador entre aspas e trata aspas duplicadas', () => {
  // aspas agrupam: a vírgula interna não divide campo quando o delimitador é ';'
  assert.deepStrictEqual(dividirLinha('a;"b,c";d', ';'), ['a', 'b,c', 'd']);
  // aspa duplicada dentro de campo entre aspas vira aspa literal
  assert.deepStrictEqual(dividirLinha('"b""c",d', ','), ['b"c', 'd']);
  // tabulação continua sendo detectada
  assert.strictEqual(detectarDelimitador('a\tb\tc\n1\t2\t3\n'), '\t');
});