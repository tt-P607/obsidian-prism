using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        public static string ComputeHash(string str)
        {
            unchecked
            {
                uint h = 2166136261u;
                for (int i = 0; i < str.Length; i++)
                {
                    h ^= (uint)str[i];
                    h *= 16777619u;
                }
                return ToBase36(h);
            }
        }

        private static string ToBase36(uint value)
        {
            const string digits = "0123456789abcdefghijklmnopqrstuvwxyz";
            if (value == 0) return "0";
            char[] buf = new char[8];
            int pos = buf.Length;
            while (value > 0)
            {
                buf[--pos] = digits[(int)(value % 36u)];
                value /= 36u;
            }
            return new string(buf, pos, buf.Length - pos);
        }

        public static string ReadRuntimeBundle(string baseDir, PluginManifest manifest)
        {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < manifest.Parts.Count; i++)
            {
                if (i > 0) sb.Append('\n');
                string rel = manifest.Parts[i].Replace('/', Path.DirectorySeparatorChar);
                sb.Append(File.ReadAllText(Path.Combine(baseDir, rel), Encoding.UTF8));
            }
            return sb.ToString();
        }

        public static string BuildConfigRefreshExpression(string baseDir, PluginManifest manifest, long ackEpoch = 0)
        {
            Dictionary<string, object> nextCfg = new Dictionary<string, object>(ReadConfig(baseDir, manifest), StringComparer.Ordinal);
            string codeHash = "";
            try { codeHash = ComputeHash(ReadRuntimeBundle(baseDir, manifest)); }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("inject.hash-bundle", ex); }
            nextCfg["binding"] = manifest.SettingBinding;
            if (!string.IsNullOrEmpty(codeHash)) nextCfg["codeHash"] = codeHash;
            nextCfg["__fromFile"] = true;
            if (ackEpoch > 0) nextCfg["__ackEpoch"] = ackEpoch;
            int pmAuto = ResolvePerfModeAutoTag(baseDir);
            if (pmAuto > 0) nextCfg["__pmAuto"] = pmAuto;
            string cfgJson = MiniJson.Stringify(nextCfg, false);
            string verJson = MiniJson.StringifyString(manifest.Version);
            string hashJson = MiniJson.StringifyString(codeHash);

            StringBuilder sb = new StringBuilder(cfgJson.Length + 768);
            sb.Append("(() => {\n    const nextCfg = ").Append(cfgJson)
                .Append(";\n    const api = window.__agPrism || window.__agClaudeStyle;\n    if (!api || api.version !== ").Append(verJson)
                .Append(" || typeof api.refreshConfig !== 'function') return { ok: false, refreshed: false };\n    if (").Append(hashJson)
                .Append(" && api.codeHash && api.codeHash !== ").Append(hashJson)
                .Append(
                    ") return { ok: false, refreshed: false };\n" +
                    "    if (nextCfg.__pmAuto) try { (window.__agDomBus || globalThis.__agDomBus)?.resolveAutoBootPerfMode?.(nextCfg, window); } catch {}\n" +
                    "    api.refreshConfig(nextCfg);\n" +
                    "    const liveState = typeof api.getState === 'function' ? api.getState() : null;\n" +
                    "    const e = (liveState && liveState.cfg) || nextCfg, w = window, de = document.documentElement;\n" +
                    "    try { w.__agPrismTelemetry?.sync?.(e); } catch {}\n" +
                    "    try { w.__agPrismEffortSlider?.sync?.(e); } catch {}\n" +
                    "    try { w.__agPrismThought?.sync?.(e); } catch {}\n" +
                    "    try { if (e && (e.inlineDiff === 'off' || e.inlineDiff === false)) w.__agPrismInlineDiff?.destroy?.(); else w.__agPrismInlineDiff?.sync?.(e); } catch {}\n" +
                    "    try { if (e.omniModule === 'off') w.__agPrismOmni?.destroy?.(); else w.__agPrismOmni?.sync?.(e, w.__agPrismOmniServerMeta || null); } catch {}\n" +
                    "    if (e && e.sidebarStudio !== 'on') {\n" +
                    "      try { w.__agPrismSidebar?.sync?.(e, w.__agPrismSidebarMeta || null); } catch {}\n" +
                    "      try { w.__agPrismSidebar?.destroy?.(); } catch {}\n" +
                    "      try { delete w.__agPrismSidebar; } catch {}\n" +
                    "      try { if (de) ['data-ag-prism-mode', 'data-ag-prism-chat-kind', 'data-ag-prism-chat-telemetry', 'data-ag-cs-space', 'data-ag-cs-space-palette', 'data-ag-cs-space-accent'].forEach((a) => de.removeAttribute(a)); } catch {}\n" +
                    "    } else {\n" +
                    "      try { w.__agPrismSidebar?.sync?.(e, w.__agPrismSidebarMeta || null); } catch {}\n" +
                    "    }\n" +
                    "    try { const hiMode = e.hostLocalization; const hiLang = e.language; const navL = String((typeof navigator !== 'undefined' && ((navigator.languages && navigator.languages[0]) || navigator.language)) || '').trim(); if (hiMode === 'off') window.__agPrismHostI18n?.setMode?.('off'); else if (hiMode === 'on') w.__agPrismHostI18n?.setMode?.('on'); else if ((hiLang && hiLang !== 'zh-CN' && hiLang !== 'tr' && hiLang !== 'vi' && hiLang !== 'pt-BR' && hiLang !== 'ru' && hiLang !== 'auto') || ((!hiLang || hiLang === 'auto') && navL && !/^(?:zh(?:$|-(?:cn|hans|sg)(?:-|$))|(?:tr|vi|pt|ru)(?:$|-))/i.test(navL))) w.__agPrismHostI18n?.destroy?.(); else w.__agPrismHostI18n?.setMode?.('auto'); } catch {}\n" +
                    "    if (de) {\n" +
                    "      if (e && e.thoughtTranslate && e.thoughtTranslate !== 'off') de.setAttribute('data-ag-prism-thought-view', e.thoughtView === 'bilingual' ? 'bilingual' : 'immersive');\n" +
                    "      else de.removeAttribute('data-ag-prism-thought-view');\n" +
                    "      de.setAttribute('data-ag-prism-sidebar-studio', e && e.sidebarStudio === 'on' ? 'on' : 'off');\n" +
                    "      const pm = e && e.performanceMode, bus = w.__agPrismDomBus || w.__agDomBus || globalThis.__agDomBus;\n" +
                    "      if (bus?.applyPerformanceMode) { try { bus.applyPerformanceMode(pm, document, w); } catch {} }\n" +
                    "      else if (pm) de.setAttribute('data-ag-cs-perf-mode', pm === 'eco' ? 'performance' : pm === 'auto' ? 'balanced' : pm);\n" +
                    "    }\n" +
                    "    return { ok: true, refreshed: true, state: liveState };\n  })()"
                );
            return sb.ToString();
        }

        private static string ReadSafeFile(string dir, string rel)
        {
            string p = ResolveSafePluginFile(dir, rel);
            if (string.IsNullOrEmpty(p)) return "";
            try { return File.ReadAllText(p, Encoding.UTF8) ?? ""; }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("inject.read-safe-file", ex); return ""; }
        }

        private static string PrependParts(string dir, string s, string pfx, params string[] rels)
        {
            List<string> c = new List<string>(rels.Length + 1);
            foreach (string r in rels)
            {
                string t = ReadSafeFile(dir, r.IndexOf('/') >= 0 ? r : pfx + r);
                if (!string.IsNullOrEmpty(t)) c.Add(t);
            }
            if (c.Count == 0) return s;
            c.Add(s);
            return string.Join(";\n", c);
        }

        public static string BuildOmniClientExpression(string baseDir, PluginManifest manifest)
        {
            string clientSource = ReadSafeFile(baseDir, "vendor/omni-viewer/omni-client.js");
            if (string.IsNullOrEmpty(clientSource)) return "";
            clientSource = PrependParts(baseDir, clientSource, "vendor/omni-viewer/", "omni-url-path.js", "omni-aux-overlay.js");
            Dictionary<string, object> config = ReadConfig(baseDir, manifest);
            string cfgJson = MiniJson.Stringify(config, false);
            string hashJson = MiniJson.StringifyString(ComputeHash(clientSource));
            StringBuilder sb = new StringBuilder(clientSource.Length + cfgJson.Length + 1024);
            sb.Append(
                "(() => {\n  const href = String((typeof location !== 'undefined' && location && location.href) || '');\n" +
                "  const ttl = String((typeof document !== 'undefined' && document && document.title) || '').trim();\n" +
                "  if (/^(?:untitled|launchpad)$/i.test(ttl) || /\\/launchpad(?:\\.html)?(?:[?#]|$)/i.test(href)) return { ok: false, skipped: true };\n" +
                "  if (/^(?:devtools|chrome|chrome-extension|edge|about|data|blob|plugin|agy-mcp-app|agy-browser-stream|agy-favicon):/i.test(href)) return { ok: false, skipped: true };\n" +
                "  if (/^https?:\\/\\/(127\\.0\\.0\\.1|localhost|\\[::1\\])(?::\\d+)?\\/(?:viewer|sandbox|stream|api)(?:[/?#]|$)/i.test(href)) return { ok: false, skipped: true };\n" +
                "  const bootCfg = ").Append(cfgJson).Append(";\n  const nextHash = ").Append(hashJson).Append(
                ";\n  const liveCfg = (window.__agPrism && typeof window.__agPrism.getState === 'function' && window.__agPrism.getState()?.cfg) || bootCfg;\n" +
                "  const serverMeta = window.__agPrismOmniServerMeta || null;\n  const prev = window.__agPrismOmni;\n" +
                "  const reused = Boolean(prev && prev.codeHash === nextHash && typeof prev.sync === 'function');\n" +
                "  if (!reused) {\n    try { prev?.destroy?.(); } catch {}\n    ").Append(clientSource).Append(
                "\n    if (window.__agPrismOmni && typeof window.__agPrismOmni === 'object') { try { window.__agPrismOmni.codeHash = nextHash; } catch {} }\n" +
                "  }\n  try { window.__agPrismOmni?.sync?.(liveCfg, serverMeta); } catch {}\n" +
                "  if (liveCfg && liveCfg.omniModule === 'off') return { ok: true, status: 'disabled' };\n" +
                "  return { ok: true, status: reused ? 'synced' : (window.__agPrismOmni ? 'mounted' : 'ready') };\n})()");
            return sb.ToString();
        }

        public const string ThoughtRemoveExpression =
            "(() => {\n" +
            "  try { window.__agPrismThought?.destroy?.(); } catch {}\n" +
            "  try { document.querySelectorAll?.('[data-testid=\"prism-thought-ai-config\"]')?.forEach?.((el) => el.remove()); } catch {}\n" +
            "  try { delete window.__agPrismThought; } catch {}\n" +
            "  try { delete globalThis.__agPrismThought; } catch {}\n" +
            "  try { delete window.__agPrismThoughtSettingsUi; } catch {}\n" +
            "  try { delete globalThis.__agPrismThoughtSettingsUi; } catch {}\n" +
            "  try {\n" +
            "    const sec = document.getElementById?.('ag-cs-settings-sec') || document.getElementById?.('ag-prism-settings-sec');\n" +
            "    if (sec) {\n" +
            "      sec.__prismThoughtUiHandle = null;\n" +
            "      sec.__prismMountThoughtUi?.();\n" +
            "    }\n" +
            "  } catch {}\n" +
            "  return { ok: true, status: 'off' };\n" +
            "})()";

        public static bool ShouldEnableThought(Dictionary<string, object> cfg)
        {
            if (cfg == null) return false;
            Dictionary<string, object> reconciled = ReconcileConfigAliases(cfg);
            object rawObj;
            if (!reconciled.TryGetValue("thoughtTranslate", out rawObj)) return false;
            string rawStr = rawObj as string;
            if (string.IsNullOrEmpty(rawStr)) return false;
            string raw = rawStr.Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(raw) || raw == "off" || raw == "false" || raw == "0" || raw == "none")
            {
                return false;
            }
            return raw == "machine" || raw == "ai" || raw == "on" || raw == "auto";
        }

        public static string BuildThoughtExpression(string baseDir, PluginManifest manifest)
        {
            Dictionary<string, object> config = ReadConfig(baseDir, manifest);
            return BuildThoughtExpression(baseDir, config);
        }

        private const string SubchannelHostGuardPrefix =
            "(() => {\n" +
            "  try { if (window.self !== window.top) return { ok: false, status: 'skipped-subframe' }; } catch { return { ok: false, status: 'skipped-subframe' }; }\n" +
            "  const hasDomMarker = () => {\n" +
            "    try {\n" +
            "      if (document.body && document.body.classList && (document.body.classList.contains('theme-standalone') || document.body.classList.contains('monaco-workbench'))) return true;\n" +
            "      return Boolean(typeof document.querySelector === 'function' && document.querySelector('.agy-shell, .agy-home, [data-testid=\"aux-pane-split\"], [data-testid=\"conversation-view\"], [data-testid=\"agent-input-box\"], [data-testid=\"model-selector-trigger\"], .monaco-workbench'));\n" +
            "    } catch { return false; }\n" +
            "  };\n" +
            "  let needDomMarkerOnReady = false;\n" +
            "  let isPlainHttpLocalhost = false;\n" +
            "  try {\n" +
            "    const loc = typeof window !== 'undefined' && window.location;\n" +
            "    const href = loc && typeof loc.href === 'string' ? loc.href : '';\n" +
            "    if (href) {\n" +
            "      const low = href.toLowerCase();\n" +
            "      if (/^(?:devtools|data|chrome(?:-extension)?|edge|blob|plugin|agy-mcp-app|agy-browser-stream|agy-favicon):/.test(low)) return { ok: false, status: 'skipped-non-host' };\n" +
            "      if (low.startsWith('vscode-file://') || low.startsWith('app://') || low.startsWith('about:')) {\n" +
            "        const ttl = String(document.title || '').trim();\n" +
            "        if (/^(?:untitled|launchpad)$/i.test(ttl) || /\\/launchpad(?:\\.html)?(?:[?#]|$)/i.test(low)) return { ok: false, status: 'skipped-non-host' };\n" +
            "      }\n" +
            "      if (low.startsWith('http:') || low.startsWith('https:')) {\n" +
            "        const m = /^(https?):\\/\\/(127\\.0\\.0\\.1|localhost|\\[::1\\])(?::\\d+)?(\\/[^?#]*)?(?:[?#]|$)/i.exec(href);\n" +
            "        if (!m) return { ok: false, status: 'skipped-non-host' };\n" +
            "        const pathname = (m[3] || '/').toLowerCase();\n" +
            "        if (/^\\/(?:viewer(?:\\/|$)|sandbox(?:\\/|$)|stream(?:\\/|$)|api(?:\\/|$))/.test(pathname)) return { ok: false, status: 'skipped-non-host' };\n" +
            "        if (!hasDomMarker()) {\n" +
            "          isPlainHttpLocalhost = m[1].toLowerCase() === 'http';\n" +
            "          const rs = String(document.readyState || '');\n" +
            "          if (isPlainHttpLocalhost) { if (rs === 'loading') needDomMarkerOnReady = true; else return { ok: false, status: 'skipped-non-host' }; }\n" +
            "          else if (!/\\bantigravity\\b/i.test(String(document.title || ''))) { if (rs === 'loading') needDomMarkerOnReady = true; else return { ok: false, status: 'skipped-non-host' }; }\n" +
            "        }\n" +
            "      }\n" +
            "    }\n" +
            "  } catch {}\n";

        public static string BuildThoughtExpression(string pluginDir, Dictionary<string, object> cfg)
        {
            if (!ShouldEnableThought(cfg)) return "";
            string clientSource = ReadSafeFile(pluginDir, "vendor/thought-translator/thought-client.js");
            string settingsUiSource = ReadSafeFile(pluginDir, "vendor/thought-translator/thought-settings-ui.js");
            if (string.IsNullOrEmpty(clientSource) || string.IsNullOrEmpty(settingsUiSource)) return "";
            clientSource = PrependParts(pluginDir, clientSource, "vendor/thought-translator/", "vendor/thought-translator/tool-step-verbs.js", "thought-markdown-pills.js", "thought-stream-dom.js");

            Dictionary<string, object> bootCfg = new Dictionary<string, object>(ReconcileConfigAliases(cfg), StringComparer.Ordinal);
            object rawModeObj;
            string rawMode = (bootCfg.TryGetValue("thoughtTranslate", out rawModeObj) && rawModeObj is string)
                ? ((string)rawModeObj).Trim().ToLowerInvariant() : "";
            bootCfg["thoughtTranslate"] = (rawMode == "machine") ? "machine" : "ai";

            string bootCfgJson = MiniJson.Stringify(bootCfg, false);
            string codeHash = ComputeHash(clientSource + "\n" + settingsUiSource);
            string hashJson = MiniJson.StringifyString(codeHash);

            StringBuilder sb = new StringBuilder(clientSource.Length + settingsUiSource.Length + bootCfgJson.Length + 3072);
            sb.Append(SubchannelHostGuardPrefix).Append(
                "  const getSettingsSec = () => { try { return document.getElementById?.('ag-cs-settings-sec') || document.getElementById?.('ag-prism-settings-sec') || null; } catch { return null; } };\n" +
                "  const cleanupThought = () => { try { "
            ).Append(ThoughtRemoveExpression).Append(
                "; } catch {} };\n" +
                "  const getLiveCfg = () => { try { const st = window.__agPrism?.getState?.(); return st && st.cfg && typeof st.cfg === 'object' ? st.cfg : null; } catch { return null; } };\n" +
                "  const bootCfg = ").Append(bootCfgJson).Append(";\n" +
                "  const initialLiveCfg = getLiveCfg();\n" +
                "  if (initialLiveCfg && initialLiveCfg.thoughtTranslate === 'off') { cleanupThought(); return { ok: true, status: 'off', skippedByLiveCfg: true }; }\n" +
                "  const targetHash = ").Append(hashJson).Append(";\n" +
                "  const mountOrReuse = () => {\n" +
                "    if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) return { ok: false, status: 'skipped-non-host' };\n" +
                "    const liveCfg = getLiveCfg();\n" +
                "    if (liveCfg && liveCfg.thoughtTranslate === 'off') { cleanupThought(); return { ok: true, status: 'off', skippedByLiveCfg: true }; }\n" +
                "    const effectiveCfg = liveCfg || bootCfg;\n" +
                "    const existingThought = window.__agPrismThought;\n" +
                "    const existingUi = window.__agPrismThoughtSettingsUi || globalThis.__agPrismThoughtSettingsUi;\n" +
                "    if (existingThought && existingThought.__prismCodeHash === targetHash && existingUi && existingUi.__prismCodeHash === targetHash) {\n" +
                "      try { existingThought.sync?.(effectiveCfg); } catch {}\n" +
                "      try { window.__agPrism?.syncAbsorbed?.(); } catch {}\n" +
                "      try { getSettingsSec()?.__prismMountThoughtUi?.(); } catch {}\n" +
                "      return { ok: true, reused: true, codeHash: targetHash };\n" +
                "    }\n" +
                "    cleanupThought();\n" +
                "    ;").Append(clientSource).Append(";\n" +
                "    ;").Append(settingsUiSource).Append(";\n" +
                "    const mountedThought = window.__agPrismThought || globalThis.__agPrismThought;\n" +
                "    const mountedUi = window.__agPrismThoughtSettingsUi || globalThis.__agPrismThoughtSettingsUi;\n" +
                "    if (mountedThought && typeof mountedThought === 'object') { mountedThought.__prismCodeHash = targetHash; try { window.__agPrismThought = mountedThought; } catch {} try { globalThis.__agPrismThought = mountedThought; } catch {} }\n" +
                "    if (mountedUi && typeof mountedUi === 'object') { mountedUi.__prismCodeHash = targetHash; try { window.__agPrismThoughtSettingsUi = mountedUi; } catch {} try { globalThis.__agPrismThoughtSettingsUi = mountedUi; } catch {} }\n" +
                "    try { mountedThought?.sync?.(effectiveCfg); } catch {}\n" +
                "    try { window.__agPrism?.syncAbsorbed?.(); } catch {}\n" +
                "    try { getSettingsSec()?.__prismMountThoughtUi?.(); } catch {}\n" +
                "    return { ok: true, status: 'mounted', codeHash: targetHash };\n" +
                "  };\n" +
                "  if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {\n" +
                "    document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });\n" +
                "    return { ok: true, status: 'deferred', codeHash: targetHash };\n" +
                "  }\n" +
                "  return mountOrReuse();\n" +
                "})()");
            return sb.ToString();
        }

        public const string InlineDiffRemoveExpression =
            "(() => {\n" +
            "  try { window.__agPrismInlineDiff?.destroy?.(); } catch {}\n" +
            "  try { document.getElementById?.('ag-prism-inline-diff-css')?.remove?.(); } catch {}\n" +
            "  try { document.querySelectorAll?.('.ag-cs-inline-diff-box, .ag-cs-diff-ctx-menu')?.forEach?.((el) => el.remove()); } catch {}\n" +
            "  try { delete window.__agPrismInlineDiff; } catch {}\n" +
            "  try { delete globalThis.__agPrismInlineDiff; } catch {}\n" +
            "  try { delete window.__agPrismInlineDiffFactory; } catch {}\n" +
            "  try { delete globalThis.__agPrismInlineDiffFactory; } catch {}\n" +
            "  try { delete window.__agPrismInlineDiffResolve; } catch {}\n" +
            "  return { ok: true, status: 'off' };\n" +
            "})()";

        public static bool ShouldEnableInlineDiff(Dictionary<string, object> cfg)
        {
            if (cfg == null) return true;
            Dictionary<string, object> reconciled = ReconcileConfigAliases(cfg);
            object rawObj;
            if (!reconciled.TryGetValue("inlineDiff", out rawObj) || rawObj == null) return true;
            if (rawObj is bool) return (bool)rawObj;
            string rawStr = rawObj as string;
            if (string.IsNullOrEmpty(rawStr)) return true;
            string raw = rawStr.Trim().ToLowerInvariant();
            return raw != "off" && raw != "false" && raw != "0" && raw != "none";
        }

        public static string BuildInlineDiffExpression(string baseDir, PluginManifest manifest)
        {
            Dictionary<string, object> config = ReadConfig(baseDir, manifest);
            return BuildInlineDiffExpression(baseDir, config);
        }

        public static string BuildInlineDiffExpression(string pluginDir, Dictionary<string, object> cfg)
        {
            if (!ShouldEnableInlineDiff(cfg)) return "";
            string clientSource = ReadSafeFile(pluginDir, "vendor/inline-diff/inline-diff-client.js");
            if (string.IsNullOrEmpty(clientSource)) return "";
            clientSource = PrependParts(pluginDir, clientSource, "vendor/inline-diff/", "inline-diff-styles.js", "inline-diff-renderer.js");

            Dictionary<string, object> bootCfg = ReconcileConfigAliases(cfg);
            string bootCfgJson = MiniJson.Stringify(bootCfg, false);
            string codeHash = ComputeHash(clientSource);
            string hashJson = MiniJson.StringifyString(codeHash);

            StringBuilder sb = new StringBuilder(clientSource.Length + bootCfgJson.Length + 2560);
            sb.Append(SubchannelHostGuardPrefix).Append(
                "  const cleanupInlineDiff = () => { try { "
            ).Append(InlineDiffRemoveExpression).Append(
                "; } catch {} };\n" +
                "  const getLiveCfg = () => { try { const st = window.__agPrism?.getState?.(); return st && st.cfg && typeof st.cfg === 'object' ? st.cfg : null; } catch { return null; } };\n" +
                "  const bootCfg = ").Append(bootCfgJson).Append(";\n" +
                "  const targetHash = ").Append(hashJson).Append(";\n" +
                "  const mountOrReuse = () => {\n" +
                "    if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) return { ok: false, status: 'skipped-non-host' };\n" +
                "    const liveCfg = getLiveCfg();\n" +
                "    if (liveCfg && (liveCfg.inlineDiff === 'off' || liveCfg.inlineDiff === false)) { cleanupInlineDiff(); return { ok: true, status: 'off', skippedByLiveCfg: true }; }\n" +
                "    const effectiveCfg = liveCfg || bootCfg;\n" +
                "    const existing = window.__agPrismInlineDiff || globalThis.__agPrismInlineDiff;\n" +
                "    if (existing && !existing.getDebugState?.()?.destroyed && existing.__prismCodeHash === targetHash && typeof existing.sync === 'function') {\n" +
                "      try { existing.sync(effectiveCfg); } catch {}\n" +
                "      return { ok: true, reused: true, codeHash: targetHash };\n" +
                "    }\n" +
                "    cleanupInlineDiff();\n" +
                "    ;").Append(clientSource).Append(";\n" +
                "    let mounted = window.__agPrismInlineDiff || globalThis.__agPrismInlineDiff;\n" +
                "    const factory = window.__agPrismInlineDiffFactory || globalThis.__agPrismInlineDiffFactory;\n" +
                "    if (!mounted && typeof factory === 'function') { try { mounted = factory({ window, document }); } catch {} }\n" +
                "    if (mounted && typeof mounted === 'object') { mounted.__prismCodeHash = targetHash; try { window.__agPrismInlineDiff = mounted; } catch {} try { globalThis.__agPrismInlineDiff = mounted; } catch {} }\n" +
                "    if (typeof factory === 'function') { try { window.__agPrismInlineDiffFactory = factory; } catch {} try { globalThis.__agPrismInlineDiffFactory = factory; } catch {} }\n" +
                "    try { mounted?.sync?.(effectiveCfg); } catch {}\n" +
                "    return { ok: true, status: 'mounted', codeHash: targetHash };\n" +
                "  };\n" +
                "  if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {\n" +
                "    document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });\n" +
                "    return { ok: true, status: 'deferred', codeHash: targetHash };\n" +
                "  }\n" +
                "  return mountOrReuse();\n" +
                "})()");
            return sb.ToString();
        }

        public static string BuildInjectExpression(string baseDir, PluginManifest manifest)
        {
            Dictionary<string, object> initCfg = new Dictionary<string, object>(ReadConfig(baseDir, manifest), StringComparer.Ordinal);
            string css = File.ReadAllText(Path.Combine(baseDir, "style.css"), Encoding.UTF8);
            if (css.IndexOf("--ag-prism-bg-canvas", StringComparison.Ordinal) < 0)
            {
                string tok = ReadSafeFile(baseDir, "src/theme/prism-theme-tokens.css");
                if (!string.IsNullOrEmpty(tok)) css = tok + "\n" + css;
            }
            string bundle = ReadRuntimeBundle(baseDir, manifest);
            string codeHash = ComputeHash(bundle);
            initCfg["binding"] = manifest.SettingBinding;
            initCfg["codeHash"] = codeHash;
            initCfg["__fromFile"] = true;
            int pmAuto = ResolvePerfModeAutoTag(baseDir);
            if (pmAuto > 0) initCfg["__pmAuto"] = pmAuto;

            string styleIdJson = MiniJson.StringifyString(manifest.StyleId);
            string verJson = MiniJson.StringifyString(manifest.Version);
            StringBuilder sb = new StringBuilder(css.Length + bundle.Length + 4608);
            sb.Append("(() => {\n    const css = ").Append(MiniJson.StringifyString(css)).Append(
                ";\n    const migrateLegacyStorage = () => {\n      try {\n" +
                "        if (typeof localStorage === 'undefined' || !localStorage) return;\n" +
                "        const legacyRaw = localStorage.getItem('ag-claude-style:config');\n" +
                "        const v3Raw = localStorage.getItem('agClaudeStyle.settings.v3');\n" +
                "        const prismRaw = localStorage.getItem('ag-prism:config');\n" +
                "        if (!prismRaw && (legacyRaw || v3Raw)) localStorage.setItem('ag-prism:config', legacyRaw || v3Raw);\n" +
                "        if (!v3Raw && (prismRaw || legacyRaw)) localStorage.setItem('agClaudeStyle.settings.v3', prismRaw || legacyRaw);\n" +
                "      } catch {}\n    };\n" +
                "    const cleanupLegacyResidue = () => {\n" +
                "      try { const oldStyle = document.getElementById('ag-claude-style-css'); if (oldStyle) oldStyle.remove(); } catch {}\n" +
                "      try { const oldApi = window.__agClaudeStyle; if (oldApi && (!window.__agPrism || Number(oldApi.version) <= 2)) { if (typeof oldApi.destroy === 'function') oldApi.destroy(); delete window.__agClaudeStyle; } } catch {}\n" +
                "    };\n    const applyStyle = () => {\n      const targetParent = document.head || document.documentElement;\n" +
                "      if (!targetParent) return;\n      cleanupLegacyResidue();\n      let style = document.getElementById("
            ).Append(styleIdJson).Append(");\n      if (!style) { style = document.createElement('style'); style.id = ").Append(styleIdJson).Append(
                "; }\n      if (style.textContent !== css) { style.textContent = css; style.removeAttribute?.('data-ag-cs-flat'); }\n" +
                "      if (style.parentNode !== targetParent || targetParent.lastElementChild !== style) targetParent.appendChild(style);\n" +
                "    };\n\n    let status = 'ok';\n    let mounted = false;\n    const stripForeignMount = () => {\n" +
                "      try { window.__agPrismTelemetry?.destroy?.(); } catch {}\n" +
                "      try { window.__agPrismEffortSlider?.destroy?.(); } catch {}\n" +
                "      try { window.__agPrismThought?.destroy?.(); } catch {}\n" +
                "      try { document.querySelectorAll?.('[data-testid=\"prism-thought-ai-config\"]')?.forEach?.((el) => el.remove()); } catch {}\n" +
                "      try { window.__agPrismInlineDiff?.destroy?.(); } catch {}\n" +
                "      try { document.querySelectorAll?.('.ag-cs-inline-diff-box, .ag-cs-diff-ctx-menu')?.forEach?.((el) => el.remove()); } catch {}\n" +
                "      try { window.__agPrismOmni?.destroy?.(); } catch {}\n" +
                "      try { window.__agPrismContextMenu?.destroy?.(); } catch {}\n" +
                "      try { document.querySelectorAll?.('.ag-cs-ctx-menu, .ag-cs-ctx-toast')?.forEach?.((el) => el.remove()); } catch {}\n" +
                "      try { window.__agPrismHostI18n?.destroy?.(); document.documentElement?.removeAttribute?.('data-ag-prism-host-i18n'); } catch {}\n" +
                "      try { document.documentElement?.removeAttribute?.('data-ag-cs-model-menu'); document.querySelectorAll?.('[data-ag-cs-aux-dual],[data-ag-cs-model-overlay]').forEach((el) => { el.removeAttribute('data-ag-cs-aux-dual'); el.removeAttribute('data-ag-cs-model-overlay'); }); } catch {}\n" +
                "      try { window.__agPrism?.destroy?.(); } catch {}\n      try { document.getElementById("
            ).Append(styleIdJson).Append(
                ")?.remove(); } catch {}\n" +
                "      try { document.getElementById('ag-claude-style-css')?.remove(); document.getElementById('ag-prism-settings-v101-css')?.remove(); document.getElementById('ag-prism-omni-css')?.remove(); document.getElementById('ag-prism-inline-diff-css')?.remove(); } catch {}\n" +
                "      delete window.__agPrismThought; delete window.__agPrismThoughtSettingsUi; delete globalThis.__agPrismThoughtSettingsUi; delete window.__agPrismInlineDiff; delete globalThis.__agPrismInlineDiff; delete window.__agPrismInlineDiffFactory; delete globalThis.__agPrismInlineDiffFactory; delete window.__agPrismInlineDiffResolve; delete window.__agPrismOmni; delete window.__agPrismContextMenu; delete globalThis.__agPrismContextMenu; delete window.__agPrism; delete window.__agClaudeStyle;\n" +
                "    };\n    const hasDomWorkbenchMarkers = () => {\n      try {\n" +
                "        if (document.body?.classList && (document.body.classList.contains('theme-standalone') || document.body.classList.contains('monaco-workbench'))) return true;\n" +
                "        return Boolean(document.querySelector('.agy-shell, .agy-home, [data-testid=\"aux-pane-split\"], [data-testid=\"conversation-view\"], [data-testid=\"agent-input-box\"], [data-testid=\"model-selector-trigger\"], .monaco-workbench'));\n" +
                "      } catch { return false; }\n    };\n    const checkHostIdentity = () => {\n      try {\n" +
                "        const href = String((typeof window !== 'undefined' && window.location && window.location.href) || '');\n" +
                "        if (!href) return 'ok';\n        const low = href.toLowerCase();\n" +
                "        if (/^(?:devtools|data|chrome(?:-extension)?|edge|blob|plugin|agy-mcp-app|agy-browser-stream|agy-favicon):/.test(low)) return 'reject';\n" +
                "        const ttl = String(document.title || '').trim();\n" +
                "        const bareAux = /^(?:untitled|launchpad)$/i.test(ttl) || /(?:^|\\/)launchpad(?:\\.html)?(?:[?#]|$)/i.test(href);\n" +
                "        if (low.startsWith('vscode-file://') || low.startsWith('app://') || low.startsWith('about:')) return bareAux ? 'reject' : 'ok';\n" +
                "        if (bareAux) return 'reject';\n" +
                "        const m = /^(https?):\\/\\/(127\\.0\\.0\\.1|localhost|\\[::1\\])(?::\\d+)?(\\/[^?#]*)?(?:[?#]|$)/i.exec(href);\n" +
                "        if (!m) return low.startsWith('http:') || low.startsWith('https:') ? 'reject' : 'ok';\n" +
                "        const pathname = (m[3] || '/').toLowerCase();\n" +
                "        if (/^\\/(?:viewer(?:\\/|$)|sandbox(?:\\/|$)|stream(?:\\/|$)|api(?:\\/|$))/.test(pathname)) return 'reject';\n" +
                "        if (hasDomWorkbenchMarkers()) return 'ok';\n        const rs = String(document.readyState || '');\n" +
                "        if (m[1].toLowerCase() === 'http') return rs === 'loading' ? 'defer' : 'reject';\n" +
                "        if (/\\bantigravity\\b/i.test(ttl)) return 'ok';\n        return rs === 'complete' ? 'reject' : 'ok';\n" +
                "      } catch { return 'ok'; }\n    };\n    const mount = () => {\n      if (mounted || !document.documentElement) return;\n" +
                "      const hostVerdict = checkHostIdentity();\n" +
                "      if (hostVerdict === 'reject') { status = 'skipped-non-host'; stripForeignMount(); return; }\n" +
                "      if (hostVerdict === 'defer') { status = 'deferred'; document.addEventListener('DOMContentLoaded', () => mount(), { once: true }); return; }\n" +
                "      mounted = true;\n      try {\n        cleanupLegacyResidue();\n        if (!window.__agPrismRepoBridge) {\n" +
                "          const fn = (a) => Promise.resolve({ ok: false, offline: true, action: typeof a === 'string' ? a : (a && a.action) || 'status', noRemote: true, hasRemote: false, branch: 'local', commit: "
            ).Append(verJson).Append(", shortHash: ").Append(verJson).Append(
                " });\n          fn.call = fn; fn.request = fn; fn.status = () => fn('status'); fn.pull = () => fn('pull'); fn.sync = () => fn('pull'); fn.resolve = () => {};\n" +
                "          window.__agPrismRepoBridge = fn;\n        }\n" +
                "        if (document.head) applyStyle();\n        else document.addEventListener('DOMContentLoaded', applyStyle, { once: true });\n        const bootCfg = "
            ).Append(MiniJson.Stringify(initCfg, false)).Append(
                ";\n        const existingPrism = window.__agPrism || window.__agClaudeStyle;\n" +
                "        const autoPm = () => { try { (window.__agDomBus || globalThis.__agDomBus)?.resolveAutoBootPerfMode?.(bootCfg, window); } catch {} };\n" +
                "        const bundleUnchanged = Boolean(\n          existingPrism &&\n          existingPrism.version === "
            ).Append(verJson).Append(
                " &&\n          existingPrism.codeHash === bootCfg.codeHash &&\n          typeof existingPrism.refreshConfig === 'function'\n        );\n" +
                "        if (bundleUnchanged) {\n          autoPm();\n          existingPrism.refreshConfig(bootCfg);\n        } else {\n          try { existingPrism?.destroy?.(); } catch {}\n" +
                "          try { window.__agPrismTelemetry?.destroy?.(); } catch {}\n" +
                "          try { window.__agPrismEffortSlider?.destroy?.(); } catch {}\n" +
                "          try { window.__agPrismThought?.destroy?.(); } catch {}\n" +
                "          try { window.__agPrismOmni?.destroy?.(); } catch {}\n" +
                "          try { window.__agPrismContextMenu?.destroy?.(); } catch {}\n" +
                "          try { document.querySelectorAll?.('[data-ag-prism-fallback=\"1\"]').forEach((n) => n.remove()); } catch {}\n          "
            ).Append(bundle).Append(
                "\n          autoPm();\n          if (typeof globalThis.__agCsUiMain === 'function') {\n            globalThis.__agCsUiMain(bootCfg);\n          }\n        }\n" +
                "        migrateLegacyStorage();\n" +
                "        if (window.__agClaudeStyle && !window.__agPrism) window.__agPrism = window.__agClaudeStyle;\n" +
                "        else if (window.__agPrism) window.__agClaudeStyle = window.__agPrism;\n" +
                "        const liveState = window.__agPrism && typeof window.__agPrism.getState === 'function' ? window.__agPrism.getState() : null;\n" +
                "        const effectiveCfg = (liveState && liveState.cfg) || bootCfg;\n" +
                "        try { window.__agPrismTelemetry?.sync?.(effectiveCfg); } catch {}\n" +
                "        try { window.__agPrismEffortSlider?.sync?.(effectiveCfg); } catch {}\n" +
                "        try { window.__agPrismThought?.sync?.(effectiveCfg); } catch {}\n" +
                "        try { if (effectiveCfg.omniModule === 'off') window.__agPrismOmni?.destroy?.(); else window.__agPrismOmni?.sync?.(effectiveCfg, window.__agPrismOmniServerMeta || null); } catch {}\n" +
                "        if (document.documentElement && !document.documentElement.hasAttribute('data-ag-prism')) document.documentElement.setAttribute('data-ag-prism', "
            ).Append(verJson).Append(
                ");\n      } catch (e) {\n        status = 'error: ' + (e && e.message ? e.message : String(e));\n" +
                "        if (typeof console !== 'undefined' && console.error) console.error('[obsidian-prism] init error:', e);\n" +
                "      }\n    };\n\n    if (document.documentElement) mount();\n    else {\n      status = 'deferred';\n      const onReady = () => { if (document.documentElement) { document.removeEventListener('readystatechange', onReady); document.removeEventListener('DOMContentLoaded', onReady); mount(); } };\n" +
                "      document.addEventListener('readystatechange', onReady);\n      document.addEventListener('DOMContentLoaded', onReady);\n    }\n" +
                "    const api = window.__agPrism || window.__agClaudeStyle;\n" +
                "    const st = api && typeof api.getState === 'function' ? api.getState() : null;\n" +
                "    return { version: "
            ).Append(verJson).Append(", status, state: st };\n  })()");
            return sb.ToString();
        }
    }
}
