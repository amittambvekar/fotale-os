import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, inr, fmtDate, useApi, useAuth, useBrand, toast, Modal, Field, MODES, monthStr, todayStr } from '../lib.jsx'

const range = (m) => { const [y, mo] = m.split('-').map(Number); const last = new Date(y, mo, 0).getDate(); return [`${m}-01`, `${m}-${String(last).padStart(2, '0')}`] }

export function Expenses() {
  const { user } = useAuth()
  const { brand, current, nameOf } = useBrand()
  const [month, setMonth] = useState(monthStr())
  const [s, e] = range(month)
  const [list, load] = useApi(`/expenses?brand=${brand}&start=${s}&end=${e}`, [month, brand])
  const [modal, setModal] = useState(false)
  const total = (list || []).reduce((t, x) => t + x.amount, 0)
  const direct = (list || []).filter((x) => x.group === 'direct').reduce((t, x) => t + x.amount, 0)
  return (
    <div>
      <div className="label-caps">{current ? current.name : 'All outlets'}</div>
      <div className="row between"><h1>Expenses</h1><button className="btn" onClick={() => setModal(true)}>+ Add expense</button></div>
      <input type="month" value={month} onChange={(ev) => setMonth(ev.target.value)} style={{ width: 170, marginBottom: 12 }} />
      <div className="grid g3" style={{ marginBottom: 14 }}>
        <div className="stat"><div className="label">Total</div><div className="value">{inr(total)}</div></div>
        <div className="stat"><div className="label">Direct costs</div><div className="value">{inr(direct)}</div></div>
        <div className="stat"><div className="label">Operating</div><div className="value">{inr(total - direct)}</div></div>
      </div>
      <div className="card">
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No expenses this month</div> :
          list.map((x) => (
            <div key={x.id} className="list-item">
              <div className="grow">
                <div className="title">{x.category} <span className={'pill' + (x.group === 'direct' ? ' accent' : '')}>{x.group === 'direct' ? 'Direct' : 'Operating'}</span> <span className={'pill brand-' + x.brand}>{nameOf(x.brand)}</span>{x.source === 'bill' && <span className="pill" style={{ marginLeft: 6 }}>Purchase bill</span>}{x.source === 'stock_issue' && <span className="pill" style={{ marginLeft: 6 }}>From central stock</span>}</div>
                <div className="small muted">{[fmtDate(x.date), x.vendor, x.mode?.toUpperCase(), x.note].filter(Boolean).join(' · ')}{x.order_id ? <> · <Link to={'/orders/' + x.order_id}>order</Link></> : ''}</div>
              </div>
              <strong>{inr(x.amount)}</strong>
              {user.role === 'owner' && !x.source && <button className="btn danger sm" onClick={async () => { if (window.confirm('Delete expense?')) { await api('/expenses/' + x.id, { method: 'DELETE' }); load() } }}>✕</button>}
            </div>
          ))}
      </div>
      {modal && <ExpenseModal onClose={() => setModal(false)} onDone={() => { setModal(false); load() }} />}
    </div>
  )
}

