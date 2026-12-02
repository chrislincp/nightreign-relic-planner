import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { DropdownPopup } from './dropdown-popup'

interface SelectOption<Value> {
  value: Value
  label: string
}

interface SelectProps<Value> {
  label: string
  value: Value | undefined
  options: readonly SelectOption<Value>[]
  onChange: (value: Value) => void
  className?: string
  disabled?: boolean
  placeholder?: string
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
  'aria-describedby': describedBy,
}: SelectProps<Value>) {
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const search = useRef({ text: '', time: 0 })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const selected = options.findIndex((option) => option.value === value)
  const unavailable = disabled || options.length === 0
  const expanded = open && !unavailable
  const activeId = expanded && options[active] ? id + '-' + active : undefined

  function close() {
    setOpen(false)
    setActive(-1)
    search.current = { text: '', time: 0 }
  }

  function show(index = Math.max(0, selected)) {
    setActive(index)
    setOpen(true)
  }

  function choose(index: number) {
    const option = options[index]
    close()
    if (option && option.value !== value) onChange(option.value)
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
        if (expanded) choose(active)
        else show()
        return
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault()
        if (!expanded) {
          show(selected < 0 && event.key === 'ArrowUp' ? options.length - 1 : Math.max(0, selected))
        } else {
          const direction = event.key === 'ArrowDown' ? 1 : -1
          setActive(Math.min(options.length - 1, Math.max(0, active + direction)))
        }
        return
      case 'Home':
      case 'End':
        event.preventDefault()
        show(event.key === 'Home' ? 0 : options.length - 1)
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
        onBlur={close}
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
        {expanded &&
          options.map((option, index) => (
            <button
              key={option.value}
              id={id + '-' + index}
              type="button"
              role="option"
              tabIndex={-1}
              data-value={String(option.value)}
              data-active={index === active}
              aria-selected={index === selected}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              {option.label}
            </button>
          ))}
      </DropdownPopup>
    </label>
  )
}
