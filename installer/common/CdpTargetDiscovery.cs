using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        private static readonly HttpClient SharedHttp = CreateSharedHttpClient();

        private static HttpClient CreateSharedHttpClient()
        {
            HttpClientHandler handler = new HttpClientHandler();
            handler.UseProxy = false;
            HttpClient client = new HttpClient(handler);
            // 高于 Windows loopback TCP SYN 重传(~2.1s)，以捕获 ConnectionRefused
            client.Timeout = TimeSpan.FromMilliseconds(3000);
            return client;
        }

        public static string GetPortFilePath()
        {
            string appData = Environment.GetEnvironmentVariable("APPDATA");
            if (string.IsNullOrEmpty(appData))
            {
                appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            }
            return Path.Combine(appData, "Antigravity", "DevToolsActivePort");
        }

        public static int? ReadPort(int? overridePort)
        {
            if (overridePort.HasValue && overridePort.Value > 0) return overridePort.Value;
            string envPort = Environment.GetEnvironmentVariable("AG_CDP_PORT");
            if (!string.IsNullOrEmpty(envPort))
            {
                int p;
                if (int.TryParse(envPort.Trim(), out p) && p > 0) return p;
            }
            try
            {
                string portFile = GetPortFilePath();
                if (!File.Exists(portFile)) return null;
                string[] lines = File.ReadAllLines(portFile, Encoding.UTF8);
                if (lines.Length == 0) return null;
                int p;
                if (int.TryParse(lines[0].Trim(), out p) && p > 0) return p;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("cdp.read-port", ex);
            }
            return null;
        }

        public static async Task<bool> IsPortAliveAsync(int port, int timeoutMs = 1200)
        {
            if (port <= 0 || port > 65535) return false;
            int effectiveMs = timeoutMs > 100 ? timeoutMs : 1200;
            using (CancellationTokenSource cts = new CancellationTokenSource(effectiveMs))
            {
                try
                {
                    string url = string.Format("http://127.0.0.1:{0}/json/list", port);
                    using (HttpResponseMessage resp = await SharedHttp.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token).ConfigureAwait(false))
                    {
                        return resp.IsSuccessStatusCode;
                    }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("cdp.is-port-alive", ex);
                    return false;
                }
            }
        }

        private static bool IsConnectionRefusedException(Exception ex)
        {
            if (ex == null) return false;
            Queue<Exception> q = new Queue<Exception>();
            q.Enqueue(ex);
            while (q.Count > 0)
            {
                Exception cur = q.Dequeue();
                if (cur == null) continue;
                SocketException sex = cur as SocketException;
                if (sex != null && sex.SocketErrorCode == SocketError.ConnectionRefused)
                {
                    return true;
                }
                AggregateException agg = cur as AggregateException;
                if (agg != null && agg.InnerExceptions != null)
                {
                    for (int i = 0; i < agg.InnerExceptions.Count; i++) q.Enqueue(agg.InnerExceptions[i]);
                }
                if (cur.InnerException != null) q.Enqueue(cur.InnerException);
            }
            return false;
        }

        private static bool IsTransientTimeoutException(Exception ex)
        {
            if (ex == null) return false;
            Queue<Exception> q = new Queue<Exception>();
            q.Enqueue(ex);
            while (q.Count > 0)
            {
                Exception cur = q.Dequeue();
                if (cur == null) continue;
                if (cur is TaskCanceledException || cur is OperationCanceledException || cur is TimeoutException)
                {
                    return true;
                }
                WebException wex = cur as WebException;
                if (wex != null && wex.Status == WebExceptionStatus.Timeout)
                {
                    return true;
                }
                SocketException sex = cur as SocketException;
                if (sex != null && sex.SocketErrorCode == SocketError.TimedOut)
                {
                    return true;
                }
                AggregateException agg = cur as AggregateException;
                if (agg != null && agg.InnerExceptions != null)
                {
                    for (int i = 0; i < agg.InnerExceptions.Count; i++) q.Enqueue(agg.InnerExceptions[i]);
                }
                if (cur.InnerException != null) q.Enqueue(cur.InnerException);
            }
            return false;
        }

        public static Task<ActivePortProbeResult> ProbeActivePortAsync(int? overridePort)
        {
            return ProbeActivePortAsync(overridePort, false, 0);
        }

        public static async Task<ActivePortProbeResult> ProbeActivePortAsync(
            int? overridePort,
            bool hasActiveAttachedSession,
            int consecutiveTimeoutFailures
        )
        {
            ActivePortProbeResult res = new ActivePortProbeResult();
            int? rawPort = ReadPort(overridePort);
            res.RawPort = rawPort;
            if (!rawPort.HasValue)
            {
                res.LivePort = null;
                res.Pages = null;
                res.IsStalePort = false;
                res.IsConnectionRefused = false;
                res.IsTransientTimeout = false;
                res.ConsecutiveFailures = 0;
                return res;
            }
            try
            {
                List<CdpPageInfo> pages = await ListPagesAsync(rawPort.Value).ConfigureAwait(false);
                if (pages != null)
                {
                    res.LivePort = rawPort;
                    res.Pages = pages;
                    res.IsStalePort = false;
                    res.IsConnectionRefused = false;
                    res.IsTransientTimeout = false;
                    res.ConsecutiveFailures = 0;
                    return res;
                }
                res.LivePort = null;
                res.Pages = null;
                res.IsStalePort = true;
                res.ConsecutiveFailures = (consecutiveTimeoutFailures > 0 ? consecutiveTimeoutFailures : 0) + 1;
                return res;
            }
            catch (Exception ex)
            {
                bool isRefused = IsConnectionRefusedException(ex);
                bool isTimeout = !isRefused && IsTransientTimeoutException(ex);
                int nextFailures = (consecutiveTimeoutFailures > 0 ? consecutiveTimeoutFailures : 0) + 1;
                res.LivePort = null;
                res.Pages = null;
                res.IsConnectionRefused = isRefused;
                res.IsTransientTimeout = isTimeout;
                res.ConsecutiveFailures = nextFailures;
                // 活跃会话：Refused 立即判死，瞬态超时连败 2 次判死
                if (isRefused)
                {
                    res.IsStalePort = true;
                }
                else if (hasActiveAttachedSession && isTimeout && nextFailures < 2)
                {
                    res.IsStalePort = false;
                }
                else
                {
                    res.IsStalePort = true;
                }
                return res;
            }
        }

        public static bool IsBareAuxiliaryTarget(string title, string pageUrl)
        {
            string ttl = (title ?? "").Trim();
            if (string.Equals(ttl, "Untitled", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(ttl, "launchpad", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            string rawUrl = (pageUrl ?? "").Trim();
            int qIdx = rawUrl.IndexOfAny(new char[] { '?', '#' });
            string cleanUrl = (qIdx >= 0 ? rawUrl.Substring(0, qIdx) : rawUrl).TrimEnd('/');
            if (string.Equals(cleanUrl, "launchpad", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(cleanUrl, "launchpad.html", StringComparison.OrdinalIgnoreCase) ||
                cleanUrl.EndsWith("/launchpad", StringComparison.OrdinalIgnoreCase) ||
                cleanUrl.EndsWith("/launchpad.html", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return false;
        }

        public static bool IsEligibleTarget(string type, string wsUrl, string title, string pageUrl)
        {
            if (type != "page" || string.IsNullOrEmpty(wsUrl)) return false;
            string url = (pageUrl ?? "").Trim();
            string ttl = (title ?? "").Trim();
            if (url.Length == 0) return false;
            if (url.StartsWith("devtools://", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("about:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("chrome:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("chrome-extension:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("edge:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("blob:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("plugin:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("agy-mcp-app:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("agy-browser-stream:", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("agy-favicon:", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            if (IsBareAuxiliaryTarget(ttl, url))
            {
                return false;
            }
            if (url.StartsWith("vscode-file://", StringComparison.OrdinalIgnoreCase) ||
                url.StartsWith("app://", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            if (url.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
            {
                return url.IndexOf("workbench", StringComparison.OrdinalIgnoreCase) >= 0 ||
                       url.IndexOf("antigravity", StringComparison.OrdinalIgnoreCase) >= 0 ||
                       ttl.IndexOf("antigravity", StringComparison.OrdinalIgnoreCase) >= 0;
            }
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return false;
            string scheme = (uri.Scheme ?? "").ToLowerInvariant();
            if (scheme != "http" && scheme != "https") return false;
            string host = (uri.Host ?? "").ToLowerInvariant();
            if (host != "127.0.0.1" && host != "localhost" && host != "::1" && host != "[::1]") return false;
            string absPath = (uri.AbsolutePath ?? "/").ToLowerInvariant();
            if (absPath == "/viewer" || absPath.StartsWith("/viewer/", StringComparison.Ordinal) ||
                absPath == "/sandbox" || absPath.StartsWith("/sandbox/", StringComparison.Ordinal) ||
                absPath == "/stream" || absPath.StartsWith("/stream/", StringComparison.Ordinal) ||
                absPath == "/api" || absPath.StartsWith("/api/", StringComparison.Ordinal))
            {
                return false;
            }
            if (ttl.IndexOf("antigravity", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            if (scheme == "https" && (ttl.Length == 0 || ttl.StartsWith("127.0.0.1", StringComparison.OrdinalIgnoreCase)))
            {
                return true;
            }
            return false;
        }

        public static async Task<List<CdpPageInfo>> ListPagesAsync(int port)
        {
            string url = string.Format("http://127.0.0.1:{0}/json/list", port);
            string json = await SharedHttp.GetStringAsync(url).ConfigureAwait(false);
            List<object> targets = MiniJson.ParseArray(json);
            List<CdpPageInfo> pages = new List<CdpPageInfo>();
            for (int i = 0; i < targets.Count; i++)
            {
                Dictionary<string, object> t = targets[i] as Dictionary<string, object>;
                if (t == null) continue;
                string type = GetStr(t, "type");
                string wsUrl = GetStr(t, "webSocketDebuggerUrl");
                string title = GetStr(t, "title") ?? "";
                string pageUrl = GetStr(t, "url") ?? "";
                if (IsEligibleTarget(type, wsUrl, title, pageUrl))
                {
                    CdpPageInfo info = new CdpPageInfo();
                    info.Id = GetStr(t, "id") ?? wsUrl;
                    info.Title = title;
                    info.Url = pageUrl;
                    info.WebSocketDebuggerUrl = wsUrl;
                    pages.Add(info);
                }
            }
            return pages;
        }

        public static string ShortTitle(CdpPageInfo page)
        {
            string t = !string.IsNullOrEmpty(page.Title) ? page.Title : (page.Url ?? "");
            return t.Length > 60 ? t.Substring(0, 57) + "..." : t;
        }

        private static string GetStr(Dictionary<string, object> d, string k)
        {
            object v;
            if (d.TryGetValue(k, out v) && v is string) return (string)v;
            return null;
        }
    }
}
