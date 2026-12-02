import type { KeyboardEvent, ReactNode } from 'react'

interface SolverTabsProps<T extends string> {
  id: string
  label: string
  tabs: readonly { id: T; label: ReactNode }[]
  selected: T
  onSelect: (tab: T) => void
}

export function SolverTabs<T extends string>({
  id,
  label,
  tabs,
  selected,
  onSelect,
}: SolverTabsProps<T>) {
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else return
    event.preventDefault()
    onSelect(tabs[next].id)
  }

  return (
    <div role="tablist" aria-label={label} className="solver-tabs">
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={id + '-tab-' + tab.id}
          aria-controls={id + '-panel-' + tab.id}
          aria-selected={selected === tab.id}
          tabIndex={selected === tab.id ? 0 : -1}
          onClick={() => onSelect(tab.id)}
          onKeyDown={(event) => move(event, index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
