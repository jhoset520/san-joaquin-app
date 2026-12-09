# Arma el ZIP de la entrega final EV4 según la pauta:
#   EntregaFinal_GrupoX_TIHI43.zip
#     01_Sistema/   enlace_github.txt, proyecto (frontend + backend) en ZIP,
#                   modelo de datos (PNG y PDF), script_bd.sql (DDL + DML)
#     02_Informe_Final/  informe en PDF (o Word si aún no se exporta)
#
# Uso (desde la raíz del proyecto, en PowerShell):
#   powershell -ExecutionPolicy Bypass -File scripts/empaquetar-entrega.ps1 -Grupo 3
#   powershell -ExecutionPolicy Bypass -File scripts/empaquetar-entrega.ps1 -Nombre JhosetRodriguez
param([string]$Grupo = 'X', [string]$Nombre = '')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Crea un ZIP con rutas internas separadas por "/" (portable a macOS/Linux)
function New-ZipPortable([string]$origen, [string]$destino, [bool]$incluirBase) {
  $origen = (Resolve-Path $origen).Path.TrimEnd([char]92)
  $prefijo = if ($incluirBase) { (Split-Path $origen -Leaf) + '/' } else { '' }
  $fs = [IO.File]::Open($destino, 'Create')
  $zip = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Create)
  try {
    Get-ChildItem $origen -Recurse -File -Force | ForEach-Object {
      $rel = $prefijo + $_.FullName.Substring($origen.Length + 1).Replace([string][char]92, '/')
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [IO.Compression.CompressionLevel]::Optimal)
    }
  } finally { $zip.Dispose(); $fs.Dispose() }
}
$raiz = Split-Path -Parent $PSScriptRoot
$nombre = if ($Nombre) { "EntregaFinal_${Nombre}_TIHI43" } else { "EntregaFinal_Grupo${Grupo}_TIHI43" }
$salida = Join-Path $raiz 'entrega'
$stage = Join-Path ([IO.Path]::GetTempPath()) $nombre
$avisos = @()

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
$sistema = New-Item -ItemType Directory -Force (Join-Path $stage '01_Sistema')
$informe = New-Item -ItemType Directory -Force (Join-Path $stage '02_Informe_Final')

# 1. Enlace a GitHub
$enlace = Join-Path $raiz 'entrega\enlace_github.txt'
Copy-Item $enlace $sistema
if ((Get-Content $enlace -Raw) -match '\[pegar aqu') { $avisos += 'entrega/enlace_github.txt todavía tiene marcadores [pegar aquí ...].' }

# 2. Proyecto (frontend + backend) sin dependencias, compilados, secretos ni evidencias locales
$proyecto = Join-Path ([IO.Path]::GetTempPath()) 'san-joaquin-app'
if (Test-Path $proyecto) { Remove-Item $proyecto -Recurse -Force }
robocopy $raiz $proyecto /E /NFL /NDL /NJH /NJS /NP `
  /XD node_modules dist dist-ssr .git .vercel .idea entrega `
  /XF .env *.local evidencia-*.json *.zip | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy falló con código $LASTEXITCODE" }
$global:LASTEXITCODE = 0
New-ZipPortable $proyecto (Join-Path $sistema 'proyecto_san_joaquin_app.zip') $true
Remove-Item $proyecto -Recurse -Force

# 3. Modelo de datos
Copy-Item (Join-Path $raiz 'docs\modelo-datos\modelo_datos.png') $sistema
Copy-Item (Join-Path $raiz 'docs\modelo-datos\modelo_datos.pdf') $sistema

# 4. Script SQL único: DDL (schema.sql) + DML (datos_prueba.sql)
$ddl = Get-Content (Join-Path $raiz 'server\db\schema.sql') -Raw -Encoding UTF8
$dml = Get-Content (Join-Path $raiz 'server\db\datos_prueba.sql') -Raw -Encoding UTF8
$encabezado = "-- script_bd.sql — Sistema Municipal de Beneficios Navideños San Joaquín (TIHI43)`r`n" +
  "-- Parte 1: DDL (server/db/schema.sql). Parte 2: DML con datos de prueba (server/db/datos_prueba.sql).`r`n" +
  "-- Se puede ejecutar completo en el SQL Editor de Supabase; es idempotente.`r`n`r`n"
$sql = $encabezado + $ddl.TrimEnd() + "`r`n`r`n" + $dml
[IO.File]::WriteAllText((Join-Path $sistema 'script_bd.sql'), $sql, (New-Object Text.UTF8Encoding($false)))

# 5. Informe final: PDF si existe; si no, el Word
$dirInforme = Join-Path $raiz 'docs\informe'
$pdf = Get-ChildItem $dirInforme -Filter *.pdf -ErrorAction SilentlyContinue | Select-Object -First 1
$docx = Get-ChildItem $dirInforme -Filter *.docx -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike '~$*' } | Select-Object -First 1
if ($pdf) { Copy-Item $pdf.FullName $informe }
elseif ($docx) {
  Copy-Item $docx.FullName $informe
  $avisos += 'No hay PDF del informe en docs/informe; se incluyó el Word. Exportarlo a PDF desde Word es lo recomendado.'
} else { $avisos += 'No se encontró el informe en docs/informe.' }
if ($docx) {
  $z = [IO.Compression.ZipFile]::OpenRead($docx.FullName)
  try {
    $lector = New-Object IO.StreamReader($z.GetEntry('word/document.xml').Open())
    $xml = $lector.ReadToEnd(); $lector.Close()
  } finally { $z.Dispose() }
  if ($xml -match 'Nombre y dos apellidos|\[RUT\]|\[Insertar') { $avisos += 'El informe Word todavía tiene marcadores amarillos (integrantes, RUT, logo o captura de Supabase).' }
}

# 6. ZIP final
New-Item -ItemType Directory -Force $salida | Out-Null
$zip = Join-Path $salida "$nombre.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
New-ZipPortable $stage $zip $false
Remove-Item $stage -Recurse -Force

Write-Host "Entrega generada: $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)"
$z = [IO.Compression.ZipFile]::OpenRead($zip)
try { $z.Entries | ForEach-Object { Write-Host "  $($_.FullName)" } } finally { $z.Dispose() }
if ($avisos.Count) { Write-Host ''; Write-Host 'PENDIENTE antes de subir la entrega:' -ForegroundColor Yellow; $avisos | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow } }
