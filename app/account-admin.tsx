"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { accounts, type Person } from "./demo-data";

type Props = {
  people: Person[];
  changePeople: (update: (people: Person[]) => Person[]) => void;
};

const fields = [
  { key: "name", label: "ФИО" },
  { key: "login", label: "Логин" },
  { key: "position", label: "Должность" },
  { key: "department", label: "Подразделение" },
] as const;

export function AccountAdmin({ people, changePeople }: Props) {
  const [query, setQuery] = useState("");
  const [archive, setArchive] = useState(false);
  const [editor, setEditor] = useState<{ person?: Person; confirmRemoval: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const cancelRemovalRef = useRef<HTMLButtonElement>(null);
  const isEditing = editor !== null;
  const editingPerson = editor?.person;
  const currentPerson = people.find((item) => item.id === editingPerson?.id);
  const term = query.trim().toLocaleLowerCase("ru");
  const activeCount = people.filter((item) => !item.removed).length;
  const shown = people.filter((item) => Boolean(item.removed) === archive &&
    [item.name, item.login, item.position, item.department]
      .some((value) => value.toLocaleLowerCase("ru").includes(term)));

  useEffect(() => {
    if (!isEditing) return;
    const dialog = dialogRef.current;
    const opener = window.document.activeElement;
    const fallback = addRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      const target = opener instanceof HTMLElement && opener.isConnected ? opener : fallback;
      target?.focus({ preventScroll: true });
    };
  }, [isEditing]);

  function openEditor(person?: Person) {
    setError("");
    setNotice("");
    setEditor({ person, confirmRemoval: false });
  }

  function savePerson(event: FormEvent<HTMLFormElement>) {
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

    let failure = "";
    changePeople((people) => {
      const login = values.login.toLowerCase();
      const occupied = people.some((item) => item.id !== editingPerson?.id && item.login.toLowerCase() === login);
      const reserved = accounts.some((item) => item.role !== "employee" && item.login === login);
      if (occupied || reserved) {
        failure = "Этот логин уже используется. Укажите другой.";
        return people;
      }
      if (!editingPerson) return [...people, { ...values, id: crypto.randomUUID(), certificate: false }];
      if (!people.some((item) => item.id === editingPerson.id && !item.removed)) {
        failure = "Учётная запись уже удалена.";
        return people;
      }
      return people.map((item) => item.id === editingPerson.id ? { ...item, ...values } : item);
    });

    if (failure) {
      setError(failure);
      return;
    }
    if (!editingPerson) { setArchive(false); setQuery(""); }
    setEditor(null);
    setNotice(editingPerson ? "Изменения сохранены." : "Учётная запись создана.");
  }

  function updatePerson(id: string, changes: Partial<Pick<Person, "removed" | "certificate">>) {
    changePeople((people) => people.map((item) => {
      if (item.id !== id || (item.removed && changes.removed !== false)) return item;
      return { ...item, ...changes };
    }));
  }

  return <>
    <div className="page-head split-head">
      <div>
        <h1>Сотрудники</h1>
        <p className="muted">Управляйте учётными записями и тестовой электронной подписью.</p>
      </div>
      <button className="primary" ref={addRef} onClick={() => openEditor()}>Добавить сотрудника</button>
    </div>
    <div className="account-toolbar">
      <div className="tabs" role="group" aria-label="Статус учётных записей">
        <button aria-pressed={!archive} onClick={() => setArchive(false)}>Активные <span>{activeCount}</span></button>
        <button aria-pressed={archive} onClick={() => setArchive(true)}>Удалённые <span>{people.length - activeCount}</span></button>
      </div>
      <label className="account-search">Поиск сотрудника
        <input type="search" placeholder="ФИО, логин или подразделение" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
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
              {archive ? <button className="secondary" aria-label={"Восстановить: " + item.name} onClick={() => {
                updatePerson(item.id, { removed: false });
                setNotice("Учётная запись восстановлена.");
              }}>Восстановить</button> : <button className="secondary" aria-label={"Редактировать: " + item.name}
                onClick={() => openEditor(item)}>Редактировать</button>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div> : <div className="table-wrap empty"><p>{term ? "По вашему запросу сотрудников нет." :
      archive ? "Удалённых учётных записей пока нет." : "Активных учётных записей пока нет."}</p></div>}

    {editor && <dialog ref={dialogRef} className="account-dialog" aria-labelledby="account-dialog-title"
      onCancel={(event) => { event.preventDefault(); setEditor(null); }}>
      <h2 id="account-dialog-title">{editor.confirmRemoval ? "Удалить учётную запись?" :
        editingPerson ? "Редактирование учётной записи" : "Добавить сотрудника"}</h2>
      {editor.confirmRemoval && editingPerson && <>
        <p className="muted">{editingPerson.name} потеряет доступ к кабинету. Назначения и подтверждения останутся в журнале. Запись можно восстановить из списка удалённых.</p>
        <div className="form-actions">
          <button type="button" className="secondary" ref={cancelRemovalRef} onClick={() => {
            setEditor({ person: editingPerson, confirmRemoval: false });
            requestAnimationFrame(() => removeRef.current?.focus());
          }}>Отмена</button>
          <button type="button" className="primary" onClick={() => {
            updatePerson(editingPerson.id, { removed: true });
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
          {error && <p className="form-error" role="alert">{error}</p>}
          {currentPerson && !currentPerson.removed && <div className="account-certificate">
            <div><strong>Тестовая электронная подпись</strong><p className="hint">{currentPerson.certificate ? "Привязана" : "Не привязана"}</p></div>
            <button type="button" className="secondary" onClick={() => updatePerson(currentPerson.id, { certificate: !currentPerson.certificate })}>
              {currentPerson.certificate ? "Отвязать ЭП" : "Привязать ЭП"}
            </button>
          </div>}
          <div className="form-actions account-form-actions">
            {editingPerson && <button type="button" className="account-remove" ref={removeRef} onClick={() => {
              setEditor({ person: editingPerson, confirmRemoval: true });
              requestAnimationFrame(() => cancelRemovalRef.current?.focus());
            }}>Удалить учётную запись</button>}
            <button type="button" className="secondary" onClick={() => setEditor(null)}>Закрыть</button>
            <button className="primary">{editingPerson ? "Сохранить" : "Создать учётную запись"}</button>
          </div>
        </form>
    </dialog>}
  </>;
}
