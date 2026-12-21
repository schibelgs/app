/* =====================================================================
   SCHIBELGS – FINANCEIRO · pasta.js
   Backup (arquivo .json com SHA-256), restauração com validação e
   cópia de segurança antes, Lixeira (restaurar excluídos), histórico
   (auditoria) e gravação automática na pasta do OneDrive, no mesmo
   padrão dos outros sistemas:
     financeiro/financeiro_dados.json  +  financeiro/backups/financeiro_dados_AAAA-MM-DD.json
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, confirmar, $ } = OL;
  const F = OL.fin;
  const APP = 'schibelgs-financeiro-2'; // sistema refeito do zero em 11/12/2026: backups do sistema antigo não entram aqui
  const ARQ_DADOS = 'financeiro_dados.json';
  const SUBPASTA = 'financeiro';
  const CH_ENVIO = 'financeiro_pasta_enviado';
  const NOMES = { contas: 'contas', cartoes: 'cartões', faturas: 'faturas pagas', categorias: 'categorias', estabelecimentos: 'nomes de estabelecimentos', lancamentos: 'lançamentos', transferencias: 'transferências', documentos: 'planilhas guardadas' };

  async function sha256(txt) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const contagem = (d) => OL.COLECOES.filter((c) => c !== 'auditoria').map((c) => `${NOMES[c] || c}: ${(d[c] || []).length}`).join(' · ');
  async function montarBackup() {
    const dados = OL.db.exportarTudo();
    return { app: APP, esquema: OL.VERSAO_ESQUEMA, exportadoEm: OL.agoraISO(), computador: localStorage.getItem('schibelgs_computador') || '', contagem: contagem(dados), sha256: await sha256(JSON.stringify(dados)), dados };
  }
  /** backup baixado: dados + documentos (12/12/2026). O arquivo da pasta leva só os dados: lá os documentos já são arquivos separados. */
  async function montarCompleto() {
    const b = await montarBackup(), r = await OL.docs.exportar();
    return { ...b, documentos: r.documentos, documentosFaltando: r.faltam };
  }
  const carimbo = () => { const d = new Date(); return `${OL.hoje()}_${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`; };

  /* 14/12/2026: grava em financeiro/backups; só vai para Downloads se não der para usar a pasta */
  async function baixarBackup(antesDeApagar = false) { // true: nome próprio, que a regra "fica só o último" nunca apaga
    const P = window.SCHIBELGS_PASTA, bk = P ? await P.abrirBackups('financeiro', DIR) : null;
    const b = await montarCompleto(), nome = `financeiro-${antesDeApagar ? 'antes-de-apagar' : 'backup'}-${carimbo()}.json`, txt = JSON.stringify(b);
    const gravado = bk ? await P.gravarBackup(bk, nome, txt) : '';
    if (!gravado) OL.baixar(nome, txt, 'application/json');
    // backup sem algum documento não substitui o anterior
    const limpo = !gravado || antesDeApagar ? '' : b.documentosFaltando.length ? 'Os anteriores foram guardados' : (await P.apagarAnteriores(bk, gravado, 'financeiro-backup-')).replace(/\.$/, '');
    const onde = gravado ? `Backup gravado em financeiro/backups: ${gravado}${limpo ? '. ' + limpo : ''}` : 'Não consegui usar a pasta financeiro/backups. O backup foi para Downloads';
    DB.config.ultimoBackup = b.exportadoEm;
    OL.db.auditar('backup_exportado', `${b.contagem} · documentos: ${b.documentos.length}${b.documentosFaltando.length ? ` (faltaram ${b.documentosFaltando.length})` : ''}`);
    await OL.db.salvar('config', 'auditoria');
    if (b.documentosFaltando.length) toast(`${onde}. Atenção: ${b.documentosFaltando.length} documento(s) não estão neste computador e ficaram de fora. Ligue a pasta do OneDrive e baixe de novo.`, 'aviso', 10000);
    else toast(`${gravado ? '✓' : '⚠️'} ${onde} (com ${b.documentos.length} documento(s)).`, gravado ? 'ok' : 'aviso', 8000);
    render();
  }

  /** Validação completa antes de importar. Devolve { erro, avisos[] }. */
  async function validar(obj) {
    const avisos = [];
    if (obj && obj.app === 'schibelgs-financeiro') return { erro: 'Este é um backup do Financeiro ANTIGO (antes de 11/12/2026). O sistema foi refeito do zero e não usa esses dados. O sistema antigo inteiro está guardado em backups/financeiro-antigo-antes-do-zero-2026-12-11.', avisos };
    if (!obj || obj.app !== APP || !obj.dados || typeof obj.dados !== 'object') return { erro: 'Este arquivo não é um backup do Financeiro da Schibelgs.', avisos };
    if (obj.esquema > OL.VERSAO_ESQUEMA) return { erro: 'Backup gerado por uma versão mais nova do sistema. Atualize os arquivos do sistema antes.', avisos };
    if (!obj.sha256) return { erro: 'Backup sem código de verificação (SHA-256): não é possível garantir que está inteiro.', avisos };
    if ((await sha256(JSON.stringify(obj.dados))) !== obj.sha256) return { erro: 'Falha na verificação de integridade (SHA-256): o arquivo foi alterado ou está corrompido.', avisos };
    const d = obj.dados;
    for (const c of OL.COLECOES) if (d[c] != null && !Array.isArray(d[c])) return { erro: `Estrutura inválida em "${c}".`, avisos };
    for (const c of OL.COLECOES) {
      const ids = new Set();
      for (const x of d[c] || []) {
        if (!x || typeof x.id !== 'string') return { erro: `Registro sem identificador em "${c}".`, avisos };
        if (ids.has(x.id)) return { erro: `Identificador repetido em "${c}" (${x.id}).`, avisos };
        ids.add(x.id);
      }
    }
    const inteiro = (v) => Number.isInteger(v) && v >= 0;
    for (const l of d.lancamentos || []) {
      if (!['despesa', 'receita'].includes(l.tipo)) return { erro: `Lançamento com tipo inválido: ${l.descricao || l.id}.`, avisos };
      if (!inteiro(l.valor)) return { erro: `Lançamento com valor inválido: ${l.descricao || l.id}.`, avisos };
      if (!F.ehData(l.data)) return { erro: `Lançamento com data inválida: ${l.descricao || l.id}.`, avisos };
    }
    for (const t of d.transferencias || []) if (!inteiro(t.valor) || !F.ehData(t.data) || !t.deId || !t.paraId) return { erro: 'Transferência com valor, data ou contas inválidos.', avisos };
    for (const f of d.faturas || []) for (const p of f.pagamentos || []) if (!inteiro(p.valor) || !F.ehData(p.data)) return { erro: 'Pagamento de fatura inválido.', avisos };
    const contas = new Set((d.contas || []).map((c) => c.id)), cartoes = new Set((d.cartoes || []).map((c) => c.id));
    let semConta = 0;
    for (const l of d.lancamentos || []) { if (l.cartaoId && !cartoes.has(l.cartaoId)) semConta++; if (l.contaId && !contas.has(l.contaId)) semConta++; }
    for (const t of d.transferencias || []) { if (!contas.has(t.deId)) semConta++; if (!contas.has(t.paraId)) semConta++; }
    if (semConta) avisos.push(`${semConta} registro(s) apontam para conta ou cartão que não está no backup.`);
    return { erro: '', avisos };
  }
  async function restaurar() {
    const [f] = await OL.escolherArquivos('.json');
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch { return toast('Arquivo inválido (não é JSON).', 'erro'); }
    const { erro, avisos } = await validar(obj);
    if (erro) return toast(erro, 'erro', 9000);
    const atual = OL.db.exportarTudo();
    const linha = (c) => `<tr><td>${NOMES[c]}</td><td class="num">${(atual[c] || []).length}</td><td class="num">${(obj.dados[c] || []).length}</td></tr>`;
    if (!await confirmar(`<p>Restaurar <b>${esc(f.name)}</b> (gerado em ${OL.fmtDH(obj.exportadoEm)})? Tudo o que está neste navegador será substituído pelo backup.</p>
      <table class="mt-s"><thead><tr><th></th><th class="num">Agora</th><th class="num">Backup</th></tr></thead><tbody>${OL.COLECOES.filter((c) => c !== 'auditoria').map(linha).join('')}</tbody></table>
      ${avisos.map((a) => `<div class="alert a-war mt-s">${esc(a)}</div>`).join('')}
      <p class="small mt-s">Documentos neste backup (notas, faturas, boletos e planilhas): <b>${(obj.documentos || []).length}</b>. Os que já estão aqui não são trocados nem apagados.</p>
      <p class="small muted mt-s">✅ Integridade verificada. Antes de restaurar, o sistema baixa uma cópia dos dados atuais.</p>`, { titulo: 'Restaurar backup', ok: 'Baixar cópia e restaurar', perigo: true })) return;
    OL.baixar(`financeiro-antes-de-restaurar-${carimbo()}.json`, JSON.stringify(await montarCompleto()), 'application/json');
    await OL.db.sistemaSet('antes_de_restaurar_' + Date.now(), atual);
    const aud = (obj.dados.auditoria || []).concat(DB.auditoria.filter((a) => !(obj.dados.auditoria || []).some((b) => b.id === a.id))); // histórico não se perde
    const docs = await OL.docs.importar(obj.documentos);
    await OL.db.substituirTudo({ ...obj.dados, auditoria: aud });
    OL.db.auditar('backup_restaurado', `${f.name} · ${obj.contagem || ''}`);
    await OL.db.salvar('auditoria');
    if (docs.ruins.length) toast(`Backup restaurado, mas ${docs.ruins.length} documento(s) estavam com defeito e não voltaram: ${docs.ruins.join(', ')}`, 'aviso', 12000);
    else toast(`✓ Backup restaurado.${docs.novos ? ` ${docs.novos} documento(s) voltaram.` : ''}`);
    OL.app.render();
  }

  /* ===================== LIXEIRA ===================== */
  function renderLixeira() {
    const L = [
      ...DB.lancamentos.filter((x) => x.excluido).map((x) => ({ col: 'lancamentos', x, txt: `${x.tipo === 'receita' ? 'Receita' : 'Despesa'}: ${OL.lanc.descricaoComParcela(x)}`, valor: x.valor, data: x.data })),
      ...DB.transferencias.filter((x) => x.excluido).map((x) => ({ col: 'transferencias', x, txt: `Transferência: ${x.descricao}`, valor: x.valor, data: x.data })),
    ].sort((a, b) => ((a.x.excluidoEm || '') < (b.x.excluidoEm || '') ? 1 : -1));
    $('#bkLixeira').innerHTML = L.length ? `<table><thead><tr><th>Excluído em</th><th>O quê</th><th>Data</th><th class="num">Valor</th><th></th></tr></thead><tbody>${L.map((i) => `<tr><td class="nowrap" data-r="Excluído em">${OL.fmtDH(i.x.excluidoEm)}</td><td data-r="O quê">${esc(i.txt)}</td><td data-r="Data">${OL.fmtD(i.data)}</td><td class="num" data-r="Valor">${i.valor != null ? F.brlC(i.valor) : ''}</td><td class="acoes"><button class="btn btn-o btn-sm" data-restaurar="${i.col}|${i.x.id}">Restaurar</button></td></tr>`).join('')}</tbody></table>` : OL.vazio('🗑️', 'A Lixeira está vazia.');
  }
  async function restaurarItem(col, id) {
    const x = DB[col].find((y) => y.id === id); if (!x) return;
    delete x.excluido; delete x.excluidoEm;
    if (x.historico) x.historico.push({ em: OL.agoraISO(), acao: 'restaurado da Lixeira', detalhe: '' });
    OL.db.auditar('restaurado_da_lixeira', `${col} · ${x.descricao || x.nome || id}`);
    await OL.db.salvar(col, 'auditoria'); toast('✓ Restaurado.'); OL.app.render();
  }

  /* ===================== APAGAR TODOS OS MOVIMENTOS (pedido em 11/12/2026) =====================
     Regra confirmada pelo usuário: apaga SÓ os movimentos (lançamentos, transferências e pagamentos de fatura).
     Contas, cartões, categorias e nomes aprendidos ficam.
     Nada some de verdade: tudo vai para a Lixeira com a marca do lote, e um backup é baixado antes.
     (Apagar de verdade faria o arquivo do OneDrive trazer tudo de volta na próxima junção.) */
  const MOVIMENTOS = { lancamentos: 'lançamentos', transferencias: 'transferências', faturas: 'pagamentos de fatura' };
  const ativosMov = () => Object.keys(MOVIMENTOS).map((c) => [c, DB[c].filter((x) => !x.excluido)]);
  function apagarMovimentos() {
    const lista = ativosMov(), total = lista.reduce((s, [, L]) => s + L.length, 0);
    if (!total) return toast('Não há movimentos para apagar.', 'aviso');
    const d = OL.modal(`<div class="m-h"><h3>🗑️ Apagar todos os movimentos</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p><b>Vai apagar:</b> ${lista.filter(([, L]) => L.length).map(([c, L]) => `${L.length} ${MOVIMENTOS[c]}`).join(', ')}.</p>
        <p class="mt-s"><b>Fica como está:</b> contas, cartões, categorias e nomes de estabelecimentos aprendidos.</p>
        <div class="alert a-info mt-s">Antes de apagar, o sistema <b>baixa um backup</b>. O que for apagado vai para a <b>Lixeira</b> e pode voltar com o botão "Desfazer".</div>
        <div class="field mt-s"><label for="apTexto">Para confirmar, digite APAGAR</label><input id="apTexto" autocomplete="off"></div>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-danger" id="apOk" disabled>Apagar ${total} movimento(s)</button></div>`, { largura: 's' });
    const inp = $('#apTexto', d), ok = $('#apOk', d);
    inp.addEventListener('input', () => { ok.disabled = OL.norm(inp.value) !== 'APAGAR'; });
    ok.onclick = async () => {
      if (OL.norm(inp.value) !== 'APAGAR') return;
      ok.disabled = true; ok.textContent = 'Apagando…';
      try { await baixarBackup(true); } catch (e) { console.error(e); toast('Não consegui baixar o backup: nada foi apagado.', 'erro', 8000); ok.disabled = false; ok.textContent = 'Apagar'; return; }
      const agora = OL.agoraISO(), lote = 'ap' + Date.now().toString(36), cont = [];
      for (const [c, L] of ativosMov()) {
        for (const x of L) {
          x.excluido = true; x.excluidoEm = agora; x.apagadoLote = lote;
          if (Array.isArray(x.historico)) x.historico.push({ em: agora, acao: 'excluído', detalhe: 'botão "Apagar todos os movimentos"' });
        }
        if (L.length) cont.push(`${L.length} ${MOVIMENTOS[c]}`);
      }
      DB.config.ultimoApagarTudo = lote;
      OL.db.auditar('movimentos_apagados', `lote ${lote} · ${cont.join(', ')} (foram para a Lixeira; backup baixado antes)`);
      await OL.db.salvar(...Object.keys(MOVIMENTOS), 'config', 'auditoria');
      d.close();
      toast('✓ Movimentos apagados. Estão na Lixeira; o botão "Desfazer" traz de volta.', 'ok', 7000);
      OL.app.render();
    };
    setTimeout(() => inp.focus(), 30);
  }
  async function desfazerApagar() {
    const lote = DB.config.ultimoApagarTudo;
    const itens = lote ? Object.keys(MOVIMENTOS).flatMap((c) => DB[c].filter((x) => x.apagadoLote === lote && x.excluido).map((x) => [c, x])) : [];
    if (!itens.length) return toast('Não há nada do último "Apagar" para trazer de volta.', 'aviso');
    if (!(await OL.confirmar(`Trazer de volta os <b>${itens.length}</b> movimento(s) do último "Apagar todos os movimentos"?`, { titulo: 'Desfazer', ok: 'Trazer de volta' }))) return;
    const agora = OL.agoraISO();
    for (const [, x] of itens) {
      delete x.excluido; delete x.excluidoEm; delete x.apagadoLote; x.alteradoEm = agora;
      if (Array.isArray(x.historico)) x.historico.push({ em: agora, acao: 'restaurado', detalhe: 'desfeito o "Apagar todos os movimentos"' });
    }
    DB.config.ultimoApagarTudo = '';
    OL.db.auditar('movimentos_restaurados', `lote ${lote} · ${itens.length} movimento(s) voltaram`);
    await OL.db.salvar(...Object.keys(MOVIMENTOS), 'config', 'auditoria');
    toast(`✓ ${itens.length} movimento(s) de volta.`); OL.app.render();
  }

  /* ===================== PASTA ===================== */
  let DIR = null, conectado = false, tGrav = null, gravando = false, erroPasta = '';
  /* 17/12/2026: arquivo da pasta ilegível ou reprovado na verificação nunca é substituído sozinho
     (antes era tratado como se não existisse). Só depois de guardar uma cópia e você confirmar. */
  const PS = window.SCHIBELGS_PASTA;
  let ilegivel = false;
  const lerArquivoPasta = () => PS.lerDados(DIR, ARQ_DADOS); // { txt, obj }, null se não existe, erro "ilegivel" se não dá para ler
  function falhou(e) {
    console.error(e);
    const msg = e.message || String(e), novo = msg !== erroPasta;
    erroPasta = msg; if (e.ilegivel) ilegivel = true;
    if (novo) toast(e.ilegivel ? '⚠️ Não consegui usar o arquivo da pasta, então nada foi gravado por cima dele. Os dados continuam salvos neste navegador.' : '⚠️ Não consegui gravar na pasta. Os dados continuam salvos neste navegador.', 'aviso', 8000);
  }

  /** 11/12/2026: junta os dados de outro aparelho (arquivo da pasta, OneDrive pelo celular, cópia de conflito)
      com os deste navegador. Nada é apagado: registros novos entram, pagamentos somam, vale a alteração mais recente.
      Devolve { ok, mudouRemoto }. */
  async function juntarCom(arq, origem) {
    const v = await validar(arq);
    if (v.erro) { toast(`O arquivo de ${origem} não passou na verificação e não foi usado: ${v.erro}`, 'erro', 9000); return { ok: false }; }
    const local = OL.db.exportarTudo();
    const r = OL.sinc.mesclar(local, arq.dados);
    if (r.mudouLocal) {
      await OL.db.sistemaSet('antes_de_juntar_ultimo', { em: OL.agoraISO(), origem, dados: local }); // cópia do estado anterior
      await OL.db.substituirTudo(r.dados);
      OL.db.auditar('dados_juntados', `${origem}${arq.computador ? ' (' + arq.computador + ')' : ''}: ${r.novosDoRemoto} registro(s) novo(s) recebido(s)`);
      await OL.db.salvar('auditoria');
      OL.app.render();
      if (r.novosDoRemoto) toast(`☁️ ${r.novosDoRemoto} registro(s) novo(s) recebido(s) de ${origem}.`);
    }
    return { ok: true, mudouRemoto: r.mudouRemoto };
  }
  /** cópias de conflito que o OneDrive cria quando dois aparelhos gravam juntos (ex.: financeiro_dados-NOTEBOOK.json) */
  async function juntarCopiasDeConflito() {
    try {
      for await (const [nome, h] of DIR.entries()) {
        if (h.kind !== 'file' || nome === ARQ_DADOS || !/^financeiro_dados.*\.json$/i.test(nome)) continue;
        try { await juntarCom(JSON.parse(await (await h.getFile()).text()), 'cópia ' + nome); } catch (e) { console.warn(nome, e); }
      }
    } catch (e) { console.warn('cópias de conflito', e); }
  }
  /** semLer: o arquivo ilegível já foi copiado para backups/. Devolve true só se gravou e conferiu. */
  async function gravarPasta({ semLer = false } = {}) {
    if (OL.db.parado()) return false; // o Financeiro foi aberto em outra aba: quem grava é ela
    if (!conectado || gravando) { if (gravando) agendar(); return false; }
    gravando = true;
    try {
      const atual = semLer ? null : await lerArquivoPasta();
      if (atual && !(await juntarCom(atual.obj, 'a pasta do OneDrive')).ok) throw PS.erroIlegivel(`${ARQ_DADOS} não passou na verificação`); // o celular pode ter gravado no meio tempo
      const txt = JSON.stringify(await montarBackup());
      if (atual) try { // cópia diária (a primeira gravação do dia guarda o arquivo de antes)
        const bk = await DIR.getDirectoryHandle('backups', { create: true });
        const nome = `financeiro_dados_${OL.hoje()}.json`;
        let existe = true; try { await bk.getFileHandle(nome); } catch (e) { if (e.name !== 'NotFoundError') throw e; existe = false; }
        if (!existe) await PS.gravarConferido(bk, nome, atual.txt);
      } catch (e) { console.warn('cópia diária', e); }
      await PS.gravarConferido(DIR, ARQ_DADOS, txt);
      localStorage.setItem(CH_ENVIO, JSON.stringify({ em: OL.agoraISO(), alteradoEm: DB.config.alteradoEm }));
      erroPasta = ''; ilegivel = false;
      await OL.notaCopia.enviarParaPasta(); // cópias das notas de comissão (12/12/2026)
      return true;
    } catch (e) { falhou(e); return false; }
    finally { gravando = false; faixa(); }
  }
  /** clique no aviso ou em Salvar: tenta de novo e, se o arquivo continuar ilegível, oferece guardar uma cópia e regravar */
  async function resolverIlegivel() {
    if (await gravarPasta()) { toast('✓ Dados gravados na pasta.'); return true; }
    if (!ilegivel) return false;
    if (!(await confirmar(`<p><b>Não consegui usar o ${esc(ARQ_DADOS)} da pasta.</b></p><p class="small">${esc(erroPasta)}</p><p class="mt-s">Se o OneDrive ainda estiver baixando o arquivo, cancele e tente daqui a pouco.</p><p class="mt-s">Se ele estiver danificado, posso guardar uma cópia dele em backups/ e gravar os dados deste navegador:</p><p class="small">${esc(contagem(DB))}</p>`, { titulo: 'Arquivo ilegível', ok: 'Guardar cópia e gravar', perigo: true }))) return false;
    const copia = await PS.guardarComoEsta(DIR, ARQ_DADOS, `financeiro_dados_ilegivel_${carimbo()}.json`);
    if (!copia) { toast('⚠️ Não consegui guardar a cópia do arquivo. Nada foi gravado.', 'erro', 8000); return false; }
    if (!(await gravarPasta({ semLer: true }))) return false;
    toast(`✓ Gravado. O arquivo anterior ficou em backups/${copia}.`, 'ok', 7000); return true;
  }
  function agendar() { if (!conectado) return; clearTimeout(tGrav); tGrav = setTimeout(gravarPasta, 2500); faixa(true); }

  async function conectar(pedir) {
    if (!('showDirectoryPicker' in window)) { faixa(); return false; }
    try {
      DIR = DIR || await OL.db.sistemaGet('pastaDados') || (window.SCHIBELGS_PASTA ? await window.SCHIBELGS_PASTA.obter() : null);
      if (window.SCHIBELGS_NUVEM) DIR = window.SCHIBELGS_NUVEM.reviver(DIR); // 21/12/2026: pasta do OneDrive pela internet (iPhone)
      if (!DIR) { faixa(); return false; }
      let p = await DIR.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && pedir) p = await DIR.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { faixa(); return false; }
      if (DIR.name !== SUBPASTA) DIR = await DIR.getDirectoryHandle(SUBPASTA, { create: true });
      conectado = true;
      await sincronizarAbertura();
      await OL.notaCopia.enviarParaPasta();
      faixa();
      return true;
    } catch (e) { console.error(e); erroPasta = e.message; faixa(); return false; }
  }
  const vazioLocal = () => !DB.lancamentos.length && !DB.contas.length && !DB.cartoes.length && !DB.transferencias.length;
  /** Ao conectar (e ao voltar para a aba): junta o arquivo da pasta e as cópias de conflito com este navegador. */
  async function sincronizarAbertura() {
    if (gravando) return;
    try {
      const arq = await lerArquivoPasta();
      await juntarCopiasDeConflito();
      if (!arq) { if (!vazioLocal()) await gravarPasta(); return; } // o arquivo não existe mesmo
      const r = await juntarCom(arq.obj, 'a pasta do OneDrive');
      if (!r.ok) throw PS.erroIlegivel(`${ARQ_DADOS} não passou na verificação`);
      if (ilegivel) { ilegivel = false; erroPasta = ''; faixa(); }
      if (r.mudouRemoto) await gravarPasta();
    } catch (e) { falhou(e); faixa(); }
  }
  async function escolherPasta() {
    if (!('showDirectoryPicker' in window)) return toast('Este navegador não permite gravar em pastas. Use Chrome ou Edge no computador, ou faça backups manuais.', 'aviso', 7000);
    try {
      const d = await window.showDirectoryPicker({ id: 'schibelgs-dados', mode: 'readwrite' });
      DIR = d; conectado = false;
      await OL.db.sistemaSet('pastaDados', d);
      if (window.SCHIBELGS_PASTA) await window.SCHIBELGS_PASTA.guardar(d);
      OL.db.auditar('pasta_configurada', d.name); await OL.db.salvar('auditoria');
      await conectar(true);
      toast('✓ Pasta configurada: ' + d.name);
      render();
    } catch (e) { if (e.name !== 'AbortError') toast('Não consegui usar essa pasta: ' + e.message, 'erro'); }
  }
  function faixa(pend) {
    const el = $('#pastaChip');
    if (!el) return;
    const env = JSON.parse(localStorage.getItem(CH_ENVIO) || 'null');
    let t, c;
    if (!('showDirectoryPicker' in window)) { t = '💾 Só neste navegador'; c = 'war'; }
    else if (!DIR) { t = '☁️ Ligar à pasta do OneDrive'; c = 'war'; }
    else if (!conectado) { t = '☁️ Reconectar pasta (1 clique)'; c = 'war'; }
    else if (ilegivel) { t = '⚠️ Arquivo da pasta ilegível: clique para resolver'; c = 'err'; }
    else if (erroPasta) { t = '⚠️ Erro ao gravar na pasta'; c = 'err'; }
    else if (pend || gravando) { t = '☁️ Gravando…'; c = 'inf'; }
    else { t = `☁️ Pasta · ${env ? new Date(env.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ok'}`; c = 'suc'; }
    el.textContent = t; el.className = 'chip-btn c-' + c;
    el.title = DIR ? `Pasta: ${DIR.name} · arquivo ${ARQ_DADOS}` : 'Grave automaticamente os dados numa pasta do OneDrive (escolha a pasta "20 - SISTEMA REPRESENTADAS")';
  }
  function cliqueChip() { if (!DIR) return escolherPasta(); if (!conectado) return conectar(true); if (ilegivel) return resolverIlegivel(); OL.app.go('backup'); }

  function render() {
    const el = $('#bkInfo');
    if (!el) return;
    const ult = DB.config.ultimoBackup;
    const dias = ult ? Math.floor((Date.now() - new Date(ult)) / 864e5) : null;
    el.innerHTML = `<div class="info-grid">
      <div class="${!ult || dias > 7 ? 'alerta' : ''}"><span>Último backup baixado</span>${ult ? `${OL.fmtDH(ult)} (${dias === 0 ? 'hoje' : dias + ' dia(s)'})` : '<b>nunca</b>'}</div>
      <div><span>Última alteração</span>${OL.fmtDH(DB.config.alteradoEm) || '—'}</div>
      <div><span>Pasta automática</span>${DIR ? esc(DIR.name) + (conectado ? ' · conectada' : ' · desconectada') : 'não configurada'}</div>
      <div><span>Registros</span>${contagem(DB)}</div></div>`;
    const h = $('#bkHistorico');
    const A = [...DB.auditoria].reverse().slice(0, 500);
    h.innerHTML = A.length ? `<table><thead><tr><th>Data</th><th>Ação</th><th>Detalhe</th></tr></thead><tbody>${A.map((a) => `<tr><td class="nowrap">${OL.fmtDH(a.em)}</td><td>${esc(a.acao.replace(/_/g, ' '))}</td><td class="wrap">${esc(a.detalhe)}</td></tr>`).join('')}</tbody></table>` : OL.vazio('🕘', 'Nenhuma alteração registrada.');
    OL.docs.render();
    renderLixeira();
    faixa();
  }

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
      if (ilegivel ? await resolverIlegivel() : await gravarPasta()) toast('✓ Salvo às ' + hora() + ' em ' + ARQ_DADOS, 'ok', 4000);
    } catch (e) { console.error(e); toast('⚠️ Não consegui salvar: ' + (e.message || e), 'erro', 7000); }
    finally { if (b) { b.disabled = false; b.textContent = '💾 Salvar'; } }
  }

  function init() {
    $('#bkBaixar').onclick = () => baixarBackup();
    $('#bkRestaurar').onclick = restaurar;
    $('#bkApagar').onclick = apagarMovimentos;
    $('#bkDesfazer').onclick = desfazerApagar;
    $('#bkPasta').onclick = escolherPasta;
    $('#bkSincronizar').onclick = async () => { if (!conectado && !(await conectar(true))) return toast('Configure a pasta primeiro.', 'aviso'); if (ilegivel ? await resolverIlegivel() : await gravarPasta()) toast('✓ Dados gravados na pasta.'); render(); };
    $('#pastaChip').onclick = cliqueChip;
    $('#btnSalvar').onclick = salvarAgora;
    $('#bkLixeira').addEventListener('click', (e) => { const b = e.target.closest('[data-restaurar]'); if (b) { const [c, id] = b.dataset.restaurar.split('|'); restaurarItem(c, id); } });
    OL.db.aoSalvar(() => agendar());
    document.addEventListener('visibilitychange', () => { if (document.hidden && tGrav) { clearTimeout(tGrav); gravarPasta(); } else if (!document.hidden && conectado) sincronizarAbertura(); });
    conectar(false);
  }

  OL.io = { init, render, montarBackup, montarCompleto, baixarBackup, restaurar, validar, conectar, sha256, juntarCom, pasta: () => (conectado ? DIR : null), APP };
})(window.OL);
