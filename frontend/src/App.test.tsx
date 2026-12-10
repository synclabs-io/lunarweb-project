import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App";
import { PortalProvider } from "./lib/portal";
import { httpApi } from "./lib/http-api";
import type { Snapshot } from "./lib/types";

const state: Snapshot = {
  today: "2026-12-10",
  people: [
    {
      id: "p1",
      employeeNumber: "000001",
      name: "Тестовый сотрудник",
      login: "person@example.test",
      position: "Инженер",
      department: "Отдел",
      certificate: true,
    },
  ],
  documents: [
    {
      id: "d1",
      code: "ОТ-01",
      title: "Документ из API",
      area: "Охрана труда",
      revisions: ["1"],
    },
  ],
  assignments: [
    {
      id: "a1",
      person: "p1",
      document: "d1",
      revision: "1",
      due: "2026-12-11",
    },
  ],
};
function start(path = "/login") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PortalProvider>
        <App />
      </PortalProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(httpApi, "session").mockResolvedValue(null);
  vi.spyOn(httpApi, "snapshot").mockResolvedValue(structuredClone(state));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("portal", () => {
  it("shows an empty login form without test accounts", async () => {
    start();
    expect(
      await screen.findByRole("heading", { name: /Вход в\sкабинет/ }),
    ).toBeVisible();
    expect(screen.getByLabelText("Логин")).toHaveValue("");
    expect(screen.getByLabelText("Пароль")).toHaveValue("");
    expect(screen.queryByText("Тестовые роли")).not.toBeInTheDocument();
  });
  it("logs in through the API and displays server assignments", async () => {
    const login = vi
      .spyOn(httpApi, "login")
      .mockResolvedValue({ role: "employee", person: "p1" });
    start();
    await screen.findByLabelText("Логин");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Логин"), "person@example.test");
    await user.type(screen.getByLabelText("Пароль"), "password");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(
      await screen.findByRole("heading", { name: "Мои документы" }),
    ).toBeVisible();
    expect(screen.getByText("Документ из API")).toBeVisible();
    expect(login).toHaveBeenCalledWith("person@example.test", "password");
  });
  it("shows login errors without creating a local session", async () => {
    vi.spyOn(httpApi, "login").mockRejectedValue(
      new Error("Проверьте логин и пароль."),
    );
    start();
    await screen.findByLabelText("Логин");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Логин"), "user");
    await user.type(screen.getByLabelText("Пароль"), "wrong");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Проверьте логин и пароль.",
    );
    expect(screen.queryByText("Выйти")).not.toBeInTheDocument();
  });
  it("does not expose administrator screens to employees", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "employee",
      person: "p1",
    });
    start("/people");
    expect(
      await screen.findByRole("heading", { name: "Мои документы" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Добавить сотрудника" }),
    ).not.toBeInTheDocument();
  });
  it("does not enable signing when a different revision is returned", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
      canSign: true,
    });
    vi.spyOn(httpApi, "material").mockResolvedValue({
      assignmentId: "a1",
      documentId: "d1",
      revision: "2",
      title: "Другой текст",
      sections: [],
      hasFile: false,
    });
    start("/documents/a1");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Редакция документа не соответствует назначению",
    );
    expect(
      screen.getByRole("button", { name: "Подписать документ" }),
    ).toBeDisabled();
    expect(screen.queryByText("Другой текст")).not.toBeInTheDocument();
  });
  it("loads material for the exact assignment from the server", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "employee",
      person: "p1",
    });
    const material = vi.spyOn(httpApi, "material").mockResolvedValue({
      assignmentId: "a1",
      documentId: "d1",
      revision: "1",
      title: "Документ из API",
      sections: [["Раздел", "Материал из сервера"]],
      hasFile: false,
    });
    start("/documents/a1");
    expect(await screen.findByText("Материал из сервера")).toBeVisible();
    expect(material).toHaveBeenCalledWith("a1");
    expect(
      screen.queryByRole("button", { name: /Подписать/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Документ подписывает администратор."),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /Открыть PDF/ }),
    ).not.toBeInTheDocument();
  });
  it("shows all assigned documents to an administrator", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
      canSign: true,
    });
    start("/documents");
    expect(
      await screen.findByRole("heading", { name: "Документы на подпись" }),
    ).toBeVisible();
    expect(screen.getByText("Документ из API")).toBeVisible();
    expect(screen.getByText("Сотрудник: Тестовый сотрудник")).toBeVisible();
  });
  it("shows employees and search without account editing actions", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
    });
    start("/people");
    expect(
      await screen.findByRole("heading", { name: "Сотрудники" }),
    ).toBeVisible();
    expect(screen.getByText("Тестовый сотрудник")).toBeVisible();
    expect(screen.getByText("000001")).toBeVisible();
    for (const name of [
      "Добавить сотрудника",
      "Изменить",
      "Удалить",
      "Восстановить",
    ]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    const user = userEvent.setup();
    await user.type(screen.getByRole("searchbox"), "unknown");
    expect(screen.getByText("Сотрудники не найдены.")).toBeVisible();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "000001");
    expect(screen.getByText("Тестовый сотрудник")).toBeVisible();
  });
  it("redirects the old assignment form route to the read-only journal", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({ role: "specialist" });
    start("/assign");
    expect(
      await screen.findByRole("heading", { name: "Журнал ознакомлений" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Новое назначение" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Назначить" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Скачать CSV" })).toBeEnabled();
  });
  it("redirects administrators from the old assignment form to documents", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
    });
    start("/assign");
    expect(
      await screen.findByRole("heading", { name: "Документы на подпись" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Новое назначение" }),
    ).not.toBeInTheDocument();
  });
  it("lets the administrator sign a document assigned to an employee", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
      canSign: true,
    });
    vi.spyOn(httpApi, "material").mockResolvedValue({
      assignmentId: "a1",
      documentId: "d1",
      revision: "1",
      title: "Документ из API",
      sections: [["Раздел", "Материал из сервера"]],
      hasFile: false,
    });
    const sign = vi.spyOn(httpApi, "sign").mockResolvedValue(undefined);
    start("/documents/a1");
    await screen.findByText("Материал из сервера");
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Подписать документ" }),
    );
    await user.click(screen.getByRole("button", { name: "Подтвердить" }));
    expect(sign).toHaveBeenCalledWith("a1");
    expect(
      await screen.findByText("Документ подписан администратором."),
    ).toBeVisible();
  });
  it("disables administrator signing until their certificate is configured", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "admin",
      person: "administrator",
      canSign: false,
    });
    vi.spyOn(httpApi, "material").mockResolvedValue({
      assignmentId: "a1",
      documentId: "d1",
      revision: "1",
      title: "Документ из API",
      sections: [],
      hasFile: false,
    });
    start("/documents/a1");
    expect(
      await screen.findByText("Сертификат администратора не настроен."),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Подписать документ" }),
    ).toBeDisabled();
  });
  it("does not let employees open another employee's document", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "employee",
      person: "other-person",
    });
    const material = vi.spyOn(httpApi, "material");
    start("/documents/a1");
    expect(
      await screen.findByRole("heading", { name: "Документ недоступен" }),
    ).toBeVisible();
    expect(material).not.toHaveBeenCalled();
  });
  it("keeps the login design available when the server is unavailable", async () => {
    vi.mocked(httpApi.session).mockRejectedValue(
      new Error("Сервер недоступен."),
    );
    start();
    expect(await screen.findByLabelText("Логин")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Сервер недоступен.");
  });
  it("clears protected data when the session expires", async () => {
    vi.mocked(httpApi.session).mockResolvedValue({
      role: "employee",
      person: "p1",
    });
    start("/documents");
    await screen.findByText("Документ из API");
    window.dispatchEvent(new Event("portal:unauthorized"));
    await waitFor(() =>
      expect(screen.queryByText("Документ из API")).not.toBeInTheDocument(),
    );
    expect(await screen.findByLabelText("Логин")).toBeVisible();
  });
});
