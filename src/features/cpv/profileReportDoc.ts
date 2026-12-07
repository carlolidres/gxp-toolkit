import { analyticalParameters, equipmentProcessKind, equipmentSourceBatches, isEquipmentBreakerRow, isOtherDataBreakerRow, loadProductSectionWorkbook, profileGridLimits, readProfileBatch, readStabilityStudy, type ProfileBatchEntry } from './productProfileWorkbook'
import { PRODUCT_PROFILE_SECTIONS } from './productProfile'
import { profileMenusSnapshot } from './profileTemplate'
import { profilePrintHeading, profilePrintTable } from './profilePrint'
import { capabilityStats } from './processCapability'
import type { EquipmentSheet, EquipmentWorkbook } from '../vmp/equipmentWorkbook'
import { zipStoredFiles } from '../vmp/workbookXlsx'

const LAYOUT_KEY = 'gxp.cpv.report-layout.v1'
const CONTENT_WIDTH = 14400
// ponytail: The sample report fits 5 material pairs on one landscape page. The next page repeats the batch column and continues the columns.
const COLUMN_CHUNK = 5

export type ReportLayout = {
  client: string
  productName: string
  formulationCode: string
  footer: string
}

export type StoredReportLayout = ReportLayout & { batches: string[] }

type ReportCell = { text: string; bold?: boolean; gray?: boolean; span?: number; down?: 'start' | 'cont' }
type ReportTable = { caption: string; headerRows: number; rows: ReportCell[][] }
type ReportPart = { id: string; appendix: string; tables: ReportTable[]; note: string }

export function reportSectionList(productCode: string): { id: string; appendix: string; group: string }[] {
  const builtIn = PRODUCT_PROFILE_SECTIONS.map((section) => {
    const heading = profilePrintHeading({ section: section.id, client: '', productName: '', productCode: '' })
    return { id: section.id, appendix: heading.appendix, group: heading.groupTitle }
  })
  const menus = profileMenusSnapshot(productCode).map((menu) => ({
    id: menu.id,
    appendix: `${menu.label.trim().toUpperCase()} TABULATION`,
    group: menu.label.trim(),
  }))
  return [...builtIn, ...menus]
}

export function loadReportLayout(productCode: string): StoredReportLayout | null {
  const code = productCode.trim().toUpperCase()
  if (!code) return null
  try {
    const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Record<string, Partial<StoredReportLayout>>
    const row = stored[code]
    if (!row || typeof row !== 'object') return null
    return {
      client: String(row.client ?? ''),
      productName: String(row.productName ?? ''),
      formulationCode: String(row.formulationCode ?? ''),
      footer: String(row.footer ?? ''),
      batches: Array.isArray(row.batches) ? row.batches.map((item) => String(item)) : [],
    }
  } catch {
    return null
  }
}

export function saveReportLayout(productCode: string, layout: StoredReportLayout): void {
  const code = productCode.trim().toUpperCase()
  if (!code) return
  let stored: Record<string, StoredReportLayout> = {}
  try {
    const parsed = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Record<string, StoredReportLayout>
    if (parsed && typeof parsed === 'object') stored = parsed
  } catch {
    stored = {}
  }
  stored[code] = layout
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(stored))
}

export function profileReportName(productCode: string, section = '', sheetName = ''): string {
  const code = productCode.trim().toUpperCase().replace(/[^\w.-]+/g, '-') || 'PRODUCT'
  const view = [section, sheetName].filter(Boolean).join('-').toLowerCase().replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return `${code}-${view || 'profile'}.docx`
}

