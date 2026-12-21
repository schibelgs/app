/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · products.js
   Cadastro de produtos e histórico de versões da tabela de preços.

   INTERPRETAÇÃO DA PLANILHA (confirmada pelo usuário):
   as colunas com cabeçalho 10% / 3% / 2% / 1% são FAIXAS DE COMISSÃO e os
   valores nelas são o PREÇO DE VENDA que dá direito àquela faixa.
   Ex.: luva 85491 → 3% se vendida a R$ 17,40; 2% a R$ 17,10; 1% a R$ 16,80.
   A faixa de 4% está excluída: se aparecer numa planilha, é ignorada e
   o usuário é avisado.

   Cada importação gera uma VERSÃO imutável (tabelas[]) com data de
   vigência. Notas fiscais usam a versão vigente na data de emissão,
   preservando o histórico dos cálculos.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, numBR, fmtD, normCod, norm, r4, toast, confirmar, modal, $, chip, vazio } = OL;

  /* ---------------- leitura da planilha ---------------- */
  /** Lê o cabeçalho e devolve o mapa de colunas. */
  function mapearCabecalho(linha) {
    const map = { faixas: {}, faixasIgnoradas: [] };
    linha.forEach((v, i) => {
      if (v == null || v === '') return;
      const t = norm(v);
      if (typeof v === 'number' && v > 0 && v < 1) { // 0.1 / 0.03 ...
        const p = Math.round(v * 1000) / 10;
        (DB.config.faixasPermitidas.includes(p) ? (map.faixas[p] = i) : map.faixasIgnoradas.push(p));
        return;
      }
      const mp = t.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
      if (mp) {
        const p = parseFloat(mp[1].replace(',', '.'));
        (DB.config.faixasPermitidas.includes(p) ? (map.faixas[p] = i) : map.faixasIgnoradas.push(p));
        return;
      }
      if (/^COD/.test(t)) map.codigo = i;
      else if (/^DESCRI/.test(t)) map.descricao = i;
      else if (/EMBALAGEM\s*COMERCIAL/.test(t)) map.embComercial = i;
      else if (/^EMBALAGEM$|^EMB\.?$|^UN(ID)?/.test(t)) map.embalagem = i;
      else if (/TRANSPORTE/.test(t)) map.caixaTransp = i;
      else if (/^QUANT/.test(t)) map.quant = i;
      else if (/^TOTAL/.test(t)) map.total = i;
    });
    return map;
  }

  /**
   * Interpreta uma planilha da tabela de preços.
   * @returns {{itens, observacoes, avisos, faixas, linhasLidas}}
   */
  function lerPlanilha(arrayBuffer) {
    const wb = XLSX.read(arrayBuffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    let iCab = linhas.findIndex((l) => l.some((c) => /^C[OÓ]D/i.test(String(c).trim())) && l.some((c) => /DESCRI/i.test(String(c))));
    if (iCab < 0) throw new Error('Não encontrei o cabeçalho (colunas "Código" e "Descrição").');
    const map = mapearCabecalho(linhas[iCab]);
    const avisos = [];
    if (map.faixasIgnoradas.length) avisos.push(`Colunas de faixa ignoradas por não serem permitidas: ${map.faixasIgnoradas.map((p) => p + '%').join(', ')}.`);
    const faltam = DB.config.faixasPermitidas.filter((p) => map.faixas[p] == null);
    if (faltam.length) avisos.push(`Faixas não encontradas na planilha: ${faltam.map((p) => p + '%').join(', ')}.`);
    if (map.codigo == null || map.descricao == null) throw new Error('Colunas obrigatórias "Código" e "Descrição" não identificadas.');

    const itens = [], observacoes = [], vistos = new Map();
    for (let i = iCab + 1; i < linhas.length; i++) {
      const l = linhas[i];
      const cod = normCod(l[map.codigo]);
      const txt = l.map((c) => String(c).trim()).filter(Boolean).join(' ');
      if (!cod) { if (txt) observacoes.push(txt.replace(/^=>\s*/, '').replace(/\s+/g, ' ')); continue; }
      if (!/^[0-9A-Z.\-/]+$/.test(cod)) { if (txt) observacoes.push(txt.replace(/^=>\s*/, '')); continue; }
      const precos = {};
      for (const p of DB.config.faixasPermitidas) {
        const ci = map.faixas[p];
        const v = ci == null ? '' : l[ci];
        const n = typeof v === 'number' ? v : OL.parseNum(v);
        precos[p] = v === '' || v == null || !(n > 0) ? null : r4(n);
      }
      const item = {
        codigo: cod,
        descricao: String(l[map.descricao] || '').trim(),
        embalagem: String(map.embalagem != null ? l[map.embalagem] : '').trim(),
        precos,
        embComercial: String(map.embComercial != null ? l[map.embComercial] : '').trim(),
        caixaTransp: String(map.caixaTransp != null ? l[map.caixaTransp] : '').replace(/\s+/g, ' ').trim(),
        linhaPlanilha: i + 1
      };
      if (!Object.values(precos).some((v) => v != null)) avisos.push(`Linha ${i + 1} (código ${cod}): nenhum preço preenchido.`);
      // conferência de ordem: preço de faixa maior deve ser >= preço de faixa menor
      const defs = DB.config.faixasPermitidas.filter((p) => precos[p] != null).sort((a, b) => b - a);
      for (let k = 1; k < defs.length; k++) if (precos[defs[k]] > precos[defs[k - 1]]) avisos.push(`Código ${cod}: preço da faixa ${defs[k]}% maior que o da faixa ${defs[k - 1]}% — conferir.`);
      if (vistos.has(cod)) avisos.push(`Código ${cod} repetido nas linhas ${vistos.get(cod)} e ${i + 1}; mantida a última.`);
      vistos.set(cod, i + 1);
      const j = itens.findIndex((x) => x.codigo === cod);
      if (j >= 0) itens[j] = item; else itens.push(item);
    }
    if (!itens.length) throw new Error('Nenhum produto encontrado abaixo do cabeçalho.');
    return { itens, observacoes, avisos, faixas: Object.keys(map.faixas).map(Number).sort((a, b) => b - a), linhasLidas: linhas.length };
  }

  /* ---------------- versões e consulta por data ---------------- */
  const tabelasOrdenadas = () => [...DB.tabelas].sort((a, b) => (a.vigencia + a.importadoEm).localeCompare(b.vigencia + b.importadoEm));
  /** Versão da tabela vigente numa data (ISO). Se a data for anterior à 1ª vigência, usa a 1ª e sinaliza. */
  function tabelaNaData(dataISO) {
    const T = tabelasOrdenadas();
    if (!T.length) return null;
    let escolhida = null;
    for (const t of T) if (t.vigencia <= dataISO) escolhida = t;
    return escolhida ? { tabela: escolhida, anterior: false } : { tabela: T[0], anterior: true };
  }
  /** Preços de um produto vigentes numa data. */
  function precosNaData(codigo, dataISO) {
    const r = tabelaNaData(dataISO || OL.hoje());
    if (!r) return null;
    const c = normCod(codigo);
    const it = r.tabela.itens.find((x) => x.codigo === c);
    if (!it) return { tabela: r.tabela, anterior: r.anterior, item: null };
    return { tabela: r.tabela, anterior: r.anterior, item: it };
  }
  const produto = (codigo) => DB.produtos.find((p) => p.codigo === normCod(codigo));

  /** Grava uma nova versão e atualiza o cadastro atual sem apagar nada. */
  function aplicarVersao(lido, { nome, arquivo, vigencia, tipo = 'importacao', obs = '' }) {
    const versao = {
      id: OL.uid('tab'), nome, arquivo, vigencia, tipo, obs,
      importadoEm: OL.agoraISO(), qtdProdutos: lido.itens.length,
      faixas: lido.faixas, observacoes: lido.observacoes, avisos: lido.avisos,
      itens: lido.itens
    };
    DB.tabelas.push(versao);
    const codigosNovos = new Set(lido.itens.map((i) => i.codigo));
    const ultima = tabelasOrdenadas().at(-1);
    const ehVigenteMaisRecente = ultima.id === versao.id;
    let novos = 0, alterados = 0;
    for (const it of lido.itens) {
      const p = produto(it.codigo);
      if (!p) { DB.produtos.push({ ...it, situacao: 'ativo', tabelaId: versao.id, criadoEm: OL.agoraISO(), atualizadoEm: OL.agoraISO() }); novos++; continue; }
      if (!ehVigenteMaisRecente) continue; // versão retroativa não altera o cadastro atual
      const mudou = JSON.stringify(p.precos) !== JSON.stringify(it.precos) || p.descricao !== it.descricao;
      Object.assign(p, { descricao: it.descricao, embalagem: it.embalagem, precos: it.precos, embComercial: it.embComercial, caixaTransp: it.caixaTransp, tabelaId: versao.id, atualizadoEm: OL.agoraISO(), situacao: p.situacao === 'inativo' ? 'inativo' : 'ativo' });
      if (mudou) alterados++;
    }
    let fora = 0;
    if (ehVigenteMaisRecente) for (const p of DB.produtos) if (!codigosNovos.has(p.codigo) && p.situacao === 'ativo') { p.situacao = 'fora da tabela'; fora++; }
    OL.db.auditar('tabela_importada', `${nome} · vigência ${fmtD(vigencia)} · ${lido.itens.length} produtos (${novos} novos, ${alterados} alterados, ${fora} fora da tabela)`);
    return { versao, novos, alterados, fora };
  }

  /* ---------------- importação (tela) ---------------- */
  let PENDENTE = null;
  async function importarArquivo(files) {
    const f = files.find((x) => /\.(xlsx|xls|xlsm|csv)$/i.test(x.name));
    if (!f) return toast('Envie a planilha em Excel (.xlsx).', 'erro');
    if (!OL.precisa('XLSX', 'de leitura de Excel (SheetJS)')) return;
    try {
      const lido = lerPlanilha(await f.arrayBuffer());
      const m = f.name.match(/(\d{2})[-_.](\d{2})[-_.](\d{4})/);
      const vig = m ? `${m[3]}-${m[2]}-${m[1]}` : OL.hoje();
      PENDENTE = { lido, arquivo: f.name, vigencia: vig };
      mostrarPrevia();
    } catch (e) { console.error(e); toast('Não consegui ler a planilha: ' + e.message, 'erro', 8000); }
  }
  function mostrarPrevia() {
    const el = $('#prodPrevia');
    if (!PENDENTE) { el.innerHTML = ''; return; }
    const { lido, arquivo, vigencia } = PENDENTE;
    const atuais = new Map(DB.produtos.map((p) => [p.codigo, p]));
    const novos = lido.itens.filter((i) => !atuais.has(i.codigo)).length;
    const alterados = lido.itens.filter((i) => atuais.has(i.codigo) && JSON.stringify(atuais.get(i.codigo).precos) !== JSON.stringify(i.precos)).length;
    const saem = DB.produtos.filter((p) => p.situacao === 'ativo' && !lido.itens.some((i) => i.codigo === p.codigo)).length;
    const porFaixa = DB.config.faixasPermitidas.map((p) => `${p}%: <b>${lido.itens.filter((i) => i.precos[p] != null).length}</b>`).join(' · ');
    const dup = DB.tabelas.find((t) => t.arquivo === arquivo);
    const retro = DB.tabelas.length > 0 && tabelasOrdenadas().at(-1).vigencia > vigencia;
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>Prévia da importação · ${esc(arquivo)}</h3>
      <p>${lido.itens.length} produtos lidos · ${novos} novos${retro ? ' · versão histórica (não altera o cadastro atual)' : ` · ${alterados} com preço alterado · ${saem} sairão da tabela (serão mantidos como "fora da tabela")`}</p></div></div>
      <div class="card-b">
        ${retro ? `<div class="alert a-inf">🕘 Vigência anterior à tabela atual: será gravada como versão <b>histórica</b>. O cadastro atual de produtos não muda; ela só vale para NFs emitidas no período dela (NFs com faixa provisória serão reavaliadas).</div>` : ''}
        ${dup ? `<div class="alert a-war">♻️ Um arquivo com este nome já foi importado em ${OL.fmtDH(dup.importadoEm)}. Importar de novo cria outra versão (nada é apagado).</div>` : ''}
        ${lido.avisos.length ? `<div class="alert a-war"><div><b>Pontos para conferir (${lido.avisos.length}):</b><ul>${lido.avisos.slice(0, 15).map((a) => `<li>${esc(a)}</li>`).join('')}${lido.avisos.length > 15 ? `<li>… e mais ${lido.avisos.length - 15}</li>` : ''}</ul></div></div>` : '<div class="alert a-suc">✅ Estrutura validada sem alertas.</div>'}
        <div class="alert a-inf">Produtos com preço por faixa → ${porFaixa}</div>
        <div class="form-row">
          <div class="field"><label>Nome da versão *</label><input id="tabNome" value="${esc(arquivo.replace(/\.[^.]+$/, ''))}"></div>
          <div class="field"><label>Início da vigência *</label><input id="tabVig" type="date" value="${vigencia}"></div>
          <div class="field" style="flex:2"><label>Observação</label><input id="tabObs" placeholder="opcional"></div>
        </div>
        ${lido.observacoes.length ? `<details class="mt-s"><summary>Observações/condições da tabela (${lido.observacoes.length})</summary><ul class="obs">${lido.observacoes.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></details>` : ''}
        <div class="row mt"><button class="btn btn-o" id="tabCancelar">Cancelar</button><span class="spacer"></span><button class="btn btn-p" id="tabSalvar">💾 Salvar nova versão da tabela</button></div>
      </div>
      <div class="tbl-wrap" style="max-height:360px">${tabelaItens(lido.itens.slice(0, 300))}</div></div>`;
    $('#tabCancelar').onclick = () => { PENDENTE = null; mostrarPrevia(); };
    $('#tabSalvar').onclick = async () => {
      const nome = $('#tabNome').value.trim(), vig = $('#tabVig').value;
      if (!nome || !vig) return toast('Informe nome e início da vigência.', 'erro');
      const r = aplicarVersao(PENDENTE.lido, { nome, arquivo: PENDENTE.arquivo, vigencia: vig, obs: $('#tabObs').value.trim() });
      PENDENTE = null;
      mostrarPrevia();
      OL.notas && OL.notas.reavaliarItensSemFaixa();
      await OL.db.salvar('tabelas', 'produtos', 'notas', 'auditoria');
      toast(`✓ Tabela salva: ${r.versao.qtdProdutos} produtos (${r.novos} novos, ${r.alterados} alterados).`);
      OL.app.render();
    };
  }
  function tabelaItens(itens) {
    return `<table><thead><tr><th>Código</th><th>Descrição</th><th>Emb.</th>${DB.config.faixasPermitidas.map((p) => `<th class="num">${p}%</th>`).join('')}<th>Emb. comercial</th><th>Cx. transporte</th></tr></thead><tbody>
      ${itens.map((i) => `<tr><td><b>${esc(i.codigo)}</b></td><td class="wrap">${esc(i.descricao)}</td><td>${esc(i.embalagem)}</td>${DB.config.faixasPermitidas.map((p) => `<td class="num">${i.precos[p] != null ? numBR(i.precos[p]) : '<span class="muted">—</span>'}</td>`).join('')}<td>${esc(i.embComercial)}</td><td class="wrap">${esc(i.caixaTransp)}</td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------------- produtos sem correspondência ---------------- */
  /** Itens de NF cujo código não existe no cadastro. */
  function semCorrespondencia() {
    const m = new Map();
    for (const n of DB.notas) for (const it of n.itens || []) {
      if (it.produtoCodigo) continue;
      const k = normCod(it.codigo);
      const x = m.get(k) || { codigo: it.codigo, descricao: it.descricao, nfs: new Set(), valor: 0 };
      x.nfs.add(n.numero); x.valor += it.vProd; m.set(k, x);
    }
    return [...m.values()];
  }

  /* ---------------- tela ---------------- */
  let filtro = { q: '', sit: 'ativo', faixa: '' };
  function render() {
    const el = $('#prodLista');
    if (!el) return;
    // em ordem alfabética; com busca, primeiro os que combinam melhor (medida antes de embalagem)
    const ordem = DB.produtos.filter((p) => (!filtro.sit || p.situacao === filtro.sit) && (!filtro.faixa || p.precos[filtro.faixa] != null)).sort((a, b) => a.descricao.localeCompare(b.descricao));
    const L = BUSCA.produtos(ordem, filtro.q, { texto: (p) => p.descricao, campo: 'prodBusca', base: DB.produtos });
    $('#prodResumo').innerHTML = `${DB.produtos.length} produtos no cadastro · ${DB.produtos.filter((p) => p.situacao === 'ativo').length} ativos · ${DB.tabelas.length} versão(ões) de tabela`;
    el.innerHTML = !DB.produtos.length
      ? vazio('📦', 'Nenhum produto cadastrado. Importe a planilha "TABELA DE PREÇOS … REPRESENTANTE.xlsx" acima.')
      : !L.length ? vazio('🔎', 'Nenhum produto encontrado com esses filtros.')
        : `<table><thead><tr><th>Código</th><th>Descrição</th><th>Emb.</th>${DB.config.faixasPermitidas.map((p) => `<th class="num" title="Preço de venda que dá direito a ${p}% de comissão">Preço ${p}%</th>`).join('')}<th>Emb. comercial</th><th>Cx. transporte</th><th>Situação</th><th></th></tr></thead><tbody>
        ${L.slice(0, 500).map((p) => `<tr><td><b>${esc(p.codigo)}</b></td><td class="wrap">${esc(p.descricao)}</td><td>${esc(p.embalagem)}</td>
          ${DB.config.faixasPermitidas.map((f) => `<td class="num">${p.precos[f] != null ? numBR(p.precos[f]) : '<span class="muted">—</span>'}</td>`).join('')}
          <td>${esc(p.embComercial)}</td><td class="wrap small">${esc(p.caixaTransp)}</td>
          <td>${chip(p.situacao, p.situacao === 'ativo' ? 'suc' : p.situacao === 'inativo' ? 'neu' : 'war')}</td>
          <td><button class="btn btn-o btn-sm" data-editar-prod="${esc(p.codigo)}">✏️ Editar</button></td></tr>`).join('')}
        </tbody></table>${L.length > 500 ? `<p class="muted pad">Mostrando 500 de ${L.length}. Refine a pesquisa.</p>` : ''}`;
    el.querySelectorAll('[data-editar-prod]').forEach((b) => (b.onclick = () => editar(b.dataset.editarProd)));

    // versões
    const T = tabelasOrdenadas().reverse();
    $('#prodVersoes').innerHTML = T.length ? `<table><thead><tr><th>Versão</th><th>Tipo</th><th>Vigência</th><th>Importada em</th><th class="num">Produtos</th><th>Arquivo</th></tr></thead><tbody>
      ${T.map((t, i) => `<tr><td><b>${esc(t.nome)}</b> ${i === 0 ? chip('vigente', 'suc') : ''}</td><td>${t.tipo === 'ajuste' ? chip('ajuste manual', 'war') : chip('importação', 'pri')}</td><td>${fmtD(t.vigencia)}</td><td>${OL.fmtDH(t.importadoEm)}</td><td class="num">${t.qtdProdutos}</td><td class="small">${esc(t.arquivo || '—')}${t.obs ? `<div class="muted">${esc(t.obs)}</div>` : ''}</td></tr>`).join('')}</tbody></table>`
      : vazio('🗂️', 'Nenhuma versão importada.');

    const sc = semCorrespondencia();
    $('#prodSemCorresp').innerHTML = sc.length ? `<div class="alert a-war">⚠️ ${sc.length} código(s) de produto presentes em notas fiscais não existem no cadastro. Associe-os em Notas Fiscais → Detalhes.</div>
      <table><thead><tr><th>Código NF</th><th>Descrição na NF</th><th>NFs</th><th class="num">Valor</th></tr></thead><tbody>${sc.map((x) => `<tr><td><b>${esc(x.codigo)}</b></td><td class="wrap">${esc(x.descricao)}</td><td>${[...x.nfs].join(', ')}</td><td class="num">${brl(x.valor)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="alert a-suc">✅ Todos os produtos das notas fiscais importadas foram localizados no cadastro.</div>';
  }

  /** Edição de produto. Mudança de preço cria uma versão "ajuste manual" (histórico preservado). */
  function editar(codigo) {
    const p = produto(codigo);
    if (!p) return;
    const fx = DB.config.faixasPermitidas;
    const d = modal(`<div class="m-h"><h3>Editar produto ${esc(p.codigo)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b">
        <div class="form-grid2">
          <div class="field" style="grid-column:1/-1"><label>Descrição *</label><input id="eDesc" value="${esc(p.descricao)}"></div>
          <div class="field"><label>Embalagem</label><input id="eEmb" value="${esc(p.embalagem)}"></div>
          <div class="field"><label>Situação</label><select id="eSit">${['ativo', 'fora da tabela', 'inativo'].map((s) => `<option ${s === p.situacao ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          ${fx.map((f) => `<div class="field"><label>Preço faixa ${f}% (R$)</label><input id="eP${f}" inputmode="decimal" value="${p.precos[f] != null ? numBR(p.precos[f], 2) : ''}" placeholder="sem preço"></div>`).join('')}
          <div class="field"><label>Embalagem comercial</label><input id="eEc" value="${esc(p.embComercial)}"></div>
          <div class="field"><label>Caixa de transporte</label><input id="eCx" value="${esc(p.caixaTransp)}"></div>
          <div class="field"><label>Vigência do novo preço</label><input id="eVig" type="date" value="${OL.hoje()}"></div>
          <div class="field"><label>Motivo da alteração</label><input id="eMot" placeholder="ex.: negociação especial"></div>
        </div>
        <p class="muted small mt-s">Alterar preço cria uma nova versão "ajuste manual" da tabela com a vigência informada. Notas emitidas antes dessa data continuam usando o preço antigo.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="eSalvar">💾 Salvar</button></div>`, { largura: 'm' });
    $('#eSalvar', d).onclick = async () => {
      const desc = $('#eDesc', d).value.trim();
      if (!desc) return toast('A descrição é obrigatória.', 'erro');
      const novos = {};
      for (const f of fx) { const v = $('#eP' + f, d).value.trim(); novos[f] = v ? r4(OL.parseNum(v)) : null; if (v && !(novos[f] > 0)) return toast(`Preço da faixa ${f}% inválido.`, 'erro'); }
      const antes = JSON.parse(JSON.stringify(p));
      const mudouPreco = JSON.stringify(novos) !== JSON.stringify(p.precos);
      Object.assign(p, { descricao: desc, embalagem: $('#eEmb', d).value.trim(), situacao: $('#eSit', d).value, embComercial: $('#eEc', d).value.trim(), caixaTransp: $('#eCx', d).value.trim(), precos: novos, atualizadoEm: OL.agoraISO() });
      if (mudouPreco) {
        const vig = $('#eVig', d).value || OL.hoje();
        const base = tabelaNaData(vig);
        const itens = base ? base.tabela.itens.map((i) => ({ ...i })) : [];
        const k = itens.findIndex((i) => i.codigo === p.codigo);
        const novoItem = { codigo: p.codigo, descricao: p.descricao, embalagem: p.embalagem, precos: novos, embComercial: p.embComercial, caixaTransp: p.caixaTransp };
        if (k >= 0) itens[k] = novoItem; else itens.push(novoItem);
        aplicarVersao({ itens, observacoes: base ? base.tabela.observacoes : [], avisos: [], faixas: fx }, { nome: `Ajuste manual · ${p.codigo}`, arquivo: '', vigencia: vig, tipo: 'ajuste', obs: $('#eMot', d).value.trim() });
      }
      OL.db.auditar('produto_editado', `${p.codigo} · ${desc}${mudouPreco ? ' · preços alterados' : ''}`, antes);
      await OL.db.salvar('produtos', 'tabelas', 'auditoria');
      d.close(); toast('✓ Produto salvo'); render();
    };
  }

  function exportar() {
    if (!OL.precisa('XLSX', 'de Excel (SheetJS)')) return;
    const fx = DB.config.faixasPermitidas;
    const linhas = DB.produtos.map((p) => {
      const o = { 'Código': p.codigo, 'Descrição': p.descricao, 'Embalagem': p.embalagem };
      fx.forEach((f) => (o[`Preço faixa ${f}%`] = p.precos[f]));
      Object.assign(o, { 'Embalagem comercial': p.embComercial, 'Caixa transporte': p.caixaTransp, 'Situação': p.situacao });
      return o;
    });
    OL.io.exportarExcel('olimed-produtos', [{ nome: 'Produtos', linhas }]);
  }

  function init() {
    OL.ligarDrop($('#dropTabela'), importarArquivo, '.xlsx,.xls,.xlsm');
    $('#prodBusca').addEventListener('input', (e) => { filtro.q = e.target.value; render(); });
    $('#prodSit').addEventListener('change', (e) => { filtro.sit = e.target.value; render(); });
    $('#prodFaixa').addEventListener('change', (e) => { filtro.faixa = e.target.value; render(); });
    $('#prodExportar').onclick = exportar;
  }

  OL.prod = { init, render, lerPlanilha, aplicarVersao, tabelaNaData, precosNaData, produto, semCorrespondencia, tabelasOrdenadas, importarArquivo };
})(window.OL);
