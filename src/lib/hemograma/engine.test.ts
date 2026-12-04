import { describe, it, expect } from "vitest";
import { computeSimulation, DRUGS, DAYS, ganzoniDeficit, timeFactor, formatLab } from "./engine";
import { BUILT_IN_CASES } from "./cases";
import { getHemogramaChallenges } from "@/data/simulatorChallenges";

type Item = [string, number];

/** Reproduz o estado que a página envia ao SimulatorChallengeMode. */
function state(ci: number, list: Item[]) {
  const c = BUILT_IN_CASES[ci];
  const drugs = list.map(([n]) => DRUGS.find(d => d.name.startsWith(n))!);
  const sim = computeSimulation(drugs, list.map(([, d]) => d), c.baseLab, { weight: c.patient.weight, sex: c.patient.sex, naturalCourse: c.naturalCourse });
  return {
    drugs: drugs.map(d => d.name), drugClasses: drugs.map(d => d.class), doses: list.map(([, d]) => d),
    labGauges: sim.labGauges, leucDifferential: sim.leucDifferential, sideEffectData: sim.sideEffectData,
    labTrend: sim.trend, lastLab: sim.lastLab, baseLab: c.baseLab, weight: c.patient.weight, sex: c.patient.sex,
  };
}
const day = (s: any, d: number, k: string) => s.labTrend.find((p: any) => p.day === d)[k];
const risk = (s: any, n: string) => s.sideEffectData.find((e: any) => e.name === n)?.risco;
const ch = (ci: number, i: number) => getHemogramaChallenges(ci).challenges[i] as any;
const pass = (ci: number, i: number, list: Item[]) => ch(ci, i).validator(state(ci, list)).correct;

const FE: Item = ["Sulfato Ferroso", 120], FOL: Item = ["Ácido Fólico", 5], EPO: Item = ["Eritropoetina (EPO)", 6000], CH2: Item = ["Transfusão CH", 2];
const B12: Item = ["Vitamina B12", 1000], CEF: Item = ["Cefepima", 2], FIL: Item = ["Filgrastim", 5], PRED: Item = ["Prednisona", 80];
const IGIV: Item = ["Imunoglobulina EV", 1], TXA: Item = ["Ácido Tranexâmico", 1000], IMA: Item = ["Imatinibe", 400];

describe("motor do hemograma: estrutura", () => {
  it("12 dias, dia 0 a 56, e cinética por fármaco", () => {
    expect(DAYS).toEqual([0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 42, 56]);
    const g = DRUGS.find(d => d.name.startsWith("Filgrastim"))!;
    expect([0, 1, 2, 3, 4].map(d => +timeFactor(g, d).toFixed(2))).toEqual([0, 0, 0.33, 0.67, 1]);
  });

  it("os casos nativos mantêm a ordem do catálogo e Hb/ferritina/leucócitos como esperado", () => {
    expect(BUILT_IN_CASES.map(c => c.patient.name)).toEqual(["Carla Souza", "Antônio Pereira", "Fernanda Lima", "Rafael Mendes", "Marcos Oliveira"]);
    expect(formatLab("Plaquetas", 173000)).toBe("173.000");
  });

  it("restauradores atuam sobre a mesma deficiência (não somam) e a Hb não passa do alvo", () => {
    expect(state(1, [B12, FOL]).lastLab.hb).toBe(state(1, [B12]).lastLab.hb);
    expect(state(0, [FE, CH2]).lastLab.hb).toBe(13);
  });
});

