"""Public YouTube Data API v3. Never route a missing field to a second provider."""
import re
from datetime import datetime, timezone
from .base import BaseAdapter, APIError, number


def parse_count(value):
    """'1.09K subscribers' -> 1090, '5 videos' -> 5, '12 个视频' -> 12; unknown -> None."""
    n=number(value)
    if n is not None or value is None:return n
    m=re.search(r'([\d.,]+)\s*([KkMm万]?)',str(value))
    if not m:return None
    try:base=float(m.group(1).replace(',',''))
    except ValueError:return None
    mult={'k':1e3,'m':1e6,'万':1e4}.get(m.group(2).lower(),1)
    return int(round(base*mult))


def exact_count(value):
    """Parse non-negative integral counts, never rounded/abbreviated display text."""
    if isinstance(value,bool):return None
    if isinstance(value,int):return value if value>=0 else None
    if isinstance(value,float):return int(value) if value>=0 and value.is_integer() else None
    if not isinstance(value,str):return None
    text=value.strip()
    if not re.fullmatch(r'(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)',text):return None
    return int(text.replace(',',''))



_CID = re.compile(r"UC[A-Za-z0-9_-]{22}")
_VIDEO = re.compile(r"[A-Za-z0-9_-]{11}")
_DURATION = re.compile(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?")


def _require(test, message, kind="schema"):
    if not test:
        raise APIError("YouTube " + message, kind=kind)


def _identity(test):
    _require(test, "identity mismatch", "identity_mismatch")


def _obj(item, key):
    value = item.get(key, {})
    _require(isinstance(value, dict), "malformed " + key)
    return value


def _count(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,16}", value):
        value = int(value)
    return value if type(value) is int and 0 <= value < 2**53 else None


def _request(client, resource, **params):
    get = getattr(client, "youtube_get", None)
    if not callable(get):
        from yt_official import get
    payload = get(resource, params)
    _require(isinstance(payload, dict) and "error" not in payload, "invalid response")
    total = _count(_obj(payload, "pageInfo").get("totalResults"))
    items = payload.get("items", [] if total == 0 else None)
    _require(isinstance(items, list) and all(isinstance(i, dict) for i in items), "missing items")
    return items, payload.get("nextPageToken"), total


def _time(value):
    if not isinstance(value, str) or "T" not in value:
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if date.tzinfo and 2005 <= date.year and date <= datetime.now(timezone.utc):
            return date.astimezone(timezone.utc).isoformat()
    except (ValueError, OverflowError):
        pass
    return None


def _duration(value):
    match = _DURATION.fullmatch(value) if isinstance(value, str) else None
    if match and any(match.groups()):
        return sum(int(n or 0) * scale for n, scale in zip(match.groups(), (86400, 3600, 60, 1)))


def _channel(client, handle):
    by_id = bool(_CID.fullmatch(handle))
    _require(by_id or re.fullmatch(r"[\w.·-]{1,100}", handle), "invalid handle")
    items, token, _ = _request(client, "channels", part="snippet,statistics,contentDetails",
        fields="pageInfo(totalResults),nextPageToken,items(id,snippet(title,customUrl),contentDetails(relatedPlaylists(uploads)),statistics(hiddenSubscriberCount,subscriberCount,videoCount))",
        **({"id": handle} if by_id else {"forHandle": handle}))
    _require(items, "channel missing", "upstream_no_user")
    _identity(len(items) == 1 and not token)
    item = items[0]
    cid = item.get("id")
    _identity(isinstance(cid, str) and _CID.fullmatch(cid) and (not by_id or cid == handle))
    stats = _obj(item, "statistics")
    hidden = stats.get("hiddenSubscriberCount")
    _require(hidden is None or type(hidden) is bool, "invalid subscriber visibility")
    subs = None if hidden else _count(stats.get("subscriberCount"))
    precision = ("hidden" if hidden else "unknown" if subs is None else
                 "public_3_significant_digits" if subs >= 1000 else "exact")
    uploads = _obj(_obj(item, "contentDetails"), "relatedPlaylists").get("uploads")
    return dict(channel_id=cid, public_alias=_obj(item,"snippet").get("customUrl"), uploads_playlist_id=uploads,
                display_name=_obj(item, "snippet").get("title"),
                url=f"https://www.youtube.com/channel/{cid}", followers=subs,
                followers_precision=precision, following=None, total_likes=None,
                video_count=_count(stats.get("videoCount")))


def _row(ident, owner, title, published_at, stats, duration=None):
    return dict(platform_post_id=ident, channel_id=owner,
                url=f"https://www.youtube.com/watch?v={ident}", title=title,
                published_at=published_at, duration_seconds=duration,
                views=_count(stats.get("viewCount")), likes=_count(stats.get("likeCount")),
                comments_count=_count(stats.get("commentCount")), shares=None, saves=None)


def video_details(client, ids, channel_id=None):
    """Batch by exact ID. Omitted videos stay absent; a bad owner invalidates the batch."""
    ids = list(ids)
    _require(all(isinstance(v, str) and _VIDEO.fullmatch(v) for v in ids), "invalid video id")
    ids = list(dict.fromkeys(ids))
    result = {}
    for start in range(0, len(ids), 50):
        batch = ids[start:start + 50]
        items, token, _ = _request(client, "videos", id=",".join(batch),
            part="snippet,contentDetails,statistics,status",
            fields="pageInfo(totalResults),nextPageToken,items(id,snippet(channelId,title,publishedAt,liveBroadcastContent),status(privacyStatus),contentDetails(duration),statistics(viewCount,likeCount,commentCount))")
        _require(token is None, "unexpected video pagination", "cursor")
        for item in items:
            ident = item.get("id")
            snippet = _obj(item, "snippet")
            owner = snippet.get("channelId")
            _identity(ident in batch and ident not in result and isinstance(owner, str)
                      and _CID.fullmatch(owner) and (channel_id is None or owner == channel_id))
            duration = _duration(_obj(item, "contentDetails").get("duration"))
            row = _row(ident, owner, snippet.get("title"), _time(snippet.get("publishedAt")),
                       _obj(item, "statistics"), duration)
            row["privacy"] = (item.get("status") or {}).get("privacyStatus")
            if snippet.get("liveBroadcastContent") == "upcoming":
                row["upcoming"] = True
            result[ident] = row
    return result


def _pages(client, resource, subject, cursor, params, cutoff=None):
    # Old web tokens describe two different lists. Restart from page one after migration.
    token = None
    processed = 0
    scope = dict(kind="youtube_v3", resource=resource, subject=subject, cutoff=cutoff)
    if isinstance(cursor, dict) and cursor.get("kind") == "youtube_v3":
        _require(all(cursor.get(k) == v for k, v in scope.items()), "checkpoint mismatch", "cursor")
        token = cursor.get("token")
        processed = _count(cursor.get("processed"))
        _require(isinstance(token, str) and token.strip() and processed is not None, "bad checkpoint", "cursor")
    seen = set()
    while True:
        if token is not None:
            params["pageToken"] = token
            seen.add(token)
        items, nxt, total = _request(client, resource, **params)
        processed += len(items)
        if nxt is not None:
            _require(isinstance(nxt, str) and nxt.strip() and nxt not in seen, "cursor repeated", "cursor")
        elif resource == "playlistItems" and total is not None:
            _require(processed >= total, "truncated upload playlist", "cursor")
        yield items, dict(scope, token=nxt, processed=processed) if nxt else None
        if not nxt:
            return
        token = nxt


class PlatformAdapter(BaseAdapter):
    def fetch_profile(self):
        profile = _channel(self.client, self.handle)
        self.channel_id = profile["channel_id"]
        return profile

    def iter_posts(self, profile, cursor=None):
        return self.iter_official_recent(profile, None, cursor)

    def iter_official_recent(self, profile, cutoff, cursor=None):
        cid = profile.get("channel_id")
        _identity(isinstance(cid, str) and _CID.fullmatch(cid) and cid == getattr(self, "channel_id", cid))
        self.channel_id = cid
        uploads = profile.get("uploads_playlist_id") or _channel(self.client, cid)["uploads_playlist_id"]
        _require(isinstance(uploads, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", uploads), "missing uploads playlist")
        params = dict(playlistId=uploads, maxResults=50, part="snippet,contentDetails",
            fields="pageInfo(totalResults),nextPageToken,items(snippet(channelId,playlistId,videoOwnerChannelId,resourceId(videoId)),contentDetails(videoId,videoPublishedAt))")
        seen = set()
        # Playlist position and time added do not prove publication order.
        # Follow every page, including older and empty pages.
        for items, nxt in _pages(self.client, "playlistItems", cid + "/" + uploads, cursor,
                                 params, cutoff.isoformat() if cutoff else None):
            listed = {}
            for item in items:
                snippet = _obj(item, "snippet")
                details = _obj(item, "contentDetails")
                ident = details.get("videoId")
                _identity(isinstance(ident, str) and _VIDEO.fullmatch(ident)
                          and snippet.get("playlistId") == uploads and snippet.get("channelId") == cid
                          and snippet.get("videoOwnerChannelId", cid) == cid
                          and _obj(snippet, "resourceId").get("videoId") == ident)
                if ident not in seen:
                    listed[ident] = _time(details.get("videoPublishedAt"))
            rows = video_details(self.client, listed, cid)
            out = []
            for ident, listed_at in listed.items():
                row = rows.get(ident)
                if row is None:
                    row = _row(ident, cid, None, listed_at, {})
                elif row.get("upcoming"):
                    continue
                elif row["published_at"] is None:
                    row["published_at"] = listed_at
                published = row["published_at"]
                if published is None:
                    self._undated_recent = True
                elif cutoff and datetime.fromisoformat(published) < cutoff:
                    continue
                out.append(row)
            seen.update(listed)
            yield out, nxt

    def _short_detail(self, ident, title=None, listed=None):
        cid = getattr(self, "channel_id", None) or self.fetch_profile()["channel_id"]
        row = video_details(self.client, [ident], cid).get(ident)
        return row or _row(ident, cid, title, None, {})

    def iter_comments(self, post, cursor=None):
        ident = post.get("platform_post_id")
        _require(isinstance(ident, str) and _VIDEO.fullmatch(ident), "invalid comment video")
        params = dict(videoId=ident, part="snippet", order="relevance", textFormat="plainText",
            maxResults=100, fields="pageInfo(totalResults),nextPageToken,items(snippet(channelId,videoId,topLevelComment(id,snippet(videoId,authorDisplayName,textDisplay,likeCount,publishedAt))))")
        for threads, nxt in _pages(self.client, "commentThreads", ident, cursor, params):
            out = []
            for item in threads:
                thread = _obj(item, "snippet")
                top = _obj(thread, "topLevelComment")
                snippet = _obj(top, "snippet")
                _identity(thread.get("videoId") == ident and snippet.get("videoId", ident) == ident)
                _require(isinstance(top.get("id"), str) and top["id"].strip(), "missing comment id")
                out.append(dict(platform_comment_id=top["id"], username=snippet.get("authorDisplayName"),
                                text=snippet.get("textDisplay"), like_count=_count(snippet.get("likeCount")),
                                created_at=_time(snippet.get("publishedAt"))))
            yield out, nxt
