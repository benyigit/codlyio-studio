export function canManageWorkspaceRole(role) {
  return role === "owner" || role === "admin";
}

export function workspaceRoleLabel(role) {
  if (role === "owner") return "Owner";
  if (role === "admin") return "Admin";
  return "Member";
}

export function availableWorkspaceSettings(tabs, role, signedIn) {
  return signedIn && !canManageWorkspaceRole(role)
    ? tabs.filter(tab => tab === "General" || tab === "Plan" || tab === "Office memory")
    : [...tabs];
}

export function availableEmployeeProfileTabs(role, signedIn) {
  return signedIn && !canManageWorkspaceRole(role)
    ? ["overview", "messages"]
    : ["overview", "messages", "configuration"];
}
