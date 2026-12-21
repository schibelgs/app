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
  $('#impressao').innerHTML = `<div class="imp-cab"><img src="${LOGO_HIPO}" alt="" /><div><b style="font-size:15px">Pedido (pré-pedido)</b><br>Schibelgs Representações · João Paulo</div><div class="dir">${new Date().toLocaleDateString('pt-BR')}<br>Política ${esc(PROD.vigencia || '')}</div></div>
  <p><b>Cliente:</b> ${esc(c.nome || '—')}${c.cnpj ? ' · CNPJ ' + fmtCnpj(c.cnpj) : ''}${c.cidade ? ' · ' + esc(c.cidade) + '/' + esc(c.uf) : ''}<br><b>Condição de pagamento:</b> ${esc(o.condicao || '—')}</p>
  <table><thead><tr><th>Código</th><th>Produto</th><th style="text-align:right">Qtd (cx)</th><th style="text-align:right">Preço cx</th><th style="text-align:right">Total</th><th>Prev. fat.</th></tr></thead><tbody>${o.itens.map(it => { const pr = produto(it.codigo); return `<tr><td>${esc(it.codigo)}</td><td>${esc(pr ? nomeProduto(pr) : it.descricao)}</td><td style="text-align:right">${nInt(it.qtd)}</td><td style="text-align:right">${brl(it.preco)}</td><td style="text-align:right">${brl(it.qtd * it.preco)}</td><td>${it.prevFat ? dt(it.prevFat) : ''}</td></tr>`; }).join('')}</tbody>
  <tfoot><tr><td colspan="2"><b>${o.itens.length} itens</b></td><td style="text-align:right"><b>${nInt(o.itens.reduce((s, x) => s + (+x.qtd || 0), 0))}</b></td><td></td><td style="text-align:right"><b>${brl(totalItens(o.itens))}</b></td><td></td></tr></tfoot></table>
  ${o.obs ? `<p><b>Observações:</b> ${esc(o.obs)}</p>` : ''}`;
  setTimeout(() => window.print(), 50);
}
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); return true; }
  catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
}
function registrarPedido(o) {
  if (!o.clienteId) return aviso('Escolha o cliente primeiro.');
  if (!o.itens.length) return aviso('Adicione os itens primeiro.');
  modal(`<div class="m-topo">✓ Registrar como pedido<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="aviso azul">O ideal é <b>importar o PDF</b> depois de digitar o pedido no sistema da Hipolabor: ele vem com o número oficial. Registre aqui só se não for ter o PDF.</div>
    <div class="linha-campos"><label class="campo">Nº do pedido (Hipolabor)<input class="inp" id="regNum" /></label><label class="campo">Data<input class="inp" type="date" id="regData" value="${hoje()}" /></label></div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="confirmarRegistro" data-id="${o.id}">Registrar</button></div>`, 'estreito');
}

/* ================== RECEBIMENTOS ================== */
function vRecebimentos() {
  const h = hoje();
  const F = { aberto: ['Sem confirmação', x => !pagaConfirmada(x.pa)], vencidas: ['Vencidas sem confirmação', x => !pagaConfirmada(x.pa) && x.pa.vencimento < h], atraso: ['Em atraso', x => sitFin(x.pa) === 'atraso'], semana: ['Vencem em 7 dias', x => !pagaConfirmada(x.pa) && x.pa.vencimento >= h && x.pa.vencimento <= addDias(h, 7)], pagas: ['Pagas confirmadas', x => pagaConfirmada(x.pa)], todas: ['Todas', () => true] };
  const todas = todasParcelas();
  const lista = BUSCA.registros(todas.filter(F[UI.fRec][1]), UI.bRec, x => [nomeCliente(x.p.clienteId), curtoCliente(x.p.clienteId), x.nf.numero, x.p.numero, x.p.erp].join(' '), { campo: 'bRec', base: todas }).sort((a, c) => UI.fRec === 'pagas' ? c.pa.pagoEm.localeCompare(a.pa.pagoEm) : a.pa.vencimento.localeCompare(c.pa.vencimento));
  return `<div class="cab-sec"><h2>Recebimentos</h2><span class="sub">parcelas das NFs · vencer não é pagar: só o relatório de comissão (ou a sua baixa manual) confirma o pagamento</span><div class="acoes"><button class="btn" data-a="nfAvulsa">🧾 Lançar NF de pedido antigo</button></div></div>
  <div class="cab-sec"><div class="filtros">${Object.entries(F).map(([k, [t]]) => `<button class="f ${UI.fRec === k ? 'on' : ''}" data-a="filtro" data-k="fRec" data-v="${k}">${t} <span style="opacity:.7">${todas.filter(F[k][1]).length}</span></button>`).join('')}</div><input class="inp busca" id="bRec" data-ui="bRec" placeholder="🔎 Cliente, NF ou pedido" value="${esc(UI.bRec)}" style="margin-left:auto" /></div>
  <div class="card">${tabelaParcelas(lista)}</div>`;
}
function marcarPago(ds) {
  const p = D.pedidos.find(x => x.id === ds.p), nf = p.notas.find(n => n.id === ds.nf), pa = nf.parcelas.find(x => x.id === ds.pa);
  modal(`<div class="m-topo">✓ Parcela paga<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div>${esc(curtoCliente(p.clienteId))} · NF ${esc(nf.numero)} parcela ${esc(pa.n)} · <b>${brl(pa.valor)}</b> · venc. ${dt(pa.vencimento)}</div>
    <label class="campo">Data em que o cliente pagou (liquidação)<input class="inp" type="date" id="pgData" value="${pa.vencimento < hoje() ? hoje() : pa.vencimento}" max="${hoje()}" /></label>
    <div class="mini" id="pgCiclo"></div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="confirmarPago" data-p="${p.id}" data-nf="${nf.id}" data-pa="${pa.id}">Confirmar</button></div>`, 'estreito');
  const upd = () => { const v = $('#pgData').value; $('#pgCiclo').textContent = v ? `Comissão de ${brl(comPa(p, nf, pa))} entra no ciclo ${nomeCiclo(infoCiclo(cicloDe(v)))} → recebe em ${dtPag(infoCiclo(cicloDe(v)))}.` : ''; };
  $('#pgData').addEventListener('input', upd); upd();
}

