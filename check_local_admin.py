"""Offline checks for the public workspace. Use a fresh local database per test."""
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

APP = Path(__file__).resolve().parent / "app"
sys.path[:0] = [str(APP / "workbench"), str(APP / "TD")]
import appdb
import business
import systemdesk


class LocalAdministration(unittest.TestCase):
    owner = dict(id=1, role="owner")
    staff = dict(id=2, role="staff")

    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.multiple(appdb, DATA=root, LOCAL_HISTORY=root / "matrix-history"))
        appdb.init()
        with appdb.connection(True) as c:
            c.execute("insert into members(id,name,role,digest) values(2,'Tester','staff','')")
        appdb.manage(dict(edit="register", entries=[dict(platform="tiktok", handle="demo_account")]))
        with appdb.connection() as c:
            self.account, = appdb.roster(c, self.owner)

    def test_local_grants(self):
        with appdb.connection() as c:
            self.assertEqual(appdb.roster(c, self.staff), [])
        grant = dict(action="scope", uid=2, mode="accounts", items=[self.account["id"]])
        with self.assertRaises(PermissionError):
            systemdesk.dispatch(self.staff, grant)
        systemdesk.dispatch(self.owner, grant)
        with appdb.connection() as c:
            visible, = appdb.roster(c, self.staff)
            self.assertEqual(visible["id"], self.account["id"])
            self.assertFalse(business.patch_mode(c, self.staff))
            self.assertEqual(business.patch_mode(c, self.owner), "local")

    def test_pause_and_archive_preserve_history(self):
        p = self.account
        request = dict(action="pauseAccount", aid=p["id"], paused=True, epoch=p["pause_epoch"],
                       identity=[p["platform"], p["handle"], p["public_handle"]])
        self.assertFalse(business.dispatch(self.owner, request)["queued"])
        with self.assertRaises(ValueError):
            business.dispatch(self.owner, request)
        archive = dict(edit="archiveChecked", ids=[p["id"]], collector=True,
                       identity=[p["reg_id"], p["platform"], p["handle"], p["label"], p["owner"]])
        with self.assertRaises(ValueError):
            appdb.manage(dict(archive, identity=[]))
        appdb.manage(archive)
        with appdb.connection() as c:
            self.assertEqual(appdb.roster(c, self.owner), [])
        appdb.manage(dict(edit="recover", ids=[p["id"]]))
        with appdb.connection() as c:
            restored, = appdb.roster(c, self.owner)
            self.assertEqual(restored["id"], p["id"])
            self.assertTrue(restored["paused"])

    def test_anonymous_feedback_and_owner_progress(self):
        result = systemdesk.dispatch(self.staff, dict(action="submit", body="请增加筛选项"))
        row, = result["rows"]
        self.assertFalse({"uid", "author", "name"} & row.keys())
        change = dict(action="status", id=row["id"], changed=row["changed"], status=2)
        with self.assertRaises(PermissionError):
            systemdesk.dispatch(self.staff, change)
        systemdesk.dispatch(self.owner, change)
        rows = systemdesk.dispatch(self.staff, dict(action="feedback"))["rows"]
        self.assertEqual(rows[0]["status"], 2)
        self.assertEqual(rows[0]["delivery"], "local")

    @unittest.skipUnless(sys.platform == "win32", "Uses Windows DPAPI")
    def test_verified_restore_does_not_replace_active_roster(self):
        sid = systemdesk.dispatch(self.owner, dict(action="backup"))
        appdb.manage(dict(edit="archive", ids=[self.account["id"]]))
        with self.assertRaises(ValueError):
            systemdesk.dispatch(self.owner, dict(action="restore", id=sid))
        result = systemdesk.dispatch(self.owner, dict(action="restore", id=sid, confirm=sid))
        restored = Path(result["path"]) / "ark.db"
        self.assertTrue(restored.is_file())
        db = sqlite3.connect(restored)
        self.addCleanup(db.close)
        self.assertEqual(db.execute("select archived from roster").fetchone()[0], 0)
        with appdb.connection() as c:
            self.assertEqual(appdb.roster(c, self.owner), [])


if __name__ == "__main__":
    unittest.main()
