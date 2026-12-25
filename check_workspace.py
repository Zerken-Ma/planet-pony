"""Offline integration suite. Run directly, using a disposable copy of the public app."""
from html.parser import HTMLParser
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlencode, urljoin


def run_isolated():
    # The TD modules derive per-user paths at import time. Copy code before importing
    # them and let the child exit (closing worker handles) before cleaning up.
    with tempfile.TemporaryDirectory(prefix="pathpony-check-") as temp:
        root = Path(temp)
        source = Path(__file__).resolve()
        for folder in ("workbench", "TD"):
            origin = source.parent / "app" / folder
            shutil.copytree(origin, root / "app" / folder, ignore=shutil.ignore_patterns(
                "__pycache__", "data", "runtime", "bgm*", "out", "raw", "*.mp4", "*.png",
                "*.sqlite*", "*.db*", "*.env", "*.ini", "*.log", "*.key"))
        (root / "shared").mkdir()
        child = shutil.copyfile(source, root / source.name)
        env = {k: v for k, v in os.environ.items() if k.upper() in {
            "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "PATH", "PROGRAMFILES", "PROGRAMDATA"}}
        env.update(PONY_SHARED_DIR=str(root / "shared"), PONY_SCHEDULE="0", TK_DEDUP_NO_BROWSER="1")
        runner = [str(source.with_name("run_checks.py"))] if "coverage" in sys.modules else []
        return subprocess.call([sys.executable, "-B", "-X", "utf8", *runner, str(child),
                                "--disposable", *sys.argv[1:]], cwd=root, env=env)


if __name__ == "__main__" and "--disposable" not in sys.argv:
    raise SystemExit(run_isolated())


def setUpModule():
    global run, business, agent, lab, instagram, tiktok, twitter, youtube, APIError
    if ("--disposable" not in sys.argv or
            not Path(__file__).resolve().parent.name.startswith("pathpony-check-")):
        raise RuntimeError("Run check_workspace.py directly to isolate workspace data")
    sys.path.insert(0, str(Path(__file__).resolve().parent / "app" / "workbench"))

    def local_only(event, args):
        if event == "socket.connect" and args[1][0] != "127.0.0.1":
            raise AssertionError("External connections are disabled during tests")

    sys.addaudithook(local_only)
    import run, business, agent, lab
    from adapters import instagram, tiktok, twitter, youtube
    from adapters.base import APIError
    run.init()
    agent.st.init()


class EntryPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = []
        self.token = None

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "meta" and fields.get("name") == "api-token":
            self.token = fields["content"]
        if tag == "script" and fields.get("src"):
            self.assets.append((fields["src"], {"application/javascript", "text/javascript"}))
        if tag == "link" and fields.get("rel") == "stylesheet":
            self.assets.append((fields["href"], {"text/css"}))


class WorkspaceHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.password = "synthetic-password"
        for role in ("owner", "reader", "staff"):
            run.member(dict(id=1 if role == "owner" else 0, name=role, role=role, password=cls.password))
        cls.http = run.WorkspaceServer(("127.0.0.1", 0), run.Handler)
        cls.addClassCleanup(cls.http.server_close)
        run.server._port = cls.http.server_port
        thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 5)
        cls.addClassCleanup(cls.http.shutdown)
        _, html = cls.request("GET", "/")
        cls.page = EntryPage()
        cls.page.feed(html.decode("utf8"))
        cls.token = cls.page.token

    @classmethod
    def request(cls, method, path, body=None, sid="", expected=200, **overrides):
        headers = {"X-Api-Token": getattr(cls, "token", ""), "Cookie": sid}
        if method == "POST":
            headers["Content-Type"] = "application/json"
            body = json.dumps(body or {}).encode()
        elif method == "PUT":
            headers["Content-Type"] = "application/octet-stream"
        conn = http.client.HTTPConnection("127.0.0.1", cls.http.server_port, timeout=10)
        try:
            conn.request(method, path, body=body, headers=headers | overrides)
            response = conn.getresponse()
            data = response.read()
            if response.status != expected:
                raise AssertionError(f"{path} returned {response.status}, expected {expected}: {data[:150]!r}")
            return response.headers, data
        finally:
            conn.close()

    def work(self, op, sid="", expected=200, **data):
        _, raw = self.request("POST", "/api/work/" + op, data, sid, expected)
        result = json.loads(raw)
        self.assertEqual(result["ok"], expected == 200)
        return result.get("value")

    def login(self, role):
        headers, _ = self.request("POST", "/api/work/login", dict(name=role, password=self.password))
        cookie = SimpleCookie(headers["Set-Cookie"])["ark_sid"]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Strict")
        return "ark_sid=" + cookie.value

    def test_workspace_and_video_editor_assets_are_served(self):
        _, raw = self.request("GET", "/index.html?inside=1", sid=self.login("owner"))
        editor = EntryPage()
        editor.feed(raw.decode("utf8"))
        for page in (self.page, editor):
            self.assertTrue(page.token)
            self.assertTrue(page.assets)
            for path, types in page.assets:
                with self.subTest(path=path):
                    headers, content = self.request("GET", urljoin("/", path))
                    self.assertIn(headers.get_content_type(), types)
                    self.assertTrue(content.strip())

    def test_session_token_origin_and_json_required(self):
        for headers, code in [({"X-Api-Token": ""}, 403), ({"Origin": "https://example.invalid"}, 403),
                              ({"Content-Type": "text/plain"}, 415)]:
            with self.subTest(headers=headers):
                self.request("POST", "/api/work/init", expected=code, **headers)
        self.assertTrue(self.work("init")["login"])
        self.work("agent/list", expected=403)

    def test_youtube_key_owner_only(self):
        key = "fake-youtube-test-credential-9876"
        for role in ("reader", "staff"):
            self.work("youtubeKey", self.login(role), 403, key=key)
        owner = self.login("owner")
        self.assertEqual(self.work("youtubeKey", owner, key=key), {"configured": True})
        self.assertTrue(self.work("init", owner)["youtubeReady"])
        self.assertNotIn(key, (run.DATA / "youtube-v3.dpapi").read_text())
        self.work("youtubeKey", owner, action="clear")
        self.assertFalse(self.work("init", owner)["youtubeReady"])

    def test_logout_invalidates_cookie(self):
        sid = self.login("owner")
        self.assertEqual(self.work("init", sid)["user"]["role"], "owner")
        self.work("logout", sid)
        self.assertTrue(self.work("init", sid)["login"])
        self.work("capture", sid, expected=403)

    def test_reader_permissions(self):
        sid = self.login("reader")
        self.assertEqual(self.work("init", sid)["user"]["role"], "reader")
        for op in ("agent/list", "ai", "member", "lab", "capture"):
            self.work(op, sid, expected=403)
        self.request("PUT", "/api/upload?name=sample.mp4", b"media", sid, 403)

    def test_upload_and_seek_are_member_scoped(self):
        staff = self.login("staff")
        owner = self.login("owner")
        media = b"0123456789"
        for sender, other in ((staff, owner), (owner, staff)):
            _, raw = self.request("PUT", "/api/upload?name=clip.mp4", media, sender)
            url = "/api/file?" + urlencode({"path": json.loads(raw)["path"]})
            headers, body = self.request("GET", url, sid=sender, expected=206, Range="bytes=2-6")
            self.assertEqual(headers["Content-Range"], "bytes 2-6/10")
            self.assertEqual(body, media[2:7])
            self.request("GET", url, sid=sender, expected=416, Range="bytes=15-")
            self.request("GET", url, sid=other, expected=403)
        self.request("PUT", "/api/upload?name=sample.txt", media, staff, 400)

    def test_agent_conversation_delete_confirmation_tracks_changes(self):
        owner, staff = self.login("owner"), self.login("staff")
        cid = self.work("agent/start", owner, question="你好")["id"]
        self.work("agent/view", staff, expected=403, id=cid)
        self.work("agent/delete", staff, expected=403, id=cid)
        nonce = self.work("agent/delete", owner, id=cid)["nonce"]
        self.work("agent/rename", owner, id=cid, text="short video")
        self.work("agent/delete", owner, expected=400, id=cid, nonce=nonce, approve=True)
        self.assertIn(cid, [item["id"] for item in self.work("agent/list", owner)["items"]])
        nonce = self.work("agent/delete", owner, id=cid)["nonce"]
        self.work("agent/delete", owner, id=cid, nonce=nonce, approve=True)
        self.assertNotIn(cid, [item["id"] for item in self.work("agent/list", owner)["items"]])

    def test_shared_folder_authorization_integrity_and_import(self):
        owner, staff = self.login("owner"), self.login("staff")
        _, raw = self.request("PUT", "/api/upload?name=share.mp4", b"synthetic", owner)
        source = json.loads(raw)["path"]
        # Stub only the external media probes. Use the real library, files and SQLite.
        with patch("editor.probe", return_value=(5, {})), patch("phash.phash", return_value=123):
            asset = run.creative.asset_action(run.server, "save", dict(
                path=source, title="sample", authorized=True, confirmed=True))
            key = self.work("lab", owner, action="save", item=dict(
                title="sample", platform="youtube", status="草稿", material=asset["id"]))
            send = dict(action="share", id=key, revision=1)
            self.work("lab", owner, expected=400, **send)
            self.work("lab", staff, expected=400, **send, rights=True)
            ref = self.work("lab", owner, **send, rights=True)
            entry = lab.folder() / ref
            self.assertNotIn("material", json.loads((entry / "item.json").read_bytes()))
            self.assertIn(ref, [p["id"] for p in self.work("lab", staff, action="browse")])
            receive = dict(id=ref, action="receive")
            self.work("lab", staff, expected=400, **receive)
            imported = self.work("lab", staff, rights=True, **receive)
            self.assertNotEqual(imported, key)
            (entry / "video.mp4").write_bytes(b"modified")
            self.work("lab", staff, expected=400, rights=True, **receive)
            copies = [d for d in self.work("lab", staff, action="list")["items"] if d["id"] == imported]
            self.assertEqual(copies[0]["status"], "草稿")
            self.assertNotEqual(copies[0]["material"], asset["id"])



class BusinessMetrics(unittest.TestCase):
    def test_baseline_includes_only_existing_measured_accounts(self):
        accounts = [
            dict(account_id=1, delta=12, first=dict(followers=120)),
            dict(account_id=2, delta=300, initial_followers=300),
            dict(account_id=3, delta=None, first=dict(followers=250)),
        ]
        report = business.summary(accounts, [])
        self.assertEqual(report["net"], 312)
        self.assertEqual(report["natural_net"], 12)
        self.assertEqual(report["initial_followers"], 300)
        self.assertAlmostEqual(report["growth"], 0.1)
        self.assertAlmostEqual(report["coverage"], 1 / 3)
        self.assertIsNone(report["views"])

    def test_unknown_zero_and_24_hour_cohorts(self):
        rows = [dict(account_id=1, new=True, stock=10001, delta=10001, h24=dict(views=9999)),
                dict(account_id=1, new=True, stock=20000, delta=20000, h24=dict(views=10000)),
                dict(account_id=1, new=True, stock=None, delta=None),
                dict(account_id=1, new=False, stock=40000, delta=0, h24=dict(views=30000))]
        report = business.summary([dict(account_id=1, delta=None)], rows)
        self.assertEqual(report["views"], 30001)
        self.assertAlmostEqual(report["avg"], 30001 / 3)
        self.assertEqual(report["pub"], 3)
        self.assertEqual(report["mature"], 2)
        self.assertEqual(report["hit"], 1)
        self.assertEqual(report["n24"], 2)
        self.assertEqual(report["rate24"], 0.5)
        self.assertIsNone(report["rate7"])
        self.assertIsNone(report["net"])

    def test_interaction_rate_is_view_weighted(self):
        rows = [dict(account_id=1, new=False, delta=views, engage=likes / views,
                     social=dict(likes=likes, comments=0, views=views))
                for likes, views in [(10, 100), (9, 900)]]
        report = business.summary([dict(account_id=1, delta=None)], rows)
        self.assertAlmostEqual(report["engagement"], 19 / 1000)

    def test_same_platform_conflict_is_excluded_cross_platform_is_independent(self):
        def row(platform, account, views):
            return dict(account_id=account, platform=platform, platform_post_id="post",
                        delta=views, stock=views, last=dict(views=views, captured_at="2024-01-01T00:00:00Z"))
        works = business.unique_works([row("x", 1, 500), row("x", 2, 600), row("youtube", 3, 700)])
        self.assertEqual(len(works), 2)
        by_platform = {w["platform"]: w for w in works}
        self.assertIsNone(by_platform["x"]["delta"])
        self.assertIsNone(by_platform["x"]["stock"])
        self.assertIn("source_conflict", by_platform["x"]["flags"])
        self.assertEqual(by_platform["youtube"]["delta"], 700)

    def test_settlement_excludes_end_boundary_and_ambiguous_intervals(self):
        begin = business.when("2024-01-01T08:00:00+08:00")
        end = business.when("2024-01-02T08:00:00+08:00")
        before = business.when("2023-12-31T23:59:59+00:00")
        for lower, upper, expected in [(before, before, "old"), (begin, begin, "new"),
                                       (end, end, "future"), (before, end, None)]:
            self.assertEqual(business.period_position(lower, upper, "day", begin, end), expected)


class Assistant(unittest.TestCase):
    def test_script_request_and_followup_use_conversation_context(self):
        self.assertTrue(agent.script_request("帮我写一个关于星空的短视频脚本"))
        self.assertFalse(agent.script_request("怎么写分镜脚本"))
        self.assertFalse(agent.script_request("换成海边"))
        self.assertTrue(agent.script_request("换成海边", [dict(role="assistant", content="分镜脚本")]))
        self.assertEqual(agent.script_seconds("开头2秒给星空特写，总时长一分半"), 90)

    def test_script_segments_preserve_order_and_validate_duration(self):
        shot = dict(visual="clouds", caption="sky", voice="look up", sound="wind")
        def render(seconds):
            return agent.render_script(json.dumps(dict(shots=[dict(shot, seconds=2),
                                                              dict(shot, seconds=seconds)])), 8)
        _, rows = render(6)
        self.assertEqual(len(rows), 2)
        self.assertEqual(re.findall(r"[0-9]+", rows[1][0]), ["2", "8"])
        for bad in (True, -1, 0, None):
            with self.assertRaises(ValueError):
                render(bad)

    def test_claims_require_evidence(self):
        task = SimpleNamespace(keys=(), board=True, web=None, is_public=False, used=set())
        facts = dict(account="@cloud", views=4217)
        def check(answer):
            return agent.Task.verify_text(task, answer, facts)
        self.assertTrue(check("@cloud 新增播放 4217"))
        for claim in ("@cloud 新增播放 5000", "@other 新增播放 4217", "已为你发布"):
            self.assertFalse(check(claim))


class PlatformParsing(unittest.TestCase):
    channel = "UC" + "a" * 22

    def test_youtube_rounding_and_hidden_subscribers(self):
        client = Mock()
        adapter = youtube.PlatformAdapter(client, self.channel)
        for stats, followers, precision in [
                (dict(hiddenSubscriberCount=True, subscriberCount="1300"), None, "hidden"),
                (dict(subscriberCount="1300"), 1300, "public_3_significant_digits"),
                (dict(subscriberCount="0"), 0, "exact")]:
            client.youtube_get.return_value = dict(items=[dict(id=self.channel, statistics=stats)])
            profile = adapter.fetch_profile()
            self.assertEqual((profile["followers"], profile["followers_precision"]), (followers, precision))

    def test_youtube_video_id_and_owner(self):
        client = Mock()
        video = dict(id="A" * 11, snippet=dict(channelId=self.channel),
                     statistics=dict(viewCount="0", likeCount="1k"), contentDetails=dict(duration="PT1M4S"))
        client.youtube_get.return_value = dict(items=[video])
        result = youtube.video_details(client, ["A" * 11, "B" * 11], self.channel)
        self.assertEqual(set(result), {"A" * 11})
        self.assertEqual(result[video["id"]]["views"], 0)
        self.assertIsNone(result[video["id"]]["likes"])
        self.assertEqual(result[video["id"]]["duration_seconds"], 64)
        video["snippet"]["channelId"] = "UC" + "b" * 22
        with self.assertRaises(APIError) as exc:
            youtube.video_details(client, ["A" * 11], self.channel)
        self.assertEqual(exc.exception.kind, "identity_mismatch")

    def test_instagram_fallback_and_rate_limit(self):
        client = Mock()
        adapter = instagram.PlatformAdapter(client, "demo")
        user = dict(pk="123", username="demo", edge_followed_by=dict(count=492))
        client.get.side_effect = [dict(data={}), dict(data=dict(data=dict(user=user)))]
        self.assertEqual(adapter.fetch_profile()["followers"], 492)
        client.get.reset_mock()
        client.get.side_effect = APIError("limited", status=429)
        with self.assertRaises(APIError):
            adapter.fetch_profile()
        self.assertEqual(client.get.call_count, 1)

    def test_tiktok_fallback_reads_each_page_only_once(self):
        client = Mock()
        client.get.side_effect = [dict(data={}), dict(data=dict(
            aweme_list=[dict(aweme_id="9", stats=dict(play_count=28))], has_more=False))]
        pages = list(tiktok.PlatformAdapter(client, "demo").iter_posts(dict(secUid="demo")))
        self.assertEqual(client.get.call_count, 2)
        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0][0][0]["views"], 28)

    def test_tiktok_incomplete_cursor_is_not_success(self):
        client = Mock()
        client.get.return_value = dict(data=dict(itemList=[], hasMore=True))
        with self.assertRaises(APIError):
            list(tiktok.PlatformAdapter(client, "demo").iter_posts(dict(secUid="demo")))

    def test_x_ignores_other_authors_and_rounded_views(self):
        client = Mock()
        client.get.return_value = dict(data=dict(tweets=[
            dict(id=11, author=dict(rest_id=2), views=1000),
            dict(id=12, author=dict(rest_id=1), views="1.3K"),
            dict(id=13, author=dict(rest_id=1), views=dict(count="1,020"))]))
        posts, _ = next(twitter.PlatformAdapter(client, "demo").iter_posts(dict(user_id="1")))
        self.assertEqual({p["platform_post_id"]: p["views"] for p in posts}, {"12": None, "13": 1020})


if __name__ == "__main__":
    unittest.main(argv=[s for s in sys.argv if s != "--disposable"])
