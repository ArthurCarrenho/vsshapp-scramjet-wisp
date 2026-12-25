import type {
  RawHeaders,
  TransferrableResponse,
  ProxyTransport,
} from "@mercuryworkshop/proxy-transports";
import LibcurlClient from "./main";
import type { CertificateReport, LibcurlClientOptions, LinkHealth, WispState } from "./main";

// vssh fork: the same transport, with libcurl running in a Worker.
//
// libcurl.js does TLS, HTTP/2 and decompression in software, and on the page's thread that work
// competes with the shell and with every proxied site, which share it: opening a news site spent
// seconds of that thread on it. LibcurlWorkerClient has the methods of LibcurlClient and hands each
// one to a Worker that loads this same bundle. Bodies come back as transferred streams.
//
// A page that cannot open the Worker (a CSP, a bundle from another origin) gets a LibcurlClient of
// its own on the first init(), behind the same methods.

const WORKER_NAME = "vssh-libcurl";

// Where this bundle is, read while its <script> runs (see WASM_PADRAO in main.ts).
const THIS_SCRIPT: string | undefined = (() => {
  try {
    return (globalThis as any).document?.currentScript?.src || undefined;
  } catch {
    return undefined;
  }
})();

type SerializedError = { name: string; message: string; wispReason?: number };

type ToWorker =
  | { type: "init"; id: number; options: LibcurlClientOptions }
  | { type: "request"; id: number; url: string; method: string; body: any; headers: [string, string][] }
  | { type: "abort"; id: number }
  | { type: "certificate"; id: number; url: string }
  | { type: "insecureHosts"; hosts: string[] }
  | { type: "connectTimeout"; ms: number | undefined }
  | { type: "closeSession" }
  | { type: "connect"; id: number; url: string; protocols: string[]; headers: [string, string][] }
  | { type: "send"; id: number; data: any }
  | { type: "close"; id: number; code: number; reason: string };

type FromWorker =
  | { type: "result"; id: number; value: any }
  | { type: "error"; id: number; error: SerializedError }
  | { type: "state"; connected: boolean; lastPacketAt: number | null; openStreams: number; health: LinkHealth }
  | { type: "open"; id: number; protocol: string; extensions: string }
  | { type: "message"; id: number; data: any }
  | { type: "closed"; id: number; code: number; reason: string }
  | { type: "failed"; id: number; error: string };

export type LibcurlWorkerClientOptions = LibcurlClientOptions & {
  // The URL of this bundle, for a page that did not load it with a <script>.
  script?: string;
};

type Socket = {
  onopen: (protocol: string, extensions: string) => void;
  onmessage: (data: Blob | ArrayBuffer | string) => void;
  onclose: (code: number, reason: string) => void;
  onerror: (error: string) => void;
};

function serialize(e: any): SerializedError {
  return {
    name: String(e?.name || "Error"),
    message: String(e?.message ?? e),
    ...(typeof e?.wispReason === "number" ? { wispReason: e.wispReason } : {}),
  };
}

function deserialize(e: SerializedError): Error {
  if (e.name === "AbortError") return new DOMException(e.message, "AbortError");
  const error = e.name === "TypeError" ? new TypeError(e.message) : new Error(e.message);
  if (e.wispReason !== undefined) (error as any).wispReason = e.wispReason;
  return error;
}

// Both sides read the clock from the same origin: each realm's performance.now() starts when the
// realm does.
const clock = () => performance.timeOrigin + performance.now();

export class LibcurlWorkerClient implements ProxyTransport {
  ready = false;
  insecure?: boolean;
  // What the callers of LibcurlClient use of its session: closing it before a new init().
  session = {
    close: () => {
      if (this.inPage) this.inPage.session?.close?.();
      else this.post({ type: "closeSession" });
    },
  };

  private worker: Worker | null = null;
  // The transport of a page whose Worker never started.
  private inPage: LibcurlClient | null = null;
  // Whether the Worker ever answered: one that did and then died is opened again.
  private answered = false;
  private readonly script: string;
  private readonly options: LibcurlClientOptions;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private readonly sockets = new Map<number, Socket>();
  private nextId = 0;
  private insecureHosts: string[] = [];
  private connectTimeoutMs: number | undefined;
  private state: Extract<FromWorker, { type: "state" }> | null = null;

