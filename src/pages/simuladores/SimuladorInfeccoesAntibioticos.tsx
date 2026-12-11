import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Sparkles, Loader2, Eye, Play, Heart, Activity, Bug, Thermometer, ShieldAlert, Lightbulb } from "lucide-react";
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
import { getInfeccoesAntibioticosChallenges } from "@/data/simulatorChallenges";

const SLUG = "infeccoes-antibioticos";

// ─── Drug Database ──────────────────────────────────────────────────────────
interface Antibiotic {
  name: string; class: string;
  doseMin: number; doseMax: number; doseUnit: string;
  intervalMin: number; intervalMax: number;
  bioavailability: number; tmax: number; halfLife: number;
  urinaryConcentration: number; // 0-1 (fraction reaching urine)
  intestinalConcentration: number; // 0-1 (fraction reaching intestine)
  spectrum: number; // 0-1 breadth of spectrum
  mic: number; // typical MIC for target pathogen (arbitrary units)
  sideEffects: { gi: number; tendinite: number; nefro: number; disbiose: number; foto: number; qt: number };
  routes: string[];
  safePregnancy: boolean;
  safeDRC: boolean;
  safeElderly: boolean;
  /** Só age na bexiga/urina: não alcança o parênquima renal (nitrofurantoína, fosfomicina oral). Só pesa na pielonefrite. */
  soBexiga?: boolean;
  /** Meia-vida da concentração NA URINA (h), usada nas infecções urinárias no lugar da t½ plasmática (a urina retém o fármaco por mais tempo que o plasma). */
  siteHalfLife?: number;
}

