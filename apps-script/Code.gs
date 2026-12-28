/**
 * StartupTN Visitor Management - mailer (Google Apps Script)
 *
 * Sends from the Workspace account that deploys this script (e.g. spaces@startuptn.in).
 *  1. paymentConfirmation  - called by the app when the admin clicks "Verify Payment".
 *  2. sendRenewalReminders - daily timer: emails coworking members 2 days before their end date.
 *
 * Setup: see SETUP.md in this folder.
 * Script Properties required: MAIL_SECRET (same value as VITE_MAIL_SECRET), FIREBASE_PROJECT_ID.
 */

var BASE_URL = 'https://visitors.startuptn.in';
var LOGO_URL = BASE_URL + '/StartupTN_logo.png';
var SENDER_NAME = 'StartupTN Team';
var REMINDER_DAYS_BEFORE_END = 2;
var TZ = 'Asia/Kolkata';

/* ---------------- web app entry points ---------------- */

function doGet() {
  return json_({ ok: true, service: 'StartupTN mailer' });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('MAIL_SECRET');
    if (!secret || body.secret !== secret) return json_({ ok: false, error: 'unauthorised' });
    if (body.action === 'paymentConfirmation') return json_(paymentConfirmation_(body));
    if (body.action === 'adminEmail') return json_(adminEmail_(body));
    if (body.action === 'issueAgreement') return json_(issueAgreement_(body));
    if (body.action === 'sendSignedAgreement') return json_(sendSignedAgreement_(body));
    if (body.action === 'reserveInvoiceNo') return json_(reserveInvoiceNo_(body));
    if (body.action === 'sendInvoice') return json_(sendInvoice_(body));
    if (body.action === 'checkSmartCard') return json_(checkSmartCard_(body));
    if (body.action === 'uploadSignature') return json_(uploadSignature_(body));
    if (body.action === 'getSignatures') return json_(getSignatures_(body));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------------- 1. payment confirmation ---------------- */

function paymentConfirmation_(body) {
  var rec = getDoc_('coworking', body.firebaseId);
  if (!rec || rec.id !== body.id) return { ok: false, error: 'record not found' };

  // Never trust the browser: the record itself must show a verified payment.
  var p = rec.payment || {};
  if (rec.paymentStatus !== 'paid' || !p.verifiedOn) return { ok: false, error: 'payment is not verified in the record' };
  if (!rec.email) return { ok: false, error: 'no email on record' };

  var key = 'pc:' + rec.id + ':' + (rec.cycle || 1) + ':' + p.verifiedOn;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty(key)) return { ok: true, duplicate: true };

    var renewal = (rec.cycle || 1) > 1 && body.kind === 'renewal';
    var link = BASE_URL + '/?cowork=' + encodeURIComponent(rec.id);
    var rows = [
      ['Coworking ID', rec.id],
      ['Company', rec.company],
      ['District', rec.district || 'Chennai'],
      ['Seats', rec.seats + (rec.seatNos && rec.seatNos.length ? ' (' + rec.seatNos.join(', ') + ')' : '')],
      ['Period', fmtDate_(rec.startDate) + ' to ' + fmtDate_(rec.endDate)],
      ['Amount paid', '₹' + p.amount + (p.mode ? ' (' + p.mode + (p.reference ? ', Ref: ' + p.reference : '') + ')' : '')],
      ['Verified on', p.verifiedOn]
    ];
    var intro = renewal
      ? 'We have received and verified your renewal payment for coworking space at StartupTN. Your space is renewed for the new period below.'
      : 'We have received and verified your payment for coworking space at StartupTN. Your seats are now confirmed.';
    var steps = [
      'Add or confirm your member details using your Coworking ID here: <a href="' + link + '">' + link + '</a>',
      'We will send you a reminder ' + REMINDER_DAYS_BEFORE_END + ' days before your end date, where you can choose to renew or exit.',
      'Your invoice will be sent separately.'
    ];
    var subject = (renewal ? 'Renewal payment received' : 'Payment received') + ' – Coworking ID ' + rec.id + ' | StartupTN';
    send_(rec.email, subject, rec.name, intro, rows, steps,
      'Please keep your Coworking ID safe. You need it for member registration and every renewal.');
    props.setProperty(key, new Date().toISOString());
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- 1b. any admin email (booking approvals, rejections, etc.) ---------------- */

/**
 * Sends an email written by an admin in the app, always from this mailbox.
 * The caller must be signed in to the app: its Firebase ID token is verified with Google before anything is sent.
 * Optional Script Property ADMIN_EMAILS (comma-separated) limits it to those admin accounts.
 */
function adminEmail_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  var props = PropertiesService.getScriptProperties();
  var user = admin.user;

  var to = String(body.to || '').trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return { ok: false, error: 'invalid recipient address' };
  var subject = String(body.subject || '').slice(0, 250);
  var text = String(body.body || '');
  if (!subject || !text || text.length > 10000) return { ok: false, error: 'subject or message is empty or too long' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var dayKey = 'cap:' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var n = parseInt(props.getProperty(dayKey) || '0', 10);
    if (n >= 300) return { ok: false, error: 'daily sending limit reached' };
    sendPlain_(to, subject, text);
    props.setProperty(dayKey, String(n + 1));
  } finally { lock.releaseLock(); }
  return { ok: true, sentBy: user.email };
}

function sendPlain_(to, subject, text, attachments, cc) {
  // The app's templates already end with "Best regards, StartupTN Team"; the signature block replaces it.
  var cleaned = text.replace(/\s*(best regards|regards|thanks)[,!]?\s*\n\s*startuptn team\s*$/i, '').replace(/\s+$/, '');
  var htmlBody = esc_(cleaned).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>');
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;max-width:620px">' +
    '<div>' + htmlBody + '</div><p style="margin-top:14px">Best regards,</p>' + signatureHtml_() + '</div>';
  MailApp.sendEmail({ to: to, subject: subject, body: cleaned + '\n\nBest regards,\nStartupTN Team', htmlBody: html, name: SENDER_NAME, attachments: attachments || [], cc: cc || '' });
}

