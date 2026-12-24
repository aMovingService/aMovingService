import pdfMake from "pdfmake";
import "pdfmake/build/fonts/Roboto";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import { formatEstimate, type EstimateDraft, type EstimateQuote } from "./estimate-document";

type ExportOptions = { quote: EstimateQuote; draft: EstimateDraft; reference: string; email: boolean };

function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function base64Lines(data: Uint8Array) {
  const lines = [];
  for (let offset = 0; offset < data.length; offset += 57) {
    lines.push(btoa(String.fromCharCode(...data.subarray(offset, offset + 57))));
  }
  return lines.join("\r\n");
}

export async function downloadEstimate({ quote, draft, reference, email }: ExportOptions) {
  const pricing = formatEstimate(draft.hours);
  if (!pricing || !draft.scope.trim() || !/^[\w-]+$/.test(reference)) throw new Error("Incomplete estimate");
  const filename = `moving-estimate-${reference}.pdf`;
  const displayDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });
  const moveDate = quote.moveDate ? displayDate.format(new Date(quote.moveDate)) : "To be confirmed";
  const document: TDocumentDefinitions = {
    info: { title: "A Moving Service | Moving labor estimate" },
    pageSize: "LETTER",
    pageMargins: [52, 49, 52, 54],
    defaultStyle: { font: "Roboto", fontSize: 11, color: "#102a43", lineHeight: 1.3 },
    footer: (page, pages) => ({
      text: `A Moving Service  •  amovingservice.com                                      ${page} of ${pages}`,
      margin: [52, 12, 52, 0], fontSize: 9, color: "#526579",
    }),
    content: [
      { text: "A MOVING SERVICE", color: "#0b6b55", bold: true, characterSpacing: 1.5 },
      { text: "Moving labor estimate", fontSize: 31, bold: true, margin: [0, 12, 0, 8] },
      { text: [`Prepared ${displayDate.format(new Date())}\n`, `Reference ${reference}`], color: "#526579", margin: [0, 0, 0, 24] },
      { text: quote.fullName || "Customer", bold: true, fontSize: 15 },
      { text: [
        `Requested move: ${moveDate}\n`,
        `Help needed at: ${quote.origin || "To be confirmed"}\n`,
        `Second stop: ${quote.destination || "To be confirmed"}`,
      ], margin: [0, 6, 0, 21] },
      {
        table: {
          widths: ["*", "auto"],
          body: [
            [{ text: "Estimated labor", bold: true }, { text: pricing.total, bold: true, alignment: "right" }],
            [`${pricing.hours} hours × ${pricing.rate} per hour for two helpers`, ""],
            ["Booking deposit credited toward final bill", { text: pricing.deposit, alignment: "right" }],
          ],
        },
        layout: "lightHorizontalLines", margin: [0, 0, 0, 24],
      },
      { text: "Included work and exclusions", fontSize: 15, bold: true, margin: [0, 0, 0, 5] },
      { text: draft.scope.trim(), margin: [0, 0, 0, 19] },
      { text: "Labor only: the customer provides the truck and driver, and transportation is not included. Final charges depend on the services and time confirmed for the move. The move date and arrival window are subject to availability.", color: "#526579" },
      { text: "415-214-5474  •  contact@amovingservice.com", color: "#0b6b55", margin: [0, 12, 0, 0] },
    ],
  };
  const pdf = await pdfMake.createPdf(document).getBlob();
  if (!email) {
    saveFile(pdf, filename);
    return;
  }
  const recipient = quote.email?.trim();
  if (!recipient || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(recipient)) throw new Error("Invalid customer email");
  const boundary = "ams-" + crypto.randomUUID();
  const draftText = "Hi,\n\nThank you for speaking with A Moving Service. Your moving labor estimate is attached. Reply to this email or call 415-214-5474 with any questions.\n\nA Moving Service";
  const message = [
    `To: ${recipient}`, "Subject: Your A Moving Service estimate",
    "MIME-Version: 1.0", "X-Unsent: 1",
    `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
    `--${boundary}`, "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "", base64Lines(new TextEncoder().encode(draftText)), "",
    `--${boundary}`, "Content-Type: application/pdf", `Content-Disposition: attachment; filename="${filename}"`,
    "Content-Transfer-Encoding: base64", "", base64Lines(new Uint8Array(await pdf.arrayBuffer())), "",
    `--${boundary}--`, "",
  ].join("\r\n");
  saveFile(new Blob([message], { type: "message/rfc822" }), `moving-estimate-${reference}.eml`);
}
