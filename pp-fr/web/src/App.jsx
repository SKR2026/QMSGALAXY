import { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { backend } from './lib/backend.js';
import { useApp, useLoad } from './lib/app.jsx';
import { ROLES } from '@shared/constants.js';
import Dashboard from './pages/Dashboard.jsx';
import Board from './pages/Board.jsx';
import NewConcern from './pages/NewConcern.jsx';
import ConcernDetail from './pages/ConcernDetail.jsx';
import Meetings from './pages/Meetings.jsx';
import Attendance from './pages/Attendance.jsx';
import MyActions from './pages/MyActions.jsx';
import { DeptPerformance, PlantComparison } from './pages/Performance.jsx';
import Reports from './pages/Reports.jsx';
import Notifications from './pages/Notifications.jsx';
import Settings from './pages/Settings.jsx';
import Users from './pages/Users.jsx';

function Login() {
  const { toast } = useApp(); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { await backend.signIn(email.trim(), pw); } catch (err) { toast(/invalid|wrong|user-not-found/i.test(err.code + err.message) ? 'Invalid e-mail or password' : err.message, 'err'); } finally { setBusy(false); } };
  const reset = async () => { if (!email) return toast('Enter your e-mail first', 'err'); try { await backend.resetPassword(email.trim()); toast('Password reset e-mail sent (if the account exists)'); } catch (err) { toast(err.message, 'err'); } };
  return (<div className="login"><form onSubmit={submit}><h1>Fast Response Meeting</h1><div className="muted">Polyplastics · Sign in</div>
    <label className="field"><span>E-mail</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
    <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
    <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button><button type="button" className="btn ghost" onClick={reset}>Forgot password?</button></form></div>);
}

const NAV = [
  ['Plant View', [['/dashboard', '📊 Dashboard'], ['/board', '📋 Tracking Board (QFRTB)'], ['/concerns/new', '➕ Create New Concern', 'concern.create'], ['/meetings', '📅 Meetings & MOM'], ['/attendance', '✅ Attendance'], ['/my-actions', '🎯 My Pending Actions'], ['/departments', '🏭 Department Performance']]],
  ['Corporate View', [['/corporate', '🌐 Consolidated Dashboard', 'corp'], ['/plants', '⚖ Plant Comparison', 'corp']]],
  ['Reports', [['/reports', '📑 Reports & Analytics'], ['/notifications', '🔔 Notifications']]],
  ['Administration', [['/users', '👥 User Management', 'user.manage'], ['/settings', '⚙ Master Settings & Email', 'settings']]],
];

function Shell() {
  const app = useApp(); const { profile, masters, selected, setSelected, corp } = app; const [open, setOpen] = useState(false); const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const unread = useLoad(() => backend.list('notifications', { where: [['userId', '==', profile.uid], ['read', '==', false]], limit: 50 }), [profile.uid, loc.pathname]);
  const show = (flag) => !flag || (flag === 'corp' ? corp : flag === 'settings' ? app.can('settings.plant') : app.can(flag));
  return (<div className="shell">
    <aside className={`side ${open ? 'open' : ''}`}><div className="brand">POLYPLASTICS<small>Fast Response Meeting (FRM)</small></div>
      <nav>{NAV.map(([group, items]) => { const vis = items.filter(([, , f]) => show(f)); return vis.length ? (<div key={group}><h4>{group}</h4>{vis.map(([to, label]) => <NavLink key={to} to={to} end={to === '/concerns/new'}>{label}</NavLink>)}</div>) : null; })}</nav></aside>
    <div className="main"><header className="top no-print"><button className="btn menu-btn" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
      <label className="row"><span className="muted">Plant</span><select aria-label="Plant" value={selected} onChange={(e) => setSelected(e.target.value)} style={{ width: 190 }}>{(corp || masters.plants.length > 1) && <option value="ALL">{corp ? 'All plants (consolidated)' : 'All my plants'}</option>}{masters.plants.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active === false ? ' (inactive)' : ''}</option>)}</select></label>
      <div className="grow" /><NavLink to="/notifications" className="bell" aria-label="Notifications">🔔{unread.data?.length > 0 && <b>{unread.data.length}</b>}</NavLink>
      <div className="right"><div><b>{profile.name}</b></div><div className="muted" style={{ fontSize: 11 }}>{ROLES[profile.role]}</div></div><button className="btn sm" onClick={() => backend.signOut()}>Sign out</button></header>
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} /><Route path="/corporate" element={corp ? <Dashboard corporate /> : <Navigate to="/dashboard" />} />
        <Route path="/board" element={<Board />} /><Route path="/concerns/new" element={<NewConcern />} /><Route path="/concerns/:id" element={<ConcernDetail />} />
        <Route path="/meetings" element={<Meetings />} /><Route path="/attendance" element={<Attendance />} /><Route path="/my-actions" element={<MyActions />} />
        <Route path="/departments" element={<DeptPerformance />} /><Route path="/plants" element={corp ? <PlantComparison /> : <Navigate to="/dashboard" />} />
        <Route path="/reports" element={<Reports />} /><Route path="/notifications" element={<Notifications />} />
        <Route path="/users" element={<Users />} /><Route path="/settings" element={<Settings />} /><Route path="*" element={<Navigate to="/dashboard" />} />
      </Routes></div></div>);
}

export default function App() {
  const { authUser, profile, profileError } = useApp();
  if (authUser === undefined) return <div className="pad muted">Starting…</div>;
  if (!authUser) return <Login />;
  if (profileError) return <div className="login"><div className="card pad" style={{ maxWidth: 420 }}><h3>Access not available</h3><p>{profileError}</p><button className="btn" onClick={() => backend.signOut()}>Sign out</button></div></div>;
  if (!profile) return <div className="pad muted">Loading your profile…</div>;
  return <Shell />;
}
