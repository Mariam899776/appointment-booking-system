import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const STATUS_EN = { pending: 'Pending', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled', no_show: 'No-show' };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const TABS = [
  ['dash', 'Dashboard'], ['bookings', 'All bookings'], ['services', 'Services'], ['staff', 'Team'],
  ['days', 'Days off'], ['settings', 'Settings'],
];

export default function Admin() {
  const [token, setToken] = useState(sessionStorage.getItem('mw_token') || '');
  const [tab, setTab] = useState('dash');
  const [error, setError] = useState('');

  function onLogin(t) {
    sessionStorage.setItem('mw_token', t);
    setToken(t);
  }
  function logout() {
    sessionStorage.removeItem('mw_token');
    setToken('');
  }

  if (!token) return <Login onLogin={onLogin} />;

  return (
    <div className="admin">
      <aside className="side">
        <div className="side-brand">Maw3id<small>Admin panel</small></div>
        <nav>
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => { setTab(k); setError(''); }}>{label}</button>
          ))}
        </nav>
        <div className="side-foot">
          <a href="#/">Open the site</a>
          <button onClick={logout}>Sign out</button>
        </div>
      </aside>
      <section className="panel">
        <h2 className="panel-title">{TABS.find((t) => t[0] === tab)[1]}</h2>
        {error && <p className="error" onClick={() => setError('')}>{error}</p>}
        {tab === 'dash' && <Dashboard token={token} onError={setError} />}
        {tab === 'bookings' && <Bookings token={token} onError={setError} />}
        {tab === 'services' && <Services token={token} onError={setError} />}
        {tab === 'staff' && <Staff token={token} onError={setError} />}
        {tab === 'days' && <Days token={token} onError={setError} />}
        {tab === 'settings' && <Settings token={token} onError={setError} />}
      </section>
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const r = await api.login(username, password);
      onLogin(r.token);
    } catch {
      setError('Wrong username or password');
    }
  }
  return (
    <div className="card login">
      <h2>Admin sign in</h2>
      <form onSubmit={submit}>
        <label>Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </label>
        <label>Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary">Sign in</button>
      </form>
    </div>
  );
}

function BookingRow({ b, onStatus }) {
  return (
    <tr>
      <td>{b.time}</td>
      <td>{b.customer_name}<br /><small dir="ltr">{b.customer_phone}</small></td>
      <td>{b.service_name}</td>
      <td>{b.staff_name}</td>
      <td><span className={`badge ${b.status}`}>{STATUS_EN[b.status]}</span></td>
      <td className="actions">
        {b.status === 'pending' && <button onClick={() => onStatus(b.id, 'confirmed')}>Confirm</button>}
        {['pending', 'confirmed'].includes(b.status) && (
          <>
            <button onClick={() => onStatus(b.id, 'completed')}>Completed</button>
            <button onClick={() => onStatus(b.id, 'no_show')}>No-show</button>
            <button className="danger" onClick={() => onStatus(b.id, 'cancelled')}>Cancel</button>
          </>
        )}
      </td>
    </tr>
  );
}

