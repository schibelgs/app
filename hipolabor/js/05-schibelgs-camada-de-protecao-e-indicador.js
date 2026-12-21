
/* =====================================================================
   SCHIBELGS · camada de proteção e indicadores (fase 1 · 05/12/2026)
   - Publica o resumo de comissão "schibelgs_ind_<sistema>" para a capa,
     usando as MESMAS funções de cálculo do sistema (mapaCiclos,
     todasParcelas, cicloDe). Nenhuma regra de comissão foi alterada.
   - Avisa e bloqueia quando o mesmo sistema está aberto em outra aba.
   - Restauração de backup baixa antes uma cópia dos dados atuais.
   ===================================================================== */
(() => {
  const SIS = 'hipolabor', NOME = 'Hipolabor', APP_BK = 'hipolabor-v2-backup';
  const CHAVE_IND = 'schibelgs_ind_' + SIS;
  const mesMais = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };

  /* ---------- comissão por mês de RECEBIMENTO ---------- */
  function resumoMes(M, P, mes) {
    const h = hoje();
    const r = { mes, total: 0, relatorio: 0, pagoCliente: 0, estimado: 0, aVencer: 0, atraso: 0, ajuste: 0, ciclos: [] };
    for (const x of M.values()) {
      if (!x.pag || x.pag.slice(0, 7) !== mes) continue;
      r.total += x.estimado;
      r.ciclos.push({ id: x.id, inicio: x.ini, fim: x.fim, pagamento: x.pag, pagamentoNoMes: !!x.pagMes, situacao: x.situacao, valor: x.estimado, comRelatorio: !!x.temRel });
      r.ajuste += x.aj || 0; // acerto de contas (débito/crédito) do ciclo
      if (x.temRel) { r.relatorio += x.rel; continue; }
      const contaPrevisto = x.situacao === 'Em andamento' || x.situacao === 'Futuro';
      for (const { pa, com } of P) {
        if (!pagaConfirmada(pa) && pa.presumida && pa.cicloEst) { if (pa.cicloEst === x.id) r.estimado += com; continue; } // pagamento presumido: só projeção
        if (pagaConfirmada(pa)) {
          if (cicloDe(pa.pagoEm) !== x.id) continue;
          if (pa.fonte === 'vencimento' || pa.fonte === 'compensação') r.estimado += com;
          else if (pa.fonte === 'relatório') r.relatorio += com;
          else r.pagoCliente += com;
        } else if (contaPrevisto) {
          const v = pa.adiado || (pa.vencimento < h ? h : diaUtilVenc(pa.vencimento));
          if (cicloDe(v) !== x.id) continue;
          if (pa.adiado || pa.vencimento < h) r.atraso += com; else r.aVencer += com;
        }
      }
    }
    for (const k of ['total', 'relatorio', 'pagoCliente', 'estimado', 'aVencer', 'atraso', 'ajuste']) r[k] = r2(r[k]);
    const partes = r2(r.relatorio + r.pagoCliente + r.estimado + r.aVencer + r.atraso + r.ajuste);
    r.conferido = Math.abs(partes - r.total) <= 0.05;
    return r;
  }

  /* meses de pagamento do atual até o último ciclo com valor (máx. 12) — usado no dashboard da capa (06/12/2026) */
  function proximosMeses(M, P, atual) {
    let ult = atual;
    for (const x of M.values()) if (x.pag && x.pag.slice(0, 7) > ult && x.estimado > 0) ult = x.pag.slice(0, 7);
    const out = [];
    for (let m = atual; out.length < 12 && (m <= ult || out.length < 2); m = mesMais(m, 1)) { const r = resumoMes(M, P, m); r.ciclos = r.ciclos.map(c => ({ inicio: c.inicio, fim: c.fim, pagamento: c.pagamento, pagamentoNoMes: c.pagamentoNoMes, situacao: c.situacao })); out.push(r); }
    return out;
  }

  function publicarIndicadores() {
    try {
      if (typeof dadosAntigos !== 'undefined' && dadosAntigos) return;
      const h = hoje(), M = mapaCiclos(), P = todasParcelas();
      const atual = h.slice(0, 7);
      const ind = {
        formato: 'schibelgs-indicadores', versao: 1, representada: SIS, nome: NOME,
        geradoEm: new Date().toISOString(), moeda: 'BRL', regra: 'Liquidações de 27 a 26 do mês; comissão paga no dia 10 do mês seguinte',
        comissao: { esteMes: resumoMes(M, P, atual), proximoMes: resumoMes(M, P, mesMais(atual, 1)), meses: proximosMeses(M, P, atual) },
        alertas: {
          pedidosAtivos: D.pedidos.filter(p => !p.cancelado).length,
          parcelasAtraso: P.filter(x => sitFin(x.pa) === 'atraso').length
        },
        ultimoBackup: D.config.ultimoBackup || null
      };
      localStorage.setItem(CHAVE_IND, JSON.stringify(ind));
    } catch (e) { console.warn('Indicadores Schibelgs não publicados:', e); }
  }
  const _salvarAnterior = salvar;
  salvar = function () { const ok = _salvarAnterior.apply(this, arguments); publicarIndicadores(); return ok; };
  window.addEventListener('pageshow', (e) => { if (e.persisted) publicarIndicadores(); });
  publicarIndicadores();
  window.schibelgsPublicarIndicadores = publicarIndicadores;

  /* ---------- restauração com cópia automática ---------- */
  importarBackup = async function () {
    const [f] = await escolherArquivo('.json'); if (!f) return;
    let obj; try { obj = JSON.parse(await f.text()); } catch { return aviso('Arquivo inválido.'); }
    if (obj?.app !== APP_BK || !obj.dados) return aviso(`Este arquivo não é um backup do sistema ${NOME}.`, 5000);
    const fmt = (iso) => iso ? new Date(iso).toLocaleString('pt-BR') : '—';
    const n = (o, k) => (o && Array.isArray(o[k])) ? o[k].length : 0;
    const temDados = D.pedidos.length || D.clientes.length;
    const dataAtual = D.config.alteradoEm || D.config.ultimoBackup || null;
    const maisAntigo = obj.exportadoEm && dataAtual && obj.exportadoEm < dataAtual;
    const msg = `<div style="margin-bottom:10px">Restaurar <b>${esc(f.name)}</b>? Tudo o que está neste navegador será substituído.</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr><th style="text-align:left;padding:4px 6px"></th><th style="text-align:right;padding:4px 6px">Agora</th><th style="text-align:right;padding:4px 6px">Backup</th></tr></thead><tbody>
      <tr><td style="padding:4px 6px">Pedidos</td><td style="text-align:right;padding:4px 6px">${D.pedidos.length}</td><td style="text-align:right;padding:4px 6px">${n(obj.dados, 'pedidos')}</td></tr>
      <tr><td style="padding:4px 6px">Clientes</td><td style="text-align:right;padding:4px 6px">${D.clientes.length}</td><td style="text-align:right;padding:4px 6px">${n(obj.dados, 'clientes')}</td></tr>
      <tr><td style="padding:4px 6px">Última alteração / backup</td><td style="text-align:right;padding:4px 6px">${fmt(dataAtual)}</td><td style="text-align:right;padding:4px 6px">${fmt(obj.exportadoEm)}</td></tr></tbody></table>
      ${maisAntigo ? '<div class="aviso amarelo" style="margin-top:10px">⚠️ Este backup é <b>mais antigo</b> que os dados atuais. O que foi feito depois dele será perdido.</div>' : ''}
      ${temDados ? '<div class="mini" style="margin-top:10px">Antes de restaurar, o sistema baixa uma cópia dos dados atuais (arquivo "antes-de-restaurar").</div>' : ''}`;
    if (!await confirmar(msg, temDados ? 'Baixar cópia e restaurar' : 'Restaurar', true)) return;
    if (temDados) {
      carregando(true, 'Guardando cópia dos dados atuais…');
      try {
        const atual = await montarBackup();
        const agora = new Date(); const hh = String(agora.getHours()).padStart(2, '0') + String(agora.getMinutes()).padStart(2, '0');
        baixar(`${SIS}-antes-de-restaurar-${hoje()}-${hh}.json`, new Blob([JSON.stringify(atual)], { type: 'application/json' }));
      } catch (e) { carregando(false); console.error(e); return aviso('Não consegui gerar a cópia dos dados atuais. Restauração cancelada.', 7000); }
    }
    carregando(true, 'Restaurando…');
    let falhas = 0;
    try {
      D = Object.assign(novoDados(), obj.dados, { config: Object.assign(novoDados().config, obj.dados.config || {}) });
      if (obj.produtos) PROD = obj.produtos;
      REL = obj.relcom || null; salvarRel(); invalidarBI();
      if (Object.keys(obj.pdfs || {}).length) await ARQ.limpar().catch(() => {}); // arquivo sem PDFs: os atuais ficam
      for (const [k, u] of Object.entries(obj.pdfs || {})) await ARQ.put(k, dataURLParaBlob(u)).catch(() => { falhas++; });
      if (window.HIPO_ESTOQUE && obj.estoque) await HIPO_ESTOQUE.receber(obj.estoque).catch(e => console.error(e)); // estoque: junta, não apaga histórico
      dadosAntigos = null;
      salvar(); salvarProdutos();
      aviso(falhas ? `Backup restaurado, mas ${falhas} PDF(s) não foram gravados.` : 'Backup restaurado ✓', falhas ? 7000 : 3000);
    } finally { carregando(false); location.hash = 'painel'; render(); }
  };
})();

