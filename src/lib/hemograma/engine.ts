/**
 * Motor do simulador "Hemograma e Condutas Hematológicas" (Farmacoterapia Laboratorial).
 * Função pura: a página só chama `computeSimulation` e desenha. Os números citados nos desafios
 * (src/data/simulatorChallenges.ts → getHemogramaChallenges) são fixados em engine.test.ts.
 *
 * Revisão dos desafios — o que mudou (campos novos são OPCIONAIS; casos por IA e do marketplace não os têm):
 *  - Linha do tempo em DIAS (0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 42, 56) em vez de 9 semanas igualmente espaçadas:
 *    G-CSF e transfusão agem em horas/dias, ferro e B12 em semanas. Dia 0 = 1 h depois da conduta.
 *  - Cada fármaco tem cinética própria (`lagDays`, `riseDays`, `holdDays`, `fadeDays`, `sustained`) e dose-resposta
 *    explícita (`satAt`: dose a partir da qual o efeito é pleno). Antes, qualquer fármaco levava 4 semanas e a dose
 *    só variava o efeito entre 65% e 100%.
 *  - Fármacos que RESTAURAM (ferro, B12, folato, imatinibe) fecham uma fração da distância até o valor-alvo (`close`);
 *    fármacos que ESTIMULAM (G-CSF, corticoide, IgIV, EPO) somam um efeito. Antes o ferro oral subia 1 g/dL em 8 semanas
 *    (a dica do caso dizia 1 g/dL por semana) e o ácido fólico "baixava o VCM" de uma anemia ferropriva.
 *  - `indication`: a fração do efeito que se aplica ao perfil do caso (ferro só com ferritina baixa; B12 só com B12
 *    baixa; folato parcial na falta de B12; EPO sem ferro responde mal; corticoide/IgIV só na plaquetopenia isolada).
 *  - Neutrófilos absolutos entram no motor (antes eram uma proporção fixa do total) e o leucograma diferencial passa
 *    a somar o total. Ferritina entra como desfecho (estoque de ferro): Hb normaliza antes da ferritina.
 *  - Transfusão de hemácias: +1 g/dL por unidade (corrigido pelo peso), imediato e sem rampa de 4 semanas; suprime
 *    reticulócitos. Transfusão de plaquetas: efeito de horas/dias; na plaquetopenia imune dura menos de 1 dia.
 *  - Novos fármacos: Prednisona, Imunoglobulina EV, Cefepima, Imatinibe (antes não havia como tratar PTI, neutropenia
 *    febril nem LMC: os casos 3-5 eram só de interpretação).
 *  - `naturalCourse` (opcional no caso): recuperação espontânea (neutropenia pós-quimioterapia sai sozinha em ~2 semanas).
 *  - Medidores condicionais (aparecem só se o perfil do caso pede): risco de infecção grave (ANC < 500),
 *    risco de sangramento (plaquetas < 50) e dano neurológico (B12 < 200). São ÍNDICES didáticos (0-100), não probabilidades.
 *  - Efeitos adversos: G-CSF causa dor óssea (não "febre"); EPO causa hipertensão/trombose (não hipotensão);
 *    dez barras fixas em vez de cinco.
 */

export type HemoAxis = "hb" | "vcm" | "leucocitos" | "neutrofilos" | "plaquetas" | "reticulocitos" | "ferritina";
export type SEKey = "gi" | "alergia" | "sobrecargaFerro" | "febre" | "hipotensao" | "hipertensao" | "dorOssea" | "trombose" | "mielossupressao" | "corticoide";

export interface HemoBaseLab {
  hb: number; ht: number; vcm: number; hcm: number; chcm: number; rdw: number;
  leucocitos: number; neutrofilos: number; linfocitos: number; monocitos: number; eosinofilos: number; basofilos: number;
  plaquetas: number; reticulocitos: number; ferritina: number; ferro: number; tibc: number; b12: number; folato: number;
}

