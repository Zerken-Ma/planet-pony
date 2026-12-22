"""Bounded, recent-only post collection helpers.

The public function in this module deliberately does not alter any adapter or
collector state.  It returns the same ``(items, cursor)`` page shape as the
native adapters, while using a tagged checkpoint for YouTube because a
YouTube scan has two independent phases and may resume in the middle of a
source page.

No provider/client is created at import time.  Callers are responsible for
persisting the cursor *after* they durably persist the yielded items.
"""
from __future__ import annotations

from datetime import datetime, timezone
import json
import warnings
import re

from adapters.base import APIError


DETAIL_CHUNK_SIZE = 3
# Each cursor is persisted only after its rows are saved.
_CURSOR_VERSION = 1
_CURSOR_KIND = "recent_works"
_YOUTUBE_SHORTS_PATH = "/api/v1/youtube/web_v2/get_channel_shorts"
_YOUTUBE_VIDEOS_PATH = "/api/v1/youtube/web_v2/get_channel_videos"


class UnknownTimestampWarning(UserWarning):
    """A post was returned without a trustworthy publication timestamp."""


def _ensure_aware(value: datetime, name: str = "cutoff") -> datetime:
    if not isinstance(value, datetime):
        raise TypeError(f"{name} must be an aware datetime")
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{name} must be timezone-aware")
    return value.astimezone(timezone.utc)


def _timestamp(value):
    """Return an aware UTC datetime, or ``None`` for an unknown date.

    A naive provider value is intentionally unknown rather than being assigned
    local/UTC time.  That prevents a missing timezone from manufacturing a
    recent date and bypassing the cutoff.
    """
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None or value.utcoffset() is None:
            return None
        return value.astimezone(timezone.utc)
    # Normalized adapter rows use ISO-8601 strings.  Numeric provider values
    # are deliberately not guessed as seconds versus milliseconds.
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            # ISO strings from adapters use Z; fromisoformat accepts +00:00.
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None or parsed.utcoffset() is None:
            return None
        return parsed.astimezone(timezone.utc)
    return None


def _warn_unknown(row, platform, reason="missing or invalid published_at"):
    ident = row.get("platform_post_id", "<unknown>") if isinstance(row, dict) else "<unknown>"
    warnings.warn(
        f"{platform} post {ident} has {reason}; needs review and does not end the scan",
        UnknownTimestampWarning,
        stacklevel=3,
    )


def _cursor_key(value):
    """Create a deterministic key for cursors, including provider dict cursors."""
    try:
        return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)
    except (TypeError, ValueError):
        return repr(value)


def _is_budget_error(exc):
    status = getattr(exc, "status", None)
    kind = getattr(exc, "kind", None)
    message = str(exc).lower()
    return (
        kind == "local_budget"
        or status == 402
        or "budget" in message
        or "trial request limit" in message
        or "request limit" in message
    )


def _raise_cursor(message):
    raise APIError(message, kind="cursor")


def _is_youtube(adapter):
    """Detect the additive YouTube surface without importing a live adapter."""
    module = type(adapter).__module__.lower()
    return (
        "youtube" in module
        or (callable(getattr(adapter, "_iter_shorts", None))
            and callable(getattr(adapter, "_iter_videos", None))
            and callable(getattr(adapter, "_short_detail", None)))
    )


def _row_timestamp(row):
    return _timestamp(row.get("published_at")) if isinstance(row, dict) else None


