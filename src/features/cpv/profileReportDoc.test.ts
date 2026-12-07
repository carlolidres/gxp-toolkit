import { beforeEach, describe, expect, it } from 'vitest'

import { addProfileBatch, addProfileMaterial, loadProductSectionWorkbook, saveProductSectionWorkbook, writeProfileHeader } from './productProfileWorkbook'
import { addProfileMenu } from './profileTemplate'
import { buildProfileReportDoc } from './profileReportDoc'

const batch = {
  moControlNo: 'MO-1',
  poControlNo: 'PO-1',
  productCode: 'DQIE',
  sku: "100's",
  mfgDate: '',
  expDate: '',
  fgReleasedDate: '2025-06-01',
}

describe('profile report document', () => {
  beforeEach(() => localStorage.clear())

  it('writes the open sheet only, one page for each group of columns', async () => {
    let sheet = writeProfileHeader(loadProductSectionWorkbook('DQIE-RPT', 'raw-material').sheets[0], {
      description: 'water purified',
      supplierName: '',
      supplierAddress: '',
      itemCode: '00188835',
      controlNos: [],
    })
    sheet = addProfileBatch(sheet, { ...batch, uniqueBatchNo: '2025DQIE-2' })
    sheet = addProfileBatch(sheet, { ...batch, uniqueBatchNo: '2025DQIE-3', fgReleasedDate: '2025-08-01' })
    for (const name of ['starch', 'gelatin', 'glucose', 'sunset yellow', 'citric acid']) {
      sheet = addProfileMaterial(sheet, {
        description: name,
        supplierName: '',
        supplierAddress: '',
        itemCode: '00188839',
        controlNos: [],
      })
    }
    const book = loadProductSectionWorkbook('DQIE-RPT', 'raw-material')
    const open = { ...sheet, id: book.sheets[0].id, name: 'Bulk' }
    const other = { ...sheet, id: 'other-sheet', name: "100's", cells: { ...sheet.cells, '0:1': 'ONLY-OTHER-SHEET' } }
    saveProductSectionWorkbook('DQIE-RPT', 'raw-material', { ...book, activeSheetId: open.id, sheets: [open, other] })
    addProfileMenu('DQIE-RPT', 'Cleaning')

    const bytes = await buildProfileReportDoc({
      productCode: 'DQIE-RPT',
      layout: {
        client: 'Inova Pharmaceuticals (Singapore) Pte Ltd',
        productName: 'Dequadin 250mcg Lozenges Orange (Export)',
        formulationCode: 'dqie',
        footer: 'Controlled copy',
      },
      batches: ['2025DQIE-2'],
      currentSection: 'raw-material',
      sheetId: open.id,
    })
    const xml = new TextDecoder().decode(bytes)
    expect(String.fromCharCode(...bytes.slice(0, 2))).toBe('PK')
    expect(xml).toContain('APPENDIX 1: RAW MATERIALS TABULATION')
    expect(xml).not.toContain('APPENDIX 2: PACKAGING MATERIALS TABULATION')
    expect(xml).not.toContain('CLEANING TABULATION')
    expect(xml).not.toContain('ONLY-OTHER-SHEET')
    expect(xml).toContain('Client: INOVA PHARMACEUTICALS (SINGAPORE) PTE LTD')
    expect(xml).toContain('Product Name: DEQUADIN 250MCG LOZENGES ORANGE (EXPORT)')
    expect(xml).toContain('Formulation Code: DQIE')
    expect(xml).toContain('Controlled copy')
    expect(xml).toContain(' PAGE ')
    expect(xml).toContain('WATER PURIFIED')
    expect(xml).toContain('CITRIC ACID')
    expect(xml.match(/w:type="page"/g)).toHaveLength(1)
    expect(xml).toContain('2025DQIE-2')
    expect(xml).not.toContain('2025DQIE-3')
    expect(xml).toContain('w:ascii="Arial"')
    expect(xml).not.toContain('Calibri')
    expect(xml).toContain('w:sz w:val="20"')
    expect(xml).not.toContain('w:sz w:val="16"')
    expect(xml).toContain('w:line="240"')
    expect(xml).toContain('w:trHeight w:val="920"')
  })
})
