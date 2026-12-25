# 开发与验收

## 代码入口

- `app/workbench/run.py` 提供本机服务、会话与静态资源白名单。新增功能模块时需在入口模块导入并在白名单登记。
- `home.html` 是主入口，保留旧版外壳，功能模块由 `features.js` 通过原生 ES Modules 引入。新模块优先显式导入依赖，旧代码需要的入口由桥接层导出。浏览器调试的是仓库原文件，不生成拼接副本。
- `app/TD/web/static/index.html` 由视频工具的「分步处理」嵌入使用。与主工作台共用鉴权和文件访问规则。不要把它作为另一个独立工作台部署。
- `metrics.py` 承担汇总口径，`business.py` 负责周期核对、修订与业务分派。脚本意图和分镜校验在 `storyboard.py`，助手会话与调度在 `agent.py`。实验记录、样本匹配和显式文件共享见 `lab.py`。

## 验证

Windows x64 上准备 Node.js 22、npm、Chrome，运行 `./verify.ps1`。它会校验桌面和视频依赖，执行六组 Python 测试，检查 JS 语法、Oxlint correctness 规则、网络请求与创意 API 的严格类型，按锁安装浏览器测试依赖并构建桌面入口。覆盖率统计 app/workbench 和 app/TD 的 Python 代码，排除运行时、数据和测试脚本。行覆盖率低于 30% 会失败，明细保存在 .test-tools/coverage.json。coverage.py 7.10.7 的 win_amd64 CPython 3.13 wheel SHA-256 固定在 run_checks.py。首次准备和 npm 需要联网。测试只使用合成样本及回环接口，无需模型或采集密钥。

- check_features.py 覆盖雷达、热词、趋势、创意和采集等逻辑，并用本机 FFmpeg 真正合成视频。生成服务使用模拟响应。单独运行时可加 --require-video 来强制执行视频测试。
- check_workspace.py 覆盖 HTTP 登录、请求校验、文件及成员隔离、静态资源、采集适配器、经营统计与助手。
- check_local_admin.py 覆盖权限、归档、匿名反馈及手动备份恢复。
- check_pony.py 覆盖实验记录、配对、观察窗口及素材协作。check_models.py 覆盖模型配置与协议。app/workbench/test_clock_reply.py 覆盖时间问答。
- `npm test` 在临时目录开启服务，使用 Chrome 操作工作台和创建 A/B 草稿。使用 `node check_ui.cjs --screenshots` 以合成记录刷新说明截图。
- 测试覆盖首页错误恢复、画布和动作迁移入口、A/B 三种模式及视频片段内容。第三方服务、原生窗口、整片观感和全平台适配仍需单独验证。涉及收费接口的联调应单独申请并隔离样本。

## 交付

版本变更同时更新 VERSION、README、CHANGELOG 和导航。使用可独立审查的提交，保留测试和复现步骤，不收录真实工作目录、密钥、日志、原片或导出。开发分支随时可能变化。发布时从干净提交执行验证，再运行下列命令。

```powershell
.\app\TD\runtime\python\python.exe -B -X utf8 package_windows.py
```

便携包只从 Git HEAD 中收录程序、启动器、组件清单、简明说明和许可，加入经过校验的 Python、WebView2 文件和本机桌面构建。输出位于 dist，包含 ZIP 和 SHA256SUMS.txt。用 `Get-FileHash -Algorithm SHA256` 比对。交付后核对标签对应的提交及校验值，已发布标签不得移动。历史资源仍在旧提交中，只取最新版可使用 `git clone --depth 1 https://github.com/Zerken-Ma/planet-pony.git`。

## 在 GitHub 发布

在主分支准备好版本号、变更记录和对应的 `releases/v版本号.md`。维护者核对完成后，使用只含一行的发布提交，例如 `release: v2.3.0`。也可以在主分支的 Windows checks 手动运行并选中 publish。普通提交和拉取请求仅触发检查及构建。

发布任务要求 Windows 测试与打包通过、版本号与发布说明匹配，随后在独立任务中核对 ZIP 校验值并创建对应标签和 Release。若标签已存在，流程停止，不更新旧标签。下载包包含未签名桌面程序。请在 Releases 页面确认来源及对应的 SHA256SUMS.txt，勿把校验值当作代码签名。
