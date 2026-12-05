const bossGlob = import.meta.glob<string>('../../assets/bosses/*.webp', {
  eager: true,
  query: '?inline',
  import: 'default',
})

export const nonNightlordPortraitsBySlug: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(bossGlob).map(([filePath, dataUrl]) => {
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    return [fileName.replace(/\.webp$/, ''), dataUrl]
  }),
)
