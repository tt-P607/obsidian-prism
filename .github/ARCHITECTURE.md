# Obsidian Prism Architecture & Steady-State Operations Charter / 架构与长期运营宪章

> **Single Authoritative Governance Source / 唯一权威工程宪章**
> 本文件是 **Obsidian Prism（黑曜棱镜）** 的统一架构设计、源码治理与长期可持续运营宪章，覆盖全部 28 项长期治理准则、A/B/C/D 四级分级治理体系、13 条代码化铁律（Law 1–13）与 12 问 Agent 工程核对规范。
> 实操研发合同见 [`AGENTS.md`](../AGENTS.md)；不可回退架构决策卡（`ADR-001`–`ADR-015`）见 [`docs/adr/README.md`](../docs/adr/README.md)；社区准入与路线图见 [`.github/CONTRIBUTING.md`](./CONTRIBUTING.md) 与 [`docs/ROADMAP.md`](../docs/ROADMAP.md)。

---

## 一、四级分级工程治理模型（A / B / C / D）

为避免把机械静态检查当作架构判断，同时确保安全与数据底线零妥协，全仓工程规则统一分为四级：

| 等级 | 定位 | 适用边界 | 执行机制 |
| :--- | :--- | :--- | :--- |
| **A 级（不可妥协红线）** | 确定性阻断 | 运行期零三方依赖、零 `eval`/`new Function`/`innerHTML`、宿主二进制与 SQLite 物理绝缘、CDP 严格白名单、AV 红线零债、本地 HTTP 仅绑回环、签名/哈希完整性、用户受保护配置与资产零破坏、隐私与凭据脱敏 | `npm run test:gates`、`CodeQL`、`CI` 自动阻断 |
| **B 级（结构性工程约束）** | 上下文评估 + 趋势护栏 | 模块行数与反巨石棘轮、依赖分层（`L0→L4` 与 `src/` 四级 DAG）、状态单一所有权、`Ch1 < 512,000 B` 及 32 条按需通道预算、双轨构建一致性、跨端配置 SSOT | 门禁护栏 + 明确例外登记与 `docs/adr/` 审批 |
| **C 级（持续健康预警）** | 趋势观测（禁单一指标机械重写） | 模块渐进膨胀、高单行长度与分号密集度、重复逻辑、遗留兼容分支、待核验低置信度死代码、通道 `>=80%` 水位预警、Biome 非阻断告警 | `npm run health`（`scripts/health-report.mjs`）机读 JSON + 中文摘要 + 基线对比 |
| **D 级（真实体验与人工验收）** | 诚实区分自动化与真机边界 | 300Hz 高刷实机流畅度、深浅双极与毛玻璃视觉审图、设置真机全链路生效、外置主题与第三方插件共存、跨平台真实安装/升级/回滚/卸载、杀软误报复核与宿主政策评估 | `npm run release:check` 显式输出 `manualPending`，严禁伪造自动化通过 |

> **可读性优先不可退让铁律（[`ADR-015`](../docs/adr/ADR-015-readability-first-governance-and-steady-state-charter.md)）**：**禁止为了满足行数、字节数、函数长度或其他静态门禁，牺牲源码可读性、变量语义、模块职责清晰度、必要注释、正确性与错误处理。** 严格区分三类载体：**① 开发源码**（清晰可读，受行数与反混淆护栏保护）、**② 构建交付物**（由开发期 `esbuild + deflateB91` 负责压缩与打包）、**③ 注入运行期载荷**（受 `Law 4` 通道字节预算与 300Hz 性能约束）。

---

## 二、长期运营宪章 28 项治理准则（§1–§28）

