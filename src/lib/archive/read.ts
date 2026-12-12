import { unstable_cache } from "next/cache";
import type { Bracket, Evaluation, Event, Forecast, Outcome, Person, Relationship, Source, SourceAvailability, Statement, Topic, Verdict } from "@/content/schema";
import type { AnchorType } from "@/lib/anchor/canonical";
import type { AnchorVersion } from "@/lib/anchor/versions";
import { authored } from "@/lib/content/store";
import { db } from "@/lib/firebase/admin";

// Public reads of published content, cached under the "content" tag.
// Writes expire that tag, but on App Hosting each server instance keeps its
// own cache and the expiry only reaches the instance that handled the write.
// The short revalidate bounds how long any other instance can show old
// content; reads still scale with minutes, not with visits.

export const CONTENT_TAG = "content";
const CACHE = { tags: [CONTENT_TAG], revalidate: 60 };

export type PersonCounts = { statements: number; evaluationsReceived: number; evaluationsGiven: number; relations: number };
export type PersonView = Person & { counts: PersonCounts; createdAt?: string | null };
// Nickname of the Google user who submitted the record, if not an operator.
export type Credited = { contributor?: string | null };
export type StatementView = Statement & Credited & { mentionedPersonIds: string[] };
export type EvaluationView = Evaluation & Credited;
export type TopicView = Topic & { counts: { statements: number; evaluations: number; events: number; people: number } };
export type Page<T> = { items: T[]; hasMore: boolean };
export type SourceView = Source & { availability: SourceAvailability | null };

const ZERO_PERSON_COUNTS: PersonCounts = { statements: 0, evaluationsReceived: 0, evaluationsGiven: 0, relations: 0 };

type Snapshot = FirebaseFirestore.DocumentSnapshot;
const person = (snapshot: Snapshot): PersonView => ({
  ...authored("people", snapshot.data()!),
  counts: snapshot.get("counts") ?? ZERO_PERSON_COUNTS,
  createdAt: (snapshot.get("createdAt") as FirebaseFirestore.Timestamp | undefined)?.toDate().toISOString() ?? null,
});
const credit = (snapshot: Snapshot): string | null => snapshot.get("contributor.nickname") ?? null;
const statement = (snapshot: Snapshot): StatementView => ({ ...authored("statements", snapshot.data()!), mentionedPersonIds: snapshot.get("mentionedPersonIds") ?? [], contributor: credit(snapshot) });
const evaluation = (snapshot: Snapshot): EvaluationView => ({ ...authored("evaluations", snapshot.data()!), contributor: credit(snapshot) });
const event = (snapshot: Snapshot): Event => authored("events", snapshot.data()!);
const outcome = (snapshot: Snapshot): Outcome => authored("outcomes", snapshot.data()!);
const forecast = (snapshot: Snapshot): Forecast => authored("forecasts", snapshot.data()!);
const topic = (snapshot: Snapshot): TopicView => ({ ...authored("topics", snapshot.data()!), counts: snapshot.get("counts") ?? { statements: 0, evaluations: 0, events: 0, people: 0 } });
const published = (collection: string) => db.collection(collection).where("status", "==", "published");

async function page<T>(query: FirebaseFirestore.Query, limit: number, map: (snapshot: Snapshot) => T): Promise<Page<T>> {
  const snapshots = await query.limit(limit + 1).get();
  return { items: snapshots.docs.slice(0, limit).map(map), hasMore: snapshots.size > limit };
}

export const listPeople = unstable_cache(async () => {
  const snapshots = await published("people").get();
  return snapshots.docs.map(person).sort((left, right) => left.name.localeCompare(right.name, "ko"));
}, ["archive", "people"], CACHE);

export const getPerson = unstable_cache(async (id: string) => {
  const snapshot = await db.doc(`people/${id}`).get();
  return snapshot.exists && snapshot.get("status") === "published" ? person(snapshot) : null;
}, ["archive", "person"], CACHE);

