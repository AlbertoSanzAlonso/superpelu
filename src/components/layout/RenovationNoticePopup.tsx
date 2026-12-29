import { useCallback, useEffect, useId, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { RenovationNoticeContent } from '@/components/layout/RenovationNoticeContent'
import { SocialIcon } from '@/components/ui/SocialIcon'
import { useTranslation } from '@/i18n/useTranslation'
import {
  isRenovationNoticeDismissedInSession,
  markRenovationNoticeDismissedInSession,
  RENOVATION_NOTICE_EVENT,
  shouldShowRenovationNoticeOnPath,
} from '@/lib/renovationNotice'

export function RenovationNoticePopup() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const titleId = useId()

  const isPublicPath = shouldShowRenovationNoticeOnPath(pathname)
  const isBookingPath = pathname === '/reservar' || pathname.startsWith('/reservar/')

  const [open, setOpen] = useState(false)

  // Auto-mostrar en páginas públicas (salvo /reservar, donde ya está incrustado en página completa)
  useEffect(() => {
    if (!isPublicPath || isBookingPath) {
      setOpen(false)
      return
    }
    if (!isRenovationNoticeDismissedInSession()) {
      setOpen(true)
    }
  }, [isPublicPath, isBookingPath])

  // Escuchar apertura explícita (ej. al pulsar en cualquier botón de "Reservar" o en la pestaña fija)
  useEffect(() => {
    const handleOpen = () => {
      setOpen(true)
    }
    window.addEventListener(RENOVATION_NOTICE_EVENT, handleOpen)
    return () => window.removeEventListener(RENOVATION_NOTICE_EVENT, handleOpen)
  }, [])

  const handleClose = useCallback(() => {
    markRenovationNoticeDismissedInSession()
    setOpen(false)
  }, [])

  useEffect(() => {
    if (!open) return

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose()
    }

    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, handleClose])

  if (!isPublicPath) return null

  return (
    <>
      {/* Botón / pestaña flotante fija cuando el pop-up está cerrado (fuera de /reservar) */}
      {!open && !isBookingPath && (
        <div className="fixed bottom-4 right-4 z-[75] sm:bottom-6 sm:right-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="ui-rounded group flex cursor-pointer items-center gap-3 border border-gold/55 bg-cream/95 px-4 py-2.5 text-left shadow-[0_12px_32px_-12px_rgba(44,40,37,0.4)] backdrop-blur-md transition-all duration-300 hover:-translate-y-0.5 hover:border-gold hover:bg-cream hover:shadow-[0_16px_38px_-12px_rgba(184,145,70,0.45)]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-cream shadow-sm">
              <SocialIcon name="whatsapp" className="h-5 w-5 sm:h-6 sm:w-6" />
            </span>
            <span className="flex flex-col">
              <span className="font-sans text-[10px] font-medium uppercase tracking-[0.18em] text-gold-dark">
                {t.renovationNotice.floatingBadge}
              </span>
              <span className="font-serif text-xs uppercase tracking-wider text-charcoal sm:text-sm">
                {t.renovationNotice.floatingCta}
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Modal Pop-up */}
      {open && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-charcoal/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={handleClose}
        >
          <div
            className="scrollbar-premium max-h-[min(94dvh,48rem)] w-full max-w-lg overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <RenovationNoticeContent titleId={titleId} onClose={handleClose} compact />
          </div>
        </div>
      )}
    </>
  )
}
