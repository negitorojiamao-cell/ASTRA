param(
    [string]$OutputDirectory = ".\dist\ASTRA"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$sourceIcon = Join-Path $repoRoot "assets\astra-icon.ico"

if (-not (Test-Path -LiteralPath $sourceIcon)) {
    throw "Source icon not found: $sourceIcon"
}

$OutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
$assetsDirectory = Join-Path $OutputDirectory "assets"
New-Item -ItemType Directory -Force -Path $OutputDirectory, $assetsDirectory | Out-Null

$icon = $null
$sourceBitmap = $null
$canvas = $null
$canvasGraphics = $null
$frames = New-Object 'System.Collections.Generic.List[byte[]]'
$frameSizes = @(16, 24, 32, 48, 64, 128, 256)

try {
    # Read the user's ICO as the artwork source. Its original aspect ratio is preserved.
    $icon = [System.Drawing.Icon]::new($sourceIcon)
    $sourceBitmap = $icon.ToBitmap()

    # Normalize the artwork onto a transparent, square 1024px canvas.
    # Do not stretch a landscape/portrait image into a square.
    $canvas = [System.Drawing.Bitmap]::new(
        1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    )
    $canvasGraphics = [System.Drawing.Graphics]::FromImage($canvas)
    $canvasGraphics.Clear([System.Drawing.Color]::Transparent)
    $canvasGraphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $canvasGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $canvasGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $canvasGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $margin = 40.0
    $available = 1024.0 - (2.0 * $margin)
    $scale = [Math]::Min($available / $sourceBitmap.Width, $available / $sourceBitmap.Height)
    $drawWidth = [int][Math]::Round($sourceBitmap.Width * $scale)
    $drawHeight = [int][Math]::Round($sourceBitmap.Height * $scale)
    $drawX = [int][Math]::Floor((1024 - $drawWidth) / 2.0)
    $drawY = [int][Math]::Floor((1024 - $drawHeight) / 2.0)

    $canvasGraphics.DrawImage(
        $sourceBitmap,
        [System.Drawing.Rectangle]::new($drawX, $drawY, $drawWidth, $drawHeight),
        [System.Drawing.Rectangle]::new(0, 0, $sourceBitmap.Width, $sourceBitmap.Height),
        [System.Drawing.GraphicsUnit]::Pixel
    )

    $previewPath = Join-Path $assetsDirectory "astra-icon.png"
    $canvas.Save($previewPath, [System.Drawing.Imaging.ImageFormat]::Png)

    # Build a standards-compliant multi-resolution ICO. Each entry is square
    # and stores a PNG frame so alpha transparency and fine edges are retained.
    $frameIndex = 0
    foreach ($size in $frameSizes) {
        $frameBitmap = [System.Drawing.Bitmap]::new(
            $size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
        )
        $frameGraphics = [System.Drawing.Graphics]::FromImage($frameBitmap)
        $memory = [System.IO.MemoryStream]::new()

        try {
            $frameGraphics.Clear([System.Drawing.Color]::Transparent)
            $frameGraphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $frameGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $frameGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $frameGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $frameGraphics.DrawImage(
                $canvas,
                [System.Drawing.Rectangle]::new(0, 0, $size, $size),
                [System.Drawing.Rectangle]::new(0, 0, 1024, 1024),
                [System.Drawing.GraphicsUnit]::Pixel
            )
            $frameBitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
            $frames.Add([byte[]]$memory.ToArray())
            $frameIndex++
        }
        finally {
            $memory.Dispose()
            $frameGraphics.Dispose()
            $frameBitmap.Dispose()
        }
    }

    $icoPath = Join-Path $OutputDirectory "ASTRA.ico"
    $fileStream = [System.IO.FileStream]::new(
        $icoPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write
    )
    $writer = [System.IO.BinaryWriter]::new($fileStream)

    try {
        # ICONDIR header
        $writer.Write([UInt16]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]$frameSizes.Count)

        $offset = 6 + (16 * $frameSizes.Count)

        # ICONDIRENTRY table
        for ($i = 0; $i -lt $frameSizes.Count; $i++) {
            $size = [int]$frameSizes[$i]
            $dimensionByte = if ($size -eq 256) { 0 } else { $size }
            $writer.Write([byte]$dimensionByte)       # width
            $writer.Write([byte]$dimensionByte)       # height
            $writer.Write([byte]0)                    # color count
            $writer.Write([byte]0)                    # reserved
            $writer.Write([UInt16]1)                  # planes
            $writer.Write([UInt16]32)                 # bits per pixel
            $writer.Write([UInt32]$frames[$i].Length) # bytes in resource
            $writer.Write([UInt32]$offset)            # image offset
            $offset += $frames[$i].Length
        }

        # PNG payloads
        foreach ($frame in $frames) {
            $writer.Write([byte[]]$frame)
        }
    }
    finally {
        $writer.Dispose()
        $fileStream.Dispose()
    }

    # Also keep a copy beside the preview assets for manual inspection.
    Copy-Item -LiteralPath $icoPath -Destination (Join-Path $assetsDirectory "astra-icon.ico") -Force

    Write-Host "ASTRA icon generated: $icoPath"
    Write-Host "Frames: $($frameSizes -join ', ') px"
}
finally {
    if ($canvasGraphics) { $canvasGraphics.Dispose() }
    if ($canvas) { $canvas.Dispose() }
    if ($sourceBitmap) { $sourceBitmap.Dispose() }
    if ($icon) { $icon.Dispose() }
}