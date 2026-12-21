/* Leitor do PDF de pedido da Hipolabor.
   Entrada: páginas = [[{x, y, s}]] (texto com posição, y cresce para cima).
   Saída: objeto do pedido + avisos. */
function parsePedidoHipolabor(paginas) {
  const avisos = [];
  const numBR = (t) => { const m = String(t || '').replace(/R\$\s*/g, '').trim().match(/-?[\d.]+(,\d+)?/); return m ? Number(m[0].replace(/\./g, '').replace(',', '.')) : null; };
  const dataISO = (t) => { const m = String(t || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

  // linhas (por página) agrupando por y
  const linhasDe = (itens) => {
    const ord = itens.filter(i => i.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas = [];
    for (const it of ord) {
      const l = linhas.find(l => Math.abs(l.y - it.y) <= 2.5);
      if (l) l.itens.push(it); else linhas.push({ y: it.y, itens: [it] });
    }
    for (const l of linhas) { l.itens.sort((a, b) => a.x - b.x); l.txt = l.itens.map(i => i.s.trim()).join(' '); }
    return linhas;
  };
  const todasLinhas = [];
  paginas.forEach((p) => todasLinhas.push(...linhasDe(p)));
  const texto = todasLinhas.map(l => l.txt).join('\n');
  const achar = (re) => { const m = texto.match(re); return m ? m[1].trim() : ''; };

  const ped = {
    numero: achar(/N[º°o]\s*Pedido:\s*(\d+)/i),
    data: dataISO(achar(/DATA:\s*(\d{2}\/\d{2}\/\d{4})/i)),
    erp: achar(/N[úu]mero ERP:\s*(\S+)/i),
    cliente: {}, itens: [],
    totalItens: null, frete: 0, total: null,
    condicao: achar(/CONDI[ÇC][ÃA]O DE PAGAMENTO:\s*([^\n]*)/i).replace(/\s+/g, ''),
    transporte: achar(/TRANSPORTE:\s*(\S+)/i),
    contato: achar(/CONTATO:\s*(\S+)/i),
    pedidoCliente: '', obs: ''
  };
  if (/^N\/?D$/i.test(ped.erp)) ped.erp = '';

  // cliente
  const iCli = todasLinhas.findIndex(l => /Dados do Cliente/i.test(l.txt));
  if (iCli >= 0) {
    const L = todasLinhas;
    ped.cliente.nome = (L[iCli + 1]?.txt || '').trim();
    const iCod = L.findIndex((l, i) => i > iCli && /COD:/i.test(l.txt));
    if (iCod >= 0) {
      const t = L[iCod].txt;
      ped.cliente.cod = (t.match(/COD:\s*(\d+)/i) || [])[1] || '';
      ped.cliente.cnpj = ((t.match(/CNPJ\/CPF:\s*([\d./-]+)/i) || [])[1] || '').replace(/\D/g, '');
      ped.cliente.ie = ((t.match(/Inscr\. Estadual\/RG:\s*(\S+)/i) || [])[1] || '');
      const end = L[iCod + 1], cid = L[iCod + 2];
      if (end) { ped.cliente.endereco = end.itens.filter(i => i.x < 260).map(i => i.s.trim()).join(' '); ped.cliente.bairro = end.itens.filter(i => i.x >= 260).map(i => i.s.trim()).join(' '); }
      if (cid) {
        const its = cid.itens.map(i => i.s.trim());
        ped.cliente.cidade = cid.itens.filter(i => i.x < 200).map(i => i.s.trim()).join(' ');
        ped.cliente.uf = (its.find(s => /^[A-Z]{2}$/.test(s)) || '');
        ped.cliente.cep = ((cid.txt.match(/CEP:\s*(\d[\d.-]*)/i) || [])[1] || '').replace(/\D/g, '');
      }
    }
  }
  if (!ped.cliente.nome || !ped.cliente.cnpj) avisos.push('Não consegui ler todos os dados do cliente. Confira antes de salvar.');

  // itens: por página, usando a posição das colunas do cabeçalho
  paginas.forEach((pg) => {
    const its = pg.filter(i => i.s.trim());
    const h = (re) => its.find(i => re.test(i.s.trim()));
    const hCod = h(/^C[óo]digo$/i), hDesc = h(/^Descri[çc][ãa]o$/i), hQtd = h(/^Quant\.?$/i), hUn = h(/^UN\.?$/i), hUnit = h(/^Vlr\.? Unit/i), hTot = h(/^Valor Total$/i), hPrev = h(/^Dt\.? Prev/i);
    if (!hCod || !hQtd || !hUnit || !hTot) return;
    const yTopo = hCod.y;
    const fim = its.find(i => /^Total dos/i.test(i.s.trim()) && i.y < yTopo);
    const yFim = fim ? fim.y + 1 : -Infinity;
    const xDesc = hDesc ? hDesc.x : hCod.x + 60;
    const xUn = hUn ? hUn.x : hUnit.x;
    const xPrev = hPrev ? hPrev.x : Infinity;
    const corpo = its.filter(i => i.y < yTopo - 2 && i.y > yFim);
    const col = (i) => i.x < xDesc - 2 ? 'cod' : i.x < hQtd.x - 2 ? 'desc' : i.x < xUn - 2 ? 'qtd' : i.x < hUnit.x - 2 ? 'un' : i.x < hTot.x - 2 ? 'unit' : i.x < xPrev - 2 ? 'tot' : 'prev';
    const codigos = corpo.filter(i => col(i) === 'cod' && /^\d{5,}$/.test(i.s.trim())).sort((a, b) => b.y - a.y);
    const linhasItem = codigos.map(c => ({ c, desc: [], qtd: null, un: '', unit: null, tot: null, prev: '' }));
    const maisPerto = (i, tolAbaixo, tolAcima) => {
      let melhor = null, dist = Infinity;
      for (const li of linhasItem) { const d = i.y - li.c.y; if (d >= -tolAbaixo && d <= tolAcima && Math.abs(d) < dist) { melhor = li; dist = Math.abs(d); } }
      return melhor;
    };
    for (const i of corpo) {
      const k = col(i); if (k === 'cod') continue;
      if (k === 'desc') { const li = maisPerto(i, 3, 22); if (li) li.desc.push(i); continue; }
      const li = maisPerto(i, 8, 8); if (!li) continue;
      const s = i.s.trim();
      if (k === 'qtd') li.qtd = numBR(s); else if (k === 'un') li.un = s; else if (k === 'unit') li.unit = numBR(s); else if (k === 'tot') li.tot = numBR(s); else if (k === 'prev') li.prev = (li.prev + ' ' + s).trim();
    }
    for (const li of linhasItem) {
      const descricao = li.desc.sort((a, b) => b.y - a.y || a.x - b.x).map(i => i.s.trim()).join(' ').replace(/\s+/g, ' ');
      ped.itens.push({ codigo: li.c.s.trim(), descricao, qtd: li.qtd, un: li.un, preco: li.unit, total: li.tot, prevFat: dataISO(li.prev) });
    }
  });

  // totais
  const linhaComValor = (re) => { const l = todasLinhas.find(l => re.test(l.txt)); if (!l) return null; const v = l.itens.filter(i => /R\$/.test(i.s) || /\d,\d{2}$/.test(i.s.trim())); return v.length ? numBR(v[v.length - 1].s) : numBR(l.txt.split(/:/).pop()); };
  ped.totalItens = linhaComValor(/^Itens:|Total dos Itens/i);
  ped.frete = linhaComValor(/Valor Frete:/i) || 0;
  ped.total = linhaComValor(/^Total:/i);
  // pedido do cliente e informações adicionais
  const iPc = todasLinhas.findIndex(l => /N[ÚU]MERO PEDIDO CLIENTE/i.test(norm(l.txt)));
  if (iPc >= 0) { const v = (todasLinhas[iPc].txt.split(':')[1] || '').trim() || (todasLinhas[iPc + 1]?.txt || ''); ped.pedidoCliente = /n[ãa]o informado/i.test(v) ? '' : v; }
  const iAd = todasLinhas.findIndex(l => /INFORMA[ÇC][ÕO]ES ADICIONAIS/i.test(l.txt));
  if (iAd >= 0) { const obs = []; for (let i = iAd + 1; i < todasLinhas.length && !/^\*/.test(todasLinhas[i].txt); i++) obs.push(todasLinhas[i].txt); ped.obs = obs.join(' ').trim(); }

  // conferências
  if (!ped.numero) avisos.push('Número do pedido não encontrado.');
  if (!ped.itens.length) avisos.push('Nenhum item encontrado no PDF.');
  ped.itens.forEach((it, n) => {
    if (it.qtd == null || it.preco == null || it.total == null) avisos.push(`Item ${n + 1} (${it.codigo}): faltou quantidade, preço ou total.`);
    else if (Math.abs(it.qtd * it.preco - it.total) > 0.05) avisos.push(`Item ${it.codigo}: quantidade × preço não bate com o total (${it.total}).`);
  });
  const soma = Math.round(ped.itens.reduce((s, i) => s + (i.total || 0), 0) * 100) / 100;
  if (ped.totalItens != null && Math.abs(soma - ped.totalItens) > 0.05) avisos.push(`A soma dos itens (${soma.toFixed(2)}) não bate com o "Total dos Itens" do PDF (${ped.totalItens.toFixed(2)}).`);
  if (ped.total == null) ped.total = soma + (ped.frete || 0);
  if (!ped.condicao) avisos.push('Condição de pagamento não encontrada.');
  return { pedido: ped, avisos, texto };
}
if (false) module.exports = { parsePedidoHipolabor };

/* Leitores de planilha (usam SheetJS: XLSX). linhas = XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null}) */
const _semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
function _serialISO(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); return d.toISOString().slice(0, 10); }
  if (v instanceof Date) { const z = (n) => String(n).padStart(2, '0'); const d = new Date(v.getTime() + 12 * 3600000); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
  const m = String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const m2 = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : '';
}
function _num(v) {
  if (typeof v === 'number') return v;
  if (v == null) return null;
  const s = String(v).replace(/R\$\s*/g, '').trim(); if (!s) return null;
  const n = /,\d{1,4}$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/* Política comercial mensal */
function parsePolitica(linhas) {
  const iCab = linhas.findIndex(r => r && r.some(c => _semAcento(c) === 'CODIGO') && r.some(c => /PRIORIT.*CAIXA/.test(_semAcento(c))));
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho da tabela (CÓDIGO … PRIORIT. CAIXA).');
  const cab = linhas[iCab].map(_semAcento);
  const idx = (re) => cab.findIndex(c => re.test(c));
  const c = {
    codigo: idx(/^CODIGO$/), principio: idx(/PRINCIPIO/), conc: idx(/CONCENTRA/), apres: idx(/APRESENTA/), embarque: idx(/EMBARQUE/),
    unid: idx(/UNIDADES POR CAIXA/), ref: idx(/REFERENCIA/), fab: idx(/FABRICANTE/), cmed: idx(/^CMED CAIXA/), cmedUn: idx(/^CMED UNIDADE/), analise: idx(/ANALISE CMED/),
    preco: idx(/PRIORIT.*CAIXA/), precoUn: idx(/PRIORIT.*UNIDADE/)
  };
  const iMarca = cab.findIndex((x, i) => x === 'PRECO' && i > c.analise);
  const iAnterior = c.analise >= 0 ? c.analise + 1 : -1;
  const nomeAnterior = iAnterior >= 0 ? String(linhas[iCab][iAnterior] || '') : '';
  let vigencia = '';
  for (let i = 0; i < iCab; i++) { const r = linhas[i] || []; const k = r.findIndex(x => /^VIGENCIA/.test(_semAcento(x))); if (k >= 0) { vigencia = String(r.slice(k + 1).find(x => x != null && String(x).trim()) || '').trim(); break; } }
  const produtos = []; let grupo = '';
  for (let i = iCab + 1; i < linhas.length; i++) {
    const r = linhas[i]; if (!r) continue;
    const cod = r[c.codigo];
    const codNum = typeof cod === 'number' ? cod : (/^\d{5,}$/.test(String(cod ?? '').trim()) ? Number(cod) : null);
    if (codNum == null) {
      const t = String(cod ?? '').trim();
      if (t && /^[A-ZÀ-Ú ]{3,}$/.test(t) && r.filter(x => x != null && String(x).trim()).length === 1) grupo = t;
      continue;
    }
    const preco = _num(r[c.preco]);
    if (preco == null) continue;
    const marca = iMarca >= 0 ? String(r[iMarca] ?? '').trim().toUpperCase() : '';
    produtos.push({
      codigo: String(codNum), grupo,
      principio: String(r[c.principio] ?? '').trim(), concentracao: (/^0?\.\d+$/.test(String(r[c.conc] ?? '').trim()) && Number(r[c.conc]) < 1) ? (Math.round(Number(r[c.conc]) * 1000) / 10).toString().replace('.', ',') + '%' : String(r[c.conc] ?? '').trim(), apresentacao: String(r[c.apres] ?? '').trim(),
      embarque: _num(r[c.embarque]) || null, unidCaixa: _num(r[c.unid]) || null,
      referencia: c.ref >= 0 ? String(r[c.ref] ?? '').trim() : '', fabricante: c.fab >= 0 ? String(r[c.fab] ?? '').trim() : '',
      cmed: typeof r[c.cmed] === 'number' ? r[c.cmed] : (r[c.cmed] == null ? null : String(r[c.cmed]).trim()), cmedUn: _num(r[c.cmedUn]), analise: c.analise >= 0 ? String(r[c.analise] ?? '').trim() : '', grupoPlanilha: grupo, preco, precoUn: _num(r[c.precoUn]),
      anterior: iAnterior >= 0 ? _num(r[iAnterior]) : null, marca: /AUMENTO|REDU|INCLUS/.test(marca) ? marca : ''
    });
  }
  if (!produtos.length) throw new Error('Nenhum produto encontrado na planilha.');
  const CAT = { '1001': 'Injetáveis', '1002': 'Comprimidos e cápsulas', '1003': 'Líquidos', '1004': 'Semissólidos' };
  const avisos = [];
  const gruposEstranhos = new Set();
  for (const p of produtos) {
    const cat = CAT[p.codigo.slice(0, 4)];
    if (cat) { if (p.grupo && _semAcento(p.grupo) !== _semAcento(cat) && !(cat === 'Comprimidos e cápsulas' && /SOLIDO|COMPRIM/.test(_semAcento(p.grupo)))) gruposEstranhos.add(`"${p.grupoPlanilha || '(sem título)'}" → ${cat}`); p.grupo = cat; }
  }
  // títulos de grupo que não são categorias (ex.: "hipocomercial2026")
  for (let i = iCab + 1; i < linhas.length; i++) { const r = linhas[i] || []; const t = String(r[c.codigo] ?? '').trim(); if (t && !/^\d+$/.test(t) && r.filter(x => x != null && String(x).trim()).length === 1 && !/^[A-ZÀ-Ú ]{3,}$/.test(t)) avisos.push({ tipo: 'categoria', msg: `Linha ${i + 1}: o título de grupo "${t}" não é uma categoria. Os produtos abaixo dele (códigos 1002…) foram tratados como Comprimidos e cápsulas pelo código.` }); }
  const semCmed = produtos.filter(p => typeof p.cmed !== 'number');
  if (semCmed.length) avisos.push({ tipo: 'cmed', msg: `${semCmed.length} produto(s) sem CMED numérica (${semCmed.map(p => p.principio + ' = "' + (p.cmed ?? 'vazio') + '"').join(', ')}). A planilha marca "${[...new Set(semCmed.map(p => p.analise))].join('/')}" na análise CMED, mas sem valor não é possível conferir.` });
  const semRef = produtos.filter(p => !p.referencia || !p.fabricante);
  if (semRef.length) avisos.push({ tipo: 'vazio', msg: `${semRef.length} produto(s) sem medicamento de referência e/ou fabricante: ${semRef.map(p => p.principio + ' ' + p.concentracao).join(', ')}.` });
  const semAnt = produtos.filter(p => p.anterior == null);
  if (semAnt.length) avisos.push({ tipo: 'vazio', msg: `${semAnt.length} produto(s) sem preço na coluna ${nomeAnterior || 'anterior'}: ${semAnt.map(p => p.principio + ' (' + (p.marca || 'sem marcação') + ')').join(', ')}.` });
  const semMarcaFora = produtos.filter(p => !p.marca && p.anterior != null && Math.abs(Math.round(p.anterior * 1.1) - p.preco) > 1);
  if (semMarcaFora.length) avisos.push({ tipo: 'preco', msg: `${semMarcaFora.length} produto(s) sem marcação com preço prioritário diferente de ${nomeAnterior} + 10%: ${semMarcaFora.map(p => p.principio).join(', ')}.` });
  const padrao = produtos.filter(p => !p.marca && p.anterior != null).length;
  if (padrao) avisos.push({ tipo: 'regra', msg: `Padrão encontrado: nos ${padrao - semMarcaFora.length} de ${padrao} produtos sem marcação, PRIORIT. CAIXA = coluna ${nomeAnterior} + 10% (arredondado). Por isso a variação de preço é calculada contra "${nomeAnterior} + 10%" (prioritário equivalente de ${nomeAnterior.toLowerCase()}); a diferença bruta contra a coluna também é mostrada.` });
  const red = produtos.filter(p => /REDU/.test(p.marca) && p.anterior != null && p.preco > p.anterior);
  if (red.length) avisos.push({ tipo: 'preco', msg: `${red.map(p => p.principio + ' ' + p.concentracao).join(', ')}: marcado(s) como REDUÇÃO, mas o prioritário é maior que a coluna ${nomeAnterior}. Contra ${nomeAnterior} + 10% a redução se confirma.` });
  const prUn = produtos.filter(p => p.unidCaixa && p.precoUn != null && Math.abs(p.precoUn * p.unidCaixa - p.preco) > 0.6);
  if (prUn.length) avisos.push({ tipo: 'preco', msg: `${prUn.length} produto(s) com preço por unidade × unidades ≠ preço da caixa.` });
  const acima = produtos.filter(p => typeof p.cmed === 'number' && p.preco > p.cmed);
  if (acima.length) avisos.push({ tipo: 'cmed', msg: `${acima.length} produto(s) com preço prioritário ACIMA da CMED: ${acima.map(p => p.principio).join(', ')}.` });
  const dup = produtos.filter((p, i) => produtos.findIndex(x => x.codigo === p.codigo) !== i);
  if (dup.length) avisos.push({ tipo: 'vazio', msg: `Códigos repetidos: ${dup.map(p => p.codigo).join(', ')}.` });
  return { vigencia, nomeAnterior, produtos, avisos, lembretes: String((linhas.slice(0, iCab).flat().find(x => /LEMBRETES|MINIMO/i.test(_semAcento(x))) || '')).trim() };
}

/* Relatório de comissão (títulos liquidados) */
function parseRelatorio(linhas) {
  const iCab = linhas.findIndex(r => r && r.some(c => _semAcento(c) === 'TITULO') && r.some(c => /LIQUIDA/.test(_semAcento(c))));
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho do relatório (Título … Liquidação).');
  const cab = linhas[iCab].map(_semAcento);
  const idx = (re) => cab.findIndex(c => re.test(c));
  const c = { esp: idx(/^ESP$/), serie: idx(/^SERIE$/), titulo: idx(/^TITULO$/), par: idx(/^PAR$/), nome: idx(/NOMEABREV|NOME/), emissao: idx(/EMISSAO/), venc: idx(/VENCTO|VENCIMENTO/), liq: idx(/LIQUIDA/), base: idx(/B CALCULO|BASE/), pct: idx(/% COMISSAO/), valor: idx(/VL COMISSAO|VALOR COMISSAO/), pedido: idx(/NR\.? PEDIDO|PEDIDO/), implant: idx(/IMPLANTA/) };
  let representante = '';
  for (let i = 0; i < iCab; i++) { const r = linhas[i] || []; if (/REPRESENTANTE/.test(_semAcento(r[0]))) representante = String(r.slice(1).find(x => x) || '').trim(); }
  const itens = []; let totalRelatorio = null;
  for (let i = iCab + 1; i < linhas.length; i++) {
    const r = linhas[i]; if (!r) continue;
    const primeiro = _semAcento(r.find(x => x != null && String(x).trim()));
    if (/TOTAL REPRES/.test(primeiro)) { const nums = r.filter(x => typeof x === 'number'); totalRelatorio = nums.length ? nums[nums.length - 1] : null; continue; }
    if (/^TOTAL/.test(primeiro)) continue;
    const titulo = r[c.titulo]; const liq = _serialISO(r[c.liq]);
    if (titulo == null || !liq) continue;
    const base = _num(r[c.base]) || 0, pct = _num(r[c.pct]) || 0;
    const valor = _num(r[c.valor]) ?? Math.round(base * pct) / 100;
    itens.push({
      esp: String(r[c.esp] ?? '').trim(), serie: String(r[c.serie] ?? '').trim(), nf: String(titulo).trim(), par: String(r[c.par] ?? '').trim(),
      abrev: String(r[c.nome] ?? '').trim(), emissao: _serialISO(r[c.emissao]), vencimento: _serialISO(r[c.venc]), liquidacao: liq,
      base, pct, valor: Math.round(valor * 100) / 100, pedidoErp: r[c.pedido] != null ? String(r[c.pedido]).trim() : '', implantacao: _serialISO(r[c.implant])
    });
  }
  if (!itens.length) throw new Error('Nenhuma linha de comissão encontrada.');
  return { representante, itens, totalRelatorio };
}

/* Tabela de clientes (formato livre: procura colunas pelo nome) */
function parseClientes(linhas) {
  let iCab = -1, best = 0;
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const r = (linhas[i] || []).map(_semAcento);
    const n = r.filter(x => /CNPJ|RAZAO|NOME|CIDADE|^UF$|CODIGO|COD\.?$|FANTASIA/.test(x)).length;
    if (n > best) { best = n; iCab = i; }
  }
  if (iCab < 0 || best < 2) throw new Error('Não identifiquei as colunas (preciso pelo menos de nome/razão social e CNPJ).');
  const cab = linhas[iCab].map(_semAcento);
  const idx = (re) => cab.findIndex(c => re.test(c));
  const c = { cod: idx(/^COD(IGO)?\.?( CLIENTE)?$/), nome: idx(/RAZAO|^NOME$|^CLIENTE$|NOME CLIENTE/), abrev: idx(/FANTASIA|ABREV|APELIDO/), cnpj: idx(/CNPJ|CPF/), ie: idx(/INSCR|^IE$/), cidade: idx(/CIDADE|MUNICIPIO/), uf: idx(/^UF$|ESTADO/), email: idx(/E-?MAIL/), fone: idx(/FONE|TELEFONE|CELULAR/), contato: idx(/CONTATO|COMPRADOR/), endereco: idx(/ENDERECO|LOGRADOURO/) };
  if (c.nome < 0) c.nome = c.abrev;
  const g = (r, k) => k >= 0 && r[k] != null ? String(r[k]).trim() : '';
  const out = [];
  for (let i = iCab + 1; i < linhas.length; i++) {
    const r = linhas[i]; if (!r) continue;
    const nome = g(r, c.nome); if (!nome) continue;
    out.push({ cod: g(r, c.cod), nome, abrev: c.abrev !== c.nome ? g(r, c.abrev) : '', cnpj: g(r, c.cnpj).replace(/\D/g, ''), ie: g(r, c.ie), cidade: g(r, c.cidade), uf: g(r, c.uf), email: g(r, c.email), fone: g(r, c.fone), contato: g(r, c.contato), endereco: g(r, c.endereco) });
  }
  return out;
}
if (false) module.exports = { parsePolitica, parseRelatorio, parseClientes, _serialISO };

/* Leitor do espelho de pedido (Pedido de Venda) da Labor Import / Labor Health Supply.
   Entrada: páginas = [[{x, y, s}]]. Saída no mesmo formato do leitor da Hipolabor (pedido + avisos). */
function parsePedidoLabor(paginas) {
  const avisos = [];
  const num = (t) => { let s = String(t ?? '').replace(/R\$|\s/g, ''); if (!s || !/\d/.test(s)) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\.(?=\d{3}(\.|$))/g, ''); const n = Number(s); return Number.isFinite(n) ? n : null; };
  const dataISO = (t) => { const m = String(t || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const linhasDe = (itens) => { const L = []; for (const it of itens.filter(i => String(i.s).trim()).sort((a, b) => b.y - a.y || a.x - b.x)) { const l = L.find(l => Math.abs(l.y - it.y) <= 2.5); if (l) l.its.push(it); else L.push({ y: it.y, its: [it] }); } L.forEach(l => { l.its.sort((a, b) => a.x - b.x); l.txt = l.its.map(i => String(i.s).trim()).join(' '); }); return L; };
  const L1 = linhasDe(paginas[0] || []);
  const texto = paginas.map(p => linhasDe(p).map(l => l.txt).join('\n')).join('\n');
  const achar = (re) => { const m = texto.match(re); return m ? m[1].trim() : ''; };
  const valorApos = (re) => { const l = L1.find(l => l.its.some(x => re.test(String(x.s).trim()))); if (!l) return ''; const i = l.its.findIndex(x => re.test(String(x.s).trim())); return l.its.slice(i + 1).filter(x => x.x < 370).map(x => String(x.s).trim()).join(' '); };
  const ped = {
    numero: achar(/Pedido de Venda\s+(\d+)/i), data: dataISO(achar(/Data da Emiss[ãa]o:\s*(\d{2}\/\d{2}\/\d{4})/i)), erp: '',
    cliente: { cod: achar(/Dados do Cliente:\s*(\S+)/i), cnpj: achar(/CNPJ\/CPF:\s*([\d./-]+)/i).replace(/\D/g, ''), nome: valorApos(/^Nome:$/i) || achar(/Nome:\s*([^\n]+)/i), endereco: valorApos(/^Endere[çc]o:$/i), email: achar(/E-mail:\s*(\S+)/i), fone: achar(/Contato:\s*([^\n/]+)/i).trim() },
    condicao: achar(/Condi[çc][ãa]o de Pagamento:\s*([\d, /]+)/i).replace(/\s+/g, '').replace(/,/g, '/'),
    transporte: valorApos(/^Transportadora:$/i), tipoFrete: valorApos(/^Tipo:$/i), entrega: (L1.find(l => /^ENTREGA EM/i.test(l.txt))?.its.filter(x => x.x < 370).map(x => String(x.s).trim()).join(' ') || ''), vendedor: achar(/Vendedor:\s*(\S+)/i),
    itens: [], subtotal: null, frete: 0, total: null, obs: ''
  };
  const end = ped.cliente.endereco.match(/-\s*([^-]+?)\s*-\s*([A-Z]{2})\s*$/); if (end) { ped.cliente.cidade = end[1].trim(); ped.cliente.uf = end[2]; }
  /* itens: colunas pelo cabeçalho de cada página */
  const COLS = [['n', /^N[º°o]$/i], ['codigo', /^C[óo]digo$/i], ['descricao', /^Descri[çc][ãa]o$/i], ['un', /^Un$/i], ['qtd', /^Qtd$/i], ['preco', /^Pre[çc]o$/i], ['vencCurto', /^Venc\.?Curto$/i], ['dzfr', /^D\.?ZFR$/i], ['icms', /^ICMS%$/i], ['ipiPct', /^IPI%$/i], ['ipi', /^Vlr IPI$/i], ['st', /^Vlr ST$/i], ['total', /^Total$/i]];
  paginas.forEach(pg => {
    const its = pg.filter(i => String(i.s).trim());
    const hCod = its.find(i => /^C[óo]digo$/i.test(String(i.s).trim())); if (!hCod) return;
    const cab = its.filter(i => Math.abs(i.y - hCod.y) <= 3).sort((a, b) => a.x - b.x);
    const cols = []; for (const h of cab) { const c = COLS.find(([, re]) => re.test(String(h.s).trim())); if (c) cols.push({ k: c[0], x: h.x }); }
    const fim = its.find(i => /^Vendedor:|^Total do Or[çc]amento/i.test(String(i.s).trim()) && i.y < hCod.y);
    const corpo = its.filter(i => i.y < hCod.y - 3 && (!fim || i.y > fim.y + 2));
    const col = (x) => { let k = cols[0].k; for (const c of cols) if (x >= c.x - 6) k = c.k; return k; };
    for (const l of linhasDe(corpo)) {
      const r = {}; for (const i of l.its) { const k = col(i.x); r[k] = r[k] ? r[k] + ' ' + String(i.s).trim() : String(i.s).trim(); }
      if (!/^\d+$/.test(r.n || '') || !r.codigo) { if (ped.itens.length && r.descricao && !r.qtd) ped.itens[ped.itens.length - 1].descricao += ' ' + r.descricao; continue; }
      ped.itens.push({ codigo: r.codigo.trim(), descricao: (r.descricao || '').replace(/\s+/g, ' ').trim(), un: r.un || '', qtd: num(r.qtd), preco: num(r.preco), vencCurto: r.vencCurto || '', icms: num(r.icms), ipiPct: num(r.ipiPct) || 0, ipi: num(r.ipi) || 0, st: num(r.st) || 0, total: num(r.total), prevFat: '' });
    }
  });
  const ult = linhasDe(paginas[paginas.length - 1] || []);
  const v = (re) => { const l = ult.find(l => l.its.some(i => re.test(String(i.s).trim()))); if (!l) return null; const i = l.its.findIndex(x => re.test(String(x.s).trim())); return num(l.its[i + 1]?.s); };
  ped.subtotal = v(/^SubTotal$/i); ped.frete = v(/^Frete$/i) || 0; ped.total = v(/^TOTAL$/);
  const iObs = L1.findIndex(l => /^OBS\.COMERCIAL/i.test(l.txt)); if (iObs >= 0) ped.obs = (L1[iObs].txt.replace(/^OBS\.COMERCIAL:?/i, '').trim() || (L1[iObs + 1]?.txt || '')).replace(/Bunzl Sa[úu]de agora [ée] Labor - Health Supply/i, '').trim();
  /* conferências */
  if (!ped.numero) avisos.push('Número do pedido não encontrado.');
  if (!ped.itens.length) avisos.push('Nenhum item encontrado.');
  if (!ped.cliente.nome || !ped.cliente.cnpj) avisos.push('Dados do cliente incompletos. Confira antes de salvar.');
  ped.itens.forEach(it => {
    if (it.qtd == null || it.preco == null || it.total == null) avisos.push(`Item ${it.codigo}: faltou quantidade, preço ou total.`);
    else if (Math.abs(it.qtd * it.preco + it.ipi + it.st - it.total) > 0.05) avisos.push(`Item ${it.codigo}: quantidade × preço + IPI + ST (${(it.qtd * it.preco + it.ipi + it.st).toFixed(2)}) ≠ total (${it.total.toFixed(2)}).`);
  });
  const soma = Math.round(ped.itens.reduce((s, i) => s + (i.total || 0), 0) * 100) / 100;
  if (ped.subtotal != null && Math.abs(soma - ped.subtotal) > 0.05) avisos.push(`Soma dos itens (${soma.toFixed(2)}) ≠ SubTotal do PDF (${ped.subtotal.toFixed(2)}).`);
  if (ped.subtotal != null && ped.total != null && Math.abs(ped.subtotal + ped.frete - ped.total) > 0.05) avisos.push('SubTotal + Frete ≠ TOTAL do PDF.');
  if (ped.subtotal == null) ped.subtotal = soma;
  if (ped.total == null) ped.total = ped.subtotal + ped.frete;
  ped.produtos = Math.round(ped.itens.reduce((s, i) => s + (i.qtd || 0) * (i.preco || 0), 0) * 100) / 100;
  ped.ipiTotal = Math.round(ped.itens.reduce((s, i) => s + (i.ipi || 0), 0) * 100) / 100;
  ped.stTotal = Math.round(ped.itens.reduce((s, i) => s + (i.st || 0), 0) * 100) / 100;
  if (!ped.condicao) avisos.push('Condição de pagamento não encontrada.');
  ped.extra = { subtotal: ped.subtotal, produtos: ped.produtos, ipiTotal: ped.ipiTotal, stTotal: ped.stTotal, tipoFrete: ped.tipoFrete, entrega: ped.entrega, vendedor: ped.vendedor, endereco: ped.cliente.endereco };
  return { pedido: ped, avisos, texto };
}
/* Tabela de preços da Labor (ProdutosPorTabelaPreco) */
function parseTabelaLabor(linhas) {
  const sA = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const iCab = linhas.findIndex(r => r && r.some(c => /NOME DO PRODUTO/.test(sA(c))) && r.some(c => /CODIGOERP|CODIGO/.test(sA(c))));
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho (Nome do Produto, CodigoERP, Preço Lista…).');
  const cab = linhas[iCab].map(sA); const idx = (re) => cab.findIndex(c => re.test(c));
  const c = { nome: idx(/NOME DO PRODUTO/), estado: idx(/^ESTADO/), cod: idx(/CODIGOERP|^CODIGO/), lista: idx(/PRECO LISTA/), comIpi: idx(/COM IPI/), promo: idx(/PROMO/), ipi: idx(/ALIQUOTA IPI/) >= 0 ? idx(/ALIQUOTA IPI/) : idx(/^IPI/), chegada: idx(/PREVISAO/), estoque: idx(/^ESTOQUE/) };
  const titulo = String((linhas.slice(0, iCab).flat().find(x => x != null && String(x).trim()) || '')).trim();
  const n = (v) => typeof v === 'number' ? v : (v == null || v === '' ? null : Number(String(v).replace(/\./g, '').replace(',', '.')));
  const dataIso = (v) => { if (v == null || v === '') return ''; if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10); if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 3600000); return d.toISOString().slice(0, 10); } const m = String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const produtos = [], avisos = [];
  for (let i = iCab + 1; i < linhas.length; i++) {
    const r = linhas[i]; if (!r || r[c.cod] == null || r[c.nome] == null) continue;
    const lista = n(r[c.lista]); if (lista == null) { avisos.push(`Linha ${i + 1}: ${r[c.nome]} sem preço de lista.`); continue; }
    const promo = c.promo >= 0 ? n(r[c.promo]) : null;
    produtos.push({ codigo: String(r[c.cod]).trim(), nome: String(r[c.nome]).trim(), estado: c.estado >= 0 ? String(r[c.estado] ?? '').trim() : '', lista, comIpi: c.comIpi >= 0 ? n(r[c.comIpi]) : null, promo: promo || null, preco: promo || lista, ipi: c.ipi >= 0 ? (n(r[c.ipi]) || 0) : 0, chegada: c.chegada >= 0 ? dataIso(r[c.chegada]) : '', estoque: c.estoque >= 0 ? String(r[c.estoque] ?? '').trim() : '', grupo: String(r[c.nome]).trim().split(/[\s(]/)[0].toUpperCase() });
  }
  if (!produtos.length) throw new Error('Nenhum produto encontrado.');
  const dup = produtos.filter((p, i) => produtos.findIndex(x => x.codigo === p.codigo) !== i); if (dup.length) avisos.push(`${dup.length} código(s) repetido(s).`);
  return { vigencia: titulo, produtos, avisos };
}

/* Relatório de Comissões da Labor (SIGA/MATR540) — uma linha por título/parcela */
function parseRelComLabor(paginas) {
  const iso = (d) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const num = (v) => Number(String(v).replace(/\./g, '').replace(',', '.'));
  const linhasTxt = [];
  for (const itens of paginas) {
    const L = new Map();
    for (const i of itens) { if (!String(i.s).trim()) continue; const y = Math.round(i.y); const k = [...L.keys()].find(k => Math.abs(k - y) <= 2) ?? y; if (!L.has(k)) L.set(k, []); L.get(k).push(i); }
    [...L.entries()].sort((a, b) => b[0] - a[0]).forEach(([, it]) => linhasTxt.push(it.sort((a, b) => a.x - b.x).map(i => String(i.s).trim()).join(' ').replace(/\s+/g, ' ')));
  }
  const texto = linhasTxt.join('\n');
  if (!/Relat[oó]rio de Comiss/i.test(texto)) throw new Error('Este PDF não parece ser o Relatório de Comissões da Labor.');
  const ini = iso((/Considera da Data \?\s*(\d{2}\/\d{2}\/\d{4})/.exec(texto) || [])[1]);
  const fim = iso((/At[ée] a Data \?\s*(\d{2}\/\d{2}\/\d{4})/.exec(texto) || [])[1]);
  const emissao = iso((/Emiss[ãa]o:\s*(\d{2}\/\d{2}\/\d{4})/.exec(texto) || [])[1]);
  const vend = /^(\d{6})\s+([A-ZÀ-Ú][A-ZÀ-Ú ]+)$/m.exec(texto);
  const D_ = '(\\d{2}/\\d{2}/\\d{4})', N_ = '([\\d.]+,\\d{2})';
  const re = new RegExp(`^(\\d{3})\\s+(\\d{6,9})\\s+(?:(\\d{1,3})\\s+)?(\\d{6})\\s+(.+?)\\s+${D_}\\s+${D_}\\s+(?:${D_}\\s+)?(?:${D_}|/\\s*/)?\\s*(\\d{5,7})\\s+${N_}\\s+${N_}\\s+${N_}\\s+${N_}(?:\\s+(\\w+))?`);
  const linhas = [], avisos = [];
  for (const t of linhasTxt) {
    if (!/^\d{3}\s+\d{6,9}\s/.test(t)) continue;
    const m = re.exec(t); if (!m) { avisos.push('Linha não lida: ' + t.slice(0, 90)); continue; }
    linhas.push({ prefixo: m[1], titulo: m[2], parcela: (m[3] || '01').padStart(2, '0'), cliCod: m[4], cliente: m[5].trim(), dtCom: iso(m[6]), venc: iso(m[7]), baixa: iso(m[8] || m[6]), pago: iso(m[9] || ''), pedido: m[10], valor: num(m[11]), base: num(m[12]), pct: num(m[13]), comissao: num(m[14]), tipo: m[15] || '' });
  }
  if (!linhas.length) throw new Error('Nenhuma linha de comissão encontrada no PDF.');
  const r2_ = (v) => Math.round(v * 100) / 100;
  const total = r2_(linhas.reduce((s, l) => s + l.comissao, 0));
  const tot = /Total do Vendedor[^\n]*\n?\s*([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})/.exec(texto);
  const totalPdf = tot ? num(tot[4]) : null;
  if (totalPdf != null && Math.abs(totalPdf - total) > 0.05) avisos.push(`Soma das linhas (${total.toFixed(2)}) difere do total do relatório (${totalPdf.toFixed(2)}).`);
  if (!ini || !fim) avisos.push('Não encontrei o período (Considera da Data / Até a Data) no relatório.');
  return { periodo: { ini, fim }, emissao, vendedor: vend ? { cod: vend[1], nome: vend[2].trim() } : null, linhas, total, totalPdf, avisos };
}
if (false) module.exports = { parsePedidoLabor, parseTabelaLabor, parseRelComLabor };

/* ================== UTILIDADES ================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const z = (n) => String(n).padStart(2, '0');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const addDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const difDias = (a, b) => { const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((p(b) - p(a)) / 86400000); };
const dt = (iso) => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—';
const dtCurta = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '—';
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const n2 = (v) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nInt = (v) => (Number(v) || 0).toLocaleString('pt-BR');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const numIn = (s) => { if (typeof s === 'number') return s; s = String(s ?? '').replace(/R\$\s*/g, '').trim(); if (!s) return 0; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? n : 0; };
const soDig = (s) => String(s ?? '').replace(/\D/g, '');
const nfKey = (nf, par) => soDig(nf).replace(/^0+/, '') + '|' + (parseInt(par, 10) || 0);
const fmtCnpj = (c) => { c = soDig(c); return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : c; };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const diasCondicao = (c) => { const t = String(c || '').trim(); if (/vista/i.test(t)) return [0]; return t.split(/[^\d]+/).filter(Boolean).map(Number).filter(n => n >= 0 && n < 1000); };