describe("Caso 1 (Carla): ferro", () => {
  it("dose-resposta do ferro oral satura em 120 mg", () => {
    const s = [40, 120, 200].map(d => state(0, [["Sulfato Ferroso", d]]));
    expect(s.map(x => x.lastLab.hb)).toEqual([10, 13, 13]);
    expect(s.map(x => day(x, 28, "hb"))).toEqual([9.3, 10.8, 10.8]);
    expect(s.map(x => risk(x, "GI (náusea/constipação)"))).toEqual([15, 27, 39]);
  });
  it("reticulócitos, Hb e ferritina do ferro oral 120 mg", () => {
    const s = state(0, [FE]);
    expect([day(s, 7, "reticulocitos"), day(s, 10, "reticulocitos"), day(s, 14, "reticulocitos")]).toEqual([3.7, 5.8, 2.9]);
    expect([day(s, 7, "hb"), day(s, 10, "hb"), day(s, 14, "hb"), day(s, 42, "hb"), day(s, 56, "hb")]).toEqual([8.5, 8.8, 9.3, 12.3, 13]);
    expect([day(s, 10, "ferritina"), day(s, 42, "ferritina"), day(s, 56, "ferritina")]).toEqual([8, 35, 41]);
    expect(day(s, 10, "vcm")).toBe(69.2);
  });
  it("transfusão: Hb imediata e parada, reticulócitos suprimidos", () => {
    const s = state(0, [CH2]);
    expect([day(s, 0, "hb"), day(s, 56, "hb"), day(s, 10, "reticulocitos"), day(s, 56, "ferritina")]).toEqual([10.9, 10.9, 0.4, 5]);
    expect(state(0, [["Transfusão CH", 1]]).lastLab.hb).toBe(9.7);
    expect([risk(state(0, [["Transfusão CH", 1]]), "Reação alérgica"), risk(s, "Reação alérgica")]).toEqual([4, 6]);
  });
  it("Ganzoni e ferro IV", () => {
    expect(Math.round(ganzoniDeficit(58, 8.5) * 10) / 10).toBe(1126.4);
    const iv = state(0, [["Ferro IV (Sacarato)", 1100]]);
    expect([day(iv, 28, "hb"), day(iv, 56, "ferritina"), risk(iv, "Reação alérgica"), risk(iv, "Hipotensão")]).toEqual([12.9, 122, 8, 8]);
    expect(day(state(0, [["Ferro IV (Sacarato)", 600]]), 28, "hb")).toBe(10.9);
  });
  it("ácido fólico e EPO não acrescentam ao ferro; EPO sozinha rende pouco sem ferro", () => {
    const base = state(0, [FE]);
    expect([state(0, [FE, FOL]).lastLab.vcm, state(0, [FE, FOL]).lastLab.hb]).toEqual([base.lastLab.vcm, base.lastLab.hb]);
    expect(state(0, [FE, EPO]).lastLab.hb).toBe(13);
    expect(state(0, [EPO]).lastLab.hb).toBe(8.9);
    const e = state(0, [FE, EPO]);
    expect([risk(e, "Hipertensão"), risk(e, "Trombose")]).toEqual([18, 11]);
  });
});

describe("Caso 2 (Antônio): B12", () => {
  it("B12 1.000 = 5.000 mcg e as três linhagens sobem", () => {
    const a = state(1, [B12]), b = state(1, [["Vitamina B12", 5000]]);
    expect(b.lastLab).toEqual(a.lastLab);
    expect([a.lastLab.hb, a.lastLab.leucocitos, a.lastLab.plaquetas, a.lastLab.vcm]).toEqual([14, 6230, 237, 93.8]);
    expect([day(a, 5, "reticulocitos"), day(a, 5, "hb"), day(a, 14, "hb"), day(a, 28, "hb")]).toEqual([8.5, 8.2, 9.3, 11.1]);
  });
  it("índice neurológico: B12 melhora, folato isolado e transfusão não", () => {
    expect([40, day(state(1, [B12]), 28, "neuro"), day(state(1, [B12]), 56, "neuro")]).toEqual([40, 34, 30]);
    const f = state(1, [["Ácido Fólico", 5]]);
    expect([day(f, 14, "neuro"), day(f, 28, "neuro"), day(f, 56, "neuro"), f.lastLab.hb, f.lastLab.vcm, day(f, 28, "hb")]).toEqual([47, 56, 70, 11.5, 102.3, 9.8]);
    const t = state(1, [CH2]);
    expect([day(t, 0, "hb"), day(t, 56, "hb"), day(t, 5, "reticulocitos"), day(t, 56, "neuro")]).toEqual([9.7, 9.7, 0.3, 50]);
    expect(day(state(1, [B12, CH2]), 5, "reticulocitos")).toBe(4.3);
    expect(state(1, [B12, FOL]).lastLab.hb).toBe(14);
  });
  it("índice reticulocitário: basal 0,14 e dia 5 = 2,3", () => {
    const c = BUILT_IN_CASES[1].baseLab;
    expect(+((c.reticulocitos * (c.ht / 45)) / 2).toFixed(2)).toBe(0.14);
    const s = state(1, [B12]);
    expect(+((day(s, 5, "reticulocitos") * ((3 * day(s, 5, "hb")) / 45)) / 2).toFixed(1)).toBe(2.3);
  });
});

