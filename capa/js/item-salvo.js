/* =====================================================================
   SCHIBELGS · item-salvo.js — aviso curto "✓ Item salvo" (pedido de 07/12/2026)
   Toda modificação já é gravada sozinha; este arquivo só AVISA que gravou.
   Não altera dados nem cálculos. Carregado no fim de cada sistema.
     · Injex / Olimed ........ escuta OL.db.aoSalvar (gravou no banco do navegador)
     · Hipolabor / Labor ..... envolve salvar() e salvarProdutos()
     · Carmen's .............. envolve persistToBrowser() + chamadas diretas
   O aviso só aparece logo depois de uma ação sua (clique/digitação), para não
   piscar sozinho quando o sistema grava por conta própria ao abrir.
   ===================================================================== */
(function () {
  'use strict';
  if (window.SCHIBELGS_ITEM_SALVO) return;

  let ultimaAcao = 0;
  const marcar = (e) => {
    const t = e && e.target;
    if (t && t.matches && t.matches('input[type="password"]')) return; // tela de senha não conta
    ultimaAcao = Date.now();
  };
  ['pointerdown', 'keydown', 'input', 'change'].forEach((ev) => document.addEventListener(ev, marcar, true));

  let el = null, tSome = null, tMostra = null;
  function criar() {
    if (el && document.body.contains(el)) return el;
    const st = document.createElement('style');
    st.id = 'schibelgs-item-salvo-css';
    st.textContent = `
      .schibelgs-item-salvo{position:fixed;right:22px;bottom:22px;z-index:2147483000;display:flex;align-items:center;gap:8px;
        padding:10px 18px;border-radius:999px;background:#157a3c;color:#fff;font:600 15px/1.2 system-ui,'Segoe UI',Arial,sans-serif;
        box-shadow:0 6px 20px rgba(0,0,0,.22);opacity:0;transform:translateY(10px);transition:opacity .2s,transform .2s;pointer-events:none}
      .schibelgs-item-salvo.on{opacity:1;transform:none}
      @media print{.schibelgs-item-salvo{display:none!important}}`;
    document.head.appendChild(st);
    el = document.createElement('div');
    el.className = 'schibelgs-item-salvo';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.textContent = '✓ Item salvo';
    document.body.appendChild(el);
    return el;
  }

  /* forcar = true: mostra mesmo sem ação recente (ex.: botão Salvar) */
  function avisar(forcar) {
    if (!forcar && Date.now() - ultimaAcao > 6000) return;
    clearTimeout(tMostra);
    tMostra = setTimeout(() => {
      const e = criar();
      e.classList.add('on');
      clearTimeout(tSome);
      tSome = setTimeout(() => e.classList.remove('on'), 1800);
    }, 150); // junta várias gravações seguidas num aviso só
  }
  window.SCHIBELGS_ITEM_SALVO = avisar;

  /* ---------- AVISOS NA FRENTE DAS JANELAS (07/12/2026) ----------
     Janela aberta com showModal() fica numa camada do navegador acima de qualquer z-index:
     os avisos (#toast, "Lendo arquivo…", "✓ Item salvo") apareciam atrás dela, apagados.
     Quando uma janela abre, os avisos são postos na camada de cima (popover), acima dela,
     enquanto ainda estão invisíveis; assim aparecem na hora quando o sistema os mostra.
     Só muda onde o aviso aparece; não toca em dados. */
  const SEL_AVISOS = ['#toast', '#carregando', '.schibelgs-item-salvo'];
  const temJanela = () => { try { return !!document.querySelector('dialog:modal'); } catch (e) { return !!document.querySelector('dialog[open]'); } };
  let cssFrente = false;
  function porNaFrente(av) {
    if (!av || typeof av.showPopover !== 'function') return;
    if (!cssFrente) {
      cssFrente = true;
      const st = document.createElement('style');
      /* :where() = peso zero: só desfaz o estilo padrão do popover; o estilo próprio de cada aviso continua valendo */
      st.textContent = ':where([data-schibelgs-frente]){inset:auto;margin:0;border:0;padding:0;overflow:visible;width:auto;height:auto;color:inherit;background:transparent}';
      document.head.appendChild(st);
    }
    /* atributo, não classe: Injex/Olimed trocam a classe inteira do aviso */
    if (!av.hasAttribute('popover')) { av.setAttribute('popover', 'manual'); av.setAttribute('data-schibelgs-frente', ''); }
    try { if (av.matches(':popover-open')) av.hidePopover(); av.showPopover(); } catch (e) { /* navegador antigo: fica como antes */ }
  }
  const avisos = () => document.querySelectorAll(SEL_AVISOS.join(','));
  /* reabre a camada se o navegador a fechou (senão o aviso sumiria) */
  const reabrir = (av) => { if (av.hasAttribute('popover') && !av.matches(':popover-open')) { try { av.showPopover(); } catch (e) { } } };
  /* 1) abriu uma janela: avisos vão para cima dela */
  new MutationObserver((ms) => {
    const abriu = ms.some(m => m.target.tagName === 'DIALOG' && m.target.open);
    if (abriu && temJanela()) avisos().forEach(porNaFrente); else avisos().forEach(reabrir);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });
  /* 2) o aviso mudou: garante que a camada dele está aberta */
  const obs = new MutationObserver((ms) => {
    const janela = temJanela();
    for (const m of ms) {
      const n = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const av = n && n.closest(SEL_AVISOS.join(',')); if (!av) continue;
      if (janela && !av.hasAttribute('popover')) porNaFrente(av); else reabrir(av);
    }
  });
  const vigiados = new WeakSet();
  function vigiar() {
    for (const av of avisos()) {
      if (vigiados.has(av)) continue; vigiados.add(av);
      obs.observe(av, { attributes: true, attributeFilter: ['class', 'style'], childList: true, characterData: true, subtree: true });
    }
  }
  if (document.body) vigiar(); else document.addEventListener('DOMContentLoaded', vigiar);
  const criarOrig = criar;
  criar = function () { const e = criarOrig(); vigiar(); if (temJanela() && !e.hasAttribute('popover')) porNaFrente(e); return e; };

  /* Injex / Olimed */
  if (window.OL && OL.db && typeof OL.db.aoSalvar === 'function') {
    OL.db.aoSalvar(() => avisar());
    return;
  }
  /* Hipolabor / Labor (06 já envolve salvar para gravar na pasta; aqui só avisa) */
  const envolver = (nome) => {
    const orig = window[nome];
    if (typeof orig !== 'function') return;
    window[nome] = function () {
      const r = orig.apply(this, arguments);
      if (r !== false) avisar();
      return r;
    };
  };
  if (typeof window.salvar === 'function' && typeof window.salvarProdutos === 'function') {
    envolver('salvar'); envolver('salvarProdutos');
    return;
  }
  /* Carmen's */
  if (typeof window.persistToBrowser === 'function') envolver('persistToBrowser');
})();
