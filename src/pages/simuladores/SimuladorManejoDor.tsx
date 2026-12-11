import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sparkles, Loader2, Eye, Play, Heart, Activity, Droplets, Wind, Lightbulb } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useSimulatorCases } from "@/hooks/useSimulatorCases";
import { useAICaseChallenges } from "@/hooks/useAICaseChallenges";
import { useVirtualRoomCase } from "@/hooks/useVirtualRoomCase";
import { NativeCaseCard } from "@/components/NativeCaseCard";
import { AICaseCard } from "@/components/AICaseCard";
import { ExamBanner } from "@/components/ExamBanner";
import { ExamFeedbackOverlay } from "@/components/ExamFeedbackOverlay";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, ReferenceArea, Cell } from "recharts";
import SimulatorChallengeMode from "@/components/simulators/SimulatorChallengeMode";
import { SimulatorCasePicker, SimulatorWorkspace, ShellPanel, PatientCard, VitalTile } from "@/components/simulators/shell/SimulatorShell";
import AdminPromptViewer from "@/components/AdminPromptViewer";
import { ShareToolButton } from "@/components/ShareToolButton";
import { useIsEmbed, useEmbedCaseId } from "@/contexts/EmbedContext";
import { getNativePrompt } from "@/data/nativeSystemPrompts";
import { getManejoDorChallenges } from "@/data/simulatorChallenges";

const SLUG = "manejo-dor";

// ─── Drug Database ──────────────────────────────────────────────────────────
// Modelo (revisado): a dose do controle é POR ADMINISTRAÇÃO e o risco é calculado pela
// EXPOSIÇÃO DIÁRIA = (dose / doseRef) × (intervaloMín / intervalo). `doseRef` é a dose que
// vale "1" na escala do fármaco: para não-opioides é o máximo seguro por tomada (1 g de
// paracetamol a cada 6 h = 4 g/dia = exposição 1); para opioides é a dose equivalente a
// 180 mg/dia de morfina oral (Morfina 30 mg 4/4 h ≡ Fentanil TD 75 mcg/h ≡ Metadona 7,5 mg 8/8 h
// ≡ Tramadol 225 mg 6/6 h ≡ Codeína 200 mg 4/4 h), de modo que a equianalgesia entre eles é coerente.
interface Drug {
  name: string; class: string; category: string;
  doseMin: number; doseMax: number; doseRef: number; doseStep: number; doseUnit: string;
  intervalMin: number; intervalMax: number;
  maxDaily?: number; // máximo seguro em mg/dia (só para quem tem limite diário)
  bioavailability: number; tmax: number; halfLife: number;
  analgesicPotency: number; // 0-1 relative
  ceilingEffect: boolean;
  renalMetabolite?: boolean; // metabólitos ativos acumulam na insuficiência renal
  serotonergic?: boolean;
  sideEffects: { constipation: number; nausea: number; respiratoryDep: number; nephrotox: number; hepatotox: number; sedation: number; neurotox?: number; cardiovascular?: number };
  routes: string[];
}

const DRUGS: Drug[] = [
  { name: "Paracetamol", class: "Não-opioide", category: "Degrau 1", doseMin: 500, doseMax: 1000, doseRef: 1000, doseStep: 250, doseUnit: "mg", intervalMin: 6, intervalMax: 8, maxDaily: 4000, bioavailability: 0.85, tmax: 1, halfLife: 2.5, analgesicPotency: 0.3, ceilingEffect: true, sideEffects: { constipation: 0, nausea: 0.05, respiratoryDep: 0, nephrotox: 0.02, hepatotox: 0.3, sedation: 0 }, routes: ["VO", "EV"] },
  { name: "Ibuprofeno", class: "AINE", category: "Degrau 1", doseMin: 200, doseMax: 800, doseRef: 800, doseStep: 200, doseUnit: "mg", intervalMin: 6, intervalMax: 8, maxDaily: 3200, bioavailability: 0.9, tmax: 1.5, halfLife: 2, analgesicPotency: 0.4, ceilingEffect: true, sideEffects: { constipation: 0, nausea: 0.2, respiratoryDep: 0, nephrotox: 0.45, hepatotox: 0.05, sedation: 0, cardiovascular: 0.35 }, routes: ["VO"] },
  { name: "Dipirona", class: "Não-opioide", category: "Degrau 1", doseMin: 500, doseMax: 1000, doseRef: 1000, doseStep: 500, doseUnit: "mg", intervalMin: 6, intervalMax: 8, maxDaily: 4000, bioavailability: 0.9, tmax: 1, halfLife: 3, analgesicPotency: 0.4, ceilingEffect: true, sideEffects: { constipation: 0, nausea: 0.05, respiratoryDep: 0, nephrotox: 0.05, hepatotox: 0.05, sedation: 0.05 }, routes: ["VO", "EV"] },
  { name: "Codeína", class: "Opioide fraco", category: "Degrau 2", doseMin: 15, doseMax: 60, doseRef: 200, doseStep: 15, doseUnit: "mg", intervalMin: 4, intervalMax: 6, maxDaily: 360, bioavailability: 0.5, tmax: 1.5, halfLife: 3, analgesicPotency: 0.4, ceilingEffect: true, renalMetabolite: true, sideEffects: { constipation: 0.4, nausea: 0.3, respiratoryDep: 0.1, nephrotox: 0, hepatotox: 0, sedation: 0.2 }, routes: ["VO"] },
  { name: "Tramadol", class: "Opioide fraco", category: "Degrau 2", doseMin: 50, doseMax: 100, doseRef: 225, doseStep: 25, doseUnit: "mg", intervalMin: 6, intervalMax: 12, maxDaily: 400, bioavailability: 0.7, tmax: 2, halfLife: 6, analgesicPotency: 0.5, ceilingEffect: true, renalMetabolite: true, serotonergic: true, sideEffects: { constipation: 0.2, nausea: 0.35, respiratoryDep: 0.05, nephrotox: 0, hepatotox: 0, sedation: 0.15, neurotox: 0.3 }, routes: ["VO", "EV"] },
  { name: "Morfina", class: "Opioide forte", category: "Degrau 3", doseMin: 5, doseMax: 100, doseRef: 30, doseStep: 5, doseUnit: "mg", intervalMin: 4, intervalMax: 6, bioavailability: 0.3, tmax: 1, halfLife: 3, analgesicPotency: 0.8, ceilingEffect: false, renalMetabolite: true, sideEffects: { constipation: 0.7, nausea: 0.4, respiratoryDep: 0.35, nephrotox: 0.05, hepatotox: 0, sedation: 0.3, neurotox: 0.5 }, routes: ["VO", "EV", "SC"] },
  { name: "Fentanil TD", class: "Opioide forte", category: "Degrau 3", doseMin: 12.5, doseMax: 200, doseRef: 75, doseStep: 12.5, doseUnit: "mcg/h", intervalMin: 72, intervalMax: 72, bioavailability: 0.92, tmax: 24, halfLife: 20, analgesicPotency: 0.95, ceilingEffect: false, sideEffects: { constipation: 0.35, nausea: 0.25, respiratoryDep: 0.4, nephrotox: 0, hepatotox: 0, sedation: 0.25 }, routes: ["TD"] },
  { name: "Metadona", class: "Opioide forte", category: "Degrau 3", doseMin: 2.5, doseMax: 40, doseRef: 7.5, doseStep: 2.5, doseUnit: "mg", intervalMin: 8, intervalMax: 12, bioavailability: 0.8, tmax: 3, halfLife: 25, analgesicPotency: 0.85, ceilingEffect: false, sideEffects: { constipation: 0.35, nausea: 0.3, respiratoryDep: 0.4, nephrotox: 0, hepatotox: 0.1, sedation: 0.3, neurotox: 0.1 }, routes: ["VO"] },
];

