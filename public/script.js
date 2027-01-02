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
      await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf-token': window.tokenCSRF || '' } });
    } catch (erro) {
      // mesmo sem servidor, encerra a sessão local redirecionando
    }
    window.location.href = '/login-admin';
  });
}


obterTokenCSRF();

// ===== Controles administrativos da página do cliente =====
const btnVisibilidadeCliente = document.getElementById('btnVisibilidadeCliente');
const btnLimparHistorico = document.getElementById('btnLimparHistorico');
const statusAdministracao = document.getElementById('statusAdministracao');
let clienteVisivel = true;

async function atualizarEstadoVisibilidade() {
  try {
    const resposta = await fetch('/api/produtos');
    const dados = await resposta.json();
    if (!resposta.ok || !dados.ok) throw new Error();
    clienteVisivel = dados.cliente_visivel !== false;
    btnVisibilidadeCliente.textContent = clienteVisivel
      ? '🙈 Limpar visualização do cliente'
      : '👁️ Restaurar visualização do cliente';
  } catch (erro) {
    btnVisibilidadeCliente.textContent = 'Estado da visualização indisponível';
    btnVisibilidadeCliente.disabled = true;
  }
}

btnVisibilidadeCliente.addEventListener('click', async () => {
  btnVisibilidadeCliente.disabled = true;
  try {
    await obterTokenCSRF();
    const resposta = await fetch('/api/admin/cliente/visibilidade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.tokenCSRF || '' },
      body: JSON.stringify({ visivel: !clienteVisivel }),
    });
    const dados = await resposta.json();
    if (!resposta.ok || !dados.ok) throw new Error(dados.erro || 'Não foi possível alterar a visualização.');
    clienteVisivel = dados.visivel;
    statusAdministracao.textContent = clienteVisivel
      ? 'A visualização do cliente foi restaurada. Os dados foram preservados.'
      : 'A tabela do cliente foi ocultada. Nenhum dado foi apagado.';
    await atualizarEstadoVisibilidade();
  } catch (erro) {
    statusAdministracao.textContent = erro.message || 'Falha ao alterar a visualização.';
  } finally {
    btnVisibilidadeCliente.disabled = false;
  }
});

btnLimparHistorico.addEventListener('click', async () => {
  if (!window.confirm('ATENÇÃO: esta ação apagará produtos enviados, normas cadastradas e solicitações. A auditoria será preservada. Deseja continuar?')) return;
  const senha = window.prompt('Digite a senha administrativa para confirmar a limpeza definitiva:');
  if (senha === null) return;
  if (!senha) {
    statusAdministracao.textContent = 'A senha é obrigatória.';
    return;
  }
  btnLimparHistorico.disabled = true;
  try {
    await obterTokenCSRF();
    const resposta = await fetch('/api/admin/limpar-historico', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.tokenCSRF || '' },
      body: JSON.stringify({ senha }),
    });
    const dados = await resposta.json();
    if (!resposta.ok || !dados.ok) throw new Error(dados.erro || 'Não foi possível limpar o histórico.');
    statusAdministracao.textContent =
      'Histórico limpo: ' + dados.removidos.produtos + ' produto(s), ' +
      dados.removidos.normas + ' norma(s) e ' + dados.removidos.solicitacoes +
      ' solicitação(ões). A auditoria foi preservada.';
    await atualizarEstadoVisibilidade();
    await atualizarNormasSalvas();
  } catch (erro) {
    statusAdministracao.textContent = erro.message || 'Falha ao limpar o histórico.';
  } finally {
    btnLimparHistorico.disabled = false;
  }
});

atualizarEstadoVisibilidade();

// ===== Impressão administrativa de todas as normas cadastradas =====
const btnImprimirNormas = document.getElementById('btnImprimirNormas');
const areaImpressao = document.getElementById('areaImpressao');
const corpoImpressao = document.getElementById('corpoImpressao');

btnImprimirNormas.addEventListener('click', async () => {
  btnImprimirNormas.disabled = true;
  try {
    const resposta = await fetch('/api/normas/relatorio');
    const resultado = await resposta.json();
    if (!resposta.ok || !resultado.ok) throw new Error(resultado.erro || 'Não foi possível gerar o relatório.');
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
      statusAdministracao.textContent = 'Ainda não existem normas cadastradas para impressão.';
      return;
    }
    document.getElementById('dataRelatorio').textContent =
      'Emitido em ' + new Date().toLocaleString('pt-BR');
    areaImpressao.hidden = false;
    window.print();
    areaImpressao.hidden = true;
  } catch (erro) {
    statusAdministracao.textContent = erro.message || 'Falha ao gerar relatório.';
  } finally {
    btnImprimirNormas.disabled = false;
  }
});


