import { locate } from '../../errors'
import { check, TransactionError } from '../plan'

const marker = [0xc2, 0, 3, 0, 0, 0x2c, 0, 0, 3, 0, 10, 0, 4, 0, 0x46, 0, 0x64, 0, 0, 0]
export const recordBytes = 80
export const recordCount = 100
export const nameBytes = 36

// Independent of the inventory/loadout reader. Walk from the only marker in the
// whole entry to the actual end of the variable-length vessel list.
export function recordArea(data: Uint8Array, view: DataView) {
  const anchor = locate(data, marker)
  check(anchor >= 0 && locate(data, marker, anchor + 1) < 0, 'profile', '配装区标记不唯一。')
  let p = anchor + marker.length
  const heroes = new Set<number>()
  for (let i = 0; i < 10; i++, p += 120) {
    const heroId = data[p]
    check(
      p + 120 <= data.length && heroId >= 1 && heroId <= 10 && !heroes.has(heroId),
      'profile',
      '角色记录无法唯一识别。',
    )
    heroes.add(heroId)
  }
  for (let i = 0; i <= 512 && p + 4 <= data.length; i++, p += 28) {
    if (view.getUint32(p, true) !== 0) continue
    const start = p + 4
    check(start + recordCount * recordBytes <= data.length, 'profile', '预设表截断。')
    return { anchor, heroStart: anchor + marker.length, base: start }
  }
  throw new TransactionError('profile', '附加容器表缺少结束项。')
}

export function encodeName(name: string) {
  const bytes = new Uint8Array(nameBytes)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < name.length; i++) view.setUint16(i * 2, name.charCodeAt(i), true)
  return bytes
}
