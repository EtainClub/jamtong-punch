import { z } from "zod";

// Authored content. Every object is strict: a field that is not in the schema
// (a relationship "label", a stance "sentiment") is rejected, not stripped.
// Derived fields (counts, mentionedPersonIds, sourceIds, searchTokens) are written
// by the content store and are never accepted from the CMS.

const id = z.string().regex(/^[a-z0-9-]+$/);
const date = z.iso.date();
// "review": submitted by a contributor and waiting for an operator.
// "rejected": sent back by an operator with a note; the contributor fixes it
// and submits again. Only operators move content to published (and so onto
// the chain), rejected or archived.
export const STATUSES = ["draft", "review", "rejected", "published", "archived"] as const;
const status = z.enum(STATUSES);
const datePrecision = z.enum(["day", "month", "year"]);
// Whether the date was confirmed from a source or inferred (e.g. from who held
// which office when). An estimated date is always shown as such.
const dateCertainty = z.enum(["confirmed", "estimated"]).default("confirmed");
// Whether an operator checked, against the original, that the quoted words
// are really this person's. Review state, not content: it is not hashed.
const speakerVerified = z.boolean().default(false);
const corrections = z.array(z.object({ at: date, note: z.string().min(1) }).strict()).default([]);

export const citationSchema = z.object({
  sourceId: id,
  startSec: z.number().int().min(0).nullable().default(null),
  endSec: z.number().int().min(1).nullable().default(null),
  locator: z.string().min(1).nullable().default(null),
  // Verbatim text of the cited segment, kept by 임통 so the record survives
  // the video. Only the cited segment, never a whole programme: quoting a
  // part is defensible, republishing a whole work is not.
  transcript: z.string().min(1).nullable().default(null),
  transcriptOrigin: z.enum(["manual", "auto-caption", "asr"]).nullable().default(null),
  transcriptVerified: z.boolean().default(false),
}).strict().refine((value) => (value.startSec === null) === (value.endSec === null), "citation segment needs both start and end")
  .refine((value) => value.startSec === null || value.endSec === null || value.endSec > value.startSec, "citation segment end must be after start")
  .refine((value) => (value.transcript === null) === (value.transcriptOrigin === null), "a transcript needs its origin");

export const sourceSchema = z.object({
  id,
  kind: z.enum(["article", "video", "broadcast", "sns", "document", "transcript"]),
  title: z.string().min(1),
  publisher: z.string().min(1),
  url: z.url(),
  archiveUrl: z.url().nullable().default(null),
  publishedAt: date,
  // Snapshot taken at registration, kept so the source can still be described
  // after the original page or video is gone.
  description: z.string().min(1).nullable().default(null),
  capturedAt: date.nullable().default(null),
  video: z.object({
    platform: z.literal("youtube"),
    videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    durationSec: z.number().int().min(1).nullable().default(null),
  }).strict().nullable().default(null),
  license: z.enum(["public", "quotable", "link-only"]),
  rightsStatus: z.enum(["pending", "cleared", "flagged"]),
}).strict();

export const personSchema = z.object({
  id,
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  roles: z.array(z.object({
    title: z.string().min(1),
    org: z.string().min(1).nullable().default(null),
    from: date.nullable().default(null),
    to: date.nullable().default(null),
    citation: citationSchema,
  }).strict()).default([]),
  summary: z.string().min(1),
  image: z.object({
    path: z.string().min(1),
    sourceUrl: z.url(),
    license: z.enum(["cleared", "public", "link-only"]),
    rightsStatus: z.enum(["pending", "cleared", "replace-requested"]),
    // Attribution shown next to the photo, e.g. "대한민국 대통령실 · CC BY 3.0".
    // Free licences (CC BY, 공공누리) are conditional on it.
    credit: z.string().min(1).nullable().default(null),
  }).strict().nullable().default(null),
  playable: z.boolean().default(false),
  status,
  corrections,
}).strict();

export const QUOTE_REQUIRED_KINDS = ["remark", "interview", "speech", "sns", "hearing"] as const;

export const statementSchema = z.object({
  id,
  personId: id,
  occurredAt: date,
  datePrecision,
  kind: z.enum([...QUOTE_REQUIRED_KINDS, "action", "decision", "policy"]),
  headline: z.string().min(1),
  quote: z.string().min(1).nullable().default(null),
  context: z.string().min(1),
  citations: z.array(citationSchema).min(1),
  topicIds: z.array(id).default([]),
  eventId: id.nullable().default(null),
  dateCertainty,
  speakerVerified,
  // People named in the quote are detected automatically. Operators can only
  // exclude a false match (a homonym, a common word), never add one.
  mentionExclusions: z.array(id).default([]),
  assertionType: z.enum(["FACT", "CLAIM", "INTERPRETATION"]),
  status,
  corrections,
}).strict().refine((value) => value.quote !== null || !(QUOTE_REQUIRED_KINDS as readonly string[]).includes(value.kind), "statement of this kind needs a quote");

export const SEGMENT_REQUIRED_FORMATS = ["video", "broadcast"] as const;

export const evaluationSchema = z.object({
  id,
  targetPersonId: id,
  evaluator: z.object({
    personId: id.nullable().default(null),
    name: z.string().min(1),
    descriptor: z.string().min(1),
  }).strict(),
  occurredAt: date,
  datePrecision,
  format: z.enum([...SEGMENT_REQUIRED_FORMATS, "interview", "remark", "column", "sns", "book"]),
  claim: z.string().min(1),
  quote: z.string().min(1).nullable().default(null),
  citation: citationSchema,
  topicIds: z.array(id).default([]),
  eventIds: z.array(id).default([]),
  respondsTo: id.nullable().default(null),
  dateCertainty,
  speakerVerified,
  status,
  corrections,
}).strict()
  .refine((value) => value.evaluator.personId !== value.targetPersonId, "self evaluation belongs in statements")
  .refine((value) => value.citation.startSec !== null || !(SEGMENT_REQUIRED_FORMATS as readonly string[]).includes(value.format), "video evaluation needs a segment");

