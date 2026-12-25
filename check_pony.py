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

    def matched(self, differences):
        records = []
        for i, delta in enumerate(differences):
            for g, n, hour in (("A", 100 + i, 10), ("B", 100 + i + delta, 11)):
                records.append(sample(g, n, account="pony", subject="clouds", angle=g,
                                      title=str(n), window="24", region="SG", followerBase=1000,
                                      publishedAt=f"2026-04-{i + 1:02}T{hour}:00"))
        return records

    def test_review_uses_paired_evidence(self):
        rows = self.matched([30] * 7 + [9000])
        review = lab.compare(rows)["review"]
        self.assertEqual(review["pick"], "B")
        evidence = review["evidence"]
        self.assertEqual(evidence["p"], 2 / 256)
        self.assertEqual((evidence["median"], evidence["low"], evidence["high"]), (30, 30, 9000))
        self.assertEqual([w["views"] for w in review["works"]], [103, 133])
        self.assertEqual(lab.compare(rows[::-1]), lab.compare(rows))
        self.assertEqual(lab.compare(self.matched([-20] * 8))["review"]["pick"], "A")

    def test_no_direction_when_confounded(self):
        rows = self.matched([20] * 8)
        for key, value in (("subject", "other"), ("account", "other"), ("region", "US"),
                           ("region", ""), ("window", "72"), ("angle", "new"), ("platform", "x"),
                           ("status", "草稿"), ("views", None), ("followerBase", None),
                           ("followerBase", 1101), ("publishedAt", "2026-04-01T18:00"),
                           ("publishedAt", "2026-04-04T10:10"), ("publishedAt", "2026-05-01T10:00"),
                           ("publishedAt", "2026-04-01T11:00")):
            with self.subTest(field=key, value=value):
                changed = [{**rows[0], key: value}] + rows[1:]
                self.assertFalse(lab.compare(changed)["review"]["pick"])
        for key in ("publishedAt", "followerBase", "window"):
            legacy = [{k: v for k, v in row.items() if k != key} for row in rows]
            self.assertFalse(lab.compare(legacy)["review"]["pick"])

    def test_small_unbalanced_and_negligible(self):
        rows = self.matched([25] * 20)
        uneven = [r for i, r in enumerate(rows) if i < 6 or r["variant"] == "B"]
        for batch in (uneven, rows[:6], self.matched([1] * 15),
                      self.matched([50] * 5 + [-50] * 3), self.matched([0] * 8)):
            self.assertFalse(lab.compare(batch)["review"]["pick"])
        tied = lab.compare(self.matched([0] * 8))["review"]["evidence"]
        self.assertEqual((tied["nonzero"], tied["p"]), (0, 1))

    def test_published_time_converted(self):
        self.assertEqual(lab.published_time("2026-04-01T22:30:00Z"), "2026-04-02T06:30")
        self.assertEqual(lab.published_time("2026-04-01T22:30:00"), "")
        with self.assertRaises(ValueError):
            sample(publishedAt="2026-02-30T15:12")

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
        self.assertLess(report["A"]["cv"], report["B"]["cv"])
        self.assertGreater(report["B"]["mean"], report["A"]["mean"])
        self.assertFalse(report["review"]["pick"])

    def test_incomplete_and_invalid_fields(self):
        for obj in ({"variant": ""}, {"views": -1}, {"status": "待发布"},
                    {"interactions": 0.5}, {"scheduled": "2026-02-30T12:00"}):
            with self.subTest(obj=obj), self.assertRaises(ValueError):
                sample(**obj)

    def test_daily_describes_even_small_samples(self):
        report = lab.compare([sample(), sample("B", 123)], mode="daily")["review"]
        self.assertIn("A 10", report["title"])
        self.assertIn("B 123", report["title"])
        self.assertIn("周期", report["action"])
        self.assertEqual(len(report["works"]), 2)
        self.assertFalse(report["pick"])
        self.assertNotIn("evidence", report)

    def test_only_pairs_retains_excluded_rows_and_ignores_their_outcomes(self):
        batch = self.matched([25] * 8)
        extra = dict(batch[0], title="smaller", publishedAt="2026-04-01T09:45",
                     followerBase=300, views=900000)
        missing = dict(batch[1], publishedAt="", title="missing")
        rows = [extra, missing] + batch
        self.assertFalse(lab.compare(rows)["review"]["pick"])
        report = lab.compare(rows, "matched")
        self.assertEqual(report["A"]["n"], 9)
        review = report["review"]
        self.assertEqual(review["pick"], "B")
        self.assertEqual(review["pairs"], 8)
        self.assertEqual({w["title"] for w in review["excluded"]}, {"smaller", "missing"})
        self.assertEqual(review["evidence"], lab.compare(batch)["review"]["evidence"])
        self.assertEqual(review, lab.compare(rows[::-1], "matched")["review"])
        rows[0]["views"] = None
        self.assertEqual(lab.compare(rows, "matched")["review"]["pick"], "B")
        batch[0]["views"] = None
        self.assertFalse(lab.compare(rows, "matched")["review"]["pick"])

    def test_simultaneous_intervals_and_corrected_p(self):
        rows = self.matched([30] * 8)
        report = lab.compare(rows, "paired", 7)["review"]
        self.assertEqual(report["evidence"]["adjustedP"], 14 / 256)
        self.assertIsNone(report["evidence"]["low"])
        self.assertFalse(report["pick"])
        self.assertEqual(lab.compare(rows, "paired", 6)["review"]["pick"], "B")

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

    def test_prior_snapshot_scoped_and_persisted(self):
        self.c.executescript("""
        CREATE TABLE measurements(aid, object, title, count, at, published, job, flag);
        INSERT INTO measurements VALUES
            (1, 'v','Work',100,'2026-04-02T04:00Z','2026-04-01T12:00+08:00',7,'ok'),
            (1, 'w','Old', 99,'2026-04-03T12:00Z','2026-04-02T12:30Z',8,'ok'),
            (1, '', '',500,'2026-03-31T04:10Z',NULL,1,'ok'),
            (1, '', '',503,'2026-04-01T03:59Z',NULL,2,'ok'),
            (1, '', '',0,'2026-04-01T03:59:30Z',NULL,3,'rejected_zero'),
            (2, '', '',600,'2026-04-01T04:00Z',NULL,4,'ok'),
            (1, '', '',701,'2026-04-01T04:00:01Z',NULL,5,'ok'),
            (1, '', '',790,'2026-04-01T12:00',NULL,6,'ok');
        """)
        visible = [dict(id=1, handle="demo", platform="x")]
        with patch.object(lab.db, "roster", return_value=visible):
            old, work = lab.works(self.c, {})
        self.assertNotIn("followerBase", old)
        self.assertEqual(work["followerBase"], 503)
        self.assertEqual(work["followerAt"], "2026-04-01T11:59:00+08:00")
        self.call("save", item=work)
        self.assertEqual(lab.rows(self.c, 1)[0]["followerAt"], work["followerAt"])
        with self.assertRaises(ValueError):
            lab.clean(dict(work, followerAt="2026-04-01T04:01Z"))

    def test_mode_and_family_passed_to_segments(self):
        for row in Experiments().matched([30] * 8):
            self.call("save", item=row)
        self.assertNotIn("evidence", self.call("compare", experiment="hook")["overall"]["review"])
        self.call("save", item=sample(region="US"))
        report = self.call("compare", experiment="hook", mode="matched")
        self.assertEqual(report["breakdown"][0]["review"]["evidence"]["family"], 2)
        with self.assertRaises(ValueError):
            self.call("compare", experiment="hook", mode="wrong")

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
