param([switch]$SkipDownload)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$mapDir = Join-Path $projectRoot 'ai\data\osrm'
$sourceFile = Join-Path $mapDir 'vietnam-latest.osm.pbf'
$osrmImage = 'ghcr.io/project-osrm/osrm-backend@sha256:e1929ae2818226284d7ef007329098a30851c11528ab3712bc9c8d68da78278b'
New-Item -ItemType Directory -Force $mapDir | Out-Null
function Invoke-Docker([string[]]$Arguments) {
    & docker @Arguments
    if ($LASTEXITCODE -ne 0) { throw 'OSRM preparation command failed; running services were not changed.' }
}
if (Test-Path (Join-Path $mapDir 'central-vietnam-car.ready.json')) {
    Write-Output 'Regional OSRM data already exists; not overwriting a running dataset.'
    return
}
if (-not $SkipDownload) {
    & curl.exe --fail --location --retry 3 --continue-at - --output $sourceFile 'https://download.geofabrik.de/asia/vietnam-latest.osm.pbf'
    if ($LASTEXITCODE -ne 0) { throw 'OSM download incomplete; run again to resume.' }
}
if (-not (Test-Path $sourceFile)) { throw 'Download the Vietnam source PBF first.' }
Invoke-Docker -Arguments @('build','-f',(Join-Path $projectRoot 'docker\osrm\extract.Dockerfile'),'-t','datn-n7-osmium:local',(Join-Path $projectRoot 'docker\osrm'))
Invoke-Docker -Arguments @('pull',$osrmImage)
$mount = "type=bind,source=$mapDir,target=/data"
$compactFile = Join-Path $mapDir 'vietnam-compact-nodes.osm.pbf'
if (-not (Test-Path $compactFile)) {
    # Dense local node IDs avoid multi-gigabyte global-ID bitsets during extract.
    # Osmium updates references; place/catalog IDs are unrelated and untouched.
    Invoke-Docker -Arguments @('run','--rm','--cpus','2','--memory','2g','--mount',$mount,'datn-n7-osmium:local','renumber','--object-type','node','--verbose','--output','/data/vietnam-compact-nodes.osm.pbf','/data/vietnam-latest.osm.pbf')
}
$regionalFile = Join-Path $mapDir 'central-vietnam-car.osm.pbf'
if ((Test-Path $regionalFile) -and (Get-Item -LiteralPath $regionalFile).Length -eq 0) {
    Remove-Item -LiteralPath $regionalFile
}
if (-not (Test-Path $regionalFile)) {
    Invoke-Docker -Arguments @('run','--rm','--cpus','2','--memory','2g','--mount',$mount,'datn-n7-osmium:local','extract','--bbox','106.7,15.3,108.8,17.1','--strategy','complete_ways','--set-bounds','--output','/data/central-vietnam-car.osm.pbf','/data/vietnam-compact-nodes.osm.pbf')
}
Invoke-Docker -Arguments @('run','--rm','--cpus','2','--memory','2g','--mount',$mount,$osrmImage,'osrm-extract','--threads','2','--profile','/opt/car.lua','/data/central-vietnam-car.osm.pbf')
Invoke-Docker -Arguments @('run','--rm','--cpus','2','--memory','2g','--mount',$mount,$osrmImage,'osrm-partition','--threads','2','/data/central-vietnam-car.osrm')
Invoke-Docker -Arguments @('run','--rm','--cpus','2','--memory','2g','--mount',$mount,$osrmImage,'osrm-customize','--threads','2','/data/central-vietnam-car.osrm')
@{ image = $osrmImage; bbox = '106.7,15.3,108.8,17.1'; profile = 'car'; algorithm = 'mld'; prepared_at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $mapDir 'central-vietnam-car.ready.json') -Encoding UTF8
Write-Output 'OSRM regional driving graph prepared. Start with compose.osrm.local.yml.'
