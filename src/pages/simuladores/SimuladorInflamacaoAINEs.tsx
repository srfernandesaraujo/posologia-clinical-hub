import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Sparkles, Loader2, FlaskConical, Eye, Play, Heart, Activity, Droplets, Flame, Lightbulb } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useSimulatorCases } from "@/hooks/useSimulatorCases";
import { useAICaseChallenges } from "@/hooks/useAICaseChallenges";
import { useVirtualRoomCase } from "@/hooks/useVirtualRoomCase";
import { NativeCaseCard } from "@/components/NativeCaseCard";
import { AICaseCard } from "@/components/AICaseCard";
import { ExamBanner } from "@/components/ExamBanner";
import { ExamFeedbackOverlay } from "@/components/ExamFeedbackOverlay";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, ReferenceArea, Cell } from "recharts";
import { SimulatorCasePicker, SimulatorWorkspace, ShellPanel, PatientCard, VitalTile } from "@/components/simulators/shell/SimulatorShell";
import SimulatorChallengeMode from "@/components/simulators/SimulatorChallengeMode";
import AdminPromptViewer from "@/components/AdminPromptViewer";
import { ShareToolButton } from "@/components/ShareToolButton";
import { useIsEmbed, useEmbedCaseId } from "@/contexts/EmbedContext";
import { getNativePrompt } from "@/data/nativeSystemPrompts";
import { getInflamacaoAINEsChallenges } from "@/data/simulatorChallenges";

const SLUG = "inflamacao-aines";

// ─── Drug Database ──────────────────────────────────────────────────────────
// Motor v2 (revisão dos desafios): a concentração (Cp) é normalizada pela dose de REFERÊNCIA diária de cada fármaco:
// Cp média no equilíbrio = 100 × (dose diária ÷ dose diária de referência). Assim 100 = "exposição de referência" e a
// dose diária máxima aparece como teto. A dose do deslizador é POR ADMINISTRAÇÃO; a dose diária = dose × 24 ÷ intervalo.
// Corticoides: doses comparadas pelo equivalente em prednisona (pdEq); efeito genômico (não segue a Cp hora a hora).
interface AntiInflamDrug {
  name: string; class: string; category: "AINE" | "Corticoide" | "Tópico";
  doseMin: number; doseMax: number; doseStep: number; doseUnit: string;
  intervalMin: number; intervalMax: number;
  bioavailability: number; tmax: number; halfLife: number;
  potency: number; // eficácia máxima relativa (AINEs/tópico); nos corticoides só entra na exposição sistêmica
  refDaily: number; // dose diária (na unidade do fármaco; corticoide: mg de prednisona-equivalente) que define Cp = 100
  maxDaily: number; // teto diário (AINEs/tópico); corticoides: limiar de "dose alta" em mg de prednisona-equivalente
  pdEq?: number; // mg de prednisona equivalentes a 1 mg do fármaco
  sysFactor?: number; // fração da exposição sistêmica (gel tópico ≈ 6%)
  cox1Selectivity: number; // 0 = COX-2 seletivo, 1 = COX-1 seletivo
  pKa: number;
  sideEffects: { gi: number; cv: number; renal: number; bone: number; endocrine: number; immune: number };
  routes: string[];
}

const DRUGS: AntiInflamDrug[] = [
  { name: "Ibuprofeno", class: "AINE não-seletivo", category: "AINE", doseMin: 200, doseMax: 800, doseStep: 100, doseUnit: "mg", intervalMin: 6, intervalMax: 8, bioavailability: 0.9, tmax: 1.5, halfLife: 2, potency: 0.5, refDaily: 2400, maxDaily: 3200, cox1Selectivity: 0.5, pKa: 4.4, sideEffects: { gi: 0.35, cv: 0.2, renal: 0.3, bone: 0, endocrine: 0, immune: 0 }, routes: ["VO"] },
  { name: "Naproxeno", class: "AINE não-seletivo", category: "AINE", doseMin: 250, doseMax: 750, doseStep: 250, doseUnit: "mg", intervalMin: 12, intervalMax: 12, bioavailability: 0.95, tmax: 2, halfLife: 14, potency: 0.55, refDaily: 1000, maxDaily: 1500, cox1Selectivity: 0.6, pKa: 4.2, sideEffects: { gi: 0.4, cv: 0.1, renal: 0.25, bone: 0, endocrine: 0, immune: 0 }, routes: ["VO"] },
  { name: "Diclofenaco", class: "AINE não-seletivo", category: "AINE", doseMin: 25, doseMax: 75, doseStep: 25, doseUnit: "mg", intervalMin: 8, intervalMax: 12, bioavailability: 0.55, tmax: 1, halfLife: 1.5, potency: 0.6, refDaily: 150, maxDaily: 150, cox1Selectivity: 0.35, pKa: 4.0, sideEffects: { gi: 0.3, cv: 0.35, renal: 0.3, bone: 0, endocrine: 0, immune: 0 }, routes: ["VO"] },
  { name: "Celecoxibe", class: "AINE COX-2 seletivo", category: "AINE", doseMin: 100, doseMax: 400, doseStep: 100, doseUnit: "mg", intervalMin: 12, intervalMax: 24, bioavailability: 0.4, tmax: 3, halfLife: 11, potency: 0.55, refDaily: 200, maxDaily: 400, cox1Selectivity: 0.05, pKa: 11.1, sideEffects: { gi: 0.1, cv: 0.4, renal: 0.25, bone: 0, endocrine: 0, immune: 0 }, routes: ["VO"] },
  { name: "Meloxicam", class: "AINE COX-2 preferencial", category: "AINE", doseMin: 7.5, doseMax: 15, doseStep: 7.5, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 0.89, tmax: 5, halfLife: 20, potency: 0.5, refDaily: 15, maxDaily: 15, cox1Selectivity: 0.15, pKa: 4.1, sideEffects: { gi: 0.15, cv: 0.3, renal: 0.2, bone: 0, endocrine: 0, immune: 0 }, routes: ["VO"] },
  // Corticoides (refDaily 10 e maxDaily 20 em mg de prednisona-equivalente por dia)
  { name: "Hidrocortisona", class: "Corticoide", category: "Corticoide", doseMin: 10, doseMax: 300, doseStep: 5, doseUnit: "mg", intervalMin: 6, intervalMax: 8, bioavailability: 0.95, tmax: 1, halfLife: 1.5, potency: 0.3, refDaily: 10, maxDaily: 20, pdEq: 0.25, cox1Selectivity: 0, pKa: 0, sideEffects: { gi: 0.1, cv: 0.15, renal: 0.1, bone: 0.3, endocrine: 0.5, immune: 0.4 }, routes: ["VO", "EV"] },
  { name: "Prednisona", class: "Corticoide", category: "Corticoide", doseMin: 1, doseMax: 60, doseStep: 0.5, doseUnit: "mg", intervalMin: 12, intervalMax: 24, bioavailability: 0.8, tmax: 1.5, halfLife: 3.5, potency: 0.6, refDaily: 10, maxDaily: 20, pdEq: 1, cox1Selectivity: 0, pKa: 0, sideEffects: { gi: 0.15, cv: 0.25, renal: 0.1, bone: 0.5, endocrine: 0.6, immune: 0.5 }, routes: ["VO"] },
  { name: "Prednisolona", class: "Corticoide", category: "Corticoide", doseMin: 1, doseMax: 60, doseStep: 0.5, doseUnit: "mg", intervalMin: 12, intervalMax: 24, bioavailability: 0.9, tmax: 1.5, halfLife: 3.5, potency: 0.6, refDaily: 10, maxDaily: 20, pdEq: 1, cox1Selectivity: 0, pKa: 0, sideEffects: { gi: 0.15, cv: 0.25, renal: 0.1, bone: 0.5, endocrine: 0.6, immune: 0.5 }, routes: ["VO"] },
  { name: "Metilprednisolona", class: "Corticoide", category: "Corticoide", doseMin: 4, doseMax: 48, doseStep: 2, doseUnit: "mg", intervalMin: 12, intervalMax: 24, bioavailability: 0.85, tmax: 1.5, halfLife: 3, potency: 0.65, refDaily: 10, maxDaily: 20, pdEq: 1.25, cox1Selectivity: 0, pKa: 0, sideEffects: { gi: 0.12, cv: 0.2, renal: 0.1, bone: 0.45, endocrine: 0.55, immune: 0.45 }, routes: ["VO", "EV", "Intra-articular"] },
  { name: "Dexametasona", class: "Corticoide", category: "Corticoide", doseMin: 0.5, doseMax: 16, doseStep: 0.25, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 0.8, tmax: 1, halfLife: 36, potency: 0.9, refDaily: 10, maxDaily: 20, pdEq: 6.67, cox1Selectivity: 0, pKa: 0, sideEffects: { gi: 0.15, cv: 0.3, renal: 0.1, bone: 0.55, endocrine: 0.65, immune: 0.5 }, routes: ["VO", "EV"] },
  // Tópico (dose em gramas de gel 1% por aplicação; efeito local, absorção sistêmica ~6%)
  { name: "Diclofenaco gel", class: "AINE tópico", category: "Tópico", doseMin: 1, doseMax: 4, doseStep: 1, doseUnit: "g de gel", intervalMin: 6, intervalMax: 12, bioavailability: 0.06, tmax: 10, halfLife: 1.5, potency: 0.45, refDaily: 16, maxDaily: 16, sysFactor: 0.06, cox1Selectivity: 0.35, pKa: 4.0, sideEffects: { gi: 0.3, cv: 0.35, renal: 0.3, bone: 0, endocrine: 0, immune: 0 }, routes: ["Tópico"] },
];