/* ---------------- 2. daily renewal reminders ---------------- */

/** Run once from the editor to create the daily 9 AM timer. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendRenewalReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendRenewalReminders').timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
}

function sendRenewalReminders() {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var list = queryDocs_('coworking', 'status', 'approved');
  var sent = 0;
  list.forEach(function (rec) {
    try {
      var paid = rec.paymentStatus === 'paid' || (rec.paymentStatus === undefined);
      if (!paid || rec.renewal || !rec.email || !rec.endDate) return;
      // A yearly booking paid month by month: remind before the paid-up date, not the booking end date
      var due = rec.endDate;
      var ptTo = rec.payment && rec.payment.periodTo;
      if (ptTo && /^\d{4}-\d{2}-\d{2}$/.test(ptTo) && ptTo < rec.endDate) due = ptTo;
      var instalment = due !== rec.endDate;
      var left = daysBetween_(today, due);
      if (left < 0 || left > REMINDER_DAYS_BEFORE_END) return;
      if (rec.reminderSentFor === due) return;
      var key = 'rm:' + rec.id + ':' + due;
      if (props.getProperty(key)) return;

      var link = BASE_URL + '/?cowork=' + encodeURIComponent(rec.id);
      var when = left === 0 ? (instalment ? 'is paid up to today' : 'ends today') : (instalment ? 'is paid up to ' : 'ends on ') + fmtDate_(due) + ' (' + left + ' day' + (left === 1 ? '' : 's') + ' left)';
      var intro = 'Your coworking space (Coworking ID ' + rec.id + ', ' + rec.seats + ' seats) ' + when + '.';
      var steps = instalment ? [
        'Please pay for the next month here (your security deposit is already with us, so no new deposit is needed): <a href="' + link + '">' + link + '</a>',
        'If you wish to leave, you can mark your exit on the same page and your security deposit will be refunded.'
      ] : [
        'To continue, confirm your renewal, update your members and make the payment here: <a href="' + link + '">' + link + '</a>',
        'If you do not wish to continue, you can mark your exit on the same page.'
      ];
      send_(rec.email, instalment ? 'Monthly payment due for your coworking space (paid up to ' + fmtDate_(due) + ') | StartupTN'
                                  : 'Your coworking space ends on ' + fmtDate_(due) + ' – renew or exit | StartupTN',
        rec.name, intro, [], steps, '');
      props.setProperty(key, new Date().toISOString());
      markReminderSent_(rec, today, due);
      sent++;
    } catch (err) {
      console.error('Reminder failed for ' + rec.id + ': ' + err);
    }
  });
  console.log('Reminders sent: ' + sent);
}

/* ---------------- email builder ---------------- */

function send_(to, subject, name, intro, rows, steps, closing) {
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;max-width:620px">' +
    '<p>Dear ' + esc_(name) + ',</p><p>' + intro + '</p>';
  if (rows.length) {
    html += '<table style="border-collapse:collapse;margin:8px 0 14px">';
    rows.forEach(function (r) {
      html += '<tr><td style="padding:4px 14px 4px 0;color:#6b7280">' + esc_(r[0]) + '</td><td style="padding:4px 0"><b>' + esc_(r[1]) + '</b></td></tr>';
    });
    html += '</table>';
  }
  if (steps.length) {
    html += '<p style="margin-bottom:4px"><b>Next steps</b></p><ol style="margin-top:0;padding-left:20px">';
    steps.forEach(function (s) { html += '<li>' + s + '</li>'; });
    html += '</ol>';
  }
  if (closing) html += '<p>' + esc_(closing) + '</p>';
  html += signatureHtml_() + '</div>';

  var text = html.replace(/<\/td><td[^>]*>/g, ': ').replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|li|tr)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  MailApp.sendEmail({ to: to, subject: subject, body: text, htmlBody: html, name: SENDER_NAME });
}

function signatureHtml_() {
  return '<table style="margin-top:18px;border-collapse:collapse"><tr>' +
    '<td style="padding-right:14px;vertical-align:middle"><img src="' + LOGO_URL + '" alt="StartupTN" width="110" style="display:block"></td>' +
    '<td style="border-left:2px solid #2B4C7E;padding-left:14px;font-size:13px;line-height:1.5">' +
    '<b style="font-size:15px;color:#2B4C7E">StartupTN Team</b><br>' +
    'Contact: 9444679254<br>' +
    'Website : <a href="https://www.startuptn.in">www.startuptn.in</a><br>' +
    'Bookings: <a href="' + BASE_URL + '">' + BASE_URL + '</a><br>' +
    '<span style="font-size:12px">CMRL HQ Campus, 10th Floor, Nandanam, Chennai - 35</span>' +
    '</td></tr></table>';
}

/* ---------------- Firestore REST helpers ---------------- */

function fsBase_() {
  var pid = PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID');
  if (!pid) throw new Error('FIREBASE_PROJECT_ID script property is not set');
  return 'https://firestore.googleapis.com/v1/projects/' + pid + '/databases/(default)/documents';
}

function fsFetch_(url, opts) {
  opts = opts || {};
  opts.muteHttpExceptions = true;
  opts.headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  var res = UrlFetchApp.fetch(url, opts);
  if (res.getResponseCode() === 401 || res.getResponseCode() === 403) {
    // Account has no IAM access to the Firebase project: fall back to the public Firestore rules.
    delete opts.headers;
    res = UrlFetchApp.fetch(url, opts);
  }
  if (res.getResponseCode() >= 300) throw new Error('Firestore ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText());
}

function getDoc_(collection, id) {
  if (!id) return null;
  var d = fsFetch_(fsBase_() + '/' + collection + '/' + encodeURIComponent(id));
  return fromDoc_(d);
}

function queryDocs_(collection, field, value) {
  var body = { structuredQuery: { from: [{ collectionId: collection }],
    where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } } } };
  var rows = fsFetch_(fsBase_() + ':runQuery', { method: 'post', contentType: 'application/json', payload: JSON.stringify(body) });
  return rows.filter(function (r) { return r.document; }).map(function (r) { return fromDoc_(r.document); });
}

