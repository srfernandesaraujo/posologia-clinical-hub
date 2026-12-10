import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SimulatorCasePicker, SimulatorWorkspace, PatientCard } from "@/components/simulators/shell/SimulatorShell";
import { Switch } from "@/components/ui/switch";
import { Sparkles, Loader2 } from "lucide-react";
import VirtualRoomSubmitButton from "@/components/simulators/VirtualRoomSubmitButton";
import { useNavigate, useLocation } from "react-router-dom";
import { useSimulatorCases } from "@/hooks/useSimulatorCases";
import { useVirtualRoomCase } from "@/hooks/useVirtualRoomCase";
import { NativeCaseCard } from "@/components/NativeCaseCard";
import { AICaseCard } from "@/components/AICaseCard";
import { ExamBanner } from "@/components/ExamBanner";
import { ExamFeedbackOverlay } from "@/components/ExamFeedbackOverlay";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import SimulatorChallengeMode from "@/components/simulators/SimulatorChallengeMode";
import AdminPromptViewer from "@/components/AdminPromptViewer";
import { getNativePrompt } from "@/data/nativeSystemPrompts";
import { getSecrecaoGastricaChallenges } from "@/data/simulatorChallenges";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";

const SLUG = "secrecao-gastrica";

interface GastricCase {
  id?: string;
  title: string;
  difficulty: string;
  isAI?: boolean;
  patient: { name: string; age: number; weight: number; diagnosis: string };
  scenario: string;
  initialHistamine: boolean;
  initialAcetylcholine: boolean;
  initialGastrin: boolean;
  initialBlockPPI: boolean;
  initialBlockH2: boolean;
  initialBlockAnticholinergic: boolean;
  expectedPH: [number, number];
  clinicalTip: string;
}

const BUILT_IN_CASES: GastricCase[] = [
  {
    title: "Úlcera Péptica – Tratamento com IBP",
    difficulty: "Fácil",
    patient: { name: "Roberto Alves", age: 52, weight: 78, diagnosis: "Úlcera duodenal H. pylori+" },
    scenario: "Paciente com úlcera duodenal ativa. Observe o efeito do bloqueio da bomba de prótons sobre a secreção ácida.",
    initialHistamine: true, initialAcetylcholine: true, initialGastrin: true,
    initialBlockPPI: false, initialBlockH2: false, initialBlockAnticholinergic: false,
    expectedPH: [4, 7],
    clinicalTip: "Os IBPs bloqueiam irreversivelmente a H⁺/K⁺-ATPase, reduzindo a secreção ácida em até 95%. São mais eficazes que anti-H2 pois atuam na via final comum.",
  },
  {
    title: "DRGE – Bloqueio com Anti-H2",
    difficulty: "Médio",
    patient: { name: "Cláudia Ferreira", age: 45, weight: 68, diagnosis: "DRGE grau B de Los Angeles" },
    scenario: "Paciente com refluxo gastroesofágico. Compare o efeito do bloqueio H2 isolado versus IBP.",
    initialHistamine: true, initialAcetylcholine: true, initialGastrin: true,
    initialBlockPPI: false, initialBlockH2: false, initialBlockAnticholinergic: false,
    expectedPH: [3, 5],
    clinicalTip: "Anti-H2 (ranitidina, famotidina) bloqueiam apenas a via da histamina. A gastrina e a acetilcolina ainda estimulam a bomba de prótons por vias alternativas.",
  },
  {
    title: "Síndrome de Zollinger-Ellison",
    difficulty: "Difícil",
    patient: { name: "Marcos Lima", age: 48, weight: 82, diagnosis: "Gastrinoma pancreático" },
    scenario: "Paciente com hipersecreção ácida severa por gastrinoma. Observe como a hipergastrinemia estimula a secreção mesmo com bloqueios parciais.",
    initialHistamine: true, initialAcetylcholine: true, initialGastrin: true,
    initialBlockPPI: false, initialBlockH2: false, initialBlockAnticholinergic: false,
    expectedPH: [4, 7],
    clinicalTip: "No Zollinger-Ellison, níveis suprafisiológicos de gastrina estimulam massivamente as células ECL (histamina) e diretamente as células parietais. Apenas IBPs em dose alta controlam o pH.",
  },
];