// ─── Case Type ──────────────────────────────────────────────────────────────
interface InflamCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  created_by?: string; is_marketplace?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; comorbidities: string[] };
  condition: "osteoartrite" | "artrite-reumatoide" | "desmame-corticoide";
  scenario: string;
  initialEVA: number;
  expectedDrug: string;
  gastroprotection: boolean;
  clinicalTip: string;
  references: string[];
  // ── Campos opcionais do motor v2 (casos antigos e por IA não precisam deles) ──
  /** Prescrição em curso ao abrir o caso (fármaco, dose por administração, intervalo em h). */
  current?: { drug: string; dose: number; interval: number };
  /** Multiplicadores de risco vindos de medicamentos em uso (ex.: BRA + diurético, ISRS). */
  interactions?: { gi?: number; renal?: number; pa?: number; label?: string };
  /** TFG basal do paciente (mL/min); padrão 90. */
  baseTfg?: number;
  /** Tempo de uso do corticoide ao abrir o caso (meses); padrão 1. */
  monthsOfUse?: number;
  /** Duração da rigidez matinal sem tratamento (min): mostra o cartão "Rigidez matinal" e o seletor de horário. */
  morningStiffnessMin?: number;
  /** Fração da atividade da AR já controlada pelo DMARD (0-1): mostra o interruptor de DMARD. */
  dmardControl?: number;
  /** IBP já em uso pelo paciente: o interruptor de gastroproteção abre ligado. */
  ibpEmUso?: boolean;
}

