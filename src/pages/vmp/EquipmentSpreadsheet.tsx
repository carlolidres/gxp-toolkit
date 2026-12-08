import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Modal, Tooltip } from 'antd'
import { Activity, Check, CircleHelp, LineChart, PanelRightClose, PanelRightOpen, Plus, Type, X } from 'lucide-react'

import { addAnalyticalParameterColumn, addAnalyticalSheet, analyticalParameters, analyticalRunChart, addEquipmentBreakerRow, addEquipmentEntryRow, addOtherDataBreakerRow, addOtherDataStepRow, isOtherDataBreakerRow, otherDataGridLimits, presentOtherDataSheet, addIpcDataSheet, addIpcSeriesColumn, addProfileMaterial, addStabilityParameterSheet, addStabilityTimepoint, commitStabilityStudy, emptyStabilityStudy, readStabilityStudy, setStabilityParameter, STABILITY_STUDY_FIELDS, stabilityParameterText, ANALYTICAL_STAGES, applyEquipmentProcess, applyIpcDecimals, commitProfileBatch, equipmentColumnBatch, equipmentProcessKind, equipmentRowInUse, equipmentSourceBatches, forgetSheetHistory, IPC_PARAMETER_LABELS, commitIpcParameter, ipcNelsonSignals, ipcRowHeaderLabel, ipcRunChart, ipcRunObservation, ipcResultText, isEquipmentBreakerRow, listSheetHistory, markEquipmentBatch, markPackagingItemNotApplicable, markProfileItemNotApplicable, nameAnalyticalStage, refreshAnalyticalWorkbook, packagingColumnBatch, packagingSupplierChoices, presentEquipmentSheet, profileGridLimits, profileItemNotApplicable, profileSuppliers, readProfileBatch, readProfileHeader, readProfilePackaging, refreshEquipmentWorkbook, refreshIpcWorkbook, refreshPackagingWorkbook, rememberSheetHistory, removeEquipmentBatch, removeEquipmentProfileRow, removeProfileMaterial, removeProfileSupplier, restorePackagingItem, restoreProfileItemCode, saveRawProfileBatch, writeAnalyticalParameter, writeEquipmentName, writePackagingControlNos, writeProfileControlNos, writeProfileHeader, writeProfilePackaging, type IpcRunChart, type ProfileBatchEntry, type ProfileMaterialEntry, type ProfileMoEntry, type ProfilePackagingEntry, type ProfilePoEntry, type SheetHistoryEntry, type StabilityStudy } from '../../features/cpv/productProfileWorkbook'
import { commitProfileTemplate, customProfileMenu, defaultProfileTemplate, loadProfileTemplate, saveProfileTemplate, templateProfileSection } from '../../features/cpv/profileTemplate'
import { listApqrClientNames } from '../../features/apqr/apqrService'
import { appendCpvAudit } from '../../features/cpv/cpvAudit'
import { listCpvProducts, reloadCpvStoreFromSession } from '../../features/cpv/cpvService'
import { stabilityScale, stabilityTimeTicks, stabilityTrend, type StabilityForecast, type StabilityPoint, type StabilityTrend } from '../../features/cpv/stabilityForecast'
import type { CpvProduct } from '../../features/cpv/types'
import { controlStrategySection, readControlStrategy, writeControlStrategy, type ControlStrategySection } from '../../features/cpv/controlStrategy'
import { ProfilePrintDialog } from './ProfilePrintDialog'
import { ProfileReportDialog } from './ProfileReportDialog'
import { profileReportName } from '../../features/cpv/profileReportDoc'
import { svgToPng } from '../../features/cpv/reportFigures'
import { buildChartReportDoc, prepareChartReport, type ChartDraft } from '../../features/cpv/visualReportDoc'
import { ControlStrategyDialog } from './ControlStrategyDialog'
import { ProfileTemplateDialog } from '../cpv/ProfileTemplateDialog'
import { EQUIPMENT_PROCESS_FORMS, PROFILE_PROCESS_STAGES } from '../../features/cpv/productProfile'
import { workbookToXlsx, xlsxToWorkbook } from '../../features/vmp/workbookXlsx'
import { AUXILIARY_SHEET, MASTERLIST_SHEET, equipmentRecordFromSheet, loadEquipmentMasterlist, saveEquipmentReturn } from '../../features/vmp/equipmentMasterlist'
import { equipmentProfileLabel } from '../../features/vmp/equipmentReport'

import {
  activeSheet,
  addSheet,
  addressLabel,
  applyBorders,
  applyCellStyle,
  assertSheetAction,
  autoSumFormula,
  axisIndexes,
  cellContentLayout,
  cellKey,
  clearRange,
  clampScroll,
  columnLabel,
  columnStats,
  deleteColumn,
  deleteRow,
  displayCell,
  extractUnique,
  findNextCell,
  formulaForRange,
  highlightMatches,
  importCsvText,
  insertColumn,
  insertRow,
  isRowFilteredOut,
  mapVisibleSelection,
  mergeCells,
  mergeDiscardCount,
  mergeMenuState,
  offsetAt,
  offsetForThumb,
  parseA1,
  paintedFill,
  pasteText,
  rearrangeRows,
  removeDuplicateRows,
  renameSheet,
  deleteSheet,
  setCellValue,
  setSheetFilter,
  sheetToCsv,
  shuffleRows,
  sizeMarks,
  sortRowRange,
  splitTextToColumns,
  trimCells,
  unmergeCells,
  usedCorner,
  thumbMetrics,
  visibleIndexes,
  visibleSheets,
  writeAxisSize,
  fitColumnsToContent,
  axisSize,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  type CellStyle,
  type EquipmentAuditAction,
  type EquipmentSheet,
  type EquipmentWorkbook,
} from '../../features/vmp/equipmentWorkbook'
import { SheetTabDialogs, SheetTabMenu, type SheetDialogKind, type SheetMenuAudit } from './SheetTabMenu'
import { SheetRibbon } from './SheetRibbon'
import { CellContextMenu, SheetMenuBar } from './SheetMenus'

type Selection = { anchorRow: number; anchorCol: number; focusRow: number; focusCol: number }
type Audit = { action: EquipmentAuditAction; range: string | null; oldValue: string | null; newValue: string | null }
type MenuState = { x: number; y: number; row: number; column: number; target: 'cell' | 'row' | 'column' | 'sheet'; sheetId?: string }

function bounds(selection: Selection) {
  return {
    r1: Math.min(selection.anchorRow, selection.focusRow),
    r2: Math.max(selection.anchorRow, selection.focusRow),
    c1: Math.min(selection.anchorCol, selection.focusCol),
    c2: Math.max(selection.anchorCol, selection.focusCol),
  }
}

function covers(selection: Selection, row: number, column: number) {
  const box = bounds(selection)
  return row >= box.r1 && row <= box.r2 && column >= box.c1 && column <= box.c2
}

function valueStyle(layout: ReturnType<typeof cellContentLayout>): CSSProperties {
  return {
    textAlign: layout.textAlign,
    whiteSpace: layout.whiteSpace,
    overflow: layout.overflow,
    textOverflow: layout.textOverflow,
    writingMode: layout.writingMode,
    transform: layout.transform,
    height: layout.writingMode ? 'auto' : undefined,
    width: layout.writingMode ? '1.25em' : undefined,
    margin: layout.writingMode ? 'auto' : undefined,
  }
}

function selectionSummary(sheet: EquipmentSheet, selection: Selection) {
  const box = bounds(selection)
  const span = (box.r2 - box.r1 + 1) * (box.c2 - box.c1 + 1)
  if (span > 5000) return `${span} cells selected`
  let count = 0
  let numeric = 0
  let sum = 0
  for (let row = box.r1; row <= box.r2; row += 1) {
    if (isRowFilteredOut(sheet, row)) continue
    for (let column = box.c1; column <= box.c2; column += 1) {
      const shown = displayCell(sheet, row, column)
      if (!shown.trim()) continue
      count += 1
      const stored = sheet.cells[`${row}:${column}`] ?? ''
      const value = Number(shown.replace(/%$/, ''))
      if (Number.isFinite(value) && !stored.startsWith("'") && !/^0\d/.test(stored)) {
        numeric += 1
        sum += value
      }
    }
  }
  if (!count) return ''
  if (!numeric) return `Count ${count}`
  return `Count ${count}   Sum ${Math.round(sum * 100) / 100}   Average ${Math.round((sum / numeric) * 100) / 100}`
}

