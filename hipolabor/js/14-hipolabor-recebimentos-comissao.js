/* 14 — RECEBIMENTOS E COMISSÃO · NOVO MÓDULO (começado do zero em 10/12/2026, a pedido do usuário)
   O módulo anterior (faturamento automático, espelhos, acertos, auditoria) foi tirado do sistema e guardado em
   _arquivo/recebimentos-comissao-antigo-2026-12-10. As regras deste módulo são definidas uma a uma com o usuário.

   REGRAS CONFIRMADAS PELO USUÁRIO (10/12/2026):
   1) Parcelas (vencimento e valor) de cada nota: do espelho da nota (DANFE), ou do espelho do pedido importado do
      sistema Hot Sales, ou do prazo digitado pelo usuário. Nada de prazo suposto.
   2) Ciclo: pagamentos dos clientes de 27 de um mês a 26 do mês seguinte → comissão recebida no dia 10 do mês seguinte.
   3) Comissão: 2% sobre o VALOR TOTAL DA NOTA.
   4) Parcela vencida sem relatório oficial: entra na previsão como ESTIMADA (nunca como paga). Só o relatório oficial
      de comissão confirma. Se não vier no relatório, passa para o recebimento seguinte.
   Regra permanente: vencimento não é pagamento; estimativa nunca vira fato financeiro sem fonte de confirmação.

   PARTE 1 (10/12/2026): importar o espelho da nota (DANFE). Cada nota fica em D.rc.notas[nº sem zeros]; as parcelas são
   exatamente as duplicatas do espelho. O PDF fica guardado (ARQ 'nf-<nº>').
   PARTE 2 (10/12/2026): relatório oficial de comissão (.xlsx da Hipolabor). Fica em D.rc.relatorios (um por ciclo).
   Cada linha (NF + parcela) é pagamento CONFIRMADO, com a data de liquidação e o valor de comissão do relatório.
   Linha de NF sem espelho também conta (é fato oficial). Parcela sem linha num ciclo que já tem relatório passa para o
   ciclo seguinte (regra 4).
   LINHA REPETIDA (decisão do usuário, 10/12/2026): vale o total do relatório (o que a Hipolabor pagou); a parcela conta
   uma vez só e o valor pago a mais fica como DESCONTO previsto no recebimento seguinte. Quando o relatório desse
   recebimento seguinte for importado, vale o relatório (o desconto previsto deixa de ser somado). */
