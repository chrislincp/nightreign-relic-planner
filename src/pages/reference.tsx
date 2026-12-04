import { useEffect, useState, type MouseEvent } from 'react'
import type { NightlordFilters } from '@/domain/reference/predictor'
import { BossPanel } from '@/features/reference/boss-panel'
import { PredictorPanel } from '@/features/reference/predictor-panel'
import { StackingPanel } from '@/features/reference/stacking-panel'
import '@/features/reference/reference.css'

interface ReferencePageProps {
  hasSave: boolean
  onBossTargets: (id: string, name: string, effectIds: readonly number[]) => void
}

const tabs = [
  ['predict', '夜王推理'],
  ['boss', 'Boss 弱点'],
  ['stack', '词条叠加'],
] as const

function readLocation() {
  const params = new URLSearchParams(location.search)
  const requestedTab = params.get('tab')
  return {
    tab: tabs.find(([tab]) => tab === requestedTab)?.[0] ?? 'predict',
    bossId: params.get('boss') ?? undefined,
  }
}

export function ReferencePage({ hasSave, onBossTargets }: ReferencePageProps) {
  const [{ tab, bossId }, setRoute] = useState(readLocation)
  const [predictorFilters, setPredictorFilters] = useState<NightlordFilters>({})

  useEffect(() => {
    const onPopState = () => setRoute(readLocation())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    event.preventDefault()
    const { search } = event.currentTarget
    if (search === location.search) return
    history.pushState(null, '', '/reference' + search)
    setRoute(readLocation())
  }

  return (
    <div className="reference-page">
      <h1 className="sr-only">实战速查</h1>
      <nav className="reference-tabs" aria-label="实战速查">
        {tabs.map(([key, title]) => (
          <a
            key={key}
            href={'/reference?tab=' + key}
            aria-current={tab === key ? 'page' : undefined}
            onClick={navigate}
          >
            {title}
          </a>
        ))}
      </nav>

      {tab === 'predict' && (
        <PredictorPanel
          filters={predictorFilters}
          onChangeFilters={setPredictorFilters}
          onNavigate={navigate}
        />
      )}
      {tab === 'boss' && (
        <BossPanel
          key={bossId}
          initialBossId={bossId}
          hasSave={hasSave}
          onBossTargets={onBossTargets}
        />
      )}
      {tab === 'stack' && <StackingPanel />}
    </div>
  )
}
