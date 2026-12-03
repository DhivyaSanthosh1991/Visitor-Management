// Calls the Google Apps Script web app (apps-script/Code.gs) that sends mail from the StartupTN Workspace mailbox.
// Set VITE_MAIL_WEBAPP_URL and VITE_MAIL_SECRET (in .env.local and in Vercel). If they are not set,
// the app falls back to the existing admin email dialog.
import { auth } from './firebase';
const URL_ = import.meta.env.VITE_MAIL_WEBAPP_URL;
const SECRET = import.meta.env.VITE_MAIL_SECRET;

export const mailEnabled = !!(URL_ && SECRET);

// kind: 'first' (first payment) or 'renewal'
export const sendPaymentConfirmation = async (c, kind) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const res = await fetch(URL_, {
      method: 'POST',
      // text/plain avoids a CORS preflight, which Apps Script web apps do not answer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'paymentConfirmation', firebaseId: c.firebaseId, id: c.id, kind }),
    });
    const data = await res.json();
    return data && data.ok ? { ok: true, duplicate: !!data.duplicate } : { ok: false, error: (data && data.error) || 'unknown error' };
  } catch (err) {
    return { ok: false, error: err.message || 'network error' };
  }
};

// Any admin-written email (booking approval/rejection, payment rejection, ...), sent from the shared mailbox
// no matter which admin is signed in. The script verifies the admin's sign-in token before sending.
export const sendAdminEmail = async ({ to, subject, body }) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: 'please sign in again' };
    const idToken = await user.getIdToken();
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'adminEmail', idToken, to, subject, body }),
    });
    const data = await res.json();
    return data && data.ok ? { ok: true } : { ok: false, error: (data && data.error) || 'unknown error' };
  } catch (err) {
    return { ok: false, error: err.message || 'network error' };
  }
};

// Generates the agreement PDF (from the Google Doc template) in Drive, optionally emails it. Admin only.
export const issueAgreement = async ({ firebaseId, type, fields, email, useSignatures }) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: 'please sign in again' };
    const idToken = await user.getIdToken();
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'issueAgreement', idToken, firebaseId, type, fields, email: email || null, useSignatures: !!useSignatures }),
    });
    const data = await res.json();
    return data && data.ok ? data : { ok: false, error: (data && data.error) || 'unknown error' };
  } catch (err) {
    return { ok: false, error: err.message || 'network error' };
  }
};

// Joint Director's DSC-signed PDF: saved in Drive and emailed to the company. Admin only.
export const sendSignedAgreement = async ({ firebaseId, agreementNo, pdfBase64, email, allowUnsigned }) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: 'please sign in again' };
    const idToken = await user.getIdToken();
    const res = await fetch(URL_, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'sendSignedAgreement', idToken, firebaseId, agreementNo, pdfBase64, email: email || null, allowUnsigned: !!allowUnsigned }),
    });
    const data = await res.json();
    return data && data.ok ? data : { ok: false, code: data && data.code, error: (data && data.error) || 'unknown error' };
  } catch (err) {
    return { ok: false, error: err.message || 'network error' };
  }
};

// Smart Card number vs company name (verdict only, checked on the server against the StartupTN Smart Card list)
export const checkSmartCard = async ({ card, name }) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'checkSmartCard', card, name }) });
    return await res.json();
  } catch (err) { return { ok: false, error: err.message || 'network error' }; }
};

// Lessee uploads the authorised signatory's signature / company seal (image data URL) for their agreement
export const uploadSignature = async ({ firebaseId, id, kind, dataUrl }) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'uploadSignature', firebaseId, id, kind, dataUrl }) });
    return await res.json();
  } catch (err) { return { ok: false, error: err.message || 'network error' }; }
};

// Admin: preview of the uploaded signature and seal
export const getSignatures = async (firebaseId) => {
  if (!mailEnabled) return { ok: false, error: 'not configured' };
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: 'please sign in again' };
    const idToken = await user.getIdToken();
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: SECRET, action: 'getSignatures', idToken, firebaseId }) });
    return await res.json();
  } catch (err) { return { ok: false, error: err.message || 'network error' }; }
};

// ---- Invoices (admin / hub manager) ----
const adminCall = async (payload) => {
  if (!mailEnabled) return { ok: false, error: 'The Google Workspace mailer is not configured (VITE_MAIL_WEBAPP_URL / VITE_MAIL_SECRET).' };
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: 'please sign in again' };
    const idToken = await user.getIdToken();
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret: SECRET, idToken, ...payload }) });
    const data = await res.json();
    return data && data.ok ? data : { ok: false, error: (data && data.error) || 'unknown error' };
  } catch (err) {
    return { ok: false, error: err.message || 'network error' };
  }
};
// Next running invoice number, e.g. TAN/Co-CHN/Dec001 (same key -> same number)
export const reserveInvoiceNo = ({ key, kind, hub, hubCode, date }) => adminCall({ action: 'reserveInvoiceNo', key, kind, hub, hubCode, date });
// E-mails the invoice PDF to the registered address
export const sendInvoiceMail = ({ collection, firebaseId, invoiceNo, pdfBase64, to, subject, body, resend }) =>
  adminCall({ action: 'sendInvoice', collection, firebaseId, invoiceNo, pdfBase64, to, subject, body, resend: !!resend });
