---
name: vendeya-verificar-como-tendero
description: Lista de verificación para probar una pantalla o flujo de VendeYa en el navegador como lo haría un tendero colombiano sin conocimientos técnicos ni contables — claridad, siguiente paso, móvil, errores, números que cuadran y modo sin conexión. Úsalo antes de dar por terminada cualquier funcionalidad con interfaz.
---

# Verificar como tendero

## Preparar
- Local: `docker compose up -d --build` y abre `http://localhost:8088` (panel), `/ops/` (app operativa y POS),
  `/t/<slug>` (tienda). Usuarios demo en `README.md` (solo desarrollo). Reconstruye después de cambiar código.
- Usa un comercio del plan que corresponda y prueba también uno sin la función (debe ver el candado).

## Recorrer
1. **¿Se entiende?** Lee cada título, botón y ayuda como alguien que nunca ha llevado contabilidad. Cambia
   palabras técnicas por sencillas (el término técnico solo en "modo contador").
2. **¿Sabe qué hacer después?** Estados vacíos con el siguiente paso; avisos con botón que lleva a resolver.
3. **¿Los errores ayudan?** Provoca errores comunes (campo vacío, valor en el lado equivocado, sin stock, sin
   datos fiscales). El mensaje debe decir qué pasó y cómo arreglarlo.
4. **¿Cuadran los números?** Compara con otras pantallas: pedidos contra resumen contable (con y sin IVA), caja
   contra arqueo, inventario contra kardex, impuestos contra contabilidad.
5. **Móvil y modo oscuro**: ancho de celular, botones grandes, tablas que se vuelven tarjetas, sin desbordes.
6. **Sin conexión** (POS y app operativa): desactiva la red en el navegador, opera, reconecta y confirma que se
   sincroniza sin duplicar.
7. **Permisos**: entra con un rol limitado (cajero, bodeguero, vendedor) y confirma que no ve ni hace lo que no debe.

## Reportar
Qué probaste, qué funcionó, qué no (con pasos para reproducir) y capturas si es posible. Corrige lo que
encuentres antes de commitear, o déjalo listado como pendiente.