// ===== Estado dos arquivos =====
let mapaNormas = new Map(); // chave: SEQPRODUTO -> valor: campo NORMA (ou '' se não houver)
let mapaBancoCompleto = new Map(); // chave: SEQPRODUTO normalizado -> primeira linha completa do cadastro
let cadastroParaCruzamento = []; // mantém todas as linhas válidas, inclusive duplicidades para relatório
let produtosArquivo = [];   // registros do arquivo de pesquisa: { codigo, descricao }
let produtosSemNormaAtual = []; // lista exibida na tabela (para o clique nas linhas)
let arquivoBanco = null;
let arquivoProdutos = null;
let bytesBanco = null;     // últimos bytes do banco carregado (prévia ao mudar codificação)
let bytesProdutos = null;  // últimos bytes do arquivo de produtos (prévia ao mudar codificação)

const textoBanco = document.querySelector('#btnArquivo').previousElementSibling;
const textoProdutos = document.querySelector('#btnProdutos').previousElementSibling;
const resultadoInfo = document.getElementById('resultadoInfo');
const statusSinc = document.getElementById('statusSinc');
const corpoTabela = document.getElementById('corpoTabela');
const botoesFiltroExcel = Array.from(document.querySelectorAll('.botao-filtro-excel'));
const filtrosExcelSelecionados = new Map();
let menuFiltroAberto = null;
let ordenacaoFiltroExcel = null;
const statusFiltrosColunas = document.getElementById('statusFiltrosColunas');
const btnLimparFiltrosColunas = document.getElementById('btnLimparFiltrosColunas');
const btnEnviarSelecionados = document.getElementById('btnEnviarSelecionados');
const chkSelecionarFiltrados = document.getElementById('chkSelecionarFiltrados');
if (btnEnviarSelecionados) btnEnviarSelecionados.addEventListener('click', enviarProdutosSelecionados);
if (chkSelecionarFiltrados) chkSelecionarFiltrados.addEventListener('change', () => {
  produtosVisiveisAtual.forEach((produto) => {
    if (chkSelecionarFiltrados.checked) produtosSelecionadosEnvio.add(produto);
    else produtosSelecionadosEnvio.delete(produto);
  });
  renderizarTabela();
});

const btnExecutarVerificacao = document.getElementById('btnExecutarVerificacao');
if (btnExecutarVerificacao) {
  btnExecutarVerificacao.addEventListener('click', executarVerificacao);
  btnExecutarVerificacao.disabled = true;
}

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
    bytesBanco = new Uint8Array(ev.target.result);
    atualizarPrevia(document.getElementById('previaBanco'), bytesBanco, document.getElementById('selCodBanco'));
    // Processamento extraído para processarBanco(): reexecutado também quando
    // a codificação é alterada manualmente.
    if (processarBanco(bytesBanco, arquivo.name)) {
      executarVerificacao();
    }
  };
  leitor.onerror = () => {
    textoBanco.textContent = 'Erro ao ler o arquivo. Tente novamente.';
    textoBanco.classList.remove('carregado');
    bytesBanco = null;
    atualizarPrevia(document.getElementById('previaBanco'), null, null);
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
    bytesProdutos = new Uint8Array(ev.target.result);
    atualizarPrevia(document.getElementById('previaProdutos'), bytesProdutos, document.getElementById('selCodProdutos'));
    // Processamento extraído para processarProdutos(): reexecutado também
    // quando a codificação é alterada manualmente.
    processarProdutos(bytesProdutos, arquivo.name);
    executarVerificacao();
  };
  leitor.onerror = () => {
    textoProdutos.textContent = 'Erro ao ler o arquivo. Tente novamente.';
    textoProdutos.classList.remove('carregado');
    bytesProdutos = null;
    atualizarPrevia(document.getElementById('previaProdutos'), null, null);
    mostrarRelatorio(document.getElementById('relatorioProdutos'), null);
  };
  leitor.readAsArrayBuffer(arquivo);
});

// Quando o usuário muda a codificação manualmente: refaz a prévia E
// reprocessa os bytes em memória com a nova codificação — dados em memória,
// relatório e status do arquivo ficam sempre coerentes com a codificação
// selecionada. A verificação de produtos NÃO é reexecutada automaticamente
// (o fluxo normal de verificação é mantido).
document.getElementById('selCodBanco').addEventListener('change', () => {
  atualizarPrevia(document.getElementById('previaBanco'), bytesBanco, document.getElementById('selCodBanco'));
  if (bytesBanco) {
    processarBanco(bytesBanco, arquivoBanco ? arquivoBanco.name : '(arquivo)');
    invalidarResultadoVerificacao('A codificação do banco foi alterada. Execute novamente a verificação para atualizar os resultados.');
  }
});
document.getElementById('selCodProdutos').addEventListener('change', () => {
  atualizarPrevia(document.getElementById('previaProdutos'), bytesProdutos, document.getElementById('selCodProdutos'));
  if (bytesProdutos) {
    processarProdutos(bytesProdutos, arquivoProdutos ? arquivoProdutos.name : '(arquivo)');
    invalidarResultadoVerificacao('A codificação do arquivo de produtos foi alterada. Execute novamente a verificação para atualizar os resultados.');
  }
});

