/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · clients.js
   Cadastro de clientes criado automaticamente a partir das NFs (CNPJ como
   chave). Campos editáveis à mão são protegidos contra sobrescrita em
   importações futuras. Histórico de compras, recebimentos e comissões.
   LGPD: guarda apenas dados comerciais necessários; nada é enviado a
   servidores externos.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, normNF, r2, toast, modal, $, chip, vazio, soDigitos, norm } = OL;

  /** Lista consolidada de clientes com totais. */
  function consolidar() {
    const M = new Map();
    const get = (cnpj, nome) => {
      const k = cnpj || 'nome:' + norm(nome);
      if (!M.has(k)) {
        const cad = cnpj ? DB.clientes.find((c) => c.cnpj === cnpj) : null;
        M.set(k, { chave: k, cnpj, razao: cad?.razao || nome, fantasia: cad?.fantasia || '', cidade: cad?.cidade || '', uf: cad?.uf || '', fone: cad?.fone || '', email: cad?.email || '', cad, nfs: [], faturado: 0, recebido: 0, comEst: 0, comCalc: 0, comRec: 0, comPaga: 0, ultimaCompra: '', relLinhas: [] });
      }
      return M.get(k);
    };
    for (const n of DB.notas) {
      const c = get(soDigitos(n.cliente.cnpj), n.cliente.nome);
      const R = OL.com.resumoNota(n);
      c.nfs.push({ n, R }); c.faturado += n.valorTotal; c.recebido += R.recebido; c.comEst += R.comEstimada || 0; c.comCalc += R.comCalc; c.comRec += R.comRec; c.comPaga += R.comPaga;
      if (n.emissao > c.ultimaCompra) c.ultimaCompra = n.emissao;
    }
    // títulos de relatório cuja NF não está cadastrada: agrupa pelo nome (prefixo, pois o relatório trunca)
    const cad = new Set(DB.notas.map((n) => normNF(n.numero)));
    for (const rel of DB.relatorios) for (const l of rel.linhas) {
      if (cad.has(normNF(l.nf))) continue;
      const nl = norm(l.cliente);
      let alvo = [...M.values()].find((c) => nl && (norm(c.razao).startsWith(nl) || nl.startsWith(norm(c.razao))));
      if (!alvo) alvo = get('', l.cliente || 'Não identificado');
      const fp = OL.com.fatorPago(rel);
      alvo.relLinhas.push({ ...l, rel });
      alvo.recebido += l.recebido; alvo.comRec += l.comissao; alvo.comPaga += l.comissao * fp;
    }
    return [...M.values()].map((c) => { ['faturado', 'recebido', 'comEst', 'comCalc', 'comRec', 'comPaga'].forEach((k) => (c[k] = r2(c[k]))); return c; });
  }

  let busca = '';
  function render() {
    const el = $('#cliLista');
    if (!el) return;
    const L = BUSCA.registros(consolidar(), busca, (c) => [c.razao, c.fantasia, c.cidade, c.cnpj].join(' '), { campo: 'cliBusca' }).sort((a, b) => (b.comRec + b.faturado) - (a.comRec + a.faturado));
    if (!L.length) { el.innerHTML = vazio('👥', DB.notas.length || DB.relatorios.length ? 'Nenhum cliente com esse filtro.' : 'Os clientes são cadastrados automaticamente ao importar notas fiscais.'); return; }
    el.innerHTML = `<table><thead><tr><th>Cliente</th><th>CNPJ</th><th>Cidade/UF</th><th>Contato</th><th class="num">NFs</th><th class="num">Faturado</th><th class="num">Recebido</th><th class="num">Com. reconhecida</th><th class="num">Com. paga</th><th>Última compra</th><th></th></tr></thead><tbody>
      ${L.map((c) => `<tr><td class="wrap"><b>${esc(c.razao)}</b>${c.fantasia ? `<div class="small muted">${esc(c.fantasia)}</div>` : ''}${!c.cnpj ? '<div>' + chip('só no relatório', 'war', 'Cliente citado no relatório oficial sem NF cadastrada') + '</div>' : ''}</td>
        <td class="nowrap">${OL.fmtCNPJ(c.cnpj) || '—'}</td><td>${esc(c.cidade)}${c.uf ? '/' + esc(c.uf) : ''}</td><td class="small">${esc(OL.fmtFone(c.fone))}<div>${esc(c.email)}</div></td>
        <td class="num">${c.nfs.length}</td><td class="num">${brl(c.faturado)}</td><td class="num">${brl(c.recebido)}</td><td class="num"><b>${brl(c.comRec)}</b></td><td class="num">${brl(c.comPaga)}</td><td>${fmtD(c.ultimaCompra) || '—'}</td>
        <td><button class="btn btn-o btn-sm" data-cli="${esc(c.chave)}">Abrir</button></td></tr>`).join('')}</tbody></table>`;
    el.querySelectorAll('[data-cli]').forEach((b) => (b.onclick = () => abrir(b.dataset.cli)));
  }

  function abrir(chave) {
    const c = consolidar().find((x) => x.chave === chave);
    if (!c) return;
    const d = modal(`<div class="m-h"><h3>${esc(c.razao)}</h3><button class="x" data-fechar>×</button></div>
      <div class="m-b">
        ${c.cnpj ? `<div class="form-grid2">
          <div class="field"><label>CNPJ</label><input value="${OL.fmtCNPJ(c.cnpj)}" disabled></div>
          <div class="field"><label>Razão social *</label><input id="cRaz" value="${esc(c.razao)}"></div>
          <div class="field"><label>Nome fantasia</label><input id="cFan" value="${esc(c.fantasia)}"></div>
          <div class="field"><label>Cidade</label><input id="cCid" value="${esc(c.cidade)}"></div>
          <div class="field"><label>Estado (UF)</label><input id="cUf" maxlength="2" value="${esc(c.uf)}"></div>
          <div class="field"><label>Telefone</label><input id="cFon" value="${esc(OL.fmtFone(c.fone))}"></div>
          <div class="field"><label>E-mail</label><input id="cEma" type="email" value="${esc(c.email)}"></div>
        </div><div class="row mt-s"><span class="small muted">Campos editados aqui não são sobrescritos por novas NFs.</span><span class="spacer"></span><button class="btn btn-p" id="cSalvar">💾 Salvar cliente</button></div>`
        : '<div class="alert a-war">Cliente identificado apenas pelo nome no relatório oficial (sem NF cadastrada). Importe os XMLs das notas para completar o cadastro.</div>'}
        <div class="info-grid mt"><div><span>Faturado</span>${brl(c.faturado)}</div><div><span>Recebido</span>${brl(c.recebido)}</div><div><span>Comissão estimada</span>${brl(c.comEst)}</div><div><span>Comissão calculada</span>${brl(c.comCalc)}</div><div class="destaque"><span>Comissão reconhecida</span>${brl(c.comRec)}</div><div><span>Comissão paga</span>${brl(c.comPaga)}</div></div>
        <h4 class="mt">Notas fiscais</h4>
        ${c.nfs.length ? `<table><thead><tr><th>NF</th><th>Emissão</th><th>Pedido</th><th class="num">Valor</th><th class="num">Recebido</th><th>Recebimento</th><th class="num">Com. reconhecida</th><th>Comissão</th><th></th></tr></thead><tbody>
          ${c.nfs.sort((a, b) => b.n.emissao.localeCompare(a.n.emissao)).map(({ n, R }) => `<tr><td><b>${esc(n.numero)}</b></td><td>${fmtD(n.emissao)}</td><td>${esc(n.pedido || '—')}</td><td class="num">${brl(n.valorTotal)}</td><td class="num">${brl(R.recebido)}</td><td>${chip(R.situacaoReceb, OL.notas.corReceb[R.situacaoReceb])}</td><td class="num">${brl(R.comRec)}</td><td>${chip(R.situacaoCom, OL.notas.corCom[R.situacaoCom])}</td><td><button class="btn btn-o btn-sm" data-nf="${esc(n.id)}">Ver</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nenhuma NF cadastrada.</p>'}
        ${c.relLinhas.length ? `<h4 class="mt">Títulos no relatório oficial sem NF cadastrada</h4><table><thead><tr><th>NF-Parc.</th><th>Recebido em</th><th class="num">Recebido</th><th class="num">Comissão</th><th>Período</th></tr></thead><tbody>
          ${c.relLinhas.map((l) => `<tr><td>${esc(l.nf)}-${esc(l.parcela)}</td><td>${fmtD(l.dataReceb)}</td><td class="num">${brl(l.recebido)}</td><td class="num">${brl(l.comissao)}</td><td>${OL.mesLbl(l.rel.periodoIni.slice(0, 7))}</td></tr>`).join('')}</tbody></table>` : ''}
      </div><div class="m-f"><button class="btn btn-o" data-fechar>Fechar</button></div>`, { largura: 'g' });
    d.querySelectorAll('[data-nf]').forEach((b) => (b.onclick = () => { d.close(); OL.notas.detalhes(b.dataset.nf); }));
    const s = $('#cSalvar', d);
    if (s) s.onclick = async () => {
      const raz = $('#cRaz', d).value.trim();
      if (!raz) return toast('Razão social é obrigatória.', 'erro');
      const em = $('#cEma', d).value.trim();
      if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('E-mail inválido.', 'erro');
      let x = DB.clientes.find((k) => k.cnpj === c.cnpj);
      if (!x) { x = { cnpj: c.cnpj, manual: {} }; DB.clientes.push(x); }
      const antes = { ...x };
      const novos = { razao: raz, fantasia: $('#cFan', d).value.trim(), cidade: $('#cCid', d).value.trim(), uf: $('#cUf', d).value.trim().toUpperCase(), fone: soDigitos($('#cFon', d).value), email: em };
      x.manual = x.manual || {};
      for (const [k, v] of Object.entries(novos)) if ((x[k] || '') !== v) { x[k] = v; x.manual[k] = true; }
      x.atualizadoEm = OL.agoraISO();
      OL.db.auditar('cliente_editado', `${OL.fmtCNPJ(c.cnpj)} · ${raz}`, antes);
      await OL.db.salvar('clientes', 'auditoria'); toast('✓ Cliente salvo'); d.close(); render();
    };
  }

  function init() { $('#cliBusca').addEventListener('input', (e) => { busca = e.target.value; render(); }); }
  OL.cli = { init, render, consolidar };
})(window.OL);
