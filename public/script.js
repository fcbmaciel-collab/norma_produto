// ===== Menu mobile =====
const btnMenu = document.getElementById('btnMenu');
const menu = document.getElementById('menu');

btnMenu.addEventListener('click', () => {
  menu.classList.toggle('aberto');
});

// ===== Rolagem suave para os links do menu =====
document.querySelectorAll('.menu-link').forEach((link) => {
  link.addEventListener('click', (evento) => {
    const destino = document.querySelector(link.getAttribute('href'));
    if (destino) {
      evento.preventDefault();
      destino.scrollIntoView({ behavior: 'smooth' });
      menu.classList.remove('aberto');
    }
  });
});

// ===== Segurança: token CSRF e sessão de administrador =====
// O token é entregue pelo servidor após login (GET /api/auth/status).
// Fica em window.tokenCSRF para que o módulo solicitacoes.js também use.
window.tokenCSRF = '';

async function obterTokenCSRF() {
  try {
    const resposta = await fetch('/api/auth/status');
    const dados = await resposta.json();
    if (dados.autenticado) window.tokenCSRF = dados.csrfToken || '';
  } catch (erro) {
    // Sem servidor ou sem configuração: as rotas de admin vão responder 401/503
  }
}

// Botão "Sair": encerra a sessão e volta para a página de login
const btnSair = document.getElementById('btnSair');
if (btnSair) {
  btnSair.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (erro) {
      // mesmo sem servidor, encerra a sessão local redirecionando
    }
    window.location.href = '/login-admin';
  });
}

obterTokenCSRF();

// ===== Estado dos arquivos =====
let mapaNormas = new Map(); // chave: SEQPRODUTO -> valor: campo NORMA (ou '' se não houver)
let mapaBancoCompleto = new Map(); // chave: SEQPRODUTO normalizado -> linha completa do banco de dados (CadastroLogistico.txt)
let produtosArquivo = [];   // registros do arquivo de pesquisa: { codigo, descricao }
let produtosSemNormaAtual = []; // lista exibida na tabela (para o clique nas linhas)
let arquivoBanco = null;
let arquivoProdutos = null;

const textoBanco = document.querySelector('#btnArquivo').previousElementSibling;
const textoProdutos = document.querySelector('#btnProdutos').previousElementSibling;
const resultadoInfo = document.getElementById('resultadoInfo');
const statusSinc = document.getElementById('statusSinc');
const corpoTabela = document.getElementById('corpoTabela');
const selCarga = document.getElementById('selCarga');
const selFornecedor = document.getElementById('selFornecedor');

// ===== Campo 1: banco de dados =====
document.getElementById('btnArquivo').addEventListener('click', () => {
  document.getElementById('inputArquivo').click();
});

