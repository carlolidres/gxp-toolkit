import { ensureSize, type CellStyle, type EquipmentSheet } from '../vmp/equipmentWorkbook'
import type { ProfileBatchEntry } from './productProfileWorkbook'

const CENTERED: CellStyle = { align: 'center', valign: 'middle' }
const BOLD: CellStyle = { ...CENTERED, bold: true, wrap: true }
const MENU_KEY = 'gxp.cpv.profile-menus.v1'
const TEMPLATE_KEY = 'gxp.cpv.profile-templates.v1'

export const PROFILE_ENTRY_FIELDS = [
  ['uniqueBatchNo', 'Unique Batch No.'],
  ['moControlNo', 'MO Control No.'],
  ['poControlNo', 'PO Control No.'],
  ['packSize', 'Pack Size/SKU'],
  ['productCode', 'Product Code'],
  ['fgReleasedDate', 'FG Released Date'],
  ['referenceProcedure', 'Reference Control Procedure'],
  ['batchSize', 'Batch Size'],
  ['moReference', 'Reference'],
  ['masterRef', 'Master Ref.'],
  ['revisionNo', 'Revision No.'],
  ['revisionReason', 'Reason(s) for Revision'],
  ['dateStarted', 'MO Date Started'],
  ['dateFinished', 'MO Date Finished'],
  ['dateCommenced', 'PO Date Commenced'],
  ['poDateFinished', 'PO Date Finished'],
  ['manufacturingDate', 'Manufacturing Date'],
  ['expiryDate', 'Expiry Date'],
  ['mfgDate', 'Mfg. Date'],
  ['expDate', 'Exp Date'],
  ['quantityRequired', 'Quantity Required'],
  ['poNumber', 'P.O. Number'],
  ['bomVersion', 'BOM Version'],
  ['productDescription', 'Product Description'],
  ['actualYield', 'Percentage of Actual Yield'],
  ['yieldRequirement', 'Yield Requirement'],
] as const

export type ProfileEntryField = (typeof PROFILE_ENTRY_FIELDS)[number][0]

export type ProfileTemplateField = {
  id: string
  label: string
  source: '' | ProfileEntryField
}

export type ProfileTemplate = {
  axis: 'columns' | 'rows'
  fields: ProfileTemplateField[]
  manual: Record<string, string>
  applied?: Record<string, string>
}

export type ProfileMenu = { id: string; label: string }

export type ProfileTemplateLine = {
  key: string
  values: Record<ProfileEntryField, string>
}

const HOLDING_SAMPLE_FIELDS = ['weigh', 'hold-1', 'gran', 'hold-2', 'comp', 'hold-3', 'strip']
const HOLDING_SAMPLE: Record<string, string[]> = {
  '2025dqie-2': ['11 - 13 Jun 2025', '0', '13 - 16 Jun 2025', '1', '17 - 18 Jun 2025', '5', '23 - 27 Jun 2025'],
  '2025dqie-3': ['15 - 18 Aug 2025', '0', '18 - 20 Aug 2025', '2', '22 - 26 Aug 2025', '10', '05 - 16 Sep 2025'],
  '2025dqie-4': ['28 - 29 Aug 2025', '0', '29 Aug - 02 Sep 2025', '4', '06 - 09 Sep 2025', '1', '10 - 19 Sep 2025'],
  '2025dqie-5': ['29 Aug - 03 Sep 2025', '0', '02 - 04 Sep 2025', '5', '09 - 12 Sep 2025', '5', '17 - 26 Sep 2025'],
  '2026dqie-1': ['06 - 09 Feb 2026', '0', '09 - 11 Feb 2026', '1', '12 - 14 Feb 2026', '2', '16 - 25 Feb 2026'],
}

const HOLDING_FIELDS: ProfileTemplateField[] = [
  { id: 'unique', label: 'UNIQUE BATCH NO.', source: 'uniqueBatchNo' },
  { id: 'mo', label: 'CONTROL NO. (M.O.)', source: 'moControlNo' },
  { id: 'po', label: 'CONTROL NO. (P.O.)', source: 'poControlNo' },
  { id: 'pack', label: 'PACK SIZE', source: 'packSize' },
  { id: 'weigh', label: 'RAW MATERIALS WEIGHING DATE', source: '' },
  { id: 'hold-1', label: 'HOLDING PERIOD (days)', source: '' },
  { id: 'gran', label: 'GRANULATION DATE', source: '' },
  { id: 'hold-2', label: 'HOLDING PERIOD (days)', source: '' },
  { id: 'comp', label: 'COMPRESSION DATE', source: '' },
  { id: 'hold-3', label: 'HOLDING PERIOD (days)', source: '' },
  { id: 'strip', label: 'STRIP/ PACKAGING DATE', source: '' },
]

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function codeOf(productCode: string): string {
  return productCode.trim().toUpperCase()
}

