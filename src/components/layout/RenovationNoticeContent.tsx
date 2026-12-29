import { whatsappUrl } from '@/i18n/helpers'
import { useTranslation } from '@/i18n/useTranslation'
import { BrandWatermark } from '@/components/ui/BrandWatermark'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/ui/Logo'
import { SocialIcon } from '@/components/ui/SocialIcon'
import { typography } from '@/styles/typography'

type RenovationNoticeContentProps = {
  titleId?: string
  onClose?: () => void
  compact?: boolean
}

export function RenovationNoticeContent({
  titleId,
  onClose,
  compact = false,
}: RenovationNoticeContentProps) {
  const { t, locale } = useTranslation()
  const notice = t.renovationNotice
  const waHref = whatsappUrl(locale, 'homeService')

  return (
    <div className="relative overflow-hidden border border-gold/35 bg-cream shadow-[0_24px_60px_-20px_rgba(44,40,37,0.32)]">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-gold to-transparent"
        aria-hidden
      />
      <BrandWatermark variant="banner" className="opacity-[0.06]" />

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="ui-rounded absolute right-3 top-3 z-20 flex h-9 w-9 cursor-pointer items-center justify-center border border-gold/35 bg-cream/90 text-sm text-charcoal-muted backdrop-blur-sm transition-colors hover:border-gold hover:text-gold"
          aria-label={t.common.close}
        >
          ✕
        </button>
      )}

      <div className={`relative z-10 px-5 pt-6 pb-5 text-center sm:px-8 ${compact ? 'sm:pt-6' : 'sm:pt-7'}`}>
        <div className="mb-2 flex justify-center">
          <Logo size="sm" variant="mark" className="h-12 w-12" />
        </div>

        <p className={`${typography.label} mb-1.5 tracking-[0.22em] text-[11px]`}>
          {notice.eyebrow}
        </p>

        <h2
          id={titleId}
          className="font-serif text-2xl uppercase tracking-wide text-charcoal sm:text-3xl"
        >
          {notice.title}
        </h2>

        <p className="font-script -mt-0.5 text-2xl text-gold sm:text-3xl">
          {notice.scriptSubtitle}
        </p>

        <div className="mx-auto mt-3 inline-block border-y border-gold/30 bg-cream-dark/70 px-4 py-1.5">
          <p className="font-serif text-xs font-semibold uppercase tracking-[0.14em] text-charcoal sm:text-sm">
            {notice.dates}
          </p>
        </div>

        <p className={`${typography.body} mx-auto mt-2.5 max-w-md font-medium text-charcoal`}>
          {notice.lead}
        </p>
      </div>

      <div className="relative z-10 border-y border-gold/25 bg-charcoal/5">
        <img
          src="/images/peluqueria-a-domicilio.webp"
          alt={notice.imageAlt}
          className="h-36 w-full object-cover object-center sm:h-44"
          loading="eager"
          decoding="async"
        />
      </div>

      <div className="relative z-10 px-5 pt-5 pb-6 sm:px-8 sm:pb-7">
        <ol className="mx-auto max-w-md space-y-3 text-left">
          {notice.steps.map((step, index) => (
            <li key={step} className="flex items-start gap-3.5">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gold/50 bg-cream-dark font-serif text-sm font-semibold text-gold-dark"
                aria-hidden
              >
                {index + 1}
              </span>
              <span className="border-l border-gold/30 pl-3 pt-0.5 font-sans text-xs font-normal leading-relaxed text-charcoal sm:text-sm">
                {step}
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-6 border-t border-gold/20 pt-5 text-center">
          <p className="font-serif text-xs font-semibold uppercase tracking-[0.18em] text-gold-dark sm:text-sm">
            {notice.whatsappOnly}
          </p>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center justify-center gap-2.5 font-serif text-xl tracking-wider text-charcoal transition-colors hover:text-gold-dark sm:text-2xl"
          >
            <SocialIcon name="whatsapp" className="h-6 w-6 shrink-0 text-gold sm:h-7 sm:w-7" />
            <span>{notice.whatsappPhone}</span>
          </a>

          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              variant="solid"
              size="md"
              className="w-full sm:w-auto"
            >
              <SocialIcon name="whatsapp" className="mr-2.5 h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
              {notice.ctaWhatsApp}
            </Button>
            {onClose && (
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={onClose}
                className="w-full sm:w-auto"
              >
                {notice.closeNotice}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
