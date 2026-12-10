// Stand-ins for the catalogue downloader tests: responses built by hand, and a fetch that answers from a table. No network.
import type { FetchLike } from "@/server/catalogdb/fetch";

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** A 200 JSON response. `headers` add to or replace the defaults. */
export function jsonResponse(body: string | Uint8Array, headers: Record<string, string> = {}, status = 200): Response {
  return new Response(body as BodyInit, { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

export interface StreamProbe {
  cancelled: boolean;
  /** How many chunks the consumer pulled. */
  pulled: number;
}

/**
 * A response whose body is a stream the test controls: the given chunks, then either the end, or (`endless`) the same chunk
 * forever, or (`stallAfter`) a stream that stops delivering after that many chunks and never ends.
 */
export function streamResponse(
  chunks: Uint8Array[],
  opts: { headers?: Record<string, string>; status?: number; endless?: boolean; stallAfter?: number; delayMs?: number } = {},
): { res: Response; probe: StreamProbe } {
  const probe: StreamProbe = { cancelled: false, pulled: 0 };
  let i = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (opts.stallAfter !== undefined && i >= opts.stallAfter) return new Promise<void>(() => undefined);
        if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
        probe.pulled++;
        if (i < chunks.length) controller.enqueue(chunks[i++]);
        else if (opts.endless) controller.enqueue(chunks[chunks.length - 1]);
        else controller.close();
      },
      cancel() {
        probe.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const res = new Response(body, { status: opts.status ?? 200, headers: { "content-type": "application/json", ...opts.headers } });
  return { res, probe };
}

/** A fetch that answers from a table keyed by the full URL, records every request, and fails loudly on an unknown address. */
export function tableFetch(table: Record<string, () => Response | Promise<Response>>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchLike: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const answer = table[url];
    if (!answer) throw new Error(`no stand-in answer for ${url}`);
    return answer();
  };
  return { fetchLike, calls };
}

/** The request headers of a recorded call as a plain object. */
export const sent = (init: RequestInit): Record<string, string> => ({ ...(init.headers as Record<string, string>) });
