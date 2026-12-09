import test from 'node:test';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { mount } from './performance-review-harness.mjs';
import { workspace, review, documentFor, deferred, failure, ids } from './performance-review-fixtures.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { QUESTIONS } from '../src/lib/performance-review-questions.mjs';

const refresh = h => { const button = h.all.find(node => node.type === 'button' && node.props.children === 'Reload'); return button ? button.props.onClick() : h.auth('TOKEN_REFRESHED', ids.actor); };
const newCycle = h => h.change('start-cycle', '2027');

test('review loading and empty states remain visible for the read-only Super Admin', async () => {
  const pending = deferred();
  const data = workspace('admin', 'MAM', { reviews: [] });
  data.viewerContext.role = 'system_admin';
  const h = mount(data, { loadPerformanceReviews: () => pending.promise });
  assert.ok(h.text.includes('Loading performance reviews…'));
  assert.equal(h.tree.props['aria-busy'], true);
  assert.ok(!h.text.includes('No performance reviews yet.'));
  pending.resolve({ ok: true, data }); await h.settle();
  assert.equal(h.tree.props['aria-busy'], false);
  assert.ok(h.text.includes('No performance reviews yet.'));
  assert.ok(!h.text.includes('Loading performance reviews…'));
  assert.equal(h.all.filter(n => n.type === 'form').length, 0);
  assert.ok(!h.text.includes('New yearly review'));
  h.ports.loadPerformanceReviews = async () => failure('unavailable');
  await refresh(h); await h.settle();
  assert.ok(h.text.includes('Synthetic unavailable.'));
  assert.ok(!h.text.includes('No performance reviews yet.'));
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('admin', 'MAM', { viewerContext: data.viewerContext }) });
  await refresh(h); await h.settle();
  assert.ok(h.text.includes('Manager assessment'));
  assert.ok(!h.text.includes('Synthetic unavailable.'));
  for (const node of h.all.filter(n => ['input', 'select', 'textarea'].includes(n.type) && n.props.type !== 'search' && n.props.name !== 'start-cycle')) assert.equal(node.props.disabled, true);
  h.unmount();
});

test('retired review loads cannot leave a loading state or replace a signed-out session', async () => {
  const pending = deferred();
  const h = mount(workspace(), { loadPerformanceReviews: () => pending.promise });
  assert.equal(h.tree.props['aria-busy'], true);
  h.auth('SIGNED_OUT');
  assert.equal(h.tree.props['aria-busy'], false);
  assert.ok(h.text.includes('Your session has ended.'));
  pending.resolve({ ok: true, data: workspace() }); await h.settle();
  assert.equal(h.tree.props['aria-busy'], false);
  assert.ok(h.text.includes('Your session has ended.'));
  assert.ok(!h.text.includes('No performance reviews yet.'));
  h.unmount();
});

test('native self workspace loads actor-owned records and both company prompts without reading manager fields', async () => {
  for (const company of ['MAM', 'Equipsy']) {
    const data = workspace('employee', company);
    Object.defineProperty(data.reviews[0], 'managerNote', { get() { throw new Error('Employee must never read managerNote'); } });
    const h = mount(data); await h.settle();
    assert.equal(h.calls[0].name, 'loadPerformanceReviews');
    assert.ok(h.text.includes('Performance reviews'));
    for (let i = 0; i < 12; i++) {
      assert.ok(h.text.includes(QUESTIONS[company][i]), 'Frozen prompt '+i);
      assert.equal(h.field('self-'+i).props.value, data.reviews[0].selfAnswers[i]);
    }
    assert.ok(!h.text.includes('Manager assessment'));
    assert.ok(!JSON.stringify(h.hooks).includes('managerNote'));
    h.unmount();
  }
});

test('self save and submit use exact revisioned commands, validate required answers and lock after submission', async () => {
  const pending = deferred();
  const h = mount(workspace(), { mutatePerformanceReview: () => pending.promise }); await h.settle();
  h.change('self-0', 'Unsaved synthetic draft');
  const save = h.button('Save self draft').props.onClick;
  const first = save(); save();
  h.render();
  assert.equal(h.button('Save self draft').props.disabled, true);
  const writes = h.calls.filter(c => c.name === 'mutatePerformanceReview');
  assert.equal(writes.length, 1);
  const sent = writes[0].args[0];
  assert.match(sent.operationId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(sent, { operationId: sent.operationId, reviewId: review().id, expectedRevision: 'self:0', command: 'save_self', input: { answers: ['Unsaved synthetic draft', ...review().selfAnswers.slice(1)] } });
  pending.resolve({ ok: true, committed: true, operationId: sent.operationId, review: review('employee', 'MAM', { selfRevision: 'self:1', selfAnswers: sent.input.answers }) });
  await first; await h.settle();
  assert.ok(h.text.includes('Saved.'));
  h.change('self-3', '   '); h.submit('Self assessment'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
  assert.ok(h.text.includes('Complete the required answers.'));
  h.change('self-3', 'Required achievement');
  h.ports.mutatePerformanceReview = async input => ({ ok: true, committed: true, operationId: input.operationId, review: review('employee', 'MAM', { selfRevision: 'self:2', selfSubmittedAt: '2026-10-01T01:00:00Z', selfStatus: 'manager_review', capabilities: { saveSelf: false, submitSelf: false, downloadDocument: true }, selfAnswers: input.input.answers }) });
  h.submit('Self assessment'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].command, 'submit_self');
  assert.equal(h.calls.at(-1).args[0].expectedRevision, 'self:1');
  assert.equal(h.field('self-0').props.disabled, true);
  h.submit('Self assessment'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 2);
  h.unmount();
});

test('assigned manager assesses with original ratings while HR is read-only and manager own review stays self-only', async () => {
  for (const audience of ['manager', 'admin']) {
    const data = workspace(audience, 'Equipsy');
    let row = review('manager', 'Equipsy');
    const h = mount(data, { mutatePerformanceReview: async input => {
      row = { ...row, managerRevision: `manager:0:${Number(row.managerRevision.split(':').at(-1)) + 1}`, managerCompletedAt: input.command === 'complete_manager' ? '2026-10-01T02:00:00Z' : row.managerCompletedAt, managerAnswers: input.input.answers, ratings: input.input.ratings, summary: input.input.summary, overallRating: input.input.overallRating, managerNote: input.input.managerNote };
      return { ok: true, committed: true, operationId: input.operationId, review: row };
    } });
    await h.settle();
    assert.ok(h.text.includes('Manager assessment'));
    assert.equal(h.field('managerNote').props.value, 'PRIVATE-SYNTHETIC-MANAGER-NOTE');
    assert.deepEqual(h.all.filter(n => n.type === 'input' && n.props.name === 'rating-0').map(n => n.props.value), ['1 Needs improvement', '2 Meets expectations', '3 Exceeds expectations', 'N Not enough evidence']);
    if (audience === 'admin') {
      for (const n of h.all.filter(n => ['input', 'select', 'textarea'].includes(n.type) && n.props.type !== 'search' && n.props.name !== 'start-cycle')) assert.equal(n.props.disabled, true);
      assert.ok(!h.all.some(n => n.type === 'form' && n.props['aria-label'] === 'Self assessment'));
      h.submit('Manager assessment'); await h.settle();
      assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 0);
      assert.ok(!h.all.some(n => n.type === 'button' && /Save|Complete|Submit/.test(n.props.children)));
    } else {
      h.change('manager-0', 'Revised manager evidence');
      h.click('Save draft and invite meeting'); await h.settle();
      const sent = h.calls.at(-1).args[0];
      assert.equal(sent.command, 'complete_manager'); assert.equal(sent.expectedRevision, 'manager:0:0');
      assert.deepEqual(Object.keys(sent.input).sort(), ['answers','goals','managerNote','overallRating','ratings','summary']);
      assert.equal(sent.input.answers[0], 'Revised manager evidence');
      h.change('managerNote', ''); h.submit('Manager assessment'); await h.settle();
      assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 2);
      assert.equal(h.calls.at(-1).args[0].input.managerNote, '');
      h.change('managerNote', 'Required private note'); h.submit('Manager assessment'); await h.settle();
      assert.equal(h.calls.at(-1).args[0].command, 'save_manager');
      assert.equal(h.calls.at(-1).args[0].expectedRevision, 'manager:0:2');
    }
    h.unmount();
  }
  const own = workspace('employee', 'MAM'); own.viewerContext.role = 'manager';
  const h = mount(own); await h.settle();
  assert.ok(!h.text.includes('Manager assessment')); assert.ok(!JSON.stringify(h.hooks).includes('managerNote'));
  h.unmount();
});

