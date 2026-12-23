const { useState, useEffect, useCallback } = React;
const ChevronLeft = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18l-6-6 6-6"/></svg>;
const ChevronRight = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18l6-6-6-6"/></svg>;

// A pop-up that works with a keyboard and screen reader: focus moves into it, Tab stays
// inside it, Escape closes it when `onEscape` is given, and focus returns afterwards.
const Dialog = ({ label, onEscape, style, children }) => {
    const ref = React.useRef(null);
    useEffect(() => {
        const previous = document.activeElement;
        ref.current.focus();
        return () => { if (previous && document.contains(previous)) previous.focus(); };
    }, []);
    const onKeyDown = (e) => {
        if (e.key === 'Escape' && onEscape) { onEscape(); return; }
        if (e.key !== 'Tab') return;
        const items = ref.current.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)');
        if (items.length === 0) { e.preventDefault(); return; }
        const first = items[0], last = items[items.length - 1];
        const atStart = document.activeElement === first || document.activeElement === ref.current;
        if (e.shiftKey && atStart) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    return <div className="modal-overlay"><div className="modal" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref} style={style} onKeyDown={onKeyDown}>{children}</div></div>;
};
// The bar with a Done button, shown at the bottom of the page while changes are waiting.
const DoneBar = ({ message, busy, disabled, onUndo, onDone }) => (
    <div className="done-bar" role="region" aria-label="Unfinished changes">
        <p>{busy || <><strong>{message}</strong> Keep making changes, or click Done.</>}</p>
        {onUndo && <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={onUndo}>Undo all</button>}
        <button type="button" className="btn btn-primary" disabled={!!busy || disabled} onClick={onDone}>Done</button>
    </div>
);
// A time for a lesson, picked by tapping it. `labelId` is the id of the heading above.
const TimeButtons = ({ labelId, times, value, onChange }) => (
    <div className="time-buttons" role="group" aria-labelledby={labelId}>
        {times.map(t => <button type="button" key={t} className={`time-btn ${t === value ? 'active' : ''}`} aria-pressed={t === value} onClick={() => onChange(t)}>{t}</button>)}
    </div>
);
// Slides the page to something, or jumps there for people who have animations turned off.
const slideTo = (element, block = 'start') => element && element.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block });
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_LESSONS = 4;
const ALL_LESSON_TIMES = ['9:00 AM', '9:30 AM', '10:00 AM', '10:30 AM', '11:00 AM', '11:30 AM', '12:00 PM', '12:30 PM', '1:00 PM', '1:30 PM', '2:00 PM', '2:30 PM', '3:00 PM', '3:30 PM', '4:00 PM', '4:30 PM', '5:00 PM', '5:30 PM'];
const DEFAULT_LESSON_TIMES = ['4:00 PM', '3:30 PM', '3:00 PM', '2:30 PM']; // Default order for backward compatibility

// Parse a 'YYYY-MM-DD' date-window string as a LOCAL date (not UTC).
// Plain `new Date('2026-07-18')` parses as UTC midnight, which is a different
// instant than `new Date(2026, 6, 18)` (local midnight). In negative-UTC-offset
// timezones (all of the US) that mismatch makes the window's last day compare as
// "after the end date", so the final day of lessons silently drops out. Splitting
// the parts and building a local Date keeps both sides of every comparison aligned.
const parseLocalDate = (str) => {
    if (!str) return null;
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
};

// Birthdays come from date fields as 'YYYY-MM-DD', which has to be read as a local date (see
// parseLocalDate). Any older birthday saved another way is read as it always was.
const parseBirthday = (birthday) => /^\d{4}-\d{2}-\d{2}$/.test(birthday) ? parseLocalDate(birthday) : new Date(birthday);

// For sorting times such as '9:00 AM' and '1:00 PM' by the clock. As plain text, 1:00 PM comes
// before 10:00 AM.
const minutesOf = (time) => {
    const [clock, half] = (time || '').split(' ');
    const [h, min] = clock.split(':').map(Number);
    return (h % 12) * 60 + (half === 'PM' ? 720 : 0) + (min || 0) || 0;
};
const compareTimes = (a, b) => minutesOf(a) - minutesOf(b);

// Calculate age from birthday - shared helper function
const calculateAge = (birthday) => { if (!birthday) return ''; const today = new Date(); const birth = parseBirthday(birthday); let age = today.getFullYear() - birth.getFullYear(); const monthDiff = today.getMonth() - birth.getMonth(); if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age--; return age; };
const formatBirthday = (birthday) => { if (!birthday) return ''; const d = parseBirthday(birthday); return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; };

