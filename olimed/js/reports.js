/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · reports.js
   Relatórios com filtros (período, cliente, produto, NF, faixa, situação
   de recebimento e de comissão) e exportação para Excel e PDF.
   Inclui o relatório mensal de fechamento das comissões.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, normNF, normCod, r2, toast, $, vazio, norm } = OL;

  /** Lê os filtros da tela. */
  function filtros() {
    const v = (id) => ($('#' + id)?.value || '').trim();
    return { tipo: v('rTipo'), ini: v('rIni'), fim: v('rFim'), cliente: norm(v('rCli')), produto: normCod(v('rProd')), nf: normNF(v('rNF')), faixa: v('rFaixa'), receb: v('rReceb'), com: v('rCom'), mes: v('rMes') };
  }
  const dentro = (d, f) => (!f.ini || d >= f.ini) && (!f.fim || d <= f.fim);

  /* ---------------- geradores ---------------- */
  /** Cada gerador devolve {titulo, subtitulo, colunas:[{t,k,tipo}], linhas:[obj], totais:{k:v}} */
  const GER = {
    parcelas(f) {
      const linhas = [];
      for (const n of DB.notas) {
        if (!dentro(n.emissao, f) || (f.nf && normNF(n.numero) !== f.nf) || (f.cliente && !norm(n.cliente.nome).includes(f.cliente))) continue;
        if (f.produto && !n.itens.some((i) => normCod(i.produtoCodigo || i.codigo) === f.produto)) continue;
        if (f.faixa && !n.itens.some((i) => String(i.faixa) === f.faixa)) continue;
        const R = OL.com.resumoNota(n);
        for (const p of R.parcelas) {
          if (f.receb && p.situacaoReceb !== f.receb) continue;
          if (f.com && p.situacaoCom !== f.com) continue;
          linhas.push({ nf: n.numero, parc: `${p.n}/${p.de}`, cliente: n.cliente.nome, emissao: n.emissao, venc: p.venc, valor: p.valor, recebido: p.recebido, dataReceb: p.dataReceb, receb: p.situacaoReceb, comPrev: p.comPrev, comCalc: p.comCalc, comRec: p.comRec, comPaga: p.comPaga, saldo: r2(p.comRec - p.comPaga), com: p.situacaoCom });
        }
      }
      return {
        titulo: 'Comissões por nota fiscal e parcela', linhas,
        colunas: [{ t: 'NF', k: 'nf' }, { t: 'Parc.', k: 'parc' }, { t: 'Cliente', k: 'cliente' }, { t: 'Emissão', k: 'emissao', tipo: 'd' }, { t: 'Vencimento', k: 'venc', tipo: 'd' }, { t: 'Valor título', k: 'valor', tipo: 'm' }, { t: 'Recebido', k: 'recebido', tipo: 'm' }, { t: 'Data receb.', k: 'dataReceb', tipo: 'd' }, { t: 'Recebimento', k: 'receb' }, { t: 'Com. prevista', k: 'comPrev', tipo: 'm' }, { t: 'Com. calculada', k: 'comCalc', tipo: 'm' }, { t: 'Com. reconhecida', k: 'comRec', tipo: 'm' }, { t: 'Com. paga', k: 'comPaga', tipo: 'm' }, { t: 'Saldo a receber', k: 'saldo', tipo: 'm' }, { t: 'Situação comissão', k: 'com' }],
        somar: ['valor', 'recebido', 'comPrev', 'comCalc', 'comRec', 'comPaga', 'saldo']
      };
    },
    itens(f) {
      const linhas = [];
      for (const n of DB.notas) {
        if (!dentro(n.emissao, f) || (f.nf && normNF(n.numero) !== f.nf) || (f.cliente && !norm(n.cliente.nome).includes(f.cliente))) continue;
        const R = (f.receb || f.com) ? OL.com.resumoNota(n) : null;
        if (f.receb && R.situacaoReceb !== f.receb) continue;
        if (f.com && R.situacaoCom !== f.com) continue;
        for (const it of n.itens) {
          if (f.produto && normCod(it.produtoCodigo || it.codigo) !== f.produto) continue;
          if (f.faixa && String(it.faixa) !== f.faixa) continue;
          const b = OL.com.baseItem(it);
          linhas.push({ nf: n.numero, emissao: n.emissao, cliente: n.cliente.nome, codigo: it.codigo, descricao: it.descricao, qtd: it.qtd, unit: it.vUnit, vProd: it.vProd, base: b, faixa: it.faixa != null ? it.faixa + '%' : (DB.config.faixaSemPercentual != null ? `sem % (est. ${DB.config.faixaSemPercentual}%)` : 'sem %'), origem: it.faixa != null ? it.faixaOrigem : (DB.config.faixaSemPercentual != null ? 'estimado' : it.faixaOrigem), comissao: it.faixa != null ? r2(b * it.faixa / 100) : (DB.config.faixaSemPercentual != null ? r2(b * DB.config.faixaSemPercentual / 100) : null) });
        }
      }
      return {
        titulo: 'Itens vendidos e faixa de comissão (comissão potencial)', linhas,
        colunas: [{ t: 'NF', k: 'nf' }, { t: 'Emissão', k: 'emissao', tipo: 'd' }, { t: 'Cliente', k: 'cliente' }, { t: 'Código', k: 'codigo' }, { t: 'Descrição', k: 'descricao' }, { t: 'Qtd', k: 'qtd', tipo: 'n' }, { t: 'Vl. unit.', k: 'unit', tipo: 'n4' }, { t: 'Vl. produtos', k: 'vProd', tipo: 'm' }, { t: 'Base', k: 'base', tipo: 'm' }, { t: 'Faixa', k: 'faixa' }, { t: 'Origem faixa', k: 'origem' }, { t: 'Comissão (100%)', k: 'comissao', tipo: 'm' }],
        somar: ['vProd', 'base', 'comissao']
      };
    },
    titulos(f) {
      const linhas = [];
      for (const rel of DB.relatorios) for (const l of rel.linhas) {
        if (!dentro(l.dataReceb, f) || (f.nf && normNF(l.nf) !== f.nf)) continue;
        const c = OL.rel.classificar(l, rel);
        const cli = c.nota ? c.nota.cliente.nome : l.cliente;
        if (f.cliente && !norm(cli).includes(f.cliente)) continue;
        if (f.com && !norm(c.status + ' ' + c.pagamento).includes(norm(f.com))) continue;
        linhas.push({ periodo: OL.mesLbl(rel.periodoIni.slice(0, 7)), nf: l.nf, parc: l.parcela, cliente: cli, venc: l.vencimento, dataReceb: l.dataReceb, recebido: l.recebido, comOlimed: l.comissao, comSistema: c.calc, dif: c.dif, status: c.status, pagamento: c.pagamento });
      }
      return {
        titulo: 'Conciliação: relatório oficial Olimed × sistema', linhas,
        colunas: [{ t: 'Período', k: 'periodo' }, { t: 'NF', k: 'nf' }, { t: 'Parc.', k: 'parc' }, { t: 'Cliente', k: 'cliente' }, { t: 'Vencimento', k: 'venc', tipo: 'd' }, { t: 'Recebido em', k: 'dataReceb', tipo: 'd' }, { t: 'Recebido', k: 'recebido', tipo: 'm' }, { t: 'Comissão Olimed', k: 'comOlimed', tipo: 'm' }, { t: 'Comissão sistema', k: 'comSistema', tipo: 'm' }, { t: 'Diferença', k: 'dif', tipo: 'm' }, { t: 'Situação', k: 'status' }, { t: 'Pagamento', k: 'pagamento' }],
        somar: ['recebido', 'comOlimed', 'comSistema', 'dif']
      };
    },
    fechamento(f) {
      const mes = f.mes || OL.hoje().slice(0, 7);
      const rels = DB.relatorios.filter((r) => r.periodoIni.slice(0, 7) === mes || r.periodoFim.slice(0, 7) === mes);
      const linhas = [];
      for (const rel of rels) for (const l of rel.linhas) {
        const c = OL.rel.classificar(l, rel);
        linhas.push({ nf: l.nf, parc: l.parcela, cliente: c.nota ? c.nota.cliente.nome : l.cliente, dataReceb: l.dataReceb, dataDisp: l.dataDisp, recebido: l.recebido, devolucao: l.devolucao, comOlimed: l.comissao, comSistema: c.calc, status: c.status });
      }
      // recebimentos do mês ainda não presentes em relatório
      const fora = [];
      for (const n of DB.notas) for (const p of OL.com.resumoNota(n).parcelas) if (p.recebido && !p.linhasRel.length && (p.dataReceb || '').slice(0, 7) === mes) fora.push({ nf: n.numero, parc: `${p.n}/${p.de}`, cliente: n.cliente.nome, dataReceb: p.dataReceb, dataDisp: '', recebido: p.recebido, devolucao: 0, comOlimed: null, comSistema: p.comCalc, status: 'Comissão ainda não disponibilizada' });
      const tot = (k, L) => r2(L.reduce((s, x) => s + (x[k] || 0), 0));
      const pagar = r2(rels.reduce((s, r) => s + OL.com.totalRel(r), 0));
      const pago = r2(DB.pagamentos.filter((p) => rels.some((r) => r.id === p.relatorioId)).reduce((s, p) => s + p.valor, 0));
      const res = rels.reduce((o, r) => { for (const [k, v] of Object.entries(r.resumo)) o[k] = r2((o[k] || 0) + v); return o; }, {});
      return {
        titulo: `Fechamento mensal de comissões · ${OL.mesNome(mes)}`,
        subtitulo: rels.length ? `Relatório(s) oficial(is): ${rels.map((r) => `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}`).join('; ')}` : 'Nenhum relatório oficial importado para este mês.',
        quadro: [['Total recebido (relatório)', res.totalRecebido ?? tot('recebido', linhas)], ['Comissão s/ faturamento', res.comFaturamento ?? 0], ['Comissão s/ recebimento', res.comRecebimento ?? tot('comOlimed', linhas)], ['Devoluções/abatimentos', res.totalDevolvido ?? 0], ['Comissão bruta', res.bruta ?? null], ['Comissão líquida', res.liquida ?? null], ['Comissão a pagar (Olimed)', pagar], ['Comissão calculada pelo sistema', tot('comSistema', linhas)], ['Comissão paga ao representante', pago], ['Saldo pendente de pagamento', r2(pagar - pago)], ['Recebido no mês ainda fora de relatório', tot('recebido', fora)], ['Comissão calculada a disponibilizar', tot('comSistema', fora)]],
        linhas: [...linhas, ...fora],
        colunas: [{ t: 'NF', k: 'nf' }, { t: 'Parc.', k: 'parc' }, { t: 'Cliente', k: 'cliente' }, { t: 'Recebido em', k: 'dataReceb', tipo: 'd' }, { t: 'Disponibilizado', k: 'dataDisp', tipo: 'd' }, { t: 'Recebido', k: 'recebido', tipo: 'm' }, { t: 'Dev./Abat.', k: 'devolucao', tipo: 'm' }, { t: 'Comissão Olimed', k: 'comOlimed', tipo: 'm' }, { t: 'Comissão sistema', k: 'comSistema', tipo: 'm' }, { t: 'Situação', k: 'status' }],
        somar: ['recebido', 'devolucao', 'comOlimed', 'comSistema']
      };
    }
  };

  /* ---------------- render / export ---------------- */
  const fmtCel = (v, tipo) => v == null || v === '' ? '' : tipo === 'm' ? brl(v) : tipo === 'd' ? fmtD(v) : tipo === 'n' ? OL.numBR(v, v % 1 ? 3 : 0) : tipo === 'n4' ? OL.numBR(v, 4) : String(v);
  let ULTIMO = null;
  function gerar() {
    const f = filtros();
    const R = GER[f.tipo || 'parcelas'](f);
    R.tipo = f.tipo || 'parcelas';
    R.totais = {};
    (R.somar || []).forEach((k) => (R.totais[k] = r2(R.linhas.reduce((s, x) => s + (Number(x[k]) || 0), 0))));
    R.filtrosTxt = [f.ini && 'de ' + fmtD(f.ini), f.fim && 'até ' + fmtD(f.fim), f.cliente && 'cliente "' + $('#rCli').value + '"', f.produto && 'produto ' + f.produto, f.nf && 'NF ' + f.nf, f.faixa && 'faixa ' + f.faixa + '%', f.receb && 'recebimento: ' + f.receb, f.com && 'comissão: ' + f.com].filter(Boolean).join(' · ') || 'sem filtros';
    ULTIMO = R;
    const el = $('#relResultado');
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>${esc(R.titulo)}</h3><p>${esc(R.subtitulo || '')} ${R.tipo === 'fechamento' ? '' : `${R.linhas.length} linha(s) · ${esc(R.filtrosTxt)}`}</p></div>
      <div class="row"><button class="btn btn-o btn-sm" id="rXls">⬇️ Excel</button><button class="btn btn-o btn-sm" id="rPdf">⬇️ PDF</button></div></div>
      ${R.quadro ? `<div class="card-b"><div class="info-grid">${R.quadro.map(([k, v]) => `<div><span>${esc(k)}</span>${v == null ? '—' : brl(v)}</div>`).join('')}</div></div>` : ''}
      <div class="tbl-wrap">${R.linhas.length ? `<table><thead><tr>${R.colunas.map((c) => `<th class="${'mnn4'.includes(c.tipo || 'x') ? 'num' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead><tbody>
        ${R.linhas.slice(0, 1000).map((l) => `<tr>${R.colunas.map((c) => `<td class="${'mnn4'.includes(c.tipo || 'x') ? 'num' : c.k === 'cliente' || c.k === 'descricao' ? 'wrap' : ''}">${esc(fmtCel(l[c.k], c.tipo))}</td>`).join('')}</tr>`).join('')}
        </tbody><tfoot><tr>${R.colunas.map((c, i) => `<td class="${c.tipo === 'm' ? 'num' : ''}">${i === 0 ? 'Total' : R.totais[c.k] != null ? brl(R.totais[c.k]) : ''}</td>`).join('')}</tr></tfoot></table>${R.linhas.length > 1000 ? '<p class="pad muted">Exibindo 1.000 linhas; a exportação contém todas.</p>' : ''}` : vazio('📭', 'Nenhum registro para os filtros escolhidos.')}</div></div>`;
    $('#rXls').onclick = () => exportarExcel(R);
    $('#rPdf').onclick = () => exportarPDF(R);
  }
  function exportarExcel(R) {
    const linhas = R.linhas.map((l) => Object.fromEntries(R.colunas.map((c) => [c.t, c.tipo === 'd' ? fmtD(l[c.k]) : l[c.k] ?? ''])));
    const abas = [{ nome: 'Relatório', linhas }];
    if (R.quadro) abas.unshift({ nome: 'Resumo', linhas: R.quadro.map(([k, v]) => ({ Indicador: k, Valor: v })) });
    OL.io.exportarExcel('olimed-' + OL.semAcento(R.titulo).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50), abas, { timbrado: true });
  }
  function exportarPDF(R) {
    if (!OL.precisa('jspdf', 'de PDF (jsPDF)')) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    /* papel timbrado (capa/js/timbrado.js): cabeçalho e rodapé desenhados em todas as páginas no fim;
       aqui o conteúdo só começa abaixo do cabeçalho e para acima do rodapé */
    const TBM = window.SCHIBELGS_TIMBRADO ? SCHIBELGS_TIMBRADO.MARGEM_PDF : { topo: 20, base: 30 };
    const y0 = TBM.topo + 14;
    doc.setFontSize(13); doc.text('OLIMED – Gestão Comercial', 40, y0);
    doc.setFontSize(11); doc.text(R.titulo, 40, y0 + 16);
    doc.setFontSize(8); doc.text(`${R.subtitulo || R.filtrosTxt} · gerado em ${new Date().toLocaleString('pt-BR')}`, 40, y0 + 29);
    let y = y0 + 40;
    const margens = { top: TBM.topo + 8, bottom: TBM.base + 6 };
    if (R.quadro) {
      doc.autoTable({ startY: y, head: [['Indicador', 'Valor']], body: R.quadro.map(([k, v]) => [k, v == null ? '—' : brl(v)]), theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [21, 88, 176] }, margin: { left: 40, ...margens }, tableWidth: 360, columnStyles: { 1: { halign: 'right' } } });
      y = doc.lastAutoTable.finalY + 14;
    }
    const num = R.colunas.map((c) => 'mnn4'.includes(c.tipo || 'x'));
    doc.autoTable({
      startY: y, head: [R.colunas.map((c) => c.t)],
      body: R.linhas.map((l) => R.colunas.map((c) => fmtCel(l[c.k], c.tipo))),
      foot: [R.colunas.map((c, i) => (i === 0 ? 'Total' : R.totais[c.k] != null ? brl(R.totais[c.k]) : ''))],
      theme: 'striped', styles: { fontSize: 7, cellPadding: 3 }, headStyles: { fillColor: [21, 88, 176] }, footStyles: { fillColor: [232, 240, 252], textColor: 20 },
      columnStyles: Object.fromEntries(num.map((v, i) => [i, v ? { halign: 'right' } : {}]).filter(([, v]) => v.halign)), margin: { left: 40, right: 30, ...margens },
      didDrawPage: () => { if (window.SCHIBELGS_TIMBRADO) return; doc.setFontSize(7); doc.text(`Página ${doc.internal.getNumberOfPages()}`, doc.internal.pageSize.getWidth() - 80, doc.internal.pageSize.getHeight() - 16); }
    });
    if (window.SCHIBELGS_TIMBRADO) SCHIBELGS_TIMBRADO.jsPdf(doc, { esq: 40, dir: 30 }); // inclui "Página X de Y"
    doc.save('olimed-' + OL.semAcento(R.titulo).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) + '.pdf');
    toast('✓ PDF gerado');
  }

  function render() {
    const dl = $('#dlClientes');
    if (dl) dl.innerHTML = [...new Set(DB.notas.map((n) => n.cliente.nome))].sort().map((n) => `<option value="${esc(n)}">`).join('');
    const dp = $('#dlProdutosRel');
    if (dp) dp.innerHTML = DB.produtos.map((p) => `<option value="${esc(p.codigo)}">${esc(p.descricao)}</option>`).join('');
    const m = $('#rMes'); if (m && !m.value) m.value = OL.mesMais(OL.hoje().slice(0, 7), -1);
    trocarTipo();
  }
  function trocarTipo() {
    const t = $('#rTipo').value;
    $('#rMesBox').classList.toggle('hidden', t !== 'fechamento');
    $$('.r-filtro').forEach((e) => e.classList.toggle('hidden', t === 'fechamento'));
  }
  const $$ = OL.$$;
  function init() {
    $('#rGerar').onclick = gerar;
    $('#rTipo').onchange = trocarTipo;
    $('#rLimpar').onclick = () => { ['rIni', 'rFim', 'rCli', 'rProd', 'rNF', 'rFaixa', 'rReceb', 'rCom'].forEach((i) => ($('#' + i).value = '')); $('#relResultado').innerHTML = ''; };
  }
  OL.relat = { init, render, gerar, GER, exportarPDF, exportarExcel, ultimo: () => ULTIMO };
})(window.OL);