const ADJUVANTS = [
  { name: "Nenhum", potencyBonus: 0, neuropathicBonus: 0, fibroBonus: 0, sideEffects: {} },
  { name: "Gabapentina 300mg", potencyBonus: 0.05, neuropathicBonus: 0.3, fibroBonus: 0.1, sideEffects: { sedation: 0.3 } },
  { name: "Pregabalina 75mg", potencyBonus: 0.08, neuropathicBonus: 0.35, fibroBonus: 0.25, sideEffects: { sedation: 0.25 } },
  { name: "Duloxetina 60mg", potencyBonus: 0.1, neuropathicBonus: 0.3, fibroBonus: 0.35, sideEffects: { nausea: 0.2 }, serotonergic: true },
  { name: "Amitriptilina 25mg", potencyBonus: 0.08, neuropathicBonus: 0.25, fibroBonus: 0.2, sideEffects: { sedation: 0.4, constipation: 0.15 }, serotonergic: true },
];

// Não-opioide mantido em associação (a escada da OMS mantém o degrau 1 ao subir de degrau).
// Regime fixo: o efeito e o risco são os do próprio fármaco naquele regime.
const NON_OPIOIDS = [
  { name: "Nenhum", drug: "", dose: 0, interval: 0 },
  { name: "Dipirona 1 g 6/6 h", drug: "Dipirona", dose: 1000, interval: 6 },
  { name: "Paracetamol 1 g 6/6 h", drug: "Paracetamol", dose: 1000, interval: 6 },
  { name: "Ibuprofeno 400 mg 8/8 h", drug: "Ibuprofeno", dose: 400, interval: 8 },
];

// ─── Case Type ──────────────────────────────────────────────────────────────
interface PainCase {
  id?: string; title: string; difficulty: string; isAI?: boolean;
  created_by?: string; is_marketplace?: boolean;
  patient: { name: string; age: number; weight: number; sex: string; comorbidities: string[] };
  painType: "aguda" | "neuropatica" | "fibromialgia" | "oncologica";
  scenario: string;
  initialEVA: number; // EVA descrita no caso, COM o tratamento atual
  /** Opcional: EVA sem analgesia, usada pelo motor como ponto de partida (o tratamento atual do caso reproduz `initialEVA`). */
  painBaseline?: number;
  expectedDrug: string;
  expectedAdjuvant?: string;
  expectedNonOpioid?: string;
  /** Opcional: paciente tolerante a um opioide (Caso 5). level = fração do efeito já perdida; cross = fração dessa tolerância que vale para os outros opioides. */
  tolerance?: { drug: string; level: number; cross: number };
  clinicalTip: string;
  references: string[];
}

