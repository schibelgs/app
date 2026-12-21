/* =====================================================================
   SCHIBELGS · Carmen's · 09-carmens-celular.js (21/12/2026, pedido do usuário)
   No celular a lista de pacientes fica em cima e a ficha embaixo
   (css/adaptativo.css). Ao tocar num paciente da lista, a tela desce
   sozinha até a ficha. No computador não faz nada.
   ===================================================================== */
(function () {
  'use strict';
  const celular = window.matchMedia('(max-width: 720px)');
  document.addEventListener('click', (ev) => {
    if (!celular.matches || !ev.target.closest('.patient-item')) return;
    setTimeout(() => {
      const ficha = document.getElementById('detailPane');
      if (ficha) ficha.scrollIntoView({ block: 'start' });
    }, 250); // depois que a ficha termina de abrir
  }, true); // fase de captura: a lista pode parar o clique antes de chegar aqui
})();
