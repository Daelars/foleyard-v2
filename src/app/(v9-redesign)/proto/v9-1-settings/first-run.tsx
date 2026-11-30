"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings?first-run`.
//
// The library before it has a folder, as the real onboarding has it
// (`onboarding.tsx`): choose a folder, it is validated, the first scan runs.
// Progress reads the scan's own phases (`docs/scanning.md`: discovery,
// reconcile, metadata) and counts, then the library is there.
//
// v8's copy and order in one raised Card: the folder, the sentence, the path,
// Browse, Scan. DotProgress is the bar.

import { useEffect, useState } from "react";
import { Button, Card, DotProgress, Icon, Text, TextField } from "@/components/dotlight";

const PHASES = ["Discovering", "Indexing", "Reading metadata"] as const;
const TOTAL = 1284;
const STEPS = 30;

export function FirstRun({ onDone }: { onDone: () => void }) {
  const [path, setPath] = useState("");
  const [error, setError] = useState(false);
  const [step, setStep] = useState<number | null>(null);

  useEffect(() => {
    if (step === null) return;
    if (step >= STEPS) {
      const timer = window.setTimeout(onDone, 500);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => setStep(step + 1), 90);
    return () => window.clearTimeout(timer);
  }, [step, onDone]);

  const scanning = step !== null;
  const fraction = scanning ? step / STEPS : 0;
  const phase = PHASES[Math.min(PHASES.length - 1, Math.floor(fraction * PHASES.length))];

  return (
    <Card
      variant="raised"
      textured
      className="v8d-tr-first"
      aria-label="Add a library folder"
    >
      <div className="v8d-tr-first__body">
        <span className="v8d-tr-first__icon" aria-hidden>
          <Icon name="folder" size={20} />
        </span>
        <Text as="h1" size="lg" weight="semibold">
          Add your first audio folder
        </Text>

        {scanning ? (
          <div className="v8d-tr-first__scan" role="status">
            <DotProgress
              value={fraction}
              color="blue"
              height={12}
              aria-label="Scanning the folder"
            />
            <div className="v8d-tr-first__meta">
              <Text size="sm" tone="muted">
                {step >= STEPS ? "Your library is ready" : phase}
              </Text>
              <Text mono numeric size="xs" tone="faint">
                {Math.round(fraction * TOTAL)} / {TOTAL}
              </Text>
            </div>
          </div>
        ) : (
          <form
            className="v8d-tr-first__form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!path.trim()) {
                setError(true);
                return;
              }
              setStep(0);
            }}
          >
            <div className="v8d-tr-first__row">
              <TextField
                className="v8d-tr-first__path"
                mono
                value={path}
                placeholder="D:/Sound Library"
                aria-label="Folder"
                aria-invalid={error}
                invalid={error}
                onChange={(event) => {
                  setPath(event.target.value);
                  setError(false);
                }}
              />
              <Button
                type="button"
                variant="soft"
                icon={<Icon name="folder" size={13} />}
                onClick={() => setPath("D:/Sound Library")}
              >
                Browse
              </Button>
            </div>
            {error ? (
              <Text size="sm" className="v8d-tr-first__error">
                Choose a folder first.
              </Text>
            ) : null}
            <div className="v8d-tr-first__actions">
              <Button type="submit" variant="solid">
                Scan
              </Button>
              <Button
                type="button"
                variant="ghost"
                aria-label="Skip adding a folder"
                onClick={onDone}
              >
                Skip
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