function ExpenseModal({ onClose, onDone }) {
  const { brand, brands } = useBrand()
  const [cats] = useApi('/expense-categories')
  const [orders] = useApi('/orders?stage=active&brand=' + brand)
  const [f, setF] = useState({ date: todayStr(), category: '', amount: '', mode: 'cash', vendor: '', order_id: '', brand: brand === 'all' ? '' : brand, note: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (!f.category || !f.amount) return toast('Choose category and amount', true)
    if (!f.brand && !f.order_id) return toast('Choose the outlet', true)
    try { await api('/expenses', { method: 'POST', body: { ...f, amount: Number(f.amount) } }); toast('Expense saved'); onDone() } catch (e) { toast(e.message, true) }
  }
  const groups = { direct: 'Direct costs (linked to orders)', operating: 'Operating expenses' }
  return (
    <Modal title="Add expense" onClose={onClose}>
      <div className="grid g2">
        <Field label="Category"><select value={f.category} onChange={set('category')}><option value="">Choose…</option>
          {Object.entries(groups).map(([g, l]) => <optgroup key={g} label={l}>{(cats || []).filter((c) => c.group === g).map((c) => <option key={c.id}>{c.name}</option>)}</optgroup>)}
        </select></Field>
        <Field label="Amount (₹)"><input type="number" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Date"><input type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Paid by"><select value={f.mode} onChange={set('mode')}>{MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
        <Field label="Vendor / paid to"><input value={f.vendor} onChange={set('vendor')} /></Field>
        <Field label="Outlet"><select value={f.brand} onChange={set('brand')} disabled={!!f.order_id}><option value="">Choose outlet…</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
      </div>
      <p className="small muted" style={{ marginTop: -4 }}>Each outlet keeps its own expenses. Supplier bills and stock are entered in Purchases.</p>
      <Field label="Link to order (for order profit)"><select value={f.order_id} onChange={set('order_id')}><option value="">None</option>{(orders || []).map((o) => <option key={o.id} value={o.id}>{o.order_no} · {o.customer_name}</option>)}</select></Field>
      <Field label="Note"><input value={f.note} onChange={set('note')} /></Field>
      <button className="btn block" onClick={save}>Save expense</button>
    </Modal>
  )
}

function Line({ label, value, bold, indent, neg }) {
  return (
    <div className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)', fontWeight: bold ? 600 : 400, paddingLeft: indent ? 16 : 0 }}>
      <span className={indent ? 'muted' : ''}>{label}</span><span style={{ color: neg && value < 0 ? 'var(--bad)' : 'inherit' }}>{inr(value)}</span>
    </div>
  )
}

function OutletComparison({ month }) {
  const { brands } = useBrand()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    Promise.all(brands.map((b) => api(`/pnl?brand=${b.id}&month=${month}`))).then(setRows).catch(() => setRows([]))
  }, [month, brands])
  if (!rows) return null
  const total = (k) => rows.reduce((t, p) => t + (p[k] || 0), 0)
  const lines = [['Revenue', 'revenue'], ['Less direct costs', 'direct_costs', true], ['Gross profit', 'gross_profit', false, true], ['Less operating expenses', 'operating_expenses', true], ['Net profit', 'net_profit', false, true]]
  return (
    <div className="card">
      <h3>Outlet by outlet</h3>
      <div className="table-wrap"><table className="t">
        <thead><tr><th />{brands.map((b) => <th key={b.id} className="num">{b.name}</th>)}<th className="num">Total</th></tr></thead>
        <tbody>
          {lines.map(([l, k, neg, bold]) => (
            <tr key={k} style={bold ? { fontWeight: 600 } : {}}>
              <td>{l}</td>
              {rows.map((p, i) => <td key={i} className={'num' + (neg ? ' muted' : '')} style={{ color: bold && p[k] < 0 ? 'var(--bad)' : undefined }}>{inr(p[k])}</td>)}
              <td className={'num' + (neg ? ' muted' : '')} style={{ color: bold && total(k) < 0 ? 'var(--bad)' : undefined }}>{inr(total(k))}</td>
            </tr>
          ))}
          <tr className="muted small"><td>Net margin</td>{rows.map((p, i) => <td key={i} className="num">{p.net_margin}%</td>)}<td className="num">{total('revenue') ? Math.round(total('net_profit') / total('revenue') * 1000) / 10 : 0}%</td></tr>
        </tbody>
      </table></div>
    </div>
  )
}