export async function buildProfileReportDoc(input: {
  productCode: string
  layout: ReportLayout
  batches: string[]
  currentSection?: string
  currentWorkbook?: EquipmentWorkbook
  sheetId?: string
}): Promise<Uint8Array> {
  const order = input.batches.map((item) => item.trim()).filter(Boolean)
  if (!order.length) throw new Error('Choose at least one unique batch number.')
  const selected = new Set(order.map((item) => item.toLowerCase()))
  const sectionId = input.currentSection || 'raw-material'
  const section = reportSectionList(input.productCode).find((item) => item.id === sectionId) ?? {
    id: sectionId,
    appendix: profilePrintHeading({ section: sectionId, client: '', productName: '', productCode: '' }).appendix,
    group: '',
  }
  const workbook = workbookFor(input, sectionId)
  const sheet = workbook.sheets.find((item) => item.id === input.sheetId)
    ?? workbook.sheets.find((item) => item.id === workbook.activeSheetId)
    ?? workbook.sheets[0]
  const raw = sectionId === 'raw-material' ? workbook : workbookFor(input, 'raw-material')
  const entries = coveredEntries(input.productCode, selected, raw)
  const tables = !sheet || sheet.snippets?.['ipc-chart']
    ? []
    : sectionId === 'process-capability'
      ? capabilityTables({ ...workbook, sheets: [sheet] }, order)
      : tablesForSheet(sectionId, sheet, selected, entries)
  return zipStoredFiles(docxFiles(input.layout, [{
    id: section.id,
    appendix: section.appendix,
    tables,
    note: tables.length ? '' : 'No data for the selected batches.',
  }]))
}

function workbookFor(input: { productCode: string; currentSection?: string; currentWorkbook?: EquipmentWorkbook }, section: string): EquipmentWorkbook {
  if (section === 'process-capability') return workbookFor(input, 'analytical-report')
  if (input.currentWorkbook && input.currentSection === section) return input.currentWorkbook
  return loadProductSectionWorkbook(input.productCode, section)
}

function coveredEntries(productCode: string, selected: Set<string>, raw: EquipmentWorkbook): ProfileBatchEntry[] {
  const found: ProfileBatchEntry[] = []
  for (const sheet of raw.sheets) {
    const limits = profileGridLimits(sheet)
    for (let row = 2; row < limits.rows; row += 1) {
      const entry = readProfileBatch(sheet, row)
      if (selected.has(entry.uniqueBatchNo.trim().toLowerCase())) found.push(entry)
    }
  }
  if (found.length) return found
  return equipmentSourceBatches(productCode).filter((batch) => selected.has(batch.uniqueBatchNo.trim().toLowerCase()))
}

function tablesForSheet(section: string, sheet: EquipmentSheet, selected: Set<string>, entries: ProfileBatchEntry[]): ReportTable[] {
  if (section === 'raw-material') return rawTables(sheet, selected)
  if (section === 'stability') return stabilityTables(sheet, poNumbers(entries))
  if (section === 'other-data') return gridTables(sheet, otherRows(sheet), otherColumns(sheet), 1)
  if (section === 'packaging-material' || section === 'equipment') {
    const headerRows = section === 'packaging-material' ? 4 : equipmentProcessKind(sheet.name).packaging ? 5 : 4
    return columnTables(sheet, selected, headerRows)
  }
  if (section === 'in-process-control') return rowTables(sheet, selected, 5, 0, 2)
  if (section === 'analytical-report') return rowTables(sheet, selected, 3, 1, 5)
  return plainTables(sheet, selected)
}

function rawTables(sheet: EquipmentSheet, selected: Set<string>): ReportTable[] {
  const table = profilePrintTable(sheet, 'raw-material')
  const batches = table.batches.filter((batch) => selected.has(batch.uniqueBatchNo.trim().toLowerCase()))
  if (!batches.length) return []
  const materials = table.materials.length ? table.materials : ['DESCRIPTION']
  const tables: ReportTable[] = []
  for (let start = 0; start < materials.length; start += COLUMN_CHUNK) {
    const names = materials.slice(start, start + COLUMN_CHUNK)
    const rows: ReportCell[][] = [[
      { text: 'Unique Batch No.', bold: true, down: 'start' },
      { text: table.groupTitle, bold: true, span: names.length * 2 },
    ], [
      { text: '', down: 'cont' },
      ...names.map((name) => ({ text: name, bold: true, span: 2 })),
    ], [
      { text: '', down: 'cont' },
      ...names.flatMap(() => [{ text: 'Item Code', bold: true }, { text: 'Control No.', bold: true }]),
    ]]
    for (const batch of batches) {
      rows.push([
        { text: batch.uniqueBatchNo, bold: true },
        ...batch.values.slice(start, start + names.length).flatMap((value) => [
          { text: value.gray ? '' : value.itemCode, gray: value.gray },
          { text: value.gray ? '' : value.controlNo, gray: value.gray },
        ]),
      ])
    }
    tables.push({ caption: '', headerRows: 3, rows })
  }
  return tables
}