export const personStatements = unstable_cache(async (personId: string, limit: number, topicId: string | null) => {
  let query = published("statements").where("personId", "==", personId);
  if (topicId) query = query.where("topicIds", "array-contains", topicId);
  return page(query.orderBy("occurredAt", "desc"), limit, statement);
}, ["archive", "person-statements"], CACHE);

export const personTopicIds = unstable_cache(async (personId: string) => {
  const snapshots = await published("statements").where("personId", "==", personId).select("topicIds").get();
  return [...new Set(snapshots.docs.flatMap((snapshot) => (snapshot.get("topicIds") ?? []) as string[]))];
}, ["archive", "person-topics"], CACHE);

export const personEvaluations = unstable_cache(async (personId: string, limit: number) =>
  page(published("evaluations").where("targetPersonId", "==", personId).orderBy("occurredAt", "desc"), limit, evaluation),
["archive", "person-evaluations"], CACHE);

// Evaluations this person made of others. They are this person's words, so
// they belong on their own record as well as on the target's "시선". Two
// equality filters run on Firestore's single-field indexes; the sort happens
// here (a person gives tens, not thousands, of evaluations).
export const personEvaluationsGiven = unstable_cache(async (personId: string) =>
  (await published("evaluations").where("evaluator.personId", "==", personId).get()).docs.map(evaluation)
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)),
["archive", "person-evaluations-given"], CACHE);

export const personRelations = unstable_cache(async (personId: string): Promise<Relationship[]> => {
  const snapshots = await db.collection("relationships").where("personIds", "array-contains", personId).orderBy("weight", "desc").limit(50).get();
  return snapshots.docs.map((snapshot) => {
    const value = snapshot.data();
    delete value.computedAt;
    return value as Relationship;
  });
}, ["archive", "person-relations"], CACHE);

export const getEvent = unstable_cache(async (id: string) => {
  const snapshot = await db.doc(`events/${id}`).get();
  return snapshot.exists && snapshot.get("status") === "published" ? event(snapshot) : null;
}, ["archive", "event"], CACHE);

export const eventStatements = unstable_cache(async (eventId: string) =>
  (await published("statements").where("eventId", "==", eventId).orderBy("occurredAt", "desc").limit(100).get()).docs.map(statement),
["archive", "event-statements"], CACHE);

export const eventEvaluations = unstable_cache(async (eventId: string) =>
  (await published("evaluations").where("eventIds", "array-contains", eventId).orderBy("occurredAt", "desc").limit(100).get()).docs.map(evaluation),
["archive", "event-evaluations"], CACHE);

export const listTopics = unstable_cache(async () => {
  const snapshots = await published("topics").get();
  return snapshots.docs.map(topic).sort((left, right) => right.counts.statements - left.counts.statements || left.name.localeCompare(right.name, "ko"));
}, ["archive", "topics"], CACHE);

export const topicStatements = unstable_cache(async (topicId: string, limit: number) =>
  page(published("statements").where("topicIds", "array-contains", topicId).orderBy("occurredAt", "desc"), limit, statement),
["archive", "topic-statements"], CACHE);

export const topicEvaluations = unstable_cache(async (topicId: string) =>
  (await published("evaluations").where("topicIds", "array-contains", topicId).orderBy("occurredAt", "desc").limit(50).get()).docs.map(evaluation),
["archive", "topic-evaluations"], CACHE);

export const topicEvents = unstable_cache(async (topicId: string) =>
  (await published("events").where("topicIds", "array-contains", topicId).orderBy("occurredAt", "desc").limit(50).get()).docs.map(event),
["archive", "topic-events"], CACHE);


export type RecentItem =
  | { kind: "statement"; publishedAt: string; value: StatementView }
  | { kind: "evaluation"; publishedAt: string; value: EvaluationView };

