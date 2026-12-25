"""Package only committed files, verified dependencies and the local desktop build."""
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
    subprocess.run(['git', 'archive', '--format=zip', '--prefix=' + root + '/', '-o', archive, 'HEAD'], check=True)
    lock = json.loads(Path('dependencies.lock.json').read_bytes())
    build = json.loads(Path('PathPony.build.json').read_bytes())
    with zipfile.ZipFile(archive, 'a', compression=zipfile.ZIP_DEFLATED) as z:
        for rel in z.namelist():
            if '/web/data/' in rel or rel.endswith(('.mp4','.db','.dpapi','.pfx','.key','.env')):
                raise ValueError('Unexpected file: ' + rel)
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
        if z.testzip():
            raise ValueError('ZIP checksum failure')
    digest = sha256(archive.read_bytes())
    (out / 'SHA256SUMS.txt').write_text(f'{digest}  {archive.name}\n', encoding='ascii')
    print(archive, digest)


if __name__ == '__main__':
    package()
