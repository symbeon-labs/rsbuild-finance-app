"use client";

import { useEffect, useState } from "react";
import { formatDatePtBr, maskPtBrDate, parsePtBrDate } from "@/lib/date-format";

interface DateFieldProps {
  value: string;
  onChange: (isoDate: string) => void;
  label: string;
  id?: string;
}

/** Campo de data em pt-BR (dd/mm/aaaa). O valor emitido continua ISO (yyyy-mm-dd). */
export function DateField({ value, onChange, label, id }: DateFieldProps) {
  const [text, setText] = useState(value ? formatDatePtBr(value) : "");

  useEffect(() => {
    setText(value ? formatDatePtBr(value) : "");
  }, [value]);

  return (
    <input
      id={id}
      className="rs-date-field"
      inputMode="numeric"
      autoComplete="off"
      placeholder="dd/mm/aaaa"
      aria-label={label}
      title={label}
      value={text === "—" ? "" : text}
      onChange={(event) => {
        const masked = maskPtBrDate(event.target.value);
        setText(masked);
        if (!masked) {
          onChange("");
          return;
        }
        const iso = parsePtBrDate(masked);
        if (iso) onChange(iso);
      }}
    />
  );
}
