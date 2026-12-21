/* =====================================================================
   HIPOLABOR · TALÃO DE PEDIDO (.xlsx) para mandar ao cliente (pedido de 07/12/2026)
   Cruza a aba Produtos (política comercial importada) com a aba Estoque
   (relatório "ESTOQUE DE PRODUTO" mais recente). Mesmo layout do "PEDIDO IREMED.xlsx":
     CÓDIGO · PRINCÍPIO ATIVO · CONCENTRAÇÃO · APRESENTAÇÃO · EMBARQUE · UNIDADES POR CAIXA ·
     ESTOQUE dd/mm/aaaa · PRIORIT. CAIXA · PRIORIT. UNIDADE · QUANTIDADE (UN.) · TOTAL (R$)
   Regras confirmadas pelo usuário (07/12/2026):
     · todos os produtos da tabela, separados por categoria, na ordem da política;
     · preço da caixa e da unidade = colunas PRIORIT. CAIXA / PRIORIT. UNIDADE da política, sem conta nenhuma;
     · estoque = "SD P/ VENDA" da 1ª linha do produto no relatório = TOTAL (liberado + a liberar − pedidos)
       + a 1ª liberação futura (se houver). Sem liberação futura = TOTAL;
     · saldo zero ou negativo → "Sem estoque" (+ data prevista da próxima liberação, se houver);
     · TOTAL (R$) = QUANTIDADE (UN.) × PRIORIT. UNIDADE, fórmula do próprio Excel (o cliente preenche a quantidade).
   Não grava nem altera nenhum dado do sistema.
   ===================================================================== */
