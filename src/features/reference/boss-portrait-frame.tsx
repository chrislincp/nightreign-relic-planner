import type { BossPortraitTone } from './boss-portrait-tone'

interface BossPortraitFrameProps {
  tone: BossPortraitTone
  src: string
  className: string
  imageClassName?: string
}

export function BossPortraitFrame({
  tone,
  src,
  className,
  imageClassName,
}: BossPortraitFrameProps) {
  return (
    <span
      className={`reference-boss-portrait ${className}`}
      data-portrait-tone={tone}
      aria-hidden="true"
    >
      <img className={imageClassName} src={src} alt="" draggable={false} />
    </span>
  )
}
