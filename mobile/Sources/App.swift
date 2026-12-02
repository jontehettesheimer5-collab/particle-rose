import SwiftUI
import UniformTypeIdentifiers
import PhotosUI

@main struct Code32e4App: App {
    @StateObject private var workspace = Workspace()
    var body: some Scene { WindowGroup { RootView().environmentObject(workspace).tint(Color.accent32) } }
}
extension Color {
    static let accent32 = Color(red: 0.85, green: 0.47, blue: 0.34)
    static let warmBackground = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.098, green: 0.098, blue: 0.09, alpha: 1) : UIColor(red: 0.97, green: 0.96, blue: 0.93, alpha: 1) })
}

struct RootView: View {
    @EnvironmentObject var w: Workspace
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "system"
    @State private var password = ""
    @State private var search = ""
    @State private var settings = false
    @State private var compactColumn: NavigationSplitViewColumn = .detail
    var body: some View {
        Group {
            if w.connected {
                NavigationSplitView(preferredCompactColumn: $compactColumn) {
                    List {
                        Button { w.newChat(); compactColumn = .detail } label: { Label("New coding session", systemImage: "square.and.pencil") }
                        Section("Sessions") {
                            ForEach(w.sessions.filter { search.isEmpty || $0["title"].string.localizedCaseInsensitiveContains(search) }) { item in
                                Button { compactColumn = .detail; Task { await w.open(item) } } label: {
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(item["title"].string).lineLimit(1).foregroundStyle(.primary)
                                        Text(item["mode"].string.capitalized).font(.caption).foregroundStyle(.secondary)
                                    }.padding(.vertical, 4)
                                }
                            }
                        }
                        Section {
                            Label(w.streamOnline ? "Live connection" : "Connected to your server", systemImage: "network")
                                .font(.caption).foregroundStyle(.secondary)
                            Button { settings = true } label: { Label("Settings", systemImage: "slider.horizontal.3") }
                        }
                    }
                    .navigationTitle("32e4 code")
                    .searchable(text: $search, prompt: "Search sessions")
                    .refreshable { do { try await w.reloadSessions() } catch { w.error = error.localizedDescription } }
                } detail: { ChatView() }
                .sheet(isPresented: $settings) {
                    NavigationStack {
                        Form {
                            Section("Your server") { Text(w.address).font(.footnote).textSelection(.enabled); Text("Each owner hosts their own 32e4-code server. The app does not supply hosting or unlimited AI usage.").font(.caption).foregroundStyle(.secondary) }
                            Section("Appearance") { Picker("Theme", selection: $appearance) { Text("System").tag("system"); Text("Dark").tag("dark"); Text("Light").tag("light") } }
                            Section("Models") { Button("Refresh free models") { Task { await w.reloadModels() } }; Text("Only models verified free by your server are available. No paid fallback.").font(.caption) }
                            Button("Disconnect", role: .destructive) { Task { await w.disconnect(); settings = false } }
                        }.navigationTitle("Settings").toolbar { Button("Done") { settings = false } }
                    }
                }
            } else {
                NavigationStack {
                    VStack(alignment: .leading, spacing: 22) {
                        Image(systemName: "terminal").font(.system(size: 36)).foregroundStyle(Color.accent32)
                        Text("32e4 code").font(.largeTitle.bold())
                        Text("Your server. Your workspace.").font(.title2).foregroundStyle(.secondary)
                        Text("Connect to your self-hosted 32e4-code server with its HTTPS URL and workspace password.").foregroundStyle(.secondary)
                        TextField("https://your-server.example", text: $w.address)
                            .keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .padding().background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                        SecureField("Workspace password", text: $password).textContentType(.password)
                            .padding().background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                        Button { Task { await w.connect(password: password); if w.connected { password = "" } } } label: {
                            HStack { Spacer(); if w.loading { ProgressView() }; Text("Connect to server"); Spacer() }.padding(9)
                        }.buttonStyle(.borderedProminent).disabled(w.loading || password.isEmpty || w.address.isEmpty)
                        Text("Credentials stay in your device Keychain. Code runs on your server, not on this iPhone or iPad.").font(.caption).foregroundStyle(.secondary)
                    }.padding(28).frame(maxWidth: 480).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.warmBackground)
                }
            }
        }
        .preferredColorScheme(appearance == "dark" ? .dark : appearance == "light" ? .light : nil)
        .alert("32e4 code", isPresented: Binding(get: { !w.error.isEmpty }, set: { if !$0 { w.error = "" } })) { Button("OK") { w.error = "" } } message: { Text(w.error) }
        .task { if !w.address.isEmpty { await w.connect() } }
        .onChange(of: phase) { _, value in
            if value == .active { w.resumeStream(); Task { await w.refresh(); await w.reloadModels() } }
            else { w.pauseStream() }
        }
    }
}

