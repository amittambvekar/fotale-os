import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  api, inr, fmtDate, useApi, useAuth, useBrand, NeedBrand, BrandPill, toast, sendBillWhatsApp, priceFor, Modal, Field, MODES, STAGES,
  stageLabel, stagePill, todayStr, waLink,
} from '../lib.jsx'

export function OrdersList() {
  const { user } = useAuth()
  const { brand } = useBrand()
  const [sp, setSp] = useSearchParams()
  const stage = sp.get('stage') || 'active'
  const [q, setQ] = useState('')
  const [orders] = useApi(`/orders?brand=${brand}&stage=${stage === 'all' ? '' : stage}&q=${encodeURIComponent(q)}`, [stage, q, brand])
  const money = ['owner', 'frontdesk'].includes(user.role)
  const tabs = [['active', 'In progress'], ['quoted', 'Quotes'], ...STAGES.slice(1).map(([k, l]) => [k, l]), ['all', 'All'], ['cancelled', 'Cancelled']]
  return (
    <div>
      <div className="row between">
        <h1>Orders</h1>
        {money && <Link to="/orders/new" className="btn">+ New<span className="hide-sm">&nbsp;quote / order</span></Link>}
      </div>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={stage === k ? 'on' : ''} onClick={() => setSp({ stage: k })}>{l}</button>)}</div>
      <input placeholder="Search by order no, name or mobile" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
      <div className="card">
        {!orders ? <div className="empty">Loading…</div> : orders.length === 0 ? <div className="empty">No orders here</div> :
          orders.map((o) => (
            <Link to={'/orders/' + o.id} key={o.id} className="list-item">
              <div className="grow">
                <div className="title">{o.order_no} · {o.customer_name}<BrandPill id={o.brand} /></div>
                <div className="small muted">{o.items.map((i) => i.name).slice(0, 2).join(', ')}{o.items.length > 2 ? ` +${o.items.length - 2}` : ''}{o.event_date ? ' · ' + fmtDate(o.event_date) : ''}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className={stagePill(o.stage)}>{stageLabel(o.stage)}</span>
                {money && <div className="small" style={{ marginTop: 4 }}>{inr(o.total)}{o.balance > 0 && o.stage !== 'quoted' ? <span className="muted"> · due {inr(o.balance)}</span> : ''}</div>}
              </div>
            </Link>
          ))}
      </div>
    </div>
  )
}

export function ItemPicker({ catalog, onAdd, compact }) {
  const cats = useMemo(() => [...new Set((catalog || []).filter((c) => c.active).map((c) => c.category))], [catalog])
  const [cat, setCat] = useState('')
  const [itemId, setItemId] = useState('')
  const [vi, setVi] = useState(0)
  const [qty, setQty] = useState(1)
  const [urgent, setUrgent] = useState(false)
  const [price, setPrice] = useState(0)
  const items = (catalog || []).filter((c) => c.active && c.category === cat)
  const item = (catalog || []).find((c) => c.id === itemId)
  const variant = item?.variants?.[vi]
  useEffect(() => { setPrice(priceFor(variant, qty, urgent)) }, [itemId, vi, qty, urgent])
  const add = () => {
    if (!item) return
    onAdd({ item_id: item.id, name: item.name, variant: variant?.name || '', line_type: item.line_type,
      category: item.category, qty: Number(qty), price: Number(price), urgent })
    setQty(1); setUrgent(false)
  }
  return (
    <div className="card" style={{ background: 'var(--ivory)' }}>
      <div className="grid g2 stack">
        <Field label="Category"><select value={cat} onChange={(e) => { setCat(e.target.value); setItemId(''); setVi(0) }}>
          <option value="">Choose…</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Item"><select value={itemId} onChange={(e) => { setItemId(e.target.value); setVi(0) }}>
          <option value="">Choose…</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
      </div>
      {item && (
        <>
          <div className="grid g3">
            <Field label="Option"><select value={vi} onChange={(e) => setVi(Number(e.target.value))}>
              {item.variants.map((v, i) => <option key={i} value={i}>{v.name}{v.price ? ` — ${inr(v.price)}` : ''}</option>)}</select></Field>
            <Field label={'Qty' + (item.unit ? ` (${item.unit})` : '')}><input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
            <Field label="Rate (₹)"><input type="number" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          </div>
          <div className="row between">
            {variant?.urgent_price ? <label className="row small"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent ({inr(variant.urgent_price)})</label> : <span />}
            {variant?.slabs?.length ? <span className="small muted">{variant.slabs.map((s) => `${s.min_qty}+ @ ${inr(s.price)}`).join(', ')}</span> : null}
            <button type="button" className="btn accent" onClick={add} disabled={!price && price !== 0}>Add · {inr(price * qty)}</button>
          </div>
          {!variant?.price && !urgent ? <div className="small muted">Price not set in catalog — type the rate.</div> : null}
        </>
      )}
    </div>
  )
}

export function ItemsTable({ items, onRemove, money = true }) {
  if (!items.length) return <div className="empty">No items added yet</div>
  return (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Item</th><th className="num">Qty</th>{money && <><th className="num">Rate</th><th className="num">Amount</th></>}{onRemove && <th />}</tr></thead>
      <tbody>{items.map((i, idx) => (
        <tr key={idx}>
          <td>{i.name}{i.variant ? <span className="muted"> · {i.variant}</span> : ''}{i.urgent ? <span className="pill warn" style={{ marginLeft: 6 }}>Urgent</span> : ''}</td>
          <td className="num">{i.qty}</td>
          {money && <><td className="num">{inr(i.price)}</td><td className="num">{inr(i.qty * i.price)}</td></>}
          {onRemove && <td className="num"><button className="btn danger sm" onClick={() => onRemove(idx)}>✕</button></td>}
        </tr>))}</tbody>
    </table></div>
  )
}

export function CustomerPicker({ value, onChange }) {
  const [q, setQ] = useState('')
  const [list] = useApi(q.length >= 2 ? '/customers?q=' + encodeURIComponent(q) : null, [q])
  const [adding, setAdding] = useState(false)
  const [nc, setNc] = useState({ name: '', mobile: '', source: 'Walk-in' })
  if (value) return (
    <div className="row between card" style={{ background: 'var(--ivory)' }}>
      <div><div className="title" style={{ fontWeight: 600 }}>{value.name}</div><div className="small muted">{value.mobile}</div></div>
      <button type="button" className="btn ghost sm" onClick={() => onChange(null)}>Change</button>
    </div>
  )
  const create = async () => {
    if (!nc.name) return toast('Enter customer name', true)
    try { onChange(await api('/customers', { method: 'POST', body: nc })) } catch (e) { toast(e.message, true) }
  }
  return (
    <div className="card" style={{ background: 'var(--ivory)' }}>
      {!adding ? <>
        <input placeholder="Search customer by name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
        {(list || []).map((c) => <div key={c.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => onChange(c)}><div className="grow">{c.name}</div><span className="small muted">{c.mobile}</span></div>)}
        <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setAdding(true)}>+ New customer</button>
      </> : <>
        <div className="grid g2 stack">
          <Field label="Name"><input value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
          <Field label="Mobile"><input value={nc.mobile} inputMode="numeric" onChange={(e) => setNc({ ...nc, mobile: e.target.value })} /></Field>
        </div>
        <div className="row"><button type="button" className="btn sm" onClick={create}>Save customer</button><button type="button" className="btn ghost sm" onClick={() => setAdding(false)}>Cancel</button></div>
      </>}
    </div>
  )
}

export function OrderForm() {
  const { id } = useParams()
  return id ? <OrderFormInner /> : <NeedBrand what="A quote or order"><OrderFormInner /></NeedBrand>
}

