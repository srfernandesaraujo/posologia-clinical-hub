import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Sparkles, Loader2, Play, Eye, Droplets, Activity, ShieldAlert } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useSimulatorCases } from "@/hooks/useSimulatorCases";
import { useAICaseChallenges } from "@/hooks/useAICaseChallenges";
import { useVirtualRoomCase } from "@/hooks/useVirtualRoomCase";
import { NativeCaseCard } from "@/components/NativeCaseCard";
import { AICaseCard } from "@/components/AICaseCard";
import { ExamBanner } from "@/components/ExamBanner";
import { ExamFeedbackOverlay } from "@/components/ExamFeedbackOverlay";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from "recharts";
import SimulatorChallengeMode from "@/components/simulators/SimulatorChallengeMode";
import { SimulatorCasePicker, SimulatorWorkspace, ShellPanel, PatientCard, LabValueTile } from "@/components/simulators/shell/SimulatorShell";
import AdminPromptViewer from "@/components/AdminPromptViewer";
import { ShareToolButton } from "@/components/ShareToolButton";
import { useIsEmbed, useEmbedCaseId } from "@/contexts/EmbedContext";
import { getNativePrompt } from "@/data/nativeSystemPrompts";
import { getRenalChallenges } from "@/data/simulatorChallenges";

const SLUG = "farmacoterapia-renal";

interface RenalDrug {
  name: string; class: string;
  doseMin: number; doseMax: number; doseUnit: string; doseStep: number;
  effects: { creatinina: number; ureia: number; k: number; na: number };
  sideEffects: { nefrotox: number; ototox: number; gi: number; hipocalemia: number; hipoglicemia: number };
  contraindicatedBelow: number;
  // --- Opcionais (revisão dos desafios): casos por IA e do marketplace não precisam deles ---
  /** Conduta sem dose (slider oculto). */
  noDose?: boolean;
  /** Se definido, o fármaco só aparece nos casos com esse marcador em `flags`. */
  caseFlag?: string;
  /** Pseudo-fármaco "Suspender o fármaco suspeito": a trajetória vem de `RenalCase.recuperacao`. */
  suspende?: boolean;
  /** Dispensa ajuste pela função renal (ex.: linagliptina, excreção predominantemente biliar). */
  semAjusteRenal?: boolean;
  /** Dose máxima (na unidade do slider) compatível com o ClCr; null = sem teto. Abaixo de `contraindicatedBelow` vale "evitar". */
  renalMax?: (clCr: number) => number | null;
}

/** Depuração da vancomicina (L/h) pela relação de Matzke 1984: CL(mL/min) = 0,689 × ClCr + 3,66. */
function vancoClearance(clCr: number) { return (0.689 * clCr + 3.66) * 0.06; }
/** AUC24 estimada (mg·h/L) da vancomicina dada em 12/12h, no equilíbrio (CIM 1 mg/L: AUC/CIM = AUC). */
function vancoAuc24(dose12h: number, clCr: number) { return Math.round((dose12h * 2) / vancoClearance(clCr)); }

