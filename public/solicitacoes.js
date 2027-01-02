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

  // Lista acumulada: cada código confirmado adiciona um produto, sem substituir os anteriores.
  const produtosSolicitacao = [];

  function atualizarBotaoEnvio() {
    btnSolEnviar.disabled = produtosSolicitacao.length === 0;
    btnSolEnviar.textContent = '📝 Fazer solicitação (' + produtosSolicitacao.length + ')';
  }

  function limparTabela() {
    corpoSolicitacoes.textContent = '';
  }

  // Limpa somente a lista atual; não apaga solicitações já registradas no servidor.
  const btnSolLimpar = document.getElementById('btnSolLimpar');
  if (btnSolLimpar) {
    btnSolLimpar.addEventListener('click', () => {
      if (produtosSolicitacao.length === 0) return;
      produtosSolicitacao.length = 0;
      limparTabela();
      solBusca.value = '';
      atualizarBotaoEnvio();
      infoSolicitacoes.textContent = 'Lista limpa. Nenhuma solicitação já enviada foi apagada.';
      solBusca.focus();
    });
  }

  // Enter confirma a inclusão de exatamente um produto por vez.
  function executarBusca() {
    const codigo = solBusca.value.trim();
    if (!codigo) {
      infoSolicitacoes.textContent = 'Digite o código do produto e pressione Enter para adicioná-lo à lista.';
      return;
    }
    if (typeof window.buscarProdutoNaTabelaPrincipal !== 'function') {
      infoSolicitacoes.textContent = '⚠️ A tabela principal ainda não está disponível. Carregue os arquivos e execute a verificação.';
      return;
    }
    const produto = window.buscarProdutoNaTabelaPrincipal(codigo);
    if (!produto) {
      infoSolicitacoes.textContent = '❌ Código "' + codigo + '" não encontrado na tabela principal. Os produtos já adicionados foram preservados.';
      return;
    }
    const chave = String(produto.seqproduto || '').trim().toUpperCase();
    if (produtosSolicitacao.some((item) => String(item.seqproduto || '').trim().toUpperCase() === chave)) {
      infoSolicitacoes.textContent = '⚠️ O produto ' + produto.seqproduto + ' já está na lista. Informe outro código.';
      solBusca.select();
      return;
    }
    produtosSolicitacao.push(produto);
    renderizarProduto(produto);
    atualizarBotaoEnvio();
    infoSolicitacoes.textContent = '✅ Produto ' + produto.seqproduto + ' adicionado. Digite outro código e pressione Enter para incluir mais um.';
    solBusca.value = '';
    solBusca.focus();
  }

  solBusca.addEventListener('keydown', (evento) => {
    if (evento.key === 'Enter') {
      evento.preventDefault();
      executarBusca();
    }
  });

  // Cada produto incluído ocupa uma linha independente.
  function renderizarProduto(produto) {
    const linha = document.createElement('tr');
    const valores = [
      produto.seqproduto || '', produto.desccompleta || '', produto.norma || '',
      produto.altura || '', produto.largura || '', produto.profundidade || '',
      produto.peso || '', produto.dataFabricacao || '', produto.dataValidade || '',
    ];
    valores.forEach((valor) => {
      const celula = document.createElement('td');
      celula.textContent = String(valor ?? '');
      linha.appendChild(celula);
    });
    corpoSolicitacoes.appendChild(linha);
  }

  atualizarBotaoEnvio();

  // Envia os produtos da lista sequencialmente, um por vez.
  btnSolEnviar.addEventListener('click', async () => {
    if (produtosSolicitacao.length === 0) return;
    btnSolEnviar.disabled = true;
    const enviados = [];
    try {
      for (const produto of [...produtosSolicitacao]) {
        btnSolEnviar.textContent = 'Enviando ' + (enviados.length + 1) + ' de ' + produtosSolicitacao.length + '...';
        const resposta = await fetch('/api/solicitacoes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.tokenCSRF || '' },
          body: JSON.stringify({
            seqproduto: produto.seqproduto, descricao: produto.desccompleta, norma: produto.norma,
            altura: produto.altura, largura: produto.largura, profundidade: produto.profundidade,
            peso: produto.peso, dataFabricacao: produto.dataFabricacao, dataValidade: produto.dataValidade,
          }),
        });
        if (resposta.status === 401 || resposta.status === 403) {
          alert('Sessão inválida ou expirada. Você será levado à página de login.');
          window.location.href = '/login-admin';
          return;
        }
        const resultado = await resposta.json();
        if (!resposta.ok || !resultado.ok) throw new Error(resultado.erro || ('Falha ao enviar o produto ' + produto.seqproduto + '.'));
        enviados.push(produto);
      }
      produtosSolicitacao.splice(0, enviados.length);
      corpoSolicitacoes.textContent = '';
      infoSolicitacoes.textContent = '✅ ' + enviados.length + ' solicitação(ões) enviada(s) com sucesso. Você pode adicionar novos produtos.';
    } catch (erro) {
      enviados.forEach((produto) => {
        const indice = produtosSolicitacao.indexOf(produto);
        if (indice >= 0) produtosSolicitacao.splice(indice, 1);
      });
      corpoSolicitacoes.textContent = '';
      produtosSolicitacao.forEach(renderizarProduto);
      infoSolicitacoes.textContent = '⚠️ ' + enviados.length + ' solicitação(ões) enviada(s). ' + erro.message + ' Os demais produtos continuam na lista para nova tentativa.';
    } finally {
      atualizarBotaoEnvio();
    }
  });
})();