export function EquipmentSpreadsheet({
  workbook,
  readOnly,
  saveState,
  onChange,
  onError,
  editBlock,
  onRecordCell,
  renderCell,
  profileLayout = false,
  profileReport,
  hideSheetTabs = false,
  hideFormulaBar = false,
  allowNewSheet = true,
  onEquipment,
  onOpenRecord,
  recordSearch,
  onRecordSearch,
}: {
  workbook: EquipmentWorkbook
  readOnly: boolean
  saveState: string
  onChange: (workbook: EquipmentWorkbook, audit: Audit | null) => void
  onError: (message: string) => void
  editBlock?: (row: number, column: number) => string | null
  onRecordCell?: (row: number, column: number) => void
  renderCell?: (row: number, column: number, shown: string) => ReactNode | null
  profileLayout?: boolean
  profileReport?: { section: string; client: string; productName: string; productCode: string }
  hideSheetTabs?: boolean
  hideFormulaBar?: boolean
  allowNewSheet?: boolean
  onEquipment?: (row: number) => void
  onOpenRecord?: (row: number, column: number) => void
  recordSearch?: string
  onRecordSearch?: (value: string) => void
}) {
  useEffect(() => {
    if (import.meta.env.VITE_SPREADSHEET_FIXTURE !== 'true') return
    const probe = window as Window & { __sheetCommits?: number }
    probe.__sheetCommits = (probe.__sheetCommits ?? 0) + 1
  })
  const sheet = activeSheet(workbook)
  const gridRef = useRef<HTMLDivElement>(null)
  const colHeaderRef = useRef<HTMLDivElement>(null)
  const rowHeaderRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const undoRef = useRef<EquipmentWorkbook[]>([])
  const redoRef = useRef<EquipmentWorkbook[]>([])
  const drag = useRef(false)
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => {
    function stopDrag() { drag.current = false }
    window.addEventListener('mouseup', stopDrag)
    return () => window.removeEventListener('mouseup', stopDrag)
  }, [])
  const [selection, setSelection] = useState<Selection>({ anchorRow: 0, anchorCol: 0, focusRow: 0, focusCol: 0 })
  const [editing, setEditing] = useState<{ row: number; column: number; draft: string } | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [sheetMenu, setSheetMenu] = useState<{ x: number; y: number; sheetId: string } | null>(null)
  const [sheetDialog, setSheetDialog] = useState<{ kind: SheetDialogKind; sheetId: string } | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [scroll, setScroll] = useState({ left: 0, top: 0, width: 900, height: 520 })
  const [zoom, setZoom] = useState(100)
  const [find, setFind] = useState<{ query: string; matchCase: boolean } | null>(null)
  const [formulaDraft, setFormulaDraft] = useState<string | null>(null)
  const csvRef = useRef<HTMLInputElement>(null)
  const xlsxRef = useRef<HTMLInputElement>(null)
  const imageRef = useRef<HTMLInputElement>(null)
  const clipRef = useRef<{ raws: string[][]; values: string[][]; styles: Array<Array<CellStyle | undefined>> } | null>(null)
  const paintRef = useRef<{ style: CellStyle; repeat: boolean } | null>(null)
  const [printOpen, setPrintOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [chartDraft, setChartDraft] = useState<ChartDraft | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const [timepointOpen, setTimepointOpen] = useState(false)
  const [timepointMonths, setTimepointMonths] = useState('')
  const [stabilityStudy, setStabilityStudy] = useState<number | 'new' | null>(null)
  const [stabilityParameterTarget, setStabilityParameterTarget] = useState<string | null>(null)
  const [batchInitial, setBatchInitial] = useState<ProfileBatchEntry | null>(null)
  const [packagingRow, setPackagingRow] = useState<number | null>(null)
  const [equipmentPick, setEquipmentPick] = useState<{ row: number; column: number } | null>(null)
  const [equipmentAddAt, setEquipmentAddAt] = useState<{ top: number; left: number } | null>(null)
  const [otherDataAddAt, setOtherDataAddAt] = useState<{ top: number; left: number } | null>(null)
  const [strategyTarget, setStrategyTarget] = useState<{ row: number; section: ControlStrategySection } | null>(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [equipmentUse, setEquipmentUse] = useState<{ row: number; column: number } | null>(null)
  const [equipmentHold, setEquipmentHold] = useState('')
  const [ipcColumn, setIpcColumn] = useState<number | null>(null)
  const [ipcDraft, setIpcDraft] = useState<string[]>([])
  const [ipcAddAt, setIpcAddAt] = useState<{ top: number; left: number } | null>(null)
  const [ipcPanelOpen, setIpcPanelOpen] = useState(false)
  const [stageTarget, setStageTarget] = useState<string | null>(null)
  const [stageChoice, setStageChoice] = useState<(typeof ANALYTICAL_STAGES)[number] | 'Other'>('Bulk')
  const [stageOther, setStageOther] = useState('')
  const [stageControl, setStageControl] = useState<'mo' | 'po'>('mo')
  const [processChoice, setProcessChoice] = useState<(typeof PROFILE_PROCESS_STAGES)[number] | 'OTHER'>('GRAN')
  const [processOther, setProcessOther] = useState('')
  const [processSheetId, setProcessSheetId] = useState<string | null>(null)
  const [parameterColumn, setParameterColumn] = useState<number | null>(null)
  const [deleteAsk, setDeleteAsk] = useState<{ kind: 'row' | 'column'; index: number } | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<SheetHistoryEntry[]>([])
  const [batchTarget, setBatchTarget] = useState<number | null>(null)
  const [materialOpen, setMaterialOpen] = useState(false)
  const [materialMode, setMaterialMode] = useState<'header' | 'columns'>('header')
  const [controlTarget, setControlTarget] = useState<{ row: number; column: number } | null>(null)
  const [itemTarget, setItemTarget] = useState<{ row: number; column: number } | null>(null)
  const [appMenu, setAppMenu] = useState<string | null>(null)
  const [toolbarHidden, setToolbarHidden] = useState(false)
  const [equipmentPromptDismissed, setEquipmentPromptDismissed] = useState<string[]>([])
  const [slicerOn, setSlicerOn] = useState(false)
  const [emojiOn, setEmojiOn] = useState(false)
  const [statsText, setStatsText] = useState<string | null>(null)
  const [chartRows, setChartRows] = useState<Array<{ label: string; value: number }> | null>(null)
  const [chartType, setChartType] = useState('bar')
  const [pivotRows, setPivotRows] = useState<Array<{ label: string; count: number }> | null>(null)
  const linkedSheet = useRef(false)
  const scrollRef = useRef(scroll)
  const frameRef = useRef(0)
  const gridWidthRef = useRef(0)
  const gridHeightRef = useRef(0)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  const packagingLayout = profileReport?.section === 'packaging-material'
  const equipmentLayout = profileReport?.section === 'equipment'
  const ipcLayout = profileReport?.section === 'in-process-control'
  const analyticalLayout = profileReport?.section === 'analytical-report'
  const stabilityLayout = profileReport?.section === 'stability'
  const otherDataLayout = profileReport?.section === 'other-data'
  const templateLayout = templateProfileSection(profileReport?.section ?? '')
  const rawMaterialLayout = profileReport?.section === 'raw-material'
  const templateSheetId = templateLayout ? sheet.id : ''
  useEffect(() => {
    if (!templateSheetId || readOnly) return
    const hasBody = Object.entries(sheet.cells).some(([key, value]) => Number(key.split(':')[0]) >= 1 && String(value ?? '').trim())
    if (!hasBody) setTemplateOpen(true)
  }, [templateSheetId, readOnly])
  const profileLimits = otherDataLayout ? otherDataGridLimits(sheet) : profileLayout ? profileGridLimits(sheet) : null
  const rowLimit = profileLimits?.rows ?? sheet.rowCount
  const colLimit = profileLimits?.columns ?? sheet.columnCount
  const rowSizeList = useMemo(
    () => sheet.rowHeights.map((height, row) => (isRowFilteredOut(sheet, row) ? 0 : height)),
    [sheet],
  )
  const rowMarks = useMemo(
    () => sizeMarks(rowSizeList, sheet.rowSizes, DEFAULT_ROW_HEIGHT, rowLimit),
    [rowSizeList, sheet.rowSizes, rowLimit],
  )
  const colMarks = useMemo(
    () => sizeMarks(sheet.columnWidths, sheet.colSizes, DEFAULT_COL_WIDTH, colLimit),
    [sheet.columnWidths, sheet.colSizes, colLimit],
  )
  const gridWidth = offsetAt(colMarks, colLimit, DEFAULT_COL_WIDTH) + 40
  const gridHeight = offsetAt(rowMarks, rowLimit, DEFAULT_ROW_HEIGHT) + 40
  gridWidthRef.current = gridWidth
  gridHeightRef.current = gridHeight
  const logicalLeft = scroll.left
  const logicalTop = scroll.top
  const cols = visibleIndexes(colMarks, logicalLeft, scroll.width, DEFAULT_COL_WIDTH, colLimit)
  const rows = visibleIndexes(rowMarks, logicalTop, scroll.height, DEFAULT_ROW_HEIGHT, rowLimit)
  const rowStart = (row: number) => offsetAt(rowMarks, row, DEFAULT_ROW_HEIGHT)
  const colStart = (column: number) => offsetAt(colMarks, column, DEFAULT_COL_WIDTH)
  const rowSize = (row: number) => (row < rowSizeList.length ? rowSizeList[row] : axisSize(sheet.rowHeights, sheet.rowSizes, row, DEFAULT_ROW_HEIGHT))
  const colSize = (column: number) => axisSize(sheet.columnWidths, sheet.colSizes, column, DEFAULT_COL_WIDTH)
  const lastSelectableRow = profileLayout ? rowLimit - 1 : sheet.rowCount - 1
  const lastSelectableCol = profileLayout ? colLimit - 1 : sheet.columnCount - 1
  const placeY = (row: number, frozen: boolean) => (frozen ? rowStart(row) : rowStart(row) - logicalTop)
  const placeX = (column: number, frozen: boolean) => (frozen ? colStart(column) : colStart(column) - logicalLeft)
  const vThumb = thumbMetrics(gridHeight, scroll.height, logicalTop, scroll.height)
  const hThumb = thumbMetrics(gridWidth, scroll.width, logicalLeft, scroll.width)

  function publish(next: { left: number; top: number; width: number; height: number }, immediate = false) {
    const clamped = {
      ...next,
      left: clampScroll(next.left, gridWidthRef.current, next.width),
      top: clampScroll(next.top, gridHeightRef.current, next.height),
    }
    scrollRef.current = clamped
    if (immediate) {
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
      setScroll(clamped)
      return
    }
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      setScroll(scrollRef.current)
    })
  }

  function dragThumb(axis: 'x' | 'y', event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    const metrics = axis === 'y' ? vThumb : hThumb
    if (!metrics) return
    const start = axis === 'y' ? event.clientY : event.clientX
    const total = axis === 'y' ? gridHeight : gridWidth
    const view = axis === 'y' ? scroll.height : scroll.width
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const move = (ev: PointerEvent) => {
      const delta = (axis === 'y' ? ev.clientY : ev.clientX) - start
      const logical = offsetForThumb(metrics.pos + delta, total, view, view)
      const current = scrollRef.current
      publish({ ...current, left: axis === 'x' ? logical : current.left, top: axis === 'y' ? logical : current.top })
    }
    const stop = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', stop)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', stop)
  }

  function pageTrack(axis: 'x' | 'y', event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const rect = event.currentTarget.getBoundingClientRect()
    const click = axis === 'y' ? event.clientY - rect.top : event.clientX - rect.left
    const metrics = axis === 'y' ? vThumb : hThumb
    if (!metrics) return
    const page = (axis === 'y' ? scroll.height : scroll.width) * 0.9
    const delta = click < metrics.pos ? -page : page
    const current = scrollRef.current
    publish({ ...current, left: current.left + (axis === 'x' ? delta : 0), top: current.top + (axis === 'y' ? delta : 0) })
  }
  const mergeState = useMemo(() => {
    const box = bounds(selection)
    return mergeMenuState(sheet.merges ?? [], box.r1, box.c1, box.r2, box.c2)
  }, [selection, sheet.merges])

  useEffect(() => {
    const node = gridRef.current
    if (!node) return
    const update = () => {
      publish({ ...scrollRef.current, width: node.clientWidth, height: node.clientHeight }, true)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => () => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current)
  }, [])

  useEffect(() => {
    const nodes = [gridRef.current, colHeaderRef.current, rowHeaderRef.current].filter((node): node is HTMLDivElement => node !== null)
    const onWheel = (event: WheelEvent) => {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
      if (event.ctrlKey) return
      event.preventDefault()
      const scale = zoomRef.current / 100 || 1
      const unit = event.deltaMode === 1 ? DEFAULT_ROW_HEIGHT : event.deltaMode === 2 ? scrollRef.current.height : 1
      let dx = (event.deltaX * unit) / scale
      let dy = (event.deltaY * unit) / scale
      if (event.shiftKey && dx === 0) {
        dx = dy
        dy = 0
      }
      const current = scrollRef.current
      publish({ ...current, left: current.left + dx, top: current.top + dy })
    }
    nodes.forEach((node) => node.addEventListener('wheel', onWheel, { passive: false }))
    return () => nodes.forEach((node) => node.removeEventListener('wheel', onWheel))
  }, [])

  useEffect(() => {
    if (!appMenu) return
    function close(event: MouseEvent) {
      const target = event.target
      if (target instanceof Element && target.closest('.eq-app-menus')) return
      setAppMenu(null)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setAppMenu(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [appMenu])

  useEffect(() => {
    setSelection({ anchorRow: 0, anchorCol: 0, focusRow: 0, focusCol: 0 })
    setEditing(null)
  }, [sheet.id])

  useEffect(() => {
    const node = gridRef.current
    if (!node) return
    const top = offsetAt(rowMarks, selection.focusRow, DEFAULT_ROW_HEIGHT)
    const height = selection.focusRow < rowSizeList.length
      ? rowSizeList[selection.focusRow]
      : axisSize(sheet.rowHeights, sheet.rowSizes, selection.focusRow, DEFAULT_ROW_HEIGHT)
    const left = offsetAt(colMarks, selection.focusCol, DEFAULT_COL_WIDTH)
    const width = axisSize(sheet.columnWidths, sheet.colSizes, selection.focusCol, DEFAULT_COL_WIDTH)
    const frozenTop = offsetAt(rowMarks, sheet.freezeRows || 0, DEFAULT_ROW_HEIGHT)
    const frozenLeft = offsetAt(colMarks, sheet.freezeCols || 0, DEFAULT_COL_WIDTH)
    const current = scrollRef.current
    const viewHeight = node.clientHeight || current.height
    const viewWidth = node.clientWidth || current.width
    let nextTop = current.top
    let nextLeft = current.left
    if (top < nextTop + frozenTop) nextTop = Math.max(0, top - frozenTop)
    else if (top + height > nextTop + viewHeight) nextTop = top + height - viewHeight
    if (left < nextLeft + frozenLeft) nextLeft = Math.max(0, left - frozenLeft)
    else if (left + width > nextLeft + viewWidth) nextLeft = left + width - viewWidth
    if (Math.abs(nextTop - current.top) > 1 || Math.abs(nextLeft - current.left) > 1) {
      publish({ ...current, left: nextLeft, top: nextTop, width: viewWidth, height: viewHeight }, true)
    }
  }, [selection.focusRow, selection.focusCol, rowMarks, colMarks, rowSizeList, sheet, gridHeight, gridWidth])

  useEffect(() => {
    const visible = visibleSheets(workbook).map((item) => item.id)
    setSelectedIds((current) => {
      const kept = current.filter((id) => visible.includes(id))
      return kept.length ? kept : [activeSheet(workbook).id]
    })
  }, [workbook])

  useEffect(() => {
    if (linkedSheet.current) return
    linkedSheet.current = true
    const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    const range = parseA1(params.get('range') ?? '')
    if (range) {
      setSelection({ anchorRow: range.row, anchorCol: range.column, focusRow: range.row2, focusCol: range.column2 })
    }
    const id = params.get('sheet')
    if (!id) return
    const target = workbook.sheets.find((item) => item.id === id)
    if (!target) {
      onError('That worksheet is not in this workbook.')
      return
    }
    if (target.id === workbook.activeSheetId && !target.hidden) return
    onChange(
      {
        ...workbook,
        activeSheetId: target.id,
        sheets: workbook.sheets.map((item) => (item.id === target.id ? { ...item, hidden: false } : item)),
      },
      null,
    )
  }, [onChange, onError, workbook])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menu])

  function apply(next: EquipmentWorkbook, audit: Audit | null, history = true) {
    if (history) {
      undoRef.current = [...undoRef.current, workbook].slice(-40)
      redoRef.current = []
    }
    onChange(next, audit)
  }

  function guard(action: () => void) {
    if (readOnly) {
      onError('You can view this workbook. Editing requires Equipment Profile edit permission.')
      return
    }
    try {
      action()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Worksheet action failed.')
    }
  }

  function historyKey() {
    return profileReport ? `${profileReport.productCode}:${profileReport.section}` : 'workbook'
  }

  function askDelete(kind: 'row' | 'column', index: number) {
    setMenu(null)
    setAppMenu(null)
    setDeleteReason('')
    setDeleteAsk({ kind, index })
  }

  function confirmDelete() {
    if (!deleteAsk || !deleteReason.trim()) return
    const reason = deleteReason.trim()
    const { kind, index } = deleteAsk
    const key = historyKey()
    const batch = kind === 'column' && equipmentLayout ? sheet.cells[`0:${index}`]?.trim() ?? '' : ''
    const label = kind === 'row' ? `Row ${index + 1}` : (batch || columnLabel(index))
    rememberSheetHistory(key, label, reason, workbook)
    setHistory(listSheetHistory(key))
    guard(() => {
      if (kind === 'row' && equipmentLayout) changeGrouped((item) => removeEquipmentProfileRow(item, index), { action: 'ROW_DELETED', range: label, oldValue: null, newValue: reason })
      else if (kind === 'column' && equipmentLayout && batch && profileReport?.productCode) apply(removeEquipmentBatch(workbook, profileReport.productCode, batch), { action: 'COLUMN_DELETED', range: label, oldValue: batch, newValue: reason })
      else if (kind === 'row') changeGrouped((item) => deleteRow(item, index), { action: 'ROW_DELETED', range: label, oldValue: null, newValue: reason })
      else changeGrouped((item) => deleteColumn(item, index), { action: 'COLUMN_DELETED', range: label, oldValue: null, newValue: reason })
      if (profileReport) {
        appendCpvAudit({
          action_type: 'delete',
          product_id: profileReport.productCode,
          module: profileReport.section,
          record_type: 'spreadsheet',
          record_id: key,
          record_label: label,
          field_name: kind,
          old_value: label,
          new_value: 'Deleted',
          reason,
        })
      }
    })
    setDeleteAsk(null)
  }

  function raw(row: number, column: number) {
    return sheet.cells[`${row}:${column}`] ?? ''
  }

  function denial(row: number, column: number): string | null {
    if (stabilityLayout && column >= 1 && row <= 1) return 'Open the stability dialog to edit this cell.'
    return editBlock?.(row, column) ?? (sheet.lockedCells?.[`${row}:${column}`] ? 'This cell is protected.' : null)
  }

  function denialIn(row1: number, col1: number, row2: number, col2: number): string | null {
    for (let row = Math.min(row1, row2); row <= Math.max(row1, row2); row += 1) {
      for (let column = Math.min(col1, col2); column <= Math.max(col1, col2); column += 1) {
        const reason = denial(row, column)
        if (reason) return reason
      }
    }
    return null
  }

  function openRecord(row: number, column: number) {
    if (onRecordCell) onRecordCell(row, column)
    else onError(denial(row, column) ?? 'This cell is protected.')
  }

  function selectionText() {
    const box = bounds(selection)
    const lines: string[] = []
    for (let row = box.r1; row <= box.r2; row += 1) {
      const line: string[] = []
      for (let column = box.c1; column <= box.c2; column += 1) line.push(raw(row, column))
      lines.push(line.join('\t'))
    }
    return lines.join('\n')
  }

  function groupedIds() {
    return selectedIds.includes(sheet.id) && selectedIds.length > 1 ? selectedIds : [sheet.id]
  }

  function changeGrouped(mutate: (item: EquipmentSheet) => EquipmentSheet, audit: Audit) {
    apply(mapVisibleSelection(workbook, groupedIds(), mutate), audit)
  }

  function writeCell(row: number, column: number, value: string) {
    const reason = denial(row, column)
    if (reason) {
      onError(reason)
      return
    }
    const allowed = sheet.lists?.[cellKey(row, column)]
    if (allowed && value && !allowed.includes(value)) {
      onError(`Enter one of: ${allowed.join(', ')}`)
      return
    }
    if (ipcLayout && column >= 2 && row >= 5) {
      const number = ipcResultText(value)
      if (number === null) {
        onError('Enter a number.')
        return
      }
      value = number
    }
    const previous = raw(row, column)
    if (previous === value) return
    const headerRows = equipmentProcessKind(sheet.name).packaging ? 5 : 4
    const shaped = equipmentLayout && (isEquipmentBreakerRow(sheet, row) || row === headerRows - 1)
      ? value.toUpperCase()
      : otherDataLayout && isOtherDataBreakerRow(sheet, row)
        ? value.toUpperCase()
        : value
    try {
      changeGrouped((item) => {
        const written = setCellValue(item, row, column, shaped)
        if (equipmentLayout && item.snippets?.['profile-section'] === 'equipment') return presentEquipmentSheet(written)
        if (otherDataLayout) return presentOtherDataSheet(written)
        return written
      }, {
        action: 'CELL_UPDATED',
        range: addressLabel(row, column),
        oldValue: previous || null,
        newValue: shaped || null,
      })
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Worksheet action failed.')
    }
  }

  function commitEdit(next?: { row: number; column: number }) {
    if (!editing) return
    if (ipcLayout && editing.column >= 2 && editing.row >= 5 && ipcResultText(editing.draft) === null) {
      onError('Enter a number.')
      return
    }
    writeCell(editing.row, editing.column, editing.draft)
    setEditing(null)
    if (next) setSelection({ anchorRow: next.row, anchorCol: next.column, focusRow: next.row, focusCol: next.column })
    gridRef.current?.focus()
  }

  function move(rowDelta: number, colDelta: number, extend: boolean) {
    setSelection((current) => {
      const row = Math.max(0, Math.min(rowLimit - 1, current.focusRow + rowDelta))
      const column = Math.max(0, Math.min(colLimit - 1, current.focusCol + colDelta))
      return extend
        ? { ...current, focusRow: row, focusCol: column }
        : { anchorRow: row, anchorCol: column, focusRow: row, focusCol: column }
    })
  }

  async function copySelection(cut = false) {
    const text = selectionText()
    const box = bounds(selection)
    const raws: string[][] = []
    const values: string[][] = []
    const styles: Array<Array<CellStyle | undefined>> = []
    for (let row = box.r1; row <= box.r2; row += 1) {
      const rawLine: string[] = []
      const valueLine: string[] = []
      const styleLine: Array<CellStyle | undefined> = []
      for (let column = box.c1; column <= box.c2; column += 1) {
        rawLine.push(raw(row, column))
        valueLine.push(displayCell(sheet, row, column))
        styleLine.push(sheet.styles?.[cellKey(row, column)])
      }
      raws.push(rawLine)
      values.push(valueLine)
      styles.push(styleLine)
    }
    clipRef.current = { raws, values, styles }
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      onError('Clipboard access was blocked by the browser.')
      return
    }
    if (!cut) return
    guard(() => {
      const box = bounds(selection)
      const reason = denialIn(box.r1, box.c1, box.r2, box.c2)
      if (reason) throw new Error(reason)
      changeGrouped((item) => clearRange(item, box.r1, box.c1, box.r2, box.c2), {
        action: 'CELL_UPDATED',
        range: `${addressLabel(box.r1, box.c1)}:${addressLabel(box.r2, box.c2)}`,
        oldValue: text,
        newValue: null,
      })
    })
  }

  function pasteAt(text: string) {
    guard(() => {
      const box = bounds(selection)
      const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
      if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
      const width = lines.reduce((max, line) => Math.max(max, line.split('\t').length), 1)
      const reason = denialIn(box.r1, box.c1, box.r1 + Math.max(0, lines.length - 1), box.c1 + width - 1)
      if (reason) throw new Error(reason)
      changeGrouped((item) => pasteText(item, box.r1, box.c1, text), {
        action: 'CELL_UPDATED',
        range: addressLabel(box.r1, box.c1),
        oldValue: null,
        newValue: 'Pasted',
      })
    })
  }

  function clearSelection() {
    guard(() => {
      const box = bounds(selection)
      const reason = denialIn(box.r1, box.c1, box.r2, box.c2)
      if (reason) throw new Error(reason)
      changeGrouped((item) => clearRange(item, box.r1, box.c1, box.r2, box.c2), {
        action: 'CELL_UPDATED',
        range: `${addressLabel(box.r1, box.c1)}:${addressLabel(box.r2, box.c2)}`,
        oldValue: selectionText(),
        newValue: null,
      })
    })
  }

  function styleRange(patch: Parameters<typeof applyCellStyle>[5], label: string) {
    const box = bounds(selection)
    changeGrouped((item) => applyCellStyle(item, box.r1, box.c1, box.r2, box.c2, patch), {
      action: 'CELL_UPDATED',
      range: `${addressLabel(box.r1, box.c1)}:${addressLabel(box.r2, box.c2)}`,
      oldValue: null,
      newValue: label,
    })
  }

  function sortSelection(direction: 'asc' | 'desc') {
    const box = bounds(selection)
    let last = 0
    for (const key of Object.keys(sheet.cells)) last = Math.max(last, Number(key.split(':')[0]))
    const row1 = box.r1 === box.r2 ? Math.min(1, last) : box.r1
    const row2 = box.r1 === box.r2 ? last : box.r2
    if (row2 <= row1 && box.r1 === box.r2) return
    guard(() => changeGrouped((item) => sortRowRange(item, row1, row2, selection.focusCol, direction), {
      action: 'CELL_UPDATED',
      range: `${addressLabel(row1, 0)}:${addressLabel(row2, Math.max(0, sheet.columnCount - 1))}`,
      oldValue: null,
      newValue: direction === 'asc' ? 'Sorted A to Z' : 'Sorted Z to A',
    }))
  }

  function usedLastRow() {
    let last = 0
    for (const key of Object.keys(sheet.cells)) last = Math.max(last, Number(key.split(':')[0]))
    return last
  }

  function columnChoices(column: number): string[] {
    const values = new Set<string>()
    const limit = Math.min(sheet.rowCount, Math.max(sheet.rowHeights.length, 1))
    for (let row = 1; row < limit; row += 1) values.add(displayCell(sheet, row, column))
    for (const key of Object.keys(sheet.cells)) {
      const [row, col] = key.split(':').map(Number)
      if (col === column && row >= limit) values.add(displayCell(sheet, row, column))
    }
    return [...values]
  }

  function sheetAudit(label: string): Audit {
    return { action: 'CELL_UPDATED', range: addressLabel(selection.focusRow, selection.focusCol), oldValue: null, newValue: label }
  }

  function handleMenuCommand(command: string): boolean {
    setAppMenu(null)
    const box = bounds(selection)
    const key = cellKey(selection.focusRow, selection.focusCol)
    const column = selection.focusCol
    if (command === 'undo') {
      const previous = undoRef.current.pop()
      if (!previous) {
        setNotice('Nothing to undo.')
        return true
      }
      redoRef.current.push(workbook)
      onChange(previous, null)
      return true
    }
    if (command === 'redo') {
      const next = redoRef.current.pop()
      if (!next) {
        setNotice('Nothing to redo.')
        return true
      }
      undoRef.current.push(workbook)
      onChange(next, null)
      return true
    }
    if (command === 'paste-values' || command === 'paste-formulas' || command === 'paste-formats') {
      const clip = clipRef.current
      if (!clip) {
        onError('Copy cells in this sheet first.')
        return true
      }
      guard(() => {
        if (command === 'paste-formats') {
          changeGrouped((item) => {
            let next = item
            clip.styles.forEach((line, row) => {
              line.forEach((style, col) => {
                if (style) next = applyCellStyle(next, box.r1 + row, box.c1 + col, box.r1 + row, box.c1 + col, style)
              })
            })
            return next
          }, sheetAudit('Formats pasted'))
          return
        }
        const grid = (command === 'paste-values' ? clip.values : clip.raws).map((line) => line.join('\t')).join('\n')
        const width = (command === 'paste-values' ? clip.values : clip.raws).reduce((max, line) => Math.max(max, line.length), 1)
        const height = (command === 'paste-values' ? clip.values : clip.raws).length
        const reason = denialIn(box.r1, box.c1, box.r1 + Math.max(0, height - 1), box.c1 + width - 1)
        if (reason) throw new Error(reason)
        changeGrouped((item) => pasteText(item, box.r1, box.c1, grid), sheetAudit(command === 'paste-values' ? 'Values pasted' : 'Formulas pasted'))
      })
      return true
    }
    if (command === 'sort-sheet-asc' || command === 'sort-sheet-desc') {
      const last = usedLastRow()
      if (last < 1) return true
      const direction = command.endsWith('asc') ? 'asc' : 'desc'
      guard(() => changeGrouped((item) => sortRowRange(item, 1, last, column, direction), sheetAudit('Sheet sorted')))
      return true
    }
    if (command === 'sort-range-asc' || command === 'sort-range-desc') {
      if (box.r1 === box.r2) {
        onError('Select at least two rows to sort a range.')
        return true
      }
      const direction = command.endsWith('asc') ? 'asc' : 'desc'
      guard(() => changeGrouped((item) => sortRowRange(item, box.r1, box.r2, column, direction), sheetAudit('Range sorted')))
      return true
    }
    if (command === 'sort-color' || command === 'sort-font') {
      const style = sheet.styles?.[key]
      const wanted = command === 'sort-color' ? style?.fill : style?.color
      if (!wanted) {
        onError(command === 'sort-color' ? 'The selected cell has no fill color.' : 'The selected cell has no font color.')
        return true
      }
      const last = box.r1 === box.r2 ? usedLastRow() : box.r2
      const row1 = box.r1 === box.r2 ? 1 : box.r1
      guard(() => changeGrouped((item) => rearrangeRows(item, row1, last, (left, right) => {
        const leftStyle = item.styles?.[cellKey(left, column)]
        const rightStyle = item.styles?.[cellKey(right, column)]
        const leftMatch = (command === 'sort-color' ? leftStyle?.fill : leftStyle?.color) === wanted
        const rightMatch = (command === 'sort-color' ? rightStyle?.fill : rightStyle?.color) === wanted
        return Number(rightMatch) - Number(leftMatch)
      }), sheetAudit('Sorted by color')))
      return true
    }
    if (command === 'sort-custom') {
      const answer = window.prompt('Type A to Z or Z to A')
      if (!answer) return true
      const direction = /z/i.test(answer) ? 'desc' : 'asc'
      sortSelection(direction)
      return true
    }
    if (command === 'filter-create') {
      const values = columnChoices(column)
      guard(() => changeGrouped((item) => setSheetFilter(item, { column, headerRow: 0, values, fill: null, fontColor: null }), sheetAudit('Filter created')))
      setNotice(`Filter is on column ${columnLabel(column)}. Use the list in its header cell.`)
      return true
    }
    if (command === 'filter-fill' || command === 'filter-font') {
      const style = sheet.styles?.[key]
      const fill = command === 'filter-fill' ? style?.fill ?? null : null
      const fontColor = command === 'filter-font' ? style?.color ?? null : null
      if (command === 'filter-fill' && !fill) {
        onError('The selected cell has no fill color.')
        return true
      }
      if (command === 'filter-font' && !fontColor) {
        onError('The selected cell has no font color.')
        return true
      }
      guard(() => changeGrouped((item) => setSheetFilter(item, { column, headerRow: 0, values: null, fill, fontColor }), sheetAudit('Filtered by color')))
      return true
    }
    if (command === 'filter-reapply') {
      if (!sheet.filter) {
        onError('There is no filter to reapply.')
        return true
      }
      guard(() => changeGrouped((item) => setSheetFilter(item, { ...sheet.filter! }), sheetAudit('Filter reapplied')))
      return true
    }
    if (command === 'group-by') {
      const last = usedLastRow()
      if (last < 1) return true
      guard(() => changeGrouped((item) => sortRowRange(item, 1, last, column, 'asc'), sheetAudit(`Grouped by ${columnLabel(column)}`)))
      return true
    }
    if (command === 'filter-view-save') {
      if (!sheet.filter) {
        onError('Create a filter before saving a filter view.')
        return true
      }
      const name = window.prompt('Filter view name')
      if (!name?.trim()) return true
      const filter = sheet.filter
      guard(() => changeGrouped((item) => ({
        ...item,
        filterViews: [...(item.filterViews ?? []).filter((view) => view.name !== name.trim()), { name: name.trim(), filter }],
      }), sheetAudit(`Filter view ${name.trim()}`)))
      return true
    }
    if (command.startsWith('filter-view:')) {
      const name = command.slice('filter-view:'.length)
      const view = sheet.filterViews?.find((item) => item.name === name)
      if (!view) return true
      guard(() => changeGrouped((item) => setSheetFilter(item, view.filter), sheetAudit(name)))
      return true
    }
    if (command === 'slicer') {
      setSlicerOn(true)
      return true
    }
    if (command === 'protect-range') {
      guard(() => changeGrouped((item) => {
        const lockedCells = { ...(item.lockedCells ?? {}) }
        for (let row = box.r1; row <= box.r2; row += 1) {
          for (let col = box.c1; col <= box.c2; col += 1) lockedCells[cellKey(row, col)] = true
        }
        return { ...item, lockedCells }
      }, sheetAudit('Range protected')))
      setSheetDialog({ kind: 'protect', sheetId: sheet.id })
      return true
    }
    if (command === 'named-range') {
      const name = window.prompt('Name for the selected cells')
      if (!name?.trim()) return true
      const address = box.r1 === box.r2 && box.c1 === box.c2
        ? addressLabel(box.r1, box.c1)
        : `${addressLabel(box.r1, box.c1)}:${addressLabel(box.r2, box.c2)}`
      guard(() => changeGrouped((item) => ({ ...item, namedRanges: { ...(item.namedRanges ?? {}), [name.trim()]: address } }), sheetAudit(name.trim())))
      return true
    }
    if (command === 'named-function') {
      const name = window.prompt('Function name')
      const body = name ? window.prompt('Formula without the equals sign, for example SUM(A1:A10)') : null
      if (!name?.trim() || !body?.trim()) return true
      guard(() => {
        changeGrouped((item) => ({ ...item, snippets: { ...(item.snippets ?? {}), [name.trim().toUpperCase()]: body.trim() } }), sheetAudit(name.trim()))
        writeCell(selection.focusRow, selection.focusCol, `=${body.trim()}`)
      })
      return true
    }
    if (command === 'column-stats') {
      const stats = columnStats(sheet, column, 0, Math.max(usedLastRow(), box.r2))
      setStatsText(`${columnLabel(column)}: count ${stats.count}, blanks ${stats.blanks}, sum ${Math.round(stats.sum * 100) / 100}, average ${Math.round(stats.average * 100) / 100}, min ${stats.min}, max ${stats.max}`)
      return true
    }
    if (command === 'trim') {
      guard(() => changeGrouped((item) => trimCells(item, box.r1, box.c1, box.r2, box.c2), sheetAudit('Trimmed')))
      return true
    }
    if (command === 'dedupe') {
      const last = box.r1 === box.r2 ? usedLastRow() : box.r2
      const row1 = box.r1 === box.r2 ? 1 : box.r1
      guard(() => changeGrouped((item) => removeDuplicateRows(item, row1, last, column), sheetAudit('Duplicates removed')))
      return true
    }
    if (command === 'extract') {
      const last = box.r1 === box.r2 ? usedLastRow() : box.r2
      const row1 = box.r1 === box.r2 ? 0 : box.r1
      guard(() => changeGrouped((item) => extractUnique(item, column, row1, last), sheetAudit('Unique values extracted')))
      return true
    }
    if (command === 'shuffle') {
      if (box.r1 === box.r2) {
        onError('Select at least two rows to randomize.')
        return true
      }
      guard(() => changeGrouped((item) => shuffleRows(item, box.r1, box.r2), sheetAudit('Randomized')))
      return true
    }
    if (command === 'insert-row-above' || command === 'insert-row-below') {
      const at = command.endsWith('below') ? selection.focusRow + 1 : selection.focusRow
      guard(() => changeGrouped((item) => insertRow(item, at), { action: 'ROW_INSERTED', range: `Row ${at + 1}`, oldValue: null, newValue: 'Inserted' }))
      return true
    }
    if (command === 'insert-col-left' || command === 'insert-col-right') {
      const at = command.endsWith('right') ? column + 1 : column
      guard(() => changeGrouped((item) => insertColumn(item, at), { action: 'COLUMN_INSERTED', range: columnLabel(at), oldValue: null, newValue: 'Inserted' }))
      return true
    }
    if (command === 'delete-row') {
      askDelete('row', selection.focusRow)
      return true
    }
    if (command === 'delete-col') {
      askDelete('column', column)
      return true
    }
    if (command === 'add-sheet') {
      guard(() => apply(addSheet(workbook), { action: 'SHEET_CREATED', range: null, oldValue: null, newValue: 'New sheet' }))
      return true
    }
    if (command.startsWith('fn-')) {
      const name = command.slice(3)
      const multi = box.r1 !== box.r2 || box.c1 !== box.c2
      const row = multi ? Math.min(rowLimit - 1, box.r2 + 1) : selection.focusRow
      const columnForFormula = multi ? box.c1 : selection.focusCol
      const formula = name === 'SUM' && !multi
        ? autoSumFormula(sheet, selection.focusRow, selection.focusCol)
        : formulaForRange(name, box.r1, box.c1, box.r2, box.c2)
      writeCell(row, columnForFormula, formula)
      if (multi) setSelection({ anchorRow: row, anchorCol: columnForFormula, focusRow: row, focusCol: columnForFormula })
      return true
    }
    if (command === 'checkbox') {
      guard(() => changeGrouped((item) => {
        const current = item.cells[key] === 'TRUE'
        const next = setCellValue(item, selection.focusRow, column, current ? 'FALSE' : 'TRUE')
        return { ...next, checkboxes: { ...(next.checkboxes ?? {}), [key]: true } }
      }, sheetAudit('Checkbox')))
      return true
    }
    if (command === 'dropdown') {
      const entered = window.prompt('Allowed values, separated by commas')
      if (!entered?.trim()) return true
      const values = entered.split(',').map((item) => item.trim()).filter(Boolean)
      guard(() => changeGrouped((item) => ({ ...item, lists: { ...(item.lists ?? {}), [key]: values } }), sheetAudit('Dropdown')))
      return true
    }
    if (command === 'emoji') {
      setEmojiOn(true)
      return true
    }
    if (command.startsWith('emoji:')) {
      const symbol = command.slice('emoji:'.length)
      writeCell(selection.focusRow, selection.focusCol, `${raw(selection.focusRow, selection.focusCol)}${symbol}`)
      setEmojiOn(false)
      return true
    }
    if (command === 'comment') {
      const existing = sheet.comments?.[key] ?? ''
      const entered = window.prompt(existing ? 'Reply, or type RESOLVE' : 'Comment', existing ? '' : '')
      if (entered == null) return true
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
      const line = entered.trim().toUpperCase() === 'RESOLVE' ? `[Resolved ${stamp}] ${existing}` : existing ? `${existing}\n${stamp}: ${entered.trim()}` : `${stamp}: ${entered.trim()}`
      guard(() => changeGrouped((item) => {
        const comments = { ...(item.comments ?? {}) }
        if (line.trim()) comments[key] = line
        else delete comments[key]
        return { ...item, comments }
      }, sheetAudit('Comment')))
      return true
    }
    if (command === 'rotate-0' || command === 'rotate-90' || command === 'rotate-up' || command === 'rotate-down' || command === 'rotate-vert') {
      const angle = command === 'rotate-down' ? -90 : command === 'rotate-0' ? 0 : 90
      guard(() => styleRange({ rotate: angle }, 'Rotation'))
      return true
    }
    if (command === 'rotate-ask') {
      const angle = Number(window.prompt('Rotation angle in degrees', '45'))
      if (!Number.isFinite(angle)) return true
      guard(() => styleRange({ rotate: angle }, 'Rotation'))
      return true
    }
    if (command === 'font-dec' || command === 'font-inc') {
      const size = sheet.styles?.[key]?.fontSize ?? 12
      guard(() => styleRange({ fontSize: Math.min(72, Math.max(6, size + (command.endsWith('inc') ? 1 : -1))) }, 'Font size'))
      return true
    }
    if (command.startsWith('family-')) {
      guard(() => styleRange({ fontFamily: command.slice(7) }, 'Font'))
      return true
    }
    if (command.startsWith('color-')) {
      guard(() => styleRange({ color: command.slice(6) }, 'Text color'))
      return true
    }
    if (command === 'fill-none') {
      guard(() => styleRange({ fill: '' }, 'No fill'))
      return true
    }
    if (command === 'strike') {
      guard(() => styleRange({ strike: !sheet.styles?.[key]?.strike }, 'Strikethrough'))
      return true
    }
    if (command.startsWith('valign-')) {
      guard(() => styleRange({ valign: command.slice(7) as 'top' | 'middle' | 'bottom' }, 'Vertical align'))
      return true
    }
    if (command === 'wrap-wrap' || command === 'wrap-clip' || command === 'wrap-overflow' || command === 'clip') {
      const wrapMode = command === 'wrap-wrap' ? 'wrap' : command === 'wrap-overflow' ? 'overflow' : 'clip'
      guard(() => styleRange({ wrap: wrapMode === 'wrap', wrapMode }, 'Wrap'))
      return true
    }
    if (command === 'decimals-inc' || command === 'decimals-dec') {
      if (ipcLayout && selection.focusCol >= 2 && selection.focusRow >= 5) {
        const stored = Number(sheet.snippets?.[`ipc-decimals:${selection.focusCol}`] ?? sheet.styles?.[key]?.decimals ?? 0)
        const current = Number.isFinite(stored) ? stored : 0
        const decimals = command.endsWith('inc') ? Math.min(10, current + 1) : Math.max(0, current - 1)
        guard(() => changeGrouped((item) => applyIpcDecimals(item, selection.focusCol, decimals), sheetAudit('Decimals')))
        return true
      }
      const current = sheet.styles?.[key]?.decimals ?? 0
      const decimals = command.endsWith('inc') ? Math.min(10, current + 1) : Math.max(0, current - 1)
      const format = sheet.styles?.[key]?.format && sheet.styles[key].format !== 'general' && sheet.styles[key].format !== 'text' ? sheet.styles[key].format : 'number'
      guard(() => styleRange({ decimals, format }, 'Decimals'))
      return true
    }
    if (command === 'currency-ask') {
      const symbol = window.prompt('Currency symbol', sheet.styles?.[key]?.currency ?? '$')
      if (!symbol?.trim()) return true
      guard(() => styleRange({ format: 'currency', currency: symbol.trim().slice(0, 4), decimals: sheet.styles?.[key]?.decimals ?? 2 }, 'Currency'))
      return true
    }
    if (command === 'paint' || command === 'paint-lock') {
      paintRef.current = { style: { ...(sheet.styles?.[key] ?? {}) }, repeat: command === 'paint-lock' }
      setNotice(command === 'paint-lock' ? 'Paint format stays on until you press Escape.' : 'Paint format armed for the next cell.')
      return true
    }
    if (command === 'print') {
      setPrintOpen(true)
      return true
    }
    if (command === 'zoom-custom') {
      const next = Number(window.prompt('Zoom percent from 50 to 200', String(zoom)))
      if (next >= 50 && next <= 200) setZoom(next)
      else onError('Enter a zoom from 50 to 200.')
      return true
    }
    if (command.startsWith('border-')) {
      const mode = command.slice(7)
      const line = mode === 'dashed' || mode === 'dotted' ? mode : (sheet.styles?.[key]?.borderStyle ?? 'solid')
      const borderMode = mode === 'dashed' || mode === 'dotted' ? 'all' : mode
      if (!['all', 'outer', 'inner', 'top', 'bottom', 'left', 'right', 'none'].includes(borderMode)) return true
      guard(() => changeGrouped((item) => applyBorders(item, box.r1, box.c1, box.r2, box.c2, borderMode as 'all', sheet.styles?.[key]?.borderColor ?? '#202124', line), sheetAudit('Borders')))
      return true
    }
    if (command === 'merge-all' || command === 'merge' || command === 'merge-h' || command === 'merge-v') {
      const mode = command === 'merge-h' ? 'h' : command === 'merge-v' ? 'v' : 'all'
      const allowed = mode === 'h' ? mergeState.canMergeHorizontal : mode === 'v' ? mergeState.canMergeVertical : mergeState.canMerge
      if (!allowed) {
        onError(mergeState.canUnmerge ? 'Unmerge these cells before merging them again.' : 'Select more than one unmerged cell.')
        return true
      }
      const discarded = mergeDiscardCount(sheet, box.r1, box.c1, box.r2, box.c2, mode)
      if (discarded > 0 && !window.confirm('Merging keeps the top-left value and discards the other values in the selection. Continue?')) return true
      guard(() => changeGrouped((item) => mergeCells(item, box.r1, box.c1, box.r2, box.c2, mode), sheetAudit('Merged')))
      return true
    }
    if (command === 'unmerge') {
      if (!mergeState.canUnmerge) return true
      guard(() => changeGrouped((item) => unmergeCells(item, box.r1, box.c1, box.r2, box.c2), sheetAudit('Unmerged')))
      return true
    }
    if (command.startsWith('font-')) {
      guard(() => styleRange({ fontSize: Number(command.slice(5)) }, 'Font size'))
      return true
    }
    if (command === 'table') {
      guard(() => changeGrouped((item) => {
        let next = applyCellStyle(item, 0, box.c1, 0, box.c2, { bold: true, fill: '#e7f4f3' })
        for (let row = box.r1; row <= Math.max(box.r2, usedLastRow()); row += 1) {
          if (row > 0 && row % 2 === 0) next = applyCellStyle(next, row, box.c1, row, box.c2, { fill: '#f7f7f5' })
        }
        const values = new Set<string>()
        for (let row = 1; row <= usedLastRow(); row += 1) values.add(displayCell(next, row, column))
        return setSheetFilter(next, { column, headerRow: 0, values: [...values], fill: null, fontColor: null })
      }, sheetAudit('Table')))
      return true
    }
    if (command === 'conditional') {
      const value = window.prompt('Highlight cells greater than')
      if (!value?.trim()) return true
      guard(() => changeGrouped((item) => highlightMatches(item, column, box.r1, Math.max(box.r2, usedLastRow()), 'gt', value.trim(), '#fff2cc'), sheetAudit('Conditional format')))
      return true
    }
    if (command === 'band') {
      guard(() => changeGrouped((item) => {
        let next = item
        for (let row = box.r1; row <= box.r2; row += 1) {
          if (row % 2 === 0) next = applyCellStyle(next, row, box.c1, row, box.c2, { fill: '#f3f6f4' })
        }
        return next
      }, sheetAudit('Alternating colors')))
      return true
    }
    if (command === 'chart') {
      const rows: Array<{ label: string; value: number }> = []
      for (let row = box.r1; row <= box.r2; row += 1) {
        const value = Number(displayCell(sheet, row, column).replace(/%$/, ''))
        if (Number.isFinite(value)) rows.push({ label: displayCell(sheet, row, Math.max(0, column - 1)) || addressLabel(row, column), value })
      }
      if (!rows.length) onError('Select numeric cells to chart.')
      else setChartRows(rows)
      return true
    }
    if (command === 'pivot') {
      const counts = new Map<string, number>()
      const last = box.r1 === box.r2 ? usedLastRow() : box.r2
      const row1 = box.r1 === box.r2 ? 1 : box.r1
      for (let row = row1; row <= last; row += 1) {
        const label = displayCell(sheet, row, column) || '(blank)'
        counts.set(label, (counts.get(label) ?? 0) + 1)
      }
      setPivotRows([...counts.entries()].map(([label, count]) => ({ label, count })))
      return true
    }
    if (command === 'image') {
      imageRef.current?.click()
      return true
    }
    if (command === 'link-range') {
      const url = new URL(window.location.href)
      const [path, query = ''] = url.hash.split('?')
      const params = new URLSearchParams(query)
      params.set('sheet', sheet.id)
      params.set('range', box.r1 === box.r2 && box.c1 === box.c2 ? addressLabel(box.r1, box.c1) : `${addressLabel(box.r1, box.c1)}:${addressLabel(box.r2, box.c2)}`)
      url.hash = `${path}?${params.toString()}`
      void navigator.clipboard.writeText(url.toString()).then(() => setNotice('Link copied')).catch(() => onError('Clipboard access was blocked by the browser.'))
      return true
    }
    if (command === 'font-color-ask') {
      const value = window.prompt('Font color, for example #1a1a1a')
      if (!value) return true
      if (!/^#[0-9a-fA-F]{6}$/.test(value.trim())) {
        onError('Enter a color like #1a1a1a.')
        return true
      }
      guard(() => styleRange({ color: value.trim() }, 'Font color'))
      return true
    }
    return false
  }

  function runCommand(command: string) {
    setMenu(null)
    if (handleMenuCommand(command)) return
    if (command === 'copy') {
      void copySelection(false)
      return
    }
    if (command === 'cut') {
      void copySelection(true)
      return
    }
    if (command === 'paste') {
      void navigator.clipboard.readText().then(pasteAt).catch(() => onError('Clipboard access was blocked by the browser.'))
      return
    }
    if (command === 'find') {
      setFind({ query: '', matchCase: false })
      return
    }
    if (command === 'export-csv') {
      const blob = new Blob([sheetToCsv(sheet)], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${sheet.name}.csv`
      link.click()
      URL.revokeObjectURL(url)
      return
    }
    if (command === 'import-csv') {
      csvRef.current?.click()
      return
    }
    if (command === 'export-xlsx') {
      void workbookToXlsx(workbook).then((bytes) => {
        const copy = new ArrayBuffer(bytes.byteLength)
        new Uint8Array(copy).set(bytes)
        const blob = new Blob([copy], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `${workbook.name || 'Equipment'}.xlsx`
        link.click()
        URL.revokeObjectURL(url)
      }).catch(() => onError('The Excel file could not be created.'))
      return
    }
    if (command === 'import-xlsx') {
      xlsxRef.current?.click()
      return
    }
    if (command === 'generate-report') {
      if (!profileReport) return
      setReportOpen(true)
      return
    }
    if (command.startsWith('zoom-')) {
      setZoom(Number(command.slice(5)))
      return
    }
    if (command === 'protect') {
      setSheetDialog({ kind: 'protect', sheetId: sheet.id })
      return
    }
    guard(() => {
      const box = bounds(selection)
      const key = cellKey(selection.focusRow, selection.focusCol)
      if (command === 'bold' || command === 'italic' || command === 'underline' || command === 'wrap') {
        styleRange({ [command]: !sheet.styles?.[key]?.[command] }, command)
      } else if (command.startsWith('align-')) {
        const align = command.slice(6) as 'left' | 'center' | 'right'
        styleRange({ align }, align)
      } else if (command.startsWith('format-')) {
        styleRange({ format: command.slice(7) as 'general' | 'text' | 'number' | 'percent' | 'currency' | 'date' | 'time' | 'scientific' }, command)
      } else if (command.startsWith('fill-')) {
        styleRange({ fill: command.slice(5) }, 'Fill')
      } else if (command === 'clear') clearSelection()
      else if (command === 'clear-formats') styleRange(null, 'Formats cleared')
      else if (command === 'sort-asc' || command === 'sort-desc') sortSelection(command === 'sort-asc' ? 'asc' : 'desc')
      else if (command === 'filter') {
        const value = displayCell(sheet, selection.focusRow, selection.focusCol)
        changeGrouped((item) => setSheetFilter(item, { column: selection.focusCol, headerRow: 0, values: [value] }), {
          action: 'CELL_UPDATED',
          range: columnLabel(selection.focusCol),
          oldValue: null,
          newValue: `Filter ${value}`,
        })
      } else if (command === 'clear-filter') {
        changeGrouped((item) => setSheetFilter(item, null), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Filter cleared' })
      } else if (command === 'autosum') {
        writeCell(selection.focusRow, selection.focusCol, autoSumFormula(sheet, selection.focusRow, selection.focusCol))
      } else if (command === 'split') {
        changeGrouped((item) => splitTextToColumns(item, selection.focusCol, box.r1, box.r2, ','), {
          action: 'CELL_UPDATED',
          range: columnLabel(selection.focusCol),
          oldValue: null,
          newValue: 'Split on comma',
        })
      } else if (command === 'link') {
        const entered = window.prompt('Link address')
        if (!entered) return
        let safe = ''
        try {
          const url = new URL(entered.trim())
          if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad')
          safe = url.toString()
        } catch {
          onError('Enter an http or https link.')
          return
        }
        changeGrouped((item) => ({ ...item, links: { ...(item.links ?? {}), [key]: safe } }), {
          action: 'CELL_UPDATED',
          range: addressLabel(selection.focusRow, selection.focusCol),
          oldValue: sheet.links?.[key] ?? null,
          newValue: safe,
        })
      } else if (command === 'note') {
        const entered = window.prompt('Note', sheet.notes?.[key] ?? '')
        if (entered == null) return
        const notes = { ...(sheet.notes ?? {}) }
        if (entered.trim()) notes[key] = entered
        else delete notes[key]
        changeGrouped((item) => ({ ...item, notes }), {
          action: 'CELL_UPDATED',
          range: addressLabel(selection.focusRow, selection.focusCol),
          oldValue: sheet.notes?.[key] ?? null,
          newValue: entered || null,
        })
      } else if (command === 'freeze-row') {
        changeGrouped((item) => ({ ...item, freezeRows: 1 }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Freeze top row' })
      } else if (command === 'freeze-col') {
        changeGrouped((item) => ({ ...item, freezeCols: 1 }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Freeze first column' })
      } else if (command === 'unfreeze') {
        changeGrouped((item) => ({ ...item, freezeRows: 0, freezeCols: 0 }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Unfreeze' })
      } else if (command === 'gridlines') {
        changeGrouped((item) => ({ ...item, showGridlines: item.showGridlines === false }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Gridlines' })
      } else if (command === 'headings') {
        changeGrouped((item) => ({ ...item, showHeadings: item.showHeadings === false }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Headings' })
      } else if (command === 'formula-bar') {
        changeGrouped((item) => ({ ...item, showFormulaBar: item.showFormulaBar === false }), { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Formula bar' })
      }
    })
  }

  function openBatch(initial: ProfileBatchEntry | null, row: number | null) {
    setEditing(null)
    setBatchInitial(initial)
    setBatchTarget(row)
    setBatchOpen(true)
  }

  function openAnalyticalStage(target: { id: string; snippets?: Record<string, string> }) {
    const stage = target.snippets?.['analytical-stage'] ?? ''
    const preset = ANALYTICAL_STAGES.find((choice) => choice === stage)
    setStageChoice(preset ?? (stage ? 'Other' : 'Bulk'))
    setStageOther(preset || !stage ? '' : stage)
    setStageControl(target.snippets?.['analytical-control'] === 'po' ? 'po' : 'mo')
    setStageTarget(target.id)
  }

  function openProfileEntry(row: number, column: number): boolean {
    if (!profileLayout || readOnly) return false
    const productCode = profileReport?.productCode ?? ''
    if (equipmentLayout) {
      const headerRows = equipmentProcessKind(sheet.name).packaging ? 5 : 4
      if (column === 0 && row >= headerRows && !isEquipmentBreakerRow(sheet, row)) {
        setEditing(null)
        setEquipmentPick({ row, column })
        return true
      }
      if (column >= 1 && row >= headerRows && !isEquipmentBreakerRow(sheet, row)) {
        setEditing(null)
        if (!sheet.cells[`${row}:0`]?.trim()) {
          onError('Identify the equipment before this batch cell can be used.')
          return true
        }
        setEquipmentUse({ row, column })
        return true
      }
      const valueRows = equipmentProcessKind(sheet.name).packaging ? 3 : 2
      if (column >= 1 && row < valueRows && column < (profileLimits?.columns ?? 0)) {
        openBatch(equipmentColumnBatch(productCode, sheet.name, column), null)
        return true
      }
      return false
    }
    if (packagingLayout) {
      if (row <= 2 && column >= 1 && column < (profileLimits?.columns ?? 0)) {
        openBatch(packagingColumnBatch(productCode, sheet.name, column), null)
        return true
      }
      if (column === 0 && row >= 4) {
        setEditing(null)
        setPackagingRow(row)
        return true
      }
      const columns = profileLimits?.columns ?? 0
      if (row >= 4 && column >= 1 && column < columns && column % 2 === 1) {
        setEditing(null)
        setItemTarget({ row, column })
        return true
      }
      if (row >= 4 && column >= 2 && column < columns && column % 2 === 0) {
        setEditing(null)
        if (profileItemNotApplicable(sheet, row, column - 1)) setItemTarget({ row, column: column - 1 })
        else setControlTarget({ row, column })
        return true
      }
      return false
    }
    if (ipcLayout) {
      if (column >= 2 && row < 3) {
        setEditing(null)
        setIpcDraft(IPC_PARAMETER_LABELS.map((_, index) => sheet.cells[`${index}:2`] ?? ''))
        setIpcColumn(2)
        return true
      }
      if (row >= 5 && column <= 1) {
        const unique = String(sheet.cells[`${row}:0`] ?? '').trim()
        const found = equipmentSourceBatches(productCode).find((item) => item.uniqueBatchNo.trim().toLowerCase() === unique.toLowerCase()) ?? null
        openBatch(found ?? (unique ? {
          uniqueBatchNo: unique,
          moControlNo: '',
          poControlNo: '',
          productCode: '',
          sku: '',
          mfgDate: '',
          expDate: '',
          fgReleasedDate: '',
        } : null), null)
        return true
      }
      return false
    }
    if (stabilityLayout) {
      if (row === 0 && column >= 1) {
        setEditing(null)
        setStabilityParameterTarget(sheet.id)
        return true
      }
      if (row === 1 && column >= 1) {
        setEditing(null)
        setStabilityStudy(readStabilityStudy(sheet, column) ? column : 'new')
        return true
      }
      return false
    }
    if (analyticalLayout) {
      if (row < 3 && column >= 5) {
        setEditing(null)
        setParameterColumn(column)
        return true
      }
      if (row >= 3 && column <= 4) {
        const unique = String(sheet.cells[`${row}:1`] ?? '').trim().toLowerCase()
        const found = unique
          ? equipmentSourceBatches(productCode).find((batch) => batch.uniqueBatchNo.trim().toLowerCase() === unique) ?? null
          : null
        openBatch(found ? {
          ...found,
          referenceProcedure: (found.referenceProcedure ?? '').trim() || String(sheet.cells[`${row}:2`] ?? ''),
          batchSize: (found.batchSize ?? '').trim() || String(sheet.cells[`${row}:3`] ?? ''),
          mfgDate: (found.mfgDate ?? '').trim() || monthInputValue(String(sheet.cells[`${row}:4`] ?? '')) || String(sheet.cells[`${row}:4`] ?? ''),
        } : null, null)
        return true
      }
      return false
    }
    if (otherDataLayout) {
      const section = row >= 1 && !isOtherDataBreakerRow(sheet, row) ? controlStrategySection(column) : null
      if (section) {
        setEditing(null)
        setStrategyTarget({ row, section })
        return true
      }
      return false
    }
    if (column === 0 && row >= 2) {
      openBatch(readProfileBatch(sheet, row), row)
      return true
    }
    if (row === 0 && column === 1) {
      setEditing(null)
      setMaterialMode('header')
      setMaterialOpen(true)
      return true
    }
    const columns = profileLimits?.columns ?? 0
    if (row >= 2 && column >= 1 && column % 2 === 1 && column < columns) {
      setEditing(null)
      setItemTarget({ row, column })
      return true
    }
    if (column >= 2 && column % 2 === 0 && row >= 2 && column < columns) {
      setEditing(null)
      if (profileItemNotApplicable(sheet, row, column - 1)) setItemTarget({ row, column: column - 1 })
      else setControlTarget({ row, column })
      return true
    }
    return false
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (editing) return
    const key = event.key
    const meta = event.ctrlKey || event.metaKey
    if (meta && key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault()
      const previous = undoRef.current.pop()
      if (!previous) return
      redoRef.current.push(workbook)
      onChange(previous, null)
      return
    }
    if (meta && (key.toLowerCase() === 'y' || (event.shiftKey && key.toLowerCase() === 'z'))) {
      event.preventDefault()
      const next = redoRef.current.pop()
      if (!next) return
      undoRef.current.push(workbook)
      onChange(next, null)
      return
    }
    if (meta && key.toLowerCase() === 'c') {
      event.preventDefault()
      void copySelection(false)
      return
    }
    if (meta && key.toLowerCase() === 'x') {
      event.preventDefault()
      void copySelection(true)
      return
    }
    if (meta && key.toLowerCase() === 'v') {
      event.preventDefault()
      void navigator.clipboard.readText().then(pasteAt).catch(() => onError('Clipboard access was blocked by the browser.'))
      return
    }
    if (meta && key.toLowerCase() === 'b') {
      event.preventDefault()
      runCommand('bold')
      return
    }
    if (meta && key.toLowerCase() === 'i') {
      event.preventDefault()
      runCommand('italic')
      return
    }
    if (meta && key.toLowerCase() === 'u') {
      event.preventDefault()
      runCommand('underline')
      return
    }
    if (meta && key.toLowerCase() === 'f') {
      event.preventDefault()
      setFind({ query: '', matchCase: false })
      return
    }
    if (key === 'Escape') {
      paintRef.current = null
      return
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault()
      clearSelection()
      return
    }
    if (key === 'Home') {
      event.preventDefault()
      if (meta) {
        setSelection({ anchorRow: 0, anchorCol: 0, focusRow: 0, focusCol: 0 })
        return
      }
      setSelection((current) => (event.shiftKey
        ? { ...current, focusCol: 0 }
        : { anchorRow: current.focusRow, anchorCol: 0, focusRow: current.focusRow, focusCol: 0 }))
      return
    }
    if (key === 'End' && meta) {
      event.preventDefault()
      const used = usedCorner(sheet)
      setSelection((current) => (event.shiftKey
        ? { ...current, focusRow: used.row, focusCol: used.column }
        : { anchorRow: used.row, anchorCol: used.column, focusRow: used.row, focusCol: used.column }))
      return
    }
    if (key === 'PageDown' || key === 'PageUp') {
      event.preventDefault()
      const page = Math.max(1, Math.floor(scroll.height / DEFAULT_ROW_HEIGHT) - 1)
      move(key === 'PageDown' ? page : -page, 0, event.shiftKey)
      return
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter'].includes(key)) {
      event.preventDefault()
      const rowDelta = key === 'ArrowUp' ? -1 : key === 'ArrowDown' || key === 'Enter' ? 1 : 0
      const colDelta = key === 'ArrowLeft' || (key === 'Tab' && event.shiftKey) ? -1 : key === 'ArrowRight' || key === 'Tab' ? 1 : 0
      const enterDelta = key === 'Enter' && event.shiftKey ? -1 : rowDelta
      move(key === 'Enter' ? enterDelta : rowDelta, colDelta, event.shiftKey && key !== 'Tab' && key !== 'Enter')
      return
    }
    if (key === 'F2' || (key.length === 1 && !meta && !event.altKey)) {
      if (openProfileEntry(selection.focusRow, selection.focusCol)) {
        event.preventDefault()
        return
      }
    }
    if (key === 'F2') {
      event.preventDefault()
      if (denial(selection.focusRow, selection.focusCol)) {
        openRecord(selection.focusRow, selection.focusCol)
        return
      }
      guard(() => setEditing({ row: selection.focusRow, column: selection.focusCol, draft: raw(selection.focusRow, selection.focusCol) }))
      return
    }
    if (key.length === 1 && !meta && !event.altKey) {
      event.preventDefault()
      const reason = denial(selection.focusRow, selection.focusCol)
      if (reason) {
        onError(reason)
        return
      }
      guard(() => setEditing({ row: selection.focusRow, column: selection.focusCol, draft: key }))
    }
  }

  function startResize(event: ReactPointerEvent, axis: 'col' | 'row', index: number) {
    event.preventDefault()
    event.stopPropagation()
    const ids = groupedIds()
    try {
      if (readOnly) throw new Error('You can view this workbook. Editing requires Equipment Profile edit permission.')
      workbook.sheets.filter((item) => ids.includes(item.id)).forEach((item) => assertSheetAction(item, 'format'))
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Worksheet action failed.')
      return
    }
    const start = axis === 'col' ? event.clientX : event.clientY
    const base = sheet
    const initial = axis === 'col'
      ? axisSize(base.columnWidths, base.colSizes, index, DEFAULT_COL_WIDTH)
      : axisSize(base.rowHeights, base.rowSizes, index, DEFAULT_ROW_HEIGHT)
    function movePointer(pointer: PointerEvent) {
      const delta = (axis === 'col' ? pointer.clientX : pointer.clientY) - start
      const size = Math.max(32, initial + delta)
      const written = axis === 'col'
        ? writeAxisSize(base.columnWidths, base.colSizes, index, size, DEFAULT_COL_WIDTH)
        : writeAxisSize(base.rowHeights, base.rowSizes, index, size, DEFAULT_ROW_HEIGHT)
      const next = axis === 'col'
        ? { ...base, columnWidths: written.dense, colSizes: written.extra }
        : { ...base, rowHeights: written.dense, rowSizes: written.extra }
      const sized = (item: EquipmentSheet) => {
        if (item.id === base.id) return next
        const itemWritten = axis === 'col'
          ? writeAxisSize(item.columnWidths, item.colSizes, index, size, DEFAULT_COL_WIDTH)
          : writeAxisSize(item.rowHeights, item.rowSizes, index, size, DEFAULT_ROW_HEIGHT)
        return axis === 'col'
          ? { ...item, columnWidths: itemWritten.dense, colSizes: itemWritten.extra }
          : { ...item, rowHeights: itemWritten.dense, rowSizes: itemWritten.extra }
      }
      onChange(mapVisibleSelection(workbook, ids, sized), null)
    }
    function stop() {
      window.removeEventListener('pointermove', movePointer)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', movePointer)
    window.addEventListener('pointerup', stop)
  }

  function openMenu(event: React.MouseEvent, next: Omit<MenuState, 'x' | 'y'>) {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ ...next, x: event.clientX, y: event.clientY })
  }

  function runWorkbook(next: () => EquipmentWorkbook, audit: Audit) {
    guard(() => apply(next(), audit))
    setMenu(null)
  }

  function finishRename() {
    if (!renaming) return
    const current = renaming
    const currentSheet = workbook.sheets.find((item) => item.id === current.id)
    setRenaming(null)
    if (!currentSheet || current.name.trim() === currentSheet.name) return
    guard(() => apply(renameSheet(workbook, current.id, current.name), { action: 'SHEET_RENAMED', range: current.name.trim(), oldValue: currentSheet.name, newValue: current.name.trim() }))
  }

  function openSheetMenu(sheetId: string, x: number, y: number) {
    setMenu(null)
    setSelectedIds((current) => (current.includes(sheetId) && current.length > 1 ? current : [sheetId]))
    if (workbook.activeSheetId !== sheetId || workbook.sheets.find((item) => item.id === sheetId)?.hidden) {
      onChange({ ...workbook, activeSheetId: sheetId }, null)
    }
    setSheetMenu({ x, y, sheetId })
  }

  function applySheet(build: () => EquipmentWorkbook, audit: SheetMenuAudit) {
    guard(() => {
      apply(build(), audit)
      setSheetDialog(null)
      setSheetMenu(null)
    })
  }

  const rowIndexes = axisIndexes(rows, sheet.freezeRows || 0, sheet.merges, 'row', cols.start, cols.end)
  const colIndexes = axisIndexes(cols, sheet.freezeCols || 0, sheet.merges, 'column', rows.start, rows.end)
  const cells = rowIndexes.flatMap((row) =>
    colIndexes.map((column) => {
      const active = selection.focusRow === row && selection.focusCol === column
      const editingHere = editing?.row === row && editing.column === column
      const style = sheet.styles?.[`${row}:${column}`]
      const merge = (sheet.merges ?? []).find((item) => row >= item.r1 && row <= item.r2 && column >= item.c1 && column <= item.c2)
      if (merge && (row !== merge.r1 || column !== merge.c1)) return null
      const frozenRow = row < (sheet.freezeRows || 0)
      const frozenCol = column < (sheet.freezeCols || 0)
      let width = colSize(column)
      let height = rowSize(row)
      if (merge) {
        width = 0
        height = 0
        for (let col = merge.c1; col <= merge.c2; col += 1) width += colSize(col)
        for (let index = merge.r1; index <= merge.r2; index += 1) height += rowSize(index)
      }
      const rawTop = placeY(row, frozenRow)
      const rawLeft = placeX(column, frozenCol)
      const oversized = height > scroll.height + 64 || width > scroll.width + 64 || rawTop < -scroll.height || rawLeft < -scroll.width
      const paintBottom = oversized ? Math.min(rawTop + height, scroll.height + 1) : rawTop + height
      const paintRight = oversized ? Math.min(rawLeft + width, scroll.width + 1) : rawLeft + width
      const paintTop = oversized ? Math.max(rawTop, -1) : rawTop
      const paintLeft = oversized ? Math.max(rawLeft, -1) : rawLeft
      const paintWidth = paintRight - paintLeft
      const paintHeight = paintBottom - paintTop
      if (paintWidth < 1 || paintHeight < 1) return null
      const showValue = !oversized || (paintTop === rawTop && paintLeft === rawLeft)
      const cellRaw = sheet.cells[`${row}:${column}`] ?? ''
      const shown = displayCell(sheet, row, column)
      const custom = renderCell?.(row, column, shown)
      const layout = cellContentLayout(style)
      const filterHere = Boolean(sheet.filter && row === sheet.filter.headerRow && column === sheet.filter.column && sheet.filter.values)
      return (
        <div
          key={`${row}:${column}`}
          role="gridcell"
          data-address={import.meta.env.VITE_SPREADSHEET_FIXTURE === 'true' ? `${row}:${column}` : undefined}
          className={`eq-cell${covers(selection, row, column) ? ' is-selected' : ''}${active ? ' is-active' : ''}${frozenCol ? ' is-frozen-col' : ''}${sheet.links?.[`${row}:${column}`] ? ' is-link' : ''}`}
          style={{
            left: paintLeft,
            top: paintTop,
            width: paintWidth,
            height: paintHeight,
            zIndex: frozenRow || frozenCol || merge ? 4 : undefined,
            fontWeight: style?.bold ? 700 : undefined,
            fontStyle: style?.italic ? 'italic' : undefined,
            textDecoration: [style?.underline ? 'underline' : '', style?.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
            textAlign: layout.textAlign,
            fontFamily: style?.fontFamily,
            display: 'flex',
            flexDirection: 'column',
            alignItems: layout.writingMode ? 'center' : undefined,
            justifyContent: layout.justifyContent,
            whiteSpace: layout.whiteSpace,
            overflow: layout.overflow === 'visible' || filterHere ? 'visible' : 'hidden',
            background: paintedFill(style?.fill, covers(selection, row, column)),
            color: style?.color,
            fontSize: style?.fontSize,
            cursor: (otherDataLayout && row >= 1 && !isOtherDataBreakerRow(sheet, row) && controlStrategySection(column)) || (equipmentLayout && (((column === 0 && row >= (equipmentProcessKind(sheet.name).packaging ? 5 : 4) && !isEquipmentBreakerRow(sheet, row)) || (column >= 1 && row >= (equipmentProcessKind(sheet.name).packaging ? 5 : 4) && !isEquipmentBreakerRow(sheet, row) && Boolean(sheet.cells[`${row}:0`]?.trim()))) || (column >= 1 && row < (equipmentProcessKind(sheet.name).packaging ? 3 : 2)))) || (packagingLayout && ((row <= 2 && column >= 1) || row >= 4) && column < (profileLimits?.columns ?? 0)) || (ipcLayout && ((column >= 2 && row < 3) || (row >= 5 && column <= 1))) || (profileLimits && !packagingLayout && !equipmentLayout && !ipcLayout && !analyticalLayout && !stabilityLayout && !otherDataLayout && ((column === 0 && row >= 2) || (row === 0 && column === 1) || (row >= 2 && column >= 1 && column < profileLimits.columns))) || (analyticalLayout && ((row < 3 && column >= 5) || (row >= 3 && column <= 4))) || (stabilityLayout && column >= 1 && row <= 1) ? 'pointer' : undefined,
            borderTop: style?.borderTop ? `1px ${style.borderStyle ?? 'solid'} ${style.borderColor ?? '#202124'}` : undefined,
            borderRight: style?.borderRight ? `1px ${style.borderStyle ?? 'solid'} ${style.borderColor ?? '#202124'}` : undefined,
            borderBottom: style?.borderBottom ? `1px ${style.borderStyle ?? 'solid'} ${style.borderColor ?? '#202124'}` : undefined,
            borderLeft: style?.borderLeft ? `1px ${style.borderStyle ?? 'solid'} ${style.borderColor ?? '#202124'}` : undefined,
          }}
          onMouseDown={(event) => {
            const link = sheet.links?.[`${row}:${column}`]
            if (link && (event.ctrlKey || event.metaKey)) {
              window.open(link, '_blank', 'noopener')
              return
            }
            if (event.button !== 0) return
            if (!event.shiftKey && openProfileEntry(row, column)) {
              drag.current = false
              setSelection({ anchorRow: row, anchorCol: column, focusRow: row, focusCol: column })
              gridRef.current?.focus()
              return
            }
            const painted = paintRef.current
            if (painted) {
              guard(() => changeGrouped((item) => applyCellStyle(item, row, column, row, column, painted.style), {
                action: 'CELL_UPDATED',
                range: addressLabel(row, column),
                oldValue: null,
                newValue: 'Format painted',
              }))
              if (!painted.repeat) paintRef.current = null
            }
            if (!event.shiftKey && onOpenRecord) {
              drag.current = false
              onOpenRecord(row, column)
              setEditing(null)
              setSelection({ anchorRow: row, anchorCol: column, focusRow: row, focusCol: column })
              gridRef.current?.focus()
              return
            }
            drag.current = true
            setEditing(null)
            setSelection((current) =>
              event.shiftKey
                ? { ...current, focusRow: row, focusCol: column }
                : { anchorRow: row, anchorCol: column, focusRow: row, focusCol: column },
            )
            gridRef.current?.focus()
          }}
          onMouseEnter={(event) => {
            if (event.buttons !== 1) {
              drag.current = false
              return
            }
            if (drag.current) setSelection((current) => ({ ...current, focusRow: row, focusCol: column }))
          }}
          onDoubleClick={() => {
            if (openProfileEntry(row, column)) return
            if (onOpenRecord) {
              onOpenRecord(row, column)
              return
            }
            if (denial(row, column)) {
              openRecord(row, column)
              return
            }
            guard(() => setEditing({ row, column, draft: raw(row, column) }))
          }}
          onContextMenu={(event) => openMenu(event, { row, column, target: 'cell' })}
        >
          {!showValue ? null : editingHere ? (
            <input
              className="eq-editor"
              autoFocus
              aria-label={`Edit ${addressLabel(row, column)}`}
              value={editing.draft}
              style={{ textAlign: layout.textAlign }}
              onChange={(event) => setEditing({ row, column, draft: event.target.value })}
              onBlur={() => commitEdit()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitEdit({ row: Math.min(rowLimit - 1, row + (event.shiftKey ? -1 : 1)), column })
                } else if (event.key === 'Tab') {
                  event.preventDefault()
                  commitEdit({ row, column: Math.min(colLimit - 1, column + (event.shiftKey ? -1 : 1)) })
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditing(null)
                  gridRef.current?.focus()
                }
              }}
            />
          ) : sheet.checkboxes?.[`${row}:${column}`] ? (
            <input
              type="checkbox"
              aria-label={addressLabel(row, column)}
              checked={cellRaw === 'TRUE'}
              onMouseDown={(event) => event.stopPropagation()}
              onChange={() => {
                guard(() => changeGrouped((item) => {
                  const current = item.cells[cellKey(row, column)] === 'TRUE'
                  const next = setCellValue(item, row, column, current ? 'FALSE' : 'TRUE')
                  return { ...next, checkboxes: { ...(next.checkboxes ?? {}), [cellKey(row, column)]: true } }
                }, { action: 'CELL_UPDATED', range: addressLabel(row, column), oldValue: null, newValue: 'Checkbox' }))
              }}
            />
          ) : sheet.lists?.[`${row}:${column}`] ? (
            <select
              aria-label={addressLabel(row, column)}
              value={sheet.lists[`${row}:${column}`].includes(displayCell(sheet, row, column)) ? displayCell(sheet, row, column) : ''}
              onMouseDown={(event) => event.stopPropagation()}
              onChange={(event) => writeCell(row, column, event.target.value)}
            >
              <option value="">Choose</option>
              {sheet.lists[`${row}:${column}`].map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          ) : cellRaw.startsWith('data:image') ? (
            <img src={cellRaw} alt="" />
          ) : custom ? (
            <span className="eq-cell-value" style={valueStyle(layout)} onMouseDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
              {custom}
              {sheet.notes?.[`${row}:${column}`] ? <i className="eq-note" title={sheet.notes[`${row}:${column}`]} /> : null}
              {sheet.comments?.[`${row}:${column}`] ? <i className="eq-comment" title={sheet.comments[`${row}:${column}`]} /> : null}
            </span>
          ) : (
            <span className="eq-cell-value" style={valueStyle(layout)}>
              {packagingLayout && column === 0 && row >= 4 && shown.includes('\n') ? (
                <>
                  <span style={{ display: 'block', fontWeight: 700 }}>{shown.slice(0, shown.indexOf('\n'))}</span>
                  <span style={{ display: 'block', fontWeight: 400 }}>{shown.slice(shown.indexOf('\n') + 1)}</span>
                </>
              ) : shown}
              {filterHere ? (
                <select
                  className="eq-filter"
                  aria-label={`Filter ${columnLabel(column)}`}
                  value={(sheet.filter?.values?.length === 1 ? sheet.filter?.values[0] : '*') ?? '*'}
                  onMouseDown={(event) => event.stopPropagation()}
                  onChange={(event) => {
                    const values = event.target.value === '*' ? columnChoices(column) : [event.target.value]
                    guard(() => changeGrouped((item) => setSheetFilter(item, { column, headerRow: 0, values, fill: null, fontColor: null }), { action: 'CELL_UPDATED', range: columnLabel(column), oldValue: null, newValue: 'Filter' }))
                  }}
                >
                  <option value="*">All</option>
                  {columnChoices(column).map((option) => <option key={option || '(blank)'} value={option}>{option || '(blank)'}</option>)}
                </select>
              ) : null}
              {sheet.notes?.[`${row}:${column}`] ? <i className="eq-note" title={sheet.notes[`${row}:${column}`]} /> : null}
              {sheet.comments?.[`${row}:${column}`] ? <i className="eq-comment" title={sheet.comments[`${row}:${column}`]} /> : null}
            </span>
          )}
        </div>
      )
    }),
  )

  function leaveForEquipment(list: string, record?: ReturnType<typeof equipmentRecordFromSheet>) {
    const productCode = profileReport?.productCode ?? ''
    if (!productCode || !equipmentPick) return
    saveEquipmentReturn({
      returnTo: `${location.pathname}${location.search}`,
      productCode,
      sheetId: sheet.id,
      row: equipmentPick.row,
      column: equipmentPick.column,
    })
    if (!record) {
      navigate(`/vmp/equipment?register=1&list=${encodeURIComponent(list)}`)
      return
    }
    const next = new URLSearchParams({ edit: '1', list, department: record.department, no: record.sourceNo })
    navigate(`/vmp/equipment?${next.toString()}`)
  }

  return (
    <div className={`eq-sheet${sheet.showGridlines === false ? ' is-plain' : ''}${sheet.showHeadings === false ? ' is-headless' : ''}${ipcLayout && sheet.snippets?.['ipc-run-column'] || analyticalLayout || stabilityLayout ? ` has-ipc-panel${ipcPanelOpen ? '' : ' is-ipc-collapsed'}` : ''}`} onMouseUp={() => { drag.current = false }}>
      <SheetMenuBar
        readOnly={readOnly}
        openMenu={appMenu}
        savedViews={(sheet.filterViews ?? []).map((view) => view.name)}
        canMerge={mergeState.canMerge}
        canUnmerge={mergeState.canUnmerge}
        onOpen={setAppMenu}
        onCommand={runCommand}
        showToolbar={toolbarHidden ? () => setToolbarHidden(false) : undefined}
        reportMenu={Boolean(profileReport)}
      />
      <SheetRibbon
        readOnly={readOnly}
        zoom={zoom}
        active={sheet.styles?.[cellKey(selection.focusRow, selection.focusCol)]}
        canMerge={mergeState.canMerge}
        canMergeHorizontal={mergeState.canMergeHorizontal}
        canMergeVertical={mergeState.canMergeVertical}
        canUnmerge={mergeState.canUnmerge}
        onCommand={runCommand}
        collapsed={toolbarHidden}
        onCollapsedChange={setToolbarHidden}
        onEquipment={onEquipment ? () => onEquipment(selection.focusRow) : undefined}
        recordSearch={recordSearch}
        onRecordSearch={onRecordSearch}
        onHistory={() => {
          setHistory(listSheetHistory(historyKey()))
          setHistoryOpen(true)
        }}
      />
      {reportOpen && profileReport ? (
        <ProfileReportDialog
          productCode={profileReport.productCode}
          client={profileReport.client}
          productName={profileReport.productName}
          section={profileReport.section}
          sheetId={sheet.id}
          sheetName={sheet.name}
          workbook={workbook}
          onClose={() => setReportOpen(false)}
          onError={onError}
        />
      ) : null}
      {chartDraft && profileReport ? (
        <ProfileReportDialog
          productCode={profileReport.productCode}
          client={profileReport.client}
          productName={profileReport.productName}
          section={profileReport.section}
          sheetName={sheet.name}
          appendix={`APPENDIX 5A.1: GRAPH OF ${chartDraft.title.toUpperCase()} TEST RESULT`}
          layoutNote={`This report is the ${chartDraft.title} chart on ${sheet.name}. The header and footer are remembered when you generate another chart. The inference is on the next page.`}
          coverageNote="These batches are the points on this chart. Tick one batch, then tick another to include every batch between them."
          downloadName={profileReportName(profileReport.productCode, profileReport.section, `${sheet.name} ${chartDraft.title}`)}
          onClose={() => setChartDraft(null)}
          onError={onError}
          build={async (layout, batches) => {
            const prepared = prepareChartReport(chartDraft, batches)
            const png = await svgToPng(prepared.figure.svg, prepared.figure.width, prepared.figure.height)
            return buildChartReportDoc({
              layout,
              stage: chartDraft.stage,
              appendix: prepared.appendix,
              headers: prepared.headers,
              rows: prepared.rows,
              inference: prepared.inference,
              image: { png, cx: 6134735, cy: 4112260 },
            })
          }}
        />
      ) : null}
      {printOpen && profileLayout ? (
        <ProfilePrintDialog
          sheet={sheet}
          section={profileReport?.section ?? 'raw-material'}
          client={profileReport?.client ?? ''}
          productName={profileReport?.productName ?? ''}
          productCode={profileReport?.productCode ?? ''}
          onClose={() => setPrintOpen(false)}
          onError={onError}
        />
      ) : null}
      {printOpen && !profileLayout ? (
        <form
          className="eq-find"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const scope = String(data.get('scope') ?? 'sheet')
            const popup = window.open('', '_blank')
            if (!popup) {
              onError('Allow pop-ups to print.')
              return
            }
            const box = bounds(selection)
            const sheets = scope === 'workbook' ? workbook.sheets : [sheet]
            const tables = sheets.map((item) => {
              const r1 = scope === 'selection' ? box.r1 : 0
              const c1 = scope === 'selection' ? box.c1 : 0
              let r2 = scope === 'selection' ? box.r2 : 0
              let c2 = scope === 'selection' ? box.c2 : 0
              if (scope !== 'selection') {
                for (const cell of Object.keys(item.cells)) {
                  const [row, column] = cell.split(':').map(Number)
                  r2 = Math.max(r2, row)
                  c2 = Math.max(c2, column)
                }
              }
              const repeat = data.get('repeat') === 'on'
              const lines: string[] = []
              for (let row = r1; row <= r2; row += 1) {
                const fields: string[] = []
                for (let column = c1; column <= c2; column += 1) fields.push(`<td>${displayCell(item, row, column).replace(/</g, '&lt;')}</td>`)
                lines.push(`<tr>${fields.join('')}</tr>`)
              }
              const head = repeat && lines.length ? lines[0] : ''
              const body = repeat ? lines.slice(1).join('') : lines.join('')
              return `<h2>${item.name}</h2><table><thead>${head}</thead><tbody>${body}</tbody></table>`
            }).join('')
            popup.document.write(`<!doctype html><title>Print</title><style>@page{size:${data.get('paper')} ${data.get('orientation')};margin:${data.get('margin')}}body{font:12px Arial}table{border-collapse:collapse;width:100%}td{border:1px solid #ccc;padding:4px}</style>${tables}`)
            popup.document.close()
            popup.focus()
            popup.print()
            setPrintOpen(false)
          }}
        >
          <label>Scope <select name="scope"><option value="selection">Selected cells</option><option value="sheet">This sheet</option><option value="workbook">Workbook</option></select></label>
          <label>Paper <select name="paper"><option>A4</option><option>Letter</option></select></label>
          <label>Orientation <select name="orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
          <label>Margin <select name="margin"><option value="12mm">Normal</option><option value="6mm">Narrow</option><option value="20mm">Wide</option></select></label>
          <label><input type="checkbox" name="repeat" /> Repeat first row</label>
          <button type="submit">Print</button>
          <button type="button" onClick={() => setPrintOpen(false)}>Close</button>
        </form>
      ) : null}
      <input
        ref={xlsxRef}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        aria-label="Import Excel"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          void file.arrayBuffer().then((buffer) => xlsxToWorkbook(buffer)).then((next) => {
            guard(() => onChange(next, { action: 'CELL_UPDATED', range: 'A1', oldValue: null, newValue: 'Imported Excel' }))
          }).catch(() => onError('The Excel file could not be read.'))
        }}
      />
      <input
        ref={csvRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label="Import CSV"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          void file.text().then((text) => {
            guard(() => changeGrouped((item) => importCsvText(item, text), {
              action: 'CELL_UPDATED',
              range: 'A1',
              oldValue: null,
              newValue: 'Imported CSV',
            }))
          })
        }}
      />
      <input
        ref={imageRef}
        type="file"
        accept="image/*"
        hidden
        aria-label="Insert image"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          if (file.size > 150000) {
            onError('Choose an image smaller than 150 KB.')
            return
          }
          const reader = new FileReader()
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : ''
            if (result.startsWith('data:image')) writeCell(selection.focusRow, selection.focusCol, result)
          }
          reader.readAsDataURL(file)
        }}
      />
      {hideFormulaBar || sheet.showFormulaBar === false ? null : (
        <div className="eq-formula">
          <input
            key={`${selection.focusRow}:${selection.focusCol}`}
            className="eq-namebox"
            aria-label="Name Box"
            defaultValue={addressLabel(selection.focusRow, selection.focusCol)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              const parsed = parseA1(sheet.namedRanges?.[event.currentTarget.value.trim()] ?? event.currentTarget.value)
              if (!parsed) {
                onError('Enter a cell such as A1 or a range such as A1:C10.')
                return
              }
              if (profileLayout && (parsed.row >= rowLimit || parsed.column >= colLimit || parsed.row2 >= rowLimit || parsed.column2 >= colLimit)) {
                onError('That cell is outside this sheet.')
                return
              }
              setSelection({ anchorRow: parsed.row, anchorCol: parsed.column, focusRow: parsed.row2, focusCol: parsed.column2 })
              gridRef.current?.focus()
            }}
          />
          <input
            className="eq-formula-input"
            aria-label="Formula bar"
            value={formulaDraft ?? raw(selection.focusRow, selection.focusCol)}
            onChange={(event) => setFormulaDraft(event.target.value)}
            onBlur={() => {
              if (formulaDraft == null) return
              const next = formulaDraft
              setFormulaDraft(null)
              guard(() => writeCell(selection.focusRow, selection.focusCol, next))
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                const next = formulaDraft ?? raw(selection.focusRow, selection.focusCol)
                setFormulaDraft(null)
                guard(() => writeCell(selection.focusRow, selection.focusCol, next))
                gridRef.current?.focus()
              }
              if (event.key === 'Escape') setFormulaDraft(null)
            }}
          />
          {(formulaDraft ?? '').startsWith('=') ? (
            <div className="eq-formula-hints">
              {['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX', 'ABS', 'ROUND', 'STDEV.S', 'VAR.S']
                .filter((name) => name.startsWith((formulaDraft ?? '=').slice(1).toUpperCase().replace(/\(.*$/, '')))
                .map((name) => (
                  <button key={name} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setFormulaDraft(`=${name}(`)}>
                    {name}
                  </button>
                ))}
            </div>
          ) : null}
        </div>
      )}
      {find ? (
        <form
          className="eq-find"
          onSubmit={(event) => {
            event.preventDefault()
            const hit = findNextCell(sheet, find.query, selection.focusRow, selection.focusCol, find.matchCase)
            if (!hit) {
              onError(`No cells contain “${find.query}”.`)
              return
            }
            setSelection({ anchorRow: hit.row, anchorCol: hit.column, focusRow: hit.row, focusCol: hit.column })
          }}
        >
          <input aria-label="Find" value={find.query} onChange={(event) => setFind({ ...find, query: event.target.value })} autoFocus />
          <label><input type="checkbox" checked={find.matchCase} onChange={(event) => setFind({ ...find, matchCase: event.target.checked })} /> Match case</label>
          <button type="submit">Find next</button>
          <button type="button" onClick={() => setFind(null)}>Close</button>
        </form>
      ) : null}
      {slicerOn ? (
        <div className="eq-find">
          <span>Slicer {columnLabel(selection.focusCol)}</span>
          <select
            aria-label="Slicer"
            value={sheet.filter?.column === selection.focusCol && sheet.filter.values?.length === 1 ? sheet.filter.values[0] : '*'}
            onChange={(event) => {
              const column = selection.focusCol
              const values = event.target.value === '*' ? columnChoices(column) : [event.target.value]
              guard(() => changeGrouped((item) => setSheetFilter(item, { column, headerRow: 0, values, fill: null, fontColor: null }), { action: 'CELL_UPDATED', range: columnLabel(column), oldValue: null, newValue: 'Slicer' }))
            }}
          >
            <option value="*">All</option>
            {columnChoices(selection.focusCol).map((option) => (
              <option key={option || '(blank)'} value={option}>{option || '(blank)'}</option>
            ))}
          </select>
          <button type="button" onClick={() => setSlicerOn(false)}>Close</button>
        </div>
      ) : null}
      {emojiOn ? (
        <div className="eq-find">
          {['😀', '✅', '⚠️', '❌', '📌', '🧪'].map((symbol) => (
            <button key={symbol} type="button" onClick={() => runCommand(`emoji:${symbol}`)}>{symbol}</button>
          ))}
          <button type="button" onClick={() => setEmojiOn(false)}>Close</button>
        </div>
      ) : null}
      {statsText ? <div className="eq-pop"><p>{statsText}</p><button type="button" onClick={() => setStatsText(null)}>Close</button></div> : null}
      {chartRows ? (
        <div className="eq-pop" role="dialog" aria-label="Chart">
          <input aria-label="Chart title" defaultValue="Chart" id="eq-chart-title" />
          <select aria-label="Chart type" value={chartType} onChange={(event) => setChartType(event.target.value)}>
            {['bar', 'column', 'line', 'scatter', 'histogram'].map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          {chartRows.map((row) => (
            <div key={`${row.label}-${row.value}`} className={`eq-bar-row${chartType === 'column' ? ' is-column' : ''}`}>
              <span>{row.label}</span>
              <i style={{ width: chartType === 'line' ? 8 : `${Math.max(4, (row.value / Math.max(...chartRows.map((item) => item.value), 1)) * 160)}px`, height: chartType === 'column' ? `${Math.max(4, row.value)}px` : undefined }} />
              <span>{row.value}</span>
            </div>
          ))}
          <button type="button" onClick={() => {
            const csv = ['Label,Value', ...chartRows.map((row) => `${row.label},${row.value}`)].join('\n')
            const blob = new Blob([csv], { type: 'text/csv' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = 'chart.csv'
            link.click()
            URL.revokeObjectURL(url)
          }}>Export data</button>
          <button type="button" onClick={() => setChartRows(null)}>Delete chart</button>
        </div>
      ) : null}
      {pivotRows ? (
        <div className="eq-pop" role="dialog" aria-label="Pivot table">
          <table>
            <thead><tr><th>Value</th><th>Count</th></tr></thead>
            <tbody>
              {pivotRows.map((row) => <tr key={row.label}><td>{row.label}</td><td>{row.count}</td></tr>)}
            </tbody>
          </table>
          <button type="button" onClick={() => setPivotRows(null)}>Close</button>
        </div>
      ) : null}
      <div className="eq-head">
        <button
          type="button"
          className="eq-corner"
          aria-label="Select all cells"
          onClick={() => setSelection({ anchorRow: 0, anchorCol: 0, focusRow: lastSelectableRow, focusCol: lastSelectableCol })}
        />
        <div className="eq-col-headers" ref={colHeaderRef}>
          <div className="eq-axis">
            {colIndexes.map((column) => (
              <button
                type="button"
                key={column}
                className={`eq-col-header${column < (sheet.freezeCols || 0) ? ' is-frozen' : ''}`}
                style={{ left: placeX(column, column < (sheet.freezeCols || 0)), width: colSize(column), zIndex: column < (sheet.freezeCols || 0) ? 3 : undefined }}
                onMouseDown={(event) => setSelection({
                  anchorRow: 0,
                  anchorCol: event.shiftKey ? selection.anchorCol : column,
                  focusRow: lastSelectableRow,
                  focusCol: column,
                })}
                onContextMenu={(event) => openMenu(event, { row: 0, column, target: 'column' })}
              >
                {columnLabel(column)}
                <span
                  className="eq-resize"
                  onMouseDown={(event) => event.stopPropagation()}
                  onPointerDown={(event) => startResize(event, 'col', column)}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    guard(() => changeGrouped((item) => fitColumnsToContent(item, column), { action: 'CELL_UPDATED', range: columnLabel(column), oldValue: null, newValue: 'Autofit' }))
                  }}
                />
              </button>
            ))}
            {profileLayout && !readOnly && (packagingLayout || equipmentLayout) ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add batch column"
                style={{ top: 3, left: placeX(colLimit - 1, false) + colSize(colLimit - 1) + 4 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => openBatch(null, null)}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && analyticalLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add parameter column"
                style={{ top: 3, left: placeX(colLimit - 1, false) + colSize(colLimit - 1) + 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => guard(() => apply(
                  { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addAnalyticalParameterColumn(item) : item)) },
                  { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Parameter column' },
                ))}
              >
                <Plus size={14} aria-hidden />
              </button>
            ) : null}
            {profileLayout && !readOnly && stabilityLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add stability column"
                style={{ top: 3, left: placeX(colLimit - 1, false) + colSize(colLimit - 1) + 4 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => setStabilityStudy('new')}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && ipcLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin eq-ipc-series-add"
                aria-label="Add series column"
                style={{ top: 3, left: placeX(colLimit - 1, false) + colSize(colLimit - 1) + 4 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => guard(() => apply(
                  { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addIpcSeriesColumn(item) : item)) },
                  { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'IPC series' },
                ))}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && !otherDataLayout && !packagingLayout && !equipmentLayout && !ipcLayout && !analyticalLayout && !stabilityLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add material columns"
                style={{ top: 3, left: placeX(colLimit - 1, false) + colSize(colLimit - 1) + 4 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => { setMaterialMode('columns'); setMaterialOpen(true) }}
              >
                +
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="eq-body" style={{ zoom: zoom / 100 }}>
        <div className="eq-row-headers" ref={rowHeaderRef}>
          <div className="eq-axis">
            {rowIndexes.map((row) => (
              <button
                type="button"
                key={row}
                className="eq-row-header"
                aria-label={ipcLayout && !sheet.snippets?.['ipc-chart'] ? (ipcRowHeaderLabel(row) ? `Batch ${ipcRowHeaderLabel(row)}` : 'Header') : `Row ${row + 1}`}
                style={{ top: placeY(row, row < (sheet.freezeRows || 0)), height: rowSize(row), zIndex: row < (sheet.freezeRows || 0) ? 2 : undefined }}
                onMouseDown={(event) => setSelection({
                  anchorRow: event.shiftKey ? selection.anchorRow : row,
                  anchorCol: 0,
                  focusRow: row,
                  focusCol: lastSelectableCol,
                })}
                onContextMenu={(event) => openMenu(event, { row, column: 0, target: 'row' })}
              >
                {ipcLayout && !sheet.snippets?.['ipc-chart'] ? ipcRowHeaderLabel(row) : row + 1}
                <span className="eq-resize row" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => startResize(event, 'row', row)} />
              </button>
            ))}
            {profileLayout && !readOnly && equipmentLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add equipment row"
                style={{ top: placeY(rowLimit - 1, rowLimit - 1 < (sheet.freezeRows || 0)) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  setEquipmentAddAt({ top: rect.bottom + 4, left: rect.left })
                }}
              >
                +
              </button>
            ) : null}
            {otherDataLayout && !readOnly ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add other data row"
                style={{ top: placeY(rowLimit - 1, rowLimit - 1 < (sheet.freezeRows || 0)) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  setOtherDataAddAt({ top: rect.bottom + 4, left: rect.left })
                }}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && packagingLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add packaging material row"
                style={{ top: placeY(rowLimit - 1, rowLimit - 1 < (sheet.freezeRows || 0)) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => setPackagingRow(rowLimit)}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && analyticalLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add batch row"
                style={{ top: placeY(rowLimit - 1, false) + rowSize(rowLimit - 1) + 4, left: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => openBatch(null, null)}
              >
                <Plus size={14} aria-hidden />
              </button>
            ) : null}
            {profileLayout && !readOnly && ipcLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add batch row"
                style={{ top: placeY(rowLimit - 1, false) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => openBatch(null, null)}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && stabilityLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add timepoint"
                style={{ top: placeY(rowLimit - 1, false) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => { setTimepointMonths(''); setTimepointOpen(true) }}
              >
                +
              </button>
            ) : null}
            {profileLayout && !readOnly && !otherDataLayout && !packagingLayout && !equipmentLayout && !ipcLayout && !analyticalLayout && !stabilityLayout ? (
              <button
                type="button"
                className="eq-profile-add eq-profile-pin"
                aria-label="Add batch row"
                style={{ top: placeY(rowLimit - 1, false) + rowSize(rowLimit - 1) + 4, left: 12 }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => openBatch(null, null)}
              >
                +
              </button>
            ) : null}
          </div>
        </div>
        <div
          ref={gridRef}
          className="eq-grid"
          tabIndex={0}
          role="grid"
          aria-label="Equipment Profile worksheet"
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            if (editing) return
            const text = event.clipboardData.getData('text/plain')
            if (!text) return
            event.preventDefault()
            pasteAt(text)
          }}
          onCopy={(event) => {
            if (editing) return
            event.preventDefault()
            event.clipboardData.setData('text/plain', selectionText())
          }}
          onCut={(event) => {
            if (editing) return
            event.preventDefault()
            event.clipboardData.setData('text/plain', selectionText())
            clearSelection()
          }}
        >
          <div className="eq-canvas">
            {cells}
          </div>
          {profileLayout && !readOnly && !otherDataLayout && !packagingLayout && !equipmentLayout && !ipcLayout && !analyticalLayout && !stabilityLayout ? (
            <>
              {Array.from({ length: (colLimit - 3) / 2 }, (_, index) => {
                const column = 3 + index * 2
                const label = `${columnLabel(column)} and ${columnLabel(column + 1)}`
                return (
                  <button
                    key={column}
                    type="button"
                    className="eq-profile-add"
                    aria-label={`Delete columns ${label}`}
                    title={`Delete columns ${label}`}
                    style={{
                      top: placeY(0, false) + 1,
                      left: placeX(column + 1, false) + colSize(column + 1) - 22,
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={() => guard(() => apply(
                      { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? removeProfileMaterial(sheet, column) : item)) },
                      { action: 'CELL_UPDATED', range: label, oldValue: sheet.cells[`1:${column}`] ?? null, newValue: '' },
                    ))}
                  >
                    ×
                  </button>
                )
              })}
            </>
          ) : null}
          {vThumb ? (
            <div className="eq-vbar" onPointerDown={(event) => pageTrack('y', event)}>
              <div className="eq-thumb" style={{ height: vThumb.size, transform: `translateY(${vThumb.pos}px)` }} onPointerDown={(event) => dragThumb('y', event)} />
            </div>
          ) : null}
          {hThumb ? (
            <div className="eq-hbar" onPointerDown={(event) => pageTrack('x', event)}>
              <div className="eq-thumb" style={{ width: hThumb.size, transform: `translateX(${hThumb.pos}px)` }} onPointerDown={(event) => dragThumb('x', event)} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="eq-footer">
        {templateLayout && !readOnly ? (
          <button type="button" className="eq-holding-apply" onClick={() => setTemplateOpen(true)}>Customize template</button>
        ) : null}
        {hideSheetTabs ? null : <button type="button" className="eq-tab-nav" aria-label="Previous worksheet" onClick={() => tabsRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}>‹</button>}
        {hideSheetTabs ? null : <button type="button" className="eq-tab-nav" aria-label="Next worksheet" onClick={() => tabsRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}>›</button>}
        {hideSheetTabs ? null : <div className="eq-tabs" ref={tabsRef} role="tablist" aria-label="Worksheets">
          {visibleSheets(workbook).map((item) => (
            <button
              type="button"
              role="tab"
              aria-selected={selectedIds.includes(item.id)}
              key={item.id}
              className={`eq-tab${item.id === sheet.id ? ' is-active' : ''}${selectedIds.includes(item.id) ? ' is-selected' : ''}`}
              style={item.tabColor ? { boxShadow: `inset 0 -3px 0 ${item.tabColor}` } : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey) {
                  setSelectedIds((current) => {
                    const has = current.includes(item.id)
                    const next = has ? current.filter((id) => id !== item.id) : [...current, item.id]
                    return next.length ? next : [item.id]
                  })
                } else {
                  setSelectedIds([item.id])
                }
                onChange({ ...workbook, activeSheetId: item.id }, null)
                if (rawMaterialLayout && !readOnly && !event.metaKey && !event.ctrlKey) {
                  const preset = PROFILE_PROCESS_STAGES.find((choice) => choice === item.name)
                  setProcessChoice(preset ?? 'OTHER')
                  setProcessOther(preset || /^sheet\d+$/i.test(item.name) ? '' : item.name)
                  setProcessSheetId(item.id)
                }
              }}
              title={analyticalLayout ? 'Choose Bulk, Compressed, Cores, Coated, Afterfill, or Other' : undefined}
              onDoubleClick={() => {
                if (readOnly || !allowNewSheet || ipcLayout || rawMaterialLayout) return
                setSelectedIds([item.id])
                if (analyticalLayout) {
                  openAnalyticalStage(item)
                  return
                }
                if (stabilityLayout) {
                  setStabilityParameterTarget(item.id)
                  return
                }
                setRenaming({ id: item.id, name: item.name })
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
                openSheetMenu(item.id, event.clientX, event.clientY)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                event.preventDefault()
                const rect = event.currentTarget.getBoundingClientRect()
                openSheetMenu(item.id, rect.left, rect.bottom)
              }}
            >
              {renaming?.id === item.id ? (
                <input
                  className="eq-tab-rename"
                  autoFocus
                  aria-label="Rename worksheet"
                  value={renaming.name}
                  onChange={(event) => setRenaming({ id: item.id, name: event.target.value })}
                  onBlur={finishRename}
                  onKeyDown={(event) => {
                    event.stopPropagation()
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      finishRename()
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      setRenaming(null)
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                />
              ) : item.name}
            </button>
          ))}
        </div>}
        {hideSheetTabs || !allowNewSheet ? null : ipcLayout ? (
          <button
            type="button"
            className="eq-tab-add"
            aria-label="Add worksheet"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setIpcAddAt({ top: Math.max(8, rect.top - 40), left: rect.left })
            }}
          >
            +
          </button>
        ) : <button type="button" className="eq-tab-add" aria-label="Add worksheet" onClick={() => {
            if (stabilityLayout) {
              setStabilityParameterTarget('new')
              return
            }
            if (!analyticalLayout) {
              runWorkbook(() => addSheet(workbook), { action: 'SHEET_CREATED', range: null, oldValue: null, newValue: 'New sheet' })
              return
            }
            const productCode = profileReport?.productCode ?? ''
            const created = addAnalyticalSheet(workbook, productCode)
            guard(() => apply(created, { action: 'SHEET_CREATED', range: null, oldValue: null, newValue: 'New sheet' }))
            setStageChoice('Bulk')
            setStageOther('')
            setStageTarget(created.activeSheetId)
          }}>+</button>}
        {selectedIds.length > 1 ? <span className="eq-group-note">{selectedIds.length} sheets grouped. Click a sheet to ungroup.</span> : null}
        {notice ? <span className="eq-group-note">{notice}</span> : null}
        <span className="eq-status">{selectionSummary(sheet, selection)}</span>
        <span className="eq-save-state">{saveState}</span>
      </div>
      {menu?.target === 'cell' ? (
        <CellContextMenu x={menu.x} y={menu.y} readOnly={readOnly} onCommand={runCommand} />
      ) : null}
      {menu && menu.target !== 'cell' ? (
        <div className="eq-menu" style={{ left: menu.x, top: menu.y }} role="menu" onMouseDown={(event) => event.stopPropagation()}>
          {menu.target === 'row' ? (
            <>
              <button type="button" onClick={() => guard(() => { changeGrouped((item) => insertRow(item, menu.row), { action: 'ROW_INSERTED', range: `Row ${menu.row + 1}`, oldValue: null, newValue: 'Inserted above' }); setMenu(null) })}>Insert row above</button>
              <button type="button" onClick={() => guard(() => { changeGrouped((item) => insertRow(item, menu.row + 1), { action: 'ROW_INSERTED', range: `Row ${menu.row + 2}`, oldValue: null, newValue: 'Inserted below' }); setMenu(null) })}>Insert row below</button>
              <button type="button" onClick={() => askDelete('row', menu.row)}>Delete row</button>
            </>
          ) : null}
          {menu.target === 'column' ? (
            <>
              <button type="button" onClick={() => guard(() => { changeGrouped((item) => insertColumn(item, menu.column), { action: 'COLUMN_INSERTED', range: columnLabel(menu.column), oldValue: null, newValue: 'Inserted left' }); setMenu(null) })}>Insert column left</button>
              <button type="button" onClick={() => guard(() => { changeGrouped((item) => insertColumn(item, menu.column + 1), { action: 'COLUMN_INSERTED', range: columnLabel(menu.column + 1), oldValue: null, newValue: 'Inserted right' }); setMenu(null) })}>Insert column right</button>
              <button type="button" onClick={() => askDelete('column', menu.column)}>Delete column</button>
            </>
          ) : null}
        </div>
      ) : null}
      {sheetMenu ? (
        <SheetTabMenu
          workbook={workbook}
          sheetId={sheetMenu.sheetId}
          x={sheetMenu.x}
          y={sheetMenu.y}
          readOnly={readOnly}
          onClose={() => setSheetMenu(null)}
          onApply={applySheet}
          renameLabel={analyticalLayout ? 'Sheet stage' : 'Rename'}
          onRename={(sheetId) => {
            setSheetMenu(null)
            if (ipcLayout) return
            const target = workbook.sheets.find((item) => item.id === sheetId)
            if (!target) return
            if (analyticalLayout) {
              openAnalyticalStage(target)
              return
            }
            if (stabilityLayout) {
              setStabilityParameterTarget(target.id)
              return
            }
            setRenaming({ id: target.id, name: target.name })
          }}
          onSelectAll={() => {
            setSelectedIds(visibleSheets(workbook).map((item) => item.id))
            setSheetMenu(null)
          }}
          onOpen={(kind, sheetId) => {
            setSheetMenu(null)
            setSheetDialog({ kind, sheetId })
          }}
          onNotice={(message) => {
            setNotice(message)
            window.setTimeout(() => setNotice(null), 2000)
          }}
          onError={onError}
        />
      ) : null}
      <SheetTabDialogs
        workbook={workbook}
        dialog={sheetDialog}
        onClose={() => setSheetDialog(null)}
        onApply={applySheet}
      />
      {ipcAddAt ? (
        <>
          <div className="eq-profile-backdrop" onClick={() => setIpcAddAt(null)} />
          <div className="eq-equipment-add-menu" role="menu" style={{ top: ipcAddAt.top, left: ipcAddAt.left }}>
            <button type="button" onClick={() => {
              setIpcAddAt(null)
              const productCode = profileReport?.productCode ?? ''
              guard(() => apply(addIpcDataSheet(workbook, productCode), { action: 'SHEET_CREATED', range: null, oldValue: null, newValue: 'Insert parameter' }))
            }}>Insert Parameter</button>
          </div>
        </>
      ) : null}
      {equipmentAddAt ? (
        <>
          <div className="eq-profile-backdrop" onClick={() => setEquipmentAddAt(null)} />
          <div className="eq-equipment-add-menu" role="menu" style={{ top: equipmentAddAt.top, left: equipmentAddAt.left }}>
            <button type="button" onClick={() => {
              setEquipmentAddAt(null)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addEquipmentEntryRow(sheet) : item)) },
                { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Equipment row' },
              ))
            }}>Equipment row</button>
            <button type="button" onClick={() => {
              setEquipmentAddAt(null)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addEquipmentBreakerRow(sheet) : item)) },
                { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Breaker row' },
              ))
            }}>Breaker row</button>
          </div>
        </>
      ) : null}
      {otherDataAddAt ? (
        <>
          <div className="eq-profile-backdrop" onClick={() => setOtherDataAddAt(null)} />
          <div className="eq-equipment-add-menu" role="menu" style={{ top: otherDataAddAt.top, left: otherDataAddAt.left }}>
            <button type="button" onClick={() => {
              setOtherDataAddAt(null)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addOtherDataStepRow(sheet) : item)) },
                { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Step row' },
              ))
            }}>Step row</button>
            <button type="button" onClick={() => {
              setOtherDataAddAt(null)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addOtherDataBreakerRow(sheet) : item)) },
                { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Breaker row' },
              ))
            }}>Breaker row</button>
          </div>
        </>
      ) : null}
      {ipcColumn !== null ? (
        <form className="eq-profile-dialog" role="dialog" aria-label="IPC parameter" onSubmit={(event) => {
          event.preventDefault()
          const column = ipcColumn
          guard(() => apply(
            commitIpcParameter(workbook, sheet.id, column, ipcDraft),
            { action: 'CELL_UPDATED', range: addressLabel(0, column), oldValue: null, newValue: ipcDraft.filter(Boolean).join(', ') || null },
          ))
          setIpcColumn(null)
        }}>
          <h2>IPC parameter</h2>
          {IPC_PARAMETER_LABELS.map((label, index) => (
            <label key={label}>
              {label}
              <input aria-label={label} value={ipcDraft[index] ?? ''} onChange={(event) => setIpcDraft((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} />
            </label>
          ))}
          <div className="eq-profile-dialog-actions">
            <button type="submit">OK</button>
            <button type="button" onClick={() => setIpcColumn(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {equipmentHold ? (
        <form className="eq-profile-dialog" role="dialog" aria-label="Equipment already used" onSubmit={(event) => { event.preventDefault(); setEquipmentHold('') }}>
          <h2>Add a new row</h2>
          <p>{equipmentHold}</p>
          <div className="eq-profile-dialog-actions">
            <button type="submit">OK</button>
          </div>
        </form>
      ) : null}
      {equipmentUse ? (
        <form className="eq-profile-dialog" role="dialog" aria-label="Equipment batch" onSubmit={(event) => event.preventDefault()}>
          <h2>Is this equipment used for this batch?</h2>
          <p>{sheet.cells[`${equipmentUse.row}:0`]}</p>
          <p>{sheet.cells[`0:${equipmentUse.column}`] || 'This batch'}</p>
          <div className="eq-profile-dialog-actions">
            <button type="button" onClick={() => {
              const target = equipmentUse
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => item.id === sheet.id ? markEquipmentBatch(item, target.row, target.column, true) : item) },
                { action: 'CELL_UPDATED', range: addressLabel(target.row, target.column), oldValue: sheet.cells[`${target.row}:${target.column}`] ?? null, newValue: sheet.cells[`${target.row}:0`] ?? '' },
              ))
              setEquipmentUse(null)
            }}>Yes</button>
            <button type="button" onClick={() => {
              const target = equipmentUse
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => item.id === sheet.id ? markEquipmentBatch(item, target.row, target.column, false) : item) },
                { action: 'CELL_UPDATED', range: addressLabel(target.row, target.column), oldValue: sheet.cells[`${target.row}:${target.column}`] ?? null, newValue: '' },
              ))
              setEquipmentUse(null)
            }}>No</button>
            <button type="button" onClick={() => setEquipmentUse(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {deleteAsk ? (
        <form className="eq-profile-dialog" role="dialog" aria-label="Delete reason" onSubmit={(event) => { event.preventDefault(); confirmDelete() }}>
          <h2>{deleteAsk.kind === 'row' ? 'Delete row' : 'Delete column'}</h2>
          <label>
            Reason
            <input aria-label="Delete reason" value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} required />
          </label>
          <p>This reason is kept in the audit trail. The history control can restore this sheet.</p>
          <div className="eq-profile-dialog-actions">
            <button type="submit">Delete</button>
            <button type="button" onClick={() => setDeleteAsk(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {historyOpen ? (
        <form className="eq-profile-dialog" role="dialog" aria-label="Sheet history" onSubmit={(event) => event.preventDefault()}>
          <h2>History</h2>
          {history.length ? (
            <ul className="equipment-choice-list">
              {history.map((entry) => (
                <li key={entry.id}>
                  <button type="button" onClick={() => {
                    const key = historyKey()
                    guard(() => apply(entry.workbook, { action: 'CELL_UPDATED', range: entry.label, oldValue: 'Deleted', newValue: 'Restored' }))
                    forgetSheetHistory(key, entry.id)
                    setHistory(listSheetHistory(key))
                    if (profileReport) {
                      appendCpvAudit({
                        action_type: 'restore',
                        product_id: profileReport.productCode,
                        module: profileReport.section,
                        record_type: 'spreadsheet',
                        record_id: key,
                        record_label: entry.label,
                        old_value: 'Deleted',
                        new_value: 'Restored',
                        reason: entry.reason,
                      })
                    }
                  }}>
                    Restore {entry.label} — {entry.reason}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p>No deleted rows or columns to restore.</p>}
          <div className="eq-profile-dialog-actions">
            <button type="button" onClick={() => setHistoryOpen(false)}>Close</button>
          </div>
        </form>
      ) : null}
      {equipmentPick ? (
        <EquipmentChoiceDialog
          currentLabel={sheet.cells[`${equipmentPick.row}:${equipmentPick.column}`] ?? ''}
          onCancel={() => setEquipmentPick(null)}
          onRegister={(list) => leaveForEquipment(list)}
          onEdit={(record, list) => leaveForEquipment(list, record)}
          onChoose={(label) => {
            const target = equipmentPick
            const current = sheet.cells[`${target.row}:0`]?.trim() ?? ''
            if (current && current.toLowerCase() !== label.trim().toLowerCase() && equipmentRowInUse(sheet, target.row)) {
              setEquipmentPick(null)
              setEquipmentHold('This equipment is already used by a batch. Add a new row for the alternate equipment.')
              return
            }
            guard(() => apply(
              { ...workbook, sheets: workbook.sheets.map((item) => item.id === sheet.id ? writeEquipmentName(item, target.row, label) : item) },
              { action: 'CELL_UPDATED', range: addressLabel(target.row, target.column), oldValue: sheet.cells[`${target.row}:${target.column}`] ?? null, newValue: label },
            ))
            setEquipmentPick(null)
          }}
        />
      ) : null}
      {packagingRow !== null ? (
        <ProfilePackagingDialog
          key={packagingRow}
          initial={readProfilePackaging(sheet, packagingRow) ?? undefined}
          suppliers={packagingSupplierChoices(profileReport?.productCode ?? '', sheet)}
          onCancel={() => setPackagingRow(null)}
          onRemoveSupplier={(name) => {
            try {
              const next = removeProfileSupplier(sheet, name)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: name.trim(), oldValue: name.trim(), newValue: null },
              ))
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The supplier could not be removed.')
            }
          }}
          onSave={(entry) => {
            try {
              const next = writeProfilePackaging(sheet, packagingRow, entry)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: entry.name.trim().toUpperCase(), oldValue: null, newValue: entry.name.trim().toUpperCase() },
              ))
              if (!readOnly) setPackagingRow(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The packaging material could not be added.')
            }
          }}
        />
      ) : null}
      {equipmentLayout && /^sheet\d+$/i.test(sheet.name) && !equipmentPromptDismissed.includes(sheet.id) ? (
        <EquipmentIdentifyDialog
          onSave={(step) => {
            const batches = equipmentSourceBatches(profileReport?.productCode ?? '')
            guard(() => apply(applyEquipmentProcess(workbook, sheet.id, step, batches), { action: 'SHEET_RENAMED', range: step, oldValue: sheet.name, newValue: step }))
          }}
          onCancel={() => {
            const others = workbook.sheets.filter((item) => item.id !== sheet.id && !item.hidden)
            if (!others.length) {
              setEquipmentPromptDismissed((current) => current.includes(sheet.id) ? current : [...current, sheet.id])
              return
            }
            guard(() => apply(deleteSheet(workbook, sheet.id), { action: 'SHEET_DELETED', range: sheet.name, oldValue: sheet.name, newValue: null }))
          }}
        />
      ) : null}
      {parameterColumn !== null ? (
        <AnalyticalParameterDialog
          key={parameterColumn}
          initial={{
            parameter: sheet.cells[`0:${parameterColumn}`] ?? '',
            specification: sheet.cells[`1:${parameterColumn}`] ?? '',
            unit: sheet.cells[`2:${parameterColumn}`] ?? '',
            kind: sheet.snippets?.[`analytical-kind:${parameterColumn}`] === 'quantitative' ? 'quantitative' : 'qualitative',
            usl: sheet.snippets?.[`analytical-usl:${parameterColumn}`] ?? '',
            lsl: sheet.snippets?.[`analytical-lsl:${parameterColumn}`] ?? '',
          }}
          onCancel={() => setParameterColumn(null)}
          onSave={(values) => {
            try {
              const column = parameterColumn
              const next = writeAnalyticalParameter(sheet, column, values)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: values.parameter.trim() || '[Parameter]', oldValue: null, newValue: values.parameter.trim() || '[Parameter]' },
              ))
              if (!readOnly) setParameterColumn(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The parameter could not be saved.')
            }
          }}
        />
      ) : null}
      {timepointOpen ? (
        <form
          className="eq-profile-dialog eq-batch-dialog"
          role="dialog"
          aria-label="Add timepoint"
          onSubmit={(event) => {
            event.preventDefault()
            let saved = false
            guard(() => {
              apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? addStabilityTimepoint(item, Number(timepointMonths)) : item)) },
                { action: 'CELL_UPDATED', range: null, oldValue: null, newValue: 'Timepoint' },
              )
              saved = true
            })
            if (saved) setTimepointOpen(false)
          }}
          onKeyDown={(event) => { if (event.key === 'Escape') setTimepointOpen(false) }}
        >
          <label>
            Months
            <input aria-label="Months" inputMode="numeric" required value={timepointMonths} onChange={(event) => setTimepointMonths(event.target.value)} />
          </label>
          <p>Type the number of months for this test point. Initial is already on the sheet.</p>
          <button type="submit">Add</button>
          <button type="button" onClick={() => setTimepointOpen(false)}>Cancel</button>
        </form>
      ) : null}
      {stabilityStudy !== null ? (
        <StabilityStudyDialog
          key={stabilityStudy === 'new' ? 'new' : stabilityStudy}
          initial={stabilityStudy === 'new' ? emptyStabilityStudy() : readStabilityStudy(sheet, stabilityStudy) ?? emptyStabilityStudy()}
          onCancel={() => setStabilityStudy(null)}
          onSave={(study) => {
            const column = stabilityStudy === 'new' ? null : stabilityStudy
            let saved = false
            guard(() => {
              apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? commitStabilityStudy(item, column, study) : item)) },
                { action: 'CELL_UPDATED', range: study.poControlNo.trim(), oldValue: null, newValue: study.poControlNo.trim() },
              )
              saved = true
            })
            if (saved) setStabilityStudy(null)
          }}
        />
      ) : null}
      {stabilityParameterTarget ? (
        <StabilityParameterDialog
          key={stabilityParameterTarget}
          initial={stabilityParameterTarget === 'new' ? { parameter: '', unit: '', usl: '', lsl: '' } : {
            parameter: workbook.sheets.find((item) => item.id === stabilityParameterTarget)?.snippets?.['stability-parameter'] ?? '',
            unit: workbook.sheets.find((item) => item.id === stabilityParameterTarget)?.snippets?.['stability-unit'] ?? '',
            usl: workbook.sheets.find((item) => item.id === stabilityParameterTarget)?.snippets?.['stability-usl'] ?? '',
            lsl: workbook.sheets.find((item) => item.id === stabilityParameterTarget)?.snippets?.['stability-lsl'] ?? '',
          }}
          onCancel={() => setStabilityParameterTarget(null)}
          onSave={(parameter, unit, usl, lsl) => {
            const target = stabilityParameterTarget
            let saved = false
            guard(() => {
              const next = target === 'new'
                ? addStabilityParameterSheet(workbook, parameter, unit, { usl, lsl })
                : setStabilityParameter(workbook, target, parameter, unit, { usl, lsl })
              apply(next, { action: target === 'new' ? 'SHEET_CREATED' : 'SHEET_RENAMED', range: stabilityParameterText(parameter, unit), oldValue: null, newValue: stabilityParameterText(parameter, unit) })
              saved = true
            })
            if (saved) setStabilityParameterTarget(null)
          }}
        />
      ) : null}
      {templateOpen && profileReport ? (
        <ProfileTemplateDialog
          key={profileReport.section}
          title={profileReport.section === 'holding-time' ? 'Holding-time template' : profileReport.section === 'deviation-report' ? 'Deviation Report template' : profileReport.section === 'product-complaints' ? 'Product Complaints template' : `${customProfileMenu(profileReport.productCode, profileReport.section)?.label ?? 'Menu'} template`}
          initial={loadProfileTemplate(profileReport.productCode, profileReport.section) ?? defaultProfileTemplate(profileReport.section)}
          batches={equipmentSourceBatches(profileReport.productCode)}
          onClose={() => setTemplateOpen(false)}
          onApply={(template) => {
            const batches = equipmentSourceBatches(profileReport.productCode)
            if (!batches.length) {
              saveProfileTemplate(profileReport.productCode, profileReport.section, template)
              onError('Add the batches on Raw Material first.')
              return
            }
            const committed = commitProfileTemplate(sheet, batches, template)
            saveProfileTemplate(profileReport.productCode, profileReport.section, committed.template)
            guard(() => apply(
              { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? committed.sheet : item)) },
              { action: 'CELL_UPDATED', range: profileReport.section, oldValue: null, newValue: 'Template applied' },
            ))
            setTemplateOpen(false)
          }}
        />
      ) : null}
      {batchOpen ? (
        <ProfileBatchDialog
          key={batchInitial?.uniqueBatchNo || (batchTarget ?? 'next')}
          initial={batchInitial ?? undefined}
          onCancel={() => setBatchOpen(false)}
          onSave={(entry) => {
            try {
              const productCode = profileReport?.productCode ?? ''
              const previous = batchInitial?.uniqueBatchNo ?? ''
              const saved = analyticalLayout ? withoutInheritedAnalyticalDefaults(sheet, entry) : entry
              if (packagingLayout || equipmentLayout || ipcLayout || analyticalLayout) saveRawProfileBatch(productCode, saved, previous)
              const next = packagingLayout
                ? refreshPackagingWorkbook(workbook, productCode)
                : equipmentLayout
                  ? refreshEquipmentWorkbook(workbook, productCode)
                  : ipcLayout
                    ? refreshIpcWorkbook(workbook, productCode)
                    : analyticalLayout
                      ? refreshAnalyticalWorkbook(workbook, productCode)
                      : commitProfileBatch(workbook, saved, batchTarget, previous)
              guard(() => apply(
                next,
                { action: 'CELL_UPDATED', range: entry.uniqueBatchNo.trim(), oldValue: null, newValue: entry.uniqueBatchNo.trim() },
              ))
              if (!readOnly) setBatchOpen(false)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The batch could not be added.')
            }
          }}
        />
      ) : null}
      {controlTarget ? (
        <ProfileControlDialog
          key={`${controlTarget.row}:${controlTarget.column}`}
          initial={(sheet.cells[`${controlTarget.row}:${controlTarget.column}`] ?? '').split('\n').filter((item) => item.trim())}
          onCancel={() => setControlTarget(null)}
          onSave={(controlNos) => {
            try {
              const next = packagingLayout
                ? writePackagingControlNos(sheet, controlTarget.row, controlNos, controlTarget.column)
                : writeProfileControlNos(sheet, controlTarget.row, controlNos, controlTarget.column)
              const shown = controlNos.map((item) => item.trim()).filter(Boolean).join('\n')
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: `${columnLabel(controlTarget.column)}${controlTarget.row + 1}`, oldValue: sheet.cells[`${controlTarget.row}:${controlTarget.column}`] ?? null, newValue: shown },
              ))
              if (!readOnly) setControlTarget(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The control numbers could not be saved.')
            }
          }}
        />
      ) : null}
      {itemTarget ? (
        <ProfileItemDialog
          key={`${itemTarget.row}:${itemTarget.column}`}
          itemCode={sheet.cells[`${itemTarget.row}:${itemTarget.column}`] ?? ''}
          notApplicable={profileItemNotApplicable(sheet, itemTarget.row, itemTarget.column)}
          onCancel={() => setItemTarget(null)}
          onNotApplicable={() => {
            try {
              const next = packagingLayout
                ? markPackagingItemNotApplicable(sheet, itemTarget.row, itemTarget.column)
                : markProfileItemNotApplicable(sheet, itemTarget.row, itemTarget.column)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: `${columnLabel(itemTarget.column)}${itemTarget.row + 1}`, oldValue: sheet.cells[`${itemTarget.row}:${itemTarget.column}`] ?? null, newValue: null },
              ))
              if (!readOnly) setItemTarget(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The item code could not be updated.')
            }
          }}
          onRestore={() => {
            try {
              const next = packagingLayout
                ? restorePackagingItem(sheet, itemTarget.row, itemTarget.column)
                : restoreProfileItemCode(sheet, itemTarget.row, itemTarget.column)
              const shown = next.cells[`${itemTarget.row}:${itemTarget.column}`] ?? ''
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: `${columnLabel(itemTarget.column)}${itemTarget.row + 1}`, oldValue: null, newValue: shown || null },
              ))
              if (!readOnly) setItemTarget(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The item code could not be updated.')
            }
          }}
        />
      ) : null}
      {strategyTarget ? (
        <ControlStrategyDialog
          key={`${strategyTarget.row}:${strategyTarget.section}`}
          productCode={profileReport?.productCode ?? ''}
          section={strategyTarget.section}
          initial={readControlStrategy(sheet, strategyTarget.row)}
          step={String(sheet.cells[`${strategyTarget.row}:0`] ?? '')}
          procedure={String(sheet.cells[`${strategyTarget.row}:1`] ?? '')}
          onCancel={() => setStrategyTarget(null)}
          onSave={(link) => {
            const target = strategyTarget
            try {
              const next = writeControlStrategy(sheet, target.row, link, target.section)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: target.section, oldValue: null, newValue: target.section },
              ))
              if (!readOnly) setStrategyTarget(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The control strategy entry could not be saved.')
            }
          }}
        />
      ) : null}
      {materialOpen ? (
        <ProfileMaterialDialog
          key={materialMode}
          suppliers={profileSuppliers(sheet)}
          initial={materialMode === 'header' ? readProfileHeader(sheet) ?? undefined : undefined}
          onCancel={() => setMaterialOpen(false)}
          onRemoveSupplier={(name) => {
            try {
              const next = removeProfileSupplier(sheet, name)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: name.trim(), oldValue: name.trim(), newValue: null },
              ))
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The supplier could not be removed.')
            }
          }}
          onSave={(entry) => {
            try {
              const next = materialMode === 'header' ? writeProfileHeader(sheet, entry) : addProfileMaterial(sheet, entry)
              guard(() => apply(
                { ...workbook, sheets: workbook.sheets.map((item) => (item.id === sheet.id ? next : item)) },
                { action: 'CELL_UPDATED', range: entry.description.trim().toUpperCase(), oldValue: null, newValue: entry.description.trim().toUpperCase() },
              ))
              if (!readOnly) setMaterialOpen(false)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The material could not be added.')
            }
          }}
        />
      ) : null}
      <Modal
        title="Sheet stage"
        open={analyticalLayout && stageTarget !== null}
        okText="Use this stage"
        okButtonProps={{ disabled: stageChoice === 'Other' && !stageOther.trim() }}
        onCancel={() => setStageTarget(null)}
        onOk={() => {
          if (!stageTarget) return
          const stage = stageChoice === 'Other' ? stageOther : stageChoice
          const control = stageChoice === 'Afterfill' || (stageChoice === 'Other' && stageControl === 'po') ? 'po' : 'mo'
          try {
            const named = nameAnalyticalStage(workbook, stageTarget, stage, control)
            const next = refreshAnalyticalWorkbook(named, profileReport?.productCode ?? '')
            guard(() => apply(next, { action: 'SHEET_RENAMED', range: stage.trim(), oldValue: workbook.sheets.find((item) => item.id === stageTarget)?.name ?? null, newValue: stage.trim() }))
            setStageTarget(null)
          } catch (err) {
            onError(err instanceof Error ? err.message : 'The sheet stage could not be saved.')
          }
        }}
      >
        <fieldset className="m-0 grid gap-2 border-0 p-0">
          <legend className="mb-2 text-sm text-slate-700">Choose the stage for this sheet.</legend>
          {ANALYTICAL_STAGES.map((choice) => (
            <label key={choice} className="flex items-center gap-2 text-sm">
              <input type="radio" name="analytical-stage" checked={stageChoice === choice} onChange={() => setStageChoice(choice)} />
              {choice}
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="analytical-stage" checked={stageChoice === 'Other'} onChange={() => setStageChoice('Other')} />
            Other
          </label>
          {stageChoice === 'Other' ? (
            <>
              <input
                className="rounded border border-slate-300 px-2 py-1 text-sm"
                aria-label="Other stage"
                value={stageOther}
                placeholder="Specify the stage"
                onChange={(event) => setStageOther(event.target.value)}
              />
              <p className="m-0 mt-1 text-sm text-slate-700">Which control number should this sheet show?</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="analytical-control" checked={stageControl === 'mo'} onChange={() => setStageControl('mo')} />
                MO Control No.
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="analytical-control" checked={stageControl === 'po'} onChange={() => setStageControl('po')} />
                PO Control No.
              </label>
            </>
          ) : null}
        </fieldset>
      </Modal>
      {processSheetId ? (
        <Modal
          title="Sheet process"
          open
          okText="Save"
          onCancel={() => setProcessSheetId(null)}
          onOk={() => {
            const name = processChoice === 'OTHER' ? processOther.trim() : processChoice
            if (!name) {
              onError('Enter a name for Other.')
              return
            }
            try {
              const next = renameSheet(workbook, processSheetId, name)
              guard(() => apply(next, { action: 'SHEET_RENAMED', range: name, oldValue: workbook.sheets.find((item) => item.id === processSheetId)?.name ?? null, newValue: name }))
              setProcessSheetId(null)
            } catch (err) {
              onError(err instanceof Error ? err.message : 'The sheet name could not be saved.')
            }
          }}
        >
          <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className="mb-2 text-sm text-slate-700">Choose the process for this sheet.</legend>
            {PROFILE_PROCESS_STAGES.map((choice) => (
              <label key={choice} className="flex items-center gap-2 text-sm">
                <input type="radio" name="profile-process" checked={processChoice === choice} onChange={() => setProcessChoice(choice)} />
                {choice}
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="profile-process" checked={processChoice === 'OTHER'} onChange={() => setProcessChoice('OTHER')} />
              OTHER
            </label>
            {processChoice === 'OTHER' ? (
              <label className="grid gap-1 text-sm">
                <LabelHint label="Other name" hint="Enter the name for this sheet." />
                <input aria-label="Other process" value={processOther} required onChange={(event) => setProcessOther(event.target.value)} />
              </label>
            ) : null}
          </fieldset>
        </Modal>
      ) : null}
      {analyticalLayout ? (
        <AnalyticalTrendPanel sheet={sheet} open={ipcPanelOpen} onToggle={() => setIpcPanelOpen((open) => !open)} onChart={setChartDraft} />
      ) : null}
      {stabilityLayout ? (
        <StabilityTrendPanel sheet={sheet} open={ipcPanelOpen} onToggle={() => setIpcPanelOpen((open) => !open)} onChart={setChartDraft} />
      ) : null}
      {ipcLayout && sheet.snippets?.['ipc-run-column'] ? (
        <aside className={`eq-ipc-panel${ipcPanelOpen ? '' : ' is-collapsed'}`} aria-label="Run chart">
          <button
            type="button"
            className="eq-ipc-panel-toggle"
            aria-expanded={ipcPanelOpen}
            aria-label={ipcPanelOpen ? 'Collapse run chart' : 'Expand run chart'}
            onClick={() => setIpcPanelOpen((open) => !open)}
          >
            {ipcPanelOpen ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
          </button>
          {ipcPanelOpen ? (
            <IpcLineChart
              source={sheet}
              column={Number(sheet.snippets['ipc-run-column'])}
              usl={Number(sheet.snippets['ipc-run-usl'])}
              lsl={Number(sheet.snippets['ipc-run-lsl'])}
              onGenerate={(chart) => setChartDraft(batchChartDraft(sheet, chart, 0, 5, Number(sheet.snippets?.['ipc-run-usl']), Number(sheet.snippets?.['ipc-run-lsl'])))}
            />
          ) : null}
        </aside>
      ) : null}
    </div>
  )
}

function LabelHint({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="eq-field-label">
      {label}
      <Tooltip title={hint}>
        <button type="button" className="eq-field-info" aria-label={`Help for ${label}`}>
          <CircleHelp size={14} aria-hidden />
        </button>
      </Tooltip>
    </span>
  )
}

function EquipmentIdentifyDialog({ onSave, onCancel }: { onSave: (name: string) => void; onCancel: () => void }) {
  const [form, setForm] = useState<(typeof EQUIPMENT_PROCESS_FORMS)[number]['form'] | ''>('')
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  const steps = EQUIPMENT_PROCESS_FORMS.find((item) => item.form === form)?.steps ?? []
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!form || !step) {
      setError('Choose the product type and the process for this sheet.')
      return
    }
    onSave(step)
  }
  return (
    <>
      <div className="eq-profile-backdrop" />
      <form className="eq-profile-dialog" role="dialog" aria-label="Identify sheet" onSubmit={submit}>
        <h2>Identify this sheet</h2>
        <label>
          Product type
          <select aria-label="Product type" value={form} required onChange={(event) => { setForm(event.target.value as typeof form); setStep('') }}>
            <option value="">Select</option>
            {EQUIPMENT_PROCESS_FORMS.map((item) => <option key={item.form} value={item.form}>{item.form}</option>)}
          </select>
        </label>
        <label>
          Process
          <select aria-label="Process" value={step} required disabled={!form} onChange={(event) => setStep(event.target.value)}>
            <option value="">Select</option>
            {steps.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {error ? <p className="eq-banner">{error}</p> : null}
        <div className="eq-profile-dialog-actions">
          <button type="submit">Continue</button>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </>
  )
}

function blankPo(): ProfilePoEntry {
  return {
    poControlNo: '',
    productCode: '',
    sku: '',
    packSize: '',
    bomVersion: '',
    poNumber: '',
    manufacturingDate: '',
    expiryDate: '',
    quantityRequired: '',
    dateCommenced: '',
    dateFinished: '',
    specsDate: '',
    revisionNo: '',
    tdReference: '',
    productDescription: '',
    actualYield: '',
    yieldRequirement: '',
    revisionReason: '',
    referenceProcedure: '',
  }
}

function packSku(line: ProfilePoEntry): string {
  return (line.packSize || line.sku).trim()
}

function initialOrders(initial?: ProfileBatchEntry): ProfilePoEntry[] {
  const lines = initial?.orders?.length
    ? initial.orders.map((line) => ({ ...blankPo(), ...line }))
    : initial && (initial.poControlNo || initial.productCode || initial.sku)
      ? [{ ...blankPo(), poControlNo: initial.poControlNo, productCode: initial.productCode, sku: initial.sku }]
      : [blankPo()]
  return lines.map((line, index) => {
    const pack = packSku(line)
    return {
      ...line,
      packSize: pack,
      sku: pack,
      referenceProcedure: line.referenceProcedure || (index === 0 ? initial?.referenceProcedure ?? '' : ''),
    }
  })
}

function blankMo(): ProfileMoEntry {
  return {
    moControlNo: '',
    batchSize: '',
    moReference: '',
    masterRef: '',
    revisionNo: '',
    revisionReason: '',
    dateStarted: '',
    dateFinished: '',
  }
}

function initialManufacturingOrders(initial?: ProfileBatchEntry): ProfileMoEntry[] {
  if (initial?.manufacturingOrders?.length) return initial.manufacturingOrders.map((line) => ({ ...blankMo(), ...line }))
  if (initial && (initial.moControlNo || initial.batchSize || initial.moReference || initial.masterRef || initial.revisionNo || initial.revisionReason || initial.dateStarted || initial.dateFinished)) {
    return [{
      moControlNo: initial.moControlNo,
      batchSize: initial.batchSize ?? '',
      moReference: initial.moReference ?? '',
      masterRef: initial.masterRef ?? '',
      revisionNo: initial.revisionNo ?? '',
      revisionReason: initial.revisionReason ?? '',
      dateStarted: initial.dateStarted ?? '',
      dateFinished: initial.dateFinished ?? '',
    }]
  }
  return [blankMo()]
}

function shownMonth(value: string): string {
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})$/.exec(trimmed)
  if (!match) return trimmed
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)))
}

