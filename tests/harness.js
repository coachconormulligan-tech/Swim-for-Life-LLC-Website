// What the tests are built from: a pretend database and email service, and ways to use the site
// like a visitor would. The tests themselves are in tests.js.

// ---- A pretend Firestore, with the parts of it that the site uses ----------------------
// It keeps Firestore's all-or-nothing saves, and its rule that visitors can't book a taken slot.
// It does not check the rest of firestore.rules.
const SERVER_TIME = { serverTime: true };
class FakeTimestamp {
    constructor(ms) { this.ms = ms; }
    toMillis() { return this.ms; }
}

const makeDatabase = (now, isAdmin) => {
    const docs = new Map(); // 'collection/id/...' -> data
    const watchers = new Set();
    const saves = [];       // the paths written by each save, in order

    const copy = (value) => {
        if (value === undefined) throw new Error('Firestore does not accept undefined values');
        if (value === SERVER_TIME) return new FakeTimestamp(now());
        if (value === null || typeof value !== 'object') return value;
        if (value.toMillis) return new FakeTimestamp(value.toMillis());
        return Array.isArray(value) ? value.map(copy) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
    };
    const later = (fn) => new Promise((resolve, reject) => setTimeout(() => { try { resolve(fn()); } catch (e) { reject(e); } }, 1));
    const notify = () => watchers.forEach(w => w());

    const commit = (writes) => {
        const next = new Map(docs);
        writes.forEach(({ kind, path, data }) => {
            if (kind === 'delete') { next.delete(path); return; }
            if (kind === 'update' && !next.has(path)) throw new Error(`Nothing to update at ${path}`);
            if (path.startsWith('swimSlots/') && next.has(path) && !isAdmin()) throw new Error('permission-denied: that slot is taken');
            next.set(path, copy(kind === 'update' ? { ...next.get(path), ...data } : data));
        });
        docs.clear();
        next.forEach((data, path) => docs.set(path, data));
        saves.push(writes.map(w => w.path));
        notify();
    };
    const writer = (writes) => ({
        set: (ref, data) => { writes.push({ kind: 'set', path: ref.path, data }); },
        update: (ref, data) => { writes.push({ kind: 'update', path: ref.path, data }); },
        delete: (ref) => { writes.push({ kind: 'delete', path: ref.path }); }
    });

    const watch = (read, onData) => {
        let last;
        const check = () => {
            const seen = read(), key = JSON.stringify(seen.docs ? seen.docs.map(d => [d.id, d.data()]) : [seen.exists, seen.data()]);
            if (key !== last) { last = key; onData(seen); }
        };
        const run = () => setTimeout(() => { if (watchers.has(run)) check(); }, 1);
        watchers.add(run);
        run();
        return () => watchers.delete(run);
    };
    const docRef = (path) => {
        const read = () => ({ exists: docs.has(path), id: path.split('/').pop(), ref: docRef(path), data: () => docs.has(path) ? copy(docs.get(path)) : undefined });
        const write = (kind) => (data) => later(() => commit([{ kind, path, data }]));
        return {
            path, id: path.split('/').pop(), read, get: () => later(read),
            set: write('set'), update: write('update'), delete: write('delete'),
            get parent() { return collectionRef(path.split('/').slice(0, -1).join('/')); },
            collection: (name) => collectionRef(`${path}/${name}`),
            onSnapshot: (onData) => watch(read, onData)
        };
    };
    const query = (includes) => {
        const read = () => ({ docs: [...docs.keys()].filter(includes).sort().map(p => docRef(p).read()) });
        return {
            get: () => later(read),
            onSnapshot: (onData) => watch(read, onData),
            where: (field, op, value) => {
                if (op !== '>=') throw new Error(`The pretend database can't do "${op}" yet`);
                return query(p => includes(p) && docs.get(p)[field] >= value);
            }
        };
    };
    const folder = (path) => path.split('/').slice(0, -1).join('/');
    const collectionRef = (path) => ({
        ...query(p => folder(p) === path),
        doc: (id) => docRef(`${path}/${id}`),
        get parent() { return path.includes('/') ? docRef(folder(path)) : null; }
    });

    const firestore = {
        collection: collectionRef,
        collectionGroup: (name) => query(p => folder(p).split('/').pop() === name),
        batch: () => { const writes = []; return { ...writer(writes), commit: () => later(() => commit(writes)) }; },
        // Like the real one, starts over if something it read has changed before it saves
        runTransaction: async (work) => {
            for (let tries = 0; tries < 5; tries++) {
                const writes = [], seen = new Map();
                const state = (path) => JSON.stringify(docs.get(path));
                const result = await work({
                    ...writer(writes),
                    get: (ref) => {
                        if (writes.length) throw new Error('Firestore transactions must read before they write');
                        seen.set(ref.path, state(ref.path));
                        return ref.get();
                    }
                });
                if (await later(() => {
                    if ([...seen].some(([path, was]) => state(path) !== was)) return false;
                    if (writes.length) commit(writes);
                    return true;
                })) return result;
            }
            throw new Error('The transaction kept changing');
        }
    };
    return {
        firestore, saves, notify,
        // For setting up a test. The site isn't told until notify() is called or something is saved.
        put: (path, data) => { docs.set(path, copy(data)); },
        find: (part) => [...docs].filter(([path]) => path.includes(part)).map(([path, data]) => ({ path, ...data }))
    };
};