document.getElementById('inputArquivo').addEventListener('change', (evento) => {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  arquivoBanco = arquivo;

  const leitor = new FileReader();
  leitor.onload = (ev) => {
    // Importação robusta: detecção de codificação, delimitador e cabeçalho
    // (SEQPRODUTO ou CODIGO) feita pelo módulo importacao.js
    const resultado = window.Importacao.parseArquivo(new Uint8Array(ev.target.result), arquivo.name);
    if (!resultado.ok) {
      mapaNormas = new Map();
      mapaBancoCompleto = new Map();
      textoBanco.textContent = `⚠️ ${resultado.erro}`;
      textoBanco.classList.remove('carregado');
      mostrarRelatorio(document.getElementById('relatorioBanco'), null);
      document.dispatchEvent(new CustomEvent('banco-carregado'));
      return;
    }
    const { cabecalho, linhas, idxIdentificador, relatorio } = resultado;

    mapaNormas = new Map();
    mapaBancoCompleto = new Map();

    // Índice da coluna identificadora reconhecida no cabeçalho (SEQPRODUTO ou CODIGO)
    const idxSeq = idxIdentificador;
    const idxNorma = acharColuna(cabecalho, 'NORMA');
    // Índices usados pela busca do módulo "Solicitações de alteração de norma"
    const idxDescCompleta = acharColuna(cabecalho, 'DESCCOMPLETA');
    const idxAltura = acharColuna(cabecalho, 'ALTURA');
    const idxLargura = acharColuna(cabecalho, 'LARGURA');
    const idxProfundidade = acharColuna(cabecalho, 'PROFUNDIDADE');
    const idxPeso = acharColuna(cabecalho, 'PESO');
    const idxFabricacao = acharColuna(cabecalho, 'FABRIC');
    const idxValidade = acharColuna(cabecalho, 'VALID');

    linhas.forEach((campos) => {
      // Pega o valor da coluna SEQPRODUTO da linha
      const seq = idxSeq >= 0 ? (campos[idxSeq] || '').trim() : '';
      if (seq) {
        // Guarda SEQPRODUTO -> valor do campo NORMA ('' se a coluna não existir ou estiver vazia)
        const norma = idxNorma >= 0 ? (campos[idxNorma] || '').trim() : '';
        mapaNormas.set(normalizar(seq), norma);

        // Guarda a linha completa para a busca por código (módulo de solicitações)
        const campo = (indice) => (indice >= 0 ? (campos[indice] || '').trim() : '');
        mapaBancoCompleto.set(normalizar(seq), {
          seqproduto: seq,
          desccompleta: campo(idxDescCompleta),
          norma,
          altura: campo(idxAltura),
          largura: campo(idxLargura),
          profundidade: campo(idxProfundidade),
          peso: campo(idxPeso),
          dataFabricacao: campo(idxFabricacao),
          dataValidade: campo(idxValidade),
        });
      }
    });

    // Avisa o módulo de solicitações que o banco foi (re)carregado,
    // para que uma busca em andamento seja refeita, se houver valor na caixa
    document.dispatchEvent(new CustomEvent('banco-carregado'));

    textoBanco.textContent = `Banco carregado: ${arquivo.name} (${mapaNormas.size} registro(s) com ${relatorio.colunaIdentificadora})`;
    textoBanco.classList.add('carregado');
    mostrarRelatorio(document.getElementById('relatorioBanco'), relatorio);
    executarVerificacao();
  };
  leitor.onerror = () => {
    textoBanco.textContent = 'Erro ao ler o arquivo. Tente novamente.';
    textoBanco.classList.remove('carregado');
    mostrarRelatorio(document.getElementById('relatorioBanco'), null);
  };
  leitor.readAsArrayBuffer(arquivo);
});

// ===== Campo 2: produtos sem norma =====
document.getElementById('btnProdutos').addEventListener('click', () => {
  document.getElementById('inputProdutos').click();
});

