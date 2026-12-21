/* =====================================================================
   busca-inteligente.js — a busca de TODOS os sistemas (14/12/2026, pedido do usuário)
   Carmen's · Hipolabor · Labor · Olimed · Injex · Financeiro

   BUSCA.produtos(lista, texto, opções)   produtos: entende medida, embalagem e abreviação.
       "cateter 16" = tem CATETER e tem o número 16 (16G sim; 160 e C/1600 não).
       Medida vem antes de embalagem: em "agulha 25", 25X7 vem antes de C/25.
       opções: texto(p), codigo(p), campo, base, manter (true = não muda a ordem da lista)
   BUSCA.registros(lista, texto, fn, opções)   clientes, notas, pedidos, lançamentos:
       palavras em qualquer ordem, CNPJ com ou sem pontos, parte do número. Não muda a ordem.
   BUSCA.bate(textoDoItem, texto, solto)   confere um item só.

   Só quando NADA combina exatamente é que entram os parecidos (erro de digitação).
   Nesse caso a lista volta com .aprox = true e a tela avisa, embaixo do campo.
   "base" = a lista sem os filtros da tela: se lá existe resultado exato, não mostra parecidos.

   Listas de escolha de produto e cliente (<datalist>): este arquivo troca a listinha do
   navegador, que só acha o texto na ordem exata, por uma com esta mesma busca.
   Só lê o que já está na tela ou na memória: não grava, não altera e não envia nada.
   ===================================================================== */
