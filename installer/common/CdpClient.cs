using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using AgyClaudeStyle.Installer;

namespace AgyClaudeStyle
{
    public class BareHostProcessInfo
    {
        public int Pid;
        public string ExePath;
        public long StartTimeMs;
        public long UptimeMs;
    }

    public class CdpPageInfo
    {
        public string Id;
        public string Title;
        public string Url;
        public string WebSocketDebuggerUrl;
    }

    public class ActivePortProbeResult
    {
        public int? RawPort;
        public int? LivePort;
        public List<CdpPageInfo> Pages;
        public bool IsStalePort;
        public bool IsConnectionRefused;
        public bool IsTransientTimeout;
        public int ConsecutiveFailures;
    }

    public class PluginManifest
    {
        public string Version;
        public string StyleId;
        public string SettingBinding;
        public List<string> Parts;
        public Dictionary<string, object> DefaultConfig;
        public Dictionary<string, object> Validators;
        public string RemoveExpression;

        public static PluginManifest Load(string baseDir)
        {
            string manifestPath = Path.Combine(baseDir, "manifest.json");
            Dictionary<string, object> raw = MiniJson.ParseObject(File.ReadAllText(manifestPath, Encoding.UTF8));
            PluginManifest m = new PluginManifest();
            m.Version = GetString(raw, "version", GeneratedSsot.PluginVersion);
            m.StyleId = GetString(raw, "styleId", "ag-prism-css");
            m.SettingBinding = GetString(raw, "settingBinding", "__agPrismSetting");
            m.RemoveExpression = GetString(raw, "removeExpression", "");
            m.Parts = new List<string>();
            List<object> partsObj = raw.ContainsKey("parts") ? raw["parts"] as List<object> : null;
            if (partsObj != null)
            {
                for (int i = 0; i < partsObj.Count; i++)
                {
                    string s = partsObj[i] as string;
                    if (!string.IsNullOrEmpty(s)) m.Parts.Add(s);
                }
            }
            Dictionary<string, object> defaults = CdpHelper.CreateDefaultConfig();
            Dictionary<string, object> rawDefaults = raw.ContainsKey("defaultConfig") ? raw["defaultConfig"] as Dictionary<string, object> : null;
            if (rawDefaults != null)
            {
                foreach (KeyValuePair<string, object> kv in rawDefaults)
                {
                    if (kv.Value != null) defaults[kv.Key] = kv.Value;
                }
            }
            m.DefaultConfig = defaults;
            Dictionary<string, object> validators = CdpHelper.CreateDefaultValidators();
            Dictionary<string, object> rawValidators = raw.ContainsKey("validators") ? raw["validators"] as Dictionary<string, object> : null;
            if (rawValidators != null)
            {
                foreach (KeyValuePair<string, object> kv in rawValidators)
                {
                    if (kv.Value != null) validators[kv.Key] = kv.Value;
                }
            }
            m.Validators = validators;
            return m;
        }

        private static string GetString(Dictionary<string, object> d, string k, string fallback)
        {
            object v;
            if (d.TryGetValue(k, out v) && v is string) return (string)v;
            return fallback;
        }
    }
}
