import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarCheck, CalendarOff, CalendarRange, FileDown, ListChecks } from 'lucide-react'

import { equipmentSourceBatches } from '../../features/cpv/productProfileWorkbook'
import { batchesInReleaseRange, toggleBatchSelection, type ProfilePrintBatch } from '../../features/cpv/profilePrint'
import { buildProfileReportDoc, loadReportLayout, profileReportName, reportSectionList, saveReportLayout, type ReportLayout } from '../../features/cpv/profileReportDoc'
import type { EquipmentWorkbook } from '../../features/vmp/equipmentWorkbook'
import { iconSize, iconStroke } from '../../theme/iconSizes'

export function ProfileReportDialog({ productCode, client, productName, section, sheetId, sheetName, workbook, onClose, onError, build, downloadName, layoutNote, coverageNote, appendix }: {
  productCode: string
  client: string
  productName: string
  section: string
  sheetId?: string
  sheetName: string
  workbook?: EquipmentWorkbook
  onClose: () => void
  onError: (message: string) => void
  build?: (layout: ReportLayout, batches: string[]) => Promise<Uint8Array>
  downloadName?: string
  layoutNote?: string
  coverageNote?: string
  appendix?: string
}) {
  const saved = loadReportLayout(productCode)
  const current = reportSectionList(productCode).find((item) => item.id === section)
  const batches = coverageBatches(productCode)
  const [step, setStep] = useState<'layout' | 'coverage'>('layout')
  const [clientName, setClientName] = useState((saved?.client || client).toUpperCase())
  const [name, setName] = useState((saved?.productName || productName).toUpperCase())
  const [code, setCode] = useState((saved?.formulationCode || productCode).toUpperCase())
  const [footer, setFooter] = useState(saved?.footer ?? '')
  const [releasedFrom, setReleasedFrom] = useState('')
  const [releasedTo, setReleasedTo] = useState('')
  const [selected, setSelected] = useState(() => initialSelection(batches, saved?.batches ?? []))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const order = batches.map((batch) => batch.row)
  const layout: ReportLayout = { client: clientName, productName: name, formulationCode: code, footer }

  function applyDates(from: string, to: string) {
    setReleasedFrom(from)
    setReleasedTo(to)
    const rows = new Set(batchesInReleaseRange(batches, from, to))
    setSelected(batches.filter((batch) => rows.has(batch.row)).map((batch) => batch.uniqueBatchNo))
  }

  async function generate() {
    const chosen = batches.filter((batch) => selected.includes(batch.uniqueBatchNo))
    if (!chosen.length) {
      setError('Choose at least one unique batch number.')
      return
    }
    setBusy(true)
    setError('')
    try {
      saveReportLayout(productCode, { ...layout, batches: chosen.map((batch) => batch.uniqueBatchNo) })
      const chosenIds = chosen.map((batch) => batch.uniqueBatchNo)
      const bytes = build
        ? await build(layout, chosenIds)
        : await buildProfileReportDoc({
          productCode,
          layout,
          batches: chosenIds,
          currentSection: section,
          currentWorkbook: workbook,
          sheetId,
        })
      const copy = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(copy).set(bytes)
      const blob = new Blob([copy], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = downloadName || profileReportName(code || productCode, section, sheetName)
      link.click()
      URL.revokeObjectURL(url)
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The Word report could not be created.'
      setError(message)
      onError(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="eq-profile-dialog eq-print-dialog"
      role="dialog"
      aria-label={step === 'layout' ? 'Report Layout' : 'Review coverage'}
      onSubmit={(event) => {
        event.preventDefault()
        if (step === 'layout') {
          setError('')
          setStep('coverage')
          return
        }
        void generate()
      }}
      onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}
    >
      <header className="eq-print-head">
        <span className="eq-print-mark" aria-hidden>
          {step === 'layout' ? <ListChecks size={iconSize.md} strokeWidth={iconStroke} /> : <CalendarRange size={iconSize.md} strokeWidth={iconStroke} />}
        </span>
        <div className="min-w-0">
          <p className="eq-print-step">Step {step === 'layout' ? '1' : '2'} of 2</p>
          <h2>{step === 'layout' ? 'Report Layout' : 'Review coverage'}</h2>
        </div>
      </header>
      {step === 'layout' ? (
        <>
          <p className="eq-report-note">{layoutNote ?? `This report is the open sheet, ${sheetName}. The header and footer are remembered when you generate another sheet.`}</p>
          <p className="eq-print-appendix">{appendix ?? current?.appendix ?? 'TABULATION'}</p>
          <label>
            Client
            <input aria-label="Client" value={clientName} onChange={(event) => setClientName(event.target.value.toUpperCase())} />
          </label>
          <label>
            Product Name
            <input aria-label="Product Name" value={name} onChange={(event) => setName(event.target.value.toUpperCase())} />
          </label>
          <label>
            Formulation Code
            <input aria-label="Formulation Code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} />
          </label>
          <label>
            Footer
            <input aria-label="Footer" value={footer} onChange={(event) => setFooter(event.target.value)} />
          </label>
          <p className="eq-report-note">Page numbers are added under the footer, as Page 1 of 3.</p>
        </>
      ) : (
        <>
          <p className="eq-report-note">{coverageNote ?? `These batches are the rows on ${sheetName}. Each page continues the next columns, as in the sample report.`}</p>
          <div className="eq-print-dates">
            <label>
              <span className="eq-print-field-label"><CalendarRange size={iconSize.xs} strokeWidth={iconStroke} aria-hidden /> Released from</span>
              <input aria-label="Released from" type="date" value={releasedFrom} onChange={(event) => applyDates(event.target.value, releasedTo)} />
            </label>
            <label>
              <span className="eq-print-field-label"><CalendarRange size={iconSize.xs} strokeWidth={iconStroke} aria-hidden /> Released to</span>
              <input aria-label="Released to" type="date" value={releasedTo} onChange={(event) => applyDates(releasedFrom, event.target.value)} />
            </label>
          </div>
          <div className="eq-print-batch-bar">
            <p>Tick one batch, then another, to include the range. Clear a box to leave a batch out.</p>
            <p className="eq-print-count" aria-live="polite">{selected.length} of {batches.length}</p>
          </div>
          {batches.length ? (
            <ul className="eq-print-batches">
              {batches.map((batch) => {
                const checked = selected.includes(batch.uniqueBatchNo)
                const released = releasedLabel(batch.released)
                return (
                  <li key={batch.uniqueBatchNo}>
                    <label className={checked ? 'is-selected' : undefined}>
                      <input
                        type="checkbox"
                        aria-label={batch.uniqueBatchNo}
                        checked={checked}
                        onChange={(event) => {
                          const currentRows = batches.filter((item) => selected.includes(item.uniqueBatchNo)).map((item) => item.row)
                          const next = new Set(toggleBatchSelection(order, currentRows, batch.row, event.target.checked))
                          setSelected(batches.filter((item) => next.has(item.row)).map((item) => item.uniqueBatchNo))
                        }}
                      />
                      <span className="eq-print-batch-id">{batch.uniqueBatchNo}</span>
                      <span className={`eq-print-batch-date${batch.released ? '' : ' is-empty'}`}>
                        {batch.released
                          ? <CalendarCheck size={iconSize.xs} strokeWidth={iconStroke} aria-hidden />
                          : <CalendarOff size={iconSize.xs} strokeWidth={iconStroke} aria-hidden />}
                        {released}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          ) : <p className="eq-print-empty">Add a batch on Raw Material first.</p>}
        </>
      )}
      {error ? <p className="eq-banner">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        {step === 'coverage' ? (
          <button type="button" className="eq-print-back" onClick={() => { setError(''); setStep('layout') }}>
            <ArrowLeft size={iconSize.sm} strokeWidth={iconStroke} aria-hidden /> Back
          </button>
        ) : null}
        <button type="button" className="eq-print-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="eq-print-submit" disabled={busy || (step === 'coverage' && batches.length === 0)}>
          {step === 'layout' ? (
            <>Continue <ArrowRight size={iconSize.sm} strokeWidth={iconStroke} aria-hidden /></>
          ) : busy ? 'Generating…' : (
            <><FileDown size={iconSize.sm} strokeWidth={iconStroke} aria-hidden /> Generate</>
          )}
        </button>
      </div>
    </form>
  )
}

function coverageBatches(productCode: string): ProfilePrintBatch[] {
  return equipmentSourceBatches(productCode).flatMap((batch, index) => {
    const uniqueBatchNo = batch.uniqueBatchNo.trim()
    if (!uniqueBatchNo) return []
    return [{ row: index + 2, uniqueBatchNo, released: batch.fgReleasedDate.trim(), values: [] }]
  })
}

function releasedLabel(value: string): string {
  const text = value.trim()
  if (!text) return 'No released date'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (!match) return text
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(date.getTime())) return text
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function initialSelection(batches: ProfilePrintBatch[], saved: string[]): string[] {
  const ids = batches.map((batch) => batch.uniqueBatchNo)
  if (!saved.length) return ids
  const kept = ids.filter((id) => saved.some((item) => item.trim().toLowerCase() === id.toLowerCase()))
  return kept.length ? kept : ids
}
