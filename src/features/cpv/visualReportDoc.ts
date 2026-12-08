import type { ReportLayout } from './profileReportDoc'
import { capabilityStats } from './processCapability'
import { zipStoredFiles } from '../vmp/workbookXlsx'
import { chartInference, lineChartSvg, type LineSeries } from './reportFigures'

const FONT = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>'
const SZ8 = '<w:sz w:val="16"/><w:szCs w:val="16"/>'
const SZ9 = '<w:sz w:val="18"/><w:szCs w:val="18"/>'
const SZ10 = '<w:sz w:val="20"/><w:szCs w:val="20"/>'
const SINGLE = '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>'

export type ReportImage = { png: Uint8Array; cx: number; cy: number }

function xml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function upper(value: string): string {
  return value.trim().toUpperCase()
}

function num(value: number): string {
  if (!Number.isFinite(value)) return ''
  const absolute = Math.abs(value)
  if (absolute >= 100) return value.toFixed(2)
  if (absolute >= 1) return value.toFixed(2)
  return value.toFixed(4)
}

function run(size: string, text: string, bold = false, underline = false): string {
  return `<w:r><w:rPr>${FONT}${size}${bold ? '<w:b/>' : ''}${underline ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
}

function paragraph(text: string, size: string, options?: { bold?: boolean; underline?: boolean; center?: boolean; before?: number; after?: number }): string {
  const spacing = `<w:spacing w:before="${options?.before ?? 0}" w:after="${options?.after ?? 0}" w:line="240" w:lineRule="auto"/>`
  const align = options?.center ? '<w:jc w:val="center"/>' : ''
  return `<w:p><w:pPr>${spacing}${align}<w:rPr>${FONT}${size}</w:rPr></w:pPr>${text ? run(size, text, options?.bold, options?.underline) : ''}</w:p>`
}

function gap(): string {
  return paragraph('', SZ10, { before: 200, after: 80 })
}

function heading(text: string): string {
  return paragraph(text, SZ10, { bold: true, underline: true, before: 240, after: 80 })
}

function pageBreak(): string {
  return `<w:p><w:pPr>${SINGLE}</w:pPr><w:r><w:br w:type="page"/></w:r></w:p>`
}

function field(size: string, instruction: string): string {
  const mark = `<w:r><w:rPr>${FONT}${size}</w:rPr>`
  return `${mark}<w:fldChar w:fldCharType="begin"/></w:r>${mark}<w:instrText xml:space="preserve">${instruction}</w:instrText></w:r>${mark}<w:fldChar w:fldCharType="separate"/></w:r>${mark}<w:t>1</w:t></w:r>${mark}<w:fldChar w:fldCharType="end"/></w:r>`
}

function footerXml(footer: string): string {
  const note = footer.trim() ? paragraph(footer.trim(), SZ8, { center: true, before: 40, after: 40 }) : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
${note}
<w:p><w:pPr>${SINGLE}<w:jc w:val="center"/><w:rPr>${FONT}${SZ10}</w:rPr></w:pPr>
${run(SZ10, 'Page ')}${field(SZ10, ' PAGE ')}${run(SZ10, ' of ')}${field(SZ10, ' NUMPAGES ')}
</w:p>
</w:ftr>`
}

function headerXml(lines: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
${lines.map((line, index) => paragraph(line, SZ10, { bold: true, underline: index === 0, before: index === 0 ? 0 : 40, after: 40 })).join('')}
</w:hdr>`
}

function cell(text: string, size: string, header: boolean, align: 'left' | 'center'): string {
  const shade = header ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : ''
  const color = header ? '94A3B8' : 'E2E8F0'
  const bottom = header ? '0F172A' : 'E2E8F0'
  const bottomWeight = header ? '12' : '4'
  const edges = `<w:top w:val="single" w:sz="4" w:space="0" w:color="${color}"/><w:left w:val="single" w:sz="4" w:space="0" w:color="${color}"/><w:bottom w:val="single" w:sz="${bottomWeight}" w:space="0" w:color="${bottom}"/><w:right w:val="single" w:sz="4" w:space="0" w:color="${color}"/>`
  const margin = '<w:tcMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar>'
  return `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${shade}<w:vAlign w:val="center"/><w:tcBorders>${edges}</w:tcBorders>${margin}</w:tcPr><w:p><w:pPr>${SINGLE}<w:jc w:val="${align}"/><w:rPr>${FONT}${size}</w:rPr></w:pPr>${run(size, text, header)}</w:p></w:tc>`
}

function table(rows: string[][], size: string, header = true): string {
  const width = Math.max(1, ...rows.map((row) => row.length))
  const total = 9000
  const column = Math.floor(total / width)
  const grid = Array.from({ length: width }, () => `<w:gridCol w:w="${column}"/>`).join('')
  const edge = '<w:top w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:left w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:right w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/>'
  const body = rows.map((row, index) => {
    const isHeader = header && index === 0
    return `<w:tr><w:trPr><w:cantSplit/>${isHeader ? '<w:tblHeader/>' : ''}</w:trPr>${Array.from({ length: width }, (_, cellIndex) => cell(row[cellIndex] ?? '', size, isHeader, isHeader || cellIndex > 0 ? 'center' : 'left')).join('')}</w:tr>`
  }).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblBorders>${edge}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`
}