/* ================== COMISSÃO ================== */
function vComissao() {
  const M = mapaCiclos(), h = hoje();
  const ciclos = [...M.values()].filter(c => c.relN || c.sisN || c.estN || c.prevN || c.ajN || c.id === cicloDe(h)).sort((a, b) => a.id.localeCompare(b.id)); // em ordem: do mais antigo ao mais recente
  if (!UI.ciclo || !M.has(UI.ciclo)) UI.ciclo = (ciclos.find(c => c.temRel && c.situacao !== 'Pago') || ciclos.find(c => c.temRel) || M.get(cicloDe(h))).id;
  const ult = [...D.relatorios].sort((a, b) => b.importadoEm.localeCompare(a.importadoEm))[0];
  const ano = h.slice(0, 4);
  const recAno = r2(ciclos.filter(c => c.pag.startsWith(ano) && c.pag <= h).reduce((s, c) => s + c.estimado, 0));
  return `<div class="cab-sec"><h2>Comissão</h2><span class="sub">${n2(D.config.comissaoPct).replace(',00', '')}% sobre o valor pago · liquidações de 27 a 26 · pagamento dia 10</span><div class="acoes"><button class="btn prim" data-a="importarRelatorio">📥 Importar relatório da Hipolabor</button></div></div>
  <div class="grade g4">${cartoesComissao(M)}
    <div class="card kpi"><div class="rot">📥 Último relatório</div><div class="val" style="font-size:20px">${ult ? brl(ult.total) : '—'}</div><div class="det">${ult ? `${esc(ult.arquivo)}<br>${ult.linhas} linhas · importado ${new Date(ult.importadoEm).toLocaleDateString('pt-BR')}` : 'Nenhum relatório importado ainda.'}</div></div>
    <div class="card kpi azul"><div class="rot">📈 Recebido em ${ano}</div><div class="val">${recAno ? brl(recAno) : '—'}</div><div class="det">soma dos ciclos já pagos registrados no sistema</div></div>
  </div>
  <div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Liquidações</th><th>Recebe em</th><th>Situação</th><th class="n">Relatório Hipolabor</th><th class="n">Pagas confirmadas · estimadas</th><th class="n">Previsto em aberto</th><th class="n">Acerto de contas</th><th class="n">Valor do ciclo</th><th></th></tr></thead><tbody>
  ${ciclos.map(c => `<tr class="clica" data-a="verCiclo" data-id="${c.id}" style="${c.id === UI.ciclo ? 'background:#F2FBF6' : ''}"><td class="forte nowrap">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</td><td class="nowrap">${dtPag(c)}</td><td>${tag(c.situacao, { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' }[c.situacao])}</td><td class="n">${c.temRel ? brl(c.rel) + (c.dupN ? ' ⚠️' : '') : '<span class="mini">—</span>'}</td><td class="n">${c.sisN || c.estN ? `${c.sisN ? brl(c.sis) : '—'}${c.estN ? `<div class="mini" title="pagamento presumido: projeção, não é pagamento">+ ${brl(c.est)} estimado</div>` : ''}` : '<span class="mini">—</span>'}</td><td class="n">${c.prevN && c.situacao !== 'Pago' && c.situacao !== 'A receber' ? brl(c.prev) : '<span class="mini">—</span>'}</td><td class="n" style="${c.aj ? `color:${c.aj < 0 ? 'var(--vermelho)' : 'var(--verde)'};font-weight:700` : ''}">${c.aj ? (c.aj < 0 ? '− ' : '+ ') + brl(Math.abs(c.aj)) : '<span class="mini">—</span>'}</td><td class="n forte">${brl(c.estimado)}</td><td class="n">${c.id === UI.ciclo ? '▸' : ''}</td></tr>`).join('')}
  </tbody></table></div></div>
  ${detalheCiclo(M.get(UI.ciclo))}`;
}
function linhaRel(c) { const atraso = c.vencimento && c.liquidacao ? difDias(c.vencimento, c.liquidacao) : 0; const ped = c.vinc && D.pedidos.find(p => p.id === c.vinc.pedidoId); return `<tr><td>${esc(c.abrev)}</td><td class="nowrap">${esc(c.nf)} · ${esc(c.par)}</td><td class="nowrap">${dt(c.emissao)}</td><td class="nowrap">${dt(c.vencimento)}</td><td class="nowrap">${dt(c.liquidacao)}${atraso > 0 ? ` <span class="mini" style="color:var(--vermelho)">+${atraso}d</span>` : ''}</td><td class="n">${brl(c.base)}</td><td class="n">${brl(c.valor)}</td><td>${esc(c.pedidoErp)}</td><td>${c.dup ? tag('repetida', 'vermelho') : ped ? `<a href="#pedido/${ped.id}">✓ pedido</a>` : '<span class="mini">não cadastrada</span>'}</td></tr>`; }
const CAB_REL = '<thead><tr><th>Cliente</th><th>NF · parc.</th><th>Emissão</th><th>Vencimento</th><th>Liquidação</th><th class="n">Base</th><th class="n">Comissão</th><th>Pedido ERP</th><th>Sistema</th></tr></thead>';
function detalheCiclo(c) {
  if (!c) return '';
  const cab = `<h3>Ciclo ${nomeCiclo(c)}/${c.fim.slice(0, 4)} · recebe em ${dtPag(c)} ${tag(c.situacao, { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' }[c.situacao])}</h3>`;
  const P = todasParcelas();
  const pagasSis = P.filter(x => pagaConfirmada(x.pa) && cicloDe(x.pa.pagoEm) === c.id);
  const estimadas = P.filter(x => !pagaConfirmada(x.pa) && x.pa.presumida && x.pa.cicloEst === c.id);
  const previstas = P.filter(x => !pagaConfirmada(x.pa) && !x.pa.presumida && cicloDe(x.pa.vencimento < hoje() ? hoje() : diaUtilVenc(x.pa.vencimento)) === c.id);
  if (!c.temRel) {
    return `<div class="card pad" style="margin-top:16px">${cab}
      <div class="aviso azul" style="margin-bottom:12px">${c.situacao === 'A receber' || c.situacao === 'Pago' ? 'O relatório deste ciclo ainda não foi importado. Quando chegar, clique em <b>Importar relatório</b> para conferir.' : 'Ciclo em aberto: a previsão considera as parcelas que vencem até ' + dt(c.fim) + ' (vencidas e não pagas entram no ciclo atual).'} Vendas anteriores ao sistema só entram na previsão se a NF for lançada.</div>
      <h3 style="font-size:14px">Pagas confirmadas (${pagasSis.length}) · ${brl(c.sis)}</h3>${tabelaParcelas(pagasSis)}
      <h3 style="font-size:14px;margin-top:16px">Estimadas · pagamento presumido, sem confirmação (${estimadas.length}) · ${brl(c.est)}</h3><div class="mini" style="margin-bottom:6px">Entram só na projeção do recebimento. Não têm data de liquidação: viram pagas quando vierem no relatório de comissão.</div>${tabelaParcelas(estimadas)}
      ${c.situacao === 'Em andamento' || c.situacao === 'Futuro' ? `<h3 style="font-size:14px;margin-top:16px">Previstas em aberto (${previstas.length}) · ${brl(c.prev)}</h3>${tabelaParcelas(previstas)}` : ''}</div>`;
  }
  const k = conferenciaCiclo(c.id);
  const somaArq = k.rel?.totalRelatorio;
  const grupos = new Map(); for (const l of k.semVinc) { const g = grupos.get(soDig(l.nf)) || { l, pars: [], com: 0 }; g.pars.push(l.par); g.com += l.valor; grupos.set(soDig(l.nf), g); }
  return `<div class="card pad" style="margin-top:16px">${cab}
    <div class="pilha">
      <div class="aviso verde">📥 ${k.linhas.length} linhas no relatório · comissão ${brl(c.rel)}${somaArq != null ? (Math.abs(somaArq - c.rel) < 0.02 ? ' · ✓ confere com o total do arquivo' : ` · ⚠️ total do arquivo: ${brl(somaArq)}`) : ''}${k.rel ? ` · ${esc(k.rel.arquivo)}` : ''}</div>
      ${k.dup.length ? `<div class="aviso vermelho"><div>⚠️ <b>${k.dup.length} linha(s) repetida(s)</b> (mesma NF, parcela, data e valor) somando <b>${brl(k.dup.reduce((s, x) => s + x.valor, 0))}</b>. Pode ser erro no relatório e ser estornado depois. Vale confirmar com a Hipolabor.<div class="tab-wrap" style="margin-top:8px;background:#fff;border-radius:10px"><table>${CAB_REL}<tbody>${k.dup.map(linhaRel).join('')}</tbody></table></div></div></div>` : ''}
      ${k.ausentes.length ? `<div class="aviso amarelo"><div>🔎 <b>${k.ausentes.length} parcela(s) pagas no sistema que não vieram no relatório</b> (${brl(k.ausentes.reduce((s, x) => s + x.com, 0))} de comissão). Confira a data de pagamento ou cobre a Hipolabor.${tabelaParcelas(k.ausentes)}</div></div>` : ''}
      ${k.div.length ? `<div class="aviso amarelo"><div>💲 ${k.div.length} parcela(s) com valor diferente da base de cálculo do relatório: ${k.div.map(x => `NF ${esc(x.nf.numero)}/${esc(x.pa.n)}: sistema ${brl(x.pa.valor)} × relatório ${brl(x.c.base)}`).join(' · ')}</div></div>` : ''}
      ${grupos.size ? `<div class="aviso azul"><div style="width:100%">🧾 <b>${grupos.size} NF(s) do relatório não estão cadastradas no sistema</b> (vendas anteriores). Cadastre para acompanhar as parcelas que ainda vão vencer e ter a previsão completa.<div class="tab-wrap" style="margin-top:8px;background:#fff;border-radius:10px"><table><thead><tr><th>Cliente</th><th>NF</th><th>Pedido ERP</th><th>Emissão</th><th>Parcelas pagas</th><th class="n">Base/parc.</th><th class="n">Comissão</th><th></th></tr></thead><tbody>${[...grupos.values()].map(g => `<tr><td>${esc(g.l.abrev)}</td><td>${esc(g.l.nf)}</td><td>${esc(g.l.pedidoErp)}</td><td>${dt(g.l.emissao)}</td><td>${g.pars.sort().map(esc).join(', ')}</td><td class="n">${brl(g.l.base)}</td><td class="n">${brl(g.com)}</td><td class="n"><button class="btn peq" data-a="cadastrarNfRel" data-nf="${esc(g.l.nf)}" data-ciclo="${c.id}">Cadastrar NF</button></td></tr>`).join('')}</tbody></table></div></div></div>` : ''}
    </div>
    <details style="margin-top:14px"><summary class="forte" style="cursor:pointer">Ver todas as ${k.linhas.length} linhas do relatório</summary><div class="tab-wrap" style="margin-top:8px"><table>${CAB_REL}<tbody>${[...k.linhas].sort((a, b) => a.abrev.localeCompare(b.abrev) || a.liquidacao.localeCompare(b.liquidacao)).map(linhaRel).join('')}</tbody><tfoot><tr><td colspan="5">Total</td><td class="n">${brl(k.linhas.reduce((s, x) => s + x.base, 0))}</td><td class="n">${brl(c.rel)}</td><td colspan="2"></td></tr></tfoot></table></div></details>
  </div>`;
}
async function importarRelatorio() {
  const [f] = await escolherArquivo('.xlsx,.xls,.csv'); if (!f) return;
  let r; carregando(true);
  try { r = parseRelatorio(await lerPlanilha(f)); } catch (e) { carregando(false); return aviso('Relatório: ' + e.message, 6000); }
  carregando(false);
  const ciclos = [...new Set(r.itens.map(i => cicloDe(i.liquidacao)))].sort();
  if (D.comissoes.some(c => ciclos.includes(c.ciclo)) && !await confirmar(`Já existe relatório importado para o ciclo ${ciclos.map(c => nomeCiclo(infoCiclo(c))).join(', ')}. Substituir pelas linhas deste arquivo?`, 'Substituir')) return;
  D.comissoes = D.comissoes.filter(c => !ciclos.includes(c.ciclo));
  D.relatorios = D.relatorios.filter(x => !(x.ciclos || []).some(c => ciclos.includes(c)));
  const relId = uid(), vistos = new Set();
  for (const it of r.itens) { const k = [nfKey(it.nf, it.par), it.liquidacao, it.base, it.valor].join('|'); const dup = vistos.has(k); vistos.add(k); D.comissoes.push({ ...it, id: uid(), relId, ciclo: cicloDe(it.liquidacao), dup, vinc: null }); }
  const total = r2(r.itens.reduce((s, i) => s + i.valor, 0));
  D.relatorios.push({ id: relId, arquivo: f.name, importadoEm: new Date().toISOString(), ciclos, linhas: r.itens.length, total, totalRelatorio: r.totalRelatorio, representante: r.representante });
  const marcadas = vincularComissoes(); salvar();
  UI.ciclo = ciclos[ciclos.length - 1];
  const linhas = D.comissoes.filter(c => c.relId === relId); const dups = linhas.filter(c => c.dup); const vinc = linhas.filter(c => c.vinc).length;
  const ci = infoCiclo(UI.ciclo);
  location.hash = 'comissao'; render();
  modal(`<div class="m-topo">📥 Relatório importado<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Liquidações</span>${ciclos.map(c => nomeCiclo(infoCiclo(c))).join(', ')}</div><div><span>Recebe em</span><b>${dtPag(ci)}</b></div><div><span>Comissão</span><b style="font-size:18px">${brl(total)}</b></div><div><span>Linhas</span>${r.itens.length}</div></div>
    ${r.totalRelatorio != null ? (Math.abs(r.totalRelatorio - total) < 0.02 ? '<div class="aviso verde">✓ A soma das linhas confere com o total do relatório.</div>' : `<div class="aviso vermelho">A soma das linhas (${brl(total)}) é diferente do total do relatório (${brl(r.totalRelatorio)}).</div>`) : ''}
    ${dups.length ? `<div class="aviso vermelho">⚠️ ${dups.length} linha(s) repetida(s), somando ${brl(dups.reduce((s, x) => s + x.valor, 0))}: ${[...new Set(dups.map(d => `NF ${d.nf} parc. ${d.par} (${d.abrev})`))].join(', ')}.</div>` : ''}
    <div class="aviso azul">${vinc} linha(s) ligadas a parcelas do sistema${marcadas ? ` (${marcadas} marcadas como pagas)` : ''} · ${linhas.length - vinc - dups.length} de NFs ainda não cadastradas.</div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn prim" data-a="fecharModal">Ver conferência</button></div>`);
}

/* ================== PRODUTOS ================== */
function vProdutos() {
  const grupos = [...new Set(PROD.produtos.map(p => p.grupo).filter(Boolean))];
  const lista = BUSCA.produtos(PROD.produtos.filter(p => !UI.gProd || p.grupo === UI.gProd), UI.bProd, { texto: p => [p.principio, p.concentracao, p.apresentacao, p.referencia].join(' '), campo: 'bProd', base: PROD.produtos });
  return `<div class="cab-sec"><h2>Produtos</h2>${PROD.vigencia ? tag('Política ' + PROD.vigencia, 'verde') : ''}<span class="sub">${PROD.produtos.length ? `${PROD.produtos.length} produtos · importada em ${new Date(PROD.importadaEm).toLocaleDateString('pt-BR')}` : ''}</span><div class="acoes">${PROD.produtos.length ? '<button class="btn" data-a="talaoPedido" title="Planilha para o cliente: produtos + preços da política + estoque (saldo p/ venda) do relatório mais recente">🧾 Talão de pedido (Excel)</button>' : ''}<button class="btn prim" data-a="importarPolitica">📥 Importar política comercial (.xlsx)</button></div></div>
  ${PROD.produtos.length ? `<div class="cab-sec"><div class="filtros"><button class="f ${!UI.gProd ? 'on' : ''}" data-a="filtro" data-k="gProd" data-v="">Todos</button>${grupos.map(g => `<button class="f ${UI.gProd === g ? 'on' : ''}" data-a="filtro" data-k="gProd" data-v="${esc(g)}">${esc(g)}</button>`).join('')}</div><input class="inp busca" id="bProd" data-ui="bProd" placeholder="🔎 Código, princípio ativo…" value="${esc(UI.bProd)}" style="margin-left:auto" /></div>
  <div class="card"><div class="tab-wrap"><table><thead><tr><th>Código</th><th>Princípio ativo</th><th>Concentração</th><th>Apresentação</th><th class="n">Embarque</th><th class="n">Preço cx</th><th class="n">Unidade</th><th class="n">CMED cx</th><th>Referência</th><th></th></tr></thead><tbody>
  ${lista.map(p => `<tr><td>${esc(p.codigo)}</td><td class="forte">${esc(p.principio)}</td><td>${esc(p.concentracao)}</td><td>${esc(p.apresentacao)}</td><td class="n">${p.embarque ?? '—'}</td><td class="n forte">${brl(p.preco)}</td><td class="n mini">${p.precoUn != null ? 'R$ ' + p.precoUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : ''}</td><td class="n mini">${typeof p.cmed === 'number' ? brl(p.cmed) : esc(p.cmed ?? '')}</td><td class="mini">${esc([p.referencia, p.fabricante].filter(Boolean).join(' · '))}</td><td>${p.marca ? tag(p.marca.toLowerCase(), p.marca.startsWith('AUM') ? 'vermelho' : p.marca.startsWith('RED') ? 'verde' : 'azul') : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhum produto encontrado.</td></tr>'}
  </tbody></table></div></div>` : `<div class="card vazio">Importe a planilha da política comercial que a Hipolabor manda todo mês.<br>O preço usado nos pedidos é a coluna <b>PRIORIT. CAIXA</b>.</div>`}`;
}
async function importarPolitica() {
  const [f] = await escolherArquivo('.xlsx,.xls'); if (!f) return;
  let r; carregando(true);
  try { r = parsePolitica(await lerPlanilha(f)); } catch (e) { carregando(false); return aviso('Política: ' + e.message, 6000); }
  carregando(false);
  const ant = new Map(PROD.produtos.map(p => [p.codigo, p]));
  const novos = r.produtos.filter(p => !ant.has(p.codigo));
  const saiu = PROD.produtos.filter(p => !r.produtos.some(n => n.codigo === p.codigo));
  const mud = r.produtos.filter(p => ant.has(p.codigo) && Math.abs(ant.get(p.codigo).preco - p.preco) > 0.004);
  const m = modal(`<div class="m-topo">💊 Política ${esc(r.vigencia || '')}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Vigência</span><b>${esc(r.vigencia || '—')}</b></div><div><span>Produtos</span>${r.produtos.length}</div><div><span>Grupos</span>${[...new Set(r.produtos.map(p => p.grupo))].map(esc).join(', ')}</div><div><span>Marcados na planilha</span>${r.produtos.filter(p => p.marca).length} (aumento/redução/inclusão)</div></div>
    ${PROD.produtos.length ? `<div class="aviso azul"><div>Comparado com a política atual (${esc(PROD.vigencia)}): <b>${mud.length}</b> preço(s) alterado(s), <b>${novos.length}</b> produto(s) novo(s), <b>${saiu.length}</b> saíram.${mud.length ? '<br>' + mud.slice(0, 20).map(p => `${esc(p.principio)} ${esc(p.concentracao)}: ${brl(ant.get(p.codigo).preco)} → <b>${brl(p.preco)}</b>`).join('<br>') : ''}${saiu.length ? '<br>Saíram: ' + saiu.map(p => esc(p.principio + ' ' + p.concentracao)).join(', ') : ''}</div></div>` : ''}
    <div class="mini">Pedidos já registrados mantêm os preços com que foram feitos.</div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="okPol">Usar esta política</button></div>`);
  $('#okPol', m).onclick = () => { PROD = { vigencia: r.vigencia, nomeAnterior: r.nomeAnterior, importadaEm: new Date().toISOString(), arquivo: f.name, produtos: r.produtos, avisos: r.avisos || [], lembretes: r.lembretes || '' }; invalidarBI(); if (salvarProdutos()) { fecharModal(); aviso(`Política ${r.vigencia} carregada ✓`); render(); } };
}

/* ================== CLIENTES ================== */
function vClientes() {
  const lista = BUSCA.registros(D.clientes, UI.bCli, c => [c.nome, c.abrev, c.cnpj, c.cod, c.cidade].join(' '), { campo: 'bCli' }).sort((a, c) => (a.nome || a.abrev).localeCompare(c.nome || c.abrev));
  return `<div class="cab-sec"><h2>Clientes</h2><span class="sub">${D.clientes.length} cadastrados · novos clientes entram sozinhos ao importar o PDF do pedido</span><div class="acoes"><button class="btn" data-a="verificarCnpjs" title="Consulta na internet (BrasilAPI) a situação de cada CNPJ: ✓ verde = ativo, ✕ vermelho = não ativo">🔎 Verificar situação dos CNPJs</button><button class="btn" data-a="importarClientes">📥 Importar tabela de clientes</button><button class="btn prim" data-a="editarCliente">＋ Novo cliente</button></div></div>
  ${ajudaImportarClientes(!D.clientes.length)}${(() => { const n = D.clientes.filter(c => !c.nome).length; return n ? `<div class="aviso amarelo" style="margin-bottom:14px">${n} linha(s) sem razão social: são nomes do relatório que viraram cliente sozinhos. Use o <b>🗑</b> no fim da linha; os pedidos passam para o cliente certo, sem mudar valores.</div>` : ''; })()}
  <div class="cab-sec"><input class="inp busca" id="bCli" data-ui="bCli" placeholder="🔎 Nome, CNPJ, cidade…" value="${esc(UI.bCli)}" /></div>
  <div class="card">${lista.length ? `<div class="tab-wrap"><table><thead><tr><th>Cód.</th><th>Cliente</th><th>Nome no relatório</th><th style="width:1%;padding-right:4px">CNPJ</th><th style="width:28px;padding-left:0;padding-right:0;text-align:center" title="Situação do CNPJ na Receita: ✓ ativo · ✕ não ativo"></th><th>Cidade</th><th class="n">Pedidos</th><th class="n">Total</th><th></th></tr></thead><tbody>${lista.map(c => { const ps = D.pedidos.filter(p => p.clienteId === c.id && !p.cancelado); return `<tr class="clica" data-a="editarCliente" data-id="${c.id}"><td>${esc(c.cod || '—')}</td><td class="forte">${c.nome ? esc(c.nome) : `<span class="mini">— sem razão social —</span>`}</td><td>${c.abrev ? esc(c.abrev) : '<span class="mini">—</span>'}</td><td class="nowrap" style="font-variant-numeric:tabular-nums;padding-right:4px">${esc(fmtCnpj(c.cnpj))}</td><td style="width:28px;padding-left:0;padding-right:0;text-align:center">${seloCnpj(c)}</td><td>${esc([c.cidade, c.uf].filter(Boolean).join('/'))}</td><td class="n">${ps.length}</td><td class="n">${brl(ps.reduce((s, p) => s + (infoPedido(p).total || infoPedido(p).totalNF), 0))}</td><td style="text-align:right"><button class="btn perigo peq" data-a="excluirLinhaCliente" data-id="${c.id}" title="Excluir esta linha (se tiver pedidos, eles passam para o cliente que você escolher, sem mudar valores)" style="padding:1px 8px">🗑</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="vazio">Nenhum cliente ainda.</div>'}</div>`;
}
/* Explicação de como montar a planilha para "Importar tabela de clientes" (07/12/2026).
   Descreve exatamente o que parseClientes() (parte 1) e acharOuCriarCliente() fazem — se mudar lá, mude aqui. */
function ajudaImportarClientes(aberta) {
  const L = [
    ['Razão social', 'RAZÃO SOCIAL · NOME · CLIENTE · NOME CLIENTE', '<b>Obrigatória.</b> Linha sem nome é ignorada (se não houver, usa o nome fantasia).'],
    ['CNPJ / CPF', 'CNPJ · CPF · CNPJ/CPF', 'Com ou sem pontos. Digite como texto (ex.: 01.234.567/0001-89) para o Excel não comer o zero da frente.'],
    ['Código Hipolabor', 'CÓDIGO · CÓD · CÓD. · CÓDIGO CLIENTE', ''],
    ['Nome no relatório', 'NOME FANTASIA · FANTASIA · ABREVIADO · APELIDO', 'Como o cliente aparece no relatório de comissão (ex.: OKEY MED).'],
    ['Inscrição estadual', 'INSCRIÇÃO ESTADUAL · IE', ''],
    ['Endereço', 'ENDEREÇO · LOGRADOURO', ''],
    ['Cidade', 'CIDADE · MUNICÍPIO', ''],
    ['UF', 'UF · ESTADO', ''],
    ['E-mail', 'E-MAIL · EMAIL', ''],
    ['Telefone', 'TELEFONE · FONE · CELULAR', ''],
    ['Contato / comprador', 'CONTATO · COMPRADOR', '']
  ];
  return `<details class="card pad" style="margin-bottom:14px"${aberta ? ' open' : ''}><summary style="cursor:pointer;font-weight:700">📋 Como montar a tabela de clientes para importar</summary>
    <ol style="line-height:1.7;margin:10px 0 12px 18px;padding:0">
      <li>Arquivo <b>Excel (.xlsx ou .xls)</b> ou <b>.csv</b>. O sistema lê só a <b>primeira aba</b> da planilha.</li>
      <li>Uma <b>linha de títulos</b> com os nomes das colunas, dentro das <b>30 primeiras linhas</b> (pode ter logotipo ou título acima). Para o sistema achar essa linha, ela precisa ter <b>pelo menos 2</b> destes títulos: RAZÃO SOCIAL, NOME, CNPJ, CÓDIGO, CIDADE, UF ou FANTASIA. O mais simples: <b>RAZÃO SOCIAL</b> e <b>CNPJ</b>.</li>
      <li>Abaixo dos títulos, <b>um cliente por linha</b>. A ordem das colunas não importa; maiúsculas, minúsculas e acentos também não. Colunas com outros nomes são ignoradas.</li>
    </ol>
    <div class="tab-wrap"><table><thead><tr><th>Campo no sistema</th><th>Título da coluna na planilha (qualquer um destes)</th><th>Observação</th></tr></thead>
      <tbody>${L.map(([c, t, o]) => `<tr><td class="forte">${c}</td><td>${t}</td><td class="mini">${o}</td></tr>`).join('')}</tbody></table></div>
    <p class="mini" style="line-height:1.6;margin-top:10px"><b>Cliente que já existe</b> (mesmo CNPJ, mesmo código, mesmo nome no relatório ou mesma razão social) <b>não é duplicado</b>: a importação só preenche os campos que estão em branco no cadastro e <b>não apaga nem troca</b> o que já está preenchido. Bairro, CEP e observações não vêm da planilha; preencha no cadastro do cliente. Também dá para arrastar o arquivo para cima do botão "📥 Importar tabela de clientes".</p>
  </details>`;
}
/* ---------- situação do CNPJ (07/12/2026) ----------
   Consulta pública na BrasilAPI (dados da Receita Federal). Só o número do CNPJ é enviado; CPF nunca. */
async function buscarCnpj(cnpj) {
  let r;
  /* no-store: não reaproveita do cache do navegador uma resposta de "pausa" antiga (ela ficava travando aquele CNPJ) */
  try { r = await fetch('https://brasilapi.com.br/api/cnpj/v1/' + cnpj, { cache: 'no-store' }); }
  catch (e) { const er = new Error('sem internet, ou o serviço limitou as consultas. Tente de novo daqui a 1 minuto.'); er.codigo = 'rede'; throw er; }
  if (r.status === 404) { const er = new Error('CNPJ não encontrado na Receita.'); er.codigo = 404; throw er; }
  if (!r.ok) { const er = new Error('o serviço não respondeu (código ' + r.status + '). Tente de novo daqui a pouco.'); er.codigo = r.status; throw er; }
  return r.json();
}
/* a situação só vale se foi consultada para o CNPJ que está no cadastro agora */
const situacaoValida = (c) => !!(c && c.situacaoCnpj && c.situacaoCnpjDe && c.situacaoCnpjDe === soDig(c.cnpj));
const cnpjAtivo = (c) => situacaoValida(c) && semAcento(c.situacaoCnpj) === 'ATIVA';
function seloCnpj(c) {
  if (!situacaoValida(c)) return '';
  const quando = c.situacaoEm ? ' · consultado em ' + dt(c.situacaoEm) : '';
  return cnpjAtivo(c)
    ? `<span title="CNPJ ATIVO na Receita${quando}" style="color:#1E8E3E;font-weight:800">✓</span>`
    : `<span title="CNPJ ${esc(c.situacaoCnpj)} na Receita (não está ativo)${quando}" style="color:#C62828;font-weight:800">✕</span>`;
}
let _cbCliente = null;
function editarCliente(id, cb) {
  const c = id ? cliente(id) : {}; _cbCliente = cb || null;
  const F = [['nome', 'Razão social', 2], ['abrev', 'Nome no relatório de comissão', 1], ['cod', 'Código Hipolabor', 1], ['cnpj', 'CNPJ/CPF', 1], ['ie', 'Inscrição estadual', 1], ['endereco', 'Endereço', 2], ['bairro', 'Bairro', 1], ['cidade', 'Cidade', 1], ['uf', 'UF', 1], ['cep', 'CEP', 1], ['email', 'E-mail', 1], ['fone', 'Telefone', 1], ['contato', 'Contato / comprador', 1], ['obs', 'Observações', 3]];
  const usado = id && (D.pedidos.some(p => p.clienteId === id) || D.rascunhos.some(p => p.clienteId === id));
  modal(`<div class="m-topo">${id ? '✎ Editar cliente' : '＋ Novo cliente'}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo"><div class="linha-campos" style="grid-template-columns:repeat(3,1fr)">${F.map(([k, t, s]) => `<label class="campo" style="grid-column:span ${s}">${t}<input class="inp" data-cli="${k}" value="${esc(k === 'cnpj' ? fmtCnpj(c[k]) : c[k] || '')}" /></label>`).join('')}</div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0 10px"><button class="btn" data-a="consultarCnpj" title="Busca na internet (BrasilAPI, dados públicos da Receita Federal) só o CNPJ digitado acima. CPF não é consultado.">🔎 Consultar CNPJ na internet (cidade e endereço)</button><span id="cnpjRes" class="mini"></span>${['situacaoCnpj', 'situacaoCnpjDe', 'situacaoEm'].map(k => `<input type="hidden" data-cli="${k}" value="${esc(c[k] || '')}" />`).join('')}</div>
    <div class="mini">"Nome no relatório" é como o cliente aparece no relatório de comissão (ex.: OKEY MED). O sistema aprende sozinho quando liga uma NF ao relatório.</div></div>
    <div class="m-rodape">${id && !usado ? `<button class="btn perigo" data-a="excluirCliente" data-id="${id}">Excluir</button>` : ''}<span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="salvarCliente" data-id="${id || ''}">Salvar</button></div>`);
}
async function importarClientes() {
  const [f] = await escolherArquivo('.xlsx,.xls,.csv'); if (!f) return;
  let lista; try { lista = parseClientes(await lerPlanilha(f)); } catch (e) { return aviso('Clientes: ' + e.message, 6000); }
  const antes = D.clientes.length; lista.forEach(c => acharOuCriarCliente(c)); salvar(); render();
  aviso(`${lista.length} clientes lidos · ${D.clientes.length - antes} novos, demais atualizados ✓`, 4500);
}

/* ================== BACKUP ================== */
function vBackup() {
  const uso = (localStorage.getItem(CHAVE) || '').length + (localStorage.getItem(CHAVE_PROD) || '').length;
  return `<div class="cab-sec"><h2>Backup</h2><span class="sub">os dados ficam só neste navegador, neste computador</span></div>
  <div class="grade g2">
    <div class="card pad"><h3>⬇️ Fazer backup</h3><p class="mini" style="line-height:1.6">Baixa um arquivo com tudo: pedidos, NFs, parcelas, comissões, clientes, política, relatório comercial do dashboard e os PDFs dos pedidos. O botão <b>Baixar backup</b> grava na pasta <b>hipolabor/backups</b>, com data e hora no nome. Fica só o último: o anterior é apagado.</p>
      <p>${D.config.ultimoBackup ? `Último backup: <b>${new Date(D.config.ultimoBackup).toLocaleString('pt-BR')}</b>` : '<b style="color:var(--vermelho)">Nenhum backup feito ainda.</b>'}</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn prim" data-a="salvarTudo">💾 Salvar agora</button><button class="btn" data-a="exportar">⬇️ Baixar backup</button>${window.showSaveFilePicker ? '<button class="btn" data-a="trocarArquivoSalvar">📁 Salvar em outro arquivo</button>' : ''}</div>
      <p class="mini" style="margin-top:10px;line-height:1.6">${D.config.arquivoSalvar ? `Arquivo de salvamento: <b>${esc(D.config.arquivoSalvar)}</b>. ` : ''}O botão <b>💾 Salvar</b> do topo (ou <b>Ctrl+S</b>) grava os dados nesse arquivo; os PDFs ficam só na pasta <b>hipolabor/hipolabor_pdfs</b> e entram no <b>Baixar backup</b>. ${window.showSaveFilePicker ? 'No primeiro uso você escolhe a pasta; depois ele regrava o mesmo arquivo direto.' : 'Neste navegador o arquivo vai para a pasta de Downloads.'} Para voltar os dados, use "Restaurar backup" com esse arquivo.</p></div>
    <div class="card pad"><h3>⬆️ Restaurar backup</h3><p class="mini" style="line-height:1.6">Use para trocar de computador ou de navegador. <b>Substitui</b> tudo o que está aqui pelos dados do arquivo.</p><button class="btn" data-a="importarBackup">⬆️ Escolher arquivo de backup</button></div>
  </div>
  <div class="card pad" style="margin-top:16px"><h3>📦 O que está guardado</h3><div class="info-grid"><div><span>Pedidos</span>${D.pedidos.length}</div><div><span>Em montagem</span>${D.rascunhos.length}</div><div><span>Clientes</span>${D.clientes.length}</div><div><span>Linhas de comissão</span>${D.comissoes.length}</div><div><span>Produtos</span>${PROD.produtos.length}</div><div><span>Relatório comercial</span>${REL ? esc(REL.mes + '/' + REL.ano) : '—'}</div><div><span>Espaço usado</span>${(uso / 1024).toFixed(0)} KB + PDFs</div></div>
  <div style="margin-top:16px"><button class="btn perigo peq" data-a="apagarTudo">Apagar todos os dados da Hipolabor</button></div></div>`;
}
const blobParaDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
const dataURLParaBlob = (u) => { const [cab, b64] = u.split(','); const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: (cab.match(/data:([^;]+)/) || [])[1] || 'application/pdf' }); };
/* 14/12/2026: grava em hipolabor/backups; só vai para Downloads se não der para usar a pasta */
async function exportar(antesDeApagar = false) { // true: nome próprio, que a regra "fica só o último" nunca apaga
  const P = window.SCHIBELGS_PASTA, bk = P ? await P.abrirBackups('hipolabor', window.schibelgsSinc && schibelgsSinc.pasta()) : null;
  carregando(true, 'Preparando backup…');
  try {
    const pdfs = {}; const todos = await ARQ.todos(); // sem os PDFs não há backup completo: para aqui e avisa
    for (const [k, b] of Object.entries(todos)) pdfs[k] = await blobParaDataURL(b);
    D.config.ultimoBackup = new Date().toISOString(); salvar();
    const obj = { app: 'hipolabor-v2-backup', versao: 1, exportadoEm: D.config.ultimoBackup, dados: D, produtos: PROD, relcom: REL, pdfs, estoque: window.HIPO_ESTOQUE ? HIPO_ESTOQUE.paraBackup() : undefined };
    const h = new Date(), nome = `${antesDeApagar ? 'hipolabor-antes-de-apagar' : 'backup-hipolabor'}-${hoje()}_${String(h.getHours()).padStart(2, '0')}h${String(h.getMinutes()).padStart(2, '0')}.json`, arq = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    const gravado = bk ? await P.gravarBackup(bk, nome, arq) : '';
    const limpo = gravado && !antesDeApagar ? await P.apagarAnteriores(bk, gravado, 'backup-hipolabor-') : '';
    if (gravado) aviso(`✓ Backup gravado em hipolabor/backups: ${gravado}. ${limpo}`, 7000);
    else { baixar(nome, arq); aviso('⚠️ Não consegui usar a pasta hipolabor/backups. O backup foi para Downloads.', 9000); }
  } catch (e) { console.error(e); aviso('⚠️ O backup não foi feito. ' + (e.message || e), 9000); }
  finally { carregando(false); render(); }
}
async function importarBackup() {
  const [f] = await escolherArquivo('.json'); if (!f) return;
  let obj; try { obj = JSON.parse(await f.text()); } catch { return aviso('Arquivo inválido.'); }
  if (obj?.app !== 'hipolabor-v2-backup' || !obj.dados) return aviso('Este arquivo não é um backup do sistema Hipolabor.', 5000);
  if (!await confirmar(`Restaurar o backup de <b>${new Date(obj.exportadoEm).toLocaleString('pt-BR')}</b> (${obj.dados.pedidos?.length || 0} pedidos)?<br>Tudo o que está neste navegador será substituído.`, 'Restaurar', true)) return;
  carregando(true, 'Restaurando…');
  try {
    D = Object.assign(novoDados(), obj.dados, { config: Object.assign(novoDados().config, obj.dados.config || {}) });
    if (obj.produtos) PROD = obj.produtos;
    REL = obj.relcom || null; salvarRel(); invalidarBI();
    await ARQ.limpar().catch(() => {});
    for (const [k, u] of Object.entries(obj.pdfs || {})) await ARQ.put(k, dataURLParaBlob(u)).catch(() => {});
    if (window.HIPO_ESTOQUE && obj.estoque) await HIPO_ESTOQUE.receber(obj.estoque).catch(e => console.error(e)); // estoque: junta, não apaga histórico
    dadosAntigos = null; salvar(); salvarProdutos(); aviso('Backup restaurado ✓');
  } finally { carregando(false); location.hash = 'painel'; render(); }
}

/* ================== DADOS DO SISTEMA ANTERIOR ================== */
function perguntarDadosAntigos() {
  const n = Array.isArray(dadosAntigos?.pedidos) ? dadosAntigos.pedidos.length : 0;
  const m = modal(`<div class="m-topo">🆕 Sistema Hipolabor novo</div><div class="m-corpo">
    <div>Encontrei neste navegador os dados do <b>sistema anterior</b> da Hipolabor${n ? ` (${n} pedido${n > 1 ? 's' : ''})` : ''}. O sistema novo começa do zero, mas usa o mesmo lugar de armazenamento (é o que a capa lê).</div>
    <div class="aviso azul">Recomendo baixar uma cópia dos dados antigos antes, só por segurança.</div></div>
    <div class="m-rodape"><button class="btn" id="baixAnt">⬇️ Baixar cópia dos dados antigos</button><span class="esp"></span><button class="btn prim" id="okNovo">Começar do zero</button></div>`, 'estreito');
  m.oncancel = (e) => e.preventDefault();
  $('#baixAnt', m).onclick = () => baixar(`hipolabor-sistema-anterior-${hoje()}.json`, new Blob([JSON.stringify(dadosAntigos, null, 1)], { type: 'application/json' }));
  $('#okNovo', m).onclick = () => { dadosAntigos = null; salvar(); fecharModal(); aviso('Pronto! Sistema novo ativado.'); render(); };
}

/* =====================================================================
   DASHBOARD · SCHIBELGS | INTELIGÊNCIA COMERCIAL
   Fontes: política comercial (PROD) + relatório comercial em PDF (REL).
   Tudo roda neste computador; nada é enviado para fora.
   ===================================================================== */
const CHAVE_REL = 'hipo_v2_relcom';
let REL = null;
function carregarRel() { try { REL = JSON.parse(localStorage.getItem(CHAVE_REL) || 'null'); } catch { REL = null; } }
function salvarRel() { try { if (REL) localStorage.setItem(CHAVE_REL, JSON.stringify(REL)); else localStorage.removeItem(CHAVE_REL); return true; } catch { aviso('⚠️ Não consegui salvar o relatório comercial (espaço cheio).', 5000); return false; } }
/* cores do "Gerador de Paleta" a partir do verde Hipolabor #009E60 (análoga + tríade + complementar + tétrade) */
const COR = { verde: '#009E60', azul: '#036387', laranja: '#9E6000', vermelho: '#9E003E', roxo: '#60009E', ciano: '#00BDB1', amarelo: '#8D9E00', cinza: '#94A3B8', rosa: '#9E008D' };
const PALETA = [COR.verde, COR.azul, COR.laranja, COR.roxo, COR.ciano, COR.rosa, COR.amarelo, COR.vermelho];
const RADAR = {
  oportunidade: { ico: '🟢', nome: 'Oportunidade', cor: COR.verde, tag: 'verde', desc: 'Estoque disponível e sinais concretos de espaço para vender (critérios abaixo).' },
  destaque: { ico: '🔵', nome: 'Destaque', cor: COR.azul, tag: 'azul', desc: 'Produto incluído na política deste mês.' },
  atencao: { ico: '🟠', nome: 'Atenção', cor: COR.laranja, tag: 'amarelo', desc: 'Produto com aumento de preço.' },
  negociacao: { ico: '🔴', nome: 'Negociação', cor: COR.vermelho, tag: 'vermelho', desc: 'Produto com redução de preço: chance de recuperar vendas.' },
  monitorar: { ico: '⚪', nome: 'Monitorar', cor: COR.cinza, tag: 'cinza', desc: 'Sem sinal forte neste momento.' }
};
const CLASSE = { aumento: ['Aumento', 'vermelho'], reducao: ['Redução', 'verde'], inclusao: ['Inclusão', 'azul'], sem: ['Sem alteração', 'cinza'] };
const SIT_CMED = { dentro: ['Dentro da CMED', 'verde'], acima: ['Acima da CMED', 'vermelho'], indisponivel: ['CMED indisponível', 'amarelo'] };
const pctFmt = (v, casas = 1) => v == null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : '') + v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
const pctAbs = (v, casas = 1) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
const brl0 = (v) => v == null ? '—' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const nfmt = (v) => v == null ? '—' : (Number(v) || 0).toLocaleString('pt-BR');
const fonteTag = (t) => ({ fato: '<span class="ftag fato">FATO</span>', calc: '<span class="ftag calc">CÁLCULO</span>', rec: '<span class="ftag rec">RECOMENDAÇÃO</span>', inf: '<span class="ftag inf">INFERÊNCIA</span>' }[t] || '');
const nomeMes = (i) => ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][i];
const MES_IDX = { JAN: 0, FEV: 1, MAR: 2, ABR: 3, MAI: 4, JUN: 5, JUL: 6, AGO: 7, SET: 8, OUT: 9, NOV: 10, DEZ: 11 };
const primeiroToken = (s) => semAcento(s).split(' ')[0];

/* ---------- modelo cruzando política × relatório ---------- */
let _biCache = null, _biChave = '';
function bi() {
  const chave = (PROD.importadaEm || '') + '|' + (REL?.importadoEm || '') + '|' + PROD.produtos.length;
  if (_biCache && _biChave === chave) return _biCache;
  const idxCod = new Map();
  if (REL) for (const e of [...(REL.estoque || []), ...(REL.validade || [])]) if (e.codigo) idxCod.set(semAcento(e.produto), String(e.codigo));
  const cod = (n) => idxCod.get(semAcento(n));
  const R = new Map(); const g = (c) => { if (!R.has(c)) R.set(c, { pend: [], mapa: [] }); return R.get(c); };
  const semCod = new Set();
  if (REL) {
    const reg = (lista, k, multi) => (lista || []).forEach(x => { const c = x.codigo ? String(x.codigo) : cod(x.produto); if (!c) { semCod.add(x.produto); return; } if (multi) g(c)[k].push(x); else g(c)[k] = x; });
    reg(REL.historico?.itens, 'hist'); reg(REL.semestral?.itens, 'sem'); reg(REL.avaliacaoMes, 'aval'); reg(REL.estoque, 'est'); reg(REL.validade, 'val'); reg(REL.pendentes, 'pend', true); reg(REL.baixaFrequencia, 'baixa'); reg(REL.potencialRetorno, 'pot');
    (REL.mapa || []).forEach(m => m.itens.forEach(i => { const c = cod(i.produto); if (c) g(c).mapa.push({ ...i, cliente: m.cliente }); else semCod.add(i.produto); }));
  }
  const prods = PROD.produtos.map(p => {
    const r = R.get(p.codigo) || { pend: [], mapa: [] };
    const classe = /AUMENTO/.test(p.marca) ? 'aumento' : /REDU/.test(p.marca) ? 'reducao' : /INCLUS/.test(p.marca) ? 'inclusao' : 'sem';
    const prioOut = p.anterior != null ? Math.round(p.anterior * 1.1) : null;
    const varRS = prioOut != null ? r2(p.preco - prioOut) : null;
    const varPct = prioOut ? (p.preco / prioOut - 1) * 100 : null;
    const difBruta = p.anterior != null ? r2(p.preco - p.anterior) : null;
    const difBrutaPct = p.anterior ? (p.preco / p.anterior - 1) * 100 : null;
    const cmedNum = typeof p.cmed === 'number';
    const cmedSit = !cmedNum ? 'indisponivel' : p.preco > p.cmed ? 'acima' : 'dentro';
    const pctCmed = cmedNum && p.cmed ? p.preco / p.cmed * 100 : null;
    const h = r.hist, s = r.sem, e = r.est;
    const estoque = e ? e.total : (h ? h.estoque : null);
    const fat6 = h?.totFat ?? null, qtd6 = h?.totQtd ?? null;
    const precoMedio6 = fat6 && qtd6 ? fat6 / qtd6 : null;
    const desafio = [h?.classif, s?.classif, r.aval?.classif].some(x => /DESAFIO/i.test(x || ''));
    const fatParado = r2(r.mapa.reduce((a, m) => a + (m.fat || 0), 0));
    const pendValor = r2(r.pend.reduce((a, x) => a + (x.valor || 0), 0));
    const nome = p.concentracao && !semAcento(p.principio).replace(/\s/g, '').includes(semAcento(p.concentracao).replace(/\s/g, '')) ? `${p.principio} ${p.concentracao}` : p.principio;
    // critérios objetivos (cada um é um fato do relatório/planilha)
    const crit = [];
    if (estoque > 0) crit.push({ p: 2, t: `Estoque disponível: ${nfmt(estoque)} (relatório)` });
    if (desafio) crit.push({ p: 2, t: 'Classificado como "Produto Desafio" no relatório' });
    if (r.mapa.length) crit.push({ p: fatParado >= 20000 ? 3 : 2, t: `${r.mapa.length} cliente(s) compraram em ${REL?.periodoMapa || 'jun–ago'} e não compraram nos últimos 3 meses (${brl0(fatParado)})` });
    if (s && s.fatAnt > 0 && s.pctObj != null && s.pctObj < 100) crit.push({ p: s.pctObj < 60 ? 2 : 1, t: `Vendas do semestre em ${pctAbs(s.pctObj)} do mesmo semestre de ${(REL?.semestral?.periodos?.[0] || '').slice(-4)} (${brl0(s.fatAnt)} → ${brl0(s.fatAtual || 0)})` });
    if (h && h.freq != null && h.freq <= 2 && estoque > 0) crit.push({ p: 1, t: `Vendido em só ${h.freq} dos ${REL?.historico?.meses?.length || 6} meses` });
    if (!h?.totFat && estoque > 0 && REL) crit.push({ p: 1, t: 'Sem venda nos últimos 6 meses, com estoque' });
    if (classe === 'reducao') crit.push({ p: 2, t: `Redução de preço de ${pctFmt(varPct)}` });
    else if (classe === 'sem') crit.push({ p: 1, t: 'Preço sem aumento neste mês' });
    if (r.val && r.val.meses != null) crit.push({ p: 1, t: `Validade do estoque ${r.val.meses} meses (vence ${dt(r.val.validade)}): girar antes` });
    const score = estoque > 0 ? crit.reduce((a, c) => a + c.p, 0) : 0;
    const radar = classe === 'inclusao' ? 'destaque' : classe === 'reducao' ? 'negociacao' : classe === 'aumento' ? 'atencao' : (estoque > 0 && score >= 8 ? 'oportunidade' : 'monitorar');
    return { ...p, nome, cat: p.grupo, classe, prioOut, varRS, varPct, difBruta, difBrutaPct, cmedNum, cmedSit, pctCmed, folgaCmed: cmedNum ? r2(p.cmed - p.preco) : null, estoque, estNeg: estoque != null && estoque < 0, farolEst: e?.farol || '', quarentena: e?.quarentena ?? null, prevProducao: e?.prevProducao || '', fat6, qtd6, precoMedio6, freq: h?.freq ?? null, hist: h || null, sem: s || null, aval: r.aval || null, val: r.val || null, pend: r.pend, pendValor, mapa: r.mapa, fatParado, desafio, crit, score, radar, unidades: p.unidCaixa };
  });
  const foraPolitica = REL ? (REL.estoque || []).filter(e => !PROD.produtos.some(p => p.codigo === String(e.codigo))) : [];
  _biCache = { prods, R, cod, semCod: [...semCod], foraPolitica }; _biChave = chave;
  return _biCache;
}
function invalidarBI() { _biCache = null; }
const prodPorCod = (c) => bi().prods.find(p => p.codigo === String(c));

/* ---------- gráficos (Chart.js embutido) ---------- */
let _graf = [], _grafPend = [];
function graf(id, cfg, altura = 260) { _grafPend.push([id, cfg]); return `<div class="graf" style="height:${altura}px"><canvas id="${id}"></canvas></div>`; }
function montarGraficos() {
  _graf.forEach(c => { try { c.destroy(); } catch {} }); _graf = [];
  if (!window.Chart) { _grafPend = []; return; }
  for (const [id, cfg] of _grafPend) { const el = document.getElementById(id); if (el) _graf.push(new Chart(el, cfg)); }
  _grafPend = [];
}
function configurarChart() {
  if (!window.Chart) return;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.font.size = 12; Chart.defaults.color = '#566577';
  Chart.defaults.plugins.legend.labels.usePointStyle = true; Chart.defaults.maintainAspectRatio = false; Chart.defaults.animation.duration = 700;
  Chart.defaults.plugins.tooltip.backgroundColor = '#003D25'; Chart.defaults.plugins.tooltip.padding = 10; Chart.defaults.plugins.tooltip.cornerRadius = 10;
}
const tickBRL = { callback: (v) => 'R$ ' + (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil' : v) };
const ttBRL = { callbacks: { label: (c) => `${c.dataset.label ? c.dataset.label + ': ' : ''}${brl(c.parsed.y ?? c.parsed.x ?? c.parsed)}` } };

/* ---------- tabela ordenável e exportação ---------- */
UI.ord = UI.ord || {};
function tabelaOrd(id, cols, linhas, opc = {}) {
  const o = UI.ord[id] || opc.ordem || null;
  let rows = [...linhas];
  if (o) { const c = cols.find(c => c.k === o.k); if (c) rows.sort((a, b) => { const va = c.v ? c.v(a) : a[c.k], vb = c.v ? c.v(b) : b[c.k]; if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))) * (o.d === 'desc' ? -1 : 1); }); }
  const lim = opc.limite && !UI['tudo_' + id] ? opc.limite : Infinity;
  const vis = rows.slice(0, lim);
  return `<div class="tab-wrap"><table class="tord"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}" data-a="ordenar" data-t="${id}" data-k="${c.k}" title="Ordenar">${c.t}${o && o.k === c.k ? (o.d === 'desc' ? ' ▼' : ' ▲') : ''}</th>`).join('')}</tr></thead><tbody>
  ${vis.map(r => `<tr${opc.clique ? ` class="clica" ${opc.clique(r)}` : ''}>${cols.map(c => `<td class="${c.n ? 'n' : ''}${c.cls ? ' ' + c.cls : ''}">${c.f ? c.f(r) : esc(r[c.k] ?? '—')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="vazio">Nada encontrado.</td></tr>`}
  </tbody>${opc.rodape ? `<tfoot><tr>${opc.rodape}</tr></tfoot>` : ''}</table></div>${rows.length > lim ? `<div style="text-align:center;margin-top:10px"><button class="btn peq" data-a="verTudo" data-t="${id}">Ver todos os ${rows.length}</button></div>` : ''}`;
}
function exportarExcel(nome, cols, linhas) {
  const aoa = [cols.map(c => c.t.replace(/<[^>]+>/g, ''))].concat(linhas.map(r => cols.map(c => { const v = c.x ? c.x(r) : c.v ? c.v(r) : r[c.k]; return v == null ? '' : v; })));
  /* papel timbrado (capa/js/timbrado.js): razão social, CNPJ e endereço nas primeiras linhas */
  const TB = window.SCHIBELGS_TIMBRADO ? SCHIBELGS_TIMBRADO.linhasExcel() : [];
  const wb = XLSX.utils.book_new(); const ws = XLSX.utils.aoa_to_sheet(TB.concat(aoa));
  ws['!cols'] = cols.map((c, i) => ({ wch: Math.min(48, Math.max(10, ...aoa.slice(0, 200).map(r => String(r[i] ?? '').length))) }));
  if (TB.length) ws['!merges'] = TB.map((l, r) => l.length ? { s: { r, c: 0 }, e: { r, c: Math.max(0, cols.length - 1) } } : null).filter(Boolean);
  XLSX.utils.book_append_sheet(wb, ws, 'Relatório'); XLSX.writeFile(wb, nome.replace(/[^\w\- .]/g, '') + '.xlsx');
}
function imprimirTabela(titulo, cols, linhas, sub = '') {
  $('#impressao').innerHTML = `<div class="imp-cab"><img src="${LOGO_HIPO}" alt="" /><div><b style="font-size:15px">${esc(titulo)}</b><br>SCHIBELGS | INTELIGÊNCIA COMERCIAL · ${esc(sub)}</div><div class="dir">${new Date().toLocaleDateString('pt-BR')}<br>Uso interno · confidencial</div></div>
  <table><thead><tr>${cols.map(c => `<th>${c.t}</th>`).join('')}</tr></thead><tbody>${linhas.map(r => `<tr>${cols.map(c => `<td>${c.f ? c.f(r) : esc(r[c.k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  setTimeout(() => window.print(), 60);
}

/* ---------- estrutura da aba ---------- */
const DSUB = [['exec', '📊 Executivo'], ['precos', '💰 Preços & CMED'], ['radar', '🎯 Radar'], ['categorias', '📦 Categorias'], ['negociacao', '🧠 Central de negociação'], ['simulador', '🧮 Simulador'], ['estoque', '🏭 Estoque & pendências'], ['pesquisa', '🔎 Pesquisa'], ['relatorios', '📋 Relatórios'], ['consultor', '🤖 Consultor IA']];
function vDashboard(sub = 'exec', arg) {
  const semDados = !PROD.produtos.length && !REL;
  const head = `<div class="dash-hero"><div><div class="dash-marca">SCHIBELGS <span>|</span> INTELIGÊNCIA COMERCIAL</div>
    <div class="dash-fontes">${PROD.produtos.length ? `💊 Política <b>${esc(PROD.vigencia)}</b> · ${PROD.produtos.length} produtos` : '💊 Política não importada'} &nbsp;·&nbsp; ${REL ? `📄 Relatório comercial de <b>${esc(REL.mes || '')}/${esc(REL.ano || '')}</b> · atualizado em ${dt(REL.atualizadoEm)}` : '📄 Relatório comercial não importado'}</div></div>
    <div class="dash-acoes"><button class="btn" data-a="importarRelCom">📄 Importar relatório comercial (PDF)</button><button class="btn" data-a="importarPolitica">💊 Importar política (.xlsx)</button></div></div>
  <nav class="dsub">${DSUB.map(([k, t]) => `<a href="#dashboard/${k}" class="${k === sub ? 'on' : ''}">${t}</a>`).join('')}</nav>`;
  if (semDados) return head + `<div class="card pad vazio" style="font-size:15px">Para montar o dashboard, importe a <b>política comercial</b> (.xlsx) e o <b>relatório comercial</b> (PDF).<br><br><button class="btn prim" data-a="importarRelCom">📄 Importar relatório comercial</button> <button class="btn prim" data-a="importarPolitica">💊 Importar política</button></div>`;
  const V = { exec: dExec, precos: dPrecos, radar: dRadar, categorias: dCategorias, negociacao: () => dNegociacao(arg), simulador: dSimulador, estoque: dEstoque, pesquisa: dPesquisa, relatorios: () => dRelatorios(arg), consultor: dConsultor }[sub] || dExec;
  return head + `<div class="dash-corpo">${V()}</div>`;
}
const precisaRel = () => `<div class="aviso azul">📄 Esta parte usa o <b>relatório comercial</b> (PDF). <button class="btn peq" data-a="importarRelCom">Importar relatório</button></div>`;
const precisaPol = () => `<div class="aviso azul">💊 Esta parte usa a <b>política comercial</b>. <button class="btn peq" data-a="importarPolitica">Importar política</button></div>`;
const kpi = (rot, val, det = '', cls = '', extra = '') => `<div class="card kpi ${cls}" ${extra}><div class="rot">${rot}</div><div class="val">${val}</div><div class="det">${det}</div></div>`;
const barraPct = (v, cor = COR.verde) => `<div class="barra" style="margin:8px 0 4px"><i style="width:${Math.max(0, Math.min(100, v || 0))}%;background:${cor}"></i></div>`;
function serieMeses() {
  // rótulos da série longa: do mais antigo até o mês do relatório
  if (!REL?.serieMensal?.length) return [];
  const mi = MES_IDX[semAcento(REL.mes).slice(0, 3)]; const ano = Number(REL.ano);
  if (mi == null || !ano) return REL.serieMensal.map((s, i) => ({ rot: String(i + 1), v: s.valorMil }));
  const n = REL.serieMensal.length;
  return REL.serieMensal.map((s, i) => { const k = mi - (n - 1 - i); const y = ano + Math.floor(k / 12); const m = ((k % 12) + 12) % 12; return { rot: `${nomeMes(m)}/${String(y).slice(2)}`, v: s.valorMil, m, y }; });
}

/* ================== EXECUTIVO ================== */
function dExec() {
  const B = bi(), P = B.prods, R = REL?.resumo || {};
  const H = REL?.historico; const meses = H?.meses || [];
  const fatMeses = meses.map(m => H.total?.meses?.[m]?.fat ?? 0);
  const fat6 = fatMeses.reduce((a, b) => a + b, 0);
  const S = serieMeses(); const ult = S[S.length - 1]; const anoAnt = ult ? S.find(s => s.m === ult.m && s.y === ult.y - 1) : null;
  const cont = (k) => P.filter(p => p.radar === k).length;
  const top = [...P].filter(p => p.estoque > 0).sort((a, b) => b.score - a.score || b.fatParado - a.fatParado).slice(0, 6);
  const linhas = {}; (H?.itens || []).forEach(i => { linhas[i.linha || 'Outros'] = (linhas[i.linha || 'Outros'] || 0) + (i.totFat || 0); });
  const alertas = [];
  if (REL) {
    const neg = (REL.pendentes || []).filter(p => p.estoque < 0); if (neg.length) alertas.push(`<div class="aviso vermelho">🏭 ${neg.length} pendência(s) somando <b>${brl0(neg.reduce((a, p) => a + p.valor, 0))}</b> estão em produtos <b>sem saldo</b> em estoque. <a class="btn peq" href="#dashboard/estoque">Ver</a></div>`);
    (REL.analisePendencias || []).forEach(a => alertas.push(`<div class="aviso amarelo">📌 Pedido ${esc(a.pedido)} · ${esc(a.cliente)} · ${esc(a.produto)}: <b>${esc(a.acao)}</b> (${esc(a.status)}), liberação ${dt(a.liberacao)}.</div>`));
    if ((REL.validade || []).length) alertas.push(`<div class="aviso amarelo">⏳ ${REL.validade.length} produto(s) com validade ≤ 13 meses no estoque. <a class="btn peq" href="#dashboard/estoque">Ver</a></div>`);
    if (REL.avisos?.length) alertas.push(`<div class="aviso vermelho">⚠️ O leitor do relatório encontrou ${REL.avisos.length} inconsistência(s): ${REL.avisos.slice(0, 3).map(esc).join(' · ')}</div>`);
  }
  if (PROD.avisos?.length) alertas.push(`<div class="aviso azul">🔍 A planilha da política tem ${PROD.avisos.length} particularidade(s) (categoria sem título, CMED indisponível, campos vazios). <a class="btn peq" href="#dashboard/precos">Ver</a></div>`);
  if (B.foraPolitica.length) alertas.push(`<div class="aviso azul">📋 ${B.foraPolitica.length} produto(s) do relatório não estão na política ${esc(PROD.vigencia)}: ${B.foraPolitica.map(e => esc(e.produto)).join(', ')}.</div>`);
  return `
  ${REL ? `<div class="grade g4">
    ${kpi('💰 Faturado em ' + esc(REL.mes), brl0(R.faturado), `${barraPct(R.pctObjetivo)}<b>${pctAbs(R.pctObjetivo, 2)}</b> do objetivo de ${brl0(R.objetivo)}`, '')}
    ${kpi('📥 Pedido implantado', brl0(R.pedidoImplantado), `Pendente acumulado <b>${brl0(R.pedpendAcumulado)}</b> · do mês ${brl0(R.pedpendMensal)}`, 'azul')}
    ${kpi('🏭 Estoque disponível', brl0(R.estoqueDisponivel), `${barraPct(R.pctComEstoque, COR.azul)}<b>${pctAbs(R.pctComEstoque, 2)}</b> das vendas com estoque disponível`, 'azul')}
    ${kpi('📈 Faturamento 6 meses', brl0(fat6), anoAnt ? `${esc(ult.rot)}: ${nfmt(ult.v)} mil × ${esc(anoAnt.rot)}: ${nfmt(anoAnt.v)} mil <b style="color:${ult.v >= anoAnt.v ? COR.verde : COR.vermelho}">(${pctFmt((ult.v / anoAnt.v - 1) * 100)})</b> ${fonteTag('calc')}` : '', 'amarelo')}
  </div>` : precisaRel()}
  ${PROD.produtos.length ? `<div class="radar-cards">${Object.entries(RADAR).filter(([k]) => k !== 'monitorar').map(([k, r]) => `<a class="rcard" href="#dashboard/radar" data-a="radarFiltro" data-v="${k}" style="--c:${r.cor}"><span class="ico">${r.ico}</span><b>${cont(k)}</b><span>${r.nome}</span><small>${r.desc}</small></a>`).join('')}</div>` : precisaPol()}
  <div class="grade g2" style="margin-top:16px">
    ${REL ? `<div class="card pad"><h3>📊 Faturamento mensal (últimos ${meses.length} meses)</h3>${graf('gFatMes', { type: 'bar', data: { labels: meses.map(m => m.charAt(0) + m.slice(1).toLowerCase()), datasets: [{ label: 'Faturado', data: fatMeses, backgroundColor: fatMeses.map((v, i) => i === fatMeses.length - 1 ? COR.verde : 'rgba(3,99,135,.75)'), borderRadius: 8 }] }, options: { plugins: { legend: { display: false }, tooltip: ttBRL }, scales: { y: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, x: { grid: { display: false } } } } })}<div class="mini">Fonte: histórico de vendas do relatório (total por mês). Objetivo do mês atual: ${brl0(R.objetivo)}.</div></div>` : ''}
    ${S.length ? `<div class="card pad"><h3>📈 Tendência (${S.length} meses, R$ mil)</h3>${graf('gSerie', { type: 'line', data: { labels: S.map(s => s.rot), datasets: [{ label: 'R$ mil', data: S.map(s => s.v), borderColor: COR.azul, backgroundColor: 'rgba(3,99,135,.08)', fill: true, tension: .35, pointRadius: 3, pointBackgroundColor: S.map((s, i) => i === S.length - 1 ? COR.verde : COR.azul) }] }, options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `R$ ${c.parsed.y} mil` } } }, scales: { y: { grid: { color: '#EEF2F1' } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } } } } })}<div class="mini">Valores do gráfico do relatório, já arredondados em milhares. Meses contados para trás a partir de ${esc(REL.mes)}/${esc(REL.ano)}.</div></div>` : ''}
    ${REL?.rankingClientes?.length ? `<div class="card pad"><h3>🏆 Ranking de clientes (6 meses)</h3>${graf('gRank', { type: 'bar', data: { labels: REL.rankingClientes.map(c => c.cliente), datasets: [{ label: 'Faturado', data: REL.rankingClientes.map(c => c.valor), backgroundColor: REL.rankingClientes.map((c, i) => PALETA[i % PALETA.length]), borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => brl(c.parsed.x) } } }, scales: { x: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, y: { grid: { display: false } } } } }, 300)}<div class="mini">${REL.rankingClientes.length >= 2 ? `Os 2 maiores somam ${pctAbs((REL.rankingClientes[0].valor + REL.rankingClientes[1].valor) / REL.rankingClientes.reduce((a, c) => a + c.valor, 0) * 100)} do ranking. ${fonteTag('calc')}` : ''}</div></div>` : ''}
    ${Object.keys(linhas).length ? `<div class="card pad"><h3>🧪 Faturamento 6 meses por linha</h3>${graf('gLinha', { type: 'doughnut', data: { labels: Object.keys(linhas), datasets: [{ data: Object.values(linhas), backgroundColor: PALETA, borderWidth: 2, borderColor: '#fff' }] }, options: { cutout: '62%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${brl0(c.parsed)} (${pctAbs(c.parsed / Object.values(linhas).reduce((a, b) => a + b, 0) * 100)})` } } } } }, 300)}<div class="mini">Linha "Sólidos" do relatório = Comprimidos e cápsulas da política.</div></div>` : ''}
  </div>
  ${top.length ? `<div class="card pad" style="margin-top:16px"><h3>🎯 Onde estão as melhores oportunidades agora<a class="mais" href="#dashboard/radar">radar completo →</a></h3><div class="opp-grid">${top.map(cardOportunidade).join('')}</div></div>` : ''}
  ${alertas.length ? `<div class="card pad" style="margin-top:16px"><h3>🚨 Alertas importantes</h3><div class="pilha">${alertas.join('')}</div></div>` : ''}`;
}
function cardOportunidade(p) {
  const r = RADAR[p.radar];
  return `<div class="opp" style="--c:${r.cor}"><div class="opp-top"><span class="tag ${r.tag}">${r.ico} ${r.nome}</span><span class="score" title="Pontuação pelos critérios">${p.score} pts</span></div>
  <b class="opp-nome">${esc(p.nome)}</b><div class="mini">${esc(p.apresentacao)} · ${esc(p.cat)} · ${brl(p.preco)}/cx</div>
  <ul>${p.crit.slice(0, 4).map(c => `<li>${esc(c.t)}</li>`).join('')}</ul>
  <a class="btn peq" href="#dashboard/negociacao/${p.codigo}">🧠 Preparar negociação</a></div>`;
}