### A. 定位、边界与架构主干（§1–§8）
1. **产品使命与长期定位**：面向个人用户的 GPL-3.0 本地 Google Antigravity 桌面视觉、交互、工作效率与原生能力增强套件；核心方向为「克制光学工作台」——兼具辨识度视觉与 300Hz 流畅度、补齐宿主短板、按需启停、低维护成本、避免滥用多租户公网 SaaS 过度抽象。
2. **授权范围与安全边界**：仅通过本机 `127.0.0.1` 受限 CDP 通道、本地 Node 守护进程、按需注入脚本及原生安装器工作；任何未经授权的远程推送、线上发版、宿主重启、真实用户配置覆盖或外置主题仓改动均属禁区。
3. **宿主原生能力优先原则（含宿主追平退场法则）**：Antigravity 已提供稳定原生能力时优先复用并保留克制增强；Prism 内部已有通用机制（`CHANNEL_REGISTRY`、`CONFIG_SCHEMA`、`dom-bus`、`host-bridge`、`third-party-guard`）时严禁另起平行框架；宿主原生追平后对应通道按「默认关闭 → 标记废弃 → 安全退场」有序收缩。
4. **零运行期第三方依赖**：`package.json#dependencies` 永久为 `{}`；Node 端仅使用 `Node.js >= 22.0.0` 内置能力（`node:*`、`fetch`、`WebSocket`、`node:sqlite`、`node:test`），浏览器端仅用标准 Web API；`devDependencies`（`@biomejs/biome`、`esbuild`）严格限定开发/构建期且 `0` 打包进用户运行目录。
5. **通道注册与按需扩展模型**：唯一真相源为 [`src/channels/registry.cjs`](../src/channels/registry.cjs)（当前 `Ch1` 核心入口 + **32 条按需通道 `Ch2–Ch32`** = 共 **33 通道**）；可选能力默认通道化，关闭态保证 **0 编译、0 注入、0 常驻内存**；重资产与独立主题走隔离 DLC 范式（[`ADR-007`](../docs/adr/ADR-007-dlc-module-paradigm.md) / [`ADR-013`](../docs/adr/ADR-013-theme-pack-channel-and-borealis.md)）。
6. **分层依赖及状态所有权**：全仓严格维持 `L0 → L4` 无环 DAG 及 `src/` 四级单向分层（`L0: config/utils [.cjs]` → `L1: cdp/compat/compiler/channels [.cjs] & security [.mjs]` → `L2: platform [.cjs] & dlc [.mjs]` → `L3: daemon [.mjs]`；`src/runtime/` 与浏览器 `vendor/**/*.js` 严禁导入 `node:*` 或 `sidecars/`）；关键状态具备单一写者所有权，复杂异步流转采用显式有限状态机（`src/daemon/session-fsm.mjs`），`ui-core` 保持单 IIFE 零运行期损耗并接受构建期静态边界审计。
7. **可读性与源码治理**：新建/普通手写模块遵循 **`<= 800 行`** 聚合上限与 **`128 KiB (131,072 B)`** 宽松反二进制巨块护栏（不再以旧 40 KB 逼迫手工压缩）；静态词典、样式表、内嵌资产与自动生成物（`*.g.cs`/`*.g.swift`）独立分类管理；**新建非资产手写业务源码严禁单行超 500 字符且含 `>= 4` 分号的手工压行写法**；存量巨石纳入只降不涨棘轮，重构缩回 `<= 800` 行后及时退豁免并按实际行数收敛反巨块天花板。
8. **构建期与运行期责任隔离**：开发/构建期可使用经审查的 `esbuild` 与 `Biome` 承担 AST 压缩、格式化与静态检查；用户运行期不依赖 `node_modules`，无 devDependencies 环境下零依赖原生回退路径保持 100% 可运行；CI 同时实测「含 `esbuild` 真实发布构建路径」与「无 `node_modules` 用户运行路径」。

### B. 性能、设置与生态共存（§9–§12）
9. **性能预算与高刷新率验收**：坚守 300Hz 桌面交互流畅目标与毛玻璃/光学动效质感；`Ch1`（`auto` + 12 语）硬上限 `< 512,000 B`（`500 KiB`）、`pulse-vial-bridge.js < 36,864 B`、`configRefresh < 6,144 B`、32 条按需通道守各自预算（`>=80%` 软预警）；页面隐藏/功能关闭严格 `0fps` 休眠与资源全回收；自动化基准不得冒充真机高刷验收，严禁为跑分做 C 类负优化或写入易受共享机抖动的毫秒级裸墙钟死阈值。
10. **设置真实有效性原则**：面向用户展示的每一项可操作设置必须具有真实、明确、可验证的运行时效果，清晰区分「用户保存偏好」「当前生效状态」「暂时受限/接管原因」；严禁点击仅变样式、保存无人消费、已修改列表误跳/露裸键名、后台失败假报成功、复位误伤用户资产或退役键继续伪装生效。
11. **跨主题功能能力与让位机制**：主仓与外置主题（如独立仓库 `RMvdesi/prism-borealis-console` 托管的 `theme-borealis` 及未来第三方主题）通过 `Ch30 themePack`、语义令牌（`--ag-prism-*`）与声明式能力矩阵协同，逐步消除散落硬编码主题名判断；外置主题接管区域在设置面板诚实告知并完整保留用户 Classic 偏好；历史已签名外置主题包 100% 向后兼容，未签名外置主题维持纯 CSS 隔离。
12. **第三方生态共存**：遵守「零越权、纯开关、无损让路」原则（详见 [`docs/THIRD_PARTY_COMPAT.md`](../docs/THIRD_PARTY_COMPAT.md)）；严禁销毁外部插件或侵入其 Shadow DOM；动态节点身份缓存必须随 DOM 结构/属性变更失效且不得永久污染宿主复用节点；集中维护 `src/compat/third-party-compat.cjs` 真源并遏制黑名单无序膨胀。

