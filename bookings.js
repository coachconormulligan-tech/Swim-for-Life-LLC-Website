// Everything that reads or writes bookings in Firestore. No UI in here.
//
//   swimSlots/{dateKey_time}                    public. Says a date+time is taken, and for which pool so
//                                               the rules can check that the pool offers it.
//   swimSlotOwners/{dateKey_time}               private. Which booking holds that slot, so the rules
//                                               can let a family free its own slots and no others.
//   swimFamilies/{familyId}/swimBookings/{id}   private. One document per lesson.
//   swimFamilies/{familyId}                     private. { linked: [familyId] }, only when Coach Conor
//                                               has connected this private page to others.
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
    const OWNERS = 'swimSlotOwners';
    const FAMILIES = 'swimFamilies';
    const BOOKINGS = 'swimBookings';
    const STORAGE_KEY = 'swimForLifeFamilies';
    const MAX_WRITES = 240; // Firestore allows 500 per save, and taking or freeing a slot uses two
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
    // Take or free a slot, keeping its owner record in step. `w` is a transaction or batch.
    const takeSlot = (db, w, dateKey, time, poolId, familyId, bookingId) => {
        w.set(slotRef(db, slotId(dateKey, time)), slotData(dateKey, time, poolId));
        setOwner(db, w, slotId(dateKey, time), familyId, bookingId);
    };
    const freeSlot = (db, w, id) => { w.delete(slotRef(db, id)); w.delete(db.collection(OWNERS).doc(id)); };
    const setOwner = (db, w, id, familyId, bookingId) => w.set(db.collection(OWNERS).doc(id), { familyId, bookingId });
    const slotData = (dateKey, time, poolId) => ({ dateKey, time, day: isoDay(dateKey), poolId: poolId || '', createdAt: now() });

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
    const familyPath = (id) => (id ? `?lessons#family=${id}` : '?lessons');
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
    // ---- Connected private pages. Links are { familyId: [the other familyIds it shows] }.
    const linkedIn = (doc) => (doc.exists && doc.data().linked) || [];
    const watchLinks = (db, familyId, onData, onError) =>
        db.collection(FAMILIES).doc(familyId).onSnapshot(doc => onData(linkedIn(doc)), onError);
    const watchAllLinks = (db, onData, onError) =>
        db.collection(FAMILIES).onSnapshot(snap => onData(Object.fromEntries(snap.docs.map(d => [d.id, d.data().linked || []]))), onError);
    // The links with some pages disconnected from everything, then `group` connected together.
    const relink = (links, remove, group) => {
        const gone = new Set([...remove, ...group]), next = {};
        Object.entries(links).forEach(([id, others]) => {
            const left = others.filter(x => !gone.has(x));
            if (!gone.has(id) && left.length) next[id] = left;
        });
        if (group.length > 1) group.forEach(id => { next[id] = group.filter(x => x !== id); });
        return next;
    };
    // Saves Coach Conor's family marks and the links that go with them, all or nothing.
    const saveFamilies = async (db, marks, before, after) => {
        const batch = db.batch();
        batch.set(db.collection('swimLessons').doc('families'), { data: marks });
        new Set([...Object.keys(before), ...Object.keys(after)]).forEach(id => {
            if (same(before[id], after[id])) return;
            const ref = db.collection(FAMILIES).doc(id);
            after[id] ? batch.set(ref, { linked: after[id] }) : batch.delete(ref);
        });
        await batch.commit();
    };

    // ---- Customer bookings ------------------------------------------------------------
    // Books every entry or none of them. Resolves only once the server has saved them.
    // Returns the lessons with their ids. Throws SlotTakenError if someone else already has one of
    // the times.
    const createBookings = async (db, familyId, entries) => {
        const slots = entries.map(e => slotRef(db, slotId(e.dateKey, e.lesson.time)));
        const ids = entries.map(() => randomId(10));
        const booked = entries.map((e, i) => ({ ...e.lesson, dateKey: e.dateKey, id: ids[i], familyId }));
        const takenAmong = (docs) => docs.filter(d => d.exists).map(d => d.data());
        try {
            await db.runTransaction(async tx => {
                const taken = takenAmong(await Promise.all(slots.map(s => tx.get(s))));
                if (taken.length) throw new SlotTakenError(taken);
                entries.forEach((e, i) => {
                    takeSlot(db, tx, e.dateKey, e.lesson.time, e.lesson.poolId, familyId, ids[i]);
                    tx.set(bookingRef(db, familyId, ids[i]), { ...storedLesson(e.lesson, e.dateKey, false), createdAt: now() });
                });
            });
        } catch (e) {
            // Losing a photo finish shows up as a generic Firestore error, so look again.
            // A dropped connection can also hide a save that worked: if so, that's a success.
            if (!(e instanceof SlotTakenError)) {
                const saved = await bookingRef(db, familyId, ids[0]).get({ source: 'server' }).catch(() => null);
                if (saved && saved.exists) return booked;
            } else throw e;
            const taken = takenAmong(await Promise.all(slots.map(s => s.get({ source: 'server' }))).catch(() => []));
            if (taken.length) throw new SlotTakenError(taken);
            throw e;
        }
        return booked;
    };

    // Lessons can be changed online until 24 hours before they start. Pool time is Eastern;
    // this matches lessonStart() in firestore.rules, which has the final say.
    const lessonStart = (dateKey, time) => {
        const [y, m, d] = dateKey.split('-').map(Number);
        const [clock, half] = time.split(' ');
        const [h, min] = clock.split(':').map(Number);
        return Date.UTC(y, m, d, h % 12 + (half === 'PM' ? 12 : 0) + 4, min);
    };
    const isUpcoming = (dateKey, time) => lessonStart(dateKey, time) > Date.now();
    const canChangeOnline = (dateKey, time) => lessonStart(dateKey, time) > Date.now() + 24 * 60 * 60 * 1000;

    // A family moving or cancelling its own lesson. The old time is freed in the same save.
    // `lesson` needs id, familyId, dateKey and time; `to` is { dateKey, time }, or null to cancel.
    const changeLesson = async (db, lesson, to) => {
        const ref = bookingRef(db, lesson.familyId, lesson.id);
        const oldSlot = slotId(lesson.dateKey, lesson.time);
        const newSlot = to && slotRef(db, slotId(to.dateKey, to.time));
        const isDone = (d) => d && d.exists && (to ? d.data().dateKey === to.dateKey && d.data().time === to.time : d.data().cancelled);
        try {
            await db.runTransaction(async tx => {
                const [current, target] = await Promise.all([tx.get(ref), newSlot ? tx.get(newSlot) : null]);
                const c = current.exists && current.data();
                if (!c || c.cancelled || slotId(c.dateKey, c.time) !== oldSlot) throw new Error('This lesson has already changed');
                if (target && target.exists) throw new SlotTakenError([target.data()]);
                freeSlot(db, tx, oldSlot);
                if (to) {
                    takeSlot(db, tx, to.dateKey, to.time, c.poolId, lesson.familyId, lesson.id);
                    tx.update(ref, { dateKey: to.dateKey, time: to.time, movedFrom: oldSlot, changedAt: now() });
                } else {
                    tx.update(ref, { cancelled: true, cancelledBy: 'family', changedAt: now() });
                }
            });
        } catch (e) {
            // As in createBookings: a lost connection can hide a success, and losing a race
            // for the new time shows up as a generic error.
            if (e instanceof SlotTakenError) throw e;
            if (isDone(await ref.get({ source: 'server' }).catch(() => null))) return;
            const target = newSlot && await newSlot.get({ source: 'server' }).catch(() => null);
            if (target && target.exists) throw new SlotTakenError([target.data()]);
            throw e;
        }
    };

    // Which of these slots ({ dateKey, time }) are booked right now, according to the server.
    const findTaken = async (db, slots) => {
        const docs = await Promise.all(slots.map(s => slotRef(db, slotId(s.dateKey, s.time)).get({ source: 'server' })));
        return slots.filter((s, i) => docs[i].exists);
    };

    // ---- Admin changes ----------------------------------------------------------------
    const flatten = ({ booked, cancelled }) => {
        const byId = new Map(), slots = new Map();
        Object.entries(booked).forEach(([dateKey, lessons]) => lessons.forEach(lesson => {
            const isCancelled = cancelled.has(`${dateKey}-${lesson.time}`);
            const data = storedLesson(lesson, dateKey, isCancelled);
            if (!isCancelled) delete data.cancelledBy;
            byId.set(lesson.id, { familyId: lesson.familyId, data });
            if (!isCancelled) slots.set(slotId(dateKey, lesson.time), { dateKey, time: lesson.time, familyId: lesson.familyId, bookingId: lesson.id });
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

    // The admin's changes are collected in a draft and saved together by saveDraft. A draft is a
    // Map of lesson id -> { familyId, before, after, ...extra }, where `before` and `after` are
    // the lesson as stored; null before if it is new, null after if it is being removed.
    const stable = (value) => JSON.stringify(value, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
    const same = (a, b) => stable(a) === stable(b);
    const activeSlot = (data) => (data && !data.cancelled ? slotId(data.dateKey, data.time) : null);

    // The schedule with a draft's changes in it.
    const applyDraft = (schedule, draft) => {
        if (draft.size === 0) return schedule;
        const { byId } = flatten(schedule);
        draft.forEach(({ familyId, after }, id) => { after ? byId.set(id, { familyId, data: after }) : byId.delete(id); });
        return indexLessons([...byId].map(([id, l]) => ({ ...l.data, id, familyId: l.familyId })));
    };

    // Adds to a draft whatever differs between two { booked, cancelled } states. `extra` is kept
    // with each changed lesson. Returns the new draft, or throws SlotTakenError if a change
    // puts two lessons at the same time.
    const addToDraft = (draft, before, after, extra) => {
        const prev = flatten(before).byId, next = flatten(after).byId, result = new Map(draft);
        const holders = {};
        next.forEach((l, id) => { const s = activeSlot(l.data); if (s) (holders[s] = holders[s] || []).push(id); });
        new Set([...prev.keys(), ...next.keys()]).forEach(id => {
            const was = prev.get(id), is = next.get(id);
            if (was && is && same(was.data, is.data)) return;
            // A cancelled lesson whose time is used again only drops out of sight.
            if (!is && was.data.cancelled && holders[slotId(was.data.dateKey, was.data.time)]) return;
            const slot = is && activeSlot(is.data);
            if (slot && slot !== (was && activeSlot(was.data)) && holders[slot].length > 1) throw new SlotTakenError([is.data]);
            const earlier = draft.get(id);
            const change = { ...earlier, ...extra, familyId: (is || was).familyId, before: earlier ? earlier.before : was ? was.data : null, after: is ? is.data : null, taken: false };
            // Nothing to save if it is back as it was, or was added and then cancelled
            const pointless = same(change.before, change.after) || (!change.before && change.after.cancelled);
            pointless ? result.delete(id) : result.set(id, change);
        });
        return result;
    };

    // Saves a draft, and `settings` ({ [swimLessons document]: data }) with it, all at once.
    // Lessons that can't be saved are left out, and everything else still goes through.
    // Resolves to lists of ids:
    //   saved    now stored
    //   taken    the new time has just been booked by someone else
    //   changed  the family has changed the lesson since, so nothing was overwritten
    const saveDraft = (db, draft, settings) => db.runTransaction(async tx => {
        const lessons = [...draft].map(([id, l]) => ({ id, ...l, from: activeSlot(l.before), to: activeSlot(l.after) }));
        const wanted = [...new Set(lessons.map(l => l.to).filter(Boolean))];
        const [stored, slots] = await Promise.all([
            Promise.all(lessons.map(l => tx.get(bookingRef(db, l.familyId, l.id)))),
            Promise.all(wanted.map(id => tx.get(slotRef(db, id))))
        ]);
        const isTaken = new Set(wanted.filter((id, i) => slots[i].exists));
        const saved = [], changed = [], taken = [];
        let going = [];
        lessons.forEach((l, i) => {
            const data = stored[i].exists ? storedLesson(stored[i].data(), stored[i].data().dateKey, !!stored[i].data().cancelled) : null;
            if (data && !data.cancelled) delete data.cancelledBy;
            if (same(data, l.after)) saved.push(l.id); // an earlier try worked after all
            else if (same(data, l.before)) going.push(l);
            else changed.push(l.id);
        });
        // A time is free if nobody has it or its lesson is leaving in this same save. Leaving a
        // lesson out means it stays put, which can block another, so repeat until nothing changes.
        for (;;) {
            const blocked = going.filter(l => l.to && l.to !== l.from && isTaken.has(l.to) && !going.some(o => o.from === l.to));
            if (blocked.length === 0) break;
            taken.push(...blocked.map(l => l.id));
            going = going.filter(l => !blocked.includes(l));
        }
        const newSlots = new Set(going.map(l => l.to));
        const writes = Object.entries(settings).map(([name, data]) => w => w.set(db.collection('swimLessons').doc(name), data));
        going.forEach(l => {
            if (l.from && !newSlots.has(l.from)) writes.push(w => freeSlot(db, w, l.from));
            if (l.to && l.to !== l.from) writes.push(w => isTaken.has(l.to) ? setOwner(db, w, l.to, l.familyId, l.id) : takeSlot(db, w, l.after.dateKey, l.after.time, l.after.poolId, l.familyId, l.id));
            writes.push(w => l.after ? w.set(bookingRef(db, l.familyId, l.id), l.after) : w.delete(bookingRef(db, l.familyId, l.id)));
            saved.push(l.id);
        });
        writes.slice(0, MAX_WRITES).forEach(write => write(tx));
        return { saved, taken, changed, rest: writes.slice(MAX_WRITES) };
    }).then(async ({ rest, ...result }) => { await commitInBatches(db, rest); return result; });

    const commitInBatches = async (db, writes) => {
        for (let i = 0; i < writes.length; i += MAX_WRITES) {
            const batch = db.batch();
            writes.slice(i, i + MAX_WRITES).forEach(write => write(batch));
            await batch.commit();
        }
    };

    const deleteAll = async (db) => {
        const [slots, owners, lessons, links] = await Promise.all([db.collection(SLOTS).get(), db.collection(OWNERS).get(), db.collectionGroup(BOOKINGS).get(), db.collection(FAMILIES).get()]);
        await commitInBatches(db, [...slots.docs, ...owners.docs, ...lessons.docs, ...links.docs].map(d => w => w.delete(d.ref)));
    };

    // Times marked as taken that have no lesson, which the rules can't rule out. `slots` and
    // `schedule` are { booked, cancelled }, from watchSlots and watchAllLessons.
    const slotsWithoutLessons = (slots, schedule) => {
        const used = flatten(schedule).slots;
        return Object.entries(slots.booked)
            .flatMap(([dateKey, taken]) => taken.map(({ time }) => ({ dateKey, time })))
            .filter(s => !used.has(slotId(s.dateKey, s.time)))
            .sort((a, b) => lessonStart(a.dateKey, a.time) - lessonStart(b.dateKey, b.time));
    };
    // Frees such times. One that turns out to have a lesson after all is left alone.
    const freeSlots = async (db, slots) => {
        for (const { dateKey, time } of slots) await db.runTransaction(async tx => {
            const id = slotId(dateKey, time);
            const owner = await tx.get(db.collection(OWNERS).doc(id));
            const { familyId, bookingId } = (owner.exists && owner.data()) || {};
            const lesson = familyId && bookingId && await tx.get(bookingRef(db, familyId, bookingId));
            if (lesson && lesson.exists && activeSlot(lesson.data()) === id) return;
            freeSlot(db, tx, id);
        });
    };

    // Lessons booked before online changes existed have no owner record; add any missing ones
    // so those families can reschedule and cancel too.
    const addMissingOwners = async (db, schedule) => {
        const known = new Set((await db.collection(OWNERS).get({ source: 'server' })).docs.map(d => d.id));
        const today = todayIso();
        const missing = [...flatten(schedule).slots].filter(([id, s]) => !known.has(id) && isoDay(s.dateKey) >= today);
        await commitInBatches(db, missing.map(([id, s]) => w => setOwner(db, w, id, s.familyId, s.bookingId)));
        return missing.length;
    };

    // ---- Backup and one-time move -----------------------------------------------------
    const getBackup = async (db) => {
        const [docs, lessons, links] = await Promise.all([db.collection('swimLessons').get({ source: 'server' }), db.collectionGroup(BOOKINGS).get({ source: 'server' }), db.collection(FAMILIES).get({ source: 'server' })]);
        const settings = {};
        docs.docs.forEach(d => { settings[d.id] = d.data(); });
        return { savedAt: new Date().toISOString(), swimLessons: settings, bookings: fromSnapshot(lessons), familyLinks: Object.fromEntries(links.docs.map(d => [d.id, d.data().linked || []])) };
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
        slots.forEach((it, id) => writes.push(w => w.set(slotRef(db, id), slotData(it.dateKey, it.lesson.time, it.lesson.poolId))));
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
        SlotTakenError, newFamilyId, rememberedFamilies, rememberFamily, forgetFamilies, familyPath, familyFromLink,
        indexLessons, watchSlots, watchAllLessons, watchFamily, watchLinks, watchAllLinks, relink, saveFamilies, createBookings,
        lessonStart, isUpcoming, canChangeOnline, changeLesson, findTaken, slotsWithoutLessons, freeSlots, addMissingOwners, withIds, applyDraft, addToDraft, saveDraft, same, deleteAll, getBackup, moveOldBookings
    };
})();
