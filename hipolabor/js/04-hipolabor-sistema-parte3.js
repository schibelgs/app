function textoNegociacao(p) {
  return [`${p.nome} — ${p.apresentacao} (cód. ${p.codigo})`, `Prioritário: ${brl(p.preco)}/cx${p.precoUn != null ? ` · ${brl(p.precoUn)}/un` : ''}${p.varPct != null && Math.abs(p.varPct) > 0.05 ? ` (${pctFmt(p.varPct)} vs outubro)` : ''}`, p.cmedNum ? `CMED cx: ${brl(p.cmed)} (preço = ${pctAbs(p.pctCmed)} do teto)` : '', p.embarque ? `Caixa de embarque: ${p.embarque} cx` : '', p.estoque != null ? `Estoque: ${nfmt(p.estoque)}` : '', p.referencia ? `Referência: ${p.referencia}${p.fabricante ? ' (' + p.fabricante + ')' : ''}` : ''].filter(Boolean).join('\n');
}

/* ================== SIMULADOR ================== */
function simItens() { D.sim = D.sim || { itens: [], condicao: '', prazoMin: '' }; return D.sim; }
function analisarSim() {
  const S = simItens();
  const itens = S.itens.map((it, k) => { const p = prodPorCod(it.codigo); const preco = p ? p.preco : 0; const total = r2((it.qtd || 0) * preco); const al = []; if (p) { if (p.embarque && it.qtd % p.embarque) al.push({ t: 'amarelo', m: `não é múltiplo da caixa de embarque (${p.embarque})` }); if (p.estNeg || p.farolEst === '🔴') { if (total < 5000) al.push({ t: 'vermelho', m: `estoque negativo: mínimo de R$ 5.000,00 neste item (faltam ${brl(5000 - total)})` }); else al.push({ t: 'azul', m: 'estoque negativo: item atinge o mínimo de R$ 5.000,00' }); } if (p.val) al.push({ t: 'amarelo', m: `estoque com validade de ${p.val.meses} meses (${dt(p.val.validade)})` }); } return { ...it, k, p, preco, total, unid: p?.unidCaixa ? (it.qtd || 0) * p.unidCaixa : null, al }; });
  const total = r2(itens.reduce((a, i) => a + i.total, 0));
  const gerais = [];
  if (itens.length && total < 40000) gerais.push({ t: 'vermelho', m: `Total ${brl(total)} abaixo do pedido mínimo de R$ 40.000,00: consultar a diretoria antes (faltam ${brl(40000 - total)}).` });
  if (itens.length && total >= 40000) gerais.push({ t: 'verde', m: `Total atinge o pedido mínimo de R$ 40.000,00.` });
  const dias = diasCondicao(S.condicao), min = Number(S.prazoMin) || 0;
  if (S.condicao && min && dias.length) { const medio = dias.reduce((a, b) => a + b, 0) / dias.length; if (dias[0] < min || medio < min) gerais.push({ t: 'vermelho', m: `Condição ${S.condicao} (1ª parcela ${dias[0]} dias, prazo médio ${medio.toFixed(0)} dias) abaixo do mínimo informado de ${min} dias: sujeito à aprovação.` }); }
  else if (S.condicao && !min) gerais.push({ t: 'azul', m: 'A planilha diz que prazos abaixo do mínimo da condição precisam de aprovação, mas não informa qual é o mínimo. Preencha o campo "Prazo mínimo" se souber.' });
  return { S, itens, total, gerais, caixas: itens.reduce((a, i) => a + (i.qtd || 0), 0), unidades: itens.reduce((a, i) => a + (i.unid || 0), 0) };
}
function htmlSimKpis(A) {
  return `${kpi('🧾 Total da simulação', brl(A.total), `${barraPct(A.total / 40000 * 100, A.total >= 40000 ? COR.verde : COR.laranja)}${pctAbs(Math.min(999, A.total / 40000 * 100), 0)} do mínimo de R$ 40.000`, A.total >= 40000 ? '' : 'amarelo')}
    ${kpi('📦 Caixas', nfmt(A.caixas), `${A.itens.length} item(ns)`, 'azul')}
    ${kpi('💊 Unidades', nfmt(A.unidades), 'caixas × unidades por caixa', 'azul')}
    ${kpi('🚦 Regras', A.itens.reduce((a, i) => a + i.al.filter(x => x.t !== 'azul').length, 0) + A.gerais.filter(g => g.t === 'vermelho').length + ' alerta(s)', 'mínimo, embarque, estoque negativo, prazo', A.gerais.some(g => g.t === 'vermelho') ? 'vermelho' : '')}`;
}
function htmlSimGerais(A) { return A.gerais.map(g => `<div class="aviso ${g.t}">${esc(g.m)}</div>`).join(''); }
function atualizarSim() {
  const A = analisarSim();
  A.itens.forEach(i => { const t = $('#simT' + i.k); if (t) t.textContent = brl(i.total); const u = $('#simU' + i.k); if (u) u.textContent = nfmt(i.unid); const a = $('#simA' + i.k); if (a) a.innerHTML = htmlSimAl(i); });
  $('#simKpis').innerHTML = htmlSimKpis(A); $('#simGerais').innerHTML = htmlSimGerais(A); $('#simFoot').innerHTML = `<td colspan="2">Total</td><td class="n">${nfmt(A.caixas)}</td><td class="n">${nfmt(A.unidades)}</td><td></td><td class="n">${brl(A.total)}</td><td colspan="3"></td>`;
}
const htmlSimAl = (i) => i.al.map(a => `<div class="tag ${a.t}" style="white-space:normal;margin:2px 0">${esc(a.m)}</div>`).join('');
function dSimulador() {
  if (!PROD.produtos.length) return precisaPol();
  const A = analisarSim(); const P = bi().prods;
  return `<div class="aviso amarelo" style="margin-bottom:14px">⚖️ <div>Simulação para conversa com o comprador. <b>Calcular não significa aprovar</b>: preço, prazo e mínimo dependem da aprovação da Hipolabor.</div></div>
  <div class="card pad"><div class="linha-campos">
    <label class="campo" style="grid-column:span 2">Adicionar medicamento<input class="inp" id="simAdd" list="dlSim" placeholder="🔎 Código ou nome e escolha na lista" /></label>
    <label class="campo">Condição de pagamento<input class="inp" id="simCond" data-sim="condicao" value="${esc(A.S.condicao)}" placeholder="ex.: 30/40/50/60/70" /></label>
    <label class="campo">Prazo mínimo da condição (dias)<input class="inp" id="simMin" data-sim="prazoMin" type="number" min="0" value="${esc(A.S.prazoMin)}" placeholder="se souber" /></label>
  </div><datalist id="dlSim">${P.map(x => `<option value="${x.codigo} · ${esc(x.nome)} · ${esc(x.apresentacao)}">${brl(x.preco)} · emb. ${x.embarque || '-'}${x.estNeg ? ' · SEM SALDO' : ''}</option>`).join('')}</datalist></div>
  <div class="grade g4" style="margin-top:16px" id="simKpis">${htmlSimKpis(A)}</div>
  <div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Produto</th><th class="n">Embarque</th><th class="n">Caixas</th><th class="n">Unidades</th><th class="n">Prior. cx</th><th class="n">Total</th><th class="n">Estoque</th><th>Alertas</th><th></th></tr></thead><tbody>
  ${A.itens.map(i => `<tr><td><b>${esc(i.p?.nome || i.codigo)}</b><div class="mini">${esc(i.p?.apresentacao || '')} · ${esc(i.codigo)}</div></td><td class="n">${i.p?.embarque || '—'}</td><td class="n" style="width:110px"><input class="inp peq num" type="number" min="0" step="1" data-simq="${i.k}" value="${i.qtd}" /></td><td class="n" id="simU${i.k}">${nfmt(i.unid)}</td><td class="n">${brl(i.preco)}</td><td class="n forte" id="simT${i.k}">${brl(i.total)}</td><td class="n">${i.p?.estoque != null ? nfmt(i.p.estoque) + ' ' + (i.p.farolEst || '') : '—'}</td><td id="simA${i.k}">${htmlSimAl(i)}</td><td><button class="btn link peq" data-a="simRem" data-k="${i.k}">✕</button></td></tr>`).join('') || '<tr><td colspan="9" class="vazio">Adicione medicamentos para simular.</td></tr>'}
  </tbody><tfoot><tr id="simFoot"><td colspan="2">Total</td><td class="n">${nfmt(A.caixas)}</td><td class="n">${nfmt(A.unidades)}</td><td></td><td class="n">${brl(A.total)}</td><td colspan="3"></td></tr></tfoot></table></div></div>
  <div class="pilha" style="margin-top:14px" id="simGerais">${htmlSimGerais(A)}</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="btn prim" data-a="simParaPedido" ${A.itens.length ? '' : 'disabled'}>📝 Levar para "Montar pedido"</button><button class="btn" data-a="expRel" data-r="simulacao" data-fmt="xlsx" ${A.itens.length ? '' : 'disabled'}>⬇️ Excel</button><button class="btn" data-a="expRel" data-r="simulacao" data-fmt="pdf" ${A.itens.length ? '' : 'disabled'}>🖨️ PDF</button><button class="btn perigo" data-a="simLimpar" ${A.itens.length ? '' : 'disabled'}>Limpar simulação</button></div>`;
}

