import { useState } from 'react'
import {
  CustomerAppointmentHistoryModal,
  customerHistoryModalTitle,
} from '@/components/customers/CustomerAppointmentHistoryModal'
import { AppointmentCustomerFields } from '@/components/agenda/AppointmentCustomerFields'
import { AppointmentMembersField } from '@/components/agenda/AppointmentMembersField'
import type { AppointmentDraft } from '@/components/agenda/staff/types'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Input'
import { formatCustomerDisplayName } from '@/lib/customer/name'
import { typography } from '@/styles/typography'

type Props = {
  draft: AppointmentDraft
  customerRegistered: boolean
  showCustomerHistory?: boolean
  adminToken?: string
  onDraftChange: (patch: Partial<AppointmentDraft>) => void
  onCustomerRegisteredChange?: (registered: boolean, reviewRequestSentAt?: string | null) => void
  guestWithoutProfile?: boolean
  onCustomerLocaleTouched?: () => void
}

export function AppointmentClientPanelEdit({
  draft,
  customerRegistered,
  showCustomerHistory,
  adminToken,
  onDraftChange,
  guestWithoutProfile = false,
  onCustomerLocaleTouched,
}: Props) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const phone = draft.customerPhone
  const multiTreatment = draft.serviceIds.filter(Boolean).length > 1
  const titularName = formatCustomerDisplayName(draft.customerFirstName, draft.customerLastName)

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

  return (
    <div className="space-y-3 rounded-lg border border-gold/20 bg-charcoal/[0.04] p-4">
      <p className={`${typography.label} text-gold`}>
        {customerRegistered ? 'Datos del cliente' : 'Datos del cliente en esta cita'}
      </p>
      <AppointmentCustomerFields
        draft={draft}
        onDraftChange={onDraftChange}
        compact
        phoneLabel="Móvil"
        guestWithoutProfile={guestWithoutProfile}
        hideMembers
        onCustomerLocaleTouched={onCustomerLocaleTouched}
      />
      {(!guestWithoutProfile || Boolean(phone.trim())) && (
        <AppointmentMembersField
          titularName={titularName}
          titularFirstName={draft.customerFirstName}
          members={draft.householdMembers ?? []}
          phone={phone}
          adminToken={adminToken}
          compact
          multiTreatment={multiTreatment}
          onChange={handleMembersChange}
        />
      )}
      <Textarea
        label="Observaciones de la cita"
        rows={2}
        value={draft.notes}
        onChange={(e) => onDraftChange({ notes: e.target.value })}
        className="!px-3 !py-2"
      />
      {showCustomerHistory && phone && adminToken && (
        <div className="border-t border-gold/15 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => setHistoryOpen(true)}
          >
            Historial de citas del cliente
          </Button>
          <CustomerAppointmentHistoryModal
            open={historyOpen}
            adminToken={adminToken}
            phone={phone}
            customerLabel={customerHistoryModalTitle(
              draft.customerFirstName,
              draft.customerLastName,
            )}
            onClose={() => setHistoryOpen(false)}
          />
        </div>
      )}
    </div>
  )
}
