import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaControls } from "./PwaControls";

const worker = vi.hoisted(() => ({
  refresh: false,
  dismiss: vi.fn(),
  update: vi.fn(),
}));
vi.mock("virtual:pwa-register/react", () => ({
  useRegisterSW: () => ({
    needRefresh: [worker.refresh, worker.dismiss],
    updateServiceWorker: worker.update,
  }),
}));

beforeEach(() => {
  worker.refresh = false;
  worker.update.mockReset().mockResolvedValue(undefined);
  worker.dismiss.mockReset();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  vi.stubGlobal(
    "matchMedia",
    vi
      .fn()
      .mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PWA controls", () => {
  it("does not offer an unsupported install prompt", () => {
    render(<PwaControls />);
    expect(
      screen.queryByRole("button", { name: "Установить приложение" }),
    ).not.toBeInTheDocument();
  });
  it("uses the native install prompt after a user click", async () => {
    render(<PwaControls />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Установить приложение" }),
    );
    expect(prompt).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: "Установить приложение" }),
    ).not.toBeInTheDocument();
  });
  it("hides installation controls after installation", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    render(<PwaControls />);
    expect(
      screen.getByRole("button", { name: "Установить приложение" }),
    ).toBeVisible();
    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(
      screen.queryByRole("button", { name: "Установить приложение" }),
    ).not.toBeInTheDocument();
  });
  it("shows Safari instructions on iPhone", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    render(<PwaControls />);
    await userEvent.click(
      screen.getByRole("button", { name: "Установить приложение" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Safari");
    expect(screen.getByRole("status")).toHaveTextContent("Домой");
  });
  it("reports offline state and clears it when the connection returns", () => {
    render(<PwaControls />);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status")).toHaveTextContent("Нет подключения");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it("updates only after explicit user action", async () => {
    worker.refresh = true;
    render(<PwaControls />);
    expect(worker.update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Обновить" }));
    expect(worker.update).toHaveBeenCalledWith(true);
  });
  it("allows deferring an update", async () => {
    worker.refresh = true;
    render(<PwaControls />);
    await userEvent.click(screen.getByRole("button", { name: "Позже" }));
    expect(worker.dismiss).toHaveBeenCalledWith(false);
    expect(worker.update).not.toHaveBeenCalled();
  });
});
