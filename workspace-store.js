import { openWorkspaceEventFeed } from "./workspace-events.js";

export async function getSocialLoginProviders(config, fetcher=fetch) {
  try {
    const url = new URL(config.supabaseUrl);
    const response = await fetcher(new URL('/auth/v1/settings', url), {
      headers:{apikey:config.supabasePublishableKey}, credentials:'omit',
      redirect:'error', signal:AbortSignal.timeout(4000)
    });
    if (!response.ok) return [];
    const settings = await response.json();
    return ['google', 'apple', 'github'].filter(id => settings.external?.[id] === true);
  } catch { return []; }
}

export function mergeRunStates(data, runRows, snapshotUpdatedAt) {
  if (!data || !Array.isArray(runRows) || !runRows.length) return data;
  const copy = JSON.parse(JSON.stringify(data));
  copy.goals = Array.isArray(copy.goals) ? copy.goals : [];
  copy.tasks = Array.isArray(copy.tasks) ? copy.tasks : [];
  for (const row of [...runRows].reverse()) {
    if (!row?.state || row.state.id !== row.run_id) continue;
    const newRoutine = row.state.workflowId && !copy.goals.some(goal => goal.id === row.run_id);
    if (!newRoutine && Date.parse(row.updated_at) <= Date.parse(snapshotUpdatedAt)) continue;
    const goal = row.state;
    const index = copy.goals.findIndex(item => item.id === row.run_id);
    if (index < 0) copy.goals.unshift(goal);
    else copy.goals[index] = goal;
    const taskIds = new Set((goal.tasks || []).map(task => task.id));
    copy.tasks = copy.tasks.filter(task => !taskIds.has(task.id));
    copy.tasks.unshift(...(goal.tasks || []));
  }
  return copy;
}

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
      unwrap(client.from("workspace_snapshots").select("workspace_id,data,revision,updated_at").in("workspace_id", ids)),
      unwrap(client.from("workspace_members").select("workspace_id,role").eq("user_id", auth.user.id))
    ]);
    let runsByWorkspace = new Map();
    try {
      const runRows = await unwrap(client.from("workspace_runs").select("workspace_id,run_id,state,updated_at").in("workspace_id", ids).order("updated_at", { ascending: false }).limit(100));
      runsByWorkspace = new Map();
      for (const row of runRows) {
        const rows = runsByWorkspace.get(row.workspace_id) || [];
        rows.push(row);
        runsByWorkspace.set(row.workspace_id, rows);
      }
    } catch (error) {
      if (!(error?.code === "PGRST205" || error?.code === "42P01" || /could not find the table|relation .*workspace_runs/i.test(error.message || ""))) throw error;
    }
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
        data: mergeRunStates(doc?.data || {}, runsByWorkspace.get(row.id), doc?.updated_at || "1970-01-01T00:00:00.000Z")
      };
    });
    if (!workspaces.length) return null;
    const activeWorkspaceId = legacyIdMap[preferredWorkspaceId] ||
      (workspaces.some(workspace => workspace.id === preferredWorkspaceId) ? preferredWorkspaceId : workspaces[0].id);
    storageMode = "workspace";
    return {
      data: { workspaces, activeWorkspaceId },
      revision: Number(revisions[activeWorkspaceId]) || null,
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
    get legacy() { return storageMode === "legacy"; },
    async eventState(id, rows, known) {
      const page = await unwrap(client.rpc("workspace_event_state", {
        target_workspace_id: id, after_sequence: String(BigInt(rows[0].sequence)-1n),
        through_sequence: rows.at(-1).sequence, known_revision: known
      }));
      if (!page || page.revision < known) throw new Error("Workspace state unavailable");
      return page;
    },
    acceptRevision(id, revision) { revisions[id] = revision; },
    mergeRunStates,
    subscribeWorkspaceEvents(workspaceId, options) {
      return openWorkspaceEventFeed(client, workspaceId, options);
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
    async modelBudgetUsage(workspaceId,days) {
      const {data,error} = await client.rpc("workspace_model_budget_usage",{target_workspace_id:workspaceId,lookback_days:days});
      if (error) throw error;
      return data;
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
      try {
        const revision = await unwrap(client.rpc("save_workspace_snapshot", {
          target_workspace_id: workspaceId,
          expected_revision: expectedRevision,
          snapshot: data
        }));
        revisions[workspaceId] = Number(revision);
        return Number(revision);
      } catch (error) {
        if (error?.code === "40001") {
          throw Object.assign(new Error("This workspace changed on another device. Reload it before saving more changes."), { code: "WORKSPACE_CONFLICT" });
        }
        throw error;
      }
    },
    async createWorkspaceInvite(workspaceId, email, role, tokenHash) {
      return unwrap(client.rpc("create_workspace_invite", { target_workspace_id: workspaceId, invite_email: email, invite_role: role, supplied_token_hash: tokenHash }));
    },
    async acceptWorkspaceInvite(tokenHash) {
      return unwrap(client.rpc("accept_workspace_invite", { supplied_token_hash: tokenHash }));
    },
    async revokeWorkspaceInvite(inviteId) {
      return unwrap(client.rpc("revoke_workspace_invite", { target_invite_id: inviteId }));
    },
    async listWorkspaceMembers(workspaceId) {
      return unwrap(client.rpc("list_workspace_members", { target_workspace_id: workspaceId }));
    },
    async listWorkspaceInvites(workspaceId) {
      return unwrap(client.rpc("list_workspace_invites", { target_workspace_id: workspaceId }));
    },
    async removeWorkspaceMember(workspaceId, userId) {
      return unwrap(client.rpc("remove_workspace_member", { target_workspace_id: workspaceId, target_user_id: userId }));
    },
    async claimWorkspaceRun(workspaceId, runId, state, leaseToken) {
      return unwrap(client.rpc("claim_workspace_run", { target_workspace_id: workspaceId, target_run_id: runId, initial_state: state, supplied_lease_token: leaseToken }));
    },
    async checkpointWorkspaceRun(workspaceId, runId, leaseToken, eventKey, eventType, payload, state) {
      return unwrap(client.rpc("checkpoint_workspace_run", { target_workspace_id: workspaceId, target_run_id: runId, supplied_lease_token: leaseToken, event_key_value: eventKey, event_type_value: eventType, event_payload: payload || {}, run_state: state }));
    },
    async renewWorkspaceRunLease(workspaceId, runId, leaseToken) {
      return unwrap(client.rpc("renew_workspace_run_lease", { target_workspace_id: workspaceId, target_run_id: runId, supplied_lease_token: leaseToken }));
    },
    async releaseWorkspaceRun(workspaceId, runId, leaseToken, eventKey) {
      return unwrap(client.rpc("release_workspace_run", { target_workspace_id: workspaceId, target_run_id: runId, supplied_lease_token: leaseToken, event_key_value: eventKey }));
    }
  };
}
