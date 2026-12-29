import { brand } from '@/data/content'

/**
 * INTERRUPTOR ÚNICO DEL AVISO DE REFORMA / PELUQUERÍA A DOMICILIO.
 * Ponlo en `false` cuando termine la reforma para que toda la web y las reservas online
 * vuelvan automáticamente a su funcionamiento normal.
 */
export const RENOVATION_NOTICE_ENABLED = true

export const RENOVATION_NOTICE_EVENT = 'superpelu:open-renovation-notice'

const PUBLIC_NOTICE_PATHS = ['/', '/salon', '/reservar', '/politica-de-cookies'] as const

const DISMISSED_SESSION_KEY = 'superpelu.renovationNoticeDismissed.2027-01'

export function shouldShowRenovationNoticeOnPath(pathname: string): boolean {
  if (!RENOVATION_NOTICE_ENABLED) return false
  return PUBLIC_NOTICE_PATHS.some(
    (path) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)),
  )
}

export function isRenovationNoticeDismissedInSession(): boolean {
  const storage = (globalThis as { sessionStorage?: Storage }).sessionStorage
  if (!storage) return false
  try {
    return storage.getItem(DISMISSED_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function markRenovationNoticeDismissedInSession(): void {
  const storage = (globalThis as { sessionStorage?: Storage }).sessionStorage
  if (!storage) return
  try {
    storage.setItem(DISMISSED_SESSION_KEY, '1')
  } catch {
    /* ignore storage restrictions */
  }
}

export function openRenovationNotice(): void {
  if (!RENOVATION_NOTICE_ENABLED) {
    const loc = (globalThis as { location?: { href: string } }).location
    if (loc) loc.href = brand.bookingOnline
    return
  }
  if (typeof globalThis.dispatchEvent !== 'function') return
  globalThis.dispatchEvent(new CustomEvent(RENOVATION_NOTICE_EVENT))
}