describe("Caso 3 (Fernanda): neutropenia febril", () => {
  it("índice de infecção: antibiótico age no dia 0, G-CSF só depois do dia 1", () => {
    const c = state(2, [CEF]), g = state(2, [FIL]), cg = state(2, [CEF, FIL]);
    expect([0, 1, 2].map(d => day(c, d, "infeccao"))).toEqual([25, 25, 25]);
    expect([0, 1, 2].map(d => day(g, d, "infeccao"))).toEqual([100, 100, 35]);
    expect([0, 1, 2].map(d => day(cg, d, "infeccao"))).toEqual([25, 25, 9]);
    expect([0, 1, 2, 3].map(d => day(c, d, "neutrofilos"))).toEqual([200, 314, 429, 543]);
    expect([2, 3].map(d => day(g, d, "neutrofilos"))).toEqual([1262, 2210]);
    expect([day(c, 5, "neutrofilos"), day(c, 7, "neutrofilos"), day(c, 10, "neutrofilos"), day(c, 14, "neutrofilos")]).toEqual([771, 1000, 1343, 1800]);
  });
  it("doses do G-CSF: mesma curva, dor óssea sobe", () => {
    const s = [5, 10, 20].map(d => state(2, [CEF, ["Filgrastim", d]]));
    expect(s.map(x => risk(x, "Dor óssea"))).toEqual([15, 23, 39]);
    expect(s.map(x => day(x, 3, "neutrofilos"))).toEqual([2210, 2210, 2210]);
  });
  it("transfusão de plaquetas some em dias; EPO e CH", () => {
    const p = state(2, [CEF, ["Transfusão Plaq", 6]]), c = state(2, [CEF]);
    expect([0, 1, 3, 5].map(d => day(p, d, "plaquetas"))).toEqual([95, 92, 85, 85]);
    expect([0, 3, 5].map(d => day(c, d, "plaquetas"))).toEqual([65, 77, 85]);
    expect([risk(p, "Febre"), risk(p, "Reação alérgica")]).toEqual([9, 14]);
    const e = state(2, [CEF, EPO]);
    expect([14, 28, 56].map(d => day(e, d, "hb"))).toEqual([9.2, 10, 11.7]);
    expect(day(state(2, [CEF, ["Transfusão CH", 1]]), 0, "hb")).toBe(10.2);
  });
});