// ---- One test's world --------------------------------------------------------------------
const FAMILY_EMAIL = 'template_8urgsqv', COACH_EMAIL = 'template_bj30128';
const TODAY = new Date(2027, 5, 1, 10); // Tuesday, June 1
const POOL = 'pool-a';
const FIRST_DAY = '2027-06-07', LAST_DAY = '2027-07-17'; // a Monday and a Saturday

let world;
const newWorld = () => {
    const started = Date.now();
    const w = { admin: false, problems: [], alerts: [], emails: [], holdEmails: false, now: () => TODAY.getTime() + Date.now() - started };
    w.database = makeDatabase(w.now, () => w.admin);
    w.sendEmail = async (template, fields) => {
        w.emails.push({ to: template === FAMILY_EMAIL ? 'family' : template === COACH_EMAIL ? 'coach' : template, fields });
        if (w.holdEmails) await new Promise(() => {});
    };
    w.makeFirebase = (page) => {
        const user = () => w.admin ? { email: page.ADMIN_EMAIL, emailVerified: true } : null;
        return {
            initializeApp() {},
            firestore: Object.assign(() => w.database.firestore, {
                FieldValue: { serverTimestamp: () => SERVER_TIME },
                Timestamp: { now: () => new FakeTimestamp(w.now()), fromMillis: (ms) => new FakeTimestamp(ms) }
            }),
            auth: () => ({ onAuthStateChanged: (tell) => { setTimeout(() => tell(user()), 1); return () => {}; } })
        };
    };
    w.database.put('swimLessons/bookingStatus', { open: true });
    w.database.put('swimLessons/pools', { data: [{ id: POOL, name: 'Test Pool', address: '1 Test Street' }] });
    w.database.put('swimLessons/poolSettings', { data: { [POOL]: { weekdayTimeSettings: {}, dateWindowStart: FIRST_DAY, dateWindowEnd: LAST_DAY, blockedDates: [], blockedWeekdays: [] } } });
    return w;
};

// Months count from 1 here, like people do. The site's own dateKey counts them from 0.
const dateKey = (month, day, year = 2027) => `${year}-${month - 1}-${day}`;
const isoDay = (month, day, year = 2027) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const putSlot = (month, day, time, year) => world.database.put(`swimSlots/${dateKey(month, day, year)}_${time}`, { dateKey: dateKey(month, day, year), time, day: isoDay(month, day, year) });
// Puts another family's saved lesson in the database, and returns it.
const putLesson = ({ year, month, day, time, cancelled = false, swimmer = 'Zoe Jones', birthday = '2018-05-01', id = 'old-lesson', ...details }) => {
    const lesson = { dateKey: dateKey(month, day, year), time, cancelled, parentName: 'Jan Jones', email: 'jones@example.com', phone: '(919) 555-0100', swimmer1Name: swimmer, swimmer1Birthday: birthday, lessonType: 'private', price: 40, poolId: POOL, createdAt: new FakeTimestamp(1), ...details };
    const familyId = 'b'.repeat(48);
    world.database.put(`swimFamilies/${familyId}/swimBookings/${id}`, lesson);
    if (!cancelled) {
        putSlot(month, day, time, year);
        world.database.put(`swimSlotOwners/${lesson.dateKey}_${time}`, { familyId, bookingId: id });
    }
    return { ...lesson, familyId, id };
};
// Saved lessons as 'July 3 4:00 PM', in date order. Cancelled ones say so.
const savedLessons = (swimmer) => world.database.find('/swimBookings/').filter(l => !swimmer || l.swimmer1Name === swimmer).map(l => {
    const [y, m, d] = l.dateKey.split('-').map(Number);
    return { at: new Date(y, m, d), text: `${new Date(y, m, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} ${l.time}${l.cancelled ? ' (cancelled)' : ''}` };
}).sort((a, b) => a.at - b.at || a.text.localeCompare(b.text)).map(l => l.text);

