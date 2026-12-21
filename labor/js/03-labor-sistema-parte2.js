async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); return true; }
  catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
}
function registrarPedido(o) {
  if (!o.clienteId) return aviso('Escolha o cliente primeiro.');
  if (!o.itens.length) return aviso('Adicione os itens primeiro.');
  modal(`<div class="m-topo">✓ Registrar como pedido<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="aviso azul">O ideal é <b>importar o PDF</b> depois de digitar o pedido no sistema da Labor: ele vem com o número oficial. Registre aqui só se não for ter o PDF.</div>
    <div class="linha-campos"><label class="campo">Nº do pedido (Labor)<input class="inp" id="regNum" /></label><label class="campo">Data<input class="inp" type="date" id="regData" value="${hoje()}" /></label></div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="confirmarRegistro" data-id="${o.id}">Registrar</button></div>`, 'estreito');
}

/* ================== RECEBIMENTOS ================== */
function vRecebimentos() {
  const h = hoje();
  const F = { aberto: ['A vencer', x => !x.pa.pagoEm], semana: ['Vencem em 7 dias', x => !x.pa.pagoEm && x.pa.vencimento >= h && x.pa.vencimento <= addDias(h, 7)], pagas: ['Já pagas', x => x.pa.pagoEm], todas: ['Todas', () => true] };
  const todas = todasParcelas();
  const lista = BUSCA.registros(todas.filter(F[UI.fRec][1]), UI.bRec, x => [nomeCliente(x.p.clienteId), curtoCliente(x.p.clienteId), x.nf.numero, x.p.numero, x.p.erp].join(' '), { campo: 'bRec', base: todas }).sort((a, c) => UI.fRec === 'pagas' ? c.pa.pagoEm.localeCompare(a.pa.pagoEm) : a.pa.vencimento.localeCompare(c.pa.vencimento));
  return `<div class="cab-sec"><h2>Recebimentos</h2><span class="sub">parcelas dos pedidos · cliente paga no vencimento → comissão no mês seguinte</span><div class="acoes"></div></div>
  <div class="cab-sec"><div class="filtros">${Object.entries(F).map(([k, [t]]) => `<button class="f ${UI.fRec === k ? 'on' : ''}" data-a="filtro" data-k="fRec" data-v="${k}">${t} <span style="opacity:.7">${todas.filter(F[k][1]).length}</span></button>`).join('')}</div><input class="inp busca" id="bRec" data-ui="bRec" placeholder="🔎 Cliente ou pedido" value="${esc(UI.bRec)}" style="margin-left:auto" /></div>
  <div class="card">${tabelaParcelas(lista)}</div>`;
}
function marcarPago(ds) {
  const p = D.pedidos.find(x => x.id === ds.p), nf = p.notas.find(n => n.id === ds.nf), pa = nf.parcelas.find(x => x.id === ds.pa);
  modal(`<div class="m-topo">✓ Parcela paga<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div>${esc(curtoCliente(p.clienteId))} · pedido ${esc(p.numero)} parcela ${esc(pa.n)} · <b>${brl(pa.valor)}</b> · venc. ${dt(pa.vencimento)}</div>
    <label class="campo">Data em que o cliente pagou (liquidação)<input class="inp" type="date" id="pgData" value="${pa.vencimento < hoje() ? hoje() : pa.vencimento}" max="${hoje()}" /></label>
    <div class="mini" id="pgCiclo"></div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" data-a="confirmarPago" data-p="${p.id}" data-nf="${nf.id}" data-pa="${pa.id}">Confirmar</button></div>`, 'estreito');
  const upd = () => { const v = $('#pgData').value; $('#pgCiclo').textContent = v ? `Comissão de ${brl(comPa(p, nf, pa))} entra no ciclo ${nomeCiclo(infoCiclo(cicloDe(v)))} → recebe em ${dtPag(infoCiclo(cicloDe(v)))}.` : ''; };
  $('#pgData').addEventListener('input', upd); upd();
}