function withoutInheritedAnalyticalDefaults(sheet: EquipmentSheet, entry: ProfileBatchEntry): ProfileBatchEntry {
  const rows = Object.entries(sheet.cells).flatMap(([key, value]) => {
    const [row, column] = key.split(':').map(Number)
    return column === 1 && row >= 3 && String(value ?? '').trim() ? [row] : []
  }).sort((left, right) => left - right)
  const first = rows[0]
  if (first == null) return entry
  if (String(sheet.cells[`${first}:1`] ?? '').trim().toLowerCase() === entry.uniqueBatchNo.trim().toLowerCase()) return entry
  const same = (column: number, value: string) => {
    const shown = String(sheet.cells[`${first}:${column}`] ?? '').trim()
    return Boolean(shown) && value.trim() === shown
  }
  return {
    ...entry,
    referenceProcedure: same(2, entry.referenceProcedure ?? '') ? '' : entry.referenceProcedure,
    batchSize: same(3, entry.batchSize ?? '') ? '' : entry.batchSize,
    mfgDate: same(4, shownMonth(entry.mfgDate)) ? '' : entry.mfgDate,
  }
}

function monthInputValue(value: string): string {
  const trimmed = value.trim()
  if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed
  const named = /^(?:\d{1,2}\s+)?([A-Za-z]{3,})\s+(\d{4})$/.exec(trimmed)
  if (!named) return ''
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const index = months.findIndex((item) => named[1].toLowerCase().startsWith(item))
  return index < 0 ? '' : `${named[2]}-${String(index + 1).padStart(2, '0')}`
}

