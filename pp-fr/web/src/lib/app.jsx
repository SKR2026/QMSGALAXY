import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { can as canRbac, isCorporate } from '@shared/rbac.js';
import { backend } from './backend.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const [authUser, setAuthUser] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState('');
  const [masters, setMasters] = useState({ plants: [], departments: [], employees: [], customers: [], products: [] });
  const [selected, setSelectedRaw] = useState(() => { try { return localStorage.getItem('frm.plant') || 'ALL'; } catch { return 'ALL'; } });
  const [toasts, setToasts] = useState([]);

  useEffect(() => backend.onAuth((u) => { setAuthUser(u); if (!u) { setProfile(null); setProfileError(''); } }), []);
  const loadMasters = useCallback(async (p) => {
    const corp = isCorporate(p); const ids = corp ? null : p.plantIds;
    const [plants, departments, employees, customers, products] = await Promise.all([
      backend.list('plants'), backend.list('departments', { plantIds: ids }), backend.list('employees', { plantIds: ids }), backend.list('customers', { plantIds: ids }), backend.list('products', { plantIds: ids }),
    ]);
    const visible = corp ? plants : plants.filter((x) => p.plantIds.includes(x.id));
    setMasters({ plants: visible.sort((a, b) => a.name.localeCompare(b.name)), departments, employees, customers, products });
  }, []);
  useEffect(() => {
    if (!authUser) return;
    (async () => {
      try {
        const p = await backend.get('users', authUser.uid);
        if (!p || p.active === false) { setProfileError('Your account is not enabled for the FRM system. Please contact the Super Admin.'); return; }
        const prof = { uid: authUser.uid, ...p }; setProfile(prof); await loadMasters(prof);
      } catch (e) { setProfileError(e.message); }
    })();
  }, [authUser, loadMasters]);

  const toast = useCallback((msg, type = 'ok') => { const id = Math.random(); setToasts((t) => [...t, { id, msg, type }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'err' ? 7000 : 3500); }, []);
  const setSelected = (v) => { setSelectedRaw(v); try { localStorage.setItem('frm.plant', v); } catch { /* ignore */ } };

  const value = useMemo(() => {
    const plantsById = Object.fromEntries(masters.plants.map((x) => [x.id, x]));
    const depById = Object.fromEntries(masters.departments.map((x) => [x.id, x]));
    const corp = isCorporate(profile);
    const visibleIds = masters.plants.map((x) => x.id);
    const sel = selected !== 'ALL' && visibleIds.includes(selected) ? selected : 'ALL';
    const scope = sel !== 'ALL' ? [sel] : corp ? null : profile?.plantIds || []; // null = unrestricted query
    const scopeIds = sel !== 'ALL' ? [sel] : visibleIds;
    return {
      authUser, profile, profileError, masters, plantsById, depById, corp, selected: sel, setSelected, scope, scopeIds, visibleIds, toast,
      plantName: (id) => plantsById[id]?.name || id || '', plantCode: (id) => plantsById[id]?.code || '', deptName: (id) => depById[id]?.name || '', deptCode: (id) => depById[id]?.code || '',
      can: (perm, plantId) => canRbac(profile, perm, plantId), reloadMasters: () => profile && loadMasters(profile),
      defaultPlant: sel !== 'ALL' ? sel : visibleIds[0],
    };
  }, [authUser, profile, profileError, masters, selected, toast, loadMasters]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.msg}</div>)}</div>
    </Ctx.Provider>
  );
}

// Loads data with loading / error states and a reload() handle.
export function useLoad(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true; setState((s) => ({ ...s, loading: true, error: '' }));
    Promise.resolve().then(fn).then((data) => live && setState({ loading: false, data, error: '' })).catch((e) => live && setState({ loading: false, data: null, error: e.message || 'Failed to load' }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
export function useAct() {
  const { toast } = useApp(); const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast(e.message || 'Failed', 'err'); return undefined; } finally { setBusy(false); } };
  return { act, busy };
}
