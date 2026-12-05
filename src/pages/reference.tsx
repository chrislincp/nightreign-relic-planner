import { useEffect, useState, type MouseEvent } from 'react'
import type { NightlordFilters } from '@/domain/reference/predictor'
import { BossPanel } from '@/features/reference/boss-panel'
import { PredictorPanel } from '@/features/reference/predictor-panel'
import { StackingPanel } from '@/features/reference/stacking-panel'
import '@/features/reference/reference.css'

interface ReferencePageProps {
  hasSave: boolean
  predictorFilters: NightlordFilters
  onChangePredictorFilters: (filters: NightlordFilters) => void
  onBossTargets: (id: string, name: string, effectIds: readonly number[], portrait?: string) => void
  onSearchEffect?: (effectId: number) => void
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

export function ReferencePage({
  hasSave,
  predictorFilters,
  onChangePredictorFilters,
  onBossTargets,
  onSearchEffect,
}: ReferencePageProps) {
  const [{ tab, bossId }, setRoute] = useState(readLocation)
  const [fromPredictor, setFromPredictor] = useState(false)

  useEffect(() => {
    const onPopState = () => setRoute(readLocation())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(event: MouseEvent<HTMLAnchorElement>, source?: 'predictor') {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return

    event.preventDefault()
    const { search } = event.currentTarget
    setFromPredictor(source === 'predictor')
    if (search === location.search && location.pathname === '/reference') return
    history.pushState(null, '', '/reference' + search)
    setRoute(readLocation())
  }

  return (
    <div className="reference-page">
      <header className="page-header reference-header">
        <div className="page-header-row">
          <div>
            <p className="eyebrow">免存档局内百科 · 1.03.5 数据核验</p>
            <h1>资料图鉴</h1>
            <p>按夜晚 Boss 与地形反推隐藏夜王，查阅 87 位首领弱点抗性与词条叠加规则。</p>
          </div>
          <nav className="reference-tabs" aria-label="资料图鉴">
            {tabs.map(([key, title]) => (
              <a
                key={key}
                href={'/reference?tab=' + key}
                aria-current={tab === key ? 'page' : undefined}
                onClick={(event) => navigate(event)}
              >
                {title}
              </a>
            ))}
          </nav>
        </div>
      </header>

      {tab === 'predict' && (
        <PredictorPanel
          filters={predictorFilters}
          hasSave={hasSave}
          onChangeFilters={onChangePredictorFilters}
          onBossTargets={onBossTargets}
          onNavigate={(event) => navigate(event, 'predictor')}
        />
      )}
      {tab === 'boss' && (
        <BossPanel
          key={bossId ?? 'default'}
          initialBossId={bossId}
          hasSave={hasSave}
          fromPredictor={fromPredictor}
          onBackToPredictor={(event) => navigate(event)}
          onBossTargets={onBossTargets}
        />
      )}
      {tab === 'stack' && <StackingPanel hasSave={hasSave} onSearchEffect={onSearchEffect} />}
    </div>
  )
}
