import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Tooltip } from 'antd'
import { Check, CircleHelp, Factory, FlaskConical, LineChart, Package, Type, X } from 'lucide-react'

import { listControlCqas, listControlEquipment, listControlMaterialChoices, type ControlCqaLine, type ControlEquipmentLine, type ControlMaterialLine, type ControlStrategyLink, type ControlStrategySection } from '../../features/cpv/controlStrategy'
import { ANALYTICAL_STAGES } from '../../features/cpv/productProfileWorkbook'
import { iconSize, iconStroke } from '../../theme/iconSizes'

const CMA_HELP = 'A Critical Material Attribute is a property of an input material that must stay within a limit, range, or category so the product meets its Critical Quality Attributes. Quantitative means the attribute is measured and can be trended. Qualitative means it is observed or judged against a category.'
const UNITS = ['kg', 'g', 'mg', 'L', 'mL', 'pcs']

export function ControlStrategyDialog({ productCode, section, initial, step, procedure, onCancel, onSave }: {
  productCode: string
  section: ControlStrategySection
  initial: ControlStrategyLink | null
  step?: string
  procedure?: string
  onCancel: () => void
  onSave: (link: ControlStrategyLink) => void
}) {
  const choices = useMemo(() => listControlMaterialChoices(productCode), [productCode])
  const equipment = useMemo(() => withCurrent(listControlEquipment(productCode), (initial?.equipmentLines ?? []).map((item) => item.name)), [productCode, initial?.equipmentLines])
  const cqas = useMemo(() => listControlCqas(productCode), [productCode])
  const [materials, setMaterials] = useState<ControlMaterialLine[]>(initial?.materials ?? [])
  const [cma, setCma] = useState(initial?.cma ?? '')
  const [cmaKind, setCmaKind] = useState<ControlStrategyLink['cmaKind']>(initial?.cmaKind ?? 'qualitative')
  const [equipmentLines, setEquipmentLines] = useState<ControlEquipmentLine[]>(initial?.equipmentLines ?? [])
  const [stageChoice, setStageChoice] = useState(initialStage(initial?.cqaLines ?? [], initial?.stage ?? ''))
  const [stageOther, setStageOther] = useState(initialOther(initial?.cqaLines ?? [], initial?.stage ?? ''))
  const [cqaLines, setCqaLines] = useState<ControlCqaLine[]>(initial?.cqaLines ?? [])
  const [error, setError] = useState('')
  const stage = stageChoice === 'Other' ? stageOther.trim() : stageChoice
  const stageCqas = cqas.filter((item) => item.stage.toLowerCase() === stage.toLowerCase())
  const raw = choices.filter((item) => item.source === 'raw')
  const packaging = choices.filter((item) => item.source === 'packaging')

  function submit(event: FormEvent) {
    event.preventDefault()
    const keptMaterials = materials.filter((item) => item.name.trim())
    const keptEquipment = equipmentLines.filter((item) => item.name.trim())
    const keptCqa = cqaLines.filter((item) => item.name.trim() && item.stage.trim())
    if (section === 'material' && !keptMaterials.length) {
      setError('Choose at least one material from Raw Material or Packaging Material.')
      return
    }
    if (section === 'material' && !cma.trim()) {
      setError('Enter the Critical Material Attribute.')
      return
    }
    if (section === 'equipment' && !keptEquipment.length) {
      setError('Choose equipment from the Equipment list.')
      return
    }
    if (section === 'equipment' && keptEquipment.some((item) => !item.cpp.trim())) {
      setError('Enter the Critical Process Parameter for each selected equipment.')
      return
    }
    if (section === 'cqa' && !keptCqa.length) {
      setError('Choose at least one Critical Quality Attribute for this step.')
      return
    }
    const base = initial ?? emptyDraft()
    onSave({
      ...base,
      material: '',
      cma: cma.trim(),
      cmaKind,
      equipment: '',
      cpp: '',
      stage: keptCqa[0]?.stage ?? stage,
      cqa: '',
      materials: section === 'material' ? keptMaterials : base.materials,
      equipmentLines: section === 'equipment' ? keptEquipment : base.equipmentLines,
      cqaLines: section === 'cqa' ? keptCqa : base.cqaLines,
    })
  }

  function toggleMaterial(name: string, source: ControlMaterialLine['source']) {
    setMaterials((current) => current.some((item) => sameMaterial(item, name, source))
      ? current.filter((item) => !sameMaterial(item, name, source))
      : [...current, { name, source, qty: '', unit: '' }])
  }

  function updateMaterial(name: string, source: ControlMaterialLine['source'], patch: Partial<ControlMaterialLine>) {
    setMaterials((current) => current.map((item) => sameMaterial(item, name, source) ? { ...item, ...patch } : item))
  }

  function toggleEquipment(name: string) {
    setEquipmentLines((current) => current.some((item) => item.name.toLowerCase() === name.toLowerCase())
      ? current.filter((item) => item.name.toLowerCase() !== name.toLowerCase())
      : [...current, { name, cpp: '' }])
  }

  function toggleCqa(name: string) {
    if (!stage) return
    setCqaLines((current) => current.some((item) => sameCqa(item, stage, name))
      ? current.filter((item) => !sameCqa(item, stage, name))
      : [...current, { stage, name }])
  }

  const title = section === 'material' ? 'Material' : section === 'equipment' ? 'Equipment' : 'CQA'
  const stepLabel = [step?.trim() ? `Step ${step.trim()}` : '', procedure?.trim() ?? ''].filter(Boolean).join(' · ')

  return (
    <form className="eq-profile-dialog eq-batch-dialog eq-strategy-dialog" role="dialog" aria-label={title} onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <h2>{title}</h2>
      {stepLabel ? <p className="eq-strategy-context">These entries belong to <strong>{stepLabel}</strong>.</p> : null}
      {section === 'material' ? (
        <>
          <fieldset className="eq-strategy-groups">
            <MaterialGroup title="Raw Material" icon={<Package size={iconSize.xs} strokeWidth={iconStroke} aria-hidden />} choices={raw} selected={materials} onToggle={toggleMaterial} onChange={updateMaterial} />
            <MaterialGroup title="Packaging Material" icon={<Package size={iconSize.xs} strokeWidth={iconStroke} aria-hidden />} choices={packaging} selected={materials} onToggle={toggleMaterial} onChange={updateMaterial} />
          </fieldset>
          <p className="eq-report-note">{materials.length} material{materials.length === 1 ? '' : 's'} selected for this step. Quantity and unit are optional.</p>
          <label>
            <span className="eq-field-label">
              CMA
              <Tooltip title={CMA_HELP}>
                <button type="button" className="eq-field-info" aria-label="Help for CMA">
                  <CircleHelp size={iconSize.xs} aria-hidden />
                </button>
              </Tooltip>
            </span>
            <input aria-label="CMA" value={cma} onChange={(event) => setCma(event.target.value)} />
          </label>
          <fieldset className="eq-parameter-kind">
            <legend>CMA result type</legend>
            <div className="eq-parameter-kind-options" role="radiogroup" aria-label="CMA result type">
              <label className={cmaKind === 'qualitative' ? 'is-selected' : undefined}>
                <input type="radio" name="cma-kind" checked={cmaKind === 'qualitative'} onChange={() => setCmaKind('qualitative')} />
                <Type aria-hidden="true" />
                <span className="eq-parameter-kind-copy">
                  <span>Qualitative</span>
                  <small>Observed only</small>
                </span>
              </label>
              <label className={cmaKind === 'quantitative' ? 'is-selected' : undefined}>
                <input type="radio" name="cma-kind" checked={cmaKind === 'quantitative'} onChange={() => setCmaKind('quantitative')} />
                <LineChart aria-hidden="true" />
                <span className="eq-parameter-kind-copy">
                  <span>Quantitative</span>
                  <small>Measured and trended</small>
                </span>
              </label>
            </div>
          </fieldset>
        </>
      ) : null}
      {section === 'equipment' ? (
        <>
          <fieldset className="eq-strategy-groups">
            <legend><Factory size={iconSize.xs} strokeWidth={iconStroke} aria-hidden /> Equipment</legend>
            {equipment.length ? equipment.map((name) => {
              const line = equipmentLines.find((item) => item.name.toLowerCase() === name.toLowerCase())
              const id = fieldId('control-equipment', name)
              return (
                <div key={name} className={line ? 'eq-strategy-row is-equipment is-selected' : 'eq-strategy-row is-equipment'}>
                  <input id={id} type="checkbox" aria-label={name} checked={Boolean(line)} onChange={() => toggleEquipment(name)} />
                  <label htmlFor={id} className="eq-strategy-name">{name}</label>
                  {line ? (
                    <input
                      aria-label={`CPP for ${name}`}
                      placeholder="CPP"
                      value={line.cpp}
                      onChange={(event) => setEquipmentLines((current) => current.map((item) => item.name === name ? { ...item, cpp: event.target.value } : item))}
                    />
                  ) : null}
                </div>
              )
            }) : <p className="eq-strategy-empty">No equipment is entered for this product yet.</p>}
          </fieldset>
          <p className="eq-report-note">Select each equipment used at this step and enter its Critical Process Parameter.</p>
        </>
      ) : null}
      {section === 'cqa' ? (
        <>
          <fieldset className="eq-strategy-stages" role="radiogroup" aria-label="CQA stage">
            <legend><FlaskConical size={iconSize.xs} strokeWidth={iconStroke} aria-hidden /> CQA stage</legend>
            {[...ANALYTICAL_STAGES, 'Other'].map((choice) => (
              <button key={choice} type="button" className={stageChoice === choice ? 'is-selected' : undefined} aria-pressed={stageChoice === choice} onClick={() => setStageChoice(choice)}>
                {choice}
              </button>
            ))}
          </fieldset>
          {stageChoice === 'Other' ? (
            <label>
              Other stage
              <input aria-label="Other stage" value={stageOther} placeholder="Specify the stage" onChange={(event) => setStageOther(event.target.value)} />
            </label>
          ) : null}
          {cqaLines.length ? (
            <div className="eq-strategy-picks" aria-label="Selected CQAs">
              {cqaLines.map((item) => (
                <button key={`${item.stage}:${item.name}`} type="button" onClick={() => setCqaLines((current) => current.filter((entry) => !sameCqa(entry, item.stage, item.name)))}>
                  {item.name} ({item.stage}) <X size={12} aria-hidden />
                </button>
              ))}
            </div>
          ) : null}
          <fieldset className="eq-strategy-groups">
            <legend>CQA</legend>
            {stageCqas.length ? stageCqas.map((item) => {
              const checked = cqaLines.some((entry) => sameCqa(entry, stage, item.name))
              const id = fieldId('control-cqa', `${item.stage}-${item.name}`)
              return (
                <div key={`${item.stage}:${item.name}`} className={checked ? 'eq-strategy-row is-selected' : 'eq-strategy-row'}>
                  <input id={id} type="checkbox" aria-label={item.name} checked={checked} onChange={() => toggleCqa(item.name)} />
                  <label htmlFor={id} className="eq-strategy-name">{item.name}</label>
                </div>
              )
            }) : <p className="eq-strategy-empty">{stage ? 'This stage has no parameters yet.' : 'Choose a stage first.'}</p>}
          </fieldset>
          <p className="eq-report-note">Select every Critical Quality Attribute that this step must meet. You can add parameters from more than one stage.</p>
        </>
      ) : null}
      <datalist id="control-strategy-units">
        {UNITS.map((unit) => <option key={unit} value={unit} />)}
      </datalist>
      {error ? <p className="eq-banner" role="alert">{error}</p> : null}
      <div className="eq-profile-dialog-actions">
        <button type="button" className="eq-batch-cancel" onClick={onCancel}><X aria-hidden="true" /> Cancel</button>
        <button type="submit" className="eq-batch-save"><Check aria-hidden="true" /> Save</button>
      </div>
    </form>
  )
}