  constructor(options: LibcurlWorkerClientOptions) {
    const { script, ...rest } = options;
    const url = script ?? THIS_SCRIPT;
    if (!url) throw new TypeError("LibcurlWorkerClient: pass the `script` option with the URL of this bundle.");
    // The same checks on the options, before there is a Worker to fail in.
    new LibcurlClient(rest);
    this.script = url;
    this.insecure = options.insecure;
    this.connectTimeoutMs = options.connectTimeoutMs;
    // The Worker resolves a relative URL against its own script.
    this.options = {
      ...rest,
      wasm: new URL(options.wasm ?? "libcurl.wasm", options.wasm ? location.href : url).href,
    };
  }

  async init() {
    if (!this.inPage) {
      try {
        if (!this.worker) this.open();
        await this.call({ type: "init", options: this.options });
        this.ready = true;
        return;
      } catch (e) {
        // An answer that says no (a wasm that did not load) is the caller's to retry.
        if (this.answered) throw e;
        console.warn("libcurl: the transport worker did not start; running on the page.", e);
      }
      this.inPage = new LibcurlClient(this.options);
      this.inPage.setInsecureHosts(this.insecureHosts);
      this.inPage.setConnectTimeout(this.connectTimeoutMs);
    }
    await this.inPage.init();
    this.ready = true;
  }

