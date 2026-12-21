/* =====================================================================
   SCHIBELGS – FINANCEIRO · database.js  (sistema refeito do zero em 11/12/2026)
   Banco local em IndexedDB "schibelgs_financeiro_v2".
   O banco antigo ("schibelgs_financeiro_v1") NÃO é apagado nem lido: fica
   guardado no navegador, e o sistema antigo inteiro está em
   backups/financeiro-antigo-antes-do-zero-2026-12-11.

   Coleções:
     contas            – contas do banco (de onde sai o Pix e o boleto)
     cartoes           – cartões de crédito (dia de fechamento e vencimento)
     faturas           – pagamentos de cada fatura (cartão + mês do vencimento)
     categorias        – categorias de despesa e de receita (lista simples)
     estabelecimentos  – nome fantasia aprendido na importação da fatura
     lancamentos       – despesas e receitas
     documentos        – planilhas importadas (nome da cópia guardada; ver documentos.js)
     auditoria         – registro de tudo o que foi alterado
     config            – preferências (objeto único)

   Valores em CENTAVOS (número inteiro). Excluir = mandar para a Lixeira
   (campo "excluido"), nunca apagar de verdade.
   ===================================================================== */
(function (OL) {
  'use strict';
  const NOME_BANCO = 'schibelgs_financeiro_v2';
  const VERSAO_ESQUEMA = 3; // 3 = sistema simples refeito do zero (11/12/2026)
  const COLECOES = ['contas', 'cartoes', 'faturas', 'categorias', 'estabelecimentos', 'lancamentos', 'transferencias', 'documentos', 'auditoria']; // transferencias: 11/12/2026 · documentos: 12/12/2026

  /* categorias de DESPESA informadas pelo usuário (11/12/2026); os códigos cat_ini_N são usados pela importação da fatura */
  const CATEGORIAS_INICIAIS = ['Combustível', 'Alimentação', 'Supermercado', 'Hospedagem', 'Pedágios', 'Manutenção de veículos', 'Saúde',
    'Moradia', 'Telefone e internet', 'Assinaturas', 'Viagens', 'Impostos e taxas', 'Serviços profissionais', 'Outras despesas'];
  /* categorias de RECEITA (lista simples; dá para renomear e criar outras na aba Categorias) */
  const RECEITAS_INICIAIS = [['rc_comissao', 'Comissões'], ['rc_reembolso', 'Reembolsos'], ['rc_outras', 'Outras receitas']];

  const CONFIG_PADRAO = { esquema: VERSAO_ESQUEMA, semeado: false, ultimoBackup: null, alteradoEm: null };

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
    fotografar();
    if (!DB.config.semeado) semear();
    return DB;
  }

  /** Primeira abertura: cria as categorias (só as que ainda não existem). */
  function semear() {
    const agora = OL.agoraISO(), tem = (id) => DB.categorias.some((x) => x.id === id);
    CATEGORIAS_INICIAIS.forEach((nome, i) => { if (!tem('cat_ini_' + i)) DB.categorias.push({ id: 'cat_ini_' + i, nome: M(nome), tipo: 'despesa', ordem: i, ativo: true, criadoEm: agora, alteradoEm: agora }); });
    RECEITAS_INICIAIS.forEach(([id, nome], i) => { if (!tem(id)) DB.categorias.push({ id, nome: M(nome), tipo: 'receita', ordem: i, ativo: true, criadoEm: agora, alteradoEm: agora }); });
    auditar('categorias_iniciais', 'despesa: ' + CATEGORIAS_INICIAIS.join(', ') + ' · receita: ' + RECEITAS_INICIAIS.map((x) => x[1]).join(', '));
    DB.config.semeado = true;
    salvar('categorias', 'config', 'auditoria');
  }

  /* LETRA MAIÚSCULA: campos de texto digitados de cada coleção (histórico e auditoria não são reescritos). */
  const TEXTOS = { contas: ['nome', 'banco'], cartoes: ['nome', 'bandeira'], categorias: ['nome'], estabelecimentos: ['razao', 'fantasia'],
    lancamentos: ['descricao', 'favorecido', 'observacao'], transferencias: ['descricao'], faturas: [] };
  const M = (s) => (typeof s === 'string' ? s.toLocaleUpperCase('pt-BR') : s);
  function maiusculas(c, x) {
    if (!x || !TEXTOS[c]) return false;
    const antes = JSON.stringify(x);
    for (const k of TEXTOS[c]) if (typeof x[k] === 'string') x[k] = M(x[k]);
    for (const p of x.pagamentos || []) { if (typeof p.obs === 'string') p.obs = M(p.obs); if (p.estornado && typeof p.estornado.motivo === 'string') p.estornado.motivo = M(p.estornado.motivo); }
    return JSON.stringify(x) !== antes;
  }

  /* Carimbo automático: todo registro que mudou desde a última gravação recebe alteradoEm = agora
     (é isso que diz, ao juntar com o arquivo da pasta, qual versão é a mais nova). */
  const ultimo = {};
  function fotografar() { COLECOES.forEach((c) => { ultimo[c] = new Map((DB[c] || []).map((x) => [x.id, JSON.stringify(x)])); }); }
  function carimbar(c) {
    if (c === 'config' || c === 'auditoria' || !ultimo[c]) return;
    const agora = OL.agoraISO();
    for (const x of DB[c]) {
      maiusculas(c, x);
      const j = JSON.stringify(x), v = ultimo[c].get(x.id);
      if (v === j) continue;
      if (v ? JSON.parse(v).alteradoEm === x.alteradoEm : !x.alteradoEm) x.alteradoEm = agora;
      ultimo[c].set(x.id, JSON.stringify(x));
    }
  }

  const sujas = new Set();
  let tGrav = null;
  const ouvintes = [];
  /* 11/12/2026: quando o Financeiro é aberto em outra aba, esta aba para de gravar (para não apagar o que a aba nova fizer) */
  let parado = false;
  async function parar() { clearTimeout(tGrav); try { await gravarAgora(); } catch (e) { console.warn(e); } parado = true; }
  function salvar(...colecoes) {
    if (parado) return Promise.resolve();
    (colecoes.length ? colecoes : [...COLECOES, 'config']).forEach((c) => { sujas.add(c); carimbar(c); });
    DB.config.alteradoEm = OL.agoraISO();
    sujas.add('config');
    if (OL.fin) OL.fin.invalidar();
    return new Promise((res, rej) => {
      clearTimeout(tGrav);
      tGrav = setTimeout(() => gravarAgora().then(res, rej), 120);
    });
  }
  async function gravarAgora() {
    if (parado) return;
    const lista = [...sujas]; sujas.clear();
    if (!lista.length) return;
    try {
      await tx('colecoes', 'readwrite', (s) => { lista.forEach((c) => s.put(c === 'config' ? DB.config : DB[c], c)); });
      ouvintes.forEach((f) => { try { f(lista); } catch (e) { console.warn(e); } });
      OL.$('#saveState') && (OL.$('#saveState').textContent = '✓ Salvo ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      console.error(e);
      lista.forEach((c) => sujas.add(c));
      OL.toast('⚠️ Erro ao gravar no banco local: ' + (e.message || e) + '. Faça um backup agora.', 'erro', 9000);
      throw e;
    }
  }
  const aoSalvar = (fn) => ouvintes.push(fn);

  async function substituirTudo(dados) {
    COLECOES.forEach((c) => (DB[c] = Array.isArray(dados[c]) ? dados[c] : []));
    COLECOES.forEach((c) => DB[c].forEach((x) => maiusculas(c, x)));
    DB.config = mesclarConfig(dados.config);
    COLECOES.forEach((c) => sujas.add(c)); sujas.add('config');
    fotografar();
    if (OL.fin) OL.fin.invalidar();
    await gravarAgora();
  }
  function exportarTudo() {
    const o = { config: DB.config };
    COLECOES.forEach((c) => (o[c] = DB[c]));
    return JSON.parse(JSON.stringify(o));
  }
  function auditar(acao, detalhe, dadosAntes) {
    DB.auditoria.push({ id: OL.uid('au'), em: OL.agoraISO(), acao, detalhe: String(detalhe || ''), antes: dadosAntes === undefined ? undefined : JSON.parse(JSON.stringify(dadosAntes)) });
    if (DB.auditoria.length > 20000) DB.auditoria = DB.auditoria.slice(-20000);
    sujas.add('auditoria');
  }
  const sistemaGet = (k) => tx('sistema', 'readonly', (s) => pedido(s.get(k)));
  const sistemaSet = (k, v) => tx('sistema', 'readwrite', (s) => { s.put(v, k); });
  async function pedirPersistencia() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
    return false;
  }

  Object.assign(OL, { DB, COLECOES, CONFIG_PADRAO, VERSAO_ESQUEMA, CATEGORIAS_INICIAIS, db: { abrir, carregar, salvar, gravarAgora, substituirTudo, exportarTudo, auditar, aoSalvar, sistemaGet, sistemaSet, pedirPersistencia, parar, parado: () => parado } });
})(window.OL);