test('meeting edits persist on leaving the form and HR submission waits for the actual end and held confirmation', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-01T00:00:00Z') });
  let authoritative = review('manager', 'MAM', { managerCompletedAt: '2026-10-01T00:00:00Z' });
  const h = mount(workspace('manager', 'MAM', { reviews: [authoritative] }), { mutatePerformanceReview: async input => {
    authoritative = { ...authoritative, managerRevision: `manager:0:${Number(authoritative.managerRevision.split(':').at(-1)) + 1}`, meeting: { ...input.input }, ...(input.command === 'submit_review' ? { finalisedAt: '2026-10-01T00:01:00Z' } : {}) };
    return { ok: true, committed: true, operationId: input.operationId, review: authoritative };
  } }); await h.settle();
  h.change('meeting-date', '2026-10-01'); h.change('meeting-time', '10:30'); h.change('meeting-duration', '45'); h.change('meeting-location', 'Synthetic room'); h.change('meeting-notes', 'Synthetic notes');
  h.blur('Review meeting', true); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1, 'Leaving an individual meeting field saves the draft');
  h.blur(); await h.settle();
  const sent = h.calls.at(-1).args[0];
  assert.equal(sent.command, 'save_meeting'); assert.equal(sent.input.held, undefined);
  assert.equal(h.field('held').props.checked, false);
  h.change('held', true); assert.equal(h.button('Save and send final review').props.disabled, false);
  h.submit('Review meeting'); await h.settle();
  assert.match(h.text, /meeting must finish/);
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
  t.mock.timers.setTime(new Date('2026-10-01T01:15:00Z').getTime()); h.timers(); await h.settle();
  assert.equal(h.button('Save and send final review').props.disabled, false);
  h.submit('Review meeting'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].command, 'submit_review'); assert.equal(h.calls.at(-1).args[0].expectedRevision, 'manager:0:1');
  assert.equal(h.calls.at(-1).args[0].input.held, true); assert.equal(h.field('meeting-date').props.disabled, true);
  assert.ok(!h.all.some(n => n.type === 'button' && ['Save manager draft', 'Complete manager assessment', 'Save meeting', 'Finalise review'].includes(n.props.children)));
  h.unmount();
});

test('direct entry defaults follow Melbourne year and calendar boundaries without toolbar controls', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T13:30:00Z') });
  for (const [instant, year, dueDate] of [
    ['2026-12-31T13:30:00Z', '2027', '2027-01-08'],
    ['2026-10-03T14:30:00Z', '2026', '2026-10-11'],
    ['2028-02-22T13:30:00Z', '2028', '2028-03-01'],
  ]) {
    t.mock.timers.setTime(new Date(instant).getTime());
    const data = workspace('manager', 'MAM', { reviews: [], startablePeople: [review().employee] });
    const h = mount(data); await h.settle();
    assert.equal(h.field('start-cycle').type, 'select');
    assert.equal(h.field('start-cycle').props.value, year);
    assert.equal(h.field('start-dueDate').props.value, dueDate);
    assert.equal(h.button('Start review').props.disabled, false);
    assert.ok(!h.all.some(node => node.type === 'button' && ['Reload', 'New yearly review'].includes(node.props.children)));
    h.change('start-dueDate', '2029-01-01'); refresh(h); await h.settle();
    assert.equal(h.field('start-dueDate').props.value, '2029-01-01');
    assert.equal(h.calls.filter(call => call.name === 'startPerformanceReview').length, 0);
    h.unmount();
  }
});

test('creation shows eligible employees beside editable defaults and preserves edits when selecting a report', async () => {
  const first = review().employee, second = { ...first, id: ids.other, name: 'Synthetic Second' };
  const data = workspace('manager', 'MAM', { startablePeople: [first, second] });
  const pending = deferred();
  const h = mount(data, { startPerformanceReview: () => pending.promise }); await h.settle();
  newCycle(h); h.render();
  const label = person => `${person.name} — ${person.company}`;
  assert.equal(h.button(label(first)).props['aria-pressed'], true);
  assert.equal(h.all.filter(node => node.type === 'nav' && node.props['aria-label'] === 'Review list').length, 0);
  assert.equal(h.all.filter(node => node.type === 'nav' && node.props['aria-label'] === 'Review employees')[0].props.children.length, 2);
  h.change('start-cycle', '2027'); h.change('start-dueDate', '2027-11-30');
  h.click(label(second)); h.render();
  assert.equal(h.button(label(first)).props['aria-pressed'], false);
  assert.equal(h.button(label(second)).props['aria-pressed'], true);
  assert.equal(h.field('start-cycle').props.value, '2027');
  assert.equal(h.field('start-dueDate').props.value, '2027-11-30');
  const oldSelect = h.button(label(first)).props.onClick;
  h.submit('New yearly review'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].employeePersonId, second.id);
  assert.equal(h.button(label(first)).props.disabled, true);
  oldSelect(); h.render();
  assert.equal(h.button(label(second)).props['aria-pressed'], true);
  pending.resolve(failure('invalid')); await h.settle(); h.click(label(first)); h.render(); h.change('start-cycle', '2026'); h.render();
  assert.ok(h.text.includes('Manager assessment'));
  h.unmount();
});

test('yearly creation selects only startable people, validates date/cycle and submits once', async () => {
  const data = workspace('manager'); data.startablePeople = [data.reviews[0].employee];
  const pending = deferred(); const h = mount(data, { startPerformanceReview: () => pending.promise }); await h.settle();
  newCycle(h); h.render();
  const employeeLabel = `${data.startablePeople[0].name} — ${data.startablePeople[0].company}`;
  assert.equal(h.button(employeeLabel).props['aria-pressed'], true);
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: { ...data, startablePeople: [] } });
  refresh(h); await h.settle();
  assert.ok(!h.all.some(node => node.type === 'form' && node.props['aria-label'] === 'New yearly review'));
  assert.equal(h.calls.filter(c => c.name === 'startPerformanceReview').length, 0);
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data }); refresh(h); await h.settle();
  h.click(employeeLabel); h.render(); h.change('start-cycle', '26'); h.submit('New yearly review'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'startPerformanceReview').length, 0);
  h.change('start-cycle', '2027'); h.change('start-dueDate', '2026-02-30'); h.submit('New yearly review'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'startPerformanceReview').length, 0);
  h.change('start-dueDate', '2026-11-30'); const form = h.all.find(n => n.type === 'form' && n.props['aria-label'] === 'New yearly review');
  form.props.onSubmit({ preventDefault() {} }); form.props.onSubmit({ preventDefault() {} }); h.render();
  const writes = h.calls.filter(c => c.name === 'startPerformanceReview'); assert.equal(writes.length, 1);
  const sent = writes[0].args[0]; assert.deepEqual(sent, { operationId: sent.operationId, employeePersonId: data.startablePeople[0].id, cycle: '2027', dueDate: '2026-11-30' });
  pending.resolve({ ok: true, committed: true, operationId: sent.operationId, existing: true, review: { ...data.reviews[0], cycle: '2027' } }); await h.settle();
  assert.ok(h.text.includes('Review opened.'));
  assert.equal(h.all.filter(n => n.type === 'form' && n.props['aria-label'] === 'New yearly review').length, 0);
  h.unmount();
});

