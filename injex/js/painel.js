/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · painel.js
   Painel (indicadores, previsão por mês de pagamento, pontos de atenção)
   e tela "Comissões por mês" (com o valor conferido pela Injex).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, r2, toast, $, chip, vazio, modal } = OL;

  const ROT = { pagoCliente: 'Cliente pagou', estimado: 'Estimado', aVencer: 'A vencer', atraso: 'Em atraso', conferir: 'Conferir' };
  const COR = { pagoCliente: 'suc', estimado: 'war', aVencer: 'neu', atraso: 'err', conferir: 'inf' };
  const valorOuTraco = (v) => v ? brl(v) : '<span class="muted">—</span>';
  const ajTxt = (v) => v ? `<b class="${v < 0 ? 'txt-err' : 'txt-suc'}">${v < 0 ? '− ' : '+ '}${brl(Math.abs(v))}</b>` : '<span class="muted">—</span>';
  const rotMes = (m) => `${(DB.config.diaPag ? String(DB.config.diaPag).padStart(2, '0') + '/' : '')}${OL.mesLbl(m)}`;

  /* ===================== PAINEL ===================== */
  function render() {
    const P = OL.com.previsaoFutura();
    const totNF = r2(DB.notas.reduce((s, n) => s + n.valorTotal, 0));
    const totCom = r2(DB.notas.reduce((s, n) => s + OL.com.resumoNota(n).comNF, 0));
    /* faixa única de indicadores; o último (próximo recebimento) fica em destaque marinho */
    const kpi = (ic, cor, rot, val, sub, alvo) => `<button class="kpi k-${cor}" ${alvo ? `data-go="${alvo}"` : ''}><div><div class="lbl">${rot}</div><div class="val">${val}</div><div class="hint">${sub}</div></div><div class="k-ic"><svg class="ico"><use href="#i-${ic}"/></svg></div></button>`;
    $('#dKpis').innerHTML = [
      kpi('nota', 'pri', 'Notas fiscais', DB.notas.length, `${DB.clientes.length} cliente(s)`, 'notas'),
      kpi('cifrao', 'pri', 'Faturado', brl(totNF), 'total das NFs importadas', 'notas'),
      kpi('pct', 'inf', 'Comissão das NFs', brl(totCom), `${OL.numBR(DB.config.percentual)}% sobre ${esc(OL.com.ROTULO_BASE[DB.config.base])}`, 'comissoes'),
      kpi('cal', 'dest', `Recebe em ${rotMes(P[0].mes)}`, brl(P[0].total), (P[0].conferidaInjex != null ? '✔ conferida pela Injex' : esc(OL.com.textoPagamento(P[0].mes))) + (P[0].ajuste ? ` · ${P[0].ajuste < 0 ? 'débito' : 'crédito'} de ${brl(Math.abs(P[0].ajuste))} (acerto)` : ''), 'comissoes')
    ].join('');
    $('#dKpis').querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => OL.app.go(b.dataset.go)));

    const el = $('#dPrev');
    if (!DB.notas.length && !DB.conferidos.length) el.innerHTML = vazio('📅', 'Importe os XMLs das notas fiscais para ver a previsão.');
    else el.innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Pagamento</th><th>Fechamento</th><th class="num">Cliente pagou</th><th class="num">Estimado</th><th class="num">A vencer</th><th class="num">Em atraso</th><th class="num">Acerto de contas</th><th class="num">Total previsto</th><th></th></tr></thead><tbody>
      ${P.map((m) => `<tr${m.mes === P[0].mes ? ' class="destaque"' : ''}><td><b>${rotMes(m.mes)}</b></td><td>${esc(OL.com.textoPagamento(m.mes).split('· ').pop())}</td>
        <td class="num">${valorOuTraco(m.pagoCliente)}</td><td class="num">${valorOuTraco(m.estimado)}</td><td class="num">${valorOuTraco(m.aVencer)}</td><td class="num">${valorOuTraco(m.atraso)}</td><td class="num">${ajTxt(m.ajuste)}</td>
        <td class="num"><b>${brl(m.total)}</b>${m.conferidaInjex != null ? `<div class="small txt-suc">✔ conferida pela Injex${Math.abs(m.conferidaInjex - m.calculado) >= 0.01 ? ` · sistema ${brl(m.calculado)}` : ''}</div>` : ''}${m.conferir ? `<div class="small txt-war">+ ${brl(m.conferir)} a conferir (fora do total)</div>` : ''}</td>
        <td>${m.itens.length ? `<button class="btn btn-o btn-sm" data-mes="${m.mes}">Ver parcelas</button>` : ''}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="7">Total previsto</td><td class="num">${brl(P.reduce((s, m) => s + m.total, 0))}</td><td></td></tr></tfoot></table></div>
      <p class="small muted pad">Cliente pagou = pagamento lançado · Estimado = parcela vencida sem pagamento lançado (presume pago no vencimento) · A vencer = depende do cliente pagar no prazo · Em atraso = projetada para o próximo pagamento · Conferir = venceu num fechamento que já foi pago: lance o pagamento do cliente · Acerto de contas = débito ou crédito lançado por você em Comissões.</p>`;
    el.querySelectorAll('[data-mes]').forEach((b) => (b.onclick = () => detalheMes(b.dataset.mes)));

    alertas(P);
  }

  function alertas(P) {
    const hoje = OL.hoje();
    const L = [];
    let vencidas = 0, atraso = 0;
    for (const n of DB.notas) for (const p of OL.com.resumoNota(n).parcelas) { if (p.situacao === 'vencida') vencidas++; if (p.situacao === 'em atraso') atraso++; }
    if (vencidas) L.push(`<div class="alert a-war">⏰ <b>${vencidas} parcela(s) vencida(s)</b> sem pagamento lançado. O sistema presume que o cliente pagou no vencimento; se souber que pagou ou atrasou, lance em Notas Fiscais → Detalhes.</div>`);
    if (atraso) L.push(`<div class="alert a-err">⛔ <b>${atraso} parcela(s) em atraso</b>: a comissão foi projetada para o próximo pagamento.</div>`);
    const conf = P.reduce((s, m) => s + m.conferir, 0);
    if (conf) L.push(`<div class="alert a-inf">🔎 ${brl(conf)} de comissão de parcelas antigas está <b>fora do total</b> até você confirmar se o cliente pagou.</div>`);
    const avisos = DB.notas.filter((n) => (n.avisos || []).length).length;
    if (avisos) L.push(`<div class="alert a-war">⚠️ ${avisos} NF(s) com aviso na importação. Confira em Notas Fiscais → Detalhes.</div>`);
    const ult = DB.config.ultimoBackup;
    if (DB.notas.length && (!ult || (Date.now() - new Date(ult)) / 864e5 > 7)) L.push('<div class="alert a-inf">💾 Faça um backup (ou ligue a pasta automática) para não depender só deste navegador.</div>');
    void hoje;
    $('#dAlertas').innerHTML = L.join('') || '<p class="muted">Nada pendente. 🎉</p>';
  }

  function detalheMes(mes) {
    const m = OL.com.previsaoPorMes().get(mes);
    if (!m) return;
    modal(`<div class="m-h"><h3>Comissão a receber em ${rotMes(mes)} · ${esc(OL.com.textoPagamento(mes))}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b">${m.conferidaInjex != null ? `<div class="alert a-suc">✔ Valor conferido pela Injex: <b>${brl(m.conferidaInjex)}</b> (calculado pelo sistema: ${brl(m.calculado)}).</div>` : ''}
      <div class="tbl-wrap"><table><thead><tr><th>NF</th><th>Parcela</th><th>Cliente</th><th>Vencimento</th><th class="num">Valor parcela</th><th>Tipo</th><th>Motivo</th><th class="num">Comissão</th></tr></thead><tbody>
      ${m.itens.map((i) => `<tr><td><b>${esc(i.nf)}</b></td><td>${esc(i.parcela)}</td><td class="wrap">${esc(i.cliente)}</td><td>${fmtD(i.venc)}</td><td class="num">${brl(i.valorParcela)}</td><td>${chip(ROT[i.tipo], COR[i.tipo])}</td><td class="small wrap">${esc(i.motivo)}</td><td class="num">${brl(i.valor)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="7">Total calculado (sem "conferir")</td><td class="num">${brl(m.calculado)}</td></tr>${(m.ajustes || []).map((a) => `<tr><td colspan="7">Acerto de contas: ${esc(a.descricao)}</td><td class="num">${ajTxt(Number(a.valor) || 0)}</td></tr>`).join('')}${m.ajuste ? `<tr><td colspan="7">Total previsto no mês</td><td class="num">${brl(m.total)}</td></tr>` : ''}</tfoot></table></div></div>
      <div class="m-f"><button class="btn btn-o" id="parcExcel" title="Baixar planilha .xlsx">⬇️ Excel</button><button class="btn btn-o" id="parcPdf" title="Imprimir ou salvar: na janela de impressão escolha a impressora ou &quot;Salvar como PDF&quot;">🖨️ Imprimir / PDF</button><span style="flex:1"></span><button class="btn btn-p" data-fechar>Fechar</button></div>`, { largura: 'g' });
    const bx = document.getElementById('parcExcel'), bp = document.getElementById('parcPdf');
    if (bx) bx.onclick = () => exportarParcelasExcel(mes).catch((e) => toast(e.message || String(e), 'erro', 8000));
    if (bp) bp.onclick = () => exportarParcelasPdf(mes);
  }

  /* ===================== RELATÓRIO DAS PARCELAS DO MÊS (Excel / PDF) =====================
     Mesmas linhas e valores da janela "Ver parcelas" (OL.com.previsaoPorMes): nada é recalculado aqui. */
  function dadosRelatorio(mes) {
    const m = OL.com.previsaoPorMes().get(mes);
    if (!m) return null;
    const linhas = m.itens.map((i) => ({ nf: String(i.nf ?? ''), parcela: String(i.parcela ?? ''), cliente: String(i.cliente ?? ''), venc: i.venc || '', valorParcela: r2(i.valorParcela || 0), comissao: r2(i.valor || 0), situacao: ROT[i.tipo] || i.tipo || '', conferir: i.tipo === 'conferir' }));
    const somaParc = r2(linhas.reduce((s, l) => s + l.valorParcela, 0));
    const aConferir = r2(linhas.filter((l) => l.conferir).reduce((s, l) => s + l.comissao, 0));
    return { m, linhas, somaParc, aConferir, titulo: `Comissão Injex a receber em ${rotMes(mes).replace(/<[^>]+>/g, '')}`, sub: OL.com.textoPagamento(mes), nomeArq: `injex-comissao-${mes}-parcelas` };
  }
  let carregandoXlsx = null;
  function bibliotecaXlsx() {
    if (window.XLSX) return Promise.resolve();
    return (carregandoXlsx = carregandoXlsx || new Promise((ok, erro) => {
      const s = document.createElement('script'); s.src = 'bibliotecas/xlsx.min.js'; s.onload = ok;
      s.onerror = () => { carregandoXlsx = null; erro(new Error('Não consegui abrir bibliotecas/xlsx.min.js (gerador de planilhas).')); };
      document.head.appendChild(s);
    }));
  }
  /* data como número de série do Excel (dias desde 30/12/1899): não depende do fuso horário,
     então o vencimento sai no dia certo (um objeto Date em UTC voltava 1 dia no Brasil). */
  const dataExcel = (iso) => { const [a, mm, d] = String(iso || '').slice(0, 10).split('-').map(Number); return a ? (Date.UTC(a, mm - 1, d) - Date.UTC(1899, 11, 30)) / 86400000 : ''; };
  async function exportarParcelasExcel(mes) {
    const R = dadosRelatorio(mes); if (!R) return;
    await bibliotecaXlsx();
    const cab = ['NF', 'Parcela', 'Cliente', 'Vencimento', 'Valor da parcela', 'Comissão', 'Situação'];
    /* papel timbrado (capa/js/timbrado.js): razão social, CNPJ e endereço nas primeiras linhas */
    const TB = window.SCHIBELGS_TIMBRADO ? SCHIBELGS_TIMBRADO.linhasExcel() : [];
    const T = TB.length, L0 = T + 4; // L0 = primeira linha de parcelas
    const aoa = [...TB, [R.titulo], [R.sub], [], cab,
      ...R.linhas.map((l) => [l.nf, l.parcela, l.cliente, dataExcel(l.venc), l.valorParcela, l.comissao, l.situacao + (l.conferir ? ' (fora do total)' : '')]),
      [], ['Total das parcelas', '', '', '', R.somaParc, '', ''],
      ['Comissão calculada (sem "conferir")', '', '', '', '', R.m.calculado, '']];
    if (R.aConferir) aoa.push(['Comissão a conferir (fora do total)', '', '', '', '', R.aConferir, '']);
    if (R.m.conferidaInjex != null) aoa.push(['Valor conferido pela Injex', '', '', '', '', R.m.conferidaInjex, '']);
    for (const a of R.m.ajustes || []) aoa.push(['Acerto de contas: ' + a.descricao, '', '', '', '', r2(Number(a.valor) || 0), '']);
    aoa.push(['Total previsto no mês', '', '', '', '', R.m.total, '']);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const moeda = '"R$" #,##0.00';
    for (let r = L0; r < aoa.length; r++) {
      for (const c of [4, 5]) { const ref = XLSX.utils.encode_cell({ r, c }); if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = moeda; }
      const d = ws[XLSX.utils.encode_cell({ r, c: 3 })]; if (r < L0 + R.linhas.length && d && typeof d.v === 'number') d.z = 'dd/mm/yyyy';
    }
    ws['!cols'] = [{ wch: 12 }, { wch: 9 }, { wch: 46 }, { wch: 12 }, { wch: 17 }, { wch: 14 }, { wch: 26 }];
    const mescla = (r) => ({ s: { r, c: 0 }, e: { r, c: 6 } });
    ws['!merges'] = [...TB.map((l, i) => l.length ? mescla(i) : null).filter(Boolean), mescla(T), mescla(T + 1)];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Parcelas');
    XLSX.writeFile(wb, R.nomeArq + '.xlsx');
    toast('✓ Planilha baixada');
  }
  function exportarParcelasPdf(mes) {
    const R = dadosRelatorio(mes); if (!R) return;
    const linhaTot = (rot, v) => `<tr class="tot"><td colspan="5">${esc(rot)}</td><td class="num">${brl(v)}</td><td></td></tr>`;
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${esc(R.nomeArq)}</title><style>
      @page { size: A4 landscape; margin: 12mm; }
      body { font: 11px "Segoe UI", Arial, sans-serif; color: #111; margin: 0; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      h1 { font-size: 16px; margin: 0 0 2px; } .sub { color: #555; margin: 0 0 10px; }
      table { width: 100%; border-collapse: collapse; } th, td { padding: 5px 7px; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
      th { background: #EEF1F8; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; } .num { text-align: right; white-space: nowrap; }
      tr.conf td { color: #8A5A00; } tr.tot td { font-weight: 700; border-top: 2px solid #333; border-bottom: 0; } tr.tot + tr.tot td { border-top: 0; }
      thead { display: table-header-group; } tr { page-break-inside: avoid; } .rod { margin-top: 10px; color: #666; font-size: 10px; }
    </style></head><body>
      <h1>${esc(R.titulo)}</h1><p class="sub">Injex · ${esc(R.sub)} · ${R.linhas.length} parcela(s) · emitido em ${new Date().toLocaleString('pt-BR')}</p>
      <table><thead><tr><th>NF</th><th>Parcela</th><th>Cliente</th><th>Vencimento</th><th class="num">Valor da parcela</th><th class="num">Comissão</th><th>Situação</th></tr></thead><tbody>
      ${R.linhas.map((l) => `<tr${l.conferir ? ' class="conf"' : ''}><td>${esc(l.nf)}</td><td>${esc(l.parcela)}</td><td>${esc(l.cliente)}</td><td>${fmtD(l.venc)}</td><td class="num">${brl(l.valorParcela)}</td><td class="num">${brl(l.comissao)}</td><td>${esc(l.situacao)}${l.conferir ? ' (fora do total)' : ''}</td></tr>`).join('')}
      <tr class="tot"><td colspan="4">Total das parcelas</td><td class="num">${brl(R.somaParc)}</td><td></td><td></td></tr>
      ${linhaTot('Comissão calculada (sem "conferir")', R.m.calculado)}
      ${R.aConferir ? linhaTot('Comissão a conferir (fora do total)', R.aConferir) : ''}
      ${R.m.conferidaInjex != null ? linhaTot('Valor conferido pela Injex', R.m.conferidaInjex) : ''}
      ${(R.m.ajustes || []).map((a) => linhaTot('Acerto de contas: ' + a.descricao, Number(a.valor) || 0)).join('')}
      ${linhaTot('Total previsto no mês', R.m.total)}
      </tbody></table>
      <p class="rod">Schibelgs Representações · Injex – Gestão de Comissões · ${OL.numBR(DB.config.percentual)}% sobre ${esc(OL.com.ROTULO_BASE[DB.config.base])}</p>
    </body></html>`;
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open(); doc.write(html); doc.close();
    /* papel timbrado da Schibelgs (capa/js/timbrado.js): A4 deitado, 12 mm de lado → 273 mm úteis */
    if (window.SCHIBELGS_TIMBRADO) SCHIBELGS_TIMBRADO.aplicarEm(doc, { lateralMm: 12, larguraMm: 273 });
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } finally { setTimeout(() => fr.remove(), 60000); } }, 300);
  }

  /* ===================== COMISSÕES POR MÊS ===================== */
  function renderComissoes() {
    const c = DB.config;
    $('#comRegra').innerHTML = `<div class="info-grid">
      <div><span>Percentual</span><b>${OL.numBR(c.percentual)}%</b></div>
      <div><span>Base de cálculo</span>${esc(OL.com.ROTULO_BASE[c.base])}</div>
      <div><span>Fechamento</span>do dia 1 ao fim do mês, pelo pagamento do cliente</div>
      <div><span>Pagamento da Injex</span>${c.diaPag ? 'dia ' + c.diaPag + ' do ' : ''}${['mesmo mês', 'mês seguinte', 'segundo mês'][c.mesPag] || 'mês seguinte'}</div>
      <div><span>Pagamento parcial</span>comissão proporcional ao valor pago</div></div>`;
    const M = OL.com.todosOsMeses();
    const el = $('#comLista');
    el.innerHTML = `<table><thead><tr><th>Pagamento</th><th>Fechamento</th><th class="num">Calculada pelo sistema</th><th>Conferida pela Injex</th><th class="num">Acerto de contas</th><th class="num">Vale no mês</th><th class="num">Diferença</th><th></th></tr></thead><tbody>
      ${M.map((m) => { const dif = m.conferidaInjex != null ? r2(m.conferidaInjex - m.calculado) : null;
        return `<tr><td><b>${rotMes(m.mes)}</b>${m.mes === OL.hoje().slice(0, 7) ? ' ' + chip('este mês', 'pri') : ''}</td><td>${esc(OL.com.textoPagamento(m.mes).split('· ').pop())}</td>
        <td class="num">${brl(m.calculado)}${m.conferir ? `<div class="small txt-war">+ ${brl(m.conferir)} a conferir</div>` : ''}</td>
        <td><div class="row" style="flex-wrap:nowrap"><span>R$</span><input class="w100" inputmode="decimal" data-conf="${m.mes}" value="${m.conferidaInjex != null ? OL.numBR(m.conferidaInjex) : ''}" placeholder="informar" aria-label="Conferida pela Injex em ${OL.mesLbl(m.mes)}" style="max-width:130px"></div></td>
        <td class="num">${ajTxt(m.ajuste)}</td>
        <td class="num"><b>${brl(m.total)}</b>${m.conferidaInjex != null ? '<div class="small txt-suc">✔ conferida</div>' : ''}</td>
        <td class="num">${dif == null ? '<span class="muted">—</span>' : Math.abs(dif) < 0.01 ? chip('igual', 'suc') : chip((dif > 0 ? '+' : '') + brl(dif), dif > 0 ? 'suc' : 'err')}</td>
        <td>${m.itens.length ? `<button class="btn btn-o btn-sm" data-mes="${m.mes}">Ver parcelas</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table>
      <p class="small muted pad">Quando a Injex informar (ou pagar) o valor do mês, digite em "Conferida pela Injex": ele passa a valer no lugar do calculado, aqui e na página inicial. Apague o campo para voltar ao calculado. Acertos de contas somam ou descontam sobre esse valor.</p>`;
    if (OL.acerto) OL.acerto.montar(el);
    el.querySelectorAll('[data-mes]').forEach((b) => (b.onclick = () => detalheMes(b.dataset.mes)));
    el.querySelectorAll('[data-conf]').forEach((i) => i.addEventListener('change', () => salvarConferido(i.dataset.conf, i.value)));
  }

  async function salvarConferido(mes, texto) {
    const t = String(texto || '').trim();
    const atual = DB.conferidos.find((c) => c.mes === mes);
    if (!t) {
      if (!atual) return;
      DB.conferidos.splice(DB.conferidos.indexOf(atual), 1);
      OL.db.auditar('conferido_removido', `${OL.mesLbl(mes)} · era ${brl(atual.valor)}`, atual);
    } else {
      const v = r2(OL.parseNum(t));
      if (!(v >= 0) || !/\d/.test(t)) { toast('Valor inválido. Use, por exemplo, 864,41.', 'erro'); return renderComissoes(); }
      if (atual) { OL.db.auditar('conferido_alterado', `${OL.mesLbl(mes)} · ${brl(atual.valor)} → ${brl(v)}`, { ...atual }); atual.valor = v; atual.em = OL.agoraISO(); }
      else { DB.conferidos.push({ mes, valor: v, em: OL.agoraISO() }); OL.db.auditar('conferido_informado', `${OL.mesLbl(mes)} · ${brl(v)}`); }
    }
    await OL.db.salvar('conferidos', 'auditoria');
    toast('✓ Valor conferido salvo');
    OL.app.render();
  }

  OL.dash = { render, renderComissoes, detalheMes, dadosRelatorio, exportarParcelasExcel, exportarParcelasPdf };
})(window.OL);
