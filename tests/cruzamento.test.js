const test = require('node:test');
const assert = require('node:assert/strict');
const { cruzarProdutos } = require('../public/cruzamento.js');

function item(codigo, extras = {}) {
  return { codigo, carga: 'C1', descricaoFornecedor: 'Fornecedor', ...extras };
}
function cadastro(codigo, extras = {}) {
  return { seqproduto: codigo, desccompleta: 'Produto', paletelastro: '2', paletealtura: '5', altura: '10', largura: '20', profund: '30', pesobruto: '4,5', ...extras };
}

test('produto encontrado: mapeia todos os sete campos', () => {
  const r = cruzarProdutos([item('123')], [cadastro('123')]).produtos[0];
  assert.deepEqual([r.codigo, r.descricao, r.norma, r.altura, r.largura, r.profundidade, r.peso], ['123','Produto','2 x 5','10','20','30','4,5']);
});
test('preserva a SENHA da programação como texto, inclusive zeros à esquerda', () => {
  const r = cruzarProdutos([item('123', { senha: '000847' })], [cadastro('123')]).produtos[0];
  assert.equal(r.senha, '000847');
});

test('deduplica COD PRODUTO independentemente da SENHA e preserva a primeira ocorrência', () => {
  const r = cruzarProdutos([
    item('404', { senha: '0001' }),
    item('123', { senha: '0002', carga: 'C1' }),
    item('123', { senha: '9999', carga: 'C2' }),
    item('456', { senha: '0003' }),
  ], [cadastro('123')]).produtos;
  assert.deepEqual(r.map((p) => p.codigo), ['404', '123', '456']);
  assert.deepEqual(r.map((p) => p.senha), ['0001', '0002', '0003']);
  assert.equal(r[1].carga, 'C1');
});

test('norma especial quando lastro e altura do palete são 1', () => {
  assert.equal(cruzarProdutos([item('1')], [cadastro('1',{paletelastro:'1',paletealtura:'1'})]).produtos[0].norma, 'Norma');
});
test('norma especial quando PALETELASTRO está vazio', () => {
  assert.equal(cruzarProdutos([item('1')], [cadastro('1',{paletelastro:''})]).produtos[0].norma, 'Norma');
});
test('norma especial quando PALETEALTURA está vazio', () => {
  assert.equal(cruzarProdutos([item('1')], [cadastro('1',{paletealtura:' '})]).produtos[0].norma, 'Norma');
});
test('campo dimensional vazio não altera outros campos', () => {
  const r = cruzarProdutos([item('1')], [cadastro('1',{altura:''})]).produtos[0];
  assert.equal(r.altura, ''); assert.equal(r.descricao, 'Produto'); assert.equal(r.peso, '4,5');
});
test('produto não encontrado informa Item não encontrado e deixa demais campos vazios', () => {
  const r = cruzarProdutos([item('404')], []).produtos[0];
  assert.equal(r.descricao, 'Item não encontrado');
  assert.deepEqual([r.norma,r.altura,r.largura,r.profundidade,r.peso], ['','','','','']);
});
test('remove espaços extras antes e depois do código', () => {
  assert.equal(cruzarProdutos([item(' 123 ')], [cadastro('123')]).produtos[0].encontrado, true);
});
test('preserva zeros à esquerda', () => {
  assert.equal(cruzarProdutos([item('00123')], [cadastro('00123')]).produtos[0].encontrado, true);
  assert.equal(cruzarProdutos([item('00123')], [cadastro('123')]).produtos[0].encontrado, false);
});
test('compara número e texto sem conversão numérica', () => {
  assert.equal(cruzarProdutos([item(123)], [cadastro('123')]).produtos[0].encontrado, true);
});
test('duplicidades são informadas e primeira ocorrência é preservada', () => {
  const r = cruzarProdutos([item('1')], [cadastro('1',{desccompleta:'Primeiro'}),cadastro('1',{desccompleta:'Segundo'})]);
  assert.equal(r.produtos[0].descricao, 'Primeiro'); assert.equal(r.duplicidades.length, 1);
});
test('preserva ordem original da programação', () => {
  const r = cruzarProdutos([item('2'),item('1')], [cadastro('1'),cadastro('2')]);
  assert.deepEqual(r.produtos.map(x=>x.codigo), ['2','1']);
});
test('preserva todos os produtos, inclusive não encontrados e código vazio', () => {
  const r = cruzarProdutos([item('1'),item('9'),item('')], [cadastro('1')]);
  assert.equal(r.produtos.length, 3); assert.equal(r.produtos[1].encontrado, false); assert.equal(r.produtos[2].encontrado, false);
});

test('importador mantém duplicidades e identificadores vazios quando solicitado', () => {
  const { parseArquivo } = require('../public/importacao.js');
  const texto = 'COD. PRODUTO;DESCRIÇÃO\n001;A\n001;B\n;Sem código\n';
  const r = parseArquivo(texto, 'programacao.csv', { preservarDuplicados: true, permitirIdentificadorVazio: true });
  assert.equal(r.ok, true);
  assert.equal(r.linhas.length, 3);
  assert.equal(r.relatorio.codigosDuplicados, 1);
  assert.equal(r.linhas[0][0], '001');
  assert.equal(r.linhas[2][0], '');
});

test('inclui as três colunas de data; fabricação e validade começam vazias e recebimento vem da agenda', () => {
  const r = cruzarProdutos([item('123', { dataRecebimento: '28/12/2026' })], [cadastro('123')]).produtos[0];
  assert.equal(r.dataFabricacao, '');
  assert.equal(r.dataValidade, '');
  assert.equal(r.dataRecebimento, '28/12/2026');
});

test('mantém as datas vazias quando o produto não é encontrado, exceto recebimento', () => {
  const r = cruzarProdutos([item('404', { dataRecebimento: '29/12/2026' })], []).produtos[0];
  assert.equal(r.dataFabricacao, '');
  assert.equal(r.dataValidade, '');
  assert.equal(r.dataRecebimento, '29/12/2026');
});


test('separa múltiplos critérios de filtro por vírgula, ponto e vírgula e barra vertical', () => {
  const { separarCriteriosFiltro } = require('../public/cruzamento.js');
  assert.deepEqual(separarCriteriosFiltro('10, 20; 30 | 40'), ['10', '20', '30', '40']);
});

test('remove critérios vazios e normaliza maiúsculas e espaços', () => {
  const { separarCriteriosFiltro } = require('../public/cruzamento.js');
  assert.deepEqual(separarCriteriosFiltro('  01/01/2026, ; 02/02/2026  '), ['01/01/2026', '02/02/2026']);
  assert.deepEqual(separarCriteriosFiltro('Produto A | PRODUTO B'), ['produto a', 'produto b']);
});
