import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Sparkles, Loader2, Play, Eye, Beaker, Activity, ShieldAlert } from "lucide-react";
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
import { getHeppatopatiaChallenges } from "@/data/simulatorChallenges";

const SLUG = "farmacoterapia-hepatopatia";

// Tooltips do Recharts herdam texto preto por padrão, ilegível no tema escuro.
const TOOLTIP_STYLE = {
  contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", color: "hsl(var(--foreground))" },
  labelStyle: { color: "hsl(var(--foreground))" },
  itemStyle: { color: "hsl(var(--foreground))" },
};

interface HepatoDrug {
  name: string; class: string;
  doseMin: number; doseMax: number; doseUnit: string; doseStep: number;
  effects: { alt: number; ast: number; fa: number; ggt: number; bilirrubinaT: number; albumina: number; inr: number; nh3?: number; cpk?: number };
  sideEffects: { hepatotox: number; gi: number; nefrotox: number; neurotox: number };
  daysToEffect: number;
  /** Conduta sem dose (ex.: suspender o fármaco suspeito): esconde o slider. */
  noDose?: boolean;
  /** Se definido, o fármaco só aparece na lista dos casos com esse marcador em `flags`. */
  caseFlag?: string;
  /**
   * Multiplicador do efeito hepático que de fato se aplica, dado o perfil do
   * caso — sem isso, NAC "curava" qualquer hepatopatia igualmente bem, não só
   * a intoxicação por paracetamol em que ela realmente atua (repondo
   * glutationa e neutralizando o NAPQI). Pode passar de 1 quando o efeito
   * absoluto do fármaco é pequeno frente à gravidade do caso (ex.: paracetamol
   * re-exposto sobre ALT de milhares).
   */
  indicationCheck?: (baseLab: HepatoCase["baseLab"]) => number;
  /**
   * Dose (na unidade do fármaco) até a qual o efeito hepático é desprezível neste caso; acima dela o efeito
   * cresce até a dose máxima. Retorna null quando não há dose segura (o efeito segue a escala normal por dose).
   * Ex.: paracetamol até 2 g/dia é tolerado na cirrose, mas não em lesão hepatocelular ativa.
   */
  safeDose?: (baseLab: HepatoCase["baseLab"]) => number | null;
}