struct ChatView: View {
    @EnvironmentObject var w: Workspace
    @State private var importer = false
    @State private var photo: PhotosPickerItem?
    @State private var inspector = false
    @FocusState private var promptFocused: Bool
    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { scroll in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 24) {
                        if w.messages.isEmpty {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("What shall we build?").font(.largeTitle.weight(.semibold))
                                Text("Start a coding session on your own server.").foregroundStyle(.secondary)
                            }.padding(.vertical, 64)
                        }
                        ForEach(w.messages) { message in MessageView(message: message) }
                        ForEach(w.permissions) { permission in
                            VStack(alignment: .leading, spacing: 12) {
                                Label("Approval required", systemImage: "hand.raised").font(.headline)
                                Text(permission["action"].string).font(.system(.body, design: .monospaced))
                                Text(permission["resources"].array.map(\.string).joined(separator: "\n")).font(.caption).textSelection(.enabled)
                                if !permission["message"].string.isEmpty { Text(permission["message"].string) }
                                HStack {
                                    Button("Reject", role: .destructive) { Task { await w.action("permission", body: ["id": permission.id, "decision": "reject"]) } }
                                    Spacer()
                                    Button("Allow once") { Task { await w.action("permission", body: ["id": permission.id, "decision": "once"]) } }.buttonStyle(.bordered).disabled(w.mode == "plan")
                                }
                            }.padding().background(Color.accent32.opacity(0.1), in: RoundedRectangle(cornerRadius: 16))
                        }
                        if w.busy { HStack { ProgressView(); Text(w.activity.isEmpty ? "Working on your server…" : w.activity).font(.caption).foregroundStyle(.secondary) } }
                        Color.clear.frame(height: 1).id("bottom")
                    }.padding(20).frame(maxWidth: 850).frame(maxWidth: .infinity)
                }.scrollDismissesKeyboard(.interactively)
                .onChange(of: w.messages.count) { _, _ in withAnimation { scroll.scrollTo("bottom", anchor: .bottom) } }
            }
            composer
        }
        .background(Color.warmBackground)
        .navigationTitle(w.selected?["title"].string ?? "32e4 code").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItemGroup(placement: .topBarTrailing) {
            Button { inspector = true } label: { Image(systemName: "folder") }.disabled(w.selected == nil).accessibilityLabel("Files, changes and terminal")
            Button { w.newChat() } label: { Image(systemName: "square.and.pencil") }.accessibilityLabel("New session")
        } }
        .sheet(isPresented: $inspector) { NavigationStack { InspectorView().toolbar { Button("Done") { inspector = false } } } }
        .fileImporter(isPresented: $importer, allowedContentTypes: [.item], allowsMultipleSelection: false) { result in
            Task {
                do {
                    guard let url = try result.get().first else { return }
                    let access = url.startAccessingSecurityScopedResource(); defer { if access { url.stopAccessingSecurityScopedResource() } }
                    let values = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
                    guard values.isRegularFile == true, (values.fileSize ?? Int.max) <= 2 * 1024 * 1024 else { throw ClientError.message("Choose a file up to 2 MB.") }
                    await w.upload(data: try Data(contentsOf: url), name: url.lastPathComponent)
                } catch { w.error = error.localizedDescription }
            }
        }
        .onChange(of: photo) { _, item in
            Task {
                do {
                    guard let data = try await item?.loadTransferable(type: Data.self) else { return }
                    let ext = item?.supportedContentTypes.first?.preferredFilenameExtension ?? "jpg"
                    await w.upload(data: data, name: "photo." + ext); photo = nil
                } catch { w.error = error.localizedDescription }
            }
        }
    }
    private var composer: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !w.limitation.isEmpty { Text(w.limitation).font(.caption).foregroundStyle(.secondary) }
            if !w.attachments.isEmpty {
                ScrollView(.horizontal) { HStack { ForEach(w.attachments, id: \.pretty) { file in
                    HStack { Image(systemName: "paperclip"); Text(file["name"].string); Button { w.attachments.removeAll { $0["path"].string == file["path"].string } } label: { Image(systemName: "xmark.circle.fill") } }.font(.caption).padding(8).background(.quaternary, in: Capsule())
                } } }
            }
            TextField("Message 32e4 code", text: $w.draft, axis: .vertical).lineLimit(1...7).focused($promptFocused).padding(.horizontal, 4)
            HStack(spacing: 12) {
                Menu {
                    Button("Upload file", systemImage: "doc.badge.plus") { importer = true }
                    PhotosPicker(selection: $photo, matching: .images) { Label("Photo library", systemImage: "photo") }
                } label: { Image(systemName: "plus").font(.title3) }.disabled(w.mode != "build" || w.submitting).accessibilityLabel("Attach file or picture")
                Menu {
                    ForEach(w.models) { model in Button(model["name"].string + " · Free") { w.modelID = model.id } }
                    Divider(); Button("Refresh models") { Task { await w.reloadModels() } }
                } label: { Text((w.models.first { $0.id == w.modelID }?["name"].string ?? "No free model")).font(.caption).lineLimit(1) }
                Menu {
                    Button("Plan — read only") { Task { w.error = ""; await w.changeMode("plan") } }
                    Button("Build — approve changes") { Task { w.error = ""; await w.changeMode("build") } }
                    if w.selected == nil {
                        Divider()
                        ForEach(w.projects) { project in Button(project["name"].string) { w.projectID = project.id; Task { await w.reloadModels() } } }
                    }
                } label: { Text(w.mode.capitalized).font(.caption) }
                Spacer(minLength: 0)
                if w.busy {
                    Button { Task { await w.action("stop") } } label: { Image(systemName: "stop.fill").padding(9) }.accessibilityLabel("Stop generation")
                } else {
                    Button { promptFocused = false; Task { await w.send() } } label: { Image(systemName: "arrow.up").font(.headline).padding(10).background(Color.accent32, in: Circle()).foregroundStyle(.white) }
                        .disabled(w.submitting || w.modelID.isEmpty || w.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty).accessibilityLabel("Send message")
                }
            }
        }.padding(15).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(.quaternary)).padding(.horizontal, 12).padding(.bottom, 8)
    }
}