test('Word download calls the frozen adapter for both companies and all audiences with native Blob cleanup', async () => {
  for (const company of ['MAM', 'Equipsy']) for (const audience of ['employee', 'manager', 'admin']) {
    const data = workspace(audience, company), doc = documentFor(data.reviews[0]);
    const h = mount(data, { getPerformanceReviewDocument: async () => ({ ok: true, document: doc }) }); await h.settle();
    await h.click('Download Word'); await h.settle();
    assert.deepEqual(h.calls.at(-1), { name: 'getPerformanceReviewDocument', args: [data.reviews[0].id] });
    assert.deepEqual(h.built, [doc]); assert.equal(h.downloads.length, 1);
    const download = h.downloads[0]; assert.match(download.fileName, /\.docx$/);
    assert.equal(download.blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const xml = strFromU8(unzipSync(new Uint8Array(await download.blob.arrayBuffer()))['word/document.xml']);
    assert.ok(xml.includes(company === 'MAM' ? 'Your Safety First' : 'Purpose Built'));
    assert.ok(!xml.includes('PRIVATE-SYNTHETIC-MANAGER-NOTE'));
    if (audience === 'employee') assert.ok(!xml.includes('Synthetic feedback'));
    if (audience === 'employee') { h.timers(); assert.deepEqual(h.revoked, [download.href]); }
    else { h.unmount(); assert.deepEqual(h.revoked, [download.href]); }
    if (audience === 'employee') h.unmount();
  }
  const h = mount(workspace(), { getPerformanceReviewDocument: async () => failure('unavailable') }); await h.settle();
  await h.click('Download Word'); await h.settle(); assert.equal(h.built.length, 0); assert.equal(h.downloads.length, 0);
  h.unmount();
});

test('native refresh fences retired selection callbacks and does not overwrite dirty drafts or rebase their CAS revision', async () => {
  const pending = deferred(); let write;
  const h = mount(workspace(), { mutatePerformanceReview: async input => { write = input; return failure('conflict'); } }); await h.settle();
  const oldCycle = h.field('start-cycle').props.onChange; const oldSelection = () => oldCycle({ target: { value: '2027' } });
  h.ports.loadPerformanceReviews = () => pending.promise;
  refresh(h); h.render(); h.change('self-0', 'Dirty draft written after read started');
  pending.resolve({ ok: true, data: workspace('employee', 'MAM', { reviews: [review('employee', 'MAM', { selfRevision: 'self:9', selfAnswers: Array(12).fill('Late authoritative answer') })] }) }); await h.settle();
  assert.equal(h.field('self-0').props.value, 'Dirty draft written after read started');
  h.click('Save self draft'); await h.settle(); assert.equal(write.expectedRevision, 'self:0');
  assert.equal(h.field('self-0').props.value, 'Dirty draft written after read started'); assert.ok(h.text.includes('Synthetic conflict.'));
  const calls = h.calls.length; oldSelection(); await h.settle(); assert.equal(h.calls.length, calls, 'Retired selection must not dispatch');
  h.unmount();
});

test('selection epoch handles A to B to A and rejects late workspace reads', async () => {
  const a = review('manager'), b = review('manager', 'Equipsy', { id: ids.other, code: 'PR-2026-0002', employee: { ...review('manager').employee, id: '22000000-0000-4000-8000-000000000003', name: 'Synthetic Second', company: 'Equipsy' } });
  const initial = workspace('manager', 'MAM', { reviews: [a, b] }), pending = deferred();
  const h = mount(initial); await h.settle(); h.ports.loadPerformanceReviews = () => pending.promise;
  refresh(h); h.render();
  h.click(`${b.employee.name} — ${b.employee.company}`); h.render();
  h.click(`${a.employee.name} — ${a.employee.company}`); h.render();
  h.change('managerNote', 'New A draft after A B A');
  pending.resolve({ ok: true, data: workspace('manager', 'MAM', { reviews: [{ ...a, managerNote: 'LATE-PRIVATE-RESPONSE' }, b] }) }); await h.settle();
  assert.equal(h.field('managerNote').props.value, 'New A draft after A B A');
  assert.ok(!JSON.stringify(h.hooks).includes('LATE-PRIVATE-RESPONSE'));
  h.unmount();
});

test('uncertain writes retain drafts, never replay and require explicit committed receipt reconciliation', async () => {
  for (const mode of ['uncertain', 'throw', 'bad-receipt']) {
    const h = mount(workspace(), { mutatePerformanceReview: async () => {
      if (mode === 'throw') throw new Error('SYNTHETIC-PROVIDER-SECRET');
      if (mode === 'bad-receipt') return { ok: true, committed: true, operationId: 'different-receipt', review: review() };
      return failure('uncertain', true);
    }, reconcilePerformanceReviewOperation: async () => ({ ok: true, data: { status: 'not_found', review: null } }) }); await h.settle();
    h.change('self-0', 'Draft held after unknown commit'); const saved = h.button('Save self draft').props.onClick;
    saved(); await h.settle();
    assert.equal(h.button('Save self draft').props.disabled, true);
    assert.equal(h.field('self-0').props.value, 'Draft held after unknown commit');
    assert.ok(!h.text.includes('SYNTHETIC-PROVIDER-SECRET'));
    h.submit('Self assessment'); saved(); await h.settle();
    assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
    refresh(h); await h.settle();
    assert.equal(h.button('Save self draft').props.disabled, true);
    h.click('Reconcile update'); await h.settle();
    const mutation = h.calls.find(c => c.name === 'mutatePerformanceReview').args[0];
    assert.deepEqual(h.calls.at(-1), { name: 'reconcilePerformanceReviewOperation', args: [{ operationId: mutation.operationId, reviewId: mutation.reviewId }] });
    assert.equal(h.button('Save self draft').props.disabled, true, 'not_found does not prove no commit');
    assert.equal(h.field('self-0').props.value, 'Draft held after unknown commit');
    h.ports.reconcilePerformanceReviewOperation = async () => ({ ok: true, data: { status: 'committed', review: review('employee', 'MAM', { selfRevision: 'self:1', selfAnswers: ['Receipt confirmed draft', ...review().selfAnswers.slice(1)] }) } });
    h.click('Reconcile update'); await h.settle();
    assert.equal(h.field('self-0').props.value, 'Receipt confirmed draft');
    assert.equal(h.button('Save self draft').props.disabled, false);
    assert.ok(h.text.includes('Update confirmed.'));
    assert.equal(h.all.find(n => n.type === 'p' && n.props.children === 'Update confirmed.').props.role, 'status');
    assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
    h.unmount();
  }
});

test('uncertain yearly creation reconciles with null review id and does not create twice', async () => {
  const data = workspace('manager', 'MAM', { reviews: [], startablePeople: [review().employee] });
  const h = mount(data, { startPerformanceReview: async () => failure('uncertain', true), reconcilePerformanceReviewOperation: async () => ({ ok: true, data: { status: 'committed', review: review('manager') } }) }); await h.settle();
  newCycle(h); h.render(); h.change('start-cycle', '2026'); h.change('start-dueDate', '2026-11-30');
  h.submit('New yearly review'); await h.settle(); h.submit('New yearly review'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'startPerformanceReview').length, 1);
  assert.equal(h.field('start-cycle').props.value, '2026');
  h.click('Reconcile update'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].reviewId, null);
  assert.equal(h.all.filter(n => n.type === 'form' && n.props['aria-label'] === 'New yearly review').length, 0);
  h.unmount();
});

test('known commit followed by reload failure never retries the original write', async () => {
  const h = mount(workspace(), { mutatePerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: review('employee', 'MAM', { selfRevision: 'self:1', selfAnswers: input.input.answers }) }) }); await h.settle();
  h.change('self-0', 'Committed synthetic value'); const original = h.button('Save self draft').props.onClick;
  original(); await h.settle(); h.ports.loadPerformanceReviews = async () => failure('unavailable');
  refresh(h); await h.settle(); original(); await h.settle();
  assert.equal(h.field('self-0').props.value, 'Committed synthetic value');
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
  h.unmount();
});

