/* =====================================================================
   SCHIBELGS – FINANCEIRO · cartoes-analise.js  (Dashboard analítico, 11/12/2026)
   Camada SÓ DE LEITURA sobre os dados que já existem (cartões, compras,
   parcelas, faturas e pagamentos). Não cria cadastro, não grava compras e não
   muda as regras de fechamento/vencimento: toda fatura vem de OL.fin.fatura(),
   e cada compra já está na fatura certa pelo faturaRef que o sistema calculou.
   Grava só a configuração dos alertas (DB.config.dashCartoes).
   Regras confirmadas pelo usuário em 11/12/2026:
   - "Gastos no mês atual" = compras das faturas que vencem neste mês (mês da fatura).
   - Alertas: limite 70% e 90%; aumento ≥ 20% sobre a média; vencimento em até 3 dias;
     concentração > 80% num cartão. Todos configuráveis (botão ⚙ Alertas).
   - "Redução significativa das parcelas" usa 20% (o mesmo do aumento), também configurável.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;
  const AZUL = '#192F5F', AZUL2 = '#4A6FB5', VERDE = '#1F7A5C', VERM = '#C0392B', LAR = '#FD752D', AMAR = '#B86E00';
  const CORES_CARTAO = ['#192F5F', '#FD752D', '#1F7A5C', '#7B3FA0', '#B86E00', '#1F6A91', '#C0392B'];
  const PADRAO = { lim1: 70, lim2: 90, aumento: 20, dias: 3, conc: 80, reducao: 20 };
  const CH_FILTRO = 'schibelgs_fin_dash_filtro';
  let filtro = (() => { try { return { cartao: '', per: '6', de: '', ate: '', calYm: '', pModo: 'abertas', pRest: '', ...JSON.parse(localStorage.getItem(CH_FILTRO) || '{}') }; } catch { return { cartao: '', per: '6', de: '', ate: '', calYm: '', pModo: 'abertas', pRest: '' }; } })();
  const guardaFiltro = () => { try { localStorage.setItem(CH_FILTRO, JSON.stringify(filtro)); } catch { /* sem espaço: segue só na memória */ } };
  const cfg = () => ({ ...PADRAO, ...((DB.config && DB.config.dashCartoes) || {}) });

  /* ---------- dados (sempre a partir do que existe) ---------- */
  const brl = (c) => F.brlC(c);
  const pct = (x) => (x == null || !isFinite(x) ? '—' : `${x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
  const ativos = () => DB.cartoes.filter((c) => F.ativo(c) && c.ativo !== false);
  const sel = () => ativos().filter((c) => !filtro.cartao || c.id === filtro.cartao);
  const valD = (l) => (l.tipo === 'receita' ? -l.valor : l.valor); // receita no cartão = estorno/crédito
  const ehParc = (l) => (l.parcelas || 1) > 1;
  const compraDe = (l) => l.dataCompra || l.data;
  const instituicao = (c) => c.banco || c.emissor || '—';
  const lancCartao = (cid) => DB.lancamentos.filter((l) => F.ativo(l) && l.cartaoId === cid && l.faturaRef);
  /** fatura que recebe as compras de hoje (regra de fechamento do próprio cartão, já existente) */
  const refAberta = (c, hoje) => F.refDaCompra(c, hoje);
  /** o que está em aberto no cartão (igual à aba Cartões): soma do que falta pagar em todas as faturas */
  const usado = (c, hoje) => F.soma(F.faturasDoCartao(c.id, hoje).filter((x) => x.restante > 0), (x) => x.restante);
  function periodo(hoje) {
    const ym = hoje.slice(0, 7);
    if (filtro.per === 'pers' && /^\d{4}-\d\d$/.test(filtro.de) && /^\d{4}-\d\d$/.test(filtro.ate)) return filtro.de <= filtro.ate ? { de: filtro.de, ate: filtro.ate } : { de: filtro.ate, ate: filtro.de };
    const n = { atual: 1, 3: 3, 6: 6, 12: 12 }[filtro.per] || 6;
    return { de: OL.mesMais(ym, 1 - n), ate: ym };
  }
  const mesesEntre = (de, ate) => { const o = []; for (let m = de; m <= ate && o.length < 240; m = OL.mesMais(m, 1)) o.push(m); return o; };
  const PER_NOME = { atual: 'mês atual', 3: 'últimos 3 meses', 6: 'últimos 6 meses', 12: 'últimos 12 meses', pers: 'período personalizado' };
  const nomePer = (p) => (filtro.per === 'pers' ? (p.de === p.ate ? OL.mesNome(p.de) : `${OL.mesLbl(p.de)} a ${OL.mesLbl(p.ate)}`) : PER_NOME[filtro.per] || '');
  /** utilização em uma data: o que já tinha sido comprado até ela e ainda não tinha sido pago até ela */
  function usadoEm(c, d, hoje) {
    let u = 0;
    for (const f of F.faturasDoCartao(c.id, hoje)) {
      const comprado = F.soma(f.itens.filter((l) => compraDe(l) <= d), valD), pago = F.soma(f.pagamentos.filter((p) => p.data <= d), (p) => p.valor);
      u += Math.max(0, comprado - pago);
    }
    return u;
  }
  /** compras parceladas agrupadas (todas as parcelas da mesma compra) */
  function grupos(cs, hoje) {
    const G = new Map();
    for (const c of cs) for (const l of lancCartao(c.id)) {
      if (!ehParc(l) || l.tipo === 'receita') continue;
      const desc = String(l.descricao || '').replace(/\s*\(?\d{1,2}\s*\/\s*\d{1,2}\)?\s*$/, '').trim();
      const k = l.grupo ? 'g:' + l.grupo : ['s', c.id, OL.norm(desc), compraDe(l), l.parcelas].join('|');
      if (!G.has(k)) G.set(k, { c, desc, data: compraDe(l), n: l.parcelas, ls: [] });
      G.get(k).ls.push(l);
    }
    return [...G.values()].map((g) => {
      const ls = g.ls.sort((a, b) => (a.parcela || 0) - (b.parcela || 0)), ra = refAberta(g.c, hoje);
      const vp = ls[ls.length - 1].valor, maxK = Math.max(...ls.map((l) => l.parcela || 1)), ultimo = ls.find((l) => (l.parcela || 1) === maxK);
      // parcelas que ainda não existem no sistema (ex.: importadas só até a fatura do PDF). Só contam como "a pagar"
      // as que cairiam numa fatura que ainda não fechou; se a fatura já fechou e a parcela não veio, ela não está lá.
      let faltam = 0;
      for (let i = 1; i <= g.n - maxK; i++) if (F.datasFatura(g.c, OL.mesMais(ultimo.faturaRef, i)).fechamento > hoje) faltam++;
      const naoPagas = ls.filter((l) => F.fatura(g.c.id, l.faturaRef, hoje).status !== 'paga');
      const atual = ls.find((l) => l.faturaRef === ra) || [...ls].reverse().find((l) => l.faturaRef <= ra);
      const refUlt = g.n > maxK ? OL.mesMais(ultimo.faturaRef, g.n - maxK) : ultimo.faturaRef;
      const total = ls.length === g.n ? F.soma(ls, (l) => l.valor) : Math.max(...ls.map((l) => l.valorTotal || 0), vp * g.n);
      return { ...g, ls, vp, total, estimado: ls.length !== g.n, k: atual ? atual.parcela || 1 : 0, restantes: naoPagas.length + faltam,
        comprometido: F.soma(naoPagas, (l) => l.valor) + faltam * vp, ultimaVenc: F.datasFatura(g.c, refUlt).vencimento, refUlt, naoPagas, faltam, projetada: g.n > maxK };
    });
  }

  /* ---------- gráfico de barras empilhadas (local: realizado cheio, previsto hachurado) ---------- */
  function pilhas(el, rotulos, meses, series, titulo) {
    const W = Math.max(480, Math.round((el.clientWidth || 796) - 36)), H = 270, E = 64, D = 10, T = 12, B = 30;
    const tot = rotulos.map((_, i) => F.soma(series, (s) => Math.max(0, s.valores[i] || 0)));
    const max = Math.max(1, ...tot);
    const passoB = max / 5, mag = Math.pow(10, Math.floor(Math.log10(passoB))), passo = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((p) => p >= passoB);
    const fim = Math.ceil(max / passo) * passo, y = (v) => T + (H - T - B) * (1 - v / fim), n = rotulos.length, lg = (W - E - D) / n, lb = Math.min(46, lg * 0.66);
    let s = `<svg viewBox="0 0 ${W} ${H}" class="gr" role="img" aria-label="${esc(titulo)}"><defs>${series.map((se, k) => `<pattern id="ad${k}${se.cor.slice(1)}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="${se.cor}" stroke-width="3"/></pattern>`).join('')}</defs>`;
    for (let v = 0; v <= fim + 1; v += passo) s += `<line x1="${E}" x2="${W - D}" y1="${y(v)}" y2="${y(v)}" class="gr-grade${v === 0 ? ' zero' : ''}"/><text x="${E - 6}" y="${y(v) + 4}" class="gr-eixo" text-anchor="end">${esc(OL.graf.curto(v))}</text>`;
    rotulos.forEach((r, i) => {
      const x = E + i * lg + (lg - lb) / 2; let base = 0;
      s += `<g class="ad-barra" data-mes="${meses[i]}" tabindex="0" role="button" aria-label="${esc(r)}: ${esc(brl(tot[i]))}. Ver detalhes">`;
      s += `<rect x="${E + i * lg}" y="${T}" width="${lg}" height="${H - T - B}" fill="transparent"/>`;
      series.forEach((se, k) => { const v = Math.max(0, se.valores[i] || 0); if (!v) return; const y1 = y(base + v), y2 = y(base);
        s += `<rect x="${x}" y="${y1}" width="${lb}" height="${Math.max(1, y2 - y1)}" fill="${se.previsto ? `url(#ad${k}${se.cor.slice(1)})` : se.cor}"${se.previsto ? ` stroke="${se.cor}"` : ''}><title>${esc(r)} · ${esc(se.nome)}: ${esc(brl(v))}</title></rect>`; base += v; });
      s += `</g><text x="${E + i * lg + lg / 2}" y="${H - 10}" class="gr-eixo" text-anchor="middle">${esc(r)}</text>`;
    });
    el.innerHTML = s + `</svg><div class="gr-leg">${series.map((se) => `<span><i class="${se.previsto ? 'prev' : ''}" style="--c:${se.cor}"></i>${esc(se.nome)}</span>`).join('')}<span class="muted">· clique numa barra para ver os detalhes</span></div>`;
  }

  /* ---------- detalhes (ao clicar nos indicadores e nas barras) ---------- */
  function detalhe(titulo, cab, linhas, rodape) {
    OL.modal(`<div class="m-h"><h3>${esc(titulo)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><div class="tbl-wrap" style="max-height:60vh">${linhas.length ? `<table><thead><tr>${cab.map((h) => `<th${/^\$/.test(h) ? ' class="num"' : ''}>${esc(h.replace(/^\$/, ''))}</th>`).join('')}</tr></thead><tbody>
        ${linhas.map((ln) => `<tr>${ln.map((v, i) => `<td${/^\$/.test(cab[i]) ? ' class="num"' : ''} data-r="${esc(cab[i].replace(/^\$/, ''))}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table>` : OL.vazio('📄', 'Nada para mostrar.')}</div>${rodape ? `<p class="small muted mt-s">${rodape}</p>` : ''}</div>
      <div class="m-f"><button class="btn btn-p" data-fechar>Fechar</button></div>`, { largura: 'l' });
  }
  const linhaFat = (c, f) => [esc(c.nome), esc(OL.mesNome(f.ref)), OL.fmtD(f.fechamento), OL.fmtD(f.vencimento), brl(f.total), brl(f.pago), brl(f.restante), chip(f)];
  const CAB_FAT = ['Cartão', 'Fatura', 'Fecha', 'Vence', '$Total', '$Pago', '$Falta', 'Situação'];
  const x0ym = (h) => h.slice(0, 7);
  const ROT = { 'sem compras': ['sem compras', 'neu'], aberta: ['aberta', 'inf'], fechada: ['fechada · a pagar', 'war'], vencida: ['vencida', 'err'], parcial: ['paga em parte', 'war'], paga: ['paga', 'suc'] };
  const chip = (f) => OL.chip(OL.cartoes.textoFatura(f), OL.cartoes.faturaAgendada(f) ? 'inf' : (ROT[f.status] || [0, 'neu'])[1], F.textoPagamentos(f));
  const linhaItem = (l) => [OL.fmtD(compraDe(l)), esc(OL.lanc.descricaoComParcela(l)), esc((F.cartaoPorId(l.cartaoId) || {}).nome || ''), esc(OL.mesNome(l.faturaRef)), brl(valD(l))];
  const CAB_ITEM = ['Compra', 'Descrição', 'Cartão', 'Fatura', '$Valor'];

  /* ---------- tela ---------- */
  let ctx = null; // cálculos da última renderização (usados pelos detalhes)
  function calcular() {
    const hoje = OL.hoje(), ym = hoje.slice(0, 7), cs = sel(), P = periodo(hoje), meses = mesesEntre(P.de, P.ate), C = cfg();
    const porC = cs.map((c, i) => {
      const fats = F.faturasDoCartao(c.id, hoje), fa = F.faturaAtual(c, hoje), u = usado(c, hoje);
      const futuras = fats.filter((f) => f.vencimento > fa.vencimento && f.restante > 0);
      const parcAbertas = lancCartao(c.id).filter((l) => ehParc(l) && l.tipo !== 'receita' && l.faturaRef >= fa.ref && F.fatura(c.id, l.faturaRef, hoje).status !== 'paga');
      const noPer = lancCartao(c.id).filter((l) => l.faturaRef >= P.de && l.faturaRef <= P.ate && l.tipo !== 'receita');
      return { c, cor: CORES_CARTAO[i % CORES_CARTAO.length], fats, fa, u, futuras, parcAbertas, noPer, mesAtual: F.fatura(c.id, ym, hoje),
        limite: c.limite || 0, disp: c.limite ? Math.max(0, c.limite - u) : null, uso: c.limite ? (100 * u) / c.limite : null,
        gastoPer: F.soma(noPer, (l) => l.valor) };
    });
    const comLim = porC.filter((x) => x.limite);
    const k = {
      mesAtual: F.soma(porC, (x) => x.mesAtual.total),
      faturaAtual: F.soma(porC, (x) => x.fa.restante),
      futuras: F.soma(porC, (x) => F.soma(x.futuras, (f) => f.restante)),
      parcelas: F.soma(porC, (x) => F.soma(x.parcAbertas, (l) => l.valor)),
      limite: F.soma(comLim, (x) => x.limite), usadoLim: F.soma(comLim, (x) => x.u),
      parcPer: F.soma(porC, (x) => F.soma(x.noPer.filter(ehParc), (l) => l.valor)),
      vistaPer: F.soma(porC, (x) => F.soma(x.noPer.filter((l) => !ehParc(l)), (l) => l.valor)),
    };
    k.disp = F.soma(comLim, (x) => x.disp); k.uso = k.limite ? (100 * k.usadoLim) / k.limite : null;
    // média mensal: só meses do período com fatura já fechada
    const totMes = (m, soFechadas) => F.soma(porC, (x) => { const f = F.fatura(x.c.id, m, hoje); return !soFechadas || f.fechamento <= hoje ? f.total : 0; });
    // conta a partir do 1º mês com fatura no sistema (antes disso não havia dado, não é mês sem gasto)
    const primeiro = porC.flatMap((x) => x.fats.map((f) => f.ref)).sort()[0] || x0ym(hoje);
    const fechados = meses.filter((m) => m >= primeiro && porC.some((x) => F.fatura(x.c.id, m, hoje).fechamento <= hoje));
    k.mesesMedia = fechados.length; k.media = fechados.length ? Math.round(F.soma(fechados, (m) => totMes(m, true)) / fechados.length) : null;
    // próximos 12 meses (comprometimento futuro), a partir da fatura aberta de hoje
    const ra0 = cs.length ? cs.map((c) => refAberta(c, hoje)).sort()[0] : ym;
    const prox = mesesEntre(ra0, OL.mesMais(ra0, 11));
    const futuro = prox.map((m) => { let parc = 0, vista = 0; for (const x of porC) for (const l of F.fatura(x.c.id, m, hoje).itens) { if (l.tipo === 'receita') continue; if (ehParc(l)) parc += l.valor; else vista += l.valor; } return { m, parc, vista }; });
    return { hoje, ym, cs, P, meses, C, porC, comLim, k, totMes, fechados, prox, futuro, ra0 };
  }

  function insights(x) {
    const { k, porC, C, hoje, futuro, fechados, totMes, P } = x, al = [], ins = [];
    // alertas de limite
    for (const p of porC) if (p.uso != null) {
      if (p.uso >= C.lim2) al.push(['err', `🔴 <b>${esc(p.c.nome)}</b> usa <b>${pct(p.uso)}</b> do limite (acima de ${C.lim2}%). Disponível: ${brl(p.disp)}.`]);
      else if (p.uso >= C.lim1) al.push(['war', `🟠 <b>${esc(p.c.nome)}</b> usa <b>${pct(p.uso)}</b> do limite (acima de ${C.lim1}%).`]);
    }
    // vencimento próximo
    const ate = new Date(new Date(hoje).getTime() + C.dias * 864e5).toISOString().slice(0, 10);
    for (const p of porC) for (const f of p.fats) if (f.restante > 0 && f.vencimento >= hoje && f.vencimento <= ate) {
      const d = Math.round((new Date(f.vencimento) - new Date(hoje)) / 864e5);
      al.push(['war', `⏰ Fatura <b>${esc(p.c.nome)}</b> de ${esc(OL.mesNome(f.ref))} vence ${d === 0 ? '<b>hoje</b>' : d === 1 ? '<b>amanhã</b>' : `em <b>${d} dias</b>`} (${OL.fmtD(f.vencimento)}): falta pagar ${brl(f.restante)}.`]);
    }
    for (const p of porC) for (const f of p.fats) if (f.vencida) al.push(['err', `⛔ Fatura <b>${esc(p.c.nome)}</b> de ${esc(OL.mesNome(f.ref))} venceu em ${OL.fmtD(f.vencimento)} e falta pagar ${brl(f.restante)}.`]);
    // aumento sobre a média histórica: fatura deste mês × média das fechadas anteriores (até 6)
    const ym = x.ym, ant = []; for (let i = 1; i <= 6; i++) { const m = OL.mesMais(ym, -i); if (porC.some((p) => p.fats.some((f) => f.ref === m))) ant.push(totMes(m, true)); }
    const atual = totMes(ym, false);
    if (ant.length >= 2) { const med = F.soma(ant, (v) => v) / ant.length; if (med > 0 && atual > med * (1 + C.aumento / 100)) al.push(['err', `📈 A fatura de ${esc(OL.mesNome(ym))} (${brl(atual)}) está <b>${pct((100 * (atual - med)) / med)} acima</b> da média dos ${ant.length} meses anteriores (${brl(Math.round(med))}).`]); }
    // concentração
    const totPer = F.soma(porC, (p) => p.gastoPer);
    if (porC.length > 1 && totPer > 0) for (const p of porC) { const sh = (100 * p.gastoPer) / totPer; if (sh > C.conc) al.push(['war', `🎯 <b>${pct(sh)}</b> dos gastos do período estão no cartão <b>${esc(p.c.nome)}</b> (acima de ${C.conc}%).`]); }

    // insights
    if (porC.length && totPer > 0) { const m = [...porC].sort((a, b) => b.gastoPer - a.gastoPer)[0]; ins.push(`💳 Maior volume de gastos no período: <b>${esc(m.c.nome)}</b>, ${brl(m.gastoPer)} (${pct((100 * m.gastoPer) / totPer)} do total).`); }
    const cl = porC.filter((p) => p.uso != null).sort((a, b) => b.uso - a.uso)[0];
    if (cl) ins.push(`📊 Maior comprometimento do limite: <b>${esc(cl.c.nome)}</b>, ${pct(cl.uso)} usado (${brl(cl.u)} de ${brl(cl.limite)}).`);
    else if (porC.length) ins.push('📊 Nenhum cartão tem limite cadastrado: cadastre o limite (Cartões › Editar cartão) para ver a utilização.');
    const topo = [...futuro].filter((f) => f.parc + f.vista > 0).sort((a, b) => b.parc + b.vista - (a.parc + a.vista)).slice(0, 3);
    if (topo.length) ins.push(`🗓️ Faturas futuras mais altas (já comprado): ${topo.map((f) => `<b>${esc(OL.mesNome(f.m))}</b> ${brl(f.parc + f.vista)}`).join(' · ')}.`);
    if (fechados.length >= 4) {
      const v = fechados.map((m) => totMes(m, true)), h = Math.floor(v.length / 2), a1 = F.soma(v.slice(0, h), (z) => z) / h, a2 = F.soma(v.slice(h), (z) => z) / (v.length - h);
      const d = a1 ? (100 * (a2 - a1)) / a1 : 0;
      ins.push(Math.abs(d) < 5 ? `➡️ Gastos estáveis no período (variação de ${pct(d)} entre a 1ª e a 2ª metade).` : d > 0 ? `↗️ Tendência de <b>alta</b>: a média das faturas subiu ${pct(d)} da 1ª para a 2ª metade do período.` : `↘️ Tendência de <b>queda</b>: a média das faturas caiu ${pct(-d)} da 1ª para a 2ª metade do período.`);
    } else ins.push(`ℹ️ Dados insuficientes para a tendência: são precisos pelo menos 4 meses com fatura fechada no período (há ${fechados.length}).`);
    const G = grupos(x.cs, hoje).filter((g) => g.restantes > 0).sort((a, b) => b.comprometido - a.comprometido).slice(0, 3);
    if (G.length) ins.push(`🧾 Parceladas que mais comprometem os próximos meses: ${G.map((g) => `<b>${esc(g.desc)}</b> (${brl(g.comprometido)} em ${g.restantes}x, até ${OL.mesLbl(g.refUlt)})`).join(' · ')}.`);
    const red = []; for (let i = 1; i < futuro.length; i++) { const a = futuro[i - 1].parc, b = futuro[i].parc; if (a > 0 && b < a * (1 - C.reducao / 100)) red.push(`<b>${esc(OL.mesNome(futuro[i].m))}</b> (parcelas ${brl(a)} → ${brl(b)})`); }
    if (red.length) ins.push(`✅ Meses com redução das parcelas (mais de ${C.reducao}%): ${red.slice(0, 4).join(' · ')}.`);
    return { al, ins, P };
  }

  function render() {
    const el = $('#adConteudo'); if (!el) return;
    if (!ativos().length) { el.innerHTML = `<div class="card">${OL.vazio('💳', 'Nenhum cartão cadastrado ainda. Cadastre um cartão ou importe a fatura em PDF na aba Cartões.')}</div>`; return; }
    if (filtro.cartao && !ativos().some((c) => c.id === filtro.cartao)) filtro.cartao = '';
    const x = ctx = calcular(), { k, porC, P, hoje } = x, I = insights(x);
    const kp = (id, lbl, val, hint, cls = '') => `<button type="button" class="ad-kpi ${cls}" data-kpi="${id}"><span class="lbl">${lbl}</span><span class="val">${val}</span>${hint ? `<span class="hint">${hint}</span>` : ''}</button>`;
    const semLim = porC.filter((p) => !p.limite).length;
    const usoCls = k.uso == null ? '' : k.uso >= x.C.lim2 ? 'k-err' : k.uso >= x.C.lim1 ? 'k-war' : 'k-ok';
    el.innerHTML = `
      <div class="card ad-filtros">
        <div class="field"><label for="adCartao">Cartão</label><select id="adCartao"><option value="">Todos os cartões</option>${ativos().map((c) => `<option value="${c.id}"${c.id === filtro.cartao ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></div>
        <div class="field"><span class="lbl-f">Período</span><div class="ad-seg" role="group" aria-label="Período">${[['atual', 'Mês atual'], ['3', '3 meses'], ['6', '6 meses'], ['12', '12 meses'], ['pers', 'Personalizado']].map(([v, t]) => `<button type="button" data-per="${v}" class="${filtro.per === v ? 'on' : ''}" aria-pressed="${filtro.per === v}">${t}</button>`).join('')}</div></div>
        ${filtro.per === 'pers' ? `<div class="field"><label for="adDe">De</label><input type="month" id="adDe" value="${esc(filtro.de || P.de)}"></div><div class="field"><label for="adAte">Até</label><input type="month" id="adAte" value="${esc(filtro.ate || P.ate)}"></div>` : ''}
        <p class="small muted ad-per">Período: <b>${esc(nomePer(P))}</b>${filtro.per === 'pers' ? '' : ` (${OL.mesLbl(P.de)} a ${OL.mesLbl(P.ate)})`}, pelo mês da fatura.</p>
      </div>
      ${I.al.length ? `<div class="ad-alertas">${I.al.map(([c, t]) => `<div class="alert a-${c}">${t}</div>`).join('')}</div>` : ''}
      <h2 class="ad-sec">Situação hoje</h2>
      <div class="ad-kpis">
        ${kp('mesAtual', `Gastos no mês atual`, brl(k.mesAtual), `faturas que vencem em ${esc(OL.mesNome(x.ym))}`, 'k-inf')}
        ${kp('faturaAtual', 'Fatura atual', brl(k.faturaAtual), 'falta pagar na fatura "da vez"', 'k-inf')}
        ${kp('futuras', 'Faturas futuras', brl(k.futuras), 'depois da fatura atual, já comprado', 'k-inf')}
        ${kp('parcelas', 'Parcelas a vencer', brl(k.parcelas), 'parcelas em faturas não pagas', 'k-war')}
        ${kp('limite', 'Limite total', k.limite ? brl(k.limite) : '—', semLim ? `${semLim} cartão(ões) sem limite cadastrado` : 'soma dos limites', 'k-inf')}
        ${kp('disp', 'Limite disponível', k.limite ? brl(k.disp) : '—', k.limite ? `em uso ${brl(k.usadoLim)}` : 'cadastre o limite do cartão', 'k-ok')}
        ${kp('uso', 'Utilização dos limites', pct(k.uso), `alertas em ${x.C.lim1}% e ${x.C.lim2}%`, usoCls)}
      </div>
      <h2 class="ad-sec">No período · ${esc(nomePer(P))}</h2>
      <div class="ad-kpis ad-kpis-3">
        ${kp('media', 'Média mensal de gastos', k.media == null ? '—' : brl(k.media), k.media == null ? 'dados insuficientes: nenhuma fatura fechada no período' : `${k.mesesMedia} mês(es) com fatura fechada`, 'k-inf')}
        ${kp('parcPer', 'Compras parceladas', brl(k.parcPer), (k.parcPer + k.vistaPer) ? `${pct((100 * k.parcPer) / (k.parcPer + k.vistaPer))} do total` : 'sem compras no período', 'k-war')}
        ${kp('vistaPer', 'Compras à vista', brl(k.vistaPer), (k.parcPer + k.vistaPer) ? `${pct((100 * k.vistaPer) / (k.parcPer + k.vistaPer))} do total` : 'sem compras no período', 'k-ok')}
      </div>

      <h2 class="ad-sec">Cartão a cartão</h2>
      <div class="ad-cartoes">${porC.map((p) => `<div class="card ad-cc" style="--cc:${p.cor}">
        <div class="ad-cc-h"><div class="ad-cc-t"><b>💳 ${esc(p.c.nome)}</b>${p.c.prioritario ? '<span class="chip c-war" title="Cartão prioritário">⭐ prioritário</span>' : ''}</div><small>${instituicao(p.c) !== '—' && OL.norm(instituicao(p.c)) !== OL.norm(p.c.nome) ? esc(instituicao(p.c)) + ' · ' : ''}fecha dia ${p.c.diaFechamento} · vence dia ${p.c.diaVencimento}</small></div>
        ${p.limite ? `<div class="ad-lim"><i style="width:${Math.min(100, p.uso)}%;background:${p.uso >= x.C.lim2 ? VERM : p.uso >= x.C.lim1 ? AMAR : VERDE}"></i></div><p class="small">${pct(p.uso)} do limite usado</p>` : '<p class="small muted">Sem limite cadastrado.</p>'}
        <dl class="ad-dl">
          <dt>Limite total</dt><dd>${p.limite ? brl(p.limite) : '—'}</dd>
          <dt>Limite disponível</dt><dd class="pos">${p.limite ? brl(p.disp) : '—'}</dd>
          <dt>Fatura atual (${esc(OL.mesLbl(p.fa.ref))})</dt><dd>${brl(p.fa.restante || p.fa.total)} ${chip(p.fa)}</dd>
          <dt>Em compras parceladas</dt><dd>${brl(F.soma(p.parcAbertas, (l) => l.valor))}</dd>
          <dt>Parcelas futuras</dt><dd>${p.parcAbertas.filter((l) => l.faturaRef > p.fa.ref).length}</dd>
        </dl></div>`).join('')}</div>

      <h2 class="ad-sec">Gráficos</h2>
      <div class="ad-graficos">
        <div class="card"><div class="card-h"><div><h3>1 · Evolução das faturas</h3><p>Fechadas, em andamento e previstas (só o que já foi comprado, ex.: parcelas).</p></div></div><div id="adG1"></div><div id="adG1t" class="small"></div></div>
        <div class="card"><div class="card-h"><div><h3>2 · Gastos por cartão</h3><p>No período, com a participação de cada cartão.</p></div></div><div id="adG2"></div></div>
        <div class="card"><div class="card-h"><div><h3>3 · Comprometimento futuro</h3><p>Próximas 12 faturas: quanto já está comprometido e o peso das parcelas.</p></div></div><div id="adG3"></div></div>
        <div class="card"><div class="card-h"><div><h3>4 · À vista × parceladas</h3><p>Volume no período.</p></div></div><div id="adG4"></div></div>
        <div class="card ad-larga"><div class="card-h"><div><h3>5 · Utilização dos limites</h3><p>% do limite em uso no fim de cada mês (o que já tinha sido comprado e ainda não tinha sido pago). Alertas em ${x.C.lim1}% e ${x.C.lim2}%.</p></div></div><div id="adG5"></div></div>
      </div>

      <h2 class="ad-sec">Insights financeiros</h2>
      <div class="card"><ul class="ad-ins">${I.ins.map((t) => `<li>${t}</li>`).join('') || '<li class="muted">Sem dados suficientes.</li>'}</ul></div>

      <h2 class="ad-sec">Calendário das faturas</h2>
      <div class="card" id="adCal"></div>

      <h2 class="ad-sec">Compras parceladas</h2>
      <div class="card" id="adParc"></div>`;
    graficos(x); calendario(x); parceladas(x);
  }

  function graficos(x) {
    const { porC, meses, hoje, prox, futuro, comLim } = x;
    // G1: meses do período + próximas 3 faturas previstas
    const fimG1 = OL.mesMais(x.ra0 > x.P.ate ? x.ra0 : x.P.ate, 3), mG1 = mesesEntre(x.P.de, fimG1).slice(-15);
    const fech = [], anda = [], prev = [];
    for (const m of mG1) { let a = 0, b = 0, c = 0; for (const p of porC) { const f = F.fatura(p.c.id, m, hoje), ra = refAberta(p.c, hoje); if (f.fechamento <= hoje) a += f.total; else if (m === ra) b += f.total; else c += f.total; } fech.push(a); anda.push(b); prev.push(c); }
    if (!fech.concat(anda, prev).some((v) => v)) $('#adG1').innerHTML = OL.vazio('📈', 'Dados insuficientes: nenhuma fatura no período.');
    else pilhas($('#adG1'), mG1.map(OL.mesLbl), mG1, [{ nome: 'Fechadas', cor: AZUL, valores: fech }, { nome: 'Em andamento', cor: AZUL2, valores: anda }, { nome: 'Previstas', cor: LAR, valores: prev, previsto: true }], 'Evolução das faturas');
    const fechV = mG1.map((m, i) => [m, fech[i]]).filter(([m, v]) => v > 0 && porC.some((p) => F.fatura(p.c.id, m, hoje).fechamento <= hoje));
    if (fechV.length >= 2) { const [ma, va] = fechV[fechV.length - 2], [mb, vb] = fechV[fechV.length - 1], d = va ? (100 * (vb - va)) / va : 0;
      $('#adG1t').innerHTML = `<p class="${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲ subiu' : '▼ desceu'} ${pct(Math.abs(d))}: ${esc(OL.mesNome(mb))} ${brl(vb)} × ${esc(OL.mesNome(ma))} ${brl(va)}</p>`; }
    // G2
    const totPer = F.soma(porC, (p) => p.gastoPer);
    OL.graf.horizontais($('#adG2'), porC.filter((p) => p.gastoPer).sort((a, b) => b.gastoPer - a.gastoPer).map((p) => ({ rotulo: `${p.c.nome} · ${pct((100 * p.gastoPer) / totPer)}`, realizado: p.gastoPer, previsto: 0 })), { realizado: AZUL, previsto: LAR }, { semLegenda: true, vazio: 'Nenhuma compra no período.' });
    // G3
    if (!futuro.some((f) => f.parc + f.vista)) $('#adG3').innerHTML = OL.vazio('🗓️', 'Nada comprometido nas próximas faturas.');
    else pilhas($('#adG3'), prox.map(OL.mesLbl), prox, [{ nome: 'Parcelas', cor: VERM, valores: futuro.map((f) => f.parc) }, { nome: 'À vista (fatura ainda aberta)', cor: AZUL, valores: futuro.map((f) => f.vista) }], 'Comprometimento futuro');
    // G4
    const t4 = x.k.parcPer + x.k.vistaPer;
    OL.graf.horizontais($('#adG4'), t4 ? [{ rotulo: `À vista · ${pct((100 * x.k.vistaPer) / t4)}`, realizado: x.k.vistaPer, previsto: 0 }, { rotulo: `Parceladas · ${pct((100 * x.k.parcPer) / t4)}`, realizado: x.k.parcPer, previsto: 0 }] : [], { realizado: AZUL, previsto: LAR }, { semLegenda: true, vazio: 'Nenhuma compra no período.' });
    const hb = $('#adG4 .hb-l:nth-child(2) .hb-b i'); if (hb) hb.style.background = VERM;
    // G5
    if (!comLim.length) { $('#adG5').innerHTML = OL.vazio('📊', 'Nenhum cartão com limite cadastrado. Cadastre o limite em Cartões › Editar cartão.'); return; }
    const m5 = meses.length >= 2 ? meses : mesesEntre(OL.mesMais(x.ym, -5), x.ym), fimM = (m) => (m >= x.ym ? hoje : F.fimMes(m));
    OL.graf.linhas($('#adG5'), { titulo: 'Utilização dos limites', W: Math.max(480, Math.round(($('#adG5').clientWidth || 796) - 36)), H: 270, fmt: (v) => `${Math.round(v)}%`, fmtV: (v) => pct(v), rotulos: m5.map(OL.mesLbl), series: [
      ...comLim.map((p) => ({ nome: p.c.nome, cor: p.cor, valores: m5.map((m) => (100 * usadoEm(p.c, fimM(m), hoje)) / p.limite) })),
      { nome: `Alerta ${x.C.lim1}%`, cor: AMAR, previsto: true, valores: m5.map(() => x.C.lim1) }, { nome: `Alerta ${x.C.lim2}%`, cor: VERM, previsto: true, valores: m5.map(() => x.C.lim2) }] });
  }

  function calendario(x) {
    const { porC, hoje, C } = x, ym = /^\d{4}-\d\d$/.test(filtro.calYm) ? filtro.calYm : x.ym;
    const ate = new Date(new Date(hoje).getTime() + C.dias * 864e5).toISOString().slice(0, 10);
    const ev = [];
    for (const p of porC) for (const ref of [OL.mesMais(ym, -1), ym, OL.mesMais(ym, 1), OL.mesMais(ym, 2)]) {
      const f = F.fatura(p.c.id, ref, hoje);
      if (f.fechamento.slice(0, 7) === ym) ev.push({ d: f.fechamento, tipo: 'fecha', p, f });
      if (f.vencimento.slice(0, 7) === ym) ev.push({ d: f.vencimento, tipo: 'vence', p, f });
    }
    ev.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.tipo === 'fecha' ? -1 : 1));
    const vencem = ev.filter((e) => e.tipo === 'vence'), totMes = F.soma(vencem, (e) => e.f.total), falta = F.soma(vencem, (e) => e.f.restante);
    const sit = (e) => (e.tipo === 'fecha' ? (e.d > hoje ? OL.chip('vai fechar', 'inf') : OL.chip('fechou', 'neu'))
      : e.f.status === 'paga' ? chip(e.f) : e.f.vencida ? OL.chip('vencida', 'err') : e.d <= ate && e.d >= hoje ? OL.chip('vence logo', 'war') : e.f.fechamento > hoje ? OL.chip('aberta', 'inf') : OL.chip('fechada · pendente', 'war'));
    $('#adCal').innerHTML = `<div class="ad-cal-nav"><button class="btn btn-o btn-sm" data-cal="-1" aria-label="Mês anterior">‹</button><b>${esc(OL.mesNome(ym))}</b><button class="btn btn-o btn-sm" data-cal="1" aria-label="Próximo mês">›</button>${ym !== x.ym ? '<button class="btn btn-o btn-sm" data-cal="0">Hoje</button>' : ''}
        <span class="small muted">Vence no mês: <b>${brl(totMes)}</b>${falta && falta !== totMes ? ` · falta pagar ${brl(falta)}` : ''}${ym > x.ym ? ' (projetado com o que já foi comprado)' : ''}</span></div>
      <div class="tbl-wrap">${ev.length ? `<table><thead><tr><th>Dia</th><th>Evento</th><th>Cartão</th><th>Fatura</th><th class="num">Total</th><th class="num">Falta pagar</th><th>Situação</th><th></th></tr></thead><tbody>
        ${ev.map((e) => `<tr class="${e.d === hoje ? 'destaque' : ''}"><td class="nowrap" data-r="Dia">${OL.fmtD(e.d)}</td><td data-r="Evento">${e.tipo === 'fecha' ? '🔒 Fechamento' : '💸 Vencimento'}</td><td data-r="Cartão">${esc(e.p.c.nome)}</td><td data-r="Fatura">${esc(OL.mesNome(e.f.ref))}</td>
          <td class="num" data-r="Total">${brl(e.f.total)}</td><td class="num" data-r="Falta pagar">${e.tipo === 'vence' ? brl(e.f.restante) : ''}</td><td data-r="Situação">${sit(e)}</td>
          <td class="acoes">${e.f.itens.length ? `<button class="btn btn-o btn-sm" data-calver="${e.p.c.id}|${e.f.ref}">${e.f.fechamento > hoje ? 'Compras que entrarão' : 'Compras'} (${e.f.itens.length})</button>` : ''}</td></tr>`).join('')}
      </tbody></table>` : OL.vazio('🗓️', 'Nenhum fechamento ou vencimento neste mês.')}</div>
      <p class="small muted mt-s">Cada compra está na fatura definida pelo dia de fechamento do próprio cartão (a mesma regra da aba Cartões).</p>`;
  }

  function parceladas(x) {
    const { hoje, P } = x;
    let G = grupos(x.cs, hoje);
    if (filtro.pModo === 'abertas') G = G.filter((g) => g.restantes > 0);
    else G = G.filter((g) => g.data.slice(0, 7) >= P.de && g.data.slice(0, 7) <= P.ate);
    const faixa = { 1: [1, 1], '2-3': [2, 3], '4-6': [4, 6], '7+': [7, 999], 0: [0, 0] }[filtro.pRest];
    if (faixa) G = G.filter((g) => g.restantes >= faixa[0] && g.restantes <= faixa[1]);
    G.sort((a, b) => b.comprometido - a.comprometido || (a.data < b.data ? 1 : -1));
    $('#adParc').innerHTML = `<div class="ad-filtros ad-filtros-in">
        <div class="field"><label for="adPModo">Mostrar</label><select id="adPModo"><option value="abertas"${filtro.pModo === 'abertas' ? ' selected' : ''}>Com parcelas a pagar</option><option value="periodo"${filtro.pModo === 'periodo' ? ' selected' : ''}>Compradas no período (${esc(nomePer(P))})</option></select></div>
        <div class="field"><label for="adPRest">Parcelas restantes</label><select id="adPRest">${[['', 'Todas'], ['1', '1 parcela'], ['2-3', '2 a 3'], ['4-6', '4 a 6'], ['7+', '7 ou mais'], ['0', 'Quitadas']].map(([v, t]) => `<option value="${v}"${filtro.pRest === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <p class="small muted">${G.length} compra(s) · comprometido ${brl(F.soma(G, (g) => g.comprometido))}</p></div>
      <div class="tbl-wrap" style="max-height:560px">${G.length ? `<table><thead><tr><th>Descrição</th><th>Cartão</th><th>Compra</th><th class="num">Valor total</th><th class="num">Parcelas</th><th class="num">Parcela</th><th class="num">Atual</th><th class="num">Restam</th><th class="num">Comprometido</th><th>Última</th></tr></thead><tbody>
        ${G.map((g) => `<tr><td data-r="Descrição">${esc(g.desc)}</td><td data-r="Cartão">${esc(g.c.nome)}</td><td class="nowrap" data-r="Compra">${OL.fmtD(g.data)}</td>
          <td class="num" data-r="Valor total">${g.estimado ? '<span title="Nem todas as parcelas estão no sistema: valor da parcela × quantidade">≈ </span>' : ''}${brl(g.total)}</td><td class="num" data-r="Parcelas">${g.n}x</td><td class="num" data-r="Parcela">${brl(g.vp)}</td>
          <td class="num" data-r="Atual">${g.k ? `${g.k}/${g.n}` : 'a começar'}</td><td class="num" data-r="Restam">${g.restantes}</td><td class="num" data-r="Comprometido"><b class="${g.comprometido ? 'neg' : 'pos'}">${brl(g.comprometido)}</b></td>
          <td class="nowrap" data-r="Última">${esc(OL.mesLbl(g.refUlt))} · ${OL.fmtD(g.ultimaVenc)}${g.projetada ? ` <span class="muted" title="A última parcela ainda não está lançada: data prevista">(prev.)</span>` : ''}</td></tr>`).join('')}
      </tbody></table>` : OL.vazio('🧾', 'Nenhuma compra parcelada com esses filtros.')}</div>
      <p class="small muted mt-s">"Restam" e "Comprometido" contam as parcelas em faturas ainda não pagas e as que ainda não foram lançadas (quando a fatura em PDF só trouxe até certa parcela).</p>`;
  }

  /* ---------- detalhes dos indicadores ---------- */
  function verKpi(id) {
    const x = ctx; if (!x) return;
    const { porC, hoje, P } = x;
    ({
      mesAtual: () => detalhe(`Faturas que vencem em ${OL.mesNome(x.ym)}`, CAB_FAT, porC.map((p) => linhaFat(p.c, p.mesAtual))),
      faturaAtual: () => detalhe('Fatura atual de cada cartão', CAB_FAT, porC.map((p) => linhaFat(p.c, p.fa)), 'Fatura "da vez": a mais antiga ainda não paga; se todas estão pagas, a que está aberta hoje.'),
      futuras: () => detalhe('Faturas futuras (depois da atual)', CAB_FAT, porC.flatMap((p) => p.futuras.map((f) => linhaFat(p.c, f)))),
      parcelas: () => detalhe('Parcelas em faturas não pagas', CAB_ITEM, porC.flatMap((p) => p.parcAbertas).sort((a, b) => (a.faturaRef < b.faturaRef ? -1 : 1)).map(linhaItem)),
      limite: () => detalhe('Limites', ['Cartão', '$Limite', '$Em uso', '$Disponível', '$Uso'], porC.map((p) => [esc(p.c.nome), p.limite ? brl(p.limite) : '—', brl(p.u), p.limite ? brl(p.disp) : '—', pct(p.uso)]), 'Em uso = o que falta pagar em todas as faturas do cartão (igual à aba Cartões).'),
      disp: () => verKpi('limite'), uso: () => verKpi('limite'),
      media: () => detalhe(`Total por mês · ${nomePer(P)}`, ['Mês', '$Total', 'Situação'], x.meses.map((m) => [esc(OL.mesNome(m)), brl(x.totMes(m, false)), x.fechados.includes(m) ? 'entra na média' : 'fatura ainda não fechada']), x.k.media == null ? 'Dados insuficientes: nenhuma fatura fechada no período.' : `Média = soma das faturas fechadas ÷ ${x.k.mesesMedia} mês(es).`),
      parcPer: () => detalhe(`Compras parceladas · ${nomePer(P)}`, CAB_ITEM, porC.flatMap((p) => p.noPer.filter(ehParc)).map(linhaItem)),
      vistaPer: () => detalhe(`Compras à vista · ${nomePer(P)}`, CAB_ITEM, porC.flatMap((p) => p.noPer.filter((l) => !ehParc(l))).map(linhaItem)),
    })[id]?.();
  }
  function verMes(graf, m) {
    const x = ctx; if (!x) return;
    const itens = x.porC.flatMap((p) => F.fatura(p.c.id, m, x.hoje).itens);
    detalhe(`${graf} · ${OL.mesNome(m)}`, CAB_ITEM, itens.sort((a, b) => (compraDe(a) < compraDe(b) ? -1 : 1)).map(linhaItem), `Total: ${brl(F.soma(itens, valD))}`);
  }

  function formAlertas() {
    const c = cfg();
    const campo = (id, rot, v, suf) => `<div class="field"><label for="adc${id}">${rot}</label><div class="row" style="gap:6px;flex-wrap:nowrap"><input id="adc${id}" type="number" min="1" max="${suf === '%' ? 100 : 60}" step="1" value="${v}" style="max-width:110px"><span>${suf}</span></div></div>`;
    const d = OL.modal(`<div class="m-h"><h3>⚙ Alertas do dashboard</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><div class="form-row">${campo('lim1', 'Uso do limite: atenção', c.lim1, '%')}${campo('lim2', 'Uso do limite: crítico', c.lim2, '%')}</div>
        <div class="form-row">${campo('aumento', 'Aumento sobre a média', c.aumento, '%')}${campo('dias', 'Fatura perto do vencimento', c.dias, 'dias')}</div>
        <div class="form-row">${campo('conc', 'Concentração num cartão', c.conc, '%')}${campo('reducao', 'Redução das parcelas', c.reducao, '%')}</div>
        <p class="small muted">Valores combinados em 11/12/2026: 70%, 90%, 20%, 3 dias e 80%. A redução das parcelas usa 20%, igual ao aumento.</p></div>
      <div class="m-f"><button class="btn btn-o" id="adcPad">Voltar ao padrão</button><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="adcOk">Salvar</button></div>`, { largura: 's' });
    const salvar = async (novo) => {
      if (!(novo.lim1 < novo.lim2)) return toast('O "crítico" precisa ser maior que o "atenção".', 'erro');
      const antes = cfg(); DB.config.dashCartoes = novo;
      OL.db.auditar('dashboard_alertas', Object.entries(novo).map(([k, v]) => `${k}=${v}`).join(' · '), antes);
      await OL.db.salvar('config', 'auditoria'); d.close(); toast('✓ Alertas salvos.'); render();
    };
    $('#adcOk', d).onclick = () => { const n = {}; for (const k of Object.keys(PADRAO)) { const v = Math.round(+$('#adc' + k, d).value); if (!(v >= 1)) return toast('Preencha todos os campos com números.', 'erro'); n[k] = v; } salvar(n); };
    $('#adcPad', d).onclick = () => salvar({ ...PADRAO });
  }

  function init() {
    const pg = $('#p-analise'); if (!pg) return;
    // redesenha os gráficos quando a janela muda de tamanho (o desenho usa a largura real do quadro)
    let tm = 0; window.addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(() => { if (!pg.classList.contains('hidden') && ctx) graficos(ctx); }, 250); });
    $('#ktDash').onclick = () => OL.app.go('analise');
    $('#adVoltar').onclick = () => OL.app.go('cartoes');
    $('#adConfig').onclick = formAlertas;
    pg.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'adCartao') filtro.cartao = t.value;
      else if (t.id === 'adDe') filtro.de = t.value;
      else if (t.id === 'adAte') filtro.ate = t.value;
      else if (t.id === 'adPModo') filtro.pModo = t.value;
      else if (t.id === 'adPRest') filtro.pRest = t.value;
      else return;
      guardaFiltro(); render();
    });
    pg.addEventListener('click', (e) => {
      const t = e.target;
      const per = t.closest('[data-per]'); if (per) { filtro.per = per.dataset.per; if (per.dataset.per === 'pers' && !filtro.de) { const p = periodo(OL.hoje()); filtro.de = p.de; filtro.ate = p.ate; } guardaFiltro(); render(); return; }
      const kp = t.closest('[data-kpi]'); if (kp) { verKpi(kp.dataset.kpi); return; }
      const cal = t.closest('[data-cal]'); if (cal) { const v = +cal.dataset.cal, base = /^\d{4}-\d\d$/.test(filtro.calYm) ? filtro.calYm : OL.hoje().slice(0, 7); filtro.calYm = v ? OL.mesMais(base, v) : ''; guardaFiltro(); calendario(ctx); return; }
      const cv = t.closest('[data-calver]'); if (cv) { const [cid, ref] = cv.dataset.calver.split('|'), f = F.fatura(cid, ref); detalhe(`${F.cartaoPorId(cid).nome} · fatura ${OL.mesNome(ref)}`, CAB_ITEM, f.itens.map(linhaItem), `Fecha ${OL.fmtD(f.fechamento)} · vence ${OL.fmtD(f.vencimento)} · total ${brl(f.total)}`); return; }
      const b = t.closest('.ad-barra'); if (b) verMes(b.closest('#adG3') ? 'Comprometimento futuro' : 'Faturas', b.dataset.mes);
    });
    pg.addEventListener('keydown', (e) => { const b = e.target.closest && e.target.closest('.ad-barra'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
  }
  OL.cartoesAnalise = { init, render, grupos, calcular };
})(window.OL);
