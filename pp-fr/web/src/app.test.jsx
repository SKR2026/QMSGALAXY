import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorld, mount } from './test/harness.jsx';
import { istToday } from './lib/format.js';

vi.mock('xlsx', async (orig) => ({ ...(await orig()), writeFile: vi.fn() }));
const year = istToday().slice(0, 4);
let w;
beforeEach(() => { w = createWorld(); });
afterEach(() => cleanup());
const seedConcern = async (as = 'qms', extra = {}) => w.call('createConcern', { plantId: 'ynr', dateOpened: istToday(), issueDescription: 'Short moulding on rear door', deptId: 'ynr_mld', ownerUserId: 'dh', source: 'CC', priority: 'Normal', ...extra }, as);
const ready = (text) => screen.findByText(text, {}, { timeout: 8000 });

describe('role based navigation', () => {
  it('QMS in-charge sees plant tools but not corporate or plant admin', async () => {
    w.as('qms'); mount('/dashboard');
    await ready('Dashboard'); expect(await screen.findByText(/Create New Concern/)).toBeTruthy();
    expect(screen.queryByText(/Consolidated Dashboard/)).toBeNull(); expect(screen.getByText(/User Management/)).toBeTruthy();
    expect(screen.getByLabelText('Plant').textContent).toContain('Yamuna Nagar'); expect(screen.getByLabelText('Plant').textContent).not.toContain('Bawal');
  });
  it('participant has no create / users / settings entries; users page refuses', async () => {
    w.as('part'); mount('/users');
    expect(await ready('You are not permitted to manage users.')).toBeTruthy();
    expect(screen.queryByText(/Create New Concern/)).toBeNull(); expect(screen.queryByText(/Master Settings/)).toBeNull();
  });
  it('corporate user sees consolidated view + all plants', async () => {
    w.as('corp'); mount('/corporate'); await ready('Corporate Dashboard');
    expect(screen.getByLabelText('Plant').textContent).toContain('Bawal'); expect(screen.getByText(/Plant Comparison/)).toBeTruthy();
  });
});

describe('concern lifecycle through the UI', () => {
  it('creates a concern, shows it on the board and in the detail with 10 stages', async () => {
    w.as('qms'); mount('/concerns/new'); await ready('Create New Concern');
    await screen.findByText(/Maruti/);
    fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'ynr_mld' } });
    fireEvent.change(screen.getByLabelText('Action owner'), { target: { value: 'dh' } });
    fireEvent.change(document.querySelector('textarea'), { target: { value: 'Black spot on bumper' } });
    fireEvent.click(screen.getByText('Create concern'));
    expect(await ready(`FRM-YNR-${year}-0001`)).toBeTruthy();
    expect(await screen.findByText('Containment – Breakpoint / Quality Alert')).toBeTruthy();
    expect(screen.getAllByText('Update').length).toBe(10); expect(screen.getByText('Black spot on bumper')).toBeTruthy();
    expect(w.db.dump('corrective_actions').length).toBe(10);
  });
  it('board lists concerns with filters and export', async () => {
    await seedConcern(); await seedConcern('qms', { issueDescription: 'Scratch on panel', priority: 'Critical' });
    w.as('qms'); mount('/board'); await ready(`FRM-YNR-${year}-0001`);
    expect(screen.getByText('Scratch on panel')).toBeTruthy(); expect(screen.getByText(/CRITICAL/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/FRM no/), { target: { value: 'scratch' } });
    await waitFor(() => expect(screen.queryByText('Short moulding on rear door')).toBeNull());
    fireEvent.click(screen.getByText('⬇ Excel')); const xlsx = await import('xlsx'); expect(xlsx.writeFile).toHaveBeenCalled();
  });
  it('owner (dept head) updates own stage; target change is not offered; detail shows RYG', async () => {
    const { id } = await seedConcern(); w.as('dh'); mount(`/concerns/${id}`);
    await ready(`FRM-YNR-${year}-0001`);
    fireEvent.click(screen.getAllByText('Update')[0]);
    const dlg = await screen.findByRole('dialog'); const date = within(dlg).getAllByDisplayValue('').find((i) => i.type === 'date' && !i.disabled);
    fireEvent.change(date, { target: { value: istToday() } }); fireEvent.change(within(dlg).getAllByRole('textbox').at(-1), { target: { value: 'Breakpoint set' } });
    expect(within(dlg).queryByText('Verification')).toBeNull();
    fireEvent.click(within(dlg).getByText('Save')); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(w.db.col('corrective_actions').get(`${id}_containment`).done).toBe(true));
    expect(w.db.col('corrective_actions').get(`${id}_containment`).remarks).toBe('Breakpoint set');
  });
  it('QMS can close only after all stages are complete; closing creates effectiveness checks', async () => {
    const { id } = await seedConcern(); w.as('qms'); mount(`/concerns/${id}`); await ready(`FRM-YNR-${year}-0001`);
    fireEvent.click(screen.getByText('Close concern')); const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText(/10 stage\(s\) not completed/)).toBeTruthy(); expect(within(dlg).getAllByText('Close concern').at(-1).disabled).toBe(true);
    for (const k of ['containment', 'rootCause', 'correctiveAction', 'errorProof', 'lpa', 'validated', 'pfmea', 'standardWork', 'lessons', 'actionPlan']) await w.call('updateStage', { concernId: id, stageKey: k, patch: { actualDate: istToday() } }, 'qms');
    cleanup(); mount(`/concerns/${id}`); await ready(`FRM-YNR-${year}-0001`);
    fireEvent.click(screen.getByText('Close concern')); const d2 = await screen.findByRole('dialog'); fireEvent.click(within(d2).getAllByText('Close concern').at(-1));
    await waitFor(() => expect(w.db.col('frm_concerns').get(id).status).toBe('closed')); expect(w.db.dump('effectiveness_checks').length).toBe(3);
    expect(await screen.findByText('Effectiveness checks')).toBeTruthy();
  });
});

