import assert from "node:assert/strict";

export function pdfFixture(streams) {
  const pageIds = streams.map((_, index) => 4 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...streams.flatMap((stream, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[index] + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    ]),
  ];
  let data = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(data));
    data += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(data);
  const entries = offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(data + `xref\n0 ${offsets.length}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

export function pdfTextPage(lines) {
  return `BT /F1 12 Tf 45 740 Td 18 TL ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET`;
}

export async function testPdfWorkflow({ request, headers, propertyId, assetId }) {
  async function attach(fileName, data) {
    const form = new FormData();
    form.set("propertyId", propertyId);
    form.set("assetId", assetId);
    form.set("type", "invoice");
    form.set("file", new File([data], fileName, { type: "application/pdf" }));
    const response = await request("/api/attachments", { method: "POST", headers, body: form }, 201);
    return (await response.json()).attachment;
  }

  const invoice = await attach("PDF workflow invoice.pdf", pdfFixture([
    pdfTextPage(["Invoice number: HMW-26", "Invoice date: 2026-03-16"]),
    pdfTextPage(["Total: 710", "Description: Housing inspection wedge"]),
  ]));
  const details = (id) => "/api/intelligence/documents?" + new URLSearchParams({ propertyId, assetId, id });
  const resolution = await request(details(invoice.id), { headers });
  const review = await resolution.json();
  assert.equal(review.method, "local");
  assert.equal(review.previewPages.length, 2);
  const proposal = review.proposals.find((item) => item.kind === "expense");
  assert.equal(proposal.fields.date.page, 1);
  assert.equal(Number(proposal.fields.amount.value), 710);
  assert.equal(proposal.fields.amount.page, 2);
  assert.match(proposal.fields.amount.excerpt, /Total: 710/);
  const search = await request("/api/intelligence/documents?" + new URLSearchParams({
    propertyId, assetId, q: "inspection wedge",
  }), { headers });
  const matches = (await search.json()).documents;
  assert.equal(matches.find((item) => item.id === invoice.id)?.excerptPage, 2);

  const malformed = await attach("PDF workflow damaged.pdf", Buffer.from("%PDF-1.4\nMissing document objects\n%%EOF"));
  const fallback = await request(details(malformed.id), { headers });
  const failedReview = await fallback.json();
  assert.equal(failedReview.proposals.length, 0);
  assert.match(failedReview.localNote, /text could not be read|local limits/);
}
