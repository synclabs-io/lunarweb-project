"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { AccountAdmin } from "./account-admin";
import { SelectField } from "./select-field";
import {
  accounts, dateLabel, demo, documents, getDocument, statusLabels, statusOf, timestampLabel,
  type Assignment, type DemoData, type Person, type Session,
} from "./demo-data";

type Screen = "documents" | "history" | "detail" | "journal" | "assign" | "people";
const titles = { documents: "Мои документы", history: "История", detail: "Документ", journal: "Журнал ознакомлений", assign: "Новое назначение", people: "Сотрудники" };
const nav = { employee: ["documents", "history"], specialist: ["journal", "assign"], admin: ["people"] } as const;
const reveal = { duration: 0.22, ease: [0.2, 0.65, 0.3, 1] } as const;
const allOptions = { value: "all", label: "Все" };
const journalStatusOptions = [allOptions, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))];
const journalRevisionOptions = [allOptions, ...Array.from(new Set(documents.flatMap((item) => item.revisions)))
  .map((revision) => ({ value: String(revision), label: String(revision) }))];
const assignmentModes = [
  { value: "person", label: "Лично" },
  { value: "position", label: "По должности" },
  { value: "department", label: "По подразделению" },
];
const documentOptions = documents.map((item) => ({ value: item.id, label: item.title, detail: item.code + " · " + item.area }));
const DATA_KEY = "drivehack-prototype-v1";
const SESSION_KEY = "drivehack-session";

function readStored<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const value = storage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function canUseSession(session: Session, data: DemoData) {
  return session.role !== "employee" || data.people.some((item) => item.id === session.person && !item.removed);
}

function Brand() {
  return <div className="brand">
    <Image className="brand-mark" src="/favicon.svg" width={42} height={42} alt="Московский транспорт" unoptimized />
    <span>Ознакомление<br />с документами</span>
  </div>;
}

function Badge({ assignment, today }: { assignment: Assignment; today: string }) {
  const status = statusOf(assignment, today);
  return <span className={("badge " + status)}><i aria-hidden="true" />{statusLabels[status]}</span>;
}

function CellLabel({ children }: { children: string }) {
  return <span className="cell-label" aria-hidden="true">{children}</span>;
}

function Login({ data, onLogin }: { data: DemoData; onLogin: (session: Session) => void }) {
  const reduceMotion = useReducedMotion();
  const activePeople = data.people.filter((item) => !item.removed);
  const sampleEmployee = activePeople.find((item) => item.id === "anna") ?? activePeople[0];
  const otherEmployee = activePeople.find((item) => item.id === "ivan" && item.id !== sampleEmployee?.id);
  const [login, setLogin] = useState(sampleEmployee?.login ?? "admin");
  const [password, setPassword] = useState("demo");
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = login.trim().toLowerCase();
    const available = readStored(localStorage, DATA_KEY, data).people.filter((item) => !item.removed);
    const person = available.find((item) => item.login === login.trim()) ??
      available.find((item) => item.login.toLowerCase() === entered);
    const account = accounts.find((item) => item.login === entered && item.role !== "employee");
    if (password !== "demo" || (!person && !account)) {
      setError("Проверьте логин и пароль. Пароль для тестовых аккаунтов — demo.");
      return;
    }
    onLogin(person ? { role: "employee", person: person.id } : { role: account!.role });
  }
  return <main className="login-shell">
    <section className="login-main">
      <Brand />
      <motion.div className="login-form" initial={reduceMotion ? false : { opacity: 0.88, y: 7 }}
        animate={{ opacity: 1, y: 0 }} transition={reduceMotion ? { duration: 0 } : reveal}>
        <h1>Вход в&nbsp;кабинет</h1>
        <p className="muted login-intro">Войдите, чтобы просмотреть назначенные документы и сроки ознакомления.</p>
        <form onSubmit={submit} className="fields">
          <label>Логин<input autoComplete="username" required value={login} onChange={(event) => { setLogin(event.target.value); setError(""); }} /></label>
          <label>Пароль<input autoComplete="current-password" required type="password" value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary login-button" type="submit">Войти <span aria-hidden="true">→</span></button>
        </form>
        <p className="demo-label">Тестовые роли</p>
        <div className="role-buttons">{accounts.map((item) => {
          const preset = item.role === "employee" ? sampleEmployee?.login : item.login;
          return preset && <button type="button" className={login === preset ? "selected" : ""} aria-pressed={login === preset}
            key={item.role} onClick={() => { setLogin(preset); setPassword("demo"); setError(""); }}>{item.label}</button>;
        })}</div>
        <p className="hint login-hint">Общий пароль — <strong>demo</strong>.
          {otherEmployee && <> Логин второго сотрудника — <strong>{otherEmployee.login}</strong>.</>}
        </p>
      </motion.div>
      <footer className="login-footer">
        <p>Прототип DriveHack 5.0 · 1С:ЕАСУФХД</p>
        <a href="https://mosmetro.ru/news/details/9345" target="_blank" rel="noreferrer">Референс навигации Московского метро</a>
      </footer>
    </section>
    <aside className="login-art" aria-hidden="true">
      <svg className="login-route" viewBox="0 0 960 840" focusable="false">
        <path className="route-branch" d="M306 602 L413 746 Q447 792 493 758 L1920 -310" />
        <path className="route-line" d="M-960 -746 L80 694 Q118 744 173 702 L1920 -613" />
        <g className="route-stations">
          <circle cx="306" cy="602" r="15" />
          <circle cx="545" cy="422" r="20" />
          <circle cx="760" cy="260.3" r="15" />
        </g>
      </svg>
      <Image className="transport-lockup" src="/moscow-transport.svg" width={177} height={72} alt="" unoptimized />
    </aside>
  </main>;
}