function columnTables(sheet: EquipmentSheet, selected: Set<string>, headerRows: number): ReportTable[] {
  const limits = profileGridLimits(sheet)
  const data = keptBatchColumns(sheet, limits.columns, selected)
  if (!data.length) return []
  const rows = usedRows(sheet, limits.rows, [0, ...data], headerRows)
  return chunkColumns([0], data).map((columns) => ({
    caption: '',
    headerRows,
    rows: rows.map((row) => mergedRow(sheet, row, columns, headerRows)),
  }))
}

function rowTables(sheet: EquipmentSheet, selected: Set<string>, headerRows: number, batchColumn: number, identityCount: number): ReportTable[] {
  const limits = profileGridLimits(sheet)
  const dataRows: number[] = []
  for (let row = headerRows; row < limits.rows; row += 1) {
    if (selected.has(cellText(sheet, row, batchColumn).toLowerCase())) dataRows.push(row)
  }
  if (!dataRows.length) return []
  const rows = [...Array.from({ length: Math.min(headerRows, limits.rows) }, (_, row) => row), ...dataRows]
  const identity = Array.from({ length: identityCount }, (_, index) => index).filter((column) => column < limits.columns)
  const data: number[] = []
  for (let column = identityCount; column < limits.columns; column += 1) {
    if (rows.some((row) => meaningful(cellText(sheet, row, column)))) data.push(column)
  }
  return chunkColumns(identity, data).map((columns) => ({
    caption: '',
    headerRows,
    rows: rows.map((row) => mergedRow(sheet, row, columns, headerRows)),
  }))
}

function plainTables(sheet: EquipmentSheet, selected: Set<string>): ReportTable[] {
  const limits = profileGridLimits(sheet)
  let rowHits = 0
  let columnHits = 0
  for (let row = 1; row < limits.rows; row += 1) if (selected.has(cellText(sheet, row, 0).toLowerCase())) rowHits += 1
  for (let column = 1; column < limits.columns; column += 1) if (selected.has(cellText(sheet, 0, column).toLowerCase())) columnHits += 1
  if (columnHits > rowHits) return columnTables(sheet, selected, 1)
  if (rowHits > 0) return rowTables(sheet, selected, 1, 0, 1)
  for (let row = 1; row < limits.rows; row += 1) {
    for (let column = 0; column < limits.columns; column += 1) {
      if (cellText(sheet, row, column)) return gridTables(sheet, filledRows(sheet, limits.rows, limits.columns), filledColumns(sheet, limits.rows, limits.columns), 1)
    }
  }
  return []
}

function stabilityTables(sheet: EquipmentSheet, poNumbers: Set<string>): ReportTable[] {
  const limits = profileGridLimits(sheet)
  const studies: number[] = []
  for (let column = 1; column < limits.columns; column += 1) {
    const stored = readStabilityStudy(sheet, column)?.poControlNo.trim().toLowerCase() ?? ''
    const shown = cellText(sheet, 1, column).toLowerCase()
    if ((stored && poNumbers.has(stored)) || (shown && poNumbers.has(shown))) studies.push(column)
  }
  if (!studies.length) return []
  const parameter = cellText(sheet, 0, 1) || sheet.name
  const tables: ReportTable[] = []
  for (let start = 0; start < studies.length; start += COLUMN_CHUNK) {
    const columns = studies.slice(start, start + COLUMN_CHUNK)
    const rows: ReportCell[][] = [[
      { text: 'Test Points', bold: true },
      { text: parameter, bold: true, span: columns.length },
    ], [
      { text: '' },
      ...columns.map((column) => ({ text: cellText(sheet, 1, column) || readStabilityStudy(sheet, column)?.poControlNo || '', bold: true })),
    ]]
    for (let row = 2; row < limits.rows; row += 1) {
      const label = cellText(sheet, row, 0)
      const values = columns.map((column) => cellText(sheet, row, column))
      if (!label && values.every((value) => !value)) continue
      rows.push([{ text: label }, ...values.map((text) => ({ text }))])
    }
    tables.push({ caption: '', headerRows: 2, rows })
  }
  return tables
}

