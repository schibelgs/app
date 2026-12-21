/* =====================================================================
   SCHIBELGS – FINANCEIRO · cartoes.js
   Cartões de crédito: cadastro (fechamento, vencimento, limite), faturas
   montadas a partir das compras (parcelas distribuídas nas faturas) e
   pagamento da fatura. A fatura só fica PAGA quando você confirma o
   pagamento; a data de vencimento passar não muda isso.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $, $$ } = OL;
  const F = OL.fin;
  let selCartao = '', selRef = '';

  const ROT = { 'sem compras': ['sem compras', 'neu'], aberta: ['aberta', 'inf'], fechada: ['fechada · a pagar', 'war'], vencida: ['vencida', 'err'], parcial: ['paga em parte', 'war'], paga: ['paga', 'suc'] };
  /** "paga 14/12/2026", "paga em parte 10/12/2026"… (data do último pagamento) */
  const faturaAgendada = (f) => (f.status === 'paga' || f.status === 'parcial') && F.ultimoPagamento(f) > OL.hoje(); // pagamento com data futura (14/12/2026)
  const textoFatura = (f) => { const ag = faturaAgendada(f), t = ag ? (f.status === 'paga' ? 'agendada' : 'agendada em parte') : (ROT[f.status] || [f.status])[0], d = f.status === 'paga' || f.status === 'parcial' ? F.ultimoPagamento(f) : ''; return t + (d ? ' ' + OL.fmtD(d) : ''); };
  const chipFatura = (f) => { const c = (ROT[f.status] || [0, 'neu'])[1], v = f.status === 'parcial' && f.vencida; return OL.chip(textoFatura(f) + (v ? ' · vencida' : ''), v ? 'err' : faturaAgendada(f) ? 'inf' : c, F.textoPagamentos(f)); };

  function formCartao(id) {
    const c = id ? DB.cartoes.find((x) => x.id === id) : { diaFechamento: '', diaVencimento: '' };
    const d = OL.modal(`<div class="m-h"><h3>${id ? 'Editar cartão' : 'Novo cartão de crédito'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <div class="form-row"><div class="field" style="flex:2"><label for="kNome">Nome do cartão *</label><input id="kNome" maxlength="60" value="${esc(c.nome || '')}" placeholder="ex.: Nubank empresa"></div>
          <div class="field"><label for="kBand">Bandeira</label><input id="kBand" maxlength="30" value="${esc(c.bandeira || '')}"></div></div>
        <div class="form-row"><div class="field"><label for="kFech">Dia do fechamento *</label><input id="kFech" type="number" min="1" max="31" value="${c.diaFechamento || ''}"></div>
          <div class="field"><label for="kVenc">Dia do vencimento *</label><input id="kVenc" type="number" min="1" max="31" value="${c.diaVencimento || ''}"></div>
          <div class="field"><label for="kLim">Limite (R$)</label><input id="kLim" inputmode="decimal" value="${c.limite ? F.numC(c.limite) : ''}"></div></div>
        <div class="field mt-s"><label for="kConta">Conta que costuma pagar a fatura</label><select id="kConta"><option value="">—</option>${OL.lanc.optsContas(c.contaPagamentoId)}</select></div>
        ${id ? '<p class="small muted mt-s">Mudar os dias vale para compras novas. Compras já lançadas continuam na fatura em que estão (o histórico não é reescrito).</p>' : ''}
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="kOk">Salvar</button></div>`, { largura: 's' });
    $('#kOk', d).onclick = async () => {
      const nome = $('#kNome', d).value.trim(), fech = parseInt($('#kFech', d).value, 10), venc = parseInt($('#kVenc', d).value, 10);
      if (!nome) return toast('Informe o nome do cartão.', 'erro');
      if (!(fech >= 1 && fech <= 31) || !(venc >= 1 && venc <= 31)) return toast('Dias de fechamento e vencimento: de 1 a 31.', 'erro');
      if (DB.cartoes.some((x) => F.ativo(x) && x.id !== id && OL.norm(x.nome) === OL.norm(nome))) return toast('Já existe um cartão com esse nome.', 'erro');
      const dados = { nome, bandeira: $('#kBand', d).value.trim(), diaFechamento: fech, diaVencimento: venc, limite: F.centavos($('#kLim', d).value) || 0, contaPagamentoId: $('#kConta', d).value, alteradoEm: OL.agoraISO() };
      if (id) { const antes = JSON.parse(JSON.stringify(c)); Object.assign(c, dados); OL.db.auditar('cartao_editado', nome, antes); }
      else { DB.cartoes.push({ id: OL.uid('ct'), ativo: true, criadoEm: OL.agoraISO(), ...dados }); OL.db.auditar('cartao_criado', `${nome} · fecha dia ${fech}, vence dia ${venc}`); }
      await OL.db.salvar('cartoes', 'auditoria'); d.close(); toast('✓ Cartão salvo.'); OL.app.render();
    };
  }
  async function arquivar(id) {
    const c = DB.cartoes.find((x) => x.id === id); if (!c) return;
    const aberto = F.faturasDoCartao(id).some((f) => f.restante > 0);
    if (!(await confirmar(`<p>${c.ativo === false ? 'Reativar' : 'Desativar'} o cartão <b>${esc(c.nome)}</b>?</p>${c.ativo !== false ? `<p class="small muted">Ele some das opções de novos lançamentos; as faturas e compras continuam guardadas.${aberto ? ' <b>Há fatura com valor em aberto.</b>' : ''}</p>` : ''}`, { titulo: 'Cartão', ok: c.ativo === false ? 'Reativar' : 'Desativar' }))) return;
    const antes = { ...c }; c.ativo = c.ativo === false; c.alteradoEm = OL.agoraISO();
    OL.db.auditar(c.ativo ? 'cartao_reativado' : 'cartao_desativado', c.nome, antes);
    await OL.db.salvar('cartoes', 'auditoria'); OL.app.render();
  }

  /* ---------- pagamento da fatura ---------- */
  function registroFatura(cartaoId, ref) {
    let r = DB.faturas.find((f) => f.cartaoId === cartaoId && f.ref === ref && !f.excluido);
    if (!r) { r = { id: OL.uid('ft'), cartaoId, ref, pagamentos: [], historico: [], criadoEm: OL.agoraISO() }; DB.faturas.push(r); }
    return r;
  }
  function abrirPagamento(cartaoId, ref) {
    const c = F.cartaoPorId(cartaoId), f = F.fatura(cartaoId, ref);
    if (f.restante <= 0) return toast('Esta fatura não tem valor em aberto.', 'info');
    if (!OL.lanc.contasAtivas().length) return toast('Cadastre primeiro a conta que paga a fatura (aba Contas).', 'aviso', 6000);
    const d = OL.modal(`<div class="m-h"><h3>Pagar fatura · ${esc(c.nome)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p>Fatura de <b>${OL.mesNome(ref)}</b> · vence ${OL.fmtD(f.vencimento)} · total ${F.brlC(f.total)} · pago ${F.brlC(f.pago)} · <b>falta ${F.brlC(f.restante)}</b></p>
        <div class="form-row mt-s"><div class="field"><label for="fpValor">Valor pago (R$)</label><input id="fpValor" inputmode="decimal" value="${F.numC(f.restante)}"></div>
          <div class="field"><label for="fpData">Data do pagamento</label><input id="fpData" type="date" value="${OL.hoje()}"></div></div>
        <div class="field"><label for="fpConta">Saiu da conta</label><select id="fpConta">${OL.lanc.optsContas(c.contaPagamentoId)}</select></div>
        <div class="field mt-s"><label for="fpObs">Observação</label><input id="fpObs" maxlength="200"></div>
        <p class="small mt-s" id="fpInfo" role="status"></p>
        <p class="small muted mt-s">Pagamento menor que o total deixa a fatura "paga em parte". A fatura só aparece como paga depois desta confirmação.</p>
        ${OL.boletos && OL.boletos.boletoDaFatura(cartaoId, ref) ? '<h4 class="mt">Códigos para pagar</h4>' + OL.boletos.blocoCodigos(OL.boletos.boletoDaFatura(cartaoId, ref)) : ''}</div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="fpOk">Confirmar pagamento</button></div>`, { largura: OL.boletos && OL.boletos.boletoDaFatura(cartaoId, ref) ? 'm' : 's' });
    if (OL.boletos) OL.boletos.ligarCopiar(d);
    if (OL.boletos) OL.boletos.avisarFutura(d, '#fpData', '#fpOk', '#fpInfo');
    $('#fpOk', d).onclick = async () => { if (await pagar(cartaoId, ref, { valor: F.centavos($('#fpValor', d).value), data: $('#fpData', d).value, contaId: $('#fpConta', d).value, obs: $('#fpObs', d).value.trim() })) d.close(); };
  }
  async function pagar(cartaoId, ref, { valor, data, contaId, obs = '' }) {
    const c = F.cartaoPorId(cartaoId), f = F.fatura(cartaoId, ref);
    if (!(valor > 0)) { toast('Informe o valor.', 'erro'); return false; }
    if (valor > f.restante) { toast(`O valor passa do que falta na fatura (${F.brlC(f.restante)}).`, 'erro', 6000); return false; }
    if (!F.ehData(data)) { toast('Data inválida.', 'erro'); return false; }
    if (!F.contaPorId(contaId)) { toast('Escolha a conta.', 'erro'); return false; }
    const r = registroFatura(cartaoId, ref);
    r.pagamentos.push({ id: OL.uid('pg'), data, valor, contaId, obs, em: OL.agoraISO() });
    (r.historico = r.historico || []).push({ em: OL.agoraISO(), acao: data > OL.hoje() ? 'pagamento agendado' : valor < f.restante ? 'pagamento parcial' : 'pagamento', detalhe: `${F.brlC(valor)} em ${OL.fmtD(data)} · ${OL.lanc.nomeConta(contaId)}${obs ? ' · ' + obs : ''}` });
    OL.db.auditar('fatura_paga', `${c.nome} · ${OL.mesNome(ref)} · ${F.brlC(valor)}${valor < f.restante ? ' (parcial)' : ''} · ${OL.lanc.nomeConta(contaId)}`);
    await OL.db.salvar('faturas', 'auditoria'); toast(data > OL.hoje() ? `✓ Pagamento da fatura agendado para ${OL.fmtD(data)}.` : '✓ Pagamento da fatura registrado.'); OL.app.render();
    return true;
  }
  async function estornarFatura(cartaoId, ref, pagId) {
    const r = DB.faturas.find((f) => f.cartaoId === cartaoId && f.ref === ref && !f.excluido), p = r && r.pagamentos.find((x) => x.id === pagId);
    if (!p || p.estornado) return;
    const motivo = await OL.lanc.pedirTexto('Estornar pagamento da fatura', `<p>Estornar ${F.brlC(p.valor)} pago em ${OL.fmtD(p.data)}? A fatura volta a ficar em aberto e o saldo da conta é corrigido. O registro fica no histórico.</p>`, 'Motivo');
    if (motivo == null) return;
    p.estornado = { em: OL.agoraISO(), motivo };
    r.historico.push({ em: OL.agoraISO(), acao: 'estorno', detalhe: `${F.brlC(p.valor)} de ${OL.fmtD(p.data)}${motivo ? ' · ' + motivo : ''}` });
    OL.db.auditar('fatura_pagamento_estornado', `${F.cartaoPorId(cartaoId).nome} · ${OL.mesNome(ref)} · ${F.brlC(p.valor)} · ${motivo}`);
    await OL.db.salvar('faturas', 'auditoria'); toast('✓ Pagamento estornado.'); OL.app.render();
  }

  /* ---------- tela ---------- */
  function abrir(cartaoId, ref) { selCartao = cartaoId; selRef = ref || ''; OL.app.go('cartoes'); setTimeout(() => { const el = $('#ktFatura'); if (el) el.scrollIntoView({ block: 'start' }); }, 60); }
  /* ---------- temas de cores do gráfico (11/12/2026) ----------
     Baseados no artefato "Gerador de Paleta" do usuário: cor base #1FA67A e as 6 harmonias da roda
     de cores (Análoga, Complementar, Complementar dividida, Tríade, Tétrade, Monocromática), com a
     mesma conta do artefato (sem a variação aleatória). A cor base pode ser trocada.
     Cada tema dá 2 cores: linha cheia (faturas fechadas) = a cor base (na Monocromática, o tom escuro) e tracejada (em andamento e futuras) = a cor que mais contrasta na harmonia.
     As cores são escurecidas só o necessário para ficarem legíveis no fundo branco.
     A escolha fica guardada neste navegador (é só aparência, não é dado financeiro). */
  const CH_TEMA = 'schibelgs_fin_tema_grafico', BASE_PADRAO = '#1FA67A';
  const HARMONIAS = [
    { id: 'analoga', nome: 'Análoga', slots: [[-40, -4, -8], [-20, 0, 4], [0, 0, 0], [20, 0, 6], [40, -4, -4]], usa: [2, 4] },
    { id: 'complementar', nome: 'Complementar', slots: [[0, 0, -22], [0, 0, 0], [0, -24, 30], [180, 0, 0], [180, 0, -20]], usa: [1, 3] },
    { id: 'dividida', nome: 'Compl. dividida', slots: [[0, 0, 0], [150, 0, 0], [210, 0, 0], [0, -26, 32], [0, 0, -24]], usa: [0, 1] },
    { id: 'triade', nome: 'Tríade', slots: [[0, 0, 0], [120, 0, 0], [240, 0, 0], [0, -28, 32], [240, 0, -22]], usa: [0, 2] },
    { id: 'tetrade', nome: 'Tétrade', slots: [[0, 0, 0], [90, 0, 0], [180, 0, 0], [270, 0, 0], [0, -32, 34]], usa: [0, 1] },
    { id: 'mono', nome: 'Monocromática', slots: [[0, 6, -30], [0, 3, -15], [0, 0, 0], [0, -8, 17], [0, -16, 32]], usa: [0, 3] }
  ];
  const lim = (n, a, b) => Math.min(b, Math.max(a, n));
  function hslHex(h, s2, l) {
    h = ((h % 360) + 360) % 360; s2 = lim(s2, 0, 100) / 100; l = lim(l, 0, 100) / 100;
    const a = s2 * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
    return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function hexHsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0, s2 = 0; const l = (mx + mn) / 2;
    if (d) { s2 = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return { h, s: s2 * 100, l: l * 100 };
  }
  function contraste(hex) { // contra o branco
    const n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05);
  }
  function legivel(hex, min) { const c = hexHsl(hex); let l = c.l, h = hex; while (contraste(h) < min && l > 5) { l -= 2; h = hslHex(c.h, c.s, l); } return h; }
  function temaCores(id, base) {
    if (id === 'classico') return { c1: '#6919B2', c2: '#B86E00' };
    const m = HARMONIAS.find((x) => x.id === id) || HARMONIAS[0], b = hexHsl(base);
    const cor = (i) => { const sl = m.slots[i]; return sl[0] === 0 && sl[1] === 0 && sl[2] === 0 ? base.toUpperCase() : hslHex(b.h + sl[0], lim(b.s + sl[1], 0, 100), lim(b.l + sl[2], 12, 92)); };
    return { c1: legivel(cor(m.usa[0]), 3), c2: legivel(cor(m.usa[1]), 3) };
  }
  function temaSalvo() {
    let t = {}; try { t = JSON.parse(localStorage.getItem(CH_TEMA) || '{}') || {}; } catch (e) { t = {}; }
    const base = /^#[0-9A-F]{6}$/i.test(t.base || '') ? t.base.toUpperCase() : BASE_PADRAO;
    const id = t.id === 'classico' || HARMONIAS.some((x) => x.id === t.id) ? t.id : 'analoga';
    return { id, base, ...temaCores(id, base) };
  }
  function guardarTema(mud) { const t = temaSalvo(); try { localStorage.setItem(CH_TEMA, JSON.stringify({ id: mud.id || t.id, base: mud.base || t.base })); } catch (e) { /* sem espaço: fica o padrão */ } }
  function aplicarTema(el, t) { el.style.setProperty('--kt1', t.c1); el.style.setProperty('--kt2', t.c2); el.style.setProperty('--kt1-txt', legivel(t.c1, 4.6)); }
  /* 11/12/2026: os temas ficam escondidos atrás de UM botão (pedido do usuário); ao clicar abre a lista */
  function htmlTemas(t) {
    const op = [{ id: 'classico', nome: 'Clássico' }, ...HARMONIAS], atual = op.find((o) => o.id === t.id) || op[1];
    return `<details class="kt-temas"><summary class="btn btn-o btn-sm" title="Escolher as cores do gráfico"><span aria-hidden="true">🎨</span> Cores: <i style="background:${t.c1}"></i><i style="background:${t.c2}"></i>${esc(atual.nome)} <span class="kt-seta" aria-hidden="true">▾</span></summary>
      <div class="kt-temas-menu" role="group" aria-label="Tema de cores do gráfico">${op.map((o) => { const c = temaCores(o.id, t.base);
        return `<button type="button" class="kt-tema${o.id === t.id ? ' on' : ''}" data-tema="${o.id}" aria-pressed="${o.id === t.id}" title="${c.c1} e ${c.c2}"><i style="background:${c.c1}"></i><i style="background:${c.c2}"></i>${o.nome}${o.id === t.id ? ' <b aria-hidden="true">✓</b>' : ''}</button>`; }).join('')}
        <label class="kt-base" title="Cor base das harmonias (padrão do Gerador de Paleta: ${BASE_PADRAO})">Cor base <input type="color" id="ktBase" value="${t.base.toLowerCase()}" aria-label="Cor base dos temas"></label></div></details>`;
  }


  function render() {
    const el = $('#ktLista'), todos = DB.cartoes.filter(F.ativo).sort((a, b) => (a.ativo === false) - (b.ativo === false) || !!b.prioritario - !!a.prioritario || a.nome.localeCompare(b.nome, 'pt-BR')); // o prioritário vem primeiro (11/12/2026)
    if (!todos.length) { el.innerHTML = OL.vazio('💳', 'Nenhum cartão cadastrado. Clique em "Novo cartão".'); $('#ktDetalhe').innerHTML = ''; return; }
    if (!todos.find((c) => c.id === selCartao)) selCartao = todos[0].id;
    el.innerHTML = `<div class="kt-topo"><div class="kt-grade">${todos.map((c) => {
      const f = F.faturaAtual(c), usado = F.soma(F.faturasDoCartao(c.id).filter((x) => x.restante > 0), (x) => x.restante);
      return `<div class="kt-item"><button type="button" class="kt-card${c.id === selCartao ? ' on' : ''}${c.ativo === false ? ' inativo' : ''}${c.prioritario ? ' prio' : ''}" data-cartao="${c.id}">
        <span class="kt-nome">💳 ${esc(c.nome)}${c.ativo === false ? ' <small>(desativado)</small>' : ''}${c.prioritario ? ' <span class="chip c-war kt-prio-chip">⭐ prioritário</span>' : ''}</span><span class="kt-dias">fecha dia ${c.diaFechamento} · vence dia ${c.diaVencimento}</span>
        <span class="kt-val">${F.brlC(f.restante || f.total)}<small>fatura ${OL.mesLbl(f.ref)} · ${esc(textoFatura(f))}</small></span>
        ${c.limite ? `<span class="kt-lim"><i style="width:${Math.min(100, (100 * usado) / c.limite)}%"></i></span><small class="muted">Em aberto ${F.brlC(usado)} de ${F.brlC(c.limite)} · disponível ${F.brlC(Math.max(0, c.limite - usado))}</small>` : ''}
      </button>${c.ativo === false ? '' : `<button type="button" class="kt-estrela${c.prioritario ? ' on' : ''}" data-prio="${c.id}" aria-pressed="${!!c.prioritario}" title="${c.prioritario ? 'Deixar de ser o cartão prioritário' : 'Tornar este o cartão prioritário (fica em 1º e já vem escolhido nas compras)'}" aria-label="${c.prioritario ? 'Tirar prioridade de ' : 'Tornar prioritário: '}${esc(c.nome)}">${c.prioritario ? '★' : '☆'}</button>`}</div>`;
    }).join('')}</div><div class="card kt-graf" id="ktGraf"></div></div>`;
    aplicarTema(el, temaSalvo());
    grafico();
    detalhe();
  }
  /* gráfico de linha: total de cada fatura do cartão escolhido, para ver se o gasto sobe ou desce (pedido em 11/12/2026).
     Linha cheia = faturas já fechadas. Tracejada = fatura em andamento e as futuras, só com o que já foi comprado (parcelas). */
  function grafico() {
    const el = $('#ktGraf'), c = F.cartaoPorId(selCartao); if (!el || !c) return;
    const hoje = OL.hoje(), lista = F.faturasDoCartao(c.id);
    const tema = temaSalvo(), cab = (sub) => `<div class="card-h"><div><h3>📈 Gasto por fatura · ${esc(c.nome)}</h3><p>${sub}</p></div>${htmlTemas(tema)}</div>`;
    if (!lista.length) { el.innerHTML = cab('Sobe e desce do total de cada fatura') + OL.vazio('📈', 'Nenhuma fatura ainda.'); return; }
    const fechadas = lista.filter((f) => hoje >= f.fechamento);
    let ini = lista[0].ref, fim = lista[lista.length - 1].ref;
    const ult = fechadas.length ? fechadas[fechadas.length - 1].ref : OL.mesMais(lista[0].ref, -1);
    if (ini < OL.mesMais(ult, -11)) ini = OL.mesMais(ult, -11);
    if (fim > OL.mesMais(ult, 6)) fim = OL.mesMais(ult, 6);
    const refs = []; for (let r = ini; r <= fim; r = OL.mesMais(r, 1)) refs.push(r);
    const fats = refs.map((r) => F.fatura(c.id, r));
    const ehFechada = (f) => hoje >= f.fechamento;
    const real = fats.map((f) => (ehFechada(f) ? f.total : null));
    const iUlt = real.reduce((a, v, i) => (v != null ? i : a), -1);
    const prev = fats.map((f, i) => (!ehFechada(f) ? f.total : i === iUlt && fats.slice(i + 1).some((x) => !ehFechada(x)) ? f.total : null));
    // comparação: última fatura fechada × a anterior
    const fec = fats.filter(ehFechada);
    let comp = 'Ainda não há duas faturas fechadas para comparar.';
    if (fec.length >= 2) {
      const a = fec[fec.length - 1], b = fec[fec.length - 2], dif = a.total - b.total;
      const pct = b.total ? Math.round((1000 * dif) / Math.abs(b.total)) / 10 : null;
      comp = dif === 0 ? `Fatura de ${OL.mesNome(a.ref)} igual à de ${OL.mesNome(b.ref)}.`
        : `<b style="color:${dif > 0 ? '#C8261B' : '#1E7B34'}">${dif > 0 ? '▲ subiu' : '▼ desceu'} ${F.brlC(Math.abs(dif))}${pct != null ? ' (' + Math.abs(pct).toLocaleString('pt-BR') + '%)' : ''}</b>: ${OL.mesNome(a.ref)} ${F.brlC(a.total)} × ${OL.mesNome(b.ref)} ${F.brlC(b.total)}`;
    }
    if (fec.length >= 3) comp += ` · média das ${fec.length} fechadas: ${F.brlC(Math.round(F.soma(fec, (f) => f.total) / fec.length))}`;
    el.innerHTML = cab('Total de cada fatura (mês do vencimento): sobe e desce') + '<div id="ktGrafSvg"></div><p class="small mt-s">' + comp + '</p>';
    OL.graf.linhas($('#ktGrafSvg'), { titulo: 'Gasto por fatura', rotulos: refs.map((r) => OL.mesLbl(r)), series: [
      { nome: 'Faturas fechadas', cor: tema.c1, valores: real },
      { nome: 'Em andamento e futuras (só o já comprado, ex.: parcelas)', cor: tema.c2, valores: prev, previsto: true }] });
  }
  function detalhe() {
    const c = F.cartaoPorId(selCartao), el = $('#ktDetalhe');
    if (!c) { el.innerHTML = ''; return; }
    const lista = F.faturasDoCartao(c.id);
    if (!selRef || !lista.find((f) => f.ref === selRef)) selRef = (F.faturaAtual(c) || {}).ref || (lista[0] || {}).ref || '';
    const f = selRef ? F.fatura(c.id, selRef) : null;
    el.innerHTML = `<div class="card mt"><div class="card-h"><div><h3>Faturas · ${esc(c.nome)}</h3><p>Total de cada fatura = soma das compras e parcelas que caem nela</p></div>
        <div class="row">${lista.some(OL.faturaCopia.falta) ? '<button class="btn btn-o btn-sm" data-pdfguardar title="Faturas importadas antes de o sistema guardar cópias: escolha os PDFs delas, pode ser todos de uma vez">📄 Guardar PDFs das faturas</button>' : ''}<button class="btn btn-o btn-sm" data-k="editar">Editar cartão</button><button class="btn btn-o btn-sm" data-k="arquivar">${c.ativo === false ? 'Reativar' : 'Desativar'}</button></div></div>
      <div class="tbl-wrap">${lista.length ? `<table><thead><tr><th>Fatura (mês do vencimento)</th><th>Fecha</th><th>Vence</th><th class="num">Compras</th><th class="num">Total</th><th class="num">Pago</th><th class="num">Em aberto</th><th>Situação</th><th></th></tr></thead><tbody>${lista.slice().reverse().map((x) => `<tr class="${x.ref === selRef ? 'destaque' : ''}"><td data-r="Fatura"><button class="link" data-ref="${x.ref}">${OL.mesNome(x.ref)}</button>${OL.faturaCopia.pdfs(x).length ? ` <button class="link" data-pdffat="${x.ref}|0" title="Abrir o PDF desta fatura" aria-label="Abrir o PDF da fatura de ${OL.mesNome(x.ref)}">📄</button>` : ''}</td><td data-r="Fecha">${OL.fmtD(x.fechamento)}</td><td data-r="Vence">${OL.fmtD(x.vencimento)}</td><td class="num" data-r="Compras">${x.itens.length}</td><td class="num" data-r="Total">${F.brlC(x.total)}</td><td class="num" data-r="Pago">${F.brlC(x.pago)}</td><td class="num" data-r="Em aberto">${F.brlC(x.restante)}</td><td data-r="Situação">${chipFatura(x)}${x.credito ? ` <span class="chip c-inf">crédito ${F.brlC(x.credito)}</span>` : ''}</td><td>${x.restante > 0 ? `<button class="btn btn-p btn-sm" data-pagar="${x.ref}">Pagar</button>` : ''}</td></tr>`).join('')}</tbody></table>` : OL.vazio('🧾', 'Nenhuma compra neste cartão ainda.')}</div></div>
      ${f ? `<div class="card mt" id="ktFatura"><div class="card-h"><div><h3>Fatura de ${OL.mesNome(f.ref)}</h3><p>Fecha ${OL.fmtD(f.fechamento)} · vence ${OL.fmtD(f.vencimento)}</p></div><div class="row">${chipFatura(f)}${OL.faturaCopia.botoes(f)}${f.itens.length && DB.cartoes.some((x) => x.id !== c.id && !x.excluido && x.ativo !== false) ? `<button class="btn btn-o btn-sm" data-mover="${f.ref}" title="Lançou no cartão errado? Passe as compras para o cartão certo">↔ Mover para outro cartão</button>` : ''}${f.itens.some((l) => l.importado && l.importado.arquivo) ? `<button class="btn btn-o btn-sm" data-desfazer="${f.ref}" title="Tira desta fatura tudo o que veio de um PDF (vai para a Lixeira)">↶ Desfazer importação</button>` : ''}${f.restante > 0 ? `<button class="btn btn-p btn-sm" data-pagar="${f.ref}">Pagar fatura (${F.brlC(f.restante)})</button>` : ''}</div></div>
        <div class="tbl-wrap">${f.itens.length ? `<table class="tbl-lanc"><thead><tr><th>Data da compra</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th>Ações</th></tr></thead><tbody>${f.itens.slice().sort((a, b) => (a.dataCompra || a.data) < (b.dataCompra || b.data) ? -1 : 1).map((l) => `<tr><td data-r="Data">${OL.fmtD(l.dataCompra || l.data)}</td><td data-r="Descrição"><b>${esc(OL.lanc.descricaoComParcela(l))}</b>${l.previsto ? ' ' + OL.chip('prevista pela planilha', 'war', 'ainda não apareceu numa fatura em PDF') : ''}${l.favorecido ? `<br><small class="muted">${esc(l.favorecido)}</small>` : ''}</td><td data-r="Categoria">${esc(OL.lanc.nomeCategoria(l.categoriaId))}</td><td class="num" data-r="Valor">${l.tipo === 'receita' ? '− ' : ''}${F.brlC(l.valor)}</td><td class="acoes"><button class="btn btn-o btn-sm" data-ac="editar" data-id="${l.id}">Editar</button> <button class="btn btn-o btn-sm" data-ac="hist" data-id="${l.id}">Histórico</button></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total da fatura</td><td class="num">${F.brlC(f.total)}</td><td></td></tr></tfoot></table>` : OL.vazio('🧾', 'Sem compras nesta fatura.')}</div>
        ${f.registro && f.registro.pagamentos.length ? `<div class="card-b"><h4>Pagamentos desta fatura</h4><div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Conta</th><th class="num">Valor</th><th>Obs.</th><th></th></tr></thead><tbody>${f.registro.pagamentos.map((p) => `<tr class="${p.estornado ? 'estornado' : ''}"><td>${OL.fmtD(p.data)}</td><td>${esc(OL.lanc.nomeConta(p.contaId))}</td><td class="num">${F.brlC(p.valor)}</td><td>${esc(p.obs || '')}${p.estornado ? `<br><small class="txt-err">estornado em ${OL.fmtDH(p.estornado.em)}${p.estornado.motivo ? ': ' + esc(p.estornado.motivo) : ''}</small>` : ''}</td><td>${p.estornado ? '' : `<button class="btn btn-o btn-sm" data-estornar="${p.id}">Estornar</button>`}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      </div>` : ''}`;
  }
  /* ---------- mover compras para outro cartão (11/12/2026) ----------
     Pedido do usuário: poder corrigir quando a fatura foi importada no cartão errado.
     Move as compras marcadas (e as outras parcelas da mesma compra) para o cartão escolhido,
     mantendo o mês da fatura (o mês do vencimento que veio do PDF), a data, o valor e o histórico.
     Os pagamentos já registrados NÃO são movidos: se houver, o sistema avisa. */
  function moverFatura(cid, ref) {
    const c = F.cartaoPorId(cid), f = F.fatura(cid, ref);
    const destinos = DB.cartoes.filter((x) => x.id !== cid && !x.excluido && x.ativo !== false);
    if (!destinos.length) return toast('Cadastre o outro cartão primeiro (botão "+ Novo cartão").', 'aviso', 6000);
    const itens = f.itens.slice().sort((a, b) => ((a.dataCompra || a.data) < (b.dataCompra || b.data) ? -1 : 1));
    const arq = (l) => (l.importado && l.importado.arquivo) || 'digitada à mão';
    const arquivos = [...new Set(itens.map(arq))], misturada = arquivos.length > 1; // compras de mais de um arquivo: nada vem marcado, o usuário escolhe
    const pagos = (f.pagamentos || []).length;
    const d = OL.modal(`<div class="m-h"><h3>↔ Mover compras para outro cartão</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">Fatura de ${OL.mesNome(ref)} do cartão <b>${esc(c.nome)}</b>. As compras marcadas (e as outras parcelas delas) passam para o cartão escolhido, na mesma fatura de ${OL.mesNome(ref)}. Data, valor, categoria e histórico ficam iguais.</p>
        <div class="field mt-s"><label for="mvDest">Passar para o cartão</label><select id="mvDest">${destinos.map((x) => `<option value="${x.id}">${esc(x.nome)} (fecha dia ${x.diaFechamento}, vence dia ${x.diaVencimento})</option>`).join('')}</select></div>
        ${arquivos.length > 1 ? `<div class="row mt-s" style="flex-wrap:wrap;gap:6px"><span class="small"><b>Esta fatura tem compras de ${arquivos.length} origens.</b> Marque só as do arquivo:</span>${arquivos.map((a, i) => `<button type="button" class="btn btn-o btn-sm" data-arq="${i}">${esc(a)}</button>`).join('')}</div>` : ''}
        ${pagos ? `<div class="alert a-war mt-s">Esta fatura tem ${pagos} pagamento(s) registrado(s). Eles ficam no cartão ${esc(c.nome)}: se foram do outro cartão, estorne aqui e registre de novo lá.</div>` : ''}
        <div class="tbl-wrap mt-s"><table class="tbl-lanc"><thead><tr><th><input type="checkbox" id="mvTodos"${misturada ? '' : ' checked'} aria-label="Marcar todas"></th><th>Data</th><th>Descrição</th><th>Arquivo</th><th class="num">Valor</th></tr></thead><tbody>
        ${itens.map((l, i) => `<tr><td><input type="checkbox" data-mv="${i}"${misturada ? '' : ' checked'} aria-label="Mover"></td><td class="nowrap">${OL.fmtD(l.dataCompra || l.data)}</td><td>${esc(OL.lanc.descricaoComParcela(l))}</td><td class="small muted">${esc(arq(l))}</td><td class="num">${l.tipo === 'receita' ? '− ' : ''}${F.brlC(l.valor)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="m-f"><span class="small muted" id="mvRes" style="margin-right:auto"></span><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="mvOk">Mover</button></div>`, { largura: 'm' });
    const caixas = () => [...d.querySelectorAll('[data-mv]')];
    const res = () => { const n = caixas().filter((x) => x.checked).length, v = F.soma(itens.filter((l, i) => caixas()[i].checked), (l) => (l.tipo === 'receita' ? -l.valor : l.valor)); $('#mvRes', d).textContent = `${n} de ${itens.length} · ${F.brlC(v)}`; $('#mvOk', d).disabled = !n; };
    d.addEventListener('change', (e) => { if (e.target.id === 'mvTodos') caixas().forEach((x) => { x.checked = e.target.checked; }); res(); });
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-arq]'); if (!b) return; const a = arquivos[+b.dataset.arq]; caixas().forEach((x, i) => { x.checked = arq(itens[i]) === a; }); res(); });
    res();
    $('#mvOk', d).onclick = async () => {
      const dest = F.cartaoPorId($('#mvDest', d).value), escolhidos = itens.filter((l, i) => caixas()[i].checked);
      if (!dest || !escolhidos.length) return;
      if (!(await OL.confirmar(`Mover ${escolhidos.length} compra(s) da fatura de ${OL.mesNome(ref)} do cartão <b>${esc(c.nome)}</b> para <b>${esc(dest.nome)}</b>? As outras parcelas dessas compras vão junto.`))) return;
      const agora = OL.agoraISO(), ids = new Set();
      for (const l of escolhidos) {
        ids.add(l.id);
        if (l.grupo) for (const x of DB.lancamentos) if (!x.excluido && x.cartaoId === cid && x.grupo === l.grupo) ids.add(x.id);
      }
      let n = 0;
      for (const x of DB.lancamentos) {
        if (!ids.has(x.id)) continue;
        x.cartaoId = dest.id; x.alteradoEm = agora;
        (x.historico = x.historico || []).push({ em: agora, acao: 'editado', detalhe: `movido do cartão ${c.nome} para ${dest.nome}` });
        n++;
      }
      // os finais aprendidos acompanham as compras (para a trava do cartão certo)
      const finaisDe = (cartao) => { const fin = new Set(); for (const l of DB.lancamentos) if (!l.excluido && l.cartaoId === cartao.id) { const m = String(l.observacao || '').match(/^FINAL (\d{4})\b/); if (m) fin.add(m[1]); } return fin; };
      const movidos = new Set(); for (const x of DB.lancamentos) if (ids.has(x.id)) { const m = String(x.observacao || '').match(/^FINAL (\d{4})\b/); if (m) movidos.add(m[1]); }
      const ficam = finaisDe(c); c.finais = (c.finais || []).filter((x) => !movidos.has(x) || ficam.has(x)); c.alteradoEm = agora;
      dest.finais = [...new Set([...(dest.finais || []), ...movidos])]; dest.alteradoEm = agora;
      // o banco (emissor) aprendido por essas faturas também vai junto
      const ef = c.emissorFinais || [];
      if (c.emissor && ef.length && ef.every((x) => movidos.has(x) && !ficam.has(x))) {
        if (!dest.emissor) { dest.emissor = c.emissor; dest.emissorFinais = ef; }
        delete c.emissor; delete c.emissorFinais;
      }
      // códigos de pagamento (boleto/Pix) da fatura vão junto quando a fatura inteira foi movida e não tem pagamento
      const reg = DB.faturas.find((x) => x.cartaoId === cid && x.ref === ref && !x.excluido);
      const restou = DB.lancamentos.some((x) => !x.excluido && x.cartaoId === cid && x.faturaRef === ref);
      if (reg && !restou && !pagos && !DB.faturas.some((x) => x.cartaoId === dest.id && x.ref === ref && !x.excluido)) {
        reg.cartaoId = dest.id; (reg.historico = reg.historico || []).push({ em: agora, acao: 'movida', detalhe: `do cartão ${c.nome} para ${dest.nome}` });
      }
      OL.faturaCopia.mover(cid, dest.id, ref, ids);
      OL.db.auditar('compras_movidas_de_cartao', `${n} lançamento(s) da fatura ${OL.mesLbl(ref)} · de ${c.nome} para ${dest.nome}`);
      F.invalidar && F.invalidar();
      await OL.db.salvar('lancamentos', 'cartoes', 'faturas', 'auditoria');
      d.close(); toast(`✓ ${n} lançamento(s) movido(s) para ${dest.nome}.`, 'ok', 6000);
      abrir(dest.id, ref);
    };
  }

  /* ---------- desfazer importação (11/12/2026) ----------
     Pedido do usuário: corrigir com um clique uma fatura importada errada. Escolhe-se o arquivo (PDF)
     que veio para esta fatura; TUDO o que entrou por ele neste cartão (as compras desta fatura e as
     parcelas futuras previstas por ele) vai para a Lixeira, com o motivo no histórico. Nada é apagado
     de vez: dá para trazer de volta pela Lixeira ou importando o mesmo PDF de novo.
     Não mexe em pagamentos de fatura. Os códigos de boleto/Pix que vieram desse PDF saem da fatura.
     O final e o banco que o cartão aprendeu só por esse PDF também são esquecidos. */
  function desfazerImportacao(cid, ref) {
    const c = F.cartaoPorId(cid), f = F.fatura(cid, ref);
    const arquivos = [...new Set(f.itens.map((l) => l.importado && l.importado.arquivo).filter(Boolean))];
    const doArq = (a) => DB.lancamentos.filter((l) => !l.excluido && l.cartaoId === cid && l.importado && l.importado.arquivo === a);
    const tot = (ls) => F.soma(ls, (l) => (l.tipo === 'receita' ? -l.valor : l.valor));
    const d = OL.modal(`<div class="m-h"><h3>↶ Desfazer importação</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">Escolha o arquivo importado errado no cartão <b>${esc(c.nome)}</b>. Tudo o que entrou por ele neste cartão vai para a <b>Lixeira</b> (as compras desta fatura e as parcelas futuras previstas por ele). Depois é só importar o PDF de novo, no cartão certo.</p>
        <div class="mt-s">${arquivos.map((a, i) => { const ls = doArq(a), aqui = ls.filter((l) => l.faturaRef === ref).length;
          return `<label class="dz-op"><input type="radio" name="dzArq" value="${i}"${arquivos.length === 1 ? ' checked' : ''}> <span><b>${esc(a)}</b><br><small class="muted">${aqui} nesta fatura${ls.length > aqui ? ` + ${ls.length - aqui} parcela(s) em outras faturas` : ''} · ${F.brlC(tot(ls))}</small></span></label>`; }).join('')}</div>
        ${(f.pagamentos || []).length ? `<div class="alert a-war mt-s">Os ${f.pagamentos.length} pagamento(s) desta fatura continuam registrados.</div>` : ''}
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="dzOk">Desfazer</button></div>`, { largura: 'm' });
    const escolhido = () => { const r = d.querySelector('[name="dzArq"]:checked'); return r ? arquivos[+r.value] : ''; };
    $('#dzOk', d).onclick = async () => {
      const a = escolhido(); if (!a) return toast('Escolha o arquivo.', 'erro');
      const ls = doArq(a);
      if (!(await OL.confirmar(`Mandar para a Lixeira os <b>${ls.length}</b> lançamento(s) (${F.brlC(tot(ls))}) que vieram de <b>${esc(a)}</b> no cartão <b>${esc(c.nome)}</b>?<br><small>Dá para trazer de volta pela Lixeira.</small>`, { ok: 'Desfazer', perigo: true }))) return;
      const agora = OL.agoraISO(), finaisIdos = new Set();
      for (const l of ls) {
        const m = String(l.observacao || '').match(/^FINAL (\d{4})\b/); if (m) finaisIdos.add(m[1]);
        l.excluido = true; l.excluidoEm = agora; l.alteradoEm = agora;
        (l.historico = l.historico || []).push({ em: agora, acao: 'excluído', detalhe: `importação desfeita: ${a} (cartão ${c.nome})` });
      }
      // códigos de pagamento que vieram desse PDF
      for (const r of DB.faturas) if (r.cartaoId === cid && !r.excluido && r.boleto && r.boleto.arquivo === a) {
        (r.historico = r.historico || []).push({ em: agora, acao: 'códigos do boleto retirados', detalhe: `importação desfeita: ${a}` }); delete r.boleto;
      }
      OL.faturaCopia.desligar(cid, a); // o botão "Abrir fatura" sai; o arquivo guardado não é apagado
      // o que o cartão aprendeu só por esse PDF
      const ficam = new Set(); for (const l of DB.lancamentos) if (!l.excluido && l.cartaoId === cid) { const m = String(l.observacao || '').match(/^FINAL (\d{4})\b/); if (m) ficam.add(m[1]); }
      if (c.finais) c.finais = c.finais.filter((x) => !finaisIdos.has(x) || ficam.has(x));
      if (c.emissor && (c.emissorFinais || []).length && c.emissorFinais.every((x) => !ficam.has(x))) { delete c.emissor; delete c.emissorFinais; }
      c.alteradoEm = agora;
      OL.db.auditar('importacao_desfeita', `${c.nome} · ${a} · ${ls.length} lançamento(s) para a Lixeira · ${F.brlC(tot(ls))}`);
      F.invalidar && F.invalidar();
      await OL.db.salvar('lancamentos', 'cartoes', 'faturas', 'auditoria');
      d.close(); toast(`✓ Importação desfeita: ${ls.length} lançamento(s) foram para a Lixeira.`, 'ok', 7000);
      abrir(cid, ref);
    };
  }

  /* cartão prioritário (11/12/2026): só um por vez; sobe para o 1º lugar na aba Cartões e
     vem primeiro (já escolhido) no campo "Cartão" das compras. Clicar de novo na estrela tira. */
  async function marcarPrioritario(cid) {
    const c = F.cartaoPorId(cid); if (!c) return;
    const agora = OL.agoraISO(), virar = !c.prioritario;
    for (const x of DB.cartoes) if (x.prioritario && x.id !== cid) { delete x.prioritario; x.alteradoEm = agora; }
    if (virar) c.prioritario = true; else delete c.prioritario;
    c.alteradoEm = agora;
    OL.db.auditar('cartao_prioritario', virar ? `${c.nome} agora é o cartão prioritário` : `${c.nome} deixou de ser o cartão prioritário`);
    await OL.db.salvar('cartoes', 'auditoria');
    if (virar) selCartao = cid;
    render();
    const n = $('#ktLista [data-prio="' + cid + '"]'); if (n) n.focus();
    toast(virar ? `⭐ ${c.nome} é o cartão prioritário.` : `${c.nome} deixou de ser o prioritário.`, 'ok');
  }

  function init() {
    $('#ktNovo').onclick = () => formCartao(null);
    $('#ktLista').addEventListener('click', (e) => {
      const t = e.target.closest('[data-tema]'); if (t) { guardarTema({ id: t.dataset.tema }); render(); const n = $('#ktLista .kt-temas summary'); if (n) n.focus(); return; }
      const pr = e.target.closest('[data-prio]'); if (pr) { marcarPrioritario(pr.dataset.prio); return; }
      const b = e.target.closest('[data-cartao]'); if (b) { selCartao = b.dataset.cartao; selRef = ''; render(); }
    });
    document.addEventListener('click', (e) => { const a = document.querySelector('.kt-temas[open]'); if (a && !a.contains(e.target)) a.open = false; });
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; const a = document.querySelector('.kt-temas[open]'); if (a) { a.open = false; a.querySelector('summary').focus(); } });
    $('#ktLista').addEventListener('change', (e) => { if (e.target.id === 'ktBase') { guardarTema({ base: e.target.value.toUpperCase() }); render(); } });
    $('#ktDetalhe').addEventListener('click', (e) => {
      const t = e.target;
      const pf = t.closest('[data-pdffat]'); if (pf) { const [ref, i] = pf.dataset.pdffat.split('|'); OL.faturaCopia.abrir(selCartao, ref, +i); return; }
      if (t.closest('[data-pdfguardar]')) { OL.docs.anexar(); return; }
      const r = t.closest('[data-ref]'); if (r) { selRef = r.dataset.ref; detalhe(); return; }
      const p = t.closest('[data-pagar]'); if (p) { abrirPagamento(selCartao, p.dataset.pagar); return; }
      const mv = t.closest('[data-mover]'); if (mv) { moverFatura(selCartao, mv.dataset.mover); return; }
      const dz = t.closest('[data-desfazer]'); if (dz) { desfazerImportacao(selCartao, dz.dataset.desfazer); return; }
      const s = t.closest('[data-estornar]'); if (s) { estornarFatura(selCartao, selRef, s.dataset.estornar); return; }
      const k = t.closest('[data-k]'); if (k) { k.dataset.k === 'editar' ? formCartao(selCartao) : arquivar(selCartao); return; }
      const a = t.closest('[data-ac]'); if (a) { const l = DB.lancamentos.find((x) => x.id === a.dataset.id); if (l) (a.dataset.ac === 'editar' ? OL.lanc.abrirForm(l.tipo, 'editar', l) : OL.lanc.abrirHistorico(l.id)); }
    });
  }

  OL.cartoes = { init, render, abrir, moverFatura, desfazerImportacao, pagar, abrirPagamento, estornarFatura, formCartao, chipFatura, textoFatura, faturaAgendada, registroFatura };
})(window.OL);