const BUILT_IN_CASES: PainCase[] = [
  {
    title: "Caso 1: Dor Aguda Pós-Operatória",
    difficulty: "Fácil",
    patient: { name: "Marcos Silva", age: 45, weight: 82, sex: "M", comorbidities: [] },
    painType: "aguda",
    scenario: "Paciente 45 anos, pós-colecistectomia videolaparoscópica há 6h. EVA 7/10 em repouso, piora à mobilização. Sem comorbidades, função renal e hepática normais. Prescrição atual: dipirona 1 g EV 6/6h isolada, sem melhora. O aluno deve escalonar a analgesia seguindo a escada da OMS, mantendo o não-opioide e associando um opioide fraco (Degrau 2).",
    initialEVA: 7,
    painBaseline: 9,
    expectedDrug: "Tramadol",
    expectedAdjuvant: "Nenhum",
    expectedNonOpioid: "Dipirona 1 g 6/6 h",
    clinicalTip: "Na dor aguda pós-operatória, a analgesia multimodal (não-opioide + opioide fraco) é superior à monoterapia. A dipirona isolada tem efeito-teto: subir a dose não ajuda, associar outro mecanismo ajuda. O tramadol 50-100 mg 6/6h (máximo 400 mg/dia) é opção adequada no Degrau 2. Evitar AINEs se risco renal ou sangramento.",
    references: ["OMS – Escada Analgésica", "Kehlet H, Dahl JB. Lancet 2003"],
  },
  {
    title: "Caso 2: Dor Neuropática – Lombalgia com Radiculopatia",
    difficulty: "Médio",
    patient: { name: "João Pedro", age: 62, weight: 95, sex: "M", comorbidities: ["HAS", "Obesidade", "Depressão"] },
    painType: "neuropatica",
    scenario: "Paciente 62 anos, HAS, obeso, com depressão em tratamento. Lombalgia crônica com irradiação para MID, parestesia em dermátomo L5. EVA 6/10, tipo queimação. Em uso de paracetamol 1 g 6/6h (4 g/dia) há 3 meses sem melhora. O paracetamol já está no máximo diário e há risco hepatotóxico com uso crônico. O aluno deve reconhecer a dor neuropática e iniciar adjuvante (gabapentinoides ou antidepressivos duais).",
    initialEVA: 6,
    painBaseline: 6.5,
    expectedDrug: "Paracetamol",
    expectedAdjuvant: "Duloxetina 60mg",
    clinicalTip: "A dor neuropática responde mal a analgésicos comuns e AINEs. A duloxetina é primeira linha (NNT ~6) e trata também a depressão comórbida. Gabapentina/pregabalina são alternativas. O paracetamol em 4 g/dia não deve ser mantido cronicamente por risco hepático: reduza para o menor que baste.",
    references: ["Finnerup NB et al. Lancet Neurol 2015", "NICE CG173 – Neuropathic Pain"],
  },
  {
    title: "Caso 3: Fibromialgia com Insônia e Fadiga",
    difficulty: "Médio",
    patient: { name: "Ana Beatriz", age: 38, weight: 64, sex: "F", comorbidities: ["Insônia", "Síndrome do intestino irritável"] },
    painType: "fibromialgia",
    scenario: "Mulher 38 anos, dor difusa há >3 meses em ≥4 de 5 regiões corporais, fadiga intensa, sono não-reparador. Tender points positivos. WPI=12, SSS=8 (critérios ACR 2016). Já usou ibuprofeno e tramadol sem melhora relevante. O aluno deve reconhecer que opioides são ineficazes na fibromialgia (sensibilização central, não periférica) e que o tratamento farmacológico ideal combina duloxetina ou pregabalina com medidas não-farmacológicas.",
    initialEVA: 5,
    expectedDrug: "Dipirona",
    expectedAdjuvant: "Pregabalina 75mg",
    clinicalTip: "Na fibromialgia, a dor é central (sensibilização central), não nociceptiva periférica. Opioides são ineficazes e aumentam o risco de hiperalgesia opioide. Pregabalina (liga-se à subunidade α2δ do canal de Ca²⁺), duloxetina (IRSN) e amitriptilina em dose baixa são as opções com melhor evidência. Exercício aeróbico regular é tão eficaz quanto fármacos.",
    references: ["Häuser W et al. BMJ 2014", "Macfarlane GJ et al. EULAR 2017"],
  },
  {
    title: "Caso 4: Dor Oncológica — Escalonamento pela Escada OMS",
    difficulty: "Difícil",
    patient: { name: "Luciana Vieira", age: 58, weight: 68, sex: "F", comorbidities: ["Carcinoma pulmonar estágio IV", "Metástases ósseas"] },
    painType: "oncologica",
    scenario: "Paciente 58 anos, carcinoma pulmonar com metástases ósseas (coluna e fêmur). Dor mista: nociceptiva somática (óssea, contínua, EVA 8/10) + componente neuropático (queimação em hemitórax direito por invasão pleural). Em uso de tramadol 100mg 6/6h + paracetamol 1 g 6/6h sem controle adequado. Função renal normal. O aluno deve escalonar para Degrau 3 (morfina ou equivalente) e associar adjuvante para componente neuropático.",
    initialEVA: 8,
    painBaseline: 10,
    expectedDrug: "Morfina",
    expectedAdjuvant: "Gabapentina 300mg",
    expectedNonOpioid: "Paracetamol 1 g 6/6 h",
    clinicalTip: "Na dor oncológica, não se deve hesitar em escalonar para opioides fortes (Degrau 3 OMS) quando o Degrau 2 falha. Morfina VO é o padrão-ouro inicial. A dose é titulada individualmente ('by the patient'). Gabapentina/pregabalina devem ser adicionadas para o componente neuropático. Laxantes profiláticos são obrigatórios com opioides.",
    references: ["OMS – Cancer Pain Relief (1986/1996)", "NCCN Guidelines – Adult Cancer Pain"],
  },
  {
    title: "Caso 5: Rotação de Opioides e Manejo de Tolerância",
    difficulty: "Difícil",
    patient: { name: "Luciana Vieira (continuação)", age: 58, weight: 68, sex: "F", comorbidities: ["Carcinoma pulmonar estágio IV", "Metástases ósseas", "Uso crônico de opioides"] },
    painType: "oncologica",
    scenario: "Continuação do caso anterior: após 8 semanas com morfina 30 mg VO 4/4h (180 mg/dia), a paciente desenvolveu tolerância. EVA voltou a 7/10 apesar de aumento da dose. Apresenta mioclonias e náuseas intensas. O aluno deve realizar rotação de opioide para fentanil TD ou metadona, calculando a dose equianalgésica com redução de 25-50% pela tolerância cruzada incompleta.",
    initialEVA: 7,
    painBaseline: 9,
    expectedDrug: "Fentanil TD",
    expectedAdjuvant: "Gabapentina 300mg",
    tolerance: { drug: "Morfina", level: 0.75, cross: 0.5 },
    clinicalTip: "A rotação de opioides é indicada quando há tolerância, efeitos adversos intratáveis ou dor refratária. Morfina 180mg/dia VO ≈ Fentanil TD 75mcg/h; com redução de 25-50% por tolerância cruzada incompleta, o ponto de partida é 37-56 mcg/h. A metadona é alternativa potente (antagonista NMDA), mas requer experiência pela meia-vida longa e variável. Nunca interromper opioides abruptamente: risco de síndrome de abstinência.",
    references: ["Mercadante S, Bruera E. Cancer Treat Rev 2006", "Fine PG, Portenoy RK. J Pain Symptom Manage 2009"],
  },
];

// ─── Route Modifiers ────────────────────────────────────────────────────────
interface RouteModifier { bioavailability: number; tmaxMultiplier: number; label: string; }
const ROUTE_MODIFIERS: Record<string, RouteModifier> = {
  VO: { bioavailability: 1.0, tmaxMultiplier: 1.0, label: "Via Oral" }, // uses drug default
  EV: { bioavailability: 1.0, tmaxMultiplier: 0.05, label: "Endovenosa" }, // instant peak, 100% F
  SC: { bioavailability: 0.9, tmaxMultiplier: 0.5, label: "Subcutânea" },
  TD: { bioavailability: 1.0, tmaxMultiplier: 1.0, label: "Transdérmica" }, // uses drug default (Fentanil)
};

