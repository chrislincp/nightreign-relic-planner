$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$held = [Collections.Generic.Dictionary[string,Microsoft.Win32.SafeHandles.SafeFileHandle]]::new(
    [StringComparer]::Ordinal)

try {
    [Console]::InputEncoding = [Text.UTF8Encoding]::new($false, $true)

    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class LocalBackupFiles
{
    private const uint FileReadAttributes = 0x80;
    // FILE_READ_DATA (FILE_LIST_DIRECTORY for directories) makes the handle
    // participate in share checks. The helper itself only queries attributes.
    private const uint FileReadData = 0x1;
    private const uint FileShareRead = 0x1;
    private const uint OpenExisting = 3;
    private const uint OpenReparsePoint = 0x00200000;
    private const uint BackupSemantics = 0x02000000;
    private const uint FileTypeDisk = 1;

    [StructLayout(LayoutKind.Sequential)]
    private struct FileAttributeTagInfo
    {
        public FileAttributes Attributes;
        public uint ReparseTag;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern uint GetDriveTypeW(string root);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern bool GetVolumeNameForVolumeMountPointW(
        string root, StringBuilder name, uint capacity);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern uint QueryDosDeviceW(string name, StringBuilder target, uint capacity);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern SafeFileHandle CreateFileW(
        string path, uint access, uint share, IntPtr security, uint disposition,
        uint flags, IntPtr template);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern uint GetFileType(SafeFileHandle file);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern bool GetFileInformationByHandleEx(
        SafeFileHandle file, int infoClass, out FileAttributeTagInfo info, uint size);

    public static string LocalVolume(string root)
    {
        uint type = GetDriveTypeW(root);
        // DRIVE_REMOVABLE, DRIVE_FIXED, DRIVE_CDROM or DRIVE_RAMDISK.
        if (type != 2 && type != 3 && type != 5 && type != 6)
            throw new IOException();
        var name = new StringBuilder(50);
        if (!GetVolumeNameForVolumeMountPointW(root, name, (uint)name.Capacity))
            throw new IOException();
        string volume = name.ToString();
        // Only a direct drive mapping can be replaced with a volume root
        // without changing the meaning of the path relative to the root.
        if (!String.Equals(DeviceTarget(root.TrimEnd('\\')),
                DeviceTarget(volume.Substring(4).TrimEnd('\\')), StringComparison.OrdinalIgnoreCase))
            throw new IOException();
        return volume;
    }

    private static string DeviceTarget(string name)
    {
        var target = new StringBuilder(4096);
        if (QueryDosDeviceW(name, target, (uint)target.Capacity) == 0)
            throw new IOException();
        return target.ToString();
    }

    public static SafeFileHandle Hold(string path, bool directory)
    {
        SafeFileHandle file = CreateFileW(path, FileReadAttributes | FileReadData,
            FileShareRead, IntPtr.Zero, OpenExisting, OpenReparsePoint | BackupSemantics,
            IntPtr.Zero);
        try
        {
            Verify(file, directory);
            return file;
        }
        catch
        {
            file.Dispose();
            throw;
        }
    }

    public static void Verify(SafeFileHandle file, bool directory)
    {
        const int fileAttributeTagInfo = 9;
        FileAttributeTagInfo info;
        if (file.IsInvalid || GetFileType(file) != FileTypeDisk ||
            !GetFileInformationByHandleEx(file, fileAttributeTagInfo, out info, 8) ||
            (info.Attributes & FileAttributes.ReparsePoint) != 0 ||
            ((info.Attributes & FileAttributes.Directory) != 0) != directory)
            throw new IOException();
    }
}
'@

    $volumes = @{}
    $roots = while ($path = [Console]::ReadLine()) {
        if ($path -notmatch '^[A-Z]:\\.') { throw [IO.IOException]::new() }
        $drive = $path.Substring(0, 3)
        if (!$volumes.ContainsKey($drive)) {
            $volumes[$drive] = [LocalBackupFiles]::LocalVolume($drive)
        }
        $root = $volumes[$drive]
        if (!$held.ContainsKey($root)) {
            $held.Add($root, [LocalBackupFiles]::Hold($root, $true))
        }
        $part = $root.TrimEnd('\')
        $names = $path.Substring(3).Split('\')
        for ($i = 0; $i -lt $names.Length; $i++) {
            $part += '\' + $names[$i]
            $directory = $i -lt ($names.Length - 1)
            if ($held.ContainsKey($part)) {
                [LocalBackupFiles]::Verify($held[$part], $directory)
            } else {
                $held.Add($part, [LocalBackupFiles]::Hold($part, $directory))
            }
        }
        $root
    }

    # stdout is a private pipe used for the handshake. It carries only the
    # volume roots, in argument order. Keep every handle until the pipe closes.
    [Console]::WriteLine($roots -join '|')
    [Console]::Out.Flush()
    $null = [Console]::In.ReadToEnd()
} catch {
    exit 1
} finally {
    foreach ($handle in $held.Values) {
        $handle.Dispose()
    }
}