describe("Caso 4 (Rafael): PTI", () => {
  it("prednisona por mg/kg, IgIV rápida e transitória", () => {
    const p = state(3, [PRED]);
    expect([3, 7, 14, 28, 42].map(d => day(p, d, "plaquetas"))).toEqual([26, 60, 118, 118, 48]);
    expect([day(p, 0, "sangramento"), day(p, 7, "sangramento"), day(p, 42, "sangramento")]).toEqual([70, 10, 30]);
    expect(day(state(3, [["Prednisona", 20]]), 14, "plaquetas")).toBe(43);
    expect(day(state(3, [["Prednisona", 40]]), 14, "plaquetas")).toBe(68);
    const i = state(3, [IGIV]);
    expect([2, 3, 14, 21, 28].map(d => day(i, d, "plaquetas"))).toEqual([58, 98, 75, 35, 18]);
    const pi = state(3, [PRED, IGIV]);
    expect([3, 14, 28, 42].map(d => day(pi, d, "plaquetas"))).toEqual([106, 175, 118, 48]);
    expect([risk(i, "Febre"), risk(i, "Reação alérgica"), risk(i, "Trombose")]).toEqual([13, 10, 7]);
  });
  it("transfusão de plaquetas na PTI some em 1 dia; tranexâmico só mexe no índice", () => {
    const t = state(3, [["Transfusão Plaq", 10]]);
    expect([day(t, 0, "plaquetas"), day(t, 1, "plaquetas"), day(t, 0, "sangramento"), day(t, 1, "sangramento")]).toEqual([31, 18, 30, 70]);
    const x = state(3, [TXA]);
    expect([day(x, 14, "plaquetas"), day(x, 0, "sangramento"), risk(x, "Trombose")]).toEqual([18, 49, 6]);
    const px = state(3, [PRED, TXA]);
    expect([day(px, 0, "sangramento"), day(px, 7, "sangramento")]).toEqual([49, 7]);
    expect(risk(state(3, [PRED]), "Hiperglicemia/infecção")).toBe(35);
  });
});

describe("Caso 5 (Marcos): LMC", () => {
  it("imatinibe satura em 400 mg; G-CSF piora; cefepima não muda", () => {
    const s = [100, 400, 800].map(d => state(4, [["Imatinibe", d]]));
    expect(s.map(x => day(x, 28, "leucocitos"))).toEqual([71491, 30964, 30964]);
    expect(s.map(x => day(x, 42, "leucocitos"))).toEqual([66088, 9350, 9350]);
    expect(s.map(x => risk(x, "Mielossupressão"))).toEqual([15, 25, 39]);
    const m = s[1];
    expect([day(m, 14, "hb"), day(m, 28, "hb"), day(m, 42, "hb"), day(m, 14, "plaquetas"), day(m, 28, "plaquetas"), day(m, 42, "plaquetas"), day(m, 42, "neutrofilos")]).toEqual([11.1, 11.8, 12.3, 119, 150, 173, 6050]);
    const g = state(4, [FIL]);
    expect([g.lastLab.leucocitos, g.lastLab.neutrofilos]).toEqual([98750, 68750]);
    const c = state(4, [CEF]);
    expect([c.lastLab.leucocitos, c.lastLab.neutrofilos, risk(c, "GI (náusea/constipação)"), risk(c, "Reação alérgica")]).toEqual([85000, 55000, 13, 7]);
    expect(state(4, [CH2]).lastLab.hb).toBe(12.1);
    expect(+(BUILT_IN_CASES[4].baseLab.basofilos / BUILT_IN_CASES[4].baseLab.leucocitos * 100).toFixed(0)).toBe(10);
  });
  it("o leucograma diferencial soma o total", () => {
    const s = state(4, [IMA]);
    expect(s.leucDifferential.reduce((a: number, d: any) => a + d.valor, 0)).toBeGreaterThan(s.lastLab.leucocitos - 5);
    expect(s.leucDifferential.reduce((a: number, d: any) => a + d.valor, 0)).toBeLessThan(s.lastLab.leucocitos + 5);
  });
});