const DRUGS: HepatoDrug[] = [
  { name: "N-Acetilcisteína (NAC)", class: "Antídoto", doseMin: 70, doseMax: 150, doseUnit: "mg/kg EV", doseStep: 10, effects: { alt: -1000, ast: -900, fa: 0, ggt: 0, bilirrubinaT: -1, albumina: 0, inr: -0.6 }, sideEffects: { hepatotox: -0.3, gi: 0.15, nefrotox: 0, neurotox: 0 }, daysToEffect: 1, indicationCheck: (lab) => (lab.alt > 1000 || lab.ast > 1000) ? 1 : 0.02 },
  { name: "Paracetamol", class: "Analgésico", doseMin: 500, doseMax: 4000, doseUnit: "mg/dia", doseStep: 500, effects: { alt: 50, ast: 45, fa: 0, ggt: 5, bilirrubinaT: 0.2, albumina: 0, inr: 0.1 }, sideEffects: { hepatotox: 0.4, gi: 0.05, nefrotox: 0.05, neurotox: 0 }, daysToEffect: 1, indicationCheck: (lab) => (lab.alt > 1000 || lab.ast > 1000) ? 4 : 1, safeDose: (lab) => lab.alt > 500 ? null : 2000 },
  { name: "Atorvastatina", class: "Estatina", doseMin: 10, doseMax: 80, doseUnit: "mg/dia", doseStep: 10, effects: { alt: 15, ast: 12, fa: 0, ggt: 0, bilirrubinaT: 0, albumina: 0, inr: 0, cpk: 600 }, sideEffects: { hepatotox: 0.1, gi: 0.1, nefrotox: 0, neurotox: 0 }, daysToEffect: 3 },
  { name: "Isoniazida", class: "Tuberculostático", doseMin: 5, doseMax: 10, doseUnit: "mg/kg/dia", doseStep: 1, effects: { alt: 80, ast: 70, fa: 10, ggt: 15, bilirrubinaT: 0.5, albumina: -0.1, inr: 0.15 }, sideEffects: { hepatotox: 0.35, gi: 0.2, nefrotox: 0.05, neurotox: 0.15 }, daysToEffect: 2 },
  { name: "Fluconazol", class: "Azólico", doseMin: 100, doseMax: 400, doseUnit: "mg/dia", doseStep: 50, effects: { alt: 30, ast: 25, fa: 15, ggt: 20, bilirrubinaT: 0.3, albumina: 0, inr: 0.3, cpk: 300 }, sideEffects: { hepatotox: 0.2, gi: 0.15, nefrotox: 0.1, neurotox: 0 }, daysToEffect: 3 },
  { name: "Lactulose", class: "Laxativo osmótico", doseMin: 15, doseMax: 60, doseUnit: "mL 8/8h", doseStep: 15, effects: { alt: 0, ast: 0, fa: 0, ggt: 0, bilirrubinaT: -0.2, albumina: 0, inr: 0, nh3: -45 }, sideEffects: { hepatotox: 0, gi: 0.3, nefrotox: 0, neurotox: -0.3 }, daysToEffect: 1 },
  { name: "Rifaximina", class: "ATB intestinal", doseMin: 400, doseMax: 550, doseUnit: "mg 12/12h", doseStep: 50, effects: { alt: 0, ast: 0, fa: 0, ggt: 0, bilirrubinaT: -0.1, albumina: 0.1, inr: 0, nh3: -20 }, sideEffects: { hepatotox: 0, gi: 0.1, nefrotox: 0, neurotox: -0.2 }, daysToEffect: 3 },
  // Em necrose hepatocelular maciça (ALT/AST >1000) o INR alto vem de falha de síntese dos fatores, não de falta de vitamina K — por isso ela quase não o corrige ("teste de Koller" negativo).
  { name: "Vitamina K", class: "Hemostático", doseMin: 5, doseMax: 20, doseUnit: "mg EV", doseStep: 5, effects: { alt: 0, ast: 0, fa: 0, ggt: 0, bilirrubinaT: 0, albumina: 0, inr: -0.5 }, sideEffects: { hepatotox: 0, gi: 0, nefrotox: 0, neurotox: 0 }, daysToEffect: 1, indicationCheck: (lab) => (lab.alt > 1000 || lab.ast > 1000) ? 0.05 : 1 },
  { name: "Albumina 20%", class: "Expansor plasmático", doseMin: 50, doseMax: 200, doseUnit: "mL EV", doseStep: 50, effects: { alt: 0, ast: 0, fa: 0, ggt: 0, bilirrubinaT: -0.1, albumina: 0.5, inr: 0 }, sideEffects: { hepatotox: 0, gi: 0.02, nefrotox: 0, neurotox: 0 }, daysToEffect: 0.5 },
  // Continuação do esquema atual em que a interação acontece (Caso 4): a soma é bem maior que a dos fármacos isolados.
  { name: "Manter atorvastatina + fluconazol (esquema atual)", class: "Interação", doseMin: 1, doseMax: 1, doseUnit: "", doseStep: 1, noDose: true, caseFlag: "estatina-azolico", effects: { alt: 140, ast: 185, fa: 0, ggt: 5, bilirrubinaT: 0, albumina: 0, inr: 0, cpk: 5200 }, sideEffects: { hepatotox: 0.2, gi: 0.05, nefrotox: 0.7, neurotox: 0 }, daysToEffect: 1 },
  // Retirada do agente causador (dechallenge) — a conduta correta em lesão hepática por fármaco de uso contínuo.
  // O efeito é proporcional à gravidade (ALT 520 = 1,0) e só existe em lesão hepatocelular de ALT 150–1000:
  // em ALT >1000 (ingestão aguda única) não há exposição a suspender, e em ALT baixa (cirrose) não há o que suspender. O efeito sobre a CPK (quando o caso a tem) é grande porque este fator
  // proporcional é ~0,35 em ALT 180: -11000 × 0,35 × 0,65 ≈ -2500 U/L em 7 dias.
  { name: "Suspender o fármaco suspeito", class: "Conduta", doseMin: 1, doseMax: 1, doseUnit: "", doseStep: 1, noDose: true, effects: { alt: -410, ast: -390, fa: -15, ggt: -60, bilirrubinaT: -0.9, albumina: 0.1, inr: -0.2, cpk: -11000 }, sideEffects: { hepatotox: 0, gi: 0, nefrotox: 0, neurotox: 0 }, daysToEffect: 1, indicationCheck: (lab) => lab.alt > 1000 ? 0 : lab.alt > 150 ? Math.min(1, lab.alt / 520) : 0.02 },
];

interface HepatoCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; specialGroup: string[]; diagnosis?: string };
  scenario: string;
  baseLab: { alt: number; ast: number; fa: number; ggt: number; bilirrubinaD: number; bilirrubinaI: number; bilirrubinaT: number; albumina: number; tp: number; inr: number; nh3?: number; cpk?: number };
  /** Marcadores que liberam condutas específicas do caso (ver HepatoDrug.caseFlag). */
  flags?: string[];
  /** Estado clínico inicial dos seletores do Child-Pugh (1 = ausente). */
  clinical?: { encefalopatia: number; ascite: number };
  expectedDrugs: string[];
  clinicalTip: string;
  references: string[];
}