// ─── Simulation Engine ──────────────────────────────────────────────────────
interface SimOptions {
  route?: string;
  renalInsufficiency?: boolean;
  hepaticInsufficiency?: boolean;
  nonOpioid?: string;
  tolerance?: PainCase["tolerance"];
}

const CP_SCALE = 40; // u.a. por unidade de exposição (dose/doseRef)
const OME_REF = 180; // mg/dia de morfina oral equivalentes a "exposição 1" dos opioides

// Concentração plasmática (u.a.) hora a hora, 0-72 h, de um regime de um fármaco
function cpSeries(drug: Drug, dose: number, interval: number, route: string, opts?: { renal?: boolean; hepatic?: boolean }) {
  const doseFraction = dose / drug.doseRef;
  // biodisponibilidade relativa à via padrão do fármaco (VO = 1; EV da morfina = 3,3); a fração já embute a via padrão
  const bioDefault = drug.bioavailability;
  const bioRoute = route === "EV" ? 1.0 : route === "SC" ? 0.9 : bioDefault * (opts?.hepatic ? 1.3 : 1.0);
  const relBio = bioRoute / bioDefault;
  const tmax = route === "EV" ? 0.05 : route === "SC" ? drug.tmax * 0.5 : drug.tmax;
  let halfLife = drug.halfLife;
  if (opts?.renal) halfLife *= 2.5;
  if (opts?.hepatic) halfLife *= 2.0;
  const out: number[] = [];
  for (let h = 0; h <= 72; h++) {
    let cp = 0;
    if (route === "TD") {
      // adesivo: infusão de ordem zero; Cp = 1 − e^(−ke·t) enquanto ligado; decai depois de retirado
      const nPatches = Math.floor(h / interval) + 1;
      for (let d = 0; d < nPatches; d++) {
        const t = h - d * interval;
        if (t < 0) continue;
        const on = Math.min(t, interval);
        const ke = 0.693 / halfLife;
        const decay = t - on > 0 ? Math.exp(-ke * (t - on)) : 1;
        cp += relBio * (1 - Math.exp(-ke * on)) * decay;
      }
    } else {
      const nDoses = Math.floor(h / interval) + 1;
      for (let d = 0; d < nDoses; d++) {
        const t = h - d * interval;
        if (t < 0) continue;
        cp += relBio * (1 - Math.exp(-t / tmax)) * Math.exp(-0.693 * t / halfLife);
      }
    }
    out.push(cp * doseFraction * CP_SCALE);
  }
  return out;
}

// Fração da dor removida pelo fármaco, a partir da Cp efetiva (a tolerância desloca a curva para a direita)
function painReduction(drug: Drug, cp: number, painType: string, tolCp: number) {
  const typeMultiplier = painType === "fibromialgia" && drug.class === "Opioide forte" ? 0.15
    : painType === "fibromialgia" && drug.class === "Opioide fraco" ? 0.2
    : painType === "fibromialgia" ? 0.4 // analgésicos simples/AINEs rendem pouco na sensibilização central
    : painType === "neuropatica" && drug.class === "Não-opioide" ? 0.2
    : painType === "neuropatica" && drug.class === "AINE" ? 0.15
    : painType === "oncologica" && !drug.class.startsWith("Opioide forte") ? 0.4 // dor oncológica intensa: degraus 1-2 não bastam
    : 1;
  // Efeito-teto: não-opioides e opioides fracos saturam cedo; opioides fortes seguem a Cp
  const cpRatio = Math.min((cp * tolCp) / (drug.ceilingEffect ? 25 : 30), 1);
  return drug.analgesicPotency * typeMultiplier * cpRatio;
}

