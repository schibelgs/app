
    function parseCSVText(text) {
      const clean = text.replace(/^\uFEFF/, '');
      const lines = clean.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) return [];
      const sep = lines[0].includes(';') ? ';' : ',';
      const splitLine = (line) => {
        const res = []; let cur = ''; let q = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (q && line[i+1] === '"') { cur += '"'; i++; }
            else q = !q;
          } else if (ch === sep && !q) { res.push(cur); cur = ''; }
          else cur += ch;
        }
        res.push(cur);
        return res;
      };
      const headers = splitLine(lines[0]);
      return lines.slice(1).map(line => {
        const cols = splitLine(line);
        const obj = {};
        headers.forEach((h, i) => { obj[h] = cols[i] !== undefined ? cols[i] : ''; });
        return obj;
      });
    }

    async function aplicarImportacao(records, modo, filename) {
      pushUndoSnapshot(`Importação (${modo}): ${filename}`);
      if (modo === 'substituir') {
        const antigos = state.patients;
        const pastasUsadas = new Set(records.map(r => r.pasta_docs).filter(Boolean));
        const idsUsados = new Set();
        for (const r of records) {
          const rc = onlyDigits(r.cpf);
          const rn = stripAccents(r.nome);
          const ant = antigos.find(a => (rc && onlyDigits(a.cpf) === rc) || (rn && stripAccents(a.nome) === rn));
          if (!ant) continue;
          herdarCompras(ant, r);
          // Planilhas exportadas sem senhas não devem apagar as senhas já cadastradas
          for (const k of SENSITIVE_FIELDS) if (!r[k] && ant[k]) r[k] = ant[k];
          const semDocs = !r.documentos || !Object.values(r.documentos).some(Boolean);
          if (semDocs && ant.documentos) r.documentos = JSON.parse(JSON.stringify(ant.documentos));
          if (!r.pasta_docs && ant.pasta_docs && !pastasUsadas.has(ant.pasta_docs)) {
            r.pasta_docs = ant.pasta_docs;
            pastasUsadas.add(ant.pasta_docs);
          }
          if (semDocs && ant.id && r.id !== ant.id && !idsUsados.has(ant.id)) r.id = ant.id;
          idsUsados.add(r.id);
        }
        state.patients = records;
      } else {
        for (const inc of records) {
          const incCpf = onlyDigits(inc.cpf);
          const incNome = stripAccents(inc.nome);
          const idx = state.patients.findIndex(p =>
            (incCpf && onlyDigits(p.cpf) === incCpf) || (incNome && stripAccents(p.nome) === incNome)
          );
          if (idx !== -1) {
            const merged = { ...state.patients[idx] };
            for (const k of Object.keys(FIELD_LABELS)) if (inc[k]) merged[k] = inc[k];
            merged.compras = inc.compras;
            herdarCompras(state.patients[idx], merged);
            state.patients[idx] = merged;
          } else state.patients.push(inc);
        }
      }
      garantirCodigos();
      addHistoryEntries([{ paciente: 'IMPORTAÇÃO EM LOTE', campo: modo.toUpperCase(), antigo: filename, novo: `${records.length} REGISTROS` }]);
      const sorted = getFilteredPatients();
      state.selectedId = sorted.length ? sorted[0].id : null;
      persistToBrowser(); updateStatusSaved();
      await writePatientsToFolder(true);
      renderSummaryStats(); renderPatientList(); renderDetailPane();
      await verificarImportacaoPlanilha(records, modo, filename);
    }

    async function verificarImportacaoPlanilha(records, modo, filename) {
      const checks = [];
      const faltando = records.filter(r => {
        const c = onlyDigits(r.cpf), n = stripAccents(r.nome);
        return !state.patients.some(p => (c && onlyDigits(p.cpf) === c) || (n && stripAccents(p.nome) === n));
      });
      checks.push({ ok: faltando.length === 0, titulo: `Registros do arquivo presentes no sistema: ${records.length - faltando.length} de ${records.length}`, detalhe: faltando.length ? `Não encontrados: ${faltando.slice(0, 6).map(r => escapeHTML(r.nome)).join(', ')}${faltando.length > 6 ? '…' : ''}` : (modo === 'mesclar' ? 'Pacientes repetidos (mesmo CPF ou nome) foram atualizados, não duplicados.' : '') });
      checks.push({ ok: null, titulo: `Total no sistema agora: ${state.patients.length} pacientes` });
      try {
        const lb = JSON.parse(localStorage.getItem(STORAGE_KEYS.PATIENTS) || '[]');
        checks.push({ ok: lb.length === state.patients.length, titulo: `Cópia no navegador: ${lb.length} pacientes` });
      } catch { checks.push({ ok: false, titulo: 'Cópia no navegador', detalhe: 'Não foi possível ler a cópia local.' }); }
      if (state.dirHandle) {
        try {
          const lido = JSON.parse(await (await (await abrirArquivoDados(state.dirHandle, ARQ.PACIENTES)).getFile()).text());
          checks.push({ ok: Array.isArray(lido) && lido.length === state.patients.length, titulo: `carmens_pacientes.json na pasta: ${Array.isArray(lido) ? lido.length : 0} pacientes`, detalhe: 'Lido de volta do disco.' });
        } catch { checks.push({ ok: false, titulo: 'carmens_pacientes.json na pasta', detalhe: 'Não consegui ler o arquivo de volta.' }); }
      } else checks.push({ ok: null, titulo: 'Sem pasta principal: dados salvos só no navegador' });
      const tudoOk = !checks.some(c => c.ok === false);
      mostrarRelatorioVerificacao({ titulo: tudoOk ? '✅ Importação concluída e verificada' : '⚠️ Importação com problemas', subtitulo: `${escapeHTML(filename)} · modo ${modo}`, checks });
    }

    function abrirModalConflitoPasta(folderPatients) {
      openModal({
        title: 'carmens_pacientes.json encontrado na pasta',
        bodyHTML: `
          <p style="margin:0;">A pasta possui <strong>${folderPatients.length}</strong> pacientes. A base no navegador tem <strong>${state.patients.length}</strong>. Qual base usar?</p>
        `,
        buttons: [
          { label: `Usar arquivo da pasta (${folderPatients.length})`, className: 'btn-primario', onClick: () => {
              closeModal();
              pushUndoSnapshot('Carregamento de carmens_pacientes.json da pasta');
              state.patients = folderPatients;
              const s = getFilteredPatients();
              state.selectedId = s.length ? s[0].id : null;
              persistToBrowser(); updateStatusSaved();
              renderSummaryStats(); renderPatientList(); renderDetailPane();
              showToast('Dados carregados da pasta.');
              garantirPastasDocsTodos();
            }
          },
          { label: `Manter navegador (${state.patients.length}) e gravar`, className: 'btn-secundario', onClick: async () => { closeModal(); await writePatientsToFolder(true); showToast('Dados gravados na pasta.'); } }
        ]
      });
    }

    /* ==========================================================
       BASE DE MÉDICOS — upload de planilha e sincronização
       Chave de sincronização: CRM
       ========================================================== */
    const CORRECOES_ESPECIALIDADE = { 'NERUROLOGIA': 'NEUROLOGIA' };
    const CAMPOS_MEDICO = [
      ['nome', 'Médico'], ['especialidade', 'Especialidade'], ['telefone', 'Telefone'],
      ['email', 'E-mail'], ['pedidos', 'Pedidos'], ['data', 'Data']
    ];

    function formatarDataMedico(v) {
      if (v === null || v === undefined || v === '') return '';
      const pad = (n) => String(n).padStart(2, '0');
      if (typeof v === 'number' && v > 20000 && v < 80000) {
        const d = new Date(Math.round((v - 25569) * 86400000));
        return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
      }
      const s = String(v).trim();
      let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return `${pad(m[1])}/${pad(m[2])}/${m[3]}`;
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
      return toUpperPT(s);
    }

    function normalizarMedicoRegistro(raw) {
      const espBruta = toUpperPT(raw.especialidade || '');
      const telDig = onlyDigits(raw.telefone);
      const pedRaw = String(raw.pedidos ?? '').replace(/\D/g, '');
      return {
        crm: onlyDigits(raw.crm),
        nome: toUpperPT(raw.nome || ''),
        especialidade: CORRECOES_ESPECIALIDADE[stripAccents(espBruta)] || espBruta,
        telefone: (telDig.length === 10 || telDig.length === 11) ? formatCelular(telDig) : toUpperPT(raw.telefone || ''),
        email: toUpperPT(raw.email || ''),
        pedidos: pedRaw === '' ? '' : parseInt(pedRaw, 10),
        data: formatarDataMedico(raw.data)
      };
    }

    function buscarMedicoPorCrm(crm) {
      const d = onlyDigits(crm);
      if (!d) return null;
      return state.medicos.find(m => m.crm === d) || null;
    }

    function buscarMedicoPorNome(nome) {
      const key = stripAccents(toUpperPT(nome || ''));
      if (!key) return null;
      const hits = state.medicos.filter(m => stripAccents(m.nome) === key);
      return hits.length === 1 ? hits[0] : null;
    }

    function montarMedicoInfoHTML(p) {
      if (!p) return '';
      const temCrm = Boolean(onlyDigits(p.crm_medico));
      const m = temCrm ? buscarMedicoPorCrm(p.crm_medico) : buscarMedicoPorNome(p.medico);
      if (!m) return '';
      const itens = [
        m.especialidade, m.telefone, m.email,
        m.pedidos !== '' && m.pedidos !== undefined ? `${m.pedidos} ${m.pedidos === 1 ? 'pedido' : 'pedidos'}` : ''
      ].filter(Boolean);
      return `<strong>Base de médicos:</strong> <span>${escapeHTML(m.nome)}</span>` +
        (itens.length ? `<span class="mi-item">${itens.map(escapeHTML).join(' · ')}</span>` : '');
    }

    function atualizarMedicoInfo() {
      const el = document.getElementById('medicoInfo');
      if (!el) return;
      const cur = state.isEditing ? state.draft : getSelectedPatient();
      const html = cur ? montarMedicoInfoHTML(cur) : '';
      el.innerHTML = html;
      el.hidden = !html;
    }

    function autoPreencherMedico(origem) {
      if (!state.isEditing || !state.draft) return;
      if (state.medicos.length) {
        if (origem === 'crm_medico') {
          const m = buscarMedicoPorCrm(state.draft.crm_medico);
          if (m && toUpperPT(state.draft.medico) !== m.nome) {
            state.draft.medico = m.nome;
            const inpMed = document.getElementById('input_medico');
            if (inpMed) inpMed.value = m.nome;
            showToast('Médico preenchido pelo CRM.');
          }
        } else if (origem === 'medico' && !onlyDigits(state.draft.crm_medico)) {
          const m = buscarMedicoPorNome(state.draft.medico);
          if (m) {
            state.draft.crm_medico = m.crm;
            const inpCrm = document.getElementById('input_crm_medico');
            if (inpCrm) inpCrm.value = m.crm;
            showToast('CRM preenchido pelo nome do médico.');
          }
        }
      }
      atualizarMedicoInfo();
    }

    /* ---------- leitura da planilha ---------- */
    async function lerTextoArquivo(file) {
      const buf = await file.arrayBuffer();
      let txt = new TextDecoder('utf-8').decode(buf);
      if (txt.includes('�')) txt = new TextDecoder('windows-1252').decode(buf);
      return txt;
    }

    async function lerPlanilhaMedicos(file) {
      const ext = file.name.split('.').pop().toLowerCase();
      if ((ext === 'xlsx' || ext === 'xls') && typeof XLSX !== 'undefined') {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      }
      if (ext === 'csv' || ext === 'txt') return parseCSVText(await lerTextoArquivo(file));
      throw new Error('formato');
    }

    function mapearLinhasMedicos(rows) {
      const porCrm = new Map();
      const avisos = [];
      const ignorados = [];
      rows.forEach((row, idx) => {
        const linha = idx + 2;
        const k = {};
        for (const [key, v] of Object.entries(row)) k[stripAccents(key).replace(/[^A-Z0-9]/g, '')] = v;
        const pick = (...nomes) => {
          for (const n of nomes) if (k[n] !== undefined && k[n] !== '') return k[n];
          return '';
        };
        const espOriginal = toUpperPT(pick('ESPECIALIDADE'));
        const rec = normalizarMedicoRegistro({
          nome: pick('MEDICO', 'NOME', 'NOMEMEDICO'),
          crm: pick('CRM', 'CRMMEDICO'),
          especialidade: espOriginal,
          telefone: pick('TELEFONE', 'CELULAR'),
          email: pick('EMAIL'),
          pedidos: pick('PEDIDOS'),
          data: pick('DATA')
        });
        if (!rec.crm && !rec.nome) return;
        if (!rec.crm) { ignorados.push(`Linha ${linha}: ${rec.nome} — sem CRM.`); return; }
        if (!rec.nome) { ignorados.push(`Linha ${linha}: CRM ${rec.crm} — sem nome do médico.`); return; }

        const rotulo = `Linha ${linha} (${rec.nome})`;
        if (porCrm.has(rec.crm)) avisos.push(`${rotulo}: CRM ${rec.crm} repetido no arquivo; prevalece a última linha.`);
        if (espOriginal && rec.especialidade !== espOriginal) avisos.push(`${rotulo}: especialidade "${espOriginal}" corrigida para "${rec.especialidade}".`);
        if (rec.email && !validarEmail(rec.email)) avisos.push(`${rotulo}: e-mail inválido (${rec.email}).`);
        else if (rec.email.startsWith('.')) avisos.push(`${rotulo}: e-mail começa com ponto (${rec.email}).`);
        const tel = onlyDigits(rec.telefone);
        if (tel) {
          if (tel.length !== 10 && tel.length !== 11) avisos.push(`${rotulo}: telefone com ${tel.length} dígitos (${rec.telefone}).`);
          else if (/(\d)\1{6,}/.test(tel)) avisos.push(`${rotulo}: telefone parece provisório (${rec.telefone}).`);
          else if (tel.length === 11 && tel[2] !== '9') avisos.push(`${rotulo}: celular de 11 dígitos sem 9 após o DDD (${rec.telefone}).`);
        }
        porCrm.set(rec.crm, rec);
      });
      return { registros: Array.from(porCrm.values()), avisos, ignorados };
    }

    /* ---------- comparação / mesclagem ---------- */
    function mesclarMedico(antigo, novo) {
      const out = { ...antigo };
      for (const [k] of CAMPOS_MEDICO) {
        if (novo[k] !== '' && novo[k] !== undefined && novo[k] !== null) out[k] = novo[k];
      }
      return out;
    }

    function compararBaseMedicos(registros) {
      const mapa = new Map(state.medicos.map(m => [m.crm, m]));
      const novos = [], atualizados = [], iguais = [];
      for (const r of registros) {
        const antigo = mapa.get(r.crm);
        if (!antigo) { novos.push(r); mapa.set(r.crm, r); continue; }
        const mesclado = mesclarMedico(antigo, r);
        const difs = CAMPOS_MEDICO
          .filter(([k]) => String(antigo[k] ?? '') !== String(mesclado[k] ?? ''))
          .map(([k, rotulo]) => ({
            campo: rotulo,
            antigo: String(antigo[k] ?? '') || '(vazio)',
            novo: String(mesclado[k] ?? '') || '(vazio)'
          }));
        if (difs.length) atualizados.push({ registro: mesclado, difs }); else iguais.push(antigo);
        mapa.set(r.crm, mesclado);
      }
      const crmsArquivo = new Set(registros.map(r => r.crm));
      const foraDoArquivo = state.medicos.filter(m => !crmsArquivo.has(m.crm));
      const listaFinal = Array.from(mapa.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      return { novos, atualizados, iguais, foraDoArquivo, listaFinal };
    }

    function calcularAjustesPacientes(listaFinal) {
      const porCrm = new Map(listaFinal.map(m => [m.crm, m]));
      const porNome = new Map();
      for (const m of listaFinal) {
        const key = stripAccents(m.nome);
        porNome.set(key, (porNome.get(key) || []).concat(m));
      }
      const ajustes = [];
      for (const p of state.patients) {
        const crm = onlyDigits(p.crm_medico);
        let medico = p.medico, crmNovo = p.crm_medico;
        if (crm && porCrm.has(crm)) {
          medico = porCrm.get(crm).nome;
        } else if (!crm && p.medico) {
          const hits = porNome.get(stripAccents(p.medico));
          if (hits && hits.length === 1) { medico = hits[0].nome; crmNovo = hits[0].crm; }
        }
        if (medico !== p.medico || crmNovo !== p.crm_medico) {
          ajustes.push({ id: p.id, nome: p.nome, medicoAntigo: p.medico, medico, crmAntigo: p.crm_medico, crmNovo });
        }
      }
      return ajustes;
    }

    /* ---------- interface ---------- */
    function abrirModalSincronizarMedicos() {
      if (bloqueadoPorEdicao('sincronizar médicos')) return;
      const n = state.medicos.length;
      const meta = state.medicosMeta || {};
      openModal({
        title: 'Sincronizar base de médicos',
        bodyHTML: `
          <p style="margin:0;">Base atual: <strong>${n}</strong> ${n === 1 ? 'médico' : 'médicos'}.
            ${meta.ultimaSync ? `Última sincronização: ${escapeHTML(meta.ultimaSync)} (${escapeHTML(meta.arquivo || 'arquivo')}).` : 'Nenhuma sincronização feita ainda.'}</p>
          <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">
            Envie a planilha <strong>.csv</strong> ou <strong>.xlsx</strong> com as colunas Medico, CRM, Pedidos, Especialidade, Telefone, Email e Data.
            O <strong>CRM</strong> é a chave: médicos novos são adicionados, os existentes são atualizados e os que não estão no arquivo são mantidos.
            Você confere o resumo antes de aplicar.
          </p>
          <div style="margin-top:6px;">
            <button type="button" id="btnEscolherArquivoMedicos" class="btn-primario">Selecionar planilha de médicos</button>
          </div>
        `,
        buttons: [{ label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }]
      });
      document.getElementById('btnEscolherArquivoMedicos').addEventListener('click', () => {
        const fi = document.getElementById('hiddenMedicosInput');
        fi.value = '';
        fi.click();
      });
    }

    async function handleMedicosFileSelected(file) {
      if (!file) return;
      let rows;
      try { rows = await lerPlanilhaMedicos(file); }
      catch (err) {
        console.error(err);
        showToast(err && err.message === 'formato' ? 'Formato não suportado. Use .csv ou .xlsx.' : 'Erro ao ler o arquivo.');
        return;
      }
      if (!rows.length) { showToast('A planilha está vazia.'); return; }
      const colunas = Object.keys(rows[0]).map(c => stripAccents(c).replace(/[^A-Z0-9]/g, ''));
      if (!colunas.includes('CRM') || !(colunas.includes('MEDICO') || colunas.includes('NOME'))) {
        showToast('Não encontrei as colunas "Medico" e "CRM" na planilha.');
        return;
      }
      const { registros, avisos, ignorados } = mapearLinhasMedicos(rows);
      if (!registros.length) { showToast('Nenhum médico válido (nome + CRM) encontrado.'); return; }

      const cmp = compararBaseMedicos(registros);
      const ajustes = calcularAjustesPacientes(cmp.listaFinal);
      const podePropagar = !state.isEditing;
      const nada = !cmp.novos.length && !cmp.atualizados.length && !(podePropagar && ajustes.length);

      const lista = (arr, max = 12) =>
        `<ul style="margin:4px 0 0 18px; padding:0;">${arr.slice(0, max).map(t => `<li>${escapeHTML(t)}</li>`).join('')}${arr.length > max ? `<li>… e mais ${arr.length - max}</li>` : ''}</ul>`;
      const abrirSe = (qtd) => (qtd <= 12 ? 'open' : '');

      const blocoNovos = cmp.novos.length ? `
        <details class="sync-detalhe" ${abrirSe(cmp.novos.length)}>
          <summary>Médicos novos (${cmp.novos.length})</summary>
          <table class="diff-table">
            <thead><tr><th>CRM</th><th>Médico</th><th>Especialidade</th><th>Telefone</th></tr></thead>
            <tbody>${cmp.novos.map(m => `<tr><td>${escapeHTML(m.crm)}</td><td><strong>${escapeHTML(m.nome)}</strong></td><td>${escapeHTML(m.especialidade || '—')}</td><td>${escapeHTML(m.telefone || '—')}</td></tr>`).join('')}</tbody>
          </table>
        </details>` : '';

      const linhasAtual = cmp.atualizados.flatMap(a => a.difs.map(d => ({ nome: a.registro.nome, ...d })));
      const blocoAtualizados = cmp.atualizados.length ? `
        <details class="sync-detalhe" ${abrirSe(linhasAtual.length)}>
          <summary>Médicos atualizados (${cmp.atualizados.length})</summary>
          <table class="diff-table">
            <thead><tr><th>Médico</th><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead>
            <tbody>${linhasAtual.map(l => `<tr><td><strong>${escapeHTML(l.nome)}</strong></td><td>${escapeHTML(l.campo)}</td><td class="diff-old">${escapeHTML(l.antigo)}</td><td class="diff-new">${escapeHTML(l.novo)}</td></tr>`).join('')}</tbody>
          </table>
        </details>` : '';

      let blocoPacientes = '';
      if (ajustes.length) {
        const tabAjustes = `
          <table class="diff-table">
            <thead><tr><th>Paciente</th><th>Médico</th><th>CRM</th></tr></thead>
            <tbody>${ajustes.slice(0, 50).map(a => {
              const cel = (antigo, novo) => antigo === novo ? '—' : `<span class="diff-old">${escapeHTML(antigo || '(vazio)')}</span> <span class="diff-new">${escapeHTML(novo || '(vazio)')}</span>`;
              return `<tr><td><strong>${escapeHTML(a.nome)}</strong></td><td>${cel(a.medicoAntigo, a.medico)}</td><td>${cel(a.crmAntigo, a.crmNovo)}</td></tr>`;
            }).join('')}</tbody>
          </table>${ajustes.length > 50 ? `<p style="margin:4px 0 0; font-size:12px; color:var(--texto-secundario);">… e mais ${ajustes.length - 50} fichas.</p>` : ''}`;
        blocoPacientes = podePropagar ? `
          <label style="display:flex; gap:8px; align-items:flex-start; font-size:12.5px;">
            <input type="checkbox" id="chkPropagarMedicos" checked style="margin-top:3px;" />
            <span><strong>Padronizar as fichas dos pacientes</strong> (${ajustes.length} ${ajustes.length === 1 ? 'ficha' : 'fichas'}): usa o nome do médico da base quando o CRM coincide e preenche o CRM quando só o nome está cadastrado.</span>
          </label>
          <details class="sync-detalhe"><summary>Ver ajustes nas fichas</summary>${tabAjustes}</details>` : `
          <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">${ajustes.length} ${ajustes.length === 1 ? 'ficha poderia' : 'fichas poderiam'} ser padronizada(s), mas há uma edição em andamento. Salve ou cancele a edição e sincronize novamente para aplicar.</p>`;
      }

      openModal({
        title: 'Sincronizar base de médicos',
        large: true,
        bodyHTML: `
          <p style="margin:0;">Arquivo lido: <strong>${escapeHTML(file.name)}</strong> — ${rows.length} ${rows.length === 1 ? 'linha' : 'linhas'}, ${registros.length} ${registros.length === 1 ? 'médico válido' : 'médicos válidos'}.</p>
          <div class="sync-resumo">
            <div class="sync-card ${cmp.novos.length ? 'destaque' : ''}"><strong>${cmp.novos.length}</strong><span>Novos</span></div>
            <div class="sync-card ${cmp.atualizados.length ? 'destaque' : ''}"><strong>${cmp.atualizados.length}</strong><span>Atualizados</span></div>
            <div class="sync-card"><strong>${cmp.iguais.length}</strong><span>Sem alteração</span></div>
            <div class="sync-card"><strong>${ignorados.length}</strong><span>Ignorados</span></div>
          </div>
          ${nada ? `<p style="margin:0; color:var(--ok-texto); font-weight:500;">A base já está igual à planilha. Nada a aplicar.</p>` : ''}
          ${cmp.foraDoArquivo.length ? `<p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">${cmp.foraDoArquivo.length} ${cmp.foraDoArquivo.length === 1 ? 'médico já cadastrado não consta' : 'médicos já cadastrados não constam'} no arquivo e ${cmp.foraDoArquivo.length === 1 ? 'será mantido' : 'serão mantidos'}.</p>` : ''}
          ${ignorados.length ? `<div class="validation-banner"><strong>Linhas ignoradas (${ignorados.length}):</strong>${lista(ignorados)}</div>` : ''}
          ${avisos.length ? `<div class="validation-banner"><strong>Pontos de atenção nos dados (${avisos.length}):</strong>${lista(avisos, 15)}</div>` : ''}
          ${blocoNovos}
          ${blocoAtualizados}
          ${blocoPacientes}
        `,
        buttons: nada
          ? [{ label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }]
          : [
              { label: 'Aplicar sincronização', className: 'btn-destaque', onClick: async () => {
                  const chk = document.getElementById('chkPropagarMedicos');
                  const propagar = podePropagar && Boolean(chk && chk.checked);
                  closeModal();
                  await aplicarSincronizacaoMedicos({ listaFinal: cmp.listaFinal, resumo: { novos: cmp.novos.length, atualizados: cmp.atualizados.length }, ajustes, propagar, arquivo: file.name });
                }
              },
              { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
            ]
      });
    }

    async function aplicarSincronizacaoMedicos({ listaFinal, resumo, ajustes, propagar, arquivo }) {
      pushUndoSnapshot(`Sincronização de médicos: ${arquivo}`, { includeMedicos: true });
      state.medicos = listaFinal;
      state.medicosMeta = { arquivo, ultimaSync: new Date().toLocaleString('pt-BR'), total: listaFinal.length };

      const entradas = [{
        paciente: 'SINCRONIZAÇÃO DE MÉDICOS', campo: 'ARQUIVO', antigo: arquivo,
        novo: `${resumo.novos} NOVOS · ${resumo.atualizados} ATUALIZADOS · ${listaFinal.length} NA BASE`
      }];
      let fichas = 0;
      if (propagar) {
        for (const a of ajustes) {
          const p = state.patients.find(x => x.id === a.id);
          if (!p) continue;
          let mudou = false;
          if (a.medico !== p.medico) {
            entradas.push({ paciente: p.nome, campo: FIELD_LABELS.medico, antigo: p.medico || '(vazio)', novo: a.medico });
            p.medico = a.medico; mudou = true;
          }
          if (a.crmNovo !== p.crm_medico) {
            entradas.push({ paciente: p.nome, campo: FIELD_LABELS.crm_medico, antigo: p.crm_medico || '(vazio)', novo: a.crmNovo });
            p.crm_medico = a.crmNovo; mudou = true;
          }
          if (mudou) fichas++;
        }
      }
      addHistoryEntries(entradas);
      persistToBrowser();
      updateStatusSaved();
      await writePatientsToFolder(true);
      renderSummaryStats(); renderPatientList(); renderDetailPane();
      showToast(`Médicos sincronizados: ${resumo.novos} novos, ${resumo.atualizados} atualizados${propagar ? `, ${fichas} fichas ajustadas` : ''}.`);
    }

    /* ---------- cadastro individual (23/12/2026, pedido do usuário) ----------
       Mesma base da planilha: a sincronização continua atualizando pelo CRM
       e mantém os médicos cadastrados aqui que não estiverem no arquivo. */
    function validarNovoMedico(raw) {
      const erros = {};
      const rec = normalizarMedicoRegistro(raw);
      if (!rec.crm) erros.crm = 'Informe o CRM (só números).';
      else {
        const existente = buscarMedicoPorCrm(rec.crm);
        if (existente) erros.crm = `CRM já cadastrado para ${existente.nome}.`;
      }
      if (!rec.nome) erros.nome = 'Informe o nome do médico.';
      const tel = onlyDigits(raw.telefone);
      if (String(raw.telefone || '').trim() && tel.length !== 10 && tel.length !== 11) erros.telefone = 'Informe o DDD e o número (10 ou 11 dígitos).';
      if (!validarEmail(rec.email)) erros.email = 'E-mail inválido.';
      return { rec, erros };
    }

    function abrirModalNovoMedico({ daFicha = false } = {}) {
      const ficha = daFicha ? (state.isEditing ? state.draft : getSelectedPatient()) : null;
      // Aproveita o que já está na ficha, se esse médico ainda não estiver na base
      const naBase = ficha && (buscarMedicoPorCrm(ficha.crm_medico) || (!onlyDigits(ficha.crm_medico) && buscarMedicoPorNome(ficha.medico)));
      const ini = ficha && !naBase ? { crm: onlyDigits(ficha.crm_medico), nome: toUpperPT(ficha.medico || '') } : { crm: '', nome: '' };
      const especialidades = [...new Set(state.medicos.map(m => m.especialidade).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const campo = (id, rotulo, attrs = '') => `
        <div class="field-group">
          <label class="field-label" for="novoMed_${id}"><span>${rotulo}</span></label>
          <input type="text" id="novoMed_${id}" class="field-input" autocomplete="off" ${attrs} />
          <div id="novoMedErro_${id}" class="field-error-msg" role="alert"></div>
        </div>`;
      const CAMPOS = ['crm', 'nome', 'especialidade', 'telefone', 'email'];
      let salvando = false, nomeRepetidoAceito = '';

      const salvar = async () => {
        if (salvando) return;
        const raw = Object.fromEntries(CAMPOS.map(k => [k, document.getElementById(`novoMed_${k}`).value]));
        const { rec, erros } = validarNovoMedico(raw);
        const chave = `${rec.crm}|${rec.nome}`;
        if (!Object.keys(erros).length && nomeRepetidoAceito !== chave) {
          const igual = state.medicos.find(m => stripAccents(m.nome) === stripAccents(rec.nome));
          if (igual) {
            erros.nome = `Já existe com o CRM ${igual.crm}. Se for outro médico, clique em Cadastrar de novo.`;
            nomeRepetidoAceito = chave;
          }
        }
        for (const k of CAMPOS) {
          document.getElementById(`novoMedErro_${k}`).textContent = erros[k] || '';
          document.getElementById(`novoMed_${k}`).classList.toggle('invalido', Boolean(erros[k]));
        }
        const primeiro = CAMPOS.find(k => erros[k]);
        if (primeiro) { document.getElementById(`novoMed_${primeiro}`).focus(); return; }
        salvando = true;
        closeModal();
        await cadastrarMedico(rec, { usarNaFicha: daFicha && state.isEditing });
      };

      openModal({
        title: 'Novo médico',
        bodyHTML: `
          <div class="fields-row">
            ${campo('crm', 'CRM *', `inputmode="numeric" maxlength="15" value="${escapeHTML(ini.crm)}"`)}
            ${campo('nome', 'Nome do médico *', `style="text-transform:uppercase" value="${escapeHTML(ini.nome)}"`)}
          </div>
          <div class="fields-row cols-1">
            ${campo('especialidade', 'Especialidade', 'style="text-transform:uppercase" list="novoMedEspecialidades"')}
            <datalist id="novoMedEspecialidades">${especialidades.map(e => `<option value="${escapeHTML(e)}"></option>`).join('')}</datalist>
          </div>
          <div class="fields-row">
            ${campo('telefone', 'Telefone', 'inputmode="tel" maxlength="20" placeholder="(77) 99999-9999"')}
            ${campo('email', 'E-mail', 'inputmode="email"')}
          </div>`,
        buttons: [
          { label: 'Cadastrar médico', className: 'btn-primario', onClick: salvar },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
      for (const k of CAMPOS) {
        document.getElementById(`novoMed_${k}`).addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); salvar(); }
        });
      }
    }

    async function cadastrarMedico(rec, { usarNaFicha = false } = {}) {
      pushUndoSnapshot(`Novo médico: ${rec.nome}`, { includeMedicos: true });
      state.medicos = [...state.medicos, rec].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      state.medicosMeta = { ...state.medicosMeta, total: state.medicos.length };
      addHistoryEntries([{ paciente: 'BASE DE MÉDICOS', campo: 'NOVO MÉDICO', antigo: '(vazio)', novo: `${rec.nome} · CRM ${rec.crm}` }]);
      persistToBrowser();

      if (usarNaFicha && state.isEditing && state.draft) {
        state.draft.medico = rec.nome;
        state.draft.crm_medico = rec.crm;
        const iMed = document.getElementById('input_medico'), iCrm = document.getElementById('input_crm_medico');
        if (iMed) iMed.value = rec.nome;
        if (iCrm) iCrm.value = rec.crm;
        atualizarValidacaoVisualCampos();
      }
      atualizarMedicoInfo();
      updateStatusSaved();
      const gravou = await writePatientsToFolder(true);
      renderSummaryStats();
      if (!state.isEditing) renderDetailPane();
      else if (hasPendingChanges()) updateStatusUnsaved(); // a ficha aberta continua sem salvar
      showToast(`Médico cadastrado: ${rec.nome} (CRM ${rec.crm}).${usarNaFicha ? ' Já está na ficha; salve a ficha para confirmar.' : ''}${state.dirHandle && !gravou ? ' Atenção: não consegui gravar na pasta, ficou só neste navegador.' : ''}`);
    }

    /* ---------- pasta local ---------- */
    async function writeMedicosToFolder() {
      if (!state.dirHandle || !state.medicos.length) return false;
      if (state.medicosPastaLida !== state.dirHandle) await juntarMedicosDaPasta(state.dirHandle);
      try {
        const fh = await state.dirHandle.getFileHandle(ARQ.MEDICOS, { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify({ meta: state.medicosMeta, lista: state.medicos }, null, 2));
        await w.close();
        return true;
      } catch (e) { console.warn('Falha ao gravar carmens_medicos.json', e); return false; }
    }

    async function readMedicosFromFolder(handle) {
      try {
        const ok = await verifyPermission(handle, 'readwrite', false);
        if (!ok) return null;
        await migrarNomesAntigos(handle);
        const fh = await abrirArquivoDados(handle, ARQ.MEDICOS);
        const parsed = JSON.parse(await (await fh.getFile()).text());
        const lista = (Array.isArray(parsed) ? parsed : (parsed.lista || []))
          .map(normalizarMedicoRegistro).filter(m => m.crm && m.nome);
        return { meta: Array.isArray(parsed) ? {} : (parsed.meta || {}), lista };
      } catch { return null; }
    }

    /* 23/12/2026: junta os médicos da pasta que faltam neste navegador (chave: CRM).
       Sem isso, um médico cadastrado em um computador seria apagado do arquivo
       quando outro computador, com a lista antiga, gravasse por cima. */
    async function juntarMedicosDaPasta(handle) {
      const r = await readMedicosFromFolder(handle);
      if (!r) return;
      state.medicosPastaLida = handle;
      const crms = new Set(state.medicos.map(m => m.crm));
      const faltam = r.lista.filter(m => !crms.has(m.crm));
      if (!faltam.length) return;
      const vazia = !state.medicos.length;
      state.medicos = [...state.medicos, ...faltam].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      state.medicosMeta = { ...(vazia ? r.meta : state.medicosMeta), total: state.medicos.length };
      // Grava só os médicos: persistToBrowser() mudaria a data usada na conferência de pacientes
      safeSetLocalStorage(STORAGE_KEYS.MEDICOS, JSON.stringify({ meta: state.medicosMeta, lista: state.medicos }));
      renderSummaryStats();
      if (state.isEditing) atualizarMedicoInfo(); else renderDetailPane();
      showToast(vazia ? `Base de médicos carregada da pasta (${faltam.length}).` : `Médicos novos carregados da pasta: ${faltam.length}.`);
    }

    /* ==========================================================
       EXPORTAÇÃO
       ========================================================== */
    function getTodayDateString() {
      const now = new Date();
      const pad = n => String(n).padStart(2,'0');
      return `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
    }


    /* ==========================================================
       BACKUP COMPLETO / RESTAURAÇÃO INTEGRAL — ZIP
       Inclui cadastros, médicos, histórico, configurações, chaves
       locais e todos os arquivos existentes nas pastas de documentos.
       ========================================================== */
    /* ==========================================================
       VERIFICAÇÃO DE BACKUP E IMPORTAÇÃO
       Depois de gerar/restaurar, o sistema relê o que foi gravado e confere item por item.
       ========================================================== */
    const CHAVE_ULTIMO_BACKUP = 'pac_db_v1_ultimo_backup';

    async function hashHex(dados) {
      try {
        const buf = dados instanceof Blob ? await dados.arrayBuffer() : (typeof dados === 'string' ? new TextEncoder().encode(dados) : dados);
        const h = await crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
      } catch { return null; }
    }

    function mostrarRelatorioVerificacao({ titulo, subtitulo = '', checks, detalhes = '', botoes = [] }) {
      const falhas = checks.filter(c => c.ok === false).length;
      const icone = (c) => c.ok === true ? '✅' : c.ok === false ? '❌' : 'ℹ️';
      openModal({
        title: titulo,
        large: true,
        bodyHTML: `<div class="vf-banner ${falhas ? 'erro' : 'ok'}">
            <span>${falhas ? '⚠️' : '✅'}</span>
            <div><strong>${falhas ? `Atenção: ${falhas} item(ns) não conferiram` : 'Tudo conferido — operação feita corretamente'}</strong>${subtitulo ? `<small>${subtitulo}</small>` : ''}</div>
          </div>
          <ul class="vf-lista">${checks.map(c => `<li class="${c.ok === false ? 'falha' : c.ok === true ? 'ok' : 'info'}"><span>${icone(c)}</span><div><b>${escapeHTML(c.titulo)}</b>${c.detalhe ? `<small>${c.detalhe}</small>` : ''}</div></li>`).join('')}</ul>
          ${detalhes ? `<details class="vf-detalhes"><summary>Ver lista detalhada</summary>${detalhes}</details>` : ''}`,
        buttons: [...botoes, { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }]
      });
    }

    /* Abre um .zip de backup e confere o conteúdo contra o manifesto (e, se dado, contra o esperado) */
    async function verificarBackupZip(fonte, esperado = null) {
      const checks = [];
      let zip, manifest = null, pacote = null;
      try { zip = await JSZip.loadAsync(fonte); checks.push({ ok: true, titulo: 'O arquivo .zip abre sem erro' }); }
      catch { checks.push({ ok: false, titulo: 'O arquivo .zip abre sem erro', detalhe: 'Arquivo corrompido ou não é um ZIP.' }); return { checks }; }
      try {
        manifest = JSON.parse(await zip.file('manifest.json').async('text'));
        const okFmt = manifest.formato === 'cadastro-pacientes-backup-completo';
        checks.push({ ok: okFmt, titulo: 'Manifesto do backup', detalhe: okFmt ? `Gerado em ${escapeHTML(new Date(manifest.criado_em).toLocaleString('pt-BR'))}` : 'Formato não reconhecido.' });
      } catch { checks.push({ ok: false, titulo: 'Manifesto do backup', detalhe: 'manifest.json ausente ou ilegível.' }); }
      try {
        const txt = await zip.file('dados/app-state.json').async('text');
        pacote = JSON.parse(txt);
        if (manifest && manifest.hash_dados) {
          const h = await hashHex(txt);
          checks.push({ ok: h === null ? null : h === manifest.hash_dados, titulo: 'Dados do sistema íntegros (assinatura SHA-256)', detalhe: h === null ? 'Não foi possível calcular a assinatura neste navegador.' : h === manifest.hash_dados ? 'A assinatura confere com a gravada no backup.' : 'A assinatura NÃO confere: os dados podem ter sido alterados ou corrompidos.' });
        } else checks.push({ ok: true, titulo: 'Dados do sistema legíveis' });
      } catch { checks.push({ ok: false, titulo: 'Dados do sistema legíveis', detalhe: 'dados/app-state.json ausente ou ilegível.' }); return { checks, zip, manifest }; }

      const nPac = (pacote.pacientes || []).length, nMed = (pacote.medicos || []).length;
      const espPac = esperado ? esperado.pacientes : manifest && manifest.total_pacientes;
      const espMed = esperado ? esperado.medicos : manifest && manifest.total_medicos;
      checks.push({ ok: espPac === undefined || espPac === null ? null : nPac === espPac, titulo: `Pacientes: ${nPac}`, detalhe: espPac !== undefined && espPac !== null ? (nPac === espPac ? `Confere com ${espPac} ${esperado ? 'cadastrados no sistema' : 'do manifesto'}.` : `Esperado ${espPac}.`) : '' });
      checks.push({ ok: espMed === undefined || espMed === null ? null : nMed === espMed, titulo: `Médicos: ${nMed}`, detalhe: espMed !== undefined && espMed !== null && nMed !== espMed ? `Esperado ${espMed}.` : '' });
      checks.push({ ok: null, titulo: `Histórico: ${(pacote.historico || []).length} registro(s) · Configurações: ${Object.keys(pacote.localStorage || {}).length} item(ns)`, detalhe: 'Inclui tema, PIN, comissões, modelos de mensagem e anexos pequenos.' });

      /* Documentos: confere cada arquivo listado (nome e tamanho) */
      const linhas = [];
      if (manifest && Array.isArray(manifest.arquivos)) {
        let ok = 0;
        for (const a of manifest.arquivos) {
          const f = zip.file(a.caminho);
          let tam = null;
          if (f) { try { tam = (await f.async('uint8array')).length; } catch {} }
          const bate = tam === a.bytes;
          if (bate) ok++;
          linhas.push(`<tr class="${bate ? '' : 'vf-ruim'}"><td>${escapeHTML(a.caminho)}</td><td>${formatBytes(a.bytes)}</td><td>${bate ? '✅' : tam === null ? '❌ ausente' : `❌ ${formatBytes(tam)}`}</td></tr>`);
        }
        checks.push({ ok: ok === manifest.arquivos.length, titulo: `Documentos e arquivos: ${ok} de ${manifest.arquivos.length} conferidos`, detalhe: 'Cada arquivo foi aberto e o tamanho comparado com o original.' });
      } else {
        const docs = Object.keys(zip.files).filter(c => c.startsWith('documentos/') && !zip.files[c].dir).length;
        const esp = manifest ? manifest.anexos_em_pastas : null;
        checks.push({ ok: esp === null || esp === undefined ? null : docs >= esp, titulo: `Documentos no ZIP: ${docs}`, detalhe: 'Backup antigo, sem lista de arquivos: conferida só a quantidade.' });
      }
      const pastasZip = new Set(Object.keys(zip.files).filter(c => c.startsWith('documentos/')).map(c => c.split('/')[1]).filter(Boolean));
      const semPasta = (pacote.pacientes || []).filter(p => p.pasta_docs && !pastasZip.has(p.pasta_docs));
      checks.push({ ok: semPasta.length === 0, titulo: `Pastas individuais: ${(pacote.pacientes || []).length - semPasta.length} de ${(pacote.pacientes || []).length}`, detalhe: semPasta.length ? `Faltando: ${semPasta.slice(0, 5).map(p => escapeHTML(p.pasta_docs)).join(', ')}${semPasta.length > 5 ? '…' : ''}` : 'Todo paciente tem sua pasta no backup.' });
      const detalhes = linhas.length ? `<div class="vf-tabela"><table class="av-tabela"><thead><tr><th>Arquivo</th><th>Tamanho</th><th>Conferência</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>` : '';
      return { checks, zip, manifest, pacote, detalhes };
    }

    function textoUltimoBackup() {
      let u = null;
      try { u = JSON.parse(localStorage.getItem(CHAVE_ULTIMO_BACKUP)); } catch {}
      if (!u) return 'Nenhum backup verificado ainda.';
      return `Último backup: ${new Date(u.data).toLocaleString('pt-BR')} · ${u.ok ? '✅ verificado' : '⚠️ com problemas'} · ${u.pacientes} pacientes, ${u.arquivos} arquivos (${escapeHTML(u.nome)})`;
    }

    /* Escolher um .zip qualquer e verificar sem restaurar */
    function verificarArquivoBackup() {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.backup,.zip';
      inp.addEventListener('change', async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        if (typeof JSZip === 'undefined') { showToast('A biblioteca de compactação não carregou.'); return; }
        showToast('Verificando o backup…');
        const r = await verificarBackupZip(f);
        mostrarRelatorioVerificacao({ titulo: '🔍 Verificação do backup', subtitulo: `${escapeHTML(f.name)} · ${formatBytes(f.size)} · nada foi alterado no sistema`, checks: r.checks, detalhes: r.detalhes });
      });
      inp.click();
    }

    async function gerarBackupCompletoZIP() {
      if (typeof JSZip === 'undefined') {
        showToast('A biblioteca de compactação não carregou. Recarregue a página (Ctrl+F5) e tente novamente.');
        return;
      }
      if (state.isEditing && hasPendingChanges()) {
        showToast('Salve ou cancele a edição antes de gerar o backup.');
        return;
      }

      const zip = new JSZip();
      const agora = new Date().toISOString();
      const localStorageCompleto = {};
      for (let i = 0; i < localStorage.length; i++) {
        const chave = localStorage.key(i);
        if (chave && chave.startsWith('pac_db_v1_')) {
          localStorageCompleto[chave] = localStorage.getItem(chave);
        }
      }

      const appState = {
        formato: 'cadastro-pacientes-backup-completo',
        versao: 1,
        criado_em: agora,
        pacientes: state.patients,
        medicos: state.medicos,
        medicosMeta: state.medicosMeta,
        historico: state.history,
        desfazer: state.undoStack,
        tema: state.tema,
        localStorage: localStorageCompleto
      };
      const textoEstado = JSON.stringify(appState, null, 2);
      zip.file('dados/app-state.json', textoEstado);
      const listaArquivos = []; /* caminho + tamanho de cada arquivo, para conferência */
      zip.file('dados/LEIA-ME.txt',
        'BACKUP COMPLETO DO CADASTRO DE PACIENTES\n' +
        `Gerado em: ${new Date(agora).toLocaleString('pt-BR')}\n` +
        `Pacientes: ${state.patients.length}\n` +
        `Médicos: ${state.medicos.length}\n\n` +
        'Contém os dados do sistema e os arquivos encontrados na pasta documentos.\n' +
        'Para restaurar, abra o sistema, escolha Importar e depois Restaurar backup completo (.zip).\n' +
        'A restauração substitui os dados atuais. Guarde este arquivo em local seguro.\n'
      );

      // Copia também arquivos que estejam armazenados no navegador (documentos pequenos).
      let anexosNavegador = 0;
      for (const p of state.patients) {
        const docs = p.documentos || {};
        for (const [tipo, meta] of Object.entries(docs)) {
          if (!meta) continue;
          const dataUrl = localStorage.getItem(chaveDocNavegador(p.id, tipo));
          if (dataUrl) {
            const cam = `documentos_navegador/${encodeURIComponent(p.id)}/${encodeURIComponent(tipo)}__${meta.arquivo || 'anexo'}.dataurl`;
            zip.file(cam, dataUrl);
            listaArquivos.push({ caminho: cam, bytes: new TextEncoder().encode(dataUrl).length });
            anexosNavegador++;
          }
        }
      }

      // Garante no ZIP uma pasta individual para cada paciente, mesmo quando ainda está vazia.
      for (const paciente of state.patients) {
        zip.folder(`documentos/${pastaDocsPaciente(paciente)}/`);
      }

      // Copia a árvore física inteira de documentos, preservando as subpastas por paciente.
      let arquivosPasta = 0, faltouDocumento = false;
      if (state.dirHandle) {
        try {
          if (!(await verifyPermission(state.dirHandle, 'readwrite', true))) throw new Error('Permissão de leitura negada');
          const rootDocs = await state.dirHandle.getDirectoryHandle('documentos');
          for await (const [nomePasta, entry] of rootDocs.entries()) {
            if (entry.kind !== 'directory') continue;
            const dirPaciente = await rootDocs.getDirectoryHandle(nomePasta);
            for await (const [nomeArquivo, arquivoEntry] of dirPaciente.entries()) {
              if (arquivoEntry.kind !== 'file') continue;
              const file = await arquivoEntry.getFile();
              const bytes = await file.arrayBuffer();
              zip.file(`documentos/${nomePasta}/${nomeArquivo}`, bytes);
              listaArquivos.push({ caminho: `documentos/${nomePasta}/${nomeArquivo}`, bytes: bytes.byteLength });
              arquivosPasta++;
            }
          }
        } catch (err) {
          faltouDocumento = true;
          console.warn('Não foi possível ler todas as pastas de documentos:', err);
          showToast('Atenção: não foi possível ler uma ou mais pastas. Confira se a pasta principal está autorizada.');
        }

        // Arquivos JSON auxiliares que também fazem parte da pasta de trabalho.
        for (const nome of [ARQ.PACIENTES, ARQ.MEDICOS, ARQ.COMISSOES]) {
          try {
            const fh = await abrirArquivoDados(state.dirHandle, nome);
            const file = await fh.getFile();
            const bytes = await file.arrayBuffer();
            zip.file(`arquivos_sistema/${nome}`, bytes);
            listaArquivos.push({ caminho: `arquivos_sistema/${nome}`, bytes: bytes.byteLength });
          } catch {}
        }
      }

      const manifest = {
        formato: 'cadastro-pacientes-backup-completo',
        versao: 1,
        criado_em: agora,
        total_pacientes: state.patients.length,
        total_medicos: state.medicos.length,
        anexos_em_pastas: arquivosPasta,
        anexos_no_navegador: anexosNavegador,
        inclui_historico: true,
        inclui_configuracoes: true,
        hash_dados: await hashHex(textoEstado),
        arquivos: listaArquivos
      };
      zip.file('manifest.json', JSON.stringify(manifest, null, 2));

      try {
        showToast('Preparando backup completo. Aguarde...');
        const blob = await zip.generateAsync({
          type: 'blob',
          compression: 'DEFLATE',
          compressionOptions: { level: 5 }
        });
        const h = new Date(), nomeZip = `carmens_backup_completo_${getTodayDateString()}_${String(h.getHours()).padStart(2, '0')}h${String(h.getMinutes()).padStart(2, '0')}.backup`;
        const salvo = await baixarArquivo(nomeZip, blob, 'backups'); // 14/12/2026: na pasta carmens/backups
        salvo.incompleto = faltouDocumento;
        await verificarBackupGerado(blob, salvo, { pacientes: state.patients.length, medicos: state.medicos.length });
      } catch (err) {
        console.error('Erro ao gerar backup completo:', err);
        showToast('Não foi possível gerar o backup completo. Verifique o espaço disponível.');
      }
    }

    /* Relê o backup recém-gerado (do disco, quando salvo na pasta) e mostra a conferência */
    async function verificarBackupGerado(blob, salvo, esperado) {
      showToast('Conferindo o backup gerado…');
      const checks = [];
      let fonte = blob;
      const hGerado = await hashHex(blob);
      if (salvo && salvo.onde === 'pasta') {
        try {
          const dirBk = salvo.sub ? await state.dirHandle.getDirectoryHandle(salvo.sub) : state.dirHandle;
          const f = await (await dirBk.getFileHandle(salvo.nome)).getFile();
          const hDisco = await hashHex(f);
          const igual = f.size === blob.size && (hGerado === null || hDisco === hGerado);
          checks.push({ ok: igual, titulo: `Arquivo gravado no computador: ${escapeHTML(state.dirHandle.name)}/${salvo.sub ? salvo.sub + '/' : ''}${escapeHTML(salvo.nome)}`, detalhe: igual ? `${formatBytes(f.size)} — lido de volta do disco e idêntico ao gerado.` : 'O arquivo no disco é diferente do gerado. Gere o backup de novo.' });
          fonte = f;
        } catch { checks.push({ ok: false, titulo: 'Arquivo gravado no computador', detalhe: 'Não consegui ler o arquivo de volta da pasta.' }); }
      } else {
        checks.push({ ok: null, titulo: `Download iniciado: ${escapeHTML(salvo ? salvo.nome : '')} (${formatBytes(blob.size)})`, detalhe: 'Sem pasta principal, o arquivo vai para Downloads e o sistema não consegue relê-lo de lá. A conferência abaixo foi feita no arquivo gerado. Para conferir o que ficou salvo, use "Verificar um backup".' });
      }
      const r = await verificarBackupZip(fonte, esperado);
      const todos = [...checks, ...r.checks];
      const ok = !todos.some(c => c.ok === false);
      /* Fica só o último backup completo (14/12/2026): só apaga o anterior se este foi gravado e conferido */
      if (salvo && salvo.sub && window.SCHIBELGS_PASTA) {
        const limpo = ok && !salvo.incompleto ? await SCHIBELGS_PASTA.apagarAnteriores(await state.dirHandle.getDirectoryHandle(salvo.sub), salvo.nome, 'carmens_backup_completo_', 'backup') : 'Os anteriores foram guardados, porque este backup não ficou completo.';
        if (limpo) todos.push({ ok: null, titulo: 'Backup anterior', detalhe: limpo });
      }
      const nArq = r.manifest && Array.isArray(r.manifest.arquivos) ? r.manifest.arquivos.length : 0;
      safeSetLocalStorage(CHAVE_ULTIMO_BACKUP, JSON.stringify({ data: new Date().toISOString(), nome: salvo ? salvo.nome : '', ok, pacientes: esperado.pacientes, arquivos: nArq, tamanho: blob.size }));
      addHistoryEntries([{ paciente: 'SISTEMA', campo: 'BACKUP COMPLETO', antigo: salvo ? salvo.nome : '', novo: ok ? 'GERADO E VERIFICADO' : 'GERADO COM PROBLEMAS' }]);
      persistToBrowser();
      mostrarRelatorioVerificacao({
        titulo: ok ? '✅ Backup gerado e verificado' : '⚠️ Backup gerado com problemas',
        subtitulo: `${esperado.pacientes} pacientes · ${nArq} arquivos · ${formatBytes(blob.size)}${hGerado ? ` · assinatura ${hGerado.slice(0, 12)}…` : ''}`,
        checks: todos, detalhes: r.detalhes,
        botoes: [{ label: '🔍 Verificar de novo', className: 'btn-secundario', onClick: () => verificarBackupGerado(blob, salvo, esperado) }]
      });
    }

    async function restaurarBackupCompletoZIP(file) {
      if (typeof JSZip === 'undefined') {
        showToast('A biblioteca de restauração não carregou. Recarregue a página (Ctrl+F5) e tente novamente.');
        return;
      }
      if (bloqueadoPorEdicao('restaurar backup')) return;
      if (hasPendingChanges()) {
        abrirModalAlteracoesPendentes(() => restaurarBackupCompletoZIP(file));
        return;
      }
      let zip;
      let pacote;
      try {
        zip = await JSZip.loadAsync(file);
        const manifestFile = zip.file('manifest.json');
        const stateFile = zip.file('dados/app-state.json');
        if (!manifestFile || !stateFile) throw new Error('Este ZIP não é um backup completo válido.');
        const manifest = JSON.parse(await manifestFile.async('text'));
        if (manifest.formato !== 'cadastro-pacientes-backup-completo') throw new Error('Formato de backup não reconhecido.');
        pacote = JSON.parse(await stateFile.async('text'));
        if (pacote.formato !== 'cadastro-pacientes-backup-completo' || !Array.isArray(pacote.pacientes)) {
          throw new Error('Dados internos do backup inválidos.');
        }
      } catch (err) {
        console.error(err);
        showToast(err.message || 'Não foi possível abrir o arquivo ZIP.');
        return;
      }

      if (!('showDirectoryPicker' in window)) {
        showToast('Para restaurar também as pastas e documentos, use Chrome ou Edge no computador.');
        return;
      }

      openModal({
        title: 'Confirmar restauração completa',
        bodyHTML: `
          <p style="margin:0;">Backup: <strong>${escapeHTML(file.name)}</strong></p>
          <p style="margin:0;">Criado em: ${escapeHTML(new Date(pacote.criado_em || manifest.criado_em).toLocaleString('pt-BR'))}</p>
          <p style="margin:0;"><strong>${pacote.pacientes.length}</strong> pacientes e <strong>${(pacote.medicos || []).length}</strong> médicos.</p>
          <p style="margin:0; color:var(--alerta-texto);"><strong>Atenção:</strong> a restauração substituirá os dados atuais e a pasta documentos da pasta escolhida. Faça um backup atual antes de continuar.</p>
          <p style="margin:0;">Na próxima etapa, escolha a pasta de destino onde o sistema deverá reconstruir os dados e as subpastas.</p>
        `,
        buttons: [
          { label: 'Continuar e escolher pasta', className: 'btn-perigo', onClick: async () => {
            closeModal();
            let destino;
            try {
              destino = pastaCarmens(await window.showDirectoryPicker({ mode: 'readwrite' }));
              if (!(await verifyPermission(destino, 'readwrite', true))) {
                showToast('Permissão de gravação não concedida. Restauração cancelada.');
                return;
              }
              await aplicarBackupCompletoZIP(zip, pacote, destino);
            } catch (err) {
              if (err && err.name !== 'AbortError') {
                console.error(err);
                showToast('Falha ao restaurar o backup. Os dados podem não ter sido totalmente gravados.');
              }
            }
          }},
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    async function aplicarBackupCompletoZIP(zip, pacote, destino) {
      // Primeiro valida e prepara todos os arquivos antes de alterar a base em memória.
      const arquivos = [];
      for (const [caminho, item] of Object.entries(zip.files)) {
        if (item.dir || caminho === 'manifest.json' || caminho === 'dados/app-state.json' || caminho.startsWith('dados/')) continue;
        const partes = caminho.split('/');
        if (partes.some(x => !x || x === '.' || x === '..')) throw new Error('Caminho inválido encontrado no ZIP.');
        arquivos.push({ caminho, bytes: await item.async('uint8array') });
      }

      // Remove a árvore antiga de documentos da pasta escolhida e reconstrói a partir do ZIP.
      try { await destino.removeEntry('documentos', { recursive: true }); } catch {}
      try { await destino.removeEntry('documentos_navegador', { recursive: true }); } catch {}
      const possuiComissoes = Boolean(zip.file(`arquivos_sistema/${ARQ.COMISSOES}`) || zip.file('arquivos_sistema/comissoes.json'));
      if (!possuiComissoes) {
        try { await destino.removeEntry(ARQ.COMISSOES); } catch {}
        try { await destino.removeEntry('carmens_comissoes.json'); } catch {}
        try { localStorage.removeItem('pac_db_v1_comissao'); } catch {}
      }
      for (const arq of arquivos) {
        let dir = destino;
        const partes = arq.caminho.split('/');
        const nome = partes.pop();
        for (const parte of partes) dir = await dir.getDirectoryHandle(parte, { create: true });
        const fh = await dir.getFileHandle(nome, { create: true });
        const w = await fh.createWritable();
        await w.write(arq.bytes);
        await w.close();
      }

      // Restaura chaves locais do aplicativo, inclusive histórico, tema, PIN e anexos pequenos.
      const prefixo = 'pac_db_v1_';
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const chave = localStorage.key(i);
        if (chave && chave.startsWith(prefixo)) localStorage.removeItem(chave);
      }
      const ls = pacote.localStorage || {};
      for (const [chave, valor] of Object.entries(ls)) {
        if (chave.startsWith(prefixo) && typeof valor === 'string') localStorage.setItem(chave, valor);
      }

      state.patients = pacote.pacientes.map((r, i) => normalizePatientRecord(r, `rest_${i + 1}`));
      state.medicos = (pacote.medicos || []).map(normalizarMedicoRegistro).filter(m => m.crm && m.nome);
      state.medicosMeta = pacote.medicosMeta || {};
      state.history = pacote.historico || [];
      state.undoStack = pacote.desfazer || [];
      state.tema = pacote.tema || { base: '#0197BE', esquema: 'analogo' };
      state.selectedId = state.patients.length ? state.patients[0].id : null;
      state.dirHandle = destino;
      state.pastasOk = new Set();
      garantirCodigos();
      await saveDirHandleToIDB(destino);

      // Garante os arquivos JSON canônicos na pasta selecionada.
      const gravarJSON = async (nome, conteudo) => {
        const fh = await destino.getFileHandle(nome, { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify(conteudo, null, 2));
        await w.close();
      };
      await gravarJSON(ARQ.PACIENTES, state.patients);
      await gravarJSON(ARQ.MEDICOS, { meta: state.medicosMeta, lista: state.medicos });
      const raizDocumentos = await destino.getDirectoryHandle('documentos', { create: true });
      for (const paciente of state.patients) {
        await raizDocumentos.getDirectoryHandle(pastaDocsPaciente(paciente), { create: true });
      }

      // Se o backup continha comissões, restaura o arquivo e mantém a chave local correspondente.
      const comissoesNoZip = zip.file(`arquivos_sistema/${ARQ.COMISSOES}`) || zip.file('arquivos_sistema/comissoes.json');
      if (comissoesNoZip) {
        const texto = await comissoesNoZip.async('text');
        const fh = await destino.getFileHandle(ARQ.COMISSOES, { create: true });
        const w = await fh.createWritable(); await w.write(texto); await w.close();
        try { localStorage.setItem('pac_db_v1_comissao', texto); } catch {}
      }

      await migrarNomesAntigos(destino); /* tira da pasta os arquivos com nome antigo (cópia vai para backups) */
      await carregarComissao();
      updateFolderUI('Backup completo restaurado nesta pasta.');
      persistToBrowser();
      carregarTema();
      aplicarTemaCompleto();
      renderSummaryStats();
      renderPatientList();
      renderDetailPane();
      updateStatusSaved('Backup restaurado');
      await verificarRestauracao(pacote, destino, arquivos);
    }

    /* Relê do disco o que foi restaurado e confere com o backup */
    async function verificarRestauracao(pacote, destino, arquivos) {
      showToast('Conferindo a restauração…');
      const checks = [];
      const nPac = pacote.pacientes.length;
      checks.push({ ok: state.patients.length === nPac, titulo: `Pacientes no sistema: ${state.patients.length} de ${nPac}` });
      const medValidos = (pacote.medicos || []).map(normalizarMedicoRegistro).filter(m => m.crm && m.nome).length;
      checks.push({ ok: state.medicos.length === medValidos, titulo: `Médicos no sistema: ${state.medicos.length} de ${medValidos}`, detalhe: (pacote.medicos || []).length !== medValidos ? `${(pacote.medicos || []).length - medValidos} registro(s) sem CRM ou nome foram ignorados.` : '' });
      try {
        const lido = JSON.parse(await (await (await destino.getFileHandle(ARQ.PACIENTES)).getFile()).text());
        checks.push({ ok: Array.isArray(lido) && lido.length === nPac, titulo: `carmens_pacientes.json gravado na pasta: ${Array.isArray(lido) ? lido.length : 0} pacientes`, detalhe: 'Lido de volta do disco.' });
      } catch { checks.push({ ok: false, titulo: 'carmens_pacientes.json gravado na pasta', detalhe: 'Não consegui ler o arquivo de volta.' }); }
      try {
        const lb = JSON.parse(localStorage.getItem(STORAGE_KEYS.PATIENTS) || '[]');
        checks.push({ ok: lb.length === nPac, titulo: `Cópia no navegador: ${lb.length} pacientes` });
      } catch { checks.push({ ok: false, titulo: 'Cópia no navegador', detalhe: 'Não foi possível ler a cópia local.' }); }
      let ok = 0; const linhas = [];
      for (const a of arquivos) {
        let tam = null;
        try {
          let dir = destino; const partes = a.caminho.split('/'); const nome = partes.pop();
          for (const pt of partes) dir = await dir.getDirectoryHandle(pt);
          tam = (await (await dir.getFileHandle(nome)).getFile()).size;
        } catch {}
        const bate = tam === a.bytes.length;
        if (bate) ok++;
        linhas.push(`<tr class="${bate ? '' : 'vf-ruim'}"><td>${escapeHTML(a.caminho)}</td><td>${formatBytes(a.bytes.length)}</td><td>${bate ? '✅' : tam === null ? '❌ ausente' : `❌ ${formatBytes(tam)}`}</td></tr>`);
      }
      checks.push({ ok: ok === arquivos.length, titulo: `Documentos e arquivos restaurados: ${ok} de ${arquivos.length}`, detalhe: 'Cada arquivo foi lido de volta do disco e o tamanho comparado com o do backup.' });
      let pastas = 0;
      try { const raiz = await destino.getDirectoryHandle('documentos'); for (const p of state.patients) { try { await raiz.getDirectoryHandle(pastaDocsPaciente(p)); pastas++; } catch {} } } catch {}
      checks.push({ ok: pastas === state.patients.length, titulo: `Pastas individuais: ${pastas} de ${state.patients.length}` });
      const ls = pacote.localStorage || {};
      const restauradas = Object.keys(ls).filter(k => localStorage.getItem(k) !== null).length;
      checks.push({ ok: restauradas === Object.keys(ls).length, titulo: `Configurações restauradas: ${restauradas} de ${Object.keys(ls).length}`, detalhe: 'Tema, PIN, comissões, modelos de mensagem e anexos pequenos.' });
      checks.push({ ok: null, titulo: `Histórico: ${state.history.length} registro(s)` });
      const tudoOk = !checks.some(c => c.ok === false);
      addHistoryEntries([{ paciente: 'SISTEMA', campo: 'RESTAURAÇÃO DE BACKUP', antigo: '', novo: tudoOk ? 'RESTAURADO E VERIFICADO' : 'RESTAURADO COM PROBLEMAS' }]);
      persistToBrowser();
      mostrarRelatorioVerificacao({
        titulo: tudoOk ? '✅ Backup restaurado e verificado' : '⚠️ Restauração com problemas',
        subtitulo: `Pasta: ${escapeHTML(destino.name)} · ${nPac} pacientes · ${arquivos.length} arquivos`,
        checks, detalhes: linhas.length ? `<div class="vf-tabela"><table class="av-tabela"><thead><tr><th>Arquivo</th><th>Tamanho</th><th>Conferência</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>` : '',
        botoes: [{ label: '🔍 Verificar de novo', className: 'btn-secundario', onClick: () => verificarRestauracao(pacote, destino, arquivos) }]
      });
    }

    function abrirModalExportar() {
      const filtered = getFilteredPatients();
      const selected = getSelectedPatient();
      openModal({
        title: 'Exportar dados',
        bodyHTML: `
          <p style="margin:0;">Escolha o formato de exportação:</p>
          <div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">
            <button type="button" id="btnExpZipCompleto" class="btn-primario" style="justify-content:flex-start;">Backup COMPLETO (.zip — pacientes + documentos + pastas)</button>
            <p class="vf-ultimo">${textoUltimoBackup()}</p>
            <button type="button" id="btnExpVerificar" class="btn-secundario" style="justify-content:flex-start;">🔍 Verificar um backup (.zip) já salvo — sem alterar nada</button>
            <button type="button" id="btnExpJson" class="btn-secundario" style="justify-content:flex-start;">Exportar somente dados (.json — ${state.patients.length} pacientes)</button>
            <button type="button" id="btnExpCsv" class="btn-secundario" style="justify-content:flex-start;">Planilha CSV (${filtered.length} filtrados) — sem senhas</button>
            <button type="button" id="btnExpXlsx" class="btn-secundario" style="justify-content:flex-start;">Planilha XLSX (${filtered.length} filtrados) — sem senhas</button>
            <button type="button" id="btnExpZipSenha" class="btn-secundario" style="justify-content:flex-start;">🔒 Planilha COM senhas (${filtered.length} filtrados) — .zip protegido por senha</button>
            ${selected ? `<button type="button" id="btnExpFicha" class="btn-secundario" style="justify-content:flex-start;">Ficha individual — ${escapeHTML(selected.nome)} (.txt)</button>` : ''}
          </div>
        `,
        buttons: [{ label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }]
      });

      document.getElementById('btnExpZipCompleto').addEventListener('click', async () => {
        closeModal();
        await gerarBackupCompletoZIP();
      });
      document.getElementById('btnExpVerificar').addEventListener('click', () => { closeModal(); verificarArquivoBackup(); });
      document.getElementById('btnExpJson').addEventListener('click', async () => {
        const blob = new Blob([JSON.stringify(state.patients, null, 2)], { type: 'application/json' });
        await baixarArquivo(`carmens_pacientes_backup_${getTodayDateString()}.json`, blob, 'backups');
        closeModal();
      });
      document.getElementById('btnExpCsv').addEventListener('click', async () => {
        const csv = gerarCSV(filtered);
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
        await baixarArquivo(`carmens_pacientes_${getTodayDateString()}.csv`, blob);
        closeModal();
      });
      document.getElementById('btnExpXlsx').addEventListener('click', async () => {
        if (typeof XLSX === 'undefined') { showToast('Biblioteca XLSX não carregada. Use CSV.'); return; }
        const blob = new Blob([gerarXLSXBuffer(filtered, false)], { type: 'application/octet-stream' });
        await baixarArquivo(`carmens_pacientes_${getTodayDateString()}.xlsx`, blob);
        closeModal();
      });
      document.getElementById('btnExpZipSenha').addEventListener('click', () => abrirModalZipComSenha(filtered));
      const btnFicha = document.getElementById('btnExpFicha');
      if (btnFicha && selected) {
        btnFicha.addEventListener('click', async () => {
          const txt = gerarFichaTxt(selected);
          const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
          await baixarArquivo(`carmens_ficha_${(selected.nome || 'paciente').replace(/\s+/g, '_')}.txt`, blob);
          closeModal();
        });
      }
    }

    /* Colunas das planilhas exportadas. As senhas só entram no .zip protegido. */
    function linhaPlanilha(p, incluirSenhas, comDuracao) {
      const linha = {
        'CÓDIGO': formatCodigo(p.codigo),
        'NOME PACIENTE': p.nome, 'NASC PACIENTE': p.nascimento, 'IDENTIDADE': p.identidade,
        'CPF PACIENTE': p.cpf, 'NOME RESPONSAVEL': p.responsavel_nome,
        'CPF RESPONSAVEL': p.responsavel_cpf, 'RG RESPONSAVEL': p.responsavel_rg,
        'CEP': p.cep, 'RUA': p.rua, 'NUMERO': p.numero, 'COMPLEMENTO': p.complemento,
        'BAIRRO': p.bairro, 'CIDADE': p.cidade, 'ESTADO': p.estado,
        'CELULAR': p.celular, 'EMAIL': p.email
      };
      if (incluirSenhas) { linha['SENHA GOV'] = p.senha_gov; linha['SENHA CARMENS'] = p.senha_carmens; }
      Object.assign(linha, {
        'PRODUTO': p.produto, 'MEDICO': p.medico, 'CRM MEDICO': p.crm_medico,
        'FRASCOS': p.frascos, 'POSOLOGIA': p.posologia, 'TOMADAS': p.tomadas, 'DATA COMPRA': p.data_compra,
        'VALIDADE ANVISA': p.validade_anvisa
      });
      if (comDuracao) linha['DURACAO (MESES)'] = (() => { const d = calcularDuracao(p); return d ? Number(d.meses.toFixed(1)) : ''; })();
      return linha;
    }

    function gerarCSV(lista, incluirSenhas = false) {
      const linhas = lista.map(p => linhaPlanilha(p, incluirSenhas, false));
      const headers = Object.keys(linhaPlanilha({}, incluirSenhas, false));
      const esc = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
      const lines = [headers.map(esc).join(';')];
      for (const l of linhas) lines.push(headers.map(h => esc(l[h])).join(';'));
      return lines.join('\n');
    }

    function gerarXLSXBuffer(lista, incluirSenhas = false) {
      const ws = XLSX.utils.json_to_sheet(lista.map(p => linhaPlanilha(p, incluirSenhas, true)));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Pacientes');
      return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    }

    /* Planilha completa (com senhas) dentro de um .zip criptografado */
    function abrirModalZipComSenha(lista) {
      if (typeof zip === 'undefined' || !zip.ZipWriter) { showToast('A biblioteca de ZIP com senha não carregou.'); return; }
      openModal({
        title: '🔒 Planilha com senhas — .zip protegido',
        bodyHTML: `
          <p style="margin:0;">A planilha de <strong>${lista.length}</strong> paciente(s), incluindo <strong>Senha Gov</strong> e <strong>Senha Carmens</strong>, será gravada dentro de um .zip que só abre com a senha abaixo.</p>
          <label class="field-label" for="zipSenha1" style="margin-top:6px;">Senha do arquivo (mínimo 8 caracteres)</label>
          <input type="password" id="zipSenha1" class="field-input" autocomplete="new-password" />
          <label class="field-label" for="zipSenha2">Repita a senha</label>
          <input type="password" id="zipSenha2" class="field-input" autocomplete="new-password" />
          <label style="display:flex; gap:8px; align-items:center; font-size:13px; margin-top:4px;"><input type="checkbox" id="zipFormatoCsv" /> Usar CSV em vez de XLSX</label>
          <label style="display:flex; gap:8px; align-items:flex-start; font-size:13px;"><input type="checkbox" id="zipCompatWindows" style="margin-top:3px;" /> <span>Abrir pelo Windows sem programa extra (proteção <strong>fraca</strong>, ZipCrypto)</span></label>
          <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">Padrão: criptografia AES-256 — abra com 7-Zip, WinRAR ou similar. Guarde a senha: sem ela o arquivo não pode ser recuperado. Não envie a senha junto com o arquivo.</p>
          <p id="zipSenhaErro" style="margin:0; color:var(--alerta-texto); display:none;"></p>
        `,
        buttons: [
          { label: 'Gerar .zip protegido', className: 'btn-primario', onClick: async () => {
              const s1 = document.getElementById('zipSenha1').value;
              const s2 = document.getElementById('zipSenha2').value;
              const erro = document.getElementById('zipSenhaErro');
              const falha = (m) => { erro.textContent = m; erro.style.display = 'block'; };
              if (s1.length < 8) return falha('A senha precisa ter pelo menos 8 caracteres.');
              if (s1 !== s2) return falha('As senhas não conferem.');
              const usarCsv = document.getElementById('zipFormatoCsv').checked || typeof XLSX === 'undefined';
              const compat = document.getElementById('zipCompatWindows').checked;
              closeModal();
              await gerarZipPlanilhaComSenha(lista, s1, usarCsv, compat);
            } },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    async function gerarZipPlanilhaComSenha(lista, senha, usarCsv, compatWindows) {
      try {
        showToast('Gerando .zip protegido…');
        zip.configure({ useWebWorkers: false });
        const dataStr = getTodayDateString();
        const nomeInterno = `carmens_pacientes_com_senhas_${dataStr}.${usarCsv ? 'csv' : 'xlsx'}`;
        const conteudo = usarCsv
          ? new Blob(['﻿' + gerarCSV(lista, true)], { type: 'text/csv;charset=utf-8' })
          : new Blob([gerarXLSXBuffer(lista, true)], { type: 'application/octet-stream' });
        const opcoes = compatWindows ? { password: senha, zipCrypto: true } : { password: senha, encryptionStrength: 3 };
        const writer = new zip.ZipWriter(new zip.BlobWriter('application/zip'), opcoes);
        await writer.add(nomeInterno, new zip.BlobReader(conteudo));
        const blob = await writer.close();

        // Confere: o arquivo abre com a senha e o conteúdo tem o mesmo tamanho
        let conferido = false;
        try {
          const reader = new zip.ZipReader(new zip.BlobReader(blob), { password: senha });
          const entradas = await reader.getEntries();
          const lido = await entradas[0].getData(new zip.BlobWriter());
          await reader.close();
          conferido = entradas.length === 1 && entradas[0].encrypted && lido.size === conteudo.size;
        } catch (e) { console.warn('Falha ao conferir zip protegido:', e); }
        if (!conferido) { showToast('O .zip gerado não passou na conferência. Nada foi salvo; tente de novo.'); return; }

        await baixarArquivo(`carmens_pacientes_com_senhas_${dataStr}.zip`, blob);
        addHistoryEntries([{ paciente: 'SISTEMA', campo: 'EXPORTAÇÃO COM SENHAS', antigo: '', novo: `${lista.length} PACIENTES · ZIP ${compatWindows ? 'ZIPCRYPTO' : 'AES-256'}` }]);
        persistToBrowser();
      } catch (err) {
        console.error('Erro ao gerar zip protegido:', err);
        showToast('Não foi possível gerar o .zip protegido.');
      }
    }

    function gerarFichaTxt(p) {
      const lines = [];
      lines.push('═══════════════════════════════════════════');
      lines.push(`FICHA DO PACIENTE — ${formatCodigo(p.codigo)}`);
      lines.push('═══════════════════════════════════════════');
      lines.push('');
      lines.push(`Nome: ${p.nome}`);
      const idade = calcularIdade(p.nascimento);
      lines.push(`Nascimento: ${p.nascimento || '—'}${idade !== null ? ` (${idade} anos)` : ''}`);
      lines.push(`Identidade (RG): ${p.identidade || '—'}`);
      lines.push(`CPF: ${p.cpf || '—'}`);
      lines.push('');
      lines.push('RESPONSÁVEL');
      lines.push(`Nome: ${p.responsavel_nome || '—'}`);
      lines.push(`CPF: ${p.responsavel_cpf || '—'}`);
      lines.push(`RG: ${p.responsavel_rg || '—'}`);
      lines.push('');
      lines.push('CONTATO E ENDEREÇO');
      lines.push(`Celular: ${p.celular || '—'}`);
      lines.push(`E-mail: ${p.email || '—'}`);
      lines.push(`CEP: ${p.cep || '—'}`);
      lines.push(`Endereço: ${formatEnderecoCompleto(p) || '—'}`);
      lines.push('');
      lines.push('ATENDIMENTO');
      lines.push(`Produto: ${p.produto || '—'}`);
      lines.push(`Médico: ${p.medico || '—'}`);
      lines.push(`CRM: ${p.crm_medico || '—'}`);
      lines.push(`Frascos: ${p.frascos || '1'}`);
      lines.push(`Posologia: ${p.posologia ? `${p.posologia} ${unidadeProduto(p.produto)} por tomada` : '—'}`);
      lines.push(`Tomadas: ${TOMADAS_LABELS[p.tomadas] || '—'}`);
      lines.push(`Data da compra: ${p.data_compra || '—'}`);
      const rep_ = textosReposicao(p);
      lines.push(`Duração: ${rep_.duracao}`);
      lines.push(`Término previsto: ${rep_.termino}`);
      lines.push(`Validade ANVISA: ${p.validade_anvisa || '—'}`);
      lines.push(`Situação ANVISA: ${textoAnvisa(p).texto}`);
      lines.push('');
      lines.push('DOCUMENTOS');
      for (const tipo of listaDocsExibicao(p)) {
        const m = p.documentos && p.documentos[tipo];
        lines.push(`${rotuloDoc(tipo, m)}: ${m ? `Anexado (${m.nome})` : 'Pendente'}`);
      }
      lines.push('');
      lines.push(`Gerado em: ${new Date().toLocaleString('pt-BR')}`);
      return lines.join('\n');
    }

    async function baixarArquivo(filename, blob, sub = '') {
      if (state.dirHandle) {
        try {
          const ok = await verifyPermission(state.dirHandle, 'readwrite', true);
          if (ok) {
            const dir = sub ? await state.dirHandle.getDirectoryHandle(sub, { create: true }) : state.dirHandle;
            if (sub) { // backup nunca grava por cima de outro
              const i = filename.lastIndexOf('.'), ini = filename.slice(0, i), ext = filename.slice(i);
              for (let n = 2; ; n++) {
                try { await dir.getFileHandle(filename); } catch (e) { if (e.name === 'NotFoundError') break; throw e; }
                filename = `${ini} (${n})${ext}`;
              }
            }
            const fh = await dir.getFileHandle(filename, { create: true });
            const w = await fh.createWritable();
            await w.write(blob);
            await w.close();
            showToast(`Arquivo salvo em ${state.dirHandle.name}/${sub ? sub + '/' : ''}${filename}`);
            return { onde: 'pasta', nome: filename, sub };
          }
        } catch (e) { console.warn(e); }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Download iniciado: ${filename}`);
      return { onde: 'download', nome: filename };
    }

    /* ==========================================================
       SEGURANÇA / PIN
       ========================================================== */
    async function sha256(str) {
      const buf = new TextEncoder().encode(str);
      const hash = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2,'0')).join('');
    }

    function abrirModalSeguranca() {
      const hasPin = Boolean(localStorage.getItem(STORAGE_KEYS.PIN_HASH));
      const timeout = parseInt(localStorage.getItem(STORAGE_KEYS.PIN_TIMEOUT), 10) || 0;
      openModal({
        title: 'Segurança — PIN de acesso',
        bodyHTML: `
          <p style="margin:0;">${hasPin ? 'PIN configurado. Você pode alterar ou remover.' : 'Nenhum PIN configurado. Ao definir, o painel será bloqueado ao abrir.'}</p>
          <div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">
            <label class="field-label">Novo PIN (4 a 8 dígitos)</label>
            <input type="password" id="pinInput1" class="field-input" placeholder="••••" maxlength="8" />
            <label class="field-label">Confirmar PIN</label>
            <input type="password" id="pinInput2" class="field-input" placeholder="••••" maxlength="8" />
            <label class="field-label">Bloquear após inatividade (minutos — 0 desativa)</label>
            <input type="number" id="pinTimeout" class="field-input" value="${timeout}" min="0" max="120" />
          </div>
        `,
        buttons: [
          { label: 'Salvar PIN', className: 'btn-primario', onClick: async () => {
              const p1 = document.getElementById('pinInput1').value;
              const p2 = document.getElementById('pinInput2').value;
              const t = parseInt(document.getElementById('pinTimeout').value, 10) || 0;
              if (!/^\d{4,8}$/.test(p1)) { showToast('PIN deve ter 4 a 8 dígitos.'); return; }
              if (p1 !== p2) { showToast('Os PINs não coincidem.'); return; }
              localStorage.setItem(STORAGE_KEYS.PIN_HASH, await sha256(p1));
              localStorage.setItem(STORAGE_KEYS.PIN_TIMEOUT, String(t));
              closeModal(); showToast('PIN configurado.'); configurarInatividade(t);
            }
          },
          hasPin ? { label: 'Remover PIN', className: 'btn-perigo', onClick: () => {
              localStorage.removeItem(STORAGE_KEYS.PIN_HASH);
              localStorage.removeItem(STORAGE_KEYS.PIN_TIMEOUT);
              closeModal(); showToast('PIN removido.'); configurarInatividade(0);
            }
          } : { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    function configurarInatividade(minutos) {
      if (state.inactivityTimer) clearTimeout(state.inactivityTimer);
      if (!minutos || minutos <= 0) return;
      const reset = () => {
        if (state.inactivityTimer) clearTimeout(state.inactivityTimer);
        state.inactivityTimer = setTimeout(() => {
          if (localStorage.getItem(STORAGE_KEYS.PIN_HASH)) bloquearPainel();
        }, minutos * 60 * 1000);
      };
      reset();
      ['click','keydown','mousemove','scroll'].forEach(ev => document.addEventListener(ev, reset, { passive: true }));
    }

    function bloquearPainel() {
      const el = document.getElementById('lockScreen');
      if (el) el.classList.add('ativo');
      const inp = document.getElementById('lockPinInput');
      if (inp) { inp.value = ''; setTimeout(() => inp.focus(), 100); }
    }

    async function tentarDesbloquear() {
      const inp = document.getElementById('lockPinInput');
      const err = document.getElementById('lockError');
      const pin = inp.value;
      const stored = localStorage.getItem(STORAGE_KEYS.PIN_HASH);
      if (!stored) { document.getElementById('lockScreen').classList.remove('ativo'); return; }
      const hash = await sha256(pin);
      if (hash === stored) {
        document.getElementById('lockScreen').classList.remove('ativo');
        err.style.display = 'none';
        if (state.aoDesbloquear) { const fn = state.aoDesbloquear; state.aoDesbloquear = null; fn(); }
      } else {
        err.style.display = 'block';
        inp.value = '';
      }
    }

    /* ==========================================================
       MODAL / TOAST / CLIPBOARD
       ========================================================== */
    let _modalCloseHandlers = [];
    function openModal({ title, bodyHTML, buttons = [], large = false }) {
      const backdrop = document.getElementById('modalBackdrop');
      const box = document.getElementById('modalBox');
      const titleEl = document.getElementById('modalTitle');
      const body = document.getElementById('modalBody');
      const footer = document.getElementById('modalFooter');

      box.classList.toggle('modal-lg', Boolean(large));
      titleEl.textContent = title;
      body.innerHTML = bodyHTML;
      footer.innerHTML = '';
      _modalCloseHandlers = [];

      for (const btn of buttons) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = btn.className || 'btn-secundario';
        b.textContent = btn.label;
        b.addEventListener('click', () => { if (btn.onClick) btn.onClick(); });
        footer.appendChild(b);
      }

      backdrop.classList.add('aberto');
      setTimeout(() => body.querySelector('input, button')?.focus(), 50);
    }

    function closeModal() {
      document.getElementById('modalBackdrop').classList.remove('aberto');
      _modalCloseHandlers.forEach(fn => { try { fn(); } catch {} });
      _modalCloseHandlers = [];
    }

    function showToast(msg, extraClass = '') {
      const c = document.getElementById('toastContainer');
      const t = document.createElement('div');
      t.className = extraClass ? `toast ${extraClass}` : 'toast';
      t.textContent = msg;
      c.appendChild(t);
      // 21/12/2026: aviso fica mais tempo na tela (mín. 6 s, mais se o texto for longo, máx. 20 s)
      const tempo = Math.min(20000, Math.max(6000, String(msg).length * 90));
      setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity 0.4s'; }, tempo - 400);
      setTimeout(() => t.remove(), tempo);
    }

    async function copyToClipboard(text, label) {
      try {
        await navigator.clipboard.writeText(String(text));
        showToast(`${label} copiado.`);
      } catch {
        showToast('Não foi possível copiar.');
      }
    }

    /* ==========================================================
       INICIALIZAÇÃO
       ========================================================== */
    function carregarDadosIniciais() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.PATIENTS);
        if (raw) {
          const arr = JSON.parse(raw);
          state.patients = arr.map((r, i) => normalizePatientRecord(r, `pac_${i+1}`));
          garantirCodigos();
        } else if (INITIAL_PATIENTS.length) {
          state.patients = INITIAL_PATIENTS.map((r, i) => normalizePatientRecord(r, `pac_${i+1}`));
          garantirCodigos();
        }
        const medRaw = localStorage.getItem(STORAGE_KEYS.MEDICOS);
        if (medRaw) {
          const obj = JSON.parse(medRaw) || {};
          state.medicos = (obj.lista || []).map(normalizarMedicoRegistro).filter(m => m.crm && m.nome);
          state.medicosMeta = obj.meta || {};
        }
        const histRaw = localStorage.getItem(STORAGE_KEYS.HISTORY);
        if (histRaw) state.history = JSON.parse(histRaw) || [];
        const undoRaw = localStorage.getItem(STORAGE_KEYS.UNDO);
        if (undoRaw) state.undoStack = JSON.parse(undoRaw) || [];
        if (!state.selectedId && state.patients.length) state.selectedId = state.patients[0].id;
      } catch (e) { console.warn('Erro ao carregar dados:', e); }
    }

    async function tentarRestaurarPasta() {
      try {
        const h = await loadDirHandleFromIDB();
        if (h) {
          state.dirHandle = h;
          updateFolderUI('Pasta restaurada. Permissão será solicitada ao gravar.');
          await juntarMedicosDaPasta(h);
          const existing = await readPatientsFromFolder(h, false);
          if (existing && existing.length && state.patients.length === 0) {
            state.patients = existing;
            garantirCodigos();
            if (!state.selectedId) state.selectedId = existing[0].id;
            persistToBrowser();
            renderSummaryStats(); renderPatientList(); renderDetailPane();
          }
          // Confere navegador × carmens_pacientes.json (depois do PIN, se houver)
          const permOk = await verifyPermission(h, 'readwrite', false);
          const conferir = () => conferirNavegadorComPasta(permOk);
          if (document.getElementById('lockScreen')?.classList.contains('ativo')) state.aoDesbloquear = conferir;
          else conferir();
        }
      } catch (e) { console.warn(e); }
    }

    /* ==========================================================
       CONFERÊNCIA NA ABERTURA: navegador × carmens_pacientes.json
       ========================================================== */
    const CHAVE_SALVO_NAVEGADOR_EM = 'pac_db_v1_salvo_navegador_em';

    function resumirDiferencasPacientes(nav, pasta) {
      const porIdNav = new Map(nav.map(p => [p.id, p]));
      const porIdPasta = new Map(pasta.map(p => [p.id, p]));
      const soNav = nav.filter(p => !porIdPasta.has(p.id));
      const soPasta = pasta.filter(p => !porIdNav.has(p.id));
      const alterados = nav.filter(p => porIdPasta.has(p.id) && JSON.stringify(p) !== JSON.stringify(porIdPasta.get(p.id)));
      return { soNav, soPasta, alterados };
    }

    async function conferirNavegadorComPasta(permissaoJaOk) {
      if (!state.dirHandle) return;
      if (!permissaoJaOk) {
        // Sem permissão concedida ainda: o navegador exige um clique para liberar a leitura.
        openModal({
          title: 'Conferir dados com a pasta',
          bodyHTML: `<p style="margin:0;">Para conferir se os dados do navegador estão iguais ao <strong>carmens_pacientes.json</strong> da pasta <strong>${escapeHTML(state.dirHandle.name)}</strong>, permita o acesso à pasta.</p>`,
          buttons: [
            { label: 'Conferir agora', className: 'btn-primario', onClick: async () => {
                closeModal();
                if (await verifyPermission(state.dirHandle, 'readwrite', true)) await conferirNavegadorComPasta(true);
                else showToast('Sem permissão: a conferência com a pasta não foi feita.');
              } },
            { label: 'Agora não', className: 'btn-secundario', onClick: () => { closeModal(); showToast('Conferência com a pasta não feita nesta abertura.'); } }
          ]
        });
        return;
      }
      if (state.medicosPastaLida !== state.dirHandle) await juntarMedicosDaPasta(state.dirHandle);
      let arquivo = null, pasta = null;
      try {
        await migrarNomesAntigos(state.dirHandle);
        arquivo = await (await abrirArquivoDados(state.dirHandle, ARQ.PACIENTES)).getFile();
      } catch {
        if (state.patients.length) {
          openModal({
            title: 'carmens_pacientes.json não encontrado',
            bodyHTML: `<p style="margin:0;">A pasta <strong>${escapeHTML(state.dirHandle.name)}</strong> não tem <strong>carmens_pacientes.json</strong>, mas o navegador tem <strong>${state.patients.length}</strong> pacientes.</p>`,
            buttons: [
              { label: 'Gravar na pasta agora', className: 'btn-primario', onClick: async () => { closeModal(); if (await writePatientsToFolder(true)) showToast('carmens_pacientes.json gravado na pasta.'); } },
              { label: 'Agora não', className: 'btn-secundario', onClick: () => closeModal() }
            ]
          });
        }
        return;
      }
      pasta = await readPatientsFromFolder(state.dirHandle, false);
      if (!pasta) {
        openModal({
          title: '⚠️ carmens_pacientes.json ilegível',
          bodyHTML: `<p style="margin:0;">Não consegui ler o <strong>carmens_pacientes.json</strong> da pasta (arquivo danificado ou fora do formato). Os dados do navegador (${state.patients.length} pacientes) foram mantidos. Verifique a pasta <strong>backups</strong> antes de gravar por cima.</p>`,
          buttons: [{ label: 'Entendi', className: 'btn-primario', onClick: () => closeModal() }]
        });
        return;
      }
      if (JSON.stringify(state.patients) === JSON.stringify(pasta)) {
        updateFolderUI(`Conferido: navegador e carmens_pacientes.json iguais (${pasta.length} pacientes).`);
        return;
      }
      if (state.isEditing) { showToast('Navegador e carmens_pacientes.json estão diferentes. Salve ou cancele a edição e use "Ler da pasta".'); return; }
      abrirModalDivergenciaPasta(pasta, arquivo);
    }

    function abrirModalDivergenciaPasta(pasta, arquivo) {
      const { soNav, soPasta, alterados } = resumirDiferencasPacientes(state.patients, pasta);
      const nomes = (lista) => lista.slice(0, 5).map(p => escapeHTML(p.nome || '(sem nome)')).join(', ') + (lista.length > 5 ? ` e mais ${lista.length - 5}` : '');
      const quando = (d) => d ? new Date(d).toLocaleString('pt-BR') : 'desconhecido';
      const salvoNav = localStorage.getItem(CHAVE_SALVO_NAVEGADOR_EM);
      const dtNav = salvoNav ? new Date(salvoNav).getTime() : NaN, dtPasta = arquivo ? arquivo.lastModified : NaN;
      const maisNovo = Math.abs(dtNav - dtPasta) > 5000 ? (dtNav > dtPasta ? 'navegador' : 'pasta') : null;
      const linhas = [];
      if (soNav.length) linhas.push(`<li><strong>${soNav.length}</strong> só no navegador: ${nomes(soNav)}</li>`);
      if (soPasta.length) linhas.push(`<li><strong>${soPasta.length}</strong> só na pasta: ${nomes(soPasta)}</li>`);
      if (alterados.length) linhas.push(`<li><strong>${alterados.length}</strong> com dados diferentes: ${nomes(alterados)}</li>`);
      if (!linhas.length) linhas.push('<li>Mesmos pacientes, em ordem diferente.</li>');
      openModal({
        title: '⚠️ Navegador e carmens_pacientes.json estão diferentes',
        large: true,
        bodyHTML: `
          <p style="margin:0;">Navegador: <strong>${state.patients.length}</strong> pacientes · última gravação ${escapeHTML(quando(salvoNav))}${maisNovo === 'navegador' ? ' <strong>(mais recente)</strong>' : ''}</p>
          <p style="margin:0;">Pasta <strong>${escapeHTML(state.dirHandle.name)}</strong>: <strong>${pasta.length}</strong> pacientes · arquivo modificado ${escapeHTML(quando(arquivo && arquivo.lastModified))}${maisNovo === 'pasta' ? ' <strong>(mais recente)</strong>' : ''}</p>
          <ul style="margin:6px 0 0 18px; font-size:13px;">${linhas.join('')}</ul>
          <p style="margin:6px 0 0; font-size:12.5px; color:var(--texto-secundario);">Qualquer escolha guarda uma cópia da versão descartada: a do navegador fica no "Desfazer"; a da pasta vai para <strong>backups/carmens_conflito_pacientes_….json</strong>.</p>
        `,
        buttons: [
          { label: `Usar a pasta (${pasta.length})`, className: 'btn-primario', onClick: () => {
              closeModal();
              const qtdNav = state.patients.length;
              pushUndoSnapshot('Conferência na abertura: dados da pasta');
              state.patients = pasta;
              const s = getFilteredPatients();
              state.selectedId = s.length ? s[0].id : null;
              persistToBrowser(); updateStatusSaved();
              renderSummaryStats(); renderPatientList(); renderDetailPane();
              addHistoryEntries([{ paciente: 'SISTEMA', campo: 'CONFERÊNCIA NA ABERTURA', antigo: `NAVEGADOR (${qtdNav})`, novo: `PACIENTES.JSON DA PASTA (${pasta.length})` }]);
              updateFolderUI('Dados carregados do carmens_pacientes.json da pasta.');
            } },
          { label: `Usar o navegador (${state.patients.length}) e gravar`, className: 'btn-secundario', onClick: async () => {
              closeModal();
              const copia = await guardarCopiaConflito(arquivo);
              if (!copia) { showToast('Não consegui guardar a cópia da pasta. Nada foi gravado.'); return; }
              if (await writePatientsToFolder(true)) {
                addHistoryEntries([{ paciente: 'SISTEMA', campo: 'CONFERÊNCIA NA ABERTURA', antigo: copia, novo: 'GRAVADO DADOS DO NAVEGADOR' }]);
                persistToBrowser();
                showToast(`Navegador gravado na pasta. Cópia anterior: backups/${copia}`);
              }
            } },
          { label: 'Decidir depois', className: 'btn-secundario', onClick: () => { closeModal(); updateFolderUI('⚠️ Navegador e carmens_pacientes.json diferentes — nada foi alterado.'); } }
        ]
      });
    }

    async function guardarCopiaConflito(arquivo) {
      try {
        const dir = await state.dirHandle.getDirectoryHandle('backups', { create: true });
        const d = new Date(), pad = (n) => String(n).padStart(2, '0');
        const nome = `carmens_conflito_pacientes_${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}h${pad(d.getMinutes())}${pad(d.getSeconds())}.json`;
        const w = await (await dir.getFileHandle(nome, { create: true })).createWritable();
        await w.write(await arquivo.text());
        await w.close();
        return nome;
      } catch (e) { console.warn(e); return null; }
    }

    function bindGlobalEvents() {
      // Avisa antes de fechar/recarregar a aba com edição não salva
      window.addEventListener('beforeunload', (e) => {
        if (state.isEditing && hasPendingChanges()) { e.preventDefault(); e.returnValue = ''; }
      });

      // Arrastar e soltar documentos
      bindArrastarSoltarDocs();

      // Mensagens prontas do WhatsApp
      document.addEventListener('click', (e) => {
        if (e.target.closest('[data-wa-msg]')) abrirMensagensWhatsApp();
      });

      // Salvar
      const salvarPeloBotao = async () => {
        // A edição de paciente grava na hora (salvamento automático, sem janela de confirmação).
        if (state.isEditing) solicitarConfirmacaoSalvar();
        // Comissões e preços são persistidos na mesma ação, em qualquer tela.
        await salvarComissao();
        if (!state.isEditing) {
          updateStatusSaved();
          showToast('Dados e comissões salvos.');
        }
      };
      document.getElementById('btnTopoSalvar').addEventListener('click', salvarPeloBotao);
      document.getElementById('anSalvar').addEventListener('click', salvarPeloBotao);

      // Desfazer
      document.getElementById('btnDesfazer').addEventListener('click', desfazerUltimaAlteracao);

      // Histórico
      document.getElementById('btnHistorico').addEventListener('click', abrirModalHistorico);

      // Exportar / Importar
      document.getElementById('btnAbrirExportar').addEventListener('click', abrirModalExportar);
      document.getElementById('btnAbrirImportar').addEventListener('click', abrirModalImportar);

      // Segurança
      document.getElementById('btnSeguranca').addEventListener('click', abrirModalSeguranca);
      document.getElementById('btnVerificarPastas').addEventListener('click', abrirVerificacaoPastas);
      document.getElementById('btnConfig').addEventListener('click', () => { document.body.classList.remove('ver-analise'); document.body.classList.add('ver-config'); document.getElementById('configPage').scrollTop = 0; });
      document.getElementById('cfgVoltar').addEventListener('click', () => document.body.classList.remove('ver-config'));

      // Base de médicos
      document.getElementById('btnNovoMedico').addEventListener('click', () => abrirModalNovoMedico());
      document.getElementById('btnSyncMedicos').addEventListener('click', abrirModalSincronizarMedicos);
      document.getElementById('hiddenMedicosInput').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (f) await handleMedicosFileSelected(f);
        e.target.value = '';
      });

      // Pasta
      document.getElementById('btnEscolherPasta').addEventListener('click', escolherPastaLocal);
      document.getElementById('btnRecarregarPasta').addEventListener('click', async () => {
        if (bloqueadoPorEdicao('recarregar da pasta')) return;
        if (!state.dirHandle) { showToast('Nenhuma pasta selecionada.'); return; }
        const existing = await readPatientsFromFolder(state.dirHandle, true);
        if (existing && existing.length) {
          pushUndoSnapshot('Recarregar da pasta');
          state.patients = existing;
          garantirCodigos();
          state.selectedId = existing[0].id;
          persistToBrowser(); updateStatusSaved();
          renderSummaryStats(); renderPatientList(); renderDetailPane();
          showToast('Dados recarregados da pasta.');
        } else showToast('Não foi possível ler carmens_pacientes.json da pasta.');
      });

      // Novo paciente
      document.getElementById('btnNovoPaciente').addEventListener('click', iniciarNovoPaciente);

      // Busca
      const searchInput = document.getElementById('searchInput');
      const btnClear = document.getElementById('btnClearSearch');
      searchInput.addEventListener('input', () => {
        state.searchQuery = searchInput.value;
        btnClear.style.display = searchInput.value ? 'block' : 'none';
        renderPatientList();
      });
      btnClear.addEventListener('click', () => {
        searchInput.value = ''; state.searchQuery = '';
        btnClear.style.display = 'none';
        renderPatientList(); searchInput.focus();
      });

      // Aviso "mais pacientes fora do filtro": volta para TODOS mantendo o texto da busca
      document.getElementById('patientList').addEventListener('click', (e) => {
        if (!e.target.closest('[data-busca-todos]')) return;
        const todos = document.querySelector('.summary-card[data-filtro="todos"]');
        if (todos) todos.click();
      });

      // Filtros resumo
      document.querySelectorAll('.summary-card').forEach(card => {
        card.addEventListener('click', () => {
          document.querySelectorAll('.summary-card').forEach(c => c.classList.remove('ativo'));
          card.classList.add('ativo');
          state.activeFilter = card.dataset.filtro;
          state.anvisaAno = null;
          const labels = {
            todos: 'TODOS', com_responsavel: 'COM RESPONSÁVEL', sem_cpf: 'SEM CPF',
            sem_celular: 'SEM TELEFONE', sem_email: 'SEM E-MAIL', sem_medico: 'SEM MÉDICO', recompra: 'RECOMPRA',
            anvisa_alerta: 'ANVISA VENCIDA / A VENCER'
          };
          document.getElementById('filtroAtivoTag').textContent = labels[state.activeFilter] || 'TODOS';
          renderPatientList();
        });
      });

      // Anos do filtro ANVISA
      document.getElementById('anvisaAnosBar').addEventListener('click', (e) => {
        const b = e.target.closest('[data-anvisa-ano]');
        if (!b) return;
        state.anvisaAno = b.dataset.anvisaAno || null;
        document.getElementById('filtroAtivoTag').textContent = !state.anvisaAno ? 'ANVISA VENCIDA / A VENCER' : state.anvisaAno === 'sem' ? 'ANVISA SEM VALIDADE' : `ANVISA ${state.anvisaAno}`;
        renderPatientList();
      });

      // Modal backdrop close
      document.getElementById('btnModalClose').addEventListener('click', closeModal);
      document.getElementById('modalBackdrop').addEventListener('click', (e) => {
        if (e.target.id === 'modalBackdrop') closeModal();
      });

      // Import file
      document.getElementById('hiddenFileInput').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (f) await handleFileImportSelected(f);
        e.target.value = '';
      });

      // Restauração integral (ZIP com dados e documentos)
      document.getElementById('hiddenFullBackupInput').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (f) await restaurarBackupCompletoZIP(f);
        e.target.value = '';
      });

      // Documentos do paciente
      document.getElementById('hiddenDocInput').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (f) await anexarDocumento(f);
        else state.docAlvo = null;
        e.target.value = '';
      });

      // Lock screen
      document.getElementById('btnUnlock').addEventListener('click', tentarDesbloquear);
      document.getElementById('lockPinInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') tentarDesbloquear();
      });

      // Atalhos
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (state.isEditing) solicitarConfirmacaoSalvar();
        }
        if (e.key === 'Escape') {
          if (document.getElementById('modalBackdrop').classList.contains('aberto')) closeModal();
          else if (document.getElementById('temaPopover').classList.contains('aberto')) toggleTemaPopover(false);
        }
      });

      // ======= TEMA / COLOR PICKER =======
      const btnTema = document.getElementById('btnTemaMenu');
      btnTema.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleTemaPopover();
      });

      // Fechar popover ao clicar fora
      document.addEventListener('click', (e) => {
        const wrap = document.getElementById('temaMenuWrapper');
        if (wrap && !wrap.contains(e.target)) toggleTemaPopover(false);
      });

      const colorInput = document.getElementById('colorInput');
      const hexInput = document.getElementById('hexInput');
      colorInput.addEventListener('input', () => {
        state.tema.base = colorInput.value.toUpperCase();
        aplicarTemaCompleto();
      });
      hexInput.addEventListener('change', () => {
        let v = hexInput.value.trim();
        if (!v.startsWith('#')) v = '#' + v;
        if (!/^#[0-9a-f]{6}$/i.test(v)) {
          showToast('Cor inválida. Use formato #RRGGBB.');
          hexInput.value = state.tema.base.toUpperCase();
          return;
        }
        state.tema.base = v.toUpperCase();
        aplicarTemaCompleto();
      });

      document.querySelectorAll('.preset-swatch').forEach(btn => {
        btn.addEventListener('click', () => {
          state.tema.base = btn.dataset.cor.toUpperCase();
          aplicarTemaCompleto();
        });
      });

      document.querySelectorAll('.esquema-opcao').forEach(btn => {
        btn.addEventListener('click', () => {
          state.tema.esquema = btn.dataset.esquema;
          aplicarTemaCompleto();
        });
      });
    }
