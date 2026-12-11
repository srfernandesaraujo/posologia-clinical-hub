import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ArrowLeft, Sparkles, Loader2, Play, Eye, Beaker, Activity, Heart, Thermometer } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useSimulatorCases } from "@/hooks/useSimulatorCases";
import { useAICaseChallenges } from "@/hooks/useAICaseChallenges";
import { useVirtualRoomCase } from "@/hooks/useVirtualRoomCase";
import { NativeCaseCard } from "@/components/NativeCaseCard";
import { AICaseCard } from "@/components/AICaseCard";
import { ExamBanner } from "@/components/ExamBanner";
import { ExamFeedbackOverlay } from "@/components/ExamFeedbackOverlay";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, Cell } from "recharts";
import SimulatorChallengeMode from "@/components/simulators/SimulatorChallengeMode";
import { SimulatorCasePicker, SimulatorWorkspace, ShellPanel, PatientCard, LabValueTile } from "@/components/simulators/shell/SimulatorShell";
import AdminPromptViewer from "@/components/AdminPromptViewer";
import { ShareToolButton } from "@/components/ShareToolButton";
import { useIsEmbed, useEmbedCaseId } from "@/contexts/EmbedContext";
import { getNativePrompt } from "@/data/nativeSystemPrompts";
import { getAcidoBaseChallenges } from "@/data/simulatorChallenges";

const SLUG = "farmacoterapia-acido-base";

// ─── Drug Database ──────────────────────────────────────────────────
interface ABDrug {
  name: string; class: string;
  doseMin: number; doseMax: number; doseUnit: string; doseStep: number;
  effects: {
    pH: number; hco3: number; pCO2: number; na: number; k: number; ca: number; mg: number; cl: number; lactato: number;
  };
  sideEffects: { hipotensao: number; arritmia: number; sobrecarga: number; hipocalcemia: number; hipernatremia: number };
  hoursToEffect: number;
}

const DRUGS: ABDrug[] = [
  { name: "NaHCO3 8.4%", class: "Alcalinizante", doseMin: 50, doseMax: 300, doseUnit: "mL EV", doseStep: 25, effects: { pH: 0.15, hco3: 8, pCO2: -1, na: 4, k: -0.3, ca: -0.2, mg: 0, cl: 0, lactato: 0 }, sideEffects: { hipotensao: 0.05, arritmia: 0.1, sobrecarga: 0.2, hipocalcemia: 0.15, hipernatremia: 0.2 }, hoursToEffect: 0.5 },
  { name: "KCl 19.1%", class: "Reposição de potássio", doseMin: 10, doseMax: 60, doseUnit: "mEq EV", doseStep: 5, effects: { pH: 0.01, hco3: 0, pCO2: 0, na: 0, k: 1.0, ca: 0, mg: 0, cl: 1, lactato: 0 }, sideEffects: { hipotensao: 0.05, arritmia: 0.25, sobrecarga: 0.05, hipocalcemia: 0, hipernatremia: 0 }, hoursToEffect: 1 },
  // pH/HCO3 neutros de propósito: a hidratação isolada não corrige a acidose da
  // CAD (isso é papel da insulina) — um efeito negativo aqui cancelava
  // exatamente a correção da Insulina + Glicose quando as duas eram usadas
  // juntas (a combinação correta do Caso 1), fazendo os gauges nunca melhorarem.
  { name: "NaCl 0.9%", class: "Cristaloide", doseMin: 250, doseMax: 2000, doseUnit: "mL EV", doseStep: 250, effects: { pH: 0, hco3: 0, pCO2: 0, na: 2, k: 0, ca: 0, mg: 0, cl: 3, lactato: 0 }, sideEffects: { hipotensao: -0.1, arritmia: 0.02, sobrecarga: 0.2, hipocalcemia: 0, hipernatremia: 0.1 }, hoursToEffect: 0.5 },
  { name: "NaCl 3% (hipertônico)", class: "Solução hipertônica", doseMin: 50, doseMax: 300, doseUnit: "mL EV", doseStep: 25, effects: { pH: 0, hco3: 0, pCO2: 0, na: 6, k: -0.2, ca: 0, mg: 0, cl: 5, lactato: 0 }, sideEffects: { hipotensao: -0.05, arritmia: 0.05, sobrecarga: 0.3, hipocalcemia: 0, hipernatremia: 0.35 }, hoursToEffect: 0.5 },
  { name: "Gluconato de Cálcio 10%", class: "Reposição de cálcio", doseMin: 10, doseMax: 40, doseUnit: "mL EV", doseStep: 5, effects: { pH: 0, hco3: 0, pCO2: 0, na: 0, k: 0, ca: 1.5, mg: 0, cl: 0, lactato: 0 }, sideEffects: { hipotensao: 0.05, arritmia: 0.1, sobrecarga: 0.05, hipocalcemia: -0.3, hipernatremia: 0 }, hoursToEffect: 0.25 },
  { name: "MgSO4 50%", class: "Reposição de magnésio", doseMin: 1, doseMax: 4, doseUnit: "g EV", doseStep: 0.5, effects: { pH: 0, hco3: 0, pCO2: 0, na: 0, k: 0.1, ca: -0.2, mg: 1.0, cl: 0, lactato: 0 }, sideEffects: { hipotensao: 0.15, arritmia: 0.05, sobrecarga: 0.05, hipocalcemia: 0.1, hipernatremia: 0 }, hoursToEffect: 0.5 },
  { name: "Furosemida", class: "Diurético de alça", doseMin: 20, doseMax: 200, doseUnit: "mg EV", doseStep: 10, effects: { pH: 0.02, hco3: 2, pCO2: 0, na: -3, k: -0.8, ca: -0.3, mg: -0.3, cl: -4, lactato: 0 }, sideEffects: { hipotensao: 0.25, arritmia: 0.15, sobrecarga: -0.2, hipocalcemia: 0.1, hipernatremia: 0.1 }, hoursToEffect: 0.5 },
  { name: "Insulina Regular + Glicose", class: "Shift de potássio", doseMin: 5, doseMax: 20, doseUnit: "UI + 25g glicose", doseStep: 5, effects: { pH: 0.20, hco3: 14, pCO2: 0, na: 0, k: -1.0, ca: 0, mg: 0, cl: 0, lactato: -0.5 }, sideEffects: { hipotensao: 0.05, arritmia: 0.05, sobrecarga: 0.05, hipocalcemia: 0, hipernatremia: 0 }, hoursToEffect: 0.5 },
  { name: "Poliestirenossulfonato (Sorcal)", class: "Quelante de K+", doseMin: 15, doseMax: 60, doseUnit: "g VO/retal", doseStep: 15, effects: { pH: 0, hco3: 0, pCO2: 0, na: 2, k: -0.8, ca: -0.1, mg: -0.1, cl: 0, lactato: 0 }, sideEffects: { hipotensao: 0.02, arritmia: 0.02, sobrecarga: 0.1, hipocalcemia: 0.05, hipernatremia: 0.15 }, hoursToEffect: 2 },
  // Não move eletrólitos diretamente — sua "ação" observável aqui é o risco de
  // Arritmia no gráfico de efeitos adversos, que computeSimulation ajusta de
  // acordo com o K⁺ atual (competição digoxina/K⁺ pelo sítio da Na⁺/K⁺-ATPase).
  { name: "Digoxina", class: "Glicosídeo cardíaco", doseMin: 0.125, doseMax: 0.5, doseUnit: "mg VO/EV", doseStep: 0.125, effects: { pH: 0, hco3: 0, pCO2: 0, na: 0, k: 0, ca: 0, mg: 0, cl: 0, lactato: 0 }, sideEffects: { hipotensao: 0, arritmia: 0.15, sobrecarga: -0.05, hipocalcemia: 0, hipernatremia: 0 }, hoursToEffect: 1 },
  { name: "Espironolactona", class: "Diurético poupador de potássio", doseMin: 25, doseMax: 100, doseUnit: "mg VO", doseStep: 25, effects: { pH: 0, hco3: 0, pCO2: 0, na: -1, k: 0.4, ca: 0, mg: 0, cl: -1, lactato: 0 }, sideEffects: { hipotensao: 0.05, arritmia: 0.08, sobrecarga: -0.05, hipocalcemia: 0, hipernatremia: 0 }, hoursToEffect: 4 },
];

