import assert from 'node:assert/strict';
import test from 'node:test';
import { draft, personId, loadActions } from './helpers/directory-action-harness.mjs';

const managerId = '10000000-0000-4000-8000-000000000002';
const teamManagerDefault = { status: 'valid', managerId, managerName: 'Synthetic Lead' };
for (const [company, teamName] of [['mam', 'Warehouse'], ['equipsy', 'Warehouse'], ['equipsy', 'Major']]) {
  test(`transfer to ${company} ${teamName} replaces previous manager`, async () => {
    const { actions, calls } = loadActions({ teamManagerDefault });
    const result = await actions.updateEmployeeDirectoryRecord({ ...draft, personId, company, teamName, personVersion: 1, detailVersion: 1 });
    assert.equal('error' in result, false);
    assert.deepEqual(calls.find(c => c.name === 'get_employee_team_manager_default')?.args, { p_company_key: company, p_team_name: company === 'equipsy' ? 'Equipsy' : teamName });
    assert.equal(calls.find(c => c.name.startsWith('update_employee_directory_record')).args.p_manager_id, managerId);
  });
  test(`creation in ${company} ${teamName} ignores a submitted override`, async () => {
    const { actions, calls } = loadActions({ teamManagerDefault });
    await actions.createEmployeeDirectoryRecord({ ...draft, company, teamName, managerId: personId });
    const saved = calls.find(c => c.name.startsWith('create_employee_directory_record')).args;
    assert.equal(saved.p_team_name, teamName);
    assert.equal(saved.p_manager_id, managerId);
  });
  test(`missing ${company} ${teamName} lead blocks creation`, async () => {
    const { actions, calls } = loadActions();
    assert.match((await actions.createEmployeeDirectoryRecord({ ...draft, company, teamName })).error, /Team Manager/);
    assert.ok(!calls.some(c => c.name.startsWith('create_')));
  });
}
