import type { Build } from '@/domain/build/types'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { Relic, RelicColor } from '@/domain/relic/types'
import { heroPortrait } from '@/features/heroes/portraits'
import { heroLabel, kinds, relicLabel, vesselLabel } from '@/i18n/labels'

const width = 960
const scale = 2
const margin = 44
const gap = 16
const innerWidth = width - margin * 2
const cardWidth = (innerWidth - gap) / 2
const cardPadding = 22
const fontFamily = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'

const themes = {
  night: {
    top: '#0d1322',
    bottom: '#16213a',
    glow: '#5a87cd48',
    border: '#5577ae',
    accent: '#b9d4fa',
  },
  gold: {
    top: '#141315',
    bottom: '#241e18',
    glow: '#c8b28445',
    border: '#967b4d',
    accent: '#e3cfa3',
  },
}

const gems: Record<RelicColor, string> = {
  red: '#de5b60',
  blue: '#6ca5ff',
  yellow: '#e5b859',
  green: '#64cba7',
  unknown: '#acb9d0',
}

export const posterCredit = `黑夜君临遗物配装器 · Regulation ${gameRules.gameVersion.regulation}`
export const posterSite = 'nightreign.lincp94.com'

export interface PosterOptions {
  title: string
  theme: keyof typeof themes
  showCurses: boolean
  showSite: boolean
}

export function buildPosterContent(build: Build, instanceById: ReadonlyMap<string, Relic>) {
  const hero = heroLabel(build.heroId)
  const vessel = vesselLabel(build.vesselId)
  const slotCount = build.mode === 'deep' ? 6 : 3
  return {
    title: `${hero} · ${vessel}`,
    subtitle: `${hero} · ${vessel} · ${kinds[build.mode]} ${slotCount} 槽`,
    portrait: heroPortrait(build.heroId),
    slots: Array.from({ length: slotCount }, (_, index) => {
      const id = build.orderedSlotAssignments[index]
      const relic = id ? instanceById.get(id) : undefined
      return {
        deep: index >= 3,
        label: index >= 3 ? `深夜槽 ${index - 2}` : `普通槽 ${index + 1}`,
        name: relic ? relicLabel(relic) : id ? '未识别实例' : '空槽',
        color: relic?.color ?? 'unknown',
        effects: posterEffectSlots(relic),
      }
    }),
  }
}

function posterEffectSlots(relic?: Relic) {
  if (!relic) return []
  const slots = relic.effectSlots ?? [
    ...relic.positiveEffects.map((positive) => ({ positive, negative: null })),
    ...relic.negativeEffects.map((negative) => ({ positive: null, negative })),
  ]
  const label = (id: number | null) =>
    id === null ? null : getEffectLabel(id).replace(/\s+/g, ' ')
  return slots.map(({ positive, negative }) => ({
    positive: label(positive),
    negative: label(negative),
  }))
}

export type BuildPosterContent = ReturnType<typeof buildPosterContent>

export async function loadPosterPortrait(source: string) {
  const image = new Image()
  image.src = source
  await image.decode()
  return image
}

function wrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string,
  color: string,
  lineHeight: number,
) {
  ctx.font = font
  const lines: string[] = []
  let line = ''
  for (const character of text) {
    if (line && ctx.measureText(line + character).width > maxWidth) {
      lines.push(line.trimEnd())
      line = character.trimStart()
    } else {
      line += character
    }
  }
  if (line) lines.push(line)
  return {
    height: lines.length * lineHeight,
    draw(x: number, y: number) {
      ctx.font = font
      ctx.fillStyle = color
      lines.forEach((value, index) => ctx.fillText(value, x, y + index * lineHeight))
    },
  }
}