function invalidarResultadoVerificacao(mensagem) {
  produtosSemNormaAtual = [];
  produtosSelecionadosEnvio.clear();
  corpoTabela.innerHTML = '';
  resultadoInfo.textContent = mensagem;
  if (statusSinc) statusSinc.textContent = '';
  const botao = document.getElementById('btnExecutarVerificacao');
  if (botao) botao.disabled = mapaNormas.size === 0 || produtosArquivo.length === 0;
}

// Processa os bytes do banco (CadastroLogistico.txt) com a codificação
// selecionada em selCodBanco: reconstrói os mapas usados pela verificação e
// pelo módulo de solicitações, atualiza o relatório e o status visual.
// NÃO executa a verificação de produtos. Retorna true quando a importação
// é bem-sucedida.
function processarBanco(bytes, nomeArquivo) {
  const codificacao = document.getElementById('selCodBanco').value;
  const resultado = window.Importacao.parseArquivo(bytes, nomeArquivo, { codificacao, preservarDuplicados: true });
  if (!resultado.ok) {
    mapaNormas = new Map();
    mapaBancoCompleto = new Map();
    cadastroParaCruzamento = [];
    textoBanco.textContent = `⚠️ ${resultado.erro}`;
    textoBanco.classList.remove('carregado');
    mostrarRelatorio(document.getElementById('relatorioBanco'), null);
    if (btnExecutarVerificacao) btnExecutarVerificacao.disabled = true;
    document.dispatchEvent(new CustomEvent('banco-carregado'));
    return false;
  }
  const { cabecalho, linhas, idxIdentificador, relatorio } = resultado;

  // Índice da coluna identificadora reconhecida no cabeçalho (SEQPRODUTO ou CODIGO)
  const idxSeq = idxIdentificador;
  const idxNorma = acharColuna(cabecalho, 'NORMA');
  // Índices usados pela busca do módulo "Solicitações de alteração de norma"
  const idxDescCompleta = acharColunaExata(cabecalho, 'DESCCOMPLETA');
  const idxAltura = acharColunaExata(cabecalho, 'ALTURA');
  const idxLargura = acharColunaExata(cabecalho, 'LARGURA');
  const idxProfundidade = acharColunaExata(cabecalho, 'PROFUND');
  const idxPeso = acharColunaExata(cabecalho, 'PESOBRUTO');
  const idxPaleteLastro = acharColunaExata(cabecalho, 'PALETELASTRO');
  const idxPaleteAltura = acharColunaExata(cabecalho, 'PALETEALTURA');
  const idxFabricacao = acharColuna(cabecalho, 'FABRIC');
  const idxValidade = acharColuna(cabecalho, 'VALID');

  mapaNormas = new Map();
  mapaBancoCompleto = new Map();
  cadastroParaCruzamento = [];
  linhas.forEach((campos) => {
    // Pega o valor da coluna SEQPRODUTO da linha
    const seq = idxSeq >= 0 ? (campos[idxSeq] || '').trim() : '';
    if (seq) {
      const campo = (indice) => (indice >= 0 ? (campos[indice] || '').trim() : '');
      cadastroParaCruzamento.push({
        seqproduto: seq, desccompleta: campo(idxDescCompleta), paletelastro: campo(idxPaleteLastro),
        paletealtura: campo(idxPaleteAltura), altura: campo(idxAltura), largura: campo(idxLargura),
        profund: campo(idxProfundidade), pesobruto: campo(idxPeso),
      });
      // Guarda SEQPRODUTO -> valor do campo NORMA ('' se a coluna não existir ou estiver vazia)
      const norma = idxNorma >= 0 ? (campos[idxNorma] || '').trim() : '';
      if (!mapaNormas.has(normalizar(seq))) mapaNormas.set(normalizar(seq), norma);

      // Guarda a linha completa para a busca por código (módulo de solicitações)
      if (!mapaBancoCompleto.has(normalizar(seq))) mapaBancoCompleto.set(normalizar(seq), {
        seqproduto: seq,
        desccompleta: campo(idxDescCompleta),
        norma,
        altura: campo(idxAltura),
        largura: campo(idxLargura),
        profundidade: campo(idxProfundidade),
        peso: campo(idxPeso),
        paletelastro: campo(idxPaleteLastro),
        paletealtura: campo(idxPaleteAltura),
        pesobruto: campo(idxPeso),
        dataFabricacao: campo(idxFabricacao),
        dataValidade: campo(idxValidade),
      });
    }
  });

  // Avisa o módulo de solicitações que o banco foi (re)carregado,
  // para que uma busca em andamento seja refeita, se houver valor na caixa
  document.dispatchEvent(new CustomEvent('banco-carregado'));

  textoBanco.textContent = `Banco carregado: ${nomeArquivo} (${mapaNormas.size} registro(s) com ${relatorio.colunaIdentificadora})`;
  textoBanco.classList.add('carregado');
  if (btnExecutarVerificacao) btnExecutarVerificacao.disabled = mapaNormas.size === 0 || produtosArquivo.length === 0;
  mostrarRelatorio(document.getElementById('relatorioBanco'), relatorio);
  return true;
}

// Processa os bytes do arquivo de produtos com a codificação selecionada em
// selCodProdutos: reconstrói produtosArquivo (usado pela verificação),
// atualiza o relatório e o status visual. Retorna true quando a importação é
// bem-sucedida.
function processarProdutos(bytes, nomeArquivo) {
  const codificacao = document.getElementById('selCodProdutos').value;
  const resultado = window.Importacao.parseArquivo(bytes, nomeArquivo, { codificacao, preservarDuplicados: true, permitirIdentificadorVazio: true });
  if (!resultado.ok) {
    produtosArquivo = [];
    textoProdutos.textContent = `⚠️ ${resultado.erro}`;
    textoProdutos.classList.remove('carregado');
    mostrarRelatorio(document.getElementById('relatorioProdutos'), null);
    if (btnExecutarVerificacao) btnExecutarVerificacao.disabled = true;
    return false;
  }
  const { cabecalho, linhas, idxIdentificador, relatorio } = resultado;

  // Índice da coluna identificadora reconhecida no cabeçalho (SEQPRODUTO ou CODIGO)
  const idxSeq = idxIdentificador;
  // Coluna da descrição da tabela: procura "DESCRICAO_1" exata; se não existir, cai no que contiver "DESC"
  const idxDesc = acharColunaExata(cabecalho, 'DESCRICAO_1');
  const idxDescFallback = idxDesc >= 0 ? idxDesc : acharColuna(cabecalho, 'DESC');
  // O filtro Fornecedor deve usar exclusivamente a coluna FORNECEDOR da Programação.
  const idxFornecedor = acharColunaExata(cabecalho, 'FORNECEDOR');
  const idxCarga = acharColuna(cabecalho, 'CARGA');
  const idxDataAgenda = acharColuna(cabecalho, 'DATA DA AGENDA');
  const idxSenha = acharColunaExata(cabecalho, 'SENHA');

  produtosArquivo = linhas
    .map((campos) => {
      const codigo = idxSeq >= 0 ? (campos[idxSeq] || '').trim() : '';
      // Coluna "DESCRICAO_1": alimenta a tabela de produtos sem norma
      const descricao = idxDescFallback >= 0 ? (campos[idxDescFallback] || '').trim() : '';
      // Coluna "FORNECEDOR": alimenta o filtro Fornecedor
      const descricaoFornecedor = idxFornecedor >= 0 ? (campos[idxFornecedor] || '').trim() : '';
      const carga = idxCarga >= 0 ? (campos[idxCarga] || '').trim() : '';
      const dataRecebimento = idxDataAgenda >= 0 ? (campos[idxDataAgenda] || '').trim() : '';
      const senha = idxSenha >= 0 ? String(campos[idxSenha] ?? '').trim() : '';
      return { codigo, descricao, descricaoFornecedor, carga, dataRecebimento, senha };
    })
;

  textoProdutos.textContent = `Arquivo carregado: ${nomeArquivo} (${produtosArquivo.length} produto(s) — identificador: ${relatorio.colunaIdentificadora})`;
  textoProdutos.classList.add('carregado');
  if (btnExecutarVerificacao) btnExecutarVerificacao.disabled = mapaNormas.size === 0 || produtosArquivo.length === 0;
  mostrarRelatorio(document.getElementById('relatorioProdutos'), relatorio);
  return true;
}

// ===== Utilitários =====