function markReminderSent_(rec, today, due) {
  try {
    var url = fsBase_() + '/coworking/' + encodeURIComponent(rec.firebaseId) +
      '?updateMask.fieldPaths=reminderSentFor&updateMask.fieldPaths=reminderSentOn';
    fsFetch_(url, { method: 'patch', contentType: 'application/json', payload: JSON.stringify({ fields: {
      reminderSentFor: { stringValue: due || rec.endDate },
      reminderSentOn: { stringValue: Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy, HH:mm:ss') }
    } }) });
  } catch (err) { console.warn('Could not mark reminder in Firestore: ' + err); }
}

function fromDoc_(doc) {
  var out = fromFields_(doc.fields || {});
  out.firebaseId = doc.name.split('/').pop();
  return out;
}
function fromFields_(f) { var o = {}; Object.keys(f).forEach(function (k) { o[k] = fromValue_(f[k]); }); return o; }
function fromValue_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return fromFields_(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue_);
  return null;
}

/* ---------------- small utilities ---------------- */

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function esc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmtDate_(s) {
  if (!s) return '';
  var p = String(s).slice(0, 10).split('-');
  if (p.length !== 3) return s;
  var m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return parseInt(p[2], 10) + ' ' + m[parseInt(p[1], 10) - 1] + ' ' + p[0];
}
function daysBetween_(a, b) {
  var pa = a.split('-'), pb = String(b).slice(0, 10).split('-');
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

/** Run from the editor to preview the payment email in your own inbox (no data needed). */
function testPreview() {
  var me = Session.getActiveUser().getEmail();
  send_(me, 'TEST – Payment received – Coworking ID C-13112026-001 | StartupTN', 'Test Person',
    'We have received and verified your payment for coworking space at StartupTN. Your seats are now confirmed.',
    [['Coworking ID', 'C-13112026-001'], ['Company', 'Test Co'], ['Seats', '2'], ['Period', '1 Dec 2026 to 31 Dec 2026'], ['Amount paid', '₹5000 (UPI, Ref: TEST123)'], ['Verified on', '13/11/2026, 11:00:00']],
    ['Add or confirm your member details using your Coworking ID here: <a href="' + BASE_URL + '">' + BASE_URL + '</a>', 'We will send you a reminder 2 days before your end date, where you can choose to renew or exit.', 'Your invoice will be sent separately.'],
    'Please keep your Coworking ID safe. You need it for member registration and every renewal.');
}

/** Run from the editor to check the Firestore connection. Read the result under View > Logs (or Execution log). */
function testFirestore() {
  var props = PropertiesService.getScriptProperties();
  var pid = props.getProperty('FIREBASE_PROJECT_ID');
  console.log('FIREBASE_PROJECT_ID = ' + (pid ? '"' + pid + '"' : 'NOT SET (add it under Project Settings > Script Properties)'));
  console.log('MAIL_SECRET set: ' + !!props.getProperty('MAIL_SECRET') + ' | FIREBASE_API_KEY set: ' + !!props.getProperty('FIREBASE_API_KEY'));
  if (!pid) return;
  try {
    var rows = queryDocs_('coworking', 'status', 'approved');
    console.log('OK - read ' + rows.length + ' approved coworking record(s) from Firestore.');
    if (rows[0]) console.log('First record: ' + rows[0].id + ' (' + rows[0].company + ')');
  } catch (err) {
    console.log('FAILED: ' + err);
  }
}


/* ---------------- admin sign-in check (shared) ---------------- */

function verifyAdmin_(body) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = props.getProperty('FIREBASE_API_KEY');
  if (!apiKey) return { ok: false, error: 'FIREBASE_API_KEY script property is not set' };
  if (!body.idToken) return { ok: false, error: 'not signed in' };
  var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + apiKey, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ idToken: body.idToken })
  });
  if (res.getResponseCode() !== 200) return { ok: false, error: 'sign-in could not be verified' };
  var user = (JSON.parse(res.getContentText()).users || [])[0];
  if (!user || !user.email) return { ok: false, error: 'sign-in could not be verified' };
  var email = String(user.email).toLowerCase();
  // Hub managers (collection hubManagers, id = e-mail) may act on their own hub only. Not listed = full admin.
  var hub = null;
  try {
    var hm = getDoc_('hubManagers', email);
    if (hm && hm.hub) hub = hm.hub;
  } catch (err) {
    if (String(err.message).indexOf('Firestore 404') < 0) return { ok: false, error: 'could not check the admin role (' + String(err.message).slice(0, 120) + ')' };
  }
  var allowed = (props.getProperty('ADMIN_EMAILS') || '').toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  if (!hub && allowed.length && allowed.indexOf(email) < 0) return { ok: false, error: 'this admin account is not allowed' };
  return { ok: true, user: user, hub: hub };
}

/* ---------------- 3. agreements (PDF from Google Doc templates) ----------------
 * Script Properties used: AGREEMENTS_FOLDER_ID, TEMPLATE_SHORT_ID, TEMPLATE_LONG_ID  (run setupAgreementTemplates once)
 * The app sends the reviewed field values; this function refuses long agreements unless the security deposit is verified.
 */

var AGREEMENT_DEFAULTS = {
  LESSOR_NAME: 'Dr. Bhaskaran E',
  LESSOR_DESIGNATION: 'Joint Director',
  WORK_HOURS: 'from 9:00 am to 6:00 pm',   // CONFIRM: clause 22 (Access)
  NOTICE_PERIOD: '30 days'                  // CONFIRM: clause 27 (Termination notice)
};
/** Financial year label (April-March) of a date: 15 Nov 2026 -> "2026-27", 10 Feb 2027 -> "2026-27". */
function financialYear_(d) {
  var y = d.getFullYear(), start = d.getMonth() >= 3 ? y : y - 1;
  return start + '-' + String(start + 1).slice(-2);
}

