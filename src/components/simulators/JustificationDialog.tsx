import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  JUSTIFICATION_MAX_CHARS,
  JUSTIFICATION_MIN_CHARS,
  isJustificationValid,
  normalizeJustification,
} from "@/lib/justification";

interface JustificationDialogProps {
  open: boolean;
  /** Texto da escolha do grupo (ex.: "B) Reduzir para 40 mg…"), mostrado acima do campo. */
  choiceLabel: string;
  /** Dica opcional (ex.: pedir números do simulador nos desafios de ajuste). */
  hint?: string;
  onSubmit: (text: string) => void;
  /** Volta para a seleção; a resposta ainda não foi registrada nesse ponto. */
  onBack: () => void;
}

/**
 * Segundo modal do desafio: depois de confirmar a alternativa e antes de ver o resultado, o grupo
 * escreve por quê. Não fecha ao clicar fora; só "Voltar" ou "Enviar justificativa".
 */
export default function JustificationDialog({ open, choiceLabel, hint, onSubmit, onBack }: JustificationDialogProps) {
  const [text, setText] = useState("");

  useEffect(() => {
    if (open) setText("");
  }, [open]);

  const size = normalizeJustification(text).length;
  const valid = isJustificationValid(text);

  return (
    <Dialog open={open}>
      <DialogContent
        // Sem botão "X": a saída é "Voltar" ou "Enviar".
        className="sm:max-w-lg [&>button.absolute]:hidden"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Justifique a escolha do grupo</DialogTitle>
          <DialogDescription>
            O resultado aparece depois que vocês enviarem a justificativa.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="text-muted-foreground">Escolha do grupo: </span>
            <strong>{choiceLabel}</strong>
          </div>
          <label htmlFor="justification-text" className="block text-sm font-medium">
            Por que o grupo escolheu isto?
          </label>
          <Textarea
            id="justification-text"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, JUSTIFICATION_MAX_CHARS * 2))}
            rows={4}
            autoFocus
            placeholder={hint ?? "Cite os dados do caso e do simulador que sustentam a decisão."}
          />
          <div className="flex justify-between gap-3 text-xs text-muted-foreground">
            <span>{hint ?? "Cite os dados do caso e do simulador que sustentam a decisão."}</span>
            <span className={size > JUSTIFICATION_MAX_CHARS ? "text-destructive" : valid ? "text-status-ok" : undefined}>
              {size}/{JUSTIFICATION_MAX_CHARS} · mínimo {JUSTIFICATION_MIN_CHARS}
            </span>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onBack}>Voltar</Button>
          <Button disabled={!valid} onClick={() => onSubmit(normalizeJustification(text))}>
            Enviar justificativa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
