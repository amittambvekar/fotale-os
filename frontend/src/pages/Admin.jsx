import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, inr, useApi, useAuth, useBrand, NeedBrand, BrandMark, toast, Modal, Field } from '../lib.jsx'

const LINE_TYPES = [['product', 'Product'], ['service', 'Service'], ['package', 'Package'], ['addon', 'Add-on service']]
const TYPE_LABEL = Object.fromEntries(LINE_TYPES)

// ---------------- Catalog ----------------
export function Catalog() {
  return <NeedBrand what="Each catalog"><CatalogInner /></NeedBrand>
}

function CatalogInner() {
  const { current: b, brands } = useBrand()
  const [showArchived, setShowArchived] = useState(false)
  const [list, load] = useApi(`/catalog?brand=${b.id}&archived=true`, [b.id])
  const [edit, setEdit] = useState(null)
  const [bulk, setBulk] = useState(false)
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  if (!list) return <div className="empty">Loading…</div>
  const shown = list.filter((c) => (showArchived ? !c.active : c.active) && c.name.toLowerCase().includes(q.toLowerCase()) && (!type || c.line_type === type))
  const cats = [...new Set(shown.map((c) => c.category))]
  const archivedCount = list.filter((c) => !c.active).length
  const others = brands.filter((x) => x.id !== b.id)

  const act = async (fn, msg) => { try { await fn(); toast(msg); load() } catch (e) { toast(e.message, true) } }
  const archive = (c) => act(() => api(`/catalog/${c.id}/archive`, { method: 'POST' }), `${c.name} archived`)
  const restore = (c) => act(() => api(`/catalog/${c.id}/restore`, { method: 'POST' }), `${c.name} restored`)
  const remove = (c) => {
    if (!window.confirm(`Delete "${c.name}" permanently? This can't be undone.`)) return
    api('/catalog/' + c.id, { method: 'DELETE' }).then(() => { toast('Deleted'); load() }).catch((e) => {
      if (window.confirm(e.message + '\n\nArchive it instead?')) archive(c)
    })
  }
  const duplicate = (c, to) => act(() => api(`/catalog/${c.id}/duplicate`, { method: 'POST', body: { brand: to.id } }),
    to.id === b.id ? 'Copy created' : `Copied to ${to.name} — set its price there`)

  return (
    <div>
      <div className="label-caps">{b.name}</div>
      <div className="row between">
        <h1>Catalog & prices</h1>
        <div className="row">
          <button className="btn ghost" onClick={() => setBulk(true)}>Bulk price change</button>
          <button className="btn" onClick={() => setEdit({})}>+ New item</button>
        </div>
      </div>
      <div className="tabs">
        <button className={!showArchived ? 'on' : ''} onClick={() => setShowArchived(false)}>Active</button>
        <button className={showArchived ? 'on' : ''} onClick={() => setShowArchived(true)}>Archived ({archivedCount})</button>
        <span style={{ width: 10 }} />
        <button className={!type ? 'on' : ''} onClick={() => setType('')}>All types</button>
        {LINE_TYPES.map(([k, l]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}s</button>)}
      </div>
      <input placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
      {cats.length === 0 && <div className="card empty">{showArchived ? 'No archived items' : 'No items'}</div>}
      {cats.map((cat) => (
        <div key={cat} className="card">
          <h3>{cat}</h3>
          {shown.filter((c) => c.category === cat).map((c) => (
            <div key={c.id} className="list-item">
              <div className="grow" style={{ cursor: 'pointer' }} onClick={() => setEdit(c)}>
                <div className="title">{c.name} <span className="pill">{TYPE_LABEL[c.line_type] || c.line_type}</span>{c.variants.some((v) => !v.price && !v.urgent_price) && <span className="pill warn" style={{ marginLeft: 6 }}>Set price</span>}</div>
                <div className="small muted">{c.variants.map((v) => `${v.name}: ${v.price ? inr(v.price) : '—'}${v.urgent_price ? ` (urgent ${inr(v.urgent_price)})` : ''}`).join(' · ')}</div>
              </div>
              <ItemMenu c={c} others={others} self={b} onEdit={() => setEdit(c)} onArchive={() => archive(c)} onRestore={() => restore(c)} onDelete={() => remove(c)} onDuplicate={(to) => duplicate(c, to)} />
            </div>
          ))}
        </div>
      ))}
      {edit && <CatalogModal c={edit} brand={b} cats={[...new Set(list.map((c) => c.category))]} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }}
        onArchive={edit.id ? () => { archive(edit); setEdit(null) } : null} onDelete={edit.id ? () => { setEdit(null); remove(edit) } : null} />}
      {bulk && <BulkPriceModal brand={b} cats={[...new Set(list.filter((c) => c.active).map((c) => c.category))]} onClose={() => setBulk(false)} onDone={() => { setBulk(false); load() }} />}
    </div>
  )
}

