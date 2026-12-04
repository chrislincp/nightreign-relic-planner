import { useRef, useState } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import {
  bossReferences,
  filterBosses,
  getBossTargetEffectIds,
  type BossCategory,
  type BossCategoryFilter,
  type BossReference,
  type DamageAttribute,
  type StatusAttribute,
} from '@/domain/reference/boss-reference'
import { damageAttributes, statusAttributes } from './attribute-labels'
import { useBossPortraits } from './boss-portraits'

interface BossPanelProps {
  initialBossId?: string
  hasSave: boolean
  onBossTargets: (id: string, name: string, effectIds: readonly number[]) => void
}

const categoryChoices = [
  ['all', '全部'],
  ['nightlord', '夜王'],
  ['night-and-field', '守夜与野外'],
] as const

const categories: Readonly<Record<BossCategory, string>> = {
  nightlord: '夜王',
  night1: '第一夜',
  night2: '第二夜',
  field: '野外强敌',
}
const damageKeys = Object.keys(damageAttributes) as DamageAttribute[]
const statusKeys = Object.keys(statusAttributes) as StatusAttribute[]

export function BossPanel({ initialBossId, hasSave, onBossTargets }: BossPanelProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<BossCategoryFilter>('all')
  const [selectedId, setSelectedId] = useState(initialBossId)
  const detail = useRef<HTMLElement>(null)
  const portrait = useBossPortraits()

  const bosses = filterBosses(query, category)
  const selected = bosses.find(({ id }) => id === selectedId) ?? bosses[0]

  return (
    <div className="reference-columns">
      <section className="panel reference-panel" aria-label="Boss 列表">
        <label>
          <span className="sr-only">搜索 Boss</span>
          <input
            type="search"
            maxLength={128}
            placeholder="搜名称、俗称或英文"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <div className="reference-filters" role="group" aria-label="Boss 分类">
          {categoryChoices.map(([value, text]) => (
            <button
              type="button"
              className="reference-compact-button"
              key={value}
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {text}
            </button>
          ))}
        </div>
        {bosses.length ? (
          <ul className="reference-boss-list">
            {bosses.map((boss) => (
              <li key={boss.id}>
                <button
                  type="button"
                  className="reference-boss-row"
                  aria-pressed={selected?.id === boss.id}
                  onClick={() => {
                    setSelectedId(boss.id)
                    if (window.matchMedia('(max-width: 720px)').matches) {
                      detail.current?.scrollIntoView({ block: 'nearest' })
                    }
                  }}
                >
                  <img
                    className="reference-portrait"
                    src={portrait(boss.id)}
                    alt=""
                    loading="lazy"
                  />
                  <span className="reference-boss-row-name">
                    <strong>{boss.name}</strong>
                    {boss.subtitle && <span className="muted">{boss.subtitle}</span>}
                  </span>
                  {boss.weaknesses[0] && (
                    <span className="reference-chip" data-tone="good">
                      {formatWeakLabel(boss.weaknesses[0])}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty" role="status">
            没有符合条件的 Boss。
          </p>
        )}
      </section>

      {selected && (
        <section
          className="panel reference-panel"
          ref={detail}
          aria-labelledby="reference-boss-name"
        >
          <BossDetail
            boss={selected}
            portrait={portrait(selected.id)}
            hasSave={hasSave}
            onBossTargets={onBossTargets}
          />
        </section>
      )}
    </div>
  )
}

function formatWeakLabel(text: string): string {
  return text.length <= 4 && !text.startsWith('弱') ? `弱 ${text}` : text
}

function formatDamageDelta(value: number | undefined): string {
  if (value === undefined) return '待确认'
  const delta = value - 100
  if (delta > 0) return `+${delta}%`
  return `${delta}%`
}

function damageTone(value: number | undefined) {
  if (value === undefined || value === 100) return undefined
  if (value >= 125) return 'good-strong'
  if (value > 100) return 'good'
  if (value <= 65) return 'caution-strong'
  return 'caution'
}

function statusTone(value: number | 'immune' | undefined) {
  if (value === undefined) return undefined
  if (value === 'immune') return 'muted'
  if (value <= 160) return 'good'
  if (value <= 350) return 'info'
  return 'caution'
}

function BossDetail({
  boss,
  portrait,
  hasSave,
  onBossTargets,
}: {
  boss: BossReference
  portrait: string | undefined
  hasSave: boolean
  onBossTargets: BossPanelProps['onBossTargets']
}) {
  const targetEffectIds = getBossTargetEffectIds(boss)
  const precision = boss.precision === 'npcparam-verified' ? '参数已核实' : '社区摘要'
  const sources = bossReferences.sources.filter(({ id }) => boss.sourceIds.includes(id))
  const zhAliases = boss.aliases.filter((alias) => /[\u4e00-\u9fff]/.test(alias))

  return (
    <>
      <div className="reference-heading reference-boss-title">
        <div className="reference-boss-headline">
          <div className="reference-boss-name-line">
            <img className="reference-portrait reference-portrait-detail" src={portrait} alt="" />
            <h2 id="reference-boss-name">{boss.name}</h2>
            {boss.subtitle && <span className="reference-boss-subtitle">· {boss.subtitle}</span>}
          </div>
          <p className="muted reference-boss-meta">
            {[
              ...boss.categories.map((category) => categories[category]),
              ...(boss.dlc ? ['DLC'] : []),
              boss.englishName,
              precision,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {zhAliases.length > 0 && (
            <p className="muted reference-boss-aliases">俗称：{zhAliases.slice(0, 6).join('、')}</p>
          )}
        </div>
        {targetEffectIds.length > 0 && (
          <button
            type="button"
            className="primary reference-boss-cta"
            onClick={() => onBossTargets(boss.id, boss.name, targetEffectIds)}
          >
            按弱点去智能配装
          </button>
        )}
      </div>

      {(boss.weaknesses.length > 0 || boss.resistances.length > 0) && (
        <div className="reference-chips" aria-label="弱点与抗性摘要">
          {boss.weaknesses.map((text) => (
            <span className="reference-chip" key={text} data-tone="good">
              {formatWeakLabel(text)}
            </span>
          ))}
          {boss.resistances.map((text) => (
            <span className="reference-chip" key={text} data-tone="caution">
              抗 {text}
            </span>
          ))}
        </div>
      )}

      <div className="reference-boss-group">
        <h3>
          伤害修正 <small>正数弱点增伤 · 负数抗性减伤</small>
        </h3>
        <dl className="reference-heat-grid">
          {damageKeys.map((key) => {
            const value = boss.affinities[key]
            return (
              <div
                key={key}
                data-tone={damageTone(value)}
                title={value === undefined ? '暂无参数数据' : `承受伤害 ${value}%`}
              >
                <dt>{damageAttributes[key]}</dt>
                <dd>{formatDamageDelta(value)}</dd>
              </div>
            )
          })}
        </dl>
      </div>

      <div className="reference-boss-group">
        <h3>
          异常状态 <small>数值越低越容易触发</small>
        </h3>
        <dl className="reference-chips reference-statuses">
          {statusKeys.map((key) => {
            const value = boss.statuses[key]
            return (
              <div className="reference-chip" key={key} data-tone={statusTone(value)}>
                <dt>{statusAttributes[key]}</dt>
                <dd>{value === undefined ? '待确认' : value === 'immune' ? '免疫' : value}</dd>
              </div>
            )
          })}
        </dl>
      </div>

      {boss.mechanic && (
        <p className="reference-mechanic">
          <strong>破招提示：</strong>
          {boss.mechanic}
        </p>
      )}

      {targetEffectIds.length > 0 ? (
        <div className="reference-boss-targets">
          <div className="reference-chips">
            <span className="muted">推荐词条：</span>
            {targetEffectIds.map((id) => (
              <span className="reference-chip" data-tone="info" key={id}>
                {getEffectLabel(id).trim()}
              </span>
            ))}
          </div>
          {!hasSave && <p className="muted">先导入 .sl2 存档，随后可用此目标求解。</p>}
        </div>
      ) : (
        <p className="muted">此条目暂无可预填的配装目标。</p>
      )}

      <p className="reference-source-note muted">
        数据版本 {bossReferences.version}
        {sources.map(({ id, name, url }) => (
          <a key={id} href={url} target="_blank" rel="noreferrer">
            {name}
          </a>
        ))}
      </p>
    </>
  )
}
