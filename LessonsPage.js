// The lessons page (?lessons), where a family sees, reschedules and cancels its lessons. It is
// reached from the private link in emails and isn't advertised on the main site.
    const dayLabel = (dateKey) => { const [y, m, d] = dateKey.split('-').map(Number); return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

    // Lets a family move one of its lessons to an open time, or confirm cancelling it.
    const ChangeLessonDialog = ({ changing, getOpenTimes, finishChange, onClose }) => {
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
            <Dialog label={isMove ? 'Reschedule lesson' : 'Cancel lesson'} onEscape={() => { if (!isSaving) onClose(); }}>
                <h4 className={isMove ? '' : 'danger'}>{isMove ? 'Reschedule lesson' : 'Cancel this lesson?'}</h4>
                <p style={{marginBottom: '1rem', lineHeight: 1.5}}><strong>{item.swimmerNames}</strong><br/>{dayLabel(item.dateKey)} at {item.time}{item.poolName && <><br/>{item.poolName}</>}</p>
                {isMove && openDays.length === 0 && <p>There are no other open times right now. Please call or text 919-695-1534.</p>}
                {isMove && openDays.length > 0 && (
                    <>
                        <div className="form-group"><label htmlFor="move-day">New day</label><select id="move-day" className="form-select" value={dateKey} disabled={isSaving} onChange={(e) => { setDateKey(e.target.value); setTime(e.target.value ? openTimes(e.target.value)[0] : ''); }}><option value="">Choose a day</option>{openDays.map(k => <option key={k} value={k}>{dayLabel(k)}</option>)}</select></div>
                        <div className="form-group"><label htmlFor="move-time">New time</label><select id="move-time" className="form-select" value={chosenTime} disabled={!dateKey || isSaving} onChange={(e) => setTime(e.target.value)}>{!chosenTime && <option value="">{dateKey ? 'Choose a time' : 'Choose a day first'}</option>}{times.map(t => <option key={t} value={t}>{t}</option>)}</select></div>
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

    const LessonsPage = ({ familySchedule, state, canChange, pools, changeLesson, getOpenTimes, forgetFamily }) => {
        const [changing, setChanging] = useState(null); // { action: 'move' or 'cancel', item }
        const [changeResult, setChangeResult] = useState('');
        const lessons = getUpcomingLessons(familySchedule.booked, familySchedule.cancelled, pools);
        const homePage = window.location.pathname;
        useEffect(() => { document.title = 'Your lessons | Swim for Life'; }, []);

        const finishChange = async (to) => {
            const { action, item } = changing;
            const from = { dateKey: item.dateKey, time: item.time };
            await changeLesson({ ...item.lesson, ...from }, to);
            setChanging(null);
            const done = action === 'move'
                ? `Moved to ${dayLabel(to.dateKey)} at ${to.time}.`
                : `The lesson on ${dayLabel(from.dateKey)} at ${from.time} is cancelled.`;
            setChangeResult(done);
            const sent = await LessonEmails.tellBoth(action === 'move' ? 'rescheduled' : 'cancelled', { lesson: item.lesson, familyId: item.lesson.familyId, from, to, slots: [from], pools });
            setChangeResult(`${done} ${sent ? "We've emailed you a confirmation." : 'The change is saved, but the confirmation email could not be sent.'}`);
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
                    {state === 'ready' && <button type="button" className="lessons-forget" onClick={() => { setChangeResult(''); forgetFamily(); }}>Shared computer? Remove my details from this device</button>}
                </main>
                {changing && <ChangeLessonDialog {...{changing, getOpenTimes, finishChange}} onClose={() => setChanging(null)} />}
            </div>
        );
    };
