# 黑夜君临遗物工作台

面向 PC Steam《艾尔登法环：黑夜君临》的浏览器内存档查看、遗物筛选与配装规划工具。中文界面，无需账号。符合已知布局的存档槽支持新增、重命名和删除预设，并下载修改后的 `.sl2` 副本。游戏内加载和持久化仍待验收。详见[兼容性说明](docs/COMPATIBILITY.md)。

## 本地运行

开发需要 Node.js 24 和 pnpm 10.34.9。推荐使用仓库 `.node-version` 中的 Node 24.22.3。安装依赖并启动本机开发服务器：

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

终端会显示本机地址，通常为 `http://localhost:5173/`。浏览器打开后选择 PC Steam 的 `NR0000.sl2` 备份。读取由本机浏览器 Worker 完成。无需启动业务服务器或配置数据库。

生成并预览静态构建：

```sh
corepack pnpm build
corepack pnpm preview
```

开发检查命令：

```sh
corepack pnpm format:check
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm test:e2e
```

## 使用与备份

先退出游戏，将存档复制到独立位置，再选择该副本导入。在手动或智能配装页面选好组合，前往「预设管理」输入名称并新增，或编辑已有预设。到「备份与导出」核对清单，下载后可将新文件重新导入检查。每个存档槽内的所有角色共用 100 个预设名额。名称允许重复，限 1 至 18 个半角英文字母、数字、连字符、下划线或内部空格。删除游戏当前选中的预设前，先在游戏中切换并保存，再重新导入。浏览器草稿与筛选模板单独保存在 `localStorage`。

导出前请确认源文件仍是最新备份。下载原始备份会返回所选文件。校验下载会重新读取存档并核对 SHA-256。请保留原件，并在离线工作副本上验证修改后的文件。浏览器无法检测游戏后来保存到磁盘的进度。

详细的离线原生预设验收清单见[离线验收说明](docs/OFFLINE_ACCEPTANCE.md)。线上部署与配置见[部署手册](DEPLOYMENT.md)。

## 隐私

存档文件只在当前浏览器页及其 Worker 内读取。项目不使用存档上传接口、业务服务端、远程数据库、遥测或 AI API。筛选模板和配装草稿仅在用户使用的浏览器本地保存，原始存档不会持久化到网站草稿。公开 CI 和端到端测试使用合成存档；真实副本应保存在仓库之外。刷新或关闭页面后重新选择要查看的存档。

## 开发状态

数据规则注明游戏版本、来源与证据等级。PC Steam App 1.03.3 / Regulation 1.03.5 是当前研究目标，不表示已由真实玩家文件或游戏内操作完成兼容认证。未知字段、解锁状态及未核实叠加规则会显示未知或保留原始 ID。

本仓库遵循 feature/fix → develop → release → main 的 Git Flow。自动部署受主分支、CI、production 开关和仓库环境配置控制。未完成 P0 实机验收及用户首次发布授权前不得对外宣称正式上线。详见[兼容性说明](docs/COMPATIBILITY.md)与[部署手册](DEPLOYMENT.md)。
