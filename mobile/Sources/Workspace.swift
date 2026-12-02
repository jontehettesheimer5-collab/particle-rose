import Foundation
import Combine

@MainActor final class Workspace: ObservableObject {
    @Published var connected = false
    @Published var loading = false
    @Published var error = ""
    @Published var address = UserDefaults.standard.string(forKey: "serverURL") ?? ""
    @Published var projects: [JSON] = []
    @Published var sessions: [JSON] = []
    @Published var models: [JSON] = []
    @Published var projectID = ""
    @Published var modelID = ""
    @Published var mode = "build"
    @Published var selected: JSON?
    @Published var messages: [JSON] = []
    @Published var permissions: [JSON] = []
    @Published var attachments: [JSON] = []
    @Published var draft = ""
    @Published var busy = false
    @Published var submitting = false
    @Published var streamOnline = false
    @Published var limitation = ""
    @Published var connectionState = "Connecting"
    @Published var modelsLoading = false
    @Published var liveText = ""
    @Published var activity = ""
    var api: API?
    private var streamTask: Task<Void, Never>?
    private var refreshTask: Task<Void, Never>?
    private var generation = UUID()
    private var connectionGeneration = UUID()
    private var modelRefreshTask: Task<Void, Never>?
    init() {
        #if targetEnvironment(simulator)
        // Layout-only CI capture. No agent response or progress is fabricated.
        // This path is absent from the physical-device IPA.
        if ProcessInfo.processInfo.environment["CI_LAYOUT_PREVIEW"] == "1" {
            connected = true; address = ""; connectionState = "Layout preview"
        }
        #endif
    }
    var sessionPath: String { "sessions/" + query(selected?.id ?? "") }

