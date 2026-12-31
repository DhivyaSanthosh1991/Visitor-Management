// Pure helpers for the coworking lifecycle (registration -> payment -> members -> renewal/exit)

// Renewal opens this many days before the end date (reminder email goes out at 2 days).
export const REMINDER_DAYS_BEFORE_END = 2;
export const RENEWAL_WINDOW_DAYS = 7;

// Shown to users on the payment screen. Edit to match your actual payment details.
export const PAYMENT_INSTRUCTIONS =
  'Pay the coworking fee as communicated by the StartupTN team (UPI / bank transfer), then enter the amount and transaction reference below. Access to member registration opens once StartupTN verifies your payment.';

export const PAYMENT_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Other'];

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export const todayStr = () => toDateStr(new Date());

export const toDateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
};

// Whole days from today to dateStr (negative = already past). null if no/invalid date.
export const daysUntil = (dateStr) => {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d)) return null;
  return Math.round((d - startOfToday()) / 86400000);
};

export const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  return isNaN(d) ? dateStr : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

// Records created before payments existed: approved == already paid, so they keep working.
export const isPaid = (c) =>
  !!c && (c.paymentStatus === 'paid' || (c.paymentStatus === undefined && c.status === 'approved'));

// New requests wait for admin approval before the client can pay.
// Records created before this step (pending, no approvalStatus) also wait for approval.
export const needsApproval = (c) => !!c && c.status === 'pending' && c.approvalStatus !== 'approved';

export const isActive = (c) => !!c && c.status === 'approved' && isPaid(c);
export const isExited = (c) => !!c && c.status === 'exited';

export const activeMembers = (members, id) =>
  (members || []).filter((m) => m.bookingId === id && !m.removed);

// Members can be added only after payment is verified and while seats are free.
export const canAddMembers = (c, members) =>
  isActive(c) && activeMembers(members, c.id).length < parseInt(c.seats || 0);

export const seatsFree = (c, members) =>
  Math.max(0, parseInt(c.seats || 0) - activeMembers(members, c.id).length);

// A booking can run for a year while the rent is paid month by month. 'Paid up to' is the end of the
// latest verified payment period; when it is before the booking end, the next payment (renewal) and the
// reminders follow that date. Otherwise it is simply the booking end date.
export const paidThrough = (c) => {
  const t = c && c.payment && c.payment.periodTo;
  return (t && c.endDate && /^\d{4}-\d{2}-\d{2}$/.test(t) && t < c.endDate) ? t : (c && c.endDate) || '';
};
export const isInstalment = (c) => !!(c && c.endDate) && paidThrough(c) < c.endDate;

// Renewal can be requested when the paid-up date is near/past and nothing is already pending.
export const canRenew = (c) => {
  if (!isActive(c) || c.renewal) return false;
  const left = daysUntil(paidThrough(c));
  return left !== null && left <= RENEWAL_WINDOW_DAYS;
};

// Workspaces whose end date is within the reminder window and not yet reminded for that end date.
export const needsReminder = (c) => {
  if (!isActive(c) || c.renewal) return false;
  const left = daysUntil(paidThrough(c));
  if (left === null || left > REMINDER_DAYS_BEFORE_END) return false;
  return c.reminderSentFor !== paidThrough(c);
};

export const statusMeta = (c) => {
  if (c.status === 'exited') return { label: 'EXITED', color: '#6b7280', bg: 'rgba(107,114,128,0.12)' };
  if (c.status === 'rejected') return { label: 'REJECTED', color: '#dc2626', bg: 'rgba(220,38,38,0.1)' };
  if (c.status === 'approved') return { label: 'ACTIVE', color: '#059669', bg: 'rgba(13,140,79,0.1)' };
  if (needsApproval(c)) return { label: 'AWAITING APPROVAL', color: '#0f766e', bg: 'rgba(15,118,110,0.12)' };
  if (c.paymentStatus === 'submitted') return { label: 'PAYMENT TO VERIFY', color: '#1d4ed8', bg: 'rgba(29,78,216,0.1)' };
  return { label: 'AWAITING PAYMENT', color: '#b45309', bg: 'rgba(245,166,35,0.15)' };
};

