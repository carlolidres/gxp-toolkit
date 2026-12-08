import { axisSize, DEFAULT_ROW_HEIGHT, writeAxisSize, type EquipmentSheet } from '../vmp/equipmentWorkbook'
import { profilePrintTable } from './profilePrint'
import { ANALYTICAL_STAGES, analyticalParameters, equipmentProcessKind, isEquipmentBreakerRow, loadProductSectionWorkbook, presentOtherDataSheet, profileGridLimits } from './productProfileWorkbook'

const LINK_SNIPPET = 'control-strategy:'

export type ControlMaterialLine = {
  name: string
  source: 'raw' | 'packaging'
  qty: string
  unit: string
}

export type ControlEquipmentLine = {
  name: string
  cpp: string
}

export type ControlCqaLine = {
  stage: string
  name: string
}

export type ControlStrategyLink = {
  material: string
  cma: string
  cmaKind: 'quantitative' | 'qualitative'
  equipment: string
  cpp: string
  stage: string
  cqa: string
  materials: ControlMaterialLine[]
  equipmentLines: ControlEquipmentLine[]
  cqaLines: ControlCqaLine[]
}

export type ControlMaterialChoice = {
  name: string
  source: 'raw' | 'packaging'
}

export type ControlStrategySection = 'material' | 'equipment' | 'cqa'

export function controlStrategySection(column: number): ControlStrategySection | null {
  if (column === 2) return 'material'
  if (column === 4) return 'equipment'
  if (column === 6) return 'cqa'
  return null
}

export type ControlCqa = { stage: string; name: string }

export function listControlMaterials(productId: string): string[] {
  return listControlMaterialChoices(productId).filter((item) => item.source === 'raw').map((item) => item.name)
}

export function listControlMaterialChoices(productId: string): ControlMaterialChoice[] {
  const choices: ControlMaterialChoice[] = []
  const add = (name: string, source: ControlMaterialChoice['source']) => {
    const cleaned = name.trim()
    if (!cleaned || cleaned.toLowerCase() === 'description' || cleaned.toLowerCase() === 'packaging material name') return
    if (choices.some((item) => item.source === source && item.name.toLowerCase() === cleaned.toLowerCase())) return
    choices.push({ name: cleaned, source })
  }
  for (const sheet of loadProductSectionWorkbook(productId, 'raw-material').sheets) {
    for (const name of profilePrintTable(sheet, 'raw-material').materials) add(name, 'raw')
  }
  for (const sheet of loadProductSectionWorkbook(productId, 'packaging-material').sheets) {
    const rows = profileGridLimits(sheet).rows
    for (let row = 4; row < rows; row += 1) add(String(sheet.cells[`${row}:0`] ?? ''), 'packaging')
  }
  return choices
}

export function listControlEquipment(productId: string): string[] {
  const names: string[] = []
  for (const sheet of loadProductSectionWorkbook(productId, 'equipment').sheets) {
    const header = equipmentProcessKind(sheet.name).packaging ? 5 : 4
    const rows = profileGridLimits(sheet).rows
    for (let row = header; row < rows; row += 1) {
      if (isEquipmentBreakerRow(sheet, row)) continue
      const name = String(sheet.cells[`${row}:0`] ?? '').trim()
      if (!name || names.some((item) => item.toLowerCase() === name.toLowerCase())) continue
      names.push(name)
    }
  }
  return names
}

export function listControlCqas(productId: string): ControlCqa[] {
  const found: ControlCqa[] = []
  for (const sheet of loadProductSectionWorkbook(productId, 'analytical-report').sheets) {
    const stored = String(sheet.snippets?.['analytical-stage'] ?? '').trim()
    const named = ANALYTICAL_STAGES.find((stage) => stage.toLowerCase() === sheet.name.trim().toLowerCase())
    const stage = stored || named || sheet.name.trim()
    if (!stage) continue
    for (const parameter of analyticalParameters(sheet)) {
      const name = parameter.name.trim()
      if (!name || name === '[Parameter]') continue
      if (found.some((item) => item.stage.toLowerCase() === stage.toLowerCase() && item.name.toLowerCase() === name.toLowerCase())) continue
      found.push({ stage, name })
    }
  }
  return found
}

