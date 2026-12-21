/* =====================================================================
   SCHIBELGS · FINANCEIRO · importar-nota.js (12/12/2026)
   Importa a NOTA FISCAL DE COMISSÃO (NFS-e em PDF) na aba Receitas.

   Tudo acontece NESTE computador: o PDF é lido pela pdf.js guardada em
   financeiro/bibliotecas. Nada é enviado para fora.

   Regra pedida pelo usuário em 12/12/2026: a nota entra como receita no
   MÊS DA EMISSÃO dela (a data do lançamento é a data da emissão).
   - Valor lançado: o VALOR LÍQUIDO da nota.
   - A conta é escolhida na tela (não há conta presumida), e o DIA EM QUE ENTROU NA CONTA é informado
     em cada nota (14/12/2026, confirmado): o mês segue a emissão; o saldo da conta segue esse dia.
   - A mesma nota (chave de acesso) nunca entra duas vezes; receita da mesma
     empresa, com o mesmo valor e no mesmo mês, aparece como "parece já lançada"
     e vem desmarcada.
   Modelos lidos: NFS-e da Prefeitura de Vitória da Conquista e DANFSe v2.0
   (portal nacional, nos dois desenhos). A leitura usa a posição do texto:
   o valor é o que está logo abaixo do título do campo.
   ===================================================================== */
