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

## From January 2027
- Invoice numbers: one running series for hall bookings and co-working, per month and per hub code: Co-CHN/JAN27001, Co-CBE/JAN27002, ... resets each month (FEB27001). December 2026 keeps the old TAN/... format. Proforma numbers are unchanged.
- Only the admin can generate, resend or send invoices and proformas (buttons are hidden for hub managers, and Code.gs refuses hub-manager requests). Hub managers only record the payment details.
- Admin sees a highlighted "Generate invoice" tag on co-working companies and hall groups whose paid booking has no invoice yet (only bookings paid / held on or after 1 Jan 2027). Also a filter box (co-working) and a status option (hall).
- Redeploy Code.gs as a NEW VERSION.

## Second admin login (admin@startuptn.in)
Firebase console > Authentication > Users > Add user (email + password). Anyone who is not listed in the hubManagers collection is a full admin.

## Hall booking payment and register columns
- Approved hall bookings have "Record payment" (amount incl. GST, date, mode, reference, Smart Card discount). Hub managers can record it; only the admin generates the invoice, whose dialog is pre-filled from the payment. From 1 Jan 2027 the "Generate invoice" flag for halls appears only after the payment is recorded.
- Invoice register sheet gets 5 more columns at the end: Service date / period, Service, Charge before discount, Discount, Payment ref (added automatically to the existing sheet on the next invoice).

## Invoices are never sent automatically
Verifying or recording a payment no longer creates or emails an invoice. The admin opens the card's "Generate invoice" button, checks the details and presses "Generate & send invoice"; only then is the number reserved and the PDF emailed.

## Back-dated payments and split / adjusted deposit
Pencil (edit) on a co-working card > "Payment, cycle & renewal history (advanced)": current cycle now has "Payment covers from / to", and there is a new "Security deposit" block (status, total received, received-on date, mode, reference(s), note). Nothing is emailed when saving.

## Agreement folders
New agreements are saved in "Unsigned Agreements"; DSC-signed uploads go to "Signed Documents" (both inside the agreements folder, created automatically). Run organiseAgreementFiles() once in Apps Script to sort the existing PDFs.

## Payment page: amount and deposit
The customer's payment step shows seats x tariff + 18% GST per month and, for bookings over 3 months, the refundable deposit (2 months' rent, no GST), with "Use" buttons. A long booking defaults to paying month 1. The deposit can be entered with the rent (same reference, or its own) and appears on the card as submitted for the admin to verify. Tariff: Chennai and Coimbatore Rs. 5,000 per seat per month, other hubs Rs. 3,000; Smart Card (DPIIT) 20% off.

## Short payment and queries
- The admin verify window shows rent due (monthly rent + GST x months of the period), the amount received and any shortfall. Buttons: "Part payment: ask for the balance" (client then pays only the balance; the amounts and references are added together) and "Raise a query: does not match the bank credit" (client corrects and resubmits). Both email the client and leave the record as awaiting payment, with the query shown on the admin card and a "Payment pending" box on the client page. Answered queries are kept in the record (queries list).
- A deposit received that is less than 2 months' rent: "Part payment: ask balance" next to Verify Deposit; the client page then shows the deposit balance to pay.

## Visitor entry by hub (28 Dec 2026)
- Visitor form (public and admin) now asks "Hub / District". Saved as `district` on the visitor.
- Old visitors without a district are shown under Chennai.
- Admin sees all visitors with hub chips (counts) and a Hub column; export names the hub.
- Hub managers now have a Visitors tab showing only their hub (no delete).
- Hub links: `https://visitors.startuptn.in/?hub=Coimbatore` opens the visitor form with the hub fixed. QR PNGs are in `public/qr/` (one per hub) and downloadable from Visitors > "Visitor links and QR codes".
- Note: hub scoping is in the screen only; Firestore rules are not yet restricting hubs.
- Fix: hub managers were redirected away from the Visitors tab; now allowed.
- Client portal summary now shows the contact person (name, designation) under the company.
- Client portal summary now shows the contact person (name, designation) under the company.