const DRUGS: RenalDrug[] = [
  { name: "Vancomicina", class: "Glicopeptídeo", doseMin: 500, doseMax: 2000, doseUnit: "mg EV 12/12h", doseStep: 250, effects: { creatinina: 0.3, ureia: 5, k: 0.1, na: 0 }, sideEffects: { nefrotox: 0.3, ototox: 0.15, gi: 0.1, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0, renalMax: (clCr) => Math.floor((600 * vancoClearance(clCr)) / 2 / 50) * 50 },
  { name: "Gentamicina", class: "Aminoglicosídeo", doseMin: 1, doseMax: 7, doseUnit: "mg/kg/dia", doseStep: 0.5, effects: { creatinina: 0.5, ureia: 8, k: -0.2, na: 0 }, sideEffects: { nefrotox: 0.45, ototox: 0.25, gi: 0.05, hipocalemia: 0.1, hipoglicemia: 0 }, contraindicatedBelow: 0 },
  { name: "Metformina", class: "Biguanida", doseMin: 500, doseMax: 2550, doseUnit: "mg/dia", doseStep: 250, effects: { creatinina: 0, ureia: 0, k: 0, na: 0 }, sideEffects: { nefrotox: 0.05, ototox: 0, gi: 0.3, hipocalemia: 0, hipoglicemia: 0.05 }, contraindicatedBelow: 30, renalMax: (clCr) => (clCr < 45 ? 1000 : null) },
  // Digoxina: o K⁺ e a função renal não mudam com a digoxina (a hipocalemia do Caso 5 vem do diurético); não é nefrotóxica.
  { name: "Digoxina", class: "Glicosídeo cardíaco", doseMin: 0.0625, doseMax: 0.25, doseUnit: "mg/dia", doseStep: 0.0625, effects: { creatinina: 0, ureia: 0, k: 0, na: 0 }, sideEffects: { nefrotox: 0, ototox: 0, gi: 0.2, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0, renalMax: (clCr) => (clCr < 50 ? 0.125 : null) },
  { name: "Ibuprofeno", class: "AINE", doseMin: 200, doseMax: 1200, doseUnit: "mg/dia", doseStep: 200, effects: { creatinina: 0.4, ureia: 6, k: 0.3, na: -2 }, sideEffects: { nefrotox: 0.4, ototox: 0, gi: 0.25, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 30 },
  { name: "Alopurinol", class: "Inib. XO", doseMin: 100, doseMax: 600, doseUnit: "mg/dia", doseStep: 100, effects: { creatinina: 0, ureia: -3, k: 0, na: 0 }, sideEffects: { nefrotox: 0.05, ototox: 0, gi: 0.1, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0 },
  { name: "Gabapentina", class: "Anticonvulsivante", doseMin: 100, doseMax: 1200, doseUnit: "mg 8/8h", doseStep: 100, effects: { creatinina: 0, ureia: 0, k: 0, na: -1 }, sideEffects: { nefrotox: 0, ototox: 0, gi: 0.1, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0 },
  { name: "Lítio", class: "Estabilizador humor", doseMin: 300, doseMax: 1200, doseUnit: "mg/dia", doseStep: 150, effects: { creatinina: 0.15, ureia: 2, k: 0, na: -1 }, sideEffects: { nefrotox: 0.2, ototox: 0, gi: 0.2, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0 },
  // Alternativa ao ajuste/suspensão da metformina: dose única de 5 mg, sem ajuste pela função renal (excreção predominantemente biliar).
  { name: "Linagliptina", class: "iDPP-4", doseMin: 5, doseMax: 5, doseUnit: "mg/dia", doseStep: 1, noDose: true, semAjusteRenal: true, effects: { creatinina: 0, ureia: 0, k: 0, na: 0 }, sideEffects: { nefrotox: 0, ototox: 0, gi: 0.05, hipocalemia: 0, hipoglicemia: 0.02 }, contraindicatedBelow: 0 },
  { name: "Suspender o fármaco suspeito", class: "Conduta", doseMin: 1, doseMax: 1, doseUnit: "", doseStep: 1, noDose: true, caseFlag: "suspensao", suspende: true, effects: { creatinina: 0, ureia: 0, k: 0, na: 0 }, sideEffects: { nefrotox: 0, ototox: 0, gi: 0, hipocalemia: 0, hipoglicemia: 0 }, contraindicatedBelow: 0 },
];

interface RenalCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; specialGroup: string[]; diagnosis?: string };
  scenario: string;
  baseLab: { creatinina: number; ureia: number; k: number; na: number; ca: number; fosforo: number; hb: number };
  expectedDrugs: string[]; clinicalTip: string; references: string[];
  // --- Opcionais (casos por IA e do marketplace não os têm) ---
  /** Marcadores que liberam condutas específicas do caso (ver RenalDrug.caseFlag). */
  flags?: string[];
  /** Trajetória (didática) ao "Suspender o fármaco suspeito": a Cr sobe `picoCr` até o dia `lag`, depois vai linearmente a `crDia7`; `kDia7` (opcional) leva o K⁺ ao valor indicado. */
  recuperacao?: { lag: number; picoCr: number; crDia7: number; kDia7?: number; nota: string };
  /** Caso com digoxinemia: nível medido (ng/mL) na `doseAtual` (mg/dia); fora do equilíbrio, o nível cai com meia-vida `tMeiaDias`. */
  digoxinemia?: { doseAtual: number; nivel: number; tMeiaDias: number };
}

const BUILT_IN_CASES: RenalCase[] = [
  { title: "Caso 1: Carlos Eduardo", difficulty: "Médio", patient: { name: "Carlos Eduardo", age: 58, weight: 75, sex: "M", specialGroup: ["DRC G3b", "DM2"], diagnosis: "Osteomielite MRSA — ajuste de vancomicina por ClCr" }, scenario: "Homem de 58 anos, 75 kg, DM2 e DRC G3b conhecida (creatinina estável em 2,1 mg/dL nas últimas dosagens), usa metformina 2 g/dia. Internado com osteomielite de tíbia por MRSA (CIM da vancomicina 1 mg/L) para antibioticoterapia IV prolongada. K⁺ 4,8 mEq/L.", baseLab: { creatinina: 2.1, ureia: 68, k: 4.8, na: 138, ca: 8.5, fosforo: 5.2, hb: 10.5 }, expectedDrugs: ["Vancomicina"], clinicalTip: "Vancomicina em DRC: o alvo é AUC24/CIM 400-600 (e não mais o vale 15-20); a depuração cai junto com o ClCr, então a dose diária total precisa cair (ou o intervalo, espaçar). Reavalie o ClCr sempre que a creatinina mudar. Metformina: ClCr 30-44 → máx. 1000 mg/dia.", references: ["Rybak MJ. Am J Health Syst Pharm 2020", "Matzke GR. Antimicrob Agents Chemother 1984", "KDIGO Diabetes in CKD 2022"] },
  { title: "Caso 2: Dona Maria", difficulty: "Fácil", patient: { name: "Dona Maria", age: 72, weight: 62, sex: "F", specialGroup: ["DRC G4", "DM2"], diagnosis: "DM2 com TFG 18 — metformina contraindicada" }, scenario: "Mulher de 72 anos, 62 kg, DM2, usa metformina 2 g/dia. Creatinina estável em 2,8 mg/dL nas últimas três dosagens (era 1,4 há dois anos); K⁺ 5,2 mEq/L. Assintomática, sem desidratação.", baseLab: { creatinina: 2.8, ureia: 95, k: 5.2, na: 136, ca: 8.0, fosforo: 6.1, hb: 9.8 }, expectedDrugs: ["Linagliptina"], clinicalTip: "Metformina: contraindicada se ClCr <30 (acúmulo → acidose láctica); 30-44: máx. 1000 mg/dia. Alternativas sem ajuste renal: linagliptina; insulina com redução de dose.", references: ["KDIGO Diabetes in CKD 2022", "ADA Standards of Care 2024"] },
  { title: "Caso 3: José Antônio", difficulty: "Difícil", patient: { name: "José Antônio", age: 65, weight: 70, sex: "M", specialGroup: ["DRC G4"], diagnosis: "Endocardite — Cr subindo com aminoglicosídeo" }, scenario: "Homem de 65 anos, 70 kg, endocardite por Enterococcus faecalis em tratamento com ampicilina + gentamicina (3 mg/kg/dia) há 10 dias. Creatinina 1,3 → 1,8 → 2,5 mg/dL nas três últimas dosagens; K⁺ 4,5 mEq/L; diurese preservada, sem outros nefrotóxicos.", baseLab: { creatinina: 2.5, ureia: 72, k: 4.5, na: 140, ca: 9.0, fosforo: 4.5, hb: 11.5 }, expectedDrugs: ["Suspender o fármaco suspeito"], flags: ["suspensao"], recuperacao: { lag: 2, picoCr: 0.2, crDia7: 2.4, nota: "Suspende a gentamicina (mantendo a ampicilina e a hidratação). A creatinina ainda sobe por 1-2 dias — a creatinina sérica reflete o dano de 24-48 h antes — e só então começa a cair; trajetória didática." }, clinicalTip: "Nefrotoxicidade por aminoglicosídeo: 10-25% dos pacientes; a toxicidade é tempo-dependente (risco ↑ após 5-7 dias). Em endocardite por E. faecalis, ampicilina + ceftriaxona é alternativa sem aminoglicosídeo. Suspender ao primeiro sinal de lesão.", references: ["Baddour LM. Circulation 2015 (AHA)", "Beaucaire G 2000"] },
  { title: "Caso 4: Dona Francisca", difficulty: "Médio", patient: { name: "Dona Francisca", age: 78, weight: 55, sex: "F", specialGroup: ["HAS"], diagnosis: "IRA pré-renal por AINE — triplo whammy" }, scenario: "Mulher de 78 anos, 55 kg, osteoartrose de joelhos e HAS. Usa losartana 50 mg e hidroclorotiazida 25 mg há anos e ibuprofeno 1200 mg/dia há 3 meses. Creatinina 1,1 → 2,3 mg/dL; K⁺ 5,5 mEq/L; ureia 78 mg/dL; mucosas secas e PA 100x60 mmHg.", baseLab: { creatinina: 2.3, ureia: 78, k: 5.5, na: 134, ca: 8.8, fosforo: 5.0, hb: 10.8 }, expectedDrugs: ["Suspender o fármaco suspeito"], flags: ["suspensao"], recuperacao: { lag: 0, picoCr: 0, crDia7: 1.4, kDia7: 4.7, nota: "Suspende o AINE (e, no caso, pausa losartana e hidroclorotiazida) com reposição volêmica. A IRA pré-renal reverte em parte em 7 dias; trajetória didática." }, clinicalTip: "AINEs causam IRA pré-renal (inibição de prostaglandinas vasodilatadoras da arteríola aferente). Triplo whammy: AINE + IECA/BRA + diurético. Reversível se o AINE for suspenso cedo. Alternativas: paracetamol e AINE tópico.", references: ["Lapi F. BMJ 2013", "Harirforoosh S. J Pharm Pharm Sci 2013", "AGS Beers Criteria 2023"] },
  { title: "Caso 5: Seu Benedito", difficulty: "Difícil", patient: { name: "Seu Benedito", age: 82, weight: 65, sex: "M", specialGroup: ["ICC", "FA", "DRC G4"], diagnosis: "Digoxina 3.2 ng/mL — bradicardia + visão amarelada" }, scenario: "Homem de 82 anos, 65 kg, ICC e FA, usa digoxina 0,25 mg/dia e furosemida 40 mg/dia. Há uma semana com náusea e visão amarelada; FC 48 bpm, PA 110x70 mmHg, sem síncope. Creatinina 1,8 mg/dL; K⁺ 3,2 mEq/L; digoxinemia 3,2 ng/mL (coleta ≥ 8 h após a dose).", baseLab: { creatinina: 1.8, ureia: 58, k: 3.2, na: 140, ca: 9.2, fosforo: 4.0, hb: 12.0 }, expectedDrugs: ["Suspender o fármaco suspeito", "Digoxina"], flags: ["suspensao"], recuperacao: { lag: 0, picoCr: 0, crDia7: 1.8, kDia7: 4.2, nota: "Suspende a digoxina e repõe K⁺ (e Mg²⁺), com ECG monitorizado. A digoxinemia cai pela meia-vida (adotada aqui: 3,5 dias, aproximação didática para ClCr ~30)." }, digoxinemia: { doseAtual: 0.25, nivel: 3.2, tMeiaDias: 3.5 }, clinicalTip: "Digoxina: ~85% de eliminação renal. Toxicidade sintomática: suspender, corrigir K⁺/Mg²⁺, ECG; Fab antidigoxina só se arritmia grave/instabilidade. Na IC, alvo de digoxinemia 0,5-0,9 ng/mL; reintroduzir em dose reduzida guiada por nível.", references: ["Bauman JL. Am J Cardiovasc Drugs 2006", "Ahmed A. Eur Heart J 2006 (DIG, baixas concentrações)"] },
];

function calcClCr(age: number, weight: number, cr: number, sex: string) {
  const b = ((140 - age) * weight) / (72 * cr);
  return Math.round(sex === "F" ? b * 0.85 : b);
}
function drcStage(c: number) {
  if (c >= 90) return { stage: "G1", color: "text-green-500" };
  if (c >= 60) return { stage: "G2", color: "text-green-400" };
  if (c >= 45) return { stage: "G3a", color: "text-yellow-400" };
  if (c >= 30) return { stage: "G3b", color: "text-orange-400" };
  if (c >= 15) return { stage: "G4", color: "text-red-400" };
  return { stage: "G5", color: "text-red-600" };
}

function computeSimulation(drug: RenalDrug, dose: number, baseLab: RenalCase["baseLab"], clCr: number, caso?: Pick<RenalCase, "recuperacao" | "digoxinemia">) {
  const doseFrac = (dose - drug.doseMin) / Math.max(drug.doseMax - drug.doseMin, 1);
  const intensity = 0.65 + doseFrac * 0.35;
  const accumFactor = clCr < 30 ? 2.0 : clCr < 60 ? 1.5 : 1.0;
  const rec = drug.suspende ? caso?.recuperacao : undefined;
  const trend: any[] = [];
  for (let d = 0; d <= 7; d++) {
    const p = Math.min(d / 5, 1);
    if (rec) {
      const pico = baseLab.creatinina + rec.picoCr;
      const cr = d <= rec.lag ? baseLab.creatinina + (rec.lag ? rec.picoCr * (d / rec.lag) : 0) : pico + (rec.crDia7 - pico) * ((d - rec.lag) / Math.max(7 - rec.lag, 1));
      const k = rec.kDia7 !== undefined ? baseLab.k + (rec.kDia7 - baseLab.k) * (d / 7) : baseLab.k;
      trend.push({
        day: d,
        creatinina: +Math.max(0.5, cr).toFixed(2),
        ureia: Math.round(Math.max(10, baseLab.ureia * (cr / baseLab.creatinina))),
        k: +Math.max(2.5, Math.min(7, k)).toFixed(1),
        na: baseLab.na,
      });
      continue;
    }
    trend.push({
      day: d,
      creatinina: +(Math.max(0.5, baseLab.creatinina + drug.effects.creatinina * intensity * p * accumFactor)).toFixed(2),
      ureia: Math.round(Math.max(10, baseLab.ureia + drug.effects.ureia * intensity * p * accumFactor)),
      k: +(Math.max(2.5, Math.min(7, baseLab.k + drug.effects.k * intensity * p))).toFixed(1),
      na: Math.round(Math.max(115, Math.min(155, baseLab.na + drug.effects.na * intensity * p))),
    });
  }
  const last = trend[trend.length - 1];
  const sideEffects = Object.entries(drug.sideEffects).map(([k, v]) => ({
    name: k === "nefrotox" ? "Nefrotoxicidade" : k === "ototox" ? "Ototoxicidade" : k === "gi" ? "GI" : k === "hipocalemia" ? "Hipocalemia" : "Hipoglicemia",
    risco: Math.min(100, Math.round(Math.max(0, v * (0.5 + doseFrac * 0.8) * accumFactor) * 100)),
  }));
  const labGauges = [
    { name: "Creatinina", value: last.creatinina, unit: "mg/dL", status: last.creatinina > 1.3 ? "alto" : "normal" },
    { name: "Ureia", value: last.ureia, unit: "mg/dL", status: last.ureia > 45 ? "alto" : "normal" },
    { name: "K⁺", value: last.k, unit: "mEq/L", status: last.k > 5.0 ? "alto" : last.k < 3.5 ? "baixo" : "normal" },
    { name: "Na⁺", value: last.na, unit: "mEq/L", status: last.na < 135 ? "baixo" : "normal" },
    { name: "Ca²⁺", value: baseLab.ca, unit: "mg/dL", status: baseLab.ca < 8.5 ? "baixo" : "normal" },
    { name: "Hb", value: baseLab.hb, unit: "g/dL", status: baseLab.hb < 12 ? "baixo" : "normal" },
  ];
  // Digoxinemia (só nos casos que a definem): no equilíbrio é proporcional à dose; ao suspender, cai pela meia-vida.
  let digoxinemia: number | null = null;
  const dg = caso?.digoxinemia;
  if (dg && drug.name === "Digoxina") digoxinemia = +(dg.nivel * (dose / dg.doseAtual)).toFixed(1);
  else if (dg && rec) digoxinemia = +(dg.nivel * Math.pow(0.5, 7 / dg.tMeiaDias)).toFixed(1);
  if (digoxinemia !== null) labGauges.push({ name: "Digoxina sérica", value: digoxinemia, unit: "ng/mL", status: digoxinemia > 0.9 ? "alto" : digoxinemia < 0.5 ? "baixo" : "normal" });
  // Faixa de dose para o ClCr do paciente
  const doseMaxRenal = drug.renalMax ? drug.renalMax(clCr) : null;
  const acimaDaFaixa = doseMaxRenal !== null && dose > doseMaxRenal;
  const aucVanco = drug.name === "Vancomicina" ? vancoAuc24(dose, clCr) : null;
  return { trend, sideEffects, labGauges, lastLab: last, digoxinemia, doseMaxRenal, acimaDaFaixa, aucVanco, suspende: !!drug.suspende };
}

function LabGauge({ name, value, unit, status }: { name: string; value: number; unit: string; status: string }) {
  const color = status === "baixo" ? "text-destructive" : status === "alto" ? "text-chart-5" : "text-green-500";
  const bg = status === "baixo" ? "bg-destructive/10 border-destructive/30" : status === "alto" ? "bg-chart-5/10 border-chart-5/30" : "bg-green-500/10 border-green-500/30";
  return (
    <div className={`rounded-lg border p-3 text-center ${bg}`}>
      <p className="text-xs text-muted-foreground font-medium">{name}</p>
      <p className={`text-lg font-mono font-bold ${color}`}>{typeof value === "number" ? (Number.isInteger(value) ? value : value.toFixed(1)) : value}</p>
      <p className="text-[10px] text-muted-foreground">{unit}</p>
      <p className={`text-[9px] font-semibold ${color}`}>{status === "baixo" ? "▼ BAIXO" : status === "alto" ? "▲ ALTO" : "● NORMAL"}</p>
    </div>
  );
}

export default function SimuladorRenal() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<RenalCase | null>(null);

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
  const [selectedDrugIdx, setSelectedDrugIdx] = useState(0);
  const [dose, setDose] = useState(DRUGS[0].doseMin);
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  const selectedDrug = DRUGS[selectedDrugIdx];

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({ id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI, patient: cd.patient ?? { name: "Paciente", age: 60, weight: 70, sex: "M", specialGroup: [] }, scenario: cd.scenario ?? "", baseLab: cd.baseLab ?? BUILT_IN_CASES[0].baseLab, expectedDrugs: cd.expectedDrugs ?? [], clinicalTip: cd.clinicalTip ?? "", references: cd.references ?? [], flags: cd.flags, recuperacao: cd.recuperacao, digoxinemia: cd.digoxinemia });
    }
  }, [virtualRoomCase]);

  // Ao trocar de caso, volta ao primeiro fármaco (a conduta/dose do caso anterior não pode ficar presa na tela).
  useEffect(() => { setSelectedDrugIdx(0); setDose(DRUGS[0].doseMin); }, [activeCase?.title]);

  const clCr = useMemo(() => activeCase ? calcClCr(activeCase.patient.age, activeCase.patient.weight, activeCase.baseLab.creatinina, activeCase.patient.sex) : 90, [activeCase]);
  const drc = useMemo(() => drcStage(clCr), [clCr]);
  const isContraindicated = selectedDrug.contraindicatedBelow > 0 && clCr < selectedDrug.contraindicatedBelow;

  const simulation = useMemo(() => computeSimulation(selectedDrug, dose, activeCase?.baseLab ?? BUILT_IN_CASES[0].baseLab, clCr, activeCase ?? undefined), [selectedDrug, dose, activeCase, clCr]);
  const displayTrend = useMemo(() => running ? simulation.trend.slice(0, animStep + 1) : simulation.trend, [running, animStep, simulation.trend]);

  useEffect(() => { if (!running) return; if (animStep >= simulation.trend.length - 1) { setRunning(false); return; } const t = setTimeout(() => setAnimStep(s => s + 1), 300); return () => clearTimeout(t); }, [running, animStep, simulation.trend.length]);
  const handleStart = () => { setAnimStep(0); setRunning(true); };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return;
    const s = lastScore;
    const decisions: SimDecision[] = [{ label: "Fármaco", userChoice: selectedDrug.name, idealChoice: activeCase.expectedDrugs.join(", ") || "—", correct: activeCase.expectedDrugs.includes(selectedDrug.name), category: "Seleção" }];
    submitResults({ score: s, actions: buildSimulatorDecisions(SLUG, decisions) });
  }, [activeCase, selectedDrug, submitted, submitResults, lastScore]);

  useEffect(() => { if (challengeCompleted && !submitted && activeCase) handleFinish(); }, [challengeCompleted]);
  useEffect(() => { if (isVirtualRoom && submitted) { const t = setTimeout(() => navigate("/"), ROOM_EXIT_DELAY_MS); return () => clearTimeout(t); } }, [isVirtualRoom, submitted, navigate]);

  const loadAICase = (c: any) => setActiveCase({ id: c.id, title: c.title, difficulty: c.difficulty, isAI: true, patient: c.patient ?? { name: "Paciente", age: 60, weight: 70, sex: "M", specialGroup: [] }, scenario: c.scenario ?? "", baseLab: c.baseLab ?? BUILT_IN_CASES[0].baseLab, expectedDrugs: c.expectedDrugs ?? [], clinicalTip: c.clinicalTip ?? "", references: c.references ?? [], flags: c.flags, recuperacao: c.recuperacao, digoxinemia: c.digoxinemia });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug="farmacoterapia-renal"
        title="Disfunção Renal e Ajuste de Dose"
        description="Calcule ClCr/TFG, classifique a DRC e ajuste doses de nefrotóxicos e fármacos de eliminação renal."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="farmacoterapia-renal" toolName="Função Renal e Ajuste de Dose" /><AdminPromptViewer toolSlug={`sim-${SLUG}`} toolName="Disfunção Renal" toolType="simulator" prompt={getNativePrompt(`sim-${SLUG}`) || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA</Button>}
      >
        {BUILT_IN_CASES.map((c, i) => <NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />)}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />)}
      </SimulatorCasePicker>
    );
  }

  const caseIdx = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
  const doseRange = !selectedDrug.suspende && (selectedDrug.renalMax || selectedDrug.semAjusteRenal) ? (
    <div className="space-y-1 rounded-lg border border-border bg-background/40 px-3 py-2.5">
      <p className="text-[11px] text-muted-foreground">Faixa de dose para este ClCr · {selectedDrug.name}</p>
      {isContraindicated ? (
        <p className="text-sm font-semibold text-status-crit">Evitar neste ClCr (qualquer dose)</p>
      ) : selectedDrug.semAjusteRenal ? (
        <p className="text-sm font-semibold text-status-ok">Dispensa ajuste renal</p>
      ) : simulation.doseMaxRenal === null ? (
        <p className="text-sm font-semibold text-status-ok">Sem teto específico para este ClCr</p>
      ) : (
        <p className={`text-sm font-semibold ${simulation.acimaDaFaixa ? "text-status-crit" : "text-status-ok"}`}>
          Máx. {simulation.doseMaxRenal} {selectedDrug.doseUnit} · {simulation.acimaDaFaixa ? "dose ACIMA da faixa" : "dose dentro da faixa"}
        </p>
      )}
      {simulation.aucVanco !== null && (
        <p className={`font-mono text-xs ${simulation.aucVanco > 600 ? "text-status-crit" : simulation.aucVanco < 400 ? "text-status-warn" : "text-status-ok"}`}>
          AUC₂₄ estimada: {simulation.aucVanco} mg·h/L (alvo 400–600)
        </p>
      )}
    </div>
  ) : null;

  return (
    <SimulatorWorkspace
      slug="farmacoterapia-renal"
      simulatorName="Função Renal e Ajuste de Dose"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<ShareToolButton toolSlug="farmacoterapia-renal" toolName="Função Renal e Ajuste de Dose" caseId={activeCase.title} />}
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
        <ShellPanel title="Função renal estimada">
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">Cockcroft-Gault</p>
            <p className="font-mono text-3xl font-semibold tabular-nums text-primary">{clCr} <span className="text-sm text-muted-foreground">mL/min</span></p>
            <div className="flex flex-wrap gap-1.5"><Badge variant="outline" className={`border-current ${drc.color}`}>DRC {drc.stage}</Badge>{isContraindicated && <Badge variant="destructive">Contraindicado com ClCr &lt;{selectedDrug.contraindicatedBelow}</Badge>}</div>
          </div>
        </ShellPanel>
      </>}
      stage={<>
        <ShellPanel title="Função renal após o tratamento" icon={<Activity />}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">{simulation.labGauges.map(g => <LabValueTile key={g.name} {...g} />)}</div>
        </ShellPanel>
        <ShellPanel title="Tendência em 7 dias" aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <p className="mb-2 text-xs text-muted-foreground">Cr = creatinina (mg/dL); K⁺ em mEq/L. Linha vermelha pontilhada: limite superior da creatinina (1,3). Linha cinza pontilhada: creatinina no dia 0 do caso.</p>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={displayTrend}><CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" /><XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" /><YAxis stroke="hsl(var(--muted-foreground))" /><Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} labelStyle={{ color: "hsl(var(--foreground))" }} itemStyle={{ color: "hsl(var(--foreground))" }} /><Line type="monotone" dataKey="creatinina" name="Cr" stroke="hsl(var(--chart-1))" strokeWidth={2} dot /><Line type="monotone" dataKey="k" name="K⁺" stroke="hsl(var(--chart-3))" strokeWidth={2} dot /><ReferenceLine y={1.3} stroke="hsl(var(--destructive))" strokeDasharray="3 3" /><ReferenceLine y={activeCase.baseLab.creatinina} stroke="hsl(var(--muted-foreground))" strokeDasharray="2 4" /></LineChart>
          </ResponsiveContainer>
        </ShellPanel>
        <ShellPanel title="Risco de eventos adversos (%)" icon={<ShieldAlert />}>
          <ResponsiveContainer width="100%" height={150}><BarChart data={simulation.sideEffects} layout="vertical" margin={{ left: 80 }}><CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" /><XAxis type="number" domain={[0, 100]} stroke="hsl(var(--muted-foreground))" /><YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} width={80} /><Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} labelStyle={{ color: "hsl(var(--foreground))" }} itemStyle={{ color: "hsl(var(--foreground))" }} /><Bar dataKey="risco" name="Risco %">{simulation.sideEffects.map((e, i) => <Cell key={i} fill={e.risco > 30 ? "hsl(var(--status-crit))" : e.risco > 15 ? "hsl(var(--status-warn))" : "hsl(var(--status-ok))"} />)}</Bar></BarChart></ResponsiveContainer>
        </ShellPanel>
      </>}
      controls={
        <ShellPanel title="Prescrição">
          <div className="space-y-4">
            <Select value={String(selectedDrugIdx)} onValueChange={v => { setSelectedDrugIdx(Number(v)); setDose(DRUGS[Number(v)].doseMin); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{DRUGS.map((d, i) => (!d.caseFlag || activeCase.flags?.includes(d.caseFlag)) ? <SelectItem key={i} value={String(i)}>{d.name}</SelectItem> : null)}</SelectContent></Select>
            {selectedDrug.noDose ? (
              <p className="text-xs text-muted-foreground">{selectedDrug.suspende ? (activeCase.recuperacao?.nota ?? "Conduta sem dose: retira o agente suspeito.") : `Dose fixa: ${selectedDrug.doseMin} ${selectedDrug.doseUnit}.`}</p>
            ) : (
              <div className="space-y-2"><div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{dose} {selectedDrug.doseUnit}</span></div><Slider value={[dose]} onValueChange={([v]) => setDose(v)} min={selectedDrug.doseMin} max={selectedDrug.doseMax} step={selectedDrug.doseStep} /><div className="flex justify-between text-[10px] text-muted-foreground"><span>{selectedDrug.doseMin}</span><span>{selectedDrug.doseMax} {selectedDrug.doseUnit}</span></div></div>
            )}
            {doseRange}
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}><Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 7 dias"}</Button>
          </div>
        </ShellPanel>
      }
      challenge={<SimulatorChallengeMode challengeSet={getRenalChallenges(caseIdx >= 0 ? caseIdx : undefined)} customChallengeSet={aiChallengeSet} patient={{
        name: activeCase.patient.name,
        age: activeCase.patient.age,
        sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
        scenario: activeCase.scenario,
        // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
        buildFacts: () => {
          const b = activeCase.baseLab; const l = simulation.lastLab;
          const dir = (a: number, z: number) => (z < a ? "cai" : z > a ? "sobe" : "fica igual");
          const facts = [
            `Conduta montada pelo grupo no simulador: ${selectedDrug.name}${selectedDrug.noDose ? "" : `, ${dose} ${selectedDrug.doseUnit}`}.`,
            `Função renal estimada no início (Cockcroft-Gault): ${clCr} mL/min, DRC ${drc.stage}.`,
            `Exames no início: creatinina ${b.creatinina} mg/dL, ureia ${b.ureia} mg/dL, K⁺ ${b.k} mEq/L.`,
            `Exames projetados em 7 dias com essa conduta: creatinina ${l.creatinina} mg/dL, ureia ${l.ureia} mg/dL, K⁺ ${l.k} mEq/L.`,
            `Em relação ao início, a creatinina ${dir(b.creatinina, l.creatinina)} e o K⁺ ${dir(b.k, l.k)}.`,
          ];
          if (simulation.doseMaxRenal !== null && !selectedDrug.suspende) facts.push(`Dose máxima para esse ClCr: ${simulation.doseMaxRenal} ${selectedDrug.doseUnit}; a dose escolhida está ${simulation.acimaDaFaixa ? "acima" : "dentro"} da faixa.`);
          if (isContraindicated) facts.push(`Esse fármaco é contraindicado com ClCr abaixo de ${selectedDrug.contraindicatedBelow} mL/min.`);
          if (simulation.aucVanco !== null) facts.push(`AUC₂₄ estimada da vancomicina: ${simulation.aucVanco} mg·h/L (alvo 400 a 600).`);
          if (simulation.digoxinemia !== null) facts.push(`Digoxinemia projetada em 7 dias: ${simulation.digoxinemia} ng/mL.`);
          const risks = simulation.sideEffects.filter((s: any) => s.risco > 0).map((s: any) => `${s.name} ${s.risco}%`);
          if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
          return facts;
        },
      }} simulatorState={{ drug: selectedDrug.name, dose, labGauges: simulation.labGauges, sideEffects: simulation.sideEffects, trend: simulation.trend, lastLab: simulation.lastLab, baseLab: activeCase.baseLab, clCr, drcStage: drc.stage, isContraindicated, doseMaxRenal: simulation.doseMaxRenal, acimaDaFaixa: simulation.acimaDaFaixa, aucVanco: simulation.aucVanco, digoxinemia: simulation.digoxinemia, suspende: simulation.suspende, semAjusteRenal: !!selectedDrug.semAjusteRenal }} onComplete={(score, total) => { setLastScore(total > 0 ? Math.round((score / total) * 100) : 0); setChallengeCompleted(true); }} />}
      footer={isVirtualRoom && submitted && (!showFeedback ? <div className="space-y-2"><Button onClick={() => setShowFeedback(true)} variant="outline" className="w-full gap-2"><Eye className="h-4 w-4" /> Mostrar resultados</Button><p className="text-center text-xs text-muted-foreground">Resultados enviados ✓</p></div> : <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-center"><div className={`text-3xl font-bold ${lastScore >= 80 ? "text-status-ok" : "text-status-warn"}`}>{lastScore}%</div></div>)}
    />
  );
}