document.getElementById('inputProdutos').addEventListener('change', (evento) => {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  arquivoProdutos = arquivo;

  const leitor = new FileReader();
  leitor.onload = (ev) => {
    // Importação robusta: detecção de codificação, delimitador e cabeçalho
    // (SEQPRODUTO ou CODIGO) feita pelo módulo importacao.js
    const resultado = window.Importacao.parseArquivo(new Uint8Array(ev.target.result), arquivo.name);
    if (!resultado.ok) {
      produtosArquivo = [];
      textoProdutos.textContent = `⚠️ ${resultado.erro}`;
      textoProdutos.classList.remove('carregado');
      mostrarRelatorio(document.getElementById('relatorioProdutos'), null);
      executarVerificacao();
      return;
    }
    const { cabecalho, linhas, idxIdentificador, relatorio } = resultado;

    // Índice da coluna identificadora reconhecida no cabeçalho (SEQPRODUTO ou CODIGO)
    const idxSeq = idxIdentificador;
    // Coluna da descrição da tabela: procura "DESCRICAO_1" exata; se não existir, cai no que contiver "DESC"
    const idxDesc = acharColunaExata(cabecalho, 'DESCRICAO_1');
    const idxDescFallback = idxDesc >= 0 ? idxDesc : acharColuna(cabecalho, 'DESC');
    // Coluna usada na caixa "Fornecedor": procura a coluna "DESCRICAO" exata (não confunde com "DESCRICAO_1")
    const idxDescricao = acharColunaExata(cabecalho, 'DESCRICAO');
    const idxDescricaoValido = idxDescricao >= 0 ? idxDescricao : idxDescFallback;
    const idxCarga = acharColuna(cabecalho, 'CARGA');

    produtosArquivo = linhas
      .map((campos) => {
        const codigo = idxSeq >= 0 ? (campos[idxSeq] || '').trim() : '';
        // Coluna "DESCRICAO_1": alimenta a tabela de produtos sem norma
        const descricao = idxDescFallback >= 0 ? (campos[idxDescFallback] || '').trim() : '';
        // Coluna "DESCRICAO": alimenta a caixa de seleção "Fornecedor"
        const descricaoFornecedor = idxDescricaoValido >= 0 ? (campos[idxDescricaoValido] || '').trim() : '';
        const carga = idxCarga >= 0 ? (campos[idxCarga] || '').trim() : '';
        return { codigo, descricao, descricaoFornecedor, carga };
      })
      .filter((registro) => registro.codigo);

    textoProdutos.textContent = `Arquivo carregado: ${arquivo.name} (${produtosArquivo.length} produto(s) — identificador: ${relatorio.colunaIdentificadora})`;
    textoProdutos.classList.add('carregado');
    mostrarRelatorio(document.getElementById('relatorioProdutos'), relatorio);
    executarVerificacao();
  };
  leitor.onerror = () => {
    textoProdutos.textContent = 'Erro ao ler o arquivo. Tente novamente.';
    textoProdutos.classList.remove('carregado');
    mostrarRelatorio(document.getElementById('relatorioProdutos'), null);
  };
  leitor.readAsArrayBuffer(arquivo);
});

// ===== Utilitários =====

// Exibe o relatório de importação gerado por Importacao.parseArquivo.
// Usa textContent (nunca innerHTML) — conteúdo do arquivo é dado não confiável.
function mostrarRelatorio(alvo, relatorio) {
  if (!alvo) return;
  if (!relatorio) {
    alvo.textContent = '';
    return;
  }
  const linhas = [
    `📄 ${relatorio.arquivo}`,
    `Codificação: ${relatorio.codificacao}`,
    `Delimitador: ${relatorio.delimitador}`,
    `Linhas lidas: ${relatorio.linhasLidas}`,
    `Registros válidos: ${relatorio.registrosValidos}`,
    `Rejeitados: ${relatorio.registrosRejeitados}`,
    `Códigos duplicados: ${relatorio.codigosDuplicados}`,
    `Coluna identificadora: ${relatorio.colunaIdentificadora}`,
  ];
  if (relatorio.linhasCamposDivergentes > 0) {
    linhas.push(`Linhas com nº de campos divergente do cabeçalho: ${relatorio.linhasCamposDivergentes}`);
  }
  if (relatorio.rejeicoes.length > 0) {
    const exemplos = relatorio.rejeicoes.slice(0, 5).map((r) => `linha ${r.linha} (${r.motivo})`).join(', ');
    linhas.push(`Motivos de rejeição: ${exemplos}${relatorio.registrosRejeitados > 5 ? '…' : ''}`);
  }
  alvo.textContent = linhas.join('\n');
}

// Acha o índice da coluna cujo nome contém o texto procurado (ex: "SEQPRODUTO", "NORMA", "DESC")
function acharColuna(cabecalho, texto) {
  if (!cabecalho) return 0; // sem cabeçalho: usa a primeira coluna
  const indice = cabecalho.findIndex((coluna) =>
    coluna.toUpperCase().includes(texto.toUpperCase())
  );
  return indice;
}