function OrderFormInner() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { brand: curBrand, brands } = useBrand()
  const [orderBrand, setOrderBrand] = useState(id ? null : curBrand)
  const b = brands.find((x) => x.id === orderBrand)
  const [catalog] = useApi(orderBrand ? '/catalog?brand=' + orderBrand : null, [orderBrand])
  const [customer, setCustomer] = useState(null)
  const [items, setItems] = useState([])
  const [f, setF] = useState({ vertical: '', discount: 0, event_date: '', due_date: '', notes: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (id) api('/orders/' + id).then((o) => {
      setOrderBrand(o.brand || 'delume')
      setCustomer({ id: o.customer_id, name: o.customer_name, mobile: o.customer_mobile })
      setItems(o.items); setF({ vertical: o.vertical, discount: o.discount, event_date: o.event_date, due_date: o.due_date, notes: o.notes, links: o.links })
    })
    else if (sp.get('customer')) api('/customers/' + sp.get('customer')).then(setCustomer)
  }, [id])
  useEffect(() => { if (b && !f.vertical) setF((x) => ({ ...x, vertical: b.verticals?.[0] || '' })) }, [b])
  if (!b) return <div className="empty">Loading…</div>
  const subtotal = items.reduce((s, i) => s + i.qty * i.price, 0)
  const total = Math.max(subtotal - Number(f.discount || 0), 0)
  const save = async () => {
    if (!customer) return toast('Choose a customer', true)
    if (!items.length) return toast('Add at least one item', true)
    setBusy(true)
    try {
      const body = { ...f, brand: orderBrand, customer_id: customer.id, items, discount: Number(f.discount || 0), links: f.links || {} }
      const o = id ? await api('/orders/' + id, { method: 'PUT', body }) : await api('/orders', { method: 'POST', body })
      toast(id ? 'Order updated' : 'Quote created')
      nav('/orders/' + o.id)
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  return (
    <div>
      <div className="label-caps">{b.name}</div>
      <h1>{id ? 'Edit order' : 'New quote / order'}</h1>
      <h3>Customer</h3>
      <CustomerPicker value={customer} onChange={setCustomer} />
      <h3>Items</h3>
      <ItemPicker catalog={catalog} onAdd={(i) => setItems([...items, i])} />
      <div className="card"><ItemsTable items={items} onRemove={(idx) => setItems(items.filter((_, i) => i !== idx))} /></div>
      <div className="card">
        <div className="grid g2 stack">
          <Field label="Vertical"><select value={f.vertical} onChange={(e) => setF({ ...f, vertical: e.target.value })}>{(b.verticals || []).map((v) => <option key={v}>{v}</option>)}</select></Field>
          <Field label={`Discount (₹) · staff limit ${b.discount_limit_pct}%`}><input type="number" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></Field>
          <Field label="Shoot / event date"><input type="date" value={f.event_date} onChange={(e) => setF({ ...f, event_date: e.target.value })} /></Field>
          <Field label="Delivery due date"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        </div>
        <Field label="Notes"><textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="row between">
          <div><div className="small muted">Subtotal {inr(subtotal)}{f.discount > 0 ? ` − discount ${inr(f.discount)}` : ''}</div><div style={{ fontWeight: 700, letterSpacing: '-0.5px', fontSize: 24 }}>Total {inr(total)}</div></div>
          <button className="btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create quote'}</button>
        </div>
      </div>
    </div>
  )
}

export function OrderDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const { brands } = useBrand()
  const nav = useNavigate()
  const [o, load] = useApi('/orders/' + id)
  const [settings] = useApi('/settings')
  const [users] = useApi('/users')
  const [modal, setModal] = useState(null)
  const money = ['owner', 'frontdesk'].includes(user.role)
  const isOwner = user.role === 'owner'
  if (!o) return <div className="empty">Loading…</div>

  const move = async (stage, override = false) => {
    try { await api(`/orders/${id}/stage`, { method: 'POST', body: { stage, override } }); toast('Moved to ' + stageLabel(stage)); load() }
    catch (e) {
      if (isOwner && /override/i.test(e.message) && window.confirm(e.message + '\n\nOverride as owner?')) return move(stage, true)
      if (isOwner && /Advance/.test(e.message) && window.confirm(e.message + '\n\nBook anyway as owner?')) return move(stage, true)
      toast(e.message, true)
    }
  }
  const curIdx = STAGES.findIndex((s) => s[0] === o.stage)
  const next = STAGES[curIdx + 1]
  const msg = (kind) => {
    const name = o.customer_name.split(' ')[0]
    const ob = brands.find((x) => x.id === o.brand) || { name: 'delumé', tagline: '' }
    const upi = ob.upi_id || settings?.upi_id
    const sign = `\n\n${ob.tagline ? ob.tagline + ' — ' : '— '}${ob.name}`
    const t = {
      quote: `Hello ${name}, thank you for choosing ${ob.name}! Your quote ${o.order_no} is ${inr(o.total)}. To confirm your booking, an advance of ${inr(o.total * (settings?.advance_pct || 30) / 100)} is needed.${upi ? ' UPI: ' + upi : ''}${sign}`,
      ready: `Hello ${name}, your order ${o.order_no} is ready! ${o.balance > 0 ? `Balance due: ${inr(o.balance)}.${upi ? ' UPI: ' + upi : ''}` : ''}${sign}`,
      reminder: `Hello ${name}, a gentle reminder that ${inr(o.balance)} is pending for order ${o.order_no}.${upi ? ' UPI: ' + upi : ''} Thank you!${sign}`,
      thanks: `Hello ${name}, thank you for choosing ${ob.name}! We'd love a Google review and a tag on Instagram.${sign}`,
    }[kind]
    window.open(waLink(o.customer_mobile, t), '_blank')
  }

  return (
    <div>
      <div className="row between">
        <div>
          <div className="label-caps">{(brands.find((x) => x.id === o.brand) || {}).name} · {o.vertical}</div>
          <h1 style={{ marginBottom: 4 }}>{o.order_no} · {o.customer_name}</h1>
          <div className="small muted">{o.customer_mobile}{o.event_date ? ' · Shoot ' + fmtDate(o.event_date) : ''}{o.due_date ? ' · Due ' + fmtDate(o.due_date) : ''}</div>
        </div>
        <span className={stagePill(o.stage)}>{stageLabel(o.stage)}</span>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="row between"><h3>Stage</h3>
          {o.stage !== 'cancelled' && next && <button className="btn sm" onClick={() => move(next[0])}>Move to {next[1]} →</button>}</div>
        <div className="stages">
          {STAGES.map(([k, l], i) => <div key={k} className={'s' + (i < curIdx ? ' done' : '') + (k === o.stage ? ' cur' : '')} onClick={() => k !== o.stage && window.confirm(`Move to ${l}?`) && move(k)}>{l}</div>)}
        </div>
      </div>

      {money && (
        <div className="grid g3" style={{ marginBottom: 14 }}>
          <div className="stat"><div className="label">Total</div><div className="value">{inr(o.total)}</div></div>
          <div className="stat"><div className="label">Paid</div><div className="value">{inr(o.paid)}</div></div>
          <div className={'stat' + (o.balance > 0 ? ' accent' : '')}><div className="label">Balance</div><div className="value">{inr(o.balance)}</div></div>
        </div>
      )}

      <div className="card">
        <div className="row between"><h3>Items</h3>{money && <Link className="btn ghost sm" to={`/orders/${id}/edit`}>Edit</Link>}</div>
        <ItemsTable items={o.items} money={money} />
        {money && o.discount > 0 && <div className="small muted" style={{ textAlign: 'right' }}>Discount {inr(o.discount)}</div>}
        {o.notes && <p className="small muted">{o.notes}</p>}
      </div>

      {money && (
        <div className="card">
          <div className="row between"><h3>Payments</h3><button className="btn accent sm" onClick={() => setModal('pay')}>+ Receive payment</button></div>
          {o.payments.length === 0 ? <div className="empty">No payments yet</div> :
            o.payments.map((p) => (
              <div key={p.id} className="list-item">
                <div className="grow"><div className="title">{inr(p.amount)} <span className="pill">{p.type}</span></div><div className="small muted">{fmtDate(p.date)} · {p.mode.toUpperCase()} · {p.receipt_no} · by {p.by}</div></div>
                {isOwner && <button className="btn danger sm" onClick={async () => { if (window.confirm('Delete this payment?')) { await api('/payments/' + p.id, { method: 'DELETE' }); load() } }}>Delete</button>}
              </div>
            ))}
        </div>
      )}

      <div className="card">
        <div className="row between"><h3>Shoot bookings</h3>{money && <button className="btn ghost sm" onClick={() => setModal('book')}>+ Book shoot</button>}</div>
        {o.bookings.length === 0 ? <div className="empty">No shoot booked</div> :
          o.bookings.map((b) => (
            <div key={b.id} className="list-item">
              <div className="pill accent">{fmtDate(b.date)}</div>
              <div className="grow"><div className="title">{b.start}–{b.end} · {b.location}</div>
                <div className="small muted">{(b.crew || []).map((c) => users?.find((u) => u.id === c)?.name).filter(Boolean).join(', ') || 'No crew assigned'}</div></div>
            </div>
          ))}
      </div>

      <LinksCard o={o} reload={load} canEdit={money} />

      {isOwner && o.expenses?.length > 0 && (
        <div className="card">
          <h3>Costs on this order</h3>
          {o.expenses.map((e) => <div key={e.id} className="list-item"><div className="grow">{e.category}<div className="small muted">{e.note}</div></div><span>{inr(e.amount)}</span></div>)}
          <div className="row between" style={{ marginTop: 8 }}><strong>Order profit</strong><strong>{inr(o.total - o.expenses.reduce((s, e) => s + e.amount, 0))}</strong></div>
        </div>
      )}

      {money && (
        <div className="card">
          <h3>Share and print</h3>
          <div className="row">
            <button className="btn accent sm" onClick={() => sendBillWhatsApp(o, brands.find((x) => x.id === o.brand))}>{o.stage === 'quoted' ? 'Send quote on WhatsApp' : 'Send bill on WhatsApp'}</button>
            <a className="btn ghost sm" href={'/print/' + id + '?type=quote'} target="_blank">Quote PDF</a>
            <a className="btn ghost sm" href={'/print/' + id + '?type=invoice'} target="_blank">Invoice</a>
            <button className="btn ghost sm" onClick={() => msg('ready')}>WhatsApp ready</button>
            {o.balance > 0 && <button className="btn ghost sm" onClick={() => msg('reminder')}>Payment reminder</button>}
            <button className="btn ghost sm" onClick={() => msg('thanks')}>Thank you + review</button>
            {o.stage !== 'cancelled' && <button className="btn danger sm" onClick={() => window.confirm('Cancel this order?') && move('cancelled')}>Cancel order</button>}
          </div>
        </div>
      )}

      <div className="card">
        <h3>History</h3>
        {(o.stage_history || []).slice().reverse().map((h, i) => <div key={i} className="small muted" style={{ padding: '3px 0' }}>{new Date(h.at).toLocaleString('en-IN')} — {stageLabel(h.stage)} by {h.by}{h.override ? ' (owner override)' : ''}</div>)}
      </div>

      {modal === 'pay' && <PaymentModal o={o} onClose={() => setModal(null)} onDone={() => { setModal(null); load() }} />}
      {modal === 'book' && <BookingModal orderId={id} users={users} defaultDate={o.event_date} onClose={() => setModal(null)} onDone={() => { setModal(null); load() }} />}
    </div>
  )
}