function MaterialGroup({ title, icon, choices, selected, onToggle, onChange }: {
  title: string
  icon: ReactNode
  choices: { name: string; source: ControlMaterialLine['source'] }[]
  selected: ControlMaterialLine[]
  onToggle: (name: string, source: ControlMaterialLine['source']) => void
  onChange: (name: string, source: ControlMaterialLine['source'], patch: Partial<ControlMaterialLine>) => void
}) {
  return (
    <fieldset className="eq-strategy-group">
      <legend>{icon} {title}</legend>
      {choices.length ? choices.map((choice) => {
        const line = selected.find((item) => sameMaterial(item, choice.name, choice.source))
        const id = fieldId('control-material', `${choice.source}-${choice.name}`)
        return (
          <div key={`${choice.source}:${choice.name}`} className={line ? 'eq-strategy-row is-selected' : 'eq-strategy-row'}>
            <input id={id} type="checkbox" aria-label={choice.name} checked={Boolean(line)} onChange={() => onToggle(choice.name, choice.source)} />
            <label htmlFor={id} className="eq-strategy-name">{choice.name}</label>
            {line ? (
              <>
                <input aria-label={`Quantity for ${choice.name}`} inputMode="decimal" placeholder="Qty" value={line.qty} onChange={(event) => onChange(choice.name, choice.source, { qty: event.target.value })} />
                <input aria-label={`Unit for ${choice.name}`} list="control-strategy-units" placeholder="UoM" value={line.unit} onChange={(event) => onChange(choice.name, choice.source, { unit: event.target.value })} />
              </>
            ) : null}
          </div>
        )
      }) : <p className="eq-strategy-empty">None entered yet.</p>}
    </fieldset>
  )
}

