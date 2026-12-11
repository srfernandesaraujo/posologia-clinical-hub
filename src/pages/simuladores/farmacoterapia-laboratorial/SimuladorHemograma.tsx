import { ROOM_EXIT_DELAY_MS } from "@/lib/roomExit";
import { useState, useEffect, useCallback, useMemo } from "react";
import { buildSimulatorDecisions, type SimDecision } from "@/lib/buildSimulatorDecisions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ArrowLeft, Sparkles, Loader2, Play, Eye, Droplets, Activity, Heart, ShieldAlert, Thermometer } from "lucide-react";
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
import { getHemogramaChallenges } from "@/data/simulatorChallenges";
import { DRUGS, computeSimulation, formatLab, hbTarget, type HemoCase } from "@/lib/hemograma/engine";
import { BUILT_IN_CASES } from "@/lib/hemograma/cases";

const SLUG = "farmacoterapia-hemograma";
const TICKS = [0, 7, 14, 28, 42, 56];

type ChartRef = { y: number; color?: string; label?: string };
function MiniChart({ title, data, dataKey, color, refs, domain, tooltipProps, name }: {
  title: string; data: any[]; dataKey: string; color: string; refs?: ChartRef[]; domain?: [number | string, number | string]; tooltipProps: any; name?: string;
}) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold">{title}</p>
      <ResponsiveContainer width="100%" height={150}>
        <LineChart data={data} margin={{ top: 4, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis type="number" dataKey="day" domain={[0, 56]} ticks={TICKS} stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 10 }} label={{ value: "Dia", position: "insideBottomRight", offset: -2, fontSize: 10 }} />
          <YAxis domain={domain ?? ["auto", "auto"]} stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 10 }} width={44} />
          <Tooltip {...tooltipProps} labelFormatter={(d: any) => "Dia " + d} />
          {(refs ?? []).map((r, i) => <ReferenceLine key={i} y={r.y} stroke={r.color ?? "hsl(var(--chart-3))"} strokeDasharray="5 5" label={r.label ? { value: r.label, fill: r.color ?? "hsl(var(--chart-3))", fontSize: 9, position: "insideTopRight" } : undefined} />)}
          <Line type="monotone" dataKey={dataKey} name={name ?? title} stroke={color} dot={{ r: 2 }} strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────
