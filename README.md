# PathPony · 寻径小马

**Windows 10 / 11 x64　·　v2.2.0　·　[GPL-3.0-only](LICENSE)**

PathPony is a local-first short-video workspace for scripting, editing, release planning and comparing creative experiments. The Windows app currently uses a Chinese interface.

把同一条 AI 视频的两种开场放进一次实验。小马帮你整理分镜要求，发布后再用同一周期的作品数据，决定下一轮优先复测哪种脚本。

[下载 ZIP](https://github.com/Zerken-Ma/planet-pony/archive/refs/heads/main.zip)　·　[快速试用](#快速试用)　·　[接入模型](#接入模型)　·　[更新记录](CHANGELOG.md)　·　[原项目](https://github.com/mzf-ui/planet-pony)

![寻径小马 A/B 实验室，图片为本机演示数据](docs/lab.png)

## 快速试用

1. 解压后双击 **Start.cmd**。打开 **A/B 实验室 → 设计 A/B 脚本**，填写题材、账号和两种第一镜，例如「信封特写」和「小马跃过云海」。
2. 点击 **创建两条草稿**，两条记录也会出现在 **发布协作**。点击 **让小马写 A/B 脚本** 会把两版分镜要求放进输入框。配置模型后，核对再发送。
3. 实际发布后编辑样本，选择「已发布」，填入读数周期和播放量。同一账号、平台、题材、地区与周期下，每组至少三条有效样本，且各组开场方案明确时，小马会比较播放中位数并列出两条代表作品。草稿、记录和基础统计均可离线使用。

本项目延续星球小马 2.0.0，保留原版小马形象、换装和四季动态背景。旧版用户请先备份整个目录，再退出应用更新。共享目录仍沿用 `PlanetPony` 名称，以便读取旧版内容。桌面入口改为 `PathPony.exe`，请用 **Desktop.cmd** 重新生成。

## 开始使用

下载仓库 ZIP 并完整解压到可写目录，或用 Git 克隆。支持 Windows 10 / 11 x64，附带独立的 Python 运行环境。

- 双击 **Start.cmd** 在默认浏览器打开。服务只监听本机，默认从 18660 起尝试可用端口。使用期间保留命令行窗口。
- 双击 **Desktop.cmd** 构建并打开桌面窗口。需要系统自带的 .NET Framework 4.x 编译器和 WebView2 Runtime。若组件缺失，可以使用浏览器入口。
- 视频处理需要支持 libx264 的 FFmpeg 和 ffprobe。将两个程序放在 PATH 中，启动脚本会复制到本项目的运行目录。也可以自行放入 `app/TD/runtime/ffmpeg/`。详见[组件说明](app/TD/LICENSE-第三方组件.md)。

第一次使用可以先添加一条自己拍摄的视频，或直接在 A/B 实验室手动录入样本。这两种操作都无需模型密钥。

![寻径小马初次启动的本机看板](docs/overview.png)

## 从选题到发布

1. **查看数据**　在账号管理登记公开主页。数据采集支持 TikTok、Instagram、YouTube 和 X，需自行配置对应服务。看板、经营分析和每日分析按已有记录展示趋势。
2. **确定选题**　在选题雷达查看作品表现，将想复用的思路放入素材库，记录授权范围、题材和负责人。
3. **制作成片**　用「视频轻微优化」做自然均衡、轻微降噪、色彩或亮度调整，也可以仅转码或保留原片。在「精细化制作」里调整镜头、合成并审片。
4. **准备发布**　在「发布协作」里归档审片通过的最新成片，选择平台、账号，填写文案与北京时间。支持筛选排期、预览、下载成片和复制文案。由成员核对后手动在平台发布，再将状态改为「已发布」。
5. **复盘表现**　回填同一观察周期的指标，或从最近 300 条可见采集作品中带入播放快照。实验样本和发布计划共用同一条内容记录。

**仅限原创或已获授权的素材。拒绝将本工具用于视频搬运、侵权转载、冒充原创或规避平台审核。** 画面优化会另存文件，保留源视频。使用第三方服务时请核对授权、平台规则和费用。

## A/B 实验室

例如比较「环境先行」与「人物先行」两种开场。为两组作品填写同一实验名，分别选择 A 和 B，把开场方式填入「方案特点」。尽量保持平台、地区、账号规模和发布后观察时长一致。可按平台、账号、地区、题材和周期筛选，再把汇总结果交给小马助手。摘要会先放进输入框，由你核对后发送。

读数周期支持 24 小时、72 小时和 7 天。带入采集快照时，只在发布和采集时间均含时区，且读数落在达到相应时长后的首小时内时自动识别。其他情况保留为「未确认」。手动填写时请用真实观察时长，排期时间不参与换算。旧记录不会自动归入首日样本。

- 只统计已发布且有播放记录的样本。未知值留空，零播放单独计入。
- 播放量同时展示均值、中位数和变异系数。变异系数为样本标准差除以均值，值越低代表相对波动越小。样本不足两条或均值为零时不计算。
- 互动率为有完整记录且播放量大于零的样本总互动量除以对应总播放量。各组不足 3 条有效记录时，暂不比较该指标。
- 结果用于描述已观察到的差异。工具不自动分配流量，未随机分组的数据无法证明因果关系。截图仅使用演示数据。

## 接入模型

在左侧 **偏好设置** 或小马助手的 **设置连接** 中自行配置。公开版初次启动没有启用任何模型，也没有内置公司地址或密钥。已有公司网关的用户可按授权自行接入。

1. 选择服务，核对地址和协议。默认使用 Chat Completions，支持 Responses 的服务也可手动切换。地域、工作空间或网关路径有区别时，按服务商控制台修改地址。
2. 填入个人 API Key。点击 **获取模型列表** 选择默认模型，或直接填写准确的模型 ID。列表可能包含不支持对话的模型，服务不提供列表时也能保存。
3. 点击 **保存并启用**。模型通过验证后即可用小马对话、写分镜和翻译。**测试连接** 只测试，不保存。验证会请求测试短句或合成色块，可能计费。
4. 需要分析图片或视频时，展开 **按功能选模型** 指定视觉模型。支持图片的模型可以按关键帧理解视频。原生视频使用 Chat Completions 的 `video_url` 数据输入，需要服务商和模型同时支持。视觉验证不代表支持生成图片或视频。

| 类型 | 选择方式 |
| --- | --- |
| 海外服务 | OpenAI、[Google Gemini](https://ai.google.dev/gemini-api/docs/openai)、[Anthropic Claude](https://platform.claude.com/docs/en/api/openai-sdk)、OpenRouter。Gemini 和 Claude 使用各自的 OpenAI 兼容接口。 |
| 国内服务 | DeepSeek、通义千问、Kimi、智谱 GLM、[MiniMax](https://platform.minimax.cn/docs/api-reference/text-openai-api)、火山方舟。方舟可填写推理接入点 ID。 |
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
- 修改工作台前端源文件后运行下面的第一条命令重新生成页面。后三条命令运行离线测试。

```powershell
.\app\TD\runtime\python\python.exe -B -X utf8 app/workbench/compose.py
.\app\TD\runtime\python\python.exe -B -X utf8 check_pony.py
.\app\TD\runtime\python\python.exe -B -X utf8 check_models.py
.\app\TD\runtime\python\python.exe -B -X utf8 app/workbench/test_clock_reply.py
```


## 许可与来源

本项目基于 [mzf-ui/planet-pony 2.0.0](https://github.com/mzf-ui/planet-pony/tree/955b6f1f562854a845eecc337ee21763a9d61b5d) 继续开发。此版本自有代码采用 **GNU General Public License v3.0 only**（SPDX 标识 `GPL-3.0-only`），详见 [LICENSE](LICENSE)。

随附的 Python、WebView2、PyNaCl 等第三方组件保留各自的许可与声明，见 [运行组件](app/TD/LICENSE-第三方组件.md)。代码许可不另行授予项目名称、角色形象或标识的商标使用权。