export interface NaturalCourse {
  /** Recuperação espontânea: valor-alvo e dias para chegar lá (linear). */
  neutrofilos?: { target: number; days: number };
  leucocitos?: { target: number; days: number };
  plaquetas?: { target: number; days: number };
}

export interface HemoCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  created_by?: string; is_marketplace?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; specialGroup: string[] };
  scenario: string;
  baseLab: HemoBaseLab;
  expectedDrugs: string[];
  clinicalTip: string;
  references: string[];
  naturalCourse?: NaturalCourse;
}

export interface HemoDrug {
  name: string; class: string;
  doseMin: number; doseMax: number; doseUnit: string; doseStep: number;
  /** Dose a partir da qual o efeito é pleno (efeito = min(1, dose ÷ satAt)). Sem `satAt` o efeito é pleno em qualquer dose. */
  satAt?: number;
  /** Dose por kg a partir da qual o efeito é pleno (prednisona 1 mg/kg). */
  satPerKg?: number;
  /** Ferro IV: a dose é o total do esquema; o efeito pleno exige cobrir o déficit de Ganzoni do paciente. */
  ganzoni?: boolean;
  /** Fração da distância até o valor-alvo que o fármaco fecha no efeito pleno (0–1). */
  close?: Partial<Record<"hb" | "vcm" | "leucocitos" | "neutrofilos" | "plaquetas", number>>;
  /** Efeito somado no efeito pleno. `neutrofilosPct`: mínimo = soma; também 25% da contagem basal (G-CSF fora da neutropenia). */
  add?: Partial<Record<HemoAxis, number>>;
  /** G-CSF: soma mínima de neutrófilos (/mm³) e fração da contagem basal, o que for maior. */
  gcsf?: { min: number; frac: number };
  /** Variação relativa (−0,89 = reduz 89%) de leucócitos e neutrófilos no efeito pleno (imatinibe). */
  rel?: Partial<Record<"leucocitos" | "neutrofilos", number>>;
  /** Efeito somado POR UNIDADE de dose (transfusões). Hb é corrigida por 70 ÷ peso. */
  perUnit?: Partial<Record<"hb" | "plaquetas", number>>;
  /** Reticulócitos: pico (%) em `center` dias, largura `half` dias (triângulo). */
  retic?: { peak: number; center: number; half: number };
  /** Fração dos reticulócitos que some por unidade transfundida (supressão por feedback da EPO). */
  reticSuppressPerUnit?: number;
  lagDays: number; riseDays: number; holdDays?: number; fadeDays?: number;
  /** Fração do efeito que sobra depois do fade (resposta sustentada depois de suspender). Padrão 0. */
  sustained?: number;
  /** Fração do efeito que se aplica ao perfil do caso (0–1). Padrão 1. */
  indication?: (lab: HemoBaseLab) => number;
  sideEffects: Partial<Record<SEKey, number>>;
  /** Cefepima: cobertura antimicrobiana empírica. */
  antimicrobial?: boolean;
  /** Ácido tranexâmico: reduz o índice de sangramento mucoso (não muda a contagem). */
  antifibrinolytic?: boolean;
  /** Índice neurológico da deficiência de B12: "b12" corrige; "folato" só mascara o hemograma e acelera a progressão. */
  neuro?: "b12" | "folato";
  /** Plaquetas transfundidas somem em horas na plaquetopenia imune. */
  immuneSensitive?: boolean;
}

// ─── Valores-alvo (o que "normal" significa para cada eixo) ────────────────────────────────
export const hbTarget = (sex: string): number => (sex === "M" ? 14 : 13);
export const TARGET = { vcm: 90, leucocitos: 6500, neutrofilos: 3500, plaquetas: 250 };
/** Hb-alvo da fórmula de Ganzoni usada no simulador. */
export const GANZONI_HB_TARGET = 13;