export function Pnl() {
  const { brand, current, nameOf } = useBrand()
  const [month, setMonth] = useState(monthStr())
  const [p] = useApi(`/pnl?brand=${brand}&month=${month}`, [month, brand])
  const [op] = useApi(`/reports/order-profit?brand=${brand}&month=${month}`, [month, brand])
  if (!p) return <div className="empty">Loading…</div>
  const T = { product: 'Products', service: 'Services', package: 'Packages', addon: 'Add-on services' }
  return (
    <div>
      <div className="label-caps">{current ? current.name : 'All outlets · consolidated'}</div>
      <div className="row between"><h1>Profit & loss</h1><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 170 }} /></div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="stat"><div className="label">Revenue</div><div className="value">{inr(p.revenue)}</div></div>
        <div className="stat"><div className="label">Gross profit</div><div className="value">{inr(p.gross_profit)}</div><div className="small muted">{p.gross_margin}%</div></div>
        <div className="stat"><div className="label">Expenses</div><div className="value">{inr(p.direct_costs + p.operating_expenses)}</div></div>
        <div className="stat accent"><div className="label">Net profit</div><div className="value" style={{ color: p.net_profit < 0 ? 'var(--bad)' : 'inherit' }}>{inr(p.net_profit)}</div><div className="small muted">{p.net_margin}%</div></div>
      </div>
      {!current && <OutletComparison month={month} />}
      <div className="grid g2 stack">
        <div className="card">
          <h3>{current ? 'Statement' : 'Consolidated statement'}</h3>
          {Object.entries(p.revenue_by_type).map(([k, v]) => <Line key={k} label={T[k] || k} value={v} indent />)}
          <Line label={p.gst > 0 ? 'Revenue (excl. GST)' : 'Total revenue'} value={p.revenue} bold />
          {Object.entries(p.expenses_by_category).length > 0 && <div className="label-caps" style={{ marginTop: 12 }}>Expenses</div>}
          <Line label="Direct costs" value={-p.direct_costs} indent />
          <Line label="Gross profit" value={p.gross_profit} bold neg />
          <Line label="Operating expenses" value={-p.operating_expenses} indent />
          <Line label="Net profit" value={p.net_profit} bold neg />
          {p.gst > 0 && <div className="small muted" style={{ marginTop: 8 }}>GST collected on sales: {inr(p.gst)}</div>}
        </div>
        <div>
          {!current && Object.keys(p.revenue_by_brand || {}).length > 0 && <div className="card">
            <h3>By outlet</h3>
            {Object.entries(p.revenue_by_brand).map(([k, v]) => <Line key={k} label={nameOf(k)} value={v} />)}
          </div>}
          <div className="card">
            <h3>By vertical</h3>
            {Object.keys(p.revenue_by_vertical).length === 0 ? <div className="empty">No sales</div> : Object.entries(p.revenue_by_vertical).map(([k, v]) => <Line key={k} label={k} value={v} />)}
          </div>
          <div className="card">
            <h3>By category</h3>
            {Object.entries(p.revenue_by_category).map(([k, v]) => <Line key={k} label={k} value={v} />)}
          </div>
          <div className="card">
            <h3>Expenses by category</h3>
            {Object.keys(p.expenses_by_category).length === 0 ? <div className="empty">No expenses</div> : Object.entries(p.expenses_by_category).map(([k, v]) => <Line key={k} label={k} value={v} />)}
          </div>
        </div>
      </div>
      <div className="card">
        <h3>Order profitability</h3>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Order</th><th className="hide-sm">Vertical</th><th className="num">Sale</th><th className="num">Costs</th><th className="num">Profit</th></tr></thead>
          <tbody>{(op || []).map((o) => <tr key={o.id}><td><Link to={'/orders/' + o.id}>{o.order_no}</Link> <span className="muted small">{o.customer_name}</span></td><td className="hide-sm small">{o.vertical}</td><td className="num">{inr(o.total)}</td><td className="num">{inr(o.costs)}</td><td className="num">{inr(o.profit)}</td></tr>)}</tbody>
        </table></div>
        {op && op.length === 0 && <div className="empty">No orders this month</div>}
      </div>
    </div>
  )
}
