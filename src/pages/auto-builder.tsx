import SolverWorker from '../workers/solver.worker?worker&inline'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import type { SaveSlot } from '@/domain/save'
import type {
  SolveInput,
  SolveProgress,
  SolveResult,
  SolveTarget,
  SolvedBuild,
  SolverRequest,
  SolverResponse,
} from '@/domain/solver/types'
import { vesselSlots } from '@/domain/vessel/eligibility'
import { suggestedRelaxations, type Relaxation } from '@/features/auto-builder/relaxations'
import { emptyTarget, TargetEditor, type SearchTarget } from '@/features/auto-builder/targets'
import { RelicList } from '@/features/inventory/relic-list'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { heroUnlock, vesselAccess } from '@/features/manual-builder/access'
import { vesselOptions, type Planner } from '@/features/manual-builder/planner'
import { effectLabel, heroLabel, relicLabel, vesselLabel } from '@/i18n/labels'

interface AutoBuilderProps {
  slot: SaveSlot
  planner: Planner
  conditions: Readonly<Record<string, boolean>>
  onApply: (build: Build) => void
  onManual: () => void
}

const stateLabels: Record<SolveResult['status'], string> = {
  exact: '搜索完成',
  'no-solution': '当前规则和范围内没有符合条件的方案',
  timeout: '已超时 · 部分结果',
  cancelled: '已取消 · 部分结果',
  invalid: '请检查求解条件',
  error: '求解出错',
}
const optionalInteger = (value: string) => (value === '' ? undefined : Number(value))

