# 价格同步 + 打包：一键做完「抓价 → 写文件 → 告诉你该拖哪几个文件上线」
#
# 用法：
#   双击运行（右键「使用 PowerShell 运行」）
#   或： pwsh -File tools/sync-and-package.ps1
#
# 流程：
#   1. 抓取智谱 / 火山方舟 / DeepSeek / 腾讯混元的公开定价页
#   2. 写入 assets/js/data/ 下的 3 个文件
#   3. 生成一份「本次要拖到 Netlify 的文件清单」到 update-prices/ 目录
#   4. 把清单打印出来，照着拖即可
#
# 说明：2026-12-05 起改手动流程。
# 原来的 GitHub Actions 方案推的是 prices-sync 分支，而站点部署用的是
# 拖拽（文件直传）——两条路不相通，推了也不会上线，所以改成本地手动。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'update-prices'
$files = @(
  'assets\js\data\prices.js',
  'assets\js\data\prices.json',
  'assets\js\data\price-history.json'
)

Push-Location $root
try {
  Write-Host ''
  Write-Host '=== 模选 ModelPick · 价格同步 ===' -ForegroundColor Cyan
  Write-Host ''

  # --- 1. 抓价 ---
  & node 'tools/sync-prices.mjs' --apply
  if ($LASTEXITCODE -eq 3) {
    Write-Host ''
    Write-Host '[abort] 所有来源都没抓到价格，已保留原价格，未改动任何文件。' -ForegroundColor Red
    Write-Host '        通常是厂商改版或网络问题，先别上线。' -ForegroundColor Yellow
    exit 1
  }
  if ($LASTEXITCODE -ne 0) {
    Write-Host '[fail] 同步失败（exit ' $LASTEXITCODE '）' -ForegroundColor Red
    exit $LASTEXITCODE
  }

  # --- 2. 打包要拖的文件 ---
  if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }
  New-Item -ItemType Directory -Path $outDir | Out-Null
  foreach ($f in $files) {
    $src = Join-Path $root $f
    if (-not (Test-Path -LiteralPath $src)) { continue }
    $dst = Join-Path $outDir ($f -replace '\\', '/')
    $dstDir = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $dstDir)) { New-Item -ItemType Directory -Path $dstDir -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }

  # --- 3. 读出这次的时间戳和条目数 ---
  $pj = Get-Content -LiteralPath (Join-Path $root 'assets\js\data\prices.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $cnt = ($pj.entries.PSObject.Properties | Measure-Object).Count
  $okSrc = @($pj.sources | Where-Object { $_.ok }).Count
  $allSrc = @($pj.sources).Count

  Write-Host ''
  Write-Host '=== 同步结果 ===' -ForegroundColor Cyan
  Write-Host ('  抓取时间   : ' + $pj.updatedAt)
  Write-Host ('  价格条目   : ' + $cnt + ' 个')
  Write-Host ('  来源成功   : ' + $okSrc + '/' + $allSrc)
  if ($okSrc -lt $allSrc) {
    Write-Host ('  未抓到     : ' + (($pj.sources | Where-Object { -not $_.ok }).name -join '、') + '（这些保留上次的价格）') -ForegroundColor Yellow
  }

  Write-Host ''
  Write-Host '=== 接下来要做的 ===' -ForegroundColor Cyan
  Write-Host '1. 把 update-prices 目录里的文件，按同样的相对路径拖到 Netlify 站点上：'
  foreach ($f in $files) {
    if (Test-Path -LiteralPath (Join-Path $root $f)) { Write-Host ('     ' + ($f -replace '\\','/')) }
  }
  Write-Host '2. Netlify → 站点 myaskmate → Deploys → 把上面这 ' $files.Count ' 个文件拖进去'
  Write-Host '3. 等 Published，刷新页面，价格核验时间应该变成 ' $pj.updatedAt
  Write-Host ''
  Write-Host ('   文件清单已放到: ' + $outDir) -ForegroundColor Green
  Write-Host ''
  Write-Host '   提示：别忘了把 update-prices 目录本身加进 .gitignore 或删掉，' -ForegroundColor DarkGray
  Write-Host '        它只是给你拖文件用的中间产物。' -ForegroundColor DarkGray
}
finally {
  Pop-Location
}