// Prévia controlada da importação: codificação, delimitador e uma amostra
// curta do conteúdo decodificado (conferência visual de acentos). Usa
// textContent (nunca innerHTML) — conteúdo do arquivo é dado não confiável.
// É refeita quando o usuário muda a codificação manualmente.
function atualizarPrevia(elPrevia, bytes, selCodificacao) {
  if (!elPrevia) return;
  elPrevia.textContent = '';
  if (!bytes || !selCodificacao) return;
  try {
    const { texto, codificacao } = window.Importacao.decodificar(bytes, selCodificacao.value);
    const delimitador = window.Importacao.nomeDelimitador(window.Importacao.detectarDelimitador(texto));
    const amostra = window.Importacao.previaAmostra(texto, 160);
    elPrevia.textContent = `Prévia — Codificação: ${codificacao} | Delimitador: ${delimitador}\nAmostra: ${amostra}`;
  } catch (erro) {
    elPrevia.textContent = `⚠️ Prévia indisponível: ${erro.message || erro}`;
  }
}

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
    `Registros lidos: ${relatorio.linhasLidas}`,
    `Registros válidos: ${relatorio.registrosValidos}`,
    `Rejeitados: ${relatorio.registrosRejeitados}`,
    `Códigos duplicados: ${relatorio.codigosDuplicados}`,
    `Coluna identificadora: ${relatorio.colunaIdentificadora}`,
    ...(relatorio.linhaCabecalho ? [`Cabeçalho localizado na linha ${relatorio.linhaCabecalho}`] : []),
  ];
  if (relatorio.linhasCamposDivergentes > 0) {
    linhas.push(`Registros com nº de campos divergente do cabeçalho: ${relatorio.linhasCamposDivergentes}`);
  }
  if (relatorio.rejeicoes.length > 0) {
    const exemplos = relatorio.rejeicoes.slice(0, 5).map((r) => `registro ${r.registro} (${r.motivo})`).join(', ');
    linhas.push(`Motivos de rejeição: ${exemplos}${relatorio.registrosRejeitados > 5 ? '…' : ''}`);
  }
  if (relatorio.registrosMalformadosAspas > 0) {
    const exemplos = relatorio.exemplosMalformadosAspas.slice(0, 5).map((m) => `registro ${m.registro} (${m.motivo})`).join(', ');
    linhas.push(`Registros REJEITADOS por aspas malformadas (descartados): ${relatorio.registrosMalformadosAspas} — ${exemplos}${relatorio.registrosMalformadosAspas > 5 ? '…' : ''}`);
  }
  if (relatorio.codigosDuplicados > 0) {
    const lista = relatorio.codigosDuplicadosLista || [];
    const codigos = lista.slice(0, 10).map((d) => d.codigo).join(', ');
    linhas.push(`Códigos duplicados (1º registro preservado): ${codigos}${relatorio.codigosDuplicados > 10 ? '…' : ''}`);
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
const produtosSelecionadosEnvio = new Set(); // identidade por objeto, independente de filtro/ordenação
let produtosVisiveisAtual = [];
// Busca na coleção usada pela tabela principal e devolve os valores exibidos.
window.buscarProdutoNaTabelaPrincipal = function (codigo) {
  const chave = normalizar(String(codigo || '').trim());
  if (!chave) return null;
  const produto = produtosSemNormaAtual.find((item) =>
    normalizar(String(item.codigo || '').trim()) === chave
  );
  if (!produto) return null;
  const salvo = mapaNormasSalvas.get(chave);
  return {
    seqproduto: String(produto.codigo || '').trim(),
    desccompleta: produto.descricao || '',
    norma: salvo?.norma || produto.norma || '',
    altura: salvo?.altura || produto.altura || '',
    largura: salvo?.largura || produto.largura || '',
    profundidade: salvo?.profundidade || produto.profundidade || '',
    peso: salvo?.peso || produto.peso || '',
    dataFabricacao: salvo?.data_fabricacao || produto.dataFabricacao || '',
    dataValidade: salvo?.data_validade || produto.dataValidade || '',
  };
};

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
  if (produtosSemNormaAtual.length === 0) {
    produtosVisiveisAtual = [];
    atualizarControlesSelecao();
    return;
  }

  const filtrosAtivos = Array.from({ length: 12 }, (_, indice) => filtrosExcelSelecionados.get(indice) || new Set());

  const filtrados = produtosSemNormaAtual.filter((produto) => {
    const salvo = mapaNormasSalvas.get(normalizar(String(produto.codigo || '').trim()));
    const valoresColunas = [produto.senha, produto.descricaoFornecedor, produto.codigo, produto.descricao,
      salvo?.norma || produto.norma, salvo?.altura || produto.altura,
      salvo?.largura || produto.largura, salvo?.profundidade || produto.profundidade,
      salvo?.peso || produto.peso, salvo?.data_fabricacao || produto.dataFabricacao,
      salvo?.data_validade || produto.dataValidade, produto.dataRecebimento];
    return filtrosAtivos.every((criterios, indice) =>
      !filtrosExcelSelecionados.has(indice) || criterios.has(String(valoresColunas[indice] ?? '').trim()));
  });

  const quantidadeFiltrosColunas = filtrosAtivos.reduce((total, criterios) => total + criterios.size, 0);
  const temFiltro = quantidadeFiltrosColunas > 0;
  if (statusFiltrosColunas) statusFiltrosColunas.textContent = quantidadeFiltrosColunas ? `${quantidadeFiltrosColunas} valor(es) selecionado(s) em filtros ativos.` : 'Abra a seta de cada coluna para pesquisar, selecionar vários valores e ordenar.';
  botoesFiltroExcel.forEach((botao) => { const ativo = (filtrosExcelSelecionados.get(Number(botao.dataset.coluna))?.size || 0) > 0; botao.classList.toggle('ativo', ativo); botao.setAttribute('aria-expanded', String(menuFiltroAberto === Number(botao.dataset.coluna))); });
  resultadoInfo.textContent = temFiltro
    ? `🔍 ${filtrados.length} produto(s) exibido(s) com filtros de coluna.`
    : `🔎 ${filtrados.length} produto(s) exibido(s) da Programação de Entregas.`;

  if (ordenacaoFiltroExcel) {
    const { indice, direcao } = ordenacaoFiltroExcel;
    const propriedadesOrdenacao = ['senha','descricaoFornecedor','codigo','descricao','norma','altura','largura','profundidade','peso','dataFabricacao','dataValidade','dataRecebimento'];
    filtrados.sort((a,b) => {
      const va = mapaNormasSalvas.get(normalizar(String(a.codigo || '').trim()));
      const vb = mapaNormasSalvas.get(normalizar(String(b.codigo || '').trim()));
      const valorA = indice >= 4 ? [va?.norma || a.norma, va?.altura || a.altura, va?.largura || a.largura, va?.profundidade || a.profundidade, va?.peso || a.peso, va?.data_fabricacao || a.dataFabricacao, va?.data_validade || a.dataValidade, a.dataRecebimento][indice - 4] : a[propriedadesOrdenacao[indice]];
      const valorB = indice >= 4 ? [vb?.norma || b.norma, vb?.altura || b.altura, vb?.largura || b.largura, vb?.profundidade || b.profundidade, vb?.peso || b.peso, vb?.data_fabricacao || b.dataFabricacao, vb?.data_validade || b.dataValidade, b.dataRecebimento][indice - 4] : b[propriedadesOrdenacao[indice]];
      return String(valorA ?? '').localeCompare(String(valorB ?? ''),'pt-BR',{numeric:true,sensitivity:'base'}) * direcao;
    });
  }

  produtosVisiveisAtual = filtrados;
  filtrados.forEach((produto) => {
    const salvo = mapaNormasSalvas.get(normalizar(String(produto.codigo || '').trim()));
    const linha = document.createElement('tr');

    const celulaSelecao = document.createElement('td');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'checkbox-envio-produto';
    checkbox.checked = produtosSelecionadosEnvio.has(produto);
    checkbox.setAttribute('aria-label', `Selecionar produto ${produto.codigo} para envio`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) produtosSelecionadosEnvio.add(produto);
      else produtosSelecionadosEnvio.delete(produto);
      atualizarControlesSelecao();
    });
    celulaSelecao.appendChild(checkbox);
    linha.appendChild(celulaSelecao);

    const celulaSenha = document.createElement('td');
    celulaSenha.textContent = produto.senha || '';
    const celulaFornecedor = document.createElement('td');
    celulaFornecedor.textContent = produto.descricaoFornecedor || '';
    const celulaCodigo = document.createElement('td');
    celulaCodigo.textContent = produto.codigo;
    const celulaDescricao = document.createElement('td');
    celulaDescricao.textContent = produto.descricao;
    if (!produto.encontrado) celulaDescricao.classList.add('item-nao-encontrado');
    linha.append(celulaSenha, celulaFornecedor, celulaCodigo, celulaDescricao);

    const valores = [
      salvo?.norma || produto.norma, salvo?.altura || produto.altura,
      salvo?.largura || produto.largura, salvo?.profundidade || produto.profundidade,
      salvo?.peso || produto.peso, salvo?.data_fabricacao || produto.dataFabricacao,
      salvo?.data_validade || produto.dataValidade, produto.dataRecebimento
    ];
    valores.forEach((valor) => {
      const celula = document.createElement('td');
      celula.textContent = valor || '';
      linha.appendChild(celula);
    });
    const status = document.createElement('td');
    status.textContent = salvo ? (salvo.norma ? 'Concluído' : 'Enviado · aguardando') : 'Não enviado';
    status.className = salvo ? (salvo.norma ? 'status-produto-concluido' : 'status-produto-enviado') : 'status-produto-pendente';
    linha.appendChild(status);
    corpoTabela.appendChild(linha);
  });
  atualizarControlesSelecao();
}

