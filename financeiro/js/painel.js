/* =====================================================================
   SCHIBELGS – FINANCEIRO · painel.js  (sistema simples, 11/12/2026)
   Dashboard do mês: saldo, receitas, despesas (cartão, Pix, boleto),
   fatura do cartão, o que vence e gráficos.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, $ } = OL;
  const F = OL.fin;
  let mesSel = OL.hoje().slice(0, 7);
  const VERDE = '#2E8B3E', VERMELHO = '#C8261B', AZUL = '#1E4FA3', ROXO = '#6919B2', LARANJA = '#B86E00';

  function kpi(lbl, val, hint, cls = '') { return `<div class="kpi ${cls}"><div><div class="lbl">${lbl}</div><div class="val">${val}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div></div>`; }

  function render() {
    const inp = $('#pMes'); if (inp.value !== mesSel) inp.value = mesSel;
    const hoje = OL.hoje(), r = F.resumoMes(mesSel, hoje), fim = F.fimMes(mesSel);
    const abertos = F.aPagarReceber(hoje), venc = abertos.filter((a) => a.vencido);
    const cartoes = DB.cartoes.filter((c) => F.ativo(c) && c.ativo !== false), fats = cartoes.map((c) => F.faturaAtual(c, hoje)).filter((f) => f.restante > 0);
    const aPagarMes = F.soma(abertos.filter((a) => a.tipo === 'despesa' && a.vencimento <= fim), (a) => a.valor);
    const falta = [];
    if (!OL.lanc.contasAtivas().length) falta.push('cadastre sua <a href="#contas" data-ir="contas">conta do banco</a> com o saldo de hoje');
    if (!cartoes.length) falta.push('cadastre o <a href="#cartoes" data-ir="cartoes">cartão de crédito</a> (ou importe a fatura em PDF, que já cria o cartão)');
    $('#pAviso').innerHTML = falta.length ? `<div class="alert a-inf">👋 Para começar: ${falta.join(' e ')}. Depois é só lançar: cartão, Pix ou boleto.</div>` : '';
    $('#pKpis').innerHTML = [
      kpi('Saldo nas contas hoje', F.brlC(F.saldoTotal(hoje)), 'Pix, boletos e faturas pagas até hoje', 'k-dest'),
      kpi(`Receitas · ${OL.mesNome(mesSel)}`, F.brlC(r.receitas), r.aReceber ? `<b>${F.brlC(r.aReceber)} ainda a receber</b>` : 'tudo recebido', 'k-rec'),
      kpi(`Despesas · ${OL.mesNome(mesSel)}`, F.brlC(r.despesas), `💳 ${F.brlC(r.forma.cartao)} · ⚡ ${F.brlC(r.forma.pix)} · 🧾 ${F.brlC(r.forma.boleto)}`, 'k-desp'),
      kpi('Sobra do mês', F.brlC(r.resultado), 'receitas − despesas', r.resultado < 0 ? 'k-alerta' : ''),
      kpi('Fatura do cartão', F.brlC(F.soma(fats, (f) => f.restante)), fats.length ? fats.map((f) => `${esc((F.cartaoPorId(f.cartaoId) || {}).nome || '')}: vence ${OL.fmtD(f.vencimento)}`).join('<br>') : 'nada em aberto', 'k-prev'),
      kpi(`A pagar até ${OL.fmtD(fim)}`, F.brlC(aPagarMes), venc.length ? `<b>${venc.length} vencido(s)</b>` : 'faturas, boletos e agendados', venc.length ? 'k-alerta' : '')
    ].join('');

    // receitas × despesas (12 meses, ou 6 em tela estreita)
    const n = window.innerWidth < 700 ? 6 : 12, meses = Array.from({ length: n }, (_, i) => OL.mesMais(mesSel, i - n + 1));
    const R = meses.map((m) => F.resumoMes(m, hoje));
    OL.graf.barras($('#gRxD'), { titulo: 'Receitas × despesas', rotulos: meses.map(OL.mesLbl), series: [
      { nome: 'Receitas', cor: VERDE, valores: R.map((x) => x.receitas) },
      { nome: 'Despesas', cor: VERMELHO, valores: R.map((x) => x.despesas) }] });
    // despesas por forma, mês a mês (linha: sobe e desce)
    OL.graf.linhas($('#gForma'), { titulo: 'Despesas por forma', rotulos: meses.map(OL.mesLbl), series: [
      { nome: '💳 Cartão', cor: ROXO, valores: R.map((x) => x.forma.cartao) },
      { nome: '⚡ Pix', cor: AZUL, valores: R.map((x) => x.forma.pix) },
      { nome: '🧾 Boleto', cor: LARANJA, valores: R.map((x) => x.forma.boleto) }] });
    // por categoria e por natureza
    const semLeg = { semLegenda: true };
    const cats = [...r.catDesp.entries()].map(([id, v]) => ({ rotulo: OL.lanc.nomeCategoria(id), realizado: v, previsto: 0 })).filter((x) => x.realizado).sort((a, b) => b.realizado - a.realizado);
    $('#gCatTit').textContent = OL.mesNome(mesSel);
    OL.graf.horizontais($('#gCat'), cats, { realizado: VERMELHO, previsto: LARANJA }, semLeg);
    const nat = [['Pessoal', r.natureza.pessoal], ['Empresarial', r.natureza.empresarial], ['(sem marcar)', r.natureza['']]].filter((x) => x[1]).map(([rotulo, v]) => ({ rotulo, realizado: v, previsto: 0 }));
    $('#gNatTit').textContent = OL.mesNome(mesSel) + ' · despesas';
    OL.graf.horizontais($('#gNat'), nat, { realizado: ROXO, previsto: LARANJA }, semLeg);
    // saldo
    const ev = F.evolucaoSaldo(n, hoje);
    OL.graf.linhas($('#gSaldo'), { titulo: 'Saldo nas contas', rotulos: ev.map((x) => OL.mesLbl(x.mes)), series: [{ nome: 'Saldo no fim do mês', cor: AZUL, valores: ev.map((x) => x.saldo) }] });
    // próximos
    const prox = abertos.filter((a) => a.vencimento <= OL.addDias(hoje, 15)).slice(0, 30);
    $('#pProx').innerHTML = OL.lanc.tabelaAbertos(prox, hoje) || OL.vazio('✅', 'Nada vencido e nada vencendo nos próximos 15 dias.');
    comparativo(hoje);
  }

  function comparativo(hoje) {
    const ant = OL.mesMais(mesSel, -1), a = F.resumoMes(ant, hoje), b = F.resumoMes(mesSel, hoje);
    const varia = (va, vb, bom) => { if (!va) return vb ? 'novo' : '—'; const p = Math.round(((vb - va) / Math.abs(va)) * 100), cor = p === 0 ? 'inherit' : (p > 0) === !!bom ? VERDE : VERMELHO; return `<span style="color:${cor}">${p > 0 ? '▲' : p < 0 ? '▼' : ''} ${Math.abs(p)}%</span>`; };
    const ids = new Set([...a.catDesp.keys(), ...b.catDesp.keys()]);
    const linhas = [...ids].map((id) => ({ nome: OL.lanc.nomeCategoria(id), a: a.catDesp.get(id) || 0, b: b.catDesp.get(id) || 0 })).sort((x, y) => y.b - x.b);
    const linha = (rot, x, y, cls = '', inv) => `<tr class="${cls}"><td>${rot}</td><td class="num">${F.brlC(x)}</td><td class="num">${F.brlC(y)}</td><td class="num">${varia(x, y, inv)}</td></tr>`;
    $('#gComp').innerHTML = `<table><thead><tr><th></th><th class="num">${OL.mesNome(ant)}</th><th class="num">${OL.mesNome(mesSel)}</th><th class="num">Variação</th></tr></thead><tbody>
      ${linha('<b>Receitas</b>', a.receitas, b.receitas, 'destaque', true)}${linha('<b>Despesas</b>', a.despesas, b.despesas, 'destaque')}
      ${linha('&nbsp;&nbsp;💳 cartão', a.forma.cartao, b.forma.cartao)}${linha('&nbsp;&nbsp;⚡ Pix', a.forma.pix, b.forma.pix)}${linha('&nbsp;&nbsp;🧾 boleto', a.forma.boleto, b.forma.boleto)}
      ${linhas.map((l) => linha('&nbsp;&nbsp;' + esc(l.nome), l.a, l.b)).join('')}</tbody>
      <tfoot>${linha('Sobra (receitas − despesas)', a.resultado, b.resultado, '', true)}</tfoot></table>`;
  }

  function init() {
    $('#pMes').addEventListener('change', (e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { mesSel = e.target.value; render(); } });
    $('#pProx').addEventListener('click', OL.lanc.cliqueAbertos);
    let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (!$('#p-painel').classList.contains('hidden')) render(); }, 300); });
  }
  OL.painel = { init, render };
})(window.OL);
