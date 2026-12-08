import { capabilityStats, type CapabilityStats } from './processCapability'
import { ipcNelsonSignals, ipcRunObservation } from './productProfileWorkbook'

export type Figure = { svg: string; width: number; height: number }

const COLORS = ['#1a73e8', '#188038', '#e37400', '#9334e6', '#c5221f', '#007b83']

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function num(value: number): string {
  if (!Number.isFinite(value)) return ''
  const absolute = Math.abs(value)
  if (absolute >= 100) return value.toFixed(2)
  if (absolute >= 1) return value.toFixed(2)
  return value.toFixed(4)
}

function wrap(width: number, height: number, body: string): Figure {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="#e4e4e4"/>
${body}
</svg>`
  return { svg, width, height }
}

function ticks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) return [min]
  const step = (max - min) / count
  return Array.from({ length: count + 1 }, (_, index) => min + step * index)
}

function pdf(value: number, mean: number, sigma: number): number {
  if (!(sigma > 0)) return 0
  const z = (value - mean) / sigma
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI))
}

export function svgToPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('The chart could not be drawn.'))
        return
      }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0, width, height)
      canvas.toBlob(async (blob) => {
        URL.revokeObjectURL(url)
        if (!blob) {
          reject(new Error('The chart could not be drawn.'))
          return
        }
        resolve(new Uint8Array(await blob.arrayBuffer()))
      }, 'image/png')
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('The chart could not be drawn.'))
    }
    image.src = url
  })
}

function plotFrame(x: number, y: number, w: number, h: number, yMin: number, yMax: number, marks: number[]): string {
  const yAt = (value: number) => y + h - ((value - yMin) / (yMax - yMin || 1)) * h
  const lines = marks.map((mark) => `<line x1="${x}" y1="${yAt(mark)}" x2="${x + w}" y2="${yAt(mark)}" stroke="#f2f2f2"/>
<text x="${x - 6}" y="${yAt(mark) + 4}" text-anchor="end" font-family="Arial" font-size="11" fill="#333">${esc(num(mark))}</text>`).join('')
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#222"/>${lines}`
}

export function capabilityChartSvgs(input: {
  parameter: string
  stage: string
  unit: string
  lsl: number
  usl: number
  target: number
  values: number[]
}): Figure[] {
  const stats = capabilityStats(input.values, input.lsl, input.usl)
  if (!stats) return []
  const title = `${input.parameter} (${input.stage})`
  return [
    boxplot(title, input, stats),
    histogram(title, input, stats),
    individuals(title, input, stats),
    runChart(title, input, stats),
    sixpack(title, input, stats),
  ]
}

function boxplot(title: string, input: { parameter: string; unit: string; lsl: number; usl: number }, stats: CapabilityStats): Figure {
  const width = 960
  const height = 640
  const x = 150
  const y = 70
  const w = 660
  const h = 500
  const low = Math.min(input.lsl, stats.min)
  const high = Math.max(input.usl, stats.max)
  const pad = (high - low) * 0.08 || 1
  const yMin = low - pad
  const yMax = high + pad
  const yAt = (value: number) => y + h - ((value - yMin) / (yMax - yMin)) * h
  const mid = x + w / 2
  const box = 120
  const unit = input.unit ? ` (${input.unit})` : ''
  const specs = [input.lsl, input.usl].map((limit) => `<line x1="${x}" y1="${yAt(limit)}" x2="${x + w}" y2="${yAt(limit)}" stroke="#c5221f" stroke-width="1.5"/>
<text x="${x + w + 8}" y="${yAt(limit) + 4}" font-family="Arial" font-size="12" fill="#c5221f">${esc(num(limit))}</text>`).join('')
  const body = `<text x="${width / 2}" y="36" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700" fill="#111">Boxplot of ${esc(title)}</text>
<text x="28" y="${y + h / 2}" text-anchor="middle" font-family="Arial" font-size="13" transform="rotate(-90 28 ${y + h / 2})">${esc(input.parameter + unit)}</text>
${plotFrame(x, y, w, h, yMin, yMax, ticks(yMin, yMax))}
${specs}
<line x1="${mid}" y1="${yAt(stats.min)}" x2="${mid}" y2="${yAt(stats.max)}" stroke="#444"/>
<line x1="${mid - 24}" y1="${yAt(stats.min)}" x2="${mid + 24}" y2="${yAt(stats.min)}" stroke="#444"/>
<line x1="${mid - 24}" y1="${yAt(stats.max)}" x2="${mid + 24}" y2="${yAt(stats.max)}" stroke="#444"/>
<rect x="${mid - box / 2}" y="${yAt(stats.q3)}" width="${box}" height="${Math.max(1, yAt(stats.q1) - yAt(stats.q3))}" fill="#8fafd6" stroke="#333"/>
<line x1="${mid - box / 2}" y1="${yAt(stats.median)}" x2="${mid + box / 2}" y2="${yAt(stats.median)}" stroke="#222" stroke-width="2"/>`
  return wrap(width, height, body)
}

