
/* =====================================================================
   SCHIBELGS · indicadores de comissão do Carmen's (fase 1 · 05/12/2026)
   Usa calcularVendasComissao() do próprio sistema (novo 28%, recompra 20%,
   recebida no mês seguinte à venda). Publica só totais, nenhum dado de
   paciente, em "schibelgs_ind_carmens" para a capa.
   ===================================================================== */
(() => {
  const CHAVE_IND = 'schibelgs_ind_carmens';
  const r2c = (v) => Math.round((Number(v) || 0) * 100) / 100;
  let carregando = null;
  async function publicarIndicadores() {
    try {
      if (window.carmensCripto && !window.carmensCripto.desbloqueado()) return; // sem senha, nada é calculado
      if (!comissao) { carregando = carregando || carregarComissao(); await carregando; carregando = null; }
      if (!comissao) return;
      const todas = calcularVendasComissao();
      const h = new Date();
      const mes = (n) => new Date(h.getFullYear(), h.getMonth() + n, 1);
      const resumo = (mesVenda, mesPag, parcial) => {
        const l = todas.filter(v => chaveMes(v.dt) === chaveMes(mesVenda));
        const soma = (lista) => r2c(lista.reduce((t, v) => t + (v.com || 0), 0));
        const rec = comissao.recebido[chaveMes(mesPag)];
        const conf = (comissao.conferido || {})[chaveMes(mesPag)];
        const temConf = conf !== undefined && conf !== null && conf !== '' && Number.isFinite(Number(conf));
        return {
          mes: chaveMes(mesPag), mesVendas: chaveMes(mesVenda), parcial,
          // valor conferido pela Carmen's vale no lugar do calculado pelo sistema
          total: temConf ? r2c(conf) : soma(l), calculado: soma(l), conferidaCarmens: temConf ? r2c(conf) : null,
          novo: soma(l.filter(v => v.tipo === 'novo')), recompra: soma(l.filter(v => v.tipo === 'recompra')),
          vendas: l.length, vendasSemPreco: l.filter(v => v.valor === null).length,
          recebidoInformado: rec === undefined || rec === null || rec === '' ? null : Number(rec)
        };
      };
      const ind = {
        formato: 'schibelgs-indicadores', versao: 1, representada: 'carmens', nome: "Carmen's Medicinal",
        geradoEm: new Date().toISOString(), moeda: 'BRL',
        regra: 'Novo paciente 28%, recompra 20%; recebida no mês seguinte ao da venda',
        comissao: { esteMes: resumo(mes(-1), mes(0), false), proximoMes: resumo(mes(0), mes(1), true) },
        alertas: { pacientes: state.patients.length }
      };
      localStorage.setItem(CHAVE_IND, JSON.stringify(ind));
    } catch (e) { console.warn('Indicadores Schibelgs não publicados:', e); }
  }
  const _persist = persistToBrowser;
  persistToBrowser = function () { const r = _persist.apply(this, arguments); publicarIndicadores(); return r; };
  const _salvarCom = salvarComissao;
  salvarComissao = async function () { const r = await _salvarCom.apply(this, arguments); publicarIndicadores(); return r; };
  window.addEventListener('load', () => setTimeout(publicarIndicadores, 2500));
  window.addEventListener('pageshow', (e) => { if (e.persisted) publicarIndicadores(); });
  window.schibelgsPublicarIndicadores = publicarIndicadores;
})();

/* =====================================================================
   SCHIBELGS · trava de aba (fase 1 · 05/12/2026)
   O mesmo sistema aberto em duas abas faz a última a salvar apagar o
   trabalho da outra. Esta trava deixa só uma aba ativa por sistema.
   ===================================================================== */
(() => {
  const SIS = 'carmens', NOME = "Carmen's";
  const CHAVE = 'schibelgs_aba_' + SIS;
  const EU = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const VIVA_MS = 12000, PULSO_MS = 4000;
  let bloqueada = false, painel = null;
  const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } };
  const marcar = () => { try { localStorage.setItem(CHAVE, JSON.stringify({ id: EU, ts: Date.now() })); } catch {} };
  const outraViva = () => { const t = ler(); return t && t.id !== EU && Date.now() - t.ts < VIVA_MS; };

  function mostrar(titulo, texto, rotuloBotao) {
    bloqueada = true;
    if (painel) painel.remove();
    painel = document.createElement('div');
    painel.setAttribute('role', 'alertdialog');
    painel.setAttribute('aria-modal', 'true');
    painel.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(10,47,102,.55);display:flex;align-items:center;justify-content:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif';
    painel.innerHTML = `<div style="background:#fff;color:#13233A;max-width:440px;width:100%;border-radius:18px;padding:22px 22px 18px;box-shadow:0 24px 60px rgba(10,47,102,.35)">
      <div data-t="titulo" style="font-size:18px;font-weight:700;margin-bottom:8px"></div>
      <div data-t="texto" style="font-size:14px;line-height:1.55;color:#40506A"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">
        <button type="button" data-t="assumir" style="border:1px solid #E4EAF0;background:#fff;color:#13233A;border-radius:12px;padding:9px 14px;font:600 13.5px inherit;cursor:pointer"></button>
      </div></div>`;
    painel.querySelector('[data-t="titulo"]').textContent = titulo;
    painel.querySelector('[data-t="texto"]').textContent = texto;
    const b = painel.querySelector('[data-t="assumir"]');
    b.textContent = rotuloBotao;
    b.addEventListener('click', () => { marcar(); location.reload(); });
    document.body.appendChild(painel);
  }

  function verificar() {
    if (outraViva()) {
      mostrar(`${NOME} já está aberto`, 'Este sistema está aberto em outra aba ou janela deste navegador. Use aquela aba para não perder alterações. Se ela foi fechada ou travou, você pode usar esta.', 'Usar esta aba');
      return;
    }
    marcar();
  }

  function iniciar() {
    verificar();
    setInterval(() => { if (!bloqueada) marcar(); }, PULSO_MS);
    window.addEventListener('storage', (e) => {
      if (e.key !== CHAVE || bloqueada) return;
      const t = ler();
      if (t && t.id !== EU) mostrar(`${NOME} foi aberto em outra aba`, 'Para proteger seus dados, esta aba foi pausada. Continue na outra aba, ou clique abaixo para voltar a usar esta (os dados serão recarregados).', 'Usar esta aba');
    });
    window.addEventListener('pagehide', () => { const t = ler(); if (t && t.id === EU) { try { localStorage.removeItem(CHAVE); } catch {} } });
    window.addEventListener('pageshow', (e) => { if (e.persisted && !bloqueada) verificar(); });
  }
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
  window.schibelgsAbaBloqueada = () => bloqueada;
})();

