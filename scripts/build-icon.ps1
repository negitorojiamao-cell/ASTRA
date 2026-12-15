param(
    [string]$OutputDirectory = ".\dist\ASTRA"
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-RoundedPath([single]$X, [single]$Y, [single]$Width, [single]$Height, [single]$Radius) {
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = $Radius * 2
    $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
    $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
    $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-IconBitmap([int]$Size) {
    $bmp = [System.Drawing.Bitmap]::new($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.ScaleTransform($Size / 1024.0, $Size / 1024.0)

    $tile = New-RoundedPath 32 32 960 960 218
    $g.SetClip($tile)
    $rect = [System.Drawing.RectangleF]::new(32, 32, 960, 960)
    $background = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $rect, [System.Drawing.Color]::FromArgb(255,17,31,53),
        [System.Drawing.Color]::FromArgb(255,7,13,25), 135.0)
    $g.FillRectangle($background, $rect)

    $atmosphere = [System.Drawing.Drawing2D.PathGradientBrush]::new(
        [System.Drawing.Drawing2D.GraphicsPath]::new())
    $atmosphere.Dispose()
    $atmospherePath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $atmospherePath.AddEllipse(180, 180, 664, 664)
    $atmosphere = [System.Drawing.Drawing2D.PathGradientBrush]::new($atmospherePath)
    $atmosphere.CenterColor = [System.Drawing.Color]::FromArgb(74,41,76,112)
    $atmosphere.SurroundColors = @([System.Drawing.Color]::FromArgb(0,7,16,29))
    $g.FillEllipse($atmosphere, 180, 180, 664, 664)

    $dotBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(36,157,200,233))
    foreach ($pt in @(@(182,238,4),@(842,228,4),@(162,788,3),@(866,792,3),@(750,146,2),@(286,874,2))) {
        $g.FillEllipse($dotBrush, [single]$pt[0]-$pt[2], [single]$pt[1]-$pt[2], [single]$pt[2]*2, [single]$pt[2]*2)
    }

    $orbitPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $orbitPath.AddEllipse(147,362,730,328)
    $orbitMatrix = [System.Drawing.Drawing2D.Matrix]::new()
    $orbitMatrix.RotateAt(-31, [System.Drawing.PointF]::new(512,526))
    $orbitPath.Transform($orbitMatrix)
    $orbitBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(150,350,720,360),
        [System.Drawing.Color]::FromArgb(30,91,215,240),
        [System.Drawing.Color]::FromArgb(30,161,168,255), 45.0)
    $orbitPen = [System.Drawing.Pen]::new($orbitBrush,5)
    $g.DrawPath($orbitPen,$orbitPath)
    $g.DrawLine([System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(66,107,207,233),5),225,702,512,841)

    $glowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(36,78,219,241))
    $g.FillEllipse($glowBrush,209,677,44,44)
    $glowBrush2 = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(38,142,159,255))
    $g.FillEllipse($glowBrush2,772,289,40,40)

    $aPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $aPath.AddLine(284,760,473,326)
    $aPath.AddBezier(473,326,490,266,534,266,551,326)
    $aPath.AddLine(551,326,740,760)
    $aGlow = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(68,78,219,241),100)
    $aGlow.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $aGlow.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $aGlow.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($aGlow,$aPath)
    $beamBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(284,236,456,524),
        [System.Drawing.Color]::FromArgb(255,91,228,243),
        [System.Drawing.Color]::FromArgb(255,168,175,255), 25.0)
    $beamPen = [System.Drawing.Pen]::new($beamBrush,66)
    $beamPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $beamPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $beamPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($beamPen,$aPath)

    $barBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(376,537,272,58),
        [System.Drawing.Color]::FromArgb(255,87,216,235),
        [System.Drawing.Color]::FromArgb(255,139,156,255), 0.0)
    $barPen = [System.Drawing.Pen]::new($barBrush,58)
    $barPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $barPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($barPen,376,566,648,566)
    $g.DrawLine([System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(148,224,250,255),5),395,566,629,566)

    foreach ($point in @(@(284,760,115,229,244),@(740,760,163,177,255))) {
        $edge = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255,$point[2],$point[3],$point[4]),9)
        $g.FillEllipse([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,11,24,43)),[single]$point[0]-17,[single]$point[1]-17,34,34)
        $g.DrawEllipse($edge,[single]$point[0]-17,[single]$point[1]-17,34,34)
    }
    $nodeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,217,250,255))
    $g.FillEllipse($nodeBrush,363,553,26,26)
    $g.FillEllipse($nodeBrush,635,553,26,26)

    $starGlow = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(48,185,245,255))
    $g.FillEllipse($starGlow,420,171,184,184)
    $starPoints = [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new(512,196),[System.Drawing.PointF]::new(530,246),
        [System.Drawing.PointF]::new(580,264),[System.Drawing.PointF]::new(530,282),
        [System.Drawing.PointF]::new(512,332),[System.Drawing.PointF]::new(494,282),
        [System.Drawing.PointF]::new(444,264),[System.Drawing.PointF]::new(494,246)
    )
    $g.FillPolygon([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,227,252,255)),$starPoints)
    $g.FillEllipse([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,98,221,240)),503,255,18,18)

    $g.ResetClip()
    $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(30,180,217,241),3)
    $borderPath = New-RoundedPath 48 48 928 928 204
    $g.DrawPath($borderPen,$borderPath)
    $tickPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(56,169,209,233),4)
    $tickPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $tickPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($tickPen,512,76,512,112)
    $g.DrawLine($tickPen,512,912,512,948)
    $g.DrawLine($tickPen,76,512,112,512)
    $g.DrawLine($tickPen,912,512,948,512)

    $g.Dispose()
    $tile.Dispose(); $background.Dispose(); $atmosphere.Dispose(); $atmospherePath.Dispose()
    $dotBrush.Dispose(); $orbitPath.Dispose(); $orbitMatrix.Dispose(); $orbitBrush.Dispose(); $orbitPen.Dispose()
    $aPath.Dispose(); $aGlow.Dispose(); $beamBrush.Dispose(); $beamPen.Dispose()
    $barBrush.Dispose(); $barPen.Dispose(); $nodeBrush.Dispose()
    $borderPen.Dispose(); $borderPath.Dispose(); $tickPen.Dispose()
    $bmp
}

