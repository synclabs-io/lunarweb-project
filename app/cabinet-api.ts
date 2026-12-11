export type Role = "employee" | "specialist" | "admin";
export type PersonFields = { name: string; department: string; position: string; login: string };
export type Person = PersonFields & { id: string; certificate: boolean; removed?: boolean };
export type SigningOperation = { id: string; status: "processing" | "failed"; message?: string };
export type AssignmentStatus = "pending" | "soon" | "overdue" | "signed";
export type CabinetDocument = {
  id: string; code: string; area: string; title: string; revisions: readonly number[];
  sections: readonly (readonly [string, string])[];
};
export type Assignment = {
  id: string;
  person: string;
  document: string;
  revision: number;
  due: string;
  signed?: string;
  signing?: SigningOperation;
  status?: AssignmentStatus;
  pdfUrl?: string;
};
export type CabinetData = { today: string; people: Person[]; assignments: Assignment[]; documents: readonly CabinetDocument[] };
export type Session = { role: Role; person?: string };
export type Recipient = { mode: "person"; ids: string[] } | { mode: "position" | "department"; value: string };
export type AssignmentInput = { document: string; revision: number; due: string; recipient: Recipient };
export type PersonChange = { id?: string; fields: PersonFields } |
  { id: string; removed: boolean } | { id: string; certificate: boolean };

export type CabinetApi = {
  read(): Promise<{ data: CabinetData; session: Session | null }>;
  subscribe?(refresh: () => void): () => void;
  login(credentials: { login: string; password: string }): Promise<{ data: CabinetData; session: Session }>;
  logout(): Promise<void>;
  assign(input: AssignmentInput): Promise<{ data: CabinetData; created: number; skipped: number }>;
  startSigning(assignmentId: string): Promise<CabinetData>;
  changePerson(change: PersonChange): Promise<CabinetData>;
  setDemoDate(today: string): Promise<CabinetData>;
};

export function matchesRecipient(person: Person, recipient: Recipient) {
  return recipient.mode === "person" ? recipient.ids.includes(person.id) : person[recipient.mode] === recipient.value;
}

export class CabinetError extends Error {}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof CabinetError ? error.message : fallback;
}