test('native logout clears private DTOs, drafts, creation form and Blob URLs before late manager reads can return', async () => {
  const data = workspace('manager'); data.startablePeople = [data.reviews[0].employee];
  const h = mount(data, { getPerformanceReviewDocument: async () => ({ ok: true, document: documentFor(data.reviews[0]) }) }); await h.settle();
  h.auth('INITIAL_SESSION', ids.actor);
  await h.click('Download Word'); await h.settle();
  h.change('managerNote', 'PRIVATE-UNSAVED-AUTH-DRAFT');
  const oldSave = h.button('Save draft and invite meeting').props.onClick, oldDownload = h.button('Download Word').props.onClick, oldCreate = h.field('start-cycle').props.onChange;
  newCycle(h); h.render(); h.change('start-cycle', '2026');
  const pending = deferred(); h.ports.loadPerformanceReviews = () => pending.promise; refresh(h); h.render();
  h.auth('SIGNED_OUT');
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  assert.ok(!h.text.includes('Synthetic Colleague'));
  assert.equal(h.all.filter(n => n.type === 'form').length, 0);
  assert.deepEqual(h.revoked, [h.downloads[0].href]);
  const count = h.calls.length; oldSave(); oldDownload(); oldCreate({ target: { value: '2027' } }); await h.settle(); assert.equal(h.calls.length, count);
  pending.resolve({ ok: true, data }); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace() });
  h.auth('SIGNED_IN', ids.actor); await h.settle();
  assert.ok(h.text.includes('Self assessment')); assert.ok(!h.text.includes('Manager assessment'));
  h.unmount();
});

test('definitive action permission loss clears private state while transient failures preserve manager drafts', async () => {
  for (const route of ['load', 'mutation', 'document', 'reconcile', 'start']) {
    const data = workspace('manager'); data.startablePeople = [data.reviews[0].employee];
    const h = mount(data, { mutatePerformanceReview: async () => route === 'reconcile' ? failure('uncertain', true) : failure('forbidden'), getPerformanceReviewDocument: async () => failure('unauthenticated'), reconcilePerformanceReviewOperation: async () => failure('forbidden'), startPerformanceReview: async () => failure('forbidden') }); await h.settle();
    if (route !== 'start') h.change('managerNote', 'PRIVATE-DRAFT-TO-ERASE');
    if (route === 'load') { h.ports.loadPerformanceReviews = async () => failure('forbidden'); refresh(h); }
    if (route === 'mutation' || route === 'reconcile') { h.click('Save draft and invite meeting'); await h.settle(); }
    if (route === 'document') h.click('Download Word');
    if (route === 'reconcile') h.click('Reconcile update');
    if (route === 'start') { newCycle(h); h.render(); h.change('start-dueDate', '2026-11-30'); h.submit('New yearly review'); }
    await h.settle(); assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'), route+' clears private state'); assert.equal(h.all.filter(n => n.type === 'form').length, 0); h.unmount();
  }
  for (const code of ['conflict', 'unavailable']) {
    const h = mount(workspace('manager'), { mutatePerformanceReview: async () => failure(code) }); await h.settle();
    h.change('managerNote', 'Retained transient draft'); h.click('Save draft and invite meeting'); await h.settle();
    assert.equal(h.field('managerNote').props.value, 'Retained transient draft'); assert.equal(h.button('Save draft and invite meeting').props.disabled, false); h.unmount();
  }
});

test('role downgrade and vanished selection erase manager caches and retire pending mutation continuations', async () => {
  const pending = deferred(); const h = mount(workspace('manager'), { mutatePerformanceReview: () => pending.promise }); await h.settle();
  h.change('managerNote', 'PRIVATE-INFLIGHT-DRAFT'); h.click('Save draft and invite meeting'); h.render();
  const input = h.calls.at(-1).args[0];
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('employee', 'MAM', { reviews: [] }) }); refresh(h); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  pending.resolve({ ok: true, committed: true, operationId: input.operationId, review: review('manager', 'MAM', { managerNote: 'PRIVATE-LATE-RESURRECTION' }) }); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  assert.equal(h.all.filter(n => n.type === 'form').length, 0); h.unmount();
});

test('HR submission saves the latest complete assessment with its receipt revision before finalising', async () => {
  let row = review('manager', 'MAM', { managerCompletedAt: '2026-10-01T02:00:00Z', meeting: { date: '2026-10-01', time: '11:00', duration: 30, mode: 'in_person', location: 'Synthetic room', notes: '' } });
  const h = mount(workspace('manager', 'MAM', { reviews: [row] }), { mutatePerformanceReview: async input => {
    row = { ...row, managerRevision: `manager:0:${Number(row.managerRevision.split(':').at(-1)) + 1}`, ...(input.command === 'save_manager' ? { managerAnswers: input.input.answers, managerNote: input.input.managerNote, summary: input.input.summary, overallRating: input.input.overallRating, ratings: input.input.ratings } : { meeting: input.input, finalisedAt: '2026-10-01T03:00:00Z' }) };
    return { ok: true, committed: true, operationId: input.operationId, review: row };
  } }); await h.settle();
  h.change('managerNote', 'Latest manager evidence'); h.change('meeting-notes', 'Latest meeting evidence'); h.change('held', true);
  assert.equal(h.button('Save and send final review').props.disabled, false);
  h.submit('Review meeting'); await h.settle();
  const writes = h.calls.filter(c => c.name === 'mutatePerformanceReview');
  assert.deepEqual(writes.map(c => c.args[0].command), ['save_manager', 'submit_review']);
  assert.equal(writes[0].args[0].input.managerNote, 'Latest manager evidence');
  assert.equal(writes[1].args[0].expectedRevision, 'manager:0:1');
  assert.equal(writes[1].args[0].input.notes, 'Latest meeting evidence');
  assert.notEqual(writes[0].args[0].operationId, writes[1].args[0].operationId);
  assert.equal(h.field('managerNote').props.disabled, true); h.unmount();
});

test('Admin and P0 never acquire employee writes from an incorrectly self-shaped DTO', async () => {
  for (const role of ['admin', 'system_admin']) {
    const data = workspace(); data.viewerContext.role = role; data.viewerContext.personId = null;
    const h = mount(data); await h.settle();
    assert.equal(h.all.filter(n => n.type === 'form').length, 0);
    assert.ok(!h.text.includes('New yearly review'));
    assert.equal(h.calls.length, 1); h.unmount();
  }
});

test('offline browser fixture compiles the real React component and the typed action and status boundaries without launching a browser', async () => {
  assert.ok(existsSync('tests/browser/performance-review-fixture.jsx'), 'Real-component browser fixture must exist');
  assert.ok(existsSync('tests/browser/performance-review.spec.mjs'), 'Browser interaction specification must exist');
  const { buildPerformanceFixture } = await import('./performance-review-offline-runner.mjs');
  const result = await buildPerformanceFixture();
  try {
    assert.deepEqual(result.typeErrors, []);
    assert.deepEqual(result.actionExports.sort(), ['getPerformanceReviewDocument','loadPerformanceReviewMeetingInvitationStatus','loadPerformanceReviews','mutatePerformanceReview','reconcilePerformanceReviewOperation','startPerformanceReview']);
    assert.ok(result.inputs.includes('src/components/performance-review-workspace.tsx'));
    assert.ok(result.inputs.includes('src/lib/performance-review-document.ts'));
    assert.ok(!result.inputs.includes('src/lib/supabase/client.ts'));
    assert.ok(result.outputs.some(path => path.endsWith('/performance-review.js')));
    assert.ok(result.outputs.some(path => path.endsWith('/performance-review.css')));
    assert.ok(result.outputs.some(path => path.endsWith('/index.html')));
  } finally { await rm(result.directory, { recursive: true }); }
});

test('late manager mutation cannot revive private state or release a newer employee write after reauthentication', async () => {
  const oldPending = deferred(), newer = deferred();
  const h = mount(workspace('manager'), { mutatePerformanceReview: () => oldPending.promise }); await h.settle();
  h.change('managerNote', 'PRIVATE-OLD-REQUEST'); h.click('Save draft and invite meeting'); h.render();
  const old = h.calls.at(-1).args[0]; h.auth('SIGNED_OUT');
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace() }); h.auth('SIGNED_IN', ids.actor); await h.settle();
  h.ports.mutatePerformanceReview = () => newer.promise;
  h.change('self-0', 'New employee pending draft'); h.click('Save self draft'); h.render(); const current = h.calls.at(-1).args[0];
  oldPending.resolve({ ok: true, committed: true, operationId: old.operationId, review: review('manager', 'MAM', { managerNote: 'PRIVATE-LATE-OLD-REQUEST' }) }); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  assert.equal(h.button('Save self draft').props.disabled, true);
  assert.equal(h.field('self-0').props.value, 'New employee pending draft');
  newer.resolve({ ok: true, committed: true, operationId: current.operationId, review: review('employee', 'MAM', { selfRevision: 'self:1', selfAnswers: current.input.answers }) }); await h.settle();
  assert.equal(h.button('Save self draft').props.disabled, false); h.unmount();
});

