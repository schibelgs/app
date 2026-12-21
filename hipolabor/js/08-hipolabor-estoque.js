/* =====================================================================
   HIPOLABOR · ESTOQUE (entradas e saídas)
   Lê o relatório "ESTOQUE DE PRODUTO DE dd-mm-aaaa" (.xlsx) que a Hipolabor manda:
     ITEM · DESCRICAO · LIBERADO · A LIBERAR · PEDIDOS · TOTAL · LIB.FUTURA · SD P/ VENDA · PREVISAO
   As linhas sem ITEM logo abaixo de um produto são as próximas liberações (quantidade + data prevista).
   Guarda TODOS os relatórios (nada é apagado) no IndexedDB "hipolabor_estoque" e vai junto
   no backup, no 💾 Salvar e na sincronização da pasta (chave "estoque").
   Entrada / saída = diferença do saldo de um relatório para o outro (variação líquida).
   ===================================================================== */
(function () {
  'use strict';
  const BANCO = 'hipolabor_estoque', LOJA = 'rel';
  let LISTA = [], PRONTO = false;
  const MEDIDAS = {
    fisico: { t: 'Estoque (liberado + a liberar)', c: 'Liberado + A liberar' },
    lib: { t: 'Liberado', c: 'LIBERADO' },
    ped: { t: 'Pedidos em carteira', c: 'PEDIDOS' },
    total: { t: 'Disponível após pedidos', c: 'TOTAL = liberado + a liberar − pedidos' },
    venda: { t: 'Saldo p/ venda (com liberações futuras)', c: 'TOTAL + todas as liberações futuras' }
  };
  const ES = { visao: 'dia', rel: '', busca: '', sit: '', ord: 'nome', a: '', b: '', medida: localStorage.getItem('hipo_estoque_medida') || 'fisico', mBusca: '', mTipo: '', mOrd: 'd' };
  if (!MEDIDAS[ES.medida]) ES.medida = 'fisico';

  /* ---------- utilidades ---------- */
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
  const sinal = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + nf(Math.abs(n));
  const dBR = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—';
  const serialISO = (s) => (typeof s === 'number' && s > 20000 && s < 80000) ? new Date(Date.UTC(1899, 11, 30) + Math.round(s) * 864e5).toISOString().slice(0, 10) : '';
  const num = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return Math.round(v * 1e4) / 1e4; const s = String(v).trim().replace(/\./g, '').replace(',', '.'); const n = Number(s); return isFinite(n) ? n : 0; };
  const somaFut = (it) => (it[5] || []).reduce((s, f) => s + f[0], 0);
  const valor = (it, m) => {
    if (!it) return 0;
    const [, , lib, alib, ped] = it;
    if (m === 'lib') return lib; if (m === 'ped') return ped;
    if (m === 'total') return lib + alib - ped;
    if (m === 'venda') return lib + alib - ped + somaFut(it);
    return lib + alib;
  };
  const ordenada = () => [...LISTA].sort((a, b) => (a.dataRef + a.carregadoEm).localeCompare(b.dataRef + b.carregadoEm));
  const porId = (id) => LISTA.find(r => r.id === id);
  const rotRel = (r) => r ? `${dBR(r.dataRef)}${LISTA.filter(x => x.dataRef === r.dataRef).length > 1 ? ' · ' + new Date(r.carregadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}` : '—';
  const assinatura = (r) => r.itens.map(i => [i[0], i[2], i[3], i[4], (i[5] || []).map(f => f.join('@')).join(',')].join(':')).join('|');

  /* ---------- IndexedDB ---------- */
  let _db = null;
  function abrir() {
    if (_db) return Promise.resolve(_db);
    return new Promise((res, rej) => { const r = indexedDB.open(BANCO, 1); r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: 'id' }); r.onsuccess = () => { _db = r.result; res(_db); }; r.onerror = () => rej(r.error); });
  }
  async function lerTodos() { const db = await abrir(); return new Promise((res, rej) => { const t = db.transaction(LOJA, 'readonly'); const q = t.objectStore(LOJA).getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); }); }
  async function gravar(recs) { if (!recs.length) return; const db = await abrir(); return new Promise((res, rej) => { const t = db.transaction(LOJA, 'readwrite'); const s = t.objectStore(LOJA); recs.forEach(r => s.put(r)); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }

  /* ---------- leitura do relatório ---------- */
  function ehEstoque(linhas) { return linhas.slice(0, 4).some(r => /ESTOQUE DE PRODUTO/i.test(String(r && r[0] || ''))) && linhas.slice(0, 10).some(r => r && r.some(c => /^LIBERADO$/i.test(String(c || '').trim()))); }
  function lerRelatorio(linhas, arquivo, modificado) {
    const iCab = linhas.findIndex(r => r && r.some(c => /^ITEM$/i.test(String(c || '').trim())) && r.some(c => /^LIBERADO$/i.test(String(c || '').trim())));
    if (iCab < 0) throw new Error('não achei o cabeçalho ITEM / LIBERADO.');
    const cab = linhas[iCab].map(c => String(c || '').trim().toUpperCase());
    const col = (re) => cab.findIndex(c => re.test(c));
    const C = { item: col(/^ITEM$/), desc: col(/^DESCRI/), lib: col(/^LIBERADO$/), alib: col(/^A LIBERAR$/), ped: col(/^PEDIDOS$/), tot: col(/^TOTAL$/), fut: col(/^LIB\.?\s*FUTURA$/), prev: col(/^PREVIS/) };
    for (const k of ['item', 'desc', 'lib', 'alib', 'ped']) if (C[k] < 0) throw new Error('coluna ' + k.toUpperCase() + ' não encontrada.');
    const titulo = linhas.slice(0, iCab).map(r => (r || []).join(' ')).join(' ');
    let m = titulo.match(/(\d{2})[-/.](\d{2})[-/.](\d{4})/) || String(arquivo).match(/(\d{2})[-_ .](\d{2})[-_ .](\d{4})/);
    const dataRef = m ? `${m[3]}-${m[2]}-${m[1]}` : new Date(modificado || Date.now()).toISOString().slice(0, 10);
    // a linha "Total ...." aparece logo depois de cada produto que tem liberações futuras: serve para conferir aquele produto
    const itens = []; let atual = null, nTot = 0, difLinhaTotal = 0, difTotal = 0;
    for (let i = iCab + 1; i < linhas.length; i++) {
      const r = linhas[i]; if (!r || !r.some(c => c != null && c !== '')) continue;
      const cod = String(r[C.item] ?? '').replace(/\D/g, ''), desc = String(r[C.desc] ?? '').trim();
      if (!cod && /^TOTAL/i.test(desc)) {
        if (atual) { nTot++; if ([[C.lib, 2], [C.alib, 3], [C.ped, 4]].some(([c, k]) => Math.abs(num(r[c]) - atual[k]) > 0.01)) difLinhaTotal++; }
        atual = null; continue;
      }
      const fq = C.fut >= 0 ? r[C.fut] : null, fd = C.prev >= 0 ? serialISO(r[C.prev]) || (String(r[C.prev] || '').match(/(\d{2})\/(\d{2})\/(\d{4})/) || []).slice(1).reverse().join('-') : '';
      if (cod) {
        atual = [cod, desc, num(r[C.lib]), num(r[C.alib]), num(r[C.ped]), []];
        if (C.tot >= 0 && r[C.tot] != null && Math.abs(num(r[C.tot]) - (atual[2] + atual[3] - atual[4])) > 0.01) difTotal++;
        itens.push(atual);
      }
      if (atual && fq != null && fq !== '' && num(fq)) atual[5].push([num(fq), fd || '']);
    }
    if (!itens.length) throw new Error('nenhum produto encontrado.');
    const conferido = nTot ? difLinhaTotal === 0 : null;
    return { id: 'est_' + dataRef + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), arquivo, dataRef, modificadoEm: modificado ? new Date(modificado).toISOString() : '', carregadoEm: new Date().toISOString(), conferido, difTotal, itens };
  }

  /* ---------- carregar arquivos ---------- */
  async function receberArquivos(fs) {
    const novos = [], erros = [], repetidos = [];
    carregando(true, 'Lendo relatório(s) de estoque…');
    try {
      for (const f of fs) {
        try {
          const linhas = await lerPlanilha(f);
          if (!ehEstoque(linhas)) { erros.push(`${f.name}: não é o relatório "ESTOQUE DE PRODUTO"`); continue; }
          const r = lerRelatorio(linhas, f.name, f.lastModified);
          const sig = assinatura(r);
          if ([...LISTA, ...novos].some(x => x.dataRef === r.dataRef && assinatura(x) === sig)) { repetidos.push(f.name); continue; }
          novos.push(r);
        } catch (e) { erros.push(`${f.name}: ${e.message}`); }
      }
      if (novos.length) { await gravar(novos); LISTA.push(...novos); ES.rel = ''; ES.a = ''; ES.b = ''; salvar(); }
    } finally { carregando(false); }
    const conf = novos.filter(r => r.conferido === false || r.difTotal).length;
    const partes = [];
    if (novos.length) partes.push(`✓ ${novos.length} relatório(s) de estoque carregado(s)`);
    if (repetidos.length) partes.push(`${repetidos.length} já estava(m) no sistema`);
    if (conf) partes.push(`⚠️ ${conf} com produto diferente da linha "Total" do arquivo`);
    if (erros.length) partes.push('Não li: ' + erros.join(' · '));
    aviso(partes.join(' · ') || 'Nada carregado.', erros.length || conf ? 9000 : 4500);
    if (novos.length) { if (location.hash !== '#estoque') location.hash = 'estoque'; else render(); }
  }

  /* ---------- backup / sincronização ---------- */
  const paraBackup = () => PRONTO ? ordenada() : undefined;
  async function receber(lista) {
    if (!Array.isArray(lista) || !lista.length) return 0;
    if (!PRONTO) await iniciar();
    const ids = new Set(LISTA.map(r => r.id));
    const novos = lista.filter(r => r && r.id && Array.isArray(r.itens) && !ids.has(r.id));
    if (novos.length) { await gravar(novos); LISTA.push(...novos); }
    return novos.length;
  }
  async function iniciar() {
    if (PRONTO) return;
    try { LISTA = await lerTodos(); } catch (e) { console.error('Estoque', e); LISTA = []; }
    PRONTO = true;
  }

  /* ---------- telas ---------- */
  function relDia() { const o = ordenada(); return porId(ES.rel) || o[o.length - 1]; }
  function situacao(it) {
    const fis = it[2] + it[3], tot = fis - it[4];
    if (fis <= 0 && it[4] > 0) return ['falta', 'Sem estoque, com pedidos', 'vermelho'];
    if (fis <= 0) return ['zero', 'Sem estoque', 'cinza'];
    if (tot < 0) return ['curto', 'Não cobre os pedidos', 'amarelo'];
    return ['ok', 'Cobre os pedidos', 'verde'];
  }
  const proxLib = (it, aPartir) => (it[5] || []).find(f => !aPartir || !f[1] || f[1] >= aPartir) || null;

  function cabecalho() {
    const o = ordenada();
    return `<div class="cab-sec"><h2>Estoque</h2><span class="sub">${o.length ? `${o.length} relatório(s) · de ${dBR(o[0].dataRef)} a ${dBR(o[o.length - 1].dataRef)}` : 'relatório "Estoque de produto" da Hipolabor (.xlsx)'}</span>
      <div class="acoes">${typeof PROD !== 'undefined' && PROD.produtos.length && o.length ? '<button class="btn" data-a="talaoPedido" title="Planilha para o cliente: produtos + preços da política + este estoque">🧾 Talão de pedido (Excel)</button>' : ''}<button class="btn prim" data-a="esImportar">📥 Carregar relatório(s) de estoque</button></div></div>
      ${o.length ? `<div class="cab-sec"><div class="filtros es-visoes">${[['dia', '📦 Estoque do dia'], ['mov', '🔁 Entradas e saídas'], ['rel', '🗂️ Relatórios']].map(([k, t]) => `<button class="f ${ES.visao === k ? 'on' : ''}" data-a="esVisao" data-v="${k}">${t}</button>`).join('')}</div></div>` : ''}`;
  }
  function vEstoque() {
    if (!PRONTO) { iniciar().then(() => { if ((location.hash.slice(1) || '').startsWith('estoque')) render(); }); return cabecalho() + '<div class="card vazio">Abrindo o histórico de estoque…</div>'; }
    if (!LISTA.length) return cabecalho() + `<div class="card es-solta" data-es-zona="1"><div class="vazio"><div style="font-size:34px">📦</div><b>Nenhum relatório de estoque ainda.</b><br>Clique em "Carregar relatório(s) de estoque" ou arraste para a tela os arquivos <b>estoque-dd-mm-aaaa.xlsx</b> que a Hipolabor manda.<br>Pode carregar vários de uma vez: cada um vira um dia no histórico e o sistema compara um dia com o outro.</div></div>`;
    return cabecalho() + (ES.visao === 'mov' ? telaMov() : ES.visao === 'rel' ? telaRel() : telaDia());
  }

  function telaDia() {
    const o = ordenada(), r = relDia(), h = hoje();
    const its = r.itens;
    const sit = its.map(situacao);
    const cont = (k) => sit.filter(s => s[0] === k).length;
    const lib30 = its.reduce((s, it) => s + (it[5] || []).filter(f => f[1] && f[1] >= h && f[1] <= addDias(h, 30)).reduce((a, f) => a + f[0], 0), 0);
    const todosIt = its.map((it, i) => ({ it, s: sit[i] }));
    let lista = BUSCA.produtos(todosIt.filter(x => !ES.sit || x.s[0] === ES.sit), ES.busca, { texto: x => x.it[1], codigo: x => x.it[0], campo: 'esBusca', base: todosIt, manter: true });
    const ord = { nome: (a, c) => a.it[1].localeCompare(c.it[1]), fis: (a, c) => valor(c.it, 'fisico') - valor(a.it, 'fisico'), ped: (a, c) => c.it[4] - a.it[4], total: (a, c) => valor(a.it, 'total') - valor(c.it, 'total') }[ES.ord] || (() => 0);
    lista.sort(ord);
    const conf = r.conferido === false || r.difTotal ? `<div class="aviso amarelo">⚠️ Neste relatório há produto cujos números não batem com a linha "Total" dele no arquivo${r.difTotal ? ` (${r.difTotal} produto(s) com TOTAL diferente de liberado + a liberar − pedidos)` : ''}. Confira o arquivo original.</div>` : '';
    return `<div class="cab-sec"><label class="es-rot">Relatório de <select class="inp peq" id="esRel" data-es="rel">${o.slice().reverse().map(x => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${rotRel(x)}</option>`).join('')}</select></label><span class="sub">${esc(r.arquivo)}</span></div>
    ${conf}
    <div class="grade g4 es-kpis">
      <div class="card kpi"><div class="rot">Produtos no relatório</div><div class="val">${nf(its.length)}</div><div class="det">${cont('ok')} cobrem os pedidos · ${cont('curto')} não cobrem</div></div>
      <div class="card kpi"><div class="rot">Estoque (liberado + a liberar)</div><div class="val">${nf(its.reduce((s, x) => s + x[2] + x[3], 0))}</div><div class="det">liberado ${nf(its.reduce((s, x) => s + x[2], 0))} · a liberar ${nf(its.reduce((s, x) => s + x[3], 0))}</div></div>
      <div class="card kpi"><div class="rot">Pedidos em carteira</div><div class="val">${nf(its.reduce((s, x) => s + x[4], 0))}</div><div class="det">${its.filter(x => x[4] > 0).length} produto(s) com pedido</div></div>
      <div class="card kpi vermelho"><div class="rot">Sem estoque</div><div class="val">${nf(cont('falta') + cont('zero'))}</div><div class="det">${cont('falta')} deles com pedidos esperando</div></div>
      <div class="card kpi"><div class="rot">Liberações previstas (30 dias)</div><div class="val">${nf(lib30)}</div><div class="det">de ${dBR(h)} a ${dBR(addDias(h, 30))}, conforme este relatório</div></div>
    </div>
    <div class="cab-sec" style="margin-top:18px"><div class="filtros">${[['', 'Todos'], ['ok', 'Cobre os pedidos'], ['curto', 'Não cobre'], ['falta', 'Sem estoque c/ pedidos'], ['zero', 'Sem estoque']].map(([k, t]) => `<button class="f ${ES.sit === k ? 'on' : ''}" data-a="esFiltro" data-k="sit" data-v="${k}">${t}</button>`).join('')}</div>
      <select class="inp peq es-sel" id="esOrd" data-es="ord">${[['nome', 'Ordem: nome'], ['fis', 'Maior estoque'], ['ped', 'Mais pedidos'], ['total', 'Menor disponível']].map(([k, t]) => `<option value="${k}" ${ES.ord === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <input class="inp busca es-busca" id="esBusca" data-es="busca" placeholder="🔎 Código ou produto…" value="${esc(ES.busca)}" />
      <button class="btn peq" data-a="esCsv" data-v="dia">⬇️ CSV</button></div>
    <div class="card"><div class="tab-wrap"><table class="es-tab"><thead><tr><th>Código</th><th>Produto</th><th class="n">Liberado</th><th class="n">A liberar</th><th class="n">Pedidos</th><th class="n">Total</th><th class="n">Lib. futuras</th><th class="n">Saldo p/ venda</th><th>Próxima liberação</th><th>Situação</th></tr></thead><tbody>
      ${lista.map(({ it, s }) => { const p = proxLib(it, r.dataRef); const tot = valor(it, 'total'); return `<tr class="clica" data-a="esProduto" data-v="${it[0]}"><td class="nowrap">${it[0]}</td><td>${esc(it[1])}</td><td class="n">${nf(it[2])}</td><td class="n">${nf(it[3])}</td><td class="n">${nf(it[4])}</td><td class="n ${tot < 0 ? 'es-neg' : ''}">${nf(tot)}</td><td class="n">${nf(somaFut(it))}</td><td class="n ${valor(it, 'venda') < 0 ? 'es-neg' : ''}">${nf(valor(it, 'venda'))}</td><td class="nowrap">${p ? `${dBR(p[1])} · ${nf(p[0])}` : '—'}</td><td>${tag(s[1], s[2])}</td></tr>`; }).join('') || '<tr><td colspan="10" class="vazio">Nenhum produto com esse filtro.</td></tr>'}
    </tbody></table></div></div>
    <p class="mini" style="margin-top:10px;line-height:1.6"><b>Total</b> = liberado + a liberar − pedidos (como no relatório). <b>Saldo p/ venda</b> = total + todas as liberações futuras listadas. Clique num produto para ver o histórico dele em todos os relatórios.</p>`;
  }

  function comparar(A, B, m) {
    const ma = new Map(A.itens.map(i => [i[0], i])), mb = new Map(B.itens.map(i => [i[0], i]));
    const cods = [...new Set([...ma.keys(), ...mb.keys()])];
    return cods.map(c => {
      const ia = ma.get(c), ib = mb.get(c), a = ia ? valor(ia, m) : 0, b = ib ? valor(ib, m) : 0, d = Math.round((b - a) * 100) / 100;
      const tipo = !ia ? 'novo' : !ib ? 'saiu' : d > 0 ? 'entrada' : d < 0 ? 'saida' : 'igual';
      return { cod: c, nome: (ib || ia)[1], a, b, d, pct: a ? d / Math.abs(a) * 100 : null, tipo };
    });
  }
  function parPadrao() { const o = ordenada(); return [o[o.length - 2] || o[0], o[o.length - 1]]; }
  const TIPOS = { entrada: ['Subiu', 'verde'], saida: ['Desceu', 'vermelho'], igual: ['Igual', 'cinza'], novo: ['Novo no relatório', 'azul'], saiu: ['Saiu do relatório', 'amarelo'] };

  function telaMov() {
    const o = ordenada();
    if (o.length < 2) return `<div class="card vazio">Para comparar é preciso ter pelo menos <b>2 relatórios</b>. Carregue o relatório de outro dia.</div>`;
    const [pa, pb] = parPadrao(); const A = porId(ES.a) || pa, B = porId(ES.b) || pb, m = ES.medida;
    const linhas = comparar(A, B, m);
    const ent = linhas.filter(x => x.d > 0), sai = linhas.filter(x => x.d < 0);
    const sEnt = ent.reduce((s, x) => s + x.d, 0), sSai = sai.reduce((s, x) => s + x.d, 0);
    const dias = Math.round((new Date(B.dataRef) - new Date(A.dataRef)) / 864e5);
    const lista = BUSCA.produtos(linhas.filter(x => !ES.mTipo || x.tipo === ES.mTipo || (ES.mTipo === 'mov' && x.d !== 0)), ES.mBusca, { texto: x => x.nome, codigo: x => x.cod, campo: 'esMBusca', base: linhas, manter: true })
      .sort({ d: (x, y) => Math.abs(y.d) - Math.abs(x.d), ent: (x, y) => y.d - x.d, sai: (x, y) => x.d - y.d, nome: (x, y) => x.nome.localeCompare(y.nome) }[ES.mOrd] || (() => 0));
    const top = (arr, cor) => { const mx = Math.max(1, ...arr.map(x => Math.abs(x.d))); return arr.slice(0, 10).map(x => `<div class="es-top clica" data-a="esProduto" data-v="${x.cod}"><span class="es-top-n" title="${esc(x.nome)}">${esc(x.nome)}</span><span class="es-top-b"><i style="width:${Math.max(2, Math.abs(x.d) / mx * 100)}%;background:var(--${cor})"></i></span><b class="${x.d > 0 ? 'es-pos' : 'es-neg'}">${sinal(x.d)}</b></div>`).join('') || '<div class="mini">Nenhum.</div>'; };
    // linha do tempo: soma da medida em cada relatório e a variação para o anterior
    const tot = o.map(r => ({ r, v: r.itens.reduce((s, it) => s + valor(it, m), 0) }));
    const mxT = Math.max(1, ...tot.map(t => Math.abs(t.v)));
    const opc = (sel) => o.slice().reverse().map(x => `<option value="${x.id}" ${x.id === sel.id ? 'selected' : ''}>${rotRel(x)}</option>`).join('');
    return `<div class="card pad es-comp">
      <div class="es-comp-l">
        <label class="es-rot">Comparar <select class="inp peq" id="esA" data-es="a">${opc(A)}</select></label>
        <label class="es-rot">com <select class="inp peq" id="esB" data-es="b">${opc(B)}</select></label>
        <label class="es-rot">Medida <select class="inp peq" id="esMed" data-es="medida">${Object.entries(MEDIDAS).map(([k, x]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${x.t}</option>`).join('')}</select></label>
        <div class="filtros"><button class="f" data-a="esAtalho" data-v="ult">Último × anterior</button><button class="f" data-a="esAtalho" data-v="tudo">Primeiro × último</button></div>
      </div>
      <div class="mini">${dBR(A.dataRef)} → ${dBR(B.dataRef)} · ${dias === 0 ? 'mesmo dia' : `${Math.abs(dias)} dia(s)`} · medida: <b>${MEDIDAS[m].t}</b> (${MEDIDAS[m].c})</div>
      ${A.id === B.id ? '<div class="aviso amarelo">Os dois relatórios escolhidos são o mesmo. Escolha datas diferentes.</div>' : A.dataRef > B.dataRef ? '<div class="aviso amarelo">O primeiro relatório é mais novo que o segundo: as entradas e saídas aparecem invertidas.</div>' : ''}
    </div>
    <div class="aviso azul" style="margin:14px 0">ℹ️ <span><b>Como ler:</b> o relatório da Hipolabor traz o saldo, não as notas de entrada e saída. Aqui, <b>entrada</b> é quanto o saldo subiu de um relatório para o outro e <b>saída</b> é quanto desceu. É a variação líquida: se no período entrou 1.000 e saiu 800, aparece +200.${m === 'ped' ? ' Na medida "Pedidos em carteira", subir = entraram pedidos novos; descer = pedidos atendidos ou cancelados.' : ''}</span></div>
    <div class="grade g4">
      <div class="card kpi"><div class="rot">Entradas (saldo subiu)</div><div class="val es-pos">${sinal(sEnt)}</div><div class="det">${ent.length} produto(s)</div></div>
      <div class="card kpi vermelho"><div class="rot">Saídas (saldo desceu)</div><div class="val">${sinal(sSai)}</div><div class="det">${sai.length} produto(s)</div></div>
      <div class="card kpi"><div class="rot">Variação líquida</div><div class="val">${sinal(sEnt + sSai)}</div><div class="det">soma de ${nf(tot.find(t => t.r.id === A.id).v)} → ${nf(tot.find(t => t.r.id === B.id).v)}</div></div>
      <div class="card kpi amarelo"><div class="rot">Sem mudança · novos · saíram</div><div class="val">${linhas.filter(x => x.tipo === 'igual').length} · ${linhas.filter(x => x.tipo === 'novo').length} · ${linhas.filter(x => x.tipo === 'saiu').length}</div><div class="det">"novo" = não estava no primeiro relatório</div></div>
    </div>
    <div class="grade g2" style="margin-top:16px">
      <div class="card pad"><h3>⬆️ Maiores entradas</h3>${top(ent.sort((x, y) => y.d - x.d), 'verde')}</div>
      <div class="card pad"><h3>⬇️ Maiores saídas</h3>${top(sai.sort((x, y) => x.d - y.d), 'vinho')}</div>
    </div>
    <div class="card pad" style="margin-top:16px"><h3>📈 ${MEDIDAS[m].t}: soma em cada relatório</h3>
      <div class="es-tempo">${tot.map((t, i) => { const d = i ? t.v - tot[i - 1].v : null; return `<div class="es-tempo-c ${t.r.id === A.id || t.r.id === B.id ? 'sel' : ''}" title="${rotRel(t.r)}: ${nf(t.v)}${d != null ? ' (' + sinal(d) + ')' : ''}"><span class="es-tempo-v">${nf(t.v)}</span><span class="es-tempo-b"><i style="height:${Math.max(2, Math.abs(t.v) / mxT * 100)}%" class="${t.v < 0 ? 'neg' : ''}"></i></span><span class="es-tempo-d ${d > 0 ? 'es-pos' : d < 0 ? 'es-neg' : ''}">${d == null ? '&nbsp;' : sinal(d)}</span><span class="es-tempo-x">${rotRel(t.r)}</span></div>`; }).join('')}</div></div>
    <div class="cab-sec" style="margin-top:18px"><div class="filtros">${[['', 'Todos'], ['mov', 'Só com movimento'], ['entrada', 'Subiu'], ['saida', 'Desceu'], ['igual', 'Igual'], ['novo', 'Novos'], ['saiu', 'Saíram']].map(([k, t]) => `<button class="f ${ES.mTipo === k ? 'on' : ''}" data-a="esFiltro" data-k="mTipo" data-v="${k}">${t}</button>`).join('')}</div>
      <select class="inp peq es-sel" id="esMOrd" data-es="mOrd">${[['d', 'Maior variação'], ['ent', 'Maiores entradas'], ['sai', 'Maiores saídas'], ['nome', 'Nome']].map(([k, t]) => `<option value="${k}" ${ES.mOrd === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <input class="inp busca es-busca" id="esMBusca" data-es="mBusca" placeholder="🔎 Código ou produto…" value="${esc(ES.mBusca)}" />
      <button class="btn peq" data-a="esCsv" data-v="mov">⬇️ CSV</button></div>
    <div class="card"><div class="tab-wrap"><table class="es-tab"><thead><tr><th>Código</th><th>Produto</th><th class="n">${rotRel(A)}</th><th class="n">${rotRel(B)}</th><th class="n">Entrada / saída</th><th class="n">%</th><th>Movimento</th></tr></thead><tbody>
      ${lista.map(x => `<tr class="clica" data-a="esProduto" data-v="${x.cod}"><td class="nowrap">${x.cod}</td><td>${esc(x.nome)}</td><td class="n">${nf(x.a)}</td><td class="n">${nf(x.b)}</td><td class="n forte ${x.d > 0 ? 'es-pos' : x.d < 0 ? 'es-neg' : ''}">${x.d ? sinal(x.d) : '0'}</td><td class="n">${x.pct == null ? '—' : (x.pct > 0 ? '+' : '') + x.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'}</td><td>${tag(...TIPOS[x.tipo])}</td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Nenhum produto com esse filtro.</td></tr>'}
    </tbody></table></div></div>`;
  }

  function telaRel() {
    const o = ordenada().reverse();
    return `<div class="card"><div class="tab-wrap"><table class="es-tab"><thead><tr><th>Data do relatório</th><th>Arquivo</th><th class="n">Produtos</th><th class="n">Liberado + a liberar</th><th class="n">Pedidos</th><th>Conferência com a linha "Total"</th><th>Carregado em</th><th></th></tr></thead><tbody>
      ${o.map(r => `<tr><td class="forte nowrap">${rotRel(r)}</td><td>${esc(r.arquivo)}</td><td class="n">${nf(r.itens.length)}</td><td class="n">${nf(r.itens.reduce((s, x) => s + x[2] + x[3], 0))}</td><td class="n">${nf(r.itens.reduce((s, x) => s + x[4], 0))}</td><td>${r.conferido === true && !r.difTotal ? tag('Confere', 'verde') : r.conferido === null ? tag('Sem linha Total', 'cinza') : tag('Diferente', 'amarelo')}</td><td class="nowrap mini">${new Date(r.carregadoEm).toLocaleString('pt-BR')}</td><td><button class="btn peq" data-a="esVerDia" data-v="${r.id}">Ver estoque</button></td></tr>`).join('')}
    </tbody></table></div></div>
    <p class="mini" style="margin-top:10px;line-height:1.6">Todos os relatórios ficam guardados neste computador e vão junto no backup, no 💾 Salvar e na pasta do OneDrive. O mesmo arquivo carregado duas vezes não é duplicado.</p>`;
  }

  function abrirProduto(cod) {
    const o = ordenada(), m = ES.medida;
    const serie = o.map(r => ({ r, it: r.itens.find(i => i[0] === cod) }));
    const ult = [...serie].reverse().find(s => s.it);
    if (!ult) return;
    const vals = serie.map(s => s.it ? valor(s.it, m) : null);
    const mx = Math.max(1, ...vals.filter(v => v != null).map(Math.abs));
    let acum = valor(ult.it, 'total');
    const fut = (ult.it[5] || []).map(f => { acum += f[0]; return [f[1], f[0], acum]; });
    modal(`<div class="m-topo">📦 ${esc(ult.it[1])}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
      <div class="info-grid"><div><span>Código</span><b>${cod}</b></div><div><span>Último relatório</span>${rotRel(ult.r)}</div><div><span>Liberado + a liberar</span><b>${nf(valor(ult.it, 'fisico'))}</b></div><div><span>Pedidos em carteira</span>${nf(ult.it[4])}</div><div><span>Total</span>${nf(valor(ult.it, 'total'))}</div><div><span>Saldo p/ venda</span>${nf(valor(ult.it, 'venda'))}</div></div>
      <div><div class="mini" style="margin-bottom:6px"><b>${MEDIDAS[m].t}</b> em cada relatório</div>
      <div class="es-tempo es-tempo-p">${serie.map((s, i) => { const v = vals[i], d = i && v != null && vals[i - 1] != null ? v - vals[i - 1] : null; return `<div class="es-tempo-c"><span class="es-tempo-v">${v == null ? '—' : nf(v)}</span><span class="es-tempo-b"><i style="height:${v == null ? 0 : Math.max(2, Math.abs(v) / mx * 100)}%" class="${v < 0 ? 'neg' : ''}"></i></span><span class="es-tempo-d ${d > 0 ? 'es-pos' : d < 0 ? 'es-neg' : ''}">${d == null ? '&nbsp;' : sinal(d)}</span><span class="es-tempo-x">${rotRel(s.r)}</span></div>`; }).join('')}</div></div>
      <div class="tab-wrap"><table class="es-tab"><thead><tr><th>Relatório</th><th class="n">Liberado</th><th class="n">A liberar</th><th class="n">Pedidos</th><th class="n">Total</th><th class="n">Saldo p/ venda</th><th class="n">Variação (${esc(MEDIDAS[m].t.toLowerCase())})</th></tr></thead><tbody>
        ${serie.map((s, i) => s.it ? `<tr><td class="nowrap">${rotRel(s.r)}</td><td class="n">${nf(s.it[2])}</td><td class="n">${nf(s.it[3])}</td><td class="n">${nf(s.it[4])}</td><td class="n">${nf(valor(s.it, 'total'))}</td><td class="n">${nf(valor(s.it, 'venda'))}</td><td class="n forte ${vals[i] - (vals[i - 1] ?? vals[i]) > 0 ? 'es-pos' : vals[i] - (vals[i - 1] ?? vals[i]) < 0 ? 'es-neg' : ''}">${i && vals[i - 1] != null ? sinal(vals[i] - vals[i - 1]) : '—'}</td></tr>` : `<tr><td class="nowrap">${rotRel(s.r)}</td><td colspan="6" class="mini">não estava neste relatório</td></tr>`).reverse().join('')}
      </tbody></table></div>
      ${fut.length ? `<div><div class="mini" style="margin-bottom:6px"><b>Liberações futuras</b> previstas no relatório de ${rotRel(ult.r)} (o saldo parte do Total ${nf(valor(ult.it, 'total'))})</div><div class="tab-wrap es-fut"><table class="es-tab"><thead><tr><th>Previsão</th><th class="n">Quantidade</th><th class="n">Saldo p/ venda acumulado</th></tr></thead><tbody>${fut.map(f => `<tr><td>${dBR(f[0])}</td><td class="n">${nf(f[1])}</td><td class="n ${f[2] < 0 ? 'es-neg' : ''}">${nf(f[2])}</td></tr>`).join('')}</tbody></table></div></div>` : '<div class="mini">Sem liberações futuras neste relatório.</div>'}
    </div><div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Fechar</button></div>`, 'largo');
  }

  function csv(qual) {
    const linhas = [];
    if (qual === 'dia') {
      const r = relDia();
      linhas.push(['Relatório', 'Código', 'Produto', 'Liberado', 'A liberar', 'Pedidos', 'Total', 'Liberações futuras', 'Saldo p/ venda', 'Situação']);
      r.itens.forEach(it => linhas.push([dBR(r.dataRef), it[0], it[1], it[2], it[3], it[4], valor(it, 'total'), somaFut(it), valor(it, 'venda'), situacao(it)[1]]));
      baixarCsv(`estoque-hipolabor-${r.dataRef}.csv`, linhas);
    } else {
      const [pa, pb] = parPadrao(); const A = porId(ES.a) || pa, B = porId(ES.b) || pb;
      linhas.push(['Código', 'Produto', `${MEDIDAS[ES.medida].t} em ${dBR(A.dataRef)}`, `em ${dBR(B.dataRef)}`, 'Entrada/saída', 'Movimento']);
      comparar(A, B, ES.medida).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).forEach(x => linhas.push([x.cod, x.nome, x.a, x.b, x.d, TIPOS[x.tipo][0]]));
      baixarCsv(`movimento-estoque-hipolabor-${A.dataRef}-a-${B.dataRef}.csv`, linhas);
    }
  }
  function baixarCsv(nome, linhas) {
    const txt = linhas.map(l => l.map(c => { const s = typeof c === 'number' ? String(c).replace('.', ',') : String(c ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n');
    baixar(nome, new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }));
  }

  /* ---------- ações e campos ---------- */
  Object.assign(ACOES, {
    esImportar: async () => { const fs = await escolherArquivo('.xlsx,.xls', true); if (fs && fs.length) await receberArquivos(fs); },
    esVisao: (b) => { ES.visao = b.dataset.v; render(); },
    esFiltro: (b) => { ES[b.dataset.k] = b.dataset.v; render(); },
    esProduto: (b) => abrirProduto(b.dataset.v),
    esCsv: (b) => csv(b.dataset.v),
    esVerDia: (b) => { ES.rel = b.dataset.v; ES.visao = 'dia'; render(); },
    esAtalho: (b) => { const o = ordenada(); if (b.dataset.v === 'tudo') { ES.a = o[0].id; ES.b = o[o.length - 1].id; } else { ES.a = ''; ES.b = ''; } render(); }
  });
  document.addEventListener('input', (e) => { const t = e.target; if (t.dataset && t.dataset.es && (t.dataset.es === 'busca' || t.dataset.es === 'mBusca')) { ES[t.dataset.es] = t.value; render(); } });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t.dataset || !t.dataset.es || t.dataset.es === 'busca' || t.dataset.es === 'mBusca') return;
    ES[t.dataset.es] = t.value;
    if (t.dataset.es === 'medida') localStorage.setItem('hipo_estoque_medida', t.value);
    render();
  });

  /* arrastar e soltar: relatórios de estoque são reconhecidos pelo conteúdo, em qualquer aba */
  const _soltar = soltarArquivos;
  soltarArquivos = async function (fs, acao, alvo) {
    if (!acao) {
      const plan = fs.filter(f => /\.(xlsx|xls)$/i.test(f.name)), est = [];
      for (const f of plan) { try { if (ehEstoque(await lerPlanilha(f))) est.push(f); } catch { } }
      if (est.length) { await receberArquivos(est); const resto = fs.filter(f => !est.includes(f)); if (resto.length) return _soltar(resto, acao, alvo); return; }
    }
    return _soltar(fs, acao, alvo);
  };

  window.vEstoque = vEstoque;
  window.HIPO_ESTOQUE = { iniciar, receber, paraBackup, lerRelatorio, ehEstoque, comparar, valor, lista: ordenada };
  iniciar().then(() => { if ((location.hash.slice(1) || '').startsWith('estoque')) render(); });
})();