  private open() {
    const worker = new Worker(this.script, { name: WORKER_NAME });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      this.answered = true;
      this.receive(data);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      // An exception that nobody caught leaves the Worker running, with every other request in it.
      // Only a script that never started or a wasm that trapped needs another Worker.
      if (this.answered && !/RuntimeError/.test(e.message)) {
        console.error("libcurl: uncaught in the transport worker:", e.message);
        return;
      }
      this.drop(worker, new Error(e.message || "the transport worker failed"));
    };
    this.worker = worker;
    this.post({ type: "insecureHosts", hosts: this.insecureHosts });
    this.post({ type: "connectTimeout", ms: this.connectTimeoutMs });
  }

  async meta() { }

  private post(message: ToWorker, transfer: Transferable[] = []) {
    this.worker?.postMessage(message, transfer);
  }

  private call(message: any, transfer: Transferable[] = []): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error("the transport worker is not running"));
      this.pending.set(id, { resolve, reject });
      try {
        this.post({ ...message, id }, transfer);
      } catch (e) {
        this.pending.delete(id);
        reject(e as Error);
      }
    });
  }

  // A Worker that died takes every request and socket with it. The next init() opens another.
  private drop(worker: Worker, reason: Error) {
    if (this.worker !== worker) return;
    worker.terminate();
    this.worker = null;
    this.ready = false;
    this.state = null;
    const pending = [...this.pending.values()];
    const sockets = [...this.sockets.values()];
    this.pending.clear();
    this.sockets.clear();
    for (const p of pending) p.reject(reason);
    for (const s of sockets) s.onclose(1006, "");
  }

  private receive(data: FromWorker) {
    switch (data.type) {
      case "result":
      case "error": {
        const p = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.type === "result") p?.resolve(data.value);
        else p?.reject(deserialize(data.error));
        return;
      }
      case "state":
        this.state = data;
        return;
      case "open":
        this.sockets.get(data.id)?.onopen(data.protocol, data.extensions);
        return;
      case "message":
        this.sockets.get(data.id)?.onmessage(data.data);
        return;
      case "failed":
        this.sockets.get(data.id)?.onerror(data.error);
        return;
      case "closed": {
        const s = this.sockets.get(data.id);
        this.sockets.delete(data.id);
        s?.onclose(data.code, data.reason);
        return;
      }
    }
  }

  setInsecureHosts(hosts: Iterable<string>) {
    this.insecureHosts = Array.from(hosts, String);
    this.inPage?.setInsecureHosts(this.insecureHosts);
    this.post({ type: "insecureHosts", hosts: this.insecureHosts });
  }

  setConnectTimeout(ms: number | undefined) {
    this.connectTimeoutMs = ms;
    this.inPage?.setConnectTimeout(ms);
    this.post({ type: "connectTimeout", ms });
  }

  certificateOf(url: string): Promise<CertificateReport> {
    if (this.inPage) return this.inPage.certificateOf(url);
    return this.call({ type: "certificate", url });
  }

  // The Worker says what changed at most every STATE_EVERY_MS, and the age of the last packet is
  // counted here, up to the moment of the question.
  wispState(): WispState {
    if (this.inPage) return this.inPage.wispState();
    const s = this.state;
    return {
      connected: !!s?.connected,
      lastPacketAgoMs: s?.lastPacketAt != null ? Math.max(0, Math.round(clock() - s.lastPacketAt)) : null,
      openStreams: s?.openStreams ?? 0,
    };
  }

  health(): LinkHealth {
    if (this.inPage) return this.inPage.health();
    return this.state?.health ?? { state: "unknown", handshakeMs: null, ttfbMs: null, failures: 0, samples: 0 };
  }

  async request(
    remote: URL,
    method: string,
    body: BodyInit | null,
    headers: RawHeaders,
    signal: AbortSignal | undefined
  ): Promise<TransferrableResponse> {
    if (this.inPage) return this.inPage.request(remote, method, body, headers, signal);
    if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    const list: [string, string][] = [];
    for (const [key, value] of headers) list.push([key, value]);
    let payload: any = body;
    const transfer: Transferable[] = [];
    if (body instanceof ReadableStream) transfer.push(body as unknown as Transferable);
    else if (body instanceof FormData || body instanceof URLSearchParams) {
      // Neither crosses to a Worker. The browser writes them as bytes, with their Content-Type.
      const written = new Response(body);
      const type = written.headers.get("content-type");
      if (type && !list.some(([k]) => k.toLowerCase() === "content-type")) list.push(["content-type", type]);
      payload = await written.arrayBuffer();
    }

    const id = this.nextId;
    const answer = this.call({ type: "request", url: remote.href, method, body: payload, headers: list }, transfer);
    if (!signal) return answer;
    // The signal also ends a body that is still arriving, so it is heard for as long as the caller
    // keeps it.
    signal.addEventListener("abort", () => this.post({ type: "abort", id }), { once: true });
    return answer;
  }

  connect(
    url: URL,
    protocols: string[],
    requestHeaders: RawHeaders,
    onopen: (protocol: string, extensions: string) => void,
    onmessage: (data: Blob | ArrayBuffer | string) => void,
    onclose: (code: number, reason: string) => void,
    onerror: (error: string) => void
  ): [(data: Blob | ArrayBuffer | string) => void, (code: number, reason: string) => void] {
    if (this.inPage)
      return this.inPage.connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
    const id = this.nextId++;
    const headers: [string, string][] = [];
    for (const [key, value] of requestHeaders) headers.push([key, value]);
    this.sockets.set(id, { onopen, onmessage, onclose, onerror });
    if (this.worker) this.post({ type: "connect", id, url: url.href, protocols: [...protocols], headers });
    else
      queueMicrotask(() => {
        this.sockets.delete(id);
        onerror("the transport worker is not running");
        onclose(1006, "");
      });
    return [
      (data) => this.post({ type: "send", id, data }),
      (code, reason) => this.post({ type: "close", id, code, reason }),
    ];
  }
}

// ─── the Worker's side ──────────────────────────────────────────────────────────────────────

const STATE_EVERY_MS = 500;
// How much of a body waits for the page before the download does.
const READ_AHEAD_BYTES = 1024 * 1024;

