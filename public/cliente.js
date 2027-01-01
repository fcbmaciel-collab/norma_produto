// ===== Página do cliente: "Norma do Produto" =====
// Caixas de seleção "Numero da Carga" e "Fornecedor" carregadas com os
// valores distintos do servidor (mesmo comportamento das caixas do admin:
// primeira opção "Todos", sem repetição e preservando a seleção anterior).
// A tabela mostra os produtos sem norma filtrados pelas duas caixas
// (filtro combinado), e clicar em um item abre a janela
// "Nova norma do Produto".

const selCargas = document.getElementById('selCargas');
const selFornecedor = document.getElementById('selFornecedor');
const selSenha = document.getElementById('selSenha');
const btnImprimir = document.getElementById('btnImprimir');
const areaImpressao = document.getElementById('areaImpressao');
const corpoImpressao = document.getElementById('corpoImpressao');
const msgCargas = document.getElementById('msgCargas');
const btnAtualizar = document.getElementById('btnAtualizar');
const corpoTabela = document.getElementById('corpoTabela');
const msgTabela = document.getElementById('msgTabela');

// Elementos da janela modal
const modalOverlay = document.getElementById('modalOverlay');
const modalProduto = document.getElementById('modalProduto');
const campoNorma = document.getElementById('campoNorma');
const campoAltura = document.getElementById('campoAltura');
const campoLargura = document.getElementById('campoLargura');
const campoProfundidade = document.getElementById('campoProfundidade');
const campoPeso = document.getElementById('campoPeso');
const campoDataFabricacao = document.getElementById('campoDataFabricacao');
const campoDataValidade = document.getElementById('campoDataValidade');
const btnSalvar = document.getElementById('btnSalvar');
const btnCancelar = document.getElementById('btnCancelar');

let produtoSelecionado = null; // produto da linha clicada na tabela

// ===== Caixas de seleção: carga e fornecedor =====
// Preenche uma caixa com valores únicos — igual à página do admin:
// primeira opção "Todos" (sem filtro), remove repetições e
// preserva a seleção anterior quando o valor ainda existir.
function preencherSelecao(seletor, valores) {
  const unicos = [...new Set(valores.filter((v) => v && v.length > 0))];
  const anterior = seletor.value;

  seletor.innerHTML = '';

  const opcaoTodos = document.createElement('option');
  opcaoTodos.value = '';
  opcaoTodos.textContent = 'Todos';
  seletor.appendChild(opcaoTodos);

  unicos.forEach((valor) => {
    const opcao = document.createElement('option');
    opcao.value = valor;
    opcao.textContent = valor;
    seletor.appendChild(opcao);
  });

  // Restaura a seleção anterior, se o valor ainda existir na nova lista
  if (anterior && unicos.includes(anterior)) {
    seletor.value = anterior;
  }

  return unicos.length;
}

async function carregarDados() {
  try {
    const [respostaCargas, respostaFornecedores] = await Promise.all([
      fetch('/api/cargas'),
      fetch('/api/fornecedores'),
    ]);
    const resultadoCargas = await respostaCargas.json();
    const resultadoFornecedores = await respostaFornecedores.json();

    if (!resultadoCargas.ok) throw new Error();

    const cargas = resultadoCargas.cargas || [];
    const fornecedores = resultadoFornecedores.ok
      ? resultadoFornecedores.fornecedores || []
      : [];

    // Caixa "Numero da Carga"
    if (cargas.length === 0) {
      selCargas.innerHTML = '';
      const opcao = document.createElement('option');
      opcao.value = '';
      opcao.textContent = 'Sem cargas no momento';
      opcao.disabled = true;
      opcao.selected = true;
      selCargas.appendChild(opcao);
      selCargas.disabled = true;
    } else {
      selCargas.disabled = false;
      preencherSelecao(selCargas, cargas);
    }

    // Caixa "Fornecedor" (mesmo comportamento)
    if (fornecedores.length === 0) {
      selFornecedor.innerHTML = '';
      const opcao = document.createElement('option');
      opcao.value = '';
      opcao.textContent = 'Sem fornecedores no momento';
      opcao.disabled = true;
      opcao.selected = true;
      selFornecedor.appendChild(opcao);
      selFornecedor.disabled = true;
    } else {
      selFornecedor.disabled = false;
      preencherSelecao(selFornecedor, fornecedores);
    }

    msgCargas.textContent =
      cargas.length === 0
        ? 'Sem cargas no momento'
        : `${cargas.length} carga(s) e ${fornecedores.length} fornecedor(es) disponível(is).`;

    carregarTabela();
  } catch (erro) {
    msgCargas.textContent = '❌ Não foi possível conectar ao servidor.';
    selCargas.disabled = true;
    selFornecedor.disabled = true;
    limparTabela('Não foi possível conectar ao servidor.');
  }
}

