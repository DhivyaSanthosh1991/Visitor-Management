import DateInput from './DateInput';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Users, Calendar, Download, Edit2, Trash2, CheckCircle, XCircle, Building, LogOut, MapPin, Mail, Phone, Briefcase, Plus, Minus, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import CoworkPortal from './CoworkPortal';
import CoworkMembersAdmin from './CoworkMembersAdmin';
import SeatPlan from './SeatPlan';
import { INVOICE, hubCode, buildInvoice, invoiceBase64, downloadInvoice, taxableFromGross, taxFor, INVOICE_START, todayIso, addDaysIso, isProforma, dmy, invDate, money, r2 } from './invoice';
import SmartCardNote from './SmartCardNote';
import { mailEnabled, reserveInvoiceNo, sendInvoiceMail, sendPaymentConfirmation, sendAdminEmail, issueAgreement, sendSignedAgreement, checkSmartCard, getSignatures } from './mailer';
import {
  daysUntil, formatDate, needsReminder, applyRenewal, paidThrough, isInstalment, withExitRefund, depositHeld, statusMeta, isActive, isPaid, needsApproval,
  companyKey, monthKeyOf, monthLabel, latestActivity, hallDateInfo, RENEWAL_WINDOW_DAYS,
  DISTRICTS, CLOSED_HUBS, coworkDistricts, hallDistrict, hallLabel, HALL_KINDS, REGIONAL_HALLS, districtOf, seatsOf, seatPoolOf, seatOccupancy, vacantSeats, holdsSeats, planInitialSeats,
  PAYMENT_MODES, rentDueFor, monthEnd, PERIOD_MONTHS, AGREEMENT, agreementTypeOf, termText, hasSmartCard, smartCardNonDpiit, ratePerSeat, monthlyRent, depositDue, needsDeposit, depositStatus,
  agreementsOf, agreementForCycle, inr, smartCardOk
, refProblems, canPullBack, pullBackVerification, normRef, normDistrict, hubInfo, hubRate
} from './coworkUtils';
import {
  getVisitors, addVisitor, updateVisitor, deleteVisitor,
  getEvents, addEvent, updateEvent, deleteEvent,
  getHalls, addHall, updateHall, deleteHall,
  getBookings, addBooking, updateBooking as updateBookingFirebase, deleteBooking,
  getCoworking, addCoworking, updateCoworking as updateCoworkingFirebase, deleteCoworking,
  getCoworkingMembers, deleteCoworkingMember, updateCoworkingMember,
  archiveMonthData, getMonthlyArchives, deleteMonthRecords,
  addFeedback, getFeedback, deleteFeedback, listenToCoworking, listenToFeedback,
  getHubManager, getHubManagers, saveHubManager, deleteHubManager
} from './firebaseUtils';

// Mailbox used when sending emails from Gmail (opens Gmail signed in as this account)
const SENDER_EMAIL = 'workspace@startuptn.in';

