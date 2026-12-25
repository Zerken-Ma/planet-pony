# PathPony · 寻径小马

**Windows 10 / 11 x64　·　v2.4.0　·　[GPL-3.0-only](LICENSE)**

PathPony is a local-first Windows workspace for short-video operations. Track account performance, plan AI storyboards, edit authorized clips, and compare historical posts. The interface is in Chinese.

寻径小马是面向短视频运营的本机工作台。你可以离线比较脚本，按需接入社交平台数据和自己的模型。发布协作保存草稿、成片与排期，最终由使用者在平台发布。

[2.4.0 固定版源码](https://github.com/Zerken-Ma/planet-pony/archive/refs/tags/v2.4.0.zip)　·　[Windows 便携包与校验值](https://github.com/Zerken-Ma/planet-pony/releases/tag/v2.4.0)　·　[下载开发分支 ZIP](https://github.com/Zerken-Ma/planet-pony/archive/refs/heads/main.zip)　·　[接入模型](#接入模型)　·　[更新记录](CHANGELOG.md)　·　[开发和测试](CONTRIBUTING.md)

![日常复盘，使用合成作品数据](docs/lab.png)

## 快速试用

**Windows 便携包**已内含 Python、桌面程序与 WebView2 连接组件。解压后直接双击 **PathPony.exe**（需系统 WebView2 Runtime）或 **Start.cmd**。下载源码的用户请按下面的步骤准备环境。

1. 将源码 ZIP 完整解压到可写目录，双击 **Start.cmd**。首次准备会从 Python 官网下载固定版本的 Windows 嵌入式运行环境并校验 SHA-256。后续在本机使用。工作台从 127.0.0.1 的 18660 端口起查找空闲端口，运行时请保留命令行窗口。
2. 无需平台账号或密钥。点 **离线试用 → 设计 A/B 脚本**，填写题材、账号、地区和两种开场，例如「信封特写」和「小马跃过云海」。点 **创建两条草稿**，在「发布协作」查看和编辑。点 **让小马写 A/B 脚本** 可将要求带入输入框，配置模型后自行发送。
3. 也可用 **Desktop.cmd** 启动桌面窗口。首次启动额外从 NuGet 下载校验后的 WebView2 SDK 组件，使用系统 .NET Framework 4.x 编译器构建。需要已安装 WebView2 Runtime。构建输入和程序校验值不变时复用本机 EXE。缺少编译器或 WebView2 时可使用浏览器入口。
4. 需要视频处理时，双击 **VideoTools.cmd** 确认下载 FFmpeg 和 ffprobe（约 114 MiB），完成后重新启动工作台。只安装到项目内，无需修改系统 PATH。也可以提前安装带 libx264 的 FFmpeg 并加入 PATH。视频工具不随源码分发。

Windows 首次准备需要 PowerShell 5.1 和 curl.exe。若 Windows 标记下载文件，在解压前用 PowerShell 运行 `Get-FileHash .\PathPony-2.4.0-windows-x64.zip -Algorithm SHA256`，和同一 Release 的 SHA256SUMS.txt 核对。仅在来源可信、校验一致且设备策略允许时，右键 ZIP → 属性 → 解除锁定 → 应用，再解压。若无该选项则略过。组织策略阻止运行时请联系设备管理员。离线部署、依赖版本及校验方式见[运行组件](app/TD/LICENSE-第三方组件.md)。桌面程序目前没有代码签名。请保留原有目录备份，关闭应用后在独立目录解压新版，再按需迁移本机数据，不要把运行目录提交到 Git。

## 各功能需要什么

| 功能 | 所需服务或组件 |
| --- | --- |
| 离线录入、发布计划、查看已有记录、历史样本比较 | 首次准备好 Python 后即可使用 |
| TikTok、Instagram、X 账号采集 | 本机所有者在「偏好设置 → 数据采集与授权链接」填写 TikHub Key。实际请求可能计费 |
| YouTube 公开频道与作品 | 在同一处填写已启用 YouTube Data API v3 的 Google 项目密钥，消耗项目配额。新数据在频道视图单列 |
| 跨平台授权链接下载 | 在当前成员的偏好设置填写 TikHub Key。只处理有权使用的链接 |
| 本地视频优化、合成、审片 | FFmpeg 和 ffprobe，部分功能另需视觉模型 |
| 小马对话、脚本、翻译、图片理解 | 自行配置兼容模型。视频关键帧需要 FFmpeg。可选的在线动作迁移另需 RunningHub 授权并上传素材 |

登记公开主页后在「数据采集」选择平台、账号并核对费用。「保存密钥」仅在本机检查格式，不代表第三方已授权。采集失败或缺少有效记录时，缺项不补零。共享仅限显式配置的本地共享目录。本机成员和权限控制不提供跨设备账号同步。

![首次启动时的纯色工作台](docs/overview.png)

## 从选题到发布

1. **查看数据**　在账号管理登记公开主页。数据采集支持 TikTok、Instagram、YouTube 和 X，需自行配置对应服务。看板、经营分析和每日分析按已有记录展示趋势。
2. **确定选题**　在选题雷达查看作品表现，将想复用的思路放入素材库，记录授权范围、题材和负责人。
3. **制作成片**　用「视频轻微优化」做自然均衡、轻微降噪、色彩或亮度调整，也可以仅转码或保留原片。在「精细化制作」里调整镜头、合成并审片。
4. **准备发布**　在「发布协作」里归档审片通过的最新成片，选择平台、账号，填写文案与北京时间。支持筛选排期、预览、下载成片和复制文案。由成员核对后手动在平台发布，再将状态改为「已发布」。
5. **复盘表现**　回填同一观察周期的指标，或从最近 300 条可见采集作品中带入播放快照。实验样本和发布计划共用同一条内容记录。

**仅限原创或已获授权的素材。拒绝将本工具用于视频搬运、侵权转载、冒充原创或规避平台审核。** 画面优化会另存文件，保留源视频。使用第三方服务时请核对授权、平台规则和费用。

## A/B 实验室 · 日常复盘与配对分析

每天发一两条，用默认的 **日常复盘**。选一条作品就能看读数，两种开场都有数据时展示各组中位数和代表作品，不判输赢。从采集记录带入作品时，系统会找同账号发布前 24 小时内最后一次有效粉丝读数，标明估计和采集时间。可以修正，缺失留空。

需要验证脚本方向时，再选择 **全部配对** 或 **仅看已配对**。后者列出未匹配作品和原因，保留原始记录。至少 8 对才进入检验，实用门槛取 10 次播放和配对 A 组中位数的 10% 中较大值。这两个条件目前固定。按当次平台和地区组合数做 Bonferroni 校正，报告配对差、同时置信区间和校正后的 p 值。历史比较不能证明因果。

[查看配对规则、缺失值处理和完整示例](docs/ab.md)

## 接入模型

在左侧 **偏好设置** 或小马助手的 **设置连接** 中自行配置。公开版初次启动没有启用任何模型，也没有内置公司地址或密钥。已有公司网关的用户可按授权自行接入。

1. 选择服务，核对地址和协议。默认使用 Chat Completions，支持 Responses 的服务也可手动切换。地域、工作空间或网关路径有区别时，按服务商控制台修改地址。
2. 填入个人 API Key。点击 **获取模型列表** 选择默认模型，或直接填写准确的模型 ID。列表可能包含不支持对话的模型，服务不提供列表时也能保存。
3. 点击 **保存并启用**。模型通过验证后即可用小马对话、写分镜和翻译。**测试连接** 只测试，不保存。验证会请求测试短句或合成色块，可能计费。
4. 需要分析图片或视频时，展开 **按功能选模型** 指定视觉模型。支持图片的模型可以按关键帧理解视频。原生视频使用 Chat Completions 的 `video_url` 数据输入，需要服务商和模型同时支持。视觉验证不代表支持生成图片或视频。

| 类型 | 选择方式 |
| --- | --- |
| 国际服务预设 | OpenAI、[Google Gemini](https://ai.google.dev/gemini-api/docs/openai)、[Anthropic Claude](https://platform.claude.com/docs/en/api/openai-sdk)、OpenRouter。Gemini 和 Claude 使用各自的 OpenAI 兼容接口。 |
| 中国大陆服务预设 | DeepSeek、通义千问、Kimi、智谱 GLM、[MiniMax](https://platform.minimax.cn/docs/api-reference/text-openai-api)、火山方舟。方舟可填写推理接入点 ID。 |
| 本机服务 | 先启动 [Ollama](https://docs.ollama.com/api/openai-compatibility) 或 [LM Studio](https://lmstudio.ai/docs/developer/openai-compat)，再选择对应预设。回环地址可以使用 HTTP，服务未启用鉴权时密钥可留空。 |
| 自定义接口 | 填写兼容上述协议的 Base URL，例如 `https://example.org/v1`。远程接口需要 HTTPS 和 Bearer 密钥。仅支持专有协议的接口需要自备兼容网关。 |

每位成员可为每个预设及自定义接口各保存一份配置，同时启用一个服务。默认模型可由同一服务下的对话、文案、翻译和视觉选型分别覆盖。密钥通过当前 Windows 用户的 DPAPI 在本机加密保存。更换地址需要重新填密钥，验证失败保留原配置。旧版未绑定地址的密钥需要重新填写。

<details>
<summary>查看设置界面</summary>

![个人模型设置，示例选择 DeepSeek，密钥留空](docs/models.png)

</details>

## 可选配置

在启动前设置环境变量，改动后重新启动。配置示例使用 PowerShell，示例路径和域名需换成自己有权使用的资源。

| 变量 | 用途 |
| --- | --- |
| `PONY_AI_HOST` | 可选。只填 HTTPS 主机名，用于预填自定义地址的 `/v1` 路径，不会自动连接。 |
| `PONY_DEFAULT_MODEL` | 可选。预填自定义服务的默认模型 ID。 |
| `PONY_SHARED_DIR` | 已有的可信团队目录绝对路径。未设置时仅本机使用。 |
| `PONY_SCHEDULE` | 设置为 `1` 才启动定时采集和雷达等后台任务。 |
| `ARK_LOCAL_PORT` | 本机服务起始端口。 |

```powershell
$env:PONY_SHARED_DIR = 'D:\Shared\Videos'
.\Start.cmd
```

共享时，成员在「发布协作」中选择成片并确认授权。工作台会在共享目录下的 `PlanetPony` 子目录写入视频、校验值、标题、文案、平台、账号昵称、题材、地区和排期。其他成员在同一共享目录下点「读取共享目录」，核对来源后导入草稿。每个视频上限 4 GiB。目录权限由文件系统管理，目录内成员可以读取共享内容。删除本机记录不会撤回已共享文件。

## 数据和维护

- 同一台设备可设置所有者密码、添加成员并限制可见范围。账号登记不收集社交平台登录密码和二次验证信息。
- 运行数据保存在项目本机目录。更新前关闭应用并备份工作目录，尤其是 `app/TD/web/data/`、原片和导出文件。请勿把运行目录或个人配置提交到仓库。
- 模型推理、联网检索和第三方采集会向相应服务发出请求，可能产生费用。发送前检查素材和数据的授权范围。
- 工作台直接加载独立脚本，前端无需生成步骤。提交前执行 `./verify.ps1`。更多说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可与来源

此仓库延续项目维护者另一账号的 [mzf-ui/planet-pony 2.0.0](https://github.com/mzf-ui/planet-pony/tree/955b6f1f562854a845eecc337ee21763a9d61b5d)。该历史快照未附项目级 LICENSE。维护者确认 mzf-ui 和 Zerken-Ma 两个账号下的本项目自有代码（包括 2.0.0 继承的自有代码）均由同一维护者授权。自 2.1.0 起，此仓库的自有代码采用 GNU General Public License v3.0 only（SPDX 标识 `GPL-3.0-only`）。详见 [LICENSE](LICENSE)。本说明不更改历史仓库。

第三方运行组件沿用各自条款，见[运行组件](app/TD/LICENSE-第三方组件.md)。代码许可不另行授予项目名称、角色形象或标识的商标使用权。
