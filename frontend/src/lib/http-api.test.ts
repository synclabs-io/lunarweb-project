import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { httpApi } from "./http-api";

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.lunarSigner;
});

describe("HTTP API", () => {
  it("treats a 401 session check as logged out", async () => {
    fetchMock.mockResolvedValue(json({}, 401));
    expect(await httpApi.session()).toBeNull();
  });
  it("does not treat a server outage as a missing session", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await expect(httpApi.session()).rejects.toThrow("Сервер недоступен");
  });
  it("uses cookie sessions and sends the CSRF token for mutations", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ role: "admin", csrfToken: "csrf-test" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await httpApi.login("admin", "password");
    await httpApi.logout();
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("include");
    expect(fetchMock.mock.calls[0][1]?.body).toBe(
      JSON.stringify({ login: "admin", password: "password" }),
    );
    expect(fetchMock.mock.calls[1][1]?.headers).toHaveProperty(
      "X-CSRF-Token",
      "csrf-test",
    );
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
  it("notifies the app when an authenticated request expires", async () => {
    const expired = vi.fn();
    window.addEventListener("portal:unauthorized", expired);
    fetchMock.mockResolvedValue(json({}, 401));
    await expect(httpApi.snapshot()).rejects.toThrow("Сессия истекла");
    expect(expired).toHaveBeenCalledOnce();
    window.removeEventListener("portal:unauthorized", expired);
  });
  it("rejects malformed dashboard responses", async () => {
    fetchMock.mockResolvedValue(json({ assignments: [] }));
    await expect(httpApi.snapshot()).rejects.toThrow();
  });
  it("does not report missing server methods as success", async () => {
    fetchMock.mockResolvedValue(json({}, 404));
    await expect(
      httpApi.assign({
        document: "d1",
        revision: "1",
        due: "2026-12-20",
        people: ["p1"],
      }),
    ).rejects.toThrow("пока недоступна");
  });
  it("safely encodes assignment IDs", async () => {
    fetchMock.mockResolvedValue(
      json({
        assignmentId: "id/1",
        documentId: "d1",
        revision: "1",
        title: "Документ",
        sections: [],
      }),
    );
    await httpApi.material("id/1");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/v1/assignments/id%2F1/document",
    );
  });
});
describe("offline behavior", () => {
  it("does not send or queue mutations while offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(
      httpApi.assign({
        document: "d1",
        revision: "1",
        due: "2026-12-20",
        people: ["p1"],
      }),
    ).rejects.toThrow("Нет подключения");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("requests personal data without browser caching", async () => {
    fetchMock.mockResolvedValue(json({}, 401));
    await httpApi.session();
    expect(fetchMock.mock.calls[0][1]?.cache).toBe("no-store");
  });
});

describe("electronic signing", () => {
  it("does not send an acknowledgment without a signing provider", async () => {
    await expect(httpApi.sign("a1")).rejects.toThrow(
      "Средство электронной подписи не подключено",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("refuses a signature for altered content", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ challengeId: "c1", content: "canonical content" }),
    );
    window.lunarSigner = {
      sign: vi.fn().mockResolvedValue({
        signedContent: "different content",
        signatureBase64: "c2ln",
        thumbprint: "a".repeat(40),
      }),
    };
    await expect(httpApi.sign("a1")).rejects.toThrow(
      "Подписанное содержимое изменилось",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not accept a queued acknowledgment as a signed result", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ challengeId: "c1", content: "canonical content" }),
      )
      .mockResolvedValueOnce(json({ status: "pending" }, 202));
    window.lunarSigner = {
      sign: vi.fn().mockResolvedValue({
        signedContent: "canonical content",
        signatureBase64: "c2ln",
        thumbprint: "a".repeat(40),
      }),
    };
    await expect(httpApi.sign("a1")).rejects.toThrow();
  });
  it("sends proof only after signing the exact server content", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ challengeId: "c1", content: "canonical content" }),
      )
      .mockResolvedValueOnce(
        json({
          status: "signed",
          assignmentId: "a1",
          signedAt: "2026-12-10T09:00:00Z",
        }),
      );
    const proof = {
      signedContent: "canonical content",
      signatureBase64: "c2ln",
      thumbprint: "a".repeat(40),
    };
    window.lunarSigner = { sign: vi.fn().mockResolvedValue(proof) };
    await httpApi.sign("a1");
    expect(window.lunarSigner.sign).toHaveBeenCalledWith("canonical content");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/v1/assignments/a1/acknowledgments",
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      challengeId: "c1",
      ...proof,
    });
  });
});
