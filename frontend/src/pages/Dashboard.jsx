import { useState } from 'react'
import { Link } from 'react-router-dom'
import { inr, monthStr, stageLabel, useApi, useAuth, useBrand, BrandPill, fmtDate } from '../lib.jsx'

export default function Dashboard() {
  const { user } = useAuth()
  const { brand, current, nameOf } = useBrand()
  const [month, setMonth] = useState(monthStr())
  const [d] = useApi(`/dashboard?brand=${brand}&month=${month}`, [month, brand])
  if (!d) return <div className="empty">Loading…</div>
  const p = d.pnl
  return (
    <div>
      <div className="label-caps">{current ? current.name : 'All outlets'}</div>
      <div className="row between">
        <h1>Good day, {user.name.split(' ')[0]}</h1>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 170 }} />
      </div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="stat accent"><div className="label">Sales this month</div><div className="value">{inr(d.sales)}</div><div className="small muted">{d.orders_count} orders</div></div>
        <div className="stat"><div className="label">Collected</div><div className="value">{inr(d.collected)}</div></div>
        <div className="stat"><div className="label">Pending dues</div><div className="value">{inr(d.pending_dues)}</div><div className="small muted">{d.dues_count} orders</div></div>
        {p ? <div className="stat"><div className="label">Net profit</div><div className="value" style={{ color: p.net_profit < 0 ? 'var(--bad)' : 'inherit' }}>{inr(p.net_profit)}</div><div className="small muted">{p.net_margin}% margin</div></div>
          : <div className="stat"><div className="label">Open quotes</div><div className="value">{d.open_quotes}</div></div>}
      </div>

      <div className="grid g2 stack">
        <div className="card">
          <div className="row between"><h3>Today's shoots</h3><Link to="/calendar" className="small muted">Calendar →</Link></div>
          {d.today_bookings.length === 0 ? <div className="empty">No shoots today</div> :
            d.today_bookings.map((b) => (
              <Link key={b.id} to={b.order_id ? '/orders/' + b.order_id : '/calendar'} className="list-item">
                <div className="pill accent">{b.start}</div>
                <div className="grow"><div className="title">{b.title || 'Shoot'}<BrandPill id={b.brand} /></div><div className="small muted">{b.location}</div></div>
              </Link>
            ))}
        </div>
        <div className="card">
          <h3>Orders in progress</h3>
          {Object.keys(d.stage_counts).length === 0 ? <div className="empty">Nothing in progress</div> :
            Object.entries(d.stage_counts).map(([s, n]) => (
              <Link key={s} to={'/orders?stage=' + s} className="list-item"><div className="grow">{stageLabel(s)}</div><span className="pill">{n}</span></Link>
            ))}
        </div>
        <div className="card">
          <div className="row between"><h3>Overdue orders</h3><span className="pill bad">{d.overdue.length}</span></div>
          {d.overdue.length === 0 ? <div className="empty">No overdue orders</div> :
            d.overdue.map((o) => (
              <Link key={o.id} to={'/orders/' + o.id} className="list-item">
                <div className="grow"><div className="title">{o.order_no} · {o.customer_name}</div><div className="small muted">Due {fmtDate(o.due_date)} · {stageLabel(o.stage)}</div></div>
              </Link>
            ))}
        </div>
        <div className="card">
          <div className="row between"><h3>Follow-ups due</h3><Link to="/enquiries" className="small muted">{d.open_enquiries} open enquiries →</Link></div>
          {d.follow_ups_due.length === 0 ? <div className="empty">No follow-ups due</div> :
            d.follow_ups_due.map((e) => (
              <Link key={e.id} to="/enquiries" className="list-item">
                <div className="grow"><div className="title">{e.name}</div><div className="small muted">{e.interest} · {e.mobile}</div></div>
                <span className="small muted">{fmtDate(e.follow_up_date)}</span>
              </Link>
            ))}
        </div>
      </div>

      {!current && Object.keys(d.sales_by_brand || {}).length > 0 && (
        <div className="card">
          <h3>Sales by outlet</h3>
          {Object.entries(d.sales_by_brand).map(([k, v]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div className="row between small"><span>{nameOf(k)}</span><span>{inr(v)}</span></div>
              <div className="bar"><div style={{ width: (v / Math.max(d.sales, 1) * 100) + '%' }} /></div>
            </div>
          ))}
        </div>
      )}
      {p && (
        <div className="card">
          <div className="row between"><h3>Revenue by vertical</h3><Link to="/pnl" className="small muted">Full P&L →</Link></div>
          {Object.keys(p.revenue_by_vertical).length === 0 ? <div className="empty">No sales yet this month</div> :
            Object.entries(p.revenue_by_vertical).map(([k, v]) => (
              <div key={k} style={{ marginBottom: 10 }}>
                <div className="row between small"><span>{k}</span><span>{inr(v)}</span></div>
                <div className="bar"><div style={{ width: (v / Math.max(p.revenue, 1) * 100) + '%' }} /></div>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
