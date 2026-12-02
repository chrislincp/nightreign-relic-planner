import { gameRules } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { colors, qualities, relicLabel } from '@/i18n/labels'
import { RelicEffects } from './relic-effects'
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
    <aside className="panel panel-altar detail-panel" aria-label="遗物详情">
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
      <section className="effect-section">
        <h3>词条</h3>
        {relic.positiveEffects.length || relic.negativeEffects.length ? (
          <RelicEffects
            relic={relic}
            renderMeta={({ effectId }) => {
              const effect = gameRules.effects.get(effectId)
              return `ID ${effectId} · ${effect?.tier === undefined ? '等级待确认' : `等级 ${effect.tier}`} · ${effect?.applicableHeroes === undefined ? '角色适用性待确认' : effect.applicableHeroes === 'any' ? '适用所有角色' : '限定角色'}`
            }}
          />
        ) : (
          <p className="muted">无</p>
        )}
      </section>
    </aside>
  )
}
