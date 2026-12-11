"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { AccountAdmin } from "./account-admin";
import { AnimatedDialog } from "./animated-dialog";
import { FilterTabs } from "./filter-tabs";
import { SelectField } from "./select-field";
import { errorMessage, matchesRecipient, type Assignment, type CabinetData, type Recipient, type Session } from "./cabinet-api";
import { demoApi as api } from "./demo-api";
import {
  accounts, dateLabel, statusLabels, statusOf, timestampLabel,
} from "./demo-data";

type Screen = "documents" | "history" | "detail" | "journal" | "assign" | "people";
const titles = { documents: "Мои документы", history: "История", detail: "Документ", journal: "Журнал ознакомлений", assign: "Новое назначение", people: "Сотрудники" };
const nav = { employee: ["documents", "history"], specialist: ["journal", "assign"], admin: ["people"] } as const;
const reveal = { duration: 0.22, ease: [0.2, 0.65, 0.3, 1] } as const;
const rowReveal = { ...reveal, duration: 0.15 };
const documentsPerPage = 10;
const allOptions = { value: "all", label: "Все" };
const journalStatusOptions = [allOptions, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))];
const assignmentModes = [
  { value: "person", label: "Лично" },
  { value: "position", label: "По должности" },
  { value: "department", label: "По подразделению" },
] as const;

function rowMotion(index: number, reduceMotion: boolean | null) {
  return {
    initial: reduceMotion ? false as const : { opacity: 0, y: -5 },
    animate: { opacity: 1, y: 0 },
    transition: { ...rowReveal, delay: index * rowReveal.duration },
  };
}

function normalizeSearch(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ru-RU").replaceAll("ё", "е").replace(/[\p{Pd}\s]+/gu, " ").trim();
}

function DocumentPagination({ page, count, onChange }: { page: number; count: number; onChange: (page: number) => void }) {
  const firstMiddle = Math.max(2, Math.min(page - 1, count - 3));
  const pages = count <= 5 ? Array.from({ length: count }, (_, index) => index + 1) :
    [1, firstMiddle, firstMiddle + 1, firstMiddle + 2, count];

  return <nav className="document-pagination" aria-label="Страницы списка документов">
    <button className="secondary page-button previous-page" type="button" aria-label="Предыдущая страница"
      disabled={page === 1} onClick={() => onChange(page - 1)}><span className="chevron" aria-hidden="true" /></button>
    {pages.map((number, index) => <span className="page-group" key={number}>
      {index > 0 && number - pages[index - 1] > 1 && <span className="page-gap" aria-hidden="true">…</span>}
      <button className="secondary page-button" type="button" aria-label={`Страница ${number}`}
        aria-current={page === number ? "page" : undefined} onClick={() => onChange(number)}>{number}</button>
    </span>)}
    <button className="secondary page-button" type="button" aria-label="Следующая страница"
      disabled={page === count} onClick={() => onChange(page + 1)}><span className="chevron" aria-hidden="true" /></button>
  </nav>;
}

function Brand() {
  return <div className="brand">
    <Image className="brand-mark" src="/favicon.svg" width={42} height={42} alt="Московский транспорт" unoptimized />
    <span>Ознакомление<br />с документами</span>
  </div>;
}

function Badge({ assignment, today }: { assignment: Assignment; today: string }) {
  const status = statusOf(assignment, today);
  const label = assignment.signing?.status === "processing" ? "Обрабатывается" :
    assignment.signing?.status === "failed" ? "Ошибка подписи" : statusLabels[status];
  return <span className={"badge " + status}><i aria-hidden="true" />{label}</span>;
}

function CellLabel({ children }: { children: string }) {
  return <span className="cell-label" aria-hidden="true">{children}</span>;
}

