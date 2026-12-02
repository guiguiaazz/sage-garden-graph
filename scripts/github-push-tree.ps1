# scripts/github-push-tree.ps1 — write the whole repo tree (with directories) via the Git Data API.
$ErrorActionPreference = "Stop"
$Owner = "guiguiaazz"; $Repo = "sage-garden-graph"; $Root = "E:\智谱\sage-graph"
$Token = (Get-Content "$Root\scripts\.token" -Raw).Trim()
$H = @{ Authorization = "Bearer $Token"; Accept = "application/vnd.github+json"; "User-Agent" = "sage-graph-publish" }
function Api($method, $p, $body) {
  $args = @{ Method = $method; Uri = "https://api.github.com/repos/$Owner/$Repo$p"; Headers = $H }
  if ($null -ne $body) { $args.ContentType = "application/json"; $args.Body = ($body | ConvertTo-Json -Depth 6 -Compress) }
  Invoke-RestMethod @args
}

$skipDirs = @("node_modules", "raw", "frames")
$skipFiles = '\.(log|err)$|^.*\.rl$|^DEVPOST-COPY\.md$|^\.token$'
$skipScripts = '^(browser|check-login|devpost-.*|youtube-.*|github-.*|gh-.*|inspect.*|token.*)\.mjs$'
$files = Get-ChildItem $Root -Recurse -File | Where-Object {
  $rel = $_.FullName.Substring($Root.Length + 1)
  $parts = $rel -split '[\\/]'
  -not (($parts | Where-Object { $skipDirs -contains $_ }).Count) -and
  $_.Name -notmatch $skipFiles -and
  -not ($_.Directory.Name -eq "scripts" -and $_.Name -match $skipScripts)
}
"files: $($files.Count)"

$entries = @()
foreach ($f in $files) {
  $rel = $f.FullName.Substring($Root.Length + 1).Replace("\", "/")
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($f.FullName))
  $blob = Api POST "/git/blobs" @{ content = $b64; encoding = "base64" }
  $entries += ,@{ path = $rel; mode = "100644"; type = "blob"; sha = $blob.sha }
  Write-Host -NoNewline "."
}
""
$ref = Api GET "/git/ref/heads/main" $null
$base = Api GET "/git/commits/$($ref.object.sha)" $null
$baseTree = Api GET "/git/trees/$($base.tree.sha)?recursive=1" $null
$deletions = @($baseTree.tree | Where-Object { $_.type -eq "blob" } | ForEach-Object { ,@{ path = $_.path; mode = "100644"; type = "blob"; sha = $null } })
"deleting $($deletions.Count) flattened root entries"
$tree = Api POST "/git/trees" @{ base_tree = $base.tree.sha; tree = @($deletions + $entries) }
$commit = Api POST "/git/commits" @{ message = "Restructure into src/, public/, seed/, scripts/, test/, demo/, shots/"; tree = $tree.sha; parents = @($base.sha) }
Api PATCH "/git/refs/heads/main" @{ sha = $commit.sha; force = $false } | Out-Null
"committed: $($commit.sha)"
$check = Api GET "/git/trees/main?recursive=1" $null
$check.tree | Where-Object { $_.type -eq "blob" } | ForEach-Object { $_.path }
