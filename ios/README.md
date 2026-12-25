# iPhone client

This is a SwiftUI design target, not a released app. On a Mac with Xcode 15 or later and XcodeGen installed, run `cd ios && xcodegen generate`, open `HouseMaintenance.xcodeproj`, select a signing team and run on an iPhone simulator or device. The client targets iOS 16 or later. Set a reachable HTTPS server URL in Settings (a device cannot use the Mac's localhost); the certificate must be trusted by the device. Enter the optional server bearer token in Settings; it is saved in the device Keychain. The server URL is stored in app preferences.

Demo mode is an explicitly labelled, read-only fixture and resets on restart. Switch it off and enter the server URL to use shared data. The server is the source of truth; actions refresh from the returned workspace. Select or create a property in the Property tab. Photo evidence can be selected from the library, uploaded for a proposal and reviewed before confirming equipment creation. The photo and proposal are not attached to the resulting equipment record. The iPhone client also exposes forecasts, sensor readings and alerts, and service requests with quote entry, explicit authorization, approval and completion.

Windows cannot build or run Xcode projects. Verify the generated project, signing, networking and accessibility on macOS and a physical device before release.