function histogram(title: string, input: { lsl: number; usl: number; target: number; values: number[] }, stats: CapabilityStats): Figure {
  const width = 960
  const height = 640
  const x = 250
  const y = 70
  const w = 430
  const h = 390
  const bins = 10
  const low = input.lsl
  const high = input.usl
  const span = high - low || 1
  const counts = Array.from({ length: bins }, () => 0)
  for (const value of input.values) {
    const index = Math.min(bins - 1, Math.max(0, Math.floor(((value - low) / span) * bins)))
    counts[index] += 1
  }
  const peak = Math.max(...counts, 1)
  const curve = Array.from({ length: 80 }, (_, index) => {
    const value = low + (span * index) / 79
    return { value, overall: pdf(value, stats.mean, stats.stdev), within: pdf(value, stats.mean, stats.withinSigma) }
  })
  const curvePeak = Math.max(...curve.flatMap((point) => [point.overall, point.within]), 0.0001)
  const xAt = (value: number) => x + ((value - low) / span) * w
  const bar = counts.map((count, index) => {
    const bh = (count / peak) * (h * 0.86)
    const bx = x + (index * w) / bins
    return `<rect x="${bx + 2}" y="${y + h - bh}" width="${w / bins - 4}" height="${bh}" fill="#7aa0cf" stroke="#fff"/>`
  }).join('')
  const path = (key: 'overall' | 'within', color: string) => {
    const d = curve.map((point, index) => `${index ? 'L' : 'M'} ${xAt(point.value)} ${y + h - (point[key] / curvePeak) * (h * 0.86)}`).join(' ')
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2"/>`
  }
  const limit = (value: number, label: string, color: string) => `<line x1="${xAt(value)}" y1="${y}" x2="${xAt(value)}" y2="${y + h}" stroke="${color}" stroke-width="1.4"/>
<text x="${xAt(value)}" y="${y - 6}" text-anchor="middle" font-family="Arial" font-size="12" fill="${color}">${label}</text>`
  const side = (sx: number, rows: string[]) => `<rect x="${sx}" y="78" width="210" height="${rows.length * 22 + 16}" fill="#fff" stroke="#222"/>
${rows.map((row, index) => `<text x="${sx + 10}" y="${100 + index * 22}" font-family="Arial" font-size="13" fill="#111">${esc(row)}</text>`).join('')}`
  const body = `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Arial" font-size="20" font-weight="700">Process Capability Report for ${esc(title)}</text>
${plotFrame(x, y, w, h, 0, 1, [])}
${bar}
${path('within', '#444')}
${path('overall', '#c5221f')}
${limit(input.lsl, 'LSL', '#c5221f')}
${limit(input.target, 'Target', '#188038')}
${limit(input.usl, 'USL', '#c5221f')}
${ticks(low, high, 4).map((mark) => `<text x="${xAt(mark)}" y="${y + h + 18}" text-anchor="middle" font-family="Arial" font-size="12">${esc(num(mark))}</text>`).join('')}
${side(16, ['Process Data', `LSL ${num(input.lsl)}`, `Target ${num(input.target)}`, `USL ${num(input.usl)}`, `Sample Mean ${num(stats.mean)}`, `Sample N ${stats.n}`, `StDev (Overall) ${num(stats.stdev)}`, `StDev (Within) ${num(stats.withinSigma)}`])}
${side(720, ['Overall Capability', `Pp ${num(stats.pp)}`, `Ppk ${num(stats.ppk)}`, `Cpm ${num(stats.cpm)}`, 'Potential (Within)', `Cp ${num(stats.cp)}`, `Cpk ${num(stats.cpk)}`])}
<rect x="180" y="520" width="600" height="96" fill="#fff" stroke="#222"/>
<text x="190" y="542" font-family="Arial" font-size="13">Performance</text>
<text x="190" y="566" font-family="Arial" font-size="13">PPM &lt; LSL observed ${num(outside(input.values, input.lsl, 'below'))}    PPM &gt; USL observed ${num(outside(input.values, input.usl, 'above'))}</text>
<text x="190" y="590" font-family="Arial" font-size="13">Expected overall ${num(stats.ppmOverall)}    Expected within ${num(stats.ppmWithin)}</text>`
  return wrap(width, height, body)
}

