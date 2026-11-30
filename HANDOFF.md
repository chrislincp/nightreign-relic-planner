# Windows 设备接续指南

Windows 已从 `develop` 的 `1f97a19` 接续。实机报告版本为 App 1.03.3 / Regulation 1.03.5。本轮「保存至默认」连续新增两条配置，用户已完成当前采样。Windows 结果见 [项目进度](PROGRESS.md) 与 [PR #3](https://github.com/chrislincp/nightreign-relic-planner/pull/3)。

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

任一步返回非零退出码时先处理该步。测试使用合成文件。开发工作台可用 `pnpm dev --host 127.0.0.1` 打开。验证静态构建时用 `pnpm preview --host 127.0.0.1`，地址以终端输出为准。部署隔离测试依赖 POSIX 的 fcntl 和 Nginx，由仓库的 Ubuntu CI 执行。

本机多个工具版本共存。新 PowerShell 窗口可用以下命令恢复本次进程的 PATH，然后复核版本。完整构建包含 `dist/third-party-notices.txt`。其他设备可直接使用 PATH 中符合上述版本的 Node 和 pnpm。

~~~powershell
$node24 = Get-Command node.exe -All | Where-Object { (& $_.Source --version) -eq 'v24.22.3' } | Select-Object -First 1
$pnpmBin = Join-Path $env:LOCALAPPDATA 'nightreign-tools/pnpm-10.34.9/node_modules/.bin'
$env:Path = "$pnpmBin;$(Split-Path $node24.Source);$env:Path"
node --version
pnpm.cmd --version
~~~

## 真实备份准备和只读核对

先让用户在 PC Steam 游戏中退出游戏和云同步，备份原始 NR0000.sl2，并将工作副本放到仓库之外的本地私有目录。需由用户明确授权本机只读核对后，才能读取这些副本。不要将存档、解密数据、原始名称、账号标识、路径、完整哈希、截图或浏览器跟踪加入 Git、Issue、PR、终端共享日志或构建产物。

建议用记事本在私有目录创建 expected.json，以实际游戏观察值填写。测试工具必须同时独立对照游戏记录，不能用解析器输出反过来生成预期值。

|文件|用户在游戏里的操作|
|---|---|
|A.sl2|作为基线，记录版本、各槽库存、装备和原生预设。|
|A0.sl2|从 A 状态只保存退出，用于识别正常保存产生的变化。|
|B.sl2|从基线状态只增加一个新预设，使用现有遗物并保持当前装备。本轮起点是 A0。|
|C.sl2|记录从 B 出发的实际操作。本轮从相同配装再次「保存至默认」，生成第二条预设。|

每次完整退出游戏后再复制文件。收到用户指定的本地目录及只读授权后，在同一 PowerShell 窗口设置目录（以下为示例）并执行：

~~~powershell
$env:LOCAL_SAVE_DIR = 'D:\NightreignPrivateSamples'
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/A0.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A0.sl2" "$env:LOCAL_SAVE_DIR/B.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/A.sl2" "$env:LOCAL_SAVE_DIR/B.sl2"
node scripts/compare-backups.mjs "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
node scripts/verify-private-backups.mjs --add-twice "$env:LOCAL_SAVE_DIR/observed-adds.json" "$env:LOCAL_SAVE_DIR/A0.sl2" "$env:LOCAL_SAVE_DIR/B.sl2" "$env:LOCAL_SAVE_DIR/C.sl2"
~~~

文件名按本机授权副本替换。compare-backups.mjs 输出规范化字节差异，本轮另比较 A0/B。verify-private-backups.mjs 在断网 Chromium 中对照库存与预设。上面的实际起点 A0 返回 unknown。另用 A 替代第一个备份参数可以比较 A/B/C 的端点观察，该组跨过一次正常保存。连续新增与单独改名使用各自的观察清单，见 docs/PRIVATE_COMPARISON.md。

Windows 游戏操作逐项清单和 expected.json 格式见 docs/OFFLINE_ACCEPTANCE.md 与 docs/PRIVATE_COMPARISON.md。测试结果只提交脱敏结论、游戏版本、Git SHA、通过/失败项目与证据位置。真实文件继续留在本机私有目录。

## 当前功能范围和门槛

现有应用包含本地存档解析、普通/深夜遗物仓库、手动配装、精确 Top-K 搜索、网页草稿、原生预设读取，以及原始备份和校验后字节一致副本下载。自动化覆盖和限制见 docs/QA_RESULTS.md、docs/PERFORMANCE.md、docs/SOLVER_BENCHMARK.md、docs/SECURITY.md。

App 1.03.3 / Regulation 1.03.5 已有授权副本的库存总数、两次新增与六槽显示证据。解锁状态、活动表选择依据、全部词条规则和非目标字段的更新语义仍待确认。verifiedProfiles 为空，原生写入须另行验证。

只有实际游戏证据、独立允许区间复核和安全审查齐全后，才能实现并讨论原生写入。修改后的副本还必须在离线游戏中验证加载、预设切换、保存退出、重新进入、再解析和恢复原备份。首次正式生产部署另外需要全部 P0 实机通过和用户明确授权。部署步骤见 DEPLOYMENT.md。

## 返回协作线程

将脱敏结果写入进度文档，并经功能或修复分支的 PR 合回 develop。A/A0 比较发现，正常保存后实例句柄可变，A0 中两处配装区都能通过现有结构检查。实际采样顺序是 A→A0 保存、A0→B 新增、B→C 再新增。使用 [连续新增核对器](docs/PRIVATE_COMPARISON.md) 和游戏观察复核 A/B/C，同时保留 A0 的读取歧义。改名及写入所需的独立允许区间仍待证。生产门槛见 [部署手册](DEPLOYMENT.md)。