def _filter_non_youtube(adapter, profile, cutoff, cursor):
    """Wrap a native iterator, preserving its cursor representation."""
    # The next page must advance even on the first request after a resume.
    seen = {_cursor_key(cursor)} if cursor is not None else set()

    stream = adapter.iter_posts(profile) if cursor is None else adapter.iter_posts(profile, cursor)
    for page in stream:
        try:
            items, nxt = page
        except (TypeError, ValueError):
            raise APIError("Adapter post iterator yielded an invalid page") from None
        if not isinstance(items, list):
            # Native adapters return lists; accepting another iterable here can
            # accidentally consume an adapter generator twice.
            raise APIError("Adapter post iterator yielded a non-list page")

        selected = []
        dated = []
        for row in items:
            if not isinstance(row, dict):
                raise APIError("Malformed work in timeline",kind="schema")
            dt = _row_timestamp(row)
            if dt is None:
                adapter._undated_recent=True
                selected.append(dict(row,published_at=None))
                _warn_unknown(row, type(adapter).__name__)
                continue
            dated.append(dt)
            if dt >= cutoff:
                selected.append(row)

        # A page is safe to end on only if every row has a known date and all
        # dates are strictly older than the cutoff.  Unknown dates are never
        # silently treated as old.
        all_dated_old = bool(items) and len(dated) == len(items) and all(dt < cutoff for dt in dated)
        if all_dated_old:
            yield selected, None
            return

        if nxt is not None:
            marker = _cursor_key(nxt)
            if marker in seen:
                raise APIError("Pagination cursor repeated; incomplete recent result", kind="cursor")
            seen.add(marker)
        yield selected, nxt
        if nxt is None:
            return