describe("validadores: passam com a conduta pedida e bloqueiam a errada", () => {
  it("Caso 1", () => {
    expect([pass(0, 0, [FE]), pass(0, 0, [["Sulfato Ferroso", 40]]), pass(0, 0, [["Sulfato Ferroso", 200]]), pass(0, 0, [FE, FOL])]).toEqual([true, false, false, false]);
    expect([pass(0, 2, [FE]), pass(0, 2, [CH2]), pass(0, 2, [FE, CH2])]).toEqual([true, false, false]);
    expect([pass(0, 3, [["Ferro IV (Sacarato)", 1100]]), pass(0, 3, [["Ferro IV (Sacarato)", 600]]), pass(0, 3, [FE])]).toEqual([true, false, false]);
    expect([pass(0, 5, [FE]), pass(0, 5, [FE, FOL]), pass(0, 5, [FE, EPO])]).toEqual([true, false, false]);
  });
  it("Caso 2", () => {
    expect([pass(1, 0, [B12]), pass(1, 0, [["Vitamina B12", 5000]]), pass(1, 0, [["Ácido Fólico", 5]])]).toEqual([true, false, false]);
    expect([pass(1, 1, [B12]), pass(1, 1, [["Ácido Fólico", 5]])]).toEqual([true, false]);
    expect([pass(1, 2, [B12]), pass(1, 2, [CH2])]).toEqual([true, false]);
    expect([pass(1, 3, [B12]), pass(1, 3, [["Vitamina B12", 5000]])]).toEqual([true, false]);
    expect([pass(1, 5, [B12]), pass(1, 5, [B12, FOL])]).toEqual([true, false]);
  });
  it("Caso 3", () => {
    expect([pass(2, 0, [CEF]), pass(2, 0, [FIL])]).toEqual([true, false]);
    expect([pass(2, 1, [CEF, FIL]), pass(2, 1, [CEF, ["Filgrastim", 20]]), pass(2, 1, [CEF])]).toEqual([true, false, false]);
    expect([pass(2, 2, [CEF]), pass(2, 2, [CEF, ["Transfusão Plaq", 6]])]).toEqual([true, false]);
    expect([pass(2, 3, [CEF]), pass(2, 3, [CEF, EPO]), pass(2, 3, [CEF, ["Transfusão CH", 1]])]).toEqual([true, false, false]);
    expect([pass(2, 4, [CEF]), pass(2, 4, [CEF, FIL])]).toEqual([true, false]);
    expect([pass(2, 5, [CEF]), pass(2, 5, [CEF, FIL])]).toEqual([true, false]);
  });
  it("Caso 4", () => {
    expect([pass(3, 0, [PRED]), pass(3, 0, [["Prednisona", 40]]), pass(3, 0, [["Transfusão Plaq", 10]])]).toEqual([true, false, false]);
    expect([pass(3, 1, [PRED]), pass(3, 1, [["Transfusão Plaq", 10], PRED])]).toEqual([true, false]);
    expect([pass(3, 2, [PRED, IGIV]), pass(3, 2, [PRED]), pass(3, 2, [IGIV])]).toEqual([true, false, false]);
    expect([pass(3, 3, [PRED, TXA]), pass(3, 3, [PRED]), pass(3, 3, [TXA])]).toEqual([true, false, false]);
    expect([pass(3, 4, [PRED]), pass(3, 4, [["Prednisona", 40]])]).toEqual([true, false]);
    expect([pass(3, 5, [PRED, TXA]), pass(3, 5, [["Prednisona", 20], TXA]), pass(3, 5, [PRED, TXA, IGIV]), pass(3, 5, [PRED, TXA, ["Transfusão Plaq", 10]])]).toEqual([true, false, false, false]);
  });
  it("Caso 5", () => {
    expect([pass(4, 0, [CEF]), pass(4, 0, [FIL])]).toEqual([true, false]);
    expect([pass(4, 2, [IMA]), pass(4, 2, [["Imatinibe", 100]]), pass(4, 2, [["Imatinibe", 800]])]).toEqual([true, false, false]);
    expect([pass(4, 3, [IMA]), pass(4, 3, [["Imatinibe", 100]])]).toEqual([true, false]);
    expect([pass(4, 4, [IMA]), pass(4, 4, [IMA, CH2])]).toEqual([true, false]);
    expect([pass(4, 5, [IMA]), pass(4, 5, [IMA, FIL])]).toEqual([true, false]);
  });
});