test('retired manager document responses never invoke the adapter or create a Blob after logout or unmount', async () => {
  for (const boundary of ['logout', 'unmount']) {
    const pending = deferred(), row = review('manager');
    const h = mount(workspace('manager'), { getPerformanceReviewDocument: () => pending.promise }); await h.settle();
    h.click('Download Word'); h.render();
    if (boundary === 'logout') h.auth('SIGNED_OUT'); else h.unmount();
    pending.resolve({ ok: true, document: documentFor(row) }); await h.settle();
    assert.equal(h.built.length, 0); assert.equal(h.downloads.length, 0); assert.equal(h.blobs.size, 0);
    if (boundary === 'logout') h.unmount();
  }
});

test('initial and overlapping manual reads are latest-epoch only', async () => {
  const initial = deferred(), first = deferred(), second = deferred();
  const h = mount(workspace(), { loadPerformanceReviews: () => initial.promise });
  h.ports.loadPerformanceReviews = () => first.promise; refresh(h); h.render();
  h.ports.loadPerformanceReviews = () => second.promise; refresh(h); h.render();
  second.resolve({ ok: true, data: workspace('employee', 'MAM', { reviews: [review('employee', 'MAM', { selfAnswers: Array(12).fill('Newest read'), selfRevision: 'self:2' })] }) }); await h.settle();
  initial.resolve({ ok: true, data: workspace() }); first.resolve({ ok: true, data: workspace() }); await h.settle();
  assert.equal(h.field('self-0').props.value, 'Newest read'); h.unmount();
});

test('unauthorised projections are rejected before reading manager fields, Account and Manager own reviews remain self-only', async () => {
  for (const role of ['employee', 'account']) {
    const data = workspace('manager'); data.viewerContext.role = role;
    for (const key of ['managerAnswers','ratings','summary','overallRating','managerNote','meeting','managerActivity','goals']) Object.defineProperty(data.reviews[0], key, { get() { throw new Error('Denied audience must not read '+key); } });
    const h = mount(data); await h.settle(); assert.equal(h.all.filter(n => n.type === 'form').length, 0); h.unmount();
  }
  for (const role of ['account', 'manager']) {
    const data = workspace(); data.viewerContext.role = role;
    const h = mount(data, { mutatePerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: review('employee', 'MAM', { selfRevision: input.command === 'submit_self' ? 'self:2' : 'self:1', selfAnswers: input.input.answers, ...(input.command === 'submit_self' ? { selfSubmittedAt: '2026-10-01T01:00:00Z', selfStatus: 'manager_review', capabilities: { saveSelf: false, submitSelf: false, downloadDocument: true } } : {}) }) }) }); await h.settle();
    h.change('self-0', role+' own self draft'); h.click('Save self draft'); await h.settle();
    assert.equal(h.calls.at(-1).args[0].command, 'save_self'); assert.ok(!JSON.stringify(h.hooks).includes('managerNote'));
    h.submit('Self assessment'); await h.settle();
    assert.equal(h.calls.at(-1).args[0].command, 'submit_self'); assert.equal(h.calls.at(-1).args[0].expectedRevision, 'self:1');
    assert.equal(h.field('self-0').props.disabled, true); assert.ok(!JSON.stringify(h.hooks).includes('managerNote')); h.unmount();
  }
});

test('UTF-16 limit and locked direct input events never dispatch invalid writes', async () => {
  const h = mount(workspace()); await h.settle();
  h.change('self-0', '😀'.repeat(4001)); h.click('Save self draft'); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 0);
  assert.ok(h.text.includes('8000'));
  h.unmount();
  const hr = mount(workspace('admin')); await hr.settle();
  const original = hr.field('managerNote').props.value; hr.change('managerNote', 'Attempted HR edit'); assert.equal(hr.field('managerNote').props.value, original);
  hr.submit('Review meeting'); await hr.settle(); assert.equal(hr.calls.filter(c => c.name === 'mutatePerformanceReview').length, 0); hr.unmount();
});

test('effect replay with a transient initial failure leaves a working explicit Reload', async () => {
  for (const mode of ['typed', 'throw']) {
    const h = mount(workspace(), { loadPerformanceReviews: async () => { if (mode === 'throw') throw new Error('Synthetic unavailable'); return failure('unavailable'); } }); h.replayEffects(); await h.settle();
    assert.ok(h.text.includes(mode === 'typed' ? 'Synthetic unavailable.' : 'Reviews could not be loaded.'));
    const before = h.calls.length; h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace() });
    refresh(h); await h.settle();
    assert.equal(h.calls.length, before + 1); assert.equal(h.field('self-0').props.value, review().selfAnswers[0]); h.unmount();
  }
});

test('unknown write retains its original unchanged draft even when reload returns a newer version', async () => {
  const h = mount(workspace(), { mutatePerformanceReview: async () => failure('uncertain', true) }); await h.settle();
  const before = h.field('self-0').props.value; h.click('Save self draft'); await h.settle();
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('employee', 'MAM', { reviews: [review('employee', 'MAM', { selfRevision: 'self:9', selfAnswers: Array(12).fill('Different authoritative values') })] }) });
  refresh(h); await h.settle(); assert.equal(h.field('self-0').props.value, before);
  assert.equal(h.button('Save self draft').props.disabled, true); assert.ok(!h.text.includes('Update confirmed.')); h.unmount();
});

test('employee navigation keeps historical cycles reachable and stable after a receipt', async () => {
  const older = review('employee', 'MAM', { id: ids.other, code: 'PR-2023-0001', cycle: '2023', dueDate: '2023-11-30' }), newer = review();
  const h = mount(workspace('employee', 'MAM', { reviews: [older, newer] }), { mutatePerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: { ...older, selfRevision: 'self:1', selfAnswers: input.input.answers } }) }); await h.settle();
  assert.equal(h.all.find(n => n.type === 'nav').props.children.length, 1);
  assert.equal(h.field('start-cycle').props.value, '2026');
  const years = () => h.field('start-cycle').props.children.map(node => node.props.value);
  assert.ok(years().includes('2023'));
  h.change('start-cycle', '2023'); h.change('self-0', 'Older visible cycle update'); h.click('Save self draft'); await h.settle();
  assert.equal(h.field('start-cycle').props.value, '2023');
  assert.ok(years().includes('2026')); assert.ok(h.text.includes('Saved.')); h.unmount();
});

test('same-role selected-record permission loss immediately clears forms, drafts and active Blob URLs', async () => {
  const data = workspace('manager'); data.startablePeople = [data.reviews[0].employee];
  const h = mount(data, { getPerformanceReviewDocument: async () => ({ ok: true, document: documentFor(data.reviews[0]) }) }); await h.settle();
  await h.click('Download Word'); await h.settle(); h.change('managerNote', 'PRIVATE-REVOKED-ASSIGNMENT');
  newCycle(h); h.render(); h.change('start-cycle', '2026');
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('manager', 'MAM', { reviews: [], startablePeople: [] }) }); refresh(h); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-'));
  assert.equal(h.all.filter(n => n.type === 'form').length, 0);
  assert.deepEqual(h.revoked, [h.downloads[0].href]); h.unmount();
});

test('an unresolved write prevents record reselection from discarding the held draft', async () => {
  const h = mount(workspace(), { mutatePerformanceReview: async () => failure('uncertain', true) }); await h.settle();
  h.change('self-0', 'Held draft must not be discarded by navigation'); h.click('Save self draft'); await h.settle();
  const row = review(), label = `${row.employee.name} — ${row.employee.company}`;
  assert.equal(h.button(label).props.disabled, true);
  h.click(label); h.render(); assert.equal(h.field('self-0').props.value, 'Held draft must not be discarded by navigation'); h.unmount();
});

