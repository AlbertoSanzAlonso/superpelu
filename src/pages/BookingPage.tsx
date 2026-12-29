import { useState } from 'react'
import { Link } from 'react-router-dom'
import { brand } from '@/data/content'
import { PageShell } from '@/components/layout/PageShell'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { RenovationNoticeContent } from '@/components/layout/RenovationNoticeContent'
import { BrandWatermark } from '@/components/ui/BrandWatermark'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/ui/Logo'
import { AppointmentForm } from '@/components/booking/AppointmentForm'
import { AddToCalendarButton } from '@/components/booking/AddToCalendarButton'
import { formatChainedAppointmentTimeRange } from '@/lib/booking/combo'
import { formatAppointmentTimeRange } from '@/lib/booking/occupancy'
import { formatDisplayDate } from '@/lib/core/dates'
import { memberNameWithoutKinship } from '@/lib/customer/relationship'
import { RENOVATION_NOTICE_ENABLED } from '@/lib/renovationNotice'
import { useTranslation } from '@/i18n/useTranslation'
import type { Appointment } from '@/types/booking'
import { typography } from '@/styles/typography'

type BookingConfirmation = {
  appointments: Appointment[]
  manageUrl?: string | null
}

export function BookingPage() {
  const { t, locale } = useTranslation()
  const [confirmed, setConfirmed] = useState<BookingConfirmation | null>(null)

  if (RENOVATION_NOTICE_ENABLED) {
    return (
      <div className="relative flex min-h-dvh flex-col bg-cream">
        <BrandWatermark variant="viewport" />
        <header className="relative z-10 border-b border-gold/20 bg-cream-footer">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:h-16 sm:px-8">
            <Link to="/" className="transition-opacity hover:opacity-80" aria-label={t.nav.homeAria(brand.name)}>
              <Logo size="sm" variant="mark" className="!h-11 !w-11 sm:!h-12 sm:!w-12" />
            </Link>
            <div className="flex items-center gap-4">
              <LanguageSwitcher />
              <Link
                to="/"
                className={`${typography.caption} text-charcoal-muted transition-colors hover:text-gold`}
              >
                {t.common.backHome}
              </Link>
            </div>
          </div>
        </header>

        <main className="relative z-10 flex flex-1 items-center justify-center px-3 py-3 sm:px-6 sm:py-5">
          <div className="w-full max-w-lg">
            <RenovationNoticeContent />
          </div>
        </main>
      </div>
    )
  }

  if (confirmed) {
    const labels = t.booking.summaryLabels
    const primary = confirmed.appointments[0]
    const serviceLabel =
      confirmed.appointments.length === 1
        ? confirmed.appointments[0].serviceName
        : confirmed.appointments.map((apt) => apt.serviceName).join(' · ')
    const scheduleLabel =
      confirmed.appointments.length === 1
        ? formatAppointmentTimeRange(
            primary.serviceId,
            primary.startTime,
            primary.durationMinutes,
            locale,
            { colorGroupRole: primary.colorGroupRole },
          )
        : formatChainedAppointmentTimeRange(
            confirmed.appointments.map((apt) => ({
              id: apt.serviceId,
              durationMinutes: apt.durationMinutes,
            })),
            primary.startTime,
            locale,
          )

    return (
      <PageShell
        title={t.booking.confirmedTitle}
        subtitle={t.booking.confirmedSubtitle}
        brandWatermark
      >
        <div className="mx-auto max-w-lg border border-gold/25 bg-cream/35 p-10 text-center backdrop-blur-[2px]">
          <p className={`${typography.body} mb-6`}>{t.booking.confirmedBody}</p>
          <dl className={`${typography.body} space-y-3 text-left`}>
            <div>
              <dt className={typography.label}>
                {confirmed.appointments.length === 1 ? labels.service : labels.services}
              </dt>
              <dd>{serviceLabel}</dd>
            </div>
            {primary.staffName && (
              <div>
                <dt className={typography.label}>{labels.staff}</dt>
                <dd>{primary.staffName}</dd>
              </div>
            )}
            <div>
              <dt className={typography.label}>{labels.date}</dt>
              <dd className="capitalize">{formatDisplayDate(primary.date, locale)}</dd>
            </div>
            <div>
              <dt className={typography.label}>{labels.schedule}</dt>
              <dd>{scheduleLabel}</dd>
            </div>
            <div>
              <dt className={typography.label}>{labels.name}</dt>
              <dd>{memberNameWithoutKinship(primary.customerName)}</dd>
            </div>
          </dl>
          <div className="mt-10 space-y-4">
            <AddToCalendarButton appointment={primary} />
            {confirmed.manageUrl ? (
              <Button href={confirmed.manageUrl} variant="outline" size="md" className="w-full">
                {t.booking.manageAppointment}
              </Button>
            ) : null}
            <div className="flex flex-col gap-4 sm:flex-row sm:justify-center">
              <Button href="/" variant="outline" size="md">
                {t.common.home}
              </Button>
              <Button href="/reservar" variant="outline" size="md">
                {t.booking.newAppointment}
              </Button>
            </div>
          </div>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell
      title={t.booking.pageTitle}
      subtitle={t.booking.pageSubtitle}
      titleClassName="font-serif text-2xl uppercase tracking-brand text-charcoal md:text-4xl"
      subtitleClassName="hidden md:block"
      brandWatermark
    >
      <AppointmentForm
        onConfirmed={(appointment, appointments, manageUrl) => {
          setConfirmed({
            appointments: appointments?.length ? appointments : [appointment],
            manageUrl,
          })
        }}
      />
    </PageShell>
  )
}
