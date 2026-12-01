import { useMemo, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules } from '@/domain/effect/catalog'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import type { Relic } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import { checkSlotEligibility, vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { EffectPicker } from '@/features/inventory/effect-picker'
import { RelicList, RelicSwatch } from '@/features/inventory/relic-list'
import { indexRelicNames } from '@/features/inventory/relic-names'
import {
  observedLoadouts,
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
  conditions: Record<string, boolean>
  onConditions: (conditions: Record<string, boolean>) => void
  onPlanner: (planner: Planner) => void
  onSaveDraft: (name: string, build: Build) => boolean
  onSolve: () => void
}

export function ManualBuilder({
  slot,
  planner,
  conditions,
  onConditions,
  onPlanner,
  onSaveDraft,
  onSolve,
}: ManualBuilderProps) {
  const { build, locks } = planner
  const [targetIndex, setTargetIndex] = useState(0)
  const [candidateId, setCandidateId] = useState<string>()
  const [query, setQuery] = useState('')
  const [positiveEffect, setPositiveEffect] = useState('')
  const [negativeEffect, setNegativeEffect] = useState('')
  const [name, setName] = useState(build.name ?? '')
  const [notice, setNotice] = useState('')
  const instanceById = useMemo(
    () => new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic])),
    [slot.relics],
  )
  const { heroState } = useMemo(() => planningAccess(slot), [slot])
  const loadouts = observedLoadouts(slot)
  const heroes = new Set([
    ...Array.from({ length: 10 }, (_, index) => index + 1).filter(
      (id) => heroState(id) === 'unlocked',
    ),
    ...loadouts.map((loadout) => loadout.heroId),
    build.heroId,
  ])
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
  const historicalVessels = new Set(
    loadouts
      .filter((record) => record.heroId === build.heroId && !vessels.includes(record.vesselId))
      .map((record) => record.vesselId),
  )
  const pendingVessels = useMemo(
    () => pendingVesselOptions(slot, build.heroId),
    [slot, build.heroId],
  )
  const pendingHeldVessels = new Set(
    pendingVessels.filter((item) => item.held).map((item) => item.vesselId),
  )
  const heldOnlyVessels = pendingVessels.filter((item) => item.held && !item.historical)
  const depthKnown =
    vessel?.deepSlots.length === 3 &&
    vessel.deepSlots.every((item) => item.unlockState === 'unlocked')
  const depthLocked = vessel?.deepSlots.some((item) => item.unlockState === 'locked')

  function chooseScope(mode: Build['mode']) {
    if (build.mode !== mode) onPlanner({ build: { ...build, mode }, locks })
  }

  function pickTarget(index: number) {
    if (index !== targetIndex) {
      setTargetIndex(index)
      setCandidateId(undefined)
      setQuery('')
      setPositiveEffect('')
      setNegativeEffect('')
    }
    if (
      index >= 3 &&
      currentVesselAvailable &&
      indexedSlot(vessel, index)?.unlockState === 'unlocked'
    )
      chooseScope('deep')
  }

  function setup(heroId: number, vesselId: number) {
    if (heroId === build.heroId && vesselId === build.vesselId) return
    const existing = build.orderedSlotAssignments.filter(Boolean).length
    if (
      existing > 0 &&
      !window.confirm(`切换角色或容器将清空当前已填的 ${existing} 个槽位。是否继续？`)
    )
      return
    setTargetIndex(0)
    setCandidateId(undefined)
    setQuery('')
    setPositiveEffect('')
    setNegativeEffect('')
    setNotice('')
    onPlanner({
      build: {
        ...build,
        heroId,
        vesselId,
        orderedSlotAssignments: Array<string | null>(6).fill(null),
      },
      locks: [],
    })
  }
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const target = indexedSlot(vessel, targetIndex)
  const targetLocked = locks.includes(targetIndex)
  const targetAvailable = currentVesselAvailable && target?.unlockState === 'unlocked'
  const eligible = useMemo(() => {
    if (!target || !targetAvailable || targetLocked) return []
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
  const effectOptions = useMemo(
    () => ({
      positive: [...new Set(eligible.flatMap((relic) => relic.positiveEffects))].sort(
        (a, b) => a - b,
      ),
      negative: [...new Set(eligible.flatMap((relic) => relic.negativeEffects))].sort(
        (a, b) => a - b,
      ),
    }),
    [eligible],
  )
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
        setNotice('槽位尚未确认可用，无法放入遗物。')
        return
      }
      const used = otherAssignments(build.orderedSlotAssignments, index)
      if (checkSlotEligibility(relic, destination, build.slotId, used) !== 'eligible') {
        setNotice('此遗物与槽位的类型、颜色或实例约束冲突。')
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
    setNotice(relic ? `已放入槽位 ${index + 1}。` : `已清空槽位 ${index + 1}。`)
  }
  const selectedRelics = build.orderedSlotAssignments
    .slice(0, build.mode === 'normal' ? 3 : 6)
    .flatMap((id) => {
      const relic = id === null ? undefined : instanceById.get(id)
      return relic ? [relic] : []
    })
  const issues = vessel
    ? validateBuild(build, {
        sourceSaveFingerprint: build.sourceSaveFingerprint,
        slotId: slot.slotId,
        heroUnlockState: currentHero,
        vessel,
        relics: slot.relics,
      })
    : ['容器槽位规则尚未确认。']
  const canSolve =
    currentHero === 'unlocked' &&
    currentVesselAvailable &&
    vessel !== undefined &&
    vessel.normalSlots.length === 3 &&
    vesselSlots(vessel, build.mode).every((item) => item.unlockState === 'unlocked') &&
    (build.mode === 'normal' || depthKnown)

  return (
    <>
      <header className="page-header">
        <p className="eyebrow">当前存档槽</p>
        <h1>手动配装</h1>
        <p>选择容器和槽位，再使用当前持有的遗物组合配装。</p>
      </header>
      <div className="builder-grid">
        <section className="panel">
          <h2>角色与容器</h2>
          <div className="form-pair">
            <label>
              出击角色
              <select
                value={build.heroId}
                onChange={(event) => {
                  const id = Number(event.target.value)
                  setup(id, vesselOptions(slot, id, 0)[0] ?? 0)
                }}
              >
                {[...heroes]
                  .sort((a, b) => a - b)
                  .map((id) => {
                    const state = heroState(id)
                    return (
                      <option key={id} value={id} disabled={id === 0}>
                        {id === 0 ? '无已确认角色' : heroLabel(id)}
                        {id !== 0 &&
                          (state === 'locked'
                            ? '（未解锁）'
                            : state === 'unknown'
                              ? '（解锁待确认）'
                              : '')}
                      </option>
                    )
                  })}
              </select>
            </label>
            <label>
              配装容器
              <select
                value={currentVesselAvailable ? build.vesselId : ''}
                disabled={vessels.length === 0}
                onChange={(event) => setup(build.heroId, Number(event.target.value))}
              >
                {!currentVesselAvailable && (
                  <option value="" disabled>
                    {vessels.length ? '选择已确认容器' : '无已确认容器'}
                  </option>
                )}
                {vessels.map((id) => (
                  <option key={id} value={id}>
                    {vesselLabel(id)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!currentVesselAvailable && build.vesselId !== 0 && (
            <p className="notice">
              {historicalVessels.has(build.vesselId) ? '来自已有配装' : '当前配装容器'} ·{' '}
              {vessel?.unlockState === 'locked' ? '未解锁' : '解锁待确认'} · {currentVesselLabel}。
              可查看槽位并保存草稿。
            </p>
          )}
          {historicalVessels.size > 0 && (
            <details className="historical-vessels">
              <summary>历史容器（{historicalVessels.size}）</summary>
              <ul>
                {[...historicalVessels].map((id) => (
                  <li key={id}>
                    {vesselLabel(id)}
                    {pendingHeldVessels.has(id) && '（已持有，解锁待确认）'}
                    {id === build.vesselId && '（当前配装）'}
                  </li>
                ))}
              </ul>
              <p className="muted">这些容器见于已有配装，可在预设管理中载入对应记录。</p>
            </details>
          )}
          {heldOnlyVessels.length > 0 && (
            <details className="historical-vessels">
              <summary>已持有，解锁待确认（{heldOnlyVessels.length}）</summary>
              <ul>
                {heldOnlyVessels.map(({ vesselId }) => (
                  <li key={vesselId}>{vesselLabel(vesselId)}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="segmented" role="group" aria-label="求解范围">
            <button aria-pressed={build.mode === 'normal'} onClick={() => chooseScope('normal')}>
              普通三槽
            </button>
            <button aria-pressed={build.mode === 'deep'} onClick={() => chooseScope('deep')}>
              深夜六槽
            </button>
          </div>
          <p className="muted">求解范围会应用于词条汇总及自动补齐。</p>
          {slotGroups.map(({ kind, label, start }) => (
            <section key={kind} className="slot-group" aria-label={label}>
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
          {targetLocked ? (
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
                drag
              />
            </>
          )}
          <div className="actions">
            <button disabled={!chosen} onClick={() => setAssignment(targetIndex, chosen)}>
              放入选定槽位
            </button>
            <button disabled={!canSolve} onClick={onSolve}>
              自动补齐
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </section>
        <div className="stack">
          <Summary
            relics={selectedRelics}
            heroId={build.heroId}
            conditions={conditions}
            onConditions={onConditions}
          />
          <section className="panel">
            <h2>保存配装</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (name.trim() && onSaveDraft(name.trim(), build))
                  setNotice('配装草稿已保存在此浏览器。')
              }}
            >
              <label>
                草稿名称
                <input
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" disabled={!name.trim()}>
                  保存草稿
                </button>
                <button type="button" disabled>
                  保存游戏预设
                </button>
              </div>
            </form>
            <p className="muted">原生预设写入尚待目标游戏版本与格式验证。</p>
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
