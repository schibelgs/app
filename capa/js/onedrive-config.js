/* =====================================================================
   SCHIBELGS · onedrive-config.js (21/12/2026)
   Configuração do acesso ao OneDrive pela internet (iPhone / iPad).
   clientId: o "ID do aplicativo (cliente)" do cadastro feito no portal
   da Microsoft (entra.microsoft.com → Registros de aplicativo).
   Em branco, nada muda: o sistema continua só com a pasta do computador.
   Não é senha: este número pode ficar no arquivo sem problema.
   ===================================================================== */
window.SCHIBELGS_NUVEM_CONFIG = {
  clientId: '66cc38e8-06bd-4dd9-a06d-176e643bebbd', // cadastro 'app' no Diretório Padrão (21/12/2026)
  /* consumers = conta Microsoft pessoal (Outlook/Hotmail ou e-mail próprio) */
  tenant: 'consumers',
  /* caminho a partir da pasta Documentos do OneDrive */
  pasta: '20 - SISTEMA REPRESENTADAS'
};
/* teste no computador (só em localhost): localStorage.schibelgs_nuvem_teste = JSON com campos que substituem os de cima */
try {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('schibelgs_nuvem_teste'))
    Object.assign(window.SCHIBELGS_NUVEM_CONFIG, JSON.parse(localStorage.getItem('schibelgs_nuvem_teste')));
} catch (e) { console.warn('config de teste ignorada', e); }
