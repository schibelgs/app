/* 13 — ZERAR RECEBIMENTOS E COMISSÃO (pedido do usuário, 10/12/2026: "apaga tudo e vamos começar do zero")
   Escopo confirmado pelo usuário: apaga relatórios de comissão, arquivos de faturados (.txt), espelhos (DANFE) e seus PDFs,
   prazos informados, espelhos pendentes, acertos de contas, histórico de auditoria, as NFs/parcelas dos pedidos e os
   "pedidos de faturados"/"do relatório de comissão" (que não existem como pedido no sistema).
   FICAM: pedidos, clientes, produtos, estoque, rascunhos e o relatório comercial do dashboard.
   Antes de apagar, baixa um backup completo (o mesmo da tela Backup). Só roda com confirmação. */
(function () {
  const ehSint = (p) => p.origem === 'faturados' || p.origem === 'comissao-relatorio';
  function contagem() {
    const notas = D.pedidos.filter(p => !ehSint(p)).reduce((s, p) => s + (p.notas || []).length, 0);
    return {
      relatorios: (D.relatorios || []).length, linhas: (D.comissoes || []).length,
      faturados: ((D.faturados && D.faturados.arquivos) || []).length, danfes: Object.keys(D.danfes || {}).length,
      prazos: Object.keys(D.condicoesNF || {}).length, ajustes: (D.ajustes || []).length,
      sinteticos: D.pedidos.filter(ehSint).length, notas, historico: ((D.auditoria && D.auditoria.log) || []).length
    };
  }
  async function zerar() {
    const c = contagem();
    const lista = `<ul style="margin:6px 0 0;padding-left:18px;line-height:1.6">
      <li>${c.relatorios} relatório(s) de comissão (${c.linhas} linhas)</li><li>${c.faturados} arquivo(s) de faturados (.txt)</li>
      <li>${c.danfes} espelho(s) de nota (DANFE) e os PDFs deles</li><li>${c.prazos} prazo(s) informado(s) e os espelhos pendentes</li>
      <li>${c.ajustes} acerto(s) de contas</li><li>${c.sinteticos} pedido(s) de faturados / do relatório de comissão</li>
      <li>${c.notas} NF(s) e parcelas dos pedidos</li><li>${c.historico} registro(s) do histórico das parcelas</li></ul>`;
    if (!await confirmar(`<b>Zerar recebimentos e comissão da Hipolabor?</b><br>Antes, o sistema baixa um backup completo. Serão apagados:${lista}<br><b>Ficam:</b> pedidos, clientes, produtos, estoque e o relatório comercial.`, 'Baixar backup e zerar', true)) return;
    await exportar(true); // backup completo antes de apagar (este nunca é substituído)
    if (!D.config.ultimoBackup || Date.now() - new Date(D.config.ultimoBackup).getTime() > 60000) return aviso('O backup não foi feito; nada foi apagado.', 6000);
    const pdfs = Object.keys(await ARQ.todos().catch(() => ({}))).filter(k => k.startsWith('danfe-'));
    for (const k of pdfs) { try { await ARQ.del(k); } catch (e) { console.warn(e); } }
    D.comissoes = []; D.relatorios = [];
    D.faturados = { linhas: [], arquivos: [] };
    D.danfes = {}; D.condicoesNF = {}; D.espelhosPendentes = {};
    D.ajustes = []; D.auditoria = { ult: {}, log: [] };
    D.pedidos = D.pedidos.filter(p => !ehSint(p));
    for (const p of D.pedidos) { p.notas = []; delete p.semPrevisao; }
    D.config.zeradoRecebimentosEm = new Date().toISOString();
    salvar();
    aviso('Recebimentos e comissão zerados ✓ O backup foi baixado antes.', 6000);
    location.hash = 'recebimentos'; render();
  }
  ACOES.zerarRecebimentos = zerar;
  window.HIPO_ZERAR = { contagem };

  const _vBackup = vBackup;
  vBackup = function () {
    const html = _vBackup();
    const card = `<div class="card pad" style="margin-top:16px"><h3>🧹 Recomeçar recebimentos e comissão</h3>
      <p class="mini" style="line-height:1.6">Apaga relatórios de comissão, faturados (.txt), espelhos, prazos informados, acertos de contas, NFs/parcelas e o histórico. <b>Pedidos, clientes, produtos e estoque ficam.</b> Baixa um backup completo antes.</p>
      <button class="btn perigo" data-a="zerarRecebimentos">🧹 Zerar recebimentos e comissão</button></div>`;
    const i = html.lastIndexOf('<div style="margin-top:16px"><button class="btn perigo peq" data-a="apagarTudo">');
    return i >= 0 ? html.slice(0, i) + card + html.slice(i) : html + card;
  };
  if (/^#backup/.test(location.hash)) { try { render(); } catch (e) { console.warn(e); } } // a tela já tinha sido desenhada antes deste arquivo
})();