// ─── Case Type ──────────────────────────────────────────────────────
interface ABCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  created_by?: string; is_marketplace?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; specialGroup: string[] };
  scenario: string;
  baseLab: {
    pH: number; pCO2: number; pO2: number; hco3: number; be: number; lactato: number;
    na: number; k: number; ca: number; mg: number; cl: number; glicemia: number;
  };
  expectedDrugs: string[];
  clinicalTip: string;
  references: string[];
}

const BUILT_IN_CASES: ABCase[] = [
  {
    title: "Caso 1: João Santos",
    difficulty: "Médio",
    patient: { name: "João Santos", age: 28, weight: 72, sex: "M", specialGroup: ["DM1"] },
    scenario: "Homem 28 anos, DM1, admitido com poliúria, polidipsia, náuseas e respiração de Kussmaul. Cetonúria 3+. A gasometria arterial e os eletrólitos revelam os seguintes resultados: pH 7,12, pCO2 20 mmHg, HCO3 6 mEq/L, BE -20, glicemia 420 mg/dL, Na 132 mEq/L, K 5,8 mEq/L, Cl 98 mEq/L.",
    baseLab: { pH: 7.12, pCO2: 20, pO2: 98, hco3: 6, be: -20, lactato: 2.5, na: 132, k: 5.8, ca: 9.0, mg: 1.8, cl: 98, glicemia: 420 },
    expectedDrugs: ["NaCl 0.9%", "Insulina Regular + Glicose"],
    clinicalTip: "Cetoacidose diabética: pH <7.30, HCO3 <15, AG >12, cetonemia. Pilares: (1) NaCl 0.9% 1-2L na 1ª hora, (2) Insulina regular 0.1 UI/kg/h EV (NÃO dar bolus), (3) Reposição de K+ quando K<5.5 mEq/L (ANTES de iniciar insulina se K<3.3). AG = Na - (Cl + HCO3). A respiração de Kussmaul é compensação respiratória para eliminar CO2. Fórmula de Winter: pCO2 esperada = 1.5 × HCO3 + 8 (±2).",
    references: ["ADA 2023 DKA Guidelines", "Kitabchi AE et al. Diabetes Care 2009"],
  },
  {
    title: "Caso 2: Maria Luiza",
    difficulty: "Fácil",
    patient: { name: "Maria Luiza", age: 45, weight: 60, sex: "F", specialGroup: [] },
    scenario: "Mulher 45 anos com vômitos incoercíveis há 4 dias por obstrução pilórica. Desidratada, hipotensa. A gasometria arterial e os eletrólitos revelam os seguintes resultados: pH 7,55, pCO2 48 mmHg, HCO3 42 mEq/L, Na 136 mEq/L, K 2,8 mEq/L, Cl 82 mEq/L.",
    baseLab: { pH: 7.55, pCO2: 48, pO2: 90, hco3: 42, be: 18, lactato: 1.5, na: 136, k: 2.8, ca: 8.5, mg: 1.6, cl: 82, glicemia: 95 },
    expectedDrugs: ["NaCl 0.9%", "KCl 19.1%"],
    clinicalTip: "Alcalose metabólica por vômitos: perda de H⁺ e Cl⁻ gástrico. Classificação: (1) Cloro-responsiva (Cl urinário <20): vômitos, SNG — tratar com NaCl 0.9%; (2) Cloro-resistente (Cl urinário >20): hiperaldosteronismo, Cushing. A hipocalemia é causa E consequência da alcalose (shift transcelular de H⁺/K⁺). Repor K⁺ é essencial para corrigir a alcalose.",
    references: ["Harrison's Cap. 51", "Luke RG, Galla JH. NEJM 2012"],
  },
  {
    title: "Caso 3: Sebastião Gomes",
    difficulty: "Difícil",
    patient: { name: "Sebastião Gomes", age: 78, weight: 65, sex: "M", specialGroup: ["Insuficiência Cardíaca Congestiva", "Fibrilação Atrial"] },
    scenario: "Idoso 78 anos, com insuficiência cardíaca congestiva e fibrilação atrial crônica, em uso de digoxina 0.25 mg/dia e furosemida 40 mg/dia. Chega com náuseas, visão amarelada e bigeminismo no ECG. A gasometria arterial e os eletrólitos revelam os seguintes resultados: pH 7,48, pCO2 44 mmHg, HCO3 32 mEq/L, K 2,6 mEq/L, Mg 1,2 mEq/L, Ca 8,8 mg/dL.",
    baseLab: { pH: 7.48, pCO2: 44, pO2: 88, hco3: 32, be: 8, lactato: 1.2, na: 138, k: 2.6, ca: 8.8, mg: 1.2, cl: 94, glicemia: 105 },
    expectedDrugs: ["KCl 19.1%", "MgSO4 50%"],
    clinicalTip: "Hipocalemia (K<3.5) + digoxina = emergência. A digoxina inibe a Na⁺/K⁺-ATPase; a hipocalemia POTENCIALIZA esse efeito (mais sítios de ligação livres), causando intoxicação mesmo com nível sérico 'normal' de digoxina. Repor K⁺ (alvo >4.0) e Mg²⁺ (a hipomagnesemia refratariza a hipocalemia). A furosemida causa perda urinária de K⁺, Mg²⁺ e Ca²⁺.",
    references: ["Rang & Dale Cap. 21", "Eichhorn EJ, Gheorghiade M. JACC 2002"],
  },
  {
    title: "Caso 4: Paulo Roberto",
    difficulty: "Difícil",
    patient: { name: "Paulo Roberto", age: 62, weight: 90, sex: "M", specialGroup: ["DRC G4", "HAS"] },
    scenario: "Homem 62 anos, DRC estágio 4 (TFG 22), HAS, em uso de enalapril + espironolactona. ECG com ondas T apiculadas e alargamento do QRS. A gasometria arterial e os eletrólitos revelam os seguintes resultados: pH 7,28, pCO2 32 mmHg, HCO3 15 mEq/L, K 7,2 mEq/L, Na 134 mEq/L, Cl 108 mEq/L.",
    baseLab: { pH: 7.28, pCO2: 32, pO2: 92, hco3: 15, be: -10, lactato: 1.8, na: 134, k: 7.2, ca: 8.2, mg: 2.5, cl: 108, glicemia: 130 },
    expectedDrugs: ["Gluconato de Cálcio 10%", "Insulina Regular + Glicose"],
    clinicalTip: "Hipercalemia >6.5 com alterações ECG = emergência. Protocolo: (1) Gluconato de cálcio 10% 10-20 mL EV em 2-5 min — ESTABILIZA a membrana cardíaca (efeito em 1-3 min, duração 30-60 min); (2) Insulina regular 10 UI + Glicose 25g EV — SHIFT transcelular de K⁺ (efeito em 15-30 min); (3) NaHCO3 se acidose; (4) Poliestirenossulfonato ou diálise para REMOÇÃO definitiva. O gluconato de cálcio NÃO reduz o K⁺ — apenas protege o coração.",
    references: ["AHA ACLS Guidelines", "Palmer BF. NEJM 2004"],
  },
  {
    title: "Caso 5: Teresa Alves",
    difficulty: "Médio",
    patient: { name: "Teresa Alves", age: 68, weight: 55, sex: "F", specialGroup: ["Pós-op neuro"] },
    scenario: "Mulher 68 anos, 3º dia pós-operatório de ressecção de meningioma. Sonolenta, confusa, convulsão tônico-clônica. A gasometria arterial e os eletrólitos revelam os seguintes resultados: pH 7,38, pCO2 38 mmHg, HCO3 23 mEq/L, Na 118 mEq/L, osmolaridade sérica 255 mOsm/kg. Osmolaridade urinária 650 mOsm/kg e Na urinário 85 mEq/L. Ao exame: PA 130x80 mmHg, FC 76 bpm, mucosas úmidas, sem edema.",
    baseLab: { pH: 7.38, pCO2: 38, pO2: 94, hco3: 23, be: -1, lactato: 0.8, na: 118, k: 3.8, ca: 9.0, mg: 1.9, cl: 85, glicemia: 100 },
    expectedDrugs: ["NaCl 3% (hipertônico)"],
    clinicalTip: "Hiponatremia grave (<120 + sintomas neurológicos) = emergência. Na SIADH: euvolêmica, osmolaridade urinária >100, Na urinário >40. Tratamento: NaCl 3% — bolus 100 mL em 10 min (pode repetir 2x se convulsão). REGRA DE OURO: não corrigir >8-10 mEq/L em 24h (risco de mielinólise pontina osmótica). Fórmula de Adrogue-Madias: ΔNa = (Na infusão - Na paciente) / (ACT + 1).",
    references: ["Harrison's Cap. 49", "Sterns RH. NEJM 2015"],
  },
];

