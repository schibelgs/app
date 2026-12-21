/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · app.js
   Inicialização, navegação, tela de Comissões, tela de Regras,
   migração dos dados do sistema antigo (olimed_v1), PIN de acesso,
   trava de aba e publicação de indicadores para a capa (inicio.html).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, r2, toast, confirmar, $, $$, chip, vazio, normNF } = OL;

  const PAGINAS = { painel: 'Painel', produtos: 'Produtos', notas: 'Notas Fiscais', comissoes: 'Comissões', relatorio: 'Relatório Olimed', clientes: 'Clientes', relatorios: 'Relatórios', backup: 'Backup', config: 'Regras' };
  let atual = 'painel';

  function go(p) {
    if (!PAGINAS[p]) p = 'painel';
    atual = p;
    $$('#nav [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    $$('.page').forEach((s) => s.classList.toggle('hidden', s.id !== 'p-' + p));
    $('#crumb').textContent = PAGINAS[p];
    document.title = `Olimed · ${PAGINAS[p]}`;
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    document.body.classList.remove('menu-aberto');
    renderPagina(p);
    window.scrollTo(0, 0);
  }
  function renderPagina(p) {
    try {
      ({ painel: () => OL.dash.render(), produtos: () => OL.prod.render(), notas: () => OL.notas.render(), comissoes: renderComissoes, relatorio: () => OL.rel.render(), clientes: () => OL.cli.render(), relatorios: () => OL.relat.render(), backup: () => OL.io.render(), config: renderConfig })[p]();
    } catch (e) { console.error(e); toast('Erro ao exibir a tela: ' + e.message, 'erro', 8000); }
  }
  function render() { renderPagina(atual); publicarIndicadores(); badges(); }

  function badges() {
    const semPct = DB.notas.filter((n) => !OL.com.calcNota(n).completa).length;
    const b = $('#bNotas'); if (b) { b.textContent = semPct || ''; b.classList.toggle('hidden', !semPct); }
    const cad = new Set(DB.notas.map((n) => normNF(n.numero)));
    const div = DB.relatorios.reduce((s, r) => s + r.linhas.filter((l) => { const st = OL.rel.classificar(l, r).status; return st !== 'Conferido' && st !== 'Comissão ainda não disponibilizada'; }).length, 0);
    const c = $('#bRel'); if (c) { c.textContent = div || ''; c.classList.toggle('hidden', !div); }
    void cad;
  }

  /* ===================== TELA COMISSÕES ===================== */
  let fCom = { q: '', sit: '' };
  function renderComissoes() {
    const cfg = DB.config;
    $('#comRegra').innerHTML = `<div class="info-grid">
      <div><span>Faixas permitidas</span>${cfg.faixasPermitidas.map((f) => f + '%').join(' · ')} <small>(4% excluída)</small></div>
      <div><span>Faixa do item</span>pelo preço praticado × tabela vigente na emissão; abaixo da tabela = ${cfg.faixaAbaixoTabela}%</div>
      <div class="${cfg.faixaSemPercentual != null ? 'alerta' : ''}"><span>Item sem percentual</span>${cfg.faixaSemPercentual != null ? `estimado a ${cfg.faixaSemPercentual}% até ser ajustado ${chip('estimativa', 'war')}` : 'fica fora do cálculo'}</div>
      <div><span>Base de cálculo</span>produtos${cfg.base.deduzirDesconto ? ' − descontos' : ''}${['frete', 'seguro', 'outras', 'ipi', 'st'].filter((k) => cfg.base[k]).map((k) => ' + ' + k).join('')}</div>
      <div class="${cfg.regraConfirmada ? '' : 'alerta'}"><span>Rateio em recebimento parcial</span>${cfg.rateio === 'quitacao' ? 'só na quitação da parcela' : 'proporcional ao valor recebido'} ${cfg.regraConfirmada ? chip('confirmada', 'suc') : chip('a confirmar com a Olimed', 'war')}</div>
    </div>`;
    const todas = DB.notas.map((n) => ({ n, R: OL.com.resumoNota(n) }));
    const L = BUSCA.registros(todas.filter(({ R }) => !fCom.sit || R.situacaoCom === fCom.sit), fCom.q, ({ n }) => n.numero + ' ' + n.cliente.nome, { campo: 'comBusca', base: todas })
      .sort((a, b) => b.n.emissao.localeCompare(a.n.emissao));
    const el = $('#comLista');
    if (!DB.notas.length) { el.innerHTML = vazio('🧮', 'Importe notas fiscais para acompanhar as comissões.'); return; }
    const T = (k) => r2(L.reduce((s, x) => s + (x.R[k] || 0), 0));
    el.innerHTML = `<table><thead><tr><th>NF</th><th>Cliente</th><th class="num">Valor original</th><th class="num">Recebido</th><th class="num">Base cálculo</th><th class="num">% efetivo</th><th class="num">Com. estimada</th><th class="num">Com. calculada</th><th class="num">Com. reconhecida</th><th class="num">Com. paga</th><th class="num">Saldo pendente</th><th>Situação</th><th></th></tr></thead><tbody>
      ${L.map(({ n, R }) => `<tr><td><b>${esc(n.numero)}</b><div class="small muted">${fmtD(n.emissao)}</div></td><td class="wrap">${esc(n.cliente.nome)}</td>
        <td class="num">${brl(n.valorTotal)}</td><td class="num">${brl(R.recebido)}</td><td class="num">${R.calc.base ? brl(R.calc.base) : '—'}</td>
        <td class="num">${R.calc.estimavel && R.calc.base ? OL.pct(R.calc.comissao / R.calc.base) : '—'}</td>
        <td class="num">${R.comEstimada != null ? brl(R.comEstimada) + (R.pctEstimado ? `<div class="small txt-war">sem % · est. ${cfg.faixaSemPercentual}%</div>` : '') : '<span class="txt-err">sem %</span>'}</td><td class="num">${brl(R.comCalc)}</td><td class="num">${brl(R.comRec)}</td><td class="num">${brl(R.comPaga)}</td>
        <td class="num"><b>${brl(R.comPendente)}</b>${R.aReconhecer ? `<div class="small txt-war">a reconhecer ${brl(R.aReconhecer)}</div>` : ''}</td>
        <td>${chip(R.situacaoCom, OL.notas.corCom[R.situacaoCom])}</td><td><button class="btn btn-o btn-sm" data-det="${esc(n.id)}">Detalhes</button></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="2">${L.length} NF(s)</td><td class="num">${brl(L.reduce((s, x) => s + x.n.valorTotal, 0))}</td><td class="num">${brl(T('recebido'))}</td><td></td><td></td><td class="num">${brl(T('comEstimada'))}</td><td class="num">${brl(T('comCalc'))}</td><td class="num">${brl(T('comRec'))}</td><td class="num">${brl(T('comPaga'))}</td><td class="num">${brl(T('comPendente'))}</td><td colspan="2"></td></tr></tfoot></table>
      <p class="small muted pad">Estimada = potencial se a NF for 100% recebida · Calculada = sobre o efetivamente recebido, pela regra configurada · Reconhecida = informada no relatório oficial · Paga = creditada ao representante · Saldo pendente = reconhecida − paga.</p>`;
    el.querySelectorAll('[data-det]').forEach((b) => (b.onclick = () => OL.notas.detalhes(b.dataset.det)));
  }

  /* ===================== TELA REGRAS ===================== */
  function renderConfig() {
    const c = DB.config;
    $('#cfRateio').value = c.rateio;
    $('#cfConfirmada').checked = !!c.regraConfirmada;
    $('#cfAbaixo').value = String(c.faixaAbaixoTabela);
    $('#cfSemPct').value = c.faixaSemPercentual == null ? '' : String(c.faixaSemPercentual);
    ['frete', 'seguro', 'outras', 'ipi', 'st', 'deduzirDesconto'].forEach((k) => ($('#cfB_' + k).checked = !!c.base[k]));
    $('#cfTolDiv').value = OL.numBR(c.toleranciaDivergencia);
    $('#cfMesPag').value = String(c.mesPag);
    $('#cfDiaPag').value = c.diaPag || '';
    $('#cfCnpj').value = (c.cnpjRaizOlimed || ['03033589']).join(', ');
  }
  async function salvarConfig() {
    const c = DB.config, antes = JSON.parse(JSON.stringify(c));
    const tol = OL.parseNum($('#cfTolDiv').value);
    const dia = $('#cfDiaPag').value ? parseInt($('#cfDiaPag').value, 10) : null;
    if (!(tol >= 0 && tol <= 100)) return toast('Tolerância inválida.', 'erro');
    if (dia != null && !(dia >= 1 && dia <= 31)) return toast('Dia do pagamento deve ser de 1 a 31.', 'erro');
    const cn = $('#cfCnpj').value.split(/[,;\s]+/).map((x) => OL.soDigitos(x).slice(0, 8)).filter((x) => x.length === 8);
    if (!cn.length) return toast('Informe ao menos uma raiz de CNPJ (8 dígitos) da Olimed.', 'erro');
    const novo = { rateio: $('#cfRateio').value, regraConfirmada: $('#cfConfirmada').checked, faixaAbaixoTabela: +$('#cfAbaixo').value, faixaSemPercentual: $('#cfSemPct').value === '' ? null : +$('#cfSemPct').value, toleranciaDivergencia: tol, mesPag: +$('#cfMesPag').value, diaPag: dia, cnpjRaizOlimed: cn,
      base: Object.fromEntries(['frete', 'seguro', 'outras', 'ipi', 'st', 'deduzirDesconto'].map((k) => [k, $('#cfB_' + k).checked])) };
    const mudouCalc = novo.rateio !== c.rateio || novo.faixaAbaixoTabela !== c.faixaAbaixoTabela || novo.faixaSemPercentual !== c.faixaSemPercentual || JSON.stringify(novo.base) !== JSON.stringify(c.base);
    if (mudouCalc && !await confirmar('Alterar a regra muda a <b>comissão calculada pelo sistema</b> em todas as notas (a comissão reconhecida pela Olimed e as faixas já gravadas não mudam). A alteração fica registrada no histórico. Continuar?', { titulo: 'Alterar regra de cálculo', ok: 'Salvar regra' })) return;
    Object.assign(c, novo);
    OL.db.auditar('regras_alteradas', `rateio ${c.rateio}${c.regraConfirmada ? ' (confirmada)' : ''} · base ${JSON.stringify(c.base)} · abaixo da tabela ${c.faixaAbaixoTabela}% · sem percentual ${c.faixaSemPercentual == null ? 'fora' : 'estimado ' + c.faixaSemPercentual + '%'}`, antes);
    await OL.db.salvar('config', 'auditoria');
    toast('✓ Regras salvas'); render();
  }

  /* ===================== PIN ===================== */
  async function hashPin(s) { return OL.io.sha256('olimed-gc:' + s); }
  async function salvarPin() {
    const v = $('#cfPin').value.trim();
    if (v && !/^\d{4,8}$/.test(v)) return toast('O PIN deve ter de 4 a 8 números.', 'erro');
    DB.config.pin = v ? await hashPin(v) : '';
    OL.db.auditar('pin_alterado', v ? 'PIN ativado' : 'PIN desativado');
    await OL.db.salvar('config', 'auditoria'); $('#cfPin').value = '';
    toast(v ? '🔒 PIN ativado' : 'PIN desativado');
  }
  function travaPin() {
    if (!DB.config.pin || sessionStorage.getItem('olimed_gc_ok') === DB.config.pin) return Promise.resolve();
    return new Promise((res) => {
      const l = $('#lock'); l.classList.remove('hidden');
      const i = $('#pinIn'); setTimeout(() => i.focus(), 50);
      const tentar = async () => {
        if (await hashPin(i.value) === DB.config.pin) { sessionStorage.setItem('olimed_gc_ok', DB.config.pin); l.classList.add('hidden'); res(); }
        else { $('#pinErr').textContent = 'PIN incorreto'; i.value = ''; }
      };
      $('#pinOk').onclick = tentar; i.onkeydown = (e) => { if (e.key === 'Enter') tentar(); };
    });
  }

  /* ===================== MIGRAÇÃO DO SISTEMA ANTIGO ===================== */
  /** Importa (uma única vez) relatórios e NFs do olimed.html antigo (localStorage "olimed_v1"). Não apaga a chave antiga. */
  async function migrarAntigo() {
    if (localStorage.getItem('olimed_gc_migrado_v1')) return;
    let d; try { d = JSON.parse(localStorage.getItem('olimed_v1') || 'null'); } catch { d = null; }
    localStorage.setItem('olimed_gc_migrado_v1', OL.agoraISO());
    if (!d || (!(d.relatorios || []).length && !(d.notasFiscais || []).length)) return;
    let nr = 0, nn = 0;
    for (const r of d.relatorios || []) {
      if (!r.periodoIni || DB.relatorios.some((x) => x.periodoIni === r.periodoIni && x.periodoFim === r.periodoFim)) continue;
      const novo = { id: 'rel_' + r.periodoIni + '_' + r.periodoFim, arquivo: r.arquivo || 'migrado do sistema anterior', origem: 'migração', periodoIni: r.periodoIni, periodoFim: r.periodoFim, emissao: r.emissao || '', empresa: r.empresa || '', representante: '', resumo: r.resumo || {}, linhaTotal: null, avisos: [],
        linhas: (r.linhas || []).map((l) => ({ nf: normNF(l.nf), parcela: l.parcela, cliente: l.cliente, emissao: l.emissao, valorTitulo: l.valorTitulo, vencimento: l.vencimento, recebido: l.recebido, dataReceb: l.dataReceb, dataDisp: l.dataDisp, devolucao: l.devolucao || 0, comissao: l.comissao })) };
      novo.somaComissao = r2(novo.linhas.reduce((s, x) => s + x.comissao, 0)); novo.somaRecebido = r2(novo.linhas.reduce((s, x) => s + x.recebido, 0)); novo.somaTitulos = r2(novo.linhas.reduce((s, x) => s + x.valorTitulo, 0)); novo.somaDevolucao = r2(novo.linhas.reduce((s, x) => s + x.devolucao, 0));
      novo.importadoEm = r.importadoEm || OL.agoraISO(); novo.conferido = true;
      DB.relatorios.push(novo); nr++;
    }
    for (const n of d.notasFiscais || []) {
      if (DB.notas.some((x) => normNF(x.numero) === normNF(n.nf))) continue;
      DB.notas.push({ id: OL.uid('nfleg'), chave: '', numero: normNF(n.nf), serie: n.serie || '1', emissao: n.emissao, emitente: { cnpj: '', nome: 'OLIMED (migrado)', fantasia: '' },
        cliente: { cnpj: OL.soDigitos(n.cnpj), nome: n.cliente, fantasia: '', cidade: '', uf: '', fone: '', email: '' }, pedido: n.pedido || '', itens: [],
        parcelas: (n.parcelas || []).map((p) => ({ nDup: p.nDup || p.parcela, venc: p.vencimento, valor: p.valor })), valorProdutos: 0, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, st: 0, valorTotal: n.valorTotal,
        origem: 'MIGRADO', arquivo: n.arquivo || '', importadoEm: n.importadoEm || OL.agoraISO(), avisos: ['Migrada do sistema anterior: sem itens. Importe o XML para calcular a comissão por produto.'] });
      nn++;
    }
    if (d.config) { DB.config.mesPag = d.config.mesPag ?? DB.config.mesPag; DB.config.diaPag = d.config.diaPag ?? DB.config.diaPag; }
    if (nr || nn) {
      OL.db.auditar('migracao_v1', `${nr} relatório(s) e ${nn} NF(s) importados do sistema anterior (dados antigos preservados em olimed_v1).`);
      await OL.db.salvar();
      toast(`Dados do sistema anterior incorporados: ${nr} relatório(s), ${nn} NF(s).`, 'info', 7000);
    }
  }

  /* ===================== INDICADORES PARA A CAPA ===================== */
  /** Publica "schibelgs_ind_olimed" no formato lido pela capa (inicio.html). */
  function publicarIndicadores() {
    try {
      const c = DB.config, mesAtual = OL.hoje().slice(0, 7);
      // comissão estimada por mês de pagamento (relatório + estimado + a vencer + em atraso), pelo vencimento das parcelas
      const P = OL.com.previsaoFutura();
      const resumoMes = (m) => {
        const perRef = OL.mesMais(m.mes, -(c.mesPag ?? 1));
        return {
          mes: m.mes, total: m.total, relatorio: m.relatorio, pagoCliente: 0, estimado: m.estimado, aVencer: m.aVencer, atraso: m.atraso,
          semPercentual: m.semPercentual, ciclos: [], conferido: m.conferido && !m.semPercentual,
          pagamentoTxt: (c.diaPag ? `dia ${String(c.diaPag).padStart(2, '0')}/${m.mes.slice(5)} · ` : '') + `recebimentos de ${OL.MESES_NOME[+perRef.slice(5) - 1]}`
        };
      };
      const ind = {
        formato: 'schibelgs-indicadores', versao: 1, representada: 'olimed', nome: 'Olimed', geradoEm: OL.agoraISO(), moeda: 'BRL',
        regra: `Comissão sobre recebimento (relatório oficial WK Radar); paga ${['no mesmo mês do', 'no mês seguinte ao', 'dois meses depois do'][c.mesPag] || 'no mês seguinte ao'} fim do período${c.diaPag ? ', dia ' + c.diaPag : ''}`,
        regraDefinida: true,
        comissao: { esteMes: resumoMes(P[0]), proximoMes: resumoMes(P[1]), meses: P.map(resumoMes) },
        alertas: { relatorios: DB.relatorios.length, notasFiscais: DB.notas.length, nfsSemPercentual: DB.notas.filter((n) => !OL.com.calcNota(n).completa).length, produtos: DB.produtos.length },
        ultimoBackup: c.ultimoBackup || null
      };
      localStorage.setItem('schibelgs_ind_olimed', JSON.stringify(ind));
    } catch (e) { console.warn('Indicadores não publicados', e); }
  }

  /* ===================== TRAVA DE ABA ===================== */
  function travaAba() {
    const CH = 'schibelgs_aba_olimed_gc', EU = OL.uid('aba');
    const ler = () => { try { return JSON.parse(localStorage.getItem(CH) || 'null'); } catch { return null; } };
    const marcar = () => localStorage.setItem(CH, JSON.stringify({ id: EU, ts: Date.now() }));
    const bloquear = () => {
      $('#abaLock').classList.remove('hidden');
      $('#abaUsar').onclick = () => { marcar(); location.reload(); };
    };
    const t = ler();
    if (t && t.id !== EU && Date.now() - t.ts < 12000) { bloquear(); return false; }
    marcar();
    setInterval(() => { if ($('#abaLock').classList.contains('hidden')) marcar(); }, 4000);
    window.addEventListener('storage', (e) => { if (e.key === CH) { const x = ler(); if (x && x.id !== EU) bloquear(); } });
    window.addEventListener('pagehide', () => { const x = ler(); if (x && x.id === EU) localStorage.removeItem(CH); });
    return true;
  }

  /* ===================== INÍCIO ===================== */
  async function iniciar() {
    $('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) { e.preventDefault(); go(b.dataset.p); } });
    $('#menuBtn').onclick = () => document.body.classList.toggle('menu-aberto');
    window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== atual) go(h); });
    if (!travaAba()) return;
    try {
      await OL.db.carregar();
    } catch (e) {
      console.error(e);
      $('#p-painel').insertAdjacentHTML('afterbegin', `<div class="alert a-err">❌ Não foi possível abrir o banco de dados local: ${esc(e.message)}. Use Chrome ou Edge atualizados (não use janela anônima).</div>`);
      return;
    }
    await travaPin();
    OL.db.pedirPersistencia();
    await migrarAntigo();
    [OL.prod, OL.notas, OL.rel, OL.cli, OL.relat, OL.io, OL.dash].forEach((m) => { try { m.init(); } catch (e) { console.error(e); } });
    $('#cfSalvar').onclick = salvarConfig;
    $('#cfPinSalvar').onclick = salvarPin;
    $('#comBusca').addEventListener('input', (e) => { fCom.q = e.target.value; renderComissoes(); });
    $('#comSit').addEventListener('change', (e) => { fCom.sit = e.target.value; renderComissoes(); });
    OL.db.aoSalvar(() => publicarIndicadores());
    window.addEventListener('pageshow', (e) => { if (e.persisted) publicarIndicadores(); });
    // impedir que soltar arquivo fora da área abra o arquivo no navegador
    ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => { if (!e.target.closest('.drop')) e.preventDefault(); }));
    go(location.hash.slice(1) || 'painel');
    publicarIndicadores(); badges();
    window.OL_PRONTO = true;
  }

  OL.app = { go, render, publicarIndicadores, iniciar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window.OL);
