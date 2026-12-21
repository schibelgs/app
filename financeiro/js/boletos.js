/* =====================================================================
   SCHIBELGS – FINANCEIRO · boletos.js  (11/12/2026)
   Importar boletos em PDF (aba "A pagar e a receber").
   · Lê tudo AQUI, neste computador (pdf.js + jsQR em bibliotecas/). Nada vai
     para a internet e a senha do PDF não fica guardada.
   · Captura e guarda, para não precisar mais do PDF:
       - código de barras (44 números) e linha digitável (47 ou 48 números),
         do texto do PDF ou lendo o desenho das barras; só aceita se os dígitos
         verificadores conferirem;
       - Pix copia-e-cola do QR Code (só aceita se o CRC do Pix conferir).
   · Valor: o do código de barras. Vencimento: o do boleto bancário (fator de
     vencimento) ou a data do texto; se não achar, o usuário digita.
   · Regra confirmada pelo usuário (11/12/2026): boleto importado fica "a pagar"
     até ele clicar em Pagar (data e conta do pagamento).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $ } = OL;
  const F = OL.fin;

  /* ---------- bibliotecas (carregadas só quando precisa) ---------- */
  const carregados = {};
  const script = (src) => (carregados[src] = carregados[src] || new Promise((ok, erro) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => erro(new Error('não foi possível carregar ' + src)); document.head.appendChild(s);
  }));
  async function bibliotecas() {
    if (!window.pdfjsLib) { await script('bibliotecas/pdf.worker.min.js'); await script('bibliotecas/pdf.min.js'); }
    if (!window.jsQR) await script('bibliotecas/jsQR.js');
  }

  /* ---------- senhas dos PDFs: guardadas SÓ neste navegador (não vão para a pasta nem para o backup) ---------- */
  const CH_SENHAS = 'schibelgs_fin_senhas_pdf';
  const senhasGuardadas = () => { try { const x = JSON.parse(localStorage.getItem(CH_SENHAS) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
  /** "Fatura_122026_JOAO_6831_VISA_001.PDF" → "fatura joao visa"; "Fatura Claro.pdf" → "fatura claro" */
  const modeloDoNome = (nome) => OL.norm(String(nome || '').replace(/\.pdf$/i, '')).replace(/[^a-z]+/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase() || 'pdf';
  function guardarSenha(nome, senha) {
    if (!senha) return;
    const modelo = modeloDoNome(nome), L = senhasGuardadas().filter((s) => s.modelo !== modelo);
    L.unshift({ modelo, senha, em: OL.agoraISO() });
    localStorage.setItem(CH_SENHAS, JSON.stringify(L.slice(0, 30)));
  }
  function esquecerSenha(modelo) { localStorage.setItem(CH_SENHAS, JSON.stringify(senhasGuardadas().filter((s) => s.modelo !== modelo))); }
  const ehErroSenha = (e) => e && (e.name === 'PasswordException' || /password/i.test(e.message || ''));
  /** acha a senha que abre o PDF: sem senha → a digitada → a guardada do mesmo tipo de arquivo → as outras guardadas.
      Devolve { senha, de: 'sem senha' | 'digitada' | 'guardada' }; se nenhuma abrir, lança o erro de senha. */
  async function acharSenha(arq, digitada) {
    await bibliotecas();
    const buf = new Uint8Array(await arq.arrayBuffer()), modelo = modeloDoNome(arq.name), G = senhasGuardadas();
    const tentativas = [['', 'sem senha']];
    if (digitada) tentativas.push([digitada, 'digitada']);
    for (const s of G.filter((s) => s.modelo === modelo).concat(G.filter((s) => s.modelo !== modelo))) if (!tentativas.some((t) => t[0] === s.senha)) tentativas.push([s.senha, 'guardada']);
    let ultimo = null;
    for (const [senha, de] of tentativas) {
      try { const doc = await window.pdfjsLib.getDocument({ data: buf.slice(), password: senha || undefined, isEvalSupported: false, verbosity: 0 }).promise; doc.destroy(); return { senha, de }; }
      catch (e) { if (!ehErroSenha(e)) throw e; ultimo = e; }
    }
    const err = new Error(digitada ? 'senha incorreta' : 'este PDF tem senha (preencha o campo Senha)'); err.name = 'PasswordException'; err.semSenha = !digitada; throw err;
  }
  /** campo "lembrar" + lista para esquecer, usado nas duas importações */
  function htmlLembrar(id) {
    const n = senhasGuardadas().length;
    return `<label class="row mt-s small" style="gap:6px"><input type="checkbox" id="${id}" checked> Lembrar a senha neste computador (arquivos com nome parecido abrem sozinhos)</label>
      <p class="small muted">${n ? `🔑 ${n} senha(s) guardada(s) neste computador · <a href="#" data-senhas>ver ou esquecer</a>` : 'Nenhuma senha guardada ainda.'} As senhas ficam só neste navegador: não vão para a pasta nem para o backup.</p>`;
  }
  function ligarSenhas(d) {
    d.addEventListener('click', (e) => { if (!e.target.closest('[data-senhas]')) return; e.preventDefault(); listaSenhas(); });
  }
  function listaSenhas() {
    const desenha = () => { const L = senhasGuardadas(); return L.length ? `<table class="tbl"><thead><tr><th>Arquivos com nome parecido com</th><th>Guardada em</th><th></th></tr></thead><tbody>${L.map((s) => `<tr><td><b>${esc(s.modelo)}</b></td><td>${OL.fmtD(String(s.em).slice(0, 10))}</td><td class="acoes"><button class="btn btn-o btn-sm" data-esq="${esc(s.modelo)}">Esquecer</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nenhuma senha guardada.</p>'; };
    const d = OL.modal(`<div class="m-h"><h3>🔑 Senhas guardadas</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p class="small muted">A senha nunca aparece aqui. Ela fica só neste navegador e é usada só para abrir os PDFs na importação.</p><div id="snLista">${desenha()}</div></div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 's' });
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-esq]'); if (!b) return; esquecerSenha(b.dataset.esq); OL.db.auditar('senha_pdf_esquecida', b.dataset.esq); $('#snLista', d).innerHTML = desenha(); toast('Senha esquecida.'); });
  }

  /* ---------- dígitos verificadores (padrão FEBRABAN) ---------- */
  const so = (s) => String(s || '').replace(/\D/g, '');
  function mod10(n) { let s = 0, p = 2; for (let i = n.length - 1; i >= 0; i--) { const r = +n[i] * p; s += r > 9 ? Math.floor(r / 10) + (r % 10) : r; p = p === 2 ? 1 : 2; } return (10 - (s % 10)) % 10; }
  function soma11(n) { let s = 0, p = 2; for (let i = n.length - 1; i >= 0; i--) { s += +n[i] * p; p = p === 9 ? 2 : p + 1; } return s; }
  const mod11Banco = (n) => { const r = 11 - (soma11(n) % 11); return r === 0 || r === 10 || r === 11 ? 1 : r; };
  const mod11Arrec = (n) => { const r = soma11(n) % 11; return r === 0 || r === 1 ? 0 : 11 - r; };
  const dvArrec = (b) => (b[2] === '6' || b[2] === '7' ? mod10 : b[2] === '8' || b[2] === '9' ? mod11Arrec : null);

  /** código de barras de 44 números com o dígito geral conferido */
  function barrasValidas(b) {
    if (!/^\d{44}$/.test(b || '')) return false;
    if (b[0] === '8') { const f = dvArrec(b); return !!f && f(b.slice(0, 3) + b.slice(4)) === +b[3]; }
    return mod11Banco(b.slice(0, 4) + b.slice(5)) === +b[4];
  }
  function linhaDasBarras(b) {
    if (b[0] === '8') { const f = dvArrec(b); return [0, 11, 22, 33].map((i) => b.slice(i, i + 11) + f(b.slice(i, i + 11))).join(''); }
    const c1 = b.slice(0, 4) + b.slice(19, 24), c2 = b.slice(24, 34), c3 = b.slice(34, 44);
    return c1 + mod10(c1) + c2 + mod10(c2) + c3 + mod10(c3) + b[4] + b.slice(5, 19);
  }
  /** linha digitável (47 ou 48 números) → código de barras, só se todos os dígitos conferirem */
  function barrasDaLinha(l) {
    l = so(l);
    if (l.length === 48 && l[0] === '8') {
      const blocos = [0, 12, 24, 36].map((i) => l.slice(i, i + 12)), b = blocos.map((x) => x.slice(0, 11)).join(''), f = dvArrec(b);
      if (!f || blocos.some((x) => f(x.slice(0, 11)) !== +x[11])) return null;
      return barrasValidas(b) ? b : null;
    }
    if (l.length === 47) {
      if (mod10(l.slice(0, 9)) !== +l[9] || mod10(l.slice(10, 20)) !== +l[20] || mod10(l.slice(21, 31)) !== +l[31]) return null;
      const b = l.slice(0, 4) + l[32] + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);
      return barrasValidas(b) ? b : null;
    }
    return null;
  }
  function formatarLinha(l) {
    if (l.length === 48) return [0, 12, 24, 36].map((i) => `${l.slice(i, i + 11)}-${l[i + 11]}`).join(' ');
    return `${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`;
  }
  /** o que o próprio código de barras diz: valor (centavos) e, no boleto bancário, o vencimento */
  function dadosDasBarras(b, hoje) {
    if (b[0] === '8') return { tipo: 'arrecadação (contas, tributos)', valor: b[2] === '6' || b[2] === '8' ? +b.slice(4, 15) : 0, vencimento: '' };
    const fator = +b.slice(5, 9);
    let vencimento = '';
    if (fator >= 1000) { // o fator recomeçou em 1000 no dia 22/02/2025: fica a data mais perto de hoje
      const c = [OL.addDias('1997-10-07', fator), OL.addDias('2025-02-22', fator - 1000)], dist = (d) => Math.abs(new Date(d) - new Date(hoje));
      vencimento = dist(c[0]) < dist(c[1]) ? c[0] : c[1];
    }
    return { tipo: 'boleto bancário (banco ' + b.slice(0, 3) + ')', valor: +b.slice(9, 19), vencimento };
  }

  /* ---------- Pix copia-e-cola ---------- */
  function crc16(s) { let c = 0xffff; for (let i = 0; i < s.length; i++) { c ^= s.charCodeAt(i) << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); }
  const pixValido = (p) => typeof p === 'string' && /^000201/.test(p) && p.slice(-8, -4) === '6304' && crc16(p.slice(0, -4)) === p.slice(-4).toUpperCase();
  function emv(p) { const o = {}; let i = 0; while (i + 4 <= p.length) { const id = p.slice(i, i + 2), n = +p.slice(i + 2, i + 4); if (!(n >= 0)) break; o[id] = p.slice(i + 4, i + 4 + n); i += 4 + n; } return o; }

  /* ---------- leitura do desenho: código de barras (Intercalado 2 de 5) ---------- */
  const ITF = { nnwwn: '0', wnnnw: '1', nwnnw: '2', wwnnn: '3', nnwnw: '4', wnwnn: '5', nwwnn: '6', nnnww: '7', wnnwn: '8', nwnwn: '9' };
  function barrasDoDesenho(img, W, H) {
    for (let y = Math.floor(H * 0.3); y < H; y += 2) {
      const runs = []; let cor = null, n = 0;
      for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, esc = img[i] + img[i + 1] + img[i + 2] < 384; if (esc === cor) n++; else { if (cor !== null) runs.push([cor, n]); cor = esc; n = 1; } }
      runs.push([cor, n]);
      for (let s = 0; s + 227 <= runs.length; s++) { // início (4 estreitas) + 22 pares de dígitos (220 faixas) + fim (3)
        if (!runs[s][0]) continue;
        const R = runs.slice(s, s + 227).map((r) => r[1]), mx = Math.max(...R), mn = Math.min(...R);
        if (mx < mn * 1.8) continue;
        const lim = (mx + mn) / 2, t = R.map((w) => (w > lim ? 'w' : 'n'));
        if (t.slice(0, 4).join('') !== 'nnnn' || t.slice(224).join('') !== 'wnn') continue;
        let dig = '';
        for (let k = 4; k < 224; k += 10) {
          const a = ITF[[0, 2, 4, 6, 8].map((j) => t[k + j]).join('')], b = ITF[[1, 3, 5, 7, 9].map((j) => t[k + j]).join('')];
          if (!a || !b) { dig = ''; break; } dig += a + b;
        }
        if (barrasValidas(dig)) return dig;
      }
    }
    return null;
  }
  /** procura um QR Code Pix na página (página inteira e depois em pedaços, de baixo para cima) */
  function pixDoDesenho(cx, W, H) {
    const areas = [[0, 0, W, H]];
    for (const y of [4, 3, 2, 1, 0]) for (const x of [2, 1, 0]) areas.push([Math.round((x * W) / 4), Math.round((y * H) / 6), Math.round(W / 2), Math.round(H / 3)]);
    for (const [x, y, w, h] of areas) {
      const d = cx.getImageData(x, y, Math.min(w, W - x), Math.min(h, H - y));
      const r = window.jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
      if (r && pixValido(r.data)) return { pix: r.data, img: recortarQR(cx, r.location, x, y, W, H) };
    }
    return null;
  }
  /** guarda a imagem do QR Code (recortada do PDF, com margem branca), para escanear depois sem o PDF */
  function recortarQR(cx, loc, ox, oy, W, H) {
    try {
      const P = [loc.topLeftCorner, loc.topRightCorner, loc.bottomLeftCorner, loc.bottomRightCorner];
      const xs = P.map((p) => p.x + ox), ys = P.map((p) => p.y + oy), x0 = Math.min(...xs), y0 = Math.min(...ys), lado = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
      const m = lado * 0.12, sx = Math.max(0, x0 - m), sy = Math.max(0, y0 - m), sw = Math.min(W - sx, lado + 2 * m), sh = Math.min(H - sy, lado + 2 * m);
      const c = document.createElement('canvas'), t = Math.min(320, Math.round(Math.max(sw, sh)));
      c.width = c.height = t; const k = c.getContext('2d'); k.fillStyle = '#fff'; k.fillRect(0, 0, t, t); k.imageSmoothingEnabled = false;
      k.drawImage(cx.canvas, sx, sy, sw, sh, 0, 0, t, t);
      return c.toDataURL('image/png');
    } catch (e) { console.warn('recorte do QR', e); return ''; }
  }

  /* ---------- ler um PDF ---------- */
  function vencimentoDoTexto(texto, barras) {
    const iso = (m) => `${m[3]}-${m[2]}-${m[1]}`;
    const datas = [...texto.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].map(iso).filter(F.ehData);
    const noCodigo = datas.find((d) => barras.includes(d.replace(/-/g, ''))); // a data aparece também dentro do código
    if (noCodigo) return noCodigo;
    const L = texto.split('\n');
    for (let i = 0; i < L.length; i++) {
      if (!/venc|pagar\s*at/i.test(L[i].replace(/\s+/g, ''))) continue;
      for (const j of [i, i + 1, i + 2]) { const m = (L[j] || '').match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/); if (m && F.ehData(iso(m))) return iso(m); }
    }
    return '';
  }
  /** valor a pagar escrito no PDF: junto de "Total a pagar", "Total desta fatura", "Pagamento total", "Valor do documento"
      (na mesma linha ou nas duas seguintes); fica o valor que mais aparece */
  function valorDoTexto(texto) {
    const L = texto.split('\n'), votos = new Map();
    for (let i = 0; i < L.length; i++) {
      if (!/total\s*a\s*pagar|total\s*desta\s*fatura|pagamento\s*total|valor\s*do\s*documento|valor\s*cobrado|valor\s*a\s*pagar/i.test(L[i])) continue;
      for (const j of [i, i + 1, i + 2]) {
        const m = (L[j] || '').match(/R\$\s*([\d.]+,\d{2})/) || (j > i ? null : (L[j] || '').match(/([\d.]+,\d{2})/));
        if (m) { const c = Math.round(OL.parseNum(m[1]) * 100); if (c > 0) { votos.set(c, (votos.get(c) || 0) + 1); break; } }
      }
    }
    return [...votos.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  }
  async function lerPdf(arq, senha, aviso) {
    await bibliotecas();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await arq.arrayBuffer()), password: senha || undefined, isEvalSupported: false, verbosity: 0 }).promise;
    const paginas = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p), itens = (await pg.getTextContent()).items.filter((i) => i.str && i.str.trim());
      const grupos = [];
      for (const i of itens) { const y = i.transform[5], g = grupos.find((g) => Math.abs(g.y - y) < 3); if (g) g.it.push(i); else grupos.push({ y, it: [i] }); }
      paginas.push(grupos.sort((a, b) => b.y - a.y).map((g) => g.it.sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim()).join('\n'));
    }
    const texto = paginas.join('\n');
    // 1) linha digitável escrita no PDF
    let barras = null, como = '', pagBarras = 0;
    const RX = [/(\d{11})\s*-?\s*(\d)\s+(\d{11})\s*-?\s*(\d)\s+(\d{11})\s*-?\s*(\d)\s+(\d{11})\s*-?\s*(\d)/g, /(\d{5})\.?(\d{5})\s+(\d{5})\.?(\d{6})\s+(\d{5})\.?(\d{6})\s+(\d)\s+(\d{14})/g];
    for (let p = 0; p < paginas.length && !barras; p++) for (const rx of RX) for (const m of paginas[p].matchAll(rx)) { const b = barrasDaLinha(m.slice(1).join('')); if (b) { barras = b; como = 'texto do PDF'; pagBarras = p + 1; break; } }
    // linha digitável com pontos e espaços fora do padrão (ex.: fatura de cartão): testa trechos de 47 e 48 números
    for (let p = 0; p < paginas.length && !barras; p++) for (const lin of paginas[p].split('\n')) {
      const n = so(lin); if (n.length < 47) continue;
      for (const tam of [47, 48]) for (let i = 0; i + tam <= n.length && !barras; i++) { const b = barrasDaLinha(n.slice(i, i + tam)); if (b) { barras = b; como = 'texto do PDF'; pagBarras = p + 1; } }
      if (barras) break;
    }
    // 2) Pix escrito no PDF
    let pix = (texto.replace(/\s+/g, '').match(/000201[\x21-\x7e]{20,600}?6304[0-9A-Fa-f]{4}/g) || []).find(pixValido) || null, qrImg = '';
    // 3) desenho: código de barras e QR Code
    const ordem = Array.from({ length: Math.min(doc.numPages, 12) }, (_, i) => i + 1);
    if (pagBarras) ordem.sort((a, b) => (a === pagBarras ? -1 : b === pagBarras ? 1 : 0));
    const desenhar = async (p, escala) => {
      const pg = await doc.getPage(p), vp = pg.getViewport({ scale: escala }), cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      return { cv, cx };
    };
    for (const p of ordem) {
      if (barras && pix) break;
      if (barras && p !== pagBarras) break; // o Pix fica junto do código de barras
      aviso(`página ${p} de ${doc.numPages}`);
      const { cv, cx } = await desenhar(p, 3);
      if (!barras) { const b = barrasDoDesenho(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (b) { barras = b; como = 'desenho do código de barras'; pagBarras = p; } }
      if (barras && !pix) { const q = pixDoDesenho(cx, cv.width, cv.height); if (q) { pix = q.pix; qrImg = q.img; } }
      cv.width = cv.height = 0;
    }
    // QR Code pequeno: tenta de novo com mais zoom na página do código de barras
    for (const escala of [4.5, 6]) {
      if (!barras || pix || !pagBarras) break;
      aviso(`procurando o QR Code Pix (zoom ${escala}x)`);
      const { cv, cx } = await desenhar(pagBarras, escala);
      const q = pixDoDesenho(cx, cv.width, cv.height); if (q) { pix = q.pix; qrImg = q.img; } cv.width = cv.height = 0;
    }
    if (!barras) throw new Error('não achei o código de barras (nem a linha digitável) neste PDF');
    const hoje = OL.hoje(), dd = dadosDasBarras(barras, hoje), px = pix ? emv(pix) : {};
    // valor: o do código de barras; se vier zero (ex.: fatura de cartão, "qualquer valor"), o do Pix; senão, o do texto
    let valor = dd.valor, valorDe = 'código de barras';
    if (!valor && px['54'] && +px['54'] > 0) { valor = Math.round(+px['54'] * 100); valorDe = 'Pix'; }
    if (!valor) { const v = valorDoTexto(texto); if (v) { valor = v; valorDe = 'texto do PDF'; } }
    const fatCartao = barras[0] !== '8' && /fatura do (seu )?cart[aã]o|pagamento m[ií]nimo|total desta fatura/i.test(texto);
    return {
      arquivo: arq.name, barras, linha: linhaDasBarras(barras), como, tipo: dd.tipo, valor, valorDe, qrImg, fatCartao, texto: fatCartao ? texto : '',
      vencimento: dd.vencimento || vencimentoDoTexto(texto, barras), pix, pixRecebedor: (px['59'] || '').trim(),
      descricao: arq.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim().toLocaleUpperCase('pt-BR')
    };
  }

  /* ---------- tela: escolher arquivos ---------- */
  function abrir() {
    if (!OL.lanc.contasAtivas().length) return toast('Cadastre antes a conta do banco (aba Contas).', 'aviso', 5000);
    const d = OL.modal(`<div class="m-h"><h3>📄 Importar boletos (PDF)</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">Os PDFs são lidos aqui mesmo, neste computador. Nada é enviado para a internet. O sistema guarda o código de barras, a linha digitável, o Pix copia-e-cola e uma <b>cópia do PDF</b> (botão "Abrir boleto").</p>
        <div class="field mt-s"><label for="boArq">Boletos em PDF (pode escolher vários) *</label><input id="boArq" type="file" accept="application/pdf,.pdf" multiple></div>
        <div class="field mt-s"><label for="boSenha">Senha do PDF (se algum tiver e ainda não estiver guardada)</label><input id="boSenha" type="password" autocomplete="off" data-livre="1"></div>
        ${htmlLembrar('boLembrar')}
        <p class="small muted mt-s" id="boProg"></p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="boLer">Ler boletos</button></div>`, { largura: 's' });
    ligarSenhas(d);
    $('#boLer', d).onclick = async () => {
      const arqs = [...$('#boArq', d).files];
      if (!arqs.length) return toast('Escolha o PDF do boleto.', 'erro');
      const b = $('#boLer', d), prog = $('#boProg', d), senha = $('#boSenha', d).value;
      b.disabled = true; b.textContent = 'Lendo…';
      const lidos = [], erros = [];
      for (const [i, arq] of arqs.entries()) {
        const aviso = (t) => { prog.textContent = `Lendo ${i + 1} de ${arqs.length}: ${arq.name}${t ? ' · ' + t : ''}…`; };
        aviso('');
        try {
          const achou = await acharSenha(arq, senha), sx = achou.senha;
          if (achou.de === 'digitada' && $('#boLembrar', d).checked) guardarSenha(arq.name, sx);
          const x = await lerPdf(arq, sx, aviso);
          if (achou.de === 'guardada') x.senhaGuardada = true;
          x.bytes = await arq.arrayBuffer(); // cópia do PDF (12/12/2026)
          // fatura de cartão: lê também as compras, para importar junto (a senha só é usada agora)
          if (x.fatCartao && OL.importarFatura) {
            try { aviso('lendo as compras'); x.modFatura = OL.importarFatura.interpretar(await OL.importarFatura.linhasDoPdf(await arq.arrayBuffer(), sx)); x.modFatura.arquivo = arq.name; x.modFatura.boleto = x; x.modFatura.bytes = x.bytes; }
            catch (e) { console.warn('compras da fatura', e); }
          }
          lidos.push(x);
        }
        catch (e) {
          console.error(e);
          const s = ehErroSenha(e);
          erros.push(`${arq.name}: ${s ? (senha ? 'senha incorreta (e nenhuma senha guardada serviu)' : 'este PDF tem senha (preencha o campo Senha)') : e.message || e}`);
        }
      }
      $('#boSenha', d).value = '';
      if (!lidos.length) { prog.textContent = ''; b.disabled = false; b.textContent = 'Ler boletos'; return toast('Nenhum boleto lido. ' + erros.join(' · '), 'erro', 10000); }
      // já estava no sistema sem o PDF: guarda só a cópia
      let copias = 0;
      for (const x of lidos) try { const r = await OL.docs.completarBoleto(x.barras, x.arquivo, x.bytes); if (r && r.ok) { x.copiaAgora = true; copias++; } } catch (e) { console.error(e); erros.push(`${x.arquivo}: ${e.message || e}`); }
      if (copias) { await OL.db.salvar('lancamentos', 'faturas', 'auditoria'); OL.app.render(); }
      d.close();
      conferir(lidos, erros);
    };
  }

  /* ---------- tela: conferir antes de importar ---------- */
  const regFatura = (cartaoId, ref) => DB.faturas.find((f) => f.cartaoId === cartaoId && f.ref === ref && !f.excluido);
  function jaImportado(barras) {
    const l = DB.lancamentos.find((x) => F.ativo(x) && x.boleto && x.boleto.barras === barras); if (l) return { l, b: l.boleto };
    const f = DB.faturas.find((x) => !x.excluido && x.boleto && x.boleto.barras === barras); if (f) return { f, b: f.boleto };
    return null;
  }
  /** cartão desta fatura: o que tem mais palavras do nome no texto do PDF */
  function cartaoDaFatura(texto) {
    const T = OL.norm(texto || ''), L = OL.lanc.cartoesAtivos().map((c) => ({ c, n: OL.norm(c.nome).split(/\s+/).filter((p) => p.length > 2 && T.includes(p)).length }));
    L.sort((a, b) => b.n - a.n);
    return L.length ? L[0].c : null;
  }
  /** fatura do cartão que vence nesta data (senão, a do mês do vencimento) */
  function refDaFatura(cartaoId, venc) {
    const f = F.faturasDoCartao(cartaoId).find((x) => x.vencimento === venc);
    return f ? f.ref : String(venc || '').slice(0, 7);
  }
  const ehBoletoNovo = (b) => ({ barras: b.barras, linha: b.linha, pix: b.pix || '', pixRecebedor: b.pixRecebedor || '', qrImg: b.qrImg || '', arquivo: b.arquivo, lidoDo: b.como, importadoEm: OL.agoraISO() });
  /** guarda os códigos na fatura do cartão; devolve true se mudou algo */
  function guardarNaFatura(cid, ref, x, valor, venc) {
    const agora = OL.agoraISO();
    let r = regFatura(cid, ref);
    if (r && r.boleto && r.boleto.barras === x.barras && (r.boleto.qrImg || !x.qrImg)) return false;
    if (!r) { r = { id: OL.uid('ft'), cartaoId: cid, ref, pagamentos: [], historico: [], criadoEm: agora }; DB.faturas.push(r); }
    r.boleto = { ...ehBoletoNovo(x), valor: valor || 0, vencimento: venc || '' };
    (r.historico = r.historico || []).push({ em: agora, acao: 'códigos do boleto guardados', detalhe: `${x.arquivo}${valor ? ' · ' + F.brlC(valor) : ''}` });
    OL.db.auditar('fatura_boleto_guardado', `${F.cartaoPorId(cid).nome} · ${OL.mesNome(ref)} · ${x.arquivo}`);
    return true;
  }
  const comprasNaFatura = (cid, ref) => DB.lancamentos.filter((l) => F.ativo(l) && l.cartaoId === cid && l.faturaRef === ref).length;
  function conferir(lidos, erros) {
    const contas = OL.lanc.contasAtivas(), conta0 = (contas[0] || {}).id || '', cartoes = OL.lanc.cartoesAtivos();
    const vistos = new Set();
    lidos.forEach((x) => {
      const j = jaImportado(x.barras); x.dup = !!j || vistos.has(x.barras); vistos.add(x.barras);
      x.completar = !!(j && x.qrImg && !j.b.qrImg) ? j : null; // já importado sem a imagem do QR Code: só completa
      x.cartao = x.fatCartao ? cartaoDaFatura(x.texto) : null;
    });
    const optsCat = OL.lanc.optsCategorias('despesa', '');
    const chipValor = (x) => (x.valorDe === 'código de barras' ? '' : OL.chip(x.valor ? 'valor do ' + x.valorDe + ': confira' : 'digite o valor', 'war', x.valorDe === 'texto do PDF' ? 'o código de barras desta fatura vale qualquer valor; o valor veio do texto do PDF' : ''));
    const d = OL.modal(`<div class="m-h"><h3>Conferir boletos</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        ${erros.length ? `<div class="alert a-err">Não foram lidos: ${erros.map(esc).join(' · ')}</div>` : ''}
        ${lidos.map((x, i) => `<div class="card mt-s bo-item"><div class="card-b">
          <div class="row" style="flex-wrap:wrap;gap:6px;align-items:center">
            <label class="row" style="gap:6px;margin-right:auto"><input type="checkbox" id="bOk${i}" ${!x.dup || x.completar ? 'checked' : ''}> <b>${esc(x.arquivo)}</b></label>
            ${x.completar ? OL.chip('já importado: só vou guardar a imagem do QR Code', 'inf') : x.dup ? OL.chip('já importado', 'err') : ''}${x.copiaAgora ? OL.chip('📄 cópia do PDF guardada agora', 'suc') : ''}${x.senhaGuardada ? OL.chip('🔑 aberto com a senha guardada', 'inf') : ''}${OL.chip('código de barras ✓ conferido', 'suc', 'lido do ' + x.como + '; dígitos verificadores conferidos')}${x.pix ? OL.chip('Pix ✓', 'suc', 'QR Code lido; código conferido') : OL.chip('sem Pix', 'neu')}${chipValor(x)}
          </div>
          <p class="small muted mt-s" style="word-break:break-all">${esc(x.tipo)} · linha digitável <b>${esc(formatarLinha(x.linha))}</b>${x.pixRecebedor ? ` · recebedor do Pix: <b>${esc(x.pixRecebedor)}</b>` : ''}</p>
          ${x.fatCartao ? `<div class="alert a-inf mt-s">💳 Este PDF é a <b>fatura de um cartão</b>. As compras dela já entram como despesa pelo cartão; por isso o melhor é guardar os códigos <b>na fatura do cartão</b> (aparecem no "Pagar fatura"), sem lançar outra despesa.</div>
          ${x.modFatura ? `<label class="row mt-s" style="gap:6px"><input type="checkbox" id="bCmp${i}" ${x.cartao && comprasNaFatura(x.cartao.id, refDaFatura(x.cartao.id, x.vencimento)) ? '' : 'checked'}> Importar também as <b>compras</b> desta fatura (${x.modFatura.itens.length} linhas; abre a conferência das compras em seguida)</label>` : ''}
          <div class="field mt-s"><label for="bDest${i}">Onde guardar</label><select id="bDest${i}" data-i="${i}">${x.modFatura ? `<option value="__compras"${x.cartao ? '' : ' selected'}>Na fatura do cartão desta fatura (junto com as compras)</option>` : ''}${cartoes.map((c) => `<option value="${c.id}"${x.cartao && x.cartao.id === c.id ? ' selected' : ''}>Na fatura do cartão ${esc(c.nome)}</option>`).join('')}<option value=""${cartoes.length || x.modFatura ? '' : ' selected'}>Lançar como despesa (boleto) — conta a despesa outra vez</option></select></div>` : ''}
          <div class="form-row" style="flex-wrap:wrap">
            <div class="field" style="flex:2 1 220px;min-width:0"><label for="bD${i}">Descrição *</label><input id="bD${i}" maxlength="80" value="${esc(x.descricao)}"></div>
            <div class="field" style="flex:2 1 200px;min-width:0"><label for="bF${i}">Para quem</label><input id="bF${i}" maxlength="80" value="${esc(x.pixRecebedor)}"></div>
          </div>
          <div class="form-row" style="flex-wrap:wrap">
            <div class="field" style="flex:1 1 130px;min-width:0"><label for="bV${i}">Valor (R$) *</label><input id="bV${i}" inputmode="decimal" value="${x.valor ? F.numC(x.valor) : ''}" ${x.valorDe === 'código de barras' && x.valor ? 'readonly title="valor do código de barras"' : ''}></div>
            <div class="field" style="flex:1 1 150px;min-width:0"><label for="bVc${i}">Vencimento *</label><input id="bVc${i}" type="date" value="${esc(x.vencimento)}"></div>
            <div class="field bo-desp${i}" style="flex:1 1 170px;min-width:0"><label for="bC${i}">Categoria</label><select id="bC${i}"><option value="">— sem categoria —</option>${optsCat}</select></div>
            <div class="field bo-desp${i}" style="flex:1 1 150px;min-width:0"><label for="bN${i}">Pessoal ou empresarial *</label><select id="bN${i}"><option value="">— escolha —</option><option value="pessoal">Pessoal</option><option value="empresarial">Empresarial</option></select></div>
            <div class="field bo-desp${i}" style="flex:1 1 170px;min-width:0"><label for="bCt${i}">Conta que vai pagar *</label><select id="bCt${i}">${OL.lanc.optsContas(conta0)}</select></div>
          </div>
          ${x.vencimento ? '' : '<p class="small mt-s" style="color:#B86E00">⚠️ O vencimento não está escrito em texto neste PDF: digite a data.</p>'}
        </div></div>`).join('')}
        <p class="small muted mt-s">O boleto lançado como despesa fica em "A pagar" até você clicar em <b>Pagar</b>. Só o pagamento mexe no saldo da conta.</p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="bImp">Importar</button></div>`, { largura: 'g' });
    const destino = (i) => { const s = $('#bDest' + i, d); return s ? s.value : ''; };
    const mostrar = (i) => d.querySelectorAll('.bo-desp' + i).forEach((el) => { el.style.display = destino(i) ? 'none' : ''; });
    lidos.forEach((x, i) => { mostrar(i); const s = $('#bDest' + i, d); if (s) s.onchange = () => mostrar(i); });
    $('#bImp', d).onclick = async () => {
      const b = $('#bImp', d); if (b.disabled) return; b.disabled = true;
      try { await importar(); } catch (e) { console.error(e); toast('Não foi possível gravar: ' + (e.message || e), 'erro', 8000); } finally { b.disabled = false; }
    };
    async function importar() {
      const doPdf = new Map(); // lançamento novo → PDF lido
      const novos = [], naFatura = [], completados = [], compras = [];
      lidos.forEach((x, i) => { const c = $('#bCmp' + i, d); if (c && c.checked && x.modFatura) compras.push(x.modFatura); });
      for (const [i, x] of lidos.entries()) {
        if (!$('#bOk' + i, d).checked) continue;
        const nome = `"${x.arquivo}"`;
        if (x.completar) { completados.push(x); continue; }
        const v = { descricao: $('#bD' + i, d).value.trim(), favorecido: $('#bF' + i, d).value.trim(), valor: F.centavos($('#bV' + i, d).value), data: $('#bVc' + i, d).value, categoriaId: $('#bC' + i, d).value, natureza: $('#bN' + i, d).value, contaId: $('#bCt' + i, d).value };
        if (x.valorDe === 'código de barras' && x.valor) v.valor = x.valor;
        if (!F.ehData(v.data)) return toast(`Informe o vencimento de ${nome}.`, 'erro', 6000);
        if (jaImportado(x.barras) || novos.some((n) => n.boleto.barras === x.barras) || naFatura.some((n) => n.x.barras === x.barras)) return toast(`${nome} já foi importado. Desmarque ele.`, 'erro', 6000);
        const cid = destino(i);
        if (cid === '__compras') { if (!compras.includes(x.modFatura)) return toast(`Em ${nome}: para guardar junto com as compras, marque "Importar também as compras".`, 'erro', 7000); continue; } // os códigos vão junto, na importação das compras
        if (cid) { naFatura.push({ x, cid, ref: refDaFatura(cid, v.data), v }); continue; }
        if (!v.descricao) return toast(`Informe a descrição de ${nome}.`, 'erro');
        if (!(v.valor > 0)) return toast(`Informe o valor de ${nome}.`, 'erro');
        if (!v.natureza) return toast(`Escolha pessoal ou empresarial em ${nome}.`, 'erro');
        if (!F.contaPorId(v.contaId)) return toast(`Escolha a conta de ${nome}.`, 'erro');
        const agora = OL.agoraISO();
        novos.push({ id: OL.uid('lc'), tipo: 'despesa', ...v, observacao: '', valorTotal: v.valor, forma: 'boleto', cartaoId: '', faturaRef: '', dataCompra: '', parcela: 1, parcelas: 1, grupo: '',
          pagarManual: true, boleto: ehBoletoNovo(x), historico: [{ em: agora, acao: 'criado', detalhe: `importado do boleto ${x.arquivo}` }], criadoEm: agora, alteradoEm: agora });
        doPdf.set(novos[novos.length - 1], x);
      }
      if (!novos.length && !naFatura.length && !completados.length && !compras.length) return toast('Nenhum boleto marcado para importar.', 'aviso');
      const agora = OL.agoraISO(), msgs = [];
      // primeiro as cópias dos PDFs: se alguma falhar, nada é lançado
      for (const l of novos) l.boleto.copia = await OL.docs.guardarBoleto(l.data, l.boleto.arquivo, doPdf.get(l).bytes);
      for (const n of naFatura) n.copia = await OL.faturaCopia.guardar(n.ref, F.cartaoPorId(n.cid).nome, n.x.arquivo, n.x.bytes);
      DB.lancamentos.push(...novos);
      if (novos.length) { OL.db.auditar('boletos_importados', novos.map((l) => `${l.descricao} · ${F.brlC(l.valor)} · vence ${OL.fmtD(l.data)}`).join(' | ')); msgs.push(`${novos.length} boleto(s) em "A pagar"`); }
      for (const { x, cid, ref, v, copia } of naFatura) { guardarNaFatura(cid, ref, x, v.valor, v.data); OL.faturaCopia.anotar(cid, ref, copia); }
      if (naFatura.length) msgs.push(`códigos guardados em ${naFatura.length} fatura(s) do cartão`);
      for (const x of completados) {
        const j = x.completar; j.b.qrImg = x.qrImg;
        const alvo = j.l || j.f; (alvo.historico = alvo.historico || []).push({ em: agora, acao: 'imagem do QR Code guardada', detalhe: x.arquivo });
        if (j.l) j.l.alteradoEm = agora; else j.f.alteradoEm = agora;
      }
      if (completados.length) msgs.push(`imagem do QR Code guardada em ${completados.length} já importado(s)`);
      if (msgs.length) await OL.db.salvar('lancamentos', 'faturas', 'auditoria');
      d.close();
      if (msgs.length) toast('✓ ' + msgs.join(' · ') + '.', 'ok', 7000);
      OL.app.render();
      // compras da fatura: abre a mesma conferência da aba Cartões
      if (compras.length) { OL.importarFatura.conferir(compras[0]); if (compras.length > 1) toast('Importe as compras das outras faturas uma de cada vez (aba Cartões).', 'aviso', 8000); }
    }
  }

  /* ---------- desenho do código de barras (Intercalado 2 de 5, padrão dos boletos) ---------- */
  function svgBarras(b) {
    if (!/^\d{44}$/.test(b || '')) return '';
    const PAD = Object.fromEntries(Object.entries(ITF).map(([p, dg]) => [dg, p]));
    const N = 1, L = 3, seq = ['n', 'n', 'n', 'n']; // início: barra, espaço, barra, espaço (estreitos)
    for (let i = 0; i < 44; i += 2) { const a = PAD[b[i]], c = PAD[b[i + 1]]; for (let k = 0; k < 5; k++) seq.push(a[k], c[k]); }
    seq.push('w', 'n', 'n'); // fim: barra larga, espaço, barra
    let x = 10, rects = '';
    seq.forEach((t, i) => { const w = t === 'w' ? L : N; if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="50"/>`; x += w; });
    return `<svg class="bo-barras" viewBox="0 0 ${x + 10} 50" preserveAspectRatio="none" role="img" aria-label="código de barras"><rect width="${x + 10}" height="50" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
  }

  /* ---------- códigos e pagamento ---------- */
  async function copiar(txt) {
    try { await navigator.clipboard.writeText(txt); toast('✓ Copiado.'); }
    catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('✓ Copiado.'); }
  }
  function blocoCodigos(b) {
    b = b || {};
    const item = (rot, valor, mostra) => valor ? `<div class="field mt-s"><label>${rot}</label><div class="row" style="gap:6px;align-items:flex-start"><code class="bo-cod">${esc(mostra || valor)}</code><button class="btn btn-o btn-sm" data-copiar="${esc(valor)}" type="button">Copiar</button></div></div>` : '';
    const qr = b.pix ? (b.qrImg ? `<div class="bo-qr"><img src="${esc(b.qrImg)}" alt="QR Code Pix"><span class="small muted">Aponte a câmera do app do banco para pagar com Pix</span></div>`
      : '<p class="small muted mt-s">A imagem deste QR Code não foi guardada (importado antes de 11/12/2026). Importe o PDF de novo para guardar: ele não entra duas vezes.</p>') : '';
    return item('Linha digitável', b.linha, b.linha && formatarLinha(b.linha))
      + (b.barras ? `<div class="field mt-s"><label>Código de barras</label>${svgBarras(b.barras)}<div class="row mt-s" style="gap:6px;align-items:flex-start"><code class="bo-cod">${esc(b.barras)}</code><button class="btn btn-o btn-sm" data-copiar="${esc(b.barras)}" type="button">Copiar</button></div></div>` : '')
      + (b.pix ? item(`Pix copia-e-cola${b.pixRecebedor ? ' · recebedor ' + esc(b.pixRecebedor) : ''}`, b.pix) + qr : '<p class="small muted mt-s">Este boleto não tem QR Code Pix.</p>');
  }
  function ligarCopiar(d) { d.addEventListener('click', (e) => { const c = e.target.closest('[data-copiar]'); if (c) copiar(c.dataset.copiar); }); }
  function codigos(id) {
    const l = DB.lancamentos.find((x) => x.id === id); if (!l || !l.boleto) return;
    const q = l.quitacao;
    const d = OL.modal(`<div class="m-h"><h3>🧾 ${esc(l.descricao)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p class="small muted">${F.brlC(l.valor)} · vence ${OL.fmtD(l.data)} · ${q ? `<b>${F.pagamentoAgendado(l) ? 'pagamento agendado para' : 'pago em'} ${OL.fmtD(q.data)}</b> pela conta ${esc(OL.lanc.nomeConta(q.contaId))}` : '<b>a pagar</b>'}</p>${blocoCodigos(l.boleto)}</div>
      <div class="m-f">${q ? '<button class="btn btn-o" id="bDesf" style="margin-right:auto">' + (F.pagamentoAgendado(l) ? 'Cancelar agendamento' : 'Desfazer pagamento') + '</button>' : '<button class="btn btn-p" id="bPag" style="margin-right:auto">Pagar</button>'}${OL.docs.botaoBoleto(l).replace('btn-sm', '')}<button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 'm' });
    ligarCopiar(d);
    if (q) $('#bDesf', d).onclick = async () => { if (await desfazer(l)) d.close(); };
    else $('#bPag', d).onclick = () => { d.close(); pagar(id); };
  }
  /** data futura no pagamento: avisa e troca o botão para "Agendar pagamento" (14/12/2026) */
  function avisarFutura(d, idData, idOk, idInfo) {
    const ver = () => {
      const v = $(idData, d).value, fut = F.ehData(v) && v > OL.hoje();
      $(idOk, d).textContent = fut ? 'Agendar pagamento' : 'Confirmar pagamento';
      $(idInfo, d).textContent = fut ? `Data futura: fica agendado e só sai da conta em ${OL.fmtD(v)}. Nesse dia passa a contar como pago.` : '';
    };
    $(idData, d).addEventListener('input', ver); $(idData, d).addEventListener('change', ver); ver();
  }
  function pagar(id) {
    const l = DB.lancamentos.find((x) => x.id === id); if (!l || l.quitacao) return;
    const adiant = !F.pagaManual(l);
    const d = OL.modal(`<div class="m-h"><h3>${adiant ? 'Pagar adiantado' : l.forma === 'boleto' ? 'Pagar boleto' : 'Pagar despesa'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p><b>${esc(l.descricao)}</b> · ${F.brlC(l.valor)} · vence ${OL.fmtD(l.data)}</p>
        <div class="form-row"><div class="field"><label for="bpData">Data do pagamento *</label><input id="bpData" type="date" value="${OL.hoje()}"></div>
          <div class="field"><label for="bpConta">Saiu da conta *</label><select id="bpConta">${OL.lanc.optsContas(l.contaId)}</select></div></div>
        ${adiant ? '<p class="small muted mt-s">O valor sai da conta na data do pagamento. Na despesa do mês, continua contando pela data do vencimento.</p>' : ''}
        <p class="small mt-s" id="bpInfo" role="status"></p>
        ${l.boleto ? blocoCodigos(l.boleto) : ''}</div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="bpOk">Confirmar pagamento</button></div>`, { largura: 'm' });
    ligarCopiar(d);
    avisarFutura(d, '#bpData', '#bpOk', '#bpInfo');
    $('#bpOk', d).onclick = async () => {
      const data = $('#bpData', d).value, contaId = $('#bpConta', d).value;
      if (!F.ehData(data)) return toast('Data inválida.', 'erro');
      if (!F.contaPorId(contaId)) return toast('Escolha a conta.', 'erro');
      l.quitacao = { data, contaId, em: OL.agoraISO() };
      if (!adiant) l.contaId = contaId; // a lista mostra a conta de onde o dinheiro saiu
      (l.historico = l.historico || []).push({ em: OL.agoraISO(), acao: data > OL.hoje() ? 'pagamento agendado' : 'pago', detalhe: `${OL.fmtD(data)} · ${OL.lanc.nomeConta(contaId)}` });
      OL.db.auditar(data > OL.hoje() ? 'pagamento_agendado' : adiant ? 'pago_adiantado' : 'boleto_pago', `${l.descricao} · ${F.brlC(l.valor)} · ${OL.fmtD(data)} · ${OL.lanc.nomeConta(contaId)}`);
      await OL.db.salvar('lancamentos', 'auditoria'); d.close(); toast(data > OL.hoje() ? `✓ Pagamento agendado para ${OL.fmtD(data)}.` : '✓ Pagamento registrado.'); OL.app.render();
    };
  }
  async function desfazer(l) {
    if (!l || !l.quitacao) return false;
    const ag = F.pagamentoAgendado(l);
    if (!(await confirmar(`<p>${ag ? 'Cancelar o agendamento' : 'Desfazer o pagamento'} de <b>${esc(l.descricao)}</b> (${ag ? 'marcado para' : 'pago em'} ${OL.fmtD(l.quitacao.data)})?</p><p class="small muted">Ele volta para "A pagar"${F.pagaManual(l) ? '' : ' (agendado)'}${ag ? '' : ' e o valor volta para a conta'}.</p>`, { titulo: ag ? 'Cancelar agendamento' : 'Desfazer pagamento', ok: ag ? 'Sim, cancelar' : 'Desfazer', cancelar: ag ? 'Voltar' : 'Cancelar' }))) return false;
    const antes = l.quitacao; delete l.quitacao;
    (l.historico = l.historico || []).push({ em: OL.agoraISO(), acao: ag ? 'agendamento cancelado' : 'pagamento desfeito', detalhe: `era ${OL.fmtD(antes.data)} · ${OL.lanc.nomeConta(antes.contaId)}` });
    OL.db.auditar('boleto_pagamento_desfeito', `${l.descricao} · era ${OL.fmtD(antes.data)}`, { quitacao: antes });
    await OL.db.salvar('lancamentos', 'auditoria'); toast(ag ? '✓ Agendamento cancelado.' : '✓ Pagamento desfeito.'); OL.app.render();
    return true;
  }

  /** códigos guardados na fatura do cartão */
  function codigosFatura(cartaoId, ref) {
    const r = regFatura(cartaoId, ref), c = F.cartaoPorId(cartaoId); if (!r || !r.boleto || !c) return;
    const f = F.fatura(cartaoId, ref);
    const d = OL.modal(`<div class="m-h"><h3>💳 Fatura ${esc(c.nome)} · ${OL.mesNome(ref)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p class="small muted">vence ${OL.fmtD(f.vencimento)} · total ${F.brlC(f.total)} · falta ${F.brlC(f.restante)}${r.boleto.valor && r.boleto.valor !== f.total ? ` · <b>o PDF dizia ${F.brlC(r.boleto.valor)}</b>` : ''}</p>${blocoCodigos(r.boleto)}</div>
      <div class="m-f">${f.restante > 0 ? '<button class="btn btn-p" id="bfPag" style="margin-right:auto">Pagar fatura</button>' : ''}<button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 'm' });
    ligarCopiar(d);
    if (f.restante > 0) $('#bfPag', d).onclick = () => { d.close(); OL.cartoes.abrirPagamento(cartaoId, ref); };
  }
  const boletoDaFatura = (cartaoId, ref) => { const r = regFatura(cartaoId, ref); return r && r.boleto ? r.boleto : null; };

  function init() { $('#prImportar').onclick = abrir; }
  OL.boletos = { init, abrir, lerPdf, conferir, codigos, pagar, desfazer, avisarFutura, acharSenha, guardarSenha, htmlLembrar, ligarSenhas, listaSenhas, modeloDoNome, codigosFatura, guardarNaFatura, boletoDaFatura, blocoCodigos, ligarCopiar, svgBarras, barrasValidas, barrasDaLinha, linhaDasBarras, formatarLinha, dadosDasBarras, pixValido, emv };
})(window.OL);
