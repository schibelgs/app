/* =====================================================================
   CARMEN'S · HISTÓRICO DE COMPRAS DO PACIENTE
   Aparece na ficha, como seção "6. Histórico de compras" (logo abaixo de "5. Atendimento"),
   e como contador "🧾 N em AAAA" na lista de pacientes.
   Fonte dos dados (a mesma da Análise de vendas):
     · compra atual  = Data da compra + Produto + Qtd. de frascos (seção 5)
     · compras antigas = paciente.compras — entram sozinhas quando a Data da compra muda
       7 dias ou mais, ou são registradas aqui em "＋ Registrar compra anterior".
   Nada é apagado sem confirmação; cada mudança vai para o histórico de alterações e pode ser desfeita.
   ===================================================================== */
const HC_UI = { ano: null, pacienteId: null };

function comprasDoPaciente(p) {
  const mapa = new Map();
  const add = (c, atual) => {
    const dt = parseDataBR(c && c.data); if (!dt) return;
    const produto = toUpperPT((c && c.produto) || '');
    const k = `${formatDateBR(dt)}|${produto}`;
    const ant = mapa.get(k);
    mapa.set(k, { dt, data: formatDateBR(dt), produto, frascos: parseInt(onlyDigits((c && c.frascos) || ''), 10) || 0, atual: !!atual || !!(ant && ant.atual) });
  };
  (p.compras || []).forEach(c => add(c, false));
  add({ data: p.data_compra, produto: p.produto, frascos: p.frascos }, true);
  return [...mapa.values()].sort((a, b) => b.dt - a.dt);
}
/* Valor de cada compra: o MESMO cálculo da tela Comissões (calcularVendasComissao):
   valor ajustado à mão naquela venda, ou preço do produto (aba Preços) × frascos (sem quantidade = 1).
   Sem preço cadastrado → null (aparece "sem preço"). Compras com data futura não têm valor ali. */
let _hcCarregandoPrecos = false;
function hcValores(p) {
  const mapa = new Map();
  try {
    if (typeof comissao === 'undefined' || typeof calcularVendasComissao !== 'function') return mapa;
    if (!comissao) {
      if (!_hcCarregandoPrecos && typeof carregarComissao === 'function') { _hcCarregandoPrecos = true; carregarComissao().then(() => { _hcCarregandoPrecos = false; if (getSelectedPatient()) renderDetailPane(); }).catch(() => { _hcCarregandoPrecos = false; }); }
      return mapa;
    }
    for (const v of calcularVendasComissao()) if (v.p.id === p.id) mapa.set(`${formatDateBR(v.dt)}|${v.produto}`, v);
  } catch (e) { console.error('Histórico de compras (valores)', e); }
  return mapa;
}
const hcMoeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function comprasNoAno(p, ano) { return comprasDoPaciente(p).filter(c => c.dt.getFullYear() === ano).length; }

