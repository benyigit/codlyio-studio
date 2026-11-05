import test from 'node:test';
import assert from 'node:assert/strict';
import {availableEmployeeProfileTabs,availableWorkspaceSettings,canManageWorkspaceRole} from '../workspace-permissions.js';

test('workspace roles expose management controls only to owners and admins',()=>{
  assert.equal(canManageWorkspaceRole('owner'),true);
  assert.equal(canManageWorkspaceRole('admin'),true);
  assert.equal(canManageWorkspaceRole('member'),false);
  assert.equal(canManageWorkspaceRole(undefined),false);
  const settings=['General','Language & market','Brand','Autonomy & policies','Keys','Budgets','Plan','Emergency stop'];
  assert.deepEqual(availableWorkspaceSettings(settings,'member',true),['General','Plan']);
  assert.deepEqual(availableEmployeeProfileTabs('member',true),['overview','messages']);
  assert.deepEqual(availableEmployeeProfileTabs('admin',true),['overview','messages','configuration']);
  assert.deepEqual(availableWorkspaceSettings(settings,undefined,false),settings);
});
