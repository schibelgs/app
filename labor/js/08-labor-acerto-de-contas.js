/* ================== ACERTO DE CONTAS DA COMISSÃO (LABOR) — 10/12/2026 ==================
   Pedido do usuário: campo para ele mesmo lançar débitos e créditos combinados com a Labor
   (ex.: comissão paga a mais, descontada no recebimento seguinte). Mesmo modelo da Hipolabor.
   Cada acerto = { id, ciclo: 'AAAA-MM' (mês de comissão em que entra), valor (negativo = débito, positivo = crédito), descricao, criadoEm }.
   O valor entra no "Total do mês" (mapaCiclos em 03-labor-sistema-parte2.js), com ou sem relatório importado. */
(function () {
  const ciclosParaEscolher = (M) => {
    const ids = new Set(M.keys());
    let c = cicloDe(hoje()); for (let i = 0; i < 4; i++) { ids.add(c); c = cicloDe(addDias(infoCiclo(c).fim, 1)); }
    return [...ids].sort().map(id => infoCiclo(id)).filter(c => c.pag >= addDias(hoje(), -120));
  };

  function quadroAcertos() {
    const M = mapaCiclos();
    const lista = [...(D.ajustes || [])].sort((a, b) => a.ciclo.localeCompare(b.ciclo) || a.criadoEm.localeCompare(b.criadoEm));
    const opcoes = ciclosParaEscolher(M);
    /* padrão: o ciclo em andamento (o próximo recebimento que ainda pode ser descontado) */
    const prox = opcoes.find(c => c.id === cicloDe(hoje())) || opcoes.find(c => c.pag > hoje()) || opcoes[opcoes.length - 1];
    const total = r2(lista.reduce((s, a) => s + (Number(a.valor) || 0), 0));
    return `<div class="card pad" style="margin-top:16px" id="acertoContas"><h3>🧾 Acerto de contas</h3>
      <div class="mini" style="line-height:1.55;margin-bottom:10px">Para débitos ou créditos combinados com a Labor que não vêm (ou ainda não vieram) no relatório: por exemplo, comissão paga a mais por linha duplicada, que será descontada no próximo recebimento. O valor entra no <b>Total do mês</b> escolhido. Se depois o relatório daquele mês já trouxer o desconto, exclua o acerto daqui para não descontar duas vezes.</div>
      <div class="linha-campos" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
        <label class="campo" style="flex:1 1 230px">Entra no recebimento de<select class="inp" id="ajCiclo">${opcoes.map(c => `<option value="${c.id}" ${c.id === prox.id ? 'selected' : ''}>${dtPag(c)} · vencimentos de ${c.nomeMes}</option>`).join('')}</select></label>
        <label class="campo" style="flex:0 1 210px">Tipo<select class="inp" id="ajTipo"><option value="-1">➖ Débito (desconta)</option><option value="1">➕ Crédito (soma)</option></select></label>
        <label class="campo" style="flex:0 1 150px">Valor (R$)<input class="inp num" id="ajValor" inputmode="decimal" placeholder="0,00" /></label>
        <label class="campo" style="flex:2 1 260px">Descrição<input class="inp" id="ajDesc" maxlength="160" placeholder="Ex.: comissão paga a mais no relatório de novembro" /></label>
        <button class="btn prim" data-a="acertoLancar" style="flex:0 0 auto">Lançar acerto</button>
      </div>
      ${lista.length ? `<div class="tab-wrap" style="margin-top:14px"><table><thead><tr><th>Recebe em</th><th>Vencimentos de</th><th>Descrição</th><th class="n">Valor</th><th>Lançado em</th><th></th></tr></thead><tbody>
        ${lista.map(a => { const c = infoCiclo(a.ciclo); const v = Number(a.valor) || 0; return `<tr><td class="nowrap forte">${dtPag(c)}</td><td class="nowrap">${c.nomeMes}</td><td>${esc(a.descricao || '—')}</td><td class="n forte" style="color:${v < 0 ? 'var(--vermelho)' : 'var(--verde)'}">${v < 0 ? '− ' : '+ '}${brl(Math.abs(v))}</td><td class="nowrap mini">${new Date(a.criadoEm).toLocaleDateString('pt-BR')}</td><td class="n"><button class="btn perigo peq" data-a="acertoExcluir" data-id="${a.id}" title="Excluir este acerto" style="padding:1px 8px">🗑</button></td></tr>`; }).join('')}
      </tbody><tfoot><tr><td colspan="3">${lista.length} acerto(s)</td><td class="n">${total < 0 ? '− ' : '+ '}${brl(Math.abs(total))}</td><td colspan="2"></td></tr></tfoot></table></div>` : '<div class="mini" style="margin-top:10px">Nenhum acerto lançado.</div>'}
    </div>`;
  }

  const _vCom = vComissao;
  vComissao = function () {
    const html = _vCom();
    /* o quadro vai logo depois da tabela de ciclos (antes do detalhe do ciclo) */
    const marca = '</tbody></table></div></div>';
    const i = html.indexOf(marca);
    return i >= 0 ? html.slice(0, i + marca.length) + quadroAcertos() + html.slice(i + marca.length) : html + quadroAcertos();
  };

  ACOES.acertoLancar = () => {
    const ciclo = $('#ajCiclo').value, sinal = Number($('#ajTipo').value) < 0 ? -1 : 1;
    const v = r2(Math.abs(numIn($('#ajValor').value))), desc = $('#ajDesc').value.trim();
    if (!ciclo) return aviso('Escolha o recebimento em que o acerto entra.');
    if (!(v > 0)) return aviso('Informe o valor do acerto.');
    if (!desc) return aviso('Escreva uma descrição (ex.: comissão paga a mais no relatório de novembro).');
    if (!Array.isArray(D.ajustes)) D.ajustes = [];
    const a = { id: uid(), ciclo, valor: r2(sinal * v), descricao: desc, criadoEm: new Date().toISOString() };
    D.ajustes.push(a); salvar();
    aviso(`Acerto lançado: ${sinal < 0 ? 'débito' : 'crédito'} de ${brl(v)} no recebimento de ${dtPag(infoCiclo(ciclo))} ✓`, 5000);
    UI.ciclo = ciclo; render();
  };
  ACOES.acertoExcluir = async (b) => {
    const a = (D.ajustes || []).find(x => x.id === b.dataset.id); if (!a) return;
    if (!await confirmar(`Excluir o acerto de ${brl(Math.abs(a.valor))} (${esc(a.descricao)}) do recebimento de ${dtPag(infoCiclo(a.ciclo))}?`, 'Excluir', true)) return;
    D.ajustes = D.ajustes.filter(x => x.id !== a.id); salvar(); aviso('Acerto excluído.'); render();
  };

  if ((location.hash.slice(1) || '').startsWith('comissao')) render();
})();