// ─── Engine ──────────────────────────────────────────────────────────
// Água corporal total (fração do peso) para Adrogué-Madias: homem adulto 0,6;
// mulher adulta e homem idoso 0,5; mulher idosa 0,45.
function tbwFraction(age: number, sex: string): number {
  const female = String(sex).toUpperCase().startsWith("F");
  const elderly = age >= 65;
  if (female) return elderly ? 0.45 : 0.5;
  return elderly ? 0.5 : 0.6;
}

// patient é OPCIONAL: sem ele (casos antigos/de IA sem peso) o NaCl 3% mantém o efeito fixo.
// Com ele, Na⁺ e Cl⁻ subidos pelo NaCl 3% seguem Adrogué-Madias:
//   Δ por litro = (513 − valor basal) / (ACT + 1), proporcional ao volume infundido.
// Assim o número do painel bate com a conta que o aluno faz com os dados do caso.
function computeSimulation(drugs: ABDrug[], doses: number[], baseLab: ABCase["baseLab"], hours: number = 24, patient?: { weight: number; age: number; sex: string }) {
  const agBase = baseLab.na - (baseLab.cl + baseLab.hco3);
  // A insulina só "recupera" HCO₃⁻/pH/lactato quando há ânions de cetoácido a metabolizar
  // (AG alto, ex.: cetoacidose). Em acidose hiperclorêmica (AG normal) ela só desloca K⁺.
  const insulinCorrectsAcid = agBase > 16;
  const tbw = patient ? patient.weight * tbwFraction(patient.age, patient.sex) : 0;
  const timeline = Array.from({ length: hours + 1 }, (_, i) => i);

  const labTrend: { hour: number; pH: number; hco3: number; pCO2: number; na: number; k: number; ca: number; mg: number; cl: number; lactato: number }[] = [];

  for (const h of timeline) {
    let pH = baseLab.pH;
    let hco3 = baseLab.hco3;
    let pCO2 = baseLab.pCO2;
    let na = baseLab.na;
    let k = baseLab.k;
    let ca = baseLab.ca;
    let mg = baseLab.mg;
    let cl = baseLab.cl;
    let lactato = baseLab.lactato;

    // First pass: apply only the Mg²⁺ contribution this hour, so the KCl
    // pass below can react to the CURRENT Mg²⁺ level — hipomagnesemia
    // mantém o canal ROMK renal hiperativo e torna a reposição de K⁺
    // refratária até o magnésio ser corrigido.
    drugs.forEach((d, i) => {
      const range = Math.max(d.doseMax - d.doseMin, 1);
      const doseFrac = 0.65 + Math.min(1, Math.max(0, (doses[i] - d.doseMin) / range)) * 0.35;
      const progress = Math.min(1, Math.max(0, (h - d.hoursToEffect) / Math.max(1, 4)));
      if (h >= d.hoursToEffect) mg += d.effects.mg * doseFrac * progress;
    });
    const mgLow = mg < 1.5;

    drugs.forEach((d, i) => {
      // Therapeutic intensity: 65% at doseMin → 100% at doseMax, so switching
      // between drugs at default dose already produces visible curve changes.
      const range = Math.max(d.doseMax - d.doseMin, 1);
      const doseFrac = 0.65 + Math.min(1, Math.max(0, (doses[i] - d.doseMin) / range)) * 0.35;
      const progress = Math.min(1, Math.max(0, (h - d.hoursToEffect) / Math.max(1, 4)));
      if (h >= d.hoursToEffect) {
        const isInsulin = d.name === "Insulina Regular + Glicose";
        const acidGate = isInsulin && !insulinCorrectsAcid ? 0 : 1;
        const hyperSaline = d.name === "NaCl 3% (hipertônico)" && tbw > 0;
        const volL = doses[i] / 1000;
        pH += d.effects.pH * doseFrac * progress * acidGate;
        hco3 += d.effects.hco3 * doseFrac * progress * acidGate;
        pCO2 += d.effects.pCO2 * doseFrac * progress;
        na += hyperSaline ? volL * (513 - baseLab.na) / (tbw + 1) * progress : d.effects.na * doseFrac * progress;
        const kEffect = (d.name === "KCl 19.1%" && mgLow) ? d.effects.k * 0.35 : d.effects.k;
        k += kEffect * doseFrac * progress;
        ca += d.effects.ca * doseFrac * progress;
        cl += hyperSaline ? volL * (513 - baseLab.cl) / (tbw + 1) * progress : d.effects.cl * doseFrac * progress;
        lactato += d.effects.lactato * doseFrac * progress * acidGate;
      }
    });

    // Henderson-Hasselbalch constraint
    pH = Math.max(6.8, Math.min(7.8, pH));
    hco3 = Math.max(2, Math.min(50, hco3));
    pCO2 = Math.max(10, Math.min(90, pCO2));
    na = Math.max(100, Math.min(165, na));
    k = Math.max(1.5, Math.min(9, k));
    ca = Math.max(5, Math.min(14, ca));
    mg = Math.max(0.5, Math.min(5, mg));
    cl = Math.max(70, Math.min(130, cl));
    lactato = Math.max(0, Math.min(20, lactato));

    labTrend.push({
      hour: h,
      pH: Math.round(pH * 100) / 100,
      hco3: Math.round(hco3 * 10) / 10,
      pCO2: Math.round(pCO2 * 10) / 10,
      na: Math.round(na * 10) / 10,
      k: Math.round(k * 10) / 10,
      ca: Math.round(ca * 10) / 10,
      mg: Math.round(mg * 10) / 10,
      cl: Math.round(cl * 10) / 10,
      lactato: Math.round(lactato * 10) / 10,
    });
  }

  const lastLab = labTrend[labTrend.length - 1];

  // Side effects
  const combinedSE = { hipotensao: 0, arritmia: 0, sobrecarga: 0, hipocalcemia: 0, hipernatremia: 0 };
  // A toxicidade da digoxina (competição pelo sítio do K⁺ na Na⁺/K⁺-ATPase) fica
  // numa barra PRÓPRIA, separada da "Arritmia" geral — assim o aluno enxerga os
  // dois fenômenos (competição da digoxina x risco de infundir K⁺/outros
  // fármacos) diretamente no gráfico, sem precisar decompor um número somado.
  let digoxinaRisk = 0;
  drugs.forEach((d, i) => {
    const range = Math.max(d.doseMax - d.doseMin, 1);
    const doseFrac = 0.65 + Math.min(1, Math.max(0, (doses[i] - d.doseMin) / range)) * 0.35;
    if (d.name === "Digoxina") {
      // Quanto menor o K⁺ sérico, mais sítios livres na bomba para a digoxina
      // se ligar, e maior sua toxicidade — independente da dose de digoxina.
      const kFactor = Math.max(0.2, Math.min(3.0, 8.5 - lastLab.k * 2.3));
      digoxinaRisk += d.sideEffects.arritmia * doseFrac * kFactor;
      combinedSE.hipotensao += d.sideEffects.hipotensao * doseFrac;
      combinedSE.sobrecarga += d.sideEffects.sobrecarga * doseFrac;
      combinedSE.hipocalcemia += d.sideEffects.hipocalcemia * doseFrac;
      combinedSE.hipernatremia += d.sideEffects.hipernatremia * doseFrac;
    } else {
      (Object.keys(combinedSE) as (keyof typeof combinedSE)[]).forEach(key => {
        combinedSE[key] += d.sideEffects[key] * doseFrac;
      });
    }
  });
  const sideEffectData = [
    { name: "Hipotensão", risco: Math.round(Math.min(Math.max(combinedSE.hipotensao, 0) * 100, 100)) },
    { name: "Arritmia", risco: Math.round(Math.min(Math.max(combinedSE.arritmia, 0) * 100, 100)) },
    { name: "Toxicidade Digitálica", risco: Math.round(Math.min(Math.max(digoxinaRisk, 0) * 100, 100)) },
    { name: "Sobrecarga volêmica", risco: Math.round(Math.min(combinedSE.sobrecarga * 100, 100)) },
    { name: "Hipocalcemia", risco: Math.round(Math.min(Math.max(combinedSE.hipocalcemia, 0) * 100, 100)) },
    { name: "Hipernatremia", risco: Math.round(Math.min(combinedSE.hipernatremia * 100, 100)) },
  ];

  const ag = Math.round((lastLab.na - (lastLab.cl + lastLab.hco3)) * 10) / 10;

  // Gasometry gauges
  const gasGauges = [
    { name: "pH", value: lastLab.pH, unit: "", refLow: 7.35, refHigh: 7.45, status: lastLab.pH < 7.35 ? "baixo" : lastLab.pH > 7.45 ? "alto" : "normal" },
    { name: "pCO₂", value: lastLab.pCO2, unit: "mmHg", refLow: 35, refHigh: 45, status: lastLab.pCO2 < 35 ? "baixo" : lastLab.pCO2 > 45 ? "alto" : "normal" },
    { name: "HCO₃⁻", value: lastLab.hco3, unit: "mEq/L", refLow: 22, refHigh: 26, status: lastLab.hco3 < 22 ? "baixo" : lastLab.hco3 > 26 ? "alto" : "normal" },
    { name: "AG", value: ag, unit: "mEq/L", refLow: 8, refHigh: 12, status: ag > 12 ? "alto" : ag < 8 ? "baixo" : "normal" },
  ];

  const electrolyteGauges = [
    { name: "Na⁺", value: lastLab.na, unit: "mEq/L", refLow: 135, refHigh: 145, status: lastLab.na < 135 ? "baixo" : lastLab.na > 145 ? "alto" : "normal" },
    { name: "K⁺", value: lastLab.k, unit: "mEq/L", refLow: 3.5, refHigh: 5.0, status: lastLab.k < 3.5 ? "baixo" : lastLab.k > 5.0 ? "alto" : "normal" },
    { name: "Ca²⁺", value: lastLab.ca, unit: "mg/dL", refLow: 8.5, refHigh: 10.5, status: lastLab.ca < 8.5 ? "baixo" : lastLab.ca > 10.5 ? "alto" : "normal" },
    { name: "Mg²⁺", value: lastLab.mg, unit: "mg/dL", refLow: 1.7, refHigh: 2.2, status: lastLab.mg < 1.7 ? "baixo" : lastLab.mg > 2.2 ? "alto" : "normal" },
    { name: "Cl⁻", value: lastLab.cl, unit: "mEq/L", refLow: 98, refHigh: 106, status: lastLab.cl < 98 ? "baixo" : lastLab.cl > 106 ? "alto" : "normal" },
    { name: "Lactato", value: lastLab.lactato, unit: "mmol/L", refLow: 0, refHigh: 2.0, status: lastLab.lactato > 2.0 ? "alto" : "normal" },
  ];

  return { labTrend, sideEffectData, gasGauges, electrolyteGauges, lastLab, ag };
}

