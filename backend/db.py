"""
SQLite persistence layer for JalDrishti.
Designed to cleanly map to PostGIS geometry/table definitions in production.
"""

import json
import sqlite3
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

from data_seed import INITIAL_REPORTS, INITIAL_RESOURCES

DB_PATH = Path(__file__).parent / "jaldrishti.db"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = _connect()
    cur = conn.cursor()

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS reports (
            id TEXT PRIMARY KEY,
            segment_id TEXT,
            segment_name TEXT,
            zone TEXT,
            lat REAL,
            lon REAL,
            reported_depth_cm REAL,
            description TEXT,
            has_photo INTEGER,
            reporter TEXT,
            source TEXT,
            created_at TEXT,
            verdict TEXT,
            trust_score INTEGER,
            checks_json TEXT,
            status TEXT DEFAULT 'active'
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS resources (
            id TEXT PRIMARY KEY,
            name TEXT,
            type TEXT,
            capacity TEXT,
            ward TEXT,
            zone TEXT,
            lat REAL,
            lon REAL,
            status TEXT,
            assigned_segment TEXT,
            eta_min INTEGER,
            updated_at TEXT
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS alerts (
            id TEXT PRIMARY KEY,
            ward TEXT,
            segment_id TEXT,
            segment_name TEXT,
            severity TEXT,
            channel TEXT,
            message TEXT,
            action_required TEXT,
            created_at TEXT,
            status TEXT
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS closures (
            segment_id TEXT PRIMARY KEY,
            reason TEXT,
            closed_by TEXT,
            closed_at TEXT
        )
        """
    )

    # Seed resources if empty
    if cur.execute("SELECT COUNT(*) FROM resources").fetchone()[0] == 0:
        now = datetime.now(timezone.utc).isoformat()
        for r in INITIAL_RESOURCES:
            cur.execute(
                """
                INSERT INTO resources (id, name, type, capacity, ward, zone, lat, lon, status, assigned_segment, eta_min, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    r["id"], r["name"], r["type"], r["capacity"], r["ward"], r["zone"],
                    r["lat"], r["lon"], r["status"], r["assigned_segment"], r["eta_min"], now,
                ),
            )

    # Seed initial citizen reports if empty
    if cur.execute("SELECT COUNT(*) FROM reports").fetchone()[0] == 0:
        base_time = datetime.now(timezone.utc)
        for rep in INITIAL_REPORTS:
            created = (base_time + timedelta(minutes=rep["timestamp_offset_min"])).isoformat()
            cur.execute(
                """
                INSERT INTO reports (id, segment_id, segment_name, zone, lat, lon, reported_depth_cm, description, has_photo, reporter, source, created_at, verdict, trust_score, checks_json, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rep["id"], rep["segment_id"], rep["segment_name"], rep["zone"],
                    rep["lat"], rep["lon"], rep["reported_depth_cm"], rep["description"],
                    1 if rep["has_photo"] else 0, rep["reporter"], rep["source"],
                    created, "NEEDS_CHECK", 50, "[]", "active",
                ),
            )

    # Seed initial alert if empty
    if cur.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == 0:
        now = datetime.now(timezone.utc).isoformat()
        cur.execute(
            """
            INSERT INTO alerts (id, ward, segment_id, segment_name, severity, channel, message, action_required, created_at, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "ALT-9001",
                "K/W",
                "AND-01",
                "Andheri Subway Underpass (West–Center)",
                "HIGH",
                "Ward Control + SMS + Commuter App",
                "Elevated waterlogging risk at Andheri Subway. Local terrain dip and active inflow detected. Avoid underpass; use Gokhale Bridge.",
                "Ready Pump KW-01 & confirm traffic barricade at SV Road mouth.",
                now,
                "active",
            ),
        )

    conn.commit()
    conn.close()


def fetch_reports() -> List[Dict[str, Any]]:
    conn = _connect()
    rows = conn.execute("SELECT * FROM reports ORDER BY created_at DESC").fetchall()
    conn.close()
    result = []
    for row in rows:
        item = dict(row)
        item["has_photo"] = bool(item["has_photo"])
        item["checks"] = json.loads(item["checks_json"] or "[]")
        item.pop("checks_json", None)
        result.append(item)
    return result


def insert_report(report: Dict[str, Any]) -> None:
    conn = _connect()
    conn.execute(
        """
        INSERT INTO reports (id, segment_id, segment_name, zone, lat, lon, reported_depth_cm, description, has_photo, reporter, source, created_at, verdict, trust_score, checks_json, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            report["id"], report["segment_id"], report["segment_name"], report["zone"],
            report["lat"], report["lon"], report["reported_depth_cm"], report["description"],
            1 if report["has_photo"] else 0, report["reporter"], report["source"],
            report["created_at"], report["verdict"], report["trust_score"],
            json.dumps(report["checks"]), report.get("status", "active"),
        ),
    )
    conn.commit()
    conn.close()


def update_report_verification(report_id: str, verdict: str, trust_score: int, checks: List[Dict[str, Any]]) -> None:
    conn = _connect()
    conn.execute(
        "UPDATE reports SET verdict = ?, trust_score = ?, checks_json = ? WHERE id = ?",
        (verdict, trust_score, json.dumps(checks), report_id),
    )
    conn.commit()
    conn.close()


def override_report_status(report_id: str, verdict: str) -> Optional[Dict[str, Any]]:
    conn = _connect()
    conn.execute("UPDATE reports SET verdict = ? WHERE id = ?", (verdict, report_id))
    conn.commit()
    row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    conn.close()
    if not row:
        return None
    item = dict(row)
    item["has_photo"] = bool(item["has_photo"])
    item["checks"] = json.loads(item["checks_json"] or "[]")
    item.pop("checks_json", None)
    return item


def fetch_resources() -> List[Dict[str, Any]]:
    conn = _connect()
    rows = conn.execute("SELECT * FROM resources ORDER BY id ASC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def assign_resource(resource_id: str, segment_id: Optional[str], status: str) -> Optional[Dict[str, Any]]:
    conn = _connect()
    now = datetime.now(timezone.utc).isoformat()
    eta = 0 if status == "deployed" else (8 if status == "en_route" else 6)
    conn.execute(
        "UPDATE resources SET assigned_segment = ?, status = ?, eta_min = ?, updated_at = ? WHERE id = ?",
        (segment_id, status, eta, now, resource_id),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM resources WHERE id = ?", (resource_id,)).fetchone()
    conn.close()
    return dict(row) if row else None


def fetch_alerts() -> List[Dict[str, Any]]:
    conn = _connect()
    rows = conn.execute("SELECT * FROM alerts ORDER BY created_at DESC LIMIT 50").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def insert_alert(alert: Dict[str, Any]) -> None:
    conn = _connect()
    conn.execute(
        """
        INSERT INTO alerts (id, ward, segment_id, segment_name, severity, channel, message, action_required, created_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            alert["id"], alert["ward"], alert["segment_id"], alert["segment_name"],
            alert["severity"], alert["channel"], alert["message"], alert["action_required"],
            alert["created_at"], alert["status"],
        ),
    )
    conn.commit()
    conn.close()


def fetch_closures() -> Dict[str, Dict[str, Any]]:
    conn = _connect()
    rows = conn.execute("SELECT * FROM closures").fetchall()
    conn.close()
    return {row["segment_id"]: dict(row) for row in rows}


def set_closure(segment_id: str, closed: bool, reason: str = "Manual authority closure", closed_by: str = "Control Room") -> None:
    conn = _connect()
    if closed:
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            """
            INSERT OR REPLACE INTO closures (segment_id, reason, closed_by, closed_at)
            VALUES (?, ?, ?, ?)
            """,
            (segment_id, reason, closed_by, now),
        )
    else:
        conn.execute("DELETE FROM closures WHERE segment_id = ?", (segment_id,))
    conn.commit()
    conn.close()
