import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Badge, Modal, Notice } from "../components/ui";
import { formatDate, formatDateTime } from "../lib/domain";
import { httpApi } from "../lib/http-api";
import { errorMessage, usePortal } from "../lib/portal";
import type { Material } from "../lib/types";

export function DocumentPage() {
  const { id } = useParams();
  const { data, session, mutate } = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  const [material, setMaterial] = useState<Material | null>(null);
  const [loadError, setLoadError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const administrator = session?.role === "admin";
  const assignment = data?.assignments.find(
    (a) => a.id === id && (administrator || a.person === session?.person),
  );
  const document = data?.documents.find((d) => d.id === assignment?.document);
  const person = data?.people.find((p) => p.id === assignment?.person);
  const back = location.state?.from === "/history" ? "/history" : "/documents";
  useEffect(() => {
    let active = true;
    setMaterial(null);
    setLoadError("");
    setConfirm(false);
    setNotice("");
    if (assignment)
      void httpApi
        .material(assignment.id)
        .then((result) => {
          if (!active) return;
          if (
            result.assignmentId !== assignment.id ||
            result.documentId !== assignment.document ||
            result.revision !== assignment.revision
          )
            throw new Error("Редакция документа не соответствует назначению.");
          setMaterial(result);
        })
        .catch((e) => {
          if (active) setLoadError(errorMessage(e));
        });
    return () => {
      active = false;
    };
  }, [assignment?.id, assignment?.document, assignment?.revision]);
  if (!assignment || !document || !data)
    return (
      <div className="empty">
        <h1>Документ недоступен</h1>
        <p>Назначение не найдено или у вас нет к нему доступа.</p>
        <button className="secondary" onClick={() => navigate("/documents")}>
          Мои документы
        </button>
      </div>
    );
  async function sign() {
    setBusy(true);
    setError("");
    try {
      await mutate((api) => api.sign(assignment!.id));
      setConfirm(false);
      setNotice("Документ подписан администратором.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function cancel() {
    setConfirm(false);
    setError("");
    setNotice("Подписание отменено. Задание осталось открытым.");
  }
  const pdfUrl = `${(import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "")}/assignments/${encodeURIComponent(assignment.id)}/file`;
  return (
    <>
      <button className="back" onClick={() => navigate(back)}>
        ← {back === "/history" ? "История" : "Мои документы"}
      </button>
      <div className="page-head detail-head">
        <h1>{material?.title ?? document.title}</h1>
        <div className="detail-meta">
          <span>
            {document.code} · Редакция {assignment.revision}
          </span>
          <span>До {formatDate(assignment.due)}</span>
          {administrator && (
            <span>Сотрудник: {person?.name ?? "Не указан"}</span>
          )}
          <Badge assignment={assignment} today={data.today} />
        </div>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {loadError && <Notice error>{loadError}</Notice>}
      <div className="reader animate-enter" aria-busy={!material && !loadError}>
        <div className="reader-bar">
          <strong>Просмотр документа</strong>
          {material?.hasFile && (
            <a href={pdfUrl} target="_blank" rel="noreferrer">
              Открыть PDF ↗
            </a>
          )}
        </div>
        {material ? (
          <article className="paper">
            <p className="eyebrow">
              {document.code} · Редакция {assignment.revision}
            </p>
            <h2>{material.title}</h2>
            {material.sections.map(([title, body], index) => (
              <section key={`${index}-${title}`}>
                <h3>{title}</h3>
                <p className="whitespace-pre-wrap">{body}</p>
              </section>
            ))}
          </article>
        ) : (
          <div className="empty">
            <p>
              {loadError
                ? "Не удалось загрузить документ."
                : "Загружаем документ…"}
            </p>
          </div>
        )}
      </div>
      <div className="sign-bar">
        {assignment.signed ? (
          <strong>Документ подписан {formatDateTime(assignment.signed)}</strong>
        ) : administrator ? (
          <>
            <p className="hint">
              {session?.canSign
                ? "Подписание электронной подписью"
                : "Сертификат администратора не настроен."}
            </p>
            <button
              className="primary"
              disabled={!session?.canSign || !material}
              onClick={() => {
                setNotice("");
                setError("");
                setConfirm(true);
              }}
            >
              Подписать документ
            </button>
          </>
        ) : (
          <p className="hint">Документ подписывает администратор.</p>
        )}
      </div>
      {confirm && (
        <Modal title="Подписать документ?" onClose={cancel} busy={busy}>
          <p className="muted">
            Проверьте документ и подтвердите подписание электронной подписью.
          </p>
          {error && <Notice error>{error}</Notice>}
          <div className="form-actions">
            <button className="secondary" disabled={busy} onClick={cancel}>
              Отмена
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void sign()}
            >
              {busy ? "Проверяем…" : "Подтвердить"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
