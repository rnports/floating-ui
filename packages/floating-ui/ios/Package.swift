// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "RNPortsFloatingUINativeTests",
  platforms: [.iOS(.v15)],
  products: [.library(name: "RNPortsFloatingUIGeometry", targets: ["RNPortsFloatingUIGeometry"])],
  targets: [
    .target(name: "React", path: "Tests/Support/React", publicHeadersPath: "include"),
    .target(name: "RNPortsFloatingUIGeometry", dependencies: ["React"],
      path: ".", sources: ["FloatingGeometry.swift", "RNPortsFloatingUIObserver.swift"]),
    .testTarget(name: "RNPortsFloatingUIGeometryTests",
      dependencies: ["RNPortsFloatingUIGeometry", "React"], path: "Tests",
      exclude: ["Support"])
  ]
)