function Login({ data, onLogin }: { data: CabinetData; onLogin: (credentials: { login: string; password: string }) => Promise<void> }) {
  const reduceMotion = useReducedMotion();
  const activePeople = data.people.filter((item) => !item.removed);
  const sampleEmployee = activePeople.find((item) => item.id === "anna") ?? activePeople[0];
  const otherEmployee = activePeople.find((item) => item.id === "ivan" && item.id !== sampleEmployee?.id);
  const [login, setLogin] = useState(sampleEmployee?.login ?? "admin");
  const [password, setPassword] = useState("demo");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await onLogin({ login, password });
    } catch (error) {
      setError(errorMessage(error, "Не удалось войти. Попробуйте ещё раз."));
    } finally {
      setPending(false);
    }
  }
  return <main className="login-shell">
    <section className="login-main">
      <Brand />
      <motion.div className="login-form" initial={reduceMotion ? false : { opacity: 0.88, y: 7 }}
        animate={{ opacity: 1, y: 0 }} transition={reduceMotion ? { duration: 0 } : reveal}>
        <h1>Вход в&nbsp;кабинет</h1>
        <p className="muted login-intro">Войдите, чтобы просмотреть назначенные документы и сроки ознакомления.</p>
        <form onSubmit={submit} className="fields" aria-busy={pending}>
          <label>Логин<input autoComplete="username" required value={login} onChange={(event) => { setLogin(event.target.value); setError(""); }} /></label>
          <label>Пароль<input autoComplete="current-password" required type="password" value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary login-button" type="submit" disabled={pending}>
            {pending ? "Входим…" : "Войти"}
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M10 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H10" />
              <path d="M3 12h12m-4-4 4 4-4 4" />
            </svg>
          </button>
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

function SigningDialog({ onCancel, onSign, fallbackFocus }: {
  onCancel: () => void; onSign: () => Promise<void>; fallbackFocus: RefObject<HTMLElement | null>;
}) {
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setProcessing(true);
    setError("");
    try {
      await onSign();
    } catch (error) {
      setError(errorMessage(error, "Не удалось запустить подписание. Попробуйте ещё раз."));
    } finally {
      setProcessing(false);
    }
  }
  return <AnimatedDialog titleId="sign-title" fallbackFocus={fallbackFocus} busy={processing} onDismiss={onCancel}>
    <p className="eyebrow">Демонстрационный режим</p>
    <h2 id="sign-title">Подтвердить ознакомление?</h2>
    <p className="muted">Результат сохранится в тестовом журнале. Электронная подпись и запись в 1С имитируются.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button className="secondary" disabled={processing} onClick={onCancel}>Отмена</button><button className="primary" disabled={processing} onClick={confirm}>{processing ? "Запускаем…" : "Подтвердить"}</button></div>
  </AnimatedDialog>;
}

export function Cabinet() {
  return <MotionConfig reducedMotion="user"><CabinetContent /></MotionConfig>;
}