function capabilityTables(workbook: EquipmentWorkbook, order: string[]): ReportTable[] {
  const records: { name: string; stage: string; specification: string; values: string[]; numbers: number[]; usl: number; lsl: number }[] = []
  for (const sheet of workbook.sheets) {
    if (sheet.snippets?.['ipc-chart']) continue
    for (const parameter of analyticalParameters(sheet)) {
      if (parameter.kind !== 'quantitative') continue
      const name = parameter.name.trim()
      if (!name || name === '[Parameter]') continue
      const usl = Number(parameter.usl)
      const lsl = Number(parameter.lsl)
      if (!Number.isFinite(usl) || !Number.isFinite(lsl) || usl <= lsl) continue
      const values = order.map((batch) => analyticalResult(sheet, batch, parameter.column))
      const numbers = values.flatMap((value) => {
        const number = Number(value)
        return value.trim() && Number.isFinite(number) ? [number] : []
      })
      records.push({
        name,
        stage: sheet.name,
        specification: parameter.specification === '[Specification]' ? '' : parameter.specification,
        values,
        numbers,
        usl,
        lsl,
      })
    }
  }
  if (!records.length) return []
  const tables: ReportTable[] = []
  for (let start = 0; start < order.length || start === 0; start += COLUMN_CHUNK) {
    const batches = order.slice(start, start + COLUMN_CHUNK)
    if (!batches.length && start > 0) break
    const header: ReportCell[] = [
      { text: 'Parameter', bold: true },
      { text: 'Stage', bold: true },
      { text: 'Specification', bold: true },
      ...batches.map((batch) => ({ text: batch, bold: true })),
      { text: 'n', bold: true },
      { text: 'Mean', bold: true },
      { text: 'Cpk', bold: true },
      { text: 'Ppk', bold: true },
    ]
    const rows = [header, ...records.map((record) => {
      const stats = capabilityStats(record.numbers, record.lsl, record.usl)
      return [
        { text: record.name, bold: true },
        { text: record.stage },
        { text: record.specification },
        ...record.values.slice(start, start + batches.length).map((text) => ({ text })),
        { text: stats ? String(stats.n) : record.numbers.length ? String(record.numbers.length) : '' },
        { text: stats ? formatStat(stats.mean) : '' },
        { text: stats ? formatStat(stats.cpk) : '' },
        { text: stats ? formatStat(stats.ppk) : '' },
      ]
    })]
    tables.push({ caption: '', headerRows: 1, rows })
    if (!order.length) break
  }
  return tables
}

function otherRows(sheet: EquipmentSheet): number[] {
  const limits = profileGridLimits(sheet)
  return filledRows(sheet, limits.rows, limits.columns)
}

function otherColumns(sheet: EquipmentSheet): number[] {
  const limits = profileGridLimits(sheet)
  const columns = filledColumns(sheet, limits.rows, limits.columns)
  return columns.length ? columns : [0]
}

function gridTables(sheet: EquipmentSheet, rows: number[], columns: number[], headerRows: number): ReportTable[] {
  if (!rows.length || !columns.length) return []
  const identity = columns.slice(0, 1)
  const data = columns.slice(1)
  return chunkColumns(identity, data.length ? data : []).map((kept) => ({
    caption: '',
    headerRows,
    rows: rows.map((row) => mergedRow(sheet, row, kept.length ? kept : identity, headerRows)),
  })).filter((table) => table.rows.some((row) => row.some((cell) => cell.text.trim())))
}

