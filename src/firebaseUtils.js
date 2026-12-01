// Firebase Database Utilities
import { 
  collection, 
  addDoc, 
  getDocs, 
  doc, 
  updateDoc, 
  deleteDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  writeBatch,
  setDoc,
  getDoc
} from 'firebase/firestore';
import { db } from './firebase';

// Collections
const COLLECTIONS = {
  visitors: 'visitors',
  events: 'events',
  halls: 'halls',
  bookings: 'bookings',
  coworking: 'coworking'
};

// ==================== VISITORS ====================

export const addVisitor = async (visitorData) => {
  try {
    const docRef = await addDoc(collection(db, COLLECTIONS.visitors), {
      ...visitorData,
      createdAt: new Date().toISOString()
    });
    return { id: docRef.id, ...visitorData };
  } catch (error) {
    console.error('Error adding visitor:', error);
    throw error;
  }
};

export const getVisitors = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, COLLECTIONS.visitors));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting visitors:', error);
    throw error;
  }
};

export const updateVisitor = async (firebaseId, visitorData) => {
  try {
    const docRef = doc(db, COLLECTIONS.visitors, firebaseId);
    await updateDoc(docRef, {
      ...visitorData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating visitor:', error);
    throw error;
  }
};

export const deleteVisitor = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, COLLECTIONS.visitors, firebaseId));
  } catch (error) {
    console.error('Error deleting visitor:', error);
    throw error;
  }
};

// ==================== EVENTS ====================

export const addEvent = async (eventData) => {
  try {
    const docRef = await addDoc(collection(db, COLLECTIONS.events), {
      ...eventData,
      registrations: [],
      createdAt: new Date().toISOString()
    });
    return { id: docRef.id, ...eventData };
  } catch (error) {
    console.error('Error adding event:', error);
    throw error;
  }
};

export const getEvents = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, COLLECTIONS.events));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting events:', error);
    throw error;
  }
};

export const updateEvent = async (firebaseId, eventData) => {
  try {
    const docRef = doc(db, COLLECTIONS.events, firebaseId);
    await updateDoc(docRef, {
      ...eventData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating event:', error);
    throw error;
  }
};

export const deleteEvent = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, COLLECTIONS.events, firebaseId));
  } catch (error) {
    console.error('Error deleting event:', error);
    throw error;
  }
};

// ==================== HALLS ====================

export const addHall = async (hallData) => {
  try {
    const docRef = await addDoc(collection(db, COLLECTIONS.halls), {
      ...hallData,
      createdAt: new Date().toISOString()
    });
    return { id: docRef.id, ...hallData };
  } catch (error) {
    console.error('Error adding hall:', error);
    throw error;
  }
};

export const getHalls = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, COLLECTIONS.halls));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting halls:', error);
    throw error;
  }
};

export const updateHall = async (firebaseId, hallData) => {
  try {
    const docRef = doc(db, COLLECTIONS.halls, firebaseId);
    await updateDoc(docRef, {
      ...hallData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating hall:', error);
    throw error;
  }
};

export const deleteHall = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, COLLECTIONS.halls, firebaseId));
  } catch (error) {
    console.error('Error deleting hall:', error);
    throw error;
  }
};

// ==================== BOOKINGS ====================

export const addBooking = async (bookingData) => {
  try {
    const docRef = await addDoc(collection(db, COLLECTIONS.bookings), {
      ...bookingData,
      createdAt: new Date().toISOString()
    });
    return { id: docRef.id, ...bookingData };
  } catch (error) {
    console.error('Error adding booking:', error);
    throw error;
  }
};

export const getBookings = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, COLLECTIONS.bookings));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting bookings:', error);
    throw error;
  }
};

export const updateBooking = async (firebaseId, bookingData) => {
  try {
    const docRef = doc(db, COLLECTIONS.bookings, firebaseId);
    await updateDoc(docRef, {
      ...bookingData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating booking:', error);
    throw error;
  }
};

export const deleteBooking = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, COLLECTIONS.bookings, firebaseId));
  } catch (error) {
    console.error('Error deleting booking:', error);
    throw error;
  }
};

// ==================== COWORKING ====================

export const addCoworking = async (coworkingData) => {
  try {
    const docRef = await addDoc(collection(db, COLLECTIONS.coworking), {
      ...coworkingData,
      createdAt: new Date().toISOString()
    });
    return { id: docRef.id, ...coworkingData };
  } catch (error) {
    console.error('Error adding coworking:', error);
    throw error;
  }
};

export const getCoworking = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, COLLECTIONS.coworking));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting coworking:', error);
    throw error;
  }
};

export const updateCoworking = async (firebaseId, coworkingData) => {
  try {
    const docRef = doc(db, COLLECTIONS.coworking, firebaseId);
    await updateDoc(docRef, {
      ...coworkingData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating coworking:', error);
    throw error;
  }
};

export const deleteCoworking = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, COLLECTIONS.coworking, firebaseId));
  } catch (error) {
    console.error('Error deleting coworking:', error);
    throw error;
  }
};

// ==================== COWORKING MEMBERS ====================

