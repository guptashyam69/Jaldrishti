"""
JalDrishti — FastAPI Backend Server
Hyperlocal Urban Flood Prediction, Waterlogging Detection & Disaster Response Platform
Team Liminox | HackCrypt 2.0 | PS-04
"""

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

import requests
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from data_seed import (
    ANDHERI_ELEVATION_PROFILE,
    NODES,
    ROUTE_PRESETS,
    SEGMENTS,
    SENSORS,
    ZONES,
)
from db import (
    assign_resource,
    fetch_alerts,
    fetch_closures,
    fetch_reports,
    fetch_resources,
    init_db,
    insert_alert,
    insert_report,
    override_report_status,
    set_closure,
    update_report_verification,
)
from ml_engine import FEATURE_LABELS, FloodRiskEngine
from routing import compute_routes
from verification import verify_report


# Preset weather scenarios
SCENARIO_PRESETS: Dict[str, Dict[str, Any]] = {
    "calm": {
        "id": "calm",
        "label": "Calm Baseline",
        "rain_1h_mm": 6.0,
        "rain_3h_mm": 14.0,
        "tide_m": 2.1,
        "drain_blockage_pct": 12.0,
        "description": "Routine monsoon drizzle; drains well below capacity.",
    },
    "moderate": {
        "id": "moderate",
        "label": "Moderate Monsoon",
        "rain_1h_mm": 26.0,
        "rain_3h_mm": 58.0,
        "tide_m": 3.1,
        "drain_blockage_pct": 22.0,
        "description": "Sustained heavy band; early pooling watch in underpasses.",
    },
    "cloudburst": {
        "id": "cloudburst",
        "label": "Severe Cloudburst",
        "rain_1h_mm": 52.0,
        "rain_3h_mm": 118.0,
        "tide_m": 4.2,
        "drain_blockage_pct": 36.0,
        "description": "High-tide + intense squall matching 24 June 2026 peak hour.",
    },
    "extreme": {
        "id": "extreme",
        "label": "Extreme Deluge",
        "rain_1h_mm": 82.0,
        "rain_3h_mm": 175.0,
        "tide_m": 4.6,
        "drain_blockage_pct": 48.0,
        "description": "Worst-case 100mm-class surge testing pump saturation & closures.",
    },
}

# Active server state (mutable simulation config)
state_cfg: Dict[str, Any] = {
    "scenario_id": "cloudburst",
    "rain_1h_mm": 52.0,
    "rain_3h_mm": 118.0,
    "tide_m": 4.2,
    "drain_blockage_pct": 36.0,
    "use_fallback": False,
    "disable_sensors": False,
    "active_zone": "andheri",
    "weather_source": "Scenario Simulation (24 Jun 2026 Peak)",
}

engine: FloodRiskEngine
replay_cache: Dict[str, Any]
ws_clients: Set[WebSocket] = set()