function fieldId(prefix: string, value: string): string {
  return `${prefix}-${value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}

function sameMaterial(item: ControlMaterialLine, name: string, source: ControlMaterialLine['source']): boolean {
  return item.source === source && item.name.toLowerCase() === name.toLowerCase()
}

function sameCqa(item: ControlCqaLine, stage: string, name: string): boolean {
  return item.stage.toLowerCase() === stage.toLowerCase() && item.name.toLowerCase() === name.toLowerCase()
}

function withCurrent(names: string[], current: string[]): string[] {
  const extra = current.filter((item) => item.trim() && !names.some((name) => name.toLowerCase() === item.toLowerCase()))
  return [...extra, ...names]
}

function initialStage(lines: ControlCqaLine[], stage: string): string {
  const value = (lines[0]?.stage || stage).trim()
  if (!value) return 'Bulk'
  return ANALYTICAL_STAGES.find((item) => item.toLowerCase() === value.toLowerCase()) ?? 'Other'
}

function initialOther(lines: ControlCqaLine[], stage: string): string {
  const value = (lines[0]?.stage || stage).trim()
  if (!value || ANALYTICAL_STAGES.some((item) => item.toLowerCase() === value.toLowerCase())) return ''
  return value
}

function emptyDraft(): ControlStrategyLink {
  return {
    material: '',
    cma: '',
    cmaKind: 'qualitative',
    equipment: '',
    cpp: '',
    stage: '',
    cqa: '',
    materials: [],
    equipmentLines: [],
    cqaLines: [],
  }
}
