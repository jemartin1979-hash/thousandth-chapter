// swift-tools-version: 5.9
import PackageDescription

// Only the production source file is copied into the Capacitor app.
// Xcode loads the local catalog in the test bundle exclusively.
let package = Package(
    name: "TTCStoreKit",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "TTCStoreKit", targets: ["TTCStoreKit"])],
    targets: [
        .target(name: "TTCStoreKit"),
        .testTarget(name: "TTCStoreKitTests", dependencies: ["TTCStoreKit"],
                    resources: [.copy("Premium.storekit")])
    ]
)
