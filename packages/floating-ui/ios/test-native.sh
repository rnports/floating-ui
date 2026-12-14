#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  printf 'Usage: %s <iOS Simulator UDID>\n' "$0" >&2
  exit 2
fi

cd "$(dirname "$0")"
result_dir="$(mktemp -d "${TMPDIR:-/tmp}/rnports-floatingui-coverage.XXXXXX")"
derived_data="$result_dir/build"
result_bundle="$result_dir/coverage.xcresult"

xcodebuild -quiet \
  -scheme RNPortsFloatingUINativeTests \
  -destination "platform=iOS Simulator,id=$1" \
  -derivedDataPath "$derived_data" \
  -resultBundlePath "$result_bundle" \
  -enableCodeCoverage YES \
  test CODE_SIGNING_ALLOWED=NO

printf '\nXcode line coverage:\n'
xcrun xccov view --report --only-targets "$result_bundle"

profile="$(find "$derived_data/Build/ProfileData" -name Coverage.profdata -print -quit)"
binary="$derived_data/Build/Products/Debug-iphonesimulator/RNPortsFloatingUIGeometryTests.xctest/RNPortsFloatingUIGeometryTests"
printf '\nLLVM coverage for all executable production Swift sources:\n'
xcrun llvm-cov report "$binary" -instr-profile="$profile" \
  "$PWD/FloatingGeometry.swift" "$PWD/RNPortsFloatingUIObserver.swift"
printf '\nResult bundle: %s\n' "$result_bundle"
