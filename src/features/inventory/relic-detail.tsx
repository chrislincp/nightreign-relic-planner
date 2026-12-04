import { useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import type { CleanupCandidate } from '@/domain/inventory/cleanup'
import { checkRelicLegality } from '@/domain/relic/legality'
import type { Relic } from '@/domain/relic/types'
import { effectStackBadge } from '@/features/effects/stack-meta'
import { colors, heroLabel, kinds, qualities, relicLabel } from '@/i18n/labels'
import { RelicEffects } from './relic-effects'
import { RelicSwatch } from './relic-list'
import { CleanupComparison } from './cleanup-comparison'

export interface RelicPresetReference {
  heroId: number
  name: string
  recordIndex: number
}

export function RelicDetail({
  relic,
  cleanupCandidate,
  referenced,
  presetRefs,
  onOpenPresetHero,
  onTryRelic,
  onPinRequiredRelic,
}: {
  relic?: Relic
  cleanupCandidate?: CleanupCandidate
  referenced?: boolean
  presetRefs?: readonly RelicPresetReference[]
  onOpenPresetHero?: (heroId: number) => void
  onTryRelic?: (relic: Relic) => void
  onPinRequiredRelic?: (relic: Relic) => void
}) {
  const [copiedId, setCopiedId] = useState('')
  if (!relic)
    return (
      <aside className="panel panel-altar detail-panel" aria-label="遗物详情">
        <h2>遗物详情</h2>
        <p className="muted">从中间列表选择一件遗物，查看完整词条释义与实例引用。</p>
      </aside>
    )
  const legality = checkRelicLegality(relic)
  return (
    <aside className="panel panel-altar detail-panel" aria-label="遗物详情">
      <div className="detail-title">
        <RelicSwatch relic={relic} />
        <div>
          <div className="detail-heading-row">
            <h2>{relicLabel(relic)}</h2>
            {!legality.legal && <span className="relic-illegal-badge">非法</span>}
          </div>
          <p>
            {colors[relic.color]} · {qualities[relic.quality]} · {kinds[relic.kind]}
            {relic.favorite ? ' · ★ 收藏' : ''}
          </p>
        </div>
      </div>
      {!legality.legal && (
        <div className="detail-legality-alert" role="note">
          <strong>⚠ 检测到异常 / 非法遗物（不符合 1.03.5 官方规则）</strong>
          <ul>
            {legality.issues.map((issue, index) => (
              <li key={`${issue.code}-${index}`}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}
      {cleanupCandidate ? (
        <CleanupComparison candidate={cleanupCandidate} />
      ) : (
        <section className="effect-section">
          <h3>词条</h3>
          {relic.positiveEffects.length || relic.negativeEffects.length ? (
            <RelicEffects
              relic={relic}
              renderMeta={({ effectId }) => {
                const effect = gameRules.effects.get(effectId)
                const stack = effectStackBadge(effect)
                const heroScope =
                  effect?.applicableHeroes === undefined
                    ? '角色适用性待确认'
                    : effect.applicableHeroes === 'any'
                      ? '适用所有角色'
                      : effect.applicableHeroes.map(heroLabel).join(' / ')
                return `ID ${effectId} · ${effect?.tier === undefined ? '等级待确认' : `等级 ${effect.tier}`} · ${heroScope} · ${stack.label}`
              }}
            />
          ) : (
            <p className="muted">无</p>
          )}
        </section>
      )}
      <dl className="metadata">
        <div>
          <dt>实例</dt>
          <dd className="instance-id-row">
            <code>{relic.stableInstanceId}</code>
            <button
              type="button"
              className="quiet copy-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(relic.stableInstanceId)
                setCopiedId(relic.stableInstanceId)
                window.setTimeout(() => setCopiedId(''), 1800)
              }}
            >
              {copiedId === relic.stableInstanceId ? '已复制' : '复制'}
            </button>
          </dd>
        </div>
        <div>
          <dt>收藏</dt>
          <dd>{relic.favorite === undefined ? '未知' : relic.favorite ? '已收藏' : '未收藏'}</dd>
        </div>
        <div>
          <dt>原生配装引用</dt>
          <dd>
            {referenced === undefined ? (
              '待确认'
            ) : presetRefs && presetRefs.length > 0 ? (
              <div className="detail-preset-refs">
                {presetRefs.map((ref) =>
                  onOpenPresetHero ? (
                    <button
                      key={`${ref.heroId}-${ref.recordIndex}`}
                      type="button"
                      className="preset-ref-chip"
                      onClick={() => onOpenPresetHero(ref.heroId)}
                    >
                      {heroLabel(ref.heroId)} · {ref.name}
                    </button>
                  ) : (
                    <span key={`${ref.heroId}-${ref.recordIndex}`} className="preset-ref-chip">
                      {heroLabel(ref.heroId)} · {ref.name}
                    </span>
                  ),
                )}
              </div>
            ) : referenced ? (
              '已引用'
            ) : (
              '当前已读取记录中未引用'
            )}
          </dd>
        </div>
        <div>
          <dt>来源</dt>
          <dd>{relic.source === 'fixed' ? '固定' : relic.source === 'random' ? '随机' : '未知'}</dd>
        </div>
      </dl>
      {(onPinRequiredRelic || onTryRelic) && (
        <div className="detail-bridge-actions">
          {onPinRequiredRelic && (
            <button type="button" className="primary" onClick={() => onPinRequiredRelic(relic)}>
              设为智能配装必带
            </button>
          )}
          {onTryRelic && (
            <button type="button" onClick={() => onTryRelic(relic)}>
              在手动配装中试用
            </button>
          )}
        </div>
      )}
    </aside>
  )
}