def _build_snapshot() -> Dict[str, Any]:
    reports = fetch_reports()
    resources = fetch_resources()
    alerts = fetch_alerts()
    closures = fetch_closures()

    # Count verified reports & active pumps per segment
    verified_counts: Dict[str, int] = {}
    for rep in reports:
        if rep.get("verdict") in ("VERIFIED", "PROBABLE"):
            sid = rep.get("segment_id")
            if sid:
                verified_counts[sid] = verified_counts.get(sid, 0) + 1

    pump_counts: Dict[str, int] = {}
    for res in resources:
        if res.get("type") == "pump" and res.get("status") in ("deployed", "en_route") and res.get("assigned_segment"):
            sid = res["assigned_segment"]
            pump_counts[sid] = pump_counts.get(sid, 0) + 1

    scored_segments = []
    for seg in SEGMENTS:
        sid = seg["id"]
        scored = engine.score_segment(
            seg,
            rain_1h_mm=state_cfg["rain_1h_mm"],
            rain_3h_mm=state_cfg["rain_3h_mm"],
            tide_m=state_cfg["tide_m"],
            drain_blockage_pct=state_cfg["drain_blockage_pct"],
            active_pumps=pump_counts.get(sid, 0),
            verified_report_count=verified_counts.get(sid, 0),
            use_fallback=state_cfg["use_fallback"],
            disable_sensors=state_cfg["disable_sensors"],
            is_closed=(sid in closures),
        )
        if sid in closures:
            scored["closure_info"] = closures[sid]
        scored_segments.append(scored)

    # Enrich sensors with live simulated depth readings based on connected segments
    seg_by_sensor: Dict[str, List[Dict[str, Any]]] = {}
    for s in scored_segments:
        if s.get("sensor_id"):
            seg_by_sensor.setdefault(s["sensor_id"], []).append(s)

    sensors_out = []
    for sn in SENSORS:
        linked = seg_by_sensor.get(sn["id"], [])
        max_depth = max((l["estimated_depth_cm"] for l in linked), default=0.0)
        is_online = (not state_cfg["disable_sensors"]) and sn["status"] != "offline"
        reading_cm = round(max_depth * 1.02, 1) if is_online else None
        sensor_state = "offline" if not is_online else (
            "critical" if max_depth >= sn["threshold_crit_cm"] else (
                "warning" if max_depth >= sn["threshold_warn_cm"] else "normal"
            )
        )
        sensors_out.append({
            **sn,
            "reading_cm": reading_cm,
            "live_state": sensor_state,
            "effective_online": is_online,
            "linked_segments": [l["id"] for l in linked],
        })

    # Summary KPIs
    severity_counts = {"CRITICAL": 0, "HIGH": 0, "MODERATE": 0, "LOW": 0}
    confidence_counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
    missing_drain_count = 0
    for s in scored_segments:
        severity_counts[s["severity"]] += 1
        confidence_counts[s["confidence"]] += 1
        if s["drain_data_status"] in ("missing", "stale"):
            missing_drain_count += 1

    # Ward readiness summary
    wards: Dict[str, Dict[str, Any]] = {}
    for s in scored_segments:
        w = s["ward"]
        wd = wards.setdefault(w, {"ward": w, "total": 0, "critical": 0, "high": 0, "max_risk": 0, "pumps_assigned": 0})
        wd["total"] += 1
        if s["severity"] == "CRITICAL":
            wd["critical"] += 1
        if s["severity"] == "HIGH":
            wd["high"] += 1
        wd["max_risk"] = max(wd["max_risk"], s["risk_index"])
        wd["pumps_assigned"] += s["active_pumps"]

    # Sort segments by descending risk index for easy prioritization
    ranked_segments = sorted(scored_segments, key=lambda x: x["risk_index"], reverse=True)

    # Smart pump recommendations
    pump_recs = []
    for s in ranked_segments:
        if s["severity"] in ("CRITICAL", "HIGH") and s["active_pumps"] == 0:
            pump_recs.append({
                "segment_id": s["id"],
                "segment_name": s["name"],
                "ward": s["ward"],
                "zone": s["zone"],
                "risk_index": s["risk_index"],
                "estimated_depth_cm": s["estimated_depth_cm"],
                "reason": s["reasons"][0] if s["reasons"] else "Elevated risk",
                "suggested_action": "Pre-position 1 mobile dewatering pump & confirm drain gate",
            })

    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "config": dict(state_cfg),
        "scenarios": list(SCENARIO_PRESETS.values()),
        "zones": list(ZONES.values()),
        "route_presets": ROUTE_PRESETS,
        "kpis": {
            "total_segments": len(scored_segments),
            "critical_segments": severity_counts["CRITICAL"],
            "high_segments": severity_counts["HIGH"],
            "moderate_segments": severity_counts["MODERATE"],
            "low_segments": severity_counts["LOW"],
            "peak_risk_index": max((s["risk_index"] for s in scored_segments), default=0),
            "max_depth_cm": round(max((s["estimated_depth_cm"] for s in scored_segments), default=0.0), 1),
            "verified_reports": sum(1 for r in reports if r["verdict"] == "VERIFIED"),
            "flagged_reports": sum(1 for r in reports if r["verdict"] in ("FLAGGED_FALSE", "DUPLICATE")),
            "active_pumps": sum(1 for r in resources if r["type"] == "pump" and r["status"] in ("deployed", "en_route")),
            "total_pumps": sum(1 for r in resources if r["type"] == "pump"),
            "sensors_online": sum(1 for sn in sensors_out if sn["effective_online"]),
            "total_sensors": len(sensors_out),
            "missing_or_stale_drains": missing_drain_count,
            "active_closures": len(closures),
            "confidence_breakdown": confidence_counts,
        },
        "segments": ranked_segments,
        "sensors": sensors_out,
        "reports": reports,
        "resources": resources,
        "alerts": alerts,
        "wards": sorted(wards.values(), key=lambda x: x["max_risk"], reverse=True),
        "pump_recommendations": pump_recs[:6],
        "elevation_profile": ANDHERI_ELEVATION_PROFILE,
    }


