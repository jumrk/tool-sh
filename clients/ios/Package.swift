// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "SlotIntelIOS",
    platforms: [
        .iOS(.v16),
        .macOS(.v13)
    ],
    products: [
        .library(
            name: "SlotIntelIOS",
            targets: ["SlotIntelIOS"]
        )
    ],
    targets: [
        .target(
            name: "SlotIntelIOS",
            path: "Sources/SlotIntelIOS"
        ),
        .testTarget(
            name: "SlotIntelIOSTests",
            dependencies: ["SlotIntelIOS"],
            path: "Tests/SlotIntelIOSTests"
        )
    ]
)
