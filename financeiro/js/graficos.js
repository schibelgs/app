/* =====================================================================
   SCHIBELGS – FINANCEIRO · graficos.js
   Gráficos em SVG desenhados aqui mesmo (sem biblioteca da internet:
   nenhum dado sai do computador). Valores sempre em centavos.
   Convenção: REALIZADO = barra/linha cheia; PREVISTO = hachurado/tracejado,
   sempre em barra ou linha separada (nunca somado ao realizado).
   ===================================================================== */
(function (OL) {
  'use strict';
  const esc = OL.esc;
  const curto = (c) => {
    const v = Math.abs(c) / 100, s = c < 0 ? '−' : '';
    if (v >= 1e6) return s + 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
    if (v >= 1e3) return s + 'R$ ' + (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
    return s + 'R$ ' + v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  };
  function escala(min, max, n = 5) {
    if (min === max) { max = min + 100; }
    const passoBruto = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(passoBruto)));
    const passo = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((p) => p >= passoBruto) || 10 * mag;
    const ini = Math.floor(min / passo) * passo, fim = Math.ceil(max / passo) * passo;
    const ticks = []; for (let v = ini; v <= fim + passo / 2; v += passo) ticks.push(Math.round(v));
    return { ini, fim, ticks };
  }
  const defs = (cores) => `<defs>${cores.map((c, i) => `<pattern id="hach${i}_${c.replace('#', '')}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${c}" fill-opacity=".14"/><line x1="0" y1="0" x2="0" y2="6" stroke="${c}" stroke-width="2.4"/></pattern>`).join('')}</defs>`;
  const hid = (c, i) => `hach${i}_${c.replace('#', '')}`;
  const legenda = (series) => `<div class="gr-leg">${series.map((s) => `<span><i class="${s.previsto ? 'prev' : ''}" style="--c:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>`;

  /** Barras agrupadas. cfg: { rotulos:[], series:[{nome,cor,valores:[],previsto}] } */
  function barras(el, cfg) {
    const W = 760, H = 280, E = 64, D = 10, T = 12, B = 30;
    const todos = cfg.series.flatMap((s) => s.valores);
    const { ini, fim, ticks } = escala(Math.min(0, ...todos), Math.max(0, ...todos));
    const y = (v) => T + (H - T - B) * (1 - (v - ini) / (fim - ini || 1));
    const n = cfg.rotulos.length, larguraGrupo = (W - E - D) / n, ns = cfg.series.length;
    const lb = Math.max(3, Math.min(22, (larguraGrupo * 0.78) / ns));
    let s = `<svg viewBox="0 0 ${W} ${H}" class="gr" role="img" aria-label="${esc(cfg.titulo || 'gráfico')}">${defs(cfg.series.map((x) => x.cor))}`;
    ticks.forEach((t) => { s += `<line x1="${E}" x2="${W - D}" y1="${y(t)}" y2="${y(t)}" class="gr-grade${t === 0 ? ' zero' : ''}"/><text x="${E - 6}" y="${y(t) + 4}" class="gr-eixo" text-anchor="end">${esc(curto(t))}</text>`; });
    cfg.rotulos.forEach((r, i) => {
      const x0 = E + i * larguraGrupo + (larguraGrupo - lb * ns) / 2;
      cfg.series.forEach((se, k) => {
        const v = se.valores[i] || 0, y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v));
        const fill = se.previsto ? `url(#${hid(se.cor, k)})` : se.cor;
        s += `<rect x="${x0 + k * lb}" y="${y1}" width="${lb - 1}" height="${Math.max(v ? 1 : 0, y2 - y1)}" fill="${fill}"${se.previsto ? ` stroke="${se.cor}" stroke-width="1"` : ''}><title>${esc(r)} · ${esc(se.nome)}: ${esc(OL.fin.brlC(v))}</title></rect>`;
      });
      s += `<text x="${E + i * larguraGrupo + larguraGrupo / 2}" y="${H - 10}" class="gr-eixo" text-anchor="middle">${esc(r)}</text>`;
    });
    el.innerHTML = s + '</svg>' + legenda(cfg.series);
  }

  /** Linhas. cfg: { rotulos:[], series:[{nome,cor,valores:[] (null = sem ponto),previsto}] } */
  function linhas(el, cfg) {
    const W = cfg.W || 760, H = cfg.H || 260, E = 64, D = 14, T = 12, B = 30;
    const todos = cfg.series.flatMap((s) => s.valores.filter((v) => v != null));
    if (!todos.length) { el.innerHTML = OL.vazio('📈', 'Sem dados para o gráfico.'); return; }
    // semZero (fundo de reserva, 11/12/2026): o eixo começa perto do menor valor, para a diferença entre as linhas aparecer
    const lo = Math.min(...todos), hi = Math.max(...todos), folga = Math.max((hi - lo) * 0.15, 100);
    const { ini, fim, ticks } = cfg.semZero ? escala(Math.max(0, lo - folga), hi + folga) : escala(Math.min(0, ...todos), Math.max(0, ...todos));
    const n = cfg.rotulos.length, passo = n > 1 ? (W - E - D) / (n - 1) : 0;
    const x = (i) => E + i * passo, y = (v) => T + (H - T - B) * (1 - (v - ini) / (fim - ini || 1));
    let s = `<svg viewBox="0 0 ${W} ${H}" class="gr" role="img" aria-label="${esc(cfg.titulo || 'gráfico')}">`;
    const fmt = cfg.fmt || curto, fmtV = cfg.fmtV || OL.fin.brlC; // fmt/fmtV: outra unidade no eixo (ex.: % no dashboard, 11/12/2026)
    ticks.forEach((t) => { s += `<line x1="${E}" x2="${W - D}" y1="${y(t)}" y2="${y(t)}" class="gr-grade${t === 0 ? ' zero' : ''}"/><text x="${E - 6}" y="${y(t) + 4}" class="gr-eixo" text-anchor="end">${esc(fmt(t))}</text>`; });
    cfg.rotulos.forEach((r, i) => { if (n <= 12 || i % 2 === 0) s += `<text x="${x(i)}" y="${H - 10}" class="gr-eixo" text-anchor="middle">${esc(r)}</text>`; });
    cfg.series.forEach((se) => {
      const pts = se.valores.map((v, i) => (v == null ? null : [x(i), y(v), v, i])).filter(Boolean);
      if (!pts.length) return;
      s += `<polyline fill="none" stroke="${se.cor}" stroke-width="2.5"${se.previsto ? ' stroke-dasharray="7 5"' : ''} points="${pts.map((p) => p[0] + ',' + p[1]).join(' ')}"/>`;
      pts.forEach((p) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.6" fill="${se.previsto ? '#fff' : se.cor}" stroke="${se.cor}" stroke-width="2"><title>${esc(cfg.rotulos[p[3]])} · ${esc(se.nome)}: ${esc(fmtV(p[2]))}</title></circle>`; });
    });
    el.innerHTML = s + '</svg>' + legenda(cfg.series);
  }

  /** Barras horizontais (ex.: despesas por categoria): realizado e previsto em barras separadas. itens: [{rotulo, realizado, previsto}] */
  function horizontais(el, itens, cores, opc = {}) {
    cores = cores || { realizado: '#C8261B', previsto: '#B86E00' };
    if (!itens.length) { el.innerHTML = OL.vazio('📊', opc.vazio || 'Nenhuma despesa no período.'); return; }
    const max = Math.max(1, ...itens.map((i) => Math.max(i.realizado, i.previsto)));
    el.innerHTML = `<div class="hb">${itens.map((i) => `<div class="hb-l"><span class="hb-r" title="${esc(i.rotulo)}">${esc(i.rotulo)}</span>
      <span class="hb-b"><i style="width:${(100 * Math.max(0, i.realizado)) / max}%;background:${cores.realizado}" title="Realizado ${esc(OL.fin.brlC(i.realizado))}"></i>${i.previsto ? `<i class="prev" style="width:${(100 * i.previsto) / max}%;--c:${cores.previsto}" title="Previsto ${esc(OL.fin.brlC(i.previsto))}"></i>` : ''}</span>
      <span class="hb-v num">${esc(OL.fin.brlC(i.realizado))}${i.previsto ? `<small>+ prev. ${esc(OL.fin.brlC(i.previsto))}</small>` : ''}</span></div>`).join('')}</div>
      ${opc.semLegenda ? '' : legenda([{ nome: opc.realizado || 'Realizado (pago)', cor: cores.realizado }, { nome: 'Previsto (em aberto)', cor: cores.previsto, previsto: true }])}`;
  }

  OL.graf = { barras, linhas, horizontais, curto };
})(window.OL);
