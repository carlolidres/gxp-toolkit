import { useMemo, useState } from 'react'

import {
  PROFILE_ENTRY_FIELDS,
  profileTemplateLines,
  templateCellValue,
  type ProfileTemplate,
  type ProfileTemplateField,
} from '../../features/cpv/profileTemplate'
import type { ProfileBatchEntry } from '../../features/cpv/productProfileWorkbook'

export function ProfileTemplateDialog({
  title,
  initial,
  batches,
  onClose,
  onApply,
}: {
  title: string
  initial: ProfileTemplate
  batches: ProfileBatchEntry[]
  onClose: () => void
  onApply: (template: ProfileTemplate) => void
}) {
  const [template, setTemplate] = useState(initial)
  const lines = useMemo(() => profileTemplateLines(batches), [batches])
  const rows = template.axis === 'rows'

  function updateField(id: string, patch: Partial<ProfileTemplateField>) {
    setTemplate((current) => ({
      ...current,
      fields: current.fields.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }))
  }

  function addField() {
    setTemplate((current) => ({
      ...current,
      fields: [...current.fields, { id: `col-${Date.now().toString(36)}`, label: rows ? 'Row' : 'Column', source: '' }],
    }))
  }

  function removeField(id: string) {
    setTemplate((current) => current.fields.length < 2 ? current : { ...current, fields: current.fields.filter((item) => item.id !== id) })
  }

  function editManual(key: string, value: string) {
    setTemplate((current) => ({ ...current, manual: { ...current.manual, [key]: value } }))
  }

  function fieldHead(item: ProfileTemplateField) {
    return (
      <div className="eq-template-head">
        <input aria-label={`${item.label} heading`} value={item.label} onChange={(event) => updateField(item.id, { label: event.target.value })} />
        <select aria-label={`${item.label} source`} value={item.source} onChange={(event) => updateField(item.id, { source: event.target.value as ProfileTemplateField['source'] })}>
          <option value="">Type in</option>
          {PROFILE_ENTRY_FIELDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="button" aria-label={`Remove ${item.label}`} onClick={() => removeField(item.id)}>×</button>
      </div>
    )
  }

  function manualCell(lineKey: string, item: ProfileTemplateField, lineIndex: number) {
    const line = lines[lineIndex]
    const value = templateCellValue(template, line, item)
    if (item.source) return <span className="eq-template-locked">{value}</span>
    return (
      <input
        aria-label={`${item.label} ${line.values.uniqueBatchNo || lineIndex + 1}`}
        value={template.manual[`${line.key}|${item.id}`] ?? value}
        onChange={(event) => editManual(`${lineKey}|${item.id}`, event.target.value)}
      />
    )
  }

  return (
    <>
      <div className="eq-profile-backdrop" />
      <form
        className="eq-profile-dialog eq-batch-dialog eq-batch-entry"
        role="dialog"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault()
          onApply(template)
        }}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}
      >
        <div className="eq-batch-freeze">
          <div className="eq-batch-freeze-bar">
            <header className="flex flex-col gap-1">
              <h2>{title}</h2>
              <p className="m-0 text-sm text-slate-500">Choose Columns or Rows. A heading set to an entry field fills from Raw Material. The other cells stay editable. This template is saved for this product only.</p>
            </header>
            <div className="eq-profile-dialog-actions">
              <button type="button" className="eq-batch-cancel" onClick={onClose}>Close</button>
              <button type="submit" className="eq-batch-save">Apply</button>
            </div>
          </div>
          <div className="eq-batch-tabs">
            <button type="button" className={rows ? 'eq-batch-tab' : 'eq-batch-tab is-selected'} onClick={() => setTemplate((current) => ({ ...current, axis: 'columns' }))}>Columns</button>
            <button type="button" className={rows ? 'eq-batch-tab is-selected' : 'eq-batch-tab'} onClick={() => setTemplate((current) => ({ ...current, axis: 'rows' }))}>Rows</button>
            <button type="button" className="eq-batch-tab" onClick={addField}>{rows ? 'Add row' : 'Add column'}</button>
          </div>
        </div>
        <div className="eq-batch-pane">
          <div className="eq-template-wrap">
            <table className="eq-holding-preview">
              {rows ? (
                <tbody>
                  {template.fields.map((item) => (
                    <tr key={item.id}>
                      <th>{fieldHead(item)}</th>
                      {lines.map((line, index) => <td key={`${item.id}-${line.key}`}>{manualCell(line.key, item, index)}</td>)}
                    </tr>
                  ))}
                </tbody>
              ) : (
                <>
                  <thead>
                    <tr>{template.fields.map((item) => <th key={item.id}>{fieldHead(item)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={line.key}>
                        {template.fields.map((item) => <td key={`${line.key}-${item.id}`}>{manualCell(line.key, item, index)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
            {lines.length ? null : <p className="eq-template-empty">Add the batches on Raw Material first. You can still set the headings, then Apply again after the batches exist.</p>}
          </div>
        </div>
      </form>
    </>
  )
}
