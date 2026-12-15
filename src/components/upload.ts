"use client";

import type { MediaDTO } from "@/lib/types";

async function measure(file: File): Promise<{ w?: number; h?: number; d?: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("image/")) {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { w: img.naturalWidth, h: img.naturalHeight };
    }
    return await new Promise((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => resolve({ w: v.videoWidth, h: v.videoHeight, d: v.duration });
      v.onerror = () => resolve({});
      v.src = url;
    });
  } catch {
    return {};
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// Pieces stay well under Traefik's 60 s request read timeout even on a slow phone connection.
const CHUNK = 8 * 1024 * 1024;

function putPiece(url: string, body: Blob, onProgress: (loaded: number) => void): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(xhr.responseText || "{}"); } catch { /* proxy error page */ }
      resolve({ status: xhr.status, data });
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(body);
  });
}

/** Upload one file in pieces to /api/upload with progress, retrying a failed piece. Resolves to the stored media. */
export async function uploadFile(file: File, onProgress?: (pct: number) => void, source?: "sheet"): Promise<MediaDTO> {
  const dims = await measure(file);
  const upload = crypto.randomUUID();
  let offset = 0;
  let tries = 0;
  for (;;) {
    const end = Math.min(offset + CHUNK, file.size);
    const last = end >= file.size;
    const q = new URLSearchParams({ upload, offset: String(offset), name: file.name, type: file.type });
    if (source) q.set("source", source);
    if (last) {
      q.set("last", "1");
      if (dims.w) q.set("w", String(dims.w));
      if (dims.h) q.set("h", String(dims.h));
      if (dims.d) q.set("d", String(dims.d));
    }
    const done = (n: number) => file.size && onProgress?.(Math.round(((offset + n) / file.size) * 100));
    let res: Awaited<ReturnType<typeof putPiece>>;
    try {
      res = await putPiece(`/api/upload?${q}`, file.slice(offset, end), done);
    } catch (e) {
      if (++tries > 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * tries));
      continue;
    }
    if (res.status === 409 && typeof res.data.size === "number") { offset = res.data.size; continue; } // resync with the server
    if (res.status >= 300) {
      if (res.status >= 500 && ++tries <= 3) { await new Promise((r) => setTimeout(r, 1000 * tries)); continue; }
      throw new Error(String(res.data.error || "Upload failed"));
    }
    tries = 0;
    if (!last) { offset = end; continue; }
    const data = res.data as Record<string, never>;
    const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "";
    return {
      id: data.id, url: `/media/${data.id}${ext}`, previewUrl: String(data.mime ?? "").startsWith("video/") ? `/media/${data.id}.preview.mp4` : `/media/${data.id}${ext}`, mime: data.mime, originalName: data.originalName, size: Number(data.size),
      width: data.width, height: data.height, duration: data.duration, createdAt: data.createdAt, trashedAt: null,
    };
  }
}

export const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm";