    func connect(password: String? = nil) async {
        guard !loading else { return }; loading = true; error = ""
        defer { loading = false }
        do {
            let client = try API(address: address)
            if let password { try await client.login(password) }
            else { _ = try await client.call("auth") }
            let p = try await client.call("projects")
            guard !p["projects"].array.isEmpty else { throw ClientError.message("This server has no configured OpenCode project.") }
            api = client; address = client.base.absoluteString
            UserDefaults.standard.set(address, forKey: "serverURL")
            projects = p["projects"].array; projectID = projects[0].id
            connected = true; try await reloadSessions(); await reloadModels()
            modelRefreshTask?.cancel()
            modelRefreshTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(60))
                    guard !Task.isCancelled, self?.connected == true else { return }
                    await self?.reloadModels()
                }
            }
        } catch { self.error = error.localizedDescription }
    }
    func reloadSessions() async throws {
        guard let api else { return }; sessions = try await api.call("sessions")["sessions"].array
    }
    func reloadModels() async {
        guard let api, !projectID.isEmpty, !modelsLoading else { return }
        let project = projectID, current = connectionGeneration
        modelsLoading = true; connectionState = "Connecting"
        defer { modelsLoading = false }
        for attempt in 0..<4 {
          do {
            let r = try await api.call("models?project=" + query(project))
            _ = try await api.call("connection?project=" + query(project))
            guard current == connectionGeneration, projectID == project else { return }
            models = r["models"].array.filter { m in
                m["providerID"].string == "opencode" && m["enabled"].bool && m["capabilities"]["tools"].bool && !m["cost"].array.isEmpty && m["cost"].array.allSatisfy { c in
                    c["input"].number == 0 && c["output"].number == 0 && c["cache"]["read"].number == 0 && c["cache"]["write"].number == 0
                }
            }
            limitation = r["limitation"].string
            connectionState = "Connected"; error = ""
            if !models.contains(where: { $0.id == modelID }) {
                modelID = models.first(where: { $0["name"].string.lowercased().contains("deepseek") })?.id ?? models.first?.id ?? ""
            }
            return
          } catch {
            guard current == connectionGeneration, projectID == project else { return }
            if attempt < 3, API.isTransient(error) {
                connectionState = "Waking server…"
                try? await Task.sleep(for: .seconds(Double(2 * (attempt + 1))))
                if Task.isCancelled { return }
            } else {
                models = []; modelID = ""; connectionState = "Disconnected"
                self.error = API.friendly(error); return
            }
          }
        }
    }
    func newChat() {
        generation = UUID(); streamTask?.cancel(); refreshTask?.cancel()
        selected = nil; messages = []; permissions = []; attachments = []; liveText = ""; busy = false; streamOnline = false; activity = ""
    }
    func open(_ item: JSON) async {
        newChat(); selected = item; projectID = item["project_id"].string; mode = item["mode"].string
        await reloadModels(); await refresh(); resumeStream()
    }
    func ensureSession() async throws {
        if selected != nil { return }
        guard let api, !modelID.isEmpty else { throw ClientError.message("Select an available free model first.") }
        let title = String((draft.isEmpty ? "New coding session" : draft).prefix(100))
        let r = try await api.call("sessions", method: "POST", body: ["project": projectID, "title": title, "model": modelID, "mode": mode])
        selected = r["session"]; try await reloadSessions(); resumeStream()
    }
    func refresh() async {
        guard let api, let id = selected?.id else { return }
        do {
            let r = try await api.call("sessions/" + query(id))
            guard selected?.id == id else { return }
            messages = r["messages"].array; permissions = r["permissions"].array
            let time = r["info"]["time"]
            busy = time["busy"].number > 0 && time["busy"].number > time["idle"].number
            if !busy { liveText = ""; activity = "" }
        } catch { if selected?.id == id { self.error = error.localizedDescription } }
    }
    func resumeStream() {
        streamTask?.cancel(); guard let api, let id = selected?.id else { return }
        let current = generation
        streamTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, self.selected?.id == id, self.generation == current else { return }
                do {
                    self.streamOnline = true
                    try await api.events(query(id)) { [weak self] event in
                        guard let self, self.selected?.id == id, self.generation == current else { return }
                        let type = event["type"].string
                        if type == "session.text.delta" {
                            self.busy = true
                            self.liveText += event["data"]["delta"].string
                        } else if type == "session.execution.started" { self.busy = true }
                        if type.hasPrefix("session.tool.") { self.activity = event["data"]["name"].string }
                        if type.contains("failed") { self.error = event["data"]["error"].pretty }
                        self.scheduleRefresh()
                    }
                } catch { if !Task.isCancelled { self.streamOnline = false } }
                guard !Task.isCancelled else { return }
                await self.refresh()
                try? await Task.sleep(for: .seconds(2))
            }
        }
    }
    private func scheduleRefresh() {
        guard refreshTask == nil else { return }
        refreshTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            await self?.refresh(); self?.refreshTask = nil
        }
    }
    func pauseStream() { streamTask?.cancel(); refreshTask?.cancel(); refreshTask = nil; streamOnline = false }
    func send() async {
        guard !submitting, !busy, !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        submitting = true; error = ""; defer { submitting = false }
        do {
            try await ensureSession(); guard let api else { return }
            _ = try await api.call(sessionPath + "/prompt", method: "POST", body: ["text": draft, "model": modelID, "attachments": attachments.map { $0["path"].string }])
            draft = ""; attachments = []; busy = true; await refresh()
        } catch { self.error = error.localizedDescription }
    }
    func action(_ action: String, body: [String: Any] = [:]) async {
        guard let api, selected != nil else { return }
        do { _ = try await api.call(sessionPath + "/" + action, method: "POST", body: body); await refresh() }
        catch { self.error = error.localizedDescription }
    }
    func changeMode(_ value: String) async {
        if selected != nil {
            await action("mode", body: ["mode": value])
            if !error.isEmpty { return }
        }
        mode = value
    }
    func upload(data: Data, name: String) async {
        guard mode == "build", !submitting, attachments.count < 8 else { error = "Use Build mode and attach at most eight files."; return }
        submitting = true; defer { submitting = false }
        do { try await ensureSession(); guard let api, let id = selected?.id else { return }; attachments.append(try await api.upload(data, name: name, sessionID: query(id))) }
        catch { self.error = error.localizedDescription }
    }
    func disconnect() async {
        connectionGeneration = UUID(); modelRefreshTask?.cancel()
        let old = api; newChat(); connected = false; api = nil; projects = []; models = []; sessions = []
        if let old { _ = try? await old.call("auth", method: "DELETE"); Vault.delete(old.base.absoluteString) }
    }
}
