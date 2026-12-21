import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * HSTS de tsm.scalerics.com (SCAL-324, hallazgo 20): con includeSubDomains, que alcanza sólo a los subdominios de tsm
 * (prueba.tsm.scalerics.com ya va por https). Sin `preload`: entrar a la lista de los navegadores es difícil de deshacer.
 */
describe("la cabecera HSTS", () => {
  const cabeceras = readFileSync(path.resolve(__dirname, "../public/_headers"), "utf8");
  const hsts = cabeceras.split("\n").find((l) => l.trim().startsWith("Strict-Transport-Security:"))?.trim() ?? "";

  it("un año, con includeSubDomains", () => {
    expect(hsts).toBe("Strict-Transport-Security: max-age=31536000; includeSubDomains");
  });

  it("sin preload", () => {
    expect(hsts.toLowerCase()).not.toContain("preload");
  });
});
