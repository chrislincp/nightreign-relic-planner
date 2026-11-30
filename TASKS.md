# P0 验收依赖

1. 对齐规则与界面的可验证覆盖，运行静态产物、浏览器、独立 oracle 与校验器回归。变更由 feature PR 进入 develop。
2. 获取授权备份后在本地验证 PC Steam 版本、库存、普通/深夜槽、当前配置、预设字段。对比 A/A0/B/C 分离游戏自然重写与目标预设修改。操作顺序见 docs/OFFLINE_ACCEPTANCE.md。
3. 根据实机证据加入范围限定的原生写入配置。逐项核对名称边界、满容量、多角色、重复导入、正常与深夜配装、原有预设和当前装备，独立审查后才开放导出入口。
4. 按相同候选 SHA 重跑完整质量门禁，离线游戏验证新增、切换、持久化和恢复。
5. 通过仓库管理员入口配置 main/develop 保护和 production Environment。DNS、专用部署用户、Secrets、Nginx 与证书按 DEPLOYMENT.md 核验。首次生产发布需要用户明确授权。
6. 对实际生产 Actions、HTTPS、SHA、JS/CSS/WASM、深链与浏览器流程留存证据。回滚实操仅在取得授权后执行。
