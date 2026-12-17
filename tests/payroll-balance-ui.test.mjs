import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const loaded = { exports: {} };
const code = ts.transpileModule(fs.readFileSync('src/components/leave-priority-controls.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
function resolveImport(id) {
  if (id === '@/app/leave/actions') return {};
  if (id === '@/lib/leave-priority') {
    const lib = { exports: {} };
    const js = ts.transpileModule(fs.readFileSync('src/lib/leave-priority.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('require', 'module', 'exports', js)(resolveImport, lib, lib.exports);
    return lib.exports;
  }
  if (id === '@/components/leave-accrual-controls') {
    const component = { exports: {} };
    const js = ts.transpileModule(fs.readFileSync('src/components/leave-accrual-controls.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    new Function('require', 'module', 'exports', js)(resolveImport, component, component.exports);
    return component.exports;
  }
  if (id.endsWith('.module.css')) return { default: {} };
  return require(id);
}
new Function('require', 'module', 'exports', code)(resolveImport, loaded, loaded.exports);
const person = { personId: 'employee', name: 'Test Employee', canSubmit: false, paidLeave: true, canViewBalance: true, hours: 60, asOf: '2026-09-10', isExample: false };
const workspace = (people, requests = []) => ({ people, requests, canManageBalances: false, pendingBalanceCalendarIds: [] });

test('Admin preview can edit payroll balances after the target management capability is established', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.LeavePriorityControls, {
    workspace:{...workspace([person]),canManageBalances:true}, previewPersonId:'synthetic-admin',busy:false,onRequest(){},async onSaved(){},
  }));
  assert.match(html,/Edit annual/);
});
test('balance management section is hidden from staff and reviewers in current and preview scope', () => {
  for (const [canManageBalances, previewPersonId] of [[false, undefined], [false, 'reviewer']]) {
    const html = renderToStaticMarkup(createElement(loaded.exports.LeavePriorityControls, {
      workspace: {...workspace([{...person, canSubmit:true, canViewSickBalance:true, sickHours:25}]), canManageBalances},
      previewPersonId, busy:false, onRequest() {}, async onSaved() {},
    }));
    assert.equal(html, '');
  }
});

test('casual staff remain unpaid-only even with historical payroll balances', () => {
  const casual = { ...person, paidLeave: false, canSubmit: true, canViewSickBalance: true,
    annualBalanceSource: 'payroll_report', annualPayrollHours: 40, sickBalanceSource: 'payroll_report', sickPayrollHours: 20 };
  const requestId = 'synthetic-unpaid-request';
  const props = {
    workspace: { ...workspace([casual], [{ id: requestId, pendingBalance: false, requiredHours: 7.6 }]), canManageBalances: true },
    personId: casual.personId,
    requestId,
    busy: false,
    onRequest() {},
    async onSaved() {},
  };
  const management = renderToStaticMarkup(createElement(loaded.exports.LeavePriorityControls, props));
  const approval = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, props));
  assert.match(management, /Request leave/);
  for (const markup of [management, approval]) {
    assert.match(markup, /Unpaid leave only/);
    assert.doesNotMatch(markup, /Banked|Annual|Sick/i);
  }
  assert.equal(renderToStaticMarkup(createElement(loaded.exports.ApprovalBalancePill, {
    ...props, leaveType: 'Unpaid leave', requiredHours: 7.6,
  })), '');
});

test('approval panel shows Xero, approved and post-deduction balances', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
    workspace: workspace([{ ...person,
      annualPayrollHours: 60, annualPayrollDate: '2026-09-10', annualApprovedHours: 15.2, annualAvailableHours: 44.8,
      canViewSickBalance: true, sickPayrollHours: 25.1234, sickPayrollDate: '2026-09-10', sickApprovedHours: 7.6, sickAvailableHours: 17.5234,
    }], [{ id: 'request', pendingBalance: true, requiredHours: 7.6, balanceSufficient: false }]),
    personId: 'employee', requestId: 'request', busy: false, async onSaved() {},
  }));
  assert.match(html, /Annual leave/);
  assert.match(html, /<strong>60 <span>hours<\/span><\/strong>/);
  assert.match(html, /Current Xero balance/);
  assert.match(html, /Approved leave in People Hub/);
  assert.match(html, /Available after approved leave/);
  assert.match(html, /15\.2/);
  assert.match(html, /44\.8/);
  assert.match(html, /Sick leave/);
  assert.match(html, /25\.12/);
  assert.match(html, /17\.52/);
  assert.match(html, /<svg/);
  assert.match(html, /Xero as at 10 Sept 2026/);
  assert.doesNotMatch(html, /25.1234/);
  assert.match(html, /Waiting for enough leave to cover 7\.6 hours/);
  assert.doesNotMatch(html, /Paid hours required|Save required hours|Confirm the paid hours/);
});