/* ================== DADOS ==================
   A chave 'labor_v1_dados' é a que a capa (inicio.html) lê.
   pedidos[].notas[].parcelas[] = { valor, vencimento, pagoEm } (formato que a capa entende). */
const CHAVE = 'labor_v1_dados', CHAVE_PROD = 'labor_v1_produtos', MARCA_APP = 'labor-v1';
const novoDados = () => ({ app: MARCA_APP, versao: 2, criadoEm: new Date().toISOString(), config: { comissaoPct: 3, pedidoMinimo: 0, ultimoBackup: null, baseSeparada: true, regraBase: 'totalNF', regraV2: true, regraV3: true, diaPagamento: '' }, clientes: [], pedidos: [], rascunhos: [], comissoes: [], relatorios: [] });
let D = novoDados();
let PROD = { vigencia: '', importadaEm: null, arquivo: '', produtos: [] };
let dadosAntigos = null;

function carregar() {
  let bruto = null;
  try { bruto = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { bruto = null; }
  if (bruto && bruto.app === MARCA_APP) D = Object.assign(novoDados(), bruto, { config: Object.assign(novoDados().config, bruto.config || {}) });
  else if (bruto) { dadosAntigos = bruto; D = novoDados(); }
  try { const p = JSON.parse(localStorage.getItem(CHAVE_PROD) || 'null'); if (p && Array.isArray(p.produtos)) PROD = p; } catch {}
}
function salvar() {
  if (dadosAntigos) return true; // só grava depois que o usuário decidir sobre os dados antigos
  try { localStorage.setItem(CHAVE, JSON.stringify(D)); return true; }
  catch (e) { aviso('⚠️ Não consegui salvar: o espaço do navegador acabou. Faça um backup e fale comigo.', 6000); return false; }
}
function salvarProdutos() { try { localStorage.setItem(CHAVE_PROD, JSON.stringify(PROD)); return true; } catch { aviso('⚠️ Não consegui salvar a tabela de produtos.'); return false; } }

/* PDFs ficam no IndexedDB (cabe muito mais que o localStorage) */
const ARQ = {
  _db: null,
  abrir() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('labor_v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('pdfs');
      r.onsuccess = () => { this._db = r.result; res(this._db); };
      r.onerror = () => rej(r.error);
    });
  },
  async _tx(modo, fn) { const db = await this.abrir(); return new Promise((res, rej) => { const t = db.transaction('pdfs', modo); const s = t.objectStore('pdfs'); const r = fn(s); t.oncomplete = () => res(r && 'result' in r ? r.result : undefined); t.onerror = () => rej(t.error); }); },
  put(id, blob) { return this._tx('readwrite', s => s.put(blob, id)); },
  get(id) { return this._tx('readonly', s => s.get(id)); },
  del(id) { return this._tx('readwrite', s => s.delete(id)); },
  async todos() { const db = await this.abrir(); return new Promise((res, rej) => { const out = {}; const t = db.transaction('pdfs', 'readonly'); const c = t.objectStore('pdfs').openCursor(); c.onsuccess = () => { const k = c.result; if (k) { out[k.key] = k.value; k.continue(); } }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); }); },
  limpar() { return this._tx('readwrite', s => s.clear()); }
};