function LinksCard({ o, reload, canEdit }) {
  const [edit, setEdit] = useState(false)
  const [links, setLinks] = useState(o.links || {})
  const save = async () => {
    try { await api('/orders/' + o.id, { method: 'PUT', body: { ...o, links } }); setEdit(false); reload(); toast('Links saved') } catch (e) { toast(e.message, true) }
  }
  const L = [['raw', 'Raw photos'], ['gallery', 'Selection gallery'], ['final', 'Final photos / video']]
  return (
    <div className="card">
      <div className="row between"><h3>Photo links</h3>{canEdit && !edit && <button className="btn ghost sm" onClick={() => setEdit(true)}>Edit</button>}</div>
      {edit ? <>
        {L.map(([k, l]) => <Field key={k} label={l + ' (Google Drive / gallery link)'}><input value={links[k] || ''} onChange={(e) => setLinks({ ...links, [k]: e.target.value })} /></Field>)}
        <button className="btn sm" onClick={save}>Save links</button>
      </> : L.map(([k, l]) => <div key={k} className="list-item"><div className="grow">{l}</div>{o.links?.[k] ? <a href={o.links[k]} target="_blank" className="small">Open ↗</a> : <span className="small muted">Not added</span>}</div>)}
    </div>
  )
}

function PaymentModal({ o, onClose, onDone }) {
  const [f, setF] = useState({ amount: o.balance > 0 ? o.balance : 0, mode: 'upi', type: o.paid === 0 ? 'advance' : o.balance <= 0 ? 'part' : 'balance', note: '', date: todayStr() })
  const save = async () => {
    try { await api('/payments', { method: 'POST', body: { ...f, order_id: o.id, amount: Number(f.amount) } }); toast('Payment recorded'); onDone() } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title="Receive payment" onClose={onClose}>
      <div className="grid g2">
        <Field label="Amount (₹)"><input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Mode"><select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
        <Field label="Type"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="advance">Advance</option><option value="part">Part</option><option value="balance">Balance</option></select></Field>
        <Field label="Date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      </div>
      <Field label="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <button className="btn block" onClick={save}>Save payment</button>
    </Modal>
  )
}

