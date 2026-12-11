import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ratingFor, type ChallengeReview } from "@/lib/justification";
import { SIGNAL_LABELS } from "@/lib/questioner";
import { BarChart3, DoorOpen, Lock, Crown, ClipboardList, ChevronDown, ChevronUp, FileText, CheckCircle2, XCircle, Eye, Trash2, RotateCcw, Archive } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useFeatureGating } from "@/hooks/useFeatureGating";
import { UpgradeModal } from "@/components/UpgradeModal";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, Legend, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
} from "recharts";
import { GAME_LABELS } from "@/data/virtualRoomGames";
import { computeStudentRisk, riskBadgeProps } from "@/lib/studentRisk";
import { ReasoningTrail, type ReasoningTrailItem } from "@/components/ReasoningTrail";
import {
  computeItemStats, computeWeightedGrade, computeGroupMedianResponseTimes, computeSpeedProfile,
  type RoomSubmissionRow, type SpeedLabel,
} from "@/lib/examPsychometrics";

const SPEED_LABEL_BADGE: Record<Exclude<SpeedLabel, null>, string> = {
  dominio: "⚡ Domínio",
  reflexivo: "🐢 Reflexivo",
  chute: "❓ Possível chute",
  dificuldade: "⚠️ Dificuldade",
};

export const SIMULATOR_LABELS: Record<string, string> = {
  ...GAME_LABELS,
  prm: "PRM",
  antimicrobianos: "Antimicrobianos",
  tdm: "TDM",
  acompanhamento: "Acompanhamento",
  insulina: "Insulina",
  "bomba-infusao": "Bomba de Infusão",
  "desmame-benzo": "Desmame Benzo",
  interacoes: "Interações",
  "prontuario-fhir": "Prontuário FHIR",
  "cadeia-suprimentos": "Cadeia de Suprimentos",
  goniometria: "Goniometria",
  "avaliacao-postural": "Avaliação Postural",
  berg: "Escala de Berg",
  dermatomos: "Dermátomos",
  eletroterapia: "Eletroterapia",
  "forca-muscular": "Força Muscular",
  respiratorio: "Fisio. Respiratória",
  "testes-ortopedicos": "Testes Ortopédicos",
  "avaliacao-nutricional": "Aval. Nutricional",
  disfagia: "Disfagia",
  "necessidades-energeticas": "Nec. Energéticas",
  "nutricao-materno-infantil": "Nutrição M.I.",
  "nutricao-renal": "Nutrição Renal",
  tne: "TNE",
  tnp: "TNP",
  "triagem-nutricional": "Triagem Nutricional",
  "anatomia-endodontia": "Endodontia",
  "anestesiologia-odonto": "Anestesiologia",
  cefalometria: "Cefalometria",
  "cirurgia-exodontia": "Cirurgia/Exodontia",
  "farmacologia-odonto": "Farmacologia Odonto",
  odontograma: "Odontograma",
  periodontograma: "Periodontograma",
  "radiografia-odonto": "Radiografia",
  soap: "SOAP",
  mai: "MAI",
  "cascata-prescricao": "Cascata",
  // Farmacotécnica
  "hlb-emulsoes": "HLB e Emulsões",
  compressao: "Compressão",
  diluicao: "Diluição",
  estabilidade: "Estabilidade",
  granulometria: "Granulometria",
  "liberacao-farmacos": "Liberação de Fármacos",
  reologia: "Reologia",
  "tampao-farmaceutico": "Tampão Farmacêutico",
  // Laboratório Virtual
  "lab-farmacos": "Lab: Fármacos",
  "lab-microbiologia": "Lab: Microbiologia",
  "lab-toxicologia": "Lab: Toxicologia",
  "lab-farmacogenomica": "Lab: Farmacogenômica",
  "lab-estabilidade": "Lab: Estabilidade",
  "lab-controle-qualidade": "Lab: Controle de Qualidade",
  "lab-epidemiologia": "Lab: Epidemiologia",
  "lab-biotecnologia": "Lab: Biotecnologia",
  "lab-simulacao-realistica": "Lab: Simulação Realística",
  "lab-pericia-forense": "Lab: Perícia Forense",
  "lab-modelagem-molecular": "Lab: Modelagem Molecular",
};

const CHART_COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

function PremiumOverlay({ onUpgrade }: { onUpgrade: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/80 backdrop-blur-sm rounded-lg">
      <Lock className="h-10 w-10 text-muted-foreground mb-3" />
      <p className="text-muted-foreground text-center mb-4 max-w-sm px-4">
        Analytics completo é exclusivo do plano <strong>Posologia Premium</strong>.
      </p>
      <Button onClick={onUpgrade}>
        <Crown className="h-4 w-4 mr-2" />Assinar Premium
      </Button>
    </div>
  );
}

