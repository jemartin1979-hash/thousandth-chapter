import { bounded } from "./search";
import { readConnection } from "./sharing";

const validRole = (role) => ["borrowing", "lending"].includes(role);
export async function loanPage(
  account,
  direction,
  target,
  after,
  signal,
  read = readConnection,
) {
  if (!validRole(direction)) throw Error("Unknown loan direction.");
  const fetchPage = (request) =>
    bounded((child) => read(account, request, child), signal, 8000);
  if (target) {
    try {
      const { loan } = await fetchPage({ action: "loanGet", id: target });
      if (loan?.id === target && validRole(loan.direction))
        return {
          direction: loan.direction,
          loans: [loan],
          next: "",
          focused: true,
        };
    } catch (e) {
      if (signal?.aborted) throw e;
    }
    if (signal?.aborted) throw Error("Cancelled");
  }
  const result = await fetchPage({
    action: "loanList",
    direction,
    after: target ? "" : after,
  });
  if (
    !Array.isArray(result?.loans) ||
    result.loans.some(
      (x) => !x?.id || (x.direction && x.direction !== direction),
    )
  )
    throw Error("Unable to verify loan history. Refresh to retry.");
  return {
    loans: result.loans,
    direction,
    next: result.next || "",
    focused: false,
  };
}
export function mergeLoanPage(previous, page, seen) {
  if (page.next && seen.has(page.next))
    throw Error("Loan history changed. Refresh to continue.");
  const records = new Map(previous.map((x) => [x.id, x]));
  for (const row of page.loans) records.set(row.id, row);
  return [...records.values()];
}
