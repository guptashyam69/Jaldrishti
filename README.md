# JalDrishti — Hyperlocal Flood Prediction & Disaster Response Platform

**HackCrypt 2.0 · PS-04 (Environment & ClimateTech) · Team Liminox (Leader: Shyam Gupta)**

> **Predict → Verify → Act**: Street-level urban waterlogging risk intelligence with explainable reasons, automated crowdsourced report verification, flood-aware safer routing, and real-time emergency dispatch — piloted across Mumbai's **Andheri Subway (K/W)**, **Hindmata / Dadar TT (F/S)**, and **King's Circle / Matunga (F/N)** corridors.

---

## Key Capabilities

1. **Interactive Operations Map (`Operations Map`)**
   - Live street-level risk polylines across **36 connected road segments** in 3 Mumbai flood corridors.
   - Basemap switcher (**Dark Ops**, **Street**, **OpenTopoMap SRTM Terrain**) + toggles for IoT sensors, citizen reports, and deployed pump/barricade units.
   - **What-If Storm Controls**: Scenario presets (`Calm`, `Moderate Monsoon`, `Severe Cloudburst`, `Extreme Deluge`), live sliders (Rainfall mm/hr, Arabian Sea Tide m, Drain Blockage %), plus **live Open-Meteo API sync** for Andheri (`19.1197, 72.8468`).
   - **Resilience Toggles**: Switch live between the **scikit-learn `HistGradientBoostingClassifier`** and the **Rule-Based Fallback Engine**, or simulate an **IoT Sensor Outage** to observe dynamic confidence downgrading.
   - **Explainable Street Inspector**: Risk Index (`0–100`), Severity, Confidence (`LOW`/`MEDIUM`/`HIGH`), estimated water depth (`cm`), drain utilization, DEM/missing-data caveats, per-segment contribution chart (*"Why this street floods"*), and 1-click **Deploy Pump**, **Broadcast Alert**, or **Close Road**.
   - **Flood-Aware Safer Routing (Dijkstra)**: Compares the direct (flooded) path vs elevated safe detour in **Commuter** and **Ambulance 108** modes.
   - **NASA SRTM 30m Elevation Cross-Section**: Visualizes Andheri Subway's west-to-east terrain profile (western ridge rising above 30 m dipping into the recessed underpass).

2. **24 June 2026 Event Replay & Benchmark (`24 Jun Replay`)**
   - Full 24-hour interactive timeline scrubber anchored to the **24 June 2026** case (**Colaba 248 mm / Santacruz 225 mm**).
   - Real head-to-head comparison of **JalDrishti (GBDT + Terrain + Drains)** vs a citywide **Rainfall-Only Baseline** (≥22 mm/hr): Precision, Recall, F1, False Alarm Rate reduction, and Lead Time advantage.

3. **Crowdsourced Report Verification (`Citizen Reports`)**
   - 5-point automated cross-checker: **GPS Corridor Snap**, **Duplicate Clustering**, **Rainfall Plausibility**, **Terrain & Gauge Cross-Check**, and **Source/Photo Evidence**.
   - Includes 3 one-click demo test cases (*Legit Subway Flood* → `VERIFIED`, *Fake High-Ridge Claim* → `FLAGGED_FALSE`, *Duplicate Spam Ping* → `DUPLICATE`).

4. **Emergency Response & Dispatch (`Response & Alerts`)**
   - Ward readiness matrix (`K/W`, `K/E`, `F/S`, `F/N`), auto-prioritized pump recommendations, field unit assignment (`Standby` → `Deployed`), and multi-channel early-warning alert composer (SMS / WhatsApp / Commuter App / Control Room).

5. **Model Transparency & Data Audit (`Model & Data`)**
   - Holdout accuracy/precision/recall/F1 metrics, permutation feature importance, drainage GIS quality audit (`verified` / `stale` / `missing`), and PostGIS production scaling architecture.

---

## Quick Start

### Option A: One-command launch (Windows PowerShell)
```powershell
.\start.ps1
```

### Option B: Manual
```powershell
# 1. Backend API (FastAPI + scikit-learn + SQLite + WebSocket)
cd backend
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload

# 2. Frontend UI (React + TypeScript + Vite + Leaflet + Recharts)
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** (API Swagger docs at **http://127.0.0.1:8000/docs**).

### Option C: Single-Server Production Mode
Build the frontend (`cd frontend && npm run build`) and run only FastAPI (`cd backend && python -m uvicorn main:app --port 8000`) — FastAPI automatically serves `frontend/dist` at **http://127.0.0.1:8000**.

---

## Honest Scope & Production Notes
- **Risk Index Semantics**: Ranks road segments by relative waterlogging severity (`0–100`); it is **not** a calibrated flood probability.
- **Sensor Feeds**: Marked as `simulated_iot` in demo mode; swapping to real ultrasonic/radar MQTT feeds requires only updating the ingestion adapter in `backend/main.py`.
- **DEM Resolution**: NASA SRTM 30m DEM cannot resolve recessed box-underpasses directly; local survey offsets are applied and transparently surfaced as UI caveats.
- **Storage Path**: Prototype uses SQLite (`backend/jaldrishti.db`) with clean relational schema designed to map directly to **PostgreSQL + PostGIS (SRID 4326)** for city-wide ward scaling.
