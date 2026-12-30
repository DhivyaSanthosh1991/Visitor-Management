import DateInput from './DateInput';
import React, { useState, useEffect } from 'react';
import {
  updateCoworking as updateCoworkingFirebase,
  addCoworkingMember, updateCoworkingMember
} from './firebaseUtils';
import {
  PAYMENT_INSTRUCTIONS, PAYMENT_MODES,
  addDays, addMonthsStr, rentDueFor, monthEnd, PERIOD_MONTHS, AGREEMENT, agreementTypeOf, monthlyRent, ratePerSeat, daysUntil, formatDate, isActive, isPaid, isExited,
  activeMembers, canAddMembers, seatsFree, canRenew, paidThrough, isInstalment, withExitRefund, statusMeta, needsApproval, districtOf, seatsOf,
  needsDeposit, renewalLong, depositStatus, depositDue, depositBase, inr, refProblems } from './coworkUtils';
import { uploadSignature, mailEnabled } from './mailer';
import { downloadInvoice, invDate, money } from './invoice';

const EMPTY_MEMBER = {
  name: '', designation: '', contactNumber: '', alternateContact: '', email: '',
  gender: '', aadharNo: '', dob: '', maritalStatus: '', bloodGroup: '', fatherName: '',
  permanentAddress: '', communicationAddress: '', officeAddress: ''
};

