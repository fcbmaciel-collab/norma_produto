// Gerenciamento administrativo das solicitações de alteração de norma.
(function () {
  'use strict';

  const corpo = document.getElementById('corpoGerenciarSolicitacoes');
  const status = document.getElementById('statusGerenciarSolicitacoes');
  const btnAtualizar = document.getElementById('btnAtualizarSolicitacoes');
  if (!corpo || !status || !btnAtualizar) return;

  async function requisicao(url, opcoes = {}) {
    if (!window.tokenCSRF) {
      const auth = await fetch('/api/auth/status');
      const estado = await auth.json();
      if (!auth.ok || !estado.autenticado) throw new Error('Sessão administrativa inválida. Entre novamente.');
      window.tokenCSRF = estado.csrfToken || '';
    }
    const resposta = await fetch(url, {
      ...opcoes,
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': window.tokenCSRF || '',
        ...(opcoes.headers || {}),
      },
    });
    const dados = await resposta.json();
    if (!resposta.ok || !dados.ok) throw new Error(dados.erro || 'Não foi possível concluir a operação.');
    return dados;
  }

  function celula(linha, valor) {
    const td = document.createElement('td');
    td.textContent = valor == null || valor === '' ? '—' : String(valor);
    linha.appendChild(td);
    return td;
  }

  async function carregar() {
    btnAtualizar.disabled = true;
    status.textContent = 'Carregando solicitações...';
    try {
      const dados = await requisicao('/api/solicitacoes');
      corpo.textContent = '';
      // A tabela de gerenciamento mostra somente solicitações ainda pendentes.
      // Solicitações atendidas permanecem no banco, mas saem da interface ao atualizar.
      const pendentes = dados.solicitacoes.filter((solicitacao) => solicitacao.status === 'pendente');
      pendentes.forEach((solicitacao) => {
        const tr = document.createElement('tr');
        celula(tr, solicitacao.seqproduto);
        celula(tr, solicitacao.descricao);
        const tdStatus = celula(tr, solicitacao.status === 'pendente' ? 'Pendente' : 'Atendida');
        tdStatus.className = solicitacao.status === 'pendente' ? 'status-solicitacao-pendente' : 'status-solicitacao-atendida';
        celula(tr, solicitacao.criado_em);
        celula(tr, solicitacao.resolvido_em);

        const tdAcao = document.createElement('td');
        if (solicitacao.status === 'pendente') {
          const botao = document.createElement('button');
          botao.type = 'button';
          botao.className = 'card-botao perigo';
          botao.textContent = 'Cancelar';
          botao.addEventListener('click', async () => {
            if (!confirm('Cancelar a solicitação do produto ' + solicitacao.seqproduto + '? Esta ação não poderá ser desfeita.')) return;
            botao.disabled = true;
            try {
              await requisicao('/api/solicitacoes/cancelar', {
                method: 'POST',
                body: JSON.stringify({ id: solicitacao.id }),
              });
              status.textContent = 'Solicitação do produto ' + solicitacao.seqproduto + ' cancelada.';
              await carregar();
            } catch (erro) {
              status.textContent = erro.message;
              botao.disabled = false;
            }
          });
          tdAcao.appendChild(botao);
        } else {
          tdAcao.textContent = '—';
        }
        tr.appendChild(tdAcao);
        corpo.appendChild(tr);
      });
      status.textContent = pendentes.length
        ? pendentes.length + ' solicitação(ões) pendente(s).'
        : 'Nenhuma solicitação pendente. Solicitações atendidas não são exibidas.';
    } catch (erro) {
      status.textContent = erro.message || 'Não foi possível carregar as solicitações.';
    } finally {
      btnAtualizar.disabled = false;
    }
  }

  btnAtualizar.addEventListener('click', carregar);
  carregar();
})();