test('missing sick snapshot is not displayed as a zero balance', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
    workspace: workspace([{ ...person, canViewSickBalance: true, sickHours: null }]),
    personId: 'employee', requestId: 'request', busy: false, async onSaved() {},
  }));
  assert.match(html, /Sick leave/);
  assert.match(html, /Unavailable/);
  assert.doesNotMatch(html, /<strong>0<\/strong>/);
});

test('sick approval coverage uses the sick balance, not the annual balance', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
    workspace: workspace([{ ...person,
      annualPayrollHours: 0, annualApprovedHours: 0, annualAvailableHours: 0,
      canViewSickBalance: true, sickPayrollHours: 24, sickApprovedHours: 0, sickAvailableHours: 24,
    }], [{ id: 'request', pendingBalance: true, requiredHours: 7.6, balanceSufficient: true }]),
    personId: 'employee', requestId: 'request', leaveType: 'Sick leave', busy: false, async onSaved() {},
  }));
  assert.match(html, /Sick leave/);
  assert.match(html, /Balance sufficient — ready for review/);
});

test('waiting and ready conditional approvals never ask reviewers to re-enter hours', () => {
  for (const requiredHours of [7.6, 3.25, null]) {
    for (const balanceSufficient of [true, false]) {
      const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
        workspace: workspace([person], [{ id: 'request', pendingBalance: true, requiredHours, balanceSufficient }]),
        personId: 'employee', requestId: 'request', busy: false, async onSaved() {},
      }));
      assert.doesNotMatch(html, /<form|<input|Save required hours|Paid hours required/);
      assert.match(html, requiredHours == null ? /Check balance — refresh the request/ : balanceSufficient ? /Balance sufficient — ready for review/ : /Waiting for enough leave/);
    }
  }
});

test('administrator can review payroll rows that have no employee match', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.LeavePriorityControls, {
    workspace: { ...workspace([]), canManageBalances: true, payrollImports: [{ id: 'import', employeeName: 'Unmatched Test Employee', company: 'mam', annualHours: 10, sickHours: 20, asOf: '2026-09-10', status: 'unmatched', linkedName: null, sourceFile: 'synthetic.xlsx' }] },
    busy: false, onRequest() {}, async onSaved() {},
  }));
  assert.match(html, /Payroll records · 1/);
  assert.match(html, /Employee match required/);
  assert.match(html, /Annual: 10 hours · Sick: 20 hours/);
});


test('actual administrator gets policy and audited day reconciliation controls', () => {
  const p = { ...person, accrualStatus: 'current', accrualPolicy: { weeklyHours: 38, annualWeeks: 4, personalWeeks: 2, enabled: true, shiftworker: false, note: 'Synthetic policy note' } };
  const html = renderToStaticMarkup(createElement(loaded.exports.LeavePriorityControls, {
    workspace: { ...workspace([p]), canManageBalances: true }, busy: false, onRequest() {}, async onSaved() {},
  }));
  assert.match(html, /38 ordinary hours\/week/);
  assert.match(html, /name="note"[^>]*value="Synthetic policy note"/);
  assert.match(html, /Save confirmed hours/);
  assert.match(html, /Changes apply from today/);
});

test('approval keeps sick balances private and does not round tiny debt to zero', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
    workspace: workspace([{ ...person, hours: -0.004, sickHours: 99, canViewSickBalance: false, accrualStatus: 'current', annualPayrollDate: '2026-09-10' }]),
    personId: 'employee', requestId: 'request', busy: false, async onSaved() {},
  }));
  assert.match(html, /−&lt;0.01/);
  assert.doesNotMatch(html, /Sick leave|99|2026-09-10|automatic accrual/);
});

const { approvalRequestHours, approvalBalanceCoverage } = resolveImport('@/lib/leave-priority');
test('request balance is collapsed by default with the calculator inside one native disclosure', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance, {
    workspace: workspace([person]), personId: 'employee', self: true, requestedHours: 7.6,
  }));
  assert.match(html, /^<details[^>]*><summary[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*\bopen|Banked hours only|Future accrual is not included/);
  const summary = html.match(/<summary[^>]*>(.*?)<\/summary>/s)[1];
  assert.match(summary, /Annual leave balance/);
  assert.doesNotMatch(summary, /Current Xero|This request uses|Remaining after/);
  assert.ok(html.indexOf('Current Xero balance') > html.indexOf('</summary>'));
  assert.match(html, /This request uses/);
});