// Names are saved whole ("Pat Smith") and split at the last space where needed.
const splitName = (name) => {
    const full = (name || '').trim().replace(/\s+/g, ' '), i = full.lastIndexOf(' ');
    return i < 0 ? { first: full, last: '' } : { first: full.slice(0, i), last: full.slice(i + 1) };
};
// First and last name fields for a name that is saved whole. Nothing counts as entered until
// there is a first name.
const NameInputs = ({ id, value, onChange, label = '', firstRequired, lastHint = '', compact, error }) => {
    const [parts, setParts] = useState(() => splitName(value));
    const sent = React.useRef(value || '');
    // Only take on a new value from outside, such as saved details being filled in.
    useEffect(() => { if ((value || '') !== sent.current) { sent.current = value || ''; setParts(splitName(value)); } }, [value]);
    const update = (change) => {
        const next = { ...parts, ...change };
        setParts(next);
        const first = next.first.trim();
        sent.current = first && [first, next.last.trim()].filter(Boolean).join(' ');
        onChange(sent.current);
    };
    const field = (key, text, required, hint, problem) => (
        <div className="form-group" style={compact ? { margin: 0 } : undefined}>
            <label htmlFor={`${id}-${key}`} style={compact ? { fontSize: '0.75rem' } : undefined}>{label}{text}{required && <> <span className="req">*</span></>}{hint && <span className="optional"> {hint}</span>}</label>
            <input id={`${id}-${key}`} type="text" autoComplete="off" maxLength="80" required={required} value={parts[key]} onChange={(e) => update({ [key]: e.target.value })} aria-invalid={!!problem} aria-describedby={problem ? `${id}-${key}-error` : undefined} className={`form-input ${problem ? 'error' : ''}`} style={compact ? { margin: 0 } : undefined} placeholder={compact ? undefined : text} />
            {problem && <div className="error-message" id={`${id}-${key}-error`}>{problem}</div>}
        </div>
    );
    return <div className="name-row">{field('first', 'First Name', firstRequired, '', error)}{field('last', 'Last Name', false, lastHint)}</div>;
};
// Swimmers are often entered by first name only, so use the parent's last name for those.
const getFamilyLastName = (student) => splitName(student.name).last || (student.parents || []).map(p => splitName(p.name).last).find(Boolean) || student.name || '';

// A second parent or caregiver is optional, for Coach Conor's records only; nothing is emailed to them.
const SECOND_ADULT = ['parent2Name', 'parent2Phone', 'parent2Email'];
const secondAdultOf = (record) => Object.fromEntries(SECOND_ADULT.filter(f => record && record[f]).map(f => [f, record[f]]));
const secondAdultText = (record) => Object.values(secondAdultOf(record)).join('\n');

// Every active (non-cancelled), non-past lesson, soonest first. On the public site this is
// given only the family's own lessons (see bookings.js), so it covers all their swimmers.
const getUpcomingLessons = (bookedLessons, cancelledLessons, pools, include = () => true) => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const results = [];
    Object.entries(bookedLessons || {}).forEach(([dateKey, lessons]) => {
        const [y, m, d] = dateKey.split('-').map(Number);
        const lessonDate = new Date(y, m, d);
        if (lessonDate < today) return;
        (lessons || []).forEach(lesson => {
            if (!include(lesson)) return;
            if (cancelledLessons && cancelledLessons.has(`${dateKey}-${lesson.time}`)) return;
            const poolObj = pools && lesson.poolId ? pools.find(p => p.id === lesson.poolId) : null;
            const swimmerNames = lesson.lessonType === 'group'
                ? `${lesson.swimmer1Name}${lesson.swimmer2Name ? ' & ' + lesson.swimmer2Name : ''}`
                : lesson.swimmer1Name;
            results.push({
                date: lessonDate,
                dateKey,
                time: lesson.time,
                lessonType: lesson.lessonType,
                swimmerNames,
                lesson,
                poolId: lesson.poolId || '',
                poolName: poolObj ? poolObj.name : '',
                poolAddress: poolObj ? (poolObj.address || '') : ''
            });
        });
    });
    return results.sort((a, b) => a.date - b.date || compareTimes(a.time, b.time));
};

// The same list restricted to lessons where ANY of the given swimmer names appears, so a
// sibling's separate lessons stay out. Used when emailing a family its link.
const getUpcomingLessonsForSwimmers = (swimmerNames, bookedLessons, cancelledLessons, pools) => {
    const namesLower = (swimmerNames || []).filter(Boolean).map(n => n.toLowerCase().trim());
    if (namesLower.length === 0) return [];
    const isListed = (name) => !!name && namesLower.includes(name.toLowerCase().trim());
    return getUpcomingLessons(bookedLessons, cancelledLessons, pools, l => isListed(l.swimmer1Name) || isListed(l.swimmer2Name));
};