(function (OL) {
  'use strict';
  const { DB, esc, toast, $, $$ } = OL;
  const F = OL.fin;
  const CNPJ_PROPRIO = '50506266000189'; // Schibelgs: quem emite a nota de comissão
  const digitos = (s) => String(s || '').replace(/\D/g, '');

  /* ---------- leitura do PDF ---------- */
  async function itensDoPdf(arq) {
    await OL.importarFatura.carregarPdfJs();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await arq.arrayBuffer()), isEvalSupported: false, verbosity: 0 }).promise;
    const itens = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      for (const i of (await pg.getTextContent()).items) if (i.str && i.str.trim()) itens.push({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] - (p - 1) * 2000 });
    }
    return itens.sort((a, b) => b.y - a.y || a.x - b.x); // de cima para baixo
  }

  const RE_VALOR = /^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d\d)$/;
  const RE_DATA = /(\d\d)\/(\d\d)\/(\d{4})/;
  const centavos = (s) => { const m = String(s || '').match(RE_VALOR); return m ? parseInt(digitos(m[1]), 10) : null; };
  const iso = (s) => { const m = String(s || '').match(RE_DATA), d = m ? `${m[3]}-${m[2]}-${m[1]}` : ''; return F.ehData(d) ? d : ''; };
  const titulos = (itens, re) => itens.filter((i) => re.test(i.s));
  /** texto que atende a "re" mais perto, logo abaixo do título e na mesma coluna */
  function abaixo(itens, tit, re, alt, dir) {
    if (!tit) return '';
    const L = itens.filter((i) => i.y < tit.y - 1 && tit.y - i.y <= (alt || 20) && i.x >= tit.x - 8 && i.x <= tit.x + (dir || 8) && re.test(i.s));
    return L.length ? L[0].s : '';
  }

  function interpretar(itens) {
    const texto = itens.map((i) => i.s).join('\n');
    if (!itens.length) throw new Error('o PDF não tem texto (é uma imagem escaneada)');
    const n = { numero: '', chave: '', emissao: '', prestadorCnpj: '', tomador: '', tomadorCnpj: '', valor: null, bruto: null, cancelada: /cancelad/i.test(texto) };
    if (/DANFSe/i.test(texto)) {
      const t = (re, k) => titulos(itens, re)[k || 0];
      n.numero = abaixo(itens, t(/^N[ÚU]MERO DA NFS-e$/i), /^\d+$/);
      n.chave = abaixo(itens, t(/^CHAVE DE ACESSO DA NFS-e$/i), /^\d{50}$/);
      n.emissao = iso(abaixo(itens, t(/^DATA E HORA DA EMISS[ÃA]O DA NFS/i), RE_DATA, 24));
      n.prestadorCnpj = digitos(abaixo(itens, t(/^CNPJ \/ CPF/i, 0), /\d/));
      n.tomadorCnpj = digitos(abaixo(itens, t(/^CNPJ \/ CPF/i, 1), /\d/));
      n.tomador = abaixo(itens, t(/^Nome \/ Nome Empresarial$/i, 1), /\S/);
      n.valor = centavos(abaixo(itens, t(/^VALOR L[ÍI]QUIDO DA NFS-e$/i), RE_VALOR));
      n.bruto = centavos(abaixo(itens, t(/^VALOR DA OPERA[ÇC][ÃA]O/i), RE_VALOR));
    } else if (/NOTA FISCAL DE SERVI[ÇC]OS ELETR[ÔO]NICA/i.test(texto)) {
      const nomes = titulos(itens, /^Raz[ãa]o Social:/i), docs = (texto.match(/CPF\/CNPJ:\s*[\d./-]+/g) || []).map(digitos);
      n.numero = (texto.match(/^\d{15}$/m) || [''])[0];
      n.chave = (texto.match(/Chave de acesso[^\n]*?(\d{50})/i) || ['', ''])[1];
      n.emissao = iso((texto.match(/^\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d$/m) || [''])[0]);
      n.prestadorCnpj = docs[0] || ''; n.tomadorCnpj = docs[1] || '';
      n.tomador = nomes[1] ? nomes[1].s.replace(/^Raz[ãa]o Social:\s*/i, '') : '';
      n.valor = centavos(abaixo(itens, titulos(itens, /^VALOR L[ÍI]QUIDO$/i)[0], RE_VALOR, 40, 110));
      n.bruto = centavos(abaixo(itens, titulos(itens, /^VALOR SERVI[ÇC]O$/i)[0], RE_VALOR, 30, 80));
    } else throw new Error('não reconheci como nota fiscal de serviço (NFS-e)');
    const falta = [!n.emissao && 'data de emissão', !(n.valor > 0) && 'valor líquido', !n.numero && 'número', !n.tomador && 'empresa que paga'].filter(Boolean);
    if (falta.length) throw new Error('não encontrei: ' + falta.join(', '));
    if (n.prestadorCnpj !== CNPJ_PROPRIO) throw new Error('a nota não foi emitida pela Schibelgs, então não é comissão a receber');
    return n;
  }

  /* ---------- nome curto da representada (mesmo usado nos lançamentos de comissão) ---------- */
  const EMPRESAS = [[/HIPOLABOR/, 'HIPOLABOR'], [/OLIMED/, 'OLIMED'], [/INJEX/, 'INJEX'], [/CARMEN/, "CARMEN'S MEDICINAL"], [/LABOR IMPORT/, 'LABOR IMPORT']];
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  function nomeCurto(tomador) { const e = EMPRESAS.find(([re]) => re.test(semAcento(tomador))); return e ? e[1] : tomador.toLocaleUpperCase('pt-BR'); }

  /* ---------- já lançada? ---------- */
  const mesmaNota = (a, n) => (a.chave && n.chave ? a.chave === n.chave : a.numero === n.numero && a.tomadorCnpj === n.tomadorCnpj && a.emissao === n.emissao);
  function situacaoDa(n, anteriores) {
    if (anteriores.some((a) => mesmaNota(a, n))) return { tipo: 'repetida', txt: 'arquivo repetido nesta lista' };
    const l = DB.lancamentos.find((x) => F.ativo(x) && x.nota && mesmaNota(x.nota, n));
    if (l) return { tipo: 'importada', txt: `já importada (${OL.fmtD(l.data)})` };
    if (n.cancelada) return { tipo: 'cancelada', txt: 'nota cancelada' };
    const chave1 = semAcento(nomeCurto(n.tomador)).split(/[^A-Z]/)[0];
    const p = DB.lancamentos.find((x) => F.ativo(x) && x.tipo === 'receita' && !x.cartaoId && !x.nota && x.valor === n.valor && x.data.slice(0, 7) === n.emissao.slice(0, 7)
      && semAcento(x.descricao + ' ' + (x.favorecido || '')).split(/[^A-Z]+/).some((w) => w.startsWith(chave1)));
    if (p) return { tipo: 'parecida', txt: `parece já lançada: ${p.descricao}, ${OL.fmtD(p.data)}` };
    return { tipo: 'nova', txt: '' };
  }

  const motivo = (e) => (e && e.name === 'PasswordException' ? 'o PDF tem senha' : e && e.name === 'InvalidPDFException' ? 'o arquivo não é um PDF válido' : (e && e.message) || String(e));

  /* ---------- tela: escolher os arquivos ---------- */
  function abrir() {
    if (!OL.lanc.contasAtivas().length) return toast('Cadastre antes a conta do banco (aba Contas).', 'aviso', 5000);
    const d = OL.modal(`<div class="m-h"><h3>📄 Importar nota de comissão (PDF)</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        <p class="small muted">As notas são lidas neste computador; nada vai para a internet. Cada nota entra como receita no <b>mês da emissão</b>, e o saldo da conta soma no <b>dia em que o dinheiro entrou</b>, que você informa. Você confere tudo antes de gravar. O sistema guarda uma <b>cópia do PDF</b>, que abre pelo botão "Abrir nota".</p>
        <div class="field mt-s"><label for="inArq">Notas fiscais em PDF (pode escolher várias) *</label><input id="inArq" type="file" accept="application/pdf,.pdf" multiple></div>
        <p class="small muted mt-s" id="inProg" role="status"></p>
      </div>
      <div class="m-f"><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="inLer">Ler notas</button></div>`, { largura: 's' });
    $('#inLer', d).onclick = async () => {
      const arqs = [...$('#inArq', d).files], b = $('#inLer', d), prog = $('#inProg', d);
      if (!arqs.length) return toast('Escolha o PDF da nota.', 'erro');
      b.disabled = true; b.textContent = 'Lendo…';
      const lidas = [], erros = [];
      for (const [i, arq] of arqs.entries()) {
        prog.textContent = `Lendo ${i + 1} de ${arqs.length}: ${arq.name}…`;
        try { lidas.push({ ...interpretar(await itensDoPdf(arq)), arquivo: arq.name, bytes: await arq.arrayBuffer() }); }
        catch (e) { console.warn(arq.name, e); erros.push(`${arq.name}: ${motivo(e)}`); }
      }
      if (!lidas.length) { prog.textContent = erros.join(' · '); b.disabled = false; b.textContent = 'Ler notas'; return toast('Nenhuma nota lida.', 'erro', 6000); }
      let copias = 0;
      try { copias = await completarCopias(lidas); } catch (e) { console.error(e); toast('Não consegui guardar a cópia: ' + motivo(e), 'erro', 7000); }
      d.close();
      conferir(lidas, erros, copias);
    };
  }

  /** notas já importadas antes sem o PDF: guarda só a cópia, sem mexer no lançamento */
  async function completarCopias(lidas) {
    let q = 0;
    for (const n of lidas) {
      const l = DB.lancamentos.find((x) => F.ativo(x) && x.nota && !x.nota.copia && mesmaNota(x.nota, n));
      if (l) { await OL.notaCopia.ligar(l, n, n.bytes); q++; }
    }
    if (q) { await OL.db.salvar('lancamentos', 'auditoria'); OL.app.render(); }
    return q;
  }

  /* ---------- tela: conferir antes de gravar ---------- */
  function conferir(lidas, erros, copias) {
    lidas.sort((a, b) => (a.emissao < b.emissao ? -1 : a.emissao > b.emissao ? 1 : 0));
    lidas.forEach((n, i) => { n.sit = situacaoDa(n, lidas.slice(0, i)); n.ok = n.sit.tipo === 'nova'; });
    const travada = (n) => n.sit.tipo === 'importada' || n.sit.tipo === 'repetida' || n.sit.tipo === 'cancelada';
    const cor = { nova: 'suc', parecida: 'war', importada: 'neu', repetida: 'neu', cancelada: 'err' };
    const d = OL.modal(`<div class="m-h"><h3>Conferir notas de comissão</h3><button class="x" data-fechar aria-label="Fechar">×</button></div>
      <div class="m-b">
        ${erros.length ? `<div class="alert a-err">Não consegui ler ${erros.length} arquivo(s):<br>${erros.map(esc).join('<br>')}</div>` : ''}
        ${copias ? `<div class="alert a-info">📄 Guardei a cópia do PDF de ${copias} nota(s) que já estava(m) lançada(s). Os lançamentos não mudaram.</div>` : ''}
        <div class="field"><label for="inConta">Entrou na conta *</label><select id="inConta"><option value="">— escolha —</option>${OL.lanc.optsContas('')}</select></div>
        <p class="small muted" id="inSaldo" role="status"></p>
        <div class="tbl-wrap mt-s"><table class="tbl-imp"><thead><tr><th>Importar</th><th>Emissão</th><th>Empresa</th><th>Nota</th><th>Mês</th><th>Entrou na conta em *</th><th class="num">Valor líquido</th><th>Situação</th></tr></thead><tbody>
        ${lidas.map((n, i) => `<tr><td data-r="Importar"><input type="checkbox" data-i="${i}" aria-label="Importar a nota ${esc(n.numero)}"${n.ok ? ' checked' : ''}${travada(n) ? ' disabled' : ''}></td>
          <td class="nowrap" data-r="Emissão">${OL.fmtD(n.emissao)}</td>
          <td data-r="Empresa"><span><b>${esc(nomeCurto(n.tomador))}</b><br><small class="muted">${esc(n.arquivo)}</small></span></td>
          <td data-r="Nota">${esc(n.numero)}</td>
          <td class="nowrap" data-r="Mês">${OL.mesNome(n.emissao.slice(0, 7))}</td>
          <td data-r="Entrou na conta em">${travada(n) ? '' : `<input type="date" class="in-entrou" data-ent="${i}" aria-label="Dia em que a nota ${esc(n.numero)} entrou na conta">`}</td>
          <td class="num" data-r="Valor líquido"><span>${F.brlC(n.valor)}${n.bruto && n.bruto !== n.valor ? `<br><small class="muted">bruto ${F.brlC(n.bruto)}</small>` : ''}</span></td>
          <td data-r="Situação">${OL.chip(n.sit.tipo === 'nova' ? 'nova' : n.sit.txt, cor[n.sit.tipo])}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="m-f"><span class="small" id="inTot" style="margin-right:auto"></span><button class="btn btn-o" data-fechar>Cancelar</button><button class="btn btn-p" id="inOk">Importar</button></div>`, { largura: 'g' });
    const marcadas = () => lidas.filter((n) => n.ok);
    function atualizar() {
      const M = marcadas(), c = F.contaPorId($('#inConta', d).value);
      $('#inTot', d).innerHTML = `<b>${M.length}</b> nota(s) · <b>${F.brlC(F.soma(M, (n) => n.valor))}</b>`;
      $('#inOk', d).disabled = !M.length;
      const semDia = M.filter((n) => !F.ehData(n.entrou || '')).length;
      const fora = c && c.dataSaldo ? M.filter((n) => F.ehData(n.entrou || '') && n.entrou < c.dataSaldo) : [], mexe = c ? M.filter((n) => F.ehData(n.entrou || '') && !fora.includes(n)) : [];
      $('#inSaldo', d).innerHTML = !M.length ? '' : [semDia && `Informe o dia em que o dinheiro entrou na conta (${semDia} nota(s) sem o dia).`,
        mexe.length && `${mexe.length} nota(s), no total de <b>${F.brlC(F.soma(mexe, (n) => n.valor))}</b>, somam no saldo da conta ${esc(c.nome)} no dia em que entraram.`,
        fora.length && `<b>⚠️ ${fora.length} nota(s) não vão somar no saldo</b>: a conta ${esc(c.nome)} começa em ${OL.fmtD(c.dataSaldo)}, e o dia informado é anterior.`].filter(Boolean).join('<br>');
    }
    d.addEventListener('change', (e) => {
      const x = e.target.closest('[data-i]'); if (x) lidas[+x.dataset.i].ok = x.checked;
      const q = e.target.closest('[data-ent]'); if (q) lidas[+q.dataset.ent].entrou = q.value;
      atualizar();
    });
    atualizar();
    $('#inOk', d).onclick = async () => {
      const conta = $('#inConta', d).value, M = marcadas();
      if (!F.contaPorId(conta)) { $('#inConta', d).focus(); return toast('Escolha a conta em que as comissões entraram.', 'erro'); }
      const falta = M.find((n) => !F.ehData(n.entrou || ''));
      if (falta) { $(`[data-ent="${lidas.indexOf(falta)}"]`, d).focus(); return toast(`Informe o dia em que a nota ${falta.numero} entrou na conta.`, 'erro', 6000); }
      $('#inOk', d).disabled = true;
      try { await gravar(M, conta); d.close(); } catch (e) { console.error(e); $('#inOk', d).disabled = false; toast('Não foi possível gravar: ' + (e.message || e), 'erro', 7000); }
    };
  }

  /* ---------- gravar ---------- */
  async function gravar(notas, contaId) {
    const agora = OL.agoraISO();
    const cat = DB.categorias.find((c) => c.id === 'rc_comissao' && F.ativo(c) && c.ativo !== false);
    for (const n of notas) n.copia = await OL.notaCopia.guardar(n, nomeCurto(n.tomador), n.bytes); // primeiro as cópias: se falhar, nada é lançado
    for (const n of notas) {
      const quem = nomeCurto(n.tomador), nota = { numero: n.numero, chave: n.chave, emissao: n.emissao, tomador: n.tomador, tomadorCnpj: n.tomadorCnpj, bruto: n.bruto, arquivo: n.arquivo, copia: n.copia };
      const dados = { tipo: 'receita', descricao: `COMISSÃO ${quem} ${OL.mesLbl(n.emissao.slice(0, 7)).slice(0, 3)}/${n.emissao.slice(0, 4)}`.toLocaleUpperCase('pt-BR'), valor: n.valor, valorTotal: n.valor, forma: 'pix', contaId, cartaoId: '', faturaRef: '', dataCompra: '',
        data: n.emissao, entrouEm: n.entrou || '', parcela: 1, parcelas: 1, grupo: '', categoriaId: cat ? cat.id : '', natureza: 'empresarial', favorecido: quem, observacao: `NOTA FISCAL ${n.numero} · EMITIDA EM ${OL.fmtD(n.emissao)}`, nota };
      // a mesma nota estava na Lixeira: volta o mesmo registro, com o histórico
      const velho = DB.lancamentos.find((x) => x.excluido && x.nota && mesmaNota(x.nota, n));
      const l = velho || { id: OL.uid('lc'), historico: [], criadoEm: agora, alteradoEm: agora };
      Object.assign(l, dados);
      delete l.excluido; delete l.excluidoEm;
      if (!velho) DB.lancamentos.push(l);
      OL.lanc.hist(l, velho ? 'importado de novo' : 'criado', `nota fiscal ${n.numero} (${n.arquivo})`);
    }
    OL.db.auditar('notas_comissao_importadas', notas.map((n) => `${nomeCurto(n.tomador)} nota ${n.numero} ${OL.fmtD(n.emissao)} ${F.brlC(n.valor)}`).join(' · '));
    await OL.db.salvar('lancamentos', 'auditoria');
    const meses = [...new Set(notas.map((n) => n.emissao.slice(0, 7)))];
    OL.lanc.verMes('receita', meses.length === 1 ? meses[0] : ''); // mostra o que acabou de entrar
    OL.app.render();
    toast(`✓ ${notas.length} nota(s) importada(s), com a cópia do PDF guardada.${meses.length > 1 ? ' A lista mostra todos os meses.' : ''}`, 'ok', 6000);
  }

  /* ---------- vincular a nota a uma receita que já existe (janela Editar receita, 14/12/2026) ----------
     Só liga a nota e guarda o PDF. Valor, data e os outros campos da receita não mudam. */
  async function escolherPara(l) {
    const [arq] = await OL.escolherArquivos('application/pdf,.pdf'); if (!arq) return null;
    try {
      const n = { ...interpretar(await itensDoPdf(arq)), arquivo: arq.name };
      if (n.cancelada) throw new Error('a nota está cancelada');
      const outra = DB.lancamentos.find((x) => x !== l && F.ativo(x) && x.nota && mesmaNota(x.nota, n));
      if (outra) throw new Error(`a nota ${n.numero} já está na receita ${outra.descricao}, de ${OL.fmtD(outra.data)}`);
      if (l.nota && !l.nota.vinculada && !mesmaNota(l.nota, n)) throw new Error(`este PDF é da nota ${n.numero}, e a receita é da nota ${l.nota.numero}`);
      return { n, bytes: await arq.arrayBuffer() };
    } catch (e) { console.warn(arq.name, e); toast(`Não vinculei ${arq.name}: ${motivo(e)}.`, 'erro', 9000); return null; }
  }
  /** o que não bate entre a nota e a receita (só para avisar) */
  function diferencas(n, r) {
    const chave1 = semAcento(nomeCurto(n.tomador)).split(/[^A-Z]/)[0];
    return [r.valor !== n.valor && `o valor líquido da nota é ${F.brlC(n.valor)} e o da receita é ${F.brlC(r.valor || 0)}`,
      String(r.data).slice(0, 7) !== n.emissao.slice(0, 7) && `a nota é de ${OL.mesNome(n.emissao.slice(0, 7))}`,
      !semAcento(r.texto).split(/[^A-Z]+/).some((w) => w.startsWith(chave1)) && `a nota é para ${nomeCurto(n.tomador)}`].filter(Boolean);
  }
  /** guarda a cópia do PDF e devolve o que fica anotado na receita (quem chama grava o banco) */
  async function notaPara(l, { n, bytes }) {
    const copia = await OL.notaCopia.guardar(n, nomeCurto(n.tomador), bytes);
    if (l.nota && mesmaNota(l.nota, n)) return { ...l.nota, copia };
    return { numero: n.numero, chave: n.chave, emissao: n.emissao, tomador: n.tomador, tomadorCnpj: n.tomadorCnpj, bruto: n.bruto, arquivo: n.arquivo, copia, vinculada: true };
  }

  function init() { $('#impNota').onclick = abrir; }
  OL.importarNota = { init, abrir, escolherPara, diferencas, notaPara, itensDoPdf, interpretar, conferir, gravar, nomeCurto, mesmaNota, motivo };
})(window.OL);
