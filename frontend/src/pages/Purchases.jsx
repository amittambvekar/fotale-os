import { useEffect, useState } from 'react'
import { api, inr, fmtDate, useApi, useAuth, useBrand, toast, Modal, Field, MODES, todayStr, monthStr, waLink } from '../lib.jsx'

const GST = [0, 5, 12, 18, 28]
const TABS = [['overview', 'Overview'], ['bills', 'Bills'], ['orders', 'Purchase orders'], ['stock', 'Stock'], ['vendors', 'Vendors']]
const statusPill = (s) => ({ paid: 'pill good', 'part paid': 'pill warn', unpaid: 'pill bad', billed: 'pill good', ordered: 'pill accent', cancelled: 'pill', draft: 'pill' }[s] || 'pill')

export default function Purchases() {
  const [tab, setTab] = useState('overview')
  const [billFrom, setBillFrom] = useState(null) // PO being converted to a bill
  return (
    <div>
      <div className="label-caps">Central · buys for delumé and Photoplus</div>
      <h1>Purchases</h1>
      <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'overview' && <Overview go={setTab} />}
      {tab === 'bills' && <Bills startFrom={billFrom} clearStart={() => setBillFrom(null)} />}
      {tab === 'orders' && <Orders toBill={(po) => { setBillFrom(po); setTab('bills') }} />}
      {tab === 'stock' && <Stock />}
      {tab === 'vendors' && <Vendors />}
    </div>
  )
}

// ---------------- Overview ----------------
function Overview({ go }) {
  const [month, setMonth] = useState(monthStr())
  const [s] = useApi('/purchases/summary?month=' + month, [month])
  const { nameOf } = useBrand()
  if (!s) return <div className="empty">Loading…</div>
  return (
    <div>
      <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 170, marginBottom: 12 }} />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="stat accent"><div className="label">You owe vendors</div><div className="value">{inr(s.payables)}</div></div>
        <div className="stat"><div className="label">Purchases this month</div><div className="value">{inr(s.purchases_month)}</div><div className="small muted">GST paid {inr(s.gst_input_month)}</div></div>
        <div className="stat"><div className="label">Stock value</div><div className="value">{inr(s.stock_value)}</div></div>
        <div className="stat"><div className="label">Low stock</div><div className="value" style={{ color: s.low_stock.length ? 'var(--bad)' : 'inherit' }}>{s.low_stock.length}</div><div className="small muted">items</div></div>
      </div>
      <div className="grid g2 stack">
        <div className="card">
          <h3>Payables by age</h3>
          {[['not_due', 'Not yet due'], ['0_30', '1–30 days overdue'], ['31_60', '31–60 days overdue'], ['60_plus', 'Over 60 days overdue']].map(([k, l]) => (
            <div key={k} className="list-item"><div className="grow">{l}</div><strong style={{ color: k === '60_plus' && s.ageing[k] > 0 ? 'var(--bad)' : 'inherit' }}>{inr(s.ageing[k])}</strong></div>
          ))}
        </div>
        <div className="card">
          <div className="row between"><h3>Owed by vendor</h3><button className="btn ghost sm" onClick={() => go('bills')}>Bills →</button></div>
          {s.by_vendor.length === 0 ? <div className="empty">Nothing owed</div> : s.by_vendor.map((v) => (
            <div key={v.vendor_id} className="list-item"><div className="grow"><div className="title">{v.vendor_name}</div><div className="small muted">{v.bills} bills{v.overdue > 0 ? ` · ${inr(v.overdue)} overdue` : ''}</div></div><strong>{inr(v.outstanding)}</strong></div>
          ))}
        </div>
        <div className="card">
          <div className="row between"><h3>Low stock</h3><button className="btn ghost sm" onClick={() => go('stock')}>Stock →</button></div>
          {s.low_stock.length === 0 ? <div className="empty">All stock above reorder level</div> : s.low_stock.map((i) => (
            <div key={i.id} className="list-item"><div className="grow">{i.name}</div><span className="pill bad">{i.qty} {i.unit} · reorder at {i.reorder_level}</span></div>
          ))}
        </div>
        <div className="card">
          <h3>Stock sent to outlets this month</h3>
          {Object.keys(s.issued_by_brand).length === 0 ? <div className="empty">No stock issued</div> : Object.entries(s.issued_by_brand).map(([b, v]) => (
            <div key={b} className="list-item"><div className="grow">{nameOf(b)}</div><strong>{inr(v)}</strong></div>
          ))}
          <p className="small muted">Issued stock is charged to that outlet's P&L as "Material consumed".</p>
        </div>
      </div>
    </div>
  )
}

