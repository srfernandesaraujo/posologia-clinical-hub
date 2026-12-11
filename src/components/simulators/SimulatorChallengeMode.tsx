import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CheckCircle2, XCircle, Target, BookOpen, Trophy, Play, RotateCcw, Lightbulb, ChevronRight, Eye, AlertTriangle, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import GroupRoleBanner, { type GroupRole, type GroupMemberView } from "@/components/simulators/GroupRoleBanner";
import { groupSync, groupPush, groupClaim, groupPass, type GroupContext } from "@/lib/groupSync";
import JustificationDialog from "@/components/simulators/JustificationDialog";
import AgentPanel from "@/components/simulators/AgentPanel";
import ReactMarkdown from "react-markdown";
import type { ChallengeReview, Justification } from "@/lib/justification";
import { PATIENT_MAX_QUESTIONS_PER_CASE, PATIENT_MAX_REACTIONS_PER_CASE, type PatientContext, type PatientExchange } from "@/lib/patientAgent";
import {
  QUESTIONER_ANSWER_MAX_CHARS, detectQuestionerSignals, isQuestionerAnswerValid, shouldOpenQuestioner,
  type QuestionerExchange, type QuestionerSignal,
} from "@/lib/questioner";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface MCQChallenge {
  type: "mcq";
  question: string;
  context?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  reference?: string;
}

export interface AdjustChallenge {
  type: "adjust";
  question: string;
  context?: string;
  targetParams: Record<string, { min: number; max: number; label: string }>;
  validator: (currentState: Record<string, any>) => { correct: boolean; feedback: string };
  explanation: string;
  reference?: string;
  // Optional MCQ that the student must answer AFTER configuring the simulator.
  // When present, correctness requires BOTH the validator to pass AND the right option.
  options?: string[];
  correctIndex?: number;
}

export type Challenge = MCQChallenge | AdjustChallenge;

export interface ChallengeSet {
  title: string;
  description: string;
  challenges: Challenge[];
}

export interface QuestionResult {
  index: number;
  type: "mcq" | "adjust";
  question: string;
  userAnswer: string;
  correctAnswer: string;
  correct: boolean;
  explanation: string;
  reference?: string;
  /** Time from when this question first appeared to when the answer was confirmed. */
  responseTimeMs?: number;
  /** Raw option indices (when the question has multiple-choice options), for future analysis. */
  selectedOptionIndex?: number;
  correctOptionIndex?: number;
  /** Por que o grupo escolheu isso (só em Sala Virtual): escrito depois de confirmar e antes do resultado. */
  justification?: Justification;
  /** Pergunta do Questionador e resposta do grupo (só em Sala Virtual com o agente ligado). */
  agentExchange?: QuestionerExchange;
  /** Reação do Paciente à decisão do grupo (e a resposta a uma pergunta dele, se houve). */
  patientExchange?: PatientExchange;
  /** Abertura do paciente e a resposta do grupo (gravada no primeiro desafio do caso). */
  patientOpening?: { speech: string; answer?: string; timeMs?: number };
}

type PendingAnswer =
  | { kind: "mcq"; optionIndex: number }
  | { kind: "adjust"; chosenOption?: number };

/** Dados extras de uma resposta: quando foi confirmada e a justificativa do grupo (se houver). */
interface AnswerMeta {
  confirmedAt?: number;
  justification?: Justification;
}