struct MessageView: View {
    let message: JSON
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(message["type"].string == "user" ? "You" : "32e4 code").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            if !message["text"].string.isEmpty { MarkdownView(text: message["text"].string) }
            ForEach(Array(message["content"].array.enumerated()), id: \.offset) { _, part in
                if part["type"].string == "text" { MarkdownView(text: part["text"].string) }
                else {
                    DisclosureGroup(part["name"].string.isEmpty ? part["type"].string : part["name"].string) {
                        Text(part.pretty).font(.system(.caption, design: .monospaced)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                    }.font(.callout).padding(12).background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
                }
            }
            if !message["command"].string.isEmpty { Text("$ " + message["command"].string).font(.system(.body, design: .monospaced)).textSelection(.enabled) }
            if !message["output"]["output"].string.isEmpty { Text(message["output"]["output"].string).font(.system(.caption, design: .monospaced)).textSelection(.enabled) }
            if !message["error"].pretty.isEmpty && message["error"].pretty != "null" { Text(message["error"].pretty).foregroundStyle(.red).font(.caption) }
        }.padding(message["type"].string == "user" ? 16 : 0).frame(maxWidth: .infinity, alignment: .leading)
            .background(message["type"].string == "user" ? Color.primary.opacity(0.045) : .clear, in: RoundedRectangle(cornerRadius: 16))
    }
}
struct MarkdownView: View {
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(text.components(separatedBy: "```").enumerated()), id: \.offset) { index, chunk in
                if index % 2 == 1 {
                    ScrollView(.horizontal) { Text(chunk).font(.system(.callout, design: .monospaced)).textSelection(.enabled).padding(12) }.background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
                } else { Text(.init(chunk)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
            }
        }
    }
}

