param(
    [int]$Port = 8765
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Prefix = "http://localhost:$Port/"

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".ico"  = "image/x-icon"
}

$UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

function Send-JsonResponse {
    param(
        $Response,
        [int]$StatusCode,
        [string]$JsonBody
    )
    $Response.StatusCode = $StatusCode
    $Response.ContentType = "application/json; charset=utf-8"
    $Response.Headers.Add("Access-Control-Allow-Origin", "*")
    $Response.Headers.Add("Cache-Control", "no-store")
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($JsonBody)
    $Response.ContentLength64 = $bytes.Length
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Response.OutputStream.Close()
}

function Fetch-ExternalJson {
    param([string]$Url)
    $wc = New-Object System.Net.WebClient
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $wc.Headers.Add("User-Agent", $UserAgent)
    $wc.Headers.Add("Accept", "application/json")
    return $wc.DownloadString($Url)
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Prefix)
$listener.Start()

Write-Host "CompoundIQ Server running at $Prefix"
Write-Host "Serving files from: $RootDir"
Write-Host "Press Ctrl+C to stop."

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $req = $context.Request
        $res = $context.Response

        try {
            $path = $req.Url.AbsolutePath

            if ($path -eq "/api/health") {
                $body = @{ ok = $true; mode = "live-proxy"; timestamp = (Get-Date).ToString("o") } | ConvertTo-Json -Compress
                Send-JsonResponse -Response $res -StatusCode 200 -JsonBody $body
                continue
            }

            if ($path -eq "/api/search-stocks") {
                $q = $req.QueryString["q"]
                if ([string]::IsNullOrWhiteSpace($q)) {
                    Send-JsonResponse -Response $res -StatusCode 400 -JsonBody '{"error":"Missing query"}'
                    continue
                }
                $url = "https://query1.finance.yahoo.com/v1/finance/search?q=$([uri]::EscapeDataString($q))&quotesCount=10&newsCount=0"
                $raw = Fetch-ExternalJson -Url $url
                $parsed = $raw | ConvertFrom-Json
                $quotes = @()
                if ($parsed.quotes) {
                    foreach ($item in $parsed.quotes) {
                        if ($item.quoteType -in @("EQUITY", "ETF", "MUTUALFUND", "INDEX")) {
                            $quotes += @{
                                symbol   = $item.symbol
                                name     = if ($item.longname) { $item.longname } else { $item.shortname }
                                exchange = if ($item.exchDisp) { $item.exchDisp } else { $item.exchange }
                                type     = $item.quoteType
                                sector   = $item.sectorDisp
                            }
                        }
                    }
                }
                $out = @{ results = $quotes } | ConvertTo-Json -Depth 4 -Compress
                Send-JsonResponse -Response $res -StatusCode 200 -JsonBody $out
                continue
            }

            if ($path -eq "/api/stock") {
                $sym = $req.QueryString["symbol"]
                $range = $req.QueryString["range"]
                $interval = $req.QueryString["interval"]
                if ([string]::IsNullOrWhiteSpace($sym)) {
                    Send-JsonResponse -Response $res -StatusCode 400 -JsonBody '{"error":"Missing symbol"}'
                    continue
                }
                if ([string]::IsNullOrWhiteSpace($range)) { $range = "5y" }
                if ([string]::IsNullOrWhiteSpace($interval)) { $interval = "1wk" }

                $url = "https://query1.finance.yahoo.com/v8/finance/chart/$([uri]::EscapeDataString($sym))?range=$([uri]::EscapeDataString($range))&interval=$([uri]::EscapeDataString($interval))"
                $raw = Fetch-ExternalJson -Url $url
                $parsed = $raw | ConvertFrom-Json
                $r = $parsed.chart.result[0]
                if (-not $r) {
                    Send-JsonResponse -Response $res -StatusCode 404 -JsonBody '{"error":"Symbol not found"}'
                    continue
                }
                $meta = $r.meta
                $ts = $r.timestamp
                $q = $r.indicators.quote[0]
                $adj = if ($r.indicators.adjclose -and $r.indicators.adjclose.Count -gt 0) { $r.indicators.adjclose[0].adjclose } else { $null }
                $series = New-Object System.Collections.Generic.List[object]
                for ($i = 0; $i -lt $ts.Count; $i++) {
                    $c = $q.close[$i]
                    if ($null -eq $c) { continue }
                    $dt = ([DateTimeOffset]::FromUnixTimeSeconds([long]$ts[$i])).UtcDateTime.ToString("yyyy-MM-dd")
                    $ac = if ($adj -and $null -ne $adj[$i]) { [Math]::Round([double]$adj[$i], 2) } else { [Math]::Round([double]$c, 2) }
                    $vol = if ($null -ne $q.volume[$i]) { [long]$q.volume[$i] } else { 0 }
                    $series.Add(@{
                        d  = $dt
                        c  = [Math]::Round([double]$c, 2)
                        ac = $ac
                        h  = if ($null -ne $q.high[$i]) { [Math]::Round([double]$q.high[$i], 2) } else { [Math]::Round([double]$c, 2) }
                        l  = if ($null -ne $q.low[$i]) { [Math]::Round([double]$q.low[$i], 2) } else { [Math]::Round([double]$c, 2) }
                        v  = $vol
                    })
                }
                $out = @{
                    symbol    = $meta.symbol
                    name      = if ($meta.longName) { $meta.longName } elseif ($meta.shortName) { $meta.shortName } else { $meta.symbol }
                    currency  = $meta.currency
                    price     = $meta.regularMarketPrice
                    prevClose = $meta.chartPreviousClose
                    high52    = $meta.fiftyTwoWeekHigh
                    low52     = $meta.fiftyTwoWeekLow
                    exchange  = $meta.fullExchangeName
                    type      = $meta.instrumentType
                    series    = $series
                } | ConvertTo-Json -Depth 5 -Compress
                Send-JsonResponse -Response $res -StatusCode 200 -JsonBody $out
                continue
            }

            if ($path -eq "/api/search-mf") {
                $q = $req.QueryString["q"]
                if ([string]::IsNullOrWhiteSpace($q)) {
                    Send-JsonResponse -Response $res -StatusCode 400 -JsonBody '{"error":"Missing query"}'
                    continue
                }
                $url = "https://api.mfapi.in/mf/search?q=$([uri]::EscapeDataString($q))"
                $raw = Fetch-ExternalJson -Url $url
                $arr = $raw | ConvertFrom-Json
                $trimmed = @($arr | Select-Object -First 15)
                $out = @{ results = $trimmed } | ConvertTo-Json -Depth 4 -Compress
                Send-JsonResponse -Response $res -StatusCode 200 -JsonBody $out
                continue
            }

            if ($path -eq "/api/mf") {
                $code = $req.QueryString["code"]
                if ([string]::IsNullOrWhiteSpace($code) -or ($code -notmatch '^\d+$')) {
                    Send-JsonResponse -Response $res -StatusCode 400 -JsonBody '{"error":"Invalid scheme code"}'
                    continue
                }
                $url = "https://api.mfapi.in/mf/$code"
                $raw = Fetch-ExternalJson -Url $url
                $parsed = $raw | ConvertFrom-Json
                if (-not $parsed.data -or $parsed.data.Count -eq 0) {
                    Send-JsonResponse -Response $res -StatusCode 404 -JsonBody '{"error":"Scheme not found"}'
                    continue
                }
                $cutoff = (Get-Date).AddYears(-7)
                $chronological = New-Object System.Collections.Generic.List[object]
                for ($i = $parsed.data.Count - 1; $i -ge 0; $i--) {
                    $item = $parsed.data[$i]
                    $dt = [DateTime]::ParseExact($item.date, "dd-MM-yyyy", [Globalization.CultureInfo]::InvariantCulture)
                    if ($dt -lt $cutoff) { continue }
                    $chronological.Add(@{
                        d   = $dt.ToString("yyyy-MM-dd")
                        nav = [Math]::Round([double]$item.nav, 4)
                    })
                }
                # Downsample to weekly (~every 5 trading days) for fast UI consistency
                $weekly = New-Object System.Collections.Generic.List[object]
                for ($j = 0; $j -lt $chronological.Count; $j++) {
                    if ($j -eq 0 -or $j -eq ($chronological.Count - 1) -or ($j % 5 -eq 0)) {
                        $weekly.Add($chronological[$j])
                    }
                }
                $latest = if ($chronological.Count -gt 0) { $chronological[$chronological.Count - 1] } else { @{ nav = 0; d = "" } }
                $out = @{
                    schemeCode = $code
                    schemeName = $parsed.meta.scheme_name
                    fundHouse  = $parsed.meta.fund_house
                    category   = $parsed.meta.scheme_category
                    latestNav  = $latest.nav
                    latestDate = $latest.d
                    series     = $weekly
                } | ConvertTo-Json -Depth 5 -Compress
                Send-JsonResponse -Response $res -StatusCode 200 -JsonBody $out
                continue
            }

            # Static File Serving
            $relPath = if ($path -eq "/" -or $path -eq "") { "index.html" } else { $path.TrimStart("/") }
            $safeRel = $relPath -replace "\.\.", "" -replace "/", "\"
            $filePath = Join-Path $RootDir $safeRel
            if (-not (Test-Path $filePath -PathType Leaf)) {
                $res.StatusCode = 404
                $bytes = [System.Text.Encoding]::UTF8.GetBytes("Not Found")
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.OutputStream.Close()
                continue
            }

            $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
            $res.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { "application/octet-stream" }
            $res.StatusCode = 200
            $fileBytes = [System.IO.File]::ReadAllBytes($filePath)
            $res.ContentLength64 = $fileBytes.Length
            $res.OutputStream.Write($fileBytes, 0, $fileBytes.Length)
            $res.OutputStream.Close()
        } catch {
            try {
                $errJson = @{ error = $_.Exception.Message } | ConvertTo-Json -Compress
                Send-JsonResponse -Response $res -StatusCode 500 -JsonBody $errJson
            } catch {}
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
