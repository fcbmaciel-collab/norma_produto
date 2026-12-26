// =========================================================
// Módulo: Solicitações de alteração de norma (somente admin)
//
// Arquitetura modular: este arquivo é independente de script.js.
// Ele NÃO altera nenhuma função existente — apenas:
//   1. Escuta (por delegação de eventos) os botões ".btn-solicitar"
//      criados pela coluna AÇÃO da tabela do admin;
//   2. Controla a própria janela modal (#solOverlay);
//   3. Consulta/cancela solicitações na API (/api/solicitacoes).
//
// Endpoints usados (definidos em server.js):
//   POST /api/solicitacoes        → criar solicitação
//   GET  /api/solicitacoes       → listar solicitações
//   POST /api/solicitacoes/cancelar → cancelar solicitação pendente
//
// Regra de negócio: quando uma norma do produto é salva (pela página
// do cliente ou por qualquer POST /api/normas), o servidor marca
// automaticamente as solicitações pendentes do produto como "atendida".
// =========================================================

(function () {
  'use strict';

  // ===== Referências de elementos (todas com prefixo "sol" para
  // evitar conflito com os IDs da página) =====
  const corpoTabelaAdmin = document.getElementById('corpoTabela');
  const corpoSolicitacoes = document.getElementById('corpoSolicitacoes');
  const infoSolicitacoes = document.getElementById('infoSolicitacoes');
  const solOverlay = document.getElementById('solOverlay');
  const solProduto = document.getElementById('solProduto');
  const solNorma = document.getElementById('solNorma');
  const solMotivo = document.getElementById('solMotivo');
  const btnSolEnviar = document.getElementById('btnSolEnviar');
  const btnSolCancelar = document.getElementById('btnSolCancelar');

  // Estado do módulo: produto em edição na janela
  let solicitacaoAtual = null; // { codigo, descricao }

  // ===== Delegação de eventos: botão "📝 Solicitar alteração" da tabela admin =====
  // (a tabela do admin continua sem abrir janela ao clicar na linha —
  // só o botão específico abre a janela de solicitação)
  if (corpoTabelaAdmin) {
    corpoTabelaAdmin.addEventListener('click', (evento) => {
      const botao = evento.target.closest('.btn-solicitar');
      if (!botao) return;
      evento.stopPropagation(); // não dispara outras ações de linha
      abrirSolicitacao({
        codigo: botao.dataset.codigo || '',
        descricao: botao.dataset.descricao || '',
      });
    });
  }

  // ===== Janela modal de solicitação =====
  function abrirSolicitacao(produto) {
    if (!produto || !produto.codigo) return;
    solicitacaoAtual = produto;

    // Limpa os campos e mostra qual produto está sendo solicitado
    solNorma.value = '';
    solMotivo.value = '';
    solProduto.textContent = produto.descricao
      ? `Produto: ${produto.codigo} — ${produto.descricao}`
      : `Produto: ${produto.codigo}`;

    atualizarBotaoEnviar();
    solOverlay.hidden = false;
    solNorma.focus();
  }

  function fecharSolicitacao() {
    solOverlay.hidden = true;
    solicitacaoAtual = null;
  }

  // O botão "Solicitar" só habilita com ao menos um campo preenchido
  // (norma solicitada OU motivo/observação)
  function atualizarBotaoEnviar() {
    const temAlgumDado =
      solNorma.value.trim() !== '' || solMotivo.value.trim() !== '';
    btnSolEnviar.disabled = !temAlgumDado;
  }

  solNorma.addEventListener('input', atualizarBotaoEnviar);
  solMotivo.addEventListener('input', atualizarBotaoEnviar);

  // Enviar solicitação
  btnSolEnviar.addEventListener('click', async () => {
    if (btnSolEnviar.disabled || !solicitacaoAtual) return;

    const dados = {
      seqproduto: solicitacaoAtual.codigo,
      descricao: solicitacaoAtual.descricao,
      normaSolicitada: solNorma.value.trim(),
      motivo: solMotivo.value.trim(),
    };

    btnSolEnviar.disabled = true; // evita duplo clique

    try {
      const resposta = await fetch('/api/solicitacoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
      });
      const resultado = await resposta.json();

      if (!resultado.ok) {
        btnSolEnviar.disabled = false;
        alert(resultado.erro || 'Erro ao registrar a solicitação.');
        return;
      }

      fecharSolicitacao();
      await carregarSolicitacoes(); // atualiza a lista na hora
    } catch (erro) {
      btnSolEnviar.disabled = false;
      alert('Não foi possível conectar ao servidor.');
    }
  });

  // Cancelar: fecha a janela imediatamente
  btnSolCancelar.addEventListener('click', fecharSolicitacao);

  // Clicar fora da janela também fecha
  solOverlay.addEventListener('click', (evento) => {
    if (evento.target === solOverlay) fecharSolicitacao();
  });

  // Tecla ESC fecha esta janela (não interfere na outra janela da página:
  // o handler do script.js verifica apenas o próprio overlay)
  document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape' && !solOverlay.hidden) fecharSolicitacao();
  });

  // ===== Lista de solicitações =====
  async function carregarSolicitacoes() {
    try {
      const resposta = await fetch('/api/solicitacoes');
      const resultado = await resposta.json();
      if (!resultado.ok) return;
      renderizarSolicitacoes(resultado.solicitacoes || []);
    } catch (erro) {
      // Sem servidor: mantém a última lista exibida
    }
  }

  function renderizarSolicitacoes(solicitacoes) {
    if (!corpoSolicitacoes) return;
    corpoSolicitacoes.innerHTML = '';

    if (solicitacoes.length === 0) {
      infoSolicitacoes.textContent = 'Nenhuma solicitação registrada.';
      return;
    }

    const pendentes = solicitacoes.filter((s) => s.status === 'pendente').length;
    infoSolicitacoes.textContent =
      `📝 ${solicitacoes.length} solicitação(ões) — ${pendentes} pendente(s).` +
      ' As solicitações pendentes são marcadas como "atendida" automaticamente quando uma norma do produto é salva.';

    solicitacoes.forEach((solicitacao) => {
      const linha = document.createElement('tr');

      const valores = [
        solicitacao.seqproduto || '',
        solicitacao.descricao || '',
        solicitacao.norma_solicitada || '—',
        solicitacao.motivo || '—',
      ];
      valores.forEach((valor) => {
        const celula = document.createElement('td');
        celula.textContent = valor;
        linha.appendChild(celula);
      });

      // Status (badge)
      const celulaStatus = document.createElement('td');
      const badge = document.createElement('span');
      badge.className =
        'badge-status ' +
        (solicitacao.status === 'pendente' ? 'badge-pendente' : 'badge-atendida');
      badge.textContent =
        solicitacao.status === 'pendente' ? 'Pendente' : 'Atendida';
      celulaStatus.appendChild(badge);
      linha.appendChild(celulaStatus);

      // Data de criação
      const celulaData = document.createElement('td');
      celulaData.textContent = solicitacao.criado_em || '';
      linha.appendChild(celulaData);

      // Ação: cancelar somente solicitações pendentes
      const celulaAcao = document.createElement('td');
      if (solicitacao.status === 'pendente') {
        const btnCancelar = document.createElement('button');
        btnCancelar.type = 'button';
        btnCancelar.className = 'card-botao cancelar btn-cancelar-solicitacao';
        btnCancelar.textContent = 'Cancelar';
        btnCancelar.dataset.id = String(solicitacao.id);
        celulaAcao.appendChild(btnCancelar);
      } else {
        celulaAcao.textContent = '—';
      }
      linha.appendChild(celulaAcao);

      corpoSolicitacoes.appendChild(linha);
    });
  }

  // Delegação: botão "Cancelar" da lista de solicitações
  if (corpoSolicitacoes) {
    corpoSolicitacoes.addEventListener('click', async (evento) => {
      const botao = evento.target.closest('.btn-cancelar-solicitacao');
      if (!botao) return;

      // Confirmação para operação destrutiva
      if (!confirm('Cancelar esta solicitação?')) return;

      try {
        const resposta = await fetch('/api/solicitacoes/cancelar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: Number(botao.dataset.id) }),
        });
        const resultado = await resposta.json();
        if (!resultado.ok) {
          alert(resultado.erro || 'Não foi possível cancelar.');
        }
        await carregarSolicitacoes();
      } catch (erro) {
        alert('Não foi possível conectar ao servidor.');
      }
    });
  }

  // Atualização ao vivo (mesmo intervalo das outras atualizações da página)
  carregarSolicitacoes();
  setInterval(carregarSolicitacoes, 15000);
})();