// Applies a verified renewal to the record. Returns the updated coworking record.
export const applyRenewal = (c, verifiedOn, seatNos) => {
  const r = c.renewal;
  const prev = {
    cycle: c.cycle || 1,
    startDate: c.startDate,
    endDate: c.endDate,
    seats: c.seats,
    seatNos: Array.isArray(c.seatNos) ? c.seatNos : [],
    payment: c.payment || null,
  };
  // Monthly payment inside a longer booking: the booking dates stay, only the paid-up period moves
  const inst = !!r.instalment;
  return {
    ...c,
    history: [...(c.history || []), prev],
    cycle: (c.cycle || 1) + 1,
    startDate: inst ? c.startDate : r.startDate,
    endDate: inst ? c.endDate : r.endDate,
    seats: String(r.newSeats),
    seatNos: Array.isArray(seatNos) ? seatNos : (Array.isArray(c.seatNos) ? c.seatNos : []),
    status: 'approved',
    paymentStatus: 'paid',
    payment: inst
      ? { ...r.payment, periodFrom: (r.payment && r.payment.periodFrom) || r.startDate, periodTo: (r.payment && r.payment.periodTo) || r.endDate, verifiedOn }
      : { ...r.payment, verifiedOn },
    renewal: null,
    reminderSentFor: null,
  };
};

// ---- Company grouping (admin Members screen) ----
const COMPANY_NOISE = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'co']);

// "Peachpath Services LLP" and "Peachpath services LLP " -> same key; "Oneyes Infotech solutions Pvt Ltd" and "Oneyes infotech Solutions" -> same key
export const companyKey = (name) =>
  (name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w && !COMPANY_NOISE.has(w)).join(' ');

// YYYY-MM for a coworking cycle: from its start date, else from the DDMMYYYY inside the ID (C-DDMMYYYY-001)
export const monthKeyOf = (startDate, id) => {
  if (startDate && /^\d{4}-\d{2}/.test(startDate)) return startDate.slice(0, 7);
  const d = ((id || '').split('-')[1]) || '';
  return d.length >= 8 ? `${d.slice(4, 8)}-${d.slice(2, 4)}` : 'unknown';
};

