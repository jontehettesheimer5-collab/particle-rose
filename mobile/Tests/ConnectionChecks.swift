// Deterministic transport regression checks, not a simulated production agent.
import Foundation

final class TransportFixture: URLProtocol {
    static var modelRequests = 0
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        var status = 200
        var text = "{\"connected\":true}"
        if request.url!.path.hasSuffix("/models") {
            Self.modelRequests += 1
            if Self.modelRequests < 3 { status = 400; text = "{\"error\":\"fetch failed\"}" }
            else {
                text = #"{"models":[{"id":"free-fixture","providerID":"opencode","name":"Free fixture","enabled":true,"capabilities":{"tools":true},"cost":[{"input":0,"output":0,"cache":{"read":0,"write":0}}]},{"id":"paid-fixture","providerID":"opencode","name":"Paid fixture","enabled":true,"capabilities":{"tools":true},"cost":[{"input":1,"output":1,"cache":{"read":0,"write":0}}]}],"limitation":""}"#
            }
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type":"application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(text.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@main struct ConnectionChecks {
    @MainActor static func main() async throws {
        for invalid in ["http://example.com", "https://user:pass@example.com", "https://example.com?token=secret", "not a URL"] {
            do { _ = try API(address: invalid); fatalError("Accepted unsafe server URL") }
            catch { /* expected validation failure */ }
        }
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [TransportFixture.self]
        let api = try API(address: "https://fixture.invalid", configuration: config)
        api.token = "fixture-session"
        let req = try api.request("sessions", method: "POST")
        precondition(req.value(forHTTPHeaderField: "Origin") == "https://fixture.invalid")
        precondition(req.value(forHTTPHeaderField: "Cookie") == "cinder_auth=fixture-session")
        let workspace = Workspace(); workspace.api = api; workspace.connected = true; workspace.projectID = "workspace"
        await workspace.reloadModels()
        precondition(TransportFixture.modelRequests == 3, "Cold-start failures were not retried")
        precondition(workspace.error.isEmpty && workspace.connectionState == "Connected")
        precondition(workspace.models.count == 1 && workspace.modelID == "free-fixture", "Paid model entered free-only selector")
        precondition(!workspace.modelsLoading)
        print("PASS native cold-start retry, recovery, strict free-only filtering, URL validation and cookie/origin request contract")
    }
}
