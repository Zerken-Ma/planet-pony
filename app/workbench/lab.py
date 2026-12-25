"""Workspace-scoped editorial experiments and explicit shared-folder handoff."""

import hashlib
import json
import os
import re
import secrets
import shutil
import statistics
from datetime import datetime
from pathlib import Path

import appdb as db
import creative

PLATFORMS = ("tiktok", "instagram", "youtube", "x")
STATUS = ("草稿", "待发布", "已发布")
GROUPS = ("A", "B")
WINDOWS = {"24": "24 小时", "72": "72 小时", "168": "7 天"}


def snapshot_window(published, observed):
    """Only classify a reading in the first hour after a milestone."""
    try:
        start, end = (datetime.fromisoformat(value) for value in (published, observed))
        if start.tzinfo is None or end.tzinfo is None:
            return ""
        hours = (end - start).total_seconds() // 3600
        return next((key for key in WINDOWS if hours == int(key)), "")
    except (TypeError, ValueError, OverflowError):
        return ""


FIELDS = dict(
    title=128,
    platform=16,
    account=100,
    region=48,
    subject=64,
    experiment=80,
    variant=1,
    caption=3000,
    scheduled=16,
    status=8,
    material=64,
    reference=160,
    angle=100,
    window=3,
)


def clean(data):
    if not isinstance(data, dict):
        raise ValueError("无效记录")
    item = {}
    for k, n in FIELDS.items():
        raw = data.get(k, "")
        if not isinstance(raw, str) or len(raw) > n or "\x00" in raw:
            raise ValueError("填写内容过长或格式错误")
        item[k] = raw.strip()
    if (
        not item["title"]
        or item["platform"] not in PLATFORMS
        or item["status"] not in STATUS
    ):
        raise ValueError("请确认标题、平台与状态")
    if item["experiment"] or item["variant"]:
        if not item["experiment"] or item["variant"] not in GROUPS:
            raise ValueError("实验名和分组需要同时填写")
    if item["window"] and item["window"] not in WINDOWS:
        raise ValueError("请选择有效的观察周期")
    if item["scheduled"]:
        try:
            item["scheduled"] = datetime.strptime(
                item["scheduled"], "%Y-%m-%dT%H:%M"
            ).isoformat(timespec="minutes")
        except ValueError:
            raise ValueError("请重新选择发布时间") from None
    if item["status"] == "待发布" and not (item["scheduled"] and item["account"]):
        raise ValueError("待发布内容需要填写时间和账号")
    for k in ("views", "likes", "interactions", "followers"):
        value = data.get(k)
        if value in ("", None):
            item[k] = None
        elif re.fullmatch(r"[0-9]{1,12}", str(value)):
            item[k] = int(value)
        else:
            raise ValueError("指标应为最多 12 位的非负整数，未知时请留空")
    return item


def summary(rows):
    """Treat unknown metrics as missing. Do not mix the two denominators."""
    valid = [r for r in rows if r["status"] == "已发布" and r["views"] is not None]
    counts = [r["views"] for r in valid]
    paired = [r for r in valid if r["views"] > 0 and r["interactions"] is not None]
    mean = statistics.fmean(counts) if counts else None
    return dict(
        n=len(counts),
        paired=len(paired),
        mean=mean,
        median=statistics.median(counts) if counts else None,
        cv=statistics.stdev(counts) / mean if mean and len(counts) > 1 else None,
        rate=sum(r["interactions"] for r in paired) / sum(r["views"] for r in paired)
        if paired
        else None,
    )