def _reverify_all_reports() -> None:
    """Re-run automated verification checks on seeded/stored reports against active weather."""
    reports = fetch_reports()
    scored = [
        engine.score_segment(
            seg,
            rain_1h_mm=state_cfg["rain_1h_mm"],
            rain_3h_mm=state_cfg["rain_3h_mm"],
            tide_m=state_cfg["tide_m"],
            drain_blockage_pct=state_cfg["drain_blockage_pct"],
            use_fallback=state_cfg["use_fallback"],
            disable_sensors=state_cfg["disable_sensors"],
        )
        for seg in SEGMENTS
    ]
    for r in reports:
        res = verify_report(
            lat=r["lat"],
            lon=r["lon"],
            reported_depth_cm=r["reported_depth_cm"],
            has_photo=r["has_photo"],
            source=r["source"],
            created_at_iso=r["created_at"],
            existing_reports=reports,
            scored_segments=scored,
            current_rain_mm=state_cfg["rain_1h_mm"],
            report_id=r["id"],
        )
        update_report_verification(r["id"], res["verdict"], res["trust_score"], res["checks"])


async def _broadcast_state() -> None:
    if not ws_clients:
        return
    payload = json.dumps({"type": "state_update", "data": _build_snapshot()})
    dead = []
    for ws in list(ws_clients):
        try:
            await ws.send_text(payload)
        except Exception:
            dead.append(ws)
    for ws in dead:
        ws_clients.discard(ws)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global engine, replay_cache
    init_db()
    engine = FloodRiskEngine()
    replay_cache = engine.run_replay_2026_06_24()
    _reverify_all_reports()
    yield


app = FastAPI(
    title="JalDrishti API",
    description="Hyperlocal Flood Prediction, Waterlogging Detection & Disaster Response Intelligence API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- Request schemas ---
class ScenarioUpdate(BaseModel):
    scenario_id: Optional[str] = None
    rain_1h_mm: Optional[float] = Field(default=None, ge=0, le=180)
    rain_3h_mm: Optional[float] = Field(default=None, ge=0, le=400)
    tide_m: Optional[float] = Field(default=None, ge=0.5, le=5.5)
    drain_blockage_pct: Optional[float] = Field(default=None, ge=0, le=90)
    use_fallback: Optional[bool] = None
    disable_sensors: Optional[bool] = None
    active_zone: Optional[str] = None


class ReportCreate(BaseModel):
    lat: float
    lon: float
    reported_depth_cm: float = Field(ge=0, le=250)
    description: str = Field(min_length=3, max_length=400)
    has_photo: bool = False
    reporter: str = Field(default="Citizen Reporter", max_length=60)
    source: str = Field(default="citizen_app")


class ReportOverride(BaseModel):
    verdict: str


class ResourceAssign(BaseModel):
    segment_id: Optional[str] = None
    status: str = "deployed"


class ClosureUpdate(BaseModel):
    closed: bool
    reason: str = "Flood safety closure by Ward Control"


class AlertCreate(BaseModel):
    ward: str
    segment_id: str
    segment_name: str
    severity: str
    channel: str
    message: str
    action_required: str


# --- Endpoints ---
@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "JalDrishti Hyperlocal Flood Engine",
        "model": engine.training_metrics["model_type"],
        "segments_loaded": len(SEGMENTS),
        "sensors_loaded": len(SENSORS),
        "active_engine": "rule_fallback" if state_cfg["use_fallback"] else "gbdt_ml",
    }


