import { PageShell } from '@/components/layout/PageShell'
import { RenovationNoticeContent } from '@/components/layout/RenovationNoticeContent'
import { Button } from '@/components/ui/Button'
import { useTranslation } from '@/i18n/useTranslation'

export function BookingPage() {
  const { t } = useTranslation()

  return (
    <PageShell
      title={t.booking.pageTitle}
      subtitle={t.renovationNotice.lead}
      titleClassName="font-serif text-2xl uppercase tracking-brand text-charcoal md:text-4xl"
      brandWatermark
    >
      <div className="mx-auto max-w-lg">
        <RenovationNoticeContent />
        <div className="mt-6 text-center">
          <Button href="/" variant="outline" size="md">
            {t.common.backHome}
          </Button>
        </div>
      </div>
    </PageShell>
  )
}
