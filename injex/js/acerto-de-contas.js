/* =====================================================================
   ACERTO DE CONTAS DA COMISSÃO — 10/12/2026 (mesmo arquivo na Olimed e na Injex)
   Pedido do usuário: um campo para ele mesmo lançar débitos e créditos combinados
   com a representada (ex.: comissão paga a mais, descontada no próximo recebimento).
   Cada acerto (coleção DB.ajustes) = { id, mes: 'AAAA-MM' (mês do PAGAMENTO em que entra),
   valor (negativo = débito, positivo = crédito), descricao, criadoEm }.
   O valor entra no total do mês em OL.com.previsaoPorMes (campo "ajuste").
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, r2, toast, $ } = OL;
  const NOME = { olimed: 'Olimed', injex: 'Injex' }[(document.documentElement.dataset.sis || location.pathname).toLowerCase().includes('injex') ? 'injex' : 'olimed'];

  const rotMes = (m) => `${DB.config.diaPag ? String(DB.config.diaPag).padStart(2, '0') + '/' : ''}${OL.mesLbl(m)}`;
  /* próximo pagamento que ainda pode ser descontado: se o dia de pagamento deste mês já chegou, o do mês seguinte */
  function mesPadrao() {
    const h = OL.hoje(), atual = h.slice(0, 7);
    return DB.config.diaPag && Number(h.slice(8, 10)) >= Number(DB.config.diaPag) ? OL.mesMais(atual, 1) : atual;
  }
  function opcoesMes() {
    const atual = OL.hoje().slice(0, 7), out = [];
    for (let i = -2; i <= 8; i++) out.push(OL.mesMais(atual, i));
    for (const a of DB.ajustes || []) if (!out.includes(a.mes)) out.push(a.mes);
    return out.sort();
  }

  function html() {
    const lista = [...(DB.ajustes || [])].sort((a, b) => a.mes.localeCompare(b.mes) || String(a.criadoEm).localeCompare(String(b.criadoEm)));
    const pad = mesPadrao();
    const total = r2(lista.reduce((s, a) => s + (Number(a.valor) || 0), 0));
    const sinal = (v) => `<b class="${v < 0 ? 'txt-err' : 'txt-suc'}">${v < 0 ? '− ' : '+ '}${brl(Math.abs(v))}</b>`;
    return `<div class="card mt" id="acertoContas"><div class="card-h"><div><h3>🧾 Acerto de contas</h3><p>Débitos ou créditos combinados com a ${NOME} que não estão (ou ainda não estão) no cálculo: por exemplo, comissão paga a mais, descontada no próximo recebimento. O valor entra no total do mês de pagamento escolhido. Se depois o valor informado pela ${NOME} já trouxer o desconto, exclua o acerto daqui para não descontar duas vezes.</p></div></div>
      <div class="card-b">
        <div class="form-row row" style="align-items:flex-end">
          <div class="field" style="flex:1 1 200px"><label for="ajMes">Entra no pagamento de</label><select id="ajMes">${opcoesMes().map((m) => `<option value="${m}" ${m === pad ? 'selected' : ''}>${rotMes(m)}</option>`).join('')}</select></div>
          <div class="field" style="flex:0 1 200px"><label for="ajTipo">Tipo</label><select id="ajTipo"><option value="-1">➖ Débito (desconta)</option><option value="1">➕ Crédito (soma)</option></select></div>
          <div class="field" style="flex:0 1 150px"><label for="ajValor">Valor (R$)</label><input id="ajValor" inputmode="decimal" placeholder="0,00"></div>
          <div class="field" style="flex:2 1 260px"><label for="ajDesc">Descrição</label><input id="ajDesc" maxlength="160" placeholder="Ex.: comissão paga a mais no pagamento de dezembro"></div>
          <div class="field fim"><button class="btn btn-p" id="ajLancar" type="button">Lançar acerto</button></div>
        </div>
        ${lista.length ? `<div class="tbl-wrap mt"><table><thead><tr><th>Pagamento</th><th>Descrição</th><th class="num">Valor</th><th>Lançado em</th><th></th></tr></thead><tbody>
          ${lista.map((a) => `<tr><td class="nowrap"><b>${rotMes(a.mes)}</b></td><td class="wrap">${esc(a.descricao || '—')}</td><td class="num">${sinal(Number(a.valor) || 0)}</td><td class="nowrap small">${OL.fmtD(String(a.criadoEm).slice(0, 10))}</td><td class="num"><button class="btn btn-o btn-sm" data-ajexcluir="${esc(a.id)}" title="Excluir este acerto">🗑</button></td></tr>`).join('')}
        </tbody><tfoot><tr><td colspan="2">${lista.length} acerto(s)</td><td class="num">${total < 0 ? '− ' : '+ '}${brl(Math.abs(total))}</td><td colspan="2"></td></tr></tfoot></table></div>` : '<p class="small muted mt-s">Nenhum acerto lançado.</p>'}
      </div></div>`;
  }

  /** Coloca o quadro logo depois do cartão que contém "ancora" (substitui o anterior) e liga os botões. */
  function montar(ancora) {
    if (!ancora) return;
    document.querySelectorAll('#acertoContas').forEach((x) => x.remove());
    (ancora.closest('.card') || ancora).insertAdjacentHTML('afterend', html());
    ligar(document);
  }
  function ligar(raiz) {
    const el = raiz.querySelector('#acertoContas'); if (!el) return;
    $('#ajLancar', el).onclick = lancar;
    el.querySelectorAll('[data-ajexcluir]').forEach((b) => (b.onclick = () => excluir(b.dataset.ajexcluir)));
  }

  async function lancar() {
    const el = $('#acertoContas');
    const mes = $('#ajMes', el).value, sinal = Number($('#ajTipo', el).value) < 0 ? -1 : 1;
    const txt = $('#ajValor', el).value.trim(), v = r2(Math.abs(OL.parseNum(txt))), desc = $('#ajDesc', el).value.trim();
    if (!mes) return toast('Escolha o mês do pagamento.', 'erro');
    if (!(v > 0) || !/\d/.test(txt)) return toast('Informe o valor do acerto (ex.: 463,86).', 'erro');
    if (!desc) return toast('Escreva uma descrição (ex.: comissão paga a mais em dezembro).', 'erro');
    if (!Array.isArray(DB.ajustes)) DB.ajustes = [];
    const a = { id: OL.uid('aj'), mes, valor: r2(sinal * v), descricao: desc, criadoEm: OL.agoraISO() };
    DB.ajustes.push(a);
    OL.db.auditar('acerto_lancado', `${OL.mesLbl(mes)} · ${sinal < 0 ? 'débito' : 'crédito'} ${brl(v)} · ${desc}`);
    await OL.db.salvar('ajustes', 'auditoria');
    toast(`✓ Acerto lançado: ${sinal < 0 ? 'débito' : 'crédito'} de ${brl(v)} no pagamento de ${rotMes(mes)}`);
    OL.app.render();
  }

  async function excluir(id) {
    const a = (DB.ajustes || []).find((x) => x.id === id); if (!a) return;
    const ok = await OL.confirmar(`Excluir o acerto de <b>${brl(Math.abs(a.valor))}</b> (${esc(a.descricao)}) do pagamento de ${rotMes(a.mes)}?`, { titulo: 'Excluir acerto', ok: 'Excluir', perigo: true });
    if (!ok) return;
    DB.ajustes.splice(DB.ajustes.indexOf(a), 1);
    OL.db.auditar('acerto_excluido', `${OL.mesLbl(a.mes)} · ${brl(a.valor)} · ${a.descricao}`, a);
    await OL.db.salvar('ajustes', 'auditoria');
    toast('Acerto excluído.');
    OL.app.render();
  }

  OL.acerto = { html, ligar, montar };
})(window.OL);
