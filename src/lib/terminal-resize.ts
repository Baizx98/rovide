// Serialize resize RPCs and discard superseded sizes while a request is in flight.
export function latestResize(
  send: (session: string, cols: number, rows: number) => Promise<unknown>,
) {
  let pending: [string, number, number] | undefined,
    busy = false;
  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (pending) {
        const next = pending;
        pending = undefined;
        try {
          await send(...next);
        } catch {
          /* Closed PTYs may reject a pending resize. */
        }
      }
    } finally {
      busy = false;
    }
  }
  return (session: string, cols: number, rows: number) => {
    pending = [session, cols, rows];
    void drain();
  };
}
