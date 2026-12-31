// =============================================================
// importacao.js — Módulo de importação de arquivos de texto
// Norma do Produto
//
// Responsabilidades (tudo puro, sem dependências):
//   1. Detectar a codificação do arquivo (UTF-8, UTF-16 com BOM, CP850,
//      Windows-1252) e permitir SELEÇÃO MANUAL quando a detecção automática
//      não for confiável — nunca inventar codificação em ambiguidade.
//   2. Detectar o delimitador (tabulação, ponto e vírgula, pipe, vírgula).
//   3. Dividir linhas em campos respeitando campos entre aspas — inclusive
//      campos CSV com quebras de linha entre aspas (aspas multilinha).
//      .txt e .csv usam exatamente o mesmo mecanismo.
//   3.1. Gerar prévia controlada da decodificação (conferência visual).
//   4. Localizar o cabeçalho nas primeiras linhas lógicas pelos
//      identificadores conhecidos (SEQPRODUTO, CODIGO ou COD. PRODUTO) —
//      nunca assumir que a primeira linha/coluna é o cabeçalho/identificador.
//   5. Preservar o PRIMEIRO registro de cada código duplicado (duplicados
//      são contabilizados e listados no relatório, nunca silenciosamente).
//   6. Produzir um relatório de importação completo.
//
// Carregável no navegador (window.Importacao) e em testes Node
// (module.exports), sem qualquer dependência externa.
// =============================================================
(function (globalScope) {
  'use strict';

  // Tabela CP850 -> code point Unicode, bytes 0x80–0xFF (128 entradas).
  // Gerada e validada byte a byte contra o iconv do sistema no arquivo
  // real CadastroLogistico.txt (decodificação idêntica).
  const CP850_ALTO = [
    199, 252, 233, 226, 228, 224, 229, 231, 234, 235,
    232, 239, 238, 236, 196, 197, 201, 230, 198, 244,
    246, 242, 251, 249, 255, 214, 220, 248, 163, 216,
    215, 402, 225, 237, 243, 250, 241, 209, 170, 186,
    191, 174, 172, 189, 188, 161, 171, 187, 9617, 9618,
    9619, 9474, 9508, 193, 194, 192, 169, 9571, 9553,
    9559, 9565, 162, 165, 9488, 9492, 9524, 9516, 9500,
    9472, 9532, 227, 195, 9562, 9556, 9577, 9574, 9568,
    9552, 9580, 164, 240, 208, 202, 203, 200, 305, 205,
    206, 207, 9496, 9484, 9608, 9604, 166, 204, 9600,
    211, 223, 212, 210, 245, 213, 181, 254, 222, 218,
    219, 217, 253, 221, 175, 180, 173, 177, 8215, 190,
    182, 167, 247, 184, 176, 168, 183, 185, 179, 178,
    9632, 160,
  ];

  // Nomes de coluna aceitos como identificador de produto (qualquer um).
  const IDENTIFICADORES = ['SEQPRODUTO', 'CODIGO', 'CODPRODUTO'];
  const LIMITE_BUSCA_CABECALHO = 20;

  // ---------- utilitários internos ----------

  function bytesDe(dados) {
    if (dados instanceof Uint8Array) return dados;
    if (dados instanceof ArrayBuffer) return new Uint8Array(dados);
    if (Array.isArray(dados)) return Uint8Array.from(dados);
    throw new Error('Tipo de dado não suportado para decodificação.');
  }

  function decodificarCP850(bytes) {
    let saida = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b < 0x80) saida += String.fromCharCode(b);
      else saida += String.fromCodePoint(CP850_ALTO[b - 0x80]);
    }
    return saida;
  }

  // Pontuação de compatibilidade com português: conta acentos típicos
  // (ã, ç, é, ó, ú…) e penaliza caracteres de substituição. Usada para
  // escolher entre CP850 e Windows-1252 testando o conteúdo real.
  const ACENTOS_PT = 'ãõçéíóúâêôõàáÃÕÇÉÍÓÚÂÊÔ';
  function pontuarPortugues(texto) {
    let pontos = 0;
    for (const ch of texto) {
      if (ACENTOS_PT.includes(ch)) pontos++;
      else if (ch === '\uFFFD') pontos -= 3;
    }
    return pontos;
  }

  // Normaliza a seleção manual de codificação do usuário.
  // 'auto' (ou vazio) = detecção automática; qualquer outro valor válido
  // força a codificação escolhida. Valor desconhecido gera erro claro.
  function normalizarCodificacao(valor) {
    const v = String(valor || '').toUpperCase().replace(/[\s_-]/g, '');
    if (!v || v === 'AUTO' || v === 'AUTOMATICA') return null;
    if (v === 'UTF8') return 'UTF-8';
    if (v === 'CP850') return 'CP850';
    if (v === 'WINDOWS1252' || v === 'CP1252') return 'Windows-1252';
    if (v === 'UTF16LE' || v === 'UTF16') return 'UTF-16LE';
    if (v === 'UTF16BE') return 'UTF-16BE';
    throw new Error(`Codificação desconhecida: "${valor}".`);
  }

  // Detecta BOM UTF-16 (o Excel grava "Texto Unicode (*.txt)" como UTF-16 LE com BOM FF FE)
  function detectarBOM(bytes) {
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return 'UTF-16LE';
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return 'UTF-16BE';
    return null;
  }

  // Decodifica os bytes usando a codificação informada.
  function decodificarComo(bytes, codificacao) {
    try {
      if (codificacao === 'UTF-8') {
        // fatal: se o usuário escolher UTF-8 e o arquivo não for, o erro aparece
        // em vez de gerar conteúdo corrompido silenciosamente
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }
      if (codificacao === 'CP850') return decodificarCP850(bytes);
      if (codificacao === 'Windows-1252') return new TextDecoder('windows-1252').decode(bytes);
      if (codificacao === 'UTF-16LE') return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
      if (codificacao === 'UTF-16BE') return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
    } catch (_) {
      throw new Error(`A codificação "${codificacao}" não corresponde ao conteúdo do arquivo.`);
    }
    throw new Error(`Codificação não suportada: "${codificacao}".`);
  }

  // ---------- API pública ----------

  /**
   * Detecta a codificação e devolve o texto.
   * Sem seleção manual, NÃO escolhe codificação "no escuro": testa BOM UTF-16,
   * depois UTF-8 com flag fatal e, entre os legados (CP850 e Windows-1252),
   * pontua a compatibilidade real com o conteúdo.
   * @param {Uint8Array|ArrayBuffer|number[]} dados
   * @param {string} [codificacaoManual] 'auto'|'UTF-8'|'CP850'|'WINDOWS-1252'|'UTF-16LE'|'UTF-16BE'
   * @returns {{ texto: string, codificacao: string }}
   */
  function decodificar(dados, codificacaoManual) {
    const bytes = dados instanceof Uint8Array || dados instanceof ArrayBuffer || Array.isArray(dados)
      ? bytesDe(dados)
      : null;
    if (!bytes) throw new Error('Dados de entrada inválidos.');

    // 0) Seleção manual do usuário tem prioridade total
    const manual = normalizarCodificacao(codificacaoManual);
    if (manual) {
      return { texto: decodificarComo(bytes, manual), codificacao: `${manual} (seleção manual)` };
    }

    // 1) BOM UTF-16 (exportação "Texto Unicode" do Excel)?
    const bom = detectarBOM(bytes);
    if (bom) {
      return { texto: decodificarComo(bytes, bom), codificacao: `${bom} (BOM)` };
    }

    // 2) UTF-8 válido?
    try {
      const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const temBom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
      return { texto, codificacao: temBom ? 'UTF-8 (BOM)' : 'UTF-8' };
    } catch (_) {
      // não é UTF-8 válido — segue para os legados
    }

    // 3) Legados: compara CP850 e Windows-1252 pelo conteúdo real
    const texto850 = decodificarCP850(bytes);
    let texto1252;
    try {
      texto1252 = new TextDecoder('windows-1252').decode(bytes);
    } catch (_) {
      texto1252 = texto850; // navegador sem suporte a 1252 (improvável)
    }

    const pontos850 = pontuarPortugues(texto850);
    const pontos1252 = pontuarPortugues(texto1252);

    // Desempate favora CP850 (padrão de exportações OEM brasileiras)
    const usar850 = pontos850 >= pontos1252;
    return usar850
      ? { texto: texto850, codificacao: 'CP850' }
      : { texto: texto1252, codificacao: 'Windows-1252' };
  }

  /**
   * Divide uma linha em campos respeitando aspas duplas:
   * campos entre aspas nunca são divididos pelo delimitador;
   * aspas duplicadas ("") viram uma aspa literal.
   * @param {string} linha
   * @param {string} delim caractere delimitador (único)
   * @returns {string[]}
   */
  function dividirLinha(linha, delim) {
    const campos = [];
    let atual = '';
    let entreAspas = false;
    for (let i = 0; i < linha.length; i++) {
      const c = linha[i];
      if (c === '"') {
        if (entreAspas && linha[i + 1] === '"') {
          atual += '"';
          i++; // aspa duplicada escapada
        } else {
          entreAspas = !entreAspas; // aspas servem de agrupamento (somem)
        }
      } else if (c === delim && !entreAspas) {
        campos.push(atual.trim());
        atual = '';
      } else {
        atual += c;
      }
    }
    campos.push(atual.trim());
    return campos;
  }

  /**
   * Diagnóstico estrutural de um registro bruto (CSV malformado):
   * - "aspas em posição inválida": aspa aparece no meio do conteúdo de um
   *   campo não entre aspas (ex.: 1;AB"CD) — posição permitida apenas no
   *   início do campo;
   * - "caracteres após o fechamento": conteúdo indevido depois da aspa de
   *   fechamento de um campo entre aspas (ex.: "abc"def) — estrutura
   *   incompatível com CSV válido;
   * - "aspas não fechadas": o registro termina com aspa aberta (só acontece
   *   no registro final: a aspa aberta absorve todo o conteúdo restante do
   *   arquivo até o fim — ver dividirRegistros).
   * Quem rejeita o registro é o parseArquivo: quando esta função retorna um
   * motivo, o registro NÃO entra em linhasUnicas e não alimenta os mapas da
   * aplicação (rejeição definitiva, contabilizada uma única vez).
   * @param {string} bruto registro bruto (com aspas originais)
   * @param {string} delim delimitador detectado
   * @returns {string|null} motivo do problema, ou null se estruturalmente válido
   */
  function motivoAspasInvalidas(bruto, delim) {
    let estado = 'inicio'; // inicio | sem-aspas | entre-aspas | fechado
    for (let i = 0; i < bruto.length; i++) {
      const c = bruto[i];
      if (estado === 'entre-aspas') {
        if (c === '"') {
          if (bruto[i + 1] === '"') {
            i++; // aspa duplicada escapada dentro do campo
          } else {
            estado = 'fechado';
          }
        }
        continue;
      }

      if (estado === 'fechado') {
        if (c === delim) {
          estado = 'inicio';
        } else if (/\s/.test(c)) {
          // Espaços após a aspa final são tolerados, mas nenhuma aspa nova
          // ou conteúdo pode reabrir o campo antes do delimitador.
          continue;
        } else if (c === '"') {
          return 'aspas indevidas após o fechamento de campo entre aspas';
        } else {
          return 'caracteres indevidos após o fechamento de campo entre aspas';
        }
        continue;
      }

      if (estado === 'inicio') {
        if (c === delim) continue; // campo vazio
        if (/\s/.test(c)) continue;
        if (c === '"') {
          estado = 'entre-aspas';
          continue;
        }
        estado = 'sem-aspas';
        continue;
      }

      // Campo sem aspas: aspas só podem aparecer no início do campo.
      if (c === delim) {
        estado = 'inicio';
      } else if (c === '"') {
        return 'aspas em posição inválida (conteúdo antes da aspa no campo)';
      }
    }
    return estado === 'entre-aspas'
      ? 'aspas não fechadas no final do arquivo — o conteúdo restante foi absorvido pela aspa aberta'
      : null;
  }

  /**
   * Detecta o delimitador analisando as primeiras linhas. Cada candidato
   * recebe pontuação = consistência × média de campos: um delimitador que
   * não existe no arquivo tem consistência 1,0 mas média 1 (pontuação 1),
   * enquanto o delimitador real tem pontuação proporcional ao nº de colunas.
   * @param {string} texto
   * @returns {string} delimitador detectado
   */
  function detectarDelimitador(texto) {
    const candidados = ['\t', ';', '|', ','];
    // Registros LÓGICOS (aspas multilinha não quebram a contagem de campos)
    const linhas = dividirRegistros(texto)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .slice(0, 200);
    if (linhas.length === 0) return '\t';

    let melhor = '\t';
    let melhorPontuacao = -1;
    let melhorConsistencia = -1;
    let melhorMedia = -1;

    for (const d of candidados) {
      const contagens = new Map();
      let totalCampos = 0;
      for (const linha of linhas) {
        const n = dividirLinha(linha, d).length;
        contagens.set(n, (contagens.get(n) || 0) + 1);
        totalCampos += n;
      }
      let maiorGrupo = 0;
      for (const v of contagens.values()) if (v > maiorGrupo) maiorGrupo = v;
      const consistencia = maiorGrupo / linhas.length;
      const media = totalCampos / linhas.length;
      // pontuação = consistência × média de campos; empate mantém o anterior (tab tem prioridade)
      const pontuacao = consistencia * media;
      if (pontuacao > melhorPontuacao) {
        melhorPontuacao = pontuacao;
        melhorConsistencia = consistencia;
        melhorMedia = media;
        melhor = d;
      }
    }
    return melhor;
  }

  /**
   * Divide o texto em registros LÓGICOS, respeitando campos entre aspas
   * que contêm quebras de linha (CSV clássico). Aspas sempre são `"` e não
   * dependem do delimitador: quebras de linha fora das aspas separam
   * registros; dentro das aspas fazem parte do registro atual.
   * @param {string} texto
   * @returns {string[]} registros brutos (sem trim)
   */
  function dividirRegistros(texto) {
    const registros = [];
    let atual = '';
    let entreAspas = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (c === '"') {
        entreAspas = !entreAspas; // aspas são mantidas: dividirLinha as processa
        atual += c;
      } else if (!entreAspas && (c === '\n' || c === '\r')) {
        if (c === '\r' && texto[i + 1] === '\n') i++; // normaliza \r\n
        registros.push(atual);
        atual = '';
      } else {
        atual += c;
      }
    }
    registros.push(atual);
    return registros;
  }

  /**
   * Amostra curta e controlada do conteúdo decodificado, para conferência
   * visual de acentos e caracteres especiais. Remove controles, colapsa
   * espaços e trunca de forma determinística. O retorno é SEMPRE texto puro
   * (usado exclusivamente via textContent na interface — nunca HTML).
   * @param {string} texto
   * @param {number} [maxChars] limite da amostra (padrão 160)
   * @returns {string}
   */
  function previaAmostra(texto, maxChars = 160) {
    const limpo = String(texto == null ? '' : texto)
      .replace(/[\u0000-\u001F\u007F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!limpo) return '(sem conteúdo legível)';
    const limite = Math.max(20, Number(maxChars) || 160);
    if (limpo.length <= limite) return limpo;
    return `${limpo.slice(0, limite)}…`;
  }

  function nomeDelimitador(d) {
    if (d === '\t') return 'Tabulação';
    if (d === ';') return 'Ponto e vírgula';
    if (d === '|') return 'Pipe';
    if (d === ',') return 'Vírgula';
    return JSON.stringify(d);
  }

  function normalizarNomeColuna(valor) {
    return String(valor == null ? '' : valor)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
  }

  function acharIndiceIdentificador(cabecalho) {
    const normalizado = cabecalho.map(normalizarNomeColuna);
    for (const nome of IDENTIFICADORES) {
      const exato = normalizado.indexOf(nome);
      if (exato >= 0) return exato;
    }
    // Compatibilidade com nomes estendidos, sem exigir pontuação/espaços.
    for (const nome of IDENTIFICADORES) {
      const contem = normalizado.findIndex((c) => c.includes(nome));
      if (contem >= 0) return contem;
    }
    return -1;
  }

  /**
   * Importa um arquivo completo: codificação + delimitador + cabeçalho +
   * validação de registros, produzindo o relatório de importação.
   * @param {Uint8Array|ArrayBuffer|string} dados
   * @param {string} nomeArquivo
   * @returns {{ ok: boolean, erro?: string, cabecalho?: string[]|null,
   *             linhas?: string[][], idxIdentificador?: number,
   *             relatorio: object }}
   */
  function parseArquivo(dados, nomeArquivo, opcoes) {
    const relatorio = {
      arquivo: nomeArquivo || '(sem nome)',
      codificacao: null,
      delimitador: null,
      linhasLidas: 0,
      linhasDados: 0,
      registrosValidos: 0,
      registrosRejeitados: 0,
      codigosDuplicados: 0,
      codigosDuplicadosLista: [], // { codigo, registro } — limitado a 100 itens
      linhasCamposDivergentes: 0,
      registrosMalformadosAspas: 0, // registros com aspas estruturalmente inválidas (REJEITADOS — não entram em linhas)
      exemplosMalformadosAspas: [], // { registro, motivo } — limitado a 100 itens
      colunaIdentificadora: null,
      rejeicoes: [], // { registro, motivo } — limitado a 100 itens
    };

    // 1) Codificação (automática ou seleção manual do usuário)
    let texto;
    if (typeof dados === 'string') {
      texto = dados;
      relatorio.codificacao = '(texto pronto — sem detecção)';
    } else {
      try {
        const r = decodificar(dados, opcoes && opcoes.codificacao);
        texto = r.texto;
        relatorio.codificacao = r.codificacao;
      } catch (erro) {
        return { ok: false, erro: erro.message || 'Erro ao decodificar o arquivo.', relatorio };
      }
    }

    // 2) Registros lógicos não vazios (aspas multilinha preservadas — CSV)
    const brutas = dividirRegistros(texto)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    relatorio.linhasLidas = brutas.length;

    if (brutas.length === 0) {
      return { ok: false, erro: 'Arquivo vazio ou sem conteúdo legível.', relatorio };
    }

    // 3) Detecta o delimitador e procura o cabeçalho nas primeiras linhas
    //    lógicas. Relatórios/títulos anteriores ao cabeçalho são ignorados.
    const delimitador = detectarDelimitador(texto);
    relatorio.delimitador = nomeDelimitador(delimitador);
    const linhas = brutas.map((l) => dividirLinha(l, delimitador));
    let indiceCabecalho = -1;
    let idxIdent = -1;
    let motivoCabecalho = null;
    const limite = Math.min(linhas.length, LIMITE_BUSCA_CABECALHO);
    for (let i = 0; i < limite; i++) {
      const indice = acharIndiceIdentificador(linhas[i]);
      if (indice < 0) continue;
      const motivo = motivoAspasInvalidas(brutas[i], delimitador);
      if (motivo) {
        motivoCabecalho = motivo;
        continue;
      }
      indiceCabecalho = i;
      idxIdent = indice;
      break;
    }

    if (indiceCabecalho < 0) {
      if (motivoCabecalho) {
        relatorio.cabecalhoMalformadoAspas = true;
        relatorio.erro = `Cabeçalho inválido: ${motivoCabecalho}. Verifique as primeiras ${LIMITE_BUSCA_CABECALHO} linhas do arquivo.`;
      } else {
        relatorio.erro =
          `Cabeçalho não reconhecido nas primeiras ${LIMITE_BUSCA_CABECALHO} linhas lógicas. É necessária uma coluna chamada \"SEQPRODUTO\", \"CODIGO\" ou \"COD. PRODUTO\".`;
      }
      return { ok: false, erro: relatorio.erro, cabecalho: null, linhas: [], idxIdentificador: -1, relatorio };
    }

    const cabecalho = linhas[indiceCabecalho].map((c) => c.trim().toUpperCase());
    relatorio.colunaIdentificadora = cabecalho[idxIdent];
    relatorio.registroCabecalho = indiceCabecalho + 1;
    // Linha física original: considera quebras internas de registros CSV
    // multilinha e os separadores entre registros lógicos.
    relatorio.linhaCabecalho = 1 + brutas.slice(0, indiceCabecalho).reduce((total, bruto) =>
      total + 1 + (bruto.match(/\r\n|\r|\n/g) || []).length, 0);
    const dadosLinhas = linhas.slice(indiceCabecalho + 1);
    relatorio.linhasDados = dadosLinhas.length;

    // 5) Validação dos registros: o PRIMEIRO registro de cada código é
    //    preservado; duplicados são contabilizados e listados no relatório
    //    (nada é excluído silenciosamente).
    const vistos = new Set();
    const linhasUnicas = [];
    for (let i = 0; i < dadosLinhas.length; i++) {
      const campos = dadosLinhas[i];
      // Rejeição segura de aspas malformadas: o registro é contabilizado
      // UMA única vez em registrosMalformadosAspas (sem dupla contagem em
      // registrosRejeitados) e NÃO entra em linhasUnicas — portanto não
      // alimenta os mapas nem as estruturas de dados da aplicação.
      const indiceBruto = indiceCabecalho + 1 + i;
      const motivoAspas = motivoAspasInvalidas(brutas[indiceBruto], delimitador);
      if (motivoAspas) {
        relatorio.registrosMalformadosAspas++;
        if (relatorio.exemplosMalformadosAspas.length < 100) {
          relatorio.exemplosMalformadosAspas.push({ registro: indiceBruto + 1, motivo: motivoAspas });
        }
        continue; // rejeição definitiva: o registro não segue para linhasUnicas
      }
      if (campos.length !== cabecalho.length) relatorio.linhasCamposDivergentes++;
      const id = (campos[idxIdent] || '').trim();
      if (!id && !(opcoes && opcoes.permitirIdentificadorVazio)) {
        relatorio.registrosRejeitados++;
        if (relatorio.rejeicoes.length < 100) {
          relatorio.rejeicoes.push({ registro: indiceBruto + 1, motivo: 'identificador vazio' });
        }
        continue;
      }
      const chave = id.toUpperCase();
      if (id && vistos.has(chave)) {
        relatorio.codigosDuplicados++;
        if (relatorio.codigosDuplicadosLista.length < 100) {
          relatorio.codigosDuplicadosLista.push({ codigo: id, registro: indiceBruto + 1 });
        }
        if (!(opcoes && opcoes.preservarDuplicados)) continue;
      } else if (id) {
        vistos.add(chave);
      }
      relatorio.registrosValidos++;
      linhasUnicas.push(campos);
    }

    return { ok: true, cabecalho, linhas: linhasUnicas, idxIdentificador: idxIdent, relatorio };
  }

  // Exportação universal: navegador e Node (testes)
  const api = {
    IDENTIFICADORES,
    CP850_ALTO,
    normalizarCodificacao,
    decodificar,
    dividirLinha,
    dividirRegistros,
    motivoAspasInvalidas,
    previaAmostra,
    nomeDelimitador,
    detectarDelimitador,
    parseArquivo,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  globalScope.Importacao = api;
})(typeof window !== 'undefined' ? window : globalThis);