test('collapsed balance shows available hours and safe loading/unavailable states', () => {
  for (const [projection, loading, expected] of [
    [{status:'banked_only', availableHours:46.69}, false, '46.69 hours'],
    [{status:'banked_only', availableHours:1}, false, '1 hour'],
    [{status:'banked_only', availableHours:0}, false, '0 hours'],
    [{status:'banked_only', availableHours:-2.5}, false, '-2.5 hours'],
    [null, false, 'Unavailable'],
    [{status:'banked_only', availableHours:99}, true, 'Calculating…'],
  ]) {
    const html = renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance, {
      workspace:workspace([{...person, annualAvailableHours:100}]),personId:'employee',projection,loading,
    }));
    const summary = html.match(/<summary[^>]*>(.*?)<\/summary>/s)[1];
    assert.ok(summary.includes(`Annual leave balance: <span${expected.startsWith('-') ? ' data-negative="true"' : ''}>${expected}</span>`));
    assert.doesNotMatch(summary, /100 hours|99 hours/);
  }
});

test('projected request card explains cutoff, formula and signed remaining amount', () => {
  const html=renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance, {
    workspace:workspace([person]),personId:'employee',requestedHours:15.2,
    projection:{status:'projected',projectedDate:'2026-10-12',fromDate:'2026-10-03',throughDate:'2026-10-11',
      payrollDate:'2026-10-02',payrollHours:5,approvedHours:0,accruedHours:38*4/52,otherTakenHours:0,availableHours:5+38*4/52,
      terms:[{fromDate:'2026-10-03',throughDate:'2026-10-11',weeklyHours:38,weekdays:[1,2,3,4,5],annualWeeks:4,eligibleHours:38,accruedHours:38*4/52}]},
  }));
  for (const text of ['Projected available on 12 Oct 2026','Accrual stops on 11 Oct 2026','How this is calculated','38 eligible hours × 4 annual-leave weeks ÷ 52','This request uses','Remaining after this request']) assert.ok(html.includes(text),text);
  assert.match(html,/data-negative="true">-7.28 /);
  assert.match(html.match(/<summary[^>]*>(.*?)<\/summary>/s)[1], /Annual leave balance: <span>7.92 hours<\/span>/);
  assert.doesNotMatch(html,/Sick leave/);
});

test('loading and unavailable projections never reuse the previous banked amount as a forecast', () => {
  const html=renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance, {
    workspace:workspace([{...person,annualAvailableHours:99}]),personId:'employee',requestedHours:7.6,projection:null,loading:true,
  }));
  assert.ok(html.includes('Calculating projected balance'));
  assert.ok(html.includes('Unavailable'));
  assert.doesNotMatch(html,/>99 /);
});
test('approval hours use the full-time 7.6-hour snapshot and retain recorded hourly requests', () => {
  assert.equal(approvalRequestHours({ days: 2, fullDayHours: 7.6 }), 15.2);
  assert.equal(approvalRequestHours({ days: 2, fullDayHours: 7.6, hours: 3.25 }), 3.25);
  assert.equal(approvalRequestHours({ days: 2 }), 15, 'payloads without duration metadata retain the staged fallback');
  assert.equal(approvalRequestHours({ days: 0 }), null);
  assert.equal(approvalRequestHours({ days: 2, hours: NaN }), null);
});
test('approval quantity uses canonical metadata and keeps unknown quantities unavailable', () => {
  assert.equal(approvalRequestHours({ days: 1, fullDayHours: 7.5 }, { requiredHours: 6 }), 6);
  assert.equal(approvalRequestHours({ days: 1, hours: 7.6 }, { requiredHours: 12.5 }), 12.5);
  for (const requiredHours of [null, undefined, NaN, Infinity, 0, -1]) {
    assert.equal(approvalRequestHours({ days: 1, hours: 7.6 }, { requiredHours }), null);
    assert.equal(approvalBalanceCoverage(person, 'Annual leave', 7.6, { requiredHours, pendingBalance: true, balanceSufficient: true }), 'Check balance');
  }
  assert.equal(approvalRequestHours({ days: 2 }, {}), 15);
  assert.equal(approvalRequestHours({ days: 2, hours: 3.25 }, {}), 3.25);
});

