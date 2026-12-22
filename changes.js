// Emails about lesson changes that are already saved, waiting to be sent. Changes to the same
// family's lessons go out as one email instead of one each.
//   coach   what Coach Conor changed in the dashboard. Sent as soon as Done has saved it; kept
//           only if sending fails, so Done can try again.
//   family  what a family booked, or changed on its lessons page. Also sent as soon as it is
//           saved, unless some weeks of a weekly booking have conflicts, or someone else had just
//           booked one of the new times. Then it waits until the family has sorted that out, or
//           leaves: closing the page (on a phone, also switching apps), or five minutes without
//           doing anything. An email sent that way tells the family, but not Coach Conor, which
//           changes did not go through.
// The list is kept on the device, so anything the browser couldn't send goes on the next visit.
var ChangeEmails = (function () {
    const WAIT = 5 * 60 * 1000;
    const EMPTY = { changes: [], missed: [], pools: [], at: 0, tries: 0 };
    const same = (a, b) => !!a && !!b && a.dateKey === b.dateKey && a.time === b.time;
    const canKeepSending = 'keepalive' in Request.prototype;

    const create = (key, by) => {
        let memory = EMPTY;     // used if the browser blocks storage
        let heldHere = false;   // so closing some other tab of the site doesn't send early
        const read = () => {
            try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(key)) }; }
            catch (e) { return memory; }
        };
        const write = (data) => {
            memory = data;
            try { data.changes.length || data.missed.length ? localStorage.setItem(key, JSON.stringify(data)) : localStorage.removeItem(key); }
            catch (e) { /* memory still has it */ }
        };
        // A second change to the same lesson joins the first; two that undo each other vanish.
        const join = (changes, more, pools) => more.reduce((all, c) => {
            const earlier = all.find(x => x.lesson.id === c.lesson.id);
            const change = earlier ? { ...c, from: earlier.from, before: earlier.before || c.before } : c;
            const matters = (change.from || change.to) && !(same(change.from, change.to) && !LessonEmails.detailsChanged(change.before, change.lesson, pools));
            return [...all.filter(x => x !== earlier), ...(matters ? [change] : [])];
        }, changes);

        // Adds changes, each { lesson, from, to, before }: `from` is null for a new lesson, `to`
        // is null for a cancelled one, and `before` is the lesson before its details were edited.
        // `missed` is every change that is still not possible because the time was taken; leave it
        // out to keep the ones already waiting.
        const hold = (changes, missed = read().missed, pools) => {
            heldHere = true;
            write({ changes: join(read().changes, changes, pools), missed, pools, at: Date.now(), tries: 0 });
        };
        const isWaiting = () => { const { changes, missed } = read(); return changes.length + missed.length > 0; };
        // Puts off the five-minute limit while the family is still busy.
        const stillHere = () => { if (isWaiting()) write({ ...read(), at: Date.now() }); };

        // Resolves to { told, failed }, the families' email addresses.
        const send = async (leaving) => {
            const data = read(), groups = {};
            const group = (c) => { const k = `${c.lesson.familyId} ${c.lesson.email}`; return groups[k] = groups[k] || { changes: [], missed: [] }; };
            data.changes.forEach(c => group(c).changes.push(c));
            data.missed.forEach(c => group(c).missed.push(c));
            const batches = Object.values(groups);
            if (leaving && (!navigator.onLine || !canKeepSending)) return { told: [], failed: [] };
            write(EMPTY); // first, so nothing else sends the same changes
            const outcomes = [];
            for (const [i, batch] of batches.entries()) {
                if (i > 0) await new Promise(r => setTimeout(r, 1100)); // EmailJS limits how fast emails go out
                outcomes.push({ ...batch, ...(await LessonEmails.tellChanges(batch.changes, data.pools, by, batch.missed)) });
            }
            // If only one of a family's two emails failed, trying again would repeat the other.
            const again = outcomes.filter(o => !o.family && !o.coach);
            if (again.length) {
                const since = read();
                write({ changes: join(again.flatMap(o => o.changes), since.changes, data.pools), missed: [...again.flatMap(o => o.missed), ...since.missed], pools: data.pools, at: Date.now(), tries: data.tries + 1 });
            }
            const emails = (list) => list.map(o => (o.changes[0] || o.missed[0]).lesson.email);
            return { told: emails(outcomes.filter(o => o.family)), failed: emails(outcomes.filter(o => !o.family)) };
        };

        if (by === 'family') {
            const leave = () => { if (heldHere && isWaiting()) send(true); };
            window.addEventListener('pagehide', leave);
            document.addEventListener('visibilitychange', () => {
                // Phones often never say that a page is closing, so this may be the last chance.
                if (document.visibilityState === 'hidden' && window.matchMedia('(pointer: coarse)').matches) leave();
            });
            setInterval(() => { const { at, tries } = read(); if (isWaiting() && tries < 3 && Date.now() - at > WAIT) send(); }, 15000);
        }
        return { hold, stillHere, isWaiting, send };
    };
    return { coach: create('swimForLifeUnsentCoachChanges', 'coach'), family: create('swimForLifeUnsentChanges', 'family') };
})();