interface SimulatorChallengeModeProps {
  challengeSet: ChallengeSet;
  customChallengeSet?: ChallengeSet | null;
  simulatorState: Record<string, any>;
  onResetForChallenge?: (params: Record<string, number>) => void;
  onComplete?: (score: number, total: number, questionResults?: QuestionResult[]) => void;
  hidden?: boolean;
  /** Dados do caso e do motor para o Paciente reativo (só os simuladores de Farmacoterapia Laboratorial e 4 de Farmacologia Clínica entregam isto). */
  patient?: PatientContext;
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function SimulatorChallengeMode({
  challengeSet: nativeChallengeSet,
  customChallengeSet,
  simulatorState,
  onResetForChallenge,
  onComplete,
  hidden,
  patient,
}: SimulatorChallengeModeProps) {
  const challengeSet = customChallengeSet || nativeChallengeSet;
  const [started, setStarted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [answered, setAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [finished, setFinished] = useState(false);
  const [adjustValidated, setAdjustValidated] = useState(false);
  const questionResultsRef = useRef<QuestionResult[]>([]);
  const startTimeRef = useRef<number>(Date.now());
  const questionShownAtRef = useRef<number>(Date.now());

  // Virtual room detection
  const vrContextRef = useRef<any>(null);
  const [isVR, setIsVR] = useState(false);
  // Revisor (agente de IA) convidado pelo professor nesta sala: só então há justificativa e feedback.
  const [revisorOn, setRevisorOn] = useState(false);
  const [questionadorOn, setQuestionadorOn] = useState(false);
  const [pacienteOn, setPacienteOn] = useState(false);
  const [legacyViewOnly, setViewOnly] = useState(false);
  const [vrSubmitStatus, setVrSubmitStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
  const lastSubmitArgsRef = useRef<{ finalScore: number; total: number } | null>(null);

  // Confirmation dialog before locking an answer (touch-screen safety)
  const [pendingConfirm, setPendingConfirm] = useState<PendingAnswer | null>(null);
  // Segundo modal (só em Sala Virtual): a resposta confirmada espera a justificativa antes de ser registrada.
  const [pendingJustify, setPendingJustify] = useState<(PendingAnswer & { confirmedAt: number }) | null>(null);

  // Revisor (agente de IA, só em Sala Virtual): feedback do percurso ao fim do caso.
  const [review, setReview] = useState<{ status: "idle" | "loading" | "ready"; data?: ChallengeReview }>({ status: "idle" });
  const [reviewOpen, setReviewOpen] = useState(true);

  // Questionador (agente de IA, só em Sala Virtual): uma pergunta depois do resultado, que bloqueia o avanço até o grupo responder.
  const [questioner, setQuestioner] = useState<{ status: "idle" | "loading" | "asking"; question?: string; signals?: QuestionerSignal[]; askedAt?: number }>({ status: "idle" });
  const [questionerAnswer, setQuestionerAnswer] = useState("");
  const questionerOpenedRef = useRef(0);
  const questionerCheckedRef = useRef<number | null>(null);
  const questionerOpenedAtRef = useRef<number | null>(null);

  // Paciente reativo (agente de IA, só em Sala Virtual e só nos simuladores que entregam `patient`): abre o caso, reage às decisões
  // em um balão leve e, às vezes, pergunta algo que o grupo precisa responder.
  const [patientPanel, setPatientPanel] = useState<{ status: "idle" | "loading" | "open"; kind?: "opening" | "reaction"; speech?: string; question?: string; askedAt?: number; blocking?: boolean }>({ status: "idle" });
  const [patientAnswer, setPatientAnswer] = useState("");
  const patientRef = useRef<PatientContext | undefined>(patient);
  patientRef.current = patient;
  const patientOpeningDoneRef = useRef(false);
  const patientOpeningRef = useRef<{ speech: string; answer?: string; timeMs?: number } | null>(null);
  const patientReactionsRef = useRef(0);
  const patientQuestionsRef = useRef(0);
  const patientCheckedRef = useRef<number | null>(null);

  // ── Grupo (Sala Virtual): líder responde, observadores acompanham em tempo real ──
  const [group, setGroup] = useState<GroupContext | null>(null);
  const [groupRole, setGroupRole] = useState<GroupRole | null>(null);
  const [groupView, setGroupView] = useState<{ leaderId: string | null; leaderName: string | null; leaderStale: boolean; members: GroupMemberView[] }>({
    leaderId: null, leaderName: null, leaderStale: false, members: [],
  });
  const [syncReady, setSyncReady] = useState(false);
  const lastSeqRef = useRef(0);
  const finishedNotifiedRef = useRef(false);
  // Observador (ou aluno já listado em outro grupo) não marca nem avança nada.
  const isObserver = groupRole === "observer";
  const viewOnly = legacyViewOnly || isObserver;

  useEffect(() => {
    const raw = sessionStorage.getItem("virtualRoom");
    if (raw) {
      try {
        const ctx = JSON.parse(raw);
        vrContextRef.current = ctx;
        setIsVR(true);
        setRevisorOn(ctx?.agentsConfig?.revisor === true);
        setQuestionadorOn(ctx?.agentsConfig?.questionador === true);
        setPacienteOn(ctx?.agentsConfig?.paciente === true);
        if (ctx?.viewOnly === true) setViewOnly(true);
        if (ctx?.group) {
          setGroup(ctx.group);
          setGroupRole(ctx.group.role);
          setGroupView({ leaderId: ctx.group.leaderId ?? null, leaderName: ctx.group.leaderName ?? null, leaderStale: false, members: ctx.group.members ?? [] });
        }
        // Signal that challenges exist so submitResults can skip
        sessionStorage.setItem("hasChallenges", "true");
      } catch {}
    }
    return () => {
      sessionStorage.removeItem("hasChallenges");
    };
  }, []);

  // Auto-start in virtual room mode
  useEffect(() => {
    if (isVR && !started) {
      setStarted(true);
      startTimeRef.current = Date.now();
    }
  }, [isVR, started]);

  const challenges = challengeSet.challenges;
  const current = challenges[currentIndex];
  const progress = ((currentIndex) / challenges.length) * 100;

  // Marks when the current question first became visible, to measure response time.
  useEffect(() => {
    if (started && !finished) questionShownAtRef.current = Date.now();
  }, [currentIndex, started, finished]);

  // Refs com o valor mais recente para o polling (o intervalo não pode capturar closures velhas).
  const liveRef = useRef({ currentIndex, total: challenges.length, onComplete, onResetForChallenge });
  liveRef.current = { currentIndex, total: challenges.length, onComplete, onResetForChallenge };
  const groupRoleRef = useRef<GroupRole | null>(null);
  groupRoleRef.current = groupRole;

  const applyRemoteState = useCallback((st: any) => {
    lastSeqRef.current = st.seq;
    const live = liveRef.current;
    const idx = typeof st.currentIndex === "number" ? st.currentIndex : 0;
    questionResultsRef.current = Array.isArray(st.results) ? st.results : [];
    if (idx !== live.currentIndex) live.onResetForChallenge?.({});
    setCurrentIndex(idx);
    setScore(st.score ?? 0);
    setAnswered(!!st.answered);
    setIsCorrect(!!st.isCorrect);
    setFeedback(st.feedback || "");
    setAdjustValidated(!!st.adjustValidated);
    setSelectedOption(st.answered ? (st.selectedOption ?? null) : (st.draftOption ?? null));
    if (st.finished) {
      setFinished(true);
      if (!finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        live.onComplete?.(st.score ?? 0, live.total, questionResultsRef.current);
      }
    }
  }, []);

  // Polling do grupo: mantém o papel (líder/observador) e, para observadores, espelha o
  // estado publicado pelo líder. O líder também restaura o próprio progresso ao recarregar.
  useEffect(() => {
    if (!group || group.mode !== "leader") return;
    const ctx = vrContextRef.current;
    if (!ctx?.participantId || !ctx?.activityId) return;
    let cancelled = false;
    let restored = false;
    const tick = async () => {
      const r = await groupSync({ participantId: ctx.participantId, activityId: ctx.activityId, memberId: group.memberId, memberName: group.memberName });
      if (cancelled || !r) return;
      const role: GroupRole = r.leaderId === group.memberId ? "leader" : "observer";
      if (role !== groupRoleRef.current) {
        if (role === "leader") toast.success("Você agora é o líder do grupo.");
        else if (groupRoleRef.current === "leader") toast.info("A liderança foi passada para outro integrante do grupo.");
      }
      setGroupRole(role);
      setGroupView({ leaderId: r.leaderId, leaderName: r.leaderName, leaderStale: r.leaderStale, members: r.members });
      const st = r.state;
      if (st && typeof st.seq === "number" && st.seq > lastSeqRef.current && (role === "observer" || !restored)) {
        applyRemoteState(st);
      }
      if (!restored) { restored = true; setSyncReady(true); }
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => { cancelled = true; clearInterval(id); };
  }, [group, applyRemoteState]);

  // Líder publica o estado do desafio a cada mudança (pergunta, alternativa, resultado).
  useEffect(() => {
    if (!group || groupRole !== "leader" || !syncReady) return;
    const ctx = vrContextRef.current;
    if (!ctx?.participantId || !ctx?.activityId) return;
    lastSeqRef.current += 1;
    groupPush({
      participantId: ctx.participantId,
      activityId: ctx.activityId,
      memberId: group.memberId,
      state: {
        seq: lastSeqRef.current,
        currentIndex,
        answered,
        selectedOption: answered ? selectedOption : null,
        draftOption: answered ? null : (pendingConfirm?.kind === "mcq" ? pendingConfirm.optionIndex : selectedOption),
        isCorrect,
        feedback,
        score,
        finished,
        adjustValidated,
        results: questionResultsRef.current,
      },
    });
  }, [group, groupRole, syncReady, currentIndex, answered, selectedOption, pendingConfirm, isCorrect, feedback, score, finished, adjustValidated]);

  const handleClaimLeadership = useCallback(async () => {
    const ctx = vrContextRef.current;
    if (!group || !ctx) return;
    const r = await groupClaim({ participantId: ctx.participantId, memberId: group.memberId, memberName: group.memberName });
    if (r?.claimed) setGroupRole("leader");
    else toast.info("O líder voltou — a liderança continua com ele.");
  }, [group]);

  const handlePassLeadership = useCallback(async (toMemberId: string) => {
    const ctx = vrContextRef.current;
    if (!group || !ctx) return;
    const r = await groupPass({ participantId: ctx.participantId, memberId: group.memberId, toMemberId });
    if (r) setGroupRole("observer");
    else toast.error("Não foi possível passar a liderança.");
  }, [group]);

  const groupBanner = group && groupRole ? (
    <GroupRoleBanner
      role={groupRole}
      memberId={group.memberId}
      leaderId={groupView.leaderId}
      leaderName={groupView.leaderName}
      leaderStale={groupView.leaderStale}
      members={groupView.members}
      onClaim={handleClaimLeadership}
      onPass={handlePassLeadership}
    />
  ) : null;

  const handleStart = useCallback(() => {
    setStarted(true);
    setCurrentIndex(0);
    setScore(0);
    setFinished(false);
    questionResultsRef.current = [];
    startTimeRef.current = Date.now();
  }, []);

  const handleMCQAnswer = useCallback((optionIndex: number, meta?: AnswerMeta) => {
    if (answered) return;
    const challenge = current as MCQChallenge;
    const correct = optionIndex === challenge.correctIndex;
    setSelectedOption(optionIndex);
    setAnswered(true);
    setIsCorrect(correct);
    setFeedback(challenge.explanation);
    if (correct) setScore((s) => s + 1);

    // Track per-question result
    questionResultsRef.current.push({
      index: currentIndex,
      type: "mcq",
      question: challenge.question,
      userAnswer: challenge.options[optionIndex],
      correctAnswer: challenge.options[challenge.correctIndex],
      correct,
      explanation: challenge.explanation,
      reference: challenge.reference,
      responseTimeMs: (meta?.confirmedAt ?? Date.now()) - questionShownAtRef.current,
      selectedOptionIndex: optionIndex,
      correctOptionIndex: challenge.correctIndex,
      ...(meta?.justification ? { justification: meta.justification } : {}),
    });
  }, [answered, current, currentIndex]);

  const handleAdjustValidate = useCallback((chosenOption?: number, meta?: AnswerMeta) => {
    if (answered) return;
    const challenge = current as AdjustChallenge;
    let result: { correct: boolean; feedback: string };
    
    if (challenge.validator) {
      result = challenge.validator(simulatorState);
    } else {
      const params = challenge.targetParams || {};
      const allInRange = Object.entries(params).every(([key, spec]) => {
        const val = simulatorState[key] ?? simulatorState?.outputs?.[key];
        return val !== undefined && val >= spec.min && val <= spec.max;
      });
      result = allInRange
        ? { correct: true, feedback: "Parâmetros dentro da faixa esperada!" }
        : { correct: false, feedback: "Ajuste os parâmetros para ficarem dentro das faixas indicadas." };
    }

    // Hybrid mode: if challenge has options, require BOTH adjust + correct option
    const hasOptions = Array.isArray(challenge.options) && challenge.options.length > 0;
    let optionCorrect = true;
    let optionFeedback = "";
    if (hasOptions) {
      if (chosenOption === undefined || chosenOption === null) return;
      setSelectedOption(chosenOption);
      optionCorrect = chosenOption === challenge.correctIndex;
      if (!optionCorrect) {
        optionFeedback = `Alternativa incorreta. Resposta correta: ${String.fromCharCode(65 + (challenge.correctIndex ?? 0))}) ${challenge.options![challenge.correctIndex ?? 0]}.`;
      }
    }

    const finalCorrect = result.correct && optionCorrect;
    setAnswered(true);
    setAdjustValidated(true);
    setIsCorrect(finalCorrect);
    const composedFeedback = finalCorrect
      ? challenge.explanation
      : [result.correct ? "" : result.feedback, optionFeedback, challenge.explanation].filter(Boolean).join("\n\n");
    setFeedback(composedFeedback);
    if (finalCorrect) setScore((s) => s + 1);

    const paramsSummary = Object.entries(challenge.targetParams || {}).map(([key, spec]) => {
      const val = simulatorState[key] ?? simulatorState?.outputs?.[key];
      return `${spec.label}: ${val ?? "?"} (faixa: ${spec.min}–${spec.max})`;
    }).join("; ");
    const rangeSummary = Object.entries(challenge.targetParams || {})
      .map(([_, spec]) => `${spec.label}: ${spec.min}–${spec.max}`).join("; ");

    // Many "adjust" challenges validate via a custom validator() (checking
    // selected drugs, doses, lab deltas, etc.) instead of simple targetParams
    // min/max ranges — targetParams is {} for those, so paramsSummary/rangeSummary
    // are both empty. Left as-is, that collapsed userAnswer/correctAnswer to the
    // *identical* "| Alternativa: X" string whenever the MCQ was answered
    // correctly but the adjust portion wasn't — hiding the real reason the
    // question was marked wrong. Fall back to the validator's own feedback
    // message, which already describes the student's specific situation.
    const adjustUserPart = paramsSummary || result.feedback;
    const adjustCorrectPart = rangeSummary || (result.correct ? result.feedback : "Configuração correta conforme o enunciado.");

    const userAnswerStr = hasOptions
      ? `${adjustUserPart} | Alternativa: ${String.fromCharCode(65 + (chosenOption ?? 0))}`
      : adjustUserPart;
    const correctAnswerStr = hasOptions
      ? `${adjustCorrectPart} | Alternativa: ${String.fromCharCode(65 + (challenge.correctIndex ?? 0))}`
      : adjustCorrectPart;

    questionResultsRef.current.push({
      index: currentIndex,
      type: "adjust",
      question: challenge.question,
      userAnswer: userAnswerStr,
      correctAnswer: correctAnswerStr,
      correct: finalCorrect,
      explanation: challenge.explanation,
      reference: challenge.reference,
      responseTimeMs: (meta?.confirmedAt ?? Date.now()) - questionShownAtRef.current,
      selectedOptionIndex: hasOptions ? chosenOption : undefined,
      correctOptionIndex: hasOptions ? challenge.correctIndex : undefined,
      ...(meta?.justification ? { justification: meta.justification } : {}),
    });
  }, [answered, current, simulatorState, currentIndex]);

  // Pede o feedback do Revisor. Roda depois do envio (a function lê a submissão salva) e nunca
  // atrapalha o aluno: se o agente está desligado na sala ou a IA falha, o painel simplesmente não aparece.
  const requestReview = useCallback(async (ctx: { roomId: string; participantId: string; activityId?: string | null }) => {
    // Só quem responde chama o Revisor; observador não envia nada e não aciona a IA.
    if (!revisorOn || groupRole === "observer") return;
    setReview({ status: "loading" });
    setReviewOpen(true);
    try {
      const { data, error } = await supabase.functions.invoke("challenge-reviewer", {
        body: {
          room_id: ctx.roomId,
          participant_id: ctx.participantId,
          activity_id: ctx.activityId || null,
          member_id: group?.memberId ?? null,
        },
      });
      if (error || !data || data.enabled === false || !data.review) {
        if (error) console.error("challenge-reviewer:", error);
        setReview({ status: "idle" });
        return;
      }
      setReview({ status: "ready", data: data.review as ChallengeReview });
    } catch (err) {
      console.error("challenge-reviewer:", err);
      setReview({ status: "idle" });
    }
  }, [group, groupRole, revisorOn]);

  const submitToVirtualRoom = useCallback(async (finalScore: number, total: number) => {
    const ctx = vrContextRef.current;
    if (!ctx) return;

    lastSubmitArgsRef.current = { finalScore, total };
    // A abertura do paciente não pertence a nenhum desafio: vai junto do primeiro.
    if (patientOpeningRef.current && questionResultsRef.current[0]) questionResultsRef.current[0].patientOpening = patientOpeningRef.current;
    setVrSubmitStatus("pending");

    const pctScore = Math.round((finalScore / total) * 100);
    const timeSpent = Math.round((Date.now() - startTimeRef.current) / 1000);

    try {
      const { error } = await supabase.from("room_submissions").insert({
        room_id: ctx.roomId,
        participant_id: ctx.participantId,
        step_index: ctx.activityIndex ?? 0,
        score: pctScore,
        actions: {
          type: "challenge_results",
          questions: questionResultsRef.current,
          summary: { correct: finalScore, total, score: pctScore },
          // Quem enviou dentro do grupo (líder, ou cada integrante no modo "todos respondem").
          ...(group ? { member: { id: group.memberId, name: group.memberName }, groupMode: group.mode } : {}),
        } as any,
        time_spent_seconds: timeSpent,
        activity_id: ctx.activityId || null,
      });
      if (error) throw error;

      // Signal that VR submission was done by challenge mode
      sessionStorage.setItem("challengeSubmitted", "true");
      sessionStorage.setItem("challengeScore", String(pctScore));
      setVrSubmitStatus("success");
      void requestReview(ctx);
    } catch (err) {
      console.error("Error submitting challenge results:", err);
      setVrSubmitStatus("error");
      toast.error("Falha ao enviar seu resultado para o professor. Tente novamente antes de sair desta página.");
    }
  }, [group, requestReview]);

  // Questionador: depois que o resultado do desafio aparece, abre uma pergunta se houver sinal.
  // Qualquer falha (IA, rede, demora) só fecha o painel: o desafio nunca fica preso.
  useEffect(() => {
    if (!answered || !questionadorOn || viewOnly || !isVR) return;
    if (questionerCheckedRef.current === currentIndex) return;
    questionerCheckedRef.current = currentIndex;
    const result = questionResultsRef.current.find((r) => r.index === currentIndex);
    const ctx = vrContextRef.current;
    if (!result || !ctx) return;
    const signals = detectQuestionerSignals({ responseTimeMs: result.responseTimeMs, justificationText: result.justification?.text });
    if (!shouldOpenQuestioner(signals, questionerOpenedRef.current)) return;
    questionerOpenedRef.current += 1;
    questionerOpenedAtRef.current = currentIndex;
    setQuestioner({ status: "loading", signals });
    setQuestionerAnswer("");
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 25000));
    Promise.race([
      supabase.functions.invoke("challenge-questioner", {
        body: {
          room_id: ctx.roomId,
          participant_id: ctx.participantId,
          signals,
          challenge: { question: result.question, userAnswer: result.userAnswer, justification: result.justification?.text ?? "" },
        },
      }),
      timeout,
    ])
      .then(({ data, error }: any) => {
        if (error || !data?.question) {
          if (error) console.error("challenge-questioner:", error);
          setQuestioner({ status: "idle" });
          return;
        }
        setQuestioner({ status: "asking", question: data.question, signals, askedAt: Date.now() });
      })
      .catch((err) => {
        console.error("challenge-questioner:", err);
        setQuestioner({ status: "idle" });
      });
  }, [answered, currentIndex, questionadorOn, viewOnly, isVR]);

  const submitQuestionerAnswer = useCallback(() => {
    if (questioner.status !== "asking" || !questioner.question || !isQuestionerAnswerValid(questionerAnswer)) return;
    const entry = questionResultsRef.current.find((r) => r.index === currentIndex);
    if (entry) {
      entry.agentExchange = {
        question: questioner.question,
        answer: questionerAnswer.replace(/\s+/g, " ").trim(),
        signals: questioner.signals ?? [],
        timeMs: Date.now() - (questioner.askedAt ?? Date.now()),
      };
    }
    setQuestioner({ status: "idle" });
    setQuestionerAnswer("");
  }, [questioner, questionerAnswer, currentIndex]);

  // Paciente: chamada à edge function. Qualquer falha só deixa o paciente em silêncio.
  const callPatient = useCallback(async (mode: "opening" | "reaction", extra: Record<string, unknown> = {}) => {
    const ctx = vrContextRef.current;
    const p = patientRef.current;
    if (!ctx || !p) return null;
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 25000));
    try {
      const { data, error }: any = await Promise.race([
        supabase.functions.invoke("challenge-patient", {
          body: {
            room_id: ctx.roomId,
            participant_id: ctx.participantId,
            mode,
            patient: { name: p.name, age: p.age, sex: p.sex, scenario: p.scenario },
            facts: mode === "reaction" ? p.buildFacts() : [],
            ...extra,
          },
        }),
        timeout,
      ]);
      if (error || !data?.speech) {
        if (error) console.error("challenge-patient:", error);
        return null;
      }
      return { speech: data.speech as string, question: (data.question as string | null) ?? undefined };
    } catch (err) {
      console.error("challenge-patient:", err);
      return null;
    }
  }, []);

  // Abertura: o paciente conta a queixa quando o caso começa.
  useEffect(() => {
    if (!started || !pacienteOn || !patient || viewOnly || !isVR || patientOpeningDoneRef.current) return;
    patientOpeningDoneRef.current = true;
    setPatientPanel({ status: "loading", kind: "opening", blocking: true });
    setPatientAnswer("");
    void callPatient("opening").then((r) => {
      if (!r) { setPatientPanel({ status: "idle" }); return; }
      patientOpeningRef.current = { speech: r.speech };
      setPatientPanel({ status: "open", kind: "opening", speech: r.speech, blocking: true, askedAt: Date.now() });
    });
  }, [started, pacienteOn, patient, viewOnly, isVR, callPatient]);

  // Reação: depois do resultado de um desafio (até 3 por caso). O grupo precisa responder ao paciente para seguir, a menos que o
  // Questionador tenha aberto neste mesmo desafio: aí o paciente só fala, em um balão que não bloqueia.
  useEffect(() => {
    if (!answered || !pacienteOn || !patientRef.current || viewOnly || !isVR) return;
    if (patientCheckedRef.current === currentIndex) return;
    patientCheckedRef.current = currentIndex;
    if (patientReactionsRef.current >= PATIENT_MAX_REACTIONS_PER_CASE) return;
    const result = questionResultsRef.current.find((r) => r.index === currentIndex);
    if (!result) return;
    patientReactionsRef.current += 1;
    const blocking = questionerOpenedAtRef.current !== currentIndex;
    const mayAsk = blocking && patientQuestionsRef.current < PATIENT_MAX_QUESTIONS_PER_CASE;
    setPatientPanel({ status: "loading", kind: "reaction", blocking });
    setPatientAnswer("");
    void callPatient("reaction", {
      choice: { question: result.question, userAnswer: result.userAnswer },
      can_ask: mayAsk,
    }).then((r) => {
      if (!r) { setPatientPanel({ status: "idle" }); return; }
      const entry = questionResultsRef.current.find((q) => q.index === currentIndex);
      if (entry) entry.patientExchange = { speech: r.speech, ...(r.question ? { question: r.question } : {}) };
      if (r.question) patientQuestionsRef.current += 1;
      setPatientPanel({ status: "open", kind: "reaction", speech: r.speech, question: r.question, askedAt: Date.now(), blocking });
    });
  }, [answered, currentIndex, pacienteOn, viewOnly, isVR, callPatient]);

  const submitPatientAnswer = useCallback(() => {
    if (patientPanel.status !== "open" || !patientPanel.blocking || !isQuestionerAnswerValid(patientAnswer)) return;
    const answer = patientAnswer.replace(/\s+/g, " ").trim();
    const timeMs = Date.now() - (patientPanel.askedAt ?? Date.now());
    if (patientPanel.kind === "opening") {
      if (patientOpeningRef.current) patientOpeningRef.current = { ...patientOpeningRef.current, answer, timeMs };
    } else {
      const entry = questionResultsRef.current.find((r) => r.index === currentIndex);
      if (entry?.patientExchange) { entry.patientExchange.answer = answer; entry.patientExchange.timeMs = timeMs; }
    }
    setPatientPanel({ status: "idle" });
    setPatientAnswer("");
  }, [patientPanel, patientAnswer, currentIndex]);

  // Enquanto o paciente espera resposta do grupo (ou ainda está chegando com ela), o avanço fica bloqueado.
  const patientBlocking = patientPanel.status !== "idle" && patientPanel.blocking === true;

  const handleNext = useCallback(() => {
    if (questioner.status !== "idle" || patientBlocking) return;
    const newScore = score;
    if (currentIndex + 1 >= challenges.length) {
      setFinished(true);
      const finalScore = newScore;
      onComplete?.(finalScore, challenges.length, questionResultsRef.current);
      
      if (isVR) {
        submitToVirtualRoom(finalScore, challenges.length);
      }
    } else {
      // Reset simulator params to defaults before next challenge
      onResetForChallenge?.({});
      setCurrentIndex((i) => i + 1);
      setSelectedOption(null);
      setAnswered(false);
      setIsCorrect(false);
      setFeedback("");
      setAdjustValidated(false);
    }
  }, [currentIndex, challenges.length, score, onComplete, isVR, submitToVirtualRoom, onResetForChallenge, questioner.status, patientBlocking]);

  const handleRestart = useCallback(() => {
    setStarted(false);
    setCurrentIndex(0);
    setScore(0);
    setSelectedOption(null);
    setAnswered(false);
    setIsCorrect(false);
    setFeedback("");
    setFinished(false);
    setAdjustValidated(false);
    questionResultsRef.current = [];
    startTimeRef.current = Date.now();
    setReview({ status: "idle" });
    setQuestioner({ status: "idle" });
    questionerOpenedRef.current = 0;
    questionerCheckedRef.current = null;
    questionerOpenedAtRef.current = null;
    setPatientPanel({ status: "idle" });
    patientOpeningDoneRef.current = false;
    patientOpeningRef.current = null;
    patientReactionsRef.current = 0;
    patientQuestionsRef.current = 0;
    patientCheckedRef.current = null;
  }, []);

  if (hidden) return null;

  // ── Not started ──
  if (!started) {
    return (
      <Card className="border-primary/30 bg-gradient-to-br from-primary/5 to-transparent">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Target className="h-5 w-5 text-primary" />
            Modo Desafio
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{challengeSet.description}</p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{challenges.length} desafios</Badge>
            <Badge variant="outline">Múltipla escolha + Ajuste</Badge>
          </div>
          <Button onClick={handleStart} className="w-full gap-2">
            <Play className="h-4 w-4" /> Iniciar Desafio
          </Button>
        </CardContent>
      </Card>
    );
  }

  // ── Finished ──
  if (finished) {
    if (isObserver) {
      const pctObs = Math.round((score / challenges.length) * 100);
      return (
        <Card className="border-primary/30">
          <CardContent className="pt-6 space-y-4 text-center">
            {groupBanner && <div className="text-left">{groupBanner}</div>}
            <Trophy className={`h-10 w-10 mx-auto ${pctObs >= 60 ? "text-yellow-500" : "text-muted-foreground"}`} />
            <h3 className="text-lg font-bold">Desafio do grupo concluído</h3>
            <div className="text-3xl font-bold text-primary">{score}/{challenges.length}</div>
            <p className="text-sm text-muted-foreground">
              O resultado foi enviado ao professor pelo líder{groupView.leaderName ? ` (${groupView.leaderName})` : ""}.
            </p>
          </CardContent>
        </Card>
      );
    }
    if (viewOnly) {
      return (
        <Card className="border-primary/30">
          <CardContent className="pt-6 space-y-3 text-center">
            <Eye className="h-10 w-10 mx-auto text-amber-500" />
            <h3 className="text-lg font-bold">Leitura encerrada</h3>
            <p className="text-sm text-muted-foreground">
              Você revisou todos os desafios em modo somente-leitura. Nenhuma resposta foi registrada.
            </p>
          </CardContent>
        </Card>
      );
    }
    const pct = Math.round((score / challenges.length) * 100);
    const stars = pct >= 90 ? 3 : pct >= 60 ? 2 : pct >= 30 ? 1 : 0;
    return (
      <>
      {review.status !== "idle" && reviewOpen && (
        <AgentPanel
          agent="revisor"
          loading={review.status === "loading"}
          loadingLabel="O Revisor está lendo as decisões e justificativas do grupo…"
          onClose={() => setReviewOpen(false)}
        >
          {review.data && (
            <div className="space-y-4">
              <section>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">O que o grupo fez bem</h4>
                <div className="prose prose-sm max-w-none dark:prose-invert"><ReactMarkdown>{review.data.strengths}</ReactMarkdown></div>
              </section>
              <section>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pontos cegos</h4>
                <div className="prose prose-sm max-w-none dark:prose-invert"><ReactMarkdown>{review.data.blindSpots}</ReactMarkdown></div>
              </section>
              <section>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Para discutir com a turma</h4>
                <div className="prose prose-sm max-w-none dark:prose-invert"><ReactMarkdown>{review.data.discussion}</ReactMarkdown></div>
              </section>
            </div>
          )}
        </AgentPanel>
      )}
      <Card className="border-primary/30">
        <CardContent className="pt-6 space-y-4 text-center">
          <Trophy className={`h-12 w-12 mx-auto ${pct >= 60 ? "text-yellow-500" : "text-muted-foreground"}`} />
          <h3 className="text-xl font-bold">Desafio Concluído!</h3>
          <div className="text-3xl font-bold text-primary">{score}/{challenges.length}</div>
          <p className="text-sm text-muted-foreground">
            {pct >= 90 ? "Excelente! Domínio completo do tema." :
             pct >= 60 ? "Bom desempenho! Revise os pontos que errou." :
             pct >= 30 ? "Razoável. Recomendamos rever o conteúdo." :
             "Precisa de mais estudo. Tente novamente após revisar."}
          </p>
          <div className="flex justify-center gap-1">
            {[1, 2, 3].map((s) => (
              <span key={s} className={`text-2xl ${s <= stars ? "text-yellow-400" : "text-muted-foreground/30"}`}>★</span>
            ))}
          </div>
          {isVR && vrSubmitStatus === "pending" && (
            <p className="text-xs text-muted-foreground flex items-center justify-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Enviando resultado para o professor...
            </p>
          )}
          {isVR && vrSubmitStatus === "success" && (
            <p className="text-xs text-muted-foreground">✅ Resultado enviado para o professor</p>
          )}
          {isVR && vrSubmitStatus === "error" && (
            <div className="space-y-2">
              <p className="text-xs text-destructive flex items-center justify-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" /> Falha ao enviar o resultado. Não feche esta página.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="gap-2"
                onClick={() => {
                  const args = lastSubmitArgsRef.current;
                  if (args) submitToVirtualRoom(args.finalScore, args.total);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Tentar reenviar
              </Button>
            </div>
          )}
          {!isVR && (
            <Button onClick={handleRestart} variant="outline" className="gap-2">
              <RotateCcw className="h-4 w-4" /> Tentar Novamente
            </Button>
          )}
          {review.status !== "idle" && !reviewOpen && (
            <Button variant="outline" size="sm" onClick={() => setReviewOpen(true)}>Rever o feedback do Revisor</Button>
          )}
        </CardContent>
      </Card>
      </>
    );
  }

  // ── Active challenge ──
  return (
    <Card className="border-primary/30">
      {patientPanel.status === "open" && patientPanel.blocking && (
        // Escurece o resto da tela: o paciente espera uma resposta e não pode passar despercebido sobre os gráficos.
        <div className="fixed inset-0 z-30 bg-black/50" aria-hidden="true" />
      )}
      {patientPanel.status !== "idle" && (
        <AgentPanel
          agent="paciente"
          side={patientPanel.blocking ? "center" : "left"}
          loading={patientPanel.status === "loading"}
          loadingLabel="O paciente está pensando…"
          onClose={patientPanel.blocking ? undefined : () => setPatientPanel({ status: "idle" })}
        >
          <div className="space-y-3">
            <p className="leading-relaxed">“{patientPanel.speech}”</p>
            {patientPanel.question && <p className="font-medium leading-relaxed">{patientPanel.question}</p>}
            {patientPanel.blocking && (
              <>
                <Textarea
                  value={patientAnswer}
                  onChange={(e) => setPatientAnswer(e.target.value.slice(0, QUESTIONER_ANSWER_MAX_CHARS * 2))}
                  rows={3}
                  placeholder={patientPanel.question ? "Resposta do grupo ao paciente" : "O que o grupo responde ao paciente?"}
                  aria-label="Resposta do grupo ao paciente"
                />
                <p className="text-xs text-muted-foreground">Respondam ao paciente com as suas palavras para continuar.</p>
                <Button className="w-full" disabled={!isQuestionerAnswerValid(patientAnswer)} onClick={submitPatientAnswer}>
                  Responder ao paciente
                </Button>
              </>
            )}
          </div>
        </AgentPanel>
      )}
      {questioner.status !== "idle" && (
        <AgentPanel
          agent="questionador"
          loading={questioner.status === "loading"}
          loadingLabel="O colega questionador está lendo a decisão do grupo…"
        >
          <div className="space-y-3">
            <p className="leading-relaxed">{questioner.question}</p>
            <Textarea
              value={questionerAnswer}
              onChange={(e) => setQuestionerAnswer(e.target.value.slice(0, QUESTIONER_ANSWER_MAX_CHARS * 2))}
              rows={3}
              placeholder="Resposta do grupo"
              aria-label="Resposta do grupo ao colega questionador"
            />
            <p className="text-xs text-muted-foreground">Não há resposta certa nem nota aqui. Responda para voltar ao desafio.</p>
            <Button className="w-full" disabled={!isQuestionerAnswerValid(questionerAnswer)} onClick={submitQuestionerAnswer}>
              Responder e continuar
            </Button>
          </div>
        </AgentPanel>
      )}
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between mb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Target className="h-4 w-4 text-primary" />
            Desafio {currentIndex + 1}/{challenges.length}
          </CardTitle>
          <Badge variant={current.type === "mcq" ? "default" : "secondary"}>
            {current.type === "mcq" ? "Pergunta" : "Ajuste"}
          </Badge>
        </div>
        <Progress value={progress} className="h-2" />
      </CardHeader>
      <CardContent className="space-y-4">
        {groupBanner}
        {legacyViewOnly && !group && (
          <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-sm flex items-start gap-2">
            <Eye className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-700 dark:text-amber-400">Modo somente-leitura</p>
              <p className="text-muted-foreground text-xs mt-0.5">
                Seu e-mail já está cadastrado em um grupo nesta sala. Você pode explorar o simulador e ler as questões, mas não pode marcar alternativas.
              </p>
            </div>
          </div>
        )}
        {current.context && (
          <div className="p-3 rounded-lg bg-muted/50 border border-border text-sm text-muted-foreground flex items-start gap-2">
            <Lightbulb className="h-4 w-4 text-yellow-500 shrink-0 mt-0.5" />
            {current.context}
          </div>
        )}

        <p className="font-medium text-foreground">{current.question}</p>

        {/* MCQ */}
        {current.type === "mcq" && (
          <div className="space-y-2">
            {(current as MCQChallenge).options.map((opt, i) => {
              const mcq = current as MCQChallenge;
              let optClass = "border hover:border-primary/50 hover:bg-primary/5 cursor-pointer";
              if (answered) {
                if (i === mcq.correctIndex) optClass = "border-green-500 bg-green-500/10";
                else if (i === selectedOption) optClass = "border-destructive bg-destructive/10";
                else optClass = "border opacity-50";
              } else if (isObserver && i === selectedOption) {
                // Observador vê a alternativa que o líder está considerando antes de confirmar.
                optClass = "border-primary bg-primary/10";
              }
              return (
                <button
                  key={i}
                  onClick={() => {
                    if (viewOnly || answered) return;
                    setPendingConfirm({ kind: "mcq", optionIndex: i });
                  }}
                  disabled={answered || viewOnly}
                  className={`w-full text-left p-3 rounded-lg transition-colors text-sm ${optClass} ${viewOnly ? "opacity-60 cursor-not-allowed" : ""}`}
                >
                  <span className="font-medium mr-2">{String.fromCharCode(65 + i)})</span>
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {/* Adjust */}
        {current.type === "adjust" && !answered && (() => {
          const adj = current as AdjustChallenge;
          const hasOptions = Array.isArray(adj.options) && adj.options.length > 0;
          return (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-muted/50 border border-dashed border-primary/30 text-sm">
                <p className="text-primary font-medium mb-1">📐 Instruções:</p>
                <p className="text-muted-foreground">
                  Ajuste os parâmetros do simulador acima {hasOptions ? "e escolha a alternativa que justifica a observação" : "para responder a este desafio"}.
                  {hasOptions ? "" : " Quando estiver pronto, clique em \"Verificar Resposta\"."}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {Object.entries(adj.targetParams).map(([key, spec]) => (
                    <Badge key={key} variant="outline" className="text-xs">{spec.label}: {spec.min}–{spec.max}</Badge>
                  ))}
                </div>
              </div>

              {hasOptions && (
                <div className="space-y-2">
                  {adj.options!.map((opt, i) => {
                    const optClass = selectedOption === i
                      ? "border-primary bg-primary/10"
                      : "border hover:border-primary/50 hover:bg-primary/5 cursor-pointer";
                    return (
                      <button
                        key={i}
                        onClick={() => { if (!viewOnly) setSelectedOption(i); }}
                        disabled={viewOnly}
                        className={`w-full text-left p-3 rounded-lg transition-colors text-sm ${optClass} ${viewOnly ? "opacity-60 cursor-not-allowed" : ""}`}
                      >
                        <span className="font-medium mr-2">{String.fromCharCode(65 + i)})</span>
                        {opt}
                      </button>
                    );
                  })}
                </div>
              )}

              <Button
                onClick={() => {
                  if (viewOnly) return;
                  setPendingConfirm({ kind: "adjust", chosenOption: hasOptions ? (selectedOption ?? undefined) : undefined });
                }}
                disabled={(hasOptions && selectedOption === null) || viewOnly}
                className="w-full gap-2"
              >
                <CheckCircle2 className="h-4 w-4" /> Verificar Resposta
              </Button>
            </div>
          );
        })()}

        {/* View-only navigation: lets the student browse questions without answering */}
        {legacyViewOnly && !isObserver && !answered && (
          <Button
            variant="outline"
            onClick={() => {
              if (currentIndex + 1 >= challenges.length) {
                setFinished(true);
              } else {
                onResetForChallenge?.({});
                setCurrentIndex((i) => i + 1);
                setSelectedOption(null);
              }
            }}
            className="w-full gap-2"
          >
            <ChevronRight className="h-4 w-4" />
            {currentIndex + 1 >= challenges.length ? "Encerrar leitura" : "Próximo desafio (somente leitura)"}
          </Button>
        )}

        {/* Feedback */}
        {answered && (
          <div className={`p-4 rounded-lg border ${isCorrect ? "border-green-500/50 bg-green-500/5" : "border-destructive/50 bg-destructive/5"}`}>
            <div className="flex items-center gap-2 mb-2">
              {isCorrect ? (
                <CheckCircle2 className="h-5 w-5 text-green-500" />
              ) : (
                <XCircle className="h-5 w-5 text-destructive" />
              )}
              <span className="font-semibold text-sm">
                {isCorrect ? "Correto!" : "Incorreto"}
              </span>
            </div>
            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <BookOpen className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
              <p className="leading-relaxed whitespace-pre-line">{feedback}</p>
            </div>
            {current.reference && (
              <p className="text-xs text-muted-foreground mt-2">📚 Ref: {current.reference}</p>
            )}
            {isObserver ? (
              <p className="text-xs text-muted-foreground mt-3 flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Aguardando o líder avançar para a próxima questão…
              </p>
            ) : (
              <Button onClick={handleNext} disabled={questioner.status !== "idle" || patientBlocking} className="w-full mt-3 gap-2">
                {currentIndex + 1 >= challenges.length ? (
                  <><Trophy className="h-4 w-4" /> Ver Resultado</>
                ) : (
                  <><ChevronRight className="h-4 w-4" /> Próximo Desafio</>
                )}
              </Button>
            )}
          </div>
        )}
      </CardContent>

      {/* Confirmation dialog (touch-screen safety) */}
      <AlertDialog open={pendingConfirm !== null} onOpenChange={(o) => { if (!o) setPendingConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar resposta</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingConfirm?.kind === "mcq" && current?.type === "mcq" && (
                <>
                  Você selecionou: <strong>
                    {String.fromCharCode(65 + (pendingConfirm as any).optionIndex)}){" "}
                    {(current as MCQChallenge).options[(pendingConfirm as any).optionIndex]}
                  </strong>
                  <br />
                  Após confirmar, esta alternativa será registrada e não poderá ser alterada.
                </>
              )}
              {pendingConfirm?.kind === "adjust" && (
                <>
                  Confirmar a verificação da sua resposta? Após confirmar, ela será registrada e não poderá ser alterada.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pc = pendingConfirm;
                setPendingConfirm(null);
                if (!pc) return;
                // Em Sala Virtual com o Revisor ou o Questionador ligado, a resposta só é registrada depois da justificativa do grupo.
                if (isVR && (revisorOn || questionadorOn) && !viewOnly) {
                  setPendingJustify({ ...pc, confirmedAt: Date.now() });
                  return;
                }
                if (pc.kind === "mcq") handleMCQAnswer(pc.optionIndex);
                else handleAdjustValidate(pc.chosenOption);
              }}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Justificativa do grupo (Sala Virtual): vem depois de confirmar e antes do resultado */}
      <JustificationDialog
        open={pendingJustify !== null}
        choiceLabel={(() => {
          const pj = pendingJustify;
          if (!pj) return "";
          if (pj.kind === "mcq" && current?.type === "mcq") {
            return `${String.fromCharCode(65 + pj.optionIndex)}) ${(current as MCQChallenge).options[pj.optionIndex]}`;
          }
          if (pj.kind === "adjust" && current?.type === "adjust") {
            const opts = (current as AdjustChallenge).options;
            if (pj.chosenOption !== undefined && opts?.[pj.chosenOption]) {
              return `${String.fromCharCode(65 + pj.chosenOption)}) ${opts[pj.chosenOption]}`;
            }
            return "Configuração do simulador no momento da verificação";
          }
          return "";
        })()}
        hint={current?.type === "adjust" ? "Cite os números do simulador que sustentam a decisão." : "Cite os dados do caso que sustentam a escolha."}
        onBack={() => setPendingJustify(null)}
        onSubmit={(text) => {
          const pj = pendingJustify;
          setPendingJustify(null);
          if (!pj) return;
          const meta: AnswerMeta = {
            confirmedAt: pj.confirmedAt,
            justification: { text, timeMs: Date.now() - pj.confirmedAt },
          };
          if (pj.kind === "mcq") handleMCQAnswer(pj.optionIndex, meta);
          else handleAdjustValidate(pj.chosenOption, meta);
        }}
      />
    </Card>
  );
}
