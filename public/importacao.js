// =============================================================
// importacao.js — Módulo de importação de arquivos de texto
// Norma do Produto
//
// Responsabilidades (tudo puro, sem dependências):
//   1. Detectar a codificação do arquivo (UTF-8, CP850, Windows-1252),
//      testando a compatibilidade com o conteúdo antes de escolher.
//   2. Detectar o delimitador (tabulação, ponto e vírgula, pipe, vírgula).
//   3. Dividir linhas em campos respeitando campos entre aspas.
//   4. Reconhecer o cabeçalho pelos identificadores conhecidos
//      (SEQPRODUTO ou CODIGO) — nunca assumir que a primeira coluna
//      é o identificador.
//   5. Produzir um relatório de importação (não excluir nada
//      silenciosamente).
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
  const IDENTIFICADORES = ['SEQPRODUTO', 'CODIGO'];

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

  // ---------- API pública ----------

  /**
   * Detecta a codificação e devolve o texto.
   * Não escolhe codificação "no escuro": testa UTF-8 com fatal, e entre
   * os legados (CP850 e Windows-1252) pontua a compatibilidade real
   * com o conteúdo.
   * @param {Uint8Array|ArrayBuffer|number[]} dados
   * @returns {{ texto: string, codificacao: string }}
   */
  function decodificar(dados) {
    const bytes = dados instanceof Uint8Array || dados instanceof ArrayBuffer || Array.isArray(dados)
      ? bytesDe(dados)
      : null;
    if (!bytes) throw new Error('Dados de entrada inválidos.');

    // 1) UTF-8 válido (com ou sem BOM)?
    try {
      const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const temBom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
      return { texto, codificacao: temBom ? 'UTF-8 (BOM)' : 'UTF-8' };
    } catch (_) {
      // não é UTF-8 válido — segue para os legados
    }

    // 2) Legados: compara CP850 e Windows-1252 pelo conteúdo real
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
   * Detecta o delimitador analisando as primeiras linhas. Cada candidato
   * recebe pontuação = consistência × média de campos: um delimitador que
   * não existe no arquivo tem consistência 1,0 mas média 1 (pontuação 1),
   * enquanto o delimitador real tem pontuação proporcional ao nº de colunas.
   * @param {string} texto
   * @returns {string} delimitador detectado
   */
  function detectarDelimitador(texto) {
    const candidados = ['\t', ';', '|', ','];
    const linhas = texto
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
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

  function nomeDelimitador(d) {
    if (d === '\t') return 'Tabulação';
    if (d === ';') return 'Ponto e vírgula';
    if (d === '|') return 'Pipe';
    if (d === ',') return 'Vírgula';
    return JSON.stringify(d);
  }

  function acharIndiceIdentificador(cabecalho) {
    const normalizado = cabecalho.map((c) => c.trim().toUpperCase());
    for (const nome of IDENTIFICADORES) {
      const exato = normalizado.indexOf(nome);
      if (exato >= 0) return exato;
    }
    // segundo passe: contém (ex.: "CODIGO_BARRA", "SEQPRODUTO XYZ")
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
  function parseArquivo(dados, nomeArquivo) {
    const relatorio = {
      arquivo: nomeArquivo || '(sem nome)',
      codificacao: null,
      delimitador: null,
      linhasLidas: 0,
      linhasDados: 0,
      registrosValidos: 0,
      registrosRejeitados: 0,
      codigosDuplicados: 0,
      linhasCamposDivergentes: 0,
      colunaIdentificadora: null,
      rejeicoes: [], // { linha, motivo } — limitado a 100 itens
    };

    // 1) Codificação
    let texto;
    if (typeof dados === 'string') {
      texto = dados;
      relatorio.codificacao = '(texto pronto — sem detecção)';
    } else {
      const r = decodificar(dados);
      texto = r.texto;
      relatorio.codificacao = r.codificacao;
    }

    // 2) Linhas não vazias
    const brutas = texto
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    relatorio.linhasLidas = brutas.length;

    if (brutas.length === 0) {
      return { ok: false, erro: 'Arquivo vazio ou sem conteúdo legível.', relatorio };
    }

    // 3) Delimitador + divisão consciente de aspas
    const delimitador = detectarDelimitador(texto);
    relatorio.delimitador = nomeDelimitador(delimitador);
    const linhas = brutas.map((l) => dividirLinha(l, delimitador));

    // 4) Cabeçalho reconhecido pelos identificadores conhecidos
    const idxIdent = acharIndiceIdentificador(linhas[0]);
    if (idxIdent < 0) {
      relatorio.erro =
        'Cabeçalho não reconhecido. O arquivo precisa ter uma primeira linha com os nomes das colunas, contendo pelo menos uma coluna chamada "SEQPRODUTO" ou "CODIGO".';
      return { ok: false, erro: relatorio.erro, cabecalho: null, linhas: [], idxIdentificador: -1, relatorio };
    }

    const cabecalho = linhas[0].map((c) => c.trim().toUpperCase());
    relatorio.colunaIdentificadora = cabecalho[idxIdent];
    const dadosLinhas = linhas.slice(1);
    relatorio.linhasDados = dadosLinhas.length;

    // 5) Validação dos registros (nada é excluído silenciosamente)
    const vistos = new Set();
    for (let i = 0; i < dadosLinhas.length; i++) {
      const campos = dadosLinhas[i];
      if (campos.length !== cabecalho.length) relatorio.linhasCamposDivergentes++;
      const id = (campos[idxIdent] || '').trim();
      if (!id) {
        relatorio.registrosRejeitados++;
        if (relatorio.rejeicoes.length < 100) {
          relatorio.rejeicoes.push({ linha: i + 2, motivo: 'identificador vazio' });
        }
        continue;
      }
      const chave = id.toUpperCase();
      if (vistos.has(chave)) {
        relatorio.codigosDuplicados++;
        continue;
      }
      vistos.add(chave);
      relatorio.registrosValidos++;
    }

    return { ok: true, cabecalho, linhas: dadosLinhas, idxIdentificador: idxIdent, relatorio };
  }

  // Exportação universal: navegador e Node (testes)
  const api = {
    IDENTIFICADORES,
    CP850_ALTO,
    decodificar,
    dividirLinha,
    detectarDelimitador,
    parseArquivo,
    nomeDelimitador,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  globalScope.Importacao = api;
})(typeof window !== 'undefined' ? window : globalThis);