## Yearly booking, monthly payment, deposit refund (28 Dec 2026)
- A booking can run for the full year; the rent is paid month by month. "Paid up to" = end of the latest verified payment period (`payment.periodTo`). While it is before the booking end date:
  - the reminder email (daily timer + admin button) and the Renewal flag follow the paid-up-to date, not the booking end;
  - the client sees "Your next monthly payment is due soon", pays the next month only (no new deposit), and the booking dates do not change;
  - the invoice dialog and invoice use the payment period (e.g. 1 month) and not the whole booking.
- Exit (by client or by admin "Mark Exited") with a deposit held marks it "Deposit refund pending". Admin clicks "Record refund" (amount, date, mode, reference) on the exited card.
- Needs Code.gs redeployed as a New version (reminder emails). Hub managers see the same.

- Members screen, its export and the dashboard member counts include only members of approved (or later exited) bookings; members of requests waiting for approval are hidden until approved.
- Members screen lists only companies with an approved (or later exited) booking; pending/rejected requests stay in the Coworking tab.
- Hub managers now see their own hub's visitors (they were being cleared on login). Members list: active companies first, then exited.

## Visitor dates and calendar (30 Dec 2026)
- Fixed the date filter: older visitors were saved with the browser's own date format (28/12/2026, 12/28/2026, 2026-12-23), and entries in other formats slipped through the filter. All formats are now read; new visitors also store visitDate (YYYY-MM-DD). The list is newest first.
- Admin/hub Visitors tab: collapsed '📅 Visitor calendar' (month grid with a count per day, click a day to list it; Today / Yesterday / Whole month shortcuts). Follows the hub chip.

## dd/mm/yyyy date fields (30 Dec 2026)
- Every date box in the portal and admin screens is now a dd/mm/yyyy field: type digits only, slashes are added automatically (e.g. 30122026 becomes 30/12/2026). The 📅 icon still opens a calendar picker. Dates outside the allowed range turn red and are not accepted.
- New visitors are saved with the date as dd/mm/yyyy. Component: src/DateInput.jsx.
- Visitors tab: the calendar is always open and large; the visitor list stays blank until a date (or a search) is chosen.
- Visitor calendar: month and year are drop-downs (type to jump); Today/Yesterday open their month.
- Visitors list shows 20 per page with Previous / Next and page numbers (top and bottom); resets to page 1 when the date, search or hub changes. Export still downloads every match.

## Renewals for more than 3 months (30 Dec 2026)
- A renewal term over 3 months (e.g. 12 months) now works like a new long booking: the payment period defaults to the first month only, the amount shown is one month's rent + GST, and the deposit (2 months' rent, no GST, based on the renewal seats) can be entered with the first month, or paid from the deposit card, if the company has no deposit yet. The deposit shows on the admin card for verification as usual.
- After verification the booking runs for the full term and the rent follows monthly (paid-up-to and reminders).
- Client portal: while a long renewal's rent payment is not yet submitted, the deposit is asked only inside the payment step (no separate deposit card above it). Admin card: red 'DEPOSIT PENDING' / 'DEPOSIT BALANCE PENDING' flag (amber 'DEPOSIT TO VERIFY') for long bookings and renewals until the deposit is verified. Issue agreement already refuses a long (over 3 months) agreement until the deposit is verified; short terms issue the short-term agreement.

## Date of payment and view-only steps (30 Dec 2026)
- Client payment form (rent, renewal, separate deposit) has a required 'Date of payment' (dd/mm/yyyy, not after today), saved as payment.paidOn. Shown on the admin card ('paid on'), in the verify dialog and editable in the admin edit form.
- Client page: the Registered / Approval / Payment / Members boxes open a view-only summary once that stage is complete (click again or the cross to close). Payment shows the current and earlier cycles with dates; nothing can be edited there.
- Rent payment form: optional 'Deposit paid on' date when the deposit was paid on a different day from the rent (otherwise the rent date is used).

## One link and one QR per hub (30 Dec 2026)
- /?hub=Coimbatore opens the StartupTN home page (with a '📍 StartupTN Coimbatore Hub' badge). The visitor, hall booking and co-working registration forms all have Coimbatore already selected.
- Admin Visitors > 'Hub links and QR codes': one link per hub with Copy link and Download QR. 11 QR PNGs in public/qr (StartupTN-QR-<Hub>.png). The earlier visitor QR codes still work (same link).
- Security deposit is always 2 months at the full seat rate (the Smart Card 20% rent discount does not reduce the deposit). Deposits already submitted keep their recorded due amount.
