# Documents and assistant

Open **Documents** to search the selected property's library by filename, equipment, document type, or matching text. A document stays linked to its equipment record, and you can preview or download the original from either view. Each file can be up to 8 MB.

## Review a document

Select a document to review the extracted fields and their excerpts. Choose the equipment, invoice expense, or maintenance review form, check the values against the original, and confirm the application. You can also enter the fields manually. The application records which file was used. Invoice review creates an expense in the property currency. Review recurring task dates and intervals before saving.

Local extraction recognizes labeled lines in UTF-8 files and PDFs with selectable text. Useful labels include `Manufacturer:`, `Model:`, `Serial number:`, `Installation date:`, `Warranty expires:`, `Service interval:`, `Invoice number:`, `Supplier:`, `Invoice date:`, `Total:`, `Maintenance task:`, `Maintenance instruction:`, and `Next service:`. Use ISO dates such as `2027-01-15` and explicit intervals such as `12 months`. Check the page number next to each PDF excerpt against the original.

Local PDF reading examines up to the first 15 pages. Search reads up to 128,000 characters and may limit new PDF reads in a large archive. Narrow by equipment or search by title when that happens. Document review reads up to the first 32,000 characters. PDF and photo previews are local. For a photo or scanned PDF, enter fields manually or explicitly allow online extraction.

Uploading identical content to the same equipment reopens the existing file. Reviews check for earlier applications, matching invoices, and matching open maintenance tasks. Different equipment can keep its own copy of a shared manual. Each installation can store up to 500 attachments with a combined size of 64 MiB.

To correct a mistaken invoice expense, the owner can remove it in **Costs** and review the original document again. Other confirmed changes from the same file remain in place. Expenses linked to completed service are protected against removal.

## Ask about a property

Open **Assistant** and choose a saved conversation or start a new one. Ask what is due, when equipment was serviced, what you spent in a period, which warranty dates are recorded, or where to find a manual. Include an equipment name or model to narrow the results. Follow-up questions can refer to equipment and date ranges from the recent discussion.

Open **Sources** in an answer to see the records and excerpts it used. Document links download the original. Linked records open their workspace section. Local safety guidance takes precedence when a question describes signs of a hazardous condition.

Ask for the latest reading, a recent trend, or sensor alerts using the name shown in **Prevention**. For example, ask “How has attic humidity changed over the past seven days?” or “Does the garage water meter have any open alerts?” The answer shows the selected property's recorded values and timestamps, including the reporting state, a baseline when available, and supporting readings for an alert. Trend comparisons describe the range and the change between the first and last observations. Follow-up questions can use the same sensor or choose a shorter period.

Ask about the property's maintenance and replacement cost forecast by naming the horizon and scenario. For example, ask “Show the 10-year cost forecast,” then “What about the high scenario?” The forecast cites the assumptions and distinguishes historical expenses from modeled costs.

The workspace saves conversations by property. Members with read access can view saved chats and documents. Editors and owners can upload, apply reviews, and ask questions. Owners can remove documents and conversations.

## Optional OpenAI

Set `OPENAI_API_KEY` and `OPENAI_EVIDENCE_MODEL` server-side to enable the document extraction option. The assistant uses `OPENAI_ASSISTANT_MODEL` if set, falling back to `OPENAI_EVIDENCE_MODEL`. Restart the app after changing environment settings.

After you select **Send this document to OpenAI for extraction** and click **Extract with OpenAI**, the app sends a bounded excerpt for a text file or readable PDF. For a PDF without readable text or a photo, it sends the selected file. Any proposed values still require confirmation.

Assistant answers are local by default. **Use OpenAI for this question** sends the current question, up to four recent questions, and matching workspace record details for that turn. **Include matching document excerpts** also permits sending matching attachment titles and excerpts. The assistant sends excerpts as text and does not send original files. The app asks the provider to disable storing Responses API results. The app stores the resulting conversation in the workspace.

Ask “What needs attention around the house?” for the [property health review](upkeep.md#property-health). The assistant lists up to eight matching items, with links to their equipment records. Open Overview to view and filter the full list.

Property health, sensor and cost forecast questions use local answers. Their questions and follow-ups stay in the workspace and are excluded from later online requests.

## Verify locally

Run `node scripts/test-intelligence.mjs` with the supported Node.js version. The checks use a temporary SQLite database and mocked provider responses.
