import type { SolvedBuild } from './types'

export function compareId(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

interface RankedBuild {
  readonly result: SolvedBuild
  readonly rank: readonly number[]
}

export function compareRank(
  rank: readonly number[],
  score: number,
  vesselId: number,
  assignmentIds: readonly (string | null)[],
  { rank: bestRank, result: best }: RankedBuild,
): number {
  for (let index = 0; index < rank.length; index++) {
    const difference = bestRank[index] - rank[index]
    if (difference) return difference
  }
  if (score !== best.score) return best.score > score ? 1 : -1
  if (vesselId !== best.build.vesselId) return vesselId < best.build.vesselId ? -1 : 1
  for (const [index, id] of assignmentIds.entries()) {
    const comparison = compareId(id ?? '', best.build.orderedSlotAssignments[index] ?? '')
    if (comparison) return comparison
  }
  return 0
}

function compare({ rank, result }: RankedBuild, right: RankedBuild): number {
  const { score, build } = result
  return compareRank(rank, score, build.vesselId, build.orderedSlotAssignments, right)
}

export class TopK {
  private readonly heap: RankedBuild[] = []
  constructor(private readonly limit: number) {}

  get size() {
    return this.heap.length
  }

  get threshold() {
    return this.heap.length === this.limit ? this.heap[0] : undefined
  }

  sorted(): SolvedBuild[] {
    return [...this.heap].sort(compare).map(({ result }) => result)
  }

  add(result: SolvedBuild, rank: readonly number[]) {
    const { heap } = this
    const ranked = { result, rank }
    if (heap.length < this.limit) {
      let pos = heap.length
      heap.push(ranked)
      while (pos > 0) {
        const parent = Math.floor((pos - 1) / 2)
        if (compare(heap[parent], ranked) >= 0) break
        heap[pos] = heap[parent]
        pos = parent
      }
      heap[pos] = ranked
      return
    }

    if (compare(ranked, heap[0]) >= 0) return
    let pos = 0
    while (2 * pos + 1 < heap.length) {
      const left = 2 * pos + 1
      const right = left + 1
      const worse = right < heap.length && compare(heap[right], heap[left]) > 0 ? right : left
      if (compare(heap[worse], ranked) <= 0) break
      heap[pos] = heap[worse]
      pos = worse
    }
    heap[pos] = ranked
  }
}
