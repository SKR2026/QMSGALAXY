// Browser-side expiry behaviour. Convenience only: real enforcement belongs on the app's server.
import { lockScreen } from './lock.js';

export function createEnforcer(logo = () => '') {
  let undo = [];
  let observer = null;
  let current = 'warning';
  let args = null;

  const clear = () => { observer?.disconnect(); observer = null; undo.reverse().forEach((f) => f()); undo = []; };
  const setInert = (el) => {
    if (el.hasAttribute('inert')) return;
    el.setAttribute('inert', '');
    const prev = el.style.opacity;
    el.style.opacity = '0.45';
    undo.push(() => { el.removeAttribute('inert'); el.style.opacity = prev; });
  };

  function run() {
    const { policy, status, selectors } = args;
    const targets = () => {
      try { return [...document.querySelectorAll(selectors || 'main')]; } catch { return []; }
    };
    if (policy === 'full_lock') {
      if (!document.getElementById('clms-lock')) {
        const lock = lockScreen(status, logo());
        document.body.appendChild(lock);
        undo.push(() => lock.remove());
      }
      [...document.body.children].filter((el) => el.id !== 'clms-lock').forEach(setInert);
    } else if (policy === 'restricted') {
      targets().forEach(setInert);
    } else if (policy === 'read_only') {
      for (const root of targets()) {
        for (const el of root.querySelectorAll('input:not([type=search]),textarea,select,button,[contenteditable=true]')) {
          if (el.matches('[data-clms-allow]') || el.disabled || el.getAttribute('contenteditable') === 'false') continue;
          if (el.isContentEditable) {
            el.setAttribute('contenteditable', 'false');
            undo.push(() => el.setAttribute('contenteditable', 'true'));
          } else {
            el.disabled = true;
            undo.push(() => { el.disabled = false; });
          }
        }
      }
    }
  }

  const block = (e) => { if (current === 'read_only') { e.preventDefault(); e.stopImmediatePropagation(); } };
  document.addEventListener('submit', block, true);

  return {
    apply(policy, status, selectors) {
      const next = { policy, status, selectors };
      if (JSON.stringify(next) === JSON.stringify(args)) return;
      clear();
      args = next;
      current = policy;
      document.documentElement.dataset.clmsMode = policy;
      if (policy === 'warning') return;
      run();
      observer = new MutationObserver(run);
      observer.observe(document.body, { childList: true, subtree: true });
    },
  };
}