export const monthLabel = (key) => {
  if (key === 'unknown') return 'Date not recorded';
  const [y, m] = key.split('-');
  return new Date(parseInt(y), parseInt(m) - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
};

// ---- "unread" tracking for the admin badges ----
// Latest thing a client did on a coworking record: registered, or submitted a payment (first cycle or renewal).
export const latestActivity = (c) =>
  [c.createdAt, c.payment?.submittedOn, c.renewal?.payment?.submittedOn].filter(Boolean).sort().pop() || '';

// ---- Hall bookings: is the requested (event) date still ahead? ----
// kind: 'today' | 'upcoming' | 'past'; confirmed = approved (the hall is occupied on that date)
export const hallDateInfo = (b) => {
  if (!b || b.status === 'rejected') return null;
  const d = daysUntil(b.date);
  if (d === null) return null;
  return { kind: d < 0 ? 'past' : d === 0 ? 'today' : 'upcoming', days: d, confirmed: b.status === 'approved' };
};

// ---- Regional hubs: districts, co-working seats, halls ----
export const DISTRICTS = ['Chennai', 'Coimbatore', 'Erode', 'Hosur', 'Madurai', 'Salem', 'Thanjavur', 'Thoothukudi', 'Tirunelveli', 'Trichy', 'Villupuram']; // alphabetical
export const DEFAULT_DISTRICT = 'Chennai'; // records saved before districts existed are all Chennai
// Hubs with no space yet: hidden from public booking forms (still visible to admin)
export const CLOSED_HUBS = ['Trichy'];

// Records saved under an earlier hub name keep working
export const normDistrict = (d) => ({ Cuddalore: 'Villupuram' }[d] || d);
export const districtOf = (c) => normDistrict(c && c.district) || DEFAULT_DISTRICT;
export const hallDistrict = (h) => normDistrict(h && h.district) || DEFAULT_DISTRICT;

export const seatLabel = (n) => `Cowork-${String(n).padStart(3, '0')}`;
// Co-working seats per hub, as zones (a hub with two areas lists both, numbering continues Cowork-001 ...).
// Chennai (CMRL, 10th floor) has its own floor plan in SeatPlan.jsx.
export const COWORK_ZONES = {
  Chennai: [33],
  Coimbatore: [52, 9],
  Erode: [20, 10],
  Hosur: [6],
  Madurai: [20],
  Salem: [30],
  Thanjavur: [20, 12],
  Thoothukudi: [35, 20],
  Tirunelveli: [30],
  Villupuram: [27],
};
export const SEAT_POOLS = Object.fromEntries(Object.entries(COWORK_ZONES).map(([d, z]) =>
  [d, Array.from({ length: z.reduce((a, b) => a + b, 0) }, (_, i) => seatLabel(i + 1))]));
// [{title, seats:[...]}] for hubs that have more than one area
export const seatZonesOf = (district) => {
  const z = COWORK_ZONES[district] || []; let at = 1;
  return z.map((n, i) => { const seats = Array.from({ length: n }, (_, k) => seatLabel(at + k)); at += n; return { title: `Area ${i + 1} · ${n} seats`, seats }; });
};
export const coworkDistricts = () => DISTRICTS.filter(d => !CLOSED_HUBS.includes(d) && (SEAT_POOLS[d] || []).length > 0);

// Halls / meeting rooms per hub (added to Hall Inventory with one click by admin). capacity '' = not provided yet.
export const HALL_KINDS = ['Training / Conference Hall', 'Meeting Room', 'Board Room'];
const TC = HALL_KINDS[0], MR = HALL_KINDS[1], BR = HALL_KINDS[2];
export const REGIONAL_HALLS = [
  ['Madurai', TC, 'Training / Conference Hall', 60], ['Madurai', MR, 'Meeting Hall 1', ''], ['Madurai', MR, 'Meeting Hall 2', ''],
  ['Coimbatore', TC, 'Training / Conference Hall 1', 40], ['Coimbatore', TC, 'Training / Conference Hall 2', 40],
  ['Coimbatore', MR, 'Meeting Hall 1', 4], ['Coimbatore', MR, 'Meeting Hall 2', 4], ['Coimbatore', MR, 'Meeting Hall 3', 8], ['Coimbatore', BR, 'Board Room', 20],
  ['Villupuram', MR, 'Meeting Hall', 7], ['Villupuram', TC, 'Training / Conference Room', 24],
  ['Salem', TC, 'Training Hall', 50], ['Salem', BR, 'Board Room', ''],
  ['Erode', TC, 'Training Hall', 56], ['Erode', BR, 'Board Room', 10], ['Erode', MR, 'Meeting Hall', 4],
  ['Tirunelveli', TC, 'Training Hall', ''],
  ['Thoothukudi', BR, 'Board Room', 10], ['Thoothukudi', MR, 'Meeting Hall 1', 4], ['Thoothukudi', MR, 'Meeting Hall 2', 4], ['Thoothukudi', TC, 'Conference / Training Hall', 60],
  ['Thanjavur', MR, 'Meeting Hall 1', 4], ['Thanjavur', MR, 'Meeting Hall 2', 4], ['Thanjavur', TC, 'Training Hall', 50], ['Thanjavur', BR, 'Board Room', 15],
  ['Hosur', MR, 'Meeting Room', ''],
].map(([district, kind, name, capacity]) => ({ district, kind, name, capacity }));
// Name stored on a booking. Chennai keeps the plain hall name so existing bookings group together.
export const hallLabel = (h) => (h ? (hallDistrict(h) === DEFAULT_DISTRICT ? h.name : `${h.name} (${hallDistrict(h)})`) : '');
export const seatPoolOf = (district) => SEAT_POOLS[district] || [];

// A booking holds its seats from approval until it is exited or rejected
export const holdsSeats = (c) => !!c && c.status !== 'rejected' && c.status !== 'exited' && c.approvalStatus !== 'rejected' &&
  (c.status === 'approved' || c.approvalStatus === 'approved');

export const seatsOf = (c) => (c && Array.isArray(c.seatNos) ? c.seatNos : []);

// seat -> booking that currently holds it (optionally ignoring one record, e.g. the one being edited)
export const seatOccupancy = (coworking, district, ignoreId = null) => {
  const map = {};
  (coworking || []).forEach((c) => {
    if (!holdsSeats(c) || districtOf(c) !== district || c.id === ignoreId) return;
    seatsOf(c).forEach((s) => { map[s] = c; });
  });
  return map;
};

export const vacantSeats = (coworking, district, ignoreId = null) => {
  const occ = seatOccupancy(coworking, district, ignoreId);
  return seatPoolOf(district).filter((s) => !occ[s]);
};

// Seats given by the admin for the existing companies (applied once from the Coworking tab)
export const INITIAL_SEATS = [
  { company: 'GEMS Intelligence', seats: ['Cowork-001', 'Cowork-002'] },
  { company: 'EGROW BUSINESS ADVISORY', seats: ['Cowork-003'] },
  { company: 'APK CHEMICALS', seats: ['Cowork-004'] },
  { company: 'YaaraLabs', seats: ['Cowork-005', 'Cowork-006', 'Cowork-007', 'Cowork-008', 'Cowork-009', 'Cowork-014'] },
  { company: 'TETRAWINGS AVIATION PRIVATE LIMITED', seats: ['Cowork-010'] },
  { company: 'Shortfundly', seats: ['Cowork-011', 'Cowork-015', 'Cowork-016', 'Cowork-017', 'Cowork-018'] },
  { company: 'Peachpath services LLP', seats: ['Cowork-012'] },
  { company: 'Firstmelon Software Systems Private Limited', seats: ['Cowork-013'] },
  { company: 'Oneyes Infotech solutions Pvt Ltd', seats: ['Cowork-020', 'Cowork-021'] },
];

// Works out which live bookings each seeded company matches, and how to split its seats between them
export const planInitialSeats = (coworking) => {
  const live = (coworking || []).filter((c) => holdsSeats(c) && districtOf(c) === DEFAULT_DISTRICT);
  return INITIAL_SEATS.map((row) => {
    const key = companyKey(row.company);
    let recs = live.filter((c) => companyKey(c.company) === key);
    if (!recs.length) recs = live.filter((c) => { const k = companyKey(c.company); return k && (k.startsWith(key) || key.startsWith(k)); });
    recs = [...recs].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const want = recs.reduce((n, r) => n + (parseInt(r.seats, 10) || 0), 0);
    const assignments = [];
    let i = 0;
    recs.forEach((r) => {
      const n = parseInt(r.seats, 10) || 0;
      assignments.push({ rec: r, seatNos: row.seats.slice(i, i + n) });
      i += n;
    });
    const already = recs.length > 0 && recs.every((r) => JSON.stringify(seatsOf(r)) === JSON.stringify(assignments.find((a) => a.rec === r).seatNos));
    let problem = '';
    const occ = seatOccupancy(coworking, DEFAULT_DISTRICT);
    const taken = row.seats.find((x) => occ[x] && !recs.includes(occ[x]));
    if (taken) problem = `${taken} is already held by ${occ[taken].company}`;
    else if (!recs.length) problem = 'No active booking found for this company name';
    else if (want !== row.seats.length) problem = `Booking(s) have ${want} seat(s) but ${row.seats.length} seat number(s) were given`;
    return { ...row, recs, assignments, want, already, problem };
  });
};

// ---- Agreements (short-term usage agreement / sub-lease agreement) ----
export const AGREEMENT = {
  SHORT_MAX_MONTHS: 3,   // up to and including 3 months -> short agreement, longer -> sub-lease agreement
  RATE_PER_SEAT: 5000,   // monthly lease rent per seat (Schedule B), excl. GST
  GST_PCT: 18,
  DEPOSIT_MONTHS: 2,     // security deposit = 2 months' rent
  SMARTCARD_PCT: 20,     // Smart Card concession
};

// Where each hub's co-working space is, who owns/manages the building, and the monthly rent per seat (excl. GST).
// The agreement is always between the Lessee and StartupTN Head Office (Chennai); only these details change per hub.
// Fill in a hub's address / building / rate here (or type them in the Issue-agreement box each time).
export const HUB_INFO = {
  Chennai: {
    address: '10th Floor, CMRL Head Office Building, Nandanam, Chennai \u2013 600 035', building: 'CMRL', wholeOf: 'the 10th Floor', rate: 5000, dayRate: 200,
    possession: 'the Lessor is in physical possession of 22,700 sq. ft. on the 10th Floor of the CMRL Head Office Complex and has the right to create its own interior fit-out and also the right to sub-lease part of its premises to any third party, subject to the terms and conditions agreed between M/s. CMRL and M/s. Tamil Nadu Startup and Innovation Mission, and has invited applications from interested eligible startups for making use of the co-working space on a sub-lease basis.',
  },
  Coimbatore: { address: 'StartupTN Coimbatore Regional Hub, Biotech Council for Establishment of Centre of Excellence in Biotechnology, CPMB&B, TNAU, Coimbatore \u2013 641 003', building: 'TNAU', rate: 5000, dayRate: 200 },
  Erode: { address: 'StartupTN Erode Regional Hub, 5th Floor (left wing), Old Collectorate, Erode \u2013 638 011', building: 'Erode District Administration', rate: 3000, dayRate: 100 },
  Hosur: { address: 'StartupTN Hosur Hub, SIPCOT Industrial Innovation Centre (FORT), Plot No. CP-3 & CP-4 (Near TVS Academy), SIPCOT Industrial Complex, Phase II, Moranapalli, Hosur \u2013 635 109', building: 'SIPCOT', rate: 3000, dayRate: 100 },
  Madurai: { address: 'StartupTN Madurai Regional Hub, Pillar Hall, Ground Floor, Madurai Corporation, Madurai \u2013 625 002', building: 'Madurai Corporation', rate: 3000, dayRate: 100 },
  Salem: { address: 'StartupTN Salem Regional Hub, 104/7, 4th Floor, SPC Bhavan, Manivannan Street, Opp. New Bus Stand, Salem \u2013 636 004', building: 'SPC Bhavan management', rate: 3000, dayRate: 100 },
  Thanjavur: { address: 'StartupTN Thanjavur Regional Hub, TIDEL Neo Ltd IT Park, Ground Floor, Trichy Main Road, AVP Azhagammal Nagar, Pillaiyarpatti, Tamil Nadu \u2013 613 005', building: 'TIDEL Neo', rate: 3000, dayRate: 100 },
  Thoothukudi: { address: 'StartupTN Thoothukudi Regional Hub, Shop No. 1-4, 2nd Floor, Old Bus Stand, Meenakshipuram, Thoothukudi, Tamil Nadu \u2013 628 002', building: '', rate: 3000, dayRate: 100 },
  Tirunelveli: { address: 'StartupTN Tirunelveli Regional Hub, II Floor, Tirunelveli Corporation Smart City Incubation Centre, Swami Nellaiappar Temple Highway, VOC Manimandapam Road, Thirunagar, Tirunelveli Town, Tirunelveli \u2013 627 001 (near Tirunelveli Corporation Trade Centre)', building: 'Tirunelveli Corporation', rate: 3000, dayRate: 100 },
  Trichy: { address: 'StartupTN Trichy Regional Hub, Ground Floor, Trichy District Collector Office, Raja Colony, Tiruchirappalli, Tamil Nadu \u2013 620 001', building: 'Trichy District Administration', rate: 3000, dayRate: 100 },
  Villupuram: { address: 'StartupTN Villupuram Regional Hub, TIDEL NEO - Thiruchitrambalam, Ground Floor, Thiruchitrambalam-Koot Road, Koot Road, Thiruchitrambalam District, Tamil Nadu \u2013 605 111', building: 'TIDEL Neo', rate: 3000, dayRate: 100 },
};
export const hubInfo = (d) => {
  const h = HUB_INFO[d] || {};
  const address = h.address || '', building = h.building || '';
  return {
    address, building, rate: h.rate || AGREEMENT.RATE_PER_SEAT,
    wholeOf: h.wholeOf || 'the co-working premises',
    possession: h.possession || `the Lessor is in possession of the co-working premises at ${address || '[premises address]'} and has the right to create its own interior fit-out and also the right to sub-lease part of its premises to any third party, subject to the terms and conditions agreed with ${building || 'the building owner'}, and has invited applications from interested eligible startups for making use of the co-working space on a sub-lease basis.`,
  };
};

export const addMonthsStr = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00`);
  const day = d.getDate();
  d.setMonth(d.getMonth() + n);
  if (d.getDate() !== day) d.setDate(0); // 31 Nov -> 30 Nov
  return toDateStr(d);
};

// A period always runs from a day to the day before the same day next month: 7 Dec -> 6 Jan, 30 Jan -> 27 Feb (short month), 9 Jan -> 8 Feb
export const monthEnd = (startDate, months = 1) => (startDate ? addDays(addMonthsStr(startDate, months), -1) : '');
export const PERIOD_MONTHS = [1, 2, 3, 4, 5, 6, 9, 12];

// 'short' when the end date falls within 3 calendar months of the start date, else 'long'
export const agreementTypeOf = (c) => {
  if (!c || !c.startDate || !c.endDate) return 'short';
  const limit = addDays(addMonthsStr(c.startDate, AGREEMENT.SHORT_MAX_MONTHS), -1);
  return c.endDate <= limit ? 'short' : 'long';
};

// "3 months", "1 month 5 days", "10 days"
export const termText = (startDate, endDate) => {
  if (!startDate || !endDate) return '';
  let months = 0;
  while (addDays(addMonthsStr(startDate, months + 1), -1) <= endDate) months++;
  const rest = Math.round((new Date(`${endDate}T00:00:00`) - new Date(`${addMonthsStr(startDate, months)}T00:00:00`)) / 86400000) + 1;
  const days = rest > 0 && months > 0 ? rest : (months === 0 ? rest : 0);
  const parts = [];
  if (months) parts.push(`${months} month${months > 1 ? 's' : ''}`);
  if (days > 0) parts.push(`${days} day${days > 1 ? 's' : ''}`);
  return parts.join(' ') || '1 day';
};

export const hasSmartCard = (c) => !!(c && String(c.smartCard || '').trim());
// The concession applies only to Smart Cards whose number matched the company name
// Cards checked before the DPIIT column was read have no `dpiit` flag and stay eligible until they are re-checked.
export const smartCardOk = (c) => hasSmartCard(c) && !!(c.smartCardCheck && c.smartCardCheck.status === 'verified' && c.smartCardCheck.dpiit !== false);
export const smartCardNonDpiit = (c) => hasSmartCard(c) && !!(c.smartCardCheck && c.smartCardCheck.status === 'verified' && c.smartCardCheck.dpiit === false);
export const hubRate = (c) => hubInfo(districtOf(c)).rate;
export const ratePerSeat = (c) =>
  Math.round(hubRate(c) * (smartCardOk(c) ? (100 - AGREEMENT.SMARTCARD_PCT) / 100 : 1) * 100) / 100;
export const monthlyRent = (c) => Math.round(ratePerSeat(c) * (parseInt(c.seats, 10) || 0) * 100) / 100;
// Refundable deposit: two months' rent. No GST, because the deposit is refundable.
// A renewal for more than 3 months is a long (sub-lease) term: rent is paid month by month and the deposit is due with the first month
export const renewalLong = (c) => !!(c && c.renewal && c.renewal.startDate && c.renewal.endDate && agreementTypeOf({ startDate: c.renewal.startDate, endDate: c.renewal.endDate }) === 'long');
// The record as it will be once the pending renewal goes through (seats and term), used for the deposit amount
const termRec = (c) => (renewalLong(c) ? { ...c, seats: c.renewal.newSeats || c.seats, startDate: c.renewal.startDate, endDate: c.renewal.endDate } : c);
// The Smart Card discount applies to the rent only; the deposit is always at the full seat rate
export const depositBase = (c) => { const t = termRec(c); return Math.round(hubRate(t) * (parseInt(t.seats, 10) || 0) * AGREEMENT.DEPOSIT_MONTHS * 100) / 100; };
export const depositDue = (c) => depositBase(c);

// Rent due for a payment period, incl. GST: monthly rent x whole months (at least 1)
export const wholeMonthsIn = (from, to) => { if (!from || !to || to < from) return 0; let m = 0; while (addDays(addMonthsStr(from, m + 1), -1) <= to) m++; return m; };
export const rentGrossMonth = (c) => { const r = monthlyRent(c); return Math.round((r + r * AGREEMENT.GST_PCT / 100) * 100) / 100; };
export const rentDueFor = (c, from, to) => Math.round(rentGrossMonth(c) * Math.max(1, wholeMonthsIn(from, to)) * 100) / 100;

export const needsDeposit = (c) => isActive(c) && (agreementTypeOf(c) === 'long' || renewalLong(c));
export const depositStatus = (c) => (c && c.deposit && c.deposit.status) || 'none'; // none | submitted | verified
export const depositOk = (c) => !needsDeposit(c) || depositStatus(c) === 'verified';

export const agreementsOf = (c) => (c && Array.isArray(c.agreements) ? c.agreements : []);
export const agreementForCycle = (c) => agreementsOf(c).filter(a => a.cycle === (c.cycle || 1)).slice(-1)[0] || null;
export const inr = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// ---------- Payment reference checks & pulling back a verification ----------
export const normRef = (s) => String(s || '').toLowerCase().replace(/[\s\-_/]/g, '');
// A payment made in parts has several reference numbers, typed with commas, semicolons, "&", "+" or new lines
export const splitRefs = (s) => String(s || '').split(/[,;&+\n]+/).map(x => x.trim()).filter(Boolean);

// Every reference number a record has ever used (initial, renewal, earlier cycles, deposit)
export const refsOf = (c) => {
  const out = [];
  const add = (p, label) => { if (p && p.reference) splitRefs(p.reference).forEach(r => out.push({ ref: r, label })); };
  add(c.payment, c.renewal ? `cycle ${c.cycle || 1} payment` : 'current payment');
  add(c.renewal && c.renewal.payment, 'pending renewal payment');
  (c.history || []).forEach(h => add(h.payment, `cycle ${h.cycle} payment`));
  add(c.deposit && c.deposit.payment, 'security deposit');
  return out;
};

// Reasons a reference number looks wrong: it is a Coworking ID, or already used somewhere else.
// `skipLabel` leaves out the payment being checked (the one the reference itself came from).
export const refProblems = (records, rec, ref, skipLabel = null) => {
  const list = splitRefs(ref);
  const out = [];
  const seen = new Set();
  list.forEach(one => {
    const n = normRef(one);
    if (!n) return;
    if (seen.has(n)) { out.push(`"${one}" is entered more than once.`); return; }
    seen.add(n);
    if (records.some(r => normRef(r.id) === n))
      out.push(`"${one}" is a Booking / Coworking ID${normRef(rec.id) === n ? ' (their own)' : ''}, not a bank / UPI transaction number.`);
    records.forEach(r => refsOf(r).forEach(x => {
      if (normRef(x.ref) !== n) return;
      if (r.firebaseId === rec.firebaseId && x.label === skipLabel) return;
      out.push(`"${one}" is already used by ${r.company || r.organization || r.name || r.organizerName} (${r.id}) for ${x.label}.`);
    }));
  });
  return out;
};

// Can the latest verification be pulled back? (only when no newer renewal is pending)
export const canPullBack = (c) =>
  !!c && !c.renewal && c.status === 'approved' && c.paymentStatus === 'paid' && !!(c.payment && c.payment.verifiedOn);

// Undo a verification: a renewal goes back to "payment submitted" (previous cycle restored);
// a first payment goes back to "submitted / awaiting verification".
export const pullBackVerification = (c) => {
  const { verifiedOn, ...pay } = c.payment || {};
  const hist = Array.isArray(c.history) ? c.history : [];
  const prev = hist[hist.length - 1];
  if (prev && (c.cycle || 1) > 1 && prev.cycle === (c.cycle || 1) - 1) {
    const seatsNow = parseInt(c.seats, 10) || 0;
    const seatsPrev = parseInt(prev.seats, 10) || 0;
    return {
      ...c, history: hist.slice(0, -1), cycle: prev.cycle,
      startDate: prev.startDate, endDate: prev.endDate, seats: String(prev.seats),
      seatNos: Array.isArray(prev.seatNos) ? prev.seatNos : [],
      status: 'approved', paymentStatus: 'paid', payment: prev.payment || null, reminderSentFor: null,
      renewal: { startDate: c.startDate, endDate: c.endDate, newSeats: String(seatsNow), removeIds: [], release: [],
        addCount: Math.max(0, seatsNow - seatsPrev), paymentStatus: 'submitted', payment: pay }
    };
  }
  return { ...c, status: 'pending', paymentStatus: 'submitted', payment: pay, reminderSentFor: null };
};

// Deposit refund when the member leaves: 'pending' until StartupTN pays it back and records it
export const depositHeld = (c) => !!(c && c.deposit && (c.deposit.status === 'verified' || c.deposit.status === 'part') && parseFloat(c.deposit.amount) > 0);
export const withExitRefund = (c) => depositHeld(c)
  ? { ...c, deposit: { ...c.deposit, refund: (c.deposit.refund && c.deposit.refund.status === 'refunded') ? c.deposit.refund : { status: 'pending', amount: parseFloat(c.deposit.amount) || 0, requestedOn: new Date().toLocaleString() } } }
  : c;
