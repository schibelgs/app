
    function getFieldValidationError(field, paciente) {
      if (!paciente) return '';
      const val = String(paciente[field] || '').trim();
      if (field === 'nome' && !val) return 'O nome do paciente é obrigatório.';
      if (field === 'cpf' && val && !validarCPF(val)) return 'CPF inválido (dígitos verificadores não conferem).';
      if (field === 'responsavel_cpf' && val && !validarCPF(val)) return 'CPF do responsável inválido.';
      if (field === 'email' && val && !validarEmail(val)) return 'Formato de e-mail inválido.';
      if (field === 'cep' && val && !validarCEP(val)) return 'CEP inválido. Use o formato 00000-000.';
      if (field === 'data_compra' && onlyDigits(val).length === 8 && !parseDataBR(val)) return 'Data inválida. Use dd/mm/aaaa.';
      if (field === 'validade_anvisa' && onlyDigits(val).length === 8 && !parseDataBR(val)) return 'Data inválida. Use dd/mm/aaaa.';
      if (field === 'posologia' && val && !(parseInt(val, 10) > 0)) return 'Informe uma dose maior que zero.';
      if (field === 'frascos' && val && !(parseInt(val, 10) > 0)) return 'Informe pelo menos 1 frasco.';
      if (field === 'crm_medico') {
        if (val && !validarCRM(val)) return 'CRM deve conter apenas números.';
        if (val && paciente.medico) {
          const mb = buscarMedicoPorCrm(val);
          if (mb && stripAccents(toUpperPT(paciente.medico)) !== stripAccents(mb.nome)) {
            return `CRM ${onlyDigits(val)} pertence a ${mb.nome} na base.`;
          }
        }
      }
      if (field === 'medico' && val && paciente.crm_medico) {
        const mb = buscarMedicoPorCrm(paciente.crm_medico);
        if (mb && stripAccents(toUpperPT(val)) !== stripAccents(mb.nome)) {
          return `Na base, este CRM pertence a ${mb.nome}.`;
        }
      }
      return '';
    }

    function atualizarValidacaoVisualCampos() {
      if (!state.isEditing || !state.draft) return;
      document.querySelectorAll('#detailPane [data-field]').forEach((el) => {
        const field = el.dataset.field;
        const err = getFieldValidationError(field, state.draft);
        el.classList.toggle('invalido', Boolean(err));
        const errEl = document.getElementById(`error_${field}`);
        if (errEl) errEl.textContent = err;
      });

      const banner = document.querySelector('#detailPane .validation-banner');
      if (banner) {
        const warnings = getValidationWarnings(state.draft, state.isNewRecord ? null : state.draft.id);
        if (warnings.length === 0) {
          banner.style.display = 'none';
        } else {
          banner.style.display = 'flex';
          const ul = banner.querySelector('ul');
          if (ul) ul.innerHTML = warnings.map(w => `<li>${escapeHTML(w)}</li>`).join('');
        }
      }
    }

    function getValidationWarnings(paciente, excludeId = null) {
      const warnings = [];
      if (!paciente.nome) warnings.push('O nome do paciente é obrigatório.');
      if (paciente.cpf && !validarCPF(paciente.cpf)) warnings.push(`CPF do paciente (${paciente.cpf}) possui dígitos verificadores inválidos.`);
      if (paciente.email && !validarEmail(paciente.email)) warnings.push(`Formato de e-mail inválido (${paciente.email}).`);
      if (paciente.cep && !validarCEP(paciente.cep)) warnings.push(`CEP inválido (${paciente.cep}). Use 00000-000.`);
      if (paciente.crm_medico && !validarCRM(paciente.crm_medico)) warnings.push(`CRM deve conter apenas números.`);
      if (paciente.data_compra && onlyDigits(paciente.data_compra).length === 8 && !parseDataBR(paciente.data_compra)) warnings.push(`Data da compra inválida (${paciente.data_compra}).`);
      if (paciente.validade_anvisa && !parseDataBR(paciente.validade_anvisa)) warnings.push(`Validade ANVISA inválida ou incompleta (${paciente.validade_anvisa}). Use dd/mm/aaaa.`);

      if (paciente.crm_medico && paciente.medico) {
        const mb = buscarMedicoPorCrm(paciente.crm_medico);
        if (mb && stripAccents(toUpperPT(paciente.medico)) !== stripAccents(mb.nome)) {
          warnings.push(`O CRM ${onlyDigits(paciente.crm_medico)} pertence a ${mb.nome} na base de médicos (informado: ${toUpperPT(paciente.medico)}).`);
        }
      }

      const cpfDig = onlyDigits(paciente.cpf);
      const nomeNorm = stripAccents(paciente.nome);
      for (const other of state.patients) {
        if (excludeId && other.id === excludeId) continue;
        if (cpfDig && onlyDigits(other.cpf) === cpfDig) warnings.push(`Possível duplicidade: já existe cadastro com o mesmo CPF (${other.nome}).`);
        else if (nomeNorm && stripAccents(other.nome) === nomeNorm) warnings.push(`Possível duplicidade: já existe paciente com o mesmo nome (${other.nome}).`);
      }
      return warnings;
    }

    async function consultarCEPNaInternet(cepStr) {
      const digits = onlyDigits(cepStr);
      if (digits.length !== 8) return null;
      try {
        const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
        if (res.ok) {
          const data = await res.json();
          if (data && !data.erro) return { logradouro: data.logradouro||'', bairro: data.bairro||'', localidade: data.localidade||'', uf: data.uf||'' };
          if (data && data.erro) return { naoEncontrado: true };
        }
      } catch (e) { console.warn('ViaCEP indisponível, tentando BrasilAPI…', e); }
      try {
        const res2 = await fetch(`https://brasilapi.com.br/api/cep/v1/${digits}`);
        if (res2.ok) {
          const data2 = await res2.json();
          if (data2 && data2.city) return { logradouro: data2.street||'', bairro: data2.neighborhood||'', localidade: data2.city||'', uf: data2.state||'' };
        } else if (res2.status === 404) return { naoEncontrado: true };
      } catch (e2) { console.warn('BrasilAPI indisponível:', e2); }
      return null;
    }

    /* ==========================================================
       TEORIA DAS CORES — HEX <-> HSL e geração de paleta
       ========================================================== */
    function hexToRgb(hex) {
      const clean = String(hex || '').replace('#', '').trim();
      if (clean.length !== 6 || !/^[0-9a-f]{6}$/i.test(clean)) return { r: 1, g: 151, b: 190 };
      return {
        r: parseInt(clean.slice(0,2), 16),
        g: parseInt(clean.slice(2,4), 16),
        b: parseInt(clean.slice(4,6), 16)
      };
    }
    function rgbToHex(r, g, b) {
      const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
    }
    function rgbToHsl({ r, g, b }) {
      r /= 255; g /= 255; b /= 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      let h = 0, s = 0;
      const l = (max + min) / 2;
      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r: h = ((g - b) / d + (g < b ? 6 : 0)); break;
          case g: h = ((b - r) / d + 2); break;
          case b: h = ((r - g) / d + 4); break;
        }
        h /= 6;
      }
      return { h: h * 360, s: s * 100, l: l * 100 };
    }
    function hslToRgb({ h, s, l }) {
      h = ((h % 360) + 360) % 360 / 360;
      s = Math.max(0, Math.min(100, s)) / 100;
      l = Math.max(0, Math.min(100, l)) / 100;
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
      };
      let r, g, b;
      if (s === 0) { r = g = b = l; }
      else {
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1/3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1/3);
      }
      return { r: r * 255, g: g * 255, b: b * 255 };
    }
    function hslToHex(hsl) {
      const { r, g, b } = hslToRgb(hsl);
      return rgbToHex(r, g, b);
    }
    function clampHue(h) { return ((h % 360) + 360) % 360; }

    function getLuminance(hex) {
      const { r, g, b } = hexToRgb(hex);
      const toLin = (c) => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    }
    function getBestTextColor(bgHex) { return getLuminance(bgHex) > 0.45 ? '#111827' : '#FFFFFF'; }

    /**
     * Gera 5 cores harmonicamente coerentes a partir da base.
     * Retorna { cor1, cor2, cor3, cor4, cor5 }.
     */
    function gerarPaleta(hexBase, esquema) {
      const base = hexToRgb(hexBase);
      const hsl = rgbToHsl(base);
      const H = hsl.h, S = hsl.s, L = hsl.l;

      // Ajustes de luminosidade/saturação para garantir tons suaves e escuros coerentes
      const sSuave = Math.max(20, Math.min(S, 65));   // para o tom 4 (fundo suave)
      const sEscuro = Math.max(30, Math.min(S, 85));  // para o tom 5 (texto escuro)
      const lSuave  = Math.min(94, Math.max(88, L + 30)); // bem claro
      const lEscuro = Math.max(18, Math.min(30, L - 30)); // bem escuro

      let h2, h3;
      switch (esquema) {
        case 'complementar':
          h2 = clampHue(H + 180);
          h3 = clampHue(H + 180);
          break;
        case 'triade':
          h2 = clampHue(H + 120);
          h3 = clampHue(H + 240);
          break;
        case 'tetrade':
          h2 = clampHue(H + 90);
          h3 = clampHue(H + 180);
          break;
        case 'monocromatica':
          h2 = H;
          h3 = H;
          break;
        case 'analogo':
        default:
          h2 = clampHue(H + 30);
          h3 = clampHue(H + 60);
          break;
      }

      // Tom 2 (acento secundário): mesma L/S da base, matiz rotacionada
      const cor2 = (esquema === 'monocromatica')
        ? hslToHex({ h: H, s: Math.max(15, S * 0.55), l: Math.min(80, Math.max(25, L - 12)) })
        : hslToHex({ h: h2, s: S, l: L });

      // Tom 3 (destaque): matiz seguinte, um pouco mais escuro para contraste
      const cor3 = (esquema === 'monocromatica')
        ? hslToHex({ h: H, s: S, l: Math.max(15, L - 22) })
        : hslToHex({ h: h3, s: Math.max(35, S * 0.9), l: Math.max(22, Math.min(45, L)) });

      return {
        cor1: rgbToHex(base.r, base.g, base.b),
        cor2,
        cor3,
        cor4: hslToHex({ h: H, s: sSuave, l: lSuave }),
        cor5: hslToHex({ h: H, s: sEscuro, l: lEscuro })
      };
    }

    /* Gera 9 cores de acento + 1 neutra, harmônicas com a cor base e o esquema.
       Usadas pelos botões coloridos, abas, gráficos e rankings. */
    function gerarAcentos(hexBase, esquema) {
      const { h: H, s: S, l: L } = rgbToHsl(hexToRgb(hexBase));
      const desloc = {
        analogo: [0, 35, 70, -35, -70, 105, -105, 140, 180],
        complementar: [0, 180, 30, 210, -30, 150, 60, 240, -60],
        triade: [0, 120, 240, 40, 160, 280, -40, 80, 200],
        tetrade: [0, 90, 180, 270, 45, 135, 225, 315, 20],
        monocromatica: [0, 0, 0, 0, 0, 0, 0, 0, 0]
      }[esquema] || [0, 35, 70, -35, -70, 105, -105, 140, 180];
      const varL = [0, 12, -12, 22, -20, 6, -6, 28, -26];
      const cinza = S < 12;
      const sat = cinza ? S : Math.max(55, Math.min(S, 85));
      const out = [];
      for (let i = 0; i < 9; i++) {
        const h = clampHue(H + desloc[i]);
        let l = Math.max(36, Math.min(L, 48));
        if (esquema === 'monocromatica') l = Math.max(24, Math.min(62, l + varL[i]));
        if (h >= 45 && h <= 75) l = Math.min(l, 40);      /* amarelos: escurece para ler bem */
        else if (h > 75 && h <= 160) l = Math.min(l, 38); /* verdes/limão: evita tom neon */
        out.push({
          forte: hslToHex({ h, s: sat, l }),
          bg: hslToHex({ h, s: Math.min(sat, 80), l: 96 }),
          bd: hslToHex({ h, s: Math.min(sat, 70), l: 86 })
        });
      }
      const neutro = { forte: hslToHex({ h: H, s: Math.min(S, 18), l: 38 }), bg: hslToHex({ h: H, s: Math.min(S, 20), l: 96 }), bd: hslToHex({ h: H, s: Math.min(S, 18), l: 85 }) };
      return { neutro, lista: out };
    }

    function aplicarPaletaNoDOM(paleta) {
      const root = document.documentElement.style;
      const ac = gerarAcentos(paleta.cor1, state.tema.esquema);
      [ac.neutro, ...ac.lista].forEach((c, i) => {
        root.setProperty(`--ac-${i}`, c.forte);
        root.setProperty(`--ac-${i}-bg`, c.bg);
        root.setProperty(`--ac-${i}-bd`, c.bd);
      });
      root.setProperty('--cor-1', paleta.cor1);
      root.setProperty('--cor-2', paleta.cor2);
      root.setProperty('--cor-3', paleta.cor3);
      root.setProperty('--cor-4', paleta.cor4);
      root.setProperty('--cor-5', paleta.cor5);
      root.setProperty('--cor-base', paleta.cor1);

      for (let i = 1; i <= 5; i++) {
        root.setProperty(`--texto-sobre-${i}`, getBestTextColor(paleta[`cor${i}`]));
      }

      // Atualiza swatches de prévia
      const preview = document.getElementById('paletaPreview');
      if (preview) {
        preview.innerHTML = `
          <div class="paleta-preview-swatch" style="background:${paleta.cor1};"></div>
          <div class="paleta-preview-swatch" style="background:${paleta.cor2};"></div>
          <div class="paleta-preview-swatch" style="background:${paleta.cor3};"></div>
          <div class="paleta-preview-swatch" style="background:${paleta.cor4};"></div>
          <div class="paleta-preview-swatch" style="background:${paleta.cor5};"></div>
        `;
      }

      const swatchBtn = document.getElementById('temaAtualSwatch');
      if (swatchBtn) swatchBtn.style.background = paleta.cor1;

      const label = document.getElementById('temaAtualLabel');
      if (label) label.textContent = state.tema.base.toUpperCase();
    }

    function salvarTema() {
      try { localStorage.setItem(STORAGE_KEYS.THEME, JSON.stringify(state.tema)); } catch {}
    }

    function carregarTema() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.THEME);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.base) {
          state.tema.base = /^#[0-9a-f]{6}$/i.test(parsed.base) ? parsed.base : '#0197BE';
          state.tema.esquema = ESQUEMA_NOMES[parsed.esquema] ? parsed.esquema : 'analogo';
        }
      } catch {}
    }

    function aplicarTemaCompleto() {
      const paleta = gerarPaleta(state.tema.base, state.tema.esquema);
      aplicarPaletaNoDOM(paleta);

      // Sincroniza inputs
      const colorInput = document.getElementById('colorInput');
      const hexInput = document.getElementById('hexInput');
      if (colorInput) colorInput.value = state.tema.base;
      if (hexInput) hexInput.value = state.tema.base.toUpperCase();

      // Marca esquema ativo
      document.querySelectorAll('.esquema-opcao').forEach((b) => {
        b.classList.toggle('ativo', b.dataset.esquema === state.tema.esquema);
      });

      // Marca preset ativo
      document.querySelectorAll('.preset-swatch').forEach((b) => {
        b.classList.toggle('ativo', b.dataset.cor.toUpperCase() === state.tema.base.toUpperCase());
      });

      salvarTema();
    }

    function toggleTemaPopover(forceState = null) {
      const pop = document.getElementById('temaPopover');
      const btn = document.getElementById('btnTemaMenu');
      const next = forceState !== null ? Boolean(forceState) : !pop.classList.contains('aberto');
      pop.classList.toggle('aberto', next);
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
    }

    /* ==========================================================
       INDEXEDDB — handle da pasta
       ========================================================== */
    function openHandleDB() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    /* Pasta do sistema (reorganização 06/12/2026): a pasta escolhida pode ser a pasta geral
       "20 - SISTEMA REPRESENTADAS"; os arquivos do Carmen's ficam na subpasta "carmens".
       pastaCarmens() devolve um "atalho" que lê e grava dentro dessa subpasta. A permissão
       continua sendo pedida na pasta escolhida, e no IndexedDB fica guardada a pasta escolhida. */
    function pastaCarmens(raiz) {
      if (!raiz || raiz.__raiz) return raiz;
      if (raiz.name === 'carmens') return raiz;
      let sub = null;
      const pasta = async () => {
        if (!sub) sub = raiz.getDirectoryHandle('carmens', { create: true }).catch((e) => { sub = null; throw e; });
        return sub;
      };
      return {
        __raiz: raiz, kind: 'directory', name: raiz.name + '/carmens',
        queryPermission: (o) => raiz.queryPermission(o),
        requestPermission: (o) => raiz.requestPermission(o),
        getFileHandle: async (n, o) => (await pasta()).getFileHandle(n, o),
        getDirectoryHandle: async (n, o) => (await pasta()).getDirectoryHandle(n, o),
        removeEntry: async (n, o) => (await pasta()).removeEntry(n, o),
        resolve: async (h) => (await pasta()).resolve(h),
        isSameEntry: async (h) => (await pasta()).isSameEntry(h && h.__raiz ? await pastaReal(h) : h),
        entries: async function* () { yield* (await pasta()).entries(); },
        values: async function* () { yield* (await pasta()).values(); },
        keys: async function* () { yield* (await pasta()).keys(); },
        [Symbol.asyncIterator]: async function* () { yield* (await pasta()).entries(); },
        __pasta: pasta
      };
    }
    const pastaReal = (h) => (h && h.__pasta ? h.__pasta() : h);
    async function saveDirHandleToIDB(handle) {
      if (handle && handle.__raiz) handle = handle.__raiz;
      try {
        const db = await openHandleDB();
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(handle, FOLDER_KEY);
      } catch (e) { console.warn(e); }
      // se for a pasta principal, os outros sistemas passam a usar esta pasta (capa/js/pasta-sistemas.js)
      try { if (window.SCHIBELGS_PASTA) await window.SCHIBELGS_PASTA.guardar(handle); } catch (e) { console.warn(e); }
    }
    async function loadDirHandleFromIDB() {
      try {
        const db = await openHandleDB();
        const propria = await new Promise((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(FOLDER_KEY);
          req.onsuccess = () => resolve(req.result ? pastaCarmens(window.SCHIBELGS_NUVEM ? window.SCHIBELGS_NUVEM.reviver(req.result) : req.result) : null) /* iPhone: pasta do OneDrive volta sem as funções */;
          req.onerror = () => resolve(null);
        });
        if (propria) return propria;
      } catch {}
      // sem pasta própria: usa a pasta dos sistemas escolhida uma vez (os arquivos ficam em "carmens/")
      try { const comum = window.SCHIBELGS_PASTA ? await window.SCHIBELGS_PASTA.obter() : null; return comum ? pastaCarmens(comum) : null; }
      catch { return null; }
    }
    async function verifyPermission(handle, mode = 'readwrite', promptUser = true) {
      if (!handle) return false;
      const opts = { mode };
      if ((await handle.queryPermission(opts)) === 'granted') return true;
      if (promptUser && (await handle.requestPermission(opts)) === 'granted') return true;
      return false;
    }

    /* ==========================================================
       PASTA LOCAL — leitura/escrita
       ========================================================== */
    function updateFolderUI(statusMessage = null) {
      const badge = document.getElementById('folderNameBadge');
      const notice = document.getElementById('folderNotice');
      const btnEscolher = document.getElementById('btnEscolherPasta');
      const btnLer = document.getElementById('btnRecarregarPasta');

      if (!('showDirectoryPicker' in window)) {
        badge.textContent = 'Navegador sem suporte à pasta direta';
        notice.textContent = 'Seu navegador usará a pasta Downloads padrão ao salvar/exportar.';
        btnEscolher.textContent = 'Escolher pasta (Chrome/Edge)';
        btnLer.style.display = 'none';
        return;
      }

      if (state.dirHandle) {
        badge.textContent = state.dirHandle.name;
        btnEscolher.textContent = 'Alterar pasta';
        btnLer.style.display = 'inline-flex';
        notice.textContent = statusMessage || 'Salvamento automático ativado.';
        notice.style.background = 'var(--ok-bg)';
        notice.style.borderColor = 'var(--ok-borda)';
        notice.style.color = 'var(--ok-texto)';
      } else {
        badge.textContent = 'Nenhuma pasta selecionada';
        btnEscolher.textContent = 'Escolher pasta';
        btnLer.style.display = 'none';
        notice.textContent = statusMessage || 'Defina uma pasta local para gravar carmens_pacientes.json.';
        notice.style.background = 'var(--alerta-bg)';
        notice.style.borderColor = 'var(--alerta-borda)';
        notice.style.color = 'var(--alerta-texto)';
      }
    }

    async function escolherPastaLocal() {
      if (!('showDirectoryPicker' in window)) {
        showToast('Este navegador não permite escolher pasta. Use Chrome ou Edge no desktop.');
        return;
      }
      try {
        const handle = pastaCarmens(await window.showDirectoryPicker({ mode: 'readwrite' }));
        state.dirHandle = handle;
        state.pastasOk = new Set();
        await saveDirHandleToIDB(handle);
        updateFolderUI();
        await juntarMedicosDaPasta(handle);
        const existing = await readPatientsFromFolder(handle, false);
        if (existing && Array.isArray(existing)) {
          if (JSON.stringify(state.patients) !== JSON.stringify(existing)) {
            if (state.isEditing) { showToast('Pasta selecionada. Termine o cadastro/edição (Salvar ou Cancelar) e escolha a pasta de novo para sincronizar os dados.'); return; }
            abrirModalConflitoPasta(existing);
            return;
          }
        }
        await writePatientsToFolder(true);
      } catch (err) {
        if (err && err.name !== 'AbortError') updateFolderUI('Não foi possível acessar a pasta selecionada.');
      }
    }

    async function readPatientsFromFolder(handle, promptPerm = true) {
      try {
        const ok = await verifyPermission(handle, 'readwrite', promptPerm);
        if (!ok) return null;
        await migrarNomesAntigos(handle);
        const fh = await abrirArquivoDados(handle, ARQ.PACIENTES);
        const file = await fh.getFile();
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : (parsed.pacientes || []);
        const norm = list.map((item, idx) => normalizePatientRecord(item, `pac_${idx+1}`));
        garantirCodigos(norm);
        return norm;
      } catch { return null; }
    }

    async function writePatientsToFolder(createBackup = true) {
      if (!state.dirHandle) return false;
      try {
        const ok = await verifyPermission(state.dirHandle, 'readwrite', true);
        if (!ok) { updateFolderUI('Permissão negada para gravar.'); return false; }
        await migrarNomesAntigos(state.dirHandle);

        const payload = JSON.stringify(state.patients, null, 2);
        const fh = await state.dirHandle.getFileHandle(ARQ.PACIENTES, { create: true });
        const w = await fh.createWritable();
        await w.write(payload);
        await w.close();
        await writeMedicosToFolder();
        await garantirPastasDocsTodos();

        if (createBackup) {
          const dir = await state.dirHandle.getDirectoryHandle('backups', { create: true });
          const now = new Date();
          const pad = (n) => String(n).padStart(2,'0');
          const stamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}h${pad(now.getMinutes())}`;
          const bh = await dir.getFileHandle(`carmens_pacientes_${stamp}.json`, { create: true });
          const bw = await bh.createWritable();
          await bw.write(payload);
          await bw.close();

          await limparBackupsAntigos(dir);
        }

        const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        state.lastSavedTime = hora;
        updateStatusSaved(`Salvo às ${hora}`);
        updateFolderUI(`Última gravação em ${state.dirHandle.name} às ${hora}`);
        return true;
      } catch (err) {
        console.error(err);
        updateFolderUI('Erro ao gravar na pasta.');
        return false;
      }
    }

    /* Retenção de backups: os 20 mais recentes + o último de cada dia dos últimos 30 dias */
    const BACKUP_MANTER_RECENTES = 20;
    const BACKUP_DIAS_DIARIOS = 30;
    function backupsParaApagar(nomes, hoje = new Date()) {
      const re = /^(?:carmens_)?pacientes_(\d{4})-(\d{2})-(\d{2})_(\d{2})h(\d{2})\.json$/;
      const carimbo = (n) => n.match(re).slice(1).join('');
      const validos = nomes.filter(n => re.test(n)).sort((a, b) => carimbo(b).localeCompare(carimbo(a)) || b.localeCompare(a)); // mais recente primeiro
      const manter = new Set(validos.slice(0, BACKUP_MANTER_RECENTES));
      const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - (BACKUP_DIAS_DIARIOS - 1));
      const diasVistos = new Set();
      for (const n of validos) {
        const [, a, m, d] = n.match(re);
        const dia = `${a}-${m}-${d}`;
        if (diasVistos.has(dia)) continue;
        diasVistos.add(dia);
        if (new Date(+a, +m - 1, +d) >= inicio) manter.add(n); // primeiro da lista = último backup do dia
      }
      return validos.filter(n => !manter.has(n));
    }
    async function limparBackupsAntigos(dir) {
      const nomes = [];
      for await (const [name, entry] of dir.entries()) if (entry.kind === 'file') nomes.push(name);
      for (const n of backupsParaApagar(nomes)) { try { await dir.removeEntry(n); } catch {} }
    }

    function safeSetLocalStorage(key, value) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (err) {
        console.warn(`Falha ao salvar ${key} no localStorage:`, err);
        return false;
      }
    }

    function persistToBrowser() {
      state.history = state.history.slice(0, 200);
      state.undoStack = state.undoStack.slice(0, 8);

      const okPatients = safeSetLocalStorage(STORAGE_KEYS.PATIENTS, JSON.stringify(state.patients));
      if (okPatients) safeSetLocalStorage(CHAVE_SALVO_NAVEGADOR_EM, new Date().toISOString());
      safeSetLocalStorage(STORAGE_KEYS.MEDICOS, JSON.stringify({ meta: state.medicosMeta, lista: state.medicos }));
      safeSetLocalStorage(STORAGE_KEYS.HISTORY, JSON.stringify(state.history));

      if (!safeSetLocalStorage(STORAGE_KEYS.UNDO, JSON.stringify(state.undoStack))) {
        while (state.undoStack.length > 1) {
          state.undoStack.pop();
          if (safeSetLocalStorage(STORAGE_KEYS.UNDO, JSON.stringify(state.undoStack))) break;
        }
        if (state.undoStack.length === 1 && !safeSetLocalStorage(STORAGE_KEYS.UNDO, JSON.stringify(state.undoStack))) {
          state.undoStack = [];
          try { localStorage.removeItem(STORAGE_KEYS.UNDO); } catch {}
        }
      }

      if (!okPatients) {
        showToast('Aviso: limite de armazenamento do navegador atingido. Selecione uma pasta local para salvar os arquivos.');
      }

      const btn = document.getElementById('btnDesfazer');
      if (btn) btn.disabled = state.undoStack.length === 0;
    }

    function pushUndoSnapshot(label, opts = {}) {
      const snap = {
        timestamp: new Date().toLocaleString('pt-BR'),
        label
      };
      if (opts.patientDelta) {
        snap.type = 'patient_delta';
        snap.patientDelta = JSON.parse(JSON.stringify(opts.patientDelta));
      } else {
        snap.type = 'full';
        snap.patients = JSON.parse(JSON.stringify(state.patients));
        if (opts.includeMedicos) {
          snap.medicos = JSON.parse(JSON.stringify(state.medicos));
          snap.medicosMeta = JSON.parse(JSON.stringify(state.medicosMeta || {}));
        }
      }
      state.undoStack.unshift(snap);
      if (state.undoStack.length > 8) state.undoStack.pop();
    }
    function addHistoryEntries(entries) {
      const now = new Date().toLocaleString('pt-BR');
      for (const e of entries) state.history.unshift({ dataHora: now, ...e });
      if (state.history.length > 300) state.history.length = 300;
    }
    function updateStatusSaved(custom = null) {
      const pill = document.getElementById('statusPill');
      const txt = document.getElementById('statusText');
      pill.classList.remove('pendente');
      document.body.classList.remove('tem-pendencia');
      if (custom) state.lastSavedText = custom;
      else state.lastSavedText = `Tudo salvo (${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})})`;
      txt.textContent = state.lastSavedText;
    }
    function updateStatusUnsaved() {
      const pill = document.getElementById('statusPill');
      const txt = document.getElementById('statusText');
      pill.classList.add('pendente');
      document.body.classList.add('tem-pendencia');
      txt.textContent = 'Alterações não salvas';
    }

    /* ==========================================================
       FILTRO / LISTA / RESUMO
       ========================================================== */
    /* Busca: sem acento, sem pontuação, palavras em qualquer ordem (todas precisam aparecer).
       Procura em todos os dados do cadastro, menos as senhas. */
    const CAMPOS_BUSCA = ['codigo','nome','nascimento','identidade','cpf','responsavel_nome','responsavel_cpf','responsavel_rg','rua','numero','complemento','bairro','cidade','estado','cep','celular','email','produto','medico','crm_medico','validade_anvisa','data_compra'];
    const normBusca = (s) => stripAccents(s).replace(/[^A-Z0-9]+/g, ' ').trim();
    /* erro de digitação: só quando NENHUM paciente combina exatamente, procura os nomes parecidos */
    const CAMPOS_PARECIDOS = ['nome','responsavel_nome','cidade','bairro','produto','medico'];
    let _aprox = { q: null, lista: null, n: -1, v: false };
    function buscaAprox() {
      const q = state.searchQuery || '';
      if (_aprox.q === q && _aprox.lista === state.patients && _aprox.n === state.patients.length) return _aprox.v;
      _aprox = { q, lista: state.patients, n: state.patients.length, v: false }; // false durante a conferência exata
      const termos = termosBusca(), qDigits = onlyDigits(q);
      _aprox.v = /[A-Z]/.test(normBusca(q)) && !state.patients.some(p => pacienteCombina(p, termos, qDigits));
      return _aprox.v;
    }
    function pacienteCombina(p, termos, qDigits) {
      if (!termos.length) return true;
      const text = ' ' + normBusca(CAMPOS_BUSCA.map(k => p[k] == null ? '' : p[k]).join(' | ')) + ' ';
      if (termos.every(t => text.includes(t))) return true;
      if (buscaAprox()) return BUSCA.bate(CAMPOS_PARECIDOS.map(k => p[k] || '').join(' | '), state.searchQuery, true);
      if (qDigits.length >= 2 && !/[A-Z]/.test(normBusca(state.searchQuery))) {
        const digits = onlyDigits([p.cpf,p.identidade,p.responsavel_cpf,p.responsavel_rg,p.cep,p.celular].join(' '));
        if (digits.includes(qDigits)) return true;
      }
      return false;
    }
    function termosBusca() { const q = normBusca(state.searchQuery || ''); return q ? q.split(' ') : []; }
    /* pacientes que combinam com a busca mas estão escondidos pelo filtro do resumo */
    function pacientesForaDoFiltro() {
      const termos = termosBusca();
      if (!termos.length || !state.activeFilter || state.activeFilter === 'todos') return 0;
      const dentro = new Set(getFilteredPatients().map(p => p.id));
      const qDigits = onlyDigits(state.searchQuery);
      return state.patients.filter(p => !dentro.has(p.id) && pacienteCombina(p, termos, qDigits)).length;
    }
    function getFilteredPatients() {
      const termos = termosBusca();
      const qDigits = onlyDigits(state.searchQuery);
      return state.patients
        .filter((p) => {
          if (state.activeFilter === 'com_responsavel' && !p.responsavel_nome) return false;
          if (state.activeFilter === 'sem_cpf' && p.cpf) return false;
          if (state.activeFilter === 'sem_celular' && p.celular) return false;
          if (state.activeFilter === 'sem_email' && p.email) return false;
          if (state.activeFilter === 'sem_medico' && (p.medico || p.crm_medico)) return false;
          if (state.activeFilter === 'recompra') { const sr = statusRecompra(p); if (!sr || !sr.alerta) return false; }
          if (state.activeFilter === 'anvisa_alerta') {
            const sa = statusAnvisa(p);
            if (!state.anvisaAno) { if (!sa || !sa.alerta) return false; }
            else if (state.anvisaAno === 'sem') { if (sa) return false; }
            else if (!sa || String(sa.validade.getFullYear()) !== state.anvisaAno) return false;
          }
          return pacienteCombina(p, termos, qDigits);
        })
        .sort((a,b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
    }

    function renderSummaryStats() {
      document.getElementById('statTotal').textContent = state.patients.length;
      document.getElementById('statResp').textContent = state.patients.filter(p => p.responsavel_nome).length;
      document.getElementById('statSemCpf').textContent = state.patients.filter(p => !p.cpf).length;
      document.getElementById('statSemCel').textContent = state.patients.filter(p => !p.celular).length;
      document.getElementById('statSemEmail').textContent = state.patients.filter(p => !p.email).length;
      document.getElementById('statSemMedico').textContent = state.patients.filter(p => !p.medico && !p.crm_medico).length;
      document.getElementById('statRecompra').textContent = state.patients.filter(p => { const sr = statusRecompra(p); return sr && sr.alerta; }).length;
      document.getElementById('statAnvisa').textContent = state.patients.filter(p => { const sa = statusAnvisa(p); return sa && sa.alerta; }).length;
      document.getElementById('footerStats').textContent = `${state.patients.length} pacientes na base local` + (state.medicos.length ? ` · ${state.medicos.length} médicos` : '');
    }

    /* Barra de anos do filtro ANVISA: Vencidas/a vencer · 2025 · 2026 · 2027 … · Sem validade */
    function renderAnvisaAnos() {
      const bar = document.getElementById('anvisaAnosBar');
      if (!bar) return;
      const ativo = state.activeFilter === 'anvisa_alerta';
      bar.hidden = !ativo;
      if (!ativo) return;
      const anoAtual = new Date().getFullYear();
      const porAno = new Map();
      let alerta = 0, sem = 0;
      for (const p of state.patients) {
        const sa = statusAnvisa(p);
        if (!sa) { sem++; continue; }
        if (sa.alerta) alerta++;
        const a = sa.validade.getFullYear();
        porAno.set(a, (porAno.get(a) || 0) + 1);
      }
      if (state.anvisaAno && state.anvisaAno !== 'sem' && !porAno.has(Number(state.anvisaAno))) state.anvisaAno = null;
      const chip = (valor, rotulo, n, cls, titulo) => `<button type="button" class="anvisa-ano ${cls} ${String(state.anvisaAno || '') === valor ? 'ativo' : ''}" data-anvisa-ano="${valor}" title="${titulo}">${rotulo} <b>${n}</b></button>`;
      bar.innerHTML = `<span class="anvisa-anos-rot">Validade ANVISA:</span>`
        + chip('', '⚠️ Vencidas / a vencer', alerta, 'alerta', `Vencidas ou vencendo em até ${DIAS_AVISO_ANVISA} dias`)
        + [...porAno.keys()].sort((a, b) => a - b).map(a => chip(String(a), `📅 ${a}`, porAno.get(a),
            a < anoAtual ? 'passado' : a === anoAtual ? 'atual' : 'futuro',
            a < anoAtual ? `Validade em ${a} (já venceu)` : a === anoAtual ? `Validade neste ano (${a})` : `Validade em ${a}`)).join('')
        + (sem ? chip('sem', '— Sem validade', sem, 'sem', 'Validade ANVISA não preenchida ou inválida') : '');
    }

    function renderPatientList() {
      renderAnvisaAnos();
      const listEl = document.getElementById('patientList');
      const filtered = getFilteredPatients();
      document.getElementById('searchCounter').textContent = `${filtered.length} de ${state.patients.length} pacientes`;
      const fora = pacientesForaDoFiltro();
      const avisoAprox = filtered.length && termosBusca().length && buscaAprox() ? '<div class="busca-aprox" style="margin:8px">Não achei exatamente o que você digitou. Estes são os mais parecidos.</div>' : '';
      const avisoFora = avisoAprox + (fora ? `<div class="busca-fora-filtro">🔎 Mais <b>${fora}</b> paciente(s) com "${escapeHTML(state.searchQuery.trim())}" fora do filtro <b>${escapeHTML(document.getElementById('filtroAtivoTag')?.textContent || '')}</b>. <button type="button" data-busca-todos>Buscar em todos</button></div>` : '');

      if (!filtered.length) {
        listEl.innerHTML = avisoFora + `<div style="padding:20px; text-align:center; color:var(--texto-secundario); font-size:13px;">Nenhum paciente encontrado${fora ? ' neste filtro' : ''}.</div>`;
        return;
      }

      const frag = document.createDocumentFragment();
      if (avisoFora) { const d = document.createElement('div'); d.innerHTML = avisoFora; frag.appendChild(d.firstElementChild); }
      for (const p of filtered) {
        const item = document.createElement('div');
        item.className = 'patient-item' + (p.id === state.selectedId ? ' selecionado' : '');
        item.setAttribute('role', 'option');
        item.setAttribute('tabindex', '0');
        item.setAttribute('aria-selected', p.id === state.selectedId ? 'true' : 'false');
        const missing = [];
        if (!p.cpf) missing.push('SEM CPF');
        if (!p.celular) missing.push('SEM CEL');
        const srLista = statusRecompra(p);
        const saLista = statusAnvisa(p);
        item.innerHTML = `
          <div class="patient-item-nome">${escapeHTML(p.nome || '(SEM NOME)')}</div>
          <div class="patient-item-meta">
            <span>${escapeHTML(p.cpf || '—')}</span>
            <span>${escapeHTML(p.celular || '—')}</span>
            ${(() => { if (typeof comprasNoAno !== 'function') return ''; const a = new Date().getFullYear(), n = comprasNoAno(p, a); return n ? `<span class="badge-compras-ano" title="Compras em ${a}">🧾 ${n} em ${a}</span>` : ''; })()}
          </div>
          ${(missing.length || (srLista && srLista.alerta) || (saLista && saLista.alerta)) ? `<div>${missing.length ? `<span class="badge-incompleto">${missing.join(' · ')}</span>` : ''} ${srLista && srLista.alerta ? `<span class="badge-recompra">RECOMPRA</span>` : ''} ${saLista && saLista.alerta ? `<span class="badge-recompra ${saLista.vencida ? 'badge-anvisa-vencida' : 'badge-anvisa-avencer'}">${saLista.vencida ? 'ANVISA VENCIDA' : 'ANVISA A VENCER'}</span>` : ''}</div>` : ''}
        `;
        item.addEventListener('click', () => handleSelectPatient(p.id));
        item.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSelectPatient(p.id); }
        });
        frag.appendChild(item);
      }
      listEl.innerHTML = '';
      listEl.appendChild(frag);
    }

    function getSelectedPatient() { return state.patients.find(p => p.id === state.selectedId) || null; }
    function getUniqueDoctors() {
      const set = new Set();
      for (const m of state.medicos) if (m.nome) set.add(m.nome);
      for (const p of state.patients) if (p.medico) set.add(p.medico);
      return Array.from(set).sort((a,b) => a.localeCompare(b, 'pt-BR'));
    }

    function renderAcoesTopo() {
      document.body.classList.toggle('modo-edicao', Boolean(state.isEditing));
      const box = document.getElementById('acoesFichaTop');
      if (!box) return;
      const atual = state.isEditing ? state.draft : getSelectedPatient();
      if (!atual) { box.innerHTML = ''; ampliarBotoesAcoes(); return; }
      box.innerHTML = state.isEditing
        ? `<button type="button" id="btnConfirmarSalvarFicha" class="btn-destaque btn-mini">💾 Salvar</button>
           <button type="button" id="btnCancelarEdicaoFicha" class="btn-secundario btn-mini">Cancelar</button>`
        : `<button type="button" id="btnEditarFicha" class="btn-primario btn-mini">Editar</button>
           <button type="button" id="btnExcluirFicha" class="btn-perigo btn-mini">Excluir</button>`;
      ampliarBotoesAcoes();
    }

    /* Alarga em 50% (só no comprimento) os botões Novo paciente / Editar / Excluir / Salvar / Cancelar */
    function ampliarBotoesAcoes() {
      const btns = [document.getElementById('btnNovoPaciente'), ...document.querySelectorAll('#acoesFichaTop button')];
      btns.forEach((b) => {
        if (!b) return;
        b.style.minWidth = '';
        b.style.justifyContent = 'center';
        const w = b.getBoundingClientRect().width;
        if (w > 0) b.style.minWidth = Math.round(w * 1.5) + 'px';
      });
    }

    /* ==========================================================
       RENDER — FICHA
       ========================================================== */
    function renderDetailPane() {
      const pane = document.getElementById('detailPane');
      const current = state.isEditing ? state.draft : getSelectedPatient();
      renderAcoesTopo();

      if (!current) {
        pane.innerHTML = `
          <div class="detail-header" style="justify-content:center; padding:48px 24px; text-align:center;">
            <div>
              <h2 style="margin:0 0 6px; font-size:17px; font-weight:600; color:var(--texto-principal);">Nenhum paciente selecionado</h2>
              <p style="margin:0 0 16px; color:var(--texto-secundario); font-size:13px;">Importe sua planilha, restaure um backup ou cadastre um novo paciente.</p>
              <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
                <button type="button" class="btn-primario" onclick="iniciarNovoPaciente()">Novo paciente</button>
                <button type="button" class="btn-secundario" onclick="abrirModalImportar()">Importar</button>
              </div>
            </div>
          </div>
        `;
        return;
      }

      const warnings = getValidationWarnings(current, state.isNewRecord ? null : current.id);
      const idade = calcularIdade(current.nascimento);
      const nomeExibido = state.isNewRecord ? 'NOVO PACIENTE' : (current.nome || 'PACIENTE SEM NOME');
      const medicosList = getUniqueDoctors();
      const celDigits = onlyDigits(current.celular);
      const waLink = celDigits.length >= 10 ? `https://wa.me/55${celDigits}` : null;
      const medicoInfoHTML = montarMedicoInfoHTML(current);
      const reposicao = textosReposicao(current);
      const anvisa = textoAnvisa(current);
      const temResp = Boolean(current.responsavel_nome || current.responsavel_cpf || current.responsavel_rg);
      state.ultimoTemResp = temResp;
      const btnsResp = `<span id="btnsRespSlot">${btnsRespHTML(current)}</span>`;
      const btnComprovante = !state.isEditing ? `<span class="btn-doc-grupo">${docBtnHTML('COMPROVANTE_RESIDENCIA', current)}</span>` : '';

      pane.innerHTML = `
        <div class="detail-header detail-header-linha">
          <div class="detail-title-group">
            <h2 class="detail-patient-name" title="${escapeHTML(nomeExibido)}">${escapeHTML(nomeExibido)}</h2>
          </div>
          <div class="detail-meta">
            ${reposicao.alerta ? `<span class="badge-recompra">RECOMPRA</span>` : ''}
            <span id="badgeAnvisaHeader" class="badge-recompra ${anvisa.vencida ? 'badge-anvisa-vencida' : 'badge-anvisa-avencer'}" style="${anvisa.alerta ? '' : 'display:none;'}">${anvisa.vencida ? 'ANVISA VENCIDA' : 'ANVISA A VENCER'}</span>
            ${current.responsavel_nome ? `<span class="badge-incompleto">RESPONSÁVEL</span>` : ''}
            <span class="id-chip">${escapeHTML(formatCodigo(current.codigo))}</span>
            <span id="idadeHeaderChip" class="idade-chip" ${idade === null ? 'hidden' : ''}>${idade !== null ? `${idade} ${idade === 1 ? 'ano' : 'anos'}` : ''}</span>
          </div>
        </div>

        ${warnings.length ? `
          <div class="validation-banner" role="alert">
            <strong>Atenção:</strong>
            <ul>${warnings.map(w => `<li>${escapeHTML(w)}</li>`).join('')}</ul>
          </div>
        ` : ''}

        <datalist id="medicosDatalist">
          ${medicosList.map(m => `<option value="${escapeHTML(m)}"></option>`).join('')}
        </datalist>
        <datalist id="crmDatalist">
          ${state.medicos.map(m => `<option value="${escapeHTML(m.crm)}" label="${escapeHTML(m.nome)}"></option>`).join('')}
        </datalist>

        <div class="ficha-grid">
          <article class="ficha-section full-width">
            <h3 class="section-title">1. Dados pessoais</h3>
            <div class="fields-row linha-nome-nascimento">
              ${renderFieldHTML('nome', 'Nome completo *', current.nome, { upper: true, placeholder: 'DIGITE O NOME COMPLETO' })}
              <div class="field-group">
                <label class="field-label" for="${state.isEditing ? 'input_nascimento' : ''}"><span>Nascimento (dd/mm/aaaa)</span></label>
                <div class="nasc-linear-row">
                  ${state.isEditing ? `
                    <input type="text" id="input_nascimento" data-field="nascimento" class="field-input upper ${getFieldValidationError('nascimento', current) ? 'invalido' : ''}" value="${escapeHTML(current.nascimento || '')}" placeholder="DD/MM/AAAA" autocomplete="off" />
                  ` : `
                    <div class="field-control-wrap" style="flex:1;">
                      <div class="field-value-box ${!current.nascimento ? 'vazio' : ''}">${escapeHTML(current.nascimento || 'não informado')}</div>
                      ${current.nascimento ? `<button type="button" class="btn-icon" data-copy-field="nascimento" title="Copiar">📋</button>` : ''}
                    </div>
                  `}
                  <div id="idadeLinearDisplay" class="idade-linear-box">${idade !== null ? `${idade} ${idade === 1 ? 'ano' : 'anos'}` : '— anos'}</div>
                </div>
                ${state.isEditing ? `<div id="error_nascimento" class="field-error-msg">${escapeHTML(getFieldValidationError('nascimento', current))}</div>` : ''}
              </div>
            </div>
            <div class="fields-row linha-cpf-rg">
              ${renderFieldHTML('cpf', 'CPF do paciente', current.cpf, { upper: true, placeholder: '000.000.000-00' })}
              ${renderFieldHTML('identidade', 'Identidade (RG)', current.identidade, { upper: true, placeholder: 'NÚMERO DO RG', docTipo: 'RG' })}
            </div>
            <div class="fields-row">
              ${renderFieldHTML('validade_anvisa', 'Validade ANVISA', current.validade_anvisa, { placeholder: 'DD/MM/AAAA', maxLength: 10, docTipo: 'ANVISA', docSempre: true })}
              ${renderAnvisaBoxHTML(current)}
            </div>
          </article>

          <article class="ficha-section full-width">
            <h3 class="section-title"><span>2. Responsável</span>${btnsResp}</h3>
            <div class="fields-row linha-resp">
              ${renderFieldHTML('responsavel_nome', 'Nome do responsável', current.responsavel_nome, { upper: true, placeholder: 'NOME DO RESPONSÁVEL' })}
              ${renderFieldHTML('responsavel_cpf', 'CPF do responsável', current.responsavel_cpf, { upper: true, placeholder: '000.000.000-00' })}
              ${renderFieldHTML('responsavel_rg', 'RG do responsável', current.responsavel_rg, { upper: true, placeholder: 'RG DO RESPONSÁVEL' })}
            </div>
          </article>

          <article class="ficha-section full-width">
            <h3 class="section-title"><span>3. Contato e endereço</span>${btnComprovante}</h3>
            <div class="fields-row">
              ${renderFieldHTML('celular', 'Celular', current.celular, { upper: true, placeholder: '(00) 00000-0000', whatsappUrl: waLink, msgWhats: true })}
              ${renderFieldHTML('email', 'E-mail', current.email, { upper: true, placeholder: 'EXEMPLO@DOMINIO.COM' })}
            </div>
            <div class="fields-row cols-3">
              ${renderFieldHTML('cep', 'CEP', current.cep, { upper: true, placeholder: '00000-000' })}
              ${renderFieldHTML('cidade', 'Cidade', current.cidade, { upper: true, placeholder: 'NOME DA CIDADE' })}
              ${renderFieldHTML('estado', 'Estado (UF)', current.estado, { upper: true, placeholder: 'EX.: BA', maxLength: 2 })}
            </div>
            <div class="fields-row cols-3">
              ${renderFieldHTML('rua', 'Rua / Logradouro', current.rua, { upper: true, placeholder: 'RUA, AVENIDA...' })}
              ${renderFieldHTML('bairro', 'Bairro', current.bairro, { upper: true, placeholder: 'NOME DO BAIRRO' })}
              ${renderFieldHTML('numero', 'Número', current.numero, { upper: true, placeholder: 'EX.: 120 ou S/N' })}
            </div>
            <div class="fields-row cols-1">${renderFieldHTML('complemento', 'Complemento', current.complemento, { upper: true, placeholder: 'APTO, BLOCO, CASA...' })}</div>
          </article>

          <div class="ficha-linha-45">
          <article class="ficha-section">
            <h3 class="section-title">
              <span>4. Acessos (portais)</span>
              <span style="font-size:10.5px; font-weight:500; color:var(--texto-vazio); text-transform:none;">Case-sensitive</span>
            </h3>
            <div class="fields-row">
              ${renderSecretFieldHTML('senha_gov', 'Senha Gov', current.senha_gov)}
              ${renderSecretFieldHTML('senha_carmens', 'Senha Carmens', current.senha_carmens)}
            </div>
          </article>

          <article class="ficha-section">
            <h3 class="section-title">
              <span>5. Atendimento</span>
              <span class="btn-doc-grupo">
                <button type="button" class="btn-secundario btn-mini" data-acao="novo-medico" title="Cadastrar um médico na base, sem planilha" style="font-weight:500;">+ Novo médico</button>
                <button type="button" class="btn-secundario btn-mini" data-acao="sync-medicos" title="Enviar a planilha de médicos e sincronizar a base" style="font-weight:500;">Sincronizar médicos</button>
              </span>
            </h3>
            <div class="fields-row cols-3">
              ${renderFieldHTML('crm_medico', 'CRM do médico', current.crm_medico, { placeholder: 'DIGITE O CRM OU O NOME', maxLength: 15 })}
              ${renderFieldHTML('medico', 'Médico', current.medico, { upper: true, placeholder: 'DIGITE O NOME OU O CRM' })}
              ${renderProdutoSelectHTML(current.produto)}
            </div>
            <div id="medicoInfo" class="medico-info" ${medicoInfoHTML ? '' : 'hidden'}>${medicoInfoHTML}</div>
            <div class="fields-row cols-3">
              ${renderFieldHTML('frascos', 'Qtd. de frascos', current.frascos, { placeholder: '1', maxLength: 3 })}
              ${renderFieldHTML('posologia', `Posologia (${unidadeProduto(current.produto)} por tomada)`, current.posologia, { placeholder: 'EX.: 10', maxLength: 3 })}
              ${renderTomadasSelectHTML(current.tomadas)}
            </div>
            <div class="fields-row cols-3">
              ${renderFieldHTML('data_compra', 'Data da compra', current.data_compra, { placeholder: 'DD/MM/AAAA', maxLength: 10 })}
              ${renderCalcBoxHTML('Duração (meses)', 'calc_duracao', reposicao.duracao, false)}
              ${renderCalcBoxHTML('Término previsto', 'calc_termino', reposicao.termino, false)}
            </div>
            <div class="fields-row cols-1">
              ${renderCalcBoxHTML('Recompra', 'calc_situacao', reposicao.situacao, reposicao.alerta)}
            </div>
          </article>
          </div>

          ${typeof renderHistoricoComprasHTML === 'function' ? renderHistoricoComprasHTML(current) : ''}

          ${renderDocumentosSecaoHTML(current)}
        </div>
      `;

      bindDetailEvents();
    }

    function renderProdutoSelectHTML(value) {
      const val = String(value || '').trim();
      const matched = CATALOGO_PRODUTOS.find(item => stripAccents(item) === stripAccents(val));
      const displayText = matched || val || 'Selecione um produto…';
      const isPlaceholder = !val;

      if (state.isEditing) {
        const optionsHTML = [
          `<div class="product-search-wrap"><input type="text" id="produtoSearchInput" class="product-search-input" placeholder="Filtrar produto…" autocomplete="off" aria-label="Filtrar produto" /></div>`,
          `<button type="button" class="product-option-btn limpar-opcao" data-produto-opcao="">— Limpar produto —</button>`,
          ...CATALOGO_PRODUTOS.map((prod) => {
            const isSel = matched ? prod === matched : stripAccents(prod) === stripAccents(val);
            return `<button type="button" class="product-option-btn ${isSel ? 'selecionado' : ''}" data-produto-opcao="${escapeHTML(prod)}">${escapeHTML(prod)}</button>`;
          }),
          `<div id="produtoEmptySearch" style="display:none; padding:8px 10px; font-size:12px; color:var(--texto-secundario);">Nenhum produto encontrado.</div>`
        ].join('');
        return `
          <div class="field-group">
            <label class="field-label" for="btnProdutoDropdown"><span>Produto</span></label>
            <div class="field-control-wrap">
              <div class="product-select-wrap" id="produtoSelectWrap">
                <button type="button" id="btnProdutoDropdown" class="product-select-trigger ${isPlaceholder ? 'vazio-placeholder' : ''}" aria-haspopup="listbox" aria-expanded="false" aria-controls="produtoDropdownList">
                  <span id="produtoSelectedLabel">${escapeHTML(displayText)}</span>
                  <span aria-hidden="true">▾</span>
                </button>
                <div id="produtoDropdownList" class="product-dropdown-list" role="listbox" aria-label="Lista de produtos">${optionsHTML}</div>
              </div>
            </div>
          </div>
        `;
      }

      const shownView = matched || val || 'não informado';
      return `
        <div class="field-group">
          <div class="field-label"><span>Produto</span></div>
          <div class="field-control-wrap">
            <div class="field-value-box ${isPlaceholder ? 'vazio' : ''}">${escapeHTML(shownView)}</div>
            ${!isPlaceholder ? `<button type="button" class="btn-icon" data-copy-field="produto" title="Copiar">📋</button>` : ''}
          </div>
        </div>
      `;
    }

    function renderFieldHTML(key, label, value, opts = {}) {
      const isEmpty = !value;
      const displayVal = isEmpty ? 'não informado' : escapeHTML(value);

      if (state.isEditing) {
        const err = getFieldValidationError(key, state.draft);
        return `
          <div class="field-group">
            <label class="field-label" for="input_${key}"><span>${escapeHTML(label)}</span></label>
            <div class="field-control-wrap">
              <input type="text" id="input_${key}" data-field="${key}" class="field-input ${opts.upper ? 'upper' : ''} ${err ? 'invalido' : ''}"
                value="${escapeHTML(value || '')}" placeholder="${escapeHTML(opts.placeholder || '')}"
                ${opts.maxLength ? `maxlength="${opts.maxLength}"` : ''}
                ${opts.listId ? `list="${opts.listId}"` : ''} autocomplete="off" />
              ${opts.docTipo && opts.docSempre ? docBtnHTML(opts.docTipo, state.draft) : ''}
            </div>
            <div id="error_${key}" class="field-error-msg">${escapeHTML(err)}</div>
          </div>
        `;
      }

      return `
        <div class="field-group">
          <div class="field-label"><span>${escapeHTML(label)}</span></div>
          <div class="field-control-wrap">
            <div class="field-value-box ${isEmpty ? 'vazio' : ''}">${displayVal}</div>
            ${!isEmpty ? `<button type="button" class="btn-icon" data-copy-field="${key}" title="Copiar">📋</button>` : ''}
            ${!isEmpty && opts.whatsappUrl ? `<a href="${opts.whatsappUrl}" target="_blank" rel="noopener noreferrer" class="btn-whatsapp" title="WhatsApp">WhatsApp</a>` : ''}
            ${!isEmpty && opts.whatsappUrl && opts.msgWhats ? `<button type="button" class="btn-whatsapp" data-wa-msg title="Mensagens prontas: recompra, ANVISA, documentos">💬 Mensagem</button>` : ''}
            ${opts.docTipo ? docBtnHTML(opts.docTipo, getSelectedPatient()) : ''}
          </div>
        </div>
      `;
    }

    function renderSecretFieldHTML(key, label, value) {
      const isEmpty = !value;
      const revealed = Boolean(state.revealedSecrets[key]);

      if (state.isEditing) {
        return `
          <div class="field-group">
            <label class="field-label" for="input_${key}"><span>${escapeHTML(label)}</span></label>
            <div class="field-control-wrap">
              <input type="${revealed ? 'text' : 'password'}" id="input_${key}" data-field="${key}" class="field-input senha-mono"
                value="${escapeHTML(value || '')}" placeholder="Digite a senha…" autocomplete="new-password" />
              ${key === 'senha_carmens' ? `<button type="button" class="btn-icon" id="btnSugerirSenhaCarmens" title="Gerar senha sugerida a partir das iniciais e data de nascimento">Sugerir</button>` : ''}
              <button type="button" class="btn-icon" data-toggle-secret="${key}" title="${revealed ? 'Ocultar' : 'Mostrar'}">${revealed ? '🙈' : '👁'}</button>
            </div>
          </div>
        `;
      }

      return `
        <div class="field-group">
          <div class="field-label"><span>${escapeHTML(label)}</span></div>
          <div class="field-control-wrap">
            <div class="field-value-box ${isEmpty ? 'vazio' : 'senha-mono'}">${isEmpty ? 'não informado' : (revealed ? escapeHTML(value) : '••••••••')}</div>
            ${!isEmpty ? `
              <button type="button" class="btn-icon" data-toggle-secret="${key}" title="${revealed ? 'Ocultar' : 'Mostrar'}">${revealed ? '🙈' : '👁'}</button>
              <button type="button" class="btn-icon" data-copy-field="${key}" title="Copiar">📋</button>
            ` : ''}
          </div>
        </div>
      `;
    }

    /* ==========================================================
       BUSCA DE MÉDICO (CRM / nome) — lista própria, compacta e no tema,
       no lugar da lista padrão do navegador.
       ========================================================== */
    function listaMedicosBusca() {
      const vistos = new Set();
      const out = [];
      for (const m of state.medicos) {
        if (!m.nome && !m.crm) continue;
        out.push({ crm: m.crm || '', nome: m.nome || '', esp: m.especialidade || '' });
        vistos.add(stripAccents(m.nome));
      }
      for (const p of state.patients) {
        if (p.medico && !vistos.has(stripAccents(p.medico))) {
          vistos.add(stripAccents(p.medico));
          out.push({ crm: onlyDigits(p.crm_medico) || '', nome: toUpperPT(p.medico), esp: '' });
        }
      }
      const semTitulo = (n) => n.replace(/^(DR|DRA)\.?\s+/i, '');
      return out.sort((a, b) => semTitulo(a.nome).localeCompare(semTitulo(b.nome), 'pt-BR'));
    }

    function bindMedicoAutocomplete() {
      const campos = ['input_crm_medico', 'input_medico'].map(id => document.getElementById(id)).filter(Boolean);
      if (!campos.length) return;
      let todos = listaMedicosBusca();
      const destacar = (txt, q) => {
        const t = escapeHTML(txt);
        if (!q) return t;
        const i = stripAccents(txt).indexOf(q);
        return i < 0 ? t : escapeHTML(txt.slice(0, i)) + '<mark>' + escapeHTML(txt.slice(i, i + q.length)) + '</mark>' + escapeHTML(txt.slice(i + q.length));
      };

      for (const inp of campos) {
        const wrap = inp.closest('.field-control-wrap');
        wrap.classList.add('med-ac-wrap');
        const box = document.createElement('div');
        box.className = 'med-ac';
        box.setAttribute('role', 'listbox');
        wrap.appendChild(box);
        let itens = [], ativo = -1;

        const fechar = () => { box.classList.remove('aberto'); ativo = -1; };
        const marcar = (i) => {
          ativo = i;
          box.querySelectorAll('.med-ac-item').forEach((el, k) => el.classList.toggle('ativo', k === i));
          const el = box.querySelectorAll('.med-ac-item')[i];
          if (el) el.scrollIntoView({ block: 'nearest' });
        };
        const desenhar = (mostrarTodos = false) => {
          const bruto = mostrarTodos ? '' : inp.value.trim();
          const q = stripAccents(bruto);
          const qd = onlyDigits(bruto);
          itens = BUSCA.registros(todos, bruto, m => [m.nome, m.crm, m.esp].join(' ')).slice(0, 300);
          if (!todos.length) {
            box.innerHTML = '<div class="med-ac-vazio">Nenhum médico na base ainda. Use <b>+ Novo médico</b> ou <b>Sincronizar médicos</b>.</div>';
          } else if (!itens.length) {
            box.innerHTML = `<div class="med-ac-vazio">Nenhum médico encontrado para "<b>${escapeHTML(bruto)}</b>". Use <b>+ Novo médico</b> para cadastrar.</div>`;
          } else {
            box.innerHTML = `<div class="med-ac-topo">${itens.length}${itens.length === 300 ? '+' : ''} ${itens.length === 1 ? 'médico' : 'médicos'} · ↑↓ para navegar, Enter para escolher</div>`
              + itens.map((m, i) => `<button type="button" class="med-ac-item" data-i="${i}" role="option">
                  <span class="med-ac-av">${escapeHTML((m.nome || '?').replace(/^(DR\.?|DRA\.?)\s+/i, '').charAt(0) || '?')}</span>
                  <span class="med-ac-txt"><strong>${destacar(m.nome || 'SEM NOME', q)}</strong>
                  <small>${m.crm ? `CRM ${destacar(m.crm, qd)}` : 'sem CRM'}${m.esp ? ` · ${escapeHTML(m.esp)}` : ''}</small></span>
                </button>`).join('');
          }
          box.classList.add('aberto');
          ativo = -1;
          setTimeout(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 10);
        };
        const escolher = (m) => {
          state.draft.medico = m.nome;
          state.draft.crm_medico = m.crm ? formatCRM(m.crm) : state.draft.crm_medico;
          const iMed = document.getElementById('input_medico'), iCrm = document.getElementById('input_crm_medico');
          if (iMed) iMed.value = state.draft.medico;
          if (iCrm) iCrm.value = state.draft.crm_medico || '';
          fechar();
          atualizarMedicoInfo();
          atualizarValidacaoVisualCampos();
          if (hasPendingChanges()) updateStatusUnsaved(); else updateStatusSaved(state.lastSavedText);
        };

        /* ao clicar no campo: mostra todos e seleciona o texto (digitar já substitui) */
        let recemFocado = false;
        inp.addEventListener('focus', () => { recemFocado = true; todos = listaMedicosBusca(); /* inclui médico cadastrado durante a edição */ desenhar(true); setTimeout(() => inp.select(), 0); });
        inp.addEventListener('mouseup', (e) => { if (recemFocado) { e.preventDefault(); recemFocado = false; } }); /* mantém o texto selecionado após o clique */
        inp.addEventListener('input', () => desenhar());
        inp.addEventListener('keydown', (e) => {
          if (!box.classList.contains('aberto')) { if (e.key === 'ArrowDown') { desenhar(true); e.preventDefault(); } return; }
          if (e.key === 'ArrowDown') { e.preventDefault(); marcar(Math.min(itens.length - 1, ativo + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(Math.max(0, ativo - 1)); }
          else if (e.key === 'Enter' && ativo >= 0) { e.preventDefault(); escolher(itens[ativo]); }
          else if (e.key === 'Escape') { e.stopPropagation(); fechar(); }
          else if (e.key === 'Tab') fechar();
        });
        /* mousedown evita que o campo perca o foco antes da escolha */
        box.addEventListener('mousedown', (e) => e.preventDefault());
        box.addEventListener('click', (e) => {
          const b = e.target.closest('.med-ac-item');
          if (b) escolher(itens[Number(b.dataset.i)]);
        });
        inp.addEventListener('blur', () => setTimeout(fechar, 120));
      }
    }

    function bindDetailEvents() {
      const btnEditar = document.getElementById('btnEditarFicha');
      if (btnEditar) btnEditar.addEventListener('click', entrarModoEdicao);
      const btnExcluir = document.getElementById('btnExcluirFicha');
      if (btnExcluir) btnExcluir.addEventListener('click', solicitarExclusaoPaciente);
      const btnSalvar = document.getElementById('btnConfirmarSalvarFicha');
      if (btnSalvar) btnSalvar.addEventListener('click', solicitarConfirmacaoSalvar);
      const btnCancelar = document.getElementById('btnCancelarEdicaoFicha');
      if (btnCancelar) btnCancelar.addEventListener('click', solicitarCancelarEdicao);

      bindDocumentosEvents();

      document.querySelectorAll('[data-acao="novo-medico"]').forEach((btn) => {
        btn.addEventListener('click', () => abrirModalNovoMedico({ daFicha: true }));
      });
      document.querySelectorAll('[data-acao="sync-medicos"]').forEach((btn) => {
        btn.addEventListener('click', abrirModalSincronizarMedicos);
      });

      document.querySelectorAll('[data-copy-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const field = btn.dataset.copyField;
          const p = state.isEditing ? state.draft : getSelectedPatient();
          if (p && p[field]) copyToClipboard(p[field], FIELD_LABELS[field] || field);
        });
      });

      const btnSugerirCarmens = document.getElementById('btnSugerirSenhaCarmens');
      if (btnSugerirCarmens) {
        btnSugerirCarmens.addEventListener('click', aplicarSenhaCarmensSugerida);
      }

      document.querySelectorAll('[data-toggle-secret]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = btn.dataset.toggleSecret;
          state.revealedSecrets[f] = !state.revealedSecrets[f];
          renderDetailPane();
        });
      });

      const btnProdutoDropdown = document.getElementById('btnProdutoDropdown');
      const produtoDropdownList = document.getElementById('produtoDropdownList');
      const produtoSelectWrap = document.getElementById('produtoSelectWrap');
      const produtoSearchInput = document.getElementById('produtoSearchInput');
      if (btnProdutoDropdown && produtoDropdownList && produtoSelectWrap) {
        const filtrarOpcoesProduto = (termo = '') => {
          const q = stripAccents(termo.trim());
          let visiveis = 0;
          const opcoes = [...produtoDropdownList.querySelectorAll('[data-produto-opcao]')].map(o => o.dataset.produtoOpcao).filter(Boolean);
          const combinam = new Set(BUSCA.produtos(opcoes, termo, { texto: s => s, codigo: () => '' }));
          produtoDropdownList.querySelectorAll('[data-produto-opcao]').forEach((opt) => {
            const texto = opt.dataset.produtoOpcao || '';
            if (!texto) {
              opt.style.display = q ? 'none' : 'block';
              return;
            }
            const match = combinam.has(texto);
            opt.style.display = match ? 'block' : 'none';
            if (match) visiveis++;
          });
          const emptyEl = document.getElementById('produtoEmptySearch');
          if (emptyEl) emptyEl.style.display = visiveis === 0 ? 'block' : 'none';
        };

        const setOpen = (o) => {
          produtoDropdownList.classList.toggle('aberto', o);
          btnProdutoDropdown.setAttribute('aria-expanded', o ? 'true' : 'false');
          if (o && produtoSearchInput) {
            produtoSearchInput.value = '';
            filtrarOpcoesProduto('');
            /* abre para baixo e rola só o necessário para a lista inteira aparecer */
            setTimeout(() => {
              produtoSearchInput.focus({ preventScroll: true });
              produtoDropdownList.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }, 20);
          }
        };
        btnProdutoDropdown.addEventListener('click', (e) => {
          e.stopPropagation();
          setOpen(!produtoDropdownList.classList.contains('aberto'));
        });
        if (produtoSearchInput) {
          produtoSearchInput.addEventListener('click', (e) => e.stopPropagation());
          produtoSearchInput.addEventListener('input', () => filtrarOpcoesProduto(produtoSearchInput.value));
          produtoSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
              btnProdutoDropdown.focus();
            }
          });
        }
        produtoDropdownList.querySelectorAll('[data-produto-opcao]').forEach((opt) => {
          opt.addEventListener('click', (e) => {
            e.stopPropagation();
            state.draft.produto = opt.dataset.produtoOpcao || '';
            setOpen(false);
            if (hasPendingChanges()) updateStatusUnsaved(); else updateStatusSaved(state.lastSavedText);
            renderDetailPane();
            agendarAutoSalvar();
          });
        });
        if (!window._produtoOutsideClickBound) {
          window._produtoOutsideClickBound = true;
          document.addEventListener('click', (e) => {
            const w = document.getElementById('produtoSelectWrap');
            const l = document.getElementById('produtoDropdownList');
            const t = document.getElementById('btnProdutoDropdown');
            if (w && l && t && !w.contains(e.target)) {
              l.classList.remove('aberto');
              t.setAttribute('aria-expanded', 'false');
            }
          });
        }
      }

      const selTomadas = document.getElementById('input_tomadas');
      if (selTomadas) {
        selTomadas.addEventListener('change', () => {
          state.draft.tomadas = selTomadas.value;
          atualizarCalculoReposicao();
          if (hasPendingChanges()) updateStatusUnsaved(); else updateStatusSaved(state.lastSavedText);
          agendarAutoSalvar();
        });
      }

      const applyFieldFormatOnBlur = (field, rawVal) => {
        if (SENSITIVE_FIELDS.has(field)) return rawVal;
        let v = toUpperKeepTyping(rawVal);
        if (field === 'cpf' || field === 'responsavel_cpf') return formatCPF(v);
        if (field === 'cep') return formatCEP(v);
        if (field === 'celular') return formatCelular(v);
        if (field === 'nascimento') return formatDataNasc(v);
        if (field === 'crm_medico') return formatCRM(v);
        if (field === 'posologia' || field === 'frascos') return onlyDigits(v).replace(/^0+/, '');
        if (field === 'data_compra') return formatDataNasc(v);
        if (field === 'validade_anvisa') return formatDataNasc(v);
        return toUpperPT(v);
      };

      bindMedicoAutocomplete();
      document.querySelectorAll('#detailPane input[data-field]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const field = inp.dataset.field;
          const raw = inp.value;
          state.draft[field] = SENSITIVE_FIELDS.has(field) ? raw : toUpperKeepTyping(raw);

          if (field === 'nascimento') {
            const idade = calcularIdade(formatDataNasc(raw));
            const idadeEl = document.getElementById('idadeLinearDisplay');
            const chip = document.getElementById('idadeHeaderChip');
            if (chip) { chip.hidden = idade === null; chip.textContent = idade !== null ? `${idade} ${idade === 1 ? 'ano' : 'anos'}` : ''; }
            if (idadeEl) idadeEl.textContent = idade !== null ? `${idade} ${idade === 1 ? 'ano' : 'anos'}` : '— anos';
          }
          if (field === 'posologia' || field === 'data_compra' || field === 'frascos') atualizarCalculoReposicao();
          if (field === 'validade_anvisa') atualizarSituacaoAnvisa();
          if (field.startsWith('responsavel_')) atualizarDocsResponsavelAoVivo();
          atualizarValidacaoVisualCampos();
          if (hasPendingChanges()) updateStatusUnsaved(); else updateStatusSaved(state.lastSavedText);
          agendarAutoSalvar(4500); /* parou de digitar por ~4 s: grava sozinho */
        });

        inp.addEventListener('blur', async () => {
          const field = inp.dataset.field;
          const formatted = applyFieldFormatOnBlur(field, inp.value);
          inp.value = formatted;
          state.draft[field] = formatted;
          if (field === 'crm_medico' || field === 'medico') autoPreencherMedico(field);
          if (field === 'posologia' || field === 'data_compra' || field === 'frascos') atualizarCalculoReposicao();
          if (field === 'validade_anvisa') atualizarSituacaoAnvisa();
          atualizarValidacaoVisualCampos();
          if (hasPendingChanges()) updateStatusUnsaved(); else updateStatusSaved(state.lastSavedText);
          agendarAutoSalvar(); /* saiu do campo: grava sozinho */

          if (field === 'cep' && onlyDigits(formatted).length === 8) {
            const ruaInput = document.getElementById('input_rua');
            const numInput = document.getElementById('input_numero');
            const bairroInput = document.getElementById('input_bairro');
            const cidadeInput = document.getElementById('input_cidade');
            const estadoInput = document.getElementById('input_estado');
            const prev = ruaInput ? ruaInput.placeholder : '';
            if (ruaInput) ruaInput.placeholder = 'CONSULTANDO…';
            const info = await consultarCEPNaInternet(formatted);
            if (ruaInput) ruaInput.placeholder = prev;
            if (!state.isEditing || !state.draft) return;
            if (info && info.naoEncontrado) showToast('CEP não encontrado.', 'toast-cep-gigante');
            else if (info) {
              const ruaVal = toUpperPT(info.logradouro || '');
              const bairroVal = toUpperPT(info.bairro || '');
              const cidadeVal = toUpperPT(info.localidade || '');
              const estadoVal = toUpperPT(info.uf || '').slice(0, 2);
              if (ruaVal) { state.draft.rua = ruaVal; if (ruaInput) ruaInput.value = ruaVal; }
              if (bairroVal) { state.draft.bairro = bairroVal; if (bairroInput) bairroInput.value = bairroVal; }
              if (cidadeVal) { state.draft.cidade = cidadeVal; if (cidadeInput) cidadeInput.value = cidadeVal; }
              if (estadoVal) { state.draft.estado = estadoVal; if (estadoInput) estadoInput.value = estadoVal; }
              updateStatusUnsaved();
              agendarAutoSalvar();
              showToast('Endereço preenchido pelo CEP.');
              if (ruaVal && numInput) numInput.focus(); else if (ruaInput) ruaInput.focus();
            } else {
              showToast('Não foi possível consultar o CEP.');
            }
          }
        });
      });
    }

    function hasPendingChanges() {
      if (!state.isEditing || !state.draft) return false;
      if (state.isNewRecord) return Object.keys(FIELD_LABELS).some(k => Boolean(state.draft[k])) || Object.keys(state.docPendentes).length > 0;
      const orig = getSelectedPatient();
      if (!orig) return false;
      return getDiffs(orig, state.draft).length > 0;
    }

    function getDiffs(orig, draft) {
      const diffs = [];
      for (const key of Object.keys(FIELD_LABELS)) {
        const oldVal = orig[key] || '';
        const newVal = SENSITIVE_FIELDS.has(key) ? (draft[key] || '').trim() : toUpperPT(draft[key] || '');
        if (oldVal !== newVal) {
          diffs.push({
            field: key, label: FIELD_LABELS[key],
            oldDisplay: SENSITIVE_FIELDS.has(key) ? (oldVal ? '••••••••' : '(vazio)') : (oldVal || '(vazio)'),
            newDisplay: SENSITIVE_FIELDS.has(key) ? 'alterada' : (newVal || '(vazio)')
          });
        }
      }
      return diffs;
    }

    function entrarModoEdicao() {
      const p = getSelectedPatient();
      if (!p) return;
      state.isEditing = true;
      state.isNewRecord = false;
      state.draft = JSON.parse(JSON.stringify(p));
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      renderDetailPane();
      const inp = document.getElementById('input_nome');
      if (inp) inp.focus();
    }

    function iniciarNovoPaciente() {
      if (bloqueadoPorEdicao('cadastrar outro paciente')) return;
      if (hasPendingChanges()) { abrirModalAlteracoesPendentes(() => criarDraftNovoPaciente()); return; }
      criarDraftNovoPaciente();
    }

    function criarDraftNovoPaciente() {
      const nextNum = state.patients.length + 1;
      state.isEditing = true;
      state.isNewRecord = true;
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      state.draft = {
        id: `pac_${String(nextNum).padStart(4,'0')}_${Date.now().toString(36).slice(-3)}`,
        codigo: proximoCodigo(),
        nome: '', nascimento: '', identidade: '', cpf: '',
        responsavel_nome: '', responsavel_cpf: '', responsavel_rg: '',
        rua: '', numero: '', complemento: '', bairro: '', cidade: '', estado: '',
        cep: '', celular: '', senha_gov: '', email: '',
        senha_carmens: '', produto: '', medico: '', crm_medico: '',
        posologia: '', tomadas: '', data_compra: '', frascos: '',
        validade_anvisa: '', documentos: normalizarDocumentos({}), pasta_docs: ''
      };
      state.docPendentes = {};
      updateStatusUnsaved();
      renderDetailPane();
      const inp = document.getElementById('input_nome');
      if (inp) inp.focus();
    }

    /* Trava de edição: enquanto estiver editando/cadastrando, nada tira o usuário da ficha.
       A saída é só por Salvar ou Cancelar. */
    function bloqueadoPorEdicao(acao) {
      if (!state.isEditing) return false;
      const oque = state.isNewRecord ? 'cadastrando um novo paciente' : 'editando este paciente';
      showToast(`Você está ${oque}. Clique em Salvar ou Cancelar antes de ${acao}.`);
      const box = document.getElementById('acoesFichaTop');
      if (box) { box.classList.remove('pulsar'); void box.offsetWidth; box.classList.add('pulsar'); }
      return true;
    }

    /* Cancelar: se houver algo digitado/anexado, pede confirmação antes de descartar */
    function solicitarCancelarEdicao() {
      if (!hasPendingChanges()) { cancelarEdicao(); return; }
      openModal({
        title: state.isNewRecord ? 'Descartar este cadastro?' : 'Descartar as alterações?',
        bodyHTML: `<p style="margin:0;">${state.isNewRecord ? 'O novo paciente ainda não foi salvo.' : 'Há alterações que ainda não foram salvas.'} Se descartar, tudo o que foi digitado será perdido.</p>`,
        buttons: [
          { label: 'Continuar editando', className: 'btn-primario', onClick: () => closeModal() },
          { label: 'Descartar', className: 'btn-perigo', onClick: () => { closeModal(); cancelarEdicao(); showToast('Alterações descartadas.'); } }
        ]
      });
    }

    function cancelarEdicao() {
      state.isEditing = false;
      state.isNewRecord = false;
      state.draft = null;
      state.docPendentes = {};
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      updateStatusSaved(state.lastSavedText);
      renderDetailPane();
    }

    function handleSelectPatient(id) {
      if (state.isEditing) { if (id !== state.selectedId || state.isNewRecord) bloqueadoPorEdicao('abrir outro paciente'); return; }
      if (id === state.selectedId && !state.isNewRecord) return;
      if (hasPendingChanges()) {
        abrirModalAlteracoesPendentes(() => {
          state.isEditing = false; state.isNewRecord = false; state.draft = null;
          state.selectedId = id;
          state.revealedSecrets = { senha_gov: false, senha_carmens: false };
          updateStatusSaved(state.lastSavedText);
          renderPatientList(); renderDetailPane();
        });
        return;
      }
      state.isEditing = false; state.isNewRecord = false; state.draft = null;
      state.selectedId = id;
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      renderPatientList(); renderDetailPane();
    }

    /* ===== Salvamento automático da ficha (pedido de 07/12/2026) =====
       Enquanto a ficha está em edição, cada campo alterado é gravado sozinho
       (ao sair do campo, ao escolher produto/tomadas ou após ~4 s sem digitar).
       Grava igual ao Salvar: entra no Histórico e no Desfazer, vai para o navegador
       e para a pasta. Só precisa do Nome preenchido. Avisa "✓ Item salvo". */
    let _tAutoSalvar = null, _autoSalvando = null, _autoDeNovo = false;
    function agendarAutoSalvar(ms = 700) {
      if (!state.isEditing || !state.draft) return;
      clearTimeout(_tAutoSalvar);
      _tAutoSalvar = setTimeout(() => { autoSalvarFicha(); }, ms);
    }
    async function autoSalvarFicha() {
      clearTimeout(_tAutoSalvar);
      if (!state.isEditing || !state.draft) return 'sem-edicao';
      if (_autoSalvando) { _autoDeNovo = true; return _autoSalvando; }
      const norm = normalizePatientRecord(JSON.parse(JSON.stringify(state.draft)), state.draft.id);
      if (!norm.nome) return 'sem-nome';
      const novo = state.isNewRecord;
      const orig = novo ? normalizePatientRecord({}, norm.id) : getSelectedPatient();
      if (!orig) return 'sem-paciente';
      const diffs = getDiffs(orig, norm);
      if (!novo && diffs.length === 0) return 'sem-mudanca';
      _autoSalvando = (async () => {
        if (novo) {
          norm.pasta_docs = gerarPastaDocs(norm);
          await persistirDocsPendentes(norm);
          pushUndoSnapshot(`Criação de ${norm.nome}`, { patientDelta: { action: 'create', id: norm.id, before: null, after: norm } });
          state.patients.push(norm);
          state.selectedId = norm.id;
          addHistoryEntries([{ paciente: norm.nome, campo: 'NOVO CADASTRO', antigo: '—', novo: 'CADASTRADO' }]);
          /* a ficha continua aberta, agora como paciente já cadastrado */
          state.isNewRecord = false;
          if (state.draft) { state.draft.pasta_docs = norm.pasta_docs; state.draft.documentos = JSON.parse(JSON.stringify(norm.documentos || {})); }
        } else {
          const idx = state.patients.findIndex(p => p.id === norm.id);
          const before = idx !== -1 ? state.patients[idx] : null;
          pushUndoSnapshot(`Edição de ${norm.nome}`, { patientDelta: { action: 'update', id: norm.id, before, after: norm } });
          if (before) herdarCompras(before, norm);
          if (idx !== -1) state.patients[idx] = norm;
          addHistoryEntries(diffs.map(d => ({ paciente: norm.nome, campo: d.label, antigo: d.oldDisplay, novo: d.newDisplay })));
        }
        persistToBrowser();
        updateStatusSaved();
        await writePatientsToFolder(true);
        renderSummaryStats(); renderPatientList();
        if (window.SCHIBELGS_ITEM_SALVO) window.SCHIBELGS_ITEM_SALVO(true);
        return 'salvo';
      })();
      try { return await _autoSalvando; }
      finally {
        _autoSalvando = null;
        if (_autoDeNovo) { _autoDeNovo = false; agendarAutoSalvar(200); }
      }
    }
    /* fechar/trocar de aba do navegador: grava o que estiver pendente */
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoSalvarFicha(); });
    window.addEventListener('pagehide', () => { autoSalvarFicha(); });

    /* Botão Salvar: grava na hora (sem a janela de confirmação) e fecha a edição */
    async function solicitarConfirmacaoSalvar() {
      if (!state.isEditing || !state.draft) { showToast('Nenhuma edição ativa.'); return; }
      document.querySelectorAll('#detailPane input[data-field]').forEach((inp) => {
        const field = inp.dataset.field;
        state.draft[field] = SENSITIVE_FIELDS.has(field) ? inp.value : toUpperKeepTyping(inp.value);
      });
      if (_autoSalvando) await _autoSalvando;
      const res = await autoSalvarFicha();
      if (res === 'sem-nome') {
        showToast('O campo Nome é obrigatório.');
        const inp = document.getElementById('input_nome'); if (inp) inp.focus();
        return;
      }
      if (!state.isEditing) return;
      const salvo = state.isNewRecord ? null : getSelectedPatient();
      const warnings = salvo ? getValidationWarnings(salvo, salvo.id) : [];
      state.isEditing = false; state.isNewRecord = false; state.draft = null;
      state.docPendentes = {};
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      updateStatusSaved();
      renderSummaryStats(); renderPatientList(); renderDetailPane();
      if (window.SCHIBELGS_ITEM_SALVO) window.SCHIBELGS_ITEM_SALVO(true);
      if (warnings.length) showToast('Item salvo. Atenção: ' + warnings.join(' · '));
    }

    /* Janela antiga de conferência (não é mais aberta pelo botão Salvar; mantida para referência) */
    function solicitarConfirmacaoSalvarComResumo() {
      if (!state.isEditing || !state.draft) { showToast('Nenhuma edição ativa.'); return; }
      document.querySelectorAll('#detailPane input[data-field]').forEach((inp) => {
        const field = inp.dataset.field;
        state.draft[field] = SENSITIVE_FIELDS.has(field) ? inp.value : toUpperKeepTyping(inp.value);
      });
      const norm = normalizePatientRecord(state.draft, state.draft.id);
      if (!norm.nome) {
        showToast('O campo Nome é obrigatório.');
        const inp = document.getElementById('input_nome'); if (inp) inp.focus();
        return;
      }
      const orig = state.isNewRecord ? normalizePatientRecord({}, norm.id) : getSelectedPatient();
      const diffs = getDiffs(orig, norm);
      if (diffs.length === 0 && !state.isNewRecord) {
        showToast('Nenhuma alteração detectada.'); cancelarEdicao(); return;
      }
      const warnings = getValidationWarnings(norm, state.isNewRecord ? null : norm.id);

      openModal({
        title: `Salvar alterações em ${norm.nome}?`,
        bodyHTML: `
          <p style="margin:0;">Confira o resumo do que será gravado:</p>
          ${warnings.length ? `<div class="validation-banner"><strong>Avisos:</strong><ul>${warnings.map(w => `<li>${escapeHTML(w)}</li>`).join('')}</ul></div>` : ''}
          <table class="diff-table">
            <thead><tr><th>Campo</th><th>Valor antigo</th><th>Valor novo</th></tr></thead>
            <tbody>${diffs.map(d => `<tr><td><strong>${escapeHTML(d.label)}</strong></td><td class="diff-old">${escapeHTML(d.oldDisplay)}</td><td class="diff-new">${escapeHTML(d.newDisplay)}</td></tr>`).join('')}</tbody>
          </table>
        `,
        buttons: [
          { label: 'Salvar', className: 'btn-destaque', onClick: async () => { closeModal(); await efetivarSalvamentoPaciente(norm, diffs); } },
          { label: 'Descartar', className: 'btn-perigo', onClick: () => { closeModal(); cancelarEdicao(); showToast('Alterações descartadas.'); } },
          { label: 'Continuar editando', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    async function efetivarSalvamentoPaciente(norm, diffs) {
      if (state.isNewRecord) {
        norm.pasta_docs = gerarPastaDocs(norm);
        await persistirDocsPendentes(norm);
        pushUndoSnapshot(`Criação de ${norm.nome}`, {
          patientDelta: { action: 'create', id: norm.id, before: null, after: norm }
        });
        state.patients.push(norm);
        state.selectedId = norm.id;
        addHistoryEntries([{ paciente: norm.nome, campo: 'NOVO CADASTRO', antigo: '—', novo: 'CADASTRADO' }]);
      } else {
        const idx = state.patients.findIndex(p => p.id === norm.id);
        const before = idx !== -1 ? state.patients[idx] : null;
        pushUndoSnapshot(`Edição de ${norm.nome}`, {
          patientDelta: { action: 'update', id: norm.id, before, after: norm }
        });
        if (before) herdarCompras(before, norm);
        if (idx !== -1) state.patients[idx] = norm;
        addHistoryEntries(diffs.map(d => ({ paciente: norm.nome, campo: d.label, antigo: d.oldDisplay, novo: d.newDisplay })));
      }
      state.isEditing = false; state.isNewRecord = false; state.draft = null;
      state.revealedSecrets = { senha_gov: false, senha_carmens: false };
      persistToBrowser();
      updateStatusSaved();
      const gravouNaPasta = await writePatientsToFolder(true);
      renderSummaryStats(); renderPatientList(); renderDetailPane();
      if (state.dirHandle && gravouNaPasta && state.pastasOk.has(pastaDocsPaciente(norm))) {
        showToast(`Cadastro salvo! Pasta do paciente criada/confirmada: ${pastaDocsPaciente(norm)}`);
      } else if (!state.dirHandle) {
        showToast(`Cadastro de ${norm.nome} salvo no navegador. Selecione a pasta principal para criar a pasta de documentos no computador.`);
      } else {
        showToast(`Cadastro de ${norm.nome} salvo, mas não foi possível confirmar a pasta de documentos. Verifique a permissão da pasta principal.`);
      }
    }

    function abrirModalAlteracoesPendentes(onProceed) {
      openModal({
        title: 'Alterações não salvas',
        bodyHTML: `<p style="margin:0;">Existem alterações pendentes. O que deseja fazer?</p>`,
        buttons: [
          { label: 'Salvar', className: 'btn-destaque', onClick: () => { closeModal(); solicitarConfirmacaoSalvar(); } },
          { label: 'Descartar', className: 'btn-perigo', onClick: () => { closeModal(); cancelarEdicao(); if (onProceed) onProceed(); } },
          { label: 'Continuar editando', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    /* Conta os arquivos da pasta do paciente (documentos/PAC_XXX_NOME). null = pasta inexistente/inacessível */
    async function contarArquivosPastaPaciente(p) {
      if (!state.dirHandle) return null;
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', false))) return null;
        const dir = await abrirPastaDocs(p, false);
        let n = 0;
        for await (const h of dir.values()) if (h.kind === 'file') n++;
        return n;
      } catch { return null; }
    }

    /* Apaga a pasta do paciente no computador e as cópias guardadas no navegador */
    async function excluirPastaPaciente(p) {
      for (const tipo of Object.keys(p.documentos || {})) limparDocNavegador(p.id, tipo);
      if (!state.dirHandle) return 'sem-pasta';
      const nome = pastaDocsPaciente(p);
      if (!/^PAC_/.test(nome)) return 'nome-invalido'; /* trava de segurança: só apaga pastas de paciente */
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', true))) return 'sem-permissao';
        const root = await state.dirHandle.getDirectoryHandle('documentos');
        await root.removeEntry(nome, { recursive: true });
        state.pastasOk.delete(nome);
        return 'ok';
      } catch (e) {
        if (e && e.name === 'NotFoundError') return 'nao-existe';
        console.warn('Falha ao apagar a pasta do paciente:', e);
        return 'erro';
      }
    }

    async function solicitarExclusaoPaciente() {
      if (bloqueadoPorEdicao('excluir')) return;
      const p = getSelectedPatient();
      if (!p) return;
      const pasta = pastaDocsPaciente(p);
      const qtd = await contarArquivosPastaPaciente(p);
      const caminho = state.dirHandle ? `${state.dirHandle.name}/documentos/${pasta}` : pasta;
      const blocoPasta = qtd === null
        ? `<p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">${state.dirHandle ? 'Não encontrei a pasta deste paciente no computador.' : 'Nenhuma pasta principal selecionada: não há pasta no computador para apagar.'} Os documentos guardados no navegador também serão apagados.</p>`
        : `<label class="excluir-pasta-op">
             <input type="checkbox" id="chkExcluirPasta" checked />
             <span>Apagar também a pasta <b>${escapeHTML(caminho)}</b> no computador (${qtd} ${qtd === 1 ? 'arquivo' : 'arquivos'})</span>
           </label>
           <p class="excluir-pasta-aviso">⚠️ Os arquivos são apagados direto do disco, <b>sem passar pela lixeira</b>. O botão "Desfazer" traz o cadastro de volta, mas <b>não recupera os documentos</b>.</p>`;
      openModal({
        title: `Excluir ${p.nome}?`,
        bodyHTML: `
          <p style="margin:0;">Tem certeza que deseja excluir permanentemente o cadastro de <strong>${escapeHTML(p.nome)}</strong> (${escapeHTML(p.cpf || 'sem CPF')})?</p>
          ${blocoPasta}
        `,
        buttons: [
          { label: 'Excluir', className: 'btn-perigo', onClick: async () => {
              const chk = document.getElementById('chkExcluirPasta');
              const apagarPasta = qtd === null ? true : Boolean(chk && chk.checked);
              closeModal();
              pushUndoSnapshot(`Exclusão de ${p.nome}`, {
                patientDelta: { action: 'delete', id: p.id, before: p, after: null }
              });
              state.patients = state.patients.filter(x => x.id !== p.id);
              addHistoryEntries([{ paciente: p.nome, campo: 'EXCLUSÃO', antigo: 'ATIVO', novo: 'EXCLUÍDO' }]);
              let resPasta = 'mantida';
              if (apagarPasta) {
                resPasta = await excluirPastaPaciente(p);
                if (resPasta === 'ok') addHistoryEntries([{ paciente: p.nome, campo: 'PASTA DE DOCUMENTOS', antigo: pasta, novo: 'APAGADA' }]);
              }
              const next = getFilteredPatients();
              state.selectedId = next.length ? next[0].id : null;
              persistToBrowser(); updateStatusSaved();
              await writePatientsToFolder(true);
              renderSummaryStats(); renderPatientList(); renderDetailPane();
              const msgPasta = {
                ok: ' Pasta de documentos apagada do computador.',
                mantida: ' A pasta de documentos foi mantida no computador.',
                'sem-permissao': ' A pasta NÃO foi apagada: sem permissão de escrita na pasta principal.',
                erro: ' A pasta NÃO foi apagada (erro ao acessar o computador). Apague manualmente se quiser.',
                'nome-invalido': ' A pasta NÃO foi apagada (nome fora do padrão PAC_).'
              }[resPasta] || '';
              showToast(`Paciente ${p.nome} excluído.${msgPasta}`);
            }
          },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    async function desfazerUltimaAlteracao() {
      if (bloqueadoPorEdicao('desfazer')) return;
      if (!state.undoStack.length) return;
      const snap = state.undoStack[0];
      openModal({
        title: 'Desfazer última alteração?',
        bodyHTML: `<p style="margin:0;">Restaurar a base ao estado imediatamente anterior a: <strong>${escapeHTML(snap.label)}</strong> (${escapeHTML(snap.timestamp)})?</p>`,
        buttons: [
          { label: 'Desfazer', className: 'btn-destaque', onClick: async () => {
              closeModal();
              state.undoStack.shift();
              if (snap.type === 'patient_delta' && snap.patientDelta) {
                const d = snap.patientDelta;
                if (d.action === 'create') {
                  state.patients = state.patients.filter(x => x.id !== d.id);
                } else if (d.action === 'update' && d.before) {
                  const idx = state.patients.findIndex(x => x.id === d.id);
                  if (idx !== -1) state.patients[idx] = d.before;
                  else state.patients.push(d.before);
                } else if (d.action === 'delete' && d.before) {
                  if (!state.patients.some(x => x.id === d.id)) state.patients.push(d.before);
                }
              } else if (Array.isArray(snap.patients)) {
                state.patients = snap.patients;
              }
              if (snap.medicos) { state.medicos = snap.medicos; state.medicosMeta = snap.medicosMeta || {}; }
              garantirCodigos();
              addHistoryEntries([{ paciente: 'SISTEMA', campo: 'DESFAZER', antigo: snap.label, novo: 'REVERTIDO' }]);
              if (!state.patients.some(p => p.id === state.selectedId)) state.selectedId = state.patients.length ? state.patients[0].id : null;
              persistToBrowser(); updateStatusSaved();
              await writePatientsToFolder(true);
              renderSummaryStats(); renderPatientList(); renderDetailPane();
              showToast('Alteração desfeita.');
            }
          },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    function abrirModalHistorico() {
      openModal({
        title: 'Histórico de alterações',
        large: true,
        bodyHTML: state.history.length === 0
          ? `<p style="margin:0; color:var(--texto-secundario);">Nenhuma alteração registrada.</p>`
          : `<table class="diff-table"><thead><tr><th>Data/Hora</th><th>Paciente</th><th>Campo</th><th>Antigo</th><th>Novo</th></tr></thead><tbody>${state.history.map(h => `<tr><td style="white-space:nowrap;">${escapeHTML(h.dataHora)}</td><td><strong>${escapeHTML(h.paciente)}</strong></td><td>${escapeHTML(h.campo)}</td><td>${escapeHTML(h.antigo)}</td><td>${escapeHTML(h.novo)}</td></tr>`).join('')}</tbody></table>`,
        buttons: [{ label: 'Fechar', className: 'btn-primario', onClick: () => closeModal() }]
      });
    }

    function abrirModalImportar() {
      if (bloqueadoPorEdicao('importar')) return;
      if (hasPendingChanges()) { abrirModalAlteracoesPendentes(() => abrirModalImportar()); return; }
      openModal({
        title: 'Importar planilha ou backup',
        bodyHTML: `
          <p style="margin:0;">Para recuperar tudo, use <strong>Restaurar backup completo (.zip)</strong>. Para planilhas ou dados antigos, selecione XLSX, CSV ou JSON.</p>
          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:6px;">
            <button type="button" id="btnRestaurarBackupCompleto" class="btn-primario">Restaurar backup completo (.zip)</button>
            <button type="button" id="btnImpVerificar" class="btn-secundario">🔍 Só verificar um backup (.zip)</button>
          </div>
          <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">Todos os campos serão convertidos para MAIÚSCULAS (exceto Senha Gov e Senha Carmens).</p>
          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:6px;">
            <button type="button" id="btnEscolherArquivoImport" class="btn-primario">Selecionar arquivo</button>
          </div>
        `,
        buttons: [{ label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }]
      });
      document.getElementById('btnRestaurarBackupCompleto').addEventListener('click', () => {
        closeModal();
        const fi = document.getElementById('hiddenFullBackupInput');
        fi.value = ''; fi.click();
      });
      document.getElementById('btnImpVerificar').addEventListener('click', () => { closeModal(); verificarArquivoBackup(); });
      document.getElementById('btnEscolherArquivoImport').addEventListener('click', () => {
        const fi = document.getElementById('hiddenFileInput');
        fi.value = ''; fi.click();
      });
    }

    async function handleFileImportSelected(file) {
      if (!file) return;
      const ext = file.name.split('.').pop().toLowerCase();
      let imported = [];
      try {
        if (ext === 'json') {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed) ? parsed : (parsed.pacientes || []);
          imported = arr.map((r, i) => normalizePatientRecord(r, `imp_${Date.now()}_${i}`));
        } else if ((ext === 'xlsx' || ext === 'xls') && typeof XLSX !== 'undefined') {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
          imported = mapSpreadsheetRows(rows);
        } else if (ext === 'csv' || typeof XLSX === 'undefined') {
          const text = await file.text();
          imported = mapSpreadsheetRows(parseCSVText(text));
        } else { showToast('Formato não suportado.'); return; }
      } catch (err) { console.error(err); showToast('Erro ao ler o arquivo.'); return; }

      imported = imported.filter(p => p.nome);
      if (!imported.length) { showToast('Nenhum registro válido com Nome encontrado.'); return; }

      openModal({
        title: `Importar ${imported.length} pacientes?`,
        bodyHTML: `
          <p style="margin:0;">Arquivo lido: <strong>${escapeHTML(file.name)}</strong> (${imported.length} registros).</p>
          <p style="margin:0;">Como deseja aplicar à base atual (${state.patients.length} pacientes)?</p>
          <ul style="margin:4px 0 0 18px; font-size:12.5px; color:var(--texto-secundario);">
            <li><strong>Mesclar:</strong> atualiza pacientes com mesmo CPF/nome e adiciona os novos.</li>
            <li><strong>Substituir:</strong> apaga a base atual e usa apenas o arquivo importado.</li>
          </ul>
        `,
        buttons: [
          { label: 'Mesclar', className: 'btn-primario', onClick: async () => { closeModal(); await aplicarImportacao(imported, 'mesclar', file.name); } },
          { label: 'Substituir', className: 'btn-perigo', onClick: async () => { closeModal(); await aplicarImportacao(imported, 'substituir', file.name); } },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    function mapSpreadsheetRows(rows) {
      return rows.map((row, idx) => {
        const clean = {};
        for (const [k,v] of Object.entries(row)) clean[toUpperPT(k)] = v;
        return normalizePatientRecord({
          nome: clean['NOME PACIENTE'] || clean['NOME'] || '',
          nascimento: clean['NASC PACIENTE'] || clean['NASCIMENTO'] || '',
          identidade: clean['IDENTIDADE'] || clean['RG PACIENTE'] || '',
          cpf: clean['CPF PACIENTE'] || '',
          responsavel_nome: clean['NOME RESPONSAVEL'] || '',
          responsavel_cpf: clean['CPF'] || clean['CPF RESPONSAVEL'] || '',
          responsavel_rg: clean['RG'] || clean['RG RESPONSAVEL'] || '',
          rua: clean['RUA'] || clean['LOGRADOURO'] || clean['ENDEREÇO'] || '',
          numero: clean['NUMERO'] || '',
          complemento: clean['COMPLEMENTO'] || '',
          bairro: clean['BAIRRO'] || '',
          cidade: clean['CIDADE'] || '',
          estado: clean['ESTADO'] || clean['UF'] || '',
          cep: clean['CEP'] || '',
          celular: clean['CELULAR'] || clean['TELEFONE'] || '',
          senha_gov: clean['SENHA GOV'] || '',
          email: clean['EMAIL'] || clean['E-MAIL'] || '',
          senha_carmens: clean['SENHA CARMENS'] || '',
          produto: clean['PRODUTO'] || '',
          medico: clean['MEDICO'] || '',
          crm_medico: clean['CRM MEDICO'] || clean['CRM'] || '',
          posologia: clean['POSOLOGIA'] || '',
          tomadas: clean['TOMADAS'] || '',
          data_compra: clean['DATA COMPRA'] || clean['DATA DA COMPRA'] || '',
          frascos: clean['FRASCOS'] || clean['QTD FRASCOS'] || '',
          validade_anvisa: clean['VALIDADE ANVISA'] || clean['ANVISA VALIDADE'] || clean['VALIDADE DA ANVISA'] || ''
        }, `imp_${Date.now()}_${idx}`);
      });
    }