export const addCoworkingMember = async (memberData) => {
  try {
    const docRef = await addDoc(collection(db, 'coworkingMembers'), {
      ...memberData,
      createdAt: new Date().toISOString()
    });
    return { firebaseId: docRef.id, ...memberData };
  } catch (error) {
    console.error('Error adding coworking member:', error);
    throw error;
  }
};

export const getCoworkingMembers = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, 'coworkingMembers'));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting coworking members:', error);
    throw error;
  }
};

export const updateCoworkingMember = async (firebaseId, memberData) => {
  try {
    await updateDoc(doc(db, 'coworkingMembers', firebaseId), {
      ...memberData,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error updating coworking member:', error);
    throw error;
  }
};

export const deleteCoworkingMember = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, 'coworkingMembers', firebaseId));
  } catch (error) {
    console.error('Error deleting coworking member:', error);
    throw error;
  }
};


// ==================== MONTHLY ARCHIVES ====================

export const archiveMonthData = async (month, summaryData) => {
  try {
    const { doc, setDoc } = await import('firebase/firestore');
    const docRef = doc(db, 'monthlyArchive', month);
    await setDoc(docRef, { ...summaryData, createdAt: new Date().toISOString() }, { merge: true });
    return summaryData;
  } catch (error) {
    console.error('Error archiving month data:', error);
    throw error;
  }
};

export const getMonthlyArchives = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, 'monthlyArchive'));
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting monthly archives:', error);
    return [];
  }
};

export const deleteMonthRecords = async (month) => {
  console.log('Records deleted via individual delete calls for month:', month);
};

// ==================== REAL-TIME LISTENERS ====================

export const listenToVisitors = (callback) => {
  const q = collection(db, COLLECTIONS.visitors);
  return onSnapshot(q, (snapshot) => {
    const visitors = snapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
    callback(visitors);
  });
};

export const listenToEvents = (callback) => {
  const q = collection(db, COLLECTIONS.events);
  return onSnapshot(q, (snapshot) => {
    const events = snapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
    callback(events);
  });
};

export const listenToBookings = (callback) => {
  const q = collection(db, COLLECTIONS.bookings);
  return onSnapshot(q, (snapshot) => {
    const bookings = snapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
    callback(bookings);
  });
};

export const listenToCoworking = (callback, onError) => {
  const q = collection(db, COLLECTIONS.coworking);
  return onSnapshot(q, (snapshot) => {
    const coworking = snapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
    callback(coworking);
  }, (err) => { console.error('listenToCoworking:', err); onError && onError(err); });
};

// ==================== QUERY HELPERS ====================

export const getBookingsByHallAndDate = async (hallId, date) => {
  try {
    const q = query(
      collection(db, COLLECTIONS.bookings),
      where('hallId', '==', hallId),
      where('date', '==', date),
      where('status', '==', 'approved')
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error querying bookings:', error);
    throw error;
  }
};

export const getUpcomingEvents = async () => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const q = query(
      collection(db, COLLECTIONS.events),
      where('date', '>=', today),
      orderBy('date', 'asc')
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting upcoming events:', error);
    throw error;
  }
};
// ==================== FEEDBACK ====================

export const addFeedback = async (feedbackData) => {
  try {
    const docRef = await addDoc(collection(db, 'feedback'), {
      ...feedbackData,
      createdAt: new Date().toISOString()
    });
    return { firebaseId: docRef.id, ...feedbackData };
  } catch (error) {
    console.error('Error adding feedback:', error);
    throw error;
  }
};

export const getFeedback = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, 'feedback'));
    return querySnapshot.docs.map(doc => ({
      firebaseId: doc.id,
      ...doc.data()
    }));
  } catch (error) {
    console.error('Error getting feedback:', error);
    throw error;
  }
};

export const deleteFeedback = async (firebaseId) => {
  try {
    await deleteDoc(doc(db, 'feedback', firebaseId));
  } catch (error) {
    console.error('Error deleting feedback:', error);
    throw error;
  }
};

export const listenToFeedback = (callback, onError) => {
  return onSnapshot(collection(db, 'feedback'), (snapshot) => {
    callback(snapshot.docs.map(doc => ({ firebaseId: doc.id, ...doc.data() })));
  }, (err) => { console.error('listenToFeedback:', err); onError && onError(err); });
};


// ==================== HUB MANAGERS ====================
// One document per manager, id = login e-mail (lower case). A manager can work on their own hub only.
const hmId = (email) => String(email || '').trim().toLowerCase();

// null when the e-mail is not a hub manager (= full admin); throws when it cannot be checked
export const getHubManager = async (email) => {
  const snap = await getDoc(doc(db, 'hubManagers', hmId(email)));
  return snap.exists() ? { email: snap.id, ...snap.data() } : null;
};

export const getHubManagers = async () => {
  const snap = await getDocs(collection(db, 'hubManagers'));
  return snap.docs.map(d => ({ email: d.id, ...d.data() }));
};

export const saveHubManager = async ({ email, name, hub }) => {
  await setDoc(doc(db, 'hubManagers', hmId(email)), { name: name || '', hub, updatedOn: new Date().toISOString() });
};

export const deleteHubManager = async (email) => {
  await deleteDoc(doc(db, 'hubManagers', hmId(email)));
};