function SigningDialog({ onCancel, onSign }: { onCancel: () => void; onSign: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [processing, setProcessing] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    const opener = window.document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!processing) return;
    const timeout = window.setTimeout(onSign, 800);
    return () => window.clearTimeout(timeout);
  }, [processing, onSign]);
  return <dialog ref={ref} onCancel={(event) => { event.preventDefault(); if (!processing) onCancel(); }} aria-labelledby="sign-title">
    <p className="eyebrow">Демонстрационный режим</p>
    <h2 id="sign-title">Подтвердить ознакомление?</h2>
    <p className="muted">Результат сохранится в тестовом журнале. Электронная подпись и запись в 1С имитируются.</p>
    <div className="form-actions"><button className="secondary" disabled={processing} onClick={onCancel}>Отмена</button><button className="primary" disabled={processing} onClick={() => setProcessing(true)}>{processing ? "Проверяем…" : "Подтвердить"}</button></div>
  </dialog>;
}

export function Cabinet() {
  return <MotionConfig reducedMotion="user"><CabinetContent /></MotionConfig>;
}

function CabinetContent() {
  const reduceMotion = useReducedMotion();
  const mainRef = useRef<HTMLElement>(null);
  const [data, setData] = useState(demo);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<Screen>("documents");
  const [returnScreen, setReturnScreen] = useState<Screen>("documents");
  const [detail, setDetail] = useState("");
  const [signing, setSigning] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [documentFilter, setDocumentFilter] = useState("all");
  const [revisionFilter, setRevisionFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [docChoice, setDocChoice] = useState("fire");
  const [revision, setRevision] = useState(1);
  const [recipientMode, setRecipientMode] = useState("person");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const current = readStored<Session | null>(sessionStorage, SESSION_KEY, null);
      const next = readStored(localStorage, DATA_KEY, demo);
      setData(next);
      if (current && canUseSession(current, next)) {
        setSession(current);
        setScreen(nav[current.role][0]);
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
      setReady(true);
    });
    function sync(event: StorageEvent) {
      if (event.storageArea !== localStorage || (event.key !== DATA_KEY && event.key !== null)) return;
      const next = readStored(localStorage, DATA_KEY, demo);
      setData(next);
      const current = readStored<Session | null>(sessionStorage, SESSION_KEY, null);
      if (current && !canUseSession(current, next)) {
        sessionStorage.removeItem(SESSION_KEY);
        setSession(null);
        setSigning(false);
      }
    }
    window.addEventListener("storage", sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function save(update: (current: DemoData) => DemoData) {
    const latest = readStored(localStorage, DATA_KEY, data);
    const next = update(latest);
    if (next !== latest) localStorage.setItem(DATA_KEY, JSON.stringify(next));
    setData(next);
  }
  function navigate(next: Screen) {
    setScreen(next);
    setNotice("");
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  }
  function enter(next: Session) {
    const latest = readStored(localStorage, DATA_KEY, data);
    if (!canUseSession(next, latest)) return;
    setData(latest);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSession(next);
    setSigning(false);
    setStatusFilter("all");
    setDocumentFilter("all");
    setRevisionFilter("all");
    setDepartmentFilter("all");
    navigate(nav[next.role][0]);
  }
  if (!ready) return <main className="loading" aria-busy="true"><Brand /></main>;
  if (!session) return <Login data={data} onLogin={enter} />;

  const person = data.people.find((item) => item.id === session.person);
  const mine = data.assignments.filter((item) => item.person === session.person).sort((a, b) => a.due.localeCompare(b.due));
  const complete = mine.filter((item) => item.signed).length;
  const openCount = mine.length - complete;
  const overdue = mine.filter((item) => statusOf(item, data.today) === "overdue").length;
  const soon = mine.filter((item) => statusOf(item, data.today) === "soon").length;
  const completion = mine.length ? complete / mine.length : 0;
  const visible = mine.filter((item) => screen === "history"
    ? Boolean(item.signed)
    : !item.signed && (documentFilter === "all" || statusOf(item, data.today) === documentFilter));
  const current = mine.find((item) => item.id === detail);
  const document = current ? getDocument(current.document) : undefined;
  const activePeople = data.people.filter((item) => !item.removed);
  const groups = [...new Set(activePeople.map((item) => recipientMode === "department" ? item.department : item.position))];
  function matchesRecipient(item: Person) {
    return recipientMode === "person" ? selected.includes(item.id) : group === (recipientMode === "department" ? item.department : item.position);
  }
  const recipients = activePeople.filter(matchesRecipient);
  const blockedRecipients = new Set(data.assignments
    .filter((item) => item.document === docChoice && item.revision === revision)
    .map((item) => item.person));
  const newRecipients = recipients.filter((item) => !blockedRecipients.has(item.id));
  const departmentOptions = [allOptions, ...Array.from(new Set(data.people.map((person) => person.department)))
    .map((department) => ({ value: "dept:" + department, label: department }))];
  const journalFiltered = [statusFilter, revisionFilter, departmentFilter].some((value) => value !== "all");
  const journal = data.assignments.filter((item) =>
    (statusFilter === "all" || statusOf(item, data.today) === statusFilter) &&
    (revisionFilter === "all" || String(item.revision) === revisionFilter) &&
    (departmentFilter === "all" || "dept:" + data.people.find((p) => p.id === item.person)?.department === departmentFilter));

  function resetJournalFilters() {
    setStatusFilter("all");
    setRevisionFilter("all");
    setDepartmentFilter("all");
  }

  function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const due = String(new FormData(event.currentTarget).get("due"));
    let count = 0;
    save((latest) => {
      const additions = latest.people.filter((item) =>
        !item.removed && matchesRecipient(item) &&
        !latest.assignments.some((record) => record.person === item.id && record.document === docChoice && record.revision === revision));
      count = additions.length;
      if (!count) return latest;
      return { ...latest, assignments: [...latest.assignments, ...additions.map((p) => ({
        id: crypto.randomUUID(), person: p.id, document: docChoice, revision, due,
      }))] };
    });
    if (!count) return;
    navigate("journal");
    resetJournalFilters();
    setSelected([]);
    setGroup("");
    setNotice("Новых назначений: " + count + ".");
  }

  function exportJournal() {
    const quote = (value: string | number) => {
      const text = String(value);
      const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const rows = journal.map((item) => [
      data.people.find((p) => p.id === item.person)?.name ?? "", getDocument(item.document).title,
      item.revision, item.due, statusLabels[statusOf(item, data.today)], item.signed ?? "",
    ].map(quote).join(";"));
    const url = URL.createObjectURL(new Blob(["\uFEFFСотрудник;Документ;Редакция;Срок;Статус;Дата подтверждения\r\n" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = "journal-demo.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main">К содержанию</a>
    <header className="top"><div className="top-inner"><Brand /><div className="top-user"><span className="demo-tag">Демо</span><span className="identity">{person?.name ?? accounts.find((a) => a.role === session.role)?.label}</span><button className="secondary exit" onClick={() => { sessionStorage.removeItem(SESSION_KEY); setSession(null); }}>Выйти</button></div></div></header>
    <div className="workspace">
      <aside className="sidebar">
        <p className="sidebar-label">Кабинет</p>
        <nav aria-label="Разделы кабинета">{nav[session.role].map((item) => {
          const active = screen === item || (screen === "detail" && returnScreen === item);
          return <button key={item} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => navigate(item)}><span className="nav-icon" aria-hidden="true">{item === "history" ? "↺" : item === "assign" ? "+" : "▤"}</span>{titles[item]}</button>;
        })}</nav>
        <p className="sidebar-note">Охрана труда<br />и пожарная безопасность</p>
      </aside>

      <main className="content" id="main" ref={mainRef} tabIndex={-1}>
        {(screen === "documents" || screen === "history") && <>
          <div className="page-head"><h1>{titles[screen]}</h1><p className="muted">{screen === "history" ? "Подтверждённые ознакомления по каждой редакции." : "Документы по охране труда и пожарной безопасности."}</p></div>
          {screen === "documents" && <section className="progress" aria-label="Прогресс ознакомления">
            <div className="progress-track">
              <div className="progress-meta"><span>Прогресс ознакомления</span><strong>{complete} из {mine.length}</strong></div>
              <progress className="sr-only" value={complete} max={mine.length || 1} aria-label="Общий прогресс" />
              <div className="progress-rail" aria-hidden="true">
                <motion.div initial={reduceMotion ? false : { scaleX: 0 }} animate={{ scaleX: completion }}
                  transition={reduceMotion ? { duration: 0 } : reveal} />
              </div>
            </div>
            <button type="button" className="progress-history" onClick={() => navigate("history")}>Открыть историю <span className="chevron" aria-hidden="true" /></button>
          </section>}
          <section aria-labelledby="list-title">
            <div className="section-head"><h2 id="list-title">{screen === "history" ? "Завершённые документы" : "Требуют ознакомления"} <small>{visible.length}</small></h2>
              {screen === "documents" && <div className="tabs" role="group" aria-label="Фильтр документов">
                <button aria-pressed={documentFilter === "all"} onClick={() => setDocumentFilter("all")}>Все <span>{openCount}</span></button>
                <button aria-pressed={documentFilter === "overdue"} onClick={() => setDocumentFilter("overdue")}>Просрочено <span>{overdue}</span></button>
                <button aria-pressed={documentFilter === "soon"} onClick={() => setDocumentFilter("soon")}>Срок скоро <span>{soon}</span></button>
              </div>}
            </div>
            <div className="document-list">
              {visible.length === 0 && <div className="empty">
                <p>{screen === "history" ? "Завершённых ознакомлений пока нет." : "Заданий с таким статусом нет."}</p>
                {screen === "documents" && documentFilter !== "all" &&
                  <button className="secondary" onClick={() => setDocumentFilter("all")}>Показать все задания</button>}
              </div>}
              {visible.map((item) => {
                const doc = getDocument(item.document);
                return <button className="document-row" data-status={statusOf(item, data.today)} key={item.id} onClick={() => { setDetail(item.id); setReturnScreen(screen); navigate("detail"); }}>
                  <span className="file-icon" aria-hidden="true"><i /></span>
                  <span className="doc-info"><span className="doc-type">{doc.area} <span>·</span> {doc.code}</span><strong>{doc.title}</strong><span className="doc-type">Редакция {item.revision}</span></span>
                  <span className="doc-date"><span>{item.signed ? "Подтверждено" : "Срок ознакомления"}</span><strong>{dateLabel(item.signed ?? item.due)}</strong></span>
                  <Badge assignment={item} today={data.today} /><span className="row-arrow chevron" aria-hidden="true" />
                </button>;
              })}
            </div>
          </section>
        </>}

        {screen === "detail" && current && document && <>
          <button className="back" onClick={() => navigate(returnScreen)}>← {titles[returnScreen]}</button>
          <div className="page-head detail-head"><h1>{document.title}</h1><div className="detail-meta"><span>{document.code} · Редакция {current.revision}</span><span>До {dateLabel(current.due)}</span><Badge assignment={current} today={data.today} /></div></div>
          {notice && <p className="notice" role="status">{notice}</p>}
          <motion.div className="reader" initial={reduceMotion ? false : { opacity: 0.88, y: 8 }}
            animate={{ opacity: 1, y: 0 }} transition={reduceMotion ? { duration: 0 } : reveal}>
            <div className="reader-bar"><strong>Просмотр документа</strong><a href={"/documents/" + document.id + "-" + current.revision + ".pdf"} target="_blank" rel="noreferrer">Открыть PDF ↗</a></div>
            <article className="paper"><p className="eyebrow">{document.code} · Редакция {current.revision} · Тестовый документ</p><h2>{document.title}</h2>{document.sections.map(([title, body]) => <section key={title}><h3>{title}</h3><p>{body}</p></section>)}{current.revision === 2 && <section><h3>Изменения в редакции 2</h3><p>Добавлено требование повторно проверять доступность эвакуационных выходов после работ на участке.</p></section>}</article>
          </motion.div>
          <div className="sign-bar">{current.signed ? <strong>Ознакомление подтверждено {timestampLabel(current.signed)}</strong> : <><p className="hint">{person?.certificate ? "Подписание в тестовом режиме" : "ЭП не привязана. Обратитесь к администратору."}</p><button className="primary" disabled={!person?.certificate} onClick={() => { setNotice(""); setSigning(true); }}>Подписать ознакомление</button></>}</div>
          {signing && <SigningDialog onCancel={() => { setSigning(false); setNotice("Подписание отменено. Задание осталось открытым."); }} onSign={() => {
            let confirmed = false;
            save((latest) => {
              const signer = latest.people.find((item) => item.id === session.person && !item.removed && item.certificate);
              if (!signer || !latest.assignments.some((item) => item.id === current.id && item.person === signer.id)) return latest;
              confirmed = true;
              const stamp = latest.today + "T12:00:00+03:00";
              return { ...latest, assignments: latest.assignments.map((item) => item.id === current.id && !item.signed
                ? { ...item, signed: stamp } : item) };
            });
            setSigning(false);
            setNotice(confirmed ? "Тестовое ознакомление подтверждено." : "Подписание недоступно. Проверьте привязку ЭП у администратора.");
          }} />}
        </>}

        {screen === "journal" && <>
          <div className="page-head split-head"><div><p className="eyebrow"><span className="red-line" /> Кабинет специалиста</p><h1>{titles.journal}</h1><p className="muted">Сроки, подтверждения и история редакций по сотрудникам.</p></div><button className="primary" onClick={() => navigate("assign")}>+ Назначить документ</button></div>
          <div className="journal-controls">
            <div className="filter-fields">
              <SelectField label="Статус" value={statusFilter} options={journalStatusOptions} onChange={setStatusFilter} />
              <SelectField label="Редакция" value={revisionFilter} options={journalRevisionOptions} onChange={setRevisionFilter} />
              <SelectField label="Подразделение" value={departmentFilter} options={departmentOptions} onChange={setDepartmentFilter} />
            </div>
            <div className="journal-actions">
              {journalFiltered && <button className="secondary" onClick={resetJournalFilters}>Сбросить фильтры</button>}
              <button className="secondary" onClick={exportJournal} disabled={!journal.length}>Выгрузить CSV</button>
            </div>
          </div>
          {notice && <p className="notice" role="status">{notice}</p>}
          {journal.length ? <div className="table-wrap">
            <table role="table" aria-label="Журнал ознакомлений">
              <thead role="rowgroup"><tr role="row">
                {["Сотрудник", "Документ", "Срок", "Статус", "Подтверждение"].map((label) =>
                  <th key={label} role="columnheader" scope="col">{label}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {journal.map((item) => {
                  const employee = data.people.find((p) => p.id === item.person);
                  return <tr key={item.id} role="row">
                    <td role="cell"><CellLabel>Сотрудник</CellLabel><strong>{employee?.name}</strong><small>{employee?.department}</small>{employee?.removed && <small>Учётная запись удалена</small>}</td>
                    <td role="cell"><CellLabel>Документ</CellLabel>{getDocument(item.document).title}<small>Редакция {item.revision}</small></td>
                    <td role="cell"><CellLabel>Срок</CellLabel>{dateLabel(item.due)}</td>
                    <td role="cell"><CellLabel>Статус</CellLabel><Badge assignment={item} today={data.today} /></td>
                    <td role="cell"><CellLabel>Подтверждение</CellLabel>{item.signed ? timestampLabel(item.signed) : "—"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div> : <div className="table-wrap empty" role="status">
            <p>{journalFiltered ? "По выбранным фильтрам назначений нет." : "Назначений пока нет."}</p>
          </div>}
          <label className="demo-time">Дата демо<input type="date" value={data.today} onChange={(event) => {
            const today = event.target.value;
            if (today) save((latest) => ({ ...latest, today }));
          }} /></label>
        </>}

        {screen === "assign" && <>
          <button className="back" onClick={() => navigate("journal")}>← Журнал ознакомлений</button>
          <div className="page-head"><p className="eyebrow"><span className="red-line" /> Кабинет специалиста</p><h1>{titles.assign}</h1><p className="muted">Выберите редакцию документа, срок и получателей.</p></div>
          <form onSubmit={assign} className="panel fields">
            <SelectField label="Документ" value={docChoice} options={documentOptions}
              onChange={(value) => { setDocChoice(value); setRevision(1); }} />
            <div className="two-fields">
              <SelectField label="Редакция" value={String(revision)}
                options={getDocument(docChoice).revisions.map((item) => ({ value: String(item), label: String(item) }))}
                onChange={(value) => setRevision(Number(value))} />
              <label>Срок ознакомления<input type="date" name="due" required /></label>
            </div>
            <SelectField label="Способ назначения" value={recipientMode} options={assignmentModes}
              onChange={(value) => { setRecipientMode(value); setGroup(""); }} />
            {recipientMode === "person" ? <fieldset className="recipient-options">
              <legend>Сотрудники</legend>
              {activePeople.map((item) => {
                const alreadyAssigned = blockedRecipients.has(item.id);
                return <label className="check-label" key={item.id}>
                  <input type="checkbox" checked={!alreadyAssigned && selected.includes(item.id)} disabled={alreadyAssigned}
                    onChange={(event) => setSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />
                  <span>{item.name}{alreadyAssigned && <small>Редакция уже назначена</small>}</span>
                </label>;
              })}
            </fieldset> : <SelectField label={recipientMode === "position" ? "Должность" : "Подразделение"}
              value={group} options={groups.map((item) => ({ value: item, label: item }))} onChange={setGroup} required />}
            <div className="form-actions">
              <div className="recipient-count" role="status">
                <span>Новых получателей: <strong>{newRecipients.length}</strong></span>
                {recipients.length > newRecipients.length &&
                  <small>Уже получили эту редакцию: {recipients.length - newRecipients.length}</small>}
              </div>
              <button className="primary" disabled={!newRecipients.length}>Назначить</button>
            </div>
          </form>
        </>}

        {screen === "people" && <AccountAdmin people={data.people} changePeople={(update) => save((latest) => {
          const people = update(latest.people);
          return people === latest.people ? latest : { ...latest, people };
        })} />}
      </main>
    </div>
  </div>;
}