const BUILT_IN_CASES: HepatoCase[] = [
  {
    title: "Caso 1: Lucas Martins",
    difficulty: "Médio",
    patient: { name: "Lucas Martins", age: 22, weight: 70, sex: "M", specialGroup: [], diagnosis: "Intoxicação por paracetamol — ALT/AST >3000, INR 2.1" },
    scenario: "Homem 22 anos, ingestão de 15g de paracetamol há 10h. Náuseas e dor em hipocôndrio direito. Os exames revelam os seguintes resultados: ALT 3500 U/L, AST 3200 U/L, bilirrubina total 4,0 mg/dL, albumina 3,5 g/dL, INR 2,1.",
    baseLab: { alt: 3500, ast: 3200, fa: 120, ggt: 85, bilirrubinaD: 2.5, bilirrubinaI: 1.5, bilirrubinaT: 4.0, albumina: 3.5, tp: 45, inr: 2.1 },
    expectedDrugs: ["N-Acetilcisteína (NAC)"],
    clinicalTip: "Hepatotoxicidade por paracetamol: NAC repõe glutationa. Máxima eficácia <8h. Dose Prescott: 150→50→100 mg/kg. ALT/AST podem ultrapassar 10.000.",
    references: ["Rumack BH et al. Pediatrics 1975", "Bernal W et al. Lancet 2010"],
  },
  {
    title: "Caso 2: Roberto Silva",
    difficulty: "Médio",
    patient: { name: "Roberto Silva", age: 55, weight: 68, sex: "M", specialGroup: ["Etilista"], diagnosis: "Hepatite medicamentosa — ALT >5×LSN + icterícia" },
    scenario: "Homem 55 anos, em tratamento de TB latente com isoniazida há 8 semanas. Etilista. Icterícia, fadiga. Os exames revelam os seguintes resultados: ALT 520 U/L, AST 480 U/L, GGT 220 U/L, bilirrubina total 5,0 mg/dL, INR 1,5.",
    baseLab: { alt: 520, ast: 480, fa: 140, ggt: 220, bilirrubinaD: 3.0, bilirrubinaI: 2.0, bilirrubinaT: 5.0, albumina: 3.2, tp: 55, inr: 1.5 },
    expectedDrugs: ["Suspender o fármaco suspeito"],
    clinicalTip: "Hepatotoxicidade por INH: suspender se ALT >5× assintomático ou >3× com sintomas. Etilismo = fator de risco (CYP2E1).",
    references: ["ATS/IDSA 2006"],
  },
  {
    title: "Caso 3: Dona Aparecida",
    difficulty: "Difícil",
    patient: { name: "Dona Aparecida", age: 62, weight: 55, sex: "F", specialGroup: ["Cirrose", "Ascite"], diagnosis: "Cirrose avançada Child C — encefalopatia grau II" },
    scenario: "Mulher 62 anos, com cirrose alcoólica, admitida com ascite volumosa, icterícia e confusão mental leve (flapping presente ao exame). Os exames revelam os seguintes resultados: bilirrubina total 8,0 mg/dL, albumina 2,0 g/dL, INR 2,5, ALT 85 U/L, AST 120 U/L.",
    baseLab: { alt: 85, ast: 120, fa: 180, ggt: 95, bilirrubinaD: 5.0, bilirrubinaI: 3.0, bilirrubinaT: 8.0, albumina: 2.0, tp: 35, inr: 2.5, nh3: 105 },
    clinical: { encefalopatia: 2, ascite: 3 },
    expectedDrugs: ["Lactulose", "Rifaximina"],
    clinicalTip: "Child C: evitar hepatotóxicos, paracetamol ≤2g/dia. Encefalopatia: lactulose 15-30mL 8/8h + rifaximina 550mg 12/12h.",
    references: ["AASLD 2021"],
  },
  {
    title: "Caso 4: Marcos Oliveira",
    difficulty: "Médio",
    patient: { name: "Marcos Oliveira", age: 48, weight: 82, sex: "M", specialGroup: ["DM2"], diagnosis: "Mialgia + elevação ALT/AST/CPK por interação CYP3A4" },
    scenario: "Homem 48 anos, em uso de atorvastatina 40mg/dia, inicia fluconazol 200mg/dia para onicomicose. Após 2 semanas, relata mialgia intensa. Os exames revelam os seguintes resultados: ALT 180 U/L, AST 210 U/L, CPK 3600 U/L (limite superior ≈ 200), bilirrubina total 0,8 mg/dL, INR 1,0.",
    baseLab: { alt: 180, ast: 210, fa: 95, ggt: 65, bilirrubinaD: 0.3, bilirrubinaI: 0.5, bilirrubinaT: 0.8, albumina: 4.2, tp: 85, inr: 1.0, cpk: 3600 },
    flags: ["estatina-azolico"],
    expectedDrugs: ["Suspender o fármaco suspeito"],
    clinicalTip: "Fluconazol (inibidor moderado da CYP3A4) aumenta a exposição à atorvastatina → miopatia/rabdomiólise. CPK >10× o limite com sintomas: suspender a estatina e o azólico, checar creatinina/urina e só depois retomar estatina de menor interação (pravastatina/rosuvastatina).",
    references: ["Neuvonen PJ et al. 2006"],
  },
  {
    title: "Caso 5: Seu Joaquim",
    difficulty: "Difícil",
    patient: { name: "Seu Joaquim", age: 68, weight: 60, sex: "M", specialGroup: ["Cirrose"], diagnosis: "Encefalopatia hepática — confusão + flapping + amônia↑" },
    scenario: "Homem 68 anos, com cirrose por hepatite C, apresenta confusão mental e flapping, com constipação há 3 dias e sinais de infecção urinária associados. Os exames revelam os seguintes resultados: bilirrubina total 6,0 mg/dL, albumina 2,3 g/dL, INR 2,2, ALT 60 U/L, AST 95 U/L, amônia 130 µmol/L (limite superior ≈ 35). Sem ascite ao exame.",
    baseLab: { alt: 60, ast: 95, fa: 160, ggt: 70, bilirrubinaD: 3.5, bilirrubinaI: 2.5, bilirrubinaT: 6.0, albumina: 2.3, tp: 40, inr: 2.2, nh3: 130 },
    clinical: { encefalopatia: 2, ascite: 1 },
    expectedDrugs: ["Lactulose"],
    clinicalTip: "Lactulose 1ª linha (alvo 2-3 evacuações pastosas/dia); a rifaximina entra somada à lactulose na recorrência (reduz ~50%). Tratar o precipitante (infecção, constipação). NÃO restringir proteínas.",
    references: ["Vilstrup H et al. Hepatology 2014"],
  },
];