function DialogHelp({ label, text }: { label: string; text: string }) {
  return (
    <Tooltip title={text}>
      <button type="button" className="eq-help" aria-label={label}>
        <CircleHelp size={16} aria-hidden />
      </button>
    </Tooltip>
  )
}

const STABILITY_LONG_TEXT = new Set(['primaryPackage', 'secondaryPackage', 'referenceProcedure', 'purpose'])
const STABILITY_MONTH_FIELDS = new Set(['dateManufactured', 'expiryDate'])
const STABILITY_PRODUCT_FIELDS = {
  genericName: 'generic_name',
  brandName: 'product_name',
  dosageStrength: 'strength',
  dosageForm: 'dosage_form',
} as const

function stabilityFieldLabel(key: string, label: string): string {
  if (key === 'dateManufactured') return 'Date Manufactured (MMM YYYY)'
  if (key === 'expiryDate') return 'Expiry Date (MMM YYYY)'
  if (key === 'datePutOnStability') return 'Date Put on Stability (DD MMM YYYY)'
  return label
}

function StabilityStudyDialog({ initial, onCancel, onSave }: { initial: StabilityStudy; onCancel: () => void; onSave: (study: StabilityStudy) => void }) {
  const [study, setStudy] = useState(initial)
  const [error, setError] = useState('')
  const [clients, setClients] = useState<string[]>([])
  const [products, setProducts] = useState<CpvProduct[]>([])
  useEffect(() => {
    reloadCpvStoreFromSession()
    setClients(listApqrClientNames())
    void listCpvProducts().then(setProducts)
  }, [])
  function chooseProduct(key: keyof typeof STABILITY_PRODUCT_FIELDS, value: string) {
    const field = STABILITY_PRODUCT_FIELDS[key]
    const matches = products.filter((product) => String(product[field] ?? '') === value)
    const next = { ...study, [key]: value }
    if (matches.length === 1) {
      const product = matches[0]
      next.genericName = product.generic_name ?? ''
      next.brandName = product.product_name
      next.dosageStrength = product.strength ?? ''
      next.dosageForm = product.dosage_form
    }
    setStudy(next)
  }
  function options(key: keyof typeof STABILITY_PRODUCT_FIELDS): string[] {
    const field = STABILITY_PRODUCT_FIELDS[key]
    const values = products.map((product) => String(product[field] ?? '').trim()).filter(Boolean)
    const current = study[key].trim()
    return [...new Set(current ? [current, ...values] : values)]
  }
  return (
    <form
      className="eq-profile-dialog eq-batch-dialog eq-batch-entry"
      role="dialog"
      aria-label="Stability study"
      onSubmit={(event) => {
        event.preventDefault()
        if (!study.poControlNo.trim()) {
          setError('Enter the PO Control No.')
          return
        }
        onSave(study)
      }}
      onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}
    >
      <div className="eq-batch-freeze">
        <div className="eq-batch-freeze-bar">
          <header className="flex flex-col gap-1">
            <h2>Stability study</h2>
            <p className="m-0 text-sm text-slate-500">The column shows the PO Control No. The other details stay with this column and remain editable.</p>
          </header>
          <div className="eq-profile-dialog-actions">
            <button type="button" className="eq-batch-cancel" onClick={onCancel}>Cancel</button>
            <button type="submit" className="eq-batch-save">Save</button>
          </div>
        </div>
        {error ? <p className="eq-banner">{error}</p> : null}
      </div>
      <div className="eq-batch-pane">
      {STABILITY_STUDY_FIELDS.map(([key, label]) => {
        const shown = stabilityFieldLabel(key, label)
        if (key === 'client') {
          const clientOptions = [...new Set(study.client.trim() ? [study.client.trim(), ...clients] : clients)]
          return (
            <label key={key}>
              {shown}
              <select aria-label={shown} value={study.client} onChange={(event) => setStudy({ ...study, client: event.target.value })}>
                <option value="">Select a client</option>
                {clientOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )
        }
        if (key in STABILITY_PRODUCT_FIELDS) {
          const productKey = key as keyof typeof STABILITY_PRODUCT_FIELDS
          return (
            <label key={key}>
              {shown}
              <select aria-label={shown} value={study[key]} onChange={(event) => chooseProduct(productKey, event.target.value)}>
                <option value="">Select a product</option>
                {options(productKey).map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )
        }
        if (STABILITY_MONTH_FIELDS.has(key)) {
          return (
            <label key={key}>
              {shown}
              <input aria-label={shown} type="month" value={monthInputValue(study[key])} onChange={(event) => setStudy({ ...study, [key]: event.target.value })} />
            </label>
          )
        }
        if (key === 'datePutOnStability') {
          return (
            <label key={key}>
              {shown}
              <input aria-label={shown} type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(study[key]) ? study[key] : ''} onChange={(event) => setStudy({ ...study, datePutOnStability: event.target.value })} />
            </label>
          )
        }
        if (STABILITY_LONG_TEXT.has(key)) {
          return (
            <label key={key}>
              {shown}
              <textarea aria-label={shown} value={study[key]} onChange={(event) => setStudy({ ...study, [key]: event.target.value })} />
            </label>
          )
        }
        return (
          <label key={key}>
            {shown}
            <input aria-label={shown} required={key === 'poControlNo'} value={study[key]} onChange={(event) => setStudy({ ...study, [key]: event.target.value })} />
          </label>
        )
      })}
      </div>
    </form>
  )
}

