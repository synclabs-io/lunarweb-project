import { z } from "zod";

export const revisionSchema = z
  .union([z.string().min(1), z.number().int().positive()])
  .transform(String);

export const roleSchema = z.enum(["employee", "specialist", "admin"]);
export const personSchema = z.object({
  id: z.string(),
  employeeNumber: z.string().min(1).max(20),
  name: z.string(),
  login: z.string(),
  department: z.string(),
  position: z.string(),
  certificate: z.boolean(),
  removed: z.boolean().optional(),
});
export const documentSchema = z.object({
  id: z.string(),
  code: z.string(),
  area: z.string(),
  title: z.string(),
  revisions: z.array(revisionSchema),
});
export const assignmentSchema = z.object({
  id: z.string(),
  person: z.string(),
  document: z.string(),
  revision: revisionSchema,
  due: z.iso.date(),
  signed: z.iso.datetime({ offset: true }).optional(),
});
export const sessionSchema = z
  .object({
    role: roleSchema,
    person: z.string().min(1).optional(),
    canSign: z.boolean().optional(),
  })
  .refine((value) => value.role !== "employee" || Boolean(value.person), {
    message: "Employee session requires a person id",
  });
export const snapshotSchema = z.object({
  today: z.iso.date(),
  people: z.array(personSchema),
  documents: z.array(documentSchema),
  assignments: z.array(assignmentSchema),
});
export type Role = z.infer<typeof roleSchema>;
export type Person = z.infer<typeof personSchema>;
export type Document = z.infer<typeof documentSchema>;
export const materialSchema = z.object({
  assignmentId: z.string(),
  documentId: z.string(),
  revision: revisionSchema,
  title: z.string(),
  sections: z.array(z.tuple([z.string(), z.string()])),
  hasFile: z.boolean().default(false),
});
export type Material = z.infer<typeof materialSchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type PersonInput = Pick<
  Person,
  "name" | "login" | "position" | "department" | "employeeNumber"
>;
export type Status = "overdue" | "soon" | "pending" | "signed";
export type AssignmentInput = {
  document: string;
  revision: string;
  due: string;
  people: string[];
};
export interface PortalApi {
  session(): Promise<Session | null>;
  snapshot(): Promise<Snapshot>;
  login(login: string, password: string): Promise<Session>;
  logout(): Promise<void>;
  sign(id: string): Promise<void>;
  assign(input: AssignmentInput): Promise<number>;
  savePerson(input: PersonInput, id?: string): Promise<void>;
  patchPerson(id: string, patch: { removed: boolean }): Promise<void>;
  material(id: string): Promise<Material>;
}
