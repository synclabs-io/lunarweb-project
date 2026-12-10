import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Notice, SelectField } from "../components/ui";
import { recipients } from "../lib/domain";
import { errorMessage, usePortal } from "../lib/portal";

export function AssignPage() {
  const { data, mutate } = usePortal();
  const navigate = useNavigate();
  const [document, setDocument] = useState(data?.documents[0]?.id ?? "");
  const [revision, setRevision] = useState(
    data?.documents[0]?.revisions[0] ?? "1",
  );
  const [mode, setMode] = useState("person");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const people = data.people.filter((p) => !p.removed);
  const current = data.documents.find((d) => d.id === document);
  const assigned = new Set(
    data.assignments
      .filter((a) => a.document === document && a.revision === revision)
      .map((a) => a.person),
  );
  const ids = people
    .filter((p) =>
      mode === "person"
        ? selected.includes(p.id)
        : (mode === "department" ? p.department : p.position) === group,
    )
    .map((p) => p.id);
  const eligible = recipients(data, document, revision, ids);
  const groups = [
    ...new Set(
      people
        .map((p) => (mode === "department" ? p.department : p.position))
        .filter(Boolean),
    ),
  ];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const due = String(new FormData(event.currentTarget).get("due"));
    try {
      const count = await mutate((api) =>
        api.assign({ document, revision, due, people: ids }),
      );
      navigate("/journal", {
        state: { notice: `Новых назначений: ${count}.` },
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="back" onClick={() => navigate("/journal")}>
        ← Журнал ознакомлений
      </button>
      <div className="page-head">
        <p className="eyebrow">
          <span className="red-line" />
          Кабинет специалиста
        </p>
        <h1>Новое назначение</h1>
        <p className="muted">
          Выберите редакцию документа, срок и получателей.
        </p>
      </div>
      <form onSubmit={submit} className="panel fields" aria-busy={busy}>
        <SelectField
          label="Документ"
          value={document}
          options={data.documents.map((d) => ({
            value: d.id,
            label: d.title,
            detail: `${d.code} · ${d.area}`,
          }))}
          onChange={(id) => {
            setDocument(id);
            setRevision(
              data.documents.find((d) => d.id === id)?.revisions[0] ?? "1",
            );
          }}
        />
        <div className="two-fields">
          <SelectField
            label="Редакция"
            value={String(revision)}
            options={(current?.revisions ?? []).map((r) => ({
              value: String(r),
              label: String(r),
            }))}
            onChange={(value) => setRevision(value)}
          />
          <label>
            Срок ознакомления
            <input type="date" name="due" required />
          </label>
        </div>
        <SelectField
          label="Способ назначения"
          value={mode}
          options={[
            { value: "person", label: "Лично" },
            { value: "position", label: "По должности" },
            { value: "department", label: "По подразделению" },
          ]}
          onChange={(value) => {
            setMode(value);
            setGroup("");
          }}
        />
        {mode === "person" ? (
          <fieldset className="recipient-options">
            <legend>Сотрудники</legend>
            {people.map((p) => (
              <label className="check-label" key={p.id}>
                <input
                  type="checkbox"
                  checked={!assigned.has(p.id) && selected.includes(p.id)}
                  disabled={assigned.has(p.id) || busy}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, p.id]
                        : selected.filter((id) => id !== p.id),
                    )
                  }
                />
                <span>
                  {p.name}
                  {assigned.has(p.id) && <small>Редакция уже назначена</small>}
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <SelectField
            label={mode === "position" ? "Должность" : "Подразделение"}
            value={group}
            options={groups.map((g) => ({ value: g, label: g }))}
            onChange={setGroup}
            required
          />
        )}
        {error && <Notice error>{error}</Notice>}
        <div className="form-actions">
          <div className="recipient-count" role="status">
            <span>
              Новых получателей: <strong>{eligible.length}</strong>
            </span>
            {ids.length > eligible.length && (
              <small>
                Уже получили эту редакцию: {ids.length - eligible.length}
              </small>
            )}
          </div>
          <button className="primary" disabled={!eligible.length || busy}>
            {busy ? "Назначаем…" : "Назначить"}
          </button>
        </div>
      </form>
    </>
  );
}