/** Déficit total de ferro (mg) pela fórmula de Ganzoni: peso × (Hb alvo − Hb) × 2,4 + 500 (reserva). */
export function ganzoniDeficit(weightKg: number, hb: number): number {
  return weightKg * Math.max(0, GANZONI_HB_TARGET - hb) * 2.4 + 500;
}

const isoThrombocytopenia = (l: HemoBaseLab) => (l.plaquetas < 100 && l.leucocitos >= 4000 && l.hb >= 11 ? 1 : 0.05);
const ironDeficient = (l: HemoBaseLab) => (l.ferritina < 30 ? 1 : 0.1);
const b12Deficient = (l: HemoBaseLab) => (l.b12 < 200 ? 1 : 0.05);

export const DRUGS: HemoDrug[] = [
  { name: "Sulfato Ferroso", class: "Ferro oral", doseMin: 40, doseMax: 200, doseUnit: "mg Fe elem/dia", doseStep: 20, satAt: 120,
    close: { hb: 1.0, vcm: 0.75 }, add: { ferritina: 36 }, retic: { peak: 5, center: 10, half: 7 },
    lagDays: 7, riseDays: 42, indication: ironDeficient, sideEffects: { gi: 0.3, alergia: 0.01, sobrecargaFerro: 0.03 } },
  { name: "Ferro IV (Sacarato)", class: "Ferro parenteral", doseMin: 200, doseMax: 1500, doseUnit: "mg (dose total do esquema)", doseStep: 100, ganzoni: true,
    close: { hb: 1.0, vcm: 0.8 }, add: { ferritina: 120 }, retic: { peak: 6, center: 7, half: 6 },
    lagDays: 0, riseDays: 28, indication: ironDeficient, sideEffects: { gi: 0.03, alergia: 0.08, sobrecargaFerro: 0.1, febre: 0.04, hipotensao: 0.08 } },
  { name: "Ácido Fólico", class: "Vitamina B9", doseMin: 1, doseMax: 5, doseUnit: "mg/dia", doseStep: 1, satAt: 1,
    close: { hb: 1.0, vcm: 0.85, leucocitos: 0.9, neutrofilos: 0.9, plaquetas: 0.9 }, retic: { peak: 6, center: 6, half: 5 },
    lagDays: 2, riseDays: 49,
    indication: (l) => (l.folato < 4 ? 1 : l.b12 < 200 ? 0.6 : 0.05), neuro: "folato",
    sideEffects: { gi: 0.03, alergia: 0.01 } },
  { name: "Vitamina B12 (Cianocobalamina)", class: "Vitamina B12", doseMin: 1000, doseMax: 5000, doseUnit: "mcg IM", doseStep: 500, satAt: 1000,
    close: { hb: 1.0, vcm: 0.85, leucocitos: 0.9, neutrofilos: 0.9, plaquetas: 0.9 }, retic: { peak: 8, center: 5, half: 4 },
    lagDays: 2, riseDays: 49, indication: b12Deficient, neuro: "b12",
    sideEffects: { alergia: 0.02, gi: 0.01 } },
  { name: "Eritropoetina (EPO)", class: "Estimulante eritropoiese", doseMin: 2000, doseMax: 10000, doseUnit: "UI SC 3x/sem", doseStep: 1000, satAt: 6000,
    add: { hb: 2.5 }, retic: { peak: 3, center: 21, half: 14 },
    lagDays: 14, riseDays: 42,
    indication: (l) => (l.hb >= 10 ? 0.05 : l.ferritina >= 100 && l.b12 >= 200 && l.folato >= 4 ? 1 : 0.15),
    sideEffects: { hipertensao: 0.2, trombose: 0.12, alergia: 0.02 } },
  { name: "Filgrastim (G-CSF)", class: "Fator estimulante colônias", doseMin: 5, doseMax: 20, doseUnit: "mcg/kg/dia SC", doseStep: 1,
    gcsf: { min: 2500, frac: 0.25 }, lagDays: 1, riseDays: 3,
    sideEffects: { dorOssea: 0.3, febre: 0.03, alergia: 0.02 } },
  { name: "Ácido Tranexâmico", class: "Antifibrinolítico", doseMin: 250, doseMax: 1500, doseUnit: "mg 8/8h", doseStep: 250, satAt: 1000,
    antifibrinolytic: true, lagDays: 0, riseDays: 0,
    sideEffects: { gi: 0.12, trombose: 0.06, alergia: 0.02 } },
  { name: "Transfusão CH", class: "Concentrado hemácias", doseMin: 1, doseMax: 4, doseUnit: "unidades", doseStep: 1,
    perUnit: { hb: 1.0 }, reticSuppressPerUnit: 0.25, lagDays: 0, riseDays: 0,
    sideEffects: { alergia: 0.08, sobrecargaFerro: 0.08, febre: 0.08, hipotensao: 0.03 } },
  { name: "Transfusão Plaquetas", class: "Concentrado plaquetas", doseMin: 1, doseMax: 10, doseUnit: "unidades randômicas", doseStep: 1,
    perUnit: { plaquetas: 5 }, lagDays: 0, riseDays: 0, holdDays: 0, fadeDays: 4, immuneSensitive: true,
    sideEffects: { alergia: 0.08, febre: 0.1, sobrecargaFerro: 0.01 } },
  { name: "Prednisona", class: "Corticoide", doseMin: 10, doseMax: 120, doseUnit: "mg/dia VO", doseStep: 10,
    add: { plaquetas: 100 }, satPerKg: 1, lagDays: 2, riseDays: 12, holdDays: 14, fadeDays: 14, sustained: 0.3,
    indication: isoThrombocytopenia,
    sideEffects: { corticoide: 0.35, gi: 0.1 } },
  { name: "Imunoglobulina EV (IgIV)", class: "Imunomodulador", doseMin: 0.4, doseMax: 1, doseUnit: "g/kg EV", doseStep: 0.1, satAt: 0.8,
    add: { plaquetas: 80 }, lagDays: 1, riseDays: 2, holdDays: 7, fadeDays: 14,
    indication: isoThrombocytopenia,
    sideEffects: { febre: 0.1, alergia: 0.08, trombose: 0.05 } },
  { name: "Cefepima", class: "Antibiótico (cefalosporina 4ª ger.)", doseMin: 1, doseMax: 2, doseUnit: "g EV 8/8h", doseStep: 1, satAt: 1,
    antimicrobial: true, lagDays: 0, riseDays: 0,
    sideEffects: { gi: 0.1, alergia: 0.05 } },
  { name: "Imatinibe", class: "Inibidor de tirosina-quinase", doseMin: 100, doseMax: 800, doseUnit: "mg/dia VO", doseStep: 100, satAt: 400,
    rel: { leucocitos: -0.89, neutrofilos: -0.89 }, close: { hb: 0.5, plaquetas: 0.5 },
    lagDays: 3, riseDays: 35,
    indication: (l) => (l.leucocitos > 50000 ? 1 : 0.05),
    sideEffects: { mielossupressao: 0.3, gi: 0.25, alergia: 0.05 } },
];

