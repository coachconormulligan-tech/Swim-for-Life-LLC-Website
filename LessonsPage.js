// The lessons page (?lessons), where a family sees, reschedules and cancels its lessons. They
// pick all their changes first; nothing is saved or emailed until they click Done. It is
// reached from the private link in emails and isn't advertised on the main site.
    const dayLabel = (dateKey) => { const [y, m, d] = dateKey.split('-').map(Number); return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

    // A month calendar for choosing a lesson's new day, drawn like the booking calendar.
    const MoveCalendar = ({ openDays, getDaySlots, poolId, current, selected, onSelect }) => {
        const monthOf = (key) => { const [y, m] = key.split('-').map(Number); return y * 12 + m; };
        const now = new Date();
        const firstMonth = now.getFullYear() * 12 + now.getMonth(), lastMonth = monthOf(openDays[openDays.length - 1]);
        // Open on the lesson's own month, or the closest one with an open day.
        const [shown, setShown] = useState(() => openDays.map(monthOf).reduce((best, m) => Math.abs(m - monthOf(current)) < Math.abs(best - monthOf(current)) ? m : best));
        const year = Math.floor(shown / 12), month = shown % 12;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        return (
            <div className="move-calendar">
                <div className="calendar-header">
                    <button type="button" className="nav-btn" aria-label="Previous month" disabled={shown <= firstMonth} onClick={() => setShown(shown - 1)}><ChevronLeft /></button>
                    <h3 aria-live="polite">{new Date(year, month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h3>
                    <button type="button" className="nav-btn" aria-label="Next month" disabled={shown >= lastMonth} onClick={() => setShown(shown + 1)}><ChevronRight /></button>
                </div>
                <div className="weekdays">{DAYS.map(d => <div key={d} className="weekday">{d}</div>)}</div>
                <div className="days-grid">
                    {[...Array(new Date(year, month, 1).getDay())].map((_, i) => <div key={`e-${i}`} className="day-cell empty" />)}
                    {[...Array(new Date(year, month + 1, 0).getDate())].map((_, i) => {
                        const day = i + 1, key = `${year}-${month}-${day}`, date = new Date(year, month, day);
                        const isPast = date < today, isToday = date.getTime() === today.getTime(), isCurrent = key === current;
                        const { blocked, total, booked } = getDaySlots(year, month, day, poolId);
                        const open = openDays.includes(key), showBars = !isPast && !isToday && !blocked;
                        const className = ['day-cell', isPast ? 'past' : isToday ? 'today' : blocked ? 'blocked' : !open && 'full', isCurrent && 'current-lesson', key === selected && 'selected'].filter(Boolean).join(' ');
                        const status = isPast ? 'past' : open ? 'times available' : showBars ? 'fully booked' : 'unavailable';
                        return (
                            <button type="button" key={key} className={className} disabled={!open} aria-pressed={key === selected} aria-label={`${dayLabel(key)}, ${status}${isCurrent ? ', your current lesson' : ''}`} onClick={() => onSelect(key)}>
                                <div className="day-number">{day}</div>
                                {showBars && <div className="slots-container">{[...Array(Math.min(booked + 1, total))].map((_, j) => <div key={j} className={`slot-bar ${j < booked ? 'booked' : 'available'}`} />)}</div>}
                            </button>
                        );
                    })}
                </div>
                <div className="legend">
                    <div className="legend-item"><div className="legend-bar" style={{background: '#cbd5e1'}}></div><span>Booked</span></div>
                    <div className="legend-item"><div className="legend-bar" style={{background: '#93c5fd'}}></div><span>Available</span></div>
                    <div className="legend-item"><div className="legend-box current-lesson"></div><span>Current lesson</span></div>
                </div>
            </div>
        );
    };

    // Lets a family pick an open time to move a lesson to.
    const MoveLessonDialog = ({ item, picked, held, getOpenTimes, getDaySlots, onPick, onClose }) => {
        const [dateKey, setDateKey] = useState(picked ? picked.dateKey : '');
        const [time, setTime] = useState(picked ? picked.time : '');
        const openTimes = (key) => { const [y, m, d] = key.split('-').map(Number); return getOpenTimes(y, m, d, item.poolId || null, held); };
        const openDays = [];
        const day = new Date();
        for (let i = 0; i < 300; i++) {
            day.setDate(day.getDate() + 1);
            const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
            if (openTimes(key).length > 0) openDays.push(key);
        }
        const times = dateKey ? openTimes(dateKey) : [];
        const chosenTime = times.includes(time) ? time : '';

        return (
            <Dialog label="Reschedule lesson" onEscape={onClose} style={{maxWidth: '620px', padding: 'clamp(1rem, 4vw, 2rem)'}}>
                <h4>Reschedule lesson</h4>
                <p style={{marginBottom: '1rem', lineHeight: 1.5}}><strong>{item.swimmerNames}</strong><br/>{dayLabel(item.dateKey)} at {item.time}{item.poolName && <><br/>{item.poolName}</>}</p>
                {openDays.length === 0 && <p>There are no other open times right now. Please call or text 919-695-1534.</p>}
                {openDays.length > 0 && (
                    <>
                        <MoveCalendar {...{openDays, getDaySlots}} poolId={item.poolId || null} current={item.dateKey} selected={dateKey} onSelect={(key) => { setDateKey(key); setTime(openTimes(key)[0]); }} />
                        <div className="move-choice" role="status">
                            {!dateKey ? <p>Choose a day with an available time.</p>
                                : !chosenTime ? <p>That time was just taken. Please choose another.</p>
                                : <p><s>{dayLabel(item.dateKey)} at {item.time}</s><br/><strong>{dayLabel(dateKey)} at {chosenTime}</strong></p>}
                        </div>
                        {dateKey && times.length > 0 && <div className="form-group"><label htmlFor="move-time">New time</label><select id="move-time" className="form-select" value={chosenTime} onChange={(e) => setTime(e.target.value)}>{!chosenTime && <option value="">Choose a time</option>}{times.map(t => <option key={t} value={t}>{t}</option>)}</select></div>}
                    </>
                )}
                <div className="btn-row">
                    {openDays.length > 0 && <button type="button" onClick={() => onPick({ dateKey, time: chosenTime })} disabled={!chosenTime} className="btn btn-success">Choose this time</button>}
                    <button type="button" onClick={onClose} className="btn btn-secondary">Go back</button>
                </div>
            </Dialog>
        );
    };

    const LessonsPage = ({ familySchedule, state, canChange, pools, saveFamilyChanges, getOpenTimes, getDaySlots, forgetFamily }) => {
        const [picks, setPicks] = useState({});           // changes not confirmed yet, by lesson id: a new { dateKey, time }, or null to cancel
        const [conflicts, setConflicts] = useState([]);   // confirmed changes whose new time someone else had just booked
        const [movedFrom, setMovedFrom] = useState({});   // where lessons moved during this visit used to be, by lesson id
        const [moving, setMoving] = useState(null);       // the lesson whose new time is being picked
        const [busy, setBusy] = useState('');
        const [notice, setNotice] = useState(null);       // { text, problem }
        const sameSlot = (a, b) => !!a && !!b && a.dateKey === b.dateKey && a.time === b.time;
        // Cancelled lessons stay in the list, marked, until their day has passed.
        const lessons = getUpcomingLessons(familySchedule.booked, null, pools).map(l => {
            const { id } = l.lesson, isCancelled = familySchedule.cancelled.has(`${l.dateKey}-${l.time}`);
            const isPicked = !isCancelled && id in picks;
            return { ...l, id, isCancelled, isPicked, pick: isPicked ? picks[id] : undefined, was: movedFrom[id] };
        });
        const picked = lessons.filter(l => l.isPicked);
        const homePage = window.location.pathname;
        useEffect(() => { document.title = 'Your lessons | Swim for Life'; }, []);

        // Ask before leaving with changes that haven't been confirmed.
        const unfinished = picked.length > 0 || !!busy;
        useEffect(() => {
            if (!unfinished) return;
            const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
            window.addEventListener('beforeunload', warn);
            return () => window.removeEventListener('beforeunload', warn);
        }, [unfinished]);

        const isTaken = (id, to) => !!to && conflicts.some(c => c.lesson.id === id && sameSlot(c.to, to));
        const pick = (id, to) => { ChangeEmails.family.stillHere(); setPicks(p => ({ ...p, [id]: to })); setMoving(null); setNotice(null); };
        // The email about changes that are saved. If one of the others had a conflict it waits
        // until that is settled, or the family leaves (see changes.js).
        const sendEmail = async () => {
            if (!ChangeEmails.family.isWaiting()) return '';
            setBusy('Saved. Sending your confirmation…');
            const { told } = await ChangeEmails.family.send();
            return told.length ? "Your changes are saved, and we've emailed you a confirmation. " : 'Your changes are saved, but the confirmation email could not be sent. ';
        };
        const undoOne = async (id) => {
            undo([id]);
            setNotice(null);
            if (!conflicts.some(c => c.lesson.id === id)) return;
            const left = conflicts.filter(c => c.lesson.id !== id);
            setConflicts(left);
            ChangeEmails.family.hold([], left, pools);
            if (left.length || picked.length > 1) return;
            const text = await sendEmail();
            if (text) setNotice({ text });
            setBusy('');
        };
        const undo = (ids) => setPicks(p => Object.fromEntries(Object.entries(p).filter(([id]) => !ids.includes(id))));

        const confirm = async () => {
            const changes = picked.map(l => ({ lesson: l.lesson, from: { dateKey: l.dateKey, time: l.time }, to: l.pick }));
            setBusy('Checking those times and saving…');
            setNotice(null);
            try {
                const result = await saveFamilyChanges(changes);
                setConflicts(result.conflicts);
                undo(result.saved.map(c => c.lesson.id));
                setMovedFrom(m => ({ ...m, ...Object.fromEntries(result.saved.filter(c => c.to).map(c => [c.lesson.id, c.from])) }));
                ChangeEmails.family.hold(result.saved, result.conflicts, pools);
                let text = result.conflicts.length ? '' : await sendEmail();
                if (result.conflicts.length) {
                    const some = result.conflicts.map(c => `${dayLabel(c.to.dateKey)} at ${c.to.time}`).join('; ');
                    const one = result.conflicts.length === 1;
                    text = `Someone else just booked ${some}, so ${one ? 'that lesson has' : 'those lessons have'} not moved. ${result.saved.length ? 'Your other changes are saved. ' : ''}Please choose another time for the ${one ? 'lesson' : 'lessons'} marked below, then click Done. Or click Undo to keep the original time.`;
                } else if (result.failed.length) {
                    text = `${result.saved.length ? 'Some of your changes are saved, but' : 'We could not make your changes, so'} the lessons still marked below have not changed. Please try again, or call 919-695-1534.`;
                }
                setNotice({ text, problem: result.failed.length > 0 || result.conflicts.length > 0 });
            } catch (e) {
                console.error('Could not save changes:', e);
                setNotice({ text: 'We could not make your changes, so your lessons are still as they were. Please check your connection and try again, or call 919-695-1534.', problem: true });
            }
            setBusy('');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const renderLesson = (l) => {
            const { id, isCancelled, isPicked, pick: to, was } = l;
            const label = `${dayLabel(l.dateKey)} at ${l.time}`;
            const cancelling = isCancelled || (isPicked && !to), old = to ? l : was;
            const tag = isCancelled ? 'Cancelled' : isPicked ? (to ? 'New time' : 'To be cancelled') : was && 'Rescheduled';
            return (
                <div key={id} className={`my-lesson ${cancelling ? 'is-cancelled' : to || was ? 'is-moved' : ''}`}>
                    <div>
                        <div className="my-lesson-when">{to ? `${dayLabel(to.dateKey)} at ${to.time}` : label}{tag && <span className="my-lesson-tag">{tag}</span>}</div>
                        {!cancelling && old && <div className="my-lesson-who"><s>{dayLabel(old.dateKey)} at {old.time}</s></div>}
                        <div className="my-lesson-who">{l.swimmerNames}</div>
                        {l.poolName && <div className="my-lesson-who">{l.poolName}{l.poolAddress && `, ${l.poolAddress}`}</div>}
                        {isTaken(id, to) && <div className="my-lesson-taken">Someone else has booked this time. Please choose another.</div>}
                    </div>
                    {canChange && !isCancelled && (SwimBookings.canChangeOnline(l.dateKey, l.time) ? (
                        <div className="my-lesson-actions">
                            {(!isPicked || to) && <button type="button" disabled={!!busy} aria-label={`Reschedule ${label}`} onClick={() => setMoving(l)}>{to ? 'Change time' : 'Reschedule'}</button>}
                            {isPicked
                                ? <button type="button" disabled={!!busy} aria-label={`Undo the change to ${label}`} onClick={() => undoOne(id)}>Undo</button>
                                : <button type="button" disabled={!!busy} className="cancel" aria-label={`Cancel ${label}`} onClick={() => pick(id, null)}>Cancel</button>}
                        </div>
                    ) : <div className="my-lesson-late">Less than 24 hours away. To change it, call <a href="tel:+19196951534">919-695-1534</a>.</div>)}
                </div>
            );
        };

        return (
            <div className="lessons-page">
                <header><a href={homePage}>Swim for Life</a><h1>Your Lessons</h1></header>
                <main>
                    <div role="status">{notice && <p className={`my-lesson-result ${notice.problem ? 'my-lesson-problem' : ''}`}>{notice.text}</p>}</div>
                    {state === 'loading' && <p>Loading your lessons…</p>}
                    {state === 'error' && <p role="alert">Your lessons could not be loaded. Please check your connection and refresh, or call or text <a href="tel:+19196951534">919-695-1534</a>.</p>}
                    {state === 'none' && <p>To see your lessons, open the private link in your latest email from Swim for Life. If you can't find it, call or text <a href="tel:+19196951534">919-695-1534</a> and Coach Conor will send you a new one.</p>}
                    {state === 'ready' && lessons.every(l => l.isCancelled) && <p>You have no upcoming lessons.</p>}
                    {state === 'ready' && lessons.length > 0 && <>
                        <p className="lessons-intro">{canChange ? 'You can reschedule or cancel up to 24 hours before a lesson. Nothing changes until you click Done.' : 'Lessons can\'t be changed online right now. To make a change, call or text 919-695-1534.'}</p>
                        <div className="my-lessons">{lessons.map(renderLesson)}</div>
                    </>}
                    <a className="btn btn-primary lessons-book" href={homePage}>Book more lessons</a>
                    {state === 'ready' && <button type="button" className="lessons-forget" disabled={!!busy} onClick={() => { ChangeEmails.family.send(); setPicks({}); setConflicts([]); setNotice(null); forgetFamily(); }}>Shared computer? Remove my details from this device</button>}
                </main>
                {unfinished && <DoneBar message={picked.length === 1 ? '1 change not confirmed yet.' : `${picked.length} changes not confirmed yet.`} busy={busy} disabled={!canChange || picked.some(l => isTaken(l.id, l.pick))} onDone={confirm} />}
                {moving && <MoveLessonDialog item={moving} picked={moving.pick} held={picked.filter(l => l.id !== moving.id && l.pick).map(l => l.pick)} {...{getOpenTimes, getDaySlots}} onPick={(to) => pick(moving.id, to)} onClose={() => setMoving(null)} />}
            </div>
        );
    };
