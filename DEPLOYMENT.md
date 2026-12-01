# 发布与回滚

生产站点为 `https://nightreign.lincp94.com/`，Nginx 静态根目录为 `/var/www/nightreign-relic-planner/current`。首次配置需要服务器管理员操作。完成 P0 离线实机验收并取得明确授权后，再开启生产发布。

## Git Flow 和 CI

- `feature/*`、`fix/*` 从 `develop` 派生并通过 PR 合回 `develop`。`release/*` 从 `develop` 派生，验收后 PR 至 `main` 并同步回 `develop`。`hotfix/*` 从 `main` 派生，合入后同步至 `develop`。
- 提交使用 Conventional Commits。PR 说明记录变更、测试命令、验收证据和兼容性范围。
- GitHub Settings → Rules → Rulesets 为 `main`、`develop` 启用规则，启用 Require a pull request before merging；Require status checks to pass 中选择 GitHub Actions 回报的检查名 `Quality`（工作流 CI），阻止删除及强制推送。先完成首次 CI，使检查名可供选择。审批人数按实际协作者配置。
- CI 验证 push 的提交和目标为 `develop`、`main` 的 PR 合并引用。同一非生产引用更新时取消过期检查。发布使用通过格式、类型、单元、构建、Nginx 和浏览器检查的同一压缩包，上传前重打包比对字节。浏览器测试只用合成数据。构建前扫描 Git 索引中的文件名和内容。`dist` 只接受 `index.html`、`.release`、`third-party-notices.txt`，以及 `assets/` 下文件名带哈希的 JS、CSS 和 WASM。
- `production` Environment 只允许 `main`。本仓库 `main` 的 push 或手动运行 CI 才能进入发布判断。配置库级变量 `PRODUCTION_DEPLOY_ENABLED=false`，明确授权后改为 `true`。同一批授权覆盖的 `main` 合并由 CI 自动发布。
- 发布失败可重跑失败任务，或从 `main` 手动运行完整 CI。若等待审批期间 `main` 已前进，旧 SHA 在 SSH 前被拒绝。

## DNS、管理员目录和 SSH

1. 将 `nightreign.lincp94.com` 的 A 记录指向经确认的服务器 IPv4。服务器有可达 IPv6 时再加 AAAA。用 `dig +short nightreign.lincp94.com A` 和 `dig +short nightreign.lincp94.com AAAA` 核对。
2. 登录管理员控制台，核对 `cat /etc/os-release`、`nginx -V`、`python3 --version`、`command -v certbot`。以下命令采用 Debian/Ubuntu 的 Nginx 目录布局。发布脚本需要 Python 3.10 或更新版本、Bash、OpenSSH SFTP 子系统和 GNU `sha256sum`。
3. 首次创建专用账户和目录。保留独立的可信管理员登录路径供人工回滚。账号及应用路径如已存在，先核对所有权和用途。

   ```bash
   sudo adduser --disabled-password --gecos "" deploy-nightreign
   sudo install -d -m 0755 -o deploy-nightreign -g deploy-nightreign /var/www/nightreign-relic-planner
   sudo install -d -m 0755 -o root -g root /var/www/nightreign-relic-planner/acme
   sudo install -d -m 0700 -o deploy-nightreign -g deploy-nightreign /home/deploy-nightreign/.ssh
   sudo -l -U deploy-nightreign
   ```

   预期部署账号无 sudo 权限。Nginx 账号可读取项目静态目录，部署账号能写项目目录。

4. 在可信设备生成专用 CI 密钥。将输出的公钥以 `restrict ssh-ed25519 …` 格式追加到该账号的 `authorized_keys`，文件归 `deploy-nightreign` 所有，权限 `0600`。

   ```bash
   ssh-keygen -t ed25519 -C nightreign-github-actions -f ~/.ssh/nightreign-deploy-ci
   sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
   sudo cat /etc/ssh/ssh_host_ed25519_key.pub
   ```

   CI 密钥供无人值守的 runner 使用。通过服务器可信控制台核对 host key 指纹和公钥，构造 SSH known_hosts 行。非默认端口使用 `[主机名或地址]:端口`。将私钥和 host key 设置到 GitHub production Environment Secrets。

## Nginx 和 HTTPS

已有覆盖该域名的证书时，核对证书名和有效期，再修改模板的两条证书路径。使用 Certbot 申请独立证书时，先通过专用 HTTP vhost 暴露 ACME challenge。以下命令适用于该 vhost 文件尚未创建的首次配置。

```bash
sudo tee /etc/nginx/sites-available/nightreign-relic-planner >/dev/null <<'NGINX'
server {
    listen 80;
    server_name nightreign.lincp94.com;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/nightreign-relic-planner/acme;
        try_files $uri =404;
    }

    location / {
        return 503;
    }
}
NGINX
sudo ln -s /etc/nginx/sites-available/nightreign-relic-planner /etc/nginx/sites-enabled/nightreign-relic-planner
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/nightreign-relic-planner/acme -d nightreign.lincp94.com
```

为域名设置 AAAA 时，同步在引导 vhost 配置中添加 `listen [::]:80;` 并验证 IPv6 可达。安装本仓库的完整配置，保留本机证书路径调整，启用后检查证书。最后一条续期检查仅用于本 vhost 的独立 Certbot 证书。

