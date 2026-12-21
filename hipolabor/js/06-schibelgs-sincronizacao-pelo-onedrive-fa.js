
/* =====================================================================
   SCHIBELGS · SINCRONIZAÇÃO PELO ONEDRIVE (fase 1B · 05/12/2026)
   - Grava os dados em <pasta>/<sistema>_dados.json (e os PDFs em <sistema>_pdfs/)
     poucos segundos depois de cada alteração.
   - Ao abrir (e ao voltar para a aba), compara com o arquivo da pasta:
     só o arquivo mudou → carrega; só este computador mudou → grava;
     os dois mudaram → pergunta, guardando cópia do lado descartado.
   - 17/12/2026: antes de CADA gravação o arquivo da pasta é relido. Se outro computador
     gravou no meio tempo, pergunta em vez de gravar por cima; se o arquivo estiver
     ilegível, não grava (só grava depois de guardar uma cópia e você confirmar).
   - <sistema>_em-uso.json avisa quando o sistema está aberto em outro computador.
   ===================================================================== */
(() => {
  const SIS = 'hipolabor', NOME = 'Hipolabor', APP_BK = 'hipolabor-v2-backup';
  const ARQ_DADOS = SIS + '_dados.json', ARQ_USO = SIS + '_em-uso.json', DIR_PDF = SIS + '_pdfs';
  const CH_SINC = 'schibelgs_sinc_' + SIS, CH_PC = 'schibelgs_computador';
  const USO_VALIDO_MS = 3 * 60000, PULSO_MS = 60000, ESPERA_MS = 3000;
  let carregandoArq = false, DIR = null, conectado = false, gravando = false, deNovo = false, tGrav = null, tPulso = null, ultimoErro = '';
  let pendencia = '', sincronizando = false; // pendencia: '' | 'conflito' | 'ilegivel' (enquanto houver, nada é gravado por cima)
  const PS = window.SCHIBELGS_PASTA;
  const sessao = Math.random().toString(36).slice(2);
  /* 21/12/2026: identidade própria deste navegador, gerada uma vez. O nome digitado pode se repetir
     entre computadores (ou ficar "Computador" se deixado em branco); esta não. */
  const idPC = (() => { try { let v = localStorage.getItem('schibelgs_pc_id'); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('schibelgs_pc_id', v); } return v; } catch { return ''; } })();
  /** o em-uso.json é deste mesmo navegador? (arquivos antigos, sem pcId, ainda comparam pelo nome) */
  const mesmoPC = (u) => u.pcId ? u.pcId === idPC : u.computador === nomePC();

  const lerSinc = () => { try { return JSON.parse(localStorage.getItem(CH_SINC) || '{}') || {}; } catch { return {}; } };
  const gravarSinc = (o) => { try { localStorage.setItem(CH_SINC, JSON.stringify({ ...lerSinc(), ...o })); } catch {} };
  const nomePC = () => { try { return localStorage.getItem(CH_PC) || ''; } catch { return ''; } };
  const fmt = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const nPed = (d) => (d && Array.isArray(d.pedidos)) ? d.pedidos.length : 0;

  async function pedirNomePC() {
    if (nomePC()) return nomePC();
    return new Promise((res) => {
      const m = modal(`<div class="m-topo">💻 Nome deste computador</div><div class="m-corpo"><div class="mini" style="line-height:1.55">Usado para avisar quando o sistema estiver aberto em outro computador.</div>
        <label class="campo">Nome<input class="inp" id="sincPc" maxlength="30" placeholder="ex.: Escritório casa" /></label></div>
        <div class="m-rodape"><span class="esp"></span><button class="btn prim" id="sincPcOk">Salvar</button></div>`, 'estreito');
      m.oncancel = (e) => e.preventDefault();
      const ok = () => { const v = ($('#sincPc', m).value || '').trim() || 'Computador'; try { localStorage.setItem(CH_PC, v); } catch {} fecharModal(); res(v); };
      $('#sincPcOk', m).onclick = ok; $('#sincPc', m).onkeydown = (e) => { if (e.key === 'Enter') ok(); };
      setTimeout(() => $('#sincPc', m)?.focus(), 50);
    });
  }

  /* ---------- arquivos na pasta ---------- */
  async function lerJSON(nome) { try { const f = await (await DIR.getFileHandle(nome)).getFile(); return JSON.parse(await f.text()); } catch { return null; } } // só para o em-uso.json
  async function gravarTexto(dir, nome, txt) { const w = await (await dir.getFileHandle(nome, { create: true })).createWritable(); await w.write(txt); await w.close(); }
  const altDe = (o) => o.dados.config?.alteradoEm || '';
  const janelaAberta = () => !!document.querySelector('dialog[open]');
  /** arquivo de dados da pasta: { txt, obj }, null se não existe; erro "ilegivel" se existe e não dá para usar */
  async function lerPasta() {
    const r = await PS.lerDados(DIR, ARQ_DADOS);
    if (r && (r.obj.app !== APP_BK || !r.obj.dados)) throw PS.erroIlegivel(`${ARQ_DADOS} não é um arquivo de dados do ${NOME}`);
    return r;
  }
  async function copiaDiaria(txt) { // a primeira gravação do dia guarda o arquivo de antes
    try {
      const bk = await DIR.getDirectoryHandle('backups', { create: true });
      const nome = `${SIS}_dados_${hoje()}.json`;
      try { await bk.getFileHandle(nome); return; } catch (e) { if (e.name !== 'NotFoundError') throw e; }
      await PS.gravarConferido(bk, nome, txt);
    } catch (e) { console.warn('cópia diária', e); }
  }
  function falhou(e) {
    console.error(e);
    const msg = e.message || String(e), novo = msg !== ultimoErro;
    ultimoErro = msg; if (e.ilegivel) pendencia = 'ilegivel';
    if (novo) aviso(e.ilegivel ? '⚠️ Não consegui ler o arquivo do OneDrive, então nada foi gravado por cima dele. Os dados continuam salvos neste computador.' : '⚠️ Não consegui gravar no OneDrive. Os dados continuam salvos neste computador.', 8000);
  }
  function marcarConflito() {
    if (pendencia !== 'conflito') aviso('⚠️ Outro computador alterou os dados no OneDrive. Clique no aviso do canto inferior esquerdo para escolher a versão.', 8000);
    pendencia = 'conflito'; faixa();
  }
  /* ---------- PDFs: só na pasta do sistema (17/12/2026, pedido do usuário) ----------
     Os PDFs ficam em <sistema>/<sistema>_pdfs e são lidos só de lá. O navegador apenas segura o PDF novo
     até ele ser gravado e conferido na pasta. Trocar ou excluir um PDF guarda o anterior em backups/pdfs. */
  const CH_PDF = 'schibelgs_pdfs_novos_' + SIS, LUGAR_PDF = `${SIS}/${DIR_PDF}`;
  const nav = { put: ARQ.put.bind(ARQ), get: ARQ.get.bind(ARQ), del: ARQ.del.bind(ARQ), todos: ARQ.todos.bind(ARQ), limpar: ARQ.limpar.bind(ARQ) };
  const nomePdf = (k) => encodeURIComponent(k) + '.pdf';
  const lerNovos = () => { try { return new Set(JSON.parse(localStorage.getItem(CH_PDF) || '[]')); } catch { return new Set(); } };
  const marcarNovo = (k, sim) => { const s = lerNovos(); if (sim) s.add(k); else s.delete(k); localStorage.setItem(CH_PDF, JSON.stringify([...s])); };
  let filaPdf = Promise.resolve(), avisouPdf = false;
  const naFila = (fn) => { const p = filaPdf.then(fn); filaPdf = p.catch(() => {}); return p; }; // uma operação por vez
  const semPasta = () => new Error(`Os PDFs ficam na pasta ${LUGAR_PDF}. Clique em "Conectar ao OneDrive" no canto inferior esquerdo e tente de novo.`);
  const pastaPdf = () => DIR.getDirectoryHandle(DIR_PDF, { create: true });
  /** PDF da pasta; null só se ele não existe mesmo */
  async function pdfDaPasta(pasta, k) { try { return await (await pasta.getFileHandle(nomePdf(k))).getFile(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; } }
  async function iguais(x, y) {
    if (x.size !== y.size) return false;
    const a = new Uint8Array(await x.arrayBuffer()), b = new Uint8Array(await y.arrayBuffer());
    return a.every((v, i) => v === b[i]);
  }
  async function guardarPdf(k, blob, motivo) {
    const bk = await (await DIR.getDirectoryHandle('backups', { create: true })).getDirectoryHandle('pdfs', { create: true });
    if (!(await PS.gravarBackup(bk, `${encodeURIComponent(k)}_${motivo}_${hoje()}.pdf`, blob))) throw new Error('Não consegui guardar a cópia do PDF anterior');
  }
  /** navegador → pasta. Só sai do navegador depois de conferido na pasta. */
  async function enviarUm(pasta, k, blob, novo) {
    const la = await pdfDaPasta(pasta, k);
    if (!la || !(await iguais(la, blob))) {
      if (la) await guardarPdf(k, novo ? la : blob, novo ? 'substituido' : 'diferente-no-navegador');
      if (!la || novo) {
        const fh = await pasta.getFileHandle(nomePdf(k), { create: true });
        const w = await fh.createWritable(); await w.write(blob); await w.close();
        if (!(await iguais(await fh.getFile(), blob))) throw new Error('O PDF gravado não confere');
      }
    }
    await nav.del(k); marcarNovo(k, false);
  }
  const enviarPdfs = () => naFila(async () => {
    if (!conectado) return;
    let falhas = 0;
    try {
      const todos = Object.entries(await nav.todos()); if (!todos.length) { avisouPdf = false; return; }
      const pasta = await pastaPdf(), novos = lerNovos();
      for (const [k, blob] of todos) { try { await enviarUm(pasta, k, blob, novos.has(k)); } catch (e) { falhas++; console.warn('PDF não enviado', k, e); } }
    } catch (e) { falhas++; console.warn('PDFs não enviados', e); }
    if (falhas && !avisouPdf) aviso(`⚠️ Há PDF que ainda não foi para a pasta ${LUGAR_PDF}. Ele continua neste navegador e o sistema tenta de novo.`, 8000);
    avisouPdf = falhas > 0;
  });
  ARQ.put = async (k, blob) => { await naFila(async () => { marcarNovo(k, true); await nav.put(k, blob); }); await enviarPdfs(); };
  ARQ.get = async (k) => {
    if (!DIR) return nav.get(k); // OneDrive nunca ligado neste navegador: não há pasta
    if (lerNovos().has(k)) { const b = await nav.get(k); if (b) return b; } // ainda a caminho da pasta
    if (!conectado) throw semPasta();
    return (await pdfDaPasta(await pastaPdf(), k)) || nav.get(k);
  };
  ARQ.todos = async () => {
    const locais = await nav.todos(); if (!DIR) return locais;
    if (!conectado) throw semPasta();
    const novos = lerNovos(), out = {};
    for await (const [n, h] of (await pastaPdf()).entries()) {
      if (h.kind !== 'file' || !n.endsWith('.pdf')) continue;
      let k; try { k = decodeURIComponent(n.slice(0, -4)); } catch { k = n.slice(0, -4); }
      out[k] = await h.getFile();
    }
    for (const [k, b] of Object.entries(locais)) if (!out[k] || novos.has(k)) out[k] = b;
    return out;
  };
  /** PDFs que só existem neste navegador (todos, se o OneDrive nunca foi ligado) */
  ARQ.foraDaPasta = () => nav.todos();
  ARQ.del = (k) => naFila(async () => {
    if (conectado) {
      const pasta = await pastaPdf(), la = await pdfDaPasta(pasta, k);
      if (la) { await guardarPdf(k, la, 'excluido'); await pasta.removeEntry(nomePdf(k)); }
    }
    await nav.del(k); marcarNovo(k, false);
  });
  ARQ.limpar = () => naFila(async () => { await nav.limpar(); localStorage.removeItem(CH_PDF); }); // a pasta não é apagada

  /* ---------- gravar na pasta ---------- */
  /** aceito: versão do arquivo da pasta que você já decidiu substituir; semLer: o arquivo ilegível já foi copiado.
      Devolve true só se gravou e conferiu. */
  async function gravarAgora({ aceito, semLer = false } = {}) {
    if (!conectado) return false;
    if (gravando) { deNovo = true; return false; }
    gravando = true;
    let conflito = false, ok = false;
    try {
      const r = semLer ? null : await lerPasta();
      if (r) {
        const altA = altDe(r.obj);
        conflito = altA !== aceito && !(altA && (altA === (lerSinc().arquivoAlteradoEm || '') || altA === D.config.alteradoEm));
      }
      if (!conflito) {
        if (r) {
          if (r.obj.estoque && window.HIPO_ESTOQUE) await HIPO_ESTOQUE.receber(r.obj.estoque); // relatórios de outro computador não se perdem
          await copiaDiaria(r.txt);
        }
        const alt = D.config.alteradoEm || ''; // lido junto com os dados, para a marca ser a do arquivo gravado
        await PS.gravarConferido(DIR, ARQ_DADOS, JSON.stringify({ app: APP_BK, versao: 1, exportadoEm: new Date().toISOString(), computador: nomePC(), sinc: 1, dados: D, produtos: PROD, relcom: REL, pdfs: {}, estoque: window.HIPO_ESTOQUE ? HIPO_ESTOQUE.paraBackup() : undefined }));
        gravarSinc({ arquivoAlteradoEm: alt, enviadoEm: new Date().toISOString() });
        ultimoErro = ''; pendencia = ''; ok = true;
        enviarPdfs();
      }
    } catch (e) { falhou(e); }
    finally { gravando = false; faixa(); if (deNovo) { deNovo = false; agendar(); } }
    if (!conflito) return ok;
    if (document.hidden || janelaAberta() || sincronizando) { marcarConflito(); return false; } // não fecha o que você está preenchendo
    return sincronizar('gravacao');
  }
  const agendar = () => { if (!conectado) { faixa(); return; } clearTimeout(tGrav); tGrav = setTimeout(gravarAgora, ESPERA_MS); faixa(true); };

  /* ---------- carregar da pasta ---------- */
  async function carregarDoArquivo(obj) {
    D = Object.assign(novoDados(), obj.dados, { config: Object.assign(novoDados().config, obj.dados.config || {}) });
    if (obj.produtos) PROD = obj.produtos;
    REL = obj.relcom || null; salvarRel(); invalidarBI();
    dadosAntigos = null;
    if (window.HIPO_ESTOQUE && obj.estoque) await HIPO_ESTOQUE.receber(obj.estoque).catch(e => console.error(e));
    if (typeof sincronizarFaturamento === 'function') { try { sincronizarFaturamento(); } catch (e) { console.warn(e); } }
    carregandoArq = true; try { _salvarLocal(); salvarProdutos(); } finally { carregandoArq = false; }
    gravarSinc({ arquivoAlteradoEm: obj.dados.config?.alteradoEm || '' });
    if (window.schibelgsPublicarIndicadores) window.schibelgsPublicarIndicadores();
    render(); atualizarBotaoSalvar();
  }
  async function copiaLocal(motivo) {
    const atual = await montarBackup(false); // os PDFs estão na pasta
    const agora = new Date(); const hh = String(agora.getHours()).padStart(2, '0') + String(agora.getMinutes()).padStart(2, '0');
    baixar(`${SIS}-${motivo}-${hoje()}-${hh}.json`, new Blob([JSON.stringify(atual)], { type: 'application/json' }));
  }
  function escolherConflito(arq) {
    return new Promise((res) => {
      const altL = D.config.alteradoEm, altA = arq.dados.config?.alteradoEm || arq.exportadoEm;
      const m = modal(`<div class="m-topo">☁️ Dados diferentes no OneDrive</div><div class="m-corpo">
        <div style="line-height:1.55">Este computador e o OneDrive têm alterações que o outro não tem. Escolha qual versão usar; a outra é guardada como cópia.</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:10px"><thead><tr><th></th><th style="text-align:right;padding:4px">Este computador</th><th style="text-align:right;padding:4px">OneDrive${arq.computador ? ` (${esc(arq.computador)})` : ''}</th></tr></thead><tbody>
        <tr><td style="padding:4px">Pedidos</td><td style="text-align:right;padding:4px">${nPed(D)}</td><td style="text-align:right;padding:4px">${nPed(arq.dados)}</td></tr>
        <tr><td style="padding:4px">Última alteração</td><td style="text-align:right;padding:4px">${fmt(altL)}</td><td style="text-align:right;padding:4px">${fmt(altA)}</td></tr></tbody></table></div>
        <div class="m-rodape"><button class="btn" id="cfLocal">Usar este computador</button><span class="esp"></span><button class="btn prim" id="cfArq">Usar o OneDrive</button></div>`, 'estreito');
      m.oncancel = (e) => e.preventDefault();
      const fechou = () => { if (m.open) return; m.removeEventListener('close', fechou); res(''); }; // fechou sem escolher: nada é gravado
      m.addEventListener('close', fechou); // (o aviso de fechamento de uma janela anterior pode chegar atrasado: m.open)
      $('#cfArq', m).onclick = () => { res('arquivo'); fecharModal(); };
      $('#cfLocal', m).onclick = () => { res('local'); fecharModal(); };
    });
  }
  async function sincronizar() {
    if (!conectado || sincronizando) return false;
    sincronizando = true;
    try { return await compararComPasta(); }
    catch (e) { falhou(e); return false; }
    finally { sincronizando = false; faixa(); }
  }
  /** true: este computador e a pasta ficaram iguais */
  async function compararComPasta() {
    const r = await lerPasta();
    if (!r) return nPed(D) || D.clientes.length ? gravarAgora() : true; // o arquivo não existe mesmo
    const arq = r.obj;
    // estoque: relatórios que vieram de outro computador entram aqui, sem apagar os deste
    if (arq.estoque && window.HIPO_ESTOQUE) { try { if (await HIPO_ESTOQUE.receber(arq.estoque) && (location.hash.slice(1) || '').startsWith('estoque')) render(); } catch (e) { console.error(e); } }
    const base = lerSinc().arquivoAlteradoEm || '', altL = D.config.alteradoEm || '', altA = altDe(arq);
    const resolvido = () => { pendencia = ''; ultimoErro = ''; return true; };
    if (altA && altL === altA) { gravarSinc({ arquivoAlteradoEm: altA }); return resolvido(); }
    const vazioLocal = !nPed(D) && !D.clientes.length;
    // "mudou" = diferente da última versão em comum (não depende do relógio dos computadores)
    const mudouLocal = !vazioLocal && (!base || altL !== base), mudouArq = !altA || altA !== base;
    if (vazioLocal || (mudouArq && !mudouLocal)) {
      await carregarDoArquivo(arq);
      aviso(`☁️ ${NOME} atualizado com os dados do OneDrive${arq.computador ? ` (${arq.computador})` : ''}.`, 4500);
      return resolvido();
    }
    if (!mudouArq) return gravarAgora();
    if (janelaAberta()) { marcarConflito(); return false; }
    const escolha = await escolherConflito(arq);
    if (escolha === 'arquivo') {
      await copiaLocal('copia-deste-computador'); await carregarDoArquivo(arq);
      aviso('☁️ Usando os dados do OneDrive. A versão deste computador foi baixada como cópia.', 6000);
      return resolvido();
    }
    if (escolha !== 'local') { marcarConflito(); return false; }
    const bk = await DIR.getDirectoryHandle('backups', { create: true });
    if (!(await PS.gravarBackup(bk, `${SIS}_dados_onedrive-substituido_${hoje()}_${Date.now()}.json`, r.txt))) throw new Error('Não consegui guardar a cópia da versão do OneDrive; nada foi substituído.');
    if (!(await gravarAgora({ aceito: altA }))) return false;
    aviso('☁️ OneDrive atualizado com este computador. A versão anterior ficou em backups/.', 6000);
    return true;
  }
  /** clique no aviso: tenta de novo e, se o arquivo continuar ilegível, oferece guardar uma cópia e regravar */
  async function resolverPendencia() {
    if (await sincronizar()) return aviso('☁️ Sincronizado.');
    if (pendencia !== 'ilegivel' || !(nPed(D) || D.clientes.length)) return;
    if (!(await confirmar(`<b>Não consegui ler o ${esc(ARQ_DADOS)} do OneDrive.</b><br>${esc(ultimoErro)}<br><br>Se o OneDrive ainda estiver baixando o arquivo, cancele e tente daqui a pouco.<br><br>Se ele estiver danificado, posso guardar uma cópia dele em backups/ e gravar os dados deste computador (${nPed(D)} pedidos).`, 'Guardar cópia e gravar', true))) return;
    const copia = await PS.guardarComoEsta(DIR, ARQ_DADOS, `${SIS}_dados_ilegivel_${hoje()}_${Date.now()}.json`);
    if (!copia) return aviso('⚠️ Não consegui guardar a cópia do arquivo. Nada foi gravado.', 8000);
    if (await gravarAgora({ semLer: true })) aviso(`☁️ Gravado. O arquivo anterior ficou em backups/${copia}.`, 7000);
  }

  /* ---------- aberto em outro computador ---------- */
  async function marcarUso(ativo = true) {
    if (!conectado) return;
    try { await gravarTexto(DIR, ARQ_USO, JSON.stringify({ computador: nomePC(), pcId: idPC, sessao, ts: ativo ? Date.now() : 0 })); } catch {}
  }
  async function verificarUso() {
    const u = await lerJSON(ARQ_USO);
    if (!u || !u.ts || u.sessao === sessao || mesmoPC(u)) return true;
    const min = Math.max(0, Math.round((Date.now() - u.ts) / 60000));
    if (Date.now() - u.ts > USO_VALIDO_MS) return true;
    return confirmar(`<b>${esc(NOME)} está aberto no computador "${esc(u.computador || 'outro')}"</b> (atividade há ${min} min).<br><br>Para não perder alterações, feche lá antes de continuar aqui. Se já fechou, pode continuar.`, 'Continuar aqui', true);
  }
  function iniciarPulso() { clearInterval(tPulso); marcarUso(true); tPulso = setInterval(() => { if (!document.hidden) marcarUso(true); }, PULSO_MS); }

  /* ---------- conectar / escolher pasta ---------- */
  async function conectar(pedir) {
    try {
      // pasta própria; se não houver, a pasta dos sistemas escolhida uma vez (capa/js/pasta-sistemas.js)
      DIR = DIR || await CFG.get('pastaDados').catch(() => null) || (window.SCHIBELGS_PASTA ? await window.SCHIBELGS_PASTA.obter() : null);
      if (DIR && window.SCHIBELGS_NUVEM) DIR = window.SCHIBELGS_NUVEM.reviver(DIR); // iPhone: pasta do OneDrive guardada no navegador volta sem as funções
      if (!DIR) { faixa(); return false; }
      let p = await DIR.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && pedir) p = await DIR.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { faixa(); return false; }
      // reorganização 06/12/2026: os arquivos do sistema ficam na subpasta com o nome do sistema
      if (DIR.name !== SIS) DIR = await DIR.getDirectoryHandle(SIS, { create: true });
      if (!nomePC()) await pedirNomePC();
      if (!(await verificarUso())) { faixa(); return false; }
      conectado = true; iniciarPulso();
      await sincronizar('abertura');
      enviarPdfs(); // PDFs que ainda estejam só neste navegador
      const extras = await PS.copiasDeConflito(DIR, ARQ_DADOS);
      if (extras.length) aviso(`⚠️ O OneDrive criou ${extras.length} cópia(s) de conflito na pasta ${SIS}: ${extras.join(', ')}. Pode haver alterações só nelas; confira antes de apagar.`, 12000);
      faixa(); return true;
    } catch (e) { console.error(e); ultimoErro = e.message || String(e); faixa(); return false; }
  }
  async function escolherPasta() {
    if (!window.showDirectoryPicker) return aviso('Use o Chrome ou o Edge no computador para salvar no OneDrive.', 6000);
    try {
      const d = await window.showDirectoryPicker({ id: 'schibelgs-dados', mode: 'readwrite' });
      DIR = d; await CFG.set('pastaDados', d); conectado = false;
      if (window.SCHIBELGS_PASTA) await window.SCHIBELGS_PASTA.guardar(d); // os outros sistemas passam a usar esta pasta
      aviso(`Pasta escolhida: ${d.name}`); await conectar(true);
    } catch (e) { if (e && e.name !== 'AbortError') aviso('Não consegui usar essa pasta: ' + (e.message || e), 6000); }
  }

  /* ---------- faixa de status (canto inferior esquerdo) ---------- */
  let el = null;
  function faixa(pend) {
    if (!el) {
      el = document.createElement('button'); el.type = 'button';
      el.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:900;border-radius:999px;padding:8px 14px;font:600 12.5px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(16,35,58,.18);border:1px solid #D8E1EA';
      el.onclick = clique; document.body.appendChild(el);
    }
    const s = lerSinc();
    let txt, cor = '#fff', tc = '#13233A';
    if (!DIR) { txt = '☁️ Ligar ao OneDrive'; cor = '#FFF4DC'; tc = '#8A5A00'; }
    else if (!conectado) { txt = '☁️ Conectar ao OneDrive (1 clique)'; cor = '#FFF4DC'; tc = '#8A5A00'; }
    else if (pendencia === 'conflito') { txt = '⚠️ Dados diferentes no OneDrive: clique para escolher'; cor = '#FDECEA'; tc = '#B42318'; }
    else if (pendencia === 'ilegivel') { txt = '⚠️ OneDrive: arquivo ilegível (clique para resolver)'; cor = '#FDECEA'; tc = '#B42318'; }
    else if (ultimoErro) { txt = '⚠️ OneDrive: erro ao gravar'; cor = '#FDECEA'; tc = '#B42318'; }
    else if (pend || gravando) txt = '☁️ Salvando no OneDrive…';
    else txt = `☁️ OneDrive · salvo ${s.enviadoEm ? new Date(s.enviadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}`;
    el.textContent = txt; el.style.background = cor; el.style.color = tc;
    el.title = DIR ? `Pasta: ${DIR.name}${nomePC() ? ` · este computador: ${nomePC()}` : ''}` : 'Escolha a pasta do OneDrive onde ficam os sistemas';
  }
  async function clique() {
    if (!DIR) return escolherPasta();
    if (!conectado) return conectar(true);
    if (pendencia) return resolverPendencia();
    const s = lerSinc();
    const m = modal(`<div class="m-topo">☁️ OneDrive<button class="x" data-a="fecharModal">×</button></div><div class="m-corpo">
      <div class="info-grid"><div><span>Pasta</span>${esc(DIR.name)}</div><div><span>Arquivo</span>${esc(ARQ_DADOS)}</div><div><span>Este computador</span>${esc(nomePC())}</div><div><span>Último envio</span>${fmt(s.enviadoEm)}</div></div>
      ${ultimoErro ? `<div class="aviso vermelho" style="margin-top:10px">${esc(ultimoErro)}</div>` : ''}</div>
      <div class="m-rodape"><button class="btn" id="sTrocar">Trocar pasta</button><button class="btn" id="sNome">Renomear computador</button><span class="esp"></span><button class="btn prim" id="sAgora">Sincronizar agora</button></div>`, 'estreito');
    $('#sAgora', m).onclick = async () => { fecharModal(); if (await sincronizar('manual') && await gravarAgora()) aviso('☁️ Sincronizado.'); };
    $('#sTrocar', m).onclick = () => { fecharModal(); escolherPasta(); };
    $('#sNome', m).onclick = async () => { fecharModal(); try { localStorage.removeItem(CH_PC); } catch {} await pedirNomePC(); faixa(); };
  }

  /* ---------- ganchos ---------- */
  const _s = salvar; salvar = function () { const r = _s.apply(this, arguments); agendar(); return r; };
  const _sp = salvarProdutos; salvarProdutos = function () { const r = _sp.apply(this, arguments); if (carregandoArq) return r; D.config.alteradoEm = new Date().toISOString(); _salvarLocal(); agendar(); return r; };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (tGrav) { clearTimeout(tGrav); gravarAgora(); } }
    else if (conectado) sincronizar('volta');
  });
  window.addEventListener('pagehide', () => { if (conectado) marcarUso(false); });
  const iniciar = () => { faixa(); conectar(false); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.schibelgsSinc = { conectar, escolherPasta, sincronizar, gravarAgora, estado: () => ({ conectado, dir: DIR && DIR.name }), pasta: () => DIR };
})();