// ===== Tabela: produtos sem norma filtrados pelas caixas =====
function limparTabela(mensagem) {
  corpoTabela.innerHTML = '';
  msgTabela.textContent = mensagem || '';
}

async function carregarTabela() {
  try {
    const resposta = await fetch('/api/produtos');
    const resultado = await resposta.json();

    if (!resultado.ok) throw new Error();

    const todos = resultado.produtos || [];
    preencherSelecao(selSenha, [...new Set(todos.map((p) => String(p.senha || '')).filter(Boolean))]);
    if (resultado.cliente_visivel === false) {
      limparTabela('A visualização dos produtos está temporariamente indisponível.');
      return;
    }
    const carga = selCargas.value;
    const fornecedor = selFornecedor.value;
    const senha = selSenha.value;

    // Filtro combinado (mesma lógica da página do admin)
    const filtrados = todos.filter((produto) => {
      const okCarga = !carga || (produto.carga || '') === carga;
      const okFornecedor = !fornecedor || (produto.fornecedor || '') === fornecedor;
      const okSenha = !senha || String(produto.senha || '') === senha;
      return okCarga && okFornecedor && okSenha;
    });

    renderizarTabela(filtrados);
  } catch (erro) {
    limparTabela('❌ Não foi possível carregar a tabela.');
  }
}

function renderizarTabela(produtos) {
  corpoTabela.innerHTML = '';

  if (produtos.length === 0) {
    limparTabela('Nenhum produto sem norma para a seleção atual.');
    return;
  }

  const carga = selCargas.value;
  const fornecedor = selFornecedor.value;
  msgTabela.textContent = `${produtos.length} produto(s) sem norma${
    carga ? ` da carga ${carga}` : ''
  }${fornecedor ? ` do fornecedor ${fornecedor}` : ''}${selSenha.value ? ` da senha ${selSenha.value}` : ''}. Clique em um item para informar a norma.`;

  produtos.forEach((produto) => {
    const linha = document.createElement('tr');

    const celulas = [
      produto.seqproduto || '',          // COD PRODUTO (SEQPRODUTO do arquivo)
      produto.descricao || '',           // DESC PRODUTO (DESCRICAO_1 do arquivo)
      produto.norma || '',               // NORMA (editado pelo cliente)
      produto.altura || '',              // ALTURA
      produto.largura || '',             // LARGURA
      produto.profundidade || '',        // PROFUNDIDADE
      produto.peso || '',                // PESO
      produto.data_fabricacao || '',     // DATA FABRICAÇÃO
      produto.data_validade || '',       // DATA VALIDADE
    ];

    celulas.forEach((valor) => {
      const celula = document.createElement('td');
      celula.textContent = valor;
      linha.appendChild(celula);
    });

    linha.addEventListener('click', () => abrirModal(produto, linha));
    corpoTabela.appendChild(linha);
  });
}

// ===== Janela modal: Nova norma do Produto =====
function abrirModal(produto, linha) {
  produtoSelecionado = produto;

  // Destaca a linha selecionada
  corpoTabela.querySelectorAll('tr.selecionada').forEach((l) => l.classList.remove('selecionada'));
  linha.classList.add('selecionada');

  modalProduto.textContent = `Produto: ${produto.seqproduto} — ${produto.descricao || ''}`;

  // Pré-preenche com a norma já salva (se existir)
  campoNorma.value = produto.norma || '';
  campoAltura.value = produto.altura || '';
  campoLargura.value = produto.largura || '';
  campoProfundidade.value = produto.profundidade || '';
  campoPeso.value = produto.peso || '';
  campoDataFabricacao.value = produto.data_fabricacao || '';
  campoDataValidade.value = produto.data_validade || '';

  validarCampos();
  modalOverlay.hidden = false;
  campoNorma.focus();
}

