"""Windows build helper. Never downloads or executes remote installers."""
from pathlib import Path
import hashlib,json,os,shutil,sys,subprocess
root=Path(__file__).resolve().parent
app=root/'app'
wb=app/'workbench'
media=app/'TD/runtime/ffmpeg'
def prepare():
    media.mkdir(parents=True,exist_ok=True)
    for tool in ('ffmpeg.exe','ffprobe.exe'):
        target=media/tool
        if target.is_file():continue
        local=shutil.which(tool)
        if local and Path(local).resolve()!=target.resolve():
            temp=target.with_suffix('.part')
            shutil.copyfile(local,temp)
            temp.replace(target)
        else:
            print('可双击 VideoTools.cmd 安装视频组件。缺少 '+tool+'，本地视频功能暂不可用。')
def desktop():
    csc = Path(os.environ['SystemRoot']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    exe = root / 'PathPony.exe'
    def digest(file):
        return hashlib.sha256(file.read_bytes()).hexdigest()
    build = root / 'PathPony.build.json'
    sources = [wb / 'native.cs', wb / 'native/ark.ico', app / 'Microsoft.Web.WebView2.Core.dll',
               app / 'Microsoft.Web.WebView2.WinForms.dll', Path(__file__)]
    inputs = {src.name: digest(src) for src in sources}
    if exe.is_file() and build.is_file():
        try:
            if json.loads(build.read_bytes()) == dict(inputs=inputs, executable=digest(exe)):
                return exe
        except (ValueError, OSError):
            pass
    if not csc.is_file():
        raise SystemExit("缺少 .NET Framework 编译器，请使用 Start.cmd 打开浏览器版。")
    subprocess.run([str(csc), '/nologo', '/codepage:65001', '/platform:x64', '/target:winexe', '/optimize+',
                    '/win32icon:' + str(wb / 'native/ark.ico'), '/out:' + str(exe),
                    '/r:' + str(app / 'Microsoft.Web.WebView2.Core.dll'),
                    '/r:' + str(app / 'Microsoft.Web.WebView2.WinForms.dll'),
                    '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', str(wb / 'native.cs')], check=True)
    build.write_text(json.dumps(dict(inputs=inputs, executable=digest(exe))), encoding='utf8')
    return exe
if __name__ == '__main__':
    prepare()
    if '--desktop' in sys.argv:
        exe = desktop()
        if '--build-only' not in sys.argv:
            os.startfile(exe)