def recommendation(rows, a, b):
    """Guard the next script experiment against uneven timing and mixed cohorts."""
    valid = [r for r in rows if r["status"] == "已发布" and r["views"] is not None]
    def wait(title, action):
        return dict(title=title, action=action, pick="", works=[])

    if len({r.get("window") or "" for r in valid}) > 1 or any(
        not r.get("window") for r in valid
    ):
        return wait("先统一观察周期", "筛选同一周期，或编辑样本补录实际读数周期。累计播放不能当作首日播放。")
    for key, label in (("platform", "平台"), ("account", "账号"), ("subject", "题材"), ("region", "地区")):
        values = {r.get(key, "") for r in valid}
        if len(values) > 1:
            return wait("先按" + label + "拆开看", "用上方筛选选定同一" + label + "，避免把不同受众的表现混在一起。")
        if values == {""} and key in ("account", "subject"):
            return wait("先补充" + label, "编辑样本，补齐" + label + "后再比较两种脚本。")
    if min(a["n"], b["n"]) < 3:
        gaps = [f"{g} 组还缺 {3-n} 条" for g, n in (("A", a["n"]), ("B", b["n"])) if n < 3]
        return wait("再积累一些样本", "，".join(gaps) + "。用同一账号、题材和观察周期，每轮只换一个变量。")
    angles = [{r["angle"] for r in valid if r["variant"] == g} for g in GROUPS]
    if any(len(values) != 1 or "" in values for values in angles) or angles[0] == angles[1]:
        return wait("明确两组的脚本差异", "在「方案特点」中填写开场方式。同组保持一致，A、B 两组各用一种。")
    if a["median"] == b["median"]:
        return wait("两组播放中位数相同", "保留两种脚本，下一轮只调整第一秒字幕，再比较同周期播放。")
    pick = "A" if a["median"] > b["median"] else "B"
    diff = abs(a["median"] - b["median"])
    examples = []
    for g, stats in zip(GROUPS, (a, b)):
        example = min((r for r in valid if r["variant"] == g),
                      key=lambda r: (abs(r["views"] - stats["median"]), r["title"]))
        examples.append({k: example[k] for k in ("variant", "title", "angle", "views")})
    return dict(
        title=f"{pick} 组播放中位数高 {diff:,.1f} 次".replace(".0 次", " 次"),
        action=f"优先复测「{examples[GROUPS.index(pick)]['angle']}」。保留角色、场景和结尾，只改前 2 秒，发布满 {WINDOWS[valid[0]['window']]}后回看。",
        pick=pick, works=examples,
    )


def compare(rows):
    a, b = [summary([r for r in rows if r["variant"] == g]) for g in GROUPS]
    notes = []
    if min(a["n"], b["n"]) < 3:
        notes.append("各组至少需要 3 条有播放记录的已发布作品，当前先补充样本。")
    else:
        if a["cv"] is not None and b["cv"] is not None:
            stable = "A" if a["cv"] < b["cv"] else "B"
            if abs(a["cv"] - b["cv"]) < 0.01:
                notes.append("两组播放量的相对波动接近。")
            else:
                notes.append(stable + " 组的播放表现更稳定。")
                if (a["mean"] > b["mean"]) == (stable == "B") and a["mean"] != b[
                    "mean"
                ]:
                    notes.append(
                        ("B" if stable == "A" else "A")
                        + " 组平均播放更高，但波动也更大，建议小范围复测。"
                    )
        if min(a["paired"], b["paired"]) >= 3:
            gap = (b["rate"] - a["rate"]) * 100
            notes.append(
                "互动率基本持平。"
                if abs(gap) < 0.005
                else f"B 组互动率比 A 组{'高' if gap > 0 else '低'} {abs(gap):.2f} 个百分点。"
            )
        else:
            notes.append("互动量有效样本不足，暂不判断互动表现。")
    return dict(A=a, B=b, notes=notes, review=recommendation(rows, a, b))


def schema(c):
    c.execute("""CREATE TABLE IF NOT EXISTS pony_editions (
        id TEXT PRIMARY KEY, uid INTEGER NOT NULL, revision INTEGER NOT NULL,
        body TEXT NOT NULL, updated TEXT NOT NULL)""")
    c.execute("CREATE INDEX IF NOT EXISTS pony_owner ON pony_editions(uid,updated)")
    creative.schema(c)


def rows(c, uid):
    return [
        dict(json.loads(r["body"]), id=r["id"], revision=r["revision"])
        for r in c.execute(
            "SELECT * FROM pony_editions WHERE uid=? ORDER BY updated DESC,rowid DESC",
            (uid,),
        )
    ]


def works(c, user):
    people = {p["id"]: p for p in db.roster(c, user)}
    if not people:
        return []
    result = []
    for r in c.execute("""WITH recent AS (
        SELECT aid,object,title,count,at,published,
        ROW_NUMBER() OVER (PARTITION BY aid,object ORDER BY at DESC,job DESC) rn
        FROM measurements WHERE object<>'' AND flag='ok' AND count>=0)
        SELECT * FROM recent WHERE rn=1 ORDER BY at DESC"""):
        profile = people.get(r["aid"])
        if not profile:
            continue
        result.append(
            dict(
                title=(r["title"] or r["object"])[:128],
                platform=profile["platform"],
                account=profile["handle"][:100],
                subject=(profile.get("subject") or "")[:64],
                views=r["count"],
                reference=str(r["aid"]) + "/" + r["object"],
                observed=r["at"],
                window=snapshot_window(r["published"], r["at"]),
                status="已发布",
            )
        )
        if len(result) >= 300:
            break
    return result