// Newest publications first, which is what shows the archive growing (the
// sections above order by when things were said). Ordered on firstPublishedAt
// alone, so no composite index; records archived later keep the field and are
// filtered out here.
export const recentlyPublished = unstable_cache(async (limit: number): Promise<RecentItem[]> => {
  const [statements, evaluations] = await Promise.all(["statements", "evaluations"].map((name) => db.collection(name).orderBy("firstPublishedAt", "desc").limit(limit * 2).get()));
  const at = (snapshot: Snapshot) => (snapshot.get("firstPublishedAt") as FirebaseFirestore.Timestamp).toDate().toISOString();
  const isPublic = (snapshot: Snapshot) => snapshot.get("status") === "published";
  return [
    ...statements.docs.filter(isPublic).map((snapshot): RecentItem => ({ kind: "statement", publishedAt: at(snapshot), value: statement(snapshot) })),
    ...evaluations.docs.filter(isPublic).map((snapshot): RecentItem => ({ kind: "evaluation", publishedAt: at(snapshot), value: evaluation(snapshot) })),
  ].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt)).slice(0, limit);
}, ["archive", "recently-published"], CACHE);

// Every published statement, for world cups drawn at random.
export const publishedStatements = unstable_cache(async (): Promise<StatementView[]> =>
  (await published("statements").get()).docs.map(statement),
["archive", "published-statements"], CACHE);

// Every published evaluation, for search.
export const publishedEvaluations = unstable_cache(async (): Promise<EvaluationView[]> =>
  (await published("evaluations").get()).docs.map(evaluation),
["archive", "published-evaluations"], CACHE);

// World cup brackets an operator picked (statements against statements).
export const listBrackets = unstable_cache(async (): Promise<Bracket[]> =>
  (await published("brackets").get()).docs.map((snapshot) => authored("brackets", snapshot.data()!)).sort((left, right) => left.id.localeCompare(right.id)),
["archive", "brackets"], CACHE);

// A bracket's statements in bracket order; null if any of them is no longer
// public, since the server only accepts complete, published brackets.
export const bracketStatements = unstable_cache(async (ids: string[]): Promise<StatementView[] | null> => {
  const snapshots = await db.getAll(...ids.map((id) => db.doc(`statements/${id}`)));
  if (snapshots.some((snapshot) => !snapshot.exists || snapshot.get("status") !== "published")) return null;
  return snapshots.map(statement);
}, ["archive", "bracket-statements"], CACHE);

// Every public page's id and last change, for the sitemap.
export const publishedIndex = unstable_cache(async () => {
  const names = ["people", "statements", "evaluations", "events", "topics"] as const;
  const results = await Promise.all(names.map((name) => published(name).select("updatedAt").get()));
  return Object.fromEntries(names.map((name, index) => [name, results[index].docs.map((snapshot) => ({
    id: snapshot.id,
    updatedAt: (snapshot.get("updatedAt") as FirebaseFirestore.Timestamp | undefined)?.toDate().toISOString() ?? null,
  }))])) as Record<(typeof names)[number], Array<{ id: string; updatedAt: string | null }>>;
}, ["archive", "published-index"], CACHE);

// Sources are looked up in one batch per page and returned as a plain object
// (the cache serializes results as JSON, so a Map would not survive).
export const getSources = unstable_cache(async (ids: string[]): Promise<Record<string, SourceView>> => {
  const unique = [...new Set(ids)].sort();
  if (!unique.length) return {};
  const snapshots = await db.getAll(...unique.map((id) => db.doc(`sources/${id}`)));
  return Object.fromEntries(snapshots.filter((snapshot) => snapshot.exists).map((snapshot) => [snapshot.id, { ...authored("sources", snapshot.data()!), availability: snapshot.get("availability") ?? null }]));
}, ["archive", "sources"], CACHE);

// An outcome with the forecast card it judges, when it carries a verdict.
export type OutcomeView = Outcome & { forecast: Forecast | null };