export function BookingModal({ orderId = '', brand = 'delume', users, defaultDate, booking, onClose, onDone }) {
  const [f, setF] = useState(booking || { order_id: orderId, brand, title: '', date: defaultDate || todayStr(), start: '10:00', end: '12:00', location: 'Studio', crew: [], notes: '' })
  const crewUsers = (users || []).filter((u) => ['photographer', 'editor', 'owner', 'frontdesk'].includes(u.role))
  const save = async () => {
    try {
      if (booking) await api('/bookings/' + booking.id, { method: 'PUT', body: f })
      else await api('/bookings', { method: 'POST', body: f })
      toast('Shoot booked'); onDone()
    } catch (e) { toast(e.message, true) }
  }
  const del = async () => { if (window.confirm('Delete this booking?')) { await api('/bookings/' + booking.id, { method: 'DELETE' }); onDone() } }
  return (
    <Modal title={booking ? 'Edit shoot' : 'Book shoot'} onClose={onClose}>
      {!orderId && <Field label="Title"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Diwali mini sessions" /></Field>}
      <div className="grid g3">
        <Field label="Date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Start"><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="End"><input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
      </div>
      <Field label="Location"><input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
      <div className="label-caps" style={{ marginBottom: 6 }}>Crew</div>
      <div className="row" style={{ marginBottom: 12 }}>
        {crewUsers.map((u) => (
          <label key={u.id} className="pill" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={f.crew.includes(u.id)} onChange={(e) => setF({ ...f, crew: e.target.checked ? [...f.crew, u.id] : f.crew.filter((x) => x !== u.id) })} /> {u.name}
          </label>
        ))}
        {crewUsers.length === 0 && <span className="small muted">Add photographers in Team</span>}
      </div>
      <Field label="Notes"><textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="row"><button className="btn" onClick={save}>Save</button>{booking && <button className="btn danger" onClick={del}>Delete</button>}</div>
    </Modal>
  )
}