var REGISTER_HEADERS = ['Agreement No.', 'Type', 'Agreement date', 'Generated on', 'Coworking ID', 'Company', 'District', 'Seat no(s)', 'Seats',
  'Start date', 'End date', 'Term', 'Amount (Rs., incl. GST) *', 'Security deposit (Rs.)', 'Signature & seal placed', 'Emailed to company', 'Issued by', 'PDF', 'DSC-signed copy sent'];

/** Adds one row per generated agreement to the "StartupTN Agreement Register" sheet (created on first use). */
function appendRegister_(v, type, rec, pdfFile, signed, by, emailRequested) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('AGREEMENT_REGISTER_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('StartupTN Agreement Register');
    DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(props.getProperty('AGREEMENTS_FOLDER_ID')));
    var h = ss.getSheets()[0]; h.setName('Register');
    h.getRange(1, 1, 1, REGISTER_HEADERS.length).setValues([REGISTER_HEADERS]).setFontWeight('bold').setBackground('#DBEAFE');
    h.setFrozenRows(1);
    h.getRange(1, 21).setValue('* short-term: total charges; sub-lease: monthly rent incl. GST');
    props.setProperty('AGREEMENT_REGISTER_ID', ss.getId());
  }
  ss.getSheets()[0].appendRow([
    v.AGREEMENT_NO, type === 'long' ? 'Sub-lease' : 'Short-term', v.AGREEMENT_DATE || '', Utilities.formatDate(new Date(), TZ, 'dd MMM yyyy HH:mm'),
    rec.id, v.COMPANY || rec.company, rec.district || 'Chennai', v.SEAT_NOS, v.SEAT_COUNT, v.START_DATE, v.END_DATE, v.DURATION || v.TERM_MONTHS,
    type === 'long' ? v.MONTHLY_TOTAL : v.TOTAL, type === 'long' ? v.DEPOSIT_AMOUNT : '', signed ? 'Yes' : 'No', emailRequested ? 'Yes' : 'No', by, pdfFile.getUrl()
  ]);
}

var AGREEMENT_PREFIX = { short: 'STN/CW-ST', long: 'STN/CW-SL' };
var ORDINALS = ['th', 'st', 'nd', 'rd'];

/** A sub-folder of the agreements folder, created the first time it is needed. */
function agreementSubfolder_(name) {
  var parent = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('AGREEMENTS_FOLDER_ID'));
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** Run ONCE from the Apps Script editor to sort the agreement PDFs already in the folder:
 *  "... - SIGNED.pdf" -> Signed Documents, other "Agreement - ....pdf" -> Unsigned Agreements.
 *  Templates, registers, Smart Card files and the sample are left where they are. */
function organiseAgreementFiles() {
  var parent = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('AGREEMENTS_FOLDER_ID'));
  var signed = agreementSubfolder_('Signed Documents'), unsigned = agreementSubfolder_('Unsigned Agreements');
  var it = parent.getFiles(), moved = 0;
  while (it.hasNext()) {
    var f = it.next(), n = f.getName();
    if (f.getMimeType() !== 'application/pdf' || n.indexOf('Agreement - ') !== 0) continue;
    f.moveTo(/ - SIGNED\.pdf$/i.test(n) ? signed : unsigned);
    moved++;
  }
  Logger.log('Moved ' + moved + ' file(s).');
}

function issueAgreement_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  var props = PropertiesService.getScriptProperties();
  var type = body.type === 'long' ? 'long' : 'short';
  var tplId = props.getProperty(type === 'long' ? 'TEMPLATE_LONG_ID' : 'TEMPLATE_SHORT_ID');
  var folderId = props.getProperty('AGREEMENTS_FOLDER_ID');
  if (!tplId || !folderId) return { ok: false, error: 'Agreement templates are not set up. Run setupAgreementTemplates() once in Apps Script.' };

  var rec = getDoc_('coworking', body.firebaseId);
  if (!rec) return { ok: false, error: 'booking not found' };
  if (rec.status !== 'approved') return { ok: false, error: 'the booking is not active' };
  // One agreement for every hub (between the Lessee and StartupTN Head Office). Hub managers: own hub only.
  var dist = rec.district || 'Chennai';
  if (admin.hub && admin.hub !== dist) return { ok: false, error: 'you can issue agreements for the ' + admin.hub + ' hub only' };
  if (type === 'long' && !(rec.deposit && rec.deposit.status === 'verified')) return { ok: false, error: 'security deposit is not verified yet' };

  var f = body.fields || {};
  var issued = f.AGREEMENT_DATE ? new Date(f.AGREEMENT_DATE + 'T00:00:00') : new Date();
  var day = issued.getDate();
  var suffix = (day % 100 >= 11 && day % 100 <= 13) ? 'th' : (ORDINALS[day % 10] || 'th');

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var copy, pdfFile, agreementNo;
  try {
    var yr = financialYear_(issued);   // financial year April-March, e.g. 2026-27
    var key = 'agr:' + type + ':' + yr;
    var n = parseInt(props.getProperty(key) || '0', 10) + 1;
    agreementNo = AGREEMENT_PREFIX[type] + '/' + yr + '/' + ('000' + n).slice(-3);

    var values = {};
    Object.keys(AGREEMENT_DEFAULTS).forEach(function (k) { values[k] = AGREEMENT_DEFAULTS[k]; });
    Object.keys(f).forEach(function (k) { values[k] = String(f[k] == null ? '' : f[k]); });
    values.AGREEMENT_NO = agreementNo;
    values.DAY = day + suffix;
    values.MONTH = Utilities.formatDate(issued, TZ, 'MMMM');
    values.YEAR = Utilities.formatDate(issued, TZ, 'yyyy');

    var folder = agreementSubfolder_('Unsigned Agreements');   // generated, waiting for the Joint Director's DSC
    var title = 'Agreement - ' + (values.COMPANY || rec.company) + ' - ' + rec.id + ' - ' + agreementNo.replace(/\//g, '-');
    copy = DriveApp.getFileById(tplId).makeCopy(title, folder);
    var doc = DocumentApp.openById(copy.getId());
    var parts = [doc.getBody(), doc.getHeader(), doc.getFooter()];
    Object.keys(values).forEach(function (k) {
      var pattern = '\\{\\{' + k + '\\}\\}';
      var rep = values[k].replace(/\$/g, '');
      parts.forEach(function (p) { if (p) p.replaceText(pattern, rep); });
    });
    var sig = body.useSignatures ? loadSignatureBlobs_(rec.id) : {};
    placeImage_(doc.getBody(), 'LESSEE_SIGNATURE', sig.signature, 130, 50);
    placeImage_(doc.getBody(), 'LESSEE_SEAL', sig.seal, 90, 90);
    var left = doc.getBody().getText().match(/\{\{[A-Z_]+\}\}/g);
    if (left && left.length) {
      doc.saveAndClose(); copy.setTrashed(true); copy = null;
      return { ok: false, error: 'Template fields left empty: ' + left.filter(function (x, i) { return left.indexOf(x) === i; }).join(', ') };
    }
    doc.saveAndClose();
    pdfFile = folder.createFile(copy.getAs('application/pdf')).setName(title + '.pdf');
    copy.setTrashed(true); copy = null;
    props.setProperty(key, String(n));
    try { appendRegister_(values, type, rec, pdfFile, !!(body.useSignatures && sig.signature && sig.seal), admin.user.email, !!(body.email && body.email.to)); } catch (regErr) { Logger.log('register: ' + regErr); }
  } catch (err) {
    if (copy) { try { copy.setTrashed(true); } catch (e2) {} }
    return { ok: false, error: String(err && err.message || err) };
  } finally { lock.releaseLock(); }

  var emailed = false, emailError = '';
  if (body.email && body.email.to) {
    try {
      var to = String(body.email.to).trim();
      if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) throw new Error('invalid recipient address');
      sendPlain_(to, String(body.email.subject || 'Agreement - StartupTN').slice(0, 250),
        String(body.email.body || '').replace(/\{\{AGREEMENT_NO\}\}/g, agreementNo), [pdfFile.getBlob()]);
      emailed = true;
    } catch (err) { emailError = String(err && err.message || err); }
  }
  return { ok: true, agreementNo: agreementNo, fileId: pdfFile.getId(), pdfUrl: pdfFile.getUrl(), emailed: emailed, emailError: emailError, issuedBy: admin.user.email };
}

