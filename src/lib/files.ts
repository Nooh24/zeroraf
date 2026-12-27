// File picking and drag & drop that work both in Tauri and in a plain browser.

import { tr } from "./i18n";
import { isTauri } from "../api";

export interface PickFilter { name: string; extensions: string[] }

export const IMAGE_FILTER: PickFilter = { name: "صور", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] };
export const LOGO_FILTER: PickFilter = { name: "شعار", extensions: ["png", "webp", "svg", "gif", "jpg", "jpeg"] };
export const INTRO_FILTER: PickFilter = { name: "صورة أو فيديو", extensions: ["gif", "webp", "png", "jpg", "jpeg", "mp4", "webm"] };
export const AUDIO_FILTER: PickFilter = { name: "صوت", extensions: ["mp3", "m4a", "aac", "ogg", "opus", "flac", "wav", "webm"] };

/** Pick a file; returns an absolute path (Tauri) or a File (browser). */
export async function pickFile(filters: PickFilter[], directory = false): Promise<string | File | null> {
  if (isTauri) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({ multiple: false, directory, filters: directory ? undefined : filters.map((f) => ({ ...f, name: tr(f.name) })) });
    return typeof r === "string" ? r : null;
  }
  if (directory) {
    const p = prompt(tr("مسار المجلد:"));
    return p || null;
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = filters.flatMap((f) => f.extensions.map((e) => "." + e)).join(",");
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export type DropHandler = (drop: { paths: string[]; files: File[]; url?: string }) => void;

/**
 * Listen for files dropped anywhere on the window. In Tauri the native
 * drag-drop event gives real paths; in a browser we fall back to HTML5 DnD.
 */
export function listenDrop(onDrop: DropHandler, onHover?: (over: boolean) => void): () => void {
  let disposed = false;
  let unlisten: (() => void) | null = null;
  if (isTauri) {
    import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "over" || p.type === "enter") onHover?.(true);
        else if (p.type === "leave") onHover?.(false);
        else if (p.type === "drop") { onHover?.(false); onDrop({ paths: p.paths, files: [] }); }
      }),
    ).then((u) => { if (disposed) u(); else unlisten = u; });
    return () => { disposed = true; unlisten?.(); };
  }
  const over = (e: DragEvent) => { e.preventDefault(); onHover?.(true); };
  const leave = () => onHover?.(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    onHover?.(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    const url = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || undefined;
    onDrop({ paths: [], files, url });
  };
  window.addEventListener("dragover", over);
  window.addEventListener("dragleave", leave);
  window.addEventListener("drop", drop);
  return () => {
    window.removeEventListener("dragover", over);
    window.removeEventListener("dragleave", leave);
    window.removeEventListener("drop", drop);
  };
}
