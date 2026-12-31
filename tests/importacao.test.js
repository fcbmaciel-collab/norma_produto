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

const { decodificar, dividirLinha, dividirRegistros, detectarDelimitador, previaAmostra, parseArquivo, motivoAspasInvalidas, CP850_ALTO } =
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

// Arquivo real do usuário, se disponível no ambiente. Quando não existe,
// o teste 8c aparece explicitamente como "skipped" na saída do node:test
// (NUNCA como aprovado — a saída distingue executado/aprovado/não executado).
const CAMINHO_REAL = [
  process.env.CADASTRO_LOGISTICO,
  'C:/Users/Maciel/Desktop/CadastroLogistico.txt',
].filter(Boolean).find((c) => fs.existsSync(c));

test('8c. valida o arquivo real CadastroLogistico.txt', { skip: CAMINHO_REAL ? false : 'arquivo real não encontrado — teste NÃO executado' }, () => {
  console.log(`  8c: EXECUTADO com arquivo real: ${CAMINHO_REAL}`);
  const dados = new Uint8Array(fs.readFileSync(CAMINHO_REAL));
  const r = parseArquivo(dados, path.basename(CAMINHO_REAL));
  assert.strictEqual(r.ok, true);
  // Estado atual do arquivo real (re-exportado pelo usuário em 28/12/2026):
  // UTF-8 com BOM, delimitado por ponto e vírgula. Se o arquivo for exportado
  // em outro formato, este teste deve ser revisado — não "aprovar" às cegas.
  assert.strictEqual(r.relatorio.codificacao, 'UTF-8 (BOM)');
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'CODIGO');
  assert.strictEqual(r.relatorio.registrosValidos, 3275);
  assert.strictEqual(r.relatorio.codigosDuplicados, 0);
  assert.strictEqual(r.relatorio.registrosRejeitados, 0);
  // a coluna RUA (43 valores distintos) NÃO é a identificador
  assert.notStrictEqual(r.idxIdentificador, 0);
  console.log('  8c: APROVADO (3275 registros válidos, 0 rejeitados, 0 duplicados, UTF-8 BOM, ";", identificador CODIGO)');
});