/* ================== CADASTROS ================== */
const produto = (cod) => PROD.produtos.find(p => p.codigo === String(cod));
const nomeProduto = (p) => p ? (p.nome || [p.principio, p.concentracao, p.apresentacao].filter(Boolean).join(' · ')) : '';
const cliente = (id) => D.clientes.find(c => c.id === id);
const nomeCliente = (id) => { const c = cliente(id); return c ? (c.nome || c.abrev || '—') : '—'; };
const curtoCliente = (id) => { const c = cliente(id); return c ? (c.abrev || c.nome || '—') : '—'; };
function acharOuCriarCliente(dados) {
  const cnpj = soDig(dados.cnpj);
  let c = (cnpj && D.clientes.find(x => soDig(x.cnpj) === cnpj)) || (dados.cod && D.clientes.find(x => x.cod && x.cod === dados.cod)) || null;
  if (!c && dados.abrev) c = D.clientes.find(x => semAcento(x.abrev) === semAcento(dados.abrev)) || null;
  if (!c && dados.nome) c = D.clientes.find(x => semAcento(x.nome) === semAcento(dados.nome)) || null;
  if (!c) { c = { id: uid(), nome: '', abrev: '', cod: '', cnpj: '', ie: '', endereco: '', bairro: '', cidade: '', uf: '', cep: '', email: '', fone: '', contato: '', obs: '' }; D.clientes.push(c); }
  for (const k of Object.keys(dados)) if (dados[k] && !c[k]) c[k] = k === 'cnpj' ? soDig(dados[k]) : dados[k];
  return c;
}

