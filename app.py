"""Local-first editorial workspace. Run with python app.py."""

import csv
import io
import json
import os
import secrets
import shutil
import sqlite3
import time
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

from flask import Flask, abort, g, jsonify, render_template, request, send_file
from werkzeug.exceptions import HTTPException

from media import inspect_media, optimize

FIELDS = (
    "title",
    "topic",
    "platform",
    "account",
    "region",
    "owner",
    "stage",
    "scheduled",
    "caption",
    "experiment",
    "variant",
    "asset",
    "views",
    "interactions",
    "followers",
)
STAGES = ("idea", "making", "ready", "scheduled", "published")
LIMITS = (120, 50, 32, 60, 40, 40, 16, 16, 4000, 64, 1, 32)


def validate(data):
    if not isinstance(data, dict):
        raise ValueError("需要一条完整的内容记录")
    item = {}
    for key, limit in zip(FIELDS, LIMITS):
        val = data.get(key, "")
        if not isinstance(val, str) or len(val.strip()) > limit or "\x00" in val:
            raise ValueError(f"{key} 格式错误或超过 {limit} 个字符")
        item[key] = val.strip()
    if not item["title"] or item["stage"] not in STAGES:
        raise ValueError("请填写标题并选择阶段")
    if item["experiment"] and item["variant"] not in ("A", "B"):
        raise ValueError("请选择实验组 A 或 B")
    if not item["experiment"] and item["variant"]:
        raise ValueError("请填写实验名称，或取消分组")
    if item["scheduled"]:
        try:
            stamp = datetime.strptime(item["scheduled"], "%Y-%m-%dT%H:%M")
        except ValueError:
            raise ValueError("请填写有效的日期与时间") from None
        item["scheduled"] = stamp.isoformat(timespec="minutes")
    if item["stage"] in ("scheduled", "published"):
        if not all(item[k] for k in ("scheduled", "platform", "account")):
            raise ValueError("排期或已发布内容需要平台、账号和时间")
    for key in FIELDS[-3:]:
        raw = str(data.get(key, 0))
        if not raw.isascii() or not raw.isdigit() or len(raw) > 12:
            raise ValueError("数据须为 0 至 12 位的非负整数")
        item[key] = int(raw)
    return item