### C. 安全、隐私、升级与用户资产（§13–§17）
13. **隐私、凭据与敏感数据处理**：可选 AI 翻译密钥独立落盘 `~/.gemini/config/obsidian-prism-thought.json`（POSIX `0o600`，UI 掩码展示），永不写入项目目录或 `config.json`；默认零遥测上报；日志、错误提示、诊断报告与仓库严禁泄露真实 Token、Cookie、账号信息或本机私人路径（统一脱敏 `<USER_HOME>`）。
14. **宿主安全与风控治理**：物理绝缘宿主 `app.asar`、可执行文件、`state.vscdb` 与在线 `conversations/*.db`；CDP 永久锁死白名单（`Page.*` / `Runtime.*` / `Target.*` / `Browser.close`，仅探针额外放行只读 `Performance.enable`/`getMetrics`）；杜绝高频后台请求与未审查探测，对外部政策与风控边界保持诚实判断、不作绝对免疫承诺。
15. **杀软误报风险治理**：全仓（含 `vendor/`、`src/`、`installer/`、`scripts/`）永久锁死 **0** 隐藏 PowerShell、编码命令、WMI、`Add-Type`、`WScript.Shell`、`Get-NetTCPConnection`、`EmptyWorkingSet`、`taskkill`/`Stop-Process` 与非白名单内联 `node -e`；Windows 产物具备完整 PE 元数据、`asInvoker` 清单、SignPath 双步签名钩子与 `SHA256SUMS.txt`，并提供免 `.exe` Node CLI 安装通道；绝不通过关闭系统防护或篡改杀软白名单规避误报。
16. **更新、签名、安装、回滚和卸载**：全平台安装/热同步统一经 `src/platform/install-manifest.cjs` 执行四阶段同卷 `.staging`/`.rollback` 原子落盘与 SHA-256 校验，拒绝路径遍历与非白名单符号链接/重解析点；DLC 强制 Ed25519 / 固定 SHA-256 信任根校验；卸载与失败回滚确保无残留进程与孤儿损坏态。
17. **用户配置与资产保护**：`config.json`、`custom.css`、`wallpapers/`、`backups/`、分区与草稿、AI 配置、本地对话归档红线目录与已安装 DLC 永久受保护；老用户升级 100% 无损继承未知字段、历史别名与显式关闭开关，绝不以删除用户配置解决兼容问题。

