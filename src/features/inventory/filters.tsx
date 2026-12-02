import { useState, type ChangeEvent } from 'react'
import type { EffectPolarity } from '@/domain/effect/types'
import type { EffectFilter, InventoryFilter } from '@/domain/inventory/filter'
import { emptyFilter } from '@/domain/inventory/filter'
import { Select } from '@/features/controls/select'
import { colors, heroes, kinds, qualities } from '@/i18n/labels'
import type { FilterTemplate } from '@/storage/preferences'
import { EffectFilterInput } from './effect-filter-input'

const numeric = (event: ChangeEvent<HTMLInputElement>) =>
  Number.isSafeInteger(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined

function EffectFields({
  title,
  options,
  value,
  onChange,
}: {
  title: string
  options: readonly number[]
  value: EffectFilter
  onChange: (value: EffectFilter) => void
}) {
  return (
    <fieldset className="effect-fields">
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
    </fieldset>
  )
}

interface FiltersProps {
  value: InventoryFilter
  effectOptions: Record<EffectPolarity, readonly number[]>
  templates: FilterTemplate[]
  referencesKnown: boolean
  onChange: (value: InventoryFilter) => void
  onSave: (name: string, filter: InventoryFilter) => boolean
}
export function Filters({
  value,
  effectOptions,
  templates,
  referencesKnown,
  onChange,
  onSave,
}: FiltersProps) {
  const [version, setVersion] = useState(0)
  const [name, setName] = useState('')
  const change = (updates: Partial<InventoryFilter>) => onChange({ ...value, ...updates })
  const apply = (filter: InventoryFilter) => {
    onChange(filter)
    setVersion((current) => current + 1)
  }
  return (
    <aside className="panel filter-panel">
      <div className="section-heading">
        <h2>筛选</h2>
        <button onClick={() => apply(emptyFilter())}>重置</button>
      </div>
      <label>
        搜索遗物
        <input
          type="search"
          value={value.query}
          placeholder="名称、词条或 ID"
          onChange={(event) => change({ query: event.target.value })}
        />
      </label>
      <details className="advanced-filters" open>
        <summary>更多筛选</summary>
        <div className="form-pair">
          <Select
            label="类型"
            value={value.kind ?? ''}
            onChange={(kind) => change({ kind: (kind || undefined) as InventoryFilter['kind'] })}
            options={[
              { value: '', label: '全部' },
              ...Object.entries(kinds).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            label="颜色"
            value={value.color ?? ''}
            onChange={(color) =>
              change({ color: (color || undefined) as InventoryFilter['color'] })
            }
            options={[
              { value: '', label: '全部' },
              ...Object.entries(colors).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            label="品质"
            value={value.quality ?? ''}
            onChange={(quality) =>
              change({ quality: (quality || undefined) as InventoryFilter['quality'] })
            }
            options={[
              { value: '', label: '全部' },
              ...Object.entries(qualities).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            label="收藏"
            value={String(value.favorite ?? '')}
            onChange={(favorite) =>
              change({ favorite: favorite ? favorite === 'true' : undefined })
            }
            options={[
              { value: '', label: '全部' },
              { value: 'true', label: '已收藏' },
              { value: 'false', label: '未收藏' },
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
        <EffectFields
          key={`positive-${version}`}
          title="正面"
          options={effectOptions.positive}
          value={value.positive}
          onChange={(positive) => change({ positive })}
        />
        <EffectFields
          key={`negative-${version}`}
          title="负面"
          options={effectOptions.negative}
          value={value.negative}
          onChange={(negative) => change({ negative })}
        />
        <Select
          label="载入筛选模板"
          placeholder="选择模板"
          value={undefined}
          onChange={(id) => {
            const template = templates.find((item) => item.id === id)
            if (template) apply(template.filter)
          }}
          options={templates.map(({ id, name }) => ({ value: id, label: name }))}
        />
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
      </details>
    </aside>
  )
}
