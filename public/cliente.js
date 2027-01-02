// ===== Página do cliente: "Norma do Produto" =====
// Filtros de Fornecedor e SENHA são carregados a partir dos produtos enviados.
// Clicar em um item abre a janela "Nova norma do Produto".

const selFornecedor = document.getElementById('selFornecedor');
const selSenha = document.getElementById('selSenha');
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
    await carregarTabela();
  } catch (erro) {
    msgCargas.textContent = '❌ Não foi possível conectar ao servidor.';
    selFornecedor.disabled = true;
    selSenha.disabled = true;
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
    // A tabela do cliente mostra somente produtos cuja norma ainda não foi salva.
    // Solicitações pendentes do administrador continuam visíveis até o cliente salvar.
    const pendentes = resultado.cliente_visivel === false
      ? []
      : todos.filter((produto) => Number(produto.norma_salva || 0) !== 1);

    // Os dois filtros são derivados exclusivamente dos produtos que podem aparecer na tabela.
    const fornecedores = [...new Set(pendentes.map((p) => String(p.fornecedor || '')).filter(Boolean))];
    const senhas = [...new Set(pendentes.map((p) => String(p.senha || '')).filter(Boolean))];
    preencherSelecao(selFornecedor, fornecedores);
    preencherSelecao(selSenha, senhas);
    selFornecedor.disabled = fornecedores.length === 0;
    selSenha.disabled = senhas.length === 0;
    msgCargas.textContent = `${fornecedores.length} fornecedor(es) disponível(is) nos produtos pendentes.`;

    if (resultado.cliente_visivel === false) {
      limparTabela('A visualização dos produtos está temporariamente indisponível.');
      return;
    }
    const fornecedor = selFornecedor.value;
    const senha = selSenha.value;

    // Filtro combinado (mesma lógica da página do admin)
    const filtrados = pendentes.filter((produto) => {
      const okFornecedor = !fornecedor || (produto.fornecedor || '') === fornecedor;
      const okSenha = !senha || String(produto.senha || '') === senha;
      return okFornecedor && okSenha;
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

  const fornecedor = selFornecedor.value;
  msgTabela.textContent = `${produtos.length} produto(s) sem norma${fornecedor ? ` do fornecedor ${fornecedor}` : ''}${selSenha.value ? ` da senha ${selSenha.value}` : ''}. Clique em um item para informar a norma.`;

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
  campoDataFabricacao.value = dataParaInput(produto.data_fabricacao);
  campoDataValidade.value = dataParaInput(produto.data_validade);

  validarCampos();
  modalOverlay.hidden = false;
  campoNorma.focus();
}

function fecharModal() {
  modalOverlay.hidden = true;
  produtoSelecionado = null;
  corpoTabela.querySelectorAll('tr.selecionada').forEach((l) => l.classList.remove('selecionada'));
}

// Converte datas antigas (DD/MM/AAAA ou DD/MM/AA) para o formato do input date.
function dataParaInput(valor) {
  const texto = String(valor || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const br = texto.match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);
  if (!br) return '';
  const ano = br[3].length === 2 ? '20' + br[3] : br[3];
  return `${ano}-${br[2]}-${br[1]}`;
}

function numeroPositivo(valor) {
  const texto = String(valor || '').trim().replace(',', '.');
  return /^(?:\d+)(?:\.\d+)?$/.test(texto) && Number(texto) > 0 && Number.isFinite(Number(texto));
}

function normaValida(valor) {
  return /^\s*\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*$/.test(String(valor || ''));
}

function hojeISO() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const dia = String(hoje.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function validarCampos() {
  const normaOk = normaValida(campoNorma.value);
  const alturaOk = numeroPositivo(campoAltura.value);
  const larguraOk = numeroPositivo(campoLargura.value);
  const profundidadeOk = numeroPositivo(campoProfundidade.value);
  const pesoOk = numeroPositivo(campoPeso.value);
  const fabricacaoInformada = Boolean(campoDataFabricacao.value);
  const fabricacaoOk = !fabricacaoInformada ||
    (!Number.isNaN(Date.parse(campoDataFabricacao.value)) && campoDataFabricacao.value <= hojeISO());
  const validadeOk = Boolean(campoDataValidade.value) && !Number.isNaN(Date.parse(campoDataValidade.value));
  const datasOk = !fabricacaoInformada || !campoDataValidade.value ||
    campoDataFabricacao.value <= campoDataValidade.value;

  campoDataFabricacao.max = hojeISO();
  campoNorma.setCustomValidity(normaOk || !campoNorma.value ? '' : 'Use o formato número x número. Ex.: 10 x 11.');
  campoAltura.setCustomValidity(alturaOk || !campoAltura.value ? '' : 'Informe um número maior que zero.');
  campoLargura.setCustomValidity(larguraOk || !campoLargura.value ? '' : 'Informe um número maior que zero.');
  campoProfundidade.setCustomValidity(profundidadeOk || !campoProfundidade.value ? '' : 'Informe um número maior que zero.');
  campoPeso.setCustomValidity(pesoOk || !campoPeso.value ? '' : 'Informe um número maior que zero.');
  campoDataFabricacao.setCustomValidity(fabricacaoOk ? '' : 'A data de fabricação não pode ser posterior à data atual.');
  campoDataValidade.setCustomValidity(datasOk ? '' : 'A validade não pode ser anterior à fabricação.');

  btnSalvar.disabled = !(normaOk && alturaOk && larguraOk && profundidadeOk && pesoOk &&
    fabricacaoOk && validadeOk && datasOk);
}

[campoNorma, campoAltura, campoLargura, campoProfundidade, campoPeso,
 campoDataFabricacao, campoDataValidade].forEach((campo) => {
  campo.addEventListener('input', validarCampos);
  campo.addEventListener('change', validarCampos);
});

btnSalvar.addEventListener('click', async () => {
  if (!produtoSelecionado || btnSalvar.disabled) return;

  btnSalvar.disabled = true;
  const textoOriginal = btnSalvar.textContent;
  btnSalvar.textContent = 'Salvando...';

  try {
    const resposta = await fetch('/api/normas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': tokenCSRFCliente },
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
    if (!resposta.ok || !resultado.ok) throw new Error(resultado.erro || 'Confira os campos informados.');

    fecharModal();
    await carregarTabela(); // recarrega a tabela com a norma salva
  } catch (erro) {
    btnSalvar.textContent = textoOriginal;
    validarCampos();
    msgTabela.textContent = '❌ ' + (erro.message || 'Não foi possível salvar a norma. Confira os campos e tente novamente.');
  }
});

btnCancelar.addEventListener('click', fecharModal);

// Fecha a janela com a tecla Esc
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !modalOverlay.hidden) fecharModal();
});


// ===== Sessão do usuário cliente =====
let tokenCSRFCliente = '';
async function iniciarSessaoCliente() {
  const resposta = await fetch('/api/cliente/auth/status');
  const dados = await resposta.json();
  if (!dados.autenticado) { window.location.replace('/'); return false; }
  tokenCSRFCliente = dados.csrfToken || '';
  return true;
}

const btnSairCliente = document.getElementById('btnSairCliente');
if (btnSairCliente) btnSairCliente.addEventListener('click', async () => {
  btnSairCliente.disabled = true;
  try { await fetch('/api/cliente/auth/logout', { method: 'POST', headers: { 'x-csrf-token': tokenCSRFCliente } }); }
  finally { window.location.replace('/'); }
});

// ===== Inicialização =====
selFornecedor.addEventListener('change', carregarTabela);
selSenha.addEventListener('change', carregarTabela);
btnAtualizar.addEventListener('click', carregarDados);

// Carrega ao abrir a página e atualiza a cada 15 segundos
iniciarSessaoCliente().then((autenticado) => { if (autenticado) carregarDados(); }).catch(() => { window.location.replace('/'); });
setInterval(() => { if (tokenCSRFCliente) carregarDados(); }, 15000);