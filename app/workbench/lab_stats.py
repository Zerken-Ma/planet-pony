"""Historical A/B summaries and matched comparisons. No persistence or UI dependencies."""
from collections import Counter, defaultdict
from datetime import datetime
import statistics

GROUPS = ("A", "B")
WINDOWS = {"24": "24 小时", "72": "72 小时", "168": "7 天"}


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


MIN_PAIRS = 8


def match_rows(valid):
    """Maximum cardinality within time slots. Outcomes never influence ordering."""
    slots = defaultdict(lambda: {"A": [], "B": []})
    seen = Counter(r.get("publishedAt") for r in valid)
    excluded = []

    def omit(r, reason):
        excluded.append(dict(id=r.get("id"), variant=r["variant"], title=r["title"], reason=reason))

    for r in valid:
        if not r.get("publishedAt") or r.get("followerBase") is None:
            omit(r, "缺发布时间或粉丝数")
            continue
        if seen[r["publishedAt"]] > 1:
            omit(r, "同一分钟重复发布")
            continue
        t = datetime.fromisoformat(r["publishedAt"])
        slot = (t.isocalendar()[:2], t.weekday() >= 5, t.hour // 4)
        slots[slot][r["variant"]].append(r)
    pairs = []
    for slot in sorted(slots):
        groups = slots[slot]
        left, right = [sorted(groups[g], key=lambda r: (r["followerBase"], r["publishedAt"]))
                       for g in GROUPS]
        i = j = 0
        while i < len(left) and j < len(right):
            a, b = left[i], right[j]
            # The smaller ineligible base cannot match any remaining opposite base.
            if a["followerBase"] * 11 < b["followerBase"] * 10:
                omit(a, "粉丝规模不匹配")
                i += 1
            elif b["followerBase"] * 11 < a["followerBase"] * 10:
                omit(b, "粉丝规模不匹配")
                j += 1
            else:
                pairs.append((a, b))
                i += 1
                j += 1
        for r in left[i:] + right[j:]:
            omit(r, "没有同周、时段且规模相近的另一组作品")
    return pairs, excluded


def examples(valid):
    result = []
    for g in GROUPS:
        rows = [r for r in valid if r["variant"] == g]
        if rows:
            median = statistics.median(r["views"] for r in rows)
            row = min(rows, key=lambda r: (abs(r["views"] - median), r["title"], r["views"]))
            result.append({k: row[k] for k in ("variant", "title", "angle", "views")})
    return result


def daily(valid, a, b):
    if not valid:
        title = "还没有播放读数"
        action = "从发布草稿编辑或直接带入已采集作品，填上播放就能复盘。"
    elif not a["n"] or not b["n"]:
        g, group = ("A", a) if a["n"] else ("B", b)
        title = f"{g} 组已有 {group['n']} 条记录，播放中位数 {group['median']:,} 次"
        action = "下一条保留相同主题和结尾，换前两秒做另一组，尽量在相同时间发布。"
    else:
        title = f"播放中位数 · A {a['median']:,} 次，B {b['median']:,} 次"
        windows = {r.get("window") for r in valid}
        if len(windows) != 1 or not all(windows):
            action = "读数周期不同或未确认。先看代表作品，下一轮都在发布满 24 小时后记录播放。"
        elif any(len({r.get(k) for r in valid}) != 1 or not all(r.get(k) for r in valid)
                 for k in ("account", "platform", "subject", "region")):
            action = "账号、平台、题材或地区尚未统一。先看各组代表作品，再按同类条件筛选。"
        else:
            action = "下一轮保持角色、场景和结尾一致，只换开场，交换两版发布顺序。满 " + WINDOWS[next(iter(windows))] + " 后回看播放。"
    return dict(title=title, action=action, pick="", works=examples(valid))


def binomial_tails(n):
    """Numerators of 2 * P(X <= i) for X ~ Binomial(n, 1/2), denominator 2**n."""
    term, total = 1, 0
    for i in range(n // 2 + 1):
        total += term
        yield i, 2 * total
        term = term * (n - i) // (i + 1)


def paired_stats(pairs, family=1):
    """Distribution-free median interval and two-sided sign test, assuming independent pairs."""
    delta = sorted(b["views"] - a["views"] for a, b in pairs)
    n = len(delta)
    # Invert the binomial tails for at least 95% coverage. Keep ties in the interval.
    rank, denominator = None, 2**n
    for i, tail in binomial_tails(n):
        if 20 * family * tail > denominator:
            break
        rank = i
    positive = sum(x > 0 for x in delta)
    negative = sum(x < 0 for x in delta)
    nonzero = positive + negative
    p = next(tail for i, tail in binomial_tails(nonzero) if i == min(positive, negative))
    p = min(1, p / 2**nonzero)
    return dict(pairs=n, nonzero=nonzero, median=statistics.median(delta),
                low=delta[rank] if rank is not None else None,
                high=delta[-1-rank] if rank is not None else None,
                p=p, adjustedP=min(1, family * p), family=family,
                estimates=sum(bool(r.get("followerAt")) for pair in pairs for r in pair),
                threshold=max(10, statistics.median(a["views"] for a, _ in pairs) / 10))


def recommendation(rows, a, b, mode, family):
    valid = [r for r in rows if r["status"] == "已发布" and r["views"] is not None]

    if mode == "daily":
        return daily(valid, a, b)

    def wait(title, action):
        return dict(title=title, action=action, pick="", works=[])

    if not valid:
        return wait("还没有播放读数", "发布后按统一周期记录播放、实际发布时间与发布时粉丝数。")
    if mode == "paired" and any(r["status"] == "已发布" and r["views"] is None for r in rows):
        return wait("已发布作品有读数缺失", "补录同一周期的播放量。未知值留空，不计为零。")
    missing = []
    if mode == "matched":
        fields = ("account", "region", "subject", "window", "angle", "publishedAt", "followerBase")
        complete = []
        # Pair before inspecting the outcome. An unmatched row with no reading
        # cannot block unrelated pairs or be swapped for a row with a known outcome.
        for r in rows:
            if r["status"] != "已发布":
                continue
            if any(r.get(k) in (None, "") for k in fields):
                missing.append(dict(id=r.get("id"), variant=r["variant"], title=r["title"],
                                    reason="缺少配对信息"))
            else:
                complete.append(r)
        valid = complete
        if not valid or len({r["variant"] for r in valid}) < 2:
            return dict(wait("还没有可比的两组作品", "请补齐两种开场的配对信息。"),
                        pairs=0, excluded=missing)
    if len({r.get("window") or "" for r in valid}) > 1 or any(
        not r.get("window") for r in valid
    ):
        return wait("先统一观察周期", "筛选同一周期，或编辑样本补录实际读数周期。累计播放不能当作首日播放。")
    for key, label in (("platform", "平台"), ("account", "账号"), ("subject", "题材"), ("region", "地区")):
        values = {r.get(key, "") for r in valid}
        if "" in values:
            return wait("先补充" + label, "编辑样本，补齐" + label + "后再比较两种脚本。")
        if len(values) > 1:
            return wait("先按" + label + "拆开看", "用上方筛选选定同一" + label + "，避免把不同受众的表现混在一起。")
    angles = [{r["angle"] for r in valid if r["variant"] == g} for g in GROUPS]
    if any(len(values) != 1 or "" in values for values in angles) or angles[0] == angles[1]:
        return wait("明确两组的脚本差异", "在「方案特点」中填写开场方式。同组保持一致，A、B 两组各用一种。")
    pairs, excluded = match_rows(valid)
    excluded.extend(missing)
    coverage = dict(pairs=len(pairs), excluded=excluded)
    if excluded and mode == "paired":
        return dict(wait("部分作品未能配对", "核对下方原因，或选择「仅看已配对」查看可比子集。原记录全部保留。"), **coverage)
    if any(r["views"] is None for pair in pairs for r in pair):
        return dict(wait("已配对作品有读数缺失", "补录同一周期的播放量，未知值不计为零。"), **coverage)
    if len(pairs) < MIN_PAIRS:
        return dict(wait(f"已配对 {len(pairs)} 组作品", f"再记录 {MIN_PAIRS - len(pairs)} 对同条件作品后评估差异。平时可切换到日常复盘。"), **coverage)

    evidence = paired_stats(pairs, family)
    threshold = evidence["threshold"]
    pick = ""
    if evidence["adjustedP"] < 0.05 and evidence["low"] is not None:
        if evidence["low"] > threshold:
            pick = "B"
        elif evidence["high"] < -threshold:
            pick = "A"
    works = examples([r for pair in pairs for r in pair])
    if pick:
        title = f"{pick} 组在这批历史样本中播放较高"
        action = (f"下一轮验证「{works[GROUPS.index(pick)]['angle']}」能否重复这一差异。"
                  f"两版只改前 2 秒，交换发布顺序，满 {WINDOWS[valid[0]['window']]}后比较。")
    else:
        title = "暂时没有足够证据区分两种开场"
        action = "保留两版，下一轮在相同时段交换发布顺序，按预设周期复查。"
    return dict(title=title, action=action, pick=pick, works=works, evidence=evidence, **coverage)


def compare(rows, mode='paired', family=1):
    a, b = [summary([r for r in rows if r["variant"] == g]) for g in GROUPS]
    notes = []
    if mode != "daily" and min(a["n"], b["n"]) < MIN_PAIRS:
        notes.append(f"配对分析至少需要 {MIN_PAIRS} 对作品，当前先补充样本。")
    if min(a["paired"], b["paired"]) >= 3:
        gap = (b["rate"] - a["rate"]) * 100
        notes.append(
            "两组样本互动率按两位小数计相差不到 0.01 个百分点。"
            if abs(gap) < 0.005
            else f"B 组样本互动率比 A 组{'高' if gap > 0 else '低'} {abs(gap):.2f} 个百分点。"
        )
    else:
        notes.append("互动量有效样本不足，暂不判断互动表现。")
    return dict(A=a, B=b, notes=notes, review=recommendation(rows, a, b, mode, family))
