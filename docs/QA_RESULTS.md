# 独立验收记录

本轮使用 macOS 27.2.1 arm64、Node 24.22.3、pnpm 10.34.9、Vitest 4.1.12 和 Playwright 1.65.1。浏览器使用开发工作树构建的静态产物，JavaScript 入口为 `index-gZZ4awaq.js`，WASM 为 `compare-CzUcHpz0.wasm`。候选发布提交还须通过同一产物的 GitHub Actions 检查。

|检查|实际结果|
|---|---|
|pnpm test|通过 16 个文件、63 项测试。其中 tests/ 的独立用例覆盖合成 BND4 六槽解析、仓库筛选、配装合法性、Top-K oracle 和预设审核。|
|独立 Top-K oracle|四个种子生成 64 组合成输入，分别验证原序与反序。穷举按原生槽序的合法组合。各目标对照原始次数、有效范围、分数和惩罚，条件未知时分别计算两种条件状态。|
|二进制与预设审核|三项独立合成测试通过。使用实际 WASM 检查允许区间、未修改源字节、越界变更和非目标条目，验证重读内容及无写入配置时拒绝变更。|
|pnpm typecheck、eslint tests playwright.config.ts、prettier --check tests playwright.config.ts|全部通过。|
|Python 隔离部署|独立复验当时的 10 项回滚、并发和负例测试，全部通过。后续扩展由发布任务复验。|
|Chromium 159.0.8154.6|本地生产构建，8/8。|
|Google Chrome 158.0.8127.37|本地生产构建，8/8。|
|Microsoft Edge Dev 160.0.4416.0|本地生产构建，8/8。|
|Playwright WebKit 27.2|本地生产构建，8/8。|
|真实兼容、原生改写、游戏内持久化|等待经授权的真实备份及实机对照。|
|生产|等待 P0 实机验收、实际部署环境和发布授权。|

浏览器导入全合成的六件遗物和一套六槽原生预设。八个场景覆盖正负筛选、普通锁位补齐、深夜原生配装的只读查看及保留、桌面与窄屏键盘选择、草稿及模板重载、损坏文件保留会话、实际 Worker 的无解／取消／超时、原样校验导出。线上同款冒烟用例确认 WASM 以 `application/wasm` 加载，三个任务线程完成导入、求解和验证导出。导出的合成副本逐字节与导入时相同。

页面初始资源就绪即关闭网络，后续首次导入、损坏拒绝、工作台切换、普通模式求解、两种备份下载、重导入及再次求解均成功。断网操作阶段记录的 HTTP 请求为零。在线检查中应用请求均为本地同源静态资源。浏览器内部 `edge://` 下载面板只加载本机界面资源，从网络断言中排除。Chromium 通道、Chrome、Edge Dev 和 Playwright WebKit 分别使用独立浏览器上下文。

另用 Nginx 1.28.3 在回环地址加载仓库部署模板和同一静态包。Chrome、Edge Dev、Playwright WebKit 的生产冒烟各通过 1 项。真实 CSP 下，Chromium 的断网导入、求解、校验导出及重新导入也通过。直接访问 /inventory 得到静态入口页。稳定版 Edge、原生 Safari 应用、生产域名和真实 TLS 待独立验收。
