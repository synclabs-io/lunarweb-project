import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "../components/ui";
import { formatDate, statusOf } from "../lib/domain";
import { usePortal } from "../lib/portal";
import type { Status } from "../lib/types";

export function DocumentsPage({ history = false }: { history?: boolean }) {
  const { data, session } = usePortal();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Status | "all">("all");
  if (!data || !session) return null;
  const administrator = session.role === "admin";
  const assignments = data.assignments
    .filter((a) => administrator || a.person === session.person)
    .sort((a, b) => a.due.localeCompare(b.due));
  const signed = assignments.filter((a) => a.signed).length;
  const pending = assignments.filter((a) => !a.signed);
  const visible = history
    ? assignments.filter((a) => a.signed)
    : pending.filter(
        (a) => filter === "all" || statusOf(a, data.today) === filter,
      );
  return (
    <>
      <div className="page-head">
        <h1>
          {history
            ? "История"
            : administrator
              ? "Документы на подпись"
              : "Мои документы"}
        </h1>
        <p className="muted">
          {history
            ? "Подписанные документы по каждой редакции."
            : administrator
              ? "Назначенные сотрудникам документы для подписания администратором."
              : "Документы по охране труда и пожарной безопасности."}
        </p>
      </div>
      {!history && (
        <section
          className="progress"
          aria-label={
            administrator ? "Прогресс подписания" : "Прогресс ознакомления"
          }
        >
          <div className="progress-track">
            <div className="progress-meta">
              <span>
                {administrator
                  ? "Прогресс подписания"
                  : "Прогресс ознакомления"}
              </span>
              <strong>
                {signed} из {assignments.length}
              </strong>
            </div>
            <progress
              className="sr-only"
              value={signed}
              max={assignments.length || 1}
              aria-label="Общий прогресс"
            />
            <div className="progress-rail" aria-hidden="true">
              <div
                style={{
                  transform: `scaleX(${assignments.length ? signed / assignments.length : 0})`,
                }}
              />
            </div>
          </div>
          <button
            className="progress-history"
            onClick={() => navigate("/history")}
          >
            Открыть историю <span className="chevron" aria-hidden="true" />
          </button>
        </section>
      )}
      <section aria-labelledby="list-title">
        <div className="section-head">
          <h2 id="list-title">
            {history
              ? "Завершённые документы"
              : administrator
                ? "Требуют подписания"
                : "Требуют ознакомления"}{" "}
            <small>{visible.length}</small>
          </h2>
          {!history && (
            <div className="tabs" role="group" aria-label="Фильтр документов">
              {(["all", "overdue", "soon"] as const).map((value) => (
                <button
                  key={value}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "all"
                    ? "Все"
                    : value === "overdue"
                      ? "Просрочено"
                      : "Срок скоро"}{" "}
                  <span>
                    {value === "all"
                      ? pending.length
                      : pending.filter((a) => statusOf(a, data.today) === value)
                          .length}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="document-list">
          {!visible.length && (
            <div className="empty">
              <p>
                {history
                  ? "Завершённых ознакомлений пока нет."
                  : "Заданий с таким статусом нет."}
              </p>
              {!history && filter !== "all" && (
                <button className="secondary" onClick={() => setFilter("all")}>
                  Показать все задания
                </button>
              )}
            </div>
          )}
          {visible.map((assignment) => {
            const document = data.documents.find(
              (d) => d.id === assignment.document,
            );
            if (!document) return null;
            return (
              <button
                className="document-row"
                data-status={statusOf(assignment, data.today)}
                key={assignment.id}
                onClick={() =>
                  navigate(`/documents/${assignment.id}`, {
                    state: { from: history ? "/history" : "/documents" },
                  })
                }
              >
                <span className="file-icon" aria-hidden="true">
                  <i />
                </span>
                <span className="doc-info">
                  <span className="doc-type">
                    {document.area} <span>·</span> {document.code}
                  </span>
                  <strong>{document.title}</strong>
                  {administrator && (
                    <span className="doc-type">
                      Сотрудник:{" "}
                      {data.people.find((p) => p.id === assignment.person)
                        ?.name ?? "Не указан"}
                    </span>
                  )}
                  <span className="doc-type">
                    Редакция {assignment.revision}
                  </span>
                </span>
                <span className="doc-date">
                  <span>
                    {assignment.signed ? "Подтверждено" : "Срок ознакомления"}
                  </span>
                  <strong>
                    {formatDate(assignment.signed ?? assignment.due)}
                  </strong>
                </span>
                <Badge assignment={assignment} today={data.today} />
                <span className="row-arrow chevron" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
