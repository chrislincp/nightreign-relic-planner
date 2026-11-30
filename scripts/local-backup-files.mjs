import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'

// Reject network shares before stat/open. On Windows a drive letter can also
// be a mapped share, and a junction inside a local directory can lead to one.
export function requireLocalBackupFiles(files) {
  if (files.some((file) => /^[\\/]{2}/.test(file))) throw new Error('local-files-required')
  if (process.platform !== 'win32') return
  const paths = files.map((file) => resolve(file))
  if (paths.some((file) => !/^[A-Z]:\\/i.test(file))) throw new Error('local-files-required')
  const check = `
    $ErrorActionPreference = 'Stop'
    foreach ($file in (ConvertFrom-Json $env:NRP_LOCAL_INPUTS)) {
      $root = [IO.Path]::GetPathRoot($file)
      $drive = [IO.DriveInfo]::new($root)
      if ($drive.DriveType -notin 'Fixed', 'Removable', 'CDRom', 'Ram') { exit 1 }
      $part = $root
      foreach ($name in $file.Substring($root.Length).Split([IO.Path]::DirectorySeparatorChar)) {
        $part = [IO.Path]::Combine($part, $name)
        if (([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { exit 1 }
      }
    }
  `
  execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', check], {
      env: { ...process.env, NRP_LOCAL_INPUTS: JSON.stringify(paths) },
      stdio: 'ignore', windowsHide: true,
    })
}
