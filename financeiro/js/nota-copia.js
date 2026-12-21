/* =====================================================================
   SCHIBELGS · FINANCEIRO · nota-copia.js (12/12/2026)
   Guarda uma CÓPIA do PDF de cada nota de comissão importada e abre essa
   cópia dentro do sistema (botão "Abrir nota" na aba Receitas).
   As faturas do cartão usam esta mesma base (ver fatura-copia.js).

   Onde fica a cópia:
   - neste navegador (banco local, chave "nota_pdf:<nome>");
   - e, com a pasta do OneDrive ligada, em financeiro/notas-fiscais/<nome>.pdf.
   O lançamento guarda só o nome do arquivo (nota.copia). O PDF não entra no
   backup .json. Nada é apagado nem sobrescrito, e nada vai para fora.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $ } = OL;
  const TIPOS = { nota: { sub: 'notas-fiscais', ch: 'nota_pdf:' }, fatura: { sub: 'faturas-cartao', ch: 'fatura_pdf:' },
    boleto: { sub: 'boletos', ch: 'boleto_pdf:' }, planilha: { sub: 'planilhas', ch: 'planilha:' } };
  const CH = (tipo, nome) => TIPOS[tipo].ch + nome;
  const ehPdf = (b) => !!b && b.byteLength > 100 && new TextDecoder('latin1').decode(new Uint8Array(b, 0, Math.min(1024, b.byteLength))).includes('%PDF');
  const inteiro = (tipo, b) => (tipo === 'planilha' ? !!b && b.byteLength > 0 : ehPdf(b));
  const iguais = (a, b) => { if (a.byteLength !== b.byteLength) return false; const x = new Uint8Array(a), y = new Uint8Array(b); return x.every((v, i) => v === y[i]); };

  /** guarda o PDF neste navegador e devolve o que fica anotado no lançamento */
  async function guardarArquivo(tipo, base, bytes, arquivo, ext = 'pdf') {
    if (!inteiro(tipo, bytes)) throw new Error(`não consegui guardar a cópia de ${arquivo || 'um PDF'}`);
    base = base.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
    let nome = `${base}.${ext}`;
    for (let k = 2; ; k++) { // outro PDF com o mesmo nome: não sobrescreve, ganha um número
      const ja = (await OL.db.sistemaGet(CH(tipo, nome))) || (await lerDaPasta(tipo, nome));
      if (!inteiro(tipo, ja) || iguais(ja, bytes)) break;
      nome = `${base} (${k}).${ext}`;
    }
    await OL.db.sistemaSet(CH(tipo, nome), bytes);
    return { nome, tamanho: bytes.byteLength, em: OL.agoraISO() };
  }
  const guardar = (n, quem, bytes) => guardarArquivo('nota', `${n.emissao} - ${quem} - NOTA ${n.numero}`, bytes, n.arquivo);

  /* ---------- pasta do OneDrive ---------- */
  const naPasta = new Set(); // já conferidas nesta sessão
  async function lerDaPasta(tipo, nome) {
    const dir = OL.io.pasta(); if (!dir) return null;
    try { return await (await (await (await dir.getDirectoryHandle(TIPOS[tipo].sub)).getFileHandle(nome)).getFile()).arrayBuffer(); }
    catch (e) { if (e.name !== 'NotFoundError') console.warn(nome, e); return null; }
  }
  let enviando = false;
  /** grava na pasta as cópias que ainda não estão lá (chamado quando a pasta conecta e a cada gravação) */
  async function enviarParaPasta() {
    const dir = OL.io.pasta(); if (!dir || enviando) return;
    enviando = true;
    try {
      for (const { tipo, c: { nome } } of OL.docs.todos()) {
        if (naPasta.has(CH(tipo, nome))) continue;
        if (!inteiro(tipo, await lerDaPasta(tipo, nome))) {
          const b = await OL.db.sistemaGet(CH(tipo, nome)); if (!b) continue; // está no outro computador
          const w = await (await (await dir.getDirectoryHandle(TIPOS[tipo].sub, { create: true })).getFileHandle(nome, { create: true })).createWritable();
          await w.write(b); await w.close();
        }
        naPasta.add(CH(tipo, nome));
      }
    } catch (e) { console.error(e); toast('⚠️ Não consegui gravar a cópia do PDF na pasta. Ela continua guardada neste navegador.', 'aviso', 6000); }
    finally { enviando = false; }
  }

  /** quieto: não pede permissão da pasta (usado no backup) */
  async function ler(tipo, nome, quieto) {
    let b = await OL.db.sistemaGet(CH(tipo, nome));
    if (inteiro(tipo, b)) return b;
    if (!OL.io.pasta() && !quieto) await OL.io.conectar(true);
    b = await lerDaPasta(tipo, nome);
    if (!inteiro(tipo, b)) return null;
    await OL.db.sistemaSet(CH(tipo, nome), b);
    return b;
  }

  const porNoNavegador = (tipo, nome, b) => OL.db.sistemaSet(CH(tipo, nome), b);

  /* ---------- abrir dentro do sistema ---------- */
  async function abrir(l, empilhar) {
    const c = l.nota && l.nota.copia; if (!c) return anexar(l);
    let b = null;
    try { b = await ler('nota', c.nome); } catch (e) { console.error(e); }
    if (!b) return toast('Não achei a cópia desta nota neste computador. Ligue a pasta do OneDrive (botão no topo) e tente de novo.', 'erro', 8000);
    return mostrar({ titulo: `Nota ${l.nota.numero} · ${l.descricao}`, nome: c.nome, bytes: b, empilhar });
  }
  /** janela com as folhas do PDF. senha: só para desenhar aqui; o arquivo guardado continua como o banco mandou */
  async function mostrar({ titulo, nome, bytes: b, senha, empilhar }) { // empilhar: abre por cima, sem fechar a janela que já está aberta
    const url = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
    const d = OL.modal(`<div class="m-h"><h3>${esc(titulo)}</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b nota-ver" id="ntFolhas" tabindex="0" aria-label="Documento"><p class="muted" role="status">Abrindo…</p></div>
      <div class="m-f nota-pe">${senha ? '<span class="small muted nota-dica">Em outra aba ou baixado, o arquivo pede a senha do banco.</span>' : ''}<a class="btn btn-o" id="ntAba" target="_blank" rel="noopener">Abrir em outra aba / imprimir</a><button class="btn btn-o" id="ntBaixar">Baixar</button><button class="btn btn-p" data-fechar>Fechar</button></div>`,
      { largura: 'g', empilhar: !!empilhar, aoFechar: () => setTimeout(() => URL.revokeObjectURL(url), 60000) });
    $('#ntAba', d).href = url;
    $('#ntBaixar', d).onclick = () => OL.baixar(nome, new Blob([b], { type: 'application/pdf' }));
    const cx = $('#ntFolhas', d);
    try {
      await OL.importarFatura.carregarPdfJs();
      const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(b.slice(0)), password: senha || undefined, isEvalSupported: false, verbosity: 0 }).promise;
      const folhas = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const pg = await doc.getPage(p), larg = Math.max(1000, Math.min(1100, cx.clientWidth) * (window.devicePixelRatio || 1));
        const vp = pg.getViewport({ scale: larg / pg.getViewport({ scale: 1 }).width }), k = document.createElement('canvas');
        k.width = vp.width; k.height = vp.height; k.setAttribute('role', 'img'); k.setAttribute('aria-label', `Página ${p} de ${doc.numPages}`);
        await pg.render({ canvasContext: k.getContext('2d'), viewport: vp }).promise;
        folhas.push(k);
      }
      cx.replaceChildren(...folhas);
      doc.destroy();
    } catch (e) { console.error(e); cx.innerHTML = '<div class="alert a-err">Não consegui mostrar o PDF aqui. Use "Abrir em outra aba" ou "Baixar".</div>'; }
  }

  /* ---------- notas importadas antes de existir a cópia ---------- */
  /** anota a cópia no lançamento (quem chama grava o banco) */
  async function ligar(l, n, bytes) {
    l.nota.copia = await guardar({ ...l.nota, arquivo: n.arquivo }, OL.importarNota.nomeCurto(l.nota.tomador), bytes);
    OL.lanc.hist(l, 'cópia da nota guardada', n.arquivo);
    OL.db.auditar('copia_nota_guardada', `${l.descricao} · nota ${l.nota.numero} · ${n.arquivo}`);
  }
  async function anexar(l) {
    const [arq] = await OL.escolherArquivos('application/pdf,.pdf'); if (!arq) return;
    try {
      const n = { ...OL.importarNota.interpretar(await OL.importarNota.itensDoPdf(arq)), arquivo: arq.name };
      if (!OL.importarNota.mesmaNota(l.nota, n)) return toast(`Este PDF é da nota ${n.numero}, de ${OL.fmtD(n.emissao)}. O lançamento é da nota ${l.nota.numero}, de ${OL.fmtD(l.nota.emissao)}. Nada foi guardado.`, 'erro', 9000);
      await ligar(l, n, await arq.arrayBuffer());
      await OL.db.salvar('lancamentos', 'auditoria');
      toast('✓ Cópia da nota guardada.'); OL.app.render();
    } catch (e) { console.error(e); toast('Não consegui guardar a cópia: ' + OL.importarNota.motivo(e), 'erro', 8000); }
  }

  OL.notaCopia = { guardar, guardarArquivo, porNoNavegador, ler, mostrar, ligar, abrir, enviarParaPasta };
})(window.OL);
