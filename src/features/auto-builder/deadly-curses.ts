import type { SolveTarget } from '@/domain/solver/types'

// Regulation 1.03.5: HP loss, reduced negation immediately after dodging, or after repeated dodges.
export const deadlyCurseIds = [6850500, 6850700, 6850800] as const

export const excludeDeadlyCurses: SolveTarget = {
  selector: { polarity: 'negative', effectIds: deadlyCurseIds },
  basis: 'raw',
  excludeRaw: true,
}
