/* =====================================================================
   SCHIBELGS · planilha-timbrada.js — Excel (.xlsx) com o papel timbrado da Schibelgs
   (pedido de 07/12/2026): logomarca no topo, razão social, CNPJ, endereço e telefone,
   faixa verde, cores da representação (azul #1E4FA3 e verde #2E8B3E), rodapé de impressão
   com os dados da empresa e "Página X de Y", A4 deitado cabendo na largura.
   O SheetJS gratuito não grava cores nem imagens; por isso o arquivo é montado aqui
   (XML do Excel + o compactador .zip que já vem no SheetJS: XLSX.CFB). Nada é baixado da internet.
   Depende de: capa/js/timbrado.js (dados da empresa e logo) e XLSX (bibliotecas do sistema).

   Uso:
     SCHIBELGS_PLANILHA.baixar('arquivo.xlsx', {
       aba: 'Talão de pedido', larguras: [10, 34, ...],
       titulo: 'TALÃO DE PEDIDO · HIPOLABOR', subtitulo: '...',
       campos: [[{ rot: 'CLIENTE:', c: 0, de: 1, ate: 5 }, ...], ...],   // linhas para preencher à mão
       cabecalho: ['CÓDIGO', ...],
       linhas: [ { grupo: 'INJETÁVEIS' }, { cel: [ { v, f, e } , ... ] }, ... ],
         // e (estilo): 'texto' | 'centro' | 'int' | 'rs' | 'rs4' | 'entrada' | 'alerta'
       total: { rotulo: 'TOTAL DO PEDIDO', colRotulo: 9, col: 10, soma: true }
     });
   ===================================================================== */
