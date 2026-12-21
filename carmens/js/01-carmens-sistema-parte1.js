
    /* ==========================================================
       CONSTANTES
       ========================================================== */
    const INITIAL_PATIENTS = [];

    const STORAGE_KEYS = {
      PATIENTS: 'pac_db_v1_patients',
      HISTORY: 'pac_db_v1_history',
      UNDO: 'pac_db_v1_undo',
      THEME: 'pac_db_v1_theme_6harm',
      PIN_HASH: 'pac_db_v1_pin_hash',
      PIN_TIMEOUT: 'pac_db_v1_pin_timeout',
      MEDICOS: 'pac_db_v1_medicos',
      LOGO: 'pac_db_v1_logo',
      DOC_PREFIX: 'pac_db_v1_doc_'
    };

    /* Nomes dos arquivos gravados na pasta principal — prefixo carmens_ para
       diferenciar das outras representadas no Windows Explorer. */
    const ARQ = {
      PACIENTES: 'carmens_pacientes.json',
      MEDICOS: 'carmens_medicos.json',
      COMISSOES: 'carmens_comissoes.json',
      MENSAGENS: 'carmens_mensagens.json'
    };
    /* Nomes usados antes da mudança (lidos só como alternativa) */
    const ARQ_ANTIGOS = {
      [ARQ.PACIENTES]: 'pacientes' + '.json',
      [ARQ.MEDICOS]: 'medicos' + '.json',
      [ARQ.COMISSOES]: 'comissoes' + '.json',
      [ARQ.MENSAGENS]: 'mensagens' + '.json'
    };

    /* Abre o arquivo pelo nome novo; se só existir o nome antigo, usa o antigo */
    async function abrirArquivoDados(handle, nome) {
      try { return await handle.getFileHandle(nome); }
      catch (e) {
        const antigo = ARQ_ANTIGOS[nome];
        if (!antigo) throw e;
        return await handle.getFileHandle(antigo);
      }
    }

    /* Troca única dos nomes antigos pelos novos (carmens_*.json).
       Uma cópia do arquivo antigo fica em backups/carmens_migrado_<nome> antes de ele sair da pasta. */
    const _pastasMigradas = new WeakSet();
    async function migrarNomesAntigos(handle) {
      if (!handle || _pastasMigradas.has(handle)) return;
      _pastasMigradas.add(handle);
      for (const [novo, antigo] of Object.entries(ARQ_ANTIGOS)) {
        let fhAntigo;
        try { fhAntigo = await handle.getFileHandle(antigo); } catch { continue; }
        try {
          const texto = await (await fhAntigo.getFile()).text();
          let existeNovo = true;
          try { await handle.getFileHandle(novo); } catch { existeNovo = false; }
          if (!existeNovo) {
            const w = await (await handle.getFileHandle(novo, { create: true })).createWritable();
            await w.write(texto); await w.close();
            const conferido = await (await (await handle.getFileHandle(novo)).getFile()).text();
            if (conferido !== texto) continue; /* não confere: mantém o antigo onde está */
          }
          const bk = await handle.getDirectoryHandle('backups', { create: true });
          const wb = await (await bk.getFileHandle(`carmens_migrado_${antigo}`, { create: true })).createWritable();
          await wb.write(texto); await wb.close();
          await handle.removeEntry(antigo);
        } catch (e) { console.warn('Não foi possível renomear', antigo, e); }
      }
    }

    const IDB_NAME = 'PacientesLocalFS_DB';
    const IDB_STORE = 'handles';
    const FOLDER_KEY = 'savedDirHandle';

    const CATALOGO_PRODUTOS = [
      '1500mg Óleo Full Spectrum CBD 30ml',
      '3000mg Full Spectrum Óleo CBD - 30ml',
      '6000mg Full Spectrum Óleo CBD - 30ml',
      '3000mg Óleo Kids Broad Spectrum CBD - 30ml',
      '2000mg Isolado Óleo CBD - 10ml',
      '6000mg Isolado Óleo CBD - 30ml',
      '6000mg Sports Isolado Óleo CBD - 30ml',
      "Carmen's Fit THCV-CBD - 30ml",
      'Carmen’s THC 300 mg',
      'Carmen’s THC-CBD 1:1',
      'CBG/CBD - Carmens Relief - 30ml',
      'CBN/CBD - Carmens Rest - 30ml',
      'Gomas de CBD 30mg/CBG 30mg/THC 3mg - Pain',
      'Gomas de CBD 30mg/CBN 30mg/THC 3mg - Sleep',
      'Gomas de CBD 50mg/CBG 50mg/THC 5mg - Pain (Forte)',
      'Gomas de CBD 50mg/CBN 50mg/THC 5mg - Sleep (forte)',
      'Pomada de CBD/CBG',
      '25mg Cápsulas Full Spectrum CBD',
      '50mg Cápsulas Full Spectrum CBD',
    ];

    const FIELD_LABELS = {
      nome: 'Nome do paciente', nascimento: 'Data de nascimento', identidade: 'Identidade (RG)',
      cpf: 'CPF do paciente', responsavel_nome: 'Nome do responsável', responsavel_cpf: 'CPF do responsável',
      responsavel_rg: 'RG do responsável', cep: 'CEP', rua: 'Rua / Logradouro', numero: 'Número',
      complemento: 'Complemento', bairro: 'Bairro', cidade: 'Cidade', estado: 'Estado (UF)',
      celular: 'Celular', senha_gov: 'Senha Gov', email: 'E-mail', senha_carmens: 'Senha Carmens',
      produto: 'Produto', medico: 'Médico', crm_medico: 'CRM do médico',
      posologia: 'Posologia (por tomada)', tomadas: 'Tomadas por dia', data_compra: 'Data da compra',
      frascos: 'Qtd. de frascos', validade_anvisa: 'Validade ANVISA'
    };

    /* Documentos por paciente */
    const DOC_DEFS = {
      RECEITA: { label: 'Receita do paciente', curto: 'Receita', base: 'receita' },
      RG: { label: 'RG (Identidade do paciente) / CPF', curto: 'RG / CPF', base: 'rg' },
      CPF: { label: 'CPF do paciente (anexo antigo)', curto: 'CPF', base: 'cpf' }, /* legado: não é mais exigido; só aparece se já houver arquivo anexado */
      COMPROVANTE_RESIDENCIA: { label: 'Comprovante de residência', curto: 'Comprovante', base: 'comprovante_residencia' },
      ANVISA: { label: 'Autorização da ANVISA', curto: 'ANVISA', base: 'anvisa' },
      DOC_RESPONSAVEL: { label: 'Documento do responsável', curto: 'Doc. Resp.', base: 'documento_responsavel' },
      /* legado: só aparecem se já houver arquivo anexado antes da unificação */
      RG_RESPONSAVEL: { label: 'RG do responsável (anexo antigo)', curto: 'RG Resp.', base: 'rg_responsavel' },
      CPF_RESPONSAVEL: { label: 'CPF do responsável (anexo antigo)', curto: 'CPF Resp.', base: 'cpf_responsavel' }
    };
    const DOC_PRINCIPAIS = ['RECEITA', 'RG', 'COMPROVANTE_RESIDENCIA', 'ANVISA'];
    const DOC_RESPONSAVEL = ['DOC_RESPONSAVEL', 'RG_RESPONSAVEL', 'CPF_RESPONSAVEL'];
    const DOC_MAX_BYTES_PASTA = 25 * 1024 * 1024;
    const DOC_MAX_BYTES_NAVEGADOR = 1.2 * 1024 * 1024;
    const DIAS_AVISO_ANVISA = 30;

    const SENSITIVE_FIELDS = new Set(['senha_gov', 'senha_carmens']);

    const ESQUEMA_NOMES = {
      analogo: 'Análogo',
      complementar: 'Complementar',
      triade: 'Tríade',
      tetrade: 'Tétrade',
      monocromatica: 'Monocromática'
    };

    const state = {
      patients: [],
      medicos: [],
      medicosMeta: {},
      selectedId: null,
      isEditing: false,
      isNewRecord: false,
      draft: null,
      searchQuery: '',
      activeFilter: 'todos',
      revealedSecrets: { senha_gov: false, senha_carmens: false },
      history: [],
      undoStack: [],
      dirHandle: null,
      lastSavedText: 'Tudo salvo',
      lastSavedTime: null,
      docPendentes: {},
      docAlvo: null,
      pastasOk: new Set(),
      inactivityTimer: null,
      tema: { base: '#0197BE', esquema: 'analogo' }
    };

    /* ==========================================================
       UTILITÁRIOS
       ========================================================== */
    function toUpperPT(val) {
      if (val === null || val === undefined) return '';
      return String(val).replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
    }
    function toUpperKeepTyping(val) {
      if (val === null || val === undefined) return '';
      return String(val).toLocaleUpperCase('pt-BR');
    }
    function stripAccents(str) {
      return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('pt-BR');
    }
    function onlyDigits(str) { return String(str || '').replace(/\D/g, ''); }

    function escapeHTML(str) {
      return String(str ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }

    function formatCPF(val) {
      const d = onlyDigits(val).slice(0, 11);
      if (!d) return '';
      if (d.length <= 3) return d;
      if (d.length <= 6) return `${d.slice(0,3)}.${d.slice(3)}`;
      if (d.length <= 9) return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6)}`;
      return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9,11)}`;
    }
    function formatCEP(val) {
      const d = onlyDigits(val).slice(0, 8);
      if (!d) return '';
      if (d.length <= 5) return d;
      return `${d.slice(0,5)}-${d.slice(5,8)}`;
    }
    function formatCelular(val) {
      const d = onlyDigits(val).slice(0, 11);
      if (!d) return '';
      if (d.length <= 2) return `(${d}`;
      if (d.length <= 6) return `(${d.slice(0,2)}) ${d.slice(2)}`;
      if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
      return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7,11)}`;
    }
    function formatDataNasc(val) {
      const d = onlyDigits(val).slice(0, 8);
      if (!d) return '';
      if (d.length <= 2) return d;
      if (d.length <= 4) return `${d.slice(0,2)}/${d.slice(2)}`;
      return `${d.slice(0,2)}/${d.slice(2,4)}/${d.slice(4,8)}`;
    }
    function formatCRM(val) { return onlyDigits(val); }

    function gerarSenhaCarmensAutomatica(nome, nascimento) {
      const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
      if (!partes.length) return '';
      const iniciais = partes.map((palavra, idx) => {
        const semAcento = palavra.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const match = semAcento.match(/[A-Za-z]/);
        if (!match) return '';
        const letra = match[0];
        return idx === 0 ? letra.toLocaleUpperCase('pt-BR') : letra.toLocaleLowerCase('pt-BR');
      }).join('');
      if (!iniciais) return '';
      const digitosNasc = onlyDigits(nascimento || '');
      let dataParte = '';
      if (digitosNasc.length >= 6) {
        const dd = digitosNasc.slice(0,2);
        const mm = digitosNasc.slice(2,4);
        const ano = digitosNasc.length >= 8 ? digitosNasc.slice(4,8) : digitosNasc.slice(4);
        const aa = ano.slice(-2);
        dataParte = `${dd}${mm}${aa}`;
      }
      return `${iniciais}${dataParte}@`;
    }

    function aplicarSenhaCarmensSugerida() {
      if (!state.isEditing || !state.draft) return;
      const gerada = gerarSenhaCarmensAutomatica(state.draft.nome, state.draft.nascimento);
      if (!gerada) {
        showToast('Preencha o nome do paciente (e opcionalmente o nascimento) para sugerir a senha.');
        return;
      }
      state.draft.senha_carmens = gerada;
      const inpCarmens = document.getElementById('input_senha_carmens');
      if (inpCarmens) inpCarmens.value = gerada;
      if (hasPendingChanges()) updateStatusUnsaved();
      showToast('Senha Carmens sugerida preenchida.');
    }

    function formatEnderecoCompleto(p) {
      if (!p) return '';
      const ruaNum = [p.rua, p.numero].filter(Boolean).join(', ');
      const bloco1 = [ruaNum, p.complemento, p.bairro].filter(Boolean).join(' - ');
      const cidadeUf = [p.cidade, p.estado].filter(Boolean).join(' - ');
      const completo = [bloco1, cidadeUf].filter(Boolean).join(', ');
      if (completo) return toUpperPT(completo);
      return toUpperPT(p.endereco || '');
    }

    function parseCodigo(val) {
      const n = parseInt(val, 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    function formatCodigo(n) { return `PAC ${String(parseCodigo(n)).padStart(3, '0')}`; }
    function proximoCodigo(lista = state.patients) {
      return lista.reduce((max, p) => Math.max(max, parseCodigo(p.codigo)), 0) + 1;
    }
    function garantirCodigos(lista = state.patients) {
      const usados = new Set();
      for (const p of lista) {
        const c = parseCodigo(p.codigo);
        if (c && !usados.has(c)) { p.codigo = c; usados.add(c); }
        else p.codigo = 0;
      }
      for (const p of lista) {
        if (p.codigo) continue;
        const m = String(p.id || '').match(/^pac_0*(\d+)/i);
        const n = m ? parseInt(m[1], 10) : 0;
        if (n > 0 && !usados.has(n)) { p.codigo = n; usados.add(n); }
      }
      let prox = 0;
      for (const c of usados) if (c > prox) prox = c;
      prox += 1;
      for (const p of lista) {
        if (p.codigo) continue;
        p.codigo = prox; usados.add(prox); prox += 1;
      }
      for (const p of lista) {
        if (!p.pasta_docs) p.pasta_docs = gerarPastaDocs(p);
      }
    }

    /* ==========================================================
       NORMALIZAÇÃO DE REGISTRO
       ========================================================== */
    function normalizePatientRecord(raw, fallbackId) {
      const p = {
        id: raw.id || fallbackId || `pac_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,
        codigo: parseCodigo(raw.codigo),
        nome: toUpperPT(raw.nome || raw['NOME PACIENTE'] || ''),
        nascimento: '',
        identidade: toUpperPT(raw.identidade || raw['IDENTIDADE'] || ''),
        cpf: '',
        responsavel_nome: toUpperPT(raw.responsavel_nome || raw['NOME RESPONSAVEL'] || ''),
        responsavel_cpf: '',
        responsavel_rg: toUpperPT(raw.responsavel_rg || raw['RG'] || ''),
        rua: toUpperPT(raw.rua || raw['RUA'] || raw['LOGRADOURO'] || ''),
        numero: toUpperPT(raw.numero || raw['NUMERO'] || ''),
        complemento: toUpperPT(raw.complemento || raw['COMPLEMENTO'] || ''),
        bairro: toUpperPT(raw.bairro || raw['BAIRRO'] || ''),
        cidade: toUpperPT(raw.cidade || raw['CIDADE'] || ''),
        estado: toUpperPT(raw.estado || raw['ESTADO'] || raw['UF'] || '').slice(0, 2),
        cep: '',
        celular: '',
        senha_gov: raw.senha_gov !== undefined && raw.senha_gov !== null ? String(raw.senha_gov).trim() : (raw['SENHA GOV'] !== undefined ? String(raw['SENHA GOV']).trim() : ''),
        email: toUpperPT(raw.email || raw['EMAIL'] || ''),
        senha_carmens: raw.senha_carmens !== undefined && raw.senha_carmens !== null ? String(raw.senha_carmens).trim() : (raw['SENHA CARMENS'] !== undefined ? String(raw['SENHA CARMENS']).trim() : ''),
        produto: toUpperPT(raw.produto || raw['PRODUTO'] || ''),
        medico: toUpperPT(raw.medico || raw['MEDICO'] || ''),
        crm_medico: onlyDigits(raw.crm_medico || raw['CRM MEDICO'] || raw['CRM'] || ''),
        frascos: onlyDigits(raw.frascos || raw['FRASCOS'] || raw['QTD FRASCOS'] || '').replace(/^0+/, ''),
        posologia: onlyDigits(raw.posologia || raw['POSOLOGIA'] || '').replace(/^0+/, ''),
        tomadas: (() => { const t = onlyDigits(raw.tomadas || raw['TOMADAS'] || ''); return ['1', '2', '3', '4'].includes(t) ? t : ''; })(),
        data_compra: '',
        validade_anvisa: '',
        documentos: normalizarDocumentos(raw.documentos),
        pasta_docs: String(raw.pasta_docs || '').replace(/[\\/:*?"<>|]/g, '').trim(),
        compras: normalizarCompras(raw.compras)
      };

      const rawNasc = String(raw.nascimento || raw['NASC PACIENTE'] || '').trim();
      if (rawNasc) {
        let dig = onlyDigits(rawNasc);
        if (dig.length === 7) dig = '0' + dig;
        p.nascimento = dig.length === 8 ? `${dig.slice(0,2)}/${dig.slice(2,4)}/${dig.slice(4,8)}` : toUpperPT(rawNasc);
      }

      const rawCompra = String(raw.data_compra || raw['DATA COMPRA'] || raw['DATA DA COMPRA'] || '').trim();
      if (rawCompra) {
        let dig = onlyDigits(rawCompra);
        if (dig.length === 7) dig = '0' + dig;
        p.data_compra = dig.length === 8 ? `${dig.slice(0,2)}/${dig.slice(2,4)}/${dig.slice(4,8)}` : toUpperPT(rawCompra);
      }

      const rawValAnvisa = raw.validade_anvisa !== undefined && raw.validade_anvisa !== null && raw.validade_anvisa !== ''
        ? raw.validade_anvisa
        : (raw['VALIDADE ANVISA'] || raw['ANVISA VALIDADE'] || raw['VALIDADE DA ANVISA'] || '');
      if (typeof rawValAnvisa === 'number' && rawValAnvisa > 20000 && rawValAnvisa < 80000) {
        p.validade_anvisa = formatarDataMedico(rawValAnvisa);
      } else if (String(rawValAnvisa).trim()) {
        const vs = String(rawValAnvisa).trim();
        let dig = onlyDigits(vs);
        if (dig.length === 7) dig = '0' + dig;
        p.validade_anvisa = dig.length === 8 ? `${dig.slice(0,2)}/${dig.slice(2,4)}/${dig.slice(4,8)}` : toUpperPT(vs);
      }

      const rawCpf = String(raw.cpf !== undefined ? raw.cpf : (raw['CPF PACIENTE'] || '')).trim();
      if (rawCpf) {
        let dig = onlyDigits(rawCpf);
        if (dig.length >= 9 && dig.length <= 11) { dig = dig.padStart(11,'0'); p.cpf = formatCPF(dig); }
        else p.cpf = toUpperPT(rawCpf);
      }

      const rawRespCpf = String(raw.responsavel_cpf !== undefined ? raw.responsavel_cpf : (raw['CPF'] || '')).trim();
      if (rawRespCpf) {
        let dig = onlyDigits(rawRespCpf);
        if (dig.length >= 9 && dig.length <= 11) { dig = dig.padStart(11,'0'); p.responsavel_cpf = formatCPF(dig); }
        else p.responsavel_cpf = toUpperPT(rawRespCpf);
      }

      const rawCep = String(raw.cep || raw['CEP'] || '').trim();
      if (rawCep) {
        let dig = onlyDigits(rawCep);
        if (dig.length >= 7 && dig.length <= 8) { dig = dig.padStart(8,'0'); p.cep = formatCEP(dig); }
        else p.cep = toUpperPT(rawCep);
      }

      const rawCel = String(raw.celular || raw['CELULAR'] || '').trim();
      if (rawCel) {
        let dig = onlyDigits(rawCel);
        if (dig.length === 10 || dig.length === 11) p.celular = formatCelular(dig);
        else p.celular = toUpperPT(rawCel);
      }

      const legacyEndereco = toUpperPT(raw.endereco || raw['ENDEREÇO'] || raw['ENDERECO'] || '');
      if (legacyEndereco && !p.rua && !p.bairro && !p.cidade && !p.estado) p.rua = legacyEndereco;

      return p;
    }

    /* ==========================================================
       POSOLOGIA / DURAÇÃO / RECOMPRA
       Premissas: 50 gotas por ml; gomas e cápsulas = 30 unidades por
       frasco; Carmen's THC 300 mg e THC-CBD 1:1 = 30 ml; pomada não
       se aplica; posologia = dose por tomada; mês = 30 dias;
       duração = (unidades do frasco × nº de frascos) / (dose × tomadas).
       ========================================================== */
    const GOTAS_POR_ML = 50;
    const DIAS_POR_MES = 30;
    const DIAS_AVISO_RECOMPRA = 15;
    const TOMADAS_LABELS = { '1': '1 vez ao dia', '2': '2 vezes ao dia', '3': '3 vezes ao dia', '4': '4 vezes ao dia' };

    function volumeMlProduto(prod) {
      const m = String(prod || '').match(/(\d+(?:[.,]\d+)?)\s*ml/i);
      return m ? parseFloat(m[1].replace(',', '.')) : null;
    }

    /* Retorna { total, unidade } do frasco; total = unidades por frasco (null = não se aplica) */
    function infoProduto(prod) {
      const s = stripAccents(prod || '');
      if (!s) return null;
      if (s.startsWith('POMADA')) return { total: null, unidade: 'aplicações' };
      if (s.startsWith('GOMAS')) return { total: 30, unidade: 'gomas' };
      if (s.includes('CAPSULAS')) return { total: 30, unidade: 'cápsulas' };
      const ml = volumeMlProduto(prod);
      if (ml) return { total: ml * GOTAS_POR_ML, unidade: 'gotas' };
      if (/^CARMEN.S THC/.test(s)) return { total: 30 * GOTAS_POR_ML, unidade: 'gotas' };
      return { total: null, unidade: 'unidades' };
    }

    function unidadeProduto(prod) {
      const info = infoProduto(prod);
      return info ? info.unidade : 'gotas';
    }

    function parseDataBR(str) {
      const d = onlyDigits(str);
      if (d.length !== 8) return null;
      const dia = parseInt(d.slice(0, 2), 10), mes = parseInt(d.slice(2, 4), 10) - 1, ano = parseInt(d.slice(4, 8), 10);
      const dt = new Date(ano, mes, dia);
      if (dt.getFullYear() !== ano || dt.getMonth() !== mes || dt.getDate() !== dia) return null;
      return dt;
    }

    function formatDateBR(dt) {
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
    }

    function pluralDias(n) { return `${n} ${n === 1 ? 'dia' : 'dias'}`; }

    function calcularDuracao(p) {
      const info = infoProduto(p && p.produto);
      const dose = parseInt(p && p.posologia, 10);
      const tomadas = parseInt(p && p.tomadas, 10);
      const frascos = parseInt(p && p.frascos, 10) || 1;
      if (!info || !info.total || !dose || !tomadas) return null;
      const dias = (info.total * frascos) / (dose * tomadas);
      return { dias, meses: dias / DIAS_POR_MES };
    }

    function formatarMeses(meses) {
      const txt = meses.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      return `${txt} ${txt === '1,0' ? 'mês' : 'meses'}`;
    }

    function statusRecompra(p) {
      const dur = calcularDuracao(p);
      const compra = parseDataBR(p && p.data_compra);
      if (!dur || !compra) return null;
      const termino = new Date(compra.getTime());
      termino.setDate(termino.getDate() + Math.floor(dur.dias));
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      const restantes = Math.round((termino - hoje) / 86400000);
      return { termino, restantes, alerta: restantes <= DIAS_AVISO_RECOMPRA };
    }

    function textosReposicao(p) {
      const dur = calcularDuracao(p);
      const st = statusRecompra(p);
      let duracao = '—';
      if (dur) duracao = `${formatarMeses(dur.meses)} (${pluralDias(Math.floor(dur.dias))})`;
      else if (p && p.produto) {
        const info = infoProduto(p.produto);
        if (!info || !info.total) duracao = 'Não se aplica a este produto';
      }
      let situacao = '—';
      if (st) {
        if (st.restantes < 0) situacao = `Recomprar — acabou há ${pluralDias(-st.restantes)}`;
        else if (st.restantes === 0) situacao = 'Recomprar — acaba hoje';
        else if (st.alerta) situacao = `Recomprar — faltam ${pluralDias(st.restantes)}`;
        else situacao = `Faltam ${pluralDias(st.restantes)}`;
      }
      return { duracao, termino: st ? formatDateBR(st.termino) : '—', situacao, alerta: Boolean(st && st.alerta) };
    }

    function renderCalcBoxHTML(label, id, texto, alerta) {
      const vazio = texto === '—';
      return `
        <div class="field-group">
          <div class="field-label"><span>${escapeHTML(label)}</span></div>
          <div class="field-control-wrap">
            <div id="${id}" class="field-value-box ${vazio ? 'vazio' : ''} ${alerta ? 'recompra-alerta' : ''}">${escapeHTML(texto)}</div>
          </div>
        </div>
      `;
    }

    function renderTomadasSelectHTML(value) {
      const val = String(value || '');
      if (state.isEditing) {
        const opts = Object.entries(TOMADAS_LABELS)
          .map(([k, l]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${l}</option>`).join('');
        return `
          <div class="field-group">
            <label class="field-label" for="input_tomadas"><span>Tomadas</span></label>
            <div class="field-control-wrap">
              <select id="input_tomadas" class="field-input"><option value="">Selecione…</option>${opts}</select>
            </div>
          </div>
        `;
      }
      const txt = TOMADAS_LABELS[val];
      return `
        <div class="field-group">
          <div class="field-label"><span>Tomadas</span></div>
          <div class="field-control-wrap">
            <div class="field-value-box ${txt ? '' : 'vazio'}">${txt || 'não informado'}</div>
          </div>
        </div>
      `;
    }

    function atualizarCalculoReposicao() {
      const cur = state.isEditing ? state.draft : getSelectedPatient();
      if (!cur) return;
      const t = textosReposicao(cur);
      const set = (id, texto, alerta) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = texto;
        el.classList.toggle('vazio', texto === '—');
        el.classList.toggle('recompra-alerta', Boolean(alerta));
      };
      set('calc_duracao', t.duracao, false);
      set('calc_termino', t.termino, false);
      set('calc_situacao', t.situacao, t.alerta);
    }

    /* ==========================================================
       AUTORIZAÇÃO ANVISA — situação da validade
       ========================================================== */
    function statusAnvisa(p) {
      const dt = parseDataBR(p && p.validade_anvisa);
      if (!dt) return null;
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      const restantes = Math.round((dt - hoje) / 86400000);
      return {
        validade: dt,
        restantes,
        vencida: restantes < 0,
        alerta: restantes <= DIAS_AVISO_ANVISA
      };
    }

    function textoAnvisa(p) {
      const raw = String((p && p.validade_anvisa) || '').trim();
      const st = statusAnvisa(p);
      if (!st) {
        return { texto: raw ? 'Data inválida' : '—', alerta: false, ok: false, vencida: false };
      }
      if (st.restantes < 0) return { texto: `Vencida há ${pluralDias(-st.restantes)}`, alerta: true, ok: false, vencida: true };
      if (st.restantes === 0) return { texto: 'Vence hoje', alerta: true, ok: false, vencida: false };
      if (st.restantes <= DIAS_AVISO_ANVISA) return { texto: `Vence em breve — faltam ${pluralDias(st.restantes)}`, alerta: true, ok: false, vencida: false };
      return { texto: `Válida — faltam ${pluralDias(st.restantes)}`, alerta: false, ok: true, vencida: false };
    }

    function renderAnvisaBoxHTML(p) {
      const t = textoAnvisa(p);
      return `
        <div class="field-group">
          <div class="field-label"><span>Situação da autorização</span></div>
          <div class="field-control-wrap">
            <div id="calc_anvisa" class="field-value-box ${t.texto === '—' ? 'vazio' : ''} ${t.vencida ? 'recompra-alerta' : ''} ${t.alerta && !t.vencida ? 'anvisa-avencer' : ''} ${t.ok ? 'anvisa-ok' : ''}">${escapeHTML(t.texto)}</div>
          </div>
        </div>
      `;
    }

    function atualizarSituacaoAnvisa() {
      const cur = state.isEditing ? state.draft : getSelectedPatient();
      if (!cur) return;
      const t = textoAnvisa(cur);
      const el = document.getElementById('calc_anvisa');
      if (el) {
        el.textContent = t.texto;
        el.classList.toggle('vazio', t.texto === '—');
        el.classList.toggle('recompra-alerta', t.vencida);
        el.classList.toggle('anvisa-avencer', t.alerta && !t.vencida);
        el.classList.toggle('anvisa-ok', t.ok);
      }
      const badge = document.getElementById('badgeAnvisaHeader');
      if (badge) {
        badge.style.display = t.alerta ? '' : 'none';
        badge.textContent = t.vencida ? 'ANVISA VENCIDA' : 'ANVISA A VENCER';
        badge.classList.toggle('badge-anvisa-vencida', t.vencida);
        badge.classList.toggle('badge-anvisa-avencer', !t.vencida);
      }
    }

    /* ==========================================================
       DOCUMENTOS POR PACIENTE — pasta individual
       Estrutura na pasta local:  documentos/PAC_001_NOME_DO_PACIENTE/cpf.jpg ...
       Metadados: paciente.documentos[TIPO] = { nome, arquivo, mime, tamanho, data, storage }
       ========================================================== */
    function sanitizarNomeArquivo(str) {
      return String(str || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    }

    function gerarPastaDocs(p) {
      const cod = String(parseCodigo(p.codigo)).padStart(3, '0');
      const nome = sanitizarNomeArquivo(p.nome).toUpperCase().slice(0, 60).replace(/_+$/, '');
      return `PAC_${cod}${nome ? '_' + nome : ''}`;
    }

    function pastaDocsPaciente(p) {
      if (!p.pasta_docs) p.pasta_docs = gerarPastaDocs(p);
      return p.pasta_docs;
    }

    function normalizarDocumentos(raw) {
      const out = {};
      for (const t of DOC_PRINCIPAIS) out[t] = null;
      if (raw && typeof raw === 'object') {
        for (const [tipo, m] of Object.entries(raw)) {
          if (!/^[A-Z0-9_]+$/.test(tipo) || !m || typeof m !== 'object' || !m.arquivo) continue;
          const meta = {
            nome: String(m.nome || m.arquivo),
            arquivo: String(m.arquivo),
            mime: String(m.mime || ''),
            tamanho: Number(m.tamanho) || 0,
            data: String(m.data || ''),
            storage: m.storage === 'pasta' ? 'pasta' : 'navegador'
          };
          if (m.rotulo) meta.rotulo = String(m.rotulo);
          out[tipo] = meta;
        }
      }
      return out;
    }

    function rotuloDoc(tipo, meta) {
      if (DOC_DEFS[tipo]) return DOC_DEFS[tipo].label;
      return (meta && meta.rotulo) ? `Anexo extra — ${meta.rotulo}` : 'Anexo extra';
    }

    function listaDocsExibicao(p) {
      const docs = (p && p.documentos) || {};
      const temResp = Boolean(p && (p.responsavel_nome || p.responsavel_cpf || p.responsavel_rg));
      const tipos = [...DOC_PRINCIPAIS];
      if (docs.CPF) tipos.splice(2, 0, 'CPF'); // preserva CPF já anexado antes desta mudança
      if (temResp || docs.DOC_RESPONSAVEL) tipos.push('DOC_RESPONSAVEL');
      for (const t of ['RG_RESPONSAVEL', 'CPF_RESPONSAVEL']) if (docs[t]) tipos.push(t); // anexos antigos preservados
      for (const t of Object.keys(docs)) if (!DOC_DEFS[t] && docs[t]) tipos.push(t);
      return tipos;
    }

    function docBtnHTML(tipo, p) {
      const def = DOC_DEFS[tipo];
      const meta = p && p.documentos && p.documentos[tipo];
      const titulo = meta ? `Abrir ${def.label} (${meta.nome})` : `Anexar ${def.label}`;
      return `<button type="button" class="btn-doc ${meta ? 'anexado' : 'pendente'}" data-doc-abrir="${tipo}" title="${escapeHTML(titulo)}">📄 ${escapeHTML(def.curto)}</button>`;
    }

    function formatBytes(n) {
      const v = Number(n) || 0;
      if (v < 1024) return `${v} B`;
      if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
      return `${(v / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
    }

    function formatarDataEnvio(iso) {
      const d = new Date(iso);
      if (!iso || isNaN(d.getTime())) return '—';
      return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function extensaoArquivo(file) {
      const m = String(file.name || '').match(/\.([A-Za-z0-9]{1,5})$/);
      if (m) return m[1].toLowerCase();
      const mapa = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
      return mapa[file.type] || 'bin';
    }

    function mimePorNome(nome) {
      const ext = (String(nome).match(/\.([A-Za-z0-9]+)$/) || [])[1];
      const mapa = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
      return mapa[String(ext || '').toLowerCase()] || 'application/octet-stream';
    }

    function nomeArquivoDoc(tipo, file) {
      const ext = extensaoArquivo(file);
      if (DOC_DEFS[tipo]) return `${DOC_DEFS[tipo].base}.${ext}`;
      const rot = sanitizarNomeArquivo(String(file.name || '').replace(/\.[^.]+$/, '')).toLowerCase().slice(0, 40) || 'anexo';
      return `extra_${tipo.replace(/^EXTRA_/, '').toLowerCase()}_${rot}.${ext}`;
    }

    function novoTipoExtra() { return `EXTRA_${Date.now().toString(36).toUpperCase()}`; }

    function chaveDocNavegador(pacienteId, tipo) { return `${STORAGE_KEYS.DOC_PREFIX}${pacienteId}__${tipo}`; }
    function limparDocNavegador(pacienteId, tipo) { try { localStorage.removeItem(chaveDocNavegador(pacienteId, tipo)); } catch {} }

    function lerComoDataURL(file) {
      return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
    }

    /* Lê todos os bytes do arquivo escolhido e devolve um File independente do original no disco */
    async function copiarArquivoParaMemoria(file) {
      const buf = await file.arrayBuffer();
      const nome = file.name || 'anexo';
      return new File([buf], nome, { type: file.type || mimePorNome(nome), lastModified: file.lastModified || Date.now() });
    }

    async function abrirPastaDocs(p, create) {
      const root = await state.dirHandle.getDirectoryHandle('documentos', { create });
      return root.getDirectoryHandle(pastaDocsPaciente(p), { create });
    }

    /* Garante documentos/<PAC_XXX_NOME>/ para todos os pacientes (uma vez por sessão/paciente) */
    async function garantirPastasDocsTodos() {
      if (!state.dirHandle) return;
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', false))) return;
        const root = await state.dirHandle.getDirectoryHandle('documentos', { create: true });
        let criadas = 0;
        for (const p of state.patients) {
          const nome = pastaDocsPaciente(p);
          if (state.pastasOk.has(nome)) continue;
          await root.getDirectoryHandle(nome, { create: true });
          state.pastasOk.add(nome);
          criadas++;
        }
        if (criadas > 0) {
          updateFolderUI(`Subpastas de pacientes prontas em ${state.dirHandle.name}/documentos`);
          renderDetailPane();
        }
      } catch (e) { console.warn('Não foi possível preparar as pastas de documentos:', e); }
    }

    /* Grava o binário (pasta local preferencialmente; senão navegador) e devolve os metadados */
    async function gravarArquivoDoc(p, tipo, file, antigo, rotulo) {
      const arquivo = nomeArquivoDoc(tipo, file);
      const meta = {
        nome: file.name || arquivo,
        arquivo,
        mime: file.type || mimePorNome(arquivo),
        tamanho: file.size,
        data: new Date().toISOString(),
        storage: 'navegador'
      };
      if (rotulo) meta.rotulo = rotulo;

      if (state.dirHandle) {
        try {
          if (await verifyPermission(state.dirHandle, 'readwrite', true)) {
            const dir = await abrirPastaDocs(p, true);
            const fh = await dir.getFileHandle(arquivo, { create: true });
            const w = await fh.createWritable();
            await w.write(file);
            await w.close();
            // Confere se a cópia realmente ficou na pasta do paciente antes de considerar o anexo salvo
            const gravado = await (await dir.getFileHandle(arquivo)).getFile();
            if (gravado.size !== file.size) throw new Error('Tamanho divergente após gravar na pasta do paciente');
            if (antigo && antigo.arquivo && antigo.arquivo !== arquivo) {
              try { await dir.removeEntry(antigo.arquivo); } catch {}
            }
            limparDocNavegador(p.id, tipo);
            state.pastasOk.add(pastaDocsPaciente(p));
            meta.storage = 'pasta';
            return meta;
          }
        } catch (e) { console.warn('Falha ao gravar na pasta do paciente:', e); }
        showToast('Falha na pasta — usando o navegador.');
      }

      if (file.size > DOC_MAX_BYTES_NAVEGADOR) {
        showToast('Arquivo grande demais — selecione uma pasta local.');
        return null;
      }
      try {
        const dataUrl = await lerComoDataURL(file);
        localStorage.setItem(chaveDocNavegador(p.id, tipo), dataUrl);
        return meta;
      } catch (e) {
        console.warn('Quota do navegador:', e);
        showToast('Sem espaço no navegador — selecione uma pasta local.');
        return null;
      }
    }

    async function removerArquivoDoc(p, tipo, meta) {
      limparDocNavegador(p.id, tipo);
      if (!meta || !meta.arquivo || !state.dirHandle) return;
      try {
        if (await verifyPermission(state.dirHandle, 'readwrite', true)) {
          const dir = await abrirPastaDocs(p, false);
          await dir.removeEntry(meta.arquivo);
        }
      } catch (e) { console.warn('Arquivo não removido da pasta:', e); }
    }

    async function lerDocDaPasta(p, tipo, meta) {
      if (!state.dirHandle) return null;
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', true))) return null;
        const dir = await abrirPastaDocs(p, false);
        let file = null;
        try { file = await (await dir.getFileHandle(meta.arquivo)).getFile(); } catch {}
        if (!file && DOC_DEFS[tipo]) {
          for await (const [nome, entry] of dir.entries()) {
            if (entry.kind === 'file' && nome.toLowerCase().startsWith(DOC_DEFS[tipo].base + '.')) { file = await entry.getFile(); break; }
          }
        }
        // Lê os bytes da cópia que está na pasta do paciente (nunca do arquivo de origem)
        return file ? new Blob([await file.arrayBuffer()], { type: file.type || meta.mime || mimePorNome(file.name) }) : null;
      } catch { return null; }
    }

    async function obterBlobDoc(p, tipo, meta) {
      const pend = state.isNewRecord ? state.docPendentes[tipo] : null;
      if (pend && pend.file) return pend.file;
      const base = state.patients.find(x => x.id === p.id) || p;
      const daPasta = await lerDocDaPasta(base, tipo, meta);
      if (daPasta) return daPasta;
      try {
        const dataUrl = localStorage.getItem(chaveDocNavegador(p.id, tipo));
        if (dataUrl) {
          const blob = await (await fetch(dataUrl)).blob();
          return new Blob([blob], { type: meta.mime || blob.type || mimePorNome(meta.arquivo) });
        }
      } catch (e) { console.warn(e); }
      return null;
    }

    function alvoDoc() { return state.isEditing ? state.draft : getSelectedPatient(); }

    /* Atualiza metadados no paciente salvo e, se estiver em edição, também no rascunho */
    function aplicarMetaDoc(pacienteId, tipo, meta) {
      const aplicar = (obj) => {
        if (!obj) return;
        if (!obj.documentos) obj.documentos = normalizarDocumentos({});
        if (meta) obj.documentos[tipo] = JSON.parse(JSON.stringify(meta));
        else if (DOC_PRINCIPAIS.includes(tipo)) obj.documentos[tipo] = null;
        else delete obj.documentos[tipo];
      };
      aplicar(state.patients.find(x => x.id === pacienteId));
      if (state.isEditing && state.draft && state.draft.id === pacienteId) aplicar(state.draft);
    }

    /* Lê o texto embutido em PDFs de autorização e tenta localizar a validade.
       PDFs escaneados (somente imagem) precisam de OCR, não suportado nesta versão. */
    function dataBRValidaTexto(txt) {
      const m = String(txt || '').match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/);
      if (!m) return null;
      const d = `${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}`;
      return parseDataBR(d) ? d : null;
    }

    /* pdf.js embutido: o "worker" é carregado sob demanda e roda na própria página (funciona offline e em file://) */
    function carregarMotorPdf() {
      if (globalThis.pdfjsWorker && globalThis.pdfjsWorker.WorkerMessageHandler) return true;
      const fonte = document.getElementById('pdfjsWorkerSrc');
      if (!fonte) return false;
      const s = document.createElement('script');
      s.textContent = fonte.textContent;
      document.head.appendChild(s);
      return Boolean(globalThis.pdfjsWorker && globalThis.pdfjsWorker.WorkerMessageHandler);
    }

    async function extrairValidadeAnvisaPDF(file) {
      if (!file || file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return null;
      if (!window.pdfjsLib || !carregarMotorPdf()) {
        showToast('Leitura de PDF indisponível: a biblioteca de PDF não carregou.');
        return null;
      }
      try {
        const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
        let texto = '';
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          const content = await page.getTextContent();
          texto += '\n' + content.items.map(it => it.str || '').join(' ');
        }
        if (!texto.trim()) {
          showToast('PDF sem texto selecionável. Parece digitalizado; não foi possível ler a validade automaticamente.');
          return null;
        }
        const linhas = texto.split(/[\n\r]+/).map(x => x.replace(/\s+/g,' ').trim()).filter(Boolean);
        const termos = /(validade|v[aá]lido\s+at[eé]|vig[eê]ncia|expira|vencimento|vence\s+em|valid\s+until)/i;
        // Prioriza datas na mesma linha ou próximas da palavra-chave de validade.
        for (let i = 0; i < linhas.length; i++) {
          if (!termos.test(linhas[i])) continue;
          const trecho = [linhas[i], linhas[i+1] || '', linhas[i+2] || ''].join(' ');
          const data = dataBRValidaTexto(trecho);
          if (data) return data;
          const iso = trecho.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
          if (iso) { const d = `${iso[3]}/${iso[2]}/${iso[1]}`; if (parseDataBR(d)) return d; }
        }
        // Fallback: aceita a data mais futura do texto somente se o documento mencionar validade.
        if (termos.test(texto)) {
          const dates = [...texto.matchAll(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/g)]
            .map(m => `${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}`)
            .filter(d => parseDataBR(d));
          if (dates.length) return dates.sort((a,b) => parseDataBR(b)-parseDataBR(a))[0];
        }
        showToast('Não encontrei uma data de validade clara no PDF. Confira e preencha manualmente.');
        return null;
      } catch (err) {
        console.warn('Falha ao ler autorização ANVISA PDF:', err);
        showToast('Não consegui ler o PDF. A autorização será anexada normalmente; preencha a validade manualmente.');
        return null;
      }
    }

    async function aplicarValidadeAnvisaExtraida(p, data) {
      if (!p || !data) return false;
      const atual = String(p.validade_anvisa || '').trim();
      if (atual && atual !== data && !window.confirm(`O PDF indica validade ${data}, mas o cadastro está ${atual}. Deseja substituir pela data extraída?`)) return false;
      if (state.isEditing || state.isNewRecord) {
        if (state.draft) state.draft.validade_anvisa = data;
        updateStatusUnsaved();
      } else {
        const saved = state.patients.find(x => x.id === p.id);
        if (saved) saved.validade_anvisa = data;
        persistToBrowser();
        await writePatientsToFolder(true);
      }
      showToast(`Validade ANVISA identificada: ${data}`);
      return true;
    }

    /* Só é permitido anexar/substituir/remover documentos em modo de edição ou cadastro novo */
    function podeAlterarDocs() { return Boolean(state.isEditing || state.isNewRecord); }
    function avisoSomenteEdicao() { showToast('Clique em "Editar" (ou "Novo paciente") para anexar, substituir ou remover documentos.'); }

    function abrirSeletorDoc(tipo) {
      if (!podeAlterarDocs()) { avisoSomenteEdicao(); return; }
      const p = alvoDoc();
      if (!p) { showToast('Selecione um paciente.'); return; }
      state.docAlvo = { tipo, pacienteId: p.id };
      const fi = document.getElementById('hiddenDocInput');
      fi.value = '';
      fi.click();
    }

    async function anexarDocumento(file) {
      const alvo = state.docAlvo;
      state.docAlvo = null;
      if (!podeAlterarDocs()) { avisoSomenteEdicao(); return; }
      const p = alvoDoc();
      if (!file || !alvo || !p || p.id !== alvo.pacienteId) return;
      const tipo = alvo.tipo;

      const tipoOk = file.type === 'application/pdf' || String(file.type).startsWith('image/') || /\.(pdf|jpe?g|png|webp|gif|bmp|heic)$/i.test(file.name);
      if (!tipoOk) { showToast('Use uma imagem ou um PDF.'); return; }
      if (file.size > DOC_MAX_BYTES_PASTA) { showToast('Arquivo acima de 25 MB.'); return; }

      // Copia o conteúdo para a memória AGORA: a partir daqui o sistema não depende mais do arquivo de origem
      // (Downloads etc.). Se o original for apagado/movido, o anexo continua íntegro.
      try { file = await copiarArquivoParaMemoria(file); }
      catch (e) {
        console.warn('Falha ao ler o arquivo de origem:', e);
        showToast('Não consegui ler o arquivo selecionado. Verifique se ele ainda existe e tente novamente.');
        return;
      }

      // Ao anexar autorização ANVISA em PDF, tenta extrair sua validade e preencher o campo do cadastro.
      if (tipo === 'ANVISA' && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
        const validadeDetectada = await extrairValidadeAnvisaPDF(file);
        if (validadeDetectada) await aplicarValidadeAnvisaExtraida(p, validadeDetectada);
      }

      const antigo = p.documentos && p.documentos[tipo];
      const rotulo = DOC_DEFS[tipo] ? '' : (String(file.name).replace(/\.[^.]+$/, '').slice(0, 40) || (antigo && antigo.rotulo) || '');

      if (state.isNewRecord) {
        if (!state.dirHandle && file.size > DOC_MAX_BYTES_NAVEGADOR) {
          showToast('Arquivo grande demais — selecione uma pasta local.');
          return;
        }
        state.docPendentes[tipo] = { file };
        const arquivo = nomeArquivoDoc(tipo, file);
        const meta = {
          nome: file.name || arquivo, arquivo, mime: file.type || mimePorNome(arquivo), tamanho: file.size,
          data: new Date().toISOString(), storage: state.dirHandle ? 'pasta' : 'navegador', pendente: true
        };
        if (rotulo) meta.rotulo = rotulo;
        aplicarMetaDoc(p.id, tipo, meta);
        updateStatusUnsaved();
        renderDetailPane();
        showToast('Anexado — será gravado ao salvar.');
        return;
      }

      const base = state.patients.find(x => x.id === p.id) || p;
      const meta = await gravarArquivoDoc(base, tipo, file, antigo, rotulo);
      if (!meta) return;
      aplicarMetaDoc(p.id, tipo, meta);
      addHistoryEntries([{
        paciente: base.nome, campo: `Documento — ${rotuloDoc(tipo, meta)}`,
        antigo: antigo ? antigo.nome : '(vazio)', novo: meta.nome
      }]);
      persistToBrowser();
      await writePatientsToFolder(true);
      if (state.isEditing && hasPendingChanges()) updateStatusUnsaved();
      renderDetailPane();
      showToast(meta.storage === 'pasta' ? 'Documento gravado na pasta.' : 'Documento salvo no navegador.');
    }

    /* Ao salvar um novo paciente: grava os arquivos que estavam aguardando */
    async function persistirDocsPendentes(norm) {
      const pend = state.docPendentes || {};
      for (const [tipo, item] of Object.entries(pend)) {
        const prev = norm.documentos && norm.documentos[tipo];
        const meta = await gravarArquivoDoc(norm, tipo, item.file, null, prev && prev.rotulo ? prev.rotulo : '');
        if (!norm.documentos) norm.documentos = normalizarDocumentos({});
        if (meta) norm.documentos[tipo] = meta;
        else if (DOC_PRINCIPAIS.includes(tipo)) norm.documentos[tipo] = null;
        else delete norm.documentos[tipo];
      }
      state.docPendentes = {};
    }

    function confirmarRemoverDoc(tipo) {
      if (!podeAlterarDocs()) { avisoSomenteEdicao(); return; }
      const p = alvoDoc();
      const meta = p && p.documentos && p.documentos[tipo];
      if (!p || !meta) return;
      openModal({
        title: 'Remover anexo?',
        bodyHTML: `<p style="margin:0;">Remover <strong>${escapeHTML(rotuloDoc(tipo, meta))}</strong> de <strong>${escapeHTML(p.nome || 'paciente')}</strong>?</p>
          <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">O arquivo <em>${escapeHTML(meta.nome)}</em> será excluído da pasta do paciente.</p>`,
        buttons: [
          { label: 'Remover', className: 'btn-perigo', onClick: async () => { closeModal(); await removerDocumento(tipo); } },
          { label: 'Cancelar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
    }

    async function removerDocumento(tipo) {
      if (!podeAlterarDocs()) { avisoSomenteEdicao(); return; }
      const p = alvoDoc();
      const meta = p && p.documentos && p.documentos[tipo];
      if (!p || !meta) return;
      if (state.isNewRecord) {
        delete state.docPendentes[tipo];
        aplicarMetaDoc(p.id, tipo, null);
        renderDetailPane();
        showToast('Anexo removido.');
        return;
      }
      const base = state.patients.find(x => x.id === p.id) || p;
      await removerArquivoDoc(base, tipo, meta);
      aplicarMetaDoc(p.id, tipo, null);
      addHistoryEntries([{ paciente: base.nome, campo: `Documento — ${rotuloDoc(tipo, meta)}`, antigo: meta.nome, novo: '(removido)' }]);
      persistToBrowser();
      await writePatientsToFolder(true);
      if (state.isEditing && hasPendingChanges()) updateStatusUnsaved();
      renderDetailPane();
      showToast('Anexo removido.');
    }

    function baixarBlobDireto(nome, blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nome;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    async function abrirDocumento(tipo) {
      const p = alvoDoc();
      if (!p) { showToast('Selecione um paciente.'); return; }
      const meta = p.documentos && p.documentos[tipo];
      if (!meta) { abrirSeletorDoc(tipo); return; }
      const blob = await obterBlobDoc(p, tipo, meta);
      if (!blob) {
        openModal({
          title: 'Arquivo não encontrado',
          bodyHTML: `<p style="margin:0;">O arquivo <strong>${escapeHTML(meta.nome)}</strong> está registrado, mas não foi localizado na pasta do paciente nem no navegador.</p>
            <p style="margin:0; font-size:12.5px; color:var(--texto-secundario);">Anexe o documento novamente para restaurá-lo.</p>`,
          buttons: [
            { label: 'Anexar novamente', className: 'btn-primario', onClick: () => { closeModal(); abrirSeletorDoc(tipo); } },
            { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }
          ]
        });
        return;
      }
      mostrarVisualizadorDoc(p, tipo, meta, blob);
    }

    function mostrarVisualizadorDoc(p, tipo, meta, blob) {
      const url = URL.createObjectURL(blob);
      const nomeArq = meta.arquivo || meta.nome || '';
      const pdf = blob.type === 'application/pdf' || /\.pdf$/i.test(nomeArq);
      const img = !pdf && (String(blob.type).startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp)$/i.test(nomeArq));
      const titulo = `${rotuloDoc(tipo, meta)} — ${p.nome || 'Paciente'}`;
      const info = `<div class="doc-viewer-info">${escapeHTML(meta.nome)} · ${formatBytes(meta.tamanho || blob.size)} · enviado em ${escapeHTML(formatarDataEnvio(meta.data))}</div>`;

      let corpo;
      if (pdf) {
        corpo = `${info}<iframe class="doc-viewer-pdf" src="${url}" title="${escapeHTML(titulo)}"></iframe>`;
      } else if (img) {
        corpo = `${info}
          <div class="doc-viewer-toolbar">
            <button type="button" class="btn-icon" id="docZoomMenos" title="Diminuir zoom">−</button>
            <span id="docZoomLabel" class="doc-zoom-label">100%</span>
            <button type="button" class="btn-icon" id="docZoomMais" title="Aumentar zoom">+</button>
            <button type="button" class="btn-icon" id="docGirar" title="Girar 90°">⟳ Girar</button>
            <button type="button" class="btn-icon" id="docAjustar" title="Ajustar à tela">Ajustar</button>
          </div>
          <div class="doc-viewer-stage" id="docStage"><div class="doc-viewer-wrap" id="docWrap"><img id="docImg" src="${url}" alt="${escapeHTML(titulo)}" /></div></div>`;
      } else {
        corpo = `${info}<p style="margin:0;">Pré-visualização indisponível para este formato. Use <strong>Baixar</strong> para abrir o arquivo.</p>`;
      }

      openModal({
        title: titulo,
        large: true,
        bodyHTML: corpo,
        buttons: [
          { label: 'Baixar', className: 'btn-primario', onClick: () => baixarBlobDireto(meta.nome || nomeArq, blob) },
          ...(podeAlterarDocs() ? [
            { label: 'Substituir arquivo', className: 'btn-secundario', onClick: () => { closeModal(); abrirSeletorDoc(tipo); } },
            { label: 'Remover anexo', className: 'btn-perigo', onClick: () => { closeModal(); confirmarRemoverDoc(tipo); } }
          ] : []),
          { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });
      const box = document.getElementById('modalBox');
      box.classList.add('modal-doc');
      _modalCloseHandlers.push(() => { URL.revokeObjectURL(url); box.classList.remove('modal-doc'); });

      if (img) {
        let zoom = 1, rot = 0;
        const imgEl = document.getElementById('docImg');
        const wrap = document.getElementById('docWrap');
        const stage = document.getElementById('docStage');
        const lbl = document.getElementById('docZoomLabel');
        const aplicar = () => {
          const nw = imgEl.naturalWidth || 1, nh = imgEl.naturalHeight || 1;
          const maxW = Math.max(120, stage.clientWidth - 24);
          const maxH = Math.max(120, stage.clientHeight - 24);
          const fit = Math.min(maxW / nw, maxH / nh, 1);
          const w = nw * fit * zoom, h = nh * fit * zoom;
          const r = ((rot % 360) + 360) % 360;
          const troca = r === 90 || r === 270;
          wrap.style.width = `${troca ? h : w}px`;
          wrap.style.height = `${troca ? w : h}px`;
          imgEl.style.width = `${w}px`;
          imgEl.style.height = `${h}px`;
          imgEl.style.transform = `translate(-50%, -50%) rotate(${r}deg)`;
          lbl.textContent = `${Math.round(zoom * 100)}%`;
        };
        imgEl.addEventListener('load', aplicar);
        imgEl.addEventListener('error', () => {
          stage.innerHTML = '<p style="margin:12px;">Não foi possível exibir esta imagem. Use Baixar.</p>';
        });
        document.getElementById('docZoomMenos').addEventListener('click', () => { zoom = Math.max(0.25, +(zoom - 0.25).toFixed(2)); aplicar(); });
        document.getElementById('docZoomMais').addEventListener('click', () => { zoom = Math.min(5, +(zoom + 0.25).toFixed(2)); aplicar(); });
        document.getElementById('docGirar').addEventListener('click', () => { rot = (rot + 90) % 360; aplicar(); });
        document.getElementById('docAjustar').addEventListener('click', () => { zoom = 1; rot = 0; aplicar(); });
        if (imgEl.complete && imgEl.naturalWidth) aplicar();
      }
    }

    /* ==========================================================
       MENSAGENS PRONTAS PARA WHATSAPP (link wa.me — envio manual)
       Para mudar o nome que assina as mensagens, edite a linha abaixo.
       ========================================================== */
    const MSG_ASSINATURA = 'Schibelgs Representações'; // nome da empresa, usado na abertura
    const MSG_APRESENTACAO = `Aqui é da ${MSG_ASSINATURA}, representante da Carmen's Medicinal.`; // frase de abertura
    const MSG_ASSINATURA_BLOCO = 'João Paulo Schibelgs\nSchibelgs Representações\nFarmacêutico Bioquímico — CRF-BA 3403'; // rodapé de todas as mensagens

    function saudacaoHora() {
      const h = new Date().getHours();
      return h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
    }

    function primeiroNomeMsg(p) {
      const n = String((p && p.nome) || '').trim().split(/\s+/)[0] || '';
      return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : '';
    }

    function temResponsavelMsg(p) {
      return Boolean(p && (p.responsavel_nome || p.responsavel_cpf || p.responsavel_rg));
    }

    /* Abertura: fala direto com o paciente; se houver responsável, fala "sobre" o paciente */
    function aberturaMsg(p) {
      const nome = primeiroNomeMsg(p);
      if (temResponsavelMsg(p)) {
        return `${saudacaoHora()}! Tudo bem? ${MSG_APRESENTACAO}${nome ? ` Estou entrando em contato sobre o tratamento de ${nome}.` : ''}`;
      }
      return `${saudacaoHora()}${nome ? `, ${nome}` : ''}! Tudo bem? ${MSG_APRESENTACAO}`;
    }

    /* "o seu produto" (direto) ou "o produto de Fulano" (com responsável) */
    function possMsg(p, genero, substantivo) {
      const art = genero === 'f' ? 'a' : 'o';
      const pos = genero === 'f' ? 'sua' : 'seu';
      const nome = primeiroNomeMsg(p);
      return (temResponsavelMsg(p) && nome) ? `${art} ${substantivo} de ${nome}` : `${art} ${pos} ${substantivo}`;
    }

    function docsPendentesMsg(p) {
      const docs = (p && p.documentos) || {};
      return listaDocsExibicao(p).filter(t => !docs[t] && DOC_DEFS[t]).map(t => DOC_DEFS[t].label);
    }

    function msgRecompra(p) {
      const st = statusRecompra(p);
      const prod = p.produto ? ` (${p.produto})` : '';
      let situ;
      if (!st) situ = 'está chegando ao fim';
      else if (st.restantes < 0) situ = `acabou há ${pluralDias(-st.restantes)}`;
      else if (st.restantes === 0) situ = 'acaba hoje';
      else situ = `acaba em ${formatDateBR(st.termino)} (faltam ${pluralDias(st.restantes)})`;
      return `${aberturaMsg(p)}\n\n`
        + `Passando para avisar que ${possMsg(p, 'm', 'produto')}${prod} ${situ}.\n\n`
        + `Para evitar interrupção no tratamento, podemos já providenciar a reposição? `
        + `Se quiser, é só responder por aqui que organizamos o pedido. 😊\n\n${MSG_ASSINATURA_BLOCO}`;
    }

    function msgAnvisa(p) {
      const st = statusAnvisa(p);
      const val = String(p.validade_anvisa || '').trim();
      const aut = possMsg(p, 'f', 'autorização da ANVISA');
      let situ;
      if (!st) situ = 'precisa ter a validade conferida';
      else if (st.restantes < 0) situ = `venceu em ${val} (há ${pluralDias(-st.restantes)})`;
      else if (st.restantes === 0) situ = `vence hoje (${val})`;
      else situ = `vence em ${val} (faltam ${pluralDias(st.restantes)})`;
      return `${aberturaMsg(p)}\n\n`
        + `Passando para avisar que ${aut} ${situ}.\n\n`
        + (st && st.restantes < 0
          ? `Para o tratamento seguir sem interrupção, é preciso renovar o quanto antes. `
          : `Para o tratamento seguir sem interrupção, é importante renovar com antecedência. `)
        + `Se precisar de ajuda com o processo, estou à disposição para fazer a renovação.\n\n`
        + `Obrigado, espero o seu contato.\n\n${MSG_ASSINATURA_BLOCO}`;
    }

    function msgDocs(p) {
      const pend = docsPendentesMsg(p);
      if (!pend.length) {
        return `${aberturaMsg(p)}\n\nPassando para confirmar que o cadastro está com todos os documentos em dia. Obrigado! 🙏\n\n${MSG_ASSINATURA_BLOCO}`;
      }
      return `${aberturaMsg(p)}\n\n`
        + `Para manter o cadastro completo, ainda precisamos destes documentos:\n\n`
        + pend.map(d => `• ${d}`).join('\n')
        + `\n\nPode enviar por aqui mesmo, em foto nítida (sem cortes ou reflexos) ou em PDF. `
        + `Assim que recebermos, damos baixa no cadastro. Obrigado! 🙏\n\n${MSG_ASSINATURA_BLOCO}`;
    }

    function msgLivre(p) { return `${aberturaMsg(p)}\n\n\n\n${MSG_ASSINATURA_BLOCO}`; }

    const MSG_MODELOS = [
      {
        id: 'recompra', titulo: 'Recompra (15 dias)', gerar: msgRecompra,
        indicada: (p) => { const s = statusRecompra(p); return Boolean(s && s.alerta); },
        aviso: (p) => statusRecompra(p) ? '' : 'Faltam dados para calcular o fim do produto (produto, posologia, tomadas ou data da compra). A mensagem sai genérica — confira antes de enviar.'
      },
      {
        id: 'anvisa', titulo: 'ANVISA vencendo', gerar: msgAnvisa,
        indicada: (p) => { const s = statusAnvisa(p); return Boolean(s && s.alerta); },
        aviso: (p) => statusAnvisa(p) ? '' : 'A validade da ANVISA não está preenchida (ou está inválida). A mensagem sai sem data — confira antes de enviar.'
      },
      {
        id: 'docs', titulo: 'Documentos pendentes', gerar: msgDocs,
        indicada: (p) => docsPendentesMsg(p).length > 0,
        aviso: (p) => docsPendentesMsg(p).length ? '' : 'Este paciente não tem documentos pendentes.'
      },
      { id: 'livre', titulo: 'Mensagem livre', gerar: msgLivre, indicada: () => false, aviso: () => '' }
    ];

    function urlWhatsApp(p, texto) {
      let d = onlyDigits(p && p.celular);
      if (d.length < 10) return null;
      if (!(d.length >= 12 && d.startsWith('55'))) d = '55' + d;
      return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
    }

    /* ---------- Modelos de mensagem criados pelo usuário ----------
       Ficam salvos no navegador e, se houver pasta principal, em carmens_mensagens.json.
       Variáveis trocadas automaticamente em cada paciente:
       {abertura} {saudacao} {nome} {produto} {assinatura} */
    const CHAVE_MSG_MODELOS = 'pac_db_v1_msg_modelos';
    let msgModelosUsuario = null;

    async function carregarModelosMsg() {
      if (msgModelosUsuario) return msgModelosUsuario;
      let lista = null;
      try { lista = JSON.parse(localStorage.getItem(CHAVE_MSG_MODELOS)); } catch {}
      if (!Array.isArray(lista) && state.dirHandle) {
        try {
          const fh = await abrirArquivoDados(state.dirHandle, ARQ.MENSAGENS);
          lista = JSON.parse(await (await fh.getFile()).text());
        } catch {}
      }
      msgModelosUsuario = Array.isArray(lista) ? lista.filter(m => m && m.id && m.titulo && typeof m.texto === 'string') : [];
      return msgModelosUsuario;
    }

    async function salvarModelosMsg() {
      const texto = JSON.stringify(msgModelosUsuario, null, 2);
      if (!safeSetLocalStorage(CHAVE_MSG_MODELOS, texto)) showToast('Não foi possível salvar os modelos no navegador.');
      if (!state.dirHandle) return;
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', true))) return;
        const w = await (await state.dirHandle.getFileHandle(ARQ.MENSAGENS, { create: true })).createWritable();
        await w.write(texto); await w.close();
      } catch { showToast('Modelos salvos só no navegador (falha ao gravar na pasta).'); }
    }

    const escRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    /* Texto do paciente atual -> modelo reutilizável */
    function textoParaModelo(texto, p) {
      let t = texto;
      const ab = aberturaMsg(p);
      if (ab && t.includes(ab)) t = t.split(ab).join('{abertura}');
      if (t.includes(MSG_ASSINATURA_BLOCO)) t = t.split(MSG_ASSINATURA_BLOCO).join('{assinatura}');
      if (p.produto && t.includes(p.produto)) t = t.split(p.produto).join('{produto}');
      const nome = primeiroNomeMsg(p);
      if (nome.length >= 3) t = t.replace(new RegExp(`(^|[^\\p{L}])${escRegex(nome)}(?![\\p{L}])`, 'giu'), '$1{nome}');
      return t;
    }

    /* Modelo -> texto pronto para o paciente */
    function preencherModelo(texto, p) {
      return texto
        .split('{abertura}').join(aberturaMsg(p))
        .split('{saudacao}').join(saudacaoHora())
        .split('{nome}').join(primeiroNomeMsg(p))
        .split('{produto}').join(p.produto || 'produto')
        .split('{assinatura}').join(MSG_ASSINATURA_BLOCO);
    }

    /* ==========================================================
       VERIFICAR PASTAS — compara documentos/PAC_* com os pacientes ativos
       e sinaliza pastas sem paciente para você decidir se apaga.
       ========================================================== */
    async function varrerPastasDocumentos() {
      const root = await state.dirHandle.getDirectoryHandle('documentos', { create: true });
      const pastas = [];
      for await (const h of root.values()) {
        if (h.kind !== 'directory') continue;
        let arquivos = 0, bytes = 0, recente = 0;
        const nomes = new Set();
        try {
          for await (const f of h.values()) {
            if (f.kind !== 'file') continue;
            arquivos++;
            nomes.add(f.name);
            try { const file = await f.getFile(); bytes += file.size; recente = Math.max(recente, file.lastModified); } catch {}
          }
        } catch {}
        pastas.push({ nome: h.name, arquivos, bytes, recente, nomes });
      }
      return pastas;
    }

    async function abrirVerificacaoPastas() {
      if (!state.dirHandle) { showToast('Escolha a pasta principal dos pacientes para verificar as pastas.'); return; }
      if (!(await verifyPermission(state.dirHandle, 'readwrite', true))) { showToast('Sem permissão para ler a pasta principal.'); return; }
      openModal({ title: '🗂️ Verificar pastas', large: true, bodyHTML: '<p style="margin:0;">Lendo as pastas do computador…</p>', buttons: [] });

      let pastas;
      try { pastas = await varrerPastasDocumentos(); }
      catch (e) { closeModal(); showToast('Não foi possível ler a pasta documentos.'); console.warn(e); return; }

      const porNome = new Map(state.patients.map(p => [pastaDocsPaciente(p), p]));
      const porCodigo = new Map(state.patients.map(p => [String(parseCodigo(p.codigo)).padStart(3, '0'), p]));
      const nomesPastas = new Set(pastas.map(x => x.nome));
      const ok = pastas.filter(x => porNome.has(x.nome));
      const orfas = pastas.filter(x => !porNome.has(x.nome) && /^PAC_/.test(x.nome)).map(x => {
        const cod = (x.nome.match(/^PAC_(\d+)/) || [])[1];
        const parecido = cod ? porCodigo.get(cod.padStart(3, '0')) : null;
        return { ...x, parecido };
      }).sort((a, b) => (a.parecido ? 1 : 0) - (b.parecido ? 1 : 0) || a.nome.localeCompare(b.nome));
      const outras = pastas.filter(x => !porNome.has(x.nome) && !/^PAC_/.test(x.nome));
      const semPasta = state.patients.filter(p => !nomesPastas.has(pastaDocsPaciente(p)));

      /* Pastas de pacientes ativos: vazias ou com documento registrado que não está no disco */
      const pastaPorNome = new Map(pastas.map(x => [x.nome, x]));
      const vazias = [], faltandoArq = [];
      for (const p of state.patients) {
        const pasta = pastaPorNome.get(pastaDocsPaciente(p));
        if (!pasta) continue;
        const docs = Object.entries(p.documentos || {}).filter(([, m]) => m && m.arquivo);
        const naPasta = docs.filter(([, m]) => m.storage === 'pasta');
        const noNavegador = docs.filter(([, m]) => m.storage !== 'pasta');
        if (pasta.arquivos === 0) {
          vazias.push({ p, pasta, naPasta: naPasta.length, noNavegador: noNavegador.length });
        } else {
          for (const [tipo, m] of naPasta) if (!pasta.nomes.has(m.arquivo)) faltandoArq.push({ p, tipo, m });
        }
      }
      vazias.sort((a, b) => (b.naPasta - a.naPasta) || a.p.nome.localeCompare(b.p.nome, 'pt-BR'));
      const vaziasGraves = vazias.filter(v => v.naPasta > 0).length;
      const btnAbrir = (p) => `<button type="button" class="btn-secundario btn-mini" data-vp-abrir="${escapeHTML(p.id)}">Abrir ficha</button>`;
      const secaoVazias = vazias.length ? `
            <h4 class="vp-titulo">📂 Pastas vazias (${vazias.length})</h4>
            <p class="vp-nota">Pastas de pacientes ativos sem nenhum arquivo. Em <b>vermelho</b>: o cadastro diz que há documentos na pasta, mas eles não estão lá — a transferência não foi feita direito; abra a ficha e anexe de novo.</p>
            <div class="vp-tabela-box"><table class="av-tabela"><thead><tr><th>Paciente</th><th>Pasta</th><th>Situação</th><th></th></tr></thead><tbody>
            ${vazias.map(v => `<tr class="${v.naPasta ? 'vp-linha-grave' : ''}"><td><strong>${escapeHTML(v.p.nome)}</strong></td><td><small>${escapeHTML(v.pasta.nome)}</small></td>
              <td>${v.naPasta ? `<span class="av-status vencido">❌ ${v.naPasta} documento(s) registrado(s), pasta vazia</span>`
                : v.noNavegador ? `<span class="av-status neutro">ℹ️ ${v.noNavegador} documento(s) só no navegador</span>`
                : '<span class="av-status breve">⚠️ Nenhum documento anexado</span>'}</td><td>${btnAbrir(v.p)}</td></tr>`).join('')}
            </tbody></table></div>` : '';
      const secaoFaltando = faltandoArq.length ? `
            <h4 class="vp-titulo">📄 Documentos registrados que não estão na pasta (${faltandoArq.length})</h4>
            <p class="vp-nota">A pasta tem arquivos, mas estes documentos do cadastro não foram encontrados nela. Abra a ficha e anexe de novo.</p>
            <div class="vp-tabela-box"><table class="av-tabela"><thead><tr><th>Paciente</th><th>Documento</th><th>Arquivo esperado</th><th></th></tr></thead><tbody>
            ${faltandoArq.map(f => `<tr class="vp-linha-grave"><td><strong>${escapeHTML(f.p.nome)}</strong></td><td>${escapeHTML(rotuloDoc(f.tipo, f.m))}</td><td><small>${escapeHTML(f.m.arquivo)}</small></td><td>${btnAbrir(f.p)}</td></tr>`).join('')}
            </tbody></table></div>` : '';

      const raiz = `${state.dirHandle.name}/documentos`;
      const kpi = (cor, ico, rot, n) => `<div class="vp-kpi" style="--c:var(--ac-${cor});--cbg:var(--ac-${cor}-bg)"><span>${ico}</span><div><strong>${n}</strong><small>${rot}</small></div></div>`;
      const linhaOrfa = (x, i) => `<tr>
          <td><input type="checkbox" class="vp-chk" data-i="${i}" ${x.parecido ? '' : 'checked'} aria-label="Selecionar ${escapeHTML(x.nome)}"></td>
          <td><strong>${escapeHTML(x.nome)}</strong>${x.parecido ? `<div class="vp-alerta">⚠️ Mesmo código de <b>${escapeHTML(x.parecido.nome)}</b> (pasta atual: ${escapeHTML(pastaDocsPaciente(x.parecido))}). Pode ser a pasta antiga dele, de antes de mudar o nome — confira antes de apagar.</div>` : ''}</td>
          <td>${x.arquivos} ${x.arquivos === 1 ? 'arquivo' : 'arquivos'}</td>
          <td>${formatBytes(x.bytes)}</td>
          <td>${x.recente ? formatDateBR(new Date(x.recente)) : '—'}</td>
        </tr>`;

      const corpo = `<div id="vpRaiz">
          <p class="vp-caminho">Pasta verificada: <b>${escapeHTML(raiz)}</b></p>
          <div class="vp-kpis">
            ${kpi(1, '👥', 'pacientes ativos', state.patients.length)}
            ${kpi(4, '📁', 'pastas de paciente', pastas.length - outras.length)}
            ${kpi(6, '🚩', 'pastas sem paciente', orfas.length)}
            ${kpi(3, '📭', 'pacientes sem pasta', semPasta.length)}
            ${kpi(9, '📂', `pastas vazias${vaziasGraves ? ` · ${vaziasGraves} com falha` : ''}`, vazias.length)}
          </div>
          ${!vazias.length && !faltandoArq.length ? '<div class="vp-ok">✅ Todas as pastas de pacientes têm arquivos e todos os documentos registrados estão no lugar.</div>' : ''}
          ${secaoVazias}${secaoFaltando}
          ${orfas.length ? `
            <h4 class="vp-titulo">🚩 Pastas sem paciente no cadastro (${orfas.length})</h4>
            <p class="vp-nota">Essas pastas estão no computador, mas nenhum paciente ativo usa. Marque as que quer apagar. As que têm o mesmo código de um paciente ativo vêm <b>desmarcadas</b>.</p>
            <div class="vp-tabela-box"><table class="av-tabela"><thead><tr><th><input type="checkbox" id="vpTodas" aria-label="Marcar todas"></th><th>Pasta</th><th>Conteúdo</th><th>Tamanho</th><th>Última alteração</th></tr></thead>
            <tbody>${orfas.map(linhaOrfa).join('')}</tbody></table></div>
            <div id="vpAcao" class="vp-acao"></div>`
            : '<div class="av-vazio">✅ Nenhuma pasta sobrando: todas as pastas de paciente pertencem a cadastros ativos.</div>'}
          ${semPasta.length ? `<h4 class="vp-titulo">📭 Pacientes sem pasta (${semPasta.length})</h4>
            <p class="vp-nota">${semPasta.slice(0, 12).map(p => escapeHTML(p.nome)).join(' · ')}${semPasta.length > 12 ? ` · e mais ${semPasta.length - 12}` : ''}</p>
            <button type="button" class="btn-secundario btn-mini" data-vp="criar">📁 Criar as pastas que faltam</button>` : ''}
          ${outras.length ? `<p class="vp-nota" style="margin-top:12px;">Outras pastas ignoradas (fora do padrão PAC_): ${outras.map(x => escapeHTML(x.nome)).join(', ')}</p>` : ''}
        </div>`;

      openModal({ title: '🗂️ Verificar pastas', large: true, bodyHTML: corpo,
        buttons: [{ label: '🔄 Verificar de novo', className: 'btn-secundario', onClick: () => abrirVerificacaoPastas() }, { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }] });

      const raizEl = document.getElementById('vpRaiz');
      const selecionadas = () => [...raizEl.querySelectorAll('.vp-chk:checked')].map(c => orfas[Number(c.dataset.i)]);
      const desenharAcao = (confirmando = false) => {
        const el = document.getElementById('vpAcao');
        if (!el) return;
        const sel = selecionadas();
        const arqs = sel.reduce((t, x) => t + x.arquivos, 0);
        if (!sel.length) { el.innerHTML = '<span class="vp-nota">Nenhuma pasta marcada.</span>'; return; }
        el.innerHTML = confirmando
          ? `<div class="wa-form wa-form-perigo"><span>Apagar <b>${sel.length} pasta(s)</b> com <b>${arqs} arquivo(s)</b>? Os arquivos saem direto do disco, <b>sem passar pela lixeira</b>, e não dá para desfazer.</span>
              <button type="button" class="btn-perigo" data-vp="confirmar">Sim, apagar</button><button type="button" class="btn-secundario" data-vp="cancelar">Cancelar</button></div>`
          : `<button type="button" class="btn-perigo" data-vp="apagar">🗑️ Apagar ${sel.length} pasta(s) marcada(s) (${arqs} arquivo(s))</button>`;
      };
      desenharAcao();

      raizEl.addEventListener('change', (e) => {
        if (e.target.id === 'vpTodas') raizEl.querySelectorAll('.vp-chk').forEach(c => { c.checked = e.target.checked; });
        desenharAcao();
      });
      raizEl.addEventListener('click', async (e) => {
        const ab = e.target.closest('[data-vp-abrir]');
        if (ab) { closeModal(); document.body.classList.remove('ver-config'); handleSelectPatient(ab.dataset.vpAbrir); return; }
        const b = e.target.closest('[data-vp]');
        if (!b) return;
        const acao = b.dataset.vp;
        if (acao === 'apagar') desenharAcao(true);
        else if (acao === 'cancelar') desenharAcao(false);
        else if (acao === 'criar') {
          state.pastasOk.clear();
          await garantirPastasDocsTodos();
          showToast('Pastas criadas.');
          abrirVerificacaoPastas();
        } else if (acao === 'confirmar') {
          const sel = selecionadas().filter(x => /^PAC_/.test(x.nome) && !porNome.has(x.nome)); /* trava: nunca apaga pasta de paciente ativo */
          const root = await state.dirHandle.getDirectoryHandle('documentos');
          let apagadas = 0; const falhas = [];
          for (const x of sel) {
            try { await root.removeEntry(x.nome, { recursive: true }); apagadas++; addHistoryEntries([{ paciente: 'SISTEMA', campo: 'PASTA SEM PACIENTE', antigo: x.nome, novo: 'APAGADA' }]); }
            catch (err) { console.warn(err); falhas.push(x.nome); }
          }
          persistToBrowser();
          showToast(`${apagadas} pasta(s) apagada(s).${falhas.length ? ` Falha em: ${falhas.join(', ')}` : ''}`);
          abrirVerificacaoPastas();
        }
      });
    }

    async function abrirMensagensWhatsApp() {
      const p = getSelectedPatient();
      if (!p) { showToast('Selecione um paciente.'); return; }
      if (!urlWhatsApp(p, '')) { showToast('Paciente sem celular válido.'); return; }
      await carregarModelosMsg();

      const todosModelos = () => [
        ...MSG_MODELOS.map(m => ({ ...m, proprio: false })),
        ...msgModelosUsuario.map(m => ({ id: m.id, titulo: m.titulo, gerar: (pp) => preencherModelo(m.texto, pp), indicada: () => false, aviso: () => '', proprio: true }))
      ];
      let atual = (MSG_MODELOS.find(m => m.indicada(p)) || MSG_MODELOS[0]).id;

      openModal({
        title: `Mensagem para ${p.nome || 'paciente'}`,
        large: true,
        bodyHTML: `<div id="waRaiz">
          <div class="wa-modelos" id="waModelos"></div>
          <div id="waAviso" class="wa-aviso"></div>
          <textarea id="waTexto" class="field-input wa-texto" rows="10" spellcheck="true"></textarea>
          <div class="wa-dest">Para: ${escapeHTML(p.celular || '')} · o texto pode ser editado antes de enviar · <span class="wa-sug">●</span> = indicada agora</div>
          <div class="wa-gestao" id="waGestao"></div>
        </div>`,
        buttons: [
          { label: 'Abrir no WhatsApp', className: 'btn-primario', onClick: () => {
              const txt = document.getElementById('waTexto').value.trim();
              const url = urlWhatsApp(p, txt);
              if (!url) { showToast('Celular inválido.'); return; }
              window.open(url, '_blank', 'noopener,noreferrer');
            } },
          { label: 'Copiar texto', className: 'btn-secundario', onClick: async () => {
              try { await navigator.clipboard.writeText(document.getElementById('waTexto').value); showToast('Texto copiado.'); }
              catch { showToast('Não foi possível copiar. Selecione o texto e use Ctrl+C.'); }
            } },
          { label: 'Fechar', className: 'btn-secundario', onClick: () => closeModal() }
        ]
      });

      const desenharChips = () => {
        const lista = todosModelos();
        const padrao = lista.filter(m => !m.proprio), proprios = lista.filter(m => m.proprio);
        const chip = (m) => `<button type="button" class="wa-chip ${m.proprio ? 'wa-chip-proprio' : ''} ${m.id === atual ? 'ativo' : ''}" data-wa-modelo="${escapeHTML(m.id)}">${m.proprio ? '⭐ ' : ''}${escapeHTML(m.titulo)}${m.indicada(p) ? ' <span class="wa-sug" title="Indicada para este paciente agora">●</span>' : ''}</button>`;
        document.getElementById('waModelos').innerHTML = padrao.map(chip).join('')
          + (proprios.length ? `<span class="wa-sep">Meus modelos</span>${proprios.map(chip).join('')}` : '');
      };

      const desenharGestao = (modo = 'normal') => {
        const g = document.getElementById('waGestao');
        const m = todosModelos().find(x => x.id === atual);
        if (modo === 'salvar') {
          g.innerHTML = `<div class="wa-form">
              <label for="waTitulo">Título do modelo</label>
              <input id="waTitulo" class="field-input" maxlength="40" placeholder="Ex.: Boas-vindas, Pós-venda, Lembrete de consulta" />
              <button type="button" class="btn-primario" data-wa-acao="confirmar-salvar">💾 Salvar modelo</button>
              <button type="button" class="btn-secundario" data-wa-acao="cancelar">Cancelar</button>
            </div>
            <p class="wa-dica">O nome do paciente, o produto, a saudação de abertura e a assinatura viram variáveis ({nome}, {produto}, {abertura}, {assinatura}) e são preenchidos sozinhos para cada paciente.</p>`;
          setTimeout(() => document.getElementById('waTitulo')?.focus(), 30);
          return;
        }
        if (modo === 'excluir') {
          g.innerHTML = `<div class="wa-form wa-form-perigo"><span>Excluir o modelo <b>${escapeHTML(m.titulo)}</b>? Não dá para desfazer.</span>
              <button type="button" class="btn-perigo" data-wa-acao="confirmar-excluir">Sim, excluir</button>
              <button type="button" class="btn-secundario" data-wa-acao="cancelar">Cancelar</button></div>`;
          return;
        }
        g.innerHTML = `<div class="wa-acoes">
            <button type="button" class="btn-secundario" data-wa-acao="salvar">💾 Salvar como novo modelo</button>
            ${m && m.proprio ? `<button type="button" class="btn-secundario" data-wa-acao="atualizar">✏️ Atualizar "${escapeHTML(m.titulo)}" com este texto</button>
            <button type="button" class="btn-secundario wa-btn-excluir" data-wa-acao="excluir">🗑️ Excluir modelo</button>` : ''}
          </div>`;
      };

      const aplicar = (id) => {
        atual = id;
        const m = todosModelos().find(x => x.id === id) || todosModelos()[0];
        document.getElementById('waTexto').value = m.gerar(p);
        document.getElementById('waAviso').textContent = m.aviso(p);
        desenharChips();
        desenharGestao();
      };

      /* ouvintes no conteúdo novo do modal (recriado a cada abertura, evita duplicar ações) */
      const corpo = document.getElementById('waRaiz');
      corpo.addEventListener('click', async (e) => {
        const chip = e.target.closest('[data-wa-modelo]');
        if (chip) { aplicar(chip.dataset.waModelo); return; }
        const btn = e.target.closest('[data-wa-acao]');
        if (!btn) return;
        const acao = btn.dataset.waAcao;
        const texto = document.getElementById('waTexto').value;
        if (acao === 'salvar') {
          if (!texto.trim()) { showToast('Escreva a mensagem antes de salvar.'); return; }
          desenharGestao('salvar');
        } else if (acao === 'cancelar') desenharGestao();
        else if (acao === 'confirmar-salvar') {
          const titulo = document.getElementById('waTitulo').value.trim();
          if (!titulo) { showToast('Dê um título ao modelo.'); document.getElementById('waTitulo').focus(); return; }
          if (todosModelos().some(m => m.titulo.toLocaleLowerCase('pt-BR') === titulo.toLocaleLowerCase('pt-BR'))) { showToast('Já existe um modelo com esse título.'); return; }
          const novo = { id: 'u' + Date.now().toString(36), titulo, texto: textoParaModelo(texto, p), criado: new Date().toISOString() };
          msgModelosUsuario.push(novo);
          await salvarModelosMsg();
          atual = novo.id;
          desenharChips(); desenharGestao();
          showToast(`Modelo "${titulo}" salvo.`);
        } else if (acao === 'atualizar') {
          const m = msgModelosUsuario.find(x => x.id === atual);
          if (!m) return;
          m.texto = textoParaModelo(texto, p); m.atualizado = new Date().toISOString();
          await salvarModelosMsg();
          showToast(`Modelo "${m.titulo}" atualizado.`);
        } else if (acao === 'excluir') desenharGestao('excluir');
        else if (acao === 'confirmar-excluir') {
          const m = msgModelosUsuario.find(x => x.id === atual);
          msgModelosUsuario = msgModelosUsuario.filter(x => x.id !== atual);
          await salvarModelosMsg();
          showToast(`Modelo "${m ? m.titulo : ''}" excluído.`);
          aplicar('livre');
        }
      });
      corpo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.id === 'waTitulo') { e.preventDefault(); corpo.querySelector('[data-wa-acao="confirmar-salvar"]')?.click(); }
      });

      aplicar(atual);
    }

    /* ---------- Seção 6 da ficha ---------- */
    /* Botões de documento do responsável no título da seção 2 (aparecem também durante a edição) */
    function btnsRespHTML(current) {
      const temResp = Boolean(current && (current.responsavel_nome || current.responsavel_cpf || current.responsavel_rg));
      const docs = (current && current.documentos) || {};
      if (!temResp && !docs.DOC_RESPONSAVEL) return '';
      return `<span class="btn-doc-grupo">${docBtnHTML('DOC_RESPONSAVEL', current)}${docs.RG_RESPONSAVEL ? docBtnHTML('RG_RESPONSAVEL', current) : ''}${docs.CPF_RESPONSAVEL ? docBtnHTML('CPF_RESPONSAVEL', current) : ''}</span>`;
    }

    /* Ao digitar o 1º caractere do responsável (ou apagar tudo), mostra/oculta na hora
       o documento do responsável — no título da seção 2 e na lista da seção 6 */
    function atualizarDocsResponsavelAoVivo() {
      const d = state.draft;
      if (!d) return;
      const tem = Boolean(d.responsavel_nome || d.responsavel_cpf || d.responsavel_rg);
      if (state.ultimoTemResp === tem) return;
      state.ultimoTemResp = tem;
      const slot = document.getElementById('btnsRespSlot');
      if (slot) { slot.innerHTML = btnsRespHTML(d); bindDocumentosEvents(slot); }
      const secao = document.getElementById('secaoDocs');
      if (secao) {
        const tmp = document.createElement('div');
        tmp.innerHTML = renderDocumentosSecaoHTML(d).trim();
        const nova = tmp.firstElementChild;
        secao.replaceWith(nova);
        bindDocumentosEvents(nova);
      }
    }

    function renderDocumentosSecaoHTML(current) {
      const tipos = listaDocsExibicao(current);
      const pasta = current.pasta_docs || gerarPastaDocs(current);
      const hint = state.dirHandle
        ? `${state.dirHandle.name}/documentos/${pasta}/`
        : 'A pasta individual será criada automaticamente quando você selecionar a pasta principal do computador';
      const editavel = podeAlterarDocs();
      const linhas = tipos.map((tipo) => {
        const meta = current.documentos && current.documentos[tipo];
        return `
          <div class="doc-row" data-doc-drop="${tipo}">
            <div class="doc-nome">${escapeHTML(rotuloDoc(tipo, meta))}</div>
            <span class="doc-status ${meta ? 'ok' : 'pend'}">${meta ? 'Anexado' : 'Pendente'}</span>
            <div class="doc-arquivo">${meta
              ? `<span class="doc-arquivo-nome" title="${escapeHTML(meta.nome)}">${escapeHTML(meta.nome)}</span><small>${escapeHTML(formatarDataEnvio(meta.data))} · ${escapeHTML(formatBytes(meta.tamanho))}${meta.pendente ? ' · grava ao salvar' : ''}</small>`
              : '<small>Nenhum arquivo anexado</small>'}</div>
            <div class="doc-acoes">
              ${meta ? `<button type="button" class="btn-secundario btn-mini" data-doc-abrir="${tipo}">Abrir</button>` : ''}
              ${editavel ? `<button type="button" class="btn-secundario btn-mini" data-doc-anexar="${tipo}">${meta ? 'Substituir' : 'Anexar'}</button>` : ''}
              ${editavel && meta ? `<button type="button" class="btn-perigo btn-mini" data-doc-remover="${tipo}">Remover</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
      return `
        <article class="ficha-section full-width" id="secaoDocs">
          <h3 class="section-title">
            <span>7. Documentos do paciente — Pasta individual</span>
            <span class="docs-pasta-hint" title="${escapeHTML(hint)}">${escapeHTML(hint)}</span>
          </h3>
          <div class="docs-lista">${linhas}</div>
          ${editavel
            ? `<div class="docs-extra-wrap docs-dropzone" style="gap:8px;" data-doc-drop="EXTRA"><button type="button" class="btn-secundario btn-mini" id="btnDocExtra">＋ Anexo extra</button>${state.dirHandle ? '' : '<button type="button" class="btn-primario btn-mini" id="btnDocEscolherPasta">Escolher pasta de gravação</button>'}<span class="docs-drop-dica">ou arraste arquivos do computador e solte aqui (ou sobre a linha do documento)</span></div>`
            : `<div class="docs-extra-wrap" style="gap:8px;">${state.dirHandle ? '' : '<button type="button" class="btn-primario btn-mini" id="btnDocEscolherPasta">Escolher pasta de gravação</button>'}<span class="docs-drop-dica">Para anexar, substituir ou remover documentos, clique em <strong>Editar</strong> (ou em <strong>Novo paciente</strong>).</span></div>`}
        </article>
      `;
    }

    /* ==========================================================
       ARRASTAR E SOLTAR — anexa direto de outra janela/tela
       Solte sobre a linha de um documento (ou sobre o botão 📄 ao lado do campo)
       para anexar naquele tipo; solte na área tracejada para anexos extras.
       ========================================================== */
    function arrastandoArquivos(e) {
      const t = e.dataTransfer && e.dataTransfer.types;
      return Boolean(t && Array.from(t).includes('Files'));
    }

    function zonaSoltarDoc(el) {
      const z = el && el.closest ? el.closest('[data-doc-drop], [data-doc-abrir]') : null;
      if (!z) return null;
      return { el: z, tipo: z.dataset.docDrop || z.dataset.docAbrir };
    }

    function dragBloqueado() {
      const modal = document.getElementById('modalBackdrop');
      const lock = document.getElementById('lockScreen');
      return Boolean((modal && modal.classList.contains('aberto')) || (lock && lock.classList.contains('ativo')));
    }

    async function soltarArquivosDoc(tipoZona, arquivos) {
      if (!podeAlterarDocs()) { avisoSomenteEdicao(); return; }
      const p = alvoDoc();
      if (!p) { showToast('Selecione um paciente.'); return; }
      const lista = Array.from(arquivos || []);
      if (!lista.length) return;

      if (tipoZona === 'EXTRA') {
        let i = 0;
        for (const f of lista) {
          state.docAlvo = { tipo: `${novoTipoExtra()}${i++}`, pacienteId: p.id };
          await anexarDocumento(f);
        }
        return;
      }

      if (!DOC_DEFS[tipoZona]) return;
      if (lista.length > 1) showToast('Solte um arquivo por vez em cada documento — usei o primeiro.');
      const existente = p.documentos && p.documentos[tipoZona];
      if (existente && !window.confirm(`Já existe "${existente.nome}" em ${DOC_DEFS[tipoZona].label}. Deseja substituir pelo arquivo "${lista[0].name}"?`)) return;
      state.docAlvo = { tipo: tipoZona, pacienteId: p.id };
      await anexarDocumento(lista[0]);
    }

    function bindArrastarSoltarDocs() {
      let zonaAtiva = null;
      const limpar = () => { if (zonaAtiva) zonaAtiva.classList.remove('drop-ativo'); zonaAtiva = null; };

      document.addEventListener('dragover', (e) => {
        if (!arrastandoArquivos(e)) return;
        e.preventDefault(); // evita o navegador abrir o arquivo e sair do sistema
        const z = (!dragBloqueado() && podeAlterarDocs()) ? zonaSoltarDoc(e.target) : null;
        if (e.dataTransfer) e.dataTransfer.dropEffect = z ? 'copy' : 'none';
        if (z && z.el !== zonaAtiva) { limpar(); zonaAtiva = z.el; zonaAtiva.classList.add('drop-ativo'); }
        else if (!z) limpar();
      });

      document.addEventListener('dragleave', (e) => {
        if (!zonaAtiva) return;
        if (!e.relatedTarget || !zonaAtiva.contains(e.relatedTarget)) limpar();
      });

      document.addEventListener('drop', async (e) => {
        if (!arrastandoArquivos(e)) return;
        e.preventDefault();
        limpar();
        if (dragBloqueado()) return;
        const z = zonaSoltarDoc(e.target);
        if (z && !podeAlterarDocs()) { avisoSomenteEdicao(); return; }
        if (!z) { showToast('Solte o arquivo sobre a linha de um documento na seção 6.'); return; }
        await soltarArquivosDoc(z.tipo, e.dataTransfer.files);
      });
    }

    function bindDocumentosEvents(raiz = document) {
      raiz.querySelectorAll('[data-doc-abrir]').forEach((b) => b.addEventListener('click', () => abrirDocumento(b.dataset.docAbrir)));
      raiz.querySelectorAll('[data-doc-anexar]').forEach((b) => b.addEventListener('click', () => abrirSeletorDoc(b.dataset.docAnexar)));
      raiz.querySelectorAll('[data-doc-remover]').forEach((b) => b.addEventListener('click', () => confirmarRemoverDoc(b.dataset.docRemover)));
      const extra = raiz.querySelector('#btnDocExtra');
      if (extra) extra.addEventListener('click', () => abrirSeletorDoc(novoTipoExtra()));
      const escolher = raiz.querySelector('#btnDocEscolherPasta');
      if (escolher) escolher.addEventListener('click', escolherPastaLocal);
    }

    function calcularIdade(nascStr) {
      if (!nascStr) return null;
      const m = nascStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!m) return null;
      const dia = parseInt(m[1],10), mes = parseInt(m[2],10)-1, ano = parseInt(m[3],10);
      const nasc = new Date(ano, mes, dia);
      if (nasc.getFullYear() !== ano || nasc.getMonth() !== mes || nasc.getDate() !== dia) return null;
      const hoje = new Date();
      let idade = hoje.getFullYear() - ano;
      const diffMes = hoje.getMonth() - mes;
      if (diffMes < 0 || (diffMes === 0 && hoje.getDate() < dia)) idade--;
      return idade >= 0 && idade <= 130 ? idade : null;
    }

    function validarCPF(cpfStr) {
      const cpf = onlyDigits(cpfStr);
      if (!cpf) return true;
      if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
      let soma = 0;
      for (let i = 0; i < 9; i++) soma += parseInt(cpf.charAt(i),10) * (10 - i);
      let resto = (soma * 10) % 11;
      if (resto === 10 || resto === 11) resto = 0;
      if (resto !== parseInt(cpf.charAt(9),10)) return false;
      soma = 0;
      for (let i = 0; i < 10; i++) soma += parseInt(cpf.charAt(i),10) * (11 - i);
      resto = (soma * 10) % 11;
      if (resto === 10 || resto === 11) resto = 0;
      return resto === parseInt(cpf.charAt(10),10);
    }
    function validarEmail(e) { return !e || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim()); }
    function validarCEP(c) { return !c || /^\d{5}-\d{3}$/.test(c.trim()); }
    function validarCRM(c) { return !c || /^\d+$/.test(c.trim()); }
