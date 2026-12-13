const PAGE_SIZE = 100;

// Realtime events only wake the reader. The ordered RPC is the delivery source.
export function openWorkspaceEventFeed(client, workspaceId, { after = "0", apply, onError = () => {} }) {
  let cursor = String(after);
  if (!/^\d{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n) {
    throw new TypeError("Invalid event sequence");
  }
  cursor = String(BigInt(cursor));

  let closed = false;
  let pending = false;
  let reading = false;

  async function wake() {
    if (closed) return;
    pending = true;
    if (reading) return;
    reading = true;
    try {
      while (pending && !closed) {
        pending = false;
        const { data, error } = await client.rpc("workspace_events_since", {
          target_workspace_id: workspaceId, after_sequence: cursor, page_size: PAGE_SIZE
        });
        if (closed) return;
        if (error) throw error;
        const rows = data || [];
        if (!rows.length) continue;
        let next = BigInt(cursor);
        for (const event of rows) {
          if (BigInt(event.sequence) !== ++next) throw new Error("Workspace event sequence is incomplete");
        }
        await apply(rows, String(next));
        if (closed) return;
        cursor = String(next);
        pending ||= rows.length === PAGE_SIZE;
      }
    } catch (error) {
      if (!closed) onError(error);
    } finally {
      reading = false;
    }
  }

  const channel = client.channel("workspace-events-" + workspaceId)
    .on("postgres_changes", {
      event: "INSERT", schema: "public", table: "workspace_events", filter: "workspace_id=eq." + workspaceId
    }, wake)
    .subscribe(status => { if (status === "SUBSCRIBED") void wake(); });
  void wake();

  return {
    refresh: wake,
    get cursor() { return cursor; },
    unsubscribe() {
      if (closed) return;
      closed = true;
      return client.removeChannel(channel);
    }
  };
}
