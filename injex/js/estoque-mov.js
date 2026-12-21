/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · estoque-mov.js
   Aba "Estoque" → visão "Entradas e saídas": compara o saldo (Estoque
   Imediato) de um relatório com o de outro, produto a produto.

   COMO LER (o relatório da Injex traz só o SALDO, não as movimentações):
     variação = saldo no relatório B − saldo no relatório A
     ENTRADA  = o saldo subiu   (variação > 0)
     SAÍDA    = o saldo caiu    (variação < 0)
     É a variação LÍQUIDA do período: se entraram 100 e saíram 80, aparece
     entrada de 20. O sistema não sabe o motivo (produção, venda, pedido…).
     NOVO     = código que não estava no relatório A
     FORA     = código que estava em A e não veio em B
   Os produtos são casados pelo código. Só leitura: nada aqui mexe em
   notas, comissões ou regras.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { esc, $, $$ } = OL;
  const E = () => OL.estoque;
  const POR_PAGINA = 25;
  let selA = '', selB = '', linhas = [], filtradas = [], pagina = 1;

  const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
  const sinal = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
  const TIPO = { entrada: ['Entrada', 'suc'], saida: ['Saída', 'err'], igual: ['Sem mudança', 'neu'], novo: ['Novo no relatório', 'inf'], saiu: ['Fora do relatório', 'war'] };
  const dia = (r) => String(r.dataRef).slice(0, 10);
  const rot = (r) => `${OL.fmtDH(r.dataRef)} · ${r.arquivo}`;

  /** Último relatório de cada dia, em ordem. */
  function porDia(L) {
    const m = new Map();
    for (const r of L) m.set(dia(r), r);
    return [...m.values()];
  }
  function padrao(L) {
    const B = L[L.length - 1];
    const ant = porDia(L).filter((r) => dia(r) < dia(B));
    const A = ant.length ? ant[ant.length - 1] : L[L.length - 2];
    return [A, B];
  }
  function escolhidos() {
    const L = E().lista();
    if (L.length < 2) return [null, null, L];
    let A = L.find((r) => r.id === selA), B = L.find((r) => r.id === selB);
    if (!A || !B) [A, B] = padrao(L);
    selA = A.id; selB = B.id;
    return [A, B, L];
  }

  /** Compara dois relatórios produto a produto. */
  function comparar(A, B) {
    const mA = E().mapa(A), mB = E().mapa(B), N = E().nomes();
    const cods = new Set([...mA.keys(), ...mB.keys()]);
    const out = [];
    for (const c of cods) {
      const a = mA.get(c), b = mB.get(c), nome = N.get(c) || '';
      let tipo, d = 0;
      if (a === undefined) tipo = 'novo';
      else if (b === undefined) tipo = 'saiu';
      else { d = b - a; tipo = d > 0 ? 'entrada' : d < 0 ? 'saida' : 'igual'; }
      out.push({ cod: c, code: E().fmtCod(c), name: nome, category: E().categoria(nome), a, b, d, pct: a ? d / Math.abs(a) : null, tipo });
    }
    return out;
  }
  function totais(R) {
    const t = { ent: 0, sai: 0, nEnt: 0, nSai: 0, igual: 0, novo: 0, saiu: 0 };
    for (const r of R) {
      if (r.tipo === 'entrada') { t.ent += r.d; t.nEnt++; }
      else if (r.tipo === 'saida') { t.sai += r.d; t.nSai++; }
      else t[r.tipo]++;
    }
    return t;
  }

  /* ---------- tela ---------- */
  function kpi(lbl, val, hint, cor, ic) {
    return `<div class="kpi es-${cor}"><div><div class="lbl">${lbl}</div><div class="val">${val}</div><div class="hint">${hint}</div></div><div class="k-ic"><svg class="ico"><use href="#i-${ic}"/></svg></div></div>`;
  }

  function render() {
    const [A, B, L] = escolhidos();
    const ok = !!(A && B);
    $('#mVazio').classList.toggle('hidden', ok);
    $('#mPainel').classList.toggle('hidden', !ok);
    if (!ok) { $('#mVazioTxt').textContent = L.length ? 'Há só 1 relatório guardado. Carregue o relatório de outro dia para comparar.' : 'Nenhum relatório guardado ainda.'; return; }
    const opts = (sel) => [...L].reverse().map((r) => `<option value="${esc(r.id)}"${r.id === sel ? ' selected' : ''}>${esc(rot(r))}</option>`).join('');
    $('#mA').innerHTML = opts(A.id); $('#mB').innerHTML = opts(B.id);
    const inverso = A.dataRef > B.dataRef;
    $('#mAviso').innerHTML = inverso ? '<div class="alert a-war mt-s">⚠️ O relatório "De" é mais novo que o "Para": entradas e saídas ficam invertidas.</div>' : A.id === B.id ? '<div class="alert a-war mt-s">Escolha dois relatórios diferentes.</div>' : '';
    const dias = Math.round((new Date(dia(B)) - new Date(dia(A))) / 864e5);
    $('#mPeriodo').textContent = `${OL.fmtD(dia(A))} → ${OL.fmtD(dia(B))}${dias > 0 ? ` · ${dias} dia(s)` : dias === 0 ? ' · mesmo dia' : ''}`;

    linhas = comparar(A, B);
    const t = totais(linhas), liq = t.ent + t.sai;
    $('#mKpis').innerHTML =
      kpi('Entradas', sinal(t.ent), `unidades em ${fmt(t.nEnt)} produto(s)`, 'pos', 'mais') +
      kpi('Saídas', sinal(t.sai), `unidades em ${fmt(t.nSai)} produto(s)`, 'neg', 'menos') +
      kpi('Variação líquida', sinal(liq), 'entradas − saídas no período', liq >= 0 ? 'azul' : 'neg', 'pct') +
      kpi('Sem mudança', fmt(t.igual), `${fmt(t.novo)} novo(s) · ${fmt(t.saiu)} fora do relatório`, 'zero', 'zero');

    linhaDoTempo(L, A, B);
    tops();
    categorias();
    const cats = [...new Set(linhas.map((r) => r.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const sc = $('#mCat'), atual = sc.value;
    sc.innerHTML = '<option value="">Todas as categorias</option>' + cats.map((c) => `<option${c === atual ? ' selected' : ''}>${esc(c)}</option>`).join('');
    $('#mThA').textContent = 'Saldo em ' + OL.fmtD(dia(A));
    $('#mThB').textContent = 'Saldo em ' + OL.fmtD(dia(B));
    filtrar();
  }

  /** Entradas e saídas de cada dia para o seguinte (último relatório de cada dia). */
  function linhaDoTempo(L, A, B) {
    const ini = dia(A) < dia(B) ? dia(A) : dia(B), fim = dia(A) < dia(B) ? dia(B) : dia(A);
    const D = porDia(L).filter((r) => dia(r) >= ini && dia(r) <= fim);
    const el = $('#mLinha');
    if (D.length < 2) { el.innerHTML = '<p class="muted small">Precisa de relatórios de pelo menos 2 dias diferentes dentro do período.</p>'; return; }
    const passos = [];
    for (let i = 1; i < D.length; i++) { const t = totais(comparar(D[i - 1], D[i])); passos.push({ de: D[i - 1], para: D[i], ent: t.ent, sai: t.sai, nEnt: t.nEnt, nSai: t.nSai }); }
    const max = Math.max(1, ...passos.map((p) => Math.max(p.ent, -p.sai)));
    el.innerHTML = `<div class="mv-col-wrap">${passos.map((p) => `
      <div class="mv-col" title="${esc(`${OL.fmtD(dia(p.de))} → ${OL.fmtD(dia(p.para))}\nEntradas: ${sinal(p.ent)} (${p.nEnt} produtos)\nSaídas: ${sinal(p.sai)} (${p.nSai} produtos)`)}">
        <div class="mv-meia cima"><span class="mv-v">${p.ent ? sinal(p.ent) : ''}</span><div class="mv-b ent" style="height:${(p.ent / max) * 100}%"></div></div>
        <div class="mv-meia baixo"><div class="mv-b sai" style="height:${(-p.sai / max) * 100}%"></div><span class="mv-v">${p.sai ? sinal(p.sai) : ''}</span></div>
        <div class="mv-dt">${esc(OL.fmtD(dia(p.para)).slice(0, 5))}</div>
      </div>`).join('')}</div>
      <div class="mv-leg"><span><i class="ent"></i>Entradas (saldo subiu)</span><span><i class="sai"></i>Saídas (saldo caiu)</span><span class="muted">Cada coluna compara o dia com o dia anterior que tem relatório.</span></div>`;
  }

  function tops() {
    const lista = (arr, cls) => {
      if (!arr.length) return '<p class="muted small">Nenhum produto neste período.</p>';
      const max = Math.max(...arr.map((r) => Math.abs(r.d)), 1);
      return arr.map((r) => `<button type="button" class="mv-top" data-cod="${esc(r.cod)}" title="Ver o histórico deste produto">
        <span class="mv-top-n">${esc(r.name)}<small>${esc(r.code)} · ${fmt(r.a)} → ${fmt(r.b)}</small></span>
        <span class="mv-top-t"><span class="es-trilho"><span class="es-fill ${cls}" style="display:block;width:${(Math.abs(r.d) / max) * 100}%"></span></span><b class="${cls === 'f-pos' ? 'mv-mais' : 'mv-menos'}">${sinal(r.d)}</b></span></button>`).join('');
    };
    $('#mTopEnt').innerHTML = lista(linhas.filter((r) => r.tipo === 'entrada').sort((a, b) => b.d - a.d).slice(0, 10), 'f-pos');
    $('#mTopSai').innerHTML = lista(linhas.filter((r) => r.tipo === 'saida').sort((a, b) => a.d - b.d).slice(0, 10), 'f-neg');
  }

  function categorias() {
    const C = {};
    for (const r of linhas) {
      const c = (C[r.category] = C[r.category] || { n: 0, nE: 0, e: 0, nS: 0, s: 0 });
      c.n++;
      if (r.tipo === 'entrada') { c.nE++; c.e += r.d; } else if (r.tipo === 'saida') { c.nS++; c.s += r.d; }
    }
    const ord = Object.entries(C).sort((a, b) => (b[1].e - b[1].s) - (a[1].e - a[1].s));
    $('#mCats').innerHTML = `<table><thead><tr><th>Categoria</th><th class="num">Produtos</th><th class="num">Com entrada</th><th class="num">Entradas (un.)</th><th class="num">Com saída</th><th class="num">Saídas (un.)</th><th class="num">Líquida</th></tr></thead><tbody>${ord.map(([n, c]) =>
      `<tr><td><button type="button" class="link mv-cat" data-cat="${esc(n)}">${esc(n)}</button></td><td class="num">${fmt(c.n)}</td><td class="num">${fmt(c.nE)}</td><td class="num mv-mais">${c.e ? sinal(c.e) : '—'}</td><td class="num">${fmt(c.nS)}</td><td class="num mv-menos">${c.s ? sinal(c.s) : '—'}</td><td class="num"><b class="${c.e + c.s > 0 ? 'mv-mais' : c.e + c.s < 0 ? 'mv-menos' : ''}">${sinal(c.e + c.s)}</b></td></tr>`).join('')}</tbody></table>`;
  }

  function filtrar() {
    const cat = $('#mCat').value, tp = $('#mTipo').value, o = $('#mOrdem').value;
    filtradas = BUSCA.produtos(linhas.filter((r) => (!cat || r.category === cat) &&
      (!tp || (tp === 'mov' ? (r.tipo === 'entrada' || r.tipo === 'saida') : r.tipo === tp))), $('#mBusca').value, { texto: (r) => r.name, codigo: (r) => r.code || r.cod, campo: 'mBusca', base: linhas, manter: true });
    const S = {
      mov: (a, b) => Math.abs(b.d) - Math.abs(a.d) || a.name.localeCompare(b.name, 'pt-BR'),
      saida: (a, b) => a.d - b.d, entrada: (a, b) => b.d - a.d,
      pct: (a, b) => Math.abs(b.pct || 0) - Math.abs(a.pct || 0),
      saldo: (a, b) => (b.b ?? -Infinity) - (a.b ?? -Infinity),
      nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR'), cod: (a, b) => a.cod.localeCompare(b.cod)
    };
    filtradas.sort(S[o] || S.mov);
    pagina = 1; tabela();
  }

  function tabela() {
    const ini = (pagina - 1) * POR_PAGINA, parte = filtradas.slice(ini, ini + POR_PAGINA);
    $('#mLista').innerHTML = parte.length ? `<table><thead><tr><th>Código</th><th>Produto</th><th>Categoria</th><th class="num">${esc($('#mThA').textContent)}</th><th class="num">${esc($('#mThB').textContent)}</th><th class="num">Variação</th><th class="num">%</th><th>Movimento</th></tr></thead><tbody>${parte.map((r) =>
      `<tr class="es-clic" data-cod="${esc(r.cod)}" title="Ver o histórico deste produto"><td class="nowrap">${esc(r.code)}</td><td>${esc(r.name)}</td><td class="nowrap">${esc(r.category)}</td>
        <td class="num">${r.a === undefined ? '—' : fmt(r.a)}</td><td class="num"><b>${r.b === undefined ? '—' : fmt(r.b)}</b></td>
        <td class="num"><b class="${r.d > 0 ? 'mv-mais' : r.d < 0 ? 'mv-menos' : ''}">${r.tipo === 'novo' || r.tipo === 'saiu' ? '—' : sinal(r.d)}</b></td>
        <td class="num muted">${r.pct == null || !r.d ? '—' : (r.pct > 0 ? '+' : '') + (r.pct * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'}</td>
        <td>${OL.chip(TIPO[r.tipo][0], TIPO[r.tipo][1])}</td></tr>`).join('')}</tbody></table>`
      : OL.vazio('🔎', 'Nenhum produto com esses filtros.');
    $('#mPagInfo').textContent = filtradas.length ? `Exibindo ${ini + 1}–${Math.min(ini + POR_PAGINA, filtradas.length)} de ${fmt(filtradas.length)} produtos` : '';
    $('#mAnt').disabled = pagina <= 1;
    $('#mProx').disabled = ini + POR_PAGINA >= filtradas.length;
  }

  function exportarCsv() {
    if (!filtradas.length) return OL.toast('Nada para exportar.', 'aviso');
    const [A, B] = escolhidos();
    E().csv(`INJEX_entradas_saidas_${dia(A)}_a_${dia(B)}.csv`,
      ['Código', 'Produto', 'Categoria', 'Saldo em ' + OL.fmtD(dia(A)), 'Saldo em ' + OL.fmtD(dia(B)), 'Variação', 'Movimento'],
      filtradas.map((r) => [r.code, r.name, r.category, r.a ?? '', r.b ?? '', r.tipo === 'novo' || r.tipo === 'saiu' ? '' : r.d, TIPO[r.tipo][0]]));
  }

  /* ---------- produto a produto ---------- */
  function abrirProduto(cod) {
    const L = E().lista(), N = E().nomes(), nome = N.get(cod) || cod;
    const serie = L.map((r) => ({ r, q: E().mapa(r).get(cod) }));
    let ant, ent = 0, sai = 0, nSai = 0, maiorSai = 0;
    const lin = serie.map(({ r, q }) => {
      let d = null;
      if (q !== undefined && ant !== undefined) { d = q - ant; if (d > 0) ent += d; if (d < 0) { sai += d; nSai++; if (d < maiorSai) maiorSai = d; } }
      if (q !== undefined) ant = q;
      return { r, q, d };
    });
    const com = lin.filter((x) => x.q !== undefined);
    const max = Math.max(1, ...com.map((x) => Math.abs(x.q)));
    const temNeg = com.some((x) => x.q < 0), temPos = com.some((x) => x.q > 0);
    const grafico = com.length ? `<div class="mv-serie${temNeg && temPos ? ' dupla' : temNeg ? ' so-neg' : ''}">${com.map((x) => `<div class="mv-s" title="${esc(OL.fmtDH(x.r.dataRef))}: ${fmt(x.q)}"><div class="mv-s-c">${x.q > 0 ? `<i class="pos" style="height:${(x.q / max) * 100}%"></i>` : ''}</div><div class="mv-s-b">${x.q < 0 ? `<i class="neg" style="height:${(-x.q / max) * 100}%"></i>` : ''}</div><span>${esc(OL.fmtD(dia(x.r)).slice(0, 5))}</span></div>`).join('')}</div>` : '';
    const ini = com[0], fim = com[com.length - 1];
    OL.modal(`<div class="m-h"><h3>${esc(E().fmtCod(cod))} · Entradas e saídas</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p class="mv-nome">${esc(nome)} <span class="chip c-neu">${esc(E().categoria(nome))}</span></p>
        <div class="mv-resumo">
          <div><span>Saldo no 1º relatório</span><b>${ini ? fmt(ini.q) : '—'}</b><small>${ini ? esc(OL.fmtD(dia(ini.r))) : ''}</small></div>
          <div><span>Saldo atual</span><b>${fim ? fmt(fim.q) : '—'}</b><small>${fim ? esc(OL.fmtD(dia(fim.r))) : ''}</small></div>
          <div><span>Total de entradas</span><b class="mv-mais">${sinal(ent)}</b><small>soma das subidas</small></div>
          <div><span>Total de saídas</span><b class="mv-menos">${sinal(sai)}</b><small>${nSai} vez(es) · maior ${sinal(maiorSai)}</small></div>
        </div>
        ${grafico}
        <table class="mt"><thead><tr><th>Data do relatório</th><th>Arquivo</th><th class="num">Saldo</th><th class="num">Variação</th><th>Movimento</th></tr></thead><tbody>${[...lin].reverse().map((x) => `<tr><td class="nowrap">${esc(OL.fmtDH(x.r.dataRef))}</td><td class="small">${esc(x.r.arquivo)}</td><td class="num"><b>${x.q === undefined ? '—' : fmt(x.q)}</b></td><td class="num"><b class="${x.d > 0 ? 'mv-mais' : x.d < 0 ? 'mv-menos' : ''}">${x.d == null ? '—' : sinal(x.d)}</b></td><td>${x.q === undefined ? OL.chip('Não veio no relatório', 'war') : x.d == null ? OL.chip('Primeiro registro', 'neu') : x.d > 0 ? OL.chip('Entrada', 'suc') : x.d < 0 ? OL.chip('Saída', 'err') : OL.chip('Sem mudança', 'neu')}</td></tr>`).join('')}</tbody></table>
        <p class="small muted mt-s">Variação = saldo deste relatório − saldo do relatório anterior. É a mudança líquida do saldo: o relatório não informa o motivo.</p></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 'm' });
  }

  function init() {
    $('#mA').addEventListener('change', (e) => { selA = e.target.value; render(); });
    $('#mB').addEventListener('change', (e) => { selB = e.target.value; render(); });
    $('#mAtalhos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-atalho]'); if (!b) return;
      const L = E().lista(); if (L.length < 2) return;
      const B = L[L.length - 1]; selB = B.id;
      if (b.dataset.atalho === 'dia') selA = padrao(L)[0].id;
      else if (b.dataset.atalho === 'tudo') selA = L[0].id;
      else if (b.dataset.atalho === 'semana') {
        const lim = OL.addDias(dia(B), -7), ant = L.filter((r) => dia(r) <= lim);
        selA = (ant.length ? ant[ant.length - 1] : L[0]).id;
      }
      render();
    });
    ['mBusca', 'mCat', 'mTipo', 'mOrdem'].forEach((id) => $('#' + id).addEventListener('input', filtrar));
    $('#mAnt').onclick = () => { if (pagina > 1) { pagina--; tabela(); } };
    $('#mProx').onclick = () => { if (pagina * POR_PAGINA < filtradas.length) { pagina++; tabela(); } };
    $('#mCsv').onclick = exportarCsv;
    $('#esV-mov').addEventListener('click', (e) => {
      const p = e.target.closest('[data-cod]'); if (p) return abrirProduto(p.dataset.cod);
      const c = e.target.closest('[data-cat]'); if (c) { $('#mCat').value = c.dataset.cat; filtrar(); $('#mLista').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  }

  OL.estoqueMov = { init, render, comparar, abrirProduto };
})(window.OL);