function CabinetContent() {
  const reduceMotion = useReducedMotion();
  const mainRef = useRef<HTMLElement>(null);
  const listTitleRef = useRef<HTMLHeadingElement>(null);
  const [data, setData] = useState<CabinetData | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [actionError, setActionError] = useState("");
  const [screen, setScreen] = useState<Screen>("documents");
  const [returnScreen, setReturnScreen] = useState<Screen>("documents");
  const [detail, setDetail] = useState("");
  const [signing, setSigning] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [documentFilter, setDocumentFilter] = useState("all");
  const [documentQuery, setDocumentQuery] = useState("");
  const [documentPage, setDocumentPage] = useState(1);
  const [revisionFilter, setRevisionFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [docChoice, setDocChoice] = useState("fire");
  const [revisionChoice, setRevision] = useState(1);
  const [recipientMode, setRecipientMode] = useState<Recipient["mode"]>("person");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    let firstRead = true;
    async function refresh() {
      try {
        const next = await api.read();
        if (!active) return;
        setData(next.data);
        setSession(next.session);
        setLoadError("");
        if (!next.session) setSigning(false);
        if (firstRead && next.session) setScreen(nav[next.session.role][0]);
        firstRead = false;
      } catch (error) {
        if (active) setLoadError(errorMessage(error, "Не удалось загрузить данные кабинета."));
      }
    }
    void refresh();
    const unsubscribe = api.subscribe?.(refresh);
    return () => { active = false; unsubscribe?.(); };
  }, [refreshKey]);

  const awaitingSignature = Boolean(session && data?.assignments.some((item) => item.signing?.status === "processing"));
  useEffect(() => {
    if (!awaitingSignature) return;
    let active = true;
    let timeout: number;
    async function check() {
      try {
        const next = await api.read();
        if (!active) return;
        setData(next.data);
        setSession(next.session);
        setLoadError("");
      } catch (error) {
        if (active) setLoadError(errorMessage(error, "Не удалось обновить статус подписи. Повторяем запрос."));
      }
      if (active) timeout = window.setTimeout(check, 500);
    }
    timeout = window.setTimeout(check, 500);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [awaitingSignature]);

  function navigate(next: Screen) {
    if ((screen === "documents" && next === "history") || (screen === "history" && next === "documents")) {
      setDocumentQuery("");
      setDocumentPage(1);
    }
    setScreen(next);
    setNotice("");
    setActionError("");
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  }
  async function enter(credentials: { login: string; password: string }) {
    const next = await api.login(credentials);
    setData(next.data);
    setSession(next.session);
    setSigning(false);
    setStatusFilter("all");
    setDocumentFilter("all");
    setDocumentQuery("");
    setDocumentPage(1);
    setRevisionFilter("all");
    setDepartmentFilter("all");
    navigate(nav[next.session.role][0]);
  }
  async function exit() {
    setLoggingOut(true);
    setActionError("");
    try {
      await api.logout();
      setSession(null);
      setSigning(false);
    } catch (error) {
      setActionError(errorMessage(error, "Не удалось выйти. Попробуйте ещё раз."));
    } finally {
      setLoggingOut(false);
    }
  }
  if (!data) return <main className="loading" aria-busy={!loadError}><Brand />{loadError && <div>
    <p className="form-error" role="alert">{loadError}</p><button className="secondary" onClick={() => { setLoadError(""); setRefreshKey((key) => key + 1); }}>Повторить</button>
  </div>}</main>;
  if (!session) return <Login data={data} onLogin={enter} />;

  const documentsById = new Map(data.documents.map((item) => [item.id, item]));
  const documentOptions = data.documents.map((item) => ({ value: item.id, label: item.title, detail: item.code + " · " + item.area }));
  const journalRevisionOptions = [allOptions, ...Array.from(new Set(data.documents.flatMap((item) => item.revisions)))
    .map((revision) => ({ value: String(revision), label: String(revision) }))];
  const chosenDocument = documentsById.get(docChoice) ?? data.documents[0];
  const revision = chosenDocument?.revisions.includes(revisionChoice) ? revisionChoice : chosenDocument?.revisions[0];
  const person = data.people.find((item) => item.id === session.person);
  const mine = data.assignments.filter((item) => item.person === session.person).sort((a, b) => a.due.localeCompare(b.due));
  const complete = mine.filter((item) => item.signed).length;
  const completion = mine.length ? complete / mine.length : 0;
  const query = normalizeSearch(documentQuery);
  const searchTerms = query ? query.split(" ") : [];
  const matches = !query ? mine : mine.filter((item) => {
    const doc = documentsById.get(item.document);
    const searchable = normalizeSearch(`${doc?.title ?? ""} ${doc?.code ?? ""} ${doc?.area ?? ""} редакция ${item.revision}`);
    return searchTerms.every((term) => searchable.includes(term));
  });
  const openMatches = matches.filter((item) => !item.signed);
  const overdue = openMatches.filter((item) => statusOf(item, data.today) === "overdue").length;
  const soon = openMatches.filter((item) => statusOf(item, data.today) === "soon").length;
  const visible = screen === "history" ? matches.filter((item) => item.signed) :
    openMatches.filter((item) => documentFilter === "all" || statusOf(item, data.today) === documentFilter);
  const pageCount = Math.max(1, Math.ceil(visible.length / documentsPerPage));
  const page = Math.min(documentPage, pageCount);
  const pageStart = (page - 1) * documentsPerPage;
  const visiblePage = visible.slice(pageStart, pageStart + documentsPerPage);
  const current = mine.find((item) => item.id === detail);
  const document = current ? documentsById.get(current.document) : undefined;
  const activePeople = data.people.filter((item) => !item.removed);
  const groups = [...new Set(activePeople.map((item) => recipientMode === "department" ? item.department : item.position))];
  const recipient: Recipient = recipientMode === "person" ? { mode: "person", ids: selected } : { mode: recipientMode, value: group };
  const recipients = activePeople.filter((item) => matchesRecipient(item, recipient));
  const blockedRecipients = new Set(data.assignments
    .filter((item) => item.document === chosenDocument?.id && item.revision === revision)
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

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosenDocument || revision === undefined) return;
    const due = String(new FormData(event.currentTarget).get("due") ?? "");
    setSubmitting(true);
    setActionError("");
    try {
      const result = await api.assign({ document: chosenDocument.id, revision, recipient, due });
      setData(result.data);
      if (!result.created) {
        setActionError("Назначения не созданы. Проверьте получателей и выбранную редакцию.");
        return;
      }
      navigate("journal");
      resetJournalFilters();
      setSelected([]);
      setGroup("");
      setNotice(`Новых назначений: ${result.created}.` + (result.skipped ? ` Пропущено: ${result.skipped}.` : ""));
    } catch (error) {
      setActionError(errorMessage(error, "Не удалось назначить документ. Попробуйте ещё раз."));
    } finally {
      setSubmitting(false);
    }
  }

  const exportJournal = () => {
    const quote = (value: string | number) => {
      const text = String(value);
      const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const rows = journal.map((item) => [
      data.people.find((p) => p.id === item.person)?.name ?? "", documentsById.get(item.document)?.title ?? item.document,
      item.revision, item.due, statusLabels[statusOf(item, data.today)], item.signed ?? "",
    ].map(quote).join(";"));
    const url = URL.createObjectURL(new Blob(["\uFEFFСотрудник;Документ;Редакция;Срок;Статус;Дата подтверждения\r\n" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = "journal-demo.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <div className="app-shell">
    <a className="skip-link" href="#main">К содержанию</a>
    <header className="top"><div className="top-inner"><Brand /><div className="top-user"><span className="demo-tag">Демо</span><span className="identity">{person?.name ?? accounts.find((a) => a.role === session.role)?.label}</span><button className="secondary exit" disabled={loggingOut} onClick={exit}>Выйти</button></div></div></header>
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
        {loadError && <p className="form-error" role="alert">{loadError}</p>}
        {actionError && <p className="form-error" role="alert">{actionError}</p>}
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
            <div className="section-head"><h2 id="list-title" ref={listTitleRef} tabIndex={-1}>{screen === "history" ? "Завершённые документы" : "Требуют ознакомления"} <small>{visible.length}</small></h2>
              {screen === "documents" && <FilterTabs label="Фильтр документов" value={documentFilter}
                options={[
                  { id: "all", label: "Все", count: openMatches.length },
                  { id: "overdue", label: "Просрочено", count: overdue },
                  { id: "soon", label: "Срок скоро", count: soon },
                ]} onChange={(id) => {
                  setDocumentFilter(id);
                  setDocumentPage(1);
                }} />}
            </div>
            <label className="document-search">Поиск по документам
              <input type="search" value={documentQuery} placeholder="Название, номер или редакция" onChange={(event) => {
                setDocumentQuery(event.target.value);
                setDocumentPage(1);
              }} />
            </label>
            <p className={pageCount > 1 ? "document-result-count muted" : "sr-only"} role="status">{pageCount > 1
              ? `Показано ${pageStart + 1}–${pageStart + visiblePage.length} из ${visible.length}`
              : `Документов в списке: ${visible.length}`}</p>
            <div className="document-list">
              {visible.length === 0 && <div className="empty">
                <p>{query ? "По вашему запросу ничего не найдено." : screen === "history" ? "Завершённых ознакомлений пока нет." : "Заданий с таким статусом нет."}</p>
                {query && <button className="secondary" onClick={() => { setDocumentQuery(""); setDocumentPage(1); }}>Очистить поиск</button>}
                {screen === "documents" && documentFilter !== "all" &&
                  <button className="secondary" onClick={() => { setDocumentFilter("all"); setDocumentPage(1); }}>Сбросить фильтр статуса</button>}
              </div>}
              {visiblePage.map((item, index) => {
                const doc = documentsById.get(item.document);
                return <motion.button className="document-row" data-status={statusOf(item, data.today)} key={item.id}
                  {...rowMotion(index, reduceMotion)}
                  onClick={() => { setDetail(item.id); setReturnScreen(screen); navigate("detail"); }}>
                  <span className="file-icon" aria-hidden="true"><i /></span>
                  <span className="doc-info">{doc && <span className="doc-type">{doc.area} <span>·</span> {doc.code}</span>}<strong>{doc?.title ?? "Документ недоступен"}</strong><span className="doc-type">Редакция {item.revision}</span></span>
                  <span className="doc-date"><span>{item.signed ? "Подтверждено" : "Срок ознакомления"}</span><strong>{dateLabel(item.signed ?? item.due)}</strong></span>
                  <Badge assignment={item} today={data.today} /><span className="row-arrow chevron" aria-hidden="true" />
                </motion.button>;
              })}
            </div>
            {pageCount > 1 && <DocumentPagination page={page} count={pageCount} onChange={(next) => {
              if (next === page) return;
              setDocumentPage(next);
              listTitleRef.current?.focus();
            }} />}
          </section>
        </>}

        {screen === "detail" && current && document && <>
          <button className="back" onClick={() => navigate(returnScreen)}>← {titles[returnScreen]}</button>
          <div className="page-head detail-head"><h1>{document.title}</h1><div className="detail-meta"><span>{document.code} · Редакция {current.revision}</span><span>До {dateLabel(current.due)}</span><Badge assignment={current} today={data.today} /></div></div>
          {notice && <p className="notice" role="status">{notice}</p>}
          <motion.div className="reader" initial={reduceMotion ? false : { opacity: 0.88, y: 8 }}
            animate={{ opacity: 1, y: 0 }} transition={reduceMotion ? { duration: 0 } : reveal}>
            <div className="reader-bar"><strong>Просмотр документа</strong>{current.pdfUrl && <a href={current.pdfUrl} target="_blank" rel="noreferrer">Открыть PDF ↗</a>}</div>
            <article className="paper"><p className="eyebrow">{document.code} · Редакция {current.revision} · Тестовый документ</p><h2>{document.title}</h2>{document.sections.map(([title, body]) => <section key={title}><h3>{title}</h3><p>{body}</p></section>)}{current.revision === 2 && <section><h3>Изменения в редакции 2</h3><p>Добавлено требование повторно проверять доступность эвакуационных выходов после работ на участке.</p></section>}</article>
          </motion.div>
          <div className="sign-bar">
            {current.signed ? <strong role="status">Ознакомление подтверждено {timestampLabel(current.signed)}</strong> :
              current.signing?.status === "processing" ? <p className="hint" role="status">Подпись обрабатывается. Результат появится здесь автоматически.</p> : <>
                {current.signing?.status === "failed" && <p className="form-error" role="alert">{current.signing.message ?? "Подтверждение подписи не получено."}</p>}
                <p className="hint">{person?.certificate ? "Подписание в тестовом режиме" : "ЭП не привязана. Обратитесь к администратору."}</p>
                <button className="primary" disabled={!person?.certificate} onClick={() => { setNotice(""); setSigning(true); }}>
                  {current.signing?.status === "failed" ? "Повторить подписание" : "Подписать ознакомление"}
                </button>
              </>}
          </div>
          <AnimatePresence>
            {signing && <SigningDialog key="signing" fallbackFocus={mainRef}
              onCancel={() => { setSigning(false); setNotice("Подписание отменено. Задание осталось открытым."); }}
              onSign={async () => {
                setData(await api.startSigning(current.id));
                setSigning(false);
              }} />}
          </AnimatePresence>
        </>}

        {screen === "detail" && (!current || !document) && <>
          <button className="back" onClick={() => navigate(returnScreen)}>← {titles[returnScreen]}</button>
          <p role="status">Документ недоступен.</p>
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
                {journal.map((item, index) => {
                  const employee = data.people.find((p) => p.id === item.person);
                  return <motion.tr key={item.id} role="row" {...rowMotion(index, reduceMotion)}>
                    <td role="cell"><CellLabel>Сотрудник</CellLabel><strong>{employee?.name}</strong><small>{employee?.department}</small>{employee?.removed && <small>Учётная запись удалена</small>}</td>
                    <td role="cell"><CellLabel>Документ</CellLabel>{documentsById.get(item.document)?.title ?? "Документ недоступен"}<small>Редакция {item.revision}</small></td>
                    <td role="cell"><CellLabel>Срок</CellLabel>{dateLabel(item.due)}</td>
                    <td role="cell"><CellLabel>Статус</CellLabel><Badge assignment={item} today={data.today} /></td>
                    <td role="cell"><CellLabel>Подтверждение</CellLabel>{item.signed ? timestampLabel(item.signed) : "—"}</td>
                  </motion.tr>;
                })}
              </tbody>
            </table>
          </div> : <div className="table-wrap empty" role="status">
            <p>{journalFiltered ? "По выбранным фильтрам назначений нет." : "Назначений пока нет."}</p>
          </div>}
          <label className="demo-time">Дата демо<input type="date" value={data.today} onChange={async (event) => {
            const today = event.target.value;
            if (!today) return;
            setActionError("");
            try {
              setData(await api.setDemoDate(today));
            } catch (error) {
              setActionError(errorMessage(error, "Не удалось изменить дату демо."));
            }
          }} /></label>
        </>}

        {screen === "assign" && <motion.div initial={reduceMotion ? false : { opacity: 0.7, y: 8 }}
          animate={{ opacity: 1, y: 0 }} transition={reduceMotion ? { duration: 0 } : reveal}>
          <button className="back" onClick={() => navigate("journal")}>← Журнал ознакомлений</button>
          <div className="page-head"><p className="eyebrow"><span className="red-line" /> Кабинет специалиста</p><h1>{titles.assign}</h1><p className="muted">Выберите редакцию документа, срок и получателей.</p></div>
          {chosenDocument ? <form onSubmit={assign} className="panel fields" aria-busy={submitting}>
            <SelectField label="Документ" value={chosenDocument.id} options={documentOptions}
              onChange={(value) => { setDocChoice(value); setRevision(documentsById.get(value)?.revisions[0] ?? 1); }} />
            <div className="two-fields">
              <SelectField label="Редакция" value={revision === undefined ? "" : String(revision)}
                options={chosenDocument.revisions.map((item) => ({ value: String(item), label: String(item) }))}
                onChange={(value) => setRevision(Number(value))} />
              <label>Срок ознакомления<input type="date" name="due" required /></label>
            </div>
            <SelectField label="Способ назначения" value={recipientMode} options={assignmentModes}
              onChange={(value) => {
                const mode = assignmentModes.find((item) => item.value === value);
                if (mode) { setRecipientMode(mode.value); setGroup(""); }
              }} />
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
              <button className="primary" disabled={submitting || revision === undefined || !newRecipients.length}>{submitting ? "Назначаем…" : "Назначить"}</button>
            </div>
          </form> : <p role="status">Нет документов для назначения.</p>}
        </motion.div>}

        {screen === "people" && <AccountAdmin people={data.people} changePerson={async (change) => setData(await api.changePerson(change))} />}
      </main>
    </div>
  </div>;
}
