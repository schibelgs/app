/* =====================================================================
   SCHIBELGS · onedrive-nuvem.js (21/12/2026) — OneDrive pela internet
   ---------------------------------------------------------------------
   No iPhone (e em qualquer navegador sem acesso a pastas) o sistema não
   consegue abrir a pasta "20 - SISTEMA REPRESENTADAS" do computador.
   Este arquivo entra no lugar dela: faz o login na conta Microsoft e
   entrega aos sistemas uma "pasta" que lê e grava os MESMOS arquivos no
   OneDrive, pela internet (Microsoft Graph). Os sistemas não precisam
   saber a diferença: abrir subpasta, abrir/criar arquivo, ler, gravar,
   listar e apagar funcionam do mesmo jeito.

   Só liga quando: há clientId em onedrive-config.js, a página está em
   https (ou localhost) e o navegador NÃO tem acesso a pastas. No Chrome
   e no Edge do computador nada muda.

   Login: código + PKCE, sem senha guardada. O navegador guarda só o
   "token" de acesso (vale 1 h, renovado sozinho; a renovação vale 24 h
   no navegador — depois disso pede para entrar de novo, 1 toque).
   Nenhum dado passa por outro servidor: vai do iPhone direto ao OneDrive.
   ===================================================================== */
(function () {
  'use strict';
  const CFG = window.SCHIBELGS_NUVEM_CONFIG || {};
  const nativo = 'showDirectoryPicker' in window;
  const seguro = location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (!CFG.clientId || !seguro || (nativo && !CFG.forcar)) return;

  const AUT = (CFG.autoridade || 'https://login.microsoftonline.com/' + (CFG.tenant || 'consumers')) + '/oauth2/v2.0';
  const GRAPH = CFG.graph || 'https://graph.microsoft.com/v1.0';
  const ESCOPO = 'Files.ReadWrite offline_access';
  const CH_TOK = 'schibelgs_nuvem_token', CH_PKCE = 'schibelgs_nuvem_pkce';
  const PASTA = CFG.pasta || '20 - SISTEMA REPRESENTADAS';
  const eu = document.currentScript && document.currentScript.src;
  const URL_ENTRAR = new URL('../entrar.html', eu || location.href).href; // capa/entrar.html
  const enc = encodeURIComponent;
  const erroDom = (nome, msg) => new DOMException(msg, nome);

  /* ---------- login ---------- */
  const lerTok = () => { try { return JSON.parse(localStorage.getItem(CH_TOK) || 'null'); } catch { return null; } };
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function entrar(voltar) {
    const verif = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const desafio = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verif)));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem(CH_PKCE, JSON.stringify({ verif, state, voltar: voltar || location.href }));
    location.assign(AUT + '/authorize?' + new URLSearchParams({
      client_id: CFG.clientId, response_type: 'code', redirect_uri: URL_ENTRAR, scope: ESCOPO,
      code_challenge: desafio, code_challenge_method: 'S256', state, response_mode: 'query'
    }));
    return new Promise(() => {}); // a página vai para o login da Microsoft
  }
  async function pedirToken(campos) {
    const r = await fetch(AUT + '/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(Object.assign({ client_id: CFG.clientId, scope: ESCOPO }, campos))
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.error || 'A Microsoft recusou o login'); e.login = true; throw e; }
    const t = { access: j.access_token, exp: Date.now() + ((j.expires_in || 3600) - 120) * 1000, refresh: j.refresh_token || (lerTok() || {}).refresh };
    localStorage.setItem(CH_TOK, JSON.stringify(t));
    return t;
  }
  /** chamado por capa/entrar.html na volta do login. Devolve o endereço para onde voltar. */
  async function receber() {
    const p = new URLSearchParams(location.search);
    const g = (() => { try { return JSON.parse(localStorage.getItem(CH_PKCE) || 'null'); } catch { return null; } })();
    localStorage.removeItem(CH_PKCE);
    if (p.get('error')) throw new Error(p.get('error_description') || p.get('error'));
    if (!g || !p.get('code') || p.get('state') !== g.state) throw new Error('O login não confere. Volte ao sistema e tente de novo.');
    await pedirToken({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: URL_ENTRAR, code_verifier: g.verif });
    return g.voltar && new URL(g.voltar).origin === location.origin ? g.voltar : new URL('../inicio.html', URL_ENTRAR).href;
  }
  let renovando = null;
  /** token de acesso válido, ou null se for preciso entrar de novo */
  async function acesso() {
    const t = lerTok(); if (!t) return null;
    if (t.access && Date.now() < t.exp) return t.access;
    if (!t.refresh) return null;
    renovando = renovando || pedirToken({ grant_type: 'refresh_token', refresh_token: t.refresh })
      .then((x) => x.access, (e) => { if (e.login) localStorage.removeItem(CH_TOK); else throw e; return null; }) // sem internet: não apaga o login
      .finally(() => { renovando = null; });
    return renovando;
  }
  function sair() { localStorage.removeItem(CH_TOK); raizP = null; }

  /* ---------- Microsoft Graph ---------- */
  async function api(metodo, caminho, corpo, tipo, vez = 1) {
    const a = await acesso();
    if (!a) throw erroDom('NotAllowedError', 'Entre na conta Microsoft para usar o OneDrive.');
    const r = await fetch(/^https?:/.test(caminho) ? caminho : GRAPH + caminho, {
      method: metodo, cache: 'no-store', body: corpo,
      headers: Object.assign({ Authorization: 'Bearer ' + a }, tipo ? { 'Content-Type': tipo } : {})
    });
    if (r.ok) return r;
    if (r.status === 404) throw erroDom('NotFoundError', 'Não encontrado no OneDrive');
    if (r.status === 401 && vez === 1) { const t = lerTok(); if (t) { t.exp = 0; localStorage.setItem(CH_TOK, JSON.stringify(t)); } return api(metodo, caminho, corpo, tipo, 2); }
    if ([429, 502, 503, 504].includes(r.status) && vez <= 3) {
      const s = Number(r.headers.get('Retry-After')) || vez * 2;
      await new Promise((ok) => setTimeout(ok, Math.min(s, 20) * 1000));
      return api(metodo, caminho, corpo, tipo, vez + 1);
    }
    let msg = ''; try { msg = (await r.json()).error.message; } catch {}
    const e = new Error(`O OneDrive respondeu ${r.status}${msg ? ': ' + msg : ''}`); e.status = r.status; throw e;
  }
  const SEL = '?$select=id,name,folder,file,size,lastModifiedDateTime';
  const TIPOS = { json: 'application/json', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', html: 'text/html', txt: 'text/plain', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const tipoPorNome = (n) => TIPOS[(n.split('.').pop() || '').toLowerCase()] || '';

  /* ---------- "pasta" e "arquivo" no mesmo formato dos do computador ---------- */
  class Pasta {
    constructor(id, name) { this.kind = 'directory'; this.name = name; this._id = id; this._nuvem = 1; }
    async queryPermission() { try { return (await acesso()) ? 'granted' : 'prompt'; } catch { return 'prompt'; } }
    async requestPermission() { if ((await this.queryPermission()) === 'granted') return 'granted'; return entrar(); }
    async _filho(nome) { return (await api('GET', `/me/drive/items/${this._id}:/${enc(nome)}${SEL}`)).json(); }
    async getDirectoryHandle(nome, o = {}) {
      try { const it = await this._filho(nome); if (!it.folder) throw erroDom('TypeMismatchError', `${nome} não é uma pasta`); return new Pasta(it.id, it.name); }
      catch (e) { if (e.name !== 'NotFoundError' || !o.create) throw e; }
      try {
        const it = await (await api('POST', `/me/drive/items/${this._id}/children`, JSON.stringify({ name: nome, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }), 'application/json')).json();
        return new Pasta(it.id, it.name);
      } catch (e) { if (e.status !== 409) throw e; const it = await this._filho(nome); return new Pasta(it.id, it.name); } // criada ao mesmo tempo por outro aparelho
    }
    async getFileHandle(nome, o = {}) {
      try { const it = await this._filho(nome); if (it.folder) throw erroDom('TypeMismatchError', `${nome} é uma pasta`); return new Arquivo(it.id, it.name); }
      catch (e) { if (e.name !== 'NotFoundError' || !o.create) throw e; }
      try { // como no computador: create cria o arquivo vazio na hora
        const it = await (await api('PUT', `/me/drive/items/${this._id}:/${enc(nome)}:/content?@microsoft.graph.conflictBehavior=fail`, new Blob([]), 'application/octet-stream')).json();
        return new Arquivo(it.id, it.name);
      } catch (e) { if (e.status !== 409) throw e; const it = await this._filho(nome); return new Arquivo(it.id, it.name); }
    }
    async removeEntry(nome) { const it = await this._filho(nome); await api('DELETE', `/me/drive/items/${it.id}`); }
    async *entries() {
      let url = `/me/drive/items/${this._id}/children?$select=id,name,folder,file&$top=999`;
      while (url) {
        const j = await (await api('GET', url)).json();
        for (const it of j.value || []) yield [it.name, it.folder ? new Pasta(it.id, it.name) : new Arquivo(it.id, it.name)];
        url = j['@odata.nextLink'];
      }
    }
    async *keys() { for await (const [k] of this.entries()) yield k; }
    async *values() { for await (const [, v] of this.entries()) yield v; }
    [Symbol.asyncIterator]() { return this.entries(); }
    async isSameEntry(o) { return !!o && o._id === this._id; }
  }
  class Arquivo {
    constructor(id, name) { this.kind = 'file'; this.name = name; this._id = id; this._nuvem = 1; }
    async queryPermission() { return Pasta.prototype.queryPermission.call(this); }
    async requestPermission() { return Pasta.prototype.requestPermission.call(this); }
    async getFile() {
      const it = await (await api('GET', `/me/drive/items/${this._id}`)).json();
      const u = it['@microsoft.graph.downloadUrl'];
      let r;
      if (u) { r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`Não consegui baixar ${this.name} do OneDrive (${r.status})`); }
      else r = await api('GET', `/me/drive/items/${this._id}/content`);
      const b = await r.blob();
      return new File([b], this.name, { type: tipoPorNome(this.name) || b.type, lastModified: Date.parse(it.lastModifiedDateTime) || Date.now() });
    }
    async createWritable() {
      const partes = [], arq = this;
      return {
        async write(d) {
          if (d && typeof d === 'object' && !(d instanceof Blob) && !(d instanceof ArrayBuffer) && !ArrayBuffer.isView(d) && 'type' in d) {
            if (d.type !== 'write' || d.position) throw erroDom('NotSupportedError', 'gravação parcial não é usada pelo sistema');
            d = d.data;
          }
          partes.push(d);
        },
        async truncate(n) { if (n === 0) partes.length = 0; else throw erroDom('NotSupportedError', 'truncate'); },
        async abort() { partes.length = 0; },
        async close() {
          const it = await (await api('PUT', `/me/drive/items/${arq._id}/content`, new Blob(partes), 'application/octet-stream')).json();
          arq._id = it.id;
        }
      };
    }
    async isSameEntry(o) { return !!o && o._id === this._id; }
  }
  /** pasta guardada no banco do navegador volta sem as funções: refaz a partir do id */
  function reviver(h) {
    if (!h || !h._nuvem || typeof h.getFileHandle === 'function' || typeof h.getFile === 'function') return h;
    return h.kind === 'file' ? new Arquivo(h._id, h.name) : new Pasta(h._id, h.name);
  }

  /* ---------- a pasta dos sistemas no OneDrive ---------- */
  let raizP = null;
  async function raiz() {
    if (!(await acesso())) return null;
    raizP = raizP || (async () => {
      const docs = await (await api('GET', '/me/drive/special/documents?$select=id,name')).json();
      let p = new Pasta(docs.id, docs.name);
      for (const parte of PASTA.split('/').filter(Boolean)) {
        try { p = await p.getDirectoryHandle(parte); }
        catch (e) { if (e.name === 'NotFoundError') throw new Error(`Não achei a pasta "${PASTA}" dentro de "${docs.name}" no OneDrive.`); throw e; }
      }
      return p;
    })().catch((e) => { raizP = null; throw e; });
    return raizP;
  }

  /* o sistema pede "escolher a pasta": aqui é entrar na conta e usar a pasta do OneDrive */
  window.showDirectoryPicker = async function () {
    if (!(await acesso())) return entrar();
    return raiz();
  };
  /* a pasta comum (capa/js/pasta-sistemas.js) passa a ser a do OneDrive */
  const PS = window.SCHIBELGS_PASTA;
  if (PS) {
    PS.obter = async () => { try { return await raiz(); } catch (e) { console.warn('OneDrive', e); return null; } };
    PS.guardar = async (h) => !!(h && h._nuvem);
    PS.escolher = () => window.showDirectoryPicker();
  }
  window.SCHIBELGS_NUVEM = { ativo: true, entrar, sair, receber, acesso, raiz, reviver, logado: () => !!lerTok(), Arquivo, Pasta }; // Arquivo: o Carmen's aplica nele a criptografia dos pacientes
})();
