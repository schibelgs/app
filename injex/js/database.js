/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · database.js
   Banco local em IndexedDB ("injex_gestao_v1"), separado das demais
   representadas.

   Coleções:
     notas         – notas fiscais (chave de acesso = identificador único)
     recebimentos  – parcelas que o cliente pagou (lançamento manual)
     conferidos    – valor conferido/pago pela Injex por mês de pagamento
     ajustes       – acertos de contas lançados à mão (débito/crédito num mês de pagamento)
     clientes      – cadastro de clientes (vindo das NFs)
     auditoria     – histórico de alterações importantes
     estoque       – relatórios de estoque (TXT "saldo produto") carregados
                     na aba Estoque; um registro por relatório, mais novo
                     por último (só leitura, não entra em nenhum cálculo)
     config        – regras (objeto único)

   Regras confirmadas pelo representante em 06/12/2026:
     2,77% sobre o TOTAL DA NOTA (vNF); fechamento do dia 1 ao fim do mês
     pelo PAGAMENTO DO CLIENTE; comissão paga no dia 10 do mês seguinte.
   ===================================================================== */
(function (OL) {
  'use strict';
  const NOME_BANCO = 'injex_gestao_v1';
  const VERSAO_ESQUEMA = 1;
  const COLECOES = ['notas', 'recebimentos', 'conferidos', 'clientes', 'auditoria', 'estoque', 'ajustes'];

  const CONFIG_PADRAO = {
    esquema: VERSAO_ESQUEMA,
    percentual: 2.77,          // % de comissão (informado pelo representante)
    base: 'vNF',               // 'vNF' total da nota | 'vProd' só produtos | 'vProdIPI' produtos + IPI
    mesPag: 1, diaPag: 10,     // paga no dia 10 do mês seguinte ao fechamento
    cnpjRaizInjex: ['59309302'],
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
  const mesclarConfig = (v) => Object.assign(structuredClone(CONFIG_PADRAO), v || {});

  async function carregar() {
    await tx('colecoes', 'readonly', async (s) => {
      for (const c of [...COLECOES, 'config']) {
        const v = await pedido(s.get(c));
        if (c === 'config') DB.config = mesclarConfig(v);
        else DB[c] = Array.isArray(v) ? v : [];
      }
    });
    return DB;
  }

  const sujas = new Set();
  let tGrav = null;
  const ouvintes = [];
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

  async function substituirTudo(dados) {
    COLECOES.forEach((c) => (DB[c] = Array.isArray(dados[c]) ? dados[c] : []));
    DB.config = mesclarConfig(dados.config);
    COLECOES.forEach((c) => sujas.add(c)); sujas.add('config');
    await gravarAgora();
  }

  function exportarTudo() {
    const o = { config: DB.config };
    COLECOES.forEach((c) => (o[c] = DB[c]));
    return JSON.parse(JSON.stringify(o));
  }

  function auditar(acao, detalhe, dadosAntes) {
    DB.auditoria.push({ id: OL.uid('au'), em: OL.agoraISO(), acao, detalhe: String(detalhe || ''), antes: dadosAntes === undefined ? undefined : dadosAntes });
    if (DB.auditoria.length > 5000) DB.auditoria = DB.auditoria.slice(-5000);
    sujas.add('auditoria');
  }

  const sistemaGet = (k) => tx('sistema', 'readonly', (s) => pedido(s.get(k)));
  const sistemaSet = (k, v) => tx('sistema', 'readwrite', (s) => { s.put(v, k); });

  async function pedirPersistencia() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
    return false;
  }

  Object.assign(OL, { DB, COLECOES, CONFIG_PADRAO, VERSAO_ESQUEMA, db: { abrir, carregar, salvar, gravarAgora, substituirTudo, exportarTudo, auditar, aoSalvar, sistemaGet, sistemaSet, pedirPersistencia } });
})(window.OL);
