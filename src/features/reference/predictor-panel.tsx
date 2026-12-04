import type { MouseEvent } from 'react'
import { findBoss } from '@/domain/reference/boss-reference'
import {
  nightlordPatterns,
  predictNightlords,
  type NightlordFilters,
} from '@/domain/reference/predictor'
import { Select } from '@/features/controls/select'
import { attributeLabels } from './attribute-labels'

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

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })

export function PredictorPanel({ filters, onChangeFilters, onNavigate }: PredictorPanelProps) {
  const prediction = predictNightlords(filters)

  function filterSelect(key: keyof NightlordFilters) {
    return (
      <Select
        label={filterLabels[key]}
        value={filters[key] ?? ''}
        options={[
          { value: '', label: '未确认' },
          ...prediction.options[key].map(({ value, count }) => ({
            value,
            label: `${patternLabel(key, value)} · ${count} 套`,
          })),
        ]}
        onChange={(value) => onChangeFilters({ ...filters, [key]: value || undefined })}
      />
    )
  }

  return (
    <div className="reference-columns">
      <section className="panel reference-panel" aria-labelledby="reference-predict-heading">
        <div className="reference-heading">
          <h2 id="reference-predict-heading">深夜隐藏夜王推理</h2>
          <button
            type="button"
            className="quiet reference-compact-button"
            onClick={() => onChangeFilters({})}
          >
            重置
          </button>
        </div>
        <div className="reference-selects">
          {filterSelect('shiftingEarth')}
          {filterSelect('night1')}
          {filterSelect('night2')}
          <details>
            <summary>
              补充局内事件
              {filters.specialEvent && (
                <small> · {patternLabel('specialEvent', filters.specialEvent)}</small>
              )}
            </summary>
            {filterSelect('specialEvent')}
          </details>
        </div>
      </section>

      <section className="panel reference-panel" aria-labelledby="reference-candidates-heading">
        <div className="reference-heading">
          <h2 id="reference-candidates-heading">候选夜王</h2>
          <span className="muted" role="status">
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
                prediction.avoidAttributes.map((attribute) => attributeLabels[attribute]).join('、')
              : '暂无共通避坑'}
          </span>
        </p>
        {prediction.candidates.length ? (
          <ul className="reference-candidate-list">
            {prediction.candidates.map(({ nightlordId, count, probability }) => {
              const boss = findBoss(nightlordId)
              return (
                <li key={nightlordId}>
                  <a
                    href={'/reference?tab=boss&' + new URLSearchParams({ boss: nightlordId })}
                    onClick={onNavigate}
                    className="reference-candidate"
                  >
                    <span className="reference-candidate-line">
                      <strong>{boss?.name ?? nightlordId}</strong>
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
            ? '已收录本体及 DLC 深夜扩展模式。'
            : '当前仅按已核实的本体标准模式推理，DLC 可能产生其他结果。'}
          百分比为命中模式占比，未按游戏内实际出现率加权。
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

function patternLabel(key: keyof NightlordFilters, value: string): string {
  if (key === 'shiftingEarth') return nightlordPatterns.labels.shiftingEarths[value] ?? value
  if (key === 'specialEvent') return nightlordPatterns.labels.specialEvents[value] ?? value
  return findBoss(value)?.name ?? value
}
