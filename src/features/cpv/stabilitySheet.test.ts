import { beforeEach, describe, expect, it } from 'vitest'

import { addOtherDataBreakerRow, addOtherDataStepRow, addStabilityParameterSheet, addStabilityTimepoint, applyHoldingTimeTemplate, commitProfileBatch, commitStabilityStudy, emptyStabilityStudy, equipmentSourceBatches, isOtherDataBreakerRow, loadProductSectionWorkbook, profileGridLimits, readStabilityStudy, saveProductSectionWorkbook, setStabilityParameter, type ProfileBatchEntry } from './productProfileWorkbook'

const batch: ProfileBatchEntry = {
  uniqueBatchNo: '',
  moControlNo: '',
  poControlNo: '',
  productCode: '',
  sku: '',
  mfgDate: '',
  expDate: '',
  fgReleasedDate: '',
}

describe('stability sheet', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps study columns independent of raw-material batches and names the sheet from the parameter', () => {
    let book = loadProductSectionWorkbook('DQIE', 'raw-material')
    book = commitProfileBatch(book, { ...batch, uniqueBatchNo: '2025DQIE-2', moControlNo: '25DQIEP-2', poControlNo: '25DQIEP-2' }, null)
    book = commitProfileBatch(book, { ...batch, uniqueBatchNo: '2025DQIE-3', moControlNo: '25DQIE-3', poControlNo: '25DQIEP-3' }, null)
    saveProductSectionWorkbook('DQIE', 'raw-material', book)

    const loaded = loadProductSectionWorkbook('DQIE', 'stability')
    const sheet = loaded.sheets[0]
    expect(sheet.name).toBe('Parameter')
    expect(sheet.cells['0:0']).toBe('Test Points')
    expect(sheet.cells['0:1']).toBe('Parameter')
    expect(sheet.cells['1:1']).toBeUndefined()
    expect(sheet.cells['2:0']).toBe('Initial')
    expect(Object.values(sheet.cells)).not.toContain('25DQIEP-2')
    expect(Object.values(sheet.cells)).not.toContain('Item Code')

    const study = commitStabilityStudy(sheet, null, {
      ...emptyStabilityStudy(),
      genericName: 'Dequalinium',
      uniqueBatchNo: 'UB-9',
      moControlNo: 'MO-9',
      poControlNo: 'PO-9',
    })
    expect(study.cells['1:1']).toBe('PO-9')
    expect(study.cells['1:1']).not.toBe('MO-9')
    expect(readStabilityStudy(study, 1)?.uniqueBatchNo).toBe('UB-9')
    expect(readStabilityStudy(study, 1)?.moControlNo).toBe('MO-9')
    expect(() => commitStabilityStudy(study, null, { ...emptyStabilityStudy(), poControlNo: 'po-9' })).toThrow(/already/)
    expect(() => commitStabilityStudy(study, null, emptyStabilityStudy())).toThrow(/PO Control/)

    const named = setStabilityParameter({ ...loaded, sheets: [study] }, study.id, 'MOISTURE CONTENT', '%')
    expect(named.sheets[0].name).toBe('MOISTURE CONTENT (%)')
    expect(named.sheets[0].cells['0:1']).toBe('MOISTURE CONTENT (%)')

    const added = addStabilityParameterSheet(named, 'ASSAY', 'mg')
    const created = added.sheets.find((item) => item.id === added.activeSheetId)
    expect(created?.name).toBe('ASSAY (mg)')
    expect(created?.cells['0:1']).toBe('ASSAY (mg)')
    expect(created?.cells['2:0']).toBe('Initial')

    const timed = addStabilityTimepoint(study, 6)
    expect(timed.cells['3:0']).toBe('6 Months')
    expect(addStabilityTimepoint(timed, 1).cells['4:0']).toBe('1 Month')
    expect(() => addStabilityTimepoint(timed, 6)).toThrow(/already/)
  })

  it('opens other data with the process header and leaves the other plain sheets blank', () => {
    const loaded = loadProductSectionWorkbook('DQIE', 'other-data')
    const other = loaded.sheets[0]
    expect([other.cells['0:0'], other.cells['0:1'], other.cells['0:2'], other.cells['0:3'], other.cells['0:4'], other.cells['0:5'], other.cells['0:6']]).toEqual(['BMR Step No.', 'Procedure', 'Material', 'CMA', 'Equipment', 'CPP', 'CQA'])
    expect(other.styles['0:0']?.bold).toBe(true)
    expect(other.styles['0:6']?.align).toBe('center')

    saveProductSectionWorkbook('DQIE', 'other-data', { ...loaded, sheets: [{ ...other, cells: { ...other.cells, '0:1': 'Process step' } }] })
    expect(loadProductSectionWorkbook('DQIE', 'other-data').sheets[0].cells['0:1']).toBe('Process step')
    const fresh = loadProductSectionWorkbook('DQIE-OTHER', 'other-data').sheets[0]
    expect(profileGridLimits(fresh)).toEqual({ rows: 1, columns: 7 })
    const step = addOtherDataStepRow(fresh)
    expect(profileGridLimits(step).rows).toBe(2)
    expect(isOtherDataBreakerRow(step, 1)).toBe(false)
    const breaker = addOtherDataBreakerRow(step)
    expect(isOtherDataBreakerRow(breaker, 2)).toBe(true)
    expect(breaker.merges).toEqual([{ r1: 2, c1: 0, r2: 2, c2: 6 }])

    const holding = loadProductSectionWorkbook('DQIE', 'holding-time').sheets[0]
    expect(holding.cells['0:0']).toBe('UNIQUE BATCH NO.')
    expect(holding.cells['0:10']).toBe('STRIP/ PACKAGING DATE')
    expect(holding.cells['1:0']).toBeUndefined()

    for (const section of ['deviation-report', 'product-complaints']) {
      const sheet = loadProductSectionWorkbook('DQIE', section).sheets[0]
      expect(sheet.cells['0:0']).toBeUndefined()
      expect(sheet.cells['0:1']).toBeUndefined()
      expect(Object.values(sheet.cells)).not.toContain('DESCRIPTION')
      expect(Object.values(sheet.cells)).not.toContain('Item Code')
    }
  })

  it('fills holding-time identity from raw material and keeps the sample dates editable', () => {
    const raw = commitProfileBatch(loadProductSectionWorkbook('DQIE-HOLD', 'raw-material'), {
      ...batch,
      uniqueBatchNo: '2025DQIE-2',
      moControlNo: '25DQIEP-2',
      poControlNo: '25DQIEP-2',
      productCode: '33900302',
      sku: "100's",
      orders: [{ poControlNo: '25DQIEP-2', productCode: '33900302', sku: "100's", packSize: "100's" }],
    }, null)
    saveProductSectionWorkbook('DQIE-HOLD', 'raw-material', raw)
    const applied = applyHoldingTimeTemplate(loadProductSectionWorkbook('DQIE-HOLD', 'holding-time').sheets[0], equipmentSourceBatches('DQIE-HOLD'))
    expect(applied.cells['1:0']).toBe('2025DQIE-2')
    expect(applied.cells['1:1']).toBe('25DQIEP-2')
    expect(applied.cells['1:2']).toBe('25DQIEP-2')
    expect(applied.cells['1:3']).toBe("100's")
    expect(applied.cells['1:4']).toBe('11 - 13 Jun 2025')
    const edited = { ...applied, cells: { ...applied.cells, '1:5': '3' } }
    const again = applyHoldingTimeTemplate(edited, equipmentSourceBatches('DQIE-HOLD'))
    expect(again.cells['1:5']).toBe('3')
    expect(again.cells['1:1']).toBe('25DQIEP-2')
  })
})