/* ================== PREÇOS & CMED ================== */
UI.fPreco = UI.fPreco || ''; UI.catPreco = UI.catPreco || '';
const COLS_PRECO = [
  { k: 'codigo', t: 'Código' }, { k: 'nome', t: 'Produto', f: r => `<b>${esc(r.nome)}</b><div class="mini">${esc(r.apresentacao)}</div>` }, { k: 'cat', t: 'Categoria' },
  { k: 'classe', t: 'Alteração', f: r => tag(CLASSE[r.classe][0], CLASSE[r.classe][1]), x: r => CLASSE[r.classe][0] },
  { k: 'anterior', t: 'Col. OUTUBRO', n: 1, f: r => r.anterior != null ? brl(r.anterior) : '—' },
  { k: 'prioOut', t: 'Prior. out. (+10%)', n: 1, f: r => r.prioOut != null ? brl(r.prioOut) : '—' },
  { k: 'preco', t: 'Prior. caixa', n: 1, f: r => `<b>${brl(r.preco)}</b>` },
  { k: 'varPct', t: 'Variação', n: 1, f: r => r.varPct == null ? '—' : `<b style="color:${r.varPct > 0.05 ? COR.vermelho : r.varPct < -0.05 ? COR.verde : 'inherit'}">${pctFmt(r.varPct)}</b><div class="mini">${r.varRS != null ? (r.varRS > 0 ? '+' : '') + brl(r.varRS) : ''}</div>` },
  { k: 'difBrutaPct', t: 'Dif. bruta × col.', n: 1, f: r => r.difBrutaPct == null ? '—' : `${pctFmt(r.difBrutaPct)}<div class="mini">${r.difBruta > 0 ? '+' : ''}${brl(r.difBruta)}</div>` },
  { k: 'precoUn', t: 'Prior. unid.', n: 1, f: r => r.precoUn != null ? 'R$ ' + r.precoUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—' },
  { k: 'cmed', t: 'CMED cx', n: 1, v: r => r.cmedNum ? r.cmed : null, f: r => r.cmedNum ? brl(r.cmed) : `<span class="tag amarelo">${esc(r.cmed ?? 'vazio')}</span>`, x: r => r.cmedNum ? r.cmed : (r.cmed ?? '') },
  { k: 'pctCmed', t: '% do teto CMED', n: 1, f: r => r.pctCmed == null ? '—' : pctAbs(r.pctCmed) },
  { k: 'folgaCmed', t: 'Folga até CMED', n: 1, f: r => r.folgaCmed == null ? '—' : brl(r.folgaCmed) },
  { k: 'cmedSit', t: 'Situação CMED', f: r => tag(SIT_CMED[r.cmedSit][0], SIT_CMED[r.cmedSit][1]) + (r.analise && r.analise !== 'Ok' ? `<div class="mini">planilha: ${esc(r.analise)}</div>` : ''), x: r => SIT_CMED[r.cmedSit][0] },
  { k: 'embarque', t: 'Embarque', n: 1 }, { k: 'unidCaixa', t: 'Un./cx', n: 1 }
];
function dPrecos() {
  if (!PROD.produtos.length) return precisaPol();
  const P = bi().prods;
  const F = { '': ['Todos', () => true], aumento: ['Aumento', p => p.classe === 'aumento'], reducao: ['Redução', p => p.classe === 'reducao'], inclusao: ['Inclusão', p => p.classe === 'inclusao'], sem: ['Sem alteração', p => p.classe === 'sem'], dentro: ['Dentro da CMED', p => p.cmedSit === 'dentro'], acima: ['Acima da CMED', p => p.cmedSit === 'acima'], indisponivel: ['CMED indisponível', p => p.cmedSit === 'indisponivel'] };
  const lista = P.filter(F[UI.fPreco][1]).filter(p => !UI.catPreco || p.cat === UI.catPreco);
  const var_ = P.filter(p => p.varPct != null && Math.abs(p.varPct) > 0.05).sort((a, b) => a.varPct - b.varPct);
  const cmed = P.filter(p => p.pctCmed != null).sort((a, b) => b.pctCmed - a.pctCmed);
  const cats = [...new Set(P.map(p => p.cat))];
  const comp = (UI.catPreco ? P.filter(p => p.cat === UI.catPreco) : P).slice().sort((a, b) => b.preco - a.preco).slice(0, 25);
  const card = (k, ico, cor) => `<a class="mkpi ${UI.fPreco === k ? 'on' : ''}" data-a="filtro" data-k="fPreco" data-v="${UI.fPreco === k ? '' : k}" style="--c:${cor}"><span>${ico} ${F[k][0]}</span><b>${P.filter(F[k][1]).length}</b></a>`;
  return `
  <div class="mkpis">${card('aumento', '📈', COR.vermelho)}${card('reducao', '📉', COR.verde)}${card('inclusao', '✨', COR.azul)}${card('sem', '➖', COR.cinza)}${card('dentro', '✅', COR.verde)}${card('acima', '⛔', COR.vermelho)}${card('indisponivel', '❔', COR.amarelo)}</div>
  <div class="aviso azul" style="margin:14px 0">${fonteTag('inf')} <div>Em <b>todos</b> os ${P.filter(p => p.classe === 'sem' && p.anterior != null).length} produtos sem marcação, o prioritário de novembro é exatamente a coluna <b>OUTUBRO + 10%</b>. Por isso a <b>Variação</b> compara com "OUTUBRO + 10%" (o prioritário equivalente de outubro) e confirma as marcações da planilha. A <b>diferença bruta</b> contra a coluna também aparece. Vale confirmar com a Hipolabor o que a coluna OUTUBRO representa.</div></div>
  <div class="grade g2">
    <div class="card pad"><h3>📉📈 Ranking de variações (% sobre o prioritário de outubro)</h3>${var_.length ? graf('gVar', { type: 'bar', data: { labels: var_.map(p => p.nome), datasets: [{ label: 'Variação %', data: var_.map(p => r2(p.varPct)), backgroundColor: var_.map(p => p.varPct < 0 ? COR.verde : COR.vermelho), borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => pctFmt(c.parsed.x) + ' · ' + brl(var_[c.dataIndex].prioOut) + ' → ' + brl(var_[c.dataIndex].preco) } } }, scales: { x: { ticks: { callback: v => v + '%' }, grid: { color: '#EEF2F1' } }, y: { grid: { display: false } } } } }, Math.max(220, var_.length * 28)) : '<div class="vazio">Nenhuma variação.</div>'}</div>
    <div class="card pad"><h3>🧾 Uso do teto CMED (preço prioritário ÷ CMED caixa)</h3>${graf('gCmed', { type: 'bar', data: { labels: cmed.slice(0, 15).map(p => p.nome), datasets: [{ label: '% do teto', data: cmed.slice(0, 15).map(p => r2(p.pctCmed)), backgroundColor: cmed.slice(0, 15).map(p => p.pctCmed > 100 ? COR.vermelho : p.pctCmed > 70 ? COR.laranja : COR.azul), borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => pctAbs(c.parsed.x) + ' · prior. ' + brl(cmed[c.dataIndex].preco) + ' × CMED ' + brl(cmed[c.dataIndex].cmed) } } }, scales: { x: { max: 100, ticks: { callback: v => v + '%' }, grid: { color: '#EEF2F1' } }, y: { grid: { display: false } } } } }, 420)}<div class="mini">Os 15 produtos que mais se aproximam do teto CMED. Nenhum preço com CMED numérica está acima do teto. ${P.filter(p => p.cmedSit === 'indisponivel').length} produto(s) sem CMED numérica não entram.</div></div>
  </div>
  <div class="card pad" style="margin-top:16px"><h3>💲 Comparativo de preços (prioritário por caixa${UI.catPreco ? ' · ' + esc(UI.catPreco) : ''}, 25 maiores)</h3>
    <div class="filtros" style="margin-bottom:10px"><button class="f ${!UI.catPreco ? 'on' : ''}" data-a="filtro" data-k="catPreco" data-v="">Todas</button>${cats.map(c => `<button class="f ${UI.catPreco === c ? 'on' : ''}" data-a="filtro" data-k="catPreco" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${graf('gComp', { type: 'bar', data: { labels: comp.map(p => p.nome), datasets: [{ label: 'Prioritário caixa', data: comp.map(p => p.preco), backgroundColor: COR.verde, borderRadius: 5 }, { label: 'Prioritário por unidade × 100', data: comp.map(p => r2((p.precoUn || 0) * 100)), backgroundColor: 'rgba(3,99,135,.55)', borderRadius: 5, hidden: true }] }, options: { plugins: { tooltip: ttBRL }, scales: { y: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, x: { grid: { display: false }, ticks: { maxRotation: 60, minRotation: 40, autoSkip: false, font: { size: 10 } } } } } }, 330)}
  </div>
  <div class="card" style="margin-top:16px"><div class="cab-sec" style="padding:14px 16px 0"><h3 style="margin:0">Tabela de preços ${UI.fPreco ? '· ' + F[UI.fPreco][0] : ''}${UI.catPreco ? ' · ' + esc(UI.catPreco) : ''} <span class="mini">(${lista.length})</span></h3><div class="acoes"><button class="btn peq" data-a="expRel" data-r="precos" data-fmt="xlsx">⬇️ Excel</button><button class="btn peq" data-a="expRel" data-r="precos" data-fmt="pdf">🖨️ PDF</button></div></div>
  ${tabelaOrd('tPrecos', COLS_PRECO, lista, { limite: 20, clique: r => `data-a="irNegociar" data-id="${r.codigo}"` })}</div>
  ${PROD.avisos?.length ? `<div class="card pad" style="margin-top:16px"><h3>🔍 Particularidades encontradas na planilha <span class="mini">(nenhum dado foi alterado)</span></h3><div class="pilha">${PROD.avisos.map(a => `<div class="aviso ${a.tipo === 'regra' ? 'azul' : a.tipo === 'cmed' ? 'amarelo' : 'amarelo'}">${fonteTag(a.tipo === 'regra' ? 'calc' : 'fato')} <div>${esc(a.msg)}</div></div>`).join('')}${PROD.lembretes ? `<div class="aviso azul"><div>📌 <b>Regras da própria planilha:</b><br>${esc(PROD.lembretes).replace(/\n/g, '<br>')}</div></div>` : ''}</div></div>` : ''}`;
}

/* ================== RADAR ================== */
UI.fRadar = UI.fRadar || '';
function dRadar() {
  if (!PROD.produtos.length) return precisaPol();
  const P = bi().prods;
  const lista = P.filter(p => !UI.fRadar || p.radar === UI.fRadar).sort((a, b) => b.score - a.score || (b.fatParado - a.fatParado));
  const reat = (REL?.mapa || []).flatMap(m => m.itens.map(i => ({ ...i, cliente: m.cliente, p: prodPorCod(bi().cod(i.produto)) }))).sort((a, b) => (b.fat || 0) - (a.fat || 0));
  const prioridade = P.filter(p => p.estoque > 0 || !REL).sort((a, b) => b.score - a.score || b.fatParado - a.fatParado).slice(0, 15);
  return `
  <div class="radar-cards">${Object.entries(RADAR).map(([k, r]) => `<a class="rcard ${UI.fRadar === k ? 'on' : ''}" data-a="filtro" data-k="fRadar" data-v="${UI.fRadar === k ? '' : k}" style="--c:${r.cor}"><span class="ico">${r.ico}</span><b>${P.filter(p => p.radar === k).length}</b><span>${r.nome}</span><small>${r.desc}</small></a>`).join('')}</div>
  <div class="aviso azul" style="margin:14px 0"><div><b>Como o 🟢 Oportunidade é calculado</b> ${fonteTag('calc')}: só entram produtos <b>com estoque disponível</b> no relatório, sem marcação de aumento/inclusão/redução, e com <b>8 pontos ou mais</b> somando: estoque disponível (2) · Produto Desafio (2) · clientes que pararam de comprar (2, ou 3 se ≥ R$ 20 mil) · vendas do semestre abaixo do mesmo semestre do ano anterior (1, ou 2 se abaixo de 60%) · baixa frequência ou sem venda em 6 meses (1) · preço sem aumento (1) ou com redução (2) · validade ≤ 13 meses (1).<br>⚠️ Redução de preço não significa margem maior: sem custos e condições de cada operação, a planilha não permite avaliar rentabilidade.</div></div>
  <div class="card pad"><h3>⭐ Lista prioritária para apresentar aos compradores <span class="mini">(15 maiores pontuações com estoque)</span><span class="mais"><button class="btn peq" data-a="expRel" data-r="oportunidades" data-fmt="xlsx">⬇️ Excel</button></span></h3>
    <div class="tab-wrap"><table><thead><tr><th>#</th><th>Produto</th><th>Radar</th><th class="n">Pontos</th><th class="n">Prior. cx</th><th class="n">Estoque</th><th>Por que merece atenção (fatos)</th><th></th></tr></thead><tbody>
    ${prioridade.map((p, i) => `<tr><td class="forte">${i + 1}</td><td><b>${esc(p.nome)}</b><div class="mini">${esc(p.apresentacao)} · ${esc(p.cat)}</div></td><td>${tag(RADAR[p.radar].ico + ' ' + RADAR[p.radar].nome, RADAR[p.radar].tag)}</td><td class="n forte">${p.score}</td><td class="n">${brl(p.preco)}</td><td class="n">${nfmt(p.estoque)}</td><td class="mini">${p.crit.map(c => esc(c.t)).join(' · ')}</td><td><a class="btn peq" href="#dashboard/negociacao/${p.codigo}">🧠</a></td></tr>`).join('')}
    </tbody></table></div></div>
  <div class="card pad" style="margin-top:16px"><h3>${UI.fRadar ? RADAR[UI.fRadar].ico + ' ' + RADAR[UI.fRadar].nome : 'Todos os produtos'} <span class="mini">(${lista.length})</span></h3><div class="opp-grid">${lista.map(cardOportunidade).join('') || '<div class="vazio">Nenhum produto nesta classe.</div>'}</div></div>
  ${reat.length ? `<div class="card pad" style="margin-top:16px"><h3>🔁 Clientes para reativar <span class="mini">compraram em ${esc(REL.periodoMapa)} e não compraram nos últimos 3 meses</span><span class="mais"><button class="btn peq" data-a="expRel" data-r="reativar" data-fmt="xlsx">⬇️ Excel</button></span></h3>
    ${tabelaOrd('tReat', [{ k: 'cliente', t: 'Cliente' }, { k: 'produto', t: 'Produto', f: r => `<b>${esc(r.produto)}</b>${/DESAFIO/i.test(r.classif) ? ' ' + tag('Desafio', 'roxo') : ''}` }, { k: 'fat', t: 'Comprou (R$)', n: 1, f: r => brl0(r.fat) }, { k: 'qtd', t: 'Qtd', n: 1, f: r => nfmt(r.qtd) }, { k: 'estoque', t: 'Estoque', n: 1, f: r => nfmt(r.estoque) }, { k: 'radar', t: 'Radar', v: r => r.p?.radar || '', f: r => r.p ? tag(RADAR[r.p.radar].ico + ' ' + RADAR[r.p.radar].nome, RADAR[r.p.radar].tag) : '<span class="mini">fora da política</span>' }, { k: 'preco', t: 'Prior. cx hoje', n: 1, v: r => r.p?.preco, f: r => r.p ? brl(r.p.preco) + (r.p.classe !== 'sem' ? `<div class="mini">${CLASSE[r.p.classe][0].toLowerCase()} ${pctFmt(r.p.varPct)}</div>` : '') : '—' }], reat, { limite: 25, ordem: { k: 'fat', d: 'desc' } })}</div>` : ''}`;
}

/* ================== CATEGORIAS ================== */
function dCategorias() {
  if (!PROD.produtos.length) return precisaPol();
  const P = bi().prods;
  const ORD = ['Injetáveis', 'Comprimidos e cápsulas', 'Líquidos', 'Semissólidos'];
  const cats = [...new Set([...ORD.filter(c => P.some(p => p.cat === c)), ...P.map(p => p.cat)])];
  const linhaRel = { 'Comprimidos e cápsulas': 'Sólidos' };
  const H = REL?.historico; const meses = H?.meses || [];
  const fatLinha = (c) => (H?.itens || []).filter(i => semAcento(i.linha) === semAcento(linhaRel[c] || c));
  const info = cats.map(c => { const L = P.filter(p => p.cat === c); const pr = L.map(p => p.preco); const f = fatLinha(c); return { c, L, n: L.length, aum: L.filter(p => p.classe === 'aumento').length, red: L.filter(p => p.classe === 'reducao').length, inc: L.filter(p => p.classe === 'inclusao').length, sem: L.filter(p => p.classe === 'sem').length, media: pr.reduce((a, b) => a + b, 0) / (pr.length || 1), min: Math.min(...pr), max: Math.max(...pr), fat6: f.reduce((a, i) => a + (i.totFat || 0), 0), porMes: meses.map(m => f.reduce((a, i) => a + (i.meses[m]?.fat || 0), 0)), top: L.filter(p => p.estoque > 0 || !REL).sort((a, b) => b.score - a.score).slice(0, 3) }; });
  return `
  <div class="grade g4">${info.map((x, i) => `<div class="card kpi" style="--c:${PALETA[i]}"><div class="rot">${['💉', '💊', '🧴', '🧪'][i] || '📦'} ${esc(x.c)}</div><div class="val">${x.n} <span style="font-size:14px;color:var(--texto-2)">produtos</span></div><div class="det">📈 ${x.aum} aumento · 📉 ${x.red} redução · ✨ ${x.inc} inclusão · ➖ ${x.sem} sem alteração<br>Preço cx: média ${brl(x.media)} (de ${brl(x.min)} a ${brl(x.max)}) ${fonteTag('calc')}${REL ? `<br>Faturado 6 meses: <b>${brl0(x.fat6)}</b>` : ''}</div></div>`).join('')}</div>
  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>🔀 Alterações de preço por categoria</h3>${graf('gCatAlt', { type: 'bar', data: { labels: info.map(x => x.c), datasets: [{ label: 'Aumento', data: info.map(x => x.aum), backgroundColor: COR.vermelho, borderRadius: 5 }, { label: 'Redução', data: info.map(x => x.red), backgroundColor: COR.verde, borderRadius: 5 }, { label: 'Inclusão', data: info.map(x => x.inc), backgroundColor: COR.azul, borderRadius: 5 }, { label: 'Sem alteração', data: info.map(x => x.sem), backgroundColor: '#CBD5E1', borderRadius: 5 }] }, options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, grid: { color: '#EEF2F1' } } } } })}</div>
    ${REL ? `<div class="card pad"><h3>📊 Faturamento por categoria · mês a mês</h3>${graf('gCatMes', { type: 'bar', data: { labels: meses.map(m => m.charAt(0) + m.slice(1).toLowerCase()), datasets: info.map((x, i) => ({ label: x.c, data: x.porMes, backgroundColor: PALETA[i], borderRadius: 4 })) }, options: { plugins: { tooltip: ttBRL }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: tickBRL, grid: { color: '#EEF2F1' } } } } })}<div class="mini">Somente produtos do histórico do relatório (linha "Sólidos" = Comprimidos e cápsulas).</div></div>` : ''}
    <div class="card pad"><h3>💲 Faixa de preço por categoria (caixa)</h3>${graf('gCatPreco', { type: 'bar', data: { labels: info.map(x => x.c), datasets: [{ label: 'Mínimo', data: info.map(x => x.min), backgroundColor: 'rgba(0,158,96,.45)', borderRadius: 5 }, { label: 'Média', data: info.map(x => r2(x.media)), backgroundColor: COR.verde, borderRadius: 5 }, { label: 'Máximo', data: info.map(x => x.max), backgroundColor: COR.azul, borderRadius: 5 }] }, options: { plugins: { tooltip: ttBRL }, scales: { y: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, x: { grid: { display: false } } } } })}</div>
    <div class="card pad"><h3>🎯 Principais oportunidades por categoria</h3>${info.map(x => `<div style="margin-bottom:12px"><b>${esc(x.c)}</b>${x.top.length ? `<ul class="lista-op">${x.top.map(p => `<li><a href="#dashboard/negociacao/${p.codigo}">${esc(p.nome)}</a> ${tag(RADAR[p.radar].ico + ' ' + p.score + ' pts', RADAR[p.radar].tag)}<div class="mini">${esc(p.crit.slice(0, 2).map(c => c.t).join(' · '))}</div></li>`).join('')}</ul>` : '<div class="mini">Nenhum produto com estoque.</div>'}</div>`).join('')}</div>
  </div>
  <div class="card" style="margin-top:16px"><div class="cab-sec" style="padding:14px 16px 0"><h3 style="margin:0">Produtos por categoria</h3><div class="acoes"><button class="btn peq" data-a="expRel" data-r="categorias" data-fmt="xlsx">⬇️ Excel</button><button class="btn peq" data-a="expRel" data-r="categorias" data-fmt="pdf">🖨️ PDF</button></div></div>${tabelaOrd('tCat', relatorioDef('categorias').cols, relatorioDef('categorias').rows(), { clique: r => `data-a="irNegociar" data-id="${r.codigo}"`, ordem: { k: 'cat', d: 'asc' } })}</div>`;
}

/* ================== AÇÕES ================== */
const pedidoDe = (id) => D.pedidos.find(x => x.id === id);
const ACOES = {
  fecharModal: () => fecharModal(),
  filtro: (b) => { UI[b.dataset.k] = b.dataset.v; render(); },
  importarPdf: async () => importarPdfs(await escolherArquivo('application/pdf,.pdf', true)),
  novoRascunho: (b, e) => { e.preventDefault(); novoRascunho(); },
  abrirRascunho: (b, e) => { if (e.target.closest('button')) return; location.hash = 'montar/' + b.dataset.id; },
  excluirRascunho: async (b) => { if (!await confirmar('Excluir este pedido em montagem?', 'Excluir', true)) return; D.rascunhos = D.rascunhos.filter(x => x.id !== b.dataset.id); salvar(); location.hash = 'montar'; render(); },
  abrirPedido: (b) => { location.hash = 'pedido/' + b.dataset.id; },
  editarPedido: (b) => { location.hash = 'editar/' + b.dataset.id; },
  abrirPdf: async (b) => { let blob; try { blob = await ARQ.get(b.dataset.id); } catch (e) { console.warn(e); return aviso('⚠️ Não consegui abrir o PDF. ' + (e.message || e), 8000); } if (!blob) return aviso('PDF não encontrado na pasta hipolabor/hipolabor_pdfs.', 5000); window.open(URL.createObjectURL(blob), '_blank'); },
  anexarPdf: async (b) => { const [f] = await escolherArquivo('application/pdf,.pdf'); if (!f) return; const p = pedidoDe(b.dataset.id); await ARQ.put(p.id, new Blob([await f.arrayBuffer()], { type: 'application/pdf' })); p.temPdf = true; p.pdfNome = f.name; salvar(); aviso('PDF anexado ✓'); render(); },
  cancelarPedido: async (b) => { const p = pedidoDe(b.dataset.id); if (!p.cancelado && !await confirmar('Cancelar este pedido? Ele sai dos totais e da previsão de comissão (dá para reativar depois).', 'Cancelar pedido', true)) return; p.cancelado = !p.cancelado; salvar(); render(); },
  excluirPedido: async (b) => { const p = pedidoDe(b.dataset.id); if (!await confirmar(`Excluir definitivamente o pedido ${esc(p.numero || '')}${p.notas?.length ? ` e suas ${p.notas.length} NF(s)` : ''}? Não dá para desfazer.`, 'Excluir', true)) return; D.pedidos = D.pedidos.filter(x => x.id !== p.id); ARQ.del(p.id).catch(() => {}); vincularComissoes(); salvar(); location.hash = 'pedidos'; },
  lancarNF: (b) => abrirNF(b.dataset.id, null),
  editarNF: (b) => abrirNF(b.dataset.id, b.dataset.nf),
  excluirNF: async (b) => { const p = pedidoDe(b.dataset.id); const nf = p.notas.find(n => n.id === b.dataset.nf); if (!await confirmar(`Excluir a NF ${esc(nf.numero)} e suas parcelas?`, 'Excluir', true)) return; p.notas = p.notas.filter(n => n.id !== nf.id); if (p.origem === 'avulso' && !p.notas.length) { D.pedidos = D.pedidos.filter(x => x.id !== p.id); location.hash = 'pedidos'; } vincularComissoes(); salvar(); render(); },
  salvarNF: () => salvarNF(),
  nfAvulsa: () => abrirNfAvulsa(),
  salvarNfAvulsa: () => salvarNfAvulsa(),
  cadastrarNfRel: (b) => {
    const ls = D.comissoes.filter(c => c.ciclo === b.dataset.ciclo && soDig(c.nf) === soDig(b.dataset.nf));
    const l = ls[0]; const todas = D.comissoes.filter(c => soDig(c.nf) === soDig(b.dataset.nf) && !c.dup);
    abrirNfAvulsa({ abrev: (D.clientes.find(c => semAcento(c.abrev) === semAcento(l.abrev))?.abrev) || l.abrev, erp: l.pedidoErp, nf: l.nf, serie: l.serie, emissao: l.emissao, dica: `No relatório: parcela(s) ${[...new Set(todas.map(x => x.par))].sort().join(', ')} já pagas, com base de <b>${brl(l.base)}</b> cada (venc. ${todas.map(x => dtCurta(x.vencimento)).join(', ')}). Informe a condição de pagamento e o valor total da NF: as parcelas pagas são marcadas sozinhas.` });
  },
  marcarPago: (b) => marcarPago(b.dataset),
  confirmarPago: (b) => { const v = $('#pgData').value; if (!v) return aviso('Informe a data.'); const p = pedidoDe(b.dataset.p); const pa = p.notas.find(n => n.id === b.dataset.nf).parcelas.find(x => x.id === b.dataset.pa); pa.pagoEm = v; pa.fonte = 'manual'; salvar(); fecharModal(); aviso(`Parcela paga ✓ comissão recebe em ${dtPag(infoCiclo(cicloDe(v)))}`); render(); },
  desfazerPago: async (b) => { const p = pedidoDe(b.dataset.p); const pa = p.notas.find(n => n.id === b.dataset.nf).parcelas.find(x => x.id === b.dataset.pa); if (pa.fonte === 'relatório' && !await confirmar('Esta parcela foi marcada como paga pelo relatório da Hipolabor. Desfazer mesmo assim?', 'Desfazer')) return; pa.pagoEm = ''; pa.fonte = ''; D.comissoes.forEach(c => { if (c.vinc?.parcelaId === pa.id) c.vinc = null; }); salvar(); render(); },
  verCiclo: (b, e) => { e.preventDefault(); UI.ciclo = b.dataset.id; if (location.hash !== '#comissao') location.hash = 'comissao'; else render(); },
  importarRelatorio: () => importarRelatorio(),
  importarPolitica: () => importarPolitica(),
  importarClientes: () => importarClientes(),
  editarCliente: (b) => editarCliente(b.dataset.id || null),
  salvarCliente: (b) => {
    const v = {}; $$('[data-cli]').forEach(i => v[i.dataset.cli] = i.value.trim());
    if (!v.nome && !v.abrev) return aviso('Informe o nome do cliente.');
    v.cnpj = soDig(v.cnpj); v.uf = v.uf.toUpperCase();
    if (v.cnpj && D.clientes.some(c => c.id !== b.dataset.id && soDig(c.cnpj) === v.cnpj)) return aviso('Já existe um cliente com esse CNPJ.');
    let c = b.dataset.id ? cliente(b.dataset.id) : null;
    if (c && c.abrev && !v.abrev) recusarAbrev(c, c.abrev); // apagou o nome no relatório na mão: não reaprender
    if (c) Object.assign(c, v); else { c = { id: uid(), ...v }; D.clientes.push(c); }
    salvar(); fecharModal(); aviso('Cliente salvo ✓');
    if (_cbCliente) { const cb = _cbCliente; _cbCliente = null; cb(c); } else render();
  },
  /* Consulta o CNPJ na BrasilAPI (dados públicos da Receita) e preenche a ficha aberta (07/12/2026).
     Só envia o CNPJ, só quando o usuário clica; CPF nunca é enviado. Nada é gravado até clicar em Salvar. */
  consultarCnpj: async (b) => {
    const campo = (k) => $(`#modal [data-cli="${k}"]`), res = $('#cnpjRes');
    const cnpj = soDig((campo('cnpj') || {}).value);
    if (cnpj.length !== 14) return aviso(cnpj.length === 11 ? 'CPF não é consultado na internet. Só CNPJ (14 dígitos).' : 'Digite o CNPJ completo (14 dígitos) no campo CNPJ/CPF.');
    b.disabled = true; res.textContent = 'Consultando…';
    try {
      let j;
      try { j = await buscarCnpj(cnpj); }
      catch (e) { if (e.codigo === 404) throw e; res.textContent = 'O serviço pediu uma pausa; tentando de novo em 5 s…'; await new Promise(r => setTimeout(r, 5000)); j = await buscarCnpj(cnpj); }
      /* situação cadastral: vai para a ficha (campos escondidos) e é gravada junto ao clicar em Salvar */
      campo('situacaoCnpj').value = j.descricao_situacao_cadastral || ''; campo('situacaoCnpjDe').value = cnpj; campo('situacaoEm').value = hoje();
      const por = (k, v, sempre) => { const i = campo(k); if (i && v && (sempre || !i.value.trim())) i.value = v; };
      const end = [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' ') + (j.numero ? ', ' + j.numero : '') + (j.complemento ? ' - ' + j.complemento : '');
      por('cidade', j.municipio, true); por('uf', j.uf, true);
      por('nome', j.razao_social); por('endereco', end.trim()); por('bairro', j.bairro);
      por('cep', j.cep ? String(j.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2') : ''); por('fone', j.ddd_telefone_1); por('email', (j.email || '').toLowerCase());
      res.innerHTML = `✓ ${esc(j.municipio || '')}/${esc(j.uf || '')}${j.descricao_situacao_cadastral ? ' · situação: <b>' + esc(j.descricao_situacao_cadastral) + '</b>' : ''} · confira e clique em <b>Salvar</b>`;
    } catch (e) {
      res.textContent = '';
      aviso('Consulta do CNPJ: ' + (e.message === 'Failed to fetch' ? 'sem internet ou o serviço está fora do ar.' : e.message), 6000);
    } finally { b.disabled = false; }
  },
  /* Verifica a situação (ativa / não ativa) de todos os CNPJs da lista (07/12/2026).
     Só com clique e confirmação; envia só o CNPJ (nunca CPF) à BrasilAPI; grava só a situação e a data. */
  verificarCnpjs: async () => {
    const todos = D.clientes.filter(c => soDig(c.cnpj).length === 14);
    if (!todos.length) return aviso('Nenhum cliente com CNPJ de 14 dígitos.');
    const faltam = todos.filter(c => !situacaoValida(c));
    const lista = faltam.length ? faltam : todos;
    if (!await confirmar(`Consultar na internet a situação de <b>${lista.length} CNPJ(s)</b>${faltam.length && faltam.length < todos.length ? ` (os que ainda não foram verificados; ${todos.length - faltam.length} já estão)` : ''}?<br><br>O sistema envia <b>só o número do CNPJ</b> à BrasilAPI (dados públicos da Receita Federal). CPF não é enviado. Leva cerca de ${Math.max(1, Math.ceil(lista.length * 2 / 60))} minuto(s); deixe esta tela aberta até terminar.`, 'Consultar')) return;
    let ok = 0, falhas = 0, seguidas = 0; const inativos = [];
    const espera = (ms) => new Promise(r => setTimeout(r, ms));
    try {
      for (let i = 0; i < lista.length; i++) {
        const c = lista[i], cnpj = soDig(c.cnpj);
        carregando(true, `Consultando CNPJ ${i + 1} de ${lista.length}…`);
        let j = null;
        /* a BrasilAPI limita consultas seguidas (o navegador mostra como "sem conexão"): espera e tenta de novo */
        for (let t = 0; t < 4 && !j; t++) {
          try { j = await buscarCnpj(cnpj); }
          catch (e) {
            if (e.codigo === 404) { j = { descricao_situacao_cadastral: 'NÃO ENCONTRADO' }; break; }
            const s = [5, 10, 20, 0][t]; if (!s) break;
            carregando(true, `Consultando CNPJ ${i + 1} de ${lista.length}… o serviço pediu uma pausa, tentando de novo em ${s} s`);
            await espera(s * 1000);
          }
        }
        if (!j) { falhas++; if (++seguidas >= 3) throw new Error('parou'); continue; }
        seguidas = 0;
        c.situacaoCnpj = j.descricao_situacao_cadastral || ''; c.situacaoCnpjDe = cnpj; c.situacaoEm = hoje(); ok++;
        if (!cnpjAtivo(c)) inativos.push(c.nome || c.abrev);
        if (ok % 20 === 0) salvar();
        await espera(1500);
      }
    } catch (e) { aviso('Consulta interrompida: sem internet ou o serviço está fora do ar. O que já foi consultado ficou gravado; clique de novo mais tarde para continuar de onde parou.', 9000); }
    finally { carregando(false); salvar(); render(); }
    if (ok || falhas) aviso(`Situação dos CNPJs: ${ok} consultado(s)${inativos.length ? ` · ✕ ${inativos.length} NÃO ativo(s): ${inativos.slice(0, 5).join(', ')}${inativos.length > 5 ? '…' : ''}` : ' · todos ativos ✓'}${falhas ? ` · ${falhas} sem resposta (tente de novo depois)` : ''}`, 9000);
  },
  /* apaga o "Nome no relatório" errado (07/12/2026). Não mexe em pedidos, NFs, parcelas nem comissão. */
  limparAbrev: async (b) => {
    const c = cliente(b.dataset.id); if (!c || !c.abrev) return;
    if (!await confirmar(`Apagar o nome no relatório "${esc(c.abrev)}" do cliente ${esc(c.nome || '(sem razão social)')}?<br><br>O cliente, os pedidos e os valores continuam iguais. O sistema não vai colocar esse nome de novo neste cliente.`, 'Apagar o nome', true)) return;
    const nome = c.abrev; recusarAbrev(c, nome); c.abrev = ''; salvar(); render(); aviso(`Nome "${nome}" apagado ✓`);
  },
  /* Excluir linha de cliente sem razão social (07/12/2026). Os pedidos/rascunhos dela passam para o cliente escolhido:
     nenhum valor, NF, parcela ou comissão muda — só de qual cliente eles são. */
  excluirLinhaCliente: (b) => {
    const o = cliente(b.dataset.id); if (!o) return;
    const ps = D.pedidos.filter(p => p.clienteId === o.id), rs = D.rascunhos.filter(p => p.clienteId === o.id);
    const tot = ps.filter(p => !p.cancelado).reduce((s, p) => s + (infoPedido(p).total || infoPedido(p).totalNF), 0);
    const rotulo = o.nome || o.abrev || '(sem nome)';
    const pal = semAcento(o.nome || o.abrev).split(/[\s\-.]+/)[0] || '';
    const alvos = D.clientes.filter(c => c.id !== o.id && c.nome).sort((a, c) => a.nome.localeCompare(c.nome));
    const sug = pal.length >= 3 ? alvos.filter(c => semAcento(c.nome).split(/[\s\-.]+/)[0] === pal) : [];
    const pre = sug.length === 1 ? sug[0].id : '';
    const opc = (c) => `<option value="${c.id}" ${c.id === pre ? 'selected' : ''}>${c.cod ? 'cód. ' + esc(c.cod) + ' · ' : ''}${esc(c.nome)}${c.cnpj ? ' · ' + esc(fmtCnpj(c.cnpj)) : ''}</option>`;
    const temPed = ps.length || rs.length;
    modal(`<div class="m-topo">🗑 Excluir "${esc(rotulo)}"<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo" style="line-height:1.6">
      <p>${o.nome ? `Cliente <b>${esc(o.nome)}</b>${o.cod ? ' · cód. ' + esc(o.cod) : ''}${o.cnpj ? ' · ' + esc(fmtCnpj(o.cnpj)) : ''}${o.abrev ? ' · no relatório: ' + esc(o.abrev) : ''}.` : `Esta linha não tem razão social: é só o nome <b>${esc(o.abrev || '—')}</b>, que veio do relatório.`}</p>
      ${temPed ? `<p>Tem <b>${ps.length} pedido(s)</b> (${brl(tot)})${rs.length ? ` e ${rs.length} pedido(s) em montagem` : ''}. Para não perder nada, eles passam para o cliente abaixo. <b>Valores, NFs, parcelas e comissão não mudam.</b></p>
      <label class="campo">Procurar o cliente que vai receber os pedidos<input class="inp" id="exlBusca" placeholder="Digite o código (ex.: 25454), o nome ou o CNPJ" autocomplete="off" /></label>
      <label class="campo" style="margin-top:8px">Passar os pedidos para<select class="inp" id="exlAlvo"><option value="">— escolha o cliente —</option>${sug.length ? `<optgroup label="Sugeridos">${sug.map(opc).join('')}</optgroup><optgroup label="Todos">` : ''}${alvos.map(opc).join('')}${sug.length ? '</optgroup>' : ''}</select></label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="exlAbrev" /> <span id="exlAbrevTxt"></span></label>` : '<p>Ela não tem pedidos. Pode excluir sem afetar nada.</p>'}
    </div><div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn perigo" data-a="confirmarExcluirLinha" data-id="${o.id}">Excluir linha</button></div>`);
    if (temPed) {
      const sel = $('#exlAlvo'), ck = $('#exlAbrev'), tx = $('#exlAbrevTxt');
      const atual = () => { const t = cliente(sel.value); ck.disabled = !t || !o.abrev; ck.checked = !!(t && o.abrev && !t.abrev); tx.innerHTML = t && o.abrev ? `Usar <b>${esc(o.abrev)}</b> como "Nome no relatório" de ${esc(t.nome)}${t.abrev ? ` (hoje está <b>${esc(t.abrev)}</b>)` : ''}` : 'Escolha o cliente acima.'; };
      sel.onchange = atual; atual();
      /* procura: deixa na lista só quem bate com o texto; código exato já fica escolhido */
      $('#exlBusca').oninput = (e) => {
        const q = semAcento(e.target.value);
        const lista = BUSCA.registros(alvos, e.target.value, c => [c.cod, c.nome, c.abrev, c.cnpj].join(' '));
        const exato = lista.find(c => c.cod && semAcento(c.cod) === q);
        const escolhido = exato ? exato.id : (lista.length === 1 && !lista.aprox ? lista[0].id : (lista.some(c => c.id === sel.value) ? sel.value : ''));
        sel.innerHTML = `<option value="">${lista.length ? '— escolha o cliente —' : '— nenhum cliente com esse texto —'}</option>` + lista.map(c => opc(c).replace(' selected', '')).join('');
        sel.value = escolhido; atual();
      };
    }
  },
  confirmarExcluirLinha: (b) => {
    const o = cliente(b.dataset.id); if (!o) return fecharModal();
    const ps = D.pedidos.filter(p => p.clienteId === o.id), rs = D.rascunhos.filter(p => p.clienteId === o.id);
    let t = null;
    if (ps.length || rs.length) {
      t = cliente(($('#exlAlvo') || {}).value); if (!t) return aviso('Escolha para qual cliente vão os pedidos.');
      ps.forEach(p => p.clienteId = t.id); rs.forEach(p => p.clienteId = t.id);
      if (($('#exlAbrev') || {}).checked && o.abrev) t.abrev = o.abrev;
    }
    D.clientes = D.clientes.filter(c => c.id !== o.id);
    salvar(); fecharModal(); render();
    const rot = o.nome || o.abrev || '';
    aviso(t ? `"${rot}" excluído ✓ · ${ps.length + rs.length} pedido(s) passaram para ${t.cod ? 'cód. ' + t.cod + ' · ' : ''}${t.nome}` : `"${rot}" excluído ✓`, 6000);
  },
  excluirCliente: async (b) => { if (!await confirmar('Excluir este cliente?', 'Excluir', true)) return; D.clientes = D.clientes.filter(c => c.id !== b.dataset.id); salvar(); fecharModal(); render(); },
  removerItem: (b) => {
    const o = objEditor(b.dataset.id, b.dataset.tipo); const k = Number(b.dataset.k);
    o.itens.splice(k, 1);
    if (b.dataset.tipo === 'pedido') for (const nf of o.notas || []) nf.itens = (nf.itens || []).filter(x => x.i !== k).map(x => ({ ...x, i: x.i > k ? x.i - 1 : x.i }));
    o.atualizadoEm = new Date().toISOString(); salvar(); render();
  },
  imprimir: (b) => imprimir(objEditor(b.dataset.id, 'rascunho')),
  copiarTexto: async (b) => { const ok = await copiar(textoPedido(objEditor(b.dataset.id, 'rascunho'))); aviso(ok ? 'Texto do pedido copiado ✓' : 'Não consegui copiar.'); },
  registrarPedido: (b) => registrarPedido(objEditor(b.dataset.id, 'rascunho')),
  confirmarRegistro: (b) => {
    const o = objEditor(b.dataset.id, 'rascunho'); const num = $('#regNum').value.trim();
    if (!num) return aviso('Informe o número do pedido.');
    if (D.pedidos.some(p => String(p.numero) === num)) return aviso('Já existe um pedido com esse número.');
    const p = { id: uid(), numero: num, erp: '', data: $('#regData').value || hoje(), clienteId: o.clienteId, itens: o.itens.map(x => ({ ...x })), condicao: o.condicao, total: totalItens(o.itens), obs: o.obs, origem: 'manual', cancelado: false, comissaoPct: D.config.comissaoPct, notas: [], criadoEm: new Date().toISOString() };
    D.pedidos.push(p); D.rascunhos = D.rascunhos.filter(x => x.id !== o.id); salvar(); fecharModal(); aviso(`Pedido ${num} registrado ✓`); location.hash = 'pedido/' + p.id;
  },
  exportar: () => exportar(),
  importarBackup: () => importarBackup(),
  apagarTudo: async () => {
    if (!await confirmar('Apagar <b>todos</b> os dados da Hipolabor neste navegador (pedidos, NFs, comissões, clientes, produtos, relatório comercial e PDFs)?', 'Apagar tudo', true)) return;
    if (!await confirmar('Tem certeza? Sem backup, não tem volta.', 'Sim, apagar', true)) return;
    D = novoDados(); PROD = { vigencia: '', importadaEm: null, arquivo: '', produtos: [] }; localStorage.removeItem(CHAVE_PROD); REL = null; salvarRel(); invalidarBI(); await ARQ.limpar().catch(() => {}); salvar(); aviso('Dados apagados.'); location.hash = 'painel'; render();
  }
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const f = ACOES[b.dataset.a]; if (!f) return;
  f(b, e);
});