function computeSimulation(drug: Drug, dose: number, interval: number, adjuvant: typeof ADJUVANTS[number], painType: string, initialEVA: number, options?: SimOptions) {
  const isMixedOncologicPain = painType === "oncologica";
  const route = options?.route || drug.routes[0];
  const renal = !!options?.renalInsufficiency;
  const hepatic = !!options?.hepaticInsufficiency;

  // Adjuvante: bônus que depende do tipo de dor (soma-se à potência do fármaco principal)
  const adjBonus = adjuvant.potencyBonus
    + (painType === "neuropatica" ? adjuvant.neuropathicBonus : 0)
    + (isMixedOncologicPain ? adjuvant.neuropathicBonus * 0.75 : 0)
    + (painType === "fibromialgia" ? adjuvant.fibroBonus : 0);
  const mixedPainAdjuvantRelief = isMixedOncologicPain ? adjuvant.neuropathicBonus * 0.35 : 0;

  // Tolerância opioide (opcional por caso): desloca a curva dose-resposta para a direita (a Cp efetiva cai a
  // `1 − level` para o opioide em uso e a `1 − level × cross` para os demais; dose maior vence a tolerância, com mais toxicidade)
  const tol = options?.tolerance;
  const tolCp = tol && drug.class.startsWith("Opioide") ? (drug.name === tol.drug ? 1 - tol.level : 1 - tol.level * tol.cross) : 1;

  const cpMain = cpSeries(drug, dose, interval, route, { renal, hepatic });

  // Não-opioide associado (regime fixo)
  const assoc = NON_OPIOIDS.find(n => n.name === options?.nonOpioid);
  const assocDrug = assoc && assoc.drug && assoc.drug !== drug.name ? DRUGS.find(d => d.name === assoc.drug) : undefined;
  const cpAssoc = assocDrug && assoc ? cpSeries(assocDrug, assoc.dose, assoc.interval, assocDrug.routes[0], { renal, hepatic }) : undefined;

  const evaData: { hour: number; eva: number; cp: number; toxicLimit: number; therapeuticMin: number; therapeuticMax: number }[] = [];
  for (let h = 0; h <= 72; h++) {
    // adjuvante: efeito próprio, independente da Cp do analgésico; instala-se em ~24 h (na prática leva dias a semanas)
    const rAdj = (adjBonus + mixedPainAdjuvantRelief) * Math.min(h / 24, 1);
    const rMain = Math.min(painReduction(drug, cpMain[h], painType, tolCp) + rAdj, 0.92);
    const rAssoc = cpAssoc && assocDrug ? painReduction(assocDrug, cpAssoc[h], painType, 1) : 0;
    const reduction = Math.min(1 - (1 - rMain) * (1 - rAssoc), 0.92);
    const eva = Math.max(0, initialEVA - initialEVA * reduction * 0.95);
    evaData.push({ hour: h, eva: Math.round(eva * 10) / 10, cp: Math.round(cpMain[h] * 10) / 10, toxicLimit: 120, therapeuticMin: 30, therapeuticMax: 100 });
  }

  // ── Efeitos adversos: pela exposição diária (dose × frequência), não pela dose isolada
  const bioDefault = drug.bioavailability;
  const bioRoute = route === "EV" ? 1.0 : route === "SC" ? 0.9 : bioDefault * (hepatic ? 1.3 : 1.0);
  const bioRatio = bioRoute / bioDefault;
  const routeToxMult = route === "EV" ? 1.3 : 1.0;
  const exposure = (dose / drug.doseRef) * (drug.intervalMin / interval); // 1 = dose diária máxima/equivalente de referência
  const dailyDose = drug.doseUnit === "mcg/h" ? dose : Math.round(dose * 24 / interval * 10) / 10;
  const isOpioid = drug.class.startsWith("Opioide");

  const se: Record<string, number> = { ...drug.sideEffects } as any;
  Object.keys(adjuvant.sideEffects).forEach(k => { se[k] = (se[k] || 0) + (adjuvant.sideEffects as any)[k]; });
  // Interação serotoninérgica (tramadol + duloxetina/amitriptilina): risco neurológico adicional
  const serotoninInteraction = !!(drug.serotonergic && (adjuvant as any).serotonergic);
  const renalToxBonus = renal ? 0.3 * Math.min(1, (se.nephrotox || 0) / 0.2) : 0; // insuficiência renal pesa mais em quem já é nefrotóxico
  const hepaticToxBonus = hepatic ? 0.4 * Math.min(1, (se.hepatotox || 0) / 0.2) : 0;
  const renalMetaboliteMult = renal && drug.renalMetabolite ? 2 : 1;

  const risk = (k: string, mult = 1) => (se[k] || 0) * exposure * 100 * mult;
  const sideEffectData = [
    { name: "Constipação", risco: Math.round(Math.min(risk("constipation", routeToxMult * bioRatio), 100)) },
    { name: "Náusea", risco: Math.round(Math.min(risk("nausea", routeToxMult * bioRatio), 100)) },
    { name: "Dep. Resp.", risco: Math.round(Math.min(risk("respiratoryDep", routeToxMult * bioRatio) + (renal && isOpioid ? 15 : 0), 100)) },
    { name: "Nefrotox.", risco: Math.round(Math.min(risk("nephrotox", bioRatio) + renalToxBonus * 100, 100)) },
    { name: "Hepatotox.", risco: Math.round(Math.min(risk("hepatotox", bioRatio) + hepaticToxBonus * 100, 100)) },
    { name: "Sedação", risco: Math.round(Math.min(risk("sedation", routeToxMult * bioRatio), 100)) },
    { name: "Neurotox.", risco: Math.round(Math.min(risk("neurotox", bioRatio) * renalMetaboliteMult + (serotoninInteraction ? 25 : 0), 100)) },
    { name: "Risco CV/PA", risco: Math.round(Math.min(risk("cardiovascular", bioRatio), 100)) },
  ];
  // Associado: soma o risco do próprio regime (só os eixos relevantes dos não-opioides)
  if (assocDrug && assoc) {
    const e2 = (assoc.dose / assocDrug.doseRef) * (assocDrug.intervalMin / assoc.interval);
    const add = (name: string, key: string) => {
      const row = sideEffectData.find(r => r.name === name);
      if (row) row.risco = Math.min(100, row.risco + Math.round(((assocDrug.sideEffects as any)[key] || 0) * e2 * 100));
    };
    add("Náusea", "nausea"); add("Nefrotox.", "nephrotox"); add("Hepatotox.", "hepatotox"); add("Sedação", "sedation"); add("Risco CV/PA", "cardiovascular");
  }

  const peakCp = Math.max(...evaData.map(d => d.cp));
  const lastEVA = evaData[evaData.length - 1]?.eva ?? initialEVA;
  const respDep = (se.respiratoryDep || 0) * exposure * routeToxMult * bioRatio + (renal && isOpioid ? 0.15 : 0);
  const vitals = {
    fc: Math.round(72 + (lastEVA / 10) * 20 - respDep * 15),
    pas: Math.round(120 + (lastEVA / 10) * 15 + (drug.class === "AINE" ? exposure * 10 : 0)),
    pad: Math.round(80 + (lastEVA / 10) * 8),
    fr: Math.round(Math.max(6, 16 - respDep * 12)),
    spo2: Math.round(Math.max(82, 98 - respDep * 15)),
  };
  // média do EVA nas últimas 24 h (mais estável que o ponto final, que cai no vale entre doses)
  const last24 = evaData.slice(48).map(d => d.eva);
  const meanEVA = Math.round((last24.reduce((a, b) => a + b, 0) / last24.length) * 10) / 10;
  const troughCp = Math.min(...evaData.slice(72 - Math.min(interval, 24)).map(d => d.cp));
  const ome = isOpioid ? Math.round(exposure * bioRatio * OME_REF) : undefined;

  return { evaData, sideEffectData, vitals, finalEVA: lastEVA, meanEVA, peakCp, troughCp, exposure, dailyDose, maxDaily: drug.maxDaily, ome };
}

