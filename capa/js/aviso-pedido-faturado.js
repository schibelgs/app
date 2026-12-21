/* =====================================================================
   AVISO DO PEDIDO FATURADO · capa/js/aviso-pedido-faturado.js
   Usado por Hipolabor, Labor, Injex e Olimed logo depois de importar a NF.

   Regras confirmadas pelo usuário em 12/12/2026:
   - premissa: o cliente paga cada parcela EM DIA;
   - vencimento em sábado, domingo ou feriado nacional → o cliente paga no
     próximo dia útil (é essa data que decide o mês da comissão);
   - prazo com várias parcelas: cada parcela tem seu vencimento e sua comissão;
   - Olimed: presume 1% onde a tabela não dá a faixa, e você pode digitar outro %
     no próprio aviso (o % digitado vale só para o aviso, não grava nada).
   Este aviso SÓ MOSTRA: não altera nenhum dado nem nenhum cálculo do sistema.

   Ciclos:
   - '27a26' (Hipolabor, Labor): pagamentos do dia 27 ao dia 26 → comissão paga
     no dia 10 do mês seguinte ao fim do ciclo;
   - 'mes' (Injex, Olimed): pagamentos do dia 1 ao fim do mês → comissão paga
     `mesPag` mês(es) depois, no dia `diaPag` (se houver).
   ===================================================================== */
