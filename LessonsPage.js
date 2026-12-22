// The lessons page (?lessons), where a family sees, reschedules and cancels its lessons. It is
// reached from the private link in emails and isn't advertised on the main site.
    const dayLabel = (dateKey) => { const [y, m, d] = dateKey.split('-').map(Number); return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

    // A month calendar for choosing a lesson's new day, drawn like the booking calendar.
    const MoveCalendar = ({ openDays, getDaySlots, poolId, current, selected, onSelect, disabled }) => {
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
                    <button type="button" className="nav-btn" aria-label="Previous month" disabled={disabled || shown <= firstMonth} onClick={() => setShown(shown - 1)}><ChevronLeft /></button>
                    <h3 aria-live="polite">{new Date(year, month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h3>
                    <button type="button" className="nav-btn" aria-label="Next month" disabled={disabled || shown >= lastMonth} onClick={() => setShown(shown + 1)}><ChevronRight /></button>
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
                            <button type="button" key={key} className={className} disabled={disabled || !open} aria-pressed={key === selected} aria-label={`${dayLabel(key)}, ${status}${isCurrent ? ', your current lesson' : ''}`} onClick={() => onSelect(key)}>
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

    // Lets a family move one of its lessons to an open time, or confirm cancelling it.
    const ChangeLessonDialog = ({ changing, getOpenTimes, getDaySlots, finishChange, onClose }) => {
        const { action, item } = changing;
        const isMove = action === 'move';
        const [dateKey, setDateKey] = useState('');
        const [time, setTime] = useState('');
        const [isSaving, setIsSaving] = useState(false);
        const [error, setError] = useState('');
        const openTimes = (key) => { const [y, m, d] = key.split('-').map(Number); return getOpenTimes(y, m, d, item.poolId || null); };
        const openDays = [];
        if (isMove) {
            const day = new Date();
            for (let i = 0; i < 300; i++) {
                day.setDate(day.getDate() + 1);
                const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
                if (openTimes(key).length > 0) openDays.push(key);
            }
        }
        const times = dateKey ? openTimes(dateKey) : [];
        const chosenTime = times.includes(time) ? time : '';

        const save = async () => {
            if (isSaving) return;
            setIsSaving(true);
            setError('');
            try { await finishChange(isMove ? { dateKey, time: chosenTime } : null); }
            catch (e) {
                console.error('Change failed:', e);
                setIsSaving(false);
                setError(e instanceof SwimBookings.SlotTakenError
                    ? 'Someone else just took that time. Your lesson has not moved. Please choose another.'
                    : 'We could not make this change, so your lesson is still as it was. Please try again, or call 919-695-1534.');
            }
        };

        return (
            <Dialog label={isMove ? 'Reschedule lesson' : 'Cancel lesson'} onEscape={() => { if (!isSaving) onClose(); }} style={isMove ? {maxWidth: '620px', padding: 'clamp(1rem, 4vw, 2rem)'} : undefined}>
                <h4 className={isMove ? '' : 'danger'}>{isMove ? 'Reschedule lesson' : 'Cancel this lesson?'}</h4>
                <p style={{marginBottom: '1rem', lineHeight: 1.5}}><strong>{item.swimmerNames}</strong><br/>{dayLabel(item.dateKey)} at {item.time}{item.poolName && <><br/>{item.poolName}</>}</p>
                {isMove && openDays.length === 0 && <p>There are no other open times right now. Please call or text 919-695-1534.</p>}
                {isMove && openDays.length > 0 && (
                    <>
                        <MoveCalendar {...{openDays, getDaySlots}} poolId={item.poolId || null} current={item.dateKey} selected={dateKey} disabled={isSaving} onSelect={(key) => { setDateKey(key); setTime(openTimes(key)[0]); }} />
                        <div className="move-choice" role="status">
                            {!dateKey ? <p>Choose a day with an available time.</p>
                                : !chosenTime ? <p>That time was just taken. Please choose another.</p>
                                : <p><s>{dayLabel(item.dateKey)} at {item.time}</s><br/><strong>{dayLabel(dateKey)} at {chosenTime}</strong></p>}
                        </div>
                        {dateKey && times.length > 0 && <div className="form-group"><label htmlFor="move-time">New time</label><select id="move-time" className="form-select" value={chosenTime} disabled={isSaving} onChange={(e) => setTime(e.target.value)}>{!chosenTime && <option value="">Choose a time</option>}{times.map(t => <option key={t} value={t}>{t}</option>)}</select></div>}
                    </>
                )}
                {error && <p className="booking-error" role="alert" style={{marginBottom: 0}}>{error}</p>}
                <div className="btn-row">
                    {(!isMove || openDays.length > 0) && <button type="button" onClick={save} disabled={isSaving || (isMove && !chosenTime)} className={`btn ${isMove ? 'btn-success' : 'btn-danger'}`}>{isSaving ? 'Saving…' : isMove ? 'Move lesson' : 'Yes, cancel it'}</button>}
                    <button type="button" onClick={onClose} disabled={isSaving} className="btn btn-secondary">Keep it as it is</button>
                </div>
            </Dialog>
        );
    };

    const LessonsPage = ({ familySchedule, state, canChange, pools, changeLesson, getOpenTimes, getDaySlots, forgetFamily }) => {
        const [changing, setChanging] = useState(null); // { action: 'move' or 'cancel', item }
        const [changeResult, setChangeResult] = useState('');
        const lessons = getUpcomingLessons(familySchedule.booked, familySchedule.cancelled, pools);
        const homePage = window.location.pathname;
        // Changes not emailed yet (see changes.js)
        const [unsent, setUnsent] = useState(() => LessonChanges.pending().length);
        const [isSending, setIsSending] = useState(false);
        useEffect(() => {
            const update = ({ detail }) => {
                setUnsent(LessonChanges.pending().length);
                if (detail) setChangeResult({
                    sent: "All done. We've emailed you a confirmation of your changes.",
                    partial: 'Your changes are saved and Coach Conor has been told, but your confirmation email could not be sent.',
                    failed: 'Your changes are saved, but the email could not be sent. Please click Done to try again.'
                }[detail]);
            };
            window.addEventListener('lessonchanges', update);
            return () => window.removeEventListener('lessonchanges', update);
        }, []);
        const finish = async () => { setIsSending(true); await LessonChanges.send(); setIsSending(false); };
        useEffect(() => { document.title = 'Your lessons | Swim for Life'; }, []);

        const finishChange = async (to) => {
            const { action, item } = changing;
            const from = { dateKey: item.dateKey, time: item.time };
            await changeLesson({ ...item.lesson, ...from }, to);
            setChanging(null);
            const done = action === 'move'
                ? `${item.swimmerNames}'s lesson on ${dayLabel(from.dateKey)} at ${from.time} has been moved to ${dayLabel(to.dateKey)} at ${to.time}.`
                : `${item.swimmerNames}'s lesson on ${dayLabel(from.dateKey)} at ${from.time} has been cancelled.`;
            setChangeResult(done);
            LessonChanges.add({ lesson: item.lesson, from, to }, pools);
        };
        const start = (action, item) => { setChangeResult(''); setChanging({ action, item }); };

        return (
            <div className="lessons-page">
                <header><a href={homePage}>Swim for Life</a><h1>Your Lessons</h1></header>
                <main>
                    <div role="status">{changeResult && <p className="my-lesson-result">{changeResult}</p>}</div>
                    {state === 'loading' && <p>Loading your lessons…</p>}
                    {state === 'error' && <p role="alert">Your lessons could not be loaded. Please check your connection and refresh, or call or text <a href="tel:+19196951534">919-695-1534</a>.</p>}
                    {state === 'none' && <p>To see your lessons, open the private link in your latest email from Swim for Life. If you can't find it, call or text <a href="tel:+19196951534">919-695-1534</a> and Coach Conor will send you a new one.</p>}
                    {state === 'ready' && lessons.length === 0 && <p>You have no upcoming lessons.</p>}
                    {state === 'ready' && lessons.length > 0 && <>
                        <p className="lessons-intro">{canChange ? 'You can reschedule or cancel up to 24 hours before a lesson.' : 'Lessons can\'t be changed online right now. To make a change, call or text 919-695-1534.'}</p>
                        <div className="my-lessons">
                            {lessons.map(l => (
                                <div key={l.lesson.id} className="my-lesson">
                                    <div>
                                        <div className="my-lesson-when">{dayLabel(l.dateKey)} at {l.time}</div>
                                        <div className="my-lesson-who">{l.swimmerNames}</div>
                                        {l.poolName && <div className="my-lesson-who">{l.poolName}{l.poolAddress && `, ${l.poolAddress}`}</div>}
                                    </div>
                                    {canChange && (SwimBookings.canChangeOnline(l.dateKey, l.time) ? (
                                        <div className="my-lesson-actions">
                                            <button type="button" aria-label={`Reschedule ${dayLabel(l.dateKey)} at ${l.time}`} onClick={() => start('move', l)}>Reschedule</button>
                                            <button type="button" className="cancel" aria-label={`Cancel ${dayLabel(l.dateKey)} at ${l.time}`} onClick={() => start('cancel', l)}>Cancel</button>
                                        </div>
                                    ) : <div className="my-lesson-late">Less than 24 hours away. To change it, call <a href="tel:+19196951534">919-695-1534</a>.</div>)}
                                </div>
                            ))}
                        </div>
                    </>}
                    <a className="btn btn-primary lessons-book" href={homePage}>Book more lessons</a>
                    {state === 'ready' && <button type="button" className="lessons-forget" onClick={async () => { await finish(); setChangeResult(''); forgetFamily(); }}>Shared computer? Remove my details from this device</button>}
                </main>
                {unsent > 0 && (
                    <div className="unsent-changes" role="region" aria-label="Changes not emailed yet">
                        <p><strong>{unsent === 1 ? '1 change saved.' : `${unsent} changes saved.`}</strong> Keep making changes, or click Done to get one email with all of them.</p>
                        <button type="button" className="btn btn-success" disabled={isSending} onClick={finish}>{isSending ? 'Sending…' : 'Done'}</button>
                    </div>
                )}
                {changing && <ChangeLessonDialog {...{changing, getOpenTimes, getDaySlots, finishChange}} onClose={() => setChanging(null)} />}
            </div>
        );
    };
