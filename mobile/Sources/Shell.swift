import SwiftUI

extension Color {
    static let sidebar32 = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.13, green: 0.13, blue: 0.122, alpha: 1) : UIColor(red: 0.93, green: 0.92, blue: 0.89, alpha: 1) })
    static let input32 = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.16, green: 0.16, blue: 0.15, alpha: 1) : .white })
    static let ink32 = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.91, green: 0.894, blue: 0.863, alpha: 1) : UIColor(red: 0.19, green: 0.18, blue: 0.16, alpha: 1) })
}

struct BrandMark: View {
    var size: CGFloat = 32
    var body: some View { Image("BrandMark").resizable().scaledToFit().frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.22)) }
}

struct ShellView: View {
    @EnvironmentObject var w: Workspace
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "dark"
    @State private var password = ""
    @State private var search = ""
    @State private var settings = false
    @State private var collapsed = false
    @State private var mobileSidebar = false
    private var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.2" }
    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 760
            Group {
                if w.connected {
                    ZStack(alignment: .leading) {
                        HStack(spacing: 0) {
                            if wide && !collapsed { sidebar(wide: wide).frame(width: 260); Divider().opacity(0.35) }
                            ChatView(onToggleSidebar: { withAnimation(.easeInOut(duration: 0.22)) { if wide { collapsed.toggle() } else { mobileSidebar.toggle() } } })
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                        if !wide && mobileSidebar {
                            Color.black.opacity(0.4).ignoresSafeArea().onTapGesture { withAnimation { mobileSidebar = false } }
                            sidebar(wide: false).frame(width: min(300, geo.size.width - 44)).transition(.move(edge: .leading))
                        }
                    }
                } else { login }
            }
            .background(Color.warmBackground).foregroundStyle(Color.ink32)
        }
        .preferredColorScheme(appearance == "system" ? nil : appearance == "light" ? .light : .dark)
        .sheet(isPresented: $settings) { settingsView }
        .task { if !w.address.isEmpty { await w.connect() } }
        .onChange(of: phase) { _, value in
            if value == .active { w.resumeStream(); Task { await w.refresh(); await w.reloadModels() } }
            else { w.pauseStream() }
        }
    }
    private func sidebar(wide: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                BrandMark(size: 30)
                Text("32e4 code").font(.custom("Georgia", size: 23))
                Spacer()
                Button { withAnimation { if wide { collapsed = true } else { mobileSidebar = false } } } label: { Image(systemName: "sidebar.left").foregroundStyle(.secondary) }.accessibilityLabel("Close sidebar")
            }.padding(.horizontal, 18).padding(.top, 18).padding(.bottom, 25)
            sideButton("New chat", icon: "square.and.pencil") { w.newChat(); mobileSidebar = false }
            HStack(spacing: 9) { Image(systemName: "magnifyingglass"); TextField("Search chats", text: $search).textInputAutocapitalization(.never).autocorrectionDisabled() }
                .font(.system(size: 14)).foregroundStyle(.secondary).padding(.horizontal, 14).padding(.vertical, 11).background(Color.primary.opacity(0.035), in: RoundedRectangle(cornerRadius: 9)).padding(.horizontal, 12).padding(.top, 8)
            Text("Recents").font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary).padding(.horizontal, 25).padding(.top, 30).padding(.bottom, 10)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 3) {
                    ForEach(w.sessions.filter { search.isEmpty || $0["title"].string.localizedCaseInsensitiveContains(search) }) { item in
                        Button { mobileSidebar = false; Task { await w.open(item) } } label: {
                            Text(item["title"].string).font(.system(size: 14)).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 13).padding(.vertical, 11)
                                .background(w.selected?.id == item.id ? Color.primary.opacity(0.075) : .clear, in: RoundedRectangle(cornerRadius: 9))
                        }.buttonStyle(.plain)
                    }
                    if w.sessions.isEmpty { Text("Your conversations appear here.").font(.system(size: 13)).foregroundStyle(.tertiary).padding(.horizontal, 13).padding(.top, 3) }
                }.padding(.horizontal, 12)
            }
            Spacer(minLength: 10)
            HStack(spacing: 7) { Circle().fill(w.connectionState == "Connected" ? Color.green.opacity(0.7) : .orange).frame(width: 6, height: 6); Text(w.connectionState).font(.system(size: 11)); Spacer(); Text(version).font(.system(size: 11, design: .monospaced)) }.foregroundStyle(.secondary).padding(.horizontal, 25).padding(.bottom, 17)
            Divider().opacity(0.4).padding(.horizontal, 18)
            Button { settings = true } label: {
                HStack(spacing: 10) { Text("32").font(.system(size: 12, weight: .semibold)).frame(width: 30, height: 30).background(Color.primary.opacity(0.08), in: Circle()); VStack(alignment: .leading, spacing: 2) { Text("Your workspace").font(.system(size: 13, weight: .medium)); Text("Self-hosted").font(.system(size: 11)).foregroundStyle(.secondary) }; Spacer(); Image(systemName: "gearshape").font(.system(size: 14)).foregroundStyle(.secondary) }.padding(18)
            }.buttonStyle(.plain)
        }.background(Color.sidebar32)
    }
    private func sideButton(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, systemImage: icon).font(.system(size: 14, weight: .medium)).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 13).padding(.vertical, 11) }.buttonStyle(.plain).padding(.horizontal, 12)
    }
    private var login: some View {
        VStack(spacing: 22) {
            Spacer(minLength: 25)
            BrandMark(size: 66)
            Text("32e4 code").font(.custom("Georgia", size: 36))
            Text("A little space for your next big idea.").foregroundStyle(.secondary).font(.system(size: 15))
            VStack(alignment: .leading, spacing: 13) {
                Text("Connect your workspace").font(.system(size: 15, weight: .medium))
                TextField("https://your-server.example", text: $w.address).keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().accessibilityIdentifier("serverURL")
                    .padding(14).background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 11))
                SecureField("Workspace password", text: $password).textContentType(.password).accessibilityIdentifier("serverPassword").padding(14).background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 11))
                if !w.error.isEmpty { Text(w.error).foregroundStyle(Color.accent32).font(.caption).textSelection(.enabled) }
                Button { Task { await w.connect(password: password); if w.connected { password = "" } } } label: {
                    HStack { Spacer(); if w.loading { ProgressView() }; Text(w.loading ? "Connecting…" : "Continue").font(.system(size: 15, weight: .medium)); Spacer() }.padding(14).background(Color.accent32, in: RoundedRectangle(cornerRadius: 11)).foregroundStyle(.white)
                }.buttonStyle(.plain).disabled(w.loading || password.isEmpty || w.address.isEmpty).accessibilityIdentifier("connectServer")
            }.padding(22).background(Color.input32, in: RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.primary.opacity(0.08))).padding(.top, 12)
            Text("Your server URL and password. Your code stays on your server.").font(.system(size: 12)).foregroundStyle(.secondary).multilineTextAlignment(.center)
            Spacer(minLength: 25)
            Text("32e4 code · \(version)").font(.system(size: 11)).foregroundStyle(.tertiary).padding(.bottom, 15)
        }.frame(maxWidth: 420).padding(.horizontal, 24).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    private var settingsView: some View {
        NavigationStack {
            Form {
                Section { HStack(spacing: 14) { BrandMark(size: 44); VStack(alignment: .leading) { Text("32e4 code").font(.headline); Text("Version \(version)").font(.caption).foregroundStyle(.secondary) } } }
                Section("Your server") { Text(w.address).font(.footnote).textSelection(.enabled); Text(w.connectionState).font(.caption); Button("Reconnect / refresh models") { Task { await w.reloadModels() } } }
                Section("Appearance") { Picker("Theme", selection: $appearance) { Text("System").tag("system"); Text("Dark").tag("dark"); Text("Light").tag("light") } }
                Section { Text("Free models only. Availability and rate limits are controlled by your server and provider.").font(.caption).foregroundStyle(.secondary) }
                Button("Disconnect", role: .destructive) { Task { await w.disconnect(); settings = false } }
            }.navigationTitle("Settings").toolbar { Button("Done") { settings = false } }
        }
    }
}
