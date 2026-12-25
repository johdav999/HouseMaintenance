# House Maintenance

## Product concept

House Maintenance is an AI-powered property manager for private homeowners. It builds a record of the home and its equipment, works out what needs attention, and helps the owner maintain the property, investigate problems, and budget for repairs and replacements.

The homeowner starts with what they already have: photos, voice notes, manuals, invoices, and inspection reports. The app turns that material into a property inventory and proposes a maintenance plan. As the owner completes work, replaces equipment, or reports a problem, the plan updates.

## The homeowner experience

| Area | What the homeowner can do |
| --- | --- |
| **My Home** | See upcoming work and why it matters, such as a heat pump service coming due, a warranty about to expire, or outdoor pipes exposed to a forecast freeze. |
| **Property** | Find equipment details, building components, manuals, warranties, and work history in one place. |
| **Maintenance** | Review the seasonal plan, record completed work, and see the next recommended service date. |
| **Diagnose** | Describe a symptom, add a photo, and get safe checks informed by the home's equipment and history. |
| **Costs** | Track spending and estimate future maintenance, repair, and replacement costs. |

## Building the property record

The homeowner walks through the property, photographs equipment and visible building components, and describes anything the app might miss. A photo of a heat pump's identification plate can supply the manufacturer, model, and serial number. Manuals, warranties, invoices, and inspection reports can supply installation dates, service intervals, and prior work. The homeowner can review and correct extracted details, especially when an identification is uncertain.

The inventory covers the roof, facade, windows, gutters, and drainage. It also covers heating, ventilation, plumbing, electrical systems, appliances, smart devices, and equipment in the garden, garage, or pool area. Where available, each record links to its source documents and maintenance history.

## Planning and troubleshooting

The app proposes maintenance using manufacturer guidance, equipment age, property characteristics, location, weather, and prior work. A Scandinavian detached house might get winter reminders to check the attic for condensation, spring reminders to inspect gutters, summer reminders to check window seals, and autumn reminders to prepare outdoor water pipes for freezing temperatures. Each recommendation shows why it is due and what information it is based on. A replacement, repair, or newly recorded defect can change the schedule.

During troubleshooting, the app uses the installed equipment, symptoms, manuals, and known issues to suggest possible causes and ask focused follow-up questions. If one radiator is cold while the others are warm, it can ask whether the radiator is cold at the top or bottom, then use the answer to narrow the possibilities. It can surface the relevant manual, suggest safe checks, and look up compatible parts when the model is confirmed. Electrical, gas, structural, and other hazardous issues are routed to qualified professionals.

## Predictive alerts

The core app works with the property record, service history, and local weather. Optional smart-home connections can add readings from electricity and water meters, as well as temperature and humidity sensors. Rising attic humidity could prompt a moisture check, continuous water use could flag a possible leak, and increasing heat pump energy use could prompt an efficiency check. Alerts explain the observation and suggest a next step, with more specific recommendations as the app builds a reliable baseline.

## Coordinating service

When work is due, the app can identify qualified local providers and prepare a quote request using the equipment details and relevant service history. With the homeowner's authorization, it can contact providers and compare replies by scope, price, availability, and reputation. It presents a recommended appointment for homeowner approval before confirming the booking. After the work is complete, it can use the invoice to update the property record and calculate the next service date.

The workflow could reuse patterns from the Virtual Company platform for agent orchestration, mailbox processing, document extraction, financial tracking, and approvals.

## Financial planning

The app tracks actual expenses and builds a five- to ten-year forecast for routine maintenance, major repairs, and replacements. Homeowners can use the forecast to compare repair and replacement options, prioritize projects, and estimate how much to set aside each month. Forecasts show the assumptions behind the estimates, including timing and expected costs.

## Market positioning

The source concept identifies Homer and HomeZada as benchmarks for property inventory, maintenance planning, AI assistance, and cost tracking. The differentiation to validate is whether House Maintenance can help owners follow through on recommendations by coordinating contractors, comparing quotes, booking work with approval, and recording the outcome. Property-specific alerts based on sensor trends are a second area to explore.

## Proposed first release

1. Create a property and build its inventory from photos, voice notes, and uploaded documents.
2. Generate a maintenance plan with explanations, reminders, and a way to log completed work.
3. Offer guided troubleshooting grounded in equipment records and manuals.
4. Track maintenance expenses and warranty dates.

Add service coordination once the core workflow is established. Use completed work and recorded costs to improve forecasts, then introduce optional sensor-based alerts where there is enough data to establish a baseline.

## Illustrative subscription model

| Plan | Monthly price | Included capabilities |
| --- | --- | --- |
| Free | 0 SEK | Property inventory, basic reminders, limited AI assistance |
| Plus | 79 SEK | AI troubleshooting, maintenance planning, document processing |
| Pro | 149 SEK | Service coordination, sensor integration, multiple properties |

At 1,000 paying customers averaging 79 SEK per month, the model would generate 79,000 SEK in monthly gross subscription revenue, or 948,000 SEK annually, before VAT and operating costs. Pricing and tier boundaries are hypotheses to validate.
