/* 15 — LEITOR DO ESPELHO DA NOTA FISCAL (DANFE) DA HIPOLABOR · só leitura, sem regra de recebimento/comissão.
   Reaproveitado do módulo antigo (_arquivo/recebimentos-comissao-antigo-2026-12-10/js/11-...), testado em 10/12/2026 com
   30 espelhos reais dos dois modelos (modelo 1 "FATURA / DUPLICATA" em linha; modelo 2 "FATURA" em colunas).
   Expõe window.HIPO_ESPELHO = { ehDanfe, ler(paginas) → { nf, avisos }, lerArquivo(file), chave(nº) }. */
(function () {
  const tx = (i) => String(i.s || '').trim();
  const num = (s) => { s = String(s ?? '').replace(/R\$|\s/g, ''); if (!/\d/.test(s)) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? n : null; };
  const iso = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const RE_DIN = /^-?[\d.]+,\d{2}$/, RE_DATA = /^\d{2}\/\d{2}\/\d{4}$/, RE_CNPJ = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$|^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
  const nfK = (s) => soDig(s).replace(/^0+/, '');

  function ehDanfeHipo(paginas) {
    const t = (paginas[0] || []).map(i => String(i.s)).join(' ');
    return /DANFE/i.test(t) && /CHAVE DE ACESSO/i.test(t);
  }

  function parseDanfeHipo(paginas) {
    const avisos = [];
    const P1 = (paginas[0] || []).filter(i => tx(i));
    const todos = paginas.flatMap(p => p.filter(i => tx(i)));
    const textoTodo = paginas.map(p => p.filter(i => tx(i)).sort((a, b) => b.y - a.y || a.x - b.x).map(tx).join(' ')).join('\n');
    const rotulos = (re) => P1.filter(i => re.test(tx(i))).sort((a, b) => b.y - a.y);
    /* valor impresso logo abaixo de um rótulo (mesma coluna, até ~17 pt abaixo) */
    const abaixo = (rot, re, dx = 75) => {
      if (!rot) return '';
      const c = P1.filter(i => i !== rot && i.y < rot.y - 2 && i.y > rot.y - 17 && Math.abs(i.x - rot.x) < dx && re.test(tx(i)))
        .sort((a, b) => (rot.y - a.y) - (rot.y - b.y) || Math.abs(a.x - rot.x) - Math.abs(b.x - rot.x));
      return c[0] ? tx(c[0]) : '';
    };
    /* totais: o valor fica na linha de baixo, alinhado à direita do rótulo (o primeiro número à direita do início do rótulo) */
    /* 14/12/2026 (NF 153799): alguns espelhos trazem o rótulo picado ("VALOR" + "TOTAL DA NOTA"). Só quando não há o rótulo
       inteiro, junta com os pedaços seguintes da mesma linha (até 40 pt de distância entre um e outro) */
    const rotuloPicado = (re) => P1.filter(i => {
      let t = tx(i), x = i.x;
      for (const o of P1.filter(o => o !== i && Math.abs(o.y - i.y) <= 1 && o.x > i.x).sort((a, b) => a.x - b.x).slice(0, 3)) { if (o.x - x > 40) break; t += ' ' + tx(o); x = o.x; if (re.test(t)) return true; }
      return false;
    }).sort((a, b) => b.y - a.y)[0];
    const valor = (re) => { const r = rotulos(re)[0] || rotuloPicado(re); if (!r) return null; const c = P1.filter(i => i.y < r.y - 2 && i.y > r.y - 17 && i.x >= r.x - 5 && RE_DIN.test(tx(i))).sort((a, b) => a.x - b.x)[0]; return c ? num(tx(c)) : null; };

    const nf = {
      numero: ((todos.map(tx).find(s => /^N[º°.]*\s*\.?\s*\d{6,9}$/.test(s)) || '').match(/(\d+)$/) || [])[1] || '',
      serie: ((todos.map(tx).find(s => /^S[ÉE]RIE\s*\d+/i.test(s)) || '').match(/(\d+)/) || [])[1] || '',
      chave: soDig((todos.map(tx).find(s => /^(\d{4}\s){10}\d{4}$/.test(s)) || '')) || (todos.map(i => soDig(tx(i))).find(d => d.length === 44)) || '',
      emitente: /HIPOLABOR FARMACEUTICA/i.test(textoTodo) ? 'Hipolabor' : '',
      cliente: {}, duplicatas: [], itens: [],
      produtos: valor(/^VALOR TOTAL DOS PRODUTOS/i), frete: valor(/^VALOR DO FRETE/i) || 0, seguro: valor(/^VALOR DO SEGURO/i) || 0,
      desconto: valor(/^VALOR DO DESCONTO/i) || 0, outras: valor(/^OUTRAS DESPESAS/i) || 0, ipi: valor(/^VALOR DO IPI/i) || 0,
      st: valor(/^VALOR DO ICMS SUBST/i) || 0, total: valor(/^VALOR TOTAL DA NOTA/i)
    };
    /* destinatário: rótulo "DATA EMISSÃO" na linha do destinatário; CNPJ e bairro na mesma linha de valores */
    /* destinatário: o primeiro "NOME / RAZÃO SOCIAL" (de cima para baixo); na mesma altura fica o rótulo "CNPJ / CPF";
       logo abaixo dele, o CNPJ do cliente e, na mesma linha, à direita, a data de emissão */
    const rNome = rotulos(/^NOME\s*\/\s*RAZ[ÃA]O SOCIAL/i)[0];
    const rCnpj = rNome && P1.find(i => /^CNPJ/i.test(tx(i)) && Math.abs(i.y - rNome.y) <= 3);
    /* o CNPJ vem picado no PDF ("17.406.286/0001", "-", "02"): junta os pedaços da linha logo abaixo do rótulo */
    const pCnpj = rCnpj && P1.filter(i => i.y < rCnpj.y - 2 && i.y > rCnpj.y - 17 && i.x >= rCnpj.x - 5 && i.x < rCnpj.x + 110).sort((a, b) => a.x - b.x);
    const mCnpj = pCnpj && /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.exec(pCnpj.map(tx).join(''));
    const cnpjDest = mCnpj ? { s: mCnpj[0], y: pCnpj[0].y, x: pCnpj[0].x } : null;
    const vEmi = cnpjDest && P1.filter(i => Math.abs(i.y - cnpjDest.y) <= 3 && i.x > cnpjDest.x && RE_DATA.test(tx(i))).sort((a, b) => a.x - b.x)[0];
    nf.emissao = vEmi ? iso(tx(vEmi)) : '';
    const rEmi = rNome;
    const vNome = rNome && P1.filter(i => i.y < rNome.y - 2 && i.y > rNome.y - 20 && Math.abs(i.x - rNome.x) < 20 && /[A-Z]{3}/.test(tx(i))).sort((a, b) => b.y - a.y)[0];
    const rMun = rotulos(/^MUNIC[IÍ]PIO$/i).find(r => !rEmi || r.y < rEmi.y && r.y > rEmi.y - 60);
    const rUf = rotulos(/^UF$/i).find(r => rEmi && r.y < rEmi.y && r.y > rEmi.y - 40);
    nf.cliente = {
      nome: vNome ? tx(vNome) : '', cnpj: cnpjDest ? soDig(tx(cnpjDest)) : '',
      cidade: rMun ? (P1.filter(i => i.y < rMun.y - 2 && i.y > rMun.y - 20 && Math.abs(i.x - rMun.x) < 20).sort((a, b) => b.y - a.y)[0] || { s: '' }).s.trim() : '',
      uf: rUf ? abaixo(rUf, /^[A-Z]{2}$/, 30) : ''
    };

    /* FATURA/DUPLICATA: "0152007/001  11/09/2026  2.666,40" — até 3 por linha, em leitura normal (linha a linha) */
    /* 10/12/2026: há dois modelos de espelho. Modelo 1: rótulo "FATURA / DUPLICATA" e "0152007/001 11/09/2026 2.666,40"
       na mesma linha. Modelo 2 (ex.: NF 153010): rótulo só "FATURA" e as duplicatas EM COLUNAS — uma linha com os valores,
       outra com os vencimentos e outra com o número (001, 002…). */
    const rFat = rotulos(/^FATURAS?(\s*\/\s*DUPLICATAS?)?$/i)[0];
    if (rFat) {
      const fimR = P1.filter(i => i.y < rFat.y - 2 && /^C[ÁA]LCULO DO IMPOSTO/i.test(tx(i))).sort((a, b) => b.y - a.y)[0];
      const fimY = fimR ? fimR.y : rFat.y - 80;
      const zona = P1.filter(i => i.y < rFat.y - 1 && i.y > fimY + 1 && !/^FATURA|^VENCIMENTO|^VALOR$/i.test(tx(i)));
      const L = []; for (const i of zona.sort((a, b) => b.y - a.y || a.x - b.x)) { const l = L.find(l => Math.abs(l.y - i.y) <= 2.5); if (l) l.its.push(i); else L.push({ y: i.y, its: [i] }); }
      let cur = null;
      for (const l of L) for (const t of l.its.sort((a, b) => a.x - b.x).flatMap(i => tx(i).split(/\s+/))) {
        const mN = /^(\d{4,9})\/(\d{1,3})$/.exec(t);
        if (mN) { cur = { num: String(parseInt(mN[2], 10)).padStart(2, '0'), venc: '', valor: null }; nf.duplicatas.push(cur); }
        else if (RE_DATA.test(t) && cur && !cur.venc) cur.venc = iso(t);
        else if (RE_DIN.test(t) && cur && cur.valor == null) cur.valor = num(t);
      }
      if (!nf.duplicatas.length) { // modelo 2: cada vencimento + o valor e o número da mesma coluna
        const perto = (d, re) => zona.filter(i => i !== d && Math.abs(i.x - d.x) <= 10 && Math.abs(i.y - d.y) <= 16 && re.test(tx(i))).sort((a, b) => Math.abs(a.y - d.y) - Math.abs(b.y - d.y))[0];
        for (const d of zona.filter(i => RE_DATA.test(tx(i)))) {
          const v = perto(d, RE_DIN), n = perto(d, /^\d{1,3}$/);
          nf.duplicatas.push({ num: n ? String(parseInt(tx(n), 10)).padStart(2, '0') : '', venc: iso(tx(d)), valor: v ? num(tx(v)) : null, _x: d.x, _y: d.y });
        }
        nf.duplicatas.sort((a, b) => (a.num && b.num ? a.num.localeCompare(b.num) : 0) || b._y - a._y || a._x - b._x);
        nf.duplicatas.forEach((d, i) => { if (!d.num) d.num = String(i + 1).padStart(2, '0'); delete d._x; delete d._y; });
      }
      nf.faturaVazia = !zona.some(i => /\d{2}\/\d{2}\/\d{4}/.test(tx(i)));
      nf.duplicatas = nf.duplicatas.filter(d => d.venc && d.valor > 0);
    }

    /* itens: colunas pelo cabeçalho "CÓDIGO ... DESCRIÇÃO ... QUANT. ... VALOR TOTAL" de cada página */
    paginas.forEach(pg => {
      const its = pg.filter(i => tx(i));
      const hCod = its.find(i => /^C[ÓO]DIGO$|^C[ÓO]D\.?\s*PROD/i.test(tx(i))); if (!hCod) return; // modelo 1 "CÓDIGO", modelo 2 "COD. PROD"
      const cab = its.filter(i => Math.abs(i.y - hCod.y) <= 3);
      const xDe = (re) => (cab.find(i => re.test(tx(i))) || {}).x;
      const xQ = xDe(/^QUANT/i), xUn = xDe(/^VALOR$/i), xCfop = xDe(/CFOP/i);
      const vals = cab.filter(i => /^VALOR$/i.test(tx(i))).sort((a, b) => a.x - b.x); // VALOR (unitário), VALOR (total), VALOR (ICMS)...
      const xTot = vals[1] ? vals[1].x : null;
      const fim = its.filter(i => i.y < hCod.y && /^C[ÁA]LCULO DO ISSQN|^DADOS ADICIONAIS/i.test(tx(i))).sort((a, b) => b.y - a.y)[0];
      const corpo = its.filter(i => i.y < hCod.y - 4 && (!fim || i.y > fim.y + 2) && !/^[-\s]+$/.test(tx(i)));
      const L = []; for (const i of corpo.sort((a, b) => b.y - a.y || a.x - b.x)) { const l = L.find(l => Math.abs(l.y - i.y) <= 2.5); if (l) l.its.push(i); else L.push({ y: i.y, its: [i] }); }
      let ult = null;
      for (const l of L) {
        const ls = l.its.sort((a, b) => a.x - b.x);
        const cod = ls[0] && /^\d{5,10}$/.test(tx(ls[0])) && ls[0].x < hCod.x + 30 ? tx(ls[0]) : '';
        if (cod) {
          const nums = ls.filter(i => xQ != null && i.x > xQ - 40).map(i => ({ x: i.x, v: num(tx(i)), s: tx(i) })).filter(o => o.v != null && /^-?[\d.]+,\d{2,4}$/.test(o.s)); // quantidade/preço podem vir com 4 casas ("20,0000")
          const desc = ls.filter(i => i !== ls[0] && (xCfop == null || i.x < xCfop - 40) && !/^\d{8}$/.test(tx(i))).map(tx).join(' ');
          ult = { codigo: cod, descricao: desc, qtd: nums[0] ? nums[0].v : null, preco: nums[1] ? nums[1].v : null, total: nums[2] ? nums[2].v : null, completa: false };
          nf.itens.push(ult);
        } else if (ult && !ult.completa) {
          /* continuação da descrição (o DANFE quebra a palavra); para no "PMC:" / "Lote:" */
          const d = ls.filter(i => i.x < (xCfop || 9999) - 40).map(tx).join(' ');
          const antes = d.split(/\s*\bPMC?\b|\s*Lote:/i)[0].trim(); // modelo 2 quebra o "PMC:" em "PM" + "C:"
          if (antes) ult.descricao += antes;
          if (/\bPMC?\b|Lote:/i.test(d)) ult.completa = true;
        }
      }
      void xUn; void xTot;
    });
    nf.itens.forEach(it => { delete it.completa; it.descricao = it.descricao.replace(/\s+/g, ' ').trim(); });

    /* conferências */
    if (!nf.numero) avisos.push('Número da nota não encontrado.');
    if (!nf.emissao) avisos.push('Data de emissão não encontrada.');
    if (!nf.emitente) avisos.push('Esta nota não parece ser da Hipolabor. Confira antes de salvar.');
    if (!nf.cliente.cnpj || !nf.cliente.nome) avisos.push('Dados do cliente (destinatário) incompletos.');
    if (nf.total == null) avisos.push('Valor total da nota não encontrado.');
    if (!nf.duplicatas.length && nf.faturaVazia && nf.emissao && nf.total > 0) { nf.aVista = true; nf.duplicatas = [{ num: '01', venc: nf.emissao, valor: r2(nf.total), vista: true }]; }
    if (!nf.duplicatas.length) avisos.push('Não achei as duplicatas (vencimentos) na nota.');
    const somaDup = r2(nf.duplicatas.reduce((s, d) => s + d.valor, 0));
    if (nf.duplicatas.length && nf.total != null && Math.abs(somaDup - nf.total) > 0.05) avisos.push(`Soma das duplicatas (${n2(somaDup)}) ≠ valor total da nota (${n2(nf.total)}).`);
    const somaIt = r2(nf.itens.reduce((s, it) => s + (it.total || 0), 0));
    if (nf.itens.length && nf.produtos != null && Math.abs(somaIt - nf.produtos) > 0.05) avisos.push(`Soma dos itens lidos (${n2(somaIt)}) ≠ valor total dos produtos (${n2(nf.produtos)}).`);
    if (!nf.itens.length) avisos.push('Nenhum item lido na nota.');
    return { nf, avisos };
  }

  async function lerArquivo(file) {
    const pags = await textoDoPdf(await file.arrayBuffer());
    if (!ehDanfeHipo(pags)) throw new Error('não é um espelho de nota fiscal (DANFE)');
    return parseDanfeHipo(pags);
  }
  window.HIPO_ESPELHO = { ehDanfe: ehDanfeHipo, ler: parseDanfeHipo, lerArquivo, chave: nfK };
})();
