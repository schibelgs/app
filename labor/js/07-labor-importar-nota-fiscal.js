/* ================== IMPORTAR PEDIDO PELA NOTA FISCAL (DANFE) — 08/12/2026 ==================
   Pedido do usuário: importar pela nota fiscal, e não mais pelo espelho do pedido.
   Motivo: o espelho só traz a data do pedido e a condição (ex.: 28/35); as parcelas eram estimadas a partir
   da data do pedido e saíam com vencimento errado (ex.: pedido 716326 → 30/11, quando a NF 219149 diz 02/12).
   A DANFE traz a data de emissão e as duplicatas (número, vencimento e valor) exatamente como a Labor cobra,
   então as parcelas passam a ser as da nota, sem cálculo. A comissão segue a regra configurada (3% · base da regra).
   Leitura feita pela posição do texto no PDF (pdf.js), no modelo de DANFE emitido pela Labor Import. */

function ehDanfe(paginas) {
  const t = (paginas[0] || []).map(i => String(i.s)).join(' ');
  return /DANFE/i.test(t) && /CHAVE DE ACESSO/i.test(t);
}

function parseDanfeLabor(paginas) {
  const avisos = [];
  const tx = (i) => String(i.s || '').trim();
  const num = (s) => { s = String(s ?? '').replace(/R\$|\s/g, ''); if (!/\d/.test(s)) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? n : null; };
  const iso = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const RE_DIN = /^-?[\d.]+,\d{2}$/, RE_DATA = /^\d{2}\/\d{2}\/\d{4}$/, RE_CNPJ = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$|^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
  const P1 = (paginas[0] || []).filter(i => tx(i));
  const todos = paginas.flatMap(p => p.filter(i => tx(i)));
  const textoTodo = paginas.map(p => p.filter(i => tx(i)).sort((a, b) => b.y - a.y || a.x - b.x).map(tx).join(' ')).join('\n');
  /* valor impresso logo abaixo de um rótulo (mesma coluna, até ~16 pt abaixo) */
  const rotulos = (re) => P1.filter(i => re.test(tx(i))).sort((a, b) => b.y - a.y);
  const abaixo = (rot, re) => {
    if (!rot) return '';
    const c = P1.filter(i => i !== rot && i.y < rot.y - 2 && i.y > rot.y - 17 && Math.abs(i.x - rot.x) < 75 && re.test(tx(i)))
      .sort((a, b) => (rot.y - a.y) - (rot.y - b.y) || Math.abs(a.x - rot.x) - Math.abs(b.x - rot.x));
    return c[0] ? tx(c[0]) : '';
  };
  const valor = (re) => num(abaixo(rotulos(re)[0], RE_DIN));

  const nf = {
    numero: ((todos.map(tx).find(s => /^N[º°.]?\s*\d{6,9}$/.test(s)) || '').match(/(\d+)$/) || [])[1]?.replace(/^0+/, '') || '',
    serie: ((todos.map(tx).find(s => /^S[ÉE]RIE\s*\d+/i.test(s)) || '').match(/(\d+)/) || [])[1] || '',
    chave: (todos.map(i => soDig(tx(i))).find(d => d.length === 44)) || '',
    emissao: iso(abaixo(rotulos(/^DATA D[AE] EMISS[ÃA]O/i)[0], RE_DATA)),
    emitente: /LABOR IMPORT/i.test(textoTodo) ? 'Labor Import' : '',
    cliente: {}, pedidosVenda: [], duplicatas: [], itens: [],
    produtos: valor(/^VALOR TOTAL DOS PRODUTOS/i), frete: valor(/^VALOR DO FRETE/i) || 0, seguro: valor(/^VALOR DO SEGURO/i) || 0,
    desconto: valor(/^DESCONTO$/i) || 0, outras: valor(/^OUTRAS DESPESAS/i) || 0, ipi: valor(/^VALOR DO IPI/i) || 0,
    st: valor(/^VALOR DO ICMS SUBST/i) || 0, total: valor(/^VALOR TOTAL DA NOTA/i)
  };
  /* destinatário: bloco abaixo de NOME/RAZÃO SOCIAL (o primeiro de cima para baixo) */
  const rNome = rotulos(/^NOME\s*\/\s*RAZ[ÃA]O SOCIAL/i)[0];
  const vNome = rNome && P1.filter(i => i.y < rNome.y - 2 && i.y > rNome.y - 17 && Math.abs(i.x - rNome.x) < 10).sort((a, b) => b.y - a.y)[0];
  const cnpjDest = vNome && P1.find(i => Math.abs(i.y - vNome.y) <= 2.5 && RE_CNPJ.test(tx(i)));
  const rMun = rotulos(/^MUNIC[IÍ]PIO$/i)[0], rUf = rMun && P1.find(i => /^UF$/i.test(tx(i)) && Math.abs(i.y - rMun.y) <= 2.5);
  nf.cliente = {
    nome: vNome ? tx(vNome) : '', cnpj: cnpjDest ? soDig(tx(cnpjDest)) : '',
    endereco: abaixo(rotulos(/^ENDERE[ÇC]O$/i)[0], /./), bairro: abaixo(rotulos(/^BAIRRO/i)[0], /./), cep: abaixo(rotulos(/^CEP$/i)[0], /^\d{5}-?\d{3}$/),
    cidade: abaixo(rMun, /./), uf: abaixo(rUf, /^[A-Z]{2}$/)
  };
  /* pedido(s) de venda nas informações complementares */
  const mPed = /Pedido\(s\) de Venda:\s*([\d\s/,;e]+)/i.exec(textoTodo);
  if (mPed) nf.pedidosVenda = [...new Set(mPed[1].match(/\d{4,}/g) || [])];

  /* FATURA / DUPLICATAS: cada duplicata é uma coluna (número, vencimento, valor), às vezes numa linha só */
  const rFat = rotulos(/^(FATURA|DUPLICATA)/i)[0];
  if (rFat) {
    const fimY = (P1.filter(i => i.y < rFat.y - 2 && /^C[ÁA]LCULO DO IMPOSTO/i.test(tx(i))).sort((a, b) => b.y - a.y)[0] || { y: rFat.y - 60 }).y;
    const zona = P1.filter(i => i !== rFat && i.y < rFat.y - 1 && i.y > fimY + 1).sort((a, b) => a.x - b.x);
    /* 08/12/2026 (regra do usuário): quadro FATURA sem nenhuma data de vencimento = venda À VISTA
       (ex.: NF 222023 traz só "002000222023 / 10990.74", o número da fatura e o valor total, sem data) */
    nf.faturaVazia = !zona.some(i => /\d{2}\/\d{2}\/\d{4}/.test(tx(i)));
    const vFat = zona.map(i => tx(i)).map(s => RE_DIN.test(s) ? num(s) : /^\d+\.\d{2}$/.test(s) ? Number(s) : null).filter(v => v != null);
    if (nf.faturaVazia && vFat.length) nf.valorFatura = vFat.reduce((s, v) => s + v, 0);
    const cols = [];
    for (const i of zona) { const c = cols.find(c => Math.abs(c.x - i.x) < 25); if (c) c.its.push(i); else cols.push({ x: i.x, its: [i] }); }
    for (const c of cols) {
      let cur = null;
      const tokens = c.its.sort((a, b) => b.y - a.y).flatMap(i => tx(i).split(/\s+/));
      for (const t of tokens) {
        if (/^\d{1,3}(\/\d{1,3})?$/.test(t) && !RE_DIN.test(t)) { cur = { num: t, venc: '', valor: null }; nf.duplicatas.push(cur); }
        else if (RE_DATA.test(t)) { if (!cur || cur.venc) { cur = { num: '', venc: '', valor: null }; nf.duplicatas.push(cur); } cur.venc = iso(t); }
        else if (RE_DIN.test(t) && cur && cur.valor == null) cur.valor = num(t);
      }
    }
    nf.duplicatas = nf.duplicatas.filter(d => d.venc && d.valor > 0).sort((a, b) => a.venc.localeCompare(b.venc) || (parseInt(a.num, 10) || 0) - (parseInt(b.num, 10) || 0));
  }

  /* itens: colunas pelo cabeçalho "COD. PROD" de cada página */
  const COLS = [['codigo', /^COD\.?\s*PROD/i], ['descricao', /^DESCRI/i], ['ncm', /^NCM/i], ['cst', /^CST$/i], ['cfop', /^CFOP$/i], ['un', /^UN$/i], ['qtd', /^QUANT/i], ['preco', /^V\.?\s*UNIT/i], ['total', /^V\.?\s*TOTAL/i], ['bc', /^BC\.?\s*ICMS/i], ['icms', /^V\.?\s*ICMS/i], ['ipi', /^V\.?\s*IPI/i], ['aliq', /^A\.?\s*ICMS/i]];
  paginas.forEach(pg => {
    const its = pg.filter(i => tx(i));
    const hCod = its.find(i => /^COD\.?\s*PROD/i.test(tx(i))); if (!hCod) return;
    const cols = its.filter(i => Math.abs(i.y - hCod.y) <= 3).sort((a, b) => a.x - b.x).map(h => { const c = COLS.find(([, re]) => re.test(tx(h))); return c ? { k: c[0], x: h.x } : null; }).filter(Boolean);
    const fim = its.filter(i => i.y < hCod.y && /^C[ÁA]LCULO DO ISSQN|^DADOS ADICIONAIS/i.test(tx(i))).sort((a, b) => b.y - a.y)[0];
    const corpo = its.filter(i => i.y < hCod.y - 3 && (!fim || i.y > fim.y + 2) && !/^[-\s]+$/.test(tx(i)));
    const col = (x) => { let k = cols[0].k; for (const c of cols) if (x >= c.x - 6) k = c.k; return k; };
    const L = []; for (const i of corpo.sort((a, b) => b.y - a.y || a.x - b.x)) { const l = L.find(l => Math.abs(l.y - i.y) <= 2.5); if (l) l.its.push(i); else L.push({ y: i.y, its: [i] }); }
    let ult = null;
    for (const l of L) {
      const r = {}; for (const i of l.its.sort((a, b) => a.x - b.x)) { const k = col(i.x); r[k] = r[k] ? r[k] + ' ' + tx(i) : tx(i); }
      if (r.codigo && /^\d{4}$/.test(r.cfop || '') && num(r.qtd) != null) {
        ult = { codigo: r.codigo.trim(), descricao: (r.descricao || '').trim(), un: r.un || '', qtd: num(r.qtd), preco: num(r.preco), total: num(r.total), ipi: num(r.ipi) || 0, st: 0, completa: false };
        nf.itens.push(ult);
      } else if (ult && !ult.completa && r.descricao) {
        /* continuação da descrição (o DANFE quebra a palavra no meio); para no lote/validade */
        const resto = r.descricao.split(/\s*-\s*LOTE:/i)[0];
        if (resto && !/LOTE:|VALID/i.test(resto)) ult.descricao += resto;
        if (/LOTE:/i.test(r.descricao)) ult.completa = true;
      }
    }
  });
  nf.itens.forEach(it => { delete it.completa; it.descricao = it.descricao.replace(/\s+/g, ' ').trim(); });

  /* conferências */
  if (!nf.numero) avisos.push('Número da nota não encontrado.');
  if (!nf.emissao) avisos.push('Data de emissão não encontrada.');
  if (!nf.emitente) avisos.push('Esta nota não parece ser da Labor Import. Confira antes de salvar.');
  if (!nf.cliente.cnpj || !nf.cliente.nome) avisos.push('Dados do cliente (destinatário) incompletos.');
  if (nf.total == null) avisos.push('Valor total da nota não encontrado.');
  if (!nf.pedidosVenda.length) avisos.push('Não achei o número do pedido de venda nas informações complementares.');
  /* 08/12/2026 — pedido À VISTA (pedido do usuário): sem duplicatas (quadro FATURA vazio ou nota dizendo "à vista")
     ou duplicata vencendo na própria emissão → parcela única na data da emissão; a comissão entra imediatamente. */
  nf.indicaVista = /(^|[^A-Z])[ÀA]\s*VISTA([^A-Z]|$)|(^|[^A-Z])AVISTA([^A-Z]|$)/i.test(textoTodo);
  if (!nf.duplicatas.length && (nf.indicaVista || nf.faturaVazia) && nf.emissao && nf.total > 0) { nf.aVista = true; nf.duplicatas = [{ num: '001', venc: nf.emissao, valor: r2(nf.total), vista: true }]; }
  if (nf.aVista && nf.valorFatura != null && nf.total != null && Math.abs(nf.valorFatura - nf.total) > 0.05) avisos.push(`Valor da fatura (${n2(nf.valorFatura)}) ≠ valor total da nota (${n2(nf.total)}).`);
  if (!nf.duplicatas.length) avisos.push('Não achei as duplicatas (vencimentos) na nota. Se for venda à vista, marque a opção abaixo.');
  const somaDup = r2(nf.duplicatas.reduce((s, d) => s + d.valor, 0));
  if (nf.duplicatas.length && nf.total != null && Math.abs(somaDup - nf.total) > 0.05) avisos.push(`Soma das duplicatas (${n2(somaDup)}) ≠ valor total da nota (${n2(nf.total)}).`);
  const somaItens = r2(nf.itens.reduce((s, i) => s + (i.total || 0), 0));
  if (nf.produtos != null && nf.itens.length && Math.abs(somaItens - nf.produtos) > 0.05) avisos.push(`Soma dos itens lidos (${n2(somaItens)}) ≠ valor total dos produtos (${n2(nf.produtos)}).`);
  if (nf.produtos != null && nf.total != null && Math.abs(nf.produtos + nf.frete + nf.seguro + nf.outras + nf.ipi + nf.st - nf.desconto - nf.total) > 0.05) avisos.push('Produtos + frete + IPI + ST ≠ total da nota. Confira os totais.');
  if (nf.emissao) nf.duplicatas.forEach(d => { d.dias = difDias(nf.emissao, d.venc); });
  if (nf.duplicatas.length && nf.duplicatas.every(d => d.dias === 0)) { nf.aVista = true; nf.duplicatas.forEach(d => { d.vista = true; }); }
  nf.condicao = nf.aVista ? 'à vista' : nf.duplicatas.map(d => d.dias).join('/');
  return { nf, avisos };
}