// Visit date as YYYY-MM-DD. Older entries were saved in the browser's own format (28/12/2026, 12/28/2026 or 2026-12-23),
// so read every form instead of assuming one.
const visitDateOf = (v) => {
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v.visitDate || '')) return v.visitDate;
  const t = String((v && v.time) || '').trim().split(/[ ,T]/)[0];
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(t);
  if (!m) return '';
  let d = parseInt(m[1], 10), mo = parseInt(m[2], 10);
  if (mo > 12 && d <= 12) { const x = d; d = mo; mo = x; } // m/d/yyyy written by an American-format browser
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const VisitorManagementSystem = () => {
  const [isAdmin, setIsAdmin] = useState(false);
  // Hub managers see and change their own hub only. null = full admin.
  const [hubRole, setHubRole] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const hubOf = hubRole ? hubRole.hub : null;
  const hubChoices = hubOf ? [hubOf] : DISTRICTS;
  const [hmList, setHmList] = useState([]);
  const [hmForm, setHmForm] = useState({ email: '', name: '', hub: '' });
  const [tab, setTab] = useState('home');
  const [loginData, setLoginData] = useState({ user: '', pass: '' });
  const [emailModal, setEmailModal] = useState(null);
  const [verifyModal, setVerifyModal] = useState(null);
  const [swapModal, setSwapModal] = useState(null);
  const [invModal, setInvModal] = useState(null);
  const [cMonths, setCMonths] = useState(1);
  const [hallPay, setHallPay] = useState(null);
  const [invLookup, setInvLookup] = useState({ id: '', email: '', found: null, error: '', busy: false });
  const [invBusy, setInvBusy] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [seatModal, setSeatModal] = useState(null);       // seat allocation dialog (approve / renewal / change)
  const [initSeatModal, setInitSeatModal] = useState(false); // one-time seat numbers for existing companies
  const [seatMapOpen, setSeatMapOpen] = useState(false);
  const [seatMapDistrict, setSeatMapDistrict] = useState('Chennai');
  const [districtFilter, setDistrictFilter] = useState('');
  
  const [visitors, setVisitors] = useState([]);
  const [events, setEvents] = useState([]);
  const [halls, setHalls] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [coworking, setCoworking] = useState([]);
  // Search/Filter states
const [visitorSearch, setVisitorSearch] = useState('');
  const [accHover, setAccHover] = useState(null);
  // Blocks double-clicks: a second click while the first save is still running is ignored.
  const submitLock = useRef(false);
  const once = (fn) => async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (submitLock.current) return;
    submitLock.current = true;
    try { await fn(e); } finally { submitLock.current = false; }
  };
  const norm = (x) => String(x ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const todayIdStamp = () => new Date().toLocaleDateString('en-GB').split('/').join('');
const [visitorDateFrom, setVisitorDateFrom] = useState('');
  const [visitorPage, setVisitorPage] = useState(1);
  const VISITORS_PER_PAGE = 20;
  const [visitorMonth, setVisitorMonth] = useState(() => todayStr().slice(0, 7));
const [visitorDateTo, setVisitorDateTo] = useState('');
const [selectedVisitors, setSelectedVisitors] = useState([]);
const [bookingSearch, setBookingSearch] = useState('');
const [bookingStatusFilter, setBookingStatusFilter] = useState('all');
  const [bookingHub, setBookingHub] = useState('');
const [coworkingSearch, setCoworkingSearch] = useState('');
const [coworkingStatusFilter, setCoworkingStatusFilter] = useState('all');
  
  const lastHub = () => { try { const q = new URLSearchParams(window.location.search).get('hub'); const m = q && DISTRICTS.find(d => d.toLowerCase() === q.trim().toLowerCase()); return m || hubOf || localStorage.getItem('vms_visitor_hub') || ''; } catch (e) { return hubOf || ''; } };
  const hubLink = (() => { try { const q = new URLSearchParams(window.location.search).get('hub'); return (q && DISTRICTS.find(d => d.toLowerCase() === q.trim().toLowerCase())) || ''; } catch (e) { return ''; } })();
  const [visitorHub, setVisitorHub] = useState('');
  useEffect(() => { setVisitorPage(1); }, [visitorSearch, visitorDateFrom, visitorDateTo, visitorHub]);
  const [vForm, setVForm] = useState({ prefix: 'Mr', name: '', email: '', phone: '', countryCode: '+91', company: '', purpose: '', toMeet: '', district: lastHub(), accompanying: [] });
  const [eForm, setEForm] = useState({ eventName: '', organizer: '', partner: '', type: '', date: '', start: '', end: '', venue: '', desc: '', max: '', district: hubOf || 'Chennai' });
  const [hForm, setHForm] = useState({ name: '', capacity: '', avail: 'available', district: hubOf || 'Chennai', kind: '' });
  const [bForm, setBForm] = useState({ 
    hallId: '', hallName: '', organizerName: '', email: '', 
    phone: '', countryCode: '+91', organization: '', purpose: '', 
    date: '', start: '', end: '', attendees: '', req: '',
    address: '', gstin: '', smartCard: '', district: hubLink
  });
  const [cForm, setCForm] = useState({ 
    name: '', email: '', phone: '', countryCode: '+91', alternatePhone: '',
    company: '', designation: '', gender: '', seats: '', startDate: '', endDate: '', purpose: '',
    address: '', gstin: '', smartCard: '', district: hubLink
  });
  const [regForm, setRegForm] = useState({ 
    eventId: '', name: '', email: '', phone: '', countryCode: '+91', 
    company: '', designation: '', accompanying: [] 
  });
  
  const [editV, setEditV] = useState(null);
  const [evHub, setEvHub] = useState('');
  const [editE, setEditE] = useState(null);
  const [editH, setEditH] = useState(null);
  const [editB, setEditB] = useState(null);
  const [editC, setEditC] = useState(null);
  const [expandedCompany, setExpandedCompany] = useState(null);
  const [coworkingMembers, setCoworkingMembers] = useState([]);
  const [portalId, setPortalId] = useState('');
  const [hallOpen, setHallOpen] = useState({}); // hall key -> expanded? (all start collapsed)
  const [groupOpen, setGroupOpen] = useState({}); // company key -> true/false (explicit open/close by admin)
  const [quickFilter, setQuickFilter] = useState(''); // '', new, verify, awaiting, renewal, active, exited, rejected

  // Admin "unread" markers (kept in this browser). Opening a tab marks its items as read.
  const readSeen = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
  const [seenCow, setSeenCow] = useState(() => readSeen('stn_seen_coworking', new Date().toISOString())); // first run: don't flag old history
  const [seenFb, setSeenFb] = useState(() => readSeen('stn_seen_feedback', ''));
  const [tagCow, setTagCow] = useState(seenCow);   // "NEW" tags stay visible while you are on the tab
  const [tagFb, setTagFb] = useState(seenFb);
  const badgeStyle = { position: 'absolute', top: '6px', right: '6px', background: '#dc2626', color: '#fff', borderRadius: '9px', minWidth: '18px', height: '18px', padding: '0 4px', fontSize: '0.7rem', display: 'flex', alignItems: 'center', justifyContent: 'center' };
  const [agrModal, setAgrModal] = useState(null); // admin 'Issue agreement' dialog
  const [exitModal, setExitModal] = useState(null); // { c, date, note } - admin 'Mark Exited' dialog
  const [monthlyArchives, setMonthlyArchives] = useState([]);
  const [archiveMonth, setArchiveMonth] = useState('');
  const [reportHub, setReportHub] = useState(''); // '' = all hubs
  const [archiving, setArchiving] = useState(false);
  const [visitorSortDir, setVisitorSortDir] = useState('desc');
  const [feedbacks, setFeedbacks] = useState([]);
  const [feedbackForm, setFeedbackForm] = useState({
    name: '', email: '', phone: '', category: '', rating: '', message: ''
  });
  const [feedbackFilter, setFeedbackFilter] = useState('all');
  const unreadCow = coworking.filter(c => latestActivity(c) > seenCow).length;
  const unreadFb = feedbacks.filter(f => (f.createdAt || '') > seenFb).length;

  // Generate auto ID
    const generateId = (prefix, existingItems) => {
    const today = new Date();
    const dateStr = today.toLocaleDateString('en-GB').split('/').join('');
    const todayItems = existingItems.filter(item => item.id?.startsWith(`${prefix}-${dateStr}`));
    
    // Find the highest existing sequence number for today to avoid duplicates
    let maxSeq = 0;
    todayItems.forEach(item => {
      const parts = (item.id || '').split('-');
      const seq = parseInt(parts[parts.length - 1] || '0');
      if (seq > maxSeq) maxSeq = seq;
    });
    
    const nextSeq = (maxSeq + 1).toString().padStart(3, '0');
    return `${prefix}-${dateStr}-${nextSeq}`;
  };
  
  // Get today's date
  const getTodayDate = () => {
    return new Date().toISOString().split('T')[0];
  };
  
  // Validate phone
  const validatePhone = (phone, countryCode) => {
    if (countryCode === '+91') {
      return /^[6-9]\d{9}$/.test(phone);
    }
    return phone.length >= 10;
  };
  
  // Get upcoming events
  const getUpcomingEvents = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return events.filter(event => {
      const eventDate = new Date(event.date);
      return eventDate >= today;
    });
  };
  
  // Check hall availability
  // Halls open for public booking, grouped by hub
  const openHalls = halls.filter(h => h.avail === 'available' && !CLOSED_HUBS.includes(hallDistrict(h)));
  const hallHubs = DISTRICTS.filter(d => openHalls.some(h => hallDistrict(h) === d));
  const hubHalls = openHalls.filter(h => hallDistrict(h) === bForm.district);
  const isHallAvailable = (hallId, date) => {
    const approvedBookings = bookings.filter(b => 
      b.hallId === hallId && 
      b.date === date && 
      b.status === 'approved'
    );
    return approvedBookings.length;
  };

  // ✅ FIX: Filter functions MOVED OUTSIDE exportToExcel
  const getFilteredVisitors = () => {
    return visitors.filter(v => {
      const vh = normDistrict(v.district) || 'Chennai';
      if (hubOf ? vh !== hubOf : (visitorHub && vh !== visitorHub)) return false;
      const accText = (Array.isArray(v.accompanying) ? v.accompanying : [])
        .map(a => `${a.name || ''} ${a.company || ''} ${a.countryCode || ''}${a.phone || ''}`).join(' ');
      const haystack = [v.id, v.prefix, v.name, v.email, v.phone, v.fullPhone, v.company, v.purpose, v.toMeet, v.time, v.district, accText]
        .map(x => String(x ?? '').toLowerCase()).join(' | ');
      const terms = visitorSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
      const matchesSearch = terms.every(t => haystack.includes(t));

      // Date range filter (inclusive); an entry whose date cannot be read is left out when a range is chosen
      let matchesDate = true;
      if (visitorDateFrom || visitorDateTo) {
        const vd = visitDateOf(v);
        matchesDate = !!vd && (!visitorDateFrom || vd >= visitorDateFrom) && (!visitorDateTo || vd <= visitorDateTo);
      }

      return matchesSearch && matchesDate;
    }).sort((a, b) => visitDateOf(b).localeCompare(visitDateOf(a)) || String(b.id).localeCompare(String(a.id)));
  };

  // 20 visitors per page, with Previous / Next and page numbers
  const visitorPager = () => {
    const total = getFilteredVisitors().length;
    const pages = Math.max(Math.ceil(total / VISITORS_PER_PAGE), 1);
    const cur = Math.min(visitorPage, pages);
    if (total <= VISITORS_PER_PAGE) return null;
    const nums = Array.from({ length: pages }, (_, i) => i + 1).filter(n => n === 1 || n === pages || Math.abs(n - cur) <= 2);
    const pb = (on, dis) => ({ padding: '0.35rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: on ? '#2B4C7E' : 'white', color: on ? 'white' : '#2B4C7E', cursor: dis ? 'default' : 'pointer', opacity: dis ? 0.5 : 1, fontWeight: on ? '700' : '500' });
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center', margin: '0.75rem 0' }}>
        <span style={{ color: '#6b7280', fontSize: '0.85rem', marginRight: '0.5rem' }}>{(cur - 1) * VISITORS_PER_PAGE + 1}-{Math.min(cur * VISITORS_PER_PAGE, total)} of {total}</span>
        <button disabled={cur === 1} onClick={() => setVisitorPage(cur - 1)} style={pb(false, cur === 1)}>‹ Previous</button>
        {nums.map((n, i) => <React.Fragment key={n}>{i > 0 && n - nums[i - 1] > 1 && <span style={{ color: '#6b7280' }}>…</span>}<button onClick={() => setVisitorPage(n)} style={pb(n === cur, false)}>{n}</button></React.Fragment>)}
        <button disabled={cur === pages} onClick={() => setVisitorPage(cur + 1)} style={pb(false, cur === pages)}>Next ›</button>
      </div>);
  };

  const getFilteredBookings = () => {
    return bookings.filter(b => {
      const matchesSearch = b.id?.toLowerCase().includes(bookingSearch.toLowerCase()) ||
        b.organizerName?.toLowerCase().includes(bookingSearch.toLowerCase()) ||
        b.organization?.toLowerCase().includes(bookingSearch.toLowerCase()) ||
        b.date?.toLowerCase().includes(bookingSearch.toLowerCase()) ||
        b.hallName?.toLowerCase().includes(bookingSearch.toLowerCase());
      
      const matchesStatus = bookingStatusFilter === 'all' || (bookingStatusFilter === 'invoice' ? needsInvoice('hall', b) : b.status === bookingStatusFilter);
      
      const matchesHub = !bookingHub || bookingHubOf(b) === bookingHub;

      return matchesSearch && matchesStatus && matchesHub;
    });
  };
  const bookingHubOf = (b) => normDistrict(b.district) || hallDistrict(halls.find(h => h.id === b.hallId)) || 'Chennai';

  // What does the admin need to do with this coworking record?
  // From 1 Jan 2027 the admin gets a "Generate invoice" flag on every paid booking that has no invoice yet (December 2026 invoices were made by hand).
  // Hub managers never see it: only the admin generates and sends invoices.
  const isoOf = (v) => { const t = Date.parse(v || ''); return isNaN(t) ? '' : new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const needsInvoice = (kind, rec) => {
    if (hubOf || todayIso() < INVOICE_START) return false;
    const inv = rec.invoices || [];
    if (kind === 'hall') return rec.status === 'approved' && rec.paymentStatus === 'paid' && String(rec.date || '') >= INVOICE_START && !inv.some(i => !isProforma(i));
    const p = rec.payment || {};
    if (rec.paymentStatus !== 'paid' || !(parseFloat(p.amount) > 0)) return false;
    if ((isoOf(p.verifiedOn) || String(rec.startDate || '')) < INVOICE_START) return false;
    return !inv.some(i => i.key === `cowork|${rec.id}|rent-${rec.cycle || 1}`);
  };
  const cowFlags = (c) => {
    const payState = c.renewal ? c.renewal.paymentStatus : c.paymentStatus;
    return {
      isNew: latestActivity(c) > tagCow,
      approval: needsApproval(c),
      verify: ((c.status === 'pending' && !needsApproval(c)) || !!c.renewal) && payState === 'submitted',
      awaiting: (c.status === 'pending' && !needsApproval(c) && !isPaid(c) && c.paymentStatus !== 'submitted') || (!!c.renewal && c.renewal.paymentStatus === 'unpaid'),
      // Stays flagged from 7 days before the end date until the renewal is completed (end date moves) or the member exits
      renewal: !!c.renewal || (isActive(c) && daysUntil(paidThrough(c)) !== null && daysUntil(paidThrough(c)) <= RENEWAL_WINDOW_DAYS),
      invoice: needsInvoice('cowork', c)
    };
  };
  // When was this registration made? (createdAt, else the date inside the ID C-DDMMYYYY-SEQ) - used for newest-first ordering
  const regKey = (c) => {
    if (c.createdAt) return c.createdAt;
    const p = (c.id || '').split('-');
    const d = p[1] || '';
    return d.length >= 8 ? `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}T00:00:00.${String(p[2] || '0').padStart(6, '0')}` : '';
  };
  const matchesQuick = (c) => {
    if (!quickFilter) return true;
    if (quickFilter === 'active') return c.status === 'approved';
    if (quickFilter === 'exited' || quickFilter === 'rejected') return c.status === quickFilter;
    return !!cowFlags(c)[quickFilter === 'new' ? 'isNew' : quickFilter];
  };

  const getFilteredCoworking = () => {
    return coworking.filter(c => {
      const matchesSearch = c.id?.toLowerCase().includes(coworkingSearch.toLowerCase()) ||
        c.name?.toLowerCase().includes(coworkingSearch.toLowerCase()) ||
        c.company?.toLowerCase().includes(coworkingSearch.toLowerCase()) ||
        c.startDate?.toLowerCase().includes(coworkingSearch.toLowerCase());
      
      const matchesStatus = coworkingStatusFilter === 'all' || c.status === coworkingStatusFilter;
      
      return matchesSearch && matchesStatus && matchesQuick(c) && (!districtFilter || districtOf(c) === districtFilter);
    });
  };

  // Admin: live updates (no refresh needed) for coworking + feedback
  useEffect(() => {
    if (!isAdmin) return;
    const u1 = listenToCoworking(list => setCoworking(hubOf ? list.filter(c => districtOf(c) === hubOf) : list));
    const u2 = hubOf ? null : listenToFeedback(setFeedbacks);
    return () => { u1 && u1(); u2 && u2(); };
  }, [isAdmin, hubOf]);

  // Hub manager: keep only this hub's halls, bookings, co-working and members (before the screen paints)
  useLayoutEffect(() => {
    if (!hubOf || !loaded) return;
    const hallList = halls;
    const cowIds = new Set(coworking.filter(c => districtOf(c) === hubOf).map(c => c.id));
    setHalls(p => p.filter(h => hallDistrict(h) === hubOf));
    setBookings(p => p.filter(b => (normDistrict(b.district) || hallDistrict(hallList.find(h => h.id === b.hallId))) === hubOf));
    setCoworking(p => p.filter(c => districtOf(c) === hubOf));
    setCoworkingMembers(p => p.filter(m => cowIds.has(m.bookingId)));
    setVisitors(p => p.filter(v => (normDistrict(v.district) || 'Chennai') === hubOf)); setEvents(p => p.filter(e => (normDistrict(e.district) || 'Chennai') === hubOf)); setFeedbacks([]); setMonthlyArchives([]);
    setSeatMapDistrict(hubOf);
    setHForm(f => ({ ...f, district: hubOf }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hubOf, loaded, isAdmin]);

  // A hub manager only has these screens
  useEffect(() => {
    if (isAdmin && hubOf && !['home', 'admin-h', 'admin-b', 'admin-c', 'admin-cm', 'edit-c', 'edit-b', 'admin-e', 'admin-v'].includes(tab)) setTab('admin-c');
  }, [isAdmin, hubOf, tab]);

  // Super admin: list of hub managers
  useEffect(() => {
    if (tab !== 'admin-hm' || !isAdmin || hubOf) return;
    getHubManagers().then(setHmList).catch(e => console.error(e));
  }, [tab, isAdmin, hubOf]);

  // A new filter / search starts with the default open-close state again
  useEffect(() => { setGroupOpen({}); }, [quickFilter, coworkingSearch]);
  useEffect(() => { setHallOpen({}); }, [bookingSearch, bookingStatusFilter]);

  // Entering a tab: remember what was unread (for NEW tags)
  useEffect(() => {
    if (tab === 'admin-c') setTagCow(seenCow);
    if (tab === 'admin-fb') setTagFb(seenFb);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // While a tab is open, everything in it counts as read (badge clears)
  useEffect(() => {
    if (!isAdmin) return;
    const now = new Date().toISOString();
    try {
      if (tab === 'admin-c') { setSeenCow(now); localStorage.setItem('stn_seen_coworking', now); }
      if (tab === 'admin-fb') { setSeenFb(now); localStorage.setItem('stn_seen_feedback', now); }
    } catch { /* storage unavailable: badge simply resets on reload */ }
  }, [tab, coworking, feedbacks, isAdmin]);

  // Reminder emails link to /?cowork=<ID>: open the coworking portal for that ID
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('cowork');
    if (id) { setPortalId(id.trim().toUpperCase()); setTab('cowork-manage'); }
    const iv = new URLSearchParams(window.location.search).get('invoice');
    if (iv) { setInvLookup(l => ({ ...l, id: iv.trim().toUpperCase() })); setTab('h-book'); }
    // One link per hub, /?hub=Coimbatore: the home page opens and the visitor, hall booking and co-working forms all have the hub filled in

  }, []);

  // Load data from Firebase
  useEffect(() => {
    const loadData = async () => {
      try {
        const [visitorsData, eventsData, hallsData, bookingsData, coworkingData, membersData, archivesData, feedbacksData] = await Promise.all([
          getVisitors(),
          getEvents(),
          getHalls(),
          getBookings(),
          getCoworking(),
          getCoworkingMembers(),
          getMonthlyArchives(),
          getFeedback()
        ]);
        
        setVisitors(visitorsData);
        setEvents(eventsData);
        setHalls(hallsData);
        setBookings(bookingsData);
        setCoworking(coworkingData);
        setCoworkingMembers(membersData);
        setMonthlyArchives(archivesData);
        setFeedbacks(feedbacksData || []);
      } catch (err) {
        console.error('Error loading from Firebase:', err);
      }
      setLoaded(true);
    };
    
    loadData();
  }, []);

  // Members tab: always show the latest members and coworking details
  useEffect(() => {
    if (tab !== 'admin-cm' || !isAdmin) return;
    let live = true;
    Promise.all([getCoworkingMembers(), getCoworking()])
      .then(([m, c]) => {
        if (!live) return;
        const c2 = hubOf ? c.filter(x => districtOf(x) === hubOf) : c;
        const ids = new Set(c2.map(x => x.id));
        setCoworkingMembers(hubOf ? m.filter(x => ids.has(x.bookingId)) : m); setCoworking(c2);
      })
      .catch(err => console.error('Refresh failed:', err));
    return () => { live = false; };
  }, [tab, isAdmin, hubOf]);

  // Monitor authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) { setHubRole(null); setIsAdmin(false); return; }
      // Find out who this is BEFORE showing any admin screen. If it cannot be checked, show nothing (never everything).
      try {
        const m = await getHubManager(user.email);
        setHubRole(m ? { email: m.email, name: m.name || '', hub: m.hub } : null);
      } catch (e) {
        console.error('Could not check hub role:', e);
        setHubRole({ email: user.email, name: '', hub: '__unchecked__', error: true });
      }
      setIsAdmin(true);
    });
    return () => unsubscribe();
  }, []);  
   
 const login = async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, loginData.user, loginData.pass);
      setTab('admin-v');
      setLoginData({ user: '', pass: '' });
    } catch (error) {
      console.error('Login error:', error);
      alert('Invalid credentials! Use: admin@startuptn.in');
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
      setIsAdmin(false);
      setTab('home');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };
  
 const submitV = once(async (e) => { 
    e.preventDefault(); 
    if (!validatePhone(vForm.phone, vForm.countryCode)) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }
    if (!vForm.district) { alert('Please choose the hub / district you are visiting.'); return; }
    try { localStorage.setItem('vms_visitor_hub', vForm.district); } catch (e) {}
    
    try {
      const fresh = editV ? visitors : await getVisitors();
      if (!editV) {
        const stamp = todayIdStamp();
        const dup = fresh.find(x => (x.id || '').startsWith(`V-${stamp}`) &&
          norm(x.name) === norm(vForm.name) && (x.fullPhone || x.phone) === (vForm.countryCode + vForm.phone) &&
          norm(x.company) === norm(vForm.company) && norm(x.purpose) === norm(vForm.purpose) && norm(x.toMeet) === norm(vForm.toMeet));
        if (dup) {
          alert(`Already registered today with Visitor ID ${dup.id}.\n\nThe same details cannot be registered twice on one day. You can register again on another date.`);
          return;
        }
      }
      const v = { 
        id: editV?.id || generateId('V', fresh), 
        ...vForm, 
        fullPhone: vForm.countryCode + vForm.phone,
        time: editV?.time || new Date().toLocaleString('en-GB'),
        visitDate: editV?.visitDate || todayStr()
      };
      
      if (editV && editV.firebaseId) {
        await updateVisitor(editV.firebaseId, v);
        setVisitors(visitors.map(x => x.firebaseId === editV.firebaseId ? { ...v, firebaseId: editV.firebaseId } : x));
      } else {
        const newVisitor = await addVisitor(v);
        setVisitors([...visitors, { ...v, firebaseId: newVisitor.id }]);
      }
      
      setVForm({ prefix: 'Mr', name: '', email: '', phone: '', countryCode: '+91', company: '', purpose: '', toMeet: '', district: lastHub(), accompanying: [] }); 
      setEditV(null); 
      
      if (!isAdmin) { 
        alert('Registered! Your Visitor ID: ' + v.id); 
        setTab('home'); 
      }
    } catch (error) {
      console.error('Error saving visitor:', error);
      alert('Error saving visitor!');
    }
});
  
 const submitE = async (e) => { 
    e.preventDefault(); 
    const eventDate = new Date(eForm.date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (eventDate < today) {
      alert('Event date cannot be in the past!');
      return;
    }
    
    try {
      const allEv = editE ? [] : await getEvents();
      const ev = { 
        id: editE?.id || generateId('E', allEv), 
        ...eForm, 
        district: hubOf || normDistrict(eForm.district) || 'Chennai',
        regs: editE?.regs || [], 
        created: editE?.created || new Date().toLocaleString() 
      };
      
      if (editE && editE.firebaseId) {
        await updateEvent(editE.firebaseId, ev);
        setEvents(events.map(x => x.firebaseId === editE.firebaseId ? { ...ev, firebaseId: editE.firebaseId } : x));
      } else {
        const newEvent = await addEvent(ev);
        setEvents([...events, { ...ev, firebaseId: newEvent.id }]);
      }
      
      setEForm({ eventName: '', organizer: '', partner: '', type: '', date: '', start: '', end: '', venue: '', desc: '', max: '', district: hubOf || 'Chennai' }); 
      setEditE(null); 
      alert('Event saved! Event ID: ' + ev.id);
    } catch (error) {
      console.error('Error saving event:', error);
      alert('Error saving event!');
    }
  };
  
  // One-click: add the halls / meeting rooms of the regional hubs that are not in the inventory yet
  const addRegionalHalls = async (missing) => {
    const hubs = [...new Set(missing.map(m => m.district))].join(', ');
    if (!confirm(`Add ${missing.length} halls / meeting rooms for: ${hubs}?\n\nCapacities that were not provided stay blank; you can edit them afterwards.`)) return;
    try {
      let list = [...halls];
      for (const m of missing) {
        const h = { id: generateId('H', list), name: m.name, district: m.district, kind: m.kind, capacity: m.capacity === '' ? '' : String(m.capacity), avail: 'available', created: new Date().toLocaleString() };
        const added = await addHall(h);
        list = [...list, { ...h, firebaseId: added.id }];
      }
      setHalls(list);
      alert(`Added ${missing.length} halls / meeting rooms.`);
    } catch (e) { console.error(e); alert('Error adding halls. Some may have been added; reload and check the list.'); }
  };

  const submitH = async (e) => { 
    e.preventDefault(); 
    
    try {
      const h = { 
        id: editH?.id || generateId('H', halls), 
        ...hForm, 
        created: editH?.created || new Date().toLocaleString() 
      };
      
      if (editH && editH.firebaseId) {
        await updateHall(editH.firebaseId, h);
        setHalls(halls.map(x => x.firebaseId === editH.firebaseId ? { ...h, firebaseId: editH.firebaseId } : x));
      } else {
        const newHall = await addHall(h);
        setHalls([...halls, { ...h, firebaseId: newHall.id }]);
      }
      
      setHForm({ name: '', capacity: '', avail: 'available', district: hubOf || 'Chennai', kind: '' }); 
      setEditH(null); 
      alert('Hall saved! Hall ID: ' + h.id);
    } catch (error) {
      console.error('Error saving hall:', error);
      alert('Error saving hall!');
    }
  };
  
  // Smart Card number must belong to the company named in the form (>= 80% name match, checked on the server)
  const checkCard = async (card, name) => {
    const t = String(card || '').trim().toUpperCase();
    if (!t) return { ok: true, card: '', check: null };
    const r = await checkSmartCard({ card: t, name });
    const now = new Date().toISOString();
    if (!r.ok) return { ok: true, card: t, check: { status: 'unchecked', checkedOn: now } };
    // Not blocking: the form already showed the result. Only a verified DPIIT card gets the concession.
    if (r.status === 'verified') return { ok: true, card: t, check: { status: 'verified', score: r.score, dpiit: r.dpiit !== false, checkedOn: now } };
    if (r.status === 'mismatch' || r.status === 'notfound') return { ok: true, card: t, check: { status: r.status, score: r.score || 0, checkedOn: now } };
    return { ok: true, card: t, check: { status: 'unchecked', checkedOn: now } };
  };

  const submitB = once(async (e) => { 
    e.preventDefault(); 
    const bookingDate = new Date(bForm.date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (bookingDate < today) {
      alert('Booking date cannot be in the past!');
      return;
    }
    
    if (!validatePhone(bForm.phone, bForm.countryCode)) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }
    if (!bForm.district) { alert('Please select the hub / location.'); return; }
    const scB = await checkCard(bForm.smartCard, bForm.organization);
    if (!scB.ok) return;
    
    try {
      const freshB = await getBookings();
      const dupB = freshB.find(x => x.status !== 'rejected' && x.hallId === bForm.hallId && x.date === bForm.date &&
        x.start === bForm.start && x.end === bForm.end &&
        (norm(x.email) === norm(bForm.email) || (x.fullPhone || x.phone) === (bForm.countryCode + bForm.phone)));
      if (dupB) {
        alert(`Already registered: this booking was already submitted with Booking ID ${dupB.id}.\n\nYou can book again for another date.`);
        return;
      }
      const b = { 
        id: generateId('B', freshB), 
        ...bForm, 
        smartCard: scB.card, smartCardCheck: scB.check,
        fullPhone: bForm.countryCode + bForm.phone,
        status: 'pending', 
        submitted: new Date().toLocaleString() 
      };
      
      const newBooking = await addBooking(b);
      setBookings([...bookings, newBooking]);
      
      setBForm({ hallId: '', hallName: '', organizerName: '', email: '', phone: '', countryCode: '+91', organization: '', purpose: '', date: '', start: '', end: '', attendees: '', req: '', address: '', gstin: '', smartCard: '', district: hubLink });
      alert('Booking submitted! Booking ID: ' + b.id); 
      setTab('home');
    } catch (error) {
      console.error('Error submitting booking:', error);
      alert('Error submitting booking!');
    }
});

  const submitC = once(async (e) => { 
    e.preventDefault(); 
    if (!cForm.district) { alert('Please select the district where you want the coworking space.'); return; }
    const startDate = new Date(cForm.startDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (startDate < today) {
      alert('Start date cannot be in the past!');
      return;
    }

    if (!cForm.endDate || new Date(cForm.endDate) < startDate) {
      alert('End date must be on or after the start date!');
      return;
    }
    
    if (!validatePhone(cForm.phone, cForm.countryCode)) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }
    
    const scC = await checkCard(cForm.smartCard, cForm.company);
    if (!scC.ok) return;

    // Same company already registered? Point them to their existing ID instead of creating a second one.
    const existing = coworking.find(x => companyKey(x.company) === companyKey(cForm.company) && districtOf(x) === cForm.district && x.status !== 'rejected' && x.status !== 'exited');
    if (existing) {
      if (confirm(`"${existing.company}" is already registered with Coworking ID ${existing.id}.\n\nTo continue the service, renew with the same ID (no new registration needed).\n\nOK = open my existing ID\nCancel = register a new, separate entry anyway`)) {
        setPortalId(existing.id);
        setTab('cowork-manage');
        return;
      }
    }

    try {
      // The Coworking ID is permanent: it is used for payment, member registration and every renewal.
      const freshC = await getCoworking();
      const dupC = freshC.find(x => x.status !== 'rejected' && x.status !== 'exited' &&
        companyKey(x.company) === companyKey(cForm.company) && districtOf(x) === cForm.district && norm(x.name) === norm(cForm.name) &&
        x.startDate === cForm.startDate && x.endDate === cForm.endDate);
      if (dupC) {
        alert(`Already registered with Coworking ID ${dupC.id}.\n\nUse the same ID for payment, members and renewals.`);
        setPortalId(dupC.id);
        setTab('cowork-manage');
        return;
      }
      const c = { 
        id: generateId('C', freshC), 
        ...cForm, 
        smartCard: scC.card, smartCardCheck: scC.check,
        fullPhone: cForm.countryCode + cForm.phone,
        status: 'pending',
        approvalStatus: 'pending',
        paymentStatus: 'unpaid',
        payment: null,
        cycle: 1,
        history: [],
        renewal: null,
        reminderSentFor: null,
        seatNos: [],
        submitted: new Date().toLocaleString() 
      };
      
      const newCoworking = await addCoworking(c);
      setCoworking([...coworking, newCoworking]);
      
      setCForm({ name: '', email: '', phone: '', countryCode: '+91', alternatePhone: '', company: '', designation: '', gender: '', seats: '', startDate: '', endDate: '', purpose: '', address: '', gstin: '', smartCard: '', district: hubLink }); 
      alert('Registration received! Your permanent Coworking ID is ' + c.id + '\n\nKeep this ID safe: you need it for payment, member registration and renewals.\nNext step: StartupTN will review and approve your request. Once approved you can pay using this same ID.'); 
      setPortalId(c.id);
      setTab('cowork-manage');
    } catch (error) {
      console.error('Error submitting coworking:', error);
      alert('Error submitting coworking!');
    }
});
  
 const submitReg = once(async (e) => { 
    e.preventDefault(); 
    if (!validatePhone(regForm.phone, regForm.countryCode)) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }
    
    try {
      const r = { 
        id: Date.now().toString(), 
        ...regForm, 
        fullPhone: regForm.countryCode + regForm.phone,
        time: new Date().toLocaleString() 
      };
      
      const event = events.find(ev => ev.id === regForm.eventId);
      if (!event) {
        alert('Event not found!');
        return;
      }
      const dupR = (event.regs || []).find(x => (x.fullPhone || x.phone) === (regForm.countryCode + regForm.phone) || (regForm.email && norm(x.email) === norm(regForm.email)));
      if (dupR) {
        alert('Already registered for this event with these contact details.');
        return;
      }

      if (!event.firebaseId) {
        alert('Event data is incomplete. Please try again.');
        return;
      }
      
      const updatedEvent = {
        ...event,
        regs: [...(event.regs || []), r]
      };
      
      await updateEvent(event.firebaseId, updatedEvent);
      setEvents(events.map(ev => ev.firebaseId === event.firebaseId ? updatedEvent : ev));
      
      setRegForm({ eventId: '', name: '', email: '', phone: '', countryCode: '+91', company: '', designation: '', accompanying: [] }); 
      alert('Registered!'); 
      setTab('home');
    } catch (error) {
      console.error('Error registering for event:', error);
      alert('Error registering for event!');
    }
});
  
  const sendEmail = (to, subject, body) => {
    setEmailModal({ to, subject, body });
  };
  

  const parseVisitorId = (id) => {
    try {
      const p = (id || '').split('-'); const d = p[1] || '01012000000';
      return parseInt(d.slice(4,8))*100000000 + parseInt(d.slice(2,4))*1000000 + parseInt(d.slice(0,2))*10000 + parseInt(p[2]||'0');
    } catch { return 0; }
  };

  const parseBookingId = (id) => {
    try {
      const p = (id || '').split('-'); const d = p[1] || '01012000000';
      return parseInt(d.slice(4,8))*100000000 + parseInt(d.slice(2,4))*1000000 + parseInt(d.slice(0,2))*10000 + parseInt(p[2]||'0');
    } catch { return 0; }
  };

  const handleArchiveAndClear = async () => {
    if (!archiveMonth) { alert('Please select a month to archive.'); return; }
    const [year, month] = archiveMonth.split('-');
    const label = new Date(parseInt(year), parseInt(month)-1).toLocaleString('default', { month: 'long', year: 'numeric' });
    if (!confirm(`Archive and clear all data for ${label}? This cannot be undone.`)) return;
    setArchiving(true);
    try {
      const mmyyyy = month + year;
      const monthVisitors = visitors.filter(v => v.id && v.id.includes('-' + String(parseInt(month)).padStart(2,'0') + year + '-') || (v.time && v.time.includes('/' + month + '/' + year)));
      const monthBookings = bookings.filter(b => b.id && b.id.split('-')[1]?.slice(2,4) === month && b.id.split('-')[1]?.slice(4,8) === year);
      const monthCoworking = coworking.filter(c => c.id && c.id.split('-')[1]?.slice(2,4) === month && c.id.split('-')[1]?.slice(4,8) === year);

      const hallBreakdown = {};
      monthBookings.filter(b => b.status === 'approved').forEach(b => {
        const hall = b.hallName || 'Unknown';
        if (!hallBreakdown[hall]) hallBreakdown[hall] = { bookings: 0, hours: 0 };
        hallBreakdown[hall].bookings++;
        if (b.start && b.end) {
          const [sh, sm] = b.start.split(':').map(Number);
          const [eh, em] = b.end.split(':').map(Number);
          hallBreakdown[hall].hours += Math.round(((eh*60+em) - (sh*60+sm)) / 60 * 10) / 10;
        }
      });

      const companyBreakdown = {};
      monthCoworking.filter(c => c.status === 'approved').forEach(c => {
        companyBreakdown[c.company || 'Unknown'] = (companyBreakdown[c.company || 'Unknown'] || 0) + parseInt(c.seats || 0);
      });

      const summary = {
        month: archiveMonth, label,
        visitors: { total: monthVisitors.length },
        bookings: {
          total: monthBookings.length,
          approved: monthBookings.filter(b => b.status === 'approved').length,
          pending: monthBookings.filter(b => b.status === 'pending').length,
          rejected: monthBookings.filter(b => b.status === 'rejected').length,
          byHall: hallBreakdown
        },
        coworking: {
          total: monthCoworking.length,
          approved: monthCoworking.filter(c => c.status === 'approved').length,
          rejected: monthCoworking.filter(c => c.status === 'rejected').length,
          byCompany: companyBreakdown
        },
        archivedAt: new Date().toLocaleString()
      };

      await archiveMonthData(archiveMonth, summary);

      for (const v of monthVisitors) { if (v.firebaseId) await deleteVisitor(v.firebaseId); }
      for (const b of monthBookings) { if (b.firebaseId) await deleteBooking(b.firebaseId); }
      for (const c of monthCoworking) { if (c.firebaseId) await deleteCoworking(c.firebaseId); }

      setVisitors(visitors.filter(v => !monthVisitors.find(mv => mv.firebaseId === v.firebaseId)));
      setBookings(bookings.filter(b => !monthBookings.find(mb => mb.firebaseId === b.firebaseId)));
      setCoworking(coworking.filter(c => !monthCoworking.find(mc => mc.firebaseId === c.firebaseId)));
      setMonthlyArchives([...monthlyArchives.filter(a => a.month !== archiveMonth), summary]);
      setArchiveMonth('');
      alert(`✅ ${label} archived successfully! ${monthVisitors.length} visitors, ${monthBookings.length} bookings, ${monthCoworking.length} coworking records archived.`);
    } catch (error) { console.error('Archive error:', error); alert('Error archiving data!'); }
    setArchiving(false);
  };

  const submitFeedback = async (e) => {
    e.preventDefault();
    try {
      const fb = { ...feedbackForm, submittedAt: new Date().toLocaleString() };
      const newFb = await addFeedback(fb);
      setFeedbacks([...feedbacks, newFb]);
      setFeedbackForm({ name: '', email: '', phone: '', category: '', rating: '', message: '' });
      alert('Thank you for your feedback!');
      setTab('home');
    } catch (error) {
      console.error('Error submitting feedback:', error);
      alert('Error submitting feedback!');
    }
  };

 const updateBooking = async (id, status, msg = '') => { 
    try {
      const booking = bookings.find(b => b.id === id);
      if (!booking) {
        alert('Booking not found!');
        return;
      }

      if (!booking.firebaseId) {
        alert('Booking data is incomplete. Please refresh the page.');
        return;
      }
      
      const updatedBooking = {
        ...booking,
        status,
        msg,
        reviewed: new Date().toLocaleString()
      };
      
      await updateBookingFirebase(booking.firebaseId, updatedBooking);
      setBookings(bookings.map(b => b.firebaseId === booking.firebaseId ? updatedBooking : b));
      
      if (status !== 'pending') {
        const subject = status === 'approved' 
          ? `Hall Booking Approved - ${booking.hallName}` 
          : `Hall Booking Update - ${booking.hallName}`;
        
        const body = status === 'approved'
          ? `Dear ${booking.organizerName},\n\nYour hall booking request has been APPROVED!\n\nBooking ID: ${booking.id}\n\nDetails:\n- Hall: ${booking.hallName}\n- Date: ${booking.date}\n- Time: ${booking.start} - ${booking.end}\n- Attendees: ${booking.attendees}\n${booking.req ? `\nSpecial Requirements:\n${booking.req}\n` : ''}\n${msg ? `\nAdmin Message: ${msg}\n` : ''}\nPlease contact us if you have any questions.\n\nBest regards,\nStartupTN Team`
          : `Dear ${booking.organizerName},\n\nYour hall booking request has been reviewed.\n\nBooking ID: ${booking.id}\nStatus: ${status.toUpperCase()}\n${booking.req ? `\nYour Requirements:\n${booking.req}\n` : ''}\n${msg ? `\nReason: ${msg}\n` : ''}\nBest regards,\nStartupTN Team`;
        
        sendEmail(booking.email, subject, body);
      }
    } catch (error) {
      console.error('Error updating booking:', error);
      alert('Error updating booking!');
    }
  };
  
  const evHubOf = (e) => normDistrict(e.district) || 'Chennai';
  const shownEvents = events.filter(e => hubOf ? evHubOf(e) === hubOf : (!evHub || evHubOf(e) === evHub));

  // ---- Hall swap (admin / hub manager) ----
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  // Approved bookings of another hall-slot that overlap this booking's date and time
  const hallClashes = (b, hallId) => bookings.filter(x => x.firebaseId !== b.firebaseId && x.hallId === hallId && x.date === b.date && x.status === 'approved' &&
    (toMin(x.start) === null || toMin(b.start) === null || (toMin(x.start) < toMin(b.end) && toMin(b.start) < toMin(x.end))));
  const swapChoices = (b) => halls.filter(h => h.id !== b.hallId && (!hubOf || hallDistrict(h) === hubOf));
  const openSwap = (b) => {
    const cur = halls.find(h => h.id === b.hallId);
    setSwapModal({ b, hub: hubOf || (cur ? hallDistrict(cur) : normDistrict(b.district) || DISTRICTS[0]), toId: '', why: '', notify: true });
  };
  const confirmSwap = async () => {
    const { b, toId, why, notify } = swapModal;
    const to = halls.find(h => h.id === toId);
    if (!to) { alert('Please choose the new hall.'); return; }
    if (hubOf && hallDistrict(to) !== hubOf) { alert('You can swap only within your own hub.'); return; }
    const clash = hallClashes(b, toId);
    if (clash.length && !confirm(`${hallLabel(to)} already has an approved booking at this time (${clash.map(x => `${x.id} ${x.start}-${x.end}`).join(', ')}).\n\nSwap anyway?`)) return;
    try {
      const from = { hallId: b.hallId, hallName: b.hallName, district: b.district || '' };
      const entry = { on: new Date().toLocaleString(), by: (auth.currentUser && auth.currentUser.email) || 'admin', fromHallId: from.hallId, fromHall: from.hallName, toHallId: to.id, toHall: hallLabel(to), reason: why.trim() };
      const updated = { ...b, hallId: to.id, hallName: hallLabel(to), district: hallDistrict(to), swaps: [...(b.swaps || []), entry] };
      await updateBookingFirebase(b.firebaseId, updated);
      setBookings(prev => prev.map(x => x.firebaseId === b.firebaseId ? updated : x));
      setSwapModal(null);
      if (notify && b.email) {
        sendEmail(b.email, `Hall changed for your booking - ${b.id}`,
          `Dear ${b.organizerName},\n\nAs discussed, the hall for your booking has been changed.\n\nBooking ID: ${b.id}\n\nPrevious hall: ${from.hallName}\nNew hall: ${hallLabel(to)}\nDate: ${b.date}\nTime: ${b.start} - ${b.end}\n${why.trim() ? `\nReason: ${why.trim()}\n` : ''}\nAll other details of your booking remain the same.\n\nBest regards,\nStartupTN Team`);
      }
    } catch (e) { console.error(e); alert('Could not swap the hall. Please try again.'); }
  };

  // ---------- Invoices ----------
  // One running number per month for every hub (TAN/Co-CHN/Dec001). The Apps Script hands out the number.
  const invHubOf = (kind, rec) => kind === 'hall'
    ? (normDistrict(rec.district) || hallDistrict(halls.find(h => h.id === rec.hallId)))
    : districtOf(rec);
  const persistInv = async (kind, rec) => {
    if (kind === 'hall') {
      await updateBookingFirebase(rec.firebaseId, rec);
      setBookings(prev => prev.map(x => x.firebaseId === rec.firebaseId ? rec : x));
    } else await saveCowork(rec);
  };
  const invoiceMail = (inv, rec, kind) => isProforma(inv) ? ({
    subject: `Proforma Invoice ${inv.no} - StartupTN ${kind === 'hall' ? 'Hall Booking' : 'Co-working Space'}`,
    body: `Dear ${rec.organizerName || rec.name},\n\nPlease find attached the proforma invoice for your ${kind === 'hall' ? 'hall booking' : 'co-working space'}, for your internal approval.\n\nProforma Invoice No: ${inv.no}\nDate: ${invDate(inv.date)}${inv.dueDate ? `\nDue date: ${invDate(inv.dueDate)}` : ''}\nBooking ID: ${rec.id}\nAmount (incl. GST): Rs. ${money(inv.total)}\n\nThis is not a tax invoice. A tax invoice will be issued once the payment is received.\n\nYou can download this document again at any time with your Booking ID:\n${window.location.origin}/?invoice=${encodeURIComponent(rec.id)}\n\nBest regards,\nStartupTN Team`,
  }) : ({
    subject: `Invoice ${inv.no} - StartupTN ${kind === 'hall' ? 'Hall Booking' : 'Co-working Space'}`,
    body: `Dear ${rec.organizerName || rec.name},\n\nPlease find attached the invoice for your ${kind === 'hall' ? 'hall booking' : 'co-working space'}.\n\nInvoice No: ${inv.no}\nDate: ${invDate(inv.date)}\nBooking ID: ${rec.id}\nAmount (incl. GST): Rs. ${money(inv.total)}\n\nYou can download this invoice again at any time with your Booking ID:\n${window.location.origin}/?invoice=${encodeURIComponent(rec.id)}\n\nBest regards,\nStartupTN Team`,
  });
  // Reserve the number, build the invoice, save it on the booking and e-mail the PDF to the registered address.
  const issueInvoice = async ({ kind, rec, buyer, lines, purpose, paymentRef, discount, docType, dueDate }) => {
    const key = `${kind}|${rec.id}|${purpose}`;
    const existing = (rec.invoices || []).find(i => i.key === key);
    if (existing) return { ok: true, inv: existing, existing: true, emailed: !!existing.emailed };
    const hub = invHubOf(kind, rec);
    const date = todayIso();
    const r = await reserveInvoiceNo({ key, kind: docType === 'proforma' ? 'proforma' : kind, hub, hubCode: hubCode(hub), date });
    if (!r.ok) return { ok: false, error: r.error };
    const inv = buildInvoice({ no: r.no, kind, hub, bookingId: rec.id, key, date, buyer, lines, paymentRef, discount, docType, dueDate, issuedBy: (auth.currentUser && auth.currentUser.email) || '' });
    let saved = { ...rec, invoices: [...(rec.invoices || []), inv] };
    try { await persistInv(kind, saved); } catch (e) { console.error(e); return { ok: false, error: 'the invoice could not be saved on the booking' }; }
    const out = await mailInvoice(kind, saved, inv);
    return { ok: true, inv, emailed: out.emailed, emailError: out.error };
  };
  const mailInvoice = async (kind, rec, inv, resend = false) => {
    if (!rec.email) return { emailed: false, error: 'no email on the booking' };
    try {
      const m = invoiceMail(inv, rec, kind);
      const r = await sendInvoiceMail({ collection: kind === 'hall' ? 'bookings' : 'coworking', firebaseId: rec.firebaseId, invoiceNo: inv.no, pdfBase64: await invoiceBase64(inv), to: rec.email, subject: m.subject, body: m.body, resend });
      if (!r.ok) return { emailed: false, error: r.error };
      const upd = { ...rec, invoices: rec.invoices.map(i => i.no === inv.no ? { ...i, emailed: true, emailedOn: new Date().toLocaleString() } : i) };
      await persistInv(kind, upd);
      return { emailed: true };
    } catch (e) { console.error(e); return { emailed: false, error: String(e.message || e) }; }
  };
  const invoiceNote = (r, rec) => !r.ok ? `The invoice could not be generated: ${r.error}\nYou can generate it from the booking card.`
    : r.existing ? `Invoice ${r.inv.no} was already generated for this payment.`
    : r.emailed ? `${isProforma(r.inv) ? 'Proforma invoice' : 'Invoice'} ${r.inv.no} generated and emailed to ${rec.email}.`
    : `${isProforma(r.inv) ? 'Proforma invoice' : 'Invoice'} ${r.inv.no} generated, but the email failed (${r.emailError}). Use "Resend" on the booking card.`;

  const coworkBuyer = (c) => ({ name: c.company || c.name, address: c.address || c.officeAddress || '', gstin: c.gstin || '' });
  const rentInvoice = async (rec, pay, from, to, seats) => {
    const hub = districtOf(rec);
    const n = parseInt(seats, 10) || 0;
    // The amount paid already has the Smart Card discount and 18% GST in it; the invoice shows the rent before discount
    const disc = Math.max(parseFloat(pay.discount) || 0, 0);
    return issueInvoice({ kind: 'cowork', rec, buyer: coworkBuyer(rec), purpose: `rent-${rec.cycle || 1}`,
      paymentRef: [pay.reference, pay.mode].filter(Boolean).join(' / '), discount: disc,
      lines: [{ title: 'Rental - Co Working Space', details: [`Co Working Space - ${n} seat${n === 1 ? '' : 's'}`, `${dmy(from)} to ${dmy(to)}`, `StartupTN-${hub} Hub`], amount: r2(taxableFromGross(pay.amount) + disc) }] });
  };
  // Manual button on a verified booking that has no invoice yet
  const generateRentInvoice = async (c) => {
    if (!mailEnabled) { alert('The Google Workspace mailer is not configured, so invoice numbers cannot be generated.'); return; }
    const pay = c.payment || {};
    if (!(parseFloat(pay.amount) > 0)) { alert('This booking has no verified payment amount.'); return; }
    setInvBusy(c.id);
    try {
      const r = await rentInvoice(c, pay, pay.periodFrom || c.startDate, pay.periodTo || c.endDate, c.seats);
      alert(invoiceNote(r, c));
    } finally { setInvBusy(''); }
  };
  const resendInvoice = async (kind, rec, inv) => {
    if (!confirm(`Email invoice ${inv.no} again to ${rec.email}?`)) return;
    setInvBusy(inv.no);
    try {
      const o = await mailInvoice(kind, rec, inv, true);
      alert(o.emailed ? `Invoice ${inv.no} emailed to ${rec.email}.` : `Email failed: ${o.error}`);
    } finally { setInvBusy(''); }
  };
  // Hall invoice / proforma invoice, and co-working proforma: the admin enters the charge, the rest is automatic
  const openInvoiceModal = (kind, rec, docType) => {
    if (!mailEnabled) { alert('The Google Workspace mailer is not configured, so invoice numbers cannot be generated.'); return; }
    const proforma = docType === 'proforma';
    const hub = invHubOf(kind, rec);
    const n = (rec.invoices || []).filter(i => isProforma(i) === proforma).length + 1;
    let base;
    if (kind === 'hall') {
      base = { name: rec.organization || rec.organizerName || '', address: rec.address || '', gstin: rec.gstin || '',
        title: proforma ? 'Co-working Space: Hall Booking' : 'Rental - Hall Booking', details: `${rec.hallName}\n${dmy(rec.date)}, ${rec.start} - ${rec.end}\nStartupTN-${hub} Hub`, amount: '', discount: '' };
      // Payment already recorded: start from what was actually received (GST-inclusive), with its discount and reference
      const hp = rec.payment || {};
      if (!proforma && rec.paymentStatus === 'paid' && parseFloat(hp.amount) > 0) {
        const d = Math.max(parseFloat(hp.discount) || 0, 0);
        base.amount = r2(taxableFromGross(hp.amount) + d);
        base.discount = d || '';
        base.payRef = [hp.reference, hp.mode].filter(Boolean).join(' / ');
      }
    } else {
      const b = coworkBuyer(rec);
      const seats = parseInt(rec.seats, 10) || 0;
      const pf = (rec.payment && rec.payment.periodFrom) || rec.startDate, pt = (rec.payment && rec.payment.periodTo) || rec.endDate;
      const months = Math.max(parseInt((/(\d+)\s*month/.exec(termText(pf, pt)) || [])[1], 10) || 1, 1);
      const gross = r2(hubRate(rec) * seats * months);
      base = { name: b.name, address: b.address, gstin: b.gstin, title: 'Rental - Co Working Space',
        details: `Co Working Space - ${seats} seat${seats === 1 ? '' : 's'}\n${dmy(pf)} to ${dmy(pt)}\nStartupTN-${hub} Hub`,
        amount: gross || '', discount: smartCardOk(rec) && gross ? r2(gross * AGREEMENT.SMARTCARD_PCT / 100) : '' };
      // Payment already verified: start from what was actually paid (GST-inclusive), with its discount and reference(s)
      const pay = rec.payment || {};
      if (!proforma && rec.paymentStatus === 'paid' && parseFloat(pay.amount) > 0) {
        const d = Math.max(parseFloat(pay.discount) || 0, 0);
        base.amount = r2(taxableFromGross(pay.amount) + d);
        base.discount = d || '';
        base.payRef = [pay.reference, pay.mode].filter(Boolean).join(' / ');
      }
    }
    setInvModal({ kind, b: rec, docType: proforma ? 'proforma' : 'tax', n, payRef: '', dueDate: addDaysIso(todayIso(), INVOICE.dueDays), busy: false, ...base });
  };
  const confirmInvoiceModal = async () => {
    const m = invModal;
    const amt = parseFloat(m.amount);
    const disc = parseFloat(m.discount) || 0;
    if (!(amt > 0)) { alert('Enter the charge (before discount and GST).'); return; }
    if (disc < 0 || disc >= amt) { alert('The discount must be less than the charge.'); return; }
    if (!m.name.trim()) { alert('Enter the name to bill.'); return; }
    if (m.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(m.gstin.trim())) { alert('The GSTIN does not look valid (15 characters, e.g. 33AAICT5336R1ZQ).'); return; }
    const proforma = m.docType === 'proforma';
    setInvModal({ ...m, busy: true });
    try {
      const r = await issueInvoice({ kind: m.kind, rec: m.b, buyer: { name: m.name.trim(), address: m.address.trim(), gstin: m.gstin.trim() },
        purpose: `${proforma ? 'prof' : m.kind}-${m.n}`, docType: m.docType, paymentRef: proforma ? '' : (m.payRef || '').trim(), dueDate: proforma ? m.dueDate : '', discount: disc,
        lines: [{ title: m.title.trim() || 'Rental', details: m.details.split('\n').map(x => x.trim()).filter(Boolean), amount: amt }] });
      setInvModal(null);
      alert(invoiceNote(r, m.b));
    } catch (e) { console.error(e); setInvModal({ ...m, busy: false }); alert('Error generating the invoice.'); }
  };
  // ---------- Hall booking payment (recorded by the hub team / admin; the admin then generates the invoice) ----------
  const hallPaid = (b) => b.paymentStatus === 'paid' && !!b.payment && parseFloat(b.payment.amount) > 0;
  const hallTaxInvoice = (b) => (b.invoices || []).some(i => !isProforma(i));
  const openHallPay = (b) => {
    const p = b.payment || {};
    setHallPay({ b, amount: p.amount ?? '', mode: p.mode || 'UPI / Bank transfer', reference: p.reference || '', paidOn: p.paidOn || todayIso(), discount: p.discount ?? '', busy: false });
  };
  const confirmHallPay = async () => {
    const m = hallPay;
    const amount = parseFloat(m.amount);
    const disc = Math.max(parseFloat(m.discount) || 0, 0);
    if (!(amount > 0)) { alert('Enter the amount received (including GST).'); return; }
    if (!m.reference.trim()) { alert('Enter the bank / UPI / receipt reference number.'); return; }
    if (disc >= taxableFromGross(amount) + disc) { alert('The discount must be less than the charge.'); return; }
    const probs = refProblems([...coworking, ...bookings], m.b, m.reference, m.b.payment ? 'current payment' : null);
    if (probs.length && !confirm(`Check this reference before saving:\n\n${probs.join('\n')}\n\nRecord it anyway?`)) return;
    setHallPay({ ...m, busy: true });
    try {
      const updated = { ...m.b, paymentStatus: 'paid', payment: { amount, mode: m.mode.trim() || 'Offline', reference: m.reference.trim(), paidOn: m.paidOn, verifiedOn: new Date().toISOString(), recordedBy: (auth.currentUser && auth.currentUser.email) || '', discount: disc } };
      await persistInv('hall', updated);
      setHallPay(null);
      alert(hubOf ? 'Payment recorded. The admin will generate and send the invoice.' : 'Payment recorded. Use "Generate invoice" to issue the invoice.');
    } catch (e) { console.error(e); setHallPay({ ...m, busy: false }); alert('Error saving the payment.'); }
  };

  const renderInvoices = (kind, rec) => {
    const list = rec.invoices || [];
    if (!list.length) return null;
    return (
      <details style={{ margin: '0.5rem 0 1rem', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '0.5rem 0.9rem', background: '#fff' }}>
        <summary style={{ cursor: 'pointer', color: '#2B4C7E', fontWeight: '600' }}>🧾 Invoices ({list.length})</summary>
        {list.map(i => (
          <div key={i.no} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', padding: '0.5rem 0', borderTop: '1px dashed #e5e7eb', fontSize: '0.9rem' }}>
            <strong style={{ color: '#2B4C7E' }}>{i.no}</strong>
            {isProforma(i) && <span style={{ padding: '0.1rem 0.5rem', borderRadius: '10px', fontSize: '0.75rem', background: 'rgba(245,166,35,0.15)', color: '#92600a' }}>Proforma</span>}
            <span style={{ color: '#6b7280' }}>{invDate(i.date)} · {i.lines && i.lines[0] ? i.lines[0].title : ''} · INR {money(i.total)}</span>
            <span style={{ color: i.emailed ? '#059669' : '#92600a', fontSize: '0.8rem' }}>{i.emailed ? '✓ emailed' : 'not emailed'}</span>
            <button onClick={() => downloadInvoice(i)} style={{ padding: '0.25rem 0.7rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Download</button>
            {!hubOf && <button disabled={invBusy === i.no} onClick={() => resendInvoice(kind, rec, i)} style={{ padding: '0.25rem 0.7rem', background: 'rgba(245,166,35,0.12)', color: '#92600a', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>{invBusy === i.no ? 'Sending…' : 'Resend'}</button>}
          </div>
        ))}
      </details>
    );
  };

  // Persist a coworking record and refresh local state
  const saveCowork = async (updated) => {
    await updateCoworkingFirebase(updated.firebaseId, updated);
    setCoworking(prev => prev.map(c => c.firebaseId === updated.firebaseId ? updated : c));
  };

  const portalLink = (id) => `${window.location.origin}/?cowork=${encodeURIComponent(id)}`;

  // Reject a registration request
  const updateCowork = async (id, status, msg = '') => { 
    try {
      const request = coworking.find(c => c.id === id);
      if (!request || !request.firebaseId) { alert('Coworking request not found. Please refresh the page.'); return; }
      await saveCowork({ ...request, status, msg, reviewed: new Date().toLocaleString() });
      sendEmail(request.email, 'Coworking Space Request Update - StartupTN',
        `Dear ${request.name},\n\nYour coworking space request has been reviewed.\n\nCoworking ID: ${request.id}\nStatus: ${status.toUpperCase()}\n\n${msg ? `Reason: ${msg}\n\n` : ''}Please contact us if you have any questions.\n\nBest regards,\nStartupTN Team`);
    } catch (error) {
      console.error('Error updating coworking:', error);
      alert('Error updating coworking!');
    }
  };

  // Step 1 of the flow: approve a new request. Only then can the client pay with their Coworking ID.
  // Seats must still be free when saved (another admin may have just allocated them)
  const seatsClash = async (c, seatNos) => {
    const fresh = await getCoworking();
    const occ = seatOccupancy(fresh, districtOf(c), c.id);
    return seatNos.filter(x => occ[x]);
  };

  const approveCowork = async (c, msg = '', seatNos = []) => {
    try {
      const clash = await seatsClash(c, seatNos);
      if (clash.length) { alert(`These seats were just taken by another booking: ${clash.join(', ')}.\nPlease allocate different seats.`); return; }
      await saveCowork({ ...c, approvalStatus: 'approved', approvedOn: new Date().toLocaleString(), approvalMsg: msg, seatNos, seatsAllocatedOn: new Date().toLocaleString() });
      sendEmail(c.email, 'Coworking Space Request Approved - Next: Payment - StartupTN',
        `Dear ${c.name},\n\nYour coworking space request has been APPROVED.\n\nCoworking ID: ${c.id}\nDistrict: ${districtOf(c)}\nPeriod: ${formatDate(c.startDate)} to ${formatDate(c.endDate)}\nSeats: ${c.seats}${seatNos.length ? `\nSeat numbers: ${seatNos.join(', ')}` : ''}\n\n${msg ? `Note: ${msg}\n\n` : ''}Next step - please complete the payment using your Coworking ID here:\n${portalLink(c.id)}\n\nYour seats are reserved for you and are confirmed once the payment is verified, after which you can register your team members.\n\nBest regards,\nStartupTN Team`);
    } catch (error) { console.error(error); alert('Error approving request!'); }
  };

  // Change (or first-time allocate) the seat numbers of a running booking
  const saveSeats = async (c, seatNos) => {
    try {
      const clash = await seatsClash(c, seatNos);
      if (clash.length) { alert(`These seats were just taken by another booking: ${clash.join(', ')}.\nPlease choose different seats.`); return; }
      await saveCowork({ ...c, seatNos, seatsAllocatedOn: new Date().toLocaleString() });
      alert(`Seats saved for ${c.company}: ${seatNos.join(', ') || 'none'}`);
    } catch (error) { console.error(error); alert('Error saving seats!'); }
  };

  const openSeatModal = (c, mode) => {
    const need = parseInt(c.seats, 10) || 0;
    setSeatModal({
      mode, rec: c, needed: need, selected: seatsOf(c).slice(0, need), manual: seatsOf(c).join(', '), msg: '',
      onConfirm: (seats, msg) => (mode === 'approve' ? approveCowork(c, msg, seats) : saveSeats(c, seats))
    });
  };

  // One-time: seat numbers for the companies that are already in the system
  const applyInitialSeats = async () => {
    const plan = planInitialSeats(coworking).filter(p => !p.problem && !p.already);
    let n = 0;
    try {
      for (const p of plan) for (const a of p.assignments) {
        await saveCowork({ ...a.rec, seatNos: a.seatNos, seatsAllocatedOn: a.rec.seatsAllocatedOn || new Date().toLocaleString() });
        n++;
      }
      alert(`Seat numbers saved for ${n} booking(s).`);
      setInitSeatModal(false);
    } catch (error) { console.error(error); alert(`Stopped after ${n} booking(s): error while saving. Please try again.`); }
  };

  // Verify a submitted payment (or record an offline one) for the first cycle or a pending renewal
  // Sends the payment confirmation automatically (Apps Script mailer). Falls back to the manual email dialog.
  const notifyPayment = async (rec, kind, fallback) => {
    if (!mailEnabled) { fallback(); return; }
    const r = await sendPaymentConfirmation(rec, kind);
    if (r.ok) {
      alert(r.duplicate
        ? `Payment verified. A confirmation email was already sent earlier to ${rec.email}.`
        : `Payment verified. Confirmation email sent automatically to ${rec.email}.`);
    } else {
      alert(`Payment verified, but the automatic email failed (${r.error}). The email dialog will open so you can send it manually.`);
      fallback();
    }
  };

  const verifyPayment = async (id, offline = null, seatsOverride = null, recOverride = null) => {
    try {
      const c = recOverride || coworking.find(x => x.id === id);
      if (!c) return;
      const now = new Date().toLocaleString();
      const isRenewal = !!c.renewal;
      // A renewal that changes the number of seats: the admin confirms which seats are kept / released / added
      if (isRenewal && seatsOverride === null && seatPoolOf(districtOf(c)).length) {
        const need = parseInt(c.renewal.newSeats, 10) || 0;
        const cur = seatsOf(c);
        if (cur.length !== need) {
          setSeatModal({ mode: 'renewal', rec: c, needed: need, selected: cur.slice(0, need), manual: '', msg: '',
            onConfirm: (seats) => verifyPayment(id, offline, seats, c) });
          return;
        }
      }
      if (isRenewal && seatsOverride) {
        const clash = await seatsClash(c, seatsOverride);
        if (clash.length) { alert(`These seats were just taken by another booking: ${clash.join(', ')}.\nPlease verify again and choose different seats.`); return; }
      }
      const payment = offline
        ? { ...offline, submittedOn: new Date().toISOString(), verifiedOn: now }
        : { ...(isRenewal ? c.renewal.payment : c.payment), verifiedOn: now };

      if (isRenewal) {
        const updated = applyRenewal({ ...c, renewal: { ...c.renewal, payment } }, now, seatsOverride || seatsOf(c));
        // Members ticked as leaving are flagged removed (kept for history)
        const leaving = coworkingMembers.filter(m => c.renewal.removeIds.includes(m.firebaseId));
        const flag = { removed: true, removedOn: now, removedReason: 'renewal' };
        await Promise.all(leaving.map(m => updateCoworkingMember(m.firebaseId, flag)));
        setCoworkingMembers(prev => prev.map(m => c.renewal.removeIds.includes(m.firebaseId) ? { ...m, ...flag } : m));
        await saveCowork(updated);
        const added = c.renewal.addCount;
        notifyPayment(updated, 'renewal', () => sendEmail(c.email, 'Coworking Renewal Confirmed - StartupTN',
          `Dear ${c.name},\n\nYour payment is verified and your coworking space is renewed.\n\nCoworking ID: ${c.id}\nNew period: ${formatDate(c.renewal.startDate)} to ${formatDate(c.renewal.endDate)}\nTotal seats: ${c.renewal.newSeats}\n${added > 0 ? `\nPlease add the details of your ${added} new member(s) here:\n${portalLink(c.id)}\n` : ''}\nBest regards,\nStartupTN Team`));
      } else {
        const paidRec = { ...c, status: 'approved', paymentStatus: 'paid', payment, reviewed: now };
        await saveCowork(paidRec);
        notifyPayment(paidRec, 'first', () => sendEmail(c.email, 'Coworking Payment Verified - StartupTN',
          `Dear ${c.name},\n\nYour payment is verified and your seats are now ALLOTTED.\n\nCoworking ID: ${c.id}\nPeriod: ${formatDate(c.startDate)} to ${formatDate(c.endDate)}\nSeats allotted: ${c.seats}\n\nYou can now register your team members here:\n${portalLink(c.id)}\n\nBest regards,\nStartupTN Team`));
      }
    } catch (error) {
      console.error('Error verifying payment:', error);
      alert('Error verifying payment!');
    }
  };

  // Show the payment details (and any duplicate-reference warning) before verifying
  const askVerify = (c) => {
    const isRenewal = !!c.renewal;
    const payment = (isRenewal ? c.renewal.payment : c.payment) || {};
    const problems = refProblems(coworking, c, payment.reference, isRenewal ? 'pending renewal payment' : 'current payment');
    const from = payment.periodFrom || (isRenewal ? c.renewal.startDate : c.startDate) || '';
    const to = payment.periodTo || (isRenewal ? c.renewal.endDate : c.endDate) || '';
    const sugg = smartCardOk(c) && parseFloat(payment.amount) > 0 ? r2(taxableFromGross(payment.amount) * AGREEMENT.SMARTCARD_PCT / (100 - AGREEMENT.SMARTCARD_PCT)) : '';
    setVerifyModal({ rec: c, payment, isRenewal, problems, from, to, discount: payment.discount != null && payment.discount !== '' ? payment.discount : sugg });
  };

  // Pull back a verification done by mistake
  const pullBack = async (c) => {
    const renewalUndo = (c.cycle || 1) > 1 && (c.history || []).length > 0;
    const msg = renewalUndo
      ? `Pull back the verified payment for ${c.company || c.name} (${c.id})?\n\nCycle ${c.cycle} (${formatDate(c.startDate)} to ${formatDate(c.endDate)}) goes back to "payment submitted" and the previous cycle is restored. You can then verify or reject it again.${agreementForCycle(c) ? '\n\nNote: an agreement was already issued for this cycle - it is not deleted.' : ''}`
      : `Pull back the verified payment for ${c.company || c.name} (${c.id})?\n\nThe payment goes back to "submitted" so you can verify or reject it again.`;
    if (!confirm(msg)) return;
    try {
      const verifiedOn = c.payment && c.payment.verifiedOn;
      const updated = pullBackVerification(c);
      if (renewalUndo) {
        // members that were flagged as leaving at that verification come back
        const back = coworkingMembers.filter(m => m.bookingId === c.id && m.removed && m.removedReason === 'renewal' && m.removedOn === verifiedOn);
        const flag = { removed: false, removedOn: '', removedReason: '' };
        await Promise.all(back.map(m => updateCoworkingMember(m.firebaseId, flag)));
        setCoworkingMembers(prev => prev.map(m => back.some(b => b.firebaseId === m.firebaseId) ? { ...m, ...flag } : m));
        updated.renewal.removeIds = back.map(m => m.firebaseId);
      }
      await saveCowork(updated);
      alert('Done - the verification has been pulled back. You can now verify or reject the payment.');
    } catch (e) { console.error(e); alert('Could not pull back the verification!'); }
  };

  const recordOfflinePayment = (c) => {
    const amount = parseFloat(prompt('Amount received (₹):'));
    if (!(amount > 0)) return;
    const reference = prompt('Receipt / reference number(s). If paid in parts, enter every reference separated by commas:');
    if (!reference) return;
    const probs = refProblems(coworking, c, reference, null);
    if (probs.length && !confirm(`Check this reference before saving:\n\n${probs.join('\n')}\n\nRecord it anyway?`)) return;
    let discount = 0;
    if (smartCardOk(c)) {
      const sg = r2(taxableFromGross(amount) * AGREEMENT.SMARTCARD_PCT / (100 - AGREEMENT.SMARTCARD_PCT));
      discount = Math.max(parseFloat(prompt('Smart Card discount included in this amount (₹, before GST) - shown on the invoice:', String(sg))) || 0, 0);
    }
    verifyPayment(c.id, { amount, mode: 'Offline (recorded by admin)', reference: reference.trim(), discount });
  };

  // Query on a payment: either "balance due" (part payment accepted, client pays the rest) or a mismatch with the bank credit (client corrects and resubmits)
  const raiseQuery = async (c, kind, expected, from, to) => {
    const isRenewal = !!c.renewal;
    const pay = (isRenewal ? c.renewal.payment : c.payment) || {};
    const got = parseFloat(pay.amount) || 0;
    const balance = Math.max(r2(expected - got), 0);
    const dflt = kind === 'balance'
      ? `The amount received (Rs. ${inr(got)}) is less than the amount due (Rs. ${inr(expected)}) for ${formatDate(from)} to ${formatDate(to)}. Please pay the balance of Rs. ${inr(balance)}.`
      : `The payment you submitted (Rs. ${inr(got)}, Ref ${pay.reference || '-'}) does not match the credit in our bank account. Please check and submit the correct details.`;
    const text = prompt(kind === 'balance' ? 'Message to the client (balance due):' : 'Query for the client (payment does not match the bank credit):', dflt);
    if (!text) return;
    const q = { kind, text, raisedOn: new Date().toISOString(), by: (auth.currentUser && auth.currentUser.email) || '', expected: r2(expected), balance: kind === 'balance' ? balance : null,
      paid: { amount: got, reference: pay.reference || '', mode: pay.mode || '', periodFrom: from, periodTo: to, discount: pay.discount ?? '' } };
    try {
      const updated = isRenewal
        ? { ...c, renewal: { ...c.renewal, paymentStatus: 'unpaid', payment: null, query: q } }
        : { ...c, paymentStatus: 'unpaid', payment: null, query: q };
      await saveCowork(updated);
      sendEmail(c.email, kind === 'balance' ? 'Balance Payment Due - StartupTN Coworking' : 'Query on Your Coworking Payment - StartupTN',
        `Dear ${c.name},\n\n${text}\n\nCoworking ID: ${c.id}\nPlease open the link below. The payment shows as pending until this is cleared.\n${portalLink(c.id)}\n\nBest regards,\nStartupTN Team`);
    } catch (e) { console.error(e); alert('Error raising the query!'); }
  };

  const rejectPayment = async (c) => {
    const reason = prompt('Reason for rejecting this payment:');
    if (!reason) return;
    try {
      const updated = c.renewal
        ? { ...c, renewal: { ...c.renewal, paymentStatus: 'unpaid', payment: null }, msg: reason }
        : { ...c, paymentStatus: 'unpaid', payment: null, msg: reason };
      await saveCowork(updated);
      sendEmail(c.email, 'Coworking Payment Could Not Be Verified - StartupTN',
        `Dear ${c.name},\n\nWe could not verify the payment submitted for Coworking ID ${c.id}.\n\nReason: ${reason}\n\nPlease submit the correct payment details here:\n${portalLink(c.id)}\n\nBest regards,\nStartupTN Team`);
    } catch (error) { console.error(error); alert('Error rejecting payment!'); }
  };


  const recheckCard = async (c, kind = 'cowork') => {
    const r = await checkSmartCard({ card: c.smartCard, name: kind === 'hall' ? (c.organization || c.organizerName) : c.company });
    if (!r.ok) { alert(`Smart Card could not be checked now (${r.error}).`); return; }
    const check = { status: r.status === 'verified' ? 'verified' : r.status, score: r.score || 0, checkedOn: new Date().toISOString() };
    if (r.status === 'verified') check.dpiit = r.dpiit !== false;
    await persistInv(kind, { ...c, smartCardCheck: check });
    alert(r.status === 'verified' ? (check.dpiit ? `Smart Card ${c.smartCard} matches the name (${r.score}%) and is a DPIIT startup: the ${AGREEMENT.SMARTCARD_PCT}% concession applies.` : `Smart Card ${c.smartCard} matches the name (${r.score}%) but is a NON-DPIIT startup: no concession.`) : r.status === 'mismatch' ? `Smart Card ${c.smartCard} is registered under a different name (${r.score}% match).` : `Smart Card ${c.smartCard} was not found in the records.`);
  };

  // ---------- Security deposit (sub-lease agreements) ----------
  const partDeposit = async (c) => {
    const due = depositDue(c), got = parseFloat(c.deposit && c.deposit.amount) || 0, balance = r2(due - got);
    if (!(balance > 0)) { alert('The deposit received is not less than the amount due.'); return; }
    const text = prompt('Message to the client (deposit balance due):', `The security deposit received (Rs. ${inr(got)}) is less than the amount due (Rs. ${inr(due)}). Please pay the balance of Rs. ${inr(balance)}.`);
    if (!text) return;
    try {
      await saveCowork({ ...c, deposit: { ...c.deposit, status: 'part', balance, due, query: { text, raisedOn: new Date().toISOString() } } });
      sendEmail(c.email, 'Security Deposit Balance Due - StartupTN Coworking', `Dear ${c.name},\n\n${text}\n\nCoworking ID: ${c.id}\nPlease open the link below to pay the balance. The deposit shows as pending until it is cleared.\n${portalLink(c.id)}\n\nBest regards,\nStartupTN Team`);
    } catch (e) { console.error(e); alert('Error saving!'); }
  };
  const verifyDeposit = async (c) => {
    if (parseFloat(c.deposit && c.deposit.amount) < depositDue(c) - 0.5 && !confirm(`The deposit received (₹${inr(c.deposit.amount)}) is less than ₹${inr(depositDue(c))}.\n\nVerify it as it is? (Press Cancel, then use "Part payment" to ask the client for the balance.)`)) return;
    try {
      const dep = { ...c.deposit, status: 'verified', verifiedOn: new Date().toISOString() };
      await saveCowork({ ...c, deposit: dep });
      sendEmail(c.email, 'Security Deposit Received - StartupTN',
        `Dear ${c.name},\n\nWe have received and verified your security deposit of Rs. ${inr(dep.amount)} for Coworking ID ${c.id}.\n\nYour co-working space sub-lease agreement will be issued shortly.\n\nBest regards,\nStartupTN Team`);
    } catch (e) { console.error(e); alert('Error verifying deposit!'); }
  };
  const rejectDeposit = async (c) => {
    const reason = prompt('Reason for rejecting this deposit payment:');
    if (!reason) return;
    try {
      await saveCowork({ ...c, deposit: null, msg: reason });
      sendEmail(c.email, 'Security Deposit Could Not Be Verified - StartupTN',
        `Dear ${c.name},\n\nWe could not verify the security deposit submitted for Coworking ID ${c.id}.\n\nReason: ${reason}\n\nPlease submit the correct payment details here:\n${portalLink(c.id)}\n\nBest regards,\nStartupTN Team`);
    } catch (e) { console.error(e); alert('Error rejecting deposit!'); }
  };
  const recordOfflineDeposit = async (c) => {
    const amount = parseFloat(prompt('Security deposit received (Rs.):', String(depositDue(c))));
    if (!(amount > 0)) return;
    const reference = prompt('Receipt / reference number:');
    if (!reference) return;
    const now = new Date().toISOString();
    try {
      await saveCowork({ ...c, deposit: { amount, status: 'verified', verifiedOn: now,
        payment: { mode: 'Offline (recorded by admin)', reference: reference.trim(), submittedOn: now } } });
    } catch (e) { console.error(e); alert('Error saving deposit!'); }
  };

  // ---------- Agreements ----------
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const openAgreement = (c) => {
    if (!mailEnabled) { alert('The Google Workspace mailer is not configured (VITE_MAIL_WEBAPP_URL / VITE_MAIL_SECRET), so agreements cannot be generated.'); return; }
    const type = agreementTypeOf(c);
    if (type === 'long' && depositStatus(c) !== 'verified') { alert('Verify the security deposit first. The sub-lease agreement is issued only after the deposit is verified.'); return; }
    if (!seatsOf(c).length) { alert('Allocate seat numbers to this booking first (🪑 Allocate seats).'); return; }
    const prev = agreementForCycle(c);
    if (prev && !confirm(`Agreement ${prev.no} was already issued for this period (${formatDate(prev.issuedOn)}).\nIssue another copy?`)) return;
    const paid = parseFloat(c.payment && c.payment.amount) || 0;
    setAgrModal({
      c, type, date: c.startDate || new Date().toISOString().split('T')[0], company: c.company || '', address: c.address || '',
      repName: c.name || '', repDesig: c.designation || '', purpose: c.purpose || '',
      premises: hubInfo(districtOf(c)).address, building: hubInfo(districtOf(c)).building,
      charges: round2(paid / (1 + AGREEMENT.GST_PCT / 100)),
      concession: smartCardOk(c), rate: ratePerSeat(c), sig: null, useSig: true,
      emailOn: false, busy: false,
      subject: `${type === 'long' ? 'Co-working Space Sub-Lease Agreement' : 'Short-Term Co-working Space Usage Agreement'} - ${c.company} (${c.id})`,
      body: `Dear ${c.name},\n\nPlease find attached your ${type === 'long' ? 'Co-working Space Sub-Lease Agreement (with Schedules A and B)' : 'Short-Term Co-working Space Usage Agreement'}, Agreement No. {{AGREEMENT_NO}}, for the period ${formatDate(c.startDate)} to ${formatDate(c.endDate)} (seat no(s): ${seatsOf(c).join(', ')}).\n\nKindly print it, sign it with your company seal on the signature page, and return a signed copy to the StartupTN team.\n\nBest regards,\nStartupTN Team`
    });
    getSignatures(c.firebaseId).then(r => setAgrModal(prev => prev && prev.c.firebaseId === c.firebaseId ? { ...prev, sig: r.ok ? { signature: r.signature, seal: r.seal } : { error: r.error } } : prev));
  };

  // The Joint Director signs the PDF with the DSC; the admin uploads the signed copy here and it is e-mailed to the company
  const sendSigned = async (c, a, file) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { alert('Please choose the signed PDF file.'); return; }
    if (file.size > 12 * 1024 * 1024) { alert('The file is larger than 12 MB.'); return; }
    const type = a.type === 'long' ? 'Co-working Space Sub-Lease Agreement' : 'Short-Term Co-working Space Usage Agreement';
    const subject = `${type} (signed) - ${c.company} (${c.id})`;
    const text = `Dear ${c.name},\n\nPlease find attached your ${type}, Agreement No. ${a.no}, signed by StartupTN.\n\nKindly sign and seal your copy and keep it for your records. If you have already uploaded your signature and seal, no further action is needed.\n\nBest regards,\nStartupTN Team`;
    if (!confirm(`Send the signed agreement ${a.no} to ${c.email}?\n\nSubject: ${subject}\n\n${text}`)) return;
    const pdfBase64 = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result).split(',')[1]); fr.onerror = reject; fr.readAsDataURL(file); });
    let r = await sendSignedAgreement({ firebaseId: c.firebaseId, agreementNo: a.no, pdfBase64, email: { to: c.email, subject, body: text } });
    if (!r.ok && r.code === 'not_signed') {
      if (!confirm(`${r.error}\n\nSend it anyway?`)) return;
      r = await sendSignedAgreement({ firebaseId: c.firebaseId, agreementNo: a.no, pdfBase64, email: { to: c.email, subject, body: text }, allowUnsigned: true });
    }
    if (!r.ok) { alert(`Could not send the signed agreement: ${r.error}`); return; }
    try {
      await saveCowork({ ...c, agreements: agreementsOf(c).map(x => x.no === a.no ? { ...x, dsc: r.digitallySigned ? 'signed' : 'unsigned-copy', signedPdfUrl: r.pdfUrl, signedFileId: r.fileId, signedOn: new Date().toISOString().slice(0, 10), emailed: !!r.emailed } : x) });
    } catch (e) { console.error(e); }
    alert(r.emailed ? `Signed agreement sent to ${c.email} and saved in Drive.` : `Saved in Drive, but the email could not be sent (${r.emailError || 'unknown'}). Open it from the booking card.`);
  };

  const agrNumbers = (m) => {
    const seats = parseInt(m.c.seats, 10) || 0;
    if (m.type === 'short') {
      const gst = round2(m.charges * AGREEMENT.GST_PCT / 100);
      return { gst, total: round2(Number(m.charges) + gst) };
    }
    const rent = round2(m.rate * seats), gst = round2(rent * AGREEMENT.GST_PCT / 100);
    return { rent, gst, total: round2(rent + gst) };
  };

  const confirmAgreement = async () => {
    const m = agrModal; if (!m || m.busy) return;
    const { c } = m; const n = agrNumbers(m);
    if (!m.company.trim() || !m.address.trim() || !m.repName.trim() || !m.purpose.trim()) { alert('Company, address, signatory name and purpose are required.'); return; }
    if (!m.premises.trim() || !m.building.trim()) { alert(`Enter the premises address and the building owner / authority of the ${districtOf(c)} hub.`); return; }
    if (!(m.type === 'short' ? m.charges > 0 : m.rate > 0)) { alert('Enter the charges.'); return; }
    const f = {
      AGREEMENT_DATE: m.date, COMPANY: m.company.trim(), ADDRESS: m.address.trim(),
      HUB: districtOf(c), PREMISES: m.premises.trim(), BUILDING_AUTH: m.building.trim(),
      PREMISES_REF: districtOf(c) === 'Chennai' ? hubInfo('Chennai').wholeOf : 'the co-working premises',
      RECITAL_POSSESSION: districtOf(c) === 'Chennai' && m.premises.trim() === hubInfo('Chennai').address ? hubInfo('Chennai').possession.replace(/^the Lessor/, 'the Lessor') : `the Lessor is in possession of the co-working premises at ${m.premises.trim()} and has the right to create its own interior fit-out and also the right to sub-lease part of its premises to any third party, subject to the terms and conditions agreed with ${m.building.trim()}, and has invited applications from interested eligible startups for making use of the co-working space on a sub-lease basis.`,
      REPRESENTATIVE: m.repDesig.trim() ? `${m.repName.trim()}, ${m.repDesig.trim()}` : m.repName.trim(),
      USER_NAME: m.repName.trim(), USER_DESIGNATION: m.repDesig.trim(),
      SEAT_NOS: seatsOf(c).join(', '), SEAT_COUNT: String(c.seats), PURPOSE: m.purpose.trim(),
      START_DATE: formatDate(c.startDate), END_DATE: formatDate(c.endDate), DURATION: termText(c.startDate, c.endDate), TERM_MONTHS: termText(c.startDate, c.endDate),
    };
    if (m.type === 'short') Object.assign(f, { CHARGES: inr(m.charges), GST: inr(n.gst), TOTAL: inr(n.total) });
    else Object.assign(f, {
      RENT_PER_SEAT: inr(m.rate), MONTHLY_RENT: inr(n.rent), MONTHLY_GST: inr(n.gst), MONTHLY_TOTAL: inr(n.total),
      CONCESSION_NOTE: m.concession && hasSmartCard(c) ? `The rate shown is after the ${AGREEMENT.SMARTCARD_PCT}% StartupTN Smart Card concession on Rs. ${inr(hubRate(c))} (Smart Card No. ${c.smartCard}).` : '',
      DEPOSIT_AMOUNT: inr(c.deposit && c.deposit.amount),
      DEPOSIT_BASE: inr(c.deposit && c.deposit.amount),
      DEPOSIT_GST: '0.00', // refundable deposit: no GST
      DEPOSIT_DATE: formatDate(((c.deposit && (c.deposit.verifiedOn || (c.deposit.payment && c.deposit.payment.submittedOn))) || '').slice(0, 10)),
      DEPOSIT_REF: `${(c.deposit && c.deposit.payment && c.deposit.payment.mode) || ''} Ref ${(c.deposit && c.deposit.payment && c.deposit.payment.reference) || ''}`.trim() + ((c.deposit && c.deposit.payment && c.deposit.payment.note) ? ` (${c.deposit.payment.note})` : ''),
    });
    const haveSig = m.sig && m.sig.signature && m.sig.seal;
    if (m.useSig && !haveSig && !confirm('The company has not uploaded both signature and seal yet.\nThe agreement will be generated with blank signature/seal spaces. Continue?')) return;
    setAgrModal({ ...m, busy: true });
    const r = await issueAgreement({ firebaseId: c.firebaseId, type: m.type, fields: f, useSignatures: m.useSig,
      email: m.emailOn ? { to: c.email, subject: m.subject, body: m.body } : null });
    if (!r.ok) { setAgrModal({ ...m, busy: false }); alert(`Agreement could not be generated: ${r.error}`); return; }
    try {
      const entry = { no: r.agreementNo, type: m.type, cycle: c.cycle || 1, startDate: c.startDate, endDate: c.endDate,
        issuedOn: m.date, issuedBy: r.issuedBy || '', pdfUrl: r.pdfUrl, fileId: r.fileId, emailed: !!r.emailed, dsc: r.emailed ? 'none' : 'pending' };
      await saveCowork({ ...c, agreements: [...agreementsOf(c), entry] });
    } catch (e) { console.error(e); alert(`Agreement ${r.agreementNo} was created in Drive (${r.pdfUrl}) but could not be linked to the booking. Please note the link.`); }
    setAgrModal(null);
    alert(`Agreement ${r.agreementNo} created and saved in Drive.` + (m.emailOn ? (r.emailed ? `\nEmailed to ${c.email}.` : `\nEmail could not be sent (${r.emailError || 'unknown'}). Open the PDF from the booking card and send it manually.`) : ''));
  };

  // Deposit refund after exit: record how much was paid back, when and how
  const recordRefund = async (c) => {
    const dep = c.deposit || {};
    const amt = prompt(`Deposit refunded to ${c.company || c.name} (Rs). Deposit held: ${dep.refund ? dep.refund.amount : dep.amount}. Deduct any dues before refunding.`, String(dep.refund ? dep.refund.amount : dep.amount || ''));
    if (amt === null) return;
    const n = parseFloat(amt);
    if (!(n >= 0)) { alert('Please enter the amount refunded.'); return; }
    const date = prompt('Date refunded (YYYY-MM-DD):', new Date().toISOString().split('T')[0]);
    if (!date) return;
    const mode = prompt('Mode (e.g. Bank transfer / UPI / Cheque):', 'Bank transfer') || '';
    const reference = prompt('Transaction / reference number (optional):', '') || '';
    try { await saveCowork({ ...c, deposit: { ...dep, refund: { ...(dep.refund || {}), status: 'refunded', paidAmount: n, refundedOn: date, mode, reference } } }); }
    catch (e) { console.error(e); alert('Error saving the refund!'); }
  };

  // Admin 'Mark Exited': ask for the exit date, then record it
  const adminExit = (c) => setExitModal({ c, date: new Date().toISOString().split('T')[0], note: '' });

  const confirmAdminExit = async () => {
    const { c, date, note } = exitModal;
    if (!date) { alert('Please select the exit date.'); return; }
    try {
      await saveCowork(withExitRefund({ ...c, status: 'exited', exitDate: date, exitedOn: new Date().toLocaleString(), exitNote: note.trim(), renewal: null }));
      setExitModal(null);
    } catch (error) { console.error(error); alert('Error recording exit!'); }
  };

  // Reminder is due REMINDER_DAYS_BEFORE_END (2) days before the end date.
  const sendRenewalReminder = async (c) => {
    const due = paidThrough(c);
    const left = daysUntil(due);
    const when = left < 0 ? `ended on ${formatDate(due)}` : left === 0 ? 'ends today' : `ends on ${formatDate(due)} (${left} day${left === 1 ? '' : 's'} left)`;
    sendEmail(c.email, `Coworking space ${left < 0 ? 'ended' : 'ending soon'} - please confirm renewal (${c.id})`,
      `Dear ${c.name},\n\nYour coworking space for ${c.company} ${when}.\n\nCoworking ID: ${c.id}\nCurrent period: ${formatDate(c.startDate)} to ${formatDate(c.endDate)}\nSeats: ${c.seats}\n\nPlease let us know whether you wish to continue:\n${portalLink(c.id)}\n\nOn that page you can:\n- Continue the space (reconfirm and pay) or exit\n- Confirm your existing members and remove anyone who is leaving\n- Confirm the number of new members joining\n\nBest regards,\nStartupTN Team`);
    try { await saveCowork({ ...c, reminderSentFor: paidThrough(c), reminderSentOn: new Date().toLocaleString() }); }
    catch (error) { console.error(error); }
  };

  // ---- Seat map (admin Coworking tab) ----
  const renderSeatMap = () => {
    const district = seatMapDistrict;
    const pool = seatPoolOf(district);
    const occ = seatOccupancy(coworking, district);
    const vacant = pool.filter(x => !occ[x]);
    const plan = planInitialSeats(coworking);
    const seedReady = plan.filter(p => !p.problem && !p.already).length;
    const unnumbered = coworking.filter(c => holdsSeats(c) && districtOf(c) === district && seatsOf(c).length === 0);
    return (
      <div style={{ border: '1px solid #bfdbfe', borderRadius: '10px', marginBottom: '1.5rem', overflow: 'hidden' }}>
        <div onClick={() => setSeatMapOpen(!seatMapOpen)} style={{ background: '#EFF6FF', borderLeft: '6px solid #2B4C7E', padding: '0.85rem 1.25rem', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <strong style={{ color: '#2B4C7E' }}>🪑 Seat map — {district}</strong>
          <span style={{ color: '#2B4C7E', fontSize: '0.9rem' }}>
            {pool.length ? `${vacant.length} vacant of ${pool.length}` : 'No seat list yet'}
            {unnumbered.length > 0 && <span style={{ marginLeft: '0.75rem', color: '#b45309' }}>· {unnumbered.length} booking(s) without seat numbers</span>}
            <span style={{ marginLeft: '0.75rem', fontWeight: '700' }}>{seatMapOpen ? '▲' : '▼'}</span>
          </span>
        </div>
        {seatMapOpen && (
          <div style={{ padding: '1rem 1.25rem' }}>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
              <select value={district} onChange={(e) => setSeatMapDistrict(e.target.value)} style={{ ...inp, maxWidth: '220px' }}>
                {hubChoices.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              {district === 'Chennai' && seedReady > 0 && (
                <button onClick={() => setInitSeatModal(true)} style={{ ...btn, padding: '0.5rem 1rem', background: '#0f766e' }}>Apply seat numbers to existing companies ({seedReady})</button>
              )}
            </div>
            {pool.length === 0 ? (
              <p style={{ color: '#6b7280', margin: 0 }}>No seat list is set up for {district} yet. Requests can still be approved; seat numbers can be typed in at approval. Share the seat list for {district} and it can be added here.</p>
            ) : (
              <>
                <SeatPlan district={district} pool={pool}
                  getState={(seat) => { const c = occ[seat]; return c ? { kind: 'mine', sub: c.company, title: `${seat} · ${c.company} (${c.id})` } : { kind: 'vacant', title: `${seat} · vacant` }; }} />
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.75rem', color: '#6b7280' }}>
                  <span style={{ color: '#166534' }}>■</span> Vacant &nbsp; <span style={{ color: '#1e3a8a' }}>■</span> Occupied (company name under the number)
                </p>
                <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: '#6b7280' }}>
                  <strong style={{ color: '#166534' }}>Vacant:</strong> {vacant.length ? vacant.join(', ') : 'none'}
                </p>
              </>
            )}
            {unnumbered.length > 0 && (
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: '#b45309' }}>
                Without seat numbers: {unnumbered.map(c => `${c.company} (${c.seats} seat${parseInt(c.seats, 10) === 1 ? '' : 's'})`).join(', ')}. Use "Allocate seats" on their card.
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderCoworkCard = (c) => (
      <div key={c.id} style={{ background: '#f3f4f6', padding: '1.5rem', borderRadius: '8px', marginBottom: '1rem', border: `2px solid ${statusMeta(c).color}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ color: '#2B4C7E', fontWeight: '600', margin: '0 0 0.5rem' }}>{c.name} <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>({c.id})</span>
            {latestActivity(c) > tagCow && <span style={{ marginLeft: '0.5rem', padding: '0.15rem 0.6rem', background: '#FEE2E2', color: '#b91c1c', border: '1px solid #FCA5A5', borderRadius: '10px', fontSize: '0.7rem', fontWeight: '700', verticalAlign: 'middle' }}>{(c.createdAt || '') > tagCow ? 'NEW' : 'PAYMENT RECEIVED'}</span>}</h3>
            <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><Briefcase size={16} style={{ verticalAlign: 'middle' }} /> {c.company}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><Mail size={16} style={{ verticalAlign: 'middle' }} /> {c.email} | <Phone size={16} style={{ verticalAlign: 'middle' }} /> {c.fullPhone || c.phone}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>Seats:</strong> {c.seats} | <strong>Cycle:</strong> {c.cycle || 1} | <strong>Members:</strong> {activeMembersCount(c.id)}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>District:</strong> {districtOf(c)}{holdsSeats(c) && <> | <strong>Seat nos:</strong> {seatsOf(c).length ? seatsOf(c).join(', ') : <span style={{ color: '#b45309' }}>not allocated yet</span>}</>}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>Period:</strong> {formatDate(c.startDate)} → {formatDate(c.endDate)}{isActiveRec(c) && daysUntil(c.endDate) !== null && daysUntil(c.endDate) <= 7 ? <span style={{ color: daysUntil(c.endDate) < 0 ? '#dc2626' : '#b7791f', fontWeight: '600' }}> ({daysUntil(c.endDate) < 0 ? 'ended' : daysUntil(c.endDate) + 'd left'})</span> : null}</p>
            {isInstalment(c) && isActiveRec(c) && <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>Paid up to:</strong> {formatDate(paidThrough(c))} <span style={{ fontSize: '0.85rem' }}>(monthly payments within the booking; next payment reminder goes before this date)</span></p>}
            {(c.query || (c.renewal && c.renewal.query)) && (() => { const q = c.renewal && c.renewal.query ? c.renewal.query : c.query; return <p style={{ margin: '0.25rem 0', padding: '0.4rem 0.7rem', borderRadius: '8px', background: 'rgba(245,166,35,0.15)', color: '#92600a', fontSize: '0.9rem' }}>⚠ <strong>{q.kind === 'balance' ? `Balance ₹${inr(q.balance)} pending` : 'Query open'}</strong> since {formatDate((q.raisedOn || '').slice(0, 10))}: {q.text} <em>(waiting for the client)</em></p>; })()}
            {c.deposit && c.deposit.status === 'part' && <p style={{ margin: '0.25rem 0', padding: '0.4rem 0.7rem', borderRadius: '8px', background: 'rgba(245,166,35,0.15)', color: '#92600a', fontSize: '0.9rem' }}>⚠ <strong>Deposit balance ₹{inr(c.deposit.balance)} pending</strong> (received ₹{inr(c.deposit.amount)} of ₹{inr(depositDue(c))})</p>}
            {c.status === 'exited' && c.deposit && c.deposit.refund && (c.deposit.refund.status === 'refunded'
              ? <p style={{ margin: '0.25rem 0', padding: '0.4rem 0.7rem', borderRadius: '8px', background: 'rgba(5,150,105,0.1)', color: '#047857', fontSize: '0.9rem' }}>✔ <strong>Deposit refunded</strong> ₹{inr(c.deposit.refund.paidAmount || c.deposit.refund.amount)} on {formatDate(c.deposit.refund.refundedOn)}{c.deposit.refund.mode ? ` via ${c.deposit.refund.mode}` : ''}{c.deposit.refund.reference ? ` (Ref ${c.deposit.refund.reference})` : ''}</p>
              : <p style={{ margin: '0.25rem 0', padding: '0.4rem 0.7rem', borderRadius: '8px', background: 'rgba(245,166,35,0.15)', color: '#92600a', fontSize: '0.9rem' }}>⚠ <strong>Deposit refund pending: ₹{inr(c.deposit.refund.amount)}</strong> <button onClick={() => recordRefund(c)} style={{ marginLeft: '0.5rem', padding: '0.25rem 0.8rem', borderRadius: '6px', border: '1px solid #F5A623', background: 'white', color: '#92600a', cursor: 'pointer', fontWeight: '600' }}>Record refund</button></p>)}
            {c.payment && <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>Payment:</strong> ₹{c.payment.amount} via {c.payment.mode} — Ref {c.payment.reference}{c.payment.paidOn ? ` — paid on ${formatDate(c.payment.paidOn)}` : ''} {c.paymentStatus === 'paid' || c.payment.verifiedOn ? '✔ verified' : '(to verify)'}</p>}
            {c.renewal && (
              <p style={{ color: '#7c3aed', margin: '0.5rem 0', padding: '0.5rem', background: '#F5F3FF', borderRadius: '4px' }}>
                <strong>🔁 Renewal:</strong> {formatDate(c.renewal.startDate)} → {formatDate(c.renewal.endDate)} | seats {c.seats} → {c.renewal.newSeats} (−{c.renewal.removeIds.length} leaving, −{c.renewal.release || 0} released, +{c.renewal.addCount} new) | payment: {c.renewal.paymentStatus}
                {c.renewal.payment && ` — ₹${c.renewal.payment.amount}, Ref ${c.renewal.payment.reference}`}
              </p>
            )}
            {needsDeposit(c) && (() => {
              const ds = depositStatus(c), held = c.deposit && c.deposit.amount, due = depositDue(c);
              return <p style={{ color: '#1f2937', margin: '0.5rem 0', padding: '0.5rem', background: ds === 'verified' ? '#ECFDF5' : '#FFFBEB', borderRadius: '4px' }}>
                <strong>🔒 Security deposit:</strong> {ds === 'verified' ? `₹${inr(held)} received ✔ (${formatDate((c.deposit.verifiedOn || '').slice(0, 10))})` : ds === 'submitted' ? `₹${inr(held)} submitted — ${c.deposit.payment && c.deposit.payment.reference ? 'Ref ' + c.deposit.payment.reference : 'paid together with the rent'} (to verify)` : `not received (due ₹${inr(due)})`}
                {ds === 'verified' && held < due && <span style={{ color: '#b45309' }}> — two months' rent is now ₹{inr(due)}</span>}
              </p>;
            })()}
            {agreementsOf(c).map(a => (
              <p key={a.no} style={{ color: '#2B4C7E', margin: '0.25rem 0', fontSize: '0.9rem' }}>📄 <strong>{a.no}</strong> ({a.type === 'long' ? 'Sub-lease' : 'Short-term'} · cycle {a.cycle}, issued {formatDate(a.issuedOn)}{a.emailed ? ', emailed' : ''}) — <a href={a.pdfUrl} target="_blank" rel="noreferrer">Open PDF</a>
                {a.dsc === 'pending' && <> · <span style={{ color: '#b45309' }}>⏳ awaiting Joint Director's DSC signature</span> <label style={{ marginLeft: '0.5rem', padding: '0.25rem 0.7rem', background: 'rgba(147,197,253,0.25)', color: '#2B4C7E', border: '1px solid #93c5fd', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Upload signed PDF & send<input type="file" accept="application/pdf,.pdf" style={{ display: 'none' }} onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; sendSigned(c, a, f); }} /></label></>}
                {(a.dsc === 'signed' || a.dsc === 'unsigned-copy') && <> · <span style={{ color: '#059669' }}>✔ {a.dsc === 'signed' ? 'DSC-signed copy' : 'copy'} sent {formatDate(a.signedOn)}</span> — <a href={a.signedPdfUrl} target="_blank" rel="noreferrer">Open signed PDF</a></>}
              </p>
            ))}
            {c.status === 'exited' && (c.exitDate || c.exitedOn) && <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><strong>Exit date:</strong> {c.exitDate ? formatDate(c.exitDate) : c.exitedOn}{c.exitNote ? ` — ${c.exitNote}` : ''}</p>}
            {c.reminderSentFor === paidThrough(c) && c.reminderSentOn && <p style={{ color: '#6b7280', margin: '0.25rem 0', fontSize: '0.85rem' }}>📧 Renewal reminder sent {c.reminderSentOn}</p>}
            <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>GSTIN:</strong> {c.gstin || <span style={{ color: '#9ca3af' }}>Not provided</span>}</p>
            {c.smartCard && <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>Smart Card No:</strong> {c.smartCard} {smartCardOk(c) ? <span style={{ color: '#047857' }}>✔ DPIIT, concession applies</span> : smartCardNonDpiit(c) ? <span style={{ color: '#b45309' }}>Non-DPIIT, no concession</span> : <span style={{ color: '#b45309' }}>⚠ not verified <button onClick={() => recheckCard(c)} style={{ marginLeft: '0.4rem', padding: '0.15rem 0.6rem', border: '1px solid #F5A623', background: '#FFFBEB', color: '#b45309', borderRadius: '6px', cursor: 'pointer', fontSize: '0.8rem' }}>Check now</button></span>}</p>}
            {c.address && <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>Address:</strong> {c.address}</p>}
            <p style={{ color: '#1f2937', margin: '0.5rem 0' }}><strong>Purpose:</strong> {c.purpose}</p>
            {c.msg && <p style={{ color: '#2B4C7E', fontWeight: '600', marginTop: '0.5rem', padding: '0.5rem', background: '#ffffff', borderRadius: '4px' }}><strong>Admin:</strong> {c.msg}</p>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.4rem', height: 'fit-content' }}>
          <span style={{ padding: '0.5rem 1rem', borderRadius: '12px', fontSize: '0.9rem', fontWeight: '600', height: 'fit-content', background: statusMeta(c).bg, color: statusMeta(c).color }}>
            {statusMeta(c).label}
          </span>
          {needsDeposit(c) && depositStatus(c) !== 'verified' && (() => { const ds = depositStatus(c); const red = ds !== 'submitted';
            return <span style={{ padding: '0.35rem 0.8rem', borderRadius: '12px', fontSize: '0.8rem', fontWeight: '700', background: red ? '#FEE2E2' : '#FEF3C7', color: red ? '#b91c1c' : '#92400e', border: `1px solid ${red ? '#FCA5A5' : '#F5A623'}` }}>
              {ds === 'submitted' ? '🔒 DEPOSIT TO VERIFY' : ds === 'part' ? '⚠ DEPOSIT BALANCE PENDING' : '⚠ DEPOSIT PENDING'}</span>; })()}
          </div>
        </div>
        {renderInvoices('cowork', c)}
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          {(() => {
            const okBtn = { flex: 1, padding: '0.75rem', background: 'rgba(13, 140, 79, 0.1)', color: '#059669', border: '2px solid #059669', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' };
            const badBtn = { flex: 1, padding: '0.75rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: '2px solid #dc2626', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' };
            const payState = c.renewal ? c.renewal.paymentStatus : c.paymentStatus;
            const needsVerify = (c.status === 'pending' || c.renewal) && payState === 'submitted';
            const approving = needsApproval(c);
            const awaiting = (c.status === 'pending' && !approving && !isPaidRec(c)) || (c.renewal && payState === 'unpaid');
            return <>
              {needsVerify && <>
                <button onClick={() => askVerify(c)} style={okBtn}><CheckCircle size={18} style={{ verticalAlign: 'middle' }} /> Verify {c.renewal ? 'Renewal ' : ''}Payment</button>
                <button onClick={() => rejectPayment(c)} style={badBtn}><XCircle size={18} style={{ verticalAlign: 'middle' }} /> Reject Payment</button>
              </>}
              {!needsVerify && awaiting && (
                <button onClick={() => recordOfflinePayment(c)} style={{ ...okBtn, color: '#2B4C7E', borderColor: '#2B4C7E', background: 'rgba(43,76,126,0.08)' }}>Record {c.renewal ? 'renewal ' : ''}payment (offline)</button>
              )}
              {approving && (
                <button onClick={() => openSeatModal(c, 'approve')} style={okBtn}><CheckCircle size={18} style={{ verticalAlign: 'middle' }} /> Approve Request</button>
              )}
              {c.status === 'pending' && !needsVerify && (
                <button onClick={() => { const m = prompt('Rejection reason:'); if (m) updateCowork(c.id, 'rejected', m); }} style={badBtn}><XCircle size={18} style={{ verticalAlign: 'middle' }} /> Reject Request</button>
              )}
              {isActiveRec(c) && daysUntil(paidThrough(c)) !== null && daysUntil(paidThrough(c)) <= 7 && !c.renewal && (
                <button onClick={() => sendRenewalReminder(c)} style={{ ...okBtn, color: '#b7791f', borderColor: '#F5A623', background: 'rgba(245,166,35,0.1)' }}>📧 {c.reminderSentFor === paidThrough(c) ? 'Resend' : 'Send'} {isInstalment(c) ? 'payment' : 'renewal'} reminder</button>
              )}
              {holdsSeats(c) && (
                <button onClick={() => openSeatModal(c, 'edit')} style={{ ...okBtn, color: '#2B4C7E', borderColor: '#93c5fd', background: 'rgba(147,197,253,0.2)' }}>🪑 {seatsOf(c).length ? 'Change seats' : 'Allocate seats'}</button>
              )}
              {needsDeposit(c) && depositStatus(c) === 'submitted' && <>
                <button onClick={() => verifyDeposit(c)} style={okBtn}><CheckCircle size={18} style={{ verticalAlign: 'middle' }} /> Verify Deposit</button>
                {parseFloat(c.deposit && c.deposit.amount) < depositDue(c) - 0.5 && <button onClick={() => partDeposit(c)} style={{ ...okBtn, color: '#92600a', borderColor: '#F5A623', background: 'rgba(245,166,35,0.12)' }}>Part payment: ask balance</button>}
                <button onClick={() => rejectDeposit(c)} style={badBtn}><XCircle size={18} style={{ verticalAlign: 'middle' }} /> Reject Deposit</button>
              </>}
              {needsDeposit(c) && depositStatus(c) === 'none' && (
                <button onClick={() => recordOfflineDeposit(c)} style={{ ...okBtn, color: '#b7791f', borderColor: '#F5A623', background: 'rgba(245,166,35,0.1)' }}>🔒 Record deposit received</button>
              )}
              {isActive(c) && (
                <button onClick={() => openAgreement(c)} style={{ ...okBtn, color: '#2B4C7E', borderColor: '#93c5fd', background: 'rgba(147,197,253,0.2)' }}>📄 {agreementForCycle(c) ? 'Re-issue agreement' : 'Issue agreement'}</button>
              )}
              {!hubOf && c.status === 'approved' && (
                <button onClick={() => openInvoiceModal('cowork', c, 'tax')} style={needsInvoice('cowork', c) ? { ...okBtn, color: '#0c4a6e', borderColor: '#0369a1', background: '#E0F2FE', boxShadow: '0 0 0 3px rgba(3,105,161,0.25)' } : { ...okBtn, color: '#2B4C7E', borderColor: '#93c5fd', background: 'rgba(147,197,253,0.2)' }}>🧾 {(c.invoices || []).some(i => !isProforma(i)) ? 'New invoice' : 'Generate invoice'}</button>
              )}
              {!hubOf && c.status !== 'rejected' && c.status !== 'exited' && (
                <button onClick={() => openInvoiceModal('cowork', c, 'proforma')} style={{ ...okBtn, color: '#92600a', borderColor: '#F5A623', background: 'rgba(245,166,35,0.1)' }}>📄 Proforma invoice</button>
              )}
              {c.status === 'approved' && (
                <button onClick={() => adminExit(c)} style={{ ...badBtn, color: '#6b7280', borderColor: '#6b7280', background: 'rgba(107,114,128,0.1)' }}>Mark Exited</button>
              )}
            </>;
          })()}
          {canPullBack(c) && <button onClick={() => pullBack(c)} title="Undo the last payment verification" style={{ padding: '0.75rem 1rem', background: 'rgba(245,166,35,0.12)', color: '#92600a', border: '1px solid #F5A623', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>↩ Pull back verification</button>}
          <button onClick={() => { setEditC(c); setTab('edit-c'); }} style={{ padding: '0.75rem 1rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer' }}><Edit2 size={18} /></button>
          <button onClick={async () => { 
  if (confirm('Delete this request?')) {
    try {
      await deleteCoworking(c.firebaseId);
      setCoworking(coworking.filter(x => x.firebaseId !== c.firebaseId));
    } catch (error) {
      console.error('Error:', error);
      alert('Error deleting!');
    }
  }
}} style={{ padding: '0.75rem 1rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: 'none', borderRadius: '6px', cursor: 'pointer' }}><Trash2 size={18} /></button>
        </div>
      </div>
  );

  const renderHallCard = (b) => {
    const di = hallDateInfo(b);
    const live = di && di.kind !== 'past';
    const tint = !live ? '#f3f4f6' : di.kind === 'today' ? '#FEF9E7' : di.confirmed ? '#EFF6FF' : '#f3f4f6';
    const chipTxt = !di ? null : di.kind === 'past' ? 'Completed'
      : di.confirmed ? (di.kind === 'today' ? '📌 Occupied today' : `📌 Occupied · in ${di.days} day${di.days === 1 ? '' : 's'}`)
      : (di.kind === 'today' ? 'Requested for today' : `Requested · in ${di.days} day${di.days === 1 ? '' : 's'}`);
    const chipSty = !di ? {} : di.kind === 'past' ? { background: '#E5E7EB', color: '#6b7280' }
      : di.confirmed ? (di.kind === 'today' ? { background: '#FDE68A', color: '#92400e' } : { background: '#DBEAFE', color: '#1e40af' })
      : { background: '#FEF3C7', color: '#92400e' };
    return (
      <div key={b.id} style={{ background: tint, padding: '1.5rem', borderRadius: '8px', marginBottom: '1rem', border: `2px solid ${b.status === 'approved' ? '#059669' : b.status === 'rejected' ? '#dc2626' : '#F5A623'}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ color: '#2B4C7E', fontWeight: '600', margin: '0 0 0.5rem' }}>{b.hallName} <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>({b.id})</span></h3>
            <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>Organizer:</strong> {b.organizerName} ({b.organization})</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><Mail size={16} style={{ verticalAlign: 'middle' }} /> {b.email} | <Phone size={16} style={{ verticalAlign: 'middle' }} /> {b.fullPhone || b.phone}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><Calendar size={16} style={{ verticalAlign: 'middle' }} /> <span style={{ fontWeight: live ? '700' : '400', color: live ? '#1f2937' : undefined }}>{b.date}</span> | {b.start} - {b.end}
              {chipTxt && <span style={{ marginLeft: '0.75rem', padding: '0.2rem 0.7rem', borderRadius: '10px', fontSize: '0.78rem', fontWeight: '600', ...chipSty }}>{chipTxt}</span>}</p>
            <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>GSTIN:</strong> {b.gstin || <span style={{ color: '#9ca3af' }}>Not provided</span>}</p>
            {b.smartCard && <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>Smart Card No:</strong> {b.smartCard} {smartCardOk(b) ? <span style={{ color: '#047857' }}>✔ DPIIT, concession applies</span> : smartCardNonDpiit(b) ? <span style={{ color: '#b45309' }}>Non-DPIIT, no concession</span> : <span style={{ color: '#b45309' }}>⚠ not verified <button onClick={() => recheckCard(b, 'hall')} style={{ marginLeft: '0.4rem', padding: '0.15rem 0.6rem', border: '1px solid #F5A623', background: '#FFFBEB', color: '#b45309', borderRadius: '6px', cursor: 'pointer', fontSize: '0.8rem' }}>Check now</button></span>}</p>}
            {b.address && <p style={{ color: '#1f2937', margin: '0.25rem 0' }}><strong>Address:</strong> {b.address}</p>}
            {b.status === 'approved' && (hallPaid(b)
              ? <p style={{ color: '#047857', margin: '0.25rem 0' }}><strong>Payment:</strong> ₹{inr(b.payment.amount)} via {b.payment.mode} - Ref {b.payment.reference}{parseFloat(b.payment.discount) > 0 ? ` (Smart Card discount ₹${inr(b.payment.discount)})` : ''} ✓ received</p>
              : <p style={{ color: '#92600a', margin: '0.25rem 0' }}><strong>Payment:</strong> not recorded yet</p>)}
            <p style={{ color: '#1f2937', margin: '0.5rem 0' }}><strong>Purpose:</strong> {b.purpose}</p>
            <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>Attendees: {b.attendees}{b.req && ` | Requirements: ${b.req}`}</p>
            {(b.swaps || []).length > 0 && <p style={{ color: '#92600a', fontSize: '0.85rem', margin: '0.25rem 0' }}>⇄ {b.swaps.map(w => `${w.fromHall} → ${w.toHall} (${w.on}${w.reason ? ', ' + w.reason : ''})`).join('; ')}</p>}
            {b.msg && <p style={{ color: '#2B4C7E', fontWeight: '600', marginTop: '0.5rem', padding: '0.5rem', background: '#ffffff', borderRadius: '4px' }}><strong>Admin:</strong> {b.msg}</p>}
          </div>
          <span style={{ padding: '0.5rem 1rem', borderRadius: '12px', fontSize: '0.9rem', fontWeight: '600', height: 'fit-content', background: b.status === 'approved' ? 'rgba(13, 140, 79, 0.1)' : b.status === 'rejected' ? 'rgba(220, 38, 38, 0.1)' : 'rgba(245, 166, 35, 0.1)', color: b.status === 'approved' ? '#059669' : b.status === 'rejected' ? '#dc2626' : '#F5A623' }}>
            {b.status.toUpperCase()}
          </span>
        </div>
        {renderInvoices('hall', b)}
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          {b.status === 'pending' && <>
            <button onClick={() => { const m = prompt('Approval message (optional):'); if (m !== null) updateBooking(b.id, 'approved', m); }} style={{ flex: 1, padding: '0.75rem', background: 'rgba(13, 140, 79, 0.1)', color: '#059669', border: '2px solid #059669', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}><CheckCircle size={18} style={{ verticalAlign: 'middle' }} /> Approve</button>
            <button onClick={() => { const m = prompt('Rejection reason:'); if (m) updateBooking(b.id, 'rejected', m); }} style={{ flex: 1, padding: '0.75rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: '2px solid #dc2626', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}><XCircle size={18} style={{ verticalAlign: 'middle' }} /> Reject</button>
          </>}
          {b.status === 'approved' && !hallTaxInvoice(b) && <button onClick={() => openHallPay(b)} style={{ padding: '0.75rem 1rem', background: 'rgba(13,140,79,0.12)', color: '#059669', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>💳 {hallPaid(b) ? 'Edit payment' : 'Record payment'}</button>}
          {!hubOf && b.status === 'approved' && <button onClick={() => openInvoiceModal('hall', b, 'tax')} style={needsInvoice('hall', b) ? { padding: '0.75rem 1rem', background: '#E0F2FE', color: '#0c4a6e', border: '2px solid #0369a1', boxShadow: '0 0 0 3px rgba(3,105,161,0.25)', borderRadius: '6px', cursor: 'pointer', fontWeight: '700' } : { padding: '0.75rem 1rem', background: 'rgba(147, 197, 253, 0.2)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>🧾 {(b.invoices || []).some(i => !isProforma(i)) ? 'New invoice' : 'Generate invoice'}</button>}
          {!hubOf && (b.status === 'pending' || b.status === 'approved') && <button onClick={() => openInvoiceModal('hall', b, 'proforma')} style={{ padding: '0.75rem 1rem', background: 'rgba(245, 166, 35, 0.12)', color: '#92600a', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>📄 Proforma</button>}
          {b.status !== 'rejected' && <button onClick={() => openSwap(b)} title="Swap to another hall" style={{ padding: '0.75rem 1rem', background: 'rgba(245, 166, 35, 0.12)', color: '#92600a', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>⇄ Swap hall</button>}
          <button onClick={() => { setEditB(b); setTab('edit-b'); }} style={{ padding: '0.75rem 1rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer' }}><Edit2 size={18} /></button>
          <button onClick={async () => { 
  if (confirm('Delete this booking?')) {
    try {
      await deleteBooking(b.firebaseId);
      setBookings(bookings.filter(x => x.firebaseId !== b.firebaseId));
    } catch (error) {
      console.error('Error:', error);
      alert('Error deleting!');
    }
  }
}} style={{ padding: '0.75rem 1rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: 'none', borderRadius: '6px', cursor: 'pointer' }}><Trash2 size={18} /></button>
        </div>
      </div>
  ); };

  const dueReminders = coworking.filter(needsReminder);
  const activeMembersCount = (id) => coworkingMembers.filter(m => m.bookingId === id && !m.removed).length;
  const isActiveRec = isActive;
  const isPaidRec = isPaid;
  
 const exportToExcel = (data, fileName) => {
  if (!data?.length) { 
    alert('No data to export'); 
    return; 
  }
   
  // Clean data - remove unwanted fields and format properly
  const cleanedData = data.map(item => {
    const cleaned = { ...item };
    
    // Remove Firebase-specific fields
    delete cleaned.firebaseId;
    delete cleaned.createdAt;
    
    // Remove duplicate phone fields if fullPhone exists
    if (cleaned.fullPhone) {
      delete cleaned.phone;
      delete cleaned.countryCode;
    }
    
    // Flatten coworking payment / renewal objects so Excel doesn't show [object Object]
    if (cleaned.payment && typeof cleaned.payment === 'object') {
      cleaned.paymentAmount = cleaned.payment.amount;
      cleaned.paymentMode = cleaned.payment.mode;
      cleaned.paymentRef = cleaned.payment.reference;
    }
    delete cleaned.payment;
    if (Array.isArray(cleaned.history)) { cleaned.renewalsCompleted = cleaned.history.length; }
    delete cleaned.history;
    if (cleaned.renewal && typeof cleaned.renewal === 'object') {
      cleaned.renewalPending = `${cleaned.renewal.startDate} to ${cleaned.renewal.endDate}, seats ${cleaned.renewal.newSeats}, payment ${cleaned.renewal.paymentStatus}`;
    }
    delete cleaned.renewal;
    if (Array.isArray(cleaned.seatNos)) cleaned.seatNos = cleaned.seatNos.join(', ');

    // Format accompanying visitors properly
    if (cleaned.accompanying && Array.isArray(cleaned.accompanying)) {
      cleaned.accompanying = cleaned.accompanying.map(a => 
        `${a.name} (${a.countryCode || '+91'}${a.phone})${a.company ? ' - ' + a.company : ''}`
      ).join('; ');
    }
    
    return cleaned;
  });
  
  // Sort by ID ascending (DDMMYYYY parsed correctly as YYYYMMDD)
  const parseIdForExcel = (id) => {
    try {
      const p = (id || '').split('-');
      const d = p[1] || '01012000000';
      return parseInt(d.slice(4,8))*100000000 + parseInt(d.slice(2,4))*1000000 + parseInt(d.slice(0,2))*10000 + parseInt(p[2]||'0');
    } catch { return 0; }
  };
  cleanedData.sort((a, b) => parseIdForExcel(a.id) - parseIdForExcel(b.id));
   
  // Remove updatedAt from all rows
  cleanedData.forEach(item => { delete item.updatedAt; });

  // Collect all keys across all rows
  const allKeys = new Set();
  cleanedData.forEach(item => Object.keys(item).forEach(key => allKeys.add(key)));

  // Fields that should always appear LAST
  const trailingFields = ['accompanying', 'company', 'email', 'fullPhone'];
  // Fields that should appear FIRST in this order
  const leadingFields = ['id', 'prefix', 'name'];

  const allKeysArr = Array.from(allKeys);
  const orderedKeys = [
    ...leadingFields.filter(k => allKeysArr.includes(k)),
    ...allKeysArr.filter(k => !leadingFields.includes(k) && !trailingFields.includes(k)).sort(),
    ...trailingFields.filter(k => allKeysArr.includes(k))
  ];

  // Format header labels
  const headers = orderedKeys.map(key =>
    key === 'fullPhone' ? 'Full Phone' :
    key === 'toMeet' ? 'To Meet' :
    key === 'id' ? 'ID' :
    key === 'prefix' ? 'Prefix' :
    key.split(/(?=[A-Z])/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  );

  // Create data rows in the same strict order
  const ws_data = [headers];
  cleanedData.forEach(item => {
    const row = orderedKeys.map(key => item[key] !== undefined && item[key] !== null ? item[key] : '');
    ws_data.push(row);
  });
  
  const ws = XLSX.utils.aoa_to_sheet(ws_data);
  const colWidths = headers.map((header, i) => {
    const maxLength = Math.max(
      header.length,
      ...ws_data.slice(1).map(row => String(row[i] || '').length)
    );
    return { wch: Math.min(maxLength + 2, 50) };
  });
  ws['!cols'] = colWidths;
  
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  const today = new Date().toISOString().split('T')[0];
  const fullFileName = `${fileName}_${today}.xlsx`;
  XLSX.writeFile(wb, fullFileName);
  alert(`Excel file exported: ${fullFileName}`);
};

  const inp = { width: '100%', padding: '0.75rem', background: '#ffffff', border: '2px solid #d1d5db', borderRadius: '6px', color: '#1f2937', fontSize: '0.95rem' };
  const btn = { padding: '0.75rem 1.5rem', background: '#2B4C7E', color: '#ffffff', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.3s' };
  const btnAccent = { padding: '0.75rem 1.5rem', background: '#F5A623', color: '#ffffff', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.3s' };
  const card = { background: '#ffffff', borderRadius: '12px', padding: '2rem', marginBottom: '2rem', boxShadow: '0 2px 8px rgba(0,0,0,0.1)', border: '1px solid #e5e7eb' };
  
  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fa', fontFamily: 'Inter, sans-serif', color: '#1f2937' }}>
      <div style={{ background: '#2B4C7E', padding: '1.5rem 2rem', borderBottom: '4px solid #F5A623', boxShadow: '0 2px 8px rgba(0,0,0,0.1)' }}>
        <div style={{ maxWidth: '1400px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <img src="/StartupTN_logo.png" alt="StartupTN Logo" style={{ height: '50px', width: 'auto' }} />
            <h1 style={{ margin: 0, fontSize: '1.8rem', fontWeight: '700', color: '#ffffff' }}>Visitor Management</h1>
          </div>
         {isAdmin && <button onClick={logout} style={{ padding: '0.5rem 1rem', background: '#ffffff', color: '#2B4C7E', fontWeight: '600', border: '2px solid #F5A623', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}><LogOut size={18} /> Logout</button>}
        </div>
      </div>

      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '0 2rem', display: 'flex', gap: '0.5rem', borderBottom: '2px solid #e5e7eb', flexWrap: 'wrap', background: '#ffffff' }}>
        <button onClick={() => setTab('home')} style={{ padding: '0.75rem 1.5rem', background: tab === 'home' ? '#2B4C7E' : 'transparent', color: tab === 'home' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', borderRadius: '8px 8px 0 0', fontWeight: tab === 'home' ? '600' : '500', borderBottom: tab === 'home' ? '3px solid #F5A623' : 'none' }}>Home</button>
        {!isAdmin ? (
          <>
            <button onClick={() => setTab('v-entry')} style={{ padding: '0.75rem 1.5rem', background: tab === 'v-entry' ? '#2B4C7E' : 'transparent', color: tab === 'v-entry' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'v-entry' ? '600' : '500', borderBottom: tab === 'v-entry' ? '3px solid #F5A623' : 'none' }}>Visitor Entry</button>
            <button onClick={() => setTab('e-reg')} style={{ padding: '0.75rem 1.5rem', background: tab === 'e-reg' ? '#2B4C7E' : 'transparent', color: tab === 'e-reg' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'e-reg' ? '600' : '500', borderBottom: tab === 'e-reg' ? '3px solid #F5A623' : 'none' }}>Event Registration</button>
            <button onClick={() => setTab('h-book')} style={{ padding: '0.75rem 1.5rem', background: tab === 'h-book' ? '#2B4C7E' : 'transparent', color: tab === 'h-book' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'h-book' ? '600' : '500', borderBottom: tab === 'h-book' ? '3px solid #F5A623' : 'none' }}>Hall Booking</button>
            <button onClick={() => setTab('cowork')} style={{ padding: '0.75rem 1.5rem', background: tab === 'cowork' ? '#2B4C7E' : 'transparent', color: tab === 'cowork' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'cowork' ? '600' : '500', borderBottom: tab === 'cowork' ? '3px solid #F5A623' : 'none' }}>Coworking</button>
            <button onClick={() => setTab('feedback')} style={{ padding: '0.75rem 1.5rem', background: tab === 'feedback' ? '#2B4C7E' : 'transparent', color: tab === 'feedback' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'feedback' ? '600' : '500', borderBottom: tab === 'feedback' ? '3px solid #F5A623' : 'none' }}>Feedback</button>
            <button onClick={() => setTab('login')} style={{ padding: '0.75rem 1.5rem', background: tab === 'login' ? '#2B4C7E' : 'transparent', color: tab === 'login' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'login' ? '600' : '500', borderBottom: tab === 'login' ? '3px solid #F5A623' : 'none' }}>Admin</button>
          </>
        ) : (
          <>
            {<button onClick={() => setTab('admin-v')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-v' ? '#2B4C7E' : 'transparent', color: tab === 'admin-v' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-v' ? '600' : '500', borderBottom: tab === 'admin-v' ? '3px solid #F5A623' : 'none' }}>Visitors</button>}
            {<button onClick={() => setTab('admin-e')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-e' ? '#2B4C7E' : 'transparent', color: tab === 'admin-e' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-e' ? '600' : '500', borderBottom: tab === 'admin-e' ? '3px solid #F5A623' : 'none' }}>Events</button>}
            <button onClick={() => setTab('admin-h')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-h' ? '#2B4C7E' : 'transparent', color: tab === 'admin-h' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-h' ? '600' : '500', borderBottom: tab === 'admin-h' ? '3px solid #F5A623' : 'none' }}>Halls</button>
            <button onClick={() => setTab('admin-b')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-b' ? '#2B4C7E' : 'transparent', color: tab === 'admin-b' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-b' ? '600' : '500', borderBottom: tab === 'admin-b' ? '3px solid #F5A623' : 'none' }}>Bookings</button>
            <button onClick={() => setTab('admin-c')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-c' ? '#2B4C7E' : 'transparent', color: tab === 'admin-c' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-c' ? '600' : '500', borderBottom: tab === 'admin-c' ? '3px solid #F5A623' : 'none', position: 'relative' }}>Coworking{unreadCow > 0 && <span style={badgeStyle}>{unreadCow}</span>}</button>
            <button onClick={() => setTab('admin-cm')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-cm' ? '#2B4C7E' : 'transparent', color: tab === 'admin-cm' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-cm' ? '600' : '500', borderBottom: tab === 'admin-cm' ? '3px solid #F5A623' : 'none' }}>Members</button>
            {!hubOf && <button onClick={() => setTab('admin-r')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-r' ? '#2B4C7E' : 'transparent', color: tab === 'admin-r' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-r' ? '600' : '500', borderBottom: tab === 'admin-r' ? '3px solid #F5A623' : 'none' }}>Reports</button>}
            {!hubOf && (<button onClick={() => setTab('admin-fb')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-fb' ? '#2B4C7E' : 'transparent', color: tab === 'admin-fb' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-fb' ? '600' : '500', borderBottom: tab === 'admin-fb' ? '3px solid #F5A623' : 'none', position: 'relative' }}>
              Feedback {unreadFb > 0 && <span style={badgeStyle}>{unreadFb}</span>}
            </button>)}
            {!hubOf && <button onClick={() => setTab('admin-hm')} style={{ padding: '0.75rem 1.5rem', background: tab === 'admin-hm' ? '#2B4C7E' : 'transparent', color: tab === 'admin-hm' ? '#ffffff' : '#6b7280', border: 'none', cursor: 'pointer', fontWeight: tab === 'admin-hm' ? '600' : '500', borderBottom: tab === 'admin-hm' ? '3px solid #F5A623' : 'none' }}>Hub Managers</button>}
            {hubOf && <span style={{ alignSelf: 'center', marginLeft: 'auto', padding: '0.35rem 0.9rem', background: 'rgba(147,197,253,0.25)', color: '#2B4C7E', borderRadius: '999px', fontSize: '0.85rem', fontWeight: '600' }}>{hubRole.error ? 'Access could not be checked' : `${hubOf} hub manager`}</span>}
          </>
        )}
      </div>

      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '2rem' }}>
        {tab === 'home' && (
          <div>
            <div style={{ ...card, textAlign: 'center', background: 'linear-gradient(135deg, #2B4C7E 0%, #1e3a5f 100%)', color: '#ffffff', border: '3px solid #F5A623' }}>
              <h1 style={{ color: '#F5A623', fontSize: '2.5rem', marginBottom: '0.5rem' }}>Welcome to StartupTN</h1>
              <p style={{ color: '#ffffff', fontSize: '1.1rem', opacity: 0.9 }}>Tamil Nadu's Premier Startup Ecosystem Hub</p>
              {hubLink && !isAdmin && <p style={{ display: 'inline-block', marginTop: '0.75rem', padding: '0.4rem 1.2rem', borderRadius: '999px', background: 'rgba(245,166,35,0.2)', border: '1px solid #F5A623', color: '#F5A623', fontWeight: '700', fontSize: '1.1rem' }}>📍 StartupTN {hubLink} Hub</p>}
            </div>
            {!isAdmin && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem' }}>
                {[
                  { t: 'Visitor Entry', i: Users, tab: 'v-entry' },
                  { t: 'Event Registration', i: Calendar, tab: 'e-reg' },
                  { t: 'Hall Booking', i: Building, tab: 'h-book' },
                  { t: 'Coworking Space', i: Briefcase, tab: 'cowork' }
                ].map(x => (
                  <div key={x.tab} onClick={() => setTab(x.tab)} style={{ ...card, cursor: 'pointer', border: '3px solid #2B4C7E', textAlign: 'center', transition: 'all 0.3s' }}>
                    <x.i size={48} color="#F5A623" style={{ margin: '0 auto 1rem' }} />
                    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>{x.t}</h3>
                  </div>
                ))}
              </div>
            )}
            {isAdmin && (
              <div>
                <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Dashboard</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                  {[
                    ...(hubOf ? [{ t: 'Visitors', v: visitors.filter(v => (normDistrict(v.district) || 'Chennai') === hubOf).length, i: Users }] : [{ t: 'Visitors', v: visitors.length, i: Users }, { t: 'Events', v: events.length, i: Calendar }]),
                    { t: 'Pending Bookings', v: bookings.filter(b => b.status === 'pending').length, i: Building },
                    { t: 'Coworking Awaiting Approval', v: coworking.filter(needsApproval).length, i: Briefcase },
                    { t: 'Coworking Pending Payment', v: coworking.filter(c => c.status === 'pending' && !needsApproval(c)).length, i: Briefcase },
                    { t: 'Renewals Due', v: coworking.filter(c => cowFlags(c).renewal).length, i: Briefcase }
                  ].map(x => (
                    <div key={x.t} style={{ ...card, textAlign: 'center', background: 'linear-gradient(135deg, #2B4C7E 0%, #1e3a5f 100%)', border: '2px solid #F5A623' }}>
                      <x.i size={32} color="#F5A623" />
                      <h3 style={{ color: '#ffffff', marginTop: '0.5rem', fontSize: '2rem' }}>{x.v}</h3>
                      <p style={{ color: '#ffffff', opacity: 0.9 }}>{x.t}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

{tab === 'v-entry' && (
  <div style={card}>
    <button onClick={() => setTab('home')} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Visitor Registration{hubLink ? ` - StartupTN ${hubLink} Hub` : ''}</h2>
    <form onSubmit={submitV} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Name *</label>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '0.5rem' }}>
          <select value={vForm.prefix} onChange={(e) => setVForm({ ...vForm, prefix: e.target.value })} style={inp}>
            {['Mr', 'Ms', 'Mrs', 'Dr', 'Prof'].map(p => <option key={p} value={p}>{p}.</option>)}
          </select>
          <input type="text" value={vForm.name} onChange={(e) => setVForm({ ...vForm, name: e.target.value })} required style={inp} placeholder="Full Name" />
        </div>
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email *</label>
        <input type="email" value={vForm.email} onChange={(e) => setVForm({ ...vForm, email: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Hub / District *</label>
        <select value={vForm.district || ''} onChange={(e) => setVForm({ ...vForm, district: e.target.value })} required disabled={!isAdmin && !!hubLink} style={inp}>
          <option value="">Select the hub you are visiting</option>
          {hubChoices.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone Number *</label>
        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '0.5rem' }}>
          <input 
            type="text" 
            value={vForm.countryCode} 
            onChange={(e) => setVForm({...vForm, countryCode: e.target.value})}
            style={inp}
            placeholder="+91"
          />
          <input 
            type="tel" 
            value={vForm.phone} 
            onChange={(e) => setVForm({...vForm, phone: e.target.value.replace(/\D/g, '')})}
            pattern="[0-9]{10}"
            maxLength="10"
            required
            style={inp}
            placeholder="10-digit mobile"
          />
        </div>
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Company *</label>
        <input type="text" value={vForm.company} onChange={(e) => setVForm({ ...vForm, company: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Purpose *</label>
        <input type="text" value={vForm.purpose} onChange={(e) => setVForm({ ...vForm, purpose: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>To Meet *</label>
        <input type="text" value={vForm.toMeet} onChange={(e) => setVForm({ ...vForm, toMeet: e.target.value })} required style={inp} />
      </div>
      
      <div style={{ gridColumn: '1 / -1', marginTop: '1rem', padding: '1rem', background: '#f3f4f6', borderRadius: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <label style={{ color: '#2B4C7E', fontWeight: '600' }}>Accompanying Visitors (Optional)</label>
          <button 
            type="button"
            onClick={() => setVForm({
              ...vForm, 
              accompanying: [...vForm.accompanying, {name:'', phone:'', countryCode:'+91', company:''}]
            })}
            style={{ ...btn, padding: '0.5rem 1rem', background: '#0d8c4f' }}
          >
            <Plus size={16} /> Add Companion
          </button>
        </div>
        
        {vForm.accompanying.map((comp, idx) => (
          <div key={idx} style={{ background: '#ffffff', padding: '1rem', marginBottom: '0.5rem', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
              <input 
                type="text"
                placeholder="Name *"
                value={comp.name}
                onChange={(e) => {
                  const newAcc = [...vForm.accompanying];
                  newAcc[idx].name = e.target.value;
                  setVForm({...vForm, accompanying: newAcc});
                }}
                style={inp}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: '0.5rem' }}>
                <input 
                  type="text"
                  value={comp.countryCode}
                  onChange={(e) => {
                    const newAcc = [...vForm.accompanying];
                    newAcc[idx].countryCode = e.target.value;
                    setVForm({...vForm, accompanying: newAcc});
                  }}
                  style={inp}
                  placeholder="+91"
                />
                <input 
                  type="tel"
                  placeholder="Phone *"
                  value={comp.phone}
                  onChange={(e) => {
                    const newAcc = [...vForm.accompanying];
                    newAcc[idx].phone = e.target.value.replace(/\D/g, '');
                    setVForm({...vForm, accompanying: newAcc});
                  }}
                  pattern="[0-9]{10}"
                  maxLength="10"
                  style={inp}
                />
              </div>
              <input 
                type="text"
                placeholder="Company"
                value={comp.company}
                onChange={(e) => {
                  const newAcc = [...vForm.accompanying];
                  newAcc[idx].company = e.target.value;
                  setVForm({...vForm, accompanying: newAcc});
                }}
                style={inp}
              />
            </div>
            <button 
              type="button"
              onClick={() => {
                const newAcc = vForm.accompanying.filter((_, i) => i !== idx);
                setVForm({...vForm, accompanying: newAcc});
              }}
              style={{ marginTop: '0.5rem', padding: '0.5rem 1rem', background: '#dc2626', color: '#ffffff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
            >
              <Minus size={16} /> Remove
            </button>
          </div>
        ))}
      </div>
      
      <div style={{ gridColumn: '1 / -1' }}>
        <button type="submit" style={{ ...btn, width: '100%' }}>Submit Registration</button>
      </div>
    </form>
  </div>
)}

{tab === 'e-reg' && (
  <div style={card}>
    <button onClick={() => setTab('home')} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Event Registration</h2>
    {getUpcomingEvents().length === 0 ? (
      <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No upcoming events available</p>
    ) : (
      <form onSubmit={submitReg} style={{ display: 'grid', gap: '1rem' }}>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Select Event *</label>
          <select value={regForm.eventId} onChange={(e) => setRegForm({ ...regForm, eventId: e.target.value })} required style={inp}>
            <option value="">Choose event</option>
            {getUpcomingEvents().map(e => <option key={e.id} value={e.id}>{e.eventName} - {e.date}{e.district && normDistrict(e.district) !== 'Chennai' ? ` (${normDistrict(e.district)})` : ''}</option>)}
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Name *</label>
            <input type="text" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} required style={inp} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email *</label>
            <input type="email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} required style={inp} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone Number *</label>
            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '0.5rem' }}>
              <input 
                type="text" 
                value={regForm.countryCode} 
                onChange={(e) => setRegForm({...regForm, countryCode: e.target.value})}
                style={inp}
                placeholder="+91"
              />
              <input 
                type="tel" 
                value={regForm.phone} 
                onChange={(e) => setRegForm({...regForm, phone: e.target.value.replace(/\D/g, '')})}
                pattern="[0-9]{10}"
                maxLength="10"
                required
                style={inp}
                placeholder="10-digit mobile"
              />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Company</label>
            <input type="text" value={regForm.company} onChange={(e) => setRegForm({ ...regForm, company: e.target.value })} style={inp} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Designation</label>
            <input type="text" value={regForm.designation} onChange={(e) => setRegForm({ ...regForm, designation: e.target.value })} style={inp} />
          </div>
        </div>
        
        <div style={{ gridColumn: '1 / -1', marginTop: '1rem', padding: '1rem', background: '#f3f4f6', borderRadius: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <label style={{ color: '#2B4C7E', fontWeight: '600' }}>Accompanying Visitors (Optional)</label>
            <button 
              type="button"
              onClick={() => setRegForm({
                ...regForm, 
                accompanying: [...regForm.accompanying, {name:'', phone:'', countryCode:'+91', company:''}]
              })}
              style={{ ...btn, padding: '0.5rem 1rem', background: '#0d8c4f' }}
            >
              <Plus size={16} /> Add Companion
            </button>
          </div>
          
          {regForm.accompanying.map((comp, idx) => (
            <div key={idx} style={{ background: '#ffffff', padding: '1rem', marginBottom: '0.5rem', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                <input 
                  type="text"
                  placeholder="Name *"
                  value={comp.name}
                  onChange={(e) => {
                    const newAcc = [...regForm.accompanying];
                    newAcc[idx].name = e.target.value;
                    setRegForm({...regForm, accompanying: newAcc});
                  }}
                  style={inp}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: '0.5rem' }}>
                  <input 
                    type="text"
                    value={comp.countryCode}
                    onChange={(e) => {
                      const newAcc = [...regForm.accompanying];
                      newAcc[idx].countryCode = e.target.value;
                      setRegForm({...regForm, accompanying: newAcc});
                    }}
                    style={inp}
                    placeholder="+91"
                  />
                  <input 
                    type="tel"
                    placeholder="Phone *"
                    value={comp.phone}
                    onChange={(e) => {
                      const newAcc = [...regForm.accompanying];
                      newAcc[idx].phone = e.target.value.replace(/\D/g, '');
                      setRegForm({...regForm, accompanying: newAcc});
                    }}
                    pattern="[0-9]{10}"
                    maxLength="10"
                    style={inp}
                  />
                </div>
                <input 
                  type="text"
                  placeholder="Company"
                  value={comp.company}
                  onChange={(e) => {
                    const newAcc = [...regForm.accompanying];
                    newAcc[idx].company = e.target.value;
                    setRegForm({...regForm, accompanying: newAcc});
                  }}
                  style={inp}
                />
              </div>
              <button 
                type="button"
                onClick={() => {
                  const newAcc = regForm.accompanying.filter((_, i) => i !== idx);
                  setRegForm({...regForm, accompanying: newAcc});
                }}
                style={{ marginTop: '0.5rem', padding: '0.5rem 1rem', background: '#dc2626', color: '#ffffff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
              >
                <Minus size={16} /> Remove
              </button>
            </div>
          ))}
        </div>
        
        <button type="submit" style={{ ...btn, width: '100%' }}>Register for Event</button>
      </form>
    )}
  </div>
)}

{tab === 'h-book' && (
  <div style={card}>
    <button onClick={() => setTab('home')} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Hall Booking Request</h2>
    
    <div style={{ background: '#EFF6FF', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '1rem', marginBottom: '1.5rem' }}>
      <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Hub / Location *</label>
      <select value={bForm.district} onChange={(e) => setBForm({ ...bForm, district: e.target.value, hallId: '', hallName: '' })} style={inp}>
        <option value="">Select the hub where you want to book</option>
        {hallHubs.map(d => <option key={d} value={d}>{d}</option>)}
      </select>
    </div>
    {bForm.district && halls.length > 0 && (
      <div style={{ marginBottom: '2rem' }}>
        <h3 style={{ color: '#2B4C7E', fontWeight: '600', marginBottom: '1rem' }}>Available Halls — {bForm.district}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
          {hubHalls.map(h => {
            const bookingCount = isHallAvailable(h.id, bForm.date);
            return (
              <div key={h.id} style={{ background: '#f3f4f6', padding: '1rem', borderRadius: '8px', border: '2px solid #2B4C7E' }}>
                <h4 style={{ color: '#2B4C7E' }}>{h.name}</h4>
                <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>{h.kind ? `${h.kind} · ` : ''}{h.capacity ? `Capacity: ${h.capacity}` : 'Capacity: to be confirmed'}</p>
                {bookingCount > 0 && (
                  <p style={{ color: '#F5A623', fontSize: '0.85rem', fontWeight: '600' }}>
                    {bookingCount} approved booking(s) for selected date
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    )}
    
    <form onSubmit={submitB} style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Select Hall *</label>
          <select value={bForm.hallId} onChange={(e) => { const h = halls.find(x => x.id === e.target.value); setBForm({ ...bForm, hallId: e.target.value, hallName: hallLabel(h) }); }} required disabled={!bForm.district} style={inp}>
            <option value="">{bForm.district ? 'Choose hall' : 'Select the hub first'}</option>
            {hubHalls.map(h => <option key={h.id} value={h.id}>{h.name}{h.capacity ? ` (${h.capacity})` : ''}</option>)}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Organizer Name *</label>
          <input 
            type="text" 
            value={bForm.organizerName} 
            onChange={(e) => setBForm({...bForm, organizerName: e.target.value})}
            required
            style={inp}
            placeholder="Name of person booking"
          />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email *</label>
          <input type="email" value={bForm.email} onChange={(e) => setBForm({ ...bForm, email: e.target.value })} required style={inp} />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone Number *</label>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '0.5rem' }}>
            <input 
              type="text" 
              value={bForm.countryCode} 
              onChange={(e) => setBForm({...bForm, countryCode: e.target.value})}
              style={inp}
              placeholder="+91"
            />
            <input 
              type="tel" 
              value={bForm.phone} 
              onChange={(e) => setBForm({...bForm, phone: e.target.value.replace(/\D/g, '')})}
              pattern="[0-9]{10}"
              maxLength="10"
              required
              style={inp}
              placeholder="10-digit mobile"
            />
          </div>
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Organization *</label>
          <input 
            type="text" 
            value={bForm.organization} 
            onChange={(e) => setBForm({...bForm, organization: e.target.value})}
            required
            style={inp}
            placeholder="Company/Group name"
          />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Purpose *</label>
          <input type="text" value={bForm.purpose} onChange={(e) => setBForm({ ...bForm, purpose: e.target.value })} required style={inp} />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Date *</label>
          <DateInput 
             max="2100-12-31" 
            value={bForm.date}
            min={getTodayDate()}
            onChange={(e) => setBForm({...bForm, date: e.target.value})}
            required
            style={inp}
          />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Start Time *</label>
          <input type="time" value={bForm.start} onChange={(e) => setBForm({ ...bForm, start: e.target.value })} required style={inp} />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>End Time *</label>
          <input type="time" value={bForm.end} onChange={(e) => setBForm({ ...bForm, end: e.target.value })} required style={inp} />
        </div>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Attendees *</label>
          <input type="number" value={bForm.attendees} onChange={(e) => setBForm({ ...bForm, attendees: e.target.value })} required style={inp} />
        </div>
      </div>
           <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Address *</label>
        <textarea value={bForm.address} onChange={(e) => setBForm({ ...bForm, address: e.target.value })} required style={{ ...inp, minHeight: '80px' }} placeholder="Complete billing address" />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>GSTIN <span style={{ color: '#6b7280', fontWeight: '400' }}>(Optional)</span></label>
        <input type="text" value={bForm.gstin} onChange={(e) => setBForm({ ...bForm, gstin: e.target.value.toUpperCase() })} maxLength="15" style={inp} placeholder="e.g. 33AAAAA0000A1Z5" />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Smart Card Number <span style={{ color: '#6b7280', fontWeight: '400' }}>(Optional)</span></label>
        <input type="text" value={bForm.smartCard} onChange={(e) => setBForm({ ...bForm, smartCard: e.target.value })} style={inp} placeholder="Smart Card Number" />
        <SmartCardNote card={bForm.smartCard} name={bForm.organization} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Special Requirements</label>
        <textarea value={bForm.req} onChange={(e) => setBForm({ ...bForm, req: e.target.value })} style={{ ...inp, minHeight: '100px' }} />
      </div>
      <button type="submit" style={{ ...btn, width: '100%' }}>Submit Booking Request</button>
    </form>
{!isAdmin && (() => {
  const find = () => {
    const id = invLookup.id.trim().toUpperCase();
    const em = invLookup.email.trim().toLowerCase();
    if (!id || !em) { setInvLookup({ ...invLookup, found: null, error: 'Enter your Booking ID and the email you registered with.' }); return; }
    const hit = bookings.find(b => (b.id || '').toUpperCase() === id) ? { kind: 'hall', rec: bookings.find(b => (b.id || '').toUpperCase() === id) }
      : coworking.find(c => (c.id || '').toUpperCase() === id) ? { kind: 'cowork', rec: coworking.find(c => (c.id || '').toUpperCase() === id) } : null;
    if (!hit || String(hit.rec.email || '').trim().toLowerCase() !== em) { setInvLookup({ ...invLookup, found: null, error: 'No booking found for this Booking ID and email.' }); return; }
    setInvLookup({ ...invLookup, found: hit, error: '' });
  };
  const list = (invLookup.found && invLookup.found.rec.invoices) || [];
  return (
    <details open={!!invLookup.id} style={{ marginTop: '1.5rem', background: '#EFF6FF', border: '2px solid #2B4C7E', borderRadius: '10px', padding: '1rem 1.25rem' }}>
      <summary style={{ cursor: 'pointer', color: '#2B4C7E', fontWeight: '700', fontSize: '1.05rem' }}>🧾 Already booked? Download your invoice</summary>
      <p style={{ color: '#6b7280' }}>Enter your Booking ID and the email address used for the booking.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
        <input type="text" placeholder="Booking ID" value={invLookup.id} onChange={e => setInvLookup({ ...invLookup, id: e.target.value, found: null, error: '' })} style={inp} />
        <input type="email" placeholder="Registered email" value={invLookup.email} onChange={e => setInvLookup({ ...invLookup, email: e.target.value, found: null, error: '' })} style={inp} />
      </div>
      <button onClick={find} style={btn}>Find my invoices</button>
      {invLookup.error && <p style={{ color: '#b91c1c', marginTop: '1rem' }}>{invLookup.error}</p>}
      {invLookup.found && (list.length === 0
        ? <p style={{ color: '#6b7280', marginTop: '1rem' }}>No invoice has been generated for this booking yet. It is issued by StartupTN after confirmation and is also emailed to you.</p>
        : <div style={{ marginTop: '1.25rem' }}>
            {list.map(i => (
              <div key={i.no} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', padding: '0.75rem 0', borderTop: '1px solid #e5e7eb' }}>
                <strong style={{ color: '#2B4C7E' }}>{i.no}</strong>
                {isProforma(i) && <span style={{ padding: '0.1rem 0.5rem', borderRadius: '10px', fontSize: '0.75rem', background: 'rgba(245,166,35,0.15)', color: '#92600a' }}>Proforma</span>}
                <span style={{ color: '#6b7280' }}>{invDate(i.date)} · {i.lines && i.lines[0] ? i.lines[0].title : ''} · INR {money(i.total)}</span>
                <button onClick={() => downloadInvoice(i)} style={{ padding: '0.35rem 0.9rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: '2px solid #2B4C7E', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Download PDF</button>
              </div>
            ))}
          </div>)}
    </details>
  );
})()}
  </div>
)}

{tab === 'cowork' && (
  <div style={card}>
    <button onClick={() => setTab('home')} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Coworking Space Request</h2>
    <form onSubmit={submitC} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
      <div style={{ gridColumn: '1 / -1', background: '#EFF6FF', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '1rem' }}>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>District / Location *</label>
        <select value={cForm.district} onChange={(e) => setCForm({ ...cForm, district: e.target.value })} required style={inp}>
          <option value="">Select the district where you want the coworking space</option>
          {coworkDistricts().map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        {cForm.district && <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: '#2B4C7E' }}>Seats are allotted by StartupTN when your request is approved.</p>}
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Name *</label>
        <input type="text" value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email *</label>
        <input type="email" value={cForm.email} onChange={(e) => setCForm({ ...cForm, email: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone Number *</label>
        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '0.5rem' }}>
          <input 
            type="text" 
            value={cForm.countryCode} 
            onChange={(e) => setCForm({...cForm, countryCode: e.target.value})}
            style={inp}
            placeholder="+91"
          />
          <input 
            type="tel" 
            value={cForm.phone} 
            onChange={(e) => setCForm({...cForm, phone: e.target.value.replace(/\D/g, '')})}
            pattern="[0-9]{10}"
            maxLength="10"
            required
            style={inp}
            placeholder="10-digit mobile"
          />
        </div>
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Company *</label>
        <input type="text" value={cForm.company} onChange={(e) => setCForm({ ...cForm, company: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Seats *</label>
        <input type="number" value={cForm.seats} onChange={(e) => setCForm({ ...cForm, seats: e.target.value })} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Start Date *</label>
        <DateInput 
           max="2100-12-31" 
          value={cForm.startDate}
          min={getTodayDate()}
          onChange={(e) => setCForm({...cForm, startDate: e.target.value, endDate: monthEnd(e.target.value, cMonths)})}
          required
          style={inp}
        />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Period *</label>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <select value={cMonths} onChange={(e) => { const n = parseInt(e.target.value, 10); setCMonths(n); setCForm({ ...cForm, endDate: monthEnd(cForm.startDate, n) }); }} style={{ ...inp, maxWidth: '9rem' }}>
            {PERIOD_MONTHS.map(n => <option key={n} value={n}>{n} month{n > 1 ? 's' : ''}</option>)}
          </select>
          <DateInput  value={cForm.endDate} readOnly required placeholder="End date" style={{ ...inp, background: '#f3f4f6' }} />
        </div>
        <p style={{ margin: '0.3rem 0 0', color: '#6b7280', fontSize: '0.8rem' }}>Ends the day before the same date next month (e.g. 7 Dec to 6 Jan).</p>
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Purpose *</label>
        <textarea value={cForm.purpose} onChange={(e) => setCForm({ ...cForm, purpose: e.target.value })} required style={{ ...inp, minHeight: '100px' }} />
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Address *</label>
        <textarea value={cForm.address} onChange={(e) => setCForm({ ...cForm, address: e.target.value })} required style={{ ...inp, minHeight: '80px' }} placeholder="Billing / company address" />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>GSTIN <span style={{ fontWeight: '400', color: '#6b7280' }}>(optional)</span></label>
        <input type="text" value={cForm.gstin} onChange={(e) => setCForm({ ...cForm, gstin: e.target.value.toUpperCase() })} maxLength="15" style={inp} placeholder="15-character GSTIN" />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Smart Card Number <span style={{ fontWeight: '400', color: '#6b7280' }}>(optional)</span></label>
        <input type="text" value={cForm.smartCard} onChange={(e) => setCForm({ ...cForm, smartCard: e.target.value })} style={inp} placeholder="Smart Card Number" />
        <SmartCardNote card={cForm.smartCard} name={cForm.company} />
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <button type="submit" style={{ ...btn, width: '100%' }}>Register &amp; Get Coworking ID</button>
      </div>
    </form>
    <div style={{ marginTop: '2rem', padding: '1.5rem', background: '#EFF6FF', border: '2px solid #2B4C7E', borderRadius: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h3 style={{ color: '#2B4C7E', fontWeight: '700', margin: '0 0 0.25rem' }}>🔑 Already have a Coworking ID?</h3>
          <p style={{ color: '#6b7280', margin: 0, fontSize: '0.9rem' }}>Pay, register or update team members, and renew or exit using your ID.</p>
        </div>
        <button onClick={() => { setPortalId(''); setTab('cowork-manage'); }} style={{ ...btn, background: '#F5A623', whiteSpace: 'nowrap' }}>
          Open with my ID
        </button>
      </div>
    </div>
  </div>
)}

{tab === 'login' && !isAdmin && (
  <div style={{ maxWidth: '500px', margin: '0 auto' }}>
    <div style={card}>
      <h2 style={{ color: '#2B4C7E', fontWeight: '700', textAlign: 'center', marginBottom: '2rem' }}>Admin Login</h2>
      <form onSubmit={login}>
        <div style={{ marginBottom: '1.5rem' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Username</label>
          <input type="text" value={loginData.user} onChange={(e) => setLoginData({ ...loginData, user: e.target.value })} required style={inp} placeholder=" " />
        </div>
        <div style={{ marginBottom: '2rem' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Password</label>
          <input type="password" value={loginData.pass} onChange={(e) => setLoginData({ ...loginData, pass: e.target.value })} required style={inp} placeholder=" " />
        </div>
        <button type="submit" style={{ ...btn, width: '100%' }}>Login</button>
      </form>
    </div>
  </div>
)}

{tab === 'admin-v' && isAdmin && (
  <div style={card}>
    <div style={{ marginBottom: '1.5rem' }}>
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Visitor Management</h2>
    <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
      {!hubOf && selectedVisitors.length > 0 && (
        <button onClick={async () => {
          if (confirm(`Delete ${selectedVisitors.length} selected visitor(s)?`)) {
            try {
              for (const fid of selectedVisitors) {
                await deleteVisitor(fid);
              }
              setVisitors(visitors.filter(v => !selectedVisitors.includes(v.firebaseId)));
              setSelectedVisitors([]);
            } catch(e) { alert('Error deleting!'); }
          }
        }} style={{ ...btn, background: '#dc2626', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Trash2 size={16} /> Delete Selected ({selectedVisitors.length})
        </button>
      )}
      <button onClick={() => exportToExcel(getFilteredVisitors().map(v => ({ ...v, district: normDistrict(v.district) || 'Chennai' })), hubOf ? `StartupTN_Visitors_${hubOf}` : (visitorHub ? `StartupTN_Visitors_${visitorHub}` : 'StartupTN_Visitors'))} style={{ ...btn, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Download size={18} /> Export to Excel
      </button>
    </div>
  </div>
  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
    <div style={{ position: 'relative', flex: '2', minWidth: '220px' }}>
      <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#6b7280' }} />
      <input type="text" placeholder="Search by ID, Name, Company, To Meet, Purpose, Phone, Accompanying..." value={visitorSearch} onChange={(e) => setVisitorSearch(e.target.value)} style={{ ...inp, paddingLeft: '2.5rem' }} />
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <label style={{ color: '#6b7280', fontSize: '0.9rem', whiteSpace: 'nowrap' }}>From:</label>
      <DateInput  max="2100-12-31" value={visitorDateFrom} onChange={(e) => setVisitorDateFrom(e.target.value)} style={{ ...inp, minWidth: '150px' }} />
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <label style={{ color: '#6b7280', fontSize: '0.9rem', whiteSpace: 'nowrap' }}>To:</label>
      <DateInput  max="2100-12-31" value={visitorDateTo} onChange={(e) => setVisitorDateTo(e.target.value)} style={{ ...inp, minWidth: '150px' }} />
    </div>
    {(visitorDateFrom || visitorDateTo) && (
      <button onClick={() => { setVisitorDateFrom(''); setVisitorDateTo(''); }} style={{ ...btn, background: '#e5e7eb', color: '#1f2937', padding: '0.75rem 1rem' }}>Clear</button>
    )}
  </div>
</div>    <h3 style={{ color: '#2B4C7E', fontWeight: '600', marginTop: '2rem' }}>{editV ? 'Edit' : 'Add'} Visitor</h3>
    <form onSubmit={submitV} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '0.5rem' }}>
        <select value={vForm.prefix} onChange={(e) => setVForm({ ...vForm, prefix: e.target.value })} style={inp}>
          {['Mr', 'Ms', 'Mrs', 'Dr', 'Prof'].map(p => <option key={p} value={p}>{p}.</option>)}
        </select>
        <input type="text" placeholder="Name" value={vForm.name} onChange={(e) => setVForm({ ...vForm, name: e.target.value })} required style={inp} />
      </div>
      {['email', 'company', 'purpose', 'toMeet'].map(f => (
        <input key={f} type={f === 'email' ? 'email' : 'text'} placeholder={f === 'toMeet' ? 'To Meet' : f.charAt(0).toUpperCase() + f.slice(1)} value={vForm[f]} onChange={(e) => setVForm({ ...vForm, [f]: e.target.value })} required style={inp} />
      ))}
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Hub / District *</label>
        <select value={vForm.district || ''} onChange={(e) => setVForm({ ...vForm, district: e.target.value })} required style={inp}>
          <option value="">Select the hub you are visiting</option>
          {hubChoices.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: '0.5rem' }}>
        <input 
          type="text" 
          value={vForm.countryCode} 
          onChange={(e) => setVForm({...vForm, countryCode: e.target.value})}
          style={inp}
          placeholder="+91"
        />
        <input 
          type="tel" 
          placeholder="Phone"
          value={vForm.phone} 
          onChange={(e) => setVForm({...vForm, phone: e.target.value.replace(/\D/g, '')})}
          pattern="[0-9]{10}"
          maxLength="10"
          required
          style={inp}
        />
      </div>
      <button type="submit" style={{ ...btn, gridColumn: '1 / -1' }}>{editV ? 'Update' : 'Add'} Visitor</button>
      {editV && <button type="button" onClick={() => { setEditV(null); setVForm({ prefix: 'Mr', name: '', email: '', phone: '', countryCode: '+91', company: '', purpose: '', toMeet: '', district: lastHub(), accompanying: [] }); }} style={{ ...btn, gridColumn: '1 / -1', background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>}
    </form>
    {!hubOf && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', margin: '0.5rem 0 1rem' }}>
      {['', ...DISTRICTS].map(d => <button key={d} onClick={() => setVisitorHub(d)} style={{ padding: '0.3rem 0.8rem', borderRadius: '999px', border: '1px solid #cbd5e1', background: visitorHub === d ? '#E0ECFF' : 'white', color: '#2B4C7E', cursor: 'pointer', fontWeight: visitorHub === d ? '700' : '500', fontSize: '0.85rem' }}>{d || 'All hubs'}{d ? ` (${visitors.filter(v => (normDistrict(v.district) || 'Chennai') === d).length})` : ` (${visitors.length})`}</button>)}
    </div>}
    <div style={{ margin: '0 0 1.5rem', background: '#F8FAFC', border: '1px solid #cbd5e1', borderRadius: '12px', padding: '1rem 1.25rem' }}>
      <div style={{ color: '#2B4C7E', fontWeight: '700', fontSize: '1.1rem' }}>📅 Visitor calendar{visitorDateFrom && visitorDateFrom === visitorDateTo ? ` - showing ${formatDate(visitorDateFrom)}` : ''}</div>
      {(() => {
        const scoped = visitors.filter(v => { const h = normDistrict(v.district) || 'Chennai'; return hubOf ? h === hubOf : (!visitorHub || h === visitorHub); });
        const counts = {}; scoped.forEach(v => { const d = visitDateOf(v); if (d) counts[d] = (counts[d] || 0) + 1; });
        const [yy, mm] = visitorMonth.split('-').map(Number);
        const first = new Date(yy, mm - 1, 1), days = new Date(yy, mm, 0).getDate();
        const lead = (first.getDay() + 6) % 7; // week starts Monday
        const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${visitorMonth}-${String(i + 1).padStart(2, '0')}`)];
        const monthTotal = Object.entries(counts).filter(([d]) => d.startsWith(visitorMonth)).reduce((n, [, c]) => n + c, 0);
        const shift = (n) => { const d = new Date(yy, mm - 1 + n, 1); setVisitorMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
        const pick = (d) => { if (visitorDateFrom === d && visitorDateTo === d) { setVisitorDateFrom(''); setVisitorDateTo(''); } else { setVisitorDateFrom(d); setVisitorDateTo(d); } };
        const chip = { padding: '0.4rem 1rem', borderRadius: '999px', border: '1px solid #cbd5e1', background: 'white', color: '#2B4C7E', cursor: 'pointer', fontSize: '0.95rem' };
        const t = todayStr(); const y = new Date(); y.setDate(y.getDate() - 1); const ys = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
        return (
          <div style={{ marginTop: '0.75rem', width: '100%' }}>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
              <button style={chip} onClick={() => { setVisitorMonth(t.slice(0, 7)); pick(t); }}>Today ({counts[t] || 0})</button>
              <button style={chip} onClick={() => { setVisitorMonth(ys.slice(0, 7)); pick(ys); }}>Yesterday ({counts[ys] || 0})</button>
              <button style={chip} onClick={() => { setVisitorDateFrom(`${visitorMonth}-01`); setVisitorDateTo(`${visitorMonth}-${String(days).padStart(2, '0')}`); }}>Whole month ({monthTotal})</button>
              <button style={chip} onClick={() => { setVisitorDateFrom(''); setVisitorDateTo(''); }}>Clear</button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <button style={chip} onClick={() => shift(-1)}>‹</button>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                <select value={mm} onChange={(e) => setVisitorMonth(`${yy}-${String(e.target.value).padStart(2, '0')}`)} style={{ ...inp, width: 'auto', padding: '0.4rem 0.6rem', fontWeight: '600', color: '#2B4C7E' }}>
                  {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
                </select>
                <select value={yy} onChange={(e) => setVisitorMonth(`${e.target.value}-${String(mm).padStart(2, '0')}`)} style={{ ...inp, width: 'auto', padding: '0.4rem 0.6rem', fontWeight: '600', color: '#2B4C7E' }}>
                  {Array.from({ length: Math.max(new Date().getFullYear() + 2, yy) - Math.min(2024, yy) + 1 }, (_, i) => Math.min(2024, yy) + i).map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <strong style={{ color: '#2B4C7E' }}>- {monthTotal} visitor{monthTotal === 1 ? '' : 's'}</strong>
              </div>
              <button style={chip} onClick={() => shift(1)}>›</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px' }}>
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => <div key={w} style={{ textAlign: 'center', fontSize: '0.9rem', fontWeight: '600', color: '#6b7280' }}>{w}</div>)}
              {cells.map((d, i) => { if (!d) return <div key={'b' + i} />; const n = counts[d] || 0; const sel = visitorDateFrom === d && visitorDateTo === d;
                return (
                  <button key={d} onClick={() => pick(d)} title={`${formatDate(d)}: ${n} visitor${n === 1 ? '' : 's'}`} style={{ padding: '0.9rem 0', borderRadius: '10px', cursor: 'pointer', border: sel ? '2px solid #2B4C7E' : d === t ? '1px solid #F5A623' : '1px solid #e5e7eb', background: sel ? '#DBEAFE' : n ? '#EFF6FF' : 'white', color: '#1f2937' }}>
                    <div style={{ fontSize: '1.15rem', fontWeight: '600' }}>{Number(d.slice(8))}</div>
                    <div style={{ fontSize: '0.9rem', fontWeight: '700', color: n ? '#2B4C7E' : '#d1d5db' }}>{n || '-'}</div>
                  </button>); })}
            </div>
            <p style={{ color: '#6b7280', fontSize: '0.8rem', margin: '0.5rem 0 0' }}>Click a date to list that day's visitors below; click it again to clear. Counts follow the hub chosen above.</p>
          </div>);
      })()}
    </div>
    <details style={{ margin: '0 0 1rem', background: '#EFF6FF', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '0.6rem 1rem' }}>
      <summary style={{ cursor: 'pointer', color: '#2B4C7E', fontWeight: '600' }}>📱 Hub links and QR codes{hubOf ? ` for ${hubOf}` : ' for each hub'}</summary>
      <p style={{ color: '#6b7280', fontSize: '0.85rem', margin: '0.5rem 0' }}>One link and one QR code per hub. It opens the StartupTN home page, and the visitor, hall booking and co-working registration forms all have that hub already selected. Print the QR code for the reception desk.</p>
      {hubChoices.map(d => { const link = `${window.location.origin}/?hub=${encodeURIComponent(d)}`; return (
        <div key={d} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.4rem 0', borderTop: '1px solid #dbeafe' }}>
          <strong style={{ width: '7rem', color: '#2B4C7E' }}>{d}</strong>
          <code style={{ flex: 1, minWidth: '14rem', fontSize: '0.8rem', color: '#1f2937' }}>{link}</code>
          <button onClick={() => { try { navigator.clipboard.writeText(link); alert('Link copied'); } catch (e) { prompt('Copy this link:', link); } }} style={{ padding: '0.3rem 0.7rem', background: 'white', border: '1px solid #93c5fd', borderRadius: '6px', color: '#2B4C7E', cursor: 'pointer' }}>Copy link</button>
          <a href={`/qr/StartupTN-QR-${d}.png`} download style={{ padding: '0.3rem 0.7rem', background: 'white', border: '1px solid #93c5fd', borderRadius: '6px', color: '#2B4C7E', textDecoration: 'none' }}>Download QR</a>
        </div>); })}
    </details>
    {(visitorDateFrom || visitorDateTo || visitorSearch.trim()) ? (<>
    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>{hubOf ? `${hubOf} hub visitors` : (visitorHub ? `${visitorHub} hub visitors` : 'All Visitors')} ({getFilteredVisitors().length})</h3>
    {getFilteredVisitors().length > 0 ? (<>
      {visitorPager()}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #2B4C7E' }}>
              <th style={{ padding: '0.75rem' }}>
                <input type="checkbox" onChange={(e) => {
                  if (e.target.checked) setSelectedVisitors(getFilteredVisitors().map(v => v.firebaseId));
                  else setSelectedVisitors([]);
                }} checked={selectedVisitors.length === getFilteredVisitors().length && getFilteredVisitors().length > 0} />
              </th>
              {['ID', 'Hub', 'Name', 'Email', 'Phone', 'Company', 'Purpose', 'To Meet', 'Date/Time', 'Actions'].map(h => <th key={h} style={{ padding: '0.75rem', textAlign: 'left', color: '#2B4C7E', fontWeight: '600' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {[...getFilteredVisitors()].sort((a, b) => parseVisitorId(b.id) - parseVisitorId(a.id)).slice((Math.min(visitorPage, Math.max(Math.ceil(getFilteredVisitors().length / VISITORS_PER_PAGE), 1)) - 1) * VISITORS_PER_PAGE, Math.min(visitorPage, Math.max(Math.ceil(getFilteredVisitors().length / VISITORS_PER_PAGE), 1)) * VISITORS_PER_PAGE).map((v, i) => (
              <tr key={v.firebaseId || `${v.id}-${i}`} style={{ borderBottom: '1px solid #e5e7eb', background: selectedVisitors.includes(v.firebaseId) ? 'rgba(45,74,126,0.07)' : i % 2 === 0 ? '#f9fafb' : 'transparent' }}>
                <td style={{ padding: '0.75rem' }}>
                  <input type="checkbox" checked={selectedVisitors.includes(v.firebaseId)} onChange={(e) => {
                    if (e.target.checked) setSelectedVisitors([...selectedVisitors, v.firebaseId]);
                    else setSelectedVisitors(selectedVisitors.filter(id => id !== v.firebaseId));
                  }} />
                </td>
                <td style={{ padding: '0.75rem', color: '#6b7280', fontSize: '0.85rem', position: 'relative' }}
                    onMouseEnter={() => (v.accompanying?.length ? setAccHover(v.firebaseId) : null)}
                    onMouseLeave={() => setAccHover(null)}>
                  <span style={{ cursor: v.accompanying?.length ? 'help' : 'default', borderBottom: v.accompanying?.length ? '1px dotted #94a3b8' : 'none' }}>{v.id}</span>
                  {v.accompanying?.length > 0 && <span style={{ marginLeft: '0.35rem', background: '#EFF6FF', color: '#1d4ed8', borderRadius: '999px', padding: '0 0.4rem', fontSize: '0.7rem', fontWeight: 600 }}>+{v.accompanying.length}</span>}
                  {accHover === v.firebaseId && v.accompanying?.length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: '0.5rem', zIndex: 20, minWidth: '220px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', boxShadow: '0 6px 18px rgba(0,0,0,0.12)', padding: '0.6rem 0.75rem', textAlign: 'left' }}>
                      <div style={{ fontWeight: 600, color: '#2B4C7E', marginBottom: '0.35rem', fontSize: '0.8rem' }}>Accompanying ({v.accompanying.length})</div>
                      {v.accompanying.map((a, k) => (
                        <div key={k} style={{ fontSize: '0.8rem', color: '#1f2937', padding: '0.2rem 0', borderTop: k ? '1px solid #f1f5f9' : 'none' }}>
                          <div style={{ fontWeight: 500 }}>{a.name || '—'}</div>
                          <div style={{ color: '#6b7280' }}>{[a.phone ? `${a.countryCode || ''} ${a.phone}` : '', a.company].filter(Boolean).join(' · ') || 'No other details'}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </td>
                <td style={{ padding: '0.75rem', color: '#2B4C7E', fontWeight: '600' }}>{normDistrict(v.district) || 'Chennai'}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{v.prefix ? `${v.prefix}. ${v.name}` : v.name}</td>
                <td style={{ padding: '0.75rem', color: '#6b7280' }}>{v.email}</td>
                <td style={{ padding: '0.75rem', color: '#6b7280' }}>{v.fullPhone || v.phone}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{v.company}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{v.purpose}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{v.toMeet}</td>
                <td style={{ padding: '0.75rem', color: '#6b7280', fontSize: '0.85rem' }}>{v.time}</td>
                <td style={{ padding: '0.75rem' }}>
                  <button onClick={() => { setEditV(v); setVForm({ prefix: v.prefix || 'Mr', name: v.name, email: v.email, phone: v.phone, countryCode: v.countryCode || '+91', company: v.company, purpose: v.purpose, toMeet: v.toMeet, district: normDistrict(v.district) || 'Chennai', accompanying: v.accompanying || [] }); }} style={{ padding: '0.5rem', marginRight: '0.5rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Edit2 size={16} /></button>
                  {!hubOf && <button onClick={async () => { 
  if (confirm('Delete?')) {
    try {
      await deleteVisitor(v.firebaseId);
      setVisitors(visitors.filter(x => x.firebaseId !== v.firebaseId));
    } catch (error) {
      console.error('Error:', error);
      alert('Error deleting!');
    }
  }
}} style={{ padding: '0.5rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Trash2 size={16} /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visitorPager()}
    </>) : <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No visitors for this selection</p>}
    </>) : <div style={{ minHeight: '120px' }} />}
  </div>
)}

{tab === 'admin-e' && isAdmin && (
  <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
      <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Event Management</h2>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button onClick={() => exportToExcel(shownEvents.map(({ regs, ...e }) => ({ ...e, hub: evHubOf(e), registrations: regs?.length || 0 })), hubOf ? `StartupTN_Events_${hubOf}` : (evHub ? `StartupTN_Events_${evHub}` : 'StartupTN_Events'))} style={btn}><Download size={18} /> Export events</button>
        <button onClick={() => { const rows = shownEvents.flatMap(e => (e.regs || []).map(r => ({ Hub: evHubOf(e), 'Event ID': e.id, Event: e.eventName, 'Event date': e.date, ...r }))); exportToExcel(rows, hubOf ? `StartupTN_Registrations_${hubOf}` : (evHub ? `StartupTN_Registrations_${evHub}` : 'StartupTN_Registrations')); }} style={btn}><Download size={18} /> Export all registrations</button>
      </div>
    </div>
    {!hubOf && <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'center' }}>
      <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>Hub:</span>
      {['', ...DISTRICTS].map(d => <button key={d} onClick={() => setEvHub(d)} style={{ padding: '0.3rem 0.8rem', borderRadius: '999px', border: '1px solid #cbd5e1', background: evHub === d ? '#EFF6FF' : '#fff', color: '#2B4C7E', fontWeight: evHub === d ? '700' : '500', cursor: 'pointer', outline: evHub === d ? '2px solid #2B4C7E' : 'none' }}>{d || 'All hubs'} ({events.filter(e => !d || evHubOf(e) === d).length})</button>)}
    </div>}
    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>{editE ? 'Edit' : 'Create'} Event</h3>
    <form onSubmit={submitE} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
      <select value={hubOf || normDistrict(eForm.district) || 'Chennai'} onChange={(e) => setEForm({ ...eForm, district: e.target.value })} disabled={!!hubOf} style={inp} title="Hub">
        {hubChoices.map(d => <option key={d} value={d}>Hub: {d}</option>)}
      </select>
      <input type="text" placeholder="Event Name *" value={eForm.eventName} onChange={(e) => setEForm({ ...eForm, eventName: e.target.value })} required style={inp} />
      <input type="text" placeholder="Organizer *" value={eForm.organizer} onChange={(e) => setEForm({ ...eForm, organizer: e.target.value })} required style={inp} />
      <input type="text" placeholder="Partner" value={eForm.partner} onChange={(e) => setEForm({ ...eForm, partner: e.target.value })} style={inp} />
      <select value={eForm.type} onChange={(e) => setEForm({ ...eForm, type: e.target.value })} required style={inp}>
        <option value="">Event Type *</option>
        {['workshop', 'seminar', 'networking', 'conference', 'meetup'].map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
      </select>
      <DateInput  max="2100-12-31" value={eForm.date} min={getTodayDate()} onChange={(e) => setEForm({ ...eForm, date: e.target.value })} required style={inp} />
      <input type="time" placeholder="Start Time" value={eForm.start} onChange={(e) => setEForm({ ...eForm, start: e.target.value })} required style={inp} />
      <input type="time" placeholder="End Time" value={eForm.end} onChange={(e) => setEForm({ ...eForm, end: e.target.value })} required style={inp} />
      <input type="text" placeholder="Venue *" value={eForm.venue} onChange={(e) => setEForm({ ...eForm, venue: e.target.value })} required style={inp} />
      <input type="number" placeholder="Max Attendees" value={eForm.max} onChange={(e) => setEForm({ ...eForm, max: e.target.value })} style={inp} />
      <div style={{ gridColumn: '1 / -1' }}>
        <textarea placeholder="Description *" value={eForm.desc} onChange={(e) => setEForm({ ...eForm, desc: e.target.value })} required style={{ ...inp, minHeight: '100px' }} />
      </div>
      <button type="submit" style={{ ...btn, gridColumn: '1 / -1' }}>{editE ? 'Update' : 'Create'} Event</button>
      {editE && <button type="button" onClick={() => { setEditE(null); setEForm({ eventName: '', organizer: '', partner: '', type: '', date: '', start: '', end: '', venue: '', desc: '', max: '' }); }} style={{ ...btn, gridColumn: '1 / -1', background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>}
    </form>
    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>{hubOf ? `${hubOf} Events` : 'All Events'} ({shownEvents.length})</h3>
    {shownEvents.length > 0 ? shownEvents.map(e => (
      <div key={e.id} style={{ background: '#f3f4f6', padding: '1.5rem', borderRadius: '8px', marginBottom: '1rem', border: '2px solid #2B4C7E' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ color: '#2B4C7E', fontWeight: '600', margin: '0 0 0.5rem' }}>{e.eventName} <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>({e.id})</span> <span style={{ padding: '0.1rem 0.55rem', borderRadius: '10px', fontSize: '0.75rem', background: '#EEF2F7', color: '#2B4C7E' }}>{evHubOf(e)}</span></h3>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><Calendar size={16} style={{ verticalAlign: 'middle' }} /> {e.date} | {e.start} - {e.end}</p>
            <p style={{ color: '#6b7280', margin: '0.25rem 0' }}><MapPin size={16} style={{ verticalAlign: 'middle' }} /> {e.venue}</p>
            <p style={{ color: '#1f2937', margin: '0.5rem 0' }}>{e.desc}</p>
            <p style={{ color: '#2B4C7E', fontWeight: '600' }}>Registrations: {e.regs?.length || 0}{e.max && ` / ${e.max}`}</p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', height: 'fit-content' }}>
            <button onClick={() => { setEditE(e); setEForm({ eventName: e.eventName, organizer: e.organizer, partner: e.partner, type: e.type, date: e.date, start: e.start, end: e.end, venue: e.venue, desc: e.desc, max: e.max, district: normDistrict(e.district) || 'Chennai' }); }} style={{ padding: '0.5rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Edit2 size={18} /></button>
            <button onClick={async () => { 
  if (confirm('Delete?')) {
    try {
      await deleteEvent(e.firebaseId);
      setEvents(events.filter(x => x.firebaseId !== e.firebaseId));
    } catch (error) {
      console.error('Error:', error);
      alert('Error deleting!');
    }
  }
}} style={{ padding: '0.5rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Trash2 size={18} /></button>
            {e.regs?.length > 0 && <button onClick={() => exportToExcel(e.regs.map(r => ({ ...r, event: e.eventName })), `${e.eventName}_registrations`)} style={{ padding: '0.5rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Download size={18} /></button>}
          </div>
        </div>
        {e.regs?.length > 0 && (
          <div style={{ marginTop: '1rem', padding: '1rem', background: '#ffffff', borderRadius: '6px' }}>
            <h4 style={{ color: '#2B4C7E', fontWeight: '600', marginBottom: '0.5rem' }}>Registrations</h4>
            <table style={{ width: '100%', fontSize: '0.9rem' }}>
              <thead>
                <tr>
                  {['Name', 'Email', 'Phone', 'Company'].map(h => <th key={h} style={{ padding: '0.5rem', textAlign: 'left', color: '#2B4C7E', fontWeight: '600' }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {e.regs.map(r => (
                  <tr key={r.id}>
                    <td style={{ padding: '0.5rem', color: '#1f2937' }}>{r.name}</td>
                    <td style={{ padding: '0.5rem', color: '#6b7280' }}>{r.email}</td>
                    <td style={{ padding: '0.5rem', color: '#6b7280' }}>{r.fullPhone || r.phone}</td>
                    <td style={{ padding: '0.5rem', color: '#1f2937' }}>{r.company}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    )) : <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No events yet</p>}
  </div>
)}

{tab === 'admin-h' && isAdmin && (
  <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
      <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Hall Inventory</h2>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(() => { const missing = REGIONAL_HALLS.filter(r => (!hubOf || r.district === hubOf) && !halls.some(h => hallDistrict(h) === r.district && h.name === r.name)); return missing.length > 0 && (
          <button onClick={() => addRegionalHalls(missing)} style={{ ...btn, background: '#0f766e' }}>Add regional hub halls ({missing.length})</button>); })()}
        <button onClick={() => exportToExcel(halls, 'StartupTN_Halls')} style={btn}><Download size={18} /> Export Excel</button>
      </div>
    </div>
    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>{editH ? 'Edit' : 'Add'} Hall</h3>
    <form onSubmit={submitH} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
      <input type="text" placeholder="Hall Name *" value={hForm.name} onChange={(e) => setHForm({ ...hForm, name: e.target.value })} required style={inp} />
      <select value={hForm.district} onChange={(e) => setHForm({ ...hForm, district: e.target.value })} required style={inp}>
        {hubChoices.map(d => <option key={d} value={d}>{d}</option>)}
      </select>
      <select value={hForm.kind} onChange={(e) => setHForm({ ...hForm, kind: e.target.value })} style={inp}>
        <option value="">Type (optional)</option>
        {HALL_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
      </select>
      <input type="number" placeholder="Capacity (seats / pax)" value={hForm.capacity} onChange={(e) => setHForm({ ...hForm, capacity: e.target.value })} style={inp} />
      <select value={hForm.avail} onChange={(e) => setHForm({ ...hForm, avail: e.target.value })} required style={inp}>
        <option value="available">Available</option>
        <option value="unavailable">Unavailable</option>
      </select>
      <button type="submit" style={{ ...btn, gridColumn: '1 / -1' }}>{editH ? 'Update' : 'Add'} Hall</button>
      {editH && <button type="button" onClick={() => { setEditH(null); setHForm({ name: '', capacity: '', avail: 'available', district: hubOf || 'Chennai', kind: '' }); }} style={{ ...btn, gridColumn: '1 / -1', background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>}
    </form>
    <h3 style={{ color: '#2B4C7E', fontWeight: '600' }}>All Halls ({halls.length})</h3>
    {halls.length > 0 ? (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #2B4C7E' }}>
              {['ID', 'Hub', 'Name', 'Type', 'Capacity', 'Status', 'Actions'].map(h => <th key={h} style={{ padding: '0.75rem', textAlign: 'left', color: '#2B4C7E', fontWeight: '600' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {halls.map((h, i) => (
              <tr key={h.id} style={{ borderBottom: '1px solid #e5e7eb', background: i % 2 === 0 ? '#f9fafb' : 'transparent' }}>
                <td style={{ padding: '0.75rem', color: '#6b7280', fontSize: '0.85rem' }}>{h.id}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{hallDistrict(h)}</td>
                <td style={{ padding: '0.75rem', color: '#1f2937' }}>{h.name}</td>
                <td style={{ padding: '0.75rem', color: '#6b7280', fontSize: '0.85rem' }}>{h.kind || '—'}</td>
                <td style={{ padding: '0.75rem', color: '#6b7280' }}>{h.capacity || '—'}</td>
                <td style={{ padding: '0.75rem' }}>
                  <span style={{ padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.85rem', background: h.avail === 'available' ? 'rgba(45, 74, 124, 0.1)' : 'rgba(220, 38, 38, 0.1)', color: h.avail === 'available' ? '#2B4C7E' : '#dc2626' }}>
                    {h.avail}
                  </span>
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <button onClick={() => { setEditH(h); setHForm({ name: h.name, capacity: h.capacity, avail: h.avail, district: hallDistrict(h), kind: h.kind || '' }); }} style={{ padding: '0.5rem', marginRight: '0.5rem', background: 'rgba(45, 74, 124, 0.1)', color: '#2B4C7E', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Edit2 size={16} /></button>
                  <button onClick={async () => { 
  if (confirm('Delete?')) {
    try {
      await deleteHall(h.firebaseId);
      setHalls(halls.filter(x => x.firebaseId !== h.firebaseId));
    } catch (error) {
      console.error('Error:', error);
      alert('Error deleting!');
    }
  }
}} style={{ padding: '0.5rem', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: 'none', borderRadius: '4px', cursor: 'pointer' }}><Trash2 size={16} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No halls yet</p>}
  </div>
)}

{tab === 'admin-b' && isAdmin && (
  <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
  <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Hall Bookings</h2>
  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
    <div style={{ position: 'relative', minWidth: '250px' }}>
      <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#6b7280' }} />
      <input 
        type="text"
        placeholder="Search by ID, Name, Date, Hall..."
        value={bookingSearch}
        onChange={(e) => setBookingSearch(e.target.value)}
        style={{ ...inp, paddingLeft: '2.5rem', minWidth: '300px' }}
      />
    </div>
    <select value={bookingStatusFilter} onChange={(e) => setBookingStatusFilter(e.target.value)} style={inp}>
      <option value="all">All Status</option>
      <option value="pending">Pending</option>
      <option value="approved">Approved</option>
      <option value="rejected">Rejected</option>
      {!hubOf && todayIso() >= INVOICE_START && <option value="invoice">Generate invoice</option>}
    </select>
    <button onClick={() => exportToExcel(getFilteredBookings(), bookingHub ? `StartupTN_Bookings_${bookingHub}` : 'StartupTN_Bookings')} style={btn}><Download size={18} /> Export Excel</button>
  </div>
</div>
    {!hubOf && (() => {
      const hubsIn = [...new Set(bookings.map(bookingHubOf))].sort();
      if (hubsIn.length < 2) return null;
      return (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'center' }}>
          <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>Hub:</span>
          {[{ k: '', l: 'All hubs', n: bookings.length }, ...hubsIn.map(d => ({ k: d, l: d, n: bookings.filter(b => bookingHubOf(b) === d).length }))].map(f => (
            <button key={f.k} onClick={() => setBookingHub(bookingHub === f.k ? '' : f.k)}
              style={{ padding: '0.3rem 0.8rem', borderRadius: '999px', border: '1px solid #cbd5e1', background: bookingHub === f.k ? '#EFF6FF' : '#fff', color: '#2B4C7E', fontWeight: bookingHub === f.k ? '700' : '500', cursor: 'pointer', outline: bookingHub === f.k ? '2px solid #2B4C7E' : 'none' }}>
              {f.l} ({f.n})
            </button>
          ))}
        </div>
      );
    })()}
    <div style={{ display: 'flex', gap: '1rem', marginBottom: '2rem' }}>
      {[
        { l: 'Pending', v: bookings.filter(b => (!bookingHub || bookingHubOf(b) === bookingHub) && b.status === 'pending').length, c: '#F5A623' },
        { l: 'Approved', v: bookings.filter(b => (!bookingHub || bookingHubOf(b) === bookingHub) && b.status === 'approved').length, c: '#059669' },
        { l: 'Rejected', v: bookings.filter(b => (!bookingHub || bookingHubOf(b) === bookingHub) && b.status === 'rejected').length, c: '#dc2626' }
      ].map(x => (
        <div key={x.l} style={{ padding: '1rem', background: '#f3f4f6', borderRadius: '8px', flex: 1, textAlign: 'center' }}>
          <p style={{ color: x.c, fontSize: '1.5rem', margin: 0, fontWeight: '700' }}>{x.v}</p>
          <p style={{ color: '#6b7280', margin: '0.25rem 0 0', fontSize: '0.9rem' }}>{x.l}</p>
        </div>
      ))}
    </div>
    {bookings.length > 0 ? (() => {
      const rows = [...getFilteredBookings()].sort((a, b) => parseBookingId(b.id) - parseBookingId(a.id));
      if (rows.length === 0) return <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No bookings match.</p>;
      // One group per hall
      const groups = {};
      rows.forEach(b => { (groups[(b.hallName || 'Unknown hall').trim().toLowerCase()] ||= []).push(b); });
      const list = Object.entries(groups).map(([key, items]) => {
        const n = (st) => items.filter(x => x.status === st).length;
        return { key, name: (items[0].hallName || 'Unknown hall').trim(), items, pending: n('pending'), approved: n('approved'), rejected: n('rejected'), invoice: items.filter(x => needsInvoice('hall', x)).length };
      }).sort((a, b) => (b.pending > 0) - (a.pending > 0) || a.name.localeCompare(b.name));
      const monthOf = (b) => (b.date && /^\d{4}-\d{2}/.test(b.date)) ? b.date.slice(0, 7) : monthKeyOf(null, b.id);
      return <>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem' }}>
          <button onClick={() => setHallOpen(Object.fromEntries(list.map(g => [g.key, true])))} style={{ background: 'none', border: 'none', color: '#2B4C7E', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>Expand all</button>
          <span style={{ color: '#9ca3af' }}> | </span>
          <button onClick={() => setHallOpen({})} style={{ background: 'none', border: 'none', color: '#2B4C7E', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>Collapse all</button>
        </p>
        {list.map(g => {
          const isOpen = !!hallOpen[g.key];
          const accent = g.pending > 0 ? '#F5A623' : '#2B4C7E';
          const months = {};
          g.items.forEach(b => { (months[monthOf(b)] ||= []).push(b); });
          const upcoming = g.items.filter(x => { const d = hallDateInfo(x); return d && d.confirmed && d.kind !== 'past'; });
          const nextDate = upcoming.map(x => x.date).sort()[0];
          const chip = (n, label, c) => n > 0 && <span style={{ padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.8rem', fontWeight: '700', background: '#ffffff', color: c, border: `2px solid ${c}` }}>{n} {label}</span>;
          return (
            <div key={g.key} style={{ marginBottom: '1rem', border: `2px solid ${accent}`, borderLeft: `10px solid ${accent}`, borderRadius: '10px', overflow: 'hidden' }}>
              <div onClick={() => setHallOpen({ ...hallOpen, [g.key]: !isOpen })}
                style={{ background: g.pending > 0 ? '#FEF3C7' : '#EFF6FF', borderBottom: isOpen ? `2px solid ${accent}` : 'none', padding: '1rem 1.5rem', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '1.1rem', fontWeight: '700', color: accent }}>{g.name}</span>
                  <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>{g.items.length} booking(s)</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {upcoming.length > 0 && <span style={{ padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.8rem', fontWeight: '600', background: '#DBEAFE', color: '#1e40af' }}>📌 {upcoming.length} upcoming · next {formatDate(nextDate)}</span>}
                  {chip(g.invoice, '🧾 generate invoice', '#0369a1')}
                  {chip(g.pending, 'pending', '#b45309')}
                  {chip(g.approved, 'approved', '#059669')}
                  {chip(g.rejected, 'rejected', '#dc2626')}
                  <span style={{ color: accent, fontSize: '1.2rem', fontWeight: '700', marginLeft: '0.5rem' }}>{isOpen ? '▲' : '▼'}</span>
                </div>
              </div>
              {isOpen && (
                <div style={{ padding: '1rem 1.5rem' }}>
                  {Object.keys(months).sort().reverse().map(mk => (
                    <div key={mk} style={{ marginBottom: '1rem' }}>
                      <h4 style={{ color: '#2B4C7E', fontWeight: '700', margin: '0 0 0.75rem', paddingBottom: '0.35rem', borderBottom: '2px solid #F5A623' }}>📅 {monthLabel(mk)} <span style={{ color: '#6b7280', fontWeight: '400', fontSize: '0.85rem' }}>({months[mk].length})</span></h4>
                      {months[mk].map(b => renderHallCard(b))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </>;
    })() : <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No bookings yet</p>}
  </div>
)}

{tab === 'admin-c' && isAdmin && (
  <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
  <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Coworking Requests</h2>
  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
    <div style={{ position: 'relative', minWidth: '250px' }}>
      <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#6b7280' }} />
      <input 
        type="text"
        placeholder="Search by ID, Name, Company, Date..."
        value={coworkingSearch}
        onChange={(e) => setCoworkingSearch(e.target.value)}
        style={{ ...inp, paddingLeft: '2.5rem', minWidth: '300px' }}
      />
    </div>
    <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)} style={inp}>
      <option value="">All districts</option>
      {DISTRICTS.map(d => <option key={d} value={d}>{d}</option>)}
    </select>
    <select value={coworkingStatusFilter} onChange={(e) => setCoworkingStatusFilter(e.target.value)} style={inp}>
      <option value="all">All Status</option>
      <option value="pending">Awaiting approval / payment</option>
      <option value="approved">Active</option>
      <option value="exited">Exited</option>
      <option value="rejected">Rejected</option>
    </select>
    <button onClick={() => exportToExcel(getFilteredCoworking(), 'StartupTN_Coworking')} style={btn}><Download size={18} /> Export Excel</button>
  </div>
</div>
    {renderSeatMap()}
    {dueReminders.length > 0 && (
      <div style={{ background: '#FFFBEB', border: '2px solid #F5A623', borderRadius: '10px', padding: '1rem 1.5rem', marginBottom: '1.5rem' }}>
        <h3 style={{ color: '#b7791f', margin: '0 0 0.75rem', fontWeight: '700' }}>⏰ Renewal reminders due ({dueReminders.length})</h3>
        {dueReminders.map(c => {
          const left = daysUntil(paidThrough(c));
          return (
            <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', padding: '0.5rem 0', borderTop: '1px solid #fde68a' }}>
              <span style={{ color: '#1f2937' }}><strong>{c.company}</strong> ({c.id}) — {isInstalment(c) ? 'paid up to' : 'ends'} {formatDate(paidThrough(c))} <span style={{ color: left < 0 ? '#dc2626' : '#b7791f', fontWeight: '600' }}>{left < 0 ? `(ended ${-left}d ago)` : left === 0 ? '(today)' : `(${left}d left)`}</span></span>
              <button onClick={() => sendRenewalReminder(c)} style={{ ...btn, padding: '0.4rem 1rem', background: '#F5A623' }}>Send reminder</button>
            </div>
          );
        })}
      </div>
    )}
    <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
      {[
        { k: 'new', l: 'New', v: coworking.filter(c => cowFlags(c).isNew).length, c: '#dc2626', bg: '#FEE2E2' },
        { k: 'approval', l: 'Awaiting Approval', v: coworking.filter(c => cowFlags(c).approval).length, c: '#0f766e', bg: '#CCFBF1' },
        { k: 'verify', l: 'Payment to Verify', v: coworking.filter(c => cowFlags(c).verify).length, c: '#1d4ed8', bg: '#DBEAFE' },
        { k: 'awaiting', l: 'Awaiting Payment', v: coworking.filter(c => cowFlags(c).awaiting).length, c: '#b45309', bg: '#FEF3C7' },
        { k: 'renewal', l: 'Renewals', v: coworking.filter(c => cowFlags(c).renewal).length, c: '#7c3aed', bg: '#EDE9FE' },
        ...(hubOf || todayIso() < INVOICE_START ? [] : [{ k: 'invoice', l: 'Generate invoice', v: coworking.filter(c => cowFlags(c).invoice).length, c: '#0369a1', bg: '#E0F2FE' }]),
        { k: 'active', l: 'Active', v: coworking.filter(c => c.status === 'approved').length, c: '#059669', bg: '#D1FAE5' },
        { k: 'exited', l: 'Exited', v: coworking.filter(c => c.status === 'exited').length, c: '#6b7280', bg: '#E5E7EB' },
        { k: 'rejected', l: 'Rejected', v: coworking.filter(c => c.status === 'rejected').length, c: '#991b1b', bg: '#FEE2E2' }
      ].map(x => (
        <div key={x.k} onClick={() => setQuickFilter(quickFilter === x.k ? '' : x.k)} title="Click to filter"
          style={{ padding: '0.75rem', background: x.bg, borderRadius: '8px', flex: '1 1 120px', textAlign: 'center', cursor: 'pointer', borderTop: `4px solid ${x.c}`, outline: quickFilter === x.k ? `3px solid ${x.c}` : 'none' }}>
          <p style={{ color: x.c, fontSize: '1.5rem', margin: 0, fontWeight: '700' }}>{x.v}</p>
          <p style={{ color: '#374151', margin: '0.25rem 0 0', fontSize: '0.85rem', fontWeight: quickFilter === x.k ? '700' : '500' }}>{x.l}</p>
        </div>
      ))}
    </div>
    {quickFilter && <p style={{ margin: '0 0 1rem', color: '#2B4C7E', fontSize: '0.9rem' }}>Showing filtered list. <button onClick={() => setQuickFilter('')} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>Clear filter</button></p>}
    {!quickFilter && <p style={{ margin: '0 0 1rem', color: '#6b7280', fontSize: '0.8rem' }}>Click a box above to list only those registrations. Companies needing attention are listed first.</p>}
    {(() => {
      const rows = [...getFilteredCoworking()].sort((a, b) => parseBookingId(b.id) - parseBookingId(a.id));
      if (rows.length === 0) return <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No requests yet</p>;
      // Same company registering more than once -> one group
      const groups = {};
      rows.forEach(c => { (groups[companyKey(c.company)] ||= []).push(c); });
      const PRI = [
        { k: 'isNew', label: '🆕', text: 'new', c: '#dc2626', bg: '#FEE2E2' },
        { k: 'approval', label: '📝', text: 'awaiting approval', c: '#0f766e', bg: '#CCFBF1' },
        { k: 'verify', label: '🔍', text: 'payment to verify', c: '#1d4ed8', bg: '#DBEAFE' },
        { k: 'awaiting', label: '⏳', text: 'awaiting payment', c: '#b45309', bg: '#FEF3C7' },
        { k: 'renewal', label: '🔁', text: 'renewal', c: '#7c3aed', bg: '#EDE9FE' },
        { k: 'invoice', label: '🧾', text: 'generate invoice', c: '#0369a1', bg: '#E0F2FE' }
      ];
      const list = Object.entries(groups).map(([key, items]) => {
        const counts = PRI.map(p => ({ ...p, n: items.filter(c => cowFlags(c)[p.k]).length })).filter(p => p.n > 0);
        // newest registration among the records that need attention (so the latest request is listed first)
        const attn = counts.length ? items.filter(c => cowFlags(c)[counts[0].k]) : [];
        const newest = attn.map(regKey).sort().pop() || '';
        return { key, name: (items[0].company || '').trim().replace(/\s+/g, ' '), items, counts, top: counts[0] || null, newest,
          rank: counts.length ? PRI.findIndex(p => p.k === counts[0].k) : 99 };
      }).sort((a, b) => a.rank - b.rank || (b.newest > a.newest ? 1 : b.newest < a.newest ? -1 : 0) || a.name.localeCompare(b.name));
      return <>
      <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem' }}>
        <button onClick={() => setGroupOpen(Object.fromEntries(list.map(g => [g.key, true])))} style={{ background: 'none', border: 'none', color: '#2B4C7E', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>Expand all</button>
        <span style={{ color: '#9ca3af' }}> | </span>
        <button onClick={() => setGroupOpen({})} style={{ background: 'none', border: 'none', color: '#2B4C7E', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>Collapse all</button>
      </p>
      {list.map(g => {
        const isOpen = !!groupOpen[g.key]; // everything starts collapsed
        const live = g.items.filter(c => c.status !== 'rejected' && c.status !== 'exited');
        const seats = live.reduce((s, c) => s + parseInt(c.seats || 0), 0);
        const active = g.items.filter(c => c.status === 'approved').length;
        const months = {};
        [...g.items].sort((a, b) => (regKey(b) > regKey(a) ? 1 : regKey(b) < regKey(a) ? -1 : 0)).forEach(c => { (months[monthKeyOf(c.startDate, c.id)] ||= []).push(c); });
        const accent = g.top ? g.top.c : '#2B4C7E';
        return (
          <div key={g.key} style={{ marginBottom: '1rem', border: `2px solid ${accent}`, borderLeft: `10px solid ${accent}`, borderRadius: '10px', overflow: 'hidden' }}>
            <div onClick={() => setGroupOpen({ ...groupOpen, [g.key]: !isOpen })}
              style={{ background: g.top ? g.top.bg : '#EFF6FF', borderBottom: isOpen ? `2px solid ${accent}` : 'none', padding: '1rem 1.5rem', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.1rem', fontWeight: '700', color: accent }}>{g.name}</span>
                <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>{g.items.length} registration(s) | {active} active | {seats} seats</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                {g.counts.map(x => <span key={x.k} style={{ padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.8rem', fontWeight: '700', background: '#ffffff', color: x.c, border: `2px solid ${x.c}` }}>{x.label} {x.n} {x.text}</span>)}
                <span style={{ color: accent, fontSize: '1.2rem', fontWeight: '700', marginLeft: '0.5rem' }}>{isOpen ? '▲' : '▼'}</span>
              </div>
            </div>
            {isOpen && (
              <div style={{ padding: '1rem 1.5rem' }}>
                {Object.keys(months).sort().reverse().map(mk => (
                  <div key={mk} style={{ marginBottom: '1rem' }}>
                    <h4 style={{ color: '#2B4C7E', fontWeight: '700', margin: '0 0 0.75rem', paddingBottom: '0.35rem', borderBottom: '2px solid #F5A623' }}>📅 {monthLabel(mk)} <span style={{ color: '#6b7280', fontWeight: '400', fontSize: '0.85rem' }}>({months[mk].length})</span></h4>
                    {months[mk].map(c => renderCoworkCard(c))}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      </>;
    })()}
  </div>
)}

{tab === 'edit-b' && isAdmin && editB && (
  <div style={card}>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Edit Booking — {editB.id}</h2>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Organizer Name</label>
        <input type="text" value={editB.organizerName} onChange={e => setEditB({...editB, organizerName: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Organization</label>
        <input type="text" value={editB.organization} onChange={e => setEditB({...editB, organization: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email</label>
        <input type="email" value={editB.email} onChange={e => setEditB({...editB, email: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone</label>
        <input type="tel" value={editB.fullPhone || editB.phone} onChange={e => setEditB({...editB, fullPhone: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Date</label>
        <DateInput  max="2100-12-31" value={editB.date} onChange={e => setEditB({...editB, date: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Start Time</label>
        <input type="time" value={editB.start} onChange={e => setEditB({...editB, start: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>End Time</label>
        <input type="time" value={editB.end} onChange={e => setEditB({...editB, end: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Attendees</label>
        <input type="number" value={editB.attendees} onChange={e => setEditB({...editB, attendees: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Purpose</label>
        <input type="text" value={editB.purpose} onChange={e => setEditB({...editB, purpose: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Status</label>
        <select value={editB.status} onChange={e => setEditB({...editB, status: e.target.value})} style={inp}>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select></div>
      <div style={{ gridColumn: '1 / -1' }}><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Address</label>
        <textarea value={editB.address || ''} onChange={e => setEditB({...editB, address: e.target.value})} style={{ ...inp, minHeight: '70px' }} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>GSTIN</label>
        <input type="text" value={editB.gstin || ''} onChange={e => setEditB({...editB, gstin: e.target.value.toUpperCase()})} maxLength="15" style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Smart Card Number</label>
        <input type="text" value={editB.smartCard || ''} onChange={e => setEditB({...editB, smartCard: e.target.value})} style={inp} /></div>
      <div style={{ gridColumn: '1 / -1' }}><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Special Requirements</label>
        <textarea value={editB.req || ''} onChange={e => setEditB({...editB, req: e.target.value})} style={{ ...inp, minHeight: '80px' }} /></div>
    </div>
    <div style={{ display: 'flex', gap: '1rem' }}>
      <button onClick={async () => { const bad = (d) => d && !/^(20\d\d|2100)-\d\d-\d\d$/.test(d); if (bad(editB.date)) { alert('Please enter the date with a 4-digit year, e.g. 2026.'); return; } try { await updateBookingFirebase(editB.firebaseId, editB); setBookings(bookings.map(x => x.firebaseId === editB.firebaseId ? editB : x)); setEditB(null); setTab('admin-b'); alert('Booking updated!'); } catch(e) { alert('Error updating booking!'); } }} style={{ ...btn, flex: 1 }}>Save Changes</button>
      <button onClick={() => { setEditB(null); setTab('admin-b'); }} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
    </div>
  </div>
)}

{tab === 'edit-c' && isAdmin && editC && (
  <div style={card}>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '1.5rem' }}>Edit Coworking Request — {editC.id}</h2>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Name</label>
        <input type="text" value={editC.name} onChange={e => setEditC({...editC, name: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Company</label>
        <input type="text" value={editC.company} onChange={e => setEditC({...editC, company: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email</label>
        <input type="email" value={editC.email} onChange={e => setEditC({...editC, email: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone</label>
        <input type="tel" value={editC.fullPhone || editC.phone} onChange={e => setEditC({...editC, fullPhone: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Seats</label>
        <input type="number" value={editC.seats} onChange={e => setEditC({...editC, seats: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>District</label>
        <select value={districtOf(editC)} onChange={e => setEditC({...editC, district: e.target.value, seatNos: e.target.value === districtOf(editC) ? seatsOf(editC) : []})} style={inp}>
          {hubChoices.map(d => <option key={d} value={d}>{d}</option>)}
        </select></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Seat numbers</label>
        <div style={{ ...inp, background: '#f9fafb', color: '#6b7280' }}>{seatsOf(editC).join(', ') || 'Not allocated'}</div>
        <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#6b7280' }}>Use "Allocate / Change seats" on the request card to change seats. Changing the district clears the seats.</p></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Start Date</label>
        <DateInput  max="2100-12-31" value={editC.startDate} onChange={e => setEditC({...editC, startDate: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>End Date</label>
        <DateInput  max="2100-12-31" value={editC.endDate || ''} min={editC.startDate} onChange={e => setEditC({...editC, endDate: e.target.value})} style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Status</label>
        <select value={editC.status} onChange={e => setEditC({...editC, status: e.target.value})} style={inp}>
          <option value="pending">Awaiting approval / payment</option>
          <option value="approved">Active</option>
          <option value="exited">Exited</option>
          <option value="rejected">Rejected</option>
        </select></div>
      <div style={{ gridColumn: '1 / -1' }}><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Address</label>
        <textarea value={editC.address || ''} onChange={e => setEditC({...editC, address: e.target.value})} style={{ ...inp, minHeight: '70px' }} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>GSTIN</label>
        <input type="text" value={editC.gstin || ''} onChange={e => setEditC({...editC, gstin: e.target.value.toUpperCase()})} maxLength="15" style={inp} /></div>
      <div><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Smart Card Number</label>
        <input type="text" value={editC.smartCard || ''} onChange={e => setEditC({...editC, smartCard: e.target.value})} style={inp} /></div>
      <div style={{ gridColumn: '1 / -1' }}><label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Purpose</label>
        <textarea value={editC.purpose} onChange={e => setEditC({...editC, purpose: e.target.value})} style={{ ...inp, minHeight: '80px' }} /></div>
      <details style={{ gridColumn: '1 / -1', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '0.75rem 1rem', background: '#fafafa' }}>
        <summary style={{ cursor: 'pointer', color: '#2B4C7E', fontWeight: '600' }}>Payment, cycle & renewal history (advanced - use to correct mistakes)</summary>
        {(() => {
          const lab = { display: 'block', marginBottom: '0.25rem', color: '#6b7280', fontSize: '0.85rem' };
          const sm = { ...inp, padding: '0.5rem' };
          const pay = editC.payment || {};
          const setPay = (k, v) => setEditC({ ...editC, payment: { ...pay, [k]: v } });
          const r = editC.renewal;
          const setRen = (k, v) => setEditC({ ...editC, renewal: { ...r, [k]: v } });
          const setRenPay = (k, v) => setEditC({ ...editC, renewal: { ...r, payment: { ...(r.payment || {}), [k]: v } } });
          const dep = editC.deposit || {};
          const depPay = dep.payment || {};
          const setDep = (k, v) => setEditC({ ...editC, deposit: { ...dep, [k]: v } });
          const setDepPay = (k, v) => setEditC({ ...editC, deposit: { ...dep, payment: { ...depPay, [k]: v } } });
          const hist = editC.history || [];
          const setHist = (i, k, v) => setEditC({ ...editC, history: hist.map((h, j) => j === i ? { ...h, [k]: v } : h) });
          const setHistPay = (i, k, v) => setEditC({ ...editC, history: hist.map((h, j) => j === i ? { ...h, payment: { ...(h.payment || {}), [k]: v } } : h) });
          const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem', marginTop: '0.5rem' };
          const hd = { margin: '1rem 0 0', color: '#2B4C7E', fontSize: '0.95rem' };
          return <div>
            <p style={{ margin: '0.75rem 0 0', color: '#6b7280', fontSize: '0.85rem' }}>Changes here are saved with "Save Changes". No email is sent.</p>
            <h4 style={hd}>Current cycle</h4>
            <div style={grid}>
              <div><label style={lab}>Cycle no.</label><input type="number" min="1" value={editC.cycle || 1} onChange={e => setEditC({ ...editC, cycle: e.target.value })} style={sm} /></div>
              <div><label style={lab}>Payment status</label>
                <select value={editC.paymentStatus || ''} onChange={e => setEditC({ ...editC, paymentStatus: e.target.value })} style={sm}>
                  <option value="">(not set)</option><option value="unpaid">Unpaid</option><option value="submitted">Submitted - awaiting verification</option><option value="paid">Paid / verified</option>
                </select></div>
              <div><label style={lab}>Amount (₹)</label><input type="number" value={pay.amount ?? ''} onChange={e => setPay('amount', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Mode</label><input type="text" value={pay.mode || ''} onChange={e => setPay('mode', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Reference no(s). (comma-separated if paid in parts)</label><input type="text" value={pay.reference || ''} onChange={e => setPay('reference', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Date of payment</label><DateInput max="2100-12-31" value={pay.paidOn || ''} onChange={e => setPay('paidOn', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Smart Card discount (₹, before GST)</label><input type="number" min="0" value={pay.discount ?? ''} onChange={e => setPay('discount', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Verified on</label><input type="text" value={pay.verifiedOn || ''} onChange={e => setPay('verifiedOn', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Payment covers from</label><DateInput  max="2100-12-31" value={pay.periodFrom || ''} onChange={e => setPay('periodFrom', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Payment covers to</label><DateInput  max="2100-12-31" value={pay.periodTo || ''} onChange={e => setPay('periodTo', e.target.value)} style={sm} /></div>
            </div>
            <h4 style={hd}>Security deposit (refundable, no GST)</h4>
            <p style={{ margin: '0.25rem 0 0', color: '#6b7280', fontSize: '0.8rem' }}>Use this for a deposit paid in parts or adjusted from an earlier payment. Put every receipt in Reference(s) and explain the split in Note.</p>
            <div style={grid}>
              <div><label style={lab}>Status</label>
                <select value={dep.status || 'none'} onChange={e => setDep('status', e.target.value)} style={sm}>
                  <option value="none">None</option><option value="submitted">Submitted - awaiting verification</option><option value="verified">Received / verified</option>
                </select></div>
              <div><label style={lab}>Total deposit received (₹)</label><input type="number" value={dep.amount ?? ''} onChange={e => setDep('amount', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Received on</label><DateInput  max="2100-12-31" value={(dep.verifiedOn || '').slice(0, 10)} onChange={e => setDep('verifiedOn', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Mode</label><input type="text" value={depPay.mode || ''} onChange={e => setDepPay('mode', e.target.value)} style={sm} /></div>
              <div><label style={lab}>Reference no(s). (comma-separated)</label><input type="text" value={depPay.reference || ''} onChange={e => setDepPay('reference', e.target.value)} style={sm} /></div>
              <div style={{ gridColumn: '1 / -1' }}><label style={lab}>Note</label><input type="text" value={depPay.note || ''} onChange={e => setDepPay('note', e.target.value)} placeholder="e.g. Rs. 5,900 adjusted from the first payment + Rs. 4,100 paid on 10 Dec 2026" style={sm} /></div>
            </div>
            {r && <>
              <h4 style={hd}>Pending renewal</h4>
              <div style={grid}>
                <div><label style={lab}>New start</label><DateInput  max="2100-12-31" value={r.startDate || ''} onChange={e => setRen('startDate', e.target.value)} style={sm} /></div>
                <div><label style={lab}>New end</label><DateInput  max="2100-12-31" value={r.endDate || ''} onChange={e => setRen('endDate', e.target.value)} style={sm} /></div>
                <div><label style={lab}>Seats</label><input type="number" value={r.newSeats ?? ''} onChange={e => setRen('newSeats', e.target.value)} style={sm} /></div>
                <div><label style={lab}>Renewal payment status</label>
                  <select value={r.paymentStatus || 'unpaid'} onChange={e => setRen('paymentStatus', e.target.value)} style={sm}>
                    <option value="unpaid">Unpaid</option><option value="submitted">Submitted</option>
                  </select></div>
                <div><label style={lab}>Amount (₹)</label><input type="number" value={r.payment?.amount ?? ''} onChange={e => setRenPay('amount', e.target.value)} style={sm} /></div>
                <div><label style={lab}>Mode</label><input type="text" value={r.payment?.mode || ''} onChange={e => setRenPay('mode', e.target.value)} placeholder="NEFT / UPI / Cash" style={sm} /></div>
                <div><label style={lab}>Reference no(s). (comma-separated if paid in parts)</label><input type="text" value={r.payment?.reference || ''} onChange={e => setRenPay('reference', e.target.value)} style={sm} /></div>
                <div><label style={lab}>Smart Card discount (₹, before GST)</label><input type="number" min="0" value={r.payment?.discount ?? ''} onChange={e => setRenPay('discount', e.target.value)} style={sm} /></div>
              </div>
              <button onClick={() => { if (confirm('Remove the pending renewal request from this record?')) setEditC({ ...editC, renewal: null }); }} style={{ marginTop: '0.75rem', padding: '0.5rem 0.9rem', background: 'rgba(220,38,38,0.08)', color: '#dc2626', border: '1px solid #dc2626', borderRadius: '6px', cursor: 'pointer' }}>Remove pending renewal</button>
            </>}
            {hist.length > 0 && <>
              <h4 style={hd}>Earlier cycles</h4>
              {hist.map((h, i) => (
                <div key={i} style={{ borderTop: '1px dashed #d1d5db', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
                  <div style={grid}>
                    <div><label style={lab}>Cycle</label><input type="number" value={h.cycle ?? ''} onChange={e => setHist(i, 'cycle', e.target.value)} style={sm} /></div>
                    <div><label style={lab}>Start</label><DateInput  max="2100-12-31" value={h.startDate || ''} onChange={e => setHist(i, 'startDate', e.target.value)} style={sm} /></div>
                    <div><label style={lab}>End</label><DateInput  max="2100-12-31" value={h.endDate || ''} onChange={e => setHist(i, 'endDate', e.target.value)} style={sm} /></div>
                    <div><label style={lab}>Seats</label><input type="number" value={h.seats ?? ''} onChange={e => setHist(i, 'seats', e.target.value)} style={sm} /></div>
                    <div><label style={lab}>Amount (₹)</label><input type="number" value={h.payment?.amount ?? ''} onChange={e => setHistPay(i, 'amount', e.target.value)} style={sm} /></div>
                    <div><label style={lab}>Reference no(s). (comma-separated if paid in parts)</label><input type="text" value={h.payment?.reference || ''} onChange={e => setHistPay(i, 'reference', e.target.value)} style={sm} /></div>
                  </div>
                  <button onClick={() => { if (confirm('Delete this earlier cycle entry?')) setEditC({ ...editC, history: hist.filter((_, j) => j !== i) }); }} style={{ marginTop: '0.5rem', padding: '0.35rem 0.8rem', background: 'transparent', color: '#6b7280', border: '1px solid #d1d5db', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem' }}>Delete this entry</button>
                </div>
              ))}
            </>}
          </div>;
        })()}
      </details>
    </div>
    <div style={{ display: 'flex', gap: '1rem' }}>
      <button onClick={async () => { const bad = (d) => d && !/^(20\d\d|2100)-\d\d-\d\d$/.test(d); if (bad(editC.startDate) || bad(editC.endDate)) { alert('Please enter the dates with a 4-digit year, e.g. 2026.'); return; } if (editC.endDate && editC.startDate && editC.endDate < editC.startDate) { alert('End date cannot be before the start date.'); return; } try { const num = (v) => (v === '' || v === undefined || v === null || isNaN(parseFloat(v))) ? null : parseFloat(v); const cleanPay = (p) => { if (!p) return null; const o = { ...p, amount: num(p.amount) }; Object.keys(o).forEach(k => { if (o[k] === undefined || o[k] === '') delete o[k]; }); return Object.keys(o).length && (o.amount !== null || o.reference) ? o : null; }; editC.cycle = Math.max(1, parseInt(editC.cycle, 10) || 1); if (editC.payment !== undefined) editC.payment = cleanPay(editC.payment); if (editC.deposit !== undefined) { const d = editC.deposit || {}; const amt = num(d.amount); if (!d.status || d.status === 'none' || amt === null) { editC.deposit = null; } else { const dp = { ...(d.payment || {}) }; Object.keys(dp).forEach(k => { if (dp[k] === '' || dp[k] === undefined) delete dp[k]; }); if (d.verifiedOn && !dp.submittedOn) dp.submittedOn = d.verifiedOn; editC.deposit = { ...d, amount: amt, payment: dp }; if (!editC.deposit.verifiedOn) delete editC.deposit.verifiedOn; } } if (editC.renewal) { if (bad(editC.renewal.startDate) || bad(editC.renewal.endDate)) { alert('Please check the renewal dates (4-digit year).'); return; } editC.renewal = { ...editC.renewal, payment: cleanPay(editC.renewal.payment) }; } editC.history = (editC.history || []).map(h => ({ ...h, cycle: parseInt(h.cycle, 10) || 0, payment: cleanPay(h.payment) })); if (!editC.paymentStatus) delete editC.paymentStatus; const orig = coworking.find(x => x.firebaseId === editC.firebaseId); if (orig && String(orig.smartCard || '').trim() !== String(editC.smartCard || '').trim()) editC.smartCardCheck = null; await updateCoworkingFirebase(editC.firebaseId, editC); setCoworking(coworking.map(x => x.firebaseId === editC.firebaseId ? editC : x)); setEditC(null); setTab('admin-c'); alert('Coworking request updated!'); } catch(e) { alert('Error updating!'); } }} style={{ ...btn, flex: 1 }}>Save Changes</button>
      <button onClick={() => { setEditC(null); setTab('admin-c'); }} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
    </div>
  </div>
)}

      
{tab === 'cowork-manage' && (
  <CoworkPortal
    coworking={coworking}
    setCoworking={setCoworking}
    members={coworkingMembers}
    setMembers={setCoworkingMembers}
    styles={{ card, btn, inp }}
    initialId={portalId}
    onBack={() => setTab('home')}
  />
)}

{tab === 'admin-cm' && isAdmin && (
  <CoworkMembersAdmin
    coworking={coworking}
    members={coworkingMembers}
    setMembers={setCoworkingMembers}
    styles={{ card, btn, inp }}
    exportToExcel={exportToExcel}
  />
)}

{tab === 'admin-r' && isAdmin && ((bookings, coworking, allBookings, allCoworking) => {
  // ----- hub-wise figures (always from all hubs) -----
  const bookingHub = (b) => normDistrict(b.district) || hallDistrict(halls.find(h => h.id === b.hallId));
  const occOf = (list, d) => {
    const occ = seatOccupancy(list, d);
    const n = Object.keys(occ).length;
    const cnt = list.filter(c => holdsSeats(c) && districtOf(c) === d).reduce((t, c) => t + (parseInt(c.seats, 10) || 0), 0);
    return { occ, n, occupied: n > 0 ? n : cnt };
  };
  const hubRows = DISTRICTS.map(d => {
    const cap = seatPoolOf(d).length;
    const { occupied } = occOf(allCoworking, d);
    const cw = allCoworking.filter(c => districtOf(c) === d);
    const bk = allBookings.filter(b => bookingHub(b) === d);
    const bkOk = bk.filter(b => b.status === 'approved');
    const hours = bkOk.reduce((t, b) => { if (b.start && b.end) { const [sh, sm] = b.start.split(':').map(Number); const [eh, em] = b.end.split(':').map(Number); return t + ((eh * 60 + em) - (sh * 60 + sm)) / 60; } return t; }, 0);
    return { hub: d, closed: CLOSED_HUBS.includes(d), cap, occupied, avail: Math.max(0, cap - occupied), pct: cap ? Math.min(100, Math.round(occupied / cap * 100)) : 0,
      companies: new Set(cw.filter(c => holdsSeats(c)).map(c => c.company || c.name)).size, requests: cw.length, awaiting: cw.filter(c => c.status === 'pending').length,
      halls: halls.filter(h => hallDistrict(h) === d).length, bookings: bk.length, approved: bkOk.length, pending: bk.filter(b => b.status === 'pending').length, hours: Math.round(hours) };
  });
  const TOTAL_SEATS = reportHub ? seatPoolOf(reportHub).length : coworkDistricts().reduce((t, d) => t + seatPoolOf(d).length, 0);
  const chennaiOcc = seatOccupancy(coworking, reportHub || 'Chennai'); // used for the seat map (single hub only)
  const WORK_HOURS = 8;

  const parseId = (id) => {
    try {
      const p=(id||'').split('-'); const d=p[1]||'01012000000';
      return parseInt(d.slice(4,8))*100000000+parseInt(d.slice(2,4))*1000000+parseInt(d.slice(0,2))*10000+parseInt(p[2]||'0');
    } catch { return 0; }
  };

  const toYYYYMM = (id) => {
    try { const d=id.split('-')[1]; return d.slice(4,8)+'-'+d.slice(2,4); } catch { return ''; }
  };

  const approvedBookings = bookings.filter(b=>b.status==='approved');
  const pendingBookings  = bookings.filter(b=>b.status==='pending');
  const rejectedBookings = bookings.filter(b=>b.status==='rejected');
  const approvedCowork   = coworking.filter(c=>c.status==='approved');

  const totalHoursBooked = approvedBookings.reduce((sum,b)=>{
    if(b.start&&b.end){
      const[sh,sm]=b.start.split(':').map(Number);
      const[eh,em]=b.end.split(':').map(Number);
      return sum+((eh*60+em)-(sh*60+sm))/60;
    }
    return sum;
  },0);

  const numbered = Object.keys(chennaiOcc).length;
  const seatsOccupied  = reportHub ? occOf(coworking, reportHub).occupied : coworkDistricts().reduce((t, d) => t + occOf(coworking, d).occupied, 0);
  const cwOccPct       = TOTAL_SEATS ? Math.min(100,Math.round((seatsOccupied/TOTAL_SEATS)*100)) : 0;
  const hallApprovalPct= bookings.length>0?Math.round((approvedBookings.length/bookings.length)*100):0;
  const cwApprovalPct  = coworking.length>0?Math.round((approvedCowork.length/coworking.length)*100):0;

  // Per-hall
  const hallMap = {};
  approvedBookings.forEach(b=>{
    const h=b.hallName||'Unknown';
    if(!hallMap[h]) hallMap[h]={name:h,count:0,hours:0};
    hallMap[h].count++;
    if(b.start&&b.end){
      const[sh,sm]=b.start.split(':').map(Number);
      const[eh,em]=b.end.split(':').map(Number);
      hallMap[h].hours+=((eh*60+em)-(sh*60+sm))/60;
    }
  });
  const hallStats = Object.values(hallMap).sort((a,b)=>b.count-a.count);
  const maxHours  = Math.max(...hallStats.map(h=>h.hours),1);

  // Per-company coworking
  const cwMap = {};
  approvedCowork.forEach(c=>{
    const co=c.company||'Unknown';
    if(!cwMap[co]) cwMap[co]={name:co,seats:0,bookings:0};
    cwMap[co].seats+=parseInt(c.seats||0);
    cwMap[co].bookings++;
  });
  const cwStats = Object.values(cwMap).sort((a,b)=>b.seats-a.seats);

  // Monthly breakdown
  const mMap = {};
  visitors.forEach(v=>{
    const ym=toYYYYMM(v.id||'');
    if(!ym) return;
    if(!mMap[ym]) mMap[ym]={ym,v:0,b:0,ba:0,c:0,ca:0};
    mMap[ym].v++;
  });
  bookings.forEach(b=>{
    const ym=toYYYYMM(b.id||'');
    if(!ym) return;
    if(!mMap[ym]) mMap[ym]={ym,v:0,b:0,ba:0,c:0,ca:0};
    mMap[ym].b++;
    if(b.status==='approved') mMap[ym].ba++;
  });
  coworking.forEach(c=>{
    const ym=toYYYYMM(c.id||'');
    if(!ym) return;
    if(!mMap[ym]) mMap[ym]={ym,v:0,b:0,ba:0,c:0,ca:0};
    mMap[ym].c++;
    if(c.status==='approved') mMap[ym].ca++;
  });
  const months = Object.values(mMap).sort((a,b)=>b.ym.localeCompare(a.ym));

  // Feedback
  const avgRating = feedbacks.length>0
    ? (feedbacks.reduce((s,f)=>s+parseInt(f.rating?.match(/\d/)?.[0]||0),0)/feedbacks.length).toFixed(1)
    : null;

  // All-time (live + archived)
  const arcV = monthlyArchives.reduce((s,a)=>s+(a.visitors?.total||0),0);
  const arcB = monthlyArchives.reduce((s,a)=>s+(a.bookings?.total||0),0);
  const arcC = monthlyArchives.reduce((s,a)=>s+(a.coworking?.total||0),0);

  // Styles
  const pctColor = p => p>=80?'#dc2626':p>=50?'#F5A623':'#059669';
  const statCard = { background:'#ffffff', borderRadius:'10px', padding:'1.25rem 1.5rem', border:'1px solid #e5e7eb', boxShadow:'0 1px 4px rgba(0,0,0,0.06)' };
  const barBg    = { height:'10px', background:'#e5e7eb', borderRadius:'5px', overflow:'hidden', marginTop:'6px' };
  const barFill  = (p,c) => ({ height:'100%', width:`${Math.min(100,p)}%`, background:c, borderRadius:'5px' });
  const secHead  = { color:'#2B4C7E', fontWeight:'700', fontSize:'1rem', margin:'0 0 1rem', paddingBottom:'0.5rem', borderBottom:'2px solid #e5e7eb' };


  // Download the dashboard exactly as shown, as a PDF (each section kept whole where it fits a page)
  const downloadReportPdf = async (e) => {
    const btn = e.currentTarget; const label = btn.innerHTML; btn.disabled = true; btn.textContent = 'Preparing PDF...';
    try {
      const root = document.getElementById('report-root');
      const nodes = [...root.querySelectorAll('[data-pdf]')];
      const { default: html2canvas } = await import('html2canvas');
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const W = 210, H = 297, M = 10, cw = W - 2 * M;
      pdf.setFontSize(16); pdf.setTextColor(43, 76, 126); pdf.text('StartupTN - Reports & Analytics' + (reportHub ? ' - ' + reportHub + ' hub' : ' - all hubs'), M, M + 6);
      pdf.setFontSize(9); pdf.setTextColor(107, 114, 128); pdf.text(`Generated on ${new Date().toLocaleString()}`, M, M + 12);
      let y = M + 18;
      for (const n of nodes) {
        const canvas = await html2canvas(n, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
        const h = canvas.height * cw / canvas.width;
        if (y + h <= H - M) { pdf.addImage(canvas.toDataURL('image/png'), 'PNG', M, y, cw, h); y += h + 4; continue; }
        if (h <= H - 2 * M) { pdf.addPage(); y = M; pdf.addImage(canvas.toDataURL('image/png'), 'PNG', M, y, cw, h); y += h + 4; continue; }
        // taller than one page (long tables): slice it
        const pxPerMm = canvas.width / cw; let done = 0;
        while (done < canvas.height) {
          if (y > H - M - 20) { pdf.addPage(); y = M; }
          const sliceMm = Math.min((H - M - y), (canvas.height - done) / pxPerMm);
          const slicePx = Math.round(sliceMm * pxPerMm);
          const part = document.createElement('canvas'); part.width = canvas.width; part.height = slicePx;
          part.getContext('2d').drawImage(canvas, 0, done, canvas.width, slicePx, 0, 0, canvas.width, slicePx);
          pdf.addImage(part.toDataURL('image/png'), 'PNG', M, y, cw, slicePx / pxPerMm);
          done += slicePx; y += slicePx / pxPerMm + 4;
          if (done < canvas.height) { pdf.addPage(); y = M; }
        }
      }
      pdf.save(`StartupTN_Dashboard_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) { console.error(err); alert('Could not create the PDF.'); }
    btn.disabled = false; btn.innerHTML = label;
  };

  // Download the whole report as one Excel file (one sheet per section)
  const downloadReport = () => {
    const wb = XLSX.utils.book_new();
    const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    add('Overview', [
      ['StartupTN - Reports & Analytics' + (reportHub ? ' - ' + reportHub + ' hub' : ' - all hubs'), ''],
      ['Generated on', new Date().toLocaleString()],
      [],
      ['All-time overview', 'Total', 'Live', 'Archived / detail'],
      ['Visitors', visitors.length + arcV, visitors.length, arcV],
      ['Hall bookings', bookings.length + arcB, bookings.length, `Approved: ${approvedBookings.length}`],
      ['Coworking', coworking.length + arcC, coworking.length, `Approved: ${approvedCowork.length}`],
      ['Events', events.length, '', `Registrations: ${events.reduce((t, e) => t + (e.regs?.length || 0), 0)}`],
      ['Members registered', coworkingMembers.filter(m => coworking.some(c => c.id === m.bookingId && (c.status === 'approved' || c.status === 'exited'))).length, '', ''],
      ['Feedback responses', feedbacks.length, '', avgRating ? `Average rating: ${avgRating}` : 'No ratings yet'],
      [],
      ['Occupancy & approval', 'Value'],
      ['Coworking occupancy (%)', cwOccPct],
      ['Seats occupied', seatsOccupied],
      ['Seats available', TOTAL_SEATS - seatsOccupied],
      ['Seat capacity', TOTAL_SEATS],
      ['Hall booking approval (%)', hallApprovalPct],
      ['Coworking approval (%)', cwApprovalPct],
      ['Hall bookings - approved', approvedBookings.length],
      ['Hall bookings - pending', pendingBookings.length],
      ['Hall bookings - rejected', rejectedBookings.length],
      ['Total hours booked (approved)', Math.round(totalHoursBooked)]
    ]);
    add('Hub-wise', [['Hub', 'Seats', 'Occupied', 'Available', 'Occupancy %', 'Companies', 'Requests', 'Awaiting', 'Halls', 'Hall bookings', 'Approved', 'Pending', 'Hours booked'],
      ...hubRows.map(r => [r.hub + (r.closed ? ' (closed)' : ''), r.cap, r.occupied, r.cap ? r.avail : '', r.cap ? r.pct : '', r.companies, r.requests, r.awaiting, r.halls, r.bookings, r.approved, r.pending, r.hours])]);
    if (hallStats.length) add('Hall-wise', [['Hall', 'Bookings', 'Hours used'], ...hallStats.map(h => [h.name, h.count, Math.round(h.hours)])]);
    if (cwStats.length) add('Coworking by company', [['Company', 'Seats occupied', 'Bookings', '% of capacity'], ...cwStats.map(c => [c.name, c.seats, c.bookings, Math.round((c.seats / TOTAL_SEATS) * 100)])]);
    if (months.length) add('Monthly', [['Month', 'Visitors', 'Bookings', 'Approved', 'Rejected', 'Coworking', 'CW approved'], ...months.map(m => [m.ym, m.v, m.b, m.ba, m.b - m.ba, m.c, m.ca])]);
    if (monthlyArchives.length) add('Archive history', [['Month', 'Visitors', 'Bookings', 'Approved', 'Coworking', 'CW approved', 'Archived on'],
      ...[...monthlyArchives].sort((a, b) => b.month.localeCompare(a.month)).map(a => [a.label, a.visitors?.total || 0, a.bookings?.total || 0, a.bookings?.approved || 0, a.coworking?.total || 0, a.coworking?.approved || 0, a.archivedAt])]);
    XLSX.writeFile(wb, `StartupTN_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div style={card} id="report-root">

      {/* ── HEADER ── */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem', flexWrap:'wrap', gap:'1rem' }}>
        <h2 style={{ color:'#2B4C7E', fontWeight:'700', margin:0 }}>📊 Reports & Analytics</h2>
        <div style={{ display:'flex', gap:'0.75rem', alignItems:'center', flexWrap:'wrap' }}>
          <select value={reportHub} onChange={e=>setReportHub(e.target.value)} style={{ ...inp, maxWidth:'190px' }} title="Show the report for one hub">
            <option value="">All hubs</option>
            {DISTRICTS.map(d=><option key={d} value={d}>{d}</option>)}
          </select>
          <button onClick={downloadReport} style={{ ...btn, display:'flex', alignItems:'center', gap:'0.5rem' }}><Download size={18} /> Download Excel</button>
          <button onClick={downloadReportPdf} style={{ ...btn, display:'flex', alignItems:'center', gap:'0.5rem', background:'#7c3aed' }}><Download size={18} /> Download PDF</button>
          <input type="month" value={archiveMonth} onChange={e=>setArchiveMonth(e.target.value)} style={{ ...inp, maxWidth:'180px' }} max={new Date().toISOString().slice(0,7)} />
          <button onClick={handleArchiveAndClear} disabled={archiving||!archiveMonth} style={{ ...btn, background:archiving?'#9ca3af':'#F5A623' }}>
            {archiving?'Archiving...':'📦 Archive & Clear'}
          </button>
        </div>
      </div>

      {/* ── ALL-TIME KPI CARDS ── */}
      <div data-pdf="1">
      <h3 style={secHead}>📈 All-Time Overview</h3>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(150px, 1fr))', gap:'1rem', marginBottom:'2rem' }}>
        {[
          { icon:'👥', label:'Total Visitors',    value:visitors.length+arcV,   sub:`Live: ${visitors.length} | Archived: ${arcV}`,   color:'#2B4C7E' },
          { icon:'🏢', label:'Hall Bookings',      value:bookings.length+arcB,   sub:`Approved: ${approvedBookings.length}`,             color:'#059669' },
          { icon:'🪑', label:'Coworking',          value:coworking.length+arcC,  sub:`Approved: ${approvedCowork.length}`,              color:'#7c3aed' },
          { icon:'📅', label:'Events',             value:events.length,          sub:`Registrations: ${events.reduce((s,e)=>s+(e.regs?.length||0),0)}`, color:'#F5A623' },
          { icon:'👤', label:'Members Registered', value:coworkingMembers.filter(m => coworking.some(c => c.id === m.bookingId && (c.status === 'approved' || c.status === 'exited'))).length, sub:'coworking members',                              color:'#0891b2' },
          { icon:'💬', label:'Feedback',           value:feedbacks.length,       sub:avgRating?`Avg: ${avgRating} ⭐`:'No ratings yet', color:'#dc2626' },
        ].map(item=>(
          <div key={item.label} style={statCard}>
            <div style={{ fontSize:'1.4rem' }}>{item.icon}</div>
            <div style={{ color:'#6b7280', fontSize:'0.75rem', margin:'0.25rem 0' }}>{item.label}</div>
            <div style={{ color:item.color, fontSize:'2rem', fontWeight:'700', lineHeight:1 }}>{item.value}</div>
            <div style={{ color:'#9ca3af', fontSize:'0.72rem', marginTop:'0.35rem' }}>{item.sub}</div>
          </div>
        ))}
      </div>
      </div>

      {/* ── OCCUPANCY RATES ── */}
      <div data-pdf="1">
      <h3 style={secHead}>🎯 Occupancy & Approval Rates</h3>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(260px, 1fr))', gap:'1rem', marginBottom:'2rem' }}>

        {/* Coworking occupancy */}
        <div style={statCard}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'0.5rem' }}>
            <span style={{ color:'#1f2937', fontWeight:'600' }}>🪑 Coworking Occupancy</span>
            <span style={{ color:pctColor(cwOccPct), fontSize:'1.8rem', fontWeight:'700' }}>{cwOccPct}%</span>
          </div>
          <div style={barBg}><div style={barFill(cwOccPct, pctColor(cwOccPct))} /></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0.5rem', marginTop:'0.75rem', fontSize:'0.8rem' }}>
            <span style={{ color:'#6b7280' }}>Occupied: <strong style={{ color:'#1f2937' }}>{seatsOccupied}</strong></span>
            <span style={{ color:'#6b7280' }}>Available: <strong style={{ color:'#059669' }}>{TOTAL_SEATS-seatsOccupied}</strong></span>
            <span style={{ color:'#6b7280' }}>Capacity: <strong style={{ color:'#1f2937' }}>{TOTAL_SEATS} seats</strong></span>
            <span style={{ color:'#6b7280' }}>Companies: <strong style={{ color:'#1f2937' }}>{cwStats.length}</strong></span>
          </div>
          {/* Seat map (single hub) */}
          {reportHub && <>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'4px', marginTop:'1rem' }}>
            {seatPoolOf(reportHub).map((seat,i)=>{
              const occupied = numbered>0 ? !!chennaiOcc[seat] : i<seatsOccupied;
              return <div key={seat} title={chennaiOcc[seat] ? `${seat} · ${chennaiOcc[seat].company}` : seat} style={{ aspectRatio:'1', borderRadius:'4px', background:occupied?'#2B4C7E':'#e5e7eb', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'9px', color:occupied?'#fff':'#9ca3af', fontWeight:'600' }}>{i+1}</div>;
            })}
          </div>
          <div style={{ display:'flex', gap:'1rem', marginTop:'0.5rem', fontSize:'0.72rem', color:'#6b7280' }}>
            <span><span style={{ display:'inline-block', width:'10px', height:'10px', background:'#2B4C7E', borderRadius:'2px', marginRight:'3px' }} />Occupied</span>
            <span><span style={{ display:'inline-block', width:'10px', height:'10px', background:'#e5e7eb', borderRadius:'2px', marginRight:'3px' }} />Available</span>
          </div>
          </>}
        </div>

        {/* Hall utilization */}
        <div style={statCard}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'0.5rem' }}>
            <span style={{ color:'#1f2937', fontWeight:'600' }}>🏢 Hall Booking Approval</span>
            <span style={{ color:pctColor(hallApprovalPct), fontSize:'1.8rem', fontWeight:'700' }}>{hallApprovalPct}%</span>
          </div>
          <div style={barBg}><div style={barFill(hallApprovalPct, pctColor(hallApprovalPct))} /></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0.5rem', marginTop:'0.75rem', fontSize:'0.8rem' }}>
            <span style={{ color:'#6b7280' }}>Approved: <strong style={{ color:'#059669' }}>{approvedBookings.length}</strong></span>
            <span style={{ color:'#6b7280' }}>Pending: <strong style={{ color:'#F5A623' }}>{pendingBookings.length}</strong></span>
            <span style={{ color:'#6b7280' }}>Rejected: <strong style={{ color:'#dc2626' }}>{rejectedBookings.length}</strong></span>
            <span style={{ color:'#6b7280' }}>Total: <strong style={{ color:'#1f2937' }}>{bookings.length}</strong></span>
          </div>
          <div style={{ marginTop:'1rem' }}>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:'0.8rem', marginBottom:'4px' }}>
              <span style={{ color:'#6b7280' }}>Coworking approval</span>
              <span style={{ color:pctColor(cwApprovalPct), fontWeight:'600' }}>{cwApprovalPct}%</span>
            </div>
            <div style={barBg}><div style={barFill(cwApprovalPct, '#7c3aed')} /></div>
          </div>
          <div style={{ marginTop:'1rem', padding:'0.75rem', background:'#f9fafb', borderRadius:'6px', fontSize:'0.8rem' }}>
            <div style={{ color:'#6b7280', marginBottom:'4px' }}>Total hours booked (approved):</div>
            <div style={{ color:'#2B4C7E', fontSize:'1.4rem', fontWeight:'700' }}>{Math.round(totalHoursBooked)}h</div>
          </div>
        </div>

        {/* Feedback rating */}
        {feedbacks.length > 0 && (
          <div style={statCard}>
            <div style={{ color:'#1f2937', fontWeight:'600', marginBottom:'0.75rem' }}>⭐ Feedback Ratings</div>
            <div style={{ display:'flex', alignItems:'center', gap:'1rem', marginBottom:'1rem' }}>
              <div style={{ color:'#F5A623', fontSize:'2.5rem', fontWeight:'700' }}>{avgRating}</div>
              <div style={{ color:'#6b7280', fontSize:'0.8rem' }}>avg rating<br/>from {feedbacks.length} responses</div>
            </div>
            {[5,4,3,2,1].map(r=>{
              const count=feedbacks.filter(f=>parseInt(f.rating?.match(/\d/)?.[0]||0)===r).length;
              const pct=Math.round((count/feedbacks.length)*100);
              return (
                <div key={r} style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'6px', fontSize:'0.8rem' }}>
                  <span style={{ minWidth:'18px', color:'#6b7280' }}>{r}⭐</span>
                  <div style={{ ...barBg, flex:1, margin:0 }}><div style={barFill(pct,'#F5A623')} /></div>
                  <span style={{ minWidth:'30px', color:'#6b7280', textAlign:'right' }}>{count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* ── HUB-WISE ── */}
      <div data-pdf="1" style={{ marginBottom:'2rem' }}>
        <h3 style={secHead}>🗺️ Hub-wise Summary</h3>
        <div style={{ overflowX:'auto', borderRadius:'10px', border:'1px solid #e5e7eb' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.82rem' }}>
            <thead>
              <tr style={{ background:'#2B4C7E', color:'#fff' }}>
                {['Hub','Seats','Occupied','Available','Occupancy','Companies','Requests','Awaiting','Halls','Hall bookings','Approved','Hours'].map(h=>(
                  <th key={h} style={{ padding:'0.65rem 0.75rem', textAlign:'left', fontWeight:'600', whiteSpace:'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hubRows.map((r,i)=>(
                <tr key={r.hub} style={{ borderBottom:'1px solid #e5e7eb', background: reportHub===r.hub ? 'rgba(147,197,253,0.25)' : (i%2===0?'#fff':'#f9fafb'), opacity: r.closed ? 0.6 : 1 }}>
                  <td style={{ padding:'0.65rem 0.75rem', color:'#2B4C7E', fontWeight:'600' }}>{r.hub}{r.closed ? ' (closed)' : ''}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.cap || '-'}</td>
                  <td style={{ padding:'0.65rem 0.75rem', fontWeight:'600' }}>{r.occupied}</td>
                  <td style={{ padding:'0.65rem 0.75rem', color:'#059669' }}>{r.cap ? r.avail : '-'}</td>
                  <td style={{ padding:'0.65rem 0.75rem', minWidth:'110px' }}>{r.cap ? (
                    <div style={{ display:'flex', alignItems:'center', gap:'6px' }}>
                      <div style={{ ...barBg, flex:1, margin:0 }}><div style={barFill(r.pct, pctColor(r.pct))} /></div>
                      <span style={{ fontWeight:'600', minWidth:'32px' }}>{r.pct}%</span>
                    </div>) : '-'}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.companies}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.requests}</td>
                  <td style={{ padding:'0.65rem 0.75rem', color: r.awaiting ? '#b45309' : '#6b7280' }}>{r.awaiting}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.halls}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.bookings}</td>
                  <td style={{ padding:'0.65rem 0.75rem', color:'#059669', fontWeight:'600' }}>{r.approved}</td>
                  <td style={{ padding:'0.65rem 0.75rem' }}>{r.hours}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── PER-HALL BREAKDOWN ── */}
      {hallStats.length > 0 && (
        <div data-pdf="1" style={{ marginBottom:'2rem' }}>
          <h3 style={secHead}>🏢 Hall-wise Utilization</h3>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))', gap:'1rem' }}>
            {hallStats.map(h=>{
              const pct=Math.round((h.hours/maxHours)*100);
              const col=pctColor(pct);
              return (
                <div key={h.name} style={statCard}>
                  <div style={{ color:'#2B4C7E', fontWeight:'600', marginBottom:'0.5rem' }}>{h.name}</div>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:'0.8rem', color:'#6b7280', marginBottom:'4px' }}>
                    <span>{h.count} bookings</span><span>{Math.round(h.hours)}h used</span>
                  </div>
                  <div style={barBg}><div style={barFill(pct,col)} /></div>
                  <div style={{ fontSize:'0.72rem', color:'#9ca3af', marginTop:'4px' }}>{pct}% of busiest hall</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── COWORKING BY COMPANY ── */}
      {cwStats.length > 0 && (
        <div data-pdf="1" style={{ marginBottom:'2rem' }}>
          <h3 style={secHead}>🪑 Coworking by Company</h3>
          <div style={{ overflowX:'auto', borderRadius:'10px', border:'1px solid #e5e7eb' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.85rem' }}>
              <thead>
                <tr style={{ background:'#2B4C7E', color:'#fff' }}>
                  {['Company','Seats Occupied','Bookings','% of Capacity'].map(h=>(
                    <th key={h} style={{ padding:'0.75rem 1rem', textAlign:'left', fontWeight:'600' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cwStats.map((c,i)=>{
                  const pct=Math.round((c.seats/TOTAL_SEATS)*100);
                  return (
                    <tr key={c.name} style={{ borderBottom:'1px solid #e5e7eb', background:i%2===0?'#fff':'#f9fafb' }}>
                      <td style={{ padding:'0.75rem 1rem', color:'#1f2937', fontWeight:'500' }}>{c.name}</td>
                      <td style={{ padding:'0.75rem 1rem', color:'#2B4C7E', fontWeight:'600' }}>{c.seats}</td>
                      <td style={{ padding:'0.75rem 1rem', color:'#6b7280' }}>{c.bookings}</td>
                      <td style={{ padding:'0.75rem 1rem', minWidth:'140px' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                          <div style={{ ...barBg, flex:1, margin:0 }}><div style={barFill(pct,'#7c3aed')} /></div>
                          <span style={{ color:'#7c3aed', fontWeight:'600', minWidth:'35px' }}>{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── MONTHLY BREAKDOWN ── */}
      {months.length > 0 && (
        <div data-pdf="1" style={{ marginBottom:'2rem' }}>
          <h3 style={secHead}>📅 Monthly Breakdown</h3>
          <div style={{ overflowX:'auto', borderRadius:'10px', border:'1px solid #e5e7eb' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.85rem' }}>
              <thead>
                <tr style={{ background:'#2B4C7E', color:'#fff' }}>
                  {['Month','Visitors','Bookings','Approved','Rejected','Coworking','CW Approved'].map(h=>(
                    <th key={h} style={{ padding:'0.75rem 1rem', textAlign:'left', fontWeight:'600', whiteSpace:'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m,i)=>(
                  <tr key={m.ym} style={{ borderBottom:'1px solid #e5e7eb', background:i%2===0?'#fff':'#f9fafb' }}>
                    <td style={{ padding:'0.75rem 1rem', color:'#2B4C7E', fontWeight:'600' }}>{m.ym}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#1f2937', fontWeight:'600' }}>{m.v}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#1f2937' }}>{m.b}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#059669', fontWeight:'600' }}>{m.ba}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#dc2626', fontWeight:'600' }}>{m.b-m.ba}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#1f2937' }}>{m.c}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#7c3aed', fontWeight:'600' }}>{m.ca}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── ARCHIVE HISTORY ── */}
      <div data-pdf="1" style={{ marginBottom:'2rem' }}>
        <h3 style={secHead}>📦 Archive History ({monthlyArchives.length} months)</h3>
        {monthlyArchives.length === 0 ? (
          <p style={{ color:'#6b7280', fontStyle:'italic', fontSize:'0.9rem' }}>No archived months yet. Use the Archive & Clear tool above to save monthly summaries.</p>
        ) : (
          <div style={{ overflowX:'auto', borderRadius:'10px', border:'1px solid #e5e7eb' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.85rem' }}>
              <thead>
                <tr style={{ background:'#2B4C7E', color:'#fff' }}>
                  {['Month','Visitors','Bookings','Approved','Coworking','CW Approved','Archived On'].map(h=>(
                    <th key={h} style={{ padding:'0.75rem 1rem', textAlign:'left', fontWeight:'600', whiteSpace:'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...monthlyArchives].sort((a,b)=>b.month.localeCompare(a.month)).map((a,i)=>(
                  <tr key={a.month} style={{ borderBottom:'1px solid #e5e7eb', background:i%2===0?'#fff':'#f9fafb' }}>
                    <td style={{ padding:'0.75rem 1rem', color:'#2B4C7E', fontWeight:'600' }}>{a.label}</td>
                    <td style={{ padding:'0.75rem 1rem', fontWeight:'600' }}>{a.visitors?.total||0}</td>
                    <td style={{ padding:'0.75rem 1rem' }}>{a.bookings?.total||0}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#059669', fontWeight:'600' }}>{a.bookings?.approved||0}</td>
                    <td style={{ padding:'0.75rem 1rem' }}>{a.coworking?.total||0}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#7c3aed', fontWeight:'600' }}>{a.coworking?.approved||0}</td>
                    <td style={{ padding:'0.75rem 1rem', color:'#6b7280', fontSize:'0.78rem' }}>{a.archivedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
})(
  reportHub ? bookings.filter(b => (normDistrict(b.district) || hallDistrict(halls.find(h => h.id === b.hallId))) === reportHub) : bookings,
  reportHub ? coworking.filter(c => districtOf(c) === reportHub) : coworking,
  bookings, coworking
)}

{tab === 'feedback' && (
  <div style={card}>
    <button onClick={() => setTab('home')} style={{ ...btn, marginBottom: '1rem' }}>← Back</button>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginBottom: '0.5rem' }}>General Feedback</h2>
    <p style={{ color: '#6b7280', marginBottom: '1.5rem', fontSize: '0.95rem' }}>We value your feedback. Please share your experience with us.</p>
    <form onSubmit={submitFeedback} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Name *</label>
        <input type="text" value={feedbackForm.name} onChange={(e) => setFeedbackForm({...feedbackForm, name: e.target.value})} required style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Email</label>
        <input type="email" value={feedbackForm.email} onChange={(e) => setFeedbackForm({...feedbackForm, email: e.target.value})} style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Phone</label>
        <input type="tel" value={feedbackForm.phone} onChange={(e) => setFeedbackForm({...feedbackForm, phone: e.target.value.replace(/\D/g, '')})} maxLength="10" style={inp} />
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Category *</label>
        <select value={feedbackForm.category} onChange={(e) => setFeedbackForm({...feedbackForm, category: e.target.value})} required style={inp}>
          <option value="">Select category</option>
          {['Visitor Experience','Hall Booking','Coworking Space','Events','Staff & Service','Facilities & Amenities','General'].map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      <div>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Rating *</label>
        <select value={feedbackForm.rating} onChange={(e) => setFeedbackForm({...feedbackForm, rating: e.target.value})} required style={inp}>
          <option value="">Select rating</option>
          {['⭐ 1 - Poor','⭐⭐ 2 - Below Average','⭐⭐⭐ 3 - Average','⭐⭐⭐⭐ 4 - Good','⭐⭐⭐⭐⭐ 5 - Excellent'].map(r => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Your Feedback *</label>
        <textarea value={feedbackForm.message} onChange={(e) => setFeedbackForm({...feedbackForm, message: e.target.value})} required style={{ ...inp, minHeight: '120px' }} placeholder="Please share your experience, suggestions, or concerns..." />
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <button type="submit" style={{ ...btn, width: '100%' }}>Submit Feedback</button>
      </div>
    </form>
  </div>
)}

{tab === 'admin-hm' && isAdmin && !hubOf && (
  <div style={card}>
    <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: '0 0 0.5rem' }}>Hub Managers</h2>
    <p style={{ color: '#6b7280', margin: '0 0 1.5rem', fontSize: '0.9rem' }}>A hub manager can approve and manage co-working requests, seat allocation, halls, hall bookings, members, agreements and events (post events and export registrations) of <strong>their own hub only</strong>. They do not see visitors, feedback, reports or other hubs.</p>
    <form onSubmit={async (e) => {
      e.preventDefault();
      const email = hmForm.email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) { alert('Enter a valid e-mail address.'); return; }
      if (!hmForm.hub) { alert('Choose the hub.'); return; }
      try {
        await saveHubManager({ email, name: hmForm.name.trim(), hub: hmForm.hub });
        setHmList(await getHubManagers());
        setHmForm({ email: '', name: '', hub: '' });
        alert(`Saved. ${email} can now manage the ${hmForm.hub} hub.\n\nMake sure this e-mail has a login (Firebase Console -> Authentication -> Add user).`);
      } catch (err) { console.error(err); alert('Could not save the hub manager!'); }
    }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
      <input type="email" placeholder="Login e-mail *" value={hmForm.email} onChange={e => setHmForm({ ...hmForm, email: e.target.value })} required style={inp} />
      <input type="text" placeholder="Name" value={hmForm.name} onChange={e => setHmForm({ ...hmForm, name: e.target.value })} style={inp} />
      <select value={hmForm.hub} onChange={e => setHmForm({ ...hmForm, hub: e.target.value })} required style={inp}>
        <option value="">Choose hub *</option>
        {DISTRICTS.map(d => <option key={d} value={d}>{d}</option>)}
      </select>
      <button type="submit" style={btn}>Add / update manager</button>
    </form>
    {hmList.length === 0 ? (
      <p style={{ color: '#6b7280', fontStyle: 'italic' }}>No hub managers yet.</p>
    ) : (
      <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid #e5e7eb' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
          <thead><tr style={{ background: '#2B4C7E', color: '#fff' }}>{['Hub', 'Name', 'Login e-mail', ''].map(h => <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left' }}>{h}</th>)}</tr></thead>
          <tbody>
            {[...hmList].sort((a, b) => String(a.hub).localeCompare(String(b.hub))).map((m, i) => (
              <tr key={m.email} style={{ borderBottom: '1px solid #e5e7eb', background: i % 2 ? '#f9fafb' : '#fff' }}>
                <td style={{ padding: '0.7rem 1rem', fontWeight: '600', color: '#2B4C7E' }}>{m.hub}</td>
                <td style={{ padding: '0.7rem 1rem' }}>{m.name || '-'}</td>
                <td style={{ padding: '0.7rem 1rem' }}>{m.email}</td>
                <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}>
                  <button onClick={async () => { if (!confirm(`Remove ${m.email} as ${m.hub} hub manager?\n\nThis turns the login into a full admin login unless you also delete it in Firebase Console -> Authentication.`)) return; try { await deleteHubManager(m.email); setHmList(await getHubManagers()); } catch (err) { console.error(err); alert('Could not remove!'); } }} style={{ padding: '0.35rem 0.8rem', background: 'rgba(220,38,38,0.08)', color: '#dc2626', border: '1px solid #dc2626', borderRadius: '6px', cursor: 'pointer' }}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    <p style={{ color: '#6b7280', marginTop: '1.25rem', fontSize: '0.85rem' }}><strong>To add a new manager:</strong> 1) Firebase Console → Authentication → Add user (e-mail + password), 2) add the same e-mail here with the hub, 3) share the login with them. A login that is not listed here is a full admin login.</p>
  </div>
)}

{tab === 'admin-fb' && isAdmin && (
  <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
      <h2 style={{ color: '#2B4C7E', fontWeight: '700', margin: 0 }}>Feedback ({feedbacks.length})</h2>
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <select value={feedbackFilter} onChange={(e) => setFeedbackFilter(e.target.value)} style={{ ...inp, minWidth: '180px' }}>
          <option value="all">All Categories</option>
          {['Visitor Experience','Hall Booking','Coworking Space','Events','Staff & Service','Facilities & Amenities','General'].map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button onClick={() => exportToExcel(feedbacks, 'StartupTN_Feedback')} style={{ ...btn, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Download size={18} /> Export Excel
        </button>
      </div>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
      {[
        { label: 'Total Feedback', value: feedbacks.length, color: '#2B4C7E' },
        { label: 'Avg Rating', value: feedbacks.length > 0 ? (feedbacks.reduce((sum, f) => sum + parseInt(f.rating?.charAt(1) || 0), 0) / feedbacks.length).toFixed(1) + ' ⭐' : '—', color: '#F5A623' },
        { label: '5 Star', value: feedbacks.filter(f => f.rating?.startsWith('⭐⭐⭐⭐⭐')).length, color: '#059669' },
        { label: '1-2 Star', value: feedbacks.filter(f => f.rating?.startsWith('⭐ 1') || f.rating?.startsWith('⭐⭐ 2')).length, color: '#dc2626' },
      ].map(item => (
        <div key={item.label} style={{ background: '#f9fafb', borderRadius: '10px', padding: '1rem', border: `2px solid ${item.color}20`, textAlign: 'center' }}>
          <p style={{ color: '#6b7280', fontSize: '0.8rem', margin: '0 0 0.5rem' }}>{item.label}</p>
          <p style={{ color: item.color, fontSize: '1.6rem', fontWeight: '700', margin: 0 }}>{item.value}</p>
        </div>
      ))}
    </div>

    {feedbacks.filter(f => feedbackFilter === 'all' || f.category === feedbackFilter).length === 0 ? (
      <p style={{ color: '#6b7280', textAlign: 'center', padding: '2rem' }}>No feedback yet.</p>
    ) : (
      <div>
        {feedbacks
          .filter(f => feedbackFilter === 'all' || f.category === feedbackFilter)
          .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''))
          .map(f => (
            <div key={f.firebaseId} style={{ background: '#f9fafb', borderRadius: '10px', padding: '1.25rem 1.5rem', marginBottom: '1rem', border: '1px solid #e5e7eb' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <div>
                  <span style={{ fontWeight: '700', color: '#1f2937', fontSize: '1rem' }}>{f.name}</span>
                  {(f.createdAt || '') > tagFb && <span style={{ marginLeft: '0.5rem', padding: '0.15rem 0.6rem', background: '#FEE2E2', color: '#b91c1c', border: '1px solid #FCA5A5', borderRadius: '10px', fontSize: '0.7rem', fontWeight: '700' }}>NEW</span>}
                  {f.email && <span style={{ color: '#6b7280', fontSize: '0.85rem', marginLeft: '0.75rem' }}>{f.email}</span>}
                  {f.phone && <span style={{ color: '#6b7280', fontSize: '0.85rem', marginLeft: '0.75rem' }}>📞 {f.phone}</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ padding: '0.25rem 0.75rem', background: 'rgba(43,76,126,0.1)', color: '#2B4C7E', borderRadius: '12px', fontSize: '0.8rem', fontWeight: '600' }}>{f.category}</span>
                  <span style={{ fontSize: '0.9rem' }}>{f.rating}</span>
                  <button onClick={async () => {
                    if (confirm('Delete this feedback?')) {
                      try {
                        await deleteFeedback(f.firebaseId);
                        setFeedbacks(feedbacks.filter(x => x.firebaseId !== f.firebaseId));
                      } catch(e) { alert('Error deleting!'); }
                    }
                  }} style={{ padding: '0.35rem 0.6rem', background: 'rgba(220,38,38,0.1)', color: '#dc2626', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <p style={{ color: '#1f2937', margin: '0 0 0.5rem', lineHeight: '1.6' }}>{f.message}</p>
              <p style={{ color: '#9ca3af', fontSize: '0.78rem', margin: 0 }}>{f.submittedAt}</p>
            </div>
          ))
        }
      </div>
    )}
  </div>
)}

      {agrModal && (() => {
        const m = agrModal, n = agrNumbers(m), set = (p) => setAgrModal({ ...m, ...p });
        const L = { display: 'block', marginBottom: '0.25rem', color: '#2B4C7E', fontWeight: '600', fontSize: '0.85rem' };
        const seats = parseInt(m.c.seats, 10) || 0;
        return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '1.5rem', maxWidth: '720px', width: '94%', maxHeight: '92vh', overflowY: 'auto', border: '2px solid #2B4C7E' }}>
            <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginTop: 0 }}>📄 Issue {m.type === 'long' ? 'Sub-Lease Agreement (with Schedules A & B)' : 'Short-Term Usage Agreement'}</h2>
            <p style={{ color: '#6b7280', marginTop: 0, fontSize: '0.9rem' }}>{m.c.company} ({m.c.id}) · {formatDate(m.c.startDate)} → {formatDate(m.c.endDate)} ({termText(m.c.startDate, m.c.endDate)}) · Seats {seatsOf(m.c).join(', ')}. Check the details below; the PDF is generated on the StartupTN letterhead and saved in Drive.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
              <div><label style={L}>Agreement date (default: start date)</label><DateInput  max="2100-12-31" value={m.date} onChange={e => set({ date: e.target.value })} style={inp} /></div>
              <div><label style={L}>Company (as in agreement)</label><input value={m.company} onChange={e => set({ company: e.target.value })} style={inp} /></div>
              <div><label style={L}>Signatory name</label><input value={m.repName} onChange={e => set({ repName: e.target.value })} style={inp} /></div>
              <div><label style={L}>Signatory designation</label><input value={m.repDesig} onChange={e => set({ repDesig: e.target.value })} style={inp} /></div>
            </div>
            <label style={{ ...L, marginTop: '0.75rem' }}>Registered office address</label>
            <textarea value={m.address} onChange={e => set({ address: e.target.value })} rows={2} style={{ ...inp, resize: 'vertical' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', marginTop: '0.75rem', padding: '0.75rem', background: '#F9FAFB', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
              <div style={{ gridColumn: '1 / -1', color: '#2B4C7E', fontWeight: '600', fontSize: '0.85rem' }}>Where the co-working space is ({districtOf(m.c)} hub) — the agreement itself is with StartupTN Head Office, Chennai</div>
              <div><label style={L}>Premises address</label><textarea value={m.premises} onChange={e => set({ premises: e.target.value })} rows={2} style={{ ...inp, resize: 'vertical' }} /></div>
              <div><label style={L}>Building owner / authority (e.g. CMRL)</label><input value={m.building} onChange={e => set({ building: e.target.value })} style={inp} /></div>
            </div>
            <label style={{ ...L, marginTop: '0.75rem' }}>Purpose of use</label>
            <input value={m.purpose} onChange={e => set({ purpose: e.target.value })} style={inp} />
            {m.type === 'short' ? (
              <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#F0F9FF', borderRadius: '8px' }}>
                <p style={{ margin: '0 0 0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Charges {m.c.payment ? `(payment verified: ₹${inr(m.c.payment.amount)}, treated as GST-inclusive)` : ''}</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                  <div><label style={L}>Usage charges (₹)</label><input type="number" min="0" step="0.01" value={m.charges} onChange={e => set({ charges: parseFloat(e.target.value) || 0 })} style={inp} /></div>
                  <div><label style={L}>GST {AGREEMENT.GST_PCT}% (₹)</label><input readOnly value={inr(n.gst)} style={{ ...inp, background: '#f3f4f6' }} /></div>
                  <div><label style={L}>Total (₹)</label><input readOnly value={inr(n.total)} style={{ ...inp, background: '#f3f4f6' }} /></div>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#F0F9FF', borderRadius: '8px' }}>
                <p style={{ margin: '0 0 0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Schedule B — monthly lease rent</p>
                {hasSmartCard(m.c) && <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem' }}>{!smartCardOk(m.c) && <span style={{ color: '#b45309' }}>⚠ Smart Card not verified against the company name. </span>}
                  <input type="checkbox" checked={m.concession} onChange={e => set({ concession: e.target.checked, rate: hubRate(m.c) * (e.target.checked ? (100 - AGREEMENT.SMARTCARD_PCT) / 100 : 1) })} /> Apply {AGREEMENT.SMARTCARD_PCT}% Smart Card concession (Smart Card No. {m.c.smartCard})</label>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                  <div><label style={L}>Rent per seat (₹)</label><input type="number" min="0" step="0.01" value={m.rate} onChange={e => set({ rate: parseFloat(e.target.value) || 0 })} style={inp} /></div>
                  <div><label style={L}>× {seats} seat(s) (₹)</label><input readOnly value={inr(n.rent)} style={{ ...inp, background: '#f3f4f6' }} /></div>
                  <div><label style={L}>GST {AGREEMENT.GST_PCT}% (₹)</label><input readOnly value={inr(n.gst)} style={{ ...inp, background: '#f3f4f6' }} /></div>
                  <div><label style={L}>Monthly total (₹)</label><input readOnly value={inr(n.total)} style={{ ...inp, background: '#f3f4f6' }} /></div>
                </div>
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: '#4b5563' }}>Security deposit held: ₹{inr(m.c.deposit && m.c.deposit.amount)} (verified) — printed in Clause 16 and Schedule B.</p>
              </div>
            )}
            <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#F9FAFB', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
              <p style={{ margin: '0 0 0.5rem', color: '#2B4C7E', fontWeight: '600', fontSize: '0.9rem' }}>✍ Company's signature and seal (uploaded by the company)</p>
              {!m.sig && <p style={{ margin: 0, color: '#6b7280', fontSize: '0.85rem' }}>Loading…</p>}
              {m.sig && m.sig.error && <p style={{ margin: 0, color: '#b45309', fontSize: '0.85rem' }}>Could not load the uploads ({m.sig.error}).</p>}
              {m.sig && !m.sig.error && <>
                <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {[['signature', 'Signature'], ['seal', 'Seal']].map(([k, lbl]) => (
                    <div key={k} style={{ textAlign: 'center' }}>
                      {m.sig[k] ? <img src={m.sig[k]} alt={lbl} style={{ maxHeight: '70px', maxWidth: '160px', border: '1px solid #e5e7eb', background: '#fff' }} /> : <div style={{ width: '130px', height: '60px', border: '1px dashed #d1d5db', color: '#9ca3af', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem' }}>not uploaded</div>}
                      <div style={{ fontSize: '0.75rem', color: '#6b7280' }}>{lbl}</div>
                    </div>))}
                </div>
                <label style={{ display: 'block', marginTop: '0.5rem', fontSize: '0.85rem' }}><input type="checkbox" checked={m.useSig} onChange={e => set({ useSig: e.target.checked })} /> Place these on the agreement (check that they belong to this company)</label>
              </>}
            </div>
            <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#F9FAFB', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
              <label style={{ fontWeight: '600', color: '#2B4C7E', fontSize: '0.9rem' }}><input type="checkbox" checked={m.emailOn} onChange={e => set({ emailOn: e.target.checked })} /> Email the PDF to {m.c.email} from workspace@startuptn.in</label>
              {!m.emailOn && <p style={{ margin: '0.4rem 0 0', fontSize: '0.82rem', color: '#4b5563' }}>Recommended: the PDF is saved in Drive and <strong>not</strong> emailed. The Joint Director signs it with the DSC, then use <strong>Upload signed PDF & send</strong> on the booking card.</p>}
              {m.emailOn && <>
                <label style={{ ...L, marginTop: '0.5rem' }}>Subject</label>
                <input value={m.subject} onChange={e => set({ subject: e.target.value })} style={inp} />
                <label style={{ ...L, marginTop: '0.5rem' }}>Message (agreement PDF attached; the signature is added automatically; <code>{'{{AGREEMENT_NO}}'}</code> is replaced by the agreement number, e.g. {m.type === 'long' ? 'STN/CW-SL' : 'STN/CW-ST'}/2026-27/001, when generated)</label>
                <textarea value={m.body} onChange={e => set({ body: e.target.value })} rows={7} style={{ ...inp, resize: 'vertical' }} />
              </>}
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', justifyContent: 'flex-end' }}>
              <button disabled={m.busy} onClick={() => setAgrModal(null)} style={{ padding: '0.7rem 1.2rem', background: '#e5e7eb', color: '#1f2937', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Cancel</button>
              <button disabled={m.busy} onClick={confirmAgreement} style={{ padding: '0.7rem 1.2rem', background: '#2B4C7E', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>{m.busy ? 'Generating…' : (m.emailOn ? 'Generate & email agreement' : 'Generate agreement')}</button>
            </div>
          </div>
        </div>
        );
      })()}

      {exitModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '2rem', maxWidth: '460px', width: '90%', border: '2px solid #2B4C7E' }}>
            <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginTop: 0 }}>Mark as Exited</h2>
            <p style={{ color: '#6b7280', marginTop: 0 }}><strong>{exitModal.c.company}</strong> ({exitModal.c.id})</p>
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Date of exit *</label>
            <DateInput  max="2100-12-31" value={exitModal.date} min={exitModal.c.startDate || undefined} onChange={(e) => setExitModal({ ...exitModal, date: e.target.value })} style={{ ...inp, marginBottom: '1rem' }} />
            <label style={{ display: 'block', marginBottom: '0.5rem', color: '#2B4C7E', fontWeight: '600' }}>Note (optional)</label>
            <textarea value={exitModal.note} onChange={(e) => setExitModal({ ...exitModal, note: e.target.value })} style={{ ...inp, minHeight: '70px', marginBottom: '1.5rem' }} />
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button onClick={confirmAdminExit} style={{ ...btn, flex: 1, background: '#dc2626' }}>Confirm Exit</button>
              <button onClick={() => setExitModal(null)} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {seatModal && (() => {
        const m = seatModal;
        const district = districtOf(m.rec);
        const pool = seatPoolOf(district);
        const occ = seatOccupancy(coworking, district, m.rec.id);
        const sel = m.selected;
        const full = sel.length >= m.needed;
        const toggle = (x) => {
          if (occ[x]) return;
          if (sel.includes(x)) setSeatModal({ ...m, selected: sel.filter(y => y !== x) });
          else if (!full) setSeatModal({ ...m, selected: [...sel, x] });
        };
        const autoPick = () => {
          const keep = sel.filter(x => !occ[x]);
          const rest = pool.filter(x => !occ[x] && !keep.includes(x));
          setSeatModal({ ...m, selected: [...keep, ...rest].slice(0, m.needed) });
        };
        const picked = pool.length ? sel : m.manual.split(',').map(x => x.trim()).filter(Boolean);
        const ready = pool.length ? sel.length === m.needed : true;
        const title = m.mode === 'approve' ? 'Approve request & allocate seats' : m.mode === 'renewal' ? 'Renewal: confirm seats' : (seatsOf(m.rec).length ? 'Change seats' : 'Allocate seats');
        return (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div style={{ background: '#fff', borderRadius: '12px', padding: '1.75rem', maxWidth: '780px', width: '94%', maxHeight: '90vh', overflow: 'auto', border: '2px solid #2B4C7E' }}>
              <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginTop: 0 }}>🪑 {title}</h2>
              <p style={{ color: '#374151', margin: '0 0 0.25rem' }}><strong>{m.rec.company}</strong> ({m.rec.id}) · {district}</p>
              <p style={{ color: '#6b7280', margin: '0 0 1rem', fontSize: '0.9rem' }}>
                {m.mode === 'renewal'
                  ? <>After renewal this company has <strong>{m.needed}</strong> seat(s) (now {seatsOf(m.rec).length}). Untick seats that are released, tick new ones to add.</>
                  : <>Seats requested: <strong>{m.needed}</strong></>}
                {pool.length > 0 && <> · Selected: <strong style={{ color: ready ? '#059669' : '#b45309' }}>{sel.length} / {m.needed}</strong></>}
              </p>
              {pool.length > 0 ? (
                <>
                  <SeatPlan district={district} pool={pool} onPick={toggle}
                    getState={(x) => { const other = occ[x]; return other ? { kind: 'taken', sub: other.company, title: `Taken by ${other.company}` } : sel.includes(x) ? { kind: 'selected', title: 'Selected' } : { kind: 'vacant', title: 'Vacant' }; }} />
                  <div style={{ marginTop: '0.75rem' }}>
                    <button type="button" onClick={autoPick} style={{ ...btn, padding: '0.35rem 0.9rem', fontSize: '0.85rem', background: '#e5e7eb', color: '#1f2937' }}>Pick the first {m.needed} vacant</button>
                  </div>
                </>
              ) : (
                <div>
                  <p style={{ color: '#6b7280', fontSize: '0.85rem', margin: '0 0 0.5rem' }}>No seat list is set up for {district} yet. Type the seat numbers separated by commas (optional).</p>
                  <input value={m.manual} onChange={(e) => setSeatModal({ ...m, manual: e.target.value })} placeholder="e.g. Cowork-001, Cowork-002" style={inp} />
                </div>
              )}
              {m.mode === 'approve' && (
                <div style={{ marginTop: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.35rem', color: '#2B4C7E', fontWeight: '600', fontSize: '0.9rem' }}>Message to the client (optional)</label>
                  <textarea value={m.msg} onChange={(e) => setSeatModal({ ...m, msg: e.target.value })} style={{ ...inp, minHeight: '60px' }} />
                </div>
              )}
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.25rem' }}>
                <button disabled={!ready} onClick={() => { const fn = m.onConfirm; const msg = m.msg; setSeatModal(null); fn(picked, msg); }}
                  style={{ ...btn, flex: 1, opacity: ready ? 1 : 0.5, cursor: ready ? 'pointer' : 'not-allowed' }}>
                  {m.mode === 'approve' ? 'Approve & allocate' : m.mode === 'renewal' ? 'Confirm seats & verify renewal' : 'Save seats'}
                </button>
                <button onClick={() => setSeatModal(null)} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Cancel</button>
              </div>
            </div>
          </div>
        );
      })()}

      {initSeatModal && (() => {
        const plan = planInitialSeats(coworking);
        const ready = plan.filter(p => !p.problem && !p.already).length;
        return (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div style={{ background: '#fff', borderRadius: '12px', padding: '1.75rem', maxWidth: '760px', width: '94%', maxHeight: '88vh', overflow: 'auto', border: '2px solid #2B4C7E' }}>
              <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginTop: 0 }}>Seat numbers for existing companies</h2>
              <p style={{ color: '#6b7280', marginTop: 0, fontSize: '0.9rem' }}>Check each row, then apply. Rows with a warning are skipped; you can allocate those by hand with "Allocate seats" on the card.</p>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead><tr style={{ background: '#f9fafb', borderBottom: '2px solid #2B4C7E' }}>
                    {['Company', 'Seats', 'Matched booking(s)', 'Result'].map(h => <th key={h} style={{ padding: '0.5rem', textAlign: 'left', color: '#2B4C7E' }}>{h}</th>)}
                  </tr></thead>
                  <tbody>{plan.map(p => (
                    <tr key={p.company} style={{ borderBottom: '1px solid #e5e7eb', verticalAlign: 'top' }}>
                      <td style={{ padding: '0.5rem', color: '#1f2937', fontWeight: '600' }}>{p.company}</td>
                      <td style={{ padding: '0.5rem', color: '#374151' }}>{p.seats.join(', ')}</td>
                      <td style={{ padding: '0.5rem', color: '#6b7280' }}>{p.recs.length ? p.recs.map(r => `${r.id} (${r.company})`).join(', ') : '—'}</td>
                      <td style={{ padding: '0.5rem', color: p.problem ? '#b45309' : p.already ? '#6b7280' : '#059669', fontWeight: '600' }}>{p.problem ? `⚠ ${p.problem}` : p.already ? 'Already assigned' : 'Will assign'}</td>
                    </tr>))}</tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.25rem' }}>
                <button disabled={!ready} onClick={applyInitialSeats} style={{ ...btn, flex: 1, opacity: ready ? 1 : 0.5 }}>Apply to {ready} company row(s)</button>
                <button onClick={() => setInitSeatModal(false)} style={{ ...btn, flex: 1, background: '#e5e7eb', color: '#1f2937' }}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      {hallPay && (() => {
        const m = hallPay;
        const amount = parseFloat(m.amount) || 0;
        const disc = Math.max(parseFloat(m.discount) || 0, 0);
        const taxable = taxableFromGross(amount);
        const sugg = amount > 0 && smartCardOk(m.b) ? r2(taxable * AGREEMENT.SMARTCARD_PCT / (100 - AGREEMENT.SMARTCARD_PCT)) : 0;
        const lab = { display: 'block', margin: '0.7rem 0 0.25rem', color: '#6b7280', fontSize: '0.85rem' };
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div style={{ background: 'white', borderRadius: '12px', padding: '1.5rem', maxWidth: '540px', width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ margin: '0 0 0.25rem', color: '#2B4C7E' }}>Hall booking payment — {m.b.id}</h3>
              <p style={{ margin: 0, color: '#6b7280', fontSize: '0.88rem' }}>{m.b.organization} · {m.b.hallName} · {m.b.date}</p>
              <div style={{ margin: '0.6rem 0 0', padding: '0.5rem 0.8rem', borderRadius: '8px', fontSize: '0.88rem', background: smartCardOk(m.b) ? 'rgba(5,150,105,0.1)' : '#f3f4f6', color: smartCardOk(m.b) ? '#047857' : '#6b7280' }}>
                {!hasSmartCard(m.b) ? 'No Smart Card on this booking: no concession.' : smartCardOk(m.b) ? `Smart Card ${m.b.smartCard}: DPIIT startup, ${AGREEMENT.SMARTCARD_PCT}% concession applies.` : smartCardNonDpiit(m.b) ? `Smart Card ${m.b.smartCard}: non-DPIIT startup, no concession.` : `Smart Card ${m.b.smartCard} is not verified, so no concession is applied.`}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
                <div><label style={lab}>Amount received, incl. GST (₹)</label><input type="number" min="0" value={m.amount} onChange={e => setHallPay({ ...m, amount: e.target.value })} style={inp} /></div>
                <div><label style={lab}>Payment date</label><DateInput  max={todayIso()} value={m.paidOn} onChange={e => setHallPay({ ...m, paidOn: e.target.value })} style={inp} /></div>
                <div><label style={lab}>Mode</label><input type="text" value={m.mode} onChange={e => setHallPay({ ...m, mode: e.target.value })} style={inp} /></div>
                <div><label style={lab}>Bank / UPI reference no.</label><input type="text" value={m.reference} onChange={e => setHallPay({ ...m, reference: e.target.value })} style={inp} /></div>
              </div>
              <label style={lab}>Smart Card discount included (₹, before GST)</label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="number" min="0" value={m.discount} onChange={e => setHallPay({ ...m, discount: e.target.value })} placeholder="0" style={{ ...inp, maxWidth: '12rem' }} />
                {sugg > 0 && <button type="button" onClick={() => setHallPay({ ...m, discount: sugg })} style={{ padding: '0.4rem 0.8rem', background: 'rgba(147,197,253,0.2)', color: '#2B4C7E', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Use {AGREEMENT.SMARTCARD_PCT}% (₹{money(sugg)})</button>}
              </div>
              {amount > 0 && <p style={{ margin: '0.6rem 0 0', color: '#1f2937', fontSize: '0.9rem' }}>Charge ₹{money(taxable + disc)}{disc > 0 ? ` − discount ₹${money(disc)}` : ''} = taxable ₹{money(taxable)} + GST ₹{money(amount - taxable)} → <strong>₹{money(amount)}</strong></p>}
              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button disabled={m.busy} onClick={confirmHallPay} style={{ flex: 1, padding: '0.7rem', background: 'rgba(13,140,79,0.12)', color: '#059669', border: '2px solid #059669', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>{m.busy ? 'Saving…' : 'Save payment'}</button>
                <button disabled={m.busy} onClick={() => setHallPay(null)} style={{ flex: 1, padding: '0.7rem', background: '#e5e7eb', color: '#1f2937', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
              </div>
            </div>
          </div>
        );
      })()}

      {invModal && (() => {
        const m = invModal;
        const proforma = m.docType === 'proforma';
        const amt = parseFloat(m.amount) || 0;
        const disc = Math.min(Math.max(parseFloat(m.discount) || 0, 0), amt);
        const t = taxFor(amt - disc, m.gstin);
        const lab = { display: 'block', margin: '0.7rem 0 0.25rem', color: '#6b7280', fontSize: '0.85rem' };
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div style={{ background: 'white', borderRadius: '12px', padding: '1.5rem', maxWidth: '560px', width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ margin: '0 0 0.25rem', color: '#2B4C7E' }}>{proforma ? 'Proforma invoice' : 'Generate invoice'} — {m.b.id}</h3>
              <p style={{ margin: 0, color: '#6b7280', fontSize: '0.88rem' }}>The number is given automatically. The PDF is emailed to {m.b.email || 'the registered email'} (copy to admin) and can also be downloaded with the Booking ID.{proforma ? ' A proforma invoice is not a tax invoice; it is for approval before payment.' : ''}</p>
              <label style={lab}>Bill to (name)</label>
              <input type="text" value={m.name} onChange={e => setInvModal({ ...m, name: e.target.value })} style={inp} />
              <label style={lab}>Address</label>
              <textarea value={m.address} onChange={e => setInvModal({ ...m, address: e.target.value })} style={{ ...inp, minHeight: '60px' }} />
              <label style={lab}>GSTIN (optional)</label>
              <input type="text" maxLength="15" value={m.gstin} onChange={e => setInvModal({ ...m, gstin: e.target.value.toUpperCase() })} style={inp} />
              <label style={lab}>Particulars (heading)</label>
              <input type="text" value={m.title} onChange={e => setInvModal({ ...m, title: e.target.value })} style={inp} />
              <label style={lab}>Details (one line each)</label>
              <textarea value={m.details} onChange={e => setInvModal({ ...m, details: e.target.value })} style={{ ...inp, minHeight: '80px' }} />
              {!proforma && <>
                <label style={lab}>Payment reference(s) - optional, shown on the invoice (comma-separated if paid in parts)</label>
                <input type="text" value={m.payRef || ''} onChange={e => setInvModal({ ...m, payRef: e.target.value })} style={inp} />
              </>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
                <div><label style={lab}>Charge before discount & GST (₹)</label>
                  <input type="number" min="0" value={m.amount} onChange={e => setInvModal({ ...m, amount: e.target.value })} style={inp} /></div>
                <div><label style={lab}>Smart Card / other discount (₹)</label>
                  <input type="number" min="0" value={m.discount} onChange={e => setInvModal({ ...m, discount: e.target.value })} style={inp} placeholder="0" /></div>
                {proforma && <div><label style={lab}>Due date</label>
                  <DateInput  value={m.dueDate} onChange={e => setInvModal({ ...m, dueDate: e.target.value })} style={inp} /></div>}
              </div>
              {amt > 0 && <p style={{ margin: '0.6rem 0 0', color: '#1f2937', fontSize: '0.9rem' }}>
                {disc > 0 ? `Less discount ₹${money(disc)} → taxable ₹${money(amt - disc)}. ` : ''}{t.igst ? `IGST 18%: ₹${money(t.igst)}` : `CGST 9%: ₹${money(t.cgst)} + SGST 9%: ₹${money(t.sgst)}`} → <strong>Total ₹{money(t.total)}</strong></p>}
              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button disabled={m.busy} onClick={confirmInvoiceModal} style={{ flex: 1, padding: '0.7rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: '2px solid #2B4C7E', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>{m.busy ? 'Generating…' : proforma ? 'Generate & email proforma' : 'Generate & send invoice'}</button>
                <button disabled={m.busy} onClick={() => setInvModal(null)} style={{ flex: 1, padding: '0.7rem', background: '#e5e7eb', color: '#1f2937', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
              </div>
            </div>
          </div>
        );
      })()}

      {swapModal && (() => {
        const { b: sb, toId, why, notify } = swapModal;
        const choices = swapChoices(sb);
        const hubsList = hubOf ? [hubOf] : DISTRICTS.filter(d => choices.some(h => hallDistrict(h) === d));
        const list = choices.filter(h => hallDistrict(h) === swapModal.hub);
        const clash = toId ? hallClashes(sb, toId) : [];
        const lab = { display: 'block', margin: '0.75rem 0 0.25rem', color: '#6b7280', fontSize: '0.85rem' };
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div style={{ background: 'white', borderRadius: '12px', padding: '1.5rem', maxWidth: '520px', width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ margin: '0 0 0.25rem', color: '#2B4C7E' }}>Swap hall — {sb.id}</h3>
              <p style={{ margin: '0 0 0.5rem', color: '#6b7280', fontSize: '0.9rem' }}>{sb.organization} · {sb.date} · {sb.start} - {sb.end}<br />Current hall: <strong>{sb.hallName}</strong></p>
              {!hubOf && <><label style={lab}>Hub</label>
                <select value={swapModal.hub} onChange={e => setSwapModal({ ...swapModal, hub: e.target.value, toId: '' })} style={inp}>
                  {hubsList.map(d => <option key={d} value={d}>{d}</option>)}
                </select></>}
              <label style={lab}>New hall</label>
              <select value={toId} onChange={e => setSwapModal({ ...swapModal, toId: e.target.value })} style={inp}>
                <option value="">Select hall</option>
                {list.map(h => <option key={h.id} value={h.id}>{hallLabel(h)}{h.avail !== 'available' ? ' (marked unavailable)' : ''}</option>)}
              </select>
              {toId && (clash.length > 0
                ? <div style={{ marginTop: '0.6rem', padding: '0.6rem', background: 'rgba(245,166,35,0.12)', border: '1px solid #F5A623', borderRadius: '8px', color: '#92600a', fontSize: '0.88rem' }}>Already booked at this time: {clash.map(x => `${x.id} (${x.start}-${x.end})`).join(', ')}</div>
                : <div style={{ marginTop: '0.6rem', color: '#059669', fontSize: '0.88rem' }}>No approved booking clashes at this time.</div>)}
              <label style={lab}>Reason (optional)</label>
              <input type="text" value={why} onChange={e => setSwapModal({ ...swapModal, why: e.target.value })} placeholder="e.g. Hall not available, agreed with organizer" style={inp} />
              <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.9rem', color: '#1f2937', fontSize: '0.9rem' }}>
                <input type="checkbox" checked={notify} onChange={e => setSwapModal({ ...swapModal, notify: e.target.checked })} /> Show an email to the organizer for checking before sending
              </label>
              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button onClick={confirmSwap} style={{ flex: 1, padding: '0.7rem', background: 'rgba(45,74,124,0.1)', color: '#2B4C7E', border: '2px solid #2B4C7E', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Swap hall</button>
                <button onClick={() => setSwapModal(null)} style={{ flex: 1, padding: '0.7rem', background: '#e5e7eb', color: '#1f2937', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
              </div>
            </div>
          </div>
        );
      })()}

      {verifyModal && (() => {
        const { rec: vc, payment: vp, isRenewal, problems, from: vFrom, to: vTo, discount: vDisc } = verifyModal;
        const row = (k, v) => <div style={{ display: 'flex', gap: '0.75rem', padding: '0.3rem 0', borderBottom: '1px solid #f3f4f6' }}><span style={{ width: '9rem', color: '#6b7280' }}>{k}</span><strong style={{ color: '#1f2937', wordBreak: 'break-all' }}>{v}</strong></div>;
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div style={{ background: 'white', borderRadius: '12px', padding: '1.5rem', maxWidth: '520px', width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ margin: '0 0 0.25rem', color: '#2B4C7E' }}>Confirm {isRenewal ? 'renewal ' : ''}payment</h3>
              <p style={{ margin: '0 0 1rem', color: '#6b7280', fontSize: '0.9rem' }}>Please check the details against your bank / UPI statement before verifying.</p>
              {row('Company', vc.company || vc.name)}
              {row('Coworking ID', vc.id)}
              <div style={{ padding: '0.5rem 0', borderBottom: '1px solid #f3f4f6' }}>
                <div style={{ color: '#6b7280', marginBottom: '0.3rem' }}>Period this payment covers (editable)</div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <DateInput  max="2100-12-31" value={vFrom} onChange={e => setVerifyModal({ ...verifyModal, from: e.target.value })} style={{ ...inp, padding: '0.4rem' }} />
                  <span>to</span>
                  <DateInput  max="2100-12-31" value={vTo} min={vFrom} onChange={e => setVerifyModal({ ...verifyModal, to: e.target.value })} style={{ ...inp, padding: '0.4rem' }} />
                </div>
                <div style={{ color: '#6b7280', fontSize: '0.8rem', marginTop: '0.3rem' }}>Client said: {vp.periodFrom ? `${formatDate(vp.periodFrom)} to ${formatDate(vp.periodTo)}` : 'not stated'} · Record: {formatDate(isRenewal ? vc.renewal.startDate : vc.startDate)} to {formatDate(isRenewal ? vc.renewal.endDate : vc.endDate)}</div>
              </div>
              {(() => {
                const calc = isRenewal ? { ...vc, seats: vc.renewal.newSeats } : vc;
                const exp = rentDueFor(calc, vFrom, vTo), got = parseFloat(vp.amount) || 0, bal = r2(exp - got);
                return <>
                  {row('Rent due (incl. GST)', `₹${inr(exp)}`)}
                  {row('Received (client says)', `₹${inr(got)}`)}
                  {Math.abs(bal) > 0.5 && <div style={{ margin: '0.4rem 0', padding: '0.5rem 0.75rem', borderRadius: '8px', fontSize: '0.88rem', background: bal > 0 ? 'rgba(245,166,35,0.15)' : 'rgba(147,197,253,0.2)', color: bal > 0 ? '#92600a' : '#2B4C7E' }}>
                    {bal > 0 ? `Short by ₹${inr(bal)}. You can verify as it is, or ask the client for the balance.` : `₹${inr(-bal)} more than the rent due (check the period / seats).`}
                  </div>}
                </>;
              })()}
              {row('Seats', isRenewal ? vc.renewal.newSeats : vc.seats)}
              {isRenewal && row('Cycle', `${vc.cycle || 1} → ${(vc.cycle || 1) + 1}`)}
              {row('Amount', `₹${inr(vp.amount || 0)}`)}
              <div style={{ padding: '0.5rem 0', borderBottom: '1px solid #f3f4f6' }}>
                <div style={{ color: '#6b7280', marginBottom: '0.3rem' }}>Smart Card discount included in this amount (₹, before GST) - shown on the invoice</div>
                <input type="number" min="0" value={vDisc} onChange={e => setVerifyModal({ ...verifyModal, discount: e.target.value })} placeholder="0" style={{ ...inp, padding: '0.4rem', maxWidth: '12rem' }} />
              </div>
              <div style={{ padding: '0.5rem 0', borderBottom: '1px solid #f3f4f6' }}>
                <div style={{ color: '#6b7280', marginBottom: '0.3rem' }}>Mode of payment (editable)</div>
                <input type="text" list="pay-modes" value={verifyModal.mode ?? vp.mode ?? ''} onChange={e => setVerifyModal({ ...verifyModal, mode: e.target.value })} placeholder="e.g. NEFT / UPI / Cash" style={{ ...inp, padding: '0.4rem', maxWidth: '16rem' }} />
                <datalist id="pay-modes">{PAYMENT_MODES.map(m => <option key={m} value={m} />)}</datalist>
              </div>
              {row('Reference no.', vp.reference || '-')}
              {row('Date of payment', vp.paidOn ? formatDate(vp.paidOn) : 'Not given')}
              {row('Submitted', vp.submittedOn ? new Date(vp.submittedOn).toLocaleString() : 'Not recorded (entered by admin)')}
              {problems.length > 0 && (
                <div style={{ marginTop: '1rem', padding: '0.75rem', background: 'rgba(220,38,38,0.08)', border: '1px solid #dc2626', borderRadius: '8px', color: '#991b1b', fontSize: '0.9rem' }}>
                  <strong>⚠ Check this reference number</strong>
                  {problems.map((p, i) => <div key={i} style={{ marginTop: '0.25rem' }}>• {p}</div>)}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', flexWrap: 'wrap' }}>
                <button onClick={() => {
                  if (!vFrom || !vTo || vTo < vFrom) { alert('Please set a valid period for this payment.'); return; }
                  setVerifyModal(null);
                  const dsc = Math.max(parseFloat(vDisc) || 0, 0);
                  const adj = isRenewal ? { ...vc, renewal: { ...vc.renewal, startDate: vFrom, endDate: vTo, payment: { ...(vc.renewal.payment || {}), discount: dsc, mode: (verifyModal.mode ?? vp.mode ?? '').trim() } } } : { ...vc, startDate: vFrom, endDate: vTo, payment: { ...(vc.payment || {}), discount: dsc, mode: (verifyModal.mode ?? vp.mode ?? '').trim() } };
                  verifyPayment(vc.id, null, null, adj);
                }} style={{ flex: 1, padding: '0.7rem', background: problems.length ? 'rgba(245,166,35,0.15)' : 'rgba(13,140,79,0.12)', color: problems.length ? '#92600a' : '#059669', border: `2px solid ${problems.length ? '#F5A623' : '#059669'}`, borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>{problems.length ? 'Verify anyway' : 'Yes, verify'}</button>
                {(() => { const calc = isRenewal ? { ...vc, seats: vc.renewal.newSeats } : vc; const exp = rentDueFor(calc, vFrom, vTo); const got = parseFloat(vp.amount) || 0; return <>
                  {exp - got > 0.5 && <button onClick={() => { setVerifyModal(null); raiseQuery(vc, 'balance', exp, vFrom, vTo); }} style={{ flex: '1 1 100%', padding: '0.6rem', background: 'rgba(245,166,35,0.15)', color: '#92600a', border: '2px solid #F5A623', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Part payment: ask for the balance ₹{inr(exp - got)}</button>}
                  <button onClick={() => { setVerifyModal(null); raiseQuery(vc, 'dispute', exp, vFrom, vTo); }} style={{ flex: '1 1 100%', padding: '0.6rem', background: 'rgba(245,166,35,0.12)', color: '#92600a', border: '1px solid #F5A623', borderRadius: '6px', cursor: 'pointer' }}>Raise a query: does not match the bank credit</button>
                </>; })()}
                <button onClick={() => { setVerifyModal(null); rejectPayment(vc); }} style={{ flex: 1, padding: '0.7rem', background: 'rgba(220,38,38,0.1)', color: '#dc2626', border: '2px solid #dc2626', borderRadius: '6px', cursor: 'pointer', fontWeight: '600' }}>Reject</button>
                <button onClick={() => setVerifyModal(null)} style={{ flex: 1, padding: '0.7rem', background: '#e5e7eb', color: '#1f2937', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
              </div>
            </div>
          </div>
        );
      })()}

      {emailModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '2rem', maxWidth: '600px', width: '90%', maxHeight: '80vh', overflow: 'auto', border: '2px solid #2B4C7E' }}>
            <h2 style={{ color: '#2B4C7E', fontWeight: '700', marginTop: 0 }}>📧 Email Notification</h2>
            
            <div style={{ background: '#f9fafb', padding: '1.5rem', borderRadius: '8px', marginBottom: '1.5rem' }}>
              <p style={{ margin: '0 0 0.5rem', color: '#6b7280' }}><strong style={{ color: '#2B4C7E', fontWeight: '600' }}>To:</strong> {emailModal.to}</p>
              <p style={{ margin: '0 0 1rem', color: '#6b7280' }}><strong style={{ color: '#2B4C7E', fontWeight: '600' }}>Subject:</strong> {emailModal.subject}</p>
              <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: '1rem' }}>
                <p style={{ color: '#1f2937', whiteSpace: 'pre-wrap', margin: 0 }}>{emailModal.body}</p>
              </div>
            </div>

            {mailEnabled && (
              <div style={{ marginBottom: '1rem' }}>
                <button
                  disabled={emailSending}
                  onClick={async () => {
                    if (emailSending) return;
                    setEmailSending(true);
                    const r = await sendAdminEmail(emailModal);
                    setEmailSending(false);
                    if (r.ok) { alert(`✅ Email sent to ${emailModal.to} from ${SENDER_EMAIL}`); setEmailModal(null); }
                    else alert(`Could not send automatically (${r.error}). You can use "Open in Gmail" or copy the text instead.`);
                  }}
                  style={{ ...btn, width: '100%', background: 'linear-gradient(135deg, #2B4C7E 0%, #1e3a5f 100%)', opacity: emailSending ? 0.6 : 1 }}
                >
                  {emailSending ? 'Sending…' : `✉️ Send now from ${SENDER_EMAIL}`}
                </button>
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.8rem', color: '#6b7280' }}>Always goes out from {SENDER_EMAIL}, whichever admin is signed in. The StartupTN signature is added automatically.</p>
              </div>
            )}
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <button 
                onClick={() => {
                  const emailContent = `To: ${emailModal.to}\nSubject: ${emailModal.subject}\n\n${emailModal.body}`;
                  navigator.clipboard.writeText(emailContent).then(() => {
                    alert('✅ Email content copied to clipboard!');
                  });
                }}
                style={{ ...btn, flex: 1, minWidth: '150px' }}
              >
                📋 Copy to Clipboard
              </button>
              
              <button 
                onClick={() => {
                  const gmailUrl = `https://mail.google.com/mail/?authuser=${encodeURIComponent(SENDER_EMAIL)}&view=cm&fs=1&to=${encodeURIComponent(emailModal.to)}&su=${encodeURIComponent(emailModal.subject)}&body=${encodeURIComponent(emailModal.body)}`;
                  window.open(gmailUrl, '_blank');
                }}
                style={{ ...btn, flex: 1, minWidth: '150px', background: 'linear-gradient(135deg, #0d8c4f 0%, #0a6b3d 100%)' }}
              >
                📧 Open in Gmail
              </button>
              
              <button 
                onClick={() => setEmailModal(null)}
                style={{ ...btn, flex: 1, minWidth: '150px', background: '#e5e7eb', color: '#1f2937' }}
              >
                Close
              </button>
            </div>
            
          </div>
        </div>
      )}
    </div>
  </div>
  );
};

export default VisitorManagementSystem;
