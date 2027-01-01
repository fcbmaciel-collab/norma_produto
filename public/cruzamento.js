// Cruzamento da Programação de Entregas com o CadastroLogistico.
// Módulo puro: não altera os registros importados e preserva a ordem da origem.
(function (globalScope) {
  'use strict';

  function normalizarCodigo(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor).trim(); // não converte para número: preserva zeros à esquerda
  }

  function cruzarProdutos(programacao, cadastro) {
    const indice = new Map();
    const duplicidades = [];
    (cadastro || []).forEach((registro, posicao) => {
      const codigo = normalizarCodigo(registro.seqproduto);
      if (!codigo) return;
      if (indice.has(codigo)) {
        duplicidades.push({ codigo, primeiroRegistro: indice.get(codigo).registro, registro: posicao + 1 });
        return; // primeira ocorrência preservada, duplicidade explicitamente relatada
      }
      indice.set(codigo, { dados: registro, registro: posicao + 1 });
    });

    const codigosProgramacao = new Set();
    const produtos = [];
    (programacao || []).forEach((origem, posicao) => {
      const codigo = normalizarCodigo(origem.codigo);
      // COD PRODUTO é a identidade única. Preserva a primeira ocorrência,
      // mesmo quando a SENHA das ocorrências seguintes for diferente.
      if (codigo && codigosProgramacao.has(codigo)) return;
      if (codigo) codigosProgramacao.add(codigo);
      const codigo = normalizarCodigo(origem.codigo);
      const encontrado = codigo ? indice.get(codigo) : null;
      if (!encontrado) {
        produtos.push({
          codigo: origem.codigo == null ? '' : String(origem.codigo),
          descricao: 'Item não encontrado', senha: String(origem.senha ?? ''), norma: '', altura: '', largura: '', profundidade: '', peso: '',
          carga: origem.carga || '', descricaoFornecedor: origem.descricaoFornecedor || '',
          dataFabricacao: '', dataValidade: '', dataRecebimento: origem.dataRecebimento || '', encontrado: false,
          registroProgramacao: posicao + 1,
        });
        return;
      }
      const d = encontrado.dados;
      const lastro = d.paletelastro;
      const alturaPalete = d.paletealtura;
      const norma = !String(lastro ?? '').trim() || !String(alturaPalete ?? '').trim() ||
        (String(lastro).trim() === '1' && String(alturaPalete).trim() === '1')
        ? 'Norma' : `${String(lastro).trim()} x ${String(alturaPalete).trim()}`;
      produtos.push({
        codigo: String(d.seqproduto), descricao: d.desccompleta || '', senha: String(origem.senha ?? ''), norma,
        altura: d.altura || '', largura: d.largura || '', profundidade: d.profund || '', peso: d.pesobruto || '',
        carga: origem.carga || '', descricaoFornecedor: origem.descricaoFornecedor || '',
        dataFabricacao: '', dataValidade: '', dataRecebimento: origem.dataRecebimento || '', encontrado: true,
        registroProgramacao: posicao + 1,
      });
    });
    return { produtos, duplicidades };
  }

  // Aceita vários critérios por coluna, separados por vírgula, ponto e vírgula,
  // barra vertical ou quebra de linha. Os critérios da mesma coluna são alternativas (OU).
  function separarCriteriosFiltro(valor) {
    return String(valor ?? '')
      .split(/[;,|\n\r]+/)
      .map((criterio) => criterio.trim().toLocaleLowerCase('pt-BR'))
      .filter(Boolean);
  }

  const api = { normalizarCodigo, cruzarProdutos, separarCriteriosFiltro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  globalScope.Cruzamento = api;
})(typeof window !== 'undefined' ? window : globalThis);
