import React, { useEffect, useState } from 'react';
import { checkSmartCard } from './mailer';
import { AGREEMENT } from './coworkUtils';

// Shown under the Smart Card field: checks the number against StartupTN's Smart Card records while the person types.
export const smartCardMessage = (r) => {
  if (!r) return null;
  if (r.status === 'verified' && r.dpiit !== false) return { tone: 'ok', text: `Valid DPIIT registered Smart Card. You will get the ${AGREEMENT.SMARTCARD_PCT}% concession.` };
  if (r.status === 'verified') return { tone: 'warn', text: 'Your Smart Card is non-DPIIT, so no concession will be offered.' };
  if (r.status === 'mismatch') return { tone: 'warn', text: 'This Smart Card is registered under a different name. Please enter the name as on your Smart Card, or check with the admin.' };
  if (r.status === 'notfound') return { tone: 'warn', text: 'You are not a registered Smart Card holder. Please check with the admin.' };
  return null;
};

export default function SmartCardNote({ card, name }) {
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = String(card || '').trim().toUpperCase().replace(/\s+/g, '');
    setRes(null); setBusy(false);
    if (!c) return undefined;
    if (!/^STN\d{4,7}$/.test(c)) { setRes({ status: 'format' }); return undefined; }
    if (!String(name || '').trim()) { setRes({ status: 'noname' }); return undefined; }
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      const r = await checkSmartCard({ card: c, name: String(name).trim() });
      if (!live) return;
      setBusy(false);
      setRes(r && r.ok ? r : { status: 'error' });
    }, 700);
    return () => { live = false; clearTimeout(t); };
  }, [card, name]);

  if (!res && !busy) return null;
  let tone = 'info', text = '';
  if (busy) text = 'Checking your Smart Card…';
  else if (res.status === 'format') text = 'A Smart Card number looks like STN12345.';
  else if (res.status === 'noname') text = 'Enter the company / applicant name above so the Smart Card can be checked.';
  else if (res.status === 'error') text = 'The Smart Card could not be checked right now. The admin will verify it.';
  else { const m = smartCardMessage(res); if (!m) return null; tone = m.tone; text = m.text; }
  const sty = tone === 'ok' ? { background: 'rgba(5,150,105,0.1)', color: '#047857', border: '1px solid #6ee7b7' }
    : tone === 'warn' ? { background: 'rgba(245,166,35,0.12)', color: '#92600a', border: '1px solid #F5A623' }
    : { background: '#f3f4f6', color: '#6b7280', border: '1px solid #e5e7eb' };
  return <div style={{ marginTop: '0.5rem', padding: '0.55rem 0.8rem', borderRadius: '8px', fontSize: '0.88rem', ...sty }}>{tone === 'ok' ? '✔ ' : tone === 'warn' ? 'ℹ ' : ''}{text}</div>;
}
