import type { CleanupCandidate } from '@/domain/inventory/cleanup'
import { relicLabel } from '@/i18n/labels'
import { RelicEffects } from './relic-effects'

export function CleanupComparison({ candidate }: { candidate: CleanupCandidate }) {
  const { relic, keeper, category, evidence } = candidate
  const duplicate = category === 'duplicate'
  const rationale = duplicate
    ? '同类同色，正负词条完全一致。'
    : [
        '正面词条均有对应',
        evidence.additionalPositiveCount > 0 && `多 ${evidence.additionalPositiveCount} 条正面`,
        evidence.higherTierCount > 0 && `${evidence.higherTierCount} 条正面档位更高`,
        evidence.fewerNegativeCount > 0 && `少 ${evidence.fewerNegativeCount} 条负面`,
      ]
        .filter(Boolean)
        .join('，') + '。'

  return (
    <section className="cleanup-comparison" aria-label="冗余遗物对照">
      <div className="cleanup-comparison-grid">
        {(
          [
            ['建议出售', relic],
            [duplicate ? '保留主件' : '已持有上位', keeper],
          ] as const
        ).map(([heading, item]) => (
          <div className="cleanup-comparison-card" key={item.stableInstanceId}>
            <h3>{heading}</h3>
            <strong>{relicLabel(item)}</strong>
            <small className="muted">
              {item.acquisitionId === undefined
                ? item.stableInstanceId
                : `获取记录 #${item.acquisitionId}`}
            </small>
            <RelicEffects relic={item} />
          </div>
        ))}
      </div>
      <p className="muted">{rationale}</p>
    </section>
  )
}
