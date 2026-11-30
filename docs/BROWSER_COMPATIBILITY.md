# 桌面浏览器兼容性补测

2026-11-30 在 macOS 27.2.1 arm64 上运行。补测范围为稳定版 Microsoft Edge 和原生 Safari。Chromium、Google Chrome、Edge Dev 和 Playwright WebKit 的完整流程见 [QA_RESULTS.md](QA_RESULTS.md)。

## Microsoft Edge 稳定版

Microsoft Edge 158.0.4370.45 的正式静态应用 E2E 通过 11/11。覆盖文件导入、取消、普通与深夜、正负筛选、六槽配装、跨普通／深夜的已验证词条族、原样校验导出、断网与重新导入、窄屏与键盘。实测静态入口脚本为 `index-DLgQrRBc.js`，WASM 文件为 `compare-CzUcHpz0.wasm`。静态产物在临时目录用 Vite 生产模式打包，由回环地址提供。

安装包来自微软企业更新目录的 Stable、MacOS、universal 条目。下载 SHA-256 为 `b042770ef89cc6b6bd85c967d64100b331deb7cdd6ef0d7c3f8c6eef10306231`，与微软目录相符。macOS `pkgutil --check-signature` 确认 Microsoft Corporation（UBF8T346G9）的 Apple 开发者签名和公证。解包后应用通过 `codesign --verify --deep --strict`。Playwright 用显式路径启动临时解包应用和独立浏览器上下文。系统未安装该包。 [微软更新目录](https://edgeupdates.microsoft.com/api/products?view=enterprise) · [稳定版发行说明](https://learn.microsoft.com/DeployEdge/microsoft-edge-relnote-stable-channel)

复现时先在仓库外的临时目录验证并解包安装包，另外以 Vite 生产模式构建静态应用并在回环地址预览。运行原有 E2E，用 `EDGE_STABLE_BINARY` 指向解包后的可执行文件。

```sh
pkgutil --check-signature /tmp/edge-test/edge.pkg
pkgutil --expand-full /tmp/edge-test/edge.pkg /tmp/edge-test/expanded
codesign --verify --deep --strict "/tmp/edge-test/expanded/MicrosoftEdge-158.0.4370.45.pkg/Payload/Microsoft Edge.app"

pnpm exec vite build --outDir /tmp/edge-test/site
pnpm exec vite preview --outDir /tmp/edge-test/site --host 127.0.0.1 --port 4173
```

```sh
EDGE_STABLE_BINARY="/tmp/edge-test/expanded/MicrosoftEdge-158.0.4370.45.pkg/Payload/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 \
  pnpm exec playwright test --config tests/compatibility/edge.config.ts
```

## 原生 Safari

系统 Safari 27.2（22625.2.8.11.9）在独立无痕窗口中通过 10/10 合成兼容检查。检查覆盖 Web Crypto、首轮资源加载、请求限制、FileReader 和内联存档 Worker、普通与深夜遗物、原生预设、词条 ID 筛选、内联求解 Worker、WASM 校验导出和重导入。校验后的 Blob 与原输入逐字节相同。测试结束后关闭本次创建的窗口，保留原有标签页。

测试页先加载合成 fixture 和 WASM。随后将文档的 `connect-src` 收紧为 `'none'`，回环服务器同时开始拒绝应用资源请求。主动探针被浏览器拦截，首次导入到重导入期间，回环服务记录的应用请求为零。测试结束用单独的本机图片请求回传用例状态。操作范围为测试页与专用端口，系统联网、Safari 设置和 WebDriver 权限保持原状。

这是原生浏览器对应用生产模块的兼容性探查。完整页面交互、系统文件选择器、下载对话框和实际关闭网络的浏览器 E2E 仍以 Playwright WebKit 记录为准。Safari WebDriver 的「允许远程自动化」关闭，原生全流程自动化待具备会话权限。

```sh
node tests/compatibility/run-safari.mjs
```

在新的 Safari 无痕窗口打开脚本打印的回环地址。页面自动执行，终端打印检查总数和资源就绪后收到的请求。测试入口、合成文件和构建产物位于临时目录，发布构建继续使用根页面入口。