/* base da comissão de uma NF pela regra configurada (a mesma da Configuração: total da NF, produtos+IPI ou produtos) */
function baseComissaoNF(nf) {
  const regra = D.config.regraBase || 'totalNF';
  if (regra === 'produtosIPI') return r2((nf.produtos || 0) + (nf.ipi || 0));
  if (regra === 'produtos') return r2(nf.produtos || 0);
  return r2(nf.total || 0);
}

async function importarNF(file, paginas) {
  let r;
  try { r = parseDanfeLabor(paginas); } catch (e) { console.error(e); return aviso(`Não consegui ler a nota ${file.name}: ${e.message || e}`, 6000); }
  const nf = r.nf;
  const chaveNum = (s) => soDig(s).replace(/^0+/, '');
  const achados = nf.pedidosVenda.map(n => D.pedidos.find(p => !p.cancelado && chaveNum(p.numero) === chaveNum(n))).filter(Boolean);
  const existente = achados[0] || D.pedidos.find(p => (p.notas || []).some(n => !n.auto && chaveNum(n.numero) === nf.numero)) || null;
  const notaAnt = existente && (existente.notas || []).find(n => !n.auto && chaveNum(n.numero) === nf.numero);
  const auto = existente && (existente.notas || []).find(n => n.auto);
  const cnpj = soDig(nf.cliente.cnpj);
  const cliExist = cnpj && D.clientes.find(c => soDig(c.cnpj) === cnpj);
  const base = baseComissaoNF(nf), fator = nf.total ? base / nf.total : 1;
  const pct = existente ? pctDe(existente) : (Number(D.config.comissaoPct) || 0);
  const comDup = (d) => r2(d.valor * fator * pct / 100);
  const ROT = { totalNF: 'total da nota', produtosIPI: 'produtos + IPI', produtos: 'valor dos produtos' };
  const podeSalvar = nf.numero && nf.emissao && nf.total > 0;
  const semDup = !nf.duplicatas.length;
  const comVista = r2(base * pct / 100);
  return new Promise(res => {
    const m = modal(`<div class="m-topo">🧾 Nota fiscal ${esc(nf.numero || '?')}${nf.serie ? ' · série ' + esc(nf.serie) : ''} · ${esc(file.name)}<button class="x" data-r="0">×</button></div>
    <div class="m-corpo">
      ${r.avisos.length ? `<div class="aviso vermelho"><div>${r.avisos.map(esc).join('<br>')}</div></div>` : '<div class="aviso verde">✓ Nota lida sem divergências. Confira e salve.</div>'}
      <div class="info-grid">
        <div><span>Cliente</span><b>${esc(nf.cliente.nome || '—')}</b><div class="mini">${esc(fmtCnpj(nf.cliente.cnpj))} · ${esc([nf.cliente.cidade, nf.cliente.uf].filter(Boolean).join('/'))}</div><div class="mini">${cliExist ? '✓ cliente já cadastrado' : '＋ será cadastrado'}</div></div>
        <div><span>Emissão (faturamento)</span><b>${dt(nf.emissao)}</b></div>
        <div><span>Pedido de venda</span>${esc(nf.pedidosVenda.join(', ') || '—')}</div>
        <div><span>Total da nota</span><b>${brl(nf.total)}</b><div class="mini">produtos ${brl(nf.produtos)}${nf.ipi ? ' · IPI ' + brl(nf.ipi) : ''}${nf.st ? ' · ST ' + brl(nf.st) : ''}${nf.frete ? ' · frete ' + brl(nf.frete) : ''}</div></div>
        <div><span>Comissão (${n2(pct)}% sobre ${ROT[D.config.regraBase || 'totalNF']})</span><b>${brl(r2(base * pct / 100))}</b><div class="mini">base ${brl(base)}</div></div>
        <div><span>Condição (pelas duplicatas)</span>${nf.aVista ? '<b>À vista</b>' : esc(nf.condicao || '—') + ' dias'}</div>
      </div>
      ${nf.aVista ? `<div class="aviso verde"><div>💵 <b>Venda à vista:</b> a comissão de <b>${brl(comVista)}</b> é lançada <b>imediatamente</b>, na data da emissão (${dt(nf.emissao)}).</div></div>` : ''}
      ${semDup && nf.emissao && nf.total > 0 ? `<label class="aviso amarelo" style="cursor:pointer"><input type="checkbox" id="nfVista" /> <span>Esta nota é <b>à vista</b>: lançar parcela única de ${brl(nf.total)} na emissão (${dt(nf.emissao)}) e a comissão de ${brl(comVista)} imediatamente.</span></label>` : ''}
      <h3 style="margin:14px 0 6px">💳 Duplicatas (vencimentos da nota)</h3>
      <div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px"><table><thead><tr><th>Parcela</th><th>Vencimento</th><th class="n">Dias</th><th class="n">Valor</th><th class="n">Comissão</th></tr></thead><tbody>
        ${nf.duplicatas.map((d, i) => `<tr><td>${esc(d.num || String(i + 1).padStart(3, '0'))}</td><td class="forte">${dt(d.venc)}</td><td class="n">${d.dias ?? ''}</td><td class="n">${brl(d.valor)}</td><td class="n">${brl(comDup(d))}</td></tr>`).join('') || '<tr><td colspan="5" class="vazio">Nenhuma duplicata lida.</td></tr>'}
      </tbody></table></div>
      <details style="margin-top:10px"><summary class="mini" style="cursor:pointer">Itens da nota (${nf.itens.length})</summary>
      <div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px;margin-top:6px"><table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">IPI</th><th class="n">Total</th></tr></thead><tbody>
        ${nf.itens.map(it => `<tr><td>${esc(it.codigo)}</td><td>${esc(it.descricao)}</td><td class="n">${it.qtd ?? '?'}</td><td class="n">${it.preco != null ? brl(it.preco) : '?'}</td><td class="n">${brl(it.ipi)}</td><td class="n">${it.total != null ? brl(it.total) : '?'}</td></tr>`).join('') || '<tr><td colspan="6" class="vazio">Nenhum item lido.</td></tr>'}
      </tbody></table></div></details>
      ${existente ? `<div class="aviso azul"><div>${notaAnt ? `A NF ${esc(nf.numero)} já está lançada no pedido nº ${esc(existente.numero)}. Salvar vai <b>atualizar</b> as parcelas (as já confirmadas pelo relatório continuam pagas).` : `Será lançada no pedido nº <b>${esc(existente.numero)}</b>.${auto ? ` As parcelas estimadas pela data do pedido (${auto.parcelas.map(pa => dtCurta(pa.vencimento)).join(', ')}) serão <b>trocadas</b> pelas da nota (${nf.duplicatas.map(d => dtCurta(d.venc)).join(', ')}).` : ''}`}</div></div>`
        : `<div class="aviso amarelo"><div>O pedido ${esc(nf.pedidosVenda.join(', ') || '')} não está no sistema. Salvar vai <b>criar o pedido</b> a partir da nota (cliente, itens e valores da NF).</div></div>`}
    </div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-r="0">Cancelar</button><button class="btn prim" data-r="1" ${podeSalvar && !semDup ? '' : 'disabled'}>${existente ? 'Lançar a nota no pedido' : 'Criar pedido pela nota'}</button></div>`, 'largo');
    m.oncancel = () => res();
    const ck = m.querySelector('#nfVista'); if (ck) ck.onchange = () => { m.querySelector('[data-r="1"]').disabled = !(podeSalvar && ck.checked); };
    m.onclick = async (e) => {
      const b = e.target.closest('[data-r]'); if (!b || b.disabled) return;
      if (b.dataset.r === '1' && semDup && ck && ck.checked) { nf.aVista = true; nf.condicao = 'à vista'; nf.duplicatas = [{ num: '001', venc: nf.emissao, valor: r2(nf.total), dias: 0, vista: true }]; }
      if (b.dataset.r === '0') { fecharModal(); return res(); }
      const cl = acharOuCriarCliente({ nome: nf.cliente.nome, cnpj: nf.cliente.cnpj, endereco: nf.cliente.endereco, bairro: nf.cliente.bairro, cidade: nf.cliente.cidade, uf: nf.cliente.uf, cep: nf.cliente.cep });
      let p = existente;
      if (!p) {
        const itens = nf.itens.map(it => ({ codigo: it.codigo, descricao: it.descricao, un: it.un, qtd: it.qtd || 0, preco: it.preco || 0, ipi: it.ipi || 0, st: 0, total: r2((it.total || 0) + (it.ipi || 0)), prevFat: '' }));
        p = { id: uid(), numero: nf.pedidosVenda[0] || '', erp: '', data: nf.emissao, clienteId: cl.id, itens, condicao: nf.condicao, frete: nf.frete, total: nf.total, transporte: '', obs: '', origem: 'nf', cancelado: false, comissaoPct: D.config.comissaoPct, notas: [], criadoEm: new Date().toISOString() };
        D.pedidos.push(p);
      }
      const ant = notaAnt || null;
      const parcelas = nf.duplicatas.map((d, i) => {
        const n = String(parseInt(d.num, 10) || i + 1).padStart(2, '0');
        const old = ant && ant.parcelas.find(x => x.n === n);
        return { id: old ? old.id : uid(), n, dias: d.dias, valor: d.valor, vencimento: d.venc, pagoEm: '', ...(d.vista ? { vista: true } : {}) };
      });
      const usados = new Set();
      const itensNF = nf.itens.map(it => { const i = p.itens.findIndex((x, k) => !usados.has(k) && String(x.codigo).trim() === it.codigo); if (i < 0) return null; usados.add(i); return { i, qtd: it.qtd || 0 }; }).filter(Boolean);
      const nota = { id: ant ? ant.id : uid(), auto: false, fonte: 'nf', numero: nf.numero, serie: nf.serie, chave: nf.chave, emissao: nf.emissao, condicao: nf.condicao, valor: r2(nf.total), base,
        produtos: nf.produtos, ipi: nf.ipi, st: nf.st, frete: nf.frete, pedidosVenda: nf.pedidosVenda, itens: itensNF, parcelas, importadaEm: new Date().toISOString(), arquivo: file.name };
      p.notas = (p.notas || []).filter(n => !n.auto && n !== ant).concat(nota);
      try { await ARQ.put('nf-' + nota.id, new Blob([await file.arrayBuffer()], { type: 'application/pdf' })); nota.temPdf = true; if (!p.temPdf) { await ARQ.put(p.id, new Blob([await file.arrayBuffer()], { type: 'application/pdf' })); p.temPdf = true; p.pdfNome = file.name; } }
      catch (err) { console.error(err); aviso('Nota salva, mas não consegui guardar o PDF neste navegador.', 5000); }
      aplicarStatus(p, nota, indiceRelLabor(), coberturaRel());
      salvar(); fecharModal(); aviso(`NF ${nf.numero} lançada no pedido ${p.numero || ''} ✓ vencimentos ${nota.parcelas.map(x => dtCurta(x.vencimento)).join(', ')}`, 6000);
      location.hash = 'pedido/' + p.id; render(); res();
      if (!ant) setTimeout(() => avisoFaturadoLabor(p, nota), 150); // aviso do pedido faturado (12/12/2026)
    };
  });
}