function StabilityParameterDialog({ initial, onCancel, onSave }: { initial: { parameter: string; unit: string; usl: string; lsl: string }; onCancel: () => void; onSave: (parameter: string, unit: string, usl: string, lsl: string) => void }) {
  const [parameter, setParameter] = useState(initial.parameter)
  const [unit, setUnit] = useState(initial.unit)
  const [usl, setUsl] = useState(initial.usl)
  const [lsl, setLsl] = useState(initial.lsl)
  const [error, setError] = useState('')
  return (
    <form
      className="eq-profile-dialog eq-batch-dialog"
      role="dialog"
      aria-label="Parameter"
      onSubmit={(event) => {
        event.preventDefault()
        if (!parameter.trim() || !unit.trim()) {
          setError('Enter the parameter and its unit.')
          return
        }
        if (!usl.trim() || !lsl.trim() || !Number.isFinite(Number(usl)) || !Number.isFinite(Number(lsl)) || Number(usl) <= Number(lsl)) {
          setError('Enter a USL above the LSL.')
          return
        }
        onSave(parameter, unit, usl, lsl)
      }}
      onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}
    >
      <header className="flex items-center justify-between gap-3">
        <h2>Parameter</h2>
        <DialogHelp label="About this parameter" text="Quantitative parameters only. The sheet shows the parameter and its unit, such as MOISTURE CONTENT (%)." />
      </header>
      <label>
        Parameter
        <input aria-label="Parameter" required value={parameter} onChange={(event) => setParameter(event.target.value)} />
      </label>
      <label>
        Unit of measurement
        <input aria-label="Unit of measurement" required value={unit} onChange={(event) => setUnit(event.target.value)} />
      </label>
      <label>
        USL
        <input aria-label="USL" inputMode="decimal" required value={usl} onChange={(event) => setUsl(event.target.value)} />
      </label>
      <label>
        LSL
        <input aria-label="LSL" inputMode="decimal" required value={lsl} onChange={(event) => setLsl(event.target.value)} />
      </label>
      {error ? <p className="eq-banner">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="button" className="eq-batch-cancel" onClick={onCancel}>Cancel</button>
        <button type="submit" className="eq-batch-save">Save</button>
      </div>
    </form>
  )
}

