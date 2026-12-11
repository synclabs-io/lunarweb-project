import { CabinetError, matchesRecipient, type Assignment, type CabinetApi, type CabinetData, type Session } from "./cabinet-api";
import { accounts, demo, documents } from "./demo-data";

const DATA_KEY = "drivehack-prototype-v1";
const SESSION_KEY = "drivehack-session";
type DemoAssignment = Assignment & { finishSigningAt?: number };
type DemoState = Omit<CabinetData, "documents" | "assignments"> & { assignments: DemoAssignment[] };

function readStored<T>(storage: Storage, key: string, fallback: T): T {
  const value = storage.getItem(key);
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function save(data: DemoState) {
  localStorage.setItem(DATA_KEY, JSON.stringify(data));
  return data;
}

function toCabinetData(data: DemoState): CabinetData {
  return { ...data, documents, assignments: data.assignments.map((item) => {
    const assignment = { ...item, pdfUrl: `/documents/${item.document}-${item.revision}.pdf` };
    delete assignment.finishSigningAt;
    return assignment;
  }) };
}

function readData(): DemoState {
  const data = readStored<DemoState>(localStorage, DATA_KEY, demo);
  const now = Date.now();
  if (!data.assignments.some((item) => item.finishSigningAt !== undefined && item.finishSigningAt <= now)) return data;

  const assignments = data.assignments.map((item) => {
    if (item.finishSigningAt === undefined || item.finishSigningAt > now || item.signing?.status !== "processing") return item;
    const person = data.people.find((person) => person.id === item.person);
    const next = { ...item, finishSigningAt: undefined, signing: undefined };
    if (person && !person.removed && person.certificate) return { ...next, signed: data.today + "T12:00:00+03:00" };
    return { ...next, signing: {
      id: item.signing.id, status: "failed" as const, message: "Подписание недоступно. Проверьте привязку ЭП у администратора.",
    } };
  });
  return save({ ...data, assignments });
}

function readSession(data: DemoState) {
  const session = readStored<Session | null>(sessionStorage, SESSION_KEY, null);
  if (session?.role !== "employee" || data.people.some((person) => person.id === session.person && !person.removed)) return session;
  sessionStorage.removeItem(SESSION_KEY);
  return null;
}

function requireRole(data: DemoState, role: Session["role"]) {
  const session = readSession(data);
  if (session?.role !== role) throw new CabinetError("У вас нет доступа к этой операции. Проверьте сессию.");
  return session;
}

export const demoApi: CabinetApi = {
  async read() {
    const data = readData();
    return { data: toCabinetData(data), session: readSession(data) };
  },
  subscribe(refresh) {
    const listener = (event: StorageEvent) => {
      if (event.storageArea === localStorage && (event.key === DATA_KEY || event.key === null)) refresh();
    };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  },
  async login({ login, password }) {
    const data = readData();
    const entered = login.trim().toLowerCase();
    const person = data.people.find((person) => !person.removed && person.login.toLowerCase() === entered);
    const account = accounts.find((account) => account.login === entered && account.role !== "employee");
    const session: Session | undefined = person ? { role: "employee", person: person.id } : account && { role: account.role };
    if (password !== "demo" || !session) throw new CabinetError("Проверьте логин и пароль. Пароль для тестовых аккаунтов — demo.");
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return { data: toCabinetData(data), session };
  },
  async logout() {
    sessionStorage.removeItem(SESSION_KEY);
  },
  async assign(input) {
    const data = readData();
    requireRole(data, "specialist");
    const { document, revision, due, recipient } = input;
    if (!due || !documents.some((item) => item.id === document && item.revisions.some((value) => value === revision))) {
      throw new CabinetError("Проверьте редакцию и срок ознакомления.");
    }
    const recipients = data.people.filter((person) => matchesRecipient(person, recipient));
    const additions = recipients.filter((person) => !person.removed && !data.assignments.some((item) =>
      item.person === person.id && item.document === document && item.revision === revision));
    const assignments = additions.map((person) => ({ id: crypto.randomUUID(), person: person.id, document, revision, due }));
    return { data: toCabinetData(additions.length ? save({ ...data, assignments: [...data.assignments, ...assignments] }) : data),
      created: additions.length, skipped: recipients.length - additions.length };
  },
  async startSigning(assignmentId) {
    const data = readData();
    const session = requireRole(data, "employee");
    const assignment = data.assignments.find((item) => item.id === assignmentId && item.person === session.person);
    if (!assignment) throw new CabinetError("Назначение недоступно.");
    if (assignment.signed || assignment.signing?.status === "processing") return toCabinetData(data);
    if (!data.people.some((person) => person.id === session.person && person.certificate)) {
      throw new CabinetError("Подписание недоступно. Проверьте привязку ЭП у администратора.");
    }
    const signing = { id: crypto.randomUUID(), status: "processing" as const };
    return toCabinetData(save({ ...data, assignments: data.assignments.map((item) => item.id === assignmentId
      ? { ...item, signing, finishSigningAt: Date.now() + 1600 } : item) }));
  },
  async changePerson(change) {
    const data = readData();
    requireRole(data, "admin");
    if ("fields" in change) {
      const { fields, id } = change;
      const login = fields.login.toLowerCase();
      if (data.people.some((item) => item.id !== id && item.login.toLowerCase() === login) ||
        accounts.some((account) => account.role !== "employee" && account.login === login)) {
        throw new CabinetError("Этот логин уже используется. Укажите другой.");
      }
      if (!id) return toCabinetData(save({ ...data, people: [...data.people, { ...fields, id: crypto.randomUUID(), certificate: false }] }));
      if (!data.people.some((item) => item.id === id && !item.removed)) throw new CabinetError("Учётная запись уже удалена.");
      return toCabinetData(save({ ...data, people: data.people.map((item) => item.id === id ? { ...item, ...fields } : item) }));
    }
    const { id, ...patch } = change;
    const person = data.people.find((item) => item.id === id);
    if (!person || (person.removed && !("removed" in patch && !patch.removed))) throw new CabinetError("Учётная запись недоступна.");
    return toCabinetData(save({ ...data, people: data.people.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  },
  async setDemoDate(today) {
    const data = readData();
    requireRole(data, "specialist");
    return toCabinetData(save({ ...data, today }));
  },
};