/* ================== ESTOQUE & PENDÊNCIAS ================== */
function dEstoque() {
  if (!REL) return precisaRel();
  const E = REL.estoque || [];
  const neg = E.filter(e => e.total < 0 || e.farol === '🔴').sort((a, b) => a.total - b.total);
  const pend = REL.pendentes || [];
  const porCli = {}; (REL.faturamento || []).forEach(f => { porCli[f.cliente] = (porCli[f.cliente] || 0) + (f.valor || 0); });
  const cli = Object.entries(porCli).sort((a, b) => b[1] - a[1]);
  return `<div class="grade g4">
    ${kpi('⏳ Pendente acumulado', brl0(REL.resumo?.pedpendAcumulado), `${pend.length} itens pendentes · do mês ${brl0(REL.resumo?.pedpendMensal)}`, 'amarelo')}
    ${kpi('🔴 Itens sem saldo', neg.length, `${brl0(pend.filter(p => p.estoque < 0).reduce((a, p) => a + p.valor, 0))} pendentes nesses itens`, 'vermelho')}
    ${kpi('⏳ Validade ≤ 13 meses', (REL.validade || []).length, 'produtos no estoque liberado', 'amarelo')}
    ${kpi('🧾 Faturado no mês', brl0((REL.faturamento || []).reduce((a, f) => a + (f.valor || 0), 0)), `${(REL.faturamento || []).length} linhas · ${cli.length} clientes · ${new Set((REL.faturamento || []).map(f => f.nf)).size} NFs`, 'azul')}
  </div>
  ${(REL.analisePendencias || []).length ? `<div class="pilha" style="margin-top:14px">${REL.analisePendencias.map(a => `<div class="aviso vermelho">📌 <div>Pedido <b>${esc(a.pedido)}</b> (${dt(a.data)}) · ${esc(a.cliente)} · ${esc(a.produto)} · ${nfmt(a.qtd)} un. · ${brl(a.total)} → <b>${esc(a.acao)}</b> · ${esc(a.status)} · liberação ${dt(a.liberacao)}</div></div>`).join('')}</div>` : ''}
  <div class="card" style="margin-top:16px"><div class="cab-sec" style="padding:14px 16px 0"><h3 style="margin:0">⏳ Pedidos pendentes</h3><div class="acoes"><button class="btn peq" data-a="expRel" data-r="pendentes" data-fmt="xlsx">⬇️ Excel</button></div></div>${tabelaOrd('tPend', relatorioDef('pendentes').cols, pend, { ordem: { k: 'valor', d: 'desc' } })}</div>
  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>🔴 Produtos sem saldo (estoque negativo ou zerado)</h3>${tabelaOrd('tNeg', [{ k: 'produto', t: 'Produto', f: r => `<b>${esc(r.produto)}</b><div class="mini">${esc(r.codigo)} · ${esc(r.linha)}</div>` }, { k: 'total', t: 'Saldo', n: 1, f: r => `<span style="color:${COR.vermelho}">${nfmt(r.total)}</span>` }, { k: 'quarentena', t: 'Quarentena', n: 1, f: r => nfmt(r.quarentena) }, { k: 'prevProducao', t: 'Prev. produção', f: r => dt(r.prevProducao) }], neg, { limite: 15 })}<div class="mini">🟡 no relatório = a quarentena pode suprir se for liberada.</div></div>
    <div class="card pad"><h3>⏳ Validade baixa (≤ 13 meses)</h3>${tabelaOrd('tVal', [{ k: 'produto', t: 'Produto', f: r => `<b>${esc(r.produto)}</b><div class="mini">${esc(r.codigo)} · ${esc(r.linha)}</div>` }, { k: 'total', t: 'Qtd', n: 1, f: r => nfmt(r.total) }, { k: 'validade', t: 'Validade', f: r => dt(r.validade) }, { k: 'meses', t: 'Meses', n: 1 }], REL.validade || [], { ordem: { k: 'meses', d: 'asc' } })}<div class="mini">Girar esses itens primeiro e confirmar a validade mínima aceita pelo cliente.</div></div>
    ${cli.length ? `<div class="card pad"><h3>🧾 Faturamento de ${esc(REL.mes)} por cliente</h3>${graf('gFatCli', { type: 'bar', data: { labels: cli.map(c => c[0].split(' ').slice(0, 3).join(' ')), datasets: [{ label: 'Faturado', data: cli.map(c => c[1]), backgroundColor: cli.map((c, i) => PALETA[i % PALETA.length]), borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => brl(c.parsed.x) } } }, scales: { x: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, y: { grid: { display: false } } } } }, 280)}</div>` : ''}
    ${(REL.baixaFrequencia || []).length ? `<div class="card pad"><h3>🐢 Estoque disponível com frequência de compra baixa</h3><table><thead><tr><th>Produto</th><th class="n">Estoque</th><th>Na política?</th></tr></thead><tbody>${REL.baixaFrequencia.map(b => { const c = bi().cod(b.produto); const p = c && prodPorCod(c); return `<tr><td>${p ? `<a href="#dashboard/negociacao/${p.codigo}">${esc(b.produto)}</a>` : esc(b.produto)}</td><td class="n">${nfmt(b.estoque)}</td><td>${p ? brl(p.preco) + '/cx' : '<span class="mini">não</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
  </div>
  <div class="card" style="margin-top:16px"><div class="cab-sec" style="padding:14px 16px 0"><h3 style="margin:0">🏭 Estoque liberado para venda (${E.length})</h3><div class="acoes"><button class="btn peq" data-a="expRel" data-r="estoque" data-fmt="xlsx">⬇️ Excel</button></div></div>${tabelaOrd('tEst', relatorioDef('estoque').cols, E, { limite: 20 })}</div>`;
}

/* ================== PESQUISA ================== */
UI.pq = UI.pq || { t: '', cat: '', fab: '', cls: '', cmed: '', radar: '' };
/* mesma lista na tela, no Excel e no PDF */
function pqLista(P, q) {
  return BUSCA.produtos(P.filter(p => (!q.cat || p.cat === q.cat) && (!q.fab || (p.fabricante || '(sem fabricante)') === q.fab) && (!q.cls || p.classe === q.cls) && (!q.cmed || p.cmedSit === q.cmed) && (!q.radar || p.radar === q.radar)), q.t, { texto: p => [p.nome, p.principio, p.concentracao, p.apresentacao, p.fabricante, p.referencia].join(' '), campo: 'pqT', base: P });
}
function dPesquisa() {
  if (!PROD.produtos.length) return precisaPol();
  const P = bi().prods, q = UI.pq;
  const lista = pqLista(P, q);
  const opt = (k, vals, rot) => `<label class="campo">${rot}<select class="inp" data-pq="${k}"><option value="">Todos</option>${vals.map(([v, t]) => `<option value="${esc(v)}" ${q[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const fabs = [...new Set(P.map(p => p.fabricante || '(sem fabricante)'))].sort();
  return `<div class="card pad"><div class="linha-campos">
    <label class="campo" style="grid-column:span 2">Pesquisar<input class="inp" id="pqT" data-pq="t" value="${esc(q.t)}" placeholder="🔎 Nome, código, princípio ativo, fabricante, concentração, apresentação…" /></label>
    ${opt('cat', [...new Set(P.map(p => p.cat))].map(c => [c, c]), 'Categoria')}${opt('fab', fabs.map(f => [f, f]), 'Fabricante (referência)')}${opt('cls', Object.entries(CLASSE).map(([k, v]) => [k, v[0]]), 'Classificação de preço')}${opt('cmed', Object.entries(SIT_CMED).map(([k, v]) => [k, v[0]]), 'Situação CMED')}${opt('radar', Object.entries(RADAR).map(([k, v]) => [k, v.ico + ' ' + v.nome]), 'Radar')}
  </div><div style="margin-top:10px;display:flex;gap:8px;align-items:center"><b>${lista.length}</b> resultado(s)<span style="margin-left:auto"></span><button class="btn peq" data-a="pqLimpar">Limpar filtros</button><button class="btn peq" data-a="expPesquisa" data-fmt="xlsx">⬇️ Excel</button><button class="btn peq" data-a="expPesquisa" data-fmt="pdf">🖨️ PDF</button></div></div>
  <div class="card" style="margin-top:16px">${tabelaOrd('tPq', [COLS_PRECO[0], COLS_PRECO[1], COLS_PRECO[2], { k: 'fabricante', t: 'Fabricante', f: r => esc(r.fabricante || '—') }, COLS_PRECO[3], COLS_PRECO[6], COLS_PRECO[7], COLS_PRECO[13], { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }, { k: 'radar', t: 'Radar', f: r => tag(RADAR[r.radar].ico + ' ' + RADAR[r.radar].nome, RADAR[r.radar].tag) }], lista, { clique: r => `data-a="irNegociar" data-id="${r.codigo}"` })}</div>`;
}

/* ================== RELATÓRIOS ================== */
function relatorioDef(id) {
  const P = () => bi().prods;
  const base = [COLS_PRECO[0], { k: 'nome', t: 'Produto', f: r => `<b>${esc(r.nome)}</b><div class="mini">${esc(r.apresentacao)}</div>`, x: r => r.nome + ' · ' + r.apresentacao }, COLS_PRECO[2]];
  const preco = [{ k: 'prioOut', t: 'Prior. out. (+10%)', n: 1, f: r => r.prioOut != null ? brl(r.prioOut) : '—' }, { k: 'preco', t: 'Prior. caixa', n: 1, f: r => brl(r.preco) }, { k: 'varPct', t: 'Variação %', n: 1, f: r => pctFmt(r.varPct), x: r => r.varPct != null ? r2(r.varPct) : '' }, { k: 'varRS', t: 'Variação R$', n: 1, f: r => r.varRS != null ? brl(r.varRS) : '—' }];
  const D_ = {
    reducao: { t: 'Produtos com redução', cols: [...base, ...preco, { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }, { k: 'fatParado', t: 'Clientes parados (R$)', n: 1, f: r => brl0(r.fatParado) }], rows: () => P().filter(p => p.classe === 'reducao').sort((a, b) => a.varPct - b.varPct) },
    aumento: { t: 'Produtos com aumento', cols: [...base, ...preco, { k: 'pctCmed', t: '% teto CMED', n: 1, f: r => pctAbs(r.pctCmed), x: r => r.pctCmed != null ? r2(r.pctCmed) : '' }, { k: 'fat6', t: 'Faturado 6m', n: 1, f: r => brl0(r.fat6) }], rows: () => P().filter(p => p.classe === 'aumento').sort((a, b) => b.varPct - a.varPct) },
    inclusao: { t: 'Produtos incluídos', cols: [...base, { k: 'preco', t: 'Prior. caixa', n: 1, f: r => brl(r.preco) }, { k: 'precoUn', t: 'Prior. unid.', n: 1, f: r => r.precoUn != null ? brl(r.precoUn) : '—' }, COLS_PRECO[10], { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }], rows: () => P().filter(p => p.classe === 'inclusao') },
    oportunidades: { t: 'Ranking de oportunidades', cols: [...base, { k: 'radar', t: 'Radar', f: r => tag(RADAR[r.radar].ico + ' ' + RADAR[r.radar].nome, RADAR[r.radar].tag), x: r => RADAR[r.radar].nome }, { k: 'score', t: 'Pontos', n: 1 }, { k: 'preco', t: 'Prior. caixa', n: 1, f: r => brl(r.preco) }, { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }, { k: 'crit', t: 'Critérios (fatos)', f: r => `<span class="mini">${esc(r.crit.map(c => c.t).join(' · '))}</span>`, x: r => r.crit.map(c => c.t).join(' | ') }], rows: () => P().filter(p => p.estoque > 0 || !REL).sort((a, b) => b.score - a.score || b.fatParado - a.fatParado) },
    precos: { t: 'Comparativo de preços', cols: COLS_PRECO, rows: () => P() },
    categorias: { t: 'Produtos por categoria', cols: [COLS_PRECO[2], COLS_PRECO[0], { k: 'nome', t: 'Produto', f: r => `<b>${esc(r.nome)}</b><div class="mini">${esc(r.apresentacao)}</div>`, x: r => r.nome + ' · ' + r.apresentacao }, COLS_PRECO[3], { k: 'preco', t: 'Prior. caixa', n: 1, f: r => brl(r.preco) }, { k: 'varPct', t: 'Variação', n: 1, f: r => pctFmt(r.varPct), x: r => r.varPct != null ? r2(r.varPct) : '' }, COLS_PRECO[13], { k: 'fat6', t: 'Faturado 6m', n: 1, f: r => brl0(r.fat6) }, { k: 'radar', t: 'Radar', f: r => RADAR[r.radar].ico + ' ' + RADAR[r.radar].nome, x: r => RADAR[r.radar].nome }], rows: () => P() },
    simulacao: { t: 'Simulação de pedido', cols: [{ k: 'codigo', t: 'Código' }, { k: 'nome', t: 'Produto', v: r => r.p?.nome, f: r => esc(r.p ? r.p.nome + ' · ' + r.p.apresentacao : r.codigo), x: r => r.p ? r.p.nome + ' · ' + r.p.apresentacao : r.codigo }, { k: 'qtd', t: 'Caixas', n: 1 }, { k: 'unid', t: 'Unidades', n: 1, f: r => nfmt(r.unid) }, { k: 'preco', t: 'Prior. caixa', n: 1, f: r => brl(r.preco) }, { k: 'total', t: 'Total', n: 1, f: r => brl(r.total) }, { k: 'al', t: 'Alertas', f: r => esc(r.al.map(a => a.m).join('; ')), x: r => r.al.map(a => a.m).join('; ') }], rows: () => { const A = analisarSim(); return [...A.itens, { codigo: 'TOTAL', p: null, qtd: A.caixas, unid: A.unidades, preco: null, total: A.total, al: A.gerais }]; } },
    reativar: { t: 'Clientes para reativar', cols: [{ k: 'cliente', t: 'Cliente' }, { k: 'produto', t: 'Produto' }, { k: 'fat', t: `Comprou (R$)`, n: 1, f: r => brl0(r.fat) }, { k: 'qtd', t: 'Qtd', n: 1 }, { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }], rows: () => (REL?.mapa || []).flatMap(m => m.itens.map(i => ({ ...i, cliente: m.cliente }))).sort((a, b) => b.fat - a.fat) },
    pendentes: { t: 'Pedidos pendentes', cols: [{ k: 'cliente', t: 'Cliente' }, { k: 'produto', t: 'Produto' }, { k: 'estoque', t: 'Estoque', n: 1, f: r => `<span style="color:${r.estoque < 0 ? COR.vermelho : 'inherit'}">${nfmt(r.estoque)}</span>`, x: r => r.estoque }, { k: 'dtPedido', t: 'Pedido em' }, { k: 'pendencia', t: 'Pendência', n: 1 }, { k: 'valor', t: 'Valor', n: 1, f: r => brl0(r.valor) }, { k: 'prevFat', t: 'Prev. fat.', f: r => dt(r.prevFat) }], rows: () => REL?.pendentes || [] },
    estoque: { t: 'Estoque liberado', cols: [{ k: 'linha', t: 'Linha' }, { k: 'produto', t: 'Produto' }, { k: 'codigo', t: 'Código' }, { k: 'liberado', t: 'Liberado', n: 1, f: r => nfmt(r.liberado) }, { k: 'pedidos', t: 'Em pedidos', n: 1, f: r => nfmt(r.pedidos) }, { k: 'total', t: 'Saldo', n: 1, f: r => `<span style="color:${r.total < 0 ? COR.vermelho : 'inherit'}">${nfmt(r.total)}</span>`, x: r => r.total }, { k: 'farol', t: 'Farol' }, { k: 'quarentena', t: 'Quarentena', n: 1, f: r => nfmt(r.quarentena) }, { k: 'prevProducao', t: 'Prev. produção', f: r => dt(r.prevProducao) }], rows: () => REL?.estoque || [] }
  };
  return D_[id];
}
const RELS = [['reducao', '📉 Produtos com redução'], ['aumento', '📈 Produtos com aumento'], ['inclusao', '✨ Produtos incluídos'], ['oportunidades', '🎯 Ranking de oportunidades'], ['precos', '💲 Comparativo de preços'], ['categorias', '📦 Produtos por categoria'], ['simulacao', '🧮 Simulação de pedido'], ['reativar', '🔁 Clientes para reativar'], ['pendentes', '⏳ Pedidos pendentes'], ['estoque', '🏭 Estoque liberado']];
function dRelatorios(id = 'reducao') {
  if (!PROD.produtos.length) return precisaPol();
  const R = relatorioDef(id) || relatorioDef('reducao'); const rows = R.rows();
  return `<div class="rel-grid">${RELS.map(([k, t]) => `<a class="rel-btn ${k === id ? 'on' : ''}" href="#dashboard/relatorios/${k}">${t}</a>`).join('')}</div>
  <div class="card" style="margin-top:16px"><div class="cab-sec" style="padding:14px 16px 0"><h3 style="margin:0">${esc(R.t)} <span class="mini">(${rows.length})</span></h3><div class="acoes"><button class="btn prim peq" data-a="expRel" data-r="${id}" data-fmt="xlsx">⬇️ Exportar Excel</button><button class="btn peq" data-a="expRel" data-r="${id}" data-fmt="pdf">🖨️ Exportar PDF</button></div></div>
  ${tabelaOrd('tRel_' + id, R.cols, rows)}</div><div class="mini" style="margin-top:8px">O PDF abre a janela de impressão: escolha "Salvar como PDF". Os arquivos ficam só no seu computador.</div>`;
}

/* ================== CONSULTOR COMERCIAL IA ================== */
function dConsultor() {
  const B = bi(), P = B.prods;
  const sec = (t, itens) => itens.length ? `<div class="card pad cons"><h3>${t}</h3><ul>${itens.map(([tipo, h]) => `<li>${fonteTag(tipo)} <span>${h}</span></li>`).join('')}</ul></div>` : '';
  const out = [];
  // 1. resumo da política
  if (P.length) {
    const cats = {}; P.forEach(p => cats[p.cat] = (cats[p.cat] || 0) + 1);
    const c = (k) => P.filter(p => p.classe === k);
    out.push(sec('📄 Resumo da política comercial', [
      ['fato', `Política <b>${esc(PROD.vigencia)}</b> com <b>${P.length} produtos</b>: ${Object.entries(cats).map(([k, v]) => `${v} ${esc(k.toLowerCase())}`).join(', ')}.`],
      ['fato', `${c('aumento').length} com aumento, ${c('reducao').length} com redução, ${c('inclusao').length} incluídos e ${c('sem').length} sem alteração.`],
      ['calc', `Preços: média de ${brl(P.reduce((a, p) => a + p.preco, 0) / P.length)} por caixa (de ${brl(Math.min(...P.map(p => p.preco)))} a ${brl(Math.max(...P.map(p => p.preco)))}).`],
      ['fato', `CMED: ${P.filter(p => p.cmedSit === 'dentro').length} dentro do teto, ${P.filter(p => p.cmedSit === 'acima').length} acima, ${P.filter(p => p.cmedSit === 'indisponivel').length} sem CMED numérica (${P.filter(p => p.cmedSit === 'indisponivel').map(p => esc(p.principio)).join(', ')}).`],
      ['fato', 'Regras da planilha: pedido mínimo R$ 40.000,00 (abaixo disso, consultar a diretoria); item com estoque negativo, mínimo R$ 5.000,00; preferir múltiplos da caixa de embarque; prazo abaixo do mínimo da condição precisa de aprovação.']
    ]));
    const muds = P.filter(p => p.varPct != null && Math.abs(p.varPct) > 0.05).sort((a, b) => a.varPct - b.varPct);
    out.push(sec('🔀 Principais mudanças em relação a outubro', [
      ['inf', `A coluna OUTUBRO + 10% bate exatamente com o prioritário de novembro em todos os itens sem marcação; as variações abaixo usam essa base (o prioritário equivalente de outubro).`],
      ...muds.map(p => ['calc', `<b>${esc(p.nome)}</b> (${esc(p.apresentacao)}): ${brl(p.prioOut)} → <b>${brl(p.preco)}</b> (${pctFmt(p.varPct)}).`]),
      ...c('inclusao').map(p => ['fato', `Incluído: <b>${esc(p.nome)}</b> (${esc(p.apresentacao)}) a ${brl(p.preco)}/cx.`])
    ]));
  }
  // 2. desempenho
  if (REL) {
    const R = REL.resumo || {}; const S = serieMeses(); const ult = S[S.length - 1]; const ant = ult && S.find(s => s.m === ult.m && s.y === ult.y - 1);
    const H = REL.historico; const fm = (H?.meses || []).map(m => [m, H.total?.meses?.[m]?.fat || 0]);
    const melhor = fm.slice().sort((a, b) => b[1] - a[1])[0];
    const rk = REL.rankingClientes || []; const tot = rk.reduce((a, c) => a + c.valor, 0);
    const sem = REL.semestral?.total;
    out.push(sec('📊 Desempenho comercial (relatório)', [
      ['fato', `${esc(REL.mes)}/${esc(REL.ano)}: faturado <b>${brl0(R.faturado)}</b> = ${pctAbs(R.pctObjetivo, 2)} do objetivo de ${brl0(R.objetivo)}.`],
      ['calc', `Faltaram ${brl0((R.objetivo || 0) - (R.faturado || 0))} para o objetivo do mês. Pedido implantado: ${brl0(R.pedidoImplantado)}; pendente acumulado: ${brl0(R.pedpendAcumulado)}.`],
      ...(ant ? [['calc', `Comparado com ${esc(ant.rot)} (${nfmt(ant.v)} mil), ${esc(ult.rot)} (${nfmt(ult.v)} mil) ficou ${pctFmt((ult.v / ant.v - 1) * 100)} (valores do gráfico do relatório, em milhares).`]] : []),
      ...(melhor ? [['fato', `Últimos ${fm.length} meses: total de ${brl0(fm.reduce((a, b) => a + b[1], 0))}; melhor mês ${esc(melhor[0].toLowerCase())} (${brl0(melhor[1])}).`]] : []),
      ...(rk.length >= 2 ? [['calc', `Concentração: ${esc(rk[0].cliente)} e ${esc(rk[1].cliente)} somam ${pctAbs((rk[0].valor + rk[1].valor) / tot * 100)} do ranking de clientes (6 meses).`]] : []),
      ...(sem ? [['fato', `Produtos Desafio: ${brl0(sem.fatAtual)} no semestre ${esc(REL.semestral.periodos?.[1] || '')} contra ${brl0(sem.fatAnt)} em ${esc(REL.semestral.periodos?.[0] || '')} (${pctAbs(sem.pctObj)}).`]] : []),
      ['fato', `${pctAbs(R.pctComEstoque, 2)} das vendas foram de itens com estoque disponível.`]
    ]));
  }
  // 3. atenção
  const atn = [];
  P.filter(p => p.classe === 'aumento').forEach(p => atn.push(['fato', `<b>${esc(p.nome)}</b>: aumento de ${pctFmt(p.varPct)}${p.fat6 ? `; vendeu ${brl0(p.fat6)} nos últimos 6 meses` : ''}${p.estNeg ? `; <b>sem saldo</b> em estoque (${nfmt(p.estoque)})` : ''}.`]));
  P.filter(p => p.val).forEach(p => atn.push(['fato', `<b>${esc(p.nome)}</b>: estoque com validade de ${p.val.meses} meses (até ${dt(p.val.validade)}).`]));
  if (REL) (REL.pendentes || []).filter(x => x.estoque < 0).sort((a, b) => b.valor - a.valor).slice(0, 6).forEach(x => atn.push(['fato', `Pendência de ${esc(x.cliente)} em <b>${esc(x.produto)}</b> (${brl0(x.valor)}) com estoque negativo (${nfmt(x.estoque)})${x.prevFat ? `; previsão ${dt(x.prevFat)}` : '; sem previsão de faturamento'}.`]));
  if (P.some(p => p.classe === 'aumento' && p.fat6)) atn.push(['rec', 'Avise os compradores dos itens com aumento antes da próxima compra; nos itens sem saldo, alinhe a previsão de produção antes de prometer prazo.']);
  out.push(sec('🟠 Produtos que merecem maior atenção', atn));
  // 4. oportunidades de negociação
  const opp = [];
  P.filter(p => p.classe === 'reducao').forEach(p => opp.push(['calc', `<b>${esc(p.nome)}</b> (${esc(p.apresentacao)}) caiu ${pctFmt(p.varPct)} para ${brl(p.preco)}${p.estoque > 0 ? `, com estoque (${nfmt(p.estoque)})` : p.estNeg ? ', mas está sem saldo' : ''}${p.mapa.length ? `; ${p.mapa.length} cliente(s) pararam de comprar` : ''}.`]));
  if (REL) { const reat = (REL.mapa || []).flatMap(m => m.itens.map(i => ({ ...i, cliente: m.cliente }))).sort((a, b) => b.fat - a.fat).slice(0, 8); reat.forEach(i => opp.push(['fato', `${esc(i.cliente.split(' ').slice(0, 3).join(' '))} comprou <b>${brl0(i.fat)}</b> de <b>${esc(i.produto)}</b> em ${esc(REL.periodoMapa)} e não comprou nos últimos 3 meses (estoque ${nfmt(i.estoque)}).`])); }
  out.push(sec('🔴 Oportunidades de negociação', opp));
  // 5. alertas
  const al = [];
  (PROD.avisos || []).filter(a => a.tipo !== 'regra').forEach(a => al.push(['fato', esc(a.msg)]));
  if (REL) { (REL.analisePendencias || []).forEach(a => al.push(['fato', `Pedido ${esc(a.pedido)} (${esc(a.cliente)}, ${esc(a.produto)}): ${esc(a.acao)} · ${esc(a.status)}.`])); (REL.avisos || []).forEach(a => al.push(['fato', esc(a)])); if (B.foraPolitica.length) al.push(['fato', `Produtos no estoque/relatório que não estão na política ${esc(PROD.vigencia)}: ${B.foraPolitica.map(e => esc(e.produto)).join(', ')}.`]); }
  out.push(sec('🚨 Alertas importantes', al));
  // 6. estratégias para visitas (por cliente)
  if (REL?.mapa?.length) {
    const est = REL.mapa.map(m => ({ c: m.cliente, tot: m.itens.reduce((a, i) => a + (i.fat || 0), 0), itens: m.itens.filter(i => i.estoque > 0).sort((a, b) => b.fat - a.fat).slice(0, 4), rk: (REL.rankingClientes || []).find(r => primeiroToken(r.cliente) === primeiroToken(m.cliente)) })).sort((a, b) => b.tot - a.tot).slice(0, 6);
    out.push(sec('🚗 Sugestões para as próximas visitas', est.map(e => ['rec', `<b>${esc(e.c.split(' ').slice(0, 4).join(' '))}</b>${e.rk ? ` (${brl0(e.rk.valor)} em 6 meses)` : ''}: retomar ${e.itens.map(i => { const p = prodPorCod(bi().cod(i.produto)); return `${esc(i.produto)} (${brl0(i.fat)}${p && p.classe !== 'sem' ? `, preço ${CLASSE[p.classe][0].toLowerCase()} ${pctFmt(p.varPct)}` : ''})`; }).join(', ')}.`])));
  }
  // 7. top 5
  const top = P.filter(p => p.estoque > 0).sort((a, b) => b.score - a.score || b.fatParado - a.fatParado).slice(0, 5);
  if (top.length) out.push(`<div class="card pad cons"><h3>🏅 5 produtos para priorizar na prospecção ${fonteTag('rec')}</h3><div class="mini" style="margin-bottom:8px">Critério ${fonteTag('calc')}: maior pontuação do radar entre produtos <b>com estoque disponível</b>. Pontos: Produto Desafio, clientes que pararam de comprar (e quanto compravam), queda contra o mesmo semestre do ano anterior, baixa frequência, preço sem aumento/redução e validade curta. Empate: maior valor de clientes parados.</div><ol class="top5">${top.map(p => `<li><b><a href="#dashboard/negociacao/${p.codigo}">${esc(p.nome)}</a></b> · ${esc(p.apresentacao)} · ${brl(p.preco)}/cx · <b>${p.score} pts</b><div class="mini">${p.crit.map(c => `${esc(c.t)} (+${c.p})`).join(' · ')}</div></li>`).join('')}</ol></div>`);
  return `<div class="aviso azul" style="margin-bottom:14px">🤖 <div>Análise automática feita <b>neste computador</b> a partir da planilha e do relatório (nenhum dado é enviado para fora). Cada frase indica se é ${fonteTag('fato')} (dado lido), ${fonteTag('calc')} (conta feita com os dados), ${fonteTag('inf')} (dedução com evidência) ou ${fonteTag('rec')} (sugestão). Redução de preço não indica margem: não há custos na planilha.</div></div>` + out.join('');
}

/* ================== IMPORTAR RELATÓRIO COMERCIAL ================== */
async function importarRelCom() {
  const [f] = await escolherArquivo('application/pdf,.pdf'); if (!f) return;
  carregando(true, 'Lendo o relatório comercial…');
  let R;
  try { const pags = await textoDoPdfComLargura(await f.arrayBuffer()); R = parseRelatorioComercial(pags); }
  catch (e) { carregando(false); console.error(e); return aviso('Não consegui ler o PDF: ' + (e.message || e), 6000); }
  carregando(false);
  if (!R.historico.itens.length && !R.estoque.length) return aviso('Este PDF não parece o relatório comercial da Hipolabor.', 6000);
  const lidos = [['Resumo do mês', R.resumo.faturado != null], ['Ranking de clientes', R.rankingClientes.length], ['Comparação semestral', R.semestral.itens.length], ['Avaliação do mês', R.avaliacaoMes.length], ['Mapa de vendas (clientes)', R.mapa.reduce((a, m) => a + m.itens.length, 0)], ['Pedidos pendentes', R.pendentes.length], ['Estoque liberado', R.estoque.length], ['Validade baixa', R.validade.length], ['Faturamento do mês', R.faturamento.length], ['Histórico 6 meses', R.historico.itens.length], ['Série mensal', R.serieMensal.length]];
  const m = modal(`<div class="m-topo">📄 Relatório comercial · ${esc(R.mes)}/${esc(R.ano)}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Representante</span>${esc(R.representante)}</div><div><span>Atualizado em</span>${dt(R.atualizadoEm)}</div><div><span>Faturado</span><b>${brl0(R.resumo.faturado)}</b></div><div><span>Objetivo</span>${brl0(R.resumo.objetivo)} (${pctAbs(R.resumo.pctObjetivo, 2)})</div></div>
    <div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px"><table><tbody>${lidos.map(([t, n]) => `<tr><td>${t}</td><td class="n">${n === true ? '✓' : n ? n + ' linhas' : '<span style="color:var(--vermelho)">não encontrado</span>'}</td></tr>`).join('')}</tbody></table></div>
    ${R.avisos.length ? `<div class="aviso vermelho"><div>${R.avisos.map(esc).join('<br>')}</div></div>` : '<div class="aviso verde">✓ Conferência automática: somas do histórico, faturamento e pendências batem com os totais do relatório.</div>'}
    ${REL ? `<div class="mini">Substitui o relatório atual (${esc(REL.mes)}/${esc(REL.ano)}, atualizado em ${dt(REL.atualizadoEm)}).</div>` : ''}</div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="okRel">Usar este relatório</button></div>`);
  $('#okRel', m).onclick = () => { REL = { ...R, arquivo: f.name, importadoEm: new Date().toISOString() }; invalidarBI(); if (salvarRel()) { fecharModal(); aviso('Relatório comercial carregado ✓'); if (!location.hash.startsWith('#dashboard')) location.hash = 'dashboard/exec'; else render(); } };
}
async function textoDoPdfComLargura(buf) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0 }).promise;
  const pags = [];
  for (let n = 1; n <= doc.numPages; n++) { const pg = await doc.getPage(n); const tc = await pg.getTextContent(); pags.push(tc.items.map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width, s: i.str }))); }
  return pags;
}

