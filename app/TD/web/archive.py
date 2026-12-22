"""Durable local history. Never keep share text, credentials or upstream errors."""
from pathlib import Path
import json
import threading
import time
from .vault import seal, unseal

class Archive:
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.RLock()
        self.rows = {}
        self.warning = ''
        if self.path.is_file():
            try:
                rows = json.loads(unseal(self.path.read_text(encoding='ascii')))
                self.rows = {v['id']:v for v in rows if isinstance(v,dict) and 'id' in v}
            except (OSError, ValueError, TypeError):
                self.warning = '当前用户无法读取历史文件，原文件已保留。'

    def put(self, flow):
        if self.warning:
            return
        row = flow.public()
        row.update(share='', archived=True, savedAt=int(time.time()), download_id=None,job_id=None)
        if row.get('error'):
            row['error'] = '先前任务未完成，请检查设置或重新导入。'
        row.pop('variant_fallback',None)
        with self.lock:
            self.rows.pop(row['id'], None)
            self.rows = {row['id']:row, **dict(list(self.rows.items())[:19])}
            try:
                data = seal(json.dumps(list(self.rows.values()),ensure_ascii=False,separators=(',',':')))
                self.path.parent.mkdir(exist_ok=True, parents=True)
                tmp = self.path.with_suffix('.part')
                tmp.write_text(data,encoding='ascii')
                tmp.replace(self.path)
            except OSError:
                self.warning = '历史文件写入失败。请在退出前保存成品和文案。'

    def read(self):
        with self.lock:
            return {'ok':True,'flows':list(self.rows.values()),'warning':self.warning}

