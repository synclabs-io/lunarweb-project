import { z } from "zod";
import { materialSchema, sessionSchema, snapshotSchema } from "./types";
import type { PortalApi } from "./types";

const base = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(
  /\/$/,
  "",
);
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
let csrfToken = "";
const receiptSchema = z.object({
  status: z.literal("signed"),
  assignmentId: z.string(),
  signedAt: z.iso.datetime({ offset: true }),
});
const signingSchema = z.object({
  challengeId: z.string(),
  content: z.string(),
});
const proofSchema = z.object({
  signatureBase64: z
    .string()
    .min(4)
    .max(350000)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  thumbprint: z.string().regex(/^[0-9a-fA-F]{40}$/),
  signedContent: z.string(),
});
declare global {
  interface Window {
    lunarSigner?: {
      sign(content: string): Promise<z.infer<typeof proofSchema>>;
    };
  }
}
async function request(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<unknown> {
  if (!navigator.onLine)
    throw new Error(
      "Нет подключения к интернету. Повторите действие после восстановления соединения.",
    );
  let response: Response;
  try {
    response = await fetch(base + path, {
      method,
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(csrfToken && method !== "GET" ? { "X-CSRF-Token": csrfToken } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error(
      "Сервер недоступен. Проверьте соединение и повторите попытку.",
    );
  }
  if (!response.ok) {
    if (response.status === 401) {
      if (path !== "/session" && path !== "/auth/login")
        window.dispatchEvent(new Event("portal:unauthorized"));
      throw new ApiError(
        path === "/auth/login"
          ? "Проверьте логин и пароль."
          : "Сессия истекла. Войдите заново.",
        401,
      );
    }
    if (response.status === 409)
      throw new Error(
        "Данные изменились или такая запись уже существует. Обновите страницу.",
      );
    if (response.status === 400 || response.status === 422)
      throw new Error("Проверьте заполнение полей.");
    if (response.status === 429)
      throw new Error("Слишком много запросов. Повторите попытку позже.");
    if (response.status === 403)
      throw new Error("Недостаточно прав для этого действия.");
    if (response.status === 404 || response.status === 501)
      throw new Error("Эта функция пока недоступна на сервере.");
    throw new Error("Не удалось выполнить действие. Повторите попытку позже.");
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new Error("Сервер вернул некорректный ответ.");
  }
}
export const httpApi: PortalApi = {
  async session() {
    let result: unknown;
    try {
      result = await request("/session");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        csrfToken = "";
        return null;
      }
      throw e;
    }
    if (result === null) return null;
    const data = sessionSchema
      .safeExtend({ csrfToken: z.string().min(1) })
      .parse(result);
    csrfToken = data.csrfToken;
    return data;
  },
  async snapshot() {
    return snapshotSchema.parse(await request("/dashboard"));
  },
  async login(login, password) {
    const data = sessionSchema
      .safeExtend({ csrfToken: z.string().min(1) })
      .parse(await request("/auth/login", "POST", { login, password }));
    csrfToken = data.csrfToken;
    return data;
  },
  async logout() {
    await request("/auth/logout", "POST");
    csrfToken = "";
  },
  async sign(id) {
    if (!window.lunarSigner)
      throw new Error(
        "Средство электронной подписи не подключено. Обратитесь к администратору.",
      );
    const challenge = signingSchema.parse(
      await request(`/assignments/${encodeURIComponent(id)}/signing-payload`),
    );
    const proof = proofSchema.parse(
      await window.lunarSigner.sign(challenge.content),
    );
    if (proof.signedContent !== challenge.content)
      throw new Error(
        "Подписанное содержимое изменилось. Откройте документ заново.",
      );
    const receipt = receiptSchema.parse(
      await request(
        `/assignments/${encodeURIComponent(id)}/acknowledgments`,
        "POST",
        { challengeId: challenge.challengeId, ...proof },
      ),
    );
    if (receipt.assignmentId !== id)
      throw new Error(
        "Сервер подтвердил другое назначение. Обновите страницу.",
      );
  },
  async assign(input) {
    return z
      .object({ created: z.number().int().nonnegative() })
      .parse(await request("/assignments", "POST", input)).created;
  },
  async savePerson(input, id) {
    await request(
      id ? `/people/${encodeURIComponent(id)}` : "/people",
      id ? "PATCH" : "POST",
      input,
    );
  },
  async patchPerson(id, patch) {
    await request(`/people/${encodeURIComponent(id)}`, "PATCH", patch);
  },
  async material(id) {
    return materialSchema.parse(
      await request(`/assignments/${encodeURIComponent(id)}/document`),
    );
  },
};