New-Item -ItemType Directory -Force -Path $OutputDirectory, (Join-Path $OutputDirectory "assets") | Out-Null
$preview = New-IconBitmap 1024
$preview.Save((Join-Path $OutputDirectory "assets\astra-icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$preview.Dispose()

$frames = @()
foreach ($size in @(256,64,32,16)) {
    $bitmap = New-IconBitmap $size
    $memory = [System.IO.MemoryStream]::new()
    $bitmap.Save($memory,[System.Drawing.Imaging.ImageFormat]::Png)
    $frames += [pscustomobject]@{ Size=$size; Bytes=$memory.ToArray() }
    $memory.Dispose()
    $bitmap.Dispose()
}

$iconPath = Join-Path $OutputDirectory "ASTRA.ico"
$file = [System.IO.File]::Open($iconPath,[System.IO.FileMode]::Create,[System.IO.FileAccess]::Write)
$writer = [System.IO.BinaryWriter]::new($file)
try {
    $writer.Write([UInt16]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]$frames.Count)
    $offset = 6 + (16 * $frames.Count)
    foreach ($frame in $frames) {
        $dimension = if ($frame.Size -eq 256) { [byte]0 } else { [byte]$frame.Size }
        $writer.Write($dimension)
        $writer.Write($dimension)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]32)
        $writer.Write([UInt32]$frame.Bytes.Length)
        $writer.Write([UInt32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
}
finally {
    $writer.Dispose()
    $file.Dispose()
}
Write-Host "Generated 1024px PNG and 256/64/32/16px Windows icon: $iconPath"