test('coverage compares full precision, respects visibility and review holds', () => {
  assert.equal(approvalBalanceCoverage({ ...person, hours: 15 }, 'Annual leave', 15), 'Enough balance');
  assert.equal(approvalBalanceCoverage({ ...person, hours: 30, annualAvailableHours: 14.9999 }, 'Annual leave', 15), 'Not enough balance');
  assert.equal(approvalBalanceCoverage({ ...person, hours: 30, annualAvailableHours: null }, 'Annual leave', 15), 'Check balance');
  assert.equal(approvalBalanceCoverage({ ...person, hours: 14.9999 }, 'Annual leave', 15), 'Not enough balance');
  assert.equal(approvalBalanceCoverage({ ...person, canViewSickBalance: true, sickHours: 30, sickAvailableHours: null }, 'Sick leave', 15), 'Check balance');
  assert.equal(approvalBalanceCoverage({ ...person, accrualStatus: 'needs_review' }, 'Annual leave', 15), 'Check balance');
  assert.equal(approvalBalanceCoverage({ ...person, hours: null }, 'Annual leave', 15), 'Check balance');
  assert.equal(approvalBalanceCoverage(person, 'Sick leave', 15), null);
  assert.equal(approvalBalanceCoverage(person, 'Unpaid leave', 15), null);
});
test('duration pill reports the requested balance, including sick leave', () => {
  for (const [leaveType, sickHours, expected] of [['Annual leave', 0, 'Enough balance'], ['Sick leave', 14, 'Not enough balance'], ['Sick leave', 15, 'Enough balance']]) {
    const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalBalancePill, {
      workspace: workspace([{ ...person, canViewSickBalance: true, sickHours }]),
      personId: 'employee', requestId: 'request', leaveType, requiredHours: 15, busy: false, async onSaved() {},
    }));
    assert.equal((html.match(/data-sufficient=/g) ?? []).length, 1);
    assert.ok(html.includes(expected));
    assert.ok(html.includes(`data-sufficient="${expected === 'Enough balance'}"`));
  }
});

test('annual balance appears in the request context for the authorised target only', () => {
  const props = {workspace:{...workspace([{...person,annualPayrollHours:60,annualApprovedHours:7.6,annualAvailableHours:52.4,accrualStatus:'needs_review'}]),canManageBalances:true},personId:'employee'};
  const html=renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance,{workspace:props.workspace,personId:'employee',self:true}));
  assert.match(html,/Annual leave balance/);
  assert.match(html,/<strong>60 <span>hours<\/span><\/strong>/);
  assert.match(html,/Projection unavailable/);
  assert.doesNotMatch(html,/Balance needs checking/);
  assert.doesNotMatch(html,/Edit annual|Edit sick|Accrual settings/);
  assert.equal(renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance,{workspace:props.workspace,personId:'different',self:true})), '');
});

test('annual request context names an unavailable balance instead of hiding or inventing zero', () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.LeaveRequestBalance, {
    workspace: workspace([{ ...person, hours: null, accrualStatus: 'needs_review' }]),
    personId: 'employee',
    self: true,
  }));
  assert.match(html, /Annual leave balance/);
  assert.match(html, /Unavailable/);
  assert.match(html, /Projection unavailable/);
  assert.doesNotMatch(html, /<strong>0<\/strong>/);
});

test('request and approval cards preserve negative payroll and available values', () => {
  const data = workspace([{...person, annualPayrollHours:-2, annualApprovedHours:7.6, annualAvailableHours:-9.6}]);
  for (const component of [loaded.exports.LeaveRequestBalance, loaded.exports.ApprovalLeaveBalances]) {
    const html=renderToStaticMarkup(createElement(component,{workspace:data, personId:'employee', requestedHours:7.6}));
    assert.match(html, /data-negative="true">-2 /);
    assert.match(html, /data-negative="true">-9.6 /);
    if (component===loaded.exports.LeaveRequestBalance) {
      assert.match(html,/This request uses/);
      assert.match(html,/data-negative="true">-17.2 /);
    }
  }
});


test('payroll availability permits approval despite a legacy accrual review flag', () => {
  const payrollPerson = { ...person, accrualStatus: 'needs_review',
    annualPayrollHours: 48, annualApprovedHours: 15.2, annualAvailableHours: 32.8,
    canViewSickBalance: true, sickPayrollHours: 12, sickApprovedHours: 0, sickAvailableHours: 12,
  };
  assert.equal(approvalBalanceCoverage(payrollPerson, 'Annual leave', 7.6), 'Enough balance');
  assert.equal(approvalBalanceCoverage(payrollPerson, 'Annual leave', 38), 'Not enough balance');
  assert.equal(approvalBalanceCoverage(payrollPerson, 'Sick leave', 7.6), 'Enough balance');
  assert.equal(approvalBalanceCoverage(payrollPerson, "Carer's leave", 15.2), 'Not enough balance');
  assert.equal(approvalBalanceCoverage({...payrollPerson, annualAvailableHours:null}, 'Annual leave', 7.6), 'Check balance');
  assert.equal(approvalBalanceCoverage({...payrollPerson, annualAvailableHours:NaN}, 'Annual leave', 7.6), 'Check balance');
  assert.equal(approvalBalanceCoverage({...payrollPerson, annualAvailableHours:0}, 'Annual leave', 7.6), 'Not enough balance');
  const html = renderToStaticMarkup(createElement(loaded.exports.ApprovalLeaveBalances, {
    workspace: workspace([payrollPerson]), personId:'employee', requestId:'request', busy:false, async onSaved() {},
  }));
  assert.match(html, /32.8/);
  assert.doesNotMatch(html, /Balance needs checking|Ask HR to confirm/);
});
