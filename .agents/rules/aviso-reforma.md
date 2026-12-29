---
description: Instrucciones sobre el aviso temporal de reforma / peluquería a domicilio y cómo reactivar las reservas online en un solo paso.
---

# Aviso temporal de reforma y peluquería a domicilio (1 ene – 1 feb 2027)

Actualmente la web pública tiene **activo** el modo de aviso por reforma del salón y servicio de peluquería a domicilio:

- Muestra un pop-up automático al entrar en las páginas públicas (`RenovationNoticePopup.tsx`) y un botón flotante fijo abajo a la derecha cuando se cierra.
- Al pulsar cualquier botón de **"Reservar"** en la web o entrar directamente en `/reservar` (`BookingPage.tsx`), se muestra la tarjeta informativa con los pasos 1-2-3 y botón directo a WhatsApp (`+34 604 808 312`), bloqueando temporalmente el formulario de reserva online.

## Cómo volver al funcionamiento normal de la web (en 1 solo paso)

Cuando el usuario pida quitar el aviso de reforma, reactivar las reservas online o volver a dejar la web como estaba antes:

1. Edita `src/lib/renovationNotice.ts` y cambia el interruptor único:
   ```ts
   export const RENOVATION_NOTICE_ENABLED = false
   ```
   *(actualmente está en `true`)*.

2. Al poner `RENOVATION_NOTICE_ENABLED = false`:
   - Se desactiva el pop-up automático y el botón flotante fijo.
   - Todos los botones de **"Reservar"** vuelven a navegar a `/reservar`.
   - `/reservar` vuelve a renderizar `AppointmentForm` (el calendario y formulario de reservas online).
   - El botón de WhatsApp en `Contact.tsx` vuelve a usar el mensaje estándar del salón (`default`).

Más detalles en `docs/aviso-reforma.md`.