(function () {
  const garantir = () => { if (!D.rc || typeof D.rc !== 'object') D.rc = { notas: {} }; if (!D.rc.notas) D.rc.notas = {}; if (!D.rc.relatorios) D.rc.relatorios = []; return D.rc; };
  const pct = () => Number(D.config.comissaoPct) || 2;
  const comDe = (v) => r2((Number(v) || 0) * pct() / 100); // regra 3: % sobre o valor (total da nota = soma das parcelas)
  const chave = (n) => soDig(n).replace(/^0+/, '');
  const kPar = (nf, par) => chave(nf) + '|' + (Number(soDig(par)) || 0);
  const proxCiclo = (id) => { let [y, m] = id.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${z(m)}`; };
  const corta = (t, w) => `<span title="${esc(t)}" style="display:inline-block;max-width:${w}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle">${esc(t)}</span>`;

  function temDadosAntigos() {
    return (D.comissoes || []).length || (D.relatorios || []).length || ((D.faturados && D.faturados.linhas) || []).length
      || Object.keys(D.danfes || {}).length || (D.ajustes || []).length || D.pedidos.some(p => (p.notas || []).length);
  }

  /* ---------- parcelas: espelho + relatório oficial ---------- */
  function confirmacoes() {
    const m = new Map(); // NF|parcela → linha do relatório
    for (const r of garantir().relatorios) for (const l of r.linhas) { const k = kPar(l.nf, l.par); if (!m.has(k)) m.set(k, { ...l, rel: r }); }
    return m;
  }
  function excedentes() { // linhas que repetem uma parcela já paga (no mesmo relatório ou em outro anterior)
    const vistos = new Set(), out = [];
    for (const r of [...garantir().relatorios].sort((a, b) => a.ciclo.localeCompare(b.ciclo))) for (const l of r.linhas) {
      const k = kPar(l.nf, l.par); if (vistos.has(k)) out.push({ ...l, rel: r, ciclo: r.ciclo, desconto: proxCiclo(r.ciclo) }); else vistos.add(k);
    }
    return out;
  }
  function parcelas() {
    const h = hoje(), R = garantir(), conf = confirmacoes(), out = [], usadas = new Set();
    const comRel = new Set(R.relatorios.map(r => r.ciclo));
    const andar = (c) => { while (comRel.has(c)) c = proxCiclo(c); return c; }; // regra 4: sem linha no relatório → próximo recebimento
    for (const [k, n] of Object.entries(R.notas)) for (const d of n.duplicatas || []) {
      const c = conf.get(kPar(k, d.num));
      if (c) { usadas.add(kPar(k, d.num)); out.push({ k, n, d, venc: d.venc, valor: d.valor, sit: 'paga', liq: c.liquidacao, com: c.valor, comCalc: comDe(d.valor), linha: c, ciclo: cicloDe(c.liquidacao) }); continue; }
      const vencida = d.venc < h; // vence hoje ainda é "a vencer"
      out.push({ k, n, d, venc: d.venc, valor: d.valor, sit: vencida ? 'vencida' : 'aVencer', com: comDe(d.valor), ciclo: andar(cicloDe(diaUtilVenc(d.venc))), cicloVenc: cicloDe(diaUtilVenc(d.venc)) });
    }
    // linhas do relatório de NFs sem espelho: pagamento confirmado mesmo assim
    for (const [key, c] of conf) if (!usadas.has(key)) {
      const k = chave(c.nf);
      out.push({ k, n: { numero: c.nf, cliente: { nome: c.abrev, cnpj: '' }, semEspelho: true }, d: { num: c.par }, venc: c.vencimento, valor: c.base, sit: 'paga', liq: c.liquidacao, com: c.valor, linha: c, ciclo: cicloDe(c.liquidacao), semEspelho: true });
    }
    return out.sort((a, b) => (b.venc || '').localeCompare(a.venc || '') || b.k.localeCompare(a.k) || String(b.d.num).localeCompare(String(a.d.num))); // mais novo primeiro (pedido do usuário)
  }
  const grupoTag = (...t) => `<span style="display:inline-flex;flex-wrap:wrap;gap:4px">${t.join('')}</span>`;
  const sitTag = (x) => {
    if (x.sit === 'paga') return grupoTag(tag(`Paga · liquidação ${dtCurta(x.liq)}`, 'verde'), tag('Comissão confirmada', 'verde'), x.semEspelho ? tag('nota sem espelho', 'cinza') : '');
    if (x.sit === 'vencida') return grupoTag(tag(`Vencida ${dtCurta(x.venc)} · sem confirmação`, 'amarelo'), tag(x.ciclo !== x.cicloVenc ? 'Comissão estimada · adiada' : 'Comissão estimada', 'azul'));
    const e = difDias(hoje(), x.venc);
    return grupoTag(tag(e === 0 ? 'Vence hoje' : `Vence em ${e} dia${e === 1 ? '' : 's'}`, e <= 7 ? 'amarelo' : 'cinza'), tag('Comissão prevista', 'cinza'));
  };

  function avisoAntigos() {
    return temDadosAntigos() ? `<div class="aviso amarelo" style="margin-bottom:16px"><div>Ainda há <b>dados do módulo antigo</b> guardados neste navegador (relatórios de comissão, faturados, espelhos, NFs e parcelas, acertos).
      Para começar limpo, apague-os: o sistema baixa um backup completo antes. Pedidos, clientes, produtos e estoque ficam.
      <div style="margin-top:10px"><button class="btn perigo" data-a="zerarRecebimentos">🧹 Apagar os dados antigos de recebimentos e comissão</button></div></div></div>` : '';
  }
  const soma = (l, c) => r2(l.reduce((s, x) => s + (x[c] || 0), 0));
  const pctTxt = () => n2(pct()).replace(',00', '');

  /* ---------- leitura da Hipolabor (27 a 26): trilho do ano inteiro ----------
     Foi da aba Recebimentos para o topo da aba Comissão (pedido do usuário 10/12/2026). Clicar num mês mostra o resumo dele
     e destaca a linha na tabela de comissão. */
  function barraCicloRC(R, P) {
    const PC = UI.rcC ? P.filter(x => x.ciclo === UI.rcC) : P;
    const cAtual = cicloDe(hoje()), antC = (id, n) => { let [y, m] = id.split('-').map(Number); m -= n; while (m < 1) { m += 12; y--; } return `${y}-${z(m)}`; };
    // ano inteiro, com setas para passar de ano e trilho rolável de meses (pedido do usuário 10/12/2026)
    if (UI.rcC && !/^\d{4}-\d{2}$/.test(UI.rcC)) UI.rcC = '';
    // o nome de cada caixa é o mês em que a comissão é RECEBIDA (dia 10): ciclo 27/11–26/12 → Janeiro (pedido do usuário 10/12/2026)
    const recDe = (id) => proxCiclo(id), mesAgora = hoje().slice(0, 7);
    const anoSel = /^\d{4}$/.test(UI.rcAno || '') ? UI.rcAno : (UI.rcC ? recDe(UI.rcC) : mesAgora).slice(0, 4);
    const mesesAno = Array.from({ length: 12 }, (_, i) => antC(`${anoSel}-${z(i + 1)}`, 1)), GA = porCiclo(P);
    const nomeC = (id) => { const m = MESES[Number(id.slice(5, 7)) - 1]; return m.charAt(0).toUpperCase() + m.slice(1) + (id.slice(0, 4) !== hoje().slice(0, 4) ? '/' + id.slice(2, 4) : ''); };
    const setaAno = (n, txt) => `<button class="btn peq" data-a="filtro" data-k="rcAno" data-v="${Number(anoSel) + n}" title="ver ${Number(anoSel) + n}">${txt}</button>`;
    const rolar = (px) => `onclick="this.closest('.rc-ano').querySelector('.rc-trilho').scrollBy({ left: ${px}, behavior: 'smooth' })"`;
    return `<div class="card pad rc-ano" style="margin-bottom:16px;padding:12px 16px"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">
      <b style="margin-right:4px">📆 Leitura da Hipolabor (27 a 26)</b><span class="mini">cada mês = quando você recebe a comissão (dia 10)</span>
      <div class="filtros"><button class="f ${!UI.rcC ? 'on' : ''}" data-a="filtro" data-k="rcC" data-v="">Todos os meses</button></div>
      <span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px">${setaAno(-1, '◀ ' + (Number(anoSel) - 1))}<b style="font-size:16px;min-width:46px;text-align:center">${anoSel}</b>${setaAno(1, (Number(anoSel) + 1) + ' ▶')}</span></div>
      <div class="rc-linha">
        <button class="rc-seta" ${rolar(-340)} title="voltar">‹</button>
        <div class="rc-trilho">
        ${mesesAno.map(id => { const c = infoCiclo(id), g = GA.get(id), on = UI.rcC === id, agora = recDe(id) === mesAgora, n = g ? g.confN + g.estN + g.prevN : 0, m = MESES[Number(recDe(id).slice(5, 7)) - 1], tem = g && (n || g.descN || g.rel);
          return `<button class="rc-mes ${on ? 'on' : ''} ${agora ? 'agora' : ''} ${tem ? '' : 'vazio'}" data-a="filtro" data-k="rcC" data-v="${id}" data-rc-mes="${id}" title="recebe em ${dt(c.pag)} · pagamentos dos clientes de ${nomeCiclo(c)}/${c.fim.slice(0, 4)}">
            <span class="rc-nome">${m.charAt(0).toUpperCase() + m.slice(1)}${agora ? '<i>agora</i>' : ''}</span><span class="rc-per">pgtos ${dtCurta(c.ini)} – ${dtCurta(c.fim)}</span><span class="rc-val">${tem ? brl(g.total) + (g.rel ? ' <em title="relatório oficial importado">✓</em>' : '') : '—'}</span></button>`; }).join('')}
        </div>
        <button class="rc-seta" ${rolar(340)} title="avançar">›</button>
      </div>
      ${UI.rcC ? (() => { const c = infoCiclo(UI.rcC), g = porCiclo(P).get(UI.rcC) || { ...g0(), total: 0 }, rel = R.relatorios.find(r => r.ciclo === UI.rcC);
        const foram = P.filter(x => x.sit !== 'paga' && x.cicloVenc === UI.rcC && x.ciclo !== UI.rcC), vieram = PC.filter(x => x.sit !== 'paga' && x.cicloVenc && x.cicloVenc < UI.rcC);
        const cel = (rot, v, n, cor) => `<div><div class="mini">${rot}</div><b style="font-size:16px${cor ? ';color:' + cor : ''}">${brl(r2(v))}</b>${n != null ? ` <span class="mini">(${n})</span>` : ''}</div>`;
        return `<div style="display:flex;flex-wrap:wrap;gap:22px;margin-top:12px;padding-top:12px;border-top:1px solid var(--borda, #e5e7eb)">
          <div><div class="mini">Pagamentos de ${nomeCiclo(c)}/${c.fim.slice(0, 4)}</div><b style="font-size:16px">recebe em ${dt(c.pag)}</b></div>
          ${cel('Confirmada (relatório)', g.conf, g.confN, 'var(--verde)')}${cel('Estimada (vencida, sem confirmação)', g.est, g.estN)}${cel('Prevista (a vencer)', g.prev, g.prevN)}${g.descN ? cel('Desconto (pago a mais antes)', -g.desc, null, 'var(--vermelho)') : ''}
          <div><div class="mini">Total previsto</div><b style="font-size:18px">${brl(g.total)}</b></div>
          <div class="mini" style="flex-basis:100%;line-height:1.6">${rel ? `✓ Relatório oficial importado: <b>${esc(rel.arquivo)}</b> (${rel.linhas.length} linhas).` : 'Relatório oficial deste ciclo ainda não importado: o valor é previsão.'}
            ${foram.length ? `<br>⏭ <b>${foram.length}</b> parcela(s) que venceram neste ciclo não vieram no relatório e passaram para o ciclo seguinte.` : ''}
            ${vieram.length ? `<br>⏮ <b>${vieram.length}</b> parcela(s) de ciclos anteriores, que não vieram nos relatórios deles, estão contadas aqui.` : ''}</div></div>`; })() : ''}</div>`;
  }
  const centrarTrilho = () => setTimeout(() => { const tr = document.querySelector('.rc-trilho'); const alvo = tr && (tr.querySelector('.rc-mes.on') || tr.querySelector('.rc-mes.agora')); if (alvo) tr.scrollLeft = alvo.offsetLeft - tr.offsetLeft - (tr.clientWidth - alvo.offsetWidth) / 2; }, 0);

  /* ---------- tela Recebimentos ---------- */
  vRecebimentos = function () {
    const R = garantir(), notas = Object.entries(R.notas), P = parcelas();
    const F = { todas: ['Todas', () => true], aVencer: ['A vencer', x => x.sit === 'aVencer'], vencidas: ['Vencidas sem confirmação', x => x.sit === 'vencida'], pagas: ['Pagas confirmadas', x => x.sit === 'paga'] };
    if (!F[UI.rcF]) UI.rcF = 'todas';
    const PC = P; // a leitura por mês (27 a 26) agora fica na aba Comissão
    const lista = BUSCA.registros(PC.filter(F[UI.rcF][1]), UI.rcB, x => [x.n.numero, x.n.cliente.nome, x.n.cliente.cnpj].join(' '), { campo: 'rcB', base: PC });
    const av = P.filter(x => x.sit === 'aVencer'), ve = P.filter(x => x.sit === 'vencida'), pg = P.filter(x => x.sit === 'paga');
    const totNotas = r2(notas.reduce((s, [, n]) => s + (n.total || 0), 0));
    return `<div class="cab-sec"><h2>Recebimentos</h2><span class="sub">parcelas pelo espelho da nota · pagamento só pelo relatório oficial · vencer não é pagar</span>
      <div class="acoes"><button class="btn prim" data-a="rcImportarEspelhos">📄 Importar espelhos da nota (PDF)</button><button class="btn" data-a="importarRelatorio">📊 Importar relatório de comissão (.xlsx)</button></div></div>
    ${avisoAntigos()}
    <div class="grade g4">
      <div class="card kpi rc-cartao" data-a="rcVerSecao" data-ir="notas" data-id="nfTodas" title="abrir a lista das notas na aba Notas fiscais"><div class="rot">🧾 Notas importadas</div><div class="val">${notas.length}</div><div class="det">${brl(totNotas)} · comissão ${brl(comDe(totNotas))} (${pctTxt()}% do total)</div><span class="rc-ver">ver notas →</span></div>
      <div class="card kpi rc-cartao ${UI.rcF === 'aVencer' ? 'rc-on' : ''}" data-a="rcVerSit" data-v="aVencer" title="mostrar só as parcelas a vencer"><div class="rot">📅 A vencer</div><div class="val">${brl(soma(av, 'valor'))}</div><div class="det">${av.length} parcela(s) · comissão prevista ${brl(soma(av, 'com'))}</div><span class="rc-ver">ver parcelas →</span></div>
      <div class="card kpi amarelo rc-cartao ${UI.rcF === 'vencidas' ? 'rc-on' : ''}" data-a="rcVerSit" data-v="vencidas" title="mostrar só as parcelas vencidas sem confirmação"><div class="rot">⏳ Vencidas sem confirmação</div><div class="val">${brl(soma(ve, 'valor'))}</div><div class="det">${ve.length} parcela(s) · comissão estimada ${brl(soma(ve, 'com'))}</div><span class="rc-ver">ver parcelas →</span></div>
      <div class="card kpi verde rc-cartao ${UI.rcF === 'pagas' ? 'rc-on' : ''}" data-a="rcVerSit" data-v="pagas" title="mostrar só as parcelas pagas confirmadas"><div class="rot">✅ Pagas confirmadas</div><div class="val">${brl(soma(pg, 'valor'))}</div><div class="det">${pg.length} parcela(s) · comissão ${brl(soma(pg, 'com'))}<br>pelo relatório oficial</div><span class="rc-ver">ver parcelas →</span></div>
    </div>
    ${P.length ? `<div class="cab-sec" style="margin-top:16px"><div class="filtros">${Object.entries(F).map(([k, [t]]) => `<button class="f ${UI.rcF === k ? 'on' : ''}" data-a="filtro" data-k="rcF" data-v="${k}">${t} <span style="opacity:.7">${PC.filter(F[k][1]).length}</span></button>`).join('')}</div><input class="inp busca" id="rcB" data-ui="rcB" placeholder="🔎 NF, cliente ou CNPJ" value="${esc(UI.rcB || '')}" style="margin-left:auto" /></div>
    <div class="card"><div class="tab-wrap"><table><thead><tr><th>Vencimento</th><th>Cliente</th><th>NF · parc.</th><th class="n">Valor</th><th class="n">Comissão</th><th>Recebe em</th><th>Situação</th></tr></thead><tbody>
      ${lista.map(x => `<tr><td class="nowrap forte">${dt(x.venc)}</td><td>${corta(x.n.cliente.nome || '', 240)}</td><td class="nowrap">${esc(x.n.numero)} · ${esc(x.d.num)}</td><td class="n">${brl(x.valor)}</td><td class="n">${brl(x.com)}</td><td class="nowrap">${dtPag(infoCiclo(x.ciclo))}</td><td>${sitTag(x)}</td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Nada por aqui.</td></tr>'}
      </tbody><tfoot><tr><td colspan="3">${lista.length} parcela(s)</td><td class="n">${brl(soma(lista, 'valor'))}</td><td class="n">${brl(soma(lista, 'com'))}</td><td colspan="2"></td></tr></tfoot></table></div></div>` : ''}
    ${notas.length ? `<div class="mini" style="margin-top:12px">🧾 As ${notas.length} nota(s) fiscais importadas ficam na aba <a href="#notas">Notas fiscais</a>.</div>` : ''}
    ${!P.length ? `<div class="card pad" style="margin-top:16px;line-height:1.65"><h3 style="margin-top:0">Comece importando os espelhos das notas e os relatórios de comissão</h3>
      <p><b>📄 Importar espelhos da nota (PDF)</b>: um ou vários PDFs de DANFE da Hipolabor. Cada parcela é uma duplicata do espelho (número, vencimento e valor).</p>
      <p><b>📊 Importar relatório de comissão (.xlsx)</b>: o relatório mensal da Hipolabor. Cada linha confirma o pagamento de uma parcela.</p>
      <p class="mini">Comissão: ${pctTxt()}% do valor. Também dá para arrastar os arquivos para a tela.</p></div>` : ''}`;
  };

  /* notas fiscais de um relatório oficial: com espelho importado e sem espelho (faltando) */
  function notasDoRel(r) {
    const R = garantir(), M = new Map();
    for (const l of r.linhas) { const k = chave(l.nf); const n = M.get(k) || { k, nf: l.nf, cliente: l.abrev, pars: [], base: 0, com: 0, emissao: l.emissao, temEsp: !!R.notas[k] }; if (!n.pars.includes(l.par)) n.pars.push(l.par); n.base += l.base; n.com += l.valor; M.set(k, n); }
    return [...M.values()].sort((a, b) => a.cliente.localeCompare(b.cliente) || a.k.localeCompare(b.k));
  }
  function detalheNotasRel(com, sem) {
    const tab = (L, faltando) => `<div class="tab-wrap"><table><thead><tr><th>NF</th><th>Cliente</th><th>Emissão</th><th>Parcelas no relatório</th><th class="n">Valor das parcelas</th><th class="n">Comissão</th>${faltando ? '' : '<th>Espelho</th>'}</tr></thead><tbody>
      ${L.map(n => `<tr><td class="nowrap forte">${esc(n.nf)}</td><td>${corta(faltando ? n.cliente : (garantir().notas[n.k].cliente.nome || n.cliente), 220)}</td><td class="nowrap">${dt(n.emissao)}</td><td class="nowrap">${esc(n.pars.sort().join(', '))}</td><td class="n">${brl(r2(n.base))}</td><td class="n">${brl(r2(n.com))}</td>${faltando ? '' : `<td>${garantir().notas[n.k].temPdf ? `<button class="btn peq" data-a="abrirPdf" data-id="nf-${esc(n.k)}">📄 abrir</button>` : '✓'}</td>`}</tr>`).join('')}
      </tbody></table></div>`;
    return `<div style="padding:6px 4px">
      <h4 style="margin:4px 0 8px">⚠️ Notas sem espelho · faltando (${sem.length})${sem.length ? ' <button class="btn peq" data-a="rcImportarEspelhos" style="margin-left:8px">📄 Importar espelhos</button>' : ''}</h4>
      ${sem.length ? tab(sem, true) : '<div class="mini">Nenhuma: todas as notas deste relatório têm espelho importado.</div>'}
      <h4 style="margin:16px 0 8px">✅ Notas com espelho (${com.length})</h4>
      ${com.length ? tab(com, false) : '<div class="mini">Nenhuma nota deste relatório tem espelho importado ainda.</div>'}</div>`;
  }


  /* ---------- tela Notas fiscais (10/12/2026, pedido do usuário: aba própria entre Recebimentos e Comissão) ----------
     Notas com espelho importado, notas que só aparecem nos relatórios (faltando espelho) e os relatórios oficiais. */
  function vNotasFiscais() {
    /* organizada por mês de leitura da Hipolabor (27 a 26), no mesmo formato da antiga tela de Comissão (pedido do
       usuário 10/12/2026): tabela de meses clicável e, abaixo, o detalhe do mês cruzando relatório oficial × espelhos */
    const R = garantir(), notas = Object.entries(R.notas), P = parcelas(), G = porCiclo(P);
    const todasRel = notasDoRel({ linhas: R.relatorios.flatMap(r => r.linhas) }), falta = todasRel.filter(n => !n.temEsp);
    const totNotas = r2(notas.reduce((s, [, n]) => s + (n.total || 0), 0));
    const ids = [...G.keys()].sort().reverse();
    const aberto = UI.nfC && G.has(UI.nfC) ? UI.nfC : ''; // mês aberto na própria linha (clique abre / clique de novo fecha)
    const corSit = { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' };
    const linhaMes = (id) => {
      const c = infoCiclo(id), g = G.get(id), N = g.rel ? notasDoRel(g.rel) : [], com = N.filter(n => n.temEsp).length, sem = N.length - com;
      const abertas = r2(g.est + g.prev), nAb = g.estN + g.prevN;
      return `<tr class="clica" data-a="rcAbrirMesNF" data-v="${id}" data-nf-mes="${id}" style="${id === aberto ? 'background:#E5F7EF' : ''}"><td class="forte nowrap">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</td><td class="nowrap">${dtPag(c)}</td><td>${tag(c.situacao, corSit[c.situacao])}</td>
        <td class="n">${g.rel ? brl(g.rel.total != null ? g.rel.total : soma(g.rel.linhas, 'valor')) + (g.maisN ? ' ⚠️' : '') : '<span class="mini">—</span>'}</td>
        <td class="nowrap">${g.rel ? `${N.length} NF(s) · ${tag('✓ ' + com, com ? 'verde' : 'cinza')} ${sem ? tag(sem + ' sem espelho', 'amarelo') : ''}` : '<span class="mini">relatório não importado</span>'}</td>
        <td class="n">${nAb ? `${brl(abertas)} <span class="mini">(${nAb})</span>` : '<span class="mini">—</span>'}</td>
        <td class="n" style="${g.descN ? 'color:var(--vermelho)' : ''}">${g.descN ? '− ' + brl(r2(g.desc)) : '<span class="mini">—</span>'}</td>
        <td class="n forte">${brl(g.total)}</td><td class="n nowrap" style="font-size:12px;font-weight:700;color:var(--verde-esc)">${id === aberto ? '▲ fechar' : '▼ abrir'}</td></tr>${id === aberto ? `<tr class="nf-aberto"><td colspan="9" style="padding:4px 12px 16px;background:#F4FAF7;border-bottom:2px solid var(--verde)">${detalheMesNF(id, G, P)}</td></tr>` : ''}`;
    };
    return `<div class="cab-sec"><h2>Notas fiscais</h2><span class="sub">por mês de leitura da Hipolabor (27 a 26) · relatório oficial × espelhos das notas</span>
      <div class="acoes"><button class="btn prim" data-a="rcImportarEspelhos">📄 Importar espelhos da nota (PDF)</button><button class="btn" data-a="importarRelatorio">📊 Importar relatório de comissão (.xlsx)</button></div></div>
    ${avisoAntigos()}
    <div class="grade g4">
      <div class="card kpi verde rc-cartao" data-a="rcVerSecao" data-id="nfTodas" title="abrir a lista de todas as notas com espelho"><div class="rot">✅ Notas com espelho</div><div class="val">${notas.length}</div><div class="det">${brl(totNotas)} · comissão ${brl(comDe(totNotas))} (${pctTxt()}% do total)</div><span class="rc-ver">ver notas →</span></div>
      <div class="card kpi ${falta.length ? 'amarelo' : ''} rc-cartao" data-a="rcVerSecao" data-id="nfFalta" title="abrir a lista das notas sem espelho"><div class="rot">⚠️ Notas sem espelho</div><div class="val">${falta.length}</div><div class="det">aparecem nos relatórios oficiais, mas o espelho ainda não foi importado</div><span class="rc-ver">ver quais faltam →</span></div>
      <div class="card kpi rc-cartao" data-a="rcVerSecao" data-id="nfRels" title="abrir a lista dos relatórios importados"><div class="rot">📊 Relatórios oficiais</div><div class="val">${R.relatorios.length}</div><div class="det">${R.relatorios.reduce((s, r) => s + r.linhas.length, 0)} linha(s) de comissão</div><span class="rc-ver">ver relatórios →</span></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="tab-wrap"><table><thead><tr><th>Liquidações</th><th>Recebe em</th><th>Situação</th><th class="n">Relatório Hipolabor</th><th>Notas fiscais do relatório</th><th class="n">Em aberto pelos espelhos</th><th class="n">Desconto</th><th class="n">Valor do mês</th><th></th></tr></thead><tbody>
      ${ids.map(linhaMes).join('') || '<tr><td colspan="9" class="vazio">Nada ainda. Importe os relatórios de comissão e os espelhos das notas.</td></tr>'}
    </tbody></table></div></div>
    <details class="card pad" id="nfFalta" style="margin-top:16px"><summary class="forte" style="cursor:pointer">⚠️ Notas sem espelho · de todos os relatórios (${falta.length})</summary>
    ${falta.length ? `<div style="display:flex;align-items:center;gap:10px;margin:8px 0"><span class="mini">aparecem nos relatórios oficiais, mas o espelho ainda não foi importado</span><button class="btn peq" data-a="rcImportarEspelhos" style="margin-left:auto">📄 Importar espelhos</button></div><div class="tab-wrap"><table><thead><tr><th>NF</th><th>Cliente</th><th>Emissão</th><th>Parcelas nos relatórios</th><th class="n">Base</th><th class="n">Comissão</th></tr></thead><tbody>
      ${falta.slice().sort((a, b) => (b.emissao || '').localeCompare(a.emissao || '') || b.k.localeCompare(a.k)).map(n => `<tr><td class="nowrap forte">${esc(n.nf)}</td><td>${corta(n.cliente, 240)}</td><td class="nowrap">${dt(n.emissao)}</td><td class="mini">${esc(n.pars.join(' · '))}</td><td class="n">${brl(r2(n.base))}</td><td class="n">${brl(r2(n.com))}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="mini" style="margin-top:8px">Todas as notas dos relatórios já têm espelho.</div>'}
    </details>
    <details class="card pad" id="nfRels" style="margin-top:16px"><summary class="forte" style="cursor:pointer">📊 Relatórios oficiais importados (${R.relatorios.length})</summary>
    ${R.relatorios.length ? `<div class="tab-wrap" style="margin-top:8px"><table><thead><tr><th>Mês</th><th>Recebe em</th><th>Arquivo</th><th class="n">Linhas</th><th class="n">Comissão</th><th>Importado em</th><th></th></tr></thead><tbody>
      ${R.relatorios.slice().sort((a, b) => b.ciclo.localeCompare(a.ciclo)).map(x => { const c = infoCiclo(x.ciclo); return `<tr><td class="nowrap forte">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</td><td class="nowrap">${dtPag(c)}</td><td>${corta(x.arquivo || '', 220)}</td><td class="n">${x.linhas.length}</td><td class="n">${brl(x.total != null ? x.total : soma(x.linhas, 'valor'))}</td><td class="nowrap">${x.importadoEm ? dt(String(x.importadoEm).slice(0, 10)) : '—'}</td><td class="nowrap"><button class="btn peq" data-a="rcVerMesNF" data-v="${x.ciclo}">ver o mês</button> <button class="btn peq" data-a="rcExcluirRel" data-id="${x.id}" title="excluir este relatório">🗑</button></td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="mini" style="margin-top:8px">Nenhum relatório importado.</div>'}
    </details>
    <details class="card pad" id="nfTodas" style="margin-top:16px"><summary class="forte" style="cursor:pointer">🧾 Todas as notas com espelho (${notas.length})</summary>
    ${notas.length ? `<div class="tab-wrap" style="margin-top:8px"><table><thead><tr><th>NF</th><th>Emissão</th><th>Cliente</th><th class="n">Total da nota</th><th class="n">Comissão</th><th>Parcelas</th><th>Espelho</th><th></th></tr></thead><tbody>
      ${notas.sort((a, b) => (b[1].emissao || '').localeCompare(a[1].emissao || '')).map(([k, n]) => `<tr><td class="nowrap forte">${esc(n.numero)}${n.serie ? '-' + esc(n.serie) : ''}</td><td class="nowrap">${dt(n.emissao)}</td><td>${corta(n.cliente.nome + ' · ' + fmtCnpj(n.cliente.cnpj), 240)}</td><td class="n">${brl(n.total)}</td><td class="n">${brl(comDe(n.total))}</td>
        <td class="nowrap">${n.aVista ? 'à vista' : (n.duplicatas || []).length + 'x'} <span class="mini">${esc((n.duplicatas || []).map(d => dtCurta(d.venc)).join(' · '))}</span></td>
        <td class="nowrap">${n.temPdf ? `<button class="btn peq" data-a="abrirPdf" data-id="nf-${esc(k)}" title="${esc(n.arquivo || '')}">📄 abrir</button>` : `<span class="mini">${esc(n.arquivo || '')}</span>`}</td>
        <td class="n"><button class="btn peq excluir-nf" data-a="rcExcluirNota" data-k="${esc(k)}" title="Tirar esta nota do sistema">🗑 excluir</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="vazio">Nenhum espelho importado ainda.</div>'}</details>`;
  }
  const CAB_REL_NF = '<thead><tr><th>Cliente</th><th>NF · parc.</th><th>Emissão</th><th>Vencimento</th><th>Liquidação</th><th class="n">Base</th><th class="n">Comissão</th><th>Pedido ERP</th><th>Espelho</th></tr></thead>';
  function linhaRelNF(l, repetida) {
    const atraso = l.vencimento && l.liquidacao ? difDias(l.vencimento, l.liquidacao) : 0, k = chave(l.nf), n = garantir().notas[k];
    return `<tr><td>${corta(l.abrev, 180)}</td><td class="nowrap">${esc(l.nf)} · ${esc(l.par)}</td><td class="nowrap">${dt(l.emissao)}</td><td class="nowrap">${dt(l.vencimento)}</td><td class="nowrap">${dt(l.liquidacao)}${atraso > 0 ? ` <span class="mini" style="color:var(--vermelho)">+${atraso}d</span>` : ''}</td><td class="n">${brl(l.base)}</td><td class="n">${brl(l.valor)}</td><td>${esc(l.pedidoErp || '')}</td>
      <td class="nowrap">${repetida ? tag('repetida', 'vermelho') : n ? (n.temPdf ? `<button class="btn peq" data-a="abrirPdf" data-id="nf-${esc(k)}">📄 espelho</button>` : tag('✓ espelho', 'verde')) : '<span class="mini">sem espelho</span>'}</td></tr>`;
  }
  function tabParcelasNF(L) {
    if (!L.length) return '<div class="mini">Nenhuma.</div>';
    return `<div class="tab-wrap"><table><thead><tr><th>Vencimento</th><th>Cliente</th><th>NF · parc.</th><th class="n">Valor</th><th class="n">Comissão</th><th>Situação</th></tr></thead><tbody>
      ${L.map(x => `<tr><td class="nowrap forte">${dt(x.venc)}</td><td>${corta(x.n.cliente.nome || '', 220)}</td><td class="nowrap">${esc(x.n.numero)} · ${esc(x.d.num)}</td><td class="n">${brl(x.valor)}</td><td class="n">${brl(x.com)}</td><td>${sitTag(x)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="3">${L.length} parcela(s)</td><td class="n">${brl(soma(L, 'valor'))}</td><td class="n">${brl(soma(L, 'com'))}</td><td></td></tr></tfoot></table></div>`;
  }
  function detalheMesNF(id, G, P) {
    const c = infoCiclo(id), g = G.get(id) || { ...g0(), total: 0 }, rel = g.rel;
    const corSit = { Pago: 'verde', 'A receber': 'amarelo', 'Em andamento': 'azul', Futuro: 'cinza' };
    const cab = `<h3 style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">Mês ${nomeCiclo(c)}/${c.fim.slice(0, 4)} · recebe em ${dtPag(c)} ${tag(c.situacao, corSit[c.situacao])}${rel ? `<button class="btn link peq" data-a="rcExcluirRel" data-id="${esc(rel.id)}" style="margin-left:auto">excluir este relatório</button>` : ''}</h3>`;
    const estimadas = P.filter(x => x.ciclo === id && x.sit === 'vencida'), previstas = P.filter(x => x.ciclo === id && x.sit === 'aVencer');
    const foram = P.filter(x => x.sit !== 'paga' && x.cicloVenc === id && x.ciclo !== id);
    const blocoAberto = `${estimadas.length ? `<h3 style="font-size:14px;margin-top:16px">Estimadas · vencidas, sem confirmação (${estimadas.length}) · ${brl(soma(estimadas, 'com'))}</h3><div class="mini" style="margin-bottom:6px">Entram só na previsão. Viram pagas quando vierem no relatório oficial; se não vierem, passam para o mês seguinte.</div>${tabParcelasNF(estimadas)}` : ''}
      ${previstas.length ? `<h3 style="font-size:14px;margin-top:16px">Previstas · a vencer (${previstas.length}) · ${brl(soma(previstas, 'com'))}</h3>${tabParcelasNF(previstas)}` : ''}`;
    if (!rel) return `<div class="card pad" style="margin-top:16px">${cab}
      <div class="aviso azul" style="margin-bottom:12px"><div>${c.situacao === 'A receber' || c.situacao === 'Pago' ? 'O relatório deste mês ainda não foi importado. Quando chegar, clique em <b>📊 Importar relatório de comissão</b> para conferir.' : `Mês em aberto: a previsão usa as parcelas dos espelhos que vencem até ${dt(c.fim)}.`} Notas sem espelho importado não entram na previsão.</div></div>
      ${g.descN ? `<div class="aviso vermelho" style="margin-bottom:12px"><div>➖ Desconto previsto de <b>${brl(r2(g.desc))}</b>: valor pago a mais no relatório de ${dtPag(infoCiclo(g.descDe.ciclo))} (linha repetida).</div></div>` : ''}
      ${blocoAberto || '<div class="mini">Nenhuma parcela de espelho neste mês.</div>'}</div>`;
    // mês com relatório oficial: conferência relatório × espelhos
    const vistos = new Map(), repetidas = []; for (const l of rel.linhas) { const k = kPar(l.nf, l.par); if (vistos.has(k)) repetidas.push(l); else vistos.set(k, l); }
    const N = notasDoRel(rel), sem = N.filter(n => !n.temEsp), com = N.filter(n => n.temEsp);
    const div = [];
    for (const l of vistos.values()) { const n = garantir().notas[chave(l.nf)]; if (!n) continue; const d = (n.duplicatas || []).find(x => (Number(soDig(x.num)) || 0) === (Number(soDig(l.par)) || 0)); if (!d) div.push(`NF ${esc(l.nf)} parc. ${esc(l.par)}: não existe no espelho (${(n.duplicatas || []).length} parcela(s))`); else if (Math.abs(d.valor - l.base) > 0.05) div.push(`NF ${esc(l.nf)}/${esc(l.par)}: espelho ${brl(d.valor)} × relatório ${brl(l.base)}`); }
    const somaL = soma(rel.linhas, 'valor');
    return `<div class="card pad" style="margin-top:16px">${cab}
      <div class="pilha">
        <div class="aviso verde"><div>📥 ${rel.linhas.length} linhas no relatório · ${N.length} nota(s) fiscal(is) · comissão ${brl(rel.total != null ? rel.total : somaL)}${rel.total != null ? (Math.abs(rel.total - somaL) < 0.02 ? ' · ✓ confere com o total do arquivo' : ` · ⚠️ soma das linhas: ${brl(somaL)}`) : ''} · ${esc(rel.arquivo)}</div></div>
        ${repetidas.length ? `<div class="aviso vermelho"><div style="width:100%">⚠️ <b>${repetidas.length} linha(s) repetida(s)</b> (mesma NF e parcela) somando <b>${brl(soma(repetidas, 'valor'))}</b>. Vale o total do relatório; o valor a mais fica como desconto previsto em ${dtPag(infoCiclo(proxCiclo(id)))}.<div class="tab-wrap" style="margin-top:8px;background:#fff;border-radius:10px"><table>${CAB_REL_NF}<tbody>${repetidas.map(l => linhaRelNF(l, true)).join('')}</tbody></table></div></div></div>` : ''}
        ${div.length ? `<div class="aviso amarelo"><div>💲 ${div.length} parcela(s) com diferença entre o espelho e o relatório: ${div.join(' · ')}</div></div>` : ''}
        ${foram.length ? `<div class="aviso amarelo"><div style="width:100%">⏭ <b>${foram.length} parcela(s) dos espelhos venceram neste mês e não vieram no relatório</b> (${brl(soma(foram, 'com'))} de comissão). Passaram para o mês seguinte. Se já foram pagas, cobre a Hipolabor.${tabParcelasNF(foram)}</div></div>` : ''}
        ${sem.length ? `<div class="aviso azul"><div style="width:100%">🧾 <b>${sem.length} NF(s) do relatório sem espelho importado.</b> Importe os espelhos para acompanhar as parcelas que ainda vão vencer e ter a previsão completa. <button class="btn peq" data-a="rcImportarEspelhos">📄 Importar espelhos</button>
          <div class="tab-wrap" style="margin-top:8px;background:#fff;border-radius:10px"><table><thead><tr><th>Cliente</th><th>NF</th><th>Pedido ERP</th><th>Emissão</th><th>Parcelas pagas</th><th class="n">Base</th><th class="n">Comissão</th></tr></thead><tbody>
          ${sem.map(n => { const l = rel.linhas.find(x => chave(x.nf) === n.k); return `<tr><td>${corta(n.cliente, 180)}</td><td class="nowrap">${esc(n.nf)}</td><td>${esc(l.pedidoErp || '')}</td><td class="nowrap">${dt(n.emissao)}</td><td class="nowrap">${esc(n.pars.sort().join(', '))}</td><td class="n">${brl(r2(n.base))}</td><td class="n">${brl(r2(n.com))}</td></tr>`; }).join('')}
          </tbody></table></div></div></div>` : ''}
        ${com.length ? `<div class="aviso verde"><div>✅ ${com.length} NF(s) do relatório com espelho: ${com.map(n => esc(n.nf)).join(', ')}.</div></div>` : ''}
      </div>
      ${blocoAberto}
      <details style="margin-top:14px"><summary class="forte" style="cursor:pointer">Ver todas as ${rel.linhas.length} linhas do relatório</summary><div class="tab-wrap" style="margin-top:8px"><table>${CAB_REL_NF}<tbody>${[...rel.linhas].sort((a, b) => a.abrev.localeCompare(b.abrev) || a.liquidacao.localeCompare(b.liquidacao)).map(l => linhaRelNF(l, false)).join('')}</tbody><tfoot><tr><td colspan="5">Total</td><td class="n">${brl(soma(rel.linhas, 'base'))}</td><td class="n">${brl(somaL)}</td><td colspan="2"></td></tr></tfoot></table></div></details>
    </div>`;
  }
  /* a aba nova entra entre Recebimentos e Comissão; o roteador do sistema (02) não conhece a rota, então
     desenhamos por ele trocando a tela padrão só durante este desenho */
  if (!ABAS.some(a => a[0] === 'notas')) { const i = ABAS.findIndex(a => a[0] === 'comissao'); ABAS.splice(i < 0 ? ABAS.length : i, 0, ['notas', '<svg class="ic" aria-hidden="true"><use href="#i-nota"/></svg>Notas fiscais']); }
  const _renderRC = render;
  render = function () {
    if ((location.hash.slice(1) || '').split('/')[0] !== 'notas') return _renderRC.apply(this, arguments);
    const p = vPainel; vPainel = vNotasFiscais; try { return _renderRC.apply(this, arguments); } finally { vPainel = p; }
  };

  /* ---------- tela Comissão: por recebimento ---------- */
  /* comissão por recebimento (ciclo): confirmada, estimada, prevista, pago a mais e desconto previsto */
  const g0 = () => ({ conf: 0, confN: 0, est: 0, estN: 0, prev: 0, prevN: 0, mais: 0, maisN: 0, desc: 0, descN: 0 });
  function porCiclo(P) {
    const R = garantir(), G = new Map();
    for (const x of P) { const g = G.get(x.ciclo) || g0(); if (x.sit === 'paga') { g.conf += x.com; g.confN++; } else if (x.sit === 'vencida') { g.est += x.com; g.estN++; } else { g.prev += x.com; g.prevN++; } G.set(x.ciclo, g); }
    for (const r of R.relatorios) if (!G.has(r.ciclo)) G.set(r.ciclo, g0());
    const comRel = new Set(R.relatorios.map(r => r.ciclo));
    for (const e of excedentes()) {
      const a = G.get(e.ciclo) || g0(); a.mais += e.valor; a.maisN++; a.conf += e.valor; G.set(e.ciclo, a);
      if (!comRel.has(e.desconto)) { const d = G.get(e.desconto) || g0(); d.desc += e.valor; d.descN++; d.descDe = e; G.set(e.desconto, d); }
    }
    for (const [id, g] of G) { g.id = id; g.total = r2(g.conf + g.est + g.prev - g.desc); g.rel = R.relatorios.find(r => r.ciclo === id); }
    return G;
  }

  /* ---------- gráfico de comissão por mês (pedido do usuário 10/12/2026) ----------
     Uma barra por mês de recebimento (ciclo 27 a 26), da esquerda (mais antigo) para a direita.
     Barra cheia = mês com relatório oficial (valor confirmado). Barra clara listrada = previsão (sem relatório).
     Maior, menor, média e oscilação usam só os meses com relatório: é o que foi de fato ganho. */
  function graficoComissao(G) {
    const ids = [...G.keys()].sort(); if (!ids.length) return '';
    const M = ids.map(id => { const c = infoCiclo(id), g = G.get(id), rec = proxCiclo(id), m = MESES[Number(rec.slice(5, 7)) - 1]; // nome = mês em que recebe
      return { id, c, v: r2(g.total), conf: !!g.rel, rot: m.slice(0, 3) + '/' + rec.slice(2, 4), nome: m.charAt(0).toUpperCase() + m.slice(1) + '/' + rec.slice(0, 4) }; });
    const C = M.filter(x => x.conf);
    const max = Math.max(0, ...M.map(x => x.v)), min = Math.min(0, ...M.map(x => x.v)), faixa = (max - min) || 1;
    const zero = (-min) / faixa * 100, pct = (v) => Math.abs(v) / faixa * 100;
    const maior = C.length ? C.reduce((a, b) => b.v > a.v ? b : a) : null, menor = C.length ? C.reduce((a, b) => b.v < a.v ? b : a) : null;
    const media = C.length ? r2(C.reduce((s, x) => s + x.v, 0) / C.length) : 0;
    const ult = C[C.length - 1], pen = C[C.length - 2], varia = ult && pen && pen.v ? (ult.v - pen.v) / Math.abs(pen.v) * 100 : null;
    const pctTx = (p) => (p > 0 ? '+' : '') + p.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
    const rotulo = new Set([maior, menor, ult].filter(Boolean).map(x => x.id));
    const barras = M.map((x, i) => {
      const ant = M[i - 1], vs = ant && ant.v ? (x.v - ant.v) / Math.abs(ant.v) * 100 : null;
      const pos = x.v >= 0, h = Math.max(pct(x.v), x.v ? 0.8 : 0), base = pos ? zero : zero - h;
      const dica = `<b>${x.nome}</b><br>pagamentos ${dtCurta(x.c.ini)} a ${dtCurta(x.c.fim)} · recebe ${dtPag(x.c)}<br><b>${brl(x.v)}</b> · ${x.conf ? 'confirmado pelo relatório' : 'previsão (sem relatório)'}${vs != null ? `<br>vs mês anterior: ${pctTx(vs)}` : ''}`;
      return `<div class="cg-col ${proxCiclo(x.id) === hoje().slice(0, 7) ? 'cg-agora' : ''}" tabindex="0" aria-label="${x.nome}: ${brl(x.v)}${x.conf ? '' : ' (previsão)'}">
        <div class="cg-area"><div class="cg-bar ${x.conf ? 'conf' : 'prev'} ${pos ? '' : 'neg'} ${maior && x.id === maior.id ? 'max' : ''} ${menor && x.id === menor.id ? 'min' : ''}" style="bottom:${base}%;height:${h}%"></div>
          ${rotulo.has(x.id) ? `<span class="cg-val" style="bottom:${pos ? zero + h : base}%;${pos ? '' : 'transform:translate(-50%,100%)'}">${brl(x.v).replace(/,\d\d$/, '')}</span>` : ''}
          <div class="cg-dica">${dica}</div></div>
        <div class="cg-rot">${x.rot}</div></div>`;
    }).join('');
    const kpi = (cls, rot, val, det) => `<div class="card kpi ${cls}"><div class="rot">${rot}</div><div class="val" style="font-size:22px">${val}</div><div class="det">${det}</div></div>`;
    return `<div class="card pad" style="margin-top:16px">
      <h3>📈 Comissão por mês <span class="mini" style="font-weight:400">· mês em que você recebe a comissão (dia 10) · pagamentos dos clientes de 27 a 26</span>
        <span style="margin-left:auto;display:inline-flex;gap:14px;font:600 12px var(--font);color:var(--texto-2)"><span class="cg-leg"><i class="conf"></i>Confirmado (relatório)</span><span class="cg-leg"><i class="prev"></i>Previsão</span>${C.length ? '<span class="cg-leg"><i class="med"></i>Média</span>' : ''}</span></h3>
      ${C.length ? `<div class="grade g4" style="margin-bottom:14px">
        ${kpi('verde', '🏆 Mês que mais ganhei', brl(maior.v), `${maior.nome} · recebido em ${dtPag(maior.c)}`)}
        ${kpi('amarelo', '📉 Mês que menos ganhei', brl(menor.v), `${menor.nome} · recebido em ${dtPag(menor.c)}`)}
        ${kpi('azul', '📊 Média por mês', brl(media), `${C.length} mês(es) com relatório oficial`)}
        ${kpi('', '↕️ Oscilação', brl(r2(maior.v - menor.v)), `diferença entre o maior e o menor mês${varia != null ? `<br>último mês (${ult.nome}) vs anterior: <b>${pctTx(varia)}</b>` : ''}`)}
      </div>` : '<div class="mini" style="margin-bottom:10px">Importe os relatórios oficiais para ver o maior, o menor e a média. Por enquanto, só previsão.</div>'}
      <div class="cg">
        <div class="cg-plot"><div class="cg-linhas">${C.length ? `<div class="cg-media" style="bottom:${zero + media / faixa * 100}%"><span>média ${brl(media).replace(/,\d\d$/, '')}</span></div>` : ''}<div class="cg-zero" style="bottom:${zero}%"></div></div>${barras}</div>
      </div>
      <div class="mini" style="margin-top:6px">Passe o mouse numa barra para ver o valor e a variação contra o mês anterior. Meses sem relatório são previsão (estimadas + previstas − desconto) e não entram no maior, menor e média.</div>
    </div>`;
  }
  vComissao = function () {
    const R = garantir(), P = parcelas(), G = porCiclo(P);
    const ids = [...G.keys()].sort().reverse(); // mais novo primeiro (pedido do usuário)
    const relDe = (id) => R.relatorios.find(r => r.ciclo === id);
    const tot = ids.reduce((t, id) => { const g = G.get(id); t.conf += g.conf; t.est += g.est; t.prev += g.prev; t.desc += g.desc; return t; }, { conf: 0, est: 0, prev: 0, desc: 0 });
    const cel = (v, n) => n ? brl(r2(v)) + ` <span class="mini">(${n})</span>` : '—';
    centrarTrilho();
    return `<div class="cab-sec"><h2>Comissão</h2><span class="sub">${pctTxt()}% do valor total da nota · pagamentos de 27 a 26 · comissão no dia 10 do mês seguinte</span>
      <div class="acoes"><button class="btn prim" data-a="importarRelatorio">📊 Importar relatório de comissão (.xlsx)</button></div></div>
    ${avisoAntigos()}
    ${barraCicloRC(R, P)}
    <div class="aviso azul" style="margin-bottom:16px"><div><b>Confirmada</b> = está no relatório oficial da Hipolabor (valor do relatório). <b>Estimada</b> = parcela vencida, ainda sem confirmação. <b>Prevista</b> = parcela que ainda vai vencer. Parcela que não veio no relatório do ciclo passa para o recebimento seguinte.</div></div>
    <div class="card"><div class="tab-wrap"><table><thead><tr><th>Pagamentos dos clientes</th><th>Recebe em</th><th class="n">Confirmada</th><th class="n">Estimada</th><th class="n">Prevista</th><th class="n">Desconto previsto</th><th class="n">Total</th><th>Relatório oficial</th></tr></thead><tbody>
      ${ids.map(id => { const c = infoCiclo(id), g = G.get(id), r = relDe(id); return `<tr style="${UI.rcC === id ? 'background:#E5F7EF;box-shadow:inset 4px 0 0 var(--verde)' : ''}"><td class="nowrap forte">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</td><td class="nowrap">${dtPag(c)}</td><td class="n">${cel(g.conf, g.confN)}${g.maisN ? `<div class="mini" style="color:#8a6d00">inclui ${brl(r2(g.mais))} pago a mais (linha repetida)</div>` : ''}</td><td class="n">${cel(g.est, g.estN)}</td><td class="n">${cel(g.prev, g.prevN)}</td><td class="n">${g.descN ? `<span style="color:var(--vermelho)">− ${brl(r2(g.desc))}</span><div class="mini">pago a mais em ${dtPag(infoCiclo(g.descDe.ciclo))}</div>` : '—'}</td><td class="n forte">${brl(r2(g.conf + g.est + g.prev - g.desc))}</td>
        <td class="nowrap">${r ? `${tag('✓ ' + brl(r.total != null ? r.total : soma(r.linhas, 'valor')), 'verde')} <span class="mini">${r.linhas.length} linha(s)</span>` : '<span class="mini">ainda não importado</span>'}</td></tr>`; }).join('') || '<tr><td colspan="8" class="vazio">Nada ainda. Importe espelhos das notas (aba Recebimentos) e relatórios de comissão.</td></tr>'}
      </tbody>${ids.length ? `<tfoot><tr><td colspan="2">Total</td><td class="n">${brl(r2(tot.conf))}</td><td class="n">${brl(r2(tot.est))}</td><td class="n">${brl(r2(tot.prev))}</td><td class="n">${tot.desc ? '− ' + brl(r2(tot.desc)) : '—'}</td><td class="n">${brl(r2(tot.conf + tot.est + tot.prev - tot.desc))}</td><td></td></tr></tfoot>` : ''}</table></div></div>
    ${graficoComissao(G)}
    ${R.relatorios.length ? `<div class="mini" style="margin-top:12px">📊 Os ${R.relatorios.length} relatório(s) oficiais importados e as notas com e sem espelho ficam na aba <a href="#notas">Notas fiscais</a>.</div>` : ''}`;
  };

  /* ---------- importar espelhos ---------- */
  const GRAVE = /número|emissão|duplicatas|total da nota não|Soma das duplicatas/i;
  async function importarEspelhos(files) {
    if (!files || !files.length) return;
    carregando(true, 'Lendo espelhos…');
    const lidos = [];
    try {
      for (const f of files) {
        try {
          const { nf, avisos } = await HIPO_ESPELHO.lerArquivo(f);
          const k = chave(nf.numero || ''), ja = k && garantir().notas[k];
          const igual = ja && ja.total === nf.total && JSON.stringify(ja.duplicatas) === JSON.stringify(nf.duplicatas);
          lidos.push({ f, nf, k, avisos, ja: !!ja, igual, grave: !k || avisos.some(a => GRAVE.test(a)) });
        } catch (e) { lidos.push({ f, erro: /^não /.test(e.message || '') ? e.message : 'não consegui ler este arquivo como PDF de nota fiscal' }); }
      }
    } finally { carregando(false); }
    // o mesmo número em dois arquivos: fica só o primeiro
    const vistos = new Set(); for (const x of lidos) if (x.k) { if (vistos.has(x.k)) { x.repetido = true; } vistos.add(x.k); }
    const pode = (x) => !x.erro && !x.grave && !x.repetido;
    const m = modal(`<div class="m-topo">📄 Espelhos da nota (${lidos.length} arquivo${lidos.length > 1 ? 's' : ''})<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
      <div class="mini" style="margin-bottom:8px;line-height:1.5">Confira e marque as notas a salvar. As parcelas de cada nota são as duplicatas do espelho. Nota já importada só é substituída se você marcar.</div>
      <div class="tab-wrap"><table><thead><tr><th></th><th>NF</th><th>Cliente</th><th>Emissão</th><th class="n">Total</th><th>Parcelas (duplicatas)</th><th>Situação</th></tr></thead><tbody>
      ${lidos.map((x, i) => x.erro ? `<tr><td></td><td colspan="5">${esc(x.f.name)}</td><td>${tag(x.erro, 'vermelho')}</td></tr>`
        : `<tr><td><input type="checkbox" data-esp="${i}" ${pode(x) ? (x.ja ? '' : 'checked') : 'disabled'} /></td><td class="nowrap forte">${esc(x.nf.numero || '?')}</td><td><span title="${esc(x.nf.cliente.nome || '')}" style="display:inline-block;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle">${esc(x.nf.cliente.nome || '—')}</span></td><td class="nowrap">${dt(x.nf.emissao)}</td><td class="n">${x.nf.total != null ? brl(x.nf.total) : '—'}</td>
          <td><span class="mini">${x.nf.aVista ? 'à vista · ' : ''}${esc(x.nf.duplicatas.map(d => `${d.num} ${dtCurta(d.venc)} ${brl(d.valor)}`).join(' · ') || '—')}</span></td>
          <td>${x.repetido ? tag('repetida neste lote', 'cinza') : x.grave ? tag('não dá para salvar', 'vermelho') : x.ja ? tag(x.igual ? 'já importada (igual)' : 'já importada · diferente', x.igual ? 'cinza' : 'amarelo') : tag('nova', 'verde')}${x.avisos.length ? `<div class="mini" style="color:${x.grave ? 'var(--vermelho)' : '#8a6d00'};margin-top:3px">${x.avisos.map(esc).join('<br>')}</div>` : ''}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="espOk">Salvar marcadas</button></div>`);
    $('#espOk', m).onclick = async () => {
      const marc = [...m.querySelectorAll('[data-esp]:checked')].map(c => lidos[Number(c.dataset.esp)]).filter(pode);
      if (!marc.length) return aviso('Nenhuma nota marcada.');
      const R = garantir();
      for (const x of marc) {
        const nf = x.nf;
        R.notas[x.k] = { numero: nf.numero, serie: nf.serie, chave: nf.chave, emissao: nf.emissao, cliente: nf.cliente, total: nf.total, produtos: nf.produtos, ipi: nf.ipi, st: nf.st, frete: nf.frete, desconto: nf.desconto,
          duplicatas: nf.duplicatas.map(d => ({ num: d.num, venc: d.venc, valor: d.valor })), aVista: nf.aVista || undefined, itens: nf.itens, avisos: x.avisos.length ? x.avisos : undefined,
          origem: 'espelho', arquivo: x.f.name, importadaEm: new Date().toISOString() };
        try { await ARQ.put('nf-' + x.k, new Blob([await x.f.arrayBuffer()], { type: 'application/pdf' })); R.notas[x.k].temPdf = true; } catch (e) { console.warn(e); }
      }
      salvar(); fecharModal(); location.hash = 'recebimentos'; render();
      aviso(`${marc.length} nota(s) salva(s) ✓`, 4000);
      /* AVISO DO PEDIDO FATURADO (pedido do usuário 12/12/2026): vencimento, comissão e quando ela entra, cliente pagando em dia */
      const novas = marc.filter(x => !x.ja);
      if (window.AvisoFaturado && novas.length) setTimeout(() => window.AvisoFaturado.mostrar({
        representada: 'Hipolabor', cor: '#7a3e9d', regra: { tipo: '27a26' },
        regraTxt: `${n2(pct())}% sobre o total da nota; pagamentos do dia 27 ao dia 26 → comissão paga no dia 10 do mês seguinte.`,
        notas: novas.map(x => ({ numero: x.nf.numero, cliente: x.nf.cliente.nome, emissao: x.nf.emissao, total: x.nf.total, pctTxt: `${n2(pct())}% sobre o total da nota`,
          parcelas: x.nf.duplicatas.map(d => ({ n: d.num, venc: d.venc, valor: d.valor, com: comDe(d.valor) })) }))
      }), 150);
    };
  }
  ACOES.rcImportarEspelhos = async () => importarEspelhos(await escolherArquivo('.pdf', true));
  ACOES.rcExcluirNota = async (b) => {
    const k = b.dataset.k, n = garantir().notas[k]; if (!n) return;
    if (!await confirmar(`Tirar a NF <b>${esc(n.numero)}</b> (${esc(n.cliente.nome)}, ${brl(n.total)}) do sistema? As parcelas dela saem de Recebimentos e da previsão. O PDF guardado também é apagado.`, 'Excluir nota', true)) return;
    delete D.rc.notas[k]; try { await ARQ.del('nf-' + k); } catch (e) { console.warn(e); }
    salvar(); render(); aviso(`NF ${n.numero} excluída.`);
  };

  /* PDF arrastado na aba Pedidos: se for espelho de nota, vai para cá (vários juntos viram um lote só) */
  const _imp = importarUmPdf; let fila = [], tmr = null;
  importarUmPdf = async function (file) {
    let pags; try { pags = await textoDoPdf(await file.arrayBuffer()); } catch (e) { return _imp(file); }
    if (!HIPO_ESPELHO.ehDanfe(pags)) return _imp(file);
    fila.push(file); clearTimeout(tmr); tmr = setTimeout(() => { const f = fila; fila = []; importarEspelhos(f); }, 400);
  };


  /* ---------- relatório oficial de comissão (.xlsx) ---------- */
  async function importarRelatorioRC() {
    const [f] = await escolherArquivo('.xlsx,.xls,.csv'); if (!f) return;
    let r; carregando(true, 'Lendo o relatório…');
    try { r = parseRelatorio(await lerPlanilha(f)); } catch (e) { return aviso('Relatório de comissão: ' + e.message, 7000); } finally { carregando(false); }
    const R = garantir(), conf = confirmacoes();
    const porCiclo = {}; for (const l of r.itens) porCiclo[cicloDe(l.liquidacao)] = (porCiclo[cicloDe(l.liquidacao)] || 0) + 1;
    const ciclos = Object.keys(porCiclo).sort(), ciclo = ciclos.reduce((a, c) => porCiclo[c] > (porCiclo[a] || 0) ? c : a, ciclos[0]);
    const c = infoCiclo(ciclo), somaL = soma(r.itens, 'valor');
    const ja = R.relatorios.find(x => x.ciclo === ciclo);
    const avisos = [];
    if (ciclos.length > 1) avisos.push(`As liquidações caem em ${ciclos.length} ciclos diferentes (${ciclos.map(x => `${nomeCiclo(infoCiclo(x))}: ${porCiclo[x]}`).join(' · ')}). O relatório fica no ciclo ${nomeCiclo(c)}; cada linha conta no ciclo da própria liquidação.`);
    if (r.totalRelatorio != null && Math.abs(somaL - r.totalRelatorio) > 0.05) avisos.push(`A soma das linhas (${brl(somaL)}) não bate com o "Total Repres" do relatório (${brl(r.totalRelatorio)}).`);
    const repet = r.itens.filter(l => { const o = conf.get(kPar(l.nf, l.par)); return o && (!ja || o.rel !== ja); });
    if (repet.length) avisos.push(`${repet.length} linha(s) já aparecem em outro relatório importado (${repet.slice(0, 5).map(l => `NF ${l.nf} parc. ${l.par}`).join(', ')}${repet.length > 5 ? '…' : ''}). Vale o total do relatório; o valor repetido fica como desconto previsto no recebimento seguinte.`);
    const vezes = {}; for (const l of r.itens) { const k = kPar(l.nf, l.par); vezes[k] = (vezes[k] || []).concat(l); }
    const dupl = Object.values(vezes).filter(v => v.length > 1);
    if (dupl.length) avisos.push(`Linha repetida dentro do relatório: ${dupl.map(v => `NF ${v[0].nf} parc. ${v[0].par} aparece ${v.length} vezes (${brl(v[0].valor)} cada)`).join('; ')}. A parcela conta uma vez só; vale o total do relatório e o valor pago a mais (${brl(r2(dupl.reduce((s, v) => s + v.slice(1).reduce((t, l) => t + l.valor, 0), 0)))}) fica como desconto previsto no recebimento seguinte (${dtPag(infoCiclo(proxCiclo(ciclo)))}).`);
    const div = []; let comEsp = 0;
    for (const l of r.itens) {
      const n = R.notas[chave(l.nf)]; if (!n) continue; comEsp++;
      const d = (n.duplicatas || []).find(x => (Number(soDig(x.num)) || 0) === (Number(soDig(l.par)) || 0));
      if (!d) div.push(`NF ${l.nf}: parcela ${l.par} não existe no espelho (${(n.duplicatas || []).length} parcela(s)).`);
      else if (Math.abs(d.valor - l.base) > 0.05) div.push(`NF ${l.nf} parc. ${l.par}: base do relatório ${brl(l.base)} ≠ valor da parcela no espelho ${brl(d.valor)}.`);
    }
    const m = modal(`<div class="m-topo">📊 Relatório oficial de comissão<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo" style="line-height:1.6">
      <div><b>${esc(f.name)}</b>${r.representante ? ` · <span class="mini">${esc(r.representante)}</span>` : ''}</div>
      <div class="grade g3" style="margin:10px 0">
        <div class="card kpi"><div class="rot">Liquidações</div><div class="val" style="font-size:17px">${nomeCiclo(c)}/${c.fim.slice(0, 4)}</div><div class="det">recebe em ${dtPag(c)}</div></div>
        <div class="card kpi"><div class="rot">Comissão do relatório</div><div class="val" style="font-size:17px">${brl(r.totalRelatorio != null ? r.totalRelatorio : somaL)}</div><div class="det">${r.itens.length} linha(s) · soma conferida ${brl(somaL)}</div></div>
        <div class="card kpi"><div class="rot">Notas com espelho</div><div class="val" style="font-size:17px">${comEsp} de ${r.itens.length}</div><div class="det">as demais entram como pagas, sem espelho</div></div>
      </div>
      ${ja ? `<div class="aviso amarelo"><div>Já existe um relatório deste ciclo (<b>${esc(ja.arquivo)}</b>, ${ja.linhas.length} linhas, ${brl(ja.total != null ? ja.total : soma(ja.linhas, 'valor'))}). Salvar <b>substitui</b> esse relatório.</div></div>` : ''}
      ${avisos.map(a => `<div class="aviso amarelo" style="margin-top:8px"><div>${esc(a)}</div></div>`).join('')}
      ${div.length ? `<div class="aviso amarelo" style="margin-top:8px"><div><b>Diferenças entre o relatório e os espelhos (${div.length})</b> · vale o relatório para a comissão:<div class="mini" style="margin-top:4px">${div.slice(0, 12).map(esc).join('<br>')}${div.length > 12 ? '<br>…' : ''}</div></div></div>` : ''}
      </div><div class="m-rodape"><span class="esp"></span><button class="btn" data-a="fecharModal">Cancelar</button><button class="btn prim" id="relOk">${ja ? 'Substituir relatório' : 'Salvar relatório'}</button></div>`);
    $('#relOk', m).onclick = () => {
      if (ja) R.relatorios = R.relatorios.filter(x => x !== ja);
      R.relatorios.push({ id: 'rel-' + Date.now().toString(36), ciclo, arquivo: f.name, representante: r.representante, total: r.totalRelatorio, importadoEm: new Date().toISOString(), linhas: r.itens });
      salvar(); fecharModal(); render();
      aviso(`Relatório de ${nomeCiclo(c)} salvo ✓ · ${r.itens.length} parcela(s) confirmada(s)`, 4500);
    };
  }
  ACOES.importarRelatorio = () => importarRelatorioRC(); // botão e arquivo solto na tela vêm para cá (o importador antigo saiu de uso)
  // cartões clicáveis (pedido do usuário 10/12/2026)
  const abrirSecao = (id) => { const d = document.getElementById(id); if (!d) return; d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  ACOES.rcVerSecao = (b) => { const id = b.dataset.id; if (b.dataset.ir && location.hash !== '#' + b.dataset.ir) { location.hash = b.dataset.ir; setTimeout(() => abrirSecao(id), 250); } else abrirSecao(id); };
  ACOES.rcVerSit = (b) => { const v = b.dataset.v; UI.rcF = UI.rcF === v ? 'todas' : v; UI.rcC = ''; render(); setTimeout(() => { const i = document.querySelector('#rcB'); if (i) i.closest('.cab-sec').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); };
  const irMesNF = (id) => setTimeout(() => { const tr = document.querySelector(`#app tr[data-nf-mes="${id}"]`); if (tr) tr.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  ACOES.rcAbrirMesNF = (b) => { const v = b.dataset.v; UI.nfC = UI.nfC === v ? '' : v; render(); irMesNF(v); };
  ACOES.rcVerMesNF = (b) => { UI.nfC = b.dataset.v; render(); irMesNF(b.dataset.v); };
  ACOES.rcExcluirRel = async (b) => {
    const R = garantir(), r = R.relatorios.find(x => x.id === b.dataset.id); if (!r) return;
    if (!await confirmar(`Excluir o relatório <b>${esc(r.arquivo)}</b> (${nomeCiclo(infoCiclo(r.ciclo))}, ${r.linhas.length} linhas)? As parcelas dele voltam a ficar sem confirmação.`, 'Excluir relatório', true)) return;
    R.relatorios = R.relatorios.filter(x => x !== r); salvar(); render(); aviso('Relatório excluído.');
  };


  /* ---------- Painel: cartões de recebimento e vencimentos pelas regras novas (10/12/2026) ----------
     O resto do Painel (avisos, A faturar, pedidos a faturar) continua o mesmo; só trocamos os pedaços de recebimento. */
  function cartaoCiclo(g, titulo, cls) {
    const c = infoCiclo(g.id), partes = [];
    if (g.rel) partes.push(`<b>Confirmado pelo relatório da Hipolabor</b> ${brl(r2(g.conf))}`);
    else if (g.confN) partes.push(`Confirmado ${brl(r2(g.conf))}`);
    if (g.maisN) partes.push(`<span style="color:#8a6d00">inclui ${brl(r2(g.mais))} pago a mais (linha repetida)</span>`);
    if (g.estN) partes.push(`Estimado ${brl(r2(g.est))} (${g.estN} parcela${g.estN > 1 ? 's' : ''} vencida${g.estN > 1 ? 's' : ''}, sem confirmação)`);
    if (g.prevN) partes.push(`Previsto ${brl(r2(g.prev))} (${g.prevN} parcela${g.prevN > 1 ? 's' : ''} a vencer)`);
    if (g.descN) partes.push(`<b style="color:var(--vermelho)">Desconto − ${brl(r2(g.desc))}</b> (pago a mais em ${dtPag(infoCiclo(g.descDe.ciclo))})`);
    if (!partes.length) partes.push('Nenhuma parcela neste ciclo ainda. Importe os espelhos das notas.');
    return `<div class="card kpi ${cls || ''}"><div class="rot">${titulo}</div><div class="val">${brl(g.total)}</div><div class="det">Pagamentos de ${nomeCiclo(c)}/${c.fim.slice(0, 4)}<br>${partes.join('<br>')}</div></div>`;
  }
  function blocosPainel() {
    const h = hoje(), P = parcelas(), G = porCiclo(P);
    const de = (id) => G.get(id) || { ...g0(), id, total: 0 };
    let c1 = cicloDe(h); while (infoCiclo(c1).pag <= h) c1 = proxCiclo(c1); // próximo dia 10 ainda por vir
    const c2 = proxCiclo(c1);
    const ve = P.filter(x => x.sit === 'vencida'), vSoma = soma(ve, 'valor'), vCom = soma(ve, 'com');
    const cards = cartaoCiclo(de(c1), `💰 Recebe em ${dtPag(infoCiclo(c1))}`)
      + cartaoCiclo(de(c2), `📅 Ciclo ${nomeCiclo(infoCiclo(c2))} → recebe em ${dtPag(infoCiclo(c2))}`, 'azul')
      + `<div class="card kpi ${ve.length ? 'amarelo' : ''}"><div class="rot">⏳ Vencidas sem confirmação</div><div class="val">${ve.length ? brl(vSoma) : '—'}</div><div class="det">${ve.length ? `${ve.length} parcela${ve.length > 1 ? 's' : ''} · comissão estimada ${brl(vCom)}<br>só o relatório oficial confirma o pagamento` : 'Nenhuma parcela vencida sem confirmação'}</div></div>`;
    const lim = addDias(h, 30);
    const lista = P.filter(x => x.sit !== 'paga' && x.venc <= lim).sort((a, b) => a.venc.localeCompare(b.venc)).slice(0, 12);
    const tabela = lista.length ? `<div class="tab-wrap"><table><thead><tr><th>Vencimento</th><th>Cliente</th><th>NF · parc.</th><th class="n">Valor</th><th class="n">Comissão</th><th>Situação</th></tr></thead><tbody>
      ${lista.map(x => `<tr><td class="nowrap forte">${dt(x.venc)}</td><td>${corta(x.n.cliente.nome || '', 150)}</td><td class="nowrap">${esc(x.n.numero)} · ${esc(x.d.num)}</td><td class="n">${brl(x.valor)}</td><td class="n">${brl(x.com)}</td><td>${sitTag(x)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="vazio">Nenhuma parcela vencida sem confirmação nem vencendo nos próximos 30 dias.</div>';
    return { cards, tabela };
  }
  const _vPainel = vPainel;
  vPainel = function () {
    const tpl = document.createElement('template'); tpl.innerHTML = _vPainel();
    const { cards, tabela } = blocosPainel();
    const g4 = tpl.content.querySelector('.grade.g4');
    if (g4) { const kpis = [...g4.querySelectorAll(':scope > .kpi')]; kpis.slice(0, 3).forEach(k => k.remove()); g4.insertAdjacentHTML('afterbegin', cards); }
    const cVenc = [...tpl.content.querySelectorAll('.card.pad')].find(c => /Vencimentos/.test((c.querySelector('h3') || {}).textContent || ''));
    if (cVenc) { const h3 = cVenc.querySelector('h3'); cVenc.innerHTML = ''; cVenc.appendChild(h3); h3.firstChild.textContent = '💳 Vencimentos (vencidas sem confirmação e próximos 30 dias)'; cVenc.insertAdjacentHTML('beforeend', tabela); }
    const box = document.createElement('div'); box.appendChild(tpl.content); return box.innerHTML;
  };


  /* ---------- resumo para a página inicial (capa) pelas regras novas (10/12/2026) ----------
     Mesmo formato "schibelgs_ind_hipolabor" que a capa já lê (ver 05). Grava por cima do resumo antigo, a cada
     salvamento e ao abrir. relatorio = confirmada pelo relatório oficial · estimado = parcela vencida sem confirmação ·
     aVencer = prevista · ajuste = desconto previsto (pago a mais em relatório anterior, valor negativo). */
  const mesMaisRC = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } return `${y}-${z(m)}`; };
  function resumoMesRC(G, mes) {
    const r = { mes, total: 0, relatorio: 0, pagoCliente: 0, estimado: 0, aVencer: 0, atraso: 0, ajuste: 0, ciclos: [] };
    for (const g of G.values()) {
      const c = infoCiclo(g.id); if (c.pag.slice(0, 7) !== mes) continue;
      r.relatorio += g.conf; r.estimado += g.est; r.aVencer += g.prev; r.ajuste -= g.desc; r.total += g.total;
      r.ciclos.push({ id: g.id, inicio: c.ini, fim: c.fim, pagamento: c.pag, pagamentoNoMes: false, situacao: c.situacao, valor: g.total, comRelatorio: !!g.rel });
    }
    for (const k of ['total', 'relatorio', 'estimado', 'aVencer', 'ajuste']) r[k] = r2(r[k]);
    r.conferido = Math.abs(r2(r.relatorio + r.estimado + r.aVencer + r.ajuste) - r.total) <= 0.05;
    return r;
  }
  function publicarRC() {
    try {
      if (typeof dadosAntigos !== 'undefined' && dadosAntigos) return;
      const P = parcelas(), G = porCiclo(P), atual = hoje().slice(0, 7);
      let ult = atual; for (const g of G.values()) { const m = infoCiclo(g.id).pag.slice(0, 7); if (m > ult && Math.abs(g.total) > 0.005) ult = m; }
      const meses = []; for (let m = atual; meses.length < 12 && (m <= ult || meses.length < 2); m = mesMaisRC(m, 1)) { const r = resumoMesRC(G, m); r.ciclos = r.ciclos.map(c => ({ inicio: c.inicio, fim: c.fim, pagamento: c.pagamento, pagamentoNoMes: c.pagamentoNoMes, situacao: c.situacao })); meses.push(r); }
      localStorage.setItem('schibelgs_ind_hipolabor', JSON.stringify({
        formato: 'schibelgs-indicadores', versao: 1, representada: 'hipolabor', nome: 'Hipolabor',
        geradoEm: new Date().toISOString(), moeda: 'BRL', regra: 'Liquidações de 27 a 26 do mês; comissão paga no dia 10 do mês seguinte; confirmação só pelo relatório oficial',
        comissao: { esteMes: resumoMesRC(G, atual), proximoMes: resumoMesRC(G, mesMaisRC(atual, 1)), meses },
        alertas: { pedidosAtivos: D.pedidos.filter(p => !p.cancelado).length, parcelasAtraso: 0, parcelasVencidas: P.filter(x => x.sit === 'vencida').length },
        ultimoBackup: D.config.ultimoBackup || null
      }));
    } catch (e) { console.warn('Resumo da Hipolabor para a capa não publicado:', e); }
  }
  const _salvarRC = salvar;
  salvar = function () { const ok = _salvarRC.apply(this, arguments); publicarRC(); return ok; };
  window.addEventListener('pageshow', (e) => { if (e.persisted) publicarRC(); });
  window.schibelgsPublicarIndicadores = publicarRC; // a sincronização pelo OneDrive (06) chama este
  publicarRC();


  /* ---------- Pedidos × notas fiscais (10/12/2026, pedido do usuário) ----------
     O espelho da Hipolabor não traz o número do pedido. O cruzamento é feito assim:
     - nota do MESMO CLIENTE (CNPJ) do pedido, emitida no dia do pedido ou depois;
     - produto por produto, pelo CÓDIGO; a quantidade da nota abate o que falta faturar do item;
     - pedidos do mesmo cliente são atendidos do mais antigo para o mais novo;
     - se algum relatório oficial informa o "Nr. Pedido" (ERP) daquela nota, a nota vai só para o pedido com esse ERP;
       se esse ERP não existe no sistema, a nota é de outro pedido e não abate nada.
     Valor faturado = quantidade faturada × preço do pedido. % faturado = faturado ÷ total do pedido. */
  function vinculosPedidos() {
    const R = garantir(), out = new Map();
    const erpDaNF = new Map(); for (const r of R.relatorios) for (const l of r.linhas) if (l.pedidoErp) erpDaNF.set(chave(l.nf), String(l.pedidoErp).trim());
    const peds = D.pedidos.filter(p => !p.cancelado && p.origem !== 'faturados' && p.origem !== 'comissao-relatorio' && (p.itens || []).length)
      .sort((a, b) => (a.data || '').localeCompare(b.data || '') || String(a.numero).localeCompare(String(b.numero), undefined, { numeric: true }));
    const cnpjDe = (p) => soDig((cliente(p.clienteId) || {}).cnpj || '');
    for (const p of peds) out.set(p.id, { fat: p.itens.map(() => 0), notas: [] });
    const notas = Object.entries(R.notas).map(([k, n]) => ({ k, n })).sort((a, b) => (a.n.emissao || '').localeCompare(b.n.emissao || '') || a.k.localeCompare(b.k));
    for (const { k, n } of notas) {
      const cnpj = soDig(n.cliente.cnpj || ''); if (!cnpj) continue;
      const erp = erpDaNF.get(k);
      let cand = peds.filter(p => cnpjDe(p) === cnpj && (!n.emissao || !p.data || p.data <= n.emissao));
      if (erp) cand = cand.filter(p => String(p.erp || '').trim() === erp);
      if (!cand.length) continue;
      for (const it of n.itens || []) {
        let resta = Number(it.qtd) || 0; const cod = String(it.codigo || '').trim(); if (!cod || resta <= 0) continue;
        for (const p of cand) {
          const v = out.get(p.id);
          p.itens.forEach((pi, i) => {
            if (resta <= 0 || String(pi.codigo || '').trim() !== cod) return;
            const livre = Math.max(0, (Number(pi.qtd) || 0) - v.fat[i]); const q = Math.min(livre, resta); if (q <= 0) return;
            v.fat[i] += q; resta -= q;
            let reg = v.notas.find(x => x.k === k); if (!reg) { reg = { k, numero: n.numero, emissao: n.emissao, total: n.total, temPdf: n.temPdf, erp: !!erp, itens: [], valor: 0 }; v.notas.push(reg); }
            reg.itens.push({ codigo: cod, descricao: pi.descricao || it.descricao, qtd: q }); reg.valor = r2(reg.valor + q * (Number(pi.preco) || 0));
          });
          if (resta <= 0) break;
        }
      }
    }
    return out;
  }
  const _infoPedidoRC = infoPedido;
  infoPedido = function (p) {
    const r = _infoPedidoRC(p);
    if (!p || p.origem === 'faturados' || p.origem === 'comissao-relatorio' || !(p.itens || []).length) return r;
    const v = vinculosPedidos().get(p.id) || { fat: p.itens.map(() => 0), notas: [] };
    const itens = p.itens.map((it, i) => ({ ...it, fat: v.fat[i] || 0, pend: Math.max(0, (Number(it.qtd) || 0) - (v.fat[i] || 0)) }));
    const valorPend = r2(itens.reduce((s, it) => s + it.pend * (Number(it.preco) || 0), 0));
    const valorFat = r2(itens.reduce((s, it) => s + it.fat * (Number(it.preco) || 0), 0));
    let status, cor;
    if (p.cancelado) { status = 'Cancelado'; cor = 'cinza'; }
    else if (!v.notas.length) { status = 'Aguardando faturamento'; cor = 'amarelo'; }
    else if (valorPend > 0.01) { status = 'Faturado parcial'; cor = 'azul'; }
    else { status = 'Faturado'; cor = 'verde'; }
    const pendPrev = itens.filter(it => it.pend > 0 && it.prevFat).map(it => it.prevFat).sort();
    return { ...r, itens, valorPend, valorFat, pctFat: r.total ? Math.min(1, valorFat / r.total) : 0, status, cor, nfsVinc: v.notas, proxPrevFat: pendPrev[0] || '' };
  };
  const _vPedidoRC = vPedido;
  vPedido = function (id) {
    const html = _vPedidoRC(id), p = D.pedidos.find(x => x.id === id); if (!p || !(p.itens || []).length) return html;
    const i = infoPedido(p), L = i.nfsVinc || [];
    const card = `<div class="card pad" style="margin-top:16px"><h3 style="margin-top:0">🧾 Notas fiscais deste pedido <span class="mini">(cruzadas com os espelhos pelo CNPJ do cliente e pelo código dos produtos)</span></h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">${tag(`Faturado ${Math.round(i.pctFat * 100)}% · ${brl(i.valorFat)}`, i.pctFat >= 0.999 ? 'verde' : i.pctFat > 0 ? 'azul' : 'cinza')}${tag(`A faturar ${brl(i.valorPend)}`, i.valorPend > 0.01 ? 'amarelo' : 'cinza')}</div>
      ${L.length ? `<div class="tab-wrap"><table><thead><tr><th>NF</th><th>Emissão</th><th>Produtos deste pedido na nota</th><th class="n">Valor (preço do pedido)</th><th>Espelho</th></tr></thead><tbody>
        ${L.map(n => `<tr><td class="nowrap forte">${esc(n.numero)}${n.erp ? ' <span class="mini" title="o relatório oficial informa este pedido ERP">✓ ERP</span>' : ''}</td><td class="nowrap">${dt(n.emissao)}</td><td class="mini">${n.itens.map(x => `${esc(x.codigo)} ${esc(String(x.descricao || '').slice(0, 28))} × ${nInt(x.qtd)}`).join('<br>')}</td><td class="n">${brl(n.valor)}</td><td class="nowrap">${n.temPdf ? `<button class="btn peq" data-a="abrirPdf" data-id="nf-${esc(n.k)}">📄 abrir</button>` : '✓'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="mini">Nenhuma nota fiscal deste cliente com os produtos do pedido. Importe os espelhos na aba Notas fiscais.</div>'}</div>`;
    /* NOTAS FISCAIS E PARCELAS (pedido do usuário 12/12/2026): as parcelas das notas deste pedido, com vencimento,
       dia em que o cliente paga, comissão e quando ela entra — o mesmo conteúdo do aviso do pedido faturado.
       Usa as mesmas parcelas de Recebimentos (pagas pelo relatório oficial, adiadas, previstas). */
    let html2 = html;
    if (L.length && window.AvisoFaturado) {
      const P = parcelas(), R = garantir();
      const rcb = (ciclo) => { const c = infoCiclo(ciclo); return { chave: c.pag.slice(0, 7), data: c.pag, ciclo: `pagamentos de ${dtCurta(c.ini)} a ${dtCurta(c.fim)}` }; };
      const notas = L.map(v => { const n = R.notas[v.k]; if (!n) return null;
        const ps = P.filter(x => x.k === v.k && !x.semEspelho).sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));
        return { numero: n.numero, cliente: '', emissao: n.emissao, total: n.total, pctTxt: `${n2(pct())}% sobre o total da nota`,
          parcelas: ps.map(x => ({ n: x.d.num, venc: x.venc, valor: x.valor, com: x.com, pagoEm: x.sit === 'paga' ? x.liq : '', confirmada: x.sit === 'paga', receb: rcb(x.ciclo) })) };
      }).filter(Boolean);
      const bloco = window.AvisoFaturado.html({ representada: 'Hipolabor', cor: '#7a3e9d', regraTxt: `${n2(pct())}% sobre o total da nota; pagamentos do dia 27 ao dia 26 → comissão paga no dia 10 do mês seguinte. A nota inteira entra aqui, mesmo que tenha produtos de outro pedido.`, notas });
      if (bloco) html2 = html.replace(/<div class="vazio">Nenhuma NF lançada ainda\.[\s\S]*?<\/div>/, () => bloco);
    }
    return html2 + card;
  };

  window.HIPO_RC = { parcelas, excedentes, comDe, importarEspelhos, importarRelatorio: importarRelatorioRC };
  if (!location.hash || location.hash === '#' || /^#(recebimentos|comissao|painel|notas|pedido)/.test(location.hash)) { try { render(); } catch (e) { console.warn(e); } }
})();
