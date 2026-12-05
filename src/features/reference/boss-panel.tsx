import { useMemo, useRef, useState, type MouseEvent } from 'react'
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
import { BossPortraitFrame } from './boss-portrait-frame'
import { resolveBossPortraitTone } from './boss-portrait-tone'
import { useBossPortraits } from './boss-portraits'

interface BossPanelProps {
  initialBossId?: string
  hasSave: boolean
  fromPredictor?: boolean
  onBackToPredictor?: (event: MouseEvent<HTMLAnchorElement>) => void
  onBossTargets: (id: string, name: string, effectIds: readonly number[], portrait?: string) => void
}

const categoryChoices: readonly (readonly [BossCategoryFilter, string])[] = [
  ['all', '全部'],
  ['nightlord', '夜王'],
  ['night1', '第一夜'],
  ['night2', '第二夜'],
  ['field', '野外强敌'],
]

const categories: Readonly<Record<BossCategory, string>> = {
  nightlord: '夜王',
  night1: '第一夜',
  night2: '第二夜',
  field: '野外强敌',
}
const physicalKeys: readonly DamageAttribute[] = ['standard', 'slash', 'strike', 'pierce']
const elementalKeys: readonly DamageAttribute[] = ['magic', 'fire', 'lightning', 'holy']
const statusKeys = Object.keys(statusAttributes) as StatusAttribute[]
const fieldPortraitLabels = {
  blue: '蓝框：地图普通标记',
  purple: '紫框：地图红边强敌标记',
  mixed: '蓝紫双色框：随遭遇地点变化，可为普通或野外强敌',
  unknown: '灰框：地图标记分级待确认',
}