def folder():
    path = os.getenv("PONY_SHARED_DIR", "").strip()
    if not path:
        return None
    base = Path(path)
    if not base.is_absolute() or not base.is_dir():
        raise ValueError("请检查共享目录是否存在且可访问")
    base = base.resolve()
    root = base / "PlanetPony"
    if root.resolve().parent != base:
        raise ValueError("共享目录无效")
    root.mkdir(exist_ok=True)
    return root


def shared_entry(root, ref):
    if not root or not re.fullmatch(r"[0-9a-f]{24}", ref):
        raise ValueError("请先配置共享目录并选择有效的共享包")
    target = root / ref
    meta = target / "item.json"
    if (
        target.resolve() != target
        or meta.resolve() != meta
        or meta.stat().st_size > 24000
    ):
        raise ValueError("共享清单无效")
    data = json.loads(meta.read_text(encoding="utf8"))
    if not isinstance(data, dict) or data.get("ext") not in (
        ".mp4",
        ".mov",
        ".mkv",
        ".webm",
        ".m4v",
        ".avi",
    ):
        raise ValueError("共享视频格式无效")
    video = target / ("video" + data["ext"])
    if video.resolve() != video or not video.is_file() or video.stat().st_size > 2**32:
        raise ValueError("共享视频不可用")
    item = clean(data)
    item.update(material="", reference="", status="草稿")
    return item, video, data.get("digest")


