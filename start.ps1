# JalDrishti — One-Command Local Launcher (Windows PowerShell)
# Starts FastAPI backend (port 8000) and serves the built React app or Vite dev server.

$ErrorActionPreference = "Stop"
Write-Host "Starting JalDrishti Hyperlocal Flood Intelligence Platform..." -ForegroundColor Cyan

# Start FastAPI backend in background window
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'd:\Jaldrishti\backend'; python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload"

Start-Sleep -Seconds 2

# Start Vite dev server
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'd:\Jaldrishti\frontend'; npm run dev"

Write-Host "Backend API:  http://127.0.0.1:8000/docs" -ForegroundColor Green
Write-Host "Frontend UI:  http://localhost:5173" -ForegroundColor Green
