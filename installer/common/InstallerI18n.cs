using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace AgyClaudeStyle
{
    public static class InstallerI18n
    {
        private static readonly object _langLock = new object();
        private static string _explicitLang = null;
        private static string _explicitLangRaw = null;

        public static string NormalizeLang(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            string s = raw.Trim().ToLowerInvariant();
            if (s.Length == 0 || s == "auto" || s == "system" || s == "default") return null;
            if (s == "zh" || s.StartsWith("zh-", StringComparison.Ordinal) || s.StartsWith("zh_", StringComparison.Ordinal) || s == "cn" || s == "chinese") return "zh";
            return "en";
        }

        public static void SetPreferredLang(string lang)
        {
            string normalized = NormalizeLang(lang);
            lock (_langLock) { _explicitLang = normalized; _explicitLangRaw = normalized != null ? (lang ?? "").Trim() : null; }
        }

        public static string ExplicitLang
        {
            get { lock (_langLock) { return _explicitLang; } }
        }

        public static string EffectiveLang
        {
            get
            {
                string explicitCopy;
                lock (_langLock)
                {
                    explicitCopy = _explicitLang;
                }
                if (!string.IsNullOrEmpty(explicitCopy))
                {
                    return explicitCopy;
                }
                string envLang = NormalizeLang(Environment.GetEnvironmentVariable("AG_PRISM_LANG"));
                if (!string.IsNullOrEmpty(envLang))
                {
                    return envLang;
                }
                string uiName = "";
                try
                {
                    CultureInfo ui = CultureInfo.CurrentUICulture;
                    if (ui != null && !string.IsNullOrEmpty(ui.Name))
                    {
                        uiName = ui.Name;
                    }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("i18n.ui-culture", ex);
                }
                return uiName.StartsWith("zh", StringComparison.OrdinalIgnoreCase) ? "zh" : "en";
            }
        }

        public static bool IsZhUi
        {
            get { return string.Equals(EffectiveLang, "zh", StringComparison.Ordinal); }
        }

        public static bool IsTraditionalZhUi
        {
            get
            {
                if (!IsZhUi) return false;
                string raw;
                lock (_langLock) { raw = _explicitLangRaw; }
                if (string.IsNullOrEmpty(raw)) raw = Environment.GetEnvironmentVariable("AG_PRISM_LANG");
                if (string.IsNullOrEmpty(raw))
                {
                    try { raw = CultureInfo.CurrentUICulture != null ? CultureInfo.CurrentUICulture.Name : ""; }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("i18n.trad-culture", ex); raw = ""; }
                }
                if (string.IsNullOrEmpty(raw)) return false;
                string s = raw.Trim().ToLowerInvariant().Replace('_', '-');
                return s.StartsWith("zh-tw", StringComparison.Ordinal) ||
                       s.StartsWith("zh-hk", StringComparison.Ordinal) ||
                       s.StartsWith("zh-mo", StringComparison.Ordinal) ||
                       s.StartsWith("zh-hant", StringComparison.Ordinal);
            }
        }

        public static string Tr(string zh, string en)
        {
            return IsZhUi ? (zh ?? "") : (en ?? "");
        }

        public static string TrFormat(string zhFormat, string enFormat, params object[] args)
        {
            string fmt = IsZhUi ? (zhFormat ?? "") : (enFormat ?? "");
            if (args == null || args.Length == 0) return fmt;
            return string.Format(CultureInfo.InvariantCulture, fmt, args);
        }

        public static bool TryParseLangArg(string[] args, ref int index, out string lang)
        {
            lang = null;
            if (args == null || index < 0 || index >= args.Length) return false;
            string a = args[index];
            if (string.IsNullOrEmpty(a)) return false;
            if (string.Equals(a, "--lang", StringComparison.OrdinalIgnoreCase))
            {
                if (index + 1 < args.Length)
                {
                    lang = args[++index];
                    return true;
                }
                return false;
            }
            if (a.StartsWith("--lang=", StringComparison.OrdinalIgnoreCase))
            {
                lang = a.Substring(7);
                return true;
            }
            return false;
        }
    }

    public static class DiagnosticLog
    {
        private const int MaxEntries = 128;
        private static readonly object _lock = new object();
        private static readonly string[] _ring = new string[MaxEntries];
        private static int _writeIndex = 0;
        private static int _count = 0;

        private static readonly Regex UrlUserInfoRegex = new Regex(
            @"(https?|wss?|plugin)://[^\s/@""'<>]+@",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        private static readonly Regex SensitiveQueryParamRegex = new Regex(
            @"([?&](?:token|access_token|refresh_token|id_token|auth|authorization|signature|sig|key|api_key|apikey|secret|password|passwd|pwd|csrf|session|cookie|_workstationAccessToken|_cloudshellAccessToken)=)[^&\s#""'<>]+",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        private static readonly Regex SensitiveUrlFragmentRegex = new Regex(
            @"((?:https?|wss?|plugin)://[^\s#""'<>]+)#[^\s""'<>]+",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        private static readonly Regex BearerTokenRegex = new Regex(
            @"\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        private static readonly Regex ApiKeyRegex = new Regex(
            @"\bsk-[A-Za-z0-9_-]{12,}",
            RegexOptions.Compiled
        );

        private static string RedactHomePrefix(string text, string homeRaw)
        {
            if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(homeRaw)) return text;
            string norm = homeRaw.Trim().TrimEnd('\\', '/');
            if (norm.Length < 3) return text;
            string backslashForm = norm.Replace('/', '\\');
            string doubleBackslashForm = backslashForm.Replace("\\", "\\\\");
            string slashForm = backslashForm.Replace('\\', '/');
            string s = Regex.Replace(text, Regex.Escape(doubleBackslashForm), "<USER_HOME>", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, Regex.Escape(backslashForm), "<USER_HOME>", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, Regex.Escape(slashForm), "<USER_HOME>", RegexOptions.IgnoreCase);
            return s;
        }

        public static string SanitizeDiagnosticText(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Replace("\r\n", " ")
                .Replace("\r", " ")
                .Replace("\n", " ")
                .Replace("\u2028", " ")
                .Replace("\u2029", " ");
            try { s = RedactHomePrefix(s, Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)); } catch { }
            try { s = RedactHomePrefix(s, Environment.GetEnvironmentVariable("USERPROFILE")); } catch { }
            s = SensitiveUrlFragmentRegex.Replace(s, "$1#<REDACTED>");
            s = UrlUserInfoRegex.Replace(s, "$1://<REDACTED>@");
            s = SensitiveQueryParamRegex.Replace(s, "$1<REDACTED>");
            s = BearerTokenRegex.Replace(s, "$1<REDACTED>");
            s = ApiKeyRegex.Replace(s, "<REDACTED>");
            return s;
        }

        public static void SwallowExpected(string tag, Exception ex)
        {
            string safeTag = SanitizeDiagnosticText(string.IsNullOrEmpty(tag) ? "diag" : tag).Trim();
            if (string.IsNullOrEmpty(safeTag)) safeTag = "diag";
            string exSummary = ex != null
                ? (ex.GetType().Name + ": " + SanitizeDiagnosticText(ex.Message ?? ""))
                : "none";
            string line = "[" + DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture) + "] " + safeTag + ": " + exSummary;
            lock (_lock)
            {
                _ring[_writeIndex] = line;
                _writeIndex = (_writeIndex + 1) % MaxEntries;
                if (_count < MaxEntries) _count++;
            }
            if (string.Equals(Environment.GetEnvironmentVariable("PRISM_DEBUG_INSTALLER"), "1", StringComparison.Ordinal))
            {
                try { Console.Error.WriteLine("[obsidian-prism][diag] " + line); }
                catch { }
            }
        }

        public static string[] GetRecentEntries()
        {
            lock (_lock)
            {
                string[] result = new string[_count];
                int start = _count < MaxEntries ? 0 : _writeIndex;
                for (int i = 0; i < _count; i++)
                {
                    result[i] = _ring[(start + i) % MaxEntries];
                }
                return result;
            }
        }

        public static void Clear()
        {
            lock (_lock)
            {
                Array.Clear(_ring, 0, _ring.Length);
                _writeIndex = 0;
                _count = 0;
            }
        }
    }
}
