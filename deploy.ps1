# deploy.ps1 - Automated GitHub and Vercel Deployment for FaceLink
# Run this script to automatically create a GitHub repository, push code, and deploy to Vercel.

$ErrorActionPreference = "Stop"

# Helper function to run command and check exit code
function Run-Command {
    param(
        [string]$Command,
        [string]$ErrorMessage
    )
    Write-Host "Running: $Command" -ForegroundColor Gray
    Invoke-Expression $Command
    if ($LastExitCode -ne 0) {
        Write-Host "ERROR: $ErrorMessage (Exit Code: $LastExitCode)" -ForegroundColor Red
        Exit $LastExitCode
    }
}

# 1. Load and parse .env
$envFile = Join-Path $PSScriptRoot ".env"
if (-not (Test-Path $envFile)) {
    Write-Host "=================================================================" -ForegroundColor Red
    Write-Host "ERROR: .env file not found." -ForegroundColor Red
    Write-Host "Please update .env with your credentials and run again." -ForegroundColor Yellow
    Write-Host "=================================================================" -ForegroundColor Red
    Exit 1
}

$config = @{}
Get-Content $envFile | Where-Object { $_ -match '=' -and $_ -notmatch '^\s*#' } | ForEach-Object {
    $parts = $_ -split '=', 2
    $key = $parts[0].Trim()
    $val = $parts[1].Trim()
    $config[$key] = $val
}

$GITHUB_TOKEN = $config["GITHUB_TOKEN"]
$GITHUB_USERNAME = $config["GITHUB_USERNAME"]
$GITHUB_REPO_NAME = $config["GITHUB_REPO_NAME"]
$VERCEL_TOKEN = $config["VERCEL_TOKEN"]
$VERCEL_SCOPE = $config["VERCEL_SCOPE"]

# Validate placeholders
if ($GITHUB_TOKEN -like "*YourGitHub*" -or $VERCEL_TOKEN -like "*YourVercel*" -or $GITHUB_USERNAME -eq "your_username") {
    Write-Host "=================================================================" -ForegroundColor Red
    Write-Host "ERROR: .env contains temporary placeholder values." -ForegroundColor Red
    Write-Host "Please update .env with your real credentials and run again." -ForegroundColor Yellow
    Write-Host "=================================================================" -ForegroundColor Red
    Exit 1
}

Write-Host "==============================================" -ForegroundColor Cyan
Write-Host " Starting FaceLink Automated Deployment" -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan

# 2. Check/Create GitHub repository
Write-Host "1. Checking/creating GitHub repository..." -ForegroundColor Green
$headers = @{
    "Authorization" = "token $GITHUB_TOKEN"
    "Accept"        = "application/vnd.github.v3+json"
}
$body = @{
    name        = $GITHUB_REPO_NAME
    description = "FaceLink - Browser-based Real-time AI Face Recognition and Person Database"
    private     = $false
} | ConvertTo-Json

try {
    $oldProgressPreference = $ProgressPreference
    $ProgressPreference = 'SilentlyContinue'
    $response = Invoke-RestMethod -Uri "https://api.github.com/user/repos" -Method Post -Headers $headers -Body $body -ContentType "application/json"
    $ProgressPreference = $oldProgressPreference
    Write-Host "[OK] GitHub repository '$GITHUB_REPO_NAME' created successfully." -ForegroundColor Green
} catch {
    $ProgressPreference = $oldProgressPreference
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode -and $_.Exception.Response.StatusCode.value__ -eq 422) {
        Write-Host "[INFO] Repository already exists. Proceeding to update it." -ForegroundColor Yellow
    } else {
        Write-Host "[INFO] Repository already exists or couldn't be created. Continuing..." -ForegroundColor Yellow
    }
}

# 3. Git Init, Config Identity, and Commit
Write-Host "`n2. Committing local changes..." -ForegroundColor Green
if (-not (Test-Path (Join-Path $PSScriptRoot ".git"))) {
    Run-Command "git init" "Failed to initialize git repository."
}

# Configure local git author if not set
Run-Command "git config user.name '$GITHUB_USERNAME'" "Failed to set git user.name."
Run-Command "git config user.email '${GITHUB_USERNAME}@users.noreply.github.com'" "Failed to set git user.email."

Run-Command "git add ." "Failed to add files to git."

# Commit changes (handling case when there is nothing to commit)
Write-Host "Running: git commit" -ForegroundColor Gray
git commit -m "feat: FaceLink AI face recognition system"
if ($LastExitCode -ne 0) {
    Write-Host "[INFO] No new changes to commit or git commit exited." -ForegroundColor Yellow
} else {
    Write-Host "[OK] Committed local changes." -ForegroundColor Green
}

# 4. Git Push
Write-Host "`n3. Pushing code to GitHub..." -ForegroundColor Green
$remotes = git remote
if ($remotes -contains "origin") {
    Run-Command "git remote remove origin" "Failed to remove existing git remote origin."
}

$remoteUrl = "https://${GITHUB_USERNAME}:${GITHUB_TOKEN}@github.com/${GITHUB_USERNAME}/${GITHUB_REPO_NAME}.git"
Run-Command "git remote add origin '$remoteUrl'" "Failed to add git remote origin."
Run-Command "git branch -M main" "Failed to set main branch."

# Run push and check status code
Run-Command "git push -u origin main -f" "Failed to push to GitHub."
Write-Host "[OK] Pushed to GitHub successfully!" -ForegroundColor Green

# 5. Vercel Deploy
Write-Host "`n4. Deploying to Vercel..." -ForegroundColor Green

Push-Location (Join-Path $PSScriptRoot "web")
try {
    if ($null -ne $VERCEL_SCOPE -and $VERCEL_SCOPE -ne "") {
        Run-Command "npx vercel --token $VERCEL_TOKEN --confirm --prod --scope $VERCEL_SCOPE" "Vercel deployment failed."
    } else {
        Run-Command "npx vercel --token $VERCEL_TOKEN --confirm --prod" "Vercel deployment failed."
    }
    Write-Host "[OK] Deployed to Vercel successfully!" -ForegroundColor Green
} finally {
    Pop-Location
}

Write-Host "`n==============================================" -ForegroundColor Green
Write-Host "[SUCCESS] All deployment steps completed successfully!" -ForegroundColor Green
Write-Host "==============================================" -ForegroundColor Green
