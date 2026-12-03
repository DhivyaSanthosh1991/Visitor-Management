// Tax invoices for co-working and hall bookings. The layout follows the Chennai co-working invoice template.
// The invoice number is reserved by the Apps Script (one running number per month, shared by all hubs and
// both kinds); everything else is built here and the PDF is drawn on demand from the saved invoice data.

export const INVOICE = {
  GST_PCT: 18,
  HOME_STATE_CODE: '33',          // Tamil Nadu: buyers with another state code are charged IGST
  HSN_SAC: '',                    // not on the template; fill in if the accounts team wants it printed
  seller: {
    name: 'Tamil Nadu Startup and Innovation Mission',
    tag: '(A Section 8 Company under the MSME Department, Government of Tamil Nadu)',
    address: ['No. 327, CMRL Building', '10th Floor, Anna Salai,', 'Nandanam, Chennai 600 035.'],
    gstin: '33AAICT5336R1ZQ',
    state: 'Tamil Nadu, Code : 33',
  },
  bank: {
    holder: 'Tamilnadu Startup and Innovation Mission',
    bank: 'HDFC Bank A/c-50100883055178',
    account: '50100883055178',
    branch: 'Chennai & HDFC0001861',
  },
};

// Short hub codes used in the invoice number: TAN/Co-CHN/Dec26001
export const HUB_CODES = {
  Chennai: 'CHN', Coimbatore: 'CBE', Erode: 'ERD', Hosur: 'HSR', Madurai: 'MDU', Salem: 'SLM',
  Thanjavur: 'TNJ', Thoothukudi: 'TUT', Tirunelveli: 'TVL', Trichy: 'TRY', Villupuram: 'VPM',
};
export const hubCode = (district) => HUB_CODES[district] || String(district || 'XXX').slice(0, 3).toUpperCase();
export const KIND_CODE = { cowork: 'Co', hall: 'Hall' };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthAbbr = (iso) => MON[parseInt(String(iso).slice(5, 7), 10) - 1] || '';
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 11-Nov-26
export const invDate = (iso) => (iso ? `${String(iso).slice(8, 10)}-${monthAbbr(iso)}-${String(iso).slice(2, 4)}` : '');
export const dmy = (iso) => (iso ? `${String(iso).slice(8, 10)} ${monthAbbr(iso)} ${String(iso).slice(0, 4)}` : '');

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const money = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const stateCodeOf = (gstin) => (/^\d{2}/.test(String(gstin || '').trim()) ? String(gstin).trim().slice(0, 2) : '');

// GST on a taxable amount: CGST + SGST for Tamil Nadu buyers, IGST for other states
export const taxFor = (taxable, gstin) => {
  const t = r2(taxable);
  const tax = r2(t * INVOICE.GST_PCT / 100);
  const sc = stateCodeOf(gstin);
  if (sc && sc !== INVOICE.HOME_STATE_CODE) return { taxable: t, cgst: 0, sgst: 0, igst: tax, total: r2(t + tax) };
  const c = r2(tax / 2);
  return { taxable: t, cgst: c, sgst: c, igst: 0, total: r2(t + 2 * c) };
};

// An amount paid that already includes 18% GST -> the taxable part
export const taxableFromGross = (gross) => r2((Number(gross) || 0) * 100 / (100 + INVOICE.GST_PCT));

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
const below1000 = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + below100(n % 100) : '') : below100(n));
export const rupeesInWords = (amount) => {
  const total = Math.round((Number(amount) || 0) * 100);
  let rs = Math.floor(total / 100); const ps = total % 100;
  const parts = [];
  const crore = Math.floor(rs / 10000000); rs %= 10000000;
  const lakh = Math.floor(rs / 100000); rs %= 100000;
  const thou = Math.floor(rs / 1000); rs %= 1000;
  if (crore) parts.push(below1000(crore) + ' Crore');
  if (lakh) parts.push(below100(lakh) + ' Lakh');
  if (thou) parts.push(below100(thou) + ' Thousand');
  if (rs) parts.push(below1000(rs));
  const words = parts.join(' ') || 'Zero';
  return `INR ${words}${ps ? ' and ' + below100(ps) + ' Paise' : ''} Only`;
};

