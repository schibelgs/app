/* =====================================================================
   INJEX – GESTÃO DE COMISSÕES · app.js
   Inicialização, navegação, tela de Regras, trava de aba e publicação
   dos indicadores para a capa (inicio.html → "schibelgs_ind_injex").
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $, $$ } = OL;

  const PAGINAS = { painel: 'Painel', notas: 'Notas Fiscais', comissoes: 'Comissões por mês', estoque: 'Estoque', backup: 'Backup', config: 'Regras' };
  let atual = 'painel';

  function go(p) {
    if (!PAGINAS[p]) p = 'painel';
    atual = p;
    $$('#nav [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    $$('.page').forEach((s) => s.classList.toggle('hidden', s.id !== 'p-' + p));
    $('#crumb').textContent = PAGINAS[p];
    document.title = `Injex · ${PAGINAS[p]}`;
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    document.body.classList.remove('menu-aberto');
    renderPagina(p);
    window.scrollTo(0, 0);
  }
  function renderPagina(p) {
    try { ({ painel: () => OL.dash.render(), notas: () => OL.notas.render(), comissoes: () => OL.dash.renderComissoes(), estoque: () => OL.estoque.render(), backup: () => OL.io.render(), config: renderConfig })[p](); }
    catch (e) { console.error(e); toast('Erro ao exibir a tela: ' + e.message, 'erro', 8000); }
  }
  function render() { renderPagina(atual); publicarIndicadores(); badges(); }

  function badges() {
    let n = 0;
    for (const nota of DB.notas) for (const p of OL.com.resumoNota(nota).parcelas) if (p.situacao === 'vencida' || p.situacao === 'em atraso') n++;
    const b = $('#bNotas'); if (b) { b.textContent = n || ''; b.classList.toggle('hidden', !n); b.title = n ? `${n} parcela(s) vencida(s) ou em atraso` : ''; }
  }

  /* ===================== REGRAS ===================== */
  function renderConfig() {
    const c = DB.config;
    $('#cfPct').value = OL.numBR(c.percentual);
    $('#cfBase').value = c.base;
    $('#cfMesPag').value = String(c.mesPag);
    $('#cfDiaPag').value = c.diaPag || '';
    $('#cfCnpj').value = (c.cnpjRaizInjex || ['59309302']).join(', ');
  }
  async function salvarConfig() {
    const c = DB.config, antes = JSON.parse(JSON.stringify(c));
    const pct = OL.parseNum($('#cfPct').value);
    const dia = $('#cfDiaPag').value ? parseInt($('#cfDiaPag').value, 10) : null;
    if (!(pct > 0 && pct < 100)) return toast('Percentual inválido.', 'erro');
    if (dia != null && !(dia >= 1 && dia <= 31)) return toast('Dia do pagamento deve ser de 1 a 31.', 'erro');
    const cn = $('#cfCnpj').value.split(/[,;\s]+/).map((x) => OL.soDigitos(x).slice(0, 8)).filter((x) => x.length === 8);
    if (!cn.length) return toast('Informe ao menos uma raiz de CNPJ (8 dígitos) da Injex.', 'erro');
    const novo = { percentual: OL.r4(pct), base: $('#cfBase').value, mesPag: +$('#cfMesPag').value, diaPag: dia, cnpjRaizInjex: cn };
    const mudouCalc = novo.percentual !== c.percentual || novo.base !== c.base || novo.mesPag !== c.mesPag;
    if (mudouCalc && !await confirmar('Alterar a regra muda a <b>comissão calculada</b> de todas as notas e a previsão por mês. Os valores conferidos pela Injex não mudam. A alteração fica registrada no histórico. Continuar?', { titulo: 'Alterar regra de cálculo', ok: 'Salvar regra' })) return;
    Object.assign(c, novo);
    OL.db.auditar('regras_alteradas', `${OL.numBR(c.percentual)}% sobre ${OL.com.ROTULO_BASE[c.base]} · paga ${c.mesPag} mês(es) depois${c.diaPag ? ', dia ' + c.diaPag : ''}`, antes);
    await OL.db.salvar('config', 'auditoria');
    toast('✓ Regras salvas'); render();
  }

  /* ===================== INDICADORES PARA A CAPA ===================== */
  function publicarIndicadores() {
    try {
      const c = DB.config;
      const P = OL.com.previsaoFutura();
      const resumoMes = (m) => {
        const conf = m.conferidaInjex != null;
        return {
          mes: m.mes, total: m.total, calculado: m.calculado, conferidaRepresentada: conf ? m.conferidaInjex : null,
          relatorio: 0, acertoContas: conf ? 0 : (m.ajuste || 0), pagoCliente: conf ? 0 : m.pagoCliente, estimado: conf ? 0 : m.estimado, aVencer: conf ? 0 : m.aVencer, atraso: conf ? 0 : m.atraso,
          conferido: conf || !m.conferir, ciclos: [], pagamentoTxt: OL.com.textoPagamento(m.mes)
        };
      };
      const ind = {
        formato: 'schibelgs-indicadores', versao: 1, representada: 'injex', nome: 'Injex', geradoEm: OL.agoraISO(), moeda: 'BRL',
        regra: `${OL.numBR(c.percentual)}% sobre ${OL.com.ROTULO_BASE[c.base]}; fechamento do dia 1 ao fim do mês pelo pagamento do cliente; paga${c.diaPag ? ' dia ' + c.diaPag : ''} no mês seguinte`,
        regraDefinida: true,
        comissao: { esteMes: resumoMes(P[0]), proximoMes: resumoMes(P[1]), meses: P.map(resumoMes) },
        alertas: { notasFiscais: DB.notas.length, clientes: DB.clientes.length, parcelasVencidas: DB.notas.reduce((s, n) => s + OL.com.resumoNota(n).parcelas.filter((p) => p.situacao === 'vencida' || p.situacao === 'em atraso').length, 0) },
        ultimoBackup: c.ultimoBackup || null
      };
      localStorage.setItem('schibelgs_ind_injex', JSON.stringify(ind));
    } catch (e) { console.warn('Indicadores não publicados', e); }
  }

  /* ===================== TRAVA DE ABA ===================== */
  function travaAba() {
    const CH = 'schibelgs_aba_injex', EU = OL.uid('aba');
    const ler = () => { try { return JSON.parse(localStorage.getItem(CH) || 'null'); } catch { return null; } };
    const marcar = () => localStorage.setItem(CH, JSON.stringify({ id: EU, ts: Date.now() }));
    const bloquear = () => { $('#abaLock').classList.remove('hidden'); $('#abaUsar').onclick = () => { marcar(); location.reload(); }; };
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
    try { await OL.db.carregar(); }
    catch (e) {
      console.error(e);
      $('#p-painel').insertAdjacentHTML('afterbegin', `<div class="alert a-err">❌ Não foi possível abrir o banco de dados local: ${esc(e.message)}. Use Chrome ou Edge atualizados (não use janela anônima).</div>`);
      return;
    }
    OL.db.pedirPersistencia();
    [OL.notas, OL.io].forEach((m) => { try { m.init(); } catch (e) { console.error(e); } });
    if (OL.estoque) OL.estoque.init().catch((e) => console.error(e)); // aba Estoque (só leitura)
    $('#cfSalvar').onclick = salvarConfig;
    OL.db.aoSalvar(() => publicarIndicadores());
    window.addEventListener('pageshow', (e) => { if (e.persisted) publicarIndicadores(); });
    ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => { if (!e.target.closest('.drop')) e.preventDefault(); }));
    document.addEventListener('click', (e) => { const a = e.target.closest('[data-ir]'); if (a) { e.preventDefault(); go(a.dataset.ir); } });
    go(location.hash.slice(1) || 'painel');
    publicarIndicadores(); badges();
    window.INJEX_PRONTO = true;
  }

  OL.app = { go, render, publicarIndicadores, iniciar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window.OL);
