# Email automation setup (Google Apps Script)

Sends payment confirmations (when you click Verify Payment) and renewal reminders (daily, 2 days before the end date)
from one StartupTN Workspace mailbox.

## 1. Create the mailbox
Create a normal Workspace user, e.g. **spaces@startuptn.in**. Sign in to Google as that user for steps 2-5.

## 2. Create the script
1. Go to script.google.com > New project. Name it "StartupTN Mailer".
2. Replace the contents of `Code.gs` with the file `apps-script/Code.gs` from this repo.
3. Project Settings > tick "Show appsscript.json manifest file in editor", then replace its contents with `apps-script/appsscript.json`.
4. Project Settings > Script Properties > add:
   - `MAIL_SECRET` = a long random string you make up (e.g. 30+ characters)
   - `FIREBASE_PROJECT_ID` = your Firebase project ID (same as `VITE_FIREBASE_PROJECT_ID`)
   - `FIREBASE_API_KEY` = same as `VITE_FIREBASE_API_KEY` (used to check that the sender is a signed-in admin)
   - `ADMIN_EMAILS` (optional) = comma-separated admin logins allowed to send, e.g. `dhivya@startuptn.in,other@startuptn.in`. Leave out to allow any signed-in admin.

## 3. Preview the email
Select `testPreview` in the editor toolbar and click Run. Approve the permission prompt. A sample payment email arrives in this mailbox.

## 4. Deploy the web app
Deploy > New deployment > type **Web app** > Execute as **Me** > Who has access **Anyone** > Deploy.
Copy the Web app URL (ends in `/exec`).
If "Anyone" is not offered, your Workspace admin has blocked it; tell me and we will use a Cloud Function instead.

## 5. Start the daily reminder
Select `installTriggers` and click Run (creates a 9 AM IST daily timer).

## 6. Connect the app
Add these two values in **Vercel > Project Settings > Environment Variables** (and in `.env.local` for local testing), then redeploy:
```
VITE_MAIL_WEBAPP_URL=<the /exec URL from step 4>
VITE_MAIL_SECRET=<the same MAIL_SECRET from step 2>
```
Until both are set, the app keeps using the manual email dialog.

## How it behaves
- Verify Payment (first payment or renewal) saves the record, then the script re-reads it from Firestore, checks the payment is really verified, and emails the address on that record. A repeat click never sends twice.
- If sending fails, the app tells you and opens the manual email dialog.
- The reminder timer skips members who have a pending renewal, were already reminded, or have exited.
- Editing the wording: change the text in `Code.gs`, then Deploy > Manage deployments > edit > New version.
- Daily limit: about 1,500 emails per Workspace account.

- The "Send now from workspace@" button in the app's email dialog (booking approvals, rejections, etc.) uses the same script, so every email goes out from the shared mailbox whichever admin is signed in. After changing `Code.gs`, redeploy: Deploy > Manage deployments > pencil > Version: New version > Deploy.

## Agreements (Issue agreement button)

1. In Google Drive create a folder, e.g. **StartupTN Agreements**, and upload `agreements/Short_Term_Agreement_TEMPLATE.docx` and `agreements/Sub_Lease_Agreement_TEMPLATE.docx` into it.
2. Add Script Property `AGREEMENTS_FOLDER_ID` = the folder ID (last part of the folder URL).
3. Replace `Code.gs` and `appsscript.json` (new scopes: Drive, Documents), **Run `setupAgreementTemplates`** once and authorise. It converts the two files into Google Docs and stores `TEMPLATE_SHORT_ID` / `TEMPLATE_LONG_ID`. (Optional check: run `testAgreementTemplates`.)
4. Deploy > Manage deployments > edit > **New version**.
5. In `Code.gs` check `AGREEMENT_DEFAULTS`: signatory, working hours (Clause 22) and termination notice (Clause 27).

To change agreement wording later, edit the two Google Docs (keep the `{{PLACEHOLDERS}}`).

## Smart Card check and signature uploads

1. Upload `agreements/data/smartcards.csv` into the same Drive folder as the templates.
2. Run `importSmartCards` once. It creates the Google Sheet "StartupTN Smart Cards" and stores `SMARTCARD_SHEET_ID`. To update the list later, paste new rows at the bottom of that Sheet (same 5 columns, no re-import).
3. Optional test: run `testSmartCard`.
4. Replace `Code.gs`, deploy a **New version**. Uploaded signatures and seals are stored in a "Signatures" subfolder of the agreements folder.
5. Paste the Joint Director's signature/seal image into the two Google Doc templates (left "For the Lessor / For StartupTN" column). The company's signature and seal are inserted automatically on the right.

## Agreement numbers and register
- Numbers follow the financial year (April-March): `STN/CW-ST/2026-27/001` (short-term), `STN/CW-SL/2026-27/001` (sub-lease). Counters restart each 1 April and are based on the agreement date.
- Every generated agreement adds a row to the Google Sheet **StartupTN Agreement Register**, created automatically in the agreements folder on first use (ID kept in `AGREEMENT_REGISTER_ID`).
- `appsscript.json` now also needs the Spreadsheets permission, so re-authorise when you run a function after pasting it.