@app.get("/api/state")
def get_state() -> Dict[str, Any]:
    return _build_snapshot()


@app.post("/api/scenario")
async def update_scenario(body: ScenarioUpdate) -> Dict[str, Any]:
    if body.scenario_id and body.scenario_id in SCENARIO_PRESETS:
        p = SCENARIO_PRESETS[body.scenario_id]
        state_cfg["scenario_id"] = p["id"]
        state_cfg["rain_1h_mm"] = p["rain_1h_mm"]
        state_cfg["rain_3h_mm"] = p["rain_3h_mm"]
        state_cfg["tide_m"] = p["tide_m"]
        state_cfg["drain_blockage_pct"] = p["drain_blockage_pct"]
        state_cfg["weather_source"] = f"Scenario: {p['label']}"
    else:
        if body.rain_1h_mm is not None:
            state_cfg["rain_1h_mm"] = round(body.rain_1h_mm, 1)
            if body.rain_3h_mm is None:
                state_cfg["rain_3h_mm"] = round(body.rain_1h_mm * 2.25, 1)
            state_cfg["scenario_id"] = "custom"
            state_cfg["weather_source"] = "Custom Simulation Sliders"
        if body.rain_3h_mm is not None:
            state_cfg["rain_3h_mm"] = round(body.rain_3h_mm, 1)
        if body.tide_m is not None:
            state_cfg["tide_m"] = round(body.tide_m, 2)
            state_cfg["scenario_id"] = "custom"
        if body.drain_blockage_pct is not None:
            state_cfg["drain_blockage_pct"] = round(body.drain_blockage_pct, 1)
            state_cfg["scenario_id"] = "custom"

    if body.use_fallback is not None:
        state_cfg["use_fallback"] = body.use_fallback
    if body.disable_sensors is not None:
        state_cfg["disable_sensors"] = body.disable_sensors
    if body.active_zone and body.active_zone in ZONES:
        state_cfg["active_zone"] = body.active_zone

    await _broadcast_state()
    return _build_snapshot()


@app.get("/api/weather/live")
async def fetch_live_weather() -> Dict[str, Any]:
    """Pull real current Mumbai rainfall from Open-Meteo (free, no key) with graceful fallback."""
    url = (
        "https://api.open-meteo.com/v1/forecast"
        "?latitude=19.1197&longitude=72.8468"
        "&current=precipitation,rain,relative_humidity_2m,surface_pressure,wind_speed_10m,weather_code"
        "&hourly=precipitation&forecast_days=1&timezone=Asia/Kolkata"
    )
    try:
        resp = requests.get(url, timeout=4.5)
        resp.raise_for_status()
        data = resp.json()
        cur = data.get("current", {})
        rain_now = float(cur.get("precipitation", cur.get("rain", 0.0)) or 0.0)
        hourly_prec = data.get("hourly", {}).get("precipitation", [])[:3]
        rain_3h = round(sum(float(v or 0.0) for v in hourly_prec), 1)
        return {
            "source": "Open-Meteo Live API (Andheri 19.12°N, 72.85°E)",
            "live": True,
            "rain_1h_mm": round(rain_now, 1),
            "rain_3h_mm": max(round(rain_now, 1), rain_3h),
            "humidity_pct": cur.get("relative_humidity_2m"),
            "wind_kmh": cur.get("wind_speed_10m"),
            "pressure_hpa": cur.get("surface_pressure"),
            "observed_at": cur.get("time"),
        }
    except Exception as exc:
        return {
            "source": "Offline fallback (Open-Meteo unreachable)",
            "live": False,
            "error": str(exc),
            "rain_1h_mm": state_cfg["rain_1h_mm"],
            "rain_3h_mm": state_cfg["rain_3h_mm"],
        }


