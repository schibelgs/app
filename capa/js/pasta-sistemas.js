/* =====================================================================
   SCHIBELGS · pasta-sistemas.js — PASTA DOS SISTEMAS, escolhida UMA vez
   ---------------------------------------------------------------------
   A pasta "20 - SISTEMA REPRESENTADAS" fica guardada num banco comum do
   navegador ("schibelgs_comum"). Todos os sistemas (Olimed, Injex,
   Hipolabor, Labor, Carmen's) e a capa leem esse mesmo registro e cada
   um grava na SUA subpasta:
       olimed/  injex/  hipolabor/  labor/  carmens/
   Regras:
   - Um sistema que já tem pasta própria continua com ela (nada muda).
   - Um sistema sem pasta usa a pasta comum automaticamente.
   - Ao escolher a pasta principal em qualquer sistema (ou na capa), ela
     vira a pasta comum. Só vale se for a pasta principal (a que tem o
     inicio.html); uma subpasta como "injex" não é guardada como comum.
   - O navegador ainda pede 1 clique de permissão por sessão; liberando na
     capa, os sistemas abertos depois já entram conectados.
   Só guarda o "endereço" da pasta. Nenhum dado de cliente ou paciente
   passa por aqui.
   ===================================================================== */
(function () {
  'use strict';
  const BANCO = 'schibelgs_comum', LOJA = 'cfg', CHAVE = 'pastaSistemas';
  const SUBPASTAS = ['olimed', 'injex', 'hipolabor', 'labor', 'carmens', 'financeiro']; // 11/12/2026: + Financeiro

  function abrir() {
    return new Promise((ok, erro) => {
      if (!window.indexedDB) return erro(new Error('sem IndexedDB'));
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(LOJA)) r.result.createObjectStore(LOJA); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error);
    });
  }
  async function ler() {
    try {
      const db = await abrir();
      return await new Promise((ok) => {
        const q = db.transaction(LOJA, 'readonly').objectStore(LOJA).get(CHAVE);
        q.onsuccess = () => { ok(q.result || null); db.close(); };
        q.onerror = () => { ok(null); db.close(); };
      });
    } catch { return null; }
  }
  async function escrever(h) {
    const db = await abrir();
    await new Promise((ok, erro) => {
      const t = db.transaction(LOJA, 'readwrite');
      t.objectStore(LOJA).put(h, CHAVE);
      t.oncomplete = ok; t.onerror = () => erro(t.error);
    });
    db.close();
  }

  /** É a pasta principal? (tem o inicio.html ou as subpastas dos sistemas) */
  async function ehRaiz(h) {
    if (!h || h.kind !== 'directory' || SUBPASTAS.includes(h.name)) return false;
    try { await h.getFileHandle('inicio.html'); return true; } catch {}
    let n = 0;
    for (const s of SUBPASTAS) { try { await h.getDirectoryHandle(s); n++; } catch {} }
    return n >= 2;
  }
  /** Guarda como pasta comum, se for a pasta principal. Devolve true se guardou. */
  async function guardar(h) {
    try {
      if (h && h.__raiz) h = h.__raiz; // atalho do Carmen's
      if (!(await ehRaiz(h))) return false;
      await escrever(h);
      try { localStorage.setItem('schibelgs_pasta_sistemas', JSON.stringify({ nome: h.name, em: new Date().toISOString() })); } catch {}
      return true;
    } catch (e) { console.warn('Pasta comum não guardada', e); return false; }
  }
  /** A pasta comum (ou null). */
  const obter = () => ler();
  async function permissao(h, pedir) {
    if (!h) return false;
    try {
      let p = await h.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && pedir) p = await h.requestPermission({ mode: 'readwrite' });
      return p === 'granted';
    } catch { return false; }
  }
  /** Escolhe a pasta principal (pede ao usuário) e guarda como comum. */
  async function escolher() {
    if (!('showDirectoryPicker' in window)) throw new Error('Use o Chrome ou o Edge no computador para gravar em pastas.');
    const d = await window.showDirectoryPicker({ id: 'schibelgs-dados', mode: 'readwrite' });
    if (!(await guardar(d))) throw new Error(`A pasta "${d.name}" não é a pasta dos sistemas. Escolha a pasta "20 - SISTEMA REPRESENTADAS" (a que tem o inicio.html).`);
    return d;
  }

  /* ---------- "Baixar backup" grava em <sistema>/backups (14/12/2026, pedido do usuário) ----------
     abrirBackups: chamar LOGO no clique (a permissão do navegador depende dele), antes de montar o arquivo.
     Usa a pasta já ligada no sistema; sem ela, a pasta comum; sem nenhuma, pede para escolher.
     Devolve a pasta "backups" do sistema, ou null (aí o sistema baixa o arquivo como antes). */
  async function abrirBackups(sistema, pastaDoSistema) {
    try {
      let h = pastaDoSistema || await ler();
      if (!h) { if (!('showDirectoryPicker' in window)) return null; h = await escolher(); }
      if (!(await permissao(h, true))) return null;
      if (h.name !== sistema) h = await h.getDirectoryHandle(sistema, { create: true });
      return await h.getDirectoryHandle('backups', { create: true });
    } catch (e) { console.warn('Pasta de backups não aberta', e); return null; }
  }
  /** Grava o backup e relê para conferir. Nunca grava por cima: se o nome já existe, vira "nome (2)".
      Devolve o nome gravado, ou '' se não conseguiu. */
  async function gravarBackup(pasta, nome, conteudo) {
    if (!pasta) return '';
    try {
      const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo]);
      const i = nome.lastIndexOf('.'), ini = nome.slice(0, i), ext = nome.slice(i);
      let livre = nome;
      for (let n = 2; ; n++) {
        try { await pasta.getFileHandle(livre); } catch (e) { if (e.name === 'NotFoundError') break; throw e; }
        livre = `${ini} (${n})${ext}`;
      }
      const fh = await pasta.getFileHandle(livre, { create: true });
      const w = await fh.createWritable(); await w.write(blob); await w.close();
      const a = new Uint8Array(await blob.arrayBuffer()), b = new Uint8Array(await (await fh.getFile()).arrayBuffer());
      if (a.length !== b.length || a.some((x, k) => x !== b[k])) throw new Error('o arquivo gravado não confere');
      return livre;
    } catch (e) { console.error('Backup não gravado na pasta', e); return ''; }
  }

  /** Fica só o último backup do botão (14/12/2026, regra do usuário). Chamar SÓ depois de gravado e conferido.
      Apaga apenas os nomes do próprio botão: <inicio>AAAA-MM-DD[_HHhMM][ (n)].<ext>.
      Não toca nas cópias diárias (_dados_), nas "antes-de-apagar" nem em nenhum outro arquivo.
      Se o novo tiver menos da metade do tamanho de algum anterior, pergunta antes.
      Devolve um texto curto para o aviso ('' se não havia anteriores). */
  async function apagarAnteriores(pasta, gravado, inicio, ext = 'json') {
    if (!pasta || !gravado) return '';
    try {
      const re = new RegExp('^' + inicio + '\\d{4}-\\d{2}-\\d{2}(_\\d{2}h\\d{2})?( \\(\\d+\\))?\\.' + ext + '$');
      const novo = (await (await pasta.getFileHandle(gravado)).getFile()).size, velhos = [];
      let maior = 0;
      for await (const [nome, h] of pasta.entries()) {
        if (h.kind !== 'file' || nome === gravado || !re.test(nome)) continue;
        velhos.push(nome); maior = Math.max(maior, (await h.getFile()).size);
      }
      if (!velhos.length) return '';
      if (novo < maior / 2 && !window.confirm('ATENÇÃO: o backup novo tem menos da metade do tamanho de um anterior. Pode estar faltando dados neste computador.\n\nApagar o(s) ' + velhos.length + ' backup(s) anterior(es) mesmo assim? Isso não tem volta.\n\nOK = apagar · Cancelar = guardar')) return 'Os anteriores foram guardados.';
      let n = 0;
      for (const v of velhos) { try { await pasta.removeEntry(v); n++; } catch (e) { console.warn('Backup anterior não apagado', v, e); } }
      return n === velhos.length ? (n === 1 ? 'O anterior foi apagado.' : n + ' anteriores foram apagados.') : 'Não consegui apagar ' + (velhos.length - n) + ' backup(s) anterior(es).';
    } catch (e) { console.warn('Backups anteriores não apagados', e); return 'Não consegui apagar o backup anterior.'; }
  }

  /* ---------- leitura e gravação seguras do arquivo de dados (17/12/2026) ----------
     Regra: só é "não existe" quando o navegador diz que o arquivo não existe. Arquivo incompleto,
     danificado ou sem acesso gera um erro marcado com "ilegivel", e ninguém grava por cima dele. */
  function erroIlegivel(msg) { const e = new Error(msg); e.ilegivel = true; return e; }
  /** Lê <nome> da pasta. Devolve { txt, obj }, ou null se o arquivo não existe. Tenta 3 vezes (o OneDrive pode estar baixando). */
  async function lerDados(dir, nome) {
    let fh;
    try { fh = await dir.getFileHandle(nome); }
    catch (e) { if (e && e.name === 'NotFoundError') return null; throw erroIlegivel(`Não consegui abrir ${nome}: ${(e && e.message) || e}`); }
    for (let vez = 1; ; vez++) {
      try {
        const txt = await (await fh.getFile()).text(), obj = JSON.parse(txt);
        if (!obj || typeof obj !== 'object') throw new Error('conteúdo inesperado');
        return { txt, obj };
      } catch (e) {
        if (vez >= 3) throw erroIlegivel(`${nome} está incompleto, danificado ou inacessível (${(e && e.message) || e})`);
        await new Promise((r) => setTimeout(r, 700));
      }
    }
  }
  /** Grava e relê para conferir. */
  async function gravarConferido(dir, nome, txt) {
    const fh = await dir.getFileHandle(nome, { create: true });
    const w = await fh.createWritable(); await w.write(txt); await w.close();
    if (await (await fh.getFile()).text() !== txt) throw new Error(`${nome}: o arquivo gravado não confere`);
  }
  /** Guarda em backups/ uma cópia exata do arquivo como está (mesmo danificado). Devolve o nome, ou '' se não conseguiu. */
  async function guardarComoEsta(dir, nome, nomeCopia) {
    try {
      const arq = await (await dir.getFileHandle(nome)).getFile();
      return await gravarBackup(await dir.getDirectoryHandle('backups', { create: true }), nomeCopia, arq);
    } catch (e) { console.error('Cópia não guardada', e); return ''; }
  }
  /** Cópias que o OneDrive cria quando dois computadores gravam quase juntos (ex.: injex_dados-NOTEBOOK.json). */
  async function copiasDeConflito(dir, nome) {
    const ini = nome.replace(/\.json$/i, '') + '-', out = [];
    try { for await (const [n, h] of dir.entries()) if (h.kind === 'file' && n.startsWith(ini) && /\.json$/i.test(n)) out.push(n); } catch (e) { console.warn('cópias de conflito', e); }
    return out;
  }

  window.SCHIBELGS_PASTA = { erroIlegivel, lerDados, gravarConferido, guardarComoEsta, copiasDeConflito, obter, guardar, ehRaiz, permissao, escolher, abrirBackups, gravarBackup, apagarAnteriores, SUBPASTAS };
})();

