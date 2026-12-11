import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { lerRelatorio } from "../src/parse";

// Os Excel reais NÃO estão no repositório (dados confidenciais).
// Para correr: EXCEL_DIR=/caminho/para/os/xls npx vitest
const dir = process.env.EXCEL_DIR;
const casos = [
  ["SAM_2026.xls", "SAM", "2026-11-30", 20573320.72],
  ["SAM_2025.xls", "SAM", "2025-11-30", 20840328.29],
  ["GES20_2026.xls", "GES20", "2026-11-30", 137044073.11],
  ["GES20_2025.xls", "GES20", "2025-11-30", 129373430.18],
] as const;

describe.skipIf(!dir)("lerRelatorio com os Excel reais do Primavera", () => {
  for (const [f, emp, fim, total] of casos) {
    it(f, () => {
      const p = `${dir}/${f}`;
      if (!existsSync(p)) return;
      const r = lerRelatorio(readFileSync(p), f);
      expect(r.empresa).toBe(emp);
      expect(r.dataFim).toBe(fim);
      expect(r.totalLiquido).toBeCloseTo(total, 2);
      expect(r.linhas.length).toBeGreaterThan(10);
    });
  }
});
