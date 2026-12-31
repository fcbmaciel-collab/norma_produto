const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArquivo } = require('../public/importacao.js');
const { cruzarProdutos } = require('../public/cruzamento.js');

const cadastroPath = process.env.CADASTRO_LOGISTICO_CSV;
const programacaoPath = process.env.PROGRAMACAO_ENTREGAS_CSV;
const disponiveis = cadastroPath && programacaoPath && fs.existsSync(cadastroPath) && fs.existsSync(programacaoPath);

test('cruzamento integrado com CadastroLogistico.csv e Programação de Entregas.csv', { skip: disponiveis ? false : 'arquivos reais não informados' }, () => {
  const ler = (arquivo, opcoes) => {
    const resultado = parseArquivo(new Uint8Array(fs.readFileSync(arquivo)), path.basename(arquivo), opcoes);
    assert.equal(resultado.ok, true, resultado.erro);
    return resultado;
  };
  const banco = ler(cadastroPath, { preservarDuplicados: true });
  const programacao = ler(programacaoPath, { preservarDuplicados: true, permitirIdentificadorVazio: true });
  const indice = (cabecalho, nome) => cabecalho.findIndex((c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '') === nome);
  const i = {
    desc: indice(banco.cabecalho, 'DESCCOMPLETA'), lastro: indice(banco.cabecalho, 'PALETELASTRO'),
    palete: indice(banco.cabecalho, 'PALETEALTURA'), altura: indice(banco.cabecalho, 'ALTURA'),
    largura: indice(banco.cabecalho, 'LARGURA'), profund: indice(banco.cabecalho, 'PROFUND'), peso: indice(banco.cabecalho, 'PESOBRUTO'),
  };
  for (const [nome, pos] of Object.entries(i)) assert.ok(pos >= 0, `coluna ausente no CadastroLogistico: ${nome}`);
  const cadastro = banco.linhas.map((c) => ({
    seqproduto: c[banco.idxIdentificador], desccompleta: c[i.desc], paletelastro: c[i.lastro], paletealtura: c[i.palete],
    altura: c[i.altura], largura: c[i.largura], profund: c[i.profund], pesobruto: c[i.peso],
  }));
  const idxDataAgenda = indice(programacao.cabecalho, 'DATADAAGENDA');
  assert.ok(idxDataAgenda >= 0, 'coluna DATA DA AGENDA ausente na Programação');
  const programacaoProdutos = programacao.linhas.map((c) => ({ codigo: c[programacao.idxIdentificador] || '', dataRecebimento: c[idxDataAgenda] || '' }));
  const resultado = cruzarProdutos(programacaoProdutos, cadastro);
  assert.equal(banco.linhas.length, 14115);
  assert.equal(programacao.linhas.length, 11335);
  assert.equal(resultado.produtos.length, programacao.linhas.length);
  assert.equal(resultado.produtos.filter((p) => p.encontrado).length + resultado.produtos.filter((p) => !p.encontrado).length, 11335);
  assert.equal(resultado.duplicidades.length, 0);
  assert.equal(resultado.produtos[0].dataRecebimento, programacao.linhas[0][idxDataAgenda] || '');
  assert.ok(resultado.produtos.every((p) => p.dataFabricacao === '' && p.dataValidade === ''));
  // Reimportação dos mesmos bytes produz os mesmos totais e a mesma ordem.
  const novamente = ler(programacaoPath, { preservarDuplicados: true, permitirIdentificadorVazio: true });
  assert.deepEqual(novamente.linhas, programacao.linhas);
});
