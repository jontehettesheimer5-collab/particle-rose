import Foundation
import Security

enum ClientError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let value) = self { return value }; return nil }
}

struct JSON: Codable, Identifiable {
    let value: Value
    indirect enum Value { case object([String: JSON]), array([JSON]), string(String), number(Double), bool(Bool), null }
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { value = .null }
        else if let x = try? c.decode([String: JSON].self) { value = .object(x) }
        else if let x = try? c.decode([JSON].self) { value = .array(x) }
        else if let x = try? c.decode(String.self) { value = .string(x) }
        else if let x = try? c.decode(Bool.self) { value = .bool(x) }
        else { value = .number(try c.decode(Double.self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch value {
        case .object(let x): try c.encode(x)
        case .array(let x): try c.encode(x)
        case .string(let x): try c.encode(x)
        case .number(let x): try c.encode(x)
        case .bool(let x): try c.encode(x)
        case .null: try c.encodeNil()
        }
    }
    static var empty: JSON { try! JSONDecoder().decode(JSON.self, from: Data("null".utf8)) }
    subscript(_ key: String) -> JSON { if case .object(let x) = value { return x[key] ?? .empty }; return .empty }
    var array: [JSON] { if case .array(let x) = value { return x }; return [] }
    var string: String { if case .string(let x) = value { return x }; return "" }
    var number: Double { if case .number(let x) = value { return x }; return 0 }
    var bool: Bool { if case .bool(let x) = value { return x }; return false }
    var id: String { self["id"].string }
    var pretty: String { guard let data = try? JSONEncoder.pretty.encode(self) else { return "" }; return String(decoding: data, as: UTF8.self) }
}
extension JSONEncoder { static var pretty: JSONEncoder { let e = JSONEncoder(); e.outputFormatting = [.prettyPrinted, .sortedKeys]; return e } }

enum Vault {
    static func query(_ host: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "xyz.code32e4.session", kSecAttrAccount as String: host]
    }
    static func read(_ host: String) -> String? {
        var q = query(host); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?; guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess, let d = result as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func save(_ token: String, host: String) throws {
        delete(host); var q = query(host); q[kSecValueData as String] = Data(token.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { throw ClientError.message("Could not securely save the session.") }
    }
    static func delete(_ host: String) { SecItemDelete(query(host) as CFDictionary) }
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

final class API {
    static func isTransient(_ error: Error) -> Bool {
        if error is URLError { return true }
        let text = error.localizedDescription.lowercased()
        return ["fetch failed", "502", "503", "504", "loading", "starting", "timed out", "worker"].contains { text.contains($0) }
    }
    static func friendly(_ error: Error) -> String {
        if isTransient(error) { return "Your server is waking up or OpenCode is not ready yet. Tap Retry. If this continues, check the OpenCode worker in your server's deployment logs." }
        return error.localizedDescription
    }
    let base: URL
    private let session: URLSession
    var token: String?
    var origin: String {
        var c = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        c.path = ""; c.query = nil; c.fragment = nil
        return c.string!
    }
    init(address: String, configuration: URLSessionConfiguration? = nil) throws {
        guard var c = URLComponents(string: address.trimmingCharacters(in: .whitespacesAndNewlines)), c.scheme == "https", let host = c.host, !host.isEmpty, c.user == nil, c.password == nil, c.query == nil, c.fragment == nil else {
            throw ClientError.message("Enter your own server's HTTPS URL, without a username, query or fragment.")
        }
        c.path = c.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if !c.path.isEmpty { c.path = "/" + c.path }
        guard let url = c.url else { throw ClientError.message("Invalid server URL.") }
        base = url; token = Vault.read(url.absoluteString)
        let config = configuration ?? URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false; config.urlCache = nil
        config.timeoutIntervalForRequest = 60; config.timeoutIntervalForResource = 3600
        session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }
    func request(_ path: String, method: String = "GET", body: Data? = nil, type: String = "application/json") throws -> URLRequest {
        guard let url = URL(string: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/api/" + path) else { throw ClientError.message("Invalid API path.") }
        var r = URLRequest(url: url); r.httpMethod = method; r.httpBody = body
        r.setValue(origin, forHTTPHeaderField: "Origin"); r.setValue(type, forHTTPHeaderField: "Content-Type")
        if let token { r.setValue("cinder_auth=" + token, forHTTPHeaderField: "Cookie") }
        return r
    }
    func validate(_ response: URLResponse, data: Data) throws {
        guard let h = response as? HTTPURLResponse else { throw ClientError.message("Invalid server response.") }
        guard (200..<300).contains(h.statusCode) else {
            if h.statusCode == 401 { throw ClientError.message("Session expired or incorrect password. Reconnect in Settings.") }
            let error = (try? JSONDecoder().decode(JSON.self, from: data))?["error"].string ?? ""
            throw ClientError.message(error.isEmpty ? "Server returned HTTP \(h.statusCode). Check the URL and server configuration." : error)
        }
    }
    func raw(_ path: String, method: String = "GET", data: Data? = nil, type: String = "application/json") async throws -> Data {
        let (bytes, response) = try await session.data(for: request(path, method: method, body: data, type: type))
        try validate(response, data: bytes); return bytes
    }
    func call(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> JSON {
        let data = try body.map { try JSONSerialization.data(withJSONObject: $0) }
        return try JSONDecoder().decode(JSON.self, from: await raw(path, method: method, data: data))
    }
    func login(_ password: String) async throws {
        token = nil
        let r = try request("auth", method: "POST", body: JSONSerialization.data(withJSONObject: ["password": password]))
        let (data, response) = try await session.data(for: r); try validate(response, data: data)
        guard let h = response as? HTTPURLResponse, let header = h.value(forHTTPHeaderField: "Set-Cookie"), let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: base).first(where: { $0.name == "cinder_auth" }) else { throw ClientError.message("Server did not return a login session.") }
        try Vault.save(cookie.value, host: base.absoluteString); token = cookie.value
    }
    func upload(_ data: Data, name: String, sessionID: String) async throws -> JSON {
        guard data.count <= 2 * 1024 * 1024 else { throw ClientError.message("Files must be 2 MB or smaller.") }
        let boundary = UUID().uuidString
        let safeName = name.map { $0.isASCII && ($0.isLetter || $0.isNumber || ".-_".contains($0)) ? $0 : "_" }
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(String(safeName))\"\r\nContent-Type: application/octet-stream\r\n\r\n".utf8)
        body.append(data); body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return try JSONDecoder().decode(JSON.self, from: await raw("sessions/\(sessionID)/upload", method: "POST", data: body, type: "multipart/form-data; boundary=\(boundary)"))
    }
    func events(_ id: String, receive: @escaping @MainActor (JSON) -> Void) async throws {
        var r = try request("sessions/\(id)/events"); r.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        let (bytes, response) = try await session.bytes(for: r); try validate(response, data: Data())
        var data = ""
        for try await line in bytes.lines {
            try Task.checkCancellation()
            if line.isEmpty {
                if let event = try? JSONDecoder().decode(JSON.self, from: Data(data.utf8)) { await receive(event) }
                data = ""
            } else if line.hasPrefix("data:") {
                data += String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces) + "\n"
                if data.utf8.count > 2_000_000 { throw ClientError.message("Streaming event too large.") }
            }
        }
    }
}

func query(_ value: String) -> String { value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }
