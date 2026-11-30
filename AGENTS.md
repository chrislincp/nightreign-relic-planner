# Nightreign Relic Planner 协作约定

项目需求及验收依据见 [P0 Goal](nightreign-relic-planner-goal.md)。按用户本轮授权选择阶段；初始化和模型探针仅检查配置。正式启动后，主 Agent 负责架构与接口决策、拆分任务、冲突处理、合并和最终验收。

## 任务分派

使用运行时的真实子 Agent 工具，按名称选择 [.codex/agents](.codex/agents) 中的角色。角色配置固定模型和推理档位，项目默认子 Agent 为 GPT-6.2 Sol High。主 Agent 沿用会话选择的 GPT-6.2 Astra High。在同一主会话最多同时打开四个子 Agent；由主 Agent 统一派单与回收。

| 角色 | 首选模型 / 档位 | 交付范围 |
| --- | --- | --- |
| save_engine | GPT-6.2 Astra / xhigh | 存档格式、加解密、二进制读写、预设补丁与完整性验证 |
| solver | GPT-6.2 Astra / high | 搜索设计、约束、剪枝证明、排序与正确性分析 |
| solver_worker | GPT-6.2 Sol / high | 算法实现、Worker、Rust/WASM 与性能基准 |
| game_data | GPT-6.2 Sol / high | 游戏数据、词条、容器及叠加规则和来源 |
| ui_designer | GPT-6.2 Astra / high | 页面布局、交互状态、可访问性与视觉规范 |
| frontend | GPT-6.2 Sol / high | React/TypeScript 页面、本地状态与业务流程 |
| devops | GPT-6.2 Sol / high | Git Flow、CI/CD、Actions、Nginx、部署和回滚脚本 |
| qa | GPT-6.2 Sol / high | 独立单元、集成、端到端测试与验收报告 |
| security_reviewer | GPT-6.2 Astra / xhigh | 只读独立审查写入安全、隐私、完整性与发布门禁 |
| explorer | GPT-6 Luna / high | 只读开源调研、代码检索与带来源的证据 |
| maintenance | GPT-6 Luna / high | 文档、行为不变的简单重构与低风险维护 |

## 并行工作与交接

1. 主 Agent 给每个任务写明阶段、输入及版本、契约、独占写入路径、只读依赖、交付物、验证命令和完成条件。共享类型（SaveDocument、SaveSlot、Build、PresetPatch）、Worker 消息及数据版本先约定再并行。有疑义的接口返回主 Agent 决策。
2. 每个文件每轮只有一名写入者。求解与解析分别拥有各自的 Worker；共享入口、锁文件和状态文档由主 Agent 或指定的唯一写入者集成。需要交叉改动时串行交接或使用独立分支/worktree，记录基础 SHA。
3. 子 Agent 回传任务 ID、角色、改动路径、契约变化、实际执行的命令与结果、证据、未验证项和阻塞。主 Agent 收集结果后调用真实回收工具，审阅 diff 并在合并后的版本重验。qa 独立验证，security_reviewer 只提交问题，由代码所有者修复后送复审。
4. 项目按 feature/* 或 fix/* → develop、release/* → main 并同步 develop 推进；hotfix/* 从 main 分出并同步两支。主 Agent 检查 PR、真实 CI、保护规则与部署授权后集成。首次生产发布需离线实机验收和明确授权。验收使用同一 SHA 的已测静态产物、线上 /.release 与回滚证据。
5. 原始存档始终留在授权本地环境。只在公开 CI 使用合成 fixture。默认拒绝未知格式写入；验证范围包括非目标字节、独立重读、授权离线实机切换与持久化。求解器由独立穷举 oracle 验证；取消、超时或未知规则必须如实反映在状态中。

## 运行记录与故障处理

每次派单、结束和回收时，主 Agent 在任务运行记录中更新下列字段。正式开发阶段将脱敏摘要及证据位置汇入 PROGRESS.md 或 HANDOFF.md。私有线程日志、真实存档、账号标识和密钥留在本地，公开报告按需脱敏。

| 任务 / 角色 | 请求模型 / 档位 | 工具、Agent ID | 运行时确认模型 / 档位及证据 | 状态 / 回收 | 异常、降级依据、后续工作 |
| --- | --- | --- | --- | --- | --- |
| 每次实际调用一行 | 保留原始请求 | 未创建则记录失败 | 区分客户端配置、服务端元数据；缺失写“未验证” | 运行中 / 完成 / 失败 / 阻塞 | 记录错误类别与有限重试结果 |

- 开工前核对项目层与当前会话的 `spawn_agent` 声明。优先用 `agent_type` 指定已注册角色，省略模型和档位覆盖，由角色配置决定。核对子线程记录中的角色、模型、档位及注入的职责。
- 桌面会话缺少具名入口时，读取目标角色的 `.codex/agents/<角色名>.toml`。工具支持对应型号和档位时，将 `model` 与 `model_reasoning_effort` 分别传给 `spawn_agent` 的 `model` 与 `reasoning_effort` 参数，并随任务完整传入角色描述、`developer_instructions` 和本次分工边界。记录为显式委派，核对子线程实际收到的职责及生效的模型和档位。目标型号或档位不受支持时，切换至已验证的具名会话，或按下述降级与阻塞规则处理。角色自报、模型列表和 TOML 仅作配置参考。
- 429 或瞬时故障尊重服务端等待时间，同一条件最多重试一次。型号、档位不支持或额度耗尽时停止重复请求，记录原始异常并先推进独立任务。
- 常规任务可显式改派已验证的 Sol/Luna；非关键任务可在质量可验证时降低档位。记录每次实际调用与原请求的对应关系。具名角色文件固定模型及档位；不要假设调用参数能覆盖它。需降级时使用工具支持的显式模型路由，标注临时委派、传递相同边界和验收条件，并核对运行元数据；不可验证则挂起。
- 存档写入安全、关键算法决策及最终安全审查遇到路由故障时保留阻塞，恢复首选路由或取得有证据的等效验证和独立复核后再继续。不得把普通任务的降级结果当作关键任务签核，不自动更换账户、Provider、API Key 或付费方式。

## 当前验收入口

正式任务按 docs/agent-execution-log.md 记录；非生产集成使用 PR 的 Quality 检查。真实样本准备与本地脱敏核对分别见 docs/OFFLINE_ACCEPTANCE.md 和 docs/PRIVATE_COMPARISON.md。公开 CI 运行合成测试，阶段结论写入 PROGRESS.md。
