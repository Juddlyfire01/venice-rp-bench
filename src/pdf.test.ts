import { describe, expect, it } from "vitest";
import { chromeCandidates, pdfPrintArgs } from "./pdf.ts";

describe("pdfPrintArgs", () => {
  it("prints the HTML file with no browser header or footer", () => {
    const args = pdfPrintArgs("D:/run/overview.html", "D:/run/overview.pdf", "D:/run/.chrome-print-profile");
    expect(args).toContain("--headless=new");
    expect(args).toContain("--no-pdf-header-footer");
    expect(args).toContain("--print-to-pdf=D:/run/overview.pdf");
    expect(args.some((a) => a.startsWith("file:") && a.includes("overview.html"))).toBe(true);
  });
});

describe("chromeCandidates", () => {
  it("includes Chrome and Edge install paths", () => {
    const paths = chromeCandidates().join("\n").toLowerCase();
    expect(paths).toContain("chrome.exe");
    expect(paths).toContain("msedge.exe");
  });
});
