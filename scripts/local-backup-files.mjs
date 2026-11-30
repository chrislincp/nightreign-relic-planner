import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const helper = new URL('./hold-local-backup-files.ps1', import.meta.url)
const volumeRoot = /^\\\\\?\\Volume\{[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\}\\$/i
const reservedName = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i

function localFilesRequired() {
  return new Error('local-files-required')
}

function windowsPath(file) {
  const path = resolve(file)
  if (!/^[A-Z]:\\./i.test(path)) throw localFilesRequired()
  for (const name of path.slice(3).split('\\')) {
    if (!name || /[<>:"/|?*\u0000-\u001f]|[. ]$/u.test(name) || reservedName.test(name)) {
      throw localFilesRequired()
    }
  }
  return path
}

// Read through the paths supplied to action. On Windows they have stable local
// volume roots, so the reads do not resolve the original drive letters again.
export async function withLocalBackupFiles(files, action) {
  if (files.some((file) => /^[\\/]{2}/.test(file))) throw localFilesRequired()
  if (process.platform !== 'win32' || files.length === 0) return await action(files)
  if (files.some((file) => /^[\\/]\?\?[\\/]/.test(file))) throw localFilesRequired()

  const paths = files.map(windowsPath)
  if (!process.env.SystemRoot) throw localFilesRequired()
  const powershell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const source = await readFile(helper, 'utf8').catch(() => {
    throw localFilesRequired()
  })
  // Run the fixed helper as a command on Windows PowerShell 5.1. The command
  // contains no backup paths. Only the private stdin pipe carries those.
  const command = Buffer.from(source, 'utf16le').toString('base64')
  const child = spawn(
    powershell,
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', command],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  )
  // Handle pipe and launch errors without exposing paths or process diagnostics.
  child.on('error', () => {})
  child.stdin.on('error', () => {})
  const closed = new Promise((complete) => child.once('close', complete))
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const ready = new Promise((complete) => {
    lines.once('line', complete)
    lines.once('close', () => complete(''))
  })

  const startupTimeout = setTimeout(() => child.kill(), 30_000)
  let result
  try {
    child.stdin.write(paths.join('\n') + '\n\n', 'utf8')
    const roots = (await ready).split('|')
    clearTimeout(startupTimeout)
    if (
      roots.length !== paths.length ||
      roots.some((root) => !volumeRoot.test(root)) ||
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      throw localFilesRequired()
    }
    result = await action(paths.map((path, index) => roots[index] + path.slice(3)))
  } finally {
    clearTimeout(startupTimeout)
    lines.close()
    // EOF releases the handles, including when the parent exits unexpectedly.
    child.stdin.end()
    await closed
  }
  if ((await closed) !== 0) throw localFilesRequired()
  return result
}
