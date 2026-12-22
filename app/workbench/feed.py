"""Follow the local daily collector in read-only mode. Never write to its database."""
import os, sqlite3, threading, hashlib
from pathlib import Path
from matrix import reader

def _signature(root):
    db=root/'data/tiktok_trial.db'
    def stat(path):
        try:
            v=path.stat()
            return (v.st_size,v.st_mtime_ns)
        except OSError:return (0,0)
    return tuple(stat(p) for p in (db,db.with_name(db.name+'-wal'),root/'output'))

_lock=threading.RLock()
_last=(None,None)
def source():
    import appdb as a
    return a.LOCAL_HISTORY

def revision():
    root=source()
    return hashlib.sha256(repr((root,_signature(root))).encode()).hexdigest()[:16]

def status(c):
    import appdb as a
    root=source()
    db=root/'data/tiktok_trial.db'
    job=c.execute("select max(id),max(closed) from jobs where closed is not null").fetchone()
    mode='live' if root!=a.LOCAL_HISTORY and db.is_file() else 'snapshot' if db.is_file() else 'local'
    import syncdesk
    team=root==syncdesk.client_base()
    return dict(mode='team' if team else mode,revision=revision()+'-'+str(job[0] or 0),until=a.today().isoformat(),
        received=syncdesk.stamp() if team else '')

def inventory(db):
    dates=db.execute("select min(d),max(d),count(distinct d) from (select date(captured_at,'+8 hours') d from account_snapshots union select date(captured_at,'+8 hours') from post_snapshots)").fetchone()
    return list(dates)
