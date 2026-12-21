/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · estoque.js
   Aba "Estoque" → visão "Saldo do dia" e base dos relatórios guardados
   (a visão "Entradas e saídas" fica em estoque-mov.js).

   Origem: relatório "SALDO PRODUTOS: ESTOQUE - PEDIDOS - REPRESENTANTES"
   exportado pela Injex, em TXT (Código | Produto | Estoque Imediato) ou
   XLSX (1ª planilha, mesmas colunas). Antes era o arquivo separado
   04 - INJEX\ESTOQUE\dashboard_injex_estoque.html.

   - Só LEITURA: não altera notas, comissões nem regras.
   - Cada relatório vira um registro da coleção "estoque" do banco do
     Injex → vai para injex/injex_dados.json (pasta automática), para o
     backup e para a restauração. Histórico de até 60 relatórios.
   - Registro: { id, arquivo, origem:'txt'|'xlsx', dataRef (data do
     relatório, tirada do nome do arquivo ou da data do arquivo),
     modificadoEm, carregadoEm, total, itens: [[código, produto, estoque]] }
   - Produtos são comparados pelo CÓDIGO (só dígitos): o nome muda entre
     TXT (acentos viram "?") e XLSX (acentos vêm trocados e são corrigidos).
   - Quantidades: TXT "36.000" = 36 mil (no XLSX o mesmo item vem 36000).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { esc, toast, $, $$ } = OL;

  const POR_PAGINA = 25, MAX_RELATORIOS = 60;
  let dados = null;            // relatório em exibição, expandido
  let escolhido = '';          // id escolhido ('' = o mais novo)
  let filtrados = [], pagina = 1;

  const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
  const ROT = { positive: 'Positivo', negative: 'Negativo', zero: 'Zerado' };
  const CHIP = { positive: 'suc', negative: 'err', zero: 'neu' };

  /* ---------- normalização ---------- */
  function categoria(n) {
    const s = OL.semAcento(String(n)).toUpperCase();
    if (/AGULHA/.test(s)) return 'Agulhas';
    if (/SERINGA/.test(s)) return 'Seringas';
    if (/CATETER|CATH|SCALP|DISPOSITIVO/.test(s)) return 'Cateteres e dispositivos';
    if (/LUVA/.test(s)) return 'Luvas';
    if (/EQUIPO|EXTENSOR|TORNEIRA|CONEX|TUBO/.test(s)) return 'Conexões e equipos';
    if (/GAZE|ALGOD|CURATIVO|COMPRESS/.test(s)) return 'Curativos';
    if (/MASCARA|AVENTAL|TOUCA|PROPE/.test(s)) return 'EPI';
    if (/COLETOR|BOLSA|URINA/.test(s)) return 'Coletores';
    if (/LANCETA|LANCET/.test(s)) return 'Lancetas';
    return 'Outros';
  }
  /** Quantidade: número do XLSX como está; texto "1.234.567" / "-1.145.112" sem separador de milhar. */
  function qtd(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = String(v || '').trim().replace(/\./g, '').replace(/,/g, '.');
    return Number(s) || 0;
  }
  /** Acentos do XLSX da Injex vêm como katakana de meia largura (ex.: "VﾁCUO"); volta para "VÁCUO". */
  const consertar = (s) => String(s || '').replace(/[｡-ﾟ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFF61 + 0xA1)).replace(/\s+/g, ' ').trim();
  const codigo = (v) => OL.soDigitos(typeof v === 'number' ? String(Math.round(v)) : v);
  const fmtCod = (d) => (/^\d{10}$/.test(d) ? d.replace(/(\d)(\d{3})(\d{3})(\d{3})/, '$1.$2.$3.$4') : d);
  const situacao = (q) => (q > 0 ? 'positive' : q < 0 ? 'negative' : 'zero');

  /* ---------- leitura ---------- */
  function lerTxt(texto) {
    const out = [];
    for (const linha of texto.replace(/^﻿/, '').split(/\r?\n/)) {
      const c = linha.split('\t');
      if (c.length < 3) continue;
      const bruto = (c[0] || '').trim();
      const name = consertar(c.length >= 4 ? c[2] : c[1]);
      if (!bruto || !name || !/^\d/.test(bruto)) continue;
      out.push([codigo(bruto), name, qtd(c[c.length - 1])]);
    }
    return out;
  }
  function lerXlsx(buf) {
    const wb = XLSX.read(buf, { type: 'array' });
    for (const sn of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
      const h = rows.findIndex((r, i) => i < 10 && r.some((c) => /estoque\s*imediato/i.test(String(c))));
      if (h < 0) continue;
      const cab = rows[h].map((c) => OL.semAcento(String(c)).toLowerCase().trim());
      const cQ = cab.findIndex((c) => /estoque\s*imediato/.test(c));
      let cN = cab.findIndex((c) => /produto|descri/.test(c)); if (cN < 0) cN = 1;
      let cC = cab.findIndex((c) => /^(cod|c.?digo|cigo)/.test(c)); if (cC < 0) cC = 0;
      const out = [];
      for (const r of rows.slice(h + 1)) {
        const bruto = r[cC], name = consertar(r[cN]);
        if (bruto === '' || bruto == null || !name || !/^\d/.test(String(bruto).trim())) continue;
        out.push([codigo(bruto), name, qtd(r[cQ])]);
      }
      if (out.length) return out;
    }
    return [];
  }
  let carregandoLib = null;
  function bibliotecaXlsx() {
    if (window.XLSX) return Promise.resolve();
    return (carregandoLib = carregandoLib || new Promise((ok, erro) => {
      const s = document.createElement('script');
      s.src = 'bibliotecas/xlsx.min.js'; s.onload = ok;
      s.onerror = () => { carregandoLib = null; erro(new Error('Não consegui abrir bibliotecas/xlsx.min.js (leitor de planilhas).')); };
      document.head.appendChild(s);
    }));
  }
  async function decodificar(arq) {
    const buf = await arq.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch { return new TextDecoder('windows-1252').decode(buf); }
  }
  const z = (n) => String(n).padStart(2, '0');
  const isoLocal = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
  /** Data do relatório: "retrato 18 11", "retrato_13_11", "12 11 2026" no nome; senão a data do arquivo. */
  function dataDoRelatorio(nome, modificado) {
    const mod = modificado ? new Date(modificado) : new Date();
    const m = String(nome || '').replace(/\.[a-z0-9]+$/i, '').match(/(?:^|\D)(\d{1,2})[ _.\-](\d{1,2})(?:[ _.\-](\d{4}))?(?=\D|$)/);
    if (m && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) {
      const ano = m[3] ? +m[3] : mod.getFullYear() - (+m[2] > mod.getMonth() + 1 + 1 ? 1 : 0);
      const dia = `${ano}-${z(m[2])}-${z(m[1])}`;
      return isoLocal(mod).slice(0, 10) === dia ? isoLocal(mod) : dia + 'T12:00';
    }
    return isoLocal(mod);
  }
  const assinatura = (itens) => itens.map((i) => i[0] + ':' + i[2]).join('|');

  async function receber(arquivos) {
    const validos = arquivos.filter((f) => /\.(txt|xlsx|xls)$/i.test(f.name));
    if (!validos.length) return toast('Escolha o relatório de estoque em TXT ou XLSX.', 'erro', 6000);
    if (validos.some((f) => /\.xlsx?$/i.test(f.name))) {
      try { await bibliotecaXlsx(); } catch (e) { return toast(e.message, 'erro', 8000); }
    }
    // repetido = mesmo dia e mesmos saldos (dias diferentes com saldos iguais ficam: mostram "sem movimento")
    const chave = (dataRef, itens) => String(dataRef).slice(0, 10) + '#' + assinatura(itens);
    const L = lista(), assin = new Set(L.map((r) => chave(r.dataRef, r.itens || [])));
    const novos = [], repetidos = [], falhas = [];
    for (const f of validos) {
      let itens = [];
      try { itens = /\.txt$/i.test(f.name) ? lerTxt(await decodificar(f)) : lerXlsx(await f.arrayBuffer()); }
      catch (e) { console.warn(f.name, e); }
      if (!itens.length) { falhas.push(f.name); continue; }
      const dataRef = dataDoRelatorio(f.name, f.lastModified), a = chave(dataRef, itens);
      if (assin.has(a)) { repetidos.push(f.name); continue; }
      assin.add(a);
      novos.push({ id: OL.uid('es'), arquivo: f.name, origem: /\.txt$/i.test(f.name) ? 'txt' : 'xlsx', dataRef, modificadoEm: f.lastModified ? new Date(f.lastModified).toISOString() : null, carregadoEm: OL.agoraISO(), total: itens.length, itens });
    }
    if (novos.length) await guardar(novos);
    const partes = [];
    if (novos.length) partes.push(`✓ ${novos.length} relatório(s) salvo(s) nos dados do Injex`);
    if (repetidos.length) partes.push(`${repetidos.length} repetido(s) ignorado(s) (mesmo dia e mesmos saldos de um já guardado)`);
    if (falhas.length) partes.push(`${falhas.length} sem produtos reconhecidos: ${falhas.join(', ')}`);
    toast(partes.join(' · '), falhas.length && !novos.length ? 'erro' : novos.length ? 'ok' : 'info', 7000);
    $('#esBusca').value = ''; $('#esCat').value = ''; $('#esSit').value = ''; $('#esOrdem').value = 'default';
    escolhido = ''; dados = null;
    OL.app.render();
  }

  /* ---------- coleção ---------- */
  const ordenar = (a, b) => String(a.dataRef).localeCompare(String(b.dataRef)) || String(a.modificadoEm || a.carregadoEm).localeCompare(String(b.modificadoEm || b.carregadoEm));
  function normalizar(r) {
    let mudou = false;
    if (!r.dataRef) { r.dataRef = dataDoRelatorio(r.arquivo, r.modificadoEm || r.carregadoEm); mudou = true; }
    if (!r.origem) { r.origem = /\.txt$/i.test(r.arquivo) ? 'txt' : 'xlsx'; mudou = true; }
    if ((r.itens || []).some((i) => /\D/.test(i[0]))) { r.itens = r.itens.map(([c, n, q]) => [codigo(c), consertar(n), qtd(q)]); mudou = true; }
    return mudou;
  }
  /** Relatórios guardados, do mais antigo ao mais novo (pela data do relatório). */
  const lista = () => (Array.isArray(OL.DB.estoque) ? [...OL.DB.estoque].sort(ordenar) : []);

  async function guardar(novos) {
    if (!Array.isArray(OL.DB.estoque)) OL.DB.estoque = [];
    OL.DB.estoque.push(...novos);
    OL.DB.estoque.sort(ordenar);
    let saiu = 0;
    while (OL.DB.estoque.length > MAX_RELATORIOS) { OL.DB.estoque.shift(); saiu++; }
    for (const r of novos) OL.db.auditar('estoque_carregado', `${r.arquivo} · relatório de ${OL.fmtDH(r.dataRef)} · ${r.total} produtos`);
    if (saiu) OL.db.auditar('estoque_historico_limite', `${saiu} relatório(s) mais antigo(s) saíram do histórico (limite ${MAX_RELATORIOS})`);
    escolhido = ''; dados = null;
    await OL.db.salvar('estoque', 'auditoria');
  }

  /** Melhor nome de cada código: o mais recente sem "?" (o TXT perde os acentos). */
  function nomes() {
    const m = new Map();
    for (const r of lista()) for (const [c, n] of r.itens || []) { const a = m.get(c); if (!a || !/\?/.test(n) || /\?/.test(a)) m.set(c, n); }
    return m;
  }
  const mapa = (r) => new Map((r.itens || []).map(([c, , q]) => [c, q]));

  function relatorioAtual() {
    const L = lista();
    if (!L.length) return null;
    const r = (escolhido && L.find((x) => x.id === escolhido)) || L[L.length - 1];
    if (dados && dados.id === r.id) return dados;
    const N = nomes();
    return { id: r.id, arquivo: r.arquivo, dataRef: r.dataRef, carregadoEm: r.carregadoEm,
      produtos: (r.itens || []).map(([code, name, stock]) => { const nm = N.get(code) || name; return { code: fmtCod(code), name: nm, stock, category: categoria(nm), status: situacao(stock) }; }) };
  }

  /* ---------- tela "Saldo do dia" ---------- */
  const rotRel = (r) => `${OL.fmtDH(r.dataRef)} · ${r.arquivo}`;

  function render() {
    dados = relatorioAtual();
    const tem = !!(dados && dados.produtos && dados.produtos.length);
    const L = lista(), selR = $('#esRel');
    selR.classList.toggle('hidden', L.length < 2);
    selR.innerHTML = [...L].reverse().map((r, i) => `<option value="${esc(r.id)}"${dados && r.id === dados.id ? ' selected' : ''}>${i === 0 ? 'Mais recente · ' : ''}${esc(rotRel(r))}</option>`).join('');
    $('#esVazio').classList.toggle('hidden', tem);
    $$('.es-com-dados').forEach((e) => e.classList.toggle('hidden', !tem));
    if (OL.estoqueMov) OL.estoqueMov.render();
    renderRelatorios();
    if (!tem) return;
    const P = dados.produtos, total = P.length;
    $('#esArquivo').innerHTML = `Relatório de <b>${esc(OL.fmtDH(dados.dataRef))}</b> · ${esc(dados.arquivo)} · ${fmt(total)} itens`;
    const deHoje = String(dados.dataRef).slice(0, 10) === OL.hoje();
    const antigo = L.length && dados.id !== L[L.length - 1].id;
    $('#esData').textContent = antigo ? 'Relatório anterior (histórico)' : deHoje ? 'Atualizado hoje' : 'Último relatório é de ' + OL.fmtD(dados.dataRef) + ' · carregue o de hoje';
    $('#esData').className = 'chip ' + (antigo ? 'c-inf' : deHoje ? 'c-suc' : 'c-war');
    const cats = {}; P.forEach((p) => (cats[p.category] = (cats[p.category] || 0) + 1));
    const ord = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    const sel = $('#esCat'), atual = sel.value;
    sel.innerHTML = '<option value="">Todas as categorias</option>' + ord.map(([c]) => `<option${c === atual ? ' selected' : ''}>${esc(c)}</option>`).join('');
    filtrar();
  }

  function filtrar() {
    if (!dados) return;
    const cat = $('#esCat').value, st = $('#esSit').value, o = $('#esOrdem').value;
    filtrados = BUSCA.produtos(dados.produtos.filter((p) => (!cat || p.category === cat) && (!st || p.status === st)), $('#esBusca').value, { texto: (p) => p.name, codigo: (p) => p.code, campo: 'esBusca', base: dados.produtos });
    if (o === 'desc') filtrados.sort((a, b) => b.stock - a.stock);
    if (o === 'asc') filtrados.sort((a, b) => a.stock - b.stock);
    if (o === 'name') filtrados.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    pagina = 1; tabela();
  }

  function tabela() {
    const ini = (pagina - 1) * POR_PAGINA, parte = filtrados.slice(ini, ini + POR_PAGINA);
    $('#esLista').innerHTML = parte.length
      ? `<table><thead><tr><th>Código</th><th>Produto</th><th>Categoria</th><th>Situação</th><th class="num">Estoque imediato</th></tr></thead><tbody>${parte.map((p) =>
          `<tr class="es-clic" data-cod="${esc(OL.soDigitos(p.code))}" title="Ver entradas e saídas deste produto"><td class="nowrap">${esc(p.code)}</td><td>${esc(p.name)}</td><td class="nowrap">${esc(p.category)}</td><td>${OL.chip(ROT[p.status].toUpperCase(), CHIP[p.status])}</td><td class="num es-q ${p.status}">${fmt(p.stock)}</td></tr>`).join('')}</tbody></table>`
      : OL.vazio('🔎', 'Nenhum produto encontrado com esses filtros.');
    $('#esPagInfo').textContent = filtrados.length ? `Exibindo ${ini + 1}–${Math.min(ini + POR_PAGINA, filtrados.length)} de ${fmt(filtrados.length)} produtos` : '';
    $('#esAnt').disabled = pagina <= 1;
    $('#esProx').disabled = ini + POR_PAGINA >= filtrados.length;
  }

  function exportarCsv() {
    if (!filtrados.length) return toast('Nada para exportar.', 'aviso');
    const linhas = filtrados.map((p) => [p.code, p.name, p.category, ROT[p.status], p.stock]);
    OL.estoque.csv('INJEX_estoque_' + OL.hoje() + '.csv', ['Código', 'Produto', 'Categoria', 'Situação', 'Estoque imediato'], linhas);
  }
  /* Impressão / PDF (14/12/2026, pedido do usuário): sai a lista INTEIRA, e não só os 25 produtos da página da tela.
     Com filtro ou pesquisa, saem todos os produtos filtrados, e o filtro aparece no cabeçalho. */
  function htmlImpressao() {
    const rot = (id) => { const e = $('#' + id); return e.value ? e.options[e.selectedIndex].text : ''; };
    const busca = $('#esBusca').value.trim();
    const filtros = [busca && 'pesquisa "' + busca + '"', rot('esCat'), rot('esSit') && 'saldo ' + rot('esSit').toLowerCase()].filter(Boolean).join(' · ');
    const n = filtrados.length, total = dados.produtos.length;
    return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>INJEX_estoque_${esc(String(dados.dataRef).slice(0, 10))}</title><style>
      @page { size: A4 portrait; }
      body { font: 10.5px "Segoe UI", Arial, sans-serif; color: #111; margin: 0; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      h1 { font-size: 16px; margin: 0 0 2px; } .sub { color: #555; margin: 0 0 8px; }
      table { width: 100%; border-collapse: collapse; } th, td { padding: 4px 6px; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
      th { background: #EEF1F8; font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em; } .num { text-align: right; } .nw, .num { white-space: nowrap; }
      .negative { color: #B3261E; font-weight: 700; } .zero { color: #666; }
      thead { display: table-header-group; } tr { break-inside: avoid; page-break-inside: avoid; } .rod { margin-top: 8px; color: #555; }
    </style></head><body>
      <h1>Estoque Injex · Detalhamento de produtos</h1>
      <p class="sub">Relatório de ${esc(OL.fmtDH(dados.dataRef))} · ${n === total ? fmt(n) + ' produtos' : fmt(n) + ' de ' + fmt(total) + ' produtos'}${filtros ? ' · Filtro: ' + esc(filtros) : ''} · emitido em ${new Date().toLocaleString('pt-BR')}</p>
      <table><thead><tr><th>Código</th><th>Produto</th><th>Categoria</th><th>Situação</th><th class="num">Estoque imediato</th></tr></thead><tbody>
      ${filtrados.map((p) => `<tr><td class="nw">${esc(p.code)}</td><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td class="${p.status}">${ROT[p.status]}</td><td class="num ${p.status}">${fmt(p.stock)}</td></tr>`).join('')}
      </tbody></table>
      <p class="rod">Fim da lista: ${fmt(n)} produto(s).</p>
    </body></html>`;
  }
  function imprimir() {
    if (!dados || !filtrados.length) return toast('Nada para imprimir.', 'aviso');
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open(); doc.write(htmlImpressao()); doc.close();
    if (window.SCHIBELGS_TIMBRADO) SCHIBELGS_TIMBRADO.aplicarEm(doc); // papel timbrado em todas as folhas
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } finally { setTimeout(() => fr.remove(), 60000); } }, 300);
  }
  function csv(nome, cab, linhas) {
    const txt = cab.join(';') + '\n' + linhas.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    OL.baixar(nome, '﻿' + txt, 'text/csv;charset=utf-8');
  }

  /* ---------- tela "Relatórios guardados" ---------- */
  function renderRelatorios() {
    const el = $('#esRelLista'); if (!el) return;
    const L = lista().reverse();
    el.innerHTML = L.length ? `<table><thead><tr><th>Data do relatório</th><th>Arquivo</th><th>Tipo</th><th class="num">Produtos</th><th>Carregado em</th></tr></thead><tbody>${L.map((r) =>
      `<tr><td class="nowrap"><input type="datetime-local" class="es-dt" data-id="${esc(r.id)}" value="${esc(String(r.dataRef).slice(0, 16))}" title="Corrija aqui se a data tirada do nome do arquivo estiver errada"></td><td>${esc(r.arquivo)}</td><td>${OL.chip(String(r.origem || '').toUpperCase(), r.origem === 'txt' ? 'neu' : 'inf')}</td><td class="num">${fmt(r.total || (r.itens || []).length)}</td><td class="nowrap">${esc(OL.fmtDH(r.carregadoEm))}</td></tr>`).join('')}</tbody></table>`
      : OL.vazio('🗂️', 'Nenhum relatório guardado ainda.');
  }
  async function mudarData(id, valor) {
    const r = (OL.DB.estoque || []).find((x) => x.id === id);
    if (!r || !valor || valor === String(r.dataRef).slice(0, 16)) return;
    const antes = r.dataRef;
    r.dataRef = valor;
    OL.db.auditar('estoque_data_alterada', `${r.arquivo}: ${OL.fmtDH(antes)} → ${OL.fmtDH(valor)}`, { id, dataRef: antes });
    await OL.db.salvar('estoque', 'auditoria');
    toast('✓ Data do relatório corrigida'); dados = null; OL.app.render();
  }

  /* ---------- visões da aba ---------- */
  function mostrarVisao(v) {
    $$('#esVisoes [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $$('.es-visao').forEach((s) => s.classList.toggle('hidden', s.id !== 'esV-' + v));
    if (v === 'mov' && OL.estoqueMov) OL.estoqueMov.render();
  }

  async function init() {
    OL.ligarDrop($('#dropEstoque'), receber, '.txt,.xlsx,text/plain');
    $('#esCarregar').onclick = async () => { const f = await OL.escolherArquivos('.txt,.xlsx,text/plain', true); if (f.length) receber(f); };
    ['esBusca', 'esCat', 'esSit', 'esOrdem'].forEach((id) => $('#' + id).addEventListener('input', filtrar));
    $('#esAnt').onclick = () => { if (pagina > 1) { pagina--; tabela(); } };
    $('#esProx').onclick = () => { if (pagina * POR_PAGINA < filtrados.length) { pagina++; tabela(); } };
    $('#esCsv').onclick = exportarCsv;
    $('#esImprimir').onclick = imprimir;
    $('#esRel').addEventListener('change', (e) => { const L = lista(); escolhido = e.target.value === (L[L.length - 1] || {}).id ? '' : e.target.value; render(); });
    $('#esVisoes').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) mostrarVisao(b.dataset.v); });
    $('#esRelLista').addEventListener('change', (e) => { const i = e.target.closest('.es-dt'); if (i) mudarData(i.dataset.id, i.value); });
    $('#esLista').addEventListener('click', (e) => { const tr = e.target.closest('[data-cod]'); if (tr && OL.estoqueMov) OL.estoqueMov.abrirProduto(tr.dataset.cod); });
    if (OL.estoqueMov) OL.estoqueMov.init();
    // relatório carregado antes da unificação (ficava só no navegador): passa para os dados do Injex
    try {
      const v = await OL.db.sistemaGet('estoque');
      if (v && Array.isArray(v.produtos) && v.produtos.length) {
        const itens = v.produtos.map((p) => [codigo(p.code), consertar(p.name), qtd(p.stock)]);
        if (!lista().some((r) => r.arquivo === v.arquivo && assinatura(r.itens || []) === assinatura(itens))) await guardar([{ id: OL.uid('es'), arquivo: v.arquivo, origem: 'txt', dataRef: dataDoRelatorio(v.arquivo, v.carregadoEm), modificadoEm: null, carregadoEm: v.carregadoEm, total: itens.length, itens }]);
        await OL.db.sistemaSet('estoque', null);
      }
    } catch (e) { console.warn('Estoque antigo não pôde ser migrado', e); }
    // relatórios guardados antes desta versão: ganham data do relatório e código só com dígitos
    if ((OL.DB.estoque || []).map(normalizar).some(Boolean)) await OL.db.salvar('estoque');
    if (!$('#p-estoque').classList.contains('hidden')) render();
  }

  /** Junta relatórios de duas origens (sem perder nenhum), para a pasta não apagar os deste navegador. */
  function mesclar(daPasta, local) {
    const out = Array.isArray(daPasta) ? [...daPasta] : [];
    for (const r of (local || [])) if (!out.some((x) => x.id === r.id)) out.push(r);
    return out.sort(ordenar).slice(-MAX_RELATORIOS);
  }

  OL.estoque = { init, render, htmlImpressao, lerTxt, lerXlsx, mesclar, lista, mapa, nomes, categoria, fmtCod, fmt, csv, dataDoRelatorio, consertar, situacao, mostrarVisao };
})(window.OL);
