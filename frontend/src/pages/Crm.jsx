import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, inr, fmtDate, useApi, useBrand, BrandPill, toast, Modal, Field, SOURCES, stageLabel, stagePill, waLink } from '../lib.jsx'

const INTERESTS = ['Newborn', 'Kids', 'Maternity', 'Cake smash', 'Birthday', 'Family', 'Couple / pre-wedding', 'Portfolio', 'Wedding', 'Video / reels', 'Prints / frames', 'Album', 'Commercial', 'Other']
const ESTATUS = [['new', 'New'], ['follow_up', 'Follow up'], ['converted', 'Converted'], ['lost', 'Lost']]

export function Enquiries() {
  const nav = useNavigate()
  const [status, setStatus] = useState('')
  const { brand, setBrand } = useBrand()
  const [list, load] = useApi(`/enquiries?brand=${brand}&status=${status}`, [status, brand])
  const [edit, setEdit] = useState(null)
  const convert = async (e) => {
    try { const r = await api(`/enquiries/${e.id}/convert`, { method: 'POST' }); toast('Converted — create the quote'); if (r.brand && r.brand !== brand) setBrand(r.brand); nav('/orders/new?customer=' + r.customer_id) }
    catch (err) { toast(err.message, true) }
  }
  return (
    <div>
      <div className="row between"><h1>Enquiries</h1><button className="btn" onClick={() => setEdit({})}>+ New enquiry</button></div>
      <div className="tabs">
        <button className={status === '' ? 'on' : ''} onClick={() => setStatus('')}>All</button>
        {ESTATUS.map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      <div className="card">
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No enquiries</div> :
          list.map((e) => (
            <div key={e.id} className="list-item">
              <div className="grow" style={{ cursor: 'pointer' }} onClick={() => setEdit(e)}>
                <div className="title">{e.name} <span className="pill">{ESTATUS.find((s) => s[0] === e.status)?.[1]}</span><BrandPill id={e.brand} />{e.referred_by_brand && e.referred_by_brand !== e.brand ? <span className="pill accent" style={{ marginLeft: 6 }}>Lead from Photoplus</span> : null}</div>
                <div className="small muted">{[e.interest, e.source, e.mobile, e.event_date && 'Event ' + fmtDate(e.event_date), e.follow_up_date && 'Follow up ' + fmtDate(e.follow_up_date)].filter(Boolean).join(' · ')}</div>
              </div>
              {e.mobile && <a className="btn ghost sm" target="_blank" href={waLink(e.mobile, `Hello ${e.name.split(' ')[0]}, thank you for your enquiry with delumé! `)}>WhatsApp</a>}
              {!['converted', 'lost'].includes(e.status) && <button className="btn accent sm" onClick={() => convert(e)}>Convert</button>}
            </div>
          ))}
      </div>
      {edit && <EnquiryModal e={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function EnquiryModal({ e, onClose, onDone }) {
  const { brand, brands } = useBrand()
  const [f, setF] = useState({ name: '', mobile: '', brand: brand === 'all' ? 'delume' : brand, source: 'Instagram', interest: 'Newborn', vertical: '', event_date: '', budget: 0, status: 'new', follow_up_date: '', notes: '', lost_reason: '', ...e })
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value })
  const save = async () => {
    if (!f.name) return toast('Enter a name', true)
    try {
      const body = { ...f, budget: Number(f.budget || 0) }
      if (e.id) await api('/enquiries/' + e.id, { method: 'PUT', body }); else await api('/enquiries', { method: 'POST', body })
      toast('Enquiry saved'); onDone()
    } catch (err) { toast(err.message, true) }
  }
  return (
    <Modal title={e.id ? 'Enquiry' : 'New enquiry'} onClose={onClose}>
      <div className="grid g2">
        <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Mobile"><input value={f.mobile} onChange={set('mobile')} inputMode="numeric" /></Field>
        <Field label="Interested in"><select value={f.interest} onChange={set('interest')}>{INTERESTS.map((i) => <option key={i}>{i}</option>)}</select></Field>
        <Field label="Source"><select value={f.source} onChange={set('source')}>{SOURCES.map((i) => <option key={i}>{i}</option>)}</select></Field>
        <Field label="Outlet"><select value={f.brand} onChange={set('brand')}>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="Budget (₹)"><input type="number" value={f.budget} onChange={set('budget')} /></Field>
        <Field label="Event / due date"><input type="date" value={f.event_date} onChange={set('event_date')} /></Field>
        <Field label="Next follow-up"><input type="date" value={f.follow_up_date} onChange={set('follow_up_date')} /></Field>
        <Field label="Status"><select value={f.status} onChange={set('status')}>{ESTATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {f.status === 'lost' && <Field label="Lost reason"><input value={f.lost_reason} onChange={set('lost_reason')} /></Field>}
      </div>
      <Field label="Notes"><textarea value={f.notes} onChange={set('notes')} /></Field>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}

export function Customers() {
  const [q, setQ] = useState('')
  const [list] = useApi('/customers?q=' + encodeURIComponent(q), [q])
  return (
    <div>
      <h1>Customers</h1>
      <input placeholder="Search by name or mobile" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
      <div className="card">
        {!list ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">No customers yet</div> :
          list.map((c) => (
            <Link key={c.id} to={'/customers/' + c.id} className="list-item">
              <div className="grow"><div className="title">{c.name}</div><div className="small muted">{[c.mobile, c.city, c.source].filter(Boolean).join(' · ')}</div></div>
            </Link>
          ))}
      </div>
    </div>
  )
}

export function CustomerDetail() {
  const { id } = useParams()
  const [c, load] = useApi('/customers/' + id)
  const [edit, setEdit] = useState(false)
  if (!c) return <div className="empty">Loading…</div>
  const spent = c.orders.filter((o) => o.stage !== 'cancelled' && o.stage !== 'quoted').reduce((s, o) => s + o.total, 0)
  const due = c.orders.filter((o) => o.stage !== 'cancelled' && o.stage !== 'quoted').reduce((s, o) => s + o.balance, 0)
  return (
    <div>
      <div className="row between">
        <div><h1 style={{ marginBottom: 4 }}>{c.name}</h1><div className="small muted">{[c.mobile, c.email, c.city].filter(Boolean).join(' · ')}</div></div>
        <div className="row">
          <button className="btn ghost sm" onClick={() => setEdit(true)}>Edit</button>
          <Link className="btn sm" to={'/orders/new?customer=' + id}>+ New order</Link>
        </div>
      </div>
      <div className="grid g3" style={{ margin: '14px 0' }}>
        <div className="stat"><div className="label">Orders</div><div className="value">{c.orders.length}</div><div className="small muted">{(c.brands_used || []).map((b) => b === 'delume' ? 'delumé' : 'Photoplus').join(' · ')}</div></div>
        <div className="stat"><div className="label">Total spent</div><div className="value">{inr(spent)}</div></div>
        <div className={'stat' + (due > 0 ? ' accent' : '')}><div className="label">Due</div><div className="value">{inr(due)}</div></div>
      </div>
      <div className="card">
        <h3>Family occasions</h3>
        {(c.occasions || []).length === 0 ? <div className="small muted">Add baby's birthday, anniversary etc. for repeat-shoot reminders.</div> :
          c.occasions.map((o, i) => <div key={i} className="list-item"><div className="grow">{o.type}{o.person ? ' — ' + o.person : ''}</div><span>{fmtDate(o.date)}</span></div>)}
      </div>
      <div className="card">
        <h3>Orders</h3>
        {c.orders.length === 0 ? <div className="empty">No orders yet</div> : c.orders.map((o) => (
          <Link key={o.id} to={'/orders/' + o.id} className="list-item">
            <div className="grow"><div className="title">{o.order_no}</div><div className="small muted">{fmtDate(o.order_date)} · {o.items.map((i) => i.name).join(', ')}</div></div>
            <div style={{ textAlign: 'right' }}><span className={stagePill(o.stage)}>{stageLabel(o.stage)}</span><div className="small">{inr(o.total)}</div></div>
          </Link>
        ))}
      </div>
      {c.notes && <div className="card"><h3>Notes</h3><p className="small">{c.notes}</p></div>}
      {edit && <CustomerModal c={c} onClose={() => setEdit(false)} onDone={() => { setEdit(false); load() }} />}
    </div>
  )
}

function CustomerModal({ c, onClose, onDone }) {
  const [f, setF] = useState({ name: c.name, mobile: c.mobile || '', email: c.email || '', city: c.city || '', source: c.source || '', notes: c.notes || '', occasions: c.occasions || [] })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => { try { await api('/customers/' + c.id, { method: 'PUT', body: f }); toast('Saved'); onDone() } catch (e) { toast(e.message, true) } }
  const setOcc = (i, k, v) => setF({ ...f, occasions: f.occasions.map((o, j) => (j === i ? { ...o, [k]: v } : o)) })
  return (
    <Modal title="Edit customer" onClose={onClose}>
      <div className="grid g2">
        <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Mobile"><input value={f.mobile} onChange={set('mobile')} /></Field>
        <Field label="Email"><input value={f.email} onChange={set('email')} /></Field>
        <Field label="City"><input value={f.city} onChange={set('city')} /></Field>
        <Field label="Source"><select value={f.source} onChange={set('source')}><option value="" />{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Field>
      </div>
      <div className="label-caps" style={{ marginBottom: 6 }}>Family occasions</div>
      {f.occasions.map((o, i) => (
        <div key={i} className="grid g3">
          <select value={o.type} onChange={(e) => setOcc(i, 'type', e.target.value)}>{["Baby's birthday", 'Birthday', 'Anniversary', 'Due date', 'Other'].map((t) => <option key={t}>{t}</option>)}</select>
          <input placeholder="Person" value={o.person || ''} onChange={(e) => setOcc(i, 'person', e.target.value)} />
          <input type="date" value={o.date || ''} onChange={(e) => setOcc(i, 'date', e.target.value)} />
        </div>
      ))}
      <button className="btn ghost sm" style={{ margin: '8px 0 12px' }} onClick={() => setF({ ...f, occasions: [...f.occasions, { type: "Baby's birthday", person: '', date: '' }] })}>+ Add occasion</button>
      <Field label="Notes"><textarea value={f.notes} onChange={set('notes')} /></Field>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}