/* ================== AÇÕES DO DASHBOARD ================== */
Object.assign(ACOES, {
  importarRelCom: () => importarRelCom(),
  ordenar: (b) => { const o = UI.ord[b.dataset.t]; UI.ord[b.dataset.t] = { k: b.dataset.k, d: o && o.k === b.dataset.k && o.d === 'asc' ? 'desc' : 'asc' }; render(); },
  verTudo: (b) => { UI['tudo_' + b.dataset.t] = true; render(); },
  irNegociar: (b) => { location.hash = 'dashboard/negociacao/' + b.dataset.id; },
  radarFiltro: (b, e) => { e.preventDefault(); UI.fRadar = b.dataset.v; location.hash = 'dashboard/radar'; },
  simAdd: (b) => { const S = simItens(); const p = prodPorCod(b.dataset.id); if (!p) return; const ex = S.itens.find(i => i.codigo === p.codigo); if (ex) ex.qtd += p.embarque || 1; else S.itens.push({ codigo: p.codigo, qtd: p.embarque || 1 }); salvar(); aviso(`${p.nome} no simulador ✓`); location.hash = 'dashboard/simulador'; },
  simRem: (b) => { simItens().itens.splice(Number(b.dataset.k), 1); salvar(); render(); },
  simLimpar: async () => { if (!await confirmar('Limpar a simulação?', 'Limpar', true)) return; D.sim = { itens: [], condicao: '', prazoMin: '' }; salvar(); render(); },
  simParaPedido: () => { const S = simItens(); const o = { id: uid(), clienteId: '', condicao: S.condicao || '', obs: '', itens: S.itens.map(i => { const p = prodPorCod(i.codigo); return { codigo: i.codigo, descricao: p ? nomeProduto(p) : '', qtd: i.qtd, preco: p ? p.preco : 0, prevFat: '' }; }), criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString() }; D.rascunhos.unshift(o); salvar(); aviso('Simulação levada para "Montar pedido" ✓ escolha o cliente.'); location.hash = 'montar/' + o.id; },
  copiarNeg: async (b) => { const ok = await copiar(textoNegociacao(prodPorCod(b.dataset.id))); aviso(ok ? 'Resumo copiado ✓' : 'Não consegui copiar.'); },
  pqLimpar: () => { UI.pq = { t: '', cat: '', fab: '', cls: '', cmed: '', radar: '' }; render(); },
  expPesquisa: (b) => { const P = bi().prods, q = UI.pq; const rows = pqLista(P, q); if (b.dataset.fmt === 'pdf') imprimirTabela('Pesquisa de produtos', COLS_PRECO.slice(0, 8), rows, PROD.vigencia); else exportarExcel(`pesquisa-produtos-${hoje()}`, COLS_PRECO, rows); },
  expRel: (b) => { const R = relatorioDef(b.dataset.r); if (!R) return; const rows = R.rows(); if (!rows.length) return aviso('Nada para exportar.'); if (b.dataset.fmt === 'pdf') imprimirTabela(R.t, R.cols, rows, `Política ${PROD.vigencia}${REL ? ' · relatório ' + REL.mes + '/' + REL.ano : ''}`); else exportarExcel(`${R.t}-${hoje()}`, R.cols, rows); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.pq != null) { UI.pq[t.dataset.pq] = t.value; render(); return; }
  if (t.dataset.sim) { simItens()[t.dataset.sim] = t.value; salvarDepois(); atualizarSim(); return; }
  if (t.dataset.simq != null) { const S = simItens(); S.itens[Number(t.dataset.simq)].qtd = Math.max(0, Math.round(Number(t.value) || 0)); salvarDepois(); atualizarSim(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'negBusca') { const c = (t.value.match(/^\s*(\d{5,})/) || [])[1]; if (c && prodPorCod(c)) location.hash = 'dashboard/negociacao/' + c; else if (t.value.trim()) aviso('Escolha um medicamento da lista.'); }
  if (t.id === 'simAdd') { const c = (t.value.match(/^\s*(\d{5,})/) || [])[1]; const p = c && prodPorCod(c); if (!p) { if (t.value.trim()) aviso('Escolha um medicamento da lista.'); return; } const S = simItens(); const ex = S.itens.find(i => i.codigo === p.codigo); if (ex) ex.qtd += p.embarque || 1; else S.itens.push({ codigo: p.codigo, qtd: p.embarque || 1 }); salvar(); render(); }
  if (t.dataset.simq != null || t.dataset.sim) salvar();
});

/* ================== BOTÃO SALVAR ==================
   Grava tudo (pedidos, NFs, comissões, clientes, política, relatório e PDFs) num arquivo .json no computador.
   1º clique: escolhe onde salvar. Próximos: regrava o mesmo arquivo direto (Chrome/Edge).
   Sem suporte do navegador: baixa o arquivo. */
const CFG = {
  _db: null,
  abrir() { if (this._db) return Promise.resolve(this._db); return new Promise((res, rej) => { const r = indexedDB.open('hipolabor_cfg', 1); r.onupgradeneeded = () => r.result.createObjectStore('cfg'); r.onsuccess = () => { this._db = r.result; res(this._db); }; r.onerror = () => rej(r.error); }); },
  async get(k) { const db = await this.abrir(); return new Promise((res, rej) => { const q = db.transaction('cfg').objectStore('cfg').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async set(k, v) { const db = await this.abrir(); return new Promise((res, rej) => { const t = db.transaction('cfg', 'readwrite'); t.objectStore('cfg').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); },
  async del(k) { const db = await this.abrir(); return new Promise((res) => { const t = db.transaction('cfg', 'readwrite'); t.objectStore('cfg').delete(k); t.oncomplete = () => res(); t.onerror = () => res(); }); }
};
let _salvando = false;
const _salvarLocal = salvar;
salvar = function () { D.config.alteradoEm = new Date().toISOString(); const ok = _salvarLocal(); atualizarBotaoSalvar(); return ok; };
const pendenteArquivo = () => !!D.config.alteradoEm && (!D.config.ultimoBackup || D.config.alteradoEm > D.config.ultimoBackup);
/* 17/12/2026: com comPdfs = false vão só os PDFs que ainda não chegaram à pasta do sistema */
async function montarBackup(comPdfs = true) {
  const pdfs = {}; const todos = await (comPdfs ? ARQ.todos() : ARQ.foraDaPasta());
  for (const [k, b] of Object.entries(todos)) pdfs[k] = await blobParaDataURL(b);
  return { app: 'hipolabor-v2-backup', versao: 1, exportadoEm: D.config.ultimoBackup, dados: D, produtos: PROD, relcom: REL, pdfs, estoque: window.HIPO_ESTOQUE ? HIPO_ESTOQUE.paraBackup() : undefined };
}
async function salvarTudo(trocar = false) {
  if (_salvando) return; _salvando = true; atualizarBotaoSalvar();
  try {
    _salvarLocal(); salvarProdutos(); salvarRel();
    const agora = new Date(Date.now() + 1).toISOString();
    const antes = D.config.ultimoBackup; D.config.ultimoBackup = agora;
    const json = JSON.stringify(await montarBackup(false));
    let nome = null;
    if (window.showSaveFilePicker) {
      let h = trocar ? null : await CFG.get('arquivoSalvar').catch(() => null);
      try {
        if (h && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') h = null;
        /* 21/12/2026: o botão gravava em hipolabor/hipolabor-dados.json, ao lado do hipolabor_dados.json da sincronização —
           dois arquivos com os mesmos dados, fácil de confundir. Agora grava em hipolabor/backups/hipolabor-salvo-pelo-botao.json. */
        if (h && h.name === 'hipolabor-dados.json') h = null;
        if (h) { try { await h.getFile(); } catch { h = null; } } // arquivo movido/apagado: pergunta onde salvar
        // sem arquivo escolhido: usa a pasta dos sistemas (escolhida uma vez) → hipolabor/backups/hipolabor-salvo-pelo-botao.json
        if (!h && !trocar && window.SCHIBELGS_PASTA) {
          try { const raiz = await window.SCHIBELGS_PASTA.obter(); if (raiz && await window.SCHIBELGS_PASTA.permissao(raiz, true)) { h = await (await (await raiz.getDirectoryHandle('hipolabor', { create: true })).getDirectoryHandle('backups', { create: true })).getFileHandle('hipolabor-salvo-pelo-botao.json', { create: true }); await CFG.set('arquivoSalvar', h).catch(() => {}); } } catch (e) { console.warn(e); h = null; }
        }
        if (!h) { h = await window.showSaveFilePicker({ suggestedName: 'hipolabor-salvo-pelo-botao.json', types: [{ description: 'Dados do sistema Hipolabor', accept: { 'application/json': ['.json'] } }] }); await CFG.set('arquivoSalvar', h).catch(() => {}); }
        const w = await h.createWritable(); await w.write(new Blob([json], { type: 'application/json' })); await w.close();
        nome = h.name;
      } catch (e) {
        if (e && e.name === 'AbortError') { D.config.ultimoBackup = antes; aviso('Salvamento cancelado.'); return; }
        console.warn('Gravação direta falhou, baixando o arquivo.', e);
      }
    }
    if (!nome) { nome = `hipolabor-dados-${hoje()}.json`; baixar(nome, new Blob([json], { type: 'application/json' })); }
    D.config.arquivoSalvar = nome; _salvarLocal();     aviso(`💾 Tudo salvo em ${nome} ✓`);
  } catch (e) { console.error(e); aviso('⚠️ Não consegui salvar: ' + (e.message || e), 6000); }
  finally { _salvando = false; atualizarBotaoSalvar(); if (/^#(painel|backup)?$/.test(location.hash) || location.hash === '#backup') render(); }
}
function atualizarBotaoSalvar() {
  const b = $('#btnSalvar'); if (!b) return;
  const ult = D.config.ultimoBackup ? new Date(D.config.ultimoBackup) : null;
  b.classList.toggle('pend', pendenteArquivo());
  b.disabled = _salvando;
  b.innerHTML = _salvando ? '⏳ Salvando…' : `💾 Salvar${pendenteArquivo() ? '<i class="ponto"></i>' : ''}`;
  b.title = (pendenteArquivo() ? 'Há alterações ainda não gravadas no arquivo. ' : '') + (ult ? `Último salvamento: ${ult.toLocaleString('pt-BR')}${D.config.arquivoSalvar ? ' em ' + D.config.arquivoSalvar : ''}` : 'Ainda não salvo em arquivo') + ' · atalho Ctrl+S';
  const s = $('#salvoEm'); if (s) s.textContent = ult ? `salvo ${ult.toDateString() === new Date().toDateString() ? 'às ' + ult.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'em ' + ult.toLocaleDateString('pt-BR')}` : 'não salvo em arquivo';
}
Object.assign(ACOES, {
  salvarTudo: () => salvarTudo(false),
  trocarArquivoSalvar: async () => { await CFG.del('arquivoSalvar'); salvarTudo(true); }
});
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); salvarTudo(false); } });

/* ================== MONTAR PEDIDO EM TABELA (todos os produtos na tela) ================== */
UI.cat = UI.cat || { b: '', g: '', sel: false };
function biMapa() { try { return (typeof bi === 'function' && REL) ? new Map(bi().prods.map(p => [p.codigo, p])) : null; } catch { return null; } }
function alertasLinha(p, it, bp) {
  const a = [];
  if (!it) return a;
  if (p.embarque && it.qtd % p.embarque) a.push(['🟠', `Não é múltiplo da caixa de embarque (${p.embarque})`]);
  if (bp && (bp.estNeg || bp.farolEst === '🔴') && it.qtd * it.preco < 5000) a.push(['🔴', 'Sem saldo em estoque: item precisa de no mínimo R$ 5.000,00']);
  if (it.preco < p.preco - 0.004) a.push(['🔻', `Preço abaixo da tabela (${brl(p.preco)})`]);
  if (bp && bp.val) a.push(['⏳', `Estoque com validade de ${bp.val.meses} meses`]);
  return a;
}
function htmlCatBody(o) {
  const BM = biMapa();
  const itens = new Map(o.itens.map(i => [String(i.codigo), i]));
  const lista = BUSCA.produtos(PROD.produtos.filter(p => (!UI.cat.g || p.grupo === UI.cat.g) && (!UI.cat.sel || itens.has(p.codigo))), UI.cat.b, { texto: p => [p.principio, p.concentracao, p.apresentacao, p.referencia, p.fabricante].join(' '), campo: 'catBusca', base: PROD.produtos, manter: true }); // manter: a lista é separada por grupo
  if (!lista.length) return `<tr><td colspan="10" class="vazio">${UI.cat.sel ? 'Nenhum produto selecionado ainda.' : 'Nenhum produto encontrado.'}</td></tr>`;
  let grupo = null; const out = [];
  for (const p of lista) {
    if (!UI.cat.g && p.grupo !== grupo) { grupo = p.grupo; out.push(`<tr class="cat-g"><td colspan="10">${esc(grupo || 'Outros')}</td></tr>`); }
    const it = itens.get(p.codigo), bp = BM && BM.get(p.codigo), al = alertasLinha(p, it, bp);
    const est = bp && bp.estoque != null ? `<span style="color:${bp.estoque < 0 ? 'var(--vermelho)' : 'inherit'}">${bp.estoque.toLocaleString('pt-BR')}</span>` : '<span class="mini">—</span>';
    out.push(`<tr class="cat-l ${it ? 'sel' : ''}" id="cl_${p.codigo}">
      <td class="mini">${esc(p.codigo)}</td>
      <td><b>${esc(p.concentracao && !semAcento(p.principio).replace(/\s/g, '').includes(semAcento(p.concentracao).replace(/\s/g, '')) ? p.principio + ' ' + p.concentracao : p.principio)}</b><div class="mini">${esc(p.apresentacao)}${p.referencia ? ' · ' + esc(p.referencia) : ''}</div></td>
      <td class="n">${p.embarque || '—'}</td>
      <td class="n"><b>${brl(p.preco)}</b>${p.marca ? `<div><span class="tag ${/AUM/.test(p.marca) ? 'vermelho' : /RED/.test(p.marca) ? 'verde' : 'azul'}" style="font-size:10px;padding:1px 6px">${esc(p.marca.toLowerCase())}</span></div>` : ''}</td>
      ${BM ? `<td class="n">${est}</td>` : ''}
      <td class="n" style="width:92px"><input class="inp peq num cat-q" type="number" min="0" step="1" data-cq="${p.codigo}" value="${it ? it.qtd : ''}" placeholder="0" /></td>
      <td class="n" style="width:112px"><input class="inp peq num" data-cp="${p.codigo}" value="${n2(it ? it.preco : p.preco)}" inputmode="decimal" ${it ? '' : 'disabled'} /></td>
      <td style="width:140px"><input class="inp peq" type="date" data-cf="${p.codigo}" value="${it?.prevFat || ''}" ${it ? '' : 'disabled'} title="Previsão de faturamento (opcional)" /></td>
      <td class="n forte" id="ct_${p.codigo}">${it ? brl(it.qtd * it.preco) : ''}</td>
      <td id="ca_${p.codigo}" class="cat-al">${al.map(([i, t]) => `<span title="${esc(t)}">${i}</span>`).join('')}</td></tr>`);
  }
  return out.join('');
}
function htmlCatResumo(o) {
  const tot = totalItens(o.itens), cx = o.itens.reduce((s, x) => s + (+x.qtd || 0), 0);
  const un = o.itens.reduce((s, x) => { const p = produto(x.codigo); return s + (p?.unidCaixa ? (+x.qtd || 0) * p.unidCaixa : 0); }, 0);
  const pct = Math.min(100, tot / (D.config.pedidoMinimo || 40000) * 100);
  return `<div class="cat-bar-info"><b>${o.itens.length}</b> ${o.itens.length === 1 ? 'item' : 'itens'} · <b>${nInt(cx)}</b> cx${un ? ` · ${nInt(un)} un.` : ''}<span class="cat-tot">${brl(tot)}</span>
    <div class="cat-min"><div class="barra"><i style="width:${pct}%;background:${tot >= (D.config.pedidoMinimo || 40000) ? 'var(--verde)' : '#F28C28'}"></i></div><span class="mini">${tot >= (D.config.pedidoMinimo || 40000) ? '✓ atinge o pedido mínimo' : `faltam ${brl((D.config.pedidoMinimo || 40000) - tot)} para o mínimo de ${brl(D.config.pedidoMinimo || 40000)}`}</span></div></div>
    <div class="cat-bar-acoes"><button class="btn" data-a="imprimir" data-id="${o.id}" ${o.itens.length ? '' : 'disabled'}>🖨️ Imprimir</button><button class="btn" data-a="copiarTexto" data-id="${o.id}" ${o.itens.length ? '' : 'disabled'}>📋 Copiar</button><button class="btn prim" data-a="registrarPedido" data-id="${o.id}" ${o.itens.length ? '' : 'disabled'}>✓ Registrar como pedido</button></div>`;
}
function vMontarTabela(o) {
  const conds = [...new Set(D.pedidos.map(p => p.condicao).filter(Boolean))];
  const clientes = [...D.clientes].sort((a, b) => (a.nome || a.abrev).localeCompare(b.nome || b.abrev));
  const grupos = [...new Set(PROD.produtos.map(p => p.grupo).filter(Boolean))];
  const fora = o.itens.filter(i => !produto(i.codigo));
  const temEst = !!biMapa();
  return `
  <div class="cab-sec"><a class="btn peq" href="#montar">← Pedidos em montagem</a><h2>Montar pedido</h2><span class="sub">✓ salvo automaticamente${PROD.vigencia ? ` · política ${esc(PROD.vigencia)}` : ''}</span>
    <div class="acoes"><button class="btn perigo peq" data-a="excluirRascunho" data-id="${o.id}">Excluir</button></div></div>
  <div class="card pad"><div class="linha-campos">
    <label class="campo" style="grid-column:span 2">Cliente<select class="inp" data-edc="clienteId"><option value="">— escolha —</option>${clientes.map(c => `<option value="${c.id}" ${c.id === o.clienteId ? 'selected' : ''}>${esc(c.nome || c.abrev)}${c.cidade ? ' · ' + esc(c.cidade) + '/' + esc(c.uf) : ''}</option>`).join('')}<option value="__novo">＋ Cadastrar novo cliente…</option></select></label>
    <label class="campo">Condição de pagamento<input class="inp" id="edCond" data-edc="condicao" list="dlCond" value="${esc(o.condicao || '')}" placeholder="30/40/50/60/70" /></label>
    <label class="campo" style="grid-column:span 2">Observações<input class="inp" id="edObs" data-edc="obs" value="${esc(o.obs || '')}" placeholder="ex.: cliente não aceita validade inferior a 12 meses" /></label>
  </div><datalist id="dlCond">${conds.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
  ${!PROD.produtos.length ? '<div class="aviso azul" style="margin-top:14px">💊 Importe a política comercial em <a href="#produtos">Produtos</a> para ver a tabela de produtos.</div>' : `
  <div class="card" style="margin-top:14px">
    <div class="cat-filtros"><input class="inp" id="catBusca" data-catb="1" placeholder="🔎 Filtrar por nome, código, apresentação…" value="${esc(UI.cat.b)}" />
      <div class="filtros"><button class="f ${!UI.cat.g ? 'on' : ''}" data-a="catFiltro" data-k="g" data-v="">Todos</button>${grupos.map(g => `<button class="f ${UI.cat.g === g ? 'on' : ''}" data-a="catFiltro" data-k="g" data-v="${esc(g)}">${esc(g)}</button>`).join('')}<button class="f ${UI.cat.sel ? 'on' : ''}" data-a="catFiltro" data-k="sel" data-v="${UI.cat.sel ? '' : '1'}">✓ Só selecionados (${o.itens.length})</button>${o.itens.length ? `<button class="f" data-a="catLimpar" data-id="${o.id}">Zerar quantidades</button>` : ''}</div></div>
    <div class="cat-box"><table class="cat-tab"><thead><tr><th>Código</th><th>Produto</th><th class="n">Emb.</th><th class="n">Preço cx</th>${temEst ? '<th class="n">Estoque</th>' : ''}<th class="n">Qtd (cx)</th><th class="n">Preço</th><th>Prev. fat.</th><th class="n">Total</th><th></th></tr></thead>
    <tbody id="catBody">${htmlCatBody(o)}</tbody></table></div>
    <div class="mini" style="padding:8px 14px">Digite a quantidade e aperte <b>Enter</b> para ir ao próximo produto. Para tirar um item, apague a quantidade ou coloque 0. 🟠 caixa de embarque · 🔴 sem saldo (mínimo R$ 5 mil) · 🔻 abaixo da tabela · ⏳ validade curta (passe o mouse para ver).</div>
  </div>`}
  ${fora.length ? `<div class="card pad" style="margin-top:14px"><h3>Itens fora da política atual</h3><table><tbody>${fora.map(it => { const k = o.itens.indexOf(it); return `<tr><td>${esc(it.codigo)}</td><td>${esc(it.descricao)}</td><td class="n">${nInt(it.qtd)} cx</td><td class="n">${brl(it.preco)}</td><td class="n">${brl(it.qtd * it.preco)}</td><td><button class="btn link peq" data-a="removerItem" data-k="${k}" data-id="${o.id}" data-tipo="rascunho">✕</button></td></tr>`; }).join('')}</tbody></table></div>` : ''}
  <div class="pilha" id="edAl" style="margin-top:14px">${htmlAlertasEditor(o)}</div>
  <div class="cat-bar" id="catResumo">${htmlCatResumo(o)}</div>`;
}
function atualizarLinhaCat(o, cod) {
  const p = produto(cod); if (!p) return;
  const it = o.itens.find(i => String(i.codigo) === String(cod)); const bp = biMapa()?.get(String(cod));
  const tr = $('#cl_' + cod); if (tr) tr.classList.toggle('sel', !!it);
  const pi = $(`[data-cp="${cod}"]`), fi = $(`[data-cf="${cod}"]`);
  if (pi) { pi.disabled = !it; if (!it) pi.value = n2(p.preco); }
  if (fi) { fi.disabled = !it; if (!it) fi.value = ''; }
  const t = $('#ct_' + cod); if (t) t.textContent = it ? brl(it.qtd * it.preco) : '';
  const a = $('#ca_' + cod); if (a) a.innerHTML = alertasLinha(p, it, bp).map(([i, x]) => `<span title="${esc(x)}">${i}</span>`).join('');
  $('#catResumo').innerHTML = htmlCatResumo(o); $('#edAl').innerHTML = htmlAlertasEditor(o);
  const bs = document.querySelector('[data-a="catFiltro"][data-k="sel"]'); if (bs) bs.textContent = `✓ Só selecionados (${o.itens.length})`;
}
const _vEditorLista = vEditor;
vEditor = function (id, tipo) { if (tipo === 'rascunho') { const o = objEditor(id, tipo); if (o) return vMontarTabela(o); } return _vEditorLista(id, tipo); };
Object.assign(ACOES, {
  catFiltro: (b) => { UI.cat[b.dataset.k] = b.dataset.k === 'sel' ? !!b.dataset.v : b.dataset.v; render(); },
  catLimpar: async (b) => { if (!await confirmar('Zerar todas as quantidades deste pedido?', 'Zerar', true)) return; const o = objEditor(b.dataset.id, 'rascunho'); o.itens = []; o.atualizadoEm = new Date().toISOString(); salvar(); render(); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.catb) { UI.cat.b = t.value; const ed = editorAtual(); if (ed?.o) $('#catBody').innerHTML = htmlCatBody(ed.o); return; }
  if (t.dataset.cq == null && t.dataset.cp == null && t.dataset.cf == null) return;
  const ed = editorAtual(); if (!ed?.o || ed.tipo !== 'rascunho') return;
  const o = ed.o, cod = t.dataset.cq || t.dataset.cp || t.dataset.cf, p = produto(cod);
  let it = o.itens.find(i => String(i.codigo) === String(cod));
  if (t.dataset.cq != null) {
    const q = Math.max(0, Math.round(Number(t.value) || 0));
    if (q > 0) { if (it) it.qtd = q; else { const pi = $(`[data-cp="${cod}"]`); it = { codigo: p.codigo, descricao: nomeProduto(p), qtd: q, preco: p.preco, prevFat: '' }; if (pi && !pi.disabled) it.preco = numIn(pi.value) || p.preco; o.itens.push(it); o.itens.sort((a, b) => PROD.produtos.findIndex(x => x.codigo === String(a.codigo)) - PROD.produtos.findIndex(x => x.codigo === String(b.codigo))); } }
    else if (it) o.itens = o.itens.filter(i => i !== it);
  } else if (it && t.dataset.cp != null) it.preco = numIn(t.value);
  else if (it && t.dataset.cf != null) it.prevFat = t.value;
  o.atualizadoEm = new Date().toISOString(); atualizarLinhaCat(o, cod); salvarDepois();
});
document.addEventListener('change', (e) => { const t = e.target; if (t.dataset.cp != null && !t.disabled) t.value = n2(numIn(t.value)); });
document.addEventListener('keydown', (e) => {
  const t = e.target; if (!t.classList?.contains('cat-q') || (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  e.preventDefault(); const qs = $$('.cat-q'); const i = qs.indexOf(t); const n = qs[i + (e.key === 'ArrowUp' ? -1 : 1)];
  if (n) { n.focus(); n.select(); n.scrollIntoView({ block: 'nearest' }); }
});

/* =====================================================================
   ARRASTAR E SOLTAR ANEXOS (Hipolabor)
   Solte o arquivo em qualquer lugar da tela, ou em cima de um botão de importar.
   PDF de pedido · PDF do relatório comercial · política (.xlsx) · relatório de comissão (.xlsx) · clientes (.xlsx) · backup (.json)
   ===================================================================== */
let _arqSolto = null;
const _escolherBase = escolherArquivo;
escolherArquivo = function (accept, multiplo = false) {
  if (_arqSolto) { const fs = _arqSolto; _arqSolto = null; return Promise.resolve(multiplo ? fs : fs.slice(0, 1)); }
  return _escolherBase(accept, multiplo);
};
const ALVOS_SOLTAR = '[data-zona],[data-a="importarPdf"],[data-a="anexarPdf"],[data-a="importarPolitica"],[data-a="importarRelatorio"],[data-a="importarClientes"],[data-a="importarBackup"],[data-a="importarRelCom"]';
const ROT_ACAO = { importarPdf: 'PDF de pedido', anexarPdf: 'anexar PDF ao pedido', importarPolitica: 'política comercial (.xlsx)', importarRelatorio: 'relatório de comissão (.xlsx)', importarClientes: 'tabela de clientes (.xlsx)', importarBackup: 'backup (.json)', importarRelCom: 'relatório comercial (PDF)' };
function marcarAlvo(el) { $$('.solta-alvo').forEach(x => x !== el && x.classList.remove('solta-alvo')); if (el) el.classList.add('solta-alvo'); }
function faixaArrastar(mostrar, txt) {
  let f = $('#faixaSoltar');
  if (!f) { f = document.createElement('div'); f.id = 'faixaSoltar'; document.body.appendChild(f); }
  f.innerHTML = `<div><b>📄 Solte o arquivo</b><span>${txt || 'PDF de pedido ou relatório comercial · política, relatório de comissão ou clientes (.xlsx) · backup (.json)'}</span></div>`;
  f.classList.toggle('on', !!mostrar);
}
let _arrastando = 0;
window.addEventListener('dragenter', (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; _arrastando++; faixaArrastar(true); }, true);
window.addEventListener('dragover', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const alvo = e.target.closest?.(ALVOS_SOLTAR) || null; marcarAlvo(alvo);
  const a = alvo && (alvo.dataset.a || (alvo.dataset.zona === 'pdf' ? 'importarPdf' : ''));
  faixaArrastar(true, a ? `vai para: <b>${ROT_ACAO[a] || a}</b>` : null);
}, true);
window.addEventListener('dragleave', (e) => { if (--_arrastando <= 0 || !e.relatedTarget) { _arrastando = 0; marcarAlvo(null); faixaArrastar(false); $$('[data-zona]').forEach(x => x.classList.remove('sobre')); } }, true);
window.addEventListener('drop', async (e) => {
  e.preventDefault(); e.stopImmediatePropagation(); _arrastando = 0; faixaArrastar(false); marcarAlvo(null); $$('[data-zona]').forEach(x => x.classList.remove('sobre'));
  const fs = [...(e.dataTransfer?.files || [])]; if (!fs.length) return;
  const alvo = e.target.closest?.(ALVOS_SOLTAR);
  const acao = alvo && (alvo.dataset.a || (alvo.dataset.zona === 'pdf' ? 'importarPdf' : ''));
  try { await soltarArquivos(fs, acao, alvo); } catch (err) { carregando(false); aviso('Não consegui ler o arquivo: ' + err.message, 6000); }
}, true);

async function executar(acao, fs, alvo) {
  if (acao === 'importarPdf') return importarPdfs(fs);
  _arqSolto = fs; const r = ACOES[acao](alvo || { dataset: {} }); await r; _arqSolto = null; return r;
}
async function tipoPlanilha(f) {
  const linhas = await lerPlanilha(f);
  for (const [acao, fn] of [['importarRelatorio', parseRelatorio], ['importarPolitica', parsePolitica], ['importarClientes', parseClientes]]) { try { fn(linhas); return acao; } catch { } }
  return null;
}
async function ehRelatorioComercial(f) {
  const pags = await textoDoPdf(await f.arrayBuffer());
  const txt = pags.slice(0, 3).flat().map(i => i.s).join(' ').toUpperCase();
  return /FAROL|PRODUTO DESAFIO|%OBJETIVO|POTENCIAL DE RETORNO/.test(txt) && !/PEDIDO DE VENDA|N[ºO°]\s*PEDIDO/.test(txt);
}
async function soltarArquivos(fs, acao, alvo) {
  const [rota] = (location.hash.slice(1) || 'painel').split('/');
  const ext = (f) => (f.name.split('.').pop() || '').toLowerCase();
  // 1) soltou em cima de um botão/área: respeita o destino, conferindo o tipo
  if (acao) {
    const quer = { importarPdf: ['pdf'], anexarPdf: ['pdf'], importarRelCom: ['pdf'], importarPolitica: ['xlsx', 'xls'], importarRelatorio: ['xlsx', 'xls', 'csv'], importarClientes: ['xlsx', 'xls', 'csv'], importarBackup: ['json'] }[acao] || [];
    const ok = fs.filter(f => quer.includes(ext(f)));
    if (!ok.length) return aviso(`Este botão espera ${ROT_ACAO[acao]}. Arquivo solto: ${fs.map(f => f.name).join(', ')}.`, 6000);
    return executar(acao, acao === 'importarPdf' ? ok : ok.slice(0, 1), alvo);
  }
  // 2) soltou na tela: identifica pelo tipo e pelo conteúdo
  const pdfs = fs.filter(f => ext(f) === 'pdf'), plan = fs.filter(f => ['xlsx', 'xls', 'csv'].includes(ext(f))), js = fs.filter(f => ext(f) === 'json');
  if (js.length) return aviso('Para restaurar um backup, use o botão "Restaurar backup" na aba Backup (ou solte o arquivo em cima dele).', 7000);
  if (plan.length) {
    carregando(true, 'Identificando a planilha…'); let t; try { t = await tipoPlanilha(plan[0]); } finally { carregando(false); }
    if (!t) return aviso(`Não reconheci a planilha "${plan[0].name}". Use o botão de importar da aba certa (Produtos, Comissão ou Clientes).`, 7000);
    return executar(t, plan.slice(0, 1));
  }
  if (pdfs.length) {
    if (pdfs.length === 1 && rota === 'pedido') {
      const p = D.pedidos.find(x => x.id === (location.hash.split('/')[1] || '')); if (p && !p.temPdf) return executar('anexarPdf', pdfs, { dataset: { id: p.id } });
    }
    if (pdfs.length === 1) { carregando(true, 'Identificando o PDF…'); let rc = false; try { rc = await ehRelatorioComercial(pdfs[0]); } finally { carregando(false); } if (rc) return executar('importarRelCom', pdfs); }
    return importarPdfs(pdfs);
  }
  aviso('Tipo de arquivo não reconhecido. Anexos aceitos: PDF, XLSX/XLS/CSV e JSON (backup).', 6000);
}

/* ================== INÍCIO ================== */
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('pageshow', (e) => { if (e.persisted) { carregar(); carregarRel(); invalidarBI(); render(); } });
$('#logoTopo').src = LOGO_HIPO;
carregar();
carregarRel();
configurarChart();
render();
atualizarBotaoSalvar();
if (dadosAntigos) perguntarDadosAntigos();
ARQ.abrir().catch(() => aviso('Atenção: este navegador não permite guardar os PDFs. Use o Chrome ou o Edge.', 6000));