function drawing(index: number, image: ReportImage): string {
  return `<w:p><w:pPr><w:spacing w:before="200" w:after="120" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>
<wp:inline distT="0" distB="0" distL="0" distR="0">
<wp:extent cx="${image.cx}" cy="${image.cy}"/>
<wp:effectExtent l="0" t="0" r="0" b="0"/>
<wp:docPr id="${index + 1}" name="Chart ${index + 1}"/>
<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>
<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:nvPicPr><pic:cNvPr id="0" name="chart-${index + 1}.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rIdImg${index + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${image.cx}" cy="${image.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic>
</a:graphicData>
</a:graphic>
</wp:inline>
</w:drawing></w:r></w:p>`
}

function section(orient: 'portrait' | 'landscape'): string {
  const landscape = orient === 'landscape'
  const size = landscape
    ? '<w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>'
    : '<w:pgSz w:w="12240" w:h="15840" w:orient="portrait"/>'
  const margin = landscape
    ? '<w:pgMar w:top="1000" w:right="2160" w:bottom="640" w:left="720" w:header="720" w:footer="410" w:gutter="0"/>'
    : '<w:pgMar w:top="1872" w:right="792" w:bottom="432" w:left="1800" w:header="720" w:footer="720" w:gutter="0"/>'
  return `<w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/><w:footerReference w:type="default" r:id="rIdFooter"/>${size}${margin}</w:sectPr>`
}

function packageDoc(header: string[], body: string, footer: string, images: ReportImage[], orient: 'portrait' | 'landscape', size: string): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  const imageRels = images.map((_, index) => (
    `<Relationship Id="rIdImg${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${index + 1}.png"/>`
  )).join('')
  const files: { name: string; data: Uint8Array }[] = [
    { name: '[Content_Types].xml', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
</Types>`) },
    { name: '_rels/.rels', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`) },
    { name: 'word/_rels/document.xml.rels', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
<Relationship Id="rIdH1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
${imageRels}
</Relationships>`) },
    { name: 'word/styles.xml', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>${FONT}${size}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${SINGLE}</w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr>${SINGLE}</w:pPr><w:rPr>${FONT}${size}</w:rPr></w:style>
</w:styles>`) },
    { name: 'word/settings.xml', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>`) },
    { name: 'word/header1.xml', data: encoder.encode(headerXml(header)) },
    { name: 'word/footer1.xml', data: encoder.encode(footerXml(footer)) },
    { name: 'word/document.xml', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>${body}${section(orient)}</w:body>
</w:document>`) },
  ]
  images.forEach((image, index) => files.push({ name: `word/media/image${index + 1}.png`, data: image.png }))
  return zipStoredFiles(files)
}

function headerLines(appendix: string, stage: string, layout: ReportLayout): string[] {
  return [
    appendix,
    `Stage: ${upper(stage)}`,
    `Client: ${upper(layout.client)}`,
    `Product Name: ${upper(layout.productName)}`,
    `Formulation Code: ${upper(layout.formulationCode)}`,
  ]
}

export function capabilityRowsFor(labels: string[], values: number[], batches: string[]): { label: string; value: number }[] {
  const chosen = new Set(batches.map((batch) => batch.trim().toLowerCase()).filter(Boolean))
  return labels.flatMap((label, index) => {
    const value = values[index]
    if (!Number.isFinite(value) || !chosen.has(label.trim().toLowerCase())) return []
    return [{ label, value }]
  })
}