/* =====================================================================
   SCHIBELGS · trava de aba (fase 1 · 05/12/2026)
   O mesmo sistema aberto em duas abas faz a última a salvar apagar o
   trabalho da outra. Esta trava deixa só uma aba ativa por sistema.
   ===================================================================== */
(() => {
  const SIS = 'hipolabor', NOME = 'Hipolabor';
  const CHAVE = 'schibelgs_aba_' + SIS;
  const EU = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const VIVA_MS = 12000, PULSO_MS = 4000;
  let bloqueada = false, painel = null;
  const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } };
  const marcar = () => { try { localStorage.setItem(CHAVE, JSON.stringify({ id: EU, ts: Date.now() })); } catch {} };
  const outraViva = () => { const t = ler(); return t && t.id !== EU && Date.now() - t.ts < VIVA_MS; };

  function mostrar(titulo, texto, rotuloBotao) {
    bloqueada = true;
    if (painel) painel.remove();
    painel = document.createElement('div');
    painel.setAttribute('role', 'alertdialog');
    painel.setAttribute('aria-modal', 'true');
    painel.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(10,47,102,.55);display:flex;align-items:center;justify-content:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif';
    painel.innerHTML = `<div style="background:#fff;color:#13233A;max-width:440px;width:100%;border-radius:18px;padding:22px 22px 18px;box-shadow:0 24px 60px rgba(10,47,102,.35)">
      <div data-t="titulo" style="font-size:18px;font-weight:700;margin-bottom:8px"></div>
      <div data-t="texto" style="font-size:14px;line-height:1.55;color:#40506A"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">
        <button type="button" data-t="assumir" style="border:1px solid #E4EAF0;background:#fff;color:#13233A;border-radius:12px;padding:9px 14px;font:600 13.5px inherit;cursor:pointer"></button>
      </div></div>`;
    painel.querySelector('[data-t="titulo"]').textContent = titulo;
    painel.querySelector('[data-t="texto"]').textContent = texto;
    const b = painel.querySelector('[data-t="assumir"]');
    b.textContent = rotuloBotao;
    b.addEventListener('click', () => { marcar(); location.reload(); });
    document.body.appendChild(painel);
  }

  function verificar() {
    if (outraViva()) {
      mostrar(`${NOME} já está aberto`, 'Este sistema está aberto em outra aba ou janela deste navegador. Use aquela aba para não perder alterações. Se ela foi fechada ou travou, você pode usar esta.', 'Usar esta aba');
      return;
    }
    marcar();
  }

  function iniciar() {
    verificar();
    setInterval(() => { if (!bloqueada) marcar(); }, PULSO_MS);
    window.addEventListener('storage', (e) => {
      if (e.key !== CHAVE || bloqueada) return;
      const t = ler();
      if (t && t.id !== EU) mostrar(`${NOME} foi aberto em outra aba`, 'Para proteger seus dados, esta aba foi pausada. Continue na outra aba, ou clique abaixo para voltar a usar esta (os dados serão recarregados).', 'Usar esta aba');
    });
    window.addEventListener('pagehide', () => { const t = ler(); if (t && t.id === EU) { try { localStorage.removeItem(CHAVE); } catch {} } });
    window.addEventListener('pageshow', (e) => { if (e.persisted && !bloqueada) verificar(); });
  }
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
  window.schibelgsAbaBloqueada = () => bloqueada;
})();

