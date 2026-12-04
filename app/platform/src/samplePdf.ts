// Builds a small, valid one-page PDF from text lines. Used for the fictional sample specification sheet
// (seed data, tests and app/samples/). No dependency needed.

function escapePdf(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, '?');
}

export function textPdf(lines: string[]): Buffer {
  const content = ['BT', '/F1 11 Tf', '14 TL', '56 780 Td',
    ...lines.map((l, i) => (i === 0 ? `(${escapePdf(l)}) Tj` : `T* (${escapePdf(l)}) Tj`)), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** The fictional sample specification sheet Leon Hart attaches to North Quay's v2 (CLAUDE.md, workflow step 2). */
export function sampleSpecificationPdf(): Buffer {
  return textPdf([
    'FICTIONAL SAMPLE - NOT A REAL PRODUCT SPECIFICATION',
    '',
    'Product specification sheet - case DGT-2027-027',
    'Supplier: North Quay (fictional)   Buyer: Delta Fuels (fictional)',
    '',
    'Product: Diesel (ultra-low sulfur)',
    'Sulfur content: maximum 10 mg/kg (10 ppm)',
    'Quantity: 25,000 metric tonnes',
    'Delivery: Rotterdam, 10-15 March 2027',
    '',
    'Other properties (density, flash point, cetane, cold flow) are placeholders',
    'for the pilot. The parties must agree a complete sheet before a real cargo.',
    '',
    'All people, companies, values and dates are fictional.',
  ]);
}

/** Fictional discharge evidence for DGT-2027-027: 25,000 t discharged in Rotterdam on 12 March 2027 (milestone 3). */
export function sampleDischargePdf(quantity = '25,000'): Buffer {
  return textPdf([
    'FICTIONAL SAMPLE - NOT A REAL DISCHARGE RECORD',
    '',
    'Discharge record (certificate of quantity) - case DGT-2027-027',
    'Seller: North Quay (fictional)   Buyer: Delta Fuels (fictional)',
    '',
    'Vessel: MT Quay Spirit (fictional)',
    'Discharge port: Rotterdam',
    'Discharge completed: 12 March 2027',
    `Quantity discharged: ${quantity} metric tonnes`,
    'Product: Diesel, maximum sulfur 10 ppm',
    '',
    'All people, companies, vessels, values and dates are fictional.',
  ]);
}

/** Fictional bank statement line for North Quay: a receipt from Delta Fuels (milestone 3). */
export function sampleBankStatementPdf(amount = '17,750,000.00', reference = 'NQ-BANK-2027-0409-001', valueDate = '9 April 2027'): Buffer {
  return textPdf([
    'FICTIONAL SAMPLE - NOT A REAL BANK STATEMENT',
    '',
    'Bank statement extract - North Quay (fictional)',
    '',
    `Value date: ${valueDate}`,
    `Bank reference: ${reference}`,
    'Payer: Delta Fuels (fictional)',
    `Amount credited: USD ${amount}`,
    'Remittance information: DGT-2027-027 / INV-DGT-2027-027-01',
    '',
    'No money moved through DGT. All people, companies, values and dates are fictional.',
  ]);
}
