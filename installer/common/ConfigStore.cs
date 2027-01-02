using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using AgyClaudeStyle.Installer;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        private static readonly string[] CustomFontConfigKeys = new string[]
        {
            "chatFontCustom",
            "codeFontCustom",
            "uiFontCustom",
            "terminalFontCustom",
        };

        private static readonly string[] ListStringConfigKeys = new string[]
        {
            "telemetryMetrics",
            "telemetryCardOrder",
        };

        private static readonly string[][] TriStateBoolDefaults = new string[][]
        {
            new string[] { "convRipple", "medium", "off" },
            new string[] { "periodicModelPicker", "standard", "off" },
            new string[] { "composerPrismRim", "on", "off" },
        };

        private static readonly string[][] TriStateStringMaps = new string[][]
        {
            new string[] { "convRipple", "on", "medium" },
            new string[] { "convRipple", "true", "medium" },
            new string[] { "convRipple", "off", "off" },
            new string[] { "convRipple", "false", "off" },
            new string[] { "convRipple", "subtle", "subtle" },
            new string[] { "convRipple", "medium", "medium" },
            new string[] { "convRipple", "full", "full" },
            new string[] { "periodicModelPicker", "on", "standard" },
            new string[] { "periodicModelPicker", "true", "standard" },
            new string[] { "periodicModelPicker", "2d", "standard" },
            new string[] { "periodicModelPicker", "lowpower", "standard" },
            new string[] { "periodicModelPicker", "standard", "standard" },
            new string[] { "periodicModelPicker", "3d", "keyboard3d" },
            new string[] { "periodicModelPicker", "keyboard3d", "keyboard3d" },
            new string[] { "periodicModelPicker", "off", "off" },
            new string[] { "periodicModelPicker", "false", "off" },
            new string[] { "composerPrismRim", "on", "on" },
            new string[] { "composerPrismRim", "true", "on" },
            new string[] { "composerPrismRim", "rainbow", "on" },
            new string[] { "composerPrismRim", "silver", "silver" },
            new string[] { "composerPrismRim", "off", "off" },
            new string[] { "composerPrismRim", "false", "off" },
        };

        private static List<object> ExpandEnumSpec(string spec)
        {
            string[] items = spec == "L"
                ? GeneratedSsot.CanonicalLangValues
                : (spec == "A" ? GeneratedSsot.AutoOnOffValues : (spec == "O" ? GeneratedSsot.OnOffValues : spec.Split(',')));
            List<object> list = new List<object>(items.Length);
            for (int i = 0; i < items.Length; i++) list.Add(items[i]);
            return list;
        }

        public static Dictionary<string, object> CreateDefaultConfig()
        {
            Dictionary<string, object> d = new Dictionary<string, object>(StringComparer.Ordinal);
            for (int i = 0; i < GeneratedSsot.EnumSchemaSpecs.GetLength(0); i++)
            {
                d[GeneratedSsot.EnumSchemaSpecs[i, 0]] = GeneratedSsot.EnumSchemaSpecs[i, 1];
            }
            for (int i = 0; i < GeneratedSsot.BoolSchemaDefaultTrueKeys.Length; i++)
            {
                d[GeneratedSsot.BoolSchemaDefaultTrueKeys[i]] = true;
            }
            for (int i = 0; i < GeneratedSsot.BoolSchemaDefaultFalseKeys.Length; i++)
            {
                d[GeneratedSsot.BoolSchemaDefaultFalseKeys[i]] = false;
            }
            for (int i = 0; i < GeneratedSsot.StringSchemaKeys.Length; i++)
            {
                d[GeneratedSsot.StringSchemaKeys[i]] = "";
            }
            d["themeId"] = "classic";
            d["pollIntervalMs"] = 2500L;
            d["configVersion"] = 1L;
            d["effortMemoryMap"] = new Dictionary<string, object>(StringComparer.Ordinal);
            d["themePrefs"] = new Dictionary<string, object>(StringComparer.Ordinal);
            return d;
        }

        public static Dictionary<string, object> CreateFreshInstallConfig()
        {
            Dictionary<string, object> d = CreateDefaultConfig();
            d["configVersion"] = 2L;
            d["compatSeeded"] = false;
            d["mascot"] = "off";
            d["homeGlow"] = false;
            d["homeRipple"] = false;
            d["ripple"] = "off";
            d["convRipple"] = "off";
            d["hiddenDockTabs"] = "wallpaper,mascot,ai";
            d["features"] = new Dictionary<string, object>(StringComparer.Ordinal)
            {
                { "wallpaper", false },
                { "mascot", false },
                { "ai", false },
            };
            return d;
        }

        public static Dictionary<string, object> CreateDefaultValidators()
        {
            Dictionary<string, object> v = new Dictionary<string, object>(StringComparer.Ordinal);
            for (int i = 0; i < GeneratedSsot.EnumSchemaSpecs.GetLength(0); i++)
            {
                v[GeneratedSsot.EnumSchemaSpecs[i, 0]] = ExpandEnumSpec(GeneratedSsot.EnumSchemaSpecs[i, 2]);
            }
            for (int i = 0; i < GeneratedSsot.BoolSchemaDefaultTrueKeys.Length; i++)
            {
                v[GeneratedSsot.BoolSchemaDefaultTrueKeys[i]] = "boolean";
            }
            for (int i = 0; i < GeneratedSsot.BoolSchemaDefaultFalseKeys.Length; i++)
            {
                v[GeneratedSsot.BoolSchemaDefaultFalseKeys[i]] = "boolean";
            }
            for (int i = 0; i < GeneratedSsot.StringSchemaKeys.Length; i++)
            {
                v[GeneratedSsot.StringSchemaKeys[i]] = "string";
            }
            return v;
        }

        private static readonly Dictionary<string, object> BuiltinValidators = CreateDefaultValidators();

        public static string NormalizeMascotConfigValue(string raw)
        {
            if (raw == null) return null;
            if (raw == "dual") return "crab";
            if (raw == "off" || raw == "crab" || raw == "minis" || raw == "quad" || raw == "quad-minis") return raw;
            if (!raw.StartsWith("r:", StringComparison.Ordinal) || raw.Length <= 2) return null;
            string body = raw.Substring(2);
            bool minis = body.EndsWith("+m", StringComparison.Ordinal);
            if (minis) body = body.Substring(0, body.Length - 2);
            int[] counts = new int[4];
            bool[] seen = new bool[4];
            int rawTotal = 0;
            int total = 0;
            if (body.Length > 0)
            {
                string[] tokens = body.Split(',');
                for (int i = 0; i < tokens.Length; i++)
                {
                    string tok = tokens[i];
                    if (tok.Length != 2) return null;
                    int idx = tok[0] == 'c' ? 0 : (tok[0] == 'k' ? 1 : (tok[0] == 'd' ? 2 : (tok[0] == 'w' ? 3 : -1)));
                    int cnt = tok[1] - '0';
                    if (idx < 0 || seen[idx] || cnt < 0 || cnt > 4) return null;
                    seen[idx] = true;
                    rawTotal += cnt;
                    int clamped = cnt > 0 ? 1 : 0;
                    counts[idx] = clamped;
                    total += clamped;
                }
            }
            if (rawTotal > 6 || total > 4) return null;
            if (total == 0 && !minis) return "off";
            if (counts[0] == 1 && counts[1] == 1 && counts[2] == 0 && counts[3] == 0) return minis ? "minis" : "crab";
            if (counts[0] == 1 && counts[1] == 1 && counts[2] == 1 && counts[3] == 1) return minis ? "quad-minis" : "quad";
            char[] species = new char[] { 'c', 'k', 'd', 'w' };
            List<string> parts = new List<string>(4);
            for (int i = 0; i < 4; i++)
            {
                if (counts[i] > 0) parts.Add(species[i].ToString() + counts[i].ToString(CultureInfo.InvariantCulture));
            }
            return "r:" + string.Join(",", parts.ToArray()) + (minis ? "+m" : "");
        }

        public static bool TryGetSchemaInteger(object value, out long intVal)
        {
            intVal = 0L;
            if (value is int) { intVal = (int)value; return true; }
            if (value is long) { intVal = (long)value; return true; }
            if (value is short) { intVal = (short)value; return true; }
            if (value is byte) { intVal = (byte)value; return true; }
            if (value is double)
            {
                double d = (double)value;
                if (!double.IsNaN(d) && !double.IsInfinity(d) && Math.Truncate(d) == d && d >= -9007199254740991.0 && d <= 9007199254740991.0)
                {
                    intVal = (long)d;
                    return true;
                }
            }
            return false;
        }

        private static string SanitizeCustomFont(object v)
        {
            string s = v as string;
            if (s == null) return "";
            string c = s.Replace("\0", "").Replace("\r", "").Replace("\n", "");
            return c.Length > 160 ? c.Substring(0, 160) : c;
        }

        private static string NormalizeListStr(object v)
        {
            if (v is string) return SanitizeCustomFont(v);
            List<object> a = v as List<object>;
            if (a == null) return "";
            List<string> p = new List<string>(a.Count);
            foreach (object x in a)
            {
                if (x == null || (x is bool && !(bool)x) || (x is long && (long)x == 0L) || (x is int && (int)x == 0) || (x is double && (double)x == 0.0)) continue;
                string t = Convert.ToString(x, CultureInfo.InvariantCulture).Trim().ToLowerInvariant();
                if (t.Length > 0) p.Add(t);
            }
            return SanitizeCustomFont(string.Join(",", p.ToArray()));
        }

        public static bool IsValidThemeId(string s)
        {
            if (string.IsNullOrEmpty(s) || s.Length > 64) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                bool an = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
                if (i == 0 ? !an : (!an && c != '-')) return false;
            }
            return true;
        }

        public static string NormalizeHiddenDockTabs(object raw)
        {
            char[] bad = new char[] { '\0', '\r', '\n' };
            List<string> parts = new List<string>();
            if (raw is List<object>)
            {
                List<object> a = (List<object>)raw;
                if (a.Count > 16) return null;
                foreach (object x in a)
                {
                    string s = x as string;
                    if (s == null || s.Length > 64 || s.IndexOfAny(bad) >= 0) return null;
                    parts.Add(s);
                }
            }
            else if (raw is string)
            {
                string s = (string)raw;
                if (s.Length > 64 || s.IndexOfAny(bad) >= 0) return null;
                string t = s.Trim();
                if (t.Length == 0) return "";
                parts.AddRange(t.Split(','));
            }
            else return null;
            if (parts.Count == 0) return "";
            string[] order = new string[] { "wallpaper", "mascot", "ai" };
            bool[] seen = new bool[3];
            foreach (string p in parts)
            {
                int idx = Array.IndexOf(order, p.Trim());
                if (idx < 0) return null;
                seen[idx] = true;
            }
            List<string> o = new List<string>(3);
            for (int i = 0; i < 3; i++) if (seen[i]) o.Add(order[i]);
            return string.Join(",", o.ToArray());
        }

        private static bool HasControlChars(string s)
        {
            if (s == null) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c < 0x20 || c == 0x7F) return true;
            }
            return false;
        }

        private static bool TryNormalizeEffortMemoryMap(object value, out Dictionary<string, object> normalized)
        {
            normalized = null;
            Dictionary<string, object> src = value as Dictionary<string, object>;
            if (src == null || src.Count > 32) return false;
            Dictionary<string, object> dst = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, object> kv in src)
            {
                if (kv.Key == "__proto__" || kv.Key == "constructor" || kv.Key == "prototype") return false;
                if (string.IsNullOrEmpty(kv.Key) || kv.Key.Length > 120 || HasControlChars(kv.Key)) return false;
                string lv = kv.Value as string;
                if (lv != "low" && lv != "medium" && lv != "high" && lv != "xhigh" && lv != "ultra" && lv != "max") return false;
                dst[kv.Key] = lv;
            }
            normalized = dst;
            return true;
        }

        private static bool TryNormalizeThemePrefs(object value, out Dictionary<string, object> normalized)
        {
            normalized = null;
            Dictionary<string, object> src = value as Dictionary<string, object>;
            if (src == null || src.Count > 16) return false;
            Dictionary<string, object> dst = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, object> tkv in src)
            {
                if (tkv.Key == "__proto__" || tkv.Key == "constructor" || tkv.Key == "prototype" || !IsValidThemeId(tkv.Key)) return false;
                Dictionary<string, object> bucket = tkv.Value as Dictionary<string, object>;
                if (bucket == null || bucket.Count > 32) return false;
                Dictionary<string, object> clean = new Dictionary<string, object>(StringComparer.Ordinal);
                foreach (KeyValuePair<string, object> kv in bucket)
                {
                    if (kv.Key == "__proto__" || kv.Key == "constructor" || kv.Key == "prototype") return false;
                    if (string.IsNullOrEmpty(kv.Key) || kv.Key.Length > 64 || HasControlChars(kv.Key)) return false;
                    if (kv.Value is bool || kv.Value is int || kv.Value is long) clean[kv.Key] = kv.Value;
                    else if (kv.Value is double)
                    {
                        double dv = (double)kv.Value;
                        if (double.IsNaN(dv) || double.IsInfinity(dv)) return false;
                        clean[kv.Key] = dv;
                    }
                    else if (kv.Value is string)
                    {
                        string sv = (string)kv.Value;
                        if (sv.Length > 120 || sv.IndexOf('\0') >= 0) return false;
                        clean[kv.Key] = sv;
                    }
                    else return false;
                }
                if (Encoding.UTF8.GetByteCount(MiniJson.Stringify(clean, false)) > 4096) return false;
                dst[tkv.Key] = clean;
            }
            normalized = dst;
            return true;
        }

        private static bool TryNormalizeFeaturesValue(object value, out Dictionary<string, object> normalized)
        {
            normalized = null;
            Dictionary<string, object> src = value as Dictionary<string, object>;
            if (src == null) return false;
            Dictionary<string, object> dst = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, object> kv in src)
            {
                if (kv.Key == "__proto__" || kv.Key == "constructor" || kv.Key == "prototype") return false;
                if (kv.Key == "wallpaper")
                {
                    if (kv.Value is bool) dst["wallpaper"] = kv.Value;
                    else
                    {
                        string ws = kv.Value as string;
                        if (ws == "on" || ws == "true") dst["wallpaper"] = true;
                        else if (ws == "off" || ws == "false") dst["wallpaper"] = false;
                        else return false;
                    }
                }
                else if (kv.Key == "dockWidthPx")
                {
                    long dw;
                    if (!TryGetSchemaInteger(kv.Value, out dw) || dw < 380L || dw > 560L) return false;
                    dst["dockWidthPx"] = dw;
                }
                else if (kv.Value is bool)
                {
                    dst[kv.Key] = kv.Value;
                }
                else return false;
            }
            normalized = dst;
            return true;
        }

        private static bool ToBoolOnOff(object v)
        {
            if (v is bool) return (bool)v;
            string s = v as string;
            if (s == null) return false;
            string t = s.Trim();
            return t.Length > 0
                && !string.Equals(t, "off", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(t, "false", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(t, "0", StringComparison.Ordinal);
        }

        private static bool ToStrictOnBool(object v)
        {
            if (v is bool) return (bool)v;
            string s = v as string;
            if (s == null) return false;
            string t = s.Trim();
            return string.Equals(t, "on", StringComparison.OrdinalIgnoreCase)
                || string.Equals(t, "true", StringComparison.OrdinalIgnoreCase)
                || string.Equals(t, "1", StringComparison.Ordinal);
        }

        private static void ReconcileFeaturesField(Dictionary<string, object> res)
        {
            object o;
            if (!res.TryGetValue("features", out o) || !(o is Dictionary<string, object>)) return;
            Dictionary<string, object> fc = new Dictionary<string, object>((Dictionary<string, object>)o, StringComparer.Ordinal);
            object wp;
            if (fc.TryGetValue("wallpaper", out wp) && wp is string)
            {
                string ws = ((string)wp).Trim().ToLowerInvariant();
                if (ws == "on" || ws == "true") fc["wallpaper"] = true;
                else if (ws == "off" || ws == "false") fc["wallpaper"] = false;
            }
            res["features"] = fc;
        }

        private static void ReconcileAliasPairs(Dictionary<string, object> res)
        {
            for (int i = 0; i < GeneratedSsot.StringAliasPairs.Length; i++)
            {
                string[] sp = GeneratedSsot.StringAliasPairs[i];
                if (res.ContainsKey(sp[0])) res[sp[1]] = res[sp[0]];
                else if (res.ContainsKey(sp[1])) res[sp[0]] = res[sp[1]];
            }
            object langObj;
            if (res.TryGetValue("language", out langObj) && langObj is string)
            {
                string ll = ((string)langObj).Trim().ToLowerInvariant().Replace('_', '-');
                if (ll == "yue" || ll.StartsWith("yue-", StringComparison.Ordinal) || ll == "zh-yue" || ll.IndexOf("cantonese", StringComparison.Ordinal) >= 0)
                {
                    res["language"] = "zh-CN";
                    res["lang"] = "zh-CN";
                }
            }
            for (int i = 0; i < GeneratedSsot.BoolOnOffAliasPairs.Length; i++)
            {
                string[] bp = GeneratedSsot.BoolOnOffAliasPairs[i];
                if (!res.ContainsKey(bp[0]) && !res.ContainsKey(bp[1])) continue;
                bool on = ToBoolOnOff(res.ContainsKey(bp[0]) ? res[bp[0]] : res[bp[1]]);
                res[bp[0]] = on;
                res[bp[1]] = on ? "on" : "off";
            }
        }

        private static void ReconcileTriStateEnums(Dictionary<string, object> res)
        {
            for (int i = 0; i < TriStateBoolDefaults.Length; i++)
            {
                string key = TriStateBoolDefaults[i][0];
                object o;
                if (!res.TryGetValue(key, out o)) continue;
                if (o is bool)
                {
                    res[key] = (bool)o ? TriStateBoolDefaults[i][1] : TriStateBoolDefaults[i][2];
                    continue;
                }
                string rawStr = o as string;
                if (rawStr == null) continue;
                string norm = rawStr.Trim().ToLowerInvariant();
                for (int j = 0; j < TriStateStringMaps.Length; j++)
                {
                    if (TriStateStringMaps[j][0] == key && TriStateStringMaps[j][1] == norm)
                    {
                        res[key] = TriStateStringMaps[j][2];
                        break;
                    }
                }
            }
        }

        private static void ReconcileLegacyAndTypedFields(Dictionary<string, object> res)
        {
            object o;
            for (int i = 0; i < GeneratedSsot.StrictOnBoolKeys.Length; i++)
            {
                string k = GeneratedSsot.StrictOnBoolKeys[i];
                if (res.TryGetValue(k, out o) && (o is bool || o is string)) res[k] = ToStrictOnBool(o);
            }
            for (int i = 0; i < GeneratedSsot.NotOffBoolKeys.Length; i++)
            {
                string k = GeneratedSsot.NotOffBoolKeys[i];
                if (res.TryGetValue(k, out o) && (o is bool || o is string)) res[k] = ToBoolOnOff(o);
            }
            for (int i = 0; i < GeneratedSsot.BoolToOnOffKeys.Length; i++)
            {
                string k = GeneratedSsot.BoolToOnOffKeys[i];
                if (res.TryGetValue(k, out o) && o is bool) res[k] = (bool)o ? "on" : "off";
            }
            for (int i = 0; i < GeneratedSsot.LegacyValueMaps.Length; i++)
            {
                string[] row = GeneratedSsot.LegacyValueMaps[i];
                if (res.TryGetValue(row[0], out o) && string.Equals(o as string, row[1], StringComparison.Ordinal))
                {
                    res[row[0]] = row[2];
                }
            }
            if (res.TryGetValue("mascot", out o) && o is string)
            {
                string nm = NormalizeMascotConfigValue((string)o);
                if (nm != null) res["mascot"] = nm;
            }
            for (int i = 0; i < CustomFontConfigKeys.Length; i++)
            {
                if (res.ContainsKey(CustomFontConfigKeys[i])) res[CustomFontConfigKeys[i]] = SanitizeCustomFont(res[CustomFontConfigKeys[i]]);
            }
            for (int i = 0; i < ListStringConfigKeys.Length; i++)
            {
                if (res.ContainsKey(ListStringConfigKeys[i])) res[ListStringConfigKeys[i]] = NormalizeListStr(res[ListStringConfigKeys[i]]);
            }
            string nt;
            if (res.TryGetValue("hiddenDockTabs", out o) && (nt = NormalizeHiddenDockTabs(o)) != null) res["hiddenDockTabs"] = nt;
            long iv;
            if (res.TryGetValue("pollIntervalMs", out o) && TryGetSchemaInteger(o, out iv)) res["pollIntervalMs"] = iv;
            if (res.TryGetValue("configVersion", out o) && TryGetSchemaInteger(o, out iv)) res["configVersion"] = iv;
        }

        public static Dictionary<string, object> ReconcileConfigAliases(Dictionary<string, object> raw)
        {
            Dictionary<string, object> res = raw != null
                ? new Dictionary<string, object>(raw, StringComparer.Ordinal)
                : new Dictionary<string, object>(StringComparer.Ordinal);
            ReconcileFeaturesField(res);
            ReconcileAliasPairs(res);
            ReconcileTriStateEnums(res);
            ReconcileLegacyAndTypedFields(res);
            return res;
        }

        public static Dictionary<string, object> ReadConfig(string baseDir, PluginManifest manifest)
        {
            string cfgPath = Path.Combine(baseDir, "config.json");
            if (!File.Exists(cfgPath)) return CreateFreshInstallConfig();
            Dictionary<string, object> cfg = CreateDefaultConfig();
            if (manifest != null && manifest.DefaultConfig != null)
            {
                foreach (KeyValuePair<string, object> kv in manifest.DefaultConfig)
                {
                    if (kv.Value != null) cfg[kv.Key] = kv.Value;
                }
            }
            try
            {
                if (File.Exists(cfgPath))
                {
                    Dictionary<string, object> userCfg = ReconcileConfigAliases(MiniJson.ParseObject(File.ReadAllText(cfgPath, Encoding.UTF8)));
                    object hrVal;
                    if (!userCfg.ContainsKey("homeGlow") && userCfg.TryGetValue("homeRipple", out hrVal) && hrVal is bool && !(bool)hrVal)
                    {
                        userCfg["homeGlow"] = false;
                    }
                    foreach (KeyValuePair<string, object> kv in userCfg)
                    {
                        if (kv.Value == null) continue;
                        if (kv.Key == "pollIntervalMs")
                        {
                            long iv;
                            if (TryGetSchemaInteger(kv.Value, out iv) && iv >= 500L && iv <= 60000L) cfg[kv.Key] = iv;
                            continue;
                        }
                        if (kv.Key == "configVersion") { long iv; if (TryGetSchemaInteger(kv.Value, out iv) && iv >= 1L && iv <= 10L) cfg[kv.Key] = iv; continue; }
                        if (kv.Key == "autoPromptCdpRelaunch" || kv.Key == "autoRelaunchOnBareLaunch")
                        {
                            if (kv.Value is bool) cfg[kv.Key] = kv.Value;
                            continue;
                        }
                        if (kv.Key == "compatSeeded") { if (kv.Value is bool) cfg[kv.Key] = kv.Value; continue; }
                        if (kv.Key == "features")
                        {
                            Dictionary<string, object> normFeat;
                            if (TryNormalizeFeaturesValue(kv.Value, out normFeat)) cfg["features"] = normFeat;
                            continue;
                        }
                        if (kv.Key == "effortMemoryMap")
                        {
                            Dictionary<string, object> normEm;
                            if (TryNormalizeEffortMemoryMap(kv.Value, out normEm)) cfg["effortMemoryMap"] = normEm;
                            continue;
                        }
                        if (kv.Key == "themePrefs")
                        {
                            Dictionary<string, object> normTp;
                            if (TryNormalizeThemePrefs(kv.Value, out normTp)) cfg["themePrefs"] = normTp;
                            continue;
                        }
                        bool isKnown = BuiltinValidators.ContainsKey(kv.Key) || (manifest != null && manifest.Validators != null && manifest.Validators.ContainsKey(kv.Key));
                        if (!isKnown || ValidateConfigEntry(manifest, kv.Key, kv.Value))
                        {
                            cfg[kv.Key] = kv.Value;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("config.read", ex);
            }
            return ReconcileConfigAliases(cfg);
        }

        public static int ResolvePerfModeAutoTag(string baseDir)
        {
            try
            {
                string cfgPath = Path.Combine(baseDir, "config.json");
                if (!File.Exists(cfgPath)) return 1;
                Dictionary<string, object> raw = MiniJson.ParseObject(File.ReadAllText(cfgPath, Encoding.UTF8));
                object pmObj;
                if (raw == null || !raw.TryGetValue("performanceMode", out pmObj) || !(pmObj is string)) return 1;
                string norm = ((string)pmObj).Trim().ToLowerInvariant();
                if (norm == "performance" || norm == "eco" || norm == "balanced" || norm == "quality") return 0;
                return norm == "auto" ? 2 : 1;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("config.perf-mode-tag", ex);
                return 1;
            }
        }

        public static bool ValidateConfigEntry(PluginManifest manifest, string key, object value)
        {
            if (string.IsNullOrEmpty(key)) return false;
            if (key == "features") { Dictionary<string, object> normFeat; return TryNormalizeFeaturesValue(value, out normFeat); }
            if (key == "effortMemoryMap") { Dictionary<string, object> normEm; return TryNormalizeEffortMemoryMap(value, out normEm); }
            if (key == "themePrefs") { Dictionary<string, object> normTp; return TryNormalizeThemePrefs(value, out normTp); }
            if (key == "mascot") return value is string && NormalizeMascotConfigValue((string)value) != null;
            if (key == "themeId") return value is string && IsValidThemeId((string)value);
            if (key == "hiddenDockTabs") return NormalizeHiddenDockTabs(value) != null;
            if (key == "pollIntervalMs") { long iv; return TryGetSchemaInteger(value, out iv) && iv >= 500L && iv <= 60000L; }
            if (key == "configVersion") { long iv; return TryGetSchemaInteger(value, out iv) && iv >= 1L && iv <= 10L; }
            if (key == "autoPromptCdpRelaunch" || key == "autoRelaunchOnBareLaunch") return value is bool;
            if (key == "compatSeeded") return value is bool;
            object rule = null;
            if ((manifest == null || manifest.Validators == null || !manifest.Validators.TryGetValue(key, out rule)) && !BuiltinValidators.TryGetValue(key, out rule)) return false;
            string ruleStr = rule as string;
            if (ruleStr == "boolean")
            {
                if (!(value is bool)) { string sv = value as string; if (sv != "on" && sv != "off") return false; }
                return true;
            }
            if (ruleStr == "string")
            {
                string sv = value as string;
                return sv != null && sv.Length <= 160 && sv.IndexOfAny(new char[] { '\0', '\r', '\n' }) < 0;
            }
            if (rule is List<object>)
            {
                string strVal = value as string;
                if (strVal == null) return false;
                foreach (object item in (List<object>)rule) if (string.Equals(item as string, strVal, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        public static bool UpdateConfigBatch(string baseDir, PluginManifest manifest, Dictionary<string, object> entries)
        {
            if (entries == null || entries.Count == 0) return false;
            Dictionary<string, object> validPatch = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, object> kv in entries)
            {
                if (ValidateConfigEntry(manifest, kv.Key, kv.Value)) validPatch[kv.Key] = kv.Value;
            }
            if (validPatch.Count == 0) return false;
            Dictionary<string, object> reconciledPatch = ReconcileConfigAliases(validPatch);
            Dictionary<string, object> next = ReadConfig(baseDir, manifest);
            object sv, cv;
            if (reconciledPatch.TryGetValue("compatSeeded", out sv) && sv is bool && (bool)sv && !(next.TryGetValue("compatSeeded", out cv) && cv is bool && !(bool)cv)) return true;
            foreach (KeyValuePair<string, object> kv in reconciledPatch) next[kv.Key] = kv.Value;
            next = ReconcileConfigAliases(next);
            AtomicWriteJson(Path.Combine(baseDir, "config.json"), next);
            return true;
        }

        public static bool UpdateConfigSetting(string baseDir, PluginManifest manifest, string key, object value)
        {
            Dictionary<string, object> single = new Dictionary<string, object>(StringComparer.Ordinal);
            single[key] = value;
            return UpdateConfigBatch(baseDir, manifest, single);
        }
    }
}
