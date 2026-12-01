import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { getEffectLabel, getEffectSearchTerms } from '@/domain/effect/catalog'

interface EffectPickerProps {
  label: string
  options: readonly number[]
  value: string
  onChange: (id: string) => void
  required?: boolean
  openOnFocus?: boolean
  validateQuery?: boolean
}

function searchText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
}

export function EffectPicker({
  label,
  options,
  value,
  onChange,
  required,
  openOnFocus = true,
  validateQuery = false,
}: EffectPickerProps) {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const choices = useMemo(
    () =>
      options.map((id) => {
        const name = getEffectLabel(id)
        return {
          id,
          label: name === '#' + id ? name : name + ' · #' + id,
          terms: [String(id), ...getEffectSearchTerms(id)].map(searchText),
        }
      }),
    [options],
  )
  const words = query.trim().split(/\s+/).map(searchText)
  const matches = choices.filter(({ terms, id }) =>
    words.every((word) =>
      word.startsWith('#')
        ? String(id).includes(word.slice(1))
        : terms.some((term) => term.includes(word)),
    ),
  )
  const selection = choices.find(({ id }) => String(id) === value)
  const missingSelection = !selection && (required || (validateQuery && query.trim() !== ''))

  useEffect(() => {
    input.current?.setCustomValidity(missingSelection ? '请从列表中选择一个词条。' : '')
  }, [missingSelection])

  function choose(id: number) {
    onChange(String(id))
    setQuery('')
    setActive(-1)
    setOpen(false)
  }
  function highlight(index: number) {
    setActive(index)
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="effect-picker">
      <label htmlFor={listId + '-input'}>{label}</label>
      <input
        ref={input}
        id={listId + '-input'}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-expanded={open}
        aria-activedescendant={
          open && matches[active] ? listId + '-' + matches[active].id : undefined
        }
        required={required}
        placeholder="输入词条名称或 ID"
        value={selection ? selection.label.replace(/[\r\n]+/g, ' ') : query}
        onFocus={(event) => {
          if (openOnFocus) setOpen(true)
          if (selection) event.currentTarget.select()
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          if (value) onChange('')
          setQuery(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onInvalid={() => {
          if (validateQuery) setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            setOpen(false)
            setActive(-1)
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            highlight(
              event.key === 'ArrowDown'
                ? Math.min(active + 1, matches.length - 1)
                : active < 0
                  ? matches.length - 1
                  : Math.max(0, active - 1),
            )
          } else if (event.key === 'Enter' && open) {
            event.preventDefault()
            const match = matches[active] ?? matches[0]
            if (match) choose(match.id)
          }
        }}
      />
      {value && !required && (
        <button
          type="button"
          aria-label={'清除' + label}
          onClick={() => {
            onChange('')
            setQuery('')
          }}
        >
          清除
        </button>
      )}
      <div
        ref={list}
        className="effect-picker-results"
        role="listbox"
        id={listId}
        aria-label={label}
        hidden={!open}
      >
        {open &&
          matches.map(({ id, label: optionLabel }, index) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              key={id}
              id={listId + '-' + id}
              aria-selected={String(id) === value}
              data-active={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(id)}
            >
              {optionLabel}
            </button>
          ))}
      </div>
      {open && matches.length === 0 && <span role="status">没有匹配的词条</span>}
    </div>
  )
}
