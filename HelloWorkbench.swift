import SwiftUI

@main
struct HelloWorkbench: App {
    var body: some Scene {
        WindowGroup {
            VStack(spacing: 20) {
                Image(systemName: "sparkles").font(.system(size: 54)).foregroundStyle(.mint)
                Text("Hello, Workbench").font(.largeTitle.bold())
                Text("Built from a ZIP with GitHub Actions.")
            }.padding()
        }
    }
}
