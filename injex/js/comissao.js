/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · comissao.js
   Cálculo da comissão e previsão por mês de pagamento.

   Regra (confirmada pelo representante em 06/12/2026):
   - comissão da NF = base × percentual (padrão: 2,77% sobre o total da NF);
   - a comissão de cada parcela é a comissão da NF × valor da parcela ÷
     soma das parcelas (a última parcela absorve o arredondamento);
   - o fechamento vai do dia 1 ao fim do mês e considera o PAGAMENTO DO
     CLIENTE; a Injex paga no dia 10 do mês seguinte (config.mesPag/diaPag);
   - recebimento parcial: comissão proporcional ao valor pago.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, r2, normNF } = OL;

  const pctAtual = () => Number(DB.config.percentual) || 0;
  const ROTULO_BASE = { vNF: 'total da nota', vProd: 'valor dos produtos', vProdIPI: 'produtos + IPI' };

  function baseNota(n) {
    const b = DB.config.base;
    if (b === 'vProd') return r2(n.valorProdutos);
    if (b === 'vProdIPI') return r2((n.valorProdutos || 0) + (n.ipi || 0));
    return r2(n.valorTotal);
  }

  let cache = null;
  const invalidar = () => { cache = null; };

  /** Resumo de uma NF: comissão, parcelas, recebimentos e situação. */
  function resumoNota(n) {
    if (!cache) cache = new Map();
    if (cache.has(n.id)) return cache.get(n.id);
    const hoje = OL.hoje();
    const base = baseNota(n), pct = pctAtual();
    let comNF = r2(base * pct / 100);
    const somaParc = n.parcelas.reduce((s, p) => s + p.valor, 0) || 1;
    let acum = 0;
    const parcelas = n.parcelas.map((p, i) => {
      const ultima = i === n.parcelas.length - 1;
      const comOrig = ultima ? r2(comNF - acum) : r2(comNF * p.valor / somaParc);
      acum = r2(acum + comOrig);
      /* PRORROGAÇÃO DE TÍTULO (pedido do usuário 10/12/2026): o cliente pede prorrogação e manda o título novo
         (boleto em PDF ou e-mail). Vale a ÚLTIMA prorrogação: nova data de vencimento e NOVO VALOR do título; a comissão
         prevista da parcela acompanha o novo valor (comissão original × novo valor ÷ valor original). O vencimento e o
         valor originais do XML continuam guardados em p.venc / p.valor; o histórico fica em p.prorrog. */
      const pr = (p.prorrog || []).length ? p.prorrog[p.prorrog.length - 1] : null;
      const venc = pr && pr.venc ? pr.venc : p.venc;
      const valor = pr && pr.valor > 0 ? r2(pr.valor) : p.valor;
      const comPrev = pr && p.valor ? r2(comOrig * valor / p.valor) : comOrig;
      const recs = DB.recebimentos.filter((r) => r.notaId === n.id && r.parcela === p.nDup).sort((a, b) => a.data.localeCompare(b.data));
      const recebido = r2(recs.reduce((s, r) => s + r.valor, 0));
      const quitada = recebido >= valor - 0.01;
      const fator = valor ? Math.min(1, recebido / valor) : 0;
      const comCalc = r2(comPrev * fator);
      const dataReceb = recs.length ? recs[recs.length - 1].data : '';
      let situacao;
      if (quitada) situacao = 'paga pelo cliente';
      else if (recebido > 0) situacao = 'paga em parte';
      else if (p.atraso) situacao = 'em atraso';
      else if (venc < hoje) situacao = 'vencida';
      else situacao = 'a vencer';
      return { ...p, venc, valor, vencOriginal: p.venc, valorOriginal: p.valor, prorrogada: !!pr, prorrog: p.prorrog || [], n: i + 1, de: n.parcelas.length, comPrev, comOrig, comCalc, recebido, quitada, dataReceb, recs, situacao };
    });
    const comNFOriginal = comNF;
    if (parcelas.some((p) => p.prorrogada)) comNF = r2(parcelas.reduce((s, p) => s + p.comPrev, 0)); // com títulos prorrogados, vale a soma das parcelas
    const recebido = r2(parcelas.reduce((s, p) => s + p.recebido, 0));
    const comRecebida = r2(parcelas.reduce((s, p) => s + p.comCalc, 0));
    let situacao = 'a vencer';
    if (parcelas.every((p) => p.quitada)) situacao = 'paga pelo cliente';
    else if (parcelas.some((p) => p.situacao === 'em atraso')) situacao = 'em atraso';
    else if (recebido > 0) situacao = 'paga em parte';
    else if (parcelas.some((p) => p.situacao === 'vencida')) situacao = 'vencida';
    const R = { base, pct, comNF, comNFOriginal, parcelas, recebido, comRecebida, situacao };
    cache.set(n.id, R);
    return R;
  }

  const mesPagDe = (ref) => OL.mesMais(ref, DB.config.mesPag ?? 1);
  const conferidoDoMes = (mes) => DB.conferidos.find((c) => c.mes === mes) || null;

  /**
   * Comissão por MÊS DE PAGAMENTO (AAAA-MM). Para cada parcela:
   *  - pagoCliente: cliente pagou (lançado) → fechamento do mês do pagamento, pago no mês seguinte;
   *  - aVencer:     ainda não venceu → previsto para o mês seguinte ao vencimento;
   *  - estimado:    venceu e não foi lançado pagamento → presume que o cliente pagou no vencimento;
   *  - atraso:      marcada "em atraso" → projetada para o mês seguinte ao atual;
   *  - conferir:    venceu há tanto tempo que a comissão já deveria ter sido paga; fica FORA do
   *                 total até você lançar o pagamento do cliente (ou marcar em atraso).
   * Se houver valor conferido pela Injex no mês, ele vale como total do mês.
   * Acertos de contas (DB.ajustes) somam/descontam sobre esse total.
   */
  function previsaoPorMes() {
    const hoje = OL.hoje(), mesAtual = hoje.slice(0, 7);
    const M = new Map();
    const mes = (m) => {
      if (!M.has(m)) M.set(m, { mes: m, pagoCliente: 0, estimado: 0, aVencer: 0, atraso: 0, conferir: 0, calculado: 0, ajuste: 0, ajustes: [], total: 0, conferidaInjex: null, itens: [] });
      return M.get(m);
    };
    for (const n of DB.notas) {
      const R = resumoNota(n);
      const cli = n.cliente.fantasia || n.cliente.nome;
      for (const p of R.parcelas) {
        const base = { nf: n.numero, notaId: n.id, parcela: `${p.n}/${p.de}`, cliente: cli, venc: p.venc, valorParcela: p.valor };
        if (p.recebido > 0) {
          const ref = (p.dataReceb || p.venc).slice(0, 7);
          const m = mes(mesPagDe(ref));
          m.pagoCliente += p.comCalc;
          m.itens.push({ ...base, tipo: 'pagoCliente', motivo: `cliente pagou em ${OL.fmtD(p.dataReceb)}`, valor: p.comCalc });
        }
        if (p.quitada) continue;
        const resto = r2(p.comPrev - p.comCalc);
        if (resto <= 0) continue;
        const refV = (window.diaUtilVenc ? window.diaUtilVenc(p.venc) : p.venc).slice(0, 7); // pago no próximo dia útil (12/12/2026)
        let tipo, pm, motivo;
        if (p.atraso) { tipo = 'atraso'; pm = mesPagDe(mesAtual); motivo = 'cliente em atraso: se pagar este mês, entra no próximo pagamento'; }
        else if (p.venc >= hoje) { tipo = 'aVencer'; pm = mesPagDe(refV); motivo = 'a vencer'; }
        else { tipo = 'estimado'; pm = mesPagDe(refV); motivo = 'vencida: presume pagamento no vencimento'; }
        if (pm < mesAtual) { tipo = 'conferir'; pm = mesAtual; motivo = `venceu em ${OL.fmtD(p.venc)}: lance o pagamento do cliente ou marque em atraso (fora do total)`; }
        const m = mes(pm);
        m[tipo] += resto;
        m.itens.push({ ...base, tipo, motivo, valor: resto });
      }
    }
    for (const c of DB.conferidos) mes(c.mes);
    /* ACERTO DE CONTAS (10/12/2026, pedido do usuário): débitos/créditos lançados à mão no mês do pagamento (DB.ajustes) */
    for (const a of DB.ajustes || []) { if (!a || !a.mes) continue; const m = mes(a.mes); m.ajuste += Number(a.valor) || 0; m.ajustes.push(a); }
    for (const m of M.values()) {
      ['pagoCliente', 'estimado', 'aVencer', 'atraso', 'conferir'].forEach((x) => (m[x] = r2(m[x])));
      m.calculado = r2(m.pagoCliente + m.estimado + m.aVencer + m.atraso);
      const c = conferidoDoMes(m.mes);
      m.conferidaInjex = c ? r2(c.valor) : null;
      m.ajuste = r2(m.ajuste);
      m.total = r2((c ? r2(c.valor) : m.calculado) + m.ajuste); // acerto de contas soma/desconta sobre o valor do mês
      m.itens.sort((a, b) => (a.venc || '').localeCompare(b.venc || '') || String(a.nf).localeCompare(String(b.nf)));
    }
    return M;
  }

  /** Meses de pagamento a partir do atual (sempre inclui o atual e o próximo). */
  function previsaoFutura() {
    const M = previsaoPorMes(), atual = OL.hoje().slice(0, 7);
    const vazio = (mes) => ({ mes, pagoCliente: 0, estimado: 0, aVencer: 0, atraso: 0, conferir: 0, calculado: 0, ajuste: 0, ajustes: [], total: 0, conferidaInjex: null, itens: [] });
    const ks = [...M.keys()].filter((m) => m >= atual).sort();
    const ult = ks.length ? ks.at(-1) : atual;
    const out = []; let m = atual;
    while ((m <= ult || out.length < 2) && out.length < 24) { out.push(M.get(m) || vazio(m)); m = OL.mesMais(m, 1); }
    return out;
  }

  /** Todos os meses (passados e futuros), do mais novo para o mais antigo. */
  function todosOsMeses() {
    const M = previsaoPorMes(), atual = OL.hoje().slice(0, 7);
    for (const m of [atual, OL.mesMais(atual, 1)]) if (!M.has(m)) M.set(m, { mes: m, pagoCliente: 0, estimado: 0, aVencer: 0, atraso: 0, conferir: 0, calculado: 0, ajuste: 0, ajustes: [], total: 0, conferidaInjex: null, itens: [] });
    return [...M.values()].sort((a, b) => b.mes.localeCompare(a.mes));
  }

  /** Texto do pagamento de um mês: "dia 10/12 · fechamento de novembro". */
  function textoPagamento(mes) {
    const ref = OL.mesMais(mes, -(DB.config.mesPag ?? 1));
    return (DB.config.diaPag ? `dia ${String(DB.config.diaPag).padStart(2, '0')}/${mes.slice(5)} · ` : '') + `fechamento de ${OL.MESES_NOME[+ref.slice(5) - 1]}`;
  }

  const notaPorNumero = (nf) => DB.notas.find((n) => normNF(n.numero) === normNF(nf));

  OL.com = { baseNota, resumoNota, previsaoPorMes, previsaoFutura, todosOsMeses, textoPagamento, conferidoDoMes, invalidar, pctAtual, ROTULO_BASE, notaPorNumero };
  OL.db.aoSalvar(() => invalidar());
})(window.OL);
