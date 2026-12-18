[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$AstraArgs
)

$ErrorActionPreference = "Stop"
$bundledNode = Join-Path $PSScriptRoot "runtime\\node.exe"
if (Test-Path -LiteralPath $bundledNode -PathType Leaf) {
    $nodePath = $bundledNode
} else {
    $node = Get-Command node.exe -ErrorAction Stop
    $nodePath = $node.Source
}

$cli = Join-Path $PSScriptRoot "bin\\astra.js"
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) {
    throw "ASTRA CLI was not found at: $cli"
}

& $nodePath $cli @AstraArgs
exit $LASTEXITCODE
