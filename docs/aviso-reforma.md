# Aviso temporal de reforma y peluquería a domicilio (Enero 2027)

Actualmente la web muestra un pop-up automático, un botón flotante fijo y bloquea temporalmente las reservas online en `/reservar` para redirigir las citas a WhatsApp (`+34 604 808 312`).

---

## Cómo volver a dejar la web exactamente como estaba antes (en 1 paso)

1. Abre el archivo `src/lib/renovationNotice.ts`.
2. Cambia esta línea:

```ts
export const RENOVATION_NOTICE_ENABLED = true
```

por:

```ts
export const RENOVATION_NOTICE_ENABLED = false
```

3. Guarda, haz commit y sube a GitHub:

```bash
git add src/lib/renovationNotice.ts
git commit -m "chore(web): desactivar aviso de reforma y reactivar reserva online"
git push origin main
```

Al poner `RENOVATION_NOTICE_ENABLED = false`:
- Desaparece el pop-up automático y el botón flotante fijo.
- Todos los botones de **"Reservar"** vuelven a llevar a `/reservar`.
- La página `/reservar` vuelve a mostrar el calendario y formulario normal de citas online.
- El mensaje de WhatsApp de la sección de contacto vuelve al texto estándar del salón.