/* ================== PEDIDOS ================== */
const pctDe = (p) => Number(p.comissaoPct ?? D.config.comissaoPct ?? 2) || 0;
/* comissão: base da NF pode ser diferente do valor da NF (ex.: sem IPI/frete) */
const fatorBase = (nf) => nf && nf.base != null && nf.valor ? nf.base / nf.valor : 1;
const comPa = (p, nf, pa) => r2(pa.valor * fatorBase(nf) * pctDe(p) / 100);
const comNF = (p, nf) => r2((nf.base != null ? nf.base : nf.valor) * pctDe(p) / 100);
/* base da comissão a partir dos itens faturados (regra configurável: produtos | produtosIPI | totalNF) */
function baseDeItens(p, qtds) {
  const regra = D.config.regraBase || 'totalNF';
  if (regra === 'totalNF') return null;
  return r2(p.itens.reduce((s, it, k) => { const q = Number(qtds[k]) || 0; if (!q) return s; const prop = it.qtd ? q / it.qtd : 0; return s + q * (Number(it.preco) || 0) + (regra === 'produtosIPI' ? (Number(it.ipi) || 0) * prop : 0); }, 0));
}
function valorNFDeItens(p, qtds) {
  let v = p.itens.reduce((s, it, k) => { const q = Number(qtds[k]) || 0; if (!q) return s; const prop = it.qtd ? q / it.qtd : 0; return s + q * (Number(it.preco) || 0) + ((Number(it.ipi) || 0) + (Number(it.st) || 0)) * prop; }, 0);
  const tudo = p.itens.every((it, k) => (Number(qtds[k]) || 0) >= (Number(it.qtd) || 0)) && !(p.notas || []).length;
  if (tudo && p.frete) v += Number(p.frete) || 0;
  return r2(v);
}
let parserPedido = (pags) => parsePedidoLabor(pags);
function infoPedido(p) {
  const fat = p.itens.map(() => 0);
  for (const nf of p.notas || []) for (const x of nf.itens || []) if (fat[x.i] != null) fat[x.i] += Number(x.qtd) || 0;
  const itens = p.itens.map((it, i) => ({ ...it, fat: fat[i], pend: Math.max(0, (Number(it.qtd) || 0) - fat[i]) }));
  /* 07/12/2026 (pedido do usuário): "Total do pedido" = TOTAL do PDF, com IPI, ST (ICMS-ST) e frete,
     o mesmo valor que vira o faturamento e a base da comissão. "produtos" = só qtd × preço (tabela de itens, pedido mínimo). */
  const produtos = r2(p.itens.reduce((s, it) => s + (Number(it.qtd) || 0) * (Number(it.preco) || 0), 0));
  const total = r2(Number(p.total) || 0) || produtos;
  const valorPend = r2(itens.reduce((s, it) => s + it.pend * (Number(it.preco) || 0), 0));
  const totalNF = r2((p.notas || []).reduce((s, nf) => s + (Number(nf.valor) || 0), 0));
  const parcelas = (p.notas || []).flatMap(nf => nf.parcelas || []);
  const pagas = parcelas.filter(pa => pa.pagoEm);
  const recebido = r2(pagas.reduce((s, pa) => s + pa.valor, 0));
  const pct = pctDe(p);
  const h = hoje();
  const atrasadas = parcelas.filter(pa => !pa.pagoEm && pa.vencimento < h);
  let status, cor;
  if (p.cancelado) { status = 'Cancelado'; cor = 'cinza'; }
  else if (!(p.notas || []).length) { status = 'Aguardando faturamento'; cor = 'amarelo'; }
  else if (valorPend > 0.01) { status = 'Faturado parcial'; cor = 'azul'; }
  else if (parcelas.length && pagas.length === parcelas.length) { status = 'Pago'; cor = 'verde'; }
  else { status = 'Faturado'; cor = 'azul'; }
  if (!p.cancelado && atrasadas.length) { status += ' · atraso'; cor = 'vermelho'; }
  const pendPrev = itens.filter(it => it.pend > 0 && it.prevFat).map(it => it.prevFat).sort();
  return { itens, total, produtos, valorPend, totalNF, parcelas, pagas, recebido, pct, comissaoTotal: r2((p.notas || []).reduce((s, nf) => s + comNF(p, nf), 0)), comissaoRecebida: r2((p.notas || []).reduce((s, nf) => s + (nf.parcelas || []).filter(pa => pa.pagoEm).reduce((a, pa) => a + comPa(p, nf, pa), 0), 0)), status, cor, atrasadas, proxPrevFat: pendPrev[0] || '', pctFat: total ? Math.min(1, totalNF / total) : 0 };
}
function todasParcelas() {
  const out = [];
  for (const p of D.pedidos) { if (p.cancelado) continue; for (const nf of p.notas || []) for (const pa of nf.parcelas || []) out.push({ p, nf, pa, com: comPa(p, nf, pa) }); }
  return out;
}
function gerarParcelas(valor, emissao, condicao) {
  const dias = diasCondicao(condicao); if (!dias.length || !emissao || !(valor > 0)) return [];
  const n = dias.length; const base = Math.floor(valor / n * 100) / 100;
  return dias.map((d, i) => ({ id: uid(), n: z(i + 1), dias: d, valor: i === n - 1 ? r2(valor - base * (n - 1)) : base, vencimento: addDias(emissao, d), pagoEm: '' }));
}
function alertasItens(itens, total) {
  const a = [];
  itens.forEach((it) => {
    const pr = produto(it.codigo);
    if (!pr) { if (PROD.produtos.length) a.push({ t: 'amarelo', m: `${it.codigo}: produto não está na tabela de preços ${PROD.vigencia || 'atual'}.` }); return; }
    if (pr.embarque && it.qtd && it.qtd % pr.embarque !== 0) a.push({ t: 'amarelo', m: `${pr.principio} (${it.codigo}): ${it.qtd} cx não é múltiplo da caixa de embarque (${pr.embarque}). A tabela de preços pede múltiplos ou preço maior.` });
    if (typeof bi === 'function' && REL) { const bp = bi().prods.find(x => x.codigo === String(it.codigo)); if (bp && (bp.estNeg || bp.farolEst === '🔴') && (Number(it.qtd) || 0) * (Number(it.preco) || 0) < 5000) a.push({ t: 'vermelho', m: `${pr.principio} (${it.codigo}): sem saldo em estoque (${bp.estoque != null ? bp.estoque.toLocaleString('pt-BR') : '—'}). Item com estoque negativo exige mínimo de R$ 5.000,00.` }); }
    if (it.preco && it.preco < pr.preco - 0.004) a.push({ t: 'vermelho', m: `${pr.principio} (${it.codigo}): preço ${brl(it.preco)} abaixo da tabela prioritária (${brl(pr.preco)}).` });
  });
  if (itens.length && total < (D.config.pedidoMinimo || 0)) a.push({ t: 'amarelo', m: `Total ${brl(total)} abaixo do pedido mínimo de ${brl(D.config.pedidoMinimo)}. Consultar a diretoria antes.` });
  return a;
}

/* ================== CICLOS DE COMISSÃO ==================
   Liquidações de 27 do mês anterior a 26 do mês → comissão paga no dia 10 do mês seguinte.
   Ex.: liquidado entre 27/10 e 26/11 → recebe em 10/12. */
function cicloDe(iso) { let [y, m, d] = iso.split('-').map(Number); if (d >= 27) { m++; if (m > 12) { m = 1; y++; } } return `${y}-${z(m)}`; }
function infoCiclo(id) {
  const [y, m] = id.split('-').map(Number);
  const ini = m === 1 ? `${y - 1}-12-27` : `${y}-${z(m - 1)}-27`;
  const fim = `${id}-26`;
  const pag = m === 12 ? `${y + 1}-01-10` : `${y}-${z(m + 1)}-10`;
  const h = hoje();
  const situacao = h > pag ? 'Pago' : h > fim ? 'A receber' : h >= ini ? 'Em andamento' : 'Futuro';
  return { id, ini, fim, pag, situacao };
}
function mapaCiclos() {
  const M = new Map(); const h = hoje();
  const g = (id) => { if (!M.has(id)) M.set(id, { ...infoCiclo(id), rel: 0, relN: 0, temRel: false, dup: 0, dupN: 0, sis: 0, sisN: 0, prev: 0, prevN: 0, atrasoPrev: 0 }); return M.get(id); };
  for (const c of D.comissoes) { const x = g(c.ciclo); x.rel += c.valor; x.relN++; x.temRel = true; if (c.dup) { x.dup += c.valor; x.dupN++; } }
  for (const { pa, com } of todasParcelas()) {
    if (pa.pagoEm) { const x = g(cicloDe(pa.pagoEm)); x.sis += com; x.sisN++; }
    else { const venc = pa.vencimento < h ? h : diaUtilVenc(pa.vencimento); const x = g(cicloDe(venc)); x.prev += com; x.prevN++; if (pa.vencimento < h) x.atrasoPrev += com; }
  }
  g(cicloDe(h));
  for (const x of M.values()) { x.rel = r2(x.rel); x.sis = r2(x.sis); x.prev = r2(x.prev); x.dup = r2(x.dup); x.estimado = x.temRel ? x.rel : r2(x.sis + (x.situacao === 'Em andamento' || x.situacao === 'Futuro' ? x.prev : 0)); }
  return M;
}
const nomeCiclo = (c) => `${dtCurta(c.ini)} a ${dtCurta(c.fim)}`;
const dtPag = (c) => c && c.pagMes ? (MESES[Number(c.pag.slice(5, 7)) - 1] + '/' + c.pag.slice(0, 4)) : dt(c && c.pag);

/* ================== RELATÓRIO DE COMISSÃO ================== */
function indiceParcelas() {
  const I = new Map();
  for (const p of D.pedidos) for (const nf of p.notas || []) for (const pa of nf.parcelas || []) I.set(nfKey(nf.numero, pa.n), { p, nf, pa });
  return I;
}
/* liga as linhas do relatório às parcelas do sistema e marca como pagas */
function vincularComissoes() {
  const I = indiceParcelas(); let marcadas = 0;
  // aprende o nome do relatório (ex.: "OKEY MED") para clientes cujo nome começa com ele
  for (const ab of new Set(D.comissoes.map(c => c.abrev).filter(Boolean))) {
    const k = semAcento(ab); if (!k || D.clientes.some(c => semAcento(c.abrev) === k)) continue;
    const cand = D.clientes.filter(c => !c.abrev && (semAcento(c.nome) + ' ').startsWith(k + ' '));
    if (cand.length === 1) cand[0].abrev = ab;
  }
  for (const c of D.comissoes) {
    if (c.dup) { c.vinc = null; continue; }
    const v = I.get(nfKey(c.nf, c.par));
    if (v) {
      c.vinc = { pedidoId: v.p.id, notaId: v.nf.id, parcelaId: v.pa.id };
      if (v.pa.pagoEm !== c.liquidacao) { v.pa.pagoEm = c.liquidacao; v.pa.fonte = 'relatório'; marcadas++; }
      v.pa.fonte = 'relatório';
      const cl = cliente(v.p.clienteId); if (cl && !cl.abrev && c.abrev) cl.abrev = c.abrev;
      if (c.pedidoErp && !v.p.erp) v.p.erp = c.pedidoErp;
    } else c.vinc = null;
  }
  return marcadas;
}
function conferenciaCiclo(id) {
  const linhas = D.comissoes.filter(c => c.ciclo === id);
  const dup = linhas.filter(c => c.dup);
  const semVinc = linhas.filter(c => !c.dup && !c.vinc);
  const div = linhas.filter(c => c.vinc).map(c => { const p = D.pedidos.find(x => x.id === c.vinc.pedidoId); const nf = p?.notas.find(n => n.id === c.vinc.notaId); const pa = nf?.parcelas.find(x => x.id === c.vinc.parcelaId); return { c, p, nf, pa }; }).filter(x => x.pa && Math.abs(x.pa.valor - x.c.base) > 0.05);
  const chaves = new Set(linhas.map(c => nfKey(c.nf, c.par)));
  const ausentes = linhas.length ? todasParcelas().filter(x => x.pa.pagoEm && cicloDe(x.pa.pagoEm) === id && !chaves.has(nfKey(x.nf.numero, x.pa.n))) : [];
  const rel = D.relatorios.find(r => (r.ciclos || []).includes(id));
  return { linhas, dup, semVinc, div, ausentes, rel };
}

