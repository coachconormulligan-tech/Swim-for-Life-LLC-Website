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

// Calculate age from birthday - shared helper function
const calculateAge = (birthday) => { if (!birthday) return ''; const today = new Date(); const birth = new Date(birthday); let age = today.getFullYear() - birth.getFullYear(); const monthDiff = today.getMonth() - birth.getMonth(); if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age--; return age; };
const formatBirthday = (birthday) => { if (!birthday) return ''; const d = new Date(birthday); return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; };

// Extract the last word of a full name for last-name sorting/display (e.g. "Mary Jane Smith" -> "Smith").
const getLastName = (name) => { if (!name) return ''; const parts = name.trim().split(/\s+/); return parts[parts.length - 1]; };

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
                familyId: lesson.familyId,
                poolId: lesson.poolId || '',
                poolName: poolObj ? poolObj.name : '',
                poolAddress: poolObj ? (poolObj.address || '') : ''
            });
        });
    });
    return results.sort((a, b) => a.date - b.date || a.time.localeCompare(b.time));
};

// The same list restricted to lessons where ANY of the given swimmer names appears, so a
// sibling's separate lessons stay out. Powers the confirmation email's "All Upcoming" section.
const getUpcomingLessonsForSwimmers = (swimmerNames, bookedLessons, cancelledLessons, pools) => {
    const namesLower = (swimmerNames || []).filter(Boolean).map(n => n.toLowerCase().trim());
    if (namesLower.length === 0) return [];
    const isListed = (name) => !!name && namesLower.includes(name.toLowerCase().trim());
    return getUpcomingLessons(bookedLessons, cancelledLessons, pools, l => isListed(l.swimmer1Name) || isListed(l.swimmer2Name));
};

// Format a getUpcomingLessons()/getUpcomingLessonsForSwimmers() list into the
// multi-line string used by the confirmation email's lesson-list sections.
const formatUpcomingLessonsList = (lessons) => lessons.map((l, i) => {
    const dateStr = l.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const poolSuffix = l.poolName ? ` — ${l.poolName}` : '';
    return `${i + 1}. ${dateStr} at ${l.time}${poolSuffix}`;
}).join('\n');

// Added under the lesson list in the confirmation email. It travels inside the existing
// {{upcoming_lessons}} field, so the EmailJS template doesn't need to change.
const withFamilyLink = (text, familyId) => familyId
    ? `${text}\n\nSee your lessons any time (private link, please don't share):\n${SwimBookings.familyLink(familyId)}`
    : text;