@app.get("/api/replay")
def get_replay() -> Dict[str, Any]:
    return replay_cache


@app.post("/api/reports")
async def create_report(body: ReportCreate) -> Dict[str, Any]:
    reports = fetch_reports()
    scored = [
        engine.score_segment(
            seg,
            rain_1h_mm=state_cfg["rain_1h_mm"],
            rain_3h_mm=state_cfg["rain_3h_mm"],
            tide_m=state_cfg["tide_m"],
            drain_blockage_pct=state_cfg["drain_blockage_pct"],
            use_fallback=state_cfg["use_fallback"],
            disable_sensors=state_cfg["disable_sensors"],
        )
        for seg in SEGMENTS
    ]
    created_at = datetime.now(timezone.utc).isoformat()
    ver = verify_report(
        lat=body.lat,
        lon=body.lon,
        reported_depth_cm=body.reported_depth_cm,
        has_photo=body.has_photo,
        source=body.source,
        created_at_iso=created_at,
        existing_reports=reports,
        scored_segments=scored,
        current_rain_mm=state_cfg["rain_1h_mm"],
    )
    report_id = f"RPT-{uuid.uuid4().hex[:4].upper()}"
    record = {
        "id": report_id,
        "segment_id": ver["segment_id"],
        "segment_name": ver["segment_name"],
        "zone": ver["zone"],
        "lat": round(body.lat, 5),
        "lon": round(body.lon, 5),
        "reported_depth_cm": body.reported_depth_cm,
        "description": body.description.strip(),
        "has_photo": body.has_photo,
        "reporter": body.reporter.strip() or "Citizen",
        "source": body.source,
        "created_at": created_at,
        "verdict": ver["verdict"],
        "trust_score": ver["trust_score"],
        "checks": ver["checks"],
        "status": "active",
    }
    insert_report(record)
    await _broadcast_state()
    return {"report": record, "state": _build_snapshot()}


@app.patch("/api/reports/{report_id}")
async def patch_report(report_id: str, body: ReportOverride) -> Dict[str, Any]:
    allowed = {"VERIFIED", "PROBABLE", "NEEDS_CHECK", "DUPLICATE", "FLAGGED_FALSE"}
    if body.verdict not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid verdict. Must be one of {sorted(allowed)}")
    updated = override_report_status(report_id, body.verdict)
    if not updated:
        raise HTTPException(status_code=404, detail="Report not found")
    await _broadcast_state()
    return {"report": updated, "state": _build_snapshot()}


@app.get("/api/routes")
def get_routes(
    preset_id: str = Query(default="andheri_east_cooper"),
    mode: str = Query(default="commuter"),
) -> Dict[str, Any]:
    preset = next((p for p in ROUTE_PRESETS if p["id"] == preset_id), ROUTE_PRESETS[0])
    snapshot = _build_snapshot()
    result = compute_routes(
        scored_segments=snapshot["segments"],
        zone=preset["zone"],
        origin=preset["origin"],
        destination=preset["destination"],
        mode=mode if mode in ("commuter", "ambulance") else "commuter",
    )
    return {"preset": preset, **result}


@app.post("/api/resources/{resource_id}/assign")
async def assign_resource_endpoint(resource_id: str, body: ResourceAssign) -> Dict[str, Any]:
    if body.status not in ("standby", "en_route", "deployed"):
        raise HTTPException(status_code=400, detail="Invalid status")
    updated = assign_resource(resource_id, body.segment_id if body.status != "standby" else None, body.status)
    if not updated:
        raise HTTPException(status_code=404, detail="Resource not found")

    # Auto-create alert log when deploying a pump or barricade
    if body.status in ("deployed", "en_route") and body.segment_id:
        seg = next((s for s in SEGMENTS if s["id"] == body.segment_id), None)
        if seg:
            insert_alert({
                "id": f"ALT-{uuid.uuid4().hex[:4].upper()}",
                "ward": seg["ward"],
                "segment_id": seg["id"],
                "segment_name": seg["name"],
                "severity": "HIGH",
                "channel": "Field Ops Dispatch",
                "message": f"{updated['name']} dispatched ({body.status.replace('_', ' ')}) to {seg['name']}.",
                "action_required": f"Confirm site positioning & update pump discharge telemetry.",
                "created_at": datetime.now(timezone.utc).isoformat(),
                "status": "active",
            })

    await _broadcast_state()
    return {"resource": updated, "state": _build_snapshot()}


