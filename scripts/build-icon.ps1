
param(
    [string]$OutputDirectory = ".\dist\ASTRA"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

# Repository paths
$repoRoot = Split-Path -Parent $PSScriptRoot
$sourceIcon = Join-Path $repoRoot "assets\astra-icon.ico"

if (-not (Test-Path -LiteralPath $sourceIcon)) {
    throw "Source icon not found: $sourceIcon"
}

New-Item -ItemType Directory -Force -Path $OutputDirectory, (Join-Path $OutputDirectory "assets") | Out-Null

$icon = $null
$sourceBitmap = $null
$preview = $null
$graphics = $null

try {
    # Keep the supplied ICO as the authoritative Windows icon.
    $icon = [System.Drawing.Icon]::new($sourceIcon, 256, 256)

    # Create a high-resolution PNG preview from the ICO.
    $sourceBitmap = $icon.ToBitmap()

    $preview = [System.Drawing.Bitmap]::new(
        1024,
        1024,
        [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    )

    $graphics = [System.Drawing.Graphics]::FromImage($preview)
    $graphics.Clear([System.Drawing.Color]::Transparent)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.DrawImage(
        $sourceBitmap,
        [System.Drawing.Rectangle]::new(0, 0, 1024, 1024)
    )

    $preview.Save(
        (Join-Path $OutputDirectory "assets\astra-icon.png"),
        [System.Drawing.Imaging.ImageFormat]::Png
    )

    # Copy the original ICO without rebuilding or simplifying its icon frames.
    Copy-Item -LiteralPath $sourceIcon `
        -Destination (Join-Path $OutputDirectory "ASTRA.ico") -Force

    Write-Host "ASTRA icon copied successfully: $sourceIcon"
}
finally {
    if ($graphics) { $graphics.Dispose() }
    if ($preview) { $preview.Dispose() }
    if ($sourceBitmap) { $sourceBitmap.Dispose() }
    if ($icon) { $icon.Dispose() }
}