const BUILT_IN_CASES: InflamCase[] = [
  {
    title: "Caso 1: OA de Joelho — Seleção de AINE",
    difficulty: "Médio",
    patient: { name: "Roberto Torres", age: 60, weight: 85, sex: "M", comorbidities: ["HAS", "Dislipidemia", "Úlcera péptica prévia"] },
    condition: "osteoartrite",
    scenario: "Paciente de 60 anos com dor no joelho direito há 6 meses, que piora com atividade física e escadas. Crepitação palpável, sem sinais inflamatórios intensos. EVA 6/10. Em uso de losartana e hidroclorotiazida (PA controlada). Úlcera péptica há 3 anos, com H. pylori erradicado. Paracetamol 1 g 8/8 h por 4 semanas, sem melhora satisfatória. TFG estimada ≈ 78 mL/min.",
    initialEVA: 6,
    expectedDrug: "Naproxeno",
    gastroprotection: true,
    interactions: { renal: 1.5, pa: 1.3, label: "Losartana + hidroclorotiazida: o AINE reduz o efeito anti-hipertensivo e soma risco renal ('triple whammy')" },
    baseTfg: 78,
    clinicalTip: "Na OA com risco GI, o naproxeno + IBP é uma boa opção por ter o menor risco cardiovascular entre os AINEs e boa eficácia. A seletividade COX-2 (celecoxibe) reduz o risco GI, mas aumenta o risco CV. AINEs com pKa baixo (4.0-4.5) acumulam-se no líquido sinovial inflamado (pH mais ácido), o que é desejável. A meia-vida do naproxeno (14 h) permite 12/12 h, melhorando a adesão. Em quem usa BRA + diurético, qualquer AINE soma risco de lesão renal e antagoniza o anti-hipertensivo: usar a menor dose eficaz pelo menor tempo.",
    references: ["Aula 8 – Uso de AINE na Osteoartrite", "McGettigan P, Henry D. PLoS Med 2011", "NICE OA Guidelines 2022"],
  },
  {
    title: "Caso 2: OA em Idosa Polimedicada",
    difficulty: "Difícil",
    patient: { name: "Sônia Lima", age: 67, weight: 72, sex: "F", comorbidities: ["HAS", "Osteopenia", "Depressão", "DRGE"] },
    condition: "osteoartrite",
    scenario: "Mulher de 67 anos, dor no joelho esquerdo (OA grau III de Kellgren-Lawrence), EVA 5/10. Em uso de metoprolol 50 mg 12/12 h, citalopram 20 mg/dia, omeprazol 20 mg/dia e cálcio + vitamina D. Paracetamol 4 g/dia por 2 meses, com melhora parcial insuficiente. TFG estimada ≈ 68 mL/min.",
    initialEVA: 5,
    expectedDrug: "Diclofenaco gel",
    gastroprotection: true,
    ibpEmUso: true,
    interactions: { gi: 1.5, renal: 1.2, pa: 1.3, label: "Citalopram (ISRS) + AINE oral: mais sangramento GI; metoprolol: o AINE reduz o efeito anti-hipertensivo" },
    baseTfg: 68,
    clinicalTip: "Em idosos polimedicados com OA, a via tópica (diclofenaco gel) é primeira linha segundo guidelines OARSI/EULAR: eficácia local comparável com absorção sistêmica de apenas 6%, minimizando riscos GI, CV e renais. Interação AINEs + β-bloqueadores e IECAs/BRA: retenção hidrossalina antagoniza o efeito anti-hipertensivo. ISRS + AINE oral soma risco de sangramento mesmo com IBP. O pKa do diclofenaco (4.0) é ideal para acúmulo em tecido inflamado.",
    references: ["Aula 8 – Uso de AINE na Osteoartrite", "OARSI Guidelines 2019", "EULAR OA Recommendations"],
  },
  {
    title: "Caso 3: AR Inicial — Introdução de Corticoide",
    difficulty: "Médio",
    patient: { name: "Tereza Wolff", age: 42, weight: 65, sex: "F", comorbidities: ["Olhos secos (Sjögren secundário)"] },
    condition: "artrite-reumatoide",
    scenario: "Mulher de 42 anos com rigidez matinal de 90 minutos, edema simétrico em MCF e IFP bilaterais, punhos e MTF. Fator reumatoide e anti-CCP positivos. DAS28 = 5,2. EVA 7/10. Iniciou metotrexato 15 mg/semana há 2 semanas (efeito pleno só em 8 a 12 semanas). Sem outros medicamentos em uso.",
    initialEVA: 7,
    expectedDrug: "Prednisona",
    gastroprotection: false,
    monthsOfUse: 0.1,
    morningStiffnessMin: 90,
    dmardControl: 0,
    clinicalTip: "Na AR ativa, a prednisona 7,5-10 mg/dia é usada como 'bridge therapy' enquanto o DMARD (metotrexato) atinge efeito pleno (8-12 semanas). A cronoterapia é fundamental: administrar à noite (22 h) para que o pico plasmático coincida com o pico matinal de IL-6, reduzindo significativamente a rigidez matinal. Dose ≤7,5 mg/dia tem menor risco de EA dose-dependentes. O corticoide bloqueia a fosfolipase A₂ via lipocortina, inibindo toda a cascata do ácido araquidônico (COX + LOX).",
    references: ["Aula 9 – Tratamento da AR com Corticoide", "EULAR RA Guidelines 2022", "Buttgereit F et al. Ann Rheum Dis 2013"],
  },
  {
    title: "Caso 4: EA do Corticoide — Dose vs. Tempo-Dependentes",
    difficulty: "Difícil",
    patient: { name: "Wilson Mendes", age: 55, weight: 90, sex: "M", comorbidities: ["AR há 5 anos", "HAS", "Osteopenia", "Insônia", "Ganho ponderal"] },
    condition: "artrite-reumatoide",
    scenario: "Paciente em uso de prednisona 10 mg/dia VO há 12 meses para AR (EVA 4/10, articulações controladas). PA 155/95 mmHg (estava controlada), ganho de 8 kg, insônia, fácies cushingoide. Glicemia de jejum 112 mg/dL. DEXA: T-score -2,1 em coluna lombar.",
    initialEVA: 4,
    expectedDrug: "Prednisona",
    gastroprotection: false,
    current: { drug: "Prednisona", dose: 10, interval: 24 },
    monthsOfUse: 12,
    dmardControl: 0.4,
    clinicalTip: "Os EA dos corticoides se dividem em DOSE-dependentes (reversíveis com redução: HAS, hiperglicemia, insônia, psicose, miopatia proximal, redistribuição de gordura) e TEMPO-dependentes (instalação lenta, potencialmente irreversíveis: osteoporose, supressão adrenal, catarata, glaucoma, atrofia cutânea). A dose limiar para EA significativos é >7,5 mg/dia de prednisona. Suplementação com Ca²⁺ 1200 mg + Vit D 800 UI/dia é obrigatória em uso crônico.",
    references: ["Aula 10 – Efeitos Adversos dos Corticoides", "Da Silva et al. Ann Rheum Dis 2006", "ACR Glucocorticoid Guidelines"],
  },
  {
    title: "Caso 5: Desmame de Corticoide e Síndrome de Abstinência",
    difficulty: "Difícil",
    patient: { name: "Wilson Mendes (continuação)", age: 55, weight: 90, sex: "M", comorbidities: ["AR há 5 anos", "HAS", "Osteopenia", "Prednisona 10mg/dia há 1 ano"] },
    condition: "desmame-corticoide",
    scenario: "Continuação do caso anterior: após controle da AR com metotrexato + leflunomida (DAS28 em remissão), decidiu-se retirar o corticoide. Em uso de prednisona 10 mg/dia há 12 meses. EVA 3/10, sem edema articular, PCR normal.",
    initialEVA: 3,
    expectedDrug: "Prednisona",
    gastroprotection: false,
    current: { drug: "Prednisona", dose: 10, interval: 24 },
    monthsOfUse: 12,
    dmardControl: 0.7,
    clinicalTip: "O eixo HPA é suprimido após uso de prednisona >5 mg/dia por >3 semanas. A recuperação adrenal pode levar 6-12 meses. Desmame: ↓1-2,5 mg a cada 2-4 semanas até 5 mg/dia, depois ↓0,5-1 mg a cada 4 semanas. Síndrome de abstinência (fadiga, mialgia, artralgia SEM inflamação) ≠ reativação da doença (edema articular, rigidez matinal, ↑PCR). Em situações de estresse (cirurgia, infecção), administrar dose de estresse (hidrocortisona 100 mg EV).",
    references: ["Aula 10 – Efeitos Adversos dos Corticoides", "Prete A et al. Lancet 2021", "Hopkins RL, Leinung MC. Endocr Pract 2005"],
  },
];

// ─── Simulation Engine ──────────────────────────────────────────────────────
interface SimInputs {
  drug: AntiInflamDrug; dose: number; interval: number; route: string; gastroprotection: boolean;
  comorbidities: { has: boolean; drc: boolean; ulcer: boolean; osteoporosis: boolean; diabetes: boolean };
  condition: string; initialEVA: number;
  interactions?: InflamCase["interactions"]; baseTfg?: number;
  months?: number; horario?: "08h" | "22h"; morningStiffnessMin?: number;
  dmardControl?: number; dmardOn?: boolean;
  /** Dose diária atual (mg de prednisona-equivalente) quando a EVA inicial já reflete o esquema em curso. */
  currentPdEq?: number;
}