// ---------------- shared: vendor picker and lines editor ----------------
function VendorSelect({ value, onChange }) {
  const [vendors, load] = useApi('/vendors')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const add = async () => {
    if (!name) return
    try { const v = await api('/vendors', { method: 'POST', body: { name } }); await load(); onChange(v.id); setAdding(false); setName('') } catch (e) { toast(e.message, true) }
  }
  return adding ? (
    <div className="row"><input placeholder="New vendor name" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} /><button type="button" className="btn sm" onClick={add}>Add</button><button type="button" className="btn ghost sm" onClick={() => setAdding(false)}>Cancel</button></div>
  ) : (
    <div className="row">
      <select value={value} onChange={(e) => onChange(e.target.value)} style={{ flex: 1 }}>
        <option value="">Choose vendor…</option>
        {(vendors || []).filter((v) => v.active !== false || v.id === value).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
      <button type="button" className="btn ghost sm" onClick={() => setAdding(true)}>+ New</button>
    </div>
  )
}

const lineTotals = (l) => { const t = (Number(l.qty) || 0) * (Number(l.rate) || 0); const g = t * (Number(l.gst_pct) || 0) / 100; return { taxable: t, gst: g, total: t + g } }

function LinesEditor({ lines, setLines, forBill }) {
  const [stock] = useApi('/stock')
  const [cats] = useApi('/expense-categories')
  const { brands } = useBrand()
  const set = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const add = (kind) => setLines([...lines, { kind, item_id: '', description: '', qty: 1, rate: 0, gst_pct: kind === 'stock' ? 12 : 18, brand: '', expense_category: '' }])
  const sum = lines.reduce((a, l) => { const t = lineTotals(l); return { taxable: a.taxable + t.taxable, gst: a.gst + t.gst, total: a.total + t.total } }, { taxable: 0, gst: 0, total: 0 })
  return (
    <div>
      {lines.length === 0 && <div className="empty small">Add stock items (frames, paper, album covers…) or expense lines (lab charges, freelancers, rent…)</div>}
      {lines.map((l, i) => (
        <div key={i} className="card" style={{ background: 'var(--ivory)', padding: 12, marginBottom: 8 }}>
          <div className="row between" style={{ marginBottom: 6 }}>
            <span className={'pill ' + (l.kind === 'stock' ? 'accent' : '')}>{l.kind === 'stock' ? 'Into central stock' : 'Expense to an outlet'}</span>
            <button type="button" className="btn danger sm" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line">✕</button>
          </div>
          {l.kind === 'stock' ? (
            <Field label="Stock item"><select value={l.item_id} onChange={(e) => set(i, 'item_id', e.target.value)}><option value="">Choose…</option>{(stock || []).filter((s) => s.active !== false).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.qty} {s.unit} in stock)</option>)}</select></Field>
          ) : (
            <div className="grid g3">
              <Field label="Description"><input value={l.description} onChange={(e) => set(i, 'description', e.target.value)} placeholder="e.g. Album printing" /></Field>
              <Field label="Outlet"><select value={l.brand} onChange={(e) => set(i, 'brand', e.target.value)}><option value="">{forBill ? 'Choose…' : 'Decide at billing'}</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
              <Field label="Expense category"><select value={l.expense_category} onChange={(e) => set(i, 'expense_category', e.target.value)}><option value="">Choose…</option>{(cats || []).map((c) => <option key={c.id}>{c.name}</option>)}</select></Field>
            </div>
          )}
          <div className="grid g4">
            <Field label="Qty"><input type="number" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value)} /></Field>
            <Field label="Rate (₹, before GST)"><input type="number" value={l.rate} onChange={(e) => set(i, 'rate', e.target.value)} /></Field>
            <Field label="GST %"><select value={l.gst_pct} onChange={(e) => set(i, 'gst_pct', Number(e.target.value))}>{GST.map((g) => <option key={g} value={g}>{g}%</option>)}</select></Field>
            <Field label="Line total"><input readOnly value={inr(lineTotals(l).total)} /></Field>
          </div>
        </div>
      ))}
      <div className="row between">
        <div className="row"><button type="button" className="btn ghost sm" onClick={() => add('stock')}>+ Stock line</button><button type="button" className="btn ghost sm" onClick={() => add('expense')}>+ Expense line</button></div>
        <div style={{ textAlign: 'right' }}><div className="small muted">Taxable {inr(sum.taxable)} · GST {inr(sum.gst)}</div><div style={{ fontWeight: 700, letterSpacing: '-0.5px', fontSize: 22 }}>{inr(sum.total)}</div></div>
      </div>
    </div>
  )
}

