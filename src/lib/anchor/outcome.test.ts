import { describe, expect, test } from "vitest";
import { forecastSchema, outcomeSchema, statementSchema } from "@/content/schema";
import { canonicalJson, forecastPayload, outcomePayload, payloadFor, statementPayload } from "./canonical";

const refs = { src: { url: "https://example.com/data", videoId: null } };
const base = { id: "o", subject: { type: "statement", id: "s" }, asOf: "2026-06-30", summary: "상반기 착공은 1만3121호였다.", citations: [{ sourceId: "src" }], status: "published" };

describe("outcomes", () => {
  test("carry a verdict only with a forecast card", () => {
    expect(() => outcomeSchema.parse({ ...base, verdict: "wrong" })).toThrow();
    expect(() => outcomeSchema.parse({ ...base, forecastId: "f" })).toThrow();
    expect(() => outcomeSchema.parse({ ...base, forecastId: "f", verdict: "true" })).toThrow();
    expect(outcomeSchema.parse({ ...base, forecastId: "f", verdict: "wrong" }).verdict).toBe("wrong");
  });

  test("give a decisive reason only for a settled verdict", () => {
    expect(() => outcomeSchema.parse({ ...base, forecastId: "f", verdict: "pending", decisive: "넘었다" })).toThrow();
    expect(() => outcomeSchema.parse({ ...base, decisive: "넘었다" })).toThrow();
    expect(outcomeSchema.parse({ ...base, forecastId: "f", verdict: "wrong", decisive: "넘었다" }).decisive).toBe("넘었다");
  });

  test("keep the hash of an outcome without a verdict", () => {
    const payload = outcomePayload(outcomeSchema.parse(base), refs);
    expect(canonicalJson(payload)).not.toMatch(/forecastId|verdict|decisive/);
    const judged = outcomePayload(outcomeSchema.parse({ ...base, forecastId: "f", verdict: "pending" }), refs);
    expect(canonicalJson(judged)).toMatch(/"verdict":"pending"/);
  });

  test("allow at most six figures", () => {
    const figures = Array.from({ length: 7 }, (_, index) => ({ label: `항목 ${index}`, value: "1" }));
    expect(() => outcomeSchema.parse({ ...base, figures })).toThrow();
  });

  test("hash the facts and the record they follow", () => {
    const payload = outcomePayload(outcomeSchema.parse(base), refs);
    expect(payload).toMatchObject({ type: "outcome", subject: { type: "statement", id: "s" }, asOf: "2026-06-30" });
    const edited = outcomePayload(outcomeSchema.parse({ ...base, summary: "상반기 착공은 1만3122호였다." }), refs);
    expect(canonicalJson(edited)).not.toBe(canonicalJson(payload));
  });

  test("payloadFor keeps statement hashes as before", () => {
    const statement = statementSchema.parse({ id: "s", personId: "p", occurredAt: "2019-09-24", datePrecision: "day", kind: "remark", headline: "h", quote: "q", context: "c", citations: [{ sourceId: "src" }], assertionType: "FACT", status: "published" });
    expect(canonicalJson(payloadFor("statement", statement, refs))).toBe(canonicalJson(statementPayload(statement, refs)));
  });
});

describe("forecasts", () => {
  const forecast = { id: "f", subject: { type: "evaluation", id: "e" }, proposition: "임기 안에 코스피가 5000에 닿지 못한다", criteria: "코스피 종가 5000 이상인 날이 있으면 틀림", deadline: "2030-06-03", deadlineLabel: "임기 종료", measure: "figure", status: "published" };

  test("have no deadline when no criterion can be set", () => {
    expect(() => forecastSchema.parse({ ...forecast, measure: "none" })).toThrow();
    expect(forecastSchema.parse({ ...forecast, measure: "none", deadline: null, deadlineLabel: null }).measure).toBe("none");
  });

  test("label a deadline only when there is one", () => {
    expect(() => forecastSchema.parse({ ...forecast, deadline: null })).toThrow();
  });

  test("hash the criteria, so changing them shows on chain", () => {
    const payload = forecastPayload(forecastSchema.parse(forecast));
    expect(payload).toMatchObject({ type: "forecast", criteria: forecast.criteria, deadline: "2030-06-03" });
    const moved = forecastPayload(forecastSchema.parse({ ...forecast, deadline: "2031-06-03" }));
    expect(canonicalJson(moved)).not.toBe(canonicalJson(payload));
    expect(canonicalJson(payloadFor("forecast", forecastSchema.parse(forecast), refs))).toBe(canonicalJson(payload));
  });
});
