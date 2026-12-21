/* =====================================================================
   SCHIBELGS – FINANCEIRO · lancamentos.js  (sistema simples, 11/12/2026)
   Despesas e receitas: formulário (Cartão, Pix ou Boleto), listas com
   filtros, histórico, Lixeira, pesquisa e a tela "A pagar e a receber".
   Pix e boleto: a despesa nova fica "a pagar" até clicar em Pagar (14/12/2026); a receita entra na data.
   Cartão: cai na fatura; parcelas vão uma para cada fatura seguinte.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $, $$ } = OL;
  const F = OL.fin;

  /* ---------- nomes e opções ---------- */
  const contasAtivas = () => DB.contas.filter((c) => F.ativo(c) && c.ativo !== false && !c.reserva); // fundo de reserva não paga Pix/boleto
  const cartoesAtivos = () => DB.cartoes.filter((c) => F.ativo(c) && c.ativo !== false).sort((a, b) => !!b.prioritario - !!a.prioritario); // prioritário primeiro (11/12/2026)
  const nomeConta = (id) => (F.contaPorId(id) || {}).nome || '';
  const nomeCartao = (id) => (F.cartaoPorId(id) || {}).nome || '';
  const nomeCategoria = (id) => (F.categoriaPorId(id) || {}).nome || '(sem categoria)';
  const optsContas = (sel) => contasAtivas().map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}</option>`).join('');
  const optsCartoes = (sel) => cartoesAtivos().map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}</option>`).join('');
  // despesa em ordem alfabética (pedido do usuário, 14/12/2026); receita na ordem de cadastro
  const categoriasDe = (tipo) => DB.categorias.filter((c) => F.ativo(c) && c.tipo === tipo).sort((a, b) => (tipo === 'despesa' ? 0 : (a.ordem || 0) - (b.ordem || 0)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const optsCategorias = (tipo, sel, comInativa) => categoriasDe(tipo).filter((c) => c.ativo !== false || c.id === sel || comInativa).map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}${c.ativo === false ? ' (desativada)' : ''}</option>`).join('');
  const descricaoComParcela = (l) => l.descricao + (l.parcelas > 1 ? ` (${l.parcela}/${l.parcelas})` : '');
  function formaTxt(l) {
    if (l.cartaoId) return `💳 ${esc(nomeCartao(l.cartaoId))}${l.faturaRef ? ` <small class="muted">fatura ${OL.mesLbl(l.faturaRef)}</small>` : ''}`;
    return `${l.forma === 'boleto' ? '🧾 Boleto' : '⚡ Pix'}${l.contaId ? ` <small class="muted">${esc(nomeConta(l.contaId))}</small>` : ''}`;
  }
  const natTxt = (n) => (n === 'pessoal' ? OL.chip('pessoal', 'inf') : n === 'empresarial' ? OL.chip('empresarial', 'pri') : '');
  /** etiqueta da data: agendado (Pix/boleto com data futura) ou, no boleto importado, a pagar / vencido / pago */
  function situacao(l, hoje) {
    const ag = F.pagamentoAgendado(l, hoje);
    if (ag) return ' ' + OL.chip('agendado ' + OL.fmtD(ag), 'inf', 'o pagamento está marcado para este dia');
    if (l.quitacao && !l.cartaoId && !F.pagaManual(l)) return ' ' + OL.chip('pago ' + OL.fmtD(l.quitacao.data), 'suc', 'pago adiantado');
    if (F.pagaManual(l)) return ' ' + (l.quitacao ? OL.chip('pago ' + OL.fmtD(l.quitacao.data), 'suc') : l.data < hoje ? OL.chip('vencido', 'err') : OL.chip('a pagar', 'war'));
    if (!l.cartaoId && F.diaNaConta(l) > hoje) return ' ' + OL.chip('agendado', 'inf');
    // despesa por Pix (ou boleto digitado) cuja data chegou: o valor já saiu da conta nesse dia, então aparece como paga (14/12/2026)
    return !l.cartaoId && l.tipo === 'despesa' ? ' ' + OL.chip('pago ' + OL.fmtD(l.data), 'suc', 'saiu da conta nesta data') : '';
  }
  const emAberto = (l, hoje) => !l.cartaoId && (l.quitacao ? l.quitacao.data > hoje : F.pagaManual(l) || F.diaNaConta(l) > hoje);
  const hist = (l, acao, detalhe) => (l.historico = l.historico || []).push({ em: OL.agoraISO(), acao, detalhe: detalhe || '' });

  /* ---------- formulário ---------- */
  function abrirForm(tipo, modo, l0) {
    const rec = tipo === 'receita', ed = modo === 'editar' && l0;
    const grupo = ed && l0.grupo ? DB.lancamentos.filter((x) => F.ativo(x) && x.grupo === l0.grupo) : [];
    const parcelado = grupo.length > 1 || (ed && l0.parcelas > 1);
    const l = ed ? l0 : modo === 'duplicar' && l0 ? { ...l0, id: '', data: OL.hoje(), dataCompra: OL.hoje(), parcela: 1 } : { data: OL.hoje(), forma: rec ? 'pix' : (cartoesAtivos().length ? 'cartao' : 'pix'), natureza: '' };
    let forma = l.cartaoId ? 'cartao' : l.forma || 'pix';
    if (rec && forma === 'cartao' && !ed) forma = 'pix';
    const contaIni = (ed && l.quitacao && l.quitacao.contaId) || l.contaId; // já paga: a conta de onde o dinheiro saiu
    const temEntrou = rec && ed && !l.cartaoId && (l.nota || l.entrouEm);
    const valorIni = ed ? l.valor : modo === 'duplicar' ? (l.valorTotal || l.valor) : '';
    const d = OL.modal(`<div class="m-h"><h3>${ed ? 'Editar' : 'Nova'} ${rec ? 'receita' : 'despesa'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        ${!rec || (ed && l.cartaoId) ? `<div class="field"><label>${rec ? 'Como foi recebido' : 'Forma de pagamento'}</label><div class="seg" id="lfForma">
          ${(rec && !(ed && l.cartaoId) ? ['pix', 'boleto'] : ['cartao', 'pix', 'boleto']).map((f) => `<button type="button" data-forma="${f}" class="${f === forma ? 'on' : ''}"${parcelado ? ' disabled' : ''}>${{ cartao: '💳 Cartão', pix: '⚡ Pix', boleto: '🧾 Boleto' }[f]}</button>`).join('')}</div></div>`
          : `<div class="field"><label>Como foi recebido</label><div class="seg" id="lfForma">${['pix', 'boleto'].map((f) => `<button type="button" data-forma="${f}" class="${f === forma ? 'on' : ''}">${{ pix: '⚡ Pix', boleto: '🧾 Boleto' }[f]}</button>`).join('')}</div></div>`}
        <div class="field mt-s"><label for="lfDesc">Descrição *</label><input id="lfDesc" maxlength="120" value="${esc(l.descricao || '')}" placeholder="${rec ? 'ex.: COMISSÃO HIPOLABOR' : 'ex.: SUPERMERCADO'}"></div>
        <div class="form-row">
          <div class="field"><label for="lfValor">${parcelado ? 'Valor desta parcela (R$) *' : 'Valor (R$) *'}</label><input id="lfValor" inputmode="decimal" value="${valorIni !== '' ? F.numC(valorIni) : ''}"></div>
          <div class="field"><label for="lfData" id="lfDataLbl">Data *</label><input id="lfData" type="date" value="${esc((l.cartaoId ? l.dataCompra : l.data) || OL.hoje())}"${parcelado ? ' disabled' : ''}></div>
        </div>
        ${temEntrou ? `<div class="field"><label for="lfEntrou">Dia em que entrou na conta</label><input id="lfEntrou" type="date" value="${esc(l.entrouEm || '')}"><p class="small muted">O saldo soma neste dia. Em branco, vale a data acima.</p></div>` : ''}
        <div id="lfCartao" class="form-row">
          <div class="field" style="flex:2"><label for="lfCt">Cartão *</label><select id="lfCt"${parcelado ? ' disabled' : ''}>${optsCartoes(l.cartaoId)}</select></div>
          <div class="field"><label for="lfParc">Parcelas</label><input id="lfParc" type="number" min="1" max="48" value="${l.parcelas || 1}"${ed ? ' disabled' : ''}></div>
        </div>
        <div id="lfConta" class="field"><label for="lfCc">${rec ? 'Entrou na conta' : 'Conta do pagamento'} *</label><select id="lfCc"><option value="">— escolha —</option>${optsContas(contaIni || (contasAtivas()[0] || {}).id)}</select></div>
        <p class="small muted" id="lfInfo"></p>
        <div class="form-row mt-s">
          <div class="field"><label for="lfCat">Categoria</label><select id="lfCat"><option value="">— sem categoria —</option>${optsCategorias(tipo, l.categoriaId)}</select></div>
          <div class="field"><label for="lfNat">Pessoal ou empresarial${rec ? '' : ' *'}</label><select id="lfNat"><option value="">— escolha —</option><option value="pessoal"${l.natureza === 'pessoal' ? ' selected' : ''}>Pessoal</option><option value="empresarial"${l.natureza === 'empresarial' ? ' selected' : ''}>Empresarial</option></select></div>
        </div>
        <div class="field"><label for="lfFav">${rec ? 'De quem' : 'Onde / para quem'}</label><input id="lfFav" maxlength="120" value="${esc(l.favorecido || '')}"></div>
        <div class="field mt-s"><label for="lfObs">Observação</label><input id="lfObs" maxlength="300" value="${esc(l.observacao || '')}"></div>
        ${rec && ed && !l.cartaoId ? '<div class="field mt-s" id="lfNota" role="group" aria-label="Nota fiscal"></div>' : ''}
        ${parcelado ? `<label class="small mt-s" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="lfTodas" checked> Aplicar descrição, categoria, pessoal/empresarial e observação a todas as ${grupo.length} parcelas</label><p class="small muted">Compra parcelada: para mudar data, cartão ou número de parcelas, exclua e lance de novo.</p>` : ''}
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="lfOk">Salvar</button></div>`, { largura: 'm' });

    /* nota fiscal da receita (14/12/2026): escolhida aqui, só fica ligada ao clicar em Salvar */
    let nota = null; // { n: nota lida, bytes }
    const cxNota = $('#lfNota', d);
    function desenharNota() {
      if (!cxNota) return;
      const at = nota ? nota.n : l.nota, podeTrocar = !l.nota || l.nota.vinculada || !l.nota.copia || nota;
      const av = nota ? OL.importarNota.diferencas(nota.n, { valor: F.centavos($('#lfValor', d).value), data: $('#lfData', d).value, texto: $('#lfDesc', d).value + ' ' + $('#lfFav', d).value }) : [];
      const rotulo = !at ? 'Importar nota (PDF)' : l.nota && !l.nota.copia && !nota ? 'Guardar PDF da nota' : 'Trocar nota';
      cxNota.innerHTML = `<label>Nota fiscal</label>
        ${at ? `<p class="small">Nota <b>${esc(at.numero)}</b> · ${esc(at.tomador || '')} · emitida em ${OL.fmtD(at.emissao)}${nota ? ` · ${F.brlC(nota.n.valor)}<br><b>Clique em Salvar para vincular.</b>` : ''}</p>` : '<p class="small muted">Nenhuma nota vinculada. O valor e a data da receita não mudam ao vincular.</p>'}
        ${av.length ? `<div class="alert a-war mt-s">Confira antes de salvar: ${av.map(esc).join('; ')}. A receita fica como está.</div>` : ''}
        <div class="row mt-s">${nota || (l.nota && l.nota.copia) ? '<button type="button" class="btn btn-o btn-sm" data-ac="nota" data-nt="ver">📄 Abrir nota</button>' : ''}${podeTrocar ? `<button type="button" class="btn btn-o btn-sm" data-ac="nota" data-nt="por">📄 ${rotulo}</button>` : ''}</div>`;
    }
    if (cxNota) cxNota.onclick = async (e) => {
      const b = e.target.closest('[data-nt]'); if (!b) return;
      if (b.dataset.nt === 'ver') return nota ? OL.notaCopia.mostrar({ titulo: `Nota ${nota.n.numero}`, nome: nota.n.arquivo, bytes: nota.bytes, empilhar: true }) : OL.notaCopia.abrir(l, true);
      const lida = await OL.importarNota.escolherPara(l); if (!lida || !d.open) return;
      nota = lida; desenharNota();
    };

    function atualizar() {
      if (nota) desenharNota();
      $$('#lfForma [data-forma]', d).forEach((b) => b.classList.toggle('on', b.dataset.forma === forma));
      $('#lfCartao', d).style.display = forma === 'cartao' ? '' : 'none';
      $('#lfConta', d).style.display = forma === 'cartao' ? 'none' : '';
      const espera = !rec && (!ed || F.pagaManual(l) || !!l.cartaoId); // Pix/boleto que só conta como pago depois do botão Pagar
      $('#lfDataLbl', d).textContent = forma === 'cartao' ? 'Data da compra *' : espera ? 'Data do vencimento *' : 'Data *';
      const info = $('#lfInfo', d), data = $('#lfData', d).value;
      if (forma === 'cartao') {
        const c = F.cartaoPorId($('#lfCt', d).value), n = Math.max(1, parseInt($('#lfParc', d).value, 10) || 1);
        if (!c) { info.innerHTML = 'Cadastre um cartão na aba <b>Cartões</b>.'; return; }
        if (!F.ehData(data)) { info.textContent = ''; return; }
        const r1 = F.refDaCompra(c, data, 0);
        info.textContent = ed ? `Está na fatura de ${OL.mesNome(l.faturaRef || r1)}.` : `Entra na fatura de ${OL.mesNome(r1)}${n > 1 ? ` e vai até a de ${OL.mesNome(F.refDaCompra(c, data, n - 1))} (${n} parcelas)` : ''}.`;
      } else if (espera) info.textContent = ed && l.quitacao && !l.cartaoId ? `${F.pagamentoAgendado(l) ? 'Pagamento agendado para' : 'Paga em'} ${OL.fmtD(l.quitacao.data)}.` : 'Fica "a pagar" e só sai da conta quando você clicar em Pagar.';
      else if (rec) {
        const dia = ($('#lfEntrou', d) && $('#lfEntrou', d).value) || data, c = F.contaPorId($('#lfCc', d).value);
        info.textContent = !F.ehData(dia) ? '' : dia > OL.hoje() ? 'Data futura: fica em "A pagar e a receber" e só entra na conta nesse dia.'
          : c && c.dataSaldo && dia < c.dataSaldo ? `Não soma no saldo: a conta ${c.nome} começa em ${OL.fmtD(c.dataSaldo)}, e esta data é anterior.` : '';
      } else info.textContent = F.ehData(data) && data > OL.hoje() ? `Data futura: fica agendado em "A pagar e a receber" e só ${rec ? 'entra na' : 'sai da'} conta nesse dia.` : '';
    }
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-forma]'); if (b && !b.disabled) { forma = b.dataset.forma; atualizar(); } });
    d.addEventListener('input', atualizar); d.addEventListener('change', atualizar);
    desenharNota(); atualizar();
    setTimeout(() => $(ed ? '#lfValor' : '#lfDesc', d).focus(), 40);

    $('#lfOk', d).onclick = async () => {
      const v = {
        descricao: $('#lfDesc', d).value.trim(), valor: F.centavos($('#lfValor', d).value), data: $('#lfData', d).value,
        categoriaId: $('#lfCat', d).value, natureza: $('#lfNat', d).value, favorecido: $('#lfFav', d).value.trim(), observacao: $('#lfObs', d).value.trim(),
        cartaoId: $('#lfCt', d).value, parcelas: Math.max(1, Math.min(48, parseInt($('#lfParc', d).value, 10) || 1)), contaId: $('#lfCc', d).value,
        entrouEm: $('#lfEntrou', d) ? $('#lfEntrou', d).value : undefined
      };
      if (!v.descricao) return toast('Informe a descrição.', 'erro');
      if (!(v.valor > 0)) return toast('Informe o valor.', 'erro');
      if (!F.ehData(v.data)) return toast('Data inválida.', 'erro');
      if (v.entrouEm && !F.ehData(v.entrouEm)) return toast('Dia em que entrou na conta: data inválida.', 'erro');
      if (!rec && !v.natureza) return toast('Escolha pessoal ou empresarial.', 'erro');
      if (forma === 'cartao' && !F.cartaoPorId(v.cartaoId)) return toast('Escolha o cartão (cadastre na aba Cartões).', 'erro');
      if (forma !== 'cartao' && !F.contaPorId(v.contaId)) return toast('Escolha a conta (cadastre na aba Contas).', 'erro');
      if (nota) { // primeiro a cópia do PDF: se falhar, nada é alterado
        const ok = $('#lfOk', d); if (ok.disabled) return; ok.disabled = true;
        try { v.nota = await OL.importarNota.notaPara(l0, nota); }
        catch (e) { console.error(e); return toast('Não consegui vincular a nota: ' + OL.importarNota.motivo(e), 'erro', 8000); }
        finally { ok.disabled = false; }
      }
      if (await gravar(tipo, forma, v, ed ? l0 : null, parcelado && $('#lfTodas', d) && $('#lfTodas', d).checked ? grupo : null)) d.close();
    };
  }

  async function gravar(tipo, forma, v, ed, grupo) {
    const agora = OL.agoraISO();
    const comuns = { descricao: v.descricao, categoriaId: v.categoriaId, natureza: v.natureza, favorecido: v.favorecido, observacao: v.observacao };
    if (ed) {
      const antes = JSON.parse(JSON.stringify(ed));
      if (ed.parcelas > 1 || (ed.grupo && grupo)) { // parcela de compra parcelada: muda o valor desta parcela e os textos
        Object.assign(ed, comuns, { valor: v.valor });
        if (grupo) for (const x of grupo) if (x !== ed) { Object.assign(x, comuns); hist(x, 'alterado', 'junto com a parcela ' + ed.parcela); }
      } else if (forma === 'cartao') {
        const c = F.cartaoPorId(v.cartaoId);
        Object.assign(ed, comuns, { valor: v.valor, valorTotal: v.valor, forma: 'cartao', cartaoId: c.id, contaId: '', dataCompra: v.data, data: v.data, faturaRef: ed.importado && ed.cartaoId === c.id && ed.dataCompra === v.data ? ed.faturaRef : F.refDaCompra(c, v.data, 0) });
        delete ed.quitacao; // no cartão, quem é paga é a fatura
      } else {
        if (tipo === 'despesa' && ed.cartaoId) ed.pagarManual = true; // saiu do cartão: espera o botão Pagar, como as novas
        if (ed.quitacao && ed.quitacao.contaId !== v.contaId) ed.quitacao.contaId = v.contaId;
        Object.assign(ed, comuns, { valor: v.valor, valorTotal: v.valor, forma, contaId: v.contaId, cartaoId: '', faturaRef: '', dataCompra: '', data: v.data, parcela: 1, parcelas: 1, grupo: '' });
      }
      const mud = ['descricao', 'valor', 'data', 'forma', 'cartaoId', 'contaId', 'categoriaId', 'natureza', 'favorecido', 'observacao'].filter((k) => antes[k] !== ed[k]);
      if (v.nota) { ed.nota = v.nota; mud.push('nota'); }
      if (v.entrouEm !== undefined && (antes.entrouEm || '') !== v.entrouEm) { ed.entrouEm = v.entrouEm; mud.push('entrouEm'); }
      if (!mud.length) { toast('Nada foi alterado.', 'info'); return true; }
      const copiaDe = (n) => (n && n.copia ? ` (${n.copia.nome})` : '');
      const notaTxt = v.nota ? `nota fiscal ${ed.nota.numero} vinculada${copiaDe(ed.nota)}` + (antes.nota && antes.nota.numero !== ed.nota.numero ? `, no lugar da ${antes.nota.numero}${copiaDe(antes.nota)}` : '') : '';
      hist(ed, 'alterado', mud.map((k) => k === 'valor' ? `valor ${F.brlC(antes.valor)} → ${F.brlC(ed.valor)}` : k === 'nota' ? notaTxt : k === 'entrouEm' ? `entrou na conta em ${OL.fmtD(F.diaNaConta(antes))} → ${OL.fmtD(F.diaNaConta(ed))}` : k).join(', '));
      OL.db.auditar('lancamento_alterado', `${ed.descricao} · ${mud.join(', ')}`, antes);
    } else if (forma === 'cartao') {
      const c = F.cartaoPorId(v.cartaoId), n = v.parcelas, partes = F.dividir(v.valor, n), g = n > 1 ? OL.uid('gp') : '';
      for (let k = 1; k <= n; k++) {
        const l = { id: OL.uid('lc'), tipo, ...comuns, valor: partes[k - 1], valorTotal: v.valor, forma: 'cartao', cartaoId: c.id, contaId: '', dataCompra: v.data, data: F.dataDaParcela(v.data, k),
          faturaRef: F.refDaCompra(c, v.data, k - 1), parcela: k, parcelas: n, grupo: g, historico: [], criadoEm: agora, alteradoEm: agora };
        hist(l, 'criado', n > 1 ? `parcela ${k}/${n} de ${F.brlC(v.valor)}` : '');
        DB.lancamentos.push(l);
      }
      OL.db.auditar('lancamento_criado', `${tipo} · ${v.descricao} · ${F.brlC(v.valor)} · cartão ${c.nome}${n > 1 ? ` em ${n}x` : ''}`);
    } else {
      const l = { id: OL.uid('lc'), tipo, ...comuns, valor: v.valor, valorTotal: v.valor, forma, contaId: v.contaId, cartaoId: '', faturaRef: '', dataCompra: '', data: v.data, parcela: 1, parcelas: 1, grupo: '', historico: [], criadoEm: agora, alteradoEm: agora };
      if (tipo === 'despesa') l.pagarManual = true; // 14/12/2026: só conta como paga (e só sai da conta) depois do botão Pagar
      hist(l, 'criado', '');
      DB.lancamentos.push(l);
      OL.db.auditar('lancamento_criado', `${tipo} · ${v.descricao} · ${F.brlC(v.valor)} · ${F.FORMAS[forma]} · ${nomeConta(v.contaId)}`);
    }
    await OL.db.salvar('lancamentos', 'auditoria');
    toast('✓ Salvo.'); OL.app.render();
    return true;
  }

  async function excluir(id) {
    const l = DB.lancamentos.find((x) => x.id === id); if (!l) return;
    const grupo = l.grupo ? DB.lancamentos.filter((x) => F.ativo(x) && x.grupo === l.grupo) : [l];
    let alvo = [l];
    if (grupo.length > 1) {
      const todas = await escolha(`<p>Excluir <b>${esc(descricaoComParcela(l))}</b>?</p><p class="small muted">É uma compra parcelada (${grupo.length} parcelas). Tudo vai para a Lixeira (aba Backup) e pode voltar.</p>`, 'Só esta parcela', `Todas as ${grupo.length} parcelas`);
      if (todas == null) return;
      if (todas) alvo = grupo;
    } else if (!(await confirmar(`<p>Excluir <b>${esc(l.descricao)}</b> (${F.brlC(l.valor)})?</p><p class="small muted">Vai para a Lixeira (aba Backup) e pode voltar.</p>`, { titulo: 'Excluir', ok: 'Excluir', perigo: true }))) return;
    const agora = OL.agoraISO();
    for (const x of alvo) { x.excluido = true; x.excluidoEm = agora; hist(x, 'excluído', 'foi para a Lixeira'); }
    OL.db.auditar('lancamento_excluido', `${l.descricao} · ${alvo.length} lançamento(s)`);
    await OL.db.salvar('lancamentos', 'auditoria'); toast('✓ Enviado para a Lixeira.'); OL.app.render();
  }
  function escolha(html, a, b) {
    return new Promise((res) => {
      let r = null;
      const d = OL.modal(`<div class="m-h"><h3>Excluir</h3><button class="x" data-fechar aria-label="Fechar">×</button></div><div class="m-b">${html}</div>
        <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-o" id="e1">${esc(a)}</button><button class="btn btn-danger" id="e2">${esc(b)}</button></div>`, { largura: 's', aoFechar: () => res(r), empilhar: true });
      $('#e1', d).onclick = () => { r = false; d.close(); }; $('#e2', d).onclick = () => { r = true; d.close(); };
    });
  }
  function abrirHistorico(id) {
    const l = DB.lancamentos.find((x) => x.id === id); if (!l) return;
    OL.modal(`<div class="m-h"><h3>Histórico · ${esc(descricaoComParcela(l))}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><div class="info-grid"><div><span>Valor</span>${F.brlC(l.valor)}</div><div><span>Data</span>${OL.fmtD(l.data)}</div><div><span>Forma</span>${formaTxt(l)}</div><div><span>Categoria</span>${esc(nomeCategoria(l.categoriaId))}</div></div>
        ${l.observacao ? `<p class="small mt-s">${esc(l.observacao)}</p>` : ''}
        <div class="tbl-wrap mt-s"><table><thead><tr><th>Quando</th><th>O quê</th><th>Detalhe</th></tr></thead><tbody>${(l.historico || []).slice().reverse().map((h) => `<tr><td class="nowrap">${OL.fmtDH(h.em)}</td><td>${esc(h.acao)}</td><td>${esc(h.detalhe || '')}</td></tr>`).join('') || '<tr><td colspan="3">Sem registros.</td></tr>'}</tbody></table></div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 'm' });
  }
  /** pede um texto (ex.: motivo do estorno). Devolve null se cancelar. */
  function pedirTexto(titulo, html, rotulo) {
    return new Promise((res) => {
      let r = null;
      const d = OL.modal(`<div class="m-h"><h3>${esc(titulo)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div><div class="m-b">${html}<div class="field mt-s"><label for="ptT">${esc(rotulo)}</label><input id="ptT" maxlength="200"></div></div>
        <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="ptOk">Confirmar</button></div>`, { largura: 's', aoFechar: () => res(r), empilhar: true });
      $('#ptOk', d).onclick = () => { r = $('#ptT', d).value.trim(); d.close(); };
    });
  }

  /* ---------- listas de despesas e receitas ---------- */
  const FILTRO = { despesa: { mes: OL.hoje().slice(0, 7) }, receita: { mes: OL.hoje().slice(0, 7) } };
  /** escolhe o mês mostrado na lista ('' = todos), sem os outros filtros */
  const verMes = (tipo, mes) => { FILTRO[tipo] = { mes }; };
  function filtrosHTML(tipo) {
    const f = FILTRO[tipo], rec = tipo === 'receita';
    return `<input type="search" data-f="busca" placeholder="🔎 Descrição ou onde" value="${esc(f.busca || '')}">
      <input type="month" data-f="mes" value="${esc(f.mes || '')}" title="Mês (em branco = todos)">
      <select data-f="forma"><option value="">Forma: todas</option>${(rec ? ['pix', 'boleto'] : ['cartao', 'pix', 'boleto']).map((x) => `<option value="${x}"${f.forma === x ? ' selected' : ''}>${F.FORMAS[x]}</option>`).join('')}</select>
      <select data-f="cat"><option value="">Categoria: todas</option>${optsCategorias(tipo, f.cat, true)}<option value="-"${f.cat === '-' ? ' selected' : ''}>(sem categoria)</option></select>
      <select data-f="nat"><option value="">Pessoal e empresarial</option><option value="pessoal"${f.nat === 'pessoal' ? ' selected' : ''}>Só pessoal</option><option value="empresarial"${f.nat === 'empresarial' ? ' selected' : ''}>Só empresarial</option></select>`;
  }
  /** o que a busca lê em cada lançamento: descrição, onde, observação e valor */
  const textoBusca = (l) => [l.descricao, l.favorecido, l.observacao, F.numC(l.valor)].join(' ');
  function filtrar(tipo, f) {
    const todos = DB.lancamentos.filter((l) => F.ativo(l) && (tipo === 'receita' ? l.tipo === 'receita' && !l.cartaoId : l.tipo === 'despesa' || !!l.cartaoId));
    const L = todos.filter((l) => {
      if (f.mes && String(F.dataComp(l)).slice(0, 7) !== f.mes) return false;
      if (f.forma && (l.cartaoId ? 'cartao' : l.forma || 'pix') !== f.forma) return false;
      if (f.cat && (f.cat === '-' ? !!l.categoriaId : l.categoriaId !== f.cat)) return false;
      if (f.nat && l.natureza !== f.nat) return false;
      return true;
    });
    return BUSCA.registros(L, f.busca, textoBusca, { campo: document.querySelector(`#filtros-${tipo} [data-f="busca"]`), base: todos }).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : (b.criadoEm || '').localeCompare(a.criadoEm || '')));
  }
  /** compras no cartão viram uma linha por fatura (o detalhe fica na aba Cartões) */
  function agruparFaturas(L) {
    const grupos = new Map(), linhas = [];
    for (const l of L) {
      if (!(l.cartaoId && l.faturaRef && F.cartaoPorId(l.cartaoId))) { linhas.push(l); continue; }
      const k = l.cartaoId + '|' + l.faturaRef;
      let g = grupos.get(k);
      if (!g) { g = { grupo: true, cartao: F.cartaoPorId(l.cartaoId), ref: l.faturaRef, itens: [], data: F.dataComp(l) }; grupos.set(k, g); linhas.push(g); }
      g.itens.push(l);
    }
    return linhas.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  }
  function linhaFatura(g, val, hoje) {
    const tot = F.soma(g.itens, val), f = F.fatura(g.cartao.id, g.ref, hoje);
    const nats = [...new Set(g.itens.map((l) => l.natureza || ''))];
    const sit = { paga: OL.cartoes.chipFatura(f), parcial: OL.cartoes.chipFatura(f), vencida: OL.chip('vencida', 'err'), fechada: OL.chip('a pagar', 'war'), aberta: OL.chip('em aberto', 'inf', 'a fatura ainda não fechou') }[f.status] || '';
    return `<tr><td class="nowrap" data-r="Data">${OL.fmtD(g.data)} ${sit}</td>
      <td data-r="Descrição"><b>CARTÃO DE CRÉDITO · ${esc(g.cartao.nome)}</b><br><small class="muted">fatura ${OL.mesNome(g.ref)} · ${g.itens.length} compra(s)</small></td>
      <td data-r="Categoria">${g.itens.length > 1 && new Set(g.itens.map((l) => l.categoriaId || '')).size > 1 ? 'várias' : esc(nomeCategoria(g.itens[0].categoriaId))}</td><td data-r="Forma">${formaTxt(g.itens[0])}</td>
      <td data-r="Natureza">${nats.length === 1 ? natTxt(nats[0]) : '<span class="small muted">pessoal e empresarial</span>'}</td>
      <td class="num" data-r="Valor">${F.brlC(tot)}</td>
      <td class="acoes">${OL.faturaCopia.pdfs(f).length ? `<button class="btn btn-o btn-sm" data-ac="fatpdf" data-c="${g.cartao.id}" data-ref="${g.ref}" title="Abre o PDF da fatura">📄 Abrir fatura</button> ` : ''}<button class="btn btn-o btn-sm" data-ac="fatura" data-c="${g.cartao.id}" data-ref="${g.ref}" title="Abre a fatura na aba Cartões, com todas as compras">Ver compras</button></td></tr>`;
  }
  function render(tipo) {
    const fl = $('#filtros-' + tipo);
    if (!fl.dataset.ok) {
      fl.dataset.ok = '1';
      fl.addEventListener('input', (e) => { const x = e.target.closest('[data-f]'); if (!x) return; FILTRO[tipo][x.dataset.f] = x.value; desenhar(tipo); });
      ligarAcoes($('#lista-' + tipo));
    }
    fl.innerHTML = filtrosHTML(tipo);
    desenhar(tipo);
  }
  function desenhar(tipo) {
    const L = filtrar(tipo, FILTRO[tipo]), rec = tipo === 'receita', hoje = OL.hoje();
    const val = (l) => (l.tipo === 'receita' && l.cartaoId ? -l.valor : l.valor);
    const porForma = (fm) => F.soma(L.filter((l) => (l.cartaoId ? 'cartao' : l.forma || 'pix') === fm), val);
    $('#resumo-' + tipo).innerHTML = `<div><span>Total ${FILTRO[tipo].mes ? OL.mesNome(FILTRO[tipo].mes) : '(todos os meses)'}</span><b>${F.brlC(F.soma(L, val))}</b></div>`
      + (rec ? '' : `<div><span>💳 Cartão</span>${F.brlC(porForma('cartao'))}</div>`)
      + `<div><span>⚡ Pix</span>${F.brlC(porForma('pix'))}</div><div><span>🧾 Boleto</span>${F.brlC(porForma('boleto'))}</div>`
      + `<div class="${L.some((l) => emAberto(l, hoje)) ? 'alerta' : ''}"><span>A pagar / agendado</span>${F.brlC(F.soma(L.filter((l) => emAberto(l, hoje)), val))}</div>`;
    const linhas = rec ? L : agruparFaturas(L);
    $('#lista-' + tipo).innerHTML = L.length ? `<table class="tbl-lanc"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Forma</th><th>Natureza</th><th class="num">Valor</th><th>Ações</th></tr></thead><tbody>
      ${linhas.map((l) => l.grupo ? linhaFatura(l, val, hoje) : `<tr><td class="nowrap" data-r="Data"><span>${OL.fmtD(l.data)}${situacao(l, hoje)}${F.diaNaConta(l) !== l.data ? `<br><small class="muted" title="dia em que somou no saldo da conta">${F.diaNaConta(l) > hoje ? 'entra' : 'entrou'} em ${OL.fmtD(F.diaNaConta(l))}</small>` : ''}</span></td>
        <td data-r="Descrição"><b>${esc(descricaoComParcela(l))}</b>${l.favorecido ? `<br><small class="muted">${esc(l.favorecido)}</small>` : ''}${l.auto ? ' ' + OL.chip('automático', 'inf', 'comissão lançada pelo Início') : ''}${l.importado ? ' ' + OL.chip('fatura', 'neu', 'importado da fatura') : ''}${l.nota ? ' ' + OL.chip('nota ' + l.nota.numero, 'neu', l.nota.vinculada ? 'nota fiscal vinculada a esta receita' : 'importado da nota fiscal de comissão') : ''}</td>
        <td data-r="Categoria">${esc(nomeCategoria(l.categoriaId))}</td><td data-r="Forma">${formaTxt(l)}</td><td data-r="Natureza">${natTxt(l.natureza)}</td>
        <td class="num" data-r="Valor">${l.tipo === 'receita' && l.cartaoId ? '− ' : ''}${F.brlC(l.valor)}</td>
        <td class="acoes">${l.tipo === 'despesa' && !l.quitacao && emAberto(l, hoje) ? `<button class="btn btn-p btn-sm" data-ac="pagar" data-id="${l.id}" title="Registrar o pagamento">Pagar</button> ` : ''}${l.nota ? `<button class="btn btn-o btn-sm" data-ac="nota" data-id="${l.id}" title="${l.nota.copia ? 'Abre a cópia da nota fiscal' : 'Esta nota foi importada antes de o sistema guardar cópias: escolha o PDF dela'}">${l.nota.copia ? '📄 Abrir nota' : '📄 Guardar PDF da nota'}</button> ` : ''}${l.quitacao && !l.boleto ? `<button class="btn btn-o btn-sm" data-ac="despag" data-id="${l.id}" title="${F.pagamentoAgendado(l, hoje) ? 'Volta para a pagar' : 'O valor volta para a conta'}">${F.pagamentoAgendado(l, hoje) ? 'Cancelar agendamento' : 'Desfazer pagamento'}</button> ` : ''}${OL.docs.botaoBoleto(l)}${l.boleto ? `<button class="btn btn-o btn-sm" data-ac="cod" data-id="${l.id}" title="Código de barras, linha digitável e Pix">Códigos</button> ` : ''}<button class="btn btn-o btn-sm" data-ac="editar" data-id="${l.id}">Editar</button> <button class="btn btn-o btn-sm" data-ac="duplicar" data-id="${l.id}" title="Lançar outro igual">Duplicar</button> <button class="btn btn-o btn-sm" data-ac="hist" data-id="${l.id}">Histórico</button> <button class="btn btn-o btn-sm" data-ac="excluir" data-id="${l.id}">Excluir</button></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="5">${linhas.length} linha(s)${linhas.length !== L.length ? ` · ${L.length} lançamento(s)` : ''}</td><td class="num">${F.brlC(F.soma(L, val))}</td><td></td></tr></tfoot></table>`
      : OL.vazio(rec ? '💰' : '🧾', 'Nenhum lançamento com esses filtros.');
  }
  function ligarAcoes(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ac]'); if (!b) return;
      if (b.dataset.ac === 'fatpdf') return OL.faturaCopia.abrir(b.dataset.c, b.dataset.ref, 0);
      if (b.dataset.ac === 'fatura') return OL.cartoes.abrir(b.dataset.c, b.dataset.ref);
      const l = DB.lancamentos.find((x) => x.id === b.dataset.id); if (!l) return;
      ({ editar: () => abrirForm(l.tipo, 'editar', l), duplicar: () => abrirForm(l.tipo, 'duplicar', l), hist: () => abrirHistorico(l.id), excluir: () => excluir(l.id), cod: () => OL.boletos.codigos(l.id), despag: () => OL.boletos.desfazer(l), nota: () => OL.notaCopia.abrir(l), pagar: () => OL.boletos.pagar(l.id) })[b.dataset.ac]();
    });
  }

  /* ---------- a pagar e a receber ---------- */
  function renderPagarReceber() {
    const hoje = OL.hoje(), L = F.aPagarReceber(hoje), fim = F.fimMes(hoje.slice(0, 7));
    const pagar = L.filter((a) => a.tipo === 'despesa'), receber = L.filter((a) => a.tipo === 'receita'), venc = L.filter((a) => a.vencido);
    $('#prResumo').innerHTML = `<div><span>A pagar até ${OL.fmtD(fim)}</span><b>${F.brlC(F.soma(pagar.filter((a) => a.vencimento <= fim), (a) => a.valor))}</b></div>
      <div><span>A receber até ${OL.fmtD(fim)}</span>${F.brlC(F.soma(receber.filter((a) => a.vencimento <= fim), (a) => a.valor))}</div>
      <div><span>Total a pagar (todas as datas)</span>${F.brlC(F.soma(pagar, (a) => a.valor))}</div>
      <div class="${venc.length ? 'alerta' : ''}"><span>Vencidos</span>${venc.length ? `${venc.length} · ${F.brlC(F.soma(venc, (a) => a.valor))}` : 'nenhum'}</div>`;
    $('#prLista').innerHTML = tabelaAbertos(L, hoje) || OL.vazio('✅', 'Nada a pagar ou a receber.');
  }
  function tabelaAbertos(L, hoje) {
    if (!L.length) return '';
    return `<table><thead><tr><th>Data</th><th>Descrição</th><th>Tipo</th><th class="num">Valor</th><th></th></tr></thead><tbody>${L.map((a) => `<tr>
      <td class="nowrap" data-r="Data">${OL.fmtD(a.vencimento)} ${a.vencido ? OL.chip(a.origem === 'fatura' ? 'vencida' : 'vencido', 'err') : ''}</td>
      <td data-r="Descrição">${esc(a.origem === 'fatura' ? a.descricao : descricaoComParcela(a.l))}${a.programado ? ` <small class="muted">(vence ${OL.fmtD(a.l ? a.l.data : a.f.vencimento)})</small>` : a.origem === 'fatura' ? ` <small class="muted">(${a.f.status === 'aberta' ? 'fatura ainda aberta' : 'fatura fechada'})</small>` : ''}</td>
      <td data-r="Tipo">${a.programado ? OL.chip('pagamento agendado', 'inf') : a.origem === 'fatura' ? OL.chip('fatura do cartão', 'pri') : a.origem === 'boleto' ? OL.chip((a.l.forma === 'boleto' ? 'boleto' : 'Pix') + ' a pagar', 'war') : a.tipo === 'receita' ? OL.chip('a receber · ' + (a.l.forma === 'boleto' ? 'boleto' : 'Pix'), 'suc') : OL.chip('agendado · ' + (a.l.forma === 'boleto' ? 'boleto' : 'Pix'), 'inf')}</td>
      <td class="num" data-r="Valor">${F.brlC(a.valor)}</td>
      <td class="acoes">${a.programado ? (a.l ? `<button class="btn btn-o btn-sm" data-cancag="${a.l.id}">Cancelar agendamento</button> <button class="btn btn-o btn-sm" data-ac="editar" data-id="${a.l.id}">Editar</button>` : `<button class="btn btn-o btn-sm" data-verfat="${a.cartao.id}|${a.f.ref}">Ver</button>`) : a.origem === 'fatura' ? `<button class="btn btn-p btn-sm" data-fat="${a.cartao.id}|${a.f.ref}">Pagar fatura</button> <button class="btn btn-o btn-sm" data-verfat="${a.cartao.id}|${a.f.ref}">Ver</button>${OL.boletos && OL.boletos.boletoDaFatura(a.cartao.id, a.f.ref) ? ` <button class="btn btn-o btn-sm" data-codfat="${a.cartao.id}|${a.f.ref}">Códigos</button>` : ''}` : a.origem === 'boleto' ? `<button class="btn btn-p btn-sm" data-pagbol="${a.l.id}">Pagar</button> ${a.l.boleto ? `<button class="btn btn-o btn-sm" data-cod="${a.l.id}">Códigos</button> ` : ''}${OL.docs.botaoBoleto(a.l)}<button class="btn btn-o btn-sm" data-ac="editar" data-id="${a.l.id}">Editar</button>` : `${a.tipo === 'despesa' ? `<button class="btn btn-p btn-sm" data-pagbol="${a.l.id}" title="Pagar antes da data">Pagar</button> ` : ''}<button class="btn btn-o btn-sm" data-ac="editar" data-id="${a.l.id}">Editar</button>`}</td></tr>`).join('')}</tbody></table>`;
  }
  function cliqueAbertos(e) {
    const f = e.target.closest('[data-fat]'); if (f) { const [c, r] = f.dataset.fat.split('|'); return OL.cartoes.abrirPagamento(c, r); }
    const cf = e.target.closest('[data-codfat]'); if (cf) { const [c, r] = cf.dataset.codfat.split('|'); return OL.boletos.codigosFatura(c, r); }
    const ca = e.target.closest('[data-cancag]'); if (ca) return OL.boletos.desfazer(DB.lancamentos.find((x) => x.id === ca.dataset.cancag));
    const pb = e.target.closest('[data-pagbol]'); if (pb) return OL.boletos.pagar(pb.dataset.pagbol);
    const cb = e.target.closest('[data-cod]'); if (cb) return OL.boletos.codigos(cb.dataset.cod);
    const v = e.target.closest('[data-verfat]'); if (v) { const [c, r] = v.dataset.verfat.split('|'); return OL.cartoes.abrir(c, r); }
    const b = e.target.closest('[data-ac="editar"]'); if (b) { const l = DB.lancamentos.find((x) => x.id === b.dataset.id); if (l) abrirForm(l.tipo, 'editar', l); }
  }

  /* ---------- pesquisa no topo ---------- */
  function ligarBusca() {
    const inp = $('#busca'), box = $('#buscaRes');
    const fechar = () => box.classList.add('hidden');
    inp.addEventListener('input', () => {
      const q = OL.norm(inp.value);
      if (q.length < 2) return fechar();
      const achados = BUSCA.registros(DB.lancamentos.filter((l) => F.ativo(l)), inp.value, textoBusca);
      const L = [...achados].sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12);
      box.innerHTML = L.length ? (achados.aprox ? '<div class="muted pad">Os mais parecidos:</div>' : '') + L.map((l) => `<button type="button" data-id="${l.id}"><b>${esc(descricaoComParcela(l))}</b><span>${OL.fmtD(l.data)} · ${l.tipo === 'receita' ? 'receita' : 'despesa'} · ${F.brlC(l.valor)}</span></button>`).join('') : '<div class="muted pad">Nada encontrado.</div>';
      box.classList.remove('hidden');
    });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (!b) return; const l = DB.lancamentos.find((x) => x.id === b.dataset.id); fechar(); inp.value = ''; if (l) abrirForm(l.tipo, 'editar', l); });
    document.addEventListener('click', (e) => { if (!e.target.closest('.busca')) fechar(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { inp.value = ''; fechar(); inp.blur(); } });
  }
  const rapido = () => abrirForm('despesa');

  function init() {
    $('#prLista').addEventListener('click', cliqueAbertos);
  }

  OL.lanc = { init, verMes, abrirForm, excluir, abrirHistorico, pedirTexto, render, renderPagarReceber, tabelaAbertos, cliqueAbertos, ligarBusca, rapido,
    contasAtivas, cartoesAtivos, nomeConta, nomeCartao, nomeCategoria, optsContas, optsCartoes, optsCategorias, categoriasDe, descricaoComParcela, formaTxt, hist };
})(window.OL);
