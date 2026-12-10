import type { Assignment, Person, Snapshot, Status } from "./types";

export const statusLabels: Record<Status, string> = {
  overdue: "Просрочено",
  soon: "Срок скоро",
  pending: "Ожидает подписи",
  signed: "Подтверждено",
};
export function statusOf(assignment: Assignment, today: string): Status {
  if (assignment.signed) return "signed";
  if (assignment.due < today) return "overdue";
  return (Date.parse(assignment.due) - Date.parse(today)) / 86400000 <= 3
    ? "soon"
    : "pending";
}
export function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Moscow",
  })
    .format(date)
    .replace(/ г\.$/, "");
}
export function formatDateTime(value: string) {
  return `${formatDate(value)}, ${new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }).format(new Date(value))}`;
}
export function recipients(
  state: Snapshot,
  document: string,
  revision: string,
  ids: string[],
): Person[] {
  return state.people.filter(
    (person) =>
      !person.removed &&
      ids.includes(person.id) &&
      !state.assignments.some(
        (a) =>
          a.person === person.id &&
          a.document === document &&
          a.revision === revision,
      ),
  );
}
export function journalCsv(state: Snapshot, assignments: Assignment[]): string {
  const escape = (value: string | number) => {
    const text = String(value);
    return (
      '"' +
      (/^[\s]*[=+\-@\t\r]/.test(text) ? "'" + text : text).replaceAll(
        '"',
        '""',
      ) +
      '"'
    );
  };
  return (
    "\uFEFFСотрудник;Документ;Редакция;Срок;Статус;Дата подтверждения\r\n" +
    assignments
      .map((a) =>
        [
          state.people.find((p) => p.id === a.person)?.name ?? "",
          state.documents.find((d) => d.id === a.document)?.title ?? "",
          a.revision,
          a.due,
          statusLabels[statusOf(a, state.today)],
          a.signed ?? "",
        ]
          .map(escape)
          .join(";"),
      )
      .join("\r\n")
  );
}
export function downloadFile(
  content: string,
  filename: string,
  type = "text/plain;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
