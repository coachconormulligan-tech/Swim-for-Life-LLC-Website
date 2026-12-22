// Everything that reads or writes bookings in Firestore. No UI in here.
//
//   swimSlots/{dateKey_time}                    public. Says a date+time is taken, nothing more.
//   swimFamilies/{familyId}/swimBookings/{id}   private. One document per lesson.
//
// familyId is a long random string that acts like a password: whoever has it can read that
// family's lessons. It is kept on the parent's device and sent in their confirmation email.
// The access rules are in firestore.rules.
//
// In the app, lessons are held as { booked, cancelled }:
//   booked     { [dateKey]: [lesson, ...] }   dateKey is year-month-day with month counted from 0
//   cancelled  Set of `${dateKey}-${time}`
var SwimBookings = (function () {
    const SLOTS = 'swimSlots';
    const FAMILIES = 'swimFamilies';
    const BOOKINGS = 'swimBookings';
    const STORAGE_KEY = 'swimForLifeFamilies';
    const MAX_WRITES = 400; // Firestore allows 500 per save
    // Added to lessons while they're in the app; never stored.
    const APP_ONLY_FIELDS = ['id', 'familyId', 'date', 'isCancelled', 'isPaid'];

    const randomId = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
    const newFamilyId = () => randomId(24);
    const slotId = (dateKey, time) => `${dateKey}_${time}`;
    const isoDay = (dateKey) => {
        const [y, m, d] = dateKey.split('-').map(Number);
        return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    const todayIso = () => { const t = new Date(); return isoDay(`${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`); };
    const now = () => firebase.firestore.FieldValue.serverTimestamp();
    const slotRef = (db, id) => db.collection(SLOTS).doc(id);
    const bookingRef = (db, familyId, id) => db.collection(FAMILIES).doc(familyId).collection(BOOKINGS).doc(id);
    const slotData = (dateKey, time) => ({ dateKey, time, day: isoDay(dateKey), createdAt: now() });

    const storedLesson = (lesson, dateKey, cancelled) => {
        const data = { ...lesson, dateKey, cancelled };
        APP_ONLY_FIELDS.forEach(f => delete data[f]);
        Object.keys(data).forEach(k => { if (data[k] === undefined) delete data[k]; });
        return data;
    };

    class SlotTakenError extends Error {
        constructor(slots) { super('Slot already taken'); this.name = 'SlotTakenError'; this.slots = slots; }
    }

    // ---- This device's families -------------------------------------------------------
    const rememberedFamilies = () => {
        try {
            const ids = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
            return Array.isArray(ids) ? ids.filter(id => /^[0-9a-f]{32,}$/.test(id)) : [];
        } catch (e) { return []; }
    };
    const rememberFamily = (id) => {
        const ids = [id, ...rememberedFamilies().filter(x => x !== id)].slice(0, 5);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ids)); } catch (e) { /* private browsing */ }
        return ids;
    };
    const forgetFamilies = () => { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* private browsing */ } };
    // The id goes after a # so it never reaches a web server or its logs.
    const familyLink = (id) => `https://swimforlifellc.com/#family=${id}`;
    const familyFromLink = (hash) => { const m = /^#family=([0-9a-f]{32,})$/.exec(hash || ''); return m ? m[1] : null; };

    // ---- Reading ----------------------------------------------------------------------
    // If a cancelled lesson's time was booked again, only the newer, active lesson is shown.
    const indexLessons = (lessons) => {
        const bySlot = {};
        lessons.forEach(l => { const k = `${l.dateKey}-${l.time}`; (bySlot[k] = bySlot[k] || []).push(l); });
        const booked = {}, cancelled = new Set();
        const age = (l) => (l.createdAt && l.createdAt.toMillis ? l.createdAt.toMillis() : 0);
        Object.entries(bySlot).forEach(([key, all]) => {
            let shown = all.filter(l => !l.cancelled);
            if (shown.length === 0) {
                shown = [all.reduce((a, b) => (age(b) >= age(a) ? b : a))];
                cancelled.add(key);
            }
            shown.forEach(({ cancelled: _c, dateKey, ...lesson }) => { (booked[dateKey] = booked[dateKey] || []).push(lesson); });
        });
        return { booked, cancelled };
    };
    const fromSnapshot = (snap) => snap.docs.map(d => ({ ...d.data(), id: d.id, familyId: d.ref.parent.parent.id }));

    const watchSlots = (db, onData, onError) =>
        db.collection(SLOTS).where('day', '>=', todayIso()).onSnapshot(snap => {
            const booked = {};
            snap.docs.forEach(d => { const { dateKey, time } = d.data(); (booked[dateKey] = booked[dateKey] || []).push({ time }); });
            onData({ booked, cancelled: new Set() });
        }, onError);
    const watchAllLessons = (db, onData, onError) =>
        db.collectionGroup(BOOKINGS).onSnapshot(snap => onData(indexLessons(fromSnapshot(snap))), onError);
    const watchFamily = (db, familyId, onData, onError) =>
        db.collection(FAMILIES).doc(familyId).collection(BOOKINGS).onSnapshot(snap => onData(fromSnapshot(snap)), onError);

    // ---- Customer bookings ------------------------------------------------------------
    // Books every entry or none of them. Resolves only once the server has saved them.
    // Throws SlotTakenError if someone else already has one of the times.
    const createBookings = async (db, familyId, entries) => {
        const slots = entries.map(e => slotRef(db, slotId(e.dateKey, e.lesson.time)));
        const ids = entries.map(() => randomId(10));
        const takenAmong = (docs) => docs.filter(d => d.exists).map(d => d.data());
        try {
            await db.runTransaction(async tx => {
                const taken = takenAmong(await Promise.all(slots.map(s => tx.get(s))));
                if (taken.length) throw new SlotTakenError(taken);
                entries.forEach((e, i) => {
                    tx.set(slots[i], slotData(e.dateKey, e.lesson.time));
                    tx.set(bookingRef(db, familyId, ids[i]), { ...storedLesson(e.lesson, e.dateKey, false), createdAt: now() });
                });
            });
        } catch (e) {
            // Losing a photo finish shows up as a generic Firestore error, so look again.
            // A dropped connection can also hide a save that worked: if so, that's a success.
            if (!(e instanceof SlotTakenError)) {
                const saved = await bookingRef(db, familyId, ids[0]).get({ source: 'server' }).catch(() => null);
                if (saved && saved.exists) return;
            } else throw e;
            const taken = takenAmong(await Promise.all(slots.map(s => s.get({ source: 'server' }))).catch(() => []));
            if (taken.length) throw new SlotTakenError(taken);
            throw e;
        }
    };

    // ---- Admin changes ----------------------------------------------------------------
    const flatten = ({ booked, cancelled }) => {
        const byId = new Map(), slots = new Map();
        Object.entries(booked).forEach(([dateKey, lessons]) => lessons.forEach(lesson => {
            const isCancelled = cancelled.has(`${dateKey}-${lesson.time}`);
            byId.set(lesson.id, { familyId: lesson.familyId, data: storedLesson(lesson, dateKey, isCancelled) });
            if (!isCancelled) slots.set(slotId(dateKey, lesson.time), { dateKey, time: lesson.time });
        }));
        return { byId, slots };
    };

    // Gives lessons the admin just added an id, and files them with that parent's other lessons.
    const withIds = (booked) => {
        const familyByEmail = {};
        const emailOf = (l) => (l.email || '').toLowerCase().trim();
        Object.values(booked).forEach(ls => ls.forEach(l => { if (l.familyId && emailOf(l)) familyByEmail[emailOf(l)] = l.familyId; }));
        const result = {};
        Object.entries(booked).forEach(([dateKey, ls]) => {
            result[dateKey] = ls.map(l => (l.id ? l : { ...l, id: randomId(10), familyId: familyByEmail[emailOf(l)] || newFamilyId(), createdAt: firebase.firestore.Timestamp.now() }));
        });
        return result;
    };

    // Saves only what differs between two { booked, cancelled } states, so a booking that
    // came in while the admin was working is never overwritten or removed.
    const saveChanges = async (db, before, after) => {
        const prev = flatten(before), next = flatten(after);
        const taking = [...next.slots].filter(([id]) => !prev.slots.has(id));
        const freeing = [...prev.slots.keys()].filter(id => !next.slots.has(id));
        const writes = [];
        taking.forEach(([id, s]) => writes.push(w => w.set(slotRef(db, id), slotData(s.dateKey, s.time))));
        freeing.forEach(id => writes.push(w => w.delete(slotRef(db, id))));
        prev.byId.forEach((l, id) => { if (!next.byId.has(id)) writes.push(w => w.delete(bookingRef(db, l.familyId, id))); });
        next.byId.forEach((l, id) => {
            const old = prev.byId.get(id);
            if (!old || JSON.stringify(old.data) !== JSON.stringify(l.data)) writes.push(w => w.set(bookingRef(db, l.familyId, id), l.data));
        });
        if (!writes.length) return;
        await db.runTransaction(async tx => {
            const found = await Promise.all(taking.map(([id]) => tx.get(slotRef(db, id))));
            const taken = found.filter(d => d.exists).map(d => d.data());
            if (taken.length) throw new SlotTakenError(taken);
            writes.slice(0, MAX_WRITES).forEach(write => write(tx));
        });
        await commitInBatches(db, writes.slice(MAX_WRITES));
    };

    const commitInBatches = async (db, writes) => {
        for (let i = 0; i < writes.length; i += MAX_WRITES) {
            const batch = db.batch();
            writes.slice(i, i + MAX_WRITES).forEach(write => write(batch));
            await batch.commit();
        }
    };

    const deleteAll = async (db) => {
        const [slots, lessons] = await Promise.all([db.collection(SLOTS).get(), db.collectionGroup(BOOKINGS).get()]);
        await commitInBatches(db, [...slots.docs, ...lessons.docs].map(d => w => w.delete(d.ref)));
    };

    // ---- Backup and one-time move -----------------------------------------------------
    const getBackup = async (db) => {
        const [docs, lessons] = await Promise.all([db.collection('swimLessons').get({ source: 'server' }), db.collectionGroup(BOOKINGS).get({ source: 'server' })]);
        const settings = {};
        docs.docs.forEach(d => { settings[d.id] = d.data(); });
        return { savedAt: new Date().toISOString(), swimLessons: settings, bookings: fromSnapshot(lessons) };
    };

    // Copies bookings out of the old all-in-one `lessons` document, then opens online booking.
    // The old document is left in place. Safe to run again if it stops partway: ids are
    // recorded before anything is copied, so a second run writes the same documents.
    const moveOldBookings = async (db) => {
        const col = db.collection('swimLessons');
        const read = (id) => col.doc(id).get({ source: 'server' });
        const [status, oldLessons, oldCancelled, progress] = await Promise.all(['bookingStatus', 'lessons', 'cancelled', 'moveProgress'].map(read));
        if (status.exists && status.data().open) throw new Error('Bookings have already been moved.');
        const booked = (oldLessons.exists && oldLessons.data().data) || {};
        const cancelled = new Set((oldCancelled.exists && oldCancelled.data().data) || []);
        const families = (progress.exists && progress.data().families) || {};
        const items = [];
        Object.entries(booked).forEach(([dateKey, lessons]) => (lessons || []).forEach((lesson, i) => {
            const owner = (lesson.email || lesson.swimmer1Name || 'unknown').toLowerCase().trim();
            families[owner] = families[owner] || newFamilyId();
            items.push({ id: `old-${dateKey}-${lesson.time.replace(/\W/g, '')}-${i}`, familyId: families[owner], dateKey, lesson, cancelled: cancelled.has(`${dateKey}-${lesson.time}`) });
        }));
        await col.doc('moveProgress').set({ families });

        const slots = new Map();
        const writes = items.map(it => {
            if (!it.cancelled) slots.set(slotId(it.dateKey, it.lesson.time), it);
            const data = { createdAt: firebase.firestore.Timestamp.fromMillis(0), ...storedLesson(it.lesson, it.dateKey, it.cancelled) };
            return w => w.set(bookingRef(db, it.familyId, it.id), data);
        });
        slots.forEach((it, id) => writes.push(w => w.set(slotRef(db, id), slotData(it.dateKey, it.lesson.time))));
        await commitInBatches(db, writes);

        const [savedLessons, savedSlots] = await Promise.all([db.collectionGroup(BOOKINGS).get({ source: 'server' }), db.collection(SLOTS).get({ source: 'server' })]);
        const lessonIds = new Set(savedLessons.docs.map(d => d.id)), slotIds = new Set(savedSlots.docs.map(d => d.id));
        if (!items.every(it => lessonIds.has(it.id)) || ![...slots.keys()].every(id => slotIds.has(id))) {
            throw new Error('Some bookings did not copy. Nothing was removed; please try again.');
        }
        await col.doc('bookingStatus').set({ open: true });
        return { lessons: items.length };
    };

    return {
        SlotTakenError, newFamilyId, rememberedFamilies, rememberFamily, forgetFamilies, familyLink, familyFromLink,
        indexLessons, watchSlots, watchAllLessons, watchFamily, createBookings, withIds, saveChanges, deleteAll, getBackup, moveOldBookings
    };
})();