function atualizarControlesSelecao() {
  const quantidade = produtosSelecionadosEnvio.size;
  if (btnEnviarSelecionados) {
    btnEnviarSelecionados.disabled = quantidade === 0;
    btnEnviarSelecionados.textContent = `Enviar selecionados para o cliente (${quantidade})`;
  }
  if (chkSelecionarFiltrados) {
    chkSelecionarFiltrados.checked = produtosVisiveisAtual.length > 0 &&
      produtosVisiveisAtual.every((produto) => produtosSelecionadosEnvio.has(produto));
  }
}

async function enviarProdutosSelecionados() {
  const selecionados = [...produtosSelecionadosEnvio]
    .filter((produto) => produtosSemNormaAtual.includes(produto) && String(produto.codigo || '').trim());
  if (!selecionados.length) {
    statusSinc.textContent = 'Selecione ao menos um produto com código válido.';
    return;
  }
  btnEnviarSelecionados.disabled = true;
  statusSinc.textContent = `Enviando ${selecionados.length} produto(s) para a página do cliente...`;
  try {
    const resposta = await fetch('/api/produtos/enviar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.tokenCSRF || '' },
      body: JSON.stringify({ produtos: selecionados.map((p) => ({
        seqproduto: p.codigo, descricao: p.descricao, senha: p.senha,
        carga: p.carga, fornecedor: p.descricaoFornecedor
      })) })
    });
    if (resposta.status === 401 || resposta.status === 403) {
      statusSinc.textContent = '🔒 Sessão inválida ou token de segurança expirado. Faça login novamente.';
      setTimeout(() => { window.location.href = '/login-admin'; }, 1800);
      return;
    }
    const resultado = await resposta.json();
    if (!resposta.ok || !resultado.ok) throw new Error(resultado.erro || 'Falha no envio.');
    statusSinc.textContent = `☁️ ${resultado.recebidos} novo(s) produto(s) enviado(s). ${resultado.selecionados} selecionado(s) processado(s).`;
    produtosSelecionadosEnvio.clear();
    await atualizarNormasSalvas();
  } catch (erro) {
    statusSinc.textContent = `⚠️ Não foi possível enviar os produtos: ${erro.message}`;
  } finally {
    atualizarControlesSelecao();
  }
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

