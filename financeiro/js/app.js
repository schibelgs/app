/* =====================================================================
   SCHIBELGS – FINANCEIRO · app.js
   Inicialização, navegação, trava de aba e publicação dos indicadores
   para o Início (inicio.html → localStorage "schibelgs_ind_financeiro").
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $, $$ } = OL;
  const F = OL.fin;

  const PAGINAS = { painel: 'Painel', despesas: 'Despesas', receitas: 'Receitas', pagar: 'A pagar e receber', cartoes: 'Cartões', analise: 'Cartões · Dashboard analítico', contas: 'Contas', reserva: 'Fundo de reserva', relatorios: 'Relatórios', cadastros: 'Categorias', backup: 'Backup' };
  let atual = 'painel';

  function go(p) {
    if (!PAGINAS[p]) p = 'painel';
    atual = p;
    $$('#nav [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === (p === 'analise' ? 'cartoes' : p))); // o dashboard faz parte de Cartões
    $$('.page').forEach((s) => s.classList.toggle('hidden', s.id !== 'p-' + p));
    $('#crumb').textContent = PAGINAS[p];
    document.title = `Financeiro · ${PAGINAS[p]}`;
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    document.body.classList.remove('menu-aberto');
    renderPagina(p);
    window.scrollTo(0, 0);
  }
  function renderPagina(p) {
    try {
      ({ painel: () => OL.painel.render(), despesas: () => OL.lanc.render('despesa'), receitas: () => OL.lanc.render('receita'), pagar: () => OL.lanc.renderPagarReceber(),
        cartoes: () => OL.cartoes.render(), analise: () => OL.cartoesAnalise.render(), contas: () => OL.contas.render(), reserva: () => OL.reserva.render(), relatorios: () => OL.rel.render(), cadastros: () => OL.cadastros.render(), backup: () => OL.io.render() })[p]();
    } catch (e) { console.error(e); toast('Erro ao exibir a tela: ' + e.message, 'erro', 8000); }
  }
  function render() { renderPagina(atual); badges(); publicarIndicadores(); }

  function badges() {
    const n = F.aPagarReceber(OL.hoje()).filter((a) => a.vencido).length;
    const b = $('#bPagar'); if (b) { b.textContent = n || ''; b.classList.toggle('hidden', !n); b.title = n ? `${n} vencido(s)` : ''; }
  }

  /* ===================== INDICADORES PARA O INÍCIO ===================== */
  /** 14/12/2026: o que falta pagar, para o aviso do Início (capa/js/06-aviso-pagamentos.js). O Início é que compara
     com o dia de hoje, por isso vão também a fatura que ainda não fechou ("fecha") e os próximos 60 dias.
     "sozinho" = Pix/boleto digitado que conta como pago quando o dia chega. */
  function pagamentosParaAviso(hoje) {
    const ate = OL.addDias(hoje, 60), out = [];
    for (const c of DB.cartoes.filter(F.ativo)) for (const f of F.faturasDoCartao(c.id, hoje)) {
      if (f.restante > 0 && f.vencimento <= ate) out.push({ id: 'fat|' + c.id + '|' + f.ref, tipo: 'fatura', nome: `${c.nome} · fatura de ${OL.mesNome(f.ref)}`, vence: f.vencimento, fecha: f.status === 'aberta' ? f.fechamento : '', valor: f.restante });
    }
    // pagamento agendado: lembra no dia marcado (e não mais no vencimento)
    const marcado = (data, em) => data >= hoje && data <= ate && diaLocal(em) < data;
    for (const f of DB.faturas) if (F.ativo(f)) for (const p of F.pagamentosAtivos(f.pagamentos)) {
      const c = F.cartaoPorId(f.cartaoId);
      if (c && marcado(p.data, p.em)) out.push({ id: 'pg|' + p.id, tipo: 'fatura', nome: `${c.nome} · fatura de ${OL.mesNome(f.ref)} (agendado)`, vence: p.data, fecha: '', valor: p.valor, sozinho: true });
    }
    for (const l of DB.lancamentos) {
      if (F.ativo(l) && l.tipo === 'despesa' && !l.cartaoId && l.quitacao && marcado(l.quitacao.data, l.quitacao.em)) out.push({ id: l.id, tipo: l.forma === 'boleto' ? 'boleto' : 'pix', nome: `${l.descricao} (agendado)`, vence: l.quitacao.data, fecha: '', valor: l.valor, sozinho: true });
      if (!F.ativo(l) || l.tipo !== 'despesa' || l.cartaoId || l.quitacao || l.data > ate) continue;
      const sozinho = !F.pagaManual(l);
      if (sozinho && (l.data < hoje || (l.data === hoje && l.criadoEm && diaLocal(l.criadoEm) >= l.data))) continue; // já passou, ou foi lançado no próprio dia
      out.push({ id: l.id, tipo: l.forma === 'boleto' ? 'boleto' : 'pix', nome: l.descricao, vence: l.data, fecha: '', valor: l.valor, sozinho });
    }
    return out;
  }
  const diaLocal = (em) => { const d = new Date(em); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function publicarIndicadores() {
    try {
      const hoje = OL.hoje(), ym = hoje.slice(0, 7), fim = F.fimMes(ym), ab = F.aPagarReceber(hoje), r = F.resumoMes(ym, hoje);
      const ind = {
        formato: 'schibelgs-financeiro', versao: 1, geradoEm: OL.agoraISO(), mes: ym, moeda: 'BRL', unidade: 'centavos',
        contas: DB.contas.filter(F.ativo).length,
        saldoAtual: F.saldoTotal(hoje),
        despesasPagasMes: r.despesas, receitasRecebidasMes: r.recebido,
        aPagarAteFimMes: F.soma(ab.filter((a) => a.tipo === 'despesa' && a.vencimento <= fim), (a) => a.valor),
        aReceberAteFimMes: F.soma(ab.filter((a) => a.tipo === 'receita' && a.vencimento <= fim), (a) => a.valor),
        vencidos: ab.filter((a) => a.vencido).length,
        pagamentos: pagamentosParaAviso(hoje),
        ultimoBackup: DB.config.ultimoBackup || null
      };
      localStorage.setItem('schibelgs_ind_financeiro', JSON.stringify(ind));
    } catch (e) { console.warn('Indicadores não publicados', e); }
  }

  /* ===================== TRAVA DE ABA ===================== */
  /* 11/12/2026: a aba aberta por ÚLTIMO é a que vale. Se o Financeiro já estava aberto em outra aba,
     a aba nova assume na hora e a antiga fica parada (grava o que tinha pendente e mostra o aviso). */
  let outraAbaAtiva = false;
  function travaAba() {
    const CH = 'schibelgs_aba_financeiro', EU = OL.uid('aba');
    const ler = () => { try { return JSON.parse(localStorage.getItem(CH) || 'null'); } catch { return null; } };
    const marcar = () => localStorage.setItem(CH, JSON.stringify({ id: EU, ts: Date.now() }));
    let parada = false;
    const parar = () => {
      if (parada) return; parada = true;
      OL.db.parar();
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      $('#abaLock').classList.remove('hidden');
      $('#abaUsar').onclick = () => { marcar(); location.reload(); };
    };
    const t = ler();
    outraAbaAtiva = !!(t && t.id !== EU && Date.now() - t.ts < 12000);
    marcar();
    setInterval(() => { if (!parada) marcar(); }, 4000);
    window.addEventListener('storage', (e) => { if (e.key === CH) { const x = ler(); if (x && x.id !== EU) parar(); } });
    window.addEventListener('pagehide', () => { const x = ler(); if (x && x.id === EU) localStorage.removeItem(CH); });
    return true;
  }

  /* ===================== INÍCIO ===================== */
  async function iniciar() {
    $('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) { e.preventDefault(); go(b.dataset.p); } });
    $('#menuBtn').onclick = () => document.body.classList.toggle('menu-aberto');
    window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== atual) go(h); });
    travaAba();
    if (outraAbaAtiva) await new Promise((r) => setTimeout(r, 600)); // dá tempo da outra aba gravar o que tinha pendente
    try { await OL.db.carregar(); }
    catch (e) {
      console.error(e);
      $('#p-painel').insertAdjacentHTML('afterbegin', `<div class="alert a-err">❌ Não foi possível abrir o banco de dados local: ${esc(e.message)}. Use Chrome ou Edge atualizados (não use janela anônima).</div>`);
      return;
    }
    OL.db.pedirPersistencia();
    [OL.lanc, OL.painel, OL.cartoes, OL.cartoesAnalise, OL.contas, OL.reserva, OL.cadastros, OL.rel, OL.io, OL.importarFatura, OL.importarNota, OL.docs, OL.boletos, OL.conferirPlanilha].forEach((m) => { try { m.init(); } catch (e) { console.error(e); } });
    OL.lanc.ligarBusca();
    $('#btnRapido').onclick = OL.lanc.rapido; $('#fabRapido').onclick = OL.lanc.rapido;
    $('#novaDesp').onclick = () => OL.lanc.abrirForm('despesa');
    $('#novaRec').onclick = () => OL.lanc.abrirForm('receita');
    $('#novaDespPR').onclick = () => OL.lanc.abrirForm('despesa');
    $('#novaRecPR').onclick = () => OL.lanc.abrirForm('receita');
    OL.db.aoSalvar(() => { publicarIndicadores(); badges(); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) publicarIndicadores(); });
    document.addEventListener('click', (e) => { const a = e.target.closest('[data-ir]'); if (a) { e.preventDefault(); go(a.dataset.ir); } });
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); OL.lanc.rapido(); }
      if (e.key === '/') { e.preventDefault(); $('#busca').focus(); }
    });
    go(location.hash.slice(1) || 'painel');
    publicarIndicadores(); badges();
    window.FIN_PRONTO = true;
  }

  OL.app = { go, render, publicarIndicadores, iniciar, PAGINAS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window.OL);