/**
 * The Joint Director signs the generated PDF with the DSC (outside the app); the admin uploads the signed PDF here.
 * It is saved next to the original in Drive, marked in the Agreement Register, and emailed to the company.
 */
function sendSignedAgreement_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('AGREEMENTS_FOLDER_ID');
  if (!folderId) return { ok: false, error: 'AGREEMENTS_FOLDER_ID is not set' };
  var rec = getDoc_('coworking', body.firebaseId);
  if (!rec) return { ok: false, error: 'booking not found' };
  var dist = rec.district || 'Chennai';
  if (admin.hub && admin.hub !== dist) return { ok: false, error: 'you can handle agreements of the ' + admin.hub + ' hub only' };
  var ag = (rec.agreements || []).filter(function (a) { return a.no === body.agreementNo; })[0];
  if (!ag) return { ok: false, error: 'this agreement number is not on the booking' };

  var bytes;
  try { bytes = Utilities.base64Decode(String(body.pdfBase64 || '')); } catch (e) { return { ok: false, error: 'the file could not be read' }; }
  if (bytes.length < 1000) return { ok: false, error: 'the file is empty or too small' };
  if (bytes.length > 20 * 1024 * 1024) return { ok: false, error: 'the file is larger than 20 MB' };
  var head = String.fromCharCode(bytes[0] & 255, bytes[1] & 255, bytes[2] & 255, bytes[3] & 255, bytes[4] & 255);
  if (head !== '%PDF-') return { ok: false, error: 'this is not a PDF file' };
  var raw = Utilities.newBlob(bytes).getDataAsString('ISO-8859-1');
  var digitallySigned = /\/ByteRange\s*\[/.test(raw) && /\/Type\s*\/Sig\b|\/SubFilter\s*\//.test(raw);
  if (!digitallySigned && !body.allowUnsigned) return { ok: false, code: 'not_signed', error: 'This PDF does not seem to carry a digital signature (DSC).' };

  var base = 'Agreement - ' + (rec.company || '') + ' - ' + rec.id + ' - ' + String(ag.no).replace(/\//g, '-');
  try { if (ag.fileId) base = DriveApp.getFileById(ag.fileId).getName().replace(/\.pdf$/i, ''); } catch (e) {}
  var file = agreementSubfolder_('Signed Documents').createFile(Utilities.newBlob(bytes, 'application/pdf', base + ' - SIGNED.pdf'));

  var emailed = false, emailError = '';
  if (body.email && body.email.to) {
    try {
      var to = String(body.email.to).trim();
      if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) throw new Error('invalid recipient address');
      sendPlain_(to, String(body.email.subject || 'Signed agreement - StartupTN').slice(0, 250), String(body.email.body || '').replace(/\{\{AGREEMENT_NO\}\}/g, ag.no), [file.getBlob()]);
      emailed = true;
    } catch (err) { emailError = String(err && err.message || err); }
  }
  try {
    var id = props.getProperty('AGREEMENT_REGISTER_ID');
    if (id) {
      var sh = SpreadsheetApp.openById(id).getSheets()[0];
      if (!sh.getRange(1, 19).getValue()) sh.getRange(1, 19).setValue('DSC-signed copy sent').setFontWeight('bold').setBackground('#DBEAFE');
      var found = sh.createTextFinder(ag.no).matchEntireCell(true).findNext();
      if (found) {
        var row = found.getRow();
        sh.getRange(row, 19).setValue((digitallySigned ? 'Yes' : 'Unsigned copy') + ' - ' + Utilities.formatDate(new Date(), TZ, 'dd MMM yyyy HH:mm') + ' by ' + admin.user.email);
        if (emailed) sh.getRange(row, 16).setValue('Yes');
      }
    }
  } catch (regErr) { Logger.log('register: ' + regErr); }
  return { ok: true, fileId: file.getId(), pdfUrl: file.getUrl(), emailed: emailed, emailError: emailError, digitallySigned: digitallySigned, issuedBy: admin.user.email };
}

