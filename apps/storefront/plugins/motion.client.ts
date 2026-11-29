import { REVEAL_SELECTOR, motionEnabled } from '~/utils/visual';

/**
 * Respaldo de las animaciones de aparición para navegadores SIN animation-timeline: view()
 * (las animaciones por scroll en CSS no necesitan JS). Solo en el cliente y solo si el tema tiene
 * movimiento y el usuario no pidió reducirlo:
 *  - lo que ya está en pantalla se marca visible ANTES de activar html.vy-io (sin parpadeo);
 *  - el resto aparece al entrar en el viewport (IntersectionObserver) y deja de observarse.
 * Sin JS o con este plugin desactivado todo el contenido se ve igual (el SSR no oculta nada).
 */
export default defineNuxtPlugin({
  name: 'vy:motion',
  setup(nuxtApp) {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    if (typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: view()')) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const root = document.documentElement;

    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    let queued = false;

    const scan = () => {
      queued = false;
      if (!io) return;
      const vh = window.innerHeight;
      document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR).forEach((el) => {
        if (el.dataset.vyObserved) return;
        el.dataset.vyObserved = '1';
        const r = el.getBoundingClientRect();
        if (r.top < vh && r.bottom > 0) el.classList.add('vy-in');
        else io!.observe(el);
      });
    };
    const queue = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(scan);
    };

    const start = () => {
      if (io) return;
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            e.target.classList.add('vy-in');
            io?.unobserve(e.target);
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
      );
      scan();
      root.classList.add('vy-io');
      mo = new MutationObserver(queue);
      mo.observe(document.body, { childList: true, subtree: true });
    };
    const stop = () => {
      root.classList.remove('vy-io');
      io?.disconnect();
      mo?.disconnect();
      io = null;
      mo = null;
      document.querySelectorAll<HTMLElement>('[data-vy-observed]').forEach((el) => delete el.dataset.vyObserved);
    };
    const sync = () => (motionEnabled(root.dataset.motion, media.matches) ? start() : stop());

    nuxtApp.hook('app:mounted', () => {
      sync();
      media.addEventListener?.('change', sync);
      // El tema (data-motion) puede cambiar en la vista previa del editor o al navegar entre tiendas.
      new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
    });
  },
});
