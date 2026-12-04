import { useState, type MouseEvent } from 'react'
import { findBoss } from '@/domain/reference/boss-reference'
import {
  nightlordPatterns,
  predictNightlords,
  updateNightlordFilters,
  type NightlordFilters,
} from '@/domain/reference/predictor'
import { Select } from '@/features/controls/select'
import { attributeLabels } from './attribute-labels'
import { nightlordPortrait } from './nightlord-portraits'

interface PredictorPanelProps {
  filters: NightlordFilters
  onChangeFilters: (filters: NightlordFilters) => void
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void
}

const filterLabels = {
  shiftingEarth: '特异地形',
  night1: '第一夜 Boss',
  night2: '第二夜 Boss',
  specialEvent: '局内特殊事件',
} as const

type FilterKey = keyof typeof filterLabels

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })

export function PredictorPanel({ filters, onChangeFilters, onNavigate }: PredictorPanelProps) {
  const [secondNightReset, setSecondNightReset] = useState(false)
  const prediction = predictNightlords(filters)
  const firstNightPrediction =
    filters.night1 && filters.night2
      ? predictNightlords({ ...filters, night2: undefined })
      : prediction
  const secondNightMainBosses = [...prediction.mainBossOptions.night2]
    .sort((left, right) => right.count - left.count)
    .map(({ value }) => patternLabel('night2', value))

  function changeFilters(changes: Partial<NightlordFilters>) {
    const next = updateNightlordFilters(filters, changes)
    setSecondNightReset(Boolean(filters.night2 && !next.night2 && !('night2' in changes)))
    onChangeFilters(next)
  }

  function filterSelect(key: FilterKey) {
    const fieldPrediction = key === 'night1' ? firstNightPrediction : prediction
    const options =
      key === 'night2' && filters.night1
        ? [...fieldPrediction.options.night2].sort((left, right) => right.count - left.count)
        : fieldPrediction.options[key]
    const mainBossOptions =
      filters.includeExtraBosses && (key === 'night1' || key === 'night2')
        ? fieldPrediction.mainBossOptions[key]
        : undefined
    return (
      <Select
        label={filterLabels[key]}
        value={filters[key] ?? ''}
        aria-describedby={
          key === 'night2' && (filters.night1 || secondNightReset)
            ? 'reference-night2-main'
            : undefined
        }
        options={[
          { value: '', label: '未确认' },
          ...options.map(({ value, count }) => {
            let encounter = ''
            if (mainBossOptions) {
              const mainCount = mainBossOptions.find((option) => option.value === value)?.count ?? 0
              if (mainCount < count) encounter = mainCount ? ' · 主战或额外遭遇' : ' · 额外遭遇'
            }
            return { value, label: `${patternLabel(key, value)}${encounter} · ${count} 套` }
          }),
        ]}
        onChange={(value) => changeFilters({ [key]: value || undefined })}
      />
    )
  }

  const locked = prediction.candidates.length === 1

  return (
    <div className="reference-columns">
      <section className="panel reference-panel" aria-labelledby="reference-predict-heading">
        <div className="reference-heading">
          <h2 id="reference-predict-heading">深夜隐藏夜王推理</h2>
          <button
            type="button"
            className="quiet reference-compact-button"
            onClick={() => {
              setSecondNightReset(false)
              onChangeFilters({})
            }}
          >
            重置
          </button>
        </div>
        <div className="reference-selects">
          {filterSelect('shiftingEarth')}
          {filterSelect('night1')}
          <div>
            {filterSelect('night2')}
            <p
              id="reference-night2-main"
              className="reference-night-boss-hint muted"
              aria-live="polite"
            >
              {secondNightReset && '第二夜已恢复为未确认。'}
              {filters.night1 &&
                (secondNightMainBosses.length ? (
                  <>
                    {secondNightMainBosses.length === 1 ? '第二夜主战仅有' : '第二夜主战可选'}{' '}
                    <span>{secondNightMainBosses.join('、')}</span>
                  </>
                ) : (
                  '当前线索没有匹配的第二夜主战'
                ))}
            </p>
          </div>
          <div className="reference-extra-bosses">
            <label>
              <input
                type="checkbox"
                checked={filters.includeExtraBosses ?? false}
                aria-describedby="reference-boss-scope"
                onChange={(event) =>
                  changeFilters({ includeExtraBosses: event.currentTarget.checked })
                }
              />
              包含额外遭遇
            </label>
            <small id="reference-boss-scope" className="muted">
              默认仅匹配主战
            </small>
          </div>
          <details>
            <summary>
              补充局内事件
              {filters.specialEvent && (
                <small> · {patternLabel('specialEvent', filters.specialEvent)}</small>
              )}
            </summary>
            {filterSelect('specialEvent')}
          </details>
          <div className="reference-quick-demos">
            <button
              type="button"
              className="reference-compact-button"
              onClick={() => {
                setSecondNightReset(false)
                onChangeFilters({ night1: 'Bell Bearing Hunter' })
              }}
            >
              试一下：Day1 铃珠猎人
            </button>
            <button
              type="button"
              className="reference-compact-button"
              onClick={() => {
                setSecondNightReset(false)
                onChangeFilters({ night1: 'Gaping Dragon', night2: 'Nameless King' })
              }}
            >
              试一下：贪食魔龙 + 无名王者
            </button>
          </div>
        </div>
      </section>

      <section className="panel reference-panel" aria-labelledby="reference-candidates-heading">
        <div className="reference-heading reference-candidates-header">
          <div className="reference-candidates-title">
            <h2 id="reference-candidates-heading">候选夜王</h2>
            {locked && (
              <span className="reference-chip" data-tone="good">
                已锁定夜王
              </span>
            )}
            <span className="muted reference-match-count" role="status">
              命中 {prediction.matchedPatterns} / {prediction.totalPatterns} 套模式
            </span>
          </div>
          <p className="reference-chips reference-prep">
            <span
              className="reference-chip"
              data-tone={prediction.recommendedAttributes.length ? 'good' : undefined}
            >
              {prediction.recommendedAttributes.length
                ? '推荐 ' +
                  prediction.recommendedAttributes
                    .map((attribute) => attributeLabels[attribute])
                    .join('、')
                : '暂无共通推荐'}
            </span>
            <span
              className="reference-chip"
              data-tone={prediction.avoidAttributes.length ? 'caution' : undefined}
            >
              {prediction.avoidAttributes.length
                ? '避开 ' +
                  prediction.avoidAttributes
                    .map((attribute) => attributeLabels[attribute])
                    .join('、')
                : '暂无共通避坑'}
            </span>
          </p>
        </div>
        {prediction.candidates.length ? (
          <ul className="reference-candidate-list">
            {prediction.candidates.map(({ nightlordId, count, probability }) => {
              const boss = findBoss(nightlordId)
              const primaryWeakness = boss?.weaknesses[0]
              return (
                <li key={nightlordId}>
                  <a
                    href={'/reference?tab=boss&' + new URLSearchParams({ boss: nightlordId })}
                    onClick={onNavigate}
                    className="reference-candidate"
                    data-locked={locked ? 'true' : undefined}
                  >
                    <span className="reference-candidate-line">
                      <span className="reference-candidate-identity">
                        <img
                          className="reference-portrait"
                          src={nightlordPortrait(nightlordId)}
                          alt=""
                        />
                        <strong>{boss?.name ?? nightlordId}</strong>
                        {boss?.subtitle && <span className="muted">{boss.subtitle}</span>}
                        {primaryWeakness && (
                          <span className="reference-chip" data-tone="good">
                            {formatWeakBadge(primaryWeakness)}
                          </span>
                        )}
                      </span>
                      <span className="reference-candidate-numbers">
                        <span className="muted">{count} 套</span>
                        <strong>{percent.format(probability)}</strong>
                      </span>
                    </span>
                    <span className="reference-probability-track" aria-hidden="true">
                      <span style={{ width: percent.format(probability) }} />
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="empty">当前条件没有命中已收录模式，可重置后再选。</p>
        )}
        <p className="muted reference-source-note">
          {nightlordPatterns.coverage === 'full-520'
            ? '已收录本体及 DLC 共 520 套模式；百分比为命中模式占比。'
            : '当前仅按已核实的本体标准模式推理，DLC 可能产生其他结果。'}
          {nightlordPatterns.sources.map((source) => (
            <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
              {source.name}
            </a>
          ))}
        </p>
      </section>
    </div>
  )
}

function formatWeakBadge(weakness: string): string {
  return weakness.length <= 4 && !weakness.startsWith('弱') ? `弱 ${weakness}` : weakness
}

function patternLabel(key: FilterKey, value: string): string {
  if (key === 'shiftingEarth') return nightlordPatterns.labels.shiftingEarths[value] ?? value
  if (key === 'specialEvent') return nightlordPatterns.labels.specialEvents[value] ?? value
  return findBoss(value)?.name ?? value
}
