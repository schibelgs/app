
/* =====================================================================
   SCHIBELGS · Carmen's aberto em outro computador (fase 1B · 05/12/2026)
   Grava carmens_em-uso.json na pasta do sistema (OneDrive) a cada minuto
   e avisa ao abrir se outro computador está usando o Carmen's.
   ===================================================================== */
(() => {
  const ARQ_USO = 'carmens_em-uso.json', CH_PC = 'schibelgs_computador', VALIDO_MS = 3 * 60000;
  const sessao = Math.random().toString(36).slice(2);
  /* 21/12/2026: identidade própria deste navegador, gerada uma vez. O nome digitado pode se repetir
     entre computadores (ou ficar "Computador" se deixado em branco); esta não. */
  const idPC = (() => { try { let v = localStorage.getItem('schibelgs_pc_id'); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('schibelgs_pc_id', v); } return v; } catch { return ''; } })();
  /** o em-uso.json é deste mesmo navegador? (arquivos antigos, sem pcId, ainda comparam pelo nome) */
  const mesmoPC = (u) => u.pcId ? u.pcId === idPC : u.computador === pc();
  let ligado = false, timer = null;
  const pc = () => { try { return localStorage.getItem(CH_PC) || ''; } catch { return ''; } };
  async function escrever(ts) {
    if (!state.dirHandle) return;
    try { const w = await (await state.dirHandle.getFileHandle(ARQ_USO, { create: true })).createWritable(); await w.write(JSON.stringify({ computador: pc() || 'Computador', pcId: idPC, sessao, ts })); await w.close(); } catch {}
  }
  async function ler() { try { return JSON.parse(await (await (await state.dirHandle.getFileHandle(ARQ_USO)).getFile()).text()); } catch { return null; } }
  async function ligar() {
    if (ligado || !state.dirHandle) return;
    if (!(await verifyPermission(state.dirHandle, 'readwrite', false))) return;
    ligado = true;
    if (!pc()) await new Promise((res) => {
      openModal({ title: '💻 Nome deste computador', bodyHTML: `<p style="margin:0 0 8px;line-height:1.5">Serve para avisar quando o Carmen's estiver aberto em outro computador.</p><input type="text" id="usoPc" class="field-input" maxlength="30" placeholder="ex.: Escritório casa" />`,
        buttons: [{ label: 'Salvar', className: 'btn-primario', onClick: () => { const n = (document.getElementById('usoPc').value || '').trim(); try { localStorage.setItem(CH_PC, n || 'Computador'); } catch {} closeModal(); res(); } }] });
    });
    const u = await ler();
    if (u && u.ts && u.sessao !== sessao && !mesmoPC(u) && Date.now() - u.ts < VALIDO_MS) {
      const min = Math.max(0, Math.round((Date.now() - u.ts) / 60000));
      openModal({ title: '⚠️ Carmen\'s aberto em outro computador', bodyHTML: `<p style="margin:0;line-height:1.55">O Carmen's está aberto no computador <b>${escapeHTML(u.computador)}</b> (atividade há ${min} min). Para não perder alterações, feche lá antes de editar aqui.</p>`, buttons: [{ label: 'Entendi', className: 'btn-primario', onClick: () => closeModal() }] });
    }
    escrever(Date.now());
    timer = setInterval(() => { if (!document.hidden) escrever(Date.now()); }, 60000);
  }
  setInterval(() => { if (ligado || window.carmensCripto?.desbloqueado?.() === false) return; if (document.getElementById('modalBackdrop')?.classList.contains('aberto')) return; ligar(); }, 5000);
  window.addEventListener('pagehide', () => { if (ligado) escrever(0); });
})();