export function readControlStrategy(sheet: EquipmentSheet, row: number): ControlStrategyLink | null {
  const stored = sheet.snippets?.[`${LINK_SNIPPET}${row}`]
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as Partial<ControlStrategyLink>
      if (parsed && typeof parsed === 'object' && hasStrategyContent(parsed)) return normalizeLink(parsed)
    } catch {
      // A damaged note falls back to the cells on the row.
    }
  }
  const material = cell(sheet, row, 2)
  const cma = splitTail(cell(sheet, row, 3))
  const equipment = cell(sheet, row, 4)
  const cpp = cell(sheet, row, 5)
  const cqaText = cell(sheet, row, 6)
  if (!material && !cma.text && !equipment && !cpp && !cqaText) return null
  const cqaLines = cqaText.split('\n').map((line) => splitTail(line)).filter((item) => item.text).map((item) => ({ stage: item.tail, name: item.text }))
  return normalizeLink({
    material,
    cma: cma.text,
    cmaKind: cma.tail.toLowerCase() === 'quantitative' ? 'quantitative' : 'qualitative',
    equipment,
    cpp,
    stage: cqaLines[0]?.stage ?? '',
    cqa: cqaLines.map((item) => item.name).join('\n'),
    materials: material.split('\n').map(parseMaterialLine).filter((item) => item.name),
    equipmentLines: zipLines(equipment, cpp),
    cqaLines,
  })
}

export function writeControlStrategy(sheet: EquipmentSheet, row: number, link: ControlStrategyLink, section: ControlStrategySection | 'all' = 'all'): EquipmentSheet {
  const previous = readControlStrategy(sheet, row) ?? emptyLink()
  const incoming = normalizeLink(link)
  const saved: ControlStrategyLink = section === 'all' ? incoming : {
    ...previous,
    ...(section === 'material' ? { material: incoming.material, materials: incoming.materials, cma: incoming.cma, cmaKind: incoming.cmaKind } : {}),
    ...(section === 'equipment' ? { equipment: incoming.equipment, equipmentLines: incoming.equipmentLines, cpp: incoming.cpp } : {}),
    ...(section === 'cqa' ? { stage: incoming.stage, cqa: incoming.cqa, cqaLines: incoming.cqaLines } : {}),
  }
  if ((section === 'all' || section === 'material') && (!saved.materials.length || !saved.cma)) throw new Error('Material and CMA are required.')
  if ((section === 'all' || section === 'equipment') && (!saved.equipmentLines.length || saved.equipmentLines.some((item) => !item.cpp))) throw new Error('Equipment and CPP are required.')
  if ((section === 'all' || section === 'cqa') && (!saved.cqaLines.length || saved.cqaLines.some((item) => !item.stage || !item.name))) throw new Error('Stage and CQA are required.')
  const cells = { ...sheet.cells }
  const columns: number[] = []
  if (section === 'all' || section === 'material') {
    cells[`${row}:2`] = saved.material
    cells[`${row}:3`] = `${saved.cma} (${saved.cmaKind === 'quantitative' ? 'Quantitative' : 'Qualitative'})`
    columns.push(2, 3)
  }
  if (section === 'all' || section === 'equipment') {
    cells[`${row}:4`] = saved.equipment
    cells[`${row}:5`] = saved.cpp
    columns.push(4, 5)
  }
  if (section === 'all' || section === 'cqa') {
    cells[`${row}:6`] = saved.cqaLines.map((item) => `${item.name} (${item.stage})`).join('\n')
    columns.push(6)
  }
  const styles = { ...(sheet.styles ?? {}) }
  for (const column of columns) {
    styles[`${row}:${column}`] = { ...styles[`${row}:${column}`], align: 'center', valign: 'middle', wrap: true, bold: false }
  }
  const lines = Math.max(1, ...columns.map((column) => String(cells[`${row}:${column}`] ?? '').split('\n').length))
  const height = Math.max(axisSize(sheet.rowHeights, sheet.rowSizes, row, DEFAULT_ROW_HEIGHT), lines * 20 + 4)
  const sized = writeAxisSize(sheet.rowHeights, sheet.rowSizes, row, height, DEFAULT_ROW_HEIGHT)
  return presentOtherDataSheet({
    ...sheet,
    cells,
    styles,
    rowHeights: sized.dense,
    rowSizes: sized.extra,
    snippets: { ...(sheet.snippets ?? {}), [`${LINK_SNIPPET}${row}`]: JSON.stringify(saved) },
  })
}

