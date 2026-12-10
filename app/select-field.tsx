"use client";

import * as Select from "@radix-ui/react-select";
import { useId } from "react";

type Option = { value: string; label: string; detail?: string };

type SelectFieldProps = {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  required?: boolean;
};

export function SelectField({ label, value, options, onChange, required }: SelectFieldProps) {
  const id = useId();

  return (
    <div className="select-field">
      <label id={id + "-label"} htmlFor={id}>{label}</label>
      <Select.Root value={value} onValueChange={onChange} required={required}>
        <Select.Trigger className="select-trigger" id={id} aria-labelledby={id + "-label"}>
          <Select.Value className="select-value" placeholder="Выберите вариант" />
          <Select.Icon aria-hidden="true" className="select-icon"><i /></Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content className="select-popup" position="popper" sideOffset={6} collisionPadding={12}
            aria-labelledby={id + "-label"}>
            <Select.ScrollUpButton className="select-scroll select-scroll-up" aria-hidden="true"><i /></Select.ScrollUpButton>
            <Select.Viewport className="select-options">
              {options.map((option) => (
                <Select.Item className="select-option" key={option.value} value={option.value}>
                  <span className="select-option-copy">
                    <Select.ItemText>{option.label}</Select.ItemText>
                    {option.detail && <small>{option.detail}</small>}
                  </span>
                  <Select.ItemIndicator className="select-check" aria-hidden="true" />
                </Select.Item>
              ))}
            </Select.Viewport>
            <Select.ScrollDownButton className="select-scroll" aria-hidden="true"><i /></Select.ScrollDownButton>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