/* ================== INFRA DE TELA ================== */
const UI = { fPed: 'abertos', bPed: '', fRec: 'aberto', bRec: '', ciclo: null, bProd: '', gProd: '', bCli: '' };
let _tTimer = null;
function aviso(msg, ms = 3000) { ms = Math.min(20000, Math.max(6000, ms * 2, String(msg).length * 90)); /* 21/12/2026: aviso mais tempo na tela */ const t = $('#toast'); t.textContent = msg; t.classList.add('ver'); clearTimeout(_tTimer); _tTimer = setTimeout(() => t.classList.remove('ver'), ms); }
function carregando(on, txt = 'Lendo arquivo…') { const c = $('#carregando'); c.textContent = txt; c.classList.toggle('ver', on); }
function modal(html, cls = '') { const m = $('#modal'); m.className = cls; m.innerHTML = html; m.oncancel = null; if (!m.open) m.showModal(); return m; }
function fecharModal() { const m = $('#modal'); if (m.open) m.close(); m.innerHTML = ''; }
function confirmar(msg, ok = 'Confirmar', perigo = false) {
  return new Promise(res => {
    const d = $('#confirma');
    d.innerHTML = `<div class="m-topo">Confirme</div><div class="m-corpo"><div style="line-height:1.5">${msg}</div></div><div class="m-rodape"><span class="esp"></span><button class="btn" data-r="0">Cancelar</button><button class="btn ${perigo ? 'perigo' : 'prim'}" data-r="1">${ok}</button></div>`;
    d.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) { d.close(); res(b.dataset.r === '1'); } };
    d.oncancel = () => res(false);
    d.showModal();
  });
}
function escolherArquivo(accept, multiplo = false) {
  return new Promise(res => { const i = $('#arquivo'); i.value = ''; i.accept = accept; i.multiple = multiplo; i.onchange = () => res([...i.files]); i.click(); });
}
function baixar(nome, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
const tag = (txt, cor = '') => `<span class="tag ${cor}">${esc(txt)}</span>`;
const ir = (h) => { if (location.hash === '#' + h) render(); else location.hash = h; };
const lerPlanilha = async (file) => { const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false }); const ws = wb.Sheets[wb.SheetNames[0]]; return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }); };
async function textoDoPdf(buf) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0 }).promise;
  const pags = [];
  for (let n = 1; n <= doc.numPages; n++) { const pg = await doc.getPage(n); const tc = await pg.getTextContent(); pags.push(tc.items.map(i => ({ x: i.transform[4], y: i.transform[5], s: i.str }))); }
  return pags;
}

/* abas com ícones de linha (o desenho fica em index.html; a cor vem do estilo) */
/* ordem e ícones iguais aos da Hipolabor/Olimed/Injex (07/12/2026); abas próprias (Calculadora) antes do Backup */
const ABAS = [['painel', 'painel', 'Painel'], ['dashboard', 'dash', 'Dashboard'], ['importar', 'caixa', 'Importar pedido'], ['recebimentos', 'cartao', 'Recebimentos'], ['comissao', 'cifrao', 'Comissão'], ['produtos', 'capsula', 'Tabela de preços'], ['clientes', 'hospital', 'Clientes'], ['calculadora', 'calc', 'Calculadora'], ['backup', 'boia', 'Backup']].map(([k, ic, t]) => [k, `<svg class="ic" aria-hidden="true"><use href="#i-${ic}"/></svg>${t}`]);
function render() {
  const [rota, id, extra] = (location.hash.slice(1) || 'painel').split('/');
  const aba = { pedido: 'importar', editar: 'importar', pedidos: 'importar' }[rota] || rota;
  const atraso = todasParcelas().filter(x => !x.pa.pagoEm && x.pa.vencimento < hoje()).length;
  $('#abas').innerHTML = ABAS.map(([k, t]) => `<a href="#${k}" class="${k === aba ? 'ativa' : ''}">${t}${k === 'recebimentos' && atraso ? `<span class="cont">${atraso}</span>` : ''}</a>`).join('');
  const foco = document.activeElement && document.activeElement.id ? { id: document.activeElement.id, s: document.activeElement.selectionStart } : null;
  const V = { importar: () => vImportar(), calculadora: () => vCalculadora(), dashboard: () => vDashboard(id || 'exec', extra), painel: vPainel, pedidos: vPedidos, pedido: () => vPedido(id), editar: () => vEditor(id, 'pedido'), montar: () => id ? vEditor(id, 'rascunho') : vMontar(), recebimentos: vRecebimentos, comissao: vComissao, produtos: vProdutos, clientes: vClientes, backup: vBackup }[rota] || vPainel;
  _grafPend = [];
  $('#app').innerHTML = V();
  montarGraficos();
  if (foco) { const el = document.getElementById(foco.id); if (el) { el.focus(); try { if (foco.s != null) el.setSelectionRange(foco.s, foco.s); } catch {} } }
}