// ---------- 9. Códigos duplicados ----------
test('9. duplicados: 1º registro preservado, contados e listados no relatório', () => {
  const dados = utf8('SEQPRODUTO;NORMA\n123;A\n123;B\n123;C\n456;D\n');
  const r = parseArquivo(dados, 'dup.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.strictEqual(r.relatorio.codigosDuplicados, 2);
  // apenas as linhas com PRIMEIRO registro de cada código são devolvidas
  assert.strictEqual(r.linhas.length, 2);
  assert.strictEqual(r.linhas[0][1], 'A'); // 1º registro preservado (não sobrescrito pelo último)
  assert.strictEqual(r.linhas[1][0], '456');
  // códigos duplicados aparecem no relatório
  assert.deepStrictEqual(r.relatorio.codigosDuplicadosLista.map((d) => d.codigo), ['123', '123']);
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

// ---------- 14. Seleção manual de codificação ----------
test('14. seleção manual de codificação tem prioridade e erro é claro', () => {
  const texto = 'SEQPRODUTO;NORMA\n123;Ação ção ãõ\n';
  const dados850 = paraCP850(texto);

  // automático detecta CP850
  const auto = parseArquivo(dados850, 'a.txt');
  assert.strictEqual(auto.relatorio.codificacao, 'CP850');

  // manual força CP850 e marca no relatório
  const r = parseArquivo(dados850, 'a.txt', { codificacao: 'CP850' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.codificacao, 'CP850 (seleção manual)');
  assert.strictEqual(r.linhas[0][1], 'Ação ção ãõ');

  // manual Windows-1252 também funciona
  const r1252 = parseArquivo(dados850, 'a.txt', { codificacao: 'WINDOWS-1252' });
  assert.strictEqual(r1252.ok, true);
  assert.strictEqual(r1252.relatorio.codificacao, 'Windows-1252 (seleção manual)');

  // forçar UTF-8 em arquivo que não é UTF-8 → erro claro, sem inventar codificação
  const erro = parseArquivo(dados850, 'a.txt', { codificacao: 'UTF-8' });
  assert.strictEqual(erro.ok, false);
  assert.match(erro.erro, /codificação/i);

  // codificação desconhecida → erro claro
  const desconhecida = parseArquivo(dados850, 'a.txt', { codificacao: 'latin2' });
  assert.strictEqual(desconhecida.ok, false);
  assert.match(desconhecida.erro, /desconhecida/i);
});

// ---------- 15. UTF-16 com BOM (exportação do Excel) ----------
test('15. detecta UTF-16 LE com BOM (formato "Texto Unicode" do Excel)', () => {
  const texto = 'SEQPRODUTO;NORMA;DESCRICAO_1\n123;Ação;Produto ção ãõ\n456;\n';
  const bytes = [0xFF, 0xFE]; // BOM UTF-16 LE
  for (const ch of texto) {
    const cp = ch.codePointAt(0);
    bytes.push(cp & 0xFF, (cp >> 8) & 0xFF);
  }
  const r = parseArquivo(Uint8Array.from(bytes), 'excel.txt');
  assert.strictEqual(r.ok, true);
  assert.match(r.relatorio.codificacao, /UTF-16/);
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'SEQPRODUTO');
  assert.strictEqual(r.linhas[0][1], 'Ação');
  assert.strictEqual(r.linhas[0][2], 'Produto ção ãõ');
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

// ---------- 16. Compatibilidade CSV/TXT (mesmo mecanismo) ----------
test('16a. CSV separado por ponto e vírgula', () => {
  const r = parseArquivo(utf8('SEQPRODUTO;DESCRICAO_1;NORMA\n1;Parafuso;AB\n2;Porca;\n'), 'a.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.strictEqual(r.linhas[0][1], 'Parafuso');
  assert.strictEqual(r.linhas[1][1], 'Porca');
});

test('16b. CSV separado por vírgula', () => {
  const r = parseArquivo(utf8('CODIGO,NORMA\n7,A\n8,\n'), 'b.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Vírgula');
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'CODIGO');
  assert.strictEqual(r.relatorio.registrosValidos, 2);
});

test('16c. CSV com campos entre aspas contendo vírgula E ponto e vírgula', () => {
  const r = parseArquivo(utf8('SEQPRODUTO;NORMA;DESCRICAO_1\n9;RB-02;"Calça, jeans; azul"\n'), 'c.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.linhas[0][2], 'Calça, jeans; azul');
  assert.strictEqual(r.linhas[0][1], 'RB-02');
});

test('16d. campo com quebra de linha entre aspas (registro CSV multilinha) e CRLF', () => {
  const texto = 'SEQPRODUTO;NORMA;DESCRICAO_1\n1;A;"Primeira linha\nsegunda linha"\n2;B;Simples\n';
  const r = parseArquivo(utf8(texto), 'd.csv');
  assert.strictEqual(r.ok, true);
  // contam como REGISTROS lógicos, não como linhas físicas
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.strictEqual(r.linhas.length, 2);
  assert.strictEqual(r.linhas[0][2], 'Primeira linha\nsegunda linha');
  assert.strictEqual(r.linhas[1][2], 'Simples');
  // CRLF também é normalizado como quebra de registro
  const r2 = parseArquivo(utf8('SEQPRODUTO;NORMA\r\n3;C\r\n'), 'e.csv');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.linhas.length, 1);
  assert.strictEqual(r2.linhas[0][0], '3');
});

test('16e. dividirRegistros mantém quebras dentro de aspas e separa fora delas', () => {
  const regs = dividirRegistros('a;"x\ny";b\nc;;d\n');
  // contrato: divisão fiel — a quebra final gera um registro vazio residual
  // (o chamador, parseArquivo, filtra registros vazios)
  assert.strictEqual(regs.length, 3);
  assert.ok(regs[0].includes('\n')); // quebra interna preservada no registro
  assert.strictEqual(regs[0].trim(), 'a;"x\ny";b');
  assert.strictEqual(regs[1].trim(), 'c;;d');
  assert.strictEqual(regs[2], '');
});

test('16f. CSV exportado pelo Excel (UTF-16 LE BOM, ";", campos entre aspas)', () => {
  const texto = 'SEQPRODUTO;NORMA;DESCRICAO_1\n5;A;"Produto, com; dois delimitadores"\n';
  const bytes = [0xFF, 0xFE]; // BOM UTF-16 LE
  for (const ch of texto) {
    const cp = ch.codePointAt(0);
    bytes.push(cp & 0xFF, (cp >> 8) & 0xFF);
  }
  const r = parseArquivo(Uint8Array.from(bytes), 'excel.csv');
  assert.strictEqual(r.ok, true);
  assert.match(r.relatorio.codificacao, /UTF-16LE/);
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.linhas[0][2], 'Produto, com; dois delimitadores');
});

test('16g. TXT separado por tabulação continua funcionando (regressão)', () => {
  const r = parseArquivo(utf8('SEQPRODUTO\tNORMA\n11\tX\n12\t\n'), 'f.txt');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.delimitador, 'Tabulação');
  assert.strictEqual(r.relatorio.registrosValidos, 2);
});

// ---------- 17. Prévia da codificação (amostra controlada) ----------
test('17. previaAmostra: trunca, remove controles e preserva payload como texto puro', () => {
  // truncamento determinístico
  const t = previaAmostra('a'.repeat(500), 100);
  assert.strictEqual(t.length, 101); // 100 caracteres + reticências
  assert.ok(t.endsWith('…'));
  // controles (NUL, ESC, TAB) removidos — não podem chegar à DOM
  const limpo = previaAmostra('Ação\u0000\u001B[31mç\tão', 160);
  assert.ok(!/[\u0000-\u001F\u007F]/.test(limpo));
  assert.ok(limpo.includes('Ação'));
  // payload XSS permanece como TEXTO literal (a defesa final na UI é textContent)
  const xss = previaAmostra('<script>alert(1)</script> Ação', 160);
  assert.strictEqual(xss, '<script>alert(1)</script> Ação');
  // vazios
  assert.strictEqual(previaAmostra('', 160), '(sem conteúdo legível)');
  assert.strictEqual(previaAmostra(null, 160), '(sem conteúdo legível)');
});

// ---------- 18. Rejeição segura de aspas malformadas ----------
test('18a. aspas abertas sem fechamento: registro REJEITADO, válidos preservados, sem dupla contagem', () => {
  // A aspa sem fechamento absorve o restante do arquivo (contrato de dividirRegistros):
  // as linhas 3 e 4 viram UM único registro lógico, que é rejeitado — e as linhas
  // absorvidas NÃO são tratadas como produtos independentes.
  const texto = 'SEQPRODUTO;NORMA;OBS\n1;RB-01;OK\n2;"abc sem fechamento\n3;def\n';
  const r = parseArquivo(texto, 'malformado.csv');
  assert.strictEqual(r.ok, true); // cabeçalho reconhecido e válido preservado
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 1);
  assert.match(r.relatorio.exemplosMalformadosAspas[0].motivo, /não fechadas/i);
  // O motivo informa que o restante do arquivo foi absorvido pela aspa aberta
  assert.match(r.relatorio.exemplosMalformadosAspas[0].motivo, /absorvido/i);
  assert.strictEqual(r.relatorio.exemplosMalformadosAspas[0].registro, 3);
  // Sem dupla contagem: o malformado não aparece em registrosRejeitados nem em validos
  assert.strictEqual(r.relatorio.registrosRejeitados, 0);
  assert.strictEqual(r.relatorio.registrosValidos, 1);
  // O registro malformado NÃO entra em linhas (não alimenta os mapas da aplicação)
  const codigos = r.linhas.map((c) => c[0]);
  assert.deepStrictEqual(codigos, ['1']);
  // O registro válido anterior continua preservado com seus dados
  assert.ok(r.linhas.some((c) => c[0] === '1' && c[1] === 'RB-01'));
  // As linhas absorvidas pela aspa aberta não viram produtos independentes
  assert.ok(!codigos.includes('3'), 'linha absorvida não aparece como produto');
});

test('18b. aspas escapadas ("") em campo entre aspas: valor literal preservado, nada marcado', () => {
  const r = parseArquivo('SEQPRODUTO;NORMA;OBS\n1;"diz ""olá""";OK\n', 'escapadas.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 0);
  assert.strictEqual(r.linhas[0][1], 'diz "olá"');
  // validação direta do diagnóstico
  assert.strictEqual(motivoAspasInvalidas('1;"diz ""x""";OK', ';'), null);
});

test('18c. caracteres indevidos após o fechamento de campo entre aspas são rejeitados', () => {
  // Estrutura incompatível com CSV válido: conteúdo depois da aspa de fechamento.
  const r = parseArquivo('SEQPRODUTO;NORMA;OBS\n10;"abc"def;X\n20;B;z\n', 'pos-fechamento.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 1);
  assert.match(r.relatorio.exemplosMalformadosAspas[0].motivo, /após o fechamento/i);
  // O malformado é rejeitado (não entra em linhas); o válido permanece
  const codigos = r.linhas.map((c) => c[0]);
  assert.deepStrictEqual(codigos, ['20']);
  assert.strictEqual(r.relatorio.registrosValidos, 1);
  assert.strictEqual(r.relatorio.registrosRejeitados, 0); // sem dupla contagem
  // validação direta do diagnóstico
  assert.match(motivoAspasInvalidas('10;"abc"def;X', ';'), /após o fechamento/);
  // espaço após o fechamento é permitido (não é conteúdo indevido)
  assert.strictEqual(motivoAspasInvalidas('10;"abc" ;X', ';'), null);
});

test('19. aspas em posição inválida (conteúdo antes da aspa no campo) são REJEITADAS', () => {
  // Aspas balanceadas, porém em posição inválida (meio do campo): o registro é
  // rejeitado e os demais registros do arquivo permanecem.
  const r = parseArquivo('SEQPRODUTO;NORMA\n1;AB"CD";X\n2;OK\n', 'aspas-soltas.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 1);
  assert.match(r.relatorio.exemplosMalformadosAspas[0].motivo, /posição inválida/i);
  assert.strictEqual(r.relatorio.exemplosMalformadosAspas[0].registro, 2);
  // O malformado NÃO entra em linhas (não alimenta os mapas); o válido permanece
  const codigos = r.linhas.map((c) => c[0]);
  assert.deepStrictEqual(codigos, ['2']);
  assert.strictEqual(r.relatorio.registrosValidos, 1);
  assert.strictEqual(r.relatorio.registrosRejeitados, 0); // sem dupla contagem
  // validação direta do diagnóstico
  assert.match(motivoAspasInvalidas('20;AB"CD', ';'), /posição inválida/);
  assert.match(motivoAspasInvalidas('20;"y', ';'), /não fechadas/);
  assert.strictEqual(motivoAspasInvalidas('10;A;x', ';'), null);
});

test('20. CSV malformado entre válidos: apenas o malformado é rejeitado, válidos permanecem', () => {
  const texto = 'SEQPRODUTO;NORMA;OBS\n10;A;x\n20;"y\n30;B;z\n';
  const r = parseArquivo(texto, 'misto.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 1);
  // A aspa aberta absorve as linhas seguintes até o fim do arquivo (divisão fiel
  // aos bytes) e esse registro é REJEITADO — as linhas absorvidas não viram produtos.
  // O malformado é contado UMA única vez (não duplica em divergentes/rejeitados).
  assert.strictEqual(r.relatorio.linhasCamposDivergentes, 0);
  const codigos = r.linhas.map((c) => c[0]);
  assert.deepStrictEqual(codigos, ['10']);
  assert.ok(!codigos.includes('20'), 'registro que abriu a aspa é rejeitado');
  assert.ok(!codigos.includes('30'), 'linha absorvida não vira produto');
  assert.strictEqual(r.relatorio.registrosValidos, 1);
  assert.strictEqual(r.relatorio.registrosRejeitados, 0); // sem dupla contagem
});

// ---------- 21. Validação estrita após fechamento de campo ----------
test('21a. nova aspa após fechamento, mesmo após espaços, é rejeitada', () => {
  assert.match(motivoAspasInvalidas('1;"abc" "def";X', ';'), /aspa.*após o fechamento/i);
  const r = parseArquivo('SEQPRODUTO;NORMA\n1;"abc" "def"\n2;OK\n', 'aspas-pos-fechamento.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.registrosMalformadosAspas, 1);
  assert.deepStrictEqual(r.linhas.map((c) => c[0]), ['2']);
});

test('21b. espaços após fechamento antes de delimitador ou fim continuam permitidos', () => {
  assert.strictEqual(motivoAspasInvalidas('1;"abc" ;X', ';'), null);
  assert.strictEqual(motivoAspasInvalidas('1;"abc"   ', ';'), null);
});

// ---------- 22. Cabeçalho estruturalmente inválido ----------
test('22. cabeçalho com aspas inválidas é rejeitado antes de reconhecer colunas', () => {
  const r = parseArquivo('SEQPRODUTO";NORMA\n1;OK\n', 'cabecalho-malformado.csv');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.relatorio.cabecalhoMalformadoAspas, true);
  assert.match(r.erro, /Cabeçalho inválido/i);
  assert.deepStrictEqual(r.linhas, []);
});

// ---------- 23. UTF-16 fatal ----------
test('23a. UTF-16LE com byte final incompleto é rejeitado', () => {
  assert.throws(() => decodificar(Uint8Array.from([0x41]), 'UTF-16LE'), /não corresponde/i);
});

test('23b. UTF-16BE com byte final incompleto é rejeitado', () => {
  assert.throws(() => decodificar(Uint8Array.from([0x00]), 'UTF-16BE'), /não corresponde/i);
});

test('23c. UTF-16LE/BE válidos continuam decodificando corretamente', () => {
  const texto = 'SEQPRODUTO;DESCRIÇÃO\n7;Ação\n';
  const le = []; const be = [];
  for (const ch of texto) { const cp = ch.codePointAt(0); le.push(cp & 255, cp >> 8); be.push(cp >> 8, cp & 255); }
  assert.strictEqual(decodificar(Uint8Array.from([0xFF, 0xFE, ...le])) .texto, texto);
  assert.strictEqual(decodificar(Uint8Array.from([0xFE, 0xFF, ...be])) .texto, texto);
});


// ---------- 24. Cabeçalho após título e linhas de preenchimento ----------
test('24. localiza cabeçalho após título e linhas vazias/de delimitadores', () => {
  const texto = 'PROGRAMAÇÃO DE AGENDAS;;;;;;;;\n;;;;;;;;\n;;;;;;;;\n;;;;;;;;\n;;;;;;;;\nLOJA;BOX;COD. PRODUTO;DESCRIÇÃO\n23;23;1150512;Produto A\n23;23;1366546;Produto B\n';
  const r = parseArquivo(utf8(texto), 'Programacao.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'COD. PRODUTO');
  assert.strictEqual(r.relatorio.linhaCabecalho, 6);
  assert.strictEqual(r.relatorio.registrosValidos, 2);
  assert.deepStrictEqual(r.linhas.map((x) => x[2]), ['1150512', '1366546']);
});

test('25. normaliza pontuação, espaços e acentos no nome do identificador', () => {
  const r = parseArquivo(utf8('TÍTULO;;;;;;;;\nLOJA;CÓD. PRODUTO;DESCRIÇÃO\n23;12345;Produto\n'), 'normalizado.csv');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.idxIdentificador, 1);
  assert.strictEqual(r.relatorio.registrosValidos, 1);
});

test('26. não reconhece cabeçalho inexistente nas primeiras 20 linhas', () => {
  const r = parseArquivo(utf8('TÍTULO;;;;;;;;\nCOLUNA_A;COLUNA_B\n1;2\n'), 'sem-cabecalho.csv');
  assert.strictEqual(r.ok, false);
  assert.match(r.erro, /primeiras 20 linhas/i);
});

const PROGRAMACAO_ENTREGAS = process.env.PROGRAMACAO_ENTREGAS;
test('27. valida o arquivo real Programação de Entregas.csv', { skip: PROGRAMACAO_ENTREGAS && fs.existsSync(PROGRAMACAO_ENTREGAS) ? false : 'arquivo real não informado — teste NÃO executado' }, () => {
  console.log(`  27: EXECUTADO com arquivo real: ${PROGRAMACAO_ENTREGAS}`);
  const dados = new Uint8Array(fs.readFileSync(PROGRAMACAO_ENTREGAS));
  const r = parseArquivo(dados, path.basename(PROGRAMACAO_ENTREGAS));
  assert.strictEqual(r.ok, true, r.erro);
  assert.strictEqual(r.relatorio.codificacao, 'UTF-8 (BOM)');
  assert.strictEqual(r.relatorio.delimitador, 'Ponto e vírgula');
  assert.strictEqual(r.relatorio.linhaCabecalho, 6);
  assert.strictEqual(r.cabecalho.length, 38);
  assert.strictEqual(r.relatorio.colunaIdentificadora, 'COD. PRODUTO');
  assert.strictEqual(r.relatorio.linhasDados, 11335);
  assert.strictEqual(r.relatorio.registrosValidos, 3236);
  assert.strictEqual(r.relatorio.registrosRejeitados, 92);
  assert.strictEqual(r.relatorio.codigosDuplicados, 8007);
  assert.strictEqual(r.linhas.every((linha) => linha.length === 38), true);
});
