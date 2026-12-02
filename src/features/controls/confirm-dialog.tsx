import { useEffect, useId, useRef } from 'react'

export interface ConfirmDialogProps {
  title: string
  message: string
  details?: readonly string[]
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  details,
  confirmLabel = '确认继续',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const headingId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    cancelButton.current?.focus()
    const closeOnNavigation = () => element.close('cancel')
    window.addEventListener('popstate', closeOnNavigation)
    return () => window.removeEventListener('popstate', closeOnNavigation)
  }, [])

  return (
    <dialog
      ref={dialog}
      className="panel confirm-dialog"
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onClose={(event) => {
        if (event.currentTarget.returnValue === 'confirm') onConfirm()
        else onCancel()
      }}
    >
      <h3 id={headingId}>{title}</h3>
      <p id={descriptionId}>{message}</p>
      {details && details.length > 0 && (
        <ul className="confirm-details">
          {details.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      )}
      <form method="dialog" className="actions">
        <button ref={cancelButton} type="submit" value="cancel">
          {cancelLabel}
        </button>
        <button type="submit" value="confirm" className={danger ? 'danger-solid' : 'primary'}>
          {confirmLabel}
        </button>
      </form>
    </dialog>
  )
}
