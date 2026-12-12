import SwiftUI

// This isolated simulator host has no Firebase configuration or network client.
@main
struct StoreTestHost: App {
    var body: some Scene {
        WindowGroup { Text("TTC local purchase tests") }
    }
}
