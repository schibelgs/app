/* =====================================================================
   SCHIBELGS – FINANCEIRO · regras.js  (sistema simples, refeito em 11/12/2026)
   Todas as contas ficam aqui, para painel, listas e relatórios usarem a mesma regra.

   REGRAS (combinadas com o usuário em 11/12/2026):
   · Três formas: CARTÃO de crédito, PIX e BOLETO.
   · (Receitas, e despesas criadas antes de 14/12/2026) Pix e boleto estão pagos (ou recebidos) na data do lançamento,
     saindo (ou entrando) na conta escolhida. Data futura = agendado: aparece
     em "A pagar e a receber" e só mexe no saldo quando a data chegar.
   · Cartão: a compra cai na fatura pelo dia do fechamento; parcela k cai
     k−1 faturas depois. A fatura só fica paga quando o pagamento é registrado,
     e é o pagamento da fatura que sai da conta.
   · Despesa do mês = tudo o que tem data no mês. CARTÃO (mudado em 11/12/2026, confirmado):
     as compras contam no mês do VENCIMENTO da fatura em que caem (a fatura de dezembro
     conta em dezembro, com o total dela). Crédito/estorno no cartão abate as despesas.
   · Saldo da conta = saldo inicial (no começo do dia informado) + receitas
     − despesas Pix/boleto − faturas pagas, com data a partir desse dia até hoje.
   · BOLETO IMPORTADO (11/12/2026, confirmado): fica "a pagar" até o usuário clicar em
     Pagar (data e conta do pagamento). Vencido sem pagar = aparece como vencido.
     Só o pagamento mexe no saldo, na data do pagamento. Na despesa do mês ele conta
     pela data do vencimento, como os outros lançamentos.
   · DESPESA NOVA POR PIX OU BOLETO (14/12/2026, confirmado): toda despesa criada a partir desta data segue a
     mesma regra do boleto importado (campo "pagarManual"), com data passada, de hoje ou futura: só conta como
     paga, e só sai da conta, depois do botão Pagar. As que já existiam continuam pagas na data. Receita não muda.
   · PAGAR ADIANTADO (11/12/2026, confirmado): Pix/boleto agendado pode ser pago antes da data.
     O valor sai da conta na data do pagamento e o item sai de "A pagar"; na despesa do mês
     continua contando pela data do vencimento.
   · PAGAMENTO AGENDADO (14/12/2026, pedido do usuário): no botão Pagar, data futura = agendado. Continua em
     "A pagar" na data do pagamento, só sai da conta nesse dia, e nesse dia passa a contar como pago.
   · DIA EM QUE ENTROU NA CONTA (14/12/2026, confirmado): a receita pode ter esse dia diferente da data dela (campo
     "entrouEm", usado nas notas de comissão). O mês da receita segue a data (emissão da nota); o saldo da conta
     e o "a receber" seguem o dia em que entrou. Sem o campo, vale a data, como antes.
   · Transferência entre contas: sai de uma e entra na outra na mesma data.
   · Excluir = Lixeira (nada é apagado de verdade).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB } = OL;
  const z = (n) => String(n).padStart(2, '0');
  const ativo = (x) => x && !x.excluido;

  const FORMAS = { cartao: 'Cartão', pix: 'Pix', boleto: 'Boleto' };
  /** boleto importado: espera o usuário registrar o pagamento */
  const pagaManual = (l) => !!(l && l.pagarManual && !l.cartaoId);
  const aPagarManual = (l) => pagaManual(l) && !l.quitacao;

  /* ---------- dinheiro em centavos ---------- */
  const centavos = (v) => Math.round(OL.parseNum(v) * 100);
  const brlC = (c) => OL.brl((Number(c) || 0) / 100);
  const numC = (c) => OL.numBR((Number(c) || 0) / 100);
  const soma = (arr, f) => arr.reduce((s, x) => s + (f ? f(x) : x), 0);
  /** Divide um total em n parcelas de centavos inteiros; a diferença de centavos vai na 1ª parcela. */
  function dividir(totalC, n) {
    n = Math.max(1, Math.floor(n) || 1);
    const base = Math.floor(totalC / n), resto = totalC - base * n;
    return Array.from({ length: n }, (_, i) => base + (i === 0 ? resto : 0));
  }

  /* ---------- datas ---------- */
  const ultimoDia = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const dataNoMes = (ym, dia) => `${ym}-${z(Math.min(Math.max(1, dia | 0), ultimoDia(ym)))}`;
  const fimMes = (ym) => `${ym}-${z(ultimoDia(ym))}`;
  const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T12:00:00'));
  /** data da parcela k (k=1 é a data da compra; as outras, o mesmo dia nos meses seguintes) */
  const dataDaParcela = (dataCompra, k) => (k > 1 ? dataNoMes(OL.mesMais(dataCompra.slice(0, 7), k - 1), +dataCompra.slice(8, 10)) : dataCompra);

  /* ---------- cartão de crédito ----------
     A fatura é identificada pelo MÊS DO VENCIMENTO ("AAAA-MM").
     Compra depois do dia do fechamento (ou no próprio dia) → fatura seguinte.
     Se o vencimento é num dia menor ou igual ao do fechamento, a fatura vence no mês seguinte ao fechamento. */
  function mesFechamentoDaCompra(cartao, dataISO) {
    const ym = dataISO.slice(0, 7), d = +dataISO.slice(8, 10);
    const fech = +dataNoMes(ym, cartao.diaFechamento).slice(8, 10);
    return d >= fech ? OL.mesMais(ym, 1) : ym;
  }
  const venceNoMesSeguinte = (c) => Number(c.diaVencimento) <= Number(c.diaFechamento);
  const refDaCompra = (cartao, dataISO, parcela = 0) => { const mf = OL.mesMais(mesFechamentoDaCompra(cartao, dataISO), parcela); return venceNoMesSeguinte(cartao) ? OL.mesMais(mf, 1) : mf; };
  function datasFatura(cartao, ref) {
    const mesFech = venceNoMesSeguinte(cartao) ? OL.mesMais(ref, -1) : ref;
    return { fechamento: dataNoMes(mesFech, cartao.diaFechamento), vencimento: dataNoMes(ref, cartao.diaVencimento) };
  }

  /* ---------- memória dos cálculos (refeita quando os dados mudam) ---------- */
  let memo = null;
  function ctx(hoje) {
    hoje = hoje || OL.hoje();
    const chave = (DB.config.alteradoEm || '') + '|' + hoje + '|' + DB.lancamentos.length + '|' + DB.faturas.length + '|' + DB.contas.length + '|' + DB.cartoes.length;
    if (memo && memo.chave === chave) return memo;
    memo = { chave, hoje, faturas: new Map() };
    return memo;
  }
  const invalidar = () => { memo = null; };

  const cartaoPorId = (id) => DB.cartoes.find((c) => c.id === id);
  const contaPorId = (id) => DB.contas.find((c) => c.id === id);
  const categoriaPorId = (id) => DB.categorias.find((c) => c.id === id);
  const lancAtivos = () => DB.lancamentos.filter(ativo);
  const noCartao = (l) => !!l.cartaoId;
  const pagamentosAtivos = (lista) => (lista || []).filter((p) => !p.estornado);

  /* ---------- faturas ---------- */
  const compras = (cartaoId, ref) => DB.lancamentos.filter((l) => ativo(l) && l.cartaoId === cartaoId && l.faturaRef === ref);
  /** status: sem compras | aberta | fechada | vencida | parcial | paga */
  function fatura(cartaoId, ref, hoje) {
    const C = ctx(hoje), k = cartaoId + '|' + ref;
    if (C.faturas.has(k)) return C.faturas.get(k);
    const cartao = cartaoPorId(cartaoId) || { diaFechamento: 1, diaVencimento: 10 };
    const itens = compras(cartaoId, ref);
    const reg = DB.faturas.find((f) => f.cartaoId === cartaoId && f.ref === ref && !f.excluido) || null;
    const pags = pagamentosAtivos(reg && reg.pagamentos);
    const total = soma(itens, (l) => (l.tipo === 'receita' ? -l.valor : l.valor)); // receita no cartão = crédito/estorno
    const pago = soma(pags, (p) => p.valor);
    const { fechamento, vencimento } = datasFatura(cartao, ref);
    let status;
    if (total <= 0 && pago === 0) status = itens.length ? 'paga' : 'sem compras';
    else if (pago >= total) status = 'paga';
    else if (pago > 0) status = 'parcial';
    else if (C.hoje > vencimento) status = 'vencida';
    else if (C.hoje >= fechamento) status = 'fechada';
    else status = 'aberta';
    const r = { cartaoId, ref, itens, registro: reg, pagamentos: pags, total, pago, restante: Math.max(0, total - pago), credito: Math.max(0, pago - total), fechamento, vencimento, status, vencida: pago < total && C.hoje > vencimento };
    C.faturas.set(k, r);
    return r;
  }
  /** data do último pagamento da fatura ('' se não há) e a lista deles, para as etiquetas "paga dd/mm/aaaa" (14/12/2026) */
  const ultimoPagamento = (f) => f.pagamentos.reduce((m, p) => (p.data > m ? p.data : m), '');
  const textoPagamentos = (f) => f.pagamentos.slice().sort((a, b) => (a.data < b.data ? -1 : 1)).map((p) => `${OL.fmtD(p.data)}: ${brlC(p.valor)}`).join(' · ');
  /** despesa com o pagamento marcado para uma data que ainda não chegou ('' = não está agendada) */
  const pagamentoAgendado = (l, hoje) => (l && !noCartao(l) && l.quitacao && l.quitacao.data > (hoje || OL.hoje()) ? l.quitacao.data : '');
  /** dia em que a despesa foi paga ('' = ainda não): no cartão, quando a fatura ficou paga */
  function pagoEm(l, hoje) {
    if (noCartao(l)) { const f = fatura(l.cartaoId, l.faturaRef, hoje); const d = f.status === 'paga' ? ultimoPagamento(f) : ''; return d <= (hoje || OL.hoje()) ? d : ''; }
    if (l.tipo !== 'despesa') return '';
    if (l.quitacao) return pagamentoAgendado(l, hoje) ? '' : l.quitacao.data;
    return !pagaManual(l) && l.data <= (hoje || OL.hoje()) ? l.data : '';
  }
  function faturasDoCartao(cartaoId, hoje) {
    const refs = new Set();
    DB.lancamentos.forEach((l) => { if (ativo(l) && l.cartaoId === cartaoId && l.faturaRef) refs.add(l.faturaRef); });
    DB.faturas.forEach((f) => { if (!f.excluido && f.cartaoId === cartaoId) refs.add(f.ref); });
    return [...refs].sort().map((ref) => fatura(cartaoId, ref, hoje));
  }
  /** fatura "da vez": a mais antiga não paga; senão, a que está aberta hoje */
  function faturaAtual(cartao, hoje) {
    hoje = hoje || OL.hoje();
    const lista = faturasDoCartao(cartao.id, hoje).filter((f) => f.status !== 'paga' && f.status !== 'sem compras');
    if (lista.length) return lista[0];
    return fatura(cartao.id, refDaCompra(cartao, hoje), hoje);
  }

  /** dia em que o lançamento mexe na conta: receita com "entrouEm" = esse dia; o resto = a própria data */
  const diaNaConta = (l) => (l.tipo === 'receita' && !noCartao(l) && l.entrouEm && ehData(l.entrouEm) ? l.entrouEm : l.data);

  /* ---------- contas: saldo e extrato ---------- */
  /** movimentos de uma conta (ou de todas, contaId = null): Pix/boleto e pagamentos de fatura. valor + entra, − sai */
  function movimentos(contaId) {
    const out = [];
    for (const l of lancAtivos()) {
      if (noCartao(l)) continue;
      if (pagaManual(l) || l.quitacao) { // boleto importado ou pago adiantado: o pagamento registrado é que mexe no saldo
        const q = l.quitacao; if (!q || !q.contaId || (contaId && q.contaId !== contaId)) continue;
        out.push({ data: q.data, contaId: q.contaId, valor: -l.valor, descricao: l.descricao, origem: 'lanc', l });
        continue;
      }
      if (!l.contaId || (contaId && l.contaId !== contaId)) continue;
      out.push({ data: diaNaConta(l), contaId: l.contaId, valor: l.tipo === 'receita' ? l.valor : -l.valor, descricao: l.descricao, origem: 'lanc', l });
    }
    for (const f of DB.faturas) {
      if (!ativo(f)) continue;
      const c = cartaoPorId(f.cartaoId);
      for (const p of pagamentosAtivos(f.pagamentos)) {
        if (!p.contaId || (contaId && p.contaId !== contaId)) continue;
        out.push({ data: p.data, contaId: p.contaId, valor: -p.valor, descricao: `FATURA ${c ? c.nome : ''} ${OL.mesNome(f.ref).toLocaleUpperCase('pt-BR')}`, origem: 'fatura', f, p });
      }
    }
    /* transferência entre contas (11/12/2026): sai de uma conta e entra na outra na mesma data; não é receita nem despesa */
    for (const t of DB.transferencias || []) {
      if (!ativo(t)) continue;
      if (!contaId || t.deId === contaId) out.push({ data: t.data, contaId: t.deId, valor: -t.valor, descricao: t.descricao, origem: 'transf', t });
      if (!contaId || t.paraId === contaId) out.push({ data: t.data, contaId: t.paraId, valor: t.valor, descricao: t.descricao, origem: 'transf', t });
    }
    /* fundo de reserva (11/12/2026), regra confirmada pelo usuário: o rendimento NÃO é calculado por taxa.
       O usuário digita o saldo que aparece no app do banco; rendimento = saldo informado − saldo que o
       sistema tinha nesse dia (saldo inicial + aplicações − resgates + rendimentos anteriores).
       Fica no fim do dia (depois das aplicações/resgates da mesma data). Não é receita: só mexe no fundo. */
    for (const c of DB.contas) {
      if (!c.reserva || !ativo(c) || (contaId && c.id !== contaId)) continue;
      const ini = conta0(c), base = out.filter((m) => m.contaId === c.id && m.data >= ini).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
      let s = c.saldoInicial || 0, i = 0;
      for (const inf of informesAtivos(c)) {
        if (inf.data < ini) continue;
        while (i < base.length && base[i].data <= inf.data) s += base[i++].valor;
        out.push({ data: inf.data, contaId: c.id, valor: inf.valor - s, descricao: `RENDIMENTO (saldo do banco ${brlC(inf.valor)})`, origem: 'rend', inf });
        s = inf.valor;
      }
    }
    return out.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  }
  const informesAtivos = (c) => (c.informes || []).filter((x) => !x.excluido).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const fundoReserva = () => DB.contas.find((c) => c.reserva && ativo(c));
  const conta0 = (c) => (c.dataSaldo && ehData(c.dataSaldo) ? c.dataSaldo : '0000-00-00');
  function saldoConta(contaId, ate) {
    const c = contaPorId(contaId); if (!c) return 0;
    ate = ate || OL.hoje();
    const ini = conta0(c);
    return (c.saldoInicial || 0) + soma(movimentos(contaId).filter((m) => m.data >= ini && m.data <= ate), (m) => m.valor);
  }
  const saldoTotal = (ate) => soma(DB.contas.filter((c) => ativo(c) && c.ativo !== false && !c.reserva), (c) => saldoConta(c.id, ate)); // o fundo de reserva fica à parte (aba própria)

  /** data em que o lançamento conta nos totais: compra no cartão = vencimento da fatura; o resto = a própria data */
  function dataComp(l) {
    if (l && l.cartaoId && l.faturaRef) { const c = cartaoPorId(l.cartaoId); if (c) return datasFatura(c, l.faturaRef).vencimento; }
    return l.data;
  }
  /* ---------- resumo do mês ---------- */
  function resumoMes(ym, hoje) {
    hoje = hoje || OL.hoje();
    const r = { receitas: 0, recebido: 0, aReceber: 0, despesas: 0, pago: 0, agendado: 0, forma: { cartao: 0, pix: 0, boleto: 0 },
      catDesp: new Map(), catRec: new Map(), natureza: { pessoal: 0, empresarial: 0, '': 0 } };
    for (const l of lancAtivos()) {
      if (String(dataComp(l)).slice(0, 7) !== ym) continue;
      if (l.tipo === 'receita' && !noCartao(l)) {
        r.receitas += l.valor; if (diaNaConta(l) <= hoje) r.recebido += l.valor; else r.aReceber += l.valor;
        r.catRec.set(l.categoriaId || '', (r.catRec.get(l.categoriaId || '') || 0) + l.valor);
        continue;
      }
      const v = l.tipo === 'receita' ? -l.valor : l.valor; // receita no cartão = estorno: abate
      const forma = noCartao(l) ? 'cartao' : l.forma === 'boleto' ? 'boleto' : 'pix';
      r.despesas += v; r.forma[forma] += v;
      if (!noCartao(l)) { if (l.quitacao ? l.quitacao.data <= hoje : !pagaManual(l) && l.data <= hoje) r.pago += v; else r.agendado += v; }
      r.catDesp.set(l.categoriaId || '', (r.catDesp.get(l.categoriaId || '') || 0) + v);
      r.natureza[l.natureza === 'pessoal' || l.natureza === 'empresarial' ? l.natureza : ''] += v;
    }
    r.resultado = r.receitas - r.despesas;
    return r;
  }

  /* ---------- a pagar e a receber ----------
     faturas de cartão JÁ FECHADAS com valor em aberto (as que ainda não fecharam ficam só na aba Cartões) + Pix/boleto agendados (data depois de hoje) */
  function aPagarReceber(hoje) {
    hoje = hoje || OL.hoje();
    const out = [];
    for (const c of DB.cartoes.filter(ativo)) {
      for (const f of faturasDoCartao(c.id, hoje)) {
        for (const p of f.pagamentos) if (p.data > hoje) out.push({ id: 'pg|' + p.id, origem: 'fatura', programado: true, tipo: 'despesa', vencimento: p.data, valor: p.valor, descricao: `FATURA ${c.nome} · ${OL.mesNome(f.ref)}`, cartao: c, f, vencido: false });
        if (f.restante <= 0 || f.status === 'aberta') continue; // fatura que ainda não fechou fica só na aba Cartões (pedido do usuário, 11/12/2026)
        out.push({ id: 'fat|' + c.id + '|' + f.ref, origem: 'fatura', tipo: 'despesa', vencimento: f.vencimento, valor: f.restante, descricao: `FATURA ${c.nome} · ${OL.mesNome(f.ref)}`, cartao: c, f, vencido: f.vencida });
      }
    }
    for (const l of lancAtivos()) {
      if (noCartao(l)) continue;
      if (pagamentoAgendado(l, hoje)) { out.push({ id: l.id, origem: 'agendado', programado: true, tipo: l.tipo, vencimento: l.quitacao.data, valor: l.valor, descricao: l.descricao, l, vencido: false }); continue; }
      if (pagaManual(l)) { if (!l.quitacao) out.push({ id: l.id, origem: 'boleto', tipo: l.tipo, vencimento: l.data, valor: l.valor, descricao: l.descricao, l, vencido: l.data < hoje }); continue; }
      if (diaNaConta(l) <= hoje || l.quitacao) continue;
      out.push({ id: l.id, origem: 'agendado', tipo: l.tipo, vencimento: diaNaConta(l), valor: l.valor, descricao: l.descricao, l, vencido: false });
    }
    return out.sort((a, b) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : 0));
  }

  /** saldo no fim de cada mês (últimos n meses até o mês de hoje) */
  function evolucaoSaldo(n, hoje) {
    hoje = hoje || OL.hoje();
    const ym = hoje.slice(0, 7);
    return Array.from({ length: n }, (_, i) => { const m = OL.mesMais(ym, i - n + 1), fim = m === ym ? hoje : fimMes(m); return { mes: m, saldo: saldoTotal(fim) }; });
  }

  OL.fin = {
    FORMAS, pagaManual, aPagarManual, ativo, centavos, brlC, numC, soma, dividir, ultimoDia, dataNoMes, fimMes, ehData, dataDaParcela,
    refDaCompra, datasFatura, invalidar, cartaoPorId, contaPorId, categoriaPorId, noCartao, pagamentosAtivos,
    compras, fatura, ultimoPagamento, textoPagamentos, pagamentoAgendado, pagoEm, faturasDoCartao, faturaAtual, movimentos, diaNaConta, saldoConta, saldoTotal, resumoMes, aPagarReceber, evolucaoSaldo, dataComp,
    informesAtivos, fundoReserva
  };
})(window.OL);
