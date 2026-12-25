"""Package only committed files, verified dependencies and the local desktop build."""
import io
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def package():
    version = Path('VERSION').read_text().strip()
    root = 'PathPony-' + version
    out = Path('dist')
    out.mkdir(exist_ok=True)
    archive = out / (root + '-windows-x64.zip')
    # Use a small explicit runtime list. The separate source archive retains all development files.
    allowed = ['Start.cmd', 'Desktop.cmd', 'VideoTools.cmd', 'VERSION', 'LICENSE', 'prepare.ps1',
               'bootstrap.py', 'dependencies.lock.json', '使用说明.txt', 'app']
    raw = subprocess.check_output(['git', 'archive', '--format=zip', 'HEAD', '--', *allowed])
    with zipfile.ZipFile(io.BytesIO(raw)) as src, zipfile.ZipFile(
            archive, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for item in src.infolist():
            path = Path(item.filename)
            if item.is_dir() or path.name.startswith('test_'):
                continue
            if set(path.parts) & {'data', 'out', 'raw', 'runtime'} or path.suffix.lower() in (
                    '.mp4', '.db', '.dpapi', '.pfx', '.key', '.env', '.log', '.sqlite', '.sqlite3'):
                raise ValueError('Unexpected file: ' + item.filename)
            z.writestr(root + '/' + item.filename, src.read(item))
        if src.read('VERSION').decode().strip() != version:
            raise ValueError('Commit VERSION before packaging')
        lock = json.loads(src.read('dependencies.lock.json'))
        build = json.loads(Path('PathPony.build.json').read_bytes())
        for name in ('python','wv'):
            entry = lock[name]
            for src, checksum in entry['files'].items():
                rel = entry['destination'] + '/' + Path(src).name
                data = Path(rel).read_bytes()
                if sha256(data) != checksum:
                    raise ValueError('Unexpected runtime file: ' + rel)
                z.writestr(root + '/' + rel, data)
        for rel, checksum in build['inputs'].items():
            paths = [k for k in z.namelist() if k.endswith('/' + rel)]
            if len(paths) != 1 or sha256(z.read(paths[0])) != checksum:
                raise ValueError('Desktop build is out of date: ' + rel)
        binary = Path('PathPony.exe').read_bytes()
        if sha256(binary) != build['executable']:
            raise ValueError('Desktop build changed')
        z.writestr(root + '/PathPony.exe', binary)
        z.write('PathPony.build.json', root + '/PathPony.build.json')
    with zipfile.ZipFile(archive) as z:
        files = {n.split('/', 1)[1] for n in z.namelist()}
        required = {'使用说明.txt', 'app/workbench/features.js', 'app/workbench/home.html',
                    'app/workbench/lab_stats.py', 'app/TD/runtime/python/python.exe', 'PathPony.exe'}
        if not required <= files or any(n.startswith(('.github/', 'docs/', 'check_', 'releases/')) for n in files):
            raise ValueError('Invalid portable layout')
        if z.testzip():
            raise ValueError('ZIP checksum failure')
    digest = sha256(archive.read_bytes())
    (out / 'SHA256SUMS.txt').write_text(f'{digest}  {archive.name}\n', encoding='ascii')
    print(archive, digest)


if __name__ == '__main__':
    package()