async function publishedByIds<T>(collection: string, field: string, ids: string[], map: (snapshot: Snapshot) => T): Promise<T[]> {
  const unique = [...new Set(ids)].sort();
  const result: T[] = [];
  for (let offset = 0; offset < unique.length; offset += 30) {
    result.push(...(await published(collection).where(field, "in", unique.slice(offset, offset + 30)).get()).docs.map(map));
  }
  return result;
}

const byAsOf = (left: Outcome, right: Outcome) => left.asOf.localeCompare(right.asOf) || left.id.localeCompare(right.id);

// "그 후 실제로는" for a set of statements and evaluations, keyed by the
// record they follow, oldest fact first. Ids are unique across both types.
export const outcomesFor = unstable_cache(async (subjectIds: string[]): Promise<Record<string, OutcomeView[]>> => {
  const outcomes = await publishedByIds("outcomes", "subject.id", subjectIds, outcome);
  const forecasts = new Map((await publishedByIds("forecasts", "id", outcomes.flatMap((item) => item.forecastId ? [item.forecastId] : []), forecast)).map((item) => [item.id, item]));
  const result: Record<string, OutcomeView[]> = {};
  for (const item of outcomes) (result[item.subject.id] ??= []).push({ ...item, forecast: item.forecastId ? forecasts.get(item.forecastId) ?? null : null });
  for (const items of Object.values(result)) items.sort(byAsOf);
  return result;
}, ["archive", "outcomes-for"], CACHE);

// One forecast with its latest verdict and the words it came from.
export type ForecastEntry = {
  forecast: Forecast;
  latest: Outcome | null;
  history: number;
  subject: { type: "statement"; value: StatementView } | { type: "evaluation"; value: EvaluationView };
};
export type ForecastRecord = { entries: ForecastEntry[]; counts: Record<Verdict | "awaiting", number> };

// A person's track record: every published forecast card crediting them and
// the latest verdict of each, newest words first. Only forecasts 임통 has
// registered are counted, never everything the person has said.
export const personForecastRecord = unstable_cache(async (personId: string): Promise<ForecastRecord> => {
  const forecasts = (await published("forecasts").where("speakerId", "==", personId).get()).docs.map(forecast);
  const [outcomes, subjects] = await Promise.all([
    publishedByIds("outcomes", "forecastId", forecasts.map((item) => item.id), outcome),
    Promise.all(forecasts.map((item) => db.doc(`${item.subject.type}s/${item.subject.id}`).get())),
  ]);
  const counts: ForecastRecord["counts"] = { correct: 0, wrong: 0, partly: 0, pending: 0, unverifiable: 0, awaiting: 0 };
  const entries = forecasts.flatMap((item, index): ForecastEntry[] => {
    const snapshot = subjects[index];
    if (!snapshot.exists || snapshot.get("status") !== "published") return [];
    const own = outcomes.filter((result) => result.forecastId === item.id).sort(byAsOf);
    const latest = own.at(-1) ?? null;
    counts[latest?.verdict ?? "awaiting"] += 1;
    const subject = item.subject.type === "statement" ? { type: "statement" as const, value: statement(snapshot) } : { type: "evaluation" as const, value: evaluation(snapshot) };
    return [{ forecast: item, latest, history: own.length, subject }];
  });
  entries.sort((left, right) => right.subject.value.occurredAt.localeCompare(left.subject.value.occurredAt));
  return { entries, counts };
}, ["archive", "person-forecasts"], CACHE);

export function sourceIdsOf(items: Array<Statement | Evaluation | Event | Outcome | Forecast>): string[] {
  return items.flatMap((item) => ("citation" in item ? [item.citation.sourceId] : "citations" in item ? item.citations.map((citation) => citation.sourceId) : []));
}

export type LedgerCorrection = { at: string; note: string; kind: "statement" | "evaluation" | "outcome"; id: string; label: string };

