import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, inr, useApi, useAuth, toast, Modal, Field, VERTICALS } from '../lib.jsx'

const LINE_TYPES = [['product', 'Product'], ['service', 'Service'], ['package', 'Package'], ['addon', 'Add-on service']]

export function Catalog() {
  const [list, load] = useApi('/catalog')
  const [edit, setEdit] = useState(null)
  const [q, setQ] = useState('')
  if (!list) return <div className="empty">Loading…</div>
  const shown = list.filter((c) => c.active && c.name.toLowerCase().includes(q.toLowerCase()))
  const cats = [...new Set(shown.map((c) => c.category))]
  return (
    <div>
      <div className="row between"><h1>Catalog & prices</h1><button className="btn" onClick={() => setEdit({})}>+ New item</button></div>
      <input placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
      {cats.map((cat) => (
        <div key={cat} className="card">
          <h3>{cat}</h3>
          {shown.filter((c) => c.category === cat).map((c) => (
            <div key={c.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEdit(c)}>
              <div className="grow">
                <div className="title">{c.name}</div>
                <div className="small muted">{c.variants.map((v) => `${v.name}: ${v.price ? inr(v.price) : '—'}${v.urgent_price ? ` (urgent ${inr(v.urgent_price)})` : ''}`).join(' · ')}</div>
              </div>
              {c.variants.some((v) => !v.price && !v.urgent_price) && <span className="pill warn">Set price</span>}
            </div>
          ))}
        </div>
      ))}
      {edit && <CatalogModal c={edit} cats={[...new Set(list.map((c) => c.category))]} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function CatalogModal({ c, cats, onClose, onDone }) {
  const [f, setF] = useState({ name: '', category: cats[0] || '', line_type: 'product', vertical: 'Fotale Studios', unit: 'piece', price_type: 'fixed', active: true, variants: [{ name: 'Standard', price: 0 }], ...c })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setV = (i, k, val) => setF({ ...f, variants: f.variants.map((v, j) => (j === i ? { ...v, [k]: val } : v)) })
  const save = async () => {
    const body = { ...f, variants: f.variants.map((v) => ({ ...v, price: Number(v.price || 0), cost: Number(v.cost || 0), urgent_price: v.urgent_price ? Number(v.urgent_price) : null })) }
    try {
      if (c.id) await api('/catalog/' + c.id, { method: 'PUT', body }); else await api('/catalog', { method: 'POST', body })
      toast('Saved'); onDone()
    } catch (e) { toast(e.message, true) }
  }
  const remove = async () => { if (window.confirm('Hide this item from the catalog?')) { await api('/catalog/' + c.id, { method: 'DELETE' }); onDone() } }
  return (
    <Modal title={c.id ? 'Edit item' : 'New item'} onClose={onClose}>
      <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
      <div className="grid g2">
        <Field label="Category"><input list="cats" value={f.category} onChange={set('category')} /><datalist id="cats">{cats.map((x) => <option key={x} value={x} />)}</datalist></Field>
        <Field label="Type"><select value={f.line_type} onChange={set('line_type')}>{LINE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Vertical"><select value={f.vertical} onChange={set('vertical')}>{VERTICALS.map((v) => <option key={v}>{v}</option>)}</select></Field>
        <Field label="Unit"><input value={f.unit} onChange={set('unit')} placeholder="piece / photo / session" /></Field>
      </div>
      <div className="label-caps" style={{ marginBottom: 6 }}>Options and prices (₹)</div>
      <div className="table-wrap"><table className="t">
        <thead><tr><th>Option</th><th>Price</th><th>Urgent</th><th>Cost</th><th /></tr></thead>
        <tbody>{f.variants.map((v, i) => (
          <tr key={i}>
            <td><input value={v.name} onChange={(e) => setV(i, 'name', e.target.value)} /></td>
            <td><input type="number" value={v.price} onChange={(e) => setV(i, 'price', e.target.value)} style={{ width: 90 }} /></td>
            <td><input type="number" value={v.urgent_price || ''} onChange={(e) => setV(i, 'urgent_price', e.target.value)} style={{ width: 80 }} /></td>
            <td><input type="number" value={v.cost || ''} onChange={(e) => setV(i, 'cost', e.target.value)} style={{ width: 80 }} /></td>
            <td><button className="btn danger sm" onClick={() => setF({ ...f, variants: f.variants.filter((_, j) => j !== i) })}>✕</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <button className="btn ghost sm" style={{ margin: '8px 0 12px' }} onClick={() => setF({ ...f, variants: [...f.variants, { name: '', price: 0 }] })}>+ Add option</button>
      {f.variants.some((v) => v.slabs?.length) && <p className="small muted">Bulk rates: {f.variants.flatMap((v) => (v.slabs || []).map((s) => `${v.name} ${s.min_qty}+ @ ${inr(s.price)}`)).join(', ')}</p>}
      <div className="row"><button className="btn" onClick={save}>Save</button>{c.id && <button className="btn danger" onClick={remove}>Hide item</button>}</div>
    </Modal>
  )
}

export function Team() {
  const [list, load] = useApi('/users')
  const [edit, setEdit] = useState(null)
  const R = { owner: 'Owner', frontdesk: 'Front desk', photographer: 'Photographer / videographer', editor: 'Editor / designer' }
  return (
    <div>
      <div className="row between"><h1>Team</h1><button className="btn" onClick={() => setEdit({})}>+ Add member</button></div>
      <div className="card">
        {(list || []).map((u) => (
          <div key={u.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEdit(u)}>
            <div className="grow"><div className="title">{u.name}</div><div className="small muted">{u.mobile} · {R[u.role]}</div></div>
            {!u.active && <span className="pill bad">Inactive</span>}
          </div>
        ))}
      </div>
      {edit && <UserModal u={edit} roles={R} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function UserModal({ u, roles, onClose, onDone }) {
  const [f, setF] = useState({ name: '', mobile: '', role: 'frontdesk', password: '', active: true, ...u, password: '' })
  const save = async () => {
    try {
      if (u.id) await api('/users/' + u.id, { method: 'PUT', body: f }); else await api('/users', { method: 'POST', body: f })
      toast('Saved'); onDone()
    } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={u.id ? 'Edit member' : 'Add member'} onClose={onClose}>
      <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Mobile (login)"><input value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
      <Field label="Role"><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(roles).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label={u.id ? 'New password (leave blank to keep)' : 'Password (min 6 characters)'}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <label className="row small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}

export function Settings() {
  const [s, , , setS] = useApi('/settings')
  const [pw, setPw] = useState({ old_password: '', new_password: '' })
  if (!s) return <div className="empty">Loading…</div>
  const set = (k, type) => (e) => setS({ ...s, [k]: type === 'check' ? e.target.checked : type === 'num' ? Number(e.target.value) : e.target.value })
  const save = async () => { try { setS(await api('/settings', { method: 'PUT', body: s })); toast('Settings saved') } catch (e) { toast(e.message, true) } }
  const changePw = async () => { try { await api('/auth/password', { method: 'POST', body: pw }); toast('Password changed'); setPw({ old_password: '', new_password: '' }) } catch (e) { toast(e.message, true) } }
  return (
    <div>
      <h1>Settings</h1>
      <div className="card">
        <h3>Business</h3>
        <div className="grid g2 stack">
          <Field label="Business name"><input value={s.business_name} onChange={set('business_name')} /></Field>
          <Field label="Tagline"><input value={s.tagline} onChange={set('tagline')} /></Field>
          <Field label="Address"><input value={s.address} onChange={set('address')} /></Field>
          <Field label="Phone"><input value={s.phone} onChange={set('phone')} /></Field>
          <Field label="UPI ID (shown on quotes and reminders)"><input value={s.upi_id} onChange={set('upi_id')} /></Field>
          <Field label="GSTIN"><input value={s.gstin} onChange={set('gstin')} /></Field>
        </div>
        <label className="row small" style={{ marginBottom: 10 }}><input type="checkbox" checked={s.gst_registered} onChange={set('gst_registered', 'check')} /> GST registered (prices include GST; invoice shows the split)</label>
        <div className="grid g3">
          <Field label="GST rate %"><input type="number" value={s.gst_rate} onChange={set('gst_rate', 'num')} /></Field>
          <Field label="Advance needed to book %"><input type="number" value={s.advance_pct} onChange={set('advance_pct', 'num')} /></Field>
          <Field label="Free album revisions"><input type="number" value={s.free_revisions} onChange={set('free_revisions', 'num')} /></Field>
        </div>
        <button className="btn" onClick={save}>Save settings</button>
      </div>
      <div className="card">
        <h3>Change my password</h3>
        <div className="grid g2 stack">
          <Field label="Current password"><input type="password" value={pw.old_password} onChange={(e) => setPw({ ...pw, old_password: e.target.value })} /></Field>
          <Field label="New password"><input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
        </div>
        <button className="btn ghost" onClick={changePw}>Change password</button>
      </div>
    </div>
  )
}

export function More() {
  const { user, logout } = useAuth()
  const money = ['owner', 'frontdesk'].includes(user.role)
  const owner = user.role === 'owner'
  const links = [
    ...(money ? [['/enquiries', 'Enquiries'], ['/customers', 'Customers'], ['/expenses', 'Expenses']] : []),
    ...(owner ? [['/pnl', 'Profit & loss'], ['/catalog', 'Catalog & prices'], ['/team', 'Team'], ['/settings', 'Settings']] : []),
  ]
  return (
    <div>
      <h1>More</h1>
      <div className="card">
        {links.map(([to, l]) => <Link key={to} to={to} className="list-item"><div className="grow">{l}</div><span className="muted">›</span></Link>)}
        <a href="#" className="list-item" onClick={(e) => { e.preventDefault(); logout() }}><div className="grow">Sign out</div></a>
      </div>
      <p className="small muted" style={{ textAlign: 'center', fontFamily: 'var(--serif)', fontStyle: 'italic' }}>Every picture has a tale.</p>
    </div>
  )
}
