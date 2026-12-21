/* =====================================================================
   SCHIBELGS – FINANCEIRO · conferir-planilha.js  (11/12/2026)
   Cruza a planilha exportada do app "Controle de Despesas" (Compras-GPS)
   com as compras do cartão que vieram das faturas em PDF.

   REGRAS (confirmadas pelo usuário em 11/12/2026):
   · Tudo o que está na planilha foi pago no cartão de crédito.
   · Compra que está na planilha e na fatura: confere (vale sempre o valor da fatura;
     diferença de centavos ou de dólar aparece como aviso).
   · Compra que está na planilha e NÃO está na fatura:
       – recente (a partir de 3 dias antes do fechamento da última fatura fechada):
         já vem marcada para lançar na FATURA ABERTA (o banco lança com atraso);
       – mais antiga: aparece como divergência, desmarcada; o usuário decide.
   · A compra lançada assim fica "prevista pela planilha". Quando a fatura em PDF
     que traz essa compra é importada, a linha da fatura SUBSTITUI a prevista
     (a prevista vai para a Lixeira), sem duplicar.
   · Compra que está na fatura e não na planilha: só aparece na lista, para conferir.
   Nada sai deste computador.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;
  const dias = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const palavras = (s) => new Set(OL.norm(s).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4));
  const nomeParecido = (a, b) => { const A = palavras(a); for (const w of palavras(b)) if (A.has(w)) return true; return false; };
  /** mesma compra? data até 3 dias; valor até 1% (mín. R$ 0,05) ou, com nome parecido, até 15% (compra em dólar) */
  function casa(valorA, dataA, nomeA, valorB, dataB, nomeB) {
    const dv = Math.abs(valorA - valorB), dt = dias(dataA, dataB);
    if (dt > 3) return null;
    if (dv <= Math.max(5, valorB * 0.01) || (dv <= valorB * 0.15 && nomeParecido(nomeA, nomeB))) return dv / Math.max(1, valorB) * 100 + dt;
    return null;
  }

  /** fatura aberta hoje e o limite a partir do qual a compra que falta é "recente" */
  function limites(cartao, hoje) {
    const refAberta = F.refDaCompra(cartao, hoje);
    const refFechada = OL.mesMais(refAberta, -1);
    const fech = F.datasFatura(cartao, refFechada).fechamento;
    return { refAberta, refFechada, fechamento: fech, recenteDesde: OL.addDias(fech, -3) };
  }

  /** cruza: devolve { ok, diferentes, faltam, soNaFatura, jaPrevistas, lim, de, ate } */
  function cruzar(cartao, planilha, hoje) {
    hoje = hoje || OL.hoje();
    const lim = limites(cartao, hoje);
    const plan = planilha.filter((p) => (p.k || 1) === 1); // parcelas 2, 3… da planilha são projeção do próprio app
    const compras = DB.lancamentos.filter((l) => F.ativo(l) && l.cartaoId === cartao.id && l.tipo === 'despesa' && (l.parcela || 1) === 1 && !(l.importado && l.importado.futura));
    const usados = new Set(), par = new Map();
    for (const exata of [true, false]) {
      for (const p of plan) {
        if (par.has(p.i)) continue;
        let melhor = null, nota = 99;
        for (const l of compras) {
          if (usados.has(l.id)) continue;
          const dataL = l.dataCompra || l.data;
          if (exata) { if (l.valor === p.valor && dias(dataL, p.data) <= 1) { melhor = l; break; } continue; }
          const s = casa(p.valor, p.data, p.nome, l.valor, dataL, (l.descricao || '') + ' ' + (l.favorecido || ''));
          if (s !== null && s < nota) { nota = s; melhor = l; }
        }
        if (melhor) { usados.add(melhor.id); par.set(p.i, melhor); }
      }
    }
    const datas = plan.map((p) => p.data).sort(), de = datas[0] || '', ate = datas[datas.length - 1] || '';
    const r = { ok: [], diferentes: [], faltam: [], soNaFatura: [], jaPrevistas: [], lim, de, ate };
    for (const p of plan) {
      const l = par.get(p.i);
      if (!l) { p.recente = p.data >= lim.recenteDesde; p.ref = F.refDaCompra(cartao, p.data) > lim.refAberta ? F.refDaCompra(cartao, p.data) : lim.refAberta; r.faltam.push(p); continue; }
      if (l.previsto) { r.jaPrevistas.push({ p, l }); continue; }
      if (l.valor !== p.valor) r.diferentes.push({ p, l }); else r.ok.push({ p, l });
    }
    r.soNaFatura = compras.filter((l) => !usados.has(l.id) && !l.previsto && (l.dataCompra || l.data) >= de && (l.dataCompra || l.data) <= ate);
    return r;
  }

  /* ---------- telas ---------- */
  function abrir() {
    const cartoes = OL.lanc.cartoesAtivos();
    if (!cartoes.length) return toast('Cadastre o cartão (ou importe uma fatura em PDF) antes de conferir a planilha.', 'aviso', 6000);
    const d = OL.modal(`<div class="m-h"><h3>🔎 Conferir com a planilha (Compras-GPS)</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">Escolha a planilha exportada do app "Controle de Despesas" (Relatórios → Exportar → Excel). Ela é lida aqui mesmo, neste computador.</p>
        <div class="field mt-s"><label for="cpCartao">Cartão</label><select id="cpCartao">${cartoes.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
        <div class="field mt-s"><label for="cpArq">Planilha (.xlsx ou .csv) *</label><input id="cpArq" type="file" accept=".xlsx,.xls,.csv"></div>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="cpLer">Conferir</button></div>`, { largura: 's' });
    $('#cpLer', d).onclick = async () => {
      const arq = $('#cpArq', d).files[0]; if (!arq) return toast('Escolha a planilha.', 'erro');
      let plan, bytes;
      try { bytes = await arq.arrayBuffer(); plan = OL.importarFatura.lerPlanilha(bytes.slice(0)); }
      catch (e) { console.error(e); return toast('Não consegui ler a planilha: ' + (e.message || e), 'erro', 8000); }
      if (!plan.length) return toast('A planilha não tem compras.', 'aviso');
      const cartao = F.cartaoPorId($('#cpCartao', d).value);
      try { if (await OL.docs.guardarPlanilha(arq.name, bytes, `conferida com o cartão ${cartao.nome}`)) await OL.db.salvar('documentos', 'auditoria'); }
      catch (e) { console.error(e); toast('A conferência continua, mas não consegui guardar a cópia da planilha: ' + (e.message || e), 'aviso', 8000); }
      d.close(); resultado(cartao, plan, arq.name);
    };
  }

  function resultado(cartao, plan, arquivo) {
    const hoje = OL.hoje(), r = cruzar(cartao, plan, hoje), lim = r.lim;
    const optsCat = (sel) => OL.lanc.optsCategorias('despesa', sel);
    r.faltam.sort((a, b) => (a.data < b.data ? -1 : 1));
    r.faltam.forEach((p) => { p.cat = OL.importarFatura.categoriaDaPlanilha(p.categoria); });
    const linhaFalta = (p, i) => `<tr><td><input type="checkbox" id="cpOk${i}" ${p.recente ? 'checked' : ''} aria-label="lançar"></td>
      <td class="nowrap">${OL.fmtD(p.data)}</td><td><b>${esc(p.nome)}</b>${p.n > 1 ? ` <small class="muted">(${p.n}x)</small>` : ''}<br><small class="muted">vai para a fatura de ${OL.mesNome(p.ref)}</small></td>
      <td><select id="cpC${i}"><option value="">— sem categoria —</option>${optsCat(p.cat)}</select></td>
      <td><select id="cpN${i}"><option value="">— escolha —</option><option value="pessoal"${p.natureza === 'pessoal' ? ' selected' : ''}>Pessoal</option><option value="empresarial"${p.natureza === 'empresarial' ? ' selected' : ''}>Empresarial</option></select></td>
      <td class="num">${F.brlC(p.valor)}</td></tr>`;
    const recentes = r.faltam.filter((p) => p.recente), antigas = r.faltam.filter((p) => !p.recente);
    const d = OL.modal(`<div class="m-h"><h3>🔎 Planilha × fatura · ${esc(cartao.nome)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">Planilha "${esc(arquivo)}" · compras de ${OL.fmtD(r.de)} a ${OL.fmtD(r.ate)} · última fatura fechada: ${OL.mesNome(lim.refFechada)} (fechou ${OL.fmtD(lim.fechamento)}) · fatura aberta: <b>${OL.mesNome(lim.refAberta)}</b></p>
        <div class="row mt-s" style="flex-wrap:wrap;gap:6px">${OL.chip(`✓ ${r.ok.length} conferem`, 'suc')}${r.diferentes.length ? OL.chip(`${r.diferentes.length} com valor diferente`, 'war') : ''}${r.jaPrevistas.length ? OL.chip(`${r.jaPrevistas.length} já lançadas antes pela planilha`, 'inf') : ''}${OL.chip(`${recentes.length} recentes fora da fatura`, recentes.length ? 'pri' : 'neu')}${OL.chip(`${antigas.length} antigas fora da fatura`, antigas.length ? 'err' : 'neu')}${OL.chip(`${r.soNaFatura.length} só na fatura`, r.soNaFatura.length ? 'war' : 'neu')}</div>
        ${r.faltam.length ? `<h4 class="mt">Na planilha e não na fatura</h4>
          <p class="small muted">As marcadas vão para a fatura aberta como "previstas pela planilha". Quando a fatura em PDF chegar, a linha dela substitui a prevista. As recentes (desde ${OL.fmtD(lim.recenteDesde)}) já vêm marcadas; as antigas, não: confira se foram mesmo no cartão.</p>
          <div class="tbl-wrap"><table class="tbl-lanc"><thead><tr><th></th><th>Data</th><th>Estabelecimento</th><th>Categoria</th><th>Natureza</th><th class="num">Valor</th></tr></thead><tbody>
          ${recentes.length ? `<tr><td colspan="6"><b class="small">Recentes · o banco ainda não lançou</b></td></tr>` + recentes.map((p) => linhaFalta(p, r.faltam.indexOf(p))).join('') : ''}
          ${antigas.length ? `<tr><td colspan="6"><b class="small" style="color:#A31D14">Antigas · deviam estar na fatura: confira</b></td></tr>` + antigas.map((p) => linhaFalta(p, r.faltam.indexOf(p))).join('') : ''}
          </tbody></table></div>` : '<div class="alert a-suc mt">Todas as compras da planilha estão nas faturas importadas.</div>'}
        ${r.diferentes.length ? `<h4 class="mt">Valor diferente (vale o da fatura)</h4><div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Planilha</th><th>Fatura</th><th class="num">Planilha</th><th class="num">Fatura</th><th class="num">Diferença</th></tr></thead><tbody>
          ${r.diferentes.map(({ p, l }) => `<tr><td class="nowrap">${OL.fmtD(p.data)}</td><td>${esc(p.nome)}</td><td>${esc(l.descricao)}</td><td class="num">${F.brlC(p.valor)}</td><td class="num">${F.brlC(l.valor)}</td><td class="num">${F.brlC(l.valor - p.valor)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${r.soNaFatura.length ? `<h4 class="mt">Na fatura e não na planilha (${OL.fmtD(r.de)} a ${OL.fmtD(r.ate)})</h4><p class="small muted">Tarifas, IOF, assinaturas ou compras que não foram anotadas no app.</p><div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Descrição</th><th>Fatura</th><th class="num">Valor</th></tr></thead><tbody>
          ${r.soNaFatura.map((l) => `<tr><td class="nowrap">${OL.fmtD(l.dataCompra || l.data)}</td><td>${esc(OL.lanc.descricaoComParcela(l))}</td><td>${OL.mesLbl(l.faturaRef)}</td><td class="num">${F.brlC(l.valor)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Fechar</button>${r.faltam.length ? '<button class="btn btn-p" id="cpLanc">Lançar as marcadas na fatura aberta</button>' : ''}</div>`, { largura: 'g' });
    if (!r.faltam.length) return;
    $('#cpLanc', d).onclick = async () => {
      const sel = [];
      for (const [i, p] of r.faltam.entries()) {
        if (!$('#cpOk' + i, d).checked) continue;
        const natureza = $('#cpN' + i, d).value;
        if (!natureza) return toast(`Escolha pessoal ou empresarial em ${p.nome} (${OL.fmtD(p.data)}).`, 'erro', 6000);
        sel.push({ ...p, natureza, categoriaId: $('#cpC' + i, d).value });
      }
      if (!sel.length) return toast('Nenhuma compra marcada.', 'aviso');
      const n = lancar(cartao, sel, arquivo);
      await OL.db.salvar('lancamentos', 'auditoria'); d.close();
      toast(`✓ ${n} lançamento(s) previsto(s) na fatura aberta.`, 'ok', 6000);
      if (OL.cartoes && OL.cartoes.abrir) OL.cartoes.abrir(cartao.id, r.lim.refAberta); else OL.app.render();
    };
  }

  /** lança as compras como "previstas pela planilha" na fatura escolhida (parcelada: uma parcela por fatura) */
  function lancar(cartao, sel, arquivo) {
    const agora = OL.agoraISO(), vistos = new Map();
    let n = 0;
    for (const p of sel) {
      const np = Math.max(1, p.n || 1), chave = [cartao.id, p.data, OL.norm(p.nome), p.valor, np].join('|');
      const occ = (vistos.get(chave) || 0) + 1; vistos.set(chave, occ);
      const grupo = 'pl' + hash(chave + (occ > 1 ? '|' + occ : ''));
      for (let k = 1; k <= np; k++) {
        const id = `${grupo}_${k}`, ja = DB.lancamentos.find((x) => x.id === id);
        if (ja && !ja.excluido) continue; // nunca duplica
        const lc = {
          id, tipo: 'despesa', descricao: p.nome, valor: p.valor, valorTotal: p.valor * np, data: F.dataDaParcela(p.data, k), dataCompra: p.data,
          categoriaId: p.categoriaId || '', contaId: '', cartaoId: cartao.id, faturaRef: OL.mesMais(p.ref, k - 1), forma: 'cartao', parcela: k, parcelas: np, grupo: np > 1 ? grupo : '',
          favorecido: '', natureza: p.natureza, observacao: `PREVISTA PELA PLANILHA (${arquivo})`,
          previsto: { fonte: 'planilha', arquivo, em: agora },
          historico: [{ em: agora, acao: 'criado', detalhe: `previsto pela planilha ${arquivo}: não estava na fatura fechada` }], criadoEm: agora, alteradoEm: agora
        };
        if (ja) { const hist = (ja.historico || []).concat({ em: agora, acao: 'lançada de novo', detalhe: 'estava na Lixeira' }); for (const x of Object.keys(ja)) delete ja[x]; Object.assign(ja, lc, { historico: hist }); }
        else DB.lancamentos.push(lc);
        n++;
      }
    }
    OL.db.auditar('planilha_prevista', `${cartao.nome} · ${n} lançamento(s) previsto(s) pela planilha ${arquivo}`);
    return n;
  }

  function init() { const b = $('#ktPlanilha'); if (b) b.onclick = abrir; }
  OL.conferirPlanilha = { init, abrir, cruzar, lancar, limites };
})(window.OL);