function keptBatchColumns(sheet: EquipmentSheet, columns: number, selected: Set<string>): number[] {
  const merges = sheet.merges ?? []
  const kept: number[] = []
  for (let column = 1; column < columns; column += 1) {
    const own = cellText(sheet, 0, column).toLowerCase()
    if (selected.has(own)) {
      kept.push(column)
      continue
    }
    const merge = merges.find((item) => item.r1 <= 0 && item.r2 >= 0 && item.c1 <= column && item.c2 >= column)
    const head = merge ? cellText(sheet, 0, merge.c1).toLowerCase() : ''
    if (head && selected.has(head)) kept.push(column)
  }
  return kept
}

function usedRows(sheet: EquipmentSheet, rowCount: number, columns: number[], headerRows: number): number[] {
  const rows: number[] = []
  for (let row = 0; row < rowCount; row += 1) {
    if (row < headerRows || columns.some((column) => cellText(sheet, row, column))) rows.push(row)
  }
  return rows
}

function filledRows(sheet: EquipmentSheet, rowCount: number, columnCount: number): number[] {
  const rows: number[] = []
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < columnCount; column += 1) {
      if (cellText(sheet, row, column)) {
        rows.push(row)
        break
      }
    }
  }
  return rows
}

function filledColumns(sheet: EquipmentSheet, rowCount: number, columnCount: number): number[] {
  const columns: number[] = []
  for (let column = 0; column < columnCount; column += 1) {
    for (let row = 0; row < rowCount; row += 1) {
      if (cellText(sheet, row, column)) {
        columns.push(column)
        break
      }
    }
  }
  return columns
}

function chunkColumns(identity: number[], data: number[]): number[][] {
  if (!data.length) return [identity]
  const groups: number[][] = []
  for (let start = 0; start < data.length; start += COLUMN_CHUNK) groups.push([...identity, ...data.slice(start, start + COLUMN_CHUNK)])
  return groups
}

function mergedRow(sheet: EquipmentSheet, row: number, columns: number[], headerRows: number): ReportCell[] {
  if (isEquipmentBreakerRow(sheet, row) && columns.length > 1) {
    return [
      { text: cellText(sheet, row, 0), bold: true },
      { text: cellText(sheet, row, 1) || cellText(sheet, row, 0), bold: true, span: columns.length - 1 },
    ]
  }
  if (isOtherDataBreakerRow(sheet, row)) {
    return [{ text: cellText(sheet, row, 0), bold: true, span: columns.length }]
  }
  const merges = (sheet.merges ?? []).filter((merge) => merge.r1 <= row && merge.r2 >= row)
  const cells: ReportCell[] = []
  let index = 0
  while (index < columns.length) {
    const column = columns[index]
    const merge = merges.find((item) => item.c1 <= column && item.c2 >= column)
    const covered = merge && columns.slice(0, index).some((item) => item >= merge.c1 && item <= merge.c2)
    if (covered) {
      index += 1
      continue
    }
    let span = 1
    if (merge) {
      while (index + span < columns.length && columns[index + span] <= merge.c2) span += 1
    }
    const anchor = merge ? merge.c1 : column
    cells.push({
      text: cellText(sheet, row, anchor),
      bold: Boolean(sheet.styles?.[`${row}:${anchor}`]?.bold) || row < headerRows,
      span: span > 1 ? span : undefined,
    })
    index += span
  }
  return cells
}

function analyticalResult(sheet: EquipmentSheet, batch: string, column: number): string {
  const limits = profileGridLimits(sheet)
  const wanted = batch.trim().toLowerCase()
  for (let row = 3; row < limits.rows; row += 1) {
    if (cellText(sheet, row, 1).toLowerCase() === wanted) return cellText(sheet, row, column)
  }
  return ''
}