// What /about shows about the archive itself: how much is public, every
// correction made to a public record, and how many records were taken down.
export const archiveLedger = unstable_cache(async () => {
  const [statements, evaluations, outcomes, archived] = await Promise.all([
    published("statements").select("headline", "corrections").get(),
    published("evaluations").select("claim", "corrections").get(),
    published("outcomes").select("summary", "corrections").get(),
    Promise.all(["statements", "evaluations", "outcomes"].map((name) => db.collection(name).where("status", "==", "archived").count().get())),
  ]);
  const corrections = (kind: LedgerCorrection["kind"], docs: Snapshot[], field: string, base: string): LedgerCorrection[] =>
    docs.flatMap((snapshot) => ((snapshot.get("corrections") ?? []) as Array<{ at: string; note: string }>)
      .map((item) => ({ ...item, kind, id: snapshot.id, label: String(snapshot.get(field) ?? "").slice(0, 60) || `${base}/${snapshot.id}` })));
  return {
    statements: statements.size,
    evaluations: evaluations.size,
    outcomes: outcomes.size,
    archived: archived.reduce((sum, result) => sum + result.data().count, 0),
    corrections: [
      ...corrections("statement", statements.docs, "headline", "statements"),
      ...corrections("evaluation", evaluations.docs, "claim", "evaluations"),
      ...corrections("outcome", outcomes.docs, "summary", "outcomes"),
    ].sort((left, right) => right.at.localeCompare(left.at)),
  };
}, ["archive", "ledger"], CACHE);

export const getRelationship = unstable_cache(async (pairId: string): Promise<Relationship | null> => {
  const snapshot = await db.doc(`relationships/${pairId}`).get();
  if (!snapshot.exists) return null;
  const value = snapshot.data()!;
  delete value.computedAt;
  return value as Relationship;
}, ["archive", "relationship"], CACHE);

// Evidence items of one relationship, resolved to their full cards. Only
// published items are returned, so a stale evidence entry can never surface
// something that was taken down.
export const getEvidence = unstable_cache(async (statementIds: string[], evaluationIds: string[]) => {
  const [statements, evaluations] = await Promise.all([
    statementIds.length ? db.getAll(...statementIds.map((id) => db.doc(`statements/${id}`))) : Promise.resolve([]),
    evaluationIds.length ? db.getAll(...evaluationIds.map((id) => db.doc(`evaluations/${id}`))) : Promise.resolve([]),
  ]);
  const isPublic = (snapshot: Snapshot) => snapshot.exists && snapshot.get("status") === "published";
  return {
    statements: statements.filter(isPublic).map(statement),
    evaluations: evaluations.filter(isPublic).map(evaluation),
  };
}, ["archive", "evidence"], CACHE);

export const getAnchorVersions = unstable_cache(async (type: AnchorType, id: string) => {
  const snapshot = await db.doc(`anchors/${type}_${id}`).get();
  return (snapshot.get("versions") ?? []) as AnchorVersion[];
}, ["archive", "anchor"], CACHE);

export type PublishedRecord =
  | { type: "statement"; value: StatementView }
  | { type: "evaluation"; value: EvaluationView }
  | { type: "outcome"; value: Outcome }
  | { type: "forecast"; value: Forecast };

export const getPublishedRecord = unstable_cache(async (type: AnchorType, id: string): Promise<PublishedRecord | null> => {
  const snapshot = await db.doc(`${type}s/${id}`).get();
  if (!snapshot.exists || snapshot.get("status") !== "published") return null;
  switch (type) {
    case "statement": return { type, value: statement(snapshot) };
    case "evaluation": return { type, value: evaluation(snapshot) };
    case "outcome": return { type, value: outcome(snapshot) };
    case "forecast": return { type, value: forecast(snapshot) };
  }
}, ["archive", "published-record"], CACHE);
