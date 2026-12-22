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
