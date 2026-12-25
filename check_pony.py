"""Offline regression tests. Only synthetic records and temporary storage are used."""
import contextlib
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

APP = Path(__file__).resolve().parent / "app"
sys.path[:0] = [str(APP / "workbench"), str(APP / "TD")]
import lab
import editor


def sample(group="A", count=10, **values):
    doc = dict(title="Demo", platform="youtube", status="已发布",
               experiment="hook", variant=group, views=count)
    return lab.clean({**doc, **values})


class Experiments(unittest.TestCase):
    def test_snapshot_uses_actual_elapsed_time(self):
        start = "2026-04-03T22:00:00+08:00"
        for end, expected in [
            ("2026-04-04T13:59:59Z", ""),
            ("2026-04-04T14:00:00Z", "24"),
            ("2026-04-04T14:59:59Z", "24"),
            ("2026-04-04T15:00:00Z", ""),
            ("2026-04-06T14:00:00Z", "72"),
            ("2026-04-10T14:00:00Z", "168"),
            ("2026-04-04T22:00:00", ""),
            (None, ""),
        ]:
            self.assertEqual(lab.snapshot_window(start, end), expected)
        with self.assertRaises(ValueError):
            sample(window="99")

    def test_review_prefers_typical_works_not_outliers(self):
        rows = [sample(g, n, account="pony", subject="clouds", angle=g,
                       title=str(n), window="24")
                for g, counts in (("A", [0, 10, 9000]), ("B", [18, 20, 22])) for n in counts]
        review = lab.compare(rows)["review"]
        self.assertEqual(review["pick"], "B")
        self.assertEqual([w["views"] for w in review["works"]], [10, 20])
        for key, value in (("subject", "other"), ("account", "other"), ("region", "us"),
                           ("window", "72"), ("angle", "new"), ("platform", "x"),
                           ("status", "草稿"), ("views", None)):
            with self.subTest(field=key):
                changed = [{**rows[0], key: value}] + rows[1:]
                self.assertFalse(lab.compare(changed)["review"]["pick"])
        del rows[0]["window"]
        self.assertFalse(lab.compare(rows)["review"]["pick"])

    def test_unknown_is_not_zero(self):
        stats = lab.summary([sample(count=0), sample(count=None),
                             sample(count=30, status="草稿")])
        self.assertEqual((stats["n"], stats["mean"]), (1, 0))
        self.assertIsNone(stats["cv"])
        self.assertIsNone(stats["rate"])

    def test_paired_weighted_rate(self):
        stats = lab.summary([sample(count=10, interactions=5),
                             sample(count=90, interactions=5), sample(count=200)])
        self.assertEqual(stats["paired"], 2)
        self.assertAlmostEqual(stats["rate"], 0.1)

    def test_limited_samples(self):
        report = lab.compare([sample(), sample("B")])
        self.assertIn("补充样本", report["notes"][0])

    def test_stability_and_average(self):
        report = lab.compare([sample("A", n) for n in (10, 10, 10)]
                             + [sample("B", n) for n in (5, 10, 30)])
        self.assertIn("A 组", report["notes"][0])
        self.assertIn("B 组平均播放更高", report["notes"][1])

    def test_incomplete_and_invalid_fields(self):
        for obj in ({"variant": ""}, {"views": -1}, {"status": "待发布"},
                    {"interactions": 0.5}, {"scheduled": "2026-02-30T12:00"}):
            with self.subTest(obj=obj), self.assertRaises(ValueError):
                sample(**obj)

    def test_shot_boundary(self):
        self.assertTrue(editor.clean_shots([dict(a=8, b=8.05)], 9))
        with self.assertRaises(ValueError):
            editor.clean_shots([dict(a=8, b=8.049)], 9)


class Workspace(unittest.TestCase):
    def setUp(self):
        self.c = sqlite3.connect(":memory:")
        self.c.row_factory = sqlite3.Row
        self.addCleanup(self.c.close)
        self.enterContext(patch.object(lab.db, "connection",
                                      lambda *args: contextlib.nullcontext(self.c)))
        self.space = SimpleNamespace(MEMBER_ID=1)

    def call(self, action, **kwargs):
        return lab.dispatch(dict(id=1, role="owner"), dict(action=action, **kwargs), self.space)

    def test_snapshot_scope(self):
        self.c.executescript("""
        CREATE TABLE measurements(aid, object, title, count, at, published, job, flag);
        INSERT INTO measurements VALUES
            (1,'v','old',2,1,1,1,'ok'),(1,'v','new',9,2,1,2,'ok'),
            (1,'v','bad',7,3,1,3,'error'),(2,'w','other',12,1,1,1,'ok');
        """)
        visible = [dict(id=1, handle="demo", platform="x")]
        with patch.object(lab.db, "roster", return_value=visible):
            records = lab.works(self.c, {})
        self.assertEqual([(r["title"], r["views"]) for r in records], [("new", 9)])

    def test_concurrent_edit_and_duplicate(self):
        row = sample(reference="1/v")
        key = self.call("save", item=row)
        with self.assertRaises(ValueError):
            self.call("save", item=row)
        self.call("save", id=key, revision=1, item=row)
        with self.assertRaises(ValueError):
            self.call("remove", id=key, revision=1)
        self.assertFalse(lab.rows(self.c, 2))
        self.assertTrue(self.call("remove", id=key, revision=2))

    def test_region_scope(self):
        self.call("save", item=sample(region="east"))
        self.call("save", item=sample("B", region="west"))
        stats = self.call("compare", experiment="hook", region="east")
        self.assertEqual(stats["overall"]["B"]["n"], 0)
        self.assertEqual(len(stats["breakdown"]), 1)

    def test_plan_creates_two_private_drafts_once(self):
        plan = dict(title="Sky", subject="Clouds", platform="x", account="demo",
                    experiment="Opening", A="clouds", B="letter")
        with self.assertRaises(ValueError):
            self.call("plan", **{**plan, "A": "letter"})
        self.assertEqual(lab.rows(self.c, 1), [])
        self.assertEqual(self.call("plan", **plan), "Opening")
        with self.assertRaises(ValueError):
            self.call("plan", **plan)
        drafts = lab.rows(self.c, 1)
        self.assertEqual(len(drafts), 2)
        self.assertEqual({d["variant"]:d["angle"] for d in drafts}, {"A":"clouds","B":"letter"})
        self.assertTrue(all(d["status"] == "草稿" and d["views"] is None for d in drafts))
        self.assertEqual(lab.rows(self.c, 2), [])

    def test_window_and_account_scope(self):
        for window, account in (("24", "pony"), ("72", "pony"), ("24", "other"), ("", "pony")):
            self.call("save", item=sample(window=window, account=account))
        stats = self.call("compare", experiment="hook", account="pony", window="24")
        self.assertEqual(stats["overall"]["A"]["n"], 1)

    def test_rights(self):
        with self.assertRaises(PermissionError):
            lab.dispatch(dict(id=2, role="staff"), dict(action="list"), self.space)
        with self.assertRaises(ValueError):
            self.call("archive", id=1, rights=False)

    def test_shared_paths(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, PONY_SHARED_DIR=tmp):
            with self.assertRaises(ValueError):
                lab.shared_entry(lab.folder(), "../other")
            with self.assertRaises(ValueError):
                self.call("share", rights=False)


if __name__ == "__main__":
    unittest.main()
