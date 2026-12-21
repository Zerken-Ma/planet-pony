import io
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from app import create_app


class StudioTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        with patch.dict("os.environ", PLANET_PONY_MODEL=""):
            self.app = create_app(td.name)
        self.c = self.app.test_client()
        html = self.c.get("/").text
        self.headers = {
            "X-Planet-Pony": re.search(r'name="token"\s+content="([^"]+)"', html)[1]
        }

    def post(self, path, **kwargs):
        return self.c.post("/api/" + path, headers=self.headers, **kwargs)

    def upload(self, data, name):
        return self.post(
            "assets", data={"file": (io.BytesIO(data), name), "rights": "yes"}
        )

    def state(self):
        return self.c.get("/api/state").json

    def test_model_minimal_context(self):
        import json
        from unittest.mock import MagicMock

        with patch.dict("os.environ", PLANET_PONY_MODEL="local-test"):
            self.app = create_app(self.root)
            self.c = self.app.test_client()
        self.headers = {
            "X-Planet-Pony": re.search(
                r'name="token"\s+content="([^"]+)"', self.c.get("/").text
            )[1]
        }
        self.post(
            "posts",
            json={
                "title": "hidden-title",
                "caption": "hidden-caption",
                "account": "hidden-name",
                "stage": "published",
                "scheduled": "2026-03-01T13:00",
                "topic": "City tours",
                "platform": "test",
            },
        )
        mock = MagicMock()
        mock.open.return_value.__enter__.return_value = io.BytesIO(
            b'{"response":"Try a short walk"}'
        )
        with patch("app.urllib.request.build_opener", return_value=mock):
            result = self.post("ideas", json={"brief": "New ideas"})
            self.assertEqual(result.json["text"], "Try a short walk")
            req = mock.open.call_args.args[0]
            self.assertEqual(req.full_url, "http://127.0.0.1:11434/api/generate")
            prompt = json.loads(req.data)["prompt"]
            self.assertIn("City tours", prompt)
            self.assertNotIn("hidden-", prompt)
            mock.open.side_effect = TimeoutError()
            self.assertEqual(
                self.post("ideas", json={"brief": "test"}).status_code, 503
            )

    def test_reopen_workspace(self):
        self.post("posts", json={"title": "保留记录", "stage": "ready"})
        other = create_app(self.root).test_client()
        self.assertEqual(other.get("/api/state").json["posts"][0]["title"], "保留记录")
        self.assertEqual(
            other.post("/api/sample", headers=self.headers).status_code, 403
        )

    def test_video_rejection(self):
        self.assertEqual(self.upload(b"not a video", "invalid.mp4").status_code, 400)
        self.assertEqual(self.upload(b"test", "invalid.exe").status_code, 400)
        self.assertEqual(list((self.root / "library").iterdir()), [])

    def test_empty_and_sample(self):
        self.assertEqual(self.state()["posts"], [])
        self.assertEqual(self.post("sample").status_code, 200)
        self.assertEqual(self.post("sample").status_code, 400)
        self.assertEqual(len(self.state()["posts"]), 18)
        self.post("posts", json={"title": "原创", "stage": "idea"})
        self.c.delete("/api/sample", headers=self.headers)
        self.assertEqual([r["title"] for r in self.state()["posts"]], ["原创"])

    def test_edit_conflict(self):
        self.post("posts", json={"title": "v1", "stage": "idea"})
        row = self.state()["posts"][0]
        endpoint = "/api/posts/" + row["id"]
        row["title"] = "v2"
        self.assertEqual(
            self.c.put(endpoint, headers=self.headers, json=row).status_code, 200
        )
        self.assertEqual(
            self.c.put(endpoint, headers=self.headers, json=row).status_code, 409
        )
        self.assertEqual(
            self.c.delete(endpoint, headers=self.headers, json=row).status_code, 409
        )
        self.assertEqual(self.state()["posts"][0]["title"], "v2")

    def test_bad_input(self):
        for row in [
            None,
            [],
            {"stage": "bad"},
            {"title": " ", "stage": "making"},
            {"title": "a", "stage": "published"},
            {"title": "b", "stage": "scheduled", "scheduled": "2100-02-30T09:30"},
            {"title": "b", "stage": "idea", "views": -1},
            {"title": "test", "stage": "idea", "experiment": "A"},
            {"title": "b", "stage": "idea", "asset": "unknown"},
        ]:
            self.assertIn(self.post("posts", json=row).status_code, (400, 415))
        self.assertEqual(self.state()["posts"], [])

    def test_csv_roundtrip_and_rollback(self):
        self.post(
            "posts",
            json={
                "title": "=SUM(A2:A3)",
                "stage": "idea",
                "caption": "第一行\n第二行,第三行",
            },
        )
        row = self.state()["posts"][0]
        data = self.c.get("/api/export").data
        self.assertIn(b"'=SUM", data)

        def load(content):
            return self.post("import", data={"file": (io.BytesIO(content), "data.csv")})

        self.assertEqual(load(data).json["skipped"], 1)
        self.c.delete("/api/posts/" + row["id"], headers=self.headers, json=row)
        self.assertEqual(load(data + b"bad,row\n").status_code, 400)
        self.assertEqual(self.state()["posts"], [])
        self.assertEqual(load(data).json["count"], 1)
        found = self.state()["posts"][0]
        self.assertEqual(found["caption"], row["caption"])
        self.assertEqual(found["title"], row["title"])

    def test_asset_links(self):
        self.assertEqual(self.upload(b"oops", "bad.jpg").status_code, 400)
        self.assertEqual(
            self.post(
                "assets", data={"file": (io.BytesIO(b"x"), "test.mp4")}
            ).status_code,
            400,
        )
        buf = io.BytesIO()
        Image.new("RGB", (32, 32), "green").save(buf, format="PNG")
        key = self.upload(buf.getvalue(), "image.png").json["id"]
        self.post("posts", json={"title": "test", "stage": "ready", "asset": key})
        self.assertEqual(
            self.c.delete("/api/assets/" + key, headers=self.headers).status_code, 400
        )
        with self.c.get("/api/assets/" + key) as response:
            self.assertEqual(response.data, buf.getvalue())

    def test_request_guards(self):
        self.assertEqual(self.c.post("/api/sample").status_code, 403)
        self.assertEqual(
            self.c.get("/api/state", headers={"Host": "example.invalid"}).status_code,
            400,
        )
        self.assertEqual(
            self.c.get(
                "/api/state", headers={"Sec-Fetch-Site": "cross-site"}
            ).status_code,
            403,
        )
        self.assertEqual(self.post("ideas", json={"brief": "hello"}).status_code, 400)

    @unittest.skipUnless(
        shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg unavailable"
    )
    def test_real_video(self):
        clip = self.root / "sample.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=160x120:rate=24",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440",
                "-t",
                "1",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                str(clip),
            ],
            check=True,
        )
        key = self.upload(clip.read_bytes(), "test.mp4").json["id"]
        url = f"assets/{key}/optimize"
        self.assertEqual(
            self.post(url, json={"preset": "light", "rights": False}).status_code, 400
        )
        self.assertEqual(
            self.post(url, json={"preset": "unknown", "rights": True}).status_code, 400
        )
        for preset in ["color", "clean", "light"]:
            response = self.post(url, json={"preset": preset, "rights": True})
            self.assertEqual(response.status_code, 201, response.json)
            result = self.root / "library" / (response.json["id"] + ".mp4")
            streams = subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_entries",
                    "stream=codec_type",
                    "-of",
                    "csv=p=0",
                    str(result),
                ]
            )
            self.assertIn(b"video", streams)
            self.assertIn(b"audio", streams)
        self.assertEqual(
            clip.read_bytes(), (self.root / "library" / (key + ".mp4")).read_bytes()
        )
        self.assertEqual(len(self.state()["assets"]), 4)


if __name__ == "__main__":
    unittest.main()