/* ---------- campos ---------- */
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.ui) { UI[t.dataset.ui] = t.value; render(); return; }
  if (t.dataset.ed) {
    const ed = editorAtual(); if (!ed?.o) return; const it = ed.o.itens[Number(t.dataset.k)];
    it[t.dataset.ed] = t.dataset.ed === 'qtd' ? Math.max(0, Math.round(Number(t.value) || 0)) : t.dataset.ed === 'preco' ? numIn(t.value) : t.value;
    ed.o.atualizadoEm = new Date().toISOString();
    if (ed.tipo === 'pedido') ed.o.total = totalItens(ed.o.itens);
    $('#edT' + t.dataset.k).textContent = brl((+it.qtd || 0) * (+it.preco || 0));
    $('#edTot').textContent = brl(totalItens(ed.o.itens)); $('#edCx').textContent = nInt(ed.o.itens.reduce((s, x) => s + (+x.qtd || 0), 0));
    $('#edAl').innerHTML = htmlAlertasEditor(ed.o); salvarDepois(); return;
  }
  if (t.dataset.edc && t.tagName !== 'SELECT') { const ed = editorAtual(); if (!ed?.o) return; ed.o[t.dataset.edc] = t.value; ed.o.atualizadoEm = new Date().toISOString(); salvarDepois(); return; }
  if (t.dataset.nff && NFE) {
    const f = t.dataset.nff;
    NFE[f] = (f === 'valor' || f === 'base') ? (f === 'base' && !t.value.trim() ? null : numIn(t.value)) : t.value;
    if (f === 'valor') NFE.valorManual = true;
    if (f === 'base') NFE.baseManual = NFE.base != null;
    if (['valor', 'base', 'emissao', 'condicao'].includes(f)) { recalcNF(true); $('#nfParcelas').innerHTML = htmlParcelasNF(); const p = pedidoDe(NFE.pedidoId); const c = $('#nfCom'); if (c) c.textContent = comNFE(); }
    return;
  }
  if (t.dataset.nfq != null && NFE) {
    NFE.qtds[Number(t.dataset.nfq)] = Math.max(0, Math.round(Number(t.value) || 0)); NFE.valorManual = false; recalcNF(true);
    $('#nfValor').value = n2(NFE.valor); $('#nfParcelas').innerHTML = htmlParcelasNF(); const b = $('#nfBase'); if (b && !NFE.baseManual) b.value = NFE.base != null ? n2(NFE.base) : ''; const c = $('#nfCom'); if (c) c.textContent = comNFE();
  }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'edAdd') {
    const ed = editorAtual(); if (!ed?.o) return;
    const cod = (t.value.match(/^\s*(\d{5,})/) || [])[1]; const pr = cod && produto(cod);
    if (!pr) { if (t.value.trim()) aviso('Escolha um produto da lista.'); return; }
    if (ed.o.itens.some(x => x.codigo === pr.codigo) && !confirm('Este produto já está no pedido. Adicionar outra linha?')) { t.value = ''; return; }
    ed.o.itens.push({ codigo: pr.codigo, descricao: nomeProduto(pr), qtd: pr.embarque || 1, preco: pr.preco, prevFat: '' });
    ed.o.atualizadoEm = new Date().toISOString(); if (ed.tipo === 'pedido') ed.o.total = totalItens(ed.o.itens);
    salvar(); render(); const q = $('#edq' + (ed.o.itens.length - 1)); if (q) { q.focus(); q.select(); }
    return;
  }
  if (t.dataset.edc && t.tagName === 'SELECT') {
    const ed = editorAtual(); if (!ed?.o) return;
    if (t.value === '__novo') { t.value = ed.o.clienteId || ''; editarCliente(null, (c) => { ed.o.clienteId = c.id; salvar(); render(); }); return; }
    ed.o.clienteId = t.value; ed.o.atualizadoEm = new Date().toISOString(); salvar(); return;
  }
  if (t.dataset.ed === 'preco') { t.value = n2(numIn(t.value)); salvar(); }
  if (t.dataset.nfp != null && NFE) { const x = NFE.parcelas[Number(t.dataset.nfp)]; x[t.dataset.c] = t.dataset.c === 'valor' ? r2(numIn(t.value)) : t.value; $('#nfParcelas').innerHTML = htmlParcelasNF(); }
  if (t.dataset.nff === 'valor' && NFE) t.value = n2(NFE.valor);
  if (t.dataset.nff === 'base' && NFE && NFE.base != null) t.value = n2(NFE.base);
  if (t.dataset.nfpg != null && NFE) { const x = NFE.parcelas[Number(t.dataset.nfpg)]; x.pagoEm = t.checked ? (x.vencimento < hoje() ? x.vencimento : hoje()) : ''; x.fonte = t.checked ? 'manual' : ''; $('#nfParcelas').innerHTML = htmlParcelasNF(); }
});

