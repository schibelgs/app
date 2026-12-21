
    /* Logomarca: já vem embutida; clique nela para trocar (fica salva neste navegador) */
    function carregarLogo() {
      const img = document.getElementById('logoApp');
      const inp = document.getElementById('hiddenLogoInput');
      if (!img || !inp) return;
      try {
        const salva = localStorage.getItem(STORAGE_KEYS.LOGO);
        if (salva) img.src = salva;
      } catch {}
      img.addEventListener('click', () => { inp.value = ''; inp.click(); });
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const tmp = new Image();
          tmp.onload = () => {
            const max = 240;
            const esc = Math.min(1, max / Math.max(tmp.width, tmp.height));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(tmp.width * esc));
            c.height = Math.max(1, Math.round(tmp.height * esc));
            c.getContext('2d').drawImage(tmp, 0, 0, c.width, c.height);
            const url = c.toDataURL('image/png');
            img.src = url;
            safeSetLocalStorage(STORAGE_KEYS.LOGO, url);
            showToast('Logomarca atualizada.');
          };
          tmp.onerror = () => showToast('Não foi possível ler a imagem.');
          tmp.src = reader.result;
        };
        reader.readAsDataURL(f);
      });
    }

    /* ==========================================================
       HISTÓRICO DE COMPRAS E ANÁLISE DE VENDAS
       ========================================================== */
    const DIAS_MIN_NOVA_COMPRA = 7; /* diferença menor é tratada como correção de data */

    function normalizarCompras(lista) {
      if (!Array.isArray(lista)) return [];
      return lista.filter(c => c && parseDataBR(c.data)).map(c => ({
        data: formatDateBR(parseDataBR(c.data)), produto: toUpperPT(c.produto || ''), frascos: onlyDigits(c.frascos || '')
      }));
    }

    /* Preserva a compra anterior quando uma compra mais nova é registrada */
    function herdarCompras(antigo, novo) {
      const todas = [...normalizarCompras(antigo && antigo.compras), ...normalizarCompras(novo.compras)];
      const dAnt = parseDataBR(antigo && antigo.data_compra);
      const dNova = parseDataBR(novo.data_compra);
      if (dAnt && dNova && Math.round((dNova - dAnt) / 86400000) >= DIAS_MIN_NOVA_COMPRA) {
        todas.push({ data: formatDateBR(dAnt), produto: antigo.produto || '', frascos: antigo.frascos || '' });
      }
      const mapa = new Map(todas.map(c => [`${c.data}|${c.produto}`, c]));
      novo.compras = [...mapa.values()].filter(c => !(dNova && c.data === formatDateBR(dNova) && c.produto === novo.produto));
      return novo;
    }

    function coletarVendas() {
      const vendas = [];
      for (const p of state.patients) {
        const mapa = new Map();
        const atual = { data: p.data_compra, produto: p.produto, frascos: p.frascos };
        for (const c of [...(p.compras || []), atual]) {
          const dt = parseDataBR(c.data);
          if (dt) mapa.set(`${formatDateBR(dt)}|${c.produto}`, { p, dt, produto: c.produto || 'SEM PRODUTO', frascos: parseInt(c.frascos, 10) || 1 });
        }
        vendas.push(...mapa.values());
      }
      return vendas;
    }

    const chaveMes = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const rotuloMes = (d) => `${['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][d.getMonth()]}/${String(d.getFullYear()).slice(2)}`;

    /* ==========================================================
       ANÁLISE DE VENDAS — versão interativa
       Clique nos meses e nos itens dos rankings para filtrar;
       os filtros se combinam e aparecem como etiquetas no topo.
       ========================================================== */
    const AN_CORES = ['var(--ac-1)', 'var(--ac-2)', 'var(--ac-3)', 'var(--ac-4)', 'var(--ac-5)', 'var(--ac-6)', 'var(--ac-7)', 'var(--ac-8)', '#94A3B8'];
    const AN_DIMS = {
      produto: { rotulo: 'Produtos', singular: 'Produto', chave: v => v.produto || 'SEM PRODUTO' },
      medico: { rotulo: 'Médicos', singular: 'Médico', chave: v => v.p.medico || 'SEM MÉDICO' },
      cidade: { rotulo: 'Cidades', singular: 'Cidade', chave: v => v.p.cidade ? `${v.p.cidade}${v.p.estado ? ' / ' + v.p.estado : ''}` : 'SEM CIDADE' }
    };
    const AN_METRICAS = { frascos: 'Frascos', clientes: 'Clientes', compras: 'Compras' };
    const anUI = { metrica: 'frascos', ranking: 'produto', mes: null, produto: null, medico: null, cidade: null, verTodos: false, itens: [] };
    const anFmt = (n) => Number(n || 0).toLocaleString('pt-BR');
    const anPct = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
    const anMenosMeses = (d, n) => {
      const r = new Date(d.getFullYear(), d.getMonth() - n, 1);
      r.setDate(Math.min(d.getDate(), new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
      return r;
    };
    const anWhats = (cel) => { const d = onlyDigits(cel); return d.length >= 10 ? `https://wa.me/55${d}` : null; };

    /* ---------- Período (atalhos mês a mês + calendário de meses) ---------- */
    const PER = { de: null, ate: null, ano: new Date().getFullYear(), clique: null };
    const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    function perIntervalo() {
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const v = document.getElementById('anPeriodo').value;
      let ini, fim = hoje, n;
      if (v === 'tudo') { ini = null; n = 12; }
      else if (v === 'mes') { ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1); n = 1; }
      else if (v === 'ant') { ini = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1); fim = new Date(hoje.getFullYear(), hoje.getMonth(), 0); n = 1; }
      else if (v === 'custom' && PER.de && PER.ate) {
        const [a1, m1] = PER.de.split('-').map(Number), [a2, m2] = PER.ate.split('-').map(Number);
        ini = new Date(a1, m1 - 1, 1); fim = new Date(a2, m2, 0); if (fim > hoje) fim = hoje; n = (a2 - a1) * 12 + (m2 - m1) + 1;
      } else { n = parseInt(v, 10) || 1; ini = new Date(hoje.getFullYear(), hoje.getMonth() - n + 1, 1); }
      const fimMes = new Date(fim.getFullYear(), fim.getMonth(), 1);
      const cols = v === 'tudo' || n === 1 ? 12 : Math.min(Math.max(n, 3), 24);
      const meses = []; for (let i = cols - 1; i >= 0; i--) meses.push(new Date(fimMes.getFullYear(), fimMes.getMonth() - i, 1));
      return { v, ini, fim, n, meses, hoje, mesUnico: n === 1 && v !== 'tudo' ? chaveMes(fimMes) : null };
    }
    function perRotulo() {
      const v = document.getElementById('anPeriodo').value, hoje = new Date();
      const nome = (k) => { const [a, m] = k.split('-').map(Number); return `${NOMES_MES[m - 1]}/${String(a).slice(2)}`; };
      if (v === 'mes') return `Mês atual (${nome(chaveMes(hoje))})`;
      if (v === 'ant') return `Mês anterior (${nome(chaveMes(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)))})`;
      if (v === 'tudo') return 'Todo o histórico';
      if (v === 'custom') return PER.de === PER.ate ? nome(PER.de) : `${nome(PER.de)} a ${nome(PER.ate)}`;
      return `Últimos ${v} meses`;
    }
    function perAplicar(v) {
      document.getElementById('anPeriodo').value = v;
      document.getElementById('anPerTxt').textContent = perRotulo();
      if (typeof anUI !== 'undefined') anUI.mes = null; if (typeof comUI !== 'undefined') comUI.mes = null;
      perFechar(); renderAnalise(); renderComissao();
    }
    function perFechar() { const p = document.getElementById('anPerPop'); p.hidden = true; document.getElementById('anPerBtn').setAttribute('aria-expanded', 'false'); PER.clique = null; }
    function perDesenhar() {
      const pop = document.getElementById('anPerPop'), v = document.getElementById('anPeriodo').value, hoje = new Date();
      const kHoje = chaveMes(hoje);
      const de = PER.clique || (v === 'custom' ? PER.de : null), ate = PER.clique ? null : (v === 'custom' ? PER.ate : null);
      const btn = (val, txt, cls = '') => `<button type="button" data-per="${val}" class="${cls} ${v === val ? 'on' : ''}">${txt}</button>`;
      pop.innerHTML = `<div>
          <h4>Atalhos</h4>
          <div class="per-rap">${btn('mes', 'Mês atual')}${btn('ant', 'Mês anterior')}</div>
          <h4 style="margin-top:12px">Últimos meses</h4>
          <div class="per-rap per-nums">${['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '18'].map(n => btn(n, n)).join('')}</div>
          <div class="per-rap">${btn('24', '24 meses')}${btn('tudo', 'Tudo')}</div>
        </div>
        <div>
          <h4>Calendário · escolha os meses</h4>
          <div class="per-ano"><button type="button" data-per-ano="-1" aria-label="Ano anterior">‹</button><b>${PER.ano}</b><button type="button" data-per-ano="1" aria-label="Próximo ano" ${PER.ano >= hoje.getFullYear() ? 'disabled' : ''}>›</button></div>
          <div class="per-meses">${NOMES_MES.map((nm, i) => {
            const k = `${PER.ano}-${String(i + 1).padStart(2, '0')}`;
            const cls = [k === de ? 'ini' : '', k === ate ? 'fim' : '', de && ate && k > de && k < ate ? 'meio' : '', k === kHoje ? 'hoje' : ''].join(' ');
            return `<button type="button" data-per-mes="${k}" class="${cls}" ${k > kHoje ? 'disabled' : ''}>${nm}</button>`; }).join('')}</div>
          <div class="per-dica">${PER.clique ? `Início: <b>${NOMES_MES[Number(PER.clique.slice(5, 7)) - 1]}/${PER.clique.slice(2, 4)}</b>. Agora clique no <b>mês final</b> (ou no mesmo mês para ver só ele).` : 'Clique no <b>mês inicial</b> e depois no <b>mês final</b>. Pode trocar o ano nas setas.'}</div>
        </div>`;
    }
    document.addEventListener('click', (e) => {
      const pop = document.getElementById('anPerPop'); if (!pop) return;
      if (e.target.closest('#anPerBtn')) {
        const abrir = pop.hidden; if (abrir) { const v = document.getElementById('anPeriodo').value; PER.ano = v === 'custom' && PER.ate ? Number(PER.ate.slice(0, 4)) : new Date().getFullYear(); PER.clique = null; perDesenhar(); }
        pop.hidden = !abrir; document.getElementById('anPerBtn').setAttribute('aria-expanded', String(abrir)); return;
      }
      if (pop.hidden) return;
      const b = e.target.closest('[data-per],[data-per-ano],[data-per-mes]');
      if (b && pop.contains(b)) {
        if (b.dataset.per) return perAplicar(b.dataset.per);
        if (b.dataset.perAno) { PER.ano += Number(b.dataset.perAno); return perDesenhar(); }
        const k = b.dataset.perMes;
        if (!PER.clique) { PER.clique = k; return perDesenhar(); }
        const [a, z] = [PER.clique, k].sort(); PER.de = a; PER.ate = z; PER.clique = null; return perAplicar('custom');
      }
      if (!e.target.closest('.per-wrap')) perFechar();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const p = document.getElementById('anPerPop'); if (p && !p.hidden) perFechar(); } });

    function renderAnalise() {
      const IV = perIntervalo(), periodo = IV.v, hoje = IV.hoje;
      const todas = coletarVendas().filter(v => v.dt <= hoje);
      const nMeses = IV.n;
      const inicio = IV.ini;

      /* Meses exibidos no gráfico: terminam no fim do período escolhido */
      const meses = IV.meses;
      if (anUI.mes && !meses.some(m => chaveMes(m) === anUI.mes)) anUI.mes = null;

      /* Intervalo analisado (período ou mês clicado) e intervalo anterior de mesmo tamanho */
      let ini = inicio, fim = IV.fim, antIni = null, antFim = null;
      if (anUI.mes) {
        const [a, m] = anUI.mes.split('-').map(Number);
        ini = new Date(a, m - 1, 1);
        const fimMes = new Date(a, m, 0);
        fim = fimMes > hoje ? hoje : fimMes;
        antIni = anMenosMeses(ini, 1); antFim = anMenosMeses(fim, 1);
      } else if (ini) {
        antIni = anMenosMeses(ini, nMeses); antFim = anMenosMeses(fim, nMeses);
      }

      const passaDims = (v, exceto) => Object.keys(AN_DIMS).every(d => d === exceto || !anUI[d] || AN_DIMS[d].chave(v) === anUI[d]);
      const entre = (v, a, b) => (!a || v.dt >= a) && v.dt <= b;
      const vendasPeriodo = todas.filter(v => entre(v, ini, fim));
      const vendas = vendasPeriodo.filter(v => passaDims(v));
      const anteriores = antIni ? todas.filter(v => entre(v, antIni, antFim) && passaDims(v)) : null;

      const metricas = (vs) => ({ frascos: vs.reduce((t, v) => t + v.frascos, 0), compras: vs.length, clientes: new Set(vs.map(v => v.p.id)).size });
      const atual = metricas(vendas);
      const ant = anteriores ? metricas(anteriores) : null;
      const base = state.patients.length;
      const posit = base ? atual.clientes / base * 100 : 0;
      const positAnt = ant && base ? ant.clientes / base * 100 : null;

      const variacao = (a, b, emPontos) => {
        if (b === null || b === undefined) return '';
        if (emPontos) {
          const d = a - b;
          const cls = Math.abs(d) < 0.05 ? 'neutro' : d > 0 ? 'sobe' : 'desce';
          return `<em class="av-delta ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${Math.abs(d).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.</em>`;
        }
        if (b === 0) return a > 0 ? '<em class="av-delta sobe">▲ novo</em>' : '<em class="av-delta neutro">• sem vendas</em>';
        const d = (a - b) / b * 100;
        const cls = Math.abs(d) < 0.5 ? 'neutro' : d > 0 ? 'sobe' : 'desce';
        return `<em class="av-delta ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${anPct(Math.abs(d))}</em>`;
      };
      const comparando = ant ? (anUI.mes ? 'vs. mês anterior' : IV.mesUnico ? `vs. ${formatDateBR(antIni).slice(0, 5)} a ${formatDateBR(antFim).slice(0, 5)}` : 'vs. período anterior') : 'sem comparação em "Tudo"';
      const kpi = (cor, fundo, ico, rotulo, valor, delta) =>
        `<div class="av-kpi" style="--k:${cor};--kbg:${fundo}"><div class="av-kpi-ico">${ico}</div><div class="av-kpi-txt"><span>${rotulo}</span><strong>${valor}</strong><div>${delta}</div></div></div>`;

      /* Etiquetas de filtros ativos */
      const chips = [];
      if (anUI.mes) chips.push(['mes', `Mês: ${rotuloMes(new Date(Number(anUI.mes.slice(0, 4)), Number(anUI.mes.slice(5)) - 1, 1))}`]);
      for (const d of Object.keys(AN_DIMS)) if (anUI[d]) chips.push([d, `${AN_DIMS[d].singular}: ${anUI[d]}`]);
      const textoPeriodo = `${ini ? formatDateBR(ini) : 'início do histórico'} a ${formatDateBR(fim)}`;
      const barraFiltros = `<div class="av-filtros">
          <span class="av-periodo">📅 ${textoPeriodo}<small>${comparando}</small></span>
          ${chips.length ? chips.map(([k, t]) => `<button type="button" class="av-chip" data-an-limpar="${k}" title="Remover filtro">${escapeHTML(t)} <b>×</b></button>`).join('') + (chips.length > 1 ? '<button type="button" class="av-chip av-chip-todos" data-an-limpar="todos">Limpar tudo</button>' : '')
            : '<span class="av-dica">💡 Clique em um mês do gráfico ou em um item dos rankings para filtrar a tela.</span>'}
        </div>`;

      /* Gráfico mensal (filtros de produto/médico/cidade valem, o mês não) */
      const met = anUI.metrica;
      const porMes = meses.map(m => {
        const doMes = todas.filter(v => chaveMes(v.dt) === chaveMes(m) && passaDims(v));
        return { chave: chaveMes(m), rotulo: rotuloMes(m), ...metricas(doMes) };
      });
      const maxM = Math.max(1, ...porMes.map(m => m[met]));
      const mediaM = porMes.reduce((t, m) => t + m[met], 0) / porMes.length;
      const corMet = { frascos: 'var(--ac-1)', clientes: 'var(--ac-2)', compras: 'var(--ac-4)' }[met];
      const grafico = `<section class="an-card av-card">
          <div class="av-card-topo">
            <div><h3>Evolução mensal</h3><p class="an-nota">Passe o mouse para detalhes · clique para filtrar o mês</p></div>
            <div class="av-segmento">${Object.entries(AN_METRICAS).map(([k, r]) => `<button type="button" data-an-met="${k}" class="${k === met ? 'ativo' : ''}">${r}</button>`).join('')}</div>
          </div>
          <div class="av-grafico" style="--cm:${corMet}">
            <div class="av-plot">
              <div class="av-media" style="bottom:${mediaM / maxM * 100}%"><span>média ${mediaM.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</span></div>
              ${porMes.map(m => {
                const h = m[met] / maxM * 100;
                const cls = anUI.mes ? (anUI.mes === m.chave ? 'sel' : 'apagado') : (IV.mesUnico === m.chave ? 'sel' : '');
                return `<button type="button" class="av-col ${cls}" data-an-mes="${m.chave}" aria-label="${m.rotulo}: ${m[met]} ${AN_METRICAS[met].toLowerCase()}">
                  <i style="height:${Math.max(h, m[met] ? 2 : 0)}%"></i><b style="bottom:calc(${h}% + 4px)">${anFmt(m[met])}</b>
                  <div class="av-tip"><strong>${m.rotulo}</strong><span>🧴 ${anFmt(m.frascos)} frascos</span><span>👥 ${anFmt(m.clientes)} clientes</span><span>🧾 ${anFmt(m.compras)} compras</span></div>
                </button>`;
              }).join('')}
            </div>
            <div class="av-eixo">${porMes.map(m => `<span class="${anUI.mes === m.chave || (!anUI.mes && IV.mesUnico === m.chave) ? 'sel' : ''}">${m.rotulo}</span>`).join('')}</div>
          </div>
        </section>`;

      /* Rankings com rosca de participação */
      const dim = anUI.ranking;
      const soma = new Map();
      for (const v of vendasPeriodo.filter(v => passaDims(v, dim))) { const k = AN_DIMS[dim].chave(v); soma.set(k, (soma.get(k) || 0) + v.frascos); }
      const ordenado = [...soma].sort((a, b) => b[1] - a[1]);
      anUI.itens = ordenado.map(x => x[0]);
      const totalR = ordenado.reduce((t, x) => t + x[1], 0);
      const maxR = Math.max(1, ...ordenado.map(x => x[1]));
      const corItem = (i) => i < AN_CORES.length - 1 ? AN_CORES[i] : AN_CORES[AN_CORES.length - 1];
      const limite = anUI.verTodos ? ordenado.length : 8;
      /* rosca: 6 maiores + outros */
      const fatias = ordenado.slice(0, 6).map((x, i) => [x[0], x[1], corItem(i)]);
      const restoR = ordenado.slice(6).reduce((t, x) => t + x[1], 0);
      if (restoR) fatias.push(['OUTROS', restoR, AN_CORES[AN_CORES.length - 1]]);
      const R = 52, C = 2 * Math.PI * R;
      let acum = 0;
      const rosca = totalR ? `<svg viewBox="0 0 140 140" class="av-rosca" role="img" aria-label="Participação por ${AN_DIMS[dim].rotulo.toLowerCase()}">
          <circle cx="70" cy="70" r="${R}" fill="none" stroke="#F1F5F9" stroke-width="18"/>
          ${fatias.map(([k, n, cor]) => {
            const comp = n / totalR * C;
            const s = `<circle cx="70" cy="70" r="${R}" fill="none" style="stroke:${cor}" stroke-width="${anUI[dim] === k ? 22 : 18}" stroke-dasharray="${Math.max(comp - 1.5, 0.5)} ${C}" stroke-dashoffset="${-acum}" transform="rotate(-90 70 70)" opacity="${anUI[dim] && anUI[dim] !== k ? 0.3 : 1}"><title>${escapeHTML(k)}: ${anFmt(n)} (${anPct(n / totalR * 100)})</title></circle>`;
            acum += comp; return s;
          }).join('')}
          <text x="70" y="66" text-anchor="middle" class="av-rosca-n">${anFmt(totalR)}</text>
          <text x="70" y="84" text-anchor="middle" class="av-rosca-r">frascos</text>
        </svg>` : '';
      const rankings = `<section class="an-card av-card">
          <div class="av-card-topo">
            <div><h3>Rankings de vendas</h3><p class="an-nota">Frascos no período · clique em um item para filtrar</p></div>
            <div class="av-segmento">${Object.entries(AN_DIMS).map(([k, d]) => `<button type="button" data-an-rank="${k}" class="${k === dim ? 'ativo' : ''}">${d.rotulo}</button>`).join('')}</div>
          </div>
          ${ordenado.length ? `<div class="av-rank-corpo">
            <div class="av-rosca-box">${rosca}</div>
            <div class="av-rank-lista">
              ${ordenado.slice(0, limite).map(([k, n], i) => `<button type="button" class="av-rank ${anUI[dim] === k ? 'sel' : anUI[dim] ? 'apagado' : ''}" data-an-item="${i}" style="--c:${corItem(i)}">
                  <span class="av-rank-pos">${i + 1}</span>
                  <span class="av-rank-nome" title="${escapeHTML(k)}">${escapeHTML(k)}</span>
                  <span class="av-rank-barra"><i style="width:${n / maxR * 100}%"></i></span>
                  <span class="av-rank-val"><b>${anFmt(n)}</b><small>${anPct(n / totalR * 100)}</small></span>
                </button>`).join('')}
              ${ordenado.length > 8 ? `<button type="button" class="av-link" data-an-vertodos>${anUI.verTodos ? 'Mostrar só os 8 primeiros' : `Ver todos (${ordenado.length})`}</button>` : ''}
            </div>
          </div>` : '<div class="av-vazio">Nenhuma venda encontrada com esses filtros.</div>'}
        </section>`;

      /* Listas de ação: recompra e reativação */
      const linhaPaciente = (p, extras) => {
        const wa = anWhats(p.celular);
        return `<tr><td><strong>${escapeHTML(p.nome || '—')}</strong></td>${extras}<td class="av-acao">${wa ? `<a class="av-wa" href="${wa}" target="_blank" rel="noopener" title="Abrir conversa no WhatsApp">💬 ${escapeHTML(p.celular)}</a>` : `<span class="av-sem">${escapeHTML(p.celular || 'sem celular')}</span>`}</td></tr>`;
      };
      const tabelaAcao = (id, cor, ico, titulo, nota, cab, linhas, vazio) => `<section class="an-card av-card av-lista" id="${id}" style="--c:${cor}">
          <div class="av-card-topo">
            <div><h3><span class="av-ico-titulo">${ico}</span> ${titulo} <span class="av-contador">${linhas.length}</span></h3><p class="an-nota">${nota}</p></div>
            ${linhas.length ? '<input type="search" class="av-busca field-input" placeholder="🔍 Buscar nome, produto, médico…" aria-label="Buscar na lista" />' : ''}
          </div>
          ${linhas.length ? `<div class="av-tabela-box"><table class="av-tabela"><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead>
            <tbody>${linhas.map((l, i) => l.replace('<tr>', `<tr class="${i >= 8 ? 'av-oculta' : ''}">`)).join('')}</tbody></table></div>
            <div class="av-sem-resultado" hidden>Nada encontrado nesta busca.</div>
            ${linhas.length > 8 ? `<button type="button" class="av-link" data-an-mais>Mostrar todos (${linhas.length})</button>` : ''}`
          : `<div class="av-vazio">${vazio}</div>`}
        </section>`;

      const recompra = state.patients.map(p => ({ p, st: statusRecompra(p) })).filter(x => x.st && x.st.alerta)
        .sort((a, b) => b.st.restantes - a.st.restantes)
        .map(({ p, st }) => linhaPaciente(p, `<td>${escapeHTML(p.produto || '—')}</td><td>${formatDateBR(st.termino)}</td><td><span class="av-status ${st.restantes < 0 ? 'vencido' : 'breve'}">${st.restantes < 0 ? `Vencido há ${pluralDias(-st.restantes)}` : st.restantes === 0 ? 'Acaba hoje' : `Faltam ${pluralDias(st.restantes)}`}</span></td>`));

      const ultima = new Map();
      for (const v of todas) if (!ultima.has(v.p.id) || v.dt > ultima.get(v.p.id)) ultima.set(v.p.id, v.dt);
      const compraram = new Set(vendas.map(v => v.p.id));
      const naoPosit = state.patients.filter(p => !compraram.has(p.id))
        .filter(p => (!anUI.medico || (p.medico || 'SEM MÉDICO') === anUI.medico) && (!anUI.cidade || AN_DIMS.cidade.chave({ p }) === anUI.cidade))
        .sort((a, b) => (ultima.get(b.id) || 0) - (ultima.get(a.id) || 0))
        .map(p => {
          const u = ultima.get(p.id);
          const dias = u ? Math.round((hoje - u) / 86400000) : null;
          return linhaPaciente(p, `<td>${escapeHTML(p.medico || '—')}</td><td>${u ? `${formatDateBR(u)} <small class="av-sub">há ${pluralDias(dias)}</small>` : '<span class="av-sub">sem data</span>'}</td>`);
        });
      const notaNaoPosit = anUI.produto ? `Não compraram ${escapeHTML(anUI.produto)} no período — lista para oferecer o produto` : 'Não compraram no período — lista para reativação';

      const semData = state.patients.filter(p => !parseDataBR(p.data_compra)).length;
      const semFrascos = state.patients.filter(p => parseDataBR(p.data_compra) && !p.frascos).length;
      const qualidade = (semData || semFrascos) ? `<details class="av-qualidade"><summary>⚠️ Qualidade dos dados: ${semData + semFrascos} cadastro(s) com informação incompleta</summary>
          <p>${semData} paciente(s) sem data de compra válida (ficam fora das vendas) e ${semFrascos} com data mas sem quantidade (contados como 1 frasco). O histórico só acumula a partir desta versão, então meses antigos podem aparecer menores.</p></details>` : '';

      document.getElementById('anConteudo').innerHTML =
        barraFiltros +
        `<div class="av-kpis">
          ${kpi('var(--ac-1)', 'var(--ac-1-bg)', '🧴', 'Frascos vendidos', anFmt(atual.frascos), variacao(atual.frascos, ant && ant.frascos))}
          ${kpi('var(--ac-4)', 'var(--ac-4-bg)', '🧾', 'Compras registradas', anFmt(atual.compras), variacao(atual.compras, ant && ant.compras))}
          ${kpi('var(--ac-2)', 'var(--ac-2-bg)', '👥', 'Clientes positivados', `${anFmt(atual.clientes)}<small class="av-de"> / ${anFmt(base)}</small>`, variacao(atual.clientes, ant && ant.clientes))}
          ${kpi('var(--ac-3)', 'var(--ac-3-bg)', '🎯', 'Positivação da base', base ? anPct(posit) : '—', variacao(posit, positAnt, true))}
        </div>` +
        grafico + rankings +
        `<div class="av-duas">` +
        tabelaAcao('avRecompra', 'var(--ac-6)', '🔔', 'Oportunidades de recompra', `Produto acabando em até ${DIAS_AVISO_RECOMPRA} dias ou já vencido (precisa de posologia e tomadas)`, ['Paciente', 'Produto', 'Término', 'Situação', 'Contato'], recompra, 'Nenhuma recompra prevista para os próximos dias. 🎉') +
        tabelaAcao('avReativar', 'var(--ac-5)', '♻️', 'Clientes para reativar', notaNaoPosit, ['Paciente', 'Médico', 'Última compra', 'Contato'], naoPosit, 'Todos os clientes compraram no período. 🎉') +
        `</div>` + qualidade;
    }

    function bindAnaliseInterativa() {
      const raiz = document.getElementById('anConteudo');
      raiz.addEventListener('click', (e) => {
        const alvo = e.target.closest('[data-an-met],[data-an-mes],[data-an-rank],[data-an-item],[data-an-limpar],[data-an-vertodos],[data-an-mais]');
        if (!alvo) return;
        const ds = alvo.dataset;
        if (ds.anMet) anUI.metrica = ds.anMet;
        else if (ds.anMes) anUI.mes = anUI.mes === ds.anMes ? null : ds.anMes;
        else if (ds.anRank) { anUI.ranking = ds.anRank; anUI.verTodos = false; }
        else if (ds.anItem !== undefined) { const v = anUI.itens[Number(ds.anItem)]; anUI[anUI.ranking] = anUI[anUI.ranking] === v ? null : v; }
        else if (ds.anLimpar) { if (ds.anLimpar === 'todos') ['mes', 'produto', 'medico', 'cidade'].forEach(k => anUI[k] = null); else anUI[ds.anLimpar] = null; }
        else if (ds.anVertodos !== undefined) anUI.verTodos = !anUI.verTodos;
        else if (ds.anMais !== undefined) {
          const card = alvo.closest('.av-lista');
          const aberto = card.classList.toggle('expandida');
          alvo.textContent = aberto ? 'Mostrar menos' : `Mostrar todos (${card.querySelectorAll('tbody tr').length})`;
          return;
        }
        const pagina = document.getElementById('analisePage');
        const y = pagina.scrollTop;
        renderAnalise();
        pagina.scrollTop = y;
      });
      raiz.addEventListener('input', (e) => {
        if (!e.target.classList.contains('av-busca')) return;
        const card = e.target.closest('.av-lista');
        avFiltrarLista(card, e.target.value);
      });
    }

    /* ==========================================================
       COMISSÕES
       Novo = 28% | Recompra = 20% | recebida no mês seguinte à venda
       Compras anteriores a INICIO_REGRA_NOVO contam como recompra.
       ========================================================== */
    const TAXA_NOVO = 0.28;
    const TAXA_RECOMPRA = 0.20;
    const INICIO_REGRA_NOVO = new Date(2026, 11, 3);
    const CHAVE_COMISSAO = 'pac_db_v1_comissao';
    let comissao = null;

    const normalizarComissao = (c) => ({ precos: (c && c.precos) || {}, ajustes: (c && c.ajustes) || {}, recebido: (c && c.recebido) || {}, conferido: (c && c.conferido) || {}, alteradoEm: (c && c.alteradoEm) || '' });


    /* ==========================================================
       TABELA DE PREÇOS DA CARMEN'S (embutida em 05/12/2026,
       a partir de carmens-precos.json · vigência 2026-12)
       Preenche o preço dos produtos que ainda não têm preço na
       lista de preços. Preço digitado na tela tem prioridade e
       nunca é substituído por esta tabela.
       ========================================================== */
    const TABELA_PRECOS_CARMENS = {
      "tabela": "Carmen's Medicinal - Preços de tabela",
      "vigencia": "2026-12",
      "moeda": "BRL",
      "produtos": [
        {
          "id": "OLEO-FS-1500",
          "nome": "1500MG ÓLEO FULL SPECTRUM CBD 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 365.9
        },
        {
          "id": "OLEO-FS-3000",
          "nome": "3000MG FULL SPECTRUM ÓLEO CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 602.9
        },
        {
          "id": "OLEO-FS-6000",
          "nome": "6000MG FULL SPECTRUM ÓLEO CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 780.9
        },
        {
          "id": "OLEO-KIDS-3000",
          "nome": "3000MG ÓLEO KIDS BROAD SPECTRUM CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 695.9
        },
        {
          "id": "OLEO-ISO-2000",
          "nome": "2000MG ISOLADO ÓLEO CBD - 10ML",
          "tipo": "oleo",
          "volumeMl": 10,
          "unidades": null,
          "precoTabela": 259.9
        },
        {
          "id": "OLEO-ISO-6000",
          "nome": "6000MG ISOLADO ÓLEO CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 599.9
        },
        {
          "id": "OLEO-SPORTS-6000",
          "nome": "6000MG SPORTS ISOLADO ÓLEO CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 599.9
        },
        {
          "id": "FIT-THCV",
          "nome": "CARMEN'S FIT THCV-CBD - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 379.9
        },
        {
          "id": "THC-300",
          "nome": "CARMEN'S THC 300 MG",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 580.9
        },
        {
          "id": "THC-CBD-11",
          "nome": "CARMEN'S THC-CBD 1:1",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 580.9
        },
        {
          "id": "RELIEF",
          "nome": "CBG/CBD - CARMENS RELIEF - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 637.9
        },
        {
          "id": "REST",
          "nome": "CBN/CBD - CARMENS REST - 30ML",
          "tipo": "oleo",
          "volumeMl": 30,
          "unidades": null,
          "precoTabela": 637.9
        },
        {
          "id": "GOMA-PAIN-30",
          "nome": "GOMAS DE CBD 30MG/CBG 30MG/THC 3MG - PAIN",
          "tipo": "goma",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 324.9
        },
        {
          "id": "GOMA-SLEEP-30",
          "nome": "GOMAS DE CBD 30MG/CBN 30MG/THC 3MG - SLEEP",
          "tipo": "goma",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 324.9
        },
        {
          "id": "GOMA-PAIN-50",
          "nome": "GOMAS DE CBD 50MG/CBG 50MG/THC 5MG - PAIN (FORTE)",
          "tipo": "goma",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 480.9
        },
        {
          "id": "GOMA-SLEEP-50",
          "nome": "GOMAS DE CBD 50MG/CBN 50MG/THC 5MG - SLEEP (FORTE)",
          "tipo": "goma",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 480.9
        },
        {
          "id": "POMADA-CBD-CBG",
          "nome": "POMADA DE CBD/CBG",
          "tipo": "pomada",
          "volumeMl": null,
          "unidades": null,
          "precoTabela": 228.9
        },
        {
          "id": "CAPS-FS-25",
          "nome": "25MG CÁPSULAS FULL SPECTRUM CBD",
          "tipo": "capsula",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 180.9
        },
        {
          "id": "CAPS-FS-50",
          "nome": "50MG CÁPSULAS FULL SPECTRUM CBD",
          "tipo": "capsula",
          "volumeMl": null,
          "unidades": 30,
          "precoTabela": 360.9
        }
      ]
    };
    const chavePreco = (s) => String(s || '').replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
    function aplicarTabelaPrecosPadrao(c) {
      if (!c || !c.precos) return 0;
      const tabela = new Map(TABELA_PRECOS_CARMENS.produtos.map(p => [chavePreco(p.nome), Number(p.precoTabela)]));
      const nomes = new Set([...CATALOGO_PRODUTOS.map(toUpperPT), ...Object.keys(c.precos)]);
      try { for (const p of state.patients) { if (p.produto) nomes.add(p.produto); for (const x of (p.compras || [])) if (x.produto) nomes.add(x.produto); } } catch {}
      let n = 0;
      for (const nome of nomes) {
        if (c.precos[nome] !== undefined && c.precos[nome] !== null && c.precos[nome] !== '') continue;
        const v = tabela.get(chavePreco(nome));
        if (Number.isFinite(v)) { c.precos[nome] = v; n++; }
      }
      return n;
    }

    /* ----------------------------------------------------------
       Dois computadores (15/12/2026, regra escolhida pelo usuário: "usar a mais recente")
       Cada computador guarda as comissões no navegador e na pasta (carmens_comissoes.json).
       Ao abrir as comissões e antes de gravar, vale a versão alterada por último.
       "alteradoEm" muda só quando alguém altera um preço, tipo, valor, recebido ou conferido;
       versão sem essa data (gravada antes desta regra) usa a data do arquivo da pasta.
       A versão que perde fica guardada no navegador (chave pac_db_v1_comissao_anterior).
       ---------------------------------------------------------- */
    const CHAVE_COMISSAO_ANTERIOR = 'pac_db_v1_comissao_anterior';
    const conteudoComissao = (c) => { const { alteradoEm, ...resto } = normalizarComissao(c); return JSON.stringify(resto); };
    const quandoComissao = (c, dataArquivo) => Date.parse(c && c.alteradoEm) || dataArquivo || 0;
    function guardarComissaoAnterior(c, origem) {
      try { localStorage.setItem(CHAVE_COMISSAO_ANTERIOR, JSON.stringify({ guardadaEm: new Date().toISOString(), origem, comissao: c })); } catch {}
    }
    /** lê carmens_comissoes.json da pasta, sem pedir permissão; null se não der */
    async function lerComissaoDaPasta() {
      if (!state.dirHandle) return null;
      try {
        if (!(await verifyPermission(state.dirHandle, 'read', false))) return null;
        const arq = await (await abrirArquivoDados(state.dirHandle, ARQ.COMISSOES)).getFile();
        const dados = JSON.parse(await arq.text());
        return dados && typeof dados === 'object' ? { dados, quando: quandoComissao(dados, arq.lastModified) } : null;
      } catch { return null; }
    }
    async function gravarComissaoNaPasta(texto, pedir) {
      if (!state.dirHandle) return false;
      try {
        if (!(await verifyPermission(state.dirHandle, 'readwrite', pedir))) return false;
        const w = await (await state.dirHandle.getFileHandle(ARQ.COMISSOES, { create: true })).createWritable();
        await w.write(texto); await w.close();
        return true;
      } catch { return false; }
    }

    async function carregarComissao() {
      let local = null;
      try { local = JSON.parse(localStorage.getItem(CHAVE_COMISSAO)); } catch {}
      const pasta = await lerComissaoDaPasta();
      let salvo = local;
      if (pasta && (!local || pasta.quando > quandoComissao(local))) {
        salvo = pasta.dados; // a pasta tem a versão mais recente (do outro computador)
        if (local && conteudoComissao(local) !== conteudoComissao(pasta.dados)) {
          guardarComissaoAnterior(local, 'navegador');
          showToast('Comissões atualizadas com a versão mais recente da pasta (outro computador).');
        }
        safeSetLocalStorage(CHAVE_COMISSAO, JSON.stringify(pasta.dados, null, 2));
      } else if (pasta && local && conteudoComissao(local) !== conteudoComissao(pasta.dados)) {
        // o navegador tem a mais recente: leva para a pasta, para o outro computador receber
        guardarComissaoAnterior(pasta.dados, 'pasta');
        await gravarComissaoNaPasta(JSON.stringify(normalizarComissao(local), null, 2), false);
      }
      comissao = normalizarComissao(salvo);
      aplicarTabelaPrecosPadrao(comissao);
    }

    async function salvarComissao() {
      if (!comissao) return;
      // se o outro computador gravou depois da última alteração daqui, a dele é a mais recente: não grava por cima
      const pasta = await lerComissaoDaPasta();
      if (pasta && pasta.quando > quandoComissao(comissao) && conteudoComissao(pasta.dados) !== conteudoComissao(comissao)) {
        await carregarComissao();
        if (document.body.classList.contains('ver-analise')) { renderComissao(); }
        return;
      }
      const texto = JSON.stringify(comissao, null, 2);
      if (!safeSetLocalStorage(CHAVE_COMISSAO, texto)) showToast('Não foi possível salvar as comissões no navegador.');
      if (!state.dirHandle) return;
      if (!(await gravarComissaoNaPasta(texto, true))) showToast('Comissões salvas só no navegador (falha ao gravar na pasta).');
    }

    function lerValor(txt) {
      let t = String(txt || '').replace(/[R$\s]/g, '');
      if (!t) return null;
      if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
      else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
      const n = Number(t);
      return Number.isFinite(n) && n >= 0 ? n : NaN;
    }
    const moeda = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const numeroBR = (n) => n === undefined || n === null ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    function calcularVendasComissao() {
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const vendas = coletarVendas().filter(v => v.dt <= hoje);
      const primeira = new Map();
      for (const v of vendas) if (!primeira.has(v.p.id) || v.dt < primeira.get(v.p.id)) primeira.set(v.p.id, v.dt);
      return vendas.map(v => {
        const chave = `${v.p.id}|${formatDateBR(v.dt)}|${v.produto}`;
        const aj = comissao.ajustes[chave] || {};
        const auto = v.dt >= INICIO_REGRA_NOVO && v.dt.getTime() === primeira.get(v.p.id).getTime() ? 'novo' : 'recompra';
        const tipo = aj.tipo || auto;
        const preco = comissao.precos[v.produto];
        const valor = aj.valor ?? (preco !== undefined ? preco * v.frascos : null);
        const com = valor === null ? null : Math.round(valor * (tipo === 'novo' ? TAXA_NOVO : TAXA_RECOMPRA) * 100) / 100;
        return { ...v, chave, aj, auto, tipo, valor, com };
      });
    }

    const somar = (lista, campo = 'com') => lista.reduce((t, v) => t + (v[campo] || 0), 0);

    /* Estado visual das telas de Comissões e Preços (não é salvo) */
    const comUI = { mes: null, produto: null, tipo: 'todos', precoFiltro: 'todos', produtosLista: [] };
    const avBuscas = {};            /* texto digitado em cada busca, por id do card */
    const avExpandidas = new Set(); /* cards com "Mostrar todos" aberto */

    function avFiltrarLista(card, termoBruto) {
      const termo = (termoBruto || '').trim();
      card.classList.toggle('buscando', !!termo);
      let achou = 0;
      const linhas = [...card.querySelectorAll('tbody tr')];
      const textoLinha = (tr) => [...[...tr.cells].map(c => c.innerText || c.textContent), ...[...tr.querySelectorAll('input,select')].map(i => i.value)].join(' ');
      const combinam = new Set(BUSCA.registros(linhas, termo, textoLinha, { campo: card.querySelector('.av-busca') }));
      linhas.forEach(tr => {
        const ok = combinam.has(tr);
        tr.classList.toggle('av-filtrada', !ok);
        if (ok) achou++;
      });
      const aviso = card.querySelector('.av-sem-resultado');
      if (aviso) aviso.hidden = achou > 0;
    }
    function avRestaurarListas(raiz) {
      raiz.querySelectorAll('.av-lista[id]').forEach(card => {
        if (avExpandidas.has(card.id)) {
          card.classList.add('expandida');
          const b = card.querySelector('[data-an-mais]'); if (b) b.textContent = 'Mostrar menos';
        }
        const busca = card.querySelector('.av-busca');
        if (busca && avBuscas[card.id]) { busca.value = avBuscas[card.id]; avFiltrarLista(card, avBuscas[card.id]); }
      });
    }

    function renderComissao() {
      if (!comissao) return;
      const IV = perIntervalo(), periodo = IV.v, hoje = IV.hoje;
      const mesRel = (n) => new Date(hoje.getFullYear(), hoje.getMonth() + n, 1);
      const todas = calcularVendasComissao();
      const nMeses = IV.n;
      const inicio = IV.ini, fimP = IV.fim;
      const noPeriodo = (d) => (!inicio || d >= inicio) && d <= fimP;
      const doMes = (m) => todas.filter(v => chaveMes(v.dt) === chaveMes(m));
      const semPreco = (l) => l.filter(v => v.valor === null).length;
      const mesDeChave = (k) => { const [a, m] = k.split('-').map(Number); return new Date(a, m - 1, 1); };

      /* Meses do gráfico (terminam no fim do período escolhido) */
      const meses = IV.meses;
      if (comUI.mes && !meses.some(m => chaveMes(m) === comUI.mes)) comUI.mes = null;

      const vendasPeriodo = todas.filter(v => comUI.mes ? chaveMes(v.dt) === comUI.mes : noPeriodo(v.dt)).sort((a, b) => b.dt - a.dt);
      const vendas = vendasPeriodo.filter(v => !comUI.produto || v.produto === comUI.produto);
      const faltam = semPreco(vendas);

      /* ---------- Etiquetas de filtro ---------- */
      const chips = [];
      if (comUI.mes) chips.push(['mes', `Mês da venda: ${rotuloMes(mesDeChave(comUI.mes))}`]);
      if (comUI.produto) chips.push(['produto', `Produto: ${comUI.produto}`]);
      const textoPeriodo = comUI.mes
        ? `Vendas de ${rotuloMes(mesDeChave(comUI.mes))} · recebimento em ${rotuloMes(new Date(mesDeChave(comUI.mes).getFullYear(), mesDeChave(comUI.mes).getMonth() + 1, 1))}`
        : `${perRotulo()} · ${inicio ? formatDateBR(inicio) : 'início do histórico'} a ${formatDateBR(fimP)}`;
      const barraFiltros = `<div class="av-filtros">
          <span class="av-periodo">📅 ${textoPeriodo}</span>
          ${chips.length ? chips.map(([k, t]) => `<button type="button" class="av-chip" data-com-limpar="${k}" title="Remover filtro">${escapeHTML(t)} <b>×</b></button>`).join('') + (chips.length > 1 ? '<button type="button" class="av-chip av-chip-todos" data-com-limpar="todos">Limpar tudo</button>' : '')
            : '<span class="av-dica">💡 Clique em um mês do gráfico ou em um produto para filtrar.</span>'}
        </div>`;

      const alerta = faltam ? `<div class="av-alerta-acao"><span>⚠️ <b>${faltam} venda(s) sem preço</b> no período não entram nos totais.</span><button type="button" class="av-btn-acao" data-com-ir="precos">🏷️ Preencher lista de preços</button></div>` : '';

      /* ---------- KPIs ---------- */
      const kpi = (cor, fundo, ico, rotulo, valor, sub) =>
        `<div class="av-kpi" style="--k:${cor};--kbg:${fundo}"><div class="av-kpi-ico">${ico}</div><div class="av-kpi-txt"><span>${rotulo}</span><strong>${valor}</strong><div>${sub}</div></div></div>`;
      const varia = (a, b) => {
        if (!b) return a ? '<em class="av-delta sobe">▲ novo</em>' : '<em class="av-delta neutro">• sem comissão</em>';
        const d = (a - b) / b * 100;
        const cls = Math.abs(d) < 0.5 ? 'neutro' : d > 0 ? 'sobe' : 'desce';
        return `<em class="av-delta ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${anPct(Math.abs(d))}</em>`;
      };
      const mPassado = somar(doMes(mesRel(-1))), mRetrasado = somar(doMes(mesRel(-2))), mAtual = somar(doMes(mesRel(0)));
      const parcial = (m) => { const f = semPreco(doMes(m)); return f ? ` <em class="av-delta desce" title="Vendas sem preço não somam">${f} sem preço</em>` : ''; };
      const recebEste = comissao.recebido[chaveMes(mesRel(0))];
      const confEste = comissao.conferido[chaveMes(mesRel(0))], confProx = comissao.conferido[chaveMes(mesRel(1))];
      const kpis = `<div class="av-kpis av-kpis-moeda">
          ${confEste === undefined
            ? kpi('var(--ac-2)', 'var(--ac-2-bg)', '💵', 'A receber neste mês', moeda(mPassado), `<small class="av-kpi-sub">vendas de ${rotuloMes(mesRel(-1))}</small> ` + varia(mPassado, mRetrasado) + parcial(mesRel(-1)))
            : kpi('var(--ac-2)', 'var(--ac-2-bg)', '💵', 'A receber neste mês', moeda(confEste), `<small class="av-kpi-sub">✔ conferida pela Carmen's · sistema ${moeda(mPassado)}</small>`)}
          ${confProx === undefined
            ? kpi('var(--ac-1)', 'var(--ac-1-bg)', '📆', 'A receber no próximo mês', moeda(mAtual), `<small class="av-kpi-sub">vendas de ${rotuloMes(mesRel(0))} até hoje</small>` + parcial(mesRel(0)))
            : kpi('var(--ac-1)', 'var(--ac-1-bg)', '📆', 'A receber no próximo mês', moeda(confProx), `<small class="av-kpi-sub">✔ conferida pela Carmen's · sistema ${moeda(mAtual)}</small>`)}
          ${kpi('var(--ac-3)', 'var(--ac-3-bg)', '🏆', comUI.mes || comUI.produto ? 'Comissão (filtro)' : 'Comissão no período', moeda(somar(vendas)), `<em class="av-delta neutro">${anFmt(vendas.length)} vendas</em>`)}
          ${kpi('var(--ac-4)', 'var(--ac-4-bg)', '🛒', 'Valor vendido', moeda(somar(vendas, 'valor')), `<em class="av-delta neutro">${anFmt(somar(vendas, 'frascos'))} frascos</em>`)}
        </div>`;

      /* ---------- Gráfico: comissão prevista (novo + recompra) e recebida ---------- */
      const porMes = meses.map(m => {
        const l = doMes(m).filter(v => !comUI.produto || v.produto === comUI.produto);
        const pag = chaveMes(new Date(m.getFullYear(), m.getMonth() + 1, 1));
        return { chave: chaveMes(m), rotulo: rotuloMes(m), novo: somar(l.filter(v => v.tipo === 'novo')), rec: somar(l.filter(v => v.tipo === 'recompra')), recebido: comUI.produto ? undefined : comissao.recebido[pag], falta: semPreco(l) };
      });
      const maxC = Math.max(1, ...porMes.map(m => Math.max(m.novo + m.rec, m.recebido || 0)));
      const mediaC = porMes.reduce((t, m) => t + m.novo + m.rec, 0) / porMes.length;
      const grafico = `<section class="an-card av-card">
          <div class="av-card-topo">
            <div><h3>Comissão por mês da venda</h3><p class="an-nota">Passe o mouse para detalhes · clique para filtrar o mês</p></div>
            <div class="av-legenda"><span><i style="background:var(--ac-2)"></i>Novos (28%)</span><span><i style="background:var(--ac-1)"></i>Recompra (20%)</span>${comUI.produto ? '' : '<span><i class="av-leg-marca"></i>Recebida</span>'}</div>
          </div>
          <div class="av-grafico" style="--cm:var(--ac-1)">
            <div class="av-plot">
              <div class="av-media" style="bottom:${mediaC / maxC * 100}%"><span>média ${moeda(mediaC)}</span></div>
              ${porMes.map(m => {
                const tot = m.novo + m.rec;
                const hR = m.rec / maxC * 100, hN = m.novo / maxC * 100, h = tot / maxC * 100;
                const cls = comUI.mes ? (comUI.mes === m.chave ? 'sel' : 'apagado') : (IV.mesUnico === m.chave ? 'sel' : '');
                return `<button type="button" class="av-col av-pilha ${cls}" data-com-mes="${m.chave}" aria-label="${m.rotulo}: ${moeda(tot)}">
                  <i class="av-p-rec ${m.novo ? '' : 'topo'}" style="height:${hR}%"></i>
                  <i class="av-p-novo" style="bottom:${hR}%;height:${hN}%"></i>
                  ${m.recebido !== undefined ? `<span class="av-marca" style="bottom:${m.recebido / maxC * 100}%" title="Recebida: ${moeda(m.recebido)}"></span>` : ''}
                  <b style="bottom:calc(${h}% + 4px)">${tot ? (tot >= 1000 ? (tot / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k' : Math.round(tot)) : '0'}${m.falta ? '⚠️' : ''}</b>
                  <div class="av-tip"><strong>${m.rotulo}</strong><span><i class="av-tip-dot" style="background:var(--ac-2)"></i>Novos: ${moeda(m.novo)}</span><span><i class="av-tip-dot" style="background:var(--ac-1)"></i>Recompra: ${moeda(m.rec)}</span><span>💰 Prevista: ${moeda(tot)}</span>${comUI.produto ? '' : `<span>📥 Recebida: ${m.recebido !== undefined ? moeda(m.recebido) : 'não informada'}</span>`}${m.falta ? `<span>⚠️ ${m.falta} venda(s) sem preço</span>` : ''}</div>
                </button>`;
              }).join('')}
            </div>
            <div class="av-eixo">${porMes.map(m => `<span class="${comUI.mes === m.chave ? 'sel' : ''}">${m.rotulo}</span>`).join('')}</div>
          </div>
        </section>`;

      /* ---------- Novos x recompra ---------- */
      const blocoTipo = (t, nome, taxa, cor, fundo) => {
        const l = vendas.filter(v => v.tipo === t);
        return `<div class="av-tipo" style="--c:${cor};--cbg:${fundo}">
            <div class="av-tipo-topo"><span>${nome}</span><em>${taxa}</em></div>
            <strong>${moeda(somar(l))}</strong>
            <div class="av-tipo-dados"><span><b>${anFmt(l.length)}</b> compras</span><span><b>${anFmt(new Set(l.map(v => v.p.id)).size)}</b> pacientes</span><span><b>${anFmt(somar(l, 'frascos'))}</b> frascos</span><span><b>${moeda(somar(l, 'valor'))}</b> vendido</span></div>
          </div>`;
      };
      const cNovo = somar(vendas.filter(v => v.tipo === 'novo')), cRec = somar(vendas.filter(v => v.tipo === 'recompra'));
      const pNovo = cNovo + cRec ? cNovo / (cNovo + cRec) * 100 : 0;
      const tipos = `<section class="an-card av-card">
          <div class="av-card-topo"><div><h3>Novos x recompra</h3><p class="an-nota">Participação na comissão ${comUI.mes || comUI.produto ? 'do filtro' : 'do período'}</p></div></div>
          ${cNovo + cRec ? `<div class="av-split"><i style="width:${pNovo}%;background:var(--ac-2)"></i><i style="width:${100 - pNovo}%;background:var(--ac-1)"></i></div>
          <div class="av-split-leg"><span>Novos ${anPct(pNovo)}</span><span>Recompra ${anPct(100 - pNovo)}</span></div>` : ''}
          <div class="av-tipos">${blocoTipo('novo', 'Paciente novo', '28%', 'var(--ac-2)', 'var(--ac-2-bg)')}${blocoTipo('recompra', 'Recompra', '20%', 'var(--ac-1)', 'var(--ac-1-bg)')}</div>
        </section>`;

      /* ---------- Comissão por produto (ranking clicável) ---------- */
      const prods = [...new Set(vendasPeriodo.map(v => v.produto))]
        .map(nome => { const l = vendasPeriodo.filter(v => v.produto === nome); return { nome, com: somar(l), fr: somar(l, 'frascos'), val: somar(l, 'valor'), falta: semPreco(l) }; })
        .sort((a, b) => b.com - a.com || b.fr - a.fr);
      comUI.produtosLista = prods.map(p => p.nome);
      const maxP = Math.max(1, ...prods.map(p => p.com));
      const totP = prods.reduce((t, p) => t + p.com, 0);
      const corItem = (i) => i < AN_CORES.length - 1 ? AN_CORES[i] : AN_CORES[AN_CORES.length - 1];
      const ranking = `<section class="an-card av-card">
          <div class="av-card-topo"><div><h3>Comissão por produto</h3><p class="an-nota">Clique em um produto para filtrar as vendas</p></div></div>
          ${prods.length ? `<div class="av-rank-lista">${prods.map((p, i) => `<button type="button" class="av-rank av-rank-com ${comUI.produto === p.nome ? 'sel' : comUI.produto ? 'apagado' : ''}" data-com-prod="${i}" style="--c:${corItem(i)}">
              <span class="av-rank-pos">${i + 1}</span>
              <span class="av-rank-nome" title="${escapeHTML(p.nome)}">${escapeHTML(p.nome)}${p.falta ? ' ⚠️' : ''}<small>${anFmt(p.fr)} frascos · ${moeda(p.val)} vendido</small></span>
              <span class="av-rank-barra"><i style="width:${p.com / maxP * 100}%"></i></span>
              <span class="av-rank-val"><b>${moeda(p.com)}</b><small>${totP ? anPct(p.com / totP * 100) : '—'}</small></span>
            </button>`).join('')}</div>` : '<div class="av-vazio">Nenhuma venda no período.</div>'}
        </section>`;

      /* ---------- Mês contra mês: prevista x recebida ---------- */
      const chaves = new Set(todas.filter(v => noPeriodo(v.dt)).map(v => chaveMes(v.dt)));
      for (const k of [...Object.keys(comissao.recebido), ...Object.keys(comissao.conferido)]) {
        const [a, m] = k.split('-').map(Number);
        const venda = new Date(a, m - 2, 1);
        if (noPeriodo(venda)) chaves.add(chaveMes(venda));
      }
      if (periodo !== 'custom' && periodo !== 'ant') { chaves.add(chaveMes(mesRel(0))); chaves.add(chaveMes(mesRel(-1))); } else if (periodo === 'ant') chaves.add(chaveMes(mesRel(-1)));
      const input = (tipo, k, v, ph = '0,00', extra = '') => `<input class="an-input av-input ${extra}" inputmode="decimal" data-com="${tipo}" data-k="${escapeHTML(k)}" value="${numeroBR(v)}" placeholder="${ph}" aria-label="${tipo} ${escapeHTML(k)}">`;
      const pill = (txt, cls) => `<span class="av-status ${cls}">${txt}</span>`;
      const linhasMes = [...chaves].sort().reverse().map(k => {
        const mes = mesDeChave(k), pag = new Date(mes.getFullYear(), mes.getMonth() + 1, 1);
        const l = doMes(mes), ant = somar(doMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))), prev = somar(l);
        const rec = comissao.recebido[chaveMes(pag)];
        const conf = comissao.conferido[chaveMes(pag)];
        const esperado = conf === undefined ? prev : conf; // valor conferido pela Carmen's vale no lugar do calculado
        const d = ant ? (prev - ant) / ant * 100 : null;
        const vari = d === null ? '<span class="av-sub">—</span>' : pill(`${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${anPct(Math.abs(d))}`, Math.abs(d) < 0.5 ? 'neutro' : d > 0 ? 'ok' : 'vencido');
        const difConf = conf === undefined ? '' : Math.abs(conf - prev) < 0.01 ? '<small class="av-sub" style="display:block">igual ao sistema</small>' : `<small class="av-sub" style="display:block">sistema: ${moeda(prev)} (${conf > prev ? '+' : ''}${moeda(conf - prev)})</small>`;
        const dif = rec === undefined ? '<span class="av-sub">aguardando</span>' : pill(moeda(rec - esperado), Math.abs(rec - esperado) < 0.01 ? 'ok' : rec > esperado ? 'ok' : 'vencido');
        return `<tr class="${comUI.mes === k ? 'av-linha-sel' : ''}"><td><strong>${rotuloMes(mes)}</strong>${semPreco(l) ? ' ⚠️' : ''}</td><td>${rotuloMes(pag)}</td><td>${moeda(somar(l.filter(v => v.tipo === 'novo')))}</td><td>${moeda(somar(l.filter(v => v.tipo === 'recompra')))}</td><td><b>${moeda(prev)}</b></td><td>${vari}</td><td>${input('conferido', chaveMes(pag), conf, 'informar')}${difConf}</td><td>${input('recebido', chaveMes(pag), rec, 'informar')}</td><td>${dif}</td></tr>`;
      });
      const tabelaMes = `<section class="an-card av-card av-lista" id="comMes" style="--c:var(--ac-2)">
          <div class="av-card-topo"><div><h3><span class="av-ico-titulo">📥</span> Prevista x recebida <span class="av-contador">${linhasMes.length}</span></h3><p class="an-nota">Em "Conferida pela Carmen's" digite o valor que a Carmen's confirmou para o mês: ele passa a valer no lugar do previsto, aqui e na página inicial. Em "Recebida", o valor que entrou. Diferença em vermelho = veio a menos.</p></div></div>
          <div class="av-tabela-box"><table class="av-tabela"><thead><tr><th>Venda</th><th>Recebimento</th><th>Novos</th><th>Recompra</th><th>Prevista</th><th>Variação</th><th>Conferida pela Carmen's</th><th>Recebida</th><th>Diferença</th></tr></thead>
          <tbody>${linhasMes.map((l, i) => l.replace('<tr class="', `<tr class="${i >= 6 ? 'av-oculta ' : ''}`)).join('')}</tbody></table></div>
          ${linhasMes.length > 6 ? `<button type="button" class="av-link" data-an-mais>Mostrar todos (${linhasMes.length})</button>` : ''}
        </section>`;

      /* ---------- Conferência venda por venda ---------- */
      const contTipo = { todos: vendas.length, novo: vendas.filter(v => v.tipo === 'novo').length, recompra: vendas.filter(v => v.tipo === 'recompra').length, sempreco: faltam };
      const listaConf = vendas.filter(v => comUI.tipo === 'todos' || (comUI.tipo === 'sempreco' ? v.valor === null : v.tipo === comUI.tipo));
      const linhasConf = listaConf.map((v, i) => `<tr class="${i >= 12 ? 'av-oculta' : ''}">
          <td>${formatDateBR(v.dt)}</td><td><strong>${escapeHTML(v.p.nome)}</strong></td><td>${escapeHTML(v.produto)}</td><td>${v.frascos}</td>
          <td><select class="an-input av-input av-sel-tipo ${v.tipo}" data-com="tipo" data-k="${escapeHTML(v.chave)}" aria-label="Tipo"><option value="">Auto: ${v.auto === 'novo' ? 'Novo' : 'Recompra'}</option><option value="novo"${v.aj.tipo === 'novo' ? ' selected' : ''}>Novo</option><option value="recompra"${v.aj.tipo === 'recompra' ? ' selected' : ''}>Recompra</option></select></td>
          <td>${input('valor', v.chave, v.aj.valor, v.valor === null ? 'sem preço' : numeroBR(v.valor), v.valor === null ? 'av-input-falta' : v.aj.valor !== undefined ? 'av-input-ajustado' : '')}</td>
          <td class="av-num">${v.com === null ? pill('sem preço', 'vencido') : `<b>${moeda(v.com)}</b>`}</td></tr>`);
      const conferencia = `<section class="an-card av-card av-lista" id="comConf" style="--c:var(--ac-1)">
          <div class="av-card-topo">
            <div><h3><span class="av-ico-titulo">🧾</span> Conferência venda por venda <span class="av-contador">${listaConf.length}</span></h3><p class="an-nota">Valor = total da venda. Altere se houve desconto (apague para voltar à tabela) e corrija o tipo quando necessário.</p></div>
            <div class="av-acoes-lista">
              <div class="av-segmento">${[['todos', 'Todas'], ['novo', 'Novos'], ['recompra', 'Recompra'], ['sempreco', 'Sem preço']].map(([k, r]) => `<button type="button" data-com-tipo="${k}" class="${comUI.tipo === k ? 'ativo' : ''}">${r} <small>${contTipo[k]}</small></button>`).join('')}</div>
              ${linhasConf.length ? '<input type="search" class="av-busca field-input" placeholder="🔍 Buscar paciente ou produto…" aria-label="Buscar venda" />' : ''}
            </div>
          </div>
          ${linhasConf.length ? `<div class="av-tabela-box"><table class="av-tabela"><thead><tr><th>Data</th><th>Paciente</th><th>Produto</th><th>Frascos</th><th>Tipo</th><th>Valor da venda</th><th class="av-num">Comissão</th></tr></thead><tbody>${linhasConf.join('')}</tbody></table></div>
            <div class="av-sem-resultado" hidden>Nada encontrado nesta busca.</div>
            ${linhasConf.length > 12 ? `<button type="button" class="av-link" data-an-mais>Mostrar todas (${linhasConf.length})</button>` : ''}`
            : '<div class="av-vazio">Nenhuma venda nesse filtro.</div>'}
        </section>`;

      const raizCom = document.getElementById('anComissao');
      raizCom.innerHTML = barraFiltros + alerta + kpis + grafico + `<div class="av-grade-2">${tipos}${ranking}</div>` + tabelaMes + conferencia;
      avRestaurarListas(raizCom);

      renderPrecos(todas, inicio, fimP);
    }

    function renderPrecos(todas, inicio, hoje) {
      const vendasP = todas.filter(v => (!inicio || v.dt >= inicio) && v.dt <= hoje);
      const nomes = [...new Set([...CATALOGO_PRODUTOS.map(toUpperPT), ...todas.map(v => v.produto)])];
      const info = nomes.map(n => {
        const l = vendasP.filter(v => v.produto === n);
        const preco = comissao.precos[n];
        return { n, preco, fr: l.reduce((t, v) => t + v.frascos, 0), qtd: l.length, val: l.reduce((t, v) => t + (v.valor || 0), 0), catalogo: CATALOGO_PRODUTOS.map(toUpperPT).includes(n) };
      });
      const comPreco = info.filter(i => i.preco !== undefined);
      const semPrecoVend = info.filter(i => i.preco === undefined && i.qtd);
      const pct = info.length ? comPreco.length / info.length * 100 : 0;
      const media = comPreco.length ? comPreco.reduce((t, i) => t + i.preco, 0) / comPreco.length : 0;
      const kpi = (cor, fundo, ico, rotulo, valor, sub) =>
        `<div class="av-kpi" style="--k:${cor};--kbg:${fundo}"><div class="av-kpi-ico">${ico}</div><div class="av-kpi-txt"><span>${rotulo}</span><strong>${valor}</strong><div>${sub}</div></div></div>`;

      const lista = info.filter(i => comUI.precoFiltro === 'todos' || (comUI.precoFiltro === 'sem' ? i.preco === undefined : i.preco !== undefined))
        .sort((a, b) => comUI.precoFiltro === 'todos' ? ((a.preco === undefined && a.qtd ? 0 : 1) - (b.preco === undefined && b.qtd ? 0 : 1)) : 0);
      const maxFr = Math.max(1, ...info.map(i => i.fr));
      const linhas = lista.map((i, k) => `<tr>
          <td><span class="av-prod-dot" style="background:${i.preco === undefined ? (i.qtd ? '#E11D48' : '#CBD5E1') : '#059669'}"></span><strong>${escapeHTML(i.n)}</strong>${i.catalogo ? '' : ' <small class="av-sub">(fora do catálogo)</small>'}</td>
          <td>${i.preco === undefined ? `<span class="av-status ${i.qtd ? 'vencido' : 'neutro'}">${i.qtd ? 'Sem preço · afeta comissão' : 'Sem preço'}</span>` : '<span class="av-status ok">Com preço</span>'}</td>
          <td><div class="av-mini"><span class="av-rank-barra"><i style="width:${i.fr / maxFr * 100}%;background:var(--ac-3)"></i></span><span>${anFmt(i.fr)}</span></div></td>
          <td class="av-num">${i.preco === undefined ? '<span class="av-sub">—</span>' : moeda(i.val)}</td>
          <td><div class="av-preco-campo"><span>R$</span><input class="an-input av-input av-input-preco ${i.preco === undefined && i.qtd ? 'av-input-falta' : ''}" inputmode="decimal" data-com="preco" data-k="${escapeHTML(i.n)}" value="${numeroBR(i.preco)}" placeholder="0,00" aria-label="Preço ${escapeHTML(i.n)}"></div></td>
        </tr>`);

      const raiz = document.getElementById('anPrecos');
      raiz.innerHTML =
        (semPrecoVend.length ? `<div class="av-alerta-acao"><span>⚠️ <b>${semPrecoVend.length} produto(s) vendidos sem preço</b> — as vendas deles ficam fora das comissões. Eles aparecem primeiro na lista.</span></div>` : '') +
        `<div class="av-kpis av-kpis-moeda">
          ${kpi('var(--ac-2)', 'var(--ac-2-bg)', '✅', 'Produtos com preço', `${comPreco.length}<small class="av-de"> / ${info.length}</small>`, `<div class="av-progresso"><i style="width:${pct}%"></i></div>`)}
          ${kpi('var(--ac-6)', 'var(--ac-6-bg)', '❗', 'Vendidos sem preço', anFmt(semPrecoVend.length), `<em class="av-delta ${semPrecoVend.length ? 'desce' : 'sobe'}">${semPrecoVend.length ? `${anFmt(semPrecoVend.reduce((t, i) => t + i.qtd, 0))} vendas afetadas` : 'tudo certo'}</em>`)}
          ${kpi('var(--ac-3)', 'var(--ac-3-bg)', '🏷️', 'Preço médio por frasco', comPreco.length ? moeda(media) : '—', `<small class="av-kpi-sub">${comPreco.length ? `de ${moeda(Math.min(...comPreco.map(i => i.preco)))} a ${moeda(Math.max(...comPreco.map(i => i.preco)))}` : 'cadastre os preços'}</small>`)}
          ${kpi('var(--ac-4)', 'var(--ac-4-bg)', '🛒', 'Valor vendido no período', moeda(vendasP.reduce((t, v) => t + (v.valor || 0), 0)), `<em class="av-delta neutro">${anFmt(vendasP.reduce((t, v) => t + v.frascos, 0))} frascos</em>`)}
        </div>` +
        `<section class="an-card av-card av-lista" id="precosLista" style="--c:var(--ac-3)">
          <div class="av-card-topo">
            <div><h3><span class="av-ico-titulo">🏷️</span> Preços por produto <span class="av-contador">${lista.length}</span></h3><p class="an-nota">Preço de 1 unidade (frasco/embalagem). É salvo automaticamente e recalcula as comissões das vendas sem valor ajustado. Use Tab para ir ao próximo.</p></div>
            <div class="av-acoes-lista">
              <div class="av-segmento">${[['todos', 'Todos', info.length], ['sem', 'Sem preço', info.length - comPreco.length], ['com', 'Com preço', comPreco.length]].map(([k, r, n]) => `<button type="button" data-preco-filtro="${k}" class="${comUI.precoFiltro === k ? 'ativo' : ''}">${r} <small>${n}</small></button>`).join('')}</div>
              ${linhas.length ? '<input type="search" class="av-busca field-input" placeholder="🔍 Buscar produto…" aria-label="Buscar produto" />' : ''}
            </div>
          </div>
          ${linhas.length ? `<div class="av-tabela-box"><table class="av-tabela"><thead><tr><th>Produto</th><th>Situação</th><th>Frascos no período</th><th class="av-num">Valor vendido</th><th>Preço unitário</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>
            <div class="av-sem-resultado" hidden>Nenhum produto encontrado.</div>` : '<div class="av-vazio">Nenhum produto neste filtro. 🎉</div>'}
        </section>`;
      avRestaurarListas(raiz);
    }

    function bindComissaoInterativa() {
      for (const id of ['anComissao', 'anPrecos']) {
        const raiz = document.getElementById(id);
        raiz.addEventListener('click', (e) => {
          const alvo = e.target.closest('[data-com-mes],[data-com-prod],[data-com-limpar],[data-com-tipo],[data-com-ir],[data-preco-filtro],[data-an-mais]');
          if (!alvo) return;
          const ds = alvo.dataset;
          if (ds.anMais !== undefined) {
            const card = alvo.closest('.av-lista');
            const aberto = card.classList.toggle('expandida');
            if (aberto) avExpandidas.add(card.id); else avExpandidas.delete(card.id);
            alvo.textContent = aberto ? 'Mostrar menos' : `Mostrar todos (${card.querySelectorAll('tbody tr').length})`;
            return;
          }
          if (ds.comIr) { mostrarAnaliseView(ds.comIr); return; }
          if (ds.comMes) comUI.mes = comUI.mes === ds.comMes ? null : ds.comMes;
          else if (ds.comProd !== undefined) { const v = comUI.produtosLista[Number(ds.comProd)]; comUI.produto = comUI.produto === v ? null : v; }
          else if (ds.comLimpar) { if (ds.comLimpar === 'todos') { comUI.mes = null; comUI.produto = null; } else comUI[ds.comLimpar] = null; }
          else if (ds.comTipo) comUI.tipo = ds.comTipo;
          else if (ds.precoFiltro) comUI.precoFiltro = ds.precoFiltro;
          const pagina = document.getElementById('analisePage'), y = pagina.scrollTop;
          renderComissao();
          pagina.scrollTop = y;
        });
        raiz.addEventListener('input', (e) => {
          if (!e.target.classList.contains('av-busca')) return;
          const card = e.target.closest('.av-lista');
          avBuscas[card.id] = e.target.value;
          avFiltrarLista(card, e.target.value);
        });
      }
    }

    function alterarComissao(el) {
      const tipo = el.dataset.com, k = el.dataset.k;
      if (!tipo || !comissao) return;
      let valor = el.value;
      if (tipo !== 'tipo') {
        valor = lerValor(el.value);
        if (Number.isNaN(valor)) { showToast('Valor inválido. Use, por exemplo, 450,00.'); return; }
      }
      if (tipo === 'preco' || tipo === 'recebido' || tipo === 'conferido') {
        const alvo = comissao[tipo === 'preco' ? 'precos' : tipo];
        if (valor === null) delete alvo[k]; else alvo[k] = valor;
      } else {
        const aj = { ...(comissao.ajustes[k] || {}) };
        if (valor === null || valor === '') delete aj[tipo]; else aj[tipo] = valor;
        if (Object.keys(aj).length) comissao.ajustes[k] = aj; else delete comissao.ajustes[k];
      }
      comissao.alteradoEm = new Date().toISOString(); // esta passa a ser a versão mais recente
      salvarComissao();
      if (window.SCHIBELGS_ITEM_SALVO) window.SCHIBELGS_ITEM_SALVO(true); /* "✓ Item salvo" */
      /* redesenha depois que o foco muda, para não atrapalhar o Tab */
      setTimeout(() => {
        const a = document.activeElement;
        const foco = a && a.dataset && a.dataset.com ? [a.dataset.com, a.dataset.k] : null;
        const pagina = document.getElementById('analisePage'), y = pagina.scrollTop;
        renderComissao();
        pagina.scrollTop = y;
        if (foco) [...document.querySelectorAll('[data-com]')].find(x => x.dataset.com === foco[0] && x.dataset.k === foco[1])?.focus({ preventScroll: true });
      }, 0);
    }

    function mostrarAnaliseView(view) {
      const telas = {
        analise: ['anViewAnalise', 'Análise de vendas'],
        comissoes: ['anViewComissoes', 'Minhas comissões'],
        precos: ['anViewPrecos', 'Lista de preços']
      };
      for (const [chave, [id]] of Object.entries(telas)) {
        document.getElementById(id).style.display = chave === view ? 'block' : 'none';
      }
      document.getElementById('anTituloPagina').textContent = telas[view]?.[1] || 'Análise de vendas';
      document.querySelectorAll('.an-aba').forEach(b => {
        const ativa = b.dataset.view === view;
        b.classList.toggle('ativa', ativa);
        b.setAttribute('aria-selected', ativa ? 'true' : 'false');
      });
      document.getElementById('analisePage').scrollTop = 0;
    }

    function bindAnalise() {
      bindAnaliseInterativa();
      bindComissaoInterativa();
      document.getElementById('anComissao').addEventListener('change', (e) => alterarComissao(e.target));
      document.getElementById('anPrecos').addEventListener('change', (e) => alterarComissao(e.target));
      const abrirFerramenta = async (view) => {
        await carregarComissao();
        renderAnalise();
        renderComissao();
        document.body.classList.add('ver-analise');
        mostrarAnaliseView(view);
      };
      document.getElementById('btnAnalise').addEventListener('click', () => abrirFerramenta('analise'));
      document.getElementById('btnComissoes').addEventListener('click', () => abrirFerramenta('comissoes'));
      document.getElementById('btnListaPrecos').addEventListener('click', () => abrirFerramenta('precos'));
      document.getElementById('anVoltar').addEventListener('click', () => document.body.classList.remove('ver-analise'));
      document.querySelectorAll('.an-aba').forEach(b => b.addEventListener('click', () => mostrarAnaliseView(b.dataset.view)));
      document.getElementById('anPeriodo').addEventListener('change', () => { renderAnalise(); renderComissao(); });
      document.getElementById('anImprimir').addEventListener('click', () => window.print());
    }

    async function init() {
      bindAnalise();
      carregarLogo();
      carregarTema();
      aplicarTemaCompleto();
      carregarDadosIniciais();
      bindGlobalEvents();
      updateFolderUI();
      renderSummaryStats();
      renderPatientList();
      renderDetailPane();

      const pinHash = localStorage.getItem(STORAGE_KEYS.PIN_HASH);
      if (pinHash) bloquearPainel();
      const timeout = parseInt(localStorage.getItem(STORAGE_KEYS.PIN_TIMEOUT), 10) || 0;
      if (timeout > 0) configurarInatividade(timeout);

      await tentarRestaurarPasta();
    }

    document.addEventListener('DOMContentLoaded', init);
  