// Builds the invoice record that is saved on the booking
export const buildInvoice = ({ no, kind, hub, bookingId, key, date, buyer, lines, paymentRef, issuedBy }) => {
  const taxable = r2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
  const t = taxFor(taxable, buyer.gstin);
  return {
    no, kind, hub, bookingId, key, date: date || todayIso(),
    buyer: { name: buyer.name || '', address: buyer.address || '', gstin: String(buyer.gstin || '').toUpperCase() },
    lines: lines.map(l => ({ title: l.title, details: l.details || [], amount: r2(l.amount) })),
    taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total,
    paymentRef: paymentRef || '', issuedBy: issuedBy || '', createdAt: new Date().toISOString(),
    emailed: false,
  };
};

export const invoiceFileName = (inv) => `Invoice_${String(inv.no).replace(/[\/\\]/g, '-')}.pdf`;

// Draws the invoice (A4). Returns the jsPDF document.
export const makeInvoicePdf = async (inv) => {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const S = INVOICE.seller;
  const X0 = 12, X1 = 198;
  const cols = [12, 22, 92, 114, 136, 158, 168, 198]; // Sl | Particulars | HSN | Qty | Rate | per | Amount
  const yTop = 16, yMid = 94, yHead = 104, yTotal = 225, yFoot = 233, yEnd = 286;

  doc.setLineWidth(0.25);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(0);
  doc.text('INVOICE', 105, 11, { align: 'center' });

  doc.rect(X0, yTop, X1 - X0, yEnd - yTop);
  // top block: dividers
  doc.line(116, yTop, 116, yMid);
  doc.line(157, yTop, 157, 43);
  doc.line(116, 31, 198, 31);
  doc.line(116, 43, 198, 43);
  doc.line(X0, 50, 116, 50);
  doc.line(X0, yMid, X1, yMid);
  doc.line(X0, yHead, X1, yHead);
  doc.line(X0, yTotal, X1, yTotal);
  doc.line(X0, yFoot, X1, yFoot);
  cols.slice(1, 7).forEach(x => doc.line(x, yMid, x, yFoot));

  // seller
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(S.name, 14, 21);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.text(S.tag, 14, 25);
  doc.setFontSize(8.5);
  S.address.forEach((l, i) => doc.text(l, 14, 29.5 + i * 4.3));
  doc.text(`GSTIN/UIN: ${S.gstin}`, 14, 29.5 + 3 * 4.3);
  doc.text(`State Name :  ${S.state}`, 14, 29.5 + 4 * 4.3);

  // buyer
  doc.setFontSize(8); doc.text('Buyer (Bill to)', 14, 55);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(doc.splitTextToSize(inv.buyer.name || '', 98).slice(0, 2), 14, 61);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  const nameLines = Math.min(2, doc.splitTextToSize(inv.buyer.name || '', 98).length);
  const addr = doc.splitTextToSize(inv.buyer.address || '', 98).slice(0, 5);
  let by = 61 + nameLines * 4.6 + 0.5;
  addr.forEach(l => { doc.text(l, 14, by); by += 4.4; });
  if (inv.buyer.gstin) { by += 1; doc.text(`GSTIN/UIN       :  ${inv.buyer.gstin}`, 14, by); }

  // right cells
  doc.setFontSize(8); doc.text('Invoice No.', 118, 20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(inv.no, 118, 26.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text('Dated', 159, 20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(invDate(inv.date), 159, 26.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  doc.text('Reference No. & Date.', 118, 35);
  if (inv.paymentRef) { doc.setFontSize(7.5); doc.text(doc.splitTextToSize(String(inv.paymentRef), 37).slice(0, 2), 118, 38.6); }
  doc.setFontSize(8); doc.text('Other References', 159, 35);
  doc.setFontSize(7.5); doc.text(doc.splitTextToSize(`Booking ID: ${inv.bookingId}`, 37).slice(0, 2), 159, 38.6);

  // table header
  doc.setFontSize(8); doc.setFont('helvetica', 'normal');
  doc.text('SI', 13.5, 99); doc.text('No.', 13.5, 102.3);
  doc.setFontSize(9);
  doc.text('Particulars', (cols[1] + cols[2]) / 2, 100, { align: 'center' });
  doc.text('HSN/SAC', (cols[2] + cols[3]) / 2, 100, { align: 'center' });
  doc.text('Quantity', (cols[3] + cols[4]) / 2, 100, { align: 'center' });
  doc.text('Rate', (cols[4] + cols[5]) / 2, 100, { align: 'center' });
  doc.text('per', (cols[5] + cols[6]) / 2, 100, { align: 'center' });
  doc.text('Amount', (cols[6] + cols[7]) / 2, 100, { align: 'center' });

  // body
  const right = X1 - 2;
  let y = yHead + 7;
  inv.lines.forEach((l, i) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(String(i + 1), 14, y);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text(l.title, cols[1] + 3, y);
    doc.text(money(l.amount), right, y, { align: 'right' });
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5);
    (l.details || []).forEach(d => {
      doc.splitTextToSize(String(d), cols[2] - cols[1] - 6).forEach(part => { y += 4.6; doc.text(part, cols[1] + 3, y); });
    });
    y += 7;
  });
  const taxRows = inv.igst ? [['IGST Payable', INVOICE.GST_PCT, inv.igst]] : [['CGST Payable', INVOICE.GST_PCT / 2, inv.cgst], ['SGST Payable', INVOICE.GST_PCT / 2, inv.sgst]];
  taxRows.forEach(([lab, pct, amt]) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text(lab, cols[1] + 3, y);
    doc.setFont('helvetica', 'italic'); doc.text(String(pct), cols[5] - 2, y, { align: 'right' }); doc.text('%', cols[5] + 2, y);
    doc.setFont('helvetica', 'bold'); doc.text(money(amt), right, y, { align: 'right' });
    y += 4.8;
  });

  // total
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text('Total', cols[2] - 3, yTotal + 5.6, { align: 'right' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`INR ${money(inv.total)}`, right, yTotal + 5.8, { align: 'right' });

  // words + bank
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text('Amount Chargeable (in words)', 14, yFoot + 4.5);
  doc.setFont('helvetica', 'italic'); doc.text('E. & O.E', right, yFoot + 4.5, { align: 'right' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text(doc.splitTextToSize(rupeesInWords(inv.total), 88), 14, yFoot + 11);
  const B = INVOICE.bank;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  doc.text("Company's Bank Details", 108, yFoot + 12);
  [['A/c Holder’s Name', B.holder], ['Bank Name', B.bank], ['A/c No.', B.account], ['Branch & IFS Code', B.branch]].forEach(([k, v], i) => {
    doc.setFont('helvetica', 'normal'); doc.text(k, 108, yFoot + 17 + i * 4.4);
    doc.text(':', 136, yFoot + 17 + i * 4.4);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text(v, 138, yFoot + 17 + i * 4.4); doc.setFontSize(8.5);
  });
  doc.line(105, yFoot + 36, X1, yFoot + 36);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text('for Tamilnadu Startup and Innovation Mission', 151.5, yFoot + 40.5, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text('Authorised Signatory', right, yEnd - 2, { align: 'right' });
  doc.setFontSize(9); doc.text('This is a Computer Generated Invoice', 105, yEnd + 6, { align: 'center' });
  return doc;
};

export const invoiceBase64 = async (inv) => {
  const doc = await makeInvoicePdf(inv);
  return doc.output('datauristring').split(',')[1];
};

export const downloadInvoice = async (inv) => {
  const doc = await makeInvoicePdf(inv);
  doc.save(invoiceFileName(inv));
};