function outside(values: number[], limit: number, side: 'below' | 'above'): number {
  if (!values.length) return 0
  const count = values.filter((value) => side === 'below' ? value < limit : value > limit).length
  return (count / values.length) * 1_000_000
}

function seriesPath(values: number[], x: number, y: number, w: number, h: number, yMin: number, yMax: number, color: string): string {
  const xAt = (index: number) => values.length <= 1 ? x + w / 2 : x + (index / (values.length - 1)) * w
  const yAt = (value: number) => y + h - ((value - yMin) / (yMax - yMin || 1)) * h
  const d = values.map((value, index) => `${index ? 'L' : 'M'} ${xAt(index)} ${yAt(value)}`).join(' ')
  const dots = values.map((value, index) => `<circle cx="${xAt(index)}" cy="${yAt(value)}" r="3.2" fill="${color}" stroke="#fff"/>`).join('')
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6"/>${dots}`
}

function individuals(title: string, input: { values: number[] }, stats: CapabilityStats): Figure {
  const width = 960
  const height = 720
  const ranges = stats.movingRanges
  return wrap(width, height, `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700">I-MR Chart of ${esc(title)}</text>
${controlPanel(40, 54, 880, 280, 'Individual Value', input.values, stats.mean, stats.individualUcl, stats.individualLcl, 'X')}
${controlPanel(40, 380, 880, 280, 'Moving Range', ranges, stats.movingRangeBar, stats.movingRangeUcl, 0, 'MR')}`)
}

function controlPanel(x: number, y: number, w: number, h: number, label: string, values: number[], center: number, upper: number | null, lower: number | null, centerName: string): string {
  const plotX = x + 70
  const plotY = y + 28
  const plotW = w - 150
  const plotH = h - 58
  const bounds = [center, upper, lower, ...values].filter((value): value is number => value != null && Number.isFinite(value))
  const low = Math.min(...bounds)
  const high = Math.max(...bounds)
  const pad = (high - low) * 0.12 || 1
  const yMin = low - pad
  const yMax = high + pad
  const yAt = (value: number) => plotY + plotH - ((value - yMin) / (yMax - yMin || 1)) * plotH
  const guide = (value: number | null, color: string, name: string) => value == null ? '' : `<line x1="${plotX}" y1="${yAt(value)}" x2="${plotX + plotW}" y2="${yAt(value)}" stroke="${color}"/>
<text x="${plotX + plotW + 6}" y="${yAt(value) + 4}" font-family="Arial" font-size="11" fill="${color}">${esc(name)}=${esc(num(value))}</text>`
  return `<text x="${x + w / 2}" y="${y + 16}" text-anchor="middle" font-family="Arial" font-size="14" font-weight="700">${esc(label)}</text>
${plotFrame(plotX, plotY, plotW, plotH, yMin, yMax, ticks(yMin, yMax, 3))}
${guide(upper, '#c5221f', 'UCL')}
${guide(center, '#188038', centerName)}
${guide(lower, '#c5221f', 'LCL')}
${seriesPath(values, plotX, plotY, plotW, plotH, yMin, yMax, '#1a73e8')}
<text x="${plotX + plotW / 2}" y="${plotY + plotH + 22}" text-anchor="middle" font-family="Arial" font-size="12">Observation</text>`
}