export function AutoBuilder({ slot, planner, conditions, onApply, onManual }: AutoBuilderProps) {
  const { build, locks } = planner
  const [targets, setTargets] = useState<SearchTarget[]>([])
  const [requiredIds, setRequiredIds] = useState<string[]>([])
  const [candidate, setCandidate] = useState('')
  const [candidateQuery, setCandidateQuery] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [scenario, setScenario] = useState(conditions)
  const [allVessels, setAllVessels] = useState(false)
  const [banCurses, setBanCurses] = useState(false)
  const [curseWeight, setCurseWeight] = useState('1')
  const [wasteWeight, setWasteWeight] = useState('0')
  const [k, setK] = useState<SolveInput['k']>(20)
  const [budgetSeconds, setBudgetSeconds] = useState('10')
  const [running, setRunning] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [outcome, setOutcome] = useState<SolveResult>()
  const [progress, setProgress] = useState<SolveProgress>()
  const [notice, setNotice] = useState('')
  const startButton = useRef<HTMLButtonElement>(null)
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

  const vessel = vesselAccess(slot, build.heroId, build.vesselId)
  const heroState = heroUnlock(slot, build.heroId)
  const visibleLocks = locks.filter((index) => index < (build.mode === 'normal' ? 3 : 6))
  const all = vesselOptions(slot, build.heroId, build.vesselId).flatMap((id) => {
    const entry = vesselAccess(slot, build.heroId, id)
    return entry?.unlockState === 'unlocked' &&
      vesselSlots(entry, build.mode).every((item) => item.unlockState === 'unlocked')
      ? [entry]
      : []
  })
  const searched =
    allVessels && !visibleLocks.length
      ? all
      : all.filter((entry) => entry.vesselId === build.vesselId)
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const selectable = useMemo(
    () =>
      advanced
        ? filterInventory(
            slot.relics.filter((relic) => !requiredIds.includes(relic.stableInstanceId)),
            { ...emptyFilter(), query: candidateQuery },
            { definitions: gameRules.effects, referenced: new Set(), names },
          )
        : [],
    [advanced, candidateQuery, names, requiredIds, slot.relics],
  )
  const effectOptions = useMemo(
    () => ({
      positive: [...new Set(slot.relics.flatMap((relic) => relic.positiveEffects))].sort(
        (a, b) => a - b,
      ),
      negative: [...new Set(slot.relics.flatMap((relic) => relic.negativeEffects))].sort(
        (a, b) => a - b,
      ),
    }),
    [slot.relics],
  )
  const scenarioOptions = useMemo(
    () => [
      ...new Set(
        [...effectOptions.positive, ...effectOptions.negative].flatMap(
          (id) => gameRules.effects.get(id)?.conditions ?? [],
        ),
      ),
    ],
    [effectOptions],
  )

  function clearResult() {
    setOutcome(undefined)
    setProgress(undefined)
    setNotice('')
  }

  function relax(change: Relaxation) {
    if (change.kind === 'review-locks') {
      onManual()
      return
    }
    if (change.kind === 'all-vessels') setAllVessels(true)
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
    clearResult()
    setNotice('已调整这一项条件。请重新开始求解。')
    startButton.current?.focus()
  }

  function start(event: FormEvent) {
    event.preventDefault()
    if (!searched.length || heroState !== 'unlocked' || active.current) return
    clearResult()
    const constraints: SolveTarget[] = targets.map((target) => ({
      selector:
        target.scope === 'family'
          ? {
              polarity: target.polarity,
              stackGroup: target.family,
              tiers: target.tier === '' ? undefined : [Number(target.tier)],
            }
          : { polarity: target.polarity, effectId: Number(target.effect) },
      basis: target.basis,
      min: optionalInteger(target.min),
      max: optionalInteger(target.max),
      preferWeight: optionalInteger(target.prefer),
      avoidWeight: optionalInteger(target.avoid),
      excludeRaw: target.exclude,
    }))
    if (
      constraints.some(
        (target) => target.min !== undefined && target.max !== undefined && target.min > target.max,
      )
    ) {
      setNotice('最少次数必须小于或等于最多次数。')
      return
    }
    const input: SolveInput = {
      sourceSaveFingerprint: build.sourceSaveFingerprint,
      slotId: slot.slotId,
      heroId: build.heroId,
      heroUnlockState: heroState,
      mode: build.mode,
      relics: slot.relics,
      vessels: searched,
      dataVersion: gameRules.dataVersion,
      definitions: [...gameRules.effects.values()],
      verifiedStackGroups: gameRules.verifiedStackGroups,
      contextConditions: scenario,
      requiredInstanceIds: requiredIds,
      targets: constraints,
      locks: visibleLocks.flatMap((index) => {
        const target = vessel && vesselSlots(vessel, build.mode)[index]
        const stableInstanceId = build.orderedSlotAssignments[index]
        return target && stableInstanceId
          ? [{ vesselId: build.vesselId, slotId: target.id, stableInstanceId }]
          : []
      }),
      banCurses,
      curseWeight: Number(curseWeight),
      wasteWeight: Number(wasteWeight),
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
    const fail = (status: 'timeout' | 'error') => {
      if (complete()) {
        setOutcome({
          ...latest,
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

  function apply({ build: solved, dataVersion }: SolvedBuild) {
    const selectedVessel = vesselAccess(slot, build.heroId, solved.vesselId)
    const next = {
      ...solved,
      orderedSlotAssignments:
        build.mode === 'deep'
          ? solved.orderedSlotAssignments
          : [...solved.orderedSlotAssignments, ...build.orderedSlotAssignments.slice(3)],
    }
    const invalidPreviewOnly = build.mode === 'normal' && next.orderedSlotAssignments.length > 3
    if (
      dataVersion !== gameRules.dataVersion ||
      !selectedVessel ||
      solved.heroId !== build.heroId ||
      solved.mode !== build.mode ||
      validateBuild(invalidPreviewOnly ? solved : next, {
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
    if (
      invalidPreviewOnly &&
      solved.vesselId !== build.vesselId &&
      next.orderedSlotAssignments.slice(3).some(Boolean)
    ) {
      setNotice('此结果使用不同容器。深夜槽仍有遗物，请先保存当前草稿后切换容器。')
      return
    }
    onApply(next)
  }
  const stats = progress?.statistics
  const relaxations =
    outcome?.status === 'no-solution'
      ? suggestedRelaxations({
          diagnostics: outcome.diagnostics,
          targets,
          banCurses,
          requiredIds,
          canSearchMoreVessels: !visibleLocks.length && all.length > searched.length,
        })
      : []
  return (
    <>
      <header className="page-header">
        <p className="eyebrow">按目标计算</p>
        <h1>智能配装</h1>
        <p>排序依据是设定的词条权重和惩罚。有效次数依赖当前数据版本的证据。</p>
      </header>
      <div className="builder-grid">
        <section className="panel">
          <div className="section-heading">
            <h2>目标与范围</h2>
            <button onClick={onManual}>调整角色与容器</button>
          </div>
          <p>
            {heroLabel(build.heroId)} · {vesselLabel(build.vesselId)} ·{' '}
            {build.mode === 'normal' ? '普通模式' : '深夜模式'}
          </p>
          <form onSubmit={start} onChange={clearResult}>
            <fieldset className="solver-form" disabled={running}>
              {targets.map((target, index) => (
                <TargetEditor
                  key={index}
                  value={target}
                  index={index}
                  options={effectOptions[target.polarity]}
                  onChange={(value) =>
                    setTargets(targets.map((item, i) => (index === i ? value : item)))
                  }
                  onDelete={() => {
                    setTargets(targets.filter((_, i) => index !== i))
                    clearResult()
                  }}
                />
              ))}
              <button
                type="button"
                onClick={() => {
                  setTargets([...targets, emptyTarget()])
                  clearResult()
                }}
              >
                添加目标词条
              </button>
              <p className="muted">最少 1 次可设为必选。同族选择仅显示成员已核验的词条。</p>
              <details onToggle={(event) => setAdvanced(event.currentTarget.open)}>
                <summary>高级设置</summary>
                <div className="form-pair">
                  <label>
                    候选容器
                    <select
                      value={allVessels && !visibleLocks.length ? 'all' : 'one'}
                      disabled={!!visibleLocks.length}
                      onChange={(event) => setAllVessels(event.target.value === 'all')}
                    >
                      <option value="one">当前容器</option>
                      <option value="all">全部已确认解锁的容器</option>
                    </select>
                  </label>
                  <label>
                    结果数量
                    <select
                      value={k}
                      onChange={(event) => setK(Number(event.target.value) as SolveInput['k'])}
                    >
                      {[10, 20, 50, 100].map((count) => (
                        <option value={count} key={count}>
                          Top {count}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    诅咒惩罚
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
                  禁止全部诅咒
                </label>
                {advanced && (
                  <div className="required-inventory">
                    <label>
                      搜索指定遗物
                      <input
                        type="search"
                        value={candidateQuery}
                        onChange={(event) => setCandidateQuery(event.target.value)}
                      />
                    </label>
                    <RelicList
                      relics={selectable}
                      selectedId={candidate}
                      onSelect={(relic) => {
                        if (!running) setCandidate(relic.stableInstanceId)
                      }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  disabled={!selectable.some((item) => item.stableInstanceId === candidate)}
                  onClick={() => {
                    setRequiredIds([...requiredIds, candidate])
                    setCandidate('')
                    clearResult()
                  }}
                >
                  添加指定遗物
                </button>
                {!!requiredIds.length && (
                  <ul>
                    {requiredIds.map((id) => {
                      const item = slot.relics.find((relic) => relic.stableInstanceId === id)
                      return (
                        <li key={id}>
                          {item ? relicLabel(item) : id}{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setRequiredIds(requiredIds.filter((other) => other !== id))
                              clearResult()
                            }}
                          >
                            移除 {id.split('/').at(-1)}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <p>锁定槽位 {visibleLocks.length} 个</p>
                {scenarioOptions.map((condition) => (
                  <label key={condition}>
                    {condition}
                    <select
                      value={condition in scenario ? String(scenario[condition]) : ''}
                      onChange={(event) => {
                        const next = { ...scenario }
                        if (event.target.value === '') delete next[condition]
                        else next[condition] = event.target.value === 'true'
                        setScenario(next)
                      }}
                    >
                      <option value="">触发状态未知</option>
                      <option value="true">已触发</option>
                      <option value="false">未触发</option>
                    </select>
                  </label>
                ))}
              </details>
            </fieldset>
            <div className="actions">
              <button
                className="primary"
                ref={startButton}
                disabled={running || heroState !== 'unlocked' || !searched.length}
              >
                开始求解
              </button>
              {running && (
                <button type="button" disabled={cancelling} onClick={cancel}>
                  {cancelling ? '正在取消' : '取消求解'}
                </button>
              )}
            </div>
          </form>
          {(!searched.length || heroState !== 'unlocked') && (
            <p className="notice">当前角色、容器或深夜槽的解锁状态尚未确认，无法在此范围求解。</p>
          )}
          {notice && <p role="alert">{notice}</p>}
        </section>
        <section className="panel solution-panel">
          <h2>求解结果</h2>
          <p role="status">
            {running ? '正在搜索' : outcome ? stateLabels[outcome.status] : '设置目标后开始求解。'}
          </p>
          {running && <progress aria-label="求解正在运行" />}
          {stats && (
            <p className="muted">
              {Math.round(stats.elapsedMs)} ms · 已检查 {stats.examinedVessels} /{' '}
              {stats.plannedVessels} 个容器 · {stats.nodes} 个节点
            </p>
          )}
          {outcome?.diagnostics.map((diagnostic, index) => {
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
          })}
          {outcome?.status === 'no-solution' && (
            <section className="relaxations">
              <h3>可调整的条件</h3>
              <p className="muted">选择一项调整后，再开始一次新的搜索。</p>
              {relaxations.length ? (
                <ul>
                  {relaxations.map((change) => (
                    <li key={change.label}>
                      <button onClick={() => relax(change)}>{change.label}</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">可缩小指定遗物范围，或检查槽位颜色、目标次数及排除项。</p>
              )}
            </section>
          )}
          {outcome &&
            (outcome.status === 'timeout' || outcome.status === 'cancelled') &&
            !outcome.results.length && <p>搜索结束前尚未找到方案。</p>}
          {(outcome ?? progress)?.results.map((solution, index) => {
            const relics = solution.build.orderedSlotAssignments.map((id) =>
              slot.relics.find((relic) => relic.stableInstanceId === id),
            )
            return (
              <article
                className="result"
                key={`${solution.build.vesselId}/${solution.build.orderedSlotAssignments.join(',')}`}
              >
                <div className="section-heading">
                  <h3>
                    {index + 1}. {vesselLabel(solution.build.vesselId)}
                  </h3>
                  <span className="tag">评分 {solution.score}</span>
                </div>
                <ol>
                  {relics.map((relic, i) => (
                    <li key={i}>
                      {relic ? relicLabel(relic) : '未识别实例'}
                      {relic?.negativeEffects.length ? (
                        <small className="muted">
                          {' '}
                          · 负面 {relic.negativeEffects.map((id) => getEffectLabel(id)).join('、')}
                        </small>
                      ) : null}
                    </li>
                  ))}
                </ol>
                <details>
                  <summary>评分明细</summary>
                  <p>
                    诅咒 {solution.curseCount} 次（−{solution.cursePenalty}），确认浪费{' '}
                    {solution.wastedCount} 次（−{solution.wastePenalty}）
                  </p>
                  <ul>
                    {solution.targets.map((target, i) => (
                      <li key={i}>
                        {effectLabel(target.target.selector)} · 原始 {target.raw} · 有效{' '}
                        {target.effective}
                        {target.possibleEffective > target.effective &&
                          `–${target.possibleEffective}`}{' '}
                        · +{target.preferenceScore} / −{target.avoidancePenalty}
                      </li>
                    ))}
                  </ul>
                </details>
                <button disabled={running} onClick={() => apply(solution)}>
                  应用方案
                </button>
              </article>
            )
          })}
        </section>
      </div>
    </>
  )
}
