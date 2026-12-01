import type { SolveDiagnostic } from '@/domain/solver/types'
import type { SearchTarget } from './targets'

export type Relaxation =
  | { kind: 'all-vessels'; label: string }
  | { kind: 'allow-curses'; label: string }
  | { kind: 'review-locks'; label: string }
  | { kind: 'drop-required'; instanceId: string; label: string }
  | { kind: 'target'; index: number; patch: Partial<SearchTarget>; label: string }

interface RelaxationContext {
  diagnostics: readonly SolveDiagnostic[]
  targets: readonly SearchTarget[]
  banCurses: boolean
  requiredIds: readonly string[]
  canSearchMoreVessels: boolean
}

export function suggestedRelaxations({
  diagnostics,
  targets,
  banCurses,
  requiredIds,
  canSearchMoreVessels,
}: RelaxationContext): Relaxation[] {
  const codes = new Set(diagnostics.map((item) => item.code))
  const changes: Relaxation[] = []
  if (canSearchMoreVessels && !codes.has('missing-unlock')) {
    changes.push({ kind: 'all-vessels', label: '改为搜索全部已确认解锁的容器' })
  }
  if (codes.has('lock-conflict')) {
    changes.push({ kind: 'review-locks', label: '返回手动配装检查锁定槽位' })
  }
  if (banCurses) {
    changes.push({ kind: 'allow-curses', label: '取消禁止全部诅咒，保留已设惩罚' })
  }
  requiredIds.forEach((instanceId) => {
    changes.push({
      kind: 'drop-required',
      instanceId,
      label: `取消指定实例 ${instanceId.split('/').at(-1)}`,
    })
  })
  targets.forEach((target, index) => {
    if (target.exclude) {
      changes.push({
        kind: 'target',
        index,
        patch: { exclude: false },
        label: `目标 ${index + 1} · 取消排除任何出现`,
      })
    }
    if (
      target.basis === 'effective' &&
      diagnostics.some(
        (item) => item.targetIndex === index && item.code === 'insufficient-evidence',
      )
    ) {
      changes.push({
        kind: 'target',
        index,
        patch: { basis: 'raw', explicitBasis: true },
        label: `目标 ${index + 1} · 改按原始出现次数`,
      })
    }
    const min = Number(target.min)
    if (min > 0) {
      changes.push({
        kind: 'target',
        index,
        patch: { min: String(min - 1) },
        label: `目标 ${index + 1} · 最少次数减为 ${min - 1}`,
      })
    }
    if (target.max) {
      changes.push({
        kind: 'target',
        index,
        patch: { max: '' },
        label: `目标 ${index + 1} · 移除最多次数限制`,
      })
    }
  })
  return changes
}