(function () {
  'use strict';
  const dBR = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';

  /* SD P/ VENDA da 1ª linha do produto. it = [código, descrição, liberado, a liberar, pedidos, [[qtd, dataISO], ...]] */
  function saldoParaVenda(it) {
    const total = it[2] + it[3] - it[4];
    const fut = it[5] || [];
    return fut.length ? total + fut[0][0] : total;
  }
  /* próxima liberação prevista (a partir da data do relatório) */
  function proximaLiberacao(it, dataRef) {
    const f = (it[5] || []).find(x => x[1] && x[1] >= dataRef) || (it[5] || []).find(x => x[1]);
    return f ? f[1] : '';
  }

  /* Diretrizes comerciais da Hipolabor: texto passado pelo usuário em 07/12/2026, copiado sem alterar.
     Vai a partir da 7ª linha do talão (logo abaixo do título).
     O aviso "INFORMAÇÃO CONFIDENCIAL / uso exclusivo da força de vendas" foi retirado a pedido do usuário
     (07/12/2026), porque o talão é enviado ao cliente. */
  const DIRETRIZES = `📌 DIRETRIZES COMERCIAIS – HIPOLABOR

1. CONDIÇÕES DE PAGAMENTO
Pedidos com prazos inferiores ao mínimo estabelecido para a respectiva condição comercial deverão ser submetidos à análise e aprovação prévia da Diretoria.

2. VALOR MÍNIMO POR PEDIDO
O valor mínimo estabelecido é de R$ 50.000,00 por pedido. Qualquer negociação abaixo desse limite deverá ser previamente consultada e autorizada pela Diretoria.

3. PEDIDOS COM ESTOQUE NEGATIVO
Para itens com estoque negativo, deverá ser respeitado o valor mínimo de R$ 5.000,00 por item.

4. QUANTIDADES E CAIXAS DE EMBARQUE
Os pedidos deverão priorizar quantidades equivalentes a múltiplos da caixa de embarque. Excepcionalmente, poderão ser consideradas quantidades correspondentes a 1/2 ou 1/4 da caixa. Quantidades diferentes desses padrões poderão estar sujeitas a condições comerciais e preços diferenciados.

IMPORTANTE: O cumprimento destas diretrizes é obrigatório para a condução das negociações e formalização dos pedidos. Qualquer exceção deverá ser previamente validada pela Diretoria.`;
  /* cada linha vira um parágrafo com o seu estilo (título, confidencial, item numerado, texto, importante) */
  function blocoDiretrizes() {
    const ls = DIRETRIZES.split('\n'); let conf = false;
    return ls.map((t, k) => {
      t = t.trim();
      if (!t) { conf = false; return { t: '' }; }
      if (k === 0) return { t, tipo: 'titulo' };
      if (/^🔒/.test(t)) { conf = true; return { t, tipo: 'conf' }; }
      if (conf) return { t, tipo: 'conf' };
      if (/^\d+\.\s/.test(t)) return { t, tipo: 'sec' };
      if (/^IMPORTANTE:/.test(t)) return { t, tipo: 'imp' };
      return { t, tipo: 'texto' };
    });
  }

  async function gerarTalao() {
    if (!window.XLSX) return aviso('A biblioteca do Excel não carregou. Recarregue a página.');
    if (!PROD.produtos.length) return aviso('Importe primeiro a política comercial na aba Produtos.');
    let rel = null;
    if (window.HIPO_ESTOQUE) { await HIPO_ESTOQUE.iniciar(); const l = HIPO_ESTOQUE.lista(); rel = l[l.length - 1] || null; }
    const est = new Map(rel ? rel.itens.map(it => [String(it[0]), it]) : []);
    const nomeVig0 = String(PROD.vigencia || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    const nomeArq = `talao-de-pedido-hipolabor${nomeVig0 ? '-' + nomeVig0 : ''}-${hoje()}.xlsx`;

    /* versão colorida no papel timbrado da Schibelgs (capa/js/planilha-timbrada.js, 07/12/2026) */
    if (window.SCHIBELGS_PLANILHA) {
      const linhas = []; let g = null, sem = 0, fora = 0;
      for (const p of PROD.produtos) {
        if ((p.grupo || '') !== g) { g = p.grupo || ''; linhas.push({ grupo: g.toUpperCase() || 'OUTROS' }); }
        const it = est.get(String(p.codigo));
        let estoque;
        if (!rel || !it) { estoque = { v: '—', e: 'centro' }; fora++; }
        else {
          const sd = saldoParaVenda(it);
          if (sd > 0) estoque = { v: sd, e: 'int' };
          else { const pl = proximaLiberacao(it, rel.dataRef); estoque = { v: 'Sem estoque' + (pl ? ' · prev. ' + dBR(pl) : ''), e: 'alerta' }; sem++; }
        }
        linhas.push({ cel: [
          { v: Number(p.codigo) || p.codigo, e: 'centro' }, { v: p.principio }, { v: p.concentracao, e: 'centro' }, { v: p.apresentacao },
          { v: p.embarque ?? '', e: 'int' }, { v: p.unidCaixa ?? '', e: 'int' }, estoque,
          { v: p.preco ?? '', e: 'rs' }, { v: p.precoUn ?? '', e: 'rs4' }, { v: '', e: 'entrada' },
          { f: 'IF(J{r}="","",J{r}*I{r})', e: 'rs' }] });
      }
      try {
        await SCHIBELGS_PLANILHA.baixar(nomeArq, {
          aba: 'Talão de pedido', congelar: false /* a pedido do usuário: a página inteira rola, sem cabeçalho fixo */, larguras: [11, 34, 16, 22, 10, 11, 30, 15, 15, 14, 17],
          titulo: 'TALÃO DE PEDIDO · HIPOLABOR',
          bloco: blocoDiretrizes(),
          subtitulo: `Política comercial: ${PROD.vigencia || '—'}` + (rel ? ` · Estoque: saldo para venda do relatório de ${dBR(rel.dataRef)}` : ' · Estoque: nenhum relatório carregado') + ' · Preencha a QUANTIDADE (UN.) nas células amarelas',
          campos: [[{ rot: 'CLIENTE:', c: 0, de: 1, ate: 5 }, { rot: 'DATA DO PEDIDO:', c: 6, de: 7, ate: 10 }], [{ rot: 'CNPJ:', c: 0, de: 1, ate: 5 }]],
          cabecalho: ['CÓDIGO', 'PRINCÍPIO ATIVO', 'CONCENTRAÇÃO', 'APRESENTAÇÃO', 'EMBARQUE', 'UNIDADES POR CAIXA', rel ? 'ESTOQUE ' + dBR(rel.dataRef) : 'ESTOQUE', 'PRIORIT. CAIXA', 'PRIORIT. UNIDADE', 'QUANTIDADE (UN.)', 'TOTAL (R$)'],
          linhas, total: { rotulo: 'TOTAL DO PEDIDO', colRotulo: 9, col: 10 }
        });
        aviso(`🧾 Talão de pedido gerado: ${PROD.produtos.length} produtos` + (rel ? ` · estoque de ${dBR(rel.dataRef)}` + (sem ? ` · ${sem} sem estoque` : '') + (fora ? ` · ${fora} fora do relatório de estoque` : '') : ' · sem relatório de estoque carregado'), 7000);
        return;
      } catch (e) { console.error(e); aviso('Não consegui gerar a versão colorida; vou gerar a simples. (' + (e.message || e) + ')', 6000); }
    }

    const TB =window.SCHIBELGS_TIMBRADO ? SCHIBELGS_TIMBRADO.linhasExcel() : [];
    const COLS = ['CÓDIGO', 'PRINCÍPIO ATIVO', 'CONCENTRAÇÃO', 'APRESENTAÇÃO', 'EMBARQUE', 'UNIDADES POR CAIXA',
      rel ? 'ESTOQUE ' + dBR(rel.dataRef) : 'ESTOQUE', 'PRIORIT. CAIXA', 'PRIORIT. UNIDADE', 'QUANTIDADE (UN.)', 'TOTAL (R$)'];
    const BL = blocoDiretrizes().map(b => [b.t]), NB = BL.length;
    const aoa = [...TB,
      ['TALÃO DE PEDIDO · HIPOLABOR'],
      ...BL,
      [`Política comercial: ${PROD.vigencia || '—'}` + (rel ? ` · Estoque: saldo para venda do relatório de ${dBR(rel.dataRef)}` : ' · Estoque: nenhum relatório carregado')],
      ['CLIENTE:'], ['CNPJ:'], ['DATA DO PEDIDO:'],
      [],
      COLS];
    const linhaCab = aoa.length; // nº (1-based) da linha de cabeçalho da tabela
    const tipos = []; // por linha da planilha: 'grupo' | 'prod'
    let grupo = null, semEst = 0, semRel = 0;
    for (const p of PROD.produtos) {
      if ((p.grupo || '') !== grupo) { grupo = p.grupo || ''; aoa.push([grupo.toUpperCase() || 'OUTROS']); tipos[aoa.length] = 'grupo'; }
      const it = est.get(String(p.codigo));
      let estoque;
      if (!rel || !it) { estoque = '—'; semRel++; }
      else {
        const sd = saldoParaVenda(it);
        if (sd > 0) estoque = sd;
        else { const pl = proximaLiberacao(it, rel.dataRef); estoque = 'Sem estoque' + (pl ? ' · prev. ' + dBR(pl) : ''); semEst++; }
      }
      aoa.push([Number(p.codigo) || p.codigo, p.principio, p.concentracao, p.apresentacao, p.embarque ?? '', p.unidCaixa ?? '', estoque, p.preco ?? '', p.precoUn ?? '', '', '']);
      tipos[aoa.length] = 'prod';
    }
    const primeira = linhaCab + 1, ultima = aoa.length;
    aoa.push([]);
    aoa.push(['', '', '', '', '', '', '', '', '', 'TOTAL DO PEDIDO', '']);
    const linhaTotal = aoa.length;

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const cel = (c, r) => ws[XLSX.utils.encode_cell({ c, r: r - 1 })];
    for (let r = primeira; r <= ultima; r++) {
      if (tipos[r] !== 'prod') continue;
      /* o SheetJS 0.18 só grava a fórmula se a célula tiver um valor: começa vazia, o Excel recalcula ao abrir */
      ws[XLSX.utils.encode_cell({ c: 10, r: r - 1 })] = { t: 's', v: '', f: `IF(J${r}="","",J${r}*I${r})`, z: '"R$" #,##0.00' };
      const e = cel(6, r); if (e && e.t === 'n') e.z = '#,##0';
      const pc = cel(7, r); if (pc && pc.t === 'n') pc.z = '"R$" #,##0.00';
      const pu = cel(8, r); if (pu && pu.t === 'n') pu.z = '"R$" #,##0.00##';
    }
    ws[XLSX.utils.encode_cell({ c: 10, r: linhaTotal - 1 })] = { t: 'n', v: 0, f: `SUM(K${primeira}:K${ultima})`, z: '"R$" #,##0.00' };
    const ref = XLSX.utils.decode_range(ws['!ref']); ref.e.c = Math.max(ref.e.c, 10); ws['!ref'] = XLSX.utils.encode_range(ref);
    ws['!cols'] = [10, 34, 16, 24, 10, 11, 22, 15, 15, 16, 16].map(wch => ({ wch }));
    const ult = COLS.length - 1;
    ws['!merges'] = [
      ...TB.map((l, r) => l.length ? { s: { r, c: 0 }, e: { r, c: ult } } : null).filter(Boolean),
      { s: { r: TB.length, c: 0 }, e: { r: TB.length, c: ult } },
      ...BL.map((_, k) => ({ s: { r: TB.length + 1 + k, c: 0 }, e: { r: TB.length + 1 + k, c: ult } })), // diretrizes
      { s: { r: TB.length + 1 + NB, c: 0 }, e: { r: TB.length + 1 + NB, c: ult } },
      ...[2, 3, 4].map(k => ({ s: { r: TB.length + NB + k, c: 1 }, e: { r: TB.length + NB + k, c: 5 } })), // campos do cliente para preencher
      ...tipos.map((t, r) => t === 'grupo' ? { s: { r: r - 1, c: 0 }, e: { r: r - 1, c: ult } } : null).filter(Boolean)
    ];
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: linhaCab - 1, c: 0 }, e: { r: ultima - 1, c: ult } }) };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Talão de pedido');
    const nomeVig = String(PROD.vigencia || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    XLSX.writeFile(wb, `talao-de-pedido-hipolabor${nomeVig ? '-' + nomeVig : ''}-${hoje()}.xlsx`);
    aviso(`🧾 Talão de pedido gerado: ${PROD.produtos.length} produtos` + (rel ? ` · estoque de ${dBR(rel.dataRef)}` + (semEst ? ` · ${semEst} sem estoque` : '') + (semRel ? ` · ${semRel} fora do relatório de estoque` : '') : ' · sem relatório de estoque carregado'), 7000);
  }

  /* ---------- aba "Talão de pedidos" (entre Estoque e Backup, 07/12/2026) ----------
     Só mostra a prévia do que vai para o Excel; não grava nada. */
  let estPronto = false;
  const prUn = (v) => v != null && v !== '' ? 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—';
  const prCx = (v) => v != null && v !== '' ? brl(v) : '—';
  const nInt = (v) => v != null && v !== '' ? Number(v).toLocaleString('pt-BR') : '—';

  function vTalao() {
    const cab = (sub, botao) => `<div class="cab-sec"><h2>Talão de pedidos</h2><span class="sub">${sub}</span>
      <div class="acoes">${botao ? '<button class="btn prim" data-a="talaoPedido" title="Planilha colorida no papel timbrado da Schibelgs para mandar ao cliente">🧾 Gerar talão (Excel)</button>' : ''}</div></div>`;
    if (window.HIPO_ESTOQUE && !estPronto) {
      HIPO_ESTOQUE.iniciar().then(() => { estPronto = true; if ((location.hash.slice(1) || '').startsWith('talao')) render(); });
      return cab('Produtos da política comercial × estoque', false) + '<div class="card vazio">Abrindo o estoque…</div>';
    }
    const prods = (typeof PROD !== 'undefined' && PROD.produtos) || [];
    const l = window.HIPO_ESTOQUE ? HIPO_ESTOQUE.lista() : [];
    const rel = l[l.length - 1] || null;
    const est = new Map(rel ? rel.itens.map(it => [String(it[0]), it]) : []);

    if (!prods.length) return cab('Produtos da política comercial × estoque', false) +
      `<div class="card vazio"><div style="font-size:34px">🧾</div><b>Ainda não há política comercial.</b><br>Importe a política na aba <a href="#produtos">Produtos</a>; o talão usa os produtos e os preços PRIORIT. CAIXA / PRIORIT. UNIDADE de lá.</div>`;

    /* situação de cada produto (mesma regra do Excel) */
    const linhas = prods.map(p => {
      const it = est.get(String(p.codigo));
      if (!rel || !it) return { p, k: 'fora' };
      const sd = saldoParaVenda(it);
      if (sd > 0) return { p, k: 'com', sd };
      return { p, k: 'sem', pl: proximaLiberacao(it, rel.dataRef) };
    });
    const cont = (k) => linhas.filter(x => x.k === k).length;
    const f = UI.fTalao || 'todos';
    const vis = linhas.filter(x => f === 'todos' || x.k === f);

    const sub = `Política: ${esc(PROD.vigencia || '—')}` + (rel ? ` · estoque de ${dBR(rel.dataRef)}` : ' · sem relatório de estoque');
    let h = cab(sub, true);
    h += `<div class="grade g4">
      <div class="card kpi"><div class="rot">Produtos na política</div><div class="val">${prods.length}</div><div class="det">${esc(PROD.vigencia || '')}</div></div>
      <div class="card kpi"><div class="rot">Estoque usado</div><div class="val">${rel ? dBR(rel.dataRef) : '—'}</div><div class="det">${rel ? 'saldo para venda (SD P/ VENDA)' : 'nenhum relatório carregado'}</div></div>
      <div class="card kpi"><div class="rot">Com estoque</div><div class="val">${cont('com')}</div><div class="det">saldo para venda maior que zero</div></div>
      <div class="card kpi vermelho"><div class="rot">Sem estoque</div><div class="val">${cont('sem')}</div><div class="det">${cont('fora') ? cont('fora') + ' fora do relatório de estoque' : 'saldo zero ou negativo'}</div></div>
    </div>`;
    if (!rel) h += `<div class="aviso amarelo">Nenhum relatório de estoque carregado: o talão sai com "—" na coluna de estoque. Carregue o relatório na aba <a href="#estoque">Estoque</a>.</div>`;

    const filtros = [['todos', 'Todos', prods.length], ['com', 'Com estoque', cont('com')], ['sem', 'Sem estoque', cont('sem')]];
    if (cont('fora')) filtros.push(['fora', 'Fora do relatório', cont('fora')]);
    h += `<div class="cab-sec"><div class="filtros">${filtros.map(([k, t, n]) => `<button class="f ${f === k ? 'on' : ''}" data-a="filtro" data-k="fTalao" data-v="${k}">${t} (${n})</button>`).join('')}</div>
      <span class="sub">Prévia do talão · o cliente preenche a QUANTIDADE (UN.) no Excel e o total é calculado lá</span></div>`;

    let g = null, corpo = '';
    for (const x of vis) {
      const p = x.p;
      if ((p.grupo || '') !== g) { g = p.grupo || ''; corpo += `<tr><td colspan="9" class="forte" style="background:#EAF0FB;color:#1E4FA3">${esc(g.toUpperCase() || 'OUTROS')}</td></tr>`; }
      const e = x.k === 'com' ? `<td class="n forte">${nInt(x.sd)}</td>`
        : x.k === 'sem' ? `<td><span class="tag vermelho">Sem estoque${x.pl ? ' · prev. ' + dBR(x.pl) : ''}</span></td>`
        : '<td style="text-align:center">—</td>';
      corpo += `<tr><td>${esc(p.codigo)}</td><td>${esc(p.principio)}</td><td>${esc(p.concentracao)}</td><td>${esc(p.apresentacao)}</td>
        <td class="n">${nInt(p.embarque)}</td><td class="n">${nInt(p.unidCaixa)}</td>${e}<td class="n">${prCx(p.preco)}</td><td class="n">${prUn(p.precoUn)}</td></tr>`;
    }
    h += `<div class="card"><div class="tab-wrap"><table class="tl-tab"><thead><tr><th>Código</th><th>Princípio ativo</th><th>Concentração</th><th>Apresentação</th>
      <th class="n">Embarque</th><th class="n">Un/cx</th><th>${rel ? 'Estoque ' + dBR(rel.dataRef) : 'Estoque'}</th><th class="n">Prior. caixa</th><th class="n">Prior. unidade</th></tr></thead>
      <tbody>${corpo || '<tr><td colspan="9" class="vazio">Nenhum produto neste filtro.</td></tr>'}</tbody></table></div></div>`;
    return h;
  }
  window.vTalao = vTalao;
  /* o sistema desenha a 1ª tela antes deste arquivo carregar: se abriu direto em #talao, redesenha */
  if ((location.hash.slice(1) || '').startsWith('talao')) render();

  Object.assign(ACOES, { talaoPedido: () => gerarTalao() });
  window.HIPO_TALAO = { gerarTalao, saldoParaVenda, proximaLiberacao, vTalao };
})();