function renderHistoricoComprasHTML(p) {
  if (!p) return '';
  const todas = comprasDoPaciente(p);
  if (HC_UI.pacienteId !== p.id) { HC_UI.pacienteId = p.id; HC_UI.ano = null; }
  const anos = [...new Set(todas.map(c => c.dt.getFullYear()))].sort((a, b) => b - a);
  if (HC_UI.ano && !anos.includes(HC_UI.ano)) HC_UI.ano = null;
  const lista = HC_UI.ano ? todas.filter(c => c.dt.getFullYear() === HC_UI.ano) : todas;
  const podeMexer = !state.isEditing && !state.isNewRecord;
  const fr = (c) => c.frascos || 1; // igual à Análise de vendas: sem quantidade conta 1 frasco
  const asc = [...lista].sort((a, b) => a.dt - b.dt);
  const intervalos = asc.slice(1).map((c, i) => Math.round((c.dt - asc[i].dt) / 86400000));
  const media = intervalos.length ? Math.round(intervalos.reduce((s, n) => s + n, 0) / intervalos.length) : null;
  const semQtd = lista.filter(c => !c.frascos).length;
  const anoAtual = new Date().getFullYear();
  const chip = (valor, rotulo, n, extra = '') => `<button type="button" class="hc-ano ${HC_UI.ano === valor ? 'ativo' : ''}" data-hc-ano="${valor || ''}">${rotulo} <b>${n}</b>${extra ? ` <small>${extra}</small>` : ''}</button>`;
  const btnAdd = podeMexer ? `<button type="button" class="btn-secundario btn-mini" data-hc-add style="text-transform:none; letter-spacing:0; font-weight:600;">＋ Registrar compra anterior</button>` : '';

  if (!todas.length) {
    return `<article class="ficha-section full-width hc-secao"><h3 class="section-title"><span>6. Histórico de compras</span>${btnAdd}</h3>
      <div class="hc-vazio">Nenhuma compra registrada ainda. Preencha <b>Data da compra</b> em "5. Atendimento"${podeMexer ? ' ou use <b>＋ Registrar compra anterior</b> para lançar compras antigas' : ''}.</div></article>`;
  }

  const valores = hcValores(p);
  const vDe = (c) => valores.get(`${c.data}|${c.produto || 'SEM PRODUTO'}`) || null;
  const comValor = lista.filter(c => vDe(c) && vDe(c).valor !== null);
  const semPreco = lista.length - comValor.length;
  const totalValor = comValor.reduce((s, c) => s + vDe(c).valor, 0);
  const anoTotal = (a) => todas.filter(c => c.dt.getFullYear() === a).reduce((s, c) => s + ((vDe(c) && vDe(c).valor) || 0), 0);

  // dias desde a compra anterior (considerando todas as compras, não só o ano filtrado)
  const ascTodas = [...todas].sort((a, b) => a.dt - b.dt);
  const diasAnt = new Map(ascTodas.map((c, i) => [c, i ? Math.round((c.dt - ascTodas[i - 1].dt) / 86400000) : null]));

  return `<article class="ficha-section full-width hc-secao">
    <h3 class="section-title"><span>6. Histórico de compras</span>${btnAdd}</h3>
    <div class="hc-anos">${chip(null, 'Todas', todas.length)}${anos.map(a => chip(a, a === anoAtual ? `${a} (este ano)` : String(a), todas.filter(c => c.dt.getFullYear() === a).length, anoTotal(a) ? hcMoeda(anoTotal(a)) : '')).join('')}</div>
    <div class="hc-kpis">
      <div class="hc-kpi"><span>🧾 Compras${HC_UI.ano ? ' em ' + HC_UI.ano : ''}</span><b>${lista.length}</b></div>
      <div class="hc-kpi hc-kpi-valor"><span>💰 Valor gasto${HC_UI.ano ? ' em ' + HC_UI.ano : ''}</span><b>${comValor.length ? hcMoeda(totalValor) : '—'}</b>${semPreco ? `<small>${semPreco} compra(s) sem preço fora da soma</small>` : comValor.length ? `<small>média ${hcMoeda(totalValor / comValor.length)} por compra</small>` : ''}</div>
      <div class="hc-kpi"><span>🧴 Frascos</span><b>${lista.reduce((s, c) => s + fr(c), 0)}</b>${semQtd ? `<small>${semQtd} sem quantidade (conta 1)</small>` : ''}</div>
      <div class="hc-kpi"><span>📅 Primeira</span><b>${asc[0].data}</b></div>
      <div class="hc-kpi"><span>🕒 Última</span><b>${asc[asc.length - 1].data}</b></div>
      <div class="hc-kpi"><span>↔️ Intervalo médio</span><b>${media === null ? '—' : pluralDias(media)}</b>${intervalos.length ? `<small>entre ${lista.length} compras</small>` : '<small>precisa de 2 compras</small>'}</div>
    </div>
    <div class="hc-tabela-wrap"><table class="hc-tabela">
      <thead><tr><th>Data</th><th>Produto</th><th class="n">Frascos</th><th class="n">Valor</th><th class="n">Desde a anterior</th><th></th></tr></thead>
      <tbody>${lista.map(c => {
        const d = diasAnt.get(c), v = vDe(c);
        const val = !v ? '<span class="hc-sem">—</span>' : v.valor === null ? '<span class="hc-sem" title="Cadastre o preço deste produto na aba Preços">sem preço</span>' : `${hcMoeda(v.valor)}${v.aj && v.aj.valor != null ? ' <span class="hc-aj" title="Valor ajustado à mão na tela Comissões">ajustado</span>' : ''}`;
        return `<tr class="${c.atual ? 'hc-atual' : ''}"><td class="hc-data">${c.data}</td><td>${escapeHTML(c.produto || 'SEM PRODUTO')}</td><td class="n">${c.frascos || '—'}</td><td class="n">${val}</td><td class="n">${d === null || d === undefined ? 'primeira' : pluralDias(d)}</td>
          <td class="hc-acao">${c.atual ? '<span class="hc-tag">compra atual</span>' : podeMexer ? `<button type="button" class="hc-del" data-hc-del="${escapeHTML(c.data + '|' + c.produto)}" title="Remover esta compra do histórico">✕</button>` : ''}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="hc-nota">A compra atual é a da seção 5 (Data da compra, Produto e Frascos). Quando você troca a Data da compra por uma 7 dias ou mais depois, a anterior entra aqui sozinha.${state.isEditing ? ' <b>Termine a edição para registrar ou remover compras anteriores.</b>' : ''}</p>
  </article>`;
}

async function hcSalvarCompras(id, novas, rotulo, hist) {
  const idx = state.patients.findIndex(x => x.id === id);
  if (idx === -1) return;
  const before = JSON.parse(JSON.stringify(state.patients[idx]));
  const after = JSON.parse(JSON.stringify(before));
  after.compras = novas;
  pushUndoSnapshot(rotulo, { patientDelta: { action: 'update', id, before, after } });
  state.patients[idx] = after;
  addHistoryEntries([hist]);
  persistToBrowser();
  updateStatusSaved();
  try { await writePatientsToFolder(true); } catch (e) { console.error(e); }
  renderSummaryStats(); renderPatientList(); renderDetailPane();
}

function hcAbrirRegistro() {
  const p = getSelectedPatient(); if (!p || state.isEditing) return;
  const produtos = [...new Set([p.produto, ...(p.compras || []).map(c => c.produto), ...CATALOGO_PRODUTOS].filter(Boolean))];
  openModal({
    title: `Registrar compra anterior · ${p.nome}`,
    bodyHTML: `<div class="hc-form">
      <label>Data da compra<input type="text" id="hcData" class="field-input" placeholder="DD/MM/AAAA" maxlength="10" autocomplete="off" /></label>
      <label>Produto<select id="hcProduto" class="field-input">${produtos.map(n => `<option value="${escapeHTML(n)}" ${n === p.produto ? 'selected' : ''}>${escapeHTML(n)}</option>`).join('')}</select></label>
      <label>Qtd. de frascos<input type="text" id="hcFrascos" class="field-input" placeholder="1" maxlength="3" inputmode="numeric" autocomplete="off" /></label>
      <div id="hcErro" class="field-error-msg"></div>
      <p class="hc-nota" style="margin:0">Use para lançar compras antigas. A compra mais recente continua sendo a "Data da compra" da ficha (seção 5).</p>
    </div>`,
    buttons: [
      { label: 'Registrar', className: 'btn-destaque', onClick: async () => {
        const erro = (t) => { document.getElementById('hcErro').textContent = t; };
        const dt = parseDataBR(document.getElementById('hcData').value);
        if (!dt) return erro('Data inválida. Use dd/mm/aaaa.');
        const hoje = new Date(); hoje.setHours(23, 59, 59, 999);
        if (dt > hoje) return erro('A data não pode ser no futuro.');
        const atual = parseDataBR(p.data_compra);
        if (atual && dt > atual) return erro(`Essa data é depois da compra atual (${p.data_compra}). Para a compra mais recente, clique em Editar e mude a Data da compra na seção 5.`);
        const produto = toUpperPT(document.getElementById('hcProduto').value || '');
        const frascos = onlyDigits(document.getElementById('hcFrascos').value).replace(/^0+/, '');
        const data = formatDateBR(dt);
        if (comprasDoPaciente(p).some(c => c.data === data && c.produto === produto)) return erro('Essa compra (mesma data e produto) já está no histórico.');
        closeModal();
        const novas = [...normalizarCompras(p.compras), { data, produto, frascos }];
        await hcSalvarCompras(p.id, novas, `Compra registrada para ${p.nome}`, { paciente: p.nome, campo: 'HISTÓRICO DE COMPRAS', antigo: '—', novo: `${data} · ${produto || 'SEM PRODUTO'}${frascos ? ' · ' + frascos + ' FR' : ''}` });
        showToast(`Compra de ${data} registrada no histórico de ${p.nome}.`);
      } },
      { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
    ]
  });
  const inp = document.getElementById('hcData');
  if (inp) inp.addEventListener('input', () => { const d = onlyDigits(inp.value).slice(0, 8); inp.value = d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; });
}

function hcRemover(chave) {
  const p = getSelectedPatient(); if (!p || state.isEditing) return;
  const [data, produto] = chave.split('|');
  openModal({
    title: 'Remover compra do histórico',
    bodyHTML: `<p style="margin:0">Remover a compra de <b>${escapeHTML(data)}</b> (${escapeHTML(produto || 'SEM PRODUTO')}) do histórico de <b>${escapeHTML(p.nome)}</b>?<br><br>Ela deixa de contar na Análise de vendas e nas comissões. Dá para voltar atrás com "Desfazer".</p>`,
    buttons: [
      { label: 'Remover', className: 'btn-perigo', onClick: async () => {
        closeModal();
        const novas = normalizarCompras(p.compras).filter(c => !(c.data === data && c.produto === produto));
        await hcSalvarCompras(p.id, novas, `Compra removida de ${p.nome}`, { paciente: p.nome, campo: 'HISTÓRICO DE COMPRAS', antigo: `${data} · ${produto || 'SEM PRODUTO'}`, novo: 'REMOVIDA' });
        showToast('Compra removida do histórico.');
      } },
      { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
    ]
  });
}

(function () {
  const pane = document.getElementById('detailPane');
  if (!pane) return;
  pane.addEventListener('click', (e) => {
    const ano = e.target.closest('[data-hc-ano]');
    if (ano) { HC_UI.ano = ano.dataset.hcAno ? Number(ano.dataset.hcAno) : null; const y = pane.scrollTop; renderDetailPane(); pane.scrollTop = y; return; }
    if (e.target.closest('[data-hc-add]')) { hcAbrirRegistro(); return; }
    const del = e.target.closest('[data-hc-del]');
    if (del) hcRemover(del.dataset.hcDel);
  });
})();