const STABILITY_PLOT = { width: 480, height: 250, left: 46, right: 16, top: 16, bottom: 36 }
const STABILITY_COLORS = ['#1a73e8', '#188038', '#e37400', '#9334e6', '#c5221f', '#007b83']

function stabilityX(month: number, min: number, max: number): number {
  const plotWidth = STABILITY_PLOT.width - STABILITY_PLOT.left - STABILITY_PLOT.right
  if (max <= min) return STABILITY_PLOT.left + plotWidth / 2
  return STABILITY_PLOT.left + ((month - min) / (max - min)) * plotWidth
}

function stabilityY(value: number, yMin: number, yMax: number): number {
  const plotHeight = STABILITY_PLOT.height - STABILITY_PLOT.top - STABILITY_PLOT.bottom
  const span = yMax - yMin || 1
  return STABILITY_PLOT.top + (1 - (value - yMin) / span) * plotHeight
}

function StabilityPlotFrame({ label, yMin, yMax, yTicks, xMin, xMax, children }: { label: string; yMin: number; yMax: number; yTicks: number[]; xMin: number; xMax: number; children: ReactNode }) {
  const { width, height, left, right, top, bottom } = STABILITY_PLOT
  const plotWidth = width - left - right
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-2 py-3">
      <svg className="h-auto w-full" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
        {yTicks.map((tick) => <line key={tick} x1={left} y1={stabilityY(tick, yMin, yMax)} x2={width - right} y2={stabilityY(tick, yMin, yMax)} stroke="#e6ebf0" />)}
        <line x1={left} y1={top} x2={left} y2={height - bottom} stroke="#1d2430" />
        <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} stroke="#1d2430" />
        {yTicks.map((tick) => <text key={`y-${tick}`} x={left - 8} y={stabilityY(tick, yMin, yMax) + 3} textAnchor="end" fontSize="11" fill="#3c4450">{chartNumber(tick)}</text>)}
        <line x1={left} y1={height - bottom} x2={left + plotWidth} y2={height - bottom} stroke="none" />
        {stabilityTimeTicks(xMin, xMax).map((month) => <text key={`x-${month}`} x={stabilityX(month, xMin, xMax)} y={height - 14} textAnchor="middle" fontSize="11" fill="#3c4450">{chartNumber(month)}</text>)}
        {children}
      </svg>
    </div>
  )
}