test('nonmanager target preview remains read-only through direct input, submit and create handlers', async () => {
  for (const [audience, role] of [['employee', 'employee'], ['employee', 'account'], ['admin', 'admin'], ['admin', 'system_admin']]) {
    const data = workspace(audience);
    data.viewerContext.role = role;
    const previewPersonId = ids.person;
    data.viewerContext.personId = previewPersonId;
    const h = mount(data, {}, { previewPersonId });
    try {
      await h.settle();
      assert.deepEqual(h.calls[0], { name: 'loadPerformanceReviews', args: [previewPersonId] });
      for (const field of h.all.filter(node => ['input', 'select', 'textarea'].includes(node.type) && node.props.type !== 'search' && node.props.name !== 'start-cycle')) {
        assert.equal(field.props.disabled, true, field.props.name);
        field.props.onChange?.({ target: { value: 'Attempted preview write', checked: true } });
      }
      for (const form of h.all.filter(node => node.type === 'form')) form.props.onSubmit({ preventDefault() {} });
      for (const button of h.all.filter(node => node.type === 'button' && /Save |Submit |Complete |Finalise|New yearly/.test(String(node.props.children)))) {
        assert.equal(button.props.disabled, true);
        button.props.onClick?.();
      }
      await h.settle();
      assert.equal(h.calls.filter(call => /startPerformanceReview|mutatePerformanceReview|reconcilePerformanceReviewOperation/.test(call.name)).length, 0);
      assert.ok(!h.text.includes('Attempted preview write'));
      assert.ok(!h.all.some(node => node.type === 'form' && node.props['aria-label'] === 'New yearly review'));
    } finally { h.unmount(); }
  }
});

test('preview rejects another person projection before reading its private fields', async () => {
  const data = workspace('manager');
  Object.defineProperty(data.reviews[0], 'managerNote', { get() { throw new Error('Wrong target must not be inspected'); } });
  const h = mount(data, {}, { previewPersonId: ids.person });
  try {
    await h.settle();
    assert.ok(h.text.includes('Reviews could not be loaded.'));
    assert.ok(!h.text.includes('Manager assessment'));
    assert.equal(h.all.filter(node => node.type === 'form').length, 0);
  } finally { h.unmount(); }
});

test('P0 manager delegation writes only assigned manager rows and passes the canonical target on every command', async () => {
  let row = review('manager', 'MAM', { meeting: { date: '2026-10-01', time: '10:30', duration: 30, mode: 'in_person', location: 'Synthetic room', notes: '' } });
  const own = review('employee', 'MAM', { id: ids.other, code: 'PR-2026-0002', employee: { ...review().employee, id: ids.manager, name: 'Synthetic Own Manager' }, manager: { id: ids.person, name: 'Synthetic other manager' } });
  const h = mount(workspace('manager', 'MAM', { reviews: [row, own], startablePeople: [row.employee] }), { mutatePerformanceReview: async (input, target) => {
    assert.equal(target, ids.manager);
    row = { ...row, managerRevision: `manager:0:${Number(row.managerRevision.split(':').at(-1)) + 1}`,
      ...(input.command === 'save_manager' || input.command === 'complete_manager' ? { managerAnswers: input.input.answers, ratings: input.input.ratings, summary: input.input.summary, overallRating: input.input.overallRating, managerNote: input.input.managerNote, managerCompletedAt: input.command === 'complete_manager' ? '2026-10-01T02:00:00Z' : row.managerCompletedAt } : { meeting: input.input }),
      ...(input.command === 'submit_review' ? { finalisedAt: '2026-10-01T03:00:00Z' } : {}) };
    return { ok: true, committed: true, operationId: input.operationId, review: row };
  } }, { previewPersonId: ids.manager });
  try {
    await h.settle();
    assert.equal(h.field('start-cycle').props.disabled, false);
    assert.equal(h.field('self-0').props.disabled, true);
    assert.equal(h.field('managerNote').props.disabled, false);
    h.change('managerNote', 'Delegated manager evidence'); h.click('Save draft and invite meeting'); await h.settle();
    h.submit('Manager assessment'); await h.settle();
    h.change('meeting-notes', 'Delegated meeting'); h.blur(); await h.settle();
    h.change('held', true); h.submit('Review meeting'); await h.settle();
    const writes = h.calls.filter(call => call.name === 'mutatePerformanceReview');
    assert.deepEqual(writes.map(call => call.args[0].command), ['complete_manager', 'save_manager', 'save_meeting', 'submit_review']);
    assert.ok(writes.every(call => call.args[1] === ids.manager));
    assert.equal(h.field('managerNote').props.disabled, true);
    h.click(`${own.employee.name} — ${own.employee.company}`); h.render();
    assert.equal(h.field('self-0').props.disabled, true);
    h.change('self-0', 'Attempted delegated self write'); h.submit('Self assessment'); await h.settle();
    assert.equal(h.calls.filter(call => call.name === 'mutatePerformanceReview').length, 4);
    assert.equal(h.field('self-0').props.value, own.selfAnswers[0]);
    assert.ok(!h.text.includes('Manager assessment'));
  } finally { h.unmount(); }
});

test('uncertain delegated create stays held until its target-bound receipt is reconciled', async () => {
  const data = workspace('manager', 'MAM', { reviews: [], startablePeople: [review().employee] });
  const h = mount(data, { startPerformanceReview: async () => failure('uncertain', true), reconcilePerformanceReviewOperation: async () => ({ ok: true, data: { status: 'committed', review: review('manager') } }) }, { previewPersonId: ids.manager });
  try {
    await h.settle(); newCycle(h); h.render();
    h.change('start-cycle', '2026'); h.change('start-dueDate', '2026-11-30');
    h.submit('New yearly review'); await h.settle();
    const started = h.calls.at(-1);
    assert.equal(started.name, 'startPerformanceReview'); assert.equal(started.args[1], ids.manager);
    assert.equal(h.button('Start review').props.disabled, true);
    h.submit('New yearly review'); await h.settle();
    assert.equal(h.calls.filter(call => call.name === 'startPerformanceReview').length, 1);
    refresh(h); await h.settle();
    assert.equal(h.button('Start review').props.disabled, true);
    h.click('Reconcile update'); await h.settle();
    assert.deepEqual(h.calls.at(-1), { name: 'reconcilePerformanceReviewOperation', args: [{ operationId: started.args[0].operationId, reviewId: null }, ids.manager] });
    assert.ok(h.text.includes('Update confirmed.')); assert.equal(h.field('managerNote').props.disabled, false);
  } finally { h.unmount(); }
});

test('manager delegation respects each assigned row capability and does not enable locked direct handlers', async () => {
  const row = review('manager');
  for (const key of Object.keys(row.capabilities)) if (key !== 'downloadDocument') row.capabilities[key] = false;
  const h = mount(workspace('manager', 'MAM', { reviews: [row] }), {}, { previewPersonId: ids.manager });
  try {
    await h.settle();
    for (const field of h.all.filter(node => ['input', 'select', 'textarea'].includes(node.type) && node.props.type !== 'search' && node.props.name !== 'start-cycle')) {
      assert.equal(field.props.disabled, true, field.props.name);
      field.props.onChange?.({ target: { value: 'Attempted locked delegated edit', checked: true } });
    }
    for (const form of h.all.filter(node => node.type === 'form')) form.props.onSubmit({ preventDefault() {} });
    for (const name of ['Save draft and invite meeting', 'Save and send final review']) {
      assert.equal(h.button(name).props.disabled, true); h.click(name);
    }
    await h.settle();
    assert.equal(h.calls.filter(call => call.name === 'mutatePerformanceReview').length, 0);
    assert.equal(h.field('held').props.checked, false);
    assert.equal(h.field('managerNote').props.value, row.managerNote);
  } finally { h.unmount(); }
});

