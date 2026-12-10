import { useState } from "react";
import { CellLabel } from "../components/ui";
import { usePortal } from "../lib/portal";

export function PeoplePage() {
  const { data } = usePortal();
  const [query, setQuery] = useState("");
  if (!data) return null;
  const search = query.trim().toLocaleLowerCase("ru");
  const visible = data.people.filter((person) =>
    [
      person.name,
      person.login,
      person.employeeNumber,
      person.department,
      person.position,
    ].some((value) => value.toLocaleLowerCase("ru").includes(search)),
  );

  return (
    <>
      <div className="page-head">
        <h1>Сотрудники</h1>
        <p className="muted">
          Сотрудники с доступом к кабинету. Добавление и изменение данных
          выполняется в 1С.
        </p>
      </div>
      <div className="account-toolbar">
        <span className="muted">Всего сотрудников: {data.people.length}</span>
        <label className="account-search">
          Поиск сотрудника
          <input
            type="search"
            placeholder="ФИО, табельный номер или логин"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <div className="table-wrap">
        {visible.length ? (
          <table aria-label="Сотрудники">
            <thead>
              <tr>
                {[
                  "Сотрудник",
                  "Табельный номер",
                  "Должность и подразделение",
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
                    <CellLabel>Табельный номер</CellLabel>
                    {person.employeeNumber}
                  </td>
                  <td>
                    <CellLabel>Должность и подразделение</CellLabel>
                    {person.position || "—"}
                    {person.department && <small>{person.department}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty" role="status">
            <p>{query ? "Сотрудники не найдены." : "Сотрудников пока нет."}</p>
          </div>
        )}
      </div>
    </>
  );
}