const cleanLines = (lines) => lines.map((l) => ({ ...l, qty: Number(l.qty), rate: Number(l.rate), gst_pct: Number(l.gst_pct) }))

// ---------------- Bills ----------------
function Bills({ startFrom, clearStart }) {
  const [status, setStatus] = useState('')
  const [list, load] = useApi('/purchase-bills?status=' + status, [status])
  const [form, setForm] = useState(startFrom ? { po: startFrom } : null)
  const [open, setOpen] = useState(null)
  useEffect(() => { if (startFrom) { setForm({ po: startFrom }); clearStart() } }, [startFrom])
  return (
    <div>
      <div className="row between">
        <div className="tabs" style={{ margin: 0 }}>{[['', 'All'], ['unpaid', 'To pay'], ['paid', 'Paid']].map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <button className="btn" onClick={() => setForm({})}>+ Enter bill</button>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No bills yet</div> : list.map((b) => (
          <div key={b.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setOpen(b.id)}>
            <div className="grow"><div className="title">{b.vendor_name} <span className={statusPill(b.status)}>{b.status}</span></div><div className="small muted">{b.ref_no}{b.bill_no ? ' · bill ' + b.bill_no : ''} · {fmtDate(b.date)}{b.balance > 0 ? ' · due ' + fmtDate(b.due_date) : ''}</div></div>
            <div style={{ textAlign: 'right' }}><strong>{inr(b.total)}</strong>{b.balance > 0 && <div className="small muted">to pay {inr(b.balance)}</div>}</div>
          </div>
        ))}
      </div>
      {form && <BillForm po={form.po} onClose={() => setForm(null)} onDone={() => { setForm(null); load() }} />}
      {open && <BillDetail id={open} onClose={() => setOpen(null)} onChange={load} />}
    </div>
  )
}

function BillForm({ po, onClose, onDone }) {
  const [f, setF] = useState({ vendor_id: po?.vendor_id || '', bill_no: '', date: todayStr(), due_date: '', notes: '' })
  const [lines, setLines] = useState(po ? po.lines.map((l) => ({ ...l })) : [])
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!f.vendor_id) return toast('Choose the vendor', true)
    setBusy(true)
    try { await api('/purchase-bills', { method: 'POST', body: { ...f, po_id: po?.id || '', lines: cleanLines(lines) } }); toast('Bill saved — stock and outlet costs updated'); onDone() } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  return (
    <Modal title={po ? `Bill for ${po.po_no}` : 'Enter purchase bill'} onClose={onClose} wide>
      <Field label="Vendor"><VendorSelect value={f.vendor_id} onChange={(v) => setF({ ...f, vendor_id: v })} /></Field>
      <div className="grid g3">
        <Field label="Vendor's bill no."><input value={f.bill_no} onChange={(e) => setF({ ...f, bill_no: e.target.value })} /></Field>
        <Field label="Bill date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Pay by (blank = vendor terms)"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
      </div>
      <LinesEditor lines={lines} setLines={setLines} forBill />
      <Field label="Notes"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <p className="small muted">Stock lines go into central stock. Expense lines are charged straight to the outlet you choose.</p>
      <button className="btn block" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save bill'}</button>
    </Modal>
  )
}

