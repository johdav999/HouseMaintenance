# House maintenance interface design

![Desktop and iPhone design reference](docs/design-reference.png)

The original design reference uses fictional names, dates and amounts. The [SwiftUI project](ios/README.md) implements the native iPhone experience for simulator and device validation.

## Local release screenshots

These captures show the running web app in Edge with a fictional household. The narrow view uses the responsive website at 390 CSS pixels. The calendar export, agenda, assignments and snooze controls all use the same property schedule.

![Desktop overview with maintenance, equipment counts and recent costs](docs/local-overview.png)

![Maintenance calendar with the monthly agenda and upcoming work](docs/local-calendar.png)

<img src="docs/local-calendar-mobile.png" alt="Maintenance calendar in the phone layout" width="320" />

## Design principles

Make the next useful action clear, keep property records easy to find, and use calm, precise language. Show dates, status and context together. Use icons to support labels, never as the only identifier. Reserve strong color for actions and attention.

## Visual system

| Semantic token | Value | Use |
| --- | --- | --- |
| Canvas | `#F6F7F4` | Page background |
| Surface | `#FFFFFF` | Cards and forms |
| Text | `#172720` | Headings and primary text |
| Primary | `#1D5A46` | Primary actions and selected navigation |
| Selected background | `#E9F1EB` | Active items and subtle emphasis |
| Border | `#DCE4DE` | Dividers and field outlines |
| Attention | Amber | Upcoming expiry or overdue context, paired with text |

Use a system sans-serif font, medium-weight headings, 16px body text, and a consistent 4px spacing scale. Cards use modest rounding, thin borders and little or no shadow. Primary buttons have clear labels; secondary actions use outlined or text treatments. Use simple, consistent line icons.

## Navigation and layout

The desktop rail lists **Overview**, **Property**, **Rooms**, **Maintenance**, **Documents**, **Assistant**, **Diagnose**, **Costs**, **Service**, **Prevention** and **Household**. Show the signed-in member and role below the navigation. The property switcher changes all property-specific content together. Household settings apply to the entire installation.

At 1200px and above the overview uses two content columns. The summary shows due work, open tasks, active equipment and upcoming visits. Each figure opens the corresponding view. A narrower viewport places supporting panels below the main column. Below 768px the rail becomes a **Menu** button above the page title. Collapse multi-field forms and let actions wrap. Keep date, currency, role and permission status readable without horizontal scrolling.

The native iPhone app uses Today, Property, Tasks and Costs tabs. Today maps to Overview. Tasks maps to Maintenance. Use a standard back action for details, respect the bottom safe area and keep primary actions reachable. The responsive web interface provides the complete local release on phone-sized screens. Native expansion is planned separately.

## Core workflows

| Area | Interaction and feedback |
| --- | --- |
| Equipment and rooms | Add equipment from Overview, Property or Rooms. Search the floor view for a room, model or equipment name. A selected room shows condition, last work, warranty and next task. A separate form moves equipment without changing the service plan. |
| Maintenance | Select a date to read its agenda, move between months or return to today. Use the filtered task list to assign, snooze, reschedule and complete work. Display the proposed date and reason alongside each suggestion. |
| Documents | Search by filename, equipment, document type or text. Keep the original file and extracted fields available during review. Show the source page where available and require confirmation before saving. |
| Assistant and diagnosis | Separate saved conversations from structured troubleshooting. Keep sources expandable. Show the response method and distinguish urgent guidance from routine checks. |
| Costs and service | Display property currency and recorded costs separately from estimates. Compare quotes by price or date. Separate owner approval, provider confirmation and final accounting. |
| Household | Explain who can see the data before setup. Show a read-only notice for viewers. Hide unavailable editing controls. Display newly issued device credentials once. |

## States and accessibility

Use informative empty states with a relevant first action, concise loading placeholders, and recoverable error messages with retry where appropriate. Preserve entered form data on validation errors. Confirm completed changes; clearly label destructive actions and require confirmation. Indicate disabled controls and explain prerequisites in nearby text.

Support keyboard navigation, visible focus, semantic headings and form labels, screen-reader announcements for important updates, and sufficient text and control contrast. Do not rely on color alone for status. Provide touch targets of at least 44 by 44 points on iPhone, support Dynamic Type and text scaling, and avoid truncating essential information. Honor reduced-motion preferences.

## Reference fixture

The illustration uses a heat pump service due June 12, ventilation filter cleaning due June 24, a dishwasher warranty item, and recent costs. These demonstrate layout and priority only; dates, amounts and statuses should come from the user's records in the product.

<details>
<summary>Reference image generation prompt</summary>

The built-in image generation tool generated the reference from this prompt.

```text
Use case: ui-mockup. Generate one polished, high-fidelity landscape reference image for “House Maintenance”, a business-professional homeowner operations application, with a large front-facing desktop web app at left and a front-facing iPhone at right. Make both complete, readable, and aligned along their top edge on a pale neutral studio background. Desktop should occupy around 73 percent of the device composition; phone should occupy 27 percent. Leave slim outer margins with understated shadows. Do not add a marketing headline, captions outside the devices, angled screens, house illustrations, charts, watermarks, or extra screens. This should look like a real understated production software screenshot.

Shared design: warm off-white #F6F7F4 canvas, white #FFFFFF panels, charcoal #172720, forest green #1D5A46 for primary actions and selection, pale sage #E9F1EB, fine borders #DCE4DE, muted amber for attention. Generous but compact spacing, crisp sans-serif type, restrained familiar line icons, calm professional feel, distinct clear screen hierarchy.

Desktop: Product name “House Maintenance” at top of a compact navigation sidebar. Links exactly “Overview”, “Property”, “Maintenance”, “Diagnose”, “Costs”, with Overview selected. In the workspace header show “My Home” and the green action “Add equipment”. Show a wide panel “Upcoming maintenance” containing two rows “Heat pump service” with “Jun 12” and “Clean ventilation filters” with “Jun 24”. A narrower right column shows “Needs attention” with “Dishwasher warranty”, then “Recent costs” with “Heat pump inspection” and “1 290 SEK”. Keep labels large, crisp, and correctly spelled. A small restrained status capsule such as “Due soon” is allowed where informative. Leave space around the two columns; avoid filler text.

iPhone: native iOS-inspired layout, compact status bar and bottom safe area, no Apple branding. Top title “Today”, small property context “My Home”. A short “Next task” card with “Heat pump service” and “Jun 12”, a visible “Diagnose” action, and a “Needs attention” card for “Dishwasher warranty”. Stable bottom navigation labels “Today”, “Property”, “Tasks”, “Costs”, with Today active. Use readable realistic sizes and minimal text. Maintain the same visual identity while making mobile an intentional task-first layout.
```

</details>