test('delegated create passes its target and rejects an employee-shaped success receipt', async () => {
  const data = workspace('manager', 'MAM', { reviews: [], startablePeople: [review().employee] });
  const h = mount(data, { startPerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: review('employee', 'MAM', { employee: { ...review().employee, id: ids.manager } }) }) }, { previewPersonId: ids.manager });
  try {
    await h.settle(); newCycle(h); h.render();
    h.change('start-cycle', '2026'); h.change('start-dueDate', '2026-11-30');
    h.submit('New yearly review'); await h.settle();
    assert.equal(h.calls.at(-1).args[1], ids.manager);
    assert.ok(h.text.includes('Reconcile before submitting again.'));
    assert.ok(!h.text.includes('Review created.'));
  } finally { h.unmount(); }
});

test('changing a delegated target retires pending writes and never reconciles an old operation as the new manager', async () => {
  const pending = deferred(), nextManager = '22000000-0000-4000-8000-000000000003';
  const h = mount(workspace('manager'), { mutatePerformanceReview: () => pending.promise }, { previewPersonId: ids.manager });
  try {
    await h.settle(); h.change('managerNote', 'PRIVATE-OLD-DELEGATE-DRAFT'); h.click('Save draft and invite meeting'); h.render();
    const old = h.calls.at(-1).args[0];
    const fresh = review('manager', 'MAM', { manager: { id: nextManager, name: 'Synthetic next manager' }, managerNote: 'Fresh next target' });
    h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('manager', 'MAM', { viewerContext: { ...workspace('manager').viewerContext, personId: nextManager }, reviews: [fresh] }) });
    h.setProps({ previewPersonId: nextManager }); await h.settle();
    pending.resolve({ ok: true, committed: true, operationId: old.operationId, review: review('manager', 'MAM', { managerNote: 'PRIVATE-OLD-LATE-RECEIPT' }) }); await h.settle();
    assert.equal(h.field('managerNote').props.value, 'Fresh next target');
    assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-OLD-'));
    assert.equal(h.all.filter(node => node.type === 'button' && node.props.children === 'Reconcile update').length, 0);
    h.ports.mutatePerformanceReview = async () => failure('uncertain', true);
    h.click('Save draft and invite meeting'); await h.settle();
    const current = h.calls.at(-1).args[0];
    h.ports.reconcilePerformanceReviewOperation = async () => ({ ok: true, data: { status: 'committed', review: fresh } });
    h.click('Reconcile update'); await h.settle();
    assert.deepEqual(h.calls.at(-1).args, [{ operationId: current.operationId, reviewId: current.reviewId }, nextManager]);
    assert.notEqual(current.operationId, old.operationId);
  } finally { h.unmount(); }
});

test('unmounted delegated reconciliation cannot restore the old manager state', async () => {
  const pending = deferred();
  const h = mount(workspace('manager'), { mutatePerformanceReview: async () => failure('uncertain', true), reconcilePerformanceReviewOperation: () => pending.promise }, { previewPersonId: ids.manager });
  await h.settle(); h.change('managerNote', 'Held delegated draft'); h.click('Save draft and invite meeting'); await h.settle();
  h.click('Reconcile update'); h.render(); h.unmount();
  pending.resolve({ ok: true, data: { status: 'committed', review: review('manager', 'MAM', { managerNote: 'PRIVATE-UNMOUNTED-RECEIPT' }) } }); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-UNMOUNTED-RECEIPT'));
});

test('preview Word download is bound to the target and late responses retire on unmount', async () => {
  const data = workspace('employee');
  data.reviews[0].capabilities.saveSelf = false;
  data.reviews[0].capabilities.submitSelf = false;
  const h = mount(data, { getPerformanceReviewDocument: async () => ({ ok: true, document: documentFor(data.reviews[0]) }) }, { previewPersonId: ids.person });
  try {
    await h.settle(); await h.click('Download Word');
    assert.deepEqual(h.calls.at(-1), { name: 'getPerformanceReviewDocument', args: [ids.review, ids.person] });
    assert.equal(h.downloads.length, 1);
    const pending = deferred(); h.ports.getPerformanceReviewDocument = () => pending.promise;
    const downloading = h.click('Download Word');
    h.unmount();
    pending.resolve({ ok: true, document: documentFor(data.reviews[0]) }); await downloading;
    assert.equal(h.downloads.length, 1);
    assert.equal(h.built.length, 1);
  } finally { h.unmount(); }
});

test('native Admin and P0 start reviews for visible managers and edit only manager-side capabilities', async () => {
  for (const role of ['admin', 'system_admin']) {
    const employee = { ...review().employee, name: 'Synthetic Manager', jobTitle: 'Manager' };
    let row = review('admin', 'MAM', { employee, capabilities: { ...review('manager').capabilities }, readRevision: 'read:0:0' });
    const data = workspace('admin', 'MAM', { viewerContext: { ...workspace('admin').viewerContext, role }, reviews: [], startablePeople: [employee] });
    const h = mount(data, {
      startPerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, existing: false, review: { ...row, cycle: input.cycle } }),
      mutatePerformanceReview: async input => {
        if (input.command === 'save_manager' || input.command === 'complete_manager') row = { ...row, readRevision: 'read:0:1', ...{ managerAnswers: input.input.answers, managerNote: input.input.managerNote }, managerCompletedAt: input.command === 'complete_manager' ? '2026-10-01T02:00:00Z' : row.managerCompletedAt };
        else row = { ...row, readRevision: 'read:0:2', meeting: input.input, ...(input.command === 'submit_review' ? { finalisedAt: '2026-10-01T03:00:00Z' } : {}) };
        return { ok: true, committed: true, operationId: input.operationId, review: row };
      },
    });
    await h.settle();
    assert.equal(h.button('Synthetic Manager — MAM').props['aria-pressed'], true);
    h.submit('New yearly review'); await h.settle();
    assert.equal(h.calls.filter(call => call.name === 'startPerformanceReview').length, 1);
    assert.equal(h.field('self-0').props.disabled, true);
    assert.equal(h.field('managerNote').props.disabled, false);
    h.change('managerNote', 'Admin manager evidence'); h.click('Save draft and invite meeting'); await h.settle();
    assert.equal(h.calls.at(-1).args[0].expectedRevision, 'read:0:0');
    h.submit('Manager assessment'); await h.settle();
    h.change('meeting-date', '2026-10-01'); h.change('meeting-time', '10:30'); h.change('meeting-location', 'Synthetic room'); h.blur(); await h.settle();
    h.change('held', true); h.submit('Review meeting'); await h.settle();
    assert.deepEqual(h.calls.filter(call => call.name === 'mutatePerformanceReview').map(call => call.args[0].command), ['complete_manager', 'save_manager', 'save_meeting', 'submit_review']);
    assert.equal(h.field('managerNote').props.disabled, true);
    h.unmount();
  }
});

test('linked native Admin owns only its self answers and rejects its own manager-shaped projection', async () => {
  const data = workspace('employee'); data.viewerContext.role = 'admin';
  const h = mount(data, { mutatePerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: { ...data.reviews[0], selfRevision: 'self:1', selfAnswers: input.input.answers } }) });
  await h.settle(); h.change('self-0', 'Admin own self evidence'); h.click('Save self draft'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].command, 'save_self'); assert.ok(!h.text.includes('Manager assessment')); h.unmount();
  const denied = workspace('admin'); denied.viewerContext.personId = denied.reviews[0].employee.id;
  Object.defineProperty(denied.reviews[0], 'managerNote', { get() { throw new Error('Own manager note must not be inspected'); } });
  const own = mount(denied); await own.settle(); assert.equal(own.all.filter(node => node.type === 'form').length, 0); own.unmount();
});


test('selecting an eligible replacement after record permission loss restores safe creation defaults', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T00:00:00Z') });
  const data = workspace('manager'), replacement = { ...review().employee, id: ids.other, name: 'Synthetic Replacement' };
  const h = mount(data); await h.settle(); h.change('managerNote', 'PRIVATE-REVOKED-DRAFT');
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: { ...data, reviews: [], startablePeople: [replacement] } });
  refresh(h); await h.settle();
  assert.ok(!JSON.stringify(h.hooks).includes('PRIVATE-REVOKED-DRAFT'));
  h.click('Synthetic Replacement — MAM'); h.render();
  assert.equal(h.field('start-cycle').props.value, '2026');
  assert.equal(h.field('start-dueDate').props.value, '2026-10-27');
  h.unmount();
});


