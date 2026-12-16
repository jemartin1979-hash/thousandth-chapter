import { File, Paths } from "expo-file-system";
// Only delete temporary copies created in this app's private cache.
export function discardCache(
  uri,
  base = Paths?.cache?.uri,
  remove = (path) => {
    const f = new File(path);
    if (f.exists) f.delete();
  },
) {
  if (
    typeof uri !== "string" ||
    typeof base !== "string" ||
    !base.startsWith("file:///")
  )
    return;
  const prefix = base.replace(/\/+$/, "") + "/";
  if (prefix === "file:///" || !uri.startsWith(prefix)) return;
  const tail = uri.slice(prefix.length);
  if (
    !tail ||
    /[?#\\]|%2e|%2f|%5c|%25/i.test(tail) ||
    tail.split("/").some((part) => !part || part === "." || part === "..")
  )
    return;
  try {
    remove(uri);
  } catch {}
}