def _exact_count(value):
    """Accept only exact non-negative integer metrics; never round display text."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, float):
        return int(value) if value >= 0 and value.is_integer() else None
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit() or (len(text) > 4 and text[0].isdigit() and "," in text
                              and all(part.isdigit() for part in text.split(","))):
            try:
                return int(text.replace(",", ""))
            except ValueError:
                return None
    return None


def _youtube_cursor(cursor):
    """Normalize a current or legacy phase/token cursor.

    Bare legacy tokens are rejected because they do not identify the stream.
    The old ``{phase:'videos', token:T}`` envelope is made safe by visiting
    shorts first and carrying the old video token as a deferred continuation;
    this avoids silently skipping shorts when an old checkpoint is reused.
    """
    if cursor is None:
        return {"phase": "shorts", "token": None, "index": 0, "pages": 0}
    if not isinstance(cursor, dict):
        _raise_cursor("Legacy YouTube cursor is ambiguous; provide a tagged phase/token cursor")
    current = "kind" in cursor or "version" in cursor
    if current:
        if cursor.get("kind") != _CURSOR_KIND:
            _raise_cursor("Unknown YouTube checkpoint kind")
        if cursor.get("version") != _CURSOR_VERSION:
            _raise_cursor("Unsupported YouTube checkpoint version")
    phase = cursor.get("phase")
    if phase not in ("shorts", "videos"):
        _raise_cursor("Unknown YouTube checkpoint phase")
    token = cursor.get("token")
    index = cursor.get("index", 0)
    pages = cursor.get("pages", 0)
    if type(index) is not int or index < 0:
        _raise_cursor("YouTube checkpoint index must be a non-negative integer")
    if type(pages) is not int or pages < 0:
        _raise_cursor("YouTube checkpoint pages must be a non-negative integer")
    if not current and phase == "videos":
        # Existing iter_posts was videos-first.  Its video checkpoint is not
        # evidence that shorts were visited, so defer this token safely.
        return {"phase": "shorts", "token": None, "index": 0, "pages": 0,
                "deferred_videos_token": token}
    result = {"phase": phase, "token": token, "index": index, "pages": pages}
    if not current and phase == "shorts":
        # In the old iterator this phase was entered only after videos ended.
        # Preserve that fact rather than rescanning videos after the resume.
        result["legacy_videos_done"] = True
    if current and "deferred_videos_token" in cursor:
        result["deferred_videos_token"] = cursor["deferred_videos_token"]
    if current and cursor.get("legacy_videos_done") is True:
        result["legacy_videos_done"] = True
    if current:
        for key in ("channel_id", "cutoff"):
            if key in cursor:
                result[key] = cursor[key]
    return result


def _youtube_out_cursor(phase, token, index, *, channel_id=None, cutoff=None,
                        deferred_videos_token=..., legacy_videos_done=False,
                        page_complete=None):
    result = {
        "kind": _CURSOR_KIND,
        "version": _CURSOR_VERSION,
        "phase": phase,
        "token": token,
        "index": index,
    }
    if channel_id is not None:
        result["channel_id"] = channel_id
    if cutoff is not None:
        result["cutoff"] = cutoff.isoformat()
    if deferred_videos_token is not ...:
        result["deferred_videos_token"] = deferred_videos_token
    if legacy_videos_done:
        result["legacy_videos_done"] = True
    if page_complete is not None:
        result["page_complete"] = bool(page_complete)
    return result


def _channel_id(profile):
    cid = profile.get("channel_id") if isinstance(profile, dict) else None
    if not cid:
        raise APIError("YouTube recent scan requires profile.channel_id", kind="schema")
    return str(cid)


def _explicit_owner_values(row):
    """Extract ownership markers retained by mocks/custom adapters.

    The production adapter enforces channel ownership while parsing the raw
    endpoint.  Keeping this second check makes the helper safe with adapters
    that expose owner fields in their normalized rows.
    """
    if not isinstance(row, dict):
        return []
    values = []
    for key in ("channel_id", "channelId", "owner_channel_id", "ownerChannelId"):
        if row.get(key) is not None:
            values.append(row[key])
    for key in ("channel", "owner"):
        nested = row.get(key)
        if isinstance(nested, dict):
            for name in ("id", "channel_id", "channelId"):
                if nested.get(name) is not None:
                    values.append(nested[name])
    snippet = row.get("snippet")
    if isinstance(snippet, dict):
        for name in ("channelId", "channel_id"):
            if snippet.get(name) is not None:
                values.append(snippet[name])
    return values


def _owned(row, cid, *, allow_missing=False):
    values = _explicit_owner_values(row)
    return (allow_missing and not values) or bool(values) and all(str(value) == cid for value in values)


def _video_id(raw):
    if not isinstance(raw, dict):
        return None
    ident = raw.get("video_id", raw.get("videoId", raw.get("id")))
    if isinstance(ident, dict):
        ident = ident.get("videoId", ident.get("video_id", ident.get("id")))
    return str(ident) if ident is not None and ident != "" else None


def _short_title(raw):
    if not isinstance(raw, dict):
        return None
    return raw.get("title") or (raw.get("snippet") or {}).get("title") if isinstance(raw.get("snippet", {}), dict) else raw.get("title")


def _data(payload):
    data = payload.get("data", {}) if isinstance(payload, dict) else {}
    return data if isinstance(data, dict) else {}


def _continuation(data):
    tokens = [data.get(k) for k in ("continuation_token","continuation","nextPageToken") if data.get(k)]
    if len({_cursor_key(v) for v in tokens}) > 1:
        _raise_cursor("Conflicting YouTube continuation tokens")
    if not tokens and any(data.get(k) in (True, "true", "1") for k in ("has_more","hasMore","has_next_page","hasNextPage")):
        _raise_cursor("YouTube next page token missing")
    return tokens[0] if tokens else None


def _listed_views(raw):
    text = str(raw.get("view_count_text") or "").strip().casefold()
    if text == "no views":
        return 0
    return _exact_count(re.sub(r" views?$", "", text))


def _shorts_page(adapter, profile, token):
    cid = _channel_id(profile)
    params = {"channel_id": cid, "need_format": True}
    if token is not None:
        params["continuation_token"] = token
    payload = adapter.client.get(_YOUTUBE_SHORTS_PATH, params)
    data = _data(payload)
    returned = data.get("channel_id", data.get("channelId"))
    if returned is None or str(returned) != cid:
        raise APIError("YouTube Shorts channel identity missing/mismatch", kind="identity_mismatch")
    raw_items = data.get("shorts")
    if not isinstance(raw_items, list):
        raise APIError("YouTube Shorts list missing", kind="schema")
    rows = []
    for raw in raw_items:
        ident = _video_id(raw)
        if not ident:
            raise APIError("YouTube Short stable id missing", kind="schema")
        if not _owned(raw, cid, allow_missing=True):
            # A mismatched item is not dated/old evidence; reject rather than
            # allowing a provider mix-up into the result.
            raise APIError("YouTube Short ownership mismatch", kind="identity_mismatch")
        rows.append({
            "platform_post_id": ident,
            "title": _short_title(raw),
            "url": f"https://www.youtube.com/shorts/{ident}",
            "published_at": raw.get("published_at", raw.get("publishedAt", raw.get("publish_date", raw.get("upload_date")))) if isinstance(raw, dict) else None,
            "views": _listed_views(raw),
        })
    return rows, _continuation(data)


def _video_row(raw, cid):
    if not isinstance(raw, dict):
        return None
    snippet = raw.get("snippet") if isinstance(raw.get("snippet"), dict) else raw
    ident = _video_id(raw)
    if not ident or not _owned(raw, cid, allow_missing=True):
        return None
    stats = raw.get("statistics") if isinstance(raw.get("statistics"), dict) else raw
    published = snippet.get("publishedAt", raw.get("published_at"))
    return {
        "platform_post_id": ident,
        "url": f"https://www.youtube.com/watch?v={ident}",
        "title": snippet.get("title"),
        "published_at": published,
        "duration_seconds": raw.get("duration_seconds"),
        "views": _exact_count(stats.get("viewCount", stats.get("view_count"))),
        "likes": _exact_count(stats.get("likeCount", stats.get("like_count"))),
        "comments_count": _exact_count(stats.get("commentCount", stats.get("comment_count"))),
        "shares": None,
        "saves": None,
    }


def _videos_page(adapter, profile, token):
    cid = _channel_id(profile)
    params = {
        "channel_id": cid,
        "language_code": "en-US",
        "country_code": "US",
        "need_format": True,
    }
    if token is not None:
        params["continuation_token"] = token
    payload = adapter.client.get(_YOUTUBE_VIDEOS_PATH, params)
    data = _data(payload)
    channel = data.get("channel") if isinstance(data.get("channel"), dict) else {}
    returned = data.get("channel_id", data.get("channelId", channel.get("id")))
    if returned is not None and str(returned) != cid:
        raise APIError("YouTube videos channel identity mismatch", kind="identity_mismatch")
    raw_items = data.get("videos", data.get("items"))
    if not isinstance(raw_items, list):
        raise APIError("YouTube channel videos missing videos/items", kind="schema")
    rows = []
    for raw in raw_items:
        if returned is None and (token is None or not getattr(adapter, "_ark_video_chain", False)) and not _owned(raw, cid):
            raise APIError("YouTube video ownership missing", kind="identity_mismatch")
        row = _video_row(raw, cid)
        if row is not None:
            rows.append(row)
        else:
            # Known IDs from another channel are a hard identity failure.  Rows
            # with no stable ID are malformed, not guessed historical posts.
            if not _owned(raw, cid, allow_missing=True):
                raise APIError("YouTube video ownership mismatch", kind="identity_mismatch")
            raise APIError("YouTube video stable id missing", kind="schema")
    # Continuation responses may omit the channel header. Only trust the token
    # obtained from this channel's verified predecessor. Reject explicit conflicts.
    adapter._ark_video_chain = True
    return rows, _continuation(data)


def _merge_detail(row, detail):
    if not isinstance(detail, dict):
        return row
    ident = detail.get("platform_post_id", detail.get("video_id", detail.get("id")))
    if ident is not None and str(ident) != str(row["platform_post_id"]):
        raise APIError("YouTube detail identity mismatch", kind="identity_mismatch")
    result = dict(row)
    # Keep the endpoint-specific URL/title, but accept detail metrics/date.
    for key in ("published_at", "duration_seconds"):
        if detail.get(key) is not None:
            result[key] = detail[key]
    for key in ("views", "likes", "comments_count", "shares", "saves"):
        if detail.get(key) is not None:
            result[key] = _exact_count(detail[key])
    if result.get("title") is None and detail.get("title") is not None:
        result["title"] = detail["title"]
    return result


def _youtube_recent(adapter, profile, cutoff, cursor):
    state = _youtube_cursor(cursor)
    cid = _channel_id(profile)
    adapter.channel_id = cid
    # Current cursors are bound to the account and cutoff.  Legacy phase/token
    # cursors lack this metadata and are accepted only for compatibility.
    if state.get("channel_id") is not None and str(state["channel_id"]) != cid:
        _raise_cursor("YouTube checkpoint channel identity mismatch")
    if state.get("cutoff") is not None:
        saved_cutoff = _timestamp(state["cutoff"])
        if saved_cutoff is None or saved_cutoff != cutoff:
            _raise_cursor("YouTube checkpoint cutoff mismatch")
    if state.get("channel_id") == cid and state.get("phase") == "videos" and state.get("token"):
        adapter._ark_video_chain = True
    deferred_video_token = state.get("deferred_videos_token", ...)
    legacy_videos_done = state.get("legacy_videos_done", False)
    # A phase-local set catches a provider repeating a continuation token in a
    # single invocation.  Re-fetching the current token on a resume is allowed.
    seen_tokens = {"shorts": set(), "videos": set()}
    yielded_any = False

    def out_cursor(phase, token, index, *, deferred=..., page_complete=None):
        return _youtube_out_cursor(phase, token, index, channel_id=cid,
                                   cutoff=cutoff, deferred_videos_token=deferred,
                                   legacy_videos_done=legacy_videos_done,
                                   page_complete=page_complete)

    while True:
        phase = state["phase"]
        token = state["token"]
        index = state["index"]
        token_key = _cursor_key(token)
        if token_key in seen_tokens[phase]:
            raise APIError("Pagination cursor repeated; incomplete recent result", kind="cursor")
        seen_tokens[phase].add(token_key)

        if phase == "shorts":
            rows, next_token = _shorts_page(adapter, profile, token)
        else:
            rows, next_token = _videos_page(adapter, profile, token)
        if index > len(rows):
            _raise_cursor("YouTube checkpoint index is beyond the source page")

        chunk = []
        scanned_since_yield = 0
        page_all_dated = bool(rows)
        page_all_old = bool(rows)
        # Rows are normalized before detail calls.  A list row can have a date;
        # for shorts the detail response is authoritative and normally supplies it.
        for pos in range(index, len(rows)):
            row = rows[pos]
            try:
                if phase == "shorts":
                    detail = adapter._short_detail(row["platform_post_id"], row.get("title"))
                    row = _merge_detail(row, detail)
                else:
                    # Mirror the native adapter's bounded enrichment, but one
                    # ID at a time.  Missing dates are enriched as well because
                    # they cannot otherwise participate in a cutoff scan.
                    if row.get("views") is None or _row_timestamp(row) is None:
                        detail = adapter._short_detail(row["platform_post_id"], row.get("title"))
                        row = _merge_detail(row, detail)
            except Exception as exc:
                # Persistable work must be yielded before a local request-budget
                # failure escapes.  The checkpoint points at this exact item,
                # so the next run retries only the missing detail.
                if _is_budget_error(exc) and chunk:
                    partial = out_cursor(phase, token, pos, deferred=deferred_video_token,
                                         page_complete=False)
                    yielded_any = True
                    yield chunk, partial
                    chunk = []
                raise

            dt = _row_timestamp(row)
            if dt is None:
                page_all_dated = False
                page_all_old = False
                adapter._undated_recent=True
                chunk.append(dict(row,published_at=None))
                _warn_unknown(row, "youtube")
            else:
                if dt >= cutoff:
                    page_all_old = False
                    chunk.append(row)
                # dt < cutoff leaves page_all_old unchanged.  A known current
                # row is enough to prevent an old-page stop.
            # Incrementing the source index happens even for filtered old rows;
            # filtered rows are therefore never repeated on resume.
            next_index = pos + 1
            # Keep the final group until the source page is known complete.  A
            # group emitted in the middle of a page is explicitly partial;
            # count each source page only once.
            scanned_since_yield += 1
            if (len(chunk) >= DETAIL_CHUNK_SIZE or scanned_since_yield >= DETAIL_CHUNK_SIZE) and next_index < len(rows):
                state_cursor = out_cursor(phase, token, next_index, deferred=deferred_video_token,
                                          page_complete=False)
                yielded_any = True
                yield chunk, state_cursor
                chunk = []
                scanned_since_yield = 0

        # An all-dated, all-old page is terminal for this phase.  Unknown dates
        # deliberately disable this optimization and force conservative paging.
        terminal_phase = (index == 0 and page_all_dated and page_all_old) or next_token is None
        # Report the end of a page even when every item was filtered.
        if chunk or rows or not terminal_phase:
            if terminal_phase:
                if phase == "shorts" and not legacy_videos_done:
                    video_token = None if deferred_video_token is ... else deferred_video_token
                    out_cursor_value = out_cursor("videos", video_token, 0, page_complete=True)
                else:
                    out_cursor_value = None
            else:
                out_cursor_value = out_cursor(phase, next_token, 0, deferred=deferred_video_token,
                                              page_complete=True)
            yielded_any = True
            yield chunk, out_cursor_value
            if out_cursor_value is None:return

        if terminal_phase:
            if phase == "shorts":
                if legacy_videos_done:
                    if not yielded_any or not chunk:
                        yield [], None
                    return
                # Legacy videos checkpoints are resumed only after the shorts
                # phase, so their opaque token cannot be discarded.
                video_token = None if deferred_video_token is ... else deferred_video_token
                state = {"phase": "videos", "token": video_token, "index": 0}
                deferred_video_token = ...
                # If the shorts page had no durable output, continue directly;
                # the first videos result communicates the transition.
                continue
            if not yielded_any or not chunk:
                # Emit the native-compatible terminal marker when the final
                # phase produced no chunk (including an empty account).
                yield [], None
            return

        # The page had another continuation token.  Any chunk above already
        # points at the next source page; if no chunk existed we still advance.
        state = {"phase": phase, "token": next_token, "index": 0}


def iter_recent_posts(adapter, profile, cutoff: datetime, cursor=None):
    """Return an iterator yielding recent posts from one account.

    Parameters
    ----------
    adapter:
        An already-created platform adapter.  No adapter/client is created by
        this module.
    profile:
        The profile returned by ``adapter.fetch_profile``.
    cutoff:
        An aware datetime.  A post exactly at the cutoff is included.
    cursor:
        A native non-YouTube cursor, or a tagged YouTube cursor returned by
        this helper.  Ambiguous bare legacy YouTube tokens are rejected.

    The returned iterator yields ``(items, next_cursor)`` tuples.  Persist
    ``next_cursor`` only after persisting ``items``.  Unknown publication dates
    generate :class:`UnknownTimestampWarning`, are retained for review, and never prove
    history is old.  YouTube cursors contain ``kind``, ``version``, ``phase``,
    ``token`` and ``index``; ``index`` is the next item in the current source
    page.  Validation happens before the first network operation.
    """
    cutoff = _ensure_aware(cutoff)
    if callable(getattr(adapter,'iter_official_recent',None)):
        return adapter.iter_official_recent(profile,cutoff,cursor)
    if _is_youtube(adapter):
        return _youtube_recent(adapter, profile, cutoff, cursor)
    return _filter_non_youtube(adapter, profile, cutoff, cursor)
