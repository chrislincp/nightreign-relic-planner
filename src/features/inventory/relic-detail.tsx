import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { colors, qualities, relicLabel } from '@/i18n/labels'
import { RelicSwatch } from './relic-list'

export function RelicDetail({ relic, referenced }: { relic?: Relic; referenced?: boolean }) {
  if (!relic)
    return (
      <aside className="panel">
        <h2>遗物详情</h2>
        <p className="muted">从列表选择一件遗物。</p>
      </aside>
    )
  return (
    <aside className="panel detail-panel" aria-label="遗物详情">
      <div className="detail-title">
        <RelicSwatch relic={relic} />
        <div>
          <h2>{relicLabel(relic)}</h2>
          <p>
            {colors[relic.color]} · {qualities[relic.quality]}
          </p>
        </div>
      </div>
      <dl className="metadata">
        <div>
          <dt>实例</dt>
          <dd>
            <code>{relic.stableInstanceId}</code>
          </dd>
        </div>
        <div>
          <dt>收藏</dt>
          <dd>{relic.favorite === undefined ? '未知' : relic.favorite ? '已收藏' : '未收藏'}</dd>
        </div>
        <div>
          <dt>原生配装引用</dt>
          <dd>
            {referenced === undefined ? '待确认' : referenced ? '已引用' : '当前已读取记录中未引用'}
          </dd>
        </div>
        <div>
          <dt>来源</dt>
          <dd>{relic.source === 'fixed' ? '固定' : relic.source === 'random' ? '随机' : '未知'}</dd>
        </div>
      </dl>
      {(
        [
          { title: '正面词条', effects: relic.positiveEffects, type: 'positive' },
          { title: '负面词条', effects: relic.negativeEffects, type: 'negative' },
        ] as const
      ).map(({ title, effects, type }) => (
        <section key={type} className="effect-section">
          <h3>{title}</h3>
          {!effects.length ? (
            <p className="muted">无</p>
          ) : (
            <ul>
              {effects.map((id, index) => {
                const effect = gameRules.effects.get(id)
                return (
                  <li key={index}>
                    <span>{getEffectLabel(id)}</span>
                    <small>{`ID ${id} · ${effect?.tier === undefined ? '等级待确认' : `等级 ${effect.tier}`} · ${effect?.applicableHeroes === undefined ? '角色适用性待确认' : effect.applicableHeroes === 'any' ? '适用所有角色' : '限定角色'}`}</small>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}
    </aside>
  )
}
