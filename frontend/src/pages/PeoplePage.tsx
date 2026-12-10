import { useState } from "react";
import type { FormEvent } from "react";
import { CellLabel, Modal, Notice } from "../components/ui";
import { errorMessage, usePortal } from "../lib/portal";
import type { Person, PersonInput } from "../lib/types";

export function PeoplePage() {
  const { data, mutate } = usePortal();
  const [query, setQuery] = useState("");
  const [removed, setRemoved] = useState(false);
  const [editing, setEditing] = useState<{
    person?: Person;
    confirmRemoval: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const active = data.people.filter((p) => !p.removed).length;
  const search = query.trim().toLocaleLowerCase("ru");
  const visible = data.people.filter(
    (p) =>
      Boolean(p.removed) === removed &&
      [p.name, p.login, p.department, p.position].some((value) =>
        value.toLocaleLowerCase("ru").includes(search),
      ),
  );
  const current = data.people.find((p) => p.id === editing?.person?.id);
  function open(person?: Person) {
    setError("");
    setNotice("");
    setEditing({ person, confirmRemoval: false });
  }
  async function patch(person: Person, value: { removed: boolean }) {
    setBusy(true);
    setError("");
    try {
      await mutate((api) => api.patchPerson(person.id, value));
      if (value.removed !== undefined) {
        setEditing(null);
        setNotice(
          value.removed
            ? "Учётная запись удалена."
            : "Учётная запись восстановлена.",
        );
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const input = Object.fromEntries(
      ["name", "login", "position", "department", "employeeNumber"].map(
        (key) => [key, String(form.get(key) ?? "").trim()],
      ),
    ) as PersonInput;
    try {
      await mutate((api) => api.savePerson(input, editing?.person?.id));
      setEditing(null);
      setNotice(
        editing?.person ? "Изменения сохранены." : "Учётная запись создана.",
      );
      if (!editing?.person) {
        setRemoved(false);
        setQuery("");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-head split-head">
        <div>
          <h1>Сотрудники</h1>
          <p className="muted">
            Управляйте учётными записями и доступом сотрудников.
          </p>
        </div>
        <button className="primary" onClick={() => open()}>
          Добавить сотрудника
        </button>
      </div>
      <div className="account-toolbar">
        <div className="tabs" role="group" aria-label="Статус учётных записей">
          <button aria-pressed={!removed} onClick={() => setRemoved(false)}>
            Активные <span>{active}</span>
          </button>
          <button aria-pressed={removed} onClick={() => setRemoved(true)}>
            Удалённые <span>{data.people.length - active}</span>
          </button>
        </div>
        <label className="account-search">
          Поиск сотрудника
          <input
            type="search"
            placeholder="ФИО, логин или подразделение"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {error && !editing && <Notice error>{error}</Notice>}
      <div className="table-wrap">
        {visible.length ? (
          <table role="table" aria-label="Сотрудники">
            <thead>
              <tr>
                {[
                  "Сотрудник",
                  "Должность и подразделение",
                  "Электронная подпись",
                  "Действия",
                ].map((title) => (
                  <th scope="col" key={title}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((person) => (
                <tr key={person.id}>
                  <td>
                    <CellLabel>Сотрудник</CellLabel>
                    <strong>{person.name}</strong>
                    <small>{person.login}</small>
                  </td>
                  <td>
                    <CellLabel>Должность и подразделение</CellLabel>
                    {person.position}
                    <small>{person.department}</small>
                  </td>
                  <td>
                    <CellLabel>Электронная подпись</CellLabel>
                    <span
                      className={`badge ${person.certificate ? "signed" : "pending"}`}
                    >
                      <i aria-hidden="true" />
                      {person.certificate ? "ЭП привязана" : "ЭП не привязана"}
                    </span>
                  </td>
                  <td>
                    <CellLabel>Действия</CellLabel>
                    {person.removed ? (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => void patch(person, { removed: false })}
                      >
                        Восстановить
                      </button>
                    ) : (
                      <button
                        className="secondary"
                        onClick={() => open(person)}
                      >
                        Изменить
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty" role="status">
            <p>
              {query
                ? "Сотрудники не найдены."
                : removed
                  ? "Удалённых учётных записей нет."
                  : "Сотрудников пока нет."}
            </p>
          </div>
        )}
      </div>
      {editing && (
        <Modal
          title={
            editing.confirmRemoval
              ? "Удалить учётную запись?"
              : editing.person
                ? "Изменить сотрудника"
                : "Новый сотрудник"
          }
          className="account-dialog"
          onClose={() => setEditing(null)}
          busy={busy}
        >
          {editing.confirmRemoval ? (
            <>
              <p className="muted">
                Сотрудник {editing.person?.name} не сможет войти в кабинет.
                История ознакомлений сохранится.
              </p>
              {error && <Notice error>{error}</Notice>}
              <div className="form-actions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setEditing({ ...editing, confirmRemoval: false });
                    setError("");
                  }}
                >
                  Отмена
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void patch(editing.person!, { removed: true })}
                >
                  {busy ? "Удаляем…" : "Удалить"}
                </button>
              </div>
            </>
          ) : (
            <form className="fields" onSubmit={save} aria-busy={busy}>
              <div className="two-fields">
                {(
                  [
                    { key: "name", label: "ФИО" },
                    { key: "employeeNumber", label: "Табельный номер" },
                    { key: "login", label: "Логин" },
                    { key: "position", label: "Должность" },
                    { key: "department", label: "Подразделение" },
                  ] as const
                ).map((field) => (
                  <label key={field.key}>
                    {field.label}
                    <input
                      name={field.key}
                      required
                      defaultValue={editing.person?.[field.key]}
                      onChange={() => setError("")}
                      maxLength={field.key === "employeeNumber" ? 20 : 150}
                    />
                  </label>
                ))}
              </div>
              {error && <Notice error>{error}</Notice>}
              {current && !current.removed && (
                <div className="account-certificate">
                  <div>
                    <strong>Электронная подпись</strong>
                    <p className="hint">
                      {current.certificate ? "Привязана" : "Не привязана"}
                    </p>
                  </div>
                </div>
              )}
              <div className="form-actions account-form-actions">
                {editing.person && (
                  <button
                    type="button"
                    className="account-remove"
                    disabled={busy}
                    onClick={() => {
                      setEditing({ ...editing, confirmRemoval: true });
                      setError("");
                    }}
                  >
                    Удалить учётную запись
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => setEditing(null)}
                >
                  Закрыть
                </button>
                <button className="primary" disabled={busy}>
                  {busy
                    ? "Сохраняем…"
                    : editing.person
                      ? "Сохранить"
                      : "Создать учётную запись"}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
