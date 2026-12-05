import { useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { matchesSearchWords, normalizeSearchText, searchWords } from '@/domain/effect/search'
import { DropdownPopup } from './dropdown-popup'

export interface SelectOption<Value> {
  value: Value
  label: string
  keywords?: readonly string[]
}

interface SelectProps<Value> {
  label: string
  value: Value | undefined
  options: readonly SelectOption<Value>[]
  onChange: (value: Value) => void
  className?: string
  disabled?: boolean
  placeholder?: string
  searchable?: boolean
  searchPlaceholder?: string
  'aria-describedby'?: string
}

export function Select<Value extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
  disabled,
  placeholder,
  searchable = false,
  searchPlaceholder = '输入名称或俗称筛选…',
  'aria-describedby': describedBy,
}: SelectProps<Value>) {
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const search = useRef({ text: '', time: 0 })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [query, setQuery] = useState('')
  const selected = options.findIndex((option) => option.value === value)
  const unavailable = disabled || options.length === 0
  const expanded = open && !unavailable

  const visibleOptions = useMemo(() => {
    const words = searchable ? searchWords(query) : []
    if (!words.length) return options
    return options.filter((option) => {
      const terms = [option.label, ...(option.keywords ?? [])].map(normalizeSearchText)
      return matchesSearchWords(terms, words)
    })
  }, [options, query, searchable])

  const activeId = expanded && visibleOptions[active] ? id + '-' + active : undefined

  function close() {
    setOpen(false)
    setActive(-1)
    setQuery('')
    search.current = { text: '', time: 0 }
  }

  function show(index = Math.max(0, selected)) {
    setQuery('')
    setActive(index)
    setOpen(true)
  }

  function choose(option: SelectOption<Value> | undefined) {
    close()
    anchor.current?.focus({ preventScroll: true })
    if (option && option.value !== value) onChange(option.value)
  }

  function handleBlur(event: FocusEvent<HTMLElement>) {
    const next = event.relatedTarget
    if (next instanceof Node) {
      if (anchor.current?.contains(next)) return
      if (document.getElementById(id)?.contains(next)) return
    }
    close()
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (unavailable || event.nativeEvent.isComposing) return
    switch (event.key) {
      case 'Escape':
        if (expanded) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
        return
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (expanded) choose(visibleOptions[active])
        else show()
        return
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault()
        if (!expanded) {
          show(selected < 0 && event.key === 'ArrowUp' ? options.length - 1 : Math.max(0, selected))
        } else if (visibleOptions.length) {
          const direction = event.key === 'ArrowDown' ? 1 : -1
          setActive(Math.min(visibleOptions.length - 1, Math.max(0, active + direction)))
        }
        return
      case 'Home':
      case 'End':
        event.preventDefault()
        if (!expanded) show(event.key === 'Home' ? 0 : options.length - 1)
        else if (visibleOptions.length)
          setActive(event.key === 'Home' ? 0 : visibleOptions.length - 1)
        return
    }

    if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return
    const now = performance.now()
    const key = event.key.normalize('NFKC').toLowerCase()
    const prefix = now - search.current.time < 700 ? search.current.text : ''
    const repeating = prefix !== '' && [...prefix].every((character) => character === key)
    const term = repeating ? key : prefix + key
    const start = (expanded ? active : selected) + (prefix && !repeating ? 0 : 1)
    search.current = { text: term, time: now }
    for (let offset = 0; offset < options.length; offset++) {
      const index = (start + offset + options.length) % options.length
      if (options[index].label.normalize('NFKC').toLowerCase().startsWith(term)) {
        event.preventDefault()
        show(index)
        break
      }
    }
  }

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      anchor.current?.focus({ preventScroll: true })
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!visibleOptions.length) return
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) =>
        current < 0
          ? direction > 0
            ? 0
            : visibleOptions.length - 1
          : Math.min(visibleOptions.length - 1, Math.max(0, current + direction)),
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(visibleOptions[active] ?? visibleOptions[0])
    }
  }

  return (
    <label className={className} htmlFor={id + '-select'}>
      <span id={id + '-label'}>{label}</span>
      <button
        ref={anchor}
        id={id + '-select'}
        className="dropdown-select"
        type="button"
        role="combobox"
        data-value={String(value ?? '')}
        disabled={unavailable}
        aria-labelledby={id + '-label'}
        aria-describedby={describedBy}
        aria-haspopup="listbox"
        aria-controls={expanded ? id : undefined}
        aria-expanded={expanded}
        aria-activedescendant={activeId}
        onClick={(event) => {
          event.currentTarget.focus()
          if (expanded) close()
          else show()
        }}
        onBlur={handleBlur}
        onKeyDown={handleKey}
      >
        <span>{options[selected]?.label ?? placeholder}</span>
      </button>
      <DropdownPopup
        open={expanded}
        anchor={anchor}
        activeId={activeId}
        id={id}
        label={label}
        onDismiss={close}
      >
        {expanded && searchable && (
          <input
            type="search"
            className="dropdown-search"
            aria-label={'筛选' + label}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={handleSearchKey}
            onBlur={handleBlur}
          />
        )}
        {expanded &&
          visibleOptions.map((option, index) => (
            <button
              key={option.value}
              id={id + '-' + index}
              type="button"
              role="option"
              tabIndex={-1}
              data-value={String(option.value)}
              data-active={index === active}
              aria-selected={option.value === value}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              {option.label}
            </button>
          ))}
        {expanded && visibleOptions.length === 0 && <span role="status">没有匹配的选项</span>}
      </DropdownPopup>
    </label>
  )
}