### D. 工程演进、协作与发布治理（§18–§28）
18. **补丁债治理**：接受有据可查的局部热修与版本兼容，但出现「为修旧补丁再叠补丁、同根因连修、多定时器/冲突标志堆积、多观察器乒乓、强依赖执行顺序或无法解释的历史分支」时，必须触发架构复审并重构单一状态源（不做“满两次必重写”的机械规定）。
19. **旧功能退役与数据迁移**：退役文件统一登记 `DEFAULT_OBSOLETE_PATHS` 安全清扫，配置旧键保留无损迁移映射并从活跃 UI 与编译签名中清理，不留无人维护的死代码或幽灵豁免。
20. **社区 PR 准入**：`> 3` 文件新功能或新增 `Ch33+` 按需通道须先通过 Issue/RFC 对齐边界与槽位；全部 PR 须过「产品与架构克制 + 四防安全/自动化门禁/300Hz 体验红线」双闸门；严禁在 PR 中放宽 `test/gates/*` 阈值或手工压缩源码；合入时保留原作者署名与 `docs/CONTRIBUTORS.md` 致谢。
21. **Agent 工作规范（12 问工程核对单）**：重要变更与新模块提交前后须可清晰回答以下 12 问，并将长期架构知识沉淀于仓库规范/ADR 而非个人会话记忆，公开仓严禁写入本机私人路径、账号信息或内部聊天记录：
    1. 仓库内是否已有可复用的机制？
    2. 为什么必须新增此模块或抽象，它消除了什么实际复杂度？
    3. 该功能的状态归谁所有（单一写者是谁）？
    4. 它向其他模块提供什么最小稳定接口？
    5. 它新增了多少需要长期维护的配置、缓存或运行期状态？
    6. 它可以替代或删除哪些旧代码或旧兼容分支？
    7. Antigravity 宿主是否已提供同类原生能力？
    8. 它是否会与外置主题或其他第三方插件争抢节点或功能？
    9. 功能关闭或卸载后是否真正停止一切监听、定时器、rAF 与内存占用？
    10. 它是否读写用户数据，如何确保异常中断与老配置升级零损？
    11. 下一位零会话记忆的开发者能否直接读懂并安全修改？
    12. 线上出问题后能否独立定位、回滚与干净卸载？
22. **文档漂移与长期维护**：同一规则只保留一份权威来源，其余文档只放短指针；数字型锚点（版本数、通道数、门禁数、ADR 索引）由 `version:check`、`repo-hygiene.test.mjs` 与 `npm run health` 自动校验防漂移。
23. **自动化测试和真实用户验收**：测试优先验证真实端到端行为而非脆弱源码字符串匹配；全部测试必须在隔离临时环境变量中运行且零触碰真实用户目录；明确区分「自动化已证」「启发式告警」「须真机/人工确认」三类结论，禁止通过 `skip`/删断言/放宽契约伪造全绿。
24. **Dev / Beta / RC / Stable 分级发布准入**：通过 `npm run release:check -- --channel dev|beta|rc|stable` 落地代码化门槛——`dev` 要求核心门禁与健康无 A 级阻断；`beta` 追加版本同步、双轨 33 通道编译与设置/迁移关键链；`rc` 追加全量跨平台测试、跨主题输入声明与安装回滚验证；`stable` 要求阻断清零、候选与交付物一致、支持平台核验及人类维护者明确签发（工具严格只读，绝不自动改版、推送或伪造人工确认）。
25. **原生客户端跨平台一致性**：Node `CONFIG_SCHEMA`、Windows C#、macOS Swift 与 Linux 便携脚本共享版本与配置单一真源（`scripts/codegen-installer-ssot.mjs` + `scripts/bump-version.mjs`）；无法在当前宿主系统编译的平台须做源级与生成一致性校验，并诚实记录未实机编译边界。
26. **多语言支持与无障碍体验**：统一维护 12 个一等公民语种（`zh-CN`/`zh-TW`/`en`/`ja`/`ko`/`es`/`fr`/`de`/`tr`/`vi`/`pt-BR`/`ru`），非 CJK 语种严格 0 汉字泄漏，0 独立 `yue` 词典（保留兼容映射）；尊重 RTL 容器、焦点可恢复性、键盘导航与 `prefers-reduced-motion`（含显式覆盖开关）。
27. **可复现故障诊断与最小必要日志**：提供脱敏、低噪声、可复现的只读诊断工具（`npm run compat:probe`、`scripts/profile-live-perf.mjs`、`npm run health`），错误提示面向人类可行动，日志限容轮转且严格零敏感字段。
28. **例外审批及 ADR 机制**：凡调整 `test/gates/*` 阈值、新增通道/语种/DLC 范式或设立结构性例外，必须经维护者审批并在 `docs/adr/ADR-NNN-<slug>.md` 记录原始问题、替代方案、影响面、验证方式与退出/回滚条件，自动纳入 `repo-hygiene.test.mjs` 动态校验。

---

## 三、十三条代码化架构铁律（Law 1–13）与自动化门禁映射

