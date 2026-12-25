# iPhone client

This is a SwiftUI design target, not a released app. On a Mac with Xcode 15 or later and XcodeGen installed, run `cd ios && xcodegen generate`, open `HouseMaintenance.xcodeproj`, select a signing team and run on an iPhone simulator or device. The client targets iOS 16 or later. Set a reachable HTTPS server URL in Settings (a device cannot use the Mac's localhost); the certificate must be trusted by the device. Enter the optional server bearer token in Settings; it is saved in the device Keychain. The server URL is stored in app preferences.

Demo mode is an explicitly labelled, read-only fixture and resets on restart. Switch it off and enter the server URL to use shared data. The server is the source of truth; actions refresh from the returned workspace. Select or create a property in the Property tab. Photo evidence can be selected from the library, uploaded for a proposal and reviewed before confirming equipment creation. The photo and proposal are not attached to the resulting equipment record. The iPhone client also exposes forecasts, sensor readings and alerts, and service requests with quote entry, explicit authorization, approval and completion.

Windows cannot build or run Xcode projects. Verify the generated project, signing, networking and accessibility on macOS and a physical device before release.

## Household accounts and service bookings

In the web app, sign in as the person who will use the phone. Open **Household > Personal device token**, generate a token, and copy it when shown. In the iPhone app open **Today > Settings**, turn off demo mode, enter the HTTPS server URL and paste the token. The token is stored in the device Keychain and carries that person’s household role. Replacing or revoking the token in the web app disconnects the phone. Each household member should use their own token.

Viewers can browse records. Editors can record ordinary work. Owners authorize requests, approve quotes, record confirmed bookings and complete service. After approving a quote, confirm the appointment directly with the provider and enter a booking reference or confirmation details. The iPhone app shows the property time zone and marks superseded offers. Completion is available on or after the booked date. Native completion closes the visit without recording an expense. Complete the visit in the web app instead if you need to attach an invoice or save an actual cost.

This update covers the existing native screens and service flow. The full native feature set remains planned for milestone 17. Building and running the iPhone app requires macOS and Xcode.