/* =====================================================================
   SCHIBELGS · botão "Início" dos sistemas (10/12/2026)
   ---------------------------------------------------------------------
   A capa abre cada sistema em NOVA ABA e continua aberta. Para não
   abrir uma segunda capa, o "Início" (link ../inicio.html) de cada
   sistema FECHA a aba do sistema quando a capa ainda está aberta.
   Se a capa foi fechada (ou o navegador não deixa fechar a aba), o
   "Início" funciona como antes: abre a capa nesta aba.
   Este arquivo é carregado pela capa e pelos cinco sistemas, por isso
   nenhum sistema precisou ser alterado. Só usa uma marca de horário
   no navegador ("schibelgs_capa_viva"); nenhum dado de cliente.
   ===================================================================== */
(function () {
  'use strict';
  const CHAVE = 'schibelgs_capa_viva';
  const VIVA_MS = 75000; // aba em segundo plano: o navegador atrasa os timers até ~1 min
  // "Comissões a receber" também tem a grade (escondida), mas não é a capa: lá o "Voltar ao Início" fecha a aba (14/12/2026)
  const ehCapa = !/\/comissoes\.html$/i.test(location.pathname) && (/\/inicio\.html$/i.test(location.pathname) || !!document.getElementById('grade'));

  if (ehCapa) {
    let saindo = false; // depois do pagehide não marca mais (o visibilitychange vem depois dele)
    const marcar = () => { if (saindo) return; try { localStorage.setItem(CHAVE, String(Date.now())); } catch {} };
    marcar();
    setInterval(marcar, 5000);
    document.addEventListener('visibilitychange', marcar);
    window.addEventListener('pageshow', () => { saindo = false; marcar(); });
    window.addEventListener('pagehide', () => { saindo = true; try { localStorage.removeItem(CHAVE); } catch {} });
    return;
  }

  const capaAberta = () => {
    try { const t = Number(localStorage.getItem(CHAVE)); return t > 0 && Date.now() - t < VIVA_MS; } catch { return false; }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !/(^|\/)inicio\.html$/i.test(a.getAttribute('href') || '')) return;
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (!capaAberta()) return; // sem capa aberta: segue o link normalmente
    e.preventDefault();
    window.close();
    // o navegador recusou fechar (aba não aberta pela capa): volta para a capa nesta aba, como antes
    setTimeout(() => { if (!window.closed) location.href = a.href; }, 150);
  });
})();