// Menus de filtro no estilo Excel: pesquisa, seleção múltipla e ordenação.
function fecharMenuFiltroExcel() {
  document.querySelectorAll('.menu-filtro-excel').forEach((menu) => menu.remove());
  menuFiltroAberto = null;
  botoesFiltroExcel.forEach((botao) => botao.setAttribute('aria-expanded', 'false'));
}

function abrirMenuFiltroExcel(indice, botao) {
  if (menuFiltroAberto === indice) { fecharMenuFiltroExcel(); return; }
  fecharMenuFiltroExcel();
  menuFiltroAberto = indice;
  const nomes = ['SENHA','FORNECEDOR','COD PRODUTO','DESC PRODUTO','NORMA','ALTURA','LARGURA','PROFUNDIDADE','PESO','DATA FABRICAÇÃO','DATA VALIDADE','DATA RECEBIMENTO'];
  const propriedades = ['senha','descricaoFornecedor','codigo','descricao','norma','altura','largura','profundidade','peso','dataFabricacao','dataValidade','dataRecebimento'];
  const valores = [...new Set(produtosSemNormaAtual.map((p) => {
    const salvo = mapaNormasSalvas.get(normalizar(String(p.codigo || '').trim()));
    const camposSalvos = { norma: salvo?.norma, altura: salvo?.altura, largura: salvo?.largura, profundidade: salvo?.profundidade, peso: salvo?.peso, dataFabricacao: salvo?.data_fabricacao, dataValidade: salvo?.data_validade };
    return String(camposSalvos[propriedades[indice]] || p[propriedades[indice]] || '').trim();
  }))].sort((a,b) => a.localeCompare(b,'pt-BR',{numeric:true,sensitivity:'base'}));
  const selecionados = filtrosExcelSelecionados.has(indice) ? new Set(filtrosExcelSelecionados.get(indice)) : new Set(valores);
  const th = botao.closest('th');
  const menu = document.createElement('div'); menu.className = 'menu-filtro-excel'; menu.setAttribute('role','dialog'); menu.setAttribute('aria-label',`Filtro ${nomes[indice]}`);
  const busca = document.createElement('input'); busca.type='search'; busca.className='busca-filtro-excel'; busca.placeholder='Pesquisar valores...'; busca.setAttribute('aria-label','Pesquisar valores'); menu.appendChild(busca);
  const acoesTopo = document.createElement('div'); acoesTopo.className='acoes-menu-filtro';
  const todos = document.createElement('button'); todos.type='button'; todos.textContent='Selecionar todos';
  const nenhum = document.createElement('button'); nenhum.type='button'; nenhum.textContent='Limpar seleção';
  acoesTopo.append(todos,nenhum); menu.appendChild(acoesTopo);
  const lista = document.createElement('div'); lista.className='lista-valores-filtro';
  function desenharLista() {
    lista.innerHTML='';
    const termo=busca.value.trim().toLocaleLowerCase('pt-BR');
    valores.filter(v => v.toLocaleLowerCase('pt-BR').includes(termo)).forEach((valor) => {
      const label=document.createElement('label'); label.className='opcao-filtro-excel';
      const check=document.createElement('input'); check.type='checkbox'; check.checked=selecionados.has(valor);
      check.addEventListener('change',()=>{ if(check.checked) selecionados.add(valor); else selecionados.delete(valor); });
      const texto=document.createElement('span'); texto.textContent=valor || '(Vazios)'; label.append(check,texto); lista.appendChild(label);
    });
    if (!lista.children.length) { const vazio=document.createElement('p'); vazio.className='sem-valores-filtro'; vazio.textContent='Nenhum valor encontrado.'; lista.appendChild(vazio); }
  }
  busca.addEventListener('input',desenharLista); todos.addEventListener('click',()=>{ valores.forEach(v=>selecionados.add(v)); desenharLista(); }); nenhum.addEventListener('click',()=>{ selecionados.clear(); desenharLista(); });
  menu.appendChild(lista);
  const ordenacao=document.createElement('div'); ordenacao.className='acoes-ordenacao-filtro';
  [['↑','Ordenar crescente',1],['↓','Ordenar decrescente',-1]].forEach(([simbolo,rotulo,direcao])=>{ const b=document.createElement('button'); b.type='button'; b.textContent=`${simbolo} ${rotulo}`; b.addEventListener('click',()=>{ ordenacaoFiltroExcel={indice,direcao}; fecharMenuFiltroExcel(); renderizarTabela(); }); ordenacao.appendChild(b); });
  menu.appendChild(ordenacao);
  const rodape=document.createElement('div'); rodape.className='rodape-menu-filtro';
  const cancelar=document.createElement('button'); cancelar.type='button'; cancelar.textContent='Cancelar'; cancelar.addEventListener('click',fecharMenuFiltroExcel);
  const aplicar=document.createElement('button'); aplicar.type='button'; aplicar.className='aplicar-filtro-excel'; aplicar.textContent='Aplicar'; aplicar.addEventListener('click',()=>{ if(selecionados.size===valores.length) filtrosExcelSelecionados.delete(indice); else filtrosExcelSelecionados.set(indice,new Set(selecionados)); fecharMenuFiltroExcel(); renderizarTabela(); });
  rodape.append(cancelar,aplicar); menu.appendChild(rodape); th.appendChild(menu); botao.setAttribute('aria-expanded','true'); desenharLista(); busca.focus();
}

