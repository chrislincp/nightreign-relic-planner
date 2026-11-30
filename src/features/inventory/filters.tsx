import { useState, type ChangeEvent } from 'react'
import type { EffectFilter, InventoryFilter } from '@/domain/inventory/filter'
import { emptyFilter } from '@/domain/inventory/filter'
import { colors, heroes, kinds, qualities } from '@/i18n/labels'
import type { FilterTemplate } from '@/storage/preferences'

const parseIds = (value: string) =>
  value
    .split(/[,，\s]+/)
    .filter((token) => /^\d+$/.test(token))
    .map(Number)
    .filter(Number.isSafeInteger)
const numeric = (event: ChangeEvent<HTMLInputElement>) =>
  Number.isSafeInteger(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined

function EffectFields({
  title,
  value,
  onChange,
}: {
  title: string
  value: EffectFilter
  onChange: (value: EffectFilter) => void
}) {
  // Keep delimiters while typing instead of rewriting the input with every parsed ID.
  const [include, setInclude] = useState(value.include.join(', '))
  const [exclude, setExclude] = useState(value.exclude.join(', '))
  return (
    <fieldset className="effect-fields">
      <legend>{title}词条</legend>
      <label>
        {title}包含
        <input
          value={include}
          placeholder="词条 ID，用逗号分隔"
          onChange={(event) => {
            setInclude(event.target.value)
            onChange({ ...value, include: parseIds(event.target.value) })
          }}
        />
      </label>
      <label>
        {title}匹配方式
        <select
          value={value.match}
          onChange={(event) =>
            onChange({ ...value, match: event.target.value === 'any' ? 'any' : 'all' })
          }
        >
          <option value="all">全部包含</option>
          <option value="any">包含任一</option>
        </select>
      </label>
      <label>
        {title}排除
        <input
          value={exclude}
          placeholder="排除含任一 ID 的遗物"
          onChange={(event) => {
            setExclude(event.target.value)
            onChange({ ...value, exclude: parseIds(event.target.value) })
          }}
        />
      </label>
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
  templates: FilterTemplate[]
  referencesKnown: boolean
  onChange: (value: InventoryFilter) => void
  onSave: (name: string, filter: InventoryFilter) => boolean
}
export function Filters({ value, templates, referencesKnown, onChange, onSave }: FiltersProps) {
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
          <label>
            类型
            <select
              value={value.kind ?? ''}
              onChange={(event) =>
                change({ kind: (event.target.value || undefined) as InventoryFilter['kind'] })
              }
            >
              <option value="">全部</option>
              {Object.entries(kinds).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            颜色
            <select
              value={value.color ?? ''}
              onChange={(event) =>
                change({ color: (event.target.value || undefined) as InventoryFilter['color'] })
              }
            >
              <option value="">全部</option>
              {Object.entries(colors).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            品质
            <select
              value={value.quality ?? ''}
              onChange={(event) =>
                change({ quality: (event.target.value || undefined) as InventoryFilter['quality'] })
              }
            >
              <option value="">全部</option>
              {Object.entries(qualities).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            收藏
            <select
              value={String(value.favorite ?? '')}
              onChange={(event) =>
                change({ favorite: event.target.value ? event.target.value === 'true' : undefined })
              }
            >
              <option value="">全部</option>
              <option value="true">已收藏</option>
              <option value="false">未收藏</option>
            </select>
          </label>
          <label>
            配装引用
            <select
              disabled={!referencesKnown}
              value={referencesKnown ? String(value.referenced ?? '') : ''}
              onChange={(event) =>
                change({
                  referenced: event.target.value ? event.target.value === 'true' : undefined,
                })
              }
            >
              <option value="">{referencesKnown ? '全部' : '引用待确认'}</option>
              <option value="true">已引用</option>
              <option value="false">未引用</option>
            </select>
          </label>
          <label>
            适用角色
            <select
              value={value.heroId ?? ''}
              onChange={(event) =>
                change({ heroId: event.target.value ? Number(event.target.value) : undefined })
              }
            >
              <option value="">全部</option>
              {heroes.map((hero, index) => (
                <option key={hero} value={index + 1}>
                  {hero}
                </option>
              ))}
            </select>
          </label>
        </div>
        {value.heroId && <p className="muted">角色筛选仅匹配已有适用性定义的词条。</p>}
        <EffectFields
          key={`positive-${version}`}
          title="正面"
          value={value.positive}
          onChange={(positive) => change({ positive })}
        />
        <EffectFields
          key={`negative-${version}`}
          title="负面"
          value={value.negative}
          onChange={(negative) => change({ negative })}
        />
        <label>
          载入筛选模板
          <select
            value=""
            onChange={(event) => {
              const template = templates.find((item) => item.id === event.target.value)
              if (template) apply(template.filter)
            }}
          >
            <option value="">选择模板</option>
            {templates.map((template) => (
              <option value={template.id} key={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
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
