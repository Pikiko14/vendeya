/**
 * Impresión de la tirilla: fija el ancho del papel con `@page` y deja visible solo la copia
 * teletransportada a <body> (`.pos-print-root`, ver main.css).
 */
const WIDTH_KEY = 'vy-pos-receipt-width';

export type ReceiptWidth = '80' | '58';

export function readReceiptWidth(): ReceiptWidth {
  try {
    return localStorage.getItem(WIDTH_KEY) === '58' ? '58' : '80';
  } catch {
    return '80';
  }
}

export function saveReceiptWidth(w: ReceiptWidth) {
  try {
    localStorage.setItem(WIDTH_KEY, w);
  } catch {
    /* sin almacenamiento */
  }
}

export function printReceipt(width: ReceiptWidth) {
  const html = document.documentElement;
  document.getElementById('pos-page-size')?.remove();
  const style = document.createElement('style');
  style.id = 'pos-page-size';
  style.textContent = `@page { size: ${width}mm auto; margin: 0; }`;
  document.head.appendChild(style);
  html.classList.add('pos-printing');
  let timer: ReturnType<typeof setTimeout> | null = null;
  const done = () => {
    html.classList.remove('pos-printing');
    window.removeEventListener('afterprint', done);
    if (timer) clearTimeout(timer);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Algunos navegadores no disparan afterprint (impresión silenciosa en kiosco).
  timer = setTimeout(done, 60_000);
}
