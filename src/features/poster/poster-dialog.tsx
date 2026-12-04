import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Build } from '@/domain/build/types'
import type { Relic } from '@/domain/relic/types'
import { downloadFile } from '@/features/presets/download-file'
import {
  buildPosterContent,
  loadPosterPortrait,
  posterCredit,
  posterSite,
  renderBuildPoster,
  type BuildPosterContent,
  type PosterOptions,
} from './render-build-poster'
import './poster-dialog.css'

interface PosterButtonProps {
  build: Build
  instanceById: ReadonlyMap<string, Relic>
}

export function PosterButton({ build, instanceById }: PosterButtonProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [content, setContent] = useState<BuildPosterContent>()
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="poster-trigger"
        aria-haspopup="dialog"
        onClick={() => setContent(buildPosterContent(build, instanceById))}
      >
        <span aria-hidden="true">🖼</span> 分享图
      </button>
      {content && (
        <PosterDialog
          content={content}
          onClose={() => {
            setContent(undefined)
            trigger.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}

interface PosterDialogProps {
  content: BuildPosterContent
  onClose: () => void
}

function PosterDialog({ content, onClose }: PosterDialogProps) {
  const headingId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const [options, setOptions] = useState<PosterOptions>({
    title: content.title,
    theme: 'night',
    showCurses: true,
    showSite: false,
  })
  const [portrait, setPortrait] = useState<HTMLImageElement | null>()
  const [hasPreview, setHasPreview] = useState(false)
  const [result, setResult] = useState<{ options: PosterOptions; png: Blob | null }>()
  const [feedback, setFeedback] = useState<{ options: PosterOptions; text: string }>()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    const closeOnNavigation = () => element.close()
    window.addEventListener('popstate', closeOnNavigation)
    return () => window.removeEventListener('popstate', closeOnNavigation)
  }, [])

  useEffect(() => {
    if (!content.portrait) return
    let disposed = false
    void loadPosterPortrait(content.portrait).then(
      (image) => {
        if (!disposed) setPortrait(image)
      },
      () => {
        if (!disposed) setPortrait(null)
      },
    )
    return () => {
      disposed = true
    }
  }, [content.portrait])

  useEffect(() => {
    if (content.portrait && portrait === undefined) return
    let disposed = false
    const timer = window.setTimeout(() => {
      try {
        const canvas = renderBuildPoster(content, options, portrait ?? undefined)
        const element = preview.current
        const ctx = element?.getContext('2d')
        if (!element || !ctx) throw new Error('无法绘制预览')
        element.width = canvas.width
        element.height = canvas.height
        ctx.drawImage(canvas, 0, 0)
        setHasPreview(true)
        canvas.toBlob((png) => {
          if (!disposed) setResult({ options, png })
        }, 'image/png')
      } catch {
        setResult({ options, png: null })
      }
    }, 90)
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [content, options, portrait])

  const currentResult = result?.options === options ? result : undefined
  const png = currentResult?.png
  const title = options.title.trim() || content.title

  function download() {
    if (!png) return
    try {
      downloadFile(png, 'nightreign-build.png')
      setFeedback({ options, text: '已发起 PNG 下载。' })
    } catch {
      setFeedback({ options, text: '下载未能启动，请重试。' })
    }
  }

  async function copy() {
    if (!png) return
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      setFeedback({ options, text: '当前浏览器不支持复制 PNG，请下载图片。' })
      return
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      setFeedback({ options, text: '分享图已复制。' })
    } catch {
      setFeedback({ options, text: '复制失败，请下载图片。' })
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="panel poster-dialog"
      aria-labelledby={headingId}
      onClose={onClose}
    >
      <div className="poster-dialog-heading">
        <h2 id={headingId}>导出配装分享图</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          关闭
        </button>
      </div>
      <div className="poster-toolbar">
        <input
          className="poster-title-input"
          aria-label="自定义配装标题"
          value={options.title}
          placeholder={content.title}
          maxLength={80}
          onChange={(event) => setOptions({ ...options, title: event.target.value })}
        />
        <button
          type="button"
          onClick={() =>
            setOptions({ ...options, theme: options.theme === 'night' ? 'gold' : 'night' })
          }
        >
          风格：{options.theme === 'night' ? '夜潮星坛' : '古金典藏'}
        </button>
        <label>
          <input
            type="checkbox"
            checked={options.showCurses}
            onChange={(event) => setOptions({ ...options, showCurses: event.target.checked })}
          />
          显示负面
        </label>
        <label>
          <input
            type="checkbox"
            checked={options.showSite}
            onChange={(event) => setOptions({ ...options, showSite: event.target.checked })}
          />
          附网址
        </label>
        <div className="poster-export-actions">
          <button type="button" className="primary" disabled={!png} onClick={download}>
            <span aria-hidden="true">⬇</span> 下载 PNG
          </button>
          <button type="button" disabled={!png} onClick={() => void copy()}>
            复制 PNG
          </button>
        </div>
      </div>
      <p className="poster-status muted" role="status">
        {feedback?.options === options
          ? feedback.text
          : currentResult === undefined
            ? '正在生成分享图…'
            : !png
              ? '分享图生成失败，请调整标题或风格后重试。'
              : portrait === null
                ? '角色立绘加载失败，可下载当前分享图。'
                : ''}
      </p>
      <canvas
        className="poster-preview"
        ref={preview}
        hidden={!hasPreview}
        role="img"
        aria-label="分享图预览"
        aria-describedby={descriptionId}
      />
      <div id={descriptionId} className="sr-only">
        <p>
          {title}。{content.subtitle}。
        </p>
        {content.slots.map((slot) => (
          <p key={slot.label}>
            {slot.label} · {slot.name}。
            {slot.effects
              .flatMap(({ positive, negative }) => [
                positive,
                options.showCurses && negative && `负面：${negative}`,
              ])
              .filter(Boolean)
              .join('；')}
          </p>
        ))}
        <p>
          {posterCredit}
          {options.showSite && ` · ${posterSite}`}
        </p>
      </div>
    </dialog>,
    document.body,
  )
}
