/* =====================================================================
   OLIMED – GESTÃO COMERCIAL · import-export.js
   Backup, restauração, exportação JSON/Excel e gravação automática numa
   pasta do computador/OneDrive (File System Access API – Chrome/Edge).

   Proteções:
   - Backup com soma de verificação SHA-256 (detecta arquivo corrompido/alterado).
   - Antes de restaurar, baixa uma cópia dos dados atuais.
   - Gravação na pasta mantém uma cópia diária em backups/.
   - Ao abrir, se o arquivo da pasta for mais novo que o navegador, pergunta
     qual versão usar (nada é sobrescrito sem autorização).
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, brl, fmtD, toast, confirmar, modal, $ } = OL;
  const APP = 'olimed-gestao-comercial';
  const ARQ_DADOS = 'olimed_dados.json';

  async function sha256(txt) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const contagem = (d) => OL.COLECOES.filter((c) => c !== 'auditoria').map((c) => `${c}: ${(d[c] || []).length}`).join(' · ');

  /** Monta o pacote de backup (objeto). */
  async function montarBackup() {
    const dados = OL.db.exportarTudo();
    const txt = JSON.stringify(dados);
    return { app: APP, esquema: OL.VERSAO_ESQUEMA, exportadoEm: OL.agoraISO(), computador: localStorage.getItem('schibelgs_computador') || '', contagem: contagem(dados), sha256: await sha256(txt), dados };
  }
  const carimbo = () => { const d = new Date(); return `${OL.hoje()}_${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`; };

  /* 14/12/2026: grava em olimed/backups; só vai para Downloads se não der para usar a pasta */
  async function baixarBackup() {
    const P = window.SCHIBELGS_PASTA, bk = P ? await P.abrirBackups('olimed', DIR) : null;
    const b = await montarBackup(), nome = `olimed-backup-${carimbo()}.json`, txt = JSON.stringify(b);
    const gravado = bk ? await P.gravarBackup(bk, nome, txt) : '';
    if (!gravado) OL.baixar(nome, txt, 'application/json');
    DB.config.ultimoBackup = b.exportadoEm;
    OL.db.auditar('backup_exportado', b.contagem);
    await OL.db.salvar('config', 'auditoria');
    const limpo = gravado ? await P.apagarAnteriores(bk, gravado, 'olimed-backup-') : '';
    if (gravado) toast(`✓ Backup gravado em olimed/backups: ${gravado}. ${limpo}`, 'ok', 7000);
    else toast('⚠️ Não consegui usar a pasta olimed/backups. O backup foi para Downloads.', 'aviso', 9000);
    render();
  }
  function exportarJSON() {
    OL.baixar(`olimed-dados-${carimbo()}.json`, JSON.stringify(OL.db.exportarTudo(), null, 2), 'application/json');
    toast('✓ Dados exportados em JSON');
  }

  /** Valida um pacote de backup. Retorna mensagem de erro ou ''. */
  async function validar(obj) {
    if (!obj || obj.app !== APP || !obj.dados) return 'Este arquivo não é um backup do sistema Olimed – Gestão Comercial.';
    if (obj.esquema > OL.VERSAO_ESQUEMA) return 'Backup gerado por uma versão mais nova do sistema. Atualize o sistema antes de restaurar.';
    if (obj.sha256 && (await sha256(JSON.stringify(obj.dados))) !== obj.sha256) return 'Falha na verificação de integridade (SHA-256): o arquivo foi alterado ou está corrompido.';
    for (const c of OL.COLECOES) if (obj.dados[c] != null && !Array.isArray(obj.dados[c])) return `Estrutura inválida na coleção "${c}".`;
    return '';
  }

  async function restaurar() {
    const [f] = await OL.escolherArquivos('.json');
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch { return toast('Arquivo inválido (não é JSON).', 'erro'); }
    const erro = await validar(obj);
    if (erro) return toast(erro, 'erro', 8000);
    const atual = OL.db.exportarTudo();
    const linha = (c) => `<tr><td>${c}</td><td class="num">${(atual[c] || []).length}</td><td class="num">${(obj.dados[c] || []).length}</td></tr>`;
    const antigo = DB.config.alteradoEm && obj.exportadoEm < DB.config.alteradoEm;
    if (!await confirmar(`<p>Restaurar <b>${esc(f.name)}</b> (gerado em ${OL.fmtDH(obj.exportadoEm)})? Tudo o que está neste navegador será substituído.</p>
      <table class="mt-s"><thead><tr><th></th><th class="num">Agora</th><th class="num">Backup</th></tr></thead><tbody>${OL.COLECOES.filter((c) => c !== 'auditoria').map(linha).join('')}</tbody></table>
      ${antigo ? '<div class="alert a-war mt-s">⚠️ Este backup é MAIS ANTIGO que os dados atuais. O que foi feito depois dele será perdido.</div>' : ''}
      <p class="small muted mt-s">✅ Integridade verificada. Antes de restaurar, o sistema baixa uma cópia dos dados atuais.</p>`, { titulo: 'Restaurar backup', ok: 'Baixar cópia e restaurar', perigo: true })) return;
    const copia = await montarBackup();
    OL.baixar(`olimed-antes-de-restaurar-${carimbo()}.json`, JSON.stringify(copia), 'application/json');
    await OL.db.substituirTudo(obj.dados);
    OL.db.auditar('backup_restaurado', `${f.name} · ${obj.contagem || ''}`);
    await OL.db.salvar('auditoria');
    toast('✓ Backup restaurado com sucesso.');
    OL.app.render();
  }

  /** Exporta várias abas para um .xlsx. abas = [{nome, linhas:[obj]}] */
  /* opc.timbrado = true → papel timbrado da Schibelgs (capa/js/timbrado.js) nas primeiras linhas.
     Só nos RELATÓRIOS: planilhas de dados que o sistema relê (produtos, todas as tabelas) ficam sem,
     para não atrapalhar a importação. */
  function exportarExcel(nomeArq, abas, opc = {}) {
    if (!OL.precisa('XLSX', 'de Excel (SheetJS)')) return;
    const TB = opc.timbrado && window.SCHIBELGS_TIMBRADO ? SCHIBELGS_TIMBRADO.linhasExcel() : [];
    const wb = XLSX.utils.book_new();
    for (const a of abas) {
      const dados = a.linhas.length ? a.linhas : [{ Aviso: 'Sem registros' }];
      const cols = Object.keys(a.linhas[0] || { Aviso: 1 });
      let ws;
      if (TB.length) {
        ws = XLSX.utils.aoa_to_sheet(TB);
        XLSX.utils.sheet_add_json(ws, dados, { origin: TB.length });
        ws['!merges'] = TB.map((l, r) => l.length ? { s: { r, c: 0 }, e: { r, c: Math.max(0, cols.length - 1) } } : null).filter(Boolean);
      } else ws = XLSX.utils.json_to_sheet(dados);
      ws['!cols'] = cols.map((c) => ({ wch: Math.min(60, Math.max(10, c.length + 2, ...a.linhas.slice(0, 200).map((l) => String(l[c] ?? '').length))) }));
      XLSX.utils.book_append_sheet(wb, ws, a.nome.slice(0, 31));
    }
    XLSX.writeFile(wb, `${nomeArq}-${OL.hoje()}.xlsx`);
    toast('✓ Planilha Excel gerada');
  }
  function exportarTudoExcel() {
    const abas = [];
    abas.push({ nome: 'Produtos', linhas: DB.produtos.map((p) => ({ Código: p.codigo, Descrição: p.descricao, Embalagem: p.embalagem, ...Object.fromEntries(DB.config.faixasPermitidas.map((f) => [`Preço ${f}%`, p.precos[f]])), 'Emb. comercial': p.embComercial, 'Cx. transporte': p.caixaTransp, Situação: p.situacao })) });
    abas.push({ nome: 'Versões tabela', linhas: DB.tabelas.map((t) => ({ Nome: t.nome, Tipo: t.tipo, Vigência: fmtD(t.vigencia), 'Importada em': OL.fmtDH(t.importadoEm), Produtos: t.qtdProdutos, Arquivo: t.arquivo, Obs: t.obs })) });
    abas.push({ nome: 'Notas fiscais', linhas: DB.notas.map((n) => { const R = OL.com.resumoNota(n); return { NF: n.numero, Série: n.serie, Chave: n.chave, Emissão: fmtD(n.emissao), Cliente: n.cliente.nome, CNPJ: OL.fmtCNPJ(n.cliente.cnpj), Cidade: n.cliente.cidade, UF: n.cliente.uf, Pedido: n.pedido, 'Vl. produtos': n.valorProdutos, Frete: n.frete, Desconto: n.desconto, 'Total NF': n.valorTotal, Parcelas: n.parcelas.length, Recebido: R.recebido, 'Com. estimada': R.comEstimada, 'Com. calculada': R.comCalc, 'Com. reconhecida': R.comRec, 'Com. paga': R.comPaga, Recebimento: R.situacaoReceb, Comissão: R.situacaoCom, Origem: n.origem }; }) });
    abas.push({ nome: 'Itens NF', linhas: DB.notas.flatMap((n) => n.itens.map((i) => ({ NF: n.numero, Item: i.n, Código: i.codigo, 'Produto associado': i.produtoCodigo, Descrição: i.descricao, Un: i.unidade, Qtd: i.qtd, 'Vl. unit.': i.vUnit, 'Vl. produtos': i.vProd, Frete: i.frete, Desconto: i.desconto, Base: OL.com.baseItem(i), Faixa: i.faixa, 'Origem faixa': i.faixaOrigem, Motivo: i.faixaMotivo }))) });
    abas.push({ nome: 'Parcelas', linhas: DB.notas.flatMap((n) => OL.com.resumoNota(n).parcelas.map((p) => ({ NF: n.numero, Parcela: `${p.n}/${p.de}`, Duplicata: p.nDup, Vencimento: fmtD(p.venc), Valor: p.valor, Recebido: p.recebido, 'Data receb.': fmtD(p.dataReceb), Situação: p.situacaoReceb, 'Com. prevista': p.comPrev, 'Com. calculada': p.comCalc, 'Com. reconhecida': p.comRec, 'Com. paga': p.comPaga, 'Situação comissão': p.situacaoCom }))) });
    abas.push({ nome: 'Recebimentos manuais', linhas: DB.recebimentos.map((r) => ({ NF: r.nf, Parcela: r.parcela, Data: fmtD(r.data), Valor: r.valor, Obs: r.obs })) });
    abas.push({ nome: 'Relatórios Olimed', linhas: DB.relatorios.flatMap((r) => r.linhas.map((l) => ({ Período: `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}`, NF: l.nf, Parcela: l.parcela, Cliente: l.cliente, Emissão: fmtD(l.emissao), 'Vl. título': l.valorTitulo, Vencimento: fmtD(l.vencimento), Recebido: l.recebido, 'Recebido em': fmtD(l.dataReceb), Disponibilizado: fmtD(l.dataDisp), 'Dev./Abat.': l.devolucao, Comissão: l.comissao }))) });
    abas.push({ nome: 'Pagamentos', linhas: DB.pagamentos.map((p) => { const r = DB.relatorios.find((x) => x.id === p.relatorioId); return { Data: fmtD(p.data), Valor: p.valor, Relatório: r ? `${fmtD(r.periodoIni)} a ${fmtD(r.periodoFim)}` : p.relatorioId, Obs: p.obs }; }) });
    abas.push({ nome: 'Clientes', linhas: OL.cli.consolidar().map((c) => ({ CNPJ: OL.fmtCNPJ(c.cnpj), 'Razão social': c.razao, Fantasia: c.fantasia, Cidade: c.cidade, UF: c.uf, Telefone: OL.fmtFone(c.fone), 'E-mail': c.email, NFs: c.nfs.length, Faturado: c.faturado, Recebido: c.recebido, 'Com. reconhecida': c.comRec })) });
    abas.push({ nome: 'Histórico', linhas: DB.auditoria.map((a) => ({ Data: OL.fmtDH(a.em), Ação: a.acao, Detalhe: a.detalhe })) });
    exportarExcel('olimed-todas-as-tabelas', abas);
  }

  /* ===================== PASTA (OneDrive) ===================== */
  let DIR = null, conectado = false, tGrav = null, gravando = false, erroPasta = '';
  /* 17/12/2026: antes de CADA gravação o arquivo da pasta é relido. Se outro computador gravou no meio
     tempo, pergunta em vez de gravar por cima; se estiver ilegível, não grava (só depois de guardar uma
     cópia e você confirmar). pendencia: '' | 'conflito' | 'ilegivel' */
  const PS = window.SCHIBELGS_PASTA;
  let pendencia = '', sincronizando = false;
  const lerEnvio = () => { try { return JSON.parse(localStorage.getItem('olimed_gc_pasta_enviado') || 'null') || {}; } catch { return {}; } };
  /** base = última versão em comum entre este navegador e a pasta */
  const marcarBase = (alt, gravou) => { try { localStorage.setItem('olimed_gc_pasta_enviado', JSON.stringify({ em: (!gravou && lerEnvio().em) || OL.agoraISO(), alteradoEm: alt })); } catch (e) { console.warn(e); } };
  const altDe = (o) => o.dados.config?.alteradoEm || '';
  const janelaAberta = () => !!document.querySelector('dialog[open]');
  /** { txt, obj }, null se o arquivo não existe; erro "ilegivel" se existe e não dá para usar */
  async function lerArquivoPasta() {
    const r = await PS.lerDados(DIR, ARQ_DADOS), erro = r ? await validar(r.obj) : '';
    if (erro) throw PS.erroIlegivel(`${ARQ_DADOS}: ${erro}`);
    return r;
  }
  function falhou(e) {
    console.error(e);
    const msg = e.message || String(e), novo = msg !== erroPasta;
    erroPasta = msg; if (e.ilegivel) pendencia = 'ilegivel';
    if (novo) toast(e.ilegivel ? '⚠️ Não consegui ler o arquivo da pasta, então nada foi gravado por cima dele. Os dados continuam salvos neste navegador.' : '⚠️ Não consegui gravar na pasta. Os dados continuam salvos neste navegador.', 'aviso', 8000);
  }
  function marcarConflito() {
    if (pendencia !== 'conflito') toast('⚠️ Outro computador alterou os dados na pasta. Clique no aviso da pasta para escolher a versão.', 'aviso', 8000);
    pendencia = 'conflito'; faixa();
  }
  async function copiaDiaria(txt) { // a primeira gravação do dia guarda o arquivo de antes
    try {
      const bk = await DIR.getDirectoryHandle('backups', { create: true }), nome = `olimed_dados_${OL.hoje()}.json`;
      try { await bk.getFileHandle(nome); return; } catch (e) { if (e.name !== 'NotFoundError') throw e; }
      await PS.gravarConferido(bk, nome, txt);
    } catch (e) { console.warn('cópia diária', e); }
  }
  /** aceito: versão da pasta que você já decidiu substituir; semLer: o arquivo ilegível já foi copiado.
      Devolve true só se gravou e conferiu. */
  async function gravarPasta({ aceito, semLer = false } = {}) {
    if (!conectado) return false;
    if (gravando) { agendar(); return false; }
    gravando = true;
    let conflito = false, ok = false;
    try {
      const r = semLer ? null : await lerArquivoPasta();
      if (r) {
        const altA = altDe(r.obj);
        conflito = altA !== aceito && !(altA && (altA === lerEnvio().alteradoEm || altA === DB.config.alteradoEm));
      }
      if (!conflito) {
        if (r) await copiaDiaria(r.txt);
        const b = await montarBackup();
        await PS.gravarConferido(DIR, ARQ_DADOS, JSON.stringify(b));
        marcarBase(altDe(b), true);
        erroPasta = ''; pendencia = ''; ok = true;
      }
    } catch (e) { falhou(e); }
    finally { gravando = false; faixa(); }
    if (!conflito) return ok;
    if (document.hidden || janelaAberta() || sincronizando) { marcarConflito(); return false; } // não fecha o que você está preenchendo
    return sincronizarAbertura();
  }
  function agendar() { if (!conectado) return; clearTimeout(tGrav); tGrav = setTimeout(gravarPasta, 2500); faixa(true); }

  async function conectar(pedir) {
    if (!('showDirectoryPicker' in window)) { faixa(); return false; }
    try {
      // pasta própria; se não houver, a pasta dos sistemas escolhida uma vez (capa/js/pasta-sistemas.js)
      DIR = DIR || await OL.db.sistemaGet('pastaDados') || (window.SCHIBELGS_PASTA ? await window.SCHIBELGS_PASTA.obter() : null);
      if (DIR && window.SCHIBELGS_NUVEM) DIR = window.SCHIBELGS_NUVEM.reviver(DIR); // iPhone: pasta do OneDrive guardada no navegador volta sem as funções
      if (!DIR) { faixa(); return false; }
      let p = await DIR.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && pedir) p = await DIR.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { faixa(); return false; }
      // reorganização 06/12/2026: os arquivos do Olimed ficam na subpasta "olimed" da pasta escolhida
      if (DIR.name !== 'olimed') DIR = await DIR.getDirectoryHandle('olimed', { create: true });
      conectado = true;
      await sincronizarAbertura();
      const extras = await PS.copiasDeConflito(DIR, ARQ_DADOS);
      if (extras.length) toast(`⚠️ O OneDrive criou ${extras.length} cópia(s) de conflito na pasta olimed: ${extras.join(', ')}. Pode haver alterações só nelas; confira antes de apagar.`, 'aviso', 12000);
      faixa();
      return true;
    } catch (e) { console.error(e); erroPasta = e.message; faixa(); return false; }
  }
  function escolherVersao(arq, altA, altL) {
    return new Promise((res) => {
      let resp = ''; // fechou sem escolher: nada é gravado
      const d = modal(`<div class="m-h"><h3>Dados diferentes na pasta</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
        <div class="m-b"><p>A pasta e este navegador têm versões diferentes dos dados. Escolha qual usar; a outra fica guardada como cópia.</p>
          <p class="mt-s"><b>Pasta</b> (${OL.fmtDH(altA) || '—'}${arq.computador ? `, computador "${esc(arq.computador)}"` : ''})<br><span class="small">${esc(arq.contagem || '')}</span></p>
          <p class="mt-s"><b>Este navegador</b> (${OL.fmtDH(altL) || '—'})<br><span class="small">${esc(contagem(DB))}</span></p></div>
        <div class="m-f"><button class="btn btn-o" id="vsNav">Manter os deste navegador</button><button class="btn btn-p" id="vsPasta">Usar os dados da pasta</button></div>`, { largura: 's', aoFechar: () => res(resp) });
      $('#vsNav', d).onclick = () => { resp = 'navegador'; d.close(); };
      $('#vsPasta', d).onclick = () => { resp = 'pasta'; d.close(); };
    });
  }
  /** Decide entre o arquivo da pasta e os dados do navegador, sem sobrescrever sem perguntar. true: ficaram iguais. */
  async function sincronizarAbertura() {
    if (!conectado || sincronizando) return false;
    sincronizando = true;
    try { return await compararComPasta(); }
    catch (e) { falhou(e); return false; }
    finally { sincronizando = false; faixa(); }
  }
  async function compararComPasta() {
    const r = await lerArquivoPasta(), vazioLocal = !DB.notas.length && !DB.produtos.length && !DB.relatorios.length;
    if (!r) return vazioLocal ? true : gravarPasta(); // o arquivo não existe mesmo
    const arq = r.obj, altA = altDe(arq), altL = DB.config.alteradoEm || '';
    const resolvido = () => { marcarBase(altA); pendencia = ''; erroPasta = ''; return true; };
    if (altA && altA === altL) return resolvido();
    const daPasta = arq.dados;
    if (vazioLocal) { await OL.db.substituirTudo(daPasta); toast('☁️ Dados carregados da pasta do OneDrive.'); OL.app.render(); return resolvido(); }
    if (altA && altA === lerEnvio().alteradoEm) return gravarPasta(); // a pasta não mudou: só este navegador tem novidade
    if (janelaAberta()) { marcarConflito(); return false; }
    const escolha = await escolherVersao(arq, altA, altL);
    if (escolha === 'pasta') {
      OL.baixar(`olimed-copia-navegador-${carimbo()}.json`, JSON.stringify(await montarBackup()), 'application/json');
      await OL.db.substituirTudo(daPasta); toast('☁️ Dados da pasta carregados.'); OL.app.render(); return resolvido();
    }
    if (escolha !== 'navegador') { marcarConflito(); return false; }
    const bk = await DIR.getDirectoryHandle('backups', { create: true });
    if (!(await PS.gravarBackup(bk, `olimed_dados_substituido_${carimbo()}.json`, r.txt))) throw new Error('Não consegui guardar a cópia da versão da pasta; nada foi substituído.');
    return gravarPasta({ aceito: altA });
  }
  /** clique no aviso: tenta de novo e, se o arquivo continuar ilegível, oferece guardar uma cópia e regravar */
  async function resolverPendencia() {
    if (await sincronizarAbertura()) { toast('✓ Dados gravados na pasta.'); return true; }
    if (pendencia !== 'ilegivel') return false;
    if (!(await confirmar(`<p><b>Não consegui usar o ${esc(ARQ_DADOS)} da pasta.</b></p><p class="small">${esc(erroPasta)}</p><p class="mt-s">Se o OneDrive ainda estiver baixando o arquivo, cancele e tente daqui a pouco.</p><p class="mt-s">Se ele estiver danificado, posso guardar uma cópia dele em backups/ e gravar os dados deste navegador:</p><p class="small">${esc(contagem(DB))}</p>`, { titulo: 'Arquivo ilegível', ok: 'Guardar cópia e gravar', perigo: true }))) return false;
    const copia = await PS.guardarComoEsta(DIR, ARQ_DADOS, `olimed_dados_ilegivel_${carimbo()}.json`);
    if (!copia) { toast('⚠️ Não consegui guardar a cópia do arquivo. Nada foi gravado.', 'erro', 8000); return false; }
    if (!(await gravarPasta({ semLer: true }))) return false;
    toast(`✓ Gravado. O arquivo anterior ficou em backups/${copia}.`, 'ok', 7000); return true;
  }
  async function escolherPasta() {
    if (!('showDirectoryPicker' in window)) return toast('Este navegador não permite gravar em pastas. Use Chrome ou Edge no computador, ou faça backups manuais.', 'aviso', 7000);
    try {
      const d = await window.showDirectoryPicker({ id: 'schibelgs-dados', mode: 'readwrite' });
      DIR = d; conectado = false;
      await OL.db.sistemaSet('pastaDados', d);
      if (window.SCHIBELGS_PASTA) await window.SCHIBELGS_PASTA.guardar(d); // os outros sistemas passam a usar esta pasta
      OL.db.auditar('pasta_configurada', d.name); await OL.db.salvar('auditoria');
      await conectar(true);
      toast('✓ Pasta configurada: ' + d.name);
      render();
    } catch (e) { if (e.name !== 'AbortError') toast('Não consegui usar essa pasta: ' + e.message, 'erro'); }
  }
  function faixa(pend) {
    const el = $('#pastaChip');
    if (!el) return;
    const env = JSON.parse(localStorage.getItem('olimed_gc_pasta_enviado') || 'null');
    let t, c;
    if (!('showDirectoryPicker' in window)) { t = '💾 Só neste navegador'; c = 'war'; }
    else if (!DIR) { t = '☁️ Ligar à pasta do OneDrive'; c = 'war'; }
    else if (!conectado) { t = '☁️ Reconectar pasta (1 clique)'; c = 'war'; }
    else if (pendencia === 'conflito') { t = '⚠️ Dados diferentes na pasta: clique para escolher'; c = 'err'; }
    else if (pendencia === 'ilegivel') { t = '⚠️ Arquivo da pasta ilegível: clique para resolver'; c = 'err'; }
    else if (erroPasta) { t = '⚠️ Erro ao gravar na pasta'; c = 'err'; }
    else if (pend || gravando) { t = '☁️ Gravando…'; c = 'inf'; }
    else { t = `☁️ Pasta · ${env ? new Date(env.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ok'}`; c = 'suc'; }
    el.textContent = t; el.className = 'chip-btn c-' + c;
    el.title = DIR ? `Pasta: ${DIR.name} · arquivo ${ARQ_DADOS}` : 'Grave automaticamente os dados numa pasta do OneDrive';
  }
  function cliqueChip() { if (!DIR) return escolherPasta(); if (!conectado) return conectar(true); if (pendencia) return resolverPendencia(); OL.app.go('backup'); }

  /* ===================== TELA ===================== */
  function render() {
    const el = $('#bkInfo');
    if (!el) return;
    const ult = DB.config.ultimoBackup;
    const dias = ult ? Math.floor((Date.now() - new Date(ult)) / 864e5) : null;
    el.innerHTML = `<div class="info-grid">
      <div class="${!ult || dias > 7 ? 'alerta' : ''}"><span>Último backup baixado</span>${ult ? `${OL.fmtDH(ult)} (${dias === 0 ? 'hoje' : dias + ' dia(s)'})` : '<b>nunca</b>'}</div>
      <div><span>Última alteração</span>${OL.fmtDH(DB.config.alteradoEm) || '—'}</div>
      <div><span>Pasta automática</span>${DIR ? esc(DIR.name) + (conectado ? ' · conectada' : ' · desconectada') : 'não configurada'}</div>
      <div><span>Registros</span>${contagem(DB)}</div></div>
      ${!ult || dias > 7 ? '<div class="alert a-war mt-s">⚠️ Recomenda-se baixar um backup pelo menos uma vez por semana e após importar relatórios.</div>' : ''}`;
    const h = $('#bkHistorico');
    const A = [...DB.auditoria].reverse().slice(0, 300);
    h.innerHTML = A.length ? `<table><thead><tr><th>Data</th><th>Ação</th><th>Detalhe</th></tr></thead><tbody>${A.map((a) => `<tr><td class="nowrap">${OL.fmtDH(a.em)}</td><td>${esc(a.acao.replace(/_/g, ' '))}</td><td class="wrap">${esc(a.detalhe)}</td></tr>`).join('')}</tbody></table>` : OL.vazio('🕘', 'Nenhuma alteração registrada.');
    faixa();
  }

  /* Botão 💾 Salvar (10/12/2026, pedido do usuário): grava na hora, no navegador e no arquivo da pasta.
     A gravação automática continua funcionando igual; o botão só força salvar agora e confirma. */
  async function salvarAgora() {
    const b = $('#btnSalvar'); if (b) { b.disabled = true; b.textContent = '💾 Salvando…'; }
    const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    try {
      clearTimeout(tGrav); tGrav = null;
      await OL.db.gravarAgora();
      if (!('showDirectoryPicker' in window)) return toast('✓ Salvo neste navegador às ' + hora() + '. Para ter o arquivo, use Backup.', 'ok', 5000);
      if (!DIR) { await escolherPasta(); if (!conectado) return toast('Escolha a pasta "20 - SISTEMA REPRESENTADAS" para salvar o arquivo.', 'aviso', 6000); }
      else if (!conectado && !(await conectar(true))) return toast('Permita o acesso à pasta para salvar o arquivo.', 'aviso', 6000);
      for (let i = 0; gravando && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
      if (pendencia ? await resolverPendencia() : await gravarPasta()) toast('✓ Salvo às ' + hora() + ' em ' + ARQ_DADOS, 'ok', 4000);
    } catch (e) { console.error(e); toast('⚠️ Não consegui salvar: ' + (e.message || e), 'erro', 7000); }
    finally { if (b) { b.disabled = false; b.textContent = '💾 Salvar'; } }
  }

  function init() {
    $('#bkBaixar').onclick = baixarBackup;
    $('#bkRestaurar').onclick = restaurar;
    $('#bkJSON').onclick = exportarJSON;
    $('#bkExcel').onclick = exportarTudoExcel;
    $('#bkPasta').onclick = escolherPasta;
    $('#bkSincronizar').onclick = async () => { if (!conectado && !(await conectar(true))) return toast('Configure a pasta primeiro.', 'aviso'); if (pendencia ? await resolverPendencia() : await gravarPasta()) toast('✓ Dados gravados na pasta.'); render(); };
    $('#pastaChip').onclick = cliqueChip;
    $('#btnSalvar').onclick = salvarAgora;
    OL.db.aoSalvar(() => agendar());
    document.addEventListener('visibilitychange', () => { if (document.hidden && tGrav) { clearTimeout(tGrav); gravarPasta(); } });
    conectar(false);
  }

  OL.io = { init, render, exportarExcel, montarBackup, baixarBackup, restaurar, validar, exportarTudoExcel, conectar, sha256, APP };
})(window.OL);
