function vDashboard() {
  const B = biLabor(), h = B.h;
  const per = { '3': 'últimos 3 meses', '6': 'últimos 6 meses', '12': 'últimos 12 meses', tudo: 'todo o histórico' };
  const semDados = !B.noPer.length;
  const inat = B.clientes.filter(c => c.dias != null && c.dias > UI.dl.inat).sort((a, b) => b.dias - a.dias);
  const atrasoRelGeral = (() => { const all = [...B.AT.values()]; const n = all.reduce((s, o) => s + o.n, 0); return n ? { n, pont: all.reduce((s, o) => s + o.pontual, 0), med: all.reduce((s, o) => s + o.d.reduce((a, b) => a + b, 0), 0) / n } : null; })();
  const maxM = Math.max(1, ...B.serie.map(s => s.fat)), maxC = Math.max(1, ...B.serie.map(s => s.com));
  const conc = B.top1 > 30 || B.top3 > 70;
  const prox = [...B.M.values()].sort((a, b) => a.pag.localeCompare(b.pag)).find(c => c.pag >= h);
  return `<div class="cab-sec"><h2>Dashboard</h2><span class="sub">inteligência comercial · Labor Health Supply · ${per[UI.dl.per]}</span>
    <div class="filtros" style="margin-left:auto">${Object.entries(per).map(([k, t]) => `<button class="f ${UI.dl.per === k ? 'on' : ''}" data-a="dlPer" data-v="${k}">${t.replace('últimos ', '')}</button>`).join('')}</div></div>
  ${semDados ? `<div class="aviso azul"><div>📥 Ainda não há pedidos no período. Importe os espelhos de pedido (aba <b>Importar pedido</b>) e o <b>relatório de comissões</b> (aba Comissão): o dashboard se monta sozinho.</div></div>` : ''}
  <div class="grade g4">
    <div class="card kpi"><div class="rot">📦 Vendido no período</div><div class="val">${brl(B.totalPer)}</div><div class="det">${B.noPer.length} pedido(s) · ticket médio ${brl(B.noPer.length ? B.totalPer / B.noPer.length : 0)}</div></div>
    <div class="card kpi azul"><div class="rot">💰 Próximo recebimento</div><div class="val">${prox ? brl(prox.estimado) : '—'}</div><div class="det">${prox ? `${dtPag(prox)} · ${prox.temRel ? 'confirmado pelo relatório' : 'estimado'}` : ''}</div></div>
    <div class="card kpi ${conc ? 'amarelo' : ''}"><div class="rot">🎯 Concentração</div><div class="val">${B.ativos.length ? pctAbs(B.top3, 0) : '—'}</div><div class="det">${B.ativos.length ? `3 maiores clientes · maior: ${esc(B.ativos[0].nome)} (${pctAbs(B.top1, 0)})` : 'sem pedidos no período'}</div></div>
    <div class="card kpi ${atrasoRelGeral && atrasoRelGeral.med > 3 ? 'amarelo' : ''}"><div class="rot">⏱️ Pontualidade (relatórios)</div><div class="val">${atrasoRelGeral ? pctAbs(atrasoRelGeral.pont / atrasoRelGeral.n * 100, 0) : '—'}</div><div class="det">${atrasoRelGeral ? `${atrasoRelGeral.pont} de ${atrasoRelGeral.n} parcelas pagas até o vencimento · atraso médio ${atrasoRelGeral.med.toFixed(1)} dia(s)` : 'importe o relatório de comissões'}</div></div>
  </div>
  ${conc && B.ativos.length ? `<div class="aviso amarelo" style="margin-top:12px"><div>⚠️ <b>Carteira concentrada:</b> ${B.ativos.slice(0, 3).map(c => `${esc(c.nome)} ${pctAbs(c.share, 1)}`).join(' · ')}. Um atraso ou pausa de compra desses clientes derruba a comissão do mês. Priorize positivar clientes menores e inativos.</div></div>` : ''}

  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>📈 Vendas por mês (data do pedido)</h3>${B.serie.filter(s => s.fat).length ? B.serie.filter(s => s.fat).map(s => `<div class="an-bar"><span>${mesDe(s.k + '-01')}</span>${barraH(s.fat, maxM)}<b>${brl(s.fat)}</b><small>${s.peds} ped.</small></div>`).join('') : '<div class="vazio">Sem pedidos no período.</div>'}</div>
    <div class="card pad"><h3>💰 Comissão por mês de recebimento</h3>${B.serie.filter(s => s.com).length ? B.serie.filter(s => s.com).map(s => `<div class="an-bar"><span>${mesDe(s.k + '-01')}</span>${barraH(s.com, maxC, s.k <= h.slice(0, 7) ? 'var(--verde)' : '#9DB3F8')}<b>${brl(s.com)}</b><small>${s.comRel ? '✓ rel.' : s.k < h.slice(0, 7) ? '' : 'prev.'}</small></div>`).join('') : '<div class="vazio">Sem comissões.</div>'}<div class="mini" style="margin-top:6px">✓ rel. = confirmado pelo relatório da Labor · prev. = previsto pelos vencimentos.</div></div>
  </div>

  <div class="card" style="margin-top:16px"><div class="pad" style="padding-bottom:0"><h3>🏥 Ranking de clientes</h3></div><div class="tab-wrap"><table><thead><tr><th>#</th><th>Cliente</th><th class="n">Pedidos</th><th class="n">Vendido</th><th>Participação</th><th class="n">Ticket médio</th><th class="n">Comissão</th><th>Última compra</th><th class="n">Recompra a cada</th><th>Pagamento (relatórios)</th></tr></thead><tbody>
  ${B.clientes.map((c, i) => `<tr class="clica" data-a="dlCli" data-id="${c.id}"><td>${i + 1}</td><td class="forte">${esc(c.nome)}</td><td class="n">${c.perPeds.length}</td><td class="n">${brl(c.total)}</td><td style="min-width:140px">${barraH(c.share, 100)}<span class="mini">${pctAbs(c.share, 1)}</span></td><td class="n">${c.ticket ? brl(c.ticket) : '—'}</td><td class="n">${brl(c.com)}</td><td>${c.ultima ? `${dt(c.ultima)} <span class="mini" style="${c.dias > UI.dl.inat ? 'color:var(--vermelho);font-weight:700' : ''}">(${c.dias}d)</span>` : '—'}</td><td class="n">${c.intervalo != null ? Math.round(c.intervalo) + ' dias' : '—'}</td><td>${c.rel ? (c.rel.medio > 3 ? tag(`atraso médio ${c.rel.medio.toFixed(0)}d (máx ${c.rel.max}d)`, c.rel.medio > 7 ? 'vermelho' : 'amarelo') : tag(c.rel.medio < -0.5 ? `antecipa ${Math.abs(c.rel.medio).toFixed(0)}d` : 'em dia', 'verde')) : '<span class="mini">—</span>'}</td></tr>`).join('') || '<tr><td colspan="10" class="vazio">Importe pedidos para montar o ranking.</td></tr>'}
  </tbody></table></div></div>

  ${B.AT.size ? (() => { const rs = [...B.AT.values()].sort((a, b) => b.com - a.com); const mx = rs[0].com; return `<div class="card pad" style="margin-top:16px"><h3>📄 Comissão recebida por cliente (relatórios da Labor)</h3><div class="mini" style="margin-bottom:8px">Inclui pedidos que ainda não foram importados no sistema.</div>${rs.map(o => `<div class="an-bar" style="grid-template-columns:190px 1fr 110px 140px"><span>${esc(o.nome)}</span>${barraH(o.com, mx)}<b>${brl(o.com)}</b><small>${o.n} parc. · ${o.medio > 0.5 ? `atraso médio ${o.medio.toFixed(1)}d` : o.medio < -0.5 ? `antecipa ${Math.abs(o.medio).toFixed(1)}d` : 'em dia'}</small></div>`).join('')}</div>`; })() : ''}

  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>🔮 Previsão de comissão ajustada pelo atraso</h3>${B.previsao.length ? `<table><thead><tr><th>Recebe em</th><th class="n">Pelo vencimento</th><th class="n">Ajustada</th><th class="n">Diferença</th></tr></thead><tbody>${B.previsao.map(x => `<tr><td>${mesDe(x.k + '-01')}</td><td class="n">${brl(x.venc)}</td><td class="n forte">${brl(x.ajust)}</td><td class="n" style="color:${x.ajust - x.venc < -0.01 ? 'var(--vermelho)' : x.ajust - x.venc > 0.01 ? 'var(--verde-esc)' : 'inherit'}">${Math.abs(x.ajust - x.venc) > 0.01 ? brl(x.ajust - x.venc) : '—'}</td></tr>`).join('')}</tbody></table><div class="mini" style="margin-top:6px">Usa o atraso médio de cada cliente nos relatórios importados. Cliente sem histórico conta como pagamento no vencimento.</div>` : '<div class="vazio">Nenhuma parcela em aberto.</div>'}</div>
    <div class="card pad"><h3>😴 Clientes sem comprar há mais de <input class="inp num" data-dlinat="1" type="number" min="7" value="${UI.dl.inat}" style="width:64px;display:inline-block;padding:3px 6px" /> dias</h3>${inat.length ? `<table><thead><tr><th>Cliente</th><th>Última compra</th><th class="n">Dias</th><th class="n">Vendido (histórico)</th></tr></thead><tbody>${inat.map(c => `<tr class="clica" data-a="dlCli" data-id="${c.id}"><td class="forte">${esc(c.nome)}</td><td>${dt(c.ultima)}</td><td class="n" style="color:var(--vermelho);font-weight:700">${c.dias}</td><td class="n">${brl(c.peds.reduce((s, p) => s + (+p.total || 0), 0))}</td></tr>`).join('')}</tbody></table>` : '<div class="vazio">Nenhum cliente inativo nesse prazo. 👍</div>'}</div>
  </div>

  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>🧪 Famílias mais vendidas</h3>${B.familias.length ? B.familias.slice(0, 12).map(([f, v]) => `<div class="an-bar"><span>${esc(f)}</span>${barraH(v, B.familias[0][1])}<b>${brl(v)}</b><small>${pctAbs(v / B.totProd * 100)}</small></div>`).join('') : '<div class="vazio">Sem itens no período.</div>'}</div>
    <div class="card pad"><h3>📦 Itens da carteira fora de estoque</h3>${B.foraCarteira.length ? `<table><thead><tr><th>Produto</th><th class="n">Vendido</th><th>Chegada</th></tr></thead><tbody>${B.foraCarteira.slice(0, 12).map(x => `<tr><td>${esc(x.desc)}</td><td class="n">${brl(x.v)}</td><td>${x.pr.chegada ? dt(x.pr.chegada) : tag('sem previsão', 'vermelho')}</td></tr>`).join('')}</tbody></table><div class="mini" style="margin-top:6px">Produtos que seus clientes compram e hoje estão fora de estoque na tabela: risco de faturamento parcial e comissão atrasada.</div>` : `<div class="vazio">${PROD.produtos.length ? 'Nenhum item vendido está fora de estoque. 👍' : 'Importe a tabela de preços.'}</div>`}</div>
  </div>

  <div class="card" style="margin-top:16px"><div class="pad" style="padding-bottom:0"><h3>🔤 Curva ABC de produtos <span class="mini">A = 80% do valor · B = até 95% · C = restante</span></h3></div><div class="tab-wrap"><table><thead><tr><th>Classe</th><th>Código</th><th>Produto</th><th class="n">Qtd</th><th class="n">Vendido</th><th class="n">% acum.</th><th class="n">Clientes</th><th>Tabela hoje</th></tr></thead><tbody>
  ${B.prods.slice(0, UI.dl.abcTodos ? 9999 : 25).map(x => `<tr><td>${tag(x.classe, { A: 'verde', B: 'azul', C: 'cinza' }[x.classe])}</td><td>${esc(x.codigo)}</td><td>${esc(x.desc)}</td><td class="n">${nInt(x.q)}</td><td class="n forte">${brl(x.v)}</td><td class="n mini">${pctAbs(x.acum)}</td><td class="n">${x.cli.size}</td><td>${x.pr ? `${x.pr.promo ? tag('promo ' + brl(x.pr.promo), 'azul') : brl(x.pr.lista)} ${/fora/i.test(x.pr.estoque) ? tag('fora', 'amarelo') : ''}` : '<span class="mini">—</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Sem itens no período.</td></tr>'}
  </tbody></table></div>${B.prods.length > 25 && !UI.dl.abcTodos ? `<div style="text-align:center;padding:12px"><button class="btn peq" data-a="dlAbc">Ver todos os ${B.prods.length}</button></div>` : ''}</div>

  <div class="card pad" style="margin-top:16px"><h3>🎯 Oportunidades por cliente <span class="mini">promoções em estoque das linhas que o cliente já compra (ex.: CATETER INTRA, TUBO ENDOTRAQ.), de produtos que ele ainda não comprou</span></h3>
  ${!PROD.produtos.length ? '<div class="vazio">Importe a tabela de preços para ver as oportunidades.</div>' : B.oportunidades.length ? `<div class="filtros" style="margin-bottom:10px">${B.oportunidades.map(o => `<button class="f ${(UI.dl.cli || B.oportunidades[0].c.id) === o.c.id ? 'on' : ''}" data-a="dlOp" data-v="${o.c.id}">${esc(o.c.nome)} <span style="opacity:.7">${o.lista.length}</span></button>`).join('')}</div>
    ${(() => { const o = B.oportunidades.find(x => x.c.id === UI.dl.cli) || B.oportunidades[0]; return `<div class="tab-wrap"><table><thead><tr><th>Família</th><th>Código</th><th>Produto</th><th class="n">Lista</th><th class="n">Promoção</th><th class="n">Desconto</th></tr></thead><tbody>${o.lista.slice(0, 30).map(x => `<tr><td>${esc(subFam(x.nome))}</td><td>${esc(x.codigo)}</td><td class="forte">${esc(x.nome)}</td><td class="n mini">${brl(x.lista)}</td><td class="n forte" style="color:var(--verde-esc)">${brl(x.promo)}</td><td class="n">${pctAbs(x.desc, 0)}</td></tr>`).join('')}</tbody></table></div>${o.lista.length > 30 ? `<div class="mini" style="margin-top:6px">Mostrando 30 de ${o.lista.length}.</div>` : ''}<div style="margin-top:10px"><button class="btn peq" data-a="dlCopiarOp" data-v="${o.c.id}">📋 Copiar lista para enviar ao cliente</button></div>`; })()}` : '<div class="vazio">Nenhuma promoção em estoque nas famílias que seus clientes compram.</div>'}
  </div>`;
}
Object.assign(ACOES, {
  dlPer: (b) => { UI.dl.per = b.dataset.v; render(); },
  dlAbc: () => { UI.dl.abcTodos = true; render(); },
  dlOp: (b) => { UI.dl.cli = b.dataset.v; render(); },
  dlCli: (b) => { const p = [...D.pedidos].filter(x => x.clienteId === b.dataset.id).sort((a, c) => (c.data || '').localeCompare(a.data || ''))[0]; if (p) { location.hash = 'pedido/' + p.id; } },
  dlCopiarOp: async (b) => {
    const B = biLabor(); const o = B.oportunidades.find(x => x.c.id === b.dataset.v); if (!o) return;
    const txt = `Ofertas Labor Health Supply · ${o.c.nome}\n` + o.lista.slice(0, 30).map(x => `• ${x.codigo} – ${x.nome}: de ${brl(x.lista)} por ${brl(x.promo)} (${pctAbs(x.desc, 0)} off)`).join('\n') + `\n\nPreços promocionais sujeitos à disponibilidade de estoque.\nSchibelgs Representações`;
    try { await navigator.clipboard.writeText(txt); aviso('Lista copiada ✓'); } catch { aviso('Não consegui copiar automaticamente.'); }
  }
});
document.addEventListener('change', (e) => { if (e.target.dataset.dlinat) { UI.dl.inat = Math.max(7, Math.round(numIn(e.target.value)) || 45); render(); } });

/* ================== BOTÃO SALVAR ==================
   Grava tudo (pedidos, NFs, comissões, clientes, tabela de preços, relatório e PDFs) num arquivo .json no computador.
   1º clique: escolhe onde salvar. Próximos: regrava o mesmo arquivo direto (Chrome/Edge).
   Sem suporte do navegador: baixa o arquivo. */
const CFG = {
  _db: null,
  abrir() { if (this._db) return Promise.resolve(this._db); return new Promise((res, rej) => { const r = indexedDB.open('labor_cfg', 1); r.onupgradeneeded = () => r.result.createObjectStore('cfg'); r.onsuccess = () => { this._db = r.result; res(this._db); }; r.onerror = () => rej(r.error); }); },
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
  return { app: 'labor-v1-backup', versao: 1, exportadoEm: D.config.ultimoBackup, dados: D, produtos: PROD, relcom: REL, pdfs };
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
        /* 21/12/2026: o botão gravava em labor/labor-dados.json, ao lado do labor_dados.json da sincronização —
           dois arquivos com os mesmos dados, fácil de confundir. Agora grava em labor/backups/labor-salvo-pelo-botao.json. */
        if (h && h.name === 'labor-dados.json') h = null;
        if (h) { try { await h.getFile(); } catch { h = null; } } // arquivo movido/apagado: pergunta onde salvar
        // sem arquivo escolhido: usa a pasta dos sistemas (escolhida uma vez) → labor/backups/labor-salvo-pelo-botao.json
        if (!h && !trocar && window.SCHIBELGS_PASTA) {
          try { const raiz = await window.SCHIBELGS_PASTA.obter(); if (raiz && await window.SCHIBELGS_PASTA.permissao(raiz, true)) { h = await (await (await raiz.getDirectoryHandle('labor', { create: true })).getDirectoryHandle('backups', { create: true })).getFileHandle('labor-salvo-pelo-botao.json', { create: true }); await CFG.set('arquivoSalvar', h).catch(() => {}); } } catch (e) { console.warn(e); h = null; }
        }
        if (!h) { h = await window.showSaveFilePicker({ suggestedName: 'labor-salvo-pelo-botao.json', types: [{ description: 'Dados do sistema Labor', accept: { 'application/json': ['.json'] } }] }); await CFG.set('arquivoSalvar', h).catch(() => {}); }
        const w = await h.createWritable(); await w.write(new Blob([json], { type: 'application/json' })); await w.close();
        nome = h.name;
      } catch (e) {
        if (e && e.name === 'AbortError') { D.config.ultimoBackup = antes; aviso('Salvamento cancelado.'); return; }
        console.warn('Gravação direta falhou, baixando o arquivo.', e);
      }
    }
    if (!nome) { nome = `labor-dados-${hoje()}.json`; baixar(nome, new Blob([json], { type: 'application/json' })); }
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

/* ================== INÍCIO ================== */
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('pageshow', (e) => { if (e.persisted) { carregar(); sincronizarFaturamento(); carregarRel(); invalidarBI(); render(); } });
$('#logoTopo').src = LOGO_HIPO;
carregar(); sincronizarFaturamento();
carregarRel();
configurarChart();
render();
atualizarBotaoSalvar();
if (dadosAntigos) perguntarDadosAntigos();
ARQ.abrir().catch(() => aviso('Atenção: este navegador não permite guardar os PDFs. Use o Chrome ou o Edge.', 6000));