export function renderBuildPoster(
  content: BuildPosterContent,
  { title, theme, showCurses, showSite }: PosterOptions,
  portrait: HTMLImageElement | undefined,
) {
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法使用 Canvas 2D')
  const palette = themes[theme]
  const titleWidth = innerWidth - (portrait ? 186 : 0)
  const subtitle = wrappedText(
    ctx,
    content.subtitle,
    titleWidth,
    `500 24px ${fontFamily}`,
    palette.accent,
    32,
  )
  const heading = wrappedText(
    ctx,
    title.trim() || content.title,
    titleWidth,
    `700 46px ${fontFamily}`,
    '#f4f8ff',
    58,
  )
  const headerHeight = Math.max(152, subtitle.height + 12 + heading.height)
  const cards = content.slots.map((slot) => {
    const name = wrappedText(
      ctx,
      slot.name,
      cardWidth - cardPadding * 2 - 32,
      `700 28px ${fontFamily}`,
      '#f4f8ff',
      37,
    )
    const effectLine = (text: string, isCurse: boolean, indent = 0) => {
      const color = isCurse ? '#f2a9b3' : '#d7e6fb'
      return {
        marker: isCurse ? '−' : '+',
        color,
        indent,
        label: wrappedText(
          ctx,
          text,
          cardWidth - cardPadding * 2 - 32 - indent,
          `24px ${fontFamily}`,
          color,
          33,
        ),
      }
    }
    const effects = slot.effects.flatMap(({ positive, negative }) => {
      const lines = []
      if (positive) lines.push(effectLine(positive, false))
      if (showCurses && negative) lines.push(effectLine(negative, true, positive ? 14 : 0))
      return lines.length
        ? [{ lines, height: lines.reduce((sum, line) => sum + line.label.height, 6) }]
        : []
    })
    return {
      slot,
      name,
      effects,
      height:
        cardPadding * 2 + 30 + name.height + effects.reduce((sum, item) => sum + item.height, 0),
    }
  })
  const rows = Array.from({ length: Math.ceil(cards.length / 2) }, (_, index) => {
    const pair = cards.slice(index * 2, index * 2 + 2)
    return { pair, height: Math.max(...pair.map((card) => card.height)) }
  })
  const footerText = showSite ? `${posterCredit} · ${posterSite}` : posterCredit
  const footer = wrappedText(ctx, footerText, innerWidth, `22px ${fontFamily}`, palette.accent, 30)
  const gridTop = margin + headerHeight + 30
  const gridHeight = rows.reduce((sum, row) => sum + row.height, 0) + gap * (rows.length - 1)
  const footerTop = gridTop + gridHeight + 50
  const height = footerTop + footer.height + margin
  canvas.height = height * scale
  ctx.scale(scale, scale)
  ctx.textBaseline = 'top'

  const background = ctx.createLinearGradient(0, 0, width, height)
  background.addColorStop(0, palette.top)
  background.addColorStop(1, palette.bottom)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width, height)
  const halo = ctx.createRadialGradient(width - 134, 118, 6, width - 134, 118, 410)
  halo.addColorStop(0, palette.glow)
  halo.addColorStop(1, 'transparent')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = palette.border
  ctx.lineWidth = 2
  ctx.strokeRect(14, 14, width - 28, height - 28)
  if (portrait) {
    const factor = Math.min(164 / portrait.naturalWidth, 164 / portrait.naturalHeight)
    const imageWidth = portrait.naturalWidth * factor
    const imageHeight = portrait.naturalHeight * factor
    const center = width - margin - 82
    ctx.beginPath()
    ctx.arc(center, margin + 72, 76, 0, Math.PI * 2)
    ctx.stroke()
    ctx.drawImage(
      portrait,
      center - imageWidth / 2,
      margin + 72 - imageHeight / 2,
      imageWidth,
      imageHeight,
    )
  }
  subtitle.draw(margin, margin)
  heading.draw(margin, margin + subtitle.height + 12)

  let top = gridTop
  rows.forEach(({ pair, height: rowHeight }) => {
    pair.forEach(({ slot, name, effects }, index) => {
      const x = margin + index * (cardWidth + gap)
      const textX = x + cardPadding
      const textY = top + cardPadding
      ctx.beginPath()
      ctx.roundRect(x, top, cardWidth, rowHeight, 14)
      ctx.fillStyle = '#090c1599'
      ctx.fill()
      ctx.strokeStyle = slot.deep ? '#8a72be' : palette.border
      ctx.stroke()

      ctx.fillStyle = slot.deep ? '#cebdf8' : palette.accent
      ctx.font = `500 21px ${fontFamily}`
      ctx.fillText(slot.label, textX, textY)
      ctx.fillStyle = gems[slot.color]
      ctx.beginPath()
      ctx.moveTo(textX + 10, textY + 34)
      ctx.lineTo(textX + 20, textY + 44)
      ctx.lineTo(textX + 10, textY + 54)
      ctx.lineTo(textX, textY + 44)
      ctx.closePath()
      ctx.fill()
      name.draw(textX + 32, textY + 30)

      let effectY = textY + 30 + name.height
      effects.forEach(({ lines }) => {
        lines.forEach(({ marker, color, label, indent }) => {
          ctx.fillStyle = color
          ctx.font = `24px ${fontFamily}`
          ctx.fillText(marker, textX + indent + 1, effectY)
          label.draw(textX + indent + 32, effectY)
          effectY += label.height
        })
        effectY += 6
      })
    })
    top += rowHeight + gap
  })

  ctx.strokeStyle = palette.border
  ctx.beginPath()
  ctx.moveTo(margin, footerTop - 20)
  ctx.lineTo(width - margin, footerTop - 20)
  ctx.stroke()
  footer.draw(margin, footerTop)
  return canvas
}