function calcChildPugh(lab: HepatoCase["baseLab"], encefalopatia: number, ascite: number) {
  const bili = lab.bilirrubinaT < 2 ? 1 : lab.bilirrubinaT <= 3 ? 2 : 3;
  const alb = lab.albumina > 3.5 ? 1 : lab.albumina >= 2.8 ? 2 : 3;
  const inr = lab.inr < 1.7 ? 1 : lab.inr <= 2.3 ? 2 : 3;
  const s = bili + alb + inr + ascite + encefalopatia;
  return { score: s, class: s <= 6 ? "A" : s <= 9 ? "B" : "C" as string, parts: { bili, alb, inr, ascite, encefalopatia } };
}

function computeSimulation(drug: HepatoDrug, dose: number, baseLab: HepatoCase["baseLab"]) {
  const doseFrac = (dose - drug.doseMin) / Math.max(drug.doseMax - drug.doseMin, 1);
  const safe = drug.safeDose ? drug.safeDose(baseLab) : null;
  const effFrac = safe !== null ? Math.max(0, (dose - safe) / Math.max(drug.doseMax - safe, 1)) : doseFrac;
  const intensity = safe !== null ? 0.1 + effFrac * 0.9 : 0.65 + doseFrac * 0.35;
  const indicationFrac = drug.indicationCheck ? drug.indicationCheck(baseLab) : 1;
  const trend: any[] = [];
  for (let d = 0; d <= 7; d++) {
    const p = d >= drug.daysToEffect ? Math.min((d - drug.daysToEffect + 1) / 5, 1) : 0;
    trend.push({
      day: d,
      alt: Math.max(5, Math.round(baseLab.alt + drug.effects.alt * intensity * p * indicationFrac)),
      ast: Math.max(5, Math.round(baseLab.ast + drug.effects.ast * intensity * p * indicationFrac)),
      fa: Math.max(20, Math.round(baseLab.fa + drug.effects.fa * intensity * p * indicationFrac)),
      ggt: Math.max(5, Math.round(baseLab.ggt + drug.effects.ggt * intensity * p * indicationFrac)),
      bilirrubinaT: Math.max(0.2, +(baseLab.bilirrubinaT + drug.effects.bilirrubinaT * intensity * p * indicationFrac).toFixed(1)),
      albumina: Math.max(1, +(baseLab.albumina + drug.effects.albumina * intensity * p * indicationFrac).toFixed(1)),
      inr: Math.max(0.8, +(baseLab.inr + drug.effects.inr * intensity * p * indicationFrac).toFixed(1)),
      ...(baseLab.cpk !== undefined ? { cpk: Math.max(30, Math.round(baseLab.cpk + (drug.effects.cpk ?? 0) * intensity * p * indicationFrac)) } : {}),
      ...(baseLab.nh3 !== undefined ? { nh3: Math.max(10, Math.round(baseLab.nh3 + (drug.effects.nh3 ?? 0) * intensity * p * indicationFrac)) } : {}),
    });
  }
  const last = trend[trend.length - 1];
  const sideEffects = Object.entries(drug.sideEffects).map(([k, v]) => ({
    name: k === "hepatotox" ? "Hepatotoxicidade" : k === "gi" ? "GI" : k === "nefrotox" ? "Nefrotoxicidade" : "Neurotoxicidade",
    risco: Math.round(Math.max(0, v * (0.5 + (safe !== null ? effFrac : doseFrac) * 0.8)) * 100),
  }));
  const labGauges = [
    { name: "ALT", value: last.alt, unit: "U/L", refLow: 7, refHigh: 56, status: last.alt > 56 ? "alto" : "normal" },
    { name: "AST", value: last.ast, unit: "U/L", refLow: 10, refHigh: 40, status: last.ast > 40 ? "alto" : "normal" },
    { name: "FA", value: last.fa, unit: "U/L", refLow: 40, refHigh: 129, status: last.fa > 129 ? "alto" : "normal" },
    { name: "GGT", value: last.ggt, unit: "U/L", refLow: 8, refHigh: 61, status: last.ggt > 61 ? "alto" : "normal" },
    { name: "Bili T", value: last.bilirrubinaT, unit: "mg/dL", refLow: 0.1, refHigh: 1.2, status: last.bilirrubinaT > 1.2 ? "alto" : "normal" },
    { name: "Albumina", value: last.albumina, unit: "g/dL", refLow: 3.5, refHigh: 5.5, status: last.albumina < 3.5 ? "baixo" : "normal" },
    { name: "INR", value: last.inr, unit: "", refLow: 0.8, refHigh: 1.2, status: last.inr > 1.2 ? "alto" : "normal" },
    ...(last.cpk !== undefined ? [{ name: "CPK", value: last.cpk, unit: "U/L", refLow: 30, refHigh: 200, status: last.cpk > 200 ? "alto" : "normal" }] : []),
    ...(last.nh3 !== undefined ? [{ name: "Amônia", value: last.nh3, unit: "µmol/L", refLow: 11, refHigh: 35, status: last.nh3 > 35 ? "alto" : "normal" }] : []),
  ];
  return { trend, sideEffects, labGauges, lastLab: last };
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

export default function SimuladorHepatopatia() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<HepatoCase | null>(null);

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
  const [encefalopatia, setEncefalopatia] = useState(1);
  const [ascite, setAscite] = useState(1);
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  const selectedDrug = DRUGS[selectedDrugIdx];

  // Child-Pugh parte do estado clínico do caso (ex.: ascite volumosa e encefalopatia grau II), não de "Ausente".
  useEffect(() => {
    setEncefalopatia(activeCase?.clinical?.encefalopatia ?? 1);
    setAscite(activeCase?.clinical?.ascite ?? 1);
    setSelectedDrugIdx(0);
    setDose(DRUGS[0].doseMin);
  }, [activeCase?.title]);

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({
        id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI,
        patient: cd.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", specialGroup: [] },
        scenario: cd.scenario ?? "", baseLab: cd.baseLab ?? BUILT_IN_CASES[0].baseLab,
        expectedDrugs: cd.expectedDrugs ?? [], clinicalTip: cd.clinicalTip ?? "", references: cd.references ?? [], clinical: cd.clinical, flags: cd.flags,
      });
    }
  }, [virtualRoomCase]);

  const simulation = useMemo(() => computeSimulation(selectedDrug, dose, activeCase?.baseLab ?? BUILT_IN_CASES[0].baseLab), [selectedDrug, dose, activeCase?.baseLab]);
  const displayTrend = useMemo(() => running ? simulation.trend.slice(0, animStep + 1) : simulation.trend, [running, animStep, simulation.trend]);
  const childPugh = useMemo(() => {
    const lab = activeCase ? { ...activeCase.baseLab, ...simulation.lastLab, bilirrubinaT: simulation.lastLab.bilirrubinaT } : BUILT_IN_CASES[0].baseLab;
    return calcChildPugh(lab as any, encefalopatia, ascite);
  }, [activeCase, simulation.lastLab, encefalopatia, ascite]);
  const cpColor = childPugh.class === "A" ? "text-green-500" : childPugh.class === "B" ? "text-yellow-500" : "text-destructive";

  useEffect(() => {
    if (!running) return;
    if (animStep >= simulation.trend.length - 1) { setRunning(false); return; }
    const t = setTimeout(() => setAnimStep(s => s + 1), 300);
    return () => clearTimeout(t);
  }, [running, animStep, simulation.trend.length]);

  const handleStart = () => { setAnimStep(0); setRunning(true); };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return 0;
    const s = lastScore;
    const decisions: SimDecision[] = [
      { label: "Fármaco", userChoice: selectedDrug.name, idealChoice: activeCase.expectedDrugs.join(", ") || "—", correct: activeCase.expectedDrugs.includes(selectedDrug.name), category: "Seleção" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions(SLUG, decisions) });
    return s;
  }, [activeCase, selectedDrug, submitted, submitResults, lastScore]);

  useEffect(() => { if (challengeCompleted && !submitted && activeCase) { handleFinish(); } }, [challengeCompleted]);
  useEffect(() => { if (isVirtualRoom && submitted) { const t = setTimeout(() => navigate("/"), ROOM_EXIT_DELAY_MS); return () => clearTimeout(t); } }, [isVirtualRoom, submitted, navigate]);

  const loadAICase = (c: any) => setActiveCase({ id: c.id, title: c.title, difficulty: c.difficulty, isAI: true, patient: c.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", specialGroup: [] }, scenario: c.scenario ?? "", baseLab: c.baseLab ?? BUILT_IN_CASES[0].baseLab, expectedDrugs: c.expectedDrugs ?? [], clinicalTip: c.clinicalTip ?? "", references: c.references ?? [], clinical: c.clinical, flags: c.flags });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug="farmacoterapia-hepatopatia"
        title="Hepatopatias e Ajuste Terapêutico"
        description="Interprete o hepatograma, calcule o Child-Pugh e ajuste doses em pacientes com doença hepática."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="farmacoterapia-hepatopatia" toolName="Hepatopatias e Ajuste Hepático" /><AdminPromptViewer toolSlug={`sim-${SLUG}`} toolName="Hepatopatias" toolType="simulator" prompt={getNativePrompt(`sim-${SLUG}`) || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA</Button>}
      >
        {BUILT_IN_CASES.map((c, i) => <NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />)}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => (
          <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />
        ))}
      </SimulatorCasePicker>
    );
  }

  const caseIdx = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);

  return (
    <SimulatorWorkspace
      slug="farmacoterapia-hepatopatia"
      simulatorName="Hepatopatias e Ajuste Hepático"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<>
        <button type="button" title="Ver como o Child-Pugh é calculado" onClick={() => document.getElementById("card-child-pugh")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
          <Badge variant="outline" className={`cursor-pointer border-current ${cpColor}`}>Child-Pugh {childPugh.class} ({childPugh.score} pts) · ver cálculo</Badge>
        </button>
        <ShareToolButton toolSlug="farmacoterapia-hepatopatia" toolName="Hepatopatias e Ajuste Hepático" caseId={activeCase.title} />
      </>}
      banners={<>
        {examFeedback && <ExamFeedbackOverlay score={examFeedback.score} simulatorSlug={SLUG} caseTitle={examFeedback.caseTitle} examProgress={examProgress!} onProceed={proceedToNext} isFinalActivity={examFeedback.isFinalActivity} />}
        <ExamBanner simulatorSlug={SLUG} caseTitle={activeCase.title} examProgress={examProgress} />
      </>}
      patient={
        <PatientCard
          name={activeCase.patient.name}
          age={activeCase.patient.age}
          weight={activeCase.patient.weight}
          sex={activeCase.patient.sex}
          scenario={activeCase.scenario}
          extra={activeCase.patient.specialGroup.length > 0 && <div className="flex flex-wrap gap-1.5">{activeCase.patient.specialGroup.map(g => <span key={g} className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium">{g}</span>)}</div>}
        />
      }
      stage={<>
        <ShellPanel title="Hepatograma após o tratamento" icon={<Activity />}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{simulation.labGauges.map(g => <LabValueTile key={g.name} {...g} />)}</div>
        </ShellPanel>

        <ShellPanel title="Tendência laboratorial em 7 dias" aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <p className="mb-2 text-xs text-muted-foreground">Eixo esquerdo: ALT e AST (U/L) e Amônia (µmol/L), quando o caso a tem; o eixo não parte do zero, para destacar a variação; a linha pontilhada é o ALT basal. Eixo direito: INR, Bilirrubina T (mg/dL) e Albumina (g/dL) — escalas diferentes, por isso ficam em eixos separados.</p>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={displayTrend} margin={{ right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="day" label={{ value: "Dia", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis yAxisId="enz" domain={[(min: number) => Math.max(0, Math.floor(min * 0.85)), (max: number) => Math.ceil(max * 1.08)]} stroke="hsl(var(--muted-foreground))" />
              <YAxis yAxisId="fn" orientation="right" domain={[0, "auto"]} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <ReferenceLine yAxisId="enz" y={activeCase?.baseLab.alt} stroke="hsl(var(--chart-1))" strokeDasharray="2 4" strokeOpacity={0.5} label={{ value: "ALT basal", position: "insideTopRight", fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
              <Line yAxisId="enz" type="monotone" dataKey="alt" name="ALT" stroke="hsl(var(--chart-1))" strokeWidth={2} dot />
              <Line yAxisId="enz" type="monotone" dataKey="ast" name="AST" stroke="hsl(var(--chart-2))" strokeWidth={2} dot />
              {activeCase?.baseLab.nh3 !== undefined && <Line yAxisId="enz" type="monotone" dataKey="nh3" name="Amônia (µmol/L)" stroke="hsl(var(--primary))" strokeWidth={3} dot />}
              <Line yAxisId="fn" type="monotone" dataKey="inr" name="INR (eixo dir.)" stroke="hsl(var(--chart-4))" strokeWidth={3} dot />
              <Line yAxisId="fn" type="monotone" dataKey="bilirrubinaT" name="Bili T (eixo dir.)" stroke="hsl(var(--chart-5))" strokeWidth={2} strokeDasharray="4 3" dot={false} />
              <Line yAxisId="fn" type="monotone" dataKey="albumina" name="Albumina (eixo dir.)" stroke="hsl(var(--chart-3))" strokeWidth={2} strokeDasharray="4 3" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <div id="card-child-pugh" className="scroll-mt-20">
          <ShellPanel title="Escore de Child-Pugh" aside={<Badge variant="outline" className={`border-current ${cpColor}`}>Classe {childPugh.class} · {childPugh.score} pts</Badge>}>
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">Soma de 5 variáveis (3 laboratoriais + 2 clínicas), cada uma valendo 1, 2 ou 3 pontos. Os valores laboratoriais usados são os do hepatograma acima (dia 7 do tratamento simulado); encefalopatia e ascite você define aqui.</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Encefalopatia</label>
                  <Select value={String(encefalopatia)} onValueChange={v => setEncefalopatia(Number(v))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="1">Ausente</SelectItem><SelectItem value="2">Grau I-II</SelectItem><SelectItem value="3">Grau III-IV</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Ascite</label>
                  <Select value={String(ascite)} onValueChange={v => setAscite(Number(v))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="1">Ausente</SelectItem><SelectItem value="2">Leve</SelectItem><SelectItem value="3">Mod-Grave</SelectItem></SelectContent>
                  </Select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-1.5 pr-2 font-medium">Variável</th>
                      <th className="py-1.5 pr-2 font-medium">Valor atual</th>
                      <th className="py-1.5 pr-2 font-medium">1 ponto</th>
                      <th className="py-1.5 pr-2 font-medium">2 pontos</th>
                      <th className="py-1.5 pr-2 font-medium">3 pontos</th>
                      <th className="py-1.5 text-right font-medium">Pontos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { name: "Bilirrubina total", value: `${simulation.lastLab.bilirrubinaT} mg/dL`, bands: ["< 2", "2 a 3", "> 3"], pts: childPugh.parts.bili },
                      { name: "Albumina", value: `${simulation.lastLab.albumina} g/dL`, bands: ["> 3,5", "2,8 a 3,5", "< 2,8"], pts: childPugh.parts.alb },
                      { name: "INR", value: `${simulation.lastLab.inr}`, bands: ["< 1,7", "1,7 a 2,3", "> 2,3"], pts: childPugh.parts.inr },
                      { name: "Ascite", value: ["Ausente", "Leve", "Mod-Grave"][ascite - 1], bands: ["Ausente", "Leve", "Mod-Grave"], pts: childPugh.parts.ascite },
                      { name: "Encefalopatia", value: ["Ausente", "Grau I-II", "Grau III-IV"][encefalopatia - 1], bands: ["Ausente", "Grau I-II", "Grau III-IV"], pts: childPugh.parts.encefalopatia },
                    ].map(row => (
                      <tr key={row.name} className="border-b border-border/50">
                        <td className="py-1.5 pr-2 font-medium">{row.name}</td>
                        <td className="py-1.5 pr-2 font-mono">{row.value}</td>
                        {row.bands.map((b, i) => (
                          <td key={i} className={`py-1.5 pr-2 ${row.pts === i + 1 ? "font-bold text-primary" : "text-muted-foreground"}`}>{b}</td>
                        ))}
                        <td className="py-1.5 text-right font-mono font-bold">{row.pts}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={5} className="py-1.5 pr-2 font-semibold">Total</td>
                      <td className={`py-1.5 text-right font-mono font-bold ${cpColor}`}>{childPugh.score}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">Classe <strong>A</strong>: 5–6 pontos · <strong>B</strong>: 7–9 pontos · <strong>C</strong>: 10–15 pontos. Criado para pacientes com cirrose crônica.</p>
            </div>
          </ShellPanel>
        </div>

        <ShellPanel title="Risco de efeitos adversos (%)" icon={<ShieldAlert />}>
          <ResponsiveContainer width="100%" height={130}>
            <BarChart data={simulation.sideEffects} layout="vertical" margin={{ left: 80 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis type="number" domain={[0, 100]} stroke="hsl(var(--muted-foreground))" />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} width={80} />
              <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: "hsl(var(--muted) / 0.4)" }} />
              <Bar dataKey="risco" name="Risco %">{simulation.sideEffects.map((e, i) => <Cell key={i} fill={e.risco > 30 ? "hsl(var(--status-crit))" : e.risco > 15 ? "hsl(var(--status-warn))" : "hsl(var(--status-ok))"} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </ShellPanel>
      </>}
      controls={
        <ShellPanel title="Prescrição">
          <div className="space-y-4">
            <Select value={String(selectedDrugIdx)} onValueChange={v => { setSelectedDrugIdx(Number(v)); setDose(DRUGS[Number(v)].doseMin); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DRUGS.map((d, i) => (!d.caseFlag || activeCase?.flags?.includes(d.caseFlag)) ? <SelectItem key={i} value={String(i)}>{d.name} ({d.class})</SelectItem> : null)}</SelectContent>
            </Select>
            {selectedDrug.noDose ? (
              <p className="text-xs text-muted-foreground">Sem dose: representa uma conduta (retirar o agente causador, ou manter o esquema atual). Só tem efeito nos casos de lesão por fármaco de uso contínuo.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{dose} {selectedDrug.doseUnit}</span></div>
                <Slider value={[dose]} onValueChange={([v]) => setDose(v)} min={selectedDrug.doseMin} max={selectedDrug.doseMax} step={selectedDrug.doseStep} />
                <div className="flex justify-between text-[10px] text-muted-foreground"><span>{selectedDrug.doseMin}</span><span>{selectedDrug.doseMax} {selectedDrug.doseUnit}</span></div>
              </div>
            )}
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}><Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 7 dias"}</Button>
          </div>
        </ShellPanel>
      }
      challenge={<SimulatorChallengeMode challengeSet={getHeppatopatiaChallenges(caseIdx >= 0 ? caseIdx : undefined)} customChallengeSet={aiChallengeSet} patient={activeCase ? {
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
            `Exames no início: ALT ${b.alt} U/L, AST ${b.ast} U/L, bilirrubina total ${b.bilirrubinaT} mg/dL, INR ${b.inr}.`,
            `Exames projetados em 7 dias com essa conduta: ALT ${l.alt} U/L, AST ${l.ast} U/L, bilirrubina total ${l.bilirrubinaT} mg/dL, INR ${l.inr}.`,
            `Em relação ao início, a ALT ${dir(b.alt, l.alt)} e o INR ${dir(b.inr, l.inr)}.`,
            `Child-Pugh projetado: ${childPugh.score} pontos, classe ${childPugh.class}.`,
          ];
          const risks = simulation.sideEffects.filter((s: any) => s.risco > 0).map((s: any) => `${s.name} ${s.risco}%`);
          if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
          return facts;
        },
      } : undefined} simulatorState={{ drug: selectedDrug.name, dose, labGauges: simulation.labGauges, sideEffects: simulation.sideEffects, trend: simulation.trend, lastLab: simulation.lastLab, baseLab: activeCase.baseLab, childPugh, encefalopatia, ascite }} onComplete={(score, total) => { setLastScore(total > 0 ? Math.round((score / total) * 100) : 0); setChallengeCompleted(true); }} />}
      footer={isVirtualRoom && submitted && (!showFeedback ? (
        <div className="space-y-2"><Button onClick={() => setShowFeedback(true)} variant="outline" className="w-full gap-2"><Eye className="h-4 w-4" /> Mostrar resultados</Button><p className="text-center text-xs text-muted-foreground">Resultados enviados ✓ — redirecionando em 5 min…</p></div>
      ) : (
        <div className="space-y-2"><div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-center"><div className={`text-3xl font-bold ${lastScore >= 80 ? "text-status-ok" : lastScore >= 50 ? "text-status-warn" : "text-status-crit"}`}>{lastScore}%</div></div><p className="text-center text-xs text-muted-foreground">Redirecionando em 5 min…</p></div>
      ))}
    />
  );
}