function poNumbers(entries: ProfileBatchEntry[]): Set<string> {
  return new Set(entries.flatMap((batch) => [batch.poControlNo, ...(batch.orders ?? []).map((order) => order.poControlNo)])
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean))
}

function cellText(sheet: EquipmentSheet, row: number, column: number): string {
  return String(sheet.cells?.[`${row}:${column}`] ?? '').trim()
}

function meaningful(value: string): boolean {
  return Boolean(value) && value !== '[Parameter]' && value !== '[Specification]' && value !== '[Unit of Measurement]'
}

function formatStat(value: number): string {
  if (!Number.isFinite(value)) return ''
  return String(Math.round(value * 1000) / 1000)
}

function docxFiles(layout: ReportLayout, parts: ReportPart[]): { name: string; data: Uint8Array }[] {
  const encoder = new TextEncoder()
  const files: { name: string; data: Uint8Array }[] = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes(parts.length)) },
    { name: '_rels/.rels', data: encoder.encode(rootRels()) },
    { name: 'word/document.xml', data: encoder.encode(documentXml(parts)) },
    { name: 'word/styles.xml', data: encoder.encode(stylesXml()) },
    { name: 'word/settings.xml', data: encoder.encode(settingsXml()) },
    { name: 'word/footer1.xml', data: encoder.encode(footerXml(layout.footer)) },
    { name: 'word/_rels/document.xml.rels', data: encoder.encode(documentRels(parts.length)) },
  ]
  parts.forEach((part, index) => {
    files.push({ name: `word/header${index + 1}.xml`, data: encoder.encode(headerXml(part.appendix, layout)) })
  })
  return files
}

function contentTypes(count: number): string {
  const headers = Array.from({ length: count }, (_, index) => (
    `<Override PartName="/word/header${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>`
  )).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
${headers}
</Types>`
}

function rootRels(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
}

function documentRels(count: number): string {
  const headers = Array.from({ length: count }, (_, index) => (
    `<Relationship Id="rIdH${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header${index + 1}.xml"/>`
  )).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
${headers}
</Relationships>`
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>${FONT}${SIZE}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${SINGLE}</w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr>${SINGLE}</w:pPr><w:rPr>${FONT}${SIZE}</w:rPr></w:style>
</w:styles>`
}

function settingsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>`
}

function headerXml(appendix: string, layout: ReportLayout): string {
  const lines = [
    appendix,
    `Client: ${upper(layout.client)}`,
    `Product Name: ${upper(layout.productName)}`,
    `Formulation Code: ${upper(layout.formulationCode)}`,
  ]
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
${lines.map((line) => paragraph(line, { bold: true })).join('')}
</w:hdr>`
}

function footerXml(footer: string): string {
  const note = footer.trim() ? paragraph(footer.trim(), { center: true }) : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
${note}
<w:p><w:pPr>${SINGLE}<w:jc w:val="center"/><w:rPr>${FONT}${SIZE}</w:rPr></w:pPr>
<w:r>${RUN}<w:t xml:space="preserve">Page </w:t></w:r>
${field(' PAGE ')}
<w:r>${RUN}<w:t xml:space="preserve"> of </w:t></w:r>
${field(' NUMPAGES ')}
</w:p>
</w:ftr>`
}

function field(instruction: string): string {
  return `<w:r>${RUN}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${RUN}<w:instrText xml:space="preserve">${instruction}</w:instrText></w:r><w:r>${RUN}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${RUN}<w:t>1</w:t></w:r><w:r>${RUN}<w:fldChar w:fldCharType="end"/></w:r>`
}

