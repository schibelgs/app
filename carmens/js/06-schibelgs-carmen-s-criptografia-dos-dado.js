
/* =====================================================================
   SCHIBELGS · Carmen's · CRIPTOGRAFIA DOS DADOS DE PACIENTES (fase 1B · 05/12/2026)

   O que fica criptografado (AES-256-GCM):
   - no navegador: pac_db_v1_patients, pac_db_v1_history, pac_db_v1_undo
   - na pasta:     carmens_pacientes.json e as cópias em backups/ (…pacientes…json)
   - backup completo: o arquivo inteiro (.backup)
   Documentos anexos (RG, receita, comprovante, ANVISA) NÃO são criptografados,
   por escolha do usuário em 05/12/2026.

   Chave: uma chave aleatória de 256 bits (DEK) protegida por
   - senha principal (PBKDF2-SHA256, 600.000 iterações) e
   - chave de recuperação (128 bits aleatórios, mostrada uma única vez).
   A DEK protegida fica em pac_db_v1_chave e em carmens_chave.json na pasta,
   para que os 3 computadores abram os mesmos dados com a mesma senha.
   A DEK em texto aberto existe só na memória, enquanto o sistema está aberto.
   O PIN rápido só desbloqueia a tela durante a sessão; não abre os dados
   depois que a página é fechada ou recarregada.
   ===================================================================== */
