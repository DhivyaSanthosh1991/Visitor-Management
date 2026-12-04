# Invoices - setup notes

1. Apps Script: paste the new `apps-script/Code.gs` and **Deploy > Manage deployments > Edit > New version** (the web app URL stays the same).
2. Invoice register: nothing to set up. The first invoice creates a Google Sheet called **StartupTN Invoice Register** in the workspace account's Drive (inside the agreements folder if one is set) and every invoice is added as a row (number, date, hub, buyer, GSTIN, taxable, CGST/SGST/IGST, total). Its ID is kept in the script property `INVOICE_REGISTER_ID`.
3. Numbers: `TAN/Co-CHN/Dec26001` for co-working, `TAN/Hall-CBE/Dec26002` for halls (month, 2-digit year, 3-digit running number). One running number per month for all hubs and both kinds; it starts again at 001 each month. The counter is kept in the Apps Script (Script properties `invseq:YYYY-MM`), so two admins can never get the same number.
4. Every invoice email is copied to admin@startuptn.in (change with the script property `INVOICE_CC`).
5. Hub codes are in `src/invoice.js` (`HUB_CODES`). Seller and bank details are in `INVOICE` in the same file (printed on every invoice). `HSN_SAC` is blank as on the template.
6. When invoices are made: co-working - automatically when a rent payment (first or renewal) is verified or recorded. The amount paid is taken as including 18% GST. The security deposit is refundable and carries no GST, so it gets no tax invoice; hall - the admin enters the charge with "Generate invoice" on an approved booking. Each invoice is saved on the booking, e-mailed as a PDF to the registered address, and can be downloaded from the "Invoice" tab (Booking ID + registered email) or from the co-working portal.

## Smart Card discount and proforma invoices
- The verify-payment box and the offline-payment prompt have a "Smart Card discount (₹, before GST)" field. It is suggested as 20% of the rent when the Smart Card is verified, and can be changed or left blank. It can also be edited later under Edit > Payment, cycle & renewal history. The tax invoice then shows the rent, "Less: DISCOUNT ALLOWED 20 %", SGST, CGST (as in the APK Chemicals invoice).
- Proforma invoices: the "📄 Proforma invoice" button on a co-working card, and "📄 Proforma" on a pending or approved hall booking. Numbering is its own series per financial year, e.g. `Prof-005/26-27` (restarts each 1 April). Layout follows the TNSDC proforma. The due date defaults to 7 days (`dueDays` in `src/invoice.js`). Terms, bank branch and SAC 998596 are in the `INVOICE` block of `src/invoice.js`.
- A proforma is saved on the booking like an invoice, emailed (with the copy to admin) and downloadable with the Booking ID; it is marked "Proforma" in all lists. It is not a tax invoice: the tax invoice is still raised when the payment is verified.

## Smart Card check
- Smart Card number is checked live on the hall and co-working forms (DPIIT / non-DPIIT / not found). Concession applies only to verified DPIIT cards. Older records show "not verified": press "Check now".
- Redeploy Code.gs as a NEW VERSION.

## Co-working invoice dialog and part payments
- Co-working "Generate invoice" opens the same dialog as halls (prefilled from the verified payment, discount and reference(s) when paid).
- A payment made in parts: enter every reference number in the one Reference field, separated by commas. Each is checked for duplicates and all appear on the invoice.
