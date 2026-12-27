// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BpCarnetAppStorePurchase",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "BpCarnetAppStorePurchase",
            targets: ["AppStorePurchasePlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "AppStorePurchasePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/AppStorePurchasePlugin")
    ]
)