const label = { display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' };

// One place for everything a coworking client does with their Coworking ID:
// pay -> add/edit/remove members -> renew (or exit) -> pay again -> repeat.
const CoworkPortal = ({ coworking, setCoworking, members, setMembers, styles, initialId = '', onBack }) => {
  const { card, btn, inp } = styles;
  const [idInput, setIdInput] = useState(initialId);
  const [lookupId, setLookupId] = useState(initialId.trim());
  const [view, setView] = useState('main'); // main | member | renew
  const [busy, setBusy] = useState(false);

  const [viewStage, setViewStage] = useState(null); // completed step opened for viewing only
  const [payForm, setPayForm] = useState({ amount: '', mode: 'UPI', reference: '', paidOn: '', deposit: '', depositRef: '' });
  const [depForm, setDepForm] = useState({ mode: 'UPI', reference: '', amount: '', paidOn: '' });
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER);
  const [editingMember, setEditingMember] = useState(null);
  const [renewForm, setRenewForm] = useState(null);

  useEffect(() => {
    if (initialId) { setIdInput(initialId); setLookupId(initialId.trim()); }
  }, [initialId]);

  const rec = coworking.find(c => c.id === lookupId);
  const team = rec ? activeMembers(members, rec.id) : [];

  const save = async (updated) => {
    await updateCoworkingFirebase(updated.firebaseId, updated);
    setCoworking(coworking.map(c => c.firebaseId === updated.firebaseId ? updated : c));
  };

  const doLookup = (e) => {
    e.preventDefault();
    setLookupId(idInput.trim().toUpperCase());
    setView('main');
  };

  // ---------- payment ----------
  const renewalPaymentPending = rec?.renewal && rec.renewal.paymentStatus === 'unpaid';
  const awaitingApproval = rec && needsApproval(rec);
  const needsInitialPayment = rec && !isExited(rec) && rec.status !== 'rejected' && !awaitingApproval && !isPaid(rec) && rec.paymentStatus !== 'submitted';
  const initialSubmitted = rec && !isPaid(rec) && rec.paymentStatus === 'submitted';

  // A transaction number must be new: not a Coworking ID, not used before (by anyone)
  const refBlocked = (ref) => {
    const probs = refProblems(coworking, rec, ref, null);
    if (!probs.length) return false;
    alert('This reference number cannot be accepted:\n\n' + probs.map(p => '• ' + p).join('\n') + '\n\nPlease enter the actual bank / UPI transaction number of this payment.');
    return true;
  };

  // Period a payment covers by default: a long booking is paid month by month (first month), a short one for its whole term
  const pq0 = (target) => (target === 'renewal' ? (rec.renewal && rec.renewal.query) : rec.query);
  const periodDefaults = (target) => {
    const d = target === 'renewal' ? rec.renewal : rec;
    const long = target === 'renewal' ? renewalLong(rec) : agreementTypeOf(rec) === 'long';
    return { from: d.startDate || '', to: long && d.startDate ? monthEnd(d.startDate, 1) : (d.endDate || '') };
  };
  const wholeMonths = (from, to) => { if (!from || !to || to < from) return 0; let m = 0; while (addDays(addMonthsStr(from, m + 1), -1) <= to) m++; return m; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const submitPayment = async (target) => {
    const q = target === 'renewal' ? (rec.renewal && rec.renewal.query) : rec.query;
    const balMode = !!(q && q.kind === 'balance');
    if (!(parseFloat(payForm.amount) > 0)) { alert(balMode ? 'Enter the balance amount you paid.' : 'Enter the amount paid.'); return; }
    if (!payForm.reference.trim()) { alert('Enter the transaction / reference number.'); return; }
    if (!/^(20\d\d)-\d\d-\d\d$/.test(payForm.paidOn || '') || payForm.paidOn > new Date().toISOString().split('T')[0]) { alert('Enter the date of payment (dd/mm/yyyy), not later than today.'); return; }
    if (refBlocked(payForm.reference)) return;
    const dflt = target === 'renewal' ? rec.renewal : rec;
    const pd = periodDefaults(target);
    const from = payForm.periodFrom || (balMode ? q.paid.periodFrom : '') || pd.from, to = payForm.periodTo || (balMode ? q.paid.periodTo : '') || pd.to;
    const okD = (d) => /^(20\d\d|2100)-\d\d-\d\d$/.test(d || '');
    if (!okD(from) || !okD(to) || to < from) { alert('Please confirm the period this payment is for (from and to dates).'); return; }
    const depositWanted = target === 'renewal' ? (renewalLong(rec) && depositStatus(rec) === 'none') : agreementTypeOf(rec) === 'long';
    const withDeposit = depositWanted && parseFloat(payForm.deposit) > 0;
    if (withDeposit && payForm.depositRef.trim() && refBlocked(payForm.depositRef)) return;
    if (withDeposit && payForm.depositRef.trim() && payForm.depositRef.trim().toLowerCase() === payForm.reference.trim().toLowerCase()) { alert('Leave the deposit reference blank if the deposit was paid together with the rent under the same reference.'); return; }
    if (!confirm(`Please confirm: this payment of ₹${payForm.amount} is for the period ${formatDate(from)} to ${formatDate(to)}.` + (withDeposit ? `\n\nSecurity deposit paid: ₹${payForm.deposit}${payForm.depositRef.trim() ? ` (Ref ${payForm.depositRef.trim()})` : ' (together with the rent, same reference)'}.` : ''))) return;
    setBusy(true);
    try {
      const payment = {
        amount: r2(parseFloat(payForm.amount) + (balMode ? (parseFloat(q.paid.amount) || 0) : 0)), mode: payForm.mode,
        reference: [balMode ? q.paid.reference : '', payForm.reference.trim()].filter(Boolean).join(', '), paidOn: payForm.paidOn, submittedOn: new Date().toISOString(),
        periodFrom: from, periodTo: to,
        ...(balMode && q.paid.discount !== '' && q.paid.discount != null ? { discount: q.paid.discount } : {})
      };
      const cleared = q ? { query: null, queries: [...((target === 'renewal' ? rec.renewal.queries : rec.queries) || []), { ...q, clearedOn: new Date().toISOString() }] } : {};
      const deposit = withDeposit ? { amount: parseFloat(payForm.deposit), status: 'submitted',
        payment: { mode: payForm.mode, reference: payForm.depositRef.trim(), together: !payForm.depositRef.trim(), paidOn: payForm.depositPaidOn || payForm.paidOn, submittedOn: payment.submittedOn } } : null;
      const updated = target === 'renewal'
        ? { ...rec, renewal: { ...rec.renewal, paymentStatus: 'submitted', payment, ...cleared }, ...(deposit ? { deposit } : {}) }
        : { ...rec, paymentStatus: 'submitted', payment, ...cleared, ...(deposit ? { deposit } : {}) };
      await save(updated);
      setPayForm({ amount: '', mode: 'UPI', reference: '', paidOn: '', periodFrom: '', periodTo: '', deposit: '', depositRef: '', depositPaidOn: '' });
      alert('Payment details submitted. StartupTN will verify and confirm shortly.');
    } catch (err) { console.error(err); alert('Error submitting payment!'); }
    setBusy(false);
  };

  const renderPayment = (target, title) => {
    const pd = periodDefaults(target);
    const pFrom = payForm.periodFrom || (pq0(target) && pq0(target).kind === 'balance' ? pq0(target).paid.periodFrom : '') || pd.from, pTo = payForm.periodTo || (pq0(target) && pq0(target).kind === 'balance' ? pq0(target).paid.periodTo : '') || pd.to;
    const seats = parseInt(target === 'renewal' ? rec.renewal.newSeats : rec.seats, 10) || 0;
    const calcRec = target === 'renewal' ? { ...rec, seats } : rec;
    const perSeat = ratePerSeat(calcRec), rentMonth = monthlyRent(calcRec);
    const gstMonth = r2(rentMonth * AGREEMENT.GST_PCT / 100), grossMonth = r2(rentMonth + gstMonth);
    const months = Math.max(1, wholeMonths(pFrom, pTo));
    const grossPeriod = r2(grossMonth * months);
    const isLong = target === 'renewal' ? (renewalLong(rec) && depositStatus(rec) === 'none') : agreementTypeOf(rec) === 'long';
    const depDue = depositDue(rec);
    const pq = target === 'renewal' ? (rec.renewal && rec.renewal.query) : rec.query;
    const balMode = !!(pq && pq.kind === 'balance');
    const useBtn = { marginLeft: '0.5rem', padding: '0.2rem 0.6rem', background: 'rgba(147,197,253,0.25)', color: '#2B4C7E', border: '1px solid #93c5fd', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem' };
    return (
    <div style={{ background: '#FFFBEB', border: '2px solid #F5A623', borderRadius: '10px', padding: '1.5rem', marginBottom: '1.5rem' }}>
      <h3 style={{ color: '#2B4C7E', margin: '0 0 0.5rem', fontWeight: '700' }}>💳 {title}</h3>
      <p style={{ color: '#6b7280', fontSize: '0.9rem', margin: '0 0 1rem' }}>{PAYMENT_INSTRUCTIONS}</p>
      <p style={{ color: '#1f2937', fontSize: '0.9rem', margin: '0 0 1rem' }}>
        <strong>Coworking ID:</strong> {rec.id} (quote this ID with your payment)
      </p>
      {pq && (
        <div style={{ background: '#FEF3C7', border: '2px solid #F5A623', borderRadius: '8px', padding: '0.75rem 1rem', margin: '0 0 1rem', color: '#92400e' }}>
          <strong>⚠ Payment pending{pq.kind === 'balance' ? `: balance ₹${inr(pq.balance)} to pay` : ': query from StartupTN'}</strong>
          <div style={{ marginTop: '0.25rem' }}>{pq.text}</div>
          {pq.kind === 'balance'
            ? <div style={{ marginTop: '0.25rem', fontSize: '0.88rem' }}>Received so far: ₹{inr(pq.paid.amount)}{pq.paid.reference ? ` (Ref ${pq.paid.reference})` : ''}. Enter only the balance you are paying now, with its own reference number.</div>
            : <div style={{ marginTop: '0.25rem', fontSize: '0.88rem' }}>You submitted ₹{inr(pq.paid.amount)}{pq.paid.reference ? ` (Ref ${pq.paid.reference})` : ''}. Please enter the correct details below to clear this.</div>}
        </div>
      )}
      {rentMonth > 0 && (
        <div style={{ background: 'white', border: '1px solid #fde68a', borderRadius: '8px', padding: '0.75rem 1rem', margin: '0 0 1rem', fontSize: '0.9rem', color: '#1f2937' }}>
          <div><strong>Amount to pay</strong></div>
          <div>Seat rent: {seats} seat{seats > 1 ? 's' : ''} × ₹{inr(perSeat)} = ₹{inr(rentMonth)} per month + GST {AGREEMENT.GST_PCT}% ₹{inr(gstMonth)} = <strong>₹{inr(grossMonth)} per month</strong></div>
          <div>For the period selected below ({months} month{months > 1 ? 's' : ''}): <strong>₹{inr(grossPeriod)}</strong></div>
          {isLong && <div>Security deposit (refundable, <strong>no GST</strong>): 2 months' rent = <strong>₹{inr(depDue)}</strong></div>}
          {isLong && <div style={{ marginTop: '0.25rem' }}>Total if you pay the first month and the deposit together: <strong>₹{inr(grossPeriod + depDue)}</strong></div>}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
        <div><label style={label}>{balMode ? 'Balance paid now (₹) *' : 'Seat rent paid, incl. GST (₹) *'}{rentMonth > 0 && <button type="button" onClick={() => setPayForm({ ...payForm, amount: String(balMode ? pq.balance : grossPeriod) })} style={useBtn}>Use ₹{inr(balMode ? pq.balance : grossPeriod)}</button>}</label>
          <input type="number" min="1" value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} style={inp} /></div>
        <div><label style={label}>Payment mode *</label>
          <select value={payForm.mode} onChange={e => setPayForm({ ...payForm, mode: e.target.value })} style={inp}>
            {PAYMENT_MODES.map(m => <option key={m} value={m}>{m}</option>)}</select></div>
        <div><label style={label}>Transaction / Reference No(s). * <span style={{ fontWeight: 400, color: '#6b7280' }}>(paid in parts? enter every reference, separated by commas)</span></label>
          <input type="text" value={payForm.reference} onChange={e => setPayForm({ ...payForm, reference: e.target.value })} style={inp} /></div>
        <div><label style={label}>Date of payment *</label>
          <DateInput max={new Date().toISOString().split('T')[0]} value={payForm.paidOn} onChange={e => setPayForm({ ...payForm, paidOn: e.target.value })} style={inp} /></div>
        <div><label style={label}>Payment is for the period - from *</label>
          <DateInput  max="2100-12-31" value={pFrom} onChange={e => setPayForm({ ...payForm, periodFrom: e.target.value })} style={inp} /></div>
        <div><label style={label}>to *</label>
          <DateInput  max="2100-12-31" value={pTo} onChange={e => setPayForm({ ...payForm, periodTo: e.target.value })} style={inp} /></div>
      </div>
      <p style={{ color: '#6b7280', fontSize: '0.8rem', margin: '0.5rem 0 0' }}>Change the dates if you are paying for a different (e.g. earlier, pending) month.</p>
      {isLong && (
        <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px dashed #F5A623' }}>
          <strong style={{ color: '#2B4C7E' }}>🔒 Security deposit (refundable, no GST)</strong>
          <p style={{ color: '#6b7280', fontSize: '0.82rem', margin: '0.25rem 0 0.75rem' }}>Paying the deposit now? Enter it here. If you pay it later or separately, leave this blank: you will get a separate step for it after approval.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            <div><label style={label}>Deposit paid (₹)<button type="button" onClick={() => setPayForm({ ...payForm, deposit: String(depDue) })} style={useBtn}>Use ₹{inr(depDue)}</button></label>
              <input type="number" min="0" value={payForm.deposit} onChange={e => setPayForm({ ...payForm, deposit: e.target.value })} style={inp} /></div>
            <div><label style={label}>Deposit reference no. <span style={{ fontWeight: 400, color: '#6b7280' }}>(only if paid separately from the rent)</span></label>
              <input type="text" value={payForm.depositRef} onChange={e => setPayForm({ ...payForm, depositRef: e.target.value })} style={inp} /></div>
            <div><label style={label}>Deposit paid on <span style={{ fontWeight: 400, color: '#6b7280' }}>(only if a different day from the rent)</span></label>
              <DateInput max={new Date().toISOString().split('T')[0]} value={payForm.depositPaidOn || ''} onChange={e => setPayForm({ ...payForm, depositPaidOn: e.target.value })} style={inp} /></div>
          </div>
        </div>
      )}
      <button disabled={busy} onClick={() => submitPayment(target)} style={{ ...btn, marginTop: '1rem', background: '#F5A623' }}>Submit Payment Details</button>
    </div>
    );
  };


  // ---------- security deposit (bookings longer than 3 months) ----------
  const submitDeposit = async () => {
    if (!depForm.reference.trim()) { alert('Enter the transaction / reference number.'); return; }
    if (!/^(20\d\d)-\d\d-\d\d$/.test(depForm.paidOn || '') || depForm.paidOn > new Date().toISOString().split('T')[0]) { alert('Enter the date of payment (dd/mm/yyyy), not later than today.'); return; }
    if (refBlocked(depForm.reference)) return;
    setBusy(true);
    try {
      const part = depositStatus(rec) === 'part';
      const paidNow = parseFloat(depForm.amount) > 0 ? parseFloat(depForm.amount) : (part ? r2(rec.deposit.balance) : depositDue(rec));
      const deposit = { amount: r2(paidNow + (part ? (parseFloat(rec.deposit.amount) || 0) : 0)), status: 'submitted',
        payment: { mode: depForm.mode, reference: [part ? (rec.deposit.payment && rec.deposit.payment.reference) : '', depForm.reference.trim()].filter(Boolean).join(', '), paidOn: depForm.paidOn, submittedOn: new Date().toISOString() } };
      await save({ ...rec, deposit });
      setDepForm({ mode: 'UPI', reference: '', amount: '', paidOn: '' });
      alert('Deposit payment details submitted. StartupTN will verify and confirm shortly.');
    } catch (err) { console.error(err); alert('Error submitting deposit!'); }
    setBusy(false);
  };

  const renderDeposit = () => {
    const st = depositStatus(rec);
    if (st === 'verified') return (
      <div style={{ background: '#ECFDF5', border: '1px solid #6ee7b7', borderRadius: '10px', padding: '0.75rem 1.25rem', marginBottom: '1.5rem', color: '#065f46' }}>
        ✅ Security deposit of ₹{inr(rec.deposit.amount)} received. Your sub-lease agreement is issued by StartupTN after this.
      </div>);
    if (st === 'submitted') return <WaitingBox text={`Security deposit ₹${inr(rec.deposit.amount)} (${rec.deposit.payment?.reference ? 'Ref ' + rec.deposit.payment.reference : 'paid with your rent payment'}) submitted. Waiting for StartupTN to verify.`} />;
    return (
      <div style={{ background: '#FFFBEB', border: '2px solid #F5A623', borderRadius: '10px', padding: '1.5rem', marginBottom: '1.5rem' }}>
        <h3 style={{ color: '#2B4C7E', margin: '0 0 0.5rem', fontWeight: '700' }}>🔒 {st === 'part' ? 'Security deposit: balance pending' : 'Pay your security deposit'}</h3>
        {st === 'part' && <div style={{ background: '#FEF3C7', border: '1px solid #F5A623', borderRadius: '8px', padding: '0.6rem 0.9rem', margin: '0 0 0.75rem', color: '#92400e', fontSize: '0.9rem' }}>
          Received so far ₹{inr(rec.deposit.amount)} of ₹{inr(rec.deposit.due || depositDue(rec))}. <strong>Balance to pay: ₹{inr(rec.deposit.balance)}.</strong>{rec.deposit.query && rec.deposit.query.text ? ` ${rec.deposit.query.text}` : ''}
        </div>}
        <p style={{ color: '#6b7280', fontSize: '0.9rem', margin: '0 0 0.75rem' }}>
          Your booking is longer than 3 months, so a co-working space sub-lease agreement applies. It needs an interest-free, refundable security deposit of two months' rent, i.e. <strong>₹{inr(depositDue(rec))}</strong>. No GST is charged on the deposit because it is refundable. {PAYMENT_INSTRUCTIONS.split('.')[0]}. Enter the transaction details below.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          <div><label style={label}>{st === 'part' ? 'Balance paid now (₹)' : 'Deposit paid (₹)'}<button type="button" onClick={() => setDepForm({ ...depForm, amount: String(st === 'part' ? rec.deposit.balance : depositDue(rec)) })} style={{ marginLeft: '0.5rem', padding: '0.2rem 0.6rem', background: 'rgba(147,197,253,0.25)', color: '#2B4C7E', border: '1px solid #93c5fd', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem' }}>Use ₹{inr(st === 'part' ? rec.deposit.balance : depositDue(rec))}</button></label>
            <input type="number" min="0" value={depForm.amount} onChange={e => setDepForm({ ...depForm, amount: e.target.value })} style={inp} /></div>
          <div><label style={label}>Payment mode *</label>
            <select value={depForm.mode} onChange={e => setDepForm({ ...depForm, mode: e.target.value })} style={inp}>
              {PAYMENT_MODES.map(m => <option key={m} value={m}>{m}</option>)}</select></div>
          <div><label style={label}>Transaction / Reference No(s). * <span style={{ fontWeight: 400, color: '#6b7280' }}>(paid in parts? enter every reference, separated by commas)</span></label>
            <input type="text" value={depForm.reference} onChange={e => setDepForm({ ...depForm, reference: e.target.value })} style={inp} /></div>
          <div><label style={label}>Date of payment *</label><DateInput max={new Date().toISOString().split('T')[0]} value={depForm.paidOn} onChange={e => setDepForm({ ...depForm, paidOn: e.target.value })} style={inp} /></div>
        </div>
        <button disabled={busy} onClick={submitDeposit} style={{ ...btn, marginTop: '1rem', background: '#F5A623' }}>Submit Deposit Details</button>
      </div>);
  };


  // ---------- signature & seal for the agreement ----------
  const shrinkImage = (file) => new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) { reject(new Error('Please choose a PNG or JPG image.')); return; }
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 700 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      resolve(cv.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the image.')); };
    img.src = url;
  });

  const sendSignature = async (kind, file) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await shrinkImage(file);
      const r = await uploadSignature({ firebaseId: rec.firebaseId, id: rec.id, kind, dataUrl });
      if (!r.ok) { alert(`Upload failed: ${r.error}`); setBusy(false); return; }
      await save({ ...rec, [kind === 'seal' ? 'sealUploadedOn' : 'signatureUploadedOn']: new Date().toISOString() });
      alert(kind === 'seal' ? 'Company seal uploaded.' : 'Signature uploaded.');
    } catch (err) { alert(err.message || 'Upload failed.'); }
    setBusy(false);
  };

  const renderSignatureBox = () => (
    <div style={{ background: '#F0F9FF', border: '1px solid #93c5fd', borderRadius: '10px', padding: '1.25rem', marginBottom: '1.5rem' }}>
      <h3 style={{ color: '#2B4C7E', margin: '0 0 0.5rem', fontWeight: '700' }}>✍ Signature &amp; company seal for your agreement</h3>
      <p style={{ color: '#6b7280', fontSize: '0.9rem', margin: '0 0 0.75rem' }}>
        Upload a clear image (PNG or JPG, preferably on a white background) of your authorised signatory's signature and your company seal. StartupTN places them on your agreement and emails you the signed copy. They are used only for this agreement.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
        {[['signature', 'Authorised signatory signature', rec.signatureUploadedOn], ['seal', 'Company seal', rec.sealUploadedOn]].map(([k, lbl, on]) => (
          <div key={k}>
            <label style={label}>{lbl} {on ? <span style={{ color: '#047857' }}>✔ uploaded {formatDate(on.slice(0, 10))}</span> : <span style={{ color: '#b45309' }}>— not uploaded</span>}</label>
            <input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={e => { sendSignature(k, e.target.files[0]); e.target.value = ''; }} style={inp} />
          </div>
        ))}
      </div>
    </div>
  );

  const WaitingBox = ({ text }) => (
    <div style={{ background: '#EFF6FF', border: '2px solid #2B4C7E', borderRadius: '10px', padding: '1rem 1.5rem', marginBottom: '1.5rem', color: '#2B4C7E' }}>
      ⏳ {text}
    </div>
  );

  // ---------- members ----------
  const openAddMember = () => { setEditingMember(null); setMemberForm(EMPTY_MEMBER); setView('member'); };
  const openEditMember = (m) => { setEditingMember(m); setMemberForm({ ...EMPTY_MEMBER, ...m }); setView('member'); };

  const submitMember = async (e) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(memberForm.contactNumber)) { alert('Enter a valid 10-digit contact number.'); return; }
    if (!/^\d{12}$/.test(memberForm.aadharNo)) { alert('Aadhar number must be 12 digits.'); return; }
    const dup = team.find(m => m.aadharNo === memberForm.aadharNo && m.firebaseId !== editingMember?.firebaseId);
    if (dup) { alert(`A member with this Aadhar number (${dup.name}) is already registered under this ID.`); return; }
    setBusy(true);
    try {
      if (editingMember) {
        const { firebaseId, ...data } = memberForm;
        await updateCoworkingMember(editingMember.firebaseId, data);
        setMembers(members.map(m => m.firebaseId === editingMember.firebaseId ? { ...m, ...data } : m));
        alert('Member details updated.');
      } else {
        if (!canAddMembers(rec, members)) { alert('All seats are filled. Renew with additional seats to add more members.'); setBusy(false); return; }
        const member = { ...memberForm, bookingId: rec.id, company: rec.company, cycleAdded: rec.cycle || 1, submittedAt: new Date().toLocaleString() };
        const created = await addCoworkingMember(member);
        setMembers([...members, created]);
        alert('Member registered successfully!');
      }
      setView('main');
    } catch (err) { console.error(err); alert('Error saving member!'); }
    setBusy(false);
  };

  const removeMember = async (m) => {
    if (!confirm(`Remove ${m.name} from this workspace? Their seat becomes free for another member.`)) return;
    try {
      const data = { removed: true, removedOn: new Date().toLocaleString() };
      await updateCoworkingMember(m.firebaseId, data);
      setMembers(members.map(x => x.firebaseId === m.firebaseId ? { ...x, ...data } : x));
    } catch (err) { console.error(err); alert('Error removing member!'); }
  };

  // ---------- renewal / exit ----------
  // Inside a longer booking, a monthly payment can never run past the booking end date
  const clampEnd = (d) => (rec && isInstalment(rec) && d > rec.endDate ? rec.endDate : d);
  const openRenew = () => {
    setRenewForm({
      decision: 'continue',
      startDate: addDays(paidThrough(rec), 1), months: 1, endDate: clampEnd(monthEnd(addDays(paidThrough(rec), 1), 1)),
      removeIds: [], addCount: 0, release: 0
    });
    setView('renew');
  };

  const renewSeats = renewForm && rec
    ? parseInt(rec.seats || 0) - renewForm.removeIds.length - (parseInt(renewForm.release) || 0) + (parseInt(renewForm.addCount) || 0)
    : 0;

  const submitRenewal = async (e) => {
    e.preventDefault();
    if (renewForm.decision === 'exit') {
      if (!confirm('Confirm you are EXITING the coworking space? This ends your membership and cannot be reversed here.')) return;
      setBusy(true);
      try {
        await save(withExitRefund({ ...rec, status: 'exited', exitedOn: new Date().toLocaleString(), renewal: null }));
        alert('Your exit has been recorded. Thank you for being part of StartupTN.');
        setView('main');
      } catch (err) { console.error(err); alert('Error recording exit!'); }
      setBusy(false);
      return;
    }
    const minStart = addDays(paidThrough(rec), 1);
    if (renewForm.startDate < minStart) { alert(`New start date must be on or after ${formatDate(minStart)}.`); return; }
    if (!renewForm.endDate || renewForm.endDate < renewForm.startDate) { alert('End date must be on or after the start date.'); return; }
    if (renewSeats < 1) { alert('You need at least 1 seat to continue. Choose Exit instead.'); return; }
    if ((parseInt(renewForm.release) || 0) > seatsFree(rec, members)) { alert('You can only release seats that have no member.'); return; }
    const summary = `Renewal summary\n\nPeriod: ${formatDate(renewForm.startDate)} → ${formatDate(renewForm.endDate)}\nCurrent seats: ${rec.seats}\nMembers leaving: ${renewForm.removeIds.length}\nUnused seats released: ${parseInt(renewForm.release) || 0}\nNew additions: ${parseInt(renewForm.addCount) || 0}\nTotal seats after renewal: ${renewSeats}\n\nContinue to payment?`;
    if (!confirm(summary)) return;
    setBusy(true);
    try {
      await save({
        ...rec,
        renewal: {
          requestedOn: new Date().toLocaleString(),
          startDate: renewForm.startDate, endDate: renewForm.endDate, instalment: isInstalment(rec),
          removeIds: renewForm.removeIds,
          release: parseInt(renewForm.release) || 0,
          addCount: parseInt(renewForm.addCount) || 0,
          newSeats: renewSeats,
          paymentStatus: 'unpaid', payment: null
        }
      });
      setView('main');
    } catch (err) { console.error(err); alert('Error submitting renewal!'); }
    setBusy(false);
  };

  const cancelRenewal = async () => {
    if (!confirm('Cancel this pending renewal?')) return;
    try { await save({ ...rec, renewal: null }); } catch (err) { console.error(err); alert('Error cancelling renewal!'); }
  };

  // ---------- render ----------
  const left = rec ? daysUntil(paidThrough(rec)) : null;
  const meta = rec ? statusMeta(rec) : null;
  const r = rec?.renewal;

  const Step = ({ n, text, done, active, view }) => (
    <div onClick={done && view ? () => setViewStage(viewStage === view ? null : view) : undefined} title={done && view ? 'Click to view (view only)' : undefined} style={{ flex: 1, minWidth: '120px', textAlign: 'center', padding: '0.6rem', borderRadius: '8px', fontSize: '0.85rem', fontWeight: '600',
      background: done ? 'rgba(5,150,105,0.12)' : active ? 'rgba(245,166,35,0.18)' : '#f3f4f6',
      color: done ? '#059669' : active ? '#b7791f' : '#9ca3af',
      cursor: done && view ? 'pointer' : 'default', outline: done && view && viewStage === view ? '2px solid #059669' : 'none' }}>
      {done ? '✔' : n}. {text}{done && view ? ' ▾' : ''}
    </div>
  );

  return (
    <div style={card}>
      <button onClick={() => (view !== 'main' ? setView('main') : onBack())} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
      <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '0.5rem' }}>Coworking — Manage with your ID</h2>
      <p style={{ color: '#6b7280', marginBottom: '1.5rem', fontSize: '0.95rem' }}>
        Enter the Coworking ID you received at registration to pay, register team members, or renew.
      </p>

      <form onSubmit={doLookup} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
        <input type="text" value={idInput} onChange={e => setIdInput(e.target.value)} required placeholder="e.g. C-01072026-001" style={{ ...inp, flex: 1, minWidth: '220px' }} />
        <button type="submit" style={btn}>Find</button>
      </form>

      {lookupId && !rec && <p style={{ color: '#dc2626' }}>Coworking ID not found. Please check and try again.</p>}

      {rec && view === 'main' && (
        <div>
          {/* Summary */}
          <div style={{ background: '#f3f4f6', borderRadius: '10px', padding: '1.25rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, color: '#2B4C7E' }}>{rec.company} <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>({rec.id})</span></h3>
              <span style={{ padding: '0.35rem 0.9rem', borderRadius: '12px', fontWeight: '600', fontSize: '0.85rem', background: meta.bg, color: meta.color }}>{meta.label}</span>
            </div>
            <p style={{ margin: '0.5rem 0 0', color: '#1f2937' }}>
              <strong>Period:</strong> {formatDate(rec.startDate)} → {formatDate(rec.endDate)}{isInstalment(rec) && isActive(rec) && <> &nbsp;|&nbsp; <strong>Paid up to:</strong> {formatDate(paidThrough(rec))}</>}
              {isActive(rec) && left !== null && (
                <span style={{ marginLeft: '0.5rem', color: left < 0 ? '#dc2626' : left <= 2 ? '#b7791f' : '#6b7280' }}>
                  ({left < 0 ? `ended ${-left} day(s) ago` : left === 0 ? 'ends today' : `${left} day(s) left`})
                </span>
              )}
            </p>
            {rec.name && <p style={{ margin: '0.25rem 0 0', color: '#1f2937' }}><strong>Contact person:</strong> {[rec.prefix, rec.name].filter(Boolean).join(' ')}{rec.designation ? `, ${rec.designation}` : ''}</p>}
            <p style={{ margin: '0.25rem 0 0', color: '#1f2937' }}>
              <strong>District:</strong> {districtOf(rec)} &nbsp;|&nbsp; <strong>Seats:</strong> {rec.seats}{seatsOf(rec).length > 0 && <> ({seatsOf(rec).join(', ')})</>} &nbsp;|&nbsp; <strong>Members registered:</strong> {team.length} &nbsp;|&nbsp; <strong>Cycle:</strong> {rec.cycle || 1}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            <Step n={1} text="Registered" done view="reg" />
            <Step n={2} text="Approval" done={!awaitingApproval && rec.status !== 'rejected'} active={awaitingApproval} view="appr" />
            <Step n={3} text="Payment" done={isPaid(rec)} active={!awaitingApproval && !isPaid(rec)} view="pay" />
            <Step n={4} text="Members" done={isActive(rec) && team.length > 0} active={isActive(rec)} view="mem" />
            <Step n={5} text="Renewal" done={false} active={canRenew(rec) || !!r} />
          </div>

          {viewStage && (() => {
            const rowS = (k, v) => (v || v === 0) ? <div key={k} style={{ display: 'flex', gap: '0.5rem', padding: '0.2rem 0', fontSize: '0.92rem' }}><span style={{ minWidth: '9.5rem', color: '#6b7280' }}>{k}</span><span style={{ color: '#1f2937', fontWeight: '500' }}>{v}</span></div> : null;
            const dt = (v) => (v ? formatDate(String(v).slice(0, 10)) : '');
            const idDate = (() => { const m = /^C-(\d{2})(\d{2})(\d{4})-/.exec(rec.id || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; })();
            const payBlock = (p, label) => p ? <div key={label} style={{ padding: '0.4rem 0', borderTop: '1px dashed #e5e7eb' }}><strong style={{ color: '#2B4C7E', fontSize: '0.9rem' }}>{label}</strong>
              {rowS('Amount', `₹${inr(p.amount)}`)}{rowS('Mode', p.mode)}{rowS('Reference', p.reference)}{rowS('Date of payment', dt(p.paidOn))}{rowS('Period', p.periodFrom && p.periodTo ? `${formatDate(p.periodFrom)} to ${formatDate(p.periodTo)}` : '')}{rowS('Verified on', dt(p.verifiedOn))}</div> : null;
            const titles = { reg: 'Registration details', appr: 'Approval', pay: 'Payments', mem: 'Members' };
            return (
              <div style={{ border: '1px solid #a7f3d0', background: '#F0FDF9', borderRadius: '10px', padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <strong style={{ color: '#047857' }}>{titles[viewStage]} <span style={{ fontWeight: 400, color: '#6b7280', fontSize: '0.8rem' }}>(view only)</span></strong>
                  <button onClick={() => setViewStage(null)} style={{ border: 'none', background: 'transparent', color: '#6b7280', cursor: 'pointer', fontSize: '1rem' }}>✕</button>
                </div>
                {viewStage === 'reg' && <>
                  {rowS('Coworking ID', rec.id)}{rowS('Registered on', dt(rec.createdAt) || dt(idDate))}{rowS('Company', rec.company)}
                  {rowS('Contact person', [rec.prefix, rec.name].filter(Boolean).join(' ') + (rec.designation ? `, ${rec.designation}` : ''))}
                  {rowS('Email', rec.email)}{rowS('Phone', rec.fullPhone || rec.phone)}{rowS('GSTIN', rec.gstin)}{rowS('Address', rec.address)}
                  {rowS('Purpose', rec.purpose)}{rowS('District / hub', districtOf(rec))}{rowS('Seats', rec.seats)}{rowS('Period', rec.startDate && rec.endDate ? `${formatDate(rec.startDate)} to ${formatDate(rec.endDate)}` : '')}
                </>}
                {viewStage === 'appr' && <>
                  {rowS('Status', rec.status === 'rejected' ? 'Rejected' : 'Approved')}{rowS('Approved on', dt(rec.approvedOn) || (rec.approvedOn ? String(rec.approvedOn).split(',')[0] : ''))}
                  {rowS('Seats allotted', seatsOf(rec).join(', '))}{rowS('Message from StartupTN', rec.approvalMsg || rec.msg)}
                </>}
                {viewStage === 'pay' && <>
                  {payBlock(rec.payment, `Current period payment${rec.cycle ? ` (cycle ${rec.cycle})` : ''}`)}
                  {rec.deposit && rec.deposit.amount ? <div style={{ padding: '0.4rem 0', borderTop: '1px dashed #e5e7eb' }}><strong style={{ color: '#2B4C7E', fontSize: '0.9rem' }}>Security deposit</strong>
                    {rowS('Amount', `₹${inr(rec.deposit.amount)}`)}{rowS('Status', rec.deposit.status === 'verified' ? 'Received and verified' : rec.deposit.status)}{rowS('Reference', rec.deposit.payment && rec.deposit.payment.reference)}{rowS('Date of payment', dt(rec.deposit.payment && rec.deposit.payment.paidOn))}</div> : null}
                  {[...(rec.history || [])].reverse().map(h => payBlock(h.payment, `Cycle ${h.cycle} payment`))}
                </>}
                {viewStage === 'mem' && (team.length ? team.map(m => <div key={m.firebaseId || m.id} style={{ padding: '0.3rem 0', borderTop: '1px dashed #e5e7eb', fontSize: '0.92rem', color: '#1f2937' }}><strong>{m.name}</strong>{m.designation ? ` - ${m.designation}` : ''}{m.email ? ` · ${m.email}` : ''}{m.phone ? ` · ${m.phone}` : ''}</div>) : <span style={{ color: '#6b7280' }}>No members registered yet.</span>)}
              </div>);
          })()}

          {(rec.invoices || []).length > 0 && (
            <details style={{ marginBottom: '1rem', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '0.6rem 1rem', background: '#fff' }}>
              <summary style={{ cursor: 'pointer', color: '#2B4C7E', fontWeight: '600' }}>🧾 Your invoices ({rec.invoices.length})</summary>
              {rec.invoices.map(i => (
                <div key={i.no} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', padding: '0.5rem 0', borderTop: '1px dashed #e5e7eb', fontSize: '0.9rem' }}>
                  <strong style={{ color: '#2B4C7E' }}>{i.no}</strong>
                  {i.docType === 'proforma' && <span style={{ padding: '0.1rem 0.5rem', borderRadius: '10px', fontSize: '0.75rem', background: 'rgba(245,166,35,0.15)', color: '#92600a' }}>Proforma</span>}
                  <span style={{ color: '#6b7280' }}>{invDate(i.date)} · {i.lines && i.lines[0] ? i.lines[0].title : ''} · INR {money(i.total)}</span>
                  <button onClick={() => downloadInvoice(i)} style={{ padding: '0.25rem 0.8rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Download PDF</button>
                </div>
              ))}
            </details>
          )}

          {isExited(rec) && <WaitingBox text={`This membership was exited on ${rec.exitedOn || '—'}. Register a new coworking request to start again.`} />}
          {rec.status === 'rejected' && <WaitingBox text={`This request was rejected.${rec.msg ? ' Reason: ' + rec.msg : ''}`} />}

          {awaitingApproval && <WaitingBox text="Your request has been received and is awaiting StartupTN approval. You will get an email once it is approved; then come back here with this ID to complete the payment." />}

          {/* Initial payment */}
          {needsInitialPayment && renderPayment("initial", "Step 3 — Complete your payment")}
          {initialSubmitted && <WaitingBox text={`Payment reference ${rec.payment?.reference} (₹${rec.payment?.amount}) submitted. Waiting for StartupTN to verify — member registration unlocks right after.`} />}
          {!isPaid(rec) && !isExited(rec) && rec.status !== 'rejected' && (
            <p style={{ color: '#6b7280', fontStyle: 'italic' }}>🔒 Member registration is locked until your request is approved and the payment is verified.</p>
          )}

          {/* Signature & seal */}
          {rec && isActive(rec) && mailEnabled && renderSignatureBox()}

          {/* Security deposit */}
          {rec && needsDeposit(rec) && !(renewalLong(rec) && agreementTypeOf(rec) !== 'long' && depositStatus(rec) === 'none' && rec.renewal && rec.renewal.paymentStatus === 'unpaid') && renderDeposit()}

          {/* Pending renewal */}
          {r && !isExited(rec) && (
            <div style={{ border: '2px solid #7c3aed', borderRadius: '10px', padding: '1.25rem', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', color: '#7c3aed' }}>🔁 Renewal in progress</h3>
              <p style={{ margin: '0 0 0.25rem', color: '#1f2937' }}>
                New period: <strong>{formatDate(r.startDate)} → {formatDate(r.endDate)}</strong> | Total seats: <strong>{r.newSeats}</strong>
              </p>
              <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                Leaving: {r.removeIds.length} | Unused seats released: {r.release || 0} | New additions: {r.addCount}. Changes apply once your payment is verified.
              </p>
              {renewalPaymentPending && <div style={{ marginTop: '1rem' }}>{renderPayment('renewal', 'Pay for renewal')}</div>}
              {r.paymentStatus === 'submitted' && <div style={{ marginTop: '1rem' }}><WaitingBox text={`Renewal payment ${r.payment?.reference} (₹${r.payment?.amount}) submitted. Waiting for verification.`} /></div>}
              {r.paymentStatus === 'unpaid' && <button onClick={cancelRenewal} style={{ ...btn, background: '#e5e7eb', color: '#1f2937' }}>Cancel renewal</button>}
            </div>
          )}

          {/* Members */}
          {isActive(rec) && (
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <h3 style={{ margin: 0, color: '#2B4C7E' }}>👥 Team Members ({team.length} / {rec.seats})</h3>
                {canAddMembers(rec, members)
                  ? <button onClick={openAddMember} style={{ ...btn, background: '#F5A623' }}>+ Add Member</button>
                  : <span style={{ color: '#6b7280', fontSize: '0.9rem' }}>All seats filled</span>}
              </div>
              {team.length === 0 && <p style={{ color: '#6b7280', fontStyle: 'italic' }}>No members registered yet.</p>}
              {team.map(m => (
                <div key={m.firebaseId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', padding: '0.75rem 1rem', border: '1px solid #e5e7eb', borderRadius: '8px', marginBottom: '0.5rem' }}>
                  <div>
                    <strong style={{ color: '#1f2937' }}>{m.name}</strong>
                    <span style={{ color: '#6b7280', fontSize: '0.9rem' }}> — {m.designation} · {m.email}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button onClick={() => openEditMember(m)} style={{ padding: '0.4rem 0.9rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Edit</button>
                    <button onClick={() => removeMember(m)} style={{ padding: '0.4rem 0.9rem', background: 'rgba(220,38,38,0.1)', color: '#dc2626', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Renewal call-to-action */}
          {canRenew(rec) && (
            <div style={{ background: '#F5F3FF', border: '2px solid #7c3aed', borderRadius: '10px', padding: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ margin: '0 0 0.25rem', color: '#7c3aed' }}>{isInstalment(rec) ? (left < 0 ? 'Your monthly payment is overdue' : 'Your next monthly payment is due soon') : `Your period ${left < 0 ? 'has ended' : 'is ending soon'}`}</h3>
                <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>{isInstalment(rec) ? `Paid up to ${formatDate(paidThrough(rec))}. Pay the next month (no new deposit needed) or exit and your deposit will be refunded.` : 'Continue the space (reconfirm members, add or remove seats, pay) or exit.'}</p>
              </div>
              <button onClick={openRenew} style={{ ...btn, background: '#7c3aed' }}>Renew / Exit</button>
            </div>
          )}
        </div>
      )}

      {/* Member add/edit form */}
      {rec && view === 'member' && (
        <form onSubmit={submitMember} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
          <h3 style={{ gridColumn: '1 / -1', margin: 0, color: '#2B4C7E' }}>{editingMember ? `Edit member — ${editingMember.name}` : `Add member to ${rec.id}`}</h3>
          {[['Full Name *', 'name', 'text'], ['Designation *', 'designation', 'text'], ['Email ID *', 'email', 'email'], ["Father's Name *", 'fatherName', 'text']].map(([l, f, t]) => (
            <div key={f}><label style={label}>{l}</label>
              <input type={t} value={memberForm[f]} onChange={e => setMemberForm({ ...memberForm, [f]: e.target.value })} required style={inp} /></div>
          ))}
          <div><label style={label}>Contact Number *</label>
            <input type="tel" value={memberForm.contactNumber} onChange={e => setMemberForm({ ...memberForm, contactNumber: e.target.value.replace(/\D/g, '') })} maxLength="10" required style={inp} /></div>
          <div><label style={label}>Alternate Contact</label>
            <input type="tel" value={memberForm.alternateContact} onChange={e => setMemberForm({ ...memberForm, alternateContact: e.target.value.replace(/\D/g, '') })} maxLength="10" style={inp} /></div>
          <div><label style={label}>Gender *</label>
            <select value={memberForm.gender} onChange={e => setMemberForm({ ...memberForm, gender: e.target.value })} required style={inp}>
              <option value="">Select</option>{['Male', 'Female', 'Other'].map(g => <option key={g} value={g}>{g}</option>)}</select></div>
          <div><label style={label}>Aadhar Number *</label>
            <input type="text" value={memberForm.aadharNo} onChange={e => setMemberForm({ ...memberForm, aadharNo: e.target.value.replace(/\D/g, '') })} maxLength="12" required style={inp} placeholder="12-digit" /></div>
          <div><label style={label}>Date of Birth *</label>
            <DateInput  max="2100-12-31" value={memberForm.dob} onChange={e => setMemberForm({ ...memberForm, dob: e.target.value })} required style={inp} /></div>
          <div><label style={label}>Marital Status</label>
            <select value={memberForm.maritalStatus} onChange={e => setMemberForm({ ...memberForm, maritalStatus: e.target.value })} style={inp}>
              <option value="">Select</option>{['Single', 'Married', 'Divorced', 'Widowed'].map(s => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label style={label}>Blood Group</label>
            <select value={memberForm.bloodGroup} onChange={e => setMemberForm({ ...memberForm, bloodGroup: e.target.value })} style={inp}>
              <option value="">Select</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(b => <option key={b} value={b}>{b}</option>)}</select></div>
          {[['Permanent Address *', 'permanentAddress', true], ['Communication Address', 'communicationAddress', false], ['Office Address', 'officeAddress', false]].map(([l, f, req]) => (
            <div key={f} style={{ gridColumn: '1 / -1' }}><label style={label}>{l}</label>
              <textarea value={memberForm[f]} onChange={e => setMemberForm({ ...memberForm, [f]: e.target.value })} required={req} style={{ ...inp, minHeight: '80px' }} /></div>
          ))}
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '1rem' }}>
            <button type="submit" disabled={busy} style={{ ...btn, flex: 1 }}>{editingMember ? 'Save Changes' : 'Submit Member Details'}</button>
            <button type="button" onClick={() => setView('main')} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
          </div>
        </form>
      )}

      {/* Renewal form */}
      {rec && view === 'renew' && renewForm && (
        <form onSubmit={submitRenewal}>
          <h3 style={{ color: '#2B4C7E', marginTop: 0 }}>Renew or exit — {rec.id}</h3>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            {[['continue', '✅ Yes, continue the space'], ['exit', '🚪 No, I want to exit']].map(([v, t]) => (
              <label key={v} style={{ flex: 1, minWidth: '220px', padding: '1rem', borderRadius: '8px', cursor: 'pointer', fontWeight: '600', color: '#1f2937',
                border: `2px solid ${renewForm.decision === v ? '#7c3aed' : '#d1d5db'}`, background: renewForm.decision === v ? '#F5F3FF' : '#fff' }}>
                <input type="radio" name="decision" checked={renewForm.decision === v} onChange={() => setRenewForm({ ...renewForm, decision: v })} style={{ marginRight: '0.5rem' }} />{t}
              </label>
            ))}
          </div>

          {renewForm.decision === 'continue' && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                <div><label style={label}>New Start Date *</label>
                  <DateInput  max="2100-12-31" min={addDays(paidThrough(rec), 1)} value={renewForm.startDate} onChange={e => setRenewForm({ ...renewForm, startDate: e.target.value, endDate: clampEnd(monthEnd(e.target.value, renewForm.months || 1)) })} required style={inp} /></div>
                <div><label style={label}>Months *</label>
                  <select value={renewForm.months || 1} onChange={e => setRenewForm({ ...renewForm, months: parseInt(e.target.value, 10), endDate: clampEnd(monthEnd(renewForm.startDate, parseInt(e.target.value, 10))) })} style={inp}>{PERIOD_MONTHS.map(n => <option key={n} value={n}>{n} month{n > 1 ? 's' : ''}</option>)}</select></div>
                <div><label style={label}>New End Date *</label>
                  <DateInput  value={renewForm.endDate} readOnly style={{ ...inp, background: '#f3f4f6' }} /></div>
                <div><label style={label}>Additional members joining *</label>
                  <input type="number" min="0" value={renewForm.addCount} onChange={e => setRenewForm({ ...renewForm, addCount: e.target.value })} required style={inp} /></div>
                {seatsFree(rec, members) > 0 && (
                  <div><label style={label}>Release unused seats (max {seatsFree(rec, members)})</label>
                    <input type="number" min="0" max={seatsFree(rec, members)} value={renewForm.release} onChange={e => setRenewForm({ ...renewForm, release: e.target.value })} style={inp} /></div>
                )}
              </div>

              <h4 style={{ color: '#2B4C7E', marginBottom: '0.5rem' }}>Confirm existing members — untick anyone who is leaving</h4>
              {team.length === 0 && <p style={{ color: '#6b7280', fontStyle: 'italic' }}>No registered members.</p>}
              {team.map(m => {
                const leaving = renewForm.removeIds.includes(m.firebaseId);
                return (
                  <label key={m.firebaseId} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 1rem', border: '1px solid #e5e7eb', borderRadius: '8px', marginBottom: '0.5rem', cursor: 'pointer', background: leaving ? '#FEF2F2' : '#fff', color: '#1f2937' }}>
                    <input type="checkbox" checked={!leaving} onChange={() => setRenewForm({ ...renewForm, removeIds: leaving ? renewForm.removeIds.filter(i => i !== m.firebaseId) : [...renewForm.removeIds, m.firebaseId] })} />
                    <span style={{ textDecoration: leaving ? 'line-through' : 'none' }}><strong>{m.name}</strong> — {m.designation}</span>
                    {leaving && <span style={{ color: '#dc2626', fontSize: '0.85rem' }}>leaving</span>}
                  </label>
                );
              })}
              <div style={{ margin: '1rem 0 1.5rem', padding: '1rem', background: '#F5F3FF', borderRadius: '8px', color: '#1f2937' }}>
                <strong>Total seats after renewal: {renewSeats}</strong>
                <span style={{ color: '#6b7280', fontSize: '0.9rem' }}> = {rec.seats} current − {renewForm.removeIds.length} leaving − {parseInt(renewForm.release) || 0} released + {parseInt(renewForm.addCount) || 0} new</span>
                <p style={{ margin: '0.5rem 0 0', color: '#6b7280', fontSize: '0.85rem' }}>
                  After you pay and StartupTN verifies, you can add the new members' details and edit existing ones here.
                </p>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '1rem' }}>
            <button type="submit" disabled={busy} style={{ ...btn, flex: 1, background: renewForm.decision === 'exit' ? '#dc2626' : '#7c3aed' }}>
              {renewForm.decision === 'exit' ? 'Confirm Exit' : 'Confirm & Continue to Payment'}
            </button>
            <button type="button" onClick={() => setView('main')} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default CoworkPortal;
