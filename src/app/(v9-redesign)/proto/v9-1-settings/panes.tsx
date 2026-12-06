"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: the command palette (Ctrl+K),
// rebuilt from dotlight's Card, TextField, List and Kbd.

import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardBody, Divider, Icon, Kbd, List, ListItem, TextField } from "@/components/dotlight";

export type Command = { id: string; name: string; kbd?: string; run: () => void };

export function CommandPalette({
  commands,
  onClose,
}: {
  commands: Command[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? commands.filter((command) => command.name.toLowerCase().includes(needle))
      : commands;
  }, [commands, query]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  return (
    <div
      className="v8d-scrim v8d-scrim--top"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <Card
        variant="raised"
        className="v8d-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Commands"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            setIndex((current) => Math.min(shown.length - 1, current + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setIndex((current) => Math.max(0, current - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            run(shown[index]);
          }
        }}
      >
        <div className="v8d-palette__search">
          <TextField
            ref={input}
            value={query}
            placeholder="Type a command"
            aria-label="Type a command"
            icon={<Icon name="search" />}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
          />
        </div>
        <Divider />
        <CardBody className="v8d-palette__list">
          <List aria-label="Commands">
            {shown.map((command, position) => (
              <ListItem
                key={command.id}
                className={position === index ? "is-focus" : undefined}
                label={command.name}
                trailing={command.kbd ? <Kbd>{command.kbd}</Kbd> : undefined}
                onClick={() => run(command)}
              />
            ))}
          </List>
        </CardBody>
      </Card>
    </div>
  );
}