function computeGastricSecretion(
  histamine: boolean, acetylcholine: boolean, gastrin: boolean,
  blockPPI: boolean, blockH2: boolean, blockAnticholinergic: boolean
) {
  // Each pathway contributes to proton pump stimulation
  const histamineStim = histamine && !blockH2 ? 0.50 : 0;
  const achStim = acetylcholine && !blockAnticholinergic ? 0.25 : 0;
  const gastrinStim = gastrin ? 0.25 : 0; // gastrin also stimulates ECL → histamine
  const gastrinViaECL = gastrin && !blockH2 ? 0.15 : 0;

  let totalStimulation = histamineStim + achStim + gastrinStim + gastrinViaECL;
  totalStimulation = Math.min(1, totalStimulation);

  // PPI blocks the final proton pump
  const pumpActivity = blockPPI ? totalStimulation * 0.05 : totalStimulation;

  // H+ secretion rate (mEq/h) — basal ~2-5, max ~25-40
  const hSecretionRate = Math.round(2 + pumpActivity * 38);

  // pH inversely related to secretion
  const pH = Math.max(1, Math.min(7, parseFloat((7 - pumpActivity * 5.5).toFixed(1))));

  // Individual pathway contributions (for visualization)
  const pathways = {
    histamineContrib: Math.round((histamineStim + gastrinViaECL) * 100),
    achContrib: Math.round(achStim * 100),
    gastrinContrib: Math.round(gastrinStim * 100),
  };

  return { hSecretionRate, pH, pumpActivity: Math.round(pumpActivity * 100), ...pathways };
}