/**
 * Run ONCE from the editor after uploading the two .docx templates to your Drive folder.
 * 1. Create a Drive folder (e.g. "StartupTN Agreements") and upload Short_Term_Agreement_TEMPLATE.docx and Sub_Lease_Agreement_TEMPLATE.docx into it.
 * 2. Put the folder's ID (the last part of its URL) in Script Property AGREEMENTS_FOLDER_ID.
 * 3. Run this function. It converts the two files into editable Google Docs and stores their IDs.
 * (Manual alternative: open each .docx -> File -> Save as Google Docs -> put the new Doc IDs in TEMPLATE_SHORT_ID / TEMPLATE_LONG_ID.)
 */
function setupAgreementTemplates() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('AGREEMENTS_FOLDER_ID');
  if (!folderId) throw new Error('Set Script Property AGREEMENTS_FOLDER_ID first');
  var folder = DriveApp.getFolderById(folderId);
  [['Short_Term_Agreement_TEMPLATE', 'TEMPLATE_SHORT_ID'], ['Sub_Lease_Agreement_TEMPLATE', 'TEMPLATE_LONG_ID']].forEach(function (p) {
    var it = folder.getFilesByName(p[0] + '.docx');
    if (!it.hasNext()) throw new Error(p[0] + '.docx not found in the folder');
    var src = it.next();
    var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + src.getId() + '/copy?supportsAllDrives=true', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: JSON.stringify({ name: p[0] + ' (Google Doc)', mimeType: 'application/vnd.google-apps.document', parents: [folderId] })
    });
    if (res.getResponseCode() >= 300) throw new Error('Conversion failed for ' + p[0] + ': ' + res.getContentText().slice(0, 300));
    var id = JSON.parse(res.getContentText()).id;
    props.setProperty(p[1], id);
    Logger.log(p[1] + ' = ' + id);
  });
  Logger.log('Done. Templates are ready.');
}

/** Optional check: run from the editor to see which template placeholders exist. */
function testAgreementTemplates() {
  var props = PropertiesService.getScriptProperties();
  ['TEMPLATE_SHORT_ID', 'TEMPLATE_LONG_ID'].forEach(function (k) {
    var doc = DocumentApp.openById(props.getProperty(k));
    var m = doc.getBody().getText().match(/\{\{[A-Z_]+\}\}/g) || [];
    Logger.log(k + ': ' + m.filter(function (x, i) { return m.indexOf(x) === i; }).join(' '));
  });
}


/* ---------------- 4. Smart Card validation ----------------
 * Data: a Google Sheet (columns: Sl.no | Company Name / Name | District | Profile Type | SmartCard Number), Script Property SMARTCARD_SHEET_ID.
 * Create it once with importSmartCards() (reads smartcards.csv from the agreements folder); later just paste new rows into the Sheet.
 * Public action: returns only a verdict, never the registered name.
 */
var NAME_NOISE = { pvt: 1, private: 1, ltd: 1, limited: 1, llp: 1, opc: 1, inc: 1, incorporated: 1, co: 1, company: 1, corp: 1, corporation: 1, the: 1, and: 1 };
function normName_(s) {
  var t = String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(function (w) { return w && !NAME_NOISE[w]; });
  return t.join('');
}
function levenshtein_(a, b) {
  var m = a.length, n = b.length, prev = [], cur = [], i, j;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur[0] = i;
    for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    var tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}
function nameScore_(a, b) {
  var x = normName_(a), y = normName_(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  var longer = x.length >= y.length ? x : y, shorter = x.length >= y.length ? y : x;
  var score = 1 - levenshtein_(x, y) / longer.length;
  if (shorter.length >= 5 && longer.indexOf(shorter) >= 0) score = Math.max(score, 0.9);
  return score;
}

var SMARTCARD_MATCH = 0.8;

function checkSmartCard_(body) {
  var card = String(body.card || '').trim().toUpperCase().replace(/\s+/g, '');
  var name = String(body.name || '').trim();
  if (!/^STN\d{4,7}$/.test(card)) return { ok: true, status: 'notfound', reason: 'format' };
  if (!name) return { ok: false, error: 'company name missing' };
  // The check is public (the booking forms use it while the person types), so limit how often it can be called
  var cache = CacheService.getScriptCache();
  var rk = 'sc:' + Math.floor(Date.now() / 60000);
  var used = parseInt(cache.get(rk), 10) || 0;
  if (used >= 150) return { ok: false, error: 'busy, try again in a minute' };
  cache.put(rk, String(used + 1), 120);
  var id = PropertiesService.getScriptProperties().getProperty('SMARTCARD_SHEET_ID');
  if (!id) return { ok: false, error: 'SMARTCARD_SHEET_ID script property is not set' };
  var sh = SpreadsheetApp.openById(id).getSheets()[0];
  var last = sh.getLastRow();
  if (last < 2) return { ok: false, error: 'smart card sheet is empty' };
  var hit = sh.getRange(2, 5, last - 1, 1).createTextFinder(card).matchEntireCell(true).findNext();
  if (!hit) return { ok: true, status: 'notfound' };
  var registered = String(sh.getRange(hit.getRow(), 2).getValue());
  var score = nameScore_(name, registered);
  var verified = score >= SMARTCARD_MATCH;
  // Column D of the sheet says "DPIIT Startup" or "Non DPIIT Startup"; only DPIIT startups get the concession
  var kind = String(sh.getRange(hit.getRow(), 4).getValue());
  var out = { ok: true, status: verified ? 'verified' : 'mismatch', score: Math.round(score * 100) };
  if (verified) out.dpiit = !/^\s*non/i.test(kind);
  return out;
}

/** Run once: builds the Smart Card Sheet from smartcards.csv (in the agreements Drive folder). */
function importSmartCards() {
  var props = PropertiesService.getScriptProperties();
  var folder = DriveApp.getFolderById(props.getProperty('AGREEMENTS_FOLDER_ID'));
  var it = folder.getFilesByName('smartcards.csv');
  if (!it.hasNext()) throw new Error('smartcards.csv not found in the agreements folder');
  var rows = Utilities.parseCsv(it.next().getBlob().getDataAsString('UTF-8'));
  var ss = SpreadsheetApp.create('StartupTN Smart Cards');
  var sh = ss.getSheets()[0];
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 5, rows.length, 1).setNumberFormat('@');
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  props.setProperty('SMARTCARD_SHEET_ID', ss.getId());
  Logger.log('Imported ' + (rows.length - 1) + ' smart cards. SMARTCARD_SHEET_ID = ' + ss.getId());
}

