// Aplica el tema antes del primer pintado (archivo externo para no requerir 'unsafe-inline' en la CSP).
(function () {
  try {
    var t = localStorage.getItem('vy-ops-theme');
    var dark = t === 'dark' || ((!t || t === 'system') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {
    /* almacenamiento bloqueado: se usa el tema claro */
  }
})();