(function () {
  'use strict';
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const z = (n) => String(n).padStart(2, '0');
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pctTxt = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  const iso = (d) => `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
  const dataDe = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fmt = (s) => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—';
  const mesMais = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${z(m)}`; };
  const nomeMes = (ym) => `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(0, 4)}`;

  /* ---------- feriados nacionais (bancos fechados) ---------- */
  function pascoa(y) { // algoritmo de Meeus/Jones/Butcher
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(y, mes - 1, dia));
  }
  const CACHE = {};
  function feriados(y) {
    if (CACHE[y]) return CACHE[y];
    const M = new Map();
    const fixo = (m, d, nome) => M.set(`${y}-${z(m)}-${z(d)}`, nome);
    fixo(1, 1, 'Confraternização Universal'); fixo(4, 21, 'Tiradentes'); fixo(5, 1, 'Dia do Trabalho'); fixo(9, 7, 'Independência');
    fixo(10, 12, 'Nossa Senhora Aparecida'); fixo(11, 2, 'Finados'); fixo(11, 15, 'Proclamação da República'); fixo(12, 25, 'Natal');
    if (y >= 2024) fixo(11, 20, 'Consciência Negra');
    const p = pascoa(y), rel = (dias, nome) => { const d = new Date(p); d.setUTCDate(d.getUTCDate() + dias); M.set(iso(d), nome); };
    rel(-48, 'Carnaval'); rel(-47, 'Carnaval'); rel(-2, 'Sexta-feira Santa'); rel(60, 'Corpus Christi');
    return (CACHE[y] = M);
  }
  /** Próximo dia útil a partir da data (a própria data, se já for útil). */
  function diaUtil(s) {
    const d = dataDe(s); const motivos = [];
    for (let i = 0; i < 15; i++) {
      const k = iso(d), w = d.getUTCDay(), fer = feriados(d.getUTCFullYear()).get(k);
      if (w !== 0 && w !== 6 && !fer) break;
      motivos.push(fer ? `${fmt(k)} é feriado (${fer})` : `${fmt(k)} é ${SEM[w]}`);
      d.setUTCDate(d.getUTCDate() + 1);
    }
    const txt = motivos.filter((m, i) => i === 0 || /feriado/.test(m)).join('; '); // fim de semana: só o 1º dia; feriados: todos
    return { data: iso(d), mudou: motivos.length > 0, motivo: txt };
  }

  /* ---------- ciclo de pagamento da comissão ---------- */
  function recebimento(dataPag, regra) {
    const [y, m, d] = dataPag.split('-').map(Number);
    if (regra.tipo === '27a26') {
      const ciclo = d >= 27 ? mesMais(`${y}-${z(m)}`, 1) : `${y}-${z(m)}`;
      const ini = `${mesMais(ciclo, -1)}-27`, fim = `${ciclo}-26`;
      const pagMes = mesMais(ciclo, 1);
      return { chave: pagMes, data: `${pagMes}-10`, ciclo: `pagamentos de ${fmt(ini).slice(0, 5)} a ${fmt(fim).slice(0, 5)}` };
    }
    const ref = `${y}-${z(m)}`, pagMes = mesMais(ref, regra.mesPag ?? 1);
    return { chave: pagMes, data: regra.diaPag ? `${pagMes}-${z(regra.diaPag)}` : '', ciclo: `pagamentos de ${MESES[m - 1]}` };
  }
  const textoReceb = (r) => r.data ? `${fmt(r.data)}` : nomeMes(r.chave);

  /* ---------- comissão das parcelas com % digitado (Olimed) ---------- */
  function comPorPct(nota, pct) {
    const com = r2((Number(nota.base) || 0) * pct / 100), soma = nota.parcelas.reduce((s, p) => s + (Number(p.valor) || 0), 0) || 1;
    let acum = 0;
    return nota.parcelas.map((p, i) => { const c = i === nota.parcelas.length - 1 ? r2(com - acum) : r2(com * p.valor / soma); acum = r2(acum + c); return c; });
  }

  /* ---------- estilo (próprio, para valer igual nos 4 sistemas) ---------- */
  function estilo() {
    if (document.getElementById('avisoFatCss')) return;
    const st = document.createElement('style'); st.id = 'avisoFatCss';
    st.textContent = `
    dialog.aviso-fat{border:0;border-radius:16px;padding:0;width:min(980px,96vw);max-height:92vh;box-shadow:0 20px 60px rgba(0,0,0,.35);font:14px/1.45 system-ui,'Segoe UI',Roboto,sans-serif;color:#1d2433;overflow:hidden}
    dialog.aviso-fat::backdrop{background:rgba(15,23,42,.45)}
    .aviso-fat .af-topo{display:flex;align-items:center;gap:10px;padding:14px 18px;background:var(--af-cor,#2f6fb3);color:#fff}
    .aviso-fat .af-topo h3{margin:0;font-size:17px;flex:1;min-width:0}
    .aviso-fat .af-topo button{background:rgba(255,255,255,.2);border:0;color:#fff;border-radius:8px;width:32px;height:32px;font-size:18px;cursor:pointer}
    .aviso-fat .af-corpo{padding:14px 18px;overflow:auto;max-height:calc(92vh - 130px)}
    .aviso-fat .af-premissa{background:#eef6ee;border:1px solid #cfe5cf;border-radius:10px;padding:8px 12px;margin-bottom:12px;font-size:13px}
    .aviso-fat .af-nf{border:1px solid #e3e7ef;border-radius:12px;padding:10px 12px;margin-bottom:12px}
    .aviso-fat .af-nf h4{margin:0 0 6px;font-size:15px;overflow-wrap:anywhere}
    .aviso-fat .af-mini{font-size:12px;color:#5b6475}
    .aviso-fat .af-tab{width:100%;overflow-x:auto}
    .aviso-fat table{width:100%;border-collapse:collapse;font-size:13px}
    .aviso-fat th,.aviso-fat td{padding:6px 8px;border-bottom:1px solid #edf0f5;text-align:left;vertical-align:top}
    .aviso-fat th{font-size:12px;color:#5b6475;font-weight:600;background:#f7f9fc}
    .aviso-fat .n{text-align:right;white-space:nowrap}
    .aviso-fat .af-receb{font-weight:700;color:#14632d;white-space:nowrap}
    .aviso-fat .af-resumo{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
    .aviso-fat .af-chip{background:#f1f6ff;border:1px solid #d6e3f8;border-radius:10px;padding:8px 12px}
    .aviso-fat .af-chip b{display:block;font-size:16px;color:#14632d}
    .aviso-fat .af-pct{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 8px;background:#fff8e6;border:1px solid #f0dca8;border-radius:10px;padding:8px 12px}
    .aviso-fat .af-pct input{width:90px;padding:5px 8px;border:1px solid #c9ced8;border-radius:8px;font:inherit}
    .aviso-fat .af-rodape{display:flex;justify-content:flex-end;padding:10px 18px;border-top:1px solid #edf0f5}
    .aviso-fat .af-rodape button{background:var(--af-cor,#2f6fb3);color:#fff;border:0;border-radius:10px;padding:9px 18px;font:inherit;font-weight:600;cursor:pointer}
    @media (max-width:600px){.aviso-fat .af-corpo{padding:10px}.aviso-fat thead{display:none}.aviso-fat tr{display:block;border-bottom:2px solid #e3e7ef;padding:4px 0}.aviso-fat td{display:flex;justify-content:space-between;gap:10px;border:0;padding:3px 2px;text-align:right}.aviso-fat td::before{content:attr(data-l);color:#5b6475;font-size:12px;text-align:left;flex:none}.aviso-fat td>div,.aviso-fat td>span{text-align:right}.aviso-fat td.n{white-space:normal}}`;
    document.head.appendChild(st);
  }

  /**
   * Corpo do aviso (usado no aviso que abre e no quadro fixo da ficha do pedido).
   * opts = { representada, cor, regra:{tipo:'27a26'|'mes', mesPag, diaPag}, regraTxt,
   *          pctEditavel:{ padrao, rotulo } (opcional, Olimed),
   *          notas:[{ numero, cliente, emissao, total, base, pctTxt,
   *                   parcelas:[{ n, venc, valor, com, pagoEm?, confirmada?, receb?:{chave,data,ciclo} }] }] }
   * pagoEm: o cliente já pagou (data real); receb: recebimento já definido pelo sistema (ex.: adiado ou confirmado).
   */
  function montarCorpo(opts, notas, pctDigitado, editavel) {
    const porReceb = new Map();
    const blocos = notas.map((nf) => {
      const coms = pctDigitado != null ? comPorPct(nf, pctDigitado) : nf.parcelas.map((p) => p.com);
      const temAcao = nf.parcelas.some((p) => p.acao); // botão por parcela (ex.: + Recebimento na Olimed)
      const linhas = nf.parcelas.map((p, i) => {
        const u = p.pagoEm ? { data: p.pagoEm, mudou: false } : diaUtil(p.venc);
        const rc = p.receb || recebimento(u.data, opts.regra), com = coms[i];
        const g = porReceb.get(rc.chave) || { r: rc, total: 0, n: 0 }; g.total = r2(g.total + (Number(com) || 0)); g.n++; porReceb.set(rc.chave, g);
        const paga = p.pagoEm ? `<b>${fmt(p.pagoEm)}</b><div class="af-mini">✓ cliente pagou${p.confirmada ? ' · confirmado no relatório' : ''}</div>`
          : u.mudou ? `<b>${fmt(u.data)}</b><div class="af-mini">${esc(u.motivo)} → próximo dia útil</div>` : fmt(u.data);
        return `<tr><td data-l="Parcela">${esc(p.n)}</td><td data-l="Vencimento" class="nowrap">${fmt(p.venc)}</td>
          <td data-l="Cliente paga em"><span>${paga}</span></td>
          <td data-l="Valor" class="n">${brl(p.valor)}</td><td data-l="Comissão" class="n">${com == null ? '—' : brl(com)}</td>
          <td data-l="Comissão entra em"><span><span class="af-receb">${textoReceb(rc)}</span><div class="af-mini">${esc(rc.ciclo)}</div></span></td>${temAcao ? `<td class="n" data-l="">${p.acao || ''}</td>` : ''}</tr>`;
      }).join('');
      const comTot = r2(coms.reduce((s, c) => s + (Number(c) || 0), 0));
      return `<div class="af-nf"><h4>NF ${esc(nf.numero)}${nf.cliente ? ' · ' + esc(nf.cliente) : ''}</h4>
        <div class="af-mini">Faturada em <b>${fmt(nf.emissao)}</b> · total ${brl(nf.total)} · ${nf.parcelas.length} parcela${nf.parcelas.length > 1 ? 's' : ''} · comissão ${brl(comTot)}${pctDigitado != null ? ` (${pctTxt(pctDigitado)}% digitado, sobre ${brl(nf.base)})` : nf.pctTxt ? ` (${esc(nf.pctTxt)})` : ''}</div>
        <div class="af-tab"><table><thead><tr><th>Parcela</th><th>Vencimento</th><th>Cliente paga em</th><th class="n">Valor</th><th class="n">Comissão</th><th>Comissão entra em</th>${temAcao ? '<th></th>' : ''}</tr></thead><tbody>${linhas}</tbody></table></div></div>`;
    }).join('');
    const resumo = [...porReceb.values()].sort((a, b) => a.r.chave.localeCompare(b.r.chave))
      .map((g) => `<div class="af-chip">${g.r.data ? 'Recebe em ' + fmt(g.r.data) : 'Recebe em ' + nomeMes(g.r.chave)}<b>${brl(g.total)}</b><span class="af-mini">${g.n} parcela${g.n > 1 ? 's' : ''} · ${esc(g.r.ciclo)}</span></div>`).join('');
    return `<div class="af-premissa">✅ <b>Premissa:</b> o cliente paga cada parcela em dia. Se o vencimento cair em sábado, domingo ou feriado nacional, conta o próximo dia útil.<div class="af-mini">${esc(opts.regraTxt || '')}</div></div>
      ${editavel ? `<div class="af-pct">🧮 <span>${esc(editavel.rotulo || 'Percentual de comissão')}</span><input id="afPct" inputmode="decimal" placeholder="${esc(pctTxt(editavel.padrao))}" value="${pctDigitado != null ? esc(pctTxt(pctDigitado)) : ''}"> % <span class="af-mini">${pctDigitado != null ? 'vale só para este aviso; não grava nada.' : `vazio = calculado pelo sistema (presume ${esc(pctTxt(editavel.padrao))}% onde a tabela não dá a faixa).`}</span></div>` : ''}
      ${blocos}<h4 style="margin:6px 0 4px">💰 Resumo: quando a comissão entra</h4><div class="af-resumo">${resumo}</div>`;
  }

  /** Mostra o aviso (janela). */
  function mostrar(opts) {
    const notas = (opts.notas || []).filter((n) => n && (n.parcelas || []).length);
    if (!notas.length) return null;
    estilo();
    const dlg = document.createElement('dialog');
    dlg.className = 'aviso-fat';
    if (opts.cor) dlg.style.setProperty('--af-cor', opts.cor);
    const editavel = opts.pctEditavel || null;
    let pctDigitado = null;
    const desenhar = () => {
      dlg.innerHTML = `<div class="af-topo"><h3>🔔 Pedido faturado · ${esc(opts.representada || '')}</h3><button type="button" data-af-fechar title="Fechar">×</button></div>
        <div class="af-corpo">${montarCorpo(opts, notas, pctDigitado, editavel)}</div><div class="af-rodape"><button type="button" data-af-fechar>Entendi</button></div>`;
      const inp = dlg.querySelector('#afPct');
      if (inp) inp.onchange = () => {
        const t = inp.value.trim().replace('%', '');
        const v = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
        const n = v === '' ? null : Number(v);
        pctDigitado = n != null && isFinite(n) && n >= 0 && n <= 100 ? n : null;
        desenhar(); const f = dlg.querySelector('#afPct'); if (f) f.focus();
      };
    };
    desenhar();
    dlg.addEventListener('click', (e) => { if (e.target.closest('[data-af-fechar]')) dlg.close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
  }

  /** Mesmo conteúdo do aviso, como quadro fixo dentro da página (ficha do pedido). Sem campo de %. */
  function html(opts) {
    const notas = (opts.notas || []).filter((n) => n && (n.parcelas || []).length);
    if (!notas.length) return '';
    estilo();
    return `<div class="aviso-fat af-inline"${opts.cor ? ` style="--af-cor:${esc(opts.cor)}"` : ''}>${montarCorpo(opts, notas, null, null)}</div>`;
  }

  window.AvisoFaturado = { mostrar, html, diaUtil, recebimento, feriados };
  /* Previsões dos sistemas (confirmado pelo usuário em 12/12/2026): parcela em aberto conta como paga no próximo dia útil */
  window.diaUtilVenc = (s) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? diaUtil(s).data : s);
})();
