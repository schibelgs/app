/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · database.js
   Banco de dados local em IndexedDB (banco próprio "olimed_gestao_v2",
   separado de Labor Import, Hipolabor e demais representadas).

   Coleções (cada uma gravada como um registro na object store "colecoes"):
     produtos      – cadastro atual de produtos (tabela vigente + edições)
     tabelas       – histórico IMUTÁVEL de versões da tabela de preços
     notas         – notas fiscais (chave de acesso = identificador único)
     recebimentos  – recebimentos de clientes lançados manualmente
     relatorios    – relatórios oficiais de comissão importados (imutáveis)
     pagamentos    – comissões efetivamente pagas ao representante
     ajustes       – acertos de contas lançados à mão (débito/crédito num mês de pagamento)
     clientes      – complementos manuais do cadastro de clientes
     auditoria     – histórico de alterações importantes
     config        – regras configuráveis (objeto único)

   Limitações (documentadas no LEIAME): os dados ficam no navegador deste
   computador. Por isso existem backup/restauração em arquivo e a gravação
   automática opcional numa pasta do OneDrive (import-export.js).
   ===================================================================== */
(function (OL) {
  'use strict';
  const NOME_BANCO = 'olimed_gestao_v2';
  const VERSAO_ESQUEMA = 1;
  const COLECOES = ['produtos', 'tabelas', 'notas', 'recebimentos', 'relatorios', 'pagamentos', 'clientes', 'auditoria', 'ajustes'];

  /** Regras padrão. Itens marcados "aConfirmar" dependem de confirmação da Olimed. */
  const CONFIG_PADRAO = {
    esquema: VERSAO_ESQUEMA,
    faixasPermitidas: [10, 3, 2, 1],          // faixa de 4% EXCLUÍDA por definição do usuário
    regraFaixa: 'preco',                       // 'preco' = % definido pelo preço praticado x preços da tabela
    faixaSemPercentual: 1,                     // ESTIMATIVA para item sem faixa identificada (decisão do usuário, 06/12/2026); null = não estimar
    faixaAbaixoTabela: 1,                      // nota da própria tabela: "negociados abaixo do valor de tabela, comissão de 1%"
    toleranciaPreco: 0.005,                    // R$ de tolerância ao comparar preço unitário
    base: { frete: false, seguro: false, outras: false, ipi: false, st: false, deduzirDesconto: true },
    rateio: 'proporcional',                    // 'proporcional' | 'quitacao'
    regraConfirmada: false,                    // vira true quando o usuário confirmar com a Olimed
    toleranciaDivergencia: 0.05,               // R$ aceitos de diferença entre sistema e relatório
    mesPag: 1, diaPag: null,                   // calendário de pagamento da Olimed
    pin: '',
    ultimoBackup: null,
    alteradoEm: null
  };

  const DB = { config: structuredClone(CONFIG_PADRAO) };
  COLECOES.forEach((c) => (DB[c] = []));

  let idb = null;
  function abrir() {
    if (idb) return Promise.resolve(idb);
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('Este navegador não oferece IndexedDB. Use Chrome ou Edge atualizados.'));
      const r = indexedDB.open(NOME_BANCO, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('colecoes')) db.createObjectStore('colecoes');
        if (!db.objectStoreNames.contains('sistema')) db.createObjectStore('sistema');
      };
      r.onsuccess = () => { idb = r.result; res(idb); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, modo, fn) {
    return abrir().then((db) => new Promise((res, rej) => {
      const t = db.transaction(store, modo);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => (out = v));
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Transação abortada'));
    }));
  }
  const pedido = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

  /** Carrega todas as coleções do IndexedDB para a memória. */
  async function carregar() {
    await tx('colecoes', 'readonly', async (s) => {
      for (const c of [...COLECOES, 'config']) {
        const v = await pedido(s.get(c));
        if (c === 'config') DB.config = Object.assign(structuredClone(CONFIG_PADRAO), v || {}, { base: Object.assign({}, CONFIG_PADRAO.base, (v && v.base) || {}) });
        else DB[c] = Array.isArray(v) ? v : [];
      }
    });
    return DB;
  }

  const sujas = new Set();
  let tGrav = null;
  const ouvintes = [];
  /**
   * Marca coleções como alteradas e grava (com pequena espera para agrupar).
   * Retorna Promise resolvida quando gravado.
   */
  function salvar(...colecoes) {
    (colecoes.length ? colecoes : [...COLECOES, 'config']).forEach((c) => sujas.add(c));
    DB.config.alteradoEm = OL.agoraISO();
    sujas.add('config');
    if (OL.com) OL.com.invalidar(); // cálculos refletem a alteração imediatamente
    return new Promise((res, rej) => {
      clearTimeout(tGrav);
      tGrav = setTimeout(() => gravarAgora().then(res, rej), 120);
    });
  }
  async function gravarAgora() {
    const lista = [...sujas]; sujas.clear();
    try {
      await tx('colecoes', 'readwrite', (s) => { lista.forEach((c) => s.put(c === 'config' ? DB.config : DB[c], c)); });
      ouvintes.forEach((f) => { try { f(lista); } catch (e) { console.warn(e); } });
      OL.$('#saveState') && (OL.$('#saveState').textContent = '✓ Salvo ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      console.error(e);
      OL.toast('⚠️ Erro ao gravar no banco local: ' + (e.message || e) + '. Faça um backup agora.', 'erro', 9000);
      throw e;
    }
  }
  const aoSalvar = (fn) => ouvintes.push(fn);

  /** Substitui todo o banco (restauração de backup / sincronização). */
  async function substituirTudo(dados) {
    COLECOES.forEach((c) => (DB[c] = Array.isArray(dados[c]) ? dados[c] : []));
    DB.config = Object.assign(structuredClone(CONFIG_PADRAO), dados.config || {}, { base: Object.assign({}, CONFIG_PADRAO.base, (dados.config && dados.config.base) || {}) });
    COLECOES.forEach((c) => sujas.add(c)); sujas.add('config');
    await gravarAgora();
  }

  /** Retrato completo (para backup e sincronização). */
  function exportarTudo() {
    const o = { config: DB.config };
    COLECOES.forEach((c) => (o[c] = DB[c]));
    return JSON.parse(JSON.stringify(o));
  }

  /** Registra uma ação importante no histórico de alterações. */
  function auditar(acao, detalhe, dadosAntes) {
    DB.auditoria.push({ id: OL.uid('au'), em: OL.agoraISO(), acao, detalhe: String(detalhe || ''), antes: dadosAntes === undefined ? undefined : dadosAntes });
    if (DB.auditoria.length > 5000) DB.auditoria = DB.auditoria.slice(-5000);
    sujas.add('auditoria');
  }

  /* pequenos valores do sistema (ex.: handle da pasta do OneDrive) */
  const sistemaGet = (k) => tx('sistema', 'readonly', (s) => pedido(s.get(k)));
  const sistemaSet = (k, v) => tx('sistema', 'readwrite', (s) => { s.put(v, k); });

  /** Pede ao navegador armazenamento persistente (reduz risco de limpeza automática). */
  async function pedirPersistencia() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
    return false;
  }

  Object.assign(OL, { DB, COLECOES, CONFIG_PADRAO, VERSAO_ESQUEMA, db: { abrir, carregar, salvar, gravarAgora, substituirTudo, exportarTudo, auditar, aoSalvar, sistemaGet, sistemaSet, pedirPersistencia } });
})(window.OL);