export function BossPanel({
  initialBossId,
  hasSave,
  fromPredictor = false,
  onBackToPredictor,
  onBossTargets,
}: BossPanelProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<BossCategoryFilter>('all')
  const [selectedId, setSelectedId] = useState(initialBossId)
  const detail = useRef<HTMLElement>(null)
  const getBossPortrait = useBossPortraits()

  const categoryCounts = useMemo(
    () =>
      Object.fromEntries(
        categoryChoices.map(([value]) => [value, filterBosses('', value).length]),
      ) as Record<BossCategoryFilter, number>,
    [],
  )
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
            placeholder="搜名称、俗称或英文（如：三头犬、蒙格、舞狮）"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <div className="reference-filters" role="group" aria-label="Boss 分类">
          {categoryChoices.map(([value, text]) => (
            <button
              type="button"
              className="reference-compact-button btn-count-host"
              key={value}
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {text}
              <span className="btn-count" aria-hidden="true">
                {categoryCounts[value]}
              </span>
            </button>
          ))}
        </div>
        {bosses.length ? (
          <ul className="reference-boss-list">
            {bosses.map((boss) => {
              const portrait = getBossPortrait(boss.id)
              return (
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
                    <span className="reference-boss-row-lead">
                      {portrait && (
                        <BossPortraitFrame
                          tone={resolveBossPortraitTone(boss)}
                          className="reference-boss-row-portrait"
                          imageClassName="reference-boss-row-avatar"
                          src={portrait}
                        />
                      )}
                      <span className="reference-boss-row-name">
                        <strong>{boss.name}</strong>
                        {boss.subtitle && <span className="muted">{boss.subtitle}</span>}
                      </span>
                    </span>
                    {boss.weaknesses[0] ? (
                      <span className="reference-chip" data-tone="good">
                        {formatWeakLabel(boss.weaknesses[0])}
                      </span>
                    ) : (
                      <span className="reference-chip" data-tone="muted">
                        无
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="empty empty-with-action" role="status">
            <p>没有符合条件的 Boss。</p>
            {(query || category !== 'all') && (
              <button
                type="button"
                className="reference-compact-button"
                onClick={() => {
                  setQuery('')
                  setCategory('all')
                }}
              >
                清空筛选
              </button>
            )}
          </div>
        )}
      </section>

      {selected && (
        <section
          className="panel panel-altar reference-panel reference-detail-sticky"
          ref={detail}
          aria-labelledby="reference-boss-name"
        >
          <BossDetail
            boss={selected}
            portrait={getBossPortrait(selected.id)}
            hasSave={hasSave}
            fromPredictor={fromPredictor}
            onBackToPredictor={onBackToPredictor}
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
  fromPredictor,
  onBackToPredictor,
  onBossTargets,
}: {
  boss: BossReference
  portrait?: string
  hasSave: boolean
  fromPredictor: boolean
  onBackToPredictor?: (event: MouseEvent<HTMLAnchorElement>) => void
  onBossTargets: BossPanelProps['onBossTargets']
}) {
  const targetEffectIds = getBossTargetEffectIds(boss)
  const precision = boss.precision === 'npcparam-verified' ? '参数已核实' : '社区摘要'
  const sources = bossReferences.sources.filter(({ id }) => boss.sourceIds.includes(id))
  const zhAliases = boss.aliases.filter((alias) => /[\u4e00-\u9fff]/.test(alias))
  const portraitTone = resolveBossPortraitTone(boss)
  const fieldOnly = boss.categories.length === 1 && boss.categories[0] === 'field'

  return (
    <>
      {fromPredictor && onBackToPredictor && (
        <a
          className="reference-back-link"
          href="/reference?tab=predict"
          onClick={onBackToPredictor}
        >
          ← 返回夜王推理
        </a>
      )}
      <div className="reference-boss-hero" data-has-portrait={portrait ? 'true' : undefined}>
        {portrait && (
          <BossPortraitFrame
            tone={portraitTone}
            className="reference-boss-portrait-badge"
            src={portrait}
          />
        )}
        <div className="reference-boss-hero-body">
          <div className="reference-boss-headline">
            <div className="reference-boss-name-line">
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
            {fieldOnly && portraitTone !== 'gold' && (
              <p className="muted reference-boss-meta">{fieldPortraitLabels[portraitTone]}</p>
            )}
            {zhAliases.length > 0 && (
              <p className="muted reference-boss-aliases">
                俗称：{zhAliases.slice(0, 6).join('、')}
              </p>
            )}
          </div>

          <div className="reference-chips" aria-label="弱点与抗性摘要">
            {boss.weaknesses.length > 0 ? (
              boss.weaknesses.map((text) => (
                <span className="reference-chip" key={text} data-tone="good">
                  {formatWeakLabel(text)}
                </span>
              ))
            ) : (
              <span className="reference-chip" data-tone="muted">
                弱点：无
              </span>
            )}
            {boss.resistances.map((text) => (
              <span className="reference-chip" key={text} data-tone="caution">
                抗 {text}
              </span>
            ))}
          </div>

          {targetEffectIds.length > 0 && (
            <div className="reference-boss-hero-actions">
              <button
                type="button"
                className="primary reference-boss-cta"
                onClick={() => onBossTargets(boss.id, boss.name, targetEffectIds, portrait)}
              >
                按弱点去智能配装
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="reference-boss-group">
        <h3>
          伤害修正 <small>正数弱点增伤 · 负数抗性减伤</small>
        </h3>
        <div className="reference-heat-sections">
          <div>
            <span className="reference-heat-label">物理</span>
            <dl className="reference-heat-grid">
              {physicalKeys.map((key) => {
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
          <div>
            <span className="reference-heat-label">属性</span>
            <dl className="reference-heat-grid">
              {elementalKeys.map((key) => {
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
        </div>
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
      {fieldOnly && (
        <p className="reference-field-portrait-sources muted">
          <span>野外头像分级依据为地图普通标记和红边标记。</span>
          <a
            href="https://thefifthmatt.github.io/nightreign/gladius/025.html"
            target="_blank"
            rel="noreferrer"
          >
            地图 #025
          </a>
          <a
            href="https://thefifthmatt.github.io/nightreign/straghess/1178.html"
            target="_blank"
            rel="noreferrer"
          >
            地图 #1178
          </a>
        </p>
      )}
    </>
  )
}