/** Optional test from the editor. */
function testSmartCard() {
  Logger.log(JSON.stringify(checkSmartCard_({ card: 'STN14637', name: 'Ilango Veni Global' })));
  Logger.log(JSON.stringify(checkSmartCard_({ card: 'STN14637', name: 'Some Other Company' })));
}

/* ---------------- 5. Lessee signature & seal uploads ---------------- */

function sigFolder_() {
  var parent = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('AGREEMENTS_FOLDER_ID'));
  var it = parent.getFoldersByName('Signatures');
  return it.hasNext() ? it.next() : parent.createFolder('Signatures');
}

function uploadSignature_(body) {
  var kind = body.kind === 'seal' ? 'seal' : (body.kind === 'signature' ? 'signature' : '');
  if (!kind) return { ok: false, error: 'invalid kind' };
  var m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+\/=]+)$/.exec(String(body.dataUrl || ''));
  if (!m) return { ok: false, error: 'please upload a PNG or JPG image' };
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 700 * 1024) return { ok: false, error: 'image is too large' };
  var rec = getDoc_('coworking', body.firebaseId);
  if (!rec || rec.id !== body.id || rec.status !== 'approved') return { ok: false, error: 'booking not found or not active' };
  var folder = sigFolder_();
  var name = rec.id + '__' + kind;
  var old = folder.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(Utilities.newBlob(bytes, 'image/' + m[1], name));
  return { ok: true };
}

function loadSignatureBlobs_(id) {
  var folder = sigFolder_(), out = {};
  ['signature', 'seal'].forEach(function (k) {
    var it = folder.getFilesByName(id + '__' + k);
    if (it.hasNext()) out[k] = it.next().getBlob();
  });
  return out;
}

function getSignatures_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  var rec = getDoc_('coworking', body.firebaseId);
  if (!rec) return { ok: false, error: 'booking not found' };
  var b = loadSignatureBlobs_(rec.id), out = { ok: true };
  ['signature', 'seal'].forEach(function (k) {
    out[k] = b[k] ? 'data:' + b[k].getContentType() + ';base64,' + Utilities.base64Encode(b[k].getBytes()) : null;
  });
  return out;
}

/** Replaces {{TOKEN}} in the document by the image (scaled to fit maxW x maxH points), or by nothing when there is no image. */
function placeImage_(body, token, blob, maxW, maxH) {
  var pattern = '\\{\\{' + token + '\\}\\}';
  var r = body.findText(pattern);
  while (r) {
    var t = r.getElement().asText();
    t.deleteText(r.getStartOffset(), r.getEndOffsetInclusive());
    if (blob) {
      var p = t.getParent().asParagraph();
      var img = p.insertInlineImage(p.getChildIndex(t) + 1, blob);
      var w = img.getWidth(), h = img.getHeight(), k = Math.min(maxW / w, maxH / h, 1);
      img.setWidth(Math.round(w * k)).setHeight(Math.round(h * k));
    }
    r = body.findText(pattern);
  }
}


/* ---------------- 4. invoices ----------------
 * reserveInvoiceNo : gives the next running number for the month, e.g. TAN/Co-CHN/Dec26001, TAN/Hall-CBE/Dec26002.
 *                    One counter per month shared by every hub and both kinds (Co = co-working, Hall = hall booking).
 *                    The same key (booking + purpose) always returns the same number, so a retry never burns a number.
 * sendInvoice      : e-mails the invoice PDF (drawn by the app) to the registered address and adds a row to the
 *                    'StartupTN Invoice Register' Google Sheet (created automatically on the first invoice; its ID is
 *                    kept in the INVOICE_REGISTER_ID script property, and it is put in the agreements folder if one is set).
 */
function reserveInvoiceNo_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  if (admin.hub) return { ok: false, error: 'only the admin can generate invoices' };
  var proforma = body.kind === 'proforma';
  var kind = body.kind === 'hall' ? 'Hall' : 'Co';
  var hub = String(body.hub || '');
  if (admin.hub && admin.hub !== hub) return { ok: false, error: 'you can raise invoices of the ' + admin.hub + ' hub only' };
  if (!proforma && !/^[A-Z]{2,4}$/.test(String(body.hubCode || ''))) return { ok: false, error: 'invalid hub code' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) return { ok: false, error: 'invalid invoice date' };
  var key = String(body.key || '');
  if (!key) return { ok: false, error: 'missing invoice key' };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ym = body.date.slice(0, 7);
  var mon = MON[parseInt(body.date.slice(5, 7), 10) - 1];
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var props = PropertiesService.getScriptProperties();
    var kk = 'invkey:' + key;
    var no = props.getProperty(kk);
    if (no) return { ok: true, no: no, reused: true };
    var ck = 'invseq:' + ym;
    if (proforma) {
      // Proforma invoices: their own series for the financial year (April - March), e.g. Prof-005/26-27
      var yy = parseInt(body.date.slice(0, 4), 10), mm = parseInt(body.date.slice(5, 7), 10);
      var fy0 = mm >= 4 ? yy : yy - 1;
      var fy = String(fy0).slice(2) + '-' + String(fy0 + 1).slice(2);
      ck = 'profseq:' + fy;
      var pseq = (parseInt(props.getProperty(ck), 10) || 0) + 1;
      no = 'Prof-' + ('00' + pseq).slice(-3) + '/' + fy;
      props.setProperty(ck, String(pseq));
      props.setProperty(kk, no);
      return { ok: true, no: no, reused: false };
    }
    var seq = (parseInt(props.getProperty(ck), 10) || 0) + 1;
    if (body.date >= '2027-01-01') {
      // From January 2027: one running series for hall bookings and co-working, e.g. Co-CHN/JAN27001
      no = 'Co-' + body.hubCode + '/' + mon.toUpperCase() + body.date.slice(2, 4) + ('00' + seq).slice(-3);
    } else {
      no = 'TAN/' + kind + '-' + body.hubCode + '/' + mon + body.date.slice(2, 4) + ('00' + seq).slice(-3);
    }
    props.setProperty(ck, String(seq));
    props.setProperty(kk, no);
    return { ok: true, no: no, reused: false };
  } finally { lock.releaseLock(); }
}