def dispatch(u, data, space):
    uid = u["id"]
    if uid != space.MEMBER_ID or u["role"] not in ("owner", "staff"):
        raise PermissionError
    op = data.get("action")
    key = str(data.get("id", ""))
    with db.connection(True) as c:
        schema(c)
    if op == "list":
        with db.connection() as c:
            library = creative.visible(c, uid)
            items = rows(c, uid)
            finished = db.query(
                c,
                """SELECT r.id,p.title,p.caption FROM renders r JOIN projects p ON p.id=r.project
              WHERE p.owner=? AND r.state='done' AND r.revision=p.revision AND p.review='已通过'
              AND r.id=(SELECT max(id) FROM renders WHERE project=p.id AND revision=p.revision AND state='done')
              ORDER BY r.id DESC LIMIT 150""",
                (uid,),
            )
            return dict(
                items=items,
                works=works(c, u),
                library=[
                    dict(id=x["id"], title=x["title"], subject=x.get("subject", ""))
                    for x in library
                    if x["local"] and x["authorized"]
                ],
                finished=finished,
                shared=bool(os.getenv("PONY_SHARED_DIR")),
            )
    if op == "plan":
        experiment = data.get("experiment")
        if not isinstance(experiment, str) or not experiment.strip():
            raise ValueError("请填写本轮实验名称")
        items = []
        for variant in GROUPS:
            item = clean(dict(
                title=data.get("title"), experiment=experiment,
                platform=data.get("platform"), account=data.get("account", ""),
                subject=data.get("subject"), region=data.get("region", ""),
                variant=variant, status="草稿", angle=data.get(variant),
            ))
            if not item["angle"] or not item["account"] or not item["subject"]:
                raise ValueError("请填写账号、题材和两种脚本开场")
            items.append(item)
        if items[0]["angle"] == items[1]["angle"]:
            raise ValueError("请给 A、B 两组设置不同的开场")
        with db.connection(True) as c:
            if any(r["experiment"] == items[0]["experiment"] for r in rows(c, uid)):
                raise ValueError("已有同名实验，请换一个名称或直接录入样本")
            c.executemany(
                "INSERT INTO pony_editions VALUES(?,?,1,?,?)",
                [(secrets.token_hex(12), uid, db.pack(item), db.stamp()) for item in items],
            )
        return items[0]["experiment"]
    if op == "compare":
        with db.connection() as c:
            subset = [
                r
                for r in rows(c, uid)
                if r["experiment"]
                and r["experiment"] == data.get("experiment")
                and all(
                    not data.get(k) or r.get(k, "") == data[k]
                    for k in ("platform", "region", "subject", "window", "account")
                )
            ]
        if not subset:
            return dict(overall=compare([]), breakdown=[])
        segments = sorted(set((r["platform"], r["region"]) for r in subset))
        return dict(
            overall=compare(subset),
            breakdown=[
                dict(
                    platform=p,
                    region=g,
                    **compare(
                        [r for r in subset if (r["platform"], r["region"]) == (p, g)]
                    ),
                )
                for p, g in segments
            ],
        )
    if op in ("save", "remove"):
        with db.connection(True) as c:
            old = c.execute(
                "SELECT * FROM pony_editions WHERE uid=? AND id=?", (uid, key)
            ).fetchone()
            if key and (not old or data.get("revision") != old["revision"]):
                raise ValueError("内容已变更，请刷新后再编辑")
            if op == "remove":
                if not old:
                    raise ValueError("请选择内容")
                c.execute("DELETE FROM pony_editions WHERE id=? AND uid=?", (key, uid))
                return True
            item = clean(data.get("item"))
            if item["material"]:
                creative.asset_path(c, item["material"], space)
            if (
                item["experiment"]
                and item["reference"]
                and any(
                    r["id"] != key
                    and r["experiment"] == item["experiment"]
                    and r["reference"] == item["reference"]
                    for r in rows(c, uid)
                )
            ):
                raise ValueError("这条采集作品已在同一实验中，请编辑已有记录")
            if old:
                c.execute(
                    "UPDATE pony_editions SET revision=revision+1,body=?,updated=? WHERE id=?",
                    (db.pack(item), db.stamp(), key),
                )
            else:
                key = secrets.token_hex(12)
                c.execute(
                    "INSERT INTO pony_editions VALUES(?,?,1,?,?)",
                    (key, uid, db.pack(item), db.stamp()),
                )
            return key
    if op == "archive":
        if data.get("rights") is not True:
            raise ValueError("请先确认素材授权")
        with db.connection() as c:
            r = c.execute(
                """SELECT r.path,p.title,p.caption FROM renders r JOIN projects p ON r.project=p.id
            WHERE p.owner=? AND p.review='已通过' AND p.revision=r.revision AND r.state='done' AND r.id=?
            AND r.id=(SELECT max(id) FROM renders WHERE project=p.id AND revision=p.revision AND state='done')""",
                (uid, key),
            ).fetchone()
            if not r:
                raise ValueError("只可归档本人已审片通过的当前成片")
        return creative.asset_action(
            space,
            "save",
            dict(path=r["path"], title=r["title"], authorized=True, confirmed=True),
        )
    if op == "share":
        root = folder()
        if not root or data.get("rights") is not True:
            raise ValueError("请配置共享目录并确认共享授权")
        with db.connection() as c:
            row = c.execute(
                "SELECT body,revision FROM pony_editions WHERE id=? AND uid=?",
                (key, uid),
            ).fetchone()
            if not row or row["revision"] != data.get("revision"):
                raise ValueError("记录已变化，请刷新")
            doc = json.loads(row["body"])
            src = creative.asset_path(c, doc["material"], space)
        if src.stat().st_size > 2**32 or src.suffix.lower() not in (
            ".mp4",
            ".mov",
            ".mkv",
            ".webm",
            ".m4v",
            ".avi",
        ):
            raise ValueError("请使用不超过 4 GiB 的常见格式视频")
        ref = secrets.token_hex(12)
        temp = root / ("." + ref)
        temp.mkdir()
        try:
            dest = temp / ("video" + src.suffix.lower())
            shutil.copyfile(src, dest)
            with dest.open("rb") as handle:
                digest = hashlib.file_digest(handle, "sha256").hexdigest()
            public = {
                k: doc[k]
                for k in (
                    "title",
                    "caption",
                    "platform",
                    "account",
                    "subject",
                    "region",
                    "scheduled",
                )
            }
            public.update(ext=src.suffix.lower(), digest=digest, status="草稿")
            (temp / "item.json").write_text(db.pack(public), encoding="utf8")
            temp.rename(root / ref)
        finally:
            if temp.exists():
                for part in (temp / "item.json", temp / ("video" + src.suffix.lower())):
                    part.unlink(missing_ok=True)
                temp.rmdir()
        return ref
    if op == "browse":
        root = folder()
        if not root:
            return []
        packs = []
        for entry in root.iterdir():
            try:
                item, video, _ = shared_entry(root, entry.name)
                packs.append(dict(item, id=entry.name, changed=entry.stat().st_mtime))
            except (OSError, TypeError, ValueError, KeyError):
                continue
        return sorted(packs, key=lambda x: x["changed"], reverse=True)
    if op == "receive":
        if data.get("rights") is not True:
            raise ValueError("请确认有权使用这份素材")
        item, video, digest = shared_entry(folder(), key)
        temp = space.UPLOAD_DIR / ("shared-" + secrets.token_hex(12) + video.suffix)
        temp.parent.mkdir(exist_ok=True, parents=True)
        try:
            shutil.copyfile(video, temp)
            with temp.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                    raise ValueError("素材校验不一致，无法导入")
            result = creative.asset_action(
                space,
                "save",
                dict(
                    path=str(temp), title=item["title"], authorized=True, confirmed=True
                ),
            )
            item["material"] = result["id"]
            return dispatch(u, dict(action="save", item=item), space)
        finally:
            temp.unlink(missing_ok=True)
    raise ValueError("未知操作")