export default function SimuladorHemograma() {
  const navigate = useNavigate();
  const location = useLocation();
  const isRoom = location.pathname.startsWith("/sala");
  const { allCases: aiCases, generateCase, isGenerating, deleteCase, updateCase, copyCase, availableTargets, toggleCaseMarketplace } = useSimulatorCases(SLUG, []);
  const { virtualRoomCase, isVirtualRoom, examProgress, examFeedback, proceedToNext, submitResults, submitted } = useVirtualRoomCase(SLUG, BUILT_IN_CASES);

  const [activeCase, setActiveCase] = useState<HemoCase | null>(null);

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
        naturalCourse: cd.naturalCourse,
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
    computeSimulation(selectedDrugs, drugDoses, activeCase?.baseLab ?? BUILT_IN_CASES[0].baseLab, { weight: activeCase?.patient.weight, sex: activeCase?.patient.sex, naturalCourse: activeCase?.naturalCourse }),
    [selectedDrugs, drugDoses, activeCase?.baseLab, activeCase?.patient.weight, activeCase?.patient.sex, activeCase?.naturalCourse]
  );

  const displayTrend = useMemo(() => running ? simulation.trend.slice(0, animStep + 1) : simulation.trend, [running, animStep, simulation.trend]);

  useEffect(() => {
    if (!running) return;
    if (animStep >= simulation.trend.length - 1) { setRunning(false); return; }
    const t = setTimeout(() => setAnimStep(s => s + 1), 250);
    return () => clearTimeout(t);
  }, [running, animStep, simulation.trend.length]);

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
    const hbImproved = simulation.lastLab.hb > (activeCase.baseLab?.hb ?? 10);
    const s = lastScore;
    const decisions: SimDecision[] = [
      { label: "Fármacos selecionados", userChoice: drugNames.join(", ") || "Nenhum", idealChoice: activeCase.expectedDrugs.join(", "), correct: expectedFound === activeCase.expectedDrugs.length, category: "Seleção farmacológica" },
      { label: "Melhora laboratorial", userChoice: `Hb: ${simulation.lastLab.hb}`, idealChoice: "Hb melhorou", correct: hbImproved, category: "Desfecho" },
    ];
    submitResults({ score: s, actions: buildSimulatorDecisions("farmacoterapia-hemograma", decisions) });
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
    naturalCourse: c.naturalCourse,
  });

  if (isVirtualRoom && !activeCase) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  if (!activeCase) {
    return (
      <SimulatorCasePicker
        slug="farmacoterapia-hemograma"
        title="Hemograma e Condutas Hematológicas"
        description="Interprete o hemograma completo e ajuste a farmacoterapia com base nos resultados laboratoriais."
        onBack={() => navigate(isRoom ? "/sala" : "/simuladores")}
        actions={<><ShareToolButton toolSlug="farmacoterapia-hemograma" toolName="Hemograma e Condutas Hematológicas" /><AdminPromptViewer toolSlug="sim-farmacoterapia-hemograma" toolName="Hemograma" toolType="simulator" prompt={getNativePrompt("sim-farmacoterapia-hemograma") || ""} /></>}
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

  const leucColors = ["hsl(var(--chart-1))", "hsl(var(--chart-2))", "hsl(var(--chart-3))", "hsl(var(--chart-4))", "hsl(var(--chart-5))"];
  const activeCaseIndex = BUILT_IN_CASES.findIndex(c => c.title === activeCase.title);
  const tooltipProps = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }, labelStyle: { color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" } };
  const baseRows: [string, string][] = [
    ["Hb", `${activeCase.baseLab.hb} g/dL`], ["Ht", `${activeCase.baseLab.ht}%`], ["VCM", `${activeCase.baseLab.vcm} fL`], ["HCM", `${activeCase.baseLab.hcm} pg`],
    ["CHCM", `${activeCase.baseLab.chcm} g/dL`], ["RDW", `${activeCase.baseLab.rdw}%`], ["Leucócitos", activeCase.baseLab.leucocitos.toLocaleString("pt-BR")],
    ["Neutrófilos", activeCase.baseLab.neutrofilos.toLocaleString("pt-BR")], ["Linfócitos", activeCase.baseLab.linfocitos.toLocaleString("pt-BR")],
    ["Plaquetas", (activeCase.baseLab.plaquetas * 1000).toLocaleString("pt-BR")], ["Reticulócitos", `${activeCase.baseLab.reticulocitos}%`],
    ["Ferritina", `${activeCase.baseLab.ferritina} ng/mL`], ["Ferro", `${activeCase.baseLab.ferro} µg/dL`], ["TIBC", `${activeCase.baseLab.tibc} µg/dL`],
    ["B12", `${activeCase.baseLab.b12} pg/mL`], ["Folato", `${activeCase.baseLab.folato} ng/mL`],
  ];

  return (
    <SimulatorWorkspace
      slug="farmacoterapia-hemograma"
      simulatorName="Hemograma e Condutas Hematológicas"
      caseTitle={activeCase.title}
      difficulty={activeCase.difficulty}
      onBack={isEmbed ? undefined : isVirtualRoom ? () => navigate("/") : () => setActiveCase(null)}
      actions={<ShareToolButton toolSlug="farmacoterapia-hemograma" toolName="Hemograma e Condutas Hematológicas" caseId={activeCase.title} />}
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
        <ShellPanel title="Exames iniciais do caso">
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
        <ShellPanel title="Painel laboratorial no dia 56" icon={<Activity />}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{simulation.labGauges.map(g => <LabValueTile key={g.name} {...g} value={formatLab(g.name, g.value)} />)}</div>
          <p className="mt-2 text-[11px] text-muted-foreground">Valores no último dia da simulação, com a prescrição mantida por 56 dias (transfusões e IgIV são dose única).</p>
        </ShellPanel>

        <ShellPanel title="Tendência laboratorial em 56 dias" aside={running ? <span className="text-[11px] font-semibold text-primary">Simulando…</span> : <span className="text-[11px] text-muted-foreground">Dia 0 = 1 h depois da conduta</span>}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {simulation.flags.showInfection && <MiniChart title="Risco de infecção grave (índice 0–100)" data={displayTrend} dataKey="infeccao" color="hsl(var(--status-crit))" domain={[0, 100]} tooltipProps={tooltipProps} />}
            {simulation.flags.showBleeding && <MiniChart title="Risco de sangramento (índice 0–100)" data={displayTrend} dataKey="sangramento" color="hsl(var(--status-crit))" domain={[0, 100]} tooltipProps={tooltipProps} />}
            {simulation.flags.showNeuro && <MiniChart title="Dano neurológico por B12 (índice 0–100)" data={displayTrend} dataKey="neuro" color="hsl(var(--chart-5))" domain={[0, 100]} tooltipProps={tooltipProps} />}
            <MiniChart title="Hemoglobina (g/dL)" data={displayTrend} dataKey="hb" color="hsl(var(--destructive))" refs={[{ y: hbTarget(activeCase.patient.sex) - (activeCase.patient.sex === "M" ? 0.5 : 1), label: "Ref" }]} tooltipProps={tooltipProps} />
            <MiniChart title="VCM (fL)" data={displayTrend} dataKey="vcm" color="hsl(var(--chart-4))" refs={[{ y: 80, label: "80" }, { y: 100, color: "hsl(var(--chart-5))", label: "100" }]} tooltipProps={tooltipProps} />
            <MiniChart title="Reticulócitos (%)" data={displayTrend} dataKey="reticulocitos" color="hsl(var(--chart-1))" refs={[{ y: 2.5, label: "2,5" }]} tooltipProps={tooltipProps} />
            <MiniChart title="Ferritina (ng/mL)" data={displayTrend} dataKey="ferritina" color="hsl(var(--chart-2))" refs={[{ y: 30, label: "30" }]} tooltipProps={tooltipProps} />
            <MiniChart title="Leucócitos (/mm³)" data={displayTrend} dataKey="leucocitos" color="hsl(var(--chart-2))" refs={[{ y: 4000, label: "4.000" }, { y: 11000, color: "hsl(var(--chart-5))", label: "11.000" }]} tooltipProps={tooltipProps} />
            <MiniChart title="Neutrófilos absolutos (/mm³)" data={displayTrend} dataKey="neutrofilos" color="hsl(var(--chart-3))" refs={[{ y: 500, color: "hsl(var(--status-crit))", label: "500" }, { y: 1500, label: "1.500" }]} tooltipProps={tooltipProps} />
            <MiniChart title="Plaquetas (×10³/mm³)" data={displayTrend} dataKey="plaquetas" color="hsl(var(--chart-5))" refs={[{ y: 20, color: "hsl(var(--status-crit))", label: "20" }, { y: 50, label: "50" }, { y: 150, label: "150" }]} tooltipProps={tooltipProps} />
          </div>
        </ShellPanel>

        <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
          <ShellPanel title="Leucograma diferencial no dia 56">
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={simulation.leucDifferential}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 10 }} />
                <YAxis label={{ value: "/mm³", angle: -90, position: "insideLeft" }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip {...tooltipProps} formatter={(v: any, n: any, p: any) => [`${v.toLocaleString()} (${p.payload.pct}%)`, "Absoluto"]} />
                <Bar dataKey="valor" name="Absoluto" radius={[4, 4, 0, 0]}>
                  {simulation.leucDifferential.map((_, i) => <Cell key={i} fill={leucColors[i % leucColors.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ShellPanel>
          <ShellPanel title="Risco de efeitos adversos (%)" icon={<ShieldAlert />}>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={simulation.sideEffectData} layout="vertical" margin={{ left: 100 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis type="number" domain={[0, 100]} stroke="hsl(var(--muted-foreground))" />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} width={100} />
                <Tooltip {...tooltipProps} />
                <Bar dataKey="risco" name="Risco (%)" radius={[0, 4, 4, 0]}>
                  {simulation.sideEffectData.map((e: any, i: number) => <Cell key={i} fill={e.risco > 30 ? "hsl(var(--status-crit))" : e.risco > 15 ? "hsl(var(--status-warn))" : "hsl(var(--status-ok))"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ShellPanel>
        </div>
      </>}
      controls={
        <ShellPanel title="Prescrição">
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
            {selectedDrugIndices.length < 4 && (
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
              <Play className="h-4 w-4" /> {running ? "Simulando…" : "Simular 56 dias"}
            </Button>
          </div>
        </ShellPanel>
      }
      challenge={
        <SimulatorChallengeMode
          challengeSet={getHemogramaChallenges(activeCaseIndex >= 0 ? activeCaseIndex : undefined)} customChallengeSet={aiChallengeSet}
          patient={{
            name: activeCase.patient.name,
            age: activeCase.patient.age,
            sex: activeCase.patient.sex === "F" ? "feminino" : "masculino",
            scenario: activeCase.scenario,
            // Só o que o motor calculou para a conduta que está na tela: o paciente não pode citar nada fora disto.
            buildFacts: () => {
              const b = activeCase.baseLab; const l = simulation.lastLab;
              const dir = (a: number, z: number) => (z < a ? "cai" : z > a ? "sobe" : "fica igual");
              const prescricao = selectedDrugs.map((d, i) => `${d.name} ${drugDoses[i]} ${d.doseUnit}`).join(" + ");
              const facts = [
                `Conduta montada pelo grupo no simulador: ${prescricao}.`,
                `Exames no início: Hb ${b.hb} g/dL, VCM ${b.vcm} fL, leucócitos ${b.leucocitos}/mm³, neutrófilos ${b.neutrofilos}/mm³, plaquetas ${b.plaquetas} mil/mm³, reticulócitos ${b.reticulocitos}%, ferritina ${b.ferritina} ng/mL.`,
                `Exames projetados no dia 56 com essa conduta: Hb ${l.hb} g/dL, VCM ${l.vcm} fL, leucócitos ${l.leucocitos}/mm³, neutrófilos ${l.neutrofilos}/mm³, plaquetas ${l.plaquetas} mil/mm³, reticulócitos ${l.reticulocitos}%, ferritina ${l.ferritina} ng/mL.`,
                `Em relação ao início, a Hb ${dir(b.hb, l.hb)}, os neutrófilos ${dir(b.neutrofilos, l.neutrofilos)} e as plaquetas ${dir(b.plaquetas, l.plaquetas)}.`,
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
            labGauges: simulation.labGauges,
            leucDifferential: simulation.leucDifferential,
            sideEffectData: simulation.sideEffectData,
            labTrend: simulation.trend,
            lastLab: simulation.lastLab,
            baseLab: activeCase.baseLab,
            weight: activeCase.patient.weight,
            sex: activeCase.patient.sex,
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
