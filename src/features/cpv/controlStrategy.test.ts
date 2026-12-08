import { beforeEach, describe, expect, it } from 'vitest'

import { listControlCqas, listControlEquipment, listControlMaterialChoices, listControlMaterials, readControlStrategy, writeControlStrategy } from './controlStrategy'
import { addEquipmentBreakerRow, addOtherDataStepRow, addProfileMaterial, loadProductSectionWorkbook, nameAnalyticalStage, saveProductSectionWorkbook, writeAnalyticalParameter, writeEquipmentName, writeProfileHeader, writeProfilePackaging } from './productProfileWorkbook'

const material = { supplierName: '', supplierAddress: '', itemCode: '1', controlNos: [] as string[] }

describe('product control strategy material link', () => {
  beforeEach(() => localStorage.clear())

  it('fills a material row from raw material, equipment, and the analytical stage', () => {
    const code = 'DQIE-PCS'
    let raw = writeProfileHeader(loadProductSectionWorkbook(code, 'raw-material').sheets[0], { ...material, description: 'water purified' })
    raw = addProfileMaterial(raw, { ...material, description: 'gelatin' })
    const rawBook = loadProductSectionWorkbook(code, 'raw-material')
    saveProductSectionWorkbook(code, 'raw-material', { ...rawBook, sheets: [{ ...raw, id: rawBook.sheets[0].id }] })

    let equipment = writeEquipmentName(loadProductSectionWorkbook(code, 'equipment').sheets[0], 4, 'Blender')
    equipment = addEquipmentBreakerRow(equipment)
    const equipmentBook = loadProductSectionWorkbook(code, 'equipment')
    saveProductSectionWorkbook(code, 'equipment', { ...equipmentBook, sheets: [{ ...equipment, id: equipmentBook.sheets[0].id }] })

    const analyticalBook = loadProductSectionWorkbook(code, 'analytical-report')
    const analytical = writeAnalyticalParameter(analyticalBook.sheets[0], 5, {
      parameter: 'Appearance',
      specification: 'Orange lozenge',
      unit: '',
      kind: 'qualitative',
    })
    saveProductSectionWorkbook(code, 'analytical-report', nameAnalyticalStage({ ...analyticalBook, sheets: [{ ...analytical, id: analyticalBook.sheets[0].id }] }, analyticalBook.sheets[0].id, 'Bulk'))

    const packagingBook = loadProductSectionWorkbook(code, 'packaging-material')
    const packaging = writeProfilePackaging(packagingBook.sheets[0], 4, {
      name: 'Foil',
      description: '',
      itemNo: '',
      subItemNo: '',
      supplierName: '',
      supplierAddress: '',
    })
    saveProductSectionWorkbook(code, 'packaging-material', { ...packagingBook, sheets: [{ ...packaging, id: packagingBook.sheets[0].id }] })

    expect(listControlMaterials(code)).toEqual(['WATER PURIFIED', 'GELATIN'])
    expect(listControlMaterialChoices(code)).toEqual([
      { name: 'WATER PURIFIED', source: 'raw' },
      { name: 'GELATIN', source: 'raw' },
      { name: 'FOIL', source: 'packaging' },
    ])
    expect(listControlEquipment(code)).toEqual(['Blender'])
    expect(listControlCqas(code)).toEqual([{ stage: 'Bulk', name: 'Appearance' }])

    const row = writeControlStrategy(addOtherDataStepRow(loadProductSectionWorkbook(code, 'other-data').sheets[0]), 1, {
      material: 'GELATIN',
      cma: 'Bloom',
      cmaKind: 'quantitative',
      equipment: 'Blender',
      cpp: 'Speed',
      stage: 'Bulk',
      cqa: 'Appearance',
      materials: [{ name: 'GELATIN', source: 'raw', qty: '', unit: '' }],
      equipmentLines: [{ name: 'Blender', cpp: 'Speed' }],
      cqaLines: [{ stage: 'Bulk', name: 'Appearance' }],
    })
    expect(row.cells['1:2']).toBe('GELATIN')
    expect(row.cells['1:3']).toBe('Bloom (Quantitative)')
    expect(row.cells['1:4']).toBe('Blender')
    expect(row.cells['1:5']).toBe('Speed')
    expect(row.cells['1:6']).toBe('Appearance (Bulk)')
    expect(readControlStrategy(row, 1)).toMatchObject({ cmaKind: 'quantitative', stage: 'Bulk', cqa: 'Appearance' })
    const equipmentOnly = writeControlStrategy(row, 1, {
      material: '',
      cma: '',
      cmaKind: 'qualitative',
      equipment: 'Mixer',
      cpp: 'Time',
      stage: '',
      cqa: '',
      materials: [],
      equipmentLines: [
        { name: 'Mixer', cpp: 'Time' },
        { name: 'Blender', cpp: 'Speed' },
      ],
      cqaLines: [],
    }, 'equipment')
    expect(equipmentOnly.cells['1:2']).toBe('GELATIN')
    expect(equipmentOnly.cells['1:4']).toBe('Mixer\nBlender')
    expect(equipmentOnly.cells['1:5']).toBe('Time\nSpeed')
    expect(equipmentOnly.cells['1:6']).toBe('Appearance (Bulk)')
    const several = writeControlStrategy(equipmentOnly, 1, {
      material: '',
      cma: 'Bloom',
      cmaKind: 'quantitative',
      equipment: '',
      cpp: '',
      stage: '',
      cqa: '',
      materials: [
        { name: 'WATER PURIFIED', source: 'raw', qty: '5', unit: 'kg' },
        { name: 'FOIL', source: 'packaging', qty: '2', unit: 'pcs' },
      ],
      equipmentLines: [],
      cqaLines: [],
    }, 'material')
    expect(several.cells['1:2']).toBe('WATER PURIFIED — 5 kg\nFOIL — 2 pcs')
    expect(several.cells['1:4']).toBe('Mixer\nBlender')
    expect(readControlStrategy(several, 1)?.materials.map((item) => item.source)).toEqual(['raw', 'packaging'])
    expect(listControlCqas(code).map((item) => item.name)).not.toContain('[Parameter]')
  })
})