const SIDE_LABELS: Record<SEKey, string> = {
  gi: "GI (náusea/constipação)", alergia: "Reação alérgica", sobrecargaFerro: "Sobrecarga de ferro", febre: "Febre",
  hipotensao: "Hipotensão", hipertensao: "Hipertensão", dorOssea: "Dor óssea", trombose: "Trombose",
  mielossupressao: "Mielossupressão", corticoide: "Hiperglicemia/infecção",
};

export interface SimOpts { weight?: number; sex?: string; naturalCourse?: NaturalCourse }

/** Dias simulados (dia 0 = 1 h depois da conduta). */
export const DAYS = [0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 42, 56];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r1 = (x: number) => +x.toFixed(1);

/** Fator de tempo do efeito (0–1): espera, rampa, platô, queda para `sustained`. */
export function timeFactor(d: HemoDrug, day: number): number {
  if (day < d.lagDays) return 0;
  const rise = d.riseDays <= 0 ? 1 : clamp((day - d.lagDays) / d.riseDays, 0, 1);
  if (d.fadeDays === undefined) return rise;
  const fadeStart = d.lagDays + d.riseDays + (d.holdDays ?? 0);
  if (day <= fadeStart) return rise;
  const s = d.sustained ?? 0;
  return s + (1 - s) * clamp(1 - (day - fadeStart) / d.fadeDays, 0, 1);
}

