# 接续开发

从 feature/local-planner 接续。先运行 git status -sb 和 git ls-remote origin，核对未提交文件及当前子任务，避免重复派单。角色与目录归属见 docs/agent-execution-log.md 及 AGENTS.md。

## 等待的本地证据

在仓库外的私有目录保存授权的 PC Steam 备份副本，记录游戏 App/Regulation、普通及深夜遗物、容器和已有预设。A 为基线，A0 为相同状态保存退出，B 为仅新增预设，C 为仅改名。样本只在获授权后本地读取。首次生产发布还需实机验收后单独授权。

当前工程已具备可运行工作台与真实 GitHub CI。依赖使用 Node 24.22.3、pnpm 10.34.9 和 frozen lockfile。运行 pnpm dev 查看页面，pnpm test、pnpm build、pnpm test:e2e 核验本地链路。源 SHA 与合成基准见 PROGRESS.md 及 docs/QA_RESULTS.md。

用户已说明稍后提供备份。收到目录及本地只读授权后再执行对照。当前阶段可继续做版本证据、数据覆盖、测试与非生产 PR。分支保护需要仓库 Settings 管理权限，GitHub 连接器支持正常 PR 操作，本机 SSH 身份可推送 Git，二者均未提供规则管理接口。未登入的应用内浏览器访问该仓库 Settings 返回 404。无需在聊天提供凭据。

开发 PR #1 的候选代码 d2f6abd 通过独立非生产安全复审和真实 PR CI。真实备份就绪后，先按 docs/PRIVATE_COMPARISON.md 对照预期库存和预设，再按 docs/SAVE_FORMAT.md 对照 A/A0/B/C 的规范化区间；原始文件始终只读。保护规则就绪后复核 PR 最新 SHA、Quality 与 mergeable 状态，通过正常 PR 集成 develop。生产开关保持关闭直至全部实机门槛和首次授权满足。
