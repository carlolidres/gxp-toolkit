import { describe, expect, it } from 'vitest'

import { capabilityChartSvgs, chartInference, lineChartSvg } from './reportFigures'
import { buildCapabilityReportDoc, buildChartReportDoc, capabilityRowsFor, prepareChartReport } from './visualReportDoc'

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0))

function xml(bytes: Uint8Array) {
  return new TextDecoder().decode(bytes)
}

describe('visual reports', () => {
  it('keeps the selected capability batches and the sample heading', async () => {
    const rows = capabilityRowsFor(['25DQIE-2', '25DQIE-3', '25DQIE-4'], [4.02, 4.05, 4.1], ['25DQIE-2', '25DQIE-4'])
    expect(rows.map((row) => row.label)).toEqual(['25DQIE-2', '25DQIE-4'])
    const bytes = await buildCapabilityReportDoc({
      layout: { client: 'Inova', productName: 'Dequadin', formulationCode: 'DQIE', footer: 'Confidential' },
      stage: 'Bulk',
      parameter: 'THICKNESS',
      unit: 'mm',
      lsl: 3.7,
      usl: 4.1,
      rows,
      images: [{ png, cx: 1000, cy: 800 }],
    })
    const document = xml(bytes)
    const header = document
    expect(header).toContain('APPENDIX 6A: EVALUATION OF PROCESS CAPABILITY')
    expect(header).toContain('Stage: BULK')
    expect(header).toContain('INOVA')
    expect(header).toContain('w:ascii="Arial"')
    expect(header).toContain('w:sz w:val="20"')
    expect(header).toContain('w:sz w:val="18"')
    expect(header).toContain('w:u w:val="single"')
    expect(header).toContain('w:before="200"')
    expect(document).toContain('Descriptive Statistics: THICKNESS (mm)')
    expect(document).toContain('25DQIE-2')
    expect(document).not.toContain('25DQIE-3')
    expect(document).not.toContain('Calibri')
    expect(document).toContain('rIdImg1')
    expect(document).toContain('Confidential')
  })

  it('puts the chart inference on the next page in Arial', async () => {
    const prepared = prepareChartReport({
      title: 'MOISTURE CONTENT',
      stage: 'Granulation',
      specification: '0 - 4 %',
      usl: 4,
      lsl: 0,
      mode: 'batches',
      series: [{
        name: 'Moisture',
        keys: ['26DQIE-1'],
        points: [{ x: '26DQIE-1', value: 2.4 }, { x: '25DQIE-5', value: 2.1 }],
      }],
    }, ['26DQIE-1'])
    expect(prepared.figure.svg).toContain('MOISTURE CONTENT')
    expect(prepared.figure.svg).toContain('26DQIE-1')
    expect(prepared.rows).toEqual([['26DQIE-1', '2.40']])
    expect(prepared.inference.join(' ')).toContain('Inference'.length ? 'MOISTURE CONTENT' : '')
    const bytes = await buildChartReportDoc({
      layout: { client: 'Inova', productName: 'Dequadin', formulationCode: 'DQIE', footer: '' },
      stage: 'Granulation',
      appendix: prepared.appendix,
      headers: prepared.headers,
      rows: prepared.rows,
      inference: prepared.inference,
      image: { png, cx: 6134735, cy: 4112260 },
    })
    const document = xml(bytes)
    const header = document
    expect(header).toContain('APPENDIX 5A.1: GRAPH OF MOISTURE CONTENT TEST RESULT')
    expect(header).toContain('w:sz w:val="20"')
    expect(header).toContain('w:sz w:val="16"')
    expect(header).toContain('w:u w:val="single"')
    expect(document).toContain('w:br w:type="page"')
    expect(document.indexOf('Inference')).toBeGreaterThan(document.indexOf('w:br w:type="page"'))
    expect(document).toContain('w:orient="landscape"')
    expect(document).not.toContain('25DQIE-5')
    expect(capabilityChartSvgs({
      parameter: 'THICKNESS',
      stage: 'Bulk',
      unit: 'mm',
      lsl: 3.7,
      usl: 4.1,
      target: 3.9,
      values: [4.02, 4.05, 4.08, 4.1, 4.04],
    }).map((figure) => figure.svg).join('\n')).toContain('Boxplot of THICKNESS (Bulk)')
    expect(lineChartSvg({
      title: 'Average Tablet Weight',
      specification: '1.01 - 1.11 g',
      stage: 'COMPRESSED LOZENGES',
      usl: 1.11,
      lsl: 1.01,
      xLabels: ['25DQIE-2'],
      series: [{ name: 'Weight', keys: ['25DQIE-2'], points: [{ x: '25DQIE-2', value: 1.05 }] }],
    }).svg).toContain('COMPRESSED LOZENGES')
    expect(chartInference({
      title: 'Weight',
      stage: 'Bulk',
      specification: '',
      series: [{ name: 'Weight', keys: [], points: [{ x: 'A', value: 1 }, { x: 'B', value: 1.1 }] }],
    }).join(' ')).toContain('Weight')
  })
})