/* ---------- arrastar PDF / planilha ---------- */
window.addEventListener('dragover', (e) => { e.preventDefault(); const z = e.target.closest?.('[data-zona]'); $$('[data-zona]').forEach(x => x.classList.toggle('sobre', x === z)); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $$('[data-zona]').forEach(x => x.classList.remove('sobre')); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); $$('[data-zona]').forEach(x => x.classList.remove('sobre'));
  const fs = [...(e.dataTransfer?.files || [])]; if (!fs.length) return;
  const pdfs = fs.filter(f => /\.pdf$/i.test(f.name));
  if (pdfs.length) return importarPdfs(pdfs);
  aviso('Solte aqui o PDF do pedido. Planilhas: use os botões de importar.');
});


/* ================== CENTRAL DE NEGOCIAÇÃO ================== */
function dNegociacao(codigo) {
  if (!PROD.produtos.length) return precisaPol();
  const P = bi().prods;
  const p = codigo ? prodPorCod(codigo) : null;
  const sel = `<div class="card pad"><label class="campo">Escolha o medicamento<input class="inp" id="negBusca" list="dlNeg" placeholder="🔎 Digite código, princípio ativo ou referência…" value="${p ? esc(p.codigo + ' · ' + p.nome + ' · ' + p.apresentacao) : ''}" /></label><datalist id="dlNeg">${P.map(x => `<option value="${x.codigo} · ${esc(x.nome)} · ${esc(x.apresentacao)}">${esc(x.referencia || '')}</option>`).join('')}</datalist></div>`;
  if (!p) return sel + `<div class="card pad vazio" style="margin-top:16px">Escolha um medicamento para ver preços, histórico, estoque, clientes e a abordagem sugerida.</div>`;
  const r = RADAR[p.radar]; const H = REL?.historico; const meses = H?.meses || [];
  const hm = p.hist ? meses.map(m => p.hist.meses[m] || {}) : [];
  const precoMedioUlt = hm.length ? [...hm].reverse().find(x => x.preco)?.preco : null;
  const campo = (t, v) => `<div><span>${t}</span>${v}</div>`;
  /* abordagem e argumentos: só fatos da planilha e do relatório */
  const abord = [];
  if (p.classe === 'reducao') abord.push(`Comece pela <b>redução de preço</b>: o prioritário caiu de ${brl(p.prioOut)} para <b>${brl(p.preco)}</b> por caixa (${pctFmt(p.varPct)}). É o argumento mais forte para retomar volume.`);
  if (p.classe === 'aumento') abord.push(`Antecipe o <b>aumento</b>: o prioritário passou de ${brl(p.prioOut)} para <b>${brl(p.preco)}</b> (${pctFmt(p.varPct)}). Informe o comprador com transparência e apresente os fatos abaixo (folga até a CMED, estoque disponível).`);
  if (p.classe === 'inclusao') abord.push(`Apresente como <b>novidade da política</b> ${esc(PROD.vigencia)}: produto incluído neste mês, a ${brl(p.preco)} por caixa.`);
  if (p.mapa.length) abord.push(`Priorize quem <b>parou de comprar</b>: ${p.mapa.slice(0, 4).map(m => `${esc(m.cliente.split(' ').slice(0, 3).join(' '))} (${brl0(m.fat)} em ${esc(REL.periodoMapa)})`).join(', ')}${p.mapa.length > 4 ? ` e mais ${p.mapa.length - 4}` : ''}.`);
  if (p.estoque > 0) abord.push(`Há <b>estoque disponível</b> (${nfmt(p.estoque)})${p.val ? `, mas com <b>validade de ${p.val.meses} meses</b> (até ${dt(p.val.validade)}): confirme a validade mínima que o cliente aceita` : ''}.`);
  else if (p.estNeg) abord.push(`<b>Sem saldo</b> em estoque (${nfmt(p.estoque)}). Pela política, item com estoque negativo exige <b>mínimo de R$ 5.000,00</b> no pedido${p.prevProducao ? `; previsão de produção: ${dt(p.prevProducao)}` : ''}.`);
  if (p.embarque) abord.push(`Proponha quantidades em <b>múltiplos de ${p.embarque} caixas</b> (caixa de embarque). Fora disso, a política pede preço maior.`);
  if (p.sem && p.sem.fatAnt > 0 && p.sem.pctObj < 100) abord.push(`O produto vendeu <b>${pctAbs(p.sem.pctObj)}</b> do mesmo semestre do ano anterior (${brl0(p.sem.fatAnt)} → ${brl0(p.sem.fatAtual || 0)}): há espaço para recuperar.`);
  if (!abord.length) abord.push('Sem sinal específico no relatório. Use os argumentos objetivos abaixo.');
  const args = [];
  args.push(`Preço prioritário <b>${brl(p.preco)}</b> por caixa${p.precoUn != null ? ` (R$ ${p.precoUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} por unidade, ${p.unidCaixa} unidades/cx)` : ''}.`);
  if (p.cmedNum) args.push(`Preço equivale a <b>${pctAbs(p.pctCmed)}</b> do teto CMED da caixa (${brl(p.cmed)}): folga de ${brl(p.folgaCmed)} por caixa.`);
  else args.push(`CMED não disponível na planilha (${esc(p.cmed ?? 'vazio')}). Não use o teto como argumento.`);
  if (p.referencia) args.push(`Medicamento de referência informado na planilha: <b>${esc(p.referencia)}</b>${p.fabricante ? ` (${esc(p.fabricante)})` : ''}.`);
  if (p.desafio) args.push('Produto Desafio da Hipolabor no relatório.');
  if (precoMedioUlt) args.push(`Preço médio praticado no último mês com venda: ${brl(precoMedioUlt)} por caixa (relatório).`);
  return sel + `
  <div class="neg-cab card pad" style="--c:${r.cor}"><div><span class="tag ${r.tag}">${r.ico} ${r.nome} · ${p.score} pts</span> ${tag(CLASSE[p.classe][0], CLASSE[p.classe][1])} ${tag(SIT_CMED[p.cmedSit][0], SIT_CMED[p.cmedSit][1])}${p.desafio ? ' ' + tag('Produto Desafio', 'roxo') : ''}
    <h2 style="margin:8px 0 2px">${esc(p.nome)}</h2><div class="sub">${esc(p.apresentacao)} · código ${esc(p.codigo)} · ${esc(p.cat)}</div></div>
    <div class="neg-preco"><span>Prioritário caixa</span><b>${brl(p.preco)}</b>${p.varPct != null ? `<span style="color:${p.varPct > 0.05 ? COR.vermelho : p.varPct < -0.05 ? COR.verde : 'var(--texto-2)'}">${pctFmt(p.varPct)} vs outubro</span>` : '<span>novo na política</span>'}</div></div>
  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>📋 Ficha do produto ${fonteTag('fato')}</h3><div class="info-grid">
      ${campo('Princípio ativo', esc(p.principio))}${campo('Concentração', esc(p.concentracao))}${campo('Apresentação', esc(p.apresentacao))}${campo('Fabricante (referência)', esc(p.fabricante || '—'))}
      ${campo('Medicamento de referência', esc(p.referencia || '—'))}${campo('Coluna OUTUBRO', p.anterior != null ? brl(p.anterior) : '—')}${campo('Prioritário out. (+10%)', p.prioOut != null ? brl(p.prioOut) : '—')}${campo('Prioritário caixa', `<b>${brl(p.preco)}</b>`)}
      ${campo('Variação', p.varPct != null ? `${pctFmt(p.varPct)} (${p.varRS > 0 ? '+' : ''}${brl(p.varRS)})` : '—')}${campo('Preço por unidade', p.precoUn != null ? 'R$ ' + p.precoUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—')}${campo('Embarque', p.embarque ? p.embarque + ' cx' : '—')}${campo('Unidades por caixa', p.unidCaixa ?? '—')}
      ${campo('CMED caixa', p.cmedNum ? brl(p.cmed) : esc(p.cmed ?? '—'))}${campo('CMED unidade', p.cmedUn != null ? 'R$ ' + p.cmedUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—')}${campo('Estoque (relatório)', p.estoque != null ? `${nfmt(p.estoque)} ${p.farolEst}` : '—')}${campo('Validade baixa', p.val ? `${dt(p.val.validade)} (${p.val.meses} meses)` : 'não')}
    </div></div>
    <div class="card pad"><h3>💬 Abordagem sugerida ${fonteTag('rec')}</h3><ol class="abord">${abord.map(a => `<li>${a}</li>`).join('')}</ol>
      <h3 style="margin-top:14px">✅ Argumentos objetivos ${fonteTag('fato')}</h3><ul class="abord">${args.map(a => `<li>${a}</li>`).join('')}</ul>
      <div class="mini">Nada aqui foi inventado: são dados da planilha e do relatório. Condições de pagamento e aprovação dependem da Hipolabor.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn prim" data-a="simAdd" data-id="${p.codigo}">🧮 Adicionar ao simulador</button><button class="btn" data-a="copiarNeg" data-id="${p.codigo}">📋 Copiar resumo</button></div></div>
    ${p.hist ? `<div class="card pad"><h3>📈 Vendas mês a mês (relatório)</h3>${graf('gNegMes', { data: { labels: meses.map(m => m.charAt(0) + m.slice(1).toLowerCase()), datasets: [{ type: 'bar', label: 'Faturado', data: hm.map(x => x.fat || 0), backgroundColor: 'rgba(0,158,96,.75)', borderRadius: 6, yAxisID: 'y' }, { type: 'line', label: 'Preço médio cx', data: hm.map(x => x.preco ?? null), borderColor: COR.laranja, backgroundColor: COR.laranja, tension: .3, spanGaps: true, yAxisID: 'y1' }] }, options: { plugins: { tooltip: ttBRL }, scales: { y: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, y1: { position: 'right', grid: { display: false }, ticks: { callback: v => 'R$ ' + v } }, x: { grid: { display: false } } } } })}<div class="mini">6 meses: ${brl0(p.fat6)} · ${nfmt(p.qtd6)} cx · preço médio ${p.precoMedio6 ? brl(p.precoMedio6) : '—'} ${fonteTag('calc')} · vendido em ${p.freq ?? 0} de ${meses.length} meses.</div></div>` : (REL ? `<div class="card pad"><h3>📈 Vendas</h3><div class="vazio">Sem vendas nos últimos 6 meses no relatório.</div></div>` : precisaRel())}
    <div class="card pad"><h3>💲 Comparação de preços da caixa</h3>${graf('gNegPreco', { type: 'bar', data: { labels: ['Col. OUTUBRO', 'Prior. outubro (+10%)', 'Prioritário atual', 'Preço médio 6m', 'CMED caixa'], datasets: [{ data: [p.anterior, p.prioOut, p.preco, p.precoMedio6 ? r2(p.precoMedio6) : null, p.cmedNum ? p.cmed : null], backgroundColor: [COR.cinza, COR.ciano, COR.verde, COR.laranja, COR.roxo], borderRadius: 8 }] }, options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => brl(c.parsed.y) } } }, scales: { y: { ticks: tickBRL, grid: { color: '#EEF2F1' } }, x: { grid: { display: false } } } } })}</div>
  </div>
  ${p.mapa.length || p.pend.length ? `<div class="grade g2" style="margin-top:16px">
    ${p.mapa.length ? `<div class="card pad"><h3>🔁 Clientes que pararam de comprar</h3><table><thead><tr><th>Cliente</th><th class="n">Comprou</th><th class="n">Qtd</th></tr></thead><tbody>${p.mapa.sort((a, b) => b.fat - a.fat).map(m => `<tr><td>${esc(m.cliente)}</td><td class="n">${brl0(m.fat)}</td><td class="n">${nfmt(m.qtd)}</td></tr>`).join('')}</tbody></table><div class="mini">Período ${esc(REL.periodoMapa)}, sem faturamento nos últimos 3 meses.</div></div>` : ''}
    ${p.pend.length ? `<div class="card pad"><h3>⏳ Pedidos pendentes deste produto</h3><table><thead><tr><th>Cliente</th><th class="n">Pendência</th><th class="n">Valor</th><th>Prev. fat.</th></tr></thead><tbody>${p.pend.map(x => `<tr><td>${esc(x.cliente)}</td><td class="n">${nfmt(x.pendencia)}</td><td class="n">${brl0(x.valor)}</td><td>${dt(x.prevFat)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  </div>` : ''}`;
}
