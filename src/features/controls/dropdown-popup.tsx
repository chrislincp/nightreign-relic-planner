import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

interface DropdownPopupProps {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  id: string
  activeId?: string
  label: string
  onDismiss: () => void
  children: ReactNode
}

export function DropdownPopup({
  open,
  anchor,
  id,
  activeId,
  label,
  onDismiss,
  children,
}: DropdownPopupProps) {
  const list = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onDismiss)
  useLayoutEffect(() => {
    dismiss.current = onDismiss
  })

  useLayoutEffect(() => {
    const trigger = anchor.current
    const menu = list.current
    if (!open || !trigger || !menu) return
    const viewport = window.visualViewport
    const margin = 8
    const gap = 4

    function position() {
      if (!trigger || !menu) return
      const rect = trigger.getBoundingClientRect()
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const width = viewport?.width ?? document.documentElement.clientWidth
      const height = viewport?.height ?? document.documentElement.clientHeight
      const bottom = top + height
      if (!rect.width || rect.bottom <= top || rect.top >= bottom) {
        dismiss.current()
        return
      }
      const menuWidth = Math.min(rect.width, Math.max(0, width - margin * 2))
      menu.style.width = menuWidth + 'px'
      menu.style.left =
        Math.max(left + margin, Math.min(rect.left, left + width - margin - menuWidth)) + 'px'
      const below = Math.max(0, bottom - margin - rect.bottom - gap)
      const above = Math.max(0, rect.top - gap - top - margin)
      const cappedHeight = parseFloat(getComputedStyle(document.documentElement).fontSize) * 16
      const upwards = below < Math.min(menu.scrollHeight + 2, cappedHeight) && above > below
      menu.style.maxHeight = Math.min(cappedHeight, upwards ? above : below) + 'px'
      menu.style.top = (upwards ? rect.top - gap - menu.offsetHeight : rect.bottom + gap) + 'px'
    }

    function repositionOnScroll(event: Event) {
      if (event.target instanceof Node && menu?.contains(event.target)) return
      position()
    }

    function dismissOutside(event: Event) {
      const path = event.composedPath()
      if (trigger && menu && !path.includes(trigger) && !path.includes(menu)) dismiss.current()
    }

    position()
    const observer = new ResizeObserver(position)
    observer.observe(trigger)
    observer.observe(menu)
    document.addEventListener('pointerdown', dismissOutside, true)
    document.addEventListener('focusin', dismissOutside, true)
    window.addEventListener('scroll', repositionOnScroll, true)
    window.addEventListener('resize', position)
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', dismissOutside, true)
      document.removeEventListener('focusin', dismissOutside, true)
      window.removeEventListener('scroll', repositionOnScroll, true)
      window.removeEventListener('resize', position)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [open, anchor])

  useLayoutEffect(() => {
    const menu = list.current
    if (!open || !menu || !activeId) return
    const option = document.getElementById(activeId)
    if (!option || !menu.contains(option)) return
    const bounds = menu.getBoundingClientRect()
    const item = option.getBoundingClientRect()
    if (item.top < bounds.top) menu.scrollTop += item.top - bounds.top
    else if (item.bottom > bounds.bottom) menu.scrollTop += item.bottom - bounds.bottom
  }, [open, activeId])

  if (!open) return null
  return createPortal(
    <div ref={list} className="dropdown-popup" role="listbox" id={id} aria-label={label}>
      {children}
    </div>,
    anchor.current?.closest('dialog[open]') ?? document.body,
  )
}
