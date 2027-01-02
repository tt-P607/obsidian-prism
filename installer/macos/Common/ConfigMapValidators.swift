import Foundation

enum ConfigMapValidators {
    private static func hasControlChars(_ s: String) -> Bool {
        return s.unicodeScalars.contains { $0.value < 0x20 || $0.value == 0x7F }
    }

    static func normalizeMascotConfigValue(_ raw: String?) -> String? {
        guard let s = raw else { return nil }
        if s == "dual" { return "crab" }
        if s == "off" || s == "crab" || s == "minis" || s == "quad" || s == "quad-minis" { return s }
        guard s.hasPrefix("r:"), s.count > 2 else { return nil }
        var body = String(s.dropFirst(2))
        let minis = body.hasSuffix("+m")
        if minis { body = String(body.dropLast(2)) }
        var counts = [0, 0, 0, 0]
        var seen = [false, false, false, false]
        var rawTotal = 0
        var total = 0
        if !body.isEmpty {
            for tok in body.split(separator: ",", omittingEmptySubsequences: false) {
                let chars = Array(tok.unicodeScalars)
                guard chars.count == 2 else { return nil }
                let idx: Int
                switch chars[0] {
                case "c": idx = 0
                case "k": idx = 1
                case "d": idx = 2
                case "w": idx = 3
                default: return nil
                }
                let digit = Int(chars[1].value) - 48
                guard digit >= 0 && digit <= 4 && !seen[idx] else { return nil }
                seen[idx] = true
                rawTotal += digit
                let clamped = digit > 0 ? 1 : 0
                counts[idx] = clamped
                total += clamped
            }
        }
        if rawTotal > 6 || total > 4 { return nil }
        if total == 0 && !minis { return "off" }
        if counts[0] == 1 && counts[1] == 1 && counts[2] == 0 && counts[3] == 0 { return minis ? "minis" : "crab" }
        if counts[0] == 1 && counts[1] == 1 && counts[2] == 1 && counts[3] == 1 { return minis ? "quad-minis" : "quad" }
        let names = ["c", "k", "d", "w"]
        var parts: [String] = []
        for i in 0..<4 where counts[i] > 0 { parts.append("\(names[i])\(counts[i])") }
        return "r:" + parts.joined(separator: ",") + (minis ? "+m" : "")
    }

    static func validateEffortMemoryMap(_ raw: JsonValue) -> [String: JsonValue]? {
        guard case .object(let dict) = raw, dict.count <= 32 else { return nil }
        let allowed: Set<String> = ["low", "medium", "high", "xhigh", "ultra", "max"]
        var out: [String: JsonValue] = [:]
        for (k, v) in dict {
            if k == "__proto__" || k == "constructor" || k == "prototype" { return nil }
            guard !k.isEmpty, k.utf16.count <= 120, !hasControlChars(k) else { return nil }
            guard let lv = v.stringValue, allowed.contains(lv) else { return nil }
            out[k] = .string(lv)
        }
        return out
    }

    static func validateThemePrefs(_ raw: JsonValue) -> [String: JsonValue]? {
        guard case .object(let dict) = raw, dict.count <= 16 else { return nil }
        var out: [String: JsonValue] = [:]
        for (tid, bVal) in dict {
            if tid == "__proto__" || tid == "constructor" || tid == "prototype" || !CdpHelper.isValidThemeId(tid) { return nil }
            guard case .object(let bucket) = bVal, bucket.count <= 32 else { return nil }
            var clean: [String: JsonValue] = [:]
            for (k, v) in bucket {
                if k == "__proto__" || k == "constructor" || k == "prototype" { return nil }
                guard !k.isEmpty, k.utf16.count <= 64, !hasControlChars(k) else { return nil }
                switch v {
                case .bool, .int:
                    clean[k] = v
                case .double(let d):
                    guard d.isFinite else { return nil }
                    clean[k] = v
                case .string(let s):
                    guard s.utf16.count <= 120, !s.unicodeScalars.contains("\0") else { return nil }
                    clean[k] = v
                default:
                    return nil
                }
            }
            if MiniJson.stringify(.object(clean)).utf8.count > 4096 { return nil }
            out[tid] = .object(clean)
        }
        return out
    }
}