export default function SimuladorManejoDor() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<PainCase | null>(null);

  const aiChallengeSetDb = useAICaseChallenges(activeCase);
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
  const [dose, setDose] = useState(500);
  const [interval, setInterval_] = useState(6);
  const [adjuvantIdx, setAdjuvantIdx] = useState(0);
  const [nonOpioidIdx, setNonOpioidIdx] = useState(0);
  const [selectedRoute, setSelectedRoute] = useState("VO");
  const [renalInsufficiency, setRenalInsufficiency] = useState(false);
  const [hepaticInsufficiency, setHepticInsufficiency] = useState(false);
  const [running, setRunning] = useState(false);
  const [animStep, setAnimStep] = useState(0);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  const drug = DRUGS[selectedDrugIdx];
  const adjuvant = ADJUVANTS[adjuvantIdx];

  // Determine active case index for case-specific challenges
  const activeCaseIndex = useMemo(() => {
    if (!activeCase) return undefined;
    const idx = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
    return idx >= 0 ? idx : undefined;
  }, [activeCase]);

  // AI case challenges (from case_data.challenges)
  const aiChallengeSet = useMemo(() => {
    if (!activeCase || !activeCase.isAI) return null;
    const cd = activeCase as any;
    if (!cd.challenges || !Array.isArray(cd.challenges) || cd.challenges.length === 0) return null;
    return {
      title: `Desafio: ${activeCase.title}`,
      description: "Desafios específicos gerados para este caso clínico.",
      challenges: cd.challenges,
    };
  }, [activeCase]);

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({
        id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI,
        patient: cd.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", comorbidities: [] },
        painType: cd.painType ?? "aguda",
        scenario: cd.scenario ?? "",
        initialEVA: cd.initialEVA ?? 6,
        expectedDrug: cd.expectedDrug ?? "",
        expectedAdjuvant: cd.expectedAdjuvant ?? "Nenhum",
        expectedNonOpioid: cd.expectedNonOpioid,
        painBaseline: cd.painBaseline,
        tolerance: cd.tolerance,
        clinicalTip: cd.clinicalTip ?? "",
        references: cd.references ?? [],
      });
    }
  }, [virtualRoomCase]);

  useEffect(() => {
    if (activeCase) {
      const defaultIdx = 0; // Start at first drug, student must choose
      setSelectedDrugIdx(defaultIdx);
      setDose(DRUGS[defaultIdx].doseMin);
      setInterval_(DRUGS[defaultIdx].intervalMin);
      setAdjuvantIdx(0);
      setNonOpioidIdx(0);
      setSelectedRoute(DRUGS[defaultIdx].routes[0]);
      setRenalInsufficiency(false);
      setHepticInsufficiency(false);
      setRunning(false);
      setAnimStep(0);
    }
  }, [activeCase]);

  useEffect(() => {
    if (selectedDrugIdx >= 0) {
      setDose(Math.max(drug.doseMin, Math.min(dose, drug.doseMax)));
      setInterval_(Math.max(drug.intervalMin, Math.min(interval, drug.intervalMax)));
      // Reset route if not available for new drug
      if (!drug.routes.includes(selectedRoute)) {
        setSelectedRoute(drug.routes[0]);
      }
    }
  }, [selectedDrugIdx]);

  const doseStep = drug.doseStep;

  const simulation = useMemo(() =>
    computeSimulation(drug, dose, interval, adjuvant, activeCase?.painType ?? "aguda", activeCase?.painBaseline ?? activeCase?.initialEVA ?? 6, {
      route: selectedRoute,
      renalInsufficiency,
      hepaticInsufficiency,
      nonOpioid: NON_OPIOIDS[nonOpioidIdx].name,
      tolerance: activeCase?.tolerance,
    }),
    [drug, dose, interval, adjuvant, activeCase?.painType, activeCase?.painBaseline, activeCase?.initialEVA, activeCase?.tolerance, selectedRoute, renalInsufficiency, hepaticInsufficiency, nonOpioidIdx]
  );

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

  const handleStart = () => {
    setAnimStep(0);
    setRunning(true);
  };

  const handleFinish = useCallback(() => {
    if (!activeCase || submitted) return 0;
    const drugOk = drug.name === activeCase.expectedDrug;
    const adjOk = !activeCase.expectedAdjuvant || adjuvant.name === activeCase.expectedAdjuvant || (activeCase.expectedAdjuvant === "Nenhum" && adjuvantIdx === 0);
    const nonOpOk = !activeCase.expectedNonOpioid || NON_OPIOIDS[nonOpioidIdx].name === activeCase.expectedNonOpioid || NON_OPIOIDS[nonOpioidIdx].drug === drug.name;
    const evaReduced = simulation.meanEVA <= 4; // faixa "Controle adequado" do gráfico, pela média das últimas 24 h
    const s = (drugOk ? 40 : 0) + ((adjOk && nonOpOk) ? 30 : 0) + (evaReduced ? 30 : 0);
    setLastScore(s);
    const decisions: SimDecision[] = [
      { label: "Fármaco selecionado", userChoice: drug.name, idealChoice: activeCase.expectedDrug, correct: drugOk, category: "Seleção" },
      { label: "Classe do fármaco", userChoice: drug.class, idealChoice: DRUGS.find(d => d.name === activeCase.expectedDrug)?.class || "—", correct: drugOk, category: "Seleção" },
      { label: "Dose", userChoice: `${dose} ${drug.doseUnit}`, idealChoice: `Faixa: ${drug.doseMin}-${drug.doseMax} ${drug.doseUnit}`, correct: dose >= drug.doseMin && dose <= drug.doseMax, category: "Posologia" },
      { label: "Intervalo", userChoice: `${interval}h`, idealChoice: `${drug.intervalMin}-${drug.intervalMax}h`, correct: interval >= drug.intervalMin && interval <= drug.intervalMax, category: "Posologia" },
      { label: "Adjuvante", userChoice: adjuvant.name, idealChoice: activeCase.expectedAdjuvant || "Nenhum", correct: adjOk, category: "Terapia adjuvante", explanation: !adjOk ? "Adjuvante inadequado para este tipo de dor" : undefined },
      { label: "Não-opioide associado", userChoice: NON_OPIOIDS[nonOpioidIdx].name, idealChoice: activeCase.expectedNonOpioid || "Sem exigência", correct: nonOpOk, category: "Terapia adjuvante" },
      { label: "Controle da dor", userChoice: `EVA média (48–72 h): ${simulation.meanEVA.toFixed(1)}`, idealChoice: "EVA média ≤ 4", correct: evaReduced, category: "Desfecho clínico" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions("manejo-dor", decisions) });
    return s;
  }, [activeCase, drug, dose, interval, adjuvant, adjuvantIdx, nonOpioidIdx, simulation.meanEVA, submitted, submitResults]);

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
    patient: c.patient ?? { name: "Paciente", age: 50, weight: 70, sex: "M", comorbidities: [] },
    painType: c.painType ?? "aguda", scenario: c.scenario ?? "",
    initialEVA: c.initialEVA ?? 6, expectedDrug: c.expectedDrug ?? "",
    expectedAdjuvant: c.expectedAdjuvant ?? "Nenhum", expectedNonOpioid: c.expectedNonOpioid, painBaseline: c.painBaseline, tolerance: c.tolerance, clinicalTip: c.clinicalTip ?? "",
    references: c.references ?? [],
  });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug={SLUG}
        title="Manejo da Dor e Analgesia"
        description="Classifique a dor, selecione o tratamento pela Escada da OMS e observe os desfechos clínicos."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="manejo-dor" toolName="Manejo da Dor e Analgesia" /><AdminPromptViewer toolSlug="sim-manejo-dor" toolName="Manejo da Dor e Analgesia" toolType="simulator" prompt={getNativePrompt("sim-manejo-dor") || ""} /></>}
        banner={<ExamBanner simulatorSlug={SLUG} examProgress={examProgress} />}
        footer={!isVirtualRoom && <Button onClick={() => generateCase()} disabled={isGenerating} variant="outline" className="w-full gap-2">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar caso com IA</Button>}
      >
        {BUILT_IN_CASES.map((c, i) => <NativeCaseCard key={i} caseItem={c} onClick={() => setActiveCase(c)} />)}
        {!isVirtualRoom && aiCases.filter((c: any) => c.isAI).map((c: any) => <AICaseCard key={c.id} caseItem={c} onClick={() => loadAICase(c)} onDelete={deleteCase} onUpdate={updateCase} onCopy={copyCase} availableTargets={availableTargets} onToggleMarketplace={toggleCaseMarketplace} />)}
      </SimulatorCasePicker>
    );
  }

  const painTypeLabel: Record<string, string> = { aguda: "Dor Aguda", neuropatica: "Dor Neuropática", fibromialgia: "Fibromialgia", oncologica: "Dor Oncológica" };
  const tooltipProps = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }, labelStyle: { color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" } };
  const vitalTiles = [
    { name: "FC", icon: <Heart />, value: simulation.vitals.fc, unit: "bpm", alert: false },
    { name: "PA", icon: <Activity />, value: `${simulation.vitals.pas}/${simulation.vitals.pad}`, unit: "mmHg", alert: false },
    { name: "FR", icon: <Wind />, value: simulation.vitals.fr, unit: "irpm", alert: simulation.vitals.fr < 12 },
    { name: "SpO₂", icon: <Droplets />, value: simulation.vitals.spo2, unit: "%", alert: simulation.vitals.spo2 < 92 },
  ];

  return (
    <SimulatorWorkspace
      slug={SLUG}
      simulatorName="Manejo da Dor e Analgesia"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<><Badge variant="secondary">{painTypeLabel[activeCase.painType] ?? activeCase.painType}</Badge><ShareToolButton toolSlug="manejo-dor" toolName="Manejo da Dor e Analgesia" caseId={activeCase.title} /></>}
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
            {activeCase.patient.comorbidities.length > 0 && <p className="text-xs"><span className="text-muted-foreground">Comorbidades:</span> {activeCase.patient.comorbidities.join(", ")}</p>}
            <p className="text-xs"><span className="text-muted-foreground">EVA atual (com o tratamento descrito):</span> <span className="font-mono font-semibold text-status-crit">{activeCase.initialEVA}/10</span></p>
          </>}
        />
      </>}
      stage={<>
        <ShellPanel title="Sinais vitais (72 h)" icon={<Activity />} aside={running && <span className="text-[11px] font-semibold text-primary">Simulando…</span>}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {vitalTiles.map(v => <VitalTile key={v.name} {...v} />)}
          </div>
        </ShellPanel>

        <ShellPanel title="Escala Visual Analógica (EVA) em 72 h" aside={<span className="text-[11px] text-muted-foreground">EVA média 48–72 h: <b className="font-mono text-foreground">{simulation.meanEVA.toFixed(1)}</b> · EVA em 72 h (vale): <b className="font-mono text-foreground">{simulation.finalEVA.toFixed(1)}</b></span>}>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={displayedEvaData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis domain={[0, 10]} label={{ value: "EVA", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <ReferenceArea y1={7} y2={10} fill="hsl(var(--status-crit))" fillOpacity={0.08} label={{ value: "Dor intensa", fill: "hsl(var(--status-crit))", fontSize: 10 }} />
              <ReferenceArea y1={4} y2={7} fill="hsl(var(--status-warn))" fillOpacity={0.06} />
              <ReferenceArea y1={0} y2={4} fill="hsl(var(--status-ok))" fillOpacity={0.06} label={{ value: "Controle adequado", fill: "hsl(var(--status-ok))", fontSize: 10 }} />
              <Line type="monotone" dataKey="eva" name="EVA" stroke="hsl(var(--status-crit))" dot={false} strokeWidth={2.5} />
            </LineChart>
          </ResponsiveContainer>
        </ShellPanel>

        <ShellPanel title={`Concentração plasmática · ${drug.name}`}>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={displayedEvaData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="hour" label={{ value: "Tempo (h)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis label={{ value: "Cp (u.a.)", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip {...tooltipProps} />
              <Legend />
              <ReferenceArea y1={30} y2={100} fill="hsl(var(--status-ok))" fillOpacity={0.08} label={{ value: "Faixa terapêutica", fill: "hsl(var(--status-ok))", fontSize: 10 }} />
              <ReferenceLine y={120} stroke="hsl(var(--status-crit))" strokeDasharray="5 5" label={{ value: "Toxicidade", fill: "hsl(var(--status-crit))", fontSize: 10 }} />
              <Line type="monotone" dataKey="cp" name="Cp" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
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
              <label className="text-xs text-muted-foreground">Fármaco</label>
              <Select value={String(selectedDrugIdx)} onValueChange={v => setSelectedDrugIdx(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DRUGS.map((d, i) => <SelectItem key={i} value={String(i)}>{d.name} ({d.category})</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">Classe: {drug.class}</p>
            </div>
            {drug.routes.length > 1 ? (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Via de administração</label>
                <Select value={selectedRoute} onValueChange={v => setSelectedRoute(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{drug.routes.map(r => <SelectItem key={r} value={r}>{ROUTE_MODIFIERS[r]?.label || r}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">Via: {ROUTE_MODIFIERS[drug.routes[0]]?.label || drug.routes[0]}</p>
            )}
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Dose</span><span className="font-mono font-semibold text-primary">{dose} {drug.doseUnit}</span></div>
              <Slider value={[dose]} onValueChange={([v]) => setDose(v)} min={drug.doseMin} max={drug.doseMax} step={doseStep} />
              <div className="flex justify-between text-[10px] text-muted-foreground"><span>{drug.doseMin}</span><span>{drug.doseMax} {drug.doseUnit}</span></div>
              <p className="text-[11px] text-muted-foreground">
                Dose diária: <span className={`font-mono font-semibold ${drug.maxDaily && simulation.dailyDose > drug.maxDaily ? "text-status-crit" : "text-foreground"}`}>{simulation.dailyDose} {drug.doseUnit === "mcg/h" ? "mcg/h" : "mg/dia"}</span>
                {drug.maxDaily ? ` (máx. ${drug.maxDaily})` : ""}
                {simulation.ome !== undefined && <> · Equivalente em morfina oral: <span className="font-mono font-semibold text-foreground">{simulation.ome} mg/dia</span></>}
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs"><span className="text-muted-foreground">Intervalo</span><span className="font-mono font-semibold text-primary">{interval} h</span></div>
              <Slider value={[interval]} onValueChange={([v]) => setInterval_(v)} min={drug.intervalMin} max={drug.intervalMax} step={drug.intervalMax > 24 ? 24 : 1} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Adjuvante</label>
              <Select value={String(adjuvantIdx)} onValueChange={v => setAdjuvantIdx(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ADJUVANTS.map((a, i) => <SelectItem key={i} value={String(i)}>{a.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Não-opioide associado (mantido ao subir de degrau)</label>
              <Select value={String(nonOpioidIdx)} onValueChange={v => setNonOpioidIdx(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{NON_OPIOIDS.map((n, i) => <SelectItem key={i} value={String(i)}>{n.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2.5 border-t border-border pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Condições clínicas</p>
              <label className="flex items-center justify-between gap-3 text-sm">Insuficiência renal (ClCr &lt; 30)<Switch checked={renalInsufficiency} onCheckedChange={setRenalInsufficiency} /></label>
              <label className="flex items-center justify-between gap-3 text-sm">Insuficiência hepática (Child-Pugh C)<Switch checked={hepaticInsufficiency} onCheckedChange={setHepticInsufficiency} /></label>
            </div>
            <Button className="w-full gap-2" onClick={handleStart} disabled={running}><Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 72 h"}</Button>
          </div>
        </ShellPanel>
      }
      challenge={
        <SimulatorChallengeMode
          challengeSet={getManejoDorChallenges(activeCaseIndex)}
          customChallengeSet={aiChallengeSet ?? aiChallengeSetDb}
          patient={{
            name: activeCase.patient.name,
            age: activeCase.patient.age,
            sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
            scenario: activeCase.scenario,
            // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
            buildFacts: () => {
              const facts = [
                `Conduta montada pelo grupo no simulador: ${drug.name} ${dose} ${drug.doseUnit} a cada ${interval} h, via ${selectedRoute}.`,
                `Não-opioide associado: ${NON_OPIOIDS[nonOpioidIdx].name}. Adjuvante: ${adjuvant.name}.`,
                `EVA descrita no início do caso: ${activeCase.initialEVA}/10.`,
                `EVA projetada com essa conduta: ${simulation.evaData[6]?.eva}/10 em 6 h, ${simulation.evaData[24]?.eva}/10 em 24 h, ${simulation.evaData[72]?.eva}/10 em 72 h; média das últimas 24 h ${simulation.meanEVA}/10.`,
                `Dose diária total: ${simulation.dailyDose} ${drug.doseUnit === "mcg/h" ? "mcg/h" : "mg/dia"}${drug.maxDaily ? ` (máximo ${drug.maxDaily})` : ""}.`,
              ];
              if (simulation.ome !== undefined) facts.push(`Equivalente em morfina oral: ${simulation.ome} mg/dia.`);
              if (renalInsufficiency) facts.push("A simulação considera insuficiência renal.");
              if (hepaticInsufficiency) facts.push("A simulação considera insuficiência hepática.");
              facts.push(`Sinais vitais projetados em 72 h: FR ${simulation.vitals.fr} irpm, SpO₂ ${simulation.vitals.spo2}%, FC ${simulation.vitals.fc} bpm, PA ${simulation.vitals.pas}/${simulation.vitals.pad} mmHg.`);
              const risks = simulation.sideEffectData.filter((e: { risco: number }) => e.risco > 0).map((e: { name: string; risco: number }) => `${e.name} ${e.risco}%`);
              if (risks.length) facts.push(`Risco de efeitos adversos calculado para essa conduta: ${risks.join(", ")}.`);
              return facts;
            },
          }}
          simulatorState={{
            drug: drug.name, drugClass: drug.class, dose, interval, adjuvant: adjuvant.name, nonOpioid: NON_OPIOIDS[nonOpioidIdx].name,
            painType: activeCase.painType, route: selectedRoute, renalInsufficiency, hepaticInsufficiency,
            finalEVA: simulation.finalEVA, meanEVA: simulation.meanEVA, vitals: simulation.vitals,
            evaAt: { h6: simulation.evaData[6]?.eva, h12: simulation.evaData[12]?.eva, h24: simulation.evaData[24]?.eva, h48: simulation.evaData[48]?.eva, h72: simulation.evaData[72]?.eva },
            cpAt: { h12: simulation.evaData[12]?.cp, h24: simulation.evaData[24]?.cp, h48: simulation.evaData[48]?.cp, h72: simulation.evaData[72]?.cp },
            peakCp: simulation.peakCp, troughCp: simulation.troughCp, dailyDose: simulation.dailyDose, ome: simulation.ome,
            risks: Object.fromEntries(simulation.sideEffectData.map((e: { name: string; risco: number }) => [e.name, e.risco])),
          }}
          onResetForChallenge={() => {
            const defaultIdx = 0;
            setSelectedDrugIdx(defaultIdx);
            setDose(DRUGS[defaultIdx].doseMin);
            setInterval_(DRUGS[defaultIdx].intervalMin);
            setAdjuvantIdx(0);
            setNonOpioidIdx(0);
            setSelectedRoute(DRUGS[defaultIdx].routes[0]);
            setRenalInsufficiency(false);
            setHepticInsufficiency(false);
            setRunning(false);
            setAnimStep(0);
          }}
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
