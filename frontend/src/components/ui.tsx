import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import * as Select from "@radix-ui/react-select";
import { statusLabels, statusOf } from "../lib/domain";
import type { Assignment } from "../lib/types";

export function Brand() {
  return (
    <div className="brand">
      <img
        className="brand-mark"
        src="/assets/favicon.svg"
        width="42"
        height="42"
        alt="Московский транспорт"
      />
      <span>
        Ознакомление
        <br />с документами
      </span>
    </div>
  );
}
export function Badge({
  assignment,
  today,
}: {
  assignment: Assignment;
  today: string;
}) {
  const status = statusOf(assignment, today);
  return (
    <span className={`badge ${status}`}>
      <i aria-hidden="true" />
      {statusLabels[status]}
    </span>
  );
}
export function CellLabel({ children }: { children: ReactNode }) {
  return (
    <span className="cell-label" aria-hidden="true">
      {children}
    </span>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p
      className={error ? "form-error" : "notice"}
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  );
}
export type Option = { value: string; label: string; detail?: string };
export function SelectField({
  label,
  value,
  options,
  onChange,
  required,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange(value: string): void;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div className="select-field">
      <label id={`${id}-label`} htmlFor={id}>
        {label}
      </label>
      <Select.Root value={value} onValueChange={onChange} required={required}>
        <Select.Trigger
          className="select-trigger"
          id={id}
          aria-labelledby={`${id}-label`}
        >
          <Select.Value
            className="select-value"
            placeholder="Выберите вариант"
          />
          <Select.Icon className="select-icon" aria-hidden="true">
            <i />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            className="select-popup"
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            aria-labelledby={`${id}-label`}
          >
            <Select.ScrollUpButton className="select-scroll select-scroll-up">
              <i />
            </Select.ScrollUpButton>
            <Select.Viewport className="select-options">
              {options.map((option) => (
                <Select.Item
                  className="select-option"
                  value={option.value}
                  key={option.value}
                >
                  <span className="select-option-copy">
                    <Select.ItemText>{option.label}</Select.ItemText>
                    {option.detail && <small>{option.detail}</small>}
                  </span>
                  <Select.ItemIndicator className="select-check" />
                </Select.Item>
              ))}
            </Select.Viewport>
            <Select.ScrollDownButton className="select-scroll">
              <i />
            </Select.ScrollDownButton>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  className = "",
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  className?: string;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}