function runChart(title: string, input: { values: number[] }, stats: CapabilityStats): Figure {
  const width = 960
  const height = 700
  const observation = ipcRunObservation(input.values)
  const rows = observation ? [
    `Number of runs about median: ${observation.runsAboutMedian}`,
    `Expected number of runs: ${num(observation.expectedRunsAboutMedian)}`,
    `Longest run about median: ${observation.longestRunAboutMedian}`,
    `Approx P-Value for Clustering: ${observation.clusteringP == null ? '' : num(observation.clusteringP)}`,
    `Approx P-Value for Mixtures: ${observation.mixturesP == null ? '' : num(observation.mixturesP)}`,
    `Number of runs up or down: ${observation.runsUpDown ?? ''}`,
    `Expected number of runs: ${observation.expectedRunsUpDown == null ? '' : num(observation.expectedRunsUpDown)}`,
    `Longest run up or down: ${observation.longestRunUpDown ?? ''}`,
    `Approx P-Value for Trends: ${observation.trendsP == null ? '' : num(observation.trendsP)}`,
    `Approx P-Value for Oscillation: ${observation.oscillationP == null ? '' : num(observation.oscillationP)}`,
  ] : []
  return wrap(width, height, `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700">Run Chart of ${esc(title)}</text>
${controlPanel(40, 48, 880, 430, '', input.values, stats.median, null, null, 'Median')}
${rows.map((row, index) => `<text x="${index < 5 ? 86 : 480}" y="${546 + (index % 5) * 24}" font-family="Arial" font-size="13">${esc(row)}</text>`).join('')}`)
}

function sixpack(title: string, input: { lsl: number; usl: number; target: number; values: number[] }, stats: CapabilityStats): Figure {
  const width = 1100
  const height = 820
  const recent = input.values.slice(-25)
  return wrap(width, height, `<text x="${width / 2}" y="30" text-anchor="middle" font-family="Arial" font-size="20" font-weight="700">Process Capability Sixpack Report for ${esc(title)}</text>
${controlPanel(10, 40, 540, 230, 'I Chart', input.values, stats.mean, stats.individualUcl, stats.individualLcl, 'X')}
${controlPanel(10, 280, 540, 230, 'Moving Range Chart', stats.movingRanges, stats.movingRangeBar, stats.movingRangeUcl, 0, 'MR')}
${controlPanel(10, 520, 540, 250, 'Last 25 Observations', recent, stats.mean, stats.individualUcl, stats.individualLcl, 'X')}
<text x="820" y="70" text-anchor="middle" font-family="Arial" font-size="16" font-weight="700">Capability Histogram</text>
<text x="820" y="96" text-anchor="middle" font-family="Arial" font-size="13">LSL ${esc(num(input.lsl))}   Target ${esc(num(input.target))}   USL ${esc(num(input.usl))}</text>
<text x="820" y="124" text-anchor="middle" font-family="Arial" font-size="13">Within StDev ${esc(num(stats.withinSigma))}   Overall StDev ${esc(num(stats.stdev))}</text>
<text x="820" y="160" text-anchor="middle" font-family="Arial" font-size="16" font-weight="700">Capability Plot</text>
<text x="700" y="190" font-family="Arial" font-size="14">Within</text>
<text x="860" y="190" font-family="Arial" font-size="14">Cp ${esc(num(stats.cp))}</text>
<text x="860" y="214" font-family="Arial" font-size="14">Cpk ${esc(num(stats.cpk))}</text>
<text x="860" y="238" font-family="Arial" font-size="14">PPM ${esc(num(stats.ppmWithin))}</text>
<text x="700" y="280" font-family="Arial" font-size="14">Overall</text>
<text x="860" y="280" font-family="Arial" font-size="14">Pp ${esc(num(stats.pp))}</text>
<text x="860" y="304" font-family="Arial" font-size="14">Ppk ${esc(num(stats.ppk))}</text>
<text x="860" y="328" font-family="Arial" font-size="14">Cpm ${esc(num(stats.cpm))}</text>
<text x="860" y="352" font-family="Arial" font-size="14">PPM ${esc(num(stats.ppmOverall))}</text>
<text x="820" y="400" text-anchor="middle" font-family="Arial" font-size="16" font-weight="700">Normal Prob Plot</text>
<text x="820" y="426" text-anchor="middle" font-family="Arial" font-size="13">AD: ${esc(num(stats.andersonDarling))}, P: ${esc(num(stats.andersonDarlingP))}</text>`)
}

export type LineSeries = { name: string; keys: string[]; points: { x: string; value: number }[] }

