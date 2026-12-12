// swift-tools-version: 5.9
import PackageDescription

// Only the production source file is copied into the Capacitor app.
// StoreKit tests need the iPhone app host defined in project.yml.
let package = Package(
    name: "TTCStoreKit",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "TTCStoreKit", targets: ["TTCStoreKit"])],
    targets: [.target(name: "TTCStoreKit")]
)
