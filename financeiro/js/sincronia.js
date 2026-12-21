/* =====================================================================
   SCHIBELGS – FINANCEIRO · sincronia.js (11/12/2026)
   Junta (mescla) os dados de dois aparelhos — computador e celular —
   sem perder nada:
   · cada registro (conta, cartão, lançamento…) é comparado pelo código;
     se só existe de um lado, entra; se existe dos dois, vale a versão
     alterada por último (campo alteradoEm);
   · pagamentos, recebimentos e histórico de um lançamento ou fatura são
     SOMADOS dos dois lados (um pagamento feito no celular e outro no
     computador ficam os dois); um estorno feito em qualquer lado vale;
   · exclusão é só uma marca (Lixeira), então também é levada de um lado
     para o outro sem apagar nada;
   · o histórico de alterações (auditoria) é a soma dos dois.
   Função pura: não grava nada; quem chama decide o que fazer.
   ===================================================================== */
(function (OL) {
  'use strict';
  const quando = (x) => (x && (x.alteradoEm || x.criadoEm || x.em)) || '';

  /** junta listas de sub-registros (pagamentos) pelo id; estorno de qualquer lado prevalece */
  function juntarPagamentos(a = [], b = []) {
    const m = new Map();
    for (const p of [...a, ...b]) {
      const k = p.id || `${p.data}|${p.valor}|${p.contaId}|${p.em}`;
      const atual = m.get(k);
      if (!atual) { m.set(k, JSON.parse(JSON.stringify(p))); continue; }
      if (!atual.estornado && p.estornado) atual.estornado = JSON.parse(JSON.stringify(p.estornado));
    }
    return [...m.values()].sort((x, y) => (String(x.em || x.data) < String(y.em || y.data) ? -1 : 1));
  }
  function juntarHistorico(a = [], b = []) {
    const m = new Map();
    for (const h of [...a, ...b]) m.set(`${h.em}|${h.acao}|${h.detalhe || ''}`, h);
    return [...m.values()].sort((x, y) => (x.em < y.em ? -1 : 1));
  }
  function juntarRegistro(l, r) {
    const vence = quando(r) > quando(l) ? r : l;
    const out = JSON.parse(JSON.stringify(vence));
    if (l.pagamentos || r.pagamentos) out.pagamentos = juntarPagamentos(l.pagamentos, r.pagamentos);
    if (l.historico || r.historico) out.historico = juntarHistorico(l.historico, r.historico);
    // excluído/cancelado de um lado e alterado depois do outro: vale o mais recente (já está em "vence")
    return out;
  }
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /**
   * Mescla os dados deste aparelho (local) com os de outro (remoto).
   * Devolve { dados, mudouLocal, mudouRemoto, novosDoRemoto, novosDoLocal }.
   * mudouLocal = este aparelho precisa receber algo; mudouRemoto = o outro lado precisa ser atualizado.
   */
  function mesclar(local, remoto, colecoes) {
    colecoes = colecoes || OL.COLECOES;
    const dados = { config: Object.assign({}, remoto.config || {}, local.config || {}) };
    let mudouLocal = false, mudouRemoto = false, novosDoRemoto = 0, novosDoLocal = 0;
    for (const c of colecoes) {
      const L = local[c] || [], R = remoto[c] || [];
      if (c === 'auditoria') {
        const m = new Map(); L.forEach((a) => m.set(a.id, a)); let n = 0;
        R.forEach((a) => { if (!m.has(a.id)) { m.set(a.id, a); n++; } });
        dados[c] = [...m.values()].sort((x, y) => (x.em < y.em ? -1 : 1));
        if (n) mudouLocal = true;
        if (dados[c].length !== R.length) mudouRemoto = true;
        continue;
      }
      const mr = new Map(R.map((x) => [x.id, x])), vistos = new Set(), out = [];
      for (const x of L) {
        vistos.add(x.id);
        const y = mr.get(x.id);
        if (!y) { out.push(x); novosDoLocal++; mudouRemoto = true; continue; }
        if (igual(x, y)) { out.push(x); continue; }
        const j = juntarRegistro(x, y);
        if (!igual(j, x)) mudouLocal = true;
        if (!igual(j, y)) mudouRemoto = true;
        out.push(j);
      }
      for (const y of R) if (!vistos.has(y.id)) { out.push(y); novosDoRemoto++; mudouLocal = true; }
      dados[c] = out;
    }
    const maior = (k) => [local.config?.[k], remoto.config?.[k]].filter(Boolean).sort().pop() || null;
    dados.config.alteradoEm = maior('alteradoEm');
    dados.config.ultimoBackup = maior('ultimoBackup');
    dados.config.semeado = !!(local.config?.semeado || remoto.config?.semeado);
    return { dados, mudouLocal, mudouRemoto, novosDoRemoto, novosDoLocal };
  }

  OL.sinc = { mesclar, juntarPagamentos, juntarHistorico };
})(window.OL);
