import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Citation, Evaluation, Forecast, Person, Verdict } from "@/content/schema";
import type { Credited, ForecastRecord, OutcomeView, SourceView, StatementView } from "@/lib/archive/read";
import { citationHref, citationLabel, evaluationFormatLabels, formatDate, formatShortDate, formatTimecode, statementKindLabels, verdictLabels } from "@/lib/content/format";
import type { Stance } from "@/lib/domain";
import { MIN_PARTICIPANTS, present } from "@/lib/stats/present";
import { AccountMenu } from "./AccountMenu";
import { ReportButton } from "./ReportButton";
import { ShareButton } from "./ShareButton";
import { StanceButtons } from "./StanceButtons";
import { VideoEmbed } from "./VideoEmbed";
import { CheerGauge } from "./CheerGauge";
import styles from "./archive.module.css";

export type Names = Record<string, string>;
export type Sources = Record<string, SourceView>;

type Section = "people" | "topics" | "play" | "search";

// One list of sections, drawn as links in the top bar on wide screens and as
// a tab bar at the bottom on phones (CSS picks which one shows).
const SECTIONS: Array<{ key: Section; href: string; label: string; icon: ReactNode }> = [
  { key: "people", href: "/people", label: "인물", icon: <path d="M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a4 4 0 0 0-3-3.87M16 4.13a3 3 0 0 1 0 5.74" /> },
  { key: "topics", href: "/topics", label: "쟁점", icon: <path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18" /> },
  { key: "play", href: "/play", label: "게임", icon: <path d="M6 11h4M8 9v4M15 12h.01M18 10h.01M7.5 6h9A4.5 4.5 0 0 1 21 10.5v3a4.5 4.5 0 0 1-8 2.83L12 15l-1 1.33A4.5 4.5 0 0 1 3 13.5v-3A4.5 4.5 0 0 1 7.5 6" /> },
  { key: "search", href: "/search", label: "검색", icon: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" /> },
];

export function SiteHeader({ current }: { current?: Section }) {
  return <>
    <header className={styles.siteHeader}><nav aria-label="주요 메뉴">
      <Link className={styles.brand} href="/"><Image src="/brand/logo.png" alt="임통" width={100} height={40} priority /></Link>
      {SECTIONS.map((section) => <Link key={section.key} className={styles.topLink} href={section.href} aria-current={current === section.key ? "page" : undefined}>{section.label}</Link>)}
      <AccountMenu />
    </nav></header>
    <nav className={styles.bottomNav} aria-label="주요 메뉴(하단)" data-bottom-nav>
      {SECTIONS.map((section) => <Link key={section.key} href={section.href} aria-current={current === section.key ? "page" : undefined}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{section.icon}</svg>
        <span>{section.label}</span>
      </Link>)}
    </nav>
  </>;
}

export function Avatar({ person, size }: { person: Pick<Person, "name" | "image">; size: number }) {
  // Only rights-cleared photos are shown; everyone else gets an initial.
  if (person.image?.rightsStatus === "cleared" && person.image.path) {
    return <Image className={styles.avatar} src={person.image.path} alt="" width={size} height={size} unoptimized />;
  }
  return <span className={styles.avatarFallback} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">{person.name.slice(0, 1)}</span>;
}

export function currentRole(person: Person): string {
  const current = person.roles.filter((role) => role.to === null).map((role) => role.title);
  return current.length ? current.join(" · ") : person.summary;
}

export function isGone(source: SourceView): boolean {
  return source.availability?.status === "unavailable" || source.availability?.status === "restricted";
}

export function CitationLinks({ citations, sources }: { citations: Citation[]; sources: Sources }) {
  return <ul className={styles.citations}>{citations.map((citation, index) => {
    const source = sources[citation.sourceId];
    if (!source) return null;
    return <li key={index}>
      <a href={citationHref(citation, source)} target="_blank" rel="noreferrer" className={isGone(source) ? styles.deadLink : undefined}>{citationLabel(citation, source)}</a> <small>{source.publisher}</small>
      {isGone(source) && <span className={styles.gone}>{source.availability!.status === "unavailable" ? "원본 삭제됨" : "원본 비공개"} · {formatShortDate(source.availability!.checkedAt)} 확인</span>}
      {source.archiveUrl && <a className={styles.archiveLink} href={source.archiveUrl} target="_blank" rel="noreferrer">보존본</a>}
    </li>;
  })}</ul>;
}

const ORIGIN_LABELS = { manual: "사람이 받아 적음", "auto-caption": "자동 자막", asr: "음성 인식" } as const;

// The words of the cited segment as 임통 keeps them. Collapsed while the
// original is reachable, opened and labelled once it is gone.
export function Transcripts({ citations, sources }: { citations: Citation[]; sources: Sources }) {
  const kept = citations.filter((citation) => citation.transcript);
  if (!kept.length) return null;
  return <>{kept.map((citation, index) => {
    const source = sources[citation.sourceId];
    const gone = source ? isGone(source) : false;
    const segment = citation.startSec !== null ? ` ${formatTimecode(citation.startSec)}–${formatTimecode(citation.endSec)}` : "";
    return <details key={index} className={styles.transcript} open={gone}>
      <summary>구간 원문{segment}</summary>
      {gone && <p className={styles.gone}>원본을 더 볼 수 없습니다. 아래는 임통이 보관한 원문입니다.</p>}
      <p className={styles.transcriptText}>{citation.transcript}</p>
      <small>{ORIGIN_LABELS[citation.transcriptOrigin ?? "manual"]} · {citation.transcriptVerified ? "원본과 대조 확인됨" : "대조 확인 전"}</small>
    </details>;
  })}</>;
}

// Plays the cited segment inside 임통. Only a video that is still reachable
// is offered; a deleted or private one falls back to the kept transcript.
function CitedVideo({ citations, sources, title }: { citations: Citation[]; sources: Sources; title: string }) {
  const playable = citations.find((citation) => {
    const source = sources[citation.sourceId];
    return source?.video && !isGone(source);
  });
  if (!playable) return null;
  const source = sources[playable.sourceId];
  return <VideoEmbed videoId={source.video!.videoId} startSec={playable.startSec} endSec={playable.endSec} vertical={/\/shorts\//.test(source.url)} title={title} />;
}

// Not yet checked against the original that these words are this person's.
// Same "pending" colour as claims: unverified, not wrong.
function SpeakerBadge({ verified }: { verified: boolean }) {
  if (verified) return null;
  return <span className={styles.badge} title="원본에서 이 사람의 말인지 아직 확인하지 않았습니다">화자 확인 전</span>;
}

export type Outcomes = Record<string, OutcomeView[]>;

function Corrections({ items }: { items: Array<{ at: string; note: string }> }) {
  if (!items.length) return null;
  return <span>정정 {items.length}건: {items.map((correction) => `${formatShortDate(correction.at)} ${correction.note}`).join(" · ")}</span>;
}

function OutcomeFacts({ item, sources }: { item: OutcomeView; sources: Sources }) {
  return <div className={styles.outcome}>
    <p className={styles.meta}><time dateTime={item.asOf}>{formatShortDate(item.asOf)} 기준</time>{item.verdict && <VerdictBadge verdict={item.verdict} />}</p>
    <p className={styles.outcomeText}>{item.summary}</p>
    {item.decisive && <p className={styles.decisive}>기한 전 확정: {item.decisive}</p>}
    {item.figures.length > 0 && <dl className={styles.figures}>{item.figures.map((figure, index) => <div key={index}><dt>{figure.label}</dt><dd>{figure.value}</dd></div>)}</dl>}
    <CitationLinks citations={item.citations} sources={sources} />
    <div className={styles.links}>
      <Link className={styles.verifyLink} href={`/verify/outcome/${item.id}`}>⛓ 블록체인 대조</Link>
      <Corrections items={item.corrections} />
    </div>
  </div>;
}

export function VerdictBadge({ verdict }: { verdict: Verdict | null }) {
  return <span className={styles.verdict} data-verdict={verdict ?? "awaiting"}>{verdict ? verdictLabels[verdict] : "판정 전"}</span>;
}

export const FORECAST_NOTE = "전망은 미리 공개한 기준과 공식 자료를 대조해 판정합니다. 기준을 세울 수 없는 말은 '판정 불가'로 둡니다. 의견과 해석은 판정하지 않습니다.";

// The forecast card comes before its verdict on screen, so a verdict is never
// read apart from the criteria that produced it.
export function ForecastCriteria({ forecast }: { forecast: Forecast }) {
  return <dl className={styles.criteria}>
    <div><dt>명제</dt><dd>{forecast.proposition}</dd></div>
    <div><dt>기준</dt><dd>{forecast.criteria}</dd></div>
    {forecast.deadline && <div><dt>기한</dt><dd><time dateTime={forecast.deadline}>{formatShortDate(forecast.deadline)}</time>{forecast.deadlineLabel && ` (${forecast.deadlineLabel})`}</dd></div>}
  </dl>;
}

// What happened after the words. A plain outcome is facts beside the words,
// never a verdict on them; a forecast's outcomes carry the verdict that its
// published criteria give, newest first, earlier ones kept as history.
function OutcomeList({ items, sources }: { items?: OutcomeView[]; sources: Sources }) {
  if (!items?.length) return null;
  const judged = items.filter((item) => item.forecast);
  const plain = items.filter((item) => !item.forecast);
  const latest = judged.at(-1);
  return <>
    {latest && <section className={styles.outcomes} data-forecast aria-label="전망 검증">
      <h4>전망 검증 <VerdictBadge verdict={latest.verdict} /></h4>
      <ForecastCriteria forecast={latest.forecast!} />
      <OutcomeFacts item={latest} sources={sources} />
      {judged.length > 1 && <details className={styles.context}><summary>판정 이력 {judged.length - 1}건</summary>
        {judged.slice(0, -1).reverse().map((item) => <OutcomeFacts key={item.id} item={item} sources={sources} />)}
      </details>}
      <div className={styles.links}>
        <Link className={styles.verifyLink} href={`/verify/forecast/${latest.forecast!.id}`}>⛓ 판정 기준 대조</Link>
        <Corrections items={latest.forecast!.corrections} />
      </div>
      <p className={styles.outcomeNote}>{FORECAST_NOTE}</p>
    </section>}
    {plain.length > 0 && <section className={styles.outcomes} aria-label="그 후 실제로는">
      <h4>그 후 실제로는</h4>
      {plain.map((item) => <OutcomeFacts key={item.id} item={item} sources={sources} />)}
      <p className={styles.outcomeNote}>임통은 의견의 옳고 그름을 판정하지 않습니다. 공식 자료로 확인한 그 뒤의 사실을 나란히 둡니다.</p>
    </section>}
  </>;
}

// How many settled verdicts a hit rate needs. Below this a percentage of one
// or two forecasts would brand a person rather than describe them.
export const MIN_SETTLED_FOR_RATE = 5;
const RECORD_ORDER = ["correct", "partly", "wrong", "pending", "unverifiable", "awaiting"] as const;

// A person's forecast track record as counts, with a hit rate only once
// enough forecasts are settled.
export function ForecastTally({ counts }: { counts: ForecastRecord["counts"] }) {
  const total = RECORD_ORDER.reduce((sum, key) => sum + counts[key], 0);
  const settled = counts.correct + counts.wrong + counts.partly;
  return <div className={styles.tally}>
    <div className={styles.tallyBar} role="img" aria-label={RECORD_ORDER.filter((key) => counts[key]).map((key) => `${key === "awaiting" ? "판정 전" : verdictLabels[key]} ${counts[key]}건`).join(", ")}>
      {RECORD_ORDER.filter((key) => counts[key]).map((key) => <span key={key} data-verdict={key} style={{ flexGrow: counts[key] }} />)}
    </div>
    <ul className={styles.tallyCounts}>{RECORD_ORDER.filter((key) => counts[key] || key === "correct" || key === "wrong").map((key) => <li key={key}>
      <VerdictBadge verdict={key === "awaiting" ? null : key} /> <b>{counts[key]}</b>
    </li>)}</ul>
    <p className={styles.note}>
      {settled >= MIN_SETTLED_FOR_RATE
        ? <>확정된 {settled}건 중 맞음 <b>{counts.correct}건({Math.round((counts.correct / settled) * 100)}%)</b>{counts.partly > 0 && `, 일부 맞음 ${counts.partly}건`}. </>
        : <>전망 {total}건 · 확정 {settled}건. 확정 판정이 {MIN_SETTLED_FOR_RATE}건 이상이면 맞음 비율을 함께 보입니다. </>}
      임통이 등록한 전망만 셉니다. 이 사람이 한 모든 말의 적중률이 아닙니다.
    </p>
  </div>;
}

function AssertionBadge({ type }: { type: string }) {
  // "pending" colour marks claims and interpretations: not verified, not wrong.
  if (type === "FACT") return null;
  return <span className={styles.badge}>{type === "CLAIM" ? "주장" : "해석"}</span>;
}

export function StatementCard({ statement, sources, names, topics, showSpeaker = false, withYear, compareHref, stats, outcomes }: {
  statement: StatementView; sources: Sources; names: Names; topics: Names; showSpeaker?: boolean; withYear?: boolean; compareHref?: (topicId: string) => string;
  /** Participation counts per statement id; when given, the card offers punch/cheer. */
  stats?: Record<string, StanceCounts>;
  /** "그 후 실제로는" per record id; their sources must be in `sources`. */
  outcomes?: Outcomes;
}) {
  const mentioned = statement.mentionedPersonIds.filter((id) => names[id]);
  return <article className={styles.card}>
    <p className={styles.meta}>
      {showSpeaker && names[statement.personId] && <><Link href={`/people/${statement.personId}`}>{names[statement.personId]}</Link>·</>}
      <time dateTime={statement.occurredAt}>{formatDate(statement.occurredAt, statement.datePrecision, { withYear: withYear ?? showSpeaker, certainty: statement.dateCertainty })}</time>
      <span>· {statementKindLabels[statement.kind]}</span>
      <AssertionBadge type={statement.assertionType} />
      {statement.quote && <SpeakerBadge verified={statement.speakerVerified} />}
    </p>
    <h3 className={styles.headline}><Link href={`/statements/${statement.id}`}>{statement.headline}</Link></h3>
    {statement.quote && <blockquote className={styles.quote}>“{statement.quote}”</blockquote>}
    <CitedVideo citations={statement.citations} sources={sources} title={statement.headline} />
    <CitationLinks citations={statement.citations} sources={sources} />
    <Transcripts citations={statement.citations} sources={sources} />
    <details className={styles.context}><summary>맥락</summary><p>{statement.context}</p></details>
    <OutcomeList items={outcomes?.[statement.id]} sources={sources} />
    <div className={styles.links}>
      {statement.topicIds.filter((id) => topics[id]).map((id) => <Link key={id} className={styles.tag} href={compareHref ? compareHref(id) : `/topics/${id}`}>#{topics[id]}{compareHref ? " · 같은 주제 발언" : ""}</Link>)}
      {mentioned.map((id) => <Link key={id} href={`/people/${id}`}>언급: {names[id]}</Link>)}
      {statement.contributor && <span className={styles.contributor}>등록: {statement.contributor}</span>}
      <Link className={styles.verifyLink} href={`/verify/statement/${statement.id}`}>⛓ 블록체인 대조</Link>
      <ShareButton path={`/statements/${statement.id}`} title={statement.headline} />
      <ReportButton targetType="statement" targetId={statement.id} />
    </div>
    {statement.corrections.length > 0 && <details className={styles.context}><summary>정정 {statement.corrections.length}건</summary>{statement.corrections.map((item, index) => <p key={index}>{formatShortDate(item.at)} {item.note}</p>)}</details>}
    {stats && <Reaction id={statement.id} counts={stats[statement.id]} />}
  </article>;
}

export type StanceCounts = Record<Stance, number> & { hidden?: boolean };
export const RATIOS_HIDDEN_NOTE = "지금은 참여 수치를 공개하지 않습니다(선거 기간 등). 입장은 그대로 기록됩니다.";

// Participants' punch/cheer on one statement, over the whole period. The
// figure always travels with its sample size and the sample's nature.
function Reaction({ id, counts }: { id: string; counts?: StanceCounts }) {
  const figure = present(counts ?? { punch: 0, cheer: 0, unknown: 0 });
  return <div className={styles.reaction}>
    <div className={styles.reactionSummary}>
      <div>
        <p className={styles.reactionTitle}>이 언행에 대한 응원율</p>
        <p className={styles.figure}>{counts?.hidden ? RATIOS_HIDDEN_NOTE : <>전체 기간 · 참여 <b>{figure.n.toLocaleString("ko-KR")}명</b></>}</p>
        {!counts?.hidden && figure.ratio === null && <p className={styles.figure}>참여 {MIN_PARTICIPANTS}명부터 비율을 표시합니다</p>}
      </div>
      <CheerGauge rate={figure.ratio === null ? null : 100 - figure.ratio} hidden={counts?.hidden} period="전체 기간" />
    </div>
    <StanceButtons kind="statement" id={id} options={["punch", "cheer", "unknown"]} note="언행에 대한 입장은 한 사람에 1건, 가장 최근 입장만 셉니다." />
    <p className={styles.figure}>임통 참여자의 기록이며 여론조사가 아닙니다.</p>
  </div>;
}

// Statements are grouped under year headings; dates inside a year omit it.
export function StatementTimeline({ statements, ...props }: { statements: StatementView[] } & Omit<Parameters<typeof StatementCard>[0], "statement">) {
  const years = new Map<string, StatementView[]>();
  for (const statement of statements) {
    const year = statement.occurredAt.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), statement]);
  }
  return <>{[...years].map(([year, items]) => <section key={year} id={`y${year}`} aria-label={`${year}년`}>
    <h2 className={styles.year}>{year}</h2>
    <ol className={styles.timeline}>{items.map((statement) => <li key={statement.id}><StatementCard statement={statement} {...props} /></li>)}</ol>
  </section>)}</>;
}

export function EvaluationCard({ evaluation, sources, names, topics, responses = [], showTarget = false, outcomes }: {
  evaluation: Evaluation & Credited; sources: Sources; names: Names; topics: Names; responses?: Evaluation[]; showTarget?: boolean; outcomes?: Outcomes;
}) {
  const evaluatorName = evaluation.evaluator.personId && names[evaluation.evaluator.personId]
    ? <Link href={`/people/${evaluation.evaluator.personId}`}>{evaluation.evaluator.name}</Link>
    : evaluation.evaluator.name;
  return <article className={styles.viewCard}>
    <p className={styles.evaluator}>{evaluatorName}<span>{evaluation.evaluator.descriptor}</span>{showTarget && names[evaluation.targetPersonId] && <span>→ <Link href={`/people/${evaluation.targetPersonId}?tab=views`}>{names[evaluation.targetPersonId]}</Link></span>}</p>
    <p className={styles.meta}><time dateTime={evaluation.occurredAt}>{formatShortDate(evaluation.occurredAt, evaluation.datePrecision, evaluation.dateCertainty)}</time><span>· {evaluationFormatLabels[evaluation.format]}</span><SpeakerBadge verified={evaluation.speakerVerified} /></p>
    <CitedVideo citations={[evaluation.citation]} sources={sources} title={`${evaluation.evaluator.name}의 평가 영상`} />
    <p className={styles.claim}><Link href={`/evaluations/${evaluation.id}`}>{evaluation.claim}</Link></p>
    {evaluation.quote && <blockquote className={styles.quote}>“{evaluation.quote}”</blockquote>}
    <CitationLinks citations={[evaluation.citation]} sources={sources} />
    <Transcripts citations={[evaluation.citation]} sources={sources} />
    <OutcomeList items={outcomes?.[evaluation.id]} sources={sources} />
    <div className={styles.links}>
      {evaluation.topicIds.filter((id) => topics[id]).map((id) => <Link key={id} className={styles.tag} href={`/topics/${id}`}>#{topics[id]}</Link>)}
      {evaluation.eventIds.map((id) => <Link key={id} href={`/events/${id}`}>관련 사건</Link>)}
      {responses.length > 0 && <span>↳ 이 평가에 대한 반론 {responses.length}: {responses.map((item) => item.evaluator.name).join(", ")}</span>}
      {evaluation.contributor && <span className={styles.contributor}>등록: {evaluation.contributor}</span>}
      <Link className={styles.verifyLink} href={`/verify/evaluation/${evaluation.id}`}>⛓ 블록체인 대조</Link>
      <ShareButton path={`/evaluations/${evaluation.id}`} title={evaluation.claim} />
      <ReportButton targetType="evaluation" targetId={evaluation.id} />
    </div>
    {evaluation.evaluator.personId && names[evaluation.evaluator.personId] && <div className={styles.reaction}>
      <p className={styles.figure}>{evaluation.evaluator.name}에 대한 입장</p>
      <StanceButtons kind="person" id={evaluation.evaluator.personId} options={["punch", "cheer"]} note={`오늘 ${evaluation.evaluator.name}에 대한 입장 1건입니다. 인물 페이지나 게임에서 다시 참여하면 바뀔 뿐 늘지 않습니다.`} />
    </div>}
  </article>;
}

export function MoreLink({ href }: { href: string }) {
  return <div className={styles.more}><Link href={href} scroll={false}>더 보기</Link></div>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

export function nameMap(people: Array<Pick<Person, "id" | "name">>): Names {
  return Object.fromEntries(people.map((person) => [person.id, person.name]));
}
