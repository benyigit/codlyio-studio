export function createWorkspaceStore(config, sdk = window.supabase) {
  if (!sdk || typeof sdk.createClient !== "function") {
    throw new Error("Supabase client could not be loaded.");
  }

  const client = sdk.createClient(config.url, config.publishableKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true
    }
  });

  async function unwrap(request) {
    const result = await request;
    if (result.error) throw result.error;
    return result.data;
  }

  const revisions = Object.create(null);
  let storageMode = "workspace";

  async function loadLegacySnapshot() {
    const data = await unwrap(client.from("workspace_snapshots").select("data, revision").maybeSingle());
    storageMode = "legacy";
    return data ? { data: data.data, revision: Number(data.revision), revisions: {} } : null;
  }

  async function loadWorkspaceSnapshots(preferredWorkspaceId) {
    const auth = await unwrap(client.auth.getUser());
    if (!auth.user) throw new Error("Sign in before loading workspace data.");
    const meta = await unwrap(client.from("workspaces").select("id,name,owner_user_id,legacy_id,composio_scope_id").order("created_at", { ascending: true }));
    if (!meta.length) return null;
    const ids = meta.map(row => row.id);
    const [docs, memberships] = await Promise.all([
      unwrap(client.from("workspace_snapshots").select("workspace_id,data,revision").in("workspace_id", ids)),
      unwrap(client.from("workspace_members").select("workspace_id,role").eq("user_id", auth.user.id))
    ]);
    const docsById = new Map(docs.map(row => [row.workspace_id, row]));
    const rolesById = new Map(memberships.map(row => [row.workspace_id, row.role]));
    const legacyIdMap = Object.create(null);
    const workspaces = meta.map(row => {
      const doc = docsById.get(row.id);
      if (row.owner_user_id === auth.user.id) legacyIdMap[row.legacy_id] = row.id;
      if (doc) revisions[row.id] = Number(doc.revision);
      return {
        id: row.id,
        name: row.name,
        role: rolesById.get(row.id) || "member",
        ownerUserId: row.owner_user_id,
        legacyId: row.legacy_id,
        composioScopeId: row.composio_scope_id,
        data: doc?.data || {}
      };
    });
    if (!workspaces.length) return null;
    const activeWorkspaceId = legacyIdMap[preferredWorkspaceId] ||
      (workspaces.some(workspace => workspace.id === preferredWorkspaceId) ? preferredWorkspaceId : workspaces[0].id);
    storageMode = "workspace";
    return {
      data: { workspaces, activeWorkspaceId },
      revision: Number(revisions[activeWorkspaceId]),
      revisions: { ...revisions },
      legacyIdMap,
      activeWorkspaceId
    };
  }

  return {
    async getSession() {
      const data = await unwrap(client.auth.getSession());
      return data.session;
    },
    onAuthStateChange(callback) {
      const result = client.auth.onAuthStateChange((_event, session) => {
        callback(session ? session.user : null, _event);
      });
      return result.data.subscription;
    },
    async signIn(email, password) {
      return unwrap(client.auth.signInWithPassword({ email, password }));
    },
    async signInWithOAuth(provider, redirectTo = new URL("/office", window.location.origin).toString()) {
      return unwrap(client.auth.signInWithOAuth({
        provider,
        options: { redirectTo }
      }));
    },
    async signUp(email, password, redirectTo = new URL("/office", window.location.origin).toString()) {
      return unwrap(client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } }));
    },
    async resetPassword(email, redirectTo = new URL("/office", window.location.origin).toString()) {
      return unwrap(client.auth.resetPasswordForEmail(email, { redirectTo }));
    },
    async resendConfirmation(email, redirectTo = new URL("/office", window.location.origin).toString()) {
      return unwrap(client.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } }));
    },
    async updatePassword(password) { return unwrap(client.auth.updateUser({ password })); },
    async signOut() {
      return unwrap(client.auth.signOut());
    },
    async loadSnapshot(preferredWorkspaceId) {
      try {
        return await loadWorkspaceSnapshots(preferredWorkspaceId);
      } catch (error) {
        if (error?.code === "PGRST205" || error?.code === "42P01" || /could not find the table|relation .* does not exist/i.test(error.message || "")) {
          return loadLegacySnapshot();
        }
        throw error;
      }
    },
    subscribeSnapshot(workspaceId, callback, legacyUserId) {
      const channel = client.channel("workspace-snapshot-" + workspaceId)
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "workspace_snapshots",
          filter: storageMode === "legacy" ? "user_id=eq." + legacyUserId : "workspace_id=eq." + workspaceId
        }, (payload) => {
          if (payload.new && payload.new.data) {
            const revision = Number(payload.new.revision);
            let data = payload.new.data;
            if (storageMode === "legacy") data = data.workspaces?.find(workspace => workspace.id === workspaceId)?.data || data;
            else revisions[workspaceId] = revision;
            callback({ data, revision });
          }
        })
        .subscribe();
      return { unsubscribe: () => client.removeChannel(channel) };
    },
    revisionFor(workspaceId) { return Number(revisions[workspaceId]) || null; },
    async saveSnapshot(snapshot, expectedUserId, expectedRevision) {
      const auth = await unwrap(client.auth.getUser());
      if (!auth.user) throw new Error("Sign in before saving workspace data.");
      if (expectedUserId && auth.user.id !== expectedUserId) {
        throw new Error("The signed-in account changed before workspace sync completed.");
      }
      if (storageMode === "legacy") {
        if (expectedRevision == null) {
          await unwrap(client.from("workspace_snapshots").insert({ user_id: auth.user.id, data: snapshot, revision: 1 }));
          return 1;
        }
        const row = await unwrap(client.from("workspace_snapshots").update({ data: snapshot, revision: expectedRevision + 1, updated_at: new Date().toISOString() }).eq("user_id", auth.user.id).eq("revision", expectedRevision).select("revision").maybeSingle());
        if (!row) throw Object.assign(new Error("This workspace changed on another device. Reload it before saving more changes."), { code: "WORKSPACE_CONFLICT" });
        return Number(row.revision);
      }
      const workspaceId = snapshot.activeWorkspaceId;
      const workspace = (snapshot.workspaces || []).find(item => item.id === workspaceId);
      if (!workspace) throw new Error("Choose a workspace before saving.");
      const existing = await unwrap(client.from("workspaces").select("id").eq("id", workspaceId).maybeSingle());
      if (!existing) {
        await unwrap(client.from("workspaces").insert({
          id: workspace.id,
          owner_user_id: auth.user.id,
          legacy_id: workspace.id,
          composio_scope_id: workspace.id,
          name: String(workspace.name || "Workspace").trim().slice(0, 60) || "Workspace"
        }));
      }
      const data = workspace.data || {};
      let row;
      if (expectedRevision == null) {
        row = await unwrap(client.from("workspace_snapshots").insert({ workspace_id: workspaceId, data, revision: 1 }).select("revision").single());
      } else {
        row = await unwrap(client.from("workspace_snapshots").update({ data, revision: expectedRevision + 1, updated_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("revision", expectedRevision).select("revision").maybeSingle());
        if (!row) throw Object.assign(new Error("This workspace changed on another device. Reload it before saving more changes."), { code: "WORKSPACE_CONFLICT" });
      }
      revisions[workspaceId] = Number(row.revision);
      return Number(row.revision);
    },
    async createWorkspaceInvite(workspaceId, email, role, tokenHash) {
      return unwrap(client.rpc("create_workspace_invite", { target_workspace_id: workspaceId, invite_email: email, invite_role: role, supplied_token_hash: tokenHash }));
    },
    async acceptWorkspaceInvite(tokenHash) {
      return unwrap(client.rpc("accept_workspace_invite", { supplied_token_hash: tokenHash }));
    },
    async revokeWorkspaceInvite(inviteId) {
      return unwrap(client.rpc("revoke_workspace_invite", { target_invite_id: inviteId }));
    }
  };
}
