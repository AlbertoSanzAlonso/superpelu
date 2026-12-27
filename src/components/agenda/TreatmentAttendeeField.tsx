import { useState } from 'react'
import { Input } from '@/components/ui/Input'
import {
  NEW_MEMBER_ID_PREFIX,
  type HouseholdMemberDraft,
} from '@/components/agenda/staff/types'
import {
  clipMemberRelationship,
  formatMemberAppointmentName,
  formatMemberLabel,
} from '@/lib/customer/relationship'
import { typography } from '@/styles/typography'

const ADD_NEW_OPTION_VALUE = '__add_new_member__'

type Props = {
  value: string
  titularName: string
  titularFirstName: string
  members: HouseholdMemberDraft[]
  onSelectMember: (memberId: string) => void
  onAddAndSelectMember: (member: HouseholdMemberDraft) => void
  selectClassName: string
  compact?: boolean
}

export function TreatmentAttendeeField({
  value,
  titularName,
  titularFirstName,
  members,
  onSelectMember,
  onAddAndSelectMember,
  selectClassName,
  compact = false,
}: Props) {
  const [adding, setAdding] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [relationship, setRelationship] = useState('')
  const [error, setError] = useState('')

  const titularLabel = titularName.trim() ? `Titular · ${titularName.trim()}` : 'Titular'
  const fieldCompact = compact ? '!px-2.5 !py-1.5' : ''

  function handleSelectChange(nextValue: string) {
    if (nextValue === ADD_NEW_OPTION_VALUE) {
      setAdding(true)
      setError('')
      return
    }
    setAdding(false)
    setError('')
    onSelectMember(nextValue)
  }

  function handleCreateMember() {
    const name = firstName.trim()
    const kinship = clipMemberRelationship(relationship)
    if (!name) {
      setError('Indica al menos el nombre')
      return
    }
    if (!kinship) {
      setError('Indica el parentesco')
      return
    }
    const member: HouseholdMemberDraft = {
      id: `${NEW_MEMBER_ID_PREFIX}${crypto.randomUUID()}`,
      firstName: name,
      relationship: kinship,
      attendee: true,
    }
    onAddAndSelectMember(member)
    setFirstName('')
    setRelationship('')
    setError('')
    setAdding(false)
  }

  return (
    <div className="space-y-2">
      <div className="min-w-0">
        <label className={`${typography.label} mb-0.5 block text-[10px]`}>Para</label>
        <select
          value={value}
          onChange={(e) => handleSelectChange(e.target.value)}
          className={selectClassName}
        >
          <option value="">{titularLabel}</option>
          {members.map((member) => {
            const label = titularFirstName.trim()
              ? formatMemberAppointmentName(
                  member.firstName,
                  member.relationship,
                  titularFirstName,
                )
              : formatMemberLabel(member.firstName, member.relationship)
            return (
              <option key={member.id} value={member.id}>
                {label || member.firstName}
              </option>
            )
          })}
          <option value={ADD_NEW_OPTION_VALUE}>+ Añadir miembro…</option>
        </select>
      </div>

      {adding && (
        <div className="space-y-2 rounded border border-gold/25 bg-cream/80 p-2.5">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              label="Nombre del miembro"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className={fieldCompact}
              autoComplete="given-name"
            />
            <Input
              label="Parentesco"
              value={relationship}
              placeholder="hijo, pareja…"
              onChange={(e) => setRelationship(e.target.value)}
              className={fieldCompact}
            />
          </div>
          {error && (
            <p className="text-xs text-red-800" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-rounded cursor-pointer border border-gold bg-gold/10 px-2.5 py-1 text-xs text-charcoal hover:bg-gold/15 focus:outline-none focus:ring-2 focus:ring-gold/40"
              onClick={handleCreateMember}
            >
              Asignar a este tratamiento
            </button>
            <button
              type="button"
              className="ui-rounded cursor-pointer border border-gold/30 px-2.5 py-1 text-xs text-charcoal-muted hover:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
              onClick={() => {
                setAdding(false)
                setError('')
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
