/* =====================================================================
   SCHIBELGS – FINANCEIRO · relatorios.js  (sistema simples, 11/12/2026)
   Relatórios: lançamentos, por categoria, por mês e faturas do cartão.
   Exporta CSV, Excel (papel timbrado) e PDF (impressão com o timbre da
   Schibelgs → "Salvar como PDF").
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;
  const hoje0 = OL.hoje();
  const FR = { rel: 'lanc', de: hoje0.slice(0, 7) + '-01', ate: F.fimMes(hoje0.slice(0, 7)), tipo: '', forma: '', cat: '', nat: '' };
  const RELS = { lanc: 'Lançamentos', cat: 'Por categoria', mes: 'Por mês', fat: 'Faturas do cartão' };
  let atual = null;

  function filtrosHTML() {
    const cats = [...OL.lanc.categoriasDe('despesa'), ...OL.lanc.categoriasDe('receita')];
    return `<select data-f="rel">${Object.entries(RELS).map(([k, v]) => `<option value="${k}"${FR.rel === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <label class="small muted">De <input type="date" data-f="de" value="${esc(FR.de)}"></label><label class="small muted">até <input type="date" data-f="ate" value="${esc(FR.ate)}"></label>
      <select data-f="tipo"><option value="">Despesas e receitas</option><option value="despesa"${FR.tipo === 'despesa' ? ' selected' : ''}>Só despesas</option><option value="receita"${FR.tipo === 'receita' ? ' selected' : ''}>Só receitas</option></select>
      <select data-f="forma"><option value="">Forma: todas</option>${Object.entries(F.FORMAS).map(([k, v]) => `<option value="${k}"${FR.forma === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select data-f="cat"><option value="">Categoria: todas</option>${cats.map((c) => `<option value="${c.id}"${FR.cat === c.id ? ' selected' : ''}>${esc(c.nome)} (${c.tipo})</option>`).join('')}</select>
      <select data-f="nat"><option value="">Pessoal e empresarial</option><option value="pessoal"${FR.nat === 'pessoal' ? ' selected' : ''}>Só pessoal</option><option value="empresarial"${FR.nat === 'empresarial' ? ' selected' : ''}>Só empresarial</option></select>`;
  }
  const formaDe = (l) => (l.cartaoId ? 'cartao' : l.forma === 'boleto' ? 'boleto' : 'pix');
  const ehReceita = (l) => l.tipo === 'receita' && !l.cartaoId;
  const sinal = (l) => (l.tipo === 'receita' && l.cartaoId ? -l.valor : l.valor); // crédito no cartão abate a despesa
  function lancFiltrados() {
    return DB.lancamentos.filter((l) => F.ativo(l) && F.dataComp(l) >= FR.de && F.dataComp(l) <= FR.ate
      && (!FR.tipo || (FR.tipo === 'receita' ? ehReceita(l) : !ehReceita(l)))
      && (!FR.forma || formaDe(l) === FR.forma) && (!FR.cat || l.categoriaId === FR.cat) && (!FR.nat || l.natureza === FR.nat))
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  }
  const periodo = () => `${OL.fmtD(FR.de)} a ${OL.fmtD(FR.ate)}`;
  const filtrosTxt = () => [FR.tipo && (FR.tipo === 'receita' ? 'só receitas' : 'só despesas'), FR.forma && F.FORMAS[FR.forma], FR.cat && OL.lanc.nomeCategoria(FR.cat), FR.nat].filter(Boolean).join(' · ');

  /* tipos de coluna: d data · t texto · rs valor em centavos · n número · m mês */
  function montar() {
    const sub = periodo() + (filtrosTxt() ? ' · ' + filtrosTxt() : '');
    if (FR.rel === 'lanc') {
      const L = lancFiltrados();
      const tr = F.soma(L.filter(ehReceita), (l) => l.valor), td = F.soma(L.filter((l) => !ehReceita(l)), sinal);
      return { titulo: 'Lançamentos', sub, cab: ['Data', 'Tipo', 'Descrição', 'Onde / de quem', 'Categoria', 'Forma', 'Natureza', 'Pago em', 'Valor'], tipos: ['d', 't', 't', 't', 't', 't', 't', 'd', 'rs'], larg: [12, 10, 38, 28, 22, 18, 13, 12, 14],
        linhas: L.map((l) => [l.data, ehReceita(l) ? 'Receita' : l.tipo === 'receita' ? 'Crédito cartão' : 'Despesa', OL.lanc.descricaoComParcela(l), l.favorecido || '', OL.lanc.nomeCategoria(l.categoriaId), F.FORMAS[formaDe(l)] + (l.cartaoId ? ' · ' + OL.lanc.nomeCartao(l.cartaoId) : l.contaId ? ' · ' + OL.lanc.nomeConta(l.contaId) : ''), l.natureza || '', F.pagoEm(l), ehReceita(l) ? l.valor : sinal(l)]),
        tot: ['', '', `${L.length} lançamento(s)`, '', '', '', 'Receitas − despesas', '', tr - td], nota: `Receitas ${F.brlC(tr)} · despesas ${F.brlC(td)}.` };
    }
    if (FR.rel === 'cat') {
      const m = new Map();
      for (const l of lancFiltrados()) { const k = (ehReceita(l) ? 'R' : 'D') + '|' + (l.categoriaId || ''); const x = m.get(k) || { tipo: ehReceita(l) ? 'Receita' : 'Despesa', cat: OL.lanc.nomeCategoria(l.categoriaId), n: 0, v: 0 }; x.n++; x.v += ehReceita(l) ? l.valor : sinal(l); m.set(k, x); }
      const L = [...m.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || b.v - a.v);
      return { titulo: 'Por categoria', sub, cab: ['Tipo', 'Categoria', 'Lançamentos', 'Total'], tipos: ['t', 't', 'n', 'rs'], larg: [12, 36, 14, 16], linhas: L.map((x) => [x.tipo, x.cat, x.n, x.v]) };
    }
    if (FR.rel === 'mes') {
      const meses = []; for (let m = FR.de.slice(0, 7); m <= FR.ate.slice(0, 7) && meses.length < 60; m = OL.mesMais(m, 1)) meses.push(m);
      const L = lancFiltrados();
      const linhas = meses.map((m) => { const x = L.filter((l) => F.dataComp(l).slice(0, 7) === m), rec = F.soma(x.filter(ehReceita), (l) => l.valor), dd = (f) => F.soma(x.filter((l) => !ehReceita(l) && formaDe(l) === f), sinal); const des = dd('cartao') + dd('pix') + dd('boleto'); return [m, rec, dd('cartao'), dd('pix'), dd('boleto'), des, rec - des]; });
      const s = (i) => F.soma(linhas, (l) => l[i]);
      return { titulo: 'Por mês', sub, cab: ['Mês', 'Receitas', 'Cartão', 'Pix', 'Boleto', 'Despesas', 'Sobra'], tipos: ['m', 'rs', 'rs', 'rs', 'rs', 'rs', 'rs'], larg: [14, 16, 16, 16, 16, 16, 16], linhas, tot: ['Total', s(1), s(2), s(3), s(4), s(5), s(6)] };
    }
    const linhas = [];
    for (const c of DB.cartoes.filter(F.ativo)) for (const f of F.faturasDoCartao(c.id)) if (f.vencimento >= FR.de && f.vencimento <= FR.ate) linhas.push([c.nome, f.ref, f.vencimento, f.total, f.pago, f.restante, f.status === 'fechada' ? 'fechada' : OL.cartoes.textoFatura(f)]);
    return { titulo: 'Faturas do cartão', sub: periodo() + ' (pelo vencimento)', cab: ['Cartão', 'Fatura', 'Vence', 'Total', 'Pago', 'Em aberto', 'Situação'], tipos: ['t', 'm', 'd', 'rs', 'rs', 'rs', 't'], larg: [28, 14, 12, 16, 16, 16, 26],
      linhas, tot: ['Total', '', '', F.soma(linhas, (l) => l[3]), F.soma(linhas, (l) => l[4]), F.soma(linhas, (l) => l[5]), ''] };
  }
  const mesTxt = (m) => OL.mesNome(m);
  function celHTML(v, t) { return t === 'rs' ? F.brlC(v) : t === 'd' ? OL.fmtD(v) : t === 'm' ? mesTxt(v) : esc(v ?? ''); }

  function render() {
    const fl = $('#rlFiltros');
    if (!fl.dataset.ok) { fl.dataset.ok = '1'; fl.addEventListener('input', (e) => { const x = e.target.closest('[data-f]'); if (!x) return; FR[x.dataset.f] = x.value; desenhar(); }); }
    fl.innerHTML = filtrosHTML();
    desenhar();
  }
  function desenhar() {
    if (!F.ehData(FR.de) || !F.ehData(FR.ate)) return;
    atual = montar();
    const a = atual, num = (t) => t === 'rs' || t === 'n';
    $('#rlTitulo').innerHTML = `<h2>${esc(a.titulo)}</h2><p class="muted">${esc(a.sub)}</p><p class="small muted">Gerado em ${OL.fmtDH(OL.agoraISO())}</p>`;
    $('#rlTabela').innerHTML = a.linhas.length ? `<table><thead><tr>${a.cab.map((c, i) => `<th class="${num(a.tipos[i]) ? 'num' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${a.linhas.map((l) => `<tr>${l.map((v, i) => `<td class="${num(a.tipos[i]) ? 'num' : ''}${a.tipos[i] === 'd' ? ' nowrap' : ''}" data-r="${esc(a.cab[i])}">${celHTML(v, a.tipos[i])}</td>`).join('')}</tr>`).join('')}</tbody>${a.tot ? `<tfoot><tr>${a.tot.map((v, i) => `<td class="${num(a.tipos[i]) ? 'num' : ''}">${v === '' ? '' : typeof v === 'string' && a.tipos[i] !== 't' ? esc(v) : celHTML(v, a.tipos[i])}</td>`).join('')}</tr></tfoot>` : ''}</table>${a.nota ? `<p class="small muted pad">${esc(a.nota)}</p>` : ''}` : OL.vazio('📄', 'Nenhum resultado com esses filtros.');
  }

  /* ---------- exportação ---------- */
  const nomeArq = (ext) => `financeiro-${OL.semAcento(atual.titulo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '')}-${OL.hoje()}.${ext}`;
  function csv() {
    if (!atual || !atual.linhas.length) return toast('Nada para exportar.', 'aviso');
    const c = (v, t) => { const s = t === 'rs' && typeof v === 'number' ? ((v || 0) / 100).toFixed(2).replace('.', ',') : t === 'd' ? OL.fmtD(v) : t === 'm' && /^\d{4}-\d\d$/.test(v) ? mesTxt(v) : String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const T = window.SCHIBELGS_TIMBRADO;
    const linhas = [T ? T.EMPRESA.razao + ' · CNPJ ' + T.EMPRESA.cnpj : '', atual.titulo + ' · ' + atual.sub, '', atual.cab.join(';'), ...atual.linhas.map((l) => l.map((v, i) => c(v, atual.tipos[i])).join(';'))];
    if (atual.tot) linhas.push(atual.tot.map((v, i) => (v === '' ? '' : c(v, atual.tipos[i]))).join(';'));
    OL.baixar(nomeArq('csv'), '﻿' + linhas.join('\r\n'), 'text/csv;charset=utf-8');
    OL.db.auditar('relatorio_exportado', `CSV · ${atual.titulo} · ${atual.sub}`); OL.db.salvar('auditoria');
  }
  async function excel() {
    if (!atual || !atual.linhas.length) return toast('Nada para exportar.', 'aviso');
    if (!window.SCHIBELGS_PLANILHA || !window.XLSX) return toast('A biblioteca do Excel não carregou. Recarregue a página.', 'erro');
    const E = { rs: 'rs', n: 'int', d: 'centro', t: 'texto', m: 'centro' };
    const cel = (v, t) => ({ v: t === 'rs' && typeof v === 'number' ? (v || 0) / 100 : t === 'd' ? OL.fmtD(v) : t === 'm' && /^\d{4}-\d\d$/.test(v) ? mesTxt(v) : v, e: typeof v === 'string' && t === 'rs' ? 'texto' : E[t] });
    const linhas = atual.linhas.map((l) => ({ cel: l.map((v, i) => cel(v, atual.tipos[i])) }));
    if (atual.tot) linhas.push({ cel: atual.tot.map((v, i) => (v === '' ? { v: '', e: 'texto' } : cel(v, atual.tipos[i]))) });
    try {
      await window.SCHIBELGS_PLANILHA.baixar(nomeArq('xlsx'), { aba: atual.titulo, larguras: atual.larg, titulo: 'FINANCEIRO · ' + atual.titulo.toUpperCase(), subtitulo: atual.sub, cabecalho: atual.cab.map((c) => c.toUpperCase()), linhas, total: null });
      OL.db.auditar('relatorio_exportado', `Excel · ${atual.titulo} · ${atual.sub}`); OL.db.salvar('auditoria');
    } catch (e) { console.error(e); toast('Não consegui gerar o Excel: ' + e.message, 'erro', 7000); }
  }
  function pdf() {
    if (!atual || !atual.linhas.length) return toast('Nada para imprimir.', 'aviso');
    document.body.classList.add('imprimindo-rel');
    OL.db.auditar('relatorio_impresso', `${atual.titulo} · ${atual.sub}`); OL.db.salvar('auditoria');
    setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove('imprimindo-rel'), 500); }, 50);
  }
  function init() { $('#rlCsv').onclick = csv; $('#rlXlsx').onclick = excel; $('#rlPdf').onclick = pdf; }
  OL.rel = { init, render, montar, FR };
})(window.OL);
