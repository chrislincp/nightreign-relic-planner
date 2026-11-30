import type { SolvedBuild } from './types'

export function compareId(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export function compareRank(
  score: number,
  vesselId: number,
  assignmentIds: readonly (string | null)[],
  best: SolvedBuild,
): number {
  if (score !== best.score) return best.score > score ? 1 : -1
  if (vesselId !== best.build.vesselId) return vesselId < best.build.vesselId ? -1 : 1
  for (const [index, id] of assignmentIds.entries()) {
    const comparison = compareId(id ?? '', best.build.orderedSlotAssignments[index] ?? '')
    if (comparison) return comparison
  }
  return 0
}

function compare(left: SolvedBuild, right: SolvedBuild): number {
  return compareRank(left.score, left.build.vesselId, left.build.orderedSlotAssignments, right)
}

export class TopK {
  private readonly heap: SolvedBuild[] = []
  constructor(private readonly limit: number) {}

  get size() {
    return this.heap.length
  }

  get threshold() {
    return this.heap.length === this.limit ? this.heap[0] : undefined
  }

  sorted(): SolvedBuild[] {
    return [...this.heap].sort(compare)
  }

  add(result: SolvedBuild) {
    const { heap } = this
    if (heap.length < this.limit) {
      let pos = heap.length
      heap.push(result)
      while (pos > 0) {
        const parent = Math.floor((pos - 1) / 2)
        if (compare(heap[parent], result) >= 0) break
        heap[pos] = heap[parent]
        pos = parent
      }
      heap[pos] = result
      return
    }

    if (compare(result, heap[0]) >= 0) return
    let pos = 0
    while (2 * pos + 1 < heap.length) {
      const left = 2 * pos + 1
      const right = left + 1
      const worse = right < heap.length && compare(heap[right], heap[left]) > 0 ? right : left
      if (compare(heap[worse], result) <= 0) break
      heap[pos] = heap[worse]
      pos = worse
    }
    heap[pos] = result
  }
}
