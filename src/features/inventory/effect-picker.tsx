import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DropdownPopup } from '@/features/controls/dropdown-popup'
import { getEffectLabel, getEffectSearchTerms } from '@/domain/effect/catalog'
import { matchesSearchWords, normalizeSearchText, searchWords } from '@/domain/effect/search'

interface EffectPickerProps {
  label: string
  hideLabel?: boolean
  options: readonly number[]
  value: string
  onChange: (id: string) => void
  required?: boolean
  openOnFocus?: boolean
  validateQuery?: boolean
  placeholder?: string
  getInputOption?: (query: string) => PickerChoice | undefined
  uncommittedMessage?: string
}

interface PickerChoice {
  value: string
  label: string
}

export function effectChoiceLabel(id: number) {
  const name = getEffectLabel(id)
  return name === '#' + id ? name : name + ' · #' + id
}

export function EffectPicker({
  label,
  hideLabel = false,
  options,
  value,
  onChange,
  required,
  openOnFocus = true,
  validateQuery = false,
  placeholder = '输入词条名称或 ID',
  getInputOption,
  uncommittedMessage,
}: EffectPickerProps) {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const choices = useMemo(
    () =>
      options.map((id) => ({
        id,
        label: effectChoiceLabel(id),
        terms: ['#' + id, ...getEffectSearchTerms(id)].map(normalizeSearchText),
      })),
    [options],
  )
  const words = searchWords(query)
  const matches = choices.filter(({ terms }) => matchesSearchWords(terms, words))
  const inputOption = getInputOption?.(query)
  const results = matches.map(({ id, label }) => ({ value: String(id), label }))
  const suggestions = inputOption
    ? [inputOption, ...results.filter(({ value }) => value !== inputOption.value)]
    : results
  const selection = choices.find(({ id }) => String(id) === value)
  const missingSelection = !selection && (required || (validateQuery && query.trim() !== ''))
  const showUncommittedMessage = uncommittedMessage && !open && query.trim() !== ''

  useEffect(() => {
    input.current?.setCustomValidity(missingSelection ? '请从列表中选择一个词条。' : '')
  }, [missingSelection])

  function choose(choice: PickerChoice) {
    onChange(choice.value)
    setQuery('')
    setActive(-1)
    setOpen(false)
  }
  const activeId = open && suggestions[active] ? listId + '-' + active : undefined

  return (
    <div className="effect-picker">
      <label htmlFor={listId + '-input'} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      <input
        ref={input}
        id={listId + '-input'}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        aria-activedescendant={activeId}
        aria-describedby={showUncommittedMessage ? listId + '-hint' : undefined}
        required={required}
        placeholder={placeholder}
        value={selection ? selection.label.replace(/[\r\n]+/g, ' ') : query}
        onFocus={(event) => {
          if (openOnFocus) setOpen(true)
          if (selection) event.currentTarget.select()
        }}
        onClick={() => setOpen(true)}
        onBlur={() => {
          if (inputOption) choose(inputOption)
          else setOpen(false)
        }}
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
            setActive(
              event.key === 'ArrowDown'
                ? Math.min(active + 1, suggestions.length - 1)
                : active < 0
                  ? suggestions.length - 1
                  : Math.max(0, active - 1),
            )
          } else if (event.key === 'Enter' && open) {
            event.preventDefault()
            const choice = suggestions[active] ?? suggestions[0]
            if (choice) choose(choice)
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
      {showUncommittedMessage && (
        <small className="muted" id={listId + '-hint'}>
          {uncommittedMessage}
        </small>
      )}
      <DropdownPopup
        open={open}
        anchor={input}
        activeId={activeId}
        id={listId}
        label={label}
        onDismiss={() => setOpen(false)}
      >
        {open &&
          suggestions.map((choice, index) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              key={choice.value}
              id={listId + '-' + index}
              aria-selected={choice.value === value}
              data-active={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(choice)}
            >
              {choice.label}
            </button>
          ))}
        {suggestions.length === 0 && <span role="status">没有匹配的词条</span>}
      </DropdownPopup>
    </div>
  )
}
