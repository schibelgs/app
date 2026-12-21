/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · dashboard.js
   Painel principal: indicadores, gráficos (Chart.js) e pontos de atenção.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, $, normNF } = OL;
  const GRAF = {};
  /* cores do "Gerador de Paleta" com base no índigo da Olimed (#3D3F94) — análoga + tétrade */
  const AZUL = '#3D3F94', AZUL2 = '#7071B8', VERDE = '#3D9467', LARANJA = '#94923D', CINZA = '#B9B9C5';
  const PETROLEO = '#346074', VIOLETA = '#6546AA', MAGENTA = '#943D6A';
  const CORES_FAIXA = { '10%': '#3D3F94', '3%': '#6546AA', '2%': '#346074', '1%': '#3D9467', 'sem %': '#E3262E' };

  function periodo() {
    const p = $('#dPeriodo').value, h = OL.hoje();
    if (p === 'ano') return [h.slice(0, 4) + '-01-01', h.slice(0, 4) + '-12-31'];
    if (p === '12m') return [OL.mesMais(h.slice(0, 7), -11) + '-01', h];
    if (p === 'mes') return [h.slice(0, 7) + '-01', h.slice(0, 7) + '-31'];
    if (p === 'custom') return [$('#dIni').value, $('#dFim').value];
    return ['', ''];
  }

  function render() {
    if (!$('#dKpis')) return;
    $('#dCustom').classList.toggle('hidden', $('#dPeriodo').value !== 'custom');
    const [ini, fim] = periodo();
    const I = OL.com.indicadores(ini, fim);
    /* cada indicador com uma cor da paleta (ícone de linha + barra lateral) */
    const kpi = (rot, val, dica, ic, cor, alvo) => `<button class="card kpi k-${cor}" ${alvo ? `data-go="${alvo}"` : ''} title="${esc(dica)}"><div><div class="lbl">${rot}</div><div class="val">${val}</div><div class="hint">${dica}</div></div><div class="k-ic"><svg class="ico"><use href="#i-${ic}"/></svg></div></button>`;
    $('#dKpis').innerHTML = [
      kpi('Notas fiscais importadas', I.nfs, 'emitidas no período', 'nota', 'indigo', 'notas'),
      kpi('Total faturado', brl(I.faturado), 'valor total das NFs', 'caixa', 'azul', 'notas'),
      kpi('Total recebido', brl(I.recebido), 'pago pelos clientes', 'carteira', 'petroleo', 'comissoes'),
      kpi('Comissão calculada', brl(I.comCalc), `sobre o recebido · potencial das NFs ${brl(I.comEstimada)}`, 'calc', 'violeta', 'comissoes'),
      kpi('Comissão reconhecida', brl(I.comRec), 'informada pela Olimed (relatórios)', 'doc', 'magenta', 'relatorio'),
      kpi('Comissão recebida', brl(I.comPaga), 'efetivamente paga ao representante', 'ok', 'verde', 'relatorio'),
      kpi('Comissão pendente', brl(I.comPendente), 'reconhecida e ainda não paga', 'relogio', 'ouro', 'relatorio'),
      kpi('Notas com divergência', I.divergencias, 'sem %, valor divergente ou NF ausente', 'alerta', I.divergencias ? 'vermelho' : 'verde', 'comissoes')
    ].join('');
    $('#dKpis').querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => OL.app.go(b.dataset.go)));
    previsao();
    graficos(ini, fim);
    alertas();
  }

  /* Comissão estimada por mês de pagamento (independe do filtro de período) */
  const ROT = { relatorio: ['Relatório Olimed', 'suc'], estimado: ['Estimado', 'inf'], aVencer: ['A vencer', 'pri'], atraso: ['Em atraso', 'err'], conferir: ['Conferir (fora do total)', 'war'], ajuste: ['Acerto de contas', 'neu'] };
  function previsao() {
    const el = $('#dPrev'); if (!el) return;
    const P = OL.com.previsaoFutura();
    const mesNome = (m) => { const s = OL.MESES_NOME[+m.slice(5) - 1]; return s.charAt(0).toUpperCase() + s.slice(1) + '/' + m.slice(0, 4); };
    const v = (x) => (x ? brl(x) : '<span class="muted">—</span>');
    const tot = P.reduce((s, m) => s + m.total, 0);
    el.innerHTML = `<div class="grid g4">${P.slice(0, 4).map((m, i) => `<button class="card kpi ${['k-indigo', 'k-dest', 'k-violeta', 'k-petroleo'][i]}" data-prev="${m.mes}" title="Ver parcelas"><div><div class="lbl">${i === 0 ? 'Este mês · ' : ''}${mesNome(m.mes)}</div><div class="val">${brl(m.total)}</div><div class="hint">${['relatorio', 'estimado', 'aVencer', 'atraso', 'ajuste'].filter((k) => m[k]).map((k) => `${ROT[k][0].toLowerCase()} ${brl(m[k])}`).join(' · ') || 'sem comissão prevista'}${m.semPercentual ? ` · <b>${m.semPercentual} parcela(s) sem %</b>` : ''}</div></div><div class="k-ic"><svg class="ico"><use href="#i-cal"/></svg></div></button>`).join('')}</div>
      <div class="tbl-wrap mt"><table><thead><tr><th>Mês do pagamento</th><th class="num">Relatório Olimed</th><th class="num">Estimado</th><th class="num">A vencer</th><th class="num">Em atraso</th><th class="num">Acerto de contas</th><th class="num">Total</th><th></th></tr></thead><tbody>
      ${P.map((m) => `<tr><td><b>${mesNome(m.mes)}</b>${m.conferir ? ' ' + OL.chip(brl(m.conferir) + ' a conferir', 'war') : (m.conferido ? '' : ' ' + OL.chip('conferir', 'war'))}${m.semPercentual ? ' ' + OL.chip(m.semPercentual + ' sem %', 'err') : ''}</td><td class="num">${v(m.relatorio)}</td><td class="num">${v(m.estimado)}</td><td class="num">${v(m.aVencer)}</td><td class="num">${v(m.atraso)}</td><td class="num">${m.ajuste ? `<b class="${m.ajuste < 0 ? 'txt-err' : 'txt-suc'}">${m.ajuste < 0 ? '− ' : '+ '}${brl(Math.abs(m.ajuste))}</b>` : '<span class="muted">—</span>'}</td><td class="num"><b>${brl(m.total)}</b></td><td><button class="btn btn-o btn-sm" data-prev="${m.mes}">Parcelas</button></td></tr>`).join('')}
      <tr><td><b>Total</b></td><td colspan="5"></td><td class="num"><b>${brl(tot)}</b></td><td></td></tr></tbody></table></div>
      <p class="small muted mt-s">Relatório = valor informado pela Olimed. Estimado = cliente já pagou (ou parcela vencida) e o relatório do período ainda não foi importado. A vencer = depende do cliente pagar no vencimento. Em atraso = vencida e fora do relatório do período; projetada para o próximo pagamento. A conferir = parcela de período cujo pagamento já passou e cujo relatório não foi importado (provavelmente já paga; não entra no total). Acerto de contas = débito ou crédito lançado por você no quadro abaixo. Comissão de cada parcela = comissão da NF × parcela ÷ valor da NF${DB.config.regraConfirmada ? '' : ' (regra a confirmar com a Olimed)'}.</p>`;
    if (OL.acerto) OL.acerto.montar(el);
    el.querySelectorAll('[data-prev]').forEach((b) => (b.onclick = () => detalhePrev(P.find((m) => m.mes === b.dataset.prev), mesNome)));
  }
  function detalhePrev(m, mesNome) {
    if (!m) return;
    const linhas = [...m.itens, ...(m.ajustes || []).map((a) => ({ tipo: 'ajuste', desc: a.descricao, valor: Number(a.valor) || 0 }))].map((i) => i.tipo === 'relatorio'
      ? `<tr><td colspan="5"><b>${esc(i.desc)}</b></td><td>${OL.chip(ROT.relatorio[0], ROT.relatorio[1])}</td><td class="num"><b>${brl(i.valor)}</b></td></tr>`
      : i.tipo === 'ajuste' ? `<tr><td colspan="5"><b>${esc(i.desc)}</b></td><td>${OL.chip(ROT.ajuste[0], ROT.ajuste[1])}</td><td class="num"><b class="${i.valor < 0 ? 'txt-err' : 'txt-suc'}">${i.valor < 0 ? '− ' : '+ '}${brl(Math.abs(i.valor))}</b></td></tr>`
      : `<tr><td>${esc(i.nf)}</td><td>${esc(i.parcela)}</td><td>${esc(i.cliente)}</td><td>${OL.fmtD(i.venc)}</td><td class="num">${brl(i.valorParcela)}</td><td>${OL.chip(ROT[i.tipo][0], ROT[i.tipo][1])}<div class="small muted">${esc(i.motivo)}</div>${i.pctEstimado != null ? `<div class="small txt-war">inclui item(ns) sem % estimado(s) a ${i.pctEstimado}%</div>` : ''}</td><td class="num">${brl(i.valor)}</td></tr>`).join('');
    OL.modal(`<h3>Comissão estimada · ${mesNome(m.mes)}</h3>
      <p class="muted">Total ${brl(m.total)}${m.semPercentual ? ` · ${m.semPercentual} parcela(s) sem percentual ficaram de fora` : ''}</p>
      <div class="tbl-wrap" style="max-height:60vh"><table><thead><tr><th>NF</th><th>Parcela</th><th>Cliente</th><th>Vencimento</th><th class="num">Valor parcela</th><th>Situação</th><th class="num">Comissão</th></tr></thead><tbody>${linhas || '<tr><td colspan="7" class="muted">Nada previsto para este mês.</td></tr>'}</tbody></table></div>
      <div class="row mt"><span class="spacer"></span><button class="btn btn-p" onclick="OL.fecharModal()">Fechar</button></div>`, { largura: 'g' });
  }

  function mesesEntre(obj) {
    const ks = Object.keys(obj).sort();
    if (!ks.length) return [];
    const out = []; let m = ks[0];
    while (m <= ks.at(-1) && out.length < 60) { out.push(m); m = OL.mesMais(m, 1); }
    return out;
  }
  function desenhar(id, cfg) {
    const c = $('#' + id);
    if (!c) return;
    if (GRAF[id]) GRAF[id].destroy();
    if (typeof Chart === 'undefined') { c.parentElement.innerHTML = '<div class="empty">Gráficos indisponíveis (biblioteca Chart.js não carregou — verifique a internet).</div>'; return; }
    GRAF[id] = new Chart(c, cfg);
  }
  const moeda = { callbacks: { label: (ctx) => `${ctx.dataset.label ? ctx.dataset.label + ': ' : ''}${brl(ctx.parsed.y ?? ctx.parsed.x ?? ctx.parsed)}` } };
  const eixoBRL = { ticks: { callback: (v) => 'R$ ' + Number(v).toLocaleString('pt-BR', { notation: 'compact' }) } };

  function graficos(ini, fim) {
    const S = OL.com.series(ini, fim);
    const barras = (id, obj, label, cor) => {
      const M = mesesEntre(obj);
      desenhar(id, { type: 'bar', data: { labels: M.map(OL.mesLbl), datasets: [{ label, data: M.map((m) => obj[m] || 0), backgroundColor: cor, borderRadius: 6 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: moeda }, scales: { y: eixoBRL } } });
    };
    barras('gVendas', S.vendas, 'Faturado', AZUL);
    barras('gReceb', S.receb, 'Recebido', PETROLEO);
    const M = mesesEntre({ ...S.comCalc, ...S.comRec });
    desenhar('gCom', { type: 'bar', data: { labels: M.map(OL.mesLbl), datasets: [
      { label: 'Calculada (sistema)', data: M.map((m) => S.comCalc[m] || 0), backgroundColor: VIOLETA, borderRadius: 6 },
      { label: 'Reconhecida (Olimed)', data: M.map((m) => S.comRec[m] || 0), backgroundColor: MAGENTA, borderRadius: 6 }] },
      options: { maintainAspectRatio: false, plugins: { tooltip: moeda }, scales: { y: eixoBRL } } });
    const F = Object.entries(S.faixa).filter(([, v]) => v > 0).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0]));
    desenhar('gFaixa', { type: 'doughnut', data: { labels: F.map(([k]) => 'Faixa ' + k), datasets: [{ data: F.map(([, v]) => v), backgroundColor: F.map(([k]) => CORES_FAIXA[k] || CINZA) }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${brl(c.parsed)}` } } } } });
    const C = Object.entries(S.cliente).sort((a, b) => b[1] - a[1]).slice(0, 10);
    desenhar('gCli', { type: 'bar', data: { labels: C.map(([k]) => k.length > 28 ? k.slice(0, 27) + '…' : k), datasets: [{ label: 'Comissão reconhecida', data: C.map(([, v]) => v), backgroundColor: MAGENTA, borderRadius: 6 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => brl(c.parsed.x) } } }, scales: { x: eixoBRL } } });
    $('#gFaixaNota').textContent = F.length ? 'Comissão potencial das NFs do período, por faixa (se 100% recebidas).' : 'Importe NFs em XML e a tabela de preços para ver a distribuição por faixa.';
  }

  function alertas() {
    const A = [];
    const h = OL.hoje();
    if (!DB.config.regraConfirmada) A.push(['a-war', `⚖️ A regra de rateio da comissão em recebimentos parciais (<b>${DB.config.rateio === 'quitacao' ? 'só na quitação' : 'proporcional ao recebido'}</b>) e a base de cálculo ainda <b>não foram confirmadas com a Olimed</b>. <a href="#" data-go="config">Revisar regras</a>`]);
    if (!DB.produtos.length) A.push(['a-inf', '📦 Importe a tabela de preços (Excel) para identificar a faixa de comissão de cada produto. <a href="#" data-go="produtos">Ir para Produtos</a>']);
    const semPct = DB.notas.filter((n) => !OL.com.calcNota(n).completa);
    if (semPct.length) {
      const p = DB.config.faixaSemPercentual;
      const est = OL.r2(semPct.reduce((s, n) => s + (OL.com.calcNota(n).estimada ? OL.com.calcNota(n).comPadrao : 0), 0));
      A.push([p != null ? 'a-war' : 'a-err', `🏷️ ${semPct.length} NF(s) com produto sem percentual identificado: ${semPct.slice(0, 8).map((n) => esc(n.numero)).join(', ')}${semPct.length > 8 ? '…' : ''}. ${p != null ? `Enquanto não forem ajustados, entram na estimativa a <b>${p}%</b> (${brl(est)}).` : 'Ficam fora da estimativa.'} <a href="#" data-go="notas">Ajustar</a>`]);
    }
    const cad = new Set(DB.notas.map((n) => normNF(n.numero)));
    const semNF = [...new Set(DB.relatorios.flatMap((r) => r.linhas.filter((l) => !cad.has(normNF(l.nf))).map((l) => l.nf)))];
    if (semNF.length) A.push(['a-war', `🔎 ${semNF.length} NF(s) citada(s) nos relatórios oficiais não estão cadastradas: ${semNF.slice(0, 10).join(', ')}${semNF.length > 10 ? '…' : ''}. Importe os XMLs para conferir a comissão.`]);
    let venc = 0, vencV = 0, div = 0;
    for (const n of DB.notas) for (const p of OL.com.resumoNota(n).parcelas) { if (p.situacaoReceb === 'vencida') { venc++; vencV += p.valor; } if (p.situacaoCom === 'divergente') div++; }
    if (venc) A.push(['a-err', `⏰ ${venc} parcela(s) vencida(s) sem recebimento registrado (${brl(vencV)}). Confirme com o cliente ou aguarde o relatório.`]);
    if (div) A.push(['a-err', `⚠️ ${div} parcela(s) com comissão divergente entre o sistema e a Olimed. <a href="#" data-go="relatorio">Ver conciliação</a>`]);
    const pend = DB.relatorios.filter((r) => OL.com.fatorPago(r) < 0.999 && OL.com.totalRel(r) > 0);
    if (pend.length) A.push(['a-inf', `💰 ${pend.length} relatório(s) com comissão ainda não registrada como paga: ${pend.map((r) => `${OL.mesLbl(r.periodoIni.slice(0, 7))} (${brl(OL.com.totalRel(r))})`).join(', ')}.`]);
    const ult = DB.config.ultimoBackup;
    if (!ult || (Date.now() - new Date(ult)) / 864e5 > 7) A.push(['a-war', `💾 ${ult ? 'Último backup há mais de 7 dias.' : 'Nenhum backup baixado ainda.'} <a href="#" data-go="backup">Fazer backup</a>`]);
    $('#dAlertas').innerHTML = A.length ? A.map(([c, t]) => `<div class="alert ${c}">${t}</div>`).join('') : '<div class="alert a-suc">✅ Tudo conferido.</div>';
    $('#dAlertas').querySelectorAll('[data-go]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); OL.app.go(a.dataset.go); }));
    void h;
  }

  function init() {
    $('#dPeriodo').onchange = render;
    $('#dIni').onchange = render; $('#dFim').onchange = render;
  }
  OL.dash = { init, render };
})(window.OL);
