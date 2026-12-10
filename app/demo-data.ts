export type Role = "employee" | "specialist" | "admin";
export type Person = { id: string; name: string; department: string; position: string; login: string; certificate: boolean; removed?: boolean };
export type Assignment = { id: string; person: string; document: string; revision: number; due: string; signed?: string };
export type DemoData = { today: string; people: Person[]; assignments: Assignment[] };
export type Session = { role: Role; person?: string };

export const accounts = [
  { role: "employee", login: "employee", label: "Сотрудник" },
  { role: "specialist", login: "specialist", label: "Специалист" },
  { role: "admin", login: "admin", label: "Администратор" },
] as const;

export const documents = [
  { id: "fire", code: "ПБ-01", area: "Пожарная безопасность", title: "Инструкция по пожарной безопасности", revisions: [1, 2],
    sections: [
      ["Общие положения", "Сотрудник должен знать расположение ближайших эвакуационных выходов и порядок сообщения о возгорании."],
      ["Действия при обнаружении пожара", "Уведомите ответственного и покиньте опасную зону по обозначенному маршруту. Следуйте указаниям ответственных за эвакуацию."],
      ["Содержание путей эвакуации", "Проходы и выходы должны оставаться свободными. Сообщайте о препятствиях ответственному за участок."],
    ] },
  { id: "safety", code: "ОТ-12", area: "Охрана труда", title: "Инструкция по охране труда на рабочем месте", revisions: [1],
    sections: [
      ["Перед началом работы", "Проверьте состояние рабочего места и сообщите руководителю о повреждениях оборудования."],
      ["Во время работы", "Выполняйте операции в рамках допуска и соблюдайте правила рабочего участка."],
    ] },
  { id: "evacuation", code: "ПБ-05", area: "Пожарная безопасность", title: "Порядок действий при эвакуации", revisions: [1],
    sections: [
      ["Сигнал эвакуации", "Проследуйте по обозначенному маршруту к ближайшему выходу и направляйтесь к месту сбора."],
      ["На месте сбора", "Сообщите ответственному о своём прибытии. Дождитесь дальнейших указаний."],
    ] },
  { id: "ppe", code: "ОТ-08", area: "Охрана труда", title: "Правила применения средств индивидуальной защиты", revisions: [1],
    sections: [
      ["Проверка перед работой", "Убедитесь, что выданные средства защиты подходят для выполняемой работы и не повреждены."],
      ["Замена средств защиты", "Сообщите руководителю о неисправности и получите исправное средство перед продолжением работы."],
    ] },
] as const;

export const demo: DemoData = {
  today: "2026-12-08",
  people: [
    { id: "anna", name: "Анна Петрова", login: "employee", department: "Эксплуатация", position: "Инженер", certificate: true },
    { id: "ivan", name: "Иван Орлов", login: "employee2", department: "Эксплуатация", position: "Техник", certificate: true },
  ],
  assignments: [
    { id: "d1", person: "anna", document: "evacuation", revision: 1, due: "2026-12-07" },
    { id: "d2", person: "anna", document: "fire", revision: 1, due: "2026-12-10" },
    { id: "d3", person: "anna", document: "safety", revision: 1, due: "2026-12-18" },
    { id: "d4", person: "anna", document: "ppe", revision: 1, due: "2026-12-12", signed: "2026-12-02T10:42:00+03:00" },
    { id: "d5", person: "ivan", document: "fire", revision: 1, due: "2026-12-10" },
  ],
};

export function getDocument(id: string) {
  return documents.find((document) => document.id === id)!;
}

export function dateLabel(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow",
  }).format(new Date(date)).replace(/ г\.$/, "");
}

export function timestampLabel(value: string) {
  const time = new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
  }).format(new Date(value));
  return `${dateLabel(value)}, ${time}`;
}

export function statusOf(assignment: Assignment, today: string) {
  if (assignment.signed) return "signed";
  if (assignment.due < today) return "overdue";
  const days = (Date.parse(assignment.due) - Date.parse(today)) / 86_400_000;
  return days <= 3 ? "soon" : "pending";
}

export const statusLabels = {
  overdue: "Просрочено", soon: "Срок скоро", pending: "Ожидает подписи", signed: "Подтверждено",
};