function BillDetail({ id, onClose, onChange }) {
  const { user } = useAuth()
  const { nameOf } = useBrand()
  const [b, load] = useApi('/purchase-bills/' + id)
  const [pay, setPay] = useState(null)
  if (!b) return <Modal title="Bill" onClose={onClose}><div className="empty">Loading…</div></Modal>
  const savePay = async () => {
    try { await api('/vendor-payments', { method: 'POST', body: { ...pay, bill_id: id, amount: Number(pay.amount) } }); toast('Payment recorded'); setPay(null); load(); onChange() } catch (e) { toast(e.message, true) }
  }
  const del = async () => {
    if (!window.confirm('Delete this bill? Its stock and outlet costs will be reversed.')) return
    try { await api('/purchase-bills/' + id, { method: 'DELETE' }); toast('Bill deleted'); onChange(); onClose() } catch (e) { toast(e.message, true) }
  }
  const delPay = async (p) => { if (window.confirm('Delete this payment?')) { await api('/vendor-payments/' + p.id, { method: 'DELETE' }); load(); onChange() } }
  return (
    <Modal title={`${b.vendor_name} · ${b.ref_no}`} onClose={onClose} wide>
      <div className="small muted" style={{ marginBottom: 10 }}>{b.bill_no ? `Bill ${b.bill_no} · ` : ''}{fmtDate(b.date)} · pay by {fmtDate(b.due_date)} <span className={statusPill(b.status)}>{b.status}</span></div>
      <div className="table-wrap"><table className="t">
        <thead><tr><th>Line</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
        <tbody>{b.lines.map((l, i) => <tr key={i}><td>{l.description}<div className="small muted">{l.kind === 'stock' ? 'Central stock' : `${nameOf(l.brand)} · ${l.expense_category}`}</div></td><td className="num">{l.qty} {l.unit || ''}</td><td className="num">{inr(l.rate)}</td><td className="num">{l.gst_pct}%</td><td className="num">{inr(l.total)}</td></tr>)}</tbody>
      </table></div>
      <div style={{ textAlign: 'right', margin: '8px 0 14px' }}><div className="small muted">Taxable {inr(b.taxable)} · GST {inr(b.gst)}</div><div style={{ fontWeight: 700, letterSpacing: '-0.5px', fontSize: 22 }}>{inr(b.total)}</div><div className="small">Paid {inr(b.paid)} · <strong>Balance {inr(b.balance)}</strong></div></div>
      <h3>Payments</h3>
      {b.payments.length === 0 ? <div className="small muted">No payments yet</div> : b.payments.map((p) => (
        <div key={p.id} className="list-item"><div className="grow">{inr(p.amount)} · {p.mode.toUpperCase()}<div className="small muted">{fmtDate(p.date)}{p.reference ? ' · ' + p.reference : ''} · by {p.by}</div></div>{user.role === 'owner' && <button className="btn danger sm" onClick={() => delPay(p)}>Delete</button>}</div>
      ))}
      {pay ? (
        <div className="card" style={{ background: 'var(--ivory)', marginTop: 10 }}>
          <div className="grid g2">
            <Field label="Amount (₹)"><input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
            <Field label="Mode"><select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            <Field label="Reference (UTR / cheque)"><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          </div>
          <div className="row"><button className="btn" onClick={savePay}>Save payment</button><button className="btn ghost" onClick={() => setPay(null)}>Cancel</button></div>
        </div>
      ) : (
        <div className="row" style={{ marginTop: 12 }}>
          {b.balance > 0 && <button className="btn accent" onClick={() => setPay({ amount: b.balance, mode: 'bank', date: todayStr(), reference: '' })}>Pay vendor</button>}
          {user.role === 'owner' && b.paid === 0 && <button className="btn danger right" onClick={del}>Delete bill</button>}
        </div>
      )}
    </Modal>
  )
}

