// Writes the fictional sample files for the JARVIS demo into app/samples/ (run once: npx tsx platform/src/sampleEmails.ts).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from './config.js';
import { textPdf } from './samplePdf.js';

/** The specification sheet Leon Hart emails for v2 (fictional). Same as the sample sheet, plus the price line. */
export function emailedSpecificationPdf(): Buffer {
  return textPdf([
    'FICTIONAL SAMPLE - NOT A REAL PRODUCT SPECIFICATION',
    '',
    'Product specification sheet - case DGT-2027-027 (sent by email)',
    'Supplier: North Quay (fictional)   Buyer: Delta Fuels (fictional)',
    '',
    'Product: Diesel (ultra-low sulfur)',
    'Sulfur content: maximum 10 mg/kg (10 ppm)',
    'Quantity: 25,000 metric tonnes',
    'Delivery: Rotterdam, 10-15 March 2027',
    'Price: USD 710/t including freight (unchanged from v1)',
    '',
    'Other properties (density, flash point, cetane, cold flow) are placeholders',
    'for the pilot. The parties must agree a complete sheet before a real cargo.',
    '',
    'All people, companies, values and dates are fictional.',
  ]);
}

if (process.argv[1] && process.argv[1].endsWith('sampleEmails.ts')) {
  const dir = path.join(appRoot, 'samples');
  writeFileSync(path.join(dir, 'DGT-2027-027-specification-sheet-emailed-FICTIONAL.pdf'), emailedSpecificationPdf());
  writeFileSync(path.join(dir, 'emails', 'not-a-pdf-FICTIONAL.pdf'), 'This is a plain text file named like a PDF (fictional test data for JARVIS).\n');
  console.log('Sample files written.');
}