| 铁律 | 核心工程不变量 | 自动化守门文件（`test/gates/`） |
| :--- | :--- | :--- |
| **Law 1** | 零运行期 `node_modules` 依赖、0 静态/Worker 循环依赖、`L0→L4` 与 `src/` 四级单向 DAG（`src/{config,utils}` → `src/{cdp,compat,compiler,channels,security}` → `src/{platform,dlc}` → `src/daemon`）、扩展名统一（`.cjs`/`.mjs`）与全覆 `src/runtime/` + 浏览器 `vendor/**/*.js` 隔离 | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) |
| **Law 2** | 可读性优先模块聚合门禁（新模块 `<= 800 行` / `128 KiB` 反巨块、历史巨石按实测行数防膨胀、静态字典/CSS/资产/生成物独立分类、新建非资产手写业务源码禁单行 `> 500` 字且 `>= 4` 分号手工压行） | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) |
| **Law 3** | 唯一版本真源 `package.json#version` 对齐全部 38 处静态锚点 + `CHANGELOG.md` + C#/Swift SSOT codegen | [`i18n-and-version-sync.test.mjs`](../test/gates/i18n-and-version-sync.test.mjs) |
| **Law 4 / 4+** | `Ch1`（`auto` + 12 语）`< 512,000 B`、`pulse-vial-bridge.js < 36,864 B`、`configRefresh < 6,144 B`；`CHANNEL_REGISTRY` 32 条按需通道全守预算且全部可关闭通道关闭态 `0 B` | [`bundle-budget.test.mjs`](../test/gates/bundle-budget.test.mjs) |
| **Law 5** | 显式有限状态机（`session-fsm.mjs`）、SHA-256 内容指纹收敛与熔断退避 | 架构审查 + `daemon-fsm-and-coordinator.test.mjs` |
| **Law 6a / 6b** | `style.css`/`src/theme/*.css`/`vendor/**/*.css` 0 `:has(` / 100% ASCII / 括号配平 / `--_*` 短变量只减不增；运行期 0 `innerHTML`/`outerHTML`/`insertAdjacentHTML`；300Hz 性能与 R2 V8 IC 红线 | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) · [`performance-fitness.test.mjs`](../test/gates/performance-fitness.test.mjs) |
| **Law 7a–7e** | CDP 永久白名单、宿主 `.db` 物理绝缘、全仓 AV 红线 0 债、本地 HTTP 仅绑 `127.0.0.1`/`localhost`、Windows PE 元数据 / `asInvoker` / SignPath 与安全文档校验 | [`security-redteam.test.mjs`](../test/gates/security-redteam.test.mjs) |
| **Law 8** | 四阶段原子升级、用户受保护配置与资产绝对隔离、退役文件安全清扫 | `install-manifest-atomic.test.mjs` · `uninstall-and-storage.test.mjs` |
| **Law 9a / 9b** | 12 语种完整度与非 CJK 0 汉字、0 独立 `yue` 词典；全文档/元数据/`src/`/`vendor/` 面向用户 UI 0 禁用词 | [`i18n-and-version-sync.test.mjs`](../test/gates/i18n-and-version-sync.test.mjs) |
| **Law 10** | 全部受跟踪核心文本文件严格 UTF-8 无 BOM + LF 换行；禁止新增 `v10x-*`/`issueXX-*` 版本号碎片测试；根目录白名单锁定与全部 ADR / 门禁动态校验 | [`bundle-budget.test.mjs`](../test/gates/bundle-budget.test.mjs) · [`repo-hygiene.test.mjs`](../test/gates/repo-hygiene.test.mjs) |
| **Law 11** | 零原型链 Mixin God Object（全 `src/` 严格 0 处 `Object.assign(*.prototype, ...)`） | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) |
| **Law 12** | 唯一通道注册真源 `CHANNEL_REGISTRY`（0 平行通道表；缓存键、统计键与页面健康探针均派生自唯一注册表） | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) |
| **Law 13** | `config.example.json` 与 `CONFIG_SCHEMA`、`DEFAULT_CONFIG`、`VALIDATORS` 100% 对齐 | [`architecture-fitness.test.mjs`](../test/gates/architecture-fitness.test.mjs) |

---

## 四、核心目录结构总览 / Core Directory Layout