// Events group records and show who was involved. They do not connect people:
// relationships come only from what people said (statements, evaluations).
export const eventSchema = z.object({
  id,
  title: z.string().min(1),
  occurredAt: date,
  endAt: date.nullable().default(null),
  dateCertainty,
  datePrecision,
  summary: z.string().min(1),
  participants: z.array(z.object({
    personId: id,
    role: z.enum(["principal", "participant", "commenter"]),
    note: z.string().min(1).nullable().default(null),
  }).strict()).min(1),
  topicIds: z.array(id).default([]),
  citations: z.array(citationSchema).min(1),
  status,
  corrections,
}).strict()
  .refine((value) => new Set(value.participants.map((item) => item.personId)).size === value.participants.length, "duplicate event participant")
  .refine((value) => value.endAt === null || value.endAt >= value.occurredAt, "event ends before it starts");

export const topicSchema = z.object({
  id,
  name: z.string().min(1),
  description: z.string().min(1),
  parentId: id.nullable().default(null),
  status,
  corrections,
}).strict().refine((value) => value.parentId !== value.id, "topic cannot be its own parent");

export const bracketSchema = z.object({
  id,
  status,
  questionId: z.enum(["more-problematic", "more-urgent"]),
  statementIds: z.array(id).refine((items) => items.length === 8 || items.length === 16, "bracket needs 8 or 16 statements")
    .refine((items) => new Set(items).size === items.length, "duplicate bracket statement"),
}).strict();

// What happened after a statement or an evaluation, told as facts from
// official data ("그 후 실제로는"). A plain outcome never says whether the
// speaker was right: the reader puts the words and the facts side by side.
// Only when the words were a forecast, and a forecast card fixed in advance
// what would make it right or wrong, does an outcome carry a verdict: the
// result of comparing those published criteria with the facts. Operators only.
export const OUTCOME_SUBJECT_TYPES = ["statement", "evaluation"] as const;
const subject = z.object({ type: z.enum(OUTCOME_SUBJECT_TYPES), id }).strict();

// A forecast card: the words restated as one checkable proposition, the
// criteria that decide it and the deadline. Written before the verdict and
// anchored on chain, so the criteria cannot be fitted to the result.
export const FORECAST_MEASURES = ["figure", "event", "none"] as const;
export const forecastSchema = z.object({
  id,
  subject,
  // Always with the speaker as subject: "이재명 정부 임기 안에 코스피가 5000에 닿지 못한다".
  proposition: z.string().min(1),
  criteria: z.string().min(1),
  // null: no deadline, so only an event can settle it (or it stays open).
  deadline: date.nullable().default(null),
  deadlineLabel: z.string().min(1).nullable().default(null),
  // How it is decided: a figure (an index, a statistic), an event (enacted,
  // downgraded), or "none" when no fair criterion exists (판정 불가).
  measure: z.enum(FORECAST_MEASURES),
  status,
  corrections,
}).strict()
  .refine((value) => value.measure !== "none" || value.deadline === null, "a forecast without criteria has no deadline")
  .refine((value) => value.deadlineLabel === null || value.deadline !== null, "a deadline label needs a deadline");

export const VERDICTS = ["correct", "wrong", "partly", "pending", "unverifiable"] as const;
export type Verdict = (typeof VERDICTS)[number];
// Verdicts that settle a forecast for good.
export const SETTLED_VERDICTS: readonly Verdict[] = ["correct", "wrong", "partly"];

export const outcomeSchema = z.object({
  id,
  subject,
  // The date the facts below describe ("as of"), not when it was written.
  asOf: date,
  summary: z.string().min(1),
  figures: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) }).strict()).max(6).default([]),
  citations: z.array(citationSchema).min(1),
  forecastId: id.nullable().default(null),
  verdict: z.enum(VERDICTS).nullable().default(null),
  // Why a forecast is settled before its deadline (e.g. "불가능하다던 5000을 넘었다").
  decisive: z.string().min(1).nullable().default(null),
  status,
  corrections,
}).strict()
  .refine((value) => (value.forecastId === null) === (value.verdict === null), "a verdict needs its forecast card, and a forecast card needs a verdict")
  .refine((value) => value.decisive === null || (value.verdict !== null && SETTLED_VERDICTS.includes(value.verdict)), "only a settled verdict has a decisive reason");

export type Citation = z.infer<typeof citationSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Person = z.infer<typeof personSchema>;
export type Statement = z.infer<typeof statementSchema>;
export type Evaluation = z.infer<typeof evaluationSchema>;
export type Event = z.infer<typeof eventSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type Bracket = z.infer<typeof bracketSchema>;
export type Outcome = z.infer<typeof outcomeSchema>;
export type Forecast = z.infer<typeof forecastSchema>;

export type RelationshipEvidence = {
  type: "mention" | "evaluation";
  id: string;
  at: string;
  from: string | null;
  headline: string;
};

export type Relationship = {
  pairId: string;
  personIds: [string, string];
  weight: number;
  counts: { mentions: number; evaluations: number };
  firstAt: string;
  lastAt: string;
  evidence: RelationshipEvidence[];
};

// Written by the source checker (cron), never by operators.
export type SourceAvailability = {
  status: "live" | "unavailable" | "restricted" | "unknown";
  checkedAt: string;
  httpStatus: number | null;
};
