"use client";

import { useRef, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import { AnimatedDialog } from "./animated-dialog";
import { errorMessage, type Person, type PersonChange } from "./cabinet-api";
import { FilterTabs } from "./filter-tabs";

type Props = {
  people: Person[];
  changePerson: (change: PersonChange) => Promise<void>;
};

const fields = [
  { key: "name", label: "ФИО" },
  { key: "login", label: "Логин" },
  { key: "position", label: "Должность" },
  { key: "department", label: "Подразделение" },
] as const;

export function AccountAdmin({ people, changePerson }: Props) {
  const [query, setQuery] = useState("");
  const [archive, setArchive] = useState(false);
  const [editor, setEditor] = useState<{ person?: Person; confirmRemoval: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const cancelRemovalRef = useRef<HTMLButtonElement>(null);
  const editingPerson = editor?.person;
  const currentPerson = people.find((item) => item.id === editingPerson?.id);
  const term = query.trim().toLocaleLowerCase("ru");
  const activeCount = people.filter((item) => !item.removed).length;
  const shown = people.filter((item) => Boolean(item.removed) === archive &&
    [item.name, item.login, item.position, item.department]
      .some((value) => value.toLocaleLowerCase("ru").includes(term)));

  function openEditor(person?: Person) {
    setError("");
    setNotice("");
    setEditor({ person, confirmRemoval: false });
  }

  async function applyChange(change: PersonChange) {
    setPending(true);
    setError("");
    try {
      await changePerson(change);
      return true;
    } catch (error) {
      setError(errorMessage(error, "Не удалось изменить учётную запись. Попробуйте ещё раз."));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function savePerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") ?? "").trim(),
      login: String(form.get("login") ?? "").trim(),
      position: String(form.get("position") ?? "").trim(),
      department: String(form.get("department") ?? "").trim(),
    };
    if (Object.values(values).some((value) => !value)) {
      setError("Заполните все поля.");
      return;
    }

    if (!(await applyChange({ id: editingPerson?.id, fields: values }))) return;
    if (!editingPerson) { setArchive(false); setQuery(""); }
    setEditor(null);
    setNotice(editingPerson ? "Изменения сохранены." : "Учётная запись создана.");
  }

  return <>
    <div className="page-head split-head">
      <div>
        <h1>Сотрудники</h1>
        <p className="muted">Управляйте учётными записями и тестовой электронной подписью.</p>
      </div>
      <button className="primary" ref={addRef} disabled={pending} onClick={() => openEditor()}>Добавить сотрудника</button>
    </div>
    <div className="account-toolbar">
      <FilterTabs label="Статус учётных записей" value={archive ? "removed" : "active"}
        options={[
          { id: "active", label: "Активные", count: activeCount },
          { id: "removed", label: "Удалённые", count: people.length - activeCount },
        ]} onChange={(id) => setArchive(id === "removed")} />
      <label className="account-search">Поиск сотрудника
        <input type="search" placeholder="ФИО, логин или подразделение" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {!editor && error && <p className="form-error" role="alert">{error}</p>}
    {shown.length ? <div className="table-wrap">
      <table role="table" aria-label="Сотрудники">
        <thead role="rowgroup">
          <tr role="row">
            {["Сотрудник", "Должность и подразделение", "Электронная подпись", "Действия"].map((label) =>
              <th key={label} role="columnheader" scope="col">{label}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {shown.map((item) => <tr key={item.id} role="row">
            <td role="cell"><strong>{item.name}</strong><small>{item.login}</small></td>
            <td role="cell">{item.position}<small>{item.department}</small></td>
            <td role="cell"><span className={"badge " + (item.certificate ? "signed" : "pending")}><i aria-hidden="true" />{item.certificate ? "ЭП привязана" : "ЭП не привязана"}</span></td>
            <td role="cell">
              {archive ? <button className="secondary" disabled={pending} aria-label={"Восстановить: " + item.name} onClick={async () => {
                setNotice("");
                if (await applyChange({ id: item.id, removed: false })) setNotice("Учётная запись восстановлена.");
              }}>Восстановить</button> : <button className="secondary" disabled={pending} aria-label={"Редактировать: " + item.name}
                onClick={() => openEditor(item)}>Редактировать</button>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div> : <div className="table-wrap empty"><p>{term ? "По вашему запросу сотрудников нет." :
      archive ? "Удалённых учётных записей пока нет." : "Активных учётных записей пока нет."}</p></div>}

    <AnimatePresence>
    {editor && <AnimatedDialog key="account" className="account-dialog" titleId="account-dialog-title"
      fallbackFocus={addRef} busy={pending} onDismiss={() => { setError(""); setEditor(null); }}>
      <h2 id="account-dialog-title">{editor.confirmRemoval ? "Удалить учётную запись?" :
        editingPerson ? "Редактирование учётной записи" : "Добавить сотрудника"}</h2>
      {error && <p className="form-error" role="alert">{error}</p>}
      {editor.confirmRemoval && editingPerson && <>
        <p className="muted">{editingPerson.name} потеряет доступ к кабинету. Назначения и подтверждения останутся в журнале. Запись можно восстановить из списка удалённых.</p>
        <div className="form-actions">
          <button type="button" className="secondary" ref={cancelRemovalRef} disabled={pending} onClick={() => {
            setError("");
            setEditor({ person: editingPerson, confirmRemoval: false });
            requestAnimationFrame(() => removeRef.current?.focus());
          }}>Отмена</button>
          <button type="button" className="primary" disabled={pending} onClick={async () => {
            if (!(await applyChange({ id: editingPerson.id, removed: true }))) return;
            setEditor(null);
            setNotice("Учётная запись удалена.");
          }}>Удалить</button>
        </div>
      </>}
        <form className="fields" onSubmit={savePerson} hidden={editor.confirmRemoval}>
          <div className="two-fields">
            {fields.map(({ key, label }) => <label key={key}>{label}
              <input name={key} required defaultValue={editingPerson?.[key]} onChange={() => setError("")} />
            </label>)}
          </div>
          {currentPerson && !currentPerson.removed && <div className="account-certificate">
            <div><strong>Тестовая электронная подпись</strong><p className="hint">{currentPerson.certificate ? "Привязана" : "Не привязана"}</p></div>
            <button type="button" className="secondary" disabled={pending} onClick={() => applyChange({ id: currentPerson.id, certificate: !currentPerson.certificate })}>
              {currentPerson.certificate ? "Отвязать ЭП" : "Привязать ЭП"}
            </button>
          </div>}
          <div className="form-actions account-form-actions">
            {editingPerson && <button type="button" className="account-remove" ref={removeRef} disabled={pending} onClick={() => {
              setError("");
              setEditor({ person: editingPerson, confirmRemoval: true });
              requestAnimationFrame(() => cancelRemovalRef.current?.focus());
            }}>Удалить учётную запись</button>}
            <button type="button" className="secondary" disabled={pending} onClick={() => { setError(""); setEditor(null); }}>Закрыть</button>
            <button className="primary" disabled={pending}>{pending ? "Сохраняем…" : editingPerson ? "Сохранить" : "Создать учётную запись"}</button>
          </div>
        </form>
    </AnimatedDialog>}
    </AnimatePresence>
  </>;
}
