# ADR-008: 合理通道预算余量与禁止反可读性压缩红线

- **状态 / Status**: Accepted（经人类维护者于 `2026-12-04 15:02 CST` 明确批准）
- **守护铁律**: [`.github/ARCHITECTURE.md`](../../.github/ARCHITECTURE.md) 铁律 ② ④ · **门禁**: [`bundle-budget.test.mjs`](../../test/gates/bundle-budget.test.mjs) / [`architecture-fitness.test.mjs`](../../test/gates/architecture-fitness.test.mjs)

## 背景 / Context
早期预算棘轮持续逼近临界线（如 `Ch1` 仅余数十字节、`Ch12/Ch14/Ch15/Ch20` 与部分历史单文件仅余数字节至数百字节），导致迭代修复期间被迫以“把可读变量名缩成单字母、拆碎选择器字面量”凑字节，反复引发源码字面量回归断裂、代码哈希失配与维护质量劣化。

## 决策 / Decision
1. 合理放宽过紧的通道与单文件预算上限（保持按需通道关闭态 `0 B` 与新建模块 `<= 800 行` 规范不变，并经 Q27 架构波次 `93e3b9df` 校准健康余量）：
   - `Ch1`（`auto` + 12 语，含 W6 棘轮）：初版 `< 450,000 B`，Q27 校准为 `< 512,000 B`（`500 KiB`，实测纯原生 Raw 12 语 `<= 443 KB`）；`configRefresh < 6,144 B`；`pulse-vial-bridge.js < 36,864 B`；
   - `Ch3 sidebar` / `Ch10 mascot` / `Ch13 telemetry`：初版 `144 KiB`，Q27 校准为 `<= 180,224 B`（`176 KiB`）；`Ch14 effortSlider`：Q27 校准为 `<= 172,032 B`（`168 KiB`）；
   - `Ch12 homeStudio`：Q27 校准为 `<= 106,496 B`（`104 KiB`）；`Ch15 workbenchEnhancer`：`<= 73,728 B`（`72 KiB`）；`Ch17 projectPartitions`：Q27 校准为 `<= 110,592 B`（`108 KiB`）；`Ch20 prismDock <= 294,912 B`（`288 KiB`）；`Ch31 convReorder`：Q27 校准为 `<= 32,768 B`（`32 KiB`）；
   - `dock-shell.js` 对齐标准 `<= 40,960 B`，并为高活跃紧绷旧单文件预留健康余量（全部实时预算以 [`src/channels/channel-specs.cjs`](../../src/channels/channel-specs.cjs) 与 [`src/channels/channel-specs-addons.cjs`](../../src/channels/channel-specs-addons.cjs) 为唯一代码真相源）。
   - `vendor/periodic-picker/periodic-picker-stub.js` 解除 `2,047` 列单行混淆、恢复清晰多行命名并补齐 IME 守卫（`isComposing`/`keyCode === 229`），按 `< 4,096 B`（`4 KB`）预算放行（`Ch16` 运行期仍自动 `minifySingleSource`）。
2. **反可读性压缩红线**：严禁为了凑字节预算而将可读变量名/函数名压缩为无意义单字母或拆碎关键字面量；逼近预算时必须通过按需通道解耦或模块拆分治理，而非人为丑化源码。
3. **安全与架构红线 0 放宽**：零外部依赖、DAG 分层、0 `innerHTML`、0 `:has(`、9 语种非 CJK 0 汉字、版本真相源与四防安全门禁永久锁死。

## 为什么绝不能改回去 / Why Never Revert
牺牲可读性与字面量契约去微抠数十字节不产生任何真实性能收益，反而持续制造隐蔽回归与维护债；留出健康余量配合清晰模块化拆分才是可持续的工程纪律。