/** Eficácia pela dose (0–1). */
export function doseEfficacy(d: HemoDrug, dose: number, baseLab: HemoBaseLab, weight: number): number {
  if (d.ganzoni) return clamp(dose / ganzoniDeficit(weight, baseLab.hb), 0, 1);
  if (d.satPerKg) return clamp(dose / weight / d.satPerKg, 0, 1);
  if (d.satAt) return clamp(dose / d.satAt, 0, 1);
  return 1;
}

export interface TrendPoint {
  day: number; hb: number; vcm: number; leucocitos: number; neutrofilos: number; plaquetas: number; reticulocitos: number; ferritina: number;
  /** Índices didáticos (0–100), presentes só quando o perfil do caso os pede. */
  infeccao?: number; sangramento?: number; neuro?: number;
}

export function computeSimulation(drugs: HemoDrug[], doses: number[], baseLab: HemoBaseLab, opts: SimOpts = {}) {
  const weight = opts.weight && opts.weight > 0 ? opts.weight : 70;
  const sex = opts.sex ?? "M";
  const hbT = hbTarget(sex);
  const nat = opts.naturalCourse;
  const immune = isoThrombocytopenia(baseLab) === 1;
  const showInfection = baseLab.neutrofilos < 500;
  const showBleeding = baseLab.plaquetas < 50;
  const showNeuro = baseLab.b12 < 200;

  const natural = (base: number, c: { target: number; days: number } | undefined, day: number) =>
    c ? base + (c.target - base) * clamp(day / c.days, 0, 1) : base;

  const trend: TrendPoint[] = DAYS.map((day) => {
    let hb = baseLab.hb, hbAdd = 0, vcm = baseLab.vcm, ferritina = baseLab.ferritina, retic = baseLab.reticulocitos;
    let neut = natural(baseLab.neutrofilos, nat?.neutrofilos, day);
    let leuc = natural(baseLab.leucocitos, nat?.leucocitos, day);
    let plaq = natural(baseLab.plaquetas, nat?.plaquetas, day);
    let reticMult = 1;
    const neutBase = baseLab.neutrofilos;
    let b12Full = 0, folFull = 0;
    // Fármacos que restauram (ferro, B12, folato...) atuam sobre a MESMA deficiência: vale o de maior efeito (não somam).
    const closed = { hb: 0, vcm: 0, leucocitos: 0, neutrofilos: 0, plaquetas: 0 };
    let covered = false, txa = false;

    drugs.forEach((d, i) => {
      const dose = doses[i] ?? d.doseMin;
      const eff = doseEfficacy(d, dose, baseLab, weight);
      const ind = d.indication ? d.indication(baseLab) : 1;
      const f = timeFactor(d, day);
      const full = eff * ind * f;
      if (d.close) {
        (Object.keys(d.close) as (keyof typeof closed)[]).forEach((k) => { closed[k] = Math.max(closed[k], (d.close![k] ?? 0) * full); });
      }
      if (d.add) {
        if (d.add.hb) hbAdd += d.add.hb * full;
        if (d.add.plaquetas) plaq += d.add.plaquetas * full;
        if (d.add.ferritina) ferritina += d.add.ferritina * full;
      }
      if (d.gcsf) {
        const inc = Math.max(d.gcsf.min, d.gcsf.frac * neutBase) * full;
        neut += inc; leuc += inc;
      }
      if (d.rel) {
        if (d.rel.leucocitos) leuc += baseLab.leucocitos * d.rel.leucocitos * full;
        if (d.rel.neutrofilos) neut += baseLab.neutrofilos * d.rel.neutrofilos * full;
      }
      if (d.perUnit) {
        let ft = f;
        if (d.immuneSensitive && immune) ft = day <= 0 ? 1 : 0; // plaquetopenia imune: horas, não dias
        if (d.perUnit.hb) hbAdd += d.perUnit.hb * dose * (70 / weight) * f;
        if (d.perUnit.plaquetas) plaq += d.perUnit.plaquetas * dose * (d.immuneSensitive && immune ? 0.25 : 1) * ft;
      }
      if (d.retic) {
        const tri = Math.max(0, 1 - Math.abs(day - d.retic.center) / d.retic.half);
        retic += d.retic.peak * tri * eff * ind * (day >= d.lagDays ? 1 : 0);
      }
      if (d.reticSuppressPerUnit) reticMult *= 1 - Math.min(0.8, d.reticSuppressPerUnit * dose);
      if (d.antimicrobial) covered = true;
      if (d.antifibrinolytic && eff > 0) txa = true;
      if (d.neuro === "b12") b12Full += eff * f;
      if (d.neuro === "folato") folFull += eff * f;
    });

    // O que já foi somado (transfusão, EPO) reduz a distância que o ferro/B12 ainda têm a fechar: a Hb não passa do alvo.
    hb += hbAdd + Math.max(0, hbT - baseLab.hb - hbAdd) * Math.min(1, closed.hb);
    vcm += (TARGET.vcm - baseLab.vcm) * Math.min(1, closed.vcm);
    leuc += Math.max(0, TARGET.leucocitos - baseLab.leucocitos) * Math.min(1, closed.leucocitos);
    neut += Math.max(0, TARGET.neutrofilos - baseLab.neutrofilos) * Math.min(1, closed.neutrofilos);
    plaq += Math.max(0, TARGET.plaquetas - baseLab.plaquetas) * Math.min(1, closed.plaquetas);

    // Sem tratamento o dano neurológico progride devagar; B12 faz regredir; folato isolado acelera (e mascara o hemograma).
    const neuroIdx = clamp(40 + 10 * (day / 56) - 20 * Math.min(1, b12Full) + (b12Full === 0 ? 20 * Math.min(1, folFull) : 0), 0, 100);

    hb = clamp(hb, 3, 18);
    vcm = clamp(vcm, 50, 130);
    neut = Math.max(0, neut);
    leuc = Math.max(neut, leuc);
    plaq = Math.max(1, plaq);
    retic = clamp(retic * reticMult, 0, 25);

    const point: TrendPoint = {
      day, hb: r1(hb), vcm: r1(vcm), leucocitos: Math.round(leuc), neutrofilos: Math.round(neut),
      plaquetas: Math.round(plaq), reticulocitos: r1(retic), ferritina: Math.round(ferritina),
    };
    if (showInfection) {
      const ancFactor = neut < 500 ? 1 : neut < 1000 ? 0.6 : 0.35;
      point.infeccao = Math.round(100 * ancFactor * (covered ? 0.25 : 1));
    }
    if (showBleeding) {
      const base = plaq < 10 ? 90 : plaq < 20 ? 70 : plaq < 30 ? 50 : plaq < 50 ? 30 : 10;
      point.sangramento = Math.round(base * (txa ? 0.7 : 1));
    }
    if (showNeuro) point.neuro = Math.round(neuroIdx);
    return point;
  });

  // Efeitos adversos (risco %, escalado pela dose).
  const combined: Record<SEKey, number> = { gi: 0, alergia: 0, sobrecargaFerro: 0, febre: 0, hipotensao: 0, hipertensao: 0, dorOssea: 0, trombose: 0, mielossupressao: 0, corticoide: 0 };
  drugs.forEach((d, i) => {
    const frac = (clamp(doses[i] ?? d.doseMin, d.doseMin, d.doseMax) - d.doseMin) / Math.max(d.doseMax - d.doseMin, 1e-9);
    (Object.keys(d.sideEffects) as SEKey[]).forEach((k) => { combined[k] += (d.sideEffects[k] ?? 0) * (0.5 + 0.8 * frac); });
  });
  const sideEffectData = (Object.keys(SIDE_LABELS) as SEKey[]).map((k) => ({ name: SIDE_LABELS[k], risco: Math.round(Math.min(combined[k] * 100, 100)) }));

  const lastLab = trend[trend.length - 1];
  const hbLow = sex === "M" ? 13.5 : 12;
  const labGauges = [
    { name: "Hb", value: lastLab.hb, unit: "g/dL", refLow: hbLow, refHigh: 17, status: lastLab.hb < hbLow ? "baixo" : lastLab.hb > 17 ? "alto" : "normal" },
    { name: "VCM", value: lastLab.vcm, unit: "fL", refLow: 80, refHigh: 100, status: lastLab.vcm < 80 ? "baixo" : lastLab.vcm > 100 ? "alto" : "normal" },
    { name: "Leucócitos", value: lastLab.leucocitos, unit: "/mm³", refLow: 4000, refHigh: 11000, status: lastLab.leucocitos < 4000 ? "baixo" : lastLab.leucocitos > 11000 ? "alto" : "normal" },
    { name: "Neutrófilos", value: lastLab.neutrofilos, unit: "/mm³", refLow: 1500, refHigh: 7000, status: lastLab.neutrofilos < 500 ? "critico" : lastLab.neutrofilos < 1500 ? "baixo" : lastLab.neutrofilos > 7000 ? "alto" : "normal" },
    { name: "Plaquetas", value: lastLab.plaquetas * 1000, unit: "/mm³", refLow: 150000, refHigh: 400000, status: lastLab.plaquetas < 20 ? "critico" : lastLab.plaquetas < 150 ? "baixo" : lastLab.plaquetas > 400 ? "alto" : "normal" },
    { name: "Reticulócitos", value: lastLab.reticulocitos, unit: "%", refLow: 0.5, refHigh: 2.5, status: lastLab.reticulocitos < 0.5 ? "baixo" : lastLab.reticulocitos > 2.5 ? "alto" : "normal" },
    { name: "Ferritina", value: lastLab.ferritina, unit: "ng/mL", refLow: 30, refHigh: 300, status: lastLab.ferritina < 30 ? "baixo" : lastLab.ferritina > 300 ? "alto" : "normal" },
  ];

  // Leucograma diferencial no último dia: neutrófilos absolutos + o restante repartido pela proporção basal.
  const others = [
    { name: "Linfócitos", base: baseLab.linfocitos }, { name: "Monócitos", base: baseLab.monocitos },
    { name: "Eosinófilos", base: baseLab.eosinofilos }, { name: "Basófilos", base: baseLab.basofilos },
  ];
  const othersBase = others.reduce((a, o) => a + o.base, 0) || 1;
  const nonNeut = Math.max(0, lastLab.leucocitos - lastLab.neutrofilos);
  const leucDifferential = [
    { name: "Neutrófilos", valor: lastLab.neutrofilos, pct: Math.round((lastLab.neutrofilos / Math.max(lastLab.leucocitos, 1)) * 100) },
    ...others.map((o) => ({ name: o.name, valor: Math.round(nonNeut * (o.base / othersBase)), pct: Math.round(((nonNeut * (o.base / othersBase)) / Math.max(lastLab.leucocitos, 1)) * 100) })),
  ];

  return { trend, sideEffectData, labGauges, leucDifferential, lastLab, flags: { showInfection, showBleeding, showNeuro } };
}

/** Texto do valor no cartão (plaquetas e leucócitos com separador de milhar, ferritina inteira). */
export function formatLab(name: string, value: number): string {
  if (name === "Leucócitos" || name === "Neutrófilos" || name === "Plaquetas") return Math.round(value).toLocaleString("pt-BR");
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
