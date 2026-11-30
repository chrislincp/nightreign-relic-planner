# Windows 设备接续指南

产品代码已在受保护的 `develop` 分支。PR #1 的合并提交为 `bb59eba91845707e68b8f0f5008bdd60f04edf9b`，合并后的 Quality 通过，生产部署跳过。当前设备的 Goal 已暂停；在 Windows 新会话发送长任务描述即可接续。详细证据见 [PR #1](https://github.com/chrislincp/nightreign-relic-planner/pull/1)、[合并后 CI](https://github.com/chrislincp/nightreign-relic-planner/actions/runs/46426809112) 和 [项目进度](PROGRESS.md)。

## 在 Windows 获取项目

新设备在 PowerShell 的代码目录运行：

~~~powershell
git clone --branch develop https://github.com/chrislincp/nightreign-relic-planner.git
Set-Location nightreign-relic-planner
~~~

已有仓库先用 `git status -sb` 核对工作区。干净时运行 `git fetch origin`、`git switch develop`、`git pull --ff-only origin develop`；已有修改或分支分叉时先保留现场。用 `git log -1 --oneline` 确认提交，打开仓库根目录，将 [Windows Codex 长任务描述](docs/WINDOWS_CODEX_TASK.md) 中的整个代码块粘贴到新会话。下一次代码改动从最新 develop 建 feature/* 或 fix/*。

## 先在 Windows 建立合成测试基线

项目版本为 Node 24.22.3、pnpm 10.34.9。先联网安装对应工具和依赖，再进行离线存档验证。在仓库根目录执行：

~~~powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
~~~

任一步返回非零退出码时先处理该步。测试使用合成文件。开发工作台可用 `pnpm dev --host 127.0.0.1` 打开；验证静态构建时用 `pnpm preview --host 127.0.0.1`，地址以终端输出为准。部署隔离测试依赖 POSIX 的 fcntl 和 Nginx，由仓库的 Ubuntu CI 执行。已有跨浏览器证据见 [浏览器报告](docs/BROWSER_COMPATIBILITY.md)，本次交接尚未实测 Windows 环境。

若 `pnpm build` 已产出页面却在收集许可时出现找不到 pnpm 或 EINVAL，用 `Get-Command pnpm -All` 查看实际命令。scripts/release-notices.mjs 用 Node execFileSync 直接启动 pnpm；只有 .cmd/.ps1 启动器时，应使用同版本的独立 pnpm.exe 或修复该脚本的跨平台调用，然后重跑完整构建，确认 dist/third-party-notices.txt 已生成。

## 真实备份准备和只读核对

先让用户在 PC Steam 游戏中退出游戏和云同步，备份原始 NR0000.sl2，并将工作副本放到仓库之外的本地私有目录。需由用户明确授权本机只读核对后，才能读取这些副本。不要将存档、解密数据、原始名称、账号标识、路径、完整哈希、截图或浏览器跟踪加入 Git、Issue、PR、终端共享日志或构建产物。

建议用记事本在私有目录创建 expected.json，以实际游戏观察值填写。测试工具必须同时独立对照游戏记录，不能用解析器输出反过来生成预期值。

|文件|用户在游戏里的操作|
|---|---|
|A.sl2|作为基线，记录版本、各槽库存、装备和原生预设。|
|A0.sl2|从 A 状态只保存退出，用于识别正常保存产生的变化。|
|B.sl2|从 A 副本只增加一个新预设，使用现有遗物并保持当前装备。|
|C.sl2|从 B 副本只更改该预设名称。|

每次完整退出游戏后再复制文件。收到用户指定的本地目录及只读授权后，在同一 PowerShell 窗口设置目录（以下为示例）并执行：

~~~powershell
$env:LOCAL_SAVE_DIR = 'D:\NightreignPrivateSamples'
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/A0.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/B.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
node scripts/verify-private-backups.mjs "$env:LOCAL_SAVE_DIR"
~~~

compare-backups.mjs 输出规范化字节差异。verify-private-backups.mjs 需要目录中的 A.sl2、B.sl2、C.sl2 和 expected.json，用本地 Chromium 与解析器对照库存和预设。它不读取 A0。任何校验失败、未解释差异或当前装备变化都应记录为失败/未知，不能据此开放写入。

Windows 游戏操作逐项清单和 expected.json 格式见 docs/OFFLINE_ACCEPTANCE.md 与 docs/PRIVATE_COMPARISON.md。测试结果只提交脱敏结论、游戏版本、Git SHA、通过/失败项目与证据位置。真实文件继续留在本机私有目录。

## 当前功能范围和门槛

现有应用包含本地存档解析、普通/深夜遗物仓库、手动配装、精确 Top-K 搜索、网页草稿、原生预设读取，以及原始备份和校验后字节一致副本下载。自动化覆盖和限制见 docs/QA_RESULTS.md、docs/PERFORMANCE.md、docs/SOLVER_BENCHMARK.md、docs/SECURITY.md。

真实版本、真实库存、解锁状态、原生预设字段和词条规则尚未通过授权存档核对。verifiedProfiles 仍为空，所有修改游戏预设的导出保持禁用。A/A0/B/C 读取对照通过也只支持读取行为，不能单独授权写入。

只有实际游戏证据、独立允许区间复核和安全审查齐全后，才能实现并讨论原生写入。修改后的副本还必须在离线游戏中验证加载、预设切换、保存退出、重新进入、再解析和恢复原备份。首次正式生产部署另外需要全部 P0 实机通过和用户明确授权。部署步骤见 DEPLOYMENT.md。

## 返回协作线程

将本地测试报告、脱敏差异摘要和新的提交 SHA 写入对应的进度文档，并经 feature/* → PR → develop 提交。需要真实存档或游戏操作时，直接在本地执行已获授权步骤，并把需用户手动完成的项目集中列出。Windows 任务的下一项验收为授权副本的只读对照。生产门槛见 [部署手册](DEPLOYMENT.md)。
