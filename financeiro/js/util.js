/* =====================================================================
   SCHIBELGS – FINANCEIRO · util.js (cópia do utilitário da Injex; 11/12/2026: janelas podem abrir uma por cima da outra)
   Funções utilitárias compartilhadas: formatação BR, datas, números,
   escape de HTML, mensagens (toast), janelas de confirmação e download.
   Todos os módulos usam o namespace global window.OL.
   ===================================================================== */
window.OL = window.OL || {};
(function (OL) {
  'use strict';

  /* ---------- números e dinheiro ---------- */
  /** Arredonda em centavos evitando erros de ponto flutuante. */
  const r2 = (v) => Math.round((Number(v) || 0) * 100 + Number.EPSILON * 100) / 100;
  /** Arredonda com 4 casas (preços unitários de tabela). */
  const r4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
  const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const numBR = (v, casas = 2) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const pct = (v, casas = 2) => (v == null || isNaN(v)) ? '—' : (Number(v) * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
  /** Converte "1.234,56" / "1234.56" / número em Number. */
  function parseNum(s) {
    if (typeof s === 'number') return s;
    if (s == null) return 0;
    let t = String(s).trim().replace(/[R$\s]/g, '');
    if (!t) return 0;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isNaN(n) ? 0 : n;
  }

  /* ---------- datas (armazenadas em ISO AAAA-MM-DD) ---------- */
  const z = (n) => String(n).padStart(2, '0');
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
  const agoraISO = () => new Date().toISOString();
  const fmtD = (iso) => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
  const fmtDH = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  /** "dd/mm/aa" ou "dd/mm/aaaa" → ISO */
  function br2iso(s) {
    const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (!m) return '';
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${z(m[2])}-${z(m[1])}`;
  }
  function addDias(iso, dias) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + dias);
    return `${dt.getFullYear()}-${z(dt.getMonth() + 1)}-${z(dt.getDate())}`;
  }
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mesLbl = (ym) => ym ? `${MESES[+ym.slice(5, 7) - 1]}/${ym.slice(2, 4)}` : '';
  const mesNome = (ym) => ym ? `${MESES_NOME[+ym.slice(5, 7) - 1]}/${ym.slice(0, 4)}` : '';
  function mesMais(ym, n) {
    let [y, m] = ym.split('-').map(Number); m += n;
    while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; }
    return `${y}-${z(m)}`;
  }
  /** Converte serial de data do Excel em ISO. */
  function excelData(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 864e5));
      return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
    }
    if (v instanceof Date) return `${v.getFullYear()}-${z(v.getMonth() + 1)}-${z(v.getDate())}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v || ''))) return String(v).slice(0, 10);
    return br2iso(v);
  }

  /* ---------- texto ---------- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const norm = (s) => semAcento(s).toUpperCase().replace(/\s+/g, ' ').trim();
  /** Código de produto normalizado (sem espaços e zeros à esquerda). */
  const normCod = (s) => String(s ?? '').trim().replace(/\s+/g, '').replace(/^0+(?=\d)/, '').toUpperCase();
  /** Número de NF normalizado (somente dígitos, sem zeros à esquerda). */
  const normNF = (s) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '') || String(s ?? '').trim();
  const soDigitos = (s) => String(s || '').replace(/\D/g, '');
  function fmtCNPJ(s) {
    const d = soDigitos(s);
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    return s || '';
  }
  function fmtFone(s) {
    const d = soDigitos(s);
    if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
    if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
    return s || '';
  }
  const uid = (p = 'id') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- DOM ---------- */
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  let tToast = null;
  /** Mensagem rápida. tipo: ok | erro | aviso | info */
  function toast(msg, tipo = 'ok', ms = 3200) {
    const t = $('#toast');
    if (!t) return alert(msg);
    t.className = 'toast show t-' + tipo;
    t.textContent = msg;
    clearTimeout(tToast);
    tToast = setTimeout(() => t.classList.remove('show'), ms);
  }

  /** Abre uma janela modal. Retorna o elemento <dialog>. */
  /** empilhar = true: abre por cima da janela que já está aberta (confirmações dentro de um formulário) */
  function modal(html, { largura = 'm', aoFechar, empilhar = false } = {}) {
    if (!empilhar) fecharModal();
    const d = document.createElement('dialog');
    d.className = 'modal modal-' + largura;
    d.innerHTML = html;
    document.body.appendChild(d);
    d.addEventListener('close', () => { d.remove(); if (aoFechar) aoFechar(); });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-fechar]')) d.close(); });
    d.showModal();
    return d;
  }
  function fecharModal() { $$('dialog.modal').forEach((d) => d.open && d.close()); }

  /** Confirmação amigável (Promise<boolean>). perigo=true deixa o botão vermelho. */
  function confirmar(mensagemHTML, { titulo = 'Confirmar', ok = 'Confirmar', cancelar = 'Cancelar', perigo = false } = {}) {
    return new Promise((res) => {
      let resp = false;
      const d = modal(`<div class="m-h"><h3>${esc(titulo)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
        <div class="m-b">${mensagemHTML}</div>
        <div class="m-f"><button class="btn btn-o" data-fechar>${esc(cancelar)}</button><button class="btn ${perigo ? 'btn-danger' : 'btn-p'}" id="mOk">${esc(ok)}</button></div>`,
        { largura: 's', aoFechar: () => res(resp), empilhar: true });
      $('#mOk', d).onclick = () => { resp = true; d.close(); };
      setTimeout(() => $('#mOk', d)?.focus(), 30);
    });
  }

  /** Baixa um Blob/texto como arquivo. */
  function baixar(nome, conteudo, tipo = 'application/octet-stream') {
    const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /** Abre seletor de arquivos e devolve a lista escolhida. */
  function escolherArquivos(accept, multiplo = false) {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file'; i.accept = accept; i.multiple = multiplo;
      i.onchange = () => res(Array.from(i.files || []));
      i.click();
    });
  }

  /** Liga uma área de "arrastar e soltar" + clique a uma função. */
  function ligarDrop(el, aoReceber, accept) {
    if (!el) return;
    el.addEventListener('click', async () => { const f = await escolherArquivos(accept, true); if (f.length) aoReceber(f); });
    el.addEventListener('keydown', async (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const f = await escolherArquivos(accept, true); if (f.length) aoReceber(f); } });
    ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); }));
    el.addEventListener('drop', (e) => { const f = Array.from(e.dataTransfer?.files || []); if (f.length) aoReceber(f); });
  }

  /** Verifica se uma biblioteca externa (CDN) carregou. */
  function precisa(lib, nome) {
    if (typeof window[lib] === 'undefined') {
      toast(`A biblioteca ${nome} não carregou. Verifique a conexão com a internet e recarregue a página.`, 'erro', 7000);
      return false;
    }
    return true;
  }

  /** Chip colorido de situação. */
  const chip = (txt, cor = 'neu', title = '') => `<span class="chip c-${cor}"${title ? ` title="${esc(title)}"` : ''}>${esc(txt)}</span>`;

  /** Tabela vazia padrão. */
  const vazio = (icone, texto) => `<div class="empty"><div class="e">${icone}</div>${texto}</div>`;

  /* 11/12/2026: no Financeiro só se escreve em LETRA MAIÚSCULA.
     Vale para todo campo de texto (inclusive os que aparecem em janelas), enquanto se digita ou cola.
     Fica de fora só o que tem data-livre (ex.: código do aplicativo da Microsoft). Acentos são mantidos (ç → Ç). */
  const maiuscula = (s) => (s == null ? s : String(s).toLocaleUpperCase('pt-BR'));
  const campoDeTexto = (el) => el && !el.dataset.livre && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'search', ''].includes((el.getAttribute('type') || '').toLowerCase()) && el.inputMode !== 'decimal'));
  const aplicar = (e) => {
    const el = e.target;
    if (!campoDeTexto(el) || e.isComposing) return;
    const v = el.value, M = maiuscula(v);
    if (v === M) return;
    const a = el.selectionStart, b = el.selectionEnd;
    el.value = M;
    try { el.setSelectionRange(a, b); } catch {}
  };
  document.addEventListener('input', aplicar, true);
  document.addEventListener('compositionend', aplicar, true); // teclado do celular que monta a palavra antes
  document.addEventListener('change', aplicar, true);         // preenchimento automático do navegador

  Object.assign(OL, {
    maiuscula, r2, r4, brl, numBR, pct, parseNum, hoje, agoraISO, fmtD, fmtDH, br2iso, addDias, MESES, MESES_NOME,
    mesLbl, mesNome, mesMais, excelData, esc, semAcento, norm, normCod, normNF, soDigitos, fmtCNPJ, fmtFone,
    uid, $, $$, toast, modal, fecharModal, confirmar, baixar, escolherArquivos, ligarDrop, precisa, chip, vazio
  });
})(window.OL);
