import type { SolveDiagnostic } from '@/domain/solver/types'
import type { SearchTarget } from './targets'

type GeneralRelaxation =
  | { kind: 'all-vessels'; label: string }
  | { kind: 'allow-curses'; label: string }
  | { kind: 'review-locks'; label: string }
type RequiredRelaxation = { kind: 'drop-required'; instanceId: string }
type TargetRelaxation = {
  kind: 'target'
  index: number
  patch: Partial<SearchTarget>
  label: string
}

export type Relaxation = GeneralRelaxation | RequiredRelaxation | TargetRelaxation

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
}: RelaxationContext) {
  const codes = new Set(diagnostics.map((item) => item.code))
  const general: GeneralRelaxation[] = []
  if (canSearchMoreVessels && !codes.has('missing-unlock')) {
    general.push({ kind: 'all-vessels', label: '改为搜索全部已确认解锁的容器' })
  }
  if (codes.has('lock-conflict')) {
    general.push({ kind: 'review-locks', label: '返回手动配装检查锁定槽位' })
  }
  if (banCurses) {
    general.push({ kind: 'allow-curses', label: '取消禁止全部负面词条，保留已设惩罚' })
  }
  const required = requiredIds.map<RequiredRelaxation>((instanceId) => ({
    kind: 'drop-required',
    instanceId,
  }))
  const targetGroups = targets.flatMap((target, index) => {
    const changes: TargetRelaxation[] = []
    if (target.exclude) {
      changes.push({
        kind: 'target',
        index,
        patch: { exclude: false },
        label: '取消排除任何出现',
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
        label: '改按原始出现次数',
      })
    }
    const min = Number(target.min)
    if (min > 0) {
      changes.push({
        kind: 'target',
        index,
        patch: { min: String(min - 1) },
        label: `最少次数减为 ${min - 1}`,
      })
    }
    if (target.max) {
      changes.push({
        kind: 'target',
        index,
        patch: { max: '' },
        label: '移除最多次数限制',
      })
    }
    return changes.length ? [{ target, index, changes }] : []
  })
  return { general, required, targetGroups }
}