test('Admin target preview shows all candidate details and defaults without permitting a start', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T00:00:00Z') });
  const candidate = { ...review().employee, id: ids.other, name: 'Synthetic Preview Manager', jobTitle: 'Manager' };
  const data = workspace('admin', 'MAM', { reviews: [], startablePeople: [candidate], viewerContext: { ...workspace('admin').viewerContext, personId: ids.person } });
  const h = mount(data, {}, { previewPersonId: ids.person }); await h.settle();
  assert.equal(h.button('Synthetic Preview Manager — MAM').props['aria-pressed'], true);
  assert.equal(h.field('start-cycle').props.value, '2026');
  assert.equal(h.field('start-dueDate').props.value, '2026-10-27');
  assert.equal(h.field('start-dueDate').props.disabled, true);
  assert.equal(h.button('Start review').props.disabled, true);
  h.change('start-dueDate', '2027-01-01'); h.submit('New yearly review'); await h.settle();
  assert.equal(h.field('start-dueDate').props.value, '2026-10-27');
  assert.equal(h.calls.filter(call => call.name === 'startPerformanceReview').length, 0); h.unmount();
});

test('Admin conflict recovery retains the manager draft and explicitly adopts the fresh read revision', async () => {
  const row = review('admin', 'MAM', { capabilities: { ...review('manager').capabilities } });
  let attempt = 0;
  const h = mount(workspace('admin', 'MAM', { reviews: [row] }), { mutatePerformanceReview: async input => ++attempt === 1 ? failure('conflict') : { ok: true, committed: true, operationId: input.operationId, review: { ...row, readRevision: 'read:0:2', managerNote: input.input.managerNote } } });
  await h.settle(); h.change('managerNote', 'Admin conflict draft'); h.click('Save draft and invite meeting'); await h.settle();
  h.ports.loadPerformanceReviews = async () => ({ ok: true, data: workspace('admin', 'MAM', { reviews: [{ ...row, readRevision: 'read:0:1', managerNote: 'Different admin draft' }] }) });
  h.click('Reload'); await h.settle();
  assert.equal(h.field('managerNote').props.value, 'Admin conflict draft');
  h.click('Save draft and invite meeting'); await h.settle();
  assert.equal(h.calls.at(-1).args[0].expectedRevision, 'read:0:1');
  assert.equal(h.field('managerNote').props.value, 'Admin conflict draft'); h.unmount();
});

test('the invite control saves an incomplete manager draft without requiring final answers', async () => {
  const row = review('manager', 'MAM', { managerAnswers: Array(12).fill(''), ratings: Array(12).fill(''), summary: '', overallRating: '', managerNote: '' });
  const h = mount(workspace('manager', 'MAM', { reviews: [row] }), { mutatePerformanceReview: async input => ({ ok: true, committed: true, operationId: input.operationId, review: { ...row, managerAnswers: input.input.answers, managerRevision: 'manager:0:1', managerCompletedAt: '2026-10-01T00:00:00Z' } }) });
  await h.settle(); h.change('manager-0', 'Initial manager draft'); h.click('Save draft and invite meeting'); await h.settle();
  const sent = h.calls.filter(c => c.name === 'mutatePerformanceReview');
  assert.equal(sent.length, 1); assert.equal(sent[0].args[0].command, 'complete_manager');
  assert.equal(sent[0].args[0].input.answers[0], 'Initial manager draft');
  assert.equal(h.button('Save and send final review').props.disabled, false);
  h.submit('Review meeting'); await h.settle();
  assert.match(h.text, /Complete the assessment/);
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1); h.unmount();
});

test('invalid and untouched meeting forms never autosave or mark the meeting held', async () => {
  const row = review('manager', 'MAM', { managerCompletedAt: '2026-10-01T00:00:00Z' });
  const h = mount(workspace('manager', 'MAM', { reviews: [row] })); await h.settle();
  h.blur(); await h.settle();
  h.change('meeting-date', '2026-02-30'); h.change('meeting-time', '10:00'); h.change('meeting-location', 'Synthetic room');
  h.blur(); await h.settle();
  h.change('meeting-date', '2026-10-04'); h.change('meeting-time', '02:30'); h.blur(); await h.settle();
  h.change('meeting-date', '2027-04-04'); h.change('meeting-time', '02:30'); h.blur(); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 0);
  assert.equal(h.field('held').props.checked, false); assert.equal(h.button('Save and send final review').props.disabled, false);
  h.submit('Review meeting'); await h.settle();
  assert.match(h.text, /Check the meeting details/);
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 0);
  h.unmount();
});

for (const result of ['uncertain', 'conflict']) test(`final HR submission stops when the latest assessment save is ${result}`, async () => {
  const row = review('manager', 'MAM', { managerCompletedAt: '2026-10-01T00:00:00Z', meeting: { date: '2026-10-01', time: '10:00', duration: 30, mode: 'in_person', location: 'Synthetic room', notes: '' } });
  const h = mount(workspace('manager', 'MAM', { reviews: [row] }), { mutatePerformanceReview: async () => failure(result, result === 'uncertain') }); await h.settle();
  h.change('managerNote', 'Latest retained evidence'); h.change('held', true); h.submit('Review meeting'); await h.settle();
  const sent = h.calls.filter(c => c.name === 'mutatePerformanceReview');
  assert.deepEqual(sent.map(c => c.args[0].command), ['save_manager']);
  assert.equal(h.field('managerNote').props.value, 'Latest retained evidence');
  if (result === 'uncertain') assert.equal(h.button('Save and send final review').props.disabled, true);
  h.unmount();
});

test('session retirement after assessment save prevents the following HR submission', async () => {
  const pending = deferred();
  const row = review('manager', 'MAM', { managerCompletedAt: '2026-10-01T00:00:00Z', meeting: { date: '2026-10-01', time: '10:00', duration: 30, mode: 'in_person', location: 'Synthetic room', notes: '' } });
  const h = mount(workspace('manager', 'MAM', { reviews: [row] }), { mutatePerformanceReview: () => pending.promise }); await h.settle();
  h.change('managerNote', 'Private latest evidence'); h.change('held', true); h.submit('Review meeting'); h.render();
  const sent = h.calls.at(-1).args[0]; h.auth('SIGNED_OUT');
  pending.resolve({ ok: true, committed: true, operationId: sent.operationId, review: { ...row, managerRevision: 'manager:0:1', managerNote: 'Private late evidence' } }); await h.settle();
  assert.equal(h.calls.filter(c => c.name === 'mutatePerformanceReview').length, 1);
  assert.ok(!h.text.includes('Private')); assert.ok(!JSON.stringify(h.hooks).includes('Private late evidence')); h.unmount();
});

test('annual status overrides take precedence in the employee list and overview for their own cycle', async () => {
  const data = workspace('employee');
  const employee = data.reviews[0].employee;
  data.statusOverrides = [
    { employee, cycle: '2026', status: 'Not Eligible' },
    { employee, cycle: '2025', status: 'Completed' },
  ];
  const h = mount(data); await h.settle();
  const badges = () => h.all.filter(node => node.props.className === 'reviewStatus').map(node => node.props.children);
  h.change('start-cycle', '2026'); await h.settle();
  assert.deepEqual(badges(), ['Not Eligible', 'Not Eligible']);
  assert.ok(!h.text.includes('Awaiting Both'));
  assert.equal(h.field('self-0').props.value, data.reviews[0].selfAnswers[0]);
  h.change('start-cycle', '2025'); await h.settle();
  assert.deepEqual(badges(), ['Completed', 'Completed']);
  assert.ok(!h.text.includes('Due 2026'));
  h.unmount();
});

test('an override can appear in the individual overview without a digital review', async () => {
  const data = workspace('employee');
  data.statusOverrides = [{ employee: data.reviews[0].employee, cycle: '2026', status: 'Directors Review' }];
  data.reviews = [];
  const h = mount(data); await h.settle();
  assert.ok(h.text.includes('Directors Review'));
  assert.ok(!h.text.includes('Not Triggered'));
  assert.ok(!h.text.includes('Start review'));
  h.unmount();
});