// Acha o índice da coluna cujo nome é exatamente o informado (ex: "DESCRICAO_1")
function acharColunaExata(cabecalho, nome) {
  if (!cabecalho) return -1;
  return cabecalho.findIndex((coluna) => coluna.toUpperCase() === nome.toUpperCase());
}

// ===== Janela modal: Nova norma do Produto =====
const modalOverlay = document.getElementById('modalOverlay');
const modalProduto = document.getElementById('modalProduto');
const btnSalvar = document.getElementById('btnSalvar');
const btnCancelar = document.getElementById('btnCancelar');

// Campos obrigatórios (tudo, menos a Data de Fabricação)
const camposObrigatorios = [
  document.getElementById('campoNorma'),
  document.getElementById('campoAltura'),
  document.getElementById('campoLargura'),
  document.getElementById('campoProfundidade'),
  document.getElementById('campoPeso'),
  document.getElementById('campoDataValidade'),
];

let produtoSelecionado = null; // { codigo, descricao }
let linhaSelecionada = null;
// Normas já salvas no servidor: chave = SEQPRODUTO normalizado -> linha da API
let mapaNormasSalvas = new Map();

// A tabela do admin é apenas informativa: clicar em uma linha NÃO abre a
// janela "Nova norma do Produto" (removido a pedido do usuário em
// 26/12/2026 — o cadastramento de normas fica na página do cliente).

function abrirModal(produto) {
  // Limpa os campos
  [...camposObrigatorios, document.getElementById('campoDataFabricacao')]
    .forEach((campo) => (campo.value = ''));

  // Mostra qual produto está sendo editado
  modalProduto.textContent = produto.descricao
    ? `Produto: ${produto.codigo} — ${produto.descricao}`
    : `Produto: ${produto.codigo}`;

  atualizarBotaoSalvar();
  modalOverlay.hidden = false;
  camposObrigatorios[0].focus();
}

function fecharModal() {
  modalOverlay.hidden = true;
  produtoSelecionado = null;
  if (linhaSelecionada) {
    linhaSelecionada.classList.remove('selecionada');
    linhaSelecionada = null;
  }
}

// Só habilita o botão Salvar quando todos os campos obrigatórios estiverem preenchidos
function atualizarBotaoSalvar() {
  const preenchido = camposObrigatorios.every((campo) => campo.value.trim() !== '');
  btnSalvar.disabled = !preenchido;
}

camposObrigatorios.forEach((campo) => {
  campo.addEventListener('input', atualizarBotaoSalvar);
});

// Salvar: valida, grava no banco de dados (servidor) e fecha a janela
btnSalvar.addEventListener('click', async () => {
  if (btnSalvar.disabled || !produtoSelecionado) return;

  const norma = {
    seqproduto: produtoSelecionado.codigo,
    descricao: produtoSelecionado.descricao,
    norma: document.getElementById('campoNorma').value.trim(),
    altura: document.getElementById('campoAltura').value.trim(),
    largura: document.getElementById('campoLargura').value.trim(),
    profundidade: document.getElementById('campoProfundidade').value.trim(),
    peso: document.getElementById('campoPeso').value.trim(),
    dataFabricacao: document.getElementById('campoDataFabricacao').value.trim(),
    dataValidade: document.getElementById('campoDataValidade').value.trim(),
  };

  btnSalvar.disabled = true;

  try {
    const resposta = await fetch('/api/normas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(norma),
    });
    const resultado = await resposta.json();

    if (!resultado.ok) {
      btnSalvar.disabled = false;
      alert(resultado.erro || 'Erro ao salvar no banco de dados.');
      return;
    }

    // Atualiza o mapa local para que o produto conste como "com norma"
    mapaNormas.set(normalizar(norma.seqproduto), norma.norma);
    // Atualiza a linha da tabela com a norma recém-salva
    mapaNormasSalvas.set(normalizar(norma.seqproduto), {
      seqproduto: norma.seqproduto,
      descricao: norma.descricao,
      norma: norma.norma,
      altura: norma.altura,
      largura: norma.largura,
      profundidade: norma.profundidade,
      peso: norma.peso,
      data_fabricacao: norma.dataFabricacao,
      data_validade: norma.dataValidade,
    });
    renderizarTabela();
    fecharModal();
  } catch (erro) {
    btnSalvar.disabled = false;
    alert('Não foi possível conectar ao servidor.');
  }
});

