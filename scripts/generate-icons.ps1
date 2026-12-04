Add-Type -AssemblyName System.Drawing
$iconRoot = Join-Path $PSScriptRoot '../public/icons'
foreach ($item in @(@('align-192.png',192),@('align-512.png',512),@('apple-touch-icon.png',180),@('align-maskable-512.png',512))) {
  $size = [int]$item[1]
  $bitmap = [System.Drawing.Bitmap]::new($size,$size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#6366f1'))
  $graphics.ScaleTransform($size / 512.0, $size / 512.0)
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::White,18)
  $graphics.DrawEllipse($pen,158,158,196,196)
  $graphics.TranslateTransform(256,256)
  $graphics.RotateTransform(-45)
  $graphics.DrawEllipse($pen,-132,-68,264,136)
  $graphics.FillEllipse([System.Drawing.Brushes]::White,-16,-16,32,32)
  $bitmap.Save((Join-Path $iconRoot $item[0]),[System.Drawing.Imaging.ImageFormat]::Png)
  $pen.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
}