struct InspectorView: View {
    @EnvironmentObject var w: Workspace
    @State private var tab = "Files"
    @State private var path = ""
    @State private var entries: [JSON] = []
    @State private var content = ""
    @State private var editing: String?
    @State private var command = ""
    @State private var confirmCommand = false
    var body: some View {
        VStack {
            Picker("Workspace", selection: $tab) { Text("Files").tag("Files"); Text("Changes").tag("Changes"); Text("Terminal").tag("Terminal") }.pickerStyle(.segmented).padding()
            if tab == "Files" {
                if let editing {
                    Text(editing).font(.caption).textSelection(.enabled)
                    TextEditor(text: $content).font(.system(.body, design: .monospaced))
                    HStack { Button("Back") { self.editing = nil }; Spacer(); Button("Save file") { Task { await save(editing) } }.disabled(w.mode != "build") }.padding()
                } else {
                    List {
                        if !path.isEmpty { Button("↑ Parent folder") { path = path.split(separator: "/").dropLast().joined(separator: "/"); Task { await load() } } }
                        ForEach(entries, id: \.pretty) { entry in Button { Task {
                            let next = entry["path"].string
                            if entry["type"].string == "directory" { path = next; await load() }
                            else { await read(next) }
                        } } label: { Label(entry["path"].string.split(separator: "/").last.map(String.init) ?? entry["path"].string, systemImage: entry["type"].string == "directory" ? "folder" : "doc") } }
                    }
                }
            } else if tab == "Changes" {
                ScrollView([.horizontal, .vertical]) { Text(content).font(.system(.caption, design: .monospaced)).textSelection(.enabled).padding() }
            } else {
                List {
                    Text("Commands run on your server and require your approval. Build mode only.").font(.caption).foregroundStyle(.secondary)
                    TextField("Command", text: $command, axis: .vertical).font(.system(.body, design: .monospaced)).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Review and run") { confirmCommand = true }.disabled(w.mode != "build" || w.busy || command.isEmpty)
                    ForEach(w.messages.filter { !$0["command"].string.isEmpty }) { item in MessageView(message: item) }
                }
            }
        }.navigationTitle("Workspace").navigationBarTitleDisplayMode(.inline)
        .task(id: tab) { await load() }
        .confirmationDialog("Run on your server?", isPresented: $confirmCommand, titleVisibility: .visible) {
            Button("Run command") { let value = command; command = ""; Task { await w.action("command", body: ["command": value]) } }
        } message: { Text(command) }
    }
    func load() async {
        guard let api = w.api else { return }
        do {
            if tab == "Files" { entries = try await api.call(w.sessionPath + "/files?list=1&path=" + query(path))["data"].array }
            if tab == "Changes" { content = try await api.call(w.sessionPath + "/changes").pretty }
        } catch { w.error = error.localizedDescription }
    }
    func read(_ path: String) async {
        guard let api = w.api else { return }
        do { let bytes = try await api.raw(w.sessionPath + "/files?path=" + query(path)); guard let text = String(data: bytes, encoding: .utf8) else { throw ClientError.message("This file is binary. Use a text source file.") }; content = text; editing = path }
        catch { w.error = error.localizedDescription }
    }
    func save(_ path: String) async {
        guard let api = w.api else { return }
        do { _ = try await api.raw(w.sessionPath + "/files?path=" + query(path), method: "PUT", data: Data(content.utf8), type: "text/plain"); editing = nil; await load() }
        catch { w.error = error.localizedDescription }
    }
}
