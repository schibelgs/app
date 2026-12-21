/* =====================================================================
   SCHIBELGS – FINANCEIRO · contas.js  (sistema simples, 11/12/2026)
   Contas do banco: de onde sai o Pix e o boleto e onde entram as receitas.
   Saldo = saldo inicial (no começo do dia informado) + receitas − despesas
   Pix/boleto − faturas pagas ± transferências entre contas, com data a partir desse dia até hoje.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $ } = OL;
  const F = OL.fin;
  let sel = '';

  function formConta(id) {
    const c = id ? DB.contas.find((x) => x.id === id) : { dataSaldo: OL.hoje() };
    const d = OL.modal(`<div class="m-h"><h3>${id ? 'Editar conta' : 'Nova conta'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <div class="form-row"><div class="field" style="flex:2"><label for="ccNome">Nome da conta *</label><input id="ccNome" maxlength="60" value="${esc(c.nome || '')}" placeholder="ex.: SANTANDER EMPRESA"></div>
          <div class="field"><label for="ccBanco">Banco</label><input id="ccBanco" maxlength="40" value="${esc(c.banco || '')}"></div></div>
        <div class="form-row"><div class="field"><label for="ccSaldo">Saldo inicial (R$)</label><input id="ccSaldo" inputmode="decimal" value="${c.saldoInicial != null ? F.numC(c.saldoInicial) : ''}" placeholder="0,00"></div>
          <div class="field"><label for="ccData">Saldo no começo do dia</label><input id="ccData" type="date" value="${esc(c.dataSaldo || OL.hoje())}"></div></div>
        <p class="small muted">O saldo da conta soma tudo o que tem data a partir desse dia. Lançamentos anteriores não mexem no saldo.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="ccOk">Salvar</button></div>`, { largura: 's' });
    setTimeout(() => $('#ccNome', d).focus(), 40);
    $('#ccOk', d).onclick = async () => {
      const nome = $('#ccNome', d).value.trim(), dataSaldo = $('#ccData', d).value;
      if (!nome) return toast('Informe o nome da conta.', 'erro');
      if (!F.ehData(dataSaldo)) return toast('Data do saldo inválida.', 'erro');
      if (DB.contas.some((x) => F.ativo(x) && x.id !== id && OL.norm(x.nome) === OL.norm(nome))) return toast('Já existe uma conta com esse nome.', 'erro');
      const dados = { nome, banco: $('#ccBanco', d).value.trim(), saldoInicial: F.centavos($('#ccSaldo', d).value), dataSaldo };
      if (id) { const antes = JSON.parse(JSON.stringify(c)); Object.assign(c, dados); OL.db.auditar('conta_editada', nome, antes); }
      else { DB.contas.push({ id: OL.uid('cc'), ativo: true, criadoEm: OL.agoraISO(), ...dados }); OL.db.auditar('conta_criada', `${nome} · saldo ${F.brlC(dados.saldoInicial)} em ${OL.fmtD(dataSaldo)}`); }
      await OL.db.salvar('contas', 'auditoria'); d.close(); toast('✓ Conta salva.'); OL.app.render();
    };
  }
  async function arquivar(id) {
    const c = DB.contas.find((x) => x.id === id); if (!c) return;
    if (!(await confirmar(`<p>${c.ativo === false ? 'Reativar' : 'Desativar'} a conta <b>${esc(c.nome)}</b>?</p>${c.ativo !== false ? '<p class="small muted">Ela some das opções de novos lançamentos; o que já foi lançado continua guardado.</p>' : ''}`, { titulo: 'Conta', ok: c.ativo === false ? 'Reativar' : 'Desativar' }))) return;
    const antes = { ...c }; c.ativo = c.ativo === false;
    OL.db.auditar(c.ativo ? 'conta_reativada' : 'conta_desativada', c.nome, antes);
    await OL.db.salvar('contas', 'auditoria'); OL.app.render();
  }

  /* ---------- transferência entre contas (11/12/2026) ----------
     Sai de uma conta e entra na outra na mesma data. Não conta como receita nem como despesa.
     Data futura: fica agendada e só mexe nos saldos nesse dia. */
  function formTransf(id, pre) { // pre (fundo de reserva): { deId, paraId, descricao, titulo }
    const ativas = DB.contas.filter((c) => F.ativo(c) && c.ativo !== false);
    if (!id && ativas.length < 2) return toast('Para transferir, cadastre pelo menos duas contas.', 'aviso', 5000);
    const t = id ? DB.transferencias.find((x) => x.id === id) : { data: OL.hoje(), deId: sel || (ativas.find((c) => !c.reserva) || {}).id, ...(pre || {}) };
    const ops = (v) => DB.contas.filter((c) => F.ativo(c) && (c.ativo !== false || c.id === v)).map((c) => `<option value="${c.id}"${c.id === v ? ' selected' : ''}>${esc(c.nome)}</option>`).join('');
    const d = OL.modal(`<div class="m-h"><h3>${id ? 'Editar transferência' : esc((pre && pre.titulo) || 'Transferir entre contas')}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <div class="form-row"><div class="field"><label for="trDe">Sai da conta *</label><select id="trDe"><option value="">— escolha —</option>${ops(t.deId)}</select></div>
          <div class="field"><label for="trPara">Entra na conta *</label><select id="trPara"><option value="">— escolha —</option>${ops(t.paraId)}</select></div></div>
        <div class="form-row"><div class="field"><label for="trValor">Valor (R$) *</label><input id="trValor" inputmode="decimal" value="${t.valor ? F.numC(t.valor) : ''}" placeholder="0,00"></div>
          <div class="field"><label for="trData">Data *</label><input id="trData" type="date" value="${esc(t.data || OL.hoje())}"></div></div>
        <div class="field"><label for="trDesc">Descrição</label><input id="trDesc" maxlength="80" value="${esc(t.descricao || '')}" placeholder="ex.: RESERVA"></div>
        <p class="small muted mt-s">Não conta como receita nem como despesa: só passa o dinheiro de uma conta para a outra. Com data futura, fica agendada e só mexe nos saldos nesse dia.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="trOk">Salvar</button></div>`, { largura: 's' });
    setTimeout(() => $('#trValor', d).focus(), 40);
    $('#trOk', d).onclick = async () => {
      const deId = $('#trDe', d).value, paraId = $('#trPara', d).value, valor = F.centavos($('#trValor', d).value), data = $('#trData', d).value;
      if (!deId || !paraId) return toast('Escolha as duas contas.', 'erro');
      if (deId === paraId) return toast('A conta de saída e a de entrada precisam ser diferentes.', 'erro');
      if (!(valor > 0)) return toast('Informe o valor.', 'erro');
      if (!F.ehData(data)) return toast('Data inválida.', 'erro');
      const descricao = $('#trDesc', d).value.trim() || `TRANSFERÊNCIA ${F.contaPorId(deId).nome} → ${F.contaPorId(paraId).nome}`;
      const resumo = `${F.contaPorId(deId).nome} → ${F.contaPorId(paraId).nome} · ${F.brlC(valor)} em ${OL.fmtD(data)}`;
      if (id) {
        const antes = JSON.parse(JSON.stringify(t));
        Object.assign(t, { deId, paraId, valor, data, descricao });
        (t.historico = t.historico || []).push({ em: OL.agoraISO(), acao: 'alterada', detalhe: resumo });
        OL.db.auditar('transferencia_editada', resumo, antes);
      } else {
        DB.transferencias.push({ id: OL.uid('tr'), deId, paraId, valor, data, descricao, criadoEm: OL.agoraISO(), historico: [{ em: OL.agoraISO(), acao: 'criada', detalhe: resumo }] });
        OL.db.auditar('transferencia_criada', resumo);
      }
      await OL.db.salvar('transferencias', 'auditoria'); d.close(); toast('✓ Transferência salva.'); OL.app.render();
    };
  }
  async function excluirTransf(id) {
    const t = DB.transferencias.find((x) => x.id === id); if (!t) return;
    if (!(await confirmar(`<p>Excluir a transferência <b>${esc(t.descricao)}</b> (${F.brlC(t.valor)})?</p><p class="small muted">Os saldos voltam como antes. Vai para a Lixeira (aba Backup) e pode voltar.</p>`, { titulo: 'Excluir', ok: 'Excluir', perigo: true }))) return;
    t.excluido = true; t.excluidoEm = OL.agoraISO();
    (t.historico = t.historico || []).push({ em: t.excluidoEm, acao: 'excluída', detalhe: 'foi para a Lixeira' });
    OL.db.auditar('transferencia_excluida', `${t.descricao} · ${F.brlC(t.valor)}`);
    await OL.db.salvar('transferencias', 'auditoria'); toast('✓ Enviada para a Lixeira.'); OL.app.render();
  }

  function render() {
    const hoje = OL.hoje(), L = DB.contas.filter((c) => F.ativo(c) && !c.reserva).sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.nome.localeCompare(b.nome, 'pt-BR'));
    if (!L.find((c) => c.id === sel)) sel = (L[0] || {}).id || '';
    $('#ccLista').innerHTML = L.length ? `<table><thead><tr><th>Conta</th><th>Banco</th><th class="num">Saldo inicial</th><th>Em</th><th class="num">Saldo hoje</th><th class="num">Agendado</th><th></th></tr></thead><tbody>
      ${L.map((c) => { const ag = F.soma(F.movimentos(c.id).filter((m) => m.data > hoje), (m) => m.valor); return `<tr class="${c.id === sel ? 'destaque' : ''}${c.ativo === false ? ' cancelado' : ''}">
        <td data-r="Conta"><button class="link" data-ver="${c.id}">${esc(c.nome)}</button>${c.ativo === false ? ' <small class="muted">(desativada)</small>' : ''}</td><td data-r="Banco">${esc(c.banco || '')}</td>
        <td class="num" data-r="Saldo inicial">${F.brlC(c.saldoInicial || 0)}</td><td data-r="Em">${OL.fmtD(c.dataSaldo)}</td>
        <td class="num" data-r="Saldo hoje"><b>${F.brlC(F.saldoConta(c.id, hoje))}</b></td><td class="num" data-r="Agendado">${ag ? F.brlC(ag) : ''}</td>
        <td class="acoes"><button class="btn btn-o btn-sm" data-ed="${c.id}">Editar</button> <button class="btn btn-o btn-sm" data-arq="${c.id}">${c.ativo === false ? 'Reativar' : 'Desativar'}</button></td></tr>`; }).join('')}
      </tbody><tfoot><tr><td colspan="4">Total das contas ativas</td><td class="num">${F.brlC(F.saldoTotal(hoje))}</td><td></td><td></td></tr></tfoot></table>`
      : OL.vazio('🏦', 'Nenhuma conta cadastrada. Clique em "Nova conta" e informe o saldo de hoje.');
    extrato(hoje);
  }
  function extrato(hoje) {
    const c = F.contaPorId(sel), el = $('#ccExtrato');
    if (!c) { el.innerHTML = ''; return; }
    const ini = c.dataSaldo || '0000-00-00', M = F.movimentos(c.id).filter((m) => m.data >= ini);
    let s = c.saldoInicial || 0;
    const linhas = M.map((m) => { s += m.valor; return { ...m, saldo: s }; }).reverse();
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>Extrato · ${esc(c.nome)}</h3><p>Desde ${OL.fmtD(c.dataSaldo)} (saldo inicial ${F.brlC(c.saldoInicial || 0)}). Mais recente em cima.</p></div></div>
      <div class="tbl-wrap" style="max-height:520px">${linhas.length ? `<table><thead><tr><th>Data</th><th>Descrição</th><th class="num">Entrada</th><th class="num">Saída</th><th class="num">Saldo</th><th></th></tr></thead><tbody>
      ${linhas.map((m) => `<tr class="${m.data > hoje ? 'futuro' : ''}"><td class="nowrap" data-r="Data">${OL.fmtD(m.data)}${m.data > hoje ? ' ' + OL.chip('agendado', 'war') : ''}</td><td data-r="Descrição">${esc(m.origem === 'lanc' ? OL.lanc.descricaoComParcela(m.l) : m.descricao)}${m.origem === 'lanc' ? ` <small class="muted">${m.l.forma === 'boleto' ? 'boleto' : 'Pix'}</small>` : ''}${m.origem === 'transf' ? ` <small class="muted">transferência ${m.valor < 0 ? 'para ' + esc((F.contaPorId(m.t.paraId) || {}).nome || '') : 'de ' + esc((F.contaPorId(m.t.deId) || {}).nome || '')}</small> ` : ''}</td>
        <td class="num" data-r="Entrada">${m.valor > 0 ? F.brlC(m.valor) : ''}</td><td class="num" data-r="Saída">${m.valor < 0 ? F.brlC(-m.valor) : ''}</td><td class="num" data-r="Saldo">${F.brlC(m.saldo)}</td><td class="acoes">${m.origem === 'transf' ? `<button class="btn btn-o btn-sm" data-tred="${m.t.id}">Editar</button> <button class="btn btn-o btn-sm" data-trex="${m.t.id}">Excluir</button>` : ''}</td></tr>`).join('')}</tbody></table>`
      : OL.vazio('📄', 'Nenhum movimento nesta conta desde a data do saldo inicial.')}</div></div>`;
  }
  function init() {
    $('#ccNova').onclick = () => formConta(null);
    $('#ccTransf').onclick = () => formTransf(null);
    $('#ccExtrato').addEventListener('click', (e) => {
      const a = e.target.closest('[data-tred]'); if (a) return formTransf(a.dataset.tred);
      const b = e.target.closest('[data-trex]'); if (b) excluirTransf(b.dataset.trex);
    });
    $('#ccLista').addEventListener('click', (e) => {
      const v = e.target.closest('[data-ver]'); if (v) { sel = v.dataset.ver; render(); return; }
      const ed = e.target.closest('[data-ed]'); if (ed) return formConta(ed.dataset.ed);
      const a = e.target.closest('[data-arq]'); if (a) arquivar(a.dataset.arq);
    });
  }
  OL.contas = { init, render, formConta, formTransf, excluirTransf };
})(window.OL);
