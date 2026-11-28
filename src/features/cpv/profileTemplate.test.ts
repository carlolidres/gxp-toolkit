import { beforeEach, describe, expect, it } from 'vitest'

import { commitProfileBatch, equipmentSourceBatches, loadProductSectionWorkbook, saveProductSectionWorkbook, type ProfileBatchEntry } from './productProfileWorkbook'
import { addProfileMenu, commitProfileTemplate, defaultProfileTemplate, profileMenusSnapshot } from './profileTemplate'

const batch: ProfileBatchEntry = {
  uniqueBatchNo: '2025DQIE-2',
  moControlNo: '25DQIEP-2',
  poControlNo: '25DQIEP-2',
  productCode: '33900302',
  sku: "100's",
  mfgDate: '',
  expDate: '',
  fgReleasedDate: '',
  orders: [{ poControlNo: '25DQIEP-2', productCode: '33900302', sku: "100's", packSize: "100's" }],
}

describe('profile templates', () => {
  beforeEach(() => localStorage.clear())

  it('fills entry columns, keeps a sheet edit, and applies a changed template date', () => {
    saveProductSectionWorkbook('DQIE-TPL', 'raw-material', commitProfileBatch(loadProductSectionWorkbook('DQIE-TPL', 'raw-material'), batch, null))
    const sheet = loadProductSectionWorkbook('DQIE-TPL', 'holding-time').sheets[0]
    const first = commitProfileTemplate(sheet, equipmentSourceBatches('DQIE-TPL'), defaultProfileTemplate('holding-time'))
    expect(first.sheet.cells['1:0']).toBe('2025DQIE-2')
    expect(first.sheet.cells['1:1']).toBe('25DQIEP-2')
    expect(first.sheet.cells['1:4']).toBe('11 - 13 Jun 2025')
    const edited = { ...first.sheet, cells: { ...first.sheet.cells, '1:5': '3' } }
    const kept = commitProfileTemplate(edited, equipmentSourceBatches('DQIE-TPL'), first.template)
    expect(kept.sheet.cells['1:5']).toBe('3')
    const changed = {
      ...first.template,
      manual: { ...first.template.manual, '2025dqie-2|25dqiep-2|weigh': '12 - 14 Jun 2025' },
    }
    const applied = commitProfileTemplate(first.sheet, equipmentSourceBatches('DQIE-TPL'), changed)
    expect(applied.sheet.cells['1:4']).toBe('12 - 14 Jun 2025')
    expect(applied.sheet.cells['1:1']).toBe('25DQIEP-2')
  })

  it('uses the selected entry field on a custom row template for that product only', () => {
    saveProductSectionWorkbook('DQIE-DEV', 'raw-material', commitProfileBatch(loadProductSectionWorkbook('DQIE-DEV', 'raw-material'), batch, null))
    const template = defaultProfileTemplate('deviation-report')
    template.fields = template.fields.map((item) => item.id === 'deviation' ? { ...item, source: 'fgReleasedDate' as const } : item)
    const sheet = loadProductSectionWorkbook('DQIE-DEV', 'deviation-report').sheets[0]
    const applied = commitProfileTemplate(sheet, equipmentSourceBatches('DQIE-DEV'), { ...template, manual: { '2025dqie-2|25dqiep-2|detail': 'Leak' } })
    expect(applied.sheet.cells['1:0']).toBe('2025DQIE-2')
    expect(applied.sheet.cells['1:3']).toBe('')
    expect(applied.sheet.cells['1:4']).toBe('Leak')
    const rows = commitProfileTemplate(sheet, equipmentSourceBatches('DQIE-DEV'), { ...defaultProfileTemplate('menu-1'), axis: 'rows' })
    expect(rows.sheet.cells['0:0']).toBe('UNIQUE BATCH NO.')
    expect(rows.sheet.cells['0:1']).toBe('2025DQIE-2')
    const menu = addProfileMenu('DQIE-DEV', 'Cleaning')
    expect(profileMenusSnapshot('DQIE-DEV').map((item) => item.label)).toEqual(['Cleaning'])
    expect(profileMenusSnapshot('OTHER').some((item) => item.id === menu.id)).toBe(false)
    expect(loadProductSectionWorkbook('DQIE-DEV', menu.id).sheets[0].cells['0:0']).toBeUndefined()
  })
})