// Cancelar: fecha a janela imediatamente
btnCancelar.addEventListener('click', fecharModal);

// Clicar fora da janela também fecha
modalOverlay.addEventListener('click', (evento) => {
  if (evento.target === modalOverlay) fecharModal();
});

// Tecla ESC fecha a janela
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !modalOverlay.hidden) fecharModal();
});

// ===== Envia o resultado da verificação para o servidor =====
async function sincronizarServidor(semNorma) {
  const produtos = semNorma.map((p) => ({
    seqproduto: p.codigo,
    descricao: p.descricao,
    carga: p.carga,
    fornecedor: p.descricaoFornecedor,
  }));

  try {
    const resposta = await fetch('/api/verificacao', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': window.tokenCSRF || '',
      },
      body: JSON.stringify({ produtos }),
    });

    // Sessão expirada/inválida: orienta o administrador a entrar de novo
    if (resposta.status === 401 || resposta.status === 403) {
      statusSinc.textContent = '🔒 Sessão inválida ou expirada. Faça login novamente.';
      setTimeout(() => { window.location.href = '/login-admin'; }, 2000);
      return;
    }

    const resultado = await resposta.json();

    if (resultado.ok) {
      statusSinc.textContent = `☁️ Sincronizado com o servidor (${produtos.length} registro(s)).`;
      // Recarrega as colunas de norma com o que o cliente já salvou
      atualizarNormasSalvas();
    } else {
      statusSinc.textContent = '⚠️ O servidor não aceitou a sincronização.';
    }
  } catch (erro) {
    statusSinc.textContent = '⚠️ Sem servidor: os dados ficam apenas neste navegador.';
  }
}

// ===== Preenche uma caixa de seleção com valores únicos =====
function preencherSelecao(seletor, valores) {
  // Remove repetições mantendo a ordem de origem
  const unicos = [...new Set(valores.filter((v) => v && v.length > 0))];

  // Preserva a seleção atual, se ainda existir na nova lista
  const anterior = seletor.value;

  seletor.innerHTML = '';

  // Primeira opção: mostra todos os itens (sem filtro)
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
}

// ===== Renderiza a tabela filtrando pela carga e/ou fornecedor selecionado =====
function renderizarTabela() {
  corpoTabela.innerHTML = '';

  if (produtosSemNormaAtual.length === 0) return;

  const cargaSelecionada = selCarga.value;
  const fornecedorSelecionado = selFornecedor.value;

  const filtrados = produtosSemNormaAtual.filter((produto) => {
    const okCarga = !cargaSelecionada || produto.carga === cargaSelecionada;
    const okFornecedor = !fornecedorSelecionado || produto.descricaoFornecedor === fornecedorSelecionado;
    return okCarga && okFornecedor;
  });

  const temFiltro = cargaSelecionada || fornecedorSelecionado;
  resultadoInfo.textContent = temFiltro
    ? `🔍 ${filtrados.length} produto(s) sem norma${cargaSelecionada ? ` da carga ${cargaSelecionada}` : ''}${fornecedorSelecionado ? ` do fornecedor ${fornecedorSelecionado}` : ''}:`
    : `🔍 ${filtrados.length} produto(s) sem norma encontrado(s) em ${arquivoBanco.name}:`;

  filtrados.forEach((produto) => {
    const linha = document.createElement('tr');
    linha.dataset.indice = produtosSemNormaAtual.indexOf(produto);

    const celulaCodigo = document.createElement('td');
    celulaCodigo.textContent = produto.codigo;

    const celulaDescricao = document.createElement('td');
    celulaDescricao.textContent = produto.descricao;

    linha.appendChild(celulaCodigo);
    linha.appendChild(celulaDescricao);

    // Colunas de norma: carregadas com as informações salvas pelo cliente
    const salvas = mapaNormasSalvas.get(normalizar(String(produto.codigo)));
    const valores = salvas
      ? [
          salvas.norma || '',
          salvas.altura || '',
          salvas.largura || '',
          salvas.profundidade || '',
          salvas.peso || '',
          salvas.data_fabricacao || '',
          salvas.data_validade || '',
        ]
      : ['', '', '', '', '', '', ''];

    valores.forEach((valor) => {
      const celula = document.createElement('td');
      celula.textContent = valor;
      linha.appendChild(celula);
    });

    corpoTabela.appendChild(linha);
  });
}