function ItemMenu({ c, others, self, onEdit, onArchive, onRestore, onDelete, onDuplicate }) {
  const [open, setOpen] = useState(false)
  const item = (label, fn, cls = '') => <button key={label} className={'menu-item ' + cls} onClick={() => { setOpen(false); fn() }}>{label}</button>
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn ghost sm" onClick={() => setOpen(!open)} aria-label="Item actions">•••</button>
      {open && <>
        <div style={{ position: 'fixed', inset: 0, zIndex: 30 }} onClick={() => setOpen(false)} />
        <div className="menu">
          {c.active ? <>
            {item('Edit', onEdit)}
            {item('Duplicate', () => onDuplicate(self))}
            {others.map((o) => item(`Copy to ${o.name}`, () => onDuplicate(o)))}
            {item('Archive (hide from sale)', onArchive)}
          </> : item('Restore', onRestore)}
          {item('Delete permanently', onDelete, 'danger')}
        </div>
      </>}
    </div>
  )
}

function CatalogModal({ c, brand, cats, onClose, onDone, onArchive, onDelete }) {
  const [f, setF] = useState({ name: '', category: cats[0] || '', line_type: 'product', vertical: brand.verticals?.[0] || '', unit: 'piece', price_type: 'fixed', active: true, variants: [{ name: 'Standard', price: 0 }], ...c, brand: c.brand || brand.id })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setV = (i, k, val) => setF({ ...f, variants: f.variants.map((v, j) => (j === i ? { ...v, [k]: val } : v)) })
  const save = async () => {
    if (!f.name || !f.category) return toast('Name and category are needed', true)
    if (!f.variants.length) return toast('Add at least one option', true)
    const body = { ...f, variants: f.variants.map((v) => ({ ...v, price: Number(v.price || 0), cost: Number(v.cost || 0), urgent_price: v.urgent_price ? Number(v.urgent_price) : null })) }
    try {
      if (c.id) await api('/catalog/' + c.id, { method: 'PUT', body }); else await api('/catalog', { method: 'POST', body })
      toast('Saved'); onDone()
    } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={c.id ? 'Edit item' : `New ${brand.name} item`} onClose={onClose}>
      <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
      <div className="grid g2">
        <Field label="Category"><input list="cats" value={f.category} onChange={set('category')} /><datalist id="cats">{cats.map((x) => <option key={x} value={x} />)}</datalist></Field>
        <Field label="Type"><select value={f.line_type} onChange={set('line_type')}>{LINE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Vertical"><select value={f.vertical} onChange={set('vertical')}>{(brand.verticals || []).map((v) => <option key={v}>{v}</option>)}</select></Field>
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
            <td><button className="btn danger sm" onClick={() => setF({ ...f, variants: f.variants.filter((_, j) => j !== i) })} aria-label="Remove option">✕</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <button className="btn ghost sm" style={{ margin: '8px 0 12px' }} onClick={() => setF({ ...f, variants: [...f.variants, { name: '', price: 0 }] })}>+ Add option</button>
      {f.variants.some((v) => v.slabs?.length) && <p className="small muted">Bulk rates: {f.variants.flatMap((v) => (v.slabs || []).map((s) => `${v.name} ${s.min_qty}+ @ ${inr(s.price)}`)).join(', ')}</p>}
      <div className="row">
        <button className="btn" onClick={save}>Save</button>
        {onArchive && f.active && <button className="btn ghost" onClick={onArchive}>Archive</button>}
        {onDelete && <button className="btn danger right" onClick={onDelete}>Delete</button>}
      </div>
    </Modal>
  )
}

function BulkPriceModal({ brand, cats, onClose, onDone }) {
  const [f, setF] = useState({ category: '', percent: 10, round_to: 5 })
  const save = async () => {
    const scope = f.category || `all ${brand.name} categories`
    if (!window.confirm(`Change prices in ${scope} by ${f.percent > 0 ? '+' : ''}${f.percent}%, rounded to ₹${f.round_to}?`)) return
    try {
      const r = await api('/catalog/bulk-price', { method: 'POST', body: { brand: brand.id, category: f.category, percent: Number(f.percent), round_to: Number(f.round_to) } })
      toast(`${r.items_updated} items updated`); onDone()
    } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={`Bulk price change · ${brand.name}`} onClose={onClose}>
      <Field label="Category"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
      <div className="grid g2">
        <Field label="Change by % (use minus to reduce)"><input type="number" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} /></Field>
        <Field label="Round to nearest ₹"><select value={f.round_to} onChange={(e) => setF({ ...f, round_to: e.target.value })}>{[1, 5, 10, 50, 100].map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      <p className="small muted">Updates regular, urgent and bulk rates of active items. Prices already on past orders don't change.</p>
      <button className="btn block" onClick={save}>Apply</button>
    </Modal>
  )
}

// ---------------- Team ----------------
export function Team() {
  const [list, load] = useApi('/users')
  const { brands, nameOf } = useBrand()
  const [edit, setEdit] = useState(null)
  const R = { owner: 'Owner', frontdesk: 'Front desk', photographer: 'Photographer / videographer', editor: 'Editor / designer' }
  return (
    <div>
      <div className="row between"><h1>Team</h1><button className="btn" onClick={() => setEdit({})}>+ Add member</button></div>
      <div className="card">
        {(list || []).map((u) => (
          <div key={u.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEdit(u)}>
            <div className="grow"><div className="title">{u.name}</div><div className="small muted">{u.mobile} · {R[u.role]} · {u.role === 'owner' ? 'All outlets' : (u.brands || []).map(nameOf).join(' + ')}</div></div>
            {!u.active && <span className="pill bad">Inactive</span>}
          </div>
        ))}
      </div>
      {edit && <UserModal u={edit} roles={R} brands={brands} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function UserModal({ u, roles, brands, onClose, onDone }) {
  const [f, setF] = useState({ name: '', mobile: '', role: 'frontdesk', active: true, brands: brands.map((b) => b.id), ...u, password: '' })
  const toggle = (id) => setF({ ...f, brands: f.brands.includes(id) ? f.brands.filter((x) => x !== id) : [...f.brands, id] })
  const save = async () => {
    if (f.role !== 'owner' && !f.brands.length) return toast('Choose at least one outlet', true)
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
      {f.role !== 'owner' && <>
        <div className="label-caps" style={{ marginBottom: 6 }}>Works at</div>
        <div className="row" style={{ marginBottom: 12 }}>
          {brands.map((b) => <label key={b.id} className="pill" style={{ cursor: 'pointer' }}><input type="checkbox" checked={f.brands.includes(b.id)} onChange={() => toggle(b.id)} /> {b.name}</label>)}
        </div>
      </>}
      <Field label={u.id ? 'New password (leave blank to keep)' : 'Password (min 6 characters)'}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <label className="row small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}

// ---------------- Settings ----------------
export function Settings() {
  const [s, , , setS] = useApi('/settings')
  const { brands } = useBrand()
  const [pw, setPw] = useState({ old_password: '', new_password: '' })
  if (!s) return <div className="empty">Loading…</div>
  const set = (k, type) => (e) => setS({ ...s, [k]: type === 'check' ? e.target.checked : type === 'num' ? Number(e.target.value) : e.target.value })
  const save = async () => { try { setS(await api('/settings', { method: 'PUT', body: s })); toast('Settings saved') } catch (e) { toast(e.message, true) } }
  const changePw = async () => { try { await api('/auth/password', { method: 'POST', body: pw }); toast('Password changed'); setPw({ old_password: '', new_password: '' }) } catch (e) { toast(e.message, true) } }
  return (
    <div>
      <h1>Settings</h1>
      <h2 style={{ marginTop: 8 }}>Outlets</h2>
      <p className="small muted">Each outlet's name, logo, address and tagline print on its own quotes, invoices and WhatsApp messages.</p>
      {brands.map((b) => <BrandCard key={b.id} b={b} />)}

      <h2 style={{ marginTop: 20 }}>Business (same for both outlets)</h2>
      <div className="card">
        <div className="grid g2 stack">
          <Field label="Legal business name (on invoices)"><input value={s.business_name} onChange={set('business_name')} /></Field>
          <Field label="GSTIN"><input value={s.gstin} onChange={set('gstin')} /></Field>
        </div>
        <label className="row small" style={{ marginBottom: 10 }}><input type="checkbox" checked={s.gst_registered} onChange={set('gst_registered', 'check')} /> GST registered (prices include GST; invoice shows the split)</label>
        <div className="grid g4">
          <Field label="GST rate %"><input type="number" value={s.gst_rate} onChange={set('gst_rate', 'num')} /></Field>
          <Field label="Advance to book %"><input type="number" value={s.advance_pct} onChange={set('advance_pct', 'num')} /></Field>
          <Field label="Free album revisions"><input type="number" value={s.free_revisions} onChange={set('free_revisions', 'num')} /></Field>
          <Field label="Shared costs: delumé share %"><input type="number" min="0" max="100" value={s.shared_split_delume_pct} onChange={set('shared_split_delume_pct', 'num')} /></Field>
        </div>
        <p className="small muted" style={{ marginTop: -4 }}>Shared costs (rent, salaries, bills) are split {s.shared_split_delume_pct}% delumé / {100 - s.shared_split_delume_pct}% Photoplus in each outlet's P&L.</p>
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

function BrandCard({ b }) {
  const { reloadBrands } = useAuth()
  const [f, setF] = useState(b)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (patch) => {
    setBusy(true)
    try { const r = await api('/brands/' + b.id, { method: 'PUT', body: patch || f }); setF(r); await reloadBrands(); toast(`${r.name} saved`) } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  const onLogo = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 500 * 1024) return toast('Logo must be under 500 KB — export a smaller PNG', true)
    const rd = new FileReader()
    rd.onload = () => { setF({ ...f, logo: rd.result }); save({ logo: rd.result }) }
    rd.readAsDataURL(file)
  }
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 12 }}>
        <div style={{ minHeight: 40, display: 'flex', alignItems: 'center' }}><BrandMark b={f} size={28} /></div>
        <span className="pill">Invoices {b.prefix}-0001</span>
      </div>
      <div className="grid g2 stack">
        <Field label="Outlet name"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Tagline"><input value={f.tagline} onChange={set('tagline')} /></Field>
        <Field label="Descriptor line"><input value={f.descriptor || ''} onChange={set('descriptor')} /></Field>
        <Field label="Phone"><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Address (prints on invoices)"><input value={f.address} onChange={set('address')} /></Field>
        <Field label="UPI ID"><input value={f.upi_id} onChange={set('upi_id')} /></Field>
        <Field label="Staff discount limit %"><input type="number" value={f.discount_limit_pct} onChange={set('discount_limit_pct')} /></Field>
        <Field label="Logo (PNG/JPG/SVG, under 500 KB)">
          <div className="row"><input type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={onLogo} style={{ flex: 1 }} />{f.logo && <button className="btn ghost sm" onClick={() => { setF({ ...f, logo: '' }); save({ logo: '' }) }}>Remove</button>}</div>
        </Field>
      </div>
      <button className="btn" onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : `Save ${f.name}`}</button>
    </div>
  )
}

// ---------------- More (mobile menu) ----------------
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
    </div>
  )
}
