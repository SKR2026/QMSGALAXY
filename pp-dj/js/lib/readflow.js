// Read material online → "take the exam now?" → exam → certificate (shared by My Training and the Library page)
import { save } from '../data.js';
import { esc, openModal, toast } from '../ui.js';
import { OPEN } from '../calc.js';
import { viewMaterial } from './viewer.js';
import { examFlow } from '../public.js';

/** the online exam that belongs to an assignment (linked exam first, else the module's MCQ exam) */
export const examOf = (a, assessments) => assessments.find(x => x.id === a.examId && x.active !== false && x.questions?.length) ||
  assessments.find(x => x.moduleId && x.moduleId === a.moduleId && x.active !== false && x.method === 'MCQ (online)' && x.questions?.length) || null;

export function takeExam(as, code, onDone) {
  const m = openModal(as.title, '<div id="exroot" class="p-1"></div>', { size: 'lg' });
  examFlow(m.el.querySelector('#exroot'), { examId: as.id, code, onFinish: () => { m.close(); onDone?.(); } });
  return m;
}

/** open assignment of this employee for the material (if any) */
export const assignmentFor = (mat, assignments) => assignments.find(a => OPEN.includes(a.status) && (a.materialId === mat.id || (mat.moduleId && a.moduleId === mat.moduleId)));

/** ctx: { assessments, code, onDone } – with an assignment: read → mark read → ask for the exam; without: plain read-only view */
export function openMaterial(mat, a, { assessments = [], code = '', onDone } = {}) {
  if (!a) return viewMaterial(mat);
  return viewMaterial(mat, {
    onRead: async () => {
      try { await save('trainingAssignments', a.id, { ackAt: new Date().toISOString() }, { label: a.moduleName }); a.ackAt = new Date().toISOString(); } catch (e) { return toast(e.message, 'error'); }
      const ex = examOf(a, assessments);
      if (!ex) { toast('Marked as read'); return onDone?.(); }
      const q = openModal('Take the exam now?', `<p class="mb-1">You have finished reading <b>${esc(mat.title)}</b>.</p><p class="mb-0">Do you want to take the exam now? <span class="text-muted small">If you pass, your certificate is available to download immediately.</span></p>`,
        { size: 'md', footer: '<button class="btn btn-light" data-later>Later</button><button class="btn btn-success" data-yes><i class="bi bi-play-fill"></i> Yes, take the exam</button>' });
      q.el.querySelector('[data-later]').onclick = () => { q.close(); onDone?.(); };
      q.el.querySelector('[data-yes]').onclick = () => { q.close(); q.el.addEventListener('hidden.bs.modal', () => takeExam(ex, code, onDone), { once: true }); };
    }
  });
}
