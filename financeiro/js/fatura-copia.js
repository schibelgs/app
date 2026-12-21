/* =====================================================================
   SCHIBELGS · FINANCEIRO · fatura-copia.js (12/12/2026)
   Guarda uma CÓPIA do PDF de cada fatura de cartão importada e abre essa
   cópia dentro do sistema (botão "Abrir fatura" em Cartões e em Despesas).

   - A cópia fica neste navegador e, com a pasta do OneDrive ligada, em
     financeiro/faturas-cartao/. Usa a mesma base das notas (nota-copia.js).
   - O registro da fatura guarda só a lista de nomes: pdfs [{ nome, arquivo, tamanho, em }].
   - O PDF é guardado como o banco mandou: se tem senha, continua com senha.
     Para mostrar na tela, usa a senha já lembrada neste navegador ou pede.
     A senha nunca vai para a pasta, para o backup nem para o histórico.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const F = OL.fin;
  const pdfs = (f) => (f && f.registro && f.registro.pdfs) || [];
  const importadoEm = (l, ref) => l.importado && l.importado.arquivo && l.importado.fatura === ref;
  const falta = (f) => !pdfs(f).length && f.itens.some((l) => importadoEm(l, f.ref));
  const ehSenha = (e) => !!e && (e.name === 'PasswordException' || /password/i.test(e.message || ''));

  function botoes(f) {
    const P = pdfs(f);
    if (P.length) return P.map((p, i) => `<button class="btn btn-o btn-sm" data-pdffat="${f.ref}|${i}" title="${esc(p.arquivo)}">📄 Abrir fatura${P.length > 1 ? ` (${i + 1})` : ''}</button>`).join('');
    return falta(f) ? '<button class="btn btn-o btn-sm" data-pdfguardar title="Esta fatura foi importada antes de o sistema guardar cópias: escolha o PDF dela">📄 Guardar PDF da fatura</button>' : '';
  }

  /* ---------- guardar ---------- */
  async function guardar(ref, cartao, arquivo, bytes) {
    const c = await OL.notaCopia.guardarArquivo('fatura', `${ref} - ${cartao} - ${String(arquivo || 'fatura').replace(/\.pdf$/i, '')}`, bytes, arquivo);
    return { ...c, arquivo: arquivo || '' };
  }
  /** anota a cópia na fatura (quem chama grava o banco). Devolve false se já estava lá. */
  function anotar(cid, ref, copia) {
    const r = OL.cartoes.registroFatura(cid, ref);
    if ((r.pdfs || []).some((p) => p.nome === copia.nome)) return false;
    r.pdfs = (r.pdfs || []).filter((p) => p.arquivo !== copia.arquivo).concat(copia);
    (r.historico = r.historico || []).push({ em: OL.agoraISO(), acao: 'cópia do PDF guardada', detalhe: copia.arquivo });
    return true;
  }
  /** fatura que JÁ está lançada: guarda só o PDF, sem mexer em nenhuma compra.
      Devolve { ok, txt } e só aceita quando o vencimento e o cartão do PDF são os da fatura lançada. */
  async function completar(mod) {
    const ref = mod.vencimento.slice(0, 7), I = OL.importarFatura;
    const L = DB.lancamentos.filter((l) => F.ativo(l) && l.cartaoId && importadoEm(l, ref));
    const mesmo = L.find((l) => l.importado.arquivo === mod.arquivo);
    const c = mesmo ? F.cartaoPorId(mesmo.cartaoId) : I.cartaoProvavel(DB.cartoes.filter((x) => !x.excluido), mod);
    const meus = c ? L.filter((l) => l.cartaoId === c.id) : [];
    if (!meus.length) return { ok: false, txt: `a fatura de ${OL.mesNome(ref)} ainda não foi importada (use "Importar fatura")` };
    const conf = I.conflito(c, mod); if (conf) return { ok: false, txt: conf };
    const onde = `${c.nome}, ${OL.mesNome(ref)}`, nomes = [...new Set(meus.map((l) => l.importado.arquivo))];
    const arquivo = nomes.includes(mod.arquivo) || nomes.length > 1 ? mod.arquivo : nomes[0]; // PDF renomeado: vale o nome usado na importação
    if (!(anotar(c.id, ref, await guardar(ref, c.nome, arquivo, mod.bytes)))) return { ok: false, ja: true, txt: `${onde}: a cópia já estava guardada` };
    OL.db.auditar('copia_fatura_guardada', `${onde} · ${mod.arquivo}`);
    await OL.db.salvar('faturas', 'auditoria');
    return { ok: true, txt: onde };
  }

  /* ---------- senha ---------- */
  function pedirSenha(arquivo, errou) {
    return new Promise((res) => {
      let r = null;
      const d = OL.modal(`<div class="m-h"><h3>🔑 Este PDF tem senha</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
        <div class="m-b"><p class="small muted">${esc(arquivo)}</p>${errou ? '<div class="alert a-err mt-s">Senha incorreta. Tente de novo.</div>' : ''}
          <div class="field mt-s"><label for="fcSenha">Senha do PDF</label><input id="fcSenha" type="password" autocomplete="off" data-livre="1"></div>
          <label class="row mt-s small" style="gap:6px"><input type="checkbox" id="fcLembrar" checked> Lembrar a senha neste computador</label></div>
        <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="fcOk">Abrir</button></div>`, { largura: 's', empilhar: true, aoFechar: () => res(r) });
      const ok = () => { const v = $('#fcSenha', d).value; if (!v) return $('#fcSenha', d).focus(); r = { senha: v, lembrar: $('#fcLembrar', d).checked }; d.close(); };
      $('#fcOk', d).onclick = ok;
      $('#fcSenha', d).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      setTimeout(() => $('#fcSenha', d) && $('#fcSenha', d).focus(), 30);
    });
  }
  /** senha que abre o PDF ('' se não tem). Devolve null se a pessoa cancelar. */
  async function senhaDe(arquivo, bytes) {
    const arq = { name: arquivo, arrayBuffer: async () => bytes.slice(0) };
    for (let dig = null, n = 0; ; n++) {
      try {
        const r = await OL.boletos.acharSenha(arq, dig ? dig.senha : '');
        if (dig && dig.lembrar && r.de === 'digitada') OL.boletos.guardarSenha(arquivo, r.senha);
        return r.senha;
      } catch (e) { if (!ehSenha(e)) throw e; }
      dig = await pedirSenha(arquivo, n > 0);
      if (!dig) return null;
    }
  }

  /* ---------- abrir ---------- */
  async function abrir(cid, ref, i) {
    const p = pdfs(F.fatura(cid, ref))[i || 0], c = F.cartaoPorId(cid); if (!p) return;
    try {
      const b = await OL.notaCopia.ler('fatura', p.nome);
      if (!b) return toast('Não achei a cópia desta fatura neste computador. Ligue a pasta do OneDrive (botão no topo) e tente de novo.', 'erro', 8000);
      const senha = await senhaDe(p.arquivo, b); if (senha === null) return;
      return await OL.notaCopia.mostrar({ titulo: `Fatura de ${OL.mesNome(ref)} · ${c.nome}`, nome: p.nome, bytes: b, senha });
    } catch (e) { console.error(e); toast('Não consegui abrir a fatura: ' + OL.importarNota.motivo(e), 'erro', 8000); }
  }

  /* ---------- acompanhar "Desfazer importação" e "Mover para outro cartão" ---------- */
  function desligar(cid, arquivo) {
    for (const r of DB.faturas) if (r.cartaoId === cid && !r.excluido && (r.pdfs || []).some((p) => p.arquivo === arquivo)) {
      r.pdfs = r.pdfs.filter((p) => p.arquivo !== arquivo);
      (r.historico = r.historico || []).push({ em: OL.agoraISO(), acao: 'cópia do PDF retirada', detalhe: `importação desfeita: ${arquivo}` });
    }
  }
  /** se todas as compras de um PDF saíram deste cartão, a cópia dele vai junto */
  function mover(de, para, ref, ids) {
    const r = DB.faturas.find((x) => x.cartaoId === de && x.ref === ref && !x.excluido); if (!r || !(r.pdfs || []).length) return;
    const tem = (p, f) => DB.lancamentos.some((l) => F.ativo(l) && importadoEm(l, ref) && l.importado.arquivo === p.arquivo && f(l));
    for (const p of r.pdfs.slice()) if (tem(p, (l) => ids.has(l.id)) && !tem(p, (l) => l.cartaoId === de)) {
      r.pdfs = r.pdfs.filter((x) => x !== p);
      (r.historico = r.historico || []).push({ em: OL.agoraISO(), acao: 'cópia do PDF movida', detalhe: `${p.arquivo} para ${F.cartaoPorId(para).nome}` });
      anotar(para, ref, p);
    }
  }

  OL.faturaCopia = { pdfs, falta, botoes, guardar, anotar, completar, senhaDe, abrir, desligar, mover };
})(window.OL);
