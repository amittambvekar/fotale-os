import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi, useAuth, useBrand, BrandPill, fmtDate, todayStr } from '../lib.jsx'
import { BookingModal } from './Orders.jsx'

const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA') }

export default function Calendar() {
  const { user } = useAuth()
  const { brand } = useBrand()
  const [start, setStart] = useState(todayStr())
  const [span, setSpan] = useState(14)
  const end = addDays(start, span - 1)
  const [bookings, load] = useApi(`/bookings?brand=${brand}&start=${start}&end=${end}`, [start, span, brand])
  const [users] = useApi('/users')
  const [modal, setModal] = useState(null)
  const money = ['owner', 'frontdesk'].includes(user.role)
  const days = Array.from({ length: span }, (_, i) => addDays(start, i))
  const crewName = (ids) => (ids || []).map((c) => users?.find((u) => u.id === c)?.name).filter(Boolean).join(', ')
  return (
    <div>
      <div className="row between">
        <h1>{money ? 'Calendar' : 'My shoots'}</h1>
        {money && <button className="btn" onClick={() => setModal({})}>+ Block a slot</button>}
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="btn ghost sm" onClick={() => setStart(addDays(start, -span))}>← Earlier</button>
        <button className="btn ghost sm" onClick={() => setStart(todayStr())}>Today</button>
        <button className="btn ghost sm" onClick={() => setStart(addDays(start, span))}>Later →</button>
        <select value={span} onChange={(e) => setSpan(Number(e.target.value))} style={{ width: 130 }}><option value={7}>1 week</option><option value={14}>2 weeks</option><option value={31}>1 month</option></select>
        <span className="small muted">{fmtDate(start)} – {fmtDate(end)}</span>
      </div>
      {!bookings ? <div className="empty">Loading…</div> : days.map((d) => {
        const list = bookings.filter((b) => b.date === d)
        const isToday = d === todayStr()
        if (!list.length && span > 7 && !isToday) return null
        return (
          <div key={d} className="card" style={isToday ? { borderColor: 'var(--gold)', boxShadow: 'inset 4px 0 0 var(--gold)' } : {}}>
            <div className="row between"><strong>{new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</strong>{isToday && <span className="pill gold">Today</span>}</div>
            {list.length === 0 ? <div className="small muted" style={{ paddingTop: 6 }}>Free</div> :
              list.map((b) => (
                <div key={b.id} className="list-item">
                  <div className="pill accent">{b.start}–{b.end}</div>
                  <div className="grow">
                    <div className="title">{b.order_id ? <Link to={'/orders/' + b.order_id}>{b.title}</Link> : b.title || 'Blocked'}<BrandPill id={b.brand} /></div>
                    <div className="small muted">{b.location}{crewName(b.crew) ? ' · ' + crewName(b.crew) : ''}{b.notes ? ' · ' + b.notes : ''}</div>
                  </div>
                  {money && <button className="btn ghost sm" onClick={() => setModal({ booking: b })}>Edit</button>}
                </div>
              ))}
          </div>
        )
      })}
      {bookings && bookings.length === 0 && span > 7 && <div className="empty">No shoots in this period</div>}
      {modal && <BookingModal brand={brand === 'all' ? 'delume' : brand} users={users} booking={modal.booking} orderId={modal.booking?.order_id || ''} onClose={() => setModal(null)} onDone={() => { setModal(null); load() }} />}
    </div>
  )
}
