// Step 1, after upload: a compact profile card you can correct.
// Skills are editable chips, preferences are toggles. Changes save automatically.
import { useState } from 'react'
import type { CandidateProfile, Preferences } from '../types'
import ChipInput from './ChipInput'
import Toggle from './Toggle'
import './ProfileEditor.css'

interface Props {
  fileName: string
  profile: CandidateProfile
  onChange: (profile: CandidateProfile) => void
  onReplace: () => void
  onForget: () => void
  /** Play the small "upload done" animation */
  justUploaded: boolean
}

export default function ProfileEditor({ fileName, profile, onChange, onReplace, onForget, justUploaded }: Props) {
  const [editing, setEditing] = useState(false)

  const set = <K extends keyof CandidateProfile>(key: K, value: CandidateProfile[K]) => onChange({ ...profile, [key]: value })
  const setPref = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    onChange({ ...profile, preferences: { ...profile.preferences, [key]: value } })

  const meta = [
    profile.yearsOfExperience ? `${profile.yearsOfExperience} years` : null,
    profile.location || null,
    profile.hasDegree ? 'Degree' : 'No degree listed',
  ].filter(Boolean)

  return (
    <div className={`profile${justUploaded ? ' profile--fresh' : ''}`}>
      <div className="profile__head">
        {justUploaded && (
          <p className="profile__ok" role="status">
            <span className="profile__ok-icon" aria-hidden="true">✓</span> Resume read. Check the details below.
          </p>
        )}
        <h3 className="profile__name">
          <span className="profile__name-mark">{profile.name || 'Your profile'}</span>
        </h3>
        {profile.headline && <p className="profile__headline">{profile.headline}</p>}
        <p className="profile__meta">{meta.join(' · ')}</p>
        <p className="profile__source">
          Read from <strong>{fileName}</strong>. Check it and fix anything that looks wrong.
        </p>
        <div className="profile__actions">
          <button className="btn btn--secondary" type="button" aria-expanded={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? 'Done editing' : 'Edit details'}
          </button>
          <button className="btn btn--text" type="button" onClick={onReplace}>
            Replace resume
          </button>
          <button className="btn btn--text profile__forget" type="button" onClick={onForget}>
            Forget
          </button>
        </div>
        <div className="collapse" data-open={editing}>
          <div inert={!editing}>
            <div className="profile__details">
              <Field label="Name" value={profile.name} onChange={(v) => set('name', v)} />
              <Field label="Headline" value={profile.headline} onChange={(v) => set('headline', v)} />
              <div className="profile__row">
                <Field
                  label="Years of experience"
                  type="number"
                  value={String(profile.yearsOfExperience)}
                  onChange={(v) => set('yearsOfExperience', Math.max(0, Number(v) || 0))}
                />
                <Field label="Location" value={profile.location} onChange={(v) => set('location', v)} />
              </div>
              <Field label="Education" value={profile.education} onChange={(v) => set('education', v)} />
              <Toggle label="I have a degree" checked={profile.hasDegree} onChange={(v) => set('hasDegree', v)} />
            </div>
          </div>
        </div>
      </div>

      <ChipInput label="Strong skills, used at work" tone="strong" values={profile.strongSkills} onChange={(v) => set('strongSkills', v)} placeholder="Add skill" />
      <ChipInput label="Basic skills, mentioned only" tone="basic" values={profile.basicSkills} onChange={(v) => set('basicSkills', v)} placeholder="Add skill" />

      <div className="profile__prefs">
        <p className="profile__prefs-title">Job preferences</p>
        <ChipInput label="Preferred locations" values={profile.preferences.locations} onChange={(v) => setPref('locations', v)} placeholder="Add city" />
        <Toggle label="Avoid night shifts" checked={profile.preferences.avoidNightShifts} onChange={(v) => setPref('avoidNightShifts', v)} />
        <Toggle label="Product companies only" description="Flag service and outsourcing companies" checked={profile.preferences.productCompaniesOnly} onChange={(v) => setPref('productCompaniesOnly', v)} />
        <Field
          label="Skip roles asking for more than (years)"
          type="number"
          value={String(profile.preferences.maxYearsRequired)}
          onChange={(v) => setPref('maxYearsRequired', Math.max(0, Number(v) || 0))}
        />
      </div>

    </div>
  )
}

function Field({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'number' }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input className="input" type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 0.5 : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