/* ================== COMISSÃO ================== */
function vComissao() {
  const M = mapaCiclos(), h = hoje();
  const ciclos = [...M.values()].filter(c => c.relN || c.sisN || c.prevN || c.id === cicloDe(h)).sort((a, b) => b.id.localeCompare(a.id));
  if (!UI.ciclo || !M.has(UI.ciclo)) UI.ciclo = (ciclos.find(c => c.temRel && c.situacao !== 'Pago') || ciclos.find(c => c.temRel) || M.get(cicloDe(h))).id;
  const ult = [...D.relatorios].sort((a, b) => b.importadoEm.localeCompare(a.importadoEm))[0];
  const ano = h.slice(0, 4);
  const recAno = r2(ciclos.filter(c => c.pag.startsWith(ano) && c.pag <= h).reduce((s, c) => s + c.estimado, 0));
  return `<div class="cab-sec"><h2>Comissão</h2><span class="sub">${n2(D.config.comissaoPct).replace(',00', '')}% sobre o valor pago · liquidações de 27 a 26 · pagamento dia 10</span><div class="acoes"><button class="btn prim" data-a="importarRelatorio">📥 Importar relatório da Labor</button></div></div>
  <div class="grade g4">${cartoesComissao(M)}
    <div class="card kpi"><div class="rot">📥 Último relatório</div><div class="val" style="font-size:20px">${ult ? brl(ult.total) : '—'}</div><div class="det">${ult ? `${esc(ult.arquivo)}<br>${ult.linhas} linhas · importado ${new Date(ult.importadoEm).toLocaleDateString('pt-BR')}` : 'Nenhum relatório importado ainda.'}</div></div>
    <div class="card kpi azul"><div class="rot">📈 Recebido em ${ano}</div><div class="val">${recAno ? brl(recAno) : '—'}</div><div class="det">soma dos ciclos já pagos registrados no sistema</div></div>
  </div>
  <div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Liquidações</th><th>Recebe em</th><th>Situação</th><th class="n">Relatório Labor</th><th class="n">Pagas no sistema</th><th class="n">Previsto em aberto</th><th class="n">Valor do ciclo</th><th></th></tr></thead><tbody>
  ${ciclos.map(c => `<tr class="clica" data-a="verCiclo" data-id="${c.id}" style="${c.id === UI.ciclo ? 'background:#F2F5FE' : ''}"><td class="forte nowrap">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</td><td class="nowrap">${dtPag(c)}</td><td>${tag(c.situacao, { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' }[c.situacao])}</td><td class="n">${c.temRel ? brl(c.rel) + (c.dupN ? ' ⚠️' : '') : '<span class="mini">—</span>'}</td><td class="n">${c.sisN ? brl(c.sis) : '<span class="mini">—</span>'}</td><td class="n">${c.prevN && c.situacao !== 'Pago' && c.situacao !== 'A receber' ? brl(c.prev) : '<span class="mini">—</span>'}</td><td class="n forte">${brl(c.estimado)}</td><td class="n">${c.id === UI.ciclo ? '▸' : ''}</td></tr>`).join('')}
  </tbody></table></div></div>
  ${detalheCiclo(M.get(UI.ciclo))}`;
}
function linhaRel(c) { const atraso = c.vencimento && c.liquidacao ? difDias(c.vencimento, c.liquidacao) : 0; const ped = c.vinc && D.pedidos.find(p => p.id === c.vinc.pedidoId); return `<tr><td>${esc(c.abrev)}</td><td class="nowrap">${esc(c.nf)} · ${esc(c.par)}</td><td class="nowrap">${dt(c.emissao)}</td><td class="nowrap">${dt(c.vencimento)}</td><td class="nowrap">${dt(c.liquidacao)}${atraso > 0 ? ` <span class="mini" style="color:var(--vermelho)">+${atraso}d</span>` : ''}</td><td class="n">${brl(c.base)}</td><td class="n">${brl(c.valor)}</td><td>${esc(c.pedidoErp)}</td><td>${c.dup ? tag('repetida', 'vermelho') : ped ? `<a href="#pedido/${ped.id}">✓ pedido</a>` : '<span class="mini">não cadastrada</span>'}</td></tr>`; }
const CAB_REL = '<thead><tr><th>Cliente</th><th>NF · parc.</th><th>Emissão</th><th>Vencimento</th><th>Liquidação</th><th class="n">Base</th><th class="n">Comissão</th><th>Pedido ERP</th><th>Sistema</th></tr></thead>';
function detalheCiclo(c) {
  if (!c) return '';
  const cab = `<h3>Ciclo ${nomeCiclo(c)}/${c.fim.slice(0, 4)} · recebe em ${dtPag(c)} ${tag(c.situacao, { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' }[c.situacao])}</h3>`;
  const P = todasParcelas();
  const pagasSis = P.filter(x => x.pa.pagoEm && cicloDe(x.pa.pagoEm) === c.id);
  const previstas = P.filter(x => !x.pa.pagoEm && cicloDe(x.pa.vencimento < hoje() ? hoje() : diaUtilVenc(x.pa.vencimento)) === c.id);
  if (!c.temRel) {
    return `<div class="card pad" style="margin-top:16px">${cab}
      <div class="aviso azul" style="margin-bottom:12px">${c.situacao === 'A receber' || c.situacao === 'Pago' ? 'O relatório deste ciclo ainda não foi importado. Quando chegar, clique em <b>Importar relatório</b> para conferir.' : 'Ciclo em aberto: a previsão considera as parcelas que vencem até ' + dt(c.fim) + ' (vencidas e não pagas entram no ciclo atual).'} Vendas anteriores ao sistema só entram na previsão se a NF for lançada.</div>
      <h3 style="font-size:14px">Já pagas (${pagasSis.length}) · ${brl(c.sis)}</h3>${tabelaParcelas(pagasSis)}
      ${c.situacao === 'Em andamento' || c.situacao === 'Futuro' ? `<h3 style="font-size:14px;margin-top:16px">Previstas em aberto (${previstas.length}) · ${brl(c.prev)}</h3>${tabelaParcelas(previstas)}` : ''}</div>`;
  }
  const k = conferenciaCiclo(c.id);
  const somaArq = k.rel?.totalRelatorio;
  const grupos = new Map(); for (const l of k.semVinc) { const g = grupos.get(soDig(l.nf)) || { l, pars: [], com: 0 }; g.pars.push(l.par); g.com += l.valor; grupos.set(soDig(l.nf), g); }
  return `<div class="card pad" style="margin-top:16px">${cab}
    <div class="pilha">
      <div class="aviso verde">📥 ${k.linhas.length} linhas no relatório · comissão ${brl(c.rel)}${somaArq != null ? (Math.abs(somaArq - c.rel) < 0.02 ? ' · ✓ confere com o total do arquivo' : ` · ⚠️ total do arquivo: ${brl(somaArq)}`) : ''}${k.rel ? ` · ${esc(k.rel.arquivo)}` : ''}</div>
      ${k.dup.length ? `<div class="aviso vermelho"><div>⚠️ <b>${k.dup.length} linha(s) repetida(s)</b> (mesma NF, parcela, data e valor) somando <b>${brl(k.dup.reduce((s, x) => s + x.valor, 0))}</b>. Pode ser erro no relatório e ser estornado depois. Vale confirmar com a Labor.<div class="tab-wrap" style="margin-top:8px;background:#fff;border-radius:10px"><table>${CAB_REL}<tbody>${k.dup.map(linhaRel).join('')}</tbody></table></div></div></div>` : ''}
      ${k.ausentes.length ? `<div class="aviso amarelo"><div>🔎 <b>${k.ausentes.length} parcela(s) pagas no sistema que não vieram no relatório</b> (${brl(k.ausentes.reduce((s, x) => s + x.com, 0))} de comissão). Confira a data de pagamento ou cobre a Labor.${tabelaParcelas(k.ausentes)}</div></div>` : ''}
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
  return `<div class="cab-sec"><h2>Produtos</h2>${PROD.vigencia ? tag('Tabela ' + PROD.vigencia, 'verde') : ''}<span class="sub">${PROD.produtos.length ? `${PROD.produtos.length} produtos · importada em ${new Date(PROD.importadaEm).toLocaleDateString('pt-BR')}` : ''}</span><div class="acoes"><button class="btn prim" data-a="importarPolitica">📥 Importar tabela de preços (.xlsx)</button></div></div>
  ${PROD.produtos.length ? `<div class="cab-sec"><div class="filtros"><button class="f ${!UI.gProd ? 'on' : ''}" data-a="filtro" data-k="gProd" data-v="">Todos</button>${grupos.map(g => `<button class="f ${UI.gProd === g ? 'on' : ''}" data-a="filtro" data-k="gProd" data-v="${esc(g)}">${esc(g)}</button>`).join('')}</div><input class="inp busca" id="bProd" data-ui="bProd" placeholder="🔎 Código, princípio ativo…" value="${esc(UI.bProd)}" style="margin-left:auto" /></div>
  <div class="card"><div class="tab-wrap"><table><thead><tr><th>Código</th><th>Princípio ativo</th><th>Concentração</th><th>Apresentação</th><th class="n">Embarque</th><th class="n">Preço cx</th><th class="n">Unidade</th><th class="n">CMED cx</th><th>Referência</th><th></th></tr></thead><tbody>
  ${lista.map(p => `<tr><td>${esc(p.codigo)}</td><td class="forte">${esc(p.principio)}</td><td>${esc(p.concentracao)}</td><td>${esc(p.apresentacao)}</td><td class="n">${p.embarque ?? '—'}</td><td class="n forte">${brl(p.preco)}</td><td class="n mini">${p.precoUn != null ? 'R$ ' + p.precoUn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : ''}</td><td class="n mini">${typeof p.cmed === 'number' ? brl(p.cmed) : esc(p.cmed ?? '')}</td><td class="mini">${esc([p.referencia, p.fabricante].filter(Boolean).join(' · '))}</td><td>${p.marca ? tag(p.marca.toLowerCase(), p.marca.startsWith('AUM') ? 'vermelho' : p.marca.startsWith('RED') ? 'verde' : 'azul') : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhum produto encontrado.</td></tr>'}
  </tbody></table></div></div>` : `<div class="card vazio">Importe a planilha da tabela de preços que a Labor manda todo mês.<br>O preço usado nos pedidos é a coluna <b>PRIORIT. CAIXA</b>.</div>`}`;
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
  const m = modal(`<div class="m-topo">💊 Tabela ${esc(r.vigencia || '')}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Vigência</span><b>${esc(r.vigencia || '—')}</b></div><div><span>Produtos</span>${r.produtos.length}</div><div><span>Grupos</span>${[...new Set(r.produtos.map(p => p.grupo))].map(esc).join(', ')}</div><div><span>Marcados na planilha</span>${r.produtos.filter(p => p.marca).length} (aumento/redução/inclusão)</div></div>
    ${PROD.produtos.length ? `<div class="aviso azul"><div>Comparado com a tabela de preços atual (${esc(PROD.vigencia)}): <b>${mud.length}</b> preço(s) alterado(s), <b>${novos.length}</b> produto(s) novo(s), <b>${saiu.length}</b> saíram.${mud.length ? '<br>' + mud.slice(0, 20).map(p => `${esc(p.principio)} ${esc(p.concentracao)}: ${brl(ant.get(p.codigo).preco)} → <b>${brl(p.preco)}</b>`).join('<br>') : ''}${saiu.length ? '<br>Saíram: ' + saiu.map(p => esc(p.principio + ' ' + p.concentracao)).join(', ') : ''}</div></div>` : ''}
    <div class="mini">Pedidos já registrados mantêm os preços com que foram feitos.</div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="okPol">Usar esta tabela de preços</button></div>`);
  $('#okPol', m).onclick = () => { PROD = { vigencia: r.vigencia, nomeAnterior: r.nomeAnterior, importadaEm: new Date().toISOString(), arquivo: f.name, produtos: r.produtos, avisos: r.avisos || [], lembretes: r.lembretes || '' }; invalidarBI(); if (salvarProdutos()) { fecharModal(); aviso(`Tabela ${r.vigencia} carregada ✓`); render(); } };
}

/* ================== CLIENTES ================== */
function vClientes() {
  const lista = BUSCA.registros(D.clientes, UI.bCli, c => [c.nome, c.abrev, c.cnpj, c.cod, c.cidade].join(' '), { campo: 'bCli' }).sort((a, c) => (a.nome || a.abrev).localeCompare(c.nome || c.abrev));
  return `<div class="cab-sec"><h2>Clientes</h2><span class="sub">${D.clientes.length} cadastrados · novos clientes entram sozinhos ao importar o PDF do pedido</span><div class="acoes"><button class="btn" data-a="importarClientes">📥 Importar tabela de clientes</button><button class="btn prim" data-a="editarCliente">＋ Novo cliente</button></div></div>
  <div class="cab-sec"><input class="inp busca" id="bCli" data-ui="bCli" placeholder="🔎 Nome, CNPJ, cidade…" value="${esc(UI.bCli)}" /></div>
  <div class="card">${lista.length ? `<div class="tab-wrap"><table><thead><tr><th>Cód.</th><th>Cliente</th><th>Nome no relatório</th><th>CNPJ</th><th>Cidade</th><th class="n">Pedidos</th><th class="n">Total</th></tr></thead><tbody>${lista.map(c => { const ps = D.pedidos.filter(p => p.clienteId === c.id && !p.cancelado); return `<tr class="clica" data-a="editarCliente" data-id="${c.id}"><td>${esc(c.cod || '—')}</td><td class="forte">${esc(c.nome || '—')}</td><td>${c.abrev ? esc(c.abrev) : '<span class="mini">—</span>'}</td><td class="nowrap">${esc(fmtCnpj(c.cnpj))}</td><td>${esc([c.cidade, c.uf].filter(Boolean).join('/'))}</td><td class="n">${ps.length}</td><td class="n">${brl(ps.reduce((s, p) => s + (infoPedido(p).total || infoPedido(p).totalNF), 0))}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="vazio">Nenhum cliente ainda.</div>'}</div>`;
}
let _cbCliente = null;
function editarCliente(id, cb) {
  const c = id ? cliente(id) : {}; _cbCliente = cb || null;
  const F = [['nome', 'Razão social', 2], ['abrev', 'Nome no relatório de comissão', 1], ['cod', 'Código Labor', 1], ['cnpj', 'CNPJ/CPF', 1], ['ie', 'Inscrição estadual', 1], ['endereco', 'Endereço', 2], ['bairro', 'Bairro', 1], ['cidade', 'Cidade', 1], ['uf', 'UF', 1], ['cep', 'CEP', 1], ['email', 'E-mail', 1], ['fone', 'Telefone', 1], ['contato', 'Contato / comprador', 1], ['obs', 'Observações', 3]];
  const usado = id && (D.pedidos.some(p => p.clienteId === id) || D.rascunhos.some(p => p.clienteId === id));
  modal(`<div class="m-topo">${id ? '✎ Editar cliente' : '＋ Novo cliente'}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo"><div class="linha-campos" style="grid-template-columns:repeat(3,1fr)">${F.map(([k, t, s]) => `<label class="campo" style="grid-column:span ${s}">${t}<input class="inp" data-cli="${k}" value="${esc(k === 'cnpj' ? fmtCnpj(c[k]) : c[k] || '')}" /></label>`).join('')}</div>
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
    <div class="card pad"><h3>⬇️ Fazer backup</h3><p class="mini" style="line-height:1.6">Baixa um arquivo com tudo: pedidos, NFs, parcelas, comissões, clientes, tabela de preços, relatório comercial do dashboard e os PDFs dos pedidos. O botão <b>Baixar backup</b> grava na pasta <b>labor/backups</b>, com data e hora no nome. Fica só o último: o anterior é apagado.</p>
      <p>${D.config.ultimoBackup ? `Último backup: <b>${new Date(D.config.ultimoBackup).toLocaleString('pt-BR')}</b>` : '<b style="color:var(--vermelho)">Nenhum backup feito ainda.</b>'}</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn prim" data-a="salvarTudo">💾 Salvar agora</button><button class="btn" data-a="exportar">⬇️ Baixar backup</button>${window.showSaveFilePicker ? '<button class="btn" data-a="trocarArquivoSalvar">📁 Salvar em outro arquivo</button>' : ''}</div>
      <p class="mini" style="margin-top:10px;line-height:1.6">${D.config.arquivoSalvar ? `Arquivo de salvamento: <b>${esc(D.config.arquivoSalvar)}</b>. ` : ''}O botão <b>💾 Salvar</b> do topo (ou <b>Ctrl+S</b>) grava os dados nesse arquivo; os PDFs ficam só na pasta <b>labor/labor_pdfs</b> e entram no <b>Baixar backup</b>. ${window.showSaveFilePicker ? 'No primeiro uso você escolhe a pasta; depois ele regrava o mesmo arquivo direto.' : 'Neste navegador o arquivo vai para a pasta de Downloads.'} Para voltar os dados, use "Restaurar backup" com esse arquivo.</p></div>
    <div class="card pad"><h3>⬆️ Restaurar backup</h3><p class="mini" style="line-height:1.6">Use para trocar de computador ou de navegador. <b>Substitui</b> tudo o que está aqui pelos dados do arquivo.</p><button class="btn" data-a="importarBackup">⬆️ Escolher arquivo de backup</button></div>
  </div>
  <div class="card pad" style="margin-top:16px"><h3>📦 O que está guardado</h3><div class="info-grid"><div><span>Pedidos</span>${D.pedidos.length}</div><div><span>Em montagem</span>${D.rascunhos.length}</div><div><span>Clientes</span>${D.clientes.length}</div><div><span>Linhas de comissão</span>${D.comissoes.length}</div><div><span>Produtos</span>${PROD.produtos.length}</div><div><span>Relatório comercial</span>${REL ? esc(REL.mes + '/' + REL.ano) : '—'}</div><div><span>Espaço usado</span>${(uso / 1024).toFixed(0)} KB + PDFs</div></div>
  <div style="margin-top:16px"><button class="btn perigo peq" data-a="apagarTudo">Apagar todos os dados da Labor</button></div></div>`;
}
const blobParaDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
const dataURLParaBlob = (u) => { const [cab, b64] = u.split(','); const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: (cab.match(/data:([^;]+)/) || [])[1] || 'application/pdf' }); };
/* 14/12/2026: grava em labor/backups; só vai para Downloads se não der para usar a pasta */
async function exportar() {
  const P = window.SCHIBELGS_PASTA, bk = P ? await P.abrirBackups('labor', window.schibelgsSinc && schibelgsSinc.pasta()) : null;
  carregando(true, 'Preparando backup…');
  try {
    const pdfs = {}; const todos = await ARQ.todos(); // sem os PDFs não há backup completo: para aqui e avisa
    for (const [k, b] of Object.entries(todos)) pdfs[k] = await blobParaDataURL(b);
    D.config.ultimoBackup = new Date().toISOString(); salvar();
    const obj = { app: 'labor-v1-backup', versao: 1, exportadoEm: D.config.ultimoBackup, dados: D, produtos: PROD, relcom: REL, pdfs };
    const h = new Date(), nome = `backup-labor-${hoje()}_${String(h.getHours()).padStart(2, '0')}h${String(h.getMinutes()).padStart(2, '0')}.json`, arq = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    const gravado = bk ? await P.gravarBackup(bk, nome, arq) : '';
    const limpo = gravado ? await P.apagarAnteriores(bk, gravado, 'backup-labor-') : '';
    if (gravado) aviso(`✓ Backup gravado em labor/backups: ${gravado}. ${limpo}`, 7000);
    else { baixar(nome, arq); aviso('⚠️ Não consegui usar a pasta labor/backups. O backup foi para Downloads.', 9000); }
  } catch (e) { console.error(e); aviso('⚠️ O backup não foi feito. ' + (e.message || e), 9000); }
  finally { carregando(false); render(); }
}
async function importarBackup() {
  const [f] = await escolherArquivo('.json'); if (!f) return;
  let obj; try { obj = JSON.parse(await f.text()); } catch { return aviso('Arquivo inválido.'); }
  if (obj?.app !== 'labor-v1-backup' || !obj.dados) return aviso('Este arquivo não é um backup do sistema Labor.', 5000);
  if (!await confirmar(`Restaurar o backup de <b>${new Date(obj.exportadoEm).toLocaleString('pt-BR')}</b> (${obj.dados.pedidos?.length || 0} pedidos)?<br>Tudo o que está neste navegador será substituído.`, 'Restaurar', true)) return;
  carregando(true, 'Restaurando…');
  try {
    D = Object.assign(novoDados(), obj.dados, { config: Object.assign(novoDados().config, obj.dados.config || {}) });
    if (obj.produtos) PROD = obj.produtos;
    REL = obj.relcom || null; salvarRel(); invalidarBI();
    await ARQ.limpar().catch(() => {});
    for (const [k, u] of Object.entries(obj.pdfs || {})) await ARQ.put(k, dataURLParaBlob(u)).catch(() => {});
    dadosAntigos = null; salvar(); salvarProdutos(); aviso('Backup restaurado ✓');
  } finally { carregando(false); location.hash = 'painel'; render(); }
}

/* ================== DADOS DO SISTEMA ANTERIOR ================== */
function perguntarDadosAntigos() {
  const n = Array.isArray(dadosAntigos?.pedidos) ? dadosAntigos.pedidos.length : 0;
  const m = modal(`<div class="m-topo">🆕 Sistema Labor novo</div><div class="m-corpo">
    <div>Encontrei neste navegador os dados do <b>sistema anterior</b> da Labor${n ? ` (${n} pedido${n > 1 ? 's' : ''})` : ''}. O sistema novo começa do zero, mas usa o mesmo lugar de armazenamento (é o que a capa lê).</div>
    <div class="aviso azul">Recomendo baixar uma cópia dos dados antigos antes, só por segurança.</div></div>
    <div class="m-rodape"><button class="btn" id="baixAnt">⬇️ Baixar cópia dos dados antigos</button><span class="esp"></span><button class="btn prim" id="okNovo">Começar do zero</button></div>`, 'estreito');
  m.oncancel = (e) => e.preventDefault();
  $('#baixAnt', m).onclick = () => baixar(`labor-sistema-anterior-${hoje()}.json`, new Blob([JSON.stringify(dadosAntigos, null, 1)], { type: 'application/json' }));
  $('#okNovo', m).onclick = () => { dadosAntigos = null; salvar(); fecharModal(); aviso('Pronto! Sistema novo ativado.'); render(); };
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
  abrirPdf: async (b) => { let blob; try { blob = await ARQ.get(b.dataset.id); } catch (e) { console.warn(e); return aviso('⚠️ Não consegui abrir o PDF. ' + (e.message || e), 8000); } if (!blob) return aviso('PDF não encontrado na pasta labor/labor_pdfs.', 5000); window.open(URL.createObjectURL(blob), '_blank'); },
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
  desfazerPago: async (b) => { const p = pedidoDe(b.dataset.p); const pa = p.notas.find(n => n.id === b.dataset.nf).parcelas.find(x => x.id === b.dataset.pa); if (pa.fonte === 'relatório' && !await confirmar('Esta parcela foi marcada como paga pelo relatório da Labor. Desfazer mesmo assim?', 'Desfazer')) return; pa.pagoEm = ''; pa.fonte = ''; D.comissoes.forEach(c => { if (c.vinc?.parcelaId === pa.id) c.vinc = null; }); salvar(); render(); },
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
    if (c) Object.assign(c, v); else { c = { id: uid(), ...v }; D.clientes.push(c); }
    salvar(); fecharModal(); aviso('Cliente salvo ✓');
    if (_cbCliente) { const cb = _cbCliente; _cbCliente = null; cb(c); } else render();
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
    if (!await confirmar('Apagar <b>todos</b> os dados da Labor neste navegador (pedidos, NFs, comissões, clientes, produtos, relatório comercial e PDFs)?', 'Apagar tudo', true)) return;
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
    const cod = t.value.split(' · ')[0].trim(); const pr = cod && produto(cod);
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


/* =====================================================================
   SISTEMA LABOR (Labor Import · Labor Health Supply)
   Ajustes sobre a base comum: leitor do espelho de pedido, tabela de preços,
   comissão mensal (liquidado no mês → recebe no mês seguinte), análise do pedido e calculadora.
   ===================================================================== */
let REL = null; function carregarRel() {} function configurarChart() {} const salvarRel = () => true; const invalidarBI = () => {}; let _grafPend = []; function montarGraficos() {} function bi() { return { prods: [] }; }
const pctAbs = (v, casas = 1) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
parserPedido = (pags) => parsePedidoLabor(pags);

/* ---------- ciclo de comissão: mês calendário ---------- */
cicloDe = function (iso) { return iso.slice(0, 7); };
infoCiclo = function (id) {
  const [y, m] = id.split('-').map(Number);
  const ini = `${id}-01`, fim = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const dia = Math.min(28, Math.max(0, Number(D.config.diaPagamento) || 0));
  const pag = dia ? `${ny}-${z(nm)}-${z(dia)}` : new Date(Date.UTC(ny, nm, 0)).toISOString().slice(0, 10);
  const limitePag = dia ? pag : new Date(Date.UTC(ny, nm, 0)).toISOString().slice(0, 10);
  const h = hoje();
  const situacao = h > limitePag ? 'Pago' : h > fim ? 'A receber' : h >= ini ? 'Em andamento' : 'Futuro';
  return { id, ini, fim, pag, pagMes: !dia, situacao, nomeMes: MESES[m - 1] + '/' + y };
};

/* ---------- alertas do pedido contra a tabela de preços ---------- */
alertasItens = function (itens) {
  const a = [], desc = [];
  for (const it of itens) {
    const pr = produto(it.codigo);
    if (!pr) { if (PROD.produtos.length) a.push({ t: 'amarelo', m: `${it.codigo} · ${it.descricao || ''}: não está na tabela de preços carregada.` }); continue; }
    if (/fora/i.test(pr.estoque)) a.push({ t: 'amarelo', m: `📦 ${pr.nome} (${it.codigo}): FORA DE ESTOQUE na tabela${pr.chegada ? `, previsão de chegada ${dt(pr.chegada)}` : ''}. ${it.qtd ? nInt(it.qtd) + ' cx · ' + brl(it.qtd * it.preco) : ''}` });
    if (!it.preco) continue;
    if (pr.promo && it.preco < pr.promo - 0.004) a.push({ t: 'vermelho', m: `${pr.nome} (${it.codigo}): preço ${brl(it.preco)} abaixo do preço promocional (${brl(pr.promo)}).` });
    else if (!pr.promo && it.preco < pr.lista - 0.004) desc.push((1 - it.preco / pr.lista) * 100);
  }
  if (desc.length) a.push({ t: 'azul', m: `🏷️ ${desc.length} item(ns) com desconto sobre o preço de lista (de ${pctAbs(Math.min(...desc))} a ${pctAbs(Math.max(...desc))}). Detalhe por item na Análise do pedido.` });
  return a;
};

/* ---------- análise profissional do pedido ---------- */
function analisePedido(p) {
  const ex = p.extra || {};
  const itens = p.itens.map(it => {
    const pr = produto(it.codigo);
    const valor = r2((+it.qtd || 0) * (+it.preco || 0));
    const desc = pr && pr.lista ? (1 - it.preco / pr.lista) * 100 : null;
    const sit = !pr ? 'fora da tabela' : pr.promo && Math.abs(it.preco - pr.promo) < 0.005 ? 'preço promocional' : Math.abs(it.preco - pr.lista) < 0.005 ? 'preço de lista' : pr.promo && it.preco < pr.promo - 0.004 ? 'abaixo da promoção' : it.preco < pr.lista - 0.004 ? 'com desconto' : it.preco > pr.lista + 0.004 ? 'acima da lista' : 'com desconto';
    return { ...it, pr, valor, desc, sit, familia: String(it.descricao || pr?.nome || '').trim().split(/[\s(.]/)[0].toUpperCase() };
  });
  const produtos = r2(itens.reduce((s, i) => s + i.valor, 0));
  const ipi = r2(itens.reduce((s, i) => s + (+i.ipi || 0), 0)), st = r2(itens.reduce((s, i) => s + (+i.st || 0), 0));
  const frete = +p.frete || 0, total = +p.total || r2(produtos + ipi + st + frete);
  const caixas = itens.reduce((s, i) => s + (+i.qtd || 0), 0);
  const listaTot = r2(itens.reduce((s, i) => s + (i.pr ? i.pr.lista * (+i.qtd || 0) : i.valor), 0));
  const fam = {}; itens.forEach(i => { fam[i.familia] = (fam[i.familia] || 0) + i.valor; });
  const familias = Object.entries(fam).sort((a, b) => b[1] - a[1]);
  const dias = diasCondicao(p.condicao);
  const prazoMedio = dias.length ? dias.reduce((a, b) => a + b, 0) / dias.length : null;
  const regra = D.config.regraBase || 'totalNF';
  const base = regra === 'totalNF' ? total : regra === 'produtosIPI' ? r2(produtos + ipi) : produtos;
  const pct = pctDe(p);
  // cronograma: usa as NFs lançadas; sem NF, simula com emissão = data do pedido
  let parcelas, simulado = false;
  if ((p.notas || []).length) parcelas = p.notas.flatMap(nf => nf.parcelas.map(pa => ({ nf: nf.numero, n: pa.n, venc: pa.vencimento, valor: pa.valor, com: comPa(p, nf, pa), pago: pa.pagoEm })));
  else { simulado = true; const fator = total ? base / total : 1; parcelas = gerarParcelas(total, p.data || hoje(), p.condicao).map(pa => ({ nf: '—', n: pa.n, venc: pa.vencimento, valor: pa.valor, com: r2(pa.valor * fator * pct / 100), pago: '' })); }
  const porMes = {}; parcelas.forEach(x => { const c = infoCiclo(cicloDe(x.pago || diaUtilVenc(x.venc))); const k = c.pag.slice(0, 7); porMes[k] = porMes[k] || { c, v: 0 }; porMes[k].v += x.com; });
  const fora = itens.filter(i => i.pr && /fora/i.test(i.pr.estoque));
  const top = [...itens].sort((a, b) => b.valor - a.valor);
  return { itens, produtos, ipi, st, frete, total, caixas, listaTot, descMedio: listaTot ? (1 - produtos / listaTot) * 100 : null, familias, prazoMedio, base, regra, pct, comissao: r2(base * pct / 100), parcelas, simulado, porMes: Object.values(porMes).sort((a, b) => a.c.pag.localeCompare(b.c.pag)), fora, top, ex };
}
const ROT_REGRA = { produtos: 'valor dos produtos (sem IPI, ST e frete)', produtosIPI: 'produtos + IPI (sem frete)', totalNF: 'total da NF (com IPI, ST e frete) · como a Labor paga' };
function htmlAnalise(p, impressao = false) {
  const A = analisePedido(p); const c = cliente(p.clienteId) || {};
  const pctBar = (v, max, cor = 'var(--verde)') => `<div class="barra" style="height:7px"><i style="width:${max ? Math.max(2, v / max * 100) : 0}%;background:${cor}"></i></div>`;
  const kpi = (r, v, d = '') => `<div class="an-kpi"><span>${r}</span><b>${v}</b>${d ? `<small>${d}</small>` : ''}</div>`;
  return `<div class="an ${impressao ? 'imp' : ''}">
  ${impressao ? `<div class="imp-cab"><img src="${LOGO_HIPO}" alt="" /><div><b style="font-size:15px">Análise do Pedido de Venda ${esc(p.numero)}</b><br>Schibelgs Representações · Labor Health Supply</div><div class="dir">${dt(p.data)}<br>${esc(c.nome || '')}</div></div>` : ''}
  <div class="an-kpis">
    ${kpi('Total do pedido', brl(A.total), `${A.itens.length} itens · ${nInt(A.caixas)} cx`)}
    ${kpi('Produtos (sem impostos)', brl(A.produtos), A.descMedio != null && A.descMedio > 0.05 ? `${pctAbs(A.descMedio)} abaixo da lista (${brl(A.listaTot)})` : 'pela tabela')}
    ${kpi('IPI · ST · Frete', `${brl(A.ipi)} · ${brl(A.st)} · ${brl(A.frete)}`, A.ex.tipoFrete ? esc(A.ex.tipoFrete) : '')}
    ${kpi('Prazo', esc(p.condicao || '—'), A.prazoMedio != null ? `prazo médio ${A.prazoMedio.toFixed(0)} dias · ${diasCondicao(p.condicao).length} parcelas` : '')}
    ${kpi(`Comissão ${n2(A.pct).replace(',00', '')}%`, brl(A.comissao), `sobre ${brl(A.base)} · ${ROT_REGRA[A.regra]}`)}
  </div>
  ${A.fora.length ? `<div class="aviso amarelo" style="margin-top:12px"><div>📦 <b>${A.fora.length} item(ns) FORA DE ESTOQUE</b> na tabela, somando <b>${brl(A.fora.reduce((s, i) => s + i.valor, 0))}</b> (${pctAbs(A.fora.reduce((s, i) => s + i.valor, 0) / A.produtos * 100)} dos produtos): ${A.fora.map(i => `${esc(i.pr.nome)}${i.pr.chegada ? ` (chegada prevista ${dt(i.pr.chegada)})` : ''}`).join('; ')}. Pode faturar depois e atrasar a comissão desses itens.</div></div>` : ''}
  <div class="an-grid">
    <div><h4>Mix por família</h4>${A.familias.map(([f, v]) => `<div class="an-bar"><span>${esc(f)}</span>${pctBar(v, A.familias[0][1])}<b>${brl(v)}</b><small>${pctAbs(v / A.produtos * 100)}</small></div>`).join('')}</div>
    <div><h4>Cronograma da comissão ${A.simulado ? '<span class="tag cinza">simulado</span>' : ''}</h4>
      <table><thead><tr><th>Parc.</th><th>Vencimento</th><th class="n">Valor</th><th class="n">Comissão</th><th>Recebe em</th></tr></thead><tbody>${A.parcelas.map(x => `<tr><td>${esc(x.n)}</td><td>${dt(x.venc)}${x.pago ? ' ✓' : ''}</td><td class="n">${brl(x.valor)}</td><td class="n">${brl(x.com)}</td><td>${dtPag(infoCiclo(cicloDe(x.pago || diaUtilVenc(x.venc))))}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="n">${brl(A.parcelas.reduce((s, x) => s + x.com, 0))}</td><td></td></tr></tfoot></table>
      <div class="mini" style="margin-top:6px">${A.simulado ? `Sem NF lançada: simulação com emissão em ${dt(p.data)} (data do pedido) e pagamento no vencimento. A data real conta a partir da emissão da NF.` : ((p.notas || []).some(n => !n.auto) ? `Vencimentos das duplicatas da nota fiscal (NF ${esc(p.notas.filter(n => !n.auto).map(n => n.numero).join(', '))}, emitida em ${dt(p.notas.find(n => !n.auto).emissao)}). Cada parcela é paga no vencimento; a comissão vem no mês seguinte.` : `Parcelas estimadas pela data do pedido (${dt(p.data)}): importe a nota fiscal para ter os vencimentos reais. Cada parcela é paga no vencimento; a comissão vem no mês seguinte.`)} </div></div>
  </div>
  <h4 style="margin-top:16px">Itens × tabela de preços ${PROD.vigencia ? `<span class="mini">(${esc(PROD.vigencia)})</span>` : ''}</h4>
  <div class="tab-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">Lista</th><th class="n">Promo</th><th class="n">Desc.</th><th>Situação</th><th>Estoque</th><th class="n">IPI</th><th class="n">Total</th><th class="n">% pedido</th></tr></thead><tbody>
  ${A.itens.map(i => `<tr><td>${esc(i.codigo)}</td><td>${esc(i.descricao)}</td><td class="n">${nInt(i.qtd)}</td><td class="n">${brl(i.preco)}</td><td class="n mini">${i.pr ? brl(i.pr.lista) : '—'}</td><td class="n mini">${i.pr?.promo ? brl(i.pr.promo) : '—'}</td><td class="n">${i.desc != null && i.desc > 0.05 ? pctAbs(i.desc) : '—'}</td><td>${tag(i.sit, { 'preço promocional': 'azul', 'preço de lista': 'cinza', 'com desconto': 'verde', 'abaixo da promoção': 'vermelho', 'acima da lista': 'amarelo', 'fora da tabela': 'amarelo' }[i.sit])}</td><td>${i.pr ? (/fora/i.test(i.pr.estoque) ? tag('fora' + (i.pr.chegada ? ' · ' + dtCurta(i.pr.chegada) : ''), 'amarelo') : tag('em estoque', 'verde')) : '—'}</td><td class="n mini">${i.ipi ? brl(i.ipi) : '—'}</td><td class="n forte">${brl(i.valor + (+i.ipi || 0) + (+i.st || 0))}</td><td class="n mini">${pctAbs(i.valor / A.produtos * 100)}</td></tr>`).join('')}
  </tbody><tfoot><tr><td colspan="2">Totais</td><td class="n">${nInt(A.caixas)}</td><td colspan="6"></td><td class="n">${brl(A.ipi)}</td><td class="n">${brl(r2(A.produtos + A.ipi + A.st))}</td><td></td></tr></tfoot></table></div>
  <div class="mini" style="margin-top:8px">Os 3 maiores itens somam ${pctAbs(A.top.slice(0, 3).reduce((s, i) => s + i.valor, 0) / A.produtos * 100)} dos produtos (${A.top.slice(0, 3).map(i => esc(i.descricao.split(' ').slice(0, 3).join(' '))).join(', ')}).${A.ex.entrega ? ' · ' + esc(A.ex.entrega) : ''}${p.transporte ? ' · Transportadora: ' + esc(p.transporte) : ''}</div>
  </div>`;
}
const _vPedidoBase = vPedido;
vPedido = function (id) {
  const p = D.pedidos.find(x => x.id === id); const html = _vPedidoBase(id);
  if (!p || !p.itens.length) return html;
  return html + `<div class="card pad" style="margin-top:16px"><h3>📊 Análise do pedido<span class="mais"><button class="btn peq" data-a="imprimirAnalise" data-id="${p.id}">🖨️ Imprimir / PDF</button></span></h3>${htmlAnalise(p)}</div>`;
};

/* ---------- página de importação ---------- */
function vImportar() {
  const ult = [...D.pedidos].sort((a, b) => (b.data || '').localeCompare(a.data || '') || String(b.numero).localeCompare(String(a.numero)));
  return `<div class="cab-sec"><h2>Importar pedido</h2><span class="sub">espelho do Pedido de Venda da Labor (PDF)</span></div>
  ${zonaPdf()}
  <div class="grade g2" style="margin-top:16px">
    <div class="card pad"><h3>🔎 O que o sistema lê do PDF</h3><ul class="lista-imp">
      <li><b>Pedido:</b> número, data de emissão, condição de pagamento, transportadora, tipo de frete e prazo de entrega</li>
      <li><b>Cliente:</b> código, CNPJ, razão social, endereço, e-mail e contato. Cliente novo é cadastrado sozinho</li>
      <li><b>Itens:</b> código, descrição, quantidade, preço, ICMS, IPI, ST e total, mesmo com o pedido em várias páginas</li>
      <li><b>Totais:</b> SubTotal, Frete e TOTAL, com conferência automática (qtd × preço + IPI + ST = total do item, soma = SubTotal)</li>
      <li><b>Tabela de preços:</b> compara cada item com o preço de lista e o promocional e avisa sobre produto fora de estoque</li>
    </ul><div class="mini">O PDF fica guardado junto do pedido. Se importar de novo o mesmo número, o pedido é atualizado.</div></div>
    <div class="card pad"><h3>🧭 Depois de importar</h3><ol class="lista-imp">
      <li>Abra o pedido e veja a <b>Análise do pedido</b> (mix, descontos, estoque e cronograma da comissão)</li>
      <li>O pedido já entra como <b>faturado</b>: as parcelas saem da condição de pagamento, contadas da data do pedido (ex.: 42/56/70/84 dias)</li>
      <li>Cada parcela conta como <b>paga no vencimento</b>. Quando chegar o <b>relatório de comissões</b> (aba Comissão), ele confirma as pagas e o que não constar passa para o mês seguinte</li>
      <li>A <b>Comissão</b> soma ${n2(D.config.comissaoPct).replace(',00', '')}% das parcelas que vencem no mês e mostra o recebimento no mês seguinte</li>
    </ol>${!PROD.produtos.length ? '<div class="aviso azul" style="margin-top:10px">💲 Importe também a <b>tabela de preços</b> para comparar os preços. <a class="btn peq" href="#produtos">Produtos</a></div>' : `<div class="aviso verde" style="margin-top:10px">✓ Tabela de preços carregada: ${esc(PROD.vigencia)} · ${PROD.produtos.length} produtos</div>`}</div>
  </div>
  ${ult.length ? `<div class="cab-sec" style="margin-top:20px"><h2>Pedidos importados</h2><span class="sub">${ult.length} pedido(s) · clique para abrir</span></div><div class="card"><div class="tab-wrap"><table><thead><tr><th>Pedido</th><th>Data</th><th>Cliente</th><th>Condição</th><th class="n">Total</th><th class="n">Comissão</th><th class="n">Recebida</th><th>Situação</th><th></th></tr></thead><tbody>${ult.map(p => { const i = infoPedido(p); return `<tr class="clica" data-a="abrirPedido" data-id="${p.id}"><td class="forte">${esc(p.numero)}</td><td>${dt(p.data)}</td><td>${esc(curtoCliente(p.clienteId))}</td><td>${esc(p.condicao || '')}</td><td class="n">${brl(p.total || i.total)}</td><td class="n">${brl(i.comissaoTotal)}</td><td class="n">${i.comissaoRecebida ? brl(i.comissaoRecebida) : '—'}</td><td>${tag(i.status, i.cor)}</td><td>${p.temPdf ? '📄' : ''}</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}`;
}

/* ---------- comissão (mensal) ---------- */
function htmlConfigComissao() {
  return `<div class="card pad cfg-com"><h3>⚙️ Regras da comissão</h3><div class="linha-campos">
    <label class="campo">Comissão (%)<input class="inp num" data-cfg="comissaoPct" type="number" step="0.01" min="0" value="${D.config.comissaoPct}" /></label>
    <label class="campo" style="grid-column:span 2">Base de cálculo<select class="inp" data-cfg="regraBase">${Object.entries(ROT_REGRA).map(([k, v]) => `<option value="${k}" ${(D.config.regraBase || 'totalNF') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="campo">Dia do pagamento<input class="inp num" data-cfg="diaPagamento" type="number" min="1" max="28" value="${esc(D.config.diaPagamento || '')}" placeholder="não informado" /></label>
  </div><div class="mini" style="margin-top:8px">Recebe na liquidez, e todos os clientes pagam no vencimento: a parcela que vence num mês gera comissão paga no mês seguinte (ex.: novembro → dezembro). Mudar o % vale para pedidos importados depois. Mudar a base de cálculo recalcula todos os pedidos.</div></div>`;
}
vComissao = function () {
  const M = mapaCiclos(), h = hoje();
  const ciclos = [...M.values()].filter(c => c.sisN || c.prevN || c.ajN || c.id === cicloDe(h)).sort((a, b) => b.id.localeCompare(a.id));
  if (!UI.ciclo || !M.has(UI.ciclo)) UI.ciclo = (ciclos.find(c => c.situacao === 'A receber' && c.sisN) || M.get(cicloDe(h))).id;
  const c = M.get(UI.ciclo);
  const P = todasParcelas();
  const pagas = P.filter(x => x.pa.pagoEm && cicloDe(x.pa.pagoEm) === c.id);
  const prev = P.filter(x => !x.pa.pagoEm && cicloDe(x.pa.vencimento < h ? h : diaUtilVenc(x.pa.vencimento)) === c.id);
  const ano = h.slice(0, 4);
  const recAno = r2(ciclos.filter(x => x.pag.startsWith(ano) && x.situacao === 'Pago').reduce((s, x) => s + x.sis, 0));
  const ST = { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' };
  return `<div class="cab-sec"><h2>Comissão</h2><span class="sub">${n2(D.config.comissaoPct).replace(',00', '')}% · ${ROT_REGRA[D.config.regraBase || 'totalNF']} · liquidado no mês → recebe no mês seguinte</span><div class="acoes"><button class="btn prim" data-a="importarRelLabor">📄 Importar relatório de comissões</button><a class="btn" href="#calculadora">🧮 Calculadora</a></div></div>${(D.relLabor || []).length ? '' : '<div class="aviso azul" style="margin-bottom:12px"><div>📄 Importe o PDF do <b>Relatório de Comissões</b> da Labor: o sistema confronta parcela por parcela, marca as pagas e passa para o mês seguinte as que não constam.</div></div>'}
  <div class="grade g4">${cartoesComissao(M)}
    <div class="card kpi azul"><div class="rot">📈 Recebido em ${ano}</div><div class="val">${recAno ? brl(recAno) : '—'}</div><div class="det">comissões de meses já pagos (parcelas pagas no vencimento)</div></div>
    <div class="card kpi"><div class="rot">🧾 Comissão em aberto</div><div class="val">${brl(P.filter(x => !x.pa.pagoEm).reduce((s, x) => s + x.com, 0))}</div><div class="det">${P.filter(x => !x.pa.pagoEm).length} parcela(s) a liquidar</div></div>
  </div>
  <div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Vencimentos em</th><th>Recebe em</th><th>Situação</th><th class="n">Já pago</th><th class="n">A vencer</th><th class="n">Acerto de contas</th><th class="n">Total do mês</th><th></th></tr></thead><tbody>
  ${ciclos.map(x => `<tr class="clica" data-a="verCiclo" data-id="${x.id}" style="${x.id === UI.ciclo ? 'background:#EEF2FE' : ''}"><td class="forte">${esc(x.nomeMes)}</td><td>${dtPag(x)}</td><td>${tag(x.situacao, ST[x.situacao])}${x.temRel ? ' ' + tag('✓ relatório', 'verde') : ''}</td><td class="n">${x.temRel ? brl(x.rel) : x.sisN ? brl(x.sis) : '—'}</td><td class="n">${x.prevN && x.situacao !== 'Pago' ? brl(x.prev) : '—'}</td><td class="n" style="${x.aj ? `color:${x.aj < 0 ? 'var(--vermelho)' : 'var(--verde)'};font-weight:700` : ''}">${x.aj ? (x.aj < 0 ? '− ' : '+ ') + brl(Math.abs(x.aj)) : '—'}</td><td class="n forte">${brl(r2((x.temRel ? x.rel : r2(x.sis + (x.situacao === 'Pago' || x.situacao === 'A receber' ? 0 : x.prev))) + (x.aj || 0)))}</td><td>${x.id === UI.ciclo ? '▸' : ''}</td></tr>`).join('')}
  </tbody></table></div></div>
  <div class="card pad" style="margin-top:16px"><h3>${esc(c.nomeMes)} · recebe em ${dtPag(c)} ${tag(c.situacao, ST[c.situacao])}</h3>
    <h3 style="font-size:14px">✓ Parcelas pagas no mês (vencidas) (${pagas.length}) · comissão ${brl(pagas.reduce((s, x) => s + x.com, 0))}</h3>${tabelaParcelas(pagas)}
    ${c.situacao === 'Em andamento' || c.situacao === 'Futuro' ? `<h3 style="font-size:14px;margin-top:16px">⏳ A vencer no mês (${prev.length}) · ${brl(prev.reduce((s, x) => s + x.com, 0))}</h3>${tabelaParcelas(prev)}` : ''}
  </div>
  ${htmlConferenciaLabor(c)}
  <div style="margin-top:16px">${htmlConfigComissao()}</div>`;
};

/* ---------- calculadora de comissões ---------- */
UI.calc = UI.calc || { pedidoId: '', emissao: '', condicao: '42/56/70/84', valor: '', base: '', pct: '', atraso: '0' };
function calcResultado() {
  const C = UI.calc;
  const valor = numIn(C.valor), base = C.base !== '' ? numIn(C.base) : valor, pct = C.pct !== '' ? numIn(C.pct) : D.config.comissaoPct, atraso = 0;
  const emissao = C.emissao || hoje();
  const parcelas = gerarParcelas(valor, emissao, C.condicao).map(pa => { const liq = diaUtilVenc(addDias(pa.vencimento, atraso)); const ci = infoCiclo(cicloDe(liq)); return { ...pa, liq, ci, com: r2(pa.valor * (valor ? base / valor : 1) * pct / 100) }; });
  const meses = {}; parcelas.forEach(x => { const k = x.ci.pag.slice(0, 7); meses[k] = meses[k] || { ci: x.ci, v: 0, n: 0 }; meses[k].v += x.com; meses[k].n++; });
  return { valor, base, pct, atraso, emissao, parcelas, meses: Object.values(meses).sort((a, b) => a.ci.pag.localeCompare(b.ci.pag)), total: r2(parcelas.reduce((s, x) => s + x.com, 0)) };
}
function htmlCalcRes() {
  const R = calcResultado();
  if (!R.parcelas.length) return '<div class="aviso azul">Informe o valor do pedido, a data e a condição de pagamento (ex.: 42/56/70/84).</div>';
  const max = Math.max(...R.meses.map(m => m.v));
  return `<div class="grade g4">
    <div class="card kpi"><div class="rot">💰 Comissão total</div><div class="val">${brl(R.total)}</div><div class="det">${n2(R.pct).replace(',00', '')}% sobre ${brl(R.base)} · ${R.parcelas.length} parcela(s)</div></div>
    <div class="card kpi azul"><div class="rot">📅 Primeiro recebimento</div><div class="val" style="font-size:22px">${dtPag(R.meses[0].ci)}</div><div class="det">${brl(R.meses[0].v)} · liquidações de ${esc(R.meses[0].ci.nomeMes)}</div></div>
    <div class="card kpi amarelo"><div class="rot">🏁 Último recebimento</div><div class="val" style="font-size:22px">${dtPag(R.meses[R.meses.length - 1].ci)}</div><div class="det">pagamento no vencimento</div></div>
  </div>
  <div class="grade" style="margin-top:16px;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr)">
    <div class="card pad"><h3>Parcelas</h3><div class="tab-wrap"><table><thead><tr><th>Parc.</th><th>Dias</th><th>Vencimento</th><th class="n">Valor</th><th class="n">Comissão</th><th>Recebe em</th></tr></thead><tbody>${R.parcelas.map(x => `<tr><td>${esc(x.n)}</td><td>${x.dias}</td><td>${dt(x.vencimento)}</td><td class="n">${brl(x.valor)}</td><td class="n forte">${brl(x.com)}</td><td>${dtPag(x.ci)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="n">${brl(R.valor)}</td><td class="n">${brl(R.total)}</td><td></td></tr></tfoot></table></div></div>
    <div class="card pad"><h3>Quanto entra em cada mês</h3>${R.meses.map(m => `<div class="an-bar"><span>${dtPag(m.ci)}</span><div class="barra" style="height:9px"><i style="width:${m.v / max * 100}%"></i></div><b>${brl(m.v)}</b><small>${m.n} parc.</small></div>`).join('')}
      <div class="mini" style="margin-top:8px">Regra: parcela liquidada em um mês → comissão paga no mês seguinte${D.config.diaPagamento ? ` (dia ${D.config.diaPagamento})` : ''}.</div></div>
  </div>`;
}
function vCalculadora() {
  const C = UI.calc; if (!C.emissao) C.emissao = hoje();
  const peds = [...D.pedidos].filter(p => !p.cancelado).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return `<div class="cab-sec"><h2>Calculadora de comissões</h2><span class="sub">simule quanto e quando você recebe, parcela por parcela</span></div>
  <div class="card pad"><div class="linha-campos">
    <label class="campo" style="grid-column:span 2">Preencher com um pedido<select class="inp" data-calcped="1"><option value="">— digitar os valores —</option>${peds.map(p => `<option value="${p.id}" ${C.pedidoId === p.id ? 'selected' : ''}>Pedido ${esc(p.numero)} · ${esc(curtoCliente(p.clienteId))} · ${brl(p.total || infoPedido(p).total)}</option>`).join('')}</select></label>
    <label class="campo">Valor total do pedido<input class="inp num" id="cValor" data-calc="valor" inputmode="decimal" value="${esc(C.valor)}" placeholder="0,00" /></label>
    <label class="campo">Base da comissão<input class="inp num" id="cBase" data-calc="base" inputmode="decimal" value="${esc(C.base)}" placeholder="= valor total" /></label>
    <label class="campo">Comissão (%)<input class="inp num" id="cPct" data-calc="pct" inputmode="decimal" value="${esc(C.pct)}" placeholder="${n2(D.config.comissaoPct)}" /></label>
    <label class="campo">Data do pedido<input class="inp" id="cEmi" type="date" data-calc="emissao" value="${esc(C.emissao)}" /></label>
    <label class="campo">Condição de pagamento<input class="inp" id="cCond" data-calc="condicao" value="${esc(C.condicao)}" placeholder="42/56/70/84" /></label>
  </div><div class="mini" style="margin-top:8px">Ao escolher um pedido, o valor vem do TOTAL do pedido e a base vem da regra (${ROT_REGRA[D.config.regraBase || 'totalNF']}). As parcelas contam da data do pedido.</div></div>
  <div id="calcRes" style="margin-top:16px">${htmlCalcRes()}</div>`;
}

/* ---------- tabela de preços ---------- */
UI.tp = UI.tp || { b: '', est: '', promo: false };
vProdutos = function () {
  // busca por palavras soltas em qualquer ordem: ../capa/js/busca-inteligente.js
  const filtrados = PROD.produtos.filter(p => (!UI.tp.est || (UI.tp.est === 'em' ? !/fora/i.test(p.estoque) : /fora/i.test(p.estoque))) && (!UI.tp.promo || p.promo));
  const lista = BUSCA.produtos(filtrados, UI.tp.b, { campo: 'tpBusca', base: PROD.produtos }), buscando = !!String(UI.tp.b || '').trim();
  const vis = lista.slice(0, UI.tp.todos ? 5000 : 150);
  return `<div class="cab-sec"><h2>Tabela de preços</h2>${PROD.vigencia ? tag(PROD.vigencia, 'verde') : ''}<span class="sub">${PROD.produtos.length ? `${PROD.produtos.length} produtos · ${PROD.produtos.filter(p => p.promo).length} em promoção · ${PROD.produtos.filter(p => /fora/i.test(p.estoque)).length} fora de estoque · importada em ${new Date(PROD.importadaEm).toLocaleDateString('pt-BR')}` : ''}</span><div class="acoes"><button class="btn prim" data-a="importarPolitica">📥 Importar tabela (.xlsx)</button></div></div>
  ${PROD.produtos.length ? `<div class="cab-sec"><input class="inp busca" id="tpBusca" data-tp="b" placeholder="🔎 Ex.: cateter 16 · seringa 5ml" title="Digite as palavras em qualquer ordem: nome, medida, marca ou código" autocomplete="off" value="${esc(UI.tp.b)}" />
    <div class="filtros"><button class="f ${!UI.tp.est ? 'on' : ''}" data-a="tpFiltro" data-k="est" data-v="">Todos</button><button class="f ${UI.tp.est === 'em' ? 'on' : ''}" data-a="tpFiltro" data-k="est" data-v="em">Em estoque</button><button class="f ${UI.tp.est === 'fora' ? 'on' : ''}" data-a="tpFiltro" data-k="est" data-v="fora">Fora de estoque</button><button class="f ${UI.tp.promo ? 'on' : ''}" data-a="tpFiltro" data-k="promo" data-v="${UI.tp.promo ? '' : '1'}">🏷️ Só promoção</button></div>${buscando ? `<span class="sub" id="tpAchados">${lista.length} ${lista.length === 1 ? 'produto encontrado' : 'produtos encontrados'}</span>` : ''}</div>
  <div class="card"><div class="tab-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Preço lista</th><th class="n">Com IPI</th><th class="n">Promoção</th><th class="n">IPI %</th><th>Estoque</th><th>Previsão de chegada</th></tr></thead><tbody id="tpBody">
  ${vis.map(p => `<tr><td>${esc(p.codigo)}</td><td class="forte">${esc(p.nome)}</td><td class="n">${brl(p.lista)}</td><td class="n mini">${p.comIpi != null ? brl(p.comIpi) : '—'}</td><td class="n">${p.promo ? `<b style="color:var(--verde-esc)">${brl(p.promo)}</b> <span class="mini">(${pctAbs((1 - p.promo / p.lista) * 100, 0)} off)</span>` : '—'}</td><td class="n mini">${p.ipi ? n2(p.ipi) : '—'}</td><td>${/fora/i.test(p.estoque) ? tag('fora de estoque', 'amarelo') : tag('em estoque', 'verde')}</td><td>${p.chegada ? dt(p.chegada) : '<span class="mini">—</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Nenhum produto encontrado.</td></tr>'}
  </tbody></table></div>${lista.length > vis.length ? `<div style="text-align:center;padding:12px"><button class="btn peq" data-a="tpTodos">Ver todos os ${lista.length}</button></div>` : ''}</div>` : `<div class="card vazio">Importe a planilha "Produtos por tabela de preço" da Labor (.xlsx).<br>O preço de referência é o <b>promocional</b>, quando houver, senão o <b>preço de lista</b>.</div>`}`;
};
importarPolitica = async function () {
  const [f] = await escolherArquivo('.xlsx,.xls'); if (!f) return;
  let r; carregando(true);
  try { r = parseTabelaLabor(await lerPlanilha(f)); } catch (e) { carregando(false); return aviso('Tabela: ' + e.message, 6000); }
  carregando(false);
  const ant = new Map(PROD.produtos.map(p => [p.codigo, p]));
  const mud = r.produtos.filter(p => ant.has(p.codigo) && Math.abs(ant.get(p.codigo).preco - p.preco) > 0.004);
  const m = modal(`<div class="m-topo">💲 ${esc(r.vigencia || 'Tabela de preços')}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Produtos</span><b>${r.produtos.length}</b></div><div><span>Em promoção</span>${r.produtos.filter(p => p.promo).length}</div><div><span>Fora de estoque</span>${r.produtos.filter(p => /fora/i.test(p.estoque)).length}</div><div><span>Com IPI</span>${r.produtos.filter(p => p.ipi).length}</div></div>
    ${PROD.produtos.length ? `<div class="aviso azul">Comparado com a tabela atual: ${mud.length} preço(s) de referência alterado(s), ${r.produtos.filter(p => !ant.has(p.codigo)).length} produto(s) novo(s).</div>` : ''}
    ${r.avisos.length ? `<div class="aviso amarelo">${r.avisos.map(esc).join('<br>')}</div>` : ''}
    <div class="mini">Pedidos já importados mantêm os preços com que foram feitos.</div></div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="okPol">Usar esta tabela</button></div>`);
  $('#okPol', m).onclick = () => { PROD = { vigencia: r.vigencia, importadaEm: new Date().toISOString(), arquivo: f.name, produtos: r.produtos, avisos: r.avisos }; if (salvarProdutos()) { fecharModal(); aviso('Tabela de preços carregada ✓'); render(); } };
};

/* ---------- ações e campos ---------- */
Object.assign(ACOES, {
  importarRelLabor: () => importarRelLabor(),
  imprimirAnalise: (b) => { const p = D.pedidos.find(x => x.id === b.dataset.id); $('#impressao').innerHTML = htmlAnalise(p, true); setTimeout(() => window.print(), 60); },
  tpFiltro: (b) => { UI.tp[b.dataset.k] = b.dataset.k === 'promo' ? !!b.dataset.v : b.dataset.v; UI.tp.todos = false; render(); },
  tpTodos: () => { UI.tp.todos = true; render(); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.tp) { UI.tp[t.dataset.tp] = t.value; UI.tp.todos = false; render(); return; }
  if (t.dataset.calc) { UI.calc[t.dataset.calc] = t.value; if (t.dataset.calc !== 'pedido') UI.calc.pedidoId = UI.calc.pedidoId; $('#calcRes').innerHTML = htmlCalcRes(); return; }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.calcped != null) {
    const p = D.pedidos.find(x => x.id === t.value); UI.calc.pedidoId = t.value;
    if (p) { const A = analisePedido(p); const nf = (p.notas || [])[0]; Object.assign(UI.calc, { valor: n2(p.total || A.total), base: n2(A.base), condicao: p.condicao || UI.calc.condicao, emissao: p.data || hoje(), pct: n2(pctDe(p)) }); }
    render(); return;
  }
  if (t.dataset.cfg) {
    const k = t.dataset.cfg; let v = t.value;
    if (k === 'comissaoPct') v = Math.max(0, numIn(v));
    if (k === 'diaPagamento') v = v ? Math.min(28, Math.max(1, Math.round(numIn(v)))) : '';
    D.config[k] = v; if (k === 'regraBase') sincronizarFaturamento(); salvar(); aviso('Regra da comissão salva ✓'); render();
  }
});

/* ---------- faturamento automático: pedido importado = pedido faturado ----------
   A Labor não envia NF ao representante. O espelho do pedido já traz número, total e condição,
   então as parcelas são geradas a partir da data do pedido. Sem relatório: parcela conta como paga no vencimento. Com relatório: vale o relatório. */
function baseComissaoPedido(p) {
  const itens = p.itens || [];
  const produtos = r2(itens.reduce((s, i) => s + (+i.qtd || 0) * (+i.preco || 0), 0));
  const ipi = r2(itens.reduce((s, i) => s + (+i.ipi || 0), 0)), st = r2(itens.reduce((s, i) => s + (+i.st || 0), 0));
  const total = +p.total || r2(produtos + ipi + st + (+p.frete || 0));
  const regra = D.config.regraBase || 'totalNF';
  return { total, base: regra === 'totalNF' ? total : regra === 'produtosIPI' ? r2(produtos + ipi) : produtos };
}
/* ---------- relatório de comissões da Labor: confronto parcela a parcela ---------- */
const chaveRel = (ped, parc) => String(ped || '').replace(/^0+/, '') + '|' + String(parc || '01').padStart(2, '0');
/* 08/12/2026: além de pedido|parcela, indexa também por título (= número da NF) para casar as notas importadas */
function indiceRelLabor() { const M = new Map(); for (const r of D.relLabor || []) for (const l of r.linhas) { M.set(chaveRel(l.pedido, l.parcela), { ...l, relId: r.id }); M.set('NF' + chaveRel(l.titulo, l.parcela), { ...l, relId: r.id }); } return M; }
function coberturaRel() { return (D.relLabor || []).reduce((m, r) => (r.periodo.fim || '') > m ? r.periodo.fim : m, ''); }
// Regras: consta no relatório → paga na Dt. Comissão; venceu dentro do período já coberto por relatório e não consta → não paga, vai para o mês seguinte;
// depois do último relatório → considerada paga no vencimento (clientes adimplentes) até o próximo relatório confirmar.
function aplicarStatus(p, nf, IDX, COB) {
  let mud = false; const h = hoje();
  for (const pa of nf.parcelas) {
    /* nota importada: casa pelo número da NF; se não achar e o pedido tiver uma só nota, tenta pedido|parcela */
    const l = nf.auto ? IDX.get(chaveRel(p.numero, pa.n)) : (IDX.get('NF' + chaveRel(nf.numero, pa.n)) || ((p.notas || []).length === 1 ? IDX.get(chaveRel(p.numero, pa.n)) : null));
    let pagoEm = '', fonte = '', adiado = '', comRel = null, valorRel = null;
    if (l) { pagoEm = l.dtCom; fonte = 'relatório'; comRel = l.comissao; valorRel = l.valor; }
    /* 08/12/2026 (pedido do usuário): venda À VISTA → comissão lançada imediatamente, na emissão da nota */
    else if (pa.vista && pa.vencimento <= h) { pagoEm = pa.vencimento; fonte = 'vencimento'; }
    else if (COB && pa.vencimento <= COB) adiado = addDias(COB, 1);
    else if (pa.vencimento <= h) { pagoEm = pa.vencimento; fonte = 'vencimento'; }
    if (pa.pagoEm !== pagoEm || (pa.fonte || '') !== fonte || (pa.adiado || '') !== adiado || (pa.comRel ?? null) !== comRel || (pa.valorRel ?? null) !== valorRel) { Object.assign(pa, { pagoEm, fonte, adiado, comRel, valorRel }); mud = true; }
  }
  return mud;
}
function faturarAuto(p, IDX = indiceRelLabor(), COB = coberturaRel()) {
  if (!p || p.cancelado) return false;
  /* 08/12/2026: pedido com nota fiscal importada usa as duplicatas da nota (vencimentos reais); não estima mais pela data do pedido */
  const reais = (p.notas || []).filter(n => !n.auto);
  if (reais.length) { let mud = false; for (const nf of reais) { const b = typeof baseComissaoNF === 'function' && nf.fonte === 'nf' ? baseComissaoNF({ total: nf.valor, produtos: nf.produtos, ipi: nf.ipi }) : nf.base; if (b != null && nf.base !== b) { nf.base = b; mud = true; } if (aplicarStatus(p, nf, IDX, COB)) mud = true; } if (p.notas.length !== reais.length) { p.notas = reais; mud = true; } return mud; }
  const { total, base } = baseComissaoPedido(p);
  const emissao = p.data || hoje();
  const novas = gerarParcelas(total, emissao, p.condicao);
  if (!novas.length) return false;
  const ant = (p.notas || [])[0];
  if (ant && ant.auto && ant.valor === total && ant.base === base && ant.emissao === emissao && ant.condicao === p.condicao && ant.parcelas.length === novas.length) return aplicarStatus(p, ant, IDX, COB);
  p.notas = [{ id: ant ? ant.id : uid(), auto: true, numero: String(p.numero || ''), serie: '', emissao, condicao: p.condicao, valor: total, base, itens: (p.itens || []).map((it, i) => ({ i, qtd: +it.qtd || 0 })), parcelas: novas }];
  aplicarStatus(p, p.notas[0], IDX, COB);
  return true;
}
function sincronizarFaturamento() {
  if (!D.config.regraV2) { D.config.regraBase = 'totalNF'; D.config.regraV2 = true; }
  /* 07/12/2026 — confirmado com o usuário: a Labor paga a comissão sobre o valor cheio da parcela
     (com IPI, ST e frete; ex.: pedido 708899, parcela 6.194,64 → 185,84 = 3%). Passa a base para "total da NF" uma vez. */
  if (!D.config.regraV3) { D.config.regraBase = 'totalNF'; D.config.regraV3 = true; }
  /* 08/12/2026 — confirmado de novo com o usuário ("Total da nota (174,35)"): a configuração tinha voltado para "produtos";
     volta para o total da NF uma vez. Depois disso, vale o que o usuário escolher na Configuração. */
  if (!D.config.regraV4) { D.config.regraBase = 'totalNF'; D.config.regraV4 = true; }
  if (!Array.isArray(D.relLabor)) D.relLabor = [];
  const IDX = indiceRelLabor(), COB = coberturaRel(); let n = 0;
  for (const p of D.pedidos || []) if (faturarAuto(p, IDX, COB)) n++;
  if (n) salvar(); return n;
}
todasParcelas = function () {
  const out = [];
  for (const p of D.pedidos) { if (p.cancelado) continue; for (const nf of p.notas || []) for (const pa of nf.parcelas || []) out.push({ p, nf, pa, com: pa.comRel != null ? pa.comRel : comPa(p, nf, pa) }); }
  return out;
};
const mesDe = (iso) => MESES[Number(iso.slice(5, 7)) - 1] + '/' + iso.slice(0, 4);
situacaoParcela = function (pa) {
  if (pa.fonte === 'relatório') return tag(`Paga ${dtCurta(pa.pagoEm)} ✓ relatório`, 'verde');
  if (pa.vista && pa.pagoEm) return tag(`À vista · comissão lançada ${dtCurta(pa.pagoEm)}`, 'azul');
  if (pa.pagoEm) return tag(`Venceu ${dtCurta(pa.pagoEm)} · paga (estimado)`, 'azul');
  if (pa.adiado) return tag(`Não consta no relatório → ${mesDe(pa.adiado)}`, 'amarelo');
  const d = difDias(hoje(), pa.vencimento);
  return tag(d === 0 ? 'Vence hoje' : `Vence em ${d} dia${d === 1 ? '' : 's'}`, d <= 7 ? 'amarelo' : 'cinza');
};
mapaCiclos = function () {
  const M = new Map(); const h = hoje();
  const g = (id) => { if (!M.has(id)) M.set(id, { ...infoCiclo(id), rel: 0, relN: 0, temRel: false, dup: 0, dupN: 0, sis: 0, sisN: 0, prev: 0, prevN: 0, atrasoPrev: 0, aj: 0, ajN: 0 }); return M.get(id); };
  /* ACERTO DE CONTAS (10/12/2026, pedido do usuário): débitos/créditos lançados à mão no mês de comissão; entram no valor do mês */
  for (const a of D.ajustes || []) { if (!a || !a.ciclo) continue; const x = g(a.ciclo); x.aj += Number(a.valor) || 0; x.ajN++; }
  for (const r of D.relLabor || []) for (const l of r.linhas) { const x = g(cicloDe(l.dtCom)); x.rel += l.comissao; x.relN++; x.temRel = true; }
  for (const { pa, com } of todasParcelas()) {
    if (pa.pagoEm) { const x = g(cicloDe(pa.pagoEm)); x.sis += com; x.sisN++; }
    else { const v = pa.adiado || (pa.vencimento < h ? h : diaUtilVenc(pa.vencimento)); const x = g(cicloDe(v)); x.prev += com; x.prevN++; if (pa.adiado) x.atrasoPrev += com; }
  }
  g(cicloDe(h));
  for (const x of M.values()) { x.rel = r2(x.rel); x.sis = r2(x.sis); x.prev = r2(x.prev); x.aj = r2(x.aj); x.estimado = r2((x.temRel ? x.rel : r2(x.sis + (x.situacao === 'Em andamento' || x.situacao === 'Futuro' ? x.prev : 0))) + x.aj); }
  return M;
};
async function importarRelLabor() {
  const [f] = await escolherArquivo('.pdf'); if (!f) return;
  let r; carregando(true, 'Lendo relatório…');
  try { r = parseRelComLabor(await textoDoPdf(await f.arrayBuffer())); } catch (e) { carregando(false); return aviso('Relatório: ' + e.message, 7000); }
  carregando(false);
  const ped = new Map(D.pedidos.filter(p => !p.cancelado).map(p => [String(p.numero).replace(/^0+/, ''), p]));
  const comPed = r.linhas.filter(l => ped.has(l.pedido.replace(/^0+/, ''))), semPed = r.linhas.filter(l => !ped.has(l.pedido.replace(/^0+/, '')));
  const chaves = new Set(r.linhas.map(l => chaveRel(l.pedido, l.parcela)));
  const naoPagas = todasParcelas().filter(x => x.pa.vencimento <= r.periodo.fim && !chaves.has(chaveRel(x.p.numero, x.pa.n)) && x.pa.fonte !== 'relatório');
  const existe = (D.relLabor || []).find(x => x.periodo.ini === r.periodo.ini && x.periodo.fim === r.periodo.fim);
  const m = modal(`<div class="m-topo">📄 Relatório de comissões · ${dt(r.periodo.ini)} a ${dt(r.periodo.fim)}<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
    <div class="info-grid"><div><span>Comissão do relatório</span><b>${brl(r.total)}</b></div><div><span>Parcelas pagas</span>${r.linhas.length}</div><div><span>Emissão</span>${dt(r.emissao)}</div><div><span>Vendedor</span>${esc(r.vendedor ? r.vendedor.cod + ' · ' + r.vendedor.nome : '—')}</div></div>
    <div class="aviso verde">✓ ${comPed.length} parcela(s) de pedidos importados no sistema serão marcadas como <b>pagas</b> na data de comissão do relatório.</div>
    ${semPed.length ? `<div class="aviso azul">📦 ${semPed.length} parcela(s) de ${new Set(semPed.map(l => l.pedido)).size} pedido(s) que ainda não foram importados (${brl(semPed.reduce((s, l) => s + l.comissao, 0))} de comissão). Entram no total do mês; importe os pedidos para acompanhar.</div>` : ''}
    ${naoPagas.length ? `<div class="aviso amarelo">⏭️ ${naoPagas.length} parcela(s) do sistema venceram até ${dt(r.periodo.fim)} e <b>não constam</b> no relatório: vão para ${mesDe(addDias(r.periodo.fim, 1))}.</div>` : ''}
    ${r.avisos.length ? `<div class="aviso vermelho">${r.avisos.map(esc).join('<br>')}</div>` : ''}
    ${existe ? '<div class="mini">Já existe um relatório deste período: ele será substituído.</div>' : ''}</div>
    <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="okRel">Confrontar e salvar</button></div>`);
  $('#okRel', m).onclick = () => {
    D.relLabor = (D.relLabor || []).filter(x => x !== existe);
    D.relLabor.push({ id: uid(), periodo: r.periodo, emissao: r.emissao, arquivo: f.name, vendedor: r.vendedor, linhas: r.linhas, total: r.total, importadoEm: new Date().toISOString() });
    for (const c of D.clientes || []) if (!c.abrev) { const l = r.linhas.find(l => String(c.cod || '').startsWith(l.cliCod)); if (l) c.abrev = l.cliente; }
    sincronizarFaturamento(); salvar(); fecharModal(); UI.ciclo = cicloDe(r.linhas[0].dtCom); aviso('Relatório confrontado ✓'); location.hash = 'comissao'; render();
  };
}
function htmlConferenciaLabor(c) {
  const linhas = (D.relLabor || []).flatMap(r => r.linhas).filter(l => cicloDe(l.dtCom) === c.id);
  if (!linhas.length) return '';
  const ped = new Map(D.pedidos.map(p => [String(p.numero).replace(/^0+/, ''), p]));
  const P = todasParcelas(); const parc = new Map(P.map(x => [chaveRel(x.p.numero, x.pa.n), x]));
  const ok = [], semPed = [];
  for (const l of linhas) { const x = parc.get(chaveRel(l.pedido, l.parcela)); if (x) ok.push({ l, x }); else semPed.push(l); }
  const adiadas = P.filter(x => x.pa.adiado && x.pa.vencimento <= c.fim && x.pa.vencimento >= c.ini);
  const dif = ok.filter(({ l, x }) => Math.abs(l.valor - x.pa.valor) > 0.05 || Math.abs(l.comissao - r2(l.base * l.pct / 100)) > 0.05 || Math.abs(l.pct - pctDe(x.p)) > 0.001);
  const tot = r2(linhas.reduce((s, l) => s + l.comissao, 0));
  return `<div class="card pad" style="margin-top:16px"><h3>📄 Conferência com o relatório da Labor · ${esc(c.nomeMes)}<span class="mais">${tag(brl(tot), 'verde')}</span></h3>
    <div class="grade g4" style="margin-bottom:12px">
      <div class="an-kpi"><span>No relatório</span><b>${linhas.length} parcela(s)</b><small>${brl(tot)} de comissão</small></div>
      <div class="an-kpi"><span>Batem com o sistema</span><b>${ok.length}</b><small>${dif.length ? dif.length + ' com diferença' : 'sem diferenças'}</small></div>
      <div class="an-kpi"><span>Parcelas de pedidos não importados</span><b>${semPed.length}</b><small>${brl(semPed.reduce((s, l) => s + l.comissao, 0))}</small></div>
      <div class="an-kpi"><span>Não pagas → mês seguinte</span><b>${adiadas.length}</b><small>${brl(adiadas.reduce((s, x) => s + x.com, 0))}</small></div>
    </div>
    ${adiadas.length ? `<div class="aviso amarelo"><div>⏭️ <b>Venceram no mês e não constam no relatório</b> (passam para ${mesDe(adiadas[0].pa.adiado)}): ${adiadas.map(x => `pedido ${esc(x.p.numero)} parc. ${esc(x.pa.n)} · ${esc(curtoCliente(x.p.clienteId))} · venc. ${dt(x.pa.vencimento)} · ${brl(x.pa.valor)}`).join('; ')}</div></div>` : ''}
    <div class="tab-wrap"><table><thead><tr><th>Pedido</th><th>Parc.</th><th>Cliente (relatório)</th><th>Vencimento</th><th>Dt. comissão</th><th class="n">Valor título</th><th class="n">Valor sistema</th><th class="n">%</th><th class="n">Comissão</th><th>Conferência</th></tr></thead><tbody>
    ${[...ok.map(o => ({ ...o, k: 0 })), ...semPed.map(l => ({ l, k: 1 }))].sort((a, b) => a.l.dtCom.localeCompare(b.l.dtCom)).map(({ l, x }) => {
      const st = !x ? tag('pedido não importado', 'cinza') : Math.abs(l.valor - x.pa.valor) > 0.05 ? tag(`valor difere ${brl(r2(l.valor - x.pa.valor))}`, 'amarelo') : Math.abs(l.comissao - r2(l.base * l.pct / 100)) > 0.05 || Math.abs(l.pct - pctDe(x.p)) > 0.001 ? tag(`comissão ≠ ${n2(pctDe(x.p)).replace(',00', '')}% (${brl(r2(l.base * pctDe(x.p) / 100))})`, 'amarelo') : tag('✓ confere', 'verde');
      return `<tr ${x ? `class="clica" data-a="abrirPedido" data-id="${x.p.id}"` : ''}><td class="forte">${esc(l.pedido)}</td><td>${esc(l.parcela)}</td><td>${esc(l.cliente)}</td><td>${dt(l.venc)}</td><td>${dt(l.dtCom)}${l.dtCom > l.venc ? ` <span class="mini" style="color:var(--vermelho)">+${difDias(l.venc, l.dtCom)}d</span>` : ''}</td><td class="n">${brl(l.valor)}</td><td class="n mini">${x ? brl(x.pa.valor) : '—'}</td><td class="n ${Math.abs(l.pct - 3) > 0.001 ? 'forte' : ''}">${n2(l.pct)}</td><td class="n forte">${brl(l.comissao)}</td><td>${st}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="5">${linhas.length} parcela(s)</td><td class="n">${brl(r2(linhas.reduce((s, l) => s + l.valor, 0)))}</td><td></td><td></td><td class="n">${brl(tot)}</td><td></td></tr></tfoot></table></div>
    ${linhas.some(l => Math.abs(l.comissao - r2(l.base * 3 / 100)) > 0.05) ? `<div class="aviso amarelo" style="margin-top:10px">💲 Linhas com comissão diferente de 3% da base: ${linhas.filter(l => Math.abs(l.comissao - r2(l.base * 3 / 100)) > 0.05).map(l => `pedido ${esc(l.pedido)}/${esc(l.parcela)}: ${n2(l.pct)}% → ${brl(l.comissao)} (3% seria ${brl(r2(l.base * 0.03))})`).join('; ')}</div>` : ''}
  </div>`;
}

// pedido editado (condição, data, itens): as parcelas acompanham ao redesenhar a tela
const _renderBase = render; render = function () { if (/^#pedidos\b/.test(location.hash)) history.replaceState(null, '', '#importar'); try { if (D && D.pedidos) sincronizarFaturamento(); } catch (e) { console.error(e); } return _renderBase.apply(this, arguments); };

/* =====================================================================
   DASHBOARD LABOR · inteligência comercial (tudo calculado no navegador, sem envio externo)
   ===================================================================== */
UI.dl = UI.dl || { per: '12', inat: 45, cli: '' };
const famDe = (txt) => String(txt || '').trim().split(/[\s(.]/)[0].toUpperCase() || '—';
const r0 = (v) => Math.round(v);
const subFam = (txt) => String(txt || '').trim().toUpperCase().split(/[\s(]+/).slice(0, 2).join(' ').replace(/\.$/, '');
/* 21/12/2026: no fim do mês o setMonth pulava para o mês seguinte (31/03 − 1 mês dava 03/03). Agora o dia fica no último dia do mês, se preciso. */
function mesesAtras(n) { const [y, m, d] = hoje().split('-').map(Number); const ult = new Date(Date.UTC(y, m - 1 - n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 - n, Math.min(d, ult))).toISOString().slice(0, 10); }

/* atraso médio de pagamento por cliente, aprendido dos relatórios de comissão */
function atrasosRel() {
  const por = new Map();
  for (const r of D.relLabor || []) for (const l of r.linhas) {
    const k = l.cliCod; if (!por.has(k)) por.set(k, { cod: k, nome: l.cliente, d: [], valor: 0, com: 0, n: 0 });
    const o = por.get(k); o.d.push(difDias(l.venc, l.dtCom)); o.valor += l.valor; o.com += l.comissao; o.n++;
  }
  for (const o of por.values()) { o.medio = o.d.reduce((a, b) => a + b, 0) / o.d.length; o.max = Math.max(...o.d); o.pontual = o.d.filter(x => x <= 0).length; }
  return por;
}
function relDoCliente(c, AT) {
  if (!c) return null;
  const cod = String(c.cod || '').replace(/\D/g, '');
  for (const o of AT.values()) if ((cod && cod.startsWith(o.cod)) || (c.abrev && semAcento(c.abrev) === semAcento(o.nome)) || semAcento(c.nome || '').startsWith(semAcento(o.nome))) return o;
  return null;
}

function biLabor() {
  const h = hoje(), ini = UI.dl.per === 'tudo' ? '0000' : mesesAtras(Number(UI.dl.per));
  const peds = D.pedidos.filter(p => !p.cancelado);
  const noPer = peds.filter(p => (p.data || '') >= ini);
  const AT = atrasosRel();
  const pct = (p) => pctDe(p);
  // clientes
  const cli = new Map();
  for (const p of peds) {
    const id = p.clienteId; if (!cli.has(id)) cli.set(id, { id, c: cliente(id), peds: [], perPeds: [], total: 0, com: 0, fams: new Map(), prods: new Set(), ultima: '' });
    const o = cli.get(id); o.peds.push(p); o.ultima = (p.data || '') > o.ultima ? p.data : o.ultima;
    p.itens.forEach(it => { o.prods.add(String(it.codigo)); const f = subFam(it.descricao); o.fams.set(f, (o.fams.get(f) || 0) + (+it.qtd || 0) * (+it.preco || 0)); });
    if ((p.data || '') >= ini) { o.perPeds.push(p); o.total += +p.total || 0; o.com += (p.notas || []).reduce((s, nf) => s + comNF(p, nf), 0); }
  }
  const totalPer = r2(noPer.reduce((s, p) => s + (+p.total || 0), 0));
  const clientes = [...cli.values()].map(o => {
    const rel = relDoCliente(o.c, AT);
    const datas = o.peds.map(p => p.data).filter(Boolean).sort();
    const intervalo = datas.length > 1 ? difDias(datas[0], datas[datas.length - 1]) / (datas.length - 1) : null;
    return { ...o, rel, nome: o.c ? (o.c.abrev || o.c.nome) : '—', share: totalPer ? o.total / totalPer * 100 : 0, dias: o.ultima ? difDias(o.ultima, h) : null, ticket: o.perPeds.length ? o.total / o.perPeds.length : 0, intervalo };
  }).sort((a, b) => b.total - a.total || (b.ultima || '').localeCompare(a.ultima || ''));
  const ativos = clientes.filter(c => c.total > 0);
  const top1 = ativos[0] ? ativos[0].share : 0, top3 = ativos.slice(0, 3).reduce((s, c) => s + c.share, 0);
  // meses (faturado pela data do pedido, comissão pelo mês de recebimento)
  const M = mapaCiclos(); const meses = new Map();
  const g = (k) => { if (!meses.has(k)) meses.set(k, { k, fat: 0, peds: 0, com: 0, comRel: false }); return meses.get(k); };
  for (const p of noPer) { const x = g(p.data.slice(0, 7)); x.fat += +p.total || 0; x.peds++; }
  for (const c of M.values()) { const k = c.pag.slice(0, 7); if (UI.dl.per !== 'tudo' && k < ini.slice(0, 7)) continue; const x = g(k); x.com += c.estimado || r2(c.sis + c.prev); x.comRel = x.comRel || c.temRel; }
  const serie = [...meses.values()].sort((a, b) => a.k.localeCompare(b.k));
  // produtos e famílias (ABC)
  const prod = new Map(), fam = new Map();
  for (const p of noPer) for (const it of p.itens) {
    const v = (+it.qtd || 0) * (+it.preco || 0); const k = String(it.codigo);
    if (!prod.has(k)) prod.set(k, { codigo: k, desc: it.descricao, v: 0, q: 0, cli: new Set(), peds: 0 });
    const o = prod.get(k); o.v += v; o.q += +it.qtd || 0; o.cli.add(p.clienteId); o.peds++;
    const f = famDe(it.descricao); fam.set(f, (fam.get(f) || 0) + v);
  }
  const prods = [...prod.values()].sort((a, b) => b.v - a.v); const totProd = prods.reduce((s, x) => s + x.v, 0);
  let ac = 0; prods.forEach(x => { ac += x.v; x.acum = totProd ? ac / totProd * 100 : 0; x.classe = x.acum - x.v / totProd * 100 < 80 ? 'A' : x.acum - x.v / totProd * 100 < 95 ? 'B' : 'C'; x.pr = produto(x.codigo); });
  const familias = [...fam.entries()].sort((a, b) => b[1] - a[1]);
  // previsão de comissão ajustada pelo atraso de cada cliente
  const prev = new Map();
  for (const { p, pa, com } of todasParcelas()) {
    if (pa.pagoEm) continue;
    const c = clientes.find(x => x.id === p.clienteId); const atr = c && c.rel ? Math.max(0, Math.round(c.rel.medio)) : 0;
    const base = pa.adiado || pa.vencimento; let ajust = addDias(base, atr); if (ajust < h) ajust = h; let pelo = base < h ? h : base;
    const kV = infoCiclo(cicloDe(pelo)).pag.slice(0, 7), kA = infoCiclo(cicloDe(ajust)).pag.slice(0, 7);
    if (!prev.has(kV)) prev.set(kV, { k: kV, venc: 0, ajust: 0 }); if (!prev.has(kA)) prev.set(kA, { k: kA, venc: 0, ajust: 0 });
    prev.get(kV).venc += com; prev.get(kA).ajust += com;
  }
  const previsao = [...prev.values()].sort((a, b) => a.k.localeCompare(b.k));
  // oportunidades: promoções em estoque nas famílias que o cliente já compra e que ele ainda não comprou
  const promos = PROD.produtos.filter(x => x.promo && !/fora/i.test(x.estoque));
  const oportunidades = clientes.map(c => {
    const fams = [...c.fams.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const lista = promos.filter(x => fams.includes(subFam(x.nome)) && !c.prods.has(String(x.codigo))).map(x => ({ ...x, desc: (1 - x.promo / x.lista) * 100, famRank: fams.indexOf(subFam(x.nome)) })).sort((a, b) => a.famRank - b.famRank || b.desc - a.desc);
    return { c, lista };
  }).filter(o => o.lista.length);
  // estoque dos produtos que a carteira compra
  const foraCarteira = prods.filter(x => x.pr && /fora/i.test(x.pr.estoque));
  return { h, ini, noPer, totalPer, clientes, ativos, top1, top3, serie, prods, totProd, familias, previsao, oportunidades, foraCarteira, AT, M };
}

function barraH(v, max, cor) { return `<div class="barra" style="height:8px"><i style="width:${max > 0 ? Math.max(1.5, v / max * 100) : 0}%${cor ? ';background:' + cor : ''}"></i></div>`; }