(function () {
  'use strict';
  const AZUL = '1E4FA3', VERDE = '2E8B3E', CINZA = '5B6270', TEXTO = '1D2330';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = (c) => { let s = ''; c++; while (c) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const ref = (c, r) => col(c) + r;
  const utf8 = (s) => new TextEncoder().encode(s);
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  /* ---------- estilos (índices usados nas células) ---------- */
  const S = { razao: 1, info: 2, faixa: 3, banner: 4, sub: 5, rotulo: 6, campo: 7, cab: 8, grupo: 9,
    texto: 10, texto_z: 11, int: 12, int_z: 13, rs: 14, rs_z: 15, rs4: 16, rs4_z: 17, entrada: 18, alerta: 19, alerta_z: 20,
    totRot: 21, totVal: 22, centro: 23, centro_z: 24,
    /* bloco de texto (ex.: diretrizes comerciais), 07/12/2026 */
    dirTitulo: 25, dirConf: 26, dirSec: 27, dirTexto: 28, dirImp: 29, dirEsp: 30 };
  function estilosXml() {
    const fonte = (o) => `<font>${o.b ? '<b/>' : ''}${o.i ? '<i/>' : ''}<sz val="${o.sz || 10}"/><color rgb="FF${o.cor || TEXTO}"/><name val="Calibri"/><family val="2"/></font>`;
    const fonts = [fonte({ sz: 11 }), fonte({ b: 1, sz: 16, cor: AZUL }), fonte({ sz: 10, cor: CINZA }), fonte({ b: 1, sz: 14, cor: 'FFFFFF' }), fonte({ i: 1, sz: 10, cor: CINZA }),
      fonte({ b: 1, sz: 10, cor: AZUL }), fonte({ b: 1, sz: 10, cor: 'FFFFFF' }), fonte({ sz: 10 }), fonte({ sz: 10, cor: 'C62828' }), fonte({ b: 1, sz: 11, cor: 'FFFFFF' }), fonte({ b: 1, sz: 11, cor: AZUL }),
      /* 11–15: bloco de texto, compacto (07/12/2026): título 10, demais 8 */ fonte({ b: 1, sz: 10, cor: AZUL }), fonte({ b: 1, sz: 8, cor: 'C62828' }), fonte({ b: 1, sz: 8 }), fonte({ b: 1, sz: 8, cor: AZUL }), fonte({ sz: 8 })];
    const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill(AZUL), fill(VERDE), fill('EEF3FB'), fill('FFF8E1'), /* 6: fundo do bloco de texto */ fill('F4F7FC')];
    const lado = (n, estilo, rgb) => estilo ? `<${n} style="${estilo}"><color rgb="FF${rgb}"/></${n}>` : `<${n}/>`;
    const borda = (estilo, rgb, so) => `<border>${['left', 'right', 'top', 'bottom'].map(n => lado(n, !so || so === n ? estilo : '', rgb)).join('')}<diagonal/></border>`;
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>', borda('thin', 'D5DAE3'), borda('medium', AZUL, 'bottom'), borda('thin', 'FFFFFF')];
    // [numFmt, font, fill, border, alinhamento, desbloqueada]
    const xf = [[0, 0, 0, 0], [0, 1, 0, 0, 'v=center'], [0, 2, 0, 0, 'v=center'], [0, 0, 3, 0], [0, 3, 2, 0, 'v=center;i=1'], [0, 4, 0, 0, 'v=center'],
      [0, 5, 0, 0, 'v=bottom'], [0, 7, 0, 2, 'v=bottom'], [0, 6, 2, 3, 'h=center;v=center;w=1'], [0, 6, 3, 0, 'v=center;i=1'],
      [0, 7, 0, 1, 'v=center'], [0, 7, 4, 1, 'v=center'], [3, 7, 0, 1, 'v=center'], [3, 7, 4, 1, 'v=center'], [164, 7, 0, 1, 'v=center'], [164, 7, 4, 1, 'v=center'],
      [165, 7, 0, 1, 'v=center'], [165, 7, 4, 1, 'v=center'], [3, 7, 5, 1, 'h=center;v=center', 1], [0, 8, 0, 1, 'v=center'], [0, 8, 4, 1, 'v=center'],
      [0, 10, 0, 0, 'h=right;v=center'], [164, 9, 2, 1, 'v=center'], [0, 7, 0, 1, 'h=center;v=center'], [0, 7, 4, 1, 'h=center;v=center'],
      /* 25–30: bloco de texto */ [0, 11, 6, 0, 'v=center;w=1;i=1'], [0, 12, 6, 0, 'v=center;w=1;i=1'], [0, 14, 6, 0, 'v=center;w=1;i=1'], [0, 15, 6, 0, 'v=top;w=1;i=1'], [0, 13, 5, 0, 'v=center;w=1;i=1'], [0, 0, 6, 0]];
    const alin = (a) => { if (!a) return ''; const o = Object.fromEntries(a.split(';').map(p => p.split('='))); return `<alignment${o.h ? ` horizontal="${o.h}"` : ''}${o.v ? ` vertical="${o.v}"` : ''}${o.w ? ' wrapText="1"' : ''}${o.i ? ` indent="${o.i}"` : ''}/>`; };
    const cellXfs = xf.map(([n, f, fi, b, a, des]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0"${n ? ' applyNumberFormat="1"' : ''} applyFont="1"${fi ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}${a ? ' applyAlignment="1"' : ''}${des ? ' applyProtection="1"' : ''}>${alin(a)}${des ? '<protection locked="0"/>' : ''}</xf>`);
    return XML + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00##"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${cellXfs.length}">${cellXfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  /* ---------- planilha ---------- */
  function montar(cfg) {
    const T = window.SCHIBELGS_TIMBRADO, E = T ? T.EMPRESA : { razao: 'SCHIBELGS REPRESENTAÇÕES LTDA', cnpj: '', endereco: '', cidade: '', telefone: '' };
    const nc = cfg.larguras.length, ult = nc - 1;
    const rows = [], merges = [], alturas = {};
    let r = 0;
    const linha = (cells, h) => { r++; rows.push({ r, cells }); if (h) alturas[r] = h; return r; };
    const mescla = (c1, r1, c2, r2) => merges.push(`${ref(c1, r1)}:${ref(c2, r2)}`);
    // timbrado: logo na coluna A (linhas 1–3), dados da empresa ao lado
    linha([{ c: 1, v: E.razao, s: S.razao }], 26); mescla(1, r, ult, r);
    /* 21/12/2026: junta só as partes preenchidas (a cópia do iPhone vai sem endereço e telefone) */
    const junta = (...p) => p.filter(Boolean).join(' · '), cnpjTxt = E.cnpj && 'CNPJ ' + E.cnpj, telTxt = E.telefone && 'Tel. ' + E.telefone;
    linha([{ c: 1, v: junta(cnpjTxt, telTxt), s: S.info }], 18); mescla(1, r, ult, r);
    linha([{ c: 1, v: junta(E.endereco, E.cidade), s: S.info }], 18); mescla(1, r, ult, r);
    linha([...Array(nc)].map((_, c) => ({ c, s: S.faixa })), 5);
    linha([], 8);
    if (cfg.titulo) { linha([...Array(nc)].map((_, c) => ({ c, v: c ? null : cfg.titulo, s: S.banner })), 28); mescla(0, r, ult, r); }
    /* bloco de texto logo abaixo do título (07/12/2026): cfg.bloco = [{ t: 'texto', tipo: 'titulo'|'conf'|'sec'|'texto'|'imp' }, { t: '' } = espaço]
       Cada parágrafo numa linha mesclada, com quebra automática; a altura é estimada pela largura total das colunas. */
    if (cfg.bloco && cfg.bloco.length) {
      const largura = cfg.larguras.reduce((a, b) => a + b, 0);
      const porLinha = Math.max(40, Math.floor(largura * 1.25)); // caracteres por linha (Calibri 8, aproximado, com folga)
      const ST = { titulo: S.dirTitulo, conf: S.dirConf, sec: S.dirSec, texto: S.dirTexto, imp: S.dirImp };
      for (const b of cfg.bloco) {
        if (!b.t) { linha([...Array(nc)].map((_, c) => ({ c, s: S.dirEsp })), 3); mescla(0, r, ult, r); continue; }
        const s = ST[b.tipo] ?? S.dirTexto;
        const linhas = Math.max(1, Math.ceil(String(b.t).length / (b.tipo === 'titulo' ? porLinha * 0.8 : porLinha)));
        const h = b.tipo === 'titulo' ? 17 : Math.max(12, linhas * 11 + 1);
        linha([...Array(nc)].map((_, c) => ({ c, v: c ? null : b.t, s })), h); mescla(0, r, ult, r);
      }
      linha([...Array(nc)].map((_, c) => ({ c, s: S.dirEsp })), 4); mescla(0, r, ult, r);
    }
    if (cfg.subtitulo) { linha([{ c: 0, v: cfg.subtitulo, s: S.sub }], 18); mescla(0, r, ult, r); }
    for (const grupoCampos of (cfg.campos || [])) {
      const cells = [];
      for (const k of grupoCampos) { cells.push({ c: k.c, v: k.rot, s: S.rotulo }); for (let c = k.de; c <= k.ate; c++) cells.push({ c, s: S.campo }); }
      linha(cells, 22); for (const k of grupoCampos) mescla(k.de, r, k.ate, r);
    }
    linha([], 10);
    const rCab = linha(cfg.cabecalho.map((v, c) => ({ c, v, s: S.cab })), 32);
    let zebra = 0, primeira = 0, ultimaItem = 0;
    for (const l of cfg.linhas) {
      if (l.grupo != null) { linha([...Array(nc)].map((_, c) => ({ c, v: c ? null : l.grupo, s: S.grupo })), 20); mescla(0, r, ult, r); zebra = 0; continue; }
      const z = zebra++ % 2 === 1;
      const rr = r + 1;
      linha(l.cel.map((x, c) => {
        if (!x) return { c, s: z ? S.texto_z : S.texto };
        const e = x.e || 'texto';
        const s = e === 'entrada' ? S.entrada : S[e + (z ? '_z' : '')] ?? S.texto;
        return { c, v: x.v, f: x.f ? x.f.replace(/\{r\}/g, rr) : null, s };
      }), 18);
      if (!primeira) primeira = r; ultimaItem = r;
    }
    if (cfg.total && primeira) {
      linha([], 6);
      linha([{ c: cfg.total.colRotulo, v: cfg.total.rotulo, s: S.totRot }, { c: cfg.total.col, f: `SUM(${ref(cfg.total.col, primeira)}:${ref(cfg.total.col, ultimaItem)})`, s: S.totVal }], 24);
    }
    const celXml = (x, rr) => {
      const a = `r="${ref(x.c, rr)}" s="${x.s}"`;
      if (x.f) return `<c ${a}><f>${esc(x.f)}</f></c>`;
      if (x.v == null || x.v === '') return `<c ${a}/>`;
      if (typeof x.v === 'number' && isFinite(x.v)) return `<c ${a}><v>${x.v}</v></c>`;
      return `<c ${a} t="inlineStr"><is><t xml:space="preserve">${esc(x.v)}</t></is></c>`;
    };
    const sheetData = rows.map(({ r: rr, cells }) => `<row r="${rr}"${alturas[rr] ? ` ht="${alturas[rr]}" customHeight="1"` : ''}>${cells.sort((a, b) => a.c - b.c).map(x => celXml(x, rr)).join('')}</row>`).join('');
    const filtro = cfg.filtro !== false && ultimaItem ? `${ref(0, rCab)}:${ref(ult, ultimaItem)}` : '';
    /* rodapé de impressão: o Excel recusa o arquivo se passar de 255 caracteres → usa a versão mais curta que couber */
    const rodapeDe = (end, cor) => `&L&"Calibri,Bold"&8${cor ? '&K' + AZUL : ''}${junta(E.razao, cnpjTxt)}&"Calibri,Regular"${cor ? '&K' + CINZA : ''}\n${end}&R&8Página &P de &N`;
    const rodapeTxt = [rodapeDe(junta(E.endereco, E.cidade, telTxt), 1), rodapeDe(junta(E.endereco, E.cidade, telTxt), 0),
      rodapeDe(junta(E.cidade, telTxt), 1), rodapeDe(telTxt || '', 0)].find(t => t.length <= 250) || '';
    const rodape = esc(rodapeTxt).replace(/\n/g, '&#10;');
    const sheet = XML + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${ref(ult, r)}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="100">${cfg.congelar === false ? `<selection activeCell="A${rCab + 1}" sqref="A${rCab + 1}"/>` : `<pane ySplit="${rCab}" topLeftCell="A${rCab + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${rCab + 1}" sqref="A${rCab + 1}"/>`}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cfg.larguras.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${sheetData}</sheetData>
${filtro ? `<autoFilter ref="${filtro}"/>` : ''}
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.75" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
${rodape ? `<headerFooter><oddFooter>${rodape}</oddFooter></headerFooter>` : ''}
${T ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    const aba = String(cfg.aba || 'Planilha').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    const nomeDef = `'${aba.replace(/'/g, "''")}'`;
    const workbook = XML + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${esc(aba)}" sheetId="1" r:id="rId1"/></sheets>
<definedNames>${filtro ? `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${esc(nomeDef)}!$A$${rCab}:$${col(ult)}$${ultimaItem}</definedName>` : ''}<definedName name="_xlnm.Print_Titles" localSheetId="0">${esc(nomeDef)}!$${rCab}:$${rCab}</definedName></definedNames>
<calcPr calcId="0" fullCalcOnLoad="1"/></workbook>`;
    return { sheet, workbook };
  }

  async function logoPng() {
    const T = window.SCHIBELGS_TIMBRADO; if (!T) return null;
    const img = new Image(); img.src = T.LOGO; await img.decode();
    const b64 = T.LOGO.split(',')[1]; const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { bytes: u, w: img.naturalWidth, h: img.naturalHeight };
  }

  async function gerar(cfg) {
    if (!window.XLSX || !XLSX.CFB) throw new Error('A biblioteca do Excel não carregou.');
    const { sheet, workbook } = montar(cfg);
    const logo = await logoPng();
    const zip = XLSX.CFB.utils.cfb_new({ root: 'R' });
    const add = (p, s) => XLSX.CFB.utils.cfb_add(zip, p, typeof s === 'string' ? utf8(s) : s);
    add('[Content_Types].xml', XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`);
    add('_rels/.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    add('xl/workbook.xml', workbook);
    add('xl/_rels/workbook.xml.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    add('xl/styles.xml', estilosXml());
    add('xl/worksheets/sheet1.xml', sheet);
    if (logo) {
      const EMU = 9525, altura = 76, largura = Math.round(altura * logo.w / logo.h);
      add('xl/worksheets/_rels/sheet1.xml.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
      add('xl/drawings/drawing1.xml', XML + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${6 * EMU}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${3 * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${largura * EMU}" cy="${altura * EMU}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logomarca Schibelgs"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${largura * EMU}" cy="${altura * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`);
      add('xl/drawings/_rels/drawing1.xml.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>');
      add('xl/media/image1.png', logo.bytes);
    }
    return XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true });
  }

  async function baixar(nomeArquivo, cfg) {
    const dados = await gerar(cfg);
    const blob = new Blob([dados], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nomeArquivo;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  window.SCHIBELGS_PLANILHA = { gerar, baixar, CORES: { AZUL, VERDE } };
})();
