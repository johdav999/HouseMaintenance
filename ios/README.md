# iPhone client

This SwiftUI client targets iOS 16 or later. On a Mac with Xcode 15 or later and XcodeGen installed, run `cd ios && xcodegen generate`, open `HouseMaintenance.xcodeproj`, select a signing team, and run the `HouseMaintenance` scheme on an iPhone simulator or device. The following test command assumes the iPhone 16 simulator is installed. Substitute an available simulator name as needed.

```sh
xcodebuild test -project HouseMaintenance.xcodeproj -scheme HouseMaintenance \
  -destination 'platform=iOS Simulator,name=iPhone 16' CODE_SIGNING_ALLOWED=NO
```

Windows cannot build or run Xcode projects. Verify the generated project, signing, networking, notifications, accessibility, and layout on macOS and a physical device before release.

## Connect a household member

In the web app, sign in as the person who will use the phone. Open **Household > Personal device token**, generate a token, and copy it when shown. In the iPhone app open **Today > Settings**, turn off demo mode, enter a reachable HTTPS server URL and paste the token. A device cannot use the Mac's localhost and must trust the server certificate. The token is stored in this device's Keychain and carries that person's household role. The server address is stored in app preferences. Replacing or revoking the token in the web app disconnects the phone. Each member should use their own token. Household account administration remains in the web app.

Settings leaves a saved token in place when the HTTPS origin stays the same and the token field is blank. Enter a new token when changing hosts. Leaving the field blank clears the previous host’s token. Requests do not follow redirects to a different HTTPS origin. A denied action leaves the current workspace visible and displays the server's explanation. An unauthorized response clears the workspace.

Demo mode is an explicitly labelled, read-only offline fixture that resets on restart. The server is the source of truth in connected mode. Viewers can browse records, editors can record ordinary work, and owner-only actions require an owner token. The server checks every permission and validates every change.

## Native workflows

Select a property in **Property**. Browse rooms and equipment, edit their placement and condition, and review photo evidence before saving equipment. The photo proposal is not attached to the resulting equipment record. In **Tasks**, view deadlines and confirmed service appointments, including bookings without linked tasks. Select a date and enable the date filter to narrow both lists. Create and schedule tasks, assign a household member, review suggestions, and complete work.

Optional task reminders stay on the device. Choose day-of only, or an advance notice of 1, 3 or 7 days plus a day-of reminder, at 9:00 in the property time zone. Snoozing defers notifications. The app skips reminder times that have passed. The app removes outdated pending reminders when it receives a changed or completed task, and clears task reminders when you change server origin, replace or remove a token, or enter demo mode. Schedule again after changing the task. Changes made on another device appear on the next refresh. Push delivery remains a future integration.

**Documents** searches the selected property and uploads PDF, image or text files to equipment. Open the original and check extracted values before applying equipment, invoice or maintenance fields. Local extraction is the default. Explicitly enabling online extraction can send document text or the selected file to the server's configured provider. **Assistant** retains conversations and shows answer sources. Online answers and sharing matching document excerpts are separate, per-question choices. Answers may contain property information and are visible to household members.

**Contractors** stores personal contact notes. Service requests support quote entry, owner authorization and approval, recorded contact, changed terms, booking confirmation and completion with a new cost or an existing matching expense. These actions update household records. The homeowner handles provider contact and payment separately. For an invoice, first review and apply it as an expense in Documents, then link it at completion. The quoted amount is never automatically recorded as an expense.

Costs include the existing forecast, connected finance scenarios, owner budgets, and renovation projects. Editors can link recorded expenses, including applied invoice expenses, to a project. Sensor screens show the property ingestion setting, connections, recent readings in the property time zone and alerts. Editors can preview and import a reading for an active connection. Manual imports are independent of device-ingestion opt-in. Finance settings and sensor connection/token administration remain in the web app. Optional online providers are never invoked without selecting their corresponding action.

An open sensor alert can be turned into a review task. The alert links to its existing task, including after completion. The opt-in plan simulator can limit actions. Free access hides extraction, document application and online assistant controls. Adding a second property or starting a service request requires Pro in the simulator. The server checks every request.
