import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Badge, CellLabel, Notice, SelectField } from "../components/ui";
import {
  downloadFile,
  formatDate,
  formatDateTime,
  journalCsv,
  statusLabels,
  statusOf,
} from "../lib/domain";
import { usePortal } from "../lib/portal";

export function JournalPage() {
  const { data } = usePortal();
  const [status, setStatus] = useState("all");
  const [revision, setRevision] = useState("all");
  const [department, setDepartment] = useState("all");
  const location = useLocation();
  if (!data) return null;
  const filtered =
    status !== "all" || revision !== "all" || department !== "all";
  const rows = data.assignments.filter(
    (a) =>
      (status === "all" || statusOf(a, data.today) === status) &&
      (revision === "all" || String(a.revision) === revision) &&
      (department === "all" ||
        data.people.find((p) => p.id === a.person)?.department === department),
  );
  const all = { value: "all", label: "Все" };
  return (
    <>
      <div className="page-head split-head">
        <div>
          <p className="eyebrow">
            <span className="red-line" />
            Кабинет специалиста
          </p>
          <h1>Журнал ознакомлений</h1>
          <p className="muted">
            Контролируйте назначения, сроки и подтверждения сотрудников.
          </p>
        </div>
        <Link
          className="primary inline-flex items-center justify-center"
          to="/assign"
        >
          Новое назначение
        </Link>
      </div>
      {location.state?.notice && <Notice>{location.state.notice}</Notice>}
      <div className="journal-controls">
        <div className="filter-fields">
          <SelectField
            label="Статус"
            value={status}
            onChange={setStatus}
            options={[
              all,
              ...Object.entries(statusLabels).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <SelectField
            label="Редакция"
            value={revision}
            onChange={setRevision}
            options={[
              all,
              ...[...new Set(data.documents.flatMap((d) => d.revisions))].map(
                (r) => ({ value: String(r), label: String(r) }),
              ),
            ]}
          />
          <SelectField
            label="Подразделение"
            value={department}
            onChange={setDepartment}
            options={[
              all,
              ...[
                ...new Set(
                  data.people.map((p) => p.department).filter(Boolean),
                ),
              ].map((d) => ({ value: d, label: d })),
            ]}
          />
        </div>
        <div className="journal-actions">
          {filtered && (
            <button
              className="secondary"
              onClick={() => {
                setStatus("all");
                setRevision("all");
                setDepartment("all");
              }}
            >
              Сбросить фильтры
            </button>
          )}
          <button
            className="secondary"
            disabled={!rows.length}
            onClick={() =>
              downloadFile(
                journalCsv(data, rows),
                "journal.csv",
                "text/csv;charset=utf-8",
              )
            }
          >
            Скачать CSV
          </button>
        </div>
      </div>
      <div className="table-wrap">
        {rows.length ? (
          <table role="table" aria-label="Журнал ознакомлений">
            <thead>
              <tr>
                {[
                  "Сотрудник",
                  "Документ",
                  "Срок",
                  "Статус",
                  "Подтверждение",
                ].map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const person = data.people.find((p) => p.id === a.person);
                const document = data.documents.find(
                  (d) => d.id === a.document,
                );
                return (
                  <tr key={a.id}>
                    <td>
                      <CellLabel>Сотрудник</CellLabel>
                      <strong>{person?.name ?? "Сотрудник недоступен"}</strong>
                      <small>{person?.department}</small>
                      {person?.removed && <small>Учётная запись удалена</small>}
                    </td>
                    <td>
                      <CellLabel>Документ</CellLabel>
                      {document?.title ?? "Документ недоступен"}
                      <small>Редакция {a.revision}</small>
                    </td>
                    <td>
                      <CellLabel>Срок</CellLabel>
                      {formatDate(a.due)}
                    </td>
                    <td>
                      <CellLabel>Статус</CellLabel>
                      <Badge assignment={a} today={data.today} />
                    </td>
                    <td>
                      <CellLabel>Подтверждение</CellLabel>
                      {a.signed ? formatDateTime(a.signed) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="empty" role="status">
            <p>
              {filtered
                ? "По выбранным фильтрам назначений нет."
                : "Назначений пока нет."}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