@app.post("/api/segments/{segment_id}/closure")
async def toggle_closure(segment_id: str, body: ClosureUpdate) -> Dict[str, Any]:
    seg = next((s for s in SEGMENTS if s["id"] == segment_id), None)
    if not seg:
        raise HTTPException(status_code=404, detail="Segment not found")
    set_closure(segment_id, body.closed, body.reason)
    if body.closed:
        insert_alert({
            "id": f"ALT-{uuid.uuid4().hex[:4].upper()}",
            "ward": seg["ward"],
            "segment_id": seg["id"],
            "segment_name": seg["name"],
            "severity": "CRITICAL",
            "channel": "Commuter App + Traffic Police + SMS",
            "message": f"ROAD CLOSED: {seg['name']} closed due to waterlogging risk. Use elevated detour.",
            "action_required": "Maintain barricade until water depth drops below 10 cm.",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "status": "active",
        })
    await _broadcast_state()
    return _build_snapshot()


@app.post("/api/alerts")
async def create_alert(body: AlertCreate) -> Dict[str, Any]:
    alert = {
        "id": f"ALT-{uuid.uuid4().hex[:4].upper()}",
        "ward": body.ward,
        "segment_id": body.segment_id,
        "segment_name": body.segment_name,
        "severity": body.severity,
        "channel": body.channel,
        "message": body.message.strip(),
        "action_required": body.action_required.strip(),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "status": "active",
    }
    insert_alert(alert)
    await _broadcast_state()
    return {"alert": alert, "state": _build_snapshot()}


@app.get("/api/model")
def get_model_info() -> Dict[str, Any]:
    drain_audit = {"verified": 0, "stale": 0, "missing": 0}
    underpasses = 0
    for s in SEGMENTS:
        drain_audit[s["drain_data_status"]] = drain_audit.get(s["drain_data_status"], 0) + 1
        if s["is_underpass"]:
            underpasses += 1

    importances = [
        {"feature": k, "label": FEATURE_LABELS[k], "importance_pct": v}
        for k, v in sorted(engine.feature_importances.items(), key=lambda x: x[1], reverse=True)
    ]

    return {
        "metrics": engine.training_metrics,
        "feature_importances": importances,
        "drain_audit": drain_audit,
        "underpass_count": underpasses,
        "dem_source": "NASA SRTM 30 m via Open Topo Data (local survey offset on recessed underpasses)",
        "risk_semantics": "Risk Index (0–100) ranks road segments by relative waterlogging severity; it is not a calibrated flood probability.",
        "elevation_profile": ANDHERI_ELEVATION_PROFILE,
        "production_architecture": {
            "ingest": ["IMD AWS/Radar rainfall", "NASA SRTM 30m / LiDAR DEM", "OpenStreetMap road segments", "MCGM/BMC SWD drain GIS", "Ultrasonic IoT gauges & citizen reports"],
            "storage": "SQLite (prototype) → PostgreSQL + PostGIS (SRID 4326 spatial indexing & segment routing)",
            "model": "scikit-learn HistGradientBoostingClassifier + Deterministic Rule-Based Fallback",
            "delivery": "FastAPI REST/WebSocket → React + TypeScript + Leaflet GIS + Recharts",
        },
        "nodes_count": len(NODES),
    }


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    ws_clients.add(ws)
    try:
        # Send immediate initial snapshot
        await ws.send_text(json.dumps({"type": "state_update", "data": _build_snapshot()}))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        ws_clients.discard(ws)
    except Exception:
        ws_clients.discard(ws)


# Serve built React app if present (single-command production mode)
DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST_DIR.exists():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="static")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