function documentXml(parts: ReportPart[]): string {
  const body = parts.map((part, index) => `${partXml(part)}${index === parts.length - 1 ? '' : `<w:p><w:pPr>${sectionProps(index)}</w:pPr></w:p>`}`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${body}${sectionProps(parts.length - 1)}</w:body>
</w:document>`
}

function partXml(part: ReportPart): string {
  if (!part.tables.length) return paragraph(part.note)
  return part.tables.map((table, index) => `${index ? `<w:p><w:pPr>${SINGLE}</w:pPr><w:r>${RUN}<w:br w:type="page"/></w:r></w:p>` : ''}${table.caption ? paragraph(table.caption, { bold: true }) : ''}${tableXml(table)}`).join('')
}

function tableXml(table: ReportTable): string {
  const width = Math.max(1, ...table.rows.map(rowWidth))
  const columnWidth = Math.floor(CONTENT_WIDTH / width)
  const grid = Array.from({ length: width }, (_, index) => (
    `<w:gridCol w:w="${index === width - 1 ? CONTENT_WIDTH - columnWidth * (width - 1) : columnWidth}"/>`
  )).join('')
  const rows = table.rows.map((row, index) => `<w:tr><w:trPr>${index < table.headerRows ? '<w:tblHeader/>' : ''}<w:cantSplit/><w:trHeight w:val="920"/></w:trPr>${rowXml(padRow(row, width), columnWidth)}</w:tr>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${CONTENT_WIDTH}" w:type="dxa"/><w:tblInd w:w="10" w:type="dxa"/><w:tblLayout w:type="fixed"/>${borderXml('tbl')}<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="10" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="10" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
}

function rowXml(row: ReportCell[], columnWidth: number): string {
  return row.map((cell) => {
    const span = cell.span ?? 1
    const merge = cell.down === 'start' ? '<w:vMerge w:val="restart"/>' : cell.down === 'cont' ? '<w:vMerge/>' : ''
    const fill = cell.gray ? '<w:shd w:val="clear" w:color="auto" w:fill="C5C8CE"/>' : ''
    const text = cell.down === 'cont' ? '' : cell.text
    return `<w:tc><w:tcPr><w:tcW w:w="${columnWidth * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${merge}${fill}<w:vAlign w:val="center"/>${borderXml('tc')}</w:tcPr>${paragraph(text, { bold: cell.bold, center: true })}</w:tc>`
  }).join('')
}

function borderXml(kind: 'tbl' | 'tc'): string {
  const edges = ['top', 'left', 'bottom', 'right']
  const tag = kind === 'tbl' ? 'w:tblBorders' : 'w:tcBorders'
  return `<${tag}>${edges.map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</${tag}>`
}

const FONT = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>'
const SIZE = '<w:sz w:val="20"/><w:szCs w:val="20"/>'
const SINGLE = '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>'
const RUN = `<w:rPr>${FONT}${SIZE}</w:rPr>`

function paragraph(text: string, options: { bold?: boolean; center?: boolean } = {}): string {
  const mark = `<w:rPr>${FONT}${options.bold ? '<w:b/>' : ''}${SIZE}</w:rPr>`
  const lines = text.split('\n')
  const runs = lines.map((line, index) => `${index ? `<w:r>${mark}<w:br/></w:r>` : ''}<w:r>${mark}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`).join('')
  const align = options.center ? '<w:jc w:val="center"/>' : ''
  return `<w:p><w:pPr>${SINGLE}${align}<w:rPr>${FONT}${SIZE}</w:rPr></w:pPr>${runs}</w:p>`
}

function sectionProps(index: number): string {
  const header = index >= 0 ? `<w:headerReference w:type="default" r:id="rIdH${index + 1}"/>` : ''
  return `<w:sectPr>${header}<w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="1710" w:right="720" w:bottom="864" w:left="720" w:header="540" w:footer="360" w:gutter="0"/></w:sectPr>`
}

function rowWidth(row: ReportCell[]): number {
  return row.reduce((sum, cell) => sum + (cell.span ?? 1), 0)
}

function padRow(row: ReportCell[], width: number): ReportCell[] {
  const gap = width - rowWidth(row)
  if (gap <= 0) return row
  return [...row, { text: '', span: gap > 1 ? gap : undefined }]
}

function upper(value: string): string {
  return value.trim().toUpperCase()
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
