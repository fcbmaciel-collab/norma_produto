// ===== Página do cliente: "Norma do Produto" =====
// Caixa de seleção carregada com os números de carga informados
// na verificação da página principal (/admin).
// A tabela mostra os produtos sem norma da carga selecionada;
// ao clicar em um item, abre a janela "Nova norma do Produto".

const selCargas = document.getElementById('selCargas');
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

// ===== Caixa de seleção: números de carga =====
async function carregarCargas() {
  try {
    const resposta = await fetch('/api/cargas');
    const resultado = await resposta.json();

    if (!resultado.ok) throw new Error();

    const cargas = resultado.cargas || [];
    const selecionadaAnterior = selCargas.value;
    selCargas.innerHTML = '';

    if (cargas.length === 0) {
      // Nada carregado na página principal ainda
      const opcao = document.createElement('option');
      opcao.value = '';
      opcao.textContent = 'Sem cargas no momento';
      opcao.disabled = true;
      opcao.selected = true;
      selCargas.appendChild(opcao);
      selCargas.disabled = true;
      msgCargas.textContent = 'Sem cargas no momento';
      limparTabela('Sem cargas no momento.');
      return;
    }

    selCargas.disabled = false;

    cargas.forEach((carga) => {
      const opcao = document.createElement('option');
      opcao.value = carga;
      opcao.textContent = carga;
      selCargas.appendChild(opcao);
    });

    // Mantém a seleção anterior, se a carga ainda existir na lista
    if (selecionadaAnterior && cargas.includes(selecionadaAnterior)) {
      selCargas.value = selecionadaAnterior;
    }

    msgCargas.textContent = `${cargas.length} carga(s) disponível(is).`;
    carregarTabela();
  } catch (erro) {
    msgCargas.textContent = '❌ Não foi possível conectar ao servidor.';
    selCargas.disabled = true;
    limparTabela('Não foi possível conectar ao servidor.');
  }
}

// ===== Tabela: produtos sem norma da carga selecionada =====
function limparTabela(mensagem) {
  corpoTabela.innerHTML = '';
  msgTabela.textContent = mensagem || '';
}

async function carregarTabela() {
  const carga = selCargas.value;

  if (!carga) {
    limparTabela('Selecione um numero da carga na caixa acima para carregar a tabela.');
    return;
  }

  try {
    const resposta = await fetch(`/api/produtos?carga=${encodeURIComponent(carga)}`);
    const resultado = await resposta.json();

    if (!resultado.ok) throw new Error();

    renderizarTabela(resultado.produtos || [], carga);
  } catch (erro) {
    limparTabela('❌ Não foi possível carregar a tabela.');
  }
}

function renderizarTabela(produtos, carga) {
  corpoTabela.innerHTML = '';

  if (produtos.length === 0) {
    limparTabela(`Nenhum produto sem norma para a carga ${carga}.`);
    return;
  }

  msgTabela.textContent = `Carga ${carga}: ${produtos.length} produto(s) sem norma. Clique em um item para informar a norma.`;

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

// ===== Inicialização =====
selCargas.addEventListener('change', carregarTabela);
btnAtualizar.addEventListener('click', carregarCargas);

// Carrega ao abrir a página e atualiza a cada 15 segundos
carregarCargas();
setInterval(carregarCargas, 15000);