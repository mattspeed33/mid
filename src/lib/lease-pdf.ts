import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// StandardFonts use WinAnsi encoding, which throws on characters it can't map.
// Replace the common offenders our templates/signatures might contain, then drop
// anything else outside Latin-1.
function sanitize(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/→/g, "->")
    .replace(/[✓✔]/g, "(signed)")
    .replace(/…/g, "...")
    .replace(/[^\x09\x0A\x20-\xFF]/g, "");
}

export async function renderLeasePdf(args: {
  body: string;
  signerName: string | null;
  signedAt: string | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const W = 612,
    H = 792,
    margin = 54,
    size = 10,
    lineH = 14;
  const maxWidth = W - margin * 2;

  let page = doc.addPage([W, H]);
  let y = H - margin;
  const ink = rgb(0.1, 0.1, 0.12);

  function line(text: string, f = font, s = size) {
    if (y < margin + lineH) {
      page = doc.addPage([W, H]);
      y = H - margin;
    }
    page.drawText(text, { x: margin, y, size: s, font: f, color: ink });
    y -= lineH;
  }

  function wrap(text: string, f: typeof font, s: number): string[] {
    const out: string[] = [];
    let cur = "";
    for (const word of text.split(/\s+/)) {
      const test = cur ? `${cur} ${word}` : word;
      if (f.widthOfTextAtSize(test, s) > maxWidth) {
        if (cur) out.push(cur);
        cur = word;
      } else {
        cur = test;
      }
    }
    if (cur) out.push(cur);
    return out.length ? out : [""];
  }

  for (const para of sanitize(args.body).split("\n")) {
    if (para.trim() === "") {
      y -= lineH * 0.6;
      continue;
    }
    for (const ln of wrap(para, font, size)) line(ln);
  }

  // Signature block.
  y -= lineH;
  line("________________________________________");
  line(`Signed by: ${sanitize(args.signerName ?? "")}`, bold);
  if (args.signedAt) line(`Date: ${sanitize(args.signedAt.slice(0, 10))}`);

  return doc.save();
}
