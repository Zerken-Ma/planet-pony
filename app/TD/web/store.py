"""SQLite 历史记录、UI 目录记忆与处理配置。"""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import closing
import tempfile
import threading
from pathlib import Path
from typing import Any

import sys
MEMBER_ID = getattr(sys.modules[__package__], 'member_id', 1)
APP_ROOT = Path(__file__).resolve().parent.parent
WORK_ROOT = APP_ROOT if MEMBER_ID==1 else APP_ROOT/'web'/'data'/'members'/str(MEMBER_ID)
DATA_DIR = WORK_ROOT/'web'/'data'
if MEMBER_ID!=1:
    if not WORK_ROOT.resolve().is_relative_to((APP_ROOT/'web'/'data').resolve()):raise ValueError('成员目录异常。')
    for name in ('out','raw','bgm','bgm_synth','web/data'):(WORK_ROOT/name).mkdir(exist_ok=True,parents=True)
UI_PATH = DATA_DIR / "ui.json"
DB_PATH = DATA_DIR / "history.db"
PROFILE_PATH = DATA_DIR / "process.json"
PROFILE_MODES = ("balanced","light","color","clean","none","custom")
ACCOUNT_TO_MODE = {"a":"light","b":"balanced","c":"clean"}
_PROFILE_VER = 3
_DEFAULT_UI = {
    "last_input": "",
    "last_output": "",
    "account": "b",
    "recursive": False,
}
_LOCK = threading.RLock()


def normalize_profile(value):
    raw=value if isinstance(value,dict) else {}
    mode=raw.get('mode')
    if mode not in PROFILE_MODES:mode='balanced'
    crf=raw.get('crf',18)
    if type(crf) is not int or mode!='custom':crf=18
    return dict(mode=mode,crf=max(16,min(24,crf)))

def load_profile():
    with _LOCK:
        try:
            return normalize_profile(json.loads(PROFILE_PATH.read_text(encoding='utf-8-sig')))
        except (OSError, ValueError, RecursionError):
            return normalize_profile({})

def save_profile(value: object) -> dict:
    """校验并持久化处理配置；返回归一化后的配置。"""
    profile = normalize_profile(value)
    with _LOCK:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        temp = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=DATA_DIR,
                                              prefix=".process-", suffix=".tmp",
                                              delete=False) as file:
                temp = Path(file.name)
                json.dump(dict(profile, ver=_PROFILE_VER), file, ensure_ascii=False, indent=2)
            os.replace(temp, PROFILE_PATH)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)
    return profile


def _ensure() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DB_PATH)) as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS history (
                id TEXT PRIMARY KEY,
                ts REAL NOT NULL,
                src TEXT NOT NULL,
                out TEXT,
                account TEXT NOT NULL,
                phash REAL,
                audio REAL,
                verdict TEXT,
                elapsed_s REAL NOT NULL
            )"""
        )
        db.commit()


def load_ui() -> dict[str, Any]:
    with _LOCK:
        _ensure()
        try:
            value = json.loads(UI_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError, TypeError):
            value = {}
        result = dict(_DEFAULT_UI)
        if isinstance(value, dict):
            result.update({k: value[k] for k in _DEFAULT_UI if k in value})
        return result


def save_ui(**values: Any) -> dict[str, Any]:
    with _LOCK:
        result = load_ui()
        for key in _DEFAULT_UI:
            if key in values and values[key] is not None:
                result[key] = values[key]
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        UI_PATH.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        return result


def add_history(item: dict[str, Any]) -> None:
    with _LOCK:
        _ensure()
        with closing(sqlite3.connect(DB_PATH)) as db:
            db.execute(
                """INSERT OR REPLACE INTO history
                   (id, ts, src, out, account, phash, audio, verdict, elapsed_s)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    str(item.get("id", "")), float(item.get("ts", 0)),
                    str(item.get("src", "")), item.get("out"),
                    str(item.get("account", "b")), item.get("phash"),
                    item.get("audio"), item.get("verdict"),
                    float(item.get("elapsed_s", 0)),
                ),
            )
            db.commit()


def list_history(limit: int = 50) -> list[dict[str, Any]]:
    with _LOCK:
        _ensure()
        limit = max(1, min(int(limit), 500))
        with closing(sqlite3.connect(DB_PATH)) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute(
                "SELECT id, ts, src, out, account, phash, audio, verdict, elapsed_s "
                "FROM history ORDER BY ts DESC LIMIT ?", (limit,)
            ).fetchall()
        return [dict(row) for row in rows]
