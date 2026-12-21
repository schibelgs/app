/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · notas.js
   Notas fiscais: importação de XML de NF-e (um ou vários), proteção
   contra duplicidade (chave de acesso), bloqueio de NFs de outras
   empresas, lista, detalhes e pagamentos dos clientes por parcela.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, numBR, fmtD, normNF, r2, toast, confirmar, modal, $, chip, vazio, soDigitos } = OL;

  /* ===================== LEITURA DO XML ===================== */
  const tag = (el, nome) => { if (!el) return ''; const n = el.getElementsByTagNameNS('*', nome)[0]; return n ? n.textContent.trim() : ''; };
  const num = (el, nome) => parseFloat(tag(el, nome)) || 0;
  const filho = (el, nome) => (el ? el.getElementsByTagNameNS('*', nome)[0] || null : null);

  /** Pedido: xPed do item ou "NP 052459" / "Pedido 123" nas informações complementares. */
  function extrairPedido(doc, infCpl) {
    const xp = [...doc.getElementsByTagNameNS('*', 'xPed')].map((x) => x.textContent.trim()).find(Boolean);
    if (xp) return xp;
    const m = infCpl.match(/\bNP\s*[:#-]?\s*(\d+)/i) || infCpl.match(/Pedido\s*(?:n[ºo°.]*)?\s*[:#-]?\s*([A-Za-z0-9\/.\-]+)/i);
    return m ? m[1].replace(/[.\-]+$/, '') : '';
  }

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
      cidade: tag(enderDest, 'xMun'), uf: tag(enderDest, 'UF'), fone: tag(enderDest, 'fone'), email: tag(dest, 'email')
    };
    if (!cliente.nome) avisos.push('Destinatário sem razão social.');
    const itens = [...inf.getElementsByTagNameNS('*', 'det')].map((det) => {
      const p = filho(det, 'prod'), imp = filho(det, 'imposto');
      return { n: +det.getAttribute('nItem') || 0, codigo: tag(p, 'cProd'), descricao: tag(p, 'xProd'), cfop: tag(p, 'CFOP'), unidade: tag(p, 'uCom'),
        qtd: num(p, 'qCom'), vUnit: num(p, 'vUnCom'), vProd: num(p, 'vProd'), frete: num(p, 'vFrete'), desconto: num(p, 'vDesc'), ipi: num(filho(imp, 'IPI'), 'vIPI'), lote: tag(p, 'nLote') };
    });
    if (!itens.length) throw new Error('A NF não possui itens.');
    const cobr = filho(inf, 'cobr');
    let parcelas = [...(cobr ? cobr.getElementsByTagNameNS('*', 'dup') : [])].map((d) => ({ nDup: tag(d, 'nDup'), venc: tag(d, 'dVenc'), valor: num(d, 'vDup') }));
    const vNF = num(tot, 'vNF');
    if (!parcelas.length) { parcelas = [{ nDup: '001', venc: emissao, valor: vNF }]; avisos.push('XML sem duplicatas: considerada parcela única com vencimento na emissão (conferir).'); }
    const soma = r2(parcelas.reduce((s, p) => s + p.valor, 0));
    if (Math.abs(soma - vNF) > 0.05) avisos.push(`Soma das parcelas (${brl(soma)}) diferente do total da NF (${brl(vNF)}).`);
    const infCpl = tag(filho(inf, 'infAdic'), 'infCpl');
    return {
      nota: {
        id: 'nf_' + chave, chave, numero, serie: tag(ide, 'serie') || '1', natOp: tag(ide, 'natOp'), finNFe, tpNF, emissao,
        emitente: { cnpj: tag(emit, 'CNPJ'), nome: tag(emit, 'xNome') }, cliente, pedido: extrairPedido(doc, infCpl), itens, parcelas,
        valorProdutos: num(tot, 'vProd'), frete: num(tot, 'vFrete'), desconto: num(tot, 'vDesc'), ipi: num(tot, 'vIPI'), st: num(tot, 'vST'), outras: num(tot, 'vOutro'), valorTotal: vNF,
        infCpl: infCpl.slice(0, 500), origem: 'XML', arquivo, importadoEm: OL.agoraISO(), avisos
      },
      avisos
    };
  }

  const ehInjex = (cnpj) => (DB.config.cnpjRaizInjex || ['59309302']).includes(soDigitos(cnpj).slice(0, 8));

  function atualizarCliente(c) {
    const cnpj = soDigitos(c.cnpj);
    if (!cnpj) return;
    let x = DB.clientes.find((k) => k.cnpj === cnpj);
    if (!x) { x = { cnpj }; DB.clientes.push(x); }
    Object.assign(x, { razao: c.nome, fantasia: c.fantasia, cidade: c.cidade, uf: c.uf, fone: c.fone, email: c.email, atualizadoEm: OL.agoraISO() });
  }

  function gravarNota(nota) {
    if (nota.emitente.cnpj && !ehInjex(nota.emitente.cnpj)) return { status: 'recusada', msg: `Emitente ${nota.emitente.nome || OL.fmtCNPJ(nota.emitente.cnpj)} não é a Injex. Esta NF pertence a outra representada.` };
    const existente = DB.notas.find((n) => n.chave === nota.chave) || DB.notas.find((n) => normNF(n.numero) === normNF(nota.numero) && String(n.serie) === String(nota.serie));
    if (existente) return { status: 'duplicada', msg: `NF ${nota.numero} já cadastrada em ${OL.fmtDH(existente.importadoEm)}. Importação ignorada.` };
    DB.notas.push(nota);
    atualizarCliente(nota.cliente);
    OL.db.auditar('nf_importada', `NF ${nota.numero} · ${nota.cliente.nome} · ${brl(nota.valorTotal)}`);
    return { status: 'nova', msg: 'Importada', nota };
  }

  /* ===================== FILA DE IMPORTAÇÃO ===================== */
  let FILA = [], PROCESSANDO = false;
  function enfileirar(files) {
    if (!PROCESSANDO && FILA.every((x) => x.status !== 'fila')) FILA = [];
    for (const f of files) {
      const ok = /\.xml$/i.test(f.name);
      FILA.push({ file: f, nome: f.name, status: ok ? 'fila' : 'erro', erro: ok ? '' : 'Formato não suportado (envie o .xml da NF-e)' });
    }
    desenharFila();
    if (!PROCESSANDO) processar();
  }
  async function processar() {
    PROCESSANDO = true;
    let it;
    while ((it = FILA.find((x) => x.status === 'fila'))) {
      it.status = 'lendo'; desenharFila();
      await new Promise((r) => setTimeout(r, 20));
      try {
        const lido = lerXML(await it.file.text(), it.nome);
        const r = gravarNota(lido.nota);
        it.status = r.status; it.msg = r.msg; it.nota = r.nota || lido.nota; it.avisos = lido.avisos;
        if (r.status === 'nova') await OL.db.salvar('notas', 'clientes', 'auditoria');
      } catch (e) { console.error(e); it.status = 'erro'; it.erro = e.message || String(e); }
      desenharFila();
    }
    PROCESSANDO = false;
    desenharFila();
    const c = (s) => FILA.filter((x) => x.status === s).length;
    toast(`Importação concluída: ${c('nova')} nova(s), ${c('duplicada')} duplicada(s), ${c('recusada') + c('erro')} com erro.`, c('erro') + c('recusada') ? 'aviso' : 'ok', 6000);
    OL.app.render();
    avisoFaturado(FILA.filter((x) => x.status === 'nova' && x.nota).map((x) => x.nota));
  }
  /* AVISO DO PEDIDO FATURADO (pedido do usuário 12/12/2026): vencimento, comissão e mês em que ela entra, cliente pagando em dia */
  function avisoFaturado(notas) {
    if (!window.AvisoFaturado || !notas.length) return;
    window.AvisoFaturado.mostrar(optsAviso(notas));
  }
  /* opções do aviso: usadas no aviso que abre ao importar e no quadro fixo dos detalhes da NF (12/12/2026) */
  function optsAviso(notas, comAcoes) {
    const c = DB.config;
    return {
      representada: 'Injex', cor: '#0f5c8c', regra: { tipo: 'mes', mesPag: c.mesPag ?? 1, diaPag: c.diaPag },
      regraTxt: `${OL.numBR(c.percentual)}% sobre ${OL.com.ROTULO_BASE[c.base] || 'total da nota'}; o que o cliente paga de 1 ao fim do mês é pago${c.diaPag ? ' no dia ' + c.diaPag + ' do' : ' no'} mês seguinte.`,
      notas: notas.map((n) => { const R = OL.com.resumoNota(n); return { numero: n.numero, cliente: n.cliente.fantasia || n.cliente.nome, emissao: n.emissao, total: n.valorTotal, pctTxt: `${OL.numBR(R.pct)}% sobre ${brl(R.base)}`, parcelas: R.parcelas.map((p) => ({ n: `${p.n}/${p.de}`, venc: p.venc, valor: p.valor, com: p.comPrev, pagoEm: p.quitada ? p.dataReceb : '',
        acao: comAcoes ? acoesParcela(p) : '',
        receb: !p.quitada && p.atraso ? Object.assign(window.AvisoFaturado.recebimento(OL.hoje(), { tipo: 'mes', mesPag: c.mesPag ?? 1, diaPag: c.diaPag }), { ciclo: 'cliente em atraso: se pagar este mês' }) : null })) }; })
    };
  }
  /** Botões e pagamentos lançados de uma parcela, para a coluna de ações do bloco "Quando a comissão entra". */
  function acoesParcela(p) {
    const bt = p.quitada ? '' : `<div class="row" style="gap:4px;flex-wrap:wrap"><button class="btn btn-p btn-sm" data-pagou="${esc(p.nDup)}">💰 Cliente pagou</button><button class="btn btn-o btn-sm" data-atraso="${esc(p.nDup)}">${p.atraso ? '↩ Tirar atraso' : '⛔ Em atraso'}</button><button class="btn btn-o btn-sm" data-prorrog="${esc(p.nDup)}" title="O cliente pediu prorrogação: nova data e valor do título (digitar ou ler o boleto em PDF)">📅 Prorrogar</button></div>`;
    const pr = p.prorrogada ? `<div class="small txt-war">📅 prorrogado · era ${fmtD(p.vencOriginal)}${Math.abs(p.valor - p.valorOriginal) > 0.009 ? ' · ' + brl(p.valorOriginal) : ''}</div>` : '';
    const recs = (p.recs || []).length ? `<div class="small">${p.recs.map((r) => `pago ${brl(r.valor)} em ${fmtD(r.data)} <button class="btn btn-d btn-sm" data-del-rec="${esc(r.id)}" title="Excluir este pagamento">🗑️</button>`).join('<br>')}</div>` : '';
    return bt + pr + recs;
  }
  function desenharFila() {
    const el = $('#nfFila');
    if (!el) return;
    if (!FILA.length) { el.innerHTML = ''; return; }
    const fim = FILA.filter((x) => !['fila', 'lendo'].includes(x.status)).length;
    const cor = { nova: 'suc', duplicada: 'war', recusada: 'err', erro: 'err', fila: 'neu', lendo: 'pri' };
    const rot = { nova: '✓ Importada', duplicada: '⚠ Duplicada', recusada: '⛔ Recusada', erro: '✖ Erro', fila: 'Na fila', lendo: 'Lendo…' };
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>${PROCESSANDO ? `⏳ Importando ${fim} de ${FILA.length}…` : `Resultado da importação (${FILA.length} arquivo(s))`}</h3></div>
      ${PROCESSANDO ? '' : '<button class="btn btn-o btn-sm" id="nfFilaFechar">Fechar</button>'}</div>
      <div class="card-b"><div class="bar-prog"><i style="width:${Math.round(fim / FILA.length * 100)}%"></i></div>
      ${FILA.map((x) => `<div class="batch-item bi-${cor[x.status]}">${chip(rot[x.status], cor[x.status])}
        ${x.nota ? `<b>NF ${esc(x.nota.numero)}</b><span>${esc(x.nota.cliente.nome)}</span><span class="muted small">${x.nota.parcelas.length} parcela(s) · pedido ${esc(x.nota.pedido || '—')}</span><span class="spacer"></span><b>${brl(x.nota.valorTotal)}</b>` : `<b>${esc(x.nome)}</b>`}
        ${x.erro || (x.status !== 'nova' && x.msg) ? `<div class="w100 small ${x.status === 'erro' || x.status === 'recusada' ? 'txt-err' : 'muted'}">${esc(x.erro || x.msg)}</div>` : ''}
        ${(x.avisos || []).length ? `<div class="w100 small txt-war">${x.avisos.map(esc).join(' · ')}</div>` : ''}
      </div>`).join('')}</div></div>`;
    const b = $('#nfFilaFechar'); if (b) b.onclick = () => { FILA = []; desenharFila(); };
  }

  /* ===================== LISTA ===================== */
  let filtro = { q: '', sit: '', ini: '', fim: '' };
  const corSit = { 'paga pelo cliente': 'suc', 'paga em parte': 'inf', 'a vencer': 'neu', 'vencida': 'war', 'em atraso': 'err' };
  /** Pelo NÚMERO da NF, do maior (mais nova) para o menor. */
  const maisNovaPrimeiro = (a, b) => ((parseInt(normNF(b.n.numero), 10) || 0) - (parseInt(normNF(a.n.numero), 10) || 0)) || b.n.emissao.localeCompare(a.n.emissao);
  const iconeParc = (p) => p.quitada ? '✅' : p.recebido ? '◐' : p.situacao === 'em atraso' ? '⛔' : p.situacao === 'vencida' ? '⏰' : '';

  function render() {
    const el = $('#nfLista');
    if (!el) return;
    if (!DB.notas.length) { el.innerHTML = vazio('🧾', 'Nenhuma nota fiscal importada. Arraste os arquivos XML acima.'); return; }
    const todas = DB.notas.map((n) => ({ n, R: OL.com.resumoNota(n) }));
    const L = BUSCA.registros(todas.filter(({ n, R }) => (!filtro.sit || R.situacao === filtro.sit) && (!filtro.ini || n.emissao >= filtro.ini) && (!filtro.fim || n.emissao <= filtro.fim)),
      filtro.q, ({ n }) => [normNF(n.numero), n.cliente.nome, n.cliente.fantasia, n.cliente.cnpj, n.pedido].join(' '), { campo: 'nfBusca', base: todas })
      .sort(maisNovaPrimeiro);
    if (!L.length) { el.innerHTML = vazio('🔎', 'Nenhuma nota com esses filtros.'); return; }
    const t = (k) => r2(L.reduce((s, x) => s + (x.R[k] || 0), 0));
    el.innerHTML = `<table><thead><tr><th>NF</th><th>Cliente</th><th>Emissão</th><th>Pedido</th><th class="num">Total da NF</th><th>Parcelas / vencimentos</th><th>Pagamento do cliente</th><th class="num">Pago pelo cliente</th><th class="num">Base</th><th class="num">Comissão</th><th></th></tr></thead><tbody>
      ${L.map(({ n, R }) => `<tr>
        <td><b>${esc(n.numero)}</b></td>
        <td class="wrap"><b>${esc(n.cliente.fantasia || n.cliente.nome)}</b><div class="muted small">${esc(n.cliente.cidade)}${n.cliente.uf ? '/' + esc(n.cliente.uf) : ''}</div></td>
        <td>${fmtD(n.emissao)}</td><td>${esc(n.pedido || '—')}</td>
        <td class="num">${brl(n.valorTotal)}</td>
        <td class="small linhas">${R.parcelas.map((p) => `<div${p.prorrogada ? ` title="prorrogado: era ${fmtD(p.vencOriginal)} · ${brl(p.valorOriginal)}"` : ''}>${p.n}/${p.de} · ${fmtD(p.venc)}${p.prorrogada ? ' 📅' : ''} · ${brl(p.valor)} ${iconeParc(p)}</div>`).join('')}</td>
        <td>${chip(R.situacao, corSit[R.situacao])}</td>
        <td class="num">${R.recebido ? brl(R.recebido) : '—'}</td>
        <td class="num">${brl(R.base)}</td>
        <td class="num"><b>${brl(R.comNF)}</b><div class="small muted">${OL.numBR(R.pct)}%</div></td>
        <td class="acoes"><button class="btn btn-o btn-sm" data-det="${esc(n.id)}">Detalhes</button> <button class="btn btn-d btn-sm" data-del="${esc(n.id)}" title="Excluir NF">🗑️</button></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="4">${L.length} NF(s)</td><td class="num">${brl(L.reduce((s, x) => s + x.n.valorTotal, 0))}</td><td></td><td></td><td class="num">${brl(t('recebido'))}</td><td class="num">${brl(t('base'))}</td><td class="num">${brl(t('comNF'))}</td><td></td></tr></tfoot></table>
      <p class="small muted pad">✅ paga pelo cliente · ◐ paga em parte · ⏰ vencida sem pagamento lançado · ⛔ cliente em atraso · 📅 título prorrogado. Abra os detalhes para lançar o pagamento de cada parcela.</p>`;
    el.querySelectorAll('[data-det]').forEach((b) => (b.onclick = () => detalhes(b.dataset.det)));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => excluir(b.dataset.del)));
  }

  async function excluir(id) {
    const n = DB.notas.find((x) => x.id === id);
    if (!n) return;
    const rec = DB.recebimentos.filter((r) => r.notaId === id).length;
    if (!await confirmar(`Excluir a <b>NF ${esc(n.numero)}</b> de ${esc(n.cliente.nome)} (${brl(n.valorTotal)})?${rec ? `<br><br>⚠️ ${rec} pagamento(s) lançado(s) para ela também serão removidos.` : ''}<br><br>A exclusão fica registrada no histórico com os dados da nota.`, { titulo: 'Excluir nota fiscal', ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('nf_excluida', `NF ${n.numero} · ${n.cliente.nome}`, { nota: n, recebimentos: DB.recebimentos.filter((r) => r.notaId === id) });
    DB.notas = DB.notas.filter((x) => x.id !== id);
    DB.recebimentos = DB.recebimentos.filter((r) => r.notaId !== id);
    OL.DB.notas = DB.notas; OL.DB.recebimentos = DB.recebimentos;
    await OL.db.salvar('notas', 'recebimentos', 'auditoria');
    toast('Nota fiscal excluída.'); OL.app.render();
  }

  /* ===================== DETALHES ===================== */
  function detalhes(id) {
    const n = DB.notas.find((x) => x.id === id);
    if (!n) return;
    const R = OL.com.resumoNota(n);
    const d = modal(`<div class="m-h"><h3>NF ${esc(n.numero)} · ${esc(n.cliente.fantasia || n.cliente.nome)}</h3><button class="x" data-fechar>×</button></div>
    <div class="m-b">
      ${(n.avisos || []).length ? `<div class="alert a-war">${n.avisos.map(esc).join('<br>')}</div>` : ''}
      <div class="info-grid nf-leve"><!-- cartões leves, mesmo estilo dos detalhes da Olimed (pedido do usuário 12/12/2026) -->
        ${[
          ['Cliente', `<b>${esc(n.cliente.nome)}</b><small>${OL.fmtCNPJ(n.cliente.cnpj)} · ${esc(n.cliente.cidade)}/${esc(n.cliente.uf)}</small>`],
          ['Emissão', fmtD(n.emissao)], ['Pedido', esc(n.pedido || '—')],
          ['Produtos', brl(n.valorProdutos)], ['IPI', brl(n.ipi)], ['Frete', brl(n.frete)],
          ['Chave de acesso', `<span class="nf-chave">${esc((n.chave || '—').replace(/(\d{4})(?=\d)/g, '$1 '))}</span>`],
          ['Total da NF', `<b class="nf-total">${brl(n.valorTotal)}</b>`],
          ['Comissão', `<b class="nf-total">${brl(R.comNF)}</b><small>${OL.numBR(R.pct)}% sobre ${esc(OL.com.ROTULO_BASE[DB.config.base])} (${brl(R.base)})</small>`]
        ].map(([k, v]) => `<div${k === 'Cliente' || k === 'Chave de acesso' ? ' class="largo"' : ''}><span>${k}</span><div class="v">${v}</div></div>`).join('')}
      </div>
      <!-- 12/12/2026: a tabela "Parcelas e pagamento do cliente" foi mesclada no bloco "Quando a comissão entra" (pedido do usuário) -->
      <h4 class="mt">📅 Quando a comissão entra</h4>
      <div class="alert a-inf small">Título prorrogado? Use <b>📅 Prorrogar</b> na parcela: a previsão passa a usar a nova data e o valor do título. Cliente pagou? Use <b>💰 Cliente pagou</b>. Sem pagamento lançado, o sistema presume que o cliente pagou no vencimento.</div>
      ${window.AvisoFaturado ? window.AvisoFaturado.html(optsAviso([n], true)) : ''}
      <h4 class="mt">Itens</h4>
      <div class="tbl-wrap"><table><thead><tr><th>#</th><th>Código</th><th>Descrição</th><th>Un</th><th class="num">Qtd</th><th class="num">Vl. unit.</th><th class="num">Vl. produtos</th><th class="num">IPI</th><th class="num">Frete</th></tr></thead><tbody>
      ${n.itens.map((it) => `<tr><td>${it.n}</td><td><b>${esc(it.codigo)}</b></td><td class="wrap">${esc(it.descricao)}</td><td>${esc(it.unidade)}</td><td class="num">${numBR(it.qtd, it.qtd % 1 ? 3 : 0)}</td><td class="num">${numBR(it.vUnit, 4)}</td><td class="num">${brl(it.vProd)}</td><td class="num">${brl(it.ipi)}</td><td class="num">${brl(it.frete)}</td></tr>`).join('')}
      </tbody></table></div>
    </div><div class="m-f"><button class="btn btn-p" data-fechar>Fechar</button></div>`, { largura: 'g' });
    d.querySelectorAll('[data-pagou]').forEach((b) => (b.onclick = () => lancarPagamento(n, b.dataset.pagou)));
    d.querySelectorAll('[data-atraso]').forEach((b) => (b.onclick = () => alternarAtraso(n, b.dataset.atraso)));
    d.querySelectorAll('[data-del-rec]').forEach((b) => (b.onclick = () => excluirPagamento(n, b.dataset.delRec)));
    d.querySelectorAll('[data-prorrog]').forEach((b) => (b.onclick = () => prorrogar(n, b.dataset.prorrog)));
  }

  /* ===================== PRORROGAÇÃO DE TÍTULO (pedido do usuário 10/12/2026) =====================
     A mercadoria demora a chegar, o cliente pede prorrogação e manda o título novo: boleto em PDF ou e-mail escrito.
     Aqui a parcela recebe a nova data e o NOVO VALOR do título (a comissão prevista acompanha o valor; ver comissao.js).
     O vencimento e o valor originais do XML não são apagados; cada prorrogação fica no histórico da parcela. */
  let pdfPronto = null;
  const carregarPdf = () => pdfPronto || (pdfPronto = (async () => {
    const add = (src) => new Promise((ok, erro) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => erro(new Error('Não consegui carregar o leitor de PDF.')); document.head.appendChild(s); });
    if (!window.pdfjsLib) { await add('bibliotecas/pdf.worker.min.js'); await add('bibliotecas/pdf.min.js'); }
    return window.pdfjsLib;
  })().catch((e) => { pdfPronto = null; throw e; }));
  async function textoDoPdf(file) {
    const lib = await carregarPdf();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, verbosity: 0 }).promise;
    let t = '';
    for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i); const tc = await pg.getTextContent(); t += ' ' + tc.items.map((x) => x.str).join(' '); }
    return t.replace(/ /g, ' ');
  }
  /** Data do "fator de vencimento" do boleto: base 07/10/1997; a partir de 22/02/2025 o fator recomeça em 1000. */
  function dataDoFator(f) {
    const soma = (base, d) => { const x = new Date(base + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
    const a = soma('1997-10-07', f), b = f >= 1000 ? soma('2025-02-22', f - 1000) : '';
    if (!b) return a;
    const h = Date.parse(OL.hoje());
    return Math.abs(Date.parse(a) - h) <= Math.abs(Date.parse(b) - h) ? a : b;
  }
  /** Lê o boleto: linha digitável (data pelo fator + valor) e, se houver, os campos "Vencimento" e "Valor do documento". */
  function lerBoleto(t, nf, nDup, arquivo) {
    const r = { linha: '', venc: '', valor: 0, avisos: [] };
    const m = t.match(/(\d{5})[.\s]?(\d{5})\s*(\d{5})[.\s]?(\d{6})\s*(\d{5})[.\s]?(\d{6})\s*(\d)\s*(\d{14})/);
    let vL = '', valL = 0;
    if (m) { r.linha = m.slice(1).join(''); const f = +m[8].slice(0, 4); valL = r2(+m[8].slice(4) / 100); if (f) vL = dataDoFator(f); }
    const mv = t.match(/Vencimento[^0-9]{0,60}(\d{2})\/(\d{2})\/(\d{4})/i), vR = mv ? `${mv[3]}-${mv[2]}-${mv[1]}` : '';
    const mval = t.match(/Valor\s*(?:do\s*)?Documento[^0-9]{0,60}([\d.]+,\d{2})/i), valR = mval ? r2(OL.parseNum(mval[1])) : 0;
    r.venc = vL || vR; r.valor = valL || valR;
    if (vL && vR && vL !== vR) r.avisos.push(`a linha digitável diz ${fmtD(vL)} e o campo Vencimento diz ${fmtD(vR)}: confira`);
    if (valL && valR && Math.abs(valL - valR) > 0.009) r.avisos.push(`a linha digitável diz ${brl(valL)} e o campo Valor do documento diz ${brl(valR)}: confira`);
    if (!r.venc) r.avisos.push('não encontrei a data de vencimento no boleto: digite');
    if (!r.valor) r.avisos.push('não encontrei o valor no boleto: digite');
    /* número do documento: a NF sozinha ou a NF seguida da parcela
       (ex.: Itaú "016849801" = NF 168498, parcela 01). Procura no texto do boleto e no nome do arquivo. */
    const num = String(parseInt(normNF(nf), 10) || '');
    r.nfNoBoleto = false; r.parcelaNoBoleto = null;
    for (const tok of ((t + ' ' + (arquivo || '')).match(/\d{4,}/g) || [])) {
      const s = tok.replace(/^0+/, '');
      if (!num || !s.startsWith(num) || s.length - num.length > 3) continue;
      r.nfNoBoleto = true;
      const resto = s.slice(num.length);
      if (resto) { r.parcelaNoBoleto = parseInt(resto, 10); break; }
    }
    if (!r.nfNoBoleto) r.avisos.push(`não achei o número da NF ${nf} no boleto: confira se é o título certo`);
    else if (r.parcelaNoBoleto != null && nDup && r.parcelaNoBoleto !== parseInt(nDup, 10)) r.avisos.push(`o número do documento indica a parcela ${String(r.parcelaNoBoleto).padStart(2, '0')}, mas você está prorrogando a parcela ${nDup}: confira`);
    return r;
  }

  function prorrogar(n, nDup) {
    const p = n.parcelas.find((x) => x.nDup === nDup);
    const R = OL.com.resumoNota(n).parcelas.find((x) => x.nDup === nDup);
    let lido = null;
    const hist = (p.prorrog || []).map((h, i) => `<tr><td>${i + 1}ª</td><td>${fmtD(h.venc)}</td><td class="num">${brl(h.valor)}</td><td>${h.origem === 'boleto' ? `📄 boleto${h.arquivo ? ' · ' + esc(h.arquivo) : ''}` : '✍️ digitado'}${h.obs ? `<div class="small muted">${esc(h.obs)}</div>` : ''}</td><td class="small muted">${OL.fmtDH(h.em)}</td></tr>`).join('');
    const d = modal(`<div class="m-h"><h3>📅 Prorrogar título · NF ${esc(n.numero)} parcela ${R.n}/${R.de} (${esc(nDup)})</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b">
        <p class="muted">Original (XML): vence <b>${fmtD(p.venc)}</b> · <b>${brl(p.valor)}</b>${R.prorrogada ? ` &nbsp;→&nbsp; atual: vence <b>${fmtD(R.venc)}</b> · <b>${brl(R.valor)}</b>` : ''}</p>
        <div class="alert a-inf small">Recebeu o <b>boleto novo em PDF</b>? Clique em <b>📄 Ler boleto</b>: o sistema pega a data e o valor da linha digitável. Recebeu <b>por e-mail escrito</b>? Digite a nova data e o valor do título. A comissão prevista desta parcela passa a usar o novo valor.</div>
        <div class="row" style="margin:10px 0"><button class="btn btn-o" id="pBol" type="button">📄 Ler boleto (PDF)</button><input type="file" id="pArq" accept=".pdf,application/pdf" hidden><span id="pLido" class="small"></span></div>
        <div class="form-grid2"><div class="field"><label>Novo vencimento *</label><input id="pVenc" type="date" value="${R.venc}"></div>
          <div class="field"><label>Valor do título (R$) *</label><input id="pValor" inputmode="decimal" value="${numBR(R.valor)}"></div>
          <div class="field" style="grid-column:1/-1"><label>Observação</label><input id="pObs" placeholder="ex.: e-mail do cliente de 10/12 · boleto reemitido pela Injex"></div></div>
        ${hist ? `<h4 class="mt">Histórico de prorrogações</h4><div class="tbl-wrap"><table><thead><tr><th></th><th>Vencimento</th><th class="num">Valor</th><th>Origem</th><th>Lançado em</th></tr></thead><tbody>${hist}</tbody></table></div>` : ''}
      </div>
      <div class="m-f">${R.prorrogada ? '<button class="btn btn-d" id="pDesfaz" type="button" title="Volta para a prorrogação anterior (ou para o vencimento original)">↩ Desfazer a última</button>' : ''}<span class="spacer"></span><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="pSalvar">💾 Salvar prorrogação</button></div>`, { largura: 'm' });
    const arq = $('#pArq', d), info = $('#pLido', d);
    $('#pBol', d).onclick = () => arq.click();
    arq.onchange = async () => {
      const f = arq.files[0]; if (!f) return;
      info.innerHTML = '⏳ lendo o boleto…';
      try {
        const b = lerBoleto(await textoDoPdf(f), n.numero, nDup, f.name);
        lido = { ...b, arquivo: f.name };
        if (b.venc) $('#pVenc', d).value = b.venc;
        if (b.valor) $('#pValor', d).value = numBR(b.valor);
        info.innerHTML = `${b.venc || b.valor ? `<span class="txt-suc">✓ boleto lido: ${b.venc ? 'vence <b>' + fmtD(b.venc) + '</b>' : ''}${b.valor ? ' · <b>' + brl(b.valor) + '</b>' : ''}${b.nfNoBoleto ? ' · NF ' + esc(n.numero) + (b.parcelaNoBoleto != null ? ' parcela ' + String(b.parcelaNoBoleto).padStart(2, '0') : '') + ' ✓' : ''}</span>` : '<span class="txt-err">não consegui ler a data nem o valor</span>'}${b.avisos.length ? `<div class="txt-war">⚠ ${b.avisos.map(esc).join('<br>⚠ ')}</div>` : ''}`;
      } catch (e) { console.error(e); lido = null; info.innerHTML = `<span class="txt-err">${esc(e.message || 'Não consegui ler este PDF.')} Digite a data e o valor.</span>`; }
    };
    $('#pSalvar', d).onclick = async () => {
      const venc = $('#pVenc', d).value, valor = r2(OL.parseNum($('#pValor', d).value)), obs = $('#pObs', d).value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(venc) || !(valor > 0)) return toast('Informe o novo vencimento e o valor do título.', 'erro');
      if (venc === R.venc && Math.abs(valor - R.valor) < 0.005) return toast('Data e valor iguais aos atuais: nada a prorrogar.', 'aviso');
      if (venc < p.venc && !await confirmar(`A nova data (${fmtD(venc)}) é <b>anterior</b> ao vencimento original (${fmtD(p.venc)}). Salvar mesmo assim?`, { titulo: 'Data antes do original' })) return;
      if (Math.abs(valor - p.valor) > 0.009 && !await confirmar(`O valor do título mudou de <b>${brl(p.valor)}</b> para <b>${brl(valor)}</b>. A comissão prevista desta parcela vai acompanhar o novo valor. Confirmar?`, { titulo: 'Valor diferente do original' })) return;
      const reg = { id: OL.uid('pr'), venc, valor, origem: lido ? 'boleto' : 'digitado', obs, em: OL.agoraISO() };
      if (lido) Object.assign(reg, { arquivo: lido.arquivo, linha: lido.linha, nfNoBoleto: lido.nfNoBoleto });
      (p.prorrog = p.prorrog || []).push(reg);
      const tirouAtraso = !!p.atraso; delete p.atraso; // título renegociado: vale o novo vencimento
      OL.db.auditar('parcela_prorrogada', `NF ${n.numero} parcela ${nDup} · de ${fmtD(R.venc)} ${brl(R.valor)} para ${fmtD(venc)} ${brl(valor)} · ${reg.origem}${tirouAtraso ? ' · atraso retirado' : ''}`, reg);
      await OL.db.salvar('notas', 'auditoria');
      toast('✓ Prorrogação salva'); detalhes(n.id); OL.app.render();
    };
    const bd = $('#pDesfaz', d);
    if (bd) bd.onclick = async () => {
      const u = p.prorrog[p.prorrog.length - 1];
      if (!await confirmar(`Desfazer a prorrogação para <b>${fmtD(u.venc)}</b> (${brl(u.valor)})? A parcela volta para ${p.prorrog.length > 1 ? 'a prorrogação anterior' : 'o vencimento original'}. Fica registrado no histórico de auditoria.`, { titulo: 'Desfazer prorrogação', ok: 'Desfazer', perigo: true })) return;
      p.prorrog.pop(); if (!p.prorrog.length) delete p.prorrog;
      OL.db.auditar('prorrogacao_desfeita', `NF ${n.numero} parcela ${nDup} · ${fmtD(u.venc)} ${brl(u.valor)}`, u);
      await OL.db.salvar('notas', 'auditoria');
      toast('Prorrogação desfeita.'); detalhes(n.id); OL.app.render();
    };
  }

  function lancarPagamento(n, nDup) {
    const p = n.parcelas.find((x) => x.nDup === nDup);
    const R = OL.com.resumoNota(n).parcelas.find((x) => x.nDup === nDup);
    const saldo = r2(R.valor - R.recebido); // R = valor/vencimento atuais (com prorrogação)
    const d = modal(`<div class="m-h"><h3>Cliente pagou · NF ${esc(n.numero)} parcela ${esc(nDup)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b"><p class="muted">Valor da parcela: <b>${brl(R.valor)}</b> · vencimento ${fmtD(R.venc)}${R.prorrogada ? ' (prorrogado)' : ''}</p>
        <div class="form-grid2"><div class="field"><label>Data do pagamento *</label><input id="rData" type="date" value="${R.venc <= OL.hoje() ? R.venc : OL.hoje()}"></div>
        <div class="field"><label>Valor pago (R$) *</label><input id="rValor" inputmode="decimal" value="${numBR(Math.max(saldo, 0))}"></div>
        <div class="field" style="grid-column:1/-1"><label>Observação</label><input id="rObs" placeholder="ex.: confirmado pelo cliente / pela Injex"></div></div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="rSalvar">💾 Salvar</button></div>`, { largura: 's' });
    $('#rSalvar', d).onclick = async () => {
      const data = $('#rData', d).value, valor = r2(OL.parseNum($('#rValor', d).value));
      if (!data || !(valor > 0)) return toast('Informe data e valor maior que zero.', 'erro');
      if (valor > saldo + 0.01 && !await confirmar(`O valor (${brl(valor)}) é maior que o saldo da parcela (${brl(saldo)}). Salvar mesmo assim?`, { titulo: 'Valor acima do saldo' })) return;
      DB.recebimentos.push({ id: OL.uid('rec'), notaId: n.id, nf: n.numero, parcela: nDup, data, valor, obs: $('#rObs', d).value.trim(), criadoEm: OL.agoraISO() });
      if (r2(R.recebido + valor) >= R.valor - 0.01) delete p.atraso;
      OL.db.auditar('pagamento_cliente', `NF ${n.numero} parcela ${nDup} · ${brl(valor)} em ${fmtD(data)}`);
      await OL.db.salvar('recebimentos', 'notas', 'auditoria');
      toast('✓ Pagamento lançado'); detalhes(n.id); OL.app.render();
    };
  }
  async function alternarAtraso(n, nDup) {
    const p = n.parcelas.find((x) => x.nDup === nDup);
    if (p.atraso) delete p.atraso; else p.atraso = true;
    OL.db.auditar('parcela_atraso', `NF ${n.numero} parcela ${nDup} · ${p.atraso ? 'marcada em atraso' : 'atraso retirado'}`);
    await OL.db.salvar('notas', 'auditoria');
    detalhes(n.id); OL.app.render();
  }
  async function excluirPagamento(n, id) {
    const r = DB.recebimentos.find((x) => x.id === id);
    if (!r || !await confirmar(`Excluir o pagamento de ${brl(r.valor)} em ${fmtD(r.data)}?`, { titulo: 'Excluir pagamento', ok: 'Excluir', perigo: true })) return;
    OL.db.auditar('pagamento_excluido', `NF ${n.numero} parcela ${r.parcela} · ${brl(r.valor)}`, r);
    DB.recebimentos.splice(DB.recebimentos.indexOf(r), 1);
    await OL.db.salvar('recebimentos', 'auditoria'); detalhes(n.id); OL.app.render();
  }

  function init() {
    OL.ligarDrop($('#dropNF'), enfileirar, '.xml');
    $('#nfBusca').addEventListener('input', (e) => { filtro.q = e.target.value; render(); });
    $('#nfFSit').addEventListener('change', (e) => { filtro.sit = e.target.value; render(); });
    $('#nfFIni').addEventListener('change', (e) => { filtro.ini = e.target.value; render(); });
    $('#nfFFim').addEventListener('change', (e) => { filtro.fim = e.target.value; render(); });
  }

  OL.notas = { init, render, lerXML, gravarNota, enfileirar, detalhes, corSit };
})(window.OL);
