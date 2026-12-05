import SolverWorker from '../workers/solver.worker?worker&inline'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import type { SaveSlot } from '@/domain/save'
import type {
  MatchStrategy,
  StackingOverflowPolicy,
  SolveInput,
  SolveProgress,
  SolveResult,
  SolveTarget,
  SolvedBuild,
  SolverRequest,
  SolverResponse,
} from '@/domain/solver/types'
import { resolveVessel, vesselSlots } from '@/domain/vessel/eligibility'
import { excludeDeadlyCurses } from '@/features/auto-builder/deadly-curses'
import { RelaxationSuggestions } from '@/features/auto-builder/relaxation-suggestions'
import { suggestedRelaxations, type Relaxation } from '@/features/auto-builder/relaxations'
import { RequiredRelics } from '@/features/auto-builder/required-relics'
import { SolutionCard } from '@/features/auto-builder/solution-card'
import { SolverTabs } from '@/features/auto-builder/solver-tabs'
import {
  emptyTarget,
  hasUnknownEffectRule,
  TargetEditor,
  type SearchTarget,
} from '@/features/auto-builder/targets'
import { ConfirmDialog } from '@/features/controls/confirm-dialog'
import { Select } from '@/features/controls/select'
import { evaluateBuildUiSummary } from '@/features/effects/stack-meta'
import { HeroPicker } from '@/features/heroes/hero-picker'
import { heroPortrait } from '@/features/heroes/portraits'
import { EffectPicker } from '@/features/inventory/effect-picker'
import { planningAccess } from '@/features/manual-builder/access'
import { vesselOptions, type Planner } from '@/features/manual-builder/planner'
import { useBossPortrait } from '@/features/reference/boss-portraits'
import { heroLabel, vesselLabel } from '@/i18n/labels'
import '@/features/auto-builder/page.css'

interface AutoBuilderProps {
  slot: SaveSlot
  planner: Planner
  conditions: Readonly<Record<string, boolean>>
  initialBoss?: { id?: string; name: string; effectIds: readonly number[] }
  initialRequiredIds?: readonly string[]
  initialConditionTab?: 'targets' | 'required' | 'advanced'
  /** Preview against the original document and pending edits. Update the callback when they change. */
  getNativeAddError?: (build: Build) => string | null
  onApply: (build: Build) => void
  onSaveDraft?: (name: string, build: Build) => boolean
  onManual: () => void
}

const stateLabels: Record<SolveResult['status'], string> = {
  exact: '搜索完成',
  'no-solution': '当前规则和范围内没有符合条件的方案',
  timeout: '已到达搜索时间上限',
  cancelled: '已取消 · 部分结果',
  invalid: '请检查求解条件',
  error: '求解出错',
}
const resultTone: Record<SolveResult['status'], string> = {
  exact: 'success',
  'no-solution': 'warning',
  timeout: 'warning',
  cancelled: 'warning',
  invalid: 'error',
  error: 'error',
}
const conditionLabels: Readonly<Record<string, string>> = {
  'night-invader-defeated': '已击败黑夜入侵者',
}
type SolverView = 'conditions' | 'results'
const conditionTabs = [
  { id: 'targets', label: '目标词条' },
  { id: 'required', label: '必带遗物' },
  { id: 'advanced', label: '高级设置' },
] as const
type ConditionTab = (typeof conditionTabs)[number]['id']

const optionalInteger = (value: string) => (value === '' ? undefined : Number(value))

interface CurrentDeepSlots {
  heroId: number
  vesselId: number
  assignments: readonly (string | null)[]
}

function resultBuild(solved: Build, currentDeep: CurrentDeepSlots | undefined): Build {
  const slotCount = solved.mode === 'normal' ? 3 : 6
  const sameDestination =
    currentDeep?.heroId === solved.heroId && currentDeep.vesselId === solved.vesselId
  const hiddenAssignments = sameDestination ? currentDeep.assignments : undefined
  return {
    ...solved,
    orderedSlotAssignments: Array.from({ length: 6 }, (_, index) =>
      index < slotCount
        ? (solved.orderedSlotAssignments[index] ?? null)
        : (hiddenAssignments?.[index - slotCount] ?? null),
    ),
  }
}

function HeroSwitchDialog({
  heroId,
  onChoose,
}: {
  heroId: number
  onChoose: (choice: string) => void
}) {
  const headingId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const keepConditions = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    keepConditions.current?.focus()
    // The page stays mounted across navigation, including browser history changes.
    const closeOnNavigation = () => element.close()
    window.addEventListener('popstate', closeOnNavigation)
    return () => window.removeEventListener('popstate', closeOnNavigation)
  }, [])

  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onClose={(event) => onChoose(event.currentTarget.returnValue)}
    >
      <h3 id={headingId}>切换到{heroLabel(heroId)}？</h3>
      <p id={descriptionId}>是否清空已选的目标词条和必带遗物？两项选择都会切换角色。</p>
      <form method="dialog" className="actions">
        <button type="submit" value="clear">
          是，清空条件
        </button>
        <button ref={keepConditions} type="submit" value="keep" className="primary">
          否，保留条件
        </button>
      </form>
    </dialog>
  )
}