function computeSimulation(inp: SimInputs) {
  const { drug, dose, interval, route, gastroprotection, comorbidities, condition } = inp;
  const hours = Array.from({ length: 73 }, (_, i) => i);
  const isCort = drug.category === "Corticoide";
  const isTopical = drug.category === "Tópico";
  const isIntraArticular = route === "Intra-articular";
  const sys = drug.sysFactor ?? 1;
  const inter = inp.interactions ?? {};
  const months = inp.months ?? 1;
  const dmardControl = inp.dmardControl ?? 0;
  const dmardOn = inp.dmardOn ?? true;

  // Doses diárias
  const dailyDose = dose * 24 / interval;
  const pdEqDaily = isCort ? dailyDose * (drug.pdEq ?? 1) : 0; // mg de prednisona/dia
  const doseUnits = isCort ? pdEqDaily : dailyDose; // unidade de comparação com refDaily
  const exposure = isCort ? Math.min(pdEqDaily / 20, 1.2) : dailyDose / drug.maxDaily; // 1 = teto diário (AINE) ou 20 mg pred (cort.)

  // Atividade da doença no início da simulação (DMARD reduz a inflamação basal e a dor)
  const dmardActive = dmardControl > 0 && dmardOn;
  const baseInflammation = dmardControl > 0 ? 100 * (1 - (dmardActive ? dmardControl : 0)) : 100;
  // O DMARD ativo já controla parte da doença: sobra menos atividade para o corticoide reduzir
  const steroidScale = 1 - 0.6 * (dmardActive ? dmardControl : 0);

  // Multiplicador de condição
  const conditionMultiplier = isCort
    ? (condition === "osteoartrite" ? (isIntraArticular ? 0.8 : 0.5) : 1.0)
    : condition === "artrite-reumatoide" ? 0.25 : condition === "desmame-corticoide" ? 0.4 : 1.0;

  // Cinética: Cp média no equilíbrio = 100 × (dose diária de referência / dose diária)
  const k = 0.693 / drug.halfLife;
  const ka = 1 / drug.tmax;
  const area = drug.bioavailability * (1 / k - 1 / (k + ka));
  const doseForCp = isCort ? dose * (drug.pdEq ?? 1) : dose;
  const gain = (doseForCp * 100 * 24) / (drug.refDaily * area);

  // Corticoide: efeito genômico saturável, equivalente em prednisona (ED50 = 8 mg/dia)
  const corticoidEffect = isCort ? Math.min((pdEqDaily / (pdEqDaily + 8)) * conditionMultiplier, 0.95) * steroidScale : 0;
  // EVA sem o fármaco: se a EVA do caso já vale para o esquema em curso, desfaz o efeito dele (com o DMARD ativo)
  let evaBase = inp.initialEVA;
  if (inp.currentPdEq && isCort) {
    const eCur = Math.min((inp.currentPdEq / (inp.currentPdEq + 8)) * conditionMultiplier, 0.95) * (1 - 0.6 * dmardControl);
    evaBase = Math.min(10, inp.initialEVA / (1 - 0.85 * eCur));
  }
  if (dmardControl > 0 && !dmardActive) evaBase = Math.min(10, evaBase + 4 * dmardControl);
  const timeFactor = 1 - Math.exp(-months / 6); // acúmulo dos efeitos tempo-dependentes
  const doseFloor = Math.min(pdEqDaily / 5, 1);
  // Abstinência: abaixo de 5 mg/dia de prednisona-equivalente (dose fisiológica), proporcional à supressão do eixo
  const withdrawal = isCort ? timeFactor * Math.max(0, (5 - pdEqDaily) / 5) : 0;

  const evaData: { hour: number; eva: number; cp: number; inflammation: number; toxicLimit: number; therapeuticMin: number; therapeuticMax: number }[] = [];
  const capLine = Math.round((drug.maxDaily / drug.refDaily) * 100);

  for (const h of hours) {
    let cp = 0;
    if (isTopical) {
      // exposição sistêmica do gel (mg absorvidos/dia = g/dia × 10 mg/g × 6%), na mesma escala do diclofenaco oral (Cp 100 = 150 mg/dia × 55% de biodisponibilidade)
      cp = ((dailyDose * 10 * drug.bioavailability) / (150 * 0.55)) * 100 * (1 - Math.exp(-h / 12));
    } else {
      const nDoses = Math.floor(h / interval) + 1;
      for (let d = 0; d < nDoses; d++) {
        const t = h - d * interval;
        if (t < 0) continue;
        cp += drug.bioavailability * (1 - Math.exp(-t / drug.tmax)) * Math.exp(-k * t) * gain;
      }
    }

    let eva: number;
    let inflammation: number;
    if (isCort) {
      const ramp = 1 - Math.exp(-h / 12);
      eva = evaBase * (1 - 0.85 * corticoidEffect * ramp) + 3 * withdrawal * (1 - Math.exp(-h / 24));
      inflammation = baseInflammation * (1 - 0.85 * corticoidEffect * ramp);
    } else {
      // AINEs: analgesia satura em exposição menor; a ação anti-inflamatória exige exposição maior (limiares distintos)
      const x = isTopical ? (dailyDose / drug.refDaily) * (1 - Math.exp(-h / 12)) : cp / 100;
      const analgesic = Math.min(1.1, (1.3 * x) / (x + 0.3));
      const antiInflam = Math.min(1.1, (1.6 * x * x) / (x * x + 0.6));
      eva = evaBase * (1 - 0.9 * drug.potency * conditionMultiplier * analgesic);
      inflammation = baseInflammation * (1 - 0.85 * drug.potency * conditionMultiplier * antiInflam);
    }

    evaData.push({
      hour: h,
      eva: Math.round(Math.min(10, Math.max(0, eva)) * 10) / 10,
      cp: Math.round(cp * 10) / 10,
      inflammation: Math.round(Math.max(0, inflammation) * 10) / 10,
      toxicLimit: capLine,
      therapeuticMin: 50,
      therapeuticMax: capLine,
    });
  }

  // ── Efeitos adversos ──
  const routeSystemicFactor = isIntraArticular ? 0.15 : 1.0;
  const se = drug.sideEffects;
  const corticoidExposureMultiplier = isCort ? Math.min(0.7 + (drug.potency * drug.halfLife) / 6, 1.6) : 1.0;

  let giRisk: number, cvRisk: number, renalRisk: number, boneRisk = 0, hpaRisk = 0, immuneRisk = 0;
  if (isCort) {
    giRisk = se.gi * exposure * 100 * routeSystemicFactor;
    cvRisk = se.cv * exposure * 100 * routeSystemicFactor;
    renalRisk = se.renal * exposure * 100 * routeSystemicFactor;
    // tempo-dependentes: dependem sobretudo do tempo de uso (e de a dose ser > 0), pouco da dose
    boneRisk = se.bone * corticoidExposureMultiplier * (0.2 * exposure + 0.8 * timeFactor * doseFloor) * 100 * routeSystemicFactor;
    hpaRisk = se.endocrine * corticoidExposureMultiplier * (0.1 * exposure + 0.9 * timeFactor * doseFloor) * 100 * routeSystemicFactor;
    immuneRisk = se.immune * corticoidExposureMultiplier * (0.35 * exposure + 0.65 * timeFactor * doseFloor) * 100 * routeSystemicFactor;
  } else {
    giRisk = se.gi * exposure * 100 * sys;
    cvRisk = se.cv * exposure * 100 * sys;
    renalRisk = se.renal * exposure * 100 * sys;
  }
  if (gastroprotection && !isCort) giRisk *= 0.35; // IBP reduz o risco GI em ~65%
  if (comorbidities.ulcer) giRisk *= 1.8;
  if (!isCort && inter.gi) giRisk *= inter.gi;
  if (comorbidities.has) cvRisk *= 1.6;
  if (comorbidities.drc) renalRisk *= 2.5;
  if (!isCort && inter.renal) renalRisk *= inter.renal;
  if (comorbidities.osteoporosis) boneRisk *= 1.8;

  const sideEffectData = [
    { name: "GI", risco: Math.round(Math.min(giRisk, 100)) },
    { name: "CV", risco: Math.round(Math.min(cvRisk, 100)) },
    { name: "Renal", risco: Math.round(Math.min(renalRisk, 100)) },
    { name: "Ósseo", risco: Math.round(Math.min(boneRisk, 100)) },
    { name: "Eixo HPA", risco: Math.round(Math.min(hpaRisk, 100)) },
    { name: "Imune", risco: Math.round(Math.min(immuneRisk, 100)) },
    { name: "Abstinência", risco: Math.round(Math.min(withdrawal * 100, 100)) },
  ];

  // ── Sinais vitais ──
  const lastEVA = evaData[evaData.length - 1]?.eva ?? inp.initialEVA;
  const meanEVA = Math.round((evaData.slice(48).reduce((s, x) => s + x.eva, 0) / 25) * 10) / 10;
  const mineralocorticoidActivity: Record<string, number> = { "Hidrocortisona": 1.0, "Prednisona": 0.8, "Prednisolona": 0.8, "Metilprednisolona": 0.5, "Dexametasona": 0.0 };
  const mcFactor = mineralocorticoidActivity[drug.name] ?? 0.5;
  const corticoidEfficacy = Math.min(pdEqDaily / 12.5, 1.2);
  const paAineBoost = !isCort ? exposure * 18 * sys * (inter.pa ?? 1) : 0;
  const paCorticoidBoost = isCort ? (8 + mcFactor * 18) * corticoidEfficacy * routeSystemicFactor : 0;
  const paHasBoost = comorbidities.has ? 15 : 0;
  const paHasCorticoidSynergy = isCort && comorbidities.has ? mcFactor * 8 * corticoidEfficacy : 0;
  const baseTfg = inp.baseTfg ?? 90;
  const vitals = {
    pas: Math.round(120 + paAineBoost + paCorticoidBoost + paHasBoost + paHasCorticoidSynergy),
    pad: Math.round(80 + (!isCort ? exposure * 8 * sys * (inter.pa ?? 1) : mcFactor * 8 * corticoidEfficacy * routeSystemicFactor) + (comorbidities.has ? 5 : 0)),
    fc: Math.round(72 + (lastEVA / 10) * 10),
    tfg: Math.round(Math.max(25, baseTfg - (!isCort ? exposure * 25 * sys * (inter.renal ?? 1) : 0) - (comorbidities.drc ? 30 : 0))),
    glicemia: Math.round(95 + (isCort ? 45 * Math.min(pdEqDaily / 30, 1) * routeSystemicFactor : 0) + (comorbidities.diabetes ? 25 : 0)),
  };

  // ── Rigidez matinal (opcional): a dose noturna alcança o pico de IL-6 da madrugada ──
  let stiffness: number | undefined;
  if (inp.morningStiffnessMin) {
    const timing = isCort ? (interval === 24 ? (inp.horario === "22h" ? 1.0 : 0.6) : 0.8) : 0.5;
    const effect = isCort ? corticoidEffect : drug.potency * conditionMultiplier * Math.min(1.1, (1.6 * (doseUnits / drug.refDaily) ** 2) / ((doseUnits / drug.refDaily) ** 2 + 0.6));
    stiffness = Math.round(inp.morningStiffnessMin * (1 - 0.85 * effect * timing));
  }

  const cpMean48 = Math.round((evaData.slice(48).reduce((s, x) => s + x.cp, 0) / 25) * 10) / 10;
  const cpTrough48 = Math.min(...evaData.slice(48).map(x => x.cp));
  return {
    evaData, sideEffectData, vitals, finalEVA: lastEVA, meanEVA, dailyDose, pdEqDaily, stiffness, cpMean48, cpTrough48,
    finalInflammation: evaData[evaData.length - 1]?.inflammation ?? 100, withdrawal: Math.round(withdrawal * 100),
  };
}

