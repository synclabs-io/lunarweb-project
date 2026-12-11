"use client";

import { useId } from "react";
import { motion } from "motion/react";

type Props = {
  label: string;
  value: string;
  options: { id: string; label: string; count: number }[];
  onChange: (value: string) => void;
};

export function FilterTabs({ label, value, options, onChange }: Props) {
  const indicatorId = useId();

  return <div className="tabs" role="group" aria-label={label}>
    {options.map(({ id, label, count }) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
        {value === id && <motion.span className="tab-indicator" layoutId={indicatorId}
          transition={{ type: "spring", visualDuration: 0.25, bounce: 0 }} aria-hidden="true" />}
        <span className="tab-label">{label} <span className="tab-count">{count}</span></span>
      </button>
    ))}
  </div>;
}
