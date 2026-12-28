"""
Flood-Aware Safer Route Engine (Dijkstra shortest-path over the road graph).
Computes BOTH:
  - Direct shortest route (ignores flood risk — represents standard GPS app)
  - Safer flood-aware route (penalizes/blocks high-risk & flooded segments)
Supports Commuter vs Emergency Ambulance priority thresholds.
"""

import heapq
from typing import Any, Dict, List, Optional, Tuple

from data_seed import NODES


def _build_adj(scored_segments: List[Dict[str, Any]], zone: str) -> Dict[str, List[Tuple[str, Dict[str, Any]]]]:
    adj: Dict[str, List[Tuple[str, Dict[str, Any]]]] = {}
    for seg in scored_segments:
        if seg["zone"] != zone:
            continue
        u, v = seg["from_node"], seg["to_node"]
        adj.setdefault(u, []).append((v, seg))
        adj.setdefault(v, []).append((u, seg))
    return adj


def _dijkstra(
    adj: Dict[str, List[Tuple[str, Dict[str, Any]]]],
    origin: str,
    dest: str,
    flood_aware: bool,
    mode: str = "commuter",
) -> Optional[Dict[str, Any]]:
    heap: List[Tuple[float, str, List[str], List[Dict[str, Any]]]] = [(0.0, origin, [origin], [])]
    visited: Dict[str, float] = {}

    while heap:
        cost, u, node_path, seg_path = heapq.heappop(heap)
        if u in visited and visited[u] <= cost:
            continue
        visited[u] = cost
        if u == dest:
            total_dist_m = sum(s["length_m"] for s in seg_path)
            max_depth_cm = max((s["estimated_depth_cm"] for s in seg_path), default=0.0)
            avg_risk = round(sum(s["risk_index"] for s in seg_path) / max(1, len(seg_path)), 1)
            blocked_segs = [
                s["id"] for s in seg_path
                if s.get("is_closed") or s["severity"] == "CRITICAL" or s["estimated_depth_cm"] >= (20 if mode == "ambulance" else 28)
            ]
            # Base speed: ambulance 38 km/h (~633 m/min), commuter 26 km/h (~433 m/min); slowed by water depth
            speed_m_per_min = 600.0 if mode == "ambulance" else 420.0
            eta_min = 0.0
            for s in seg_path:
                depth_slowdown = 1.0 + min(2.8, s["estimated_depth_cm"] * 0.065)
                if s.get("is_closed"):
                    depth_slowdown = 4.0
                eta_min += (s["length_m"] / speed_m_per_min) * depth_slowdown

            # Stitch continuous polyline coordinates in traversal direction
            coords: List[List[float]] = []
            for idx, s in enumerate(seg_path):
                seg_coords = s["coords"]
                if node_path[idx] != s["from_node"]:
                    seg_coords = list(reversed(seg_coords))
                for pt in seg_coords:
                    if not coords or coords[-1] != pt:
                        coords.append(pt)

            return {
                "nodes": node_path,
                "segment_ids": [s["id"] for s in seg_path],
                "segment_names": [s["name"] for s in seg_path],
                "coords": coords,
                "distance_m": int(total_dist_m),
                "eta_min": round(eta_min, 1),
                "max_depth_cm": round(max_depth_cm, 1),
                "avg_risk_index": avg_risk,
                "hazardous_segments": blocked_segs,
            }

        for v, seg in adj.get(u, []):
            w = float(seg["length_m"])
            if flood_aware:
                depth = seg["estimated_depth_cm"]
                risk = seg["risk_index"]
                if seg.get("is_closed"):
                    w *= 28.0
                elif mode == "ambulance":
                    # Ambulances require stricter clearance & low stalling risk
                    if seg["severity"] == "CRITICAL" or depth >= 22:
                        w *= 22.0
                    elif seg["severity"] == "HIGH" or depth >= 14:
                        w *= 9.0
                    elif seg["severity"] == "MODERATE":
                        w *= 2.4
                else:
                    if seg["severity"] == "CRITICAL" or depth >= 28:
                        w *= 16.0
                    elif seg["severity"] == "HIGH" or depth >= 18:
                        w *= 6.0
                    elif seg["severity"] == "MODERATE":
                        w *= 1.8
                # Prefer elevated bridges/flyovers slightly during heavy risk
                if risk < 25 and seg.get("road_type") == "flyover":
                    w *= 0.85
            if v not in visited or cost + w < visited[v]:
                heapq.heappush(heap, (cost + w, v, node_path + [v], seg_path + [seg]))
    return None


def compute_routes(
    scored_segments: List[Dict[str, Any]],
    zone: str,
    origin: str,
    destination: str,
    mode: str = "commuter",
) -> Dict[str, Any]:
    adj = _build_adj(scored_segments, zone)
    direct = _dijkstra(adj, origin, destination, flood_aware=False, mode=mode)
    safer = _dijkstra(adj, origin, destination, flood_aware=True, mode=mode)

    if not direct or not safer:
        return {"error": "No connected path found for selected corridor."}

    detour_triggered = safer["segment_ids"] != direct["segment_ids"]
    depth_avoided = round(max(0.0, direct["max_depth_cm"] - safer["max_depth_cm"]), 1)
    dist_delta_m = safer["distance_m"] - direct["distance_m"]
    eta_delta_min = round(safer["eta_min"] - direct["eta_min"], 1)

    if detour_triggered:
        summary = (
            f"Rerouted around {len(direct['hazardous_segments']) or 1} flooded stretch(es) — "
            f"avoids {depth_avoided:.0f} cm max depth for "
            f"{'+' if dist_delta_m >= 0 else ''}{dist_delta_m} m ({'+' if eta_delta_min >= 0 else ''}{eta_delta_min} min)."
        )
    else:
        summary = "Direct corridor currently clear enough — no detour required."

    return {
        "zone": zone,
        "mode": mode,
        "origin": {"id": origin, **NODES.get(origin, {})},
        "destination": {"id": destination, **NODES.get(destination, {})},
        "detour_triggered": detour_triggered,
        "depth_avoided_cm": depth_avoided,
        "distance_delta_m": dist_delta_m,
        "eta_delta_min": eta_delta_min,
        "summary": summary,
        "direct_route": direct,
        "safer_route": safer,
    }
