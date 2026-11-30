import { useMemo, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { validateBuild } from '@/domain/build/validate'
import { gameRules } from '@/domain/effect/catalog'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import { checkSlotEligibility, vesselSlots } from '@/domain/vessel/eligibility'
import type { VesselSlot } from '@/domain/vessel/types'
import type { Relic } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import { RelicList, RelicSwatch } from '@/features/inventory/relic-list'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { heroUnlock, observedLoadouts, vesselAccess } from '@/features/manual-builder/access'
import { vesselOptions, type Planner } from '@/features/manual-builder/planner'
import { Summary } from '@/features/manual-builder/summary'
import { colors, heroLabel, relicLabel, vesselLabel } from '@/i18n/labels'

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
  const [name, setName] = useState(build.name ?? '')
  const [notice, setNotice] = useState('')
  const instanceById = useMemo(
    () => new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic])),
    [slot],
  )
  const heroes = new Set([
    ...Array.from({ length: 10 }, (_, index) => index + 1).filter(
      (id) => heroUnlock(slot, id) === 'unlocked',
    ),
    ...observedLoadouts(slot).map((loadout) => loadout.heroId),
    build.heroId,
  ])
  const vessels = vesselOptions(slot, build.heroId, build.vesselId)
  const vessel = vesselAccess(slot, build.heroId, build.vesselId)
  const currentHero = heroUnlock(slot, build.heroId)
  const slots = vessel ? vesselSlots(vessel, build.mode) : []
  const loadouts = observedLoadouts(slot).filter(
    (record) => record.heroId === build.heroId && record.vesselId === build.vesselId,
  )
  const observed = loadouts.length > 0
  const depthObserved = loadouts.some((record) =>
    record.orderedSlotAssignments.slice(3).some((id) => id !== null),
  )
  const hiddenDepth = build.orderedSlotAssignments.slice(3).some(Boolean)
  const coherent =
    vessel &&
    loadouts.filter((record) =>
      record.orderedSlotAssignments.every((id, index) => {
        if (id === null) return true
        const entry = instanceById.get(id)
        const position = vesselSlots(vessel, 'deep')[index]
        if (!entry || !position) return false
        const eligibility = checkSlotEligibility(entry, position, build.slotId, new Set())
        return eligibility === 'eligible' || eligibility === 'slot-unlock-unknown'
      }),
    )
  const chooseMode = (mode: Build['mode']) => {
    setTargetIndex(0)
    setCandidateId(undefined)
    onPlanner({ build: { ...build, mode }, locks })
  }
  const setup = (heroId: number, vesselId: number) => {
    const existing = build.orderedSlotAssignments.filter(Boolean).length
    if (
      existing > 0 &&
      !window.confirm(`切换角色或容器将清空当前已填的 ${existing} 个槽位。是否继续？`)
    )
      return
    setTargetIndex(0)
    setCandidateId(undefined)
    setNotice('')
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
  const matches = (relic: Relic, target: VesselSlot, index: number) => {
    const used = new Set(
      build.orderedSlotAssignments.flatMap((id, i) => (id === null || index === i ? [] : [id])),
    )
    const eligibility = checkSlotEligibility(relic, target, build.slotId, used)
    return (
      eligibility === 'eligible' ||
      (eligibility === 'slot-unlock-unknown' &&
        coherent?.some((record) =>
          record.orderedSlotAssignments
            .slice(target.kind === 'normal' ? 0 : 3, target.kind === 'normal' ? 3 : 6)
            .some(Boolean),
        ))
    )
  }
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const target = slots[targetIndex]
  const candidates =
    !target || locks.includes(targetIndex)
      ? []
      : filterInventory(
          slot.relics.filter((relic) => matches(relic, target, targetIndex)),
          { ...emptyFilter(), query },
          { definitions: gameRules.effects, referenced: new Set(), names },
        )
  const chosen = candidates.find((relic) => relic.stableInstanceId === candidateId)
  function setAssignment(index: number, relic?: Relic) {
    const destination = slots[index]
    if (!destination || locks.includes(index)) return
    if (relic && !matches(relic, destination, index)) {
      setNotice('此遗物与槽位的类型、颜色或实例约束冲突。')
      return
    }
    const assignments = Array.from({ length: 6 }, (_, i) =>
      i === index ? (relic?.stableInstanceId ?? null) : (build.orderedSlotAssignments[i] ?? null),
    )
    onPlanner({ build: { ...build, orderedSlotAssignments: assignments }, locks })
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
  const depthKnown =
    vessel?.deepSlots.length === 3 &&
    vessel.deepSlots.every((item) => item.unlockState === 'unlocked')
  const canSolve =
    currentHero === 'unlocked' &&
    vessel?.unlockState === 'unlocked' &&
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
                  .map((id) => (
                    <option key={id} value={id}>
                      {heroLabel(id)}
                      {heroUnlock(slot, id) === 'unlocked' ? '' : '（解锁待确认）'}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              配装容器
              <select
                value={build.vesselId}
                onChange={(event) => setup(build.heroId, Number(event.target.value))}
              >
                {vessels.length === 0 && <option value={0}>无已确认容器</option>}
                {vessels.map((id) => (
                  <option key={id} value={id}>
                    {vesselLabel(id)}
                    {vesselAccess(slot, build.heroId, id)?.unlockState === 'unlocked'
                      ? ''
                      : '（解锁待确认）'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="segmented" role="group" aria-label="配装模式">
            <button aria-pressed={build.mode === 'normal'} onClick={() => chooseMode('normal')}>
              普通模式
            </button>
            <button
              aria-pressed={build.mode === 'deep'}
              disabled={!depthKnown && !depthObserved && !hiddenDepth && build.mode !== 'deep'}
              onClick={() => chooseMode('deep')}
            >
              深夜模式
            </button>
          </div>
          {observed &&
            (currentHero !== 'unlocked' ||
              vessel?.unlockState !== 'unlocked' ||
              (build.mode === 'deep' && !depthKnown)) && (
              <p className="notice">来自已有配装 · 解锁待确认。本地草稿可供查看和规划。</p>
            )}
          {!depthKnown && !depthObserved && (
            <p className="muted">当前存档的深夜槽解锁状态待确认。</p>
          )}
          <div className="slots-grid">
            {Array.from({ length: build.mode === 'deep' ? 6 : 3 }, (_, index) => {
              const info = slots[index]
              const id = build.orderedSlotAssignments[index]
              const relic = id ? instanceById.get(id) : undefined
              const locked = locks.includes(index)
              const title = index < 3 ? `普通槽 ${index + 1}` : `深夜槽 ${index - 2}`
              return (
                <div
                  key={title}
                  className="slot"
                  data-selected={targetIndex === index}
                  onDragOver={(event) => {
                    if (info && !locked) event.preventDefault()
                  }}
                  onDrop={(event) => {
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
                    aria-pressed={targetIndex === index}
                    onClick={() => {
                      setTargetIndex(index)
                      setCandidateId(undefined)
                    }}
                  >
                    <span>
                      {title}
                      <small>
                        {info?.colors === 'any'
                          ? '通配'
                          : info?.colors.map((color) => colors[color]).join(' / ') || '颜色待确认'}
                      </small>
                    </span>
                    {relic ? (
                      <span className="slot-relic">
                        <RelicSwatch relic={relic} />
                        <strong>{relicLabel(relic)}</strong>
                      </span>
                    ) : (
                      <span className="muted">空槽位</span>
                    )}
                  </button>
                  <div className="slot-controls">
                    <button
                      aria-label={`清空${title}`}
                      disabled={!relic || locked || !info}
                      onClick={() => setAssignment(index)}
                    >
                      清空
                    </button>
                    <button
                      aria-label={`${locked ? '解锁' : '锁定'}${title}`}
                      aria-pressed={locked}
                      disabled={!relic || !info}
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
          {build.mode === 'normal' && hiddenDepth && <p className="muted">深夜槽的遗物已保留。</p>}
          <h3>当前槽位候选</h3>
          <label>
            搜索候选遗物
            <input
              type="search"
              placeholder="物品或词条 ID"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {locks.includes(targetIndex) ? (
            <p className="empty">槽位已锁定。</p>
          ) : (
            <RelicList
              relics={candidates}
              selectedId={candidateId}
              onSelect={(relic) => setCandidateId(relic.stableInstanceId)}
              drag
            />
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
