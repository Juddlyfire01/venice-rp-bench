import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export type PdfResult =
  | { path: string; reason?: undefined }
  | { path: null; reason: string };

export function chromeCandidates(): string[] {
  const extra = process.env.CHROME_PATH?.trim();
  const home = process.env.LOCALAPPDATA ?? "";
  const pf = process.env.ProgramFiles ?? "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  return [
    extra,
    join(pf, "Google/Chrome/Application/chrome.exe"),
    join(pf86, "Google/Chrome/Application/chrome.exe"),
    join(home, "Google/Chrome/Application/chrome.exe"),
    join(pf, "Microsoft/Edge/Application/msedge.exe"),
    join(pf86, "Microsoft/Edge/Application/msedge.exe"),
  ].filter((p): p is string => Boolean(p));
}

export function findChrome(): string | null {
  for (const path of chromeCandidates()) {
    if (existsSync(path)) {
      return path;
    }
  }
  return null;
}

export function pdfPrintArgs(htmlPath: string, pdfPath: string, profileDir: string): string[] {
  return [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profileDir}`,
    "--no-pdf-header-footer",
    `--print-to-pdf=${pdfPath}`,
    pathToFileURL(htmlPath).href,
  ];
}

export function htmlToPdf(chrome: string, htmlPath: string, pdfPath: string): Promise<void> {
  const profile = join(dirname(pdfPath), ".chrome-print-profile");
  const args = pdfPrintArgs(htmlPath, pdfPath, profile);
  return new Promise((resolve, reject) => {
    const child = spawn(chrome, args, { stdio: "ignore" });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("PDF print timed out"));
    }, 90_000);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0 && existsSync(pdfPath)) {
        resolve();
        return;
      }
      reject(new Error(`PDF print exited ${code ?? "?"}`));
    });
  });
}

/** Print the current overview.html to overview.pdf. Same chrome flags as the shipped report. */
export async function printOverviewPdf(htmlPath: string, pdfPath: string): Promise<PdfResult> {
  const chrome = findChrome();
  if (!chrome) {
    return {
      path: null,
      reason: "Chrome/Edge not found. Open overview.html and print to PDF.",
    };
  }
  const profile = join(dirname(pdfPath), ".chrome-print-profile");
  try {
    await htmlToPdf(chrome, htmlPath, pdfPath);
    return { path: pdfPath };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { path: null, reason: `PDF print failed: ${message}` };
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
