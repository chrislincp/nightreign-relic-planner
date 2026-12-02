import { useMemo, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import type { Relic } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import { checkSlotEligibility, vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { Select } from '@/features/controls/select'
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

interface ManualBuilderProps {
  slot: SaveSlot
  planner: Planner
  onPlanner: (planner: Planner) => void
  onSaveDraft: (name: string, build: Build) => boolean
  onNotice?: (text: string, error?: boolean) => void
  onSolve: () => void
  onPresets: () => void
}

export function ManualBuilder({
  slot,
  planner,
  onPlanner,
  onSaveDraft,
  onNotice,
  onSolve,
  onPresets,
}: ManualBuilderProps) {
  const { build, locks } = planner
  const [targetIndex, setTargetIndex] = useState<number>()
  const [candidateId, setCandidateId] = useState<string>()
  const [query, setQuery] = useState('')
  const [positiveEffect, setPositiveEffect] = useState('')
  const [negativeEffect, setNegativeEffect] = useState('')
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

  function pickTarget(index?: number) {
    if (index !== targetIndex) {
      setTargetIndex(index)
      setCandidateId(undefined)
      setQuery('')
      setPositiveEffect('')
      setNegativeEffect('')
    }
  }

  function setup(heroId: number, vesselId: number) {
    if (heroId === build.heroId && vesselId === build.vesselId) return
    const existing = build.orderedSlotAssignments.filter(Boolean).length
    if (
      existing > 0 &&
      !window.confirm(`切换角色或容器将清空当前已填的 ${existing} 个槽位。是否继续？`)
    )
      return false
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
  const vesselColorCode = (info: ReturnType<typeof indexedSlot>) =>
    info?.colors === 'any' ? 'any' : info?.colors.length === 1 ? info.colors[0] : 'unknown'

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
              <p>选择容器和槽位，再使用当前持有的遗物组合配装（双击候选遗物可直接镶嵌）。</p>
            </div>
          </div>
        </div>
      </header>
      <div className="builder-grid">
        <section className="panel panel-altar">
          <h2>角色与容器</h2>
          <HeroPicker
            heroState={heroState}
            value={build.heroId}
            onChange={(id) => setup(id, vesselOptions(slot, id, 0)[0] ?? 0)}
          />
          <Select
            label="配装容器"
            value={currentVesselAvailable ? build.vesselId : undefined}
            placeholder={vessels.length ? '选择已确认容器' : '无已确认容器'}
            options={vessels.map((id) => ({ value: id, label: vesselLabel(id) }))}
            onChange={(id) => setup(build.heroId, id)}
          />
          {vessel && (
            <div className="vessel-preview" aria-hidden="true">
              <span>容器槽位色系（普通 3 + 深夜 3）</span>
              <span className="slot-dots">
                {[0, 1, 2].map((index) => (
                  <span
                    key={`n-${index}`}
                    className="slot-dot"
                    data-kind="normal"
                    data-color={vesselColorCode(indexedSlot(vessel, index))}
                    data-filled={Boolean(build.orderedSlotAssignments[index])}
                  />
                ))}
                <span className="slot-dots-sep">|</span>
                {[3, 4, 5].map((index) => (
                  <span
                    key={`d-${index}`}
                    className="slot-dot"
                    data-kind="deep"
                    data-color={vesselColorCode(indexedSlot(vessel, index))}
                    data-filled={Boolean(build.orderedSlotAssignments[index])}
                  />
                ))}
              </span>
            </div>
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
          <div className="segmented">
            <button aria-pressed={targetIndex === undefined} onClick={() => pickTarget()}>
              全部遗物
            </button>
          </div>
          {slotGroups.map(({ kind, label, start }) => (
            <section key={kind} className="slot-group" data-kind={kind} aria-label={label}>
              <h3>{label}</h3>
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
                      data-selected={targetIndex === index}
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
                        className="slot-main"
                        aria-label={title}
                        aria-description={`${colorLabel} · ${assignmentLabel}`}
                        aria-pressed={targetIndex === index}
                        onClick={() => pickTarget(index)}
                      >
                        <span>
                          {title}
                          <small>{colorLabel}</small>
                        </span>
                        {relic ? (
                          <span className="slot-relic">
                            <RelicSwatch relic={relic} />
                            <strong>{assignmentLabel}</strong>
                          </span>
                        ) : (
                          <span className="muted">{assignmentLabel}</span>
                        )}
                      </button>
                      <div className="slot-controls">
                        <button
                          aria-label={`清空${title}`}
                          disabled={!id || locked}
                          onClick={() => setAssignment(index)}
                        >
                          清空
                        </button>
                        <button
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
          <h3>当前槽位候选</h3>
          {targetIndex === undefined ? (
            <p className="empty">请选择一个遗物槽位。</p>
          ) : targetLocked ? (
            <p className="empty">槽位已锁定。</p>
          ) : !targetAvailable ? (
            <p className="empty">
              {target?.unlockState === 'locked' ? '槽位未解锁。' : '槽位尚未确认可用。'}
            </p>
          ) : (
            <>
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
                onSelect={(relic) => setCandidateId(relic.stableInstanceId)}
                onActivate={(relic) => {
                  if (targetIndex !== undefined) setAssignment(targetIndex, relic)
                }}
                drag
              />
            </>
          )}
          <div className="actions">
            <button
              disabled={!chosen || targetIndex === undefined}
              onClick={() => {
                if (targetIndex !== undefined && chosen) setAssignment(targetIndex, chosen)
              }}
            >
              放入选定槽位
            </button>
            <button
              disabled={!canSolve}
              onClick={() => {
                if (solveMode !== build.mode)
                  onPlanner({ build: { ...build, mode: solveMode }, locks })
                onSolve()
              }}
            >
              自动补齐
            </button>
          </div>
        </section>
        <div className="stack">
          <Summary slots={equippedSlots} selectedSlot={targetIndex} />
          <section className="panel">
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
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" disabled={!name.trim()}>
                  保存预设
                </button>
                <button type="button" onClick={onPresets}>
                  前往预设管理
                </button>
              </div>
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
    </>
  )
}
