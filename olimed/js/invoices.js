/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · invoices.js
   Notas fiscais: importação de XML de NF-e (um ou vários arquivos),
   leitura simplificada de DANFE em PDF, lançamento manual, proteção
   contra duplicidade (chave de acesso), associação manual de produtos,
   faixa de comissão por item e recebimentos por parcela.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, numBR, fmtD, normCod, normNF, r2, toast, confirmar, modal, $, chip, vazio, soDigitos } = OL;

  /* ===================== LEITURA DO XML ===================== */
  /** Lê o texto de uma tag (ignorando namespace) dentro de um elemento. */
  const tag = (el, nome) => { if (!el) return ''; const n = el.getElementsByTagNameNS('*', nome)[0]; return n ? n.textContent.trim() : ''; };
  const num = (el, nome) => parseFloat(tag(el, nome)) || 0;
  const filho = (el, nome) => (el ? el.getElementsByTagNameNS('*', nome)[0] || null : null);

  /** Extrai o número do pedido do XML (xPed ou texto de informações complementares). */
  function extrairPedido(doc) {
    const xp = [...doc.getElementsByTagNameNS('*', 'xPed')].map((x) => x.textContent.trim()).find(Boolean);
    if (xp) return xp;
    const inf = tag(filho(doc, 'infAdic'), 'infCpl');
    const m = inf.match(/Pedido\s*(?:de\s*compra|cliente|n[ºo°.]*)?\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9\/.\-]*)/i);
    return m ? m[1].replace(/[.\-]+$/, '') : '';
  }

  /**
   * Interpreta um XML de NF-e (procNFe ou NFe). Lança erro se inválido.
   * Retorna objeto nota no formato do banco + lista de avisos.
   */
  function lerXML(texto, arquivo) {
    const doc = new DOMParser().parseFromString(texto, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Arquivo XML inválido ou corrompido.');
    const inf = filho(doc, 'infNFe');
    if (!inf) throw new Error('Este XML não é uma NF-e (tag infNFe não encontrada).');
    const avisos = [];
    const ide = filho(inf, 'ide'), emit = filho(inf, 'emit'), dest = filho(inf, 'dest'), tot = filho(inf, 'ICMSTot');
    let chave = soDigitos(inf.getAttribute('Id'));
    const chProt = tag(filho(doc, 'protNFe'), 'chNFe');
    if (chave.length !== 44 && chProt) chave = chProt;
    if (chave.length !== 44) throw new Error('Chave de acesso não encontrada ou inválida.');
    if (!filho(doc, 'protNFe')) avisos.push('XML sem protocolo de autorização (protNFe). Confira se a nota foi autorizada.');
    const cStat = tag(filho(doc, 'protNFe'), 'cStat');
    if (cStat && !['100', '150'].includes(cStat)) avisos.push(`Situação SEFAZ ${cStat}: ${tag(filho(doc, 'protNFe'), 'xMotivo')}`);
    const numero = normNF(tag(ide, 'nNF'));
    if (!numero) throw new Error('Número da NF não encontrado.');
    const emissao = (tag(ide, 'dhEmi') || tag(ide, 'dEmi')).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(emissao)) throw new Error('Data de emissão inválida.');
    const finNFe = tag(ide, 'finNFe'), tpNF = tag(ide, 'tpNF');
    if (finNFe === '4') avisos.push('Esta NF é de DEVOLUÇÃO (finNFe=4).');
    if (tpNF === '0') avisos.push('Esta NF é de ENTRADA (tpNF=0).');
    const enderDest = filho(dest, 'enderDest');
    const cliente = {
      cnpj: tag(dest, 'CNPJ') || tag(dest, 'CPF'), nome: tag(dest, 'xNome'), fantasia: tag(dest, 'xFant'),
      ie: tag(dest, 'IE'), cidade: tag(enderDest, 'xMun'), uf: tag(enderDest, 'UF'), fone: tag(enderDest, 'fone'), email: tag(dest, 'email'),
      endereco: [tag(enderDest, 'xLgr'), tag(enderDest, 'nro'), tag(enderDest, 'xBairro')].filter(Boolean).join(', '), cep: tag(enderDest, 'CEP')
    };
    if (!cliente.nome) avisos.push('Destinatário sem razão social.');
    const itens = [...inf.getElementsByTagNameNS('*', 'det')].map((det) => {
      const p = filho(det, 'prod'), imp = filho(det, 'imposto');
      return {
        n: +det.getAttribute('nItem') || 0, codigo: tag(p, 'cProd'), ean: tag(p, 'cEAN'), descricao: tag(p, 'xProd'), ncm: tag(p, 'NCM'), cfop: tag(p, 'CFOP'),
        unidade: tag(p, 'uCom'), qtd: num(p, 'qCom'), vUnit: num(p, 'vUnCom'), vProd: num(p, 'vProd'),
        frete: num(p, 'vFrete'), seguro: num(p, 'vSeg'), desconto: num(p, 'vDesc'), outras: num(p, 'vOutro'),
        ipi: num(filho(imp, 'IPI'), 'vIPI'), st: num(filho(imp, 'ICMS'), 'vICMSST'),
        vItem: num(det, 'vItem') || null, lote: tag(p, 'nLote')
      };
    });
    if (!itens.length) throw new Error('A NF não possui itens.');
    const cobr = filho(inf, 'cobr');
    let parcelas = [...(cobr ? cobr.getElementsByTagNameNS('*', 'dup') : [])].map((d) => ({ nDup: tag(d, 'nDup'), venc: tag(d, 'dVenc'), valor: num(d, 'vDup') }));
    const vNF = num(tot, 'vNF');
    if (!parcelas.length) { parcelas = [{ nDup: '001', venc: emissao, valor: vNF }]; avisos.push('XML sem duplicatas: considerada parcela única com vencimento na emissão (conferir).'); }
    const soma = r2(parcelas.reduce((s, p) => s + p.valor, 0));
    if (Math.abs(soma - vNF) > 0.05) avisos.push(`Soma das parcelas (${brl(soma)}) diferente do total da NF (${brl(vNF)}).`);
    const somaItens = r2(itens.reduce((s, i) => s + i.vProd, 0));
    if (Math.abs(somaItens - num(tot, 'vProd')) > 0.05) avisos.push(`Soma dos itens (${brl(somaItens)}) diferente do total de produtos (${brl(num(tot, 'vProd'))}).`);
    return {
      nota: {
        id: 'nf_' + chave, chave, numero, serie: tag(ide, 'serie') || '1', modelo: tag(ide, 'mod'), natOp: tag(ide, 'natOp'), finNFe, tpNF,
        emissao, emitente: { cnpj: tag(emit, 'CNPJ'), nome: tag(emit, 'xNome'), fantasia: tag(emit, 'xFant') }, cliente,
        pedido: extrairPedido(doc), itens, parcelas,
        valorProdutos: num(tot, 'vProd'), frete: num(tot, 'vFrete'), seguro: num(tot, 'vSeg'), desconto: num(tot, 'vDesc'), outras: num(tot, 'vOutro'),
        ipi: num(tot, 'vIPI'), st: num(tot, 'vST'), valorTotal: vNF,
        infCpl: tag(filho(inf, 'infAdic'), 'infCpl').slice(0, 1000),
        origem: 'XML', arquivo, importadoEm: OL.agoraISO(), avisos
      },
      avisos
    };
  }

  /* ===================== LEITURA SIMPLIFICADA DO DANFE (PDF) ===================== */
  /** Extrai linhas de texto de um PDF com pdf.js. */
  async function linhasPDF(file) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const c = await (await doc.getPage(p)).getTextContent();
      const rows = {};
      c.items.forEach((i) => { if (!i.str.trim()) return; const y = Math.round(i.transform[5] / 3) * 3; (rows[y] = rows[y] || []).push(i); });
      Object.keys(rows).map(Number).sort((a, b) => b - a).forEach((y) => out.push(rows[y].sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str.trim()).join(' ')));
    }
    return out;
  }
  /**
   * DANFE em PDF (leitura de apoio). No DANFE os RÓTULOS ficam numa linha e os
   * VALORES na linha seguinte; a leitura segue essa estrutura. Os itens só são
   * aceitos se a soma bater com "VALOR TOTAL DOS PRODUTOS"; caso contrário a
   * nota entra sem itens (sem comissão) e o usuário é avisado. O XML sempre
   * prevalece: importar o XML depois substitui os dados do PDF.
   */
  function lerDANFE(linhas, arquivo) {
    const L = linhas.map((l) => l.replace(/\s+/g, ' ').trim());
    const full = L.join('\n');
    const avisos = ['Importado do DANFE (PDF). Confira os dados; o XML, se importado depois, substitui esta leitura.'];
    const MON = /-?[\d.]+,\d{2}/g;
    const abaixo = (re) => { const i = L.findIndex((l) => re.test(l)); return i >= 0 ? L[i + 1] || '' : ''; };
    const valoresAbaixo = (re) => (abaixo(re).match(MON) || []).map(OL.parseNum);
    let chave = (arquivo.match(/\d{44}/) || [])[0] || '';
    if (!chave) { const m = full.replace(/[ .]/g, '').match(/\d{44}/); if (m) chave = m[0]; }
    if (!chave) throw new Error('Chave de acesso não encontrada no PDF.');
    const numero = normNF(chave.slice(25, 34));
    const serie = String(+chave.slice(22, 25));
    // destinatário: linha abaixo de "NOME/RAZÃO SOCIAL ... DATA EMISSÃO"
    const lDest = abaixo(/NOME\s*\/\s*RAZ[ÃA]O SOCIAL.*CNPJ/i);
    const mc = lDest.match(/(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})/);
    const nome = mc ? lDest.slice(0, mc.index).trim() : '';
    const datas = lDest.match(/\d{2}\/\d{2}\/\d{4}/g) || [];
    let emissao = datas.length ? OL.br2iso(datas.at(-1)) : '';
    if (!emissao) { const d = full.match(/\d{2}\/\d{2}\/\d{4}/); emissao = d ? OL.br2iso(d[0]) : OL.hoje(); avisos.push('Data de emissão deduzida — confira.'); }
    const lMun = abaixo(/^MUNIC[IÍ]PIO.*UF/i);
    const mMun = lMun.match(/^(.*?)\s+(?:(\(\d{2}\)\s*[\d\- ]{8,11}?)\s+)?([A-Z]{2})(?:\s|$)/);
    // totais
    const vProdutos = valoresAbaixo(/VALOR TOTAL DOS PRODUTOS/i).at(-1) || 0;
    const tot2 = valoresAbaixo(/VALOR DO FRETE.*VALOR TOTAL DA NOTA/i); // frete, seguro, desconto, outras, ipi, total
    const valorTotal = tot2.length ? tot2.at(-1) : 0;
    // duplicatas: bloco entre FATURA e CÁLCULO DO IMPOSTO
    const iF = L.findIndex((l) => /^FATURA/i.test(l)), iC = L.findIndex((l) => /C[ÁA]LCULO DO IMPOSTO/i.test(l));
    const parcelas = [];
    if (iF >= 0) for (const l of L.slice(iF + 1, iC > iF ? iC : iF + 12)) {
      const rx = /(\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d.]+,\d{2})/g; let m;
      while ((m = rx.exec(l))) parcelas.push({ nDup: m[1].padStart(3, '0'), venc: OL.br2iso(m[2]), valor: OL.parseNum(m[3]) });
    }
    if (!valorTotal) throw new Error('Valor total da nota não encontrado no PDF.');
    if (!parcelas.length) { parcelas.push({ nDup: '001', venc: emissao, valor: valorTotal }); avisos.push('NF sem duplicatas (pagamento à vista): parcela única com vencimento na emissão.'); }
    const somaP = r2(parcelas.reduce((s, p) => s + p.valor, 0));
    if (Math.abs(somaP - valorTotal) > 0.05) avisos.push(`Soma das duplicatas (${brl(somaP)}) ≠ total da nota (${brl(valorTotal)}).`);
    // itens: linha com "código? descrição? NCM(8) CST(3) CFOP(4) UN QTD VUNIT VTOTAL"
    const itens = [];
    const iP = L.findIndex((l) => /DADOS DOS PRODUTOS/i.test(l));
    let descBuf = [];
    if (iP >= 0) for (const l of L.slice(iP + 2)) {
      if (/DADOS ADICIONAIS|C[ÁA]LCULO DO ISSQN/i.test(l)) break;
      const m = l.match(/^(?:(\S+)\s+)?(.*?)\s*(\d{8})\s+(\d{3,4})\s+(\d{4})\s+([A-Za-z]{1,6})\s+([\d.]+,\d{1,4})\s+([\d.]+,\d{2,10})\s+([\d.]+,\d{2})/);
      if (m && /\d/.test(m[1] || '')) {
        const desc = (m[2] || descBuf.join(' ')).trim();
        itens.push({ n: itens.length + 1, codigo: m[1], descricao: desc, ncm: m[3], cfop: m[5], unidade: m[6], qtd: OL.parseNum(m[7]), vUnit: OL.parseNum(m[8]), vProd: OL.parseNum(m[9]), frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, st: 0 });
        descBuf = [];
      } else if (/^LOTE/i.test(l)) descBuf = []; // "LOTE" encerra as informações do item anterior
      else if (!/^(Estadual|e R\$|ICMS IPI|\d+,\d+ Estadual)/i.test(l)) descBuf.push(l);
    }
    const somaI = r2(itens.reduce((s, i) => s + i.vProd, 0));
    let itensOk = itens.length && Math.abs(somaI - vProdutos) <= 0.05;
    if (itens.length && !itensOk) avisos.push(`Itens lidos do PDF somam ${brl(somaI)}, diferente do total dos produtos (${brl(vProdutos)}): itens descartados. Importe o XML.`);
    if (!itens.length) avisos.push('Itens não identificados no PDF: importe o XML para calcular a comissão por produto.');
    if (itensOk) avisos.push(`${itens.length} itens lidos do DANFE (soma confere com ${brl(vProdutos)}). Frete por item não disponível no PDF.`);
    const ped = full.match(/Pedido\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9\/\-]*)/i);
    return {
      nota: {
        id: 'nf_' + chave, chave, numero, serie, emissao, emitente: { cnpj: chave.slice(6, 20), nome: /OLIMED/i.test(full) ? 'OLIMED MATERIAL HOSPITALAR S.A.' : '', fantasia: '' },
        cliente: { cnpj: mc ? soDigitos(mc[1]) : '', nome: nome || 'Cliente (conferir DANFE)', fantasia: '', cidade: mMun ? mMun[1] : '', uf: mMun ? mMun[3] : '', fone: mMun && mMun[2] ? soDigitos(mMun[2]) : '', email: '' },
        pedido: ped ? ped[1] : '', itens: itensOk ? itens : [], parcelas, valorProdutos: vProdutos, frete: tot2[0] || 0, seguro: tot2[1] || 0, desconto: tot2[2] || 0, outras: tot2[3] || 0, ipi: tot2[4] || 0, st: 0, valorTotal,
        origem: 'PDF', arquivo, importadoEm: OL.agoraISO(), avisos
      }, avisos
    };
  }

  /* ===================== GRAVAÇÃO ===================== */
  const ehOlimed = (cnpj) => (DB.config.cnpjRaizOlimed || ['03033589']).includes(soDigitos(cnpj).slice(0, 8));

  /** Aplica faixas a todos os itens de uma nota (snapshot histórico). */
  function aplicarFaixas(n, forcar = false) {
    for (const it of n.itens) {
      // faixa definitiva (avaliada com a tabela vigente na emissão) é histórico: não muda sem pedido explícito
      if (!forcar && it.faixa != null && !it.faixaProvisoria && !/emissão anterior à/.test(it.faixaMotivo || '') && !['sem_produto', 'sem_tabela', 'sem_preco'].includes(it.faixaOrigem)) continue;
      if (!forcar && it.faixaManual != null) continue;
      const p = OL.prod.produto(it.produtoCodigo || it.codigo);
      if (!it.produtoManual) it.produtoCodigo = p ? p.codigo : null;
      const f = OL.com.definirFaixa(it, n.emissao);
      const antes = it.faixa;
      Object.assign(it, { faixa: f.faixa, faixaOrigem: f.origem, faixaMotivo: f.motivo, tabelaId: f.tabelaId || null, precoRef: f.precoRef ?? null, faixaProvisoria: !!f.provisoria && f.origem !== 'manual', avaliadoEm: OL.agoraISO() });
      if (!forcar && antes != null && antes !== it.faixa) OL.db.auditar('faixa_reavaliada', `NF ${n.numero} item ${it.n} (${it.codigo}): ${antes}% → ${it.faixa ?? '—'}% (nova tabela)`);
    }
  }
  /** Depois de importar nova tabela: reavalia itens sem faixa ou com faixa provisória (tabela posterior à emissão). */
  function reavaliarItensSemFaixa() { DB.notas.forEach((n) => aplicarFaixas(n, false)); OL.com.invalidar(); }

  /** Atualiza o cadastro de clientes com dados da NF sem sobrescrever edições manuais. */
  function atualizarCliente(c) {
    const cnpj = soDigitos(c.cnpj);
    if (!cnpj) return;
    let x = DB.clientes.find((k) => k.cnpj === cnpj);
    if (!x) { x = { cnpj, manual: {} }; DB.clientes.push(x); }
    const campos = { razao: c.nome, fantasia: c.fantasia, cidade: c.cidade, uf: c.uf, fone: c.fone, email: c.email, endereco: c.endereco, cep: c.cep, ie: c.ie };
    for (const [k, v] of Object.entries(campos)) if (v && !x.manual?.[k]) x[k] = v;
    x.atualizadoEm = OL.agoraISO();
  }

  /**
   * Grava uma nota lida. Retorna {status:'nova'|'atualizada'|'duplicada'|'recusada', msg}.
   * Duplicidade: mesma chave → recusada. Mesma NF/série vinda de PDF, manual ou relatório → substituída pelo XML.
   */
  function gravarNota(nota) {
    if (nota.emitente.cnpj && !ehOlimed(nota.emitente.cnpj)) return { status: 'recusada', msg: `Emitente ${nota.emitente.nome || OL.fmtCNPJ(nota.emitente.cnpj)} não é a Olimed. Esta NF pertence a outra representada.` };
    const porChave = DB.notas.find((n) => n.chave && n.chave === nota.chave);
    const porNum = DB.notas.find((n) => normNF(n.numero) === normNF(nota.numero) && String(n.serie || '1') === String(nota.serie || '1'));
    const existente = porChave || porNum;
    if (existente) {
      const melhora = nota.origem === 'XML' && existente.origem !== 'XML';
      if (!melhora) return { status: 'duplicada', msg: `NF ${nota.numero} já cadastrada em ${OL.fmtDH(existente.importadoEm)} (${existente.origem}). Importação ignorada.` };
      const antes = JSON.parse(JSON.stringify(existente));
      const idAntigo = existente.id;
      Object.keys(existente).forEach((k) => delete existente[k]);
      Object.assign(existente, nota, { id: idAntigo, substituiu: antes.origem });
      // mantém as prorrogações já lançadas (mesma duplicata) ao completar com o XML
      (existente.parcelas || []).forEach((p) => { const a = (antes.parcelas || []).find((x) => x.nDup === p.nDup); if (a && a.prorrog) p.prorrog = a.prorrog; });
      aplicarFaixas(existente, true);
      atualizarCliente(existente.cliente);
      OL.db.auditar('nf_substituida', `NF ${nota.numero}: ${antes.origem} → XML`, antes);
      return { status: 'atualizada', msg: `NF ${nota.numero} completada com o XML (antes: ${antes.origem}).`, nota: existente };
    }
    aplicarFaixas(nota, true);
    DB.notas.push(nota);
    atualizarCliente(nota.cliente);
    OL.db.auditar('nf_importada', `NF ${nota.numero} · ${nota.cliente.nome} · ${brl(nota.valorTotal)} · ${nota.origem}`);
    return { status: 'nova', msg: 'Importada', nota };
  }

  /* ===================== FILA DE IMPORTAÇÃO ===================== */
  let FILA = [], PROCESSANDO = false;
  function enfileirar(files) {
    if (!PROCESSANDO && FILA.every((x) => x.status !== 'fila')) FILA = [];
    for (const f of files) {
      const ok = /\.(xml|pdf)$/i.test(f.name);
      FILA.push({ file: f, nome: f.name, status: ok ? 'fila' : 'erro', erro: ok ? '' : 'Formato não suportado (envie .xml ou .pdf)' });
    }
    desenharFila();
    if (!PROCESSANDO) processar();
  }
  async function processar() {
    PROCESSANDO = true;
    let it;
    while ((it = FILA.find((x) => x.status === 'fila'))) {
      it.status = 'lendo'; desenharFila();
      await new Promise((r) => setTimeout(r, 30));
      try {
        let lido;
        if (/\.xml$/i.test(it.nome)) lido = lerXML(await it.file.text(), it.nome);
        else { if (!OL.precisa('pdfjsLib', 'de leitura de PDF')) throw new Error('pdf.js indisponível'); lido = lerDANFE(await linhasPDF(it.file), it.nome); }
        const r = gravarNota(lido.nota);
        it.status = r.status; it.msg = r.msg; it.nota = r.nota || lido.nota; it.avisos = lido.avisos;
        if (r.status === 'nova' || r.status === 'atualizada') await OL.db.salvar('notas', 'clientes', 'auditoria');
      } catch (e) { console.error(e); it.status = 'erro'; it.erro = e.message || String(e); }
      desenharFila();
    }
    PROCESSANDO = false;
    desenharFila();
    const c = (s) => FILA.filter((x) => x.status === s).length;
    toast(`Importação concluída: ${c('nova')} nova(s), ${c('atualizada')} atualizada(s), ${c('duplicada')} duplicada(s), ${c('recusada') + c('erro')} com erro.`, c('erro') + c('recusada') ? 'aviso' : 'ok', 6000);
    OL.app.render();
    avisoFaturado(FILA.filter((x) => x.status === 'nova' && x.nota).map((x) => x.nota));
  }
  /* AVISO DO PEDIDO FATURADO (pedido do usuário 12/12/2026): vencimento, comissão e mês em que ela entra, cliente pagando em dia.
     Presume 1% (config.faixaSemPercentual) onde a tabela não dá a faixa; no aviso dá para digitar outro % (só para o aviso). */
  function avisoFaturado(notas) {
    if (!window.AvisoFaturado || !notas.length) return;
    window.AvisoFaturado.mostrar(optsAviso(notas));
  }
  /* opções do aviso: usadas no aviso que abre ao importar e no quadro fixo dos detalhes da NF (12/12/2026) */
  function optsAviso(notas, comAcoes) {
    const c = DB.config, padrao = c.faixaSemPercentual ?? 1;
    return {
      representada: 'Olimed', cor: '#0b6e4f', regra: { tipo: 'mes', mesPag: c.mesPag ?? 1, diaPag: c.diaPag },
      regraTxt: `Comissão sobre o que o cliente paga; o que entra de 1 ao fim do mês é pago ${['no mesmo mês', 'no mês seguinte', 'dois meses depois'][c.mesPag ?? 1] || 'no mês seguinte'}${c.diaPag ? ', dia ' + c.diaPag : ''}.`,
      pctEditavel: { padrao, rotulo: 'Quer simular outro percentual para estas notas?' },
      notas: notas.map((n) => { const R = OL.com.resumoNota(n), k = R.calc;
        const pt = !k.estimavel ? 'sem percentual' : k.completa ? `${numBR(k.base ? k.comissao / k.base * 100 : 0)}% pela tabela, sobre ${brl(k.base)}` : `${numBR(padrao)}% presumido onde a tabela não dá a faixa, sobre ${brl(k.base)}`;
        return { numero: n.numero, cliente: n.cliente ? (n.cliente.fantasia || n.cliente.nome) : '', emissao: n.emissao, total: n.valorTotal, base: k.base, pctTxt: pt, parcelas: R.parcelas.map((p) => ({ n: `${p.n}/${p.de}`, venc: p.venc, valor: p.valor, com: p.comPrev, pagoEm: p.quitada ? p.dataReceb : '', confirmada: !!(p.linhasRel || []).length,
          acao: comAcoes ? `<button class="btn btn-o btn-sm" data-receber="${esc(p.nDup)}">+ Recebimento</button>${p.quitada ? '' : ` <button class="btn btn-o btn-sm" data-prorrogar="${esc(p.nDup)}" title="Boleto com nova data: mercadoria extraviada, refaturada ou prorrogação">📅 Prorrogar</button>`}${p.prorrogada ? `<div class="small muted">prorrogada · original ${fmtD(p.vencOriginal)}${p.prorrogMotivo ? ' · ' + esc(p.prorrogMotivo) : ''}</div>` : ''}` : '' })) }; })
    };
  }
  function desenharFila() {
    const el = $('#nfFila');
    if (!el) return;
    if (!FILA.length) { el.innerHTML = ''; return; }
    const fim = FILA.filter((x) => !['fila', 'lendo'].includes(x.status)).length;
    const cor = { nova: 'suc', atualizada: 'inf', duplicada: 'war', recusada: 'err', erro: 'err', fila: 'neu', lendo: 'pri' };
    const rot = { nova: '✓ Importada', atualizada: '↻ Completada', duplicada: '⚠ Duplicada', recusada: '⛔ Recusada', erro: '✖ Erro', fila: 'Na fila', lendo: 'Lendo…' };
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>${PROCESSANDO ? `⏳ Importando ${fim} de ${FILA.length}…` : `Resultado da importação (${FILA.length} arquivo(s))`}</h3></div>
      ${PROCESSANDO ? '' : '<button class="btn btn-o btn-sm" id="nfFilaFechar">Fechar</button>'}</div>
      <div class="card-b"><div class="bar-prog"><i style="width:${Math.round(fim / FILA.length * 100)}%"></i></div>
      ${FILA.map((x) => `<div class="batch-item bi-${cor[x.status]}">${chip(rot[x.status], cor[x.status])}
        ${x.nota ? `<b>NF ${esc(x.nota.numero)}</b><span>${esc(x.nota.cliente.nome)}</span><span class="muted small">${x.nota.itens.length} itens · ${x.nota.parcelas.length} parcela(s) · pedido ${esc(x.nota.pedido || '—')}</span><span class="spacer"></span><b>${brl(x.nota.valorTotal)}</b>` : `<b>${esc(x.nome)}</b>`}
        ${x.erro || (x.status !== 'nova' && x.msg) ? `<div class="w100 small ${x.status === 'erro' || x.status === 'recusada' ? 'txt-err' : 'muted'}">${esc(x.erro || x.msg)}</div>` : ''}
        ${(x.avisos || []).length ? `<div class="w100 small txt-war">${x.avisos.map(esc).join(' · ')}</div>` : ''}
      </div>`).join('')}</div></div>`;
    const b = $('#nfFilaFechar'); if (b) b.onclick = () => { FILA = []; desenharFila(); };
  }

  /* ===================== LISTA ===================== */
  let filtro = { q: '', receb: '', com: '', ini: '', fim: '' };
  const corReceb = { 'recebida': 'suc', 'parcial': 'inf', 'a vencer': 'neu', 'vencida': 'err' };
  const corCom = { 'paga': 'suc', 'reconhecida': 'pri', 'pendente de pagamento': 'war', 'não disponibilizada': 'war', 'aguardando recebimento': 'neu', 'divergente': 'err', 'sem percentual': 'err' };
  /** Ordem pelo NÚMERO da NF, do maior (mais nova) para o menor; empate pela emissão (mais nova primeiro). */
  const dataISO = (d) => { const s = String(d || '').trim(); const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10); };
  function maisNovaPrimeiro(a, b) {
    const na = parseInt(normNF(a.n.numero), 10) || 0, nb = parseInt(normNF(b.n.numero), 10) || 0;
    if (na !== nb) return nb - na;
    return dataISO(b.n.emissao).localeCompare(dataISO(a.n.emissao));
  }
  function render() {
    const el = $('#nfLista');
    if (!el) return;
    const todas = DB.notas.map((n) => ({ n, R: OL.com.resumoNota(n) }));
    // a chave (44 números) só entra quando se digita 9 números ou mais; senão um "155" acharia quase todas as notas
    const comChave = String(filtro.q || '').replace(/\D/g, '').length >= 9;
    const L = BUSCA.registros(todas.filter(({ n, R }) => (!filtro.receb || R.situacaoReceb === filtro.receb) && (!filtro.com || R.situacaoCom === filtro.com)
        && (!filtro.ini || n.emissao >= filtro.ini) && (!filtro.fim || n.emissao <= filtro.fim)),
      filtro.q, ({ n }) => [normNF(n.numero), n.cliente.nome, n.cliente.cnpj, n.pedido, comChave ? n.chave : ''].join(' '), { campo: 'nfBusca', base: todas })
      .sort(maisNovaPrimeiro);
    if (!DB.notas.length) { el.innerHTML = vazio('🧾', 'Nenhuma nota fiscal importada. Arraste os arquivos XML acima.'); return; }
    if (!L.length) { el.innerHTML = vazio('🔎', 'Nenhuma nota com esses filtros.'); return; }
    const t = (k) => L.reduce((s, x) => s + (x.R[k] || 0), 0);
    el.innerHTML = `<table><thead><tr><th>NF</th><th>Cliente</th><th>Emissão</th><th>Pedido</th><th class="num">Valor</th><th class="num">Itens</th><th>Parcelas / vencimentos</th><th>Recebimento</th><th class="num">Recebido</th><th class="num">Com. estimada</th><th class="num">Com. reconhecida</th><th>Comissão</th><th></th></tr></thead><tbody>
      ${L.map(({ n, R }) => `<tr>
        <td><b>${esc(n.numero)}</b>${n.origem !== 'XML' ? ` ${chip(n.origem, 'war', 'Sem XML: itens não disponíveis')}` : ''}</td>
        <td class="wrap"><b>${esc(n.cliente.nome)}</b><div class="muted small">${esc(n.cliente.cidade)}${n.cliente.uf ? '/' + esc(n.cliente.uf) : ''}</div></td>
        <td>${fmtD(n.emissao)}</td><td>${esc(n.pedido || '—')}</td>
        <td class="num">${brl(n.valorTotal)}</td><td class="num">${n.itens.length || '—'}</td>
        <td class="small linhas">${R.parcelas.map((p) => `<div class="pl">${p.n}/${p.de} · ${p.prorrogada ? `<span class="prorr" title="Prorrogada: vencimento original ${fmtD(p.vencOriginal)}${p.prorrogMotivo ? ' · ' + esc(p.prorrogMotivo) : ''}">${fmtD(p.venc)} 📅</span>` : fmtD(p.venc)} · ${brl(p.valor)} ${p.quitada ? '✅' : p.recebido ? '◐' : p.situacaoReceb === 'vencida' ? '⏰' : ''}${p.quitada ? '' : ` <button class="btn-prorr" type="button" data-prorr="${esc(n.id)}" data-dup="${esc(p.nDup)}" title="Prorrogar / alterar o vencimento desta parcela (boleto novo)">✏️ venc.</button>`}</div>`).join('')}</td>
        <td>${chip(R.situacaoReceb, corReceb[R.situacaoReceb])}</td>
        <td class="num">${R.recebido ? brl(R.recebido) : '—'}</td>
        <td class="num" title="Comissão potencial se a NF for 100% recebida (pela tabela)">${R.comEstimada != null ? brl(R.comEstimada) + (R.pctEstimado ? `<div class="small txt-war" title="Item(ns) sem percentual identificado estimado(s) a ${DB.config.faixaSemPercentual}%">sem % · est. ${DB.config.faixaSemPercentual}%</div>` : '') : '<span class="txt-err">sem %</span>'}</td>
        <td class="num">${R.comRec ? brl(R.comRec) : '—'}</td>
        <td>${chip(R.situacaoCom, corCom[R.situacaoCom])}</td>
        <td class="acoes"><button class="btn btn-o btn-sm" data-det="${esc(n.id)}">Detalhes</button> <button class="btn btn-d btn-sm" data-del="${esc(n.id)}" title="Excluir NF">🗑️</button></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="4">${L.length} NF(s)</td><td class="num">${brl(L.reduce((s, x) => s + x.n.valorTotal, 0))}</td><td></td><td></td><td></td><td class="num">${brl(t('recebido'))}</td><td class="num">${brl(t('comEstimada'))}</td><td class="num">${brl(t('comRec'))}</td><td colspan="2"></td></tr></tfoot></table>`;
    el.querySelectorAll('[data-det]').forEach((b) => (b.onclick = () => detalhes(b.dataset.det)));
    el.querySelectorAll('[data-prorr]').forEach((b) => (b.onclick = () => { const n = DB.notas.find((x) => x.id === b.dataset.prorr); if (n) prorrogar(n, b.dataset.dup, false); }));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => excluir(b.dataset.del)));
  }

  async function excluir(id) {
    const n = DB.notas.find((x) => x.id === id);
    if (!n) return;
    const rec = DB.recebimentos.filter((r) => r.notaId === id).length;
    if (!await confirmar(`Excluir a <b>NF ${esc(n.numero)}</b> de ${esc(n.cliente.nome)} (${brl(n.valorTotal)})?${rec ? `<br><br>⚠️ ${rec} recebimento(s) lançado(s) para ela também serão removidos.` : ''}<br><br>A exclusão fica registrada no histórico com os dados da nota.`, { titulo: 'Excluir nota fiscal', ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('nf_excluida', `NF ${n.numero} · ${n.cliente.nome}`, { nota: n, recebimentos: DB.recebimentos.filter((r) => r.notaId === id) });
    DB.notas = DB.notas.filter((x) => x.id !== id);
    DB.recebimentos = DB.recebimentos.filter((r) => r.notaId !== id);
    OL.DB.notas = DB.notas; OL.DB.recebimentos = DB.recebimentos;
    await OL.db.salvar('notas', 'recebimentos', 'auditoria');
    toast('Nota fiscal excluída.'); OL.app.render();
  }

  /* ===================== DETALHES DA NOTA ===================== */
  function detalhes(id) {
    const n = DB.notas.find((x) => x.id === id);
    if (!n) return;
    const R = OL.com.resumoNota(n);
    const corF = (it) => it.faixa == null ? 'err' : it.faixaOrigem === 'manual' ? 'war' : it.faixaOrigem === 'abaixo' ? 'inf' : 'pri';
    const d = modal(`<div class="m-h"><h3>NF ${esc(n.numero)} · ${esc(n.cliente.nome)}</h3><button class="x" data-fechar>×</button></div>
    <div class="m-b">
      ${(n.avisos || []).length ? `<div class="alert a-war">${n.avisos.map(esc).join('<br>')}</div>` : ''}
      <div class="info-grid nf-leve"><!-- detalhes em cartões leves (opção B, escolhida pelo usuário em 12/12/2026, no lugar da lista C) -->
        ${[
          ['Cliente', `<b>${esc(n.cliente.nome)}</b><small>${OL.fmtCNPJ(n.cliente.cnpj)} · ${esc(n.cliente.cidade)}/${esc(n.cliente.uf)}</small>`],
          ['Emitente', `${esc(n.emitente.nome || '—')}<small>${OL.fmtCNPJ(n.emitente.cnpj)}</small>`],
          ['Emissão', fmtD(n.emissao)], ['Pedido', esc(n.pedido || '—')],
          ['Produtos', brl(n.valorProdutos)], ['Série', esc(n.serie)],
          ['Frete', brl(n.frete)], ['Origem', `${esc({ XML: 'XML da NF-e', PDF: 'DANFE em PDF', MANUAL: 'Lançamento manual' }[n.origem] || n.origem || '—')}${n.arquivo && n.origem !== 'MANUAL' ? `<small class="nf-arq" title="${esc(n.arquivo)}">${esc(n.arquivo)}</small>` : ''}`],
          ['Descontos', brl(n.desconto)], ['Chave de acesso', `<span class="nf-chave">${esc((n.chave || '—').replace(/(\d{4})(?=\d)/g, '$1 '))}</span>`],
          ['Total da NF', `<b class="nf-total">${brl(n.valorTotal)}</b>`]
        ].map(([k, v]) => `<div${k === 'Cliente' || k === 'Chave de acesso' ? ' class="largo"' : ''}><span>${k}</span><div class="v">${v}</div></div>`).join('')}
      </div>
      <h4 class="mt">Itens e faixa de comissão</h4>
      ${!n.itens.length ? (R.calc.estimada ? `<div class="alert a-war">Comissão <b>estimada a ${R.calc.pctPadrao}%</b> sobre ${brl(R.calc.basePadrao)} = <b>${brl(R.calc.comPadrao)}</b> enquanto a NF não tiver itens.</div>` : '') + '<div class="alert a-war">Nota sem itens (importada de PDF/relatório/manual). Importe o XML para calcular a comissão por produto, ou defina um percentual manual abaixo.</div><button class="btn btn-o btn-sm" id="nfPctManual">Definir % manual para a NF inteira</button>' : `
      <div class="tbl-wrap"><table><thead><tr><th>#</th><th>Código</th><th>Descrição</th><th>Un</th><th class="num">Qtd</th><th class="num">Vl. unit.</th><th class="num">Vl. produtos</th><th class="num">Frete</th><th class="num">Base</th><th>Faixa</th><th class="num">Comissão (100%)</th><th></th></tr></thead><tbody>
      ${n.itens.map((it, i) => { const b = OL.com.baseItem(it); const p = OL.prod.produto(it.produtoCodigo || it.codigo); const difUn = p && p.embalagem && it.unidade && OL.norm(p.embalagem).slice(0, 2) !== OL.norm(it.unidade).slice(0, 2);
        return `<tr><td>${it.n}</td><td><b>${esc(it.codigo)}</b>${it.produtoCodigo && it.produtoCodigo !== normCod(it.codigo) ? `<div class="small muted">→ ${esc(it.produtoCodigo)}</div>` : ''}</td><td class="wrap">${esc(it.descricao)}${!it.produtoCodigo ? '<div class="txt-err small">Produto não localizado no cadastro</div>' : ''}${difUn ? `<div class="txt-war small">Unidade NF "${esc(it.unidade)}" × tabela "${esc(p.embalagem)}"</div>` : ''}</td>
        <td>${esc(it.unidade)}</td><td class="num">${numBR(it.qtd, it.qtd % 1 ? 3 : 0)}</td><td class="num">${numBR(it.vUnit, 4)}</td><td class="num">${brl(it.vProd)}</td><td class="num">${brl(it.frete)}</td><td class="num">${brl(b)}</td>
        <td>${chip(it.faixa != null ? it.faixa + '%' : 'sem %', corF(it), it.faixaMotivo)}<div class="small muted">${esc({ tabela: 'pela tabela', abaixo: 'abaixo da tabela', manual: 'manual', sem_produto: 'não cadastrado', sem_tabela: 'sem tabela', sem_preco: 'sem preço' }[it.faixaOrigem] || '')}</div></td>
        <td class="num">${it.faixa != null ? brl(b * it.faixa / 100) : DB.config.faixaSemPercentual != null ? `${brl(b * DB.config.faixaSemPercentual / 100)}<div class="small txt-war">estimado ${DB.config.faixaSemPercentual}%</div>` : '—'}</td><td><button class="btn btn-o btn-sm" data-ajustar="${i}">Ajustar</button></td></tr>`; }).join('')}
      </tbody><tfoot><tr><td colspan="8">Total</td><td class="num">${brl(R.calc.base)}</td><td>${R.calc.base ? OL.pct(R.calc.comissao / R.calc.base) : ''}</td><td class="num">${R.calc.completa ? brl(R.calc.comissao) : R.calc.estimada ? `${brl(R.calc.comissao)}<div class="small txt-war">inclui ${brl(R.calc.comPadrao)} estimado a ${R.calc.pctPadrao}%</div>` : '<span class="txt-err">incompleto</span>'}</td><td></td></tr></tfoot></table></div>
      <p class="small muted">Base de cálculo: valor dos produtos${DB.config.base.deduzirDesconto ? ' − descontos' : ''}${DB.config.base.frete ? ' + frete' : ' (frete fora)'}. Passe o mouse sobre a faixa para ver o motivo. Faixa calculada na importação com a tabela vigente na emissão e mantida como histórico.</p>
      <button class="btn btn-o btn-sm" id="nfRecalc">↻ Recalcular faixas pela tabela vigente na emissão</button>`}
      <!-- tabela de parcelas retirada: tudo fica em "Quando a comissão entra", com o botão + Recebimento (pedido do usuário 12/12/2026) -->
      ${R.extras.length ? `<div class="alert a-err">O relatório oficial cita parcela(s) que não existem nesta NF: ${R.extras.map((l) => esc(l.nf + '-' + l.parcela)).join(', ')}.</div>` : ''}
      ${window.AvisoFaturado ? `<h4 class="mt">📅 Quando a comissão entra</h4>
      <div class="alert a-inf small">Regra de rateio: <b>${DB.config.rateio === 'quitacao' ? 'comissão só na quitação da parcela' : 'proporcional ao valor recebido'}</b>${DB.config.regraConfirmada ? '' : ' · <b>a confirmar com a Olimed</b>'}. A comissão reconhecida vem do relatório oficial e nunca é alterada pelo sistema.</div>
      ${window.AvisoFaturado.html(optsAviso([n], true))}` : ''}
      ${recebimentosManuais(n)}
    </div><div class="m-f"><button class="btn btn-p" data-fechar>Fechar</button></div>`, { largura: 'g' });
    d.querySelectorAll('[data-ajustar]').forEach((b) => (b.onclick = () => ajustarItem(n, +b.dataset.ajustar)));
    d.querySelectorAll('[data-receber]').forEach((b) => (b.onclick = () => registrarRecebimento(n, b.dataset.receber)));
    d.querySelectorAll('[data-prorrogar]').forEach((b) => (b.onclick = () => prorrogar(n, b.dataset.prorrogar, true)));
    d.querySelectorAll('[data-del-rec]').forEach((b) => (b.onclick = () => excluirRecebimento(n, b.dataset.delRec)));
    const rc = $('#nfRecalc', d);
    if (rc) rc.onclick = async () => {
      if (!await confirmar('Recalcular as faixas de todos os itens pela tabela vigente na data de emissão? Ajustes manuais são mantidos. A alteração fica registrada no histórico.', { titulo: 'Recalcular faixas' })) return;
      const antes = n.itens.map((i) => ({ codigo: i.codigo, faixa: i.faixa }));
      n.itens.forEach((i) => { if (i.faixaManual == null) { i.faixa = null; } });
      aplicarFaixas(n, true);
      OL.db.auditar('faixas_recalculadas', `NF ${n.numero}`, antes);
      await OL.db.salvar('notas', 'auditoria'); toast('✓ Faixas recalculadas'); detalhes(n.id); OL.app.render();
    };
    const pm = $('#nfPctManual', d);
    if (pm) pm.onclick = () => pctManualNota(n);
  }

  /* ===================== PRORROGAÇÃO DO VENCIMENTO (12/12/2026) =====================
     Boleto com nova data: mercadoria extraviada, refaturada ou cliente pediu prorrogação.
     Muda só a DATA de vencimento da parcela (o valor do título não muda). Fica o histórico
     de cada alteração e é possível desfazer a última. */
  const MOTIVOS_PRORR = ['Cliente pediu prorrogação', 'Mercadoria extraviada', 'Mercadoria refaturada', 'Outro'];
  function prorrogar(n, nDup, reabrirDetalhes) {
    const p = n.parcelas.find((x) => x.nDup === nDup);
    const R = OL.com.resumoNota(n).parcelas.find((x) => x.nDup === nDup);
    if (!p || !R) return;
    const hist = (p.prorrog || []).map((h, i) => `<tr><td>${i + 1}ª</td><td>${fmtD(h.venc)}</td><td>${esc(h.motivo || '')}${h.obs ? `<div class="small muted">${esc(h.obs)}</div>` : ''}</td><td class="small muted">${OL.fmtDH(h.em)}</td></tr>`).join('');
    const d = modal(`<div class="m-h"><h3>📅 Vencimento · NF ${esc(n.numero)} parcela ${R.n}/${R.de}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b">
        <p class="muted">Vencimento original (da nota): <b>${fmtD(p.venc)}</b> · ${brl(p.valor)}${R.prorrogada ? ` &nbsp;→&nbsp; atual: <b>${fmtD(R.venc)}</b>` : ''}</p>
        <div class="alert a-inf small">Use quando chegar <b>boleto com nova data</b>: mercadoria extraviada, refaturada ou o cliente pediu prorrogação. A parcela passa a vencer na nova data, e a previsão de quando a comissão entra acompanha essa data (pago no próximo dia útil). O valor do título não muda.</div>
        <div class="form-grid2">
          <div class="field"><label>Nova data de vencimento (do boleto) *</label><input id="pvVenc" type="date" value="${R.venc}"></div>
          <div class="field"><label>Motivo *</label><select id="pvMot">${MOTIVOS_PRORR.map((m) => `<option>${m}</option>`).join('')}</select></div>
          <div class="field" style="grid-column:1/-1"><label>Observação</label><input id="pvObs" placeholder="ex.: boleto reemitido pela Olimed em 12/12 · e-mail do cliente"></div>
        </div>
        ${hist ? `<h4 class="mt">Histórico de alterações do vencimento</h4><div class="tbl-wrap"><table><thead><tr><th></th><th>Vencimento</th><th>Motivo</th><th>Lançado em</th></tr></thead><tbody>${hist}</tbody></table></div>` : ''}
      </div>
      <div class="m-f">${R.prorrogada ? '<button class="btn btn-d" id="pvDesfaz" type="button" title="Volta para a alteração anterior (ou para o vencimento original)">↩ Desfazer a última</button>' : ''}<span class="spacer"></span><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="pvSalvar">💾 Salvar nova data</button></div>`, { largura: 'm' });
    const depois = () => { if (reabrirDetalhes) detalhes(n.id); OL.app.render(); };
    $('#pvSalvar', d).onclick = async () => {
      const venc = $('#pvVenc', d).value, motivo = $('#pvMot', d).value, obs = $('#pvObs', d).value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) return toast('Informe a nova data de vencimento.', 'erro');
      if (venc === R.venc) return toast('Essa já é a data de vencimento atual.', 'aviso');
      if (venc < p.venc && !await confirmar(`A nova data (${fmtD(venc)}) é <b>anterior</b> ao vencimento original (${fmtD(p.venc)}). Salvar mesmo assim?`, { titulo: 'Data antes do original' })) return;
      const reg = { id: OL.uid('pv'), venc, motivo, obs, em: OL.agoraISO() };
      (p.prorrog = p.prorrog || []).push(reg);
      OL.db.auditar('parcela_prorrogada', `NF ${n.numero} parcela ${nDup} · de ${fmtD(R.venc)} para ${fmtD(venc)} · ${motivo}`, reg);
      await OL.db.salvar('notas', 'auditoria');
      d.close?.(); d.remove?.();
      toast('✓ Nova data de vencimento salva'); depois();
    };
    const bd = $('#pvDesfaz', d);
    if (bd) bd.onclick = async () => {
      const u = p.prorrog[p.prorrog.length - 1];
      if (!await confirmar(`Desfazer a alteração para <b>${fmtD(u.venc)}</b>? A parcela volta para ${p.prorrog.length > 1 ? 'a data anterior' : 'o vencimento original (' + fmtD(p.venc) + ')'}. Fica registrado no histórico de auditoria.`, { titulo: 'Desfazer alteração do vencimento', ok: 'Desfazer', perigo: true })) return;
      p.prorrog.pop(); if (!p.prorrog.length) delete p.prorrog;
      OL.db.auditar('prorrogacao_desfeita', `NF ${n.numero} parcela ${nDup} · ${fmtD(u.venc)}`, u);
      await OL.db.salvar('notas', 'auditoria');
      d.close?.(); d.remove?.();
      toast('Alteração desfeita.'); depois();
    };
  }

  function recebimentosManuais(n) {
    const L = DB.recebimentos.filter((r) => r.notaId === n.id).sort((a, b) => a.data.localeCompare(b.data));
    if (!L.length) return '<p class="small muted mt-s">Nenhum recebimento lançado manualmente. Use "+ Recebimento" quando o cliente pagar uma parcela; o relatório oficial da Olimed, quando importado, prevalece.</p>';
    return `<h4 class="mt">Recebimentos lançados manualmente</h4><table><thead><tr><th>Parcela</th><th>Data</th><th class="num">Valor</th><th>Observação</th><th>Lançado em</th><th></th></tr></thead><tbody>
      ${L.map((r) => `<tr><td>${esc(r.parcela)}</td><td>${fmtD(r.data)}</td><td class="num">${brl(r.valor)}</td><td>${esc(r.obs || '')}</td><td class="small muted">${OL.fmtDH(r.criadoEm)}</td><td><button class="btn btn-d btn-sm" data-del-rec="${esc(r.id)}">🗑️</button></td></tr>`).join('')}</tbody></table>`;
  }

  function registrarRecebimento(n, nDup) {
    const p = n.parcelas.find((x) => x.nDup === nDup);
    const R = OL.com.resumoNota(n).parcelas.find((x) => x.nDup === nDup);
    const saldo = r2(p.valor - (R ? R.recebManual : 0));
    const d = modal(`<div class="m-h"><h3>Recebimento · NF ${esc(n.numero)} parcela ${esc(nDup)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b"><p class="muted">Valor do título: <b>${brl(p.valor)}</b> · vencimento ${fmtD(p.venc)}</p>
        <div class="form-grid2"><div class="field"><label>Data do recebimento *</label><input id="rData" type="date" value="${OL.hoje()}"></div>
        <div class="field"><label>Valor recebido (R$) *</label><input id="rValor" inputmode="decimal" value="${numBR(Math.max(saldo, 0))}"></div>
        <div class="field" style="grid-column:1/-1"><label>Observação</label><input id="rObs" placeholder="ex.: confirmado pelo cliente / extrato"></div></div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="rSalvar">💾 Salvar recebimento</button></div>`, { largura: 's' });
    $('#rSalvar', d).onclick = async () => {
      const data = $('#rData', d).value, valor = r2(OL.parseNum($('#rValor', d).value));
      if (!data || !(valor > 0)) return toast('Informe data e valor maior que zero.', 'erro');
      if (valor > saldo + 0.01 && !await confirmar(`O valor (${brl(valor)}) é maior que o saldo da parcela (${brl(saldo)}). Salvar mesmo assim?`, { titulo: 'Valor acima do saldo' })) return;
      DB.recebimentos.push({ id: OL.uid('rec'), notaId: n.id, nf: n.numero, parcela: nDup, data, valor, obs: $('#rObs', d).value.trim(), criadoEm: OL.agoraISO() });
      OL.db.auditar('recebimento_lancado', `NF ${n.numero} parcela ${nDup} · ${brl(valor)} em ${fmtD(data)}`);
      await OL.db.salvar('recebimentos', 'auditoria');
      toast('✓ Recebimento salvo'); detalhes(n.id); OL.app.render();
    };
  }
  async function excluirRecebimento(n, id) {
    const r = DB.recebimentos.find((x) => x.id === id);
    if (!r || !await confirmar(`Excluir o recebimento de ${brl(r.valor)} em ${fmtD(r.data)}?`, { titulo: 'Excluir recebimento', ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('recebimento_excluido', `NF ${n.numero} parcela ${r.parcela} · ${brl(r.valor)}`, r);
    const i = DB.recebimentos.indexOf(r); DB.recebimentos.splice(i, 1);
    await OL.db.salvar('recebimentos', 'auditoria'); detalhes(n.id); OL.app.render();
  }

  /** Associação manual de produto ou faixa a um item. */
  function ajustarItem(n, i) {
    const it = n.itens[i];
    const d = modal(`<div class="m-h"><h3>Ajustar item ${it.n} · ${esc(it.codigo)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b"><p class="small">${esc(it.descricao)} · ${numBR(it.qtd, 0)} ${esc(it.unidade)} × ${numBR(it.vUnit, 4)}</p>
      <p class="small muted">Situação atual: ${esc(it.faixaMotivo || '')}</p>
      <div class="form-grid2">
        <div class="field" style="grid-column:1/-1"><label>Associar a um produto do cadastro (código)</label><input id="aProd" list="dlProdutos" value="${esc(it.produtoManual ? it.produtoCodigo : '')}" placeholder="digite código ou descrição"></div>
        <div class="field"><label>Faixa de comissão</label><select id="aFaixa"><option value="">Automática (pela tabela)</option>${DB.config.faixasPermitidas.map((f) => `<option value="${f}" ${it.faixaManual === f ? 'selected' : ''}>${f}% (manual)</option>`).join('')}</select></div>
        <div class="field"><label>Motivo (obrigatório para faixa manual)</label><input id="aMot" value="${esc(it.faixaManualMotivo || '')}"></div>
      </div><datalist id="dlProdutos">${DB.produtos.map((p) => `<option value="${esc(p.codigo)}">${esc(p.descricao)}</option>`).join('')}</datalist></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="aSalvar">💾 Salvar ajuste</button></div>`, { largura: 'm' });
    $('#aSalvar', d).onclick = async () => {
      const cod = normCod($('#aProd', d).value.split(' ')[0]);
      const fx = $('#aFaixa', d).value, mot = $('#aMot', d).value.trim();
      if (cod && !OL.prod.produto(cod)) return toast('Código não encontrado no cadastro de produtos.', 'erro');
      if (fx && !mot) return toast('Informe o motivo da faixa manual.', 'erro');
      const antes = { produtoCodigo: it.produtoCodigo, faixa: it.faixa, faixaOrigem: it.faixaOrigem };
      it.produtoManual = !!cod; it.produtoCodigo = cod || (OL.prod.produto(it.codigo) ? normCod(it.codigo) : null);
      it.faixaManual = fx ? +fx : null; it.faixaManualMotivo = fx ? mot : '';
      const f = OL.com.definirFaixa(it, n.emissao);
      Object.assign(it, { faixa: f.faixa, faixaOrigem: f.origem, faixaMotivo: f.motivo, tabelaId: f.tabelaId || null, precoRef: f.precoRef ?? null, avaliadoEm: OL.agoraISO() });
      OL.db.auditar('item_ajustado', `NF ${n.numero} item ${it.n} (${it.codigo}) → produto ${it.produtoCodigo || '—'}, faixa ${it.faixa ?? '—'}%${mot ? ' · ' + mot : ''}`, antes);
      await OL.db.salvar('notas', 'auditoria');
      d.close(); toast('✓ Item ajustado'); detalhes(n.id); OL.app.render();
    };
  }

  /** NF sem itens: define percentual manual sobre o valor (cria item único). */
  function pctManualNota(n) {
    const d = modal(`<div class="m-h"><h3>% manual · NF ${esc(n.numero)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b"><div class="form-grid2"><div class="field"><label>Faixa</label><select id="pmF">${DB.config.faixasPermitidas.map((f) => `<option value="${f}">${f}%</option>`).join('')}</select></div>
      <div class="field"><label>Base (R$) – valor dos produtos</label><input id="pmB" inputmode="decimal" value="${numBR(n.valorProdutos || n.valorTotal)}"></div>
      <div class="field" style="grid-column:1/-1"><label>Motivo *</label><input id="pmM" placeholder="ex.: percentual informado pela Olimed"></div></div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="pmS">💾 Salvar</button></div>`, { largura: 's' });
    $('#pmS', d).onclick = async () => {
      const mot = $('#pmM', d).value.trim(), base = r2(OL.parseNum($('#pmB', d).value));
      if (!mot || !(base > 0)) return toast('Informe base e motivo.', 'erro');
      n.itens = [{ n: 1, codigo: 'MANUAL', descricao: 'Lançamento manual (NF sem itens)', unidade: '', qtd: 1, vUnit: base, vProd: base, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, st: 0, produtoCodigo: null, faixaManual: +$('#pmF', d).value, faixaManualMotivo: mot }];
      const f = OL.com.definirFaixa(n.itens[0], n.emissao);
      Object.assign(n.itens[0], { faixa: f.faixa, faixaOrigem: f.origem, faixaMotivo: f.motivo });
      OL.db.auditar('nf_pct_manual', `NF ${n.numero} · ${f.faixa}% sobre ${brl(base)} · ${mot}`);
      await OL.db.salvar('notas', 'auditoria'); d.close(); detalhes(n.id); OL.app.render();
    };
  }

  /* ===================== LANÇAMENTO MANUAL ===================== */
  async function lancarManual() {
    const g = (id) => $('#' + id).value.trim();
    const numero = normNF(g('mNum')), nome = g('mCli'), emissao = g('mEmis'), valor = r2(OL.parseNum(g('mVal')));
    if (!numero || !nome || !emissao || !(valor > 0)) return toast('Preencha número, cliente, emissão e valor.', 'erro');
    const prazos = (g('mPrazos') || '30').split(/[\/\s,;-]+/).map((x) => parseInt(x, 10)).filter((x) => x >= 0);
    const vp = r2(valor / prazos.length);
    const parcelas = prazos.map((d, i) => ({ nDup: String(i + 1).padStart(3, '0'), venc: OL.addDias(emissao, d), valor: i === prazos.length - 1 ? r2(valor - vp * (prazos.length - 1)) : vp }));
    const nota = { id: OL.uid('nfm'), chave: '', numero, serie: g('mSerie') || '1', emissao, emitente: { cnpj: '03033589000112', nome: 'OLIMED MATERIAL HOSPITALAR S.A.', fantasia: '' },
      cliente: { cnpj: soDigitos(g('mCnpj')), nome, fantasia: '', cidade: '', uf: '', fone: '', email: '' }, pedido: g('mPed'), itens: [], parcelas,
      valorProdutos: valor, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, st: 0, valorTotal: valor, origem: 'MANUAL', arquivo: 'Lançamento manual', importadoEm: OL.agoraISO(), avisos: ['Lançada manualmente: sem itens. Importe o XML ou defina % manual.'] };
    const r = gravarNota(nota);
    if (r.status !== 'nova') return toast(r.msg, 'erro', 6000);
    await OL.db.salvar('notas', 'clientes', 'auditoria');
    ['mNum', 'mCli', 'mVal', 'mPed', 'mCnpj', 'mPrazos'].forEach((i) => ($('#' + i).value = ''));
    toast('✓ NF ' + numero + ' lançada'); OL.app.render();
    avisoFaturado([nota]);
  }

  function init() {
    OL.ligarDrop($('#dropNF'), enfileirar, '.xml,.pdf');
    $('#nfBusca').addEventListener('input', (e) => { filtro.q = e.target.value; render(); });
    $('#nfFReceb').addEventListener('change', (e) => { filtro.receb = e.target.value; render(); });
    $('#nfFCom').addEventListener('change', (e) => { filtro.com = e.target.value; render(); });
    $('#nfFIni').addEventListener('change', (e) => { filtro.ini = e.target.value; render(); });
    $('#nfFFim').addEventListener('change', (e) => { filtro.fim = e.target.value; render(); });
    $('#mSalvar').onclick = lancarManual;
  }

  OL.notas = { init, render, lerXML, lerDANFE, linhasPDF, gravarNota, enfileirar, detalhes, aplicarFaixas, reavaliarItensSemFaixa, atualizarCliente, corReceb, corCom };
})(window.OL);
