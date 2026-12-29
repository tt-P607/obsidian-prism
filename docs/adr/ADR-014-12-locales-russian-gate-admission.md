# ADR-014: 12 语种扩展（`+ru` 俄语）正式纳管门禁

- **状态 / Status**: Accepted（经维护者显式授权于 `v1.1.4` 周期合入第 12 规范语种俄语 `ru`，`Refs #544, Refs #498`）
- **守护铁律**: [`.github/ARCHITECTURE.md`](../../.github/ARCHITECTURE.md) 铁律 ③ ④ ⑨ · **门禁**: [`i18n-and-version-sync.test.mjs`](../../test/gates/i18n-and-version-sync.test.mjs) / [`bundle-budget.test.mjs`](../../test/gates/bundle-budget.test.mjs) / [`repo-hygiene.test.mjs`](../../test/gates/repo-hygiene.test.mjs)

## 背景 / Context
社区反馈 #544 与早期探索 PR #498 提出了俄语（`Русский` / `ru`）本地化诉求。在延续 [ADR-010](./ADR-010-11-locales-gate-admission.md) 架构纪律的前提下，全仓标准语种从 11 语扩展至 **12 语**（`zh-CN`、`zh-TW`、`en`、`ja`、`ko`、`es`、`fr`、`de`、`tr`、`vi`、`pt-BR`、`ru`），覆盖核心配置、编译期分片、守护/DLC/存储后端、思考翻译西里尔字母识别、Prism Dock 全量新开关及宿主/Swarm 字典。

## 决策 / Decision
1. 正式将标准语种数组扩展为 **12 语**（末尾追加 `'ru'`），同步将 `WORKBENCH_I18N` 列数断言扩展至 12 列，并纳管 `src/runtime/i18n-ru-locale.js`。
2. 将非 CJK 零汉字校验集合扩展至 **9 门非汉字语种**（新增 `'ru'`），并将 `hostI18n` / `swarmI18n` 预算强检扩展覆盖 `'ru'`。
3. 明确重申：**严禁放宽 `CH1_HARD_LIMIT`（`< 450,000 B`）、[`channel-specs.cjs`](../../src/channels/channel-specs.cjs) 任何分通道 `budgetBytes`、`LEGACY_SIZE_RATCHET` 单文件棘轮、非 CJK 零汉字与零 `yue` 独立词典门禁**；俄语词典均以按需切片或紧凑共享键表形式落盘。

## 为什么绝不能改回去 / Why Never Revert
若不将 `ru` 纳入门禁强检，后续迭代极易造成俄语缺键、西里尔检测回归、汉字泄漏或打包超限逃逸 CI 检查。
