[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$AstraArgs
)

$ErrorActionPreference = "Stop"
$node = Get-Command node -ErrorAction Stop
$cli = Join-Path $PSScriptRoot "bin\astra.js"

& $node.Source $cli @AstraArgs
exit $LASTEXITCODE
