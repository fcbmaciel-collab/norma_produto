// =========================================================
// Módulo: Solicitações de alteração de norma (somente admin)
//
// Fluxo (definido pelo usuário em 26/12/2026):
//   1. O admin digita um código na caixa "Código do produto";
//   2. O código é buscado no banco de dados (CadastroLogistico.txt), na coluna
//      SEQPRODUTO — a busca usa window.buscarNoBanco(), exposto por
//      script.js quando o arquivo é carregado;
//   3. Se encontrado, a tabela da seção é carregada com os dados da
//      linha pesquisada:
//        COD PRODUTO  ← SEQPRODUTO
//        DESC PRODUTO  ← DESCCOMPLETA
//        NORMA         ← NORMA
//        ALTURA        ← ALTURA
//        LARGURA       ← LARGURA
//        PROFUNDIDADE  ← PROFUNDIDADE
//        PESO          ← PESO
//        DATA DE FABRICAÇÃO / DATA DE VALIDADE ← colunas do próprio arquivo
//      Se NÃO encontrado, informa que o arquivo pode estar incorreto;
//   4. O botão abaixo da tabela envia a solicitação para o servidor
//      (POST /api/solicitacoes), de forma que chegue à página do cliente.
//
// Modularidade: este arquivo é independente — não altera nenhuma função
// de script.js; consome apenas a API de busca global (buscarNoBanco /
// temBancoCarregado) e o evento "banco-carregado".
// =========================================================

(function () {
  'use strict';

  // ===== Referências de elementos (prefixo "sol" para evitar conflito) =====
  const solBusca = document.getElementById('solBusca');
  const infoSolicitacoes = document.getElementById('infoSolicitacoes');
  const corpoSolicitacoes = document.getElementById('corpoSolicitacoes');
  const btnSolEnviar = document.getElementById('btnSolEnviar');

  if (!solBusca || !corpoSolicitacoes || !btnSolEnviar) return; // página sem o módulo

  // Estado: produto encontrado pela busca (ou null)
  let produtoAtual = null;
  let temporizadorBusca = null;

  // ===== Busca por código =====
  function executarBusca() {
    const codigo = solBusca.value.trim();

    // Caixa vazia: limpa a tabela
    if (codigo === '') {
      produtoAtual = null;
      corpoSolicitacoes.innerHTML = '';
      btnSolEnviar.disabled = true;
      infoSolicitacoes.textContent =
        'Informe o código do produto para buscar no banco de dados (CadastroLogistico.txt).';
      return;
    }

    // Sem banco carregado ainda
    if (!window.temBancoCarregado || !window.temBancoCarregado()) {
      produtoAtual = null;
      corpoSolicitacoes.innerHTML = '';
      btnSolEnviar.disabled = true;
      infoSolicitacoes.textContent =
        '⚠️ Carregue o banco de dados (CadastroLogistico.txt) antes de buscar um código.';
      return;
    }

    const produto = window.buscarNoBanco(codigo);

    if (!produto) {
      // Código não encontrado no banco de dados
      produtoAtual = null;
      corpoSolicitacoes.innerHTML = '';
      btnSolEnviar.disabled = true;
      infoSolicitacoes.textContent =
        `❌ Código "${codigo}" não encontrado. Verifique se o banco de dados (CadastroLogistico.txt) está correto.`;
      return;
    }

    // Produto encontrado: carrega a tabela com os dados da linha pesquisada
    produtoAtual = produto;
    renderizarProduto(produto);
    btnSolEnviar.disabled = false;
    infoSolicitacoes.textContent = '✅ Produto encontrado. Confira os dados e use o botão abaixo da tabela para fazer a solicitação.';
  }

  // Busca com pequeno atraso (evita buscar a cada tecla digitada)
  solBusca.addEventListener('input', () => {
    clearTimeout(temporizadorBusca);
    temporizadorBusca = setTimeout(executarBusca, 300);
  });

  // Enter também executa a busca na hora
  solBusca.addEventListener('keydown', (evento) => {
    if (evento.key === 'Enter') {
      clearTimeout(temporizadorBusca);
      executarBusca();
    }
  });

  // Se o banco de dados for recarregado e a caixa tiver valor, refaz a busca
  document.addEventListener('banco-carregado', () => {
    if (solBusca.value.trim() !== '') executarBusca();
  });

  // ===== Tabela da seção (uma linha com os dados do produto pesquisado) =====
  function renderizarProduto(produto) {
    corpoSolicitacoes.innerHTML = '';

    const linha = document.createElement('tr');
    const valores = [
      produto.seqproduto || '',        // COD PRODUTO  ← SEQPRODUTO
      produto.desccompleta || '',      // DESC PRODUTO  ← DESCCOMPLETA
      produto.norma || '',              // NORMA
      produto.altura || '',             // ALTURA
      produto.largura || '',            // LARGURA
      produto.profundidade || '',       // PROFUNDIDADE
      produto.peso || '',               // PESO
      produto.dataFabricacao || '',     // DATA DE FABRICAÇÃO
      produto.dataValidade || '',       // DATA DE VALIDADE
    ];

    valores.forEach((valor) => {
      const celula = document.createElement('td');
      celula.textContent = valor;
      linha.appendChild(celula);
    });

    corpoSolicitacoes.appendChild(linha);
  }

  // ===== Botão: fazer a solicitação (para a página do cliente) =====
  btnSolEnviar.addEventListener('click', async () => {
    if (!produtoAtual) return;

    btnSolEnviar.disabled = true;
    const textoOriginal = btnSolEnviar.textContent;
    btnSolEnviar.textContent = 'Enviando...';

    try {
      const resposta = await fetch('/api/solicitacoes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': window.tokenCSRF || '',
        },
        body: JSON.stringify({
          seqproduto: produtoAtual.seqproduto,
          descricao: produtoAtual.desccompleta,
          norma: produtoAtual.norma,
          altura: produtoAtual.altura,
          largura: produtoAtual.largura,
          profundidade: produtoAtual.profundidade,
          peso: produtoAtual.peso,
          dataFabricacao: produtoAtual.dataFabricacao,
          dataValidade: produtoAtual.dataValidade,
        }),
      });
      // Sessão expirada/inválida: orienta o administrador a entrar de novo
      if (resposta.status === 401 || resposta.status === 403) {
        alert('Sessão inválida ou expirada. Você será levado à página de login.');
        window.location.href = '/login-admin';
        return;
      }

      const resultado = await resposta.json();

      if (!resultado.ok) {
        alert(resultado.erro || 'Erro ao registrar a solicitação.');
        btnSolEnviar.textContent = textoOriginal;
        btnSolEnviar.disabled = !produtoAtual;
        return;
      }

      infoSolicitacoes.textContent =
        `✅ Solicitação do produto ${produtoAtual.seqproduto} registrada e enviada para a página do cliente.`;
      btnSolEnviar.textContent = textoOriginal;
      // Mantém o botão habilitado: o admin pode solicitar novamente, se precisar
    } catch (erro) {
      alert('Não foi possível conectar ao servidor.');
      btnSolEnviar.textContent = textoOriginal;
      btnSolEnviar.disabled = !produtoAtual;
    }
  });
})();