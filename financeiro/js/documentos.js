/* =====================================================================
   SCHIBELGS · FINANCEIRO · documentos.js (12/12/2026)
   Pedido do usuário: guardar uma cópia de QUALQUER documento importado no
   Financeiro e ter backup de tudo. Este arquivo cuida de:
   - boletos (nome da cópia em lancamento.boleto.copia);
   - planilhas do controle de gastos (coleção "documentos");
   - lista "Documentos guardados" da aba Backup;
   - "Guardar os PDFs que faltam": escolhe vários PDFs e o sistema acha de
     qual nota, fatura ou boleto é cada um;
   - documentos dentro do backup baixado (.json) e na restauração.
   Notas: nota-copia.js (que também é a base comum). Faturas: fatura-copia.js.
   Nada é apagado nem sobrescrito, e nada vai para fora deste computador,
   a não ser para a pasta do OneDrive escolhida pelo usuário.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;
  const NOME = { nota: 'Nota fiscal', fatura: 'Fatura do cartão', boleto: 'Boleto', planilha: 'Planilha' };

  /* ---------- tudo o que está guardado ---------- */
  function todos() {
    const L = [];
    for (const l of DB.lancamentos) {
      if (l.nota && l.nota.copia) L.push({ tipo: 'nota', c: l.nota.copia, arquivo: l.nota.arquivo, ligado: l.descricao, lixo: !!l.excluido, l });
      if (l.boleto && l.boleto.copia) L.push({ tipo: 'boleto', c: l.boleto.copia, arquivo: l.boleto.arquivo, ligado: `${l.descricao} · vence ${OL.fmtD(l.data)}`, lixo: !!l.excluido, l });
    }
    for (const f of DB.faturas) for (const p of f.pdfs || []) L.push({ tipo: 'fatura', c: p, arquivo: p.arquivo, ligado: `${(F.cartaoPorId(f.cartaoId) || {}).nome || 'cartão'} · ${OL.mesNome(f.ref)}`, lixo: !!f.excluido });
    for (const d of DB.documentos) L.push({ tipo: 'planilha', c: d, arquivo: d.arquivo, ligado: d.uso || '', lixo: false });
    return L.sort((a, b) => (String(a.c.em) < String(b.c.em) ? 1 : -1));
  }
  /** importados antes de o sistema guardar cópias */
  function semCopia() {
    const A = DB.lancamentos.filter(F.ativo);
    const fat = DB.cartoes.filter((c) => !c.excluido).flatMap((c) => F.faturasDoCartao(c.id)).filter(OL.faturaCopia.falta);
    return { notas: A.filter((l) => l.nota && !l.nota.copia), boletos: A.filter((l) => l.boleto && !l.boleto.copia), faturas: fat };
  }

  /* ---------- boletos ---------- */
  const semExt = (n) => String(n || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  const guardarBoleto = (venc, arquivo, bytes) => OL.notaCopia.guardarArquivo('boleto', `${venc || 'sem data'} - ${semExt(arquivo)}`, bytes, arquivo);
  async function ligarBoleto(l, arquivo, bytes) {
    l.boleto.copia = await guardarBoleto(l.data, l.boleto.arquivo || arquivo, bytes);
    OL.lanc.hist(l, 'cópia do boleto guardada', arquivo);
    OL.db.auditar('copia_boleto_guardada', `${l.descricao} · ${arquivo}`);
  }
  /** boleto ou fatura que JÁ está no sistema (mesmo código de barras): guarda só o PDF. Devolve onde guardou, ou ''. */
  async function completarBoleto(barras, arquivo, bytes) {
    const l = DB.lancamentos.find((x) => F.ativo(x) && x.boleto && x.boleto.barras === barras);
    if (l) { if (l.boleto.copia) return { ja: true, txt: `${l.descricao}: a cópia já estava guardada` }; await ligarBoleto(l, arquivo, bytes); return { ok: true, txt: l.descricao }; }
    const f = DB.faturas.find((x) => !x.excluido && x.boleto && x.boleto.barras === barras);
    if (!f) return null;
    const nome = (F.cartaoPorId(f.cartaoId) || {}).nome || 'cartão', onde = `${nome}, ${OL.mesNome(f.ref)}`;
    if ((f.pdfs || []).length) return { ja: true, txt: `${onde}: a cópia já estava guardada` };
    OL.faturaCopia.anotar(f.cartaoId, f.ref, await OL.faturaCopia.guardar(f.ref, nome, f.boleto.arquivo || arquivo, bytes));
    OL.db.auditar('copia_fatura_guardada', `${onde} · ${arquivo}`);
    return { ok: true, txt: onde };
  }
  async function abrirPdf(tipo, c, arquivo, titulo) {
    try {
      const b = await OL.notaCopia.ler(tipo, c.nome);
      if (!b) return toast('Não achei a cópia deste documento neste computador. Ligue a pasta do OneDrive (botão no topo) e tente de novo.', 'erro', 8000);
      const senha = await OL.faturaCopia.senhaDe(arquivo || c.nome, b); if (senha === null) return;
      return await OL.notaCopia.mostrar({ titulo, nome: c.nome, bytes: b, senha });
    } catch (e) { console.error(e); toast('Não consegui abrir o documento: ' + OL.importarNota.motivo(e), 'erro', 8000); }
  }
  function abrirBoleto(id) {
    const l = DB.lancamentos.find((x) => x.id === id); if (!l || !l.boleto) return;
    return l.boleto.copia ? abrirPdf('boleto', l.boleto.copia, l.boleto.arquivo, `Boleto · ${l.descricao}`) : anexar();
  }
  const botaoBoleto = (l) => (!l.boleto ? '' : l.boleto.copia ? `<button class="btn btn-o btn-sm" data-pdfbol="${l.id}" title="Abre o PDF do boleto">📄 Abrir boleto</button> `
    : `<button class="btn btn-o btn-sm" data-pdfbol="${l.id}" title="Importado antes de o sistema guardar cópias: escolha o PDF deste boleto">📄 Guardar PDF</button> `);

  /* ---------- planilhas ---------- */
  /** guarda a planilha e anota na coleção "documentos" (quem chama grava o banco) */
  async function guardarPlanilha(arquivo, bytes, uso) {
    const ext = (String(arquivo).match(/\.([a-z0-9]{2,5})$/i) || ['', 'xlsx'])[1].toLowerCase();
    const c = await OL.notaCopia.guardarArquivo('planilha', semExt(arquivo), bytes, arquivo, ext);
    if (DB.documentos.some((d) => d.nome === c.nome)) return false;
    DB.documentos.push({ id: OL.uid('dc'), tipo: 'planilha', ...c, arquivo, uso, criadoEm: c.em, alteradoEm: c.em });
    OL.db.auditar('planilha_guardada', `${arquivo} · ${uso}`);
    return true;
  }

  /* ---------- guardar os que faltam: acha sozinho de quem é cada PDF ---------- */
  async function reconhecer(arq, bytes, senha) {
    const copia = { name: arq.name, arrayBuffer: async () => bytes.slice(0) }, N = OL.importarNota, I = OL.importarFatura;
    if (!senha) {
      let n = null; try { n = { ...N.interpretar(await N.itensDoPdf(copia)), arquivo: arq.name }; } catch { /* não é nota de comissão */ }
      if (n) {
        const l = DB.lancamentos.find((x) => F.ativo(x) && x.nota && N.mesmaNota(x.nota, n));
        if (!l) return { txt: `a nota ${n.numero} ainda não foi importada (aba Receitas, "Importar nota de comissão")` };
        if (l.nota.copia) return { ja: true, txt: `${l.descricao}: a cópia já estava guardada` };
        await OL.notaCopia.ligar(l, n, bytes); return { ok: true, txt: l.descricao };
      }
    }
    let mod = null, rf = null; try { mod = I.interpretar(await I.linhasDoPdf(bytes.slice(0), senha)); } catch { /* não é fatura de cartão */ }
    if (mod) { mod.arquivo = arq.name; mod.bytes = bytes; rf = await OL.faturaCopia.completar(mod); if (rf.ok || rf.ja) return rf; }
    let b = null; try { b = await OL.boletos.lerPdf(copia, senha, () => {}); } catch { /* sem código de barras */ }
    const rb = b && await completarBoleto(b.barras, arq.name, bytes); if (rb) return rb;
    return rf || { txt: b ? 'este boleto ainda não foi importado (aba "A pagar e a receber", "Importar boletos")' : 'não reconheci como nota, fatura ou boleto já importado' };
  }
  async function anexar() {
    const arqs = await OL.escolherArquivos('application/pdf,.pdf', true); if (!arqs.length) return;
    const res = [];
    for (const [i, arq] of arqs.entries()) {
      toast(`Lendo ${i + 1} de ${arqs.length}: ${arq.name}…`, 'info', 4000);
      try {
        const bytes = await arq.arrayBuffer(), senha = await OL.faturaCopia.senhaDe(arq.name, bytes);
        if (senha === null) { res.push([arq.name, 'war', 'sem a senha: não foi guardado']); continue; }
        const r = await reconhecer(arq, bytes, senha);
        res.push([arq.name, r.ok ? 'suc' : r.ja ? 'neu' : 'err', r.ok ? 'guardado em ' + r.txt : r.txt]);
      } catch (e) { console.error(arq.name, e); res.push([arq.name, 'err', OL.importarNota.motivo(e)]); }
    }
    await OL.db.salvar('lancamentos', 'faturas', 'auditoria');
    OL.app.render();
    OL.modal(`<div class="m-h"><h3>📄 Documentos guardados</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><p class="small muted">${res.filter((r) => r[1] === 'suc').length} de ${res.length} cópia(s) guardada(s) agora. Nenhum valor foi alterado.</p>
        <ul class="fc-res">${res.map(([a, cor, t]) => `<li class="fc-${cor}"><b>${cor === 'suc' ? '✓' : cor === 'neu' ? '•' : '✕'} ${esc(a)}</b><br><small>${esc(t)}</small></li>`).join('')}</ul></div>
      <div class="m-f"><button class="btn btn-p" data-fechar>Fechar</button></div>`, { largura: 'm' });
  }

  /* ---------- documentos dentro do backup .json ---------- */
  const hash = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const para64 = (b) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => erro(r.error); r.readAsDataURL(new Blob([b])); });
  const de64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
  /** devolve { documentos, faltam }: faltam = nomes que não estão neste navegador nem na pasta */
  async function exportar() {
    const documentos = [], faltam = [], vistos = new Set();
    for (const d of todos()) {
      const k = d.tipo + '|' + d.c.nome; if (vistos.has(k)) continue; vistos.add(k);
      const b = await OL.notaCopia.ler(d.tipo, d.c.nome, true);
      if (b) documentos.push({ tipo: d.tipo, nome: d.c.nome, sha256: await hash(b), base64: await para64(b) }); else faltam.push(d.c.nome);
    }
    return { documentos, faltam };
  }
  /** traz os documentos do backup; nunca troca um que já existe. Devolve { novos, ruins } */
  async function importar(lista) {
    let novos = 0; const ruins = [];
    for (const d of Array.isArray(lista) ? lista : []) {
      try {
        if (!NOME[d.tipo] || typeof d.nome !== 'string') throw new Error('documento desconhecido');
        const b = de64(d.base64); if ((await hash(b)) !== d.sha256) throw new Error('documento alterado ou corrompido');
        if (await OL.notaCopia.ler(d.tipo, d.nome, true)) continue;
        await OL.notaCopia.porNoNavegador(d.tipo, d.nome, b); novos++;
      } catch (e) { console.error(d && d.nome, e); ruins.push((d && d.nome) || '?'); }
    }
    return { novos, ruins };
  }

  /* ---------- lista na aba Backup ---------- */
  const tam = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB');
  let mostrados = [];
  function render() {
    const el = $('#bkDocs'); if (!el) return;
    const L = mostrados = todos(), s = semCopia(), n = s.notas.length + s.faturas.length + s.boletos.length;
    const conta = Object.keys(NOME).map((t) => [NOME[t], L.filter((d) => d.tipo === t).length]).filter((x) => x[1]).map(([t, q]) => `${t}: ${q}`).join(' · ');
    $('#bkDocsInfo').innerHTML = `${L.length ? `<p class="small muted">${conta} · ${tam(F.soma(L, (d) => d.c.tamanho || 0))} no total</p>` : ''}
      ${n ? `<div class="alert a-war mt-s"><b>Faltam ${n} PDF(s)</b> de importações antigas: ${[[s.notas.length, 'nota(s)'], [s.faturas.length, 'fatura(s)'], [s.boletos.length, 'boleto(s)']].filter((x) => x[0]).map((x) => x.join(' ')).join(', ')}.<details class="mt-xs"><summary>Ver quais são</summary><ul class="small">${s.notas.map((l) => `<li>Nota: ${esc(l.nota.arquivo || l.descricao)}</li>`).join('')}${s.faturas.map((f) => `<li>Fatura: ${esc((F.cartaoPorId(f.cartaoId) || {}).nome || '')} · ${OL.mesNome(f.ref)}</li>`).join('')}${s.boletos.map((l) => `<li>Boleto: ${esc(l.boleto.arquivo || l.descricao)}</li>`).join('')}</ul></details></div>` : ''}`;
    el.innerHTML = L.length ? `<table class="tbl-lanc"><thead><tr><th>Tipo</th><th>Arquivo</th><th>De quê</th><th>Guardado em</th><th class="num">Tamanho</th><th>Ações</th></tr></thead><tbody>${L.map((d, i) => `<tr><td data-r="Tipo">${NOME[d.tipo]}</td><td data-r="Arquivo" style="overflow-wrap:anywhere">${esc(d.arquivo || d.c.nome)}</td><td data-r="De quê">${esc(d.ligado)}${d.lixo ? ' ' + OL.chip('na Lixeira', 'neu') : ''}</td><td class="nowrap" data-r="Guardado em">${OL.fmtDH(d.c.em)}</td><td class="num" data-r="Tamanho">${tam(d.c.tamanho)}</td>
      <td class="acoes">${d.tipo === 'planilha' ? '' : `<button class="btn btn-o btn-sm" data-doc="abrir|${i}">📄 Abrir</button> `}<button class="btn btn-o btn-sm" data-doc="baixar|${i}">Baixar</button></td></tr>`).join('')}</tbody></table>` : OL.vazio('📄', 'Nenhum documento guardado ainda.');
  }
  async function baixar(d) {
    const b = await OL.notaCopia.ler(d.tipo, d.c.nome);
    if (!b) return toast('Não achei este documento neste computador. Ligue a pasta do OneDrive (botão no topo) e tente de novo.', 'erro', 8000);
    OL.baixar(d.c.nome, new Blob([b], { type: d.tipo === 'planilha' ? 'application/octet-stream' : 'application/pdf' }));
  }
  function init() {
    $('#bkDocsFaltam').onclick = anexar;
    $('#bkDocs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-doc]'); if (!b) return;
      const [ac, i] = b.dataset.doc.split('|'), d = mostrados[+i]; if (!d) return;
      if (ac === 'baixar') baixar(d); else abrirPdf(d.tipo, d.c, d.arquivo, `${NOME[d.tipo]} · ${d.ligado}`);
    });
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-pdfbol]'); if (b) abrirBoleto(b.dataset.pdfbol); });
  }

  OL.docs = { init, render, todos, semCopia, anexar, guardarBoleto, completarBoleto, abrirBoleto, botaoBoleto, guardarPlanilha, exportar, importar };
})(window.OL);