(function () {
  'use strict';
  const semAcento = (s) => String(s ?? '').replace(/[µμ]/g, 'u').replace(/\bn[º°]\s*/gi, ' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const digitos = (s) => String(s ?? '').replace(/\D/g, '');
  const menor = (l) => (l.length ? Math.min(...l) : -1);

  function singulares(s) {
    const r = [s];
    if (s.length > 3 && s.endsWith('S')) r.push(s.slice(0, -1));
    if (s.length > 5 && /[RSZL]ES$/.test(s)) r.push(s.slice(0, -2));
    return r;
  }
  /** quantas letras trocadas, faltando, sobrando ou invertidas */
  function distancia(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  function parecida(s, w) {
    if (s.length < 5 || w.length < 4) return false;
    const max = s.length >= 8 ? 2 : 1;
    if (w.length < s.length - max) return false;
    return distancia(s, w) <= max || (w.length > s.length && distancia(s, w.slice(0, s.length)) <= max);
  }

  /* ================== PRODUTOS ================== */
  // palavra por extenso → como aparece abreviada nas tabelas das representadas
  const ABREV = {
    SEGURANCA: ['SEG'], INTRAVENOSO: ['INTRA'], INTRAVENOSA: ['INTRA'], ESTERIL: ['EST', 'ESTER'], HIPODERMICA: ['HIP'], INSULINA: ['INS'],
    VERMELHO: ['VERM'], VERMELHA: ['VERM', 'VERMELHO'], AMARELO: ['AMAR', 'AMA'], AMARELA: ['AMAR', 'AMA', 'AMARELO'], AZUL: ['AZU'], BRANCO: ['BRA'],
    ENDOTRAQUEAL: ['ENDOTRAQ'], MICROPIPETA: ['MICROPIP'], DESCARTAVEL: ['DESC'], PROCEDIMENTO: ['PROC'], REUTILIZAVEL: ['REU'],
    PERFUROCORTANTE: ['PERFURO', 'PERFUROCORT'], ALIVIO: ['ALIV'], LEVINE: ['LEV'], RAQUIDIANA: ['RAQUI'], VALVULA: ['VAL'],
    POLIPROPILENO: ['POLIPROP'], ADULTO: ['ADU', 'ADUL'], PEDIATRICO: ['PED'], INFANTIL: ['INF'], SOLIDOR: ['SOLI', 'SOLID'], PLASTICO: ['PLAST', 'PLAS'],
    NITRILICA: ['NITRIL'], NITRILICO: ['NITRIL'], COMPRIMIDO: ['CPR'], CAPSULA: ['CPS'], AMPOLA: ['AMP'],
    P: ['PEQUENA', 'PEQUENO'], M: ['MEDIA', 'MEDIO'], G: ['GRANDE'], PEQUENA: ['P'], PEQUENO: ['P'], MEDIA: ['M'], MEDIO: ['M'], GRANDE: ['G']
  };
  const IGNORA = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'PARA', 'COM', 'NUMERO', 'TAMANHO']);
  const UNIDADES = 'MCG|MG|KG|ML|UL|UI|MMX|MM|CM|FR|CC|GX|GA|G|L|M|UN|V';
  const limpaProd = (s) => semAcento(s).replace(/(\d),(?=\d)/g, '$1.').replace(/(\d)\s*X\s*(?=\d)/g, '$1X');
  const frases = (t) => t.replace(/\bSEM AGULHA\b/g, 'S/AG').replace(/\bCOM AGULHA\b/g, 'C/AG').replace(/\bSEM BALAO\b/g, 'S/B').replace(/\bCOM BALAO\b/g, 'C/B');

  const semZero = (n) => n.replace(/^0+(?=\d)/, ''); // "05 ML" (Injex) = 5 ML
  // agulha: 25 x 0,70 (Injex) e 25 x 7 (Labor e Olimed) são a mesma medida
  const agulha = (t) => t.replace(/\b(\d{1,2})X([01]\.\d{1,2})(?![\d.])/g, (_, a, b) => a + 'X' + Math.round(b * 1000) / 100);

  const cacheP = new WeakMap();
  function indice(p, nome, cod) {
    const obj = typeof p === 'object' && p;
    let x = obj && cacheP.get(p); if (x && x.nome === nome && x.cod === cod) return x;
    const t = limpaProd(nome), nums = [];
    for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) {
      const antes = t.slice(0, m.index), depois = t.slice(m.index + m[0].length);
      nums.push({ n: semZero(m[0]), un: (depois.match(/^ ?([A-Z]*)/) || [])[1] || '', ag: /AG ?$/.test(antes), // AG3.0 = tamanho da agulha da sutura
        emb: /(?:^|[^A-Z])C\/ ?$|\b(?:CAIXA|CX|PACOTE|PCT|MASTER) COM $/.test(antes) || /^ ?(?:UN|AMP|CPR|CPS|CAPS|FRASCOS?|FR\.? AMP|BISNAGAS?)\b/.test(depois) });
    }
    // "C/", "P/" e "S/" são com, para e sem: não contam como a letra solta C, P ou S (luva P, por exemplo)
    const palavras = t.replace(/\b[CPS]\/ ?/g, ' ').split(/[^A-Z0-9]+/).filter(Boolean);
    const alvo = t.replace(/([CPS]\/) /g, '$1'), fr = agulha(frases(alvo));
    x = { nome, cod, codigo: semAcento(cod), codDig: digitos(cod), alvo: fr === alvo ? alvo : alvo + ' ' + fr, nums, palavras };
    if (obj) cacheP.set(p, x);
    return x;
  }
  function termosProd(q) {
    const partes = frases(limpaProd(q)).replace(/\b\d{1,2}X0\.\d{1,2}(?![\d.])/g, agulha).replace(/(\d)-0\b/g, '$1.0').replace(/([A-Z]{4,})(\d)/g, '$1 $2')
      .replace(new RegExp(`(\\d) (${UNIDADES})(?=[ /]|$)`, 'g'), '$1$2')
      .split(' ').map((s) => s.replace(/^[^A-Z0-9]+|[^A-Z0-9/]+$/g, '')).filter(Boolean);
    const uteis = partes.filter((s) => !IGNORA.has(s));
    return (uteis.length ? uteis : partes).map((s) => {
      const m = s.match(/^(\d+(?:\.\d+)?)([A-Z]*)$/);
      return m ? { s, n: semZero(m[1]), un: m[2] } : { s, composto: /[/]|\dX\d|\d-\d|\d\.\d+\./.test(s) };
    });
  }
  // 0 = igual; 1 = 9 acha 9.0; -1 = não é
  function igualNum(q, n) {
    if (q === n) return 0;
    if (/^[1-9]\d{0,2}\.\d{3}$/.test(q) && q.replace('.', '') === n) return 0; // 5.000 = 5000
    if (q.includes('.')) return n.includes('.') && +q === +n ? 0 : -1;
    return n === q + '.0' ? 1 : -1;
  }
  function pontoCodigo(k, x, solto) {
    if (x.codigo && x.codigo === k.s) return 0;
    if (k.s.length >= 3 && x.codigo.startsWith(k.s)) return 3;
    if (!/[A-Z]/.test(k.s)) {
      const d = digitos(k.s);
      if (d.length >= 4 && x.codDig.startsWith(d)) return x.codDig === d ? 0 : 3;
      if (solto > 1 && d.length >= 3 && x.codDig.includes(d)) return 5;
    }
    return -1;
  }
  function pontoNumero(k, x, solto) {
    const achados = [];
    for (const z of x.nums) {
      const i = igualNum(k.n, z.n);
      if (i >= 0 && (solto > 1 || !k.un || z.un.startsWith(k.un))) achados.push(i + (z.emb ? 2 : z.ag ? 1 : 0));
      else if (solto > 1 && !z.emb && z.n.startsWith(k.n)) achados.push(4);
    }
    return menor(achados);
  }
  function pontoComposto(k, x) {
    let i = -1;
    while ((i = x.alvo.indexOf(k.s, i + 1)) >= 0) {
      const a = x.alvo[i - 1] || ' ', d = x.alvo[i + k.s.length] || ' ';
      if (!(/\d/.test(k.s[0]) && /[\d.]/.test(a)) && !(/\d$/.test(k.s) && /\d/.test(d))) return 0;
    }
    return -1;
  }
  function pontoPalavra(k, x, solto, sozinho) {
    const achados = [];
    for (const s of singulares(k.s)) {
      const abrev = ABREV[s] || [];
      for (const w of x.palavras) {
        if (w === s) achados.push(0);
        else if (abrev.includes(w)) achados.push(1);
        else if (w.startsWith(s) && (s.length > 1 || sozinho || solto)) achados.push(1);
        else if (s.length >= 4 && w.includes(s)) achados.push(3);
        else if (solto && s.length >= 5 && w.length >= 3 && s.startsWith(w)) achados.push(5);
        else if (solto && parecida(s, w)) achados.push(6);
      }
    }
    return menor(achados);
  }
  function pontosProduto(x, ks, solto) {
    let soma = 0;
    for (const k of ks) {
      const c = pontoCodigo(k, x, solto);
      const v = k.n ? pontoNumero(k, x, solto) : k.composto ? pontoComposto(k, x) : pontoPalavra(k, x, solto, ks.length === 1);
      const r = menor([c, v].filter((n) => n >= 0));
      if (r < 0) return -1; soma += r;
    }
    // empate: quem começa com a palavra digitada vem antes ("luva": as luvas antes do kit com luva)
    if (!ks.some((k) => !k.n && x.palavras[0] && singulares(k.s).some((s) => x.palavras[0].startsWith(s)))) soma += 0.5;
    return soma;
  }

  /* ================== REGISTROS (clientes, notas, pedidos, lançamentos) ================== */
  const IGNORA_REG = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
  const ROTULO = new Set(['NF', 'NFE', 'NOTA', 'PEDIDO', 'PED', 'CNPJ', 'CPF']); // "NF 155002": procura só o número
  function termosReg(q) {
    const partes = semAcento(q).replace(/\b(NFE?|PED)(\d{3,})/g, '$1 $2').split(' ').map((s) => s.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '')).filter(Boolean);
    const uteis = partes.filter((s, i) => !IGNORA_REG.has(s) && !(ROTULO.has(s) && /^\d/.test(partes[i + 1] || '')));
    return uteis.length ? uteis : partes;
  }
  function indiceReg(texto) {
    const t = semAcento(texto);
    return { t, palavras: t.split(/[^A-Z0-9]+/).filter(Boolean), grupos: t.match(/\d+/g) || [], juntos: (t.match(/\d[\d.,\-/]*\d/g) || []).map(digitos), compacto: t.replace(/[^A-Z0-9]/g, '') };
  }
  function bateNumero(k, x, solto) {
    const d = digitos(k), semZero = d.replace(/^0+/, '');
    if (k !== d && x.t.includes(k)) return true;
    if (solto) return [...x.grupos, ...x.juntos].some((g) => g.includes(d));
    if (d.length <= 2) return x.grupos.some((g) => g.startsWith(d) || g.replace(/^0+/, '') === semZero);
    const tem = (y) => x.grupos.some((g) => g.includes(y)) || (y.length >= 4 && x.juntos.some((g) => g.includes(y)));
    return tem(d) || (semZero !== d && semZero.length >= 3 && tem(semZero));
  }
  function batePalavra(k, x, solto) {
    return singulares(k).some((s) => (s.length >= 3 ? x.t.includes(s) : x.palavras.some((w) => w.startsWith(s)))
      || (s.length >= 6 && x.compacto.includes(s)) || (solto && x.palavras.some((w) => parecida(s, w))));
  }
  const bateReg = (x, ks, solto) => ks.every((k) => (/^[\d.,\-/]+$/.test(k) ? bateNumero(k, x, solto)
    : batePalavra(k, x, solto) || (/[^A-Z0-9]/.test(k) && k.split(/[^A-Z0-9]+/).filter(Boolean).every((p) => (/^\d+$/.test(p) ? bateNumero(p, x, solto) : batePalavra(p, x, solto))))));

  /* ================== aviso "mais parecidos" embaixo do campo ================== */
  function avisar(campo, aprox) {
    if (!campo) return;
    setTimeout(() => { // depois que a tela terminar de se desenhar
      const inp = typeof campo === 'string' ? document.getElementById(campo) : campo; if (!inp || !inp.isConnected) return;
      const linha = inp.closest('.cab-sec, .filtros, .cat-filtros, .linha-campos') || inp;
      const velho = linha.nextElementSibling; if (velho && velho.classList.contains('busca-aprox')) velho.remove();
      if (!aprox) return;
      const el = document.createElement('div'); el.className = 'busca-aprox'; el.setAttribute('role', 'status');
      el.textContent = 'Não achei exatamente o que você digitou. Estes são os mais parecidos.';
      linha.insertAdjacentElement('afterend', el);
    }, 0);
  }

  const marcar = (lista, aprox, campo) => { avisar(campo, aprox); lista.aprox = aprox; return lista; };
  function produtos(lista, texto, o) {
    o = o || {};
    const fn = o.texto || ((p) => p.nome), cod = o.codigo || ((p) => p.codigo), ks = termosProd(texto);
    if (!ks.length) return marcar([...lista], false, o.campo);
    const buscar = (l, solto) => l.map((p, i) => ({ p, i, v: pontosProduto(indice(p, String(fn(p) ?? ''), String(cod(p) ?? '')), ks, solto) })).filter((r) => r.v >= 0);
    let r = buscar(lista, false), aprox = false;
    if (!r.length && !(o.base && buscar(o.base, false).length)) { r = buscar(lista, 1); if (!r.length) r = buscar(lista, 2); aprox = r.length > 0; }
    if (!o.manter) r.sort((a, b) => a.v - b.v || a.i - b.i);
    return marcar(r.map((z) => z.p), aprox, o.campo);
  }
  function registros(lista, texto, fn, o) {
    o = o || {};
    const ks = termosReg(texto);
    if (!ks.length) return marcar([...lista], false, o.campo);
    const idx = lista.map((p) => indiceReg(fn(p)));
    let r = lista.filter((_, i) => bateReg(idx[i], ks, false)), aprox = false;
    if (!r.length && !(o.base && o.base.some((p) => bateReg(indiceReg(fn(p)), ks, false)))) { r = lista.filter((_, i) => bateReg(idx[i], ks, true)); aprox = r.length > 0; }
    return marcar(r, aprox, o.campo);
  }
  const bate = (textoItem, texto, solto) => { const ks = termosReg(texto); return !ks.length || bateReg(indiceReg(textoItem), ks, !!solto); };
  window.BUSCA = { produtos, registros, bate, avisar };

  /* ================== listas de escolha (<datalist>) ================== */
  const PROD = ['dlProd', 'dlSim', 'dlNeg', 'dlProdutos', 'dlProdutosRel'], CLI = ['dlCli', 'dlClientes'];
  let escolhido = null, caixa = null, dono = null, itens = [], ativo = -1;
  const ehNosso = (el) => el && el.tagName === 'INPUT' && el.dataset.buscaLista;
  function fechar() { if (caixa) caixa.remove(); caixa = null; dono = null; itens = []; ativo = -1; }
  function marcarItem(i) {
    ativo = i;
    caixa.querySelectorAll('.bl-item').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); if (k === i) b.scrollIntoView({ block: 'nearest' }); });
  }
  function abrir(inp, tudo) {
    const dl = document.getElementById(inp.dataset.buscaLista); if (!dl) return fechar();
    const ehProd = PROD.includes(dl.id);
    const ops = [...dl.options].map((op) => ({ valor: op.value, rot: (op.textContent || op.label || '').trim() })).map((op) => {
      const [cod, ...resto] = op.valor.split(' · '), preco = /R\$/.test(op.rot);
      return { ...op, cod: ehProd ? cod : '', busca: ehProd ? resto.join(' ') + (preco ? '' : ' ' + op.rot) : op.valor + ' ' + op.rot };
    });
    const q = tudo ? '' : inp.value;
    const r = ehProd ? produtos(ops, q, { texto: (x) => x.busca, codigo: (x) => x.cod }) : registros(ops, q, (x) => x.busca);
    if (!r.length && !ehProd) return fechar(); // cliente novo: deixa digitar à vontade
    fechar(); dono = inp; itens = r.slice(0, 80);
    caixa = document.createElement('div'); caixa.className = 'bl-caixa'; caixa.setAttribute('role', 'listbox');
    if (r.aprox) { const a = document.createElement('div'); a.className = 'bl-nota'; a.textContent = 'Os mais parecidos:'; caixa.append(a); }
    itens.forEach((x, i) => {
      const b = document.createElement('div'), n = document.createElement('b'); b.className = 'bl-item'; b.setAttribute('role', 'option'); b.dataset.i = i;
      n.textContent = x.valor; b.append(n);
      if (x.rot && x.rot !== x.valor) { const s = document.createElement('small'); s.textContent = x.rot; b.append(s); }
      caixa.append(b);
    });
    if (!r.length || r.length > 80) { const a = document.createElement('div'); a.className = 'bl-nota'; a.textContent = r.length ? `Mostrando 80 de ${r.length}. Digite mais para filtrar.` : 'Nenhum produto encontrado.'; caixa.append(a); }
    (inp.closest('dialog') || document.body).append(caixa);
    const c = inp.getBoundingClientRect(), larg = Math.min(Math.max(c.width, 320), innerWidth - 16), baixo = innerHeight - c.bottom - 12, cima = c.top - 12, sobe = baixo < 200 && cima > baixo;
    Object.assign(caixa.style, { width: larg + 'px', maxHeight: Math.min(340, sobe ? cima : baixo) + 'px' });
    let x = Math.max(8, Math.min(c.left, innerWidth - larg - 8)), y = sobe ? c.top - caixa.offsetHeight - 4 : c.bottom + 4;
    Object.assign(caixa.style, { left: x + 'px', top: y + 'px' });
    const real = caixa.getBoundingClientRect(); // janela com transform muda a origem do fixed
    if (Math.abs(real.left - x) > 1 || Math.abs(real.top - y) > 1) Object.assign(caixa.style, { left: 2 * x - real.left + 'px', top: 2 * y - real.top + 'px' });
    if (ehProd && !tudo && itens.length) marcarItem(0);
  }
  function escolher(i) {
    const inp = dono, x = itens[i]; if (!inp || !x) return;
    fechar(); inp.value = x.valor;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    fechar(); escolhido = { inp, valor: x.valor };
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // o navegador avisa a mesma escolha de novo quando o campo perde o foco ou sai da tela: sem isto o produto entraria em dobro
  window.addEventListener('change', (e) => { if (e.isTrusted && escolhido && e.target === escolhido.inp && e.target.value === escolhido.valor) e.stopImmediatePropagation(); }, true);
  function adotar(e) {
    const t = e.target; if (!t || t.tagName !== 'INPUT') return;
    const id = t.getAttribute('list');
    if (id && (PROD.includes(id) || CLI.includes(id))) { t.dataset.buscaLista = id; t.removeAttribute('list'); t.autocomplete = 'off'; }
  }
  document.addEventListener('focusin', adotar);
  document.addEventListener('input', (e) => { if (e.isTrusted) { escolhido = null; adotar(e); } if (ehNosso(e.target) && e.isTrusted) { if (e.target.value.trim()) abrir(e.target); else fechar(); } });
  document.addEventListener('click', (e) => { if (ehNosso(e.target) && !caixa) abrir(e.target, true); });
  document.addEventListener('mousedown', (e) => {
    if (!caixa) return;
    if (caixa.contains(e.target)) { e.preventDefault(); const b = e.target.closest('.bl-item'); if (b && e.button === 0) escolher(+b.dataset.i); } else if (e.target !== dono) fechar();
  }, true);
  document.addEventListener('focusout', (e) => { if (e.target === dono) fechar(); });
  document.addEventListener('keydown', (e) => {
    if (!caixa || e.target !== dono) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (itens.length) marcarItem((ativo + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length); }
    else if (e.key === 'Enter' && ativo >= 0) { e.preventDefault(); e.stopPropagation(); escolher(ativo); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); }
  }, true);
  window.addEventListener('scroll', (e) => { if (caixa && !caixa.contains(e.target)) fechar(); }, true);
  window.addEventListener('resize', fechar);

  const st = document.createElement('style');
  st.textContent = `.busca-aprox{margin:8px 0 10px;padding:9px 14px;border-left:4px solid #D99A00;border-radius:8px;background:#FFF5DC;color:#6B4A00;font-size:13px;line-height:1.4}
.bl-caixa{position:fixed;z-index:99999;overflow-y:auto;background:#fff;color:#13233A;border:1px solid #C9D3E2;border-radius:10px;box-shadow:0 14px 34px rgba(10,30,70,.22);padding:4px;font-size:13px;text-align:left}
.bl-item{padding:7px 10px;border-radius:7px;cursor:pointer;line-height:1.35}.bl-item b{display:block;font-weight:600}.bl-item small{color:#5B6B80}
.bl-item:hover,.bl-item.on{background:#E5EEFF}.bl-nota{padding:7px 10px;color:#6B4A00;font-size:12px}
@media print{.busca-aprox,.bl-caixa{display:none}}`;
  document.head.append(st);
})();