def sample():
    topics = [
        "街角咖啡馆",
        "海边的一日",
        "旧城散步",
        "雨天书店",
        "日落前的车站",
        "周末市集",
    ]
    now = datetime.now().replace(hour=18, minute=30)
    for i in range(18):
        status = "published" if i < 12 else STAGES[(i - 12) % 4]
        variant = "AB"[i % 2]
        yield validate(
            dict(
                title=topics[i // 2 % 6]
                + " · "
                + ("人物开场" if i % 2 else "环境开场"),
                topic=["城市漫游", "慢生活", "旅行手记"][i // 2 % 3],
                platform="YouTube" if i < 12 or i % 2 else "Instagram",
                owner="创作组",
                account="城市手记",
                region="东亚",
                stage=status,
                experiment="前 3 秒开场" if i < 12 else "",
                variant=variant if i < 12 else "",
                caption="同一个街角，换一个视角。你会先注意到什么？",
                scheduled=(now + timedelta(days=i - 12)).isoformat(timespec="minutes"),
                views=(4200 + (i * 2171) % 8400) if i < 12 else 0,
                interactions=(260 + (i * 47) % 250 + 220 * (i % 2)) if i < 12 else 0,
                followers=24 + (i * 9) % 27 if i < 12 else 0,
            )
        )


def create_app(directory=None):
    app = Flask(__name__)
    app.config.update(
        MAX_CONTENT_LENGTH=512 * 1024 * 1024,
        MAX_FORM_MEMORY_SIZE=1024 * 1024,
        TRUSTED_HOSTS=["127.0.0.1", "localhost"],
    )
    root = Path(
        directory or os.getenv("PLANET_PONY_HOME") or Path.home() / ".planet-pony"
    ).resolve()
    root.mkdir(parents=True, exist_ok=True)
    library = root / "library"
    library.mkdir(exist_ok=True)
    database = root / "studio.db"
    token = secrets.token_urlsafe(32)
    model = os.getenv("PLANET_PONY_MODEL", "").strip()

    def db():
        if "db" not in g:
            g.db = sqlite3.connect(database, timeout=10)
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys=ON")
        return g.db

    @app.teardown_appcontext
    def close(_):
        if "db" in g:
            g.db.close()

    with app.app_context():
        db().executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,
          ext TEXT NOT NULL, bytes INTEGER, created INTEGER, source TEXT);
        CREATE TABLE IF NOT EXISTS posts (
          id TEXT PRIMARY KEY, rev INTEGER NOT NULL, modified INTEGER NOT NULL,
          body TEXT NOT NULL, asset TEXT REFERENCES assets(id), demo INTEGER DEFAULT 0);
        """)

    @app.before_request
    def guard():
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get("X-Planet-Pony") != token:
                abort(403)
        if (
            request.headers.get("Sec-Fetch-Site") == "cross-site"
            and request.path != "/"
        ):
            abort(403)

    @app.after_request
    def headers(response):
        response.headers.update(
            {
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
            }
        )
        return response

    @app.errorhandler(Exception)
    def error(exc):
        if isinstance(exc, HTTPException):
            msgs = {
                403: "会话已刷新，请重新打开页面",
                404: "找不到记录",
                409: "记录已变更，请刷新后重新编辑",
                413: "单次上传不能超过 512 MB",
                415: "不支持此数据格式",
            }
            return jsonify(error=msgs.get(exc.code, "请求格式不正确")), exc.code
        if isinstance(exc, ValueError):
            return jsonify(error=str(exc)), 400
        app.logger.exception("Request failed")
        return jsonify(error="操作未完成，请检查磁盘空间与服务日志"), 500

    @app.get("/")
    def index():
        return render_template("index.html", token=token)

    def posts():
        return [
            dict(json.loads(r["body"]), id=r["id"], rev=r["rev"], demo=bool(r["demo"]))
            for r in db().execute("SELECT * FROM posts ORDER BY modified DESC")
        ]

    @app.get("/api/state")
    def state():
        assets = [
            dict(row)
            for row in db().execute("SELECT * FROM assets ORDER BY created DESC")
        ]
        return jsonify(
            posts=posts(),
            assets=assets,
            model=model,
            media=bool(shutil.which("ffmpeg") and shutil.which("ffprobe")),
        )

    def save(item, key=None, rev=None, demo=False):
        asset = item["asset"] or None
        if (
            asset
            and not db()
            .execute("SELECT id FROM assets WHERE id=?", (asset,))
            .fetchone()
        ):
            raise ValueError("素材不存在，请重新选择")
        body = json.dumps(item, ensure_ascii=False)
        if key:
            if type(rev) is not int:
                raise ValueError("缺少版本号")
            changed = db().execute(
                """UPDATE posts SET body=?, asset=?, rev=rev+1, modified=?
                                    WHERE id=? AND rev=?""",
                (body, asset, time.time_ns(), key, rev),
            )
            if not changed.rowcount:
                abort(409)
        else:
            key = uuid4().hex
            db().execute(
                "INSERT INTO posts VALUES(?,1,?,?,?,?)",
                (key, time.time_ns(), body, asset, int(demo)),
            )
        return key

    @app.post("/api/posts")
    def insert():
        with db():
            key = save(validate(request.json))
        return jsonify(id=key), 201

    @app.route("/api/posts/<key>", methods=["PUT", "DELETE"])
    def edit(key):
        data = request.json
        if not isinstance(data, dict) or type(data.get("rev")) is not int:
            raise ValueError("缺少版本号")
        with db():
            if request.method == "DELETE":
                if (
                    not db()
                    .execute(
                        "DELETE FROM posts WHERE id=? AND rev=?", (key, data["rev"])
                    )
                    .rowcount
                ):
                    abort(409)
            else:
                save(validate(data), key, data["rev"])
        return jsonify(ok=True)

    @app.post("/api/sample")
    def load_sample():
        with db():
            db().execute("BEGIN IMMEDIATE")
            if db().execute("SELECT 1 FROM posts LIMIT 1").fetchone():
                raise ValueError("示例仅可载入空白工作区")
            for row in sample():
                save(row, demo=True)
        return jsonify(ok=True)

    @app.delete("/api/sample")
    def remove_sample():
        with db():
            db().execute("DELETE FROM posts WHERE demo=1")
        return jsonify(ok=True)

    @app.get("/api/export")
    def export():
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(FIELDS)
        for row in posts():
            writer.writerow(
                [
                    (
                        "'" + str(row[k])
                        if str(row[k]).lstrip().startswith(("=", "+", "-", "@", "'"))
                        else row[k]
                    )
                    for k in FIELDS
                ]
            )
        return send_file(
            io.BytesIO(stream.getvalue().encode("utf-8-sig")),
            mimetype="text/csv",
            as_attachment=True,
            download_name="planet-pony.csv",
        )

    @app.post("/api/import")
    def ingest():
        file = request.files.get("file")
        if not file:
            raise ValueError("请选择 CSV")
        raw = file.stream.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("CSV 不能超过 2 MB")
        try:
            reader = csv.DictReader(
                io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True
            )
            if (
                not reader.fieldnames
                or set(reader.fieldnames) != set(FIELDS)
                or len(reader.fieldnames) != len(FIELDS)
            ):
                raise ValueError("表头不匹配，请先导出 CSV 作为模板")
            items = []
            for i, row in enumerate(reader, 2):
                if i > 2001 or None in row or None in row.values():
                    raise ValueError(f"第 {i} 行列数不正确或超过 2000 条限制")
                try:
                    items.append(
                        validate({k: v.removeprefix("'") for k, v in row.items()})
                    )
                except ValueError as exc:
                    raise ValueError(f"第 {i} 行，{exc}") from exc
        except (UnicodeError, csv.Error):
            raise ValueError("请使用 UTF-8 编码的标准 CSV") from None
        with db():
            db().execute("BEGIN IMMEDIATE")

            def identity(item):
                return tuple(
                    item[k] for k in ("platform", "account", "title", "scheduled")
                )

            seen = {identity(item) for item in posts()}
            count = 0
            for item in items:
                if identity(item) not in seen:
                    save(item)
                    count += 1
                    seen.add(identity(item))
        return jsonify(count=count, skipped=len(items) - count)

    def find_asset(key):
        row = db().execute("SELECT * FROM assets WHERE id=?", (key,)).fetchone()
        if not row:
            abort(404)
        return row, library / (row["id"] + row["ext"])

    def store_file(path, name, kind, source=None):
        key = path.stem
        try:
            with db():
                db().execute(
                    "INSERT INTO assets VALUES(?,?,?,?,?,?,?)",
                    (
                        key,
                        name,
                        kind,
                        path.suffix,
                        path.stat().st_size,
                        time.time_ns(),
                        source,
                    ),
                )
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return jsonify(id=key), 201

    @app.post("/api/assets")
    def upload():
        file = request.files.get("file")
        if not file or request.form.get("rights") != "yes":
            raise ValueError("仅可导入原创或已获授权的素材")
        name = Path(file.filename.replace("\\", "/")).name
        ext = Path(name).suffix.lower()
        if (
            ext not in (".mp4", ".mov", ".webm", ".jpg", ".jpeg", ".png", ".webp")
            or len(name) > 150
            or not name.isprintable()
        ):
            raise ValueError("支持 MP4、MOV、WebM、JPEG、PNG、WebP，文件名最多 150 字")
        dst = library / (uuid4().hex + ext)
        try:
            file.save(dst)
            kind = inspect_media(dst)
            return store_file(dst, name, kind)
        except Exception:
            dst.unlink(missing_ok=True)
            raise

    @app.route("/api/assets/<key>", methods=["GET", "DELETE"])
    def asset(key):
        row, path = find_asset(key)
        if request.method == "DELETE":
            try:
                with db():
                    db().execute("DELETE FROM assets WHERE id=?", (key,))
            except sqlite3.IntegrityError:
                raise ValueError("素材仍有关联内容，请先解除关联") from None
            path.unlink(missing_ok=True)
            return jsonify(ok=True)
        if not path.is_file():
            abort(404)
        return send_file(
            path,
            download_name=row["name"],
            as_attachment="download" in request.args,
            conditional=True,
        )

    @app.post("/api/assets/<key>/optimize")
    def enhance(key):
        row, path = find_asset(key)
        data = request.json
        if (
            not isinstance(data, dict)
            or data.get("rights") is not True
            or row["kind"] != "video"
        ):
            raise ValueError("请先确认视频使用授权")
        output = library / (uuid4().hex + ".mp4")
        try:
            optimize(path, output, data.get("preset"))
            return store_file(
                output, Path(row["name"]).stem[:125] + "-优化.mp4", "video", key
            )
        except Exception:
            output.unlink(missing_ok=True)
            raise

    @app.post("/api/ideas")
    def ideas():
        if not model:
            raise ValueError("未配置本地模型")
        data = request.json
        if (
            not isinstance(data, dict)
            or not isinstance(data.get("brief"), str)
            or not 1 <= len(data["brief"].strip()) <= 300
        ):
            raise ValueError("请提供不超过 300 字的创作方向")
        records = [
            {k: r[k] for k in ("topic", "platform", "region", "views", "interactions")}
            for r in posts()
            if r["stage"] == "published"
        ][:40]
        payload = dict(
            model=model,
            stream=False,
            options={"num_predict": 500},
            prompt="你是内容策划。根据创作方向和样本，用中文给出三条原创选题，各含切入点、验证指标和风险。样本不足时说明限制，不编造数据。仅输出纯文本。\n"
            + json.dumps([data["brief"], records], ensure_ascii=False),
        )
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            client = urllib.request.build_opener(
                urllib.request.ProxyHandler({}), NoRedirect()
            )
            with client.open(req, timeout=90) as reply:
                answer = json.load(reply)["response"]
            if not isinstance(answer, str) or not answer.strip():
                raise ValueError()
        except (OSError, KeyError, TypeError, ValueError):
            return jsonify(error="本机模型未响应，请确认 Ollama 服务和模型名称"), 503
        return jsonify(text=answer[:4000])

    return app


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


if __name__ == "__main__":
    from waitress import serve

    port = int(os.getenv("PLANET_PONY_PORT", "8765"))
    print(f"星球小马  http://127.0.0.1:{port}", flush=True)
    serve(
        create_app(),
        host="127.0.0.1",
        port=port,
        threads=6,
        max_request_body_size=512 * 1024 * 1024,
        channel_timeout=1200,
    )
