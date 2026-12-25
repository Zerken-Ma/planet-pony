"""Exercise personal model settings on Windows without using external services."""
from contextlib import nullcontext
import json
from pathlib import Path
import sqlite3
import sys
import unittest
from unittest.mock import patch

APP = Path(__file__).resolve().parent / "app"
sys.path[:0] = [str(APP / "workbench"), str(APP / "TD")]
import modelhub as hub
from web import copywriter as cw


class ModelTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("CREATE TABLE prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL)")
        self.enterContext(patch.object(hub, "connection", return_value=nullcontext(self.db)))
        self.fetch = self.enterContext(patch.object(hub.oneapi_http, "fetch", side_effect=self.reply))
        self.secret = "synthetic-test-token"
        self.colors = ["red", "black", "blue", "white"]

    def reply(self, url, headers, data, timeout, opener):
        if url.endswith("/models"):
            return b'{"data":[{"id":"text-only","input_modalities":["text"]},{"id":"skip","enabled":false}]}'
        doc = json.loads(data)
        responses = url.endswith("/responses")
        prompt = doc["input" if responses else "messages"][0]["content"]
        if isinstance(prompt, list) and len(prompt) > 1:
            result = json.dumps(dict(colors=self.colors))
        else:
            result = (prompt[0]["text"] if isinstance(prompt, list) else prompt).split()[-1]
        if responses:
            self.assertFalse(doc["store"])
            value = dict(output=[dict(type="message", content=[dict(type="output_text", text=result)])])
        else:
            self.assertTrue(url.endswith("/chat/completions"))
            self.assertNotIn("reasoning_effort", doc)
            value = dict(choices=[dict(message=dict(content=result))])
        return json.dumps(value).encode()

    def request(self, action="apply", service="custom", **kwargs):
        payload = dict(action=action, service=service, base="https://example.org/v1", key=self.secret,
                       choices=dict(default="text-only"), rev=hub.read(1)["rev"])
        return hub.configure(1, {**payload, **kwargs})

    def test_presets_unconfigured(self):
        public = hub.configure(1, {})
        self.assertFalse(public["configured"])
        self.assertEqual(public["active"], "")
        for service in public["services"]:
            if service["id"] == "custom":
                self.assertEqual(service["base"], "")
            else:
                self.assertEqual(hub.endpoint(service["base"], "chat"), service["base"])
        self.fetch.assert_not_called()

    def test_list_optional(self):
        self.assertEqual(self.request("discover")["models"], ["text-only"])
        self.assertFalse(hub.read(1)["active"])
        result = self.request(choices=dict(default="my-org/text:7b", translation="translator"))
        self.assertEqual(result["effective"]["assistant"], "my-org/text:7b")
        self.assertEqual(result["effective"]["translation"], "translator")
        self.assertEqual(result["effective"]["vision"], "")
        self.assertEqual(hub.settings(1, "translation")["providers"]["deepseek"]["model"], "translator")
        with self.assertRaises(cw.CopyError):
            cw._require_provider(hub.provider(hub.read(1), "vision"))

    def test_secret_bound_to_user_and_endpoint(self):
        self.assertNotIn(self.secret, json.dumps(self.request()))
        self.assertNotIn(self.secret, json.dumps(hub.read(1)))
        self.assertFalse(hub.configure(2, {})["configured"])
        self.fetch.reset_mock()
        with self.assertRaises(ValueError):
            self.request("discover", base="https://other.example/v1", key="")
        with self.assertRaises(ValueError):
            self.request("discover", service="openai", key="")
        self.fetch.assert_not_called()
        self.request("discover", key="")
        self.assertEqual(self.fetch.call_args.args[1]["Authorization"], "Bearer " + self.secret)

    def test_local_without_authorization(self):
        self.request(service="ollama", base=hub.PRESETS["ollama"][1], key="")
        self.assertNotIn("Authorization", self.fetch.call_args.args[1])
        cw._require_provider(hub.provider(hub.read(1), "writer"))
        self.assertIs(self.fetch.call_args.args[-1], cw._DIRECT_HTTP)

    def test_switch_and_forget(self):
        old = self.request()
        second = dict(service="deepseek", base=hub.PRESETS["deepseek"][1], key="another-test-token")
        self.assertTrue(self.request("check", **second)["tested"])
        self.assertEqual(old, hub.configure(1, {}))
        self.request(**second)
        self.assertEqual(hub.read(1)["active"], "deepseek")
        self.request(key="")
        self.assertEqual(hub.provider(hub.read(1), "assistant")["key"], self.secret)
        self.assertFalse(self.request("clear")["configured"])
        self.assertEqual(list(hub.read(1)["profiles"]), ["deepseek"])

    def test_rejection_keeps_original(self):
        old = self.request()
        self.fetch.side_effect = None
        self.fetch.return_value = b'{"choices":[{"message":{"content":"no"}}]}'
        with self.assertRaises(ValueError):
            self.request(key="replacement")
        with self.assertRaises(ValueError):
            self.request("clear", rev=0)
        self.assertEqual(old, hub.configure(1, {}))

    def test_vision_and_responses(self):
        with patch.object(hub, "challenge", return_value=(b"synthetic", self.colors)):
            self.request(protocol="responses", base="https://example.org/v1/responses",
                         choices={"default": "text", "vision": "img"})
        url, _, data, *_ = self.fetch.call_args.args
        self.assertEqual(url, "https://example.org/v1/responses")
        self.assertEqual(json.loads(data)["input"][0]["content"][1]["type"], "input_image")
        self.assertTrue(hub.provider(hub.read(1), "vision")["only_images"])
        with self.assertRaises(ValueError):
            self.request(protocol="responses", choices=dict(default="text", vision="vid"), visionMode="video")

    def test_pasted_endpoint(self):
        self.assertEqual(hub.endpoint("https://EXAMPLE.org/v1/chat/completions/", "chat"),
                         "https://example.org/v1")
        for url in ["http://example.org", "https://user@example.org", "https://example.org/?key=x",
                    "http://localhost.example.org", "https://example.org/../x", "https://example.org/responses"]:
            with self.assertRaises(ValueError):
                hub.endpoint(url, "chat")

    def test_assistant_uses_selected_model(self):
        import agent
        self.request(choices=dict(default="text", assistant="chat-model", writer="script-model"))
        pid, item, _ = agent.provider(1)
        self.assertEqual(cw.chat_text(pid, item, "Return hello", 10), "hello")
        self.assertEqual(json.loads(self.fetch.call_args.args[2])["model"], "chat-model")
        self.assertEqual(agent.provider(1, "writer")[1]["model"], "script-model")
        with patch.object(cw, "MEMBER_ID", 1):
            self.assertNotIn(self.secret, json.dumps(cw.public_settings()))

    def test_local_reasoning_and_empty_answer(self):
        def parse(text):
            return cw._extract_text(dict(choices=[dict(message=dict(content=text))]), "openai")
        self.assertEqual(parse("<think>test</think>hello"), "hello")
        with self.assertRaises(cw.CopyError):
            parse("<think>test")

    def test_legacy_key_stays_unbound(self):
        hub.setval(self.db, hub._slot(1), dict(secret="unbound-test-token", rev=4))
        self.assertTrue(hub.configure(1, {})["legacy"])
        with self.assertRaises(ValueError):
            self.request("discover", key="")
        self.fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