export function lineChartSvg(input: {
  title: string
  specification: string
  stage: string
  usl: number | null
  lsl: number | null
  xLabels: string[]
  series: LineSeries[]
}): Figure {
  const width = 1100
  const height = 740
  const x = 90
  const y = 110
  const w = 900
  const h = 470
  const values = input.series.flatMap((series) => series.points.map((point) => point.value))
  const guides = [input.usl, input.lsl].filter((value): value is number => value != null && Number.isFinite(value))
  const low = Math.min(...values, ...guides)
  const high = Math.max(...values, ...guides)
  const pad = (high - low) * 0.12 || 1
  const yMin = low - pad
  const yMax = high + pad
  const yAt = (value: number) => y + h - ((value - yMin) / (yMax - yMin)) * h
  const xAt = (index: number) => input.xLabels.length <= 1 ? x + w / 2 : x + (index / (input.xLabels.length - 1)) * w
  const indexOf = new Map(input.xLabels.map((label, index) => [label, index]))
  const lines = input.series.map((series, seriesIndex) => {
    const color = COLORS[seriesIndex % COLORS.length]
    const ordered = series.points.filter((point) => indexOf.has(point.x))
    const d = ordered.map((point, index) => `${index ? 'L' : 'M'} ${xAt(indexOf.get(point.x) ?? 0)} ${yAt(point.value)}`).join(' ')
    const dots = ordered.map((point) => `<circle cx="${xAt(indexOf.get(point.x) ?? 0)}" cy="${yAt(point.value)}" r="5" fill="#fff" stroke="${color}" stroke-width="2"/>`).join('')
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2"/>${dots}`
  }).join('')
  const limits = [
    input.usl != null ? { name: 'USL', value: input.usl } : null,
    input.lsl != null ? { name: 'LSL', value: input.lsl } : null,
  ].filter((item): item is { name: string; value: number } => item != null)
  const legend = input.series.map((series, index) => `<line x1="90" y1="${y + h + 78 + index * 18}" x2="118" y2="${y + h + 78 + index * 18}" stroke="${COLORS[index % COLORS.length]}" stroke-width="2"/>
<text x="126" y="${y + h + 82 + index * 18}" font-family="Arial" font-size="12">${esc(series.name)}</text>`).join('')
  const body = `<text x="${width / 2}" y="36" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700">${esc(input.title)}</text>
<text x="${width / 2}" y="58" text-anchor="middle" font-family="Arial" font-size="14">${esc(input.specification)}</text>
<text x="${width / 2}" y="80" text-anchor="middle" font-family="Arial" font-size="16" font-weight="700">${esc(input.stage)}</text>
${plotFrame(x, y, w, h, yMin, yMax, ticks(yMin, yMax))}
${limits.map((limit) => `<line x1="${x}" y1="${yAt(limit.value)}" x2="${x + w}" y2="${yAt(limit.value)}" stroke="#c5221f" stroke-width="1.5"/>
<text x="${x + w + 8}" y="${yAt(limit.value) + 4}" font-family="Arial" font-size="12" fill="#c5221f">${limit.name} ${esc(num(limit.value))}</text>`).join('')}
${lines}
${input.xLabels.map((label, index) => `<text x="${xAt(index)}" y="${y + h + 18}" text-anchor="end" font-family="Arial" font-size="11" transform="rotate(-55 ${xAt(index)} ${y + h + 18})">${esc(label)}</text>`).join('')}
<text x="${x + w / 2}" y="${y + h + 64}" text-anchor="middle" font-family="Arial" font-size="13">Control No.</text>
${legend}`
  return wrap(width, height, body)
}

export function chartInference(input: { title: string; stage: string; specification: string; series: LineSeries[]; extra?: string[] }): string[] {
  const lines = input.series.map((series) => {
    const values = series.points.map((point) => point.value).filter((value) => Number.isFinite(value))
    const observation = ipcRunObservation(values)
    const patterns = ipcNelsonSignals(values)
    const pattern = values.length < 2 ? 'Not enough results for a pattern test.' : patterns.length ? patterns.map((signal) => `Test ${signal.test}: ${signal.pattern}.`).join(' ') : 'No Nelson pattern was detected.'
    const runs = observation
      ? `Runs about the median: ${observation.runsAboutMedian} (expected ${num(observation.expectedRunsAboutMedian)}). Runs up or down: ${observation.runsUpDown ?? '—'}.`
      : 'There are no numeric results in this series.'
    return `${series.name}: ${values.length} plotted result${values.length === 1 ? '' : 's'}. ${runs} ${pattern}`
  })
  return [
    `This graph shows ${input.title} at ${input.stage}${input.specification ? `. Specification: ${input.specification}` : ''}. The points follow the selected batches in sheet order. The red lines are the specification limits entered on the sheet.`,
    ...lines,
    ...(input.extra ?? []),
    'The graph describes the stored results. It does not change a specification, a shelf life, or a batch disposition.',
  ]
}