function StabilityObservedChart({ trend, onGenerate }: { trend: StabilityTrend; onGenerate?: () => void }) {
  const values = trend.series.flatMap((item) => item.points.map((point) => point.value))
  const sole = trend.series.length === 1 ? trend.series[0] : null
  const samples = [...values, trend.median, sole?.ucl, sole?.lcl, trend.usl, trend.lsl].filter((value): value is number => value != null && Number.isFinite(value))
  const axis = stabilityScale(samples)
  const months = trend.series.flatMap((item) => item.points.map((point) => point.months))
  const xMin = Math.min(...months, 0)
  const xMax = Math.max(...months, 0)
  const guides = [
    ...(trend.usl != null ? [{ name: 'USL', value: trend.usl, color: '#c5221f' }] : []),
    ...(trend.lsl != null ? [{ name: 'LSL', value: trend.lsl, color: '#c5221f' }] : []),
    { name: 'Median', value: trend.median, color: '#5f6368' },
    ...(sole ? [{ name: 'UCL', value: sole.ucl, color: '#e37400' }, { name: 'LCL', value: sole.lcl, color: '#e37400' }] : []),
  ]
  return (
    <div className="eq-ipc-chart flex flex-col gap-4 px-4 pb-2">
      <div className="flex items-start gap-2 pr-8">
        <LineChart size={18} aria-hidden className="text-sky-700" />
        <div className="min-w-0">
          <h2 className="m-0 text-base font-semibold leading-5 tracking-tight text-slate-900">{trend.title}</h2>
          {trend.usl != null && trend.lsl != null ? <p className="m-0 mt-0.5 text-xs leading-4 text-slate-600">{trend.lsl} - {trend.usl}{trend.unit ? ` ${trend.unit}` : ''}</p> : null}
          {onGenerate ? <button type="button" className="eq-holding-apply" onClick={onGenerate}>Generate Report</button> : null}
        </div>
      </div>
      {trend.series.length ? (
        <>
          <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {guides.map((guide) => (
              <div key={guide.name} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: guide.color }}>{guide.name}</dt>
                <dd className="m-0 text-sm font-semibold tabular-nums text-slate-900">{chartNumber(guide.value)}</dd>
              </div>
            ))}
          </dl>
          <StabilityPlotFrame label={`Stability results for ${trend.title}`} yMin={axis.yMin} yMax={axis.yMax} yTicks={axis.ticks} xMin={xMin} xMax={xMax}>
            {sole ? <rect x={STABILITY_PLOT.left} y={stabilityY(Math.max(sole.ucl, sole.lcl), axis.yMin, axis.yMax)} width={STABILITY_PLOT.width - STABILITY_PLOT.left - STABILITY_PLOT.right} height={Math.abs(stabilityY(sole.lcl, axis.yMin, axis.yMax) - stabilityY(sole.ucl, axis.yMin, axis.yMax))} fill="#e37400" fillOpacity="0.1" /> : null}
            {guides.filter((guide) => guide.name !== 'UCL' && guide.name !== 'LCL').map((guide) => (
              <line key={guide.name} x1={STABILITY_PLOT.left} y1={stabilityY(guide.value, axis.yMin, axis.yMax)} x2={STABILITY_PLOT.width - STABILITY_PLOT.right} y2={stabilityY(guide.value, axis.yMin, axis.yMax)} stroke={guide.color} strokeWidth={guide.name === 'Median' ? 1 : 1.5} strokeDasharray={guide.name === 'Median' ? '2 3' : undefined} />
            ))}
            {trend.series.map((item, index) => {
              const color = STABILITY_COLORS[index % STABILITY_COLORS.length]
              const ordered = item.points.slice().sort((left, right) => left.months - right.months)
              return (
                <g key={item.column}>
                  <path d={ordered.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${stabilityX(point.months, xMin, xMax)} ${stabilityY(point.value, axis.yMin, axis.yMax)}`).join(' ')} fill="none" stroke={color} strokeWidth="2" />
                  {ordered.map((point) => <circle key={`${item.column}-${point.months}`} cx={stabilityX(point.months, xMin, xMax)} cy={stabilityY(point.value, axis.yMin, axis.yMax)} r="3.5" fill="#fff" stroke={color} strokeWidth="2" />)}
                </g>
              )
            })}
          </StabilityPlotFrame>
        </>
      ) : <p className="m-0 rounded-md border border-dashed border-slate-300 bg-white px-3 py-4 text-sm text-slate-600">Enter numeric results to plot this line graph.</p>}
    </div>
  )
}

function StabilityForecastChart({ trend, forecast, points }: { trend: StabilityTrend; forecast: StabilityForecast; points: StabilityPoint[] }) {
  const horizon = forecast.horizon
  const curve = forecast.curve
  const samples = [
    ...points.map((point) => point.value),
    ...curve.flatMap((point) => forecast.interval === 'mean' ? [point.mean, point.lower, point.upper] : [point.mean]),
    trend.usl,
    trend.lsl,
  ].filter((value): value is number => value != null && Number.isFinite(value))
  const axis = stabilityScale(samples)
  const months = [...points.map((point) => point.months), ...curve.map((point) => point.months)]
  const xMin = Math.min(...months, 0)
  const xMax = Math.max(...months, horizon)
  const fitted = curve.filter((point) => point.months <= horizon)
  const ahead = curve.filter((point) => point.months >= horizon)
  const line = (rows: typeof curve) => rows.map((point, index) => `${index === 0 ? 'M' : 'L'} ${stabilityX(point.months, xMin, xMax)} ${stabilityY(point.mean, axis.yMin, axis.yMax)}`).join(' ')
  const band = forecast.interval === 'mean' && curve.length > 1
    ? `${curve.map((point, index) => `${index === 0 ? 'M' : 'L'} ${stabilityX(point.months, xMin, xMax)} ${stabilityY(point.upper, axis.yMin, axis.yMax)}`).join(' ')} ${[...curve].reverse().map((point) => `L ${stabilityX(point.months, xMin, xMax)} ${stabilityY(point.lower, axis.yMin, axis.yMax)}`).join(' ')} Z`
    : ''
  return (
    <section className="eq-ipc-chart flex flex-col gap-3 px-4 pb-5" aria-label={`Operational forecast for ${forecast.batch}`}>
      <div className="min-w-0 pr-8">
        <h2 className="m-0 text-base font-semibold leading-5 tracking-tight text-slate-900">Operational forecast</h2>
        <p className="m-0 mt-0.5 text-xs leading-4 text-slate-600">{forecast.batch}. This forecast does not change the approved shelf life.</p>
      </div>
      {curve.length ? (
        <>
          <StabilityPlotFrame label={`Operational forecast of ${trend.title} for ${forecast.batch}`} yMin={axis.yMin} yMax={axis.yMax} yTicks={axis.ticks} xMin={xMin} xMax={xMax}>
            {band ? <path d={band} fill="#1a73e8" fillOpacity="0.12" stroke="none" /> : null}
            {trend.usl != null ? <line x1={STABILITY_PLOT.left} y1={stabilityY(trend.usl, axis.yMin, axis.yMax)} x2={STABILITY_PLOT.width - STABILITY_PLOT.right} y2={stabilityY(trend.usl, axis.yMin, axis.yMax)} stroke="#c5221f" strokeWidth="1.5" /> : null}
            {trend.lsl != null ? <line x1={STABILITY_PLOT.left} y1={stabilityY(trend.lsl, axis.yMin, axis.yMax)} x2={STABILITY_PLOT.width - STABILITY_PLOT.right} y2={stabilityY(trend.lsl, axis.yMin, axis.yMax)} stroke="#c5221f" strokeWidth="1.5" /> : null}
            {fitted.length > 1 ? <path d={line(fitted)} fill="none" stroke="#1a73e8" strokeWidth="2" /> : null}
            {ahead.length > 1 ? <path d={line(ahead)} fill="none" stroke="#1a73e8" strokeWidth="2" strokeDasharray="5 4" /> : null}
            {points.map((point) => <circle key={point.months} cx={stabilityX(point.months, xMin, xMax)} cy={stabilityY(point.value, axis.yMin, axis.yMax)} r="3.5" fill="#fff" stroke="#1a73e8" strokeWidth="2" />)}
          </StabilityPlotFrame>
          <p className="m-0 text-xs leading-4 text-slate-500">Solid line is the fitted mean through {chartNumber(horizon)} months. Dashed line is the extrapolated forecast.{forecast.interval === 'mean' ? ' The blue band is the 95% confidence interval for the mean.' : ' The curve is an operational estimate, not an original-scale mean interval.'}</p>
        </>
      ) : null}
      <p className="m-0 text-sm leading-5 text-slate-700">{forecast.inference}</p>
    </section>
  )
}

function columnLabels(sheet: EquipmentSheet, column: number, headerRows: number): string[] {
  return Object.keys(sheet.cells ?? {}).flatMap((key) => {
    const [row, cellColumn] = key.split(':').map(Number)
    const label = String(sheet.cells[key] ?? '').trim()
    return cellColumn === column && row >= headerRows && label ? [{ row, label }] : []
  }).sort((left, right) => left.row - right.row).map((item) => item.label)
}

function batchChartDraft(sheet: EquipmentSheet, chart: IpcRunChart, labelColumn: number, headerRows: number, usl: number, lsl: number): ChartDraft {
  const labels = columnLabels(sheet, labelColumn, headerRows)
  const series = chart.series.length ? chart.series : [{ column: 0, name: chart.title || 'Series', points: chart.points, ucl: null, lcl: null }]
  return {
    title: chart.title || 'Line graph',
    stage: sheet.name,
    specification: chart.specification,
    usl: Number.isFinite(usl) ? usl : null,
    lsl: Number.isFinite(lsl) ? lsl : null,
    mode: 'batches',
    series: series.map((item) => ({
      name: item.name,
      keys: labels,
      points: item.points.flatMap((point) => {
        const label = labels[chart.batches.indexOf(point.batch)] ?? ''
        return label ? [{ x: label, value: point.value }] : []
      }),
    })),
  }
}

function stabilityChartDraft(sheet: EquipmentSheet, trend: StabilityTrend): ChartDraft {
  return {
    title: trend.title,
    stage: sheet.name,
    specification: trend.usl != null && trend.lsl != null ? `${trend.lsl} - ${trend.usl}${trend.unit ? ` ${trend.unit}` : ''}` : '',
    usl: trend.usl,
    lsl: trend.lsl,
    mode: 'studies',
    series: trend.series.map((series) => {
      const unique = String(sheet.cells[`0:${series.column}`] ?? '').trim()
      return {
        name: unique || series.name,
        keys: [unique, series.name].filter(Boolean),
        points: series.points.map((point) => ({ x: point.label, value: point.value })),
      }
    }),
    notes: trend.forecasts.map((forecast) => ({ key: forecast.batch, text: `${forecast.batch}: ${forecast.inference}` })),
  }
}

function StabilityTrendPanel({ sheet, open, onToggle, onChart }: { sheet: EquipmentSheet; open: boolean; onToggle: () => void; onChart: (draft: ChartDraft) => void }) {
  const trend = stabilityTrend(sheet)
  return (
    <aside className={`eq-ipc-panel${open ? '' : ' is-collapsed'}`} aria-label="Stability chart">
      <button
        type="button"
        className="eq-ipc-panel-toggle"
        aria-expanded={open}
        aria-label={open ? 'Collapse stability chart' : 'Expand stability chart'}
        onClick={onToggle}
      >
        {open ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
      </button>
      {open ? (
        <>
          <StabilityObservedChart trend={trend} onGenerate={() => onChart(stabilityChartDraft(sheet, trend))} />
          {trend.forecasts.map((forecast) => (
            <StabilityForecastChart key={forecast.batch} trend={trend} forecast={forecast} points={trend.series.find((item) => item.name === forecast.batch)?.points ?? []} />
          ))}
        </>
      ) : null}
    </aside>
  )
}

function indexedLabel(label: string, index: number, total: number): string {
  return total > 1 ? `${label} ${index + 1}` : label
}

function ProfileBatchDialog({ initial, onCancel, onSave }: { initial?: ProfileBatchEntry; onCancel: () => void; onSave: (entry: ProfileBatchEntry) => void }) {
  const [tab, setTab] = useState<'general' | 'mo' | 'po'>('general')
  const [entry, setEntry] = useState<ProfileBatchEntry>(initial ?? {
    uniqueBatchNo: '',
    moControlNo: '',
    poControlNo: '',
    productCode: '',
    sku: '',
    mfgDate: '',
    expDate: '',
    fgReleasedDate: '',
  })
  const [manufacturingOrders, setManufacturingOrders] = useState<ProfileMoEntry[]>(initialManufacturingOrders(initial))
  const [orders, setOrders] = useState<ProfilePoEntry[]>(initialOrders(initial))
  const [error, setError] = useState('')
  function updateMo(index: number, patch: Partial<ProfileMoEntry>) {
    setManufacturingOrders(manufacturingOrders.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)))
  }
  function updateOrder(index: number, patch: Partial<ProfilePoEntry>) {
    setOrders(orders.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)))
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const savedOrders = orders.map((line) => {
      const pack = packSku(line)
      return { ...line, packSize: pack, sku: pack }
    })
    if (!entry.uniqueBatchNo.trim()) {
      setTab('general')
      setError('Unique Batch No. is required.')
      return
    }
    if (manufacturingOrders.some((line) => !line.moControlNo.trim())) {
      setTab('mo')
      setError('MO Control No. is required.')
      return
    }
    if (savedOrders.some((line) => !line.poControlNo.trim() || !line.productCode.trim() || !line.sku.trim())) {
      setTab('po')
      setError('PO Control No., Product Code, and Pack Size/SKU are required.')
      return
    }
    const firstMo = manufacturingOrders[0] ?? blankMo()
    const first = savedOrders[0] ?? blankPo()
    onSave({
      ...entry,
      ...first,
      ...firstMo,
      uniqueBatchNo: entry.uniqueBatchNo,
      mfgDate: entry.mfgDate,
      expDate: entry.expDate,
      fgReleasedDate: entry.fgReleasedDate,
      referenceProcedure: entry.referenceProcedure ?? '',
      manufacturingOrders,
      orders: savedOrders,
    })
  }
  const tabs = [
    ['general', 'General'],
    ['mo', 'MO'],
    ['po', 'PO'],
  ] as const
  return (
    <form className="eq-profile-dialog eq-batch-dialog eq-batch-entry" role="dialog" aria-label="Add batch" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <div className="eq-batch-freeze">
        <div className="eq-batch-freeze-bar">
          <header className="flex flex-col gap-1">
            <h2>Add batch</h2>
            <p className="m-0 text-sm text-slate-500">General information, manufacturing orders, and purchase orders.</p>
          </header>
          <div className="eq-profile-dialog-actions">
            <button type="button" className="eq-batch-cancel" onClick={onCancel}>Cancel</button>
            <button type="submit" className="eq-batch-save">Add</button>
          </div>
        </div>
        {error ? <p className="eq-banner">{error}</p> : null}
        <div className="eq-batch-tabs" role="tablist" aria-label="Batch information">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" className={`eq-batch-tab${tab === id ? ' is-selected' : ''}`} aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="eq-batch-pane" role="tabpanel">
        {tab === 'general' ? (
          <>
            <label>
              Unique Batch No.
              <input aria-label="Unique Batch No." value={entry.uniqueBatchNo} required onChange={(event) => setEntry({ ...entry, uniqueBatchNo: event.target.value })} />
            </label>
            <label>
              FG Released Date (DD MMM YYYY)
              <input aria-label="FG Released Date" type="date" value={entry.fgReleasedDate} onChange={(event) => setEntry({ ...entry, fgReleasedDate: event.target.value })} />
            </label>
            <h3 className="eq-batch-section">Analytical Report</h3>
            <label>
              <LabelHint label="Reference Control Procedure" hint="Reference Control Procedure of the Analytical Report FG Release Specification." />
              <textarea aria-label="Reference Control Procedure" value={entry.referenceProcedure ?? ''} onChange={(event) => setEntry({ ...entry, referenceProcedure: event.target.value })} />
            </label>
          </>
        ) : null}
        {tab === 'mo' ? (
          <>
            {manufacturingOrders.map((line, index) => (
              <div className="eq-batch-set" key={index}>
                {manufacturingOrders.length > 1 ? <div className="eq-batch-set-head"><h3>MO {index + 1}</h3>{index > 0 ? <button type="button" className="eq-batch-add" onClick={() => setManufacturingOrders(manufacturingOrders.filter((_, lineIndex) => lineIndex !== index))}>Remove</button> : null}</div> : null}
                <label>
                  MO Control No.
                  <input aria-label={indexedLabel('MO Control No.', index, manufacturingOrders.length)} value={line.moControlNo} required onChange={(event) => updateMo(index, { moControlNo: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Batch Size" hint="800,000 LOZENGES (847.992 kg BULK GRANULATE)" />
                  <textarea aria-label={indexedLabel('Batch Size', index, manufacturingOrders.length)} value={line.batchSize ?? ''} onChange={(event) => updateMo(index, { batchSize: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Reference" hint="MASTER BATCH MANUFACTURING INSTRUCTIONS (BMI) DOCUMENT NO. MM-01-002 REVISION NO. 5 DATED SEPTEMBER 2012" />
                  <textarea aria-label={indexedLabel('Reference', index, manufacturingOrders.length)} value={line.moReference ?? ''} onChange={(event) => updateMo(index, { moReference: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Master Ref." hint="IL-T-800M/3" />
                  <input aria-label={indexedLabel('Master Ref.', index, manufacturingOrders.length)} value={line.masterRef ?? ''} onChange={(event) => updateMo(index, { masterRef: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Revision No." hint="02" />
                  <input aria-label={indexedLabel('Revision No.', index, manufacturingOrders.length)} inputMode="numeric" value={line.revisionNo ?? ''} onChange={(event) => updateMo(index, { revisionNo: event.target.value.replace(/\D/g, '') })} />
                </label>
                <label>
                  <LabelHint label="Reason(s) for Revision" hint="Use of Camphor BP from Berje Inc. New Jersey USA with item no. 33488816 as an alternate to Camphor BP from RC Treatt Suffolk, United Kingdom with item no. 33488809 (Ref.: AMD-CNF-2022-136)." />
                  <textarea aria-label={indexedLabel('Reason(s) for Revision', index, manufacturingOrders.length)} value={line.revisionReason ?? ''} onChange={(event) => updateMo(index, { revisionReason: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Date Started (DD MMM YYYY)" hint="DD MMM YYYY" />
                  <input aria-label={indexedLabel('Date Started', index, manufacturingOrders.length)} type="date" value={line.dateStarted ?? ''} onChange={(event) => updateMo(index, { dateStarted: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Date Finished (DD MMM YYYY)" hint="DD MMM YYYY" />
                  <input aria-label={indexedLabel('Date Finished', index, manufacturingOrders.length)} type="date" value={line.dateFinished ?? ''} onChange={(event) => updateMo(index, { dateFinished: event.target.value })} />
                </label>
              </div>
            ))}
            <button type="button" className="eq-batch-add" onClick={() => setManufacturingOrders([...manufacturingOrders, blankMo()])}>
              <Plus size={16} aria-hidden /> Add MO
            </button>
          </>
        ) : null}
        {tab === 'po' ? (
          <>
            {orders.map((line, index) => (
              <div className="eq-po-group eq-batch-set" key={index}>
                {orders.length > 1 ? <div className="eq-batch-set-head"><h3>PO {index + 1}</h3>{index > 0 ? <button type="button" className="eq-batch-add" onClick={() => setOrders(orders.filter((_, lineIndex) => lineIndex !== index))}>Remove</button> : null}</div> : null}
                <label>
                  PO Control No.
                  <input aria-label={indexedLabel('PO Control No.', index, orders.length)} value={line.poControlNo} required onChange={(event) => updateOrder(index, { poControlNo: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Pack Size/SKU" hint="100'S" />
                  <input aria-label={indexedLabel('Pack Size/SKU', index, orders.length)} value={packSku(line)} required onChange={(event) => updateOrder(index, { packSize: event.target.value, sku: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="BOM Version No." hint="2" />
                  <input aria-label={indexedLabel('BOM Version No.', index, orders.length)} value={line.bomVersion ?? ''} onChange={(event) => updateOrder(index, { bomVersion: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Product Code" hint="33900302" />
                  <input aria-label={indexedLabel('Product Code', index, orders.length)} value={line.productCode} required onChange={(event) => updateOrder(index, { productCode: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="P.O. No." hint="1103912" />
                  <input aria-label={indexedLabel('P.O. No.', index, orders.length)} value={line.poNumber ?? ''} onChange={(event) => updateOrder(index, { poNumber: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Manufacturing Date (MMM YYYY)" hint="JUN 2025" />
                  <input aria-label={indexedLabel('Manufacturing Date', index, orders.length)} type="month" value={monthInputValue(line.manufacturingDate ?? '')} onChange={(event) => updateOrder(index, { manufacturingDate: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Expiry Date (MMM YYYY)" hint="JUN 2028" />
                  <input aria-label={indexedLabel('Expiry Date', index, orders.length)} type="month" value={monthInputValue(line.expiryDate ?? '')} onChange={(event) => updateOrder(index, { expiryDate: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Quantity Required" hint="8000.000 BX" />
                  <input aria-label={indexedLabel('Quantity Required', index, orders.length)} value={line.quantityRequired ?? ''} onChange={(event) => updateOrder(index, { quantityRequired: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Date Commenced (DD MMM YYYY)" hint="23 Jun 2025" />
                  <input aria-label={indexedLabel('Date Commenced', index, orders.length)} type="date" value={line.dateCommenced ?? ''} onChange={(event) => updateOrder(index, { dateCommenced: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Date Finished (DD MMM YYYY)" hint="27 Jun 2025" />
                  <input aria-label={indexedLabel('PO Date Finished', index, orders.length)} type="date" value={line.dateFinished ?? ''} onChange={(event) => updateOrder(index, { dateFinished: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="PO/SPI Specs Date (DD MMM YYYY)" hint="10 Jan 2023" />
                  <input aria-label={indexedLabel('PO/SPI Specs Date', index, orders.length)} type="date" value={line.specsDate ?? ''} onChange={(event) => updateOrder(index, { specsDate: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Revision No." hint="04" />
                  <input aria-label={indexedLabel('PO Revision No.', index, orders.length)} inputMode="numeric" value={line.revisionNo ?? ''} onChange={(event) => updateOrder(index, { revisionNo: event.target.value.replace(/\D/g, '') })} />
                </label>
                <label>
                  <LabelHint label="TD Reference" hint="DQIE" />
                  <input aria-label={indexedLabel('TD Reference', index, orders.length)} value={line.tdReference ?? ''} onChange={(event) => updateOrder(index, { tdReference: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Product Description" hint="Salmon-pink, round lozenges with a pleasant odor and taste of peppermint; engraved with Dequadin on one side and plain on the other." />
                  <textarea aria-label={indexedLabel('Product Description', index, orders.length)} value={line.productDescription ?? ''} onChange={(event) => updateOrder(index, { productDescription: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Yield Requirement" hint="(94 – 100%) for > 100M or (95.5 – 100%) for ≤ 100M. (97 – 100%) for > 100M." />
                  <input aria-label={indexedLabel('Yield Requirement', index, orders.length)} value={line.yieldRequirement ?? ''} onChange={(event) => updateOrder(index, { yieldRequirement: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Percentage of Actual Yield" hint="97.08%" />
                  <input aria-label={indexedLabel('Percentage of Actual Yield', index, orders.length)} value={line.actualYield ?? ''} onChange={(event) => updateOrder(index, { actualYield: event.target.value })} />
                </label>
                <label>
                  <LabelHint label="Reason(s) for Revision" hint="Alternate Bulk Reference, IL-T-800M/3, to use Camphor BP from Berje Inc., New Jersey USA with item no. 33488816 as an alternate to Camphor BP from RC Treatt Suffolk, United Kingdom with item no. 33488809. (Ref.: AMD-CNF-2022-136)" />
                  <textarea aria-label={indexedLabel('PO Reason for Revision', index, orders.length)} value={line.revisionReason ?? ''} onChange={(event) => updateOrder(index, { revisionReason: event.target.value })} />
                </label>
              </div>
            ))}
            <button type="button" className="eq-batch-add" onClick={() => setOrders([...orders, blankPo()])}>
              <Plus size={16} aria-hidden /> Add PO
            </button>
          </>
        ) : null}
      </div>
    </form>
  )
}

function parameterDraft(value: string | undefined, placeholder: string) {
  const text = String(value ?? '').trim()
  return text === placeholder ? '' : text
}

function AnalyticalTrendPanel({ sheet, open, onToggle, onChart }: { sheet: EquipmentSheet; open: boolean; onToggle: () => void; onChart: (draft: ChartDraft) => void }) {
  const parameters = analyticalParameters(sheet).filter((item) => item.kind === 'quantitative')
  const [column, setColumn] = useState(parameters[0]?.column ?? 0)
  const current = parameters.find((item) => item.column === column) ?? parameters[0]
  const chart = current ? analyticalRunChart(sheet, current.column) : null
  return (
    <aside className={`eq-ipc-panel${open ? '' : ' is-collapsed'}`} aria-label="Run chart">
      <button
        type="button"
        className="eq-ipc-panel-toggle"
        aria-expanded={open}
        aria-label={open ? 'Collapse run chart' : 'Expand run chart'}
        onClick={onToggle}
      >
        {open ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
      </button>
      {open ? (
        current && chart ? (
          <>
            {parameters.length > 1 ? (
              <label className="grid gap-1 px-4 text-sm text-slate-700">
                Quantitative parameter
                <select aria-label="Quantitative parameter" value={current.column} onChange={(event) => setColumn(Number(event.target.value))}>
                  {parameters.map((item) => <option key={item.column} value={item.column}>{item.name || 'Parameter'}</option>)}
                </select>
              </label>
            ) : null}
            <IpcLineChart prepared={chart} source={null} column={current.column} usl={Number(current.usl)} lsl={Number(current.lsl)} onGenerate={(currentChart) => onChart(batchChartDraft(sheet, currentChart, 1, 3, Number(current.usl), Number(current.lsl)))} />
          </>
        ) : <p className="m-0 px-4 text-sm text-slate-600">Mark a parameter as quantitative and enter its USL and LSL to trend results.</p>
      ) : null}
    </aside>
  )
}

function AnalyticalParameterDialog({
  initial,
  onCancel,
  onSave,
}: {
  initial: { parameter: string; specification: string; unit: string; kind: 'qualitative' | 'quantitative'; usl: string; lsl: string }
  onCancel: () => void
  onSave: (values: { parameter: string; specification: string; unit: string; kind: 'qualitative' | 'quantitative'; usl: string; lsl: string }) => void
}) {
  const [parameter, setParameter] = useState(parameterDraft(initial.parameter, '[Parameter]'))
  const [specification, setSpecification] = useState(parameterDraft(initial.specification, '[Specification]'))
  const [unit, setUnit] = useState(parameterDraft(initial.unit, '[Unit of Measurement]'))
  const [kind, setKind] = useState(initial.kind)
  const [usl, setUsl] = useState(initial.usl)
  const [lsl, setLsl] = useState(initial.lsl)
  const [error, setError] = useState('')
  return (
    <form
      className="eq-profile-dialog eq-batch-dialog eq-parameter-dialog"
      role="dialog"
      aria-label="Parameter"
      onSubmit={(event) => {
        event.preventDefault()
        if (kind === 'quantitative' && (!usl.trim() || !lsl.trim() || !Number.isFinite(Number(usl)) || !Number.isFinite(Number(lsl)) || Number(usl) <= Number(lsl))) {
          setError('Enter a USL above the LSL for a quantitative parameter.')
          return
        }
        onSave({ parameter, specification, unit, kind, usl, lsl })
      }}
      onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}
    >
      <header className="eq-parameter-head">
        <span className="eq-parameter-mark" aria-hidden="true"><LineChart /></span>
        <div>
          <h2>Parameter</h2>
          <p>These entries replace the placeholders in this column.</p>
        </div>
      </header>
      <label>
        Parameter
        <input aria-label="Parameter" maxLength={80} value={parameter} placeholder="Short text" onChange={(event) => setParameter(event.target.value)} />
      </label>
      <label>
        Specification
        <textarea aria-label="Specification" value={specification} placeholder="Long text" onChange={(event) => setSpecification(event.target.value)} />
      </label>
      <label>
        Unit of Measurement
        <input aria-label="Unit of Measurement" maxLength={40} value={unit} placeholder="Short text" onChange={(event) => setUnit(event.target.value)} />
      </label>
      <fieldset className="eq-parameter-kind">
        <legend>Result type</legend>
        <div className="eq-parameter-kind-options" role="radiogroup" aria-label="Result type">
          <label className={kind === 'qualitative' ? 'is-selected' : undefined}>
            <input type="radio" name="parameter-kind" checked={kind === 'qualitative'} onChange={() => setKind('qualitative')} />
            <Type aria-hidden="true" />
            <span className="eq-parameter-kind-copy">
              <span>Qualitative</span>
              <small>Text result</small>
            </span>
          </label>
          <label className={kind === 'quantitative' ? 'is-selected' : undefined}>
            <input type="radio" name="parameter-kind" checked={kind === 'quantitative'} onChange={() => setKind('quantitative')} />
            <LineChart aria-hidden="true" />
            <span className="eq-parameter-kind-copy">
              <span>Quantitative</span>
              <small>Number, USL, and LSL</small>
            </span>
          </label>
        </div>
      </fieldset>
      {kind === 'quantitative' ? (
        <div className="eq-parameter-limits">
          <p>Enter the USL and LSL used by the run chart.</p>
          <div>
            <label>
              USL
              <input aria-label="USL" inputMode="decimal" required value={usl} onChange={(event) => setUsl(event.target.value)} />
            </label>
            <label>
              LSL
              <input aria-label="LSL" inputMode="decimal" required value={lsl} onChange={(event) => setLsl(event.target.value)} />
            </label>
          </div>
        </div>
      ) : null}
      {error ? <p className="eq-banner" role="alert">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="button" className="eq-batch-cancel" onClick={onCancel}><X aria-hidden="true" /> Cancel</button>
        <button type="submit" className="eq-batch-save"><Check aria-hidden="true" /> Save</button>
      </div>
    </form>
  )
}

function ProfileControlDialog({ initial, onCancel, onSave }: { initial: string[]; onCancel: () => void; onSave: (controlNos: string[]) => void }) {
  const [controlNos, setControlNos] = useState(initial.length ? initial : [''])
  return (
    <form className="eq-profile-dialog" role="dialog" aria-label="Control numbers" onSubmit={(event) => { event.preventDefault(); onSave(controlNos) }} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>Control No.</h2>
      {controlNos.map((value, index) => (
        <label key={index}>
          Control No.
          <input
            aria-label={`Control No. ${index + 1}`}
            value={value}
            onChange={(event) => setControlNos(controlNos.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))}
          />
        </label>
      ))}
      <button type="button" onClick={() => setControlNos([...controlNos, ''])}>Add control no.</button>
      <div className="eq-profile-dialog-actions">
        <button type="submit">Add</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function ProfileItemDialog({ itemCode, notApplicable, onCancel, onNotApplicable, onRestore }: { itemCode: string; notApplicable: boolean; onCancel: () => void; onNotApplicable: () => void; onRestore: () => void }) {
  return (
    <form className="eq-profile-dialog" role="dialog" aria-label="Item code" onSubmit={(event) => event.preventDefault()} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>Item code</h2>
      <p>{notApplicable ? 'Not applicable' : itemCode || 'No item code'}</p>
      <div className="eq-profile-dialog-actions">
        {notApplicable ? <button type="button" onClick={onRestore}>Use item code</button> : <button type="button" onClick={onNotApplicable}>Not applicable</button>}
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function EquipmentChoiceDialog({
  currentLabel,
  onCancel,
  onChoose,
  onRegister,
  onEdit,
}: {
  currentLabel: string
  onCancel: () => void
  onChoose: (label: string) => void
  onRegister: (list: string) => void
  onEdit: (record: ReturnType<typeof equipmentRecordFromSheet>, list: string) => void
}) {
  const workbook = useMemo(() => loadEquipmentMasterlist(), [])
  const [list, setList] = useState(MASTERLIST_SHEET)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReturnType<typeof equipmentRecordFromSheet> | null>(null)
  const sheet = workbook.sheets.find((item) => item.name === list) ?? workbook.sheets[0]
  const choices = useMemo(() => {
    if (!sheet) return []
    const rows: ReturnType<typeof equipmentRecordFromSheet>[] = []
    for (let row = 0; row < sheet.rowCount; row += 1) {
      const record = equipmentRecordFromSheet(sheet, row)
      if (!record.equipment || !record.sourceNo) continue
      rows.push(record)
    }
    const text = query.trim().toLowerCase()
    return rows.filter((row) => !text || row.equipment.toLowerCase().includes(text) || row.ilTag.toLowerCase().includes(text) || row.department.toLowerCase().includes(text))
  }, [sheet, query])
  useEffect(() => {
    if (!sheet || !currentLabel) return
    for (let row = 0; row < sheet.rowCount; row += 1) {
      const record = equipmentRecordFromSheet(sheet, row)
      if (record.equipment && equipmentProfileLabel(record.equipment, record.ilTag) === currentLabel) {
        setSelected(record)
        return
      }
    }
    setSelected(null)
  }, [currentLabel, list, sheet])
  return (
    <form className="eq-profile-dialog" role="dialog" aria-label="Select equipment" onSubmit={(event) => { event.preventDefault(); if (selected) onChoose(equipmentProfileLabel(selected.equipment, selected.ilTag)) }} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>Select equipment</h2>
      <label>
        Identify
        <select aria-label="Identify" value={list} onChange={(event) => setList(event.target.value)}>
          <option value={MASTERLIST_SHEET}>Main Equipment</option>
          <option value={AUXILIARY_SHEET}>Auxiliary</option>
        </select>
      </label>
      <label>
        Search
        <input aria-label="Search masterlist" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <ul className="equipment-choice-list">
        {choices.map((row) => (
          <li key={`${row.department}:${row.sourceNo}:${row.ilTag}`}>
            <button type="button" className={selected?.department === row.department && selected.sourceNo === row.sourceNo ? 'is-selected' : undefined} aria-pressed={selected?.department === row.department && selected.sourceNo === row.sourceNo} onClick={() => setSelected(row)}>
              {equipmentProfileLabel(row.equipment, row.ilTag)} — {row.department}
            </button>
          </li>
        ))}
      </ul>
      {!choices.length ? <p>No equipment matches this search.</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="submit" disabled={!selected}>OK</button>
        <button type="button" disabled={!selected} onClick={() => { if (selected) onEdit(selected, list) }}>Edit</button>
        <button type="button" onClick={() => onRegister(list)}>Register new equipment</button>
        <button type="button" onClick={() => onChoose('')}>Clear</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function ProfilePackagingDialog({ initial, suppliers, onCancel, onRemoveSupplier, onSave }: { initial?: ProfilePackagingEntry; suppliers: { name: string; address: string }[]; onCancel: () => void; onRemoveSupplier: (name: string) => void; onSave: (entry: ProfilePackagingEntry) => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [itemNo, setItemNo] = useState(initial?.itemNo ?? '')
  const [subItemNo, setSubItemNo] = useState(initial?.subItemNo ?? '')
  const [supplierName, setSupplierName] = useState(initial?.supplierName ?? '')
  const [supplierAddress, setSupplierAddress] = useState(initial?.supplierAddress ?? '')
  const [supplierOpen, setSupplierOpen] = useState(false)
  const [error, setError] = useState('')
  const supplierMatches = suppliers.filter((item) => item.name.toLowerCase().includes(supplierName.trim().toLowerCase()))
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError('Packaging Material is required.')
      return
    }
    onSave({ name, description, itemNo, subItemNo, supplierName, supplierAddress })
  }
  return (
    <form className="eq-profile-dialog" role="dialog" aria-label="Packaging material" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>Packaging material</h2>
      <label>
        Packaging Material
        <textarea aria-label="Packaging Material" value={name} required rows={4} onChange={(event) => setName(event.target.value.toUpperCase())} />
      </label>
      <label>
        Description
        <textarea aria-label="Description" value={description} rows={4} onChange={(event) => setDescription(event.target.value.toUpperCase())} />
      </label>
      <label>
        Item No.
        <input aria-label="Item No." value={itemNo} onChange={(event) => setItemNo(event.target.value)} />
      </label>
      <label>
        Sub Item No.
        <input aria-label="Sub Item No." value={subItemNo} onChange={(event) => setSubItemNo(event.target.value)} />
      </label>
      <label>
        Supplier&apos;s Name
        <input
          aria-label="Supplier's Name"
          value={supplierName}
          onFocus={() => setSupplierOpen(true)}
          onBlur={() => setSupplierOpen(false)}
          onChange={(event) => {
            const nextName = event.target.value
            setSupplierName(nextName)
            setSupplierOpen(true)
            const match = suppliers.find((item) => item.name.toLowerCase() === nextName.trim().toLowerCase())
            if (match?.address) setSupplierAddress(match.address)
          }}
        />
        {supplierOpen && supplierMatches.length ? (
          <ul className="eq-supplier-menu" onMouseDown={(event) => event.preventDefault()}>
            {supplierMatches.map((item) => (
              <li key={item.name}>
                <button
                  type="button"
                  onClick={() => {
                    setSupplierName(item.name)
                    if (item.address) setSupplierAddress(item.address)
                    setSupplierOpen(false)
                  }}
                >
                  {item.name}
                </button>
                <button type="button" aria-label={`Delete supplier ${item.name}`} onClick={() => onRemoveSupplier(item.name)}>×</button>
              </li>
            ))}
          </ul>
        ) : null}
      </label>
      <label>
        Supplier&apos;s Address
        <input aria-label="Supplier's Address" value={supplierAddress} onChange={(event) => setSupplierAddress(event.target.value)} />
      </label>
      {error ? <p className="eq-banner">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="submit">Add</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function ProfileMaterialDialog({ initial, suppliers, onCancel, onRemoveSupplier, onSave }: { initial?: ProfileMaterialEntry; suppliers: { name: string; address: string }[]; onCancel: () => void; onRemoveSupplier: (name: string) => void; onSave: (entry: ProfileMaterialEntry) => void }) {
  const [description, setDescription] = useState(initial?.description ?? '')
  const [supplierName, setSupplierName] = useState(initial?.supplierName ?? '')
  const [supplierAddress, setSupplierAddress] = useState(initial?.supplierAddress ?? '')
  const [itemCode, setItemCode] = useState(initial?.itemCode ?? '')
  const [supplierOpen, setSupplierOpen] = useState(false)
  const [error, setError] = useState('')
  const supplierMatches = suppliers.filter((item) => item.name.toLowerCase().includes(supplierName.trim().toLowerCase()))
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!description.trim()) {
      setError('Material Description is required.')
      return
    }
    onSave({ description, supplierName, supplierAddress, itemCode, controlNos: [] })
  }
  return (
    <form className="eq-profile-dialog" role="dialog" aria-label="Add material" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>Add material</h2>
      <label>
        Material Description
        <input aria-label="Material Description" value={description} required onChange={(event) => setDescription(event.target.value.toUpperCase())} />
      </label>
      <label>
        Supplier&apos;s Name
        <input
          aria-label="Supplier's Name"
          value={supplierName}
          onFocus={() => setSupplierOpen(true)}
          onBlur={() => setSupplierOpen(false)}
          onChange={(event) => {
            const name = event.target.value
            setSupplierName(name)
            setSupplierOpen(true)
            const match = suppliers.find((item) => item.name.toLowerCase() === name.trim().toLowerCase())
            if (match?.address) setSupplierAddress(match.address)
          }}
        />
        {supplierOpen && supplierMatches.length ? (
          <ul className="eq-supplier-menu" onMouseDown={(event) => event.preventDefault()}>
            {supplierMatches.map((item) => (
              <li key={item.name}>
                <button
                  type="button"
                  onClick={() => {
                    setSupplierName(item.name)
                    if (item.address) setSupplierAddress(item.address)
                    setSupplierOpen(false)
                  }}
                >
                  {item.name}
                </button>
                <button type="button" aria-label={`Delete supplier ${item.name}`} onClick={() => onRemoveSupplier(item.name)}>×</button>
              </li>
            ))}
          </ul>
        ) : null}
      </label>
      <label>
        Supplier&apos;s Address
        <input aria-label="Supplier's Address" value={supplierAddress} onChange={(event) => setSupplierAddress(event.target.value)} />
      </label>
      <label>
        Item Code
        <input aria-label="Item Code" value={itemCode} onChange={(event) => setItemCode(event.target.value)} />
      </label>
      {error ? <p className="eq-banner">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="submit">Add</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function chartNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  return String(Math.round(value * 10000) / 10000)
}

function chartDecimal(value: number | null, places: number): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return value.toFixed(places)
}

function observationRows(values: number[]): string[][] {
  const observation = ipcRunObservation(values)
  if (!observation) return []
  return [
    ['Number of runs about median', String(observation.runsAboutMedian), 'Number of runs up or down', chartDecimal(observation.runsUpDown, 0)],
    ['Expected number of runs', chartDecimal(observation.expectedRunsAboutMedian, 1), 'Expected number of runs', chartDecimal(observation.expectedRunsUpDown, 1)],
    ['Longest run about median', String(observation.longestRunAboutMedian), 'Longest run up or down', chartDecimal(observation.longestRunUpDown, 0)],
    ['Approx P-value for clustering', chartDecimal(observation.clusteringP, 3), 'Approx P-value for trends', chartDecimal(observation.trendsP, 3)],
    ['Approx P-value for mixtures', chartDecimal(observation.mixturesP, 3), 'Approx P-value for oscillation', chartDecimal(observation.oscillationP, 3)],
  ]
}

function IpcLineChart({ source, column, usl, lsl, prepared, onGenerate }: { source: EquipmentSheet | null; column: number; usl: number; lsl: number; prepared?: IpcRunChart | null; onGenerate?: (chart: IpcRunChart) => void }) {
  const [hidden, setHidden] = useState<number[]>([])
  const full = prepared !== undefined ? prepared : (source ? ipcRunChart(source, column, usl, lsl) : null)
  const visibleColumns = (full?.series ?? []).map((item) => item.column).filter((item) => !hidden.includes(item))
  const chart = prepared === undefined && source && full && hidden.length ? ipcRunChart(source, column, usl, lsl, visibleColumns) : full
  const width = 480
  const height = 250
  const pad = { left: 46, right: 16, top: 16, bottom: 36 }
  const plotWidth = width - pad.left - pad.right
  const plotHeight = height - pad.top - pad.bottom
  const batches = chart?.batches ?? []
  const xAt = (batch: number) => {
    if (batches.length <= 1) return pad.left + plotWidth / 2
    const index = batches.indexOf(batch)
    return pad.left + (index / (batches.length - 1)) * plotWidth
  }
  const yAt = (value: number) => {
    if (!chart) return pad.top
    const span = chart.yMax - chart.yMin || 1
    return pad.top + (1 - (value - chart.yMin) / span) * plotHeight
  }
  const seriesColors = ['#1a73e8', '#188038', '#e37400', '#9334e6', '#c5221f', '#007b83']
  const series = (full?.series.length ? full.series : chart ? [{ column, name: chart.title || 'Series', points: chart.points, ucl: chart.ucl, lcl: chart.lcl }] : [])
    .map((item, index) => ({ ...item, color: seriesColors[index % seriesColors.length], shown: !hidden.includes(item.column) }))
  const shown = series.filter((item) => item.shown)
  const sole = shown.length === 1 ? shown[0] : null
  const guides = chart ? [
    ...(Number.isFinite(usl) ? [{ name: 'USL', value: usl, color: '#c5221f' }] : []),
    ...(Number.isFinite(lsl) ? [{ name: 'LSL', value: lsl, color: '#c5221f' }] : []),
    { name: 'Median', value: chart.median, color: '#5f6368' },
    ...(sole?.ucl != null && sole.lcl != null ? [
      { name: 'UCL', value: sole.ucl, color: '#e37400' },
      { name: 'LCL', value: sole.lcl, color: '#e37400' },
    ] : []),
  ] : []
  return (
    <div className="eq-ipc-chart flex min-h-0 flex-1 flex-col gap-4 px-4 pb-5">
      <div className="flex items-start gap-2 pr-8">
        <LineChart size={18} aria-hidden className="text-sky-700" />
        <div className="min-w-0">
          <h2 className="m-0 text-base font-semibold leading-5 tracking-tight text-slate-900">{chart?.title || 'Line graph'}</h2>
          {chart?.specification ? <p className="m-0 mt-0.5 text-xs leading-4 text-slate-600">{chart.specification}</p> : null}
          {onGenerate && chart ? <button type="button" className="eq-holding-apply" onClick={() => onGenerate(chart)}>Generate Report</button> : null}
        </div>
      </div>
      {chart ? (
        <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {guides.map((guide) => (
            <div key={guide.name} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
              <dt className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: guide.color }}>{guide.name}</dt>
              <dd className="m-0 text-sm font-semibold tabular-nums text-slate-900">{chartNumber(guide.value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {chart ? (
        <div className="rounded-lg border border-slate-200 bg-white px-2 py-3">
        <svg className="h-auto w-full shrink-0" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Run chart of ${chart.title}`}>
          {chart.ticks.map((tick) => (
            <line key={tick} x1={pad.left} y1={yAt(tick)} x2={width - pad.right} y2={yAt(tick)} stroke="#e6ebf0" />
          ))}
          <line x1={pad.left} y1={pad.top} x2={pad.left} y2={height - pad.bottom} stroke="#1d2430" />
          <line x1={pad.left} y1={height - pad.bottom} x2={width - pad.right} y2={height - pad.bottom} stroke="#1d2430" />
          {chart.ticks.map((tick) => (
            <text key={`label-${tick}`} x={pad.left - 8} y={yAt(tick) + 3} textAnchor="end" fontSize="11" fill="#3c4450">{chartNumber(tick)}</text>
          ))}
          {sole?.ucl != null && sole.lcl != null ? (
            <rect x={pad.left} y={yAt(Math.max(sole.ucl, sole.lcl))} width={plotWidth} height={Math.abs(yAt(sole.lcl) - yAt(sole.ucl))} fill="#e37400" fillOpacity="0.1" />
          ) : null}
          {guides.filter((guide) => guide.name !== 'UCL' && guide.name !== 'LCL').map((guide) => (
            <line key={guide.name} x1={pad.left} y1={yAt(guide.value)} x2={width - pad.right} y2={yAt(guide.value)} stroke={guide.color} strokeWidth={guide.name === 'USL' || guide.name === 'LSL' ? 1.5 : 1} strokeDasharray={guide.name === 'USL' || guide.name === 'LSL' ? undefined : '2 3'} />
          ))}
          {shown.map((item) => item.points.length ? (
            <path key={`line-${item.column}`} d={item.points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xAt(point.batch)} ${yAt(point.value)}`).join(' ')} fill="none" stroke={item.color} strokeWidth="2" />
          ) : null)}
          {shown.flatMap((item) => item.points.map((point) => <circle key={`${item.column}-${point.batch}`} cx={xAt(point.batch)} cy={yAt(point.value)} r="3.5" fill="#fff" stroke={item.color} strokeWidth="2" />))}
          {batches.map((batch) => <text key={batch} x={xAt(batch)} y={height - 14} textAnchor="middle" fontSize="11" fill="#3c4450">{chart.labels?.[batches.indexOf(batch)] ?? batch}</text>)}
        </svg>
        </div>
      ) : <p className="m-0 rounded-md border border-dashed border-slate-300 bg-white px-3 py-4 text-sm text-slate-600">Enter numeric results to plot this line graph.</p>}
      {series.length ? (
        <ul className="eq-ipc-legend" aria-label="Chart legend">
          {series.map((item) => (
            <li key={item.column}>
              <label className={`rounded-full border border-slate-200 bg-white px-2.5 py-1 transition-colors hover:border-slate-300 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-sky-700 ${item.shown ? '' : 'is-off'}`}>
                <input
                  type="checkbox"
                  checked={item.shown}
                  aria-label={`Show ${item.name} on the chart`}
                  onChange={() => setHidden((current) => current.includes(item.column) ? current.filter((value) => value !== item.column) : [...current, item.column])}
                />
                <span className="eq-ipc-swatch" style={{ background: item.color }} />
                {item.name}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {series.map((item) => {
        const values = item.points.map((point) => point.value)
        const rows = observationRows(values)
        const patterns = ipcNelsonSignals(values)
        return (
          <section key={item.column} aria-label={`Observation for ${item.name}`} className="eq-ipc-observation rounded-lg border border-slate-200 bg-white px-3 py-2.5">
            <h3 className="flex items-center gap-1.5" style={{ color: item.color }}>
              <Activity size={14} aria-hidden />
              {item.name}
            </h3>
            {item.ucl != null && item.lcl != null ? <p className="eq-ipc-limits">UCL {chartNumber(item.ucl)} · LCL {chartNumber(item.lcl)}</p> : null}
            {rows.length ? rows.flatMap((row) => [0, 1].map((side) => (
              <p key={`${item.column}-${side}-${row[side * 2]}`}>
                <span>{row[side * 2]}</span>
                <span>{row[side * 2 + 1]}</span>
              </p>
            ))) : <p className="eq-ipc-limits">Enter results to analyze this series.</p>}
            <div className="eq-ipc-patterns" aria-label={`Pattern tests for ${item.name}`}>
              {values.length < 2 ? <p>Not enough results</p> : patterns.length ? patterns.map((signal) => (
                <span key={signal.test}>Test {signal.test} · {signal.pattern}</span>
              )) : <p>No pattern</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}