describe('work screens', () => {
  it('My Pending Actions lists the owner’s actions and completes one', async () => {
    await seedConcern('qms', { dateOpened: '2020-01-01' });
    w.as('dh'); mount('/my-actions'); await ready('Overdue (10)');
    fireEvent.click(screen.getAllByText('Mark complete')[0]); const dlg = await screen.findByRole('dialog'); fireEvent.click(within(dlg).getByText('Complete'));
    await waitFor(() => expect(screen.getByText('Overdue (9)')).toBeTruthy());
  });
  it('dashboard computes KPIs from Firestore data', async () => {
    await seedConcern(); await seedConcern('qms', { dateOpened: '2020-01-01' });
    w.as('qms'); mount('/dashboard'); await ready('Dashboard'); await screen.findByTestId('kpis');
    await waitFor(() => expect(within(screen.getByTestId('kpis')).getByText('Total concerns').previousSibling.textContent).toBe('1')); // 2020 concern is outside the current year
  });
  it('attendance: mark all present then save, then monthly register shows it', async () => {
    w.as('qms'); mount('/attendance'); await ready('Record attendance');
    fireEvent.click(await screen.findByText('Mark all unmarked Present')); fireEvent.click(screen.getByText('Save attendance'));
    await waitFor(() => expect(w.db.dump('meeting_attendance').length).toBe(2));
    fireEvent.click(screen.getByText('Monthly register')); expect(await screen.findByText(/Attendance register/)).toBeTruthy();
    await waitFor(() => expect(document.querySelectorAll('td.P').length).toBe(2));
  });
  it('meetings: schedule a meeting from the calendar page', async () => {
    w.as('qms'); mount('/meetings'); await ready('Fast Response Meetings & MOM'); fireEvent.click(await screen.findByText('+ Schedule meeting'));
    const dlg = await screen.findByRole('dialog'); fireEvent.change(within(dlg).getAllByRole('textbox')[0], { target: { value: 'Conference hall' } }); fireEvent.click(within(dlg).getByText('Save'));
    await waitFor(() => expect(w.db.dump('meetings').length).toBe(1)); expect(w.db.dump('meetings')[0].plantId).toBe('ynr'); expect(w.db.dump('meetings')[0].venue).toBe('Conference hall');
  });
  it('users page: admin adds a user', async () => {
    w.as('sa'); mount('/users'); await ready('User Management'); fireEvent.click(await screen.findByText('+ Add user'));
    const dlg = await screen.findByRole('dialog'); const [name, email] = within(dlg).getAllByRole('textbox'); fireEvent.change(name, { target: { value: 'New Person' } }); fireEvent.change(email, { target: { value: 'new@poly.test' } });
    fireEvent.click(within(dlg).getByLabelText('Yamuna Nagar')); fireEvent.click(within(dlg).getByText('Save'));
    await waitFor(() => expect(w.db.dump('users').some((x) => x.email === 'new@poly.test')).toBe(true));
  });
  it('settings: timelines + email configuration save, reminders can be run', async () => {
    await seedConcern('qms', { dateOpened: '2020-01-01' }); w.mailer.configured = true;
    w.as('sa'); mount('/settings'); await ready('Master Settings'); fireEvent.click(screen.getByText('Timelines & RYG'));
    fireEvent.change((await screen.findAllByDisplayValue('7', { selector: 'input' }))[0], { target: { value: '9' } }); fireEvent.click(screen.getByText('Save timelines'));
    await waitFor(() => expect(w.db.col('application_settings').get('global').stageDays).toBeTruthy());
    fireEvent.click(screen.getByText('Email Configuration')); fireEvent.click(await screen.findByText('Run reminders now'));
    await waitFor(() => expect(w.mailer.sent.length).toBeGreaterThan(0)); expect(await screen.findByText(/Planned/)).toBeTruthy();
    fireEvent.click(screen.getByText('Email Log')); expect(await screen.findByText(/Email delivery log/)).toBeTruthy();
  });
});

describe('every screen renders for every role without crashing', () => {
  const paths = ['/dashboard', '/corporate', '/board', '/concerns/new', '/meetings', '/attendance', '/my-actions', '/departments', '/plants', '/reports', '/notifications', '/users', '/settings'];
  for (const role of ['sa', 'corp', 'top', 'qms', 'head', 'dh', 'part']) {
    it(`role ${role}`, async () => {
      await seedConcern('qms'); w.as(role);
      for (const p of paths) { cleanup(); const { container } = mount(p); await waitFor(() => expect(container.querySelector('.main')).toBeTruthy(), { timeout: 8000 }); await new Promise((r) => setTimeout(r, 60)); expect(container.textContent).not.toMatch(/Cannot read|undefined is not|TypeError/); }
    }, 60000);
  }
});