function readMap(key: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

let menuVersion = 0
const menuListeners = new Set<() => void>()
const menuCache = new Map<string, { version: number; menus: ProfileMenu[] }>()

function touchMenus() {
  menuVersion += 1
  menuListeners.forEach((listener) => listener())
}

export function subscribeProfileMenus(listener: () => void): () => void {
  menuListeners.add(listener)
  return () => menuListeners.delete(listener)
}

export function profileMenusSnapshot(productCode: string): ProfileMenu[] {
  const code = codeOf(productCode)
  const hit = menuCache.get(code)
  if (hit?.version === menuVersion) return hit.menus
  const stored = readMap(MENU_KEY)[code]
  const menus = Array.isArray(stored)
    ? stored.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const row = item as { id?: unknown; label?: unknown }
      const id = text(row.id)
      const label = text(row.label)
      return id.startsWith('menu-') && label ? [{ id, label }] : []
    })
    : []
  menuCache.set(code, { version: menuVersion, menus })
  return menus
}

function writeMenus(productCode: string, menus: ProfileMenu[]) {
  const all = readMap(MENU_KEY)
  all[codeOf(productCode)] = menus
  localStorage.setItem(MENU_KEY, JSON.stringify(all))
  touchMenus()
}

export function addProfileMenu(productCode: string, label: string): ProfileMenu {
  const name = label.trim()
  if (!name) throw new Error('Enter a name for the menu.')
  const menus = profileMenusSnapshot(productCode).slice()
  const menu = { id: `menu-${Math.random().toString(36).slice(2, 8)}`, label: name }
  menus.push(menu)
  writeMenus(productCode, menus)
  return menu
}

export function removeProfileMenu(productCode: string, id: string) {
  writeMenus(productCode, profileMenusSnapshot(productCode).filter((menu) => menu.id !== id))
}

export function customProfileMenu(productCode: string, section: string): ProfileMenu | null {
  return profileMenusSnapshot(productCode).find((menu) => menu.id === section) ?? null
}

export function isCustomProfileSection(section: string): boolean {
  return section.startsWith('menu-')
}

export function templateProfileSection(section: string): boolean {
  return section === 'holding-time' || section === 'deviation-report' || section === 'product-complaints' || section === 'additional-data' || isCustomProfileSection(section)
}

function field(id: string, label: string, source: ProfileTemplateField['source']): ProfileTemplateField {
  return { id, label, source }
}

export function defaultProfileTemplate(section: string): ProfileTemplate {
  if (section === 'holding-time') return { axis: 'columns', fields: HOLDING_FIELDS.map((item) => ({ ...item })), manual: {} }
  if (section === 'product-complaints') {
    return {
      axis: 'columns',
      fields: [
        field('unique', 'UNIQUE BATCH NO.', 'uniqueBatchNo'),
        field('po', 'CONTROL NO. (P.O.)', 'poControlNo'),
        field('pack', 'PACK SIZE', 'packSize'),
        field('complaint', 'COMPLAINT NO.', ''),
        field('received', 'DATE RECEIVED', ''),
        field('detail', 'DESCRIPTION', ''),
        field('status', 'STATUS', ''),
      ],
      manual: {},
    }
  }
  if (section === 'additional-data' || isCustomProfileSection(section)) {
    return {
      axis: 'columns',
      fields: [
        field('unique', 'UNIQUE BATCH NO.', 'uniqueBatchNo'),
        field('mo', 'CONTROL NO. (M.O.)', 'moControlNo'),
        field('po', 'CONTROL NO. (P.O.)', 'poControlNo'),
        field('notes', 'NOTES', ''),
      ],
      manual: {},
    }
  }
  return {
    axis: 'columns',
    fields: [
      field('unique', 'UNIQUE BATCH NO.', 'uniqueBatchNo'),
      field('mo', 'CONTROL NO. (M.O.)', 'moControlNo'),
      field('po', 'CONTROL NO. (P.O.)', 'poControlNo'),
      field('deviation', 'DEVIATION NO.', ''),
      field('detail', 'DESCRIPTION', ''),
      field('opened', 'DATE', ''),
      field('status', 'STATUS', ''),
    ],
    manual: {},
  }
}

function storedTemplate(value: unknown): ProfileTemplate | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<ProfileTemplate>
  if (!Array.isArray(row.fields) || !row.fields.length) return null
  const fields = row.fields.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const fieldRow = item as ProfileTemplateField
    const id = text(fieldRow.id)
    const label = text(fieldRow.label)
    if (!id || !label) return []
    const source = PROFILE_ENTRY_FIELDS.some(([key]) => key === fieldRow.source) ? fieldRow.source : ''
    return [{ id, label, source }]
  })
  if (!fields.length) return null
  const manual = row.manual && typeof row.manual === 'object' ? Object.fromEntries(Object.entries(row.manual).map(([key, cell]) => [key, String(cell ?? '')])) : {}
  const applied = row.applied && typeof row.applied === 'object' ? Object.fromEntries(Object.entries(row.applied).map(([key, cell]) => [key, String(cell ?? '')])) : undefined
  return { axis: row.axis === 'rows' ? 'rows' : 'columns', fields, manual, applied }
}

