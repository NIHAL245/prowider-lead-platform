$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

$psql = Get-ChildItem -Path "$env:ProgramFiles\PostgreSQL" -Filter psql.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
$createdb = Get-ChildItem -Path "$env:ProgramFiles\PostgreSQL" -Filter createdb.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (-not $psql -or -not $createdb) { throw 'PostgreSQL client tools were not found. Finish the PostgreSQL installer first.' }
if (-not (Test-NetConnection -ComputerName localhost -Port 5432 -InformationLevel Quiet)) { throw 'PostgreSQL is not listening on localhost:5432. Start its Windows service, then run this script again.' }

$securePassword = Read-Host 'Enter the postgres password you chose in the installer' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try { $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
try {
  $env:PGPASSWORD = $password
  $exists = & $psql -h localhost -p 5432 -U postgres -d postgres -w -tAc "SELECT 1 FROM pg_database WHERE datname = 'prowider'"
  if ($LASTEXITCODE -ne 0) { throw 'Could not authenticate to PostgreSQL. Check the password and try again.' }
  if (($exists | Out-String).Trim() -ne '1') {
    & $createdb -h localhost -p 5432 -U postgres -w prowider
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the prowider database.' }
  }
  $escapedPassword = [Uri]::EscapeDataString($password)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $webhookBytes = New-Object byte[] 32
    $testKeyBytes = New-Object byte[] 16
    $rng.GetBytes($webhookBytes)
    $rng.GetBytes($testKeyBytes)
    $webhookSecret = [BitConverter]::ToString($webhookBytes).Replace('-', '').ToLowerInvariant()
    $testKey = [BitConverter]::ToString($testKeyBytes).Replace('-', '').ToLowerInvariant()
  } finally { $rng.Dispose() }
  @"
DATABASE_URL="postgresql://postgres:$escapedPassword@localhost:5432/prowider?schema=public"
WEBHOOK_SECRET="$webhookSecret"
TEST_TOOLS_KEY="$testKey"
NOTIFICATION_WEBHOOK_URL=""
"@ | Set-Content -LiteralPath '.env' -Encoding Ascii
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $password = $null
}

pnpm db:push
if ($LASTEXITCODE -ne 0) { throw 'Prisma schema setup failed.' }
pnpm db:seed
if ($LASTEXITCODE -ne 0) { throw 'Provider seed failed.' }
Write-Host "Database ready. Test tools key: $testKey"
Write-Host 'Restart the app if it is already running so Next.js loads the new .env.'

