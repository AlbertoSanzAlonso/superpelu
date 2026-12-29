import { whatsappUrl } from '@/i18n/helpers'
import { useTranslation } from '@/i18n/useTranslation'
import { BrandWatermark } from '@/components/ui/BrandWatermark'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/ui/Logo'
import { SocialIcon } from '@/components/ui/SocialIcon'

type RenovationNoticeContentProps = {
  titleId?: string
  onClose?: () => void
}

export function RenovationNoticeContent({
  titleId,
  onClose,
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
      <BrandWatermark variant="banner" className="opacity-[0.05]" />

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="ui-rounded absolute right-2.5 top-2.5 z-20 flex h-8 w-8 cursor-pointer items-center justify-center border border-gold/35 bg-cream/90 text-xs text-charcoal-muted backdrop-blur-sm transition-colors hover:border-gold hover:text-gold sm:right-3 sm:top-3 sm:h-9 sm:w-9 sm:text-sm"
          aria-label={t.common.close}
        >
          ✕
        </button>
      )}

      {/* Cabecera compacta */}
      <div className="relative z-10 px-4 pt-3.5 pb-1.5 text-center sm:px-7 sm:pt-4 sm:pb-2">
        <div className="mb-1 flex items-center justify-center gap-2">
          <Logo size="sm" variant="mark" className="!h-7 !w-7 sm:!h-8 sm:!w-8" />
          <p className="font-sans text-[10px] uppercase tracking-[0.2em] text-gold">
            {notice.eyebrow}
          </p>
        </div>

        <h2
          id={titleId}
          className="font-serif text-lg leading-tight uppercase tracking-wide text-charcoal sm:text-2xl"
        >
          {notice.title}
        </h2>

        <p className="font-script -mt-0.5 text-xl leading-tight text-gold sm:text-2xl">
          {notice.scriptSubtitle}
        </p>

        <div className="mx-auto mt-1.5 inline-block border-y border-gold/30 bg-cream-dark/70 px-3 py-1">
          <p className="font-serif text-[11px] font-semibold uppercase tracking-[0.12em] text-charcoal sm:text-xs">
            {notice.dates}
          </p>
        </div>

        <p className="mx-auto mt-1.5 max-w-md font-sans text-xs font-medium leading-snug text-charcoal sm:text-sm">
          {notice.lead}
        </p>
      </div>

      {/* Franja fotográfica con bordes curvos dorados como en el cartel original */}
      <div className="relative z-10 overflow-hidden bg-charcoal/5">
        <img
          src="/images/peluqueria-a-domicilio.webp"
          alt={notice.imageAlt}
          className="block h-28 w-full object-cover object-center sm:h-32 md:h-36"
          loading="eager"
          decoding="async"
        />

        {/* Onda curva superior */}
        <svg
          viewBox="0 0 1000 54"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute -top-px left-0 h-4 w-full sm:h-5"
        >
          <path
            d="M0,0 L1000,0 L1000,18 C870,50 740,34 620,14 C500,-4 350,48 210,36 C110,27 45,10 0,24 Z"
            className="fill-cream"
          />
          <path
            d="M0,24 C45,10 110,27 210,36 C350,48 500,-4 620,14 C740,34 870,50 1000,18"
            fill="none"
            className="stroke-gold"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Onda curva inferior */}
        <svg
          viewBox="0 0 1000 54"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px left-0 h-4 w-full sm:h-5"
        >
          <path
            d="M0,54 L1000,54 L1000,14 C820,4 640,26 480,32 C300,38 140,14 0,40 Z"
            className="fill-cream"
          />
          <path
            d="M0,40 C140,14 300,38 480,32 C640,26 820,4 1000,14"
            fill="none"
            className="stroke-gold"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      {/* Pasos + CTA WhatsApp */}
      <div className="relative z-10 px-4 pt-2 pb-3.5 sm:px-7 sm:pt-3 sm:pb-5">
        <ol className="mx-auto max-w-md space-y-2 text-left sm:space-y-2.5">
          {notice.steps.map((step, index) => (
            <li key={step} className="flex items-center gap-2.5 sm:gap-3">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/50 bg-cream-dark font-serif text-xs font-semibold text-gold-dark sm:h-6.5 sm:w-6.5"
                aria-hidden
              >
                {index + 1}
              </span>
              <span className="border-l border-gold/30 pl-2.5 font-sans text-xs font-normal leading-snug text-charcoal sm:text-[13px]">
                {step}
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-3.5 border-t border-gold/20 pt-3 text-center sm:mt-4 sm:pt-3.5">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
            <p className="font-serif text-[11px] font-semibold uppercase tracking-[0.15em] text-gold-dark sm:text-xs">
              {notice.whatsappOnly}
            </p>
            <span className="hidden text-gold/40 sm:inline" aria-hidden>
              ·
            </span>
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 font-serif text-base font-medium tracking-wider text-charcoal transition-colors hover:text-gold-dark sm:text-lg"
            >
              <SocialIcon name="whatsapp" className="h-5 w-5 shrink-0 text-gold" />
              <span>{notice.whatsappPhone}</span>
            </a>
          </div>

          <div className="mt-3 flex flex-row items-center justify-center gap-2.5">
            <Button
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              variant="solid"
              size="sm"
              className="flex-1 !px-4 !py-2.5 sm:flex-initial sm:!px-6"
            >
              <SocialIcon name="whatsapp" className="mr-2 h-5 w-5 shrink-0" />
              {notice.ctaWhatsApp}
            </Button>
            {onClose && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="!px-4 !py-2.5 sm:!px-6"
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
