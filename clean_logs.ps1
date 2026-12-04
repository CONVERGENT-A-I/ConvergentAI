param()

function Process-LogFile {
    param([string]$FilePath)

    $lines = Get-Content -Path $FilePath -Encoding UTF8
    [Array]::Reverse($lines)

    $results = [System.Collections.Generic.List[string]]::new()

    foreach ($line in $lines) {
        if ($line -notmatch '^\|\s*(20\d\d-\d\d-\d\d \d\d:\d\d:\d\d\.\d+)\s*\|') { continue }
        $ts = $Matches[1].Trim()

        if ($line -match '"log":"((?:[^"\\]|\\.)*)"') {
            $msg = $Matches[1]
            $msg = $msg -replace '\\n',"`n" -replace '\\t',"`t" -replace '\\"','"' -replace '\\\\','\'
            $msg = $msg -replace '\x1b\[[0-9;]*m',''
            # Decode \uXXXX unicode escapes
            $msg = [regex]::Replace($msg, '\\u([0-9a-fA-F]{4})', {
                param($m)
                [char][convert]::ToInt32($m.Groups[1].Value, 16)
            })
        } else {
            continue
        }

        if ([string]::IsNullOrWhiteSpace($msg)) { continue }

        # Skip AWS/OTEL infra noise
        $skip = $false
        if ($msg -match '^(AWS |OTEL_|ServiceEvents |Function |ESM loader|Wired OTel|Setting TraceProvider|Initializing Service|Emitted Deployment|Started (Deployment|Incident|Endpoint|Function)|AWS XRay|AWS Application Signals)') { $skip = $true }
        if ($msg -match "^'pollingInterval'") { $skip = $true }
        if ($msg -match '^\s*(jobId|room_id|version|resuming|agentName):') { $skip = $true }
        if ($msg -match '^\[2\d:\d\d:\d\d\.\d+\] (INFO|DEBUG) ') { $skip = $true }
        if ($msg -match '^received job request$') { $skip = $true }
        if ($msg -match '^(GET|POST|PUT|DELETE|PATCH) ' -and $msg -notmatch ' [45]\d\d ') { $skip = $true }
        if ($skip) { continue }

        $keep = $false

        if ($msg -match '^\[agent[\]:\-]|\[agent-startup\]|\[agent-db\]|\[agent-hook\]|\[agent-mlo\]') { $keep = $true }
        if ($msg -match '^\[section0\]|\[context-manager\]|\[voice-mlo-transfer\]|\[voice-scheduling\]') { $keep = $true }
        if ($msg -match '^\[avatar\]|\[pipeline\]|\[ui-|\[client-telemetry\]|\[config\]') { $keep = $true }
        if ($msg -match '^\[room-monitor\]|\[DIAL|\[loan-officer\]|\[scheduling\]') { $keep = $true }
        if ($msg -match '^prisma:query') { $keep = $true }
        if ($msg -match '^{"type":"ailana-context-budget"') { $keep = $true }
        if ($msg -match '\[layer-2\.5\]') { $keep = $true }
        if ($msg -match 'WARN \(\d+\): (event loop blocked|rotateSegment|text stream handler|TranscriptSynchronizer)') { $keep = $true }
        if ($msg -match '^\[\d\d:\d\d:\d\d\.\d+\] WARN') { $keep = $true }
        if ($msg -match '^\[\d\d:\d\d:\d\d\.\d+\] ERROR') { $keep = $true }
        if ($msg -match '^duration: ') { $keep = $true }
        if ($msg -match 'endOfTurnProbability') { $keep = $true }

        # audio transcript: keep only if non-empty value
        if ($msg -match 'lk\.pii\.audio_transcript') {
            if ($msg -match '"lk\.pii\.audio_transcript"\s*:\s*"[^"]+"') { $keep = $true }
            else { continue }
        }

        # app error lines
        if ($msg -match '^\[.*-error.*\]' -or $msg -match '^\[agent\]: .*[Ee]rror') { $keep = $true }

        if (-not $keep) { continue }

        # Normalize timestamp to YYYY-MM-DD HH:MM:SS.mmm
        if ($ts -match '^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\.(\d+)$') {
            $tsBase = $Matches[1]
            $tsFrac = $Matches[2].PadRight(3,'0').Substring(0,3)
            $ts = "$tsBase.$tsFrac"
        }

        $results.Add("$ts  $msg")
    }

    return $results
}

Write-Host "Processing ZLOGS.md..."
$part1 = Process-LogFile -FilePath "ZLOGS.md"
Write-Host "ZLOGS.md: $($part1.Count) lines kept"

Write-Host "Processing ZLOGS2.md..."
$part2 = Process-LogFile -FilePath "ZLOGS2.md"
Write-Host "ZLOGS2.md: $($part2.Count) lines kept"

$all = [System.Collections.Generic.List[string]]::new()
$all.Add("# Cleaned Logs - 2026-12-03 22:27 to 22:43 (Local / UTC+7)")
$all.Add("")
foreach ($l in $part1) { $all.Add($l) }
foreach ($l in $part2) { $all.Add($l) }

Write-Host "Total lines: $($all.Count)"
[System.IO.File]::WriteAllLines("ZCLEAN_LOGS.md", $all, [System.Text.UTF8Encoding]::new($false))
Write-Host "Done. Written to ZCLEAN_LOGS.md"
