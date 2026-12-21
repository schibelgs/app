/* =====================================================================
   SCHIBELGS · FINANCEIRO · importar-fatura.js (11/12/2026)
   Importa a fatura do cartão em PDF (modelo Santander) para a aba Cartões.

   Tudo acontece NESTE computador/navegador: o PDF é lido pela biblioteca
   pdf.js guardada em financeiro/bibliotecas (a mesma dos outros sistemas).
   Nada é enviado para fora. A senha do PDF é usada só para abrir o arquivo
   e não é guardada.

   Regras confirmadas pelo usuário em 11/12/2026:
   - os cartões adicionais da mesma fatura entram num cartão só; cada compra
     guarda o final do cartão em "Documento" (ex.: FINAL 1418);
   - as parcelas futuras já entram nas próximas faturas; ao importar a fatura
     seguinte, a parcela é reconhecida e não duplica;
   - pessoal ou empresarial é escolhido na tela, linha a linha (há "marcar todas");
   - a categoria é sugerida pelo nome da loja e conferida na tela antes de gravar.
   Não entram: o pagamento da fatura anterior (é registrado em "Pagar fatura")
   e linhas de valor zero. Créditos/estornos entram como crédito no cartão.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;

  /* ---------- pdf.js (carregado só quando precisa) ---------- */
  let carregando = null;
  function carregarPdfJs() {
    if (window.pdfjsLib) return Promise.resolve();
    if (carregando) return carregando;
    const script = (src) => new Promise((ok, erro) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => erro(new Error('não foi possível carregar ' + src)); document.head.appendChild(s); });
    carregando = script('bibliotecas/pdf.worker.min.js').then(() => script('bibliotecas/pdf.min.js'));
    return carregando;
  }

  /* ---------- texto do PDF em linhas, respeitando as duas colunas ---------- */
  async function linhasDoPdf(buf, senha) {
    await carregarPdfJs();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), password: senha || undefined, isEvalSupported: false, verbosity: 0 }).promise;
    const paginas = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      const W = pg.getViewport({ scale: 1 }).width;
      const itens = (await pg.getTextContent()).items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width || 0 }));
      // colunas: os cabeçalhos "Compra Data Descrição" mostram onde cada coluna começa
      // (a coluna da direita começa um pouco antes do seu "Compra"; os valores da esquerda ficam bem antes disso)
      const xs = itens.filter((i) => /^Compra\b/i.test(i.s.trim())).map((i) => i.x);
      let corte = xs.length && Math.max(...xs) - Math.min(...xs) > W * 0.25 ? Math.max(...xs) - 8 : Infinity;
      // página sem o título "Compra" na coluna da direita: a coluna aparece pelas compras ("dd/mm LOJA") que começam no meio da página
      if (corte === Infinity) {
        const dx = itens.filter((i) => i.x > W * 0.4 && /^\d\d\/\d\d\s+\S/.test(i.s.trim())).map((i) => i.x);
        if (dx.length >= 2) corte = Math.min(...dx) - 25; // o número da coluna "Compra" fica um pouco antes da data
      }
      const colunas = [itens.filter((i) => i.x < corte), itens.filter((i) => i.x >= corte)];
      const linhas = [];
      for (const col of colunas) {
        col.sort((a, b) => b.y - a.y || a.x - b.x);
        const grupos = [];
        for (const i of col) { const g = grupos.find((g) => Math.abs(g.y - i.y) <= 2.5); if (g) g.it.push(i); else grupos.push({ y: i.y, it: [i] }); }
        grupos.sort((a, b) => b.y - a.y);
        for (const g of grupos) {
          g.it.sort((a, b) => a.x - b.x);
          let t = '', fim = null;
          for (const i of g.it) { t += (fim !== null && i.x - fim > 1.2 ? ' ' : '') + i.s; fim = i.x + i.w; }
          linhas.push(t.replace(/\s+/g, ' ').trim());
        }
      }
      paginas.push(linhas);
    }
    return paginas;
  }

  /* ---------- interpretação (modelo Santander) ---------- */
  const valorC = (s) => Math.round(parseFloat(String(s).replace(/\./g, '').replace(',', '.')) * 100);
  function interpretar(paginas) {
    const todas = paginas.flat(), texto = todas.join('\n');
    const pega = (re) => { const m = texto.match(re); return m ? m[1] : ''; };
    const m = { emissor: /mercado\s*pago/i.test(texto) ? 'MERCADO PAGO' : /santander/i.test(texto) ? 'SANTANDER' : '', finais: [], nomeCartao: '', vencimento: '', fechamento: '', limite: 0, totBrasil: null, totExterior: 0, totCreditos: 0, saldo: null, itens: [] };
    m.nomeCartao = (pega(/fatura do seu cart[aã]o\s+([A-Z0-9][A-Z0-9\s]+?)\s+contendo/i) || '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
    const venc = pega(/Vencimento[\s\S]{0,200}?(\d\d\/\d\d\/\d{4})/i);
    if (venc) m.vencimento = venc.split('/').reverse().join('-');
    const ateDM = pega(/realizados\s+at[ée]\s+(\d\d\/\d\d)/i) || pega(/Fechamento da fatura\s+(\d\d\/\d\d)\/\d{4}/i);
    if (m.emissor === 'MERCADO PAGO' && !m.nomeCartao) m.nomeCartao = 'MERCADO PAGO ' + ((pega(/Cart[aã]o\s+(Visa|Master\w*|Elo)\s*\[/i) || '').toLocaleUpperCase('pt-BR'));
    m.limite = valorC(pega(/\d\d\/\d\d\/\d{4}\s+R\$\s*([\d.]+,\d\d)/) || '0') || 0; // linha: total · vencimento · limite
    const tot = (re) => { const v = pega(re); return v ? valorC(v) : null; };
    m.totBrasil = tot(/Total Despesas\/D[ée]bitos no Brasil\s+([\d.]+,\d\d)/i);
    m.totExterior = tot(/Total Despesas\/D[ée]bitos no Exterior\s+([\d.]+,\d\d)/i) || 0;
    m.totCreditos = tot(/\(-\)\s*Total de cr[ée]ditos\s+([\d.]+,\d\d)/i) || 0;
    m.saldo = tot(/Saldo Desta Fatura\s+(-?[\d.]+,\d\d)/i);
    if (m.emissor === 'MERCADO PAGO') { // modelo Mercado Pago (11/12/2026): "Consumos de 10/11 a 09/12 R$ 341,80" e "Total R$ 341,80"
      m.totBrasil = tot(/Consumos de \d\d\/\d\d a \d\d\/\d\d R\$\s*([\d.]+,\d\d)/i);
      m.saldo = tot(/(?:^|\n)Total R\$\s*(-?[\d.]+,\d\d)/);
    }
    if (!m.vencimento) throw new Error('Não encontrei a data de vencimento. Este PDF é mesmo uma fatura de cartão?');
    const ano = +m.vencimento.slice(0, 4);
    // datas dd/mm sem ano: o ano é o do vencimento, a não ser que a data passe do vencimento (aí é do ano anterior)
    const comAno = (dm) => { let d = `${ano}-${dm.slice(3, 5)}-${dm.slice(0, 2)}`; if (d > m.vencimento) d = `${ano - 1}-${dm.slice(3, 5)}-${dm.slice(0, 2)}`; return d; };
    m.fechamento = ateDM ? comAno(ateDM) : OL.addDias(m.vencimento, -7);

    let final = '', secao = '';
    for (const ln of todas) {
      let x;
      if ((x = ln.match(/XXXX XXXX (\d{4})/) || ln.match(/\[\*{4,}(\d{4})\]/))) { final = x[1]; if (!m.finais.includes(final)) m.finais.push(final); continue; }
      // Mercado Pago: "10/10 LOJA Parcela 2 de 3 R$ 245,00" · "10/11 Pagamento da fatura de novembro/2026 R$ 743,10"
      if (m.emissor === 'MERCADO PAGO' && (x = ln.match(/^(\d\d\/\d\d)\s+(.+?)(?:\s+Parcela\s+(\d+)\s+de\s+(\d+))?\s+R\$\s*(-?[\d.]+,\d\d)$/i))) {
        const desc = x[2].trim().toLocaleUpperCase('pt-BR');
        m.itens.push({ final, secao, data: comAno(x[1]), desc: /^PAGAMENTO DA FATURA/.test(desc) ? 'PAGAMENTO DE FATURA · ' + desc : desc, k: x[3] ? +x[3] : 1, n: x[4] ? +x[4] : 1, valor: valorC(x[5]), usd: '' });
        continue;
      }
      if (/^(Pagamento e Demais|Parcelamentos|Despesas)\b/i.test(ln)) { secao = ln.split(' ')[0]; continue; }
      if ((x = ln.match(/^IOF DESPESA NO EXTERIOR\s+([\d.]+,\d\d)/i))) { m.itens.push({ final, secao, data: m.fechamento, desc: 'IOF DESPESA NO EXTERIOR', k: 1, n: 1, valor: valorC(x[1]), usd: '' }); continue; }
      x = ln.match(/^(?:\d\s+)?(\d\d\/\d\d)\s+(.+?)(?:\s+(\d\d)\/(\d\d))?\s+(-?[\d.]+,\d\d)(?:\s+([\d.]+,\d\d))?$/);
      if (!x || /^VALOR TOTAL/i.test(x[2])) continue;
      m.itens.push({ final, secao, data: comAno(x[1]), desc: x[2].trim().toLocaleUpperCase('pt-BR'), k: x[3] ? +x[3] : 1, n: x[4] ? +x[4] : 1, valor: valorC(x[5]), usd: x[6] || '' });
    }
    if (!m.itens.length) throw new Error('Não encontrei as compras na fatura. O modelo deste PDF pode ser diferente do Santander.');
    return m;
  }

  /* ---------- categoria sugerida pelo nome da loja ---------- */
  const SUGESTOES = [
    [/FARMAC|DROGA|DROGASIL|DROGARIA|CLINICA|LABORAT|HOSPITAL|ODONTO/, 'Saúde', 6],
    [/POSTO |COMBUST|SHELL|IPIRANGA|PETROBRAS|BR MANIA/, 'Combustível', 0],
    [/AUTOMOTIV|OFICINA|PNEU|AUTO PE[CÇ]/, 'Manutenção de veículos', 5],
    [/ESTACIONAM|PARQUE ESTAC|PEDAGIO|PEDÁGIO|SEM PARAR|CONECTCAR/, 'Pedágios', 4],
    [/SUPERMERC|MERCADO|MARKET|ATACAD|HORTIFRUT|\bSUP\b/, 'Supermercado', 2],
    [/PADARIA|PANIFIC|PIZZA|IFOOD|99FOOD|HAMBURG|RESTAUR|LANCHONETE|LANCHES|CAFE |CAFETERIA/, 'Alimentação', 1],
    [/SPOTIFY|NETFLIX|CLAUDE|ANTHROPIC|PRIME VIDEO|YOUTUBE|DISNEY|DEEZER|APPLE\.COM|GOOGLE ONE|MICROSOFT/, 'Assinaturas', 9],
    [/HOTEL|POUSADA|AIRBNB|BOOKING/, 'Hospedagem', 3],
    [/LATAM|GOL LINHAS|AZUL LINHAS|AZUL VIAGENS|DECOLAR|UBER TRIP|BUSER/, 'Viagens', 10],
    [/ANUIDADE|IOF|TARIFA/, 'Impostos e taxas', 11],
    [/VIVO|CLARO|TIM |OI FIXO|INTERNET/, 'Telefone e internet', 8]
  ];
  function sugerirCategoria(desc) {
    const d = OL.norm(desc);
    for (const [re, nome, i] of SUGESTOES) {
      if (!re.test(d)) continue;
      const ativas = DB.categorias.filter((c) => !c.excluido && c.ativo !== false && c.tipo === 'despesa');
      const c = ativas.find((c) => OL.norm(c.nome) === OL.norm(nome)) || ativas.find((c) => c.id === 'cat_ini_' + i);
      return c ? c.id : '';
    }
    return '';
  }

  /* ---------- código fixo de cada parcela (para nunca duplicar) ---------- */
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  /** monta as linhas: as desta fatura e as parcelas futuras */
  function planejar(mod, cartaoId) {
    const ref = mod.vencimento.slice(0, 7), vistos = new Map(), linhas = [];
    for (const it of mod.itens) {
      const base = { ...it, ref, incluir: true, motivo: '', tipo: it.valor < 0 ? 'receita' : 'despesa', valorAbs: Math.abs(it.valor) };
      if (/PAGAMENTO D[AE] FATURA/i.test(it.desc)) { linhas.push({ ...base, incluir: false, fixo: true, motivo: 'pagamento da fatura anterior: registre em "Pagar fatura" do mês anterior' }); continue; }
      if (!it.valor) { linhas.push({ ...base, incluir: false, fixo: true, motivo: 'valor zero' }); continue; }
      const chave = [it.final, it.data, OL.norm(it.desc), it.n, it.valor, it.k].join('|');
      const occ = (vistos.get(chave) || 0) + 1; vistos.set(chave, occ); // compras idênticas no mesmo dia
      const grupo = 'fi' + hash([cartaoId, it.final, it.data, OL.norm(it.desc), it.n, it.valor, occ > 1 ? occ : ''].join('|'));
      linhas.push({ ...base, grupo, id: `${grupo}_${it.k}`, categoriaId: it.valor < 0 ? '' : sugerirCategoria(it.desc), natureza: '' });
    }
    // parcelas futuras (k+1..n) de cada compra parcelada desta fatura
    const presentes = new Set(linhas.filter((l) => l.id).map((l) => l.id));
    for (const l of linhas.filter((l) => l.id && l.n > 1 && l.k < l.n)) {
      for (let k = l.k + 1, passo = 1; k <= l.n; k++, passo++) {
        const id = `${l.grupo}_${k}`;
        if (presentes.has(id)) continue;
        presentes.add(id);
        linhas.push({ ...l, id, k, ref: OL.mesMais(ref, passo), futura: true, mae: l.id });
      }
    }
    // já no sistema?
    const prevUsadas = new Set();
    for (const l of linhas.filter((l) => l.id)) {
      const ja = DB.lancamentos.find((x) => x.id === l.id && !x.excluido);
      if (ja) { l.incluir = false; l.fixo = true; l.motivo = ja.faturaRef === l.ref ? 'já lançada' : `já lançada na fatura de ${OL.mesLbl(ja.faturaRef)}`; continue; }
      // outra parcela da MESMA compra parcelada (ex.: 8/12 nesta fatura e 9/12 na seguinte) não é repetição
      const outraParcela = (x) => l.n > 1 && ((l.grupo && x.grupo === l.grupo) || ((x.parcelas || 1) === l.n && (x.parcela || 1) !== l.k));
      // compra lançada antes pela planilha (Compras-GPS): a linha da fatura entra no lugar dela (regra confirmada em 11/12/2026)
      // escolhe a MAIS parecida (valor, data e nome), não a primeira que serve
      let prev = null, notaPrev = 1e9;
      if (!l.futura && l.tipo === 'despesa' && l.k === 1) for (const x of DB.lancamentos) {
        if (x.excluido || !x.previsto || x.cartaoId !== cartaoId || (x.parcela || 1) !== 1 || prevUsadas.has(x.id)) continue;
        const dt = Math.abs(new Date(x.dataCompra || x.data) - new Date(l.data)) / 864e5, dv = Math.abs(x.valor - l.valorAbs), nomeOk = nomeParecido(x.descricao, l.desc);
        if (dt > 3 || !(dv <= Math.max(5, l.valorAbs * 0.01) || (dv <= l.valorAbs * 0.15 && nomeOk))) continue;
        const nota = dv / Math.max(1, l.valorAbs) * 100 + dt + (nomeOk ? 0 : 2) + ((x.parcelas || 1) === l.n ? 0 : 5);
        if (nota < notaPrev) { notaPrev = nota; prev = x; }
      }
      if (prev) {
        prevUsadas.add(prev.id); l.substitui = prev.id; l.nome = prev.descricao; l.fontePlan = 'prevista';
        if (prev.categoriaId) l.categoriaId = prev.categoriaId; if (prev.natureza) l.natureza = prev.natureza;
        l.motivo = `substitui a prevista pela planilha (${F.brlC(prev.valor)} em ${OL.fmtD(prev.dataCompra || prev.data)})`;
        continue;
      }
      const parecido = !l.futura && DB.lancamentos.find((x) => !x.excluido && !x.cancelado && !x.previsto && x.cartaoId === cartaoId && x.valor === l.valorAbs && x.tipo === l.tipo && !outraParcela(x) && Math.abs(new Date(x.dataCompra || x.data) - new Date(l.data)) <= 3 * 864e5);
      if (parecido) { l.incluir = false; l.motivo = `parecida com "${parecido.descricao}" de ${OL.fmtD(parecido.dataCompra || parecido.data)} já lançada: confira`; }
      // parcela futura que já está no sistema com outro código (ex.: compras movidas de outro cartão): não duplica (11/12/2026)
      const parcJa = l.futura && DB.lancamentos.find((x) => !x.excluido && x.cartaoId === cartaoId && x.tipo === l.tipo && x.valor === l.valorAbs && (x.parcela || 1) === l.k && (x.parcelas || 1) === l.n
        && Math.abs(new Date(x.dataCompra || x.data) - new Date(l.data)) <= 3 * 864e5);
      if (parcJa) { l.incluir = false; l.fixo = true; l.motivo = `parcela ${l.k}/${l.n} já lançada na fatura de ${OL.mesLbl(parcJa.faturaRef)}`; }
    }
    return linhas;
  }

  /* ---------- planilha do controle de gastos + nomes aprendidos (11/12/2026) ----------
     Regras confirmadas pelo usuário em 11/12/2026:
     - a fatura traz a razão social; a planilha traz o NOME FANTASIA. Cruzando data e valor,
       a descrição do lançamento vira o nome fantasia e a razão social fica em "Favorecido";
     - valor um pouco diferente (até 1%, ou nome parecido até 15%, ex.: compra em dólar):
       liga assim mesmo, vale SEMPRE o valor da fatura, e a linha fica marcada "confira";
     - categorias da planilha são TRADUZIDAS para as do Financeiro (tabela abaixo);
     - a coluna Tipo (Pessoal/Empresarial) da planilha decide a natureza (dá para trocar na tela);
     - o que foi importado fica guardado (coleção "estabelecimentos"): nas próximas faturas,
       mesmo sem planilha, o sistema já põe o nome fantasia, a categoria e a natureza. */
  const TRADUCAO = { FARMACIA: ['Saúde', 6], MANUTENCAO: ['Manutenção de veículos', 5], ESTACIONAMENTO: ['Pedágios', 4], OUTROS: ['Outras despesas', 13], 'DESPESAS PROFISSIONAIS': ['Serviços profissionais', 12] };
  function categoriaDaPlanilha(nome) {
    const n = OL.norm(nome || ''); if (!n) return '';
    const ativas = DB.categorias.filter((c) => !c.excluido && c.ativo !== false && c.tipo === 'despesa');
    const igual = ativas.find((c) => OL.norm(c.nome) === n); if (igual) return igual.id;
    const t = TRADUCAO[n]; if (!t) return '';
    const c = ativas.find((c) => OL.norm(c.nome) === OL.norm(t[0])) || ativas.find((c) => c.id === 'cat_ini_' + t[1]);
    return c ? c.id : '';
  }
  const numPlan = (v) => { if (typeof v === 'number') return Math.round(v * 100); const s = String(v || '').trim().replace(/[R$\s]/g, ''); if (!s) return NaN; return Math.round(parseFloat(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) * 100); };
  function dataPlan(v) {
    if (typeof v === 'number') return OL.excelData ? OL.excelData(v) : '';
    const s = String(v || '').trim(); let m;
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)/))) return `${m[1]}-${m[2]}-${m[3]}`;
    return '';
  }
  /** lê a planilha exportada do controle de gastos (colunas: Data, Estabelecimento, Categoria, Tipo, Valor) */
  function lerPlanilha(buf) {
    if (!window.XLSX) throw new Error('leitor de planilhas não carregado');
    const wb = window.XLSX.read(new Uint8Array(buf), { type: 'array' });
    for (const nome of wb.SheetNames) {
      const L = window.XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: '' });
      const ih = L.findIndex((r) => r.some((c) => OL.norm(String(c)) === 'ESTABELECIMENTO') && r.some((c) => /^VALOR/.test(OL.norm(String(c)))));
      if (ih < 0) continue;
      const cab = L[ih].map((c) => OL.norm(String(c)));
      const col = (re) => cab.findIndex((c) => re.test(c));
      const cD = col(/^DATA$/), cE = col(/^ESTABELECIMENTO$/), cC = col(/^CATEGORIA$/), cT = col(/^TIPO$/), cV = col(/^VALOR/), cP = col(/^PARCELA$/);
      const linhas = [];
      L.slice(ih + 1).forEach((r, i) => {
        const data = dataPlan(r[cD]), valor = numPlan(r[cV]), nomeF = String(r[cE] || '').trim();
        if (!data || !nomeF || !(valor > 0)) return; // linha de total, vazia ou sem valor
        const tipo = OL.norm(String(cT >= 0 ? r[cT] : ''));
        const pm = String(cP >= 0 ? r[cP] : '').match(/(\d+)\s*\/\s*(\d+)/); // "1/3" = parcela 1 de 3
        linhas.push({ i, data, nome: nomeF.toLocaleUpperCase('pt-BR'), categoria: cC >= 0 ? String(r[cC] || '') : '', natureza: tipo === 'PESSOAL' ? 'pessoal' : tipo === 'EMPRESARIAL' || tipo === 'PROFISSIONAL' ? 'empresarial' : '', valor, k: pm ? +pm[1] : 1, n: pm ? +pm[2] : 1 });
      });
      return linhas;
    }
    throw new Error('não encontrei as colunas "Estabelecimento" e "Valor" na planilha');
  }
  const palavras = (s) => new Set(OL.norm(s).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4));
  const nomeParecido = (a, b) => { const A = palavras(a); for (const w of palavras(b)) if (A.has(w)) return true; return false; };
  const idEstab = (razao) => 'est_' + hash(OL.norm(razao));
  /** põe nome fantasia, categoria e natureza nas linhas: primeiro pela planilha, depois pelo que já foi aprendido */
  function cruzar(linhas, planilha) {
    const usados = new Set(), dias = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
    const alvo = linhas.filter((l) => l.id && !l.futura && !l.fixo && l.tipo === 'despesa');
    if (planilha && planilha.length) {
      // passada 1: data e valor iguais · passada 2: aproximado
      for (const exata of [true, false]) {
        for (const l of alvo) {
          if (l.fontePlan || l.k > 1) continue; // parcela antiga: a compra foi feita antes da planilha
          let melhor = null, nota = 99;
          for (const p of planilha) {
            if (usados.has(p.i)) continue;
            const dv = Math.abs(p.valor - l.valorAbs), dt = dias(p.data, l.data);
            if (exata ? !(dv === 0 && dt === 0) : !(dt <= 3 && (dv <= Math.max(5, l.valorAbs * 0.01) || (dv <= l.valorAbs * 0.15 && nomeParecido(p.nome, l.desc))))) continue;
            const s = dv / Math.max(1, l.valorAbs) * 100 + dt;
            if (s < nota) { nota = s; melhor = p; }
          }
          if (!melhor) continue;
          usados.add(melhor.i);
          l.nome = melhor.nome; l.fontePlan = exata ? 'planilha' : 'confira';
          if (melhor.valor !== l.valorAbs || melhor.data !== l.data) l.obsPlan = `planilha: ${F.brlC(melhor.valor)} em ${OL.fmtD(melhor.data)}`;
          const cat = categoriaDaPlanilha(melhor.categoria); if (cat) l.categoriaId = cat;
          if (melhor.natureza) l.natureza = melhor.natureza;
        }
      }
    }
    // o que não veio da planilha: nomes aprendidos em importações anteriores (ou nesta mesma, pela mesma razão social)
    const daPlanilha = new Map(alvo.filter((l) => l.fontePlan).map((l) => [OL.norm(l.desc), l]));
    for (const l of linhas.filter((l) => l.id && !l.fixo && l.tipo === 'despesa' && !l.fontePlan && !l.futura)) {
      const e = DB.estabelecimentos.find((x) => x.id === idEstab(l.desc) && !x.excluido);
      const p = daPlanilha.get(OL.norm(l.desc));
      if (e) { l.nome = e.fantasia; if (e.categoriaId) l.categoriaId = e.categoriaId; if (e.natureza) l.natureza = e.natureza; l.fontePlan = 'aprendido'; }
      else if (p) { l.nome = p.nome; l.categoriaId = p.categoriaId; if (p.natureza) l.natureza = p.natureza; l.fontePlan = 'mesma loja'; }
    }
    // parcelas futuras seguem a compra
    for (const f of linhas.filter((l) => l.futura)) { const m = linhas.find((x) => x.id === f.mae); if (m) { f.nome = m.nome; f.categoriaId = m.categoriaId; f.natureza = m.natureza; f.fontePlan = m.fontePlan ? 'segue a compra' : ''; } }
    const semPar = (planilha || []).filter((p) => !usados.has(p.i));
    return { linhas, semPar };
  }
  /** guarda razão social → nome fantasia (+ categoria e natureza) para as próximas faturas */
  function aprender(l) {
    if (!l.nome || l.tipo !== 'despesa' || OL.norm(l.nome) === OL.norm(l.desc)) return false;
    const id = idEstab(l.desc), agora = OL.agoraISO();
    let e = DB.estabelecimentos.find((x) => x.id === id);
    const novo = { razao: l.desc, fantasia: l.nome, categoriaId: l.categoriaId || '', natureza: l.natureza || '' };
    if (!e) { DB.estabelecimentos.push({ id, ...novo, historico: [{ em: agora, acao: 'aprendido', detalhe: `${l.desc} → ${l.nome}` }], criadoEm: agora, alteradoEm: agora }); return true; }
    if (e.fantasia === novo.fantasia && e.categoriaId === novo.categoriaId && e.natureza === novo.natureza && !e.excluido) return false;
    (e.historico = e.historico || []).push({ em: agora, acao: 'atualizado', detalhe: `${e.fantasia} → ${novo.fantasia}` });
    Object.assign(e, novo, { excluido: false, alteradoEm: agora });
    return true;
  }

  const FONTE = { prevista: ' <span class="chip c-inf">substitui a prevista</span>', planilha: ' <span class="chip c-suc">planilha</span>', confira: ' <span class="chip c-war">planilha · confira</span>', aprendido: ' <span class="chip c-inf">nome aprendido</span>', 'mesma loja': ' <span class="chip c-inf">mesma loja</span>' };

  /* ---------- telas ---------- */
  function abrir() {
    const d = OL.modal(`<div class="m-h"><h3>📄 Importar fatura do cartão (PDF)</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">O PDF é lido aqui mesmo, neste computador. Nada é enviado para a internet. O sistema guarda uma <b>cópia do PDF</b>, que abre pelo botão "Abrir fatura" na aba Cartões. Modelos lidos: Santander e Mercado Pago.</p>
        <div class="field mt-s"><label for="ifArq">Arquivo da fatura (PDF) *</label><input id="ifArq" type="file" accept="application/pdf,.pdf"></div>
        <div class="field mt-s"><label for="ifSenha">Senha do PDF (se tiver e ainda não estiver guardada)</label><input id="ifSenha" type="password" autocomplete="off" data-livre="1"></div>
        ${OL.boletos ? OL.boletos.htmlLembrar('ifLembrar') : ''}
        <div class="field mt-s"><label for="ifPlan">Planilha do controle de gastos (opcional, .xlsx)</label><input id="ifPlan" type="file" accept=".xlsx,.xls,.csv"></div>
        <p class="small muted mt-s">Com a planilha, o sistema troca o nome da fatura (razão social) pelo nome fantasia e já traz a categoria e se é pessoal ou empresarial. Sem planilha, usa os nomes que já aprendeu.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="ifLer">Ler fatura</button></div>`, { largura: 's' });
    if (OL.boletos) OL.boletos.ligarSenhas(d);
    $('#ifLer', d).onclick = async () => {
      const arq = $('#ifArq', d).files[0];
      if (!arq) return toast('Escolha o arquivo PDF da fatura.', 'erro');
      const b = $('#ifLer', d); b.disabled = true; b.textContent = 'Lendo…';
      try {
        let senha = $('#ifSenha', d).value;
        if (OL.boletos) { const achou = await OL.boletos.acharSenha(arq, senha); senha = achou.senha; if (achou.de === 'digitada' && $('#ifLembrar', d).checked) OL.boletos.guardarSenha(arq.name, senha); if (achou.de === 'guardada') toast('🔑 Aberto com a senha guardada.', 'info', 3000); }
        const bytes = await arq.arrayBuffer();
        const mod = interpretar(await linhasDoPdf(bytes.slice(0), senha));
        mod.arquivo = arq.name; mod.bytes = bytes; // a cópia do PDF é guardada ao importar (12/12/2026)
        // também guarda o código de barras e o Pix da fatura (para pagar sem o PDF)
        if (OL.boletos) { try { b.textContent = 'Lendo o código de barras…'; mod.boleto = await OL.boletos.lerPdf(arq, senha, () => {}); } catch (e) { console.warn('códigos da fatura', e); } }
        $('#ifSenha', d).value = '';
        const plan = $('#ifPlan', d).files[0];
        if (plan) {
          try { const pb = await plan.arrayBuffer(); mod.planilha = lerPlanilha(pb.slice(0)); mod.arquivoPlanilha = plan.name; mod.planilhaBytes = pb; }
          catch (e) { toast('A fatura foi lida, mas não consegui ler a planilha: ' + (e.message || e), 'aviso', 8000); }
        }
        try { const r = await OL.faturaCopia.completar(mod); if (r.ok) toast(`📄 Cópia do PDF guardada na fatura já lançada: ${r.txt}.`, 'ok', 6000); } catch (e) { console.error(e); toast('Não consegui guardar a cópia do PDF: ' + (e.message || e), 'erro', 7000); }
        d.close(); conferir(mod);
      } catch (e) {
        console.error(e);
        const senha = e && (e.name === 'PasswordException' || /password/i.test(e.message || ''));
        toast(senha ? 'Senha do PDF incorreta (ou falta a senha).' : 'Não consegui ler a fatura: ' + (e.message || e), 'erro', 8000);
        b.disabled = false; b.textContent = 'Ler fatura';
      }
    };
  }

  /* ---------- trava do cartão certo (11/12/2026) ----------
     Pedido do usuário: impossibilitar importar a fatura no cartão errado. Cada cartão guarda os
     FINAIS (4 últimos números) e o EMISSOR (Santander, Mercado Pago…) das faturas já importadas
     (os antigos são aprendidos pela observação "FINAL 1234" das compras). Se a fatura em PDF tem
     outro final ou outro emissor, o botão Importar fica travado nesse cartão. Se o número do
     cartão mudou de verdade (cartão novo), dá para liberar marcando "é o mesmo cartão". */
  function identidade(c) {
    const finais = new Set(c.finais || []);
    for (const l of DB.lancamentos) if (!l.excluido && l.cartaoId === c.id) { const x = String(l.observacao || '').match(/^FINAL (\d{4})\b/); if (x) finais.add(x[1]); }
    return { finais, emissor: c.emissor || '' };
  }
  function conflito(c, mod) {
    if (!c) return '';
    const id = identidade(c), fin = mod.finais || [];
    if (mod.emissor && id.emissor && mod.emissor !== id.emissor) return `esta fatura é do ${mod.emissor} e o cartão "${c.nome}" é do ${id.emissor}`;
    if (fin.length && id.finais.size && !fin.some((x) => id.finais.has(x))) return `esta fatura é do cartão final ${fin.join(', ')} e o cartão "${c.nome}" tem final ${[...id.finais].join(', ')}`;
    return '';
  }
  function cartaoProvavel(cartoes, mod) {
    const fin = mod.finais || [];
    return cartoes.find((c) => fin.some((x) => identidade(c).finais.has(x)))
      || cartoes.find((c) => mod.emissor && c.emissor === mod.emissor)
      || cartoes.find((c) => OL.norm(c.nome) === OL.norm(mod.nomeCartao || ''))
      || cartoes.find((c) => { const w = OL.norm(mod.emissor || '').split(/\s+/)[0]; return w.length >= 5 && !identidade(c).finais.size && !c.emissor && OL.norm(c.nome).includes(w); }) // ex.: MERCADO PAGO → cartão MERCADOLIVRE
      || null;
  }

  function conferir(mod) {
    const cartoes = DB.cartoes.filter((c) => !c.excluido && c.ativo !== false);
    const nomeSug = mod.nomeCartao || 'CARTÃO IMPORTADO';
    const igual = cartaoProvavel(cartoes, mod);
    const novoDiaF = +mod.fechamento.slice(8, 10), novoDiaV = +mod.vencimento.slice(8, 10);
    // sem cartão reconhecido: NÃO escolhe o primeiro da lista sozinho (foi assim que a fatura do Mercado Pago caiu no Santander)
    let cartaoId = igual ? igual.id : '__escolha';
    let liberado = false;
    let semPar = [];
    const preparar = (cid) => { const r = cruzar(planejar(mod, cid), mod.planilha); semPar = r.semPar; return r.linhas; };
    let linhas = preparar(cartaoId === '__novo' || cartaoId === '__escolha' ? '' : cartaoId);
    const ref = mod.vencimento.slice(0, 7);

    const d = OL.modal(`<div class="m-h"><h3>Conferir fatura de ${OL.mesNome(ref)} · vence ${OL.fmtD(mod.vencimento)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b" id="ifCorpo"></div>
      <div class="m-f"><span class="small muted" id="ifResumo" style="margin-right:auto"></span><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="ifOk">Importar</button></div>`, { largura: 'g' });
    const corpo = $('#ifCorpo', d);

    const optsCat = (sel, tipo) => `<option value="">— sem categoria —</option>` + OL.lanc.categoriasDe(tipo).filter((c) => c.ativo !== false).map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}</option>`).join('');
    const soma = (f) => linhas.filter((l) => !l.futura && f(l)).reduce((s, l) => s + l.valor, 0);

    function desenhar() {
      const deb = soma((l) => l.valor > 0 && !/PAGAMENTO D[AE] FATURA/.test(l.desc)), cred = -soma((l) => l.valor < 0 && !/PAGAMENTO D[AE] FATURA/.test(l.desc));
      const espDeb = mod.totBrasil != null ? mod.totBrasil + mod.totExterior : null;
      const ok = (a, b) => (b == null ? '<span class="chip c-neu">sem total no PDF</span>' : a === b ? '<span class="chip c-suc">✓ confere</span>' : `<span class="chip c-err">não confere: PDF ${F.brlC(b)}</span>`);
      const futuras = linhas.filter((l) => l.futura);
      corpo.innerHTML = `
        <div class="form-row" style="flex-wrap:wrap">
          <div class="field" style="flex:2 1 260px;min-width:0"><label for="ifCartao">Lançar no cartão</label><select id="ifCartao">${cartaoId === '__escolha' ? '<option value="__escolha" selected>— escolha o cartão desta fatura —</option>' : ''}${cartoes.map((c) => `<option value="${c.id}"${c.id === cartaoId ? ' selected' : ''}>${esc(c.nome)} (fecha dia ${c.diaFechamento}, vence dia ${c.diaVencimento})</option>`).join('')}<option value="__novo"${cartaoId === '__novo' ? ' selected' : ''}>+ Criar cartão "${esc(nomeSug)}" (fecha dia ${novoDiaF}, vence dia ${novoDiaV}${mod.limite ? ', limite ' + F.brlC(mod.limite) : ''})</option></select></div>
          <div class="field" style="flex:1 1 220px;min-width:0"><label>Pessoal ou empresarial nas linhas que faltam</label><div class="row" style="flex-wrap:wrap;gap:6px"><button class="btn btn-o btn-sm" data-nat="pessoal" type="button">Pessoal nas que faltam</button><button class="btn btn-o btn-sm" data-nat="empresarial" type="button">Empresarial nas que faltam</button></div></div>
        </div>
        ${avisoCartao()}
        <div class="alert a-info mt-s">Conferência com o PDF · compras e débitos ${F.brlC(deb)} ${ok(deb, espDeb)} · créditos ${F.brlC(cred)} ${ok(cred, mod.totCreditos)} · total desta fatura ${F.brlC(deb - cred)} ${ok(deb - cred, mod.saldo)}${futuras.length ? ` · parcelas futuras: ${futuras.length}, ${F.brlC(futuras.reduce((s, l) => s + l.valor, 0))}` : ''}</div>${infoPlanilha()}
        <div class="mt-s"><table class="tbl-imp"><thead><tr><th></th><th>Fatura</th><th>Data da compra</th><th>Descrição</th><th>Cartão</th><th>Parcela</th><th class="num">Valor</th><th>Categoria</th><th>Natureza</th><th>Observação</th></tr></thead><tbody>
        ${linhas.map((l, i) => `<tr class="${l.incluir ? '' : 'cancelado'}">
          <td data-r="Importar"><input type="checkbox" data-i="${i}" data-c="incluir"${l.incluir ? ' checked' : ''}${l.fixo ? ' disabled' : ''} aria-label="Importar esta linha"></td>
          <td data-r="Fatura">${OL.mesLbl(l.ref)}${l.futura ? ' <span class="chip c-inf">futura</span>' : ''}</td>
          <td data-r="Data">${OL.fmtD(l.data)}</td>
          <td data-r="Descrição"><span class="if-desc">${l.id && !l.fixo && l.tipo === 'despesa' ? `<input data-i="${i}" data-c="nome" maxlength="120" value="${esc(l.nome || '')}" placeholder="nome fantasia" aria-label="Nome fantasia">` : ''}<small class="muted">${l.nome ? 'na fatura: ' : ''}${esc(l.desc)}</small>${FONTE[l.fontePlan] || ''}${l.tipo === 'receita' && !l.fixo ? ' <span class="chip c-suc">crédito</span>' : ''}</span></td>
          <td data-r="Cartão">${l.final ? 'final ' + esc(l.final) : ''}</td>
          <td data-r="Parcela">${l.n > 1 ? `${l.k}/${l.n}` : ''}</td>
          <td class="num" data-r="Valor">${F.brlC(l.valor)}${l.usd ? `<br><small class="muted">US$ ${esc(l.usd)}</small>` : ''}</td>
          <td data-r="Categoria">${l.id && l.incluir !== null && !l.fixo ? `<select data-i="${i}" data-c="categoriaId">${optsCat(l.categoriaId, l.tipo)}</select>` : ''}</td>
          <td data-r="Natureza">${l.id && !l.fixo ? `<select data-i="${i}" data-c="natureza"><option value="">— escolha —</option><option value="pessoal"${l.natureza === 'pessoal' ? ' selected' : ''}>Pessoal</option><option value="empresarial"${l.natureza === 'empresarial' ? ' selected' : ''}>Empresarial</option></select>` : ''}</td>
          <td data-r="Obs." class="small">${esc([l.motivo || (l.futura ? 'parcela futura de ' + (l.nome || l.desc) : ''), l.obsPlan || ''].filter(Boolean).join(' · '))}</td></tr>`).join('')}
        </tbody></table></div>`;
      resumo();
    }
    function avisoCartao() {
      const quem = `Fatura ${mod.emissor ? 'do ' + esc(mod.emissor) : ''}${(mod.finais || []).length ? ' · cartão final ' + esc(mod.finais.join(', ')) : ''} · vence dia ${novoDiaV}`;
      if (cartaoId === '__escolha') return `<div class="alert a-war mt-s"><b>Escolha o cartão desta fatura.</b> ${quem}. Nenhum cartão cadastrado tem esses dados; escolha o certo ou "Novo cartão".</div>`;
      if (cartaoId === '__novo') return `<div class="alert a-info mt-s">${quem}: será criado um cartão novo.</div>`;
      const c = F.cartaoPorId(cartaoId), conf = conflito(c, mod);
      if (conf) return `<div class="alert a-err mt-s if-trava"><b>⛔ Cartão errado:</b> ${esc(conf)}. Escolha outro cartão acima.<label class="row mt-xs" style="gap:6px;font-weight:600"><input type="checkbox" id="ifLibera"${liberado ? ' checked' : ''}> É o mesmo cartão (o número ou o banco mudou) — liberar</label></div>`;
      const dia = c && +c.diaVencimento !== novoDiaV ? ` <b>Atenção:</b> o cartão vence dia ${c.diaVencimento} e esta fatura vence dia ${novoDiaV}.` : '';
      return `<div class="alert ${dia ? 'a-war' : 'a-suc'} mt-s">${quem} → <b>${esc(c.nome)}</b>.${dia}</div>`;
    }
    function infoPlanilha() {
      const lig = linhas.filter((l) => l.fontePlan === 'planilha' || l.fontePlan === 'confira').length, apr = linhas.filter((l) => l.fontePlan === 'aprendido' || l.fontePlan === 'mesma loja').length;
      if (!mod.planilha) return apr ? `<div class="alert a-info mt-s">${apr} compra(s) com nome fantasia já aprendido em importações anteriores.</div>` : '';
      const antes = semPar.filter((p) => p.data <= mod.fechamento), depois = semPar.length - antes.length;
      return `<div class="alert a-info mt-s">Planilha ${esc(mod.arquivoPlanilha || '')}: ${mod.planilha.length} gasto(s) · ${lig} ligado(s) a esta fatura${apr ? ` · ${apr} pelo nome já conhecido` : ''}${depois ? ` · ${depois} depois do fechamento (${OL.fmtD(mod.fechamento)}): ficam para a próxima fatura` : ''}${antes.length ? `<details class="mt-s"><summary>${antes.length} gasto(s) da planilha até o fechamento que não aparecem nesta fatura (podem vir na próxima, se o banco lançou depois, ou foram pagos de outro jeito)</summary><ul class="small">${antes.map((p) => `<li>${OL.fmtD(p.data)} · ${esc(p.nome)} · ${F.brlC(p.valor)}</li>`).join('')}</ul></details>` : ''}</div>`;
    }
    function resumo() {
      const sel = linhas.filter((l) => l.incluir), falta = sel.filter((l) => !l.natureza).length;
      $('#ifResumo', d).textContent = `${sel.length} linha(s) para importar${falta ? ` · falta escolher pessoal/empresarial em ${falta}` : ''}`;
      const trava = cartaoId === '__escolha' || (cartaoId !== '__novo' && conflito(F.cartaoPorId(cartaoId), mod) && !liberado);
      $('#ifOk', d).disabled = !sel.length || falta > 0 || !!trava;
      if (trava) $('#ifResumo', d).textContent = cartaoId === '__escolha' ? 'Escolha o cartão desta fatura' : 'Importação travada: cartão errado';
    }
    corpo.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'ifLibera') { liberado = t.checked; resumo(); return; }
      if (t.id === 'ifCartao') { cartaoId = t.value; liberado = false; const ant = new Map(linhas.map((l) => [l.desc + l.data + l.k + l.ref, l])); linhas = preparar(cartaoId === '__novo' ? '' : cartaoId); for (const l of linhas) { const a = ant.get(l.desc + l.data + l.k + l.ref); if (a && l.id && !l.fixo) { l.natureza = a.natureza; l.categoriaId = a.categoriaId; l.nome = a.nome; } } desenhar(); return; }
      const i = t.dataset.i; if (i == null) return;
      const l = linhas[+i];
      if (t.dataset.c === 'incluir') { l.incluir = t.checked; t.closest('tr').classList.toggle('cancelado', !t.checked); }
      else l[t.dataset.c] = t.value;
      // a escolha da compra vale também para as parcelas futuras dela
      if (t.dataset.c !== 'incluir' && !l.futura) for (const f of linhas.filter((x) => x.mae === l.id && !x.fixo)) f[t.dataset.c] = t.value;
      if (t.dataset.c !== 'incluir' && t.dataset.c !== 'nome' && !l.futura) desenhar(); else resumo();
    });
    corpo.addEventListener('click', (e) => { const b = e.target.closest('[data-nat]'); if (!b) return; for (const l of linhas) if (l.id && !l.fixo && !l.natureza) l.natureza = b.dataset.nat; desenhar(); });
    $('#ifOk', d).onclick = async () => {
      $('#ifOk', d).disabled = true;
      try { if (await gravar(mod, linhas, cartaoId, { novoDiaF, novoDiaV, nomeSug, liberado })) return d.close(); }
      catch (e) { console.error(e); toast('Não foi possível gravar: ' + (e.message || e), 'erro', 8000); }
      resumo();
    };
    desenhar();
  }

  async function gravar(mod, linhas, cartaoId, { novoDiaF, novoDiaV, nomeSug, liberado }) {
    const sel = linhas.filter((l) => l.incluir && l.id);
    if (!sel.length) return false;
    if (sel.some((l) => !l.natureza)) { toast('Escolha pessoal ou empresarial em todas as linhas marcadas.', 'erro'); return false; }
    const agora = OL.agoraISO(), ref = mod.vencimento.slice(0, 7);
    // primeiro a cópia do PDF: se ela falhar, nada é lançado
    const copia = mod.bytes ? await OL.faturaCopia.guardar(ref, cartaoId === '__novo' ? nomeSug : F.cartaoPorId(cartaoId).nome, mod.arquivo, mod.bytes) : null;
    if (mod.planilhaBytes) await OL.docs.guardarPlanilha(mod.arquivoPlanilha, mod.planilhaBytes, `usada na fatura de ${OL.mesNome(ref)}`);
    if (cartaoId === '__novo') {
      cartaoId = OL.uid('ct');
      DB.cartoes.push({ id: cartaoId, ativo: true, criadoEm: agora, alteradoEm: agora, nome: nomeSug, bandeira: /VISA/.test(nomeSug) ? 'VISA' : /MASTER/.test(nomeSug) ? 'MASTERCARD' : '', diaFechamento: novoDiaF, diaVencimento: novoDiaV, limite: mod.limite || 0, contaPagamentoId: '' });
      OL.db.auditar('cartao_criado', `${nomeSug} · fecha dia ${novoDiaF}, vence dia ${novoDiaV} (pela importação da fatura)`);
      // os códigos das linhas dependem do cartão
      const novas = cruzar(planejar(mod, cartaoId), mod.planilha).linhas, porChave = new Map(sel.map((l) => [l.desc + l.data + l.k + l.ref, l]));
      sel.length = 0;
      for (const n of novas) { const a = porChave.get(n.desc + n.data + n.k + n.ref); if (a && n.id && !n.fixo) sel.push({ ...n, natureza: a.natureza, categoriaId: a.categoriaId, nome: a.nome, obsPlan: a.obsPlan }); }
    }
    const origem = `IMPORTADO DA FATURA ${OL.mesLbl(ref).toLocaleUpperCase('pt-BR')} (${mod.arquivo || 'PDF'})`;
    let n = 0, aprendidos = 0;
    let voltaram = 0;
    for (const l of sel) {
      const existe = DB.lancamentos.find((x) => x.id === l.id);
      if (existe && !existe.excluido) continue; // nunca duplica
      const dataParc = l.k > 1 ? F.dataNoMes(OL.mesMais(l.data.slice(0, 7), l.k - 1), +l.data.slice(8, 10)) : l.data;
      const lc = {
        id: l.id, tipo: l.tipo, descricao: (l.nome || l.desc).toLocaleUpperCase('pt-BR'), valor: l.valorAbs, valorTotal: l.valorAbs * l.n, data: dataParc, dataCompra: l.data,
        categoriaId: l.categoriaId || '', contaId: '', cartaoId, faturaRef: l.ref, forma: 'cartao', parcela: l.k, parcelas: l.n, grupo: l.n > 1 ? l.grupo : '',
        favorecido: l.nome && OL.norm(l.nome) !== OL.norm(l.desc) ? l.desc : '', natureza: l.natureza,
        observacao: (l.final ? 'FINAL ' + l.final + ' · ' : '') + origem + (l.usd ? ` · US$ ${l.usd}` : '') + (l.obsPlan ? ' · ' + l.obsPlan.toLocaleUpperCase('pt-BR') : ''),
        historico: [{ em: agora, acao: 'criado', detalhe: l.futura ? `parcela ${l.k}/${l.n} prevista pela importação da fatura de ${OL.mesLbl(ref)}` : `importado da fatura de ${OL.mesLbl(ref)}` }],
        criadoEm: agora, alteradoEm: agora, importado: { fatura: ref, arquivo: mod.arquivo || '', futura: !!l.futura }
      };
      if (existe) {
        // estava na Lixeira (ex.: "Apagar todos os movimentos"): volta com os dados novos, sem perder o histórico
        const hist = (existe.historico || []).concat({ em: agora, acao: 'importado de novo', detalhe: `estava na Lixeira; voltou pela importação da fatura de ${OL.mesLbl(ref)}` });
        for (const k of Object.keys(existe)) delete existe[k];
        Object.assign(existe, lc, { historico: hist, criadoEm: lc.criadoEm });
        voltaram++;
      } else DB.lancamentos.push(lc);
      n++;
      if (!l.futura && aprender(l)) aprendidos++;
    }
    // previstas pela planilha que a fatura trouxe: vão para a Lixeira (a compra agora é a da fatura)
    let trocadas = 0;
    for (const l of sel.filter((l) => l.substitui)) {
      const p = DB.lancamentos.find((x) => x.id === l.substitui); if (!p) continue;
      for (const x of DB.lancamentos.filter((x) => !x.excluido && (x.id === p.id || (p.grupo && x.grupo === p.grupo && x.previsto)))) {
        x.excluido = true; x.excluidoEm = agora; x.alteradoEm = agora;
        (x.historico = x.historico || []).push({ em: agora, acao: 'excluído', detalhe: `substituída pela fatura de ${OL.mesLbl(ref)} (${l.id})` });
        trocadas++;
      }
    }
    const c = DB.cartoes.find((x) => x.id === cartaoId);
    if (c) { // o cartão aprende de qual final e emissor são as faturas dele (trava do cartão certo)
      const fin = new Set(c.finais || []); (mod.finais || []).forEach((x) => fin.add(x));
      if (fin.size) c.finais = [...fin]; if (mod.emissor && (!c.emissor || liberado)) { c.emissor = mod.emissor; c.emissorFinais = mod.finais || []; } c.alteradoEm = agora;
    }
    const codigos = mod.boleto && OL.boletos ? OL.boletos.guardarNaFatura(cartaoId, ref, mod.boleto, mod.boleto.valor, mod.vencimento) : false;
    if (copia) OL.faturaCopia.anotar(cartaoId, ref, copia);
    OL.db.auditar('fatura_importada', `${c ? c.nome : ''} · fatura ${OL.mesLbl(ref)} · ${n} lançamento(s)${voltaram ? ` (${voltaram} voltaram da Lixeira)` : ''}${trocadas ? ` · ${trocadas} prevista(s) pela planilha substituída(s)` : ''}${codigos ? ' · códigos de pagamento guardados' : ''} · ${mod.arquivo || ''}${mod.arquivoPlanilha ? ' + planilha ' + mod.arquivoPlanilha : ''}${aprendidos ? ` · ${aprendidos} nome(s) de estabelecimento guardado(s)` : ''}`);
    await OL.db.salvar('lancamentos', 'cartoes', 'estabelecimentos', 'faturas', 'documentos', 'auditoria');
    toast(`✓ ${n} lançamento(s) importado(s) da fatura de ${OL.mesNome(ref)}${voltaram ? ` (${voltaram} estavam na Lixeira)` : ''}${trocadas ? ` · ${trocadas} prevista(s) pela planilha trocada(s) pela fatura` : ''}${codigos ? ' · código de barras e Pix guardados' : ''}${copia ? ' · cópia do PDF guardada' : ''}.`, 'ok', 7000);
    if (OL.cartoes && OL.cartoes.abrir) OL.cartoes.abrir(cartaoId, ref); else OL.app.render();
    return true;
  }

  function init() { const b = $('#ktImportar'); if (b) b.onclick = abrir; }
  OL.importarFatura = { init, carregarPdfJs, abrir, conferir, linhasDoPdf, interpretar, planejar, cruzar, lerPlanilha, gravar, categoriaDaPlanilha, identidade, conflito, cartaoProvavel };
})(window.OL);
