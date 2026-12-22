// Collects the changes a family makes on the lessons page so they go out as one email instead
// of one each. The changes themselves are already saved to the schedule; only the email waits.
// It is sent when the first of these happens:
//   - the family clicks Done
//   - they close or leave the page (on a phone, also when they switch apps or lock it)
//   - five minutes pass without another change
// The list is kept on the device, so if none of those worked it is sent on their next visit.
var LessonChanges = (function () {
    const KEY = 'swimForLifeUnsentChanges';
    const WAIT = 5 * 60 * 1000;
    const EMPTY = { changes: [], pools: [], at: 0, tries: 0 };
    let memory = EMPTY; // used if the browser blocks storage

    const read = () => {
        try { return JSON.parse(localStorage.getItem(KEY)) || EMPTY; }
        catch (e) { return memory; }
    };
    // `result` is how sending went, for the page to show: 'sent', 'partial' or 'failed'.
    const write = (data, result) => {
        memory = data;
        try { data.changes.length ? localStorage.setItem(KEY, JSON.stringify(data)) : localStorage.removeItem(KEY); }
        catch (e) { /* memory still has it */ }
        window.dispatchEvent(new CustomEvent('lessonchanges', { detail: result }));
    };
    const pending = () => read().changes;
    const same = (a, b) => !!a && !!b && a.dateKey === b.dateKey && a.time === b.time;

    // Adds a move (`to` = { dateKey, time }) or a cancellation (`to` = null). A second change to
    // the same lesson joins the first, and moving it back to where it began removes it.
    const add = ({ lesson, from, to }, pools) => {
        const changes = pending();
        const earlier = changes.find(c => c.lesson.familyId === lesson.familyId && same(c.to, from));
        const change = { lesson, from: earlier ? earlier.from : from, to };
        write({
            changes: [...changes.filter(c => c !== earlier), ...(same(change.from, to) ? [] : [change])],
            pools, at: Date.now(), tries: 0
        });
    };

    const send = async (leaving) => {
        const data = read();
        if (data.changes.length === 0) return;
        // Leaving: only if the browser can finish sending after the page is gone.
        if (leaving && (!navigator.onLine || !('keepalive' in Request.prototype))) return;
        write(EMPTY); // first, so nothing else sends the same changes
        const groups = {};
        data.changes.forEach(c => { const k = `${c.lesson.familyId} ${c.lesson.email}`; (groups[k] = groups[k] || []).push(c); });
        const results = await Promise.all(Object.values(groups).map(async (changes) => {
            const told = await LessonEmails.tellChanges(changes, data.pools, leaving);
            return { changes, ...told };
        }));
        // Try again later only if nobody was told, so no one gets the same email twice.
        const unsent = results.filter(r => !r.family && !r.coach).flatMap(r => r.changes);
        const result = unsent.length ? 'failed' : results.every(r => r.family) ? 'sent' : 'partial';
        const since = read();
        write(unsent.length ? { changes: [...unsent, ...since.changes], pools: data.pools, at: Date.now(), tries: data.tries + 1 } : since, result);
    };

    window.addEventListener('pagehide', () => send(true));
    document.addEventListener('visibilitychange', () => {
        // Phones often never say that a page is closing, so this may be the last chance.
        if (document.visibilityState === 'hidden' && window.matchMedia('(pointer: coarse)').matches) send(true);
    });
    setInterval(() => { const { at, tries } = read(); if (tries < 3 && Date.now() - at > WAIT) send(); }, 15000);

    return { add, pending, send };
})();
