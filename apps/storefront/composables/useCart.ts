import type { DeliveryInput, Quote } from '~/types/api';

/**
 * Carrito por tienda. Estado global (useState) + persistencia en localStorage (solo en el navegador).
 * Los totales SIEMPRE vienen del API (POST /cart/quote).
 */
export function useCart() {
  const slug = useStoreSlug();
  const lines = useState<CartLine[]>('cart:lines', () => []);
  const ready = useState<boolean>('cart:ready', () => false);
  const quote = useState<Quote | null>('cart:quote', () => null);
  const quoting = useState<boolean>('cart:quoting', () => false);
  const quoteError = useState<string | null>('cart:quoteError', () => null);
  const open = useState<boolean>('cart:open', () => false);
  const bump = useState<number>('cart:bump', () => 0);
  const announcement = useState<string>('cart:announce', () => '');
  const { post } = useApi();
  const track = useTrack();

  const count = computed(() => countItems(lines.value));

  function add(line: CartLine, label: string) {
    const next = addLine(lines.value, line);
    if (next === lines.value) {
      announcement.value = `El carrito admite máximo ${MAX_LINES} productos distintos.`;
      return false;
    }
    lines.value = next;
    bump.value++;
    announcement.value = `${label} agregado al carrito. ${countItems(next)} ${countItems(next) === 1 ? 'producto' : 'productos'} en total.`;
    track('ADD_TO_CART');
    return true;
  }

  function setQty(key: string, qty: number) {
    lines.value = setLineQty(lines.value, key, qty);
    announcement.value = qty > 0 ? `Cantidad actualizada a ${qty}.` : 'Producto eliminado del carrito.';
  }

  function remove(key: string) {
    lines.value = removeLine(lines.value, key);
    announcement.value = 'Producto eliminado del carrito.';
  }

  function clear() {
    lines.value = [];
    quote.value = null;
  }

  async function fetchQuote(delivery?: DeliveryInput): Promise<Quote | null> {
    if (!lines.value.length || !slug.value) return null;
    return post<Quote>(`/public/stores/${slug.value}/cart/quote`, {
      items: toApiItems(lines.value),
      ...(delivery ? { delivery } : {}),
    });
  }

  let seq = 0;
  async function refreshQuote() {
    const my = ++seq;
    if (!lines.value.length) {
      quote.value = null;
      quoteError.value = null;
      return;
    }
    quoting.value = true;
    try {
      const q = await fetchQuote();
      if (my === seq) {
        quote.value = q;
        quoteError.value = null;
      }
    } catch (e) {
      if (my === seq) quoteError.value = apiError(e, 'No pudimos calcular el total. Revisa tu carrito.').messages.join(' ');
    } finally {
      if (my === seq) quoting.value = false;
    }
  }

  return { slug, lines, ready, quote, quoting, quoteError, open, bump, announcement, count, add, setQty, remove, clear, fetchQuote, refreshQuote };
}

/** Se llama UNA vez en el layout de la tienda: carga/guarda en localStorage y sincroniza pestañas. */
export function useCartPersistence() {
  const cart = useCart();
  if (import.meta.server) return cart;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const key = () => cartStorageKey(cart.slug.value);

  const load = () => {
    try {
      cart.lines.value = parseStoredCart(localStorage.getItem(key()));
    } catch {
      cart.lines.value = [];
    }
    cart.ready.value = true;
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === key()) cart.lines.value = parseStoredCart(e.newValue);
  };

  onMounted(() => {
    load();
    window.addEventListener('storage', onStorage);
  });
  onBeforeUnmount(() => window.removeEventListener('storage', onStorage));

  watch(cart.slug, (s, old) => {
    if (s && s !== old) load();
  });

  watch(
    cart.lines,
    (lines) => {
      if (!cart.ready.value) return;
      try {
        if (lines.length) localStorage.setItem(key(), serializeCart(lines));
        else localStorage.removeItem(key());
      } catch {
        /* almacenamiento bloqueado: el carrito vive solo en memoria */
      }
      clearTimeout(timer);
      timer = setTimeout(() => cart.refreshQuote(), 250);
    },
    { deep: true },
  );
  return cart;
}
