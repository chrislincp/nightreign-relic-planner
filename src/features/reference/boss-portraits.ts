import { useEffect, useState } from 'react'

type Portraits = Readonly<Record<string, string>>

const loadNightlords = () =>
  import('./nightlord-portraits').then((module) => module.nightlordPortraits)
const loadBosses = () =>
  import('./non-nightlord-portraits').then((module) => module.nonNightlordPortraitsBySlug)

function usePortraitSet(load: () => Promise<Portraits>) {
  const [portraits, setPortraits] = useState<Portraits>({})
  useEffect(() => {
    let active = true
    function refresh() {
      void load()
        .then((result) => {
          if (active) setPortraits(result)
        })
        .catch(() => {
          // The reference text remains usable when an image bundle is unavailable offline.
        })
    }
    refresh()
    window.addEventListener('online', refresh)
    return () => {
      active = false
      window.removeEventListener('online', refresh)
    }
  }, [load])
  return portraits
}

export function useNightlordPortraits() {
  return usePortraitSet(loadNightlords)
}

export function useBossPortraits() {
  const nightlords = useNightlordPortraits()
  const bosses = usePortraitSet(loadBosses)
  return (id: string) =>
    nightlords[id] ??
    bosses[
      id
        .toLowerCase()
        .replace(/'/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    ]
}