```bash
sudo install -m 0644 deploy/nginx-site.conf /etc/nginx/sites-available/nightreign-relic-planner
sudo nginx -t && sudo systemctl reload nginx
curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' https://nightreign.lincp94.com/
sudo certbot renew --dry-run --cert-name nightreign.lincp94.com
```

首次发布前首页预期返回 503。模板提供 SPA 深链回退、缺失资源 404、WASM MIME、缓存控制和 CSP。保留最近三个成功版本对应的哈希资源，浏览器旧页面可继续加载同期资源。使用更早版本的页面需要刷新获取现行资源。HTTP 重定向及证书验证仅影响这个域名。

## GitHub 配置

在仓库 Settings → Environments → production 创建以下 Secrets。环境部署范围选择 `main`，审核规则由仓库所有者按实际协作方式设置。

| Secret | 值 |
| --- | --- |
| `DEPLOY_HOST` | 核实过的 SSH 主机名、IPv4 或 IPv6 |
| `DEPLOY_USER` | `deploy-nightreign` |
| `DEPLOY_SSH_KEY` | 专用 CI 私钥全文 |
| `DEPLOY_KNOWN_HOSTS` | 核对过的目标 host key 条目 |

仓库 Actions Variables 如下。SSH 端口以服务器实际端口为准。

| Variable | 初始值 |
| --- | --- |
| `PRODUCTION_DEPLOY_ENABLED` | `false` |
| `DEPLOY_PORT` | `22` |
| `DEPLOY_PATH` | `/var/www/nightreign-relic-planner` |
| `SITE_URL` | `https://nightreign.lincp94.com/` |
| `RELEASE_KEEP` | `3` |

Workflow 将 `VITE_BASE_PATH` 设置为 `/`。服务器仅发布此应用的已检验压缩包。SSH 和 SFTP 使用固定的目标密钥与 host key，部署凭据只进入生产发布步骤。生产浏览器测试通过 `PLAYWRIGHT_BASE_URL` 使用公开站点和合成数据。

## 首次发布与核验

2026-11-30 Windows 接续阶段只读核对到 main 和 develop 均要求 PR 与状态检查，并禁止强推和删除。develop 的必需检查为 GitHub Actions 的 Quality。公开 API 对 production Environment 返回 404，其配置及部署分支范围待在具备权限的发布阶段核验。当前验收进度见 [PROGRESS.md](PROGRESS.md)。

1. 首次候选按本轮约定发布到正式地址供离线实机验收。发布前记录支持的操作、字段证据、独立重读和安全复核、非生产 CI URL、目标 PR 和提交 SHA。稳定版签核保留 P0 实机结果。
2. 确认 DNS、HTTPS、专用账号、Secrets 和分支规则后，依据用户对该候选的发布授权合并 release PR。如果需要调整 GitHub 配置，等用户确认已就绪再合并。调用方将四个具名 Secret 传给绑定 production 环境的发布 job；启动开关使用仓库级变量。
3. 记录 GitHub Actions 运行 URL 与 `main` 的 SHA。等生产 job 通过后核对首页、版本、深链接及真实静态资源。

   ```bash
   curl -fsSI https://nightreign.lincp94.com/
   curl -fsSi https://nightreign.lincp94.com/.release
   curl -fsSI https://nightreign.lincp94.com/manual-builder
   ```

   `/.release` 的正文是完整 Git SHA，响应包含 `Cache-Control: no-store`。发布日志验证 JS、CSS、WASM 的 MIME 与产物字节、SPA 深链和缺失资源 404。Playwright 使用实际 HTTPS 站点验证核心路径。浏览器验证通过后，发布脚本记录成功版本并清理保留期外的资源。
4. 对既有站点做只读健康检查，记录 HTTP 状态。归档 CI、HTTPS、回滚验证和离线实机证据。

## 回滚

新版本上线后，校验失败会在服务端锁内切回前一成功版本并复验。首次发布没有旧版时，失败会撤销 `current`。若发布进程被强制终止并留下事务记录，下次发布或回滚会先恢复该事务。可用 `readlink /var/www/nightreign-relic-planner/current` 和公网 `/.release` 核对。

经用户授权后，通过可信管理员终端，在服务器上取得已审查提交的 `deploy/release.sh`、`deploy/release.py`，以部署账号运行。将 `KNOWN_GOOD_SHA` 替换为窗口内经核验的完整成功 SHA。

```bash
sudo -u deploy-nightreign bash /path/to/reviewed/deploy/release.sh rollback \
  /var/www/nightreign-relic-planner KNOWN_GOOD_SHA https://nightreign.lincp94.com/
curl -fsSi https://nightreign.lincp94.com/.release
```

脚本验证目标保留状态、静态产物和线上 SHA。记录线上与 Git 的版本差异。需恢复长期发布时，通过正常 PR 执行 Git revert，再由 CI 自动发布。

## 隔离验证

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s deploy -p 'test_*.py'
PYTHONDONTWRITEBYTECODE=1 python3 scripts/release-check.py --fixture
```

第二条命令使用本机 Nginx 和回环接口。非默认布局可设置 `NGINX_BINARY` 与 `NGINX_MIME_TYPES`。在 CI 日志检查真实静态构建和 Playwright 的另外两组结果。生产 SSH、TLS、页面、WASM 和授权回滚的验收证据需在实际发布后记录。