// ---- Checking ----------------------------------------------------------------------------
const check = (ok, message) => { if (!ok) throw new Error(message); };
const same = (actual, expected, what) => check(JSON.stringify(actual) === JSON.stringify(expected), `${what}\nexpected: ${JSON.stringify(expected)}\n but got: ${JSON.stringify(actual)}`);
const pause = (ms) => new Promise(r => setTimeout(r, ms));
// Long enough for anything the site is about to do wrongly, such as send a second email
const settle = () => pause(400);
const until = async (find, what, seconds = 10) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(15)) {
        const found = find();
        if (found) return found;
    }
    throw new Error(`Waited ${seconds} seconds for ${what}`);
};

// ---- Using the site ----------------------------------------------------------------------
class Page {
    // `address` is what follows the site's name, such as '?admin'
    static async open(address = '') {
        const page = new Page();
        page.frame = document.createElement('iframe');
        page.frame.style.cssText = 'width:1200px;height:900px;border:0';
        page.frame.src = `/app${address}`;
        document.body.append(page.frame);
        await until(() => world.problems.length || (page.doc && page.doc.querySelector('#app-root > *')), 'the site to open', 60);
        check(!world.problems.length, 'The site did not open.');
        return page;
    }
    get window() { return this.frame.contentWindow; }
    get doc() { return this.frame.contentDocument; }
    get text() { return this.doc.body.innerText; }
    close() { this.frame.remove(); }

    // Finds the button with this text or label, a string or a pattern
    button(name, inside = 'body') {
        const matches = (text) => name instanceof RegExp ? name.test(text) : text === name;
        const root = this.doc.querySelector(inside);
        return root && [...root.querySelectorAll('button')].find(b => matches((b.getAttribute('aria-label') || b.textContent).trim()));
    }
    async click(name, inside) {
        (await until(() => { const b = this.button(name, inside); return b && !b.disabled && b; }, `a "${name}" button that can be clicked`)).click();
        await pause(20);
    }
    async fill(selector, value) {
        const field = await until(() => this.doc.querySelector(selector), `the field ${selector}`);
        // React only notices a change made the way a browser makes it
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
        check(field.value === value, `"${value}" is not a choice in ${selector}`);
        field.dispatchEvent(new this.window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
        await pause(20);
    }
    dialog(label) { return until(() => this.doc.querySelector(`[role=dialog][aria-label="${label}"]`), `the "${label}" window`); }

    async openCalendar(month) {
        await this.click('Book a private lesson');
        await this.fill('#book-pool', POOL);
        for (let i = 0; !this.text.includes(`${month} 2027`); i++) {
            check(i < 12, `The calendar never reached ${month}`);
            await this.click('Next month');
        }
    }
    day(month, day) { return this.button(new RegExp(`, ${month} ${day}, `), '.days-grid'); }
    async pickDay(month, day) { await this.click(new RegExp(`, ${month} ${day}, `), '.days-grid'); }

    // Fills in the booking form for Amy Smith and confirms. `type` is 'Weekly' or 'Single'. `note`
    // is what the family wants Coach Conor to know, if anything.
    async book(month, day, type, note) {
        await this.openCalendar(month);
        await this.pickDay(month, day);
        await this.click(new RegExp(`^${type}`), '.booking-type-toggle');
        await this.fill('#book-parent-first', 'Pat');
        await this.fill('#book-parent-last', 'Smith');
        await this.fill('#book-email', 'smith@example.com');
        await this.fill('#book-phone', '9195550123');
        await this.fill('#book-swimmer1-first', 'Amy');
        await this.fill('#book-birthday1', '2019-03-04');
        if (note) await this.fill('#book-notes', note);
        await this.click('Book', '.booking-panel');
        await this.click('Confirm Booking', '[role=dialog]');
    }
}

// ---- Running -----------------------------------------------------------------------------
const tests = [];
const test = (name, run) => tests.push({ name, run });

const runTests = async () => {
    const tell = (news) => fetch('/news', { method: 'POST', body: JSON.stringify(news) });
    const attempt = async (name, run) => {
        try { await run(); await tell({ name, ok: true }); return true; }
        catch (e) { await tell({ name, ok: false, error: [e.message || String(e), ...(world ? world.problems : [])].join('\n') }); return false; }
    };
    // Run nothing at all unless the browser is cut off from the internet and in the pool's timezone.
    const safe = await attempt('The tests are cut off from the live site', async () => {
        const reached = await fetch('https://example.com/', { mode: 'no-cors' }).then(() => true, () => false);
        check(!reached, 'This browser can reach the internet. Start the tests with tests/run.py.');
        check(new Date(2027, 6, 17).getTimezoneOffset() === 240, 'This browser is not on Eastern time. Start the tests with tests/run.py.');
    });
    for (const { name, run } of safe ? tests : []) {
        localStorage.clear();
        sessionStorage.clear();
        world = window.world = newWorld();
        await attempt(name, async () => {
            await run();
            check(!world.problems.length, 'Something went wrong on the page.');
        });
        document.querySelectorAll('iframe').forEach(f => f.remove());
    }
    await tell({ done: true });
};
