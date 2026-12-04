import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import { checkRelicLegality } from '@/domain/relic/legality'
import type { Relic } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import {
  fitsPresetNameInput,
  PRESET_NAME_HINT,
  PRESET_NAME_LIMIT,
  presetNameError,
} from '@/domain/save/preset-limits'
import { checkSlotEligibility, vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { ConfirmDialog } from '@/features/controls/confirm-dialog'
import { evaluateBuildUiSummary } from '@/features/effects/stack-meta'
import { HeroPicker } from '@/features/heroes/hero-picker'
import { heroPortrait } from '@/features/heroes/portraits'
import { EffectPicker } from '@/features/inventory/effect-picker'
import { RelicList, RelicSwatch } from '@/features/inventory/relic-list'
import { indexRelicNames } from '@/features/inventory/relic-names'
import {
  pendingVesselOptions,
  planningAccess,
  vesselAccess,
} from '@/features/manual-builder/access'
import { vesselOptions, type Planner } from '@/features/manual-builder/planner'
import { Summary } from '@/features/manual-builder/summary'
import { PosterButton } from '@/features/poster/poster-dialog'
import { colors, heroLabel, relicLabel, vesselLabel } from '@/i18n/labels'

const slotGroups = [
  { kind: 'normal', label: '普通槽', start: 0 },
  { kind: 'deep', label: '深夜槽', start: 3 },
] as const

function indexedSlot(vessel: Vessel | undefined, index: number) {
  return index < 3 ? vessel?.normalSlots[index] : vessel?.deepSlots[index - 3]
}

function otherAssignments(assignments: Build['orderedSlotAssignments'], targetIndex: number) {
  return new Set(
    assignments.flatMap((id, index) => (id === null || index === targetIndex ? [] : [id])),
  )
}

function vesselColorDots(vesselId: number) {
  const def = gameRules.vessels.get(vesselId)
  if (!def) return null
  const code = (slot?: { readonly colors: readonly string[] | 'any' }) =>
    slot?.colors === 'any' ? 'any' : slot?.colors.length === 1 ? slot.colors[0] : 'unknown'
  return {
    normal: [0, 1, 2].map((i) => code(def.normalSlots[i])),
    deep: [0, 1, 2].map((i) => code(def.deepSlots[i])),
  }
}

interface ManualBuilderProps {
  active?: boolean
  slot: SaveSlot
  planner: Planner
  initialTargetIndex?: number
  initialQuery?: string
  nativeAddError?: string | null
  onPlanner: (planner: Planner) => void
  onSaveDraft: (name: string, build: Build) => boolean
  onAddNativePreset?: (name: string) => string | null
  onNotice?: (text: string, error?: boolean) => void
  onSolve: () => void
  onPresets: () => void
}

function AddNativePresetDialog({
  heroName,
  vesselName,
  filledCount,
  initialName,
  onSubmit,
  onClose,
}: {
  heroName: string
  vesselName: string
  filledCount: number
  initialName: string
  onSubmit: (name: string) => string | null
  onClose: () => void
}) {
  const titleId = useId()
  const hintId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [nativeName, setNativeName] = useState(presetNameError(initialName) ? '' : initialName)
  const [error, setError] = useState<string | null>(null)
  const nameIssue = presetNameError(nativeName)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    inputRef.current?.focus()
    const closeOnNavigation = () => element.close()
    window.addEventListener('popstate', closeOnNavigation)
    return () => window.removeEventListener('popstate', closeOnNavigation)
  }, [])

  return (
    <dialog
      ref={dialog}
      className="panel native-add-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <h3 id={titleId}>直接加入游戏原生预设</h3>
      <p className="muted">
        来源：{heroName} · {vesselName}（已填 {filledCount}{' '}
        槽）。确认后会直接加入待导出队列，可前往「备份与导出」核对并下载。
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const validation = presetNameError(nativeName)
          if (validation) {
            setError(validation)
            return
          }
          const issue = onSubmit(nativeName)
          if (issue) {
            setError(issue)
            return
          }
          dialog.current?.close()
        }}
      >
        <label>
          游戏原生预设名称
          <input
            ref={inputRef}
            value={nativeName}
            maxLength={PRESET_NAME_LIMIT}
            aria-describedby={hintId}
            placeholder="例如：Wylder_Bow_01"
            onChange={(event) => {
              const next = event.target.value
              if (fitsPresetNameInput(next)) {
                setNativeName(next)
                setError(null)
              } else {
                setError(PRESET_NAME_HINT)
              }
            }}
          />
        </label>
        <p id={hintId} className="muted">
          {PRESET_NAME_HINT}（{nativeName.length} / {PRESET_NAME_LIMIT}）
        </p>
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button type="submit" className="primary" disabled={Boolean(nameIssue)}>
            确认加入游戏预设
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function ManualBuilder({
  active = true,
  slot,
  planner,
  initialTargetIndex,
  initialQuery = '',
  nativeAddError,
  onPlanner,
  onSaveDraft,
  onAddNativePreset,
  onNotice,
  onSolve,
  onPresets,
}: ManualBuilderProps) {
  const { build, locks } = planner
  const [targetIndex, setTargetIndex] = useState<number | undefined>(initialTargetIndex)
  const [rightTab, setRightTab] = useState<'candidates' | 'summary'>(
    initialTargetIndex !== undefined ? 'candidates' : 'summary',
  )
  const [candidateId, setCandidateId] = useState<string>()
  const [query, setQuery] = useState(initialQuery)
  const [positiveEffect, setPositiveEffect] = useState('')
  const [negativeEffect, setNegativeEffect] = useState('')
  const [pulsedSlot, setPulsedSlot] = useState<number>()
  const [addingNative, setAddingNative] = useState(false)
  const heroBar = useRef<HTMLElement>(null)
  const altarRef = useRef<HTMLElement>(null)
  const [pendingSwitch, setPendingSwitch] = useState<{
    heroId: number
    vesselId: number
    affectedSlots: string[]
  }>()
  const [name, setName] = useState(build.name ?? '')
  const instanceById = useMemo(
    () => new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic])),
    [slot.relics],
  )
  const { heroState } = useMemo(() => planningAccess(slot), [slot])
  const vessels = useMemo(
    () => vesselOptions(slot, build.heroId, build.vesselId),
    [slot, build.heroId, build.vesselId],
  )
  const vessel = useMemo(
    () => vesselAccess(slot, build.heroId, build.vesselId),
    [slot, build.heroId, build.vesselId],
  )
  const currentHero = heroState(build.heroId)
  const currentVesselAvailable = vessels.includes(build.vesselId)
  const currentVesselLabel = vesselLabel(build.vesselId)
  const pendingVessels = useMemo(
    () => pendingVesselOptions(slot, build.heroId),
    [slot, build.heroId],
  )
  const depthKnown =
    vessel?.deepSlots.length === 3 &&
    vessel.deepSlots.every((item) => item.unlockState === 'unlocked')
  const depthLocked = vessel?.deepSlots.some((item) => item.unlockState === 'locked')

  function locateSlot(index: number) {
    setPulsedSlot(index)
    const card = altarRef.current?.querySelector<HTMLElement>(`[data-slot-index="${index}"]`)
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    window.setTimeout(() => {
      setPulsedSlot((current) => (current === index ? undefined : current))
    }, 1100)
  }

  function pickTarget(index?: number) {
    if (index !== targetIndex) {
      setTargetIndex(index)
      setCandidateId(undefined)
      setQuery('')
      setPositiveEffect('')
      setNegativeEffect('')
    }
    setRightTab(index === undefined ? 'summary' : 'candidates')
  }

  function applySetup(heroId: number, vesselId: number) {
    pickTarget()
    onPlanner({
      build: {
        ...build,
        heroId,
        vesselId,
        mode: 'normal',
        orderedSlotAssignments: Array<string | null>(6).fill(null),
      },
      locks: [],
    })
  }

  function setup(heroId: number, vesselId: number) {
    if (heroId === build.heroId && vesselId === build.vesselId) return
    const affectedSlots = build.orderedSlotAssignments.flatMap((id, index) => {
      if (!id) return []
      const slotName = index < 3 ? `普通槽 ${index + 1}` : `深夜槽 ${index - 2}`
      const relic = instanceById.get(id)
      return [`${slotName} · ${relic ? relicLabel(relic) : '实例待核对'}`]
    })
    if (affectedSlots.length > 0) {
      setPendingSwitch({ heroId, vesselId, affectedSlots })
      return false as const
    }
    applySetup(heroId, vesselId)
  }

  function clearUnlockedSlots() {
    const assignments = build.orderedSlotAssignments.map((id, index) =>
      locks.includes(index) ? id : null,
    )
    onPlanner({
      build: { ...build, orderedSlotAssignments: assignments },
      locks,
    })
    onNotice?.('已清空所有未锁定槽位。')
  }

  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const target = targetIndex === undefined ? undefined : indexedSlot(vessel, targetIndex)
  const targetLocked = targetIndex !== undefined && locks.includes(targetIndex)
  const targetAvailable = currentVesselAvailable && target?.unlockState === 'unlocked'
  const eligible = useMemo(() => {
    if (targetIndex === undefined || !target || !targetAvailable || targetLocked) return []
    const used = otherAssignments(build.orderedSlotAssignments, targetIndex)
    return slot.relics.filter(
      (relic) => checkSlotEligibility(relic, target, build.slotId, used) === 'eligible',
    )
  }, [
    target,
    targetAvailable,
    targetLocked,
    build.orderedSlotAssignments,
    targetIndex,
    build.slotId,
    slot.relics,
  ])
  const effectOptions = useMemo(() => relicEffectOptions(eligible), [eligible])
  const activePositive = effectOptions.positive.includes(Number(positiveEffect))
    ? positiveEffect
    : ''
  const activeNegative = effectOptions.negative.includes(Number(negativeEffect))
    ? negativeEffect
    : ''
  const candidates = useMemo(() => {
    const filter = emptyFilter()
    filter.query = query
    if (activePositive) filter.positive.include = [Number(activePositive)]
    if (activeNegative) filter.negative.include = [Number(activeNegative)]
    return filterInventory(eligible, filter, {
      definitions: gameRules.effects,
      referenced: new Set(),
      names,
    })
  }, [activePositive, activeNegative, eligible, names, query])
  const chosen = candidates.find((relic) => relic.stableInstanceId === candidateId)

  function setAssignment(index: number, relic?: Relic) {
    if (locks.includes(index)) return
    if (relic) {
      const destination = indexedSlot(vessel, index)
      if (!currentVesselAvailable || !destination || destination.unlockState !== 'unlocked') {
        onNotice?.('槽位尚未确认可用，无法放入遗物。', true)
        return
      }
      const used = otherAssignments(build.orderedSlotAssignments, index)
      if (checkSlotEligibility(relic, destination, build.slotId, used) !== 'eligible') {
        onNotice?.('此遗物与槽位的类型、颜色或实例约束冲突。', true)
        return
      }
    }
    const assignments = Array.from({ length: 6 }, (_, i) =>
      i === index ? (relic?.stableInstanceId ?? null) : (build.orderedSlotAssignments[i] ?? null),
    )
    onPlanner({
      build: {
        ...build,
        mode: relic && index >= 3 ? 'deep' : build.mode,
        orderedSlotAssignments: assignments,
      },
      locks,
    })
    onNotice?.(relic ? `已放入槽位 ${index + 1}。` : `已清空槽位 ${index + 1}。`)
  }

  const equippedSlots = slotGroups.flatMap(({ kind, start }) =>
    Array.from({ length: 3 }, (_, offset) => {
      const id = build.orderedSlotAssignments[start + offset]
      return {
        label: `${kind === 'normal' ? '普通' : '深夜'}遗物 ${offset + 1}`,
        occupied: Boolean(id),
        relic: id ? instanceById.get(id) : undefined,
      }
    }),
  )
  const equippedCount = build.orderedSlotAssignments.filter(Boolean).length
  const uiSummary = useMemo(
    () =>
      evaluateBuildUiSummary(
        equippedSlots.map((item, slotIndex) => ({
          slotIndex,
          label: item.label,
          shortLabel: slotIndex < 3 ? `普${slotIndex + 1}` : `深${slotIndex - 2}`,
          occupied: item.occupied,
          relic: item.relic,
        })),
        build.heroId,
      ),
    [equippedSlots, build.heroId],
  )
  const overflowSlots = useMemo(() => {
    const set = new Set<number>()
    for (const [key, flag] of uiSummary.occurrenceFlags.entries()) {
      if (
        flag === 'verified-overflow' ||
        flag === 'provisional-overflow' ||
        flag === 'first-overridden'
      ) {
        set.add(Number(key.split(':')[0]))
      }
    }
    return set
  }, [uiSummary.occurrenceFlags])
  const overflowTotal = uiSummary.verifiedOverflowTotal + uiSummary.provisionalOverflowTotal
  const unlockedEquippedCount = build.orderedSlotAssignments.filter(
    (id, index) => Boolean(id) && !locks.includes(index),
  ).length
  const issues = vessel
    ? validateBuild(build, {
        sourceSaveFingerprint: build.sourceSaveFingerprint,
        slotId: slot.slotId,
        heroUnlockState: currentHero,
        vessel,
        relics: slot.relics,
      })
    : ['容器槽位规则尚未确认。']
  const solveMode =
    depthKnown && (build.mode === 'deep' || (targetIndex !== undefined && targetIndex >= 3))
      ? 'deep'
      : 'normal'
  const canSolve =
    currentHero === 'unlocked' &&
    currentVesselAvailable &&
    vessel !== undefined &&
    vessel.normalSlots.length === 3 &&
    vesselSlots(vessel, solveMode).every((item) => item.unlockState === 'unlocked')
  const activePortrait = heroPortrait(build.heroId)
  const activeSlotLabel =
    targetIndex === undefined
      ? undefined
      : targetIndex < 3
        ? `普通槽 ${targetIndex + 1}`
        : `深夜槽 ${targetIndex - 2}`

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
              <p className="eyebrow">当前存档槽 · {heroLabel(build.heroId)}</p>
              <h1>手动配装</h1>
              <p>点选左侧星坛槽位，右侧即时筛选合法遗物并一键镶嵌；可锁定核心遗物后自动补齐。</p>
            </div>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={!canSolve}
              onClick={() => {
                if (solveMode !== build.mode)
                  onPlanner({ build: { ...build, mode: solveMode }, locks })
                onSolve()
              }}
            >
              自动补齐
              {locks.length > 0 && <span aria-hidden="true">（锁 {locks.length} 槽）</span>}
            </button>
          </div>
        </div>
      </header>

      {/* Full-width 10-Hero Q-Version Chibi Switcher */}
      <section className="panel hero-bar-panel" ref={heroBar}>
        <HeroPicker
          heroState={heroState}
          value={build.heroId}
          onChange={(id) => setup(id, vesselOptions(slot, id, 0)[0] ?? 0)}
        />
      </section>

      {/* v2 Dual-Focus Workspace: Left Vessel Altar (7) + Right Contextual Candidates/Summary (5) */}
      <div className="manual-workspace">
        <section className="panel panel-altar altar-column" ref={altarRef}>
          <div className="section-heading">
            <div>
              <h2>配装容器与星坛槽位</h2>
              <span className="muted">
                {currentVesselAvailable ? currentVesselLabel : '请选择已确认容器'} · 已填{' '}
                {equippedCount} 槽
              </span>
            </div>
            <div className="altar-heading-actions">
              <button
                type="button"
                aria-pressed={targetIndex === undefined}
                onClick={() => pickTarget()}
              >
                全部遗物
              </button>
              <button
                type="button"
                className="quiet"
                disabled={unlockedEquippedCount === 0}
                onClick={clearUnlockedSlots}
              >
                清空未锁槽位
              </button>
            </div>
          </div>

          {/* Visual Vessel Cards Grid with inline 3+3 color dots! */}
          {vessels.length > 0 ? (
            <div className="vessel-grid" role="group" aria-label="配装容器">
              {vessels.map((id) => {
                const dots = vesselColorDots(id)
                const active = currentVesselAvailable && build.vesselId === id
                return (
                  <button
                    key={id}
                    type="button"
                    className="vessel-card"
                    aria-pressed={active}
                    onClick={() => setup(build.heroId, id)}
                  >
                    <span className="vessel-card-name">{vesselLabel(id)}</span>
                    {dots && (
                      <span className="slot-dots" aria-hidden="true">
                        {dots.normal.map((color, idx) => (
                          <span
                            key={`n-${idx}`}
                            className="slot-dot"
                            data-kind="normal"
                            data-color={color}
                          />
                        ))}
                        <span className="slot-dots-sep" />
                        {dots.deep.map((color, idx) => (
                          <span
                            key={`d-${idx}`}
                            className="slot-dot"
                            data-kind="deep"
                            data-color={color}
                          />
                        ))}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="empty">当前角色在存档中尚无已确认解锁的容器。</p>
          )}

          {!currentVesselAvailable && build.vesselId !== 0 && (
            <p className="notice">
              {pendingVessels.some((item) => item.vesselId === build.vesselId && item.historical)
                ? '来自已有配装'
                : '当前配装容器'}{' '}
              · {vessel?.unlockState === 'locked' ? '未解锁' : '解锁待确认'} · {currentVesselLabel}
              。 可查看槽位并保存预设。
            </p>
          )}
          {currentHero === 'unknown' && (
            <p className="muted">当前存档槽还缺少能确认该角色可用的记录。</p>
          )}
          {pendingVessels.length > 0 && (
            <details className="historical-vessels">
              <summary>其他容器线索（{pendingVessels.length}）</summary>
              <p className="muted">以下记录可在存档中找到，当前证据还不足以用于该角色配装。</p>
              <ul>
                {pendingVessels.map(({ vesselId, held, historical }) => (
                  <li key={vesselId}>
                    {vesselLabel(vesselId)}
                    {historical && ' · 已有配装记录'}
                    {held && ' · 持有容器道具'}
                    {vesselId === build.vesselId && '（当前配装）'}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {slotGroups.map(({ kind, label, start }) => (
            <section key={kind} className="slot-group" data-kind={kind} aria-label={label}>
              <div className="slot-group-header">
                <h3>{label}</h3>
                <span className="slot-group-count">
                  已装备{' '}
                  {build.orderedSlotAssignments.slice(start, start + 3).filter(Boolean).length}
                  /3
                </span>
              </div>
              {kind === 'deep' && !depthKnown && (
                <p className="muted">
                  {depthLocked ? '当前容器的深夜槽未解锁。' : '当前容器的深夜槽解锁状态待确认。'}
                </p>
              )}
              <div className="slots-grid">
                {Array.from({ length: 3 }, (_, offset) => {
                  const index = start + offset
                  const info = indexedSlot(vessel, index)
                  const id = build.orderedSlotAssignments[index]
                  const relic = id ? instanceById.get(id) : undefined
                  const locked = locks.includes(index)
                  const title = `${label} ${offset + 1}`
                  const canDrop =
                    currentVesselAvailable && info?.unlockState === 'unlocked' && !locked
                  const slotColor =
                    info?.colors === 'any'
                      ? 'any'
                      : info?.colors.length === 1
                        ? info.colors[0]
                        : 'unknown'
                  const colorLabel =
                    info?.colors === 'any'
                      ? '通配'
                      : info?.colors.map((color) => `${colors[color]}色`).join(' / ') ||
                        '颜色待确认'
                  const assignmentLabel = relic ? relicLabel(relic) : id ? '实例待核对' : '空槽位'
                  return (
                    <div
                      key={title}
                      className="slot"
                      data-slot-index={index}
                      data-selected={targetIndex === index}
                      data-pulsed={pulsedSlot === index ? 'true' : undefined}
                      data-locked={locked ? 'true' : undefined}
                      data-slot-color={slotColor}
                      onDragOver={(event) => {
                        if (canDrop) event.preventDefault()
                      }}
                      onDrop={(event) => {
                        if (!canDrop) return
                        event.preventDefault()
                        const dragged = instanceById.get(
                          event.dataTransfer.getData('application/x-nightreign-relic'),
                        )
                        if (dragged) setAssignment(index, dragged)
                      }}
                    >
                      <button
                        type="button"
                        className="slot-main"
                        aria-label={title}
                        aria-description={`${colorLabel} · ${assignmentLabel}`}
                        aria-pressed={targetIndex === index}
                        onClick={() => pickTarget(index)}
                      >
                        <span className="slot-header-row">
                          <span>
                            {title}
                            <small>{colorLabel}</small>
                          </span>
                          {locked && (
                            <span className="slot-lock-badge" aria-hidden="true">
                              已锁
                            </span>
                          )}
                        </span>
                        {relic ? (
                          <>
                            <span className="slot-relic">
                              <RelicSwatch relic={relic} />
                              <strong>{assignmentLabel}</strong>
                            </span>
                            {relic.positiveEffects[0] !== undefined && (
                              <span className="slot-preview-effect" aria-hidden="true">
                                {getEffectLabel(relic.positiveEffects[0]).replace(/\s*\n\s*/g, ' ')}
                              </span>
                            )}
                            <span className="slot-preview-counts" aria-hidden="true">
                              <span className="slot-count-pos">
                                +{relic.positiveEffects.length} 正
                              </span>
                              {relic.negativeEffects.length > 0 && (
                                <span className="slot-count-neg">
                                  ⚠ {relic.negativeEffects.length} 负面
                                </span>
                              )}
                              {overflowSlots.has(index) && (
                                <span className="slot-count-overflow">溢出</span>
                              )}
                              {!checkRelicLegality(relic).legal && (
                                <span className="relic-illegal-badge">非法</span>
                              )}
                            </span>
                          </>
                        ) : (
                          <span className="muted">{assignmentLabel}</span>
                        )}
                      </button>
                      <div className="slot-controls">
                        <button
                          type="button"
                          aria-label={`清空${title}`}
                          disabled={!id || locked}
                          onClick={() => setAssignment(index)}
                        >
                          清空
                        </button>
                        <button
                          type="button"
                          aria-label={`${locked ? '解锁' : '锁定'}${title}`}
                          aria-pressed={locked}
                          disabled={!locked && !relic}
                          onClick={() =>
                            onPlanner({
                              build,
                              locks: locked ? locks.filter((i) => i !== index) : [...locks, index],
                            })
                          }
                        >
                          {locked ? '解锁' : '锁定'}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </section>

        {/* Right Column: Contextual Dual-Tab Panel (Slot Candidates / Summary) + Save Preset */}
        <div className="stack manual-context-column">
          <section className="panel context-panel">
            <div className="context-tabs" role="tablist" aria-label="槽位候选与词条汇总">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'candidates'}
                onClick={() => setRightTab('candidates')}
              >
                {activeSlotLabel ? `槽位候选 · ${activeSlotLabel}` : '槽位候选'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'summary'}
                onClick={() => setRightTab('summary')}
              >
                {activeSlotLabel
                  ? `词条汇总 · ${activeSlotLabel}`
                  : `词条汇总（${equippedCount}${overflowTotal > 0 ? ` · 溢出 ${overflowTotal}` : ''}${uiSummary.curses.length > 0 ? ` · 负面 ${uiSummary.curses.length}` : ''}）`}
              </button>
            </div>

            {rightTab === 'candidates' ? (
              <div className="context-body">
                {targetIndex === undefined ? (
                  <p className="empty">请点击左侧任意遗物槽位，右侧将即时列出合法候选遗物。</p>
                ) : targetLocked ? (
                  <div className="notice lock-banner">
                    <span>当前槽位已锁定，需先解锁后才能替换遗物。</span>
                    <button
                      type="button"
                      onClick={() =>
                        onPlanner({
                          build,
                          locks: locks.filter((i) => i !== targetIndex),
                        })
                      }
                    >
                      解锁槽位
                    </button>
                  </div>
                ) : !targetAvailable ? (
                  <p className="empty">
                    {target?.unlockState === 'locked' ? '槽位未解锁。' : '槽位尚未确认可用。'}
                  </p>
                ) : (
                  <>
                    <div className="candidate-meta">
                      <span>
                        合法候选 <strong>{candidates.length}</strong> / {eligible.length} 件
                      </span>
                      <button
                        type="button"
                        disabled={!chosen}
                        onClick={() => {
                          if (chosen) setAssignment(targetIndex, chosen)
                        }}
                      >
                        放入选定槽位
                      </button>
                    </div>
                    <label>
                      搜索候选遗物
                      <input
                        type="search"
                        placeholder="物品或词条名称、ID"
                        value={query}
                        onChange={(event) => {
                          setQuery(event.target.value)
                          setCandidateId(undefined)
                        }}
                      />
                    </label>
                    <div
                      className="form-pair effect-fields"
                      key={`${build.heroId}/${build.vesselId}/${targetIndex}`}
                    >
                      <EffectPicker
                        label={targetIndex < 3 ? '普通词条' : '深夜词条'}
                        options={effectOptions.positive}
                        value={activePositive}
                        onChange={(id) => {
                          setPositiveEffect(id)
                          setCandidateId(undefined)
                        }}
                      />
                      <EffectPicker
                        label="负面词条"
                        options={effectOptions.negative}
                        value={activeNegative}
                        onChange={(id) => {
                          setNegativeEffect(id)
                          setCandidateId(undefined)
                        }}
                      />
                    </div>
                    <RelicList
                      key={JSON.stringify([
                        build.vesselId,
                        targetIndex,
                        query,
                        activePositive,
                        activeNegative,
                      ])}
                      relics={candidates}
                      selectedId={chosen?.stableInstanceId}
                      equippedId={build.orderedSlotAssignments[targetIndex] ?? undefined}
                      actionLabel="一键镶嵌"
                      onSelect={(relic) => setCandidateId(relic.stableInstanceId)}
                      onActivate={(relic) => setAssignment(targetIndex, relic)}
                      drag
                    />
                  </>
                )}
              </div>
            ) : (
              <div className="context-body">
                {activeSlotLabel && (
                  <div className="summary-scope-bar">
                    <span>正在查看：{activeSlotLabel}</span>
                    <button type="button" onClick={() => pickTarget()}>
                      查看全部已装备（{equippedCount}）
                    </button>
                  </div>
                )}
                <Summary
                  slots={equippedSlots}
                  heroId={build.heroId}
                  selectedSlot={targetIndex}
                  embedded
                  onLocateSlot={locateSlot}
                />
              </div>
            )}
          </section>

          <section className="panel save-preset-panel">
            <h2>保存配装</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (name.trim()) onSaveDraft(name.trim(), build)
              }}
            >
              <label>
                预设名称
                <input
                  value={name}
                  maxLength={80}
                  placeholder="输入本地预设名称（支持中文）"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" disabled={!name.trim()}>
                  保存预设
                </button>
                {onAddNativePreset && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    disabled={Boolean(nativeAddError)}
                    title={nativeAddError ?? '直接将当前配装加入游戏原生预设待导出队列'}
                    onClick={() => setAddingNative(true)}
                  >
                    加入游戏原生预设
                  </button>
                )}
                <button type="button" onClick={onPresets}>
                  前往预设管理
                </button>
                {active && <PosterButton build={build} instanceById={instanceById} />}
              </div>
              {active && onAddNativePreset && nativeAddError && (
                <p className="muted native-add-hint">{nativeAddError}</p>
              )}
            </form>
            {!!issues.length && (
              <details>
                <summary>配装校验（{issues.length} 项待处理）</summary>
                <ul>
                  {issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </div>
      </div>
      {addingNative && onAddNativePreset && !nativeAddError && (
        <AddNativePresetDialog
          heroName={heroLabel(build.heroId)}
          vesselName={currentVesselLabel}
          filledCount={equippedCount}
          initialName={name.trim()}
          onSubmit={onAddNativePreset}
          onClose={() => setAddingNative(false)}
        />
      )}
      {pendingSwitch && (
        <ConfirmDialog
          title={
            pendingSwitch.heroId !== build.heroId
              ? `切换到${heroLabel(pendingSwitch.heroId)}？`
              : `切换到${vesselLabel(pendingSwitch.vesselId)}？`
          }
          message={`切换角色或容器将清空当前已填的 ${pendingSwitch.affectedSlots.length} 个槽位。是否继续？`}
          details={pendingSwitch.affectedSlots}
          confirmLabel="清空并切换"
          danger
          onConfirm={() => {
            const next = pendingSwitch
            setPendingSwitch(undefined)
            applySetup(next.heroId, next.vesselId)
          }}
          onCancel={() => {
            const switchingHero = pendingSwitch.heroId !== build.heroId
            setPendingSwitch(undefined)
            if (switchingHero) {
              requestAnimationFrame(() => {
                heroBar.current
                  ?.querySelector<HTMLInputElement>(`input[type="radio"][value="${build.heroId}"]`)
                  ?.focus({ preventScroll: true })
              })
            }
          }}
        />
      )}
    </>
  )
}
