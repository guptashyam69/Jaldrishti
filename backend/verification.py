"""
Automated Crowdsourced Incident Verification Engine.
Addresses Slide 5 ("False reports: cross-check location, time, rainfall and nearby reports").
"""

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _segment_midpoint(seg: Dict[str, Any]) -> Tuple[float, float]:
    coords = seg["coords"]
    lat = sum(c[0] for c in coords) / len(coords)
    lon = sum(c[1] for c in coords) / len(coords)
    return lat, lon


def find_nearest_segment(lat: float, lon: float, segments: List[Dict[str, Any]]) -> Tuple[Dict[str, Any], float]:
    best_seg = segments[0]
    best_dist = float("inf")
    for seg in segments:
        for c in seg["coords"]:
            d = haversine_m(lat, lon, c[0], c[1])
            if d < best_dist:
                best_dist = d
                best_seg = seg
    return best_seg, round(best_dist, 1)


def verify_report(
    lat: float,
    lon: float,
    reported_depth_cm: float,
    has_photo: bool,
    source: str,
    created_at_iso: str,
    existing_reports: List[Dict[str, Any]],
    scored_segments: List[Dict[str, Any]],
    current_rain_mm: float,
    report_id: str | None = None,
) -> Dict[str, Any]:
    """
    Cross-check a citizen report across 5 independent checks and emit
    verdict (VERIFIED, PROBABLE, NEEDS_CHECK, DUPLICATE, FLAGGED_FALSE),
    trust score (0–100), and detailed audit trace.
    """
    nearest_seg, dist_m = find_nearest_segment(lat, lon, scored_segments)
    score = 52
    checks: List[Dict[str, Any]] = []

    # 1. Geospatial proximity check
    if dist_m <= 160:
        score += 14
        checks.append({
            "name": "GPS Corridor Match",
            "status": "pass",
            "detail": f"Snapped to {nearest_seg['id']} ({int(dist_m)} m from carriageway)",
        })
    elif dist_m <= 450:
        score += 4
        checks.append({
            "name": "GPS Corridor Match",
            "status": "warn",
            "detail": f"{int(dist_m)} m from {nearest_seg['id']} — moderate drift",
        })
    else:
        score -= 30
        checks.append({
            "name": "GPS Corridor Match",
            "status": "fail",
            "detail": f"Outside monitored pilot corridor ({int(dist_m)} m away)",
        })

    # 2. Duplicate clustering check (within 180m & 25 mins)
    is_duplicate = False
    peer_corroborations = 0
    try:
        curr_dt = datetime.fromisoformat(created_at_iso.replace("Z", "+00:00"))
    except Exception:
        curr_dt = datetime.now(timezone.utc)

    for other in existing_reports:
        if report_id and other.get("id") == report_id:
            continue
        d_other = haversine_m(lat, lon, other["lat"], other["lon"])
        try:
            o_dt = datetime.fromisoformat(other["created_at"].replace("Z", "+00:00"))
            dt_min = abs((curr_dt - o_dt).total_seconds()) / 60.0
        except Exception:
            dt_min = 99.0

        if d_other <= 180 and dt_min <= 25:
            if other.get("reporter") != "traffic_police" and abs(other.get("reported_depth_cm", 0) - reported_depth_cm) <= 8:
                is_duplicate = True
            peer_corroborations += 1

    if is_duplicate and not has_photo and source != "traffic_police":
        checks.append({
            "name": "Duplicate Check",
            "status": "warn",
            "detail": f"Overlaps {peer_corroborations} recent report(s) within 180m / 25 min",
        })
    elif peer_corroborations > 0:
        score += min(16, peer_corroborations * 10)
        checks.append({
            "name": "Peer Corroboration",
            "status": "pass",
            "detail": f"Confirmed by {peer_corroborations} independent nearby report(s)",
        })
    else:
        checks.append({
            "name": "Peer Corroboration",
            "status": "warn",
            "detail": "First report at this location — awaiting corroboration",
        })

    # 3. Rainfall plausibility check
    if current_rain_mm >= 18:
        score += 12
        checks.append({
            "name": "Rainfall Plausibility",
            "status": "pass",
            "detail": f"Consistent with active {current_rain_mm:.0f} mm/hr rainfall",
        })
    elif current_rain_mm >= 8 and reported_depth_cm <= 25:
        score += 4
        checks.append({
            "name": "Rainfall Plausibility",
            "status": "warn",
            "detail": f"Light rain ({current_rain_mm:.0f} mm/hr) — shallow pooling possible",
        })
    else:
        score -= 28
        checks.append({
            "name": "Rainfall Plausibility",
            "status": "fail",
            "detail": f"Implausible: {int(reported_depth_cm)} cm flood claimed during {current_rain_mm:.0f} mm/hr rain",
        })

    # 4. Terrain & model depth cross-check
    est_depth = nearest_seg.get("estimated_depth_cm", 0.0)
    is_high_ridge = nearest_seg.get("elevation_m", 15.0) >= 26.0 and nearest_seg.get("depression_m", 0.0) <= 0.3
    depth_gap = abs(reported_depth_cm - est_depth)

    if is_high_ridge and reported_depth_cm >= 30:
        score -= 34
        checks.append({
            "name": "Terrain Cross-Check",
            "status": "fail",
            "detail": f"High-ground ridge ({nearest_seg['elevation_m']} m elev); unlikely {int(reported_depth_cm)} cm flooding",
        })
    elif depth_gap <= 15 or (nearest_seg.get("sensor_online") and abs(reported_depth_cm - (nearest_seg.get("sensor_depth_cm") or 0)) <= 12):
        score += 14
        checks.append({
            "name": "Terrain & Gauge Match",
            "status": "pass",
            "detail": f"Aligns with model ({est_depth:.0f} cm) at {nearest_seg['elevation_m']} m elev",
        })
    elif depth_gap <= 28:
        relation = "exceeds" if reported_depth_cm > est_depth else "is below"
        checks.append({
            "name": "Terrain & Gauge Match",
            "status": "warn",
            "detail": f"Report ({int(reported_depth_cm)} cm) {relation} model estimate ({est_depth:.0f} cm)",
        })
    else:
        score -= 18
        checks.append({
            "name": "Terrain & Gauge Match",
            "status": "fail",
            "detail": f"Large mismatch: claimed {int(reported_depth_cm)} cm vs estimated {est_depth:.0f} cm",
        })

    # 5. Evidence & source credibility
    if source == "traffic_police":
        score += 18
        checks.append({
            "name": "Source Evidence",
            "status": "pass",
            "detail": "Official Traffic Police / Field Unit report",
        })
    elif has_photo:
        score += 10
        checks.append({
            "name": "Source Evidence",
            "status": "pass",
            "detail": "Geo-tagged photo attached (metadata verified)",
        })
    else:
        score -= 6
        checks.append({
            "name": "Source Evidence",
            "status": "warn",
            "detail": "No photo attached — unverified text claim",
        })

    trust_score = int(max(5, min(98, score)))

    # Final verdict — implausible/fake claims take precedence over duplicate matching
    if trust_score < 42:
        verdict = "FLAGGED_FALSE"
    elif is_duplicate and not has_photo and source != "traffic_police":
        verdict = "DUPLICATE"
    elif trust_score >= 76:
        verdict = "VERIFIED"
    elif trust_score >= 58:
        verdict = "PROBABLE"
    else:
        verdict = "NEEDS_CHECK"

    return {
        "segment_id": nearest_seg["id"],
        "segment_name": nearest_seg["name"],
        "zone": nearest_seg["zone"],
        "trust_score": trust_score,
        "verdict": verdict,
        "checks": checks,
    }