// ===== Busca as normas já salvas no servidor e atualiza a tabela =====
async function atualizarNormasSalvas() {
  try {
    const resposta = await fetch('/api/produtos');
    const resultado = await resposta.json();
    if (!resultado.ok) return;

    mapaNormasSalvas = new Map();
    (resultado.produtos || []).forEach((produto) => {
      mapaNormasSalvas.set(normalizar(String(produto.seqproduto)), produto);
    });

    renderizarTabela();
  } catch (erro) {
    // Sem servidor: as colunas de norma ficam vazias
  }
}

// Ao mudar as caixas de seleção, a tabela é recarregada com o filtro
selCarga.addEventListener('change', renderizarTabela);
selFornecedor.addEventListener('change', renderizarTabela);

// Atualização ao vivo das normas salvas pelo cliente (a cada 15 s),
// assim a tabela do admin reflete o que foi cadastrado na página do cliente
// sem precisar rodar a verificação de novo.
setInterval(() => {
  if (produtosSemNormaAtual.length > 0) atualizarNormasSalvas();
}, 15000);

// Normalização para comparação flexível (minúsculas, sem acentos)
function normalizar(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// ===== API de busca usada pelo módulo solicitacoes.js =====
// Retorna a linha completa do banco de dados (CadastroLogistico.txt) cujo
// SEQPRODUTO corresponde ao código informado, ou null se não houver.
window.buscarNoBanco = function (codigo) {
  const chave = normalizar(String(codigo || '').trim());
  return mapaBancoCompleto.get(chave) || null;
};

// Indica se algum banco de dados já foi carregado
window.temBancoCarregado = function () {
  return mapaBancoCompleto.size > 0;
};

// ===== Verificação principal =====
function executarVerificacao() {
  corpoTabela.innerHTML = '';

  if (mapaNormas.size === 0 || produtosArquivo.length === 0) {
    resultadoInfo.textContent =
      'Carregue o banco de dados e o arquivo de produtos para iniciar a verificação.';
    return;
  }

  // Regra: produto entra na tabela se:
  //   1) o SEQPRODUTO NÃO existe no banco de dados, ou
  //   2) o SEQPRODUTO existe mas o campo NORMA da linha está vazio
  const semNorma = produtosArquivo.filter((produto) => {
    const chave = normalizar(produto.codigo);
    const norma = mapaNormas.get(chave);
    return norma === undefined || normalizar(norma) === '';
  });

  // Guarda a lista atual para o clique nas linhas da tabela
  produtosSemNormaAtual = semNorma;

  // Sincroniza o resultado da verificação com o servidor (banco central)
  sincronizarServidor(semNorma);

  // Preenche as caixas de seleção com valores únicos (sem repetição)
  preencherSelecao(selCarga, semNorma.map((p) => p.carga));
  preencherSelecao(selFornecedor, semNorma.map((p) => p.descricaoFornecedor));

  if (semNorma.length === 0) {
    resultadoInfo.textContent =
      '✅ Todos os produtos possuem SEQPRODUTO e norma preenchidos no banco de dados.';
    return;
  }

  // Desenha a tabela respeitando os filtros das caixas de seleção
  renderizarTabela();
}