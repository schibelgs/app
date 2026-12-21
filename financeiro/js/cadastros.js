/* =====================================================================
   SCHIBELGS – FINANCEIRO · cadastros.js  (sistema simples, 11/12/2026)
   Categorias de despesa e de receita: lista simples (sem subcategorias).
   Renomear vale para todos os lançamentos; desativar só tira das opções.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;

  const usos = (id) => DB.lancamentos.filter((l) => F.ativo(l) && l.categoriaId === id).length;
  function form(tipo, id) {
    const c = id ? DB.categorias.find((x) => x.id === id) : {};
    const d = OL.modal(`<div class="m-h"><h3>${id ? 'Renomear' : 'Nova'} categoria de ${tipo === 'receita' ? 'receita' : 'despesa'}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b"><div class="field"><label for="catNome">Nome *</label><input id="catNome" maxlength="60" value="${esc(c.nome || '')}"></div>
        ${id ? `<p class="small muted mt-s">Vale para os ${usos(id)} lançamento(s) desta categoria.</p>` : ''}</div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="catOk">Salvar</button></div>`, { largura: 's' });
    setTimeout(() => $('#catNome', d).focus(), 40);
    $('#catOk', d).onclick = async () => {
      const nome = $('#catNome', d).value.trim();
      if (!nome) return toast('Informe o nome.', 'erro');
      if (DB.categorias.some((x) => F.ativo(x) && x.tipo === tipo && x.id !== id && OL.norm(x.nome) === OL.norm(nome))) return toast('Já existe uma categoria com esse nome.', 'erro');
      if (id) { const antes = { ...c }; c.nome = nome; (c.historico = c.historico || []).push({ em: OL.agoraISO(), acao: 'renomeada', detalhe: `${antes.nome} → ${nome}` }); OL.db.auditar('categoria_renomeada', `${antes.nome} → ${nome}`, antes); }
      else { const ordem = Math.max(0, ...DB.categorias.filter((x) => x.tipo === tipo).map((x) => x.ordem || 0)) + 1; DB.categorias.push({ id: OL.uid('cat'), nome, tipo, ordem, ativo: true, criadoEm: OL.agoraISO() }); OL.db.auditar('categoria_criada', `${tipo} · ${nome}`); }
      await OL.db.salvar('categorias', 'auditoria'); d.close(); toast('✓ Categoria salva.'); OL.app.render();
    };
  }
  async function alternar(id) {
    const c = DB.categorias.find((x) => x.id === id); if (!c) return;
    const antes = { ...c }; c.ativo = c.ativo === false;
    OL.db.auditar(c.ativo ? 'categoria_reativada' : 'categoria_desativada', c.nome, antes);
    await OL.db.salvar('categorias', 'auditoria'); OL.app.render();
  }
  function tabela(tipo) {
    const L = OL.lanc.categoriasDe(tipo);
    return L.length ? `<table><thead><tr><th>Categoria</th><th class="num">Lançamentos</th><th></th></tr></thead><tbody>${L.map((c) => `<tr class="${c.ativo === false ? 'cancelado' : ''}">
      <td data-r="Categoria">${esc(c.nome)}${c.ativo === false ? ' <small class="muted">(desativada)</small>' : ''}</td><td class="num" data-r="Lançamentos">${usos(c.id)}</td>
      <td class="acoes"><button class="btn btn-o btn-sm" data-ren="${tipo}|${c.id}">Renomear</button> <button class="btn btn-o btn-sm" data-alt="${c.id}">${c.ativo === false ? 'Reativar' : 'Desativar'}</button></td></tr>`).join('')}</tbody></table>` : OL.vazio('🏷️', 'Nenhuma categoria.');
  }
  function render() { $('#catDesp').innerHTML = tabela('despesa'); $('#catRec').innerHTML = tabela('receita'); }
  function init() {
    $('#catNovaDesp').onclick = () => form('despesa');
    $('#catNovaRec').onclick = () => form('receita');
    $('#p-cadastros').addEventListener('click', (e) => {
      const r = e.target.closest('[data-ren]'); if (r) { const [t, id] = r.dataset.ren.split('|'); return form(t, id); }
      const a = e.target.closest('[data-alt]'); if (a) alternar(a.dataset.alt);
    });
  }
  OL.cadastros = { init, render };
})(window.OL);
