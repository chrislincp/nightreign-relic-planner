import binaryUrl from './compare.wasm?url&no-inline'

interface Comparator {
  memory: WebAssembly.Memory
  firstDifference(length: number): number
}

let compiled: Promise<WebAssembly.Module> | undefined
let instance: Promise<Comparator> | undefined

export function loadComparatorModule(): Promise<WebAssembly.Module> {
  if (!compiled) {
    compiled = (async () => {
      const response = await fetch(binaryUrl)
      if (!response.ok) throw new Error('本地校验模块加载失败。')
      return WebAssembly.compileStreaming(response)
    })().catch((error) => {
      compiled = undefined
      throw error
    })
  }
  return compiled
}

export function useComparatorModule(module: WebAssembly.Module) {
  compiled = Promise.resolve(module)
  instance = undefined
}

function prepareComparator(): Promise<Comparator> {
  instance ??= loadComparatorModule()
    .then(
      async (module) => (await WebAssembly.instantiate(module)).exports as unknown as Comparator,
    )
    .catch((error) => {
      instance = undefined
      throw error
    })
  return instance
}
export function compareWindows(left: Uint8Array, right: Uint8Array, comparator: Comparator) {
  const window = 32768
  const bytes = new Uint8Array(comparator.memory.buffer)
  const length = Math.min(left.length, right.length)
  try {
    for (let offset = 0; offset < length; offset += window) {
      const end = Math.min(offset + window, length)
      bytes.set(left.subarray(offset, end))
      bytes.set(right.subarray(offset, end), window)
      const difference = comparator.firstDifference(end - offset)
      if (difference >= 0) return offset + difference
    }
    return left.length === right.length ? -1 : length
  } finally {
    bytes.fill(0)
  }
}

export async function firstDifference(left: Uint8Array, right: Uint8Array) {
  return compareWindows(left, right, await prepareComparator())
}