export default function SimuladorSecrecaoGastrica() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");

  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<GastricCase | null>(null);
  const [histamine, setHistamine] = useState(true);
  const [acetylcholine, setAcetylcholine] = useState(true);
  const [gastrin, setGastrin] = useState(true);
  const [blockPPI, setBlockPPI] = useState(false);
  const [blockH2, setBlockH2] = useState(false);
  const [blockAnticholinergic, setBlockAnticholinergic] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const [challengeCompleted, setChallengeCompleted] = useState(false);
  const [lastScore, setLastScore] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);

  useEffect(() => {
    if (virtualRoomCase) {
      const cd = virtualRoomCase as any;
      setActiveCase({
        id: virtualRoomCase.id, title: virtualRoomCase.title, difficulty: virtualRoomCase.difficulty, isAI: virtualRoomCase.isAI,
        patient: cd.patient, scenario: cd.scenario,
        initialHistamine: cd.initialHistamine ?? true, initialAcetylcholine: cd.initialAcetylcholine ?? true,
        initialGastrin: cd.initialGastrin ?? true, initialBlockPPI: cd.initialBlockPPI ?? false,
        initialBlockH2: cd.initialBlockH2 ?? false, initialBlockAnticholinergic: cd.initialBlockAnticholinergic ?? false,
        expectedPH: cd.expectedPH ?? [4, 7], clinicalTip: cd.clinicalTip ?? "",
      });
    }
  }, [virtualRoomCase]);

  useEffect(() => {
    if (activeCase) {
      setHistamine(activeCase.initialHistamine);
      setAcetylcholine(activeCase.initialAcetylcholine);
      setGastrin(activeCase.initialGastrin);
      setBlockPPI(activeCase.initialBlockPPI);
      setBlockH2(activeCase.initialBlockH2);
      setBlockAnticholinergic(activeCase.initialBlockAnticholinergic);
      setHistory([]); setTime(0); setRunning(false);
    }
  }, [activeCase]);

  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => {
      setTime((t) => {
        const newT = t + 1;
        const outputs = computeGastricSecretion(histamine, acetylcholine, gastrin, blockPPI, blockH2, blockAnticholinergic);
        setHistory((prev) => [...prev.slice(-59), { time: newT, ...outputs }]);
        return newT;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [running, histamine, acetylcholine, gastrin, blockPPI, blockH2, blockAnticholinergic]);

  const outputs = computeGastricSecretion(histamine, acetylcholine, gastrin, blockPPI, blockH2, blockAnticholinergic);

  const handleFinish = useCallback(() => {
    if (!activeCase) return 0;
    const inRange = outputs.pH >= activeCase.expectedPH[0] && outputs.pH <= activeCase.expectedPH[1];
    const s = Math.round(inRange ? 100 : Math.max(0, 100 - Math.abs(outputs.pH - (activeCase.expectedPH[0] + activeCase.expectedPH[1]) / 2) * 20));
    setRunning(false);
    if (!submitted) submitResults({ score: s, actions: buildSimulatorDecisions("secrecao-gastrica", [
        { label: "Ph", userChoice: String(outputs.pH), idealChoice: "Conforme caso", correct: true, category: "Parâmetro", explanation: "" }
      ]) });
    return s;
  }, [activeCase, outputs, histamine, acetylcholine, gastrin, blockPPI, blockH2, blockAnticholinergic, submitted, submitResults]);

  const loadAICase = (c: any) => {
    setActiveCase({
      id: c.id, title: c.title, difficulty: c.difficulty, isAI: true,
      patient: c.patient, scenario: c.scenario,
      initialHistamine: c.initialHistamine ?? true, initialAcetylcholine: c.initialAcetylcholine ?? true,
      initialGastrin: c.initialGastrin ?? true, initialBlockPPI: c.initialBlockPPI ?? false,
      initialBlockH2: c.initialBlockH2 ?? false, initialBlockAnticholinergic: c.initialBlockAnticholinergic ?? false,
      expectedPH: c.expectedPH ?? [4, 7], clinicalTip: c.clinicalTip ?? "",
    });
  };

  useEffect(() => {
    if (challengeCompleted && !submitted && activeCase) {
      handleFinish();
      const cs = sessionStorage.getItem("challengeScore");
      if (cs) setLastScore(Number(cs));
    }
  }, [challengeCompleted]);

  useEffect(() => {
    if (isVirtualRoom && submitted) {
      const timer = setTimeout(() => navigate("/"), ROOM_EXIT_DELAY_MS);
      return () => clearTimeout(timer);
    }
  }, [isVirtualRoom, submitted, navigate]);

  if (!activeCase) {
    if (isVirtualRoom) return <div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
    return (
      <SimulatorCasePicker
        slug={SLUG}
        title="Secreção Ácida Gástrica"
        description="Explore as vias de estimulação da célula parietal e os mecanismos de bloqueio farmacológico."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<AdminPromptViewer toolSlug="sim-secrecao-gastrica" toolName="Secreção Gástrica" toolType="simulator" prompt={getNativePrompt("sim-secrecao-gastrica") || ""} />}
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

  return (
    <SimulatorWorkspace
      slug={SLUG}
      simulatorName="Secreção Ácida Gástrica"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      banners={<>
        {examFeedback && (
        <ExamFeedbackOverlay score={examFeedback.score} simulatorSlug={SLUG} caseTitle={examFeedback.caseTitle} examProgress={examProgress!} onProceed={proceedToNext} isFinalActivity={examFeedback.isFinalActivity} />
      )}
        <ExamBanner simulatorSlug={SLUG} caseTitle={activeCase.title} examProgress={examProgress} />
      </>}
      patient={
        <PatientCard name={activeCase.patient.name} age={activeCase.patient.age} weight={activeCase.patient.weight} scenario={activeCase.scenario}
          extra={<div className="space-y-1"><p className="text-sm"><span className="text-muted-foreground">Diagnóstico:</span> <span className="font-medium">{activeCase.patient.diagnosis}</span></p></div>} />
      }
      stage={<>
        <Card>
          <CardHeader><CardTitle className="text-base">Parâmetros Gástricos</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className={`p-3 rounded-lg text-center ${outputs.pH < 2 ? "bg-destructive/10 border border-destructive/30" : "bg-muted"}`}>
                <p className="text-xs text-muted-foreground">pH Gástrico</p>
                <p className={`text-3xl font-bold ${outputs.pH < 2 ? "text-destructive" : outputs.pH >= 4 ? "text-status-ok" : ""}`}>{outputs.pH}</p>
              </div>
              <div className="p-3 rounded-lg text-center bg-muted">
                <p className="text-xs text-muted-foreground">Secreção H⁺</p>
                <p className="text-3xl font-bold">{outputs.hSecretionRate}</p>
                <p className="text-xs text-muted-foreground">mEq/h</p>
              </div>
              <div className="p-3 rounded-lg text-center bg-muted">
                <p className="text-xs text-muted-foreground">Atividade da Bomba</p>
                <p className="text-2xl font-bold">{outputs.pumpActivity}%</p>
              </div>
              <div className="p-3 rounded-lg text-center bg-muted">
                <p className="text-xs text-muted-foreground">Via Dominante</p>
                <p className="text-sm font-bold">
                  {outputs.histamineContrib >= outputs.achContrib && outputs.histamineContrib >= outputs.gastrinContrib ? "Histamina" :
                   outputs.achContrib >= outputs.gastrinContrib ? "ACh" : "Gastrina"}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Contribuição por Via</p>
              {[
                { label: "Histamina (H2 + ECL)", value: outputs.histamineContrib, color: "bg-primary" },
                { label: "Acetilcolina (M3)", value: outputs.achContrib, color: "bg-green-500" },
                { label: "Gastrina (CCK-B)", value: outputs.gastrinContrib, color: "bg-amber-500" },
              ].map((v) => (
                <div key={v.label}>
                  <div className="flex justify-between text-xs mb-1"><span>{v.label}</span><span>{v.value}%</span></div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div className={`h-full ${v.color} rounded-full transition-all`} style={{ width: `${v.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      {history.length > 1 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Evolução Temporal</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={history}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="time" label={{ value: "Tempo (s)", position: "insideBottom", offset: -5 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis label={{ value: "Valor", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                <Legend />
                <Line type="monotone" dataKey="pH" name="pH Gástrico" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="hSecretionRate" name="Secreção H⁺ (mEq/h)" stroke="hsl(var(--destructive))" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-4">
          <p className="text-sm font-semibold mb-1">💡 Dica Clínica</p>
          <p className="text-sm text-muted-foreground">{activeCase.clinicalTip}</p>
        </CardContent>
      </Card>
      </>}
      controls={
        <Card>
          <CardHeader><CardTitle className="text-base">Vias de Estimulação</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Agonistas (Receptores)</p>
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted">
                <div><p className="text-sm font-medium">Histamina (H2)</p><p className="text-xs text-muted-foreground">Via adenilato ciclase → AMPc</p></div>
                <Switch checked={histamine} onCheckedChange={setHistamine} />
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted">
                <div><p className="text-sm font-medium">Acetilcolina (M3)</p><p className="text-xs text-muted-foreground">Via fosfolipase C → Ca²⁺</p></div>
                <Switch checked={acetylcholine} onCheckedChange={setAcetylcholine} />
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted">
                <div><p className="text-sm font-medium">Gastrina (CCK-B)</p><p className="text-xs text-muted-foreground">Direto + via ECL (histamina)</p></div>
                <Switch checked={gastrin} onCheckedChange={setGastrin} />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Bloqueadores Farmacológicos</p>
              <div className="flex items-center justify-between p-3 rounded-lg border border-destructive/20 bg-destructive/5">
                <div><p className="text-sm font-medium">IBP (Omeprazol)</p><p className="text-xs text-muted-foreground">Bloqueio irreversível da H⁺/K⁺-ATPase</p></div>
                <Switch checked={blockPPI} onCheckedChange={setBlockPPI} />
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg border border-destructive/20 bg-destructive/5">
                <div><p className="text-sm font-medium">Anti-H2 (Ranitidina)</p><p className="text-xs text-muted-foreground">Bloqueio competitivo do receptor H2</p></div>
                <Switch checked={blockH2} onCheckedChange={setBlockH2} />
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg border border-destructive/20 bg-destructive/5">
                <div><p className="text-sm font-medium">Anticolinérgico (Pirenzepina)</p><p className="text-xs text-muted-foreground">Bloqueio seletivo M1/M3</p></div>
                <Switch checked={blockAnticholinergic} onCheckedChange={setBlockAnticholinergic} />
              </div>
            </div>

            <div className="flex gap-2">
              <Button onClick={() => setRunning(!running)} className="flex-1">{running ? "⏸ Pausar" : "▶ Iniciar"}</Button>
              <VirtualRoomSubmitButton isVirtualRoom={isVirtualRoom} submitted={submitted} disabled={!running && history.length === 0} onSubmit={handleFinish} fallbackLabel="Finalizar" />
            </div>
          </CardContent>
        </Card>
      }
      challenge={<SimulatorChallengeMode
        challengeSet={getSecrecaoGastricaChallenges()}
        simulatorState={{}}
        onComplete={(score) => { setChallengeCompleted(true); setLastScore(score); }}
      />}
      footer={isVirtualRoom && submitted && (
        <Card className="border-primary/20">
          <CardContent className="pt-4 space-y-2">
            <Button variant="outline" className="w-full" onClick={() => setShowFeedback(!showFeedback)}>
              {showFeedback ? "Ocultar Resultados" : "Mostrar Resultados"}
            </Button>
            {showFeedback && (
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 text-center">
                <p className="text-sm font-semibold">Pontuação: {lastScore}%</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    />
  );
}