function normalizeCase(c: any): InflamCase {
  return {
    id: c.id, title: c.title, difficulty: c.difficulty, isAI: c.isAI,
    patient: c.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", comorbidities: [] },
    condition: c.condition ?? "osteoartrite",
    scenario: c.scenario ?? "",
    initialEVA: c.initialEVA ?? 6,
    expectedDrug: c.expectedDrug ?? "",
    gastroprotection: c.gastroprotection ?? false,
    clinicalTip: c.clinicalTip ?? "",
    references: c.references ?? [],
    current: c.current, interactions: c.interactions, baseTfg: c.baseTfg, monthsOfUse: c.monthsOfUse,
    morningStiffnessMin: c.morningStiffnessMin, dmardControl: c.dmardControl, ibpEmUso: c.ibpEmUso,
  };
}

const MONTH_OPTIONS = [
  { v: 0.1, l: "Início (poucos dias)" }, { v: 0.5, l: "2 semanas" }, { v: 1, l: "1 mês" },
  { v: 3, l: "3 meses" }, { v: 6, l: "6 meses" }, { v: 12, l: "12 meses" }, { v: 24, l: "24 meses" },
];

export default function SimuladorInflamacaoAINEs() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<InflamCase | null>(null);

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
  const [dose, setDose] = useState(200);
  const [interval, setInterval_] = useState(8);
  const [route, setRoute] = useState<string>("VO");
  const [gastroprotection, setGastroprotection] = useState(false);
  const [months, setMonths] = useState(1);
  const [horario, setHorario] = useState<"08h" | "22h">("08h");
  const [dmardOn, setDmardOn] = useState(true);
  const [comorbidities, setComorbidities] = useState({ has: false, drc: false, ulcer: false, osteoporosis: false, diabetes: false });
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  // Determine active case index for case-specific challenges
  const activeCaseIndex = useMemo(() => {
    if (!activeCase) return undefined;
    const idx = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
    return idx >= 0 ? idx : undefined;
  }, [activeCase]);

  const drug = DRUGS[selectedDrugIdx];

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase(normalizeCase({ ...cd, id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI }));
    }
  }, [virtualRoomCase]);

  const resetToInitial = useCallback(() => {
    if (!activeCase) return;
    const curIdx = activeCase.current ? DRUGS.findIndex(d => d.name === activeCase.current!.drug) : -1;
    const startIdx = curIdx >= 0 ? curIdx : 0;
    setSelectedDrugIdx(startIdx);
    setDose(curIdx >= 0 ? activeCase.current!.dose : DRUGS[startIdx].doseMin);
    setInterval_(curIdx >= 0 ? activeCase.current!.interval : DRUGS[startIdx].intervalMin);
    setRoute(DRUGS[startIdx].routes[0]);
    setGastroprotection(!!activeCase.ibpEmUso);
    setMonths(activeCase.monthsOfUse ?? 1);
    setHorario("08h");
    setDmardOn(true);
    const patientComorbidities = activeCase.patient.comorbidities.map(c => c.toLowerCase());
    setComorbidities({
      has: patientComorbidities.some(c => c.includes("has") || c.includes("hipertens")),
      drc: patientComorbidities.some(c => c.includes("renal") || c.includes("drc")),
      ulcer: patientComorbidities.some(c => c.includes("úlcera") || c.includes("péptica")),
      osteoporosis: patientComorbidities.some(c => c.includes("osteo")),
      diabetes: patientComorbidities.some(c => c.includes("diabet")),
    });
    setRunning(false);
    setAnimStep(0);
  }, [activeCase]);

  useEffect(() => {
    resetToInitial();
  }, [activeCase]);

  useEffect(() => {
    if (selectedDrugIdx >= 0) {
      const clamped = Math.max(drug.doseMin, Math.min(dose, drug.doseMax));
      setDose(Math.min(drug.doseMax, drug.doseMin + Math.round((clamped - drug.doseMin) / drug.doseStep) * drug.doseStep));
      setInterval_(Math.max(drug.intervalMin, Math.min(interval, drug.intervalMax)));
      // Reset route to first available when drug changes
      if (!drug.routes.includes(route)) setRoute(drug.routes[0]);
    }
  }, [selectedDrugIdx]);

  const simulation = useMemo(() => {
    const cur = activeCase?.current ? DRUGS.find(d => d.name === activeCase.current!.drug) : undefined;
    const currentPdEq = cur && activeCase?.current ? activeCase.current.dose * 24 / activeCase.current.interval * (cur.pdEq ?? 0) : undefined;
    return computeSimulation({
      drug, dose, interval, route, gastroprotection, comorbidities,
      condition: activeCase?.condition ?? "osteoartrite", initialEVA: activeCase?.initialEVA ?? 6,
      interactions: activeCase?.interactions, baseTfg: activeCase?.baseTfg, months, horario,
      morningStiffnessMin: activeCase?.morningStiffnessMin, dmardControl: activeCase?.dmardControl, dmardOn, currentPdEq,
    });
  }, [drug, dose, interval, route, gastroprotection, comorbidities, activeCase, months, horario, dmardOn]);

  const displayedEvaData = useMemo(() =>
    running ? simulation.evaData.slice(0, animStep + 1) : simulation.evaData,
    [running, animStep, simulation.evaData]
  );

  useEffect(() => {
    if (!running) return;
    if (animStep >= simulation.evaData.length - 1) { setRunning(false); return; }
    const t = setTimeout(() => setAnimStep(s => s + 1), 40);
    return () => clearTimeout(t);
  }, [running, animStep, simulation.evaData.length]);

  const handleStart = () => { setAnimStep(0); setRunning(true); };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return 0;
    const drugOk = drug.name === activeCase.expectedDrug;
    // A gastroproteção só é avaliada quando o fármaco escolhido é um AINE oral
    const gastropOk = drug.category !== "AINE" || activeCase.gastroprotection === gastroprotection;
    const evaReduced = simulation.meanEVA <= 4;
    const s = (drugOk ? 40 : 0) + (gastropOk ? 30 : 0) + (evaReduced ? 30 : 0);
    setLastScore(s);
    const decisions: SimDecision[] = [
      { label: "AINE selecionado", userChoice: drug.name, idealChoice: activeCase.expectedDrug, correct: drugOk, category: "Seleção" },
      { label: "Gastroproteção", userChoice: drug.category !== "AINE" ? "Não se aplica" : gastroprotection ? "Sim" : "Não", idealChoice: activeCase.gastroprotection ? "Sim" : "Não", correct: gastropOk, category: "Segurança", explanation: !gastropOk ? "Avalie fatores de risco GI para decidir gastroproteção" : undefined },
      { label: "Dose", userChoice: `${dose} ${drug.doseUnit} a cada ${interval} h (${simulation.dailyDose} ${drug.doseUnit}/dia)`, idealChoice: drug.category === "Corticoide" ? "Menor dose eficaz pelo menor tempo" : `Até ${drug.maxDaily} ${drug.doseUnit}/dia`, correct: drug.category === "Corticoide" || simulation.dailyDose <= drug.maxDaily, category: "Posologia" },
      { label: "Controle da dor", userChoice: `EVA média 48-72 h: ${simulation.meanEVA.toFixed(1)}`, idealChoice: "EVA média ≤ 4", correct: evaReduced, category: "Desfecho clínico" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions("inflamacao-aines", decisions) });
    return s;
  }, [activeCase, drug, dose, interval, gastroprotection, simulation.meanEVA, simulation.dailyDose, submitted, submitResults]);

  useEffect(() => {
    if (challengeCompleted && !submitted && activeCase) {
      handleFinish();
      const cs = sessionStorage.getItem("challengeScore");
      if (cs) setLastScore(Number(cs));
    }
  }, [challengeCompleted]);

  useEffect(() => {
    if (isVirtualRoom && submitted) {
      const t = setTimeout(() => navigate("/"), ROOM_EXIT_DELAY_MS);
      return () => clearTimeout(t);
    }
  }, [isVirtualRoom, submitted, navigate]);

  const loadAICase = (c: any) => setActiveCase(normalizeCase({ ...c, isAI: true }));

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug={SLUG}
        title="Inflamação e Anti-inflamatórios"
        description="Selecione AINEs e corticoides considerando seletividade COX, pKa, meia-vida, comorbidades e riscos."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="inflamacao-aines" toolName="Inflamação e Anti-inflamatórios" /><AdminPromptViewer toolSlug="sim-inflamacao-aines" toolName="Inflamação e Anti-inflamatórios" toolType="simulator" prompt={getNativePrompt("sim-inflamacao-aines") || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA</Button>}
      >
        {BUILT_IN_CASES.map((c, i) => <NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />)}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />)}
      </SimulatorCasePicker>
    );
  }

  const conditionLabel: Record<string, string> = { osteoartrite: "Osteoartrite", "artrite-reumatoide": "Artrite Reumatoide", "desmame-corticoide": "Desmame de Corticoide" };
  const tooltipProps = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }, labelStyle: { color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" } };
  const vitalTiles = [
    { name: "PA", icon: <Activity />, value: `${simulation.vitals.pas}/${simulation.vitals.pad}`, unit: "mmHg", alert: simulation.vitals.pas > 140 },
    { name: "FC", icon: <Heart />, value: simulation.vitals.fc, unit: "bpm", alert: false },
    { name: "TFG", icon: <Droplets />, value: simulation.vitals.tfg, unit: "mL/min", alert: simulation.vitals.tfg < 60 },
    { name: "Glicemia", icon: <Flame />, value: simulation.vitals.glicemia, unit: "mg/dL", alert: simulation.vitals.glicemia > 126 },
    { name: "COX-1/COX-2", icon: <FlaskConical />, value: drug.category !== "Corticoide" ? `${Math.round(drug.cox1Selectivity * 100)}/${Math.round((1 - drug.cox1Selectivity) * 100)}` : "N/A", note: "Seletividade" },
    ...(simulation.stiffness !== undefined ? [{ name: "Rigidez matinal", icon: <Activity />, value: simulation.stiffness, unit: "min", alert: simulation.stiffness > 60 }] : []),
  ];

  return (
    <SimulatorWorkspace
      slug={SLUG}
      simulatorName="Inflamação e Anti-inflamatórios"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<><Badge variant="secondary">{conditionLabel[activeCase.condition] ?? activeCase.condition}</Badge><ShareToolButton toolSlug="inflamacao-aines" toolName="Inflamação e Anti-inflamatórios" caseId={activeCase.title} /></>}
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
          extra={<>
            {activeCase.patient.comorbidities.length > 0 && <p className="text-xs"><span className="text-muted-foreground">Comorbidades:</span> {activeCase.patient.comorbidities.join(", ")}</p>}
            {activeCase.interactions?.label && <p className="text-xs"><span className="text-muted-foreground">Interação a considerar:</span> {activeCase.interactions.label}</p>}
            <p className="text-xs"><span className="text-muted-foreground">EVA inicial:</span> <span className="font-mono font-semibold text-status-crit">{activeCase.initialEVA}/10</span></p>
          </>}
        />
      }
      stage={<>
        <ShellPanel title="Sinais vitais e monitoramento" icon={<Activity />} aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-5">{vitalTiles.map(v => <VitalTile key={v.name} {...v} />)}</div>
        </ShellPanel>

        <ShellPanel title="Dor (EVA) e inflamação (% do basal) em 72 h" aside={<span className="text-[11px] text-muted-foreground">EVA média 48–72 h: <b className="font-mono">{simulation.meanEVA}</b> · Inflamação em 72 h: <b className="font-mono">{simulation.finalInflammation}%</b></span>}>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={displayedEvaData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis yAxisId="left" domain={[0, 10]} label={{ value: "EVA", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <YAxis yAxisId="right" orientation="right" domain={[0, 100]} label={{ value: "Inflam. (%)", angle: 90, position: "insideRight" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Legend />
              <ReferenceArea yAxisId="left" y1={7} y2={10} fill="hsl(var(--status-crit))" fillOpacity={0.08} />
              <ReferenceArea yAxisId="left" y1={0} y2={4} fill="hsl(var(--status-ok))" fillOpacity={0.06} label={{ value: "Controle adequado", fill: "hsl(var(--status-ok))", fontSize: 10 }} />
              <Line yAxisId="left" type="monotone" dataKey="eva" name="EVA" stroke="hsl(var(--status-crit))" dot={false} strokeWidth={2.5} />
              <Line yAxisId="right" type="monotone" dataKey="inflammation" name="Inflamação (%)" stroke="hsl(var(--status-warn))" dot={false} strokeWidth={2} strokeDasharray="5 5" />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <ShellPanel title={`Concentração plasmática · ${drug.name}`} aside={<span className="text-[11px] text-muted-foreground">Cp média 48–72 h: <b className="font-mono">{simulation.cpMean48}</b></span>}>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={displayedEvaData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis label={{ value: "Cp (100 = dose de referência)", angle: -90, position: "insideLeft", style: { fontSize: 10 } }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Legend />
              <ReferenceArea y1={50} y2={simulation.evaData[0].toxicLimit} fill="hsl(var(--status-ok))" fillOpacity={0.08} label={{ value: "Faixa eficaz (Cp média)", fill: "hsl(var(--status-ok))", fontSize: 10 }} />
              <ReferenceLine y={simulation.evaData[0].toxicLimit} stroke="hsl(var(--status-crit))" strokeDasharray="5 5" label={{ value: drug.category === "Corticoide" ? "Dose alta (20 mg pred./dia)" : "Teto da dose diária", fill: "hsl(var(--status-crit))", fontSize: 10 }} />
              <Line type="monotone" dataKey="cp" name="Cp" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <ShellPanel title="Risco de efeitos adversos por sistema (%)">
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={simulation.sideEffectData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Bar dataKey="risco" name="Risco (%)" radius={[4, 4, 0, 0]}>
                {simulation.sideEffectData.map((e: { risco: number }, i: number) => <Cell key={i} fill={e.risco > 30 ? "hsl(var(--status-crit))" : e.risco > 15 ? "hsl(var(--status-warn))" : "hsl(var(--status-ok))"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ShellPanel>

        {activeCase.clinicalTip && (
          <ShellPanel title="Dica clínica" icon={<Lightbulb />}>
            <p className="text-sm text-muted-foreground">{activeCase.clinicalTip}</p>
            {activeCase.references?.length > 0 && (
              <div className="mt-2 space-y-0.5">
                <p className="text-[11px] font-semibold text-muted-foreground">Referências</p>
                {activeCase.references.map((r, i) => <p key={i} className="text-xs text-muted-foreground">• {r}</p>)}
              </div>
            )}
          </ShellPanel>
        )}
      </>}
      controls={
        <ShellPanel title="Prescrição">
          <div className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Fármaco</label>
              <Select value={String(selectedDrugIdx)} onValueChange={v => setSelectedDrugIdx(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DRUGS.map((d, i) => <SelectItem key={i} value={String(i)}>{d.name} ({d.class})</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {drug.category === "AINE" ? `COX-1: ${Math.round(drug.cox1Selectivity * 100)}% · pKa: ${drug.pKa} · t½: ${drug.halfLife} h · biodisponibilidade ${Math.round(drug.bioavailability * 100)}% · máx. ${drug.maxDaily} mg/dia` :
                  drug.category === "Corticoide" ? `Equivale a ${drug.pdEq} mg de prednisona por mg · t½ plasmática: ${drug.halfLife} h` :
                    `Gel 1% (10 mg de diclofenaco por g) · absorção sistêmica: ${Math.round(drug.bioavailability * 100)}% · biodisponibilidade oral de referência: 55% · máx. ${drug.maxDaily} g de gel/dia`}
                {" · Via: "}{drug.routes.join(", ")}
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{dose} {drug.doseUnit}</span></div>
              <Slider value={[dose]} onValueChange={([v]) => setDose(v)} min={drug.doseMin} max={drug.doseMax} step={drug.doseStep} />
              <div className="flex justify-between text-[10px] text-muted-foreground"><span>{drug.doseMin}</span><span>{drug.doseMax} {drug.doseUnit} por administração</span></div>
              <p className={`text-[11px] ${drug.category !== "Corticoide" && simulation.dailyDose > drug.maxDaily ? "font-semibold text-status-crit" : "text-muted-foreground"}`}>
                Dose diária: <span className="font-mono font-semibold">{simulation.dailyDose} {drug.doseUnit}</span>
                {drug.category === "Corticoide" ? <> · equivalente a <span className="font-mono font-semibold">{Math.round(simulation.pdEqDaily * 10) / 10} mg de prednisona/dia</span></> : <> (máx. {drug.maxDaily}{simulation.dailyDose > drug.maxDaily ? " — acima do máximo!" : ""})</>}
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Intervalo</span><span className="font-mono font-semibold text-primary">{interval} h</span></div>
              <Slider value={[interval]} onValueChange={([v]) => setInterval_(v)} min={drug.intervalMin} max={drug.intervalMax} step={1} />
            </div>
            {drug.routes.length > 1 && (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Via de administração</label>
                <Select value={route} onValueChange={setRoute}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{drug.routes.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
                {route === "Intra-articular" && <p className="text-[11px] text-status-ok">Infiltração local — riscos sistêmicos drasticamente reduzidos</p>}
              </div>
            )}
            {drug.category === "AINE" && (
              <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">Gastroproteção (IBP)<Switch checked={gastroprotection} onCheckedChange={setGastroprotection} /></label>
            )}
            {drug.category === "Corticoide" && (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Tempo de uso do corticoide</label>
                <Select value={String(months)} onValueChange={v => setMonths(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{MONTH_OPTIONS.map(o => <SelectItem key={o.v} value={String(o.v)}>{o.l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            {drug.category === "Corticoide" && activeCase.morningStiffnessMin && (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Horário da dose</label>
                <Select value={horario} onValueChange={v => setHorario(v as "08h" | "22h")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="08h">08h (manhã)</SelectItem><SelectItem value="22h">22h (à noite)</SelectItem></SelectContent>
                </Select>
              </div>
            )}
            {!!activeCase.dmardControl && (
              <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">DMARD em uso (metotrexato)<Switch checked={dmardOn} onCheckedChange={setDmardOn} /></label>
            )}
            <div className="space-y-2.5 border-t border-border pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Comorbidades do paciente</p>
              {[
                { key: "has" as const, label: "HAS" },
                { key: "drc" as const, label: "DRC" },
                { key: "ulcer" as const, label: "Úlcera péptica" },
                { key: "osteoporosis" as const, label: "Osteoporose" },
                { key: "diabetes" as const, label: "Diabetes" },
              ].map(c => (
                <label key={c.key} className="flex cursor-pointer items-center justify-between gap-3 text-sm">
                  {c.label}
                  <Switch checked={comorbidities[c.key]} onCheckedChange={v => setComorbidities(prev => ({ ...prev, [c.key]: v }))} />
                </label>
              ))}
            </div>
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}><Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 72 h"}</Button>
          </div>
        </ShellPanel>
      }
      challenge={
        <SimulatorChallengeMode
          challengeSet={getInflamacaoAINEsChallenges(activeCaseIndex)} customChallengeSet={aiChallengeSet}
          patient={{
            name: activeCase.patient.name,
            age: activeCase.patient.age,
            sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
            scenario: activeCase.scenario,
            // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
            buildFacts: () => {
              const facts = [
                `Conduta montada pelo grupo no simulador: ${drug.name} ${dose} mg a cada ${interval} h, via ${route}${gastroprotection ? ", com gastroproteção" : ", sem gastroproteção"}.`,
                `EVA descrita no início do caso: ${activeCase.initialEVA}/10.`,
                `EVA projetada com essa conduta em 72 h: ${simulation.finalEVA}/10; média das últimas 24 h ${simulation.meanEVA}/10.`,
                `Inflamação projetada em 72 h: ${simulation.finalInflammation}% do valor basal.`,
                `Dose diária total: ${simulation.dailyDose} mg/dia.`,
              ];
              const comorb = [comorbidities.has && "hipertensão", comorbidities.drc && "doença renal crônica", comorbidities.ulcer && "úlcera péptica", comorbidities.osteoporosis && "osteoporose", comorbidities.diabetes && "diabetes"].filter(Boolean);
              if (comorb.length) facts.push(`Comorbidades consideradas na simulação: ${comorb.join(", ")}.`);
              if (simulation.stiffness !== undefined) facts.push(`Rigidez matinal projetada: ${simulation.stiffness} min.`);
              if (drug.category === "Corticoide" || simulation.withdrawal > 0) facts.push(`Risco de abstinência/supressão do eixo calculado para essa conduta: ${simulation.withdrawal}%.`);
              facts.push(`Sinais vitais projetados em 72 h: FC ${simulation.vitals.fc} bpm, PA ${simulation.vitals.pas}/${simulation.vitals.pad} mmHg, TFG ${simulation.vitals.tfg} mL/min, glicemia ${simulation.vitals.glicemia} mg/dL.`);
              const risks = simulation.sideEffectData.filter(e => e.risco > 0).map(e => `${e.name} ${e.risco}%`);
              if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
              return facts;
            },
          }}
          simulatorState={{
            drug: drug.name, drugClass: drug.class, drugCategory: drug.category, dose, interval, route, dailyDose: simulation.dailyDose, pdEqDaily: simulation.pdEqDaily,
            gastroprotection, comorbidities, condition: activeCase.condition, months, horario, dmardOn,
            finalEVA: simulation.finalEVA, meanEVA: simulation.meanEVA, vitals: simulation.vitals, cox1: drug.cox1Selectivity, pKa: drug.pKa, halfLife: drug.halfLife,
            sideEffectData: simulation.sideEffectData, risks: Object.fromEntries(simulation.sideEffectData.map(e => [e.name, e.risco])),
            inflammation: simulation.finalInflammation, cpMean: simulation.cpMean48, cpTrough: simulation.cpTrough48, stiffness: simulation.stiffness, withdrawal: simulation.withdrawal,
          }}
          onResetForChallenge={resetToInitial}
          onComplete={() => setChallengeCompleted(true)}
        />
      }
      footer={isVirtualRoom && submitted && (!showFeedback ? (
        <div className="space-y-2">
          <Button onClick={() => setShowFeedback(true)} variant="outline" className="w-full gap-2"><Eye className="h-4 w-4" /> Mostrar resultados</Button>
          <p className="text-center text-xs text-muted-foreground">Resultados enviados ✓ — redirecionando para a página inicial em 5 min…</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-center">
            <div className={`text-3xl font-bold ${lastScore >= 80 ? "text-status-ok" : lastScore >= 50 ? "text-status-warn" : "text-status-crit"}`}>{lastScore}%</div>
            <p className="text-sm text-muted-foreground">{lastScore >= 80 ? "🏆 Excelente desempenho!" : lastScore >= 50 ? "📈 Bom, pode melhorar" : "⚠️ Revise seus conceitos"}</p>
          </div>
          <p className="text-center text-xs text-muted-foreground">Redirecionando para a página inicial em 5 min…</p>
        </div>
      ))}
    />
  );
}