```text
obsidian-prism/
├── AGENTS.md                        # AI 代理现行实战开发合同
├── .github/                         # ARCHITECTURE.md / CONTRIBUTING.md / SECURITY.md / AI_POLICY.md / Workflows
├── docs/                            # adr/ (ADR-001~015) / ROADMAP.md / THIRD_PARTY_COMPAT.md / CODE_SIGNING_POLICY.md / CONTRIBUTORS.md / host-compat/
├── package.json / plugin.json       # 版本唯一真源、0 运行期依赖与开发脚本（test:gates / health / release:check / build:channels）
├── cdp.js / inject.js / remove.js   # 薄 Facade 与 CLI 注入/移除入口
├── style.css / ui-runtime.js / ...  # 根目录 25 个存量运行期模块（白名单冻结）
├── src/
│   ├── config/ & utils/             # L0 (.cjs)：配置 Schema/存储、路径与原子 FS 工具、服务国际化
│   ├── cdp/ & compat/               # L1 (.cjs)：CDP 传输、宿主选择器表 host-selectors.cjs 与第三方兼容真源
│   ├── compiler/ & channels/        # L1 (.cjs)：通道编译器、分块缓存、预编译校验与唯一 CHANNEL_REGISTRY
│   ├── security/                    # L1 (.mjs)：net-guard.mjs (SSRF/回环防线) / path-guard.mjs (统一路径/ADS/8.3/UNC 防线) / win-picker.mjs
│   ├── runtime/                     # L1 (.js) ：浏览器运行期辅助（含 ui-core/、ripple-core/、third-party-guard.js、host-theme-bridge.js）
│   ├── theme/                       # L1 (.css)：prism-theme-tokens.css 语义主题令牌契约（--ag-prism-*）
│   ├── platform/ & dlc/             # L2 (.cjs / .mjs)：四阶段原子安装同步与 Ed25519/SHA-256 DLC 管理器
│   └── daemon/                      # L3 (.mjs)：显式组合守护子系统、channel-orchestrator 与 session-fsm.mjs
├── sidecars/daemon/                 # L3：原生 Sidecar 守护入口、归档器、更新器、脱敏规则与内存守卫
├── vendor/                          # 32 条按需通道客户端与服务端（外置主题如 theme-borealis 独立托管于 RMvdesi/prism-borealis-console）
├── tools/install-plugin.cjs         # L4：CLI 原子安装/卸载工具
├── scripts/                         # L4：run-tests / bump-version / codegen-installer-ssot / build-* / health-report / release-check / probe-host-compat / profile-live-perf
├── installer/                       # L4：Windows C# 与 macOS Swift 原生安装器 / Watcher（消费 GeneratedSsot）
├── workbench/                       # L4：本地光学调试工作台
└── test/                            # L4：test/gates/ (6 套 28 项宪法门禁) + 跨域单元与集成回归测试
```

---

## 五、标准本地治理与验证命令 / Standard Governance & Verification Commands

```bash
# 1. 秒级宪法门禁（6 套 28 项，A/B 级阻断）
npm run test:gates

# 2. 唯一版本真源（38 锚点 + CHANGELOG + C#/Swift SSOT codegen）
npm run version:check

# 3. 全仓零排除 Biome 静态检查（dev-only）
npm run lint

# 4. 33 通道双轨编译体检（esbuild+deflateB91 与 --no-esbuild 原生回退）
node scripts/build-channels.mjs --no-write --compare
node scripts/build-channels.mjs --no-esbuild --no-write --compare

# 5. 正式工程健康报告（C 级预警 + 机读 JSON + 中文摘要 + 显式 manualPending）
npm run health

# 6. 分级发布准入只读校验（dev | beta | rc | stable）
npm run release:check -- --channel dev

# 7. 两阶段全量隔离测试（Stage 1 并发 + Stage 2 串行防抖）
node scripts/run-tests.mjs --all
```

- 实战开发合同：[`AGENTS.md`](../AGENTS.md) · 架构决策卡：[`docs/adr/README.md`](../docs/adr/README.md) · 宿主兼容矩阵：[`docs/host-compat/matrix.md`](../docs/host-compat/matrix.md) · 贡献指南：[`.github/CONTRIBUTING.md`](./CONTRIBUTING.md) · 安全策略：[`.github/SECURITY.md`](./SECURITY.md) · 签名策略：[`docs/CODE_SIGNING_POLICY.md`](../docs/CODE_SIGNING_POLICY.md) · 路线图：[`docs/ROADMAP.md`](../docs/ROADMAP.md)
