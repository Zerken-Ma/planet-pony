# 运行组件与来源

公开仓库只保留源码与依赖锁。程序用 Python 标准库，无需 pip 安装。Windows 10/11 x64 需 PowerShell 5.1 与系统 curl.exe。首次运行时 [prepare.ps1](../../prepare.ps1) 按 [dependencies.lock.json](../../dependencies.lock.json) 校验下载包和解压后的每个文件。后续文件匹配就跳过下载。按需准备，不写系统目录。

| 文件或依赖 | 用途与来源 |
| --- | --- |
| python.zip | [CPython 3.13.9 嵌入式 x64](https://www.python.org/ftp/python/3.13.9/python-3.13.9-embed-amd64.zip)，保留包内 LICENSE.txt，路径为 app/TD/runtime/python/ |
| wv.zip | 仅桌面版需要。[WebView2 SDK 1.0.2903.40](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) 的 NuGet 包，选取两个 net462 DLL 与 x64 加载器，见 [WebView2 许可](../WebView2-LICENSE.txt)。桌面窗口还依赖系统的 .NET Framework 编译器和 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) |
| ff.zip | 仅视频处理需要。[Gyan Windows FFmpeg 9.1 essentials](https://github.com/GyanD/codexffmpeg/releases/tag/9.1) 提供 ffmpeg.exe 与 ffprobe.exe，直接从该项目下载。源码及便携包均不再分发 FFmpeg。也可使用自己安装的支持 libx264 的版本 |
| playwright-core | 仅开发测试需要。Node.js 22、npm 和已安装的 Chrome，依赖版本由 package-lock.json 固定 |

离线部署时，可在联网机器按依赖锁中的 URL 下载原始压缩包，分别命名为表中对应的文件名，复制到如 D:\PonyCache 的目录。不要重新压缩。进入项目根目录后运行下列命令。仅浏览器版可省略 -Desktop。第二条命令只用于需要视频处理的设备。

```powershell
.\prepare.ps1 -Desktop -Cache D:\PonyCache
.\prepare.ps1 -Video -Cache D:\PonyCache
```

更新依赖时应检查上游来源、文件、许可和校验值，同步修改锁文件并从干净目录重新验收。SHA-256 用于检测内容差异。未对本地编译的 PathPony.exe 进行 Authenticode 签名。