// ---------------- Purchase orders ----------------
function Orders({ toBill }) {
  const [status, setStatus] = useState('')
  const [list, load] = useApi('/purchase-orders?status=' + status, [status])
  const [vendors] = useApi('/vendors')
  const [edit, setEdit] = useState(null)
  const setSt = async (po, st) => { try { await api(`/purchase-orders/${po.id}/status`, { method: 'POST', body: { status: st } }); load() } catch (e) { toast(e.message, true) } }
  const send = (po) => {
    const v = (vendors || []).find((x) => x.id === po.vendor_id)
    const text = `Hello ${po.vendor_name}, purchase order ${po.po_no}:\n` + po.lines.map((l) => `• ${l.description} × ${l.qty}${l.unit ? ' ' + l.unit : ''}`).join('\n') + (po.expected_date ? `\nNeeded by ${fmtDate(po.expected_date)}.` : '') + '\nPlease confirm. Thank you.'
    window.open(waLink(v?.phone || '', text), '_blank')
  }
  return (
    <div>
      <div className="row between">
        <div className="tabs" style={{ margin: 0 }}>{[['', 'All'], ['draft', 'Draft'], ['ordered', 'Ordered'], ['billed', 'Billed'], ['cancelled', 'Cancelled']].map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <button className="btn" onClick={() => setEdit({})}>+ New purchase order</button>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No purchase orders</div> : list.map((po) => (
          <div key={po.id} className="list-item">
            <div className="grow" style={{ cursor: po.status === 'draft' || po.status === 'ordered' ? 'pointer' : 'default' }} onClick={() => ['draft', 'ordered'].includes(po.status) && setEdit(po)}>
              <div className="title">{po.po_no} · {po.vendor_name} <span className={statusPill(po.status)}>{po.status}</span></div>
              <div className="small muted">{fmtDate(po.date)}{po.expected_date ? ' · needed by ' + fmtDate(po.expected_date) : ''} · {po.lines.map((l) => l.description).slice(0, 3).join(', ')}</div>
            </div>
            <strong>{inr(po.total)}</strong>
            {po.status === 'draft' && <button className="btn ghost sm" onClick={() => setSt(po, 'ordered')}>Mark ordered</button>}
            {['draft', 'ordered'].includes(po.status) && <>
              <button className="btn ghost sm" onClick={() => send(po)}>WhatsApp</button>
              <button className="btn accent sm" onClick={() => toBill(po)}>Goods came · enter bill</button>
              <button className="btn danger sm" onClick={() => window.confirm('Cancel this purchase order?') && setSt(po, 'cancelled')}>Cancel</button>
            </>}
          </div>
        ))}
      </div>
      {edit && <POForm po={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function POForm({ po, onClose, onDone }) {
  const [f, setF] = useState({ vendor_id: po.vendor_id || '', date: po.date || todayStr(), expected_date: po.expected_date || '', notes: po.notes || '' })
  const [lines, setLines] = useState(po.lines || [])
  const save = async () => {
    if (!f.vendor_id) return toast('Choose the vendor', true)
    try {
      const body = { ...f, lines: cleanLines(lines) }
      if (po.id) await api('/purchase-orders/' + po.id, { method: 'PUT', body }); else await api('/purchase-orders', { method: 'POST', body })
      toast('Purchase order saved'); onDone()
    } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={po.id ? `Edit ${po.po_no}` : 'New purchase order'} onClose={onClose} wide>
      <Field label="Vendor"><VendorSelect value={f.vendor_id} onChange={(v) => setF({ ...f, vendor_id: v })} /></Field>
      <div className="grid g2">
        <Field label="Order date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Needed by"><input type="date" value={f.expected_date} onChange={(e) => setF({ ...f, expected_date: e.target.value })} /></Field>
      </div>
      <LinesEditor lines={lines} setLines={setLines} />
      <Field label="Notes"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <button className="btn block" onClick={save}>Save purchase order</button>
    </Modal>
  )
}

// ---------------- Stock ----------------
function Stock() {
  const { user } = useAuth()
  const [list, load] = useApi('/stock')
  const [edit, setEdit] = useState(null)
  const [issue, setIssue] = useState(null)
  const [adjust, setAdjust] = useState(null)
  const [hist, setHist] = useState(null)
  const [q, setQ] = useState('')
  const shown = (list || []).filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))
  const total = shown.reduce((t, i) => t + i.value, 0)
  return (
    <div>
      <div className="row between"><input placeholder="Search stock" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} /><button className="btn" onClick={() => setEdit({})}>+ Stock item</button></div>
      <div className="card" style={{ marginTop: 12 }}>
        {!list ? <div className="empty">Loading…</div> : shown.length === 0 ? <div className="empty">No stock items yet — add frames, photo paper, album covers, gift blanks…</div> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Item</th><th className="num">In stock</th><th className="num hide-sm">Avg cost</th><th className="num">Value</th><th /></tr></thead>
            <tbody>{shown.map((i) => (
              <tr key={i.id}>
                <td><a href="#" onClick={(e) => { e.preventDefault(); setEdit(i) }} style={{ textDecoration: 'none', fontWeight: 600 }}>{i.name}</a>{i.low && <span className="pill bad" style={{ marginLeft: 6 }}>Low</span>}<div className="small muted">{i.category}</div></td>
                <td className="num">{i.qty} {i.unit}</td>
                <td className="num hide-sm">{inr(i.avg_cost)}</td>
                <td className="num">{inr(i.value)}</td>
                <td className="num"><div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                  <button className="btn accent sm" onClick={() => setIssue(i)} disabled={!i.qty}>Send to outlet</button>
                  {user.role === 'owner' && <button className="btn ghost sm" onClick={() => setAdjust(i)}>Adjust</button>}
                  <button className="btn ghost sm" onClick={() => setHist(i)}>History</button>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {shown.length > 0 && <div className="row between" style={{ marginTop: 8 }}><span className="muted small">Stock is valued at average purchase cost</span><strong>{inr(total)}</strong></div>}
      </div>
      {edit && <StockItemModal item={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
      {issue && <IssueModal item={issue} onClose={() => setIssue(null)} onDone={() => { setIssue(null); load() }} />}
      {adjust && <AdjustModal item={adjust} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); load() }} />}
      {hist && <HistoryModal item={hist} onClose={() => setHist(null)} />}
    </div>
  )
}

function StockItemModal({ item, onClose, onDone }) {
  const [f, setF] = useState({ name: '', unit: 'piece', category: '', reorder_level: 0, active: true, ...item })
  const save = async () => {
    if (!f.name) return toast('Name the item', true)
    const body = { name: f.name, unit: f.unit, category: f.category, reorder_level: Number(f.reorder_level || 0), active: f.active }
    try { if (item.id) await api('/stock/' + item.id, { method: 'PUT', body }); else await api('/stock', { method: 'POST', body }); toast('Saved'); onDone() } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={item.id ? 'Edit stock item' : 'New stock item'} onClose={onClose}>
      <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Frame 8x12 black" /></Field>
      <div className="grid g3">
        <Field label="Unit"><input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="piece / sheet / roll" /></Field>
        <Field label="Category"><input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Frames, Paper…" /></Field>
        <Field label="Reorder when at or below"><input type="number" value={f.reorder_level} onChange={(e) => setF({ ...f, reorder_level: e.target.value })} /></Field>
      </div>
      {item.id && <label className="row small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (uncheck to stop buying this item)</label>}
      <p className="small muted">Stock comes in through purchase bills, so quantity and cost update automatically.</p>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}

function IssueModal({ item, onClose, onDone }) {
  const { brands } = useBrand()
  const [f, setF] = useState({ qty: 1, brand: '', note: '', date: todayStr() })
  const save = async () => {
    if (!f.brand) return toast('Choose the outlet', true)
    try { const r = await api('/stock/issue', { method: 'POST', body: { ...f, item_id: item.id, qty: Number(f.qty) } }); toast(`Sent · ${inr(r.amount)} charged to the outlet`); onDone() } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={`Send ${item.name} to an outlet`} onClose={onClose}>
      <p className="small muted">{item.qty} {item.unit} in central stock · average cost {inr(item.avg_cost)}</p>
      <div className="grid g2">
        <Field label={`Quantity (${item.unit})`}><input type="number" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Outlet"><select value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}><option value="">Choose…</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="Date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. for order PP-0012" /></Field>
      </div>
      <p className="small muted">Cost of {inr(Number(f.qty || 0) * item.avg_cost)} will show in that outlet's P&L as "Material consumed".</p>
      <button className="btn block" onClick={save}>Send to outlet</button>
    </Modal>
  )
}

function AdjustModal({ item, onClose, onDone }) {
  const [f, setF] = useState({ qty: -1, reason: '' })
  const save = async () => {
    try { await api('/stock/adjust', { method: 'POST', body: { item_id: item.id, qty: Number(f.qty), reason: f.reason } }); toast('Stock adjusted'); onDone() } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={`Adjust ${item.name}`} onClose={onClose}>
      <p className="small muted">{item.qty} {item.unit} in stock. Use minus for damaged, lost or used for samples; plus for stock found in a count.</p>
      <div className="grid g2">
        <Field label="Change (+/−)"><input type="number" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Reason"><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. glass broken" /></Field>
      </div>
      <button className="btn block" onClick={save}>Save adjustment</button>
    </Modal>
  )
}

function HistoryModal({ item, onClose }) {
  const [moves] = useApi(`/stock/${item.id}/moves`)
  const { nameOf } = useBrand()
  const L = { in: 'Received', issue: 'Sent to outlet', adjust: 'Adjusted' }
  return (
    <Modal title={`${item.name} · history`} onClose={onClose}>
      {!moves ? <div className="empty">Loading…</div> : moves.length === 0 ? <div className="empty">No movements</div> : moves.map((m) => (
        <div key={m.id} className="list-item">
          <div className="grow"><div className="title">{L[m.type] || m.type}{m.brand ? ' · ' + nameOf(m.brand) : ''}</div><div className="small muted">{fmtDate(m.date)} · {m.note} · by {m.by}</div></div>
          <strong style={{ color: m.qty < 0 ? 'var(--bad)' : 'var(--good)' }}>{m.qty > 0 ? '+' : ''}{m.qty}</strong>
        </div>
      ))}
    </Modal>
  )
}

// ---------------- Vendors ----------------
function Vendors() {
  const [list, load] = useApi('/vendors')
  const [edit, setEdit] = useState(null)
  return (
    <div>
      <div className="row between"><span className="muted small">Vendors are shared by both outlets.</span><button className="btn" onClick={() => setEdit({})}>+ Vendor</button></div>
      <div className="card" style={{ marginTop: 12 }}>
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No vendors yet — labs, frame makers, album binders, gift suppliers…</div> : list.map((v) => (
          <div key={v.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEdit(v)}>
            <div className="grow"><div className="title">{v.name}{v.active === false && <span className="pill" style={{ marginLeft: 6 }}>Inactive</span>}</div><div className="small muted">{[v.category, v.phone, v.gstin && 'GSTIN ' + v.gstin, v.payment_terms_days ? `${v.payment_terms_days}-day credit` : 'Pay on bill'].filter(Boolean).join(' · ')}</div></div>
            <div style={{ textAlign: 'right' }}>{v.outstanding > 0 ? <strong>{inr(v.outstanding)} due</strong> : <span className="small muted">Nothing due</span>}<div className="small muted">bought {inr(v.purchases)}</div></div>
          </div>
        ))}
      </div>
      {edit && <VendorModal v={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function VendorModal({ v, onClose, onDone }) {
  const { user } = useAuth()
  const [f, setF] = useState({ name: '', category: '', phone: '', gstin: '', address: '', payment_terms_days: 0, notes: '', active: true, ...v })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (!f.name) return toast('Name the vendor', true)
    const body = { name: f.name, category: f.category, phone: f.phone, gstin: f.gstin, address: f.address, payment_terms_days: Number(f.payment_terms_days || 0), notes: f.notes, active: f.active }
    try { if (v.id) await api('/vendors/' + v.id, { method: 'PUT', body }); else await api('/vendors', { method: 'POST', body }); toast('Saved'); onDone() } catch (e) { toast(e.message, true) }
  }
  const del = async () => { if (!window.confirm('Delete this vendor?')) return; try { await api('/vendors/' + v.id, { method: 'DELETE' }); onDone() } catch (e) { toast(e.message, true) } }
  return (
    <Modal title={v.id ? 'Edit vendor' : 'New vendor'} onClose={onClose}>
      <div className="grid g2">
        <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Supplies"><input value={f.category} onChange={set('category')} placeholder="Lab, frames, albums…" /></Field>
        <Field label="Phone / WhatsApp"><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="GSTIN"><input value={f.gstin} onChange={set('gstin')} /></Field>
        <Field label="Credit days"><input type="number" value={f.payment_terms_days} onChange={set('payment_terms_days')} /></Field>
        <Field label="Address"><input value={f.address} onChange={set('address')} /></Field>
      </div>
      <Field label="Notes"><input value={f.notes} onChange={set('notes')} /></Field>
      {v.id && <label className="row small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>}
      <div className="row"><button className="btn" onClick={save}>Save</button>{v.id && user.role === 'owner' && <button className="btn danger right" onClick={del}>Delete</button>}</div>
    </Modal>
  )
}