/* ================== PAINEL ================== */
function cartoesComissao(M) {
  const h = hoje();
  const ord = [...M.values()].sort((a, b) => a.pag.localeCompare(b.pag));
  const prox = ord.find(c => c.pag >= h);
  const atual = M.get(cicloDe(h));
  const seg = prox && prox.id !== atual.id ? atual : M.get(cicloDe(addDias(atual.fim, 1))) || { ...infoCiclo(cicloDe(addDias(atual.fim, 1))), sis: 0, prev: 0, temRel: false, rel: 0, estimado: 0, prevN: 0, aj: 0 };
  const txtAj = (c) => c.aj ? `<br><b style="color:${c.aj < 0 ? 'var(--vermelho)' : 'var(--verde)'}">${c.aj < 0 ? 'inclui débito' : 'inclui crédito'} de ${brl(Math.abs(c.aj))} (acerto de contas)</b>` : '';
  const det1 = prox.temRel ? `Confirmado pelo relatório da Labor${prox.dup ? ` · <b style="color:var(--vermelho)">contém ${brl(prox.dup)} em linha duplicada</b>` : ''}` : prox.situacao === 'A receber' ? 'Estimativa pelo sistema. Importe o relatório de comissões da Labor quando chegar.' : `Já liquidado ${brl(prox.sis)} + previsto ${brl(prox.prev)}`;
  return `
  <div class="card kpi"><div class="rot">💰 Recebe em ${dtPag(prox)}</div><div class="val">${brl(prox.estimado)}</div><div class="det">Liquidações de ${nomeCiclo(prox)}<br>${det1}${txtAj(prox)}</div></div>
  <div class="card kpi azul"><div class="rot">📅 Ciclo ${nomeCiclo(seg)} → recebe em ${dtPag(seg)}</div><div class="val">${brl(r2(seg.sis + seg.prev + (seg.aj || 0)))}</div><div class="det">Já liquidado ${brl(seg.sis)} · previsto ${brl(seg.prev)}${seg.prevN ? ` (${seg.prevN} parcela${seg.prevN > 1 ? 's' : ''} em aberto)` : ''}${seg.atrasoPrev ? `<br>inclui ${brl(seg.atrasoPrev)} de parcelas vencidas` : ''}${txtAj(seg)}</div></div>`;
}
function vPainel() {
  const M = mapaCiclos(), h = hoje();
  const P = todasParcelas();
  const atr = P.filter(x => !x.pa.pagoEm && x.pa.vencimento < h);
  const ativos = D.pedidos.filter(p => !p.cancelado).map(p => ({ p, i: infoPedido(p) }));
  const aFat = ativos.filter(x => x.i.valorPend > 0.01);
  const alertas = [];
  if ((D.pedidos.length || D.comissoes.length) && (!D.config.ultimoBackup || difDias(D.config.ultimoBackup.slice(0, 10), h) > 7)) alertas.push(`<div class="aviso amarelo">🛟 ${D.config.ultimoBackup ? `Último backup em ${dt(D.config.ultimoBackup)}.` : 'Você ainda não fez backup.'} Os dados ficam só neste navegador. <a class="btn peq" href="#backup">Fazer backup</a></div>`);
  if (!PROD.produtos.length) alertas.push(`<div class="aviso azul">💊 Importe a tabela de preços para montar pedidos com os preços certos. <a class="btn peq" href="#produtos">Importar tabela de preços</a></div>`);
  else { const mes = MESES[Number(h.slice(5, 7)) - 1]; if (false) alertas.push(`<div class="aviso azul">💊 A tabela de preços carregada é de <b>${esc(PROD.vigencia || '?')}</b>. Se já chegou a de ${mes}, importe a nova. <a class="btn peq" href="#produtos">Produtos</a></div>`); }
  for (const c of M.values()) if (c.dupN && c.situacao !== 'Pago') alertas.push(`<div class="aviso vermelho">⚠️ O relatório do ciclo ${nomeCiclo(c)} tem ${c.dupN} linha(s) repetida(s) somando ${brl(c.dup)}. Confira com a Labor. <a class="btn peq" href="#comissao" data-a="verCiclo" data-id="${c.id}">Ver</a></div>`);
  const vencProx = P.filter(x => !x.pa.pagoEm && x.pa.vencimento <= addDias(h, 30)).sort((a, b) => a.pa.vencimento.localeCompare(b.pa.vencimento));
  return `
  <div class="cab-sec"><h2>Painel</h2><span class="sub">${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</span>
    <div class="acoes"><button class="btn" data-a="importarPdf">📄 Importar PDF de pedido</button><a class="btn prim" href="#importar">📥 Importar pedido</a></div></div>
  ${alertas.length ? `<div class="pilha" style="margin-bottom:16px">${alertas.join('')}</div>` : ''}
  <div class="grade g4">
    ${cartoesComissao(M)}
    <div class="card kpi ${atr.length ? 'vermelho' : ''}"><div class="rot">⏰ Parcelas em atraso</div><div class="val">${atr.length ? brl(atr.reduce((s, x) => s + x.pa.valor, 0)) : '—'}</div><div class="det">${atr.length ? `${atr.length} parcela${atr.length > 1 ? 's' : ''} · ${brl(atr.reduce((s, x) => s + x.com, 0))} de comissão parada` : 'Nenhuma parcela vencida em aberto'}</div></div>
    <div class="card kpi amarelo"><div class="rot">📦 A faturar</div><div class="val">${brl(aFat.reduce((s, x) => s + x.i.valorPend, 0))}</div><div class="det">${aFat.length} pedido${aFat.length === 1 ? '' : 's'} com saldo a faturar${aFat.some(x => x.i.proxPrevFat) ? `<br>próx. faturamento previsto ${dt(aFat.map(x => x.i.proxPrevFat).filter(Boolean).sort()[0])}` : ''}</div></div>
  </div>
  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>💳 Vencimentos (vencidos e próximos 30 dias)<a class="mais" href="#recebimentos">ver todos →</a></h3>${tabelaParcelas(vencProx.slice(0, 12), true)}</div>
    <div class="card pad"><h3>📦 Pedidos a faturar<a class="mais" href="#importar">ver todos →</a></h3>${aFat.length ? `<div class="tab-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Data</th><th class="n">A faturar</th><th>Previsão</th></tr></thead><tbody>${aFat.sort((a, b) => (a.p.data || '').localeCompare(b.p.data || '')).slice(0, 12).map(({ p, i }) => `<tr class="clica" data-a="abrirPedido" data-id="${p.id}"><td class="forte">${esc(p.numero || '—')}</td><td>${esc(curtoCliente(p.clienteId))}</td><td class="nowrap">${dt(p.data)}</td><td class="n">${brl(i.valorPend)}</td><td>${i.proxPrevFat ? dt(i.proxPrevFat) : '<span class="mini">—</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Nenhum pedido aguardando faturamento.</div>'}</div>
  </div>`;
}
function situacaoParcela(pa) {
  const h = hoje();
  if (pa.pagoEm) return tag(`Paga ${dtCurta(pa.pagoEm)}${pa.fonte === 'relatório' ? ' ✓rel.' : ''}`, 'verde');
  const d = difDias(h, pa.vencimento);
  if (d < 0) return tag(`Vencida há ${-d} dia${d === -1 ? '' : 's'}`, 'vermelho');
  if (d === 0) return tag('Vence hoje', 'amarelo');
  return tag(`Vence em ${d} dia${d === 1 ? '' : 's'}`, d <= 7 ? 'amarelo' : 'cinza');
}
function tabelaParcelas(lista, compacta = false) {
  if (!lista.length) return '<div class="vazio">Nada por aqui.</div>';
  const tv = r2(lista.reduce((s, x) => s + x.pa.valor, 0)), tc = r2(lista.reduce((s, x) => s + x.com, 0));
  return `<div class="tab-wrap"><table><thead><tr><th>Vencimento</th><th>Cliente</th>${compacta ? '' : '<th>Pedido</th>'}<th>Parcela</th><th class="n">Valor</th><th class="n">Comissão</th><th>Situação</th><th></th></tr></thead><tbody>
  ${lista.map(({ p, nf, pa, com }) => `<tr><td class="nowrap forte">${dt(pa.vencimento)}</td><td><a href="#pedido/${p.id}" title="${esc(nomeCliente(p.clienteId))}" style="display:inline-block;max-width:${compacta ? 150 : 260}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle">${esc(curtoCliente(p.clienteId))}</a></td>${compacta ? '' : `<td>${esc(p.numero || (p.erp ? 'ERP ' + p.erp : '—'))}</td>`}<td class="nowrap">${esc(pa.n)}/${nf.parcelas.length}</td><td class="n">${brl(pa.valor)}</td><td class="n">${brl(com)}</td><td>${situacaoParcela(pa)}</td><td class="n"></td></tr>`).join('')}
  </tbody>${compacta ? '' : `<tfoot><tr><td colspan="4">${lista.length} parcela(s)</td><td class="n">${brl(tv)}</td><td class="n">${brl(tc)}</td><td colspan="2"></td></tr></tfoot>`}</table></div>`;
}

/* ================== PEDIDOS ================== */
function zonaPdf() { return `<div class="zona" data-a="importarPdf" data-zona="pdf"><span class="ico">📄</span><b>Arraste aqui o PDF da nota fiscal (DANFE)</b> da Labor, ou clique para escolher.<div class="mini" style="margin-top:4px">A nota traz a data de faturamento e os vencimentos das duplicatas: as parcelas e a comissão saem exatamente como a Labor cobra. Pode soltar várias de uma vez. (O espelho do pedido ainda é aceito, mas os vencimentos ficam estimados pela data do pedido até a nota chegar.)</div></div>`; }
function vPedidos() {
  const F = { abertos: ['A faturar', x => !x.p.cancelado && x.i.valorPend > 0.01], receber: ['Faturados a receber', x => !x.p.cancelado && x.i.parcelas.some(pa => !pa.pagoEm)], atraso: ['Em atraso', x => !x.p.cancelado && x.i.atrasadas.length], pagos: ['Pagos', x => x.i.status.startsWith('Pago')], todos: ['Todos', x => !x.p.cancelado], cancelados: ['Cancelados', x => x.p.cancelado] };
  const todos = D.pedidos.map(p => ({ p, i: infoPedido(p) }));
  const lista = BUSCA.registros(todos.filter(F[UI.fPed][1]), UI.bPed, x => [x.p.numero, x.p.erp, nomeCliente(x.p.clienteId), curtoCliente(x.p.clienteId), ...(x.p.notas || []).map(n => n.numero)].join(' '), { campo: 'bPed', base: todos }).sort((a, c) => (c.p.data || '').localeCompare(a.p.data || '') || String(c.p.numero).localeCompare(String(a.p.numero)));
  return `
  <div class="cab-sec"><h2>Pedidos</h2><span class="sub">${D.pedidos.length} no sistema</span><div class="acoes"><a class="btn prim" href="#importar">📥 Importar pedido</a></div></div>
  ${zonaPdf()}
  <div class="cab-sec" style="margin-top:18px"><div class="filtros">${Object.entries(F).map(([k, [t]]) => `<button class="f ${UI.fPed === k ? 'on' : ''}" data-a="filtro" data-k="fPed" data-v="${k}">${t} <span style="opacity:.7">${todos.filter(F[k][1]).length}</span></button>`).join('')}</div>
  <input class="inp busca" id="bPed" data-ui="bPed" placeholder="🔎 Buscar cliente, nº, ERP ou NF" value="${esc(UI.bPed)}" style="margin-left:auto" /></div>
  <div class="card">${lista.length ? `<div class="tab-wrap"><table><thead><tr><th>Pedido</th><th>ERP</th><th>Data</th><th>Cliente</th><th>Condição</th><th class="n">Total</th><th>Faturado</th><th class="n">Comissão</th><th>Situação</th><th></th></tr></thead><tbody>
    ${lista.map(({ p, i }) => `<tr class="clica" data-a="abrirPedido" data-id="${p.id}"><td class="forte">${esc(p.numero || '—')}${p.origem === 'avulso' ? ' <span class="mini">(antigo)</span>' : ''}</td><td>${esc(p.erp || '—')}</td><td class="nowrap">${dt(p.data)}</td><td>${esc(curtoCliente(p.clienteId))}</td><td class="mini">${esc(p.condicao || '')}</td><td class="n">${brl(i.total || i.totalNF)}</td><td style="min-width:110px"><div class="barra"><i style="width:${Math.round(i.pctFat * 100)}%"></i></div><span class="mini">${Math.round(i.pctFat * 100)}%</span></td><td class="n">${brl(i.comissaoTotal)}</td><td>${tag(i.status, i.cor)}</td><td>${p.temPdf ? '📄' : ''}</td></tr>`).join('')}
  </tbody></table></div>` : `<div class="vazio">Nenhum pedido ${UI.fPed === 'todos' ? '' : 'neste filtro'}.${!D.pedidos.length ? '<br>Importe o PDF de um pedido ou monte um novo.' : ''}</div>`}</div>`;
}

function vPedido(id) {
  const p = D.pedidos.find(x => x.id === id);
  if (!p) return '<div class="vazio">Pedido não encontrado. <a href="#importar">Voltar</a></div>';
  const i = infoPedido(p), c = cliente(p.clienteId) || {};
  const alertas = p.itens.length ? alertasItens(p.itens, i.produtos) : [];
  return `
  <div class="cab-sec"><a class="btn peq" href="#importar">← Pedidos</a><h2>Pedido ${esc(p.numero || '(sem número)')}</h2>${tag(i.status, i.cor)}${p.origem === 'avulso' ? tag('pedido antigo', 'cinza') : ''}
    <div class="acoes">${p.temPdf ? `<button class="btn" data-a="abrirPdf" data-id="${p.id}">📄 Abrir PDF</button>` : ''}<button class="btn" data-a="anexarPdf" data-id="${p.id}">${p.temPdf ? '↻ Trocar PDF' : '📄 Anexar PDF'}</button>
    </div></div>
  <div class="card pad"><div class="info-grid">
    <div><span>Cliente</span><b>${esc(c.nome || '—')}</b><div class="mini">${esc([fmtCnpj(c.cnpj), [c.cidade, c.uf].filter(Boolean).join('/')].filter(Boolean).join(' · '))}</div></div>
    <div><span>Data</span>${dt(p.data)}</div>
    <div><span>Nº ERP Labor</span>${esc(p.erp || '—')}</div>
    <div><span>Condição</span>${esc(p.condicao || '—')}</div>
    <div><span>Total do pedido</span><b>${brl(i.total || i.totalNF)}</b></div>
    <div><span>Faturado</span>${brl(i.totalNF)} <span class="mini">(${Math.round(i.pctFat * 100)}%)</span></div>
    <div><span>Comissão ${n2(i.pct).replace(',00', '')}%</span>${brl(i.comissaoTotal)} <span class="mini">· recebida ${brl(i.comissaoRecebida)}</span></div>
    ${p.obs ? `<div style="grid-column:1/-1"><span>Observações</span>${esc(p.obs)}</div>` : ''}
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="btn peq" data-a="editarPedido" data-id="${p.id}">✎ Editar dados e itens</button><button class="btn peq" data-a="cancelarPedido" data-id="${p.id}">${p.cancelado ? '↺ Reativar pedido' : '⊘ Cancelar pedido'}</button><button class="btn peq perigo" data-a="excluirPedido" data-id="${p.id}">Excluir</button></div></div>
  ${alertas.length ? `<div class="pilha" style="margin-top:14px">${alertas.map(a => `<div class="aviso ${a.t}">${esc(a.m)}</div>`).join('')}</div>` : ''}
  ${p.itens.length ? `<div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Qtd</th><th class="n">Faturado</th><th class="n">Pendente</th><th>Prev. fat.</th><th class="n">Preço</th><th class="n">Total</th></tr></thead><tbody>
    ${i.itens.map(it => `<tr><td>${esc(it.codigo)}</td><td>${esc(it.descricao || nomeProduto(produto(it.codigo)))}</td><td class="n">${nInt(it.qtd)}</td><td class="n">${nInt(it.fat)}</td><td class="n ${it.pend ? 'forte' : ''}">${nInt(it.pend)}</td><td>${it.prevFat ? tag(dt(it.prevFat), it.pend ? 'amarelo' : 'cinza') : ''}</td><td class="n">${brl(it.preco)}</td><td class="n">${brl(it.qtd * it.preco)}</td></tr>`).join('')}
  </tbody><tfoot><tr><td colspan="2">${p.itens.length} itens</td><td class="n">${nInt(p.itens.reduce((s, x) => s + (+x.qtd || 0), 0))}</td><td class="n">${nInt(i.itens.reduce((s, x) => s + x.fat, 0))}</td><td class="n">${nInt(i.itens.reduce((s, x) => s + x.pend, 0))}</td><td></td><td></td><td class="n">${brl(i.produtos)}</td></tr></tfoot></table></div></div>` : ''}
  <div class="card pad" style="margin-top:16px"><h3>💳 Parcelas e comissão</h3>
    ${(p.notas || []).length ? p.notas.map(nf => `<div class="nf"><div class="nf-cab"><b>${nf.auto ? 'Faturamento' : 'NF ' + esc(nf.numero) + (nf.serie ? '-' + esc(nf.serie) : '')}</b><span class="mini">${nf.auto ? `estimado: data do pedido ${dt(nf.emissao)} + ${esc(nf.condicao || '')} dias · importe a nota fiscal para ter os vencimentos reais` : `emitida em ${dt(nf.emissao)} · duplicatas da nota (${esc(nf.condicao || '')} dias)`}${nf.temPdf ? ` <button class="btn peq" data-a="abrirPdf" data-id="nf-${nf.id}" style="padding:0 6px">📄 nota</button>` : ''}</span><span class="forte">${brl(nf.valor)}</span><span class="mini">comissão ${brl(comNF(p, nf))}${nf.base != null && Math.abs(nf.base - nf.valor) > 0.01 ? ` <span class="mini">(base ${brl(nf.base)})</span>` : ''}</span></div>
      ${nf.auto || !window.AvisoFaturado ? `<div class="tab-wrap"><table><thead><tr><th>Parc.</th><th>Vencimento</th><th class="n">Valor</th><th class="n">Comissão</th><th>Situação</th><th></th></tr></thead><tbody>${nf.parcelas.map(pa => `<tr><td>${esc(pa.n)}</td><td>${dt(pa.vencimento)}</td><td class="n">${brl(pa.valor)}</td><td class="n">${brl(comPa(p, nf, pa))}</td><td>${situacaoParcela(pa)}${pa.pagoEm ? ` <span class="mini">→ recebe ${dtPag(infoCiclo(cicloDe(pa.pagoEm)))}</span>` : ''}</td><td class="n"></td></tr>`).join('')}</tbody></table></div>` : ''}</div>`).join('') : `<div class="vazio">Sem parcelas: confira a condição de pagamento do pedido (ex.: 42/56/70/84).</div>`}
    ${quadroParcelasLabor(p)}
  </div>`;
}

/* ---------- importar PDF ---------- */
async function importarPdfs(files) {
  files = files.filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  if (!files.length) return aviso('Escolha um arquivo PDF.');
  for (const f of files) await importarUmPdf(f);
}
async function importarUmPdf(file) {
  carregando(true, `Lendo ${file.name}…`);
  let r;
  let pags;
  try { pags = await textoDoPdf(await file.arrayBuffer());
    /* 08/12/2026: nota fiscal (DANFE) → lança a nota com as duplicatas reais; espelho do pedido continua aceito */
    if (typeof ehDanfe === 'function' && ehDanfe(pags)) { carregando(false); return importarNF(file, pags); }
    r = parserPedido(pags); }
  catch (e) { carregando(false); console.error(e); aviso(`Não consegui abrir ${file.name}: ${e.message || e}`, 6000); return; }
  carregando(false);
  const ped = r.pedido;
  const existente = ped.numero && D.pedidos.find(p => String(p.numero) === String(ped.numero));
  const cnpj = soDig(ped.cliente.cnpj);
  const cliExist = cnpj && D.clientes.find(c => soDig(c.cnpj) === cnpj);
  const rasc = cliExist ? D.rascunhos.filter(x => x.clienteId === cliExist.id) : [];
  const tot = r2(ped.itens.reduce((s, it) => s + (it.total || 0), 0));
  const al = alertasItens(ped.itens.map(it => ({ ...it, qtd: it.qtd || 0, preco: it.preco || 0 })), tot);
  return new Promise(res => {
    const m = modal(`<div class="m-topo">📄 Pedido ${esc(ped.numero || '?')} · ${esc(file.name)}<button class="x" data-r="0">×</button></div>
    <div class="m-corpo">
      ${r.avisos.length ? `<div class="aviso vermelho"><div>${r.avisos.map(esc).join('<br>')}</div></div>` : '<div class="aviso verde">✓ PDF lido sem divergências. Confira e salve.</div>'}
      <div class="info-grid">
        <div><span>Cliente</span><b>${esc(ped.cliente.nome || '—')}</b><div class="mini">${esc(fmtCnpj(ped.cliente.cnpj))} · cód. ${esc(ped.cliente.cod || '—')} · ${esc([ped.cliente.cidade, ped.cliente.uf].filter(Boolean).join('/'))}</div><div class="mini">${cliExist ? '✓ cliente já cadastrado' : '＋ será cadastrado'}</div></div>
        <div><span>Pedido / data</span>${esc(ped.numero || '—')} · ${dt(ped.data)}</div>
        <div><span>Condição</span>${esc(ped.condicao || '—')}</div>
        <div><span>Total</span><b>${brl(ped.total)}</b>${ped.frete ? `<div class="mini">frete ${brl(ped.frete)}</div>` : ''}</div>
        ${ped.obs ? `<div style="grid-column:1/-1"><span>Informações adicionais</span>${esc(ped.obs)}</div>` : ''}
      </div>
      <div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px"><table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">Tabela</th><th class="n">Total</th><th>Prev. fat.</th></tr></thead><tbody>
        ${ped.itens.map(it => { const pr = produto(it.codigo); const dif = pr && it.preco != null && Math.abs(pr.preco - it.preco) > 0.004; return `<tr><td>${esc(it.codigo)}</td><td>${esc(it.descricao)}</td><td class="n">${it.qtd ?? '?'}</td><td class="n">${it.preco != null ? brl(it.preco) : '?'}</td><td class="n ${dif ? 'forte' : 'mini'}" style="${dif ? 'color:var(--vermelho)' : ''}">${pr ? brl(pr.preco) : '—'}</td><td class="n">${it.total != null ? brl(it.total) : '?'}</td><td>${it.prevFat ? tag(dt(it.prevFat), 'amarelo') : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" class="vazio">Nenhum item lido.</td></tr>'}
      </tbody></table></div>
      ${al.length ? `<div class="pilha">${al.map(a => `<div class="aviso ${a.t}">${esc(a.m)}</div>`).join('')}</div>` : ''}
      ${existente ? `<div class="aviso azul">O pedido nº ${esc(ped.numero)} já existe no sistema. Salvar vai <b>atualizar</b> os dados e itens dele (parcelas já pagas são mantidas).</div>` : ''}
      ${rasc.length ? `<label class="aviso azul" style="cursor:pointer"><input type="checkbox" id="impRemRasc" checked /> Remover ${rasc.length > 1 ? `os ${rasc.length} rascunhos` : 'o rascunho'} deste cliente em "Montar pedido" (este PDF é o pedido definitivo)</label>` : ''}
    </div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-r="0">Cancelar</button><button class="btn prim" data-r="1" ${!ped.numero && !ped.itens.length ? 'disabled' : ''}>${existente ? 'Atualizar pedido' : 'Salvar pedido'}</button></div>`, 'largo');
    m.oncancel = () => res();
    m.onclick = async (e) => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      if (b.dataset.r === '0') { fecharModal(); return res(); }
      const remRasc = $('#impRemRasc')?.checked;
      const cl = acharOuCriarCliente({ ...ped.cliente, email: ped.contato });
      let p = existente;
      const itens = ped.itens.map(it => ({ ...it, codigo: it.codigo, descricao: it.descricao, qtd: it.qtd || 0, preco: it.preco || 0, prevFat: it.prevFat || '' }));
      if (p) {
        const antigos = p.itens.map(x => x.codigo);
        for (const nf of p.notas || []) nf.itens = (nf.itens || []).map(x => ({ ...x, i: itens.findIndex(n => n.codigo === antigos[x.i]) })).filter(x => x.i >= 0);
        Object.assign(p, { data: ped.data || p.data, erp: ped.erp || p.erp, clienteId: cl.id, itens, condicao: ped.condicao || p.condicao, frete: ped.frete, total: ped.total, transporte: ped.transporte, obs: ped.obs, pedidoCliente: ped.pedidoCliente, extra: ped.extra || p.extra || null, origem: 'pdf' });
      } else {
        p = { id: uid(), numero: ped.numero, erp: ped.erp, data: ped.data || hoje(), clienteId: cl.id, itens, condicao: ped.condicao, frete: ped.frete, total: ped.total, transporte: ped.transporte, obs: ped.obs, pedidoCliente: ped.pedidoCliente, extra: ped.extra || null, origem: 'pdf', cancelado: false, comissaoPct: D.config.comissaoPct, notas: [], criadoEm: new Date().toISOString() };
        D.pedidos.push(p);
      }
      try { await ARQ.put(p.id, new Blob([await file.arrayBuffer()], { type: 'application/pdf' })); p.temPdf = true; p.pdfNome = file.name; }
      catch (err) { console.error(err); aviso('Pedido salvo, mas não consegui guardar o PDF neste navegador.', 5000); }
      if (remRasc) D.rascunhos = D.rascunhos.filter(x => x.clienteId !== cl.id);
      faturarAuto(p); salvar(); fecharModal(); aviso(`Pedido ${p.numero} ${existente ? 'atualizado' : 'importado e faturado'} ✓`);
      location.hash = 'pedido/' + p.id; render(); res();
    };
  });
}

