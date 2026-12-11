import type { ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

// Painel flutuante dos agentes de IA (mesmo gesto visual do Oráculo, com identidade própria
// para o aluno não confundir os dois). A Fase 1 só usa o Revisor; Questionador e Paciente
// entram nas fases seguintes reaproveitando este painel.

export type AgentKind = "revisor" | "questionador" | "paciente";

const AGENTS: Record<AgentKind, { letter: string; name: string; role: string; avatar: string; header: string; title: string }> = {
  revisor: {
    letter: "R", name: "Revisor", role: "feedback do percurso",
    avatar: "bg-indigo-700 text-white",
    header: "bg-indigo-50 dark:bg-indigo-950/40",
    title: "text-indigo-900 dark:text-indigo-100",
  },
  questionador: {
    letter: "Q", name: "Colega questionador", role: "sem certo ou errado",
    avatar: "bg-amber-700 text-white",
    header: "bg-amber-50 dark:bg-amber-950/40",
    title: "text-amber-900 dark:text-amber-100",
  },
  paciente: {
    letter: "P", name: "Paciente", role: "do caso",
    avatar: "bg-teal-700 text-white",
    header: "bg-teal-50 dark:bg-teal-950/40",
    title: "text-teal-900 dark:text-teal-100",
  },
};

interface AgentPanelProps {
  agent: AgentKind;
  loading?: boolean;
  loadingLabel?: string;
  onClose?: () => void;
  /** Lado da tela: o Paciente fica à esquerda para não cobrir o painel do Questionador. */
  side?: "left" | "right" | "center";
  children?: ReactNode;
}

export default function AgentPanel({ agent, loading, loadingLabel, onClose, side = "right", children }: AgentPanelProps) {
  const a = AGENTS[agent];
  return (
    <aside
      role="complementary"
      aria-label={`${a.name} (IA)`}
      className={cn("fixed bottom-24 z-40 flex max-h-[70vh] w-[min(92vw,400px)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl", side === "left" ? "left-4" : side === "center" ? "left-1/2 -translate-x-1/2" : "right-4")}
    >
      <header className={cn("flex items-center gap-3 border-b border-border px-4 py-3", a.header)}>
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold", a.avatar)} aria-hidden="true">
          {a.letter}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-sm font-semibold", a.title)}>{a.name}</p>
          <p className="truncate text-xs text-muted-foreground">IA · {a.role}</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-background/60 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </header>
      <div className="overflow-y-auto px-4 py-4 text-sm">
        {loading ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {loadingLabel ?? "Pensando…"}
          </p>
        ) : (
          children
        )}
      </div>
    </aside>
  );
}
