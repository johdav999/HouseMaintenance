# House maintenance interface design

![Desktop and iPhone design reference](docs/design-reference.png)

The reference illustrates a restrained residential management workspace. It uses fictional names, dates, and amounts. The [SwiftUI project](ios/README.md) implements the iPhone experience for simulator and device validation.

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

On desktop, a persistent left rail contains Overview, Property, Maintenance, Diagnose and Costs. The Overview opens as **My Home**, with Add equipment in the header. The main column shows upcoming maintenance; a narrower column shows Needs attention and Recent costs. Each row opens the underlying record.

On iPhone, use a native-style navigation bar and bottom tabs: Today, Property, Tasks and Costs. Today maps to web Overview, Tasks maps to Maintenance, and Diagnose is a visible action on Today. Detail screens have a back action and preserve the originating context. Respect the bottom safe area and keep primary actions reachable.

At widths of 1200px and above use the rail and two content columns. From 768–1199px retain navigation and collapse supporting content below the main column. Below 768px use a compact navigation control and one column; the responsive website remains usable independently of the proposed native iPhone experience. Tables become labelled stacked records, retaining sorting and filtering controls; avoid horizontal scrolling for essential actions.

## Core workflows

* **Add equipment:** open the form from My Home or Property; enter identifying details and optional dates, then save. Show field-level errors and return to the saved equipment record.
* **Maintain:** open a task, review its due date and associated equipment, then record completion or edit the schedule. Confirm the saved status and show the next due date when applicable.
* **Diagnose:** start from navigation or Today, select relevant equipment and describe the issue. Present guidance and its limitations clearly, with a route back to the equipment record.
* **Costs and warranties:** open a record to review associated dates, documents and costs; provide an obvious edit action. Attention indicators link to the relevant record.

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