export function AutoBuilder({
  slot,
  planner,
  conditions,
  initialBoss,
  initialRequiredIds = [],
  initialConditionTab = 'targets',
  getNativeAddError,
  onApply,
  onSaveDraft,
  onManual,
}: AutoBuilderProps) {
  const { build, locks } = planner
  const [heroId, setHeroId] = useState(build.heroId)
  const [requestedHero, setRequestedHero] = useState<number>()
  const [pendingApply, setPendingApply] = useState<{ solved: Build; changes: string[] }>()
  const [savedSolutionKeys, setSavedSolutionKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedSolutions, setExpandedSolutions] = useState<Readonly<Record<string, boolean>>>({})
  const [onlyZeroCurse, setOnlyZeroCurse] = useState(false)
  const [onlyNoConflict, setOnlyNoConflict] = useState(false)
  const [resultVesselFilter, setResultVesselFilter] = useState('all')
  const heroFields = useRef<HTMLFieldSetElement>(null)
  const access = useMemo(() => planningAccess(slot), [slot])
  const [mode, setMode] = useState<Build['mode']>(() =>
    access.deepState === 'unlocked' ? 'deep' : 'normal',
  )
  const [vesselScope, setVesselScope] = useState('all')
  const [targets, setTargets] = useState<SearchTarget[]>(() => {
    if (!initialBoss?.effectIds.length) return [emptyTarget()]
    return [...new Set(initialBoss.effectIds)].map((id) => ({
      ...emptyTarget(),
      effects: [id],
      min: '0',
      prefer: '1',
      basis: hasUnknownEffectRule(id, 'positive') ? 'raw' : 'effective',
    }))
  })
  const first = targets[0]
  const onlyBlankTarget =
    targets.length === 1 &&
    first.effects.length === 0 &&
    first.polarity === 'positive' &&
    !first.explicitBasis &&
    !first.exclude &&
    first.min === '1' &&
    !first.max &&
    !first.prefer &&
    !first.avoid
  const activeTargets = onlyBlankTarget ? [] : targets
  const [requiredIds, setRequiredIds] = useState<string[]>(() => [...initialRequiredIds])
  const [scenario, setScenario] = useState(conditions)
  const [overflowPolicy, setOverflowPolicy] = useState<StackingOverflowPolicy>('warn')
  const [excludeHighRisk, setExcludeHighRisk] = useState(false)
  const [banCurses, setBanCurses] = useState(false)
  const [curseWeight, setCurseWeight] = useState('1')
  const [wasteWeight, setWasteWeight] = useState('0')
  const [matchStrategy, setMatchStrategy] = useState<MatchStrategy>('coverage')
  const [k, setK] = useState<SolveInput['k']>(20)
  const [budgetSeconds, setBudgetSeconds] = useState('60')
  const [running, setRunning] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [outcome, setOutcome] = useState<SolveResult>()
  const [progress, setProgress] = useState<SolveProgress>()
  const [notice, setNotice] = useState('')
  const [newTargetId, setNewTargetId] = useState<string>()
  const formId = useId()
  const conditionTabsId = useId()
  const strategyHelpId = useId()
  const [view, setView] = useState<SolverView>('conditions')
  const [conditionTab, setConditionTab] = useState<ConditionTab>(initialConditionTab)
  const panels = useRef<HTMLDivElement>(null)
  const { heroId: currentHeroId, vesselId: currentVesselId } = build
  const [deepSlot1, deepSlot2, deepSlot3] = build.orderedSlotAssignments.slice(3, 6)
  const currentDeepSlots = useMemo<CurrentDeepSlots>(
    () => ({
      heroId: currentHeroId,
      vesselId: currentVesselId,
      assignments: [deepSlot1 ?? null, deepSlot2 ?? null, deepSlot3 ?? null],
    }),
    [currentHeroId, currentVesselId, deepSlot1, deepSlot2, deepSlot3],
  )
  const retainedDeepSlots = mode === 'normal' ? currentDeepSlots : undefined
  const results = (outcome ?? progress)?.results ?? []
  const preflight = useMemo(() => {
    if (!getNativeAddError || !outcome?.results.length) return
    return {
      check: getNativeAddError,
      builds: outcome.results.map((solution) => resultBuild(solution.build, retainedDeepSlots)),
    }
  }, [getNativeAddError, outcome, retainedDeepSlots])
  const [checked, setChecked] = useState<{
    preflight: NonNullable<typeof preflight>
    errors: readonly (string | null)[]
  }>()
  useEffect(() => {
    if (!preflight) return
    const errors: (string | null)[] = []
    const cache = new Map<string, string | null>()
    // Check completed results in search order, yielding between batches for large inventories.
    const checkBatch = () => {
      const deadline = performance.now() + 8
      do {
        const candidate = preflight.builds[errors.length]
        const key = JSON.stringify(candidate)
        let error = cache.get(key)
        if (error === undefined) {
          try {
            error = preflight.check(candidate)
          } catch {
            error = '未能完成预检，请重新导入存档后重试。'
          }
          cache.set(key, error)
        }
        errors.push(error)
      } while (errors.length < preflight.builds.length && performance.now() < deadline)
      setChecked({ preflight, errors: [...errors] })
      if (errors.length < preflight.builds.length) timer = setTimeout(checkBatch, 0)
    }
    let timer = setTimeout(checkBatch, 0)
    return () => clearTimeout(timer)
  }, [preflight])
  const active = useRef<
    { worker: Worker; requestId: string; timer: ReturnType<typeof setTimeout> } | undefined
  >(undefined)
  useEffect(
    () => () => {
      if (active.current) {
        clearTimeout(active.current.timer)
        active.current.worker.terminate()
        active.current = undefined
      }
    },
    [],
  )

  const heroState = access.heroState(heroId)
  const sameHero = heroId === build.heroId
  const slotCount = mode === 'normal' ? 3 : 6
  const locksApply = sameHero && locks.length > 0
  const visibleLocks = locksApply ? locks.filter((index) => index < slotCount) : []
  const manualVesselId = sameHero ? build.vesselId : 0
  const scope = locksApply ? String(build.vesselId) : vesselScope
  const hiddenDeepFilled = retainedDeepSlots?.assignments.some(Boolean) ?? false
  const allVessels = useMemo(
    () =>
      vesselOptions(slot, heroId, manualVesselId).flatMap((id) => {
        const definition = gameRules.vessels.get(id)
        if (!definition || access.vesselState(heroId, id) !== 'unlocked') return []
        const vessel = resolveVessel(definition, {
          heroId,
          vesselUnlockState: 'unlocked',
          deepUnlockState: access.deepState,
        })
        const slots = vesselSlots(vessel, mode)
        return slots.length === slotCount && slots.every((item) => item.unlockState === 'unlocked')
          ? [vessel]
          : []
      }),
    [access, heroId, manualVesselId, mode, slot, slotCount],
  )
  const searched = useMemo(
    () => allVessels.filter((vessel) => scope === 'all' || String(vessel.vesselId) === scope),
    [allVessels, scope],
  )
  const searchedById = useMemo(
    () => new Map(searched.map((vessel) => [vessel.vesselId, vessel])),
    [searched],
  )
  const candidateSlots = useMemo(
    () => searched.flatMap((vessel) => vesselSlots(vessel, mode)),
    [mode, searched],
  )
  const instanceById = useMemo(
    () => new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic])),
    [slot.relics],
  )
  const effectOptions = useMemo(() => relicEffectOptions(slot.relics), [slot.relics])
  const deepOnlyEffects = useMemo(() => {
    const ordinary = { positive: new Set<number>(), negative: new Set<number>() }
    const deep = { positive: new Set<number>(), negative: new Set<number>() }
    for (const relic of slot.relics) {
      if (relic.kind === 'unknown') continue
      const sets = relic.kind === 'deep' ? deep : ordinary
      relic.positiveEffects.forEach((id) => sets.positive.add(id))
      relic.negativeEffects.forEach((id) => sets.negative.add(id))
    }
    for (const polarity of ['positive', 'negative'] as const)
      for (const id of ordinary[polarity]) deep[polarity].delete(id)
    return deep
  }, [slot.relics])
  const deepOnlyTarget =
    mode === 'normal'
      ? targets.findIndex(
          (target) =>
            !target.exclude &&
            Number(target.min) > 0 &&
            target.effects.length > 0 &&
            target.effects.every((id) => deepOnlyEffects[target.polarity].has(id)),
        )
      : -1
  const scenarioOptions = useMemo(
    () => [
      ...new Set(
        targets
          .filter((target) => target.basis === 'effective' && !target.exclude)
          .flatMap((target) =>
            target.effects.flatMap((id) => gameRules.effects.get(id)?.conditions ?? []),
          ),
      ),
    ],
    [targets],
  )

  function selectView(next: SolverView) {
    setView(next)
    const tab = document.getElementById(formId + '-tab-' + next)
    tab?.focus({ preventScroll: true })
    const toolbar = tab?.closest('.solver-toolbar')
    if (panels.current && toolbar) {
      const offset =
        panels.current.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom
      if (offset < 0) window.scrollBy({ top: offset - 8 })
    }
  }

  function selectConditionTab(next: ConditionTab) {
    setConditionTab(next)
    document.getElementById(conditionTabsId + '-tab-' + next)?.focus()
  }

  function validateFields(form: HTMLFormElement) {
    const invalid = form.querySelector<HTMLInputElement>('input:invalid')
    if (!invalid) return true

    // The browser can display its validation message after the owning panel is visible.
    const invalidSection = invalid
      .closest('[data-condition-tab]')
      ?.getAttribute('data-condition-tab')
    const tab = conditionTabs.find(({ id }) => id === invalidSection)
    if (tab && tab.id !== conditionTab) flushSync(() => setConditionTab(tab.id))
    const closedDrawer = invalid.closest<HTMLElement>(
      ".target-row-card[data-advanced-open='false']",
    )
    const drawerToggle = closedDrawer?.querySelector<HTMLButtonElement>('.target-adv-toggle')
    if (drawerToggle) flushSync(() => drawerToggle.click())
    invalid.reportValidity()
    invalid.focus()
    return false
  }

  function clearResult() {
    setOutcome(undefined)
    setProgress(undefined)
    setNotice('')
    setSavedSolutionKeys(new Set())
    setExpandedSolutions({})
    setOnlyZeroCurse(false)
    setOnlyNoConflict(false)
    setResultVesselFilter('all')
  }

  function changeHero(id: number) {
    setHeroId(id)
    setVesselScope('all')
    clearResult()
  }

  function requestHero(id: number) {
    if (id === heroId) return
    if (targets.some((target) => target.effects.length > 0) || requiredIds.length > 0) {
      setRequestedHero(id)
      return false as const
    }
    changeHero(id)
  }

  function answerHeroSwitch(choice: string) {
    setRequestedHero(undefined)
    if (requestedHero === undefined || (choice !== 'clear' && choice !== 'keep')) return
    if (choice === 'clear') {
      setTargets([emptyTarget()])
      setNewTargetId(undefined)
      setRequiredIds([])
    }
    changeHero(requestedHero)
    heroFields.current
      ?.querySelector<HTMLInputElement>(`input[type="radio"][value="${requestedHero}"]`)
      ?.focus({ preventScroll: true })
  }

  function updateRequired(ids: string[]) {
    setRequiredIds(ids)
    clearResult()
  }

  function relax(change: Relaxation) {
    if (change.kind === 'review-locks') {
      onManual()
      return
    }
    if (change.kind === 'all-vessels') setVesselScope('all')
    if (change.kind === 'allow-curses') setBanCurses(false)
    if (change.kind === 'drop-required') {
      setRequiredIds((ids) => ids.filter((id) => id !== change.instanceId))
    }
    if (change.kind === 'target') {
      setTargets((items) =>
        items.map((target, index) =>
          index === change.index ? { ...target, ...change.patch } : target,
        ),
      )
    }
    setConditionTab(
      change.kind === 'target'
        ? 'targets'
        : change.kind === 'drop-required'
          ? 'required'
          : 'advanced',
    )
    clearResult()
    setNotice('已调整条件，请重新生成方案。')
    selectView('conditions')
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!searched.length || !slot.relics.length || heroState !== 'unlocked' || active.current)
      return
    if (!validateFields(event.currentTarget)) return
    clearResult()
    const missingTarget = activeTargets.findIndex((target) => !target.effects.length)
    if (missingTarget !== -1) {
      selectConditionTab('targets')
      setNotice(`请选择目标 ${missingTarget + 1} 的词条。`)
      return
    }
    const constraints: SolveTarget[] = activeTargets.map((target) => ({
      selector: { polarity: target.polarity, effectIds: target.effects },
      basis: target.basis,
      min: optionalInteger(target.min),
      max: optionalInteger(target.max),
      preferWeight: optionalInteger(target.prefer),
      avoidWeight: optionalInteger(target.avoid),
      excludeRaw: target.exclude,
    }))
    if (excludeHighRisk) constraints.push(excludeDeadlyCurses)
    if (
      constraints.some(
        (target) => target.min !== undefined && target.max !== undefined && target.min > target.max,
      )
    ) {
      selectConditionTab('targets')
      setNotice('最少次数必须小于或等于最多次数。')
      return
    }
    const input: SolveInput = {
      sourceSaveFingerprint: build.sourceSaveFingerprint,
      slotId: slot.slotId,
      heroId,
      heroUnlockState: heroState,
      mode,
      relics: slot.relics,
      vessels: searched,
      dataVersion: gameRules.dataVersion,
      definitions: [...gameRules.effects.values()],
      verifiedStackGroups: gameRules.verifiedStackGroups,
      contextConditions: Object.fromEntries(
        scenarioOptions
          .filter((key) => Object.hasOwn(scenario, key))
          .map((key) => [key, scenario[key]]),
      ),
      requiredInstanceIds: requiredIds,
      targets: constraints,
      stackingOverflowPolicy: overflowPolicy,
      locks: visibleLocks.flatMap((index) => {
        const vessel = searchedById.get(build.vesselId)
        const target = vessel && vesselSlots(vessel, mode)[index]
        const stableInstanceId = build.orderedSlotAssignments[index]
        return target && stableInstanceId
          ? [{ vesselId: build.vesselId, slotId: target.id, stableInstanceId }]
          : []
      }),
      banCurses,
      curseWeight: Number(curseWeight),
      wasteWeight: Number(wasteWeight),
      matchStrategy,
      k,
      budgetMs: Number(budgetSeconds) * 1000,
    }
    const requestId = crypto.randomUUID()
    let worker: Worker
    try {
      worker = new SolverWorker()
    } catch {
      setNotice('无法启动浏览器求解线程。')
      return
    }
    const complete = () => {
      if (active.current?.requestId !== requestId) return false
      clearTimeout(active.current.timer)
      worker.terminate()
      active.current = undefined
      setRunning(false)
      setCancelling(false)
      return true
    }
    let latest: SolveProgress = {
      results: [],
      statistics: {
        elapsedMs: 0,
        examinedVessels: 0,
        plannedVessels: input.vessels.length,
        nodes: 0,
        leaves: 0,
        pruned: 0,
      },
    }
    const startedAt = performance.now()
    const fail = (status: 'timeout' | 'error') => {
      if (complete()) {
        setOutcome({
          ...latest,
          statistics: { ...latest.statistics, elapsedMs: performance.now() - startedAt },
          status,
          diagnostics:
            status === 'error'
              ? [{ code: 'runtime-error', message: '浏览器求解线程意外中断，可以重试。' }]
              : [],
        })
      }
    }
    const timer = setTimeout(() => fail('timeout'), input.budgetMs + 5000)
    active.current = { worker, requestId, timer }
    worker.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
      if (active.current?.requestId !== data.requestId) return
      if (data.type === 'progress') {
        latest = data.progress
        setProgress(latest)
      } else if (complete()) {
        setOutcome(data.result)
        setProgress(data.result)
      }
    }
    worker.onerror = () => fail('error')
    worker.onmessageerror = () => fail('error')
    setRunning(true)
    selectView('results')
    try {
      worker.postMessage({ type: 'solve', requestId, input } satisfies SolverRequest)
    } catch {
      fail('error')
    }
  }

  function cancel() {
    const task = active.current
    if (!task) return
    setCancelling(true)
    task.worker.postMessage({ type: 'cancel', requestId: task.requestId } satisfies SolverRequest)
  }

  function apply({ build: solved, dataVersion }: SolvedBuild, planned: Build) {
    const selectedVessel = searchedById.get(solved.vesselId)
    const sameDestination = sameHero && solved.vesselId === build.vesselId
    if (
      dataVersion !== gameRules.dataVersion ||
      !selectedVessel ||
      solved.heroId !== heroId ||
      solved.mode !== mode ||
      solved.orderedSlotAssignments.length !== slotCount ||
      (locksApply && !sameDestination) ||
      validateBuild(solved, {
        sourceSaveFingerprint: build.sourceSaveFingerprint,
        slotId: slot.slotId,
        heroUnlockState: heroState,
        vessel: selectedVessel,
        relics: slot.relics,
      }).length > 0 ||
      visibleLocks.some(
        (index) => solved.orderedSlotAssignments[index] !== build.orderedSlotAssignments[index],
      )
    ) {
      setNotice('方案的来源、槽位或锁定条件已经变化，请重新求解。')
      return
    }
    if (!sameDestination && (hiddenDeepFilled || locks.length > 0)) {
      const changes = [
        ...(hiddenDeepFilled ? ['清空当前配装的深夜槽'] : []),
        ...(locks.length ? [`移除当前配装的 ${locks.length} 个锁位`] : []),
      ]
      setPendingApply({ solved: planned, changes })
      return
    }

    onApply(planned)
  }
  const stats = (outcome ?? progress)?.statistics
  const diagnosticDetails = outcome?.diagnostics.map((diagnostic, index) => {
    const position = diagnostic.slotId?.match(/^(normal|deep)-(\d+)$/)
    const target =
      diagnostic.targetIndex === undefined ? undefined : targets[diagnostic.targetIndex]
    const context = [
      diagnostic.vesselId === undefined ? undefined : vesselLabel(diagnostic.vesselId),
      position
        ? `${position[1] === 'deep' ? '深夜槽' : '普通槽'} ${position[2]}`
        : diagnostic.slotId,
      target && `目标 ${diagnostic.targetIndex! + 1}`,
    ].filter(Boolean)
    return (
      <div className="notice search-diagnostic" key={index}>
        {!!context.length && <strong>{context.join(' · ')}</strong>}
        <p>{diagnostic.message}</p>
      </div>
    )
  })
  const activePortrait = heroPortrait(heroId)
  const initialBossPortrait = useBossPortrait(initialBoss?.id)
  const configuredTargetCount = targets.filter((target) => target.effects.length > 0).length
  const advancedCustomCount =
    (banCurses ? 1 : 0) +
    (matchStrategy !== 'coverage' ? 1 : 0) +
    (vesselScope !== 'all' && !locksApply ? 1 : 0) +
    (curseWeight !== '1' ? 1 : 0) +
    (wasteWeight !== '0' ? 1 : 0) +
    (budgetSeconds !== '60' ? 1 : 0) +
    (k !== 20 ? 1 : 0)
  const solutionConflicts = useMemo(
    () =>
      results.map((solution) => {
        const summary = evaluateBuildUiSummary(
          solution.build.orderedSlotAssignments.map((id, slotIndex) => ({
            slotIndex,
            label: slotIndex < 3 ? `普通槽 ${slotIndex + 1}` : `深夜槽 ${slotIndex - 2}`,
            shortLabel: slotIndex < 3 ? `普${slotIndex + 1}` : `深${slotIndex - 2}`,
            occupied: id !== null,
            relic: id ? instanceById.get(id) : undefined,
          })),
          solution.build.heroId,
        )
        return summary.verifiedOverflowTotal + summary.provisionalOverflowTotal
      }),
    [instanceById, results],
  )
  const conditionTabItems = [
    {
      id: 'targets' as const,
      label: (
        <>
          目标词条
          {configuredTargetCount > 0 && (
            <span className="tab-badge" aria-hidden="true">
              {configuredTargetCount}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'required' as const,
      label: (
        <>
          必带遗物
          {requiredIds.length > 0 && (
            <span className="tab-badge" data-tone="brass" aria-hidden="true">
              {requiredIds.length}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'advanced' as const,
      label: (
        <>
          高级设置
          {advancedCustomCount > 0 && (
            <span className="tab-badge" aria-hidden="true">
              {advancedCustomCount}
            </span>
          )}
        </>
      ),
    },
  ]
  return (
    <>
      <header className="page-header">
        <div className="page-header-row">
          <div className="page-header-hero">
            {activePortrait && (
              <span className="companion-badge" aria-hidden="true">
                <img src={activePortrait} alt="" draggable={false} />
              </span>
            )}
            <div>
              <p className="eyebrow">精确分支定界求解 · {heroLabel(heroId)}</p>
              <h1>智能配装</h1>
              <p className="solver-boss-seed">
                {initialBossPortrait && (
                  <img
                    className="solver-boss-seed-avatar"
                    src={initialBossPortrait}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                  />
                )}
                <span>
                  {initialBoss
                    ? `已从「${initialBoss.name}」图鉴带入推荐目标，可在下方调整。`
                    : '选择角色、目标词条与必带遗物，生成并比较配装方案。'}
                </span>
              </p>
            </div>
          </div>
          <div className="actions">
            <button type="button" onClick={onManual}>
              前往手动配装
            </button>
          </div>
        </div>
      </header>

      <section className="panel hero-bar-panel">
        <fieldset ref={heroFields} className="solver-form" disabled={running}>
          <HeroPicker heroState={access.heroState} value={heroId} onChange={requestHero} />
        </fieldset>
      </section>

      <div className="solver-toolbar">
        <div className="solver-toolbar-controls" role="group" aria-label="智能配装操作">
          <div className="solver-mobile-only">
            <SolverTabs<SolverView>
              id={formId}
              label="智能配装视图"
              tabs={[
                { id: 'conditions', label: '编辑条件' },
                {
                  id: 'results',
                  label: results.length ? `查看方案（${results.length}）` : '查看方案',
                },
              ]}
              selected={view}
              onSelect={selectView}
            />
          </div>
          <div className="solver-toolbar-summary">
            <strong>{heroLabel(heroId)}</strong>
            <span>·</span>
            <span>{mode === 'deep' ? '深夜 6 槽' : '普通 3 槽'}</span>
            <span>·</span>
            <span>{searched.length} 容器</span>
            {configuredTargetCount > 0 && (
              <>
                <span>·</span>
                <span>{configuredTargetCount} 组目标</span>
              </>
            )}
            {requiredIds.length > 0 && (
              <>
                <span>·</span>
                <span>{requiredIds.length} 件必带</span>
              </>
            )}
          </div>
          <div className="solver-quick-rules">
            <button
              type="button"
              aria-pressed={overflowPolicy !== 'warn'}
              disabled={running}
              onClick={() => {
                clearResult()
                setOverflowPolicy(overflowPolicy === 'warn' ? 'penalize' : 'warn')
              }}
            >
              避开不叠加重复
            </button>
            <button
              type="button"
              aria-pressed={excludeHighRisk}
              disabled={running}
              title="屏蔽持续减少血量、闪避后及连续闪避时降低减伤率"
              onClick={() => {
                clearResult()
                setExcludeHighRisk(!excludeHighRisk)
              }}
            >
              屏蔽高危负面
            </button>
            <details className="solver-more-rules">
              <summary aria-label="更多求解规则" title="更多求解规则">
                ⚙
              </summary>
              <div className="solver-rule-drawer">
                <label>
                  <input
                    type="checkbox"
                    checked={overflowPolicy === 'forbid'}
                    disabled={running}
                    onChange={(event) => {
                      clearResult()
                      setOverflowPolicy(event.target.checked ? 'forbid' : 'penalize')
                    }}
                  />{' '}
                  严格排除不叠加重复
                </label>
                <p>
                  按当前收录规则判断。严格模式排除已确定溢出的组合，普通避重复模式每条溢出扣 12 分。
                </p>
              </div>
            </details>
          </div>
          <div className="solver-toolbar-actions">
            {running ? (
              <button type="button" disabled={cancelling} onClick={cancel}>
                {cancelling ? '正在取消' : '取消求解'}
              </button>
            ) : (
              <button
                type="submit"
                form={formId}
                className="primary"
                disabled={heroState !== 'unlocked' || !searched.length || !slot.relics.length}
              >
                生成方案
              </button>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <p role="alert" className="notice solver-notice">
          {notice}
        </p>
      )}

      <div className="solver-panels solver-split" data-active-view={view} ref={panels}>
        <section
          className="panel solver-conditions-panel"
          id={formId + '-panel-conditions'}
          aria-label="配装条件"
        >
          <div className="section-heading">
            <h2>配装条件</h2>
            <span>
              {mode === 'deep' ? '深夜 6 槽' : '普通 3 槽'} · {searched.length} 容器
            </span>
          </div>
          <form id={formId} onSubmit={start} noValidate>
            <fieldset className="solver-form" disabled={running}>
              {locksApply ? (
                <div className="notice lock-banner">
                  <span>
                    手动配装已锁定 {locks.length} 个槽位，搜索限于{vesselLabel(build.vesselId)}。
                    {locks.length > visibleLocks.length &&
                      `其中 ${locks.length - visibleLocks.length} 个深夜槽会保留。`}
                  </span>
                  <button type="button" onClick={onManual}>
                    调整锁位
                  </button>
                </div>
              ) : searched.length > 0 ? (
                <p className="muted solver-scope-caption">
                  搜索范围 · {searched.length} 个已解锁容器
                </p>
              ) : null}
              <div className="solver-quick-bar" aria-label="快捷全局设置">
                <div className="solver-seg" role="group" aria-label="快捷切换配装模式">
                  <button
                    type="button"
                    aria-pressed={mode === 'normal'}
                    onClick={() => {
                      setMode('normal')
                      setVesselScope('all')
                      clearResult()
                    }}
                  >
                    普通 3 槽
                  </button>
                  <button
                    type="button"
                    data-tone="deep"
                    aria-pressed={mode === 'deep'}
                    onClick={() => {
                      setMode('deep')
                      setVesselScope('all')
                      clearResult()
                    }}
                  >
                    深夜 6 槽
                  </button>
                </div>
                <div className="solver-seg" role="group" aria-label="快捷切换匹配策略">
                  <button
                    type="button"
                    aria-pressed={matchStrategy === 'coverage'}
                    onClick={() => {
                      setMatchStrategy('coverage')
                      clearResult()
                    }}
                  >
                    覆盖优先
                  </button>
                  <button
                    type="button"
                    aria-pressed={matchStrategy === 'quantity'}
                    onClick={() => {
                      setMatchStrategy('quantity')
                      clearResult()
                    }}
                  >
                    数量优先
                  </button>
                </div>
              </div>
            </fieldset>
            <div className="solver-condition-tabs">
              <SolverTabs
                id={conditionTabsId}
                label="配装设置"
                tabs={conditionTabItems}
                selected={conditionTab}
                onSelect={selectConditionTab}
              />
            </div>
            <div
              role="tabpanel"
              id={conditionTabsId + '-panel-targets'}
              aria-labelledby={conditionTabsId + '-tab-targets'}
              hidden={conditionTab !== 'targets'}
              data-condition-tab="targets"
            >
              <fieldset className="solver-form" disabled={running}>
                {targets.every((target) => target.effects.length > 0) && (
                  <div className="target-quick-add">
                    <EffectPicker
                      label="快速添加目标词条"
                      hideLabel
                      placeholder="+ 新增独立目标组（各组同时满足，同组备选点行内「+ 备选」）…"
                      options={effectOptions.positive}
                      value=""
                      openOnFocus={false}
                      onChange={(id) => {
                        const effectId = Number(id)
                        const unknown = hasUnknownEffectRule(effectId, 'positive')
                        setTargets((items) => [
                          ...items,
                          {
                            ...emptyTarget(),
                            effects: [effectId],
                            basis: unknown ? 'raw' : 'effective',
                          },
                        ])
                        clearResult()
                      }}
                    />
                  </div>
                )}
                {targets.map((target, index) => (
                  <TargetEditor
                    key={target.id}
                    value={target}
                    index={index}
                    options={effectOptions[target.polarity]}
                    focusOnMount={target.id === newTargetId}
                    onChange={(value) => {
                      setTargets((items) =>
                        items.map((item) => (item.id === target.id ? value : item)),
                      )
                      clearResult()
                    }}
                    onDelete={
                      onlyBlankTarget
                        ? undefined
                        : () => {
                            setTargets((items) =>
                              items.length === 1
                                ? [emptyTarget()]
                                : items.filter((item) => item.id !== target.id),
                            )
                            clearResult()
                          }
                    }
                  />
                ))}
                <div className="target-list-footer">
                  <button
                    type="button"
                    className="target-add-blank quiet"
                    onClick={() => {
                      const target = emptyTarget()
                      setTargets((items) => [...items, target])
                      setNewTargetId(target.id)
                      clearResult()
                    }}
                  >
                    添加目标词条
                  </button>
                  <p className="muted">
                    同组内任一备选命中即算覆盖（点行内「+
                    备选」可同组多选或速加同系列）；不同组之间需同时满足，不叠加词条可直接点「限
                    1」。
                  </p>
                </div>
                {deepOnlyTarget >= 0 && (
                  <div className="notice">
                    目标 {deepOnlyTarget + 1} 的备选词条只见于当前持有的深夜遗物。
                    {access.deepState === 'unlocked' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('deep')
                          clearResult()
                        }}
                      >
                        切换到深夜六槽
                      </button>
                    ) : access.deepState === 'locked' ? (
                      '当前深夜槽尚未解锁。'
                    ) : (
                      '当前存档的深夜槽解锁状态待确认。'
                    )}
                  </div>
                )}
              </fieldset>
            </div>
            <div
              role="tabpanel"
              id={conditionTabsId + '-panel-required'}
              aria-labelledby={conditionTabsId + '-tab-required'}
              hidden={conditionTab !== 'required'}
              data-condition-tab="required"
            >
              <fieldset className="solver-form" disabled={running}>
                <RequiredRelics
                  instanceById={instanceById}
                  ids={requiredIds}
                  slots={candidateSlots}
                  slotId={slot.slotId}
                  active={conditionTab === 'required'}
                  disabled={running}
                  onChange={updateRequired}
                />
              </fieldset>
            </div>
            <div
              role="tabpanel"
              id={conditionTabsId + '-panel-advanced'}
              aria-labelledby={conditionTabsId + '-tab-advanced'}
              hidden={conditionTab !== 'advanced'}
              data-condition-tab="advanced"
            >
              <fieldset className="solver-form" disabled={running} onChange={clearResult}>
                <Select
                  label="匹配策略"
                  value={matchStrategy}
                  aria-describedby={strategyHelpId}
                  onChange={(strategy) => {
                    setMatchStrategy(strategy)
                    clearResult()
                  }}
                  options={[
                    { value: 'coverage', label: '覆盖优先（默认）' },
                    { value: 'quantity', label: '数量优先' },
                  ]}
                />
                <p id={strategyHelpId} className="muted">
                  {matchStrategy === 'coverage'
                    ? '先比较整套覆盖的不同目标组数，再比较每件遗物命中的组数。'
                    : '先比较整套目标词条的原始出现总次数，再比较覆盖组数。'}
                  目标的最少和最多次数均需满足。最少次数或优先权重大于 0
                  的目标参与排序，排除项另行检查。
                </p>
                <div className="form-pair">
                  <Select
                    label="配装模式"
                    value={mode}
                    onChange={(nextMode) => {
                      setMode(nextMode)
                      setVesselScope('all')
                      clearResult()
                    }}
                    options={[
                      { value: 'normal', label: '普通模式' },
                      { value: 'deep', label: '深夜模式' },
                    ]}
                  />
                  {!locksApply && (
                    <Select
                      label="候选容器"
                      value={vesselScope}
                      onChange={(scope) => {
                        setVesselScope(scope)
                        clearResult()
                      }}
                      options={[
                        { value: 'all', label: '全部已确认解锁的容器' },
                        ...allVessels.map(({ vesselId }) => ({
                          value: String(vesselId),
                          label: vesselLabel(vesselId),
                        })),
                      ]}
                    />
                  )}
                  <Select
                    label="结果数量"
                    value={k}
                    onChange={(count) => {
                      setK(count)
                      clearResult()
                    }}
                    options={([10, 20, 50, 100] as const).map((count) => ({
                      value: count,
                      label: `Top ${count}`,
                    }))}
                  />
                  <label>
                    负面词条惩罚
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      required
                      value={curseWeight}
                      onChange={(event) => setCurseWeight(event.target.value)}
                    />
                  </label>
                  <label>
                    浪费惩罚
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      required
                      value={wasteWeight}
                      onChange={(event) => setWasteWeight(event.target.value)}
                    />
                  </label>
                  <label>
                    搜索时间上限（秒）
                    <input
                      type="number"
                      min={1}
                      max={120}
                      required
                      value={budgetSeconds}
                      onChange={(event) => setBudgetSeconds(event.target.value)}
                    />
                  </label>
                </div>
                <label className="check-control">
                  <input
                    type="checkbox"
                    checked={banCurses}
                    onChange={(event) => setBanCurses(event.target.checked)}
                  />
                  禁止全部负面词条
                </label>
                {scenarioOptions.length > 0 && (
                  <p className="muted">按生效次数计算时，可指定战斗中是否触发了以下条件。</p>
                )}
                {scenarioOptions.map((condition) => (
                  <Select
                    key={condition}
                    label={conditionLabels[condition] ?? condition}
                    value={condition in scenario ? String(scenario[condition]) : ''}
                    onChange={(state) => {
                      const next = { ...scenario }
                      if (state === '') delete next[condition]
                      else next[condition] = state === 'true'
                      setScenario(next)
                      clearResult()
                    }}
                    options={[
                      { value: '', label: '触发状态未知' },
                      { value: 'true', label: '已触发' },
                      { value: 'false', label: '未触发' },
                    ]}
                  />
                ))}
              </fieldset>
            </div>
          </form>
          {(!searched.length || heroState !== 'unlocked') && (
            <p className="notice">
              {heroState !== 'unlocked'
                ? '所选角色尚未确认解锁。'
                : mode === 'deep'
                  ? '所选范围内没有已确认解锁深夜槽的容器。'
                  : '所选范围内没有可规划的已解锁容器。'}
            </p>
          )}
          {!slot.relics.length && <p className="notice">此存档槽没有可用于配装的遗物。</p>}
        </section>
        <section
          className="panel panel-altar solution-panel"
          id={formId + '-panel-results'}
          aria-label="求解结果"
          tabIndex={0}
        >
          <div className="section-heading solution-results-heading">
            <h2>求解结果</h2>
            {(() => {
              const resultVesselIds = [...new Set(results.map((s) => s.build.vesselId))]
              const visibleResults = results.filter(
                (s, idx) =>
                  (!onlyZeroCurse || s.curseCount === 0) &&
                  (!onlyNoConflict || solutionConflicts[idx] === 0) &&
                  (resultVesselFilter === 'all' || String(s.build.vesselId) === resultVesselFilter),
              )
              const allVisibleOpen =
                visibleResults.length > 0 &&
                visibleResults.every((s) => {
                  const origIdx = results.indexOf(s)
                  const k = `${s.build.vesselId}/${s.build.orderedSlotAssignments.join(',')}`
                  return expandedSolutions[k] ?? origIdx === 0
                })
              const hasMixedConflicts =
                solutionConflicts.some((count) => count > 0) &&
                solutionConflicts.some((count) => count === 0)
              return (
                <div className="solution-results-controls">
                  {results.length > 0 && (
                    <span className="tag">共 {visibleResults.length} 套方案</span>
                  )}
                  {results.some((s) => s.curseCount > 0) &&
                    results.some((s) => s.curseCount === 0) && (
                      <button
                        type="button"
                        className="solution-filter-pill"
                        aria-pressed={onlyZeroCurse}
                        onClick={() => setOnlyZeroCurse((v) => !v)}
                      >
                        仅看 0 负面
                      </button>
                    )}
                  {hasMixedConflicts && (
                    <button
                      type="button"
                      className="solution-filter-pill"
                      aria-pressed={onlyNoConflict}
                      onClick={() => setOnlyNoConflict((v) => !v)}
                    >
                      仅看无冲突
                    </button>
                  )}
                  {resultVesselIds.length > 1 && (
                    <select
                      className="solution-vessel-filter"
                      aria-label="按容器筛选方案"
                      value={resultVesselFilter}
                      onChange={(event) => setResultVesselFilter(event.target.value)}
                    >
                      <option value="all">全部容器 ({resultVesselIds.length})</option>
                      {resultVesselIds.map((vid) => (
                        <option key={vid} value={String(vid)}>
                          {vesselLabel(vid)}
                        </option>
                      ))}
                    </select>
                  )}
                  {results.length > 1 && (
                    <button
                      type="button"
                      className="quiet solution-expand-all"
                      onClick={() => {
                        const keys = results.map(
                          (s) => `${s.build.vesselId}/${s.build.orderedSlotAssignments.join(',')}`,
                        )
                        setExpandedSolutions(
                          Object.fromEntries(
                            keys.map((k, idx) => [k, allVisibleOpen ? idx === 0 : true]),
                          ),
                        )
                      }}
                    >
                      {allVisibleOpen ? '仅展首套' : '全部展开'}
                    </button>
                  )}
                </div>
              )
            })()}
          </div>
          <p
            role="status"
            data-status={outcome && !running ? resultTone[outcome.status] : undefined}
          >
            {running
              ? '正在搜索'
              : outcome
                ? stateLabels[outcome.status]
                : '生成后可在这里查看并应用方案。'}
          </p>
          {running && <progress aria-label="求解正在运行" />}
          {stats && (
            <p className="muted">
              已用 {Math.round(stats.elapsedMs / 1000)} 秒 · 已检查 {stats.examinedVessels} /{' '}
              {stats.plannedVessels} 个容器
              {!!results[0]?.desiredTargetCount &&
                (matchStrategy === 'quantity'
                  ? ' · 按目标词条出现次数排序'
                  : ' · 先比较整套覆盖组数，同覆盖时按单件命中的目标组数排序')}
            </p>
          )}
          {(outcome?.status === 'invalid' || outcome?.status === 'error') && diagnosticDetails}
          {outcome?.status === 'no-solution' && (
            <section className="relaxations">
              <h3>可调整的条件</h3>
              {outcome.diagnostics.some((item) => item.code === 'stacking-overflow') && (
                <button
                  type="button"
                  onClick={() => {
                    clearResult()
                    setOverflowPolicy('penalize')
                    selectView('conditions')
                  }}
                >
                  切换为溢出扣分
                </button>
              )}
              <p className="muted">选择一项调整后，再开始一次新的搜索。</p>
              <RelaxationSuggestions
                suggestions={suggestedRelaxations({
                  diagnostics: outcome.diagnostics,
                  targets: activeTargets,
                  banCurses,
                  requiredIds,
                  canSearchMoreVessels: !locksApply && allVessels.length > searched.length,
                })}
                instanceById={instanceById}
                onChange={relax}
              />
              {!!diagnosticDetails?.length && (
                <details>
                  <summary>查看未找到方案的原因</summary>
                  {diagnosticDetails}
                </details>
              )}
            </section>
          )}
          {(outcome?.status === 'timeout' || outcome?.status === 'cancelled') && (
            <p>
              {results.length
                ? `已找到 ${results.length} 套可行方案，尚未确认全局排名。`
                : '搜索结束前尚未找到可行方案。'}
            </p>
          )}
          {results.map((solution, index) => {
            if (onlyZeroCurse && solution.curseCount > 0) return null
            if (onlyNoConflict && solutionConflicts[index] > 0) return null
            if (
              resultVesselFilter !== 'all' &&
              String(solution.build.vesselId) !== resultVesselFilter
            )
              return null
            const { vesselId, orderedSlotAssignments } = solution.build
            const solutionKey = `${vesselId}/${orderedSlotAssignments.join(',')}`
            const isExpanded = expandedSolutions[solutionKey] ?? index === 0
            const plannedBuild = () =>
              preflight?.builds[index] ?? resultBuild(solution.build, retainedDeepSlots)
            const nativeAddError =
              checked && checked.preflight === preflight ? checked.errors[index] : undefined
            return (
              <SolutionCard
                key={solutionKey}
                solution={solution}
                rank={index + 1}
                vessel={searchedById.get(vesselId)}
                instanceById={instanceById}
                requiredIds={requiredIds}
                replacingHiddenDeep={hiddenDeepFilled && (!sameHero || vesselId !== build.vesselId)}
                disabled={running}
                checkingNativeAdd={!!preflight && nativeAddError === undefined}
                nativeAddError={nativeAddError ?? undefined}
                savedLocal={savedSolutionKeys.has(solutionKey)}
                expanded={isExpanded}
                onToggleExpand={
                  results.length > 1
                    ? () =>
                        setExpandedSolutions((prev) => ({
                          ...prev,
                          [solutionKey]: !isExpanded,
                        }))
                    : undefined
                }
                onApply={() => apply(solution, plannedBuild())}
                onSaveLocal={
                  onSaveDraft
                    ? () => {
                        const saved = onSaveDraft(
                          `${heroLabel(solution.build.heroId)} · ${vesselLabel(vesselId)} #${index + 1}`,
                          plannedBuild(),
                        )
                        if (saved) {
                          setSavedSolutionKeys((prev) => new Set([...prev, solutionKey]))
                        }
                      }
                    : undefined
                }
              />
            )
          })}
        </section>
      </div>
      {requestedHero !== undefined && (
        <HeroSwitchDialog heroId={requestedHero} onChoose={answerHeroSwitch} />
      )}
      {pendingApply && (
        <ConfirmDialog
          title="应用方案到新的角色或容器？"
          message={`应用此方案将会${pendingApply.changes.join('，并')}。是否继续？`}
          details={pendingApply.changes}
          confirmLabel="继续应用"
          danger
          onConfirm={() => {
            const next = pendingApply.solved
            setPendingApply(undefined)
            onApply(next)
          }}
          onCancel={() => setPendingApply(undefined)}
        />
      )}
    </>
  )
}
