import { useState } from 'react'
import { AppointmentCustomerFields } from '@/components/agenda/AppointmentCustomerFields'
import { AppointmentMembersField } from '@/components/agenda/AppointmentMembersField'
import { CustomerNotesWarningModal } from '@/components/agenda/CustomerNotesWarningModal'
import { CustomerSearchPicker } from '@/components/customers/CustomerSearchPicker'
import { householdMembersForAppointment, type AppointmentDraft } from '@/components/agenda/staff/types'
import { markCustomerNotesAcknowledged } from '@/lib/agenda/customerNotesWarning'
import { formatCustomerDisplayName } from '@/lib/customer/name'
import { formatPhoneDisplay } from '@/lib/customer/phone'
import { normalizeLocale } from '@/i18n/types'
import type { CustomerDetail } from '@/types/customers'
import { typography } from '@/styles/typography'

const customerEntryActionClass = `${typography.caption} flex w-full cursor-pointer items-center justify-center gap-1.5 border border-gold/30 bg-cream px-3 py-2 text-charcoal transition-colors hover:border-gold hover:bg-gold/10`

const CLEAR_CUSTOMER_PATCH: Partial<AppointmentDraft> = {
  customerFirstName: '',
  customerLastName: '',
  customerPhone: '',
  customerEmail: '',
  customerNotes: '',
  customerLocale: 'es',
  householdMembers: [],
  serviceMemberIds: [],
}

function customerToDraftPatch(customer: CustomerDetail['customer']): Partial<AppointmentDraft> {
  return {
    customerFirstName: customer.firstName,
    customerLastName: customer.lastName,
    customerPhone: customer.phone,
    customerEmail: customer.email ?? '',
    customerNotes: customer.notes ?? '',
    customerLocale: normalizeLocale(customer.locale),
    householdMembers: householdMembersForAppointment(customer.members ?? [], null),
    serviceMemberIds: [],
  }
}

type Props = {
  adminToken: string
  draft: AppointmentDraft
  onDraftChange: (patch: Partial<AppointmentDraft>) => void
  compact?: boolean
  onCustomerLocaleTouched?: () => void
}

export function AppointmentCustomerEntry({
  adminToken,
  draft,
  onDraftChange,
  compact = false,
  onCustomerLocaleTouched,
}: Props) {
  const [mode, setMode] = useState<'search' | 'manual'>('search')
  const [notesWarning, setNotesWarning] = useState<string | null>(null)

  const selectedLabel = formatCustomerDisplayName(
    draft.customerFirstName,
    draft.customerLastName,
  )
  const hasSelection = Boolean(draft.customerPhone.trim() || selectedLabel.trim())
  const multiTreatment = draft.serviceIds.filter(Boolean).length > 1

  function handleMembersChange(
    householdMembers: AppointmentDraft['householdMembers'],
    deletedMemberId?: string,
  ) {
    if (deletedMemberId) {
      const nextServiceMemberIds = draft.serviceMemberIds.map((id) =>
        id === deletedMemberId ? '' : id,
      )
      onDraftChange({ householdMembers, serviceMemberIds: nextServiceMemberIds })
      return
    }
    if (!multiTreatment) {
      const attendee = householdMembers.find((m) => m.attendee)
      const nextServiceMemberIds =
        draft.serviceIds.length > 0
          ? draft.serviceIds.map((_, i) => (i === 0 ? (attendee?.id ?? '') : ''))
          : attendee
            ? [attendee.id]
            : []
      onDraftChange({ householdMembers, serviceMemberIds: nextServiceMemberIds })
      return
    }
    onDraftChange({ householdMembers })
  }

  function selectExisting(customer: CustomerDetail['customer']) {
    onDraftChange(customerToDraftPatch(customer))
    const notes = customer.notes?.trim()
    if (notes) setNotesWarning(notes)
  }

  function openManual() {
    onDraftChange(CLEAR_CUSTOMER_PATCH)
    setMode('manual')
  }

  function openSearch() {
    setMode('search')
    onDraftChange(CLEAR_CUSTOMER_PATCH)
  }

  function clearSelection() {
    onDraftChange(CLEAR_CUSTOMER_PATCH)
  }

  if (mode === 'search') {
    return (
      <div className="space-y-3">
        {hasSelection ? (
          <div
            className={`${typography.caption} flex items-start gap-2 rounded border border-gold/20 bg-charcoal/[0.04] px-3 py-2 text-charcoal`}
          >
            <p className="min-w-0 flex-1">
              <span className="font-medium">{selectedLabel || 'Cliente'}</span>
              {draft.customerPhone.trim() && (
                <span className="tabular-nums text-charcoal-muted">
                  {' '}
                  · {formatPhoneDisplay(draft.customerPhone)}
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={clearSelection}
              className="shrink-0 border border-gold/30 px-2 py-1 text-sm leading-none text-charcoal-muted transition-colors hover:border-gold hover:text-charcoal"
              aria-label="Quitar cliente seleccionado"
              title="Quitar cliente seleccionado"
            >
              ✕
            </button>
          </div>
        ) : null}
        {hasSelection && (
          <AppointmentMembersField
            titularName={selectedLabel}
            titularFirstName={draft.customerFirstName}
            members={draft.householdMembers ?? []}
            phone={draft.customerPhone}
            adminToken={adminToken}
            compact={compact}
            multiTreatment={multiTreatment}
            onChange={handleMembersChange}
          />
        )}
        {!hasSelection && (
          <>
            <CustomerSearchPicker adminToken={adminToken} onSelect={selectExisting} />
            <button type="button" onClick={openManual} className={customerEntryActionClass}>
              <span className="text-base leading-none text-gold">+</span>
              Añadir cliente nuevo
            </button>
          </>
        )}
        <CustomerNotesWarningModal
          open={notesWarning != null}
          notes={notesWarning ?? ''}
          onAccept={() => {
            if (notesWarning) {
              markCustomerNotesAcknowledged(draft.customerPhone, notesWarning)
            }
            setNotesWarning(null)
          }}
        />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={openSearch} className={customerEntryActionClass}>
        <span className="text-base leading-none text-gold" aria-hidden>
          ←
        </span>
        Buscar cliente existente
      </button>
      <AppointmentCustomerFields
        draft={draft}
        onDraftChange={onDraftChange}
        compact={compact}
        allowOptionalPhone
        hideMembers
        onCustomerLocaleTouched={onCustomerLocaleTouched}
      />
      <AppointmentMembersField
        titularName={selectedLabel}
        titularFirstName={draft.customerFirstName}
        members={draft.householdMembers ?? []}
        phone={draft.customerPhone}
        adminToken={adminToken}
        compact={compact}
        multiTreatment={multiTreatment}
        onChange={handleMembersChange}
      />
      <CustomerNotesWarningModal
        open={notesWarning != null}
        notes={notesWarning ?? ''}
        onAccept={() => {
          if (notesWarning) {
            markCustomerNotesAcknowledged(draft.customerPhone, notesWarning)
          }
          setNotesWarning(null)
        }}
      />
    </div>
  )
}