/* ---------- NF ---------- */
let NFE = null;
function abrirNF(pedidoId, notaId) {
  const p = D.pedidos.find(x => x.id === pedidoId); const i = infoPedido(p);
  const nf = notaId ? p.notas.find(n => n.id === notaId) : null;
  const h = hoje();
  const qtds = i.itens.map((it, k) => { if (nf) return (nf.itens.find(x => x.i === k) || {}).qtd || 0; return it.prevFat && it.prevFat > h ? 0 : it.pend; });
  NFE = { pedidoId, notaId, numero: nf?.numero || '', serie: nf?.serie || '', emissao: nf?.emissao || h, condicao: nf?.condicao || p.condicao || '', qtds, valorManual: nf ? true : !p.itens.length, valor: nf?.valor || 0, parcelas: nf ? nf.parcelas.map(x => ({ ...x })) : [] };
  if (D.config.baseSeparada) { NFE.base = nf ? (nf.base ?? null) : null; NFE.baseManual = !!(nf && nf.base != null); }
  if (!nf) recalcNF(true);
  const linhas = i.itens.map((it, k) => `<tr><td>${esc(it.codigo)}</td><td>${esc(it.descricao || nomeProduto(produto(it.codigo)))}${it.prevFat ? ` ${tag('prev. ' + dt(it.prevFat), 'amarelo')}` : ''}</td><td class="n">${nInt(it.qtd)}</td><td class="n">${nInt(it.pend + (nf ? NFE.qtds[k] : 0))}</td><td class="n" style="width:110px"><input class="inp peq num" type="number" min="0" step="1" data-nfq="${k}" value="${NFE.qtds[k]}" /></td><td class="n">${brl(it.preco)}</td></tr>`).join('');
  modal(`<div class="m-topo">🧾 ${nf ? 'Editar' : 'Lançar'} NF · pedido ${esc(p.numero || p.erp || '')}<button class="x" data-a="fecharModal">×</button></div>
  <div class="m-corpo">
    <div class="linha-campos">
      <label class="campo">Nº da NF<input class="inp" data-nff="numero" value="${esc(NFE.numero)}" placeholder="ex.: 0154482" /></label>
      <label class="campo">Série<input class="inp" data-nff="serie" value="${esc(NFE.serie)}" placeholder="opcional" /></label>
      <label class="campo">Emissão<input class="inp" type="date" data-nff="emissao" value="${NFE.emissao}" /></label>
      <label class="campo">Condição de pagamento<input class="inp" data-nff="condicao" value="${esc(NFE.condicao)}" placeholder="30/40/50/60/70" /></label>
    </div>
    ${p.itens.length ? `<div><div class="mini" style="margin-bottom:6px">Quantidade faturada nesta NF. Itens com faturamento previsto para depois da emissão começam zerados e não entram na comissão agora.</div><div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Pedido</th><th class="n">A faturar</th><th class="n">Nesta NF</th><th class="n">Preço</th></tr></thead><tbody>${linhas}</tbody></table></div></div>` : ''}
    <div class="linha-campos"><label class="campo">${D.config.baseSeparada ? 'Valor total da NF (gera as parcelas)' : 'Valor da NF (base da comissão)'}<input class="inp num" id="nfValor" data-nff="valor" value="${n2(NFE.valor)}" inputmode="decimal" /></label>${D.config.baseSeparada ? `<label class="campo">Base da comissão <span class="mini">(${({ produtos: 'produtos sem IPI/frete', produtosIPI: 'produtos + IPI', totalNF: 'total da NF' })[D.config.regraBase || 'totalNF']})</span><input class="inp num" id="nfBase" data-nff="base" value="${NFE.base != null ? n2(NFE.base) : ''}" placeholder="= valor da NF" inputmode="decimal" /></label>` : ''}<div class="campo"><span>Comissão ${n2(pctDe(p)).replace(',00', '')}%</span><b id="nfCom" style="font-size:18px;padding-top:6px">${comNFE()}</b></div></div>
    <div id="nfParcelas">${htmlParcelasNF()}</div>
  </div>
  <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="salvarNF">Salvar NF</button></div>`, 'largo');
}
const comNFE = () => { const p = D.pedidos.find(x => x.id === NFE.pedidoId); const b = D.config.baseSeparada && NFE.base != null ? NFE.base : NFE.valor; return brl((Number(b) || 0) * (p ? pctDe(p) : D.config.comissaoPct) / 100); };
function recalcNF(gerar) {
  const p = D.pedidos.find(x => x.id === NFE.pedidoId);
  if (p && !NFE.valorManual && p.itens.length) NFE.valor = D.config.baseSeparada ? valorNFDeItens(p, NFE.qtds) : r2(p.itens.reduce((s, it, k) => s + (Number(NFE.qtds[k]) || 0) * (Number(it.preco) || 0), 0));
  if (p && D.config.baseSeparada && !NFE.baseManual && p.itens.length) NFE.base = baseDeItens(p, NFE.qtds);
  if (gerar) { const ant = NFE.parcelas; NFE.parcelas = gerarParcelas(NFE.valor, NFE.emissao, NFE.condicao).map(n => { const o = ant.find(a => a.n === n.n); return o ? { ...n, id: o.id, pagoEm: o.pagoEm || '', fonte: o.fonte } : n; }); }
}
function htmlParcelasNF() {
  if (!NFE.parcelas.length) return '<div class="aviso amarelo">Informe valor, emissão e condição de pagamento para gerar as parcelas.</div>';
  const soma = r2(NFE.parcelas.reduce((s, x) => s + (Number(x.valor) || 0), 0)); const ok = Math.abs(soma - NFE.valor) < 0.02;
  return `<div class="tab-wrap" style="border:1px solid var(--borda);border-radius:12px"><table><thead><tr><th>Parcela</th><th>Dias</th><th>Vencimento</th><th class="n">Valor</th><th>Recebe comissão (se pago no venc.)</th>${NFE.avulsa ? '<th class="c">Já paga?</th>' : ''}</tr></thead><tbody>${NFE.parcelas.map((x, k) => `<tr><td>${esc(x.n)}</td><td>${x.dias ?? ''}</td><td><input class="inp peq" type="date" data-nfp="${k}" data-c="vencimento" value="${x.vencimento}" /></td><td class="n" style="width:150px"><input class="inp peq num" data-nfp="${k}" data-c="valor" value="${n2(x.valor)}" inputmode="decimal" /></td><td class="mini">${x.pagoEm ? 'paga em ' + dt(x.pagoEm) : dtPag(infoCiclo(cicloDe(diaUtilVenc(x.vencimento))))}</td>${NFE.avulsa ? `<td class="c"><input type="checkbox" data-nfpg="${k}" ${x.pagoEm ? 'checked' : ''} /></td>` : ''}</tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Soma das parcelas</td><td class="n" style="${ok ? '' : 'color:var(--vermelho)'}">${brl(soma)}</td><td class="mini" colspan="2">${ok ? '✓ confere com a NF' : 'diferente do valor da NF'}${NFE.avulsa ? ' · marque as parcelas já pagas antes deste sistema (o relatório corrige a data de pagamento quando importado)' : ''}</td></tr></tfoot></table></div>`;
}
/* AVISO DO PEDIDO FATURADO (pedido do usuário 12/12/2026): vencimento, comissão e quando ela entra, cliente pagando em dia */
function avisoFaturadoLabor(p, nf) {
  if (!window.AvisoFaturado || !p || !nf || !(nf.parcelas || []).length) return;
  window.AvisoFaturado.mostrar(optsAvisoLabor(p, [nf]));
}
/* quadro fixo na ficha do pedido (12/12/2026): parcelas das NFs lançadas, com quando a comissão entra */
function quadroParcelasLabor(p) {
  const nfs = (p.notas || []).filter(n => !n.auto && (n.parcelas || []).length);
  if (!window.AvisoFaturado || !nfs.length) return '';
  return `<h4 style="margin:16px 0 6px">📅 Quando a comissão entra</h4>${window.AvisoFaturado.html(optsAvisoLabor(p, nfs))}`;
}
function optsAvisoLabor(p, nfs) {
  const ROT = { totalNF: 'total da nota', produtosIPI: 'produtos + IPI', produtos: 'valor dos produtos' };
  const regra = { tipo: 'mes', mesPag: 1, diaPag: Math.min(28, Number(D.config.diaPagamento) || 0) || null };
  return {
    representada: 'Labor', cor: '#1f5fa8', regra: { tipo: 'mes', mesPag: 1, diaPag: Math.min(28, Number(D.config.diaPagamento) || 0) || null }, // mesmo ciclo da Labor: mês calendário (infoCiclo da parte 2)
    regraTxt: `${n2(pctDe(p))}% sobre ${ROT[D.config.regraBase || 'totalNF']}; o que o cliente paga de 1 ao fim do mês é pago ${Number(D.config.diaPagamento) ? 'no dia ' + Math.min(28, Number(D.config.diaPagamento)) + ' do' : 'no'} mês seguinte.`,
    notas: nfs.map(nf => ({ numero: nf.numero, cliente: nomeCliente(p.clienteId), emissao: nf.emissao, total: nf.valor, pctTxt: `${n2(pctDe(p))}%${p.numero ? ' · pedido ' + p.numero : ''}`,
      parcelas: nf.parcelas.map(pa => ({ n: pa.n, venc: pa.vencimento, valor: pa.valor, com: comPa(p, nf, pa), pagoEm: pa.pagoEm && pa.fonte !== 'vencimento' ? pa.pagoEm : '', confirmada: pa.fonte === 'relatório',
        receb: pa.pagoEm && pa.fonte === 'vencimento' ? window.AvisoFaturado.recebimento(pa.pagoEm, regra) : !pa.pagoEm && pa.adiado ? Object.assign(window.AvisoFaturado.recebimento(pa.adiado, regra), { ciclo: 'parcela adiada' }) : null })) })) // fonte 'vencimento' = pagamento presumido, não confirmado
  };
}
function salvarNF() {
  const p = D.pedidos.find(x => x.id === NFE.pedidoId);
  if (!NFE.numero.trim()) return aviso('Informe o número da NF.');
  if (!(NFE.valor > 0)) return aviso('Informe o valor da NF.');
  if (!NFE.parcelas.length) return aviso('Gere as parcelas (emissão + condição de pagamento).');
  const soma = r2(NFE.parcelas.reduce((s, x) => s + (Number(x.valor) || 0), 0));
  if (Math.abs(soma - NFE.valor) > 0.02) return aviso(`A soma das parcelas (${brl(soma)}) precisa bater com o valor da NF (${brl(NFE.valor)}).`, 5000);
  const outra = D.pedidos.some(q => (q.notas || []).some(n => n.id !== NFE.notaId && soDig(n.numero).replace(/^0+/, '') === soDig(NFE.numero).replace(/^0+/, '')));
  if (outra) aviso('Atenção: já existe outra NF com esse número no sistema.', 5000);
  const nf = { id: NFE.notaId || uid(), numero: NFE.numero.trim(), serie: NFE.serie.trim(), emissao: NFE.emissao, condicao: NFE.condicao, valor: r2(NFE.valor), base: D.config.baseSeparada && NFE.base != null && NFE.base !== '' ? r2(NFE.base) : null, itens: NFE.qtds.map((q, i) => ({ i, qtd: Number(q) || 0 })).filter(x => x.qtd > 0), parcelas: NFE.parcelas.map(x => ({ id: x.id || uid(), n: x.n, dias: x.dias, valor: r2(x.valor), vencimento: x.vencimento, pagoEm: x.pagoEm || '', fonte: x.fonte || '' })) };
  p.notas = p.notas || [];
  const k = p.notas.findIndex(n => n.id === nf.id); if (k >= 0) p.notas[k] = nf; else p.notas.push(nf);
  const nova = k < 0;
  vincularComissoes(); salvar(); fecharModal(); aviso('NF salva ✓'); render();
  if (nova) avisoFaturadoLabor(p, nf);
}

/* ---------- NF de pedido antigo (fora do sistema) ---------- */
function abrirNfAvulsa(pre = {}) {
  NFE = { avulsa: true, clienteTxt: pre.abrev || '', erp: pre.erp || '', numero: pre.nf || '', serie: pre.serie || '', emissao: pre.emissao || hoje(), condicao: '', valor: 0, valorManual: true, parcelas: [], qtds: [], dica: pre.dica || '' };
  modal(`<div class="m-topo">🧾 NF de pedido antigo<button class="x" data-a="fecharModal">×</button></div>
  <div class="m-corpo">
    <div class="mini">Para vendas feitas antes deste sistema: lance a NF para acompanhar os vencimentos e prever a comissão. Depois é só marcar as parcelas pagas (ou importar o relatório, que marca sozinho).</div>
    ${NFE.dica ? `<div class="aviso azul">${NFE.dica}</div>` : ''}
    <div class="linha-campos">
      <label class="campo">Cliente<input class="inp" list="dlCli" data-nff="clienteTxt" value="${esc(NFE.clienteTxt)}" placeholder="nome ou nome do relatório" /></label>
      <label class="campo">Nº pedido ERP<input class="inp" data-nff="erp" value="${esc(NFE.erp)}" /></label>
      <label class="campo">Nº da NF<input class="inp" data-nff="numero" value="${esc(NFE.numero)}" /></label>
      <label class="campo">Emissão<input class="inp" type="date" data-nff="emissao" value="${NFE.emissao}" /></label>
      <label class="campo">Condição<input class="inp" data-nff="condicao" placeholder="30/40/50/60/70" /></label>
      <label class="campo">Valor da NF<input class="inp num" id="nfValor" data-nff="valor" inputmode="decimal" placeholder="0,00" /></label>
    </div>
    <datalist id="dlCli">${D.clientes.map(c => `<option value="${esc(c.abrev || c.nome)}">${esc(c.nome)}</option>`).join('')}</datalist>
    <div id="nfParcelas">${htmlParcelasNF()}</div>
  </div>
  <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="salvarNfAvulsa">Salvar</button></div>`, 'largo');
}
function salvarNfAvulsa() {
  if (!NFE.clienteTxt.trim()) return aviso('Informe o cliente.');
  const t = NFE.clienteTxt.trim();
  const cl = D.clientes.find(c => semAcento(c.abrev) === semAcento(t) || semAcento(c.nome) === semAcento(t)) || acharOuCriarCliente({ nome: t, abrev: t });
  const p = { id: uid(), numero: '', erp: NFE.erp.trim(), data: NFE.emissao, clienteId: cl.id, itens: [], condicao: NFE.condicao, total: r2(NFE.valor), origem: 'avulso', cancelado: false, comissaoPct: D.config.comissaoPct, notas: [], criadoEm: new Date().toISOString() };
  D.pedidos.push(p); NFE.pedidoId = p.id; NFE.notaId = null;
  const antes = D.pedidos.length;
  salvarNF();
  if (!D.pedidos.find(x => x.id === p.id)?.notas.length) D.pedidos = D.pedidos.filter(x => x.id !== p.id); // validação falhou: desfaz
  else if (antes) { const n = vincularComissoes(); salvar(); render(); if (n) aviso(`NF salva ✓ ${n} parcela(s) marcadas como pagas pelo relatório.`); }
}

/* ================== MONTAR PEDIDO (rascunhos) ================== */
const objEditor = (id, tipo) => tipo === 'pedido' ? D.pedidos.find(x => x.id === id) : D.rascunhos.find(x => x.id === id);
const totalItens = (itens) => r2(itens.reduce((s, it) => s + (Number(it.qtd) || 0) * (Number(it.preco) || 0), 0));
function novoRascunho() { const o = { id: uid(), clienteId: '', condicao: '', obs: '', itens: [], criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString() }; D.rascunhos.unshift(o); salvar(); location.hash = 'montar/' + o.id; }
function vMontar() {
  return `<div class="cab-sec"><h2>Montar pedido</h2><span class="sub">Monte com os preços da tabela de preços, imprima ou copie, e digite no sistema da Labor. Tudo é salvo automaticamente.</span><div class="acoes"><button class="btn prim" data-a="novoRascunho">＋ Novo pedido</button></div></div>
  ${!PROD.produtos.length ? '<div class="aviso azul" style="margin-bottom:14px">💊 Importe primeiro a tabela de preços em <a href="#produtos">Produtos</a> para buscar itens e preços.</div>' : ''}
  <div class="card">${D.rascunhos.length ? `<div class="tab-wrap"><table><thead><tr><th>Cliente</th><th class="n">Itens</th><th class="n">Total</th><th>Condição</th><th>Atualizado</th><th></th></tr></thead><tbody>${D.rascunhos.map(o => `<tr class="clica" data-a="abrirRascunho" data-id="${o.id}"><td class="forte">${o.clienteId ? esc(nomeCliente(o.clienteId)) : '<span class="mini">sem cliente</span>'}</td><td class="n">${o.itens.length}</td><td class="n">${brl(totalItens(o.itens))}</td><td>${esc(o.condicao || '—')}</td><td class="mini">${new Date(o.atualizadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td><td class="n"><button class="btn peq perigo" data-a="excluirRascunho" data-id="${o.id}">Excluir</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Nenhum pedido em montagem. Clique em <b>Novo pedido</b>.</div>'}</div>`;
}
function vEditor(id, tipo) {
  const o = objEditor(id, tipo);
  if (!o) return `<div class="vazio">Não encontrado. <a href="#${tipo === 'pedido' ? 'pedidos' : 'montar'}">Voltar</a></div>`;
  const ip = tipo === 'pedido' ? infoPedido(o) : null;
  const conds = [...new Set(D.pedidos.map(p => p.condicao).filter(Boolean))];
  const clientes = [...D.clientes].sort((a, b) => (a.nome || a.abrev).localeCompare(b.nome || b.abrev));
  return `
  <div class="cab-sec"><a class="btn peq" href="${tipo === 'pedido' ? '#pedido/' + o.id : '#montar'}">← ${tipo === 'pedido' ? 'Voltar ao pedido' : 'Pedidos em montagem'}</a><h2>${tipo === 'pedido' ? `Editar pedido ${esc(o.numero || '')}` : 'Montar pedido'}</h2><span class="sub">✓ salvo automaticamente</span>
    ${tipo === 'rascunho' ? `<div class="acoes"><button class="btn" data-a="imprimir" data-id="${o.id}">🖨️ Imprimir / PDF</button><button class="btn" data-a="copiarTexto" data-id="${o.id}">📋 Copiar texto</button><button class="btn prim" data-a="registrarPedido" data-id="${o.id}">✓ Registrar como pedido</button></div>` : ''}</div>
  <div class="card pad"><div class="linha-campos">
    <label class="campo" style="grid-column:span 2">Cliente<select class="inp" data-edc="clienteId"><option value="">— escolha —</option>${clientes.map(c => `<option value="${c.id}" ${c.id === o.clienteId ? 'selected' : ''}>${esc(c.nome || c.abrev)}${c.cidade ? ' · ' + esc(c.cidade) + '/' + esc(c.uf) : ''}</option>`).join('')}<option value="__novo">＋ Cadastrar novo cliente…</option></select></label>
    <label class="campo">Condição de pagamento<input class="inp" id="edCond" data-edc="condicao" list="dlCond" value="${esc(o.condicao || '')}" placeholder="30/40/50/60/70" /></label>
    ${tipo === 'pedido' ? `<label class="campo">Nº do pedido<input class="inp" id="edNum" data-edc="numero" value="${esc(o.numero || '')}" /></label><label class="campo">Data<input class="inp" type="date" data-edc="data" value="${o.data || ''}" /></label><label class="campo">Nº ERP Labor<input class="inp" id="edErp" data-edc="erp" value="${esc(o.erp || '')}" /></label>` : ''}
    <label class="campo" style="grid-column:1/-1">Observações<input class="inp" id="edObs" data-edc="obs" value="${esc(o.obs || '')}" placeholder="ex.: cliente não aceita validade inferior a 12 meses" /></label>
  </div><datalist id="dlCond">${conds.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
  <div class="card pad" style="margin-top:16px">
    <h3>Itens</h3>
    <input class="inp" id="edAdd" list="dlProd" placeholder="🔎 Digite código ou nome do produto e escolha na lista para adicionar" ${!PROD.produtos.length ? 'disabled' : ''} />
    <datalist id="dlProd">${PROD.produtos.map(p => `<option value="${p.codigo} · ${esc(nomeProduto(p))}">${brl(p.preco)} · emb. ${p.embarque || '-'}</option>`).join('')}</datalist>
    <div class="tab-wrap" style="margin-top:12px"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Embarque</th><th class="n">Qtd (cx)</th><th class="n">Preço cx</th><th>Prev. faturamento</th><th class="n">Total</th><th></th></tr></thead><tbody>
      ${o.itens.map((it, k) => { const pr = produto(it.codigo); const fat = ip ? ip.itens[k].fat : 0; return `<tr><td>${esc(it.codigo)}</td><td>${esc(pr ? nomeProduto(pr) : it.descricao)}${pr && it.descricao && tipo === 'pedido' ? `<div class="mini">${esc(it.descricao)}</div>` : ''}${pr ? `<div class="mini">tabela ${brl(pr.preco)}${pr.marca ? ' · ' + esc(pr.marca.toLowerCase()) : ''}</div>` : ''}</td><td class="n">${pr?.embarque || '—'}</td><td class="n" style="width:100px"><input class="inp peq num" id="edq${k}" type="number" min="0" step="1" data-ed="qtd" data-k="${k}" value="${it.qtd}" /></td><td class="n" style="width:130px"><input class="inp peq num" id="edp${k}" data-ed="preco" data-k="${k}" value="${n2(it.preco)}" inputmode="decimal" /></td><td style="width:150px"><input class="inp peq" type="date" data-ed="prevFat" data-k="${k}" value="${it.prevFat || ''}" /></td><td class="n forte" id="edT${k}">${brl((+it.qtd || 0) * (+it.preco || 0))}</td><td>${fat ? '<span class="mini" title="já faturado">faturado</span>' : `<button class="btn link peq" data-a="removerItem" data-k="${k}" data-id="${o.id}" data-tipo="${tipo}" title="Remover">✕</button>`}</td></tr>`; }).join('') || '<tr><td colspan="8" class="vazio">Nenhum item ainda.</td></tr>'}
    </tbody><tfoot><tr><td colspan="3">${o.itens.length} itens</td><td class="n" id="edCx">${nInt(o.itens.reduce((s, x) => s + (+x.qtd || 0), 0))}</td><td colspan="2"></td><td class="n" id="edTot">${brl(totalItens(o.itens))}</td><td></td></tr></tfoot></table></div>
    <div class="pilha" id="edAl" style="margin-top:12px">${htmlAlertasEditor(o)}</div>
  </div>
  ${tipo === 'rascunho' ? `<div style="margin-top:14px;display:flex;gap:8px"><button class="btn perigo" data-a="excluirRascunho" data-id="${o.id}">Excluir este pedido em montagem</button></div>` : ''}`;
}
function htmlAlertasEditor(o) { return alertasItens(o.itens, totalItens(o.itens)).map(a => `<div class="aviso ${a.t}">${esc(a.m)}</div>`).join(''); }
let _salvarT = null;
function salvarDepois() { clearTimeout(_salvarT); _salvarT = setTimeout(salvar, 350); }
function editorAtual() { const [rota, id] = location.hash.slice(1).split('/'); if (rota === 'montar' && id) return { o: objEditor(id, 'rascunho'), tipo: 'rascunho' }; if (rota === 'editar') return { o: objEditor(id, 'pedido'), tipo: 'pedido' }; return null; }
function textoPedido(o) {
  const c = cliente(o.clienteId) || {};
  return [`PEDIDO HIPOLABOR — ${c.nome || ''}${c.cnpj ? ' (CNPJ ' + fmtCnpj(c.cnpj) + ')' : ''}`, `Condição: ${o.condicao || '—'}`, '', ...o.itens.map(it => { const pr = produto(it.codigo); return `${it.codigo} - ${pr ? nomeProduto(pr) : it.descricao} | ${it.qtd} cx x ${brl(it.preco)} = ${brl(it.qtd * it.preco)}${it.prevFat ? ' | fat. ' + dt(it.prevFat) : ''}`; }), '', `TOTAL: ${brl(totalItens(o.itens))}`, o.obs ? `Obs.: ${o.obs}` : ''].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
function imprimir(o) {
  const c = cliente(o.clienteId) || {};
  $('#impressao').innerHTML = `<div class="imp-cab"><img src="${LOGO_HIPO}" alt="" /><div><b style="font-size:15px">Pedido (pré-pedido)</b><br>Schibelgs Representações · João Paulo</div><div class="dir">${new Date().toLocaleDateString('pt-BR')}<br>Tabela ${esc(PROD.vigencia || '')}</div></div>
  <p><b>Cliente:</b> ${esc(c.nome || '—')}${c.cnpj ? ' · CNPJ ' + fmtCnpj(c.cnpj) : ''}${c.cidade ? ' · ' + esc(c.cidade) + '/' + esc(c.uf) : ''}<br><b>Condição de pagamento:</b> ${esc(o.condicao || '—')}</p>
  <table><thead><tr><th>Código</th><th>Produto</th><th style="text-align:right">Qtd (cx)</th><th style="text-align:right">Preço cx</th><th style="text-align:right">Total</th><th>Prev. fat.</th></tr></thead><tbody>${o.itens.map(it => { const pr = produto(it.codigo); return `<tr><td>${esc(it.codigo)}</td><td>${esc(pr ? nomeProduto(pr) : it.descricao)}</td><td style="text-align:right">${nInt(it.qtd)}</td><td style="text-align:right">${brl(it.preco)}</td><td style="text-align:right">${brl(it.qtd * it.preco)}</td><td>${it.prevFat ? dt(it.prevFat) : ''}</td></tr>`; }).join('')}</tbody>
  <tfoot><tr><td colspan="2"><b>${o.itens.length} itens</b></td><td style="text-align:right"><b>${nInt(o.itens.reduce((s, x) => s + (+x.qtd || 0), 0))}</b></td><td></td><td style="text-align:right"><b>${brl(totalItens(o.itens))}</b></td><td></td></tr></tfoot></table>
  ${o.obs ? `<p><b>Observações:</b> ${esc(o.obs)}</p>` : ''}`;
  setTimeout(() => window.print(), 50);
}
