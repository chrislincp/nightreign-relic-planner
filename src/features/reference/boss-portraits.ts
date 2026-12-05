import { useEffect, useState } from 'react'
import { nightlordPortrait } from './nightlord-portraits'

let cachedNonNightlordPortraits: Readonly<Record<string, string>> | null = null
let pendingLoad: Promise<Readonly<Record<string, string>>> | null = null

export function bossIdToSlug(bossId: string): string {
  return bossId
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function loadNonNightlordPortraits(): Promise<Readonly<Record<string, string>>> {
  if (cachedNonNightlordPortraits) return Promise.resolve(cachedNonNightlordPortraits)
  if (!pendingLoad) {
    pendingLoad = import('./non-nightlord-portraits').then((module) => {
      cachedNonNightlordPortraits = module.nonNightlordPortraitsBySlug
      return cachedNonNightlordPortraits
    })
  }
  return pendingLoad
}

export function useBossPortraits(): (bossId: string) => string | undefined {
  const [nonNightlords, setNonNightlords] = useState(cachedNonNightlordPortraits)

  useEffect(() => {
    if (nonNightlords) return
    let active = true
    void loadNonNightlordPortraits().then((portraits) => {
      if (active) setNonNightlords(portraits)
    })
    return () => {
      active = false
    }
  }, [nonNightlords])

  return (bossId: string) => nightlordPortrait(bossId) ?? nonNightlords?.[bossIdToSlug(bossId)]
}

export function useBossPortrait(bossId: string | undefined): string | undefined {
  const direct = bossId ? nightlordPortrait(bossId) : undefined
  const [nonNightlords, setNonNightlords] = useState(cachedNonNightlordPortraits)

  useEffect(() => {
    if (!bossId || direct || nonNightlords) return
    let active = true
    void loadNonNightlordPortraits().then((portraits) => {
      if (active) setNonNightlords(portraits)
    })
    return () => {
      active = false
    }
  }, [bossId, direct, nonNightlords])

  if (!bossId) return undefined
  return direct ?? nonNightlords?.[bossIdToSlug(bossId)]
}
