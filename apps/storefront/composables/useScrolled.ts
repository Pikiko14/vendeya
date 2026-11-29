/**
 * true cuando la página bajó más de `threshold` px (cabeceras flotante y transparente). En SSR es
 * false (estado de arriba del todo); en el cliente usa un listener pasivo con requestAnimationFrame.
 */
export function useScrolled(threshold = 16) {
  const scrolled = ref(false);
  if (import.meta.server) return scrolled;
  let frame = 0;
  const read = () => {
    frame = 0;
    scrolled.value = window.scrollY > threshold;
  };
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(read);
  };
  onMounted(() => {
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
  });
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll);
    if (frame) cancelAnimationFrame(frame);
  });
  return scrolled;
}