function normalizeLink(link: Partial<ControlStrategyLink>): ControlStrategyLink {
  const materials = (link.materials ?? []).map((item) => ({
    name: String(item.name ?? '').trim(),
    source: item.source === 'packaging' ? 'packaging' as const : 'raw' as const,
    qty: String(item.qty ?? '').trim(),
    unit: String(item.unit ?? '').trim(),
  })).filter((item) => item.name)
  const fromMaterial = materials.length ? materials : String(link.material ?? '').split('\n').map(parseMaterialLine).filter((item) => item.name)
  const equipmentLines = (link.equipmentLines ?? []).map((item) => ({
    name: String(item.name ?? '').trim(),
    cpp: String(item.cpp ?? '').trim(),
  })).filter((item) => item.name)
  const fromEquipment = equipmentLines.length ? equipmentLines : zipLines(String(link.equipment ?? ''), String(link.cpp ?? ''))
  const cqaLines = (link.cqaLines ?? []).map((item) => ({
    stage: String(item.stage ?? '').trim(),
    name: String(item.name ?? '').trim(),
  })).filter((item) => item.name)
  const fromCqa = cqaLines.length ? cqaLines : String(link.cqa ?? '').split('\n').map((line) => splitTail(line)).filter((item) => item.text).map((item) => ({
    stage: item.tail || String(link.stage ?? '').trim(),
    name: item.text,
  }))
  return {
    material: fromMaterial.map(materialLineText).join('\n'),
    cma: String(link.cma ?? '').trim(),
    cmaKind: link.cmaKind === 'quantitative' ? 'quantitative' : 'qualitative',
    equipment: fromEquipment.map((item) => item.name).join('\n'),
    cpp: fromEquipment.map((item) => item.cpp).join('\n'),
    stage: fromCqa[0]?.stage ?? String(link.stage ?? '').trim(),
    cqa: fromCqa.map((item) => item.name).join('\n'),
    materials: fromMaterial,
    equipmentLines: fromEquipment,
    cqaLines: fromCqa,
  }
}

function emptyLink(): ControlStrategyLink {
  return normalizeLink({})
}

function hasStrategyContent(link: Partial<ControlStrategyLink>): boolean {
  return Boolean(
    String(link.material ?? '').trim()
    || String(link.equipment ?? '').trim()
    || String(link.cqa ?? '').trim()
    || link.materials?.length
    || link.equipmentLines?.length
    || link.cqaLines?.length,
  )
}

function materialLineText(line: ControlMaterialLine): string {
  const amount = [line.qty, line.unit].filter(Boolean).join(' ')
  return amount ? `${line.name} — ${amount}` : line.name
}

function parseMaterialLine(value: string): ControlMaterialLine {
  const [name, amount] = value.split(' — ')
  const parts = (amount ?? '').trim().split(/\s+/).filter(Boolean)
  return {
    name: name.trim(),
    source: 'raw',
    qty: amount ? (parts[0] ?? '') : '',
    unit: amount ? parts.slice(1).join(' ') : '',
  }
}

function zipLines(names: string, values: string): ControlEquipmentLine[] {
  const left = names.split('\n').map((item) => item.trim()).filter(Boolean)
  const right = values.split('\n').map((item) => item.trim())
  return left.map((name, index) => ({ name, cpp: right[index] ?? '' }))
}

export type ControlCatalogRow = {
  productCode: string
  productName: string
  kind: string
  name: string
  section: 'raw-material' | 'packaging-material' | 'equipment'
}

export function controlCatalogRows(products: { product_code: string; product_name: string }[], kind: 'material' | 'equipment'): ControlCatalogRow[] {
  return products.flatMap((product): ControlCatalogRow[] => {
    const code = product.product_code.trim()
    if (!code) return []
    if (kind === 'equipment') {
      return listControlEquipment(code).map((name) => ({
        productCode: code,
        productName: product.product_name,
        kind: 'Equipment',
        name,
        section: 'equipment' as const,
      }))
    }
    return listControlMaterialChoices(code).map((item) => ({
      productCode: code,
      productName: product.product_name,
      kind: item.source === 'packaging' ? 'Packaging Material' : 'Raw Material',
      name: item.name,
      section: item.source === 'packaging' ? 'packaging-material' as const : 'raw-material' as const,
    }))
  })
}

function splitTail(value: string): { text: string; tail: string } {
  const match = /^(.*) \(([^()]*)\)$/.exec(value.trim())
  if (!match) return { text: value.trim(), tail: '' }
  return { text: match[1].trim(), tail: match[2].trim() }
}

function cell(sheet: EquipmentSheet, row: number, column: number): string {
  return String(sheet.cells[`${row}:${column}`] ?? '').trim()
}