export function buildCapabilityReportDoc(input: {
  layout: ReportLayout
  stage: string
  parameter: string
  unit: string
  lsl: number
  usl: number
  rows: { label: string; value: number }[]
  images: ReportImage[]
}): Promise<Uint8Array> {
  if (!input.rows.length) throw new Error('Choose a batch that has a numeric result for this parameter.')
  const values = input.rows.map((row) => row.value)
  const stats = capabilityStats(values, input.lsl, input.usl)
  const mid = Math.ceil(input.rows.length / 2)
  const paired = Array.from({ length: mid }, (_, index) => {
    const left = input.rows[index]
    const right = input.rows[index + mid]
    return [left?.label ?? '', left ? num(left.value) : '', '', right?.label ?? '', right ? num(right.value) : '']
  })
  const unit = input.unit ? `(${input.unit})` : ''
  const statsRow = stats
    ? [input.parameter, String(stats.n), num(stats.mean), num(stats.stdev), num(stats.min), num(stats.max)]
    : [input.parameter, String(values.length), '', '', '', '']
  const captions = ['Boxplot', 'Capability histogram', 'I-MR chart', 'Run chart', 'Process capability sixpack']
  const body = [
    table([['Control No.', input.parameter, '', 'Control No.', input.parameter], ...paired], SZ9),
    gap(),
    heading(`Descriptive Statistics: ${input.parameter}${input.unit ? ` (${input.unit})` : ''}`),
    table([['Variable', 'N', 'Mean', 'StDev', `Minimum${unit}`, `Maximum${unit}`], statsRow], SZ9),
    ...input.images.flatMap((image, index) => [
      gap(),
      drawing(index, image),
      paragraph(captions[index] ?? `Chart ${index + 1}`, SZ8, { center: true, before: 40, after: 80 }),
    ]),
  ].join('')
  return packageDoc(
    headerLines('APPENDIX 6A: EVALUATION OF PROCESS CAPABILITY', input.stage, input.layout),
    body,
    input.layout.footer,
    input.images,
    'portrait',
    SZ10,
  )
}

export type ChartDraft = {
  title: string
  stage: string
  specification: string
  usl: number | null
  lsl: number | null
  mode: 'batches' | 'studies'
  series: LineSeries[]
  notes?: { key: string; text: string }[]
}

export function prepareChartReport(draft: ChartDraft, batches: string[]) {
  const chosen = new Set(batches.map((batch) => batch.trim().toLowerCase()).filter(Boolean))
  const series = draft.mode === 'studies'
    ? draft.series.filter((item) => item.keys.some((key) => chosen.has(key.trim().toLowerCase())))
    : draft.series.map((item) => ({ ...item, points: item.points.filter((point) => chosen.has(point.x.trim().toLowerCase())) })).filter((item) => item.points.length)
  if (!series.length) throw new Error('Choose a batch that has a numeric result on this chart.')
  const xLabels = draft.mode === 'studies'
    ? [...new Set(series.flatMap((item) => item.points.map((point) => point.x)))]
    : [...new Set(series.flatMap((item) => item.points.map((point) => point.x)))]
  const figure = lineChartSvg({
    title: draft.title,
    specification: draft.specification,
    stage: draft.stage,
    usl: draft.usl,
    lsl: draft.lsl,
    xLabels,
    series,
  })
  const headers = draft.mode === 'studies' ? ['Time', ...series.map((item) => item.name)] : ['Control No.', ...series.map((item) => item.name)]
  const rows = xLabels.map((label) => [
    label,
    ...series.map((item) => {
      const point = item.points.find((entry) => entry.x === label)
      return point ? num(point.value) : ''
    }),
  ])
  return {
    figure,
    headers,
    rows,
    inference: chartInference({
      title: draft.title,
      stage: draft.stage,
      specification: draft.specification,
      series,
      extra: (draft.notes ?? []).filter((note) => series.some((item) => item.name.toLowerCase() === note.key.toLowerCase() || item.keys.some((key) => key.toLowerCase() === note.key.toLowerCase()))).map((note) => note.text),
    }),
    appendix: `APPENDIX 5A.1: GRAPH OF ${upper(draft.title)} TEST RESULT`,
  }
}

export function buildChartReportDoc(input: {
  layout: ReportLayout
  stage: string
  appendix: string
  headers: string[]
  rows: string[][]
  inference: string[]
  image: ReportImage
}): Promise<Uint8Array> {
  const body = [
    drawing(0, input.image),
    paragraph('Graph of the selected results.', SZ8, { center: true, before: 40, after: 80 }),
    gap(),
    table([input.headers, ...input.rows], SZ9),
    pageBreak(),
    heading('Inference'),
    ...input.inference.map((line) => paragraph(line, SZ8, { before: 40, after: 80 })),
  ].join('')
  return packageDoc(headerLines(input.appendix, input.stage, input.layout), body, input.layout.footer, [input.image], 'landscape', SZ10)
}
