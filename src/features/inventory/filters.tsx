import { useState, type ChangeEvent } from 'react'
import type { EffectPolarity } from '@/domain/effect/types'
import type { EffectFilter, InventoryFilter } from '@/domain/inventory/filter'
import { Select } from '@/features/controls/select'
import { heroes, qualities } from '@/i18n/labels'
import type { FilterTemplate } from '@/storage/preferences'
import { EffectFilterInput } from './effect-filter-input'

const numeric = (event: ChangeEvent<HTMLInputElement>) =>
  Number.isSafeInteger(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined

function EffectFields({
  title,
  polarity,
  options,
  value,
  onChange,
}: {
  title: string
  polarity: EffectPolarity
  options: readonly number[]
  value: EffectFilter
  onChange: (value: EffectFilter) => void
}) {
  return (
    <fieldset className="effect-fields" data-polarity={polarity}>
      <legend>{title}词条</legend>
      <EffectFilterInput
        label={title + '包含'}
        options={options}
        value={value.include}
        onChange={(include) => onChange({ ...value, include })}
      />
      <Select
        label={title + '匹配方式'}
        value={value.match}
        onChange={(match) => onChange({ ...value, match })}
        options={[
          { value: 'all', label: '全部包含' },
          { value: 'any', label: '包含任一' },
        ]}
      />
      <EffectFilterInput
        label={title + '排除'}
        options={options}
        value={value.exclude}
        onChange={(exclude) => onChange({ ...value, exclude })}
      />
      <details className="tier-details">
        <summary>等级范围（可选）</summary>
        <div className="form-pair">
          <label>
            {title}最低等级
            <input
              type="number"
              min={0}
              value={value.minTier ?? ''}
              onChange={(event) => onChange({ ...value, minTier: numeric(event) })}
            />
          </label>
          <label>
            {title}最高等级
            <input
              type="number"
              min={0}
              value={value.maxTier ?? ''}
              onChange={(event) => onChange({ ...value, maxTier: numeric(event) })}
            />
          </label>
        </div>
      </details>
    </fieldset>
  )
}

interface FiltersProps {
  version: number
  value: InventoryFilter
  effectOptions: Record<EffectPolarity, readonly number[]>
  templates: FilterTemplate[]
  referencesKnown: boolean
  mobileOpen?: boolean
  onCloseMobile?: () => void
  onChange: (value: InventoryFilter) => void
  onReset: () => void
  onSave: (name: string, filter: InventoryFilter) => boolean
  onDeleteTemplate?: (id: string) => void
}
export function Filters({
  version,
  value,
  effectOptions,
  templates,
  referencesKnown,
  mobileOpen,
  onCloseMobile,
  onChange,
  onSave,
  onDeleteTemplate,
}: FiltersProps) {
  const [localVersion, setLocalVersion] = useState(0)
  const [name, setName] = useState('')
  const effectiveVersion = version + localVersion
  const change = (updates: Partial<InventoryFilter>) => onChange({ ...value, ...updates })
  const apply = (filter: InventoryFilter) => {
    onChange(filter)
    setLocalVersion((current) => current + 1)
  }
  return (
    <aside className="panel filter-panel" data-mobile-open={mobileOpen ? 'true' : undefined}>
      <div className="section-heading">
        <h2>词条组合过滤</h2>
        <div className="actions" style={{ marginTop: 0 }}>
          <span>组间 AND</span>
          {onCloseMobile && (
            <button type="button" className="quiet filter-drawer-close" onClick={onCloseMobile}>
              收起
            </button>
          )}
        </div>
      </div>
      <EffectFields
        key={`positive-${effectiveVersion}`}
        title="正面"
        polarity="positive"
        options={effectOptions.positive}
        value={value.positive}
        onChange={(positive) => change({ positive })}
      />
      <EffectFields
        key={`negative-${effectiveVersion}`}
        title="负面"
        polarity="negative"
        options={effectOptions.negative}
        value={value.negative}
        onChange={(negative) => change({ negative })}
      />
      <details className="advanced-filters">
        <summary>属性与角色筛选</summary>
        <div className="form-pair">
          <Select
            label="品质"
            value={value.quality ?? ''}
            onChange={(quality) =>
              change({ quality: (quality || undefined) as InventoryFilter['quality'] })
            }
            options={[
              { value: '', label: '全部' },
              ...Object.entries(qualities).map(([val, label]) => ({ value: val, label })),
            ]}
          />
          <Select
            label="配装引用"
            disabled={!referencesKnown}
            value={referencesKnown ? String(value.referenced ?? '') : ''}
            onChange={(referenced) =>
              change({ referenced: referenced ? referenced === 'true' : undefined })
            }
            options={[
              { value: '', label: referencesKnown ? '全部' : '引用待确认' },
              { value: 'true', label: '已引用' },
              { value: 'false', label: '未引用' },
            ]}
          />
          <Select
            label="适用角色"
            value={value.heroId ?? ''}
            onChange={(heroId) => change({ heroId: heroId || undefined })}
            options={[
              { value: '', label: '全部' },
              ...heroes.map((label, index) => ({ value: index + 1, label })),
            ]}
          />
        </div>
        {value.heroId && <p className="muted">角色筛选仅匹配已有适用性定义的词条。</p>}
      </details>
      <div className="template-section">
        <Select
          label="载入筛选模板"
          placeholder="选择模板"
          value={undefined}
          onChange={(id) => {
            const template = templates.find((item) => item.id === id)
            if (template) apply(template.filter)
          }}
          options={templates.map(({ id, name: label }) => ({ value: id, label }))}
        />
        {templates.length > 0 && (
          <div className="template-chips" role="group" aria-label="快捷筛选模板">
            {templates.map((template) => (
              <span key={template.id} className="template-chip">
                <button
                  type="button"
                  className="template-chip-apply"
                  onClick={() => apply(template.filter)}
                >
                  {template.name}
                </button>
                {onDeleteTemplate && (
                  <button
                    type="button"
                    className="template-chip-remove"
                    aria-label={`移除快捷模板 ${template.name}`}
                    onClick={() => onDeleteTemplate(template.id)}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim() && onSave(name.trim(), value)) setName('')
          }}
        >
          <input
            aria-label="筛选模板名称"
            placeholder="筛选模板名称"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
          <button disabled={!name.trim()}>保存筛选</button>
        </form>
      </div>
    </aside>
  )
}
