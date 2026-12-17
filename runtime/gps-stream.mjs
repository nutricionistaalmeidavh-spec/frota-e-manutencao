// WebSocket wakes the durable REST consumer. After disconnect the cursor is replayed.
export function watchStream(
  getConfig,
  wake,
  {
    fetchImpl = fetch,
    open = async (url, options) => {
      const { default: WebSocket } = await import('ws');
      return new WebSocket(url, options);
    },
  } = {},
) {
  let stopped = false,
    ws,
    retry,
    failures = 0,
    pulse;
  function schedule() {
    clearTimeout(retry);
    if (!stopped) retry = setTimeout(connect, Math.min(60000, 1000 * 2 ** Math.min(failures++, 6)));
  }
  async function connect() {
    try {
      const { token } = await getConfig();
      if (!token) throw Error();
      const session = await fetchImpl('http://127.0.0.1:8082/api/session?' + new URLSearchParams({ token }), {
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      const cookie = session.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      if (!session.ok || !cookie || stopped) throw Error();
      const user = await session.json();
      if (user.administrator !== false || user.limitCommands !== true) throw Error();
      ws = await open('ws://127.0.0.1:8082/api/socket', {
        headers: { Cookie: cookie },
        handshakeTimeout: 8000,
        maxPayload: 4194304,
      });
      ws.on('error', () => ws.terminate());
      ws.on('close', schedule);
      ws.on('open', () => {
        failures = 0;
        wake();
      });
      ws.on('message', () => {
        if (!pulse && !stopped)
          pulse = setTimeout(() => {
            pulse = null;
            wake();
          }, 500);
      });
      if (stopped) ws.terminate();
    } catch {
      schedule();
    }
  }
  void connect();
  return () => {
    stopped = true;
    clearTimeout(pulse);
    clearTimeout(retry);
    ws?.terminate();
  };
}