/** Expandable participant detail showing decisions + report */
export function ParticipantDetail({ submission, roomSubmissions, isPremium = false, onShowUpgrade, forceOpen = false }: {
  submission: any; roomSubmissions: any[]; isPremium?: boolean; onShowUpgrade?: (feature?: string) => void; forceOpen?: boolean;
}) {
  const [open, setOpen] = useState(forceOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  const actions = submission.actions;

  // Detect format types
  const isChallengeFormat = actions?.type === "challenge_results";
  const isSimDecisions = actions?.type === "simulator_decisions";
  const questions: any[] = isChallengeFormat ? (actions.questions || []) : [];
  const review: ChallengeReview | null = isChallengeFormat ? (actions.review ?? null) : null;
  const challengeSummary = isChallengeFormat ? actions.summary : null;

  // simulator_decisions format
  const simDecisions: any[] = isSimDecisions ? (actions.decisions || []) : [];
  const simSummary = isSimDecisions ? actions.summary : null;

  // Legacy format
  const decisions: any[] = !isChallengeFormat && !isSimDecisions
    ? (Array.isArray(actions) ? actions : actions?.decisions || [])
    : [];
  const report = !isChallengeFormat && !isSimDecisions && !Array.isArray(actions) ? actions?.report : null;

  const hasDetails = questions.length > 0 || decisions.length > 0 || simDecisions.length > 0 || report;
  if (!hasDetails) return null;

  // Comparative analysis
  const otherSubmissions = roomSubmissions.filter((s: any) => s.id !== submission.id);
  const roomAvg = otherSubmissions.length > 0
    ? Math.round(otherSubmissions.reduce((a: number, s: any) => a + s.score, 0) / otherSubmissions.length)
    : null;
  const studentScore = submission.score;

  // Per-question difficulty analysis
  const questionDifficultyMap: Record<number, { total: number; correct: number }> = {};
  roomSubmissions.forEach((s: any) => {
    if (s.actions?.type === "challenge_results" && s.actions.questions) {
      s.actions.questions.forEach((q: any) => {
        if (!questionDifficultyMap[q.index]) questionDifficultyMap[q.index] = { total: 0, correct: 0 };
        questionDifficultyMap[q.index].total += 1;
        if (q.correct) questionDifficultyMap[q.index].correct += 1;
      });
    }
  });

  // Recalibrated item weights, weighted grade (0-10) and speed profile — Premium dossiê.
  const activityIdForStats: string | null = submission.activity_id ?? null;
  const itemStatsMap = isChallengeFormat
    ? computeItemStats(roomSubmissions as RoomSubmissionRow[], activityIdForStats)
    : new Map();
  const weightedGrade = isChallengeFormat ? computeWeightedGrade(questions, itemStatsMap) : null;
  const groupMedians = isChallengeFormat
    ? computeGroupMedianResponseTimes(roomSubmissions as RoomSubmissionRow[], activityIdForStats)
    : new Map();
  const speedProfile = isChallengeFormat ? computeSpeedProfile(questions, groupMedians) : null;
  const activitySampleSize = isChallengeFormat
    ? roomSubmissions.filter((s: any) => s.activity_id === activityIdForStats && s.actions?.type === "challenge_results").length
    : 0;
  const hasReliableDiscrimination = activitySampleSize >= 5;

  // Topic analysis from questions
  const topicStats: Record<string, { correct: number; total: number }> = {};
  questions.forEach((q: any) => {
    const topic = q.type === "mcq" ? "Múltipla Escolha" : "Ajuste de Parâmetros";
    if (!topicStats[topic]) topicStats[topic] = { correct: 0, total: 0 };
    topicStats[topic].total += 1;
    if (q.correct) topicStats[topic].correct += 1;
  });

  // Category analysis for simulator_decisions
  const categoryStats: Record<string, { correct: number; total: number }> = {};
  simDecisions.forEach((d: any) => {
    const cat = d.category || "Geral";
    if (!categoryStats[cat]) categoryStats[cat] = { correct: 0, total: 0 };
    categoryStats[cat].total += 1;
    if (d.correct) categoryStats[cat].correct += 1;
  });

  return (
    <div className="mt-2">
      <Button variant="ghost" size="sm" className="text-xs gap-1 h-7 px-2" onClick={() => setOpen(!open)}>
        <Eye className="h-3 w-3" />
        {open ? "Ocultar detalhes" : "Ver detalhes"}
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </Button>
      {open && (
        <div className="mt-2 space-y-4 animate-in fade-in-0 slide-in-from-top-2">

          {/* ── Comparative Summary ── */}
          {(roomAvg !== null || challengeSummary || simSummary) && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(challengeSummary || simSummary) && (() => {
                const summary = challengeSummary || simSummary;
                const correct = summary.correct ?? summary.correctDecisions ?? 0;
                const total = summary.total ?? summary.totalDecisions ?? 0;
                const score = summary.score ?? 0;
                return (
                  <>
                    <div className="rounded-lg border border-border p-2 text-center">
                      <p className="text-lg font-bold text-primary">{correct}/{total}</p>
                      <p className="text-[10px] text-muted-foreground">Acertos</p>
                    </div>
                    <div className="rounded-lg border border-border p-2 text-center">
                      <p className={`text-lg font-bold ${score >= 80 ? "text-green-600 dark:text-green-400" : score >= 50 ? "text-yellow-600 dark:text-yellow-400" : "text-destructive"}`}>{score}%</p>
                      <p className="text-[10px] text-muted-foreground">Score</p>
                    </div>
                  </>
                );
              })()}
              {roomAvg !== null && (
                <>
                  <div className="rounded-lg border border-border p-2 text-center">
                    <p className="text-lg font-bold text-muted-foreground">{roomAvg}%</p>
                    <p className="text-[10px] text-muted-foreground">Média da Sala</p>
                  </div>
                  <div className="rounded-lg border border-border p-2 text-center">
                    <p className={`text-lg font-bold ${studentScore > roomAvg ? "text-green-600 dark:text-green-400" : studentScore < roomAvg ? "text-destructive" : "text-muted-foreground"}`}>
                      {studentScore > roomAvg ? "+" : ""}{studentScore - roomAvg}%
                    </p>
                    <p className="text-[10px] text-muted-foreground">vs. Sala</p>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── Nota da Prova (ponderada por dificuldade/discriminação) — Premium ── */}
          {isChallengeFormat && weightedGrade && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Nota da Prova (ponderada)</p>
                {isPremium ? (
                  <p className="text-2xl font-bold text-primary">
                    {weightedGrade.grade10.toFixed(1).replace(".", ",")}
                    <span className="text-sm text-muted-foreground font-normal"> / 10</span>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">🔒 Disponível no Premium</p>
                )}
              </div>
              {isPremium ? (
                !hasReliableDiscrimination && (
                  <p className="text-[11px] text-muted-foreground italic max-w-[220px] text-right">
                    Amostra insuficiente ({activitySampleSize} envio{activitySampleSize === 1 ? "" : "s"}) para recalibrar dificuldade/discriminação — pesos neutros (1×) aplicados.
                  </p>
                )
              ) : (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onShowUpgrade?.("Nota ponderada e dossiê da prova")}>
                  Assinar Premium
                </Button>
              )}
            </div>
          )}

          {/* ── Revisor (agente de IA): feedback entregue ao grupo ── */}
          {review && (
            <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Feedback do Revisor (IA) entregue ao grupo</p>
              <div><p className="font-medium">O que o grupo fez bem</p><p className="text-muted-foreground whitespace-pre-line">{review.strengths}</p></div>
              <div><p className="font-medium">Pontos cegos</p><p className="text-muted-foreground whitespace-pre-line">{review.blindSpots}</p></div>
              <div><p className="font-medium">Para discutir com a turma</p><p className="text-muted-foreground whitespace-pre-line">{review.discussion}</p></div>
            </div>
          )}

          {/* ── Per-Question Breakdown (challenge format) ── */}
          {questions.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Questão a Questão ({questions.filter((q: any) => q.correct).length}/{questions.length} acertos)
              </p>
              {questions.map((q: any, i: number) => {
                const difficulty = questionDifficultyMap[q.index];
                const diffPct = difficulty ? Math.round((difficulty.correct / difficulty.total) * 100) : null;
                const diffLabel = diffPct !== null
                  ? (diffPct >= 80 ? "Fácil" : diffPct >= 50 ? "Moderada" : "Difícil")
                  : null;
                const diffColor = diffPct !== null
                  ? (diffPct >= 80 ? "text-green-600 dark:text-green-400" : diffPct >= 50 ? "text-yellow-600 dark:text-yellow-400" : "text-destructive")
                  : "";

                return (
                  <div key={i} className={`rounded-lg p-3 text-xs border ${q.correct ? "border-green-500/30 bg-green-500/5" : "border-destructive/30 bg-destructive/5"}`}>
                    <div className="flex items-start gap-2">
                      {q.correct
                        ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500 mt-0.5 flex-shrink-0" />
                        : <XCircle className="h-3.5 w-3.5 text-destructive mt-0.5 flex-shrink-0" />}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium">Q{q.index + 1}.</span>
                          <Badge variant="outline" className="text-[10px] h-4">{q.type === "mcq" ? "Pergunta" : "Ajuste"}</Badge>
                          {diffLabel && (
                            <Badge variant="outline" className={`text-[10px] h-4 ${diffColor}`}>
                              {diffLabel} {diffPct !== null && `(${diffPct}% acertaram)`}
                            </Badge>
                          )}
                          {isPremium && weightedGrade && (
                            <Badge variant="outline" className="text-[10px] h-4">
                              Peso {weightedGrade.perQuestion[i]?.weight.toFixed(1)}×
                            </Badge>
                          )}
                          {isPremium && speedProfile?.entries[i]?.label && (
                            <Badge variant="outline" className="text-[10px] h-4">
                              {SPEED_LABEL_BADGE[speedProfile.entries[i].label!]}
                            </Badge>
                          )}
                        </div>
                        <p className="text-muted-foreground leading-relaxed">{q.question}</p>
                        <p className="text-muted-foreground">
                          Resposta: <span className={`font-medium ${q.correct ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>{q.userAnswer}</span>
                        </p>
                        {!q.correct && (
                          <p className="text-muted-foreground">
                            Correta: <span className="font-medium text-green-600 dark:text-green-400">{q.correctAnswer}</span>
                          </p>
                        )}
                        {q.explanation && (
                          <p className="text-muted-foreground italic mt-1">💡 {q.explanation}</p>
                        )}
                        {q.reference && (
                          <p className="text-muted-foreground mt-0.5">📚 {q.reference}</p>
                        )}
                        {q.patientOpening?.speech && (
                          <div className="mt-2 rounded-md border border-border bg-background/60 p-2 space-y-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-600 dark:text-teal-400">Paciente (IA) · abertura do caso</span>
                            <p className="text-foreground/80 italic leading-relaxed">“{q.patientOpening.speech}”</p>
                            {q.patientOpening.answer && <p className="text-foreground leading-relaxed whitespace-pre-line">{q.patientOpening.answer}</p>}
                          </div>
                        )}
                        {q.patientExchange?.speech && (
                          <div className="mt-2 rounded-md border border-border bg-background/60 p-2 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-600 dark:text-teal-400">Paciente (IA)</span>
                              {typeof q.patientExchange.timeMs === "number" && (
                                <span className="text-[10px] text-muted-foreground">{Math.round(q.patientExchange.timeMs / 1000)}s para responder</span>
                              )}
                            </div>
                            <p className="text-foreground/80 italic leading-relaxed">“{q.patientExchange.speech}”</p>
                            {q.patientExchange.question && <p className="text-foreground/80 italic leading-relaxed">{q.patientExchange.question}</p>}
                            {q.patientExchange.answer && <p className="text-foreground leading-relaxed whitespace-pre-line">{q.patientExchange.answer}</p>}
                          </div>
                        )}
                        {q.agentExchange?.question && (
                          <div className="mt-2 rounded-md border border-border bg-background/60 p-2 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">Colega questionador (IA)</span>
                              {Array.isArray(q.agentExchange.signals) && q.agentExchange.signals.length > 0 && (
                                <span className="text-[10px] text-muted-foreground">motivo: {q.agentExchange.signals.map((s: string) => (SIGNAL_LABELS as Record<string, string>)[s] ?? s).join(", ")}</span>
                              )}
                              {typeof q.agentExchange.timeMs === "number" && (
                                <span className="text-[10px] text-muted-foreground">{Math.round(q.agentExchange.timeMs / 1000)}s para responder</span>
                              )}
                            </div>
                            <p className="text-foreground/80 italic leading-relaxed">{q.agentExchange.question}</p>
                            <p className="text-foreground leading-relaxed whitespace-pre-line">{q.agentExchange.answer}</p>
                          </div>
                        )}
                        {q.justification?.text && (() => {
                          const rating = ratingFor(review, q.index);
                          return (
                            <div className="mt-2 rounded-md border border-border bg-background/60 p-2 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Justificativa do grupo</span>
                                {rating && (
                                  <Badge variant="outline" className={`text-[10px] h-4 ${rating.quality === "solid" ? "text-green-600 dark:text-green-400" : rating.quality === "partial" ? "text-yellow-600 dark:text-yellow-400" : "text-destructive"}`}>
                                    {rating.quality === "solid" ? "Sólida" : rating.quality === "partial" ? "Parcial" : "Fraca"} (IA)
                                  </Badge>
                                )}
                                {typeof q.justification.timeMs === "number" && (
                                  <span className="text-[10px] text-muted-foreground">{Math.round(q.justification.timeMs / 1000)}s para escrever</span>
                                )}
                              </div>
                              <p className="text-foreground leading-relaxed whitespace-pre-line">{q.justification.text}</p>
                              {rating && (
                                <p className="text-[11px] text-muted-foreground">
                                  {rating.citesCaseData ? "Cita dado do caso" : "Não cita dado do caso"} · {rating.linksToDecision ? "liga o dado à decisão" : "não liga o dado à decisão"} · {rating.considersRisk ? "considera risco" : "não considera risco"}
                                  {rating.note ? ` — ${rating.note}` : ""}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Topic breakdown */}
              {Object.keys(topicStats).length > 0 && (
                <div className="mt-2 rounded-lg border border-border p-3 bg-muted/30">
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Desempenho por Tipo</p>
                  <div className="flex flex-wrap gap-3">
                    {Object.entries(topicStats).map(([topic, stats]) => {
                      const pct = Math.round((stats.correct / stats.total) * 100);
                      return (
                        <div key={topic} className="text-xs">
                          <span className="font-medium">{topic}:</span>{" "}
                          <span className={pct >= 80 ? "text-green-600 dark:text-green-400" : pct >= 50 ? "text-yellow-600 dark:text-yellow-400" : "text-destructive"}>
                            {stats.correct}/{stats.total} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {isPremium && speedProfile?.summary && (
                <p className="text-[11px] text-muted-foreground italic">🕒 {speedProfile.summary}</p>
              )}

              {/* Radar for question performance */}
              {questions.length >= 3 && (
                <div className="mt-2">
                  <ResponsiveContainer width="100%" height={200}>
                    <RadarChart data={questions.map((q: any) => ({
                      label: `Q${q.index + 1}`,
                      acerto: q.correct ? 100 : 0,
                    }))} cx="50%" cy="50%" outerRadius="70%">
                      <PolarGrid stroke="hsl(var(--border))" />
                      <PolarAngleAxis dataKey="label" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                      <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar dataKey="acerto" fill="hsl(var(--primary))" fillOpacity={0.4} stroke="hsl(var(--primary))" strokeWidth={2} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {/* ── Simulator Decisions Format (NEW) ── */}
          {simDecisions.length > 0 && (
            <div className="space-y-3">
              {/* Pedagogical insights */}
              {simSummary && (simSummary.strengths?.length > 0 || simSummary.weaknesses?.length > 0) && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
                  <p className="text-xs font-semibold text-primary uppercase tracking-wide">📊 Análise Pedagógica</p>
                  {simSummary.strengths?.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-green-600 dark:text-green-400">✅ Pontos fortes:</span>{" "}
                      {simSummary.strengths.join(", ")}
                    </p>
                  )}
                  {simSummary.weaknesses?.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-destructive">⚠️ Pontos a melhorar:</span>{" "}
                      {simSummary.weaknesses.join(", ")}
                    </p>
                  )}
                  {simSummary.pedagogicalNote && (
                    <p className="text-xs text-muted-foreground italic">💡 {simSummary.pedagogicalNote}</p>
                  )}
                </div>
              )}

              {/* Category breakdown cards */}
              {Object.keys(categoryStats).length > 1 && (
                <div className="rounded-lg border border-border p-3 bg-muted/30">
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Desempenho por Categoria</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(categoryStats).map(([cat, stats]) => {
                      const pct = Math.round((stats.correct / stats.total) * 100);
                      return (
                        <div key={cat} className="rounded-md border border-border p-2 text-center">
                          <p className={`text-sm font-bold ${pct >= 80 ? "text-green-600 dark:text-green-400" : pct >= 50 ? "text-yellow-600 dark:text-yellow-400" : "text-destructive"}`}>
                            {stats.correct}/{stats.total}
                          </p>
                          <p className="text-[10px] text-muted-foreground">{cat}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Individual decisions */}
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Decisões Clínicas ({simDecisions.filter((d: any) => d.correct).length}/{simDecisions.length} corretas)
              </p>
              <ReasoningTrail
                items={simDecisions.map((d: any): ReasoningTrailItem => ({
                  label: d.label,
                  observation: [
                    `Resposta: ${d.userChoice}`,
                    !d.correct && d.idealChoice ? `Ideal: ${d.idealChoice}` : null,
                    d.explanation,
                  ].filter(Boolean).join(" — "),
                  verdict: d.correct,
                  tag: d.category,
                }))}
              />

              {/* Radar chart for categories */}
              {Object.keys(categoryStats).length >= 3 && (
                <div className="mt-2">
                  <ResponsiveContainer width="100%" height={220}>
                    <RadarChart data={Object.entries(categoryStats).map(([cat, stats]) => ({
                      label: cat.length > 15 ? cat.substring(0, 15) + "…" : cat,
                      acerto: Math.round((stats.correct / stats.total) * 100),
                    }))} cx="50%" cy="50%" outerRadius="70%">
                      <PolarGrid stroke="hsl(var(--border))" />
                      <PolarAngleAxis dataKey="label" tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} />
                      <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar dataKey="acerto" fill="hsl(var(--primary))" fillOpacity={0.4} stroke="hsl(var(--primary))" strokeWidth={2} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {/* ── Legacy decisions format ── */}
          {decisions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Decisões Clínicas</p>
              {decisions.map((d: any, i: number) => (
                <div key={i} className={`rounded-md p-2 text-xs border ${d.correct ? "border-green-500/30 bg-green-500/5" : "border-destructive/30 bg-destructive/5"}`}>
                  <div className="flex items-start gap-1.5">
                    {d.correct
                      ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500 mt-0.5 flex-shrink-0" />
                      : <XCircle className="h-3.5 w-3.5 text-destructive mt-0.5 flex-shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <span className="font-medium">{d.label}</span>
                      <span className="text-muted-foreground ml-1">— {d.userChoice}</span>
                      {!d.correct && <span className="ml-1 text-green-600 dark:text-green-400">(ideal: {d.idealChoice})</span>}
                    </div>
                  </div>
                </div>
              ))}
              {decisions.length >= 3 && (() => {
                const radarData = decisions.map((d: any) => ({
                  label: d.label?.length > 18 ? d.label.substring(0, 18) + "…" : (d.label || "—"),
                  acerto: (d.correct === true || d.correct === "true" || d.correct === 1) ? 100 : 0,
                }));
                const correctCount = radarData.filter(r => r.acerto > 0).length;
                const hasAnyData = correctCount > 0;
                return (
                  <div className="mt-2">
                    <p className="text-[10px] text-muted-foreground text-center mb-1">
                      Acertos: {correctCount}/{decisions.length} decisões
                    </p>
                    <ResponsiveContainer width="100%" height={200}>
                      <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="70%">
                        <PolarGrid stroke="hsl(var(--border))" />
                        <PolarAngleAxis dataKey="label" tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} />
                        <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                        <Radar dataKey="acerto" fill={hasAnyData ? "hsl(var(--primary))" : "hsl(var(--destructive))"} fillOpacity={hasAnyData ? 0.4 : 0.15} stroke={hasAnyData ? "hsl(var(--primary))" : "hsl(var(--destructive))"} strokeWidth={2} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Report section */}
          {report && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                <FileText className="h-3 w-3" /> Mini-Relatório do Aluno
              </p>
              <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2 text-xs">
                {report.hypothesis && (
                  <div>
                    <span className="font-semibold text-foreground">Hipótese:</span>
                    <p className="text-muted-foreground mt-0.5 leading-relaxed">{report.hypothesis}</p>
                  </div>
                )}
                {report.results && (
                  <div>
                    <span className="font-semibold text-foreground">Resultados:</span>
                    <p className="text-muted-foreground mt-0.5 leading-relaxed">{report.results}</p>
                  </div>
                )}
                {report.conclusion && (
                  <div>
                    <span className="font-semibold text-foreground">Conclusão:</span>
                    <p className="text-muted-foreground mt-0.5 leading-relaxed">{report.conclusion}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Analytics() {
  const { user } = useAuth();
  const { isPremium, upgradeOpen, setUpgradeOpen, upgradeFeature, showUpgrade, loading } = useFeatureGating();
  const [expandedRooms, setExpandedRooms] = useState<Set<string>>(new Set());
  const [showTrash, setShowTrash] = useState(false);
  const queryClient = useQueryClient();
  const toggleRoom = (id: string) => {
    setExpandedRooms(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const { data: visits = [] } = useQuery({
    queryKey: ["analytics-visits", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("tool_visits")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data;
    },
  });

  const { data: rooms = [] } = useQuery({
    queryKey: ["analytics-rooms", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("virtual_rooms")
        .select("*")
        .eq("created_by", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const softDeleteRoom = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("virtual_rooms").update({ deleted_at: new Date().toISOString() } as any).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analytics-rooms"] });
      toast.success("Sala movida para a lixeira");
    },
  });

  const restoreRoom = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("virtual_rooms").update({ deleted_at: null } as any).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analytics-rooms"] });
      toast.success("Sala restaurada");
    },
  });

  const permanentDeleteRoom = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("virtual_rooms").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analytics-rooms"] });
      toast.success("Sala excluída permanentemente");
    },
  });

  const deleteParticipant = useMutation({
    mutationFn: async (participantId: string) => {
      // Delete submissions first (no FK cascade configured)
      const { error: subErr } = await supabase.from("room_submissions").delete().eq("participant_id", participantId);
      if (subErr) throw subErr;
      const { error } = await supabase.from("room_participants").delete().eq("id", participantId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analytics-participants"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-submissions"] });
      toast.success("Envio removido");
    },
    onError: (err: any) => toast.error(err.message || "Erro ao remover"),
  });

  const activeRooms = rooms.filter((r: any) => !r.deleted_at);
  const trashedRooms = rooms.filter((r: any) => !!r.deleted_at);
  const displayedRooms = showTrash ? trashedRooms : activeRooms;

  const roomIds = displayedRooms.map((r: any) => r.id);

  const { data: allParticipants = [] } = useQuery({
    queryKey: ["analytics-participants", roomIds],
    enabled: roomIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("room_participants")
        .select("*")
        .in("room_id", roomIds)
        .order("joined_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: allSubmissions = [] } = useQuery({
    queryKey: ["analytics-submissions", roomIds],
    enabled: roomIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("room_submissions")
        .select("*")
        .in("room_id", roomIds)
        .order("submitted_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: allActivities = [] } = useQuery({
    queryKey: ["analytics-activities", roomIds],
    enabled: roomIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("room_activities")
        .select("*, simulator_cases(title)")
        .in("room_id", roomIds)
        .order("position");
      if (error) throw error;
      return data;
    },
  });

  // ── Realtime: auto-refresh when new submissions or participants arrive ──
  const allRoomIds = rooms.map((r: any) => r.id);
  useEffect(() => {
    if (allRoomIds.length === 0) return;

    const channel = supabase
      .channel("analytics-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "room_submissions" },
        (payload) => {
          if (allRoomIds.includes(payload.new.room_id)) {
            queryClient.invalidateQueries({ queryKey: ["analytics-submissions"] });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "room_participants" },
        (payload) => {
          if (allRoomIds.includes(payload.new.room_id)) {
            queryClient.invalidateQueries({ queryKey: ["analytics-participants"] });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [allRoomIds.join(","), queryClient]);

  // ── Risco por aluno (item 05 do roadmap): heurística client-side sobre dados já buscados,
  // agrupando por e-mail quando disponível (participante pode ter entrado em mais de uma sala) ──
  const riskGroups = new Map<string, { name: string; participantIds: string[]; roomIds: Set<string> }>();
  (allParticipants as any[]).forEach((p: any) => {
    const key = (p.participant_email || "").toLowerCase() || `id:${p.id}`;
    const g = riskGroups.get(key) || { name: p.participant_name, participantIds: [] as string[], roomIds: new Set<string>() };
    g.participantIds.push(p.id);
    g.roomIds.add(p.room_id);
    riskGroups.set(key, g);
  });
  const atRiskStudents = Array.from(riskGroups.values())
    .map((g) => ({
      name: g.name,
      roomsCount: g.roomIds.size,
      risk: computeStudentRisk({
        participantIds: g.participantIds,
        roomIds: Array.from(g.roomIds),
        allSubmissions: allSubmissions as any[],
        allActivities: allActivities as any[],
      }),
    }))
    .filter((s) => s.risk.tier !== "none")
    .sort((a, b) => b.risk.flags.length - a.risk.flags.length)
    .slice(0, 8);

  const totalStudents = allParticipants.length;
  const totalSubmissions = allSubmissions.length;
  const avgScore = totalSubmissions > 0
    ? Math.round(allSubmissions.reduce((a: number, s: any) => a + s.score, 0) / totalSubmissions)
    : 0;

  // --- Chart data ---
  const scoreBySimulator = Object.entries(
    allSubmissions.reduce((acc: any, s: any) => {
      const activity = allActivities.find((a: any) => a.id === s.activity_id);
      const room = rooms.find((r: any) => r.id === s.room_id);
      const slug = activity?.simulator_slug || room?.simulator_slug || "outro";
      if (!acc[slug]) acc[slug] = { total: 0, count: 0 };
      acc[slug].total += s.score;
      acc[slug].count += 1;
      return acc;
    }, {} as Record<string, { total: number; count: number }>)
  ).map(([slug, v]: any) => ({
    name: SIMULATOR_LABELS[slug] || slug,
    media: Math.round(v.total / v.count),
  }));

  const studentScores: Record<string, { name: string; total: number; count: number }> = {};
  allSubmissions.forEach((s: any) => {
    const p = allParticipants.find((p: any) => p.id === s.participant_id);
    if (!p) return;
    if (!studentScores[p.id]) studentScores[p.id] = { name: p.participant_name, total: 0, count: 0 };
    studentScores[p.id].total += s.score;
    studentScores[p.id].count += 1;
  });
  const ranking = Object.values(studentScores)
    .map(v => ({ name: v.name, media: Math.round(v.total / v.count) }))
    .sort((a, b) => b.media - a.media)
    .slice(0, 10);

  const submissionsByDay: Record<string, { date: string; score: number; count: number }> = {};
  allSubmissions.forEach((s: any) => {
    const day = new Date(s.submitted_at).toLocaleDateString("pt-BR");
    if (!submissionsByDay[day]) submissionsByDay[day] = { date: day, score: 0, count: 0 };
    submissionsByDay[day].score += s.score;
    submissionsByDay[day].count += 1;
  });
  const temporalData = Object.values(submissionsByDay)
    .map(v => ({ date: v.date, media: Math.round(v.score / v.count) }))
    .reverse();

  const stepScores: Record<number, { total: number; count: number }> = {};
  allSubmissions.forEach((s: any) => {
    const step = s.step_index;
    if (!stepScores[step]) stepScores[step] = { total: 0, count: 0 };
    stepScores[step].total += s.score;
    stepScores[step].count += 1;
  });
  const stepData = Object.entries(stepScores)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([step, v]) => ({ name: `Etapa ${Number(step) + 1}`, acerto: Math.round(v.total / v.count) }));

  const toolUsage: Record<string, number> = {};
  visits.forEach((v: any) => {
    const name = v.tool_name || "Desconhecida";
    toolUsage[name] = (toolUsage[name] || 0) + 1;
  });
  const toolChartData = Object.entries(toolUsage)
    .map(([name, count]) => ({ name, usos: count }))
    .sort((a, b) => b.usos - a.usos);

  const usageByDay: Record<string, number> = {};
  visits.forEach((v: any) => {
    const day = new Date(v.created_at).toLocaleDateString("pt-BR");
    usageByDay[day] = (usageByDay[day] || 0) + 1;
  });
  const usageTimeData = Object.entries(usageByDay)
    .map(([date, count]) => ({ date, usos: count }))
    .reverse();

  const simDistribution = Object.entries(
    (() => {
      const acc: Record<string, number> = {};
      allActivities.forEach((a: any) => {
        const label = SIMULATOR_LABELS[a.simulator_slug] || a.simulator_slug;
        acc[label] = (acc[label] || 0) + 1;
      });
      const roomsWithActivities = new Set(allActivities.map((a: any) => a.room_id));
      rooms.forEach((r: any) => {
        if (!roomsWithActivities.has(r.id) && r.simulator_slug) {
          const label = SIMULATOR_LABELS[r.simulator_slug] || r.simulator_slug;
          acc[label] = (acc[label] || 0) + 1;
        }
      });
      return acc;
    })()
  ).map(([name, value]) => ({ name, value }));

  const handleUpgrade = () => showUpgrade("Analytics completo é exclusivo do plano Premium");

  const getRoomActivities = (roomId: string) => allActivities.filter((a: any) => a.room_id === roomId);

  return (
    <div className="max-w-7xl mx-auto">
      <UpgradeModal open={upgradeOpen} onOpenChange={setUpgradeOpen} feature={upgradeFeature} />

      <div className="flex items-center gap-3 mb-8">
        <BarChart3 className="h-7 w-7 text-primary" />
        <h1 className="text-3xl font-bold">Analytics</h1>
        {!isPremium && !loading && (
          <Badge variant="outline" className="ml-2 text-muted-foreground">
            <Lock className="h-3 w-3 mr-1" />Premium
          </Badge>
        )}
      </div>

      <Tabs defaultValue="rooms" className="space-y-6">
        <TabsList>
          <TabsTrigger value="rooms"><DoorOpen className="h-4 w-4 mr-1" />Salas Virtuais</TabsTrigger>
          <TabsTrigger value="usage"><BarChart3 className="h-4 w-4 mr-1" />Uso de Ferramentas</TabsTrigger>
        </TabsList>

        {/* ===== SALAS VIRTUAIS TAB ===== */}
        <TabsContent value="rooms" className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Card>
              <CardContent className="pt-6 text-center">
            <p className="text-3xl font-bold text-primary">{activeRooms.length}</p>
                <p className="text-sm text-muted-foreground">Salas Criadas</p>
                {trashedRooms.length > 0 && (
                  <p className="text-[10px] text-muted-foreground">({trashedRooms.length} na lixeira)</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{totalStudents}</p>
                <p className="text-sm text-muted-foreground">Participantes</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{totalSubmissions}</p>
                <p className="text-sm text-muted-foreground">Submissões</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{avgScore}%</p>
                <p className="text-sm text-muted-foreground">Score Médio</p>
              </CardContent>
            </Card>
          </div>

          <div className="relative">
            {!isPremium && <PremiumOverlay onUpgrade={handleUpgrade} />}
            <div className={!isPremium ? "pointer-events-none select-none filter blur-sm" : ""}>
              {atRiskStudents.length > 0 && (
                <Card className="mb-6 border-amber-300/60 dark:border-amber-800/60">
                  <CardHeader>
                    <CardTitle className="text-base">Alunos que precisam de atenção</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Sinal derivado de queda de desempenho, atividades não concluídas e tempo de resposta atípico — não é uma nota, é um alerta para revisar antes da prova.
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {atRiskStudents.map((s, i) => {
                      const badge = riskBadgeProps(s.risk.tier);
                      return (
                        <div key={i} className="flex items-center justify-between gap-3 p-2 rounded-md border border-border text-sm">
                          <div className="min-w-0">
                            <p className="font-medium truncate">{s.name}</p>
                            <p className="text-xs text-muted-foreground truncate">{s.risk.flags.join(" · ")}</p>
                          </div>
                          {badge && <Badge className={badge.className}>{badge.label}</Badge>}
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Média por Simulador</CardTitle></CardHeader>
                  <CardContent>
                    {scoreBySimulator.length > 0 ? (
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={scoreBySimulator}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-30} textAnchor="end" height={60} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar dataKey="media" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} name="Média (%)" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Ranking de Alunos (Top 10)</CardTitle></CardHeader>
                  <CardContent>
                    {ranking.length > 0 ? (
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={ranking} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 12 }} />
                          <YAxis dataKey="name" type="category" width={100} tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar dataKey="media" fill="hsl(var(--chart-2))" radius={[0, 4, 4, 0]} name="Média (%)" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Evolução Temporal da Média</CardTitle></CardHeader>
                  <CardContent>
                    {temporalData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={260}>
                        <LineChart data={temporalData}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="media" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 4 }} name="Média (%)" />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Taxa de Acerto por Etapa</CardTitle></CardHeader>
                  <CardContent>
                    {stepData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={stepData}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar dataKey="acerto" fill="hsl(var(--chart-3))" radius={[4, 4, 0, 0]} name="Acerto (%)" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader><CardTitle className="text-base">Distribuição de Salas por Simulador</CardTitle></CardHeader>
                  <CardContent>
                    {simDistribution.length > 0 ? (
                      <ResponsiveContainer width="100%" height={280}>
                        <PieChart>
                          <Pie data={simDistribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label>
                            {simDistribution.map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                          <Legend />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>
              </div>

              {/* Per-Room Detail */}
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-lg">
                    {showTrash ? "Lixeira" : "Detalhes por Sala"}
                  </h3>
                  <div className="flex items-center gap-2">
                    {trashedRooms.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{showTrash ? "Voltar às salas" : "Lixeira"}</span>
                        <Switch checked={showTrash} onCheckedChange={setShowTrash} />
                        {showTrash && <Archive className="h-4 w-4 text-muted-foreground" />}
                      </div>
                    )}
                  </div>
                </div>
                {displayedRooms.length === 0 ? (
                  <Card><CardContent className="py-8 text-center text-muted-foreground">
                    {showTrash ? "Nenhuma sala na lixeira." : "Nenhuma sala virtual criada ainda."}
                  </CardContent></Card>
                ) : (
                  displayedRooms.map((room: any) => {
                    const rParticipants = allParticipants.filter((p: any) => p.room_id === room.id);
                    const rSubmissions = allSubmissions.filter((s: any) => s.room_id === room.id);
                    const rAvg = rSubmissions.length > 0 ? Math.round(rSubmissions.reduce((a: number, s: any) => a + s.score, 0) / rSubmissions.length) : null;
                    const roomActs = getRoomActivities(room.id);
                    const isExam = roomActs.length > 0;
                    const isExpanded = expandedRooms.has(room.id);

                    // Per-room score distribution for mini bar chart
                    const scoreDistribution = rSubmissions.length > 0 ? [
                      { range: "0-39%", count: rSubmissions.filter((s: any) => s.score < 40).length },
                      { range: "40-59%", count: rSubmissions.filter((s: any) => s.score >= 40 && s.score < 60).length },
                      { range: "60-79%", count: rSubmissions.filter((s: any) => s.score >= 60 && s.score < 80).length },
                      { range: "80-100%", count: rSubmissions.filter((s: any) => s.score >= 80).length },
                    ] : [];

                    return (
                      <Card key={room.id} className="overflow-hidden">
                        <CardHeader className="pb-2 cursor-pointer" onClick={() => toggleRoom(room.id)}>
                          <div className="flex items-center justify-between">
                            <CardTitle className="text-base flex items-center gap-2">
                              {room.title}
                              {isExam && (
                                <Badge variant="outline" className="text-xs">
                                  <ClipboardList className="h-3 w-3 mr-1" />Prova · {roomActs.length} atividades
                                </Badge>
                              )}
                              {!isExam && room.simulator_slug && (
                                <Badge variant="outline">{SIMULATOR_LABELS[room.simulator_slug] || room.simulator_slug}</Badge>
                              )}
                            </CardTitle>
                            <div className="flex items-center gap-2">
                              <Badge variant={room.is_active ? "default" : "secondary"}>{room.is_active ? "Ativa" : "Inativa"}</Badge>
                              {showTrash ? (
                                <>
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); restoreRoom.mutate(room.id); }} title="Restaurar">
                                    <RotateCcw className="h-4 w-4 text-primary" />
                                  </Button>
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); permanentDeleteRoom.mutate(room.id); }} title="Excluir permanentemente">
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </>
                              ) : (
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); softDeleteRoom.mutate(room.id); }} title="Mover para lixeira">
                                  <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                                </Button>
                              )}
                              {isExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                            </div>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            PIN: {room.pin} · {rParticipants.length} participantes · {rSubmissions.length} submissões{rAvg !== null ? ` · Média: ${rAvg}%` : ""}
                          </p>
                        </CardHeader>

                        {isExpanded && (
                          <CardContent className="space-y-4 animate-in fade-in-0 slide-in-from-top-2">
                            {/* Activities list for exam rooms */}
                            {isExam && (
                              <div className="flex flex-wrap gap-2">
                                {roomActs.map((act: any, i: number) => {
                                  const actSubs = rSubmissions.filter((s: any) => s.activity_id === act.id);
                                  const actAvg = actSubs.length > 0 ? Math.round(actSubs.reduce((a: number, s: any) => a + s.score, 0) / actSubs.length) : null;
                                  return (
                                    <div key={act.id} className="text-xs border border-border rounded-lg px-3 py-2 bg-muted/30">
                                      <span className="font-medium">{i + 1}. {SIMULATOR_LABELS[act.simulator_slug] || act.simulator_slug}</span>
                                      {act.simulator_cases?.title && (
                                        <span className="text-muted-foreground ml-1">({act.simulator_cases.title})</span>
                                      )}
                                      {actAvg !== null && (
                                        <Badge variant={actAvg >= 80 ? "secondary" : actAvg >= 50 ? "default" : "destructive"} className={`ml-2 text-xs ${actAvg >= 80 ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : ""}`}>
                                          {actAvg}%
                                        </Badge>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Score distribution mini chart */}
                            {scoreDistribution.length > 0 && rSubmissions.length >= 2 && (
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                <div>
                                  <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">Distribuição de Scores</p>
                                  <ResponsiveContainer width="100%" height={140}>
                                    <BarChart data={scoreDistribution}>
                                      <XAxis dataKey="range" tick={{ fontSize: 10 }} />
                                      <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                                      <Tooltip />
                                      <Bar dataKey="count" name="Alunos" radius={[4, 4, 0, 0]}>
                                        {scoreDistribution.map((_, i) => (
                                          <Cell key={i} fill={[
                                            "hsl(var(--destructive))",
                                            "hsl(var(--chart-4))",
                                            "hsl(var(--chart-2))",
                                            "hsl(var(--chart-3))",
                                          ][i]} />
                                        ))}
                                      </Bar>
                                    </BarChart>
                                  </ResponsiveContainer>
                                </div>
                                {/* Score summary stats */}
                                <div className="grid grid-cols-3 gap-2">
                                  <div className="rounded-lg border border-border p-3 text-center">
                                    <p className="text-lg font-bold text-primary">{rAvg ?? 0}%</p>
                                    <p className="text-[10px] text-muted-foreground">Média</p>
                                  </div>
                                  <div className="rounded-lg border border-border p-3 text-center">
                                    <p className="text-lg font-bold text-primary">
                                      {rSubmissions.length > 0 ? Math.max(...rSubmissions.map((s: any) => s.score)) : 0}%
                                    </p>
                                    <p className="text-[10px] text-muted-foreground">Maior</p>
                                  </div>
                                  <div className="rounded-lg border border-border p-3 text-center">
                                    <p className="text-lg font-bold text-primary">
                                      {rSubmissions.length > 0 ? Math.min(...rSubmissions.map((s: any) => s.score)) : 0}%
                                    </p>
                                    <p className="text-[10px] text-muted-foreground">Menor</p>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Participants — only those with submissions */}
                            {(() => {
                              const participantsWithSubs = rParticipants.filter((p: any) =>
                                rSubmissions.some((s: any) => s.participant_id === p.id)
                              );
                              if (participantsWithSubs.length === 0) return null;
                              return (
                              <div className="space-y-2">
                                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Participantes ({participantsWithSubs.length})</p>
                                {participantsWithSubs.map((p: any) => {
                                  const pSubs = rSubmissions.filter((s: any) => s.participant_id === p.id);
                                  const pAvg = pSubs.length > 0 ? Math.round(pSubs.reduce((a: number, s: any) => a + s.score, 0) / pSubs.length) : null;
                                  const pTime = pSubs.reduce((a: number, s: any) => a + (s.time_spent_seconds || 0), 0);
                                  return (
                                    <div key={p.id} className="rounded-lg border border-border p-3">
                                      <div className="flex items-center justify-between">
                                        <div>
                                          <p className="text-sm font-medium">{p.participant_name}</p>
                                          {p.participant_email && <p className="text-xs text-muted-foreground">{p.participant_email}</p>}
                                          {p.is_group && <p className="text-xs text-muted-foreground">Grupo: {(p.group_members as any[] || []).join(", ")}</p>}
                                          <p className="text-xs text-muted-foreground">{new Date(p.joined_at).toLocaleString("pt-BR")}</p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                          {pSubs.length > 0 && pTime > 0 && <span className="text-xs text-muted-foreground">{Math.floor(pTime / 60)}m{pTime % 60}s</span>}
                                          {pAvg !== null && (
                                            <Badge variant={pAvg >= 80 ? "secondary" : pAvg >= 50 ? "default" : "destructive"} className={pAvg >= 80 ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : ""}>
                                              {pAvg}%
                                            </Badge>
                                          )}
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7"
                                            title="Remover este envio"
                                            onClick={() => {
                                              if (confirm(`Remover envio de "${p.participant_name}"? Esta ação não pode ser desfeita.`)) {
                                                deleteParticipant.mutate(p.id);
                                              }
                                            }}
                                          >
                                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                          </Button>
                                        </div>
                                      </div>
                                      {/* Per-activity breakdown for exam rooms */}
                                      {isExam && pSubs.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1">
                                          {roomActs.map((act: any, i: number) => {
                                            const actSub = pSubs.find((s: any) => s.activity_id === act.id);
                                            return (
                                              <span key={act.id} className={`text-xs px-2 py-0.5 rounded-full ${actSub ? (actSub.score >= 80 ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : actSub.score >= 50 ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400") : "bg-muted text-muted-foreground"}`}>
                                                {(SIMULATOR_LABELS[act.simulator_slug] || act.simulator_slug).substring(0, 5)}{i + 1}: {actSub ? `${actSub.score}%` : "—"}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      )}
                                      {/* Detailed submission view */}
                                      {pSubs.map((sub: any) => (
                                        <ParticipantDetail key={sub.id} submission={sub} roomSubmissions={rSubmissions} isPremium={isPremium} onShowUpgrade={showUpgrade} />
                                      ))}
                                    </div>
                                  );
                                })}
                              </div>
                              );
                            })()}
                          </CardContent>
                        )}
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ===== USO DE FERRAMENTAS TAB ===== */}
        <TabsContent value="usage" className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{visits.length}</p>
                <p className="text-sm text-muted-foreground">Total de Usos</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{Object.keys(toolUsage).length}</p>
                <p className="text-sm text-muted-foreground">Ferramentas Utilizadas</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6 text-center">
                <p className="text-3xl font-bold text-primary">{Object.keys(usageByDay).length}</p>
                <p className="text-sm text-muted-foreground">Dias Ativos</p>
              </CardContent>
            </Card>
          </div>

          <div className="relative">
            {!isPremium && <PremiumOverlay onUpgrade={handleUpgrade} />}
            <div className={!isPremium ? "pointer-events-none select-none filter blur-sm" : ""}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Ferramentas Mais Usadas</CardTitle></CardHeader>
                  <CardContent>
                    {toolChartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={toolChartData.slice(0, 10)} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis type="number" tick={{ fontSize: 12 }} />
                          <YAxis dataKey="name" type="category" width={140} tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar dataKey="usos" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} name="Usos" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Uso ao Longo do Tempo</CardTitle></CardHeader>
                  <CardContent>
                    {usageTimeData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={usageTimeData}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="usos" stroke="hsl(var(--chart-2))" strokeWidth={2} dot={{ r: 4 }} name="Usos" />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader><CardTitle className="text-base">Distribuição de Uso por Ferramenta</CardTitle></CardHeader>
                  <CardContent>
                    {toolChartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={300}>
                        <PieChart>
                          <Pie data={toolChartData.slice(0, 8)} dataKey="usos" nameKey="name" cx="50%" cy="50%" outerRadius={100} label>
                            {toolChartData.slice(0, 8).map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                          <Legend />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>}
                  </CardContent>
                </Card>
              </div>

              <div className="mt-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Últimos Acessos ({visits.length})</CardTitle></CardHeader>
                  <CardContent>
                    {visits.length === 0 ? (
                      <p className="text-muted-foreground">Nenhum registro de uso ainda.</p>
                    ) : (
                      <div className="space-y-2 max-h-96 overflow-y-auto">
                        {visits.map((v: any) => (
                          <div key={v.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                            <div>
                              <span className="font-medium">{v.tool_name}</span>
                              <Badge variant="outline" className="ml-2 text-[10px]">{v.tool_category}</Badge>
                            </div>
                            <span className="text-muted-foreground">{new Date(v.created_at).toLocaleString("pt-BR")}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
