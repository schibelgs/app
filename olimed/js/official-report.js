/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · official-report.js
   Relatório oficial "LINK - Comissões a Pagar Sobre o Período" (WK Radar).
   - Importa PDF (pdf.js), Excel (SheetJS) ou texto colado.
   - Confere a soma dos títulos com o "RESUMO GERAL".
   - Guarda o relatório como documento IMUTÁVEL (não altera cálculos).
   - Concilia cada título com as NFs cadastradas e classifica a situação.
   - Registra a comissão efetivamente paga ao representante.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, normNF, r2, toast, confirmar, modal, $, chip, vazio } = OL;

  /* ---------------- leitura do texto ---------------- */
  const D = '(\\d{2}\\/\\d{2}\\/\\d{2,4})', V = '(-?[\\d.]+,\\d{2})';
  const RX_LINHA = new RegExp(`^(\\d+)-(\\d+\\/\\d+)\\s+(?:(.*?)\\s+)?${D}\\s+${V}\\s+${D}\\s+${V}\\s+${D}\\s+${D}\\s+${V}\\s+${V}\\s*$`);
  const RESUMO = [
    ['total faturado', 'totalFaturado'], ['total recebido', 'totalRecebido'], ['total devolvido', 'totalDevolvido'],
    ['total comissao s/faturamento', 'comFaturamento'], ['total comissao s/recebimento', 'comRecebimento'],
    ['total deducao dev/abat s/fatura', 'dedFatura'], ['total deducao dev/abat s/receb', 'dedReceb'],
    ['comissao bruta', 'bruta'], ['comissao liquida', 'liquida'], ['saldo de adiantamentos', 'adiantamentos'],
    ['valor total royalties', 'royalties'], ['comissao a pagar', 'aPagar']
  ];

  /** Interpreta as linhas de texto do relatório. */
  function lerTexto(linhas, arquivo) {
    const r = { id: '', arquivo: arquivo || 'texto colado', origem: 'PDF', periodoIni: '', periodoFim: '', emissao: '', empresa: '', representante: '', linhas: [], resumo: {}, linhaTotal: null, avisos: [] };
    let cli = '';
    for (const raw of linhas) {
      const l = String(raw).replace(/\s+/g, ' ').trim();
      if (!l) continue;
      let m;
      if ((m = l.match(/Per[ií]odo:\s*(\d{2}\/\d{2}\/\d{2,4})\s*a\s*(\d{2}\/\d{2}\/\d{2,4})/i))) { r.periodoIni = OL.br2iso(m[1]); r.periodoFim = OL.br2iso(m[2]); continue; }
      if ((m = l.match(/Emiss[ãa]o:\s*(\d{2}\/\d{2}\/\d{2,4})/i))) r.emissao = OL.br2iso(m[1]);
      if (/OLIMED/i.test(l) && !r.empresa) r.empresa = l.replace(/Folha:.*$/i, '').trim();
      if (/SCHIBELGS/i.test(l) && !r.representante) r.representante = l.replace(/Emiss[ãa]o:.*$/i, '').trim();
      if ((m = l.match(RX_LINHA))) {
        if (m[3]) cli = m[3].trim();
        r.linhas.push({ nf: normNF(m[1]), parcela: m[2], cliente: cli, emissao: OL.br2iso(m[4]), valorTitulo: OL.parseNum(m[5]), vencimento: OL.br2iso(m[6]),
          recebido: OL.parseNum(m[7]), dataReceb: OL.br2iso(m[8]), dataDisp: OL.br2iso(m[9]), devolucao: OL.parseNum(m[10]), comissao: OL.parseNum(m[11]) });
        continue;
      }
      if ((m = l.match(/^(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2})$/))) {
        r.linhaTotal = { titulo: OL.parseNum(m[1]), recebido: OL.parseNum(m[2]), devolucao: OL.parseNum(m[3]), comissao: OL.parseNum(m[4]) };
        continue;
      }
      const ls = OL.semAcento(l).toLowerCase();
      for (const [k, f] of RESUMO) if (ls.startsWith(k)) { const v = l.match(/(-?[\d.]+,\d{2})\s*$/); if (v) r.resumo[f] = OL.parseNum(v[1]); }
    }
    return finalizar(r);
  }

  /** Validações e totais. */
  function finalizar(r) {
    r.somaComissao = r2(r.linhas.reduce((s, x) => s + x.comissao, 0));
    r.somaRecebido = r2(r.linhas.reduce((s, x) => s + x.recebido, 0));
    r.somaTitulos = r2(r.linhas.reduce((s, x) => s + x.valorTitulo, 0));
    r.somaDevolucao = r2(r.linhas.reduce((s, x) => s + x.devolucao, 0));
    r.id = r.periodoIni && r.periodoFim ? 'rel_' + r.periodoIni + '_' + r.periodoFim : '';
    r.importadoEm = OL.agoraISO();
    const tol = 0.01;
    if (!r.periodoIni) r.avisos.push('Período não identificado — informe manualmente.');
    if (!r.linhas.length) r.avisos.push('Nenhum título identificado.');
    if (r.resumo.totalRecebido != null && Math.abs(r.resumo.totalRecebido - r.somaRecebido) > tol) r.avisos.push(`Soma dos recebimentos (${brl(r.somaRecebido)}) ≠ Total Recebido do resumo (${brl(r.resumo.totalRecebido)}).`);
    if (r.resumo.comRecebimento != null && Math.abs(r.resumo.comRecebimento - r.somaComissao) > tol) r.avisos.push(`Soma das comissões dos títulos (${brl(r.somaComissao)}) ≠ Comissão s/Recebimento (${brl(r.resumo.comRecebimento)}).`);
    if (r.linhaTotal && Math.abs(r.linhaTotal.comissao - r.somaComissao) > tol) r.avisos.push(`Linha de total do relatório (${brl(r.linhaTotal.comissao)}) ≠ soma dos títulos (${brl(r.somaComissao)}).`);
    if (r.resumo.aPagar != null && r.resumo.liquida != null && Math.abs(r.resumo.aPagar - r.resumo.liquida + (r.resumo.adiantamentos || 0)) > tol) r.avisos.push('Comissão a pagar difere da líquida (adiantamentos/deduções) — confira.');
    if (r.resumo.aPagar == null) r.avisos.push('Resumo "Comissão a Pagar" não encontrado; será usada a soma dos títulos.');
    r.conferido = !r.avisos.length;
    return r;
  }

  /** Relatório em Excel: detecta colunas pelo nome do cabeçalho. */
  function lerExcel(buf, arquivo) {
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const L = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const iCab = L.findIndex((l) => l.some((c) => /nota/i.test(String(c))) && l.some((c) => /comiss/i.test(String(c))));
    if (iCab < 0) throw new Error('Cabeçalho com "Nota" e "Comissão" não encontrado na planilha.');
    const cab = L[iCab].map((c) => OL.semAcento(String(c)).toLowerCase());
    const col = (re) => cab.findIndex((c) => re.test(c));
    const C = { nf: col(/nota/), cliente: col(/cliente/), emissao: col(/emiss/), titulo: col(/titulo/), venc: col(/venc/), recebido: col(/r\$\s*recebido|valor recebido|^recebido$/), dataReceb: col(/data.*receb|^recebido em|dt.*receb/), disp: col(/dispon/), dev: col(/dev|abat/), com: col(/comiss/) };
    if (C.recebido < 0) C.recebido = cab.findIndex((c, i) => /recebido/.test(c) && i !== C.dataReceb);
    const r = { id: '', arquivo, origem: 'Excel', periodoIni: '', periodoFim: '', emissao: '', empresa: 'OLIMED', representante: '', linhas: [], resumo: {}, linhaTotal: null, avisos: [] };
    L.slice(0, iCab).forEach((l) => { const t = l.join(' '); const m = t.match(/(\d{2}\/\d{2}\/\d{2,4})\s*a\s*(\d{2}\/\d{2}\/\d{2,4})/); if (m) { r.periodoIni = OL.br2iso(m[1]); r.periodoFim = OL.br2iso(m[2]); } });
    let cli = '';
    for (const l of L.slice(iCab + 1)) {
      const nfTxt = String(l[C.nf] || '').trim();
      const m = nfTxt.match(/^(\d+)(?:-(\d+\/\d+))?/);
      if (!m) { const t = OL.semAcento(l.join(' ')).toLowerCase(); for (const [k, f] of RESUMO) if (t.includes(k)) { const v = l.filter((x) => typeof x === 'number').at(-1); if (v != null) r.resumo[f] = v; } continue; }
      if (C.cliente >= 0 && String(l[C.cliente]).trim()) cli = String(l[C.cliente]).trim();
      const n = (i) => (i >= 0 ? OL.parseNum(l[i]) : 0), dt = (i) => (i >= 0 ? OL.excelData(l[i]) : '');
      r.linhas.push({ nf: normNF(m[1]), parcela: m[2] || '1/1', cliente: cli, emissao: dt(C.emissao), valorTitulo: n(C.titulo), vencimento: dt(C.venc), recebido: n(C.recebido), dataReceb: dt(C.dataReceb), dataDisp: dt(C.disp) || dt(C.dataReceb), devolucao: n(C.dev), comissao: n(C.com) });
    }
    return finalizar(r);
  }

  /* ---------------- importação (tela) ---------------- */
  let PEND = [];
  async function importar(files) {
    PEND = [];
    for (const f of files) {
      try {
        if (/\.pdf$/i.test(f.name)) { if (!OL.precisa('pdfjsLib', 'de PDF (pdf.js)')) return; PEND.push(lerTexto(await OL.notas.linhasPDF(f), f.name)); }
        else if (/\.(xlsx|xls|csv)$/i.test(f.name)) { if (!OL.precisa('XLSX', 'de Excel')) return; PEND.push(lerExcel(await f.arrayBuffer(), f.name)); }
        else PEND.push({ erro: `${f.name}: formato não suportado (use PDF ou Excel).` });
      } catch (e) { console.error(e); PEND.push({ erro: `${f.name}: ${e.message}` }); }
    }
    previa();
  }
  function deTexto() {
    const t = $('#relTexto').value;
    if (!t.trim()) return toast('Cole o texto do relatório.', 'erro');
    PEND = [lerTexto(t.split('\n'), 'texto colado')];
    previa();
  }
  function previa() {
    const el = $('#relPrevia');
    el.innerHTML = PEND.map((r, i) => {
      if (r.erro) return `<div class="alert a-err">❌ ${esc(r.erro)}</div>`;
      const dup = DB.relatorios.find((x) => x.id && x.id === r.id);
      return `<div class="card mt"><div class="card-h"><div><h3>${esc(r.arquivo)}</h3><p>${r.linhas.length} títulos · emitido em ${fmtD(r.emissao) || '—'} · ${esc(r.representante || '')}</p></div></div>
        <div class="card-b">
          ${r.conferido ? `<div class="alert a-suc">✅ Conferido: soma dos títulos bate com o resumo (recebido ${brl(r.somaRecebido)} · comissão ${brl(r.somaComissao)}).</div>` : `<div class="alert a-war"><div><b>Conferir:</b><ul>${r.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div></div>`}
          ${dup ? `<div class="alert a-war">♻️ Já existe um relatório deste período (importado em ${OL.fmtDH(dup.importadoEm)}). Salvar vai SUBSTITUÍ-LO; a versão anterior fica guardada no histórico de alterações.</div>` : ''}
          <div class="form-row">
            <div class="field"><label>Período – início *</label><input type="date" id="rpI${i}" value="${r.periodoIni}"></div>
            <div class="field"><label>Período – fim *</label><input type="date" id="rpF${i}" value="${r.periodoFim}"></div>
          </div>
          ${resumoHTML(r)}
          <div class="row mt"><button class="btn btn-o" data-descartar="${i}">Descartar</button><span class="spacer"></span><button class="btn btn-p" data-salvar-rel="${i}">💾 ${dup ? 'Substituir relatório' : 'Salvar relatório'}</button></div>
        </div>${tabelaConciliacao(r)}</div>`;
    }).join('');
    el.querySelectorAll('[data-descartar]').forEach((b) => (b.onclick = () => { PEND.splice(+b.dataset.descartar, 1); previa(); }));
    el.querySelectorAll('[data-salvar-rel]').forEach((b) => (b.onclick = () => salvar(+b.dataset.salvarRel)));
  }
  async function salvar(i) {
    const r = PEND[i];
    r.periodoIni = $('#rpI' + i).value; r.periodoFim = $('#rpF' + i).value;
    if (!r.periodoIni || !r.periodoFim || r.periodoFim < r.periodoIni) return toast('Informe um período válido.', 'erro');
    if (!r.linhas.length && !await confirmar('O relatório não tem títulos. Salvar mesmo assim?', { titulo: 'Relatório vazio' })) return;
    r.id = 'rel_' + r.periodoIni + '_' + r.periodoFim;
    const dup = DB.relatorios.find((x) => x.id === r.id);
    if (dup) {
      if (!await confirmar(`Substituir o relatório de ${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}?<br>Pagamentos registrados para ele serão mantidos.`, { titulo: 'Substituir relatório', ok: 'Substituir' })) return;
      OL.db.auditar('relatorio_substituido', `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}`, dup);
      DB.relatorios.splice(DB.relatorios.indexOf(dup), 1);
    }
    DB.relatorios.push(r);
    OL.db.auditar('relatorio_importado', `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)} · ${r.linhas.length} títulos · a pagar ${brl(totalRel(r))}`);
    await OL.db.salvar('relatorios', 'auditoria');
    PEND.splice(i, 1); previa();
    toast('✓ Relatório salvo. Os cálculos do sistema não foram alterados.');
    OL.app.render();
  }
  const totalRel = (r) => OL.com.totalRel(r);

  function resumoHTML(r) {
    const s = r.resumo;
    const it = (rot, v, destaque) => `<div class="${destaque ? 'destaque' : ''}"><span>${rot}</span>${v == null ? '—' : brl(v)}</div>`;
    return `<div class="info-grid mt-s">${it('Total faturado', s.totalFaturado)}${it('Total recebido', s.totalRecebido ?? r.somaRecebido, true)}${it('Devolvido / abatido', s.totalDevolvido)}
      ${it('Comissão s/ faturamento', s.comFaturamento)}${it('Comissão s/ recebimento', s.comRecebimento, true)}${it('Comissão bruta', s.bruta)}${it('Comissão líquida', s.liquida, true)}
      ${it('Adiantamentos', s.adiantamentos)}${it('Comissão a pagar', s.aPagar ?? r.somaComissao, true)}</div>`;
  }

  /* ---------------- conciliação ---------------- */
  const CORES = { 'Conferido': 'suc', 'Comissão divergente': 'err', 'Recebimento não localizado': 'err', 'Nota fiscal não cadastrada': 'war', 'Produto sem percentual identificado': 'err', 'Comissão ainda não disponibilizada': 'inf', 'Comissão pendente de pagamento': 'war' };
  /** Classifica um título do relatório. */
  function classificar(l, rel) {
    const { numParc } = OL.com;
    const n = OL.com.indice().notaPorNum.get(normNF(l.nf));
    const out = { nota: n, calc: null, dif: null, status: '', motivo: '', pagamento: '' };
    if (!n) { out.status = 'Nota fiscal não cadastrada'; out.motivo = 'Importe o XML desta NF para conferir a comissão por produto.'; }
    else {
      const P = [...n.parcelas].sort((a, b) => a.venc.localeCompare(b.venc) || String(a.nDup).localeCompare(String(b.nDup)));
      const p = P[numParc(l.parcela) - 1];
      const calc = OL.com.calcNota(n);
      if (!p) { out.status = 'Recebimento não localizado'; out.motivo = `A NF tem ${P.length} parcela(s); o relatório cita a ${l.parcela}.`; }
      else if (Math.abs(p.valor - l.valorTitulo) > 0.05) { out.status = 'Recebimento não localizado'; out.motivo = `Valor do título no relatório (${brl(l.valorTitulo)}) ≠ parcela da NF (${brl(p.valor)}).`; }
      else if (!calc.completa) { out.status = 'Produto sem percentual identificado'; out.motivo = `${calc.semFaixa || 'Todos os'} item(ns) sem faixa. Ajuste em Notas Fiscais → Detalhes.`;
        if (calc.estimada) { out.calc = r2(calc.comissao * l.recebido / n.valorTotal); out.dif = r2(l.comissao - out.calc); out.motivo += ` Estimativa com ${calc.pctPadrao}% nos itens sem faixa: ${brl(out.calc)} × Olimed ${brl(l.comissao)}.`; } }
      else {
        const quit = l.recebido >= p.valor - 0.01;
        out.calc = r2(DB.config.rateio === 'quitacao' ? (quit ? calc.comissao * p.valor / n.valorTotal : 0) : calc.comissao * l.recebido / n.valorTotal);
        out.dif = r2(l.comissao - out.calc);
        if (Math.abs(out.dif) > DB.config.toleranciaDivergencia) { out.status = 'Comissão divergente'; out.motivo = `Sistema ${brl(out.calc)} × Olimed ${brl(l.comissao)} (diferença ${brl(out.dif)}).`; }
        else { out.status = 'Conferido'; out.motivo = `Sistema ${brl(out.calc)} = Olimed ${brl(l.comissao)}.`; }
      }
    }
    if (l.dataDisp && l.dataDisp > OL.hoje() && out.status === 'Conferido') { out.status = 'Comissão ainda não disponibilizada'; out.motivo += ` Disponibilização em ${fmtD(l.dataDisp)}.`; }
    if (rel) { const fp = OL.com.fatorPago(rel); out.pagamento = fp >= 0.999 ? 'paga' : fp > 0 ? 'parcialmente paga' : 'pendente de pagamento'; }
    return out;
  }
  function tabelaConciliacao(rel) {
    if (!rel.linhas.length) return '';
    const C = rel.linhas.map((l) => ({ l, c: classificar(l, DB.relatorios.includes(rel) ? rel : null) }));
    return `<div class="tbl-wrap"><table><thead><tr><th>NF-Parc.</th><th>Cliente</th><th>Emissão</th><th>Vencimento</th><th>Recebido em</th><th>Disponib.</th><th class="num">Título</th><th class="num">Recebido</th><th class="num">Dev./Abat.</th><th class="num">Comissão Olimed</th><th class="num">% efetivo</th><th class="num">Comissão sistema</th><th>Situação</th></tr></thead><tbody>
      ${C.map(({ l, c }) => `<tr><td><b>${esc(l.nf)}-${esc(l.parcela)}</b></td><td class="wrap">${esc(c.nota ? c.nota.cliente.nome : l.cliente)}</td><td>${fmtD(l.emissao)}</td><td>${fmtD(l.vencimento)}</td><td>${fmtD(l.dataReceb)}</td><td>${fmtD(l.dataDisp)}</td>
        <td class="num">${brl(l.valorTitulo)}</td><td class="num">${brl(l.recebido)}</td><td class="num">${l.devolucao ? brl(l.devolucao) : '—'}</td><td class="num"><b>${brl(l.comissao)}</b></td><td class="num">${l.recebido ? OL.pct(l.comissao / l.recebido) : '—'}</td>
        <td class="num">${c.calc != null ? brl(c.calc) : '—'}</td><td>${chip(c.status, CORES[c.status], c.motivo)}${c.pagamento === 'pendente de pagamento' ? ' ' + chip('Comissão pendente de pagamento', 'war') : c.pagamento === 'paga' ? ' ' + chip('paga', 'suc') : c.pagamento ? ' ' + chip(c.pagamento, 'inf') : ''}<div class="small muted wrap">${esc(c.motivo)}</div></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="6">Total (${rel.linhas.length} títulos)</td><td class="num">${brl(rel.somaTitulos)}</td><td class="num">${brl(rel.somaRecebido)}</td><td class="num">${brl(rel.somaDevolucao)}</td><td class="num">${brl(rel.somaComissao)}</td><td class="num">${rel.somaRecebido ? OL.pct(rel.somaComissao / rel.somaRecebido) : ''}</td><td colspan="2"></td></tr></tfoot></table></div>`;
  }

  /* ---------------- lista de relatórios e pagamentos ---------------- */
  function render() {
    const el = $('#relLista');
    if (!el) return;
    const R = [...DB.relatorios].sort((a, b) => b.periodoIni.localeCompare(a.periodoIni));
    if (!R.length) { el.innerHTML = vazio('📄', 'Nenhum relatório oficial importado.'); }
    else el.innerHTML = R.map((r) => {
      const fp = OL.com.fatorPago(r), t = totalRel(r);
      const pago = r2(DB.pagamentos.filter((p) => p.relatorioId === r.id).reduce((s, p) => s + p.valor, 0));
      const st = r.linhas.map((l) => classificar(l, r).status);
      const cont = Object.entries(st.reduce((o, s) => ((o[s] = (o[s] || 0) + 1), o), {}));
      return `<details class="rel"><summary><span class="chip c-pri">${OL.mesLbl(r.periodoIni.slice(0, 7))}</span>
        <div class="flex1"><b>${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}</b><div class="small muted">${r.linhas.length} títulos · ${esc(r.arquivo)} · importado ${OL.fmtDH(r.importadoEm)}</div>
        <div class="mt-xs">${cont.map(([s, q]) => chip(`${q} ${s}`, CORES[s])).join(' ')}</div></div>
        <div class="num"><div class="small muted">Recebido</div><b>${brl(r.resumo.totalRecebido ?? r.somaRecebido)}</b></div>
        <div class="num"><div class="small muted">Comissão a pagar</div><b>${brl(t)}</b></div>
        <div class="num"><div class="small muted">Pago</div>${chip(fp >= 0.999 ? 'pago ' + brl(pago) : pago ? 'parcial ' + brl(pago) : 'pendente', fp >= 0.999 ? 'suc' : pago ? 'inf' : 'war')}</div></summary>
        <div class="card-b">${r.avisos?.length ? `<div class="alert a-war">${r.avisos.map(esc).join('<br>')}</div>` : '<div class="alert a-suc">✅ Totais do relatório conferidos.</div>'}${resumoHTML(r)}
          <div class="row mt-s"><button class="btn btn-p btn-sm" data-pagar="${r.id}">💰 Registrar pagamento recebido</button><button class="btn btn-o btn-sm" data-exp-rel="${r.id}">⬇️ Excel</button><span class="spacer"></span><button class="btn btn-d btn-sm" data-del-rel="${r.id}">🗑️ Excluir relatório</button></div>
          ${pagamentosHTML(r)}</div>${tabelaConciliacao(r)}</details>`;
    }).join('');
    el.querySelectorAll('[data-pagar]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); pagar(b.dataset.pagar); }));
    el.querySelectorAll('[data-del-rel]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); excluir(b.dataset.delRel); }));
    el.querySelectorAll('[data-del-pag]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); excluirPag(b.dataset.delPag); }));
    el.querySelectorAll('[data-exp-rel]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); exportarRel(b.dataset.expRel); }));
  }
  function pagamentosHTML(r) {
    const P = DB.pagamentos.filter((p) => p.relatorioId === r.id);
    if (!P.length) return '<p class="small muted mt-s">Nenhum pagamento registrado para este relatório.</p>';
    return `<table class="mt-s"><thead><tr><th>Data</th><th class="num">Valor</th><th>Observação</th><th></th></tr></thead><tbody>${P.map((p) => `<tr><td>${fmtD(p.data)}</td><td class="num">${brl(p.valor)}</td><td>${esc(p.obs || '')}</td><td><button class="btn btn-d btn-sm" data-del-pag="${p.id}">🗑️</button></td></tr>`).join('')}</tbody></table>`;
  }
  function pagar(id) {
    const r = DB.relatorios.find((x) => x.id === id);
    const pago = r2(DB.pagamentos.filter((p) => p.relatorioId === id).reduce((s, p) => s + p.valor, 0));
    const falta = r2(totalRel(r) - pago);
    const d = modal(`<div class="m-h"><h3>Pagamento de comissão · ${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b"><p class="muted">Comissão a pagar: <b>${brl(totalRel(r))}</b> · já registrado: ${brl(pago)}</p>
      <div class="form-grid2"><div class="field"><label>Data do crédito *</label><input type="date" id="pgD" value="${OL.hoje()}"></div>
      <div class="field"><label>Valor recebido (R$) *</label><input id="pgV" inputmode="decimal" value="${OL.numBR(Math.max(falta, 0))}"></div>
      <div class="field" style="grid-column:1/-1"><label>Observação</label><input id="pgO" placeholder="ex.: depósito Banco X / NF de serviço nº"></div></div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="pgS">💾 Salvar pagamento</button></div>`, { largura: 's' });
    $('#pgS', d).onclick = async () => {
      const data = $('#pgD', d).value, valor = r2(OL.parseNum($('#pgV', d).value));
      if (!data || !(valor > 0)) return toast('Informe data e valor.', 'erro');
      if (valor > falta + 0.01 && !await confirmar(`O valor excede o saldo a pagar (${brl(falta)}). Salvar mesmo assim?`)) return;
      DB.pagamentos.push({ id: OL.uid('pag'), relatorioId: id, data, valor, obs: $('#pgO', d).value.trim(), criadoEm: OL.agoraISO() });
      OL.db.auditar('pagamento_registrado', `${fmtD(r.periodoIni)}–${fmtD(r.periodoFim)} · ${brl(valor)} em ${fmtD(data)}`);
      await OL.db.salvar('pagamentos', 'auditoria'); d.close(); toast('✓ Pagamento registrado'); OL.app.render();
    };
  }
  async function excluirPag(id) {
    const p = DB.pagamentos.find((x) => x.id === id);
    if (!p || !await confirmar(`Excluir o pagamento de ${brl(p.valor)} de ${fmtD(p.data)}?`, { ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('pagamento_excluido', `${brl(p.valor)} em ${fmtD(p.data)}`, p);
    DB.pagamentos.splice(DB.pagamentos.indexOf(p), 1);
    await OL.db.salvar('pagamentos', 'auditoria'); OL.app.render();
  }
  async function excluir(id) {
    const r = DB.relatorios.find((x) => x.id === id);
    const np = DB.pagamentos.filter((p) => p.relatorioId === id).length;
    if (!r || !await confirmar(`Excluir o relatório de <b>${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}</b>?${np ? `<br>⚠️ ${np} pagamento(s) vinculado(s) também serão excluídos.` : ''}<br>O conteúdo fica guardado no histórico de alterações.`, { titulo: 'Excluir relatório', ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('relatorio_excluido', `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}`, { relatorio: r, pagamentos: DB.pagamentos.filter((p) => p.relatorioId === id) });
    DB.relatorios.splice(DB.relatorios.indexOf(r), 1);
    for (let i = DB.pagamentos.length - 1; i >= 0; i--) if (DB.pagamentos[i].relatorioId === id) DB.pagamentos.splice(i, 1);
    await OL.db.salvar('relatorios', 'pagamentos', 'auditoria'); toast('Relatório excluído'); OL.app.render();
  }
  function exportarRel(id) {
    const r = DB.relatorios.find((x) => x.id === id);
    const linhas = r.linhas.map((l) => { const c = classificar(l, r); return { 'NF': l.nf, 'Parcela': l.parcela, 'Cliente': c.nota ? c.nota.cliente.nome : l.cliente, 'Emissão': fmtD(l.emissao), 'Vencimento': fmtD(l.vencimento), 'Recebido em': fmtD(l.dataReceb), 'Disponibilizado': fmtD(l.dataDisp), 'Valor título': l.valorTitulo, 'Recebido': l.recebido, 'Dev./Abat.': l.devolucao, 'Comissão Olimed': l.comissao, 'Comissão sistema': c.calc, 'Diferença': c.dif, 'Situação': c.status, 'Pagamento': c.pagamento, 'Detalhe': c.motivo }; });
    const resumo = Object.entries(r.resumo).map(([k, v]) => ({ Campo: k, Valor: v }));
    OL.io.exportarExcel(`olimed-relatorio-${r.periodoIni}`, [{ nome: 'Conciliação', linhas }, { nome: 'Resumo', linhas: resumo }], { timbrado: true });
  }

  function init() {
    OL.ligarDrop($('#dropRel'), importar, '.pdf,.xlsx,.xls');
    $('#relLerTexto').onclick = deTexto;
  }

  OL.rel = { init, render, lerTexto, lerExcel, classificar, importar, CORES };
})(window.OL);
