/* =====================================================================
   SCHIBELGS – FINANCEIRO · reserva.js  (aba Fundo de reserva, 11/12/2026)
   O fundo de reserva (CDB do Santander) é guardado como uma conta especial
   (reserva: true), por isso já vai junto para a pasta e para o backup.
   Regras confirmadas pelo usuário em 11/12/2026:
   - Rendimento: NÃO usa taxa nem % do CDI. O usuário digita o saldo que aparece
     no app do banco; rendimento = saldo informado − saldo que o sistema tinha
     nesse dia (cálculo em regras.js › movimentos).
   - Aplicar e resgatar são TRANSFERÊNCIAS com a conta do banco: não contam como
     despesa nem como receita.
   - Extra pedido: gráfico de evolução (saldo × total aplicado).
   O fundo não entra no "Saldo nas contas" do Painel nem na aba Contas.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $ } = OL;
  const F = OL.fin;
  const NAVY = '#192F5F', LARANJA = '#FD752D';

  const kpi = (lbl, val, hint, cls = '') => `<div class="kpi ${cls}"><div><div class="lbl">${lbl}</div><div class="val">${val}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div></div>`;
  const contaPadrao = () => { const L = OL.lanc.contasAtivas(); return (L.find((c) => /SANTANDER/i.test(c.nome + ' ' + (c.banco || ''))) || L[0] || {}).id || ''; };
  const desdeIni = (f) => F.movimentos(f.id).filter((m) => m.data >= (f.dataSaldo || '0000-00-00'));
  /** saldo inicial + aplicações − resgates até a data (sem rendimento) */
  const aplicadoAte = (f, ate) => (f.saldoInicial || 0) + F.soma(desdeIni(f).filter((m) => m.origem !== 'rend' && m.data <= ate), (m) => m.valor);

  /* ---------- criar / editar o fundo ---------- */
  function formFundo() {
    const f = F.fundoReserva(), novo = !f;
    const c = f || { nome: 'FUNDO DE RESERVA · CDB SANTANDER', banco: 'SANTANDER', dataSaldo: OL.hoje(), contaOrigemId: contaPadrao() };
    const d = OL.modal(`<div class="m-h"><h3>${novo ? 'Criar o fundo de reserva' : 'Editar o fundo de reserva'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <div class="form-row"><div class="field" style="flex:2"><label for="rvNome">Nome *</label><input id="rvNome" maxlength="60" value="${esc(c.nome || '')}"></div>
          <div class="field"><label for="rvBanco">Banco</label><input id="rvBanco" maxlength="40" value="${esc(c.banco || '')}"></div></div>
        <div class="form-row"><div class="field"><label for="rvSaldo">Saldo do CDB (R$)</label><input id="rvSaldo" inputmode="decimal" value="${c.saldoInicial != null ? F.numC(c.saldoInicial) : ''}" placeholder="0,00"></div>
          <div class="field"><label for="rvData">No começo do dia</label><input id="rvData" type="date" value="${esc(c.dataSaldo || OL.hoje())}"></div></div>
        <div class="field"><label for="rvConta">Conta do banco de onde sai e para onde volta o dinheiro</label><select id="rvConta"><option value="">—</option>${OL.lanc.optsContas(c.contaOrigemId)}</select></div>
        <p class="small muted mt-s">Use o saldo que aparece hoje no app do Santander. Daqui para frente: <b>Aplicar</b> e <b>Resgatar</b> mexem no fundo e na conta do banco, e <b>Informar saldo do banco</b> calcula o rendimento.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="rvOk">Salvar</button></div>`, { largura: 's' });
    setTimeout(() => $('#rvSaldo', d).focus(), 40);
    $('#rvOk', d).onclick = async () => {
      const nome = $('#rvNome', d).value.trim(), dataSaldo = $('#rvData', d).value;
      if (!nome) return toast('Informe o nome.', 'erro');
      if (!F.ehData(dataSaldo)) return toast('Data inválida.', 'erro');
      if (DB.contas.some((x) => F.ativo(x) && x !== f && OL.norm(x.nome) === OL.norm(nome))) return toast('Já existe uma conta com esse nome.', 'erro');
      const dados = { nome, banco: $('#rvBanco', d).value.trim(), saldoInicial: F.centavos($('#rvSaldo', d).value), dataSaldo, contaOrigemId: $('#rvConta', d).value };
      if (f) { const antes = JSON.parse(JSON.stringify(f)); Object.assign(f, dados, { alteradoEm: OL.agoraISO() }); OL.db.auditar('fundo_reserva_editado', nome, antes); }
      else { DB.contas.push({ id: OL.uid('cc'), ativo: true, reserva: true, informes: [], criadoEm: OL.agoraISO(), ...dados }); OL.db.auditar('fundo_reserva_criado', `${nome} · saldo ${F.brlC(dados.saldoInicial)} em ${OL.fmtD(dataSaldo)}`); }
      F.invalidar(); await OL.db.salvar('contas', 'auditoria'); d.close(); toast('✓ Fundo de reserva salvo.'); OL.app.render();
    };
  }

  /* ---------- aplicar / resgatar (transferências) ---------- */
  function mover(aplicar) {
    const f = F.fundoReserva(); if (!f) return;
    if (!OL.lanc.contasAtivas().length) return toast('Cadastre antes a conta do banco (aba Contas).', 'aviso', 5000);
    const cc = f.contaOrigemId && OL.lanc.contasAtivas().some((c) => c.id === f.contaOrigemId) ? f.contaOrigemId : contaPadrao();
    OL.contas.formTransf(null, aplicar
      ? { deId: cc, paraId: f.id, descricao: 'APLICAÇÃO NO FUNDO DE RESERVA', titulo: 'Aplicar no fundo de reserva' }
      : { deId: f.id, paraId: cc, descricao: 'RESGATE DO FUNDO DE RESERVA', titulo: 'Resgatar do fundo de reserva' });
  }

  /* ---------- saldo informado (de onde sai o rendimento) ---------- */
  function informar(id) {
    const f = F.fundoReserva(); if (!f) return;
    const x = id ? (f.informes || []).find((i) => i.id === id) : { data: OL.hoje() };
    const d = OL.modal(`<div class="m-h"><h3>${id ? 'Corrigir saldo informado' : 'Informar saldo do banco'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <div class="form-row"><div class="field"><label for="siValor">Saldo no app do Santander (R$) *</label><input id="siValor" inputmode="decimal" value="${x.valor != null ? F.numC(x.valor) : ''}" placeholder="0,00"></div>
          <div class="field"><label for="siData">Data *</label><input id="siData" type="date" value="${esc(x.data)}" min="${esc(f.dataSaldo || '')}" max="${OL.hoje()}"></div></div>
        <p class="small muted mt-s">Digite sempre o mesmo tipo de saldo (sempre o <b>bruto</b> ou sempre o <b>líquido</b>). O rendimento é a diferença entre esse saldo e o que o sistema tinha nesse dia, já contando as aplicações e resgates do próprio dia.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="siOk">Salvar</button></div>`, { largura: 's' });
    setTimeout(() => $('#siValor', d).focus(), 40);
    $('#siOk', d).onclick = async () => {
      const valor = F.centavos($('#siValor', d).value), data = $('#siData', d).value, agora = OL.agoraISO();
      if (!($('#siValor', d).value.trim()) || !(valor >= 0)) return toast('Informe o saldo.', 'erro');
      if (!F.ehData(data)) return toast('Data inválida.', 'erro');
      if (data < (f.dataSaldo || '')) return toast(`A data precisa ser a partir de ${OL.fmtD(f.dataSaldo)} (início do fundo).`, 'erro');
      if (data > OL.hoje()) return toast('O saldo do banco é de hoje ou de um dia que já passou.', 'erro');
      f.informes = f.informes || [];
      // mesmo dia: corrige o que já existe (fica no histórico dele), não cria dois
      let alvo = x.id ? x : f.informes.find((i) => !i.excluido && i.data === data);
      const resumo = `${F.brlC(valor)} em ${OL.fmtD(data)}`;
      if (alvo) {
        const antes = JSON.parse(JSON.stringify(alvo));
        Object.assign(alvo, { valor, data, alteradoEm: agora });
        (alvo.historico = alvo.historico || []).push({ em: agora, acao: 'alterado', detalhe: `antes ${F.brlC(antes.valor)} em ${OL.fmtD(antes.data)} · agora ${resumo}` });
        OL.db.auditar('fundo_saldo_corrigido', resumo, antes);
      } else {
        alvo = { id: OL.uid('si'), data, valor, criadoEm: agora, historico: [{ em: agora, acao: 'criado', detalhe: resumo }] };
        f.informes.push(alvo);
        OL.db.auditar('fundo_saldo_informado', `${f.nome} · ${resumo}`);
      }
      f.alteradoEm = agora;
      F.invalidar(); await OL.db.salvar('contas', 'auditoria'); d.close();
      const m = F.movimentos(f.id).find((mv) => mv.origem === 'rend' && mv.inf === alvo);
      toast(m ? `✓ Saldo salvo. Rendimento no período: ${F.brlC(m.valor)}.` : '✓ Saldo salvo.', 'ok', 7000);
      OL.app.render();
    };
  }
  async function excluirInforme(id) {
    const f = F.fundoReserva(); const x = f && (f.informes || []).find((i) => i.id === id); if (!x) return;
    if (!(await confirmar(`<p>Excluir o saldo informado de <b>${F.brlC(x.valor)}</b> em ${OL.fmtD(x.data)}?</p><p class="small muted">O rendimento desse período passa para o próximo saldo informado. Fica guardado no histórico.</p>`, { ok: 'Excluir', perigo: true }))) return;
    const agora = OL.agoraISO();
    x.excluido = true; x.excluidoEm = agora; (x.historico = x.historico || []).push({ em: agora, acao: 'excluído' });
    f.alteradoEm = agora;
    OL.db.auditar('fundo_saldo_excluido', `${F.brlC(x.valor)} em ${OL.fmtD(x.data)}`);
    F.invalidar(); await OL.db.salvar('contas', 'auditoria'); toast('✓ Saldo informado excluído.'); OL.app.render();
  }

  /* ---------- tela ---------- */
  function grafico(f, hoje) {
    const ymHoje = hoje.slice(0, 7), ymIni = (f.dataSaldo || hoje).slice(0, 7), meses = [];
    for (let m = ymIni; m <= ymHoje; m = OL.mesMais(m, 1)) meses.push(m);
    const ult = meses.slice(-24);
    const fim = (m) => (m === ymHoje ? hoje : F.fimMes(m));
    const el = $('#rvGraf');
    if (ult.length < 2) { el.innerHTML = OL.vazio('📈', `O gráfico aparece a partir do 2º mês do fundo.<br>Até lá: saldo <b>${F.brlC(F.saldoConta(f.id, hoje))}</b> · aplicado <b>${F.brlC(aplicadoAte(f, hoje))}</b>`); return; }
    OL.graf.linhas(el, { titulo: 'Evolução do fundo de reserva', semZero: true, rotulos: ult.map(OL.mesLbl), series: [
      { nome: 'Saldo do fundo', cor: NAVY, valores: ult.map((m) => F.saldoConta(f.id, fim(m))) },
      { nome: 'Total aplicado (sem rendimento)', cor: LARANJA, valores: ult.map((m) => aplicadoAte(f, fim(m))) }] });
  }
  function render() {
    const f = F.fundoReserva(), hoje = OL.hoje();
    $('#rvBotoes').innerHTML = f
      ? `<button class="btn btn-o" id="rvAplicar" type="button">+ Aplicar</button><button class="btn btn-o" id="rvResgatar" type="button">− Resgatar</button><button class="btn btn-o" id="rvEditar" type="button">Editar</button><button class="btn btn-p" id="rvInformar" type="button">Informar saldo do banco</button>`
      : `<button class="btn btn-p" id="rvCriar" type="button">+ Criar fundo de reserva</button>`;
    const el = $('#rvConteudo');
    if (!f) { el.innerHTML = `<div class="card">${OL.vazio('🏦', 'Nenhum fundo de reserva ainda. Clique em <b>Criar fundo de reserva</b> e informe o saldo do CDB que aparece hoje no app do Santander.')}</div>`; return; }
    const M = desdeIni(f), ateHoje = M.filter((m) => m.data <= hoje);
    const rend = F.soma(ateHoje.filter((m) => m.origem === 'rend'), (m) => m.valor);
    const infs = F.informesAtivos(f), ultInf = infs[infs.length - 1];
    const dias = ultInf ? Math.round((new Date(hoje) - new Date(ultInf.data)) / 864e5) : null;
    const agendado = F.soma(M.filter((m) => m.data > hoje), (m) => m.valor);
    el.innerHTML = `${!ultInf ? `<div class="alert a-inf">Para ver o rendimento, clique em <b>Informar saldo do banco</b> sempre que olhar o app do Santander (por exemplo, uma vez por mês).</div>` : dias > 35 ? `<div class="alert a-war">O último saldo do banco foi informado há ${dias} dias. Informe o saldo de hoje para atualizar o rendimento.</div>` : ''}
      <div class="fin-kpis rv-kpis">
        ${kpi('Saldo do fundo hoje', F.brlC(F.saldoConta(f.id, hoje)), esc(f.nome), 'k-dest')}
        ${kpi('Total aplicado', F.brlC(aplicadoAte(f, hoje)), `saldo de ${OL.fmtD(f.dataSaldo)} + aplicações − resgates`)}
        ${kpi('Rendimento', F.brlC(rend), `desde ${OL.fmtD(f.dataSaldo)}, pelos saldos informados`)}
        ${kpi('Último saldo do banco', ultInf ? F.brlC(ultInf.valor) : '—', ultInf ? `em ${OL.fmtD(ultInf.data)}` : 'ainda não informado')}
      </div>
      <div class="rv-grade mt"><div class="card"><div class="card-h"><div><h3>📈 Evolução do fundo</h3><p>Saldo no fim de cada mês × quanto você colocou. A distância entre as linhas é o rendimento.</p></div></div><div class="card-b" id="rvGraf"></div></div>
      <div class="card"><div class="card-h"><div><h3>Extrato do fundo</h3><p>Desde ${OL.fmtD(f.dataSaldo)} (saldo inicial ${F.brlC(f.saldoInicial || 0)}). Mais recente em cima.${agendado ? ` Agendado: ${F.brlC(agendado)}.` : ''}</p></div></div>
        <div class="tbl-wrap" style="max-height:520px" id="rvExtrato"></div></div></div>`;
    let s = f.saldoInicial || 0;
    const linhas = M.map((m) => { s += m.valor; return { ...m, saldo: s }; }).reverse();
    $('#rvExtrato').innerHTML = linhas.length ? `<table><thead><tr><th>Data</th><th>Descrição</th><th class="num">Aplicação</th><th class="num">Resgate</th><th class="num">Rendimento</th><th class="num">Saldo</th><th></th></tr></thead><tbody>
      ${linhas.map((m) => { const r = m.origem === 'rend';
        return `<tr class="${m.data > hoje ? 'futuro' : ''}"><td class="nowrap" data-r="Data">${OL.fmtD(m.data)}${m.data > hoje ? ' ' + OL.chip('agendado', 'war') : ''}</td><td data-r="Descrição">${esc(m.descricao)}</td>
        <td class="num" data-r="Aplicação">${!r && m.valor > 0 ? F.brlC(m.valor) : ''}</td><td class="num" data-r="Resgate">${!r && m.valor < 0 ? F.brlC(-m.valor) : ''}</td>
        <td class="num" data-r="Rendimento">${r ? `<span class="${m.valor < 0 ? 'neg' : 'pos'}">${F.brlC(m.valor)}</span>` : ''}</td><td class="num" data-r="Saldo"><b>${F.brlC(m.saldo)}</b></td>
        <td class="acoes">${r ? `<button class="btn btn-o btn-sm" data-sied="${m.inf.id}">Corrigir</button> <button class="btn btn-o btn-sm" data-siex="${m.inf.id}">Excluir</button>`
          : `<button class="btn btn-o btn-sm" data-tred="${m.t.id}">Editar</button> <button class="btn btn-o btn-sm" data-trex="${m.t.id}">Excluir</button>`}</td></tr>`; }).join('')}
      </tbody></table>` : OL.vazio('📄', 'Nenhuma aplicação, resgate ou saldo informado ainda.');
    grafico(f, hoje);
  }
  function init() {
    $('#rvBotoes').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      ({ rvCriar: formFundo, rvEditar: formFundo, rvInformar: () => informar(null), rvAplicar: () => mover(true), rvResgatar: () => mover(false) })[b.id]?.();
    });
    $('#rvConteudo').addEventListener('click', (e) => {
      const a = e.target.closest('[data-sied]'); if (a) return informar(a.dataset.sied);
      const b = e.target.closest('[data-siex]'); if (b) return excluirInforme(b.dataset.siex);
      const c = e.target.closest('[data-tred]'); if (c) return OL.contas.formTransf(c.dataset.tred);
      const d = e.target.closest('[data-trex]'); if (d) OL.contas.excluirTransf(d.dataset.trex);
    });
  }
  OL.reserva = { init, render, formFundo, informar };
})(window.OL);
