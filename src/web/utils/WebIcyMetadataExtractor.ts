import type { IcyMetadataEvent } from "../../types/options";

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"];
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: false });

function looksLikeImageUrl(url: string): boolean {
  const clean = url.split("#")[0].split("?")[0].toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => clean.endsWith(ext));
}

export function parseIcyPayload(raw: string): IcyMetadataEvent | null {
  const trimmed = raw.replace(/\0+$/g, "").trim();
  if (!trimmed) {
    return null;
  }

  const fields = new Map<string, string>();
  const pattern = /([A-Za-z0-9_]+)='([^']*)';/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(trimmed)) !== null) {
    fields.set(match[1], match[2]);
  }

  const streamTitle = fields.get("StreamTitle");
  const streamUrl = fields.get("StreamUrl");

  let title: string | undefined;
  let artist: string | undefined;
  if (streamTitle) {
    const sep = streamTitle.indexOf(" - ");
    if (sep >= 0) {
      artist = streamTitle.slice(0, sep).trim() || undefined;
      title = streamTitle.slice(sep + 3).trim() || undefined;
    } else {
      title = streamTitle.trim() || undefined;
    }
  }

  const artwork = streamUrl && looksLikeImageUrl(streamUrl) ? streamUrl : undefined;

  if (!title && !artist && !streamUrl) {
    return null;
  }

  return {
    title,
    artist,
    artwork,
    url: streamUrl || undefined,
    raw: trimmed,
  };
}

/**
 * Pure byte-level ICY metadata deinterleaver handling arbitrary chunk boundaries.
 */
export class IcyByteDeinterleaver {
  private mode: "audio" | "length" | "metadata" = "audio";
  private audioRemaining: number;
  private metaRemaining = 0;
  private metaBuffer: number[] = [];

  constructor(
    private readonly metaint: number,
    private readonly onPayload: (raw: string) => void,
  ) {
    this.audioRemaining = metaint;
  }

  push(chunk: Uint8Array): void {
    let offset = 0;
    while (offset < chunk.length) {
      if (this.mode === "audio") {
        const skip = Math.min(this.audioRemaining, chunk.length - offset);
        offset += skip;
        this.audioRemaining -= skip;
        if (this.audioRemaining === 0) {
          this.mode = "length";
        }
      } else if (this.mode === "length") {
        const lengthByte = chunk[offset++];
        this.metaRemaining = lengthByte * 16;
        if (this.metaRemaining === 0) {
          this.audioRemaining = this.metaint;
          this.mode = "audio";
        } else {
          this.metaBuffer = [];
          this.mode = "metadata";
        }
      } else {
        const take = Math.min(this.metaRemaining, chunk.length - offset);
        for (let i = 0; i < take; i++) {
          this.metaBuffer.push(chunk[offset + i]);
        }
        offset += take;
        this.metaRemaining -= take;
        if (this.metaRemaining === 0) {
          const bytes = new Uint8Array(this.metaBuffer);
          const decoded = UTF8_DECODER.decode(bytes);
          this.onPayload(decoded);
          this.metaBuffer = [];
          this.audioRemaining = this.metaint;
          this.mode = "audio";
        }
      }
    }
  }
}

export class WebIcyMetadataExtractor {
  private controller: AbortController | null = null;
  private lastSignature: string | null = null;

  constructor(private onMetadata: (metadata: IcyMetadataEvent) => void) {}

  start(streamUrl: string): void {
    this.stop();
    if (!streamUrl || typeof window === "undefined" || !("fetch" in window)) {
      return;
    }

    const controller = new AbortController();
    this.controller = controller;
    const signal = controller.signal;

    fetch(streamUrl, {
      headers: { "Icy-MetaData": "1" },
      signal,
    })
      .then(async (response) => {
        const metaintStr = response.headers.get("icy-metaint");
        if (!response.ok || !metaintStr || !response.body) {
          return;
        }
        const metaint = parseInt(metaintStr, 10);
        if (!Number.isFinite(metaint) || metaint <= 0) {
          return;
        }

        const reader = response.body.getReader();
        const deinterleaver = new IcyByteDeinterleaver(metaint, (raw) => {
          const parsed = parseIcyPayload(raw);
          if (!parsed) {
            return;
          }
          const signature = parsed.raw ?? `${parsed.title ?? ""}|${parsed.artist ?? ""}`;
          if (signature === this.lastSignature) {
            return;
          }
          this.lastSignature = signature;
          this.onMetadata(parsed);
        });

        try {
          while (!signal.aborted) {
            const { done, value } = await reader.read();
            if (done || signal.aborted) {
              break;
            }
            if (value) {
              deinterleaver.push(value);
            }
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      })
      .catch(() => {
        // Fetch aborted or CORS prevented header access — ignore
      })
      .finally(() => {
        if (this.controller === controller) {
          this.controller = null;
        }
      });
  }

  stop(): void {
    if (this.controller) {
      this.controller.abort();
      this.controller = null;
    }
    this.lastSignature = null;
  }
}
