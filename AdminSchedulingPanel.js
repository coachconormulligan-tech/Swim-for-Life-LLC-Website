    const AdminSchedulingPanel = ({ chosenYear, setChosenYear, blockedDates, setBlockedDates, blockedWeekdays, dateWindowStart, dateWindowEnd, handleStartDateChange, handleEndDateChange, setDateWindowStart, setDateWindowEnd, toggleBlockedDate, toggleBlockedWeekday, isDateBlocked, bookedLessons, cancelledLessons, firstAvailableDate, saveSettings, weekdayTimeSettings, setWeekdayTimeSettings, dateTimeSettings, setDateTimeSettings, pools, setPools, poolSettings, setPoolSettings, savePools, savePoolSettings }) => {
        const [currentDate, setCurrentDate] = useState(new Date(firstAvailableDate.getFullYear(), firstAvailableDate.getMonth(), 1));
        const [editingWeekday, setEditingWeekday] = useState(null);
        const [tempTimes, setTempTimes] = useState([]);
        const [showTimeWarning, setShowTimeWarning] = useState(false);
        const [pendingEditDay, setPendingEditDay] = useState(null);
        const [lessonsOnPendingDay, setLessonsOnPendingDay] = useState(0);
        // Pool management state
        const [selectedAdminPool, setSelectedAdminPool] = useState('');
        const [showAddPoolForm, setShowAddPoolForm] = useState(false);
        const [newPoolName, setNewPoolName] = useState('');
        const [newPoolAddress, setNewPoolAddress] = useState('');
        const [editingPoolId, setEditingPoolId] = useState(null);
        const [editPoolName, setEditPoolName] = useState('');
        const [editPoolAddress, setEditPoolAddress] = useState('');
        const [showDeletePoolConfirm, setShowDeletePoolConfirm] = useState(false);
        const [deletingPool, setDeletingPool] = useState(null);
        const [copyYearChoice, setCopyYearChoice] = useState(null);
        // Per-date editor state
        const [editingDate, setEditingDate] = useState(null); // { year, month, day, dateKey }
        const [dateEditTimes, setDateEditTimes] = useState([]);
        const [dateEditCustomize, setDateEditCustomize] = useState(false);
        const [dateEditBlocked, setDateEditBlocked] = useState(false);
        const getMonthData = (date) => ({ year: date.getFullYear(), month: date.getMonth(), firstDay: new Date(date.getFullYear(), date.getMonth(), 1).getDay(), daysInMonth: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() });
        const getActiveLessons = (dateKey) => (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));

        // Pool management helpers
        const addPool = () => {
            if (!newPoolName.trim()) return;
            const id = `pool-${Date.now()}`;
            const newPools = [...(pools || []), { id, name: newPoolName.trim(), address: newPoolAddress.trim() }];
            setPools(newPools);
            savePools(newPools);
            const newPs = { ...(poolSettings || {}), [id]: { weekdayTimeSettings: {}, dateWindowStart: '', dateWindowEnd: '', blockedDates: [], blockedWeekdays: [] } };
            setPoolSettings(newPs);
            savePoolSettings(newPs);
            setNewPoolName('');
            setNewPoolAddress('');
            setShowAddPoolForm(false);
            setSelectedAdminPool(id);
        };

        const savePoolEdit = () => {
            if (!editingPoolId || !editPoolName.trim()) return;
            const newPools = (pools || []).map(p => p.id === editingPoolId ? { ...p, name: editPoolName.trim(), address: editPoolAddress.trim() } : p);
            setPools(newPools);
            savePools(newPools);
            setEditingPoolId(null);
        };

        const confirmDeletePool = () => {
            if (!deletingPool) return;
            const newPools = (pools || []).filter(p => p.id !== deletingPool.id);
            setPools(newPools);
            savePools(newPools);
            const newPs = { ...(poolSettings || {}) };
            delete newPs[deletingPool.id];
            setPoolSettings(newPs);
            savePoolSettings(newPs);
            if (selectedAdminPool === deletingPool.id) setSelectedAdminPool('');
            setDeletingPool(null);
            setShowDeletePoolConfirm(false);
        };

        // Upcoming lessons at a pool, in every year unless one is given
        const getPoolLessonCount = (poolId, inYear) => {
            let count = 0;
            const today = new Date(); today.setHours(0,0,0,0);
            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                if (new Date(y, m, d) >= today && (!inYear || y === inYear)) {
                    lessons.forEach(l => {
                        if (l.poolId === poolId && !cancelledLessons.has(`${dateKey}-${l.time}`)) count++;
                    });
                }
            });
            return count;
        };

        // Per-pool setting helpers
        const getPoolSetting = (key, fallback = null) => {
            if (!selectedAdminPool || !poolSettings || !poolSettings[selectedAdminPool]) return fallback;
            return poolSettings[selectedAdminPool][key] ?? fallback;
        };

        const updatePoolSetting = (key, value) => changePool(pool => ({ ...pool, [key]: value }));
        // Dates and weekly times belong to the chosen year. Change several in one call: separate
        // calls would each start from the old settings, so only the last would stick.
        const updateYear = (changes) => changePool(pool => withYear(pool, chosenYear, changes));
        const changePool = (change) => {
            if (!selectedAdminPool) return;
            const current = poolSettings && poolSettings[selectedAdminPool] ? poolSettings[selectedAdminPool] : { weekdayTimeSettings: {}, dateWindowStart: '', dateWindowEnd: '', blockedDates: [], blockedWeekdays: [] };
            const newPs = { ...(poolSettings || {}), [selectedAdminPool]: change(current) };
            setPoolSettings(newPs);
            savePoolSettings(newPs);
        };

        // Count lessons on a specific weekday for the selected pool, in every year unless one is given
        const countLessonsOnWeekday = (dayIndex, inYear) => {
            const today = new Date(); today.setHours(0,0,0,0);
            let count = 0;

            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                const lessonDate = new Date(y, m, d);
                if (lessonDate.getDay() === dayIndex && lessonDate >= today && (!inYear || y === inYear)) {
                    lessons.forEach(lesson => {
                        // Count only lessons at the selected admin pool (or all if no pool selected)
                        const poolMatch = !selectedAdminPool || lesson.poolId === selectedAdminPool;
                        if (poolMatch && !cancelledLessons.has(`${dateKey}-${lesson.time}`)) {
                            count++;
                        }
                    });
                }
            });

            return count;
        };

        const handleEditClick = (dayIndex, currentTimes) => {
            const lessonCount = countLessonsOnWeekday(dayIndex, selectedAdminPool ? chosenYear : null);
            if (lessonCount > 0) {
                setPendingEditDay(dayIndex);
                setLessonsOnPendingDay(lessonCount);
                setTempTimes([...currentTimes]);
                setShowTimeWarning(true);
            } else {
                setEditingWeekday(dayIndex);
                setTempTimes([...currentTimes]);
            }
        };

        const confirmTimeEdit = () => {
            setEditingWeekday(pendingEditDay);
            setShowTimeWarning(false);
            setPendingEditDay(null);
        };

        // Weekday header is red only when that day has no time slots configured
        const isWeekdayBlocked = (dayIndex) => {
            const dayTimes = effWeekdayTimes[dayIndex];
            if (dayTimes !== undefined && dayTimes.length === 0) return true;
            if (!selectedAdminPool && blockedWeekdays && blockedWeekdays.has(dayIndex)) return true;
            return false;
        };

        const handleClearWindow = () => {
            if (selectedAdminPool) {
                updateYear({ dateWindowStart: '', dateWindowEnd: '' });
            } else {
                setDateWindowStart('');
                setDateWindowEnd('');
                saveSettings(blockedDates, blockedWeekdays, '', '');
            }
        };

        // Effective values — pool-specific when a pool is selected, global otherwise
        const poolData = selectedAdminPool && poolSettings && poolSettings[selectedAdminPool]
            ? yearSettings(poolSettings[selectedAdminPool], chosenYear)
            : null;
        // Closed until it gets dates: either cleared, or using another year's
        const needsDates = !!poolData && (poolData.dateWindowStart === NO_DATES || (!(poolSettings[selectedAdminPool].years || {})[chosenYear] && !datesReach(poolData, chosenYear)));
        const effWindowStart = needsDates ? '' : poolData ? (poolData.dateWindowStart || '') : dateWindowStart;
        const effWindowEnd = needsDates ? '' : poolData ? (poolData.dateWindowEnd || '') : dateWindowEnd;
        const effBlockedDatesSet = poolData ? new Set(poolData.blockedDates || []) : blockedDates;
        const effWeekdayTimes = poolData ? (poolData.weekdayTimeSettings || {}) : weekdayTimeSettings;

        // The calendar stays in the chosen year. A newly chosen year opens where its window starts,
        // or in January, and this year opens on this month. The arrows change the chosen year when they pass December or January.
        const openingMonth = () => {
            const start = [new Date(), effWindowStart && parseLocalDate(effWindowStart)].find(d => d && d.getFullYear() === chosenYear);
            return new Date(chosenYear, start ? start.getMonth() : 0, 1);
        };
        const shownMonth = currentDate.getFullYear() === chosenYear ? currentDate : openingMonth();
        const { year, month, firstDay, daysInMonth } = getMonthData(shownMonth);
        const monthName = shownMonth.toLocaleString('default', { month: 'long' });
        const showMonth = (date) => { setCurrentDate(date); setChosenYear(date.getFullYear()); };
        const windowNote = needsDates || !datesReach({ dateWindowStart: effWindowStart, dateWindowEnd: effWindowEnd }, chosenYear) ? <><strong>No dates are open in {chosenYear}.</strong> {poolData ? 'Choose a start date, or copy another year above.' : 'There is one date window, so changing these dates replaces them.'}</>
            : !effWindowStart && !effWindowEnd ? <strong>No dates are set, so every day in {chosenYear} is open.</strong> : null;

        // Copying a year: every pool's dates and weekly times
        const thisYear = new Date().getFullYear();
        const poolsWithDatesIn = (year) => (pools || []).filter(p => poolSettings && poolSettings[p.id] && yearsWithDates(poolSettings[p.id]).includes(year));
        const yearsToCopy = chosenYear < thisYear ? [] : [...new Set((pools || []).flatMap(p => poolSettings && poolSettings[p.id] ? yearsWithDates(poolSettings[p.id]) : []))].filter(y => y !== chosenYear).sort((a, b) => b - a);
        const copyFrom = yearsToCopy.includes(copyYearChoice) ? copyYearChoice : yearsToCopy.find(y => y < chosenYear) || yearsToCopy[0];
        const copySettings = () => {
            const copied = poolsWithDatesIn(copyFrom);
            const newPs = { ...poolSettings, ...Object.fromEntries(copied.map(p => [p.id, copyYear(poolSettings[p.id], copyFrom, chosenYear)])) };
            const day = (text) => parseLocalDate(text).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
            const list = copied.map(p => { const s = yearSettings(newPs[p.id], chosenYear); return `${p.name}: ${day(s.dateWindowStart)} to ${day(s.dateWindowEnd)}`; });
            const replaced = copied.filter(p => poolsWithDatesIn(chosenYear).includes(p)).map(p => p.name);
            if (!confirm([`Copy each pool's dates and weekly times from ${copyFrom} to ${chosenYear}?`, list.join('\n'),
                chosenYear + ' lessons on these dates can be booked right away.' + (replaced.length ? ` This replaces what ${chosenYear} has now for ${replaced.join(' and ')}.` : ''),
                'Blocked days and one-day time changes are not copied. Booked lessons stay as they are.'].join('\n\n'))) return;
            setPoolSettings(newPs);
            savePoolSettings(newPs);
            setEditingWeekday(null);
        };

        const handleEffectiveStartDateChange = (value) => {
            if (selectedAdminPool) {
                let newEnd = effWindowEnd;
                if (value) { const s = new Date(value); s.setMonth(s.getMonth() + 3); newEnd = s.toISOString().split('T')[0]; }
                updateYear({ dateWindowStart: value, dateWindowEnd: newEnd });
            } else { handleStartDateChange(value); }
        };
        const handleEffectiveEndDateChange = (value) => {
            if (selectedAdminPool) { updateYear({ dateWindowEnd: value }); }
            else { handleEndDateChange(value); }
        };
        const toggleEffectiveBlockedDate = (dateKey) => {
            if (selectedAdminPool) {
                const cur = poolData?.blockedDates || [];
                updatePoolSetting('blockedDates', cur.includes(dateKey) ? cur.filter(d => d !== dateKey) : [...cur, dateKey]);
            } else { toggleBlockedDate(dateKey); }
        };

        // Per-date override helpers
        const effDateOverrides = poolData ? (poolData.dateTimeSettings || {}) : (dateTimeSettings || {});
        const effBlockedDatesList = poolData ? (poolData.blockedDates || []) : null; // null means use global Set

        // Routes a global (no-pool) block toggle through toggleBlockedDate so the
        // "cancel existing lessons" confirmation modal fires when needed.
        const setDateBlockedFlag = (dateKey, blocked) => {
            if (blocked !== blockedDates.has(dateKey)) toggleBlockedDate(dateKey);
        };

        const openDateEditor = (year, month, day) => {
            const dateKey = `${year}-${month}-${day}`;
            const hasOverride = Object.prototype.hasOwnProperty.call(effDateOverrides, dateKey);
            const current = hasOverride
                ? effDateOverrides[dateKey]
                : (effWeekdayTimes[new Date(year, month, day).getDay()] !== undefined
                    ? effWeekdayTimes[new Date(year, month, day).getDay()]
                    : [...DEFAULT_LESSON_TIMES]);
            const blockedNow = selectedAdminPool
                ? (poolData?.blockedDates || []).includes(dateKey)
                : blockedDates.has(dateKey);
            setEditingDate({ year, month, day, dateKey });
            setDateEditBlocked(blockedNow);
            setDateEditCustomize(hasOverride);
            setDateEditTimes([...current]);
        };

        const closeDateEditor = () => { setEditingDate(null); setDateEditTimes([]); setDateEditCustomize(false); setDateEditBlocked(false); };

        const saveDateEditor = () => {
            if (!editingDate) return;
            const { dateKey } = editingDate;
            // Build the new per-date time override map
            const newOverrides = { ...effDateOverrides };
            if (dateEditCustomize) {
                newOverrides[dateKey] = [...dateEditTimes];
            } else {
                delete newOverrides[dateKey];
            }

            if (selectedAdminPool) {
                // Pool case: write blockedDates AND dateTimeSettings together in a single
                // setPoolSettings/savePoolSettings call. Splitting them into two updates makes
                // the second read a stale `poolSettings` closure and overwrite the first
                // (e.g. blocking a date got clobbered by the time-override write).
                const cur = poolSettings && poolSettings[selectedAdminPool]
                    ? poolSettings[selectedAdminPool]
                    : { weekdayTimeSettings: {}, dateWindowStart: '', dateWindowEnd: '', blockedDates: [], blockedWeekdays: [] };
                const curBlocked = cur.blockedDates || [];
                const newBlocked = dateEditBlocked
                    ? (curBlocked.includes(dateKey) ? curBlocked : [...curBlocked, dateKey])
                    : curBlocked.filter(d => d !== dateKey);
                const newPs = { ...(poolSettings || {}), [selectedAdminPool]: { ...cur, blockedDates: newBlocked, dateTimeSettings: newOverrides } };
                setPoolSettings(newPs);
                savePoolSettings(newPs);
                closeDateEditor();
                return;
            }

            // Global case. Blocking a date that has active lessons needs the cancel-lessons
            // confirmation modal, so route that one case through toggleBlockedDate and let the
            // modal finish the block. Save the time override now regardless.
            const hasActiveLessons = (bookedLessons[dateKey] || [])
                .some(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
            const willBlockWithLessons = dateEditBlocked && !blockedDates.has(dateKey) && hasActiveLessons;
            if (willBlockWithLessons) {
                setDateTimeSettings(newOverrides);
                saveSettings(blockedDates, blockedWeekdays, dateWindowStart, dateWindowEnd, weekdayTimeSettings, newOverrides);
                setDateBlockedFlag(dateKey, true); // opens the cancel-lessons modal
                closeDateEditor();
                return;
            }
            // No confirmation needed — write blocked state and the time override atomically so
            // the UI refreshes and neither change clobbers the other.
            const newBlocked = new Set(blockedDates);
            if (dateEditBlocked) newBlocked.add(dateKey);
            else newBlocked.delete(dateKey);
            setBlockedDates(newBlocked);
            setDateTimeSettings(newOverrides);
            saveSettings(newBlocked, blockedWeekdays, dateWindowStart, dateWindowEnd, weekdayTimeSettings, newOverrides);
            closeDateEditor();
        };

        const resetDateEditor = () => {
            if (!editingDate) return;
            const { dateKey } = editingDate;
            const newOverrides = { ...effDateOverrides };
            delete newOverrides[dateKey];
            setDateEditBlocked(false);

            if (selectedAdminPool) {
                // Clear the time override AND unblock the date in a single atomic write so
                // neither change overwrites the other from a stale poolSettings closure.
                const cur = poolSettings && poolSettings[selectedAdminPool]
                    ? poolSettings[selectedAdminPool]
                    : { weekdayTimeSettings: {}, dateWindowStart: '', dateWindowEnd: '', blockedDates: [], blockedWeekdays: [] };
                const newBlocked = (cur.blockedDates || []).filter(d => d !== dateKey);
                const newPs = { ...(poolSettings || {}), [selectedAdminPool]: { ...cur, blockedDates: newBlocked, dateTimeSettings: newOverrides } };
                setPoolSettings(newPs);
                savePoolSettings(newPs);
                closeDateEditor();
                return;
            }

            // Global case: clear the override and unblock the date in one atomic write.
            // (Unblocking never needs the cancel-lessons confirmation.)
            const newBlocked = new Set(blockedDates);
            newBlocked.delete(dateKey);
            setBlockedDates(newBlocked);
            setDateTimeSettings(newOverrides);
            saveSettings(newBlocked, blockedWeekdays, dateWindowStart, dateWindowEnd, weekdayTimeSettings, newOverrides);
            closeDateEditor();
        };

        return (
            <div className="admin-scheduling">
                <h3>Availability Settings</h3>

                {/* ── Pool Management ── */}
                <div style={{marginBottom: '2rem', background: 'white', borderRadius: 'var(--radius-card)', padding: '1.5rem', border: '1px solid var(--line)'}}>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem'}}>
                        <h4 style={{margin: 0, color: 'var(--navy)'}}>Pool Management</h4>
                        {!showAddPoolForm && <button className="btn btn-primary" onClick={() => setShowAddPoolForm(true)}>+ Add Pool</button>}
                    </div>


                    {showAddPoolForm && (
                        <div style={{background: 'var(--blue-pale)', border: '1px solid var(--blue-line)', borderRadius: 'var(--radius)', padding: '1rem', marginBottom: '1rem'}}>
                            <div style={{display: 'grid', gap: '0.5rem', marginBottom: '0.75rem'}}>
                                <input type="text" value={newPoolName} onChange={(e) => setNewPoolName(e.target.value)} placeholder="Pool name (e.g. Wood Valley Pool)" className="form-input" style={{margin: 0}} />
                                <input type="text" value={newPoolAddress} onChange={(e) => setNewPoolAddress(e.target.value)} placeholder="Address (e.g. 123 Main St, Raleigh NC)" className="form-input" style={{margin: 0}} />
                            </div>
                            <div style={{display: 'flex', gap: '0.5rem'}}>
                                <button className="btn btn-primary btn-small" onClick={addPool} disabled={!newPoolName.trim()}>Save Pool</button>
                                <button className="btn btn-secondary btn-small" onClick={() => { setShowAddPoolForm(false); setNewPoolName(''); setNewPoolAddress(''); }}>Cancel</button>
                            </div>
                        </div>
                    )}

                    {(!pools || pools.length === 0) ? (
                        <p style={{color: 'var(--muted)', fontSize: '0.875rem'}}>No pools added yet. Add a pool above to configure its schedule.</p>
                    ) : (
                        <div style={{display: 'grid', gap: '0.5rem'}}>
                            {pools.map(pool => {
                                const lessonCount = getPoolLessonCount(pool.id, chosenYear);
                                const isEditingThis = editingPoolId === pool.id;
                                return (
                                    <div key={pool.id} style={{padding: '0.75rem 1rem', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)'}}>
                                        {isEditingThis ? (
                                            <div style={{display: 'grid', gap: '0.5rem'}}>
                                                <input type="text" value={editPoolName} onChange={(e) => setEditPoolName(e.target.value)} className="form-input" style={{margin: 0}} placeholder="Pool name" />
                                                <input type="text" value={editPoolAddress} onChange={(e) => setEditPoolAddress(e.target.value)} className="form-input" style={{margin: 0}} placeholder="Address" />
                                                <div style={{display: 'flex', gap: '0.5rem'}}>
                                                    <button className="btn btn-primary btn-small" onClick={savePoolEdit}>Save</button>
                                                    <button className="btn btn-secondary btn-small" onClick={() => setEditingPoolId(null)}>Cancel</button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                                                <div>
                                                    <div style={{fontWeight: 600, color: 'var(--ink)'}}>{pool.name}</div>
                                                    {pool.address && <div style={{fontSize: '0.8rem', color: 'var(--muted)'}}>{pool.address}</div>}
                                                    {lessonCount > 0 && <div style={{fontSize: '0.75rem', color: 'var(--green)', marginTop: '0.25rem'}}>{lessonCount} upcoming lesson{lessonCount !== 1 ? 's' : ''} in {chosenYear}</div>}
                                                </div>
                                                <div style={{display: 'flex', gap: '0.5rem'}}>
                                                    <button className="btn btn-secondary btn-small" onClick={() => { setEditingPoolId(pool.id); setEditPoolName(pool.name); setEditPoolAddress(pool.address || ''); }}>Edit</button>
                                                    <button className="btn btn-danger-outline btn-small" onClick={() => { setDeletingPool(pool); setShowDeletePoolConfirm(true); }}>Delete</button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* ── Copying a year ── */}
                {yearsToCopy.length > 0 && (
                    <div className="copy-year">
                        <label htmlFor="copy-year">Copy each pool's dates and weekly times to {chosenYear} from</label>
                        <select id="copy-year" value={copyFrom} onChange={(e) => setCopyYearChoice(Number(e.target.value))}>
                            {yearsToCopy.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <button type="button" className="btn btn-secondary btn-small" onClick={copySettings}>Copy to {chosenYear}</button>
                    </div>
                )}

                {/* ── Pool Selector for Schedule Editing ── */}
                {pools && pools.length > 0 && (
                    <div style={{marginBottom: '1.5rem', padding: '1rem 1.25rem', background: 'var(--blue-pale)', borderRadius: 'var(--radius)', border: '1px solid var(--blue-line)'}}>
                        <label style={{fontWeight: 600, color: 'var(--navy)', marginBottom: '0.5rem', display: 'block'}}>Configure schedule for pool:</label>
                        <select value={selectedAdminPool} onChange={(e) => { setSelectedAdminPool(e.target.value); setEditingWeekday(null); }} className="form-select" style={{margin: 0}}>
                            <option value="">— Select a pool to configure —</option>
                            {pools.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        {!selectedAdminPool && <p style={{fontSize: '0.875rem', color: 'var(--muted)', marginTop: '0.5rem', marginBottom: 0}}>Select a pool above to edit its date window, blocked dates, and available time slots.</p>}
                    </div>
                )}

                {/* ── Availability Settings (shown only when a pool is selected, or no pools exist yet) ── */}
                {(selectedAdminPool || !pools || pools.length === 0) && (<>

                <div className="date-window-controls">
                    <h4>Available Date Window{selectedAdminPool && ` for ${chosenYear}`}{selectedAdminPool && pools && <span style={{fontWeight: 400, color: 'var(--muted)'}}> — {pools.find(p => p.id === selectedAdminPool)?.name}</span>}</h4>
                    <p style={{fontSize: '0.875rem', color: 'var(--muted)', marginBottom: '1rem'}}>Set a range of dates when you're available for lessons. Setting a start date will automatically set an end date 3 months later.</p>
                    {windowNote && <p className="window-note">{windowNote}</p>}
                    <div className="date-inputs">
                        <div className="date-input-group"><label htmlFor="window-start">Start Date</label><input id="window-start" type="date" value={effWindowStart} onChange={(e) => handleEffectiveStartDateChange(e.target.value)} /></div>
                        <div className="date-input-group"><label htmlFor="window-end">End Date</label><input id="window-end" type="date" disabled={needsDates} value={effWindowEnd} onChange={(e) => handleEffectiveEndDateChange(e.target.value)} /></div>
                        <button className="btn btn-secondary" onClick={handleClearWindow} disabled={needsDates} style={{flex: 'none', height: 'fit-content'}}>Clear Window</button>
                    </div>
                </div>

                <div className="admin-calendar-instructions"><strong>How to use:</strong><ul><li><strong>Click a day name</strong> to block/unblock ALL of that weekday within the window</li><li><strong>Click a specific date</strong> to block/unblock it and/or customize its time slots for that date only</li><li>If a day has lessons, you'll be asked to confirm cancellation</li></ul></div>
                <div className="calendar-container" style={{boxShadow: 'none', border: '1px solid var(--line)'}}>
                    <div className="calendar-header"><button onClick={() => showMonth(new Date(year, month - 1, 1))} className="nav-btn" aria-label="Previous month"><ChevronLeft /></button><h3>{monthName} {year}</h3><button onClick={() => showMonth(new Date(year, month + 1, 1))} className="nav-btn" aria-label="Next month"><ChevronRight /></button></div>
                    <div className="weekdays">{DAYS.map((day, i) => <div key={day} className={`weekday ${selectedAdminPool ? '' : 'clickable'} ${isWeekdayBlocked(i) ? 'blocked' : ''}`} onClick={() => !selectedAdminPool && toggleBlockedWeekday(i)}>{day}</div>)}</div>
                    <div className="days-grid">
                        {[...Array(firstDay)].map((_, i) => <div key={`e-${i}`} className="day-cell empty" />)}
                        {[...Array(daysInMonth)].map((_, i) => {
                            const day = i + 1, dateKey = `${year}-${month}-${day}`, date = new Date(year, month, day);
                            const isPast = date < new Date(new Date().setHours(0,0,0,0));
                            const isSpecBlk = effBlockedDatesSet.has(dateKey);
                            const isOutWin = isDateBlocked(year, month, day, selectedAdminPool || null) && !isSpecBlk;
                            const bookedCount = getActiveLessons(dateKey).length;
                            const hasOverride = Object.prototype.hasOwnProperty.call(effDateOverrides, dateKey);
                            let cn = 'day-cell'; if (isPast) cn += ' past'; if (isSpecBlk) cn += ' admin-blocked'; if (isOutWin) cn += ' blocked';
                            return <div key={day} onClick={() => !isPast && openDateEditor(year, month, day)} className={cn}><div className="day-number">{day}</div>{!isPast && bookedCount > 0 && <div className="slots-container">{[...Array(bookedCount)].map((_, j) => <div key={j} className="slot-bar booked" />)}</div>}{isSpecBlk && !isPast && <div style={{fontSize: '0.65rem', color: 'var(--red)', marginTop: '2px'}}>Blocked</div>}{hasOverride && !isSpecBlk && !isPast && <div style={{fontSize: '0.6rem', color: 'var(--violet)', marginTop: '2px', fontWeight: 600}}>Custom</div>}</div>;
                        })}
                    </div>
                    <div className="legend" style={{marginTop: '1.5rem'}}><div className="legend-item"><div className="legend-box" style={{background: 'var(--red-light)', borderColor: 'var(--red-line)'}}></div><span>Blocked</span></div><div className="legend-item"><div className="legend-bar" style={{background: 'var(--line-strong)'}}></div><span>Booked</span></div></div>
                </div>

                {/* Per-Weekday Time Settings */}
                <div style={{marginTop: '2rem', background: 'white', borderRadius: 'var(--radius-card)', padding: '1.5rem', border: '1px solid var(--line)'}}>
                    <h4 style={{margin: '0 0 0.5rem 0', color: 'var(--navy)'}}>Time Slots by Day</h4>
                    <p style={{fontSize: '0.875rem', color: 'var(--muted)', marginBottom: '1rem'}}>
                        Configure which time slots are available for each day of the week, and the order they're offered.
                        The first slot listed is offered first; subsequent slots open when the previous one is booked. {selectedAdminPool ? `These are for ${chosenYear}. Other years keep their own.` : 'These apply to every year.'}
                    </p>

                    <div style={{display: 'grid', gap: '0.75rem'}}>
                        {DAYS.map((dayName, dayIndex) => {
                            const isBlocked = !selectedAdminPool && blockedWeekdays.has(dayIndex);
                            const currentTimes = effWeekdayTimes[dayIndex] !== undefined ? effWeekdayTimes[dayIndex] : DEFAULT_LESSON_TIMES;
                            const hasNoTimes = effWeekdayTimes[dayIndex] !== undefined && effWeekdayTimes[dayIndex].length === 0;
                            const isEditing = editingWeekday === dayIndex;
                            const lessonCount = countLessonsOnWeekday(dayIndex, chosenYear);

                            return (
                                <div key={dayIndex} style={{
                                    padding: '1rem',
                                    borderRadius: 'var(--radius)',
                                    background: isBlocked ? 'var(--red-light)' : hasNoTimes ? 'var(--amber-light)' : 'var(--surface)',
                                    border: `1px solid ${isBlocked ? 'var(--red-line)' : hasNoTimes ? 'var(--amber-line)' : 'var(--line)'}`,
                                    opacity: isBlocked ? 0.6 : 1
                                }}>
                                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isEditing ? '1rem' : 0}}>
                                        <div>
                                            <span style={{fontWeight: 600, color: isBlocked ? 'var(--red)' : hasNoTimes ? 'var(--amber)' : 'var(--ink)'}}>{dayName}</span>
                                            {isBlocked && <span style={{marginLeft: '0.5rem', fontSize: '0.75rem', color: 'var(--red)'}}>(Blocked)</span>}
                                            {!isBlocked && hasNoTimes && <span style={{marginLeft: '0.5rem', fontSize: '0.75rem', color: 'var(--amber)'}}>(No times - blocked for booking)</span>}
                                            {lessonCount > 0 && <span style={{marginLeft: '0.5rem', fontSize: '0.75rem', color: 'var(--green)'}}>• {lessonCount} lesson{lessonCount !== 1 ? 's' : ''} booked in {chosenYear}</span>}
                                        </div>
                                        {!isBlocked && !isEditing && (
                                            <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem'}}>
                                                {!hasNoTimes && (
                                                    <span style={{fontSize: '0.875rem', color: 'var(--muted)'}}>
                                                        {currentTimes.length} slot{currentTimes.length !== 1 ? 's' : ''}: {currentTimes.slice(0, 3).join(', ')}{currentTimes.length > 3 ? '...' : ''}
                                                    </span>
                                                )}
                                                <button className="btn btn-secondary btn-small"
                                                    onClick={() => handleEditClick(dayIndex, currentTimes)}
                                                >Edit</button>
                                            </div>
                                        )}
                                        {!isBlocked && isEditing && (
                                            <div style={{display: 'flex', gap: '0.5rem'}}>
                                                <button className="btn btn-primary btn-small"
                                                    onClick={() => {
                                                        if (selectedAdminPool) {
                                                            updateYear({ weekdayTimeSettings: { ...effWeekdayTimes, [dayIndex]: tempTimes } });
                                                        } else {
                                                            const newSettings = { ...weekdayTimeSettings, [dayIndex]: tempTimes };
                                                            setWeekdayTimeSettings(newSettings);
                                                            saveSettings(blockedDates, blockedWeekdays, dateWindowStart, dateWindowEnd, newSettings);
                                                        }
                                                        setEditingWeekday(null);
                                                    }}
                                                >Save</button>
                                                <button className="btn btn-secondary btn-small"
                                                    onClick={() => setEditingWeekday(null)}
                                                >Cancel</button>
                                            </div>
                                        )}
                                    </div>

                                    {!isBlocked && isEditing && (
                                        <div>
                                            <p style={{fontSize: '0.75rem', color: 'var(--muted)', marginBottom: '0.75rem'}}>
                                                The first slot is offered first, then the next when it's booked, and so on.
                                            </p>

                                            {/* Current selected times - orderable list */}
                                            <div style={{marginBottom: '1rem'}}>
                                                <label style={{fontSize: '0.75rem', fontWeight: 500, color: 'var(--text)', marginBottom: '0.5rem', display: 'block'}}>Selected Times (in order):</label>
                                                {tempTimes.length === 0 ? (
                                                    <p style={{fontSize: '0.75rem', color: 'var(--faint)', fontStyle: 'italic'}}>No times selected. Add times below.</p>
                                                ) : (
                                                    <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.5rem'}}>
                                                        {tempTimes.map((time, idx) => (
                                                            <div key={time} style={{display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.375rem 0.5rem', background: 'var(--blue-light)', borderRadius: 'var(--radius)', fontSize: '0.75rem', color: 'var(--navy)'}}>
                                                                <span style={{fontWeight: 600, color: 'var(--muted)', marginRight: '0.25rem'}}>{idx + 1}.</span>
                                                                {time}
                                                                <div style={{display: 'flex', flexDirection: 'column', marginLeft: '0.25rem'}}>
                                                                    {idx > 0 && <button onClick={() => { const t=[...tempTimes]; [t[idx],t[idx-1]]=[t[idx-1],t[idx]]; setTempTimes(t); }} style={{background:'none',border:'none',cursor:'pointer',padding:0,lineHeight:1,fontSize:'0.625rem'}}>▲</button>}
                                                                    {idx < tempTimes.length - 1 && <button onClick={() => { const t=[...tempTimes]; [t[idx],t[idx+1]]=[t[idx+1],t[idx]]; setTempTimes(t); }} style={{background:'none',border:'none',cursor:'pointer',padding:0,lineHeight:1,fontSize:'0.625rem'}}>▼</button>}
                                                                </div>
                                                                <button onClick={() => setTempTimes(tempTimes.filter(t => t !== time))} style={{background:'none',border:'none',cursor:'pointer',color:'var(--red)',fontWeight:'bold',marginLeft:'0.25rem',fontSize:'0.875rem'}}>×</button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Available times to add */}
                                            <div>
                                                <label style={{fontSize: '0.75rem', fontWeight: 500, color: 'var(--text)', marginBottom: '0.5rem', display: 'block'}}>Available Times (click to add):</label>
                                                <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.375rem'}}>
                                                    {ALL_LESSON_TIMES.filter(t => !tempTimes.includes(t)).map(time => (
                                                        <button className="btn btn-secondary btn-small" key={time} onClick={() => setTempTimes([...tempTimes, time])}>{time}</button>
                                                    ))}
                                                </div>
                                            </div>

                                            {/* Quick actions */}
                                            <div style={{marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--line)', display: 'flex', gap: '0.5rem', flexWrap: 'wrap'}}>
                                                <button className="btn btn-secondary btn-small" onClick={() => setTempTimes([...DEFAULT_LESSON_TIMES])}>Reset to Default</button>
                                                <button className="btn btn-danger-outline btn-small" onClick={() => setTempTimes([])}>Clear All</button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                </>)} {/* end availability section */}

                {/* ── Modals ── */}
                {showTimeWarning && (
                    <div className="modal-overlay">
                        <div className="modal">
                            <h4 className="warning">⚠️ Existing Lessons Found</h4>
                            <p>There {lessonsOnPendingDay === 1 ? 'is' : 'are'} <strong>{lessonsOnPendingDay} lesson{lessonsOnPendingDay !== 1 ? 's' : ''}</strong> already scheduled on {DAYS[pendingEditDay]}s{selectedAdminPool && pools && ` in ${chosenYear} at ${pools.find(p => p.id === selectedAdminPool)?.name}`}.</p>
                            <p style={{fontSize: '0.875rem', color: 'var(--muted)', marginTop: '0.75rem'}}>
                                Changing the time slots may cause conflicts with existing bookings. If you remove a time slot that has an active lesson, customers may not see their booking correctly.
                            </p>
                            <div style={{background: 'var(--amber-light)', padding: '0.75rem', borderRadius: 'var(--radius)', marginTop: '1rem', fontSize: '0.875rem', color: 'var(--amber)'}}>
                                <strong>Recommendation:</strong> Only add new time slots or reorder existing ones. Avoid removing time slots that may have active bookings.
                            </div>
                            <div className="btn-row" style={{marginTop: '1.5rem'}}>
                                <button onClick={confirmTimeEdit} className="btn btn-primary">Continue Editing</button>
                                <button onClick={() => { setShowTimeWarning(false); setPendingEditDay(null); }} className="btn btn-secondary">Cancel</button>
                            </div>
                        </div>
                    </div>
                )}

                {editingDate && (() => {
                    const { year, month, day, dateKey } = editingDate;
                    const dow = new Date(year, month, day).getDay();
                    const weekdayDefault = effWeekdayTimes[dow] !== undefined ? effWeekdayTimes[dow] : DEFAULT_LESSON_TIMES;
                    const dateLabel = new Date(year, month, day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
                    const lessonsOnDate = getActiveLessons(dateKey).filter(l => !selectedAdminPool || l.poolId === selectedAdminPool);
                    return (
                        <div className="modal-overlay">
                            <div className="modal" style={{maxWidth: '560px'}}>
                                <h4 style={{color: 'var(--navy)', margin: 0}}>Edit {dateLabel}</h4>
                                {lessonsOnDate.length > 0 && (
                                    <div style={{background: 'var(--amber-light)', border: '1px solid var(--amber-line)', borderRadius: 'var(--radius)', padding: '0.5rem 0.75rem', marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--amber)'}}>
                                        {lessonsOnDate.length} lesson{lessonsOnDate.length !== 1 ? 's' : ''} booked on this date. Removing a time slot with an active booking may cause issues.
                                    </div>
                                )}

                                <div style={{marginTop: '1rem', padding: '0.75rem', background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--line)'}}>
                                    <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', cursor: 'pointer'}}>
                                        <input type="checkbox" checked={dateEditBlocked} onChange={(e) => setDateEditBlocked(e.target.checked)} />
                                        <span style={{fontWeight: 600, color: 'var(--ink)'}}>Block this date entirely</span>
                                    </label>
                                    <p style={{fontSize: '0.75rem', color: 'var(--muted)', margin: '0.25rem 0 0 1.5rem'}}>No bookings will be allowed on this day.</p>
                                </div>

                                <div style={{marginTop: '0.75rem', padding: '0.75rem', background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--line)', opacity: dateEditBlocked ? 0.5 : 1}}>
                                    <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', cursor: dateEditBlocked ? 'not-allowed' : 'pointer'}}>
                                        <input type="checkbox" disabled={dateEditBlocked} checked={dateEditCustomize} onChange={(e) => {
                                            const on = e.target.checked;
                                            setDateEditCustomize(on);
                                            if (on && dateEditTimes.length === 0) setDateEditTimes([...weekdayDefault]);
                                        }} />
                                        <span style={{fontWeight: 600, color: 'var(--ink)'}}>Customize time slots for this date only</span>
                                    </label>
                                    <p style={{fontSize: '0.75rem', color: 'var(--muted)', margin: '0.25rem 0 0.5rem 1.5rem'}}>
                                        {dateEditCustomize
                                            ? `Overriding the weekday default (${weekdayDefault.length} slot${weekdayDefault.length !== 1 ? 's' : ''}).`
                                            : `Using the weekday default: ${weekdayDefault.length > 0 ? weekdayDefault.join(', ') : 'No slots'}.`}
                                    </p>

                                    {dateEditCustomize && !dateEditBlocked && (
                                        <div style={{marginTop: '0.5rem'}}>
                                            <label style={{fontSize: '0.75rem', fontWeight: 500, color: 'var(--text)', marginBottom: '0.5rem', display: 'block'}}>Selected Times (in order):</label>
                                            {dateEditTimes.length === 0 ? (
                                                <p style={{fontSize: '0.75rem', color: 'var(--faint)', fontStyle: 'italic'}}>No times selected — this date will be blocked.</p>
                                            ) : (
                                                <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.5rem'}}>
                                                    {dateEditTimes.map((time, idx) => (
                                                        <div key={time} style={{display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.375rem 0.5rem', background: 'var(--blue-light)', borderRadius: 'var(--radius)', fontSize: '0.75rem', color: 'var(--navy)'}}>
                                                            <span style={{fontWeight: 600, color: 'var(--muted)', marginRight: '0.25rem'}}>{idx + 1}.</span>
                                                            {time}
                                                            <div style={{display: 'flex', flexDirection: 'column', marginLeft: '0.25rem'}}>
                                                                {idx > 0 && <button onClick={() => { const t=[...dateEditTimes]; [t[idx],t[idx-1]]=[t[idx-1],t[idx]]; setDateEditTimes(t); }} style={{background:'none',border:'none',cursor:'pointer',padding:0,lineHeight:1,fontSize:'0.625rem'}}>▲</button>}
                                                                {idx < dateEditTimes.length - 1 && <button onClick={() => { const t=[...dateEditTimes]; [t[idx],t[idx+1]]=[t[idx+1],t[idx]]; setDateEditTimes(t); }} style={{background:'none',border:'none',cursor:'pointer',padding:0,lineHeight:1,fontSize:'0.625rem'}}>▼</button>}
                                                            </div>
                                                            <button onClick={() => setDateEditTimes(dateEditTimes.filter(t => t !== time))} style={{background:'none',border:'none',cursor:'pointer',color:'var(--red)',fontWeight:'bold',marginLeft:'0.25rem',fontSize:'0.875rem'}}>×</button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            <label style={{fontSize: '0.75rem', fontWeight: 500, color: 'var(--text)', margin: '0.75rem 0 0.5rem', display: 'block'}}>Available Times (click to add):</label>
                                            <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.375rem'}}>
                                                {ALL_LESSON_TIMES.filter(t => !dateEditTimes.includes(t)).map(time => (
                                                    <button className="btn btn-secondary btn-small" key={time} onClick={() => setDateEditTimes([...dateEditTimes, time])}>{time}</button>
                                                ))}
                                            </div>

                                            <div style={{marginTop: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap'}}>
                                                <button className="btn btn-secondary btn-small" onClick={() => setDateEditTimes([...weekdayDefault])}>Use Weekday Default</button>
                                                <button className="btn btn-danger-outline btn-small" onClick={() => setDateEditTimes([])}>Clear All</button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="btn-row" style={{marginTop: '1.25rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap'}}>
                                    <button onClick={saveDateEditor} className="btn btn-primary">Save</button>
                                    <button onClick={resetDateEditor} className="btn btn-secondary">Reset to Weekday Default</button>
                                    <button onClick={closeDateEditor} className="btn btn-secondary">Cancel</button>
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {showDeletePoolConfirm && deletingPool && (
                    <div className="modal-overlay">
                        <div className="modal">
                            <h4 className="danger">Delete Pool</h4>
                            <p>Are you sure you want to delete <strong>{deletingPool.name}</strong>? This removes it from every year, and its past lessons will no longer show a pool name. To stop lessons there in one year only, clear that year's dates instead.</p>
                            {getPoolLessonCount(deletingPool.id) > 0 && (
                                <p style={{color: 'var(--red)', fontWeight: 500, marginTop: '0.5rem'}}>
                                    Warning: This pool has {getPoolLessonCount(deletingPool.id)} upcoming lesson(s). Those lessons will remain in the system but will no longer be associated with a pool.
                                </p>
                            )}
                            <div className="btn-row" style={{marginTop: '1.5rem'}}>
                                <button onClick={confirmDeletePool} className="btn btn-danger">Delete Pool</button>
                                <button onClick={() => { setShowDeletePoolConfirm(false); setDeletingPool(null); }} className="btn btn-secondary">Cancel</button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    };
