/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · commissions.js
   Motor de cálculo de comissões. NUNCA altera dados: só calcula.

   Conceitos separados (não confundir):
     1. Valor faturado ........ valor da NF / das parcelas (duplicatas)
     2. Valor recebido ........ o que o cliente pagou (relatório oficial
                                 ou lançamento manual de recebimento)
     3. Comissão calculada .... calculada pelo sistema sobre o recebido
     4. Comissão reconhecida .. a que a Olimed informou no relatório oficial
     5. Comissão paga ......... a que efetivamente entrou na conta do representante

   FAIXA DE CADA ITEM (regra 'preco'):
     preço unitário praticado na NF comparado aos preços da tabela vigente na
     data de emissão. Vale a MAIOR faixa cujo preço foi atingido. Abaixo do
     menor preço da tabela → faixa configurada (padrão 1%, conforme nota da
     própria tabela Olimed). Produto não cadastrado → SEM faixa (nada é
     inventado; exige associação manual).

   BASE DE CÁLCULO (configurável): valor dos produtos (vProd) menos
   desconto; frete, seguro, outras despesas, IPI e ST ficam FORA por padrão.

   RATEIO EM RECEBIMENTO PARCIAL (configurável, A CONFIRMAR COM A OLIMED):
     'proporcional' – comissão da NF × (valor recebido ÷ valor total da NF).
                      É o comportamento observado no relatório de nov/2026
                      (ex.: NF 126284, 2 parcelas de R$ 13.800,00 → R$ 414,00
                      cada = 3,00%), mas o relatório não detalha itens, então
                      a regra não pode ser considerada comprovada.
     'quitacao'     – a parcela só gera comissão quando quitada integralmente.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, r2, normCod, normNF } = OL;

  /* ---------------- faixa por item ---------------- */
  /**
   * Determina a faixa (%) de um item de NF.
   * @returns {{faixa:number|null, origem:string, motivo:string, tabelaId?:string, precoRef?:number}}
   */
  function definirFaixa(item, emissao) {
    const cfg = DB.config;
    if (item.faixaManual != null) return { faixa: item.faixaManual, origem: 'manual', motivo: item.faixaManualMotivo || 'Definida manualmente' };
    const cod = item.produtoCodigo || item.codigo;
    const r = OL.prod.precosNaData(cod, emissao);
    if (!r) return { faixa: null, origem: 'sem_tabela', motivo: 'Nenhuma tabela de preços importada' };
    if (!r.item) return { faixa: null, origem: 'sem_produto', motivo: `Código ${item.codigo} não está na tabela vigente (${r.tabela.nome})`, provisoria: r.anterior };
    const tiers = cfg.faixasPermitidas.filter((p) => r.item.precos[p] != null).sort((a, b) => b - a);
    if (!tiers.length) return { faixa: null, origem: 'sem_preco', motivo: 'Produto sem preço em nenhuma faixa', tabelaId: r.tabela.id };
    const v = Number(item.vUnit) || 0;
    const prov = r.anterior ? ` · PROVISÓRIA: emissão anterior à vigência da tabela "${r.tabela.nome}" (importe a tabela vigente na época)` : '';
    for (const p of tiers) {
      if (v + cfg.toleranciaPreco >= r.item.precos[p]) {
        return { faixa: p, origem: 'tabela', motivo: `Preço ${OL.numBR(v, 4)} ≥ preço da faixa ${p}% (${OL.numBR(r.item.precos[p])})${prov}`, tabelaId: r.tabela.id, precoRef: r.item.precos[p], provisoria: r.anterior };
      }
    }
    const menor = r.item.precos[tiers.at(-1)];
    return { faixa: cfg.faixaAbaixoTabela, origem: 'abaixo', motivo: `Preço ${OL.numBR(v, 4)} abaixo do menor preço da tabela (${OL.numBR(menor)}) → ${cfg.faixaAbaixoTabela}% (regra da tabela)${prov}`, tabelaId: r.tabela.id, precoRef: menor, provisoria: r.anterior };
  }

  /** Base de cálculo de um item conforme configuração. */
  function baseItem(it) {
    const b = DB.config.base;
    let v = Number(it.vProd) || 0;
    if (b.deduzirDesconto) v -= Number(it.desconto) || 0;
    if (b.frete) v += Number(it.frete) || 0;
    if (b.seguro) v += Number(it.seguro) || 0;
    if (b.outras) v += Number(it.outras) || 0;
    if (b.ipi) v += Number(it.ipi) || 0;
    if (b.st) v += Number(it.st) || 0;
    return r2(v);
  }

  /** Comissão potencial total da NF (se 100% recebida). */
  /**
   * Itens sem faixa identificada: se config.faixaSemPercentual estiver definido (padrão 1%),
   * entram com esse % como ESTIMATIVA (comPadrao), sempre sinalizada e nunca gravada no item.
   * NF sem itens (cadastro por PDF/manual/migrado): estimativa sobre o valor dos produtos
   * (ou, se não houver, o valor total da NF).
   */
  function calcNota(n) {
    const padrao = DB.config.faixaSemPercentual;
    let base = 0, com = 0, semFaixa = 0, comPadrao = 0, basePadrao = 0;
    const porFaixa = {};
    for (const it of n.itens || []) {
      const b = baseItem(it);
      base += b;
      if (it.faixa == null) {
        semFaixa++;
        if (padrao != null) { comPadrao += b * padrao / 100; basePadrao += b; }
        continue;
      }
      const c = b * it.faixa / 100;
      com += c;
      porFaixa[it.faixa] = (porFaixa[it.faixa] || 0) + c;
    }
    const semItens = !(n.itens || []).length;
    if (semItens && padrao != null) {
      basePadrao = Number(n.valorProdutos) > 0 ? Number(n.valorProdutos) : Number(n.valorTotal) || 0;
      base = basePadrao; comPadrao = basePadrao * padrao / 100;
    }
    Object.keys(porFaixa).forEach((k) => (porFaixa[k] = r2(porFaixa[k])));
    const completa = !semFaixa && !semItens;
    const estimavel = completa || (padrao != null && (!semItens || basePadrao > 0));
    const total = com + (estimavel && !completa ? comPadrao : 0);
    return {
      base: r2(base), comissao: r2(total), comissaoIdentificada: r2(com), comPadrao: r2(comPadrao), basePadrao: r2(basePadrao), pctPadrao: padrao,
      semFaixa, semItens, completa, estimavel, estimada: estimavel && !completa,
      fator: n.valorTotal ? total / n.valorTotal : 0, porFaixa
    };
  }

  /* ---------------- índice dos relatórios oficiais ---------------- */
  let CACHE = null;
  function invalidar() { CACHE = null; }
  const totalRel = (r) => (r.resumo && r.resumo.aPagar != null ? r.resumo.aPagar : r.somaComissao);
  /** Fração já paga de um relatório (pagamentos vinculados ÷ comissão a pagar). */
  function fatorPago(rel) {
    const t = totalRel(rel);
    const pago = DB.pagamentos.filter((p) => p.relatorioId === rel.id).reduce((s, p) => s + p.valor, 0);
    return t > 0 ? Math.min(1, pago / t) : (pago > 0 ? 1 : 0);
  }
  function indice() {
    if (CACHE) return CACHE;
    const porNF = new Map();
    for (const rel of DB.relatorios) {
      const fp = fatorPago(rel);
      rel.linhas.forEach((l, idx) => {
        const k = normNF(l.nf);
        if (!porNF.has(k)) porNF.set(k, []);
        porNF.get(k).push({ ...l, relId: rel.id, relPeriodo: rel.periodoIni, idx, fatorPago: fp });
      });
    }
    const notaPorNum = new Map(DB.notas.map((n) => [normNF(n.numero), n]));
    CACHE = { porNF, notaPorNum };
    return CACHE;
  }
  /** Número da parcela (1, 2, 3…) a partir de "1/3". */
  const numParc = (s) => parseInt(String(s || '1').split('/')[0], 10) || 1;

  /* ---------------- situação de cada parcela ---------------- */
  function parcelasDaNota(n) {
    const calc = calcNota(n);
    const linhas = indice().porNF.get(normNF(n.numero)) || [];
    const h = OL.hoje();
    const tol = DB.config.toleranciaDivergencia;
    const P = [...(n.parcelas || [])].sort((a, b) => a.venc.localeCompare(b.venc) || String(a.nDup).localeCompare(String(b.nDup)));
    return P.map((p0, i) => {
      const nP = i + 1;
      /* PRORROGAÇÃO (pedido do usuário 12/12/2026): boleto com nova data (mercadoria extraviada, refaturada ou cliente
         pediu prorrogação). Vale a data da ÚLTIMA prorrogação para vencimento, atraso e previsão da comissão.
         O vencimento original continua guardado em p.venc (vencOriginal) e o histórico em p.prorrog. */
      const pr = (p0.prorrog || []).length ? p0.prorrog[p0.prorrog.length - 1] : null;
      const p = pr ? { ...p0, venc: pr.venc, vencOriginal: p0.venc, prorrogada: true, prorrogMotivo: pr.motivo || '' } : p0;
      const rl = linhas.filter((l) => numParc(l.parcela) === nP);
      const manuais = DB.recebimentos.filter((r) => r.notaId === n.id && r.parcela === p.nDup);
      const recebManual = r2(manuais.reduce((s, r) => s + r.valor, 0));
      const recebRel = r2(rl.reduce((s, l) => s + l.recebido, 0));
      const devol = r2(rl.reduce((s, l) => s + (l.devolucao || 0), 0));
      const recebido = rl.length ? recebRel : recebManual;
      const dataReceb = rl.length ? rl.map((l) => l.dataReceb).sort().at(-1) : manuais.map((r) => r.data).sort().at(-1) || '';
      const quitada = recebido >= p.valor - 0.01;
      // comissão calculada pelo sistema
      let comCalc = 0;
      if (calc.estimavel && n.valorTotal > 0) {
        if (DB.config.rateio === 'quitacao') comCalc = quitada ? calc.comissao * p.valor / n.valorTotal : 0;
        else comCalc = calc.comissao * Math.min(recebido, p.valor + 0.01) / n.valorTotal;
      }
      comCalc = r2(comCalc);
      const comPrev = calc.estimavel && n.valorTotal ? r2(calc.comissao * p.valor / n.valorTotal) : null;
      const comRec = r2(rl.reduce((s, l) => s + l.comissao, 0));
      const comPaga = r2(rl.reduce((s, l) => s + l.comissao * l.fatorPago, 0));
      let receb = 'a vencer';
      if (quitada) receb = 'recebida';
      else if (recebido > 0) receb = 'parcial';
      else if (p.venc < h) receb = 'vencida';
      let com;
      if (!calc.estimavel) com = 'sem percentual';
      else if (rl.length && Math.abs(comCalc - comRec) > tol) com = 'divergente';
      else if (rl.length && comPaga >= comRec - 0.01 && comRec > 0) com = 'paga';
      else if (rl.length) com = 'reconhecida';
      else if (recebido > 0) com = 'não disponibilizada';
      else com = 'aguardando recebimento';
      return { ...p, n: nP, de: P.length, recebido, recebManual, recebRel, dataReceb, devol, quitada, comPrev, comCalc, comRec, comPaga, situacaoReceb: receb, situacaoCom: com, linhasRel: rl };
    });
  }

  /** Resumo financeiro e situação de uma nota. */
  function resumoNota(n) {
    const calc = calcNota(n);
    const parc = parcelasDaNota(n);
    const s = (k) => r2(parc.reduce((t, p) => t + (p[k] || 0), 0));
    const recebido = s('recebido'), comCalc = s('comCalc'), comRec = s('comRec'), comPaga = s('comPaga');
    const linhasRel = indice().porNF.get(normNF(n.numero)) || [];
    const extras = linhasRel.filter((l) => numParc(l.parcela) > parc.length); // parcelas do relatório que não existem na NF
    let situacaoReceb = 'a vencer';
    if (parc.length && parc.every((p) => p.quitada)) situacaoReceb = 'recebida';
    else if (recebido > 0) situacaoReceb = 'parcial';
    else if (parc.some((p) => p.situacaoReceb === 'vencida')) situacaoReceb = 'vencida';
    const div = parc.some((p) => p.situacaoCom === 'divergente') || extras.length > 0;
    let situacaoCom;
    if (!calc.estimavel) situacaoCom = 'sem percentual';
    else if (div) situacaoCom = 'divergente';
    else if (comRec > 0 && comPaga >= comRec - 0.01 && situacaoReceb === 'recebida') situacaoCom = 'paga';
    else if (comRec > comPaga + 0.01) situacaoCom = 'pendente de pagamento';
    else if (recebido > 0 && comRec < comCalc - DB.config.toleranciaDivergencia) situacaoCom = 'não disponibilizada';
    else if (comRec > 0) situacaoCom = 'reconhecida';
    else situacaoCom = 'aguardando recebimento';
    return {
      calc, parcelas: parc, recebido, saldoReceber: r2(n.valorTotal - recebido), comEstimada: calc.estimavel ? calc.comissao : null, pctEstimado: calc.estimada,
      comCalc, comRec, comPaga, comPendente: r2(comRec - comPaga), aReconhecer: r2(Math.max(0, comCalc - comRec)),
      situacaoReceb, situacaoCom, divergente: div || !calc.completa, extras
    };
  }

  /* ---------------- totais gerais e séries mensais ---------------- */
  function dentro(iso, ini, fim) { return (!ini || iso >= ini) && (!fim || iso <= fim); }

  /**
   * Indicadores do painel para um período (datas ISO; vazio = tudo).
   * Faturamento pela emissão; recebimentos pela data de recebimento;
   * comissão reconhecida pelo período do relatório oficial.
   */
  function indicadores(ini, fim) {
    const I = { nfs: 0, faturado: 0, recebido: 0, comEstimada: 0, comCalc: 0, comRec: 0, comPaga: 0, comPendente: 0, divergencias: 0, semPercentual: 0 };
    for (const n of DB.notas) {
      const R = resumoNota(n);
      if (dentro(n.emissao, ini, fim)) {
        I.nfs++; I.faturado += n.valorTotal;
        if (R.comEstimada != null) I.comEstimada += R.comEstimada;
        if (R.divergente) I.divergencias++;
        if (!R.calc.completa) I.semPercentual++;
      }
      for (const p of R.parcelas) if (p.recebido && dentro(p.dataReceb || '', ini, fim)) { I.recebido += p.recebido; I.comCalc += p.comCalc; }
    }
    // relatórios: recebidos de NFs não cadastradas também contam no "recebido"
    const cad = new Set(DB.notas.map((n) => normNF(n.numero)));
    for (const rel of DB.relatorios) {
      const fp = fatorPago(rel);
      for (const l of rel.linhas) {
        if (!cad.has(normNF(l.nf)) && dentro(l.dataReceb, ini, fim)) I.recebido += l.recebido;
      }
      if (dentro(rel.periodoFim, ini, fim) || dentro(rel.periodoIni, ini, fim)) {
        const t = totalRel(rel);
        I.comRec += t; I.comPaga += t * fp;
      }
    }
    I.comPendente = I.comRec - I.comPaga;
    Object.keys(I).forEach((k) => (I[k] = typeof I[k] === 'number' && !Number.isInteger(I[k]) ? r2(I[k]) : I[k]));
    I.divergencias += relatorioSemNF(ini, fim);
    return I;
  }
  /** Títulos de relatório cuja NF não está cadastrada (contam como divergência). */
  function relatorioSemNF(ini, fim) {
    const cad = new Set(DB.notas.map((n) => normNF(n.numero)));
    const s = new Set();
    for (const rel of DB.relatorios) for (const l of rel.linhas) if (!cad.has(normNF(l.nf)) && dentro(l.dataReceb, ini, fim)) s.add(normNF(l.nf));
    return s.size;
  }

  /** Séries por mês (AAAA-MM) para os gráficos. */
  function series(ini, fim) {
    const S = { vendas: {}, receb: {}, comCalc: {}, comRec: {}, faixa: {}, cliente: {} };
    const add = (o, k, v) => (o[k] = r2((o[k] || 0) + v));
    const cad = new Set();
    for (const n of DB.notas) {
      cad.add(normNF(n.numero));
      const R = resumoNota(n);
      if (dentro(n.emissao, ini, fim)) {
        add(S.vendas, n.emissao.slice(0, 7), n.valorTotal);
        // por faixa: comissão estimada (potencial) por faixa
        Object.entries(R.calc.porFaixa).forEach(([f, v]) => add(S.faixa, f + '%', v));
        if (!R.calc.completa) add(S.faixa, 'sem %', R.calc.estimada ? R.calc.comPadrao : 0);
      }
      for (const p of R.parcelas) if (p.recebido && dentro(p.dataReceb, ini, fim)) {
        add(S.receb, p.dataReceb.slice(0, 7), p.recebido);
        add(S.comCalc, p.dataReceb.slice(0, 7), p.comCalc);
      }
    }
    for (const rel of DB.relatorios) {
      if (dentro(rel.periodoFim, ini, fim) || dentro(rel.periodoIni, ini, fim)) add(S.comRec, rel.periodoIni.slice(0, 7), totalRel(rel));
      for (const l of rel.linhas) {
        if (!dentro(l.dataReceb, ini, fim)) continue;
        if (!cad.has(normNF(l.nf))) add(S.receb, l.dataReceb.slice(0, 7), l.recebido);
        const nome = clienteDaLinha(l);
        add(S.cliente, nome, l.comissao);
      }
    }
    return S;
  }
  /**
   * Comissão estimada por MÊS DE PAGAMENTO ao representante (AAAA-MM).
   * A Olimed paga a comissão do que os clientes pagaram num mês no mês seguinte
   * (config.mesPag). Para cada mês de pagamento soma:
   *  - relatorio: relatório oficial importado do período correspondente (valor da Olimed);
   *  - estimado:  parcela já recebida (ou vencida) cujo período ainda não tem relatório;
   *  - aVencer:   parcela ainda não vencida (vencimento no período) — depende do cliente pagar no prazo;
   *  - atraso:    parcela vencida que não apareceu no relatório do período (cliente atrasou):
   *               projetada para o próximo pagamento possível.
   * A comissão de cada parcela é a comissão da NF × valor da parcela ÷ valor da NF.
   */
  function previsaoPorMes() {
    const c = DB.config, k = c.mesPag ?? 1, hoje = OL.hoje(), mesAtual = hoje.slice(0, 7);
    const pagoEm = (ref) => OL.mesMais(ref, k);
    const minPag = mesAtual; // nada é projetado para um mês que já passou
    const periodosRel = new Set(DB.relatorios.filter((r) => r.periodoFim).map((r) => r.periodoFim.slice(0, 7)));
    const M = new Map();
    const mes = (m) => {
      if (!M.has(m)) M.set(m, { mes: m, relatorio: 0, estimado: 0, aVencer: 0, atraso: 0, conferir: 0, ajuste: 0, ajustes: [], total: 0, semPercentual: 0, conferido: true, itens: [] });
      return M.get(m);
    };
    for (const rel of DB.relatorios) if (rel.periodoFim) {
      const m = mes(pagoEm(rel.periodoFim.slice(0, 7)));
      m.relatorio += totalRel(rel);
      m.itens.push({ tipo: 'relatorio', desc: `Relatório oficial ${OL.mesLbl(rel.periodoFim.slice(0, 7))}`, valor: totalRel(rel) });
    }
    for (const n of DB.notas) {
      const R = resumoNota(n);
      const cli = n.cliente ? (n.cliente.fantasia || n.cliente.nome) : '';
      for (const p of R.parcelas) {
        if (p.linhasRel.length) continue; // já está no relatório oficial (conta em "relatorio")
        const base = { nf: n.numero, parcela: `${p.n}/${p.de}`, cliente: cli, venc: p.venc, valorParcela: p.valor, pctEstimado: R.calc.estimada ? R.calc.pctPadrao : null };
        const semPct = p.comPrev == null;
        // parte já recebida (lançamento manual) sem relatório
        if (p.recebido > 0) {
          const ref = (p.dataReceb || p.venc).slice(0, 7);
          let pm = pagoEm(ref); if (pm < minPag) pm = minPag;
          const m = mes(pm);
          if (semPct) m.semPercentual++;
          else { m.estimado += p.comCalc; m.itens.push({ ...base, tipo: 'estimado', motivo: 'recebido, aguardando relatório', valor: p.comCalc }); }
          if (periodosRel.has(ref)) m.conferido = false; // recebido num período cujo relatório não traz esta parcela
        }
        if (p.quitada) continue;
        const resto = semPct ? 0 : r2(p.comPrev - (DB.config.rateio === 'quitacao' ? 0 : p.comCalc));
        const refV = (window.diaUtilVenc ? window.diaUtilVenc(p.venc) : p.venc).slice(0, 7); // pago no próximo dia útil (12/12/2026)
        let tipo, pm, motivo;
        if (p.venc >= hoje) { tipo = 'aVencer'; pm = pagoEm(refV); motivo = 'a vencer'; }
        else if (periodosRel.has(refV)) { tipo = 'atraso'; pm = pagoEm(mesAtual); motivo = 'vencida e fora do relatório do período (cliente atrasou?)'; }
        else { tipo = 'estimado'; pm = pagoEm(refV); motivo = 'vencida, relatório do período ainda não importado'; }
        if (pm < minPag) {
          // o pagamento deste período já deveria ter ocorrido: provavelmente já foi pago.
          // Não entra no total; fica para conferir até o relatório do período ser importado.
          pm = minPag; tipo = 'conferir'; motivo = `vencida em ${OL.mesLbl(refV)}: importe o relatório de ${OL.mesLbl(refV)} para confirmar (fora do total)`;
        }
        const m = mes(pm);
        if (semPct) { m.semPercentual++; continue; }
        if (resto <= 0) continue;
        if (tipo === 'conferir') m.conferido = false;
        m[tipo] += resto;
        m.itens.push({ ...base, tipo, motivo, valor: resto });
      }
    }
    /* ACERTO DE CONTAS (10/12/2026, pedido do usuário): débitos/créditos lançados à mão no mês do pagamento (DB.ajustes) */
    for (const a of DB.ajustes || []) { if (!a || !a.mes) continue; const m = mes(a.mes); m.ajuste += Number(a.valor) || 0; m.ajustes.push(a); }
    for (const m of M.values()) {
      ['relatorio', 'estimado', 'aVencer', 'atraso', 'conferir', 'ajuste'].forEach((x) => (m[x] = r2(m[x])));
      m.total = r2(m.relatorio + m.estimado + m.aVencer + m.atraso + m.ajuste);
      m.itens.sort((a, b) => (a.venc || '').localeCompare(b.venc || '') || String(a.nf || '').localeCompare(String(b.nf || '')));
    }
    return M;
  }
  /** Meses de pagamento a partir do atual (inclui o atual e o próximo mesmo vazios). */
  function previsaoFutura() {
    const M = previsaoPorMes(), atual = OL.hoje().slice(0, 7);
    const vazio = (mes) => ({ mes, relatorio: 0, estimado: 0, aVencer: 0, atraso: 0, conferir: 0, ajuste: 0, ajustes: [], total: 0, semPercentual: 0, conferido: true, itens: [] });
    const ks = [...M.keys()].filter((m) => m >= atual).sort();
    const ult = ks.length ? ks.at(-1) : atual;
    const out = []; let m = atual;
    while ((m <= ult || out.length < 2) && out.length < 24) { out.push(M.get(m) || vazio(m)); m = OL.mesMais(m, 1); }
    return out;
  }

  function clienteDaLinha(l) {
    const n = indice().notaPorNum.get(normNF(l.nf));
    return n ? (n.cliente.fantasia || n.cliente.nome) : (l.cliente || 'Não identificado');
  }

  Object.assign(OL, { com: { definirFaixa, baseItem, calcNota, parcelasDaNota, resumoNota, indicadores, series, previsaoPorMes, previsaoFutura, invalidar, indice, totalRel, fatorPago, numParc, clienteDaLinha } });
  OL.db.aoSalvar(() => invalidar());
})(window.OL);