botoesFiltroExcel.forEach((botao)=>botao.addEventListener('click',()=>abrirMenuFiltroExcel(Number(botao.dataset.coluna),botao)));
document.addEventListener('click',(evento)=>{ if(menuFiltroAberto!==null && !evento.target.closest('.menu-filtro-excel') && !evento.target.closest('.botao-filtro-excel')) fecharMenuFiltroExcel(); });
document.addEventListener('keydown',(evento)=>{ if(evento.key==='Escape') fecharMenuFiltroExcel(); });

// Ao mudar as caixas de seleção, a tabela é recarregada com o filtro
if (btnLimparFiltrosColunas) {
  btnLimparFiltrosColunas.addEventListener('click', () => {
    filtrosExcelSelecionados.clear();
    ordenacaoFiltroExcel = null;
    fecharMenuFiltroExcel();
    renderizarTabela();
  });
}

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
  produtosSelecionadosEnvio.clear();
  if (mapaBancoCompleto.size === 0 || produtosArquivo.length === 0) {
    resultadoInfo.textContent = 'Carregue o CadastroLogistico e a Programação de Entregas para preencher a tabela.';
    produtosSemNormaAtual = [];
    return;
  }

  const resultado = window.Cruzamento.cruzarProdutos(produtosArquivo, cadastroParaCruzamento);
  produtosSemNormaAtual = resultado.produtos;
  resultadoInfo.textContent = `${produtosSemNormaAtual.length} produto(s) da Programação de Entregas processado(s). ${produtosSemNormaAtual.filter((p) => p.encontrado).length} encontrado(s); ${produtosSemNormaAtual.filter((p) => !p.encontrado).length} não encontrado(s).`;
  if (resultado.duplicidades.length) {
    resultadoInfo.textContent += ` ${resultado.duplicidades.length} duplicidade(s) no CadastroLogistico; primeira ocorrência preservada.`;
  }
  renderizarTabela();
}
