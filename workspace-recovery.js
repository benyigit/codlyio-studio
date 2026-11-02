// Preserve both versions on a save conflict; never overwrite another device silently.
export function recoverAsCopies(remote, local, suffix = String(Date.now())) {
  const result=structuredClone(remote || {});
  result.workspaces=Array.isArray(result.workspaces)?result.workspaces:[];
  const locals=local.workspaces?.length?local.workspaces:[{id:'workspace-default',name:'Workspace',data:local}];
  for(const [index, workspace] of locals.entries()) {
    const existing=result.workspaces.find(item=>item.id===workspace.id);
    if(existing && JSON.stringify(existing.data)===JSON.stringify(workspace.data)) continue;
    if(!existing) { result.workspaces.push(structuredClone(workspace));if(local.activeWorkspaceId===workspace.id) result.activeWorkspaceId=workspace.id;continue; }
    const copy=structuredClone(workspace);
    copy.id='workspace-recovered-'+suffix+'-'+index;
    copy.name=workspace.name+' (recovered)';
    copy.data.settings={...copy.data.settings,workspaceName:copy.name};
    if(copy.data.workspaceProfile) copy.data.workspaceProfile.name=copy.name;
    result.workspaces.push(copy);
    if(local.activeWorkspaceId===workspace.id) result.activeWorkspaceId=copy.id;
  }
  return result;
}
