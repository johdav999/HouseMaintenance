# Local upkeep planning

## Calendar and reminders

Open **Maintenance** and select a date or an entry in the month agenda. The calendar uses the property's time zone. Use the filters to find due, assigned, unassigned or snoozed work. Each task can have its own due date, appointment, member and snooze date. Completing recurring work saves the notes and schedules the next occurrence from the completion date. Linked service work is completed through **Service**.

**Export calendar (.ics)** includes all open deadlines and appointments with one-day display alarms. Import the file into a calendar app. Export again after scheduling changes. Untimed items are all-day events. A timed booking uses the property time zone and a one-hour placeholder duration. The app rejects times skipped by a daylight-saving change and uses the first occurrence of a repeated hour.

Browser reminders are optional. Grant permission in a supported browser and keep the workspace open. A due or overdue task can trigger one reminder per account, browser and property-local day. Snoozing defers notifications without changing the due date. Use **Disable local reminders** to switch them off in that browser. Notifications stop on sign-out or when the app is closed. No push or email service is required.

## Suggestions

Seasonal suggestions use the northern hemisphere calendar and evidence from active equipment, condition and maintenance history. December and the following January and February count as one winter. An item serviced in the past 90 days or already scheduled within the next 90 days is skipped. Poor condition brings a proposed review forward to today. Review equipment instructions and local conditions before acting. Approve a suggestion to create an open task or dismiss it for this season. The server checks whether the suggestion is still current and prevents duplicates.

The optional **Get local weather** action sends the entered city to Open-Meteo. The forecast covers three days. Freezing conditions move relevant heating and plumbing suggestions up the list. **Get weather & online ranking** also shares a forecast summary, up to 12 suggested equipment reviews and up to 10 recent service titles and dates with the configured model. The provider can rank up to three of those items. Saved property addresses and internal record IDs are excluded. Equipment names and service titles are user content, so check them for private information before enabling online ranking.

Set `OPENAI_API_KEY` and `OPENAI_ASSISTANT_MODEL` (or `OPENAI_EVIDENCE_MODEL`) to enable online ranking. Without them the local plan still works. A failed provider call leaves the schedule unchanged.

## Rooms and condition

Use **Rooms** to create floors and rooms. The same room name can appear on different floors. Search by room, area, equipment name, model, serial number or location. Select a room for equipment condition, warranty, recent work and the next task. Choose a room when adding equipment or move it later. A location that was just the room name follows moves and renames. Additional notes such as a cabinet number stay with the equipment. Removing a room leaves its contents unassigned and preserves service history.
