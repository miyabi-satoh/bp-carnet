// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BpCarnetNativeLogin",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "BpCarnetNativeLogin",
            targets: ["NativeLoginPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios"),
        .package(url: "https://github.com/google/GoogleSignIn-iOS.git", .upToNextMajor(from: "10.0.0")),
        .package(url: "https://github.com/line/line-sdk-ios-swift.git", .upToNextMajor(from: "5.17.0"))
    ],
    targets: [
        .target(
            name: "NativeLoginPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "GoogleSignIn", package: "GoogleSignIn-iOS"),
                .product(name: "LineSDK", package: "line-sdk-ios-swift")
            ],
            path: "ios/Sources/NativeLoginPlugin")
    ]
)