function sendInvoice_(body) {
  var admin = verifyAdmin_(body);
  if (!admin.ok) return admin;
  if (admin.hub) return { ok: false, error: 'only the admin can send invoices' };
  var coll = body.collection === 'bookings' ? 'bookings' : 'coworking';
  var rec = getDoc_(coll, body.firebaseId);
  if (!rec) return { ok: false, error: 'booking not found' };
  var dist = rec.district || 'Chennai';
  if (admin.hub && admin.hub !== dist) return { ok: false, error: 'you can handle invoices of the ' + admin.hub + ' hub only' };
  var inv = (rec.invoices || []).filter(function (i) { return i.no === body.invoiceNo; })[0];
  if (!inv) return { ok: false, error: 'this invoice number is not saved on the booking' };
  var to = String(body.to || rec.email || '').trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return { ok: false, error: 'invalid recipient address' };
  var bytes;
  try { bytes = Utilities.base64Decode(String(body.pdfBase64 || '')); } catch (e) { return { ok: false, error: 'the PDF could not be read' }; }
  if (bytes.length < 1000 || bytes.length > 5 * 1024 * 1024) return { ok: false, error: 'the PDF size is not valid' };
  if (String.fromCharCode(bytes[0] & 255, bytes[1] & 255, bytes[2] & 255, bytes[3] & 255) !== '%PDF') return { ok: false, error: 'this is not a PDF file' };
  var blob = Utilities.newBlob(bytes, 'application/pdf', 'Invoice ' + String(inv.no).replace(/\//g, '-') + '.pdf');
  var subject = String(body.subject || ('Invoice ' + inv.no + ' - StartupTN')).slice(0, 250);
  var text = String(body.body || '').replace(/\{\{INVOICE_NO\}\}/g, inv.no);
  // Every invoice e-mail is copied to the admin mailbox (change it with the script property INVOICE_CC; several addresses separated by commas)
  var cc = (PropertiesService.getScriptProperties().getProperty('INVOICE_CC') || 'admin@startuptn.in').split(',')
    .map(function (x) { return x.trim(); }).filter(function (x) { return x && x.toLowerCase() !== to.toLowerCase(); }).join(',');
  sendPlain_(to, subject, text, [blob], cc);

  var registerUrl = '';
  try {
    var sh = invoiceRegister_();
    // Service details for the register: line 1 of the invoice = what, line 2 = date / period (seat period or hall date and time)
    var l0 = (inv.lines && inv.lines[0]) || {}, d0 = l0.details || [];
    var service = { what: [l0.title || '', d0[0] || ''].filter(String).join(' - '), period: d0[1] || '' };
    registerUrl = sh.getParent().getUrl();
    if (!body.resend && !sh.createTextFinder(inv.no).matchEntireCell(true).findNext()) {
      sh.appendRow([inv.no, inv.date, inv.hub, (inv.docType === 'proforma' ? 'Proforma - ' : '') + (inv.kind === 'hall' ? 'Hall booking' : 'Co-working'), inv.bookingId, inv.buyer && inv.buyer.name, inv.buyer && inv.buyer.gstin,
        inv.taxable, inv.cgst, inv.sgst, inv.igst, inv.total, to, admin.user.email,
        service.period, service.what, inv.gross, inv.discount || 0, inv.paymentRef || '']);
    }
  } catch (regErr) { Logger.log('invoice register: ' + regErr); }
  return { ok: true, to: to, registerUrl: registerUrl };
}

/** The invoice register sheet: opened from INVOICE_REGISTER_ID, or created the first time. */
function invoiceRegister_() {
  var props = PropertiesService.getScriptProperties();
  var rid = props.getProperty('INVOICE_REGISTER_ID');
  var ss;
  if (rid) ss = SpreadsheetApp.openById(rid);
  else {
    ss = SpreadsheetApp.create('StartupTN Invoice Register');
    props.setProperty('INVOICE_REGISTER_ID', ss.getId());
    var folderId = props.getProperty('AGREEMENTS_FOLDER_ID');
    if (folderId) { try { DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(folderId)); } catch (e) { Logger.log('move register: ' + e); } }
  }
  var sh = ss.getSheets()[0];
  // Columns added later: service period etc. (also added to a register that already exists)
  if (sh.getRange(1, 1).getValue() && !sh.getRange(1, 15).getValue()) {
    sh.getRange(1, 15, 1, 5).setValues([['Service date / period', 'Service', 'Charge before discount (INR)', 'Discount (INR)', 'Payment ref']]).setFontWeight('bold').setBackground('#DBEAFE');
  }
  if (!sh.getRange(1, 1).getValue()) {
    sh.getRange(1, 1, 1, 19).setValues([['Invoice No', 'Date', 'Hub', 'Type', 'Booking ID', 'Buyer', 'GSTIN', 'Taxable (INR)', 'CGST', 'SGST', 'IGST', 'Total (INR)', 'Emailed to', 'Issued by', 'Service date / period', 'Service', 'Charge before discount (INR)', 'Discount (INR)', 'Payment ref']]).setFontWeight('bold').setBackground('#DBEAFE');
    sh.setFrozenRows(1);
  }
  return sh;
}