// MIC values are calibrated in same arbitrary units as Cp (peak Cp at standard dose ~ 30-200 u.a.)
// urinaryConcentration / intestinalConcentration are TISSUE PENETRATION FACTORS (site-vs-plasma) — values >1 mean drug concentrates in that compartment beyond plasma (e.g., nitrofurantoin in urine).
const DRUGS: Antibiotic[] = [
  // ITU drugs
  { name: "Nitrofurantoína", class: "Nitrofurano", doseMin: 50, doseMax: 100, doseUnit: "mg", intervalMin: 6, intervalMax: 8, bioavailability: 0.9, tmax: 1, halfLife: 0.5, urinaryConcentration: 50, intestinalConcentration: 0.05, spectrum: 0.3, mic: 20, sideEffects: { gi: 0.3, tendinite: 0, nefro: 0.15, disbiose: 0.1, foto: 0.05, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: false, safeElderly: true, soBexiga: true, siteHalfLife: 2 },
  { name: "Fosfomicina", class: "Fosfomicina", doseMin: 3000, doseMax: 3000, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 0.4, tmax: 2, halfLife: 36, urinaryConcentration: 100, intestinalConcentration: 0.1, spectrum: 0.4, mic: 25, sideEffects: { gi: 0.2, tendinite: 0, nefro: 0.05, disbiose: 0.08, foto: 0, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true, soBexiga: true },
  { name: "SMX-TMP", class: "Sulfonamida", doseMin: 400, doseMax: 800, doseUnit: "mg", intervalMin: 12, intervalMax: 12, bioavailability: 0.85, tmax: 2, halfLife: 10, urinaryConcentration: 8, intestinalConcentration: 0.4, spectrum: 0.5, mic: 15, sideEffects: { gi: 0.2, tendinite: 0, nefro: 0.2, disbiose: 0.15, foto: 0.15, qt: 0.05 }, routes: ["VO"], safePregnancy: false, safeDRC: false, safeElderly: false },
  { name: "Ciprofloxacino", class: "Fluoroquinolona", doseMin: 250, doseMax: 750, doseUnit: "mg", intervalMin: 12, intervalMax: 12, bioavailability: 0.7, tmax: 1.5, halfLife: 4, urinaryConcentration: 6, intestinalConcentration: 4, spectrum: 0.7, mic: 8, sideEffects: { gi: 0.25, tendinite: 0.3, nefro: 0.1, disbiose: 0.35, foto: 0.2, qt: 0.15 }, routes: ["VO", "EV"], safePregnancy: false, safeDRC: true, safeElderly: false, siteHalfLife: 6 },
  { name: "Norfloxacino", class: "Fluoroquinolona", doseMin: 400, doseMax: 400, doseUnit: "mg", intervalMin: 12, intervalMax: 12, bioavailability: 0.4, tmax: 1.5, halfLife: 4, urinaryConcentration: 12, intestinalConcentration: 0.6, spectrum: 0.5, mic: 10, sideEffects: { gi: 0.2, tendinite: 0.25, nefro: 0.1, disbiose: 0.3, foto: 0.15, qt: 0.1 }, routes: ["VO"], safePregnancy: false, safeDRC: true, safeElderly: false, siteHalfLife: 6 },
  { name: "Amoxicilina", class: "Betalactâmico", doseMin: 250, doseMax: 1000, doseUnit: "mg", intervalMin: 8, intervalMax: 8, bioavailability: 0.9, tmax: 1.5, halfLife: 1.3, urinaryConcentration: 5, intestinalConcentration: 0.4, spectrum: 0.4, mic: 12, sideEffects: { gi: 0.15, tendinite: 0, nefro: 0.05, disbiose: 0.15, foto: 0, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true, siteHalfLife: 3.5 },
  { name: "Cefalexina", class: "Cefalosporina 1ª", doseMin: 250, doseMax: 1000, doseUnit: "mg", intervalMin: 6, intervalMax: 8, bioavailability: 0.95, tmax: 1, halfLife: 1, urinaryConcentration: 12, intestinalConcentration: 0.2, spectrum: 0.45, mic: 14, sideEffects: { gi: 0.1, tendinite: 0, nefro: 0.05, disbiose: 0.1, foto: 0, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true, siteHalfLife: 2.5 },
  { name: "Ceftriaxona", class: "Cefalosporina 3ª", doseMin: 1000, doseMax: 2000, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 1.0, tmax: 0.5, halfLife: 8, urinaryConcentration: 6, intestinalConcentration: 1.2, spectrum: 0.75, mic: 6, sideEffects: { gi: 0.15, tendinite: 0, nefro: 0.1, disbiose: 0.3, foto: 0, qt: 0 }, routes: ["EV", "IM"], safePregnancy: true, safeDRC: true, safeElderly: true },
  { name: "Ertapenem", class: "Carbapenêmico", doseMin: 1000, doseMax: 1000, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 1.0, tmax: 0.5, halfLife: 4, urinaryConcentration: 6, intestinalConcentration: 0.3, spectrum: 0.85, mic: 6, sideEffects: { gi: 0.15, tendinite: 0, nefro: 0.05, disbiose: 0.35, foto: 0, qt: 0 }, routes: ["EV", "IM"], safePregnancy: true, safeDRC: true, safeElderly: true, siteHalfLife: 6 },
  // Diarrhea drugs
  { name: "Azitromicina", class: "Macrolídeo", doseMin: 250, doseMax: 500, doseUnit: "mg", intervalMin: 24, intervalMax: 24, bioavailability: 0.4, tmax: 2, halfLife: 68, urinaryConcentration: 0.5, intestinalConcentration: 8, spectrum: 0.55, mic: 6, sideEffects: { gi: 0.2, tendinite: 0, nefro: 0.05, disbiose: 0.15, foto: 0, qt: 0.2 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true },
  { name: "Metronidazol", class: "Nitroimidazol", doseMin: 250, doseMax: 500, doseUnit: "mg", intervalMin: 8, intervalMax: 8, bioavailability: 0.95, tmax: 1, halfLife: 8, urinaryConcentration: 0.8, intestinalConcentration: 5, spectrum: 0.35, mic: 10, sideEffects: { gi: 0.3, tendinite: 0, nefro: 0.05, disbiose: 0.05, foto: 0, qt: 0.05 }, routes: ["VO", "EV"], safePregnancy: false, safeDRC: true, safeElderly: true },
  { name: "Doxiciclina", class: "Tetraciclina", doseMin: 100, doseMax: 200, doseUnit: "mg", intervalMin: 12, intervalMax: 24, bioavailability: 0.95, tmax: 2, halfLife: 18, urinaryConcentration: 1.5, intestinalConcentration: 3, spectrum: 0.55, mic: 8, sideEffects: { gi: 0.25, tendinite: 0, nefro: 0.05, disbiose: 0.2, foto: 0.35, qt: 0 }, routes: ["VO"], safePregnancy: false, safeDRC: true, safeElderly: true },
  { name: "Vancomicina oral", class: "Glicopeptídeo", doseMin: 125, doseMax: 500, doseUnit: "mg", intervalMin: 6, intervalMax: 6, bioavailability: 0.0, tmax: 0, halfLife: 0, urinaryConcentration: 0.0, intestinalConcentration: 50, spectrum: 0.6, mic: 8, sideEffects: { gi: 0.15, tendinite: 0, nefro: 0.0, disbiose: 0.05, foto: 0, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true },
  { name: "SRO (Soro de Reidratação)", class: "Reidratação", doseMin: 200, doseMax: 1000, doseUnit: "mL", intervalMin: 1, intervalMax: 4, bioavailability: 1.0, tmax: 0.5, halfLife: 0, urinaryConcentration: 0, intestinalConcentration: 0, spectrum: 0, mic: 999, sideEffects: { gi: 0, tendinite: 0, nefro: 0, disbiose: 0, foto: 0, qt: 0 }, routes: ["VO"], safePregnancy: true, safeDRC: true, safeElderly: true },
];

// ─── Case Type ──────────────────────────────────────────────────────────────
interface InfectionCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  created_by?: string; is_marketplace?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; specialGroup: string[] };
  infectionType: "itu-nao-complicada" | "itu-complicada" | "pielonefrite" | "diarreia-aquosa" | "disenteria" | "c-difficile";
  scenario: string;
  labResults: { nitrito?: boolean; esterase?: boolean; leucocitos?: string; urocultura?: string; coprocultura?: string; leucocitosFecais?: boolean; toxinaCD?: boolean };
  initialBacterialLoad: number; // log10 UFC/mL
  expectedDrug: string;
  expectedHydration: boolean;
  /** Antibiograma/agente provável. Sem este campo (casos por IA) todo antibiótico age como antes (perfil antigo). */
  cobertura?: Cobertura;
  /** Evolução do caso (interruptor "Evolução"): muda o tipo de infecção, a carga e a cobertura. */
  evolucao?: { label: string; texto: string; infectionType: InfectionCase["infectionType"]; initialBacterialLoad: number; cobertura: Cobertura };
  /** Antibiótico que originou o quadro: aparece o interruptor "Suspender"; mantido, a carga bacteriana não desce de 10^3,5 (não há erradicação). */
  antibioticoCausador?: string;
  clinicalTip: string;
  references: string[];
}

/** Cobertura do agente do caso: "adequada" mata (×1), "parcial" mata devagar (×0,4), o resto não mata (×0). `semAlvo`: não há agente bacteriano a tratar. */
interface Cobertura { agentes: string; adequada: string[]; parcial?: string[]; semAlvo?: boolean }
type StatusCobertura = "adequada" | "parcial" | "inadequada" | "semAlvo";
function coberturaDoFarmaco(drug: Antibiotic, cob?: Cobertura): StatusCobertura | null {
  if (!cob) return null;
  if (cob.semAlvo) return "semAlvo";
  if (cob.adequada.includes(drug.name)) return "adequada";
  if (cob.parcial?.includes(drug.name)) return "parcial";
  return "inadequada";
}

const BUILT_IN_CASES: InfectionCase[] = [
  {
    title: "Caso 1: Cistite em Mulher Jovem — Seleção de Antibiótico",
    difficulty: "Médio",
    patient: { name: "Vanessa Queiroz", age: 20, weight: 58, sex: "F", specialGroup: [] },
    infectionType: "itu-nao-complicada",
    scenario: "Mulher de 20 anos, 58 kg, com disúria, polaciúria e dor suprapúbica há 2 dias. Sem febre, sem dor lombar, sem comorbidades, sem uso recente de antibióticos e sem gestação. Vida sexual ativa. Urinálise: nitrito positivo, esterase leucocitária positiva, 10-15 leucócitos/campo e bastonetes Gram-negativos. Urocultura não solicitada. A resistência local da E. coli ao SMX-TMP é de 15%.",
    labResults: { nitrito: true, esterase: true, leucocitos: "10-15/campo", urocultura: "Não solicitada" },
    initialBacterialLoad: 5.5,
    cobertura: { agentes: "E. coli (principal agente da cistite comunitária), sensível aos fármacos urinários habituais; a amoxicilina falha com frequência pela resistência local", adequada: ["Nitrofurantoína", "Fosfomicina", "SMX-TMP", "Ciprofloxacino", "Norfloxacino", "Cefalexina", "Ceftriaxona", "Ertapenem"], parcial: ["Amoxicilina"] },
    expectedDrug: "Nitrofurantoína",
    expectedHydration: false,
    clinicalTip: "Na ITU não-complicada, as opções de 1ª linha são nitrofurantoína (100 mg 6/6 h × 5 d), fosfomicina (3 g em dose única) e SMX-TMP (se a resistência local for < 20%). Fluoroquinolonas ficam reservadas para infecções complicadas (risco de tendinopatia, disbiose, seleção de resistência e prolongamento do QT). A nitrofurantoína atinge concentrações urinárias muito altas, mas não alcança o parênquima renal. O diagnóstico é clínico: urocultura não é necessária na cistite não-complicada.",
    references: ["Gupta K et al. Clin Infect Dis 2011;52:e103-e120 (IDSA/ESCMID)", "Aula 11 – Conhecendo a ITU", "Aula 12 – Tratando a ITU"],
  },
  {
    title: "Caso 2: Pielonefrite com E. coli ESBL — Escalonamento",
    difficulty: "Difícil",
    patient: { name: "Marcos Rodrigues", age: 35, weight: 80, sex: "M", specialGroup: [] },
    infectionType: "pielonefrite",
    scenario: "Homem de 35 anos, 80 kg, com febre de 38,8 °C, calafrios, dor lombar esquerda, náuseas e vômitos há 2 dias; Giordano positivo à esquerda. Leucócitos 15.000/mm³ com desvio. Urinálise: piúria intensa e nitrito positivo. Iniciou ciprofloxacino 500 mg VO 12/12 h empiricamente. Após 48 h a urocultura mostra E. coli produtora de ESBL, resistente a ciprofloxacino, SMX-TMP e ceftriaxona, e sensível a ertapenem, amicacina, nitrofurantoína e fosfomicina. Continua febril.",
    labResults: { nitrito: true, esterase: true, leucocitos: "Intensa piúria", urocultura: "E. coli ESBL (R: ciprofloxacino, SMX-TMP, ceftriaxona; S: ertapenem, amicacina, nitrofurantoína, fosfomicina)" },
    initialBacterialLoad: 7,
    cobertura: { agentes: "E. coli produtora de ESBL: resistente a ciprofloxacino, SMX-TMP e ceftriaxona; sensível a ertapenem, nitrofurantoína e fosfomicina", adequada: ["Ertapenem", "Nitrofurantoína", "Fosfomicina"] },
    expectedDrug: "Ertapenem",
    expectedHydration: false,
    clinicalTip: "ESBL hidrolisa penicilinas e cefalosporinas (inclusive a ceftriaxona), mas poupa os carbapenêmicos: na pielonefrite grave ou bacteremia por ESBL o carbapenêmico (ertapenem em quem não está em estado crítico) é a escolha. O step-down para VO só é possível se existir fármaco oral sensível no antibiograma, após estabilidade clínica. Nitrofurantoína e fosfomicina oral não tratam pielonefrite por não atingirem o parênquima renal.",
    references: ["Harris PNA et al. JAMA 2018;320:984 (MERINO)", "Tamma PD et al. Clin Infect Dis 2022 (IDSA, guia de infecções por bactérias resistentes)", "Gupta K et al. Clin Infect Dis 2011"],
  },
  {
    title: "Caso 3: ITU na Gestação — Antibióticos Seguros",
    difficulty: "Médio",
    patient: { name: "Ana Luísa", age: 28, weight: 68, sex: "F", specialGroup: ["Gestante (24 sem)"] },
    infectionType: "itu-nao-complicada",
    scenario: "Gestante de 28 anos, 68 kg, com 24 semanas de gestação, sem sintomas urinários. A urocultura de rotina do pré-natal mostrou E. coli > 100.000 UFC/mL, sensível a cefalexina, amoxicilina, nitrofurantoína, SMX-TMP e ciprofloxacino. Urinálise: nitrito positivo, esterase negativa, sem piúria. Sem alergias.",
    labResults: { nitrito: true, esterase: false, leucocitos: "Normal", urocultura: "E. coli > 100.000 UFC/mL (S: cefalexina, amoxicilina, nitrofurantoína, SMX-TMP, ciprofloxacino)" },
    initialBacterialLoad: 5,
    cobertura: { agentes: "E. coli > 10⁵ UFC/mL, sensível a todos os fármacos testados", adequada: ["Cefalexina", "Amoxicilina", "Nitrofurantoína", "Fosfomicina", "Ceftriaxona", "SMX-TMP", "Ciprofloxacino", "Norfloxacino", "Ertapenem"] },
    expectedDrug: "Cefalexina",
    expectedHydration: false,
    clinicalTip: "Na gestação a bacteriúria assintomática deve ser tratada (diferente da população geral): sem tratamento, parte importante evolui para pielonefrite, com risco de parto prematuro. Opções seguras: betalactâmicos (cefalexina, amoxicilina) e, com ressalvas, nitrofurantoína (evitar no 1º trimestre se houver alternativa e perto do termo). Contraindicados: fluoroquinolonas (artropatia no modelo animal), SMX-TMP (antifolato no 1º trimestre; kernicterus no 3º) e tetraciclinas (esmalte dentário).",
    references: ["Nicolle LE et al. Clin Infect Dis 2019;68:e83 (IDSA, bacteriúria assintomática)", "Smaill FM, Vazquez JC. Cochrane Database Syst Rev 2019", "Aula 13 – ITU em Grupos Especiais"],
  },
  {
    title: "Caso 4: Diarreia Aquosa vs Disenteria — Algoritmo de Conduta",
    difficulty: "Médio",
    patient: { name: "João Santos", age: 45, weight: 78, sex: "M", specialGroup: [] },
    infectionType: "diarreia-aquosa",
    scenario: "Homem de 45 anos, 78 kg, com diarreia há 3 dias (6-8 evacuações aquosas por dia), sem sangue, sem muco e sem febre. Voltou de viagem há 4 dias. Desidratação leve: mucosas secas e turgor diminuído. Coprocultura pendente. Use o interruptor \"Evolução: dia 3\" para ver como ele retorna dois dias depois.",
    labResults: { coprocultura: "Pendente", leucocitosFecais: false },
    initialBacterialLoad: 4,
    cobertura: { agentes: "Nenhum agente bacteriano invasor identificado (quadro aquoso: vírus ou E. coli toxigênica)", adequada: [], semAlvo: true },
    evolucao: {
      label: "Evolução: dia 3 (2 dias depois)",
      texto: "Retorna com fezes sanguinolentas, febre de 38,5 °C e tenesmo. Coprocultura: Shigella sonnei, sensível a azitromicina e ciprofloxacino, resistente a SMX-TMP.",
      infectionType: "disenteria",
      initialBacterialLoad: 6,
      cobertura: { agentes: "Shigella sonnei (coprocultura): sensível a azitromicina e ciprofloxacino, resistente a SMX-TMP", adequada: ["Azitromicina", "Ciprofloxacino"] },
    },
    expectedDrug: "SRO (Soro de Reidratação)",
    expectedHydration: true,
    clinicalTip: "Diarreia aquosa sem sangue e sem febre: provavelmente viral ou toxigênica, tratamento de suporte (SRO) sem antibiótico. Disenteria (sangue, febre, tenesmo): invasão bacteriana (Shigella, Campylobacter, Salmonella) e o antibiótico passa a ter indicação, escolhido pelo antibiograma e pela resistência local. A reidratação é a base nos dois momentos. Loperamida é evitada na disenteria. Zinco é recomendado em crianças < 5 anos.",
    references: ["Riddle MS et al. Am J Gastroenterol 2016;111:602 (ACG, diarreia infecciosa aguda)", "Shane AL et al. Clin Infect Dis 2017 (IDSA, diarreia infecciosa)", "Aula 14 – Entendendo a Diarreia Infecciosa", "Aula 15 – Disenteria vs Diarreia"],
  },
  {
    title: "Caso 5: Diarreia por C. difficile — Complicações",
    difficulty: "Difícil",
    patient: { name: "Fernando Torres", age: 72, weight: 70, sex: "M", specialGroup: ["Idoso", "Internado"] },
    infectionType: "c-difficile",
    scenario: "Homem de 72 anos, 70 kg, internado há 10 dias por pneumonia, em uso de clindamicina. Há 3 dias tem diarreia aquosa profusa (10-12 evacuações por dia), dor abdominal difusa e febre de 38,2 °C. Leucócitos 22.000/mm³, PCR elevada, creatinina 1,2 mg/dL (basal 1,0). Toxina A/B de C. difficile positiva (ELISA). Desidratação moderada: FC 105 bpm, hipotensão ortostática e Na⁺ 132 mEq/L. A pneumonia melhorou e está no 9º dia de clindamicina, esquema que a equipe pode encerrar.",
    labResults: { toxinaCD: true, leucocitosFecais: true, coprocultura: "C. difficile toxigênico" },
    initialBacterialLoad: 6,
    cobertura: { agentes: "Clostridioides difficile toxigênico (episódio grave: leucócitos > 15.000/mm³)", adequada: ["Vancomicina oral"], parcial: ["Metronidazol"] },
    antibioticoCausador: "Clindamicina",
    expectedDrug: "Vancomicina oral",
    expectedHydration: true,
    clinicalTip: "C. difficile é a principal causa de diarreia nosocomial associada a antibióticos (clindamicina, fluoroquinolonas, cefalosporinas; idade > 65 anos, internação longa e IBP somam risco). Tratamento: suspender (ou reduzir ao mínimo) o antibiótico causador, repor volume e usar vancomicina oral 125 mg 6/6 h × 10 d ou fidaxomicina; metronidazol fica só para episódio leve quando os outros não estão disponíveis. Episódio grave: leucócitos > 15.000/mm³ ou creatinina > 1,5 mg/dL. A vancomicina oral não é absorvida: age localmente no lúmen intestinal. Megacólon tóxico (íleo, distensão > 6 cm) exige avaliação cirúrgica.",
    references: ["Johnson S et al. Clin Infect Dis 2021;73:e1029 (IDSA/SHEA, atualização focada 2021)", "McDonald LC et al. Clin Infect Dis 2018;66:e1 (IDSA/SHEA)", "Aula 16 – Complicações da Diarreia"],
  },
];

// ─── Simulation Engine ──────────────────────────────────────────────────────
function computeSimulation(
  drug: Antibiotic, dose: number, interval: number,
  hydration: boolean, specialGroups: { gestante: boolean; idoso: boolean; drc: boolean; crianca: boolean; cateter: boolean; imunossuprimido: boolean },
  infectionType: string, initialBacterialLoad: number,
  cobertura?: Cobertura, causadorAtivo = false
) {
  const hours = Array.from({ length: 337 }, (_, i) => i * 0.5); // 0-168h (7 days) in 0.5h steps
  // Dose multiplier: how many "standard doses" the user prescribed (1.0 = clinical minimum / standard)
  const doseMultiplier = dose / drug.doseMin;
  const isSRO = drug.name.startsWith("SRO");
  const hydrated = hydration || isSRO; // escolher a SRO como prescrição já hidrata o paciente
  const isVancoOral = drug.bioavailability === 0 && drug.intestinalConcentration > 0;
  const isFosfomicina = drug.name.includes("Fosfomicina");

  // Determine if drug targets urine or intestine
  const isUTI = ["itu-nao-complicada", "itu-complicada", "pielonefrite"].includes(infectionType);

  // Fosfomicina: single dose
  const isSingleDose = isFosfomicina;

  // DRC penalty for urinary concentration (drug doesn't reach urine adequately)
  let effectiveUrinaryFactor = drug.urinaryConcentration;
  if (drug.soBexiga && infectionType === "pielonefrite") effectiveUrinaryFactor *= 0.1; // não alcança o parênquima renal
  if (specialGroups.drc && !drug.safeDRC) {
    effectiveUrinaryFactor *= 0.15;
  }

  const tissueFactor = isUTI ? effectiveUrinaryFactor : drug.intestinalConcentration;

  const status = coberturaDoFarmaco(drug, cobertura);
  const killMult = status === null || status === "adequada" ? 1 : status === "parcial" ? 0.4 : 0;
  const data: { hour: number; bacterialLoad: number; cpPlasma: number; cpSite: number; micLine: number; temperature: number; leucocitos: number; pcr: number }[] = [];

  let currentBacterialLoad = initialBacterialLoad;
  const CARGA_RESIDUAL_CAUSADOR = 3.5; // log10 UFC/mL (acima da faixa de erradicação, < 3)
  const bacterialGrowthRate = 0.18; // log10/h regrowth when Cp < MIC
  const maxBacterialLoad = initialBacterialLoad + 0.5;

  // Cp scale: peak plasma at standard dose ≈ 30 u.a. (chosen so MICs 6-25 are reachable but not trivially)
  const PLASMA_SCALE = 30;

  for (let idx = 0; idx < hours.length; idx++) {
    const h = hours[idx];

    // Plasma concentration (superposition of doses)
    let cpPlasma = 0;
    if (!isSRO && drug.halfLife > 0) {
      const maxDoses = isSingleDose ? 1 : Math.floor(h / interval) + 1;
      for (let d = 0; d < maxDoses; d++) {
        const tSinceDose = h - d * interval;
        if (tSinceDose < 0) continue;
        const absorption = drug.bioavailability * (1 - Math.exp(-tSinceDose / Math.max(drug.tmax, 0.1)));
        const elimination = Math.exp(-0.693 * tSinceDose / drug.halfLife);
        cpPlasma += absorption * elimination;
      }
      cpPlasma = cpPlasma * doseMultiplier * PLASMA_SCALE;
    }

    // Site (tissue) concentration
    let cpSite: number;
    if (isVancoOral) {
      // Vancomycin oral: 0% absorption — concentrate in gut lumen
      const maxDoses = Math.floor(h / interval) + 1;
      let intestinalCp = 0;
      const gutHalfLife = 8;
      for (let d = 0; d < maxDoses; d++) {
        const tSinceDose = h - d * interval;
        if (tSinceDose < 0) continue;
        const absorption = 1 - Math.exp(-tSinceDose / 0.5);
        const elimination = Math.exp(-0.693 * tSinceDose / gutHalfLife);
        intestinalCp += absorption * elimination;
      }
      cpPlasma = 0;
      cpSite = intestinalCp * doseMultiplier * (drug.intestinalConcentration * 4);
    } else if (isSRO) {
      cpPlasma = 0;
      cpSite = 0;
    } else if (isFosfomicina && isUTI) {
      // Fosfomicina: long urinary terminal half-life (~36h) gives sustained urinary concentration after single 3g dose
      const urinaryHalfLife = 36;
      const tSinceDose = h;
      const absorption = drug.bioavailability * (1 - Math.exp(-tSinceDose / drug.tmax));
      const slowElim = Math.exp(-0.693 * tSinceDose / urinaryHalfLife);
      cpSite = absorption * slowElim * doseMultiplier * effectiveUrinaryFactor * 4;
    } else if (drug.siteHalfLife && isUTI) {
      // Infecção urinária: a concentração urinária segue a meia-vida do sítio (siteHalfLife), não a do plasma
      const maxDoses = Math.floor(h / interval) + 1;
      let siteSum = 0;
      for (let d = 0; d < maxDoses; d++) {
        const tSinceDose = h - d * interval;
        if (tSinceDose < 0) continue;
        siteSum += drug.bioavailability * (1 - Math.exp(-tSinceDose / Math.max(drug.tmax, 0.1))) * Math.exp(-0.693 * tSinceDose / drug.siteHalfLife);
      }
      cpSite = siteSum * doseMultiplier * PLASMA_SCALE * tissueFactor / 4;
    } else {
      cpSite = cpPlasma * tissueFactor / 4; // tissueFactor scaled (1 ≈ same as plasma)
    }

    // Bacterial dynamics: kill if cpSite > MIC, else regrow
    if (idx > 0) {
      const dt = 0.5;
      if (status === "semAlvo") {
        // sem agente bacteriano a tratar: a carga não depende do antibiótico
      } else if (isSRO) {
        currentBacterialLoad = Math.min(maxBacterialLoad, currentBacterialLoad + bacterialGrowthRate * dt * 0.2);
      } else if (cpSite > drug.mic && killMult > 0) {
        const ratio = cpSite / drug.mic;
        // Hill-like kill: more aggressive when well above MIC
        const killFactor = Math.min(0.04 * ratio * (0.4 + drug.spectrum), 0.6) * killMult;
        // Com o antibiótico causador mantido não há recolonização da flora: a carga estaciona acima da faixa de erradicação
        currentBacterialLoad = Math.max(causadorAtivo ? CARGA_RESIDUAL_CAUSADOR : 0, currentBacterialLoad - killFactor * dt);
      } else if (currentBacterialLoad > 0.5) {
        currentBacterialLoad = Math.min(maxBacterialLoad, currentBacterialLoad + bacterialGrowthRate * dt);
      }
    }

    // Sem agente bacteriano (diarreia aquosa): quadro leve fixo, sem febre; o antibiótico não muda a gravidade
    const infectionSeverity = status === "semAlvo" ? 0.25 : currentBacterialLoad / Math.max(initialBacterialLoad, 0.1);
    const hydrationBonus = hydrated ? 0.15 : 0;
    const temperature = 36.5 + infectionSeverity * 2.5 - hydrationBonus;
    const leucocitos = 5000 + infectionSeverity * 15000;
    const pcr = 5 + infectionSeverity * 150;

    data.push({
      hour: Math.round(h * 10) / 10,
      bacterialLoad: Math.round(currentBacterialLoad * 100) / 100,
      cpPlasma: Math.round(cpPlasma * 10) / 10,
      cpSite: Math.round(cpSite * 10) / 10,
      micLine: drug.mic,
      temperature: Math.round(temperature * 10) / 10,
      leucocitos: Math.round(leucocitos),
      pcr: Math.round(pcr * 10) / 10,
    });
  }

  // Side effects: use clinical doseRatio (1.0 at standard dose), capped at 1.5 to allow some dose-dependence
  const clinicalRatio = Math.min(1.5, dose / drug.doseMin);
  const se = drug.sideEffects;
  let giRisk = se.gi * clinicalRatio * 100;
  let tendiniteRisk = se.tendinite * clinicalRatio * 100;
  if (specialGroups.idoso) tendiniteRisk *= 2.0;
  let nefroRisk = se.nefro * clinicalRatio * 100;
  if (specialGroups.drc) nefroRisk *= 2.5;
  let disbioseRisk = se.disbiose * clinicalRatio * 100;
  if (specialGroups.imunossuprimido) disbioseRisk *= 1.8;
  const fotoRisk = se.foto * clinicalRatio * 100;
  const qtRisk = se.qt * clinicalRatio * 100;

  const sideEffectData: { name: string; risco: number }[] = [
    { name: "GI", risco: Math.round(Math.min(giRisk, 100)) },
    { name: "Tendinite", risco: Math.round(Math.min(tendiniteRisk, 100)) },
    { name: "Nefro", risco: Math.round(Math.min(nefroRisk, 100)) },
    { name: "Disbiose", risco: Math.round(Math.min(disbioseRisk, 100)) },
    { name: "Fotosens.", risco: Math.round(Math.min(fotoRisk, 100)) },
    { name: "QT", risco: Math.round(Math.min(qtRisk, 100)) },
  ];

  if (specialGroups.gestante && !drug.safePregnancy) {
    sideEffectData.push({ name: "Teratogen.", risco: Math.round(Math.min(85 + clinicalRatio * 10, 100)) });
  }

  const warnings: string[] = [];
  if (specialGroups.gestante && !drug.safePregnancy) warnings.push(`⚠️ ${drug.name} é CONTRAINDICADO na gestação!`);
  if (specialGroups.drc && !drug.safeDRC) warnings.push(`⚠️ ${drug.name} requer ajuste/evitar na DRC!`);
  if (specialGroups.idoso && !drug.safeElderly) warnings.push(`⚠️ ${drug.name} tem riscos aumentados em idosos!`);
  if (drug.class === "Fluoroquinolona" && infectionType === "itu-nao-complicada") warnings.push("⚠️ Fluoroquinolonas NÃO são 1ª linha na ITU não-complicada!");

  const lastData = data[data.length - 1];
  const vitals = {
    temp: lastData?.temperature ?? 37,
    fc: Math.round(76 + ((lastData?.temperature ?? 36.5) - 36.5) * 15 + (hydrated ? 0 : 10)),
    leucocitos: lastData?.leucocitos ?? 8000,
    pcr: lastData?.pcr ?? 5,
  };

  return { data, sideEffectData, vitals, warnings, finalBacterialLoad: lastData?.bacterialLoad ?? initialBacterialLoad, cobertura: status };
}

export default function SimuladorInfeccoesAntibioticos() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<InfectionCase | null>(null);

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
  const [dose, setDose] = useState(100);
  const [interval, setInterval_] = useState(8);
  const [hydration, setHydration] = useState(false);
  const [specialGroups, setSpecialGroups] = useState({ gestante: false, idoso: false, drc: false, crianca: false, cateter: false, imunossuprimido: false });
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);
  const [evoluiu, setEvoluiu] = useState(false);
  const [causadorSuspenso, setCausadorSuspenso] = useState(false);

  const drug = DRUGS[selectedDrugIdx];

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({
        id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI,
        patient: cd.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", specialGroup: [] },
        infectionType: cd.infectionType ?? "itu-nao-complicada",
        scenario: cd.scenario ?? "",
        labResults: cd.labResults ?? {},
        initialBacterialLoad: cd.initialBacterialLoad ?? 5,
        expectedDrug: cd.expectedDrug ?? "",
        expectedHydration: cd.expectedHydration ?? false,
        cobertura: cd.cobertura, evolucao: cd.evolucao, antibioticoCausador: cd.antibioticoCausador,
        clinicalTip: cd.clinicalTip ?? "",
        references: cd.references ?? [],
      });
    }
  }, [virtualRoomCase]);

  useEffect(() => {
    if (activeCase) {
      setSelectedDrugIdx(0);
      setDose(DRUGS[0].doseMin);
      setInterval_(DRUGS[0].intervalMin);
      setHydration(false);
      setEvoluiu(false);
      setCausadorSuspenso(false);
      const groups = activeCase.patient.specialGroup.map(g => g.toLowerCase());
      setSpecialGroups({
        gestante: groups.some(g => g.includes("gestante") || g.includes("gravidez")),
        idoso: groups.some(g => g.includes("idoso")) || activeCase.patient.age >= 65,
        drc: groups.some(g => g.includes("renal") || g.includes("drc")),
        crianca: groups.some(g => g.includes("criança") || g.includes("pediatr")) || activeCase.patient.age < 12,
        cateter: groups.some(g => g.includes("cateter")),
        imunossuprimido: groups.some(g => g.includes("imuno")),
      });
      setRunning(false);
      setAnimStep(0);
    }
  }, [activeCase]);

  useEffect(() => {
    if (selectedDrugIdx >= 0) {
      setDose(Math.max(drug.doseMin, Math.min(dose, drug.doseMax)));
      setInterval_(Math.max(drug.intervalMin, Math.min(interval, drug.intervalMax)));
    }
  }, [selectedDrugIdx]);

  // Fase ativa do caso: com o interruptor "Evolução" ligado valem o tipo de infecção, a carga e a cobertura da evolução.
  const fase = activeCase?.evolucao && evoluiu ? activeCase.evolucao : activeCase;
  const faseType = fase?.infectionType ?? "itu-nao-complicada";
  const faseLoad = fase?.initialBacterialLoad ?? 5;
  const faseCob = fase?.cobertura;
  const causadorAtivo = !!activeCase?.antibioticoCausador && !causadorSuspenso;
  const simulation = useMemo(() =>
    computeSimulation(drug, dose, interval, hydration, specialGroups, faseType, faseLoad, faseCob, causadorAtivo),
    [drug, dose, interval, hydration, specialGroups, faseType, faseLoad, faseCob, causadorAtivo]
  );

  // Subsample data for display (every 4th point = ~2h intervals)
  const displayData = useMemo(() => {
    const src = running ? simulation.data.slice(0, animStep + 1) : simulation.data;
    return src.filter((_, i) => i % 4 === 0 || i === src.length - 1);
  }, [running, animStep, simulation.data]);

  useEffect(() => {
    if (!running) return;
    if (animStep >= simulation.data.length - 1) { setRunning(false); return; }
    const t = setTimeout(() => setAnimStep(s => s + 2), 25);
    return () => clearTimeout(t);
  }, [running, animStep, simulation.data.length]);

  const handleStart = () => { setAnimStep(0); setRunning(true); };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return 0;
    const drugOk = drug.name === activeCase.expectedDrug || (evoluiu && simulation.cobertura === "adequada");
    const hydOk = activeCase.expectedHydration === hydration;
    const loadReduced = simulation.cobertura === "semAlvo" || simulation.finalBacterialLoad < faseLoad * 0.5;
    const noContraindication = simulation.warnings.length === 0;
    const s = (drugOk ? 35 : 0) + (hydOk ? 20 : 0) + (loadReduced ? 25 : 0) + (noContraindication ? 20 : 0);
    setLastScore(s);
    const decisions: SimDecision[] = [
      { label: "Antibiótico selecionado", userChoice: drug.name, idealChoice: activeCase.expectedDrug, correct: drugOk, category: "Seleção" },
      { label: "Dose", userChoice: `${dose} ${drug.doseUnit}`, idealChoice: `${drug.doseMin}-${drug.doseMax} ${drug.doseUnit}`, correct: true, category: "Posologia" },
      { label: "Hidratação", userChoice: `${hydration} mL/dia`, idealChoice: `${activeCase.expectedHydration} mL/dia`, correct: hydOk, category: "Suporte clínico" },
      { label: "Redução da carga bacteriana", userChoice: `${simulation.finalBacterialLoad.toFixed(0)} UFC`, idealChoice: `< ${(faseLoad * 0.5).toFixed(0)} UFC`, correct: loadReduced, category: "Desfecho clínico" },
      { label: "Contraindicações", userChoice: simulation.warnings.length === 0 ? "Nenhuma" : simulation.warnings.join("; "), idealChoice: "Nenhuma", correct: noContraindication, category: "Segurança" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions("infeccoes-antibioticos", decisions) });
    return s;
  }, [activeCase, drug, dose, interval, hydration, evoluiu, faseLoad, simulation.cobertura, simulation.finalBacterialLoad, simulation.warnings, submitted, submitResults]);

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

  const loadAICase = (c: any) => setActiveCase({
    id: c.id, title: c.title, difficulty: c.difficulty, isAI: true,
    patient: c.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", specialGroup: [] },
    infectionType: c.infectionType ?? "itu-nao-complicada", scenario: c.scenario ?? "",
    labResults: c.labResults ?? {},
    initialBacterialLoad: c.initialBacterialLoad ?? 5, expectedDrug: c.expectedDrug ?? "",
    expectedHydration: c.expectedHydration ?? false, cobertura: c.cobertura, evolucao: c.evolucao, antibioticoCausador: c.antibioticoCausador, clinicalTip: c.clinicalTip ?? "",
    references: c.references ?? [],
  });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug={SLUG}
        title="Infecções e Antibioticoterapia"
        description="Selecione antibióticos considerando tipo de infecção, espectro, resistência, grupos especiais e efeitos adversos."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="infeccoes-antibioticos" toolName="Infecções e Antibioticoterapia" /><AdminPromptViewer toolSlug="sim-infeccoes-antibioticos" toolName="Infecções e Antibioticoterapia" toolType="simulator" prompt={getNativePrompt("sim-infeccoes-antibioticos") || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA</Button>}
      >
        {BUILT_IN_CASES.map((c, i) => <NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />)}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />)}
      </SimulatorCasePicker>
    );
  }

  const typeLabels: Record<string, string> = {
    "itu-nao-complicada": "ITU Não-Complicada",
    "itu-complicada": "ITU Complicada",
    "pielonefrite": "Pielonefrite",
    "diarreia-aquosa": "Diarreia Aquosa",
    "disenteria": "Disenteria",
    "c-difficile": "C. difficile",
  };
  const tooltipProps = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }, labelStyle: { color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" } };
  const activeCaseIndex = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
  const vitalTiles = [
    { name: "Temperatura", icon: <Thermometer />, value: simulation.vitals.temp, unit: "°C", alert: simulation.vitals.temp > 37.8 },
    { name: "FC", icon: <Heart />, value: simulation.vitals.fc, unit: "bpm", alert: false },
    { name: "Leucócitos", icon: <Activity />, value: `${(simulation.vitals.leucocitos / 1000).toFixed(1)}k`, unit: "/mm³", alert: simulation.vitals.leucocitos > 12000 },
    { name: "PCR", icon: <ShieldAlert />, value: simulation.vitals.pcr, unit: "mg/L", alert: simulation.vitals.pcr > 50 },
  ];
  const lab = activeCase.labResults;
  const posNeg = (v: boolean, fem = false) => v ? (fem ? "Positiva" : "Positivo") : (fem ? "Negativa" : "Negativo");
  const labRows: { label: string; value: string }[] = [
    lab.nitrito !== undefined && { label: "Nitrito", value: posNeg(lab.nitrito) },
    lab.esterase !== undefined && { label: "Esterase leucocitária", value: posNeg(lab.esterase, true) },
    lab.leucocitos && { label: "Leucócitos", value: String(lab.leucocitos) },
    lab.urocultura && { label: "Urocultura", value: String(lab.urocultura) },
    lab.coprocultura && { label: "Coprocultura", value: String(lab.coprocultura) },
    lab.leucocitosFecais !== undefined && { label: "Leucócitos fecais", value: posNeg(lab.leucocitosFecais) },
    lab.toxinaCD !== undefined && { label: "Toxina C. difficile", value: posNeg(lab.toxinaCD, true) },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <SimulatorWorkspace
      slug={SLUG}
      simulatorName="Infecções e Antibioticoterapia"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<><Badge variant="secondary">{typeLabels[faseType] ?? faseType}</Badge><ShareToolButton toolSlug="infeccoes-antibioticos" toolName="Infecções e Antibioticoterapia" caseId={activeCase.title} /></>}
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
          extra={<>
            {activeCase.patient.specialGroup.length > 0 && <p className="text-xs"><span className="text-muted-foreground">Grupo especial:</span> {activeCase.patient.specialGroup.join(", ")}</p>}
            <p className="text-xs"><span className="text-muted-foreground">Carga bacteriana inicial:</span> <span className="font-mono font-semibold text-status-crit">10^{faseLoad} UFC/mL</span></p>
          </>}
        />
        {labRows.length > 0 && (
          <ShellPanel title="Resultados laboratoriais" icon={<Bug />}>
            <dl className="space-y-1.5">
              {labRows.map(r => (
                <div key={r.label} className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-1.5 text-xs last:border-0 last:pb-0">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="text-right font-medium">{r.value}</dd>
                </div>
              ))}
            </dl>
          </ShellPanel>
        )}
      </>}
      stage={<>
        {simulation.warnings.length > 0 && (
          <div className="space-y-1 rounded-xl border border-status-crit/40 bg-status-crit/5 px-4 py-3">
            {simulation.warnings.map((w, i) => <p key={i} className="text-sm font-medium text-status-crit">{w}</p>)}
          </div>
        )}

        {faseCob && (
          <ShellPanel title="Cobertura do agente (antibiograma)" icon={<Bug />}>
            <p className="text-xs text-muted-foreground">Agente: {faseCob.agentes}</p>
            <p className="mt-1 text-sm font-medium">
              {drug.name}:{" "}
              <span className={simulation.cobertura === "adequada" ? "text-status-ok" : simulation.cobertura === "parcial" ? "text-status-warn" : "text-status-crit"}>
                {simulation.cobertura === "adequada" ? "cobertura adequada" : simulation.cobertura === "parcial" ? "cobertura parcial (mata devagar)" : simulation.cobertura === "semAlvo" ? "sem agente bacteriano a tratar" : "sem atividade contra o agente (resistente ou fora do espectro)"}
              </span>
            </p>
          </ShellPanel>
        )}

        <ShellPanel title="Painel clínico e monitoramento" icon={<Activity />} aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{vitalTiles.map(v => <VitalTile key={v.name} {...v} />)}</div>
        </ShellPanel>

        <ShellPanel title="Carga bacteriana (log₁₀ UFC/mL) em 7 dias">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={displayData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis domain={[0, 8]} label={{ value: "log₁₀ UFC/mL", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Legend />
              <ReferenceLine y={5} stroke="hsl(var(--status-crit))" strokeDasharray="5 5" label={{ value: "Limiar ITU (10⁵)", fill: "hsl(var(--status-crit))", fontSize: 10 }} />
              <ReferenceArea y1={0} y2={3} fill="hsl(var(--status-ok))" fillOpacity={0.06} label={{ value: "Erradicação", fill: "hsl(var(--status-ok))", fontSize: 10 }} />
              <Line type="monotone" dataKey="bacterialLoad" name="Carga Bacteriana" stroke="hsl(var(--status-crit))" dot={false} strokeWidth={2.5} />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <ShellPanel title={`Concentração no sítio · ${drug.name}`}>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={displayData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis label={{ value: "Cp (u.a.)", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Legend />
              <ReferenceLine y={drug.mic} stroke="hsl(var(--status-warn))" strokeDasharray="5 5" label={{ value: `MIC (${drug.mic})`, fill: "hsl(var(--status-warn))", fontSize: 10 }} />
              <Line type="monotone" dataKey="cpPlasma" name="Plasma" stroke="hsl(var(--muted-foreground))" dot={false} strokeWidth={1.5} strokeDasharray="5 5" />
              <Line type="monotone" dataKey="cpSite" name="Sítio-alvo" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <ShellPanel title="Risco de efeitos adversos (%)">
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
              <label className="text-xs text-muted-foreground">Antibiótico</label>
              <Select value={String(selectedDrugIdx)} onValueChange={v => setSelectedDrugIdx(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DRUGS.map((d, i) => <SelectItem key={i} value={String(i)}>{d.name} ({d.class})</SelectItem>)}</SelectContent>
              </Select>
              {drug.class !== "Reidratação" ? (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 text-[11px]">
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Espectro</dt><dd className="font-mono">{Math.round(drug.spectrum * 100)}%</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">t½</dt><dd className="font-mono">{drug.halfLife} h</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Pen. urinária</dt><dd className="font-mono">{drug.urinaryConcentration}×</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Pen. intestinal</dt><dd className="font-mono">{drug.intestinalConcentration}×</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">MIC alvo</dt><dd className="font-mono">{drug.mic} u.a.</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Via</dt><dd className="font-mono">{drug.routes.join(", ")}</dd></div>
                </dl>
              ) : (
                <p className="text-[11px] text-muted-foreground">Solução de reidratação oral — base do tratamento da diarreia</p>
              )}
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{dose} {drug.doseUnit}</span></div>
              <Slider value={[dose]} onValueChange={([v]) => setDose(v)} min={drug.doseMin} max={drug.doseMax} step={(drug.doseMax - drug.doseMin) <= 100 ? 10 : drug.doseMax <= 500 ? 25 : drug.doseMax <= 1000 ? 50 : 100} />
              <div className="flex justify-between text-[10px] text-muted-foreground"><span>{drug.doseMin}</span><span>{drug.doseMax} {drug.doseUnit}</span></div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Intervalo</span><span className="font-mono font-semibold text-primary">{interval} h</span></div>
              <Slider value={[interval]} onValueChange={([v]) => setInterval_(v)} min={drug.intervalMin} max={Math.max(drug.intervalMax, 24)} step={1} />
            </div>
            {activeCase.evolucao && (
              <div className="space-y-1.5">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">{activeCase.evolucao.label}<Switch checked={evoluiu} onCheckedChange={setEvoluiu} /></label>
                {evoluiu && <p className="rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground">{activeCase.evolucao.texto}</p>}
              </div>
            )}
            {activeCase.antibioticoCausador && (
              <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">Suspender {activeCase.antibioticoCausador}<Switch checked={causadorSuspenso} onCheckedChange={setCausadorSuspenso} /></label>
            )}
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">Hidratação (SRO/EV)<Switch checked={hydration} onCheckedChange={setHydration} /></label>
            <div className="space-y-2.5 border-t border-border pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Grupo especial do paciente</p>
              {([
                { key: "gestante" as const, label: "Gestante" },
                { key: "idoso" as const, label: "Idoso (>65a)" },
                { key: "drc" as const, label: "DRC" },
                { key: "crianca" as const, label: "Criança" },
                { key: "cateter" as const, label: "Cateter vesical" },
                { key: "imunossuprimido" as const, label: "Imunossuprimido" },
              ]).map(g => (
                <label key={g.key} className="flex cursor-pointer items-center justify-between gap-3 text-sm">
                  {g.label}
                  <Switch checked={specialGroups[g.key]} onCheckedChange={v => setSpecialGroups(prev => ({ ...prev, [g.key]: v }))} />
                </label>
              ))}
            </div>
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}><Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 7 dias"}</Button>
          </div>
        </ShellPanel>
      }
      challenge={
        <SimulatorChallengeMode
          challengeSet={getInfeccoesAntibioticosChallenges(activeCaseIndex >= 0 ? activeCaseIndex : undefined)} customChallengeSet={aiChallengeSet}
          patient={{
            name: activeCase.patient.name,
            age: activeCase.patient.age,
            sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
            scenario: activeCase.scenario,
            // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
            buildFacts: () => {
              const facts = [
                `Conduta montada pelo grupo no simulador: ${drug.name} ${dose} ${drug.doseUnit} a cada ${interval} h${hydration ? ", com hidratação" : ", sem hidratação"}.`,
              ];
              if (evoluiu && activeCase.evolucao) facts.push(`O caso evoluiu: ${activeCase.evolucao.texto}`);
              if (causadorSuspenso) facts.push(`O antibiótico que originou o quadro (${activeCase.antibioticoCausador}) foi suspenso.`);
              const sp = [specialGroups.gestante && "gestante", specialGroups.idoso && "idoso", specialGroups.drc && "doença renal crônica", specialGroups.crianca && "criança", specialGroups.cateter && "uso de cateter", specialGroups.imunossuprimido && "imunossuprimido"].filter(Boolean);
              if (sp.length) facts.push(`Grupos especiais considerados na simulação: ${sp.join(", ")}.`);
              const cobTxt: Record<string, string> = { adequada: "adequada (o antibiótico cobre o agente do caso)", parcial: "parcial (cobre só em parte o agente do caso)", inadequada: "inadequada (o antibiótico não cobre o agente do caso)", semAlvo: "não se aplica (não há bactéria invasora a tratar)" };
              if (simulation.cobertura) facts.push(`Cobertura do antibiótico para o agente do caso: ${cobTxt[simulation.cobertura]}.`);
              facts.push(`Carga bacteriana no início: ${faseLoad} log₁₀ UFC/mL; em 7 dias com essa conduta: ${Math.round(simulation.finalBacterialLoad * 10) / 10} log₁₀ UFC/mL.`);
              facts.push(`Projeção em 7 dias: temperatura ${Math.round(simulation.vitals.temp * 10) / 10} °C, leucócitos ${Math.round(simulation.vitals.leucocitos)}/mm³, PCR ${Math.round(simulation.vitals.pcr * 10) / 10} mg/L, FC ${simulation.vitals.fc} bpm.`);
              const risks = simulation.sideEffectData.filter(e => e.risco > 0).map(e => `${e.name} ${e.risco}%`);
              if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
              simulation.warnings.forEach(w => facts.push(w.replace("⚠️ ", "")));
              return facts;
            },
          }}
          simulatorState={{ drug: drug.name, drugClass: drug.class, dose, interval, hydration, infectionType: faseType, evoluiu, causadorSuspenso, cobertura: simulation.cobertura, finalBacterialLoad: simulation.finalBacterialLoad, vitals: simulation.vitals, warnings: simulation.warnings, safePregnancy: drug.safePregnancy, safeDRC: drug.safeDRC, safeElderly: drug.safeElderly, urinaryConcentration: drug.urinaryConcentration, intestinalConcentration: drug.intestinalConcentration, spectrum: drug.spectrum, halfLife: drug.halfLife, bioavailability: drug.bioavailability, sideEffectData: simulation.sideEffectData, specialGroups }}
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
