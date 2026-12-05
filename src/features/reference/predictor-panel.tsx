import { useState, type MouseEvent } from 'react'
import { findBoss, getBossTargetEffectIds } from '@/domain/reference/boss-reference'
import {
  nightlordPatterns,
  predictNightlords,
  updateNightlordFilters,
  type NightlordFilters,
} from '@/domain/reference/predictor'
import { Select } from '@/features/controls/select'
import { attributeLabels } from './attribute-labels'
import { BossPortraitFrame } from './boss-portrait-frame'
import { resolveBossPortraitTone } from './boss-portrait-tone'
import { useNightlordPortraits } from './boss-portraits'

interface PredictorPanelProps {
  filters: NightlordFilters
  hasSave: boolean
  onChangeFilters: (filters: NightlordFilters) => void
  onBossTargets: (id: string, name: string, effectIds: readonly number[], portrait?: string) => void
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

export function PredictorPanel({
  filters,
  hasSave,
  onChangeFilters,
  onBossTargets,
  onNavigate,
}: PredictorPanelProps) {
  const portraits = useNightlordPortraits()
  const [secondNightReset, setSecondNightReset] = useState(false)
  const prediction = predictNightlords(filters)
  const firstNightPrediction =
    filters.night1 && filters.night2
      ? predictNightlords({ ...filters, night2: undefined })
      : prediction
  const secondNightMainBosses = [...prediction.mainBossOptions.night2]
    .sort((left, right) => right.count - left.count)
    .map(({ value }) => patternLabel('night2', value))
  const hasActiveFilters = Boolean(
    filters.shiftingEarth ||
    filters.night1 ||
    filters.night2 ||
    filters.specialEvent ||
    filters.includeExtraBosses,
  )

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
    const isBossField = key === 'night1' || key === 'night2'
    return (
      <Select
        label={filterLabels[key]}
        value={filters[key] ?? ''}
        searchable={isBossField}
        searchPlaceholder="输入名称、俗称或英文筛选…"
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
            const boss = isBossField ? findBoss(value) : undefined
            return {
              value,
              label: `${patternLabel(key, value)}${encounter} · ${count} 套`,
              keywords: boss
                ? [boss.name, boss.englishName, boss.subtitle ?? '', ...boss.aliases]
                : undefined,
            }
          }),
        ]}
        onChange={(value) => changeFilters({ [key]: value || undefined })}
      />
    )
  }

  const locked = prediction.candidates.length === 1
  const lockedBoss = locked ? findBoss(prediction.candidates[0].nightlordId) : undefined
  const lockedTargets = lockedBoss ? getBossTargetEffectIds(lockedBoss) : []
  const lockedPortrait = lockedBoss ? portraits[lockedBoss.id] : undefined

  return (
    <div className="reference-columns">
      <section className="panel reference-panel" aria-labelledby="reference-predict-heading">
        <div className="reference-heading">
          <h2 id="reference-predict-heading">深夜隐藏夜王推理</h2>
          <button
            type="button"
            className="quiet reference-compact-button"
            disabled={!hasActiveFilters}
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
          {!hasActiveFilters && (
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
          )}
        </div>
      </section>

      <section
        className="panel panel-altar reference-panel"
        aria-labelledby="reference-candidates-heading"
      >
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
              const portrait = portraits[nightlordId]
              return (
                <li key={nightlordId}>
                  <a
                    href={'/reference?tab=boss&' + new URLSearchParams({ boss: nightlordId })}
                    onClick={onNavigate}
                    className="reference-candidate"
                    data-locked={locked ? 'true' : undefined}
                  >
                    <span className="reference-candidate-body">
                      {portrait && (
                        <BossPortraitFrame
                          tone={resolveBossPortraitTone(boss)}
                          className="reference-nightlord-avatar"
                          src={portrait}
                        />
                      )}
                      <span className="reference-candidate-main">
                        <span className="reference-candidate-line">
                          <span className="reference-candidate-identity">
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
                            <span className="reference-candidate-cta" aria-hidden="true">
                              弱点 →
                            </span>
                          </span>
                        </span>
                        <span className="reference-probability-track" aria-hidden="true">
                          <span style={{ width: percent.format(probability) }} />
                        </span>
                      </span>
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="empty">当前条件没有命中已收录模式，可重置后再选。</p>
        )}

        {lockedBoss && (
          <div className="reference-locked-brief">
            <div className="reference-locked-brief-top">
              {lockedPortrait && (
                <BossPortraitFrame
                  tone={resolveBossPortraitTone(lockedBoss)}
                  className="reference-locked-portrait"
                  src={lockedPortrait}
                />
              )}
              <div className="reference-locked-brief-info">
                <h3>
                  备战速览 · {lockedBoss.name}
                  {lockedBoss.subtitle && <small> · {lockedBoss.subtitle}</small>}
                </h3>
                <div className="reference-chips">
                  {lockedBoss.weaknesses.map((text) => (
                    <span className="reference-chip" key={text} data-tone="good">
                      {formatWeakBadge(text)}
                    </span>
                  ))}
                  {lockedBoss.resistances.map((text) => (
                    <span className="reference-chip" key={text} data-tone="caution">
                      抗 {text}
                    </span>
                  ))}
                </div>
                {lockedBoss.mechanic && (
                  <p className="reference-locked-mechanic">{lockedBoss.mechanic}</p>
                )}
              </div>
            </div>
            <div className="reference-locked-actions">
              {lockedTargets.length > 0 && (
                <button
                  type="button"
                  className="primary reference-compact-button"
                  onClick={() =>
                    onBossTargets(lockedBoss.id, lockedBoss.name, lockedTargets, lockedPortrait)
                  }
                >
                  按弱点去智能配装
                </button>
              )}
              <a
                className="reference-inline-link"
                href={'/reference?tab=boss&' + new URLSearchParams({ boss: lockedBoss.id })}
                onClick={onNavigate}
              >
                查看完整弱点与异常抗性 →
              </a>
              {!hasSave && lockedTargets.length > 0 && (
                <small className="muted">导入 .sl2 后可直接一键求解</small>
              )}
            </div>
          </div>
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
