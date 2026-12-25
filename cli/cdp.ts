// Minimal Chrome DevTools Protocol client for the okidoki scripts.
//
// It drives the ALREADY RUNNING, logged-in Chrome from `chrome.ts` (port 9233),
// where the person passed Cloudflare and signed in. Nothing here solves
// challenges or types passwords: if the page is not logged in, the caller stops.
//
// No dependencies: WebSocket is global in Node 22+, the HTTP endpoints are fetch.

export const DEFAULT_PORT = Number(process.env.OKIDOKI_CDP_PORT ?? 9233);

type Target = { id: string; type: string; url: string; webSocketDebuggerUrl: string };
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };

export class Cdp {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Array<(params: any) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else p.resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }

  static async attach(wsUrl: string): Promise<Cdp> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error(`cannot open ${wsUrl}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method: string, fn: (params: any) => void): void {
    const list = this.listeners.get(method) ?? [];
    list.push(fn);
    this.listeners.set(method, list);
  }

  /** Run an expression in the page; awaits promises; returns the JSON value. */
  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(`page error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    }
    return r.result.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

async function http<T>(port: number, path: string, method = 'GET'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`http://127.0.0.1:${port}${path}`, { method });
  } catch {
    throw new Error(
      `Chrome is not listening on 127.0.0.1:${port}. Open it first: node cli/chrome.ts`,
    );
  }
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Open a new tab on `url` in the running browser and attach to it. Accepts JS dialogs. */
export async function openTab(url: string, port = DEFAULT_PORT): Promise<{ cdp: Cdp; targetId: string }> {
  const target = await http<Target>(port, `/json/new?${encodeURIComponent(url)}`, 'PUT');
  const cdp = await Cdp.attach(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  cdp.on('Page.javascriptDialogOpening', () => {
    void cdp.send('Page.handleJavaScriptDialog', { accept: true });
  });
  return { cdp, targetId: target.id };
}

export async function closeTab(targetId: string, port = DEFAULT_PORT): Promise<void> {
  await fetch(`http://127.0.0.1:${port}/json/close/${targetId}`).catch(() => undefined);
}

/** Cloudflare refused access: there is no box to tick, so the caller must stop, not wait or retry. */
export const BLOCKED_HINT =
  'Cloudflare has blocked this browser ("you have been blocked"). Do not retry: open okidoki.ee in your everyday browser; if it is blocked there too, write to okidoki support.';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll `check` until it returns a truthy value or the timeout runs out. */
export async function waitFor<T>(check: () => Promise<T>, what: string, timeoutMs = 30_000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await sleep(500);
  }
}
