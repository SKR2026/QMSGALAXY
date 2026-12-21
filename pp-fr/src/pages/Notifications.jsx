import { useNavigate } from 'react-router-dom';
import { Card, Loading, Page } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';

export default function Notifications() {
  const app = useApp(); const nav = useNavigate(); const { act } = useAct();
  const { loading, error, data, reload } = useLoad(() => backend.list('notifications', { where: [['userId', '==', app.profile.uid]], orderBy: ['createdAt', 'desc'], limit: 100 }), []);
  const markAll = async () => { await act(() => backend.call('markNotificationsRead', { ids: data.filter((n) => !n.read).map((n) => n.id) })); reload(); };
  const open = async (n) => { if (!n.read) await backend.call('markNotificationsRead', { ids: [n.id] }).catch(() => {}); if (n.link) nav(n.link); else reload(); };
  return (<Page title="Notifications" subtitle="In-app copies of your reminders and assignments" actions={data?.some((n) => !n.read) && <button className="btn" onClick={markAll}>Mark all read</button>}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {data && <Card>{!data.length ? <div className="empty">No notifications yet.</div> : data.map((n) => (<div key={n.id} className="row" style={{ padding: '8px 4px', borderBottom: '1px solid var(--line)', cursor: 'pointer', fontWeight: n.read ? 400 : 600 }} onClick={() => open(n)}><span className="tag">{n.type}</span><span className="grow">{n.title}<div className="muted" style={{ fontWeight: 400 }}>{n.body}</div></span><span className="muted nowrap">{new Date(n.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span></div>))}</Card>}</Page>);
}