function serve() {
  const scope = globalThis as any;
  const post = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer);
  let client: LibcurlClient | null = null;
  let hosts: string[] = [];
  let timeout: number | undefined;
  const aborts = new Map<number, AbortController>();
  const sockets = new Map<number, [(data: any) => void, (code: number, reason: string) => void]>();

  let last = "";
  const report = () => {
    if (!client) return;
    const { connected, lastPacketAgoMs, openStreams } = client.wispState();
    const health = client.health();
    const lastPacketAt = lastPacketAgoMs === null ? null : Math.round(clock() - lastPacketAgoMs);
    // The age is rounded to the millisecond on each reading, and one of difference is no news.
    const now = JSON.stringify([connected, lastPacketAt === null ? null : Math.round(lastPacketAt / 50), openStreams, health]);
    if (now === last) return;
    last = now;
    post({ type: "state", connected, lastPacketAt, openStreams, health });
  };
  setInterval(report, STATE_EVERY_MS);

  // The body of a request, on its way to the page. Each chunk costs the page's thread a turn, so
  // what arrives while the page is busy goes as one chunk when it asks for more.
  //
  // The controller of a request stays while its body arrives, so that an abort ends the download.
  const untilEnd = (id: number, body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> => {
    const reader = body.getReader();
    let chunks: Uint8Array[] = [];
    let size = 0;
    let end: { error?: unknown } | null = null;
    let arrived = null as (() => void) | null;
    let taken = null as (() => void) | null;
    (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          size += value.byteLength;
          arrived?.();
          if (size >= READ_AHEAD_BYTES) await new Promise<void>((ok) => (taken = ok));
        }
        end = {};
      } catch (error) {
        end = { error };
      }
      aborts.delete(id);
      arrived?.();
    })();
    return new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          if (!size && !end) await new Promise<void>((ok) => (arrived = ok));
          arrived = null;
          if (size) {
            const all = chunks.length === 1 ? chunks[0] : new Uint8Array(size);
            if (chunks.length > 1) {
              let at = 0;
              for (const c of chunks) {
                all.set(c, at);
                at += c.byteLength;
              }
            }
            chunks = [];
            size = 0;
            taken?.();
            taken = null;
            controller.enqueue(all);
          } else if (end && "error" in end) throw end.error;
          else controller.close();
        },
        cancel(reason) {
          aborts.delete(id);
          taken?.();
          return reader.cancel(reason);
        },
      },
      { highWaterMark: 0 }
    );
  };

  const handle = async (m: ToWorker) => {
    switch (m.type) {
      case "init":
        client ??= new LibcurlClient(m.options);
        client.setInsecureHosts(hosts);
        if (timeout !== undefined) client.setConnectTimeout(timeout);
        await client.init();
        report();
        return post({ type: "result", id: m.id, value: null });
      case "insecureHosts":
        hosts = m.hosts;
        client?.setInsecureHosts(hosts);
        return;
      case "connectTimeout":
        timeout = m.ms;
        client?.setConnectTimeout(m.ms);
        return;
      case "closeSession":
        client?.session?.close?.();
        return;
      case "certificate":
        return post({ type: "result", id: m.id, value: await client!.certificateOf(m.url) });
      case "request": {
        const abort = new AbortController();
        aborts.set(m.id, abort);
        try {
          const r = await client!.request(new URL(m.url), m.method, m.body, m.headers, abort.signal);
          if (!(r.body instanceof ReadableStream)) {
            aborts.delete(m.id);
            return post({ type: "result", id: m.id, value: r });
          }
          const body = untilEnd(m.id, r.body);
          return post({ type: "result", id: m.id, value: { ...r, body } }, [body as unknown as Transferable]);
        } catch (e) {
          aborts.delete(m.id);
          throw e;
        }
      }
      case "abort":
        aborts.get(m.id)?.abort();
        aborts.delete(m.id);
        return;
      case "connect":
        sockets.set(
          m.id,
          client!.connect(
            new URL(m.url),
            m.protocols,
            m.headers,
            (protocol, extensions) => post({ type: "open", id: m.id, protocol, extensions }),
            (data) => post({ type: "message", id: m.id, data }, data instanceof ArrayBuffer ? [data] : []),
            (code, reason) => {
              sockets.delete(m.id);
              post({ type: "closed", id: m.id, code, reason });
            },
            (error) => post({ type: "failed", id: m.id, error })
          )
        );
        return;
      case "send":
        sockets.get(m.id)?.[0](m.data);
        return;
      case "close":
        sockets.get(m.id)?.[1](m.code, m.reason);
        return;
    }
  };

  scope.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    try {
      await handle(data);
    } catch (e: any) {
      // Who receives a failure asks wispState() next, to tell a dead link from a dead site.
      report();
      if (data.type === "connect") {
        post({ type: "failed", id: data.id, error: String(e?.message ?? e) });
        post({ type: "closed", id: data.id, code: 1006, reason: "" });
      } else if ("id" in data && data.type !== "send" && data.type !== "close")
        post({ type: "error", id: data.id, error: serialize(e) });
    }
  };
}

if (
  typeof (globalThis as any).importScripts === "function" &&
  typeof (globalThis as any).document === "undefined" &&
  (globalThis as any).name === WORKER_NAME
)
  serve();