function fecharModal() {
  modalOverlay.hidden = true;
  produtoSelecionado = null;
  corpoTabela.querySelectorAll('tr.selecionada').forEach((l) => l.classList.remove('selecionada'));
}

// Só habilita o salvamento se todos os campos obrigatórios estiverem
// preenchidos (a Data de Fabricação NÃO é obrigatória)
function validarCampos() {
  const preenchido =
    campoNorma.value.trim() !== '' &&
    campoAltura.value.trim() !== '' &&
    campoLargura.value.trim() !== '' &&
    campoProfundidade.value.trim() !== '' &&
    campoPeso.value.trim() !== '' &&
    campoDataValidade.value.trim() !== '';

  btnSalvar.disabled = !preenchido;
}

[campoNorma, campoAltura, campoLargura, campoProfundidade, campoPeso, campoDataValidade].forEach(
  (campo) => campo.addEventListener('input', validarCampos)
);

btnSalvar.addEventListener('click', async () => {
  if (!produtoSelecionado || btnSalvar.disabled) return;

  btnSalvar.disabled = true;
  const textoOriginal = btnSalvar.textContent;
  btnSalvar.textContent = 'Salvando...';

  try {
    const resposta = await fetch('/api/normas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seqproduto: produtoSelecionado.seqproduto,
        descricao: produtoSelecionado.descricao || '',
        norma: campoNorma.value.trim(),
        altura: campoAltura.value.trim(),
        largura: campoLargura.value.trim(),
        profundidade: campoProfundidade.value.trim(),
        peso: campoPeso.value.trim(),
        dataFabricacao: campoDataFabricacao.value.trim(),
        dataValidade: campoDataValidade.value.trim(),
      }),
    });
    const resultado = await resposta.json();
    if (!resultado.ok) throw new Error();

    fecharModal();
    await carregarTabela(); // recarrega a tabela com a norma salva
  } catch (erro) {
    btnSalvar.textContent = textoOriginal;
    validarCampos();
    msgTabela.textContent = '❌ Não foi possível salvar a norma. Tente novamente.';
  }
});

btnCancelar.addEventListener('click', fecharModal);

// Fecha a janela com a tecla Esc
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !modalOverlay.hidden) fecharModal();
});


async function imprimirNormasCadastradas() {
  btnImprimir.disabled = true;
  try {
    const resposta = await fetch('/api/normas/relatorio');
    const resultado = await resposta.json();
    if (!resposta.ok || !resultado.ok) throw new Error('Não foi possível gerar o relatório.');
    corpoImpressao.textContent = '';
    (resultado.dados || []).forEach((produto) => {
      const linha = document.createElement('tr');
      [produto.seqproduto, produto.descricao, produto.senha, produto.norma,
        produto.altura, produto.largura, produto.profundidade, produto.peso,
        produto.data_fabricacao, produto.data_validade].forEach((valor) => {
        const celula = document.createElement('td');
        celula.textContent = valor == null ? '' : String(valor);
        linha.appendChild(celula);
      });
      corpoImpressao.appendChild(linha);
    });
    if (!corpoImpressao.children.length) {
      msgTabela.textContent = 'Ainda não existem normas cadastradas para impressão.';
      return;
    }
    document.getElementById('dataRelatorio').textContent =
      'Emitido em ' + new Date().toLocaleString('pt-BR');
    areaImpressao.hidden = false;
    window.print();
    areaImpressao.hidden = true;
  } catch (erro) {
    msgTabela.textContent = erro.message || 'Falha ao gerar relatório.';
  } finally {
    btnImprimir.disabled = false;
  }
}
btnImprimir.addEventListener('click', imprimirNormasCadastradas);

// ===== Inicialização =====
selCargas.addEventListener('change', carregarTabela);
selFornecedor.addEventListener('change', carregarTabela);
selSenha.addEventListener('change', carregarTabela);
btnAtualizar.addEventListener('click', carregarDados);

// Carrega ao abrir a página e atualiza a cada 15 segundos
carregarDados();
setInterval(carregarDados, 15000);