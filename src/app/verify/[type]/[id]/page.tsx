import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EvaluationCard, ForecastCriteria, nameMap, SiteHeader, StatementCard, type Outcomes } from "@/features/archive/components";
import { VerifyPanel } from "@/features/archive/VerifyPanel";
import styles from "@/features/archive/archive.module.css";
import { CUSTOM_JSON_ID } from "@/lib/anchor/broadcast";
import { ANCHOR_TYPES, payloadFor, type AnchorType, type SourceRefs } from "@/lib/anchor/canonical";
import { ANCHOR_ACCOUNT, STEEM_NODES } from "@/lib/anchor/config";
import { getAnchorVersions, getPublishedRecord, getSources, listPeople, listTopics, outcomesFor, sourceIdsOf, type PublishedRecord } from "@/lib/archive/read";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "블록체인 대조" };

type Props = { params: Promise<{ type: string; id: string }> };

export default async function VerifyPage({ params }: Props) {
  const { type: rawType, id } = await params;
  if (!ANCHOR_TYPES.includes(rawType as AnchorType)) notFound();
  const type = rawType as AnchorType;
  const record = await getPublishedRecord(type, id);
  if (!record) notFound();
  // Outcomes and forecast cards are shown inside the record they follow, so
  // that record is loaded too; only the outcome or card itself is hashed.
  const follows = record.type === "outcome" || record.type === "forecast" ? record.value.subject : null;
  const [subject, subjectOutcomes] = follows
    ? await Promise.all([getPublishedRecord(follows.type, follows.id), outcomesFor([follows.id])])
    : [null, {} as Outcomes];
  const shown: Outcomes = record.type === "outcome"
    ? { [record.value.subject.id]: (subjectOutcomes[record.value.subject.id] ?? []).filter((item) => item.id === id) }
    : subjectOutcomes;
  const [versions, people, topics, sources] = await Promise.all([
    getAnchorVersions(type, id), listPeople(), listTopics(),
    getSources(sourceIdsOf([...(record.type === "forecast" ? [] : [record.value]), ...(subject ? [subject.value] : []), ...Object.values(shown).flat()])),
  ]);
  const refs: SourceRefs = Object.fromEntries(Object.entries(sources).map(([sourceId, source]) => [sourceId, { url: source.url, videoId: source.video?.videoId ?? null }]));
  const payload = payloadFor(type, record.value, refs);
  const names = nameMap(people);
  const topicNames = nameMap(topics);
  const card = (item: PublishedRecord, outcomes?: Outcomes) => item.type === "statement"
    ? <StatementCard statement={item.value} sources={sources} names={names} topics={topicNames} showSpeaker outcomes={outcomes} />
    : item.type === "evaluation" ? <EvaluationCard evaluation={item.value} sources={sources} names={names} topics={topicNames} showTarget outcomes={outcomes} /> : null;
  return <>
    <SiteHeader />
    <main className={styles.shell}>
      <section className={styles.hero}><p className={styles.eyebrow}>블록체인 대조</p><h1>이 기록은 바뀌지 않았을까요?</h1>
        {record.type === "forecast" && <p>아래 판정 기준(명제·기준·기한)을 대조합니다. 기준은 판정보다 먼저 체인에 남깁니다{subject && <> (<Link href={`/verify/${subject.type}/${subject.value.id}`}>원래 기록 대조</Link>)</>}.</p>}
        {record.type === "outcome" && <p>아래 카드 안의 &lsquo;그 후 실제로는&rsquo;을 대조합니다. 카드는 이 결과가 뒤따르는 원래 기록입니다{subject && <> (<Link href={`/verify/${subject.type}/${subject.value.id}`}>원래 기록 대조</Link>)</>}.</p>}
      </section>
      {record.type === "forecast" && <div className={styles.viewCard}><ForecastCriteria forecast={record.value} /></div>}
      <div className={styles.viewCard}>{follows
        ? subject && card(subject, shown)
        : card(record)}</div>
      <VerifyPanel payload={payload} versions={versions} account={ANCHOR_ACCOUNT} nodes={STEEM_NODES} customJsonId={CUSTOM_JSON_ID} />
    </main>
  </>;
}