(() => {
  const GCM = window.SchibelgsGCM;
  const CH_CHAVE = 'pac_db_v1_chave', CH_PIN = 'pac_db_v1_pin_rapido', CH_TEMPO = 'pac_db_v1_pin_timeout';
  const ARQ_CHAVE = 'carmens_chave.json';
  const SENSIVEIS = new Set(['pac_db_v1_patients', 'pac_db_v1_history', 'pac_db_v1_undo']);
  const PREFIXO = '{"formato":"carmens-cifrado"';
  const RE_ARQ = /(^|_)pacientes(_.*)?\.json$/i;
  const MAGICA = 'CARMENS-CIFRADO-1\n';
  const ITER_SENHA = 600000, ITER_REC = 100000, ITER_PIN = 100000;
  const SESSAO_PIN_MS = 8 * 3600 * 1000;
  const enc = new TextEncoder(), dec = new TextDecoder();

  let DEK = null, KID = null, CK = null, desbloqueadoEm = 0, gravandoChave = false, iniciou = false;

  /* ---------- utilitários ---------- */
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));
  const hex = (u8) => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
  async function derivar(segredo, sal, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(segredo), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function embrulhar(chaveK, dados) { const iv = aleatorio(12); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chaveK, dados)); return { iv: b64(iv), ct: b64(ct) }; }
  async function desembrulhar(chaveK, w) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, chaveK, unb64(w.ct))); }
  const fmtRec = (u8) => hex(u8).toUpperCase().match(/.{4}/g).join('-');
  const lerRec = (s) => { const h = String(s || '').replace(/[^0-9a-f]/gi, ''); if (h.length !== 32) return null; return new Uint8Array(h.match(/.{2}/g).map(x => parseInt(x, 16))); };

  /* ---------- texto cifrado (síncrono: usado pelo armazenamento do navegador) ---------- */
  const ehCifrado = (s) => typeof s === 'string' && s.startsWith(PREFIXO);
  function cifrarTexto(txt) {
    const iv = aleatorio(12);
    const ct = GCM(DEK, iv).encrypt(enc.encode(txt));
    return JSON.stringify({ formato: 'carmens-cifrado', v: 1, k: KID, iv: b64(iv), d: b64(ct) });
  }
  function decifrarTexto(s) {
    const o = JSON.parse(s);
    if (o.k !== KID) throw new Error('Dados protegidos com outra chave.');
    return dec.decode(GCM(DEK, unb64(o.iv)).decrypt(unb64(o.d)));
  }

  /* ---------- configuração da chave ---------- */
  const lerCfg = () => { try { const c = JSON.parse(localStorage.getItem(CH_CHAVE) || 'null'); return c && c.formato === 'carmens-chave' ? c : null; } catch { return null; } };
  const gravarCfg = (c) => { gravandoChave = true; try { localStorage.setItem(CH_CHAVE, JSON.stringify(c)); } finally { gravandoChave = false; } };
  const ativo = () => !!lerCfg();

  async function criarChave(senha) {
    const dek = aleatorio(32), rec = aleatorio(16);
    const salS = aleatorio(16), salR = aleatorio(16);
    const cfg = {
      formato: 'carmens-chave', v: 1, id: hex(aleatorio(8)), criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString(),
      senha: { salt: b64(salS), iter: ITER_SENHA, ...(await embrulhar(await derivar(senha, salS, ITER_SENHA), dek)) },
      recuperacao: { salt: b64(salR), iter: ITER_REC, ...(await embrulhar(await derivar(hex(rec), salR, ITER_REC), dek)) }
    };
    return { cfg, dek, rec };
  }
  async function abrirComSenha(cfg, senha) {
    const k = await derivar(senha, unb64(cfg.senha.salt), cfg.senha.iter);
    return desembrulhar(k, cfg.senha);
  }
  async function abrirComRecuperacao(cfg, recU8) {
    const k = await derivar(hex(recU8), unb64(cfg.recuperacao.salt), cfg.recuperacao.iter);
    return desembrulhar(k, cfg.recuperacao);
  }
  async function trocarSenha(cfg, dek, novaSenha) {
    const sal = aleatorio(16);
    return { ...cfg, atualizadoEm: new Date().toISOString(), senha: { salt: b64(sal), iter: ITER_SENHA, ...(await embrulhar(await derivar(novaSenha, sal, ITER_SENHA), dek)) } };
  }
  async function novaRecuperacao(cfg, dek) {
    const rec = aleatorio(16), sal = aleatorio(16);
    return { cfg: { ...cfg, atualizadoEm: new Date().toISOString(), recuperacao: { salt: b64(sal), iter: ITER_REC, ...(await embrulhar(await derivar(hex(rec), sal, ITER_REC), dek)) } }, rec };
  }
  async function ativarChave(cfg, dek, emOriginal) {
    DEK = dek; KID = cfg.id; desbloqueadoEm = emOriginal || Date.now();
    CK = await crypto.subtle.importKey('raw', dek, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    if (!emOriginal) sessaoGravar().catch((e) => console.warn('sessão não gravada', e));
  }

  /* ---------- sessão da aba (07/12/2026) ----------
     Depois da senha, dá para ir à capa e voltar sem digitar de novo, ENQUANTO a aba do
     navegador estiver aberta e por no máximo SESSAO_MS. Fechou a aba/navegador → senha de novo.
     · A chave dos dados vai para o sessionStorage (some ao fechar a aba) CIFRADA com uma chave
       de embrulho guardada no IndexedDB como "não exportável" (o código não consegue lê-la,
       só usá-la). Uma parte sozinha não abre nada.
     · Bloqueio por inatividade continua: sem PIN, encerra a sessão (pede a senha);
       com PIN, a tela fica bloqueada e, se sair e voltar, o PIN é pedido de novo.
     · "Bloquear agora" (Segurança) encerra a sessão na hora. */
  const SESSAO_MS = 8 * 3600 * 1000;
  const SS_SESSAO = 'carmens_sessao_v1', SS_BLOQ = 'carmens_sessao_bloqueada';
  function idbSessao() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open('carmens_sessao', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('k');
      r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
    });
  }
  async function chaveEmbrulho(criar) {
    const db = await idbSessao();
    const ler = () => new Promise((ok, erro) => { const q = db.transaction('k').objectStore('k').get('embrulho'); q.onsuccess = () => ok(q.result || null); q.onerror = () => erro(q.error); });
    let k = await ler();
    if (!k && criar) {
      k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await new Promise((ok, erro) => { const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put(k, 'embrulho'); tx.oncomplete = ok; tx.onerror = () => erro(tx.error); });
    }
    db.close(); return k;
  }
  async function sessaoGravar() {
    if (!DEK) return;
    const k = await chaveEmbrulho(true);
    const dados = enc.encode(JSON.stringify({ dek: b64(DEK), kid: KID, em: desbloqueadoEm }));
    sessionStorage.setItem(SS_SESSAO, JSON.stringify(await embrulhar(k, dados)));
    sessionStorage.removeItem(SS_BLOQ);
  }
  async function sessaoLer() {
    try {
      const w = JSON.parse(sessionStorage.getItem(SS_SESSAO) || 'null'); if (!w) return null;
      const k = await chaveEmbrulho(false); if (!k) return null;
      const s = JSON.parse(dec.decode(await desembrulhar(k, w)));
      if (!s.em || Date.now() - s.em > SESSAO_MS) { sessaoLimpar(); return null; } // venceu
      return { dek: unb64(s.dek), kid: s.kid, em: s.em };
    } catch { sessaoLimpar(); return null; }
  }
  function sessaoLimpar() { try { sessionStorage.removeItem(SS_SESSAO); sessionStorage.removeItem(SS_BLOQ); } catch {} }
  /* encerra de vez: apaga a chave da memória e da sessão e volta para a tela da senha */
  function encerrar() { DEK = null; CK = null; sessaoLimpar(); location.reload(); }

  /* ---------- 1) armazenamento do navegador ---------- */
  const _get = Storage.prototype.getItem, _set = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k) {
    const v = _get.call(this, k);
    if (this === window.localStorage && SENSIVEIS.has(k) && ehCifrado(v)) {
      if (!DEK) return null;
      try { return decifrarTexto(v); } catch (e) { console.error('Não consegui abrir', k, e); return null; }
    }
    return v;
  };
  Storage.prototype.setItem = function (k, v) {
    if (this === window.localStorage) {
      if (k === CH_CHAVE && !gravandoChave) return; // restaurar backup não troca a chave deste computador
      if (SENSIVEIS.has(k)) {
        if (DEK) v = cifrarTexto(String(v));
        else if (ativo()) throw new Error('Carmen\'s bloqueado: dados não gravados.');
      }
    }
    return _set.call(this, k, v);
  };

  /* ---------- 2) arquivos de pacientes na pasta ---------- */
  /* 21/12/2026: a criptografia vale para os arquivos da pasta do computador (FileSystemFileHandle)
     E para os arquivos do OneDrive pela internet (iPhone: SCHIBELGS_NUVEM.Arquivo). Antes só valia para o
     primeiro, e pelo celular os pacientes seriam gravados abertos. _getFile/_cw chamam a função original
     da classe do arquivo, sem criptografia (usadas para converter arquivos antigos). */
  const ORIG = new Map();
  const orig = (fh) => ORIG.get(Object.getPrototypeOf(fh)) || [...ORIG.values()][0];
  function _getFile() { return orig(this).getFile.apply(this, arguments); }
  function _cw() { return orig(this).cw.apply(this, arguments); }
  function protegerClasse(C) {
    if (!C || !C.prototype || ORIG.has(C.prototype)) return;
    const o = { getFile: C.prototype.getFile, cw: C.prototype.createWritable };
    ORIG.set(C.prototype, o);
    C.prototype.getFile = async function () {
      const f = await o.getFile.apply(this, arguments);
      if (!RE_ARQ.test(this.name)) return f;
      const t = await f.text();
      if (!ehCifrado(t)) return f;
      if (!DEK) throw new Error('Carmen\'s bloqueado.');
      return new File([decifrarTexto(t)], f.name, { type: f.type || 'application/json', lastModified: f.lastModified });
    };
    C.prototype.createWritable = async function () {
      const w = await o.cw.apply(this, arguments);
      if (!RE_ARQ.test(this.name)) return w;
      if (!DEK) { if (ativo()) { try { await w.abort(); } catch {} throw new Error('Carmen\'s bloqueado.'); } return w; }
      const escrever = w.write.bind(w);
      w.write = async (dados) => {
        if (typeof dados === 'string') return escrever(cifrarTexto(dados));
        if (dados instanceof Blob) return escrever(cifrarTexto(await dados.text()));
        if (dados instanceof ArrayBuffer || ArrayBuffer.isView(dados)) return escrever(cifrarTexto(dec.decode(dados)));
        throw new Error('Formato de gravação não suportado para arquivo protegido.');
      };
      return w;
    };
  }
  protegerClasse(window.FileSystemFileHandle);
  protegerClasse(window.SCHIBELGS_NUVEM && window.SCHIBELGS_NUVEM.Arquivo);

  /* ---------- 3) backup completo (arquivo inteiro cifrado) ---------- */
  async function cifrarBytes(u8) {
    const iv = aleatorio(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, CK, u8));
    const cab = enc.encode(MAGICA + KID + '\n');
    const out = new Uint8Array(cab.length + 12 + ct.length);
    out.set(cab, 0); out.set(iv, cab.length); out.set(ct, cab.length + 12);
    return out;
  }
  function temMagica(u8) { const m = enc.encode(MAGICA); if (u8.length < m.length) return false; for (let i = 0; i < m.length; i++) if (u8[i] !== m[i]) return false; return true; }
  async function decifrarBytes(u8) {
    const m = enc.encode(MAGICA).length;
    let fim = m; while (fim < u8.length && u8[fim] !== 10) fim++;
    const kid = dec.decode(u8.subarray(m, fim));
    if (kid !== KID) throw new Error('Este backup foi protegido com outra chave e não pode ser aberto com a senha atual.');
    const iv = u8.subarray(fim + 1, fim + 13);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, CK, u8.subarray(fim + 13)));
  }
  async function paraBytes(x) {
    if (x instanceof Blob) return new Uint8Array(await x.arrayBuffer());
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    return null;
  }
  if (window.JSZip) {
    const _gen = JSZip.prototype.generateAsync;
    JSZip.prototype.generateAsync = async function (opts) {
      const saida = await _gen.apply(this, arguments);
      if (!this.file('dados/app-state.json')) return saida; // só o backup completo
      if (!DEK) throw new Error('Carmen\'s bloqueado.');
      const cif = await cifrarBytes(await paraBytes(saida));
      return opts && opts.type === 'blob' ? new Blob([cif], { type: 'application/octet-stream' }) : cif;
    };
    const _load = JSZip.loadAsync;
    JSZip.loadAsync = async function (dados, opts) {
      const u8 = await paraBytes(dados);
      if (u8 && temMagica(u8)) {
        if (!DEK) throw new Error('Backup protegido: desbloqueie o Carmen\'s primeiro.');
        return _load.call(this, await decifrarBytes(u8), opts);
      }
      return _load.call(this, dados, opts);
    };
  }

  /* ---------- 4) chave na pasta (para os outros computadores) ---------- */
  async function lerChaveDaPasta(dir) {
    try { const f = await (await dir.getFileHandle(ARQ_CHAVE)).getFile(); const c = JSON.parse(await f.text()); return c && c.formato === 'carmens-chave' ? c : null; }
    catch { return null; }
  }
  async function gravarChaveNaPasta(dir, cfg) {
    const w = await (await dir.getFileHandle(ARQ_CHAVE, { create: true })).createWritable();
    await w.write(JSON.stringify(cfg, null, 2)); await w.close();
  }
  /* devolve true se a pasta usa a mesma chave (gravando/atualizando o arquivo), false se usa outra */
  async function conferirChaveDaPasta(dir) {
    const local = lerCfg(); if (!local) return true;
    const p = await lerChaveDaPasta(dir);
    if (!p) { await gravarChaveNaPasta(dir, local); return true; }
    if (p.id !== local.id) return false;
    if ((p.atualizadoEm || '') > (local.atualizadoEm || '')) gravarCfg(p);
    else if ((p.atualizadoEm || '') < (local.atualizadoEm || '')) await gravarChaveNaPasta(dir, local);
    return true;
  }
  /* converte em cifrado os arquivos de pacientes ainda abertos (sem mudar o conteúdo) */
  async function protegerArquivosAntigos(dir) {
    let n = 0;
    const converter = async (pasta, nome) => {
      const fh = await pasta.getFileHandle(nome);
      const txt = await (await _getFile.call(fh)).text();
      if (ehCifrado(txt)) return;
      JSON.parse(txt); // só converte JSON válido
      const w = await _cw.call(fh); await w.write(cifrarTexto(txt)); await w.close(); n++;
    };
    for await (const [nome, e] of dir.entries()) if (e.kind === 'file' && RE_ARQ.test(nome)) { try { await converter(dir, nome); } catch (err) { console.warn('Não converti', nome, err); } }
    try {
      const bk = await dir.getDirectoryHandle('backups');
      for await (const [nome, e] of bk.entries()) if (e.kind === 'file' && RE_ARQ.test(nome)) { try { await converter(bk, nome); } catch (err) { console.warn('Não converti', nome, err); } }
    } catch {}
    return n;
  }
  let pastaConferida = null;

  /* ---------- 21/12/2026: trocar a chave deste computador pela chave da pasta (computador matriz) ----------
     Acontecia quando a senha foi criada separadamente em cada computador: cada um gerou a sua chave,
     e o computador que não é o matriz não conseguia mais gravar no OneDrive.
     Ao trocar: (1) guarda em backups/ a chave antiga + os dados deste computador ainda cifrados com ela
     (abre com a senha antiga, se precisar); (2) regrava os dados do navegador com a chave da pasta;
     (3) guarda em backups/ uma cópia dos pacientes deste computador, já com a chave da pasta.
     Depois, a conferência "navegador × pasta" da abertura mostra as diferenças para você escolher. */
  const carimbo = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}h${p(d.getMinutes())}`; };
  async function pastaComChave(pedir) {
    try {
      const dir = await loadDirHandleFromIDB(); if (!dir) return null;
      if (!(await verifyPermission(dir, 'readwrite', pedir))) return null;
      const cfg = await lerChaveDaPasta(dir); return cfg ? { dir, cfg } : null;
    } catch { return null; }
  }
  async function guardarChaveAntiga(dir, cfgAntiga) {
    const dados = {};
    for (const k of SENSIVEIS) { const v = _get.call(localStorage, k); if (v != null) dados[k] = v; } // texto ainda cifrado com a chave antiga
    const bk = await dir.getDirectoryHandle('backups', { create: true });
    const w = await (await bk.getFileHandle(`carmens_chave-antiga-deste-computador_${carimbo()}.json`, { create: true })).createWritable();
    await w.write(JSON.stringify({ aviso: 'Chave antiga e dados deste computador, cifrados com a senha antiga.', chave: cfgAntiga, dados }, null, 2)); await w.close();
  }
  async function adotarChaveDaPasta(dir, pcfg, pdek) {
    const antiga = lerCfg();
    if (antiga && dir && antiga.id !== pcfg.id) { try { await guardarChaveAntiga(dir, antiga); } catch (e) { console.warn('cópia da chave antiga não gravada', e); } }
    const abertos = {};
    if (DEK) for (const k of SENSIVEIS) { const v = localStorage.getItem(k); if (v != null) abertos[k] = v; } // lidos com a chave antiga
    gravarCfg(pcfg); await ativarChave(pcfg, pdek, Date.now());
    try { await sessaoGravar(); } catch (e) { console.warn(e); }
    for (const k of Object.keys(abertos)) { try { localStorage.setItem(k, abertos[k]); } catch (e) { console.warn('não regravei', k, e); } } // agora com a chave da pasta
    if (dir && abertos.pac_db_v1_patients) {
      try {
        const bk = await dir.getDirectoryHandle('backups', { create: true });
        const w = await (await bk.getFileHandle(`carmens_pacientes_deste-computador-antes-da-troca_${carimbo()}.json`, { create: true })).createWritable();
        await w.write(abertos.pac_db_v1_patients); await w.close();
      } catch (e) { console.warn('cópia dos pacientes não gravada', e); }
    }
    pastaConferida = null;
  }
  let pedindoSenhaPasta = false;
  function pedirSenhaDaPasta(dir) {
    if (pedindoSenhaPasta) return; pedindoSenhaPasta = true;
    openModal({
      title: '🔑 Usar a chave do OneDrive',
      bodyHTML: `<p style="margin:0 0 8px;line-height:1.55">A pasta do OneDrive está protegida com a chave do <b>computador matriz</b>. Este computador estava usando outra chave, por isso nada foi gravado na pasta.</p>
        <p style="margin:0 0 10px;line-height:1.55">Digite a <b>senha do computador matriz</b>. Os dados deste computador não se perdem: ficam aqui e uma cópia de segurança vai para a pasta <i>backups</i>. Depois, o sistema recarrega e mostra as diferenças entre este computador e a pasta.</p>
        <label class="field-label">Senha do computador matriz</label><input type="password" id="senhaPastaCarmens" class="field-input" autocomplete="current-password" />`,
      buttons: [
        { label: 'Usar a chave do OneDrive', className: 'btn-primario', onClick: async () => {
            const senha = document.getElementById('senhaPastaCarmens')?.value || '';
            if (!senha) return showToast('Digite a senha do computador matriz.');
            showToast('Conferindo a senha…');
            try {
              const p = await lerChaveDaPasta(dir); if (!p) throw new Error('sem chave na pasta');
              const dek = await abrirComSenha(p, senha);
              await adotarChaveDaPasta(dir, p, dek);
              closeModal(); showToast('Pronto! Este computador agora usa a mesma chave do OneDrive. Recarregando…');
              setTimeout(() => location.reload(), 1500);
            } catch { showToast('Essa senha não abre a chave do OneDrive. Use a senha do computador matriz.'); }
          } },
        { label: 'Agora não', className: 'btn-secundario', onClick: () => { pedindoSenhaPasta = false; closeModal(); } }
      ]
    });
  }

  async function prepararPasta(dir) {
    if (!dir || !DEK) return true;
    if (pastaConferida === dir) return true;
    if (!(await conferirChaveDaPasta(dir))) {
      pedirSenhaDaPasta(dir); // 21/12/2026: em vez de só avisar, pede a senha do computador matriz e passa a usar a chave da pasta
      return false;
    }
    const n = await protegerArquivosAntigos(dir);
    if (n) showToast(`${n} arquivo(s) de pacientes da pasta agora estão protegidos.`);
    pastaConferida = dir;
    return true;
  }
  const _writePat = writePatientsToFolder;
  writePatientsToFolder = async function () {
    if (state.dirHandle && DEK) {
      const ok = await verifyPermission(state.dirHandle, 'readwrite', true);
      if (ok && !(await prepararPasta(state.dirHandle))) return false;
    }
    return _writePat.apply(this, arguments);
  };

  /* ---------- 5) telas: criar senha, desbloquear, recuperar, PIN ---------- */
  const COR = '#0197BE';
  let tela = null;
  const estiloBtn = (p) => `border-radius:12px;padding:10px 16px;font:600 14px inherit;cursor:pointer;${p ? `background:${COR};color:#fff;border:0` : 'background:#fff;color:#13233A;border:1px solid #D8E1EA'}`;
  const estiloInp = 'width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #D8E1EA;border-radius:12px;font:15px inherit;margin-top:6px';
  function abrirTela(html) {
    if (!tela) {
      tela = document.createElement('div');
      tela.setAttribute('role', 'dialog'); tela.setAttribute('aria-modal', 'true');
      tela.style.cssText = 'position:fixed;inset:0;z-index:2147482000;background:linear-gradient(135deg,#0A2F66,#0197BE);display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif';
      document.body.appendChild(tela);
    }
    tela.innerHTML = `<div style="background:#fff;color:#13233A;max-width:460px;width:100%;border-radius:20px;padding:26px 24px 22px;box-shadow:0 24px 60px rgba(0,0,0,.3)">${html}</div>`;
    tela.style.display = 'flex';
    avisoCapsLock(tela);
    const f = tela.querySelector('input'); if (f) setTimeout(() => f.focus(), 50);
    return tela;
  }
  /* aviso "Caps Lock ligado" embaixo de cada campo de senha (aparece ao digitar ou clicar no campo) */
  function avisoCapsLock(t) {
    t.querySelectorAll('input[type="password"]:not([inputmode="numeric"])').forEach((inp) => { // PIN é só número: sem aviso
      const av = document.createElement('div');
      av.setAttribute('role', 'alert'); av.dataset.caps = '';
      av.style.cssText = 'display:none;margin-top:6px;padding:6px 10px;border-radius:10px;background:#FFF4D6;border:1px solid #F2C94C;color:#7A5300;font:600 12.5px inherit';
      av.textContent = '⚠️ Caps Lock está ligado — a senha diferencia maiúsculas de minúsculas.';
      inp.insertAdjacentElement('afterend', av);
      const conferir = (e) => { if (e && typeof e.getModifierState === 'function') av.style.display = e.getModifierState('CapsLock') ? 'block' : 'none'; };
      ['keydown', 'keyup', 'mousedown', 'click'].forEach((ev) => inp.addEventListener(ev, conferir));
      inp.addEventListener('blur', () => { av.style.display = 'none'; });
    });
  }
  const fecharTela = () => { if (tela) { tela.style.display = 'none'; tela.innerHTML = ''; } };
  const erroEm = (t, msg) => { const e = t.querySelector('[data-erro]'); e.textContent = msg; e.style.display = msg ? 'block' : 'none'; };
  const ocupado = (t, on, txt) => { t.querySelectorAll('button,input').forEach(b => b.disabled = on); const s = t.querySelector('[data-status]'); if (s) s.textContent = on ? (txt || 'Aguarde…') : ''; };
  const cab = (titulo, sub) => `<div style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:${COR};font-weight:700">Carmen's · dados protegidos</div><div style="font-size:21px;font-weight:700;margin:6px 0 6px">${titulo}</div><div style="font-size:14px;line-height:1.55;color:#40506A">${sub}</div>`;
  const rodErro = '<div data-erro style="display:none;color:#B42318;font-size:13px;margin-top:10px"></div><div data-status style="font-size:12.5px;color:#566577;margin-top:8px;min-height:16px"></div>';

  function telaSenha() {
    const t = abrirTela(`${cab('Digite a senha do Carmen\'s', 'Os dados dos pacientes estão criptografados neste computador e no OneDrive.')}
      <form data-f style="margin-top:14px"><label style="font-size:12.5px;font-weight:600;color:#566577">Senha principal<input type="password" data-senha autocomplete="current-password" style="${estiloInp}"></label>
      ${rodErro}<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:14px;flex-wrap:wrap">
      <button type="button" data-esqueci style="background:none;border:0;color:${COR};font:600 13px inherit;cursor:pointer;padding:0">Esqueci a senha</button>
      <button type="submit" style="${estiloBtn(true)}">Desbloquear</button></div></form>`);
    t.querySelector('[data-esqueci]').onclick = telaRecuperar;
    t.querySelector('[data-f]').onsubmit = async (e) => {
      e.preventDefault(); erroEm(t, '');
      const senha = t.querySelector('[data-senha]').value; if (!senha) return;
      ocupado(t, true, 'Abrindo…');
      /* 21/12/2026: se este computador guardou uma chave diferente (ou mais antiga) da que está
         no OneDrive, a senha do computador principal não abria a chave local e o sistema ficava
         travado. Agora a senha também é testada na chave da pasta; se abrir, ela passa a valer aqui.
         A pasta é lida ANTES da senha para o pedido de permissão ainda contar como clique. */
      const cfg = lerCfg();
      const pasta = await pastaComChave(true);
      let pcfg = pasta ? pasta.cfg : null;
      if (pcfg && cfg && pcfg.id === cfg.id && pcfg.atualizadoEm === cfg.atualizadoEm) pcfg = null; // igual à local
      let dekLocal = null, dekPasta = null;
      try { dekLocal = await abrirComSenha(cfg, senha); } catch {}
      if (pcfg) { try { dekPasta = await abrirComSenha(pcfg, senha); } catch {} }
      try {
        if (dekPasta && (!cfg || pcfg.id !== cfg.id)) {
          // chave diferente da pasta: passa a usar a da pasta (guardando os dados deste computador)
          if (dekLocal) await ativarChave(cfg, dekLocal, Date.now());
          ocupado(t, true, 'Passando a usar a chave do OneDrive…');
          await adotarChaveDaPasta(pasta.dir, pcfg, dekPasta);
          showToast('Senha aceita pela chave do OneDrive. Este computador agora usa a mesma chave do computador matriz.');
          await liberar(); return;
        }
        if (dekPasta) { gravarCfg(pcfg); await ativarChave(pcfg, dekPasta); await liberar(); return; } // mesma chave, senha trocada no outro computador
        if (dekLocal) { await ativarChave(cfg, dekLocal); await liberar(); return; }
      } catch (err) { console.error(err); }
      ocupado(t, false); erroEm(t, 'Senha incorreta.'); t.querySelector('[data-senha]').value = ''; t.querySelector('[data-senha]').focus();
    };
  }

  function telaRecuperar() {
    const t = abrirTela(`${cab('Recuperar com a chave de recuperação', 'Digite a chave de 32 caracteres que você guardou ao criar a senha, e escolha uma senha nova.')}
      <form data-f style="margin-top:14px;display:flex;flex-direction:column;gap:10px">
      <label style="font-size:12.5px;font-weight:600;color:#566577">Chave de recuperação<input data-rec autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" style="${estiloInp};font-family:Consolas,monospace;text-transform:uppercase"></label>
      <label style="font-size:12.5px;font-weight:600;color:#566577">Nova senha (mínimo 10 caracteres)<input type="password" data-s1 autocomplete="new-password" style="${estiloInp}"></label>
      <label style="font-size:12.5px;font-weight:600;color:#566577">Repita a nova senha<input type="password" data-s2 autocomplete="new-password" style="${estiloInp}"></label>
      ${rodErro}<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" data-voltar style="${estiloBtn(false)}">Voltar</button><button type="submit" style="${estiloBtn(true)}">Recuperar e entrar</button></div></form>`);
    t.querySelector('[data-voltar]').onclick = telaSenha;
    t.querySelector('[data-f]').onsubmit = async (e) => {
      e.preventDefault(); erroEm(t, '');
      const rec = lerRec(t.querySelector('[data-rec]').value), s1 = t.querySelector('[data-s1]').value, s2 = t.querySelector('[data-s2]').value;
      if (!rec) return erroEm(t, 'A chave tem 32 letras e números (0–9, A–F).');
      if (s1.length < 10) return erroEm(t, 'A nova senha precisa ter pelo menos 10 caracteres.');
      if (s1 !== s2) return erroEm(t, 'As senhas não são iguais.');
      ocupado(t, true, 'Conferindo a chave…');
      try {
        const cfg = lerCfg(); const dek = await abrirComRecuperacao(cfg, rec);
        const novo = await trocarSenha(cfg, dek, s1); gravarCfg(novo); await ativarChave(novo, dek);
        showToast('Senha trocada. Use a nova senha nos 3 computadores.'); await liberar();
      } catch { ocupado(t, false); erroEm(t, 'Chave de recuperação incorreta.'); }
    };
  }

  function telaCriar(temPastaSalva) {
    const t = abrirTela(`${cab('Proteger os dados dos pacientes', 'Crie a senha principal do Carmen\'s. Ela criptografa cadastros, senhas e histórico neste computador e no OneDrive. <b>Use a mesma senha nos 3 computadores.</b>')}
      ${temPastaSalva ? `<div style="margin-top:12px;background:#EAF6FB;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.5">Já criou a senha em outro computador? <button type="button" data-pasta style="background:none;border:0;color:${COR};font:700 13px inherit;cursor:pointer;padding:0">Buscar a chave na pasta do OneDrive</button></div>` : ''}
      <form data-f style="margin-top:14px;display:flex;flex-direction:column;gap:10px">
      <label style="font-size:12.5px;font-weight:600;color:#566577">Senha principal (mínimo 10 caracteres)<input type="password" data-s1 autocomplete="new-password" style="${estiloInp}"></label>
      <label style="font-size:12.5px;font-weight:600;color:#566577">Repita a senha<input type="password" data-s2 autocomplete="new-password" style="${estiloInp}"></label>
      <div style="font-size:12.5px;color:#566577;line-height:1.5">Dica: uma frase fácil de lembrar, como <i>cbd-paciente-irece-2027</i>. Sem a senha e sem a chave de recuperação, os dados não podem ser abertos por ninguém, nem por você.</div>
      ${rodErro}<div style="display:flex;justify-content:flex-end"><button type="submit" style="${estiloBtn(true)}">Criar senha</button></div></form>`);
    const bp = t.querySelector('[data-pasta]'); if (bp) bp.onclick = buscarChaveNaPasta;
    t.querySelector('[data-f]').onsubmit = async (e) => {
      e.preventDefault(); erroEm(t, '');
      const s1 = t.querySelector('[data-s1]').value, s2 = t.querySelector('[data-s2]').value;
      if (s1.length < 10) return erroEm(t, 'A senha precisa ter pelo menos 10 caracteres.');
      if (s1 !== s2) return erroEm(t, 'As senhas não são iguais.');
      ocupado(t, true, 'Criando a chave…');
      try {
        if (temPastaSalva) { const c = await chaveDaPastaSalva(false); if (c) { gravarCfg(c); ocupado(t, false); showToast('Encontrei a chave do outro computador. Use a senha criada lá.'); return telaSenha(); } }
        const { cfg, dek, rec } = await criarChave(s1);
        gravarCfg(cfg); await ativarChave(cfg, dek);
        telaRecuperacaoMostrar(rec, () => telaPinInicial(liberar));
      } catch (err) { console.error(err); ocupado(t, false); erroEm(t, 'Não consegui criar a chave: ' + (err.message || err)); }
    };
  }

  function telaRecuperacaoMostrar(rec, depois) {
    const chave = fmtRec(rec);
    const t = abrirTela(`${cab('Guarde a chave de recuperação', 'Se esquecer a senha, só esta chave abre os dados. Ela aparece <b>uma única vez</b>.')}
      <div style="margin-top:14px;padding:14px;border:2px dashed ${COR};border-radius:14px;text-align:center;font:700 17px Consolas,monospace;letter-spacing:.04em;word-break:break-all">${chave}</div>
      <div style="font-size:13px;color:#40506A;line-height:1.55;margin-top:10px">Imprima ou anote em papel e guarde fora do computador. Não salve no OneDrive, no e-mail ou no WhatsApp.</div>
      <label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px;font-size:13.5px"><input type="checkbox" data-ok style="margin-top:3px"> Anotei a chave em papel e guardei.</label>
      ${rodErro}<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap"><button type="button" data-imp style="${estiloBtn(false)}">Imprimir</button><button type="button" data-seg style="${estiloBtn(true)}">Continuar</button></div>`);
    t.querySelector('[data-imp]').onclick = () => {
      const w = window.open('', '_blank', 'width=640,height=420');
      if (!w) return showToast('O navegador bloqueou a janela de impressão. Anote a chave à mão.');
      w.document.write(`<title>Chave de recuperação Carmen's</title><div style="font-family:Arial;padding:30px"><h2>Carmen's · chave de recuperação</h2><p>Schibelgs Representações · criada em ${new Date().toLocaleString('pt-BR')}</p><p style="font:700 22px Consolas,monospace;border:2px dashed #000;padding:16px;text-align:center">${chave}</p><p>Guarde em local seguro, fora do computador.</p></div>`);
      w.document.close();
      if (window.SCHIBELGS_TIMBRADO) window.SCHIBELGS_TIMBRADO.aplicarEm(w.document); // papel timbrado da Schibelgs
      w.focus(); w.print();
    };
    t.querySelector('[data-seg]').onclick = () => { if (!t.querySelector('[data-ok]').checked) return erroEm(t, 'Confirme que anotou a chave.'); depois(); };
  }

  /* ---------- PIN rápido ---------- */
  const lerPin = () => { try { return JSON.parse(localStorage.getItem(CH_PIN) || 'null'); } catch { return null; } };
  async function hashPin(pin, sal) { const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']); return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: ITER_PIN, hash: 'SHA-256' }, k, 256))); }
  async function definirPin(pin) { const sal = aleatorio(16); localStorage.setItem(CH_PIN, JSON.stringify({ salt: b64(sal), hash: await hashPin(pin, sal) })); }
  function telaPinInicial(depois) {
    const t = abrirTela(`${cab('PIN rápido (opcional)', 'Depois de um tempo sem uso, a tela bloqueia. O PIN desbloqueia rápido no mesmo dia; ao fechar o navegador, a senha principal volta a ser pedida.')}
      <form data-f style="margin-top:14px;display:flex;flex-direction:column;gap:10px">
      <label style="font-size:12.5px;font-weight:600;color:#566577">PIN (4 a 8 números)<input type="password" inputmode="numeric" data-p1 maxlength="8" style="${estiloInp}"></label>
      <label style="font-size:12.5px;font-weight:600;color:#566577">Bloquear após (minutos sem uso)<input type="number" data-min min="1" max="120" value="10" style="${estiloInp}"></label>
      ${rodErro}<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" data-pular style="${estiloBtn(false)}">Agora não</button><button type="submit" style="${estiloBtn(true)}">Salvar PIN</button></div></form>`);
    t.querySelector('[data-pular]').onclick = depois;
    t.querySelector('[data-f]').onsubmit = async (e) => {
      e.preventDefault();
      const p = t.querySelector('[data-p1]').value, m = Math.min(120, Math.max(1, parseInt(t.querySelector('[data-min]').value, 10) || 10));
      if (!/^\d{4,8}$/.test(p)) return erroEm(t, 'O PIN deve ter de 4 a 8 números.');
      ocupado(t, true); await definirPin(p); localStorage.setItem(CH_TEMPO, String(m)); depois();
    };
  }
  let tentativasPin = 0, timerInativo = null;
  function bloquearTela() {
    if (!DEK) return;
    if (!lerPin() || Date.now() - desbloqueadoEm > SESSAO_PIN_MS) { encerrar(); return; }
    try { sessionStorage.setItem(SS_BLOQ, '1'); } catch {} // saiu e voltou com a tela bloqueada → pede o PIN
    document.body.classList.remove('ver-analise');
    try { closeModal(); } catch {}
    ['patientList', 'detailPane', 'anConteudo', 'anComissao', 'anPrecos'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
    const t = abrirTela(`${cab('Tela bloqueada', 'Digite o PIN para continuar.')}
      <form data-f style="margin-top:14px"><input type="password" inputmode="numeric" data-pin maxlength="8" style="${estiloInp};text-align:center;font-size:20px;letter-spacing:8px">
      ${rodErro}<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:14px">
      <button type="button" data-senha style="background:none;border:0;color:${COR};font:600 13px inherit;cursor:pointer;padding:0">Usar a senha principal</button>
      <button type="submit" style="${estiloBtn(true)}">Desbloquear</button></div></form>`);
    t.querySelector('[data-senha]').onclick = encerrar;
    t.querySelector('[data-f]').onsubmit = async (e) => {
      e.preventDefault();
      const pin = t.querySelector('[data-pin]').value; const cfgPin = lerPin();
      if (cfgPin && await hashPin(pin, unb64(cfgPin.salt)) === cfgPin.hash) {
        tentativasPin = 0; fecharTela(); try { sessionStorage.removeItem(SS_BLOQ); } catch {}
        if (!iniciou) { await liberar(); return; } // voltou de outra página: carrega o sistema
        try { renderSummaryStats(); renderPatientList(); renderDetailPane(); } catch (err) { console.error(err); }
        reiniciarInatividade(); return;
      }
      tentativasPin++;
      if (tentativasPin >= 5) { DEK = null; CK = null; sessaoLimpar(); showToast('PIN incorreto 5 vezes. Use a senha principal.'); setTimeout(() => location.reload(), 900); return; }
      erroEm(t, `PIN incorreto. Restam ${5 - tentativasPin} tentativa(s).`); t.querySelector('[data-pin]').value = '';
    };
  }
  function reiniciarInatividade() {
    clearTimeout(timerInativo);
    const min = parseInt(localStorage.getItem(CH_TEMPO), 10) || 10;
    timerInativo = setTimeout(bloquearTela, min * 60000);
  }
  ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { if (DEK && (!tela || tela.style.display === 'none')) reiniciarInatividade(); }, { passive: true }));

  /* ---------- buscar chave na pasta já usada pelo sistema ---------- */
  async function chaveDaPastaSalva(pedir) {
    try {
      const dir = await loadDirHandleFromIDB(); if (!dir) return null;
      if (!(await verifyPermission(dir, 'readwrite', pedir))) return null;
      return await lerChaveDaPasta(dir);
    } catch { return null; }
  }
  async function buscarChaveNaPasta() {
    const c = await chaveDaPastaSalva(true);
    if (c) { gravarCfg(c); showToast('Chave encontrada no OneDrive. Digite a senha criada no outro computador.'); telaSenha(); }
    else showToast('Não encontrei a chave na pasta. Se é o primeiro computador, crie a senha aqui.');
  }

  /* ---------- liberar: carrega o sistema depois da senha ---------- */
  async function liberar() {
    fecharTela();
    try { localStorage.removeItem(STORAGE_KEYS.PIN_HASH); } catch {} // PIN antigo (só visual) substituído
    if (!iniciou) { iniciou = true; await init(); }
    try { persistToBrowser(); } catch (e) { console.error(e); } // regrava os dados locais já cifrados
    reiniciarInatividade();
    if (window.schibelgsPublicarIndicadores) window.schibelgsPublicarIndicadores();
    setTimeout(async () => { try { if (state.dirHandle && await verifyPermission(state.dirHandle, 'readwrite', false)) await prepararPasta(state.dirHandle); } catch (e) { console.warn(e); } }, 1500);
  }

  /* ---------- Segurança (substitui a tela do PIN antigo) ---------- */
  abrirModalSeguranca = function () {
    const pin = lerPin(), min = parseInt(localStorage.getItem(CH_TEMPO), 10) || 10;
    openModal({
      title: 'Segurança — dados protegidos',
      bodyHTML: `<p style="margin:0;line-height:1.5">Dados dos pacientes <b>criptografados</b> neste computador e no OneDrive (chave ${escapeHTML(KID || '')}). Documentos anexos não são criptografados.</p>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
        <p style="margin:0;font-size:12.5px;line-height:1.5;color:var(--texto-secundario)">Depois da senha, você pode ir à capa e voltar sem digitar de novo enquanto esta aba estiver aberta (até 8 horas). Fechou a aba ou o navegador, a senha é pedida de novo. Para encerrar antes, use <b>🔒 Bloquear agora</b>.</p>
        <label class="field-label">PIN rápido ${pin ? '(definido — preencha para trocar)' : '(não definido)'}</label><input type="password" inputmode="numeric" id="segPin" class="field-input" maxlength="8" placeholder="4 a 8 números" />
        <label class="field-label">Bloquear a tela após (minutos sem uso)</label><input type="number" id="segMin" class="field-input" min="1" max="120" value="${min}" />
        <label class="field-label">Trocar senha principal: senha atual</label><input type="password" id="segAtual" class="field-input" autocomplete="current-password" />
        <label class="field-label">Nova senha (mínimo 10 caracteres)</label><input type="password" id="segNova" class="field-input" autocomplete="new-password" />
        </div>`,
      buttons: [
        { label: 'Salvar', className: 'btn-primario', onClick: async () => {
            const p = document.getElementById('segPin').value, m = Math.min(120, Math.max(1, parseInt(document.getElementById('segMin').value, 10) || 10));
            const atual = document.getElementById('segAtual').value, nova = document.getElementById('segNova').value;
            if (p && !/^\d{4,8}$/.test(p)) return showToast('O PIN deve ter de 4 a 8 números.');
            if (nova && nova.length < 10) return showToast('A nova senha precisa ter pelo menos 10 caracteres.');
            if (nova) {
              try { const cfg = lerCfg(); const dek = await abrirComSenha(cfg, atual); const novo = await trocarSenha(cfg, dek, nova); gravarCfg(novo); if (state.dirHandle && await verifyPermission(state.dirHandle, 'readwrite', true)) await gravarChaveNaPasta(state.dirHandle, novo); }
              catch { return showToast('Senha atual incorreta. Nada foi alterado.'); }
            }
            if (p) await definirPin(p);
            localStorage.setItem(CH_TEMPO, String(m)); reiniciarInatividade();
            closeModal(); showToast(nova ? 'Senha trocada. Nos outros computadores, a nova senha vale depois de abrir a pasta.' : 'Configurações salvas.');
          } },
        pin ? { label: 'Remover PIN', className: 'btn-perigo', onClick: () => { localStorage.removeItem(CH_PIN); closeModal(); showToast('PIN removido: após inatividade será pedida a senha principal.'); } }
            : { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() },
        { label: 'Nova chave de recuperação', className: 'btn-secundario', onClick: async () => {
            const atual = document.getElementById('segAtual').value;
            if (!atual) return showToast('Digite a senha atual no campo "senha atual" para gerar nova chave.');
            try {
              const cfg = lerCfg(); const dek = await abrirComSenha(cfg, atual); const { cfg: novo, rec } = await novaRecuperacao(cfg, dek); gravarCfg(novo);
              if (state.dirHandle && await verifyPermission(state.dirHandle, 'readwrite', true)) await gravarChaveNaPasta(state.dirHandle, novo);
              closeModal(); telaRecuperacaoMostrar(rec, fecharTela);
            } catch { showToast('Senha atual incorreta.'); }
          } },
        { label: '🔒 Bloquear agora', className: 'btn-secundario', onClick: () => { closeModal(); encerrar(); } }
      ]
    });
  };

  /* ---------- portão: nada é carregado antes da senha ---------- */
  document.removeEventListener('DOMContentLoaded', init);
  async function portao() {
    try { localStorage.removeItem(STORAGE_KEYS.PIN_HASH); } catch {}
    const cfg = lerCfg();
    if (cfg) {
      /* sessão ainda aberta nesta aba (foi à capa e voltou): entra sem pedir a senha */
      const s = await sessaoLer();
      if (s && s.kid === cfg.id) {
        try {
          await ativarChave(cfg, s.dek, s.em);
          if (sessionStorage.getItem(SS_BLOQ) && lerPin()) return bloquearTela(); // estava bloqueada: PIN
          return await liberar();
        } catch (e) { console.warn(e); DEK = null; CK = null; sessaoLimpar(); }
      }
      return telaSenha();
    }
    let temPasta = false; try { temPasta = !!(await loadDirHandleFromIDB()); } catch {}
    telaCriar(temPasta);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', portao); else portao();

  window.carmensCripto = { desbloqueado: () => !!DEK, ativo, bloquear: () => bloquearTela() };
})();