function Dashboard({ token, onError }) {
  const [data, setData] = useState(null);
  const load = () => api.summary(token).then(setData).catch((e) => onError(e.message));
  useEffect(() => { load(); }, []);
  if (!data) return <p className="muted">Loading…</p>;

  const total = Object.values(data.byStatus).reduce((a, b) => a + b, 0);
  const cancelled = data.byStatus.cancelled || 0;
  const revenue = data.last14.reduce((a, d) => a + (d.revenue || 0), 0);
  const max = Math.max(1, ...data.last14.map((d) => d.n));
  const stats = [
    ['Appointments today', data.today.length, ''],
    ['Upcoming bookings', data.upcoming, ''],
    ['Revenue, last 14 days', Math.round(revenue).toLocaleString('en-US'), 'EGP'],
    ['Cancellation rate', total ? `${Math.round((cancelled / total) * 100)}%` : '0%', `of ${total} bookings`],
  ];
  const statusOrder = ['pending', 'confirmed', 'completed', 'no_show', 'cancelled'];

  return (
    <>
      <div className="stat-grid">
        {stats.map(([label, value, unit]) => (
          <div className="stat" key={label}>
            <span className="stat-label">{label}</span>
            <strong className="stat-value">{value}</strong>
            <span className="stat-unit">{unit}</span>
          </div>
        ))}
      </div>

      <div className="dash-row">
        <div className="box">
          <h3>Bookings, last 14 days</h3>
          {data.last14.length === 0 ? <p className="muted">No bookings yet</p> : (
            <div className="chart">
              {data.last14.map((d) => (
                <div key={d.date} className="col" title={`${d.date}: ${d.n} bookings, ${Math.round(d.revenue || 0)} EGP`}>
                  <span className="col-n">{d.n}</span>
                  <div className="col-bar" style={{ height: `${Math.max(6, (d.n / max) * 100)}%` }} />
                  <span className="col-d">{d.date.slice(8)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="box">
          <h3>By status</h3>
          <ul className="status-list">
            {statusOrder.map((k) => (
              <li key={k}>
                <span className={`badge ${k}`}>{STATUS_EN[k]}</span>
                <strong>{data.byStatus[k] || 0}</strong>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="box">
        <h3>Today's appointments</h3>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Time</th><th>Customer</th><th>Service</th><th>Specialist</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {data.today.map((b) => (
                <BookingRow key={b.id} b={b} onStatus={async (id, status) => { await api.setStatus(token, id, status); load(); }} />
              ))}
              {data.today.length === 0 && <tr><td colSpan={6} className="muted">No appointments today</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Bookings({ token, onError }) {
  const [date, setDate] = useState('');
  const [rows, setRows] = useState([]);
  const load = (d) => api.adminBookings(token, d).then(setRows).catch((e) => onError(e.message));
  useEffect(() => { load(''); }, []);
  return (
    <>
      <label>Filter by date
        <input type="date" value={date} onChange={(e) => { setDate(e.target.value); load(e.target.value); }} />
      </label>
      <table className="table">
        <thead><tr><th>Date</th><th>Time</th><th>Customer</th><th>Service</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td>{b.date}</td><td>{b.time}</td>
              <td>{b.customer_name}<br /><small dir="ltr">{b.customer_phone}</small></td>
              <td>{b.service_name}<br /><small>{b.staff_name}</small></td>
              <td><span className={`badge ${b.status}`}>{STATUS_EN[b.status]}</span></td>
              <td className="actions">
                {b.status === 'pending' && <button onClick={async () => { await api.setStatus(token, b.id, 'confirmed'); load(date); }}>Confirm</button>}
                {['pending', 'confirmed'].includes(b.status) && (
                  <button className="danger" onClick={async () => { await api.setStatus(token, b.id, 'cancelled'); load(date); }}>Cancel</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Services({ token, onError }) {
  const [rows, setRows] = useState([]);
  const blank = { name: '', duration_min: 30, price: 0, active: true };
  const [draft, setDraft] = useState(blank);
  const load = () => api.adminServices(token).then(setRows).catch((e) => onError(e.message));
  useEffect(() => { load(); }, []);

  async function save(s) {
    try { await api.saveService(token, s); setDraft(blank); load(); }
    catch (e) { onError('Please check the details'); }
  }

  return (
    <>
      <h3>Add a service</h3>
      <div className="inline-form">
        <input placeholder="Service name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input type="number" min="5" step="5" value={draft.duration_min} onChange={(e) => setDraft({ ...draft, duration_min: Number(e.target.value) })} />
        <input type="number" min="0" value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} />
        <button className="btn primary" onClick={() => save(draft)}>Add</button>
      </div>
      <table className="table">
        <thead><tr><th>Service</th><th>Duration (min)</th><th>Price</th><th>Visible</th><th></th></tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td><input value={s.name} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, name: e.target.value } : x))} /></td>
              <td><input type="number" value={s.duration_min} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, duration_min: Number(e.target.value) } : x))} /></td>
              <td><input type="number" value={s.price} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, price: Number(e.target.value) } : x))} /></td>
              <td><input type="checkbox" checked={!!s.active} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, active: e.target.checked } : x))} /></td>
              <td><button onClick={() => save(s)}>Save</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Staff({ token, onError }) {
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const load = () => api.adminStaff(token).then(setRows).catch((e) => onError(e.message));
  useEffect(() => { load(); }, []);

  async function toggleDay(s, weekday) {
    const has = s.hours.find((h) => h.weekday === weekday);
    let hours;
    if (has) hours = s.hours.filter((h) => h.weekday !== weekday);
    else hours = [...s.hours, { weekday, start: '10:00', end: '21:00' }];
    await api.saveHours(token, s.id, hours.map((h) => ({ weekday: h.weekday, start: h.start || toHHMM(h.start_min), end: h.end || toHHMM(h.end_min) })));
    load();
  }

  return (
    <>
      <h3>Add a team member</h3>
      <div className="inline-form">
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Role" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="btn primary" onClick={async () => { await api.saveStaff(token, { name, title }); setName(''); setTitle(''); load(); }}>Add</button>
      </div>
      {rows.map((s) => (
        <div key={s.id} className="staff-card">
          <div className="inline-form">
            <input value={s.name} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, name: e.target.value } : x))} />
            <input value={s.title} onChange={(e) => setRows(rows.map((x) => x.id === s.id ? { ...x, title: e.target.value } : x))} />
            <label className="check"><input type="checkbox" checked={!!s.active}
              onChange={async (e) => { await api.saveStaff(token, { ...s, active: e.target.checked }); load(); }} /> Visible</label>
            <button onClick={async () => { await api.saveStaff(token, s); load(); }}>Save</button>
          </div>
          <div className="days-row">
            {DAYS.map((d, w) => {
              const on = s.hours.some((h) => h.weekday === w);
              return <button key={w} className={`day ${on ? 'on' : ''}`} onClick={() => toggleDay(s, w)}>{d}</button>;
            })}
          </div>
        </div>
      ))}
    </>
  );
}