export function loadProfileTemplate(productCode: string, section: string): ProfileTemplate | null {
  return storedTemplate(readMap(TEMPLATE_KEY)[`${codeOf(productCode)}:${section}`])
}

export function saveProfileTemplate(productCode: string, section: string, template: ProfileTemplate) {
  const all = readMap(TEMPLATE_KEY)
  all[`${codeOf(productCode)}:${section}`] = template
  localStorage.setItem(TEMPLATE_KEY, JSON.stringify(all))
}

function sampleValue(uniqueBatchNo: string, fieldId: string): string {
  const index = HOLDING_SAMPLE_FIELDS.indexOf(fieldId)
  if (index < 0) return ''
  return HOLDING_SAMPLE[uniqueBatchNo.toLowerCase()]?.[index] ?? ''
}

export function profileTemplateLines(batches: ProfileBatchEntry[]): ProfileTemplateLine[] {
  const lines: ProfileTemplateLine[] = []
  const seen = new Set<string>()
  for (const batch of batches) {
    const uniqueBatchNo = text(batch.uniqueBatchNo)
    if (!uniqueBatchNo) continue
    const mo = batch.manufacturingOrders?.[0]
    const orders = batch.orders?.length
      ? batch.orders
      : [{ poControlNo: batch.poControlNo, productCode: batch.productCode, sku: batch.sku, packSize: '' }]
    for (const order of orders) {
      const moControlNo = text(mo?.moControlNo || batch.moControlNo)
      const poControlNo = text(order.poControlNo)
      const packSize = text(order.packSize || order.sku || batch.sku)
      if (!poControlNo && !packSize && !moControlNo) continue
      const key = `${uniqueBatchNo.toLowerCase()}|${poControlNo.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      const values = {
        uniqueBatchNo,
        moControlNo,
        poControlNo,
        packSize,
        productCode: text(order.productCode || batch.productCode),
        fgReleasedDate: text(batch.fgReleasedDate),
        referenceProcedure: text(batch.referenceProcedure || order.referenceProcedure),
        batchSize: text(mo?.batchSize || batch.batchSize),
        moReference: text(mo?.moReference || batch.moReference),
        masterRef: text(mo?.masterRef || batch.masterRef),
        revisionNo: text(mo?.revisionNo || batch.revisionNo),
        revisionReason: text(mo?.revisionReason || batch.revisionReason),
        dateStarted: text(mo?.dateStarted || batch.dateStarted),
        dateFinished: text(mo?.dateFinished || batch.dateFinished),
        dateCommenced: text(order.dateCommenced),
        poDateFinished: text(order.dateFinished),
        manufacturingDate: text(order.manufacturingDate),
        expiryDate: text(order.expiryDate),
        mfgDate: text(batch.mfgDate),
        expDate: text(batch.expDate),
        quantityRequired: text(order.quantityRequired),
        poNumber: text(order.poNumber),
        bomVersion: text(order.bomVersion),
        productDescription: text(order.productDescription),
        actualYield: text(order.actualYield),
        yieldRequirement: text(order.yieldRequirement),
      } satisfies Record<ProfileEntryField, string>
      lines.push({ key, values })
    }
  }
  return lines
}

export function templateCellValue(template: ProfileTemplate, line: ProfileTemplateLine, field: ProfileTemplateField): string {
  if (field.source) return line.values[field.source] ?? ''
  const stored = template.manual[`${line.key}|${field.id}`]
  return stored ?? sampleValue(line.values.uniqueBatchNo, field.id)
}

function matchKey(line: ProfileTemplateLine, fields: ProfileTemplateField[]): string {
  const unique = fields.some((item) => item.source === 'uniqueBatchNo') ? line.values.uniqueBatchNo : ''
  const po = fields.some((item) => item.source === 'poControlNo') ? line.values.poControlNo : ''
  if (unique || po) return `${unique}|${po}`.toLowerCase()
  const first = fields.find((item): item is ProfileTemplateField & { source: ProfileEntryField } => Boolean(item.source))
  return first ? `${first.source}:${line.values[first.source]}`.toLowerCase() : line.key
}

function shouldWrite(current: string, next: string, previous: string | undefined, sample: string): boolean {
  if (!current.trim()) return true
  if (previous !== undefined && current === previous) return true
  return previous === undefined && Boolean(sample) && current === sample && next !== current
}

export function commitProfileTemplate(sheet: EquipmentSheet, batches: ProfileBatchEntry[], template: ProfileTemplate): { sheet: EquipmentSheet; template: ProfileTemplate } {
  const fields = template.fields.map((item) => ({ ...item, label: item.label.trim() || 'Column' }))
  const lines = profileTemplateLines(batches)
  const cells = { ...sheet.cells }
  const styles = { ...(sheet.styles ?? {}) }
  const manual = { ...template.manual }
  const applied = { ...(template.applied ?? {}) }
  const occupied = new Map<string, number>()
  if (template.axis === 'rows') {
    const uniqueRow = fields.findIndex((item) => item.source === 'uniqueBatchNo')
    const poRow = fields.findIndex((item) => item.source === 'poControlNo')
    let last = 0
    for (const [key, value] of Object.entries(cells)) {
      const [row, column] = key.split(':').map(Number)
      if (column < 1 || row < 0 || !text(value)) continue
      last = Math.max(last, column)
      if (row === uniqueRow || row === poRow) {
        const unique = uniqueRow >= 0 ? text(cells[`${uniqueRow}:${column}`]) : ''
        const po = poRow >= 0 ? text(cells[`${poRow}:${column}`]) : ''
        if (unique || po) occupied.set(`${unique}|${po}`.toLowerCase(), column)
      }
    }
    fields.forEach((item, row) => {
      cells[`${row}:0`] = item.label
      styles[`${row}:0`] = { ...styles[`${row}:0`], ...BOLD }
    })
    lines.forEach((line) => {
      const key = matchKey(line, fields)
      const column = occupied.get(key) ?? last + 1
      if (!occupied.has(key)) {
        occupied.set(key, column)
        last = column
      }
      fields.forEach((item, row) => {
        const cell = `${row}:${column}`
        if (item.source) {
          cells[cell] = line.values[item.source] ?? ''
        } else {
          const manualKey = `${line.key}|${item.id}`
          const next = templateCellValue({ ...template, fields }, line, item)
          const sample = sampleValue(line.values.uniqueBatchNo, item.id)
          if (shouldWrite(text(cells[cell]), next, template.applied?.[manualKey], sample)) cells[cell] = next
          manual[manualKey] = next
          applied[manualKey] = next
        }
        styles[cell] = { ...styles[cell], ...CENTERED, bold: false, wrap: true }
      })
    })
    const saved = { axis: 'rows' as const, fields, manual, applied }
    return {
      sheet: ensureSize({ ...sheet, cells, styles }, Math.max(sheet.rowCount, fields.length), Math.max(sheet.columnCount, (lines.length ? Math.max(...occupied.values()) : 0) + 1)),
      template: saved,
    }
  }
  let last = 0
  const uniqueColumn = fields.findIndex((item) => item.source === 'uniqueBatchNo')
  const poColumn = fields.findIndex((item) => item.source === 'poControlNo')
  for (const [key, value] of Object.entries(cells)) {
    const [row, column] = key.split(':').map(Number)
    if (row < 1 || !text(value)) continue
    last = Math.max(last, row)
    if (column === uniqueColumn || column === poColumn) {
      const unique = uniqueColumn >= 0 ? text(cells[`${row}:${uniqueColumn}`]) : ''
      const po = poColumn >= 0 ? text(cells[`${row}:${poColumn}`]) : ''
      if (unique || po) occupied.set(`${unique}|${po}`.toLowerCase(), row)
    }
  }
  fields.forEach((item, column) => {
    cells[`0:${column}`] = item.label
    styles[`0:${column}`] = { ...styles[`0:${column}`], ...BOLD }
  })
  lines.forEach((line) => {
    const key = matchKey(line, fields)
    const row = occupied.get(key) ?? last + 1
    if (!occupied.has(key)) {
      occupied.set(key, row)
      last = row
    }
    fields.forEach((item, column) => {
      const cell = `${row}:${column}`
      if (item.source) {
        cells[cell] = line.values[item.source] ?? ''
      } else {
        const manualKey = `${line.key}|${item.id}`
        const next = templateCellValue({ ...template, fields }, line, item)
        const sample = sampleValue(line.values.uniqueBatchNo, item.id)
        if (shouldWrite(text(cells[cell]), next, template.applied?.[manualKey], sample)) cells[cell] = next
        manual[manualKey] = next
        applied[manualKey] = next
      }
      styles[cell] = { ...styles[cell], ...CENTERED, bold: false, wrap: true }
    })
  })
  return {
    sheet: ensureSize({ ...sheet, cells, styles }, Math.max(sheet.rowCount, last + 1), Math.max(sheet.columnCount, fields.length)),
    template: { axis: 'columns', fields, manual, applied },
  }
}