// ─── Gauge ─────────────────────────────────────────────────────────
function LabGauge({ name, value, unit, status }: { name: string; value: number; unit: string; status: string }) {
  const color = status === "baixo" ? "text-destructive" : status === "alto" ? "text-chart-5" : "text-green-500";
  const bg = status === "baixo" ? "bg-destructive/10 border-destructive/30" : status === "alto" ? "bg-chart-5/10 border-chart-5/30" : "bg-green-500/10 border-green-500/30";
  const label = status === "baixo" ? "▼ BAIXO" : status === "alto" ? "▲ ALTO" : "● NORMAL";
  return (
    <div className={`rounded-lg border p-3 text-center ${bg}`}>
      <p className="text-xs text-muted-foreground font-medium">{name}</p>
      <p className={`text-xl font-bold ${color}`}>{value}</p>
      <p className="text-xs text-muted-foreground">{unit}</p>
      <Badge variant="outline" className={`text-[10px] mt-1 ${color}`}>{label}</Badge>
    </div>
  );
}

// ─── Main ───────────────────────────────────────────────────────────
export default function SimuladorAcidoBase() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<ABCase | null>(null);

  const aiChallengeSet = useAICaseChallenges(activeCase);
  const isEmbed = useIsEmbed();
  const embedCaseId = useEmbedCaseId();
  useEffect(() => {
    if (isEmbed && embedCaseId && !activeCase) {
      const decoded = decodeURIComponent(embedCaseId);
      const found = BUILT_IN_CASES.find((c: any) => c.title === decoded);
      if (found) setActiveCase(found as any);
    }
  }, [isEmbed, embedCaseId, activeCase]);
  const [selectedDrugIndices, setSelectedDrugIndices] = useState<number[]>([0]);
  const [drugDoses, setDrugDoses] = useState<number[]>([DRUGS[0].doseMin]);
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  const selectedDrugs = selectedDrugIndices.map(i => DRUGS[i]);

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({
        id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI,
        patient: cd.patient ?? { name: "Paciente", age: 40, weight: 70, sex: "M", specialGroup: [] },
        scenario: cd.scenario ?? "", baseLab: cd.baseLab ?? BUILT_IN_CASES[0].baseLab,
        expectedDrugs: cd.expectedDrugs ?? [], clinicalTip: cd.clinicalTip ?? "", references: cd.references ?? [],
      });
    }
  }, [virtualRoomCase]);

  useEffect(() => {
    if (activeCase) {
      setSelectedDrugIndices([0]);
      setDrugDoses([DRUGS[0].doseMin]);
      setRunning(false);
      setAnimStep(0);
    }
  }, [activeCase]);

  const simulation = useMemo(() =>
    computeSimulation(selectedDrugs, drugDoses, activeCase?.baseLab ?? BUILT_IN_CASES[0].baseLab, 24, activeCase?.patient),
    [selectedDrugs, drugDoses, activeCase?.baseLab, activeCase?.patient]
  );

  const displayTrend = useMemo(() => running ? simulation.labTrend.slice(0, animStep + 1) : simulation.labTrend, [running, animStep, simulation.labTrend]);

  useEffect(() => {
    if (!running) return;
    if (animStep >= simulation.labTrend.length - 1) { setRunning(false); return; }
    const t = setTimeout(() => setAnimStep(s => s + 1), 100);
    return () => clearTimeout(t);
  }, [running, animStep, simulation.labTrend.length]);

  const handleStart = () => { setAnimStep(0); setRunning(true); };

  const addDrug = (idx: number) => {
    if (!selectedDrugIndices.includes(idx)) {
      setSelectedDrugIndices(prev => [...prev, idx]);
      setDrugDoses(prev => [...prev, DRUGS[idx].doseMin]);
    }
  };
  const removeDrug = (pos: number) => {
    if (selectedDrugIndices.length <= 1) return;
    setSelectedDrugIndices(prev => prev.filter((_, i) => i !== pos));
    setDrugDoses(prev => prev.filter((_, i) => i !== pos));
  };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return 0;
    const drugNames = selectedDrugs.map(d => d.name);
    const expectedFound = activeCase.expectedDrugs.filter(e => drugNames.includes(e)).length;
    const phNorm = simulation.lastLab.pH >= 7.35 && simulation.lastLab.pH <= 7.45;
    const s = lastScore;
    const decisions: SimDecision[] = [
      { label: "Fármacos selecionados", userChoice: drugNames.join(", ") || "Nenhum", idealChoice: activeCase.expectedDrugs.join(", "), correct: expectedFound === activeCase.expectedDrugs.length, category: "Seleção farmacológica" },
      { label: "pH normalizado", userChoice: `pH: ${simulation.lastLab.pH}`, idealChoice: "7.35-7.45", correct: phNorm, category: "Desfecho" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions("farmacoterapia-acido-base", decisions) });
    return s;
  }, [activeCase, selectedDrugs, simulation, submitted, submitResults, lastScore]);

  useEffect(() => {
    if (challengeCompleted && !submitted && activeCase) {
      handleFinish();
    }
  }, [challengeCompleted]);

  useEffect(() => {
    if (isVirtualRoom && submitted) {
      const t = setTimeout(() => navigate("/"), ROOM_EXIT_DELAY_MS);
      return () => clearTimeout(t);
    }
  }, [isVirtualRoom, submitted, navigate]);

  const loadAICase = (c: any) => setActiveCase({
    id: c.id, title: c.title, difficulty: c.difficulty, isAI: true,
    patient: c.patient ?? { name: "Paciente", age: 40, weight: 70, sex: "M", specialGroup: [] },
    scenario: c.scenario ?? "", baseLab: c.baseLab ?? BUILT_IN_CASES[0].baseLab,
    expectedDrugs: c.expectedDrugs ?? [], clinicalTip: c.clinicalTip ?? "", references: c.references ?? [],
  });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug="farmacoterapia-acido-base"
        title="Distúrbios Ácido-Base e Eletrólitos"
        description="Interprete gasometrias, identifique o distúrbio e corrija com farmacoterapia guiada pelo laboratório."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="farmacoterapia-acido-base" toolName="Distúrbios Ácido-Base e Eletrólitos" /><AdminPromptViewer toolSlug="sim-farmacoterapia-acido-base" toolName="Ácido-Base" toolType="simulator" prompt={getNativePrompt("sim-farmacoterapia-acido-base") || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && (
          <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">
            {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA
          </Button>
        )}
      >
        {BUILT_IN_CASES.map((c, i) => (<NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />))}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => (
          <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />
        ))}
      </SimulatorCasePicker>
    );
  }

  const activeCaseIndex = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
  const tooltipProps = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }, labelStyle: { color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" } };
  const baseRows: [string, string][] = [
    ["pH", `${activeCase.baseLab.pH}`], ["pCO₂", `${activeCase.baseLab.pCO2} mmHg`], ["pO₂", `${activeCase.baseLab.pO2} mmHg`], ["HCO₃⁻", `${activeCase.baseLab.hco3} mEq/L`],
    ["BE", `${activeCase.baseLab.be}`], ["Lactato", `${activeCase.baseLab.lactato} mmol/L`], ["Na⁺", `${activeCase.baseLab.na} mEq/L`], ["K⁺", `${activeCase.baseLab.k} mEq/L`],
    ["Ca²⁺", `${activeCase.baseLab.ca} mg/dL`], ["Mg²⁺", `${activeCase.baseLab.mg} mg/dL`], ["Cl⁻", `${activeCase.baseLab.cl} mEq/L`], ["Glicemia", `${activeCase.baseLab.glicemia} mg/dL`],
  ];

  return (
    <SimulatorWorkspace
      slug="farmacoterapia-acido-base"
      simulatorName="Distúrbios Ácido-Base e Eletrólitos"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<ShareToolButton toolSlug="farmacoterapia-acido-base" toolName="Distúrbios Ácido-Base e Eletrólitos" caseId={activeCase.title} />}
      banners={<>
        {examFeedback && <ExamFeedbackOverlay score={examFeedback.score} simulatorSlug={SLUG} caseTitle={examFeedback.caseTitle} examProgress={examProgress!} onProceed={proceedToNext} isFinalActivity={examFeedback.isFinalActivity} />}
        <ExamBanner simulatorSlug={SLUG} caseTitle={activeCase.title} examProgress={examProgress} />
      </>}
      patient={<>
        <PatientCard
          name={activeCase.patient.name}
          age={activeCase.patient.age}
          weight={activeCase.patient.weight}
          sex={activeCase.patient.sex}
          scenario={activeCase.scenario}
          extra={activeCase.patient.specialGroup.length > 0 && <div className="flex flex-wrap gap-1.5">{activeCase.patient.specialGroup.map(g => <span key={g} className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium">{g}</span>)}</div>}
        />
        <ShellPanel title="Gasometria e eletrólitos iniciais">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
            {baseRows.map(([k, v]) => (
              <div key={k} className="flex min-w-0 items-baseline justify-between gap-2 border-b border-border/50 pb-1">
                <dt className="truncate text-muted-foreground">{k}</dt>
                <dd className="font-mono font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </ShellPanel>
      </>}
      stage={<>
        <ShellPanel title="Gasometria arterial após o tratamento" icon={<Beaker />}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{simulation.gasGauges.map(g => <LabValueTile key={g.name} {...g} />)}</div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Eletrólitos</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{simulation.electrolyteGauges.map(g => <LabValueTile key={g.name} {...g} />)}</div>
          </div>
        </ShellPanel>

        <ShellPanel title="Tendência laboratorial em 24 h" aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <div className="space-y-4">
            <p className="text-sm font-semibold">pH e HCO₃⁻</p>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={displayTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="hour" label={{ value: "Hora", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="ph" domain={[(dataMin: number) => Math.max(6.8, dataMin - 0.05), (dataMax: number) => Math.min(7.8, dataMax + 0.05)]} label={{ value: "pH", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="hco3" orientation="right" domain={[(dataMin: number) => Math.max(0, Math.floor(dataMin - 2)), (dataMax: number) => Math.ceil(dataMax + 2)]} label={{ value: "HCO₃⁻", angle: 90, position: "insideRight" }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip {...tooltipProps} />
                <Legend />
                <ReferenceLine yAxisId="ph" y={7.35} stroke="hsl(var(--chart-3))" strokeDasharray="5 5" />
                <ReferenceLine yAxisId="ph" y={7.45} stroke="hsl(var(--chart-3))" strokeDasharray="5 5" />
                <Line yAxisId="ph" type="monotone" dataKey="pH" name="pH" stroke="hsl(var(--primary))" dot={false} strokeWidth={2.5} />
                <Line yAxisId="hco3" type="monotone" dataKey="hco3" name="HCO₃⁻" stroke="hsl(var(--chart-2))" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
            <p className="text-sm font-semibold">Eletrólitos: Na⁺ e K⁺</p>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={displayTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="hour" label={{ value: "Hora", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="na" domain={[(dataMin: number) => Math.max(100, Math.floor(dataMin - 3)), (dataMax: number) => Math.min(165, Math.ceil(dataMax + 3))]} label={{ value: "Na⁺", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="k" orientation="right" domain={[(dataMin: number) => Math.max(1.5, dataMin - 0.5), (dataMax: number) => Math.min(9, dataMax + 0.5)]} label={{ value: "K⁺", angle: 90, position: "insideRight" }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip {...tooltipProps} />
                <Legend />
                <ReferenceLine yAxisId="k" y={3.5} stroke="hsl(var(--destructive))" strokeDasharray="5 5" />
                <ReferenceLine yAxisId="k" y={5.0} stroke="hsl(var(--destructive))" strokeDasharray="5 5" />
                <Line yAxisId="na" type="monotone" dataKey="na" name="Na⁺" stroke="hsl(var(--chart-4))" dot={false} strokeWidth={2} />
                <Line yAxisId="k" type="monotone" dataKey="k" name="K⁺" stroke="hsl(var(--chart-5))" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ShellPanel>

        <ShellPanel title="Risco de efeitos adversos (%)">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={simulation.sideEffectData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 10 }} />
              <YAxis domain={[0, 100]} label={{ value: "Risco (%)", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Bar dataKey="risco" name="Risco (%)" radius={[4, 4, 0, 0]}>
                {simulation.sideEffectData.map((e: any, i: number) => <Cell key={i} fill={e.risco > 30 ? "hsl(var(--status-crit))" : e.risco > 15 ? "hsl(var(--status-warn))" : "hsl(var(--status-ok))"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ShellPanel>
      </>}
      controls={
        <ShellPanel title="Intervenção farmacológica">
          <div className="space-y-4">
            {selectedDrugIndices.map((dIdx, pos) => {
              const d = DRUGS[dIdx];
              return (
                <div key={pos} className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex items-center gap-2">
                    <Select value={String(dIdx)} onValueChange={v => {
                      const newIdx = Number(v);
                      setSelectedDrugIndices(prev => prev.map((old, i) => i === pos ? newIdx : old));
                      setDrugDoses(prev => prev.map((old, i) => i === pos ? DRUGS[newIdx].doseMin : old));
                    }}>
                      <SelectTrigger className="flex-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {DRUGS.map((dr, i) => <SelectItem key={i} value={String(i)}>{dr.name} ({dr.class})</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {selectedDrugIndices.length > 1 && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => removeDrug(pos)} aria-label={`Remover ${d.name}`}>✕</Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{drugDoses[pos]} {d.doseUnit}</span></div>
                    <Slider value={[drugDoses[pos]]} onValueChange={([v]) => setDrugDoses(prev => prev.map((old, i) => i === pos ? v : old))} min={d.doseMin} max={d.doseMax} step={d.doseStep} />
                    <div className="flex justify-between text-[10px] text-muted-foreground"><span>{d.doseMin}</span><span>{d.doseMax} {d.doseUnit}</span></div>
                  </div>
                </div>
              );
            })}
            {selectedDrugIndices.length < 5 && (
              <Select onValueChange={v => addDrug(Number(v))}>
                <SelectTrigger><SelectValue placeholder="+ Adicionar fármaco" /></SelectTrigger>
                <SelectContent>
                  {DRUGS.filter((_, i) => !selectedDrugIndices.includes(i)).map((d) => (
                    <SelectItem key={DRUGS.indexOf(d)} value={String(DRUGS.indexOf(d))}>{d.name} ({d.class})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}>
              <Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 24 h"}
            </Button>
          </div>
        </ShellPanel>
      }
      challenge={
        <SimulatorChallengeMode
          challengeSet={getAcidoBaseChallenges(activeCaseIndex >= 0 ? activeCaseIndex : undefined)} customChallengeSet={aiChallengeSet}
          patient={{
            name: activeCase.patient.name,
            age: activeCase.patient.age,
            sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
            scenario: activeCase.scenario,
            // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
            buildFacts: () => {
              const b = activeCase.baseLab; const l = simulation.lastLab;
              const dir = (a: number, z: number) => (z < a ? "cai" : z > a ? "sobe" : "fica igual");
              const agBase = Math.round((b.na - (b.cl + b.hco3)) * 10) / 10;
              const prescricao = selectedDrugs.map((d, i) => `${d.name} ${drugDoses[i]} ${d.doseUnit}`).join(" + ");
              const facts = [
                `Conduta montada pelo grupo no simulador: ${prescricao}.`,
                `Gasometria e eletrólitos no início: pH ${b.pH}, pCO2 ${b.pCO2} mmHg, HCO3 ${b.hco3} mEq/L, ânion gap ${agBase} mEq/L, Na ${b.na} mEq/L, K ${b.k} mEq/L, Mg ${b.mg} mg/dL.`,
                `Projeção em 24 h com essa conduta: pH ${l.pH}, pCO2 ${l.pCO2} mmHg, HCO3 ${l.hco3} mEq/L, ânion gap ${simulation.ag} mEq/L, Na ${l.na} mEq/L, K ${l.k} mEq/L, Mg ${l.mg} mg/dL.`,
                `Em relação ao início, o pH ${dir(b.pH, l.pH)}, o K ${dir(b.k, l.k)} e o Na ${dir(b.na, l.na)}.`,
              ];
              const risks = simulation.sideEffectData.filter((s: any) => s.risco > 0).map((s: any) => `${s.name} ${s.risco}%`);
              if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
              return facts;
            },
          }}
          simulatorState={{
            drugs: selectedDrugs.map(d => d.name),
            drugClasses: selectedDrugs.map(d => d.class),
            doses: drugDoses,
            gasGauges: simulation.gasGauges,
            electrolyteGauges: simulation.electrolyteGauges,
            sideEffectData: simulation.sideEffectData,
            labTrend: simulation.labTrend,
            lastLab: simulation.lastLab,
            baseLab: activeCase.baseLab,
            ag: simulation.ag,
          }}
          onComplete={(score, total) => { setLastScore(total > 0 ? Math.round((score / total) * 100) : 0); setChallengeCompleted(true); }}
        />
      }
      footer={isVirtualRoom && submitted && (
        !showFeedback ? (
          <div className="space-y-2">
            <Button onClick={() => setShowFeedback(true)} variant="outline" className="w-full gap-2"><Eye className="h-4 w-4" /> Mostrar resultados</Button>
            <p className="text-center text-xs text-muted-foreground">Resultados enviados ✓ — redirecionando em 5 min…</p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-center">
              <div className={`text-3xl font-bold ${lastScore >= 80 ? "text-status-ok" : lastScore >= 50 ? "text-status-warn" : "text-status-crit"}`}>{lastScore}%</div>
              <p className="text-sm text-muted-foreground">{lastScore >= 80 ? "🏆 Excelente!" : lastScore >= 50 ? "📈 Bom, pode melhorar" : "⚠️ Revise os conceitos"}</p>
            </div>
            <p className="text-center text-xs text-muted-foreground">Redirecionando em 5 min…</p>
          </div>
        )
      )}
    />
  );
}