function toHHMM(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function Days({ token, onError }) {
  const [rows, setRows] = useState([]);
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const load = () => api.blockedDays(token).then(setRows).catch((e) => onError(e.message));
  useEffect(() => { load(); }, []);
  return (
    <>
      <h3>Close a day (holiday / day off)</h3>
      <div className="inline-form">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="btn primary" onClick={async () => { await api.addBlockedDay(token, date, reason); setDate(''); setReason(''); load(); }}>Close day</button>
      </div>
      <ul className="list">
        {rows.map((r) => (
          <li key={r.date}>{r.date} {r.reason && `· ${r.reason}`}
            <button className="danger" onClick={async () => { await api.removeBlockedDay(token, r.date); load(); }}>Reopen</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Settings({ token, onError }) {
  const [s, setS] = useState(null);
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [msg, setMsg] = useState('');
  useEffect(() => { api.settings(token).then(setS).catch((e) => onError(e.message)); }, []);
  if (!s) return <p>Loading…</p>;
  return (
    <>
      <h3>Business details</h3>
      <label>Business name
        <input value={s.business_name} onChange={(e) => setS({ ...s, business_name: e.target.value })} />
      </label>
      <label>Phone
        <input dir="ltr" value={s.business_phone} onChange={(e) => setS({ ...s, business_phone: e.target.value })} />
      </label>
      <label>WhatsApp (with country code, e.g. 2010xxxxxxxx)
        <input dir="ltr" value={s.whatsapp} onChange={(e) => setS({ ...s, whatsapp: e.target.value })} />
      </label>
      <label>Time between appointments (minutes)
        <input type="number" min="10" step="5" value={s.slot_step_min} onChange={(e) => setS({ ...s, slot_step_min: e.target.value })} />
      </label>
      <label>How many days ahead can customers book
        <input type="number" min="1" max="60" value={s.booking_window_days} onChange={(e) => setS({ ...s, booking_window_days: e.target.value })} />
      </label>
      <button className="btn primary" onClick={async () => { await api.saveSettings(token, s); setMsg('Settings saved'); }}>Save</button>

      <h3>Change password</h3>
      <label>Current password
        <input type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
      </label>
      <label>New password (at least 8 characters)
        <input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
      </label>
      <button className="btn" onClick={async () => {
        try { await api.changePassword(token, pw.current_password, pw.new_password); setMsg('Password changed'); setPw({ current_password: '', new_password: '' }); }
        catch (e) { onError(e.code === 'weak_password' ? 'That password is too short' : 'The current password is wrong'); }
      }}>Change</button>
      {msg && <p className="ok">{msg}</p>}
    </>
